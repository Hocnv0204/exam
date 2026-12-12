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
const { renderGuestPortalView, bindGuestPortalEvents } = await import('../src/js/views/guest-portal.js')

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
