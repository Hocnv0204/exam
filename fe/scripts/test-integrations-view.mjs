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

globalThis.document = {
  head: null,
  documentElement: { dataset: { theme: 'light' }, style: {} },
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => {},
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null
}

globalThis.window = {
  location: { hash: '#integrations', search: '', origin: 'http://localhost', pathname: '/' },
  history: { replaceState: () => {} },
  addEventListener: () => {},
  removeEventListener: () => {},
  matchMedia: () => ({ matches: false })
}

const { state } = await import('../src/js/state.js')
const { api } = await import('../src/js/api.js')
const {
  renderIntegrationsView,
  bindIntegrationsEvents,
  showGoogleOAuthBanner
} = await import('../src/js/views/integrations.js')
const { renderZaloCard } = await import('../src/js/views/class-zalo-settings.js')
const {
  renderTelegramCard,
  renderTelegramConfigUI,
  bindTelegramSettings
} = await import('../src/js/views/class-telegram-settings.js')

const scriptDir = dirname(fileURLToPath(import.meta.url))
const integrationsCss = readFileSync(resolve(scriptDir, '../src/css/admin-pro/pages/integrations.css'), 'utf8')
const classDetailsSrc = readFileSync(resolve(scriptDir, '../src/js/views/class-details.js'), 'utf8')
const curriculumSrc = readFileSync(resolve(scriptDir, '../src/js/views/curriculum.js'), 'utf8')

function setAdminState({ ui = 'mochi' } = {}) {
  saved.set('eduportal-ui', ui)
  state.token = 'admin-token'
  state.user = { id: 'admin-1', role: 'ADMIN', fullName: 'Thầy Hoàng', username: 'admin' }
}

function makeStubEl(id = '', { isProCard = false } = {}) {
  const el = {
    id,
    isConnected: true,
    dataset: {},
    style: {},
    value: '',
    disabled: false,
    _html: '',
    classList: {
      contains: cls => (isProCard ? cls === 'ap-tab-card' : false),
      add: () => {},
      remove: () => {},
      toggle: () => {}
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    removeEventListener: () => {},
    getAttribute: () => null,
    set innerHTML(v) { this._html = v },
    get innerHTML() { return this._html }
  }
  return el
}

function createIntegrationsDom({ isPro = true } = {}) {
  const elements = new Map()
  const ensure = (id, opts) => {
    if (!elements.has(id)) elements.set(id, makeStubEl(id, opts))
    return elements.get(id)
  }

  const googleCard = ensure('integrations-google-card', { isProCard: isPro })
  const zaloBotsCard = ensure('integrations-zalo-bots-card', { isProCard: isPro })
  const classSection = ensure('integrations-class-section', { isProCard: isPro })
  const googlePanelEl = ensure('integrations-google-panel')
  const zaloBotsPanelEl = ensure('integrations-zalo-bots-panel')
  const classPickerEl = ensure('integrations-class-picker')
  const classPanelsEl = ensure('integrations-class-panels')

  // Google panel sub-elements created dynamically when shell mounts
  let googleBannerSlot = makeStubEl('google-oauth-banner-slot')
  let googleRedirectGuide = makeStubEl('google-redirect-uri-guide')
  let googleListContainer = makeStubEl('google-accounts-list-container')
  let googleConnectBtn = makeStubEl('btn-google-account-connect')

  googlePanelEl.querySelector = sel => {
    if (sel === '#google-oauth-banner-slot') return googleBannerSlot
    if (sel === '#google-redirect-uri-guide') return googleRedirectGuide
    if (sel === '#google-accounts-list-container') return googleListContainer
    if (sel === '#btn-google-account-connect') return googleConnectBtn
    return null
  }

  // Zalo bots panel sub-elements
  let zaloBotsListContainer = makeStubEl('zalo-bots-list-container')
  let zaloBotAddForm = { onsubmit: null }
  let zaloBotTokenInput = makeStubEl('zalo-bot-token-input')
  let zaloBotAddBtn = makeStubEl('btn-zalo-bot-add')

  zaloBotsPanelEl.querySelector = sel => {
    if (sel === '#zalo-bots-list-container') return zaloBotsListContainer
    if (sel === '#zalo-bot-add-form') return zaloBotAddForm
    if (sel === '#zalo-bot-token-input') return zaloBotTokenInput
    if (sel === '#btn-zalo-bot-add') return zaloBotAddBtn
    return null
  }

  // Class picker sub-elements
  let classSelectEl = null
  Object.defineProperty(classPickerEl, 'innerHTML', {
    get() { return this._html },
    set(html) {
      this._html = html
      const selectedMatch = html.match(/<option value="([^"]+)" selected>/)
      classSelectEl = html.includes('id="integrations-class-select"')
        ? {
            id: 'integrations-class-select',
            value: selectedMatch ? selectedMatch[1] : '',
            onchange: null
          }
        : null
    }
  })
  classPickerEl.querySelector = sel => (sel === '#integrations-class-select' ? classSelectEl : null)

  // Class panels sub-elements (zalo + telegram)
  let retryClassesBtn = null
  let zaloCardEl = null
  let zaloBodyEl = null
  let tgCardEl = null
  let tgBodyEl = null

  Object.defineProperty(classPanelsEl, 'innerHTML', {
    get() { return this._html },
    set(html) {
      this._html = html
      retryClassesBtn = html.includes('id="btn-integrations-classes-retry"') ? makeStubEl('btn-integrations-classes-retry') : null
      zaloCardEl = html.includes('id="zalo-config-card"') ? makeStubEl('zalo-config-card', { isProCard: html.includes('ap-tab-card') }) : null
      zaloBodyEl = html.includes('id="zalo-config-body"') ? makeStubEl('zalo-config-body') : null
      tgCardEl = html.includes('id="telegram-config-card"') ? makeStubEl('telegram-config-card', { isProCard: html.includes('ap-tab-card') }) : null
      tgBodyEl = html.includes('id="telegram-config-body"') ? makeStubEl('telegram-config-body') : null
    }
  })
  classPanelsEl.querySelector = sel => (sel === '#btn-integrations-classes-retry' ? retryClassesBtn : null)

  const doc = {
    ...globalThis.document,
    getElementById(id) {
      if (id === 'integrations-google-card') return googleCard
      if (id === 'integrations-zalo-bots-card') return zaloBotsCard
      if (id === 'integrations-class-section') return classSection
      if (id === 'integrations-google-panel') return googlePanelEl
      if (id === 'integrations-zalo-bots-panel') return zaloBotsPanelEl
      if (id === 'integrations-class-picker') return classPickerEl
      if (id === 'integrations-class-panels') return classPanelsEl
      if (id === 'zalo-config-card') return zaloCardEl
      if (id === 'zalo-config-body') return zaloBodyEl
      if (id === 'telegram-config-card') return tgCardEl
      if (id === 'telegram-config-body') return tgBodyEl
      return null
    }
  }

  return {
    doc,
    googlePanelEl,
    googleBannerSlot,
    googleRedirectGuide,
    googleListContainer,
    zaloBotsPanelEl,
    zaloBotsListContainer,
    classPickerEl,
    classPanelsEl,
    getClassSelect: () => classSelectEl,
    getRetryClassesBtn: () => retryClassesBtn,
    getZaloBody: () => zaloBodyEl,
    getTgBody: () => tgBodyEl,
    disconnect: () => {
      googlePanelEl.isConnected = false
      zaloBotsPanelEl.isConnected = false
      classPanelsEl.isConnected = false
    }
  }
}

test('renderIntegrationsView render đủ 3 khu và id chính cho cả Pro và Classic', () => {
  for (const ui of ['mochi', 'classic']) {
    setAdminState({ ui })
    const html = renderIntegrationsView()
    assert.match(html, /Kết nối &amp; Bot/)
    assert.match(html, /Tài khoản Google \(Meet\)/)
    assert.match(html, /Bot Zalo/)
    assert.match(html, /Nhóm Zalo &amp; Telegram theo lớp/)
    assert.match(html, /id="integrations-google-panel"/)
    assert.match(html, /id="integrations-zalo-bots-panel"/)
    assert.match(html, /id="integrations-class-picker"/)
    assert.match(html, /id="integrations-class-panels"/)
    if (ui === 'mochi') {
      assert.match(html, /id="integrations"[^>]*data-route="integrations"[^>]*data-role="ADMIN"/)
    } else {
      assert.doesNotMatch(html, /id="integrations"/)
    }
  }
})

test('renderZaloCard mặc định không có #btn-zalo-manage-bots và chỉ hiện khi showManageBots=true', () => {
  for (const isPro of [true, false]) {
    const defHtml = renderZaloCard(isPro)
    assert.match(defHtml, /id="zalo-config-card"/)
    assert.doesNotMatch(defHtml, /id="btn-zalo-manage-bots"/)

    const withBtn = renderZaloCard(isPro, { showManageBots: true })
    assert.match(withBtn, /id="btn-zalo-manage-bots"/)
    assert.match(withBtn, /href="#integrations"/)
  }
})

test('class-details.js không còn telegram-config-card/zalo-config-card nhưng còn class-schedule-card & link #integrations', () => {
  assert.doesNotMatch(classDetailsSrc, /id="telegram-config-card"/)
  assert.doesNotMatch(classDetailsSrc, /id="zalo-config-card"/)
  assert.doesNotMatch(classDetailsSrc, /\brenderZaloCards\b/)
  assert.match(classDetailsSrc, /renderScheduleCard/)
  assert.match(classDetailsSrc, /bindZaloSettings/)
  assert.match(classDetailsSrc, /id="cb-send-telegram-recap"/, 'Phải giữ checkbox gửi tóm tắt Telegram ở điểm danh')
  assert.match(classDetailsSrc, /Kết nối nhóm Zalo\/Telegram của lớp đã chuyển sang/)
  assert.match(classDetailsSrc, /href="#integrations\?classId=\$\{encodeURIComponent\(currentClass\.id\)\}"/)
})

test('curriculum.js dùng link <a href="#integrations"> cho nút Đổi và giữ openGoogleAccountsModal khi lỗi Meet', () => {
  assert.match(curriculumSrc, /<a href="#integrations"[^>]*btn-manage-google-accounts[^>]*>Đổi<\/a>/)
  assert.match(curriculumSrc, /min-height:\s*44px/)
  assert.match(curriculumSrc, /NO_GOOGLE_ACCOUNT[\s\S]*openGoogleAccountsModal/)
})

test('bindIntegrationsEvents: tải lớp (loading/lỗi+thử lại/trống), chọn lớp từ hash, replaceState khi đổi lớp & showGoogleOAuthBanner', async () => {
  setAdminState({ ui: 'mochi' })

  const prevDoc = globalThis.document
  const prevWindow = globalThis.window
  const prevGetClasses = api.getClasses
  const prevGetGoogleAccounts = api.getGoogleAccounts
  const prevGetZaloBots = api.getZaloBots
  const prevGetClassZalo = api.getClassZalo
  const prevGetTelegramConfig = api.getTelegramConfig

  const replaceCalls = []
  let hashValue = '#integrations?classId=c2'
  const hashListeners = new Set()

  globalThis.window = {
    location: {
      get hash() { return hashValue },
      set hash(v) { throw new Error(`Không được gán location.hash khi đổi lớp: ${v}`) },
      search: '',
      pathname: '/'
    },
    history: {
      replaceState: (_state, _title, url) => replaceCalls.push(url)
    },
    addEventListener: (ev, fn) => { if (ev === 'hashchange') hashListeners.add(fn) },
    removeEventListener: (ev, fn) => { if (ev === 'hashchange') hashListeners.delete(fn) }
  }

  api.getGoogleAccounts = async () => ({
    redirectUri: 'https://example.supabase.co/functions/v1/google-oauth',
    accounts: [{ id: 'g1', email: 'gv@gmail.com', isDefault: true, status: 'ACTIVE' }]
  })
  api.getZaloBots = async () => ({ maxGroups: 3, bots: [{ id: 'b1', displayName: 'Bot 1', groupCount: 0, isActive: true }] })

  const zaloCalls = []
  const tgCalls = []
  api.getClassZalo = async classId => {
    zaloCalls.push(classId)
    return { botConfigured: true, config: { chatTitle: `Zalo ${classId}`, isEnabled: true }, pendingCode: null, schedule: [] }
  }
  api.getTelegramConfig = async classId => {
    tgCalls.push(classId)
    return { chat_title: `TG ${classId}`, chat_id: `-100${classId}`, is_enabled: true }
  }

  const dom = createIntegrationsDom({ isPro: true })
  globalThis.document = dom.doc

  try {
    // 1. Trường hợp lỗi tải lớp -> hiện lỗi + nút Thử lại, bấm Thử lại -> rỗng "Chưa có lớp nào"
    let classesAttempt = 0
    api.getClasses = async () => {
      classesAttempt++
      if (classesAttempt === 1) throw new Error('Mạng tạm thời gián đoạn')
      return []
    }

    const s1 = bindIntegrationsEvents()
    assert.match(dom.classPanelsEl.innerHTML, /Đang tải danh sách lớp/)
    await new Promise(r => setImmediate(r))
    await new Promise(r => setImmediate(r))

    assert.match(dom.classPanelsEl.innerHTML, /Mạng tạm thời gián đoạn/)
    assert.ok(dom.getRetryClassesBtn(), 'Phải có nút Thử lại khi lỗi tải lớp')

    dom.getRetryClassesBtn().onclick()
    await new Promise(r => setImmediate(r))
    await new Promise(r => setImmediate(r))
    assert.match(dom.classPanelsEl.innerHTML, /Chưa có lớp nào/)
    s1.destroy()

    // 2. Có danh sách lớp + hash ?classId=c2 -> chọn c2 ban đầu, đổi lớp dùng replaceState, showGoogleOAuthBanner hoạt động
    api.getClasses = async () => [
      { id: 'c1', name: 'Lớp Toán 10' },
      { id: 'c2', name: 'Lớp Hóa 12' }
    ]
    zaloCalls.length = 0
    tgCalls.length = 0

    const s2 = bindIntegrationsEvents()
    await new Promise(r => setImmediate(r))
    await new Promise(r => setImmediate(r))
    await new Promise(r => setImmediate(r))

    assert.equal(dom.getClassSelect().value, 'c2')
    assert.deepEqual(zaloCalls, ['c2'])
    assert.deepEqual(tgCalls, ['c2'])
    assert.match(dom.getZaloBody().innerHTML, /Zalo c2/)
    assert.match(dom.getTgBody().innerHTML, /TG c2/)
    assert.doesNotMatch(dom.classPanelsEl.innerHTML, /id="btn-zalo-manage-bots"/)
    assert.match(dom.googleListContainer.innerHTML, /gv@gmail\.com/)
    assert.match(dom.zaloBotsListContainer.innerHTML, /Bot 1/)

    // showGoogleOAuthBanner khi đang mount
    const shown = showGoogleOAuthBanner({
      tone: 'error',
      text: 'Sai Redirect URI',
      reason: 'redirect_uri_mismatch'
    })
    assert.equal(shown, true)
    assert.match(dom.googleBannerSlot.innerHTML, /Sai Redirect URI/)
    assert.match(dom.googleRedirectGuide.innerHTML, /redirect_uri_mismatch/)

    // Đổi sang c1 -> gọi history.replaceState, KHÔNG gán location.hash
    dom.getClassSelect().value = 'c1'
    dom.getClassSelect().onchange()
    await new Promise(r => setImmediate(r))
    await new Promise(r => setImmediate(r))

    assert.deepEqual(replaceCalls, ['/#integrations?classId=c1'])
    assert.equal(zaloCalls.at(-1), 'c1')
    assert.equal(tgCalls.at(-1), 'c1')
    assert.match(dom.getZaloBody().innerHTML, /Zalo c1/)
    assert.match(dom.getTgBody().innerHTML, /TG c1/)

    // Khi panel chết (destroy / rời trang), showGoogleOAuthBanner trả false
    s2.destroy()
    assert.equal(showGoogleOAuthBanner({ tone: 'success', text: 'x' }), false)
  } finally {
    globalThis.document = prevDoc
    globalThis.window = prevWindow
    api.getClasses = prevGetClasses
    api.getGoogleAccounts = prevGetGoogleAccounts
    api.getZaloBots = prevGetZaloBots
    api.getClassZalo = prevGetClassZalo
    api.getTelegramConfig = prevGetTelegramConfig
  }
})

test('class-telegram-settings: renderTelegramCard, chống stale khi đổi lớp, escape XSS và chống double submit', async () => {
  const prevDoc = globalThis.document
  const prevGetTelegramConfig = api.getTelegramConfig
  const prevUpdateTelegramConfig = api.updateTelegramConfig

  const proCard = renderTelegramCard(true)
  const classicCard = renderTelegramCard(false)
  for (const html of [proCard, classicCard]) {
    assert.match(html, /id="telegram-config-card"/)
    assert.match(html, /id="telegram-config-body"/)
  }

  let toggleCalls = 0
  let resolveToggle
  api.updateTelegramConfig = payload => {
    toggleCalls++
    return new Promise(resolve => { resolveToggle = () => resolve({ chat_title: payload.chatTitle, chat_id: payload.chatId, is_enabled: payload.isEnabled }) })
  }

  let toggleBtn = null
  const cardEl = { classList: { contains: () => false } }
  const bodyEl = {
    _html: '',
    set innerHTML(html) {
      this._html = html
      toggleBtn = html.includes('btn-toggle-telegram')
        ? { disabled: false, getAttribute: attr => (attr === 'data-enabled' ? 'false' : null), onclick: null }
        : null
    },
    get innerHTML() { return this._html },
    querySelector: sel => (sel === '.btn-toggle-telegram' ? toggleBtn : null),
    querySelectorAll: () => []
  }

  globalThis.document = {
    ...prevDoc,
    getElementById: id => {
      if (id === 'telegram-config-card') return cardEl
      if (id === 'telegram-config-body') return bodyEl
      return null
    }
  }

  try {
    // 1. Đổi lớp nhanh (stale class c1 không được ghi đè c2)
    let resolveC1
    api.getTelegramConfig = classId => {
      if (classId === 'c1') return new Promise(r => { resolveC1 = r })
      return Promise.resolve({ chat_title: 'Lớp 2 <script>xss</script>', chat_id: '-999', is_enabled: true })
    }

    const h1 = bindTelegramSettings('c1')
    h1.destroy()
    const h2 = bindTelegramSettings('c2')
    await new Promise(r => setImmediate(r))
    resolveC1({ chat_title: 'Lớp 1 STALE', chat_id: '-111', is_enabled: true })
    await new Promise(r => setImmediate(r))

    assert.match(bodyEl.innerHTML, /Lớp 2 &lt;script&gt;xss&lt;\/script&gt;/)
    assert.doesNotMatch(bodyEl.innerHTML, /<script>/)
    assert.doesNotMatch(bodyEl.innerHTML, /Lớp 1 STALE/)

    // 2. Chống double click toggle
    assert.ok(toggleBtn)
    const p1 = toggleBtn.onclick()
    const p2 = toggleBtn.onclick()
    assert.equal(toggleCalls, 1)
    assert.equal(toggleBtn.disabled, true)
    resolveToggle()
    await Promise.all([p1, p2])
    h2.destroy()

    // 3. Tất cả nút >= 44px
    const unlinkedContainer = { _html: '', set innerHTML(h) { this._html = h }, get innerHTML() { return this._html }, querySelectorAll: () => [] }
    renderTelegramConfigUI('c1<xss>', null, unlinkedContainer, { isPro: false })
    assert.match(unlinkedContainer.innerHTML, /min-height:44px/)
    assert.doesNotMatch(unlinkedContainer.innerHTML, /<xss>/)
  } finally {
    globalThis.document = prevDoc
    api.getTelegramConfig = prevGetTelegramConfig
    api.updateTelegramConfig = prevUpdateTelegramConfig
  }
})

test('integrations.css scope mọi rule dưới html[data-admin-ui="pro"], không cứng hex và có responsive 1023px', () => {
  const stripped = integrationsCss.replace(/\/\*[\s\S]*?\*\//g, '')
  const hexMatches = stripped.match(/:\s*#[0-9a-fA-F]{3,8}/g) || []
  assert.equal(hexMatches.length, 0, `Không được dùng màu hex cứng: ${hexMatches.join(', ')}`)

  const topBlocks = stripped.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '')
  for (const m of topBlocks.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
    const selectors = m[1].split(',').map(s => s.trim()).filter(Boolean)
    for (const sel of selectors) {
      assert.match(sel, /^html\[data-admin-ui="pro"\]/, `Selector thiếu scope Pro: ${sel}`)
    }
  }

  assert.match(integrationsCss, /@media\s*\(max-width:\s*1023px\)/)
  assert.match(integrationsCss, /min-height:\s*44px/)
})
