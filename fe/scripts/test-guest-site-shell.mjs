import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const saved = new Map([
  ['eduportal-ui', 'mochi'],
  ['eduportal-theme', 'light']
])
const storage = {
  getItem: key => saved.get(key) ?? null,
  setItem: (key, value) => saved.set(key, String(value)),
  removeItem: key => saved.delete(key)
}

globalThis.localStorage = storage
globalThis.sessionStorage = storage
globalThis.CustomEvent = class {
  constructor(type, options = {}) {
    this.type = type
    this.detail = options.detail
  }
}

const windowListeners = new Map()
globalThis.window = {
  location: { hash: '#admin-guest-portal', search: '', pathname: '/' },
  history: { replaceState() {} },
  addEventListener(type, fn, opts) {
    if (!windowListeners.has(type)) windowListeners.set(type, [])
    const list = windowListeners.get(type)
    list.push(fn)
    opts?.signal?.addEventListener('abort', () => {
      const idx = list.indexOf(fn)
      if (idx >= 0) list.splice(idx, 1)
    }, { once: true })
  },
  matchMedia: () => ({ matches: false })
}

// Không đặt document.head để ui-flag.js và các view không dynamic-import CSS trong Node.
globalThis.document = {
  documentElement: { dataset: {}, style: {} },
  activeElement: null,
  body: null,
  addEventListener: () => {},
  dispatchEvent: () => {},
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null
}

const { state } = await import('../src/js/state.js')
const { api } = await import('../src/js/api.js')
const { renderSidebar } = await import('../src/js/components/sidebar.js')
const { renderNavbar } = await import('../src/js/components/navbar.js')
const {
  buildPlaces,
  placeLabel,
  findBranch,
  words
} = await import('../src/js/utils/guest-catalog.js')
const ui = await import('../src/js/views/admin-guest/ui.js')
const {
  renderAdminGuestPortalView,
  bindAdminGuestPortalEvents
} = await import('../src/js/views/admin-guest-portal.js')
const {
  renderGuestSiteView,
  bindGuestSiteEvents,
  resolveGuestSiteRoute
} = await import('../src/js/views/admin-guest/index.js')

const scriptDir = dirname(fileURLToPath(import.meta.url))
const guestSiteCss = readFileSync(resolve(scriptDir, '../src/css/admin-pro/pages/guest-site.css'), 'utf8')

function useAdmin(uiMode = 'mochi') {
  state.token = 'admin-token'
  state.user = { id: 'admin-1', role: 'ADMIN', fullName: 'Thầy Hoàng', username: 'admin' }
  saved.set('eduportal-ui', uiMode)
  window.location.search = ''
}

function collectRuleSelectors(css) {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const selectors = []
  function walk(block) {
    let cursor = 0
    while (cursor < block.length) {
      const open = block.indexOf('{', cursor)
      if (open < 0) break
      const prelude = block.slice(cursor, open).trim()
      let depth = 1
      let close = open + 1
      while (close < block.length && depth > 0) {
        if (block[close] === '{') depth++
        if (block[close] === '}') depth--
        close++
      }
      const body = block.slice(open + 1, close - 1)
      if (/^@(?:media|supports|layer)\b/.test(prelude)) walk(body)
      else if (prelude && !prelude.startsWith('@')) selectors.push(prelude)
      cursor = close
    }
  }
  walk(source)
  return selectors
}

function splitSelectorList(selectorList) {
  const selectors = []
  let start = 0
  let depth = 0
  for (let i = 0; i < selectorList.length; i++) {
    if (selectorList[i] === '(' || selectorList[i] === '[') depth++
    if (selectorList[i] === ')' || selectorList[i] === ']') depth--
    if (selectorList[i] === ',' && depth === 0) {
      selectors.push(selectorList.slice(start, i))
      start = i + 1
    }
  }
  selectors.push(selectorList.slice(start))
  return selectors
}

function createFakeElement(tag = 'div') {
  const listeners = new Map()
  const children = []
  const el = {
    tagName: tag.toUpperCase(),
    dataset: {},
    attributes: new Map(),
    innerHTML: '',
    textContent: '',
    value: '',
    checked: false,
    disabled: false,
    hidden: false,
    isConnected: true,
    children,
    className: '',
    open: false,
    get firstElementChild() { return children[0] || null },
    setAttribute(k, v) { this.attributes.set(k, String(v)) },
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null },
    append(...nodes) {
      for (const n of nodes) {
        children.push(n)
        n.parentElement = this
      }
    },
    appendChild(n) {
      children.push(n)
      n.parentElement = this
      return n
    },
    remove() {
      this.isConnected = false
      if (this.parentElement) {
        const idx = this.parentElement.children.indexOf(this)
        if (idx >= 0) this.parentElement.children.splice(idx, 1)
      }
    },
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, [])
      const list = listeners.get(type)
      list.push(fn)
      opts?.signal?.addEventListener('abort', () => {
        const idx = list.indexOf(fn)
        if (idx >= 0) list.splice(idx, 1)
      }, { once: true })
    },
    dispatch(type, event = {}) {
      const ev = {
        type,
        target: this,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true },
        ...event
      }
      for (const fn of [...(listeners.get(type) || [])]) fn(ev)
      return ev
    },
    focus() { document.activeElement = this },
    contains: () => true,
    querySelector: () => null,
    querySelectorAll: () => []
  }
  return el
}

test('guest-catalog: buildPlaces, placeLabel, findBranch, words xử lý đủ lớp, kì thi và dữ liệu thiếu', () => {
  const catalog = {
    classes: [
      { id: 'c-hoa-12', grade: 12, subject: 'Hóa', chapters: [{ id: 'ch-1', name: 'Ester', lessons: [{ id: 'l-1', name: 'Lipid' }] }], counts: { documents: 5, exams: 2 } },
      { id: 'c-toan-11', grade: 11, subject: 'Toán', chapters: [], counts: { documents: 3, exams: 1 } }
    ],
    tracks: [
      { id: 't-vact', code: 'VACT', name: 'V-ACT', fullName: 'ĐGNL ĐHQG TP.HCM', visible: false, chapters: [{ id: 'pt-1', name: 'Toán học', lessons: [{ id: 'cd-1', name: 'Đề thi thử' }] }], counts: { documents: 0, exams: 0 } }
    ]
  }

  const places = buildPlaces(catalog)
  assert.equal(places.length, 3)
  assert.deepEqual(places.map(p => [p.kind, p.name]), [
    ['class', 'Hóa 12'],
    ['class', 'Toán 11'],
    ['track', 'V-ACT']
  ])
  assert.equal(places[0].visible, true)
  assert.equal(places[2].visible, false)
  assert.equal(places[2].code, 'VACT')
  assert.equal(places[2].fullName, 'ĐGNL ĐHQG TP.HCM')

  // Chịu được tracks thiếu (backend cũ) hoặc đối số rỗng
  assert.equal(buildPlaces({ classes: catalog.classes }).length, 2)
  assert.deepEqual(buildPlaces(), [])

  // placeLabel không bao giờ ra "null"
  assert.equal(placeLabel({ track: { code: 'HSA', name: 'HSA' }, subject: null, grade: null }), 'HSA')
  assert.equal(placeLabel({ track: null, subject: 'Hóa', grade: 12 }), 'Hóa 12')
  assert.equal(placeLabel({ track: null, subject: null, grade: null }), '')
  assert.equal(placeLabel(null), '')
  assert.equal(placeLabel({}), '')

  // findBranch
  assert.deepEqual(findBranch(places, { classId: 'c-hoa-12', chapterId: 'ch-1', lessonId: 'l-1' }), {
    place: places[0],
    chapter: places[0].chapters[0],
    lesson: places[0].chapters[0].lessons[0]
  })
  assert.deepEqual(findBranch(places, { classId: 'c-hoa-12', chapterId: 'missing' }), {
    place: places[0],
    chapter: undefined,
    lesson: undefined
  })
  assert.deepEqual(findBranch(places, { classId: 'missing', chapterId: 'ch-1' }), {
    place: undefined,
    chapter: undefined,
    lesson: undefined
  })

  // words
  assert.deepEqual(words(places[0]), { chapter: 'Chương', lesson: 'Bài học', whole: 'Cả chương' })
  assert.deepEqual(words(places[2]), { chapter: 'Phần thi', lesson: 'Chủ đề', whole: 'Cả phần thi' })
})

test('ui: picker, pager, table, empty, failure escape HTML và giữ ngữ nghĩa chuẩn', () => {
  const xss = '"><img src=x onerror=alert(1)><script>1</script>'
  const places = buildPlaces({
    classes: [{
      id: `c${xss}`,
      subject: `Hóa${xss}`,
      grade: 12,
      counts: { documents: 12 },
      chapters: [{ id: `ch${xss}`, name: `Ester${xss}`, counts: { documents: 4 } }]
    }],
    tracks: [{
      id: 't1',
      code: 'HSA',
      name: `HSA${xss}`,
      counts: { documents: 3 },
      chapters: [{ id: 'pt1', name: `Phần${xss}`, counts: { documents: 3 } }]
    }]
  })

  const pickerHtml = ui.picker({
    places,
    classId: `c${xss}`,
    chapterId: `ch${xss}`,
    countKey: 'documents',
    unit: `tài liệu${xss}`
  })
  assert.doesNotMatch(pickerHtml, /<script|<img/)
  assert.match(pickerHtml, /Theo lớp/)
  assert.match(pickerHtml, /Kì thi riêng/)
  assert.match(pickerHtml, /Tất cả chương/)
  assert.match(pickerHtml, /data-place="[^"]*"[^>]*aria-pressed="true"/)
  assert.match(pickerHtml, /data-chapter="[^"]*"[^>]*aria-pressed="true"/)

  const trackPickerHtml = ui.picker({ places, classId: 't1', chapterId: '', countKey: 'exams', unit: 'đề' })
  assert.match(trackPickerHtml, /Tất cả phần thi/)
  assert.match(trackPickerHtml, /Phần thi của HSA/)

  const tableHtml = ui.table({
    caption: `Danh sách${xss}`,
    columns: [
      { label: `Tên${xss}`, width: '200px;color:red' },
      { label: 'Thao tác', srOnly: true, align: 'right' }
    ],
    rows: [{ cells: ['An toàn', '<button type="button">Sửa</button>'], selected: true }],
    minWidth: 640
  })
  assert.doesNotMatch(tableHtml, /<script|<img/)
  assert.match(tableHtml, /<table class="gs-table"/)
  assert.match(tableHtml, /data-label="Tên&quot;&gt;&lt;img/)
  assert.match(tableHtml, /class="is-selected"/)

  const pagerHtml = ui.pager({ page: 2, limit: 20, total: 95, unit: `tệp${xss}` })
  assert.doesNotMatch(pagerHtml, /<script|<img/)
  assert.match(pagerHtml, /<option value="10"/)
  assert.match(pagerHtml, /<option value="20" selected/)
  assert.match(pagerHtml, /<option value="50"/)
  assert.match(pagerHtml, /data-page="2"[^>]*aria-current="page"/)
  assert.equal(ui.pager({ page: 1, limit: 10, total: 0 }), '')

  const emptyHtml = ui.empty({ title: `Trống${xss}`, text: `Mô tả${xss}` })
  assert.doesNotMatch(emptyHtml, /<script|<img/)
  assert.match(emptyHtml, /m-mascot/)

  const failHtml = ui.failure({ text: `Lỗi${xss}` })
  assert.doesNotMatch(failHtml, /<script|<img/)
  assert.match(failHtml, /data-act="retry"/)
  assert.match(failHtml, /role="alert"/)
})

test('ui: bindPicker xử lý chọn, bỏ chọn khi bấm lại và giữ focus sau khi vẽ lại', () => {
  const container = createFakeElement('div')
  const focused = []
  const makeBtn = (attrs) => {
    const btn = createFakeElement('button')
    for (const [k, v] of Object.entries(attrs)) {
      btn.setAttribute(k, v)
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())
        btn.dataset[camel] = v
      }
    }
    btn.focus = () => { focused.push(attrs) }
    btn.closest = sel => (sel === '[data-place]' && 'data-place' in attrs) || (sel === '[data-chapter]' && 'data-chapter' in attrs) ? btn : null
    return btn
  }

  let currentPlaceBtn = makeBtn({ 'data-place': 'c1', 'aria-pressed': 'false' })
  let currentChapterBtn = makeBtn({ 'data-chapter': 'ch1', 'aria-pressed': 'false' })
  container.querySelector = sel => {
    if (sel === '[data-place][aria-pressed="true"]' && currentPlaceBtn.getAttribute('aria-pressed') === 'true') return currentPlaceBtn
    if (sel === '[data-place="c1"]') return currentPlaceBtn
    if (sel === '[data-chapter="ch1"]') return currentChapterBtn
    return null
  }

  const events = []
  const ac = new AbortController()
  ui.bindPicker(container, {
    signal: ac.signal,
    onChange(next) {
      events.push(next)
      // Giả lập vẽ lại đồng bộ thay nút DOM mới
      currentPlaceBtn = makeBtn({ 'data-place': 'c1', 'aria-pressed': String(next.classId === 'c1') })
      currentChapterBtn = makeBtn({ 'data-chapter': 'ch1', 'aria-pressed': String(next.chapterId === 'ch1') })
    }
  })

  // Bấm chọn lớp c1
  container.dispatch('click', { target: currentPlaceBtn })
  assert.deepEqual(events.at(-1), { classId: 'c1', chapterId: '' })
  assert.equal(focused.at(-1)['data-place'], 'c1')

  // Bấm chọn chương ch1
  container.dispatch('click', { target: currentChapterBtn })
  assert.deepEqual(events.at(-1), { classId: 'c1', chapterId: 'ch1' })
  assert.equal(focused.at(-1)['data-chapter'], 'ch1')

  // Bấm lại chương đang chọn -> bỏ chọn chương
  container.dispatch('click', { target: currentChapterBtn })
  assert.deepEqual(events.at(-1), { classId: 'c1', chapterId: '' })

  // Bấm lại lớp đang chọn -> bỏ chọn lớp
  container.dispatch('click', { target: currentPlaceBtn })
  assert.deepEqual(events.at(-1), { classId: '', chapterId: '' })

  ac.abort()
})

test('ui: flipSwitch khóa khi lưu, lỗi thì trả về trạng thái cũ và toast có "Thử lại"', async () => {
  const input = { checked: true, disabled: false, isConnected: true }
  const toasts = []
  let calls = 0
  const ok = await ui.flipSwitch(input, async () => {
    calls++
    assert.equal(input.disabled, true, 'phải khóa switch trong lúc lưu')
    if (calls === 1) throw new Error('Mất kết nối')
  }, {
    toast: (msg, opts) => toasts.push({ msg, opts })
  })

  assert.equal(ok, false)
  assert.equal(input.checked, false, 'lỗi phải trả về trạng thái cũ')
  assert.equal(input.disabled, false)
  assert.equal(toasts.length, 1)
  assert.equal(toasts[0].opts.actionLabel, 'Thử lại')

  const retryOk = await toasts[0].opts.onAction()
  assert.equal(retryOk, true)
  assert.equal(input.checked, true)
  assert.equal(input.disabled, false)
})

test('classic render y hệt phiên bản trước khi tắt ADMIN Pro', () => {
  useAdmin('classic')
  window.location.hash = '#admin-guest-portal?tab=documents'

  const actual = renderAdminGuestPortalView()
  const expected = `<div class="app-layout " data-role="ADMIN" data-route="admin-guest-portal">
    ${renderSidebar('admin-guest-portal')}
    <div class="main-content">${renderNavbar('Quản trị / Cổng học tập cho khách')}
      <div class="content-body"><div id="admin-guest-portal">
        <section><header></header><div class="gp-filters"></div>
          <div class="gp-notice" role="status"></div><div class="gp-list" aria-live="polite">Đang tải…</div>
        </section>
        <dialog aria-labelledby="gp-modal-title"></dialog>
      </div></div>
    </div></div>`

  assert.equal(actual, expected)
  assert.doesNotMatch(actual, /id="guest-site"/)
})

test('shell Site khách: xử lý tab, tab lạ -> documents, view=upload, và mount/cleanup', async () => {
  useAdmin('mochi')

  // Tab lạ -> documents
  window.location.hash = '#admin-guest-portal?tab=la-hoac-cu'
  assert.equal(resolveGuestSiteRoute().tab.id, 'documents')
  assert.equal(resolveGuestSiteRoute().view, 'documents')
  const htmlUnknown = renderAdminGuestPortalView()
  assert.match(htmlUnknown, /id="guest-site" data-tab="documents" data-view="documents"/)
  assert.match(htmlUnknown, /href="#admin-guest-portal\?tab=documents" aria-current="page"/)

  // view=upload chỉ hoạt động dưới documents
  window.location.hash = '#admin-guest-portal?tab=documents&view=upload'
  assert.equal(resolveGuestSiteRoute().view, 'upload')
  const htmlUpload = renderGuestSiteView()
  assert.match(htmlUpload, /data-tab="documents" data-view="upload"/)
  assert.match(htmlUpload, /href="#admin-guest-portal\?tab=documents" aria-current="page"/)

  window.location.hash = '#admin-guest-portal?tab=exams&view=upload'
  assert.equal(resolveGuestSiteRoute().view, 'exams')
})

test('ctx: updateParams không gây hashchange, catalog cache, double-bind và dọn dẹp khi rời màn', async t => {
  useAdmin('mochi')
  window.location.hash = '#admin-guest-portal?tab=documents&q=cu'
  windowListeners.clear()

  const head = createFakeElement('header')
  const body = createFakeElement('div')
  const toaster = createFakeElement('div')
  const root = createFakeElement('div')
  root.id = 'guest-site'
  root.querySelector = sel => ({
    '[data-gs-head]': head,
    '[data-gs-body]': body,
    '[data-gs-toaster]': toaster,
    '.gs-tab[aria-current="page"]': null
  })[sel] || null

  t.mock.method(document, 'getElementById', id => (id === 'guest-site' ? root : null))

  const replaced = []
  t.mock.method(window.history, 'replaceState', (_s, _t, url) => replaced.push(url))

  let catalogCalls = 0
  t.mock.method(api, 'guestList', async (resource) => {
    if (resource === 'catalog') {
      catalogCalls++
      return { classes: [{ id: 'c1', grade: 12, subject: 'Hóa', chapters: [] }], tracks: [] }
    }
    return { items: [], total: 0 }
  })

  let mountedCtx = null
  let mountCount = 0
  let cleanedUp = 0
  const cleanup = bindGuestSiteEvents({
    screenLoaders: {
      documents: async () => ({
        async mount(ctx) {
          mountCount++
          mountedCtx = ctx
          ctx.setHead({ title: 'Tài liệu <ok>', subtitle: 'Phụ đề' })
          return () => { cleanedUp++ }
        }
      })
    }
  })

  // Gọi bind lần 2 trên cùng DOM không nhân đôi
  assert.equal(bindGuestSiteEvents(), null)

  await new Promise(resolve => setImmediate(resolve))
  assert.equal(mountCount, 1)
  assert.ok(mountedCtx)
  assert.match(head.innerHTML, /Tài liệu &lt;ok&gt;/)

  // updateParams dùng replaceState, bỏ khóa rỗng, không đổi location.hash
  const hashBefore = window.location.hash
  let hashchangeFired = false
  window.addEventListener('hashchange', () => { hashchangeFired = true })
  mountedCtx.updateParams({ q: '', page: 2, classId: 'c1' })
  assert.equal(hashBefore, window.location.hash)
  assert.equal(hashchangeFired, false)
  assert.equal(replaced.length, 1)
  assert.match(replaced[0], /#admin-guest-portal\?tab=documents&page=2&classId=c1/)
  assert.doesNotMatch(replaced[0], /\bq=/)

  // catalog cache trong lần mount
  await mountedCtx.catalog()
  await mountedCtx.catalog()
  assert.equal(catalogCalls, 1)
  const places = await mountedCtx.places()
  assert.equal(places[0].name, 'Hóa 12')
  await mountedCtx.catalog({ force: true })
  assert.equal(catalogCalls, 2)

  // Rời màn (cleanup) -> abort signal & chạy hàm dọn dẹp
  assert.equal(mountedCtx.alive(), true)
  cleanup()
  assert.equal(mountedCtx.signal.aborted, true)
  assert.equal(mountedCtx.alive(), false)
  assert.equal(cleanedUp, 1)
})

test('tab cũ (results/accounts) dùng lại nội dung admin-guest-portal dưới thanh tab mới', async t => {
  useAdmin('mochi')
  window.location.hash = '#admin-guest-portal?tab=accounts'
  windowListeners.clear()

  const head = createFakeElement('header')
  const body = createFakeElement('div')
  const toaster = createFakeElement('div')
  const root = createFakeElement('div')
  root.id = 'guest-site'

  const legacyHeader = createFakeElement('header')
  const legacyFilters = createFakeElement('div')
  const legacyList = createFakeElement('div')
  const legacyNotice = createFakeElement('div')
  const legacyDialog = createFakeElement('dialog')
  const legacyRoot = createFakeElement('div')
  legacyRoot.id = 'admin-guest-portal'
  legacyRoot.querySelector = sel => ({
    header: legacyHeader,
    '.gp-filters': legacyFilters,
    '.gp-list': legacyList,
    '.gp-notice': legacyNotice,
    dialog: legacyDialog
  })[sel] || null

  root.querySelector = sel => ({
    '[data-gs-head]': head,
    '[data-gs-body]': body,
    '[data-gs-toaster]': toaster,
    '.gs-tab[aria-current="page"]': null
  })[sel] || null

  t.mock.method(document, 'getElementById', id => {
    if (id === 'guest-site') return root
    if (id === 'admin-guest-portal') return legacyRoot
    return null
  })

  let requestedTab = null
  t.mock.method(api, 'guestList', async resource => {
    requestedTab = resource
    return { items: [], total: 0 }
  })

  const cleanup = bindGuestSiteEvents()
  await new Promise(resolve => setImmediate(resolve))

  assert.equal(head.hidden, true)
  assert.match(body.innerHTML, /<div class="gs-legacy"><div id="admin-guest-portal">/)
  assert.equal(requestedTab, 'accounts')
  cleanup?.()
})

test('thiếu file màn lười hiện trạng thái lỗi có nút thử lại', async t => {
  useAdmin('mochi')
  window.location.hash = '#admin-guest-portal?tab=documents'
  windowListeners.clear()

  const head = createFakeElement('header')
  const body = createFakeElement('div')
  const toaster = createFakeElement('div')
  const root = createFakeElement('div')
  root.id = 'guest-site'
  root.querySelector = sel => ({
    '[data-gs-head]': head,
    '[data-gs-body]': body,
    '[data-gs-toaster]': toaster,
    '.gs-tab[aria-current="page"]': null
  })[sel] || null
  t.mock.method(document, 'getElementById', id => (id === 'guest-site' ? root : null))

  const cleanup = bindGuestSiteEvents()
  await new Promise(resolve => setImmediate(resolve))

  assert.match(body.innerHTML, /gs-state-error/)
  assert.match(body.innerHTML, /data-act="retry"/)
  cleanup?.()
})

test('guest-site.css chỉ dùng selector dưới html[data-admin-ui="pro"] #guest-site và không có màu cứng', () => {
  const selectors = collectRuleSelectors(guestSiteCss)
  assert.ok(selectors.length > 0)
  for (const selectorList of selectors) {
    for (const selector of splitSelectorList(selectorList)) {
      assert.match(
        selector.trim(),
        /^html\[data-admin-ui="pro"\] #guest-site\b/,
        `Selector chưa scope: ${selector.trim()}`
      )
    }
  }
  assert.doesNotMatch(guestSiteCss, /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/, 'Không dùng màu cứng trong guest-site.css')
  assert.match(guestSiteCss, /@media\s*\(max-width:\s*720px\)/)
  assert.match(guestSiteCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/)
})
