import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { transformSync } from '../../fe/node_modules/esbuild/lib/main.js'
import * as responses from '../shared/response-helper.ts'
import * as logic from '../functions/guest-portal/logic.ts'
import * as analytics from '../shared/guest-analytics.ts'
import { practice, publicPrompt } from '../functions/guest-portal/practice.ts'
import { readSiteContent, SECTIONS } from '../functions/guest-portal/site-content.ts'

// Execute the Edge handler offline with the same request and response contracts.
const source = readFileSync(new URL('../functions/guest-portal/index.ts',import.meta.url),'utf8')
const handlerCode = transformSync(source.replace(/^import .*$/gm,''),{loader:'ts'}).code
const actor = crypto.randomUUID()
const classId = crypto.randomUUID()
const chapterId = crypto.randomUUID()
const pdf = `https://files.example/1234567890123_${crypto.randomUUID().replaceAll('-','_')}.pdf`
function fixture(role, overrides = {}) {
  let handle
  const calls = []
  const db = {
    rpc: async (name, params) => {
      calls.push([name, params])
      if (overrides[name]) return overrides[name](params)
      return {data: name === 'guest_download' ? pdf : { items: [], total: 0 }}
    },
    from(table) {
      let payload
      return {
        select() { return this }, eq() { return this },
        insert(fields) { payload=fields; calls.push([table,fields]); return this },
        maybeSingle() { return {data:payload ? {id:actor} : {class_id:classId}} },
      }
    }
  }
  runInNewContext(handlerCode,{
    ...responses,...logic,...analytics,practice,publicPrompt,readSiteContent,URL,console,crypto,serve:fn=>{handle=fn},
    Deno:{env:{get:()=> 'https://files.example'}},
    createServiceRoleClient:()=>db,
    requireAuth:async()=>{
      if (role==='locked') throw new Error('locked')
      return {user:{id:actor,role:role==='admin'?'ADMIN':'STUDENT',isGuest:role==='guest'}}
    },
    fetch:async url=>new Response(url===pdf?'%PDF-':'wrong',{status:206,
      headers:{'content-type':'application/pdf','content-range':'bytes 0-4/120'}})
  })
  const request = (query,body) => handle(new Request(`https://example.test/?${query}`,{
    method:body?'POST':'GET',headers:role?{authorization:'Bearer fixture'}:{},body:JSON.stringify(body)
  }))
  return {calls,request}
}

test('Chỉ admin đọc tổng hợp; kỳ lạ không chạm DB', async () => {
  for (const role of [null, 'guest', 'student', 'admin']) {
    const {request,calls} = fixture(role)
    const query = 'resource=analytics&period=7d'
    assert.equal((await request(query)).status, 403)
    assert.equal((await request(`${query}&admin=true`)).status, role === 'admin' ? 200 : 403)
    if (role === 'admin') {
      assert.equal((await request('resource=analytics&admin=true&period=year')).status, 400)
      assert.equal(calls[0][0], 'guest_analytics')
      assert.equal(calls[0][1].p_period, '7d')
    }
    assert.equal(calls.length, role === 'admin' ? 1 : 0)
  }
})

test('Phiên ẩn danh chỉ ghi trang công khai, khóa giới hạn không chứa danh tính', async () => {
  const visit = {action:'visit',sessionId:classId,page:'results'}
  const {request,calls} = fixture(null)
  assert.equal((await request('',visit)).status,403)
  assert.equal((await request('',{...visit,page:'admin'})).status,400)
  assert.equal((await request('',{...visit,page:'intro',sessionId:'fake'})).status,400)
  assert.equal(calls.length,0)
  const intro = {...visit,page:'intro'}
  for (const role of ['student','admin']) assert.equal((await fixture(role).request('',intro)).status,403)
  const limited = fixture(null,{guest_record_visit:()=>({data:false})})
  assert.equal((await limited.request('',intro)).status,429)
  assert.equal(limited.calls.length,1)
  assert.equal((await request('',intro)).status,200)
  const guest = fixture('guest')
  assert.equal((await guest.request('',visit)).status,200)
  assert.match(guest.calls[0][1].p_rate_key,/^[0-9a-f]{64}$/)
  assert.equal(guest.calls[0][0],'guest_record_visit')
  assert.equal(guest.calls[0][1].p_session_id,classId)
  assert.equal(guest.calls[0][1].p_page,'results')
})

test('Chỉ ghi tải được cấp URL, lỗi thống kê không cản tải', async () => {
  const body = {action:'download',id:actor,requestId:classId}
  for (const role of ['admin','student']) {
    const f = fixture(role)
    assert.equal((await f.request('',body)).status,200)
    assert.equal(f.calls.length,1)
  }
  const hidden = fixture(null,{guest_download:()=>({data:null})})
  assert.equal((await hidden.request('',body)).status,404)
  assert.equal(hidden.calls.length,1)
  const f = fixture('guest',{guest_record_event:()=>{throw Error('offline')}})
  await f.request('',{action:'preview',id:actor})
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls.splice(0))),[['guest_preview',{p_id:actor}]])
  assert.equal((await (await f.request('',body)).json()).data.url,pdf)
  assert.deepEqual(f.calls[1],['guest_record_event',{p_kind:'download',p_event_id:classId,p_document_id:actor}])
})

test('Chỉ init thành công của khách ghi lượt theo phiên server, kể cả takeover', async () => {
  const code = transformSync(readFileSync(new URL('../functions/exam-session/index.ts',import.meta.url),'utf8')
    .replace(/^import .*$/gm,''),{loader:'ts'}).code
  const events = []
  const db = {rpc:async(name,args)=>{
    if (name === 'init_exam_attempt') return args.p_token === 'denied'
      ? {error:{message:'ATTEMPT_LIMIT'}} : {data:{sessionId:actor,takeover:true}}
    if (name === 'guest_record_event') {
      events.push(args)
      return {error:{message:'offline'}}
    }
    if (name === 'guest_exam_allowed') {
      assert.deepEqual({...args},{p_homework:chapterId,p_student:classId})
      checks++
      return {data:open}
    }
    return {data:true}
  }}
  let handle, isGuest = false, open = true, checks = 0
  runInNewContext(code,{...responses,...analytics,serve:fn=>{handle=fn},
    requireAuth:async()=>({user:{id:classId,role:'STUDENT',isGuest},serviceRoleClient:db})})
  const call = (action,sessionToken='ok') => handle(new Request('https://example.test/',{method:'POST',
    body:JSON.stringify({homeworkId:chapterId,sessionToken,action,sessionId:classId})}))
  assert.equal((await call('init')).status,200)
  assert.equal(checks,0)
  isGuest = true
  open = false
  assert.equal((await call('init')).status,404)
  assert.equal((await call('heartbeat')).status,200)
  assert.equal(events.length,0)
  open = true
  assert.equal((await call('heartbeat')).status,200)
  assert.equal((await call('init','denied')).status,400)
  assert.equal(events.length,0)
  assert.equal((await (await call('init')).json()).data.sessionId,actor)
  assert.deepEqual(events,[{p_kind:'exam_start',p_event_id:actor,p_document_id:null}])
})

test('Only admins can mutate, access admin projections or list guest accounts', async()=>{
  for (const role of [null,'guest','student','locked']) {
    const {request,calls}=fixture(role)
    const denied=role==='locked'?401:403
    assert.equal((await request('resource=accounts&admin=true')).status,denied)
    assert.equal((await request('resource=documents&admin=true')).status,denied)
    assert.equal((await request('',{action:'save-document',id:actor})).status,denied)
    assert.equal((await request('',{action:'set-practice',id:actor,enabled:true})).status,denied)
    for (const body of [{action:'update-documents',items:[{id:actor,live:false}]},{action:'check-titles',titles:['Đề']},
      {action:'reorder',type:'track',ids:[actor]},{action:'set-visible',type:'track',id:actor,visible:true},
      {action:'save-track',name:'HSA'},{action:'delete-track',id:actor},{action:'move-exam',id:actor,lessonId:classId},
      {action:'copy-exams',open:true,items:[{homeworkId:actor,lessonId:classId,title:'Đề'}]},
      {action:'save-site-draft',version:1,content:null},{action:'publish-site',version:1}]) assert.equal((await request('',body)).status,denied,body.action)
    for (const resource of ['results-export','account-detail','exam-detail']) for (const flag of ['','&admin=true'])
      assert.equal((await request(`resource=${resource}&id=${actor}${flag}`)).status,denied,resource)
    if (role!=='guest') assert.equal((await request('resource=results')).status,denied)
    assert.equal(calls.length,0)
  }
})

test('Practice projects prompts, binds identity and version, and never persists anonymous results',async()=>{
  const rows = [{id:actor,question_type:'MULTIPLE_CHOICE',points:1,mc_answer:'B',title:'Đề thử',
    prompt:JSON.stringify({text:'2+2',options:[{text:'3'},{text:'4',isCorrect:true}],explanation:'secret'}),
    explanation:'secret',show_solutions:false}]
  const used = new Set()
  const recorded = []
  const db = {rpc:async(name,p)=>{
    if(name==='guest_record_event') { recorded.push(p); return {} }
    if(name==='guest_practice_pool') return {data:rows}
    if(!p.p_once) return {data:true}
    if(used.has(p.p_key)) return {data:false}
    used.add(p.p_key)
    return {data:true}
  }}
  const call = (params,user=null) => practice(db,user,{mode:'exam',homeworkId:classId,...params},'local','test')
  const start = (await (await call({action:'start-practice'})).json()).data
  assert.doesNotMatch(JSON.stringify(start),/secret|isCorrect|mc_answer/)
  const submit = {action:'submit-practice',ticket:start.ticket,answers:['B']}
  assert.equal((await call(submit,actor)).status,400)
  assert.equal((await call({...submit,ticket:{...start.ticket,id:crypto.randomUUID()}})).status,400)
  rows[0].mc_answer = 'A'
  assert.equal((await call(submit)).status,400)
  rows[0].mc_answer = 'B'
  const attempts = await Promise.all([call(submit),call(submit)])
  assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409])
  assert.deepEqual(recorded,[{p_kind:'practice',p_event_id:start.ticket.id,p_document_id:null,p_homework_id:classId}])
  const result = (await attempts.find(r=>r.ok).json()).data
  assert.equal(result.score,10)
  assert.equal(result.feedback[0].answer,undefined)
  assert.equal((await call({mode:'daily',grade:12})).status,404)
})
test('Guest results use authenticated identity; public downloads require no session',async()=>{
  const {request,calls}=fixture('guest')
  assert.equal((await request(`resource=results&studentId=${classId}&page=3&limit=5`)).status,200)
  assert.equal(calls[0][1].p_actor,actor)
  assert.equal(calls[0][1].p_admin,false)
  assert.equal(calls[0][1].p_filter.studentId,undefined)
  const publicApi=fixture(null)
  const result=await publicApi.request('',{action:'download',id:actor})
  assert.equal((await result.json()).data.url,pdf)
})

test('Two daily tabs get one achievement; repeated tickets and revoked questions fail',async()=>{
  const tickets = new Set()
  const practices = []
  const results = []
  let pool = Array.from({length:5},(_,i)=>({id:crypto.randomUUID(),question_type:'SHORT_ANSWER',
    prompt:`Tính ${i}+1`,points:1,sa_answer:i+1,show_solutions:true}))
  const db = {
    async rpc(name,p) {
      if(name==='guest_record_event') { practices.push(p.p_event_id); return {} }
      if(name==='guest_practice_pool') return {data:pool}
      if(!p.p_once) return {data:true}
      if(tickets.has(p.p_key)) return {data:false}
      tickets.add(p.p_key)
      return {data:true}
    },
    from(table) {
      assert.equal(table,'guest_practice_results')
      return {insert(row) {
        if(results.length) return {error:{code:'23505'}}
        results.push(row)
        return {error:null}
      }}
    }
  }
  const call = ticket => practice(db,actor,{mode:'daily',grade:11,
    action:ticket?'submit-practice':'start-practice',ticket,answers:['1','2','3','4','5']},'fixture','secret')
  const start = async()=> (await (await call()).json()).data.ticket
  const [a,b,c] = await Promise.all([start(),start(),start()])
  const replies = await Promise.all([a,b].map(async t=>(await (await call(t)).json()).data))
  assert.equal(replies.filter(x=>x.firstToday).length,1)
  assert.equal(results[0].actor,actor)
  assert.equal(results[0].summary.score,10)
  assert.equal(results[0].summary.feedback,undefined)
  assert.equal((await call(a)).status,409)
  pool = []
  assert.equal((await call(c)).status,404)
  assert.deepEqual(practices.sort(),[a.id,b.id].sort())
})
test('Only a verified R2 PDF reaches metadata insert; visibility defaults to the DB unless chosen',async()=>{
  const {request,calls}=fixture('admin')
  const body={action:'save-document',classId,chapterId,kind:'THEORY',title:'Hóa',url:pdf,sizeBytes:120}
  for (const patch of [{url:'https://other.example/a.pdf'},{sizeBytes:10},{url:pdf.replace('12345','54321')}]) {
    assert.equal((await request('',{...body,...patch})).status,400)
  }
  assert.equal(calls.length,0)
  assert.equal((await request('',body)).status,200)
  assert.equal(calls[0][0],'guest_documents')
  assert.equal(calls[0][1].live,undefined)
  assert.equal(calls[0][1].url,pdf)
  assert.equal((await request('',{...body,live:false})).status,200)
  assert.equal(calls[1][1].live,false)
})

test('Danh mục khách và quản trị lấy đúng bản; bộ lọc quản trị không lọt sang khách',async()=>{
  const pub=fixture(null), admin=fixture('admin')
  await pub.request('resource=catalog')
  await admin.request('resource=catalog&admin=true')
  assert.deepEqual([pub,admin].map(f=>f.calls[0][1].p_admin),[false,true])
  assert.equal((await pub.request('resource=exams&limit=50')).status,400)
  assert.equal((await pub.request('resource=exams&sort=attention')).status,400)
  await pub.request('resource=documents&unassigned=true&duplicate=true&practice=true')
  assert.deepEqual(Object.keys(pub.calls.at(-1)[1].p_filter).sort(),['limit','page','q'])
  await admin.request('resource=documents&admin=true&limit=50&unassigned=true&sort=title')
  assert.deepEqual({...admin.calls.at(-1)[1].p_filter},{page:1,limit:50,sort:'title',unassigned:'true',q:''})
  assert.equal((await admin.request('resource=exams&admin=true&practice=maybe')).status,400)
})

test('Cập nhật lô: một mục sai là từ chối cả lô, chỉ gửi khóa cho phép',async()=>{
  const {request,calls}=fixture('admin',{guest_update_documents:()=>({data:{updated:1,previous:[]}})})
  const send=items=>request('',{action:'update-documents',items})
  const good={id:actor,lessonId:null,live:false}
  for (const items of [undefined,[],[good,good],[good,{id:classId}],[{id:actor,kind:'EXAM'}],[{id:actor,live:'yes'}],
    [{id:actor,chapterId:null}],[{id:actor,lessonId:'x'}],[{id:'x',live:true}],
    Array.from({length:201},()=>({id:crypto.randomUUID(),live:true}))]) assert.equal((await send(items)).status,400)
  assert.equal(calls.length,0)
  assert.equal((await send([{...good,title:'bỏ',url:'bỏ'}])).status,200)
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0][1].p_items)),[good])
  const stale=fixture('admin',{guest_update_documents:()=>({error:{message:'STALE_DOCUMENTS'}})})
  assert.equal((await stale.request('',{action:'update-documents',items:[good]})).status,409)
})

test('Mục lục: thứ tự cũ, tên trùng, còn nội dung trả 409; phần thi xóa qua đường riêng',async()=>{
  const fail=message=>()=>({error:{message}})
  const tree={classes:[{id:classId,chapters:[]}],tracks:[{id:actor,chapters:[{id:chapterId,name:'Toán',order:1,lessons:[]}]}]}
  const {request,calls}=fixture('admin',{guest_catalog:()=>({data:tree}),guest_reorder:fail('STALE_ORDER'),
    guest_save_track:()=>({error:{code:'23505'}}),guest_delete_track:fail('Protected system class'),guest_delete_section:fail('Section not empty')})
  for (const body of [{action:'reorder',type:'chapter',parentId:classId,ids:[chapterId]},{action:'save-track',name:'hsa'},
    {action:'delete-track',id:actor},{action:'delete-chapter',id:chapterId},
    {action:'save-chapter',classId:actor,name:'TOÁN'}]) assert.equal((await request('',body)).status,409,body.action)
  assert.ok(calls.some(([name])=>name==='guest_delete_section'))
  const down=fixture('admin',{guest_catalog:()=>({data:tree}),guest_delete_track:fail('canceling statement due to lock timeout'),
    guest_delete_section:fail('connection lost')})
  for (const body of [{action:'delete-track',id:actor},{action:'delete-chapter',id:chapterId}])
    assert.equal((await down.request('',body)).status,500,body.action)
  assert.equal((await request('',{action:'save-chapter',classId:actor,name:'Tiếng Anh'})).status,200)
  assert.deepEqual({...calls.at(-1)[1]},{title:'Tiếng Anh',class_id:actor,order_index:2})
  for (const body of [{action:'reorder',type:'chapter',ids:[chapterId]},{action:'reorder',type:'khac',parentId:classId,ids:[actor]},
    {action:'save-track',name:'x'.repeat(41)},{action:'set-visible',type:'track',id:actor,visible:1},
    {action:'check-titles',titles:[]}]) assert.equal((await request('',body)).status,400,body.action)
})

test('homework-detail không trả câu hỏi của đề khách đang ẩn, trừ khi đang làm dở',async()=>{
  const code=transformSync(readFileSync(new URL('../functions/homework-detail/index.ts',import.meta.url),'utf8')
    .replace(/^import .*$/gm,''),{loader:'ts'}).code
  let handle, allowed=false, isGuest=true
  const touched=[]
  const homework={id:chapterId,type:'EXAM',is_published:true,max_attempts:1,lessons:{is_trial:false,chapters:{class_id:classId}}}
  const db={rpc:async name=>({data:name==='guest_exam_allowed'?allowed:null}),from(table){
    touched.push(table)
    const result=Promise.resolve({data:table==='homeworks'?homework:[],count:0,error:null})
    const query=new Proxy({},{get:(_,key)=>key==='then'?result.then.bind(result):()=>query})
    return query
  }}
  runInNewContext(code,{...responses,URL,console,serve:fn=>{handle=fn},createServiceRoleClient:()=>db,
    requireAuth:async()=>({user:{id:actor,role:'STUDENT',isGuest,classIds:[classId]},serviceRoleClient:db})})
  const read=()=>handle(new Request(`https://example.test/?homeworkId=${chapterId}`,{headers:{authorization:'Bearer x'}}))
  assert.equal((await read()).status,403)
  assert.ok(!touched.includes('questions'))
  allowed=true
  await read()
  assert.ok(touched.includes('questions'))
  touched.length=0; allowed=false; isGuest=false
  await read()
  assert.ok(touched.includes('questions'))
})

test('Số liệu quản trị: bộ lọc chỉ nhận giá trị cho phép, khách không dùng được',async()=>{
  const admin=fixture('admin'), guest=fixture('guest')
  const send=query=>admin.request(`${query}&admin=true`)
  for (const query of ['resource=results&period=year','resource=results&scoreBin=10','resource=accounts&status=xoa',
    'resource=results&studentId=x','resource=exam-detail&id=x','resource=account-detail']) assert.equal((await send(query)).status,400,query)
  assert.equal(admin.calls.length,0)
  assert.equal((await send(`resource=results&period=7d&scoreBin=0&studentId=${actor}`)).status,200)
  assert.deepEqual(JSON.parse(JSON.stringify(admin.calls[0])),['guest_results',{p_filter:{page:1,limit:10,studentId:actor,period:'7d',scoreBin:'0',q:''}}])
  await send('resource=results-export&page=4&limit=10&scoreBand=low')
  assert.deepEqual({...admin.calls[1][1].p_filter},{page:1,limit:5000,scoreBand:'low',q:''})
  await send('resource=accounts&status=never&sort=active')
  assert.equal(admin.calls[2][0],'guest_accounts')
  await guest.request('resource=results&period=7d&scoreBin=1')
  assert.equal(guest.calls[0][0],'guest_page')
  assert.deepEqual(Object.keys(guest.calls[0][1].p_filter).sort(),['limit','page','q'])
  assert.equal((await guest.request('resource=documents&sort=active')).status,400)
})

test('Chi tiết đề rút gọn nội dung câu hỏi, không có thì 404',async()=>{
  const hard=[{id:actor,number:3,prompt:JSON.stringify({text:'2+2',options:[{text:'4',isCorrect:true}],explanation:'lộ'}),content:null,wrong:2,total:4}]
  const {request}=fixture('admin',{guest_exam_detail:()=>({data:{id:actor,hardest:hard}}),guest_account_detail:()=>({data:null})})
  const data=(await (await request(`resource=exam-detail&admin=true&id=${actor}`)).json()).data
  assert.deepEqual(data.hardest,[{id:actor,number:3,wrong:2,total:4,text:'2+2'}])
  assert.equal((await request(`resource=account-detail&admin=true&id=${actor}`)).status,404)
})

test('Sao chép nhiều đề báo kết quả từng đề; đổi vị trí báo rõ lý do',async()=>{
  const item={homeworkId:actor,lessonId:chapterId,title:' Đề A '}
  const {request,calls}=fixture('admin',{guest_move_exam:()=>({error:{message:'INVALID_LESSON'}}),
    guest_copy_exam:p=>p.p_source===classId?{error:{message:'Invalid exam'}}:{data:chapterId}})
  const copy=body=>request('',{action:'copy-exams',open:false,...body})
  for (const items of [undefined,[],[{...item,title:' '}],[{...item,title:'x'.repeat(121)}],[item,{...item,lessonId:'x'}],Array(21).fill(item)])
    assert.equal((await copy({items})).status,400)
  assert.equal((await copy({items:[item],open:'yes'})).status,400)
  assert.equal(calls.length,0)
  const {results}=(await (await copy({items:[item,{...item,homeworkId:classId}]})).json()).data
  assert.deepEqual(results[0],{homeworkId:actor,id:chapterId,live:false})
  assert.match(results[1].error,/chưa có câu hỏi/)
  assert.equal(calls[0][1].p_title,'Đề A')
  assert.equal((await request('',{action:'move-exam',id:actor,lessonId:chapterId})).status,409)
  assert.equal((await fixture('admin',{guest_move_exam:()=>({data:false})}).request('',{action:'move-exam',id:actor,lessonId:chapterId})).status,404)
})

const site=()=>({name:'Nguyễn Văn A',title:'Gia sư Toán',intro:'Dòng 1\r\nDòng 2',phone:'0912 345 678',email:' a@b.vn ',scoreTitle:'Điểm thi',
  scores:[{subject:'Toán',point:'9.2'}],facts:[{label:'Học vấn',text:'ĐH A\nKhoa B'}],
  experiences:[{title:'Gia sư',organization:'',period:'',achievements:['Khoá 1: tốt']}],sections:SECTIONS.map(id=>({id,visible:id!=='quiz'}))})

test('Nội dung giới thiệu: làm sạch bản đúng, từ chối khóa lạ, sai kiểu, quá dài',()=>{
  const {content}=readSiteContent(site())
  assert.equal(content.phone,'0912345678')
  assert.equal(content.email,'a@b.vn')
  assert.equal(content.intro,'Dòng 1\nDòng 2')
  assert.deepEqual(content.sections.map(s=>s.id),SECTIONS)
  assert.ok(readSiteContent({...site(),scoreTitle:'',scores:[],facts:[],experiences:[]}).content)
  const bad={name:['','x'.repeat(61),5,'A\nB'],phone:['123','+84912345678','0912345678<',null,912345678,['0912345678']],email:['a@b','a b@c.vn','"><x@y.vn',''],intro:['','x'.repeat(301)],
    scores:[{},[{subject:'Toán'}],[{subject:'Toán',point:'9',x:1}],Array(7).fill({subject:'A',point:'1'})],facts:[[{label:'A',text:''}]],
    experiences:[[{title:'A'}],[{title:'A',organization:'',period:'',achievements:[1]}],Array(11).fill(site().experiences[0])],
    sections:[[],site().sections.slice(1),site().sections.with(0,site().sections[1]),site().sections.with(0,{id:'la',visible:true}),site().sections.with(0,{id:'work',visible:'yes'})]}
  for (const [key,values] of Object.entries(bad)) for (const value of values) {
    const result=readSiteContent({...site(),[key]:value})
    assert.ok(result.error&&!result.content,`${key}: ${JSON.stringify(value)}`)
  }
  assert.ok(readSiteContent({...site(),html:'<b>'}).error)
  for (const value of [null,[],'x',{...site(),name:undefined}]) assert.ok(readSiteContent(value).error)
  const {intro:_,...missing}=site()
  assert.ok(readSiteContent(missing).error)
})

test('Nội dung giới thiệu: khách chỉ thấy bản đã đăng; lưu và đăng theo đúng số phiên bản',async()=>{
  const state={draft:{name:'Nháp'},published:{name:'Đã đăng'},version:4}
  const rpc={guest_site_state:()=>({data:state}),guest_save_site_draft:p=>({data:p.p_version===4?{...state,version:5}:null}),guest_publish_site:p=>({data:p.p_version===4?{version:5}:null})}
  for (const role of [null,'guest','student','admin']) {
    const body=await (await fixture(role,rpc).request('resource=site-content')).json()
    assert.deepEqual(body.data,{content:{name:'Đã đăng'}})
    assert.equal((await fixture(role,rpc).request('resource=site-content&admin=true')).status,role==='admin'?200:403)
  }
  const {request,calls}=fixture('admin',rpc)
  assert.deepEqual((await (await request('resource=site-content&admin=true')).json()).data,state)
  const save=body=>request('',{action:'save-site-draft',version:4,content:site(),...body})
  for (const version of [undefined,0,'4',1.5]) assert.equal((await save({version})).status,400)
  const wrong=await save({content:{...site(),phone:'1'}})
  assert.equal(wrong.status,400)
  assert.match((await wrong.json()).error,/Số điện thoại/)
  assert.equal((await save({content:undefined})).status,400)
  assert.equal(calls.length,1)
  assert.equal((await save()).status,200)
  assert.equal(calls.at(-1)[1].p_draft.phone,'0912345678')
  assert.equal((await save({content:null})).status,200)
  assert.equal(calls.at(-1)[1].p_draft,null)
  assert.equal((await save({version:3})).status,409)
  assert.equal((await request('',{action:'publish-site',version:3})).status,409)
  assert.equal((await request('',{action:'publish-site',version:4})).status,200)
})
