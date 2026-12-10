// PGlite test cho migration 20261210000000_google_accounts.sql (không mạng, không dữ liệu thật).
// PGLITE_MODULE=<…>/@electric-sql/pglite/dist/index.js node supabase/scripts/test-google-accounts-db.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const modulePath = process.env.PGLITE_MODULE
if (!modulePath) {
  console.log('SKIP: set PGLITE_MODULE')
  process.exit(0)
}

const { PGlite } = await import(pathToFileURL(modulePath).href)
const db = new PGlite()

await db.exec(`
  CREATE ROLE anon;
  CREATE ROLE authenticated;
  CREATE ROLE service_role BYPASSRLS;
  CREATE SCHEMA IF NOT EXISTS auth;
  CREATE TABLE auth.users (id UUID PRIMARY KEY);
  CREATE TABLE public.profiles (id UUID PRIMARY KEY, full_name TEXT, role TEXT NOT NULL DEFAULT 'STUDENT');
  CREATE TABLE public.lessons (id UUID PRIMARY KEY, title TEXT);
  CREATE FUNCTION public.is_admin() RETURNS BOOLEAN LANGUAGE sql STABLE AS $$ SELECT TRUE $$;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

  -- Giả lập Supabase Vault tối thiểu (không mã hoá — chỉ để test logic).
  CREATE SCHEMA vault;
  CREATE TABLE vault.secrets (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT UNIQUE, description TEXT, secret TEXT NOT NULL);
  CREATE VIEW vault.decrypted_secrets AS SELECT id, name, description, secret, secret AS decrypted_secret FROM vault.secrets;
  CREATE FUNCTION vault.create_secret(new_secret TEXT, new_name TEXT DEFAULT NULL, new_description TEXT DEFAULT '') RETURNS UUID
    LANGUAGE sql AS $$ INSERT INTO vault.secrets (secret, name, description) VALUES (new_secret, new_name, new_description) RETURNING id $$;
  CREATE FUNCTION vault.update_secret(secret_id UUID, new_secret TEXT DEFAULT NULL, new_name TEXT DEFAULT NULL, new_description TEXT DEFAULT NULL) RETURNS VOID
    LANGUAGE sql AS $$ UPDATE vault.secrets SET secret = coalesce(new_secret, secret) WHERE id = secret_id $$;

  INSERT INTO auth.users VALUES ('00000000-0000-0000-0000-0000000000a1');
  INSERT INTO public.profiles VALUES ('00000000-0000-0000-0000-0000000000a1', 'Admin', 'ADMIN');
`)

const meetSql = readFileSync(new URL('../migrations/20261006080443_create_meet_integration.sql', import.meta.url), 'utf8')
const googleSql = readFileSync(new URL('../migrations/20261210000000_google_accounts.sql', import.meta.url), 'utf8')
await db.exec(meetSql)
await db.exec(googleSql)
await db.exec(googleSql) // idempotent
console.log('✓ migration idempotent')

const ADMIN = '00000000-0000-0000-0000-0000000000a1'
const fails = async (q, params, pattern) => {
  await assert.rejects(() => db.query(q, params), pattern)
}
const upsert = async (sub, email, name, scopes, token, createdBy = ADMIN) =>
  (await db.query('SELECT * FROM public.fn_google_account_upsert($1, $2, $3, $4, $5, $6)', [sub, email, name, scopes, token, createdBy])).rows[0]

// 1. Tài khoản đầu tiên tự động thành mặc định, secret lưu Vault.
const a1 = await upsert('sub-1', 'teacher1@example.com', 'Teacher One', 'openid email https://www.googleapis.com/auth/meetings.space.created', 'rt-1')
assert.equal(a1.created, true)
const row1 = (await db.query('SELECT * FROM public.google_accounts WHERE id = $1', [a1.id])).rows[0]
assert.equal(row1.is_default, true)
assert.equal(row1.status, 'ACTIVE')
assert.ok(!JSON.stringify(row1).includes('rt-1'))
const tok1 = (await db.query('SELECT * FROM public.fn_google_account_token($1)', [a1.id])).rows[0]
assert.deepEqual([tok1.refresh_token, tok1.status, tok1.email], ['rt-1', 'ACTIVE', 'teacher1@example.com'])
console.log('✓ first account auto-default + vault token')

// 2. Tài khoản thứ 2 không ghi đè mặc định.
const a2 = await upsert('sub-2', 'teacher2@example.com', 'Teacher Two', 'openid email', 'rt-2')
assert.equal(a2.created, true)
const row2 = (await db.query('SELECT * FROM public.google_accounts WHERE id = $1', [a2.id])).rows[0]
assert.equal(row2.is_default, false)

// 3. Kết nối lại cùng sub -> giữ id, cập nhật token, xoá lỗi, đổi về ACTIVE.
await db.query(`UPDATE public.google_accounts SET status = 'NEEDS_RECONNECT', last_error = 'invalid_grant', last_error_at = NOW() WHERE id = $1`, [a2.id])
await fails('SELECT public.fn_google_account_set_default($1)', [a2.id], /requires reconnect/)
const a2Re = await upsert('sub-2', 'teacher2-new@example.com', 'Teacher 2 Updated', 'openid email scope2', 'rt-2b')
assert.deepEqual([a2Re.id, a2Re.created], [a2.id, false])
const row2Re = (await db.query('SELECT * FROM public.google_accounts WHERE id = $1', [a2.id])).rows[0]
assert.deepEqual([row2Re.status, row2Re.last_error, row2Re.email], ['ACTIVE', null, 'teacher2-new@example.com'])
const tok2 = (await db.query('SELECT * FROM public.fn_google_account_token($1)', [a2.id])).rows[0]
assert.equal(tok2.refresh_token, 'rt-2b')
assert.equal((await db.query('SELECT count(*)::int AS n FROM vault.secrets')).rows[0].n, 2)
console.log('✓ upsert by sub updates vault + clears error')

// 4. Chỉ có tối đa 1 tài khoản mặc định; set_default đổi nguyên tử.
await fails(`UPDATE public.google_accounts SET is_default = TRUE WHERE id = $1`, [a2.id], /idx_google_accounts_single_default/)
assert.equal((await db.query('SELECT public.fn_google_account_set_default($1) AS ok', [a2.id])).rows[0].ok, true)
const defaults = (await db.query('SELECT id, is_default FROM public.google_accounts ORDER BY email')).rows
assert.equal(defaults.filter((d) => d.is_default).length, 1)
assert.equal(defaults.find((d) => d.is_default).id, a2.id)
assert.equal((await db.query('SELECT public.fn_google_account_set_default($1) AS ok', ['00000000-0000-0000-0000-00000000dead'])).rows[0].ok, false)
console.log('✓ single default invariant + atomic set_default')

// 5. Validation input.
await fails('SELECT * FROM public.fn_google_account_upsert($1, $2, $3, $4, $5, $6)', ['', 'a@b.c', '', '', 'rt', ADMIN], /invalid google account input/)
await fails('SELECT * FROM public.fn_google_account_upsert($1, $2, $3, $4, $5, $6)', ['sub', 'a@b.c', '', '', '', ADMIN], /invalid google account input/)

// 6. State OAuth: dùng 1 lần, hết hạn bị từ chối.
const validState = 'a'.repeat(64)
const expiredState = 'b'.repeat(64)
await db.query(`INSERT INTO public.google_oauth_states (state, created_by, return_hash, expires_at) VALUES
  ($1, $2, '#curriculum', NOW() + interval '10 minutes'),
  ($3, $2, '#curriculum', NOW() - interval '1 minute')`, [validState, ADMIN, expiredState])
const consumed = (await db.query('SELECT * FROM public.fn_google_oauth_state_consume($1)', [validState])).rows
assert.equal(consumed.length, 1)
assert.deepEqual([consumed[0].created_by, consumed[0].return_hash], [ADMIN, '#curriculum'])
assert.equal((await db.query('SELECT * FROM public.fn_google_oauth_state_consume($1)', [validState])).rows.length, 0) // replay
assert.equal((await db.query('SELECT * FROM public.fn_google_oauth_state_consume($1)', [expiredState])).rows.length, 0) // expired
assert.equal((await db.query('SELECT * FROM public.fn_google_oauth_state_consume($1)', ['not-hex'])).rows.length, 0)
console.log('✓ oauth state single-use + expiry')

// 7. Xoá tài khoản: xoá secret Vault + SET NULL trên meeting_sessions.
await db.query(`INSERT INTO public.meeting_sessions (space_name, meeting_uri, google_account_id) VALUES ('spaces/s1', 'https://meet.google.com/aaa-bbbb-ccc', $1)`, [a1.id])
assert.equal((await db.query('SELECT public.fn_google_account_delete($1) AS ok', [a1.id])).rows[0].ok, true)
assert.equal((await db.query('SELECT public.fn_google_account_delete($1) AS ok', [a1.id])).rows[0].ok, false)
assert.equal((await db.query('SELECT count(*)::int AS n FROM vault.secrets')).rows[0].n, 1)
assert.equal((await db.query(`SELECT google_account_id FROM public.meeting_sessions WHERE space_name = 'spaces/s1'`)).rows[0].google_account_id, null)
console.log('✓ delete clears vault + nulls meeting_sessions.google_account_id')

// 8. Quyền: anon/authenticated bị chặn hoàn toàn; RLS bật; SECURITY DEFINER + search_path=public.
for (const role of ['anon', 'authenticated']) {
  await db.exec(`SET ROLE ${role}`)
  await fails('SELECT * FROM public.google_accounts', [], /permission denied/)
  await fails('SELECT * FROM public.google_oauth_states', [], /permission denied/)
  await fails(`SELECT * FROM public.fn_google_account_token('${a2.id}')`, [], /permission denied/)
  await fails(`SELECT * FROM public.fn_google_account_upsert('s', 'e@e.com', null, null, 'rt', null)`, [], /permission denied/)
  await fails(`SELECT public.fn_google_account_set_default('${a2.id}')`, [], /permission denied/)
  await fails(`SELECT public.fn_google_account_delete('${a2.id}')`, [], /permission denied/)
  await fails(`SELECT * FROM public.fn_google_oauth_state_consume('${validState}')`, [], /permission denied/)
  await db.exec('RESET ROLE')
}
const rls = (await db.query(`SELECT relname, relrowsecurity FROM pg_class WHERE relname IN ('google_accounts', 'google_oauth_states')`)).rows
assert.equal(rls.length, 2)
assert.ok(rls.every((r) => r.relrowsecurity))
const defs = (await db.query(`SELECT proname, prosecdef, proconfig FROM pg_proc WHERE proname IN (
  'fn_google_account_upsert', 'fn_google_account_token', 'fn_google_account_set_default',
  'fn_google_account_delete', 'fn_google_oauth_state_consume'
)`)).rows
assert.equal(defs.length, 5)
assert.ok(defs.every((d) => d.prosecdef && String(d.proconfig).includes('search_path=public')))
console.log('✓ privileges + RLS + SECURITY DEFINER + search_path')
console.log('ALL OK')
