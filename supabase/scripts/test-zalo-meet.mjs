import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { transformSync } from '../../fe/node_modules/esbuild/lib/main.js'
import { scheduleMeetZalo } from '../functions/meet-create/zalo-notify.ts'
import * as responses from '../shared/response-helper.ts'

const source = readFileSync(new URL('../functions/meet-create/index.ts', import.meta.url), 'utf8')
const code = transformSync(source.replace(/^import [\s\S]*? from '[^']+'/gm, ''), { loader:'ts' }).code
const uri = 'https://meet.google.com/abc-defg-hij'
const bot = crypto.randomUUID()

async function scenario(t, { reused, failInsert, url = uri, cfg = {}, course = {}, active = true, duplicate, failSend } = {}) {
  let handler
  const sent = [], jobs = [], updates = [], claims = []
  t.mock.method(globalThis,'fetch',async (url,init) => {
    sent.push({url, ...JSON.parse(init.body)})
    return Response.json({ok:!failSend},{status:failSend ? 403 : 200})
  })
  const session = { id:'session',lesson_id:'lesson',meeting_uri:url }
  const db = {
    rpc:async (name,params) => {
      assert.equal(name,'fn_zalo_bot_secrets')
      assert.equal(params.p_bot_id,bot)
      return {data:[{token:'fixture',webhook_secret:'test',is_active:active}]}
    },
    from(table) {
      const filters = {}
      return {
        eq(k,v) { filters[k]=v; return this },
        in() { return this }, order() { return this }, limit() { return this },
        select() { return this }, insert() { return this },
        update(fields) { updates.push(fields); return this },
        upsert(row) {
          claims.push(row)
          return { select:async()=>({data:duplicate ? [] : [{id:'claimed'}]}) }
        },
        single() { return failInsert ? {error:{message:'failed'}} : {data:session} },
        maybeSingle() {
          if (table==='meeting_sessions') return {data:reused ? session : null}
          if (table==='lessons' && filters.id==='lesson') return {data:{title:'Este\nvà Lipid',
            chapters:{class_id:'c1',classes:{name:'Hóa 12',...course}}}}
          if (table==='zalo_configs' && filters.class_id==='c1') return {data:{
            chat_id:'group-one',bot_id:bot,is_enabled:true,notify_meet_created:true,...cfg}}
          return {data:null}
        }
      }
    }
  }
  const previous = globalThis.EdgeRuntime
  globalThis.EdgeRuntime = {waitUntil:job=>jobs.push(job)}
  try {
    runInNewContext(code,{
      ...responses, scheduleMeetZalo, serve:fn=>{handler=fn},
      requireAdmin:async()=>({user:{id:'admin'},serviceRoleClient:db}),
      getDefaultAccount:async()=>({id:'acct'}),getAccessTokenForAccount:async()=>'mock',
      meetApiFetch:async()=>({name:'spaces/test',meetingUri:url})
    })
    const response = await handler(new Request('https://example.test',{method:'POST',
      body:JSON.stringify({lessonId:'lesson',classId:'wrong',chatId:'wrong',meetingUri:'wrong'})}))
    await Promise.all(jobs)
    return {response,claims,sent,updates,jobs}
  } finally {globalThis.EdgeRuntime = previous}
}

test('Meet mới gửi đúng nhóm từ bài học, dùng URI đã lưu và bot của lớp',async t=>{
  const {response,claims,sent}=await scenario(t)
  assert.equal(response.status,200)
  assert.deepEqual(claims,[{kind:'MEET_NEW',ref_key:'session',chat_id:'group-one'}])
  assert.equal(sent.length,1)
  assert.equal(sent[0].chat_id,'group-one')
  assert.match(sent[0].url,/botfixture\/sendMessage$/)
  assert.ok(sent[0].text.includes(uri))
  assert.match(sent[0].text,/Hóa 12.*Este và Lipid/s)
})
for (const [name,opts] of Object.entries({
  reused:{reused:true}, insert:{failInsert:true}, invalid:{url:'https://example.test/abc-defg-hij'},
  disabled:{cfg:{is_enabled:false}}, muted:{cfg:{notify_meet_created:false}},
  unlinked:{cfg:{chat_id:null}}, inactive:{active:false}, archived:{course:{is_archived:true}},
  guest:{course:{is_guest_catalog:true}}, duplicate:{duplicate:true}
})) test(`Không gửi: ${name}`,async t=>{
  const {response,sent,jobs}=await scenario(t,opts)
  assert.equal(response.status,opts.failInsert?500:200)
  assert.equal(sent.length,0)
  if (opts.reused || opts.failInsert) assert.equal(jobs.length,0)
})
test('Zalo từ chối không làm lỗi tạo Meet; chỉ ghi trạng thái lỗi',async t=>{
  const {response,updates}=await scenario(t,{failSend:true})
  assert.equal((await response.json()).data.meetingUri,uri)
  assert.match(updates[0].last_error,/403/)
  assert.doesNotMatch(JSON.stringify(updates),/fixture|meet\.google\.com/)
})
