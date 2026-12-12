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
