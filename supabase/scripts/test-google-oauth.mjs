// Unit tests cho google-oauth callback logic (Node >= 22.13, không mạng).
// Run: node --test supabase/scripts/test-google-oauth.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { REQUIRED_MEET_SCOPE } from '../functions/_shared/google-logic.ts'
import {
  generateOAuthStateHex,
  handleOAuthCallbackCore,
  isValidOAuthState,
  mapGoogleOAuthErrorReason,
} from '../functions/google-oauth/logic.ts'

const VALID_STATE = 'c'.repeat(64)
const APP_URL = 'https://exam-oex4.vercel.app'

function baseDeps(overrides = {}) {
  return {
    appPublicUrl: APP_URL,
    consumeState: async (s) => (s === VALID_STATE ? { created_by: 'admin-1', return_hash: '#curriculum' } : null),
    exchangeCode: async () => ({
      ok: true,
      accessToken: 'at-1',
      refreshToken: 'rt-1',
      scope: `openid email ${REQUIRED_MEET_SCOPE}`,
    }),
    fetchUserInfo: async () => ({
      ok: true,
      sub: 'google-sub-1',
      email: 'teacher@gmail.com',
      name: 'Teacher',
    }),
    upsertAccount: async () => ({ ok: true, id: 'acc-1' }),
    ...overrides,
  }
}

test('generateOAuthStateHex generates 64-char hex', () => {
  const s = generateOAuthStateHex()
  assert.equal(isValidOAuthState(s), true)
  assert.equal(isValidOAuthState('bad'), false)
})

test('callback rejects missing or invalid state with HTML 400 and no redirect', async () => {
  const r1 = await handleOAuthCallbackCore({ code: '123' }, baseDeps())
  assert.equal(r1.kind, 'html')
  assert.equal(r1.status, 400)

  const r2 = await handleOAuthCallbackCore({ state: 'd'.repeat(64), code: '123' }, baseDeps())
  assert.equal(r2.kind, 'html')
  assert.equal(r2.status, 400)
})

test('callback maps Google error=access_denied and redirect_uri_mismatch', async () => {
  const r1 = await handleOAuthCallbackCore({ state: VALID_STATE, error: 'access_denied' }, baseDeps())
  assert.equal(r1.kind, 'redirect')
  assert.equal(r1.location, `${APP_URL}/#curriculum?google=error&reason=access_denied`)

  assert.equal(mapGoogleOAuthErrorReason('redirect_uri_mismatch'), 'redirect_uri_mismatch')
  assert.equal(mapGoogleOAuthErrorReason('unknown_err'), 'oauth_error')
})

test('callback redirects with missing_refresh_token when refresh_token is omitted', async () => {
  const r = await handleOAuthCallbackCore(
    { state: VALID_STATE, code: 'auth-code' },
    baseDeps({
      exchangeCode: async () => ({
        ok: true,
        accessToken: 'at-1',
        refreshToken: undefined,
        scope: `openid email ${REQUIRED_MEET_SCOPE}`,
      }),
    }),
  )
  assert.equal(r.kind, 'redirect')
  assert.equal(r.location, `${APP_URL}/#curriculum?google=error&reason=missing_refresh_token`)
})

test('callback redirects with missing_scope when Meet scope was not ticked', async () => {
  const r = await handleOAuthCallbackCore(
    { state: VALID_STATE, code: 'auth-code' },
    baseDeps({
      exchangeCode: async () => ({
        ok: true,
        accessToken: 'at-1',
        refreshToken: 'rt-1',
        scope: 'openid email',
      }),
    }),
  )
  assert.equal(r.kind, 'redirect')
  assert.equal(r.location, `${APP_URL}/#curriculum?google=error&reason=missing_scope`)
})

test('callback prevents open redirect even if DB return_hash is tainted', async () => {
  const r = await handleOAuthCallbackCore(
    { state: VALID_STATE, code: 'auth-code' },
    baseDeps({
      consumeState: async () => ({ created_by: 'admin-1', return_hash: '#//evil.com/phish' }),
    }),
  )
  assert.equal(r.kind, 'redirect')
  assert.equal(r.location, `${APP_URL}/#curriculum?google=connected&email=teacher%40gmail.com`)
})

test('callback success clears cache and redirects with connected + email', async () => {
  let clearedId = null
  const r = await handleOAuthCallbackCore(
    { state: VALID_STATE, code: 'auth-code' },
    baseDeps({
      consumeState: async () => ({ created_by: 'admin-1', return_hash: '#curriculum?classId=c9' }),
      clearCachedToken: (id) => { clearedId = id },
    }),
  )
  assert.equal(clearedId, 'acc-1')
  assert.equal(r.kind, 'redirect')
  assert.equal(r.location, `${APP_URL}/#curriculum?classId=c9&google=connected&email=teacher%40gmail.com`)
})
