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
const { progress,todayVN,practiceHash,readPractice } = await import('../src/js/utils/guest-learning.js')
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
  assert.equal(guestPage('guest-practice',new URLSearchParams('from=library'),{}),'library')
  assert.equal(guestPage('guest-practice',new URLSearchParams('homeworkId=h'),{}),'exams')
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

test('Kì thi riêng ngang cấp với môn, không phụ thuộc lớp, chỉ hiện khi có nội dung', async t => {
  const original = { hash: location.hash, user: state.user }
  t.after(() => {
    location.hash = original.hash
    state.user = original.user
  })
  state.user = null
  location.hash = '#guest-library'
  const listeners = {}
  const subjects = {}, tools = {}, list = {}
  const root = {
    isConnected: true,
    dataset: { resource: 'documents' },
    addEventListener: (name, fn) => { listeners[name] = fn },
    querySelectorAll: () => [],
    querySelector: selector => ({ '[data-list]': list, '[data-tools]': tools, '[data-subjects]': subjects })[selector]
  }
  t.mock.method(document, 'querySelector', () => root)
  const classes = [
    { id: 'toan', subject: 'Toán', grade: 12, chapters: [{ id: 'ham-so', name: 'Hàm số', lessons: [{ id: 'cuc-tri', name: 'Cực trị <b>' }] }] },
    { id: 'hoa', subject: 'Hóa', grade: 12, chapters: [] },
    { id: 'toan11', subject: 'Toán', grade: 11, chapters: [] }
  ]
  const part = (id, name, documents, exams, lessons = [{ id: `${id}-thu`, name: 'Đề thi thử' }]) => ({ id, name, lessons, counts: { documents, exams } })
  const tracks = [
    { id: 'hsa', code: 'HSA', name: 'HSA', counts: { documents: 6, exams: 0 }, chapters: [
      part('hsa-toan', 'Toán <i>', 3, 0), part('hsa-hoa', 'Khoa học', 3, 0, [{ id: 'h1', name: 'Vô cơ' }, { id: 'h2', name: 'Hữu cơ' }]), part('hsa-anh', 'Tiếng Anh', 0, 0)] },
    { id: 'vact', code: 'VACT', name: 'V-ACT', counts: { documents: 0, exams: 2 }, chapters: [part('vact-toan', 'Toán học', 0, 2)] }
  ]
  let query, items = []
  t.mock.method(api, 'guestList', async (resource, params) => {
    if (resource === 'catalog') return { classes, tracks }
    query = params
    return { items, total: items.length, page: 1, limit: 5 }
  })
  const click = dataset => listeners.click({ target: { closest: () => ({ dataset }) } })
  const values = attr => [...subjects.innerHTML.matchAll(new RegExp(`data-${attr}="([^"]*)"`, 'g'))].map(m => m[1])
  const options = key => [...(tools.innerHTML.match(new RegExp(`data-filter="${key}"[\\s\\S]*?</select>`))?.[0] || '')
    .matchAll(/<option value="([^"]*)"/g)].map(m => m[1])
  const choose = (filter, value) => listeners.change({ target: { dataset: { filter }, value } })

  await bindGuestPortalEvents()
  assert.deepEqual(values('track'), ['HSA'])
  await click({ class: 'toan' })
  assert.deepEqual(options('chapterId'), ['', 'ham-so'])
  assert.deepEqual(options('lessonId'), [])
  choose('chapterId', 'ham-so')
  assert.deepEqual(options('lessonId'), ['', 'cuc-tri'])
  assert.match(tools.innerHTML, /Cực trị &lt;b&gt;/)
  choose('lessonId', 'cuc-tri')
  assert.deepEqual([query.grade, query.classId, query.chapterId, query.lessonId], [12, 'toan', 'ham-so', 'cuc-tri'])
  assert.match(tools.innerHTML, /value="cuc-tri" selected/)
  choose('chapterId', '')
  assert.deepEqual([query.classId, query.chapterId, query.lessonId], ['toan', undefined, undefined])

  await click({ track: 'HSA' })
  assert.deepEqual([query.grade, query.classId, query.chapterId], [undefined, 'hsa', undefined])
  assert.deepEqual(values('branch'), ['', 'hsa-toan', 'hsa-hoa'])
  assert.match(subjects.innerHTML, /Toán &lt;i&gt;/)
  assert.deepEqual(options('chapterId'), [])
  assert.match(subjects.innerHTML, /data-track="HSA"[^>]*aria-pressed="true"/)
  assert.doesNotMatch(subjects.innerHTML, /data-class=[^>]*aria-pressed="true"/)
  await click({ branch: 'hsa-toan' })
  assert.deepEqual([query.classId, query.chapterId], ['hsa', 'hsa-toan'])
  assert.deepEqual(options('lessonId'), [])
  await click({ branch: 'hsa-hoa' })
  assert.deepEqual(options('lessonId'), ['', 'h1', 'h2'])

  items = [{ id: 'd', title: 'Đề HSA', kind: 'REVIEW', classId: 'hsa', chapterId: 'hsa-toan', lessonId: null, grade: null, subject: null,
    track: { code: 'HSA', name: 'HSA' }, sizeBytes: 1, downloads: 0 }]
  await click({ branch: '' })
  assert.match(list.innerHTML, /HSA · Toán &lt;i&gt;/)
  assert.doesNotMatch(list.innerHTML, /null|undefined|#guest-exams/)

  choose('grade', '11')
  assert.deepEqual([query.grade, query.classId, query.chapterId], [11, undefined, undefined])
  assert.deepEqual(values('track'), ['HSA'])

  root.dataset.resource = 'exams'
  items = []
  await bindGuestPortalEvents()
  assert.deepEqual(values('track'), ['VACT'])
  assert.match(subjects.innerHTML, /V-ACT/)
})

test('Phòng thi và kết quả nêu đúng quyền làm bài, mức điểm và bài chờ chấm', async t => {
  const original = { hash: location.hash, user: state.user }
  t.after(() => {
    location.hash = original.hash
    state.user = original.user
  })
  const list = {}
  async function show(resource, user, items) {
    state.user = user
    location.hash = `#guest-${resource}`
    const root = {
      isConnected: true, dataset: { resource }, addEventListener() {}, querySelectorAll: () => [],
      querySelector: selector => ({ '[data-list]': list, '[data-tools]': {}, '[data-subjects]': {} })[selector]
    }
    t.mock.method(document, 'querySelector', () => root)
    t.mock.method(api, 'guestList', async name => name === 'catalog' ? { classes: [] } : { items, total: items.length, page: 1, limit: 5 })
    await bindGuestPortalEvents()
    return list.innerHTML.split('<article').slice(1)
  }
  const exam = (id, allowGuestPractice, attempts = 0) => ({ id, title: id, subject: 'Toán', grade: 12, allowGuestPractice, attempts, bestScore: null })
  const [open, locked] = await show('exams', null, [exam('mo', true), exam('khoa', false)])
  assert.match(open, /Luyện không cần tài khoản[\s\S]*data-practice="mo"/)
  assert.match(locked, /Cần tài khoản/)
  assert.doesNotMatch(locked, /data-practice/)

  const member = { id: 'g', isGuest: true }
  const [todo, done] = await show('exams', member, [exam('a', false), exam('b', false, 1)])
  assert.match(todo, /Chưa thi/)
  assert.doesNotMatch(todo, /Cần tài khoản/)
  assert.match(done, /Đã thi[\s\S]*Thi lại/)

  const rows = await show('results', member, [[8, 10], [4, 5], [5, 10], [4.9, 10], [null, 10]]
    .map(([score, maxScore]) => ({ submissionId: 's', title: 'x', score, maxScore, submittedAt: '2026-12-20T00:00:00Z' })))
  assert.deepEqual(rows.map(row => row.match(/data-band="(\w+)"/)[1]), ['high', 'high', 'mid', 'low', 'none'])
  assert.match(rows[4], /Chờ chấm/)
})

test('Địa chỉ trang luyện tập giữ đúng tham số gửi API và nơi quay lại', async () => {
  const read = hash => readPractice(new URLSearchParams(hash.split('?')[1]))
  assert.deepEqual(read(practiceHash({ mode: 'daily', grade: 11 }, 'library')), { options: { mode: 'daily', grade: 11 }, from: 'library' })
  assert.deepEqual(read(practiceHash({ mode: 'exam', homeworkId: 'h' })), { options: { mode: 'exam', homeworkId: 'h' }, from: 'exams' })
  const redo = { mode: 'exam', homeworkId: 'h', ids: ['a', 'b'] }
  assert.deepEqual(read(practiceHash(redo)).options, redo)
  assert.equal(read('#guest-practice').options, null)

  const { renderGuestPracticeView } = await import('../src/js/views/guest-practice.js')
  const hash = location.hash
  location.hash = '#guest-practice?homeworkId="><img src=x>&from=<script>'
  const html = renderGuestPracticeView()
  location.hash = hash
  assert.match(html, /href="#guest-exams"/)
  assert.doesNotMatch(html, /<img|<script|<dialog/)
})
