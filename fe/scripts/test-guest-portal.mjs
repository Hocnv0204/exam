import test from 'node:test'
import assert from 'node:assert/strict'

globalThis.localStorage = { getItem: () => null, setItem() {} }
globalThis.sessionStorage = globalThis.localStorage
globalThis.window = globalThis
globalThis.location = { hash: '#guest-library' }
globalThis.addEventListener = () => {}
globalThis.document = {
  documentElement: { dataset: {}, style: {} },
  addEventListener() {}, dispatchEvent() {}, querySelector: () => null, querySelectorAll: () => []
}

const { api } = await import('../src/js/api.js')
const { state } = await import('../src/js/state.js')
const { progress,todayVN } = await import('../src/js/utils/guest-learning.js')
const { renderGuestPortalView, bindGuestPortalEvents } = await import('../src/js/views/guest-portal.js')
const { createVisitTracker, guestPage } = await import('../src/js/utils/guest-visits.js')

test('Chỉ tính các trang dành cho khách, tách xem lại bài thi khỏi học thử', () => {
  const params = new URLSearchParams('trial=true')
  for (const route of ['admin-dashboard','login','shared-report','exam-room']) {
    assert.equal(guestPage(route,params,{}),null)
  }
  for (const role of ['ADMIN','STUDENT']) {
    assert.equal(guestPage('gioi-thieu',params,{user:{role},token:'token'}),null)
  }
  assert.equal(guestPage('assignment-review',params,{}),'trial')
  assert.equal(guestPage('assignment-review',new URLSearchParams(),{user:{isGuest:true}}),null)
  assert.equal(guestPage('guest-results',params,{}),null)
  assert.equal(guestPage('guest-results',params,{user:{isGuest:true}}),'results')
  assert.equal(guestPage('roadmap-math-11',params,{}),'roadmap')
})

test('Một phiên qua nhiều tab, F5 và đổi bộ lọc; hết hạn sau 30 phút không hoạt động', async t => {
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-18T03:00:00Z')})
  const seen = []
  let saved, touch
  const env = {crypto,addEventListener(type, fn){ if (type==='keydown') touch=fn },
    localStorage:{getItem:()=>saved,setItem:(_,v)=>{saved=v}}}
  const tab = () => createVisitTracker(data=>seen.push(data),env)
  const first = tab()
  await first('intro')
  await tab()('intro')
  await tab()('library')
  await first('library')
  t.mock.timers.tick(29*60000)
  touch()
  t.mock.timers.tick(2*60000)
  await first('exams')
  assert.deepEqual(seen.map(x=>x.page),['intro','library','exams'])
  assert.equal(new Set(seen.map(x=>x.sessionId)).size,1)
  t.mock.timers.tick(30*60000)
  await first('intro')
  assert.equal(seen.length,4)
  assert.notEqual(seen[3].sessionId,seen[0].sessionId)
})

test('Chặn storage, gửi lỗi rồi thử lại và chuyển trang trong khi request cũ chưa xong', async () => {
  const seen = []
  let finish
  const track = createVisitTracker(async data=>{
    seen.push(data)
    if (seen.length===1) throw Error('offline')
    if (seen.length===2) await new Promise(resolve=>{finish=resolve})
  },{crypto,addEventListener(){},get localStorage(){throw Error('blocked')}})
  await assert.rejects(track('intro'),/offline/)
  const pending = track('intro')
  await track('intro')
  await track('trial')
  finish()
  await pending
  await track('trial')
  assert.deepEqual(seen.map(x=>x.page),['intro','intro','trial'])
  assert.equal(new Set(seen.map(x=>x.sessionId)).size,1)
})

test('Ghi nhận ẩn danh không gửi Authorization, lỗi thống kê không làm đăng xuất', async t => {
  state.user = null
  state.token = null
  const requests = []
  t.mock.method(globalThis,'fetch',async (_,init)=>{
    requests.push(init)
    return init.headers.Authorization ? new Response('',{status:401}) : Response.json({success:true,data:{recorded:true}})
  })
  const visit = () => api.guestAction('visit',{page:'intro',sessionId:crypto.randomUUID()},{silent:true})
  await visit()
  assert.equal(requests[0].headers.Authorization,undefined)
  state.user = {isGuest:true}
  state.token = 'guest'
  await assert.rejects(visit())
  assert.equal(requests[1].headers.Authorization,'Bearer guest')
  assert.equal(state.token,'guest')
  state.user = null
  state.token = null
})

test('Ngày VN, chuỗi không đếm trùng, làm đúng lần sau loại câu sai khỏi sổ',()=>{
  assert.equal(todayVN(Date.parse('2026-12-11T17:00:00Z')),'2026-12-12')
  const results = [12,12,11,10,8].map((d,i)=>({daily:true,date:`2026-12-${String(d).padStart(2,'0')}`,
    questions:[{id:'q',lessonId:'l',homeworkId:'h',correct:i===0}]}))
  const stats = progress(results,'2026-12-13')
  assert.equal(stats.streak,3)
  assert.equal(stats.wrong.length,0)
  assert.equal(stats.topics[0].count,5)
  assert.equal(progress(results,'2026-12-14').streak,0)
  assert.equal(progress(results,'2026-12-14').best,3)
})

test('Chỉ tài khoản khách có liên kết và vùng tải kết quả cá nhân', () => {
  location.hash = '#guest-results'
  for (const user of [null, { role: 'STUDENT' }, { role: 'ADMIN' }]) {
    state.user = user
    assert.doesNotMatch(renderGuestPortalView(), /href="#guest-results"|data-list/)
  }
  state.user = { isGuest: true, fullName: '"><img src=x>' }
  const html = renderGuestPortalView()
  assert.match(html, /href="#guest-results"/)
  assert.match(html, /data-list/)
  assert.doesNotMatch(html, /<img/)
})

test('Đổi lớp khi đang tải: bỏ kết quả cũ kể cả khi API không hỗ trợ hủy', async () => {
  state.user = null
  location.hash = '#guest-library'
  const listeners = {}
  const list = {}
  const root = {
    isConnected: true,
    dataset: { resource: 'documents' },
    addEventListener: (name, fn) => { listeners[name] = fn },
    querySelectorAll: () => [],
    querySelector: selector => ({ '[data-list]': list, '[data-tools]': {}, '[data-subjects]': {} })[selector]
  }
  document.querySelector = () => root
  let finishOld
  const old = new Promise(resolve => { finishOld = resolve })
  const page = title => ({ items: [{ id: 'pdf', title, kind: 'THEORY', sizeBytes: 100, downloads: 0 }], total: 1, page: 1, limit: 5 })
  api.guestList = async (resource, params) => {
    if (resource === 'catalog') return { classes: [] }
    return params.grade === 12 ? old : page('Lớp 11 <script>')
  }
  const initial = bindGuestPortalEvents()
  await new Promise(resolve => setImmediate(resolve))
  listeners.change({ target: { dataset: { filter: 'grade' }, value: '11' } })
  await new Promise(resolve => setImmediate(resolve))
  assert.match(list.innerHTML, /Lớp 11 &lt;script&gt;/)
  finishOld(page('Lớp 12'))
  await initial
  assert.doesNotMatch(list.innerHTML, /Lớp 12|<script>/)
  assert.match(list.innerHTML, /Lớp 11/)
})
