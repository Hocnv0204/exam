// Unit tests cho google-accounts logic (Node >= 22.13, không mạng).
// Run: node --test supabase/scripts/test-google-accounts.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  canDeleteAccount,
  countSessionsByAccount,
  mapGoogleAccount,
  resolveImportedAccountIdentity,
  validateAccountIdBody,
  validateDeleteQuery,
} from '../functions/google-accounts/logic.ts'

test('mapGoogleAccount never exposes token_secret_id or google_sub', () => {
  const mapped = mapGoogleAccount(
    {
      id: '11111111-1111-1111-1111-111111111111',
      email: 'teacher@gmail.com',
      display_name: 'Teacher',
      is_default: true,
      status: 'ACTIVE',
      last_error: null,
      last_error_at: null,
      created_at: '2026-12-10T00:00:00Z',
      token_secret_id: 'secret-uuid-should-hide',
      google_sub: 'sub-should-hide',
    },
    { pending: 3, total: 10 },
  )
  assert.equal('token_secret_id' in mapped, false)
  assert.equal('google_sub' in mapped, false)
  assert.deepEqual(mapped, {
    id: '11111111-1111-1111-1111-111111111111',
    email: 'teacher@gmail.com',
    displayName: 'Teacher',
    isDefault: true,
    status: 'ACTIVE',
    lastError: null,
    lastErrorAt: null,
    pendingSessions: 3,
    totalSessions: 10,
    createdAt: '2026-12-10T00:00:00Z',
  })
})

test('countSessionsByAccount tallies pending and total sessions per account', () => {
  const counts = countSessionsByAccount([
    { google_account_id: 'a1', status: 'PENDING' },
    { google_account_id: 'a1', status: 'READY' },
    { google_account_id: 'a2', status: 'EXPIRED' },
    { google_account_id: null, status: 'PENDING' },
  ])
  assert.deepEqual(counts.get('a1'), { pending: 1, total: 2 })
  assert.deepEqual(counts.get('a2'), { pending: 0, total: 1 })
  assert.equal(counts.has('null'), false)
})

test('canDeleteAccount enforces default & pendingSessions rules', () => {
  const blockedDefault = canDeleteAccount({
    isDefault: true,
    totalAccounts: 2,
    pendingSessions: 0,
    force: true,
  })
  assert.equal(blockedDefault.ok, false)
  assert.equal(blockedDefault.status, 409)
  assert.equal(blockedDefault.code, 'DEFAULT_ACCOUNT_DELETE_BLOCKED')

  const blockedPending = canDeleteAccount({
    isDefault: false,
    totalAccounts: 2,
    pendingSessions: 4,
    force: false,
  })
  assert.equal(blockedPending.ok, false)
  assert.equal(blockedPending.status, 409)
  assert.deepEqual(blockedPending.details, { pendingSessions: 4 })

  assert.equal(
    canDeleteAccount({ isDefault: false, totalAccounts: 2, pendingSessions: 4, force: true }).ok,
    true,
  )
  assert.equal(
    canDeleteAccount({ isDefault: true, totalAccounts: 1, pendingSessions: 0, force: false }).ok,
    true,
  )
})

test('validateAccountIdBody & validateDeleteQuery reject invalid inputs', () => {
  assert.equal(validateAccountIdBody({ accountId: 'not-uuid' }).ok, false)
  assert.equal(validateAccountIdBody({ accountId: '11111111-1111-1111-1111-111111111111' }).ok, true)
  assert.equal(validateDeleteQuery('11111111-1111-1111-1111-111111111111', 'invalid').ok, false)
  assert.deepEqual(
    validateDeleteQuery('11111111-1111-1111-1111-111111111111', 'true'),
    { ok: true, data: { accountId: '11111111-1111-1111-1111-111111111111', force: true } },
  )
})

test('resolveImportedAccountIdentity prefers userinfo, falls back to tokeninfo, then legacy-env', () => {
  assert.deepEqual(
    resolveImportedAccountIdentity({
      userinfo: { sub: 'u1', email: 'a@gmail.com', name: 'A' },
      tokenScope: 'openid email meet',
    }),
    { sub: 'u1', email: 'a@gmail.com', displayName: 'A', scopes: 'openid email meet' },
  )
  assert.deepEqual(
    resolveImportedAccountIdentity({
      userinfo: null,
      tokeninfo: { sub: 't1', email: 'b@gmail.com', scope: 'meet' },
    }),
    { sub: 't1', email: 'b@gmail.com', displayName: null, scopes: 'meet' },
  )
  assert.deepEqual(
    resolveImportedAccountIdentity({ userinfo: null, tokeninfo: null }),
    { sub: 'legacy-env', email: 'Tài khoản hiện tại', displayName: null, scopes: '' },
  )
})
