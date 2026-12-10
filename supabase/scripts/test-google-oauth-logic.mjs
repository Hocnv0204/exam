// Unit tests cho logic thuần Google OAuth & AccountTokenCache (Node >= 22.13, không mạng).
// Run: node --test supabase/scripts/test-google-oauth-logic.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  AccountTokenCache,
  REQUIRED_MEET_SCOPE,
  buildAuthUrl,
  buildCallbackRedirectUrl,
  buildRedirectUri,
  hasRequiredMeetScopes,
  isInvalidGrantError,
  parseConfiguredScopes,
  sanitizeReturnHash,
} from '../functions/_shared/google-logic.ts'

test('AccountTokenCache caches per accountId and respects 60s expiry margin', () => {
  const cache = new AccountTokenCache()
  const t0 = 1_000_000
  cache.set('acc-1', 'tok-1', 3600, t0)
  cache.set('acc-2', 'tok-2', 3600, t0)
  assert.equal(cache.get('acc-1', t0 + 1000), 'tok-1')
  assert.equal(cache.get('acc-2', t0 + 1000), 'tok-2')
  // Within 60s of expiry -> invalidated
  assert.equal(cache.get('acc-1', t0 + 3540 * 1000), null)
  assert.equal(cache.get('acc-2', t0 + 3500 * 1000), 'tok-2')
  cache.delete('acc-2')
  assert.equal(cache.get('acc-2', t0 + 1000), null)
})

test('isInvalidGrantError detects invalid_grant on 4xx', () => {
  assert.equal(isInvalidGrantError(400, JSON.stringify({ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' })), true)
  assert.equal(isInvalidGrantError(400, 'error=invalid_grant'), true)
  assert.equal(isInvalidGrantError(400, JSON.stringify({ error: 'invalid_client' })), false)
  assert.equal(isInvalidGrantError(500, JSON.stringify({ error: 'invalid_grant' })), false)
})

test('buildRedirectUri strips trailing slashes', () => {
  assert.equal(
    buildRedirectUri('https://fpeqddxhhsngntybyson.supabase.co/'),
    'https://fpeqddxhhsngntybyson.supabase.co/functions/v1/google-oauth',
  )
  assert.throws(() => buildRedirectUri(''), /Missing SUPABASE_URL/)
})

test('sanitizeReturnHash prevents open redirect and strips stale OAuth params', () => {
  assert.equal(sanitizeReturnHash('#curriculum'), '#curriculum')
  assert.equal(sanitizeReturnHash('#curriculum?classId=c1&google=error&reason=old'), '#curriculum?classId=c1')
  assert.equal(sanitizeReturnHash('https://evil.com'), '#curriculum')
  assert.equal(sanitizeReturnHash('//evil.com'), '#curriculum')
  assert.equal(sanitizeReturnHash('#//evil.com'), '#curriculum')
  assert.equal(sanitizeReturnHash('#curriculum\\evil'), '#curriculum')
  assert.equal(sanitizeReturnHash('#javascript:alert(1)'), '#curriculum')
  assert.equal(sanitizeReturnHash('#curriculum\nLocation: evil'), '#curriculum')
  assert.equal(sanitizeReturnHash('#' + 'a'.repeat(205)), '#curriculum')
})

test('buildAuthUrl includes offline consent, granted scopes, and state', () => {
  const urlStr = buildAuthUrl({
    clientId: 'cid-123',
    redirectUri: 'https://proj.supabase.co/functions/v1/google-oauth',
    state: 'a'.repeat(64),
  })
  const u = new URL(urlStr)
  assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth')
  assert.equal(u.searchParams.get('client_id'), 'cid-123')
  assert.equal(u.searchParams.get('redirect_uri'), 'https://proj.supabase.co/functions/v1/google-oauth')
  assert.equal(u.searchParams.get('response_type'), 'code')
  assert.equal(u.searchParams.get('access_type'), 'offline')
  assert.equal(u.searchParams.get('prompt'), 'consent')
  assert.equal(u.searchParams.get('include_granted_scopes'), 'true')
  assert.equal(u.searchParams.get('state'), 'a'.repeat(64))
  const scopes = u.searchParams.get('scope')?.split(' ') || []
  assert.ok(scopes.includes('openid'))
  assert.ok(scopes.includes('email'))
  assert.ok(scopes.includes(REQUIRED_MEET_SCOPE))
})

test('hasRequiredMeetScopes & parseConfiguredScopes validate Meet scopes', () => {
  assert.equal(hasRequiredMeetScopes(`openid email ${REQUIRED_MEET_SCOPE}`), true)
  assert.equal(hasRequiredMeetScopes('openid email'), false)
  assert.equal(hasRequiredMeetScopes(''), false)
  const parsed = parseConfiguredScopes('https://www.googleapis.com/auth/meetings.space.readonly')
  assert.ok(parsed.includes(REQUIRED_MEET_SCOPE))
  assert.ok(parsed.includes('https://www.googleapis.com/auth/meetings.space.readonly'))
})

test('buildCallbackRedirectUrl constructs safe hash URL without open redirect', () => {
  const okUrl = buildCallbackRedirectUrl('https://exam-oex4.vercel.app/', '#curriculum?classId=c1', {
    google: 'connected',
    email: 'teacher@gmail.com',
  })
  assert.equal(
    okUrl,
    'https://exam-oex4.vercel.app/#curriculum?classId=c1&google=connected&email=teacher%40gmail.com',
  )
  const errUrl = buildCallbackRedirectUrl(undefined, '#//evil.com', {
    google: 'error',
    reason: 'missing_scope',
  })
  assert.equal(errUrl, 'https://exam-oex4.vercel.app/#curriculum?google=error&reason=missing_scope')
})
