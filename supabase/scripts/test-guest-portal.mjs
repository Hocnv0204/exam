import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { transformSync } from '../../fe/node_modules/esbuild/lib/main.js'
import * as responses from '../shared/response-helper.ts'
import * as logic from '../functions/guest-portal/logic.ts'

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
    ...responses,...logic,URL,console,serve:fn=>{handle=fn},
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
    if (role!=='guest') assert.equal((await request('resource=results')).status,denied)
    assert.equal(calls.length,0)
  }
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
