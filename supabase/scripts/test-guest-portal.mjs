import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { transformSync } from '../../fe/node_modules/esbuild/lib/main.js'
import * as responses from '../shared/response-helper.ts'
import * as logic from '../functions/guest-portal/logic.ts'
import { practice } from '../functions/guest-portal/practice.ts'

// Execute the Edge handler offline with the same request and response contracts.
const source = readFileSync(new URL('../functions/guest-portal/index.ts',import.meta.url),'utf8')
const handlerCode = transformSync(source.replace(/^import .*$/gm,''),{loader:'ts'}).code
const actor = crypto.randomUUID()
const classId = crypto.randomUUID()
const chapterId = crypto.randomUUID()
const pdf = `https://files.example/1234567890123_${crypto.randomUUID().replaceAll('-','_')}.pdf`
function fixture(role) {
  let handle
  const calls = []
  const db = {
    rpc: async (name, params) => {
      calls.push([name, params])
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
    ...responses,...logic,practice,URL,console,serve:fn=>{handle=fn},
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

test('Only admins can mutate, access admin projections or list guest accounts', async()=>{
  for (const role of [null,'guest','student','locked']) {
    const {request,calls}=fixture(role)
    const denied=role==='locked'?401:403
    assert.equal((await request('resource=accounts&admin=true')).status,denied)
    assert.equal((await request('resource=documents&admin=true')).status,denied)
    assert.equal((await request('',{action:'save-document',id:actor})).status,denied)
    assert.equal((await request('',{action:'set-practice',id:actor,enabled:true})).status,denied)
    if (role!=='guest') assert.equal((await request('resource=results')).status,denied)
    assert.equal(calls.length,0)
  }
})

test('Practice projects prompts, binds identity and version, and never persists anonymous results',async()=>{
  const rows = [{id:actor,question_type:'MULTIPLE_CHOICE',points:1,mc_answer:'B',title:'Đề thử',
    prompt:JSON.stringify({text:'2+2',options:[{text:'3'},{text:'4',isCorrect:true}],explanation:'secret'}),
    explanation:'secret',show_solutions:false}]
  const used = new Set()
  const db = {rpc:async(name,p)=>{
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
  const results = []
  let pool = Array.from({length:5},(_,i)=>({id:crypto.randomUUID(),question_type:'SHORT_ANSWER',
    prompt:`Tính ${i}+1`,points:1,sa_answer:i+1,show_solutions:true}))
  const db = {
    async rpc(name,p) {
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
})
test('Only a verified R2 PDF reaches metadata insert; visibility comes from DB default',async()=>{
  const {request,calls}=fixture('admin')
  const body={action:'save-document',classId,chapterId,kind:'THEORY',title:'Hóa',url:pdf,sizeBytes:120,live:false}
  for (const patch of [{url:'https://other.example/a.pdf'},{sizeBytes:10},{url:pdf.replace('12345','54321')}]) {
    assert.equal((await request('',{...body,...patch})).status,400)
  }
  assert.equal(calls.length,0)
  assert.equal((await request('',body)).status,200)
  assert.equal(calls[0][0],'guest_documents')
  assert.equal(calls[0][1].live,undefined)
  assert.equal(calls[0][1].url,pdf)
})
