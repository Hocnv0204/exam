import test from 'node:test'
import assert from 'node:assert/strict'

const storage = new Map()
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key)
}
globalThis.sessionStorage = globalThis.localStorage
globalThis.window = {
  location: { hash: '', search: '', origin: 'http://localhost', pathname: '/', href: '' },
  addEventListener: () => {},
  removeEventListener: () => {}
}
globalThis.CustomEvent = class {
  constructor(type, options = {}) {
    this.type = type
    this.detail = options.detail
  }
}
globalThis.document = {
  head: null,
  body: {
    classList: { add: () => {}, remove: () => {} },
    appendChild: () => {}
  },
  documentElement: { dataset: {}, style: {} },
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => {},
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null
}

const { mountZaloBotsPanel } = await import('../src/js/views/zalo-bots-modal.js')
const { mountGoogleAccountsPanel, openGoogleAccountsModal } = await import('../src/js/views/google-accounts-modal.js')
const { api } = await import('../src/js/api.js')

function makeEl(id = '') {
  return {
    id,
    dataset: {},
    style: {},
    value: '',
    disabled: false,
    _html: '',
    _attrs: {},
    onsubmit: null,
    onclick: null,
    classList: { add: () => {}, remove: () => {}, contains: () => false },
    addEventListener: () => {},
    removeEventListener: () => {},
    focus: () => {},
    select: () => {},
    getAttribute(name) { return this._attrs[name] ?? null },
    setAttribute(name, val) { this._attrs[name] = String(val) },
    querySelector: () => null,
    querySelectorAll: () => [],
    set innerHTML(v) { this._html = String(v) },
    get innerHTML() { return this._html }
  }
}

function createZaloPanelContainer() {
  const listContainer = makeEl('zalo-bots-list-container')
  const addForm = makeEl('zalo-bot-add-form')
  const tokenInput = makeEl('zalo-bot-token-input')
  const addBtn = makeEl('btn-zalo-bot-add')
  const map = {
    '#zalo-bots-list-container': listContainer,
    '#zalo-bot-add-form': addForm,
    '#zalo-bot-token-input': tokenInput,
    '#btn-zalo-bot-add': addBtn
  }
  const container = {
    isConnected: true,
    _html: '',
    set innerHTML(v) { this._html = String(v) },
    get innerHTML() { return this._html },
    querySelector: sel => map[sel] ?? null
  }
  return { container, listContainer, addForm, tokenInput, addBtn }
}

function createGooglePanelContainer() {
  const listContainer = makeEl('google-accounts-list-container')
  const redirectGuideEl = makeEl('google-redirect-uri-guide')
  const connectBtn = makeEl('btn-google-account-connect')
  const bannerSlot = makeEl('google-oauth-banner-slot')
  const map = {
    '#google-accounts-list-container': listContainer,
    '#google-redirect-uri-guide': redirectGuideEl,
    '#btn-google-account-connect': connectBtn,
    '#google-oauth-banner-slot': bannerSlot
  }
  const container = {
    isConnected: true,
    _html: '',
    set innerHTML(v) { this._html = String(v) },
    get innerHTML() { return this._html },
    querySelector: sel => map[sel] ?? null
  }
  return { container, listContainer, redirectGuideEl, connectBtn, bannerSlot }
}

const flush = () => new Promise(r => setImmediate(r))

test('mountZaloBotsPanel renders shell, calls api.getZaloBots, renders list, and supports reload()', async () => {
  const prevGetZaloBots = api.getZaloBots
  let callCount = 0
  api.getZaloBots = async () => {
    callCount++
    return {
      maxGroups: 3,
      bots: [
        {
          id: `bot-${callCount}`,
          displayName: callCount === 1 ? 'Bot Một' : 'Bot Hai',
          accountName: 'acc',
          groupCount: 1,
          isActive: true
        }
      ]
    }
  }

  try {
    const { container, listContainer } = createZaloPanelContainer()
    const panel = mountZaloBotsPanel(container, { isPro: true })
    assert.match(container.innerHTML, /zalo-bot-add-form/)
    assert.match(listContainer.innerHTML, /Đang tải danh sách bot Zalo/)

    await flush()
    assert.equal(callCount, 1)
    assert.match(listContainer.innerHTML, /Bot Một/)

    await panel.reload()
    assert.equal(callCount, 2)
    assert.match(listContainer.innerHTML, /Bot Hai/)
    panel.destroy()
  } finally {
    api.getZaloBots = prevGetZaloBots
  }
})

test('mountZaloBotsPanel does not write DOM after destroy(), isActive()=false, or detached container', async () => {
  const prevGetZaloBots = api.getZaloBots
  let resolveApi
  api.getZaloBots = () => new Promise(r => { resolveApi = r })

  try {
    // 1. destroy() before API resolves
    const p1 = createZaloPanelContainer()
    const panel1 = mountZaloBotsPanel(p1.container, { isPro: true })
    const htmlBefore1 = p1.listContainer.innerHTML
    panel1.destroy()
    resolveApi({ maxGroups: 3, bots: [{ id: 'b1', displayName: 'Should Not Render' }] })
    await flush()
    assert.equal(p1.listContainer.innerHTML, htmlBefore1)

    // 2. isActive() becomes false before API resolves
    let active = true
    api.getZaloBots = () => new Promise(r => { resolveApi = r })
    const p2 = createZaloPanelContainer()
    mountZaloBotsPanel(p2.container, { isPro: true, isActive: () => active })
    const htmlBefore2 = p2.listContainer.innerHTML
    active = false
    resolveApi({ maxGroups: 3, bots: [{ id: 'b2', displayName: 'Inactive Render' }] })
    await flush()
    assert.equal(p2.listContainer.innerHTML, htmlBefore2)

    // 3. container detached from document before API resolves
    api.getZaloBots = () => new Promise(r => { resolveApi = r })
    const p3 = createZaloPanelContainer()
    mountZaloBotsPanel(p3.container, { isPro: true })
    const htmlBefore3 = p3.listContainer.innerHTML
    p3.container.isConnected = false
    resolveApi({ maxGroups: 3, bots: [{ id: 'b3', displayName: 'Detached Render' }] })
    await flush()
    assert.equal(p3.listContainer.innerHTML, htmlBefore3)
  } finally {
    api.getZaloBots = prevGetZaloBots
  }
})

test('mountGoogleAccountsPanel loads accounts, updates banner & redirect URI highlight via setBanner, and ignores late async after destroy()', async () => {
  const prevGetGoogleAccounts = api.getGoogleAccounts
  let resolveApi
  api.getGoogleAccounts = async () => ({
    redirectUri: 'https://proj.supabase.co/functions/v1/google-oauth',
    accounts: [
      { id: 'g1', email: 'gv@gmail.com', isDefault: true, status: 'ACTIVE', pendingSessions: 0, totalSessions: 2 }
    ]
  })

  try {
    const { container, listContainer, redirectGuideEl, bannerSlot } = createGooglePanelContainer()
    const panel = mountGoogleAccountsPanel(container, { isPro: true })
    await flush()

    assert.match(listContainer.innerHTML, /gv@gmail\.com/)
    assert.match(redirectGuideEl.innerHTML, /https:\/\/proj\.supabase\.co\/functions\/v1\/google-oauth/)
    assert.doesNotMatch(redirectGuideEl.innerHTML, /redirect_uri_mismatch/)
    assert.equal(bannerSlot.innerHTML, '')

    panel.setBanner({
      text: 'Sai Redirect URI',
      tone: 'error',
      reason: 'redirect_uri_mismatch'
    })
    assert.match(bannerSlot.innerHTML, /Sai Redirect URI/)
    assert.match(redirectGuideEl.innerHTML, /redirect_uri_mismatch/)

    panel.setBanner(null)
    assert.equal(bannerSlot.innerHTML, '')
    assert.doesNotMatch(redirectGuideEl.innerHTML, /redirect_uri_mismatch/)
    panel.destroy()

    // destroy() before API resolves -> no DOM write
    api.getGoogleAccounts = () => new Promise(r => { resolveApi = r })
    const p2 = createGooglePanelContainer()
    const panel2 = mountGoogleAccountsPanel(p2.container, { isPro: true })
    const listBefore = p2.listContainer.innerHTML
    panel2.destroy()
    resolveApi({ redirectUri: 'https://example.com/cb', accounts: [{ id: 'g2', email: 'late@gmail.com' }] })
    await flush()
    assert.equal(p2.listContainer.innerHTML, listBefore)
    assert.equal(p2.redirectGuideEl.innerHTML, '')
  } finally {
    api.getGoogleAccounts = prevGetGoogleAccounts
  }
})

test('mountGoogleAccountsPanel defaults returnHash to #integrations when window.location.hash is empty', async () => {
  const prevGetGoogleAccounts = api.getGoogleAccounts
  const prevStartGoogleConnect = api.startGoogleConnect
  const prevHash = globalThis.window.location.hash
  const prevHref = globalThis.window.location.href

  const receivedHashes = []
  api.getGoogleAccounts = async () => ({ redirectUri: '', accounts: [] })
  api.startGoogleConnect = async returnHash => {
    receivedHashes.push(returnHash)
    return { authUrl: 'https://accounts.google.com/o/oauth2/v2/auth' }
  }

  try {
    globalThis.window.location.hash = ''
    const { container, connectBtn } = createGooglePanelContainer()
    const panel = mountGoogleAccountsPanel(container, { isPro: true })
    await flush()

    await connectBtn.onclick()
    assert.deepEqual(receivedHashes, ['#integrations'])
    assert.equal(globalThis.window.location.href, 'https://accounts.google.com/o/oauth2/v2/auth')
    panel.destroy()

    globalThis.window.location.hash = '#integrations?tab=google'
    const p2 = createGooglePanelContainer()
    const panel2 = mountGoogleAccountsPanel(p2.container, { isPro: true })
    await flush()

    await p2.connectBtn.onclick()
    assert.deepEqual(receivedHashes, ['#integrations', '#integrations?tab=google'])
    panel2.destroy()
  } finally {
    api.getGoogleAccounts = prevGetGoogleAccounts
    api.startGoogleConnect = prevStartGoogleConnect
    globalThis.window.location.hash = prevHash
    globalThis.window.location.href = prevHref
  }
})

test('openGoogleAccountsModal mounts panel into .modal-body and calls api.getGoogleAccounts', async () => {
  const prevDoc = globalThis.document
  const prevGetGoogleAccounts = api.getGoogleAccounts

  const modalContainer = makeEl('modal-container')
  const modalBody = makeEl('modal-body')
  const { container: innerPanel, listContainer } = createGooglePanelContainer()
  Object.assign(modalBody, {
    querySelector: sel => innerPanel.querySelector(sel)
  })
  modalContainer.querySelector = sel => (sel === '.modal-body' ? modalBody : null)

  globalThis.document = {
    ...prevDoc,
    getElementById: id => (id === 'modal-container' ? modalContainer : null)
  }

  let fetched = 0
  api.getGoogleAccounts = async () => {
    fetched++
    return { redirectUri: '', accounts: [{ id: 'g1', email: 'modal@gmail.com', status: 'ACTIVE' }] }
  }

  try {
    openGoogleAccountsModal({ oauthBanner: { tone: 'success', text: 'OK' } })
    await flush()
    assert.equal(fetched, 1)
    assert.match(modalBody.innerHTML, /btn-google-account-connect/)
    assert.match(listContainer.innerHTML, /modal@gmail\.com/)
  } finally {
    globalThis.document = prevDoc
    api.getGoogleAccounts = prevGetGoogleAccounts
  }
})
