import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const storage = new Map()
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key)
}
globalThis.sessionStorage = globalThis.localStorage
globalThis.window = {
  location: { hash: '#curriculum', search: '', origin: 'http://localhost', pathname: '/' },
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
  documentElement: { dataset: {}, style: {} },
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => {},
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null
}

const {
  parseGoogleOAuthReturnFromHash,
  formatGoogleOAuthReturnMessage,
  renderGoogleAccountsModalShellHTML,
  renderRedirectUriGuideHTML,
  renderGoogleAccountsListHTML,
  mountGoogleAccountsPanel,
  openGoogleAccountsModal
} = await import('../src/js/views/google-accounts-modal.js')
const { api } = await import('../src/js/api.js')

const scriptDir = dirname(fileURLToPath(import.meta.url))
const cssText = readFileSync(resolve(scriptDir, '../src/css/admin-pro/pages/google-accounts.css'), 'utf8')

test('google-accounts.css scopes all selectors under html[data-admin-ui="pro"] and uses --ap-* tokens', () => {
  const rules = cssText
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('}')
    .map(chunk => chunk.trim())
    .filter(Boolean)
  for (const rule of rules) {
    const [selectorPart] = rule.split('{')
    const selectors = selectorPart.split(',').map(s => s.trim()).filter(Boolean)
    for (const sel of selectors) {
      assert.match(sel, /^html\[data-admin-ui="pro"\]/, `Unscoped selector: ${sel}`)
    }
  }
  assert.ok(cssText.includes('var(--ap-'))
})

test('parseGoogleOAuthReturnFromHash extracts outcome and cleans hash without losing other query params', () => {
  assert.equal(parseGoogleOAuthReturnFromHash('#curriculum'), null)
  assert.deepEqual(
    parseGoogleOAuthReturnFromHash('#curriculum?classId=c1&google=connected&email=gv%40gmail.com'),
    {
      google: 'connected',
      reason: '',
      email: 'gv@gmail.com',
      cleanHash: '#curriculum?classId=c1'
    }
  )
  assert.deepEqual(
    parseGoogleOAuthReturnFromHash('#curriculum?google=error&reason=redirect_uri_mismatch'),
    {
      google: 'error',
      reason: 'redirect_uri_mismatch',
      email: '',
      cleanHash: '#curriculum'
    }
  )
})

test('formatGoogleOAuthReturnMessage returns clear Vietnamese messages', () => {
  assert.deepEqual(
    formatGoogleOAuthReturnMessage({ google: 'connected', email: 'a@gmail.com' }),
    { tone: 'success', text: 'Đã kết nối tài khoản Google a@gmail.com' }
  )
  assert.match(
    formatGoogleOAuthReturnMessage({ google: 'error', reason: 'missing_refresh_token' }).text,
    /thu hồi quyền/i
  )
  assert.match(
    formatGoogleOAuthReturnMessage({ google: 'error', reason: 'missing_scope' }).text,
    /tick đủ quyền Google Meet/i
  )
  assert.match(
    formatGoogleOAuthReturnMessage({ google: 'error', reason: 'redirect_uri_mismatch' }).text,
    /Redirect URI/i
  )
})

test('renderGoogleAccountsListHTML handles loading, error, empty, ACTIVE, NEEDS_RECONNECT, and escapes XSS', () => {
  assert.match(renderGoogleAccountsListHTML({ loading: true }), /Đang tải danh sách tài khoản Google/)
  assert.match(renderGoogleAccountsListHTML({ error: '<img src=x onerror=alert(1)>' }), /&lt;img src=x/)
  assert.doesNotMatch(renderGoogleAccountsListHTML({ error: '<img src=x onerror=alert(1)>' }), /<img src=x/)
  assert.match(renderGoogleAccountsListHTML({ accounts: [] }), /Chưa kết nối tài khoản Google nào/)

  const htmlPro = renderGoogleAccountsListHTML({
    accounts: [
      {
        id: 'acc-1',
        email: 'primary@gmail.com',
        displayName: 'Thầy <Admin>',
        isDefault: true,
        status: 'ACTIVE',
        pendingSessions: 2,
        totalSessions: 10,
        lastError: null
      },
      {
        id: 'acc-2',
        email: 'backup@gmail.com',
        displayName: '',
        isDefault: false,
        status: 'NEEDS_RECONNECT',
        pendingSessions: 4,
        totalSessions: 5,
        lastError: 'invalid_grant <script>',
        lastErrorAt: '2026-12-10T03:00:00Z'
      }
    ]
  }, { isPro: true })

  assert.match(htmlPro, /primary@gmail\.com/)
  assert.match(htmlPro, /Mặc định/)
  assert.match(htmlPro, /Thầy &lt;Admin&gt;/)
  assert.match(htmlPro, /2 phòng chờ video/)
  assert.match(htmlPro, /Cần kết nối lại/)
  assert.match(htmlPro, /btn-google-account-reconnect/)
  assert.match(htmlPro, /invalid_grant &lt;script&gt;/)
  assert.doesNotMatch(htmlPro, /<script>/)

  const htmlClassic = renderGoogleAccountsListHTML({
    accounts: [
      {
        id: 'acc-3',
        email: 'second@gmail.com',
        isDefault: false,
        status: 'ACTIVE',
        pendingSessions: 0,
        totalSessions: 1
      }
    ]
  }, { isPro: false })
  assert.match(htmlClassic, /btn-google-account-default/)
  assert.match(htmlClassic, /min-height:44px/)
})

test('renderGoogleAccountsModalShellHTML & renderRedirectUriGuideHTML render banner and redirect URI', () => {
  const shell = renderGoogleAccountsModalShellHTML({
    isPro: true,
    oauthBanner: { tone: 'success', text: 'Đã kết nối <ok>' }
  })
  assert.match(shell, /btn-google-account-connect/)
  assert.match(shell, /Đã kết nối &lt;ok&gt;/)

  const guide = renderRedirectUriGuideHTML({
    redirectUri: 'https://proj.supabase.co/functions/v1/google-oauth',
    highlight: true,
    isPro: true
  })
  assert.match(guide, /redirect_uri_mismatch/)
  assert.match(guide, /btn-copy-google-redirect-uri/)
})

test('api exposes Google multi-account endpoints', () => {
  assert.equal(typeof api.getGoogleAccounts, 'function')
  assert.equal(typeof api.startGoogleConnect, 'function')
  assert.equal(typeof api.setDefaultGoogleAccount, 'function')
  assert.equal(typeof api.deleteGoogleAccount, 'function')
  assert.equal(typeof api.importEnvGoogleAccount, 'function')
  assert.equal(typeof mountGoogleAccountsPanel, 'function')
  assert.equal(typeof openGoogleAccountsModal, 'function')
})
