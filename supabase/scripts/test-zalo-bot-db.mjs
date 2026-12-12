// PGlite test cho migration 20261207000000_zalo_bot_reminders.sql (không mạng, không dữ liệu thật).
// Phần pg_cron (20261207000001) không chạy được trên PGlite → chỉ kiểm nội dung tĩnh.
// PGLITE_MODULE=<…>/@electric-sql/pglite/dist/index.js node supabase/scripts/test-zalo-bot-db.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const modulePath = process.env.PGLITE_MODULE
if (!modulePath) { console.log('SKIP: set PGLITE_MODULE'); process.exit(0) }
const { PGlite } = await import(pathToFileURL(modulePath).href)
const db = new PGlite()

await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
  CREATE TABLE public.profiles (id UUID PRIMARY KEY, full_name TEXT, role TEXT NOT NULL DEFAULT 'STUDENT');
  CREATE TABLE public.classes (id UUID PRIMARY KEY, name TEXT NOT NULL);
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  -- Giả lập Supabase Vault tối thiểu (không mã hoá — chỉ để test logic).
  CREATE SCHEMA vault;
  CREATE TABLE vault.secrets (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT UNIQUE, description TEXT, secret TEXT NOT NULL);
  CREATE VIEW vault.decrypted_secrets AS SELECT id, name, description, secret, secret AS decrypted_secret FROM vault.secrets;
  CREATE FUNCTION vault.create_secret(new_secret TEXT, new_name TEXT DEFAULT NULL, new_description TEXT DEFAULT '') RETURNS UUID
    LANGUAGE sql AS $$ INSERT INTO vault.secrets (secret, name, description) VALUES (new_secret, new_name, new_description) RETURNING id $$;
  CREATE FUNCTION vault.update_secret(secret_id UUID, new_secret TEXT DEFAULT NULL, new_name TEXT DEFAULT NULL, new_description TEXT DEFAULT NULL) RETURNS VOID
    LANGUAGE sql AS $$ UPDATE vault.secrets SET secret = coalesce(new_secret, secret) WHERE id = secret_id $$;
  INSERT INTO public.profiles VALUES ('00000000-0000-0000-0000-0000000000a1', 'Admin', 'ADMIN');
  INSERT INTO public.classes VALUES ('00000000-0000-0000-0000-0000000000c1', 'Hóa 12'), ('00000000-0000-0000-0000-0000000000c2', 'Lý 11');
`)
const sql = readFileSync(new URL('../migrations/20261207000000_zalo_bot_reminders.sql', import.meta.url), 'utf8')
const sqlAdmin = readFileSync(new URL('../migrations/20261207010000_zalo_group_admin.sql', import.meta.url), 'utf8')
await db.exec(sql)
await db.exec(sqlAdmin)
await db.exec(sql) // chạy lại an toàn (tạo lại bản 3 tham số)
await db.exec(sqlAdmin) // … rồi bản bổ sung xoá nó đi
console.log('✓ migration idempotent')

const C1 = '00000000-0000-0000-0000-0000000000c1'
const C2 = '00000000-0000-0000-0000-0000000000c2'
const ADMIN = '00000000-0000-0000-0000-0000000000a1'
const link = async (code, chat = 'g1', title = 'Nhóm Hóa', adminId = 'zu1', adminName = 'Thầy Học') =>
  (await db.query('SELECT * FROM public.fn_zalo_link_class($1, $2, $3, $4, $5)', [code, chat, title, adminId, adminName])).rows[0]
const fails = async (q, params, pattern) => {
  await assert.rejects(() => db.query(q, params), pattern)
}

// Mã: hợp lệ / hết hạn / đã dùng / không tồn tại / sai định dạng.
await db.query(`INSERT INTO public.zalo_link_codes (code, class_id, created_by, expires_at) VALUES
  ('ABC234', $1, $2, NOW() + interval '15 minutes'),
  ('OLD999', $1, $2, NOW() - interval '1 minute'),
  ('LYA111', $3, $2, NOW() + interval '15 minutes'),
  ('LYB222', $3, $2, NOW() + interval '15 minutes')`, [C1, ADMIN, C2])

assert.equal((await link('xyz')).status, 'INVALID')
assert.equal((await link('NOPE12')).status, 'INVALID')
assert.equal((await link('ABC234', '  ')).status, 'INVALID')
assert.equal((await link('ABC234', 'g1', 't', '  ')).status, 'INVALID') // thiếu người gõ lệnh
assert.equal((await db.query(`SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'fn_zalo_link_class'`)).rows[0].n, 1) // chỉ còn bản 5 tham số
assert.equal((await link('OLD999')).status, 'EXPIRED')
const ok = await link(' abc234 ')
assert.deepEqual([ok.status, ok.class_id, ok.class_name], ['OK', C1, 'Hóa 12'])
assert.equal((await link('ABC234')).status, 'USED')
let cfg = (await db.query('SELECT * FROM public.zalo_configs WHERE class_id = $1', [C1])).rows[0]
assert.equal(cfg.chat_id, 'g1')
assert.equal(cfg.chat_title, 'Nhóm Hóa')
assert.equal(cfg.linked_by, ADMIN)
assert.deepEqual([cfg.admin_zalo_user_id, cfg.admin_zalo_name], ['zu1', 'Thầy Học'])
assert.deepEqual([cfg.is_enabled, cfg.remind_homework, cfg.remind_schedule], [true, true, true])
console.log('✓ fn_zalo_link_class statuses')

// Liên kết lại (nhóm khác) cập nhật bản cũ, xoá lỗi, bật lại; mã khác chưa dùng của lớp bị xoá.
await db.query(`UPDATE public.zalo_configs SET is_enabled = false, last_error = 'x', last_error_at = NOW() WHERE class_id = $1`, [C1])
await db.query(`INSERT INTO public.zalo_link_codes (code, class_id, expires_at) VALUES ('NEW234', $1, NOW() + interval '5 minutes')`, [C1])
assert.equal((await link('NEW234', 'g2', '', 'zu2', '')).status, 'OK')
cfg = (await db.query('SELECT * FROM public.zalo_configs WHERE class_id = $1', [C1])).rows[0]
assert.deepEqual([cfg.chat_id, cfg.chat_title, cfg.is_enabled, cfg.last_error, cfg.admin_zalo_user_id, cfg.admin_zalo_name], ['g2', null, true, null, 'zu2', null])
assert.equal((await db.query('SELECT count(*)::int AS n FROM public.zalo_configs')).rows[0].n, 1)
assert.equal((await link('LYA111', 'g2')).status, 'OK')
assert.equal((await db.query(`SELECT count(*)::int AS n FROM public.zalo_link_codes WHERE code = 'LYB222'`)).rows[0].n, 0)
console.log('✓ relink + stale codes removed')

// Ràng buộc lịch học & nhật ký.
await db.query(`INSERT INTO public.class_schedule_slots (class_id, weekday, start_time, end_time, note) VALUES ($1, 1, '18:30', '20:00', 'ok')`, [C1])
await fails(`INSERT INTO public.class_schedule_slots (class_id, weekday, start_time) VALUES ($1, 8, '18:30')`, [C1], /check/i)
await fails(`INSERT INTO public.class_schedule_slots (class_id, weekday, start_time, end_time) VALUES ($1, 2, '18:30', '18:00')`, [C1], /time_order/)
await fails(`INSERT INTO public.class_schedule_slots (class_id, weekday, start_time) VALUES ($1, 1, '18:30')`, [C1], /class_schedule_slots_unique/)
await db.query(`INSERT INTO public.zalo_reminder_log (kind, ref_key, chat_id) VALUES ('HW_DAILY', 'h1:2026-12-07:07', 'g2')`)
const dup = await db.query(`INSERT INTO public.zalo_reminder_log (kind, ref_key, chat_id) VALUES ('HW_DAILY', 'h1:2026-12-07:07', 'g2') ON CONFLICT (kind, ref_key, chat_id) DO NOTHING RETURNING id`)
assert.equal(dup.rows.length, 0)
await fails(`INSERT INTO public.zalo_reminder_log (kind, ref_key, chat_id) VALUES ('BAD', 'k', 'g')`, [], /check/i)
await fails(`INSERT INTO public.zalo_link_codes (code, class_id, expires_at) VALUES ('abc', $1, NOW())`, [C1], /check/i)
console.log('✓ constraints')

// Quyền: anon/authenticated không đọc bảng, không gọi RPC; RLS bật.
for (const role of ['anon', 'authenticated']) {
  await db.exec(`SET ROLE ${role}`)
  await fails('SELECT * FROM public.zalo_configs', [], /permission denied/)
  await fails(`SELECT * FROM public.fn_zalo_link_class('ABC234', 'g', 't', 'u', 'n')`, [], /permission denied/)
  await db.exec('RESET ROLE')
}
const rls = (await db.query(`SELECT relname, relrowsecurity FROM pg_class WHERE relname IN ('zalo_configs','zalo_link_codes','class_schedule_slots','zalo_reminder_log')`)).rows
assert.equal(rls.length, 4)
assert.ok(rls.every((r) => r.relrowsecurity))
const definer = (await db.query(`SELECT prosecdef, proconfig FROM pg_proc WHERE proname = 'fn_zalo_link_class'`)).rows[0]
assert.equal(definer.prosecdef, true)
assert.ok(String(definer.proconfig).includes('search_path=public'))
console.log('✓ privileges + RLS + SECURITY DEFINER')

// Xoá lớp → liên kết, mã, lịch bị xoá theo.
await db.query('DELETE FROM public.classes WHERE id = $1', [C1])
for (const t of ['zalo_configs', 'class_schedule_slots', 'zalo_link_codes']) {
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM public.${t} WHERE class_id = $1`, [C1])).rows[0].n, 0)
}
console.log('✓ cascade on class delete')

const cron = readFileSync(new URL('../migrations/20261207000001_zalo_reminders_cron.sql', import.meta.url), 'utf8')
assert.match(cron, /cron\.schedule\(\s*'zalo-reminders',\s*'\*\/15 \* \* \* \*'/)
assert.match(cron, /vault\.decrypted_secrets WHERE name = 'zalo_cron_secret'/)
// Secret chỉ được nhắc trong comment hướng dẫn, không có lệnh thật tạo/ghi secret.
const codeLines = cron.split('\n').filter((l) => !l.trim().startsWith('--'))
assert.ok(!codeLines.some((l) => /vault\.create_secret|ZALO_BOT_TOKEN/.test(l)))
console.log('✓ cron migration shape')

// ===== Nhiều bot (20261207020000) =====
const sqlMulti = readFileSync(new URL('../migrations/20261207020000_zalo_multi_bot.sql', import.meta.url), 'utf8')
await db.exec(sqlMulti)
await db.exec(sqlMulti)
assert.equal((await db.query(`SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'fn_zalo_link_class'`)).rows[0].n, 1)
const upsert = async (zid, token, hook = 'hook-secret-1') =>
  (await db.query('SELECT * FROM public.fn_zalo_bot_upsert($1, $2, $3, $4, $5, $6)', [zid, 'Bot ' + zid, 'acc.' + zid, token, hook, ADMIN])).rows[0]
const b1 = await upsert('111', 'tok-1')
assert.equal(b1.created, true)
let secrets = (await db.query('SELECT * FROM public.fn_zalo_bot_secrets($1)', [b1.id])).rows[0]
assert.deepEqual([secrets.token, secrets.webhook_secret, secrets.is_active], ['tok-1', 'hook-secret-1', true])
// Bảng không chứa token rõ.
const botRow = (await db.query('SELECT * FROM public.zalo_bots WHERE id = $1', [b1.id])).rows[0]
assert.ok(!JSON.stringify(botRow).includes('tok-1'))
// Cùng zalo_bot_id → cập nhật token, không tạo bot mới.
const b1again = await upsert('111', 'tok-1b', 'hook-secret-2')
assert.deepEqual([b1again.id, b1again.created], [b1.id, false])
secrets = (await db.query('SELECT * FROM public.fn_zalo_bot_secrets($1)', [b1.id])).rows[0]
assert.deepEqual([secrets.token, secrets.webhook_secret], ['tok-1b', 'hook-secret-2'])
assert.equal((await db.query('SELECT count(*)::int AS n FROM vault.secrets')).rows[0].n, 2)
await fails('SELECT * FROM public.fn_zalo_bot_upsert($1, $2, $3, $4, $5, $6)', ['', 'x', 'y', 't', 'hook-secret', ADMIN], /invalid bot input/)
await fails('SELECT * FROM public.fn_zalo_bot_upsert($1, $2, $3, $4, $5, $6)', ['9', 'x', 'y', 't', 'short', ADMIN], /invalid bot input/)
console.log('✓ bot upsert + vault secrets')

// /link qua bot: lưu bot_id; bot tắt hoặc không tồn tại → INVALID.
const link6 = async (code, botId, chat = 'g9') =>
  (await db.query('SELECT * FROM public.fn_zalo_link_class($1, $2, $3, $4, $5, $6)', [code, chat, 'Nhóm', 'zu9', 'Cô Lan', botId])).rows[0]
await db.query(`INSERT INTO public.zalo_link_codes (code, class_id, expires_at) VALUES ('BOT234', $1, NOW() + interval '5 minutes'), ('BOT567', $1, NOW() + interval '5 minutes')`, [C2])
assert.equal((await link6('BOT234', '00000000-0000-0000-0000-00000000dead')).status, 'INVALID')
await db.query('UPDATE public.zalo_bots SET is_active = false WHERE id = $1', [b1.id])
assert.equal((await link6('BOT234', b1.id)).status, 'INVALID')
await db.query('UPDATE public.zalo_bots SET is_active = true WHERE id = $1', [b1.id])
assert.equal((await link6('BOT234', b1.id)).status, 'OK')
assert.equal((await db.query('SELECT bot_id FROM public.zalo_configs WHERE class_id = $1', [C2])).rows[0].bot_id, b1.id)
console.log('✓ link stores bot_id, rejects inactive/unknown bot')

// Xoá bot: xoá secret Vault, liên kết còn lại mất bot (bot_id NULL).
assert.equal((await db.query('SELECT public.fn_zalo_bot_delete($1) AS ok', [b1.id])).rows[0].ok, true)
assert.equal((await db.query('SELECT public.fn_zalo_bot_delete($1) AS ok', [b1.id])).rows[0].ok, false)
assert.equal((await db.query('SELECT count(*)::int AS n FROM vault.secrets')).rows[0].n, 0)
assert.equal((await db.query('SELECT bot_id FROM public.zalo_configs WHERE class_id = $1', [C2])).rows[0].bot_id, null)
console.log('✓ bot delete clears vault + unsets config bot')

// Quyền: anon/authenticated không gọi được RPC bot, không đọc bảng bot.
for (const role of ['anon', 'authenticated']) {
  await db.exec(`SET ROLE ${role}`)
  await fails('SELECT * FROM public.zalo_bots', [], /permission denied/)
  await fails(`SELECT * FROM public.fn_zalo_bot_secrets('00000000-0000-0000-0000-000000000001')`, [], /permission denied/)
  await fails(`SELECT * FROM public.fn_zalo_bot_upsert('1', 'a', 'b', 'c', 'dddddddd', NULL)`, [], /permission denied/)
  await fails(`SELECT public.fn_zalo_bot_delete('00000000-0000-0000-0000-000000000001')`, [], /permission denied/)
  await db.exec('RESET ROLE')
}
const defs = (await db.query(`SELECT proname, prosecdef, proconfig FROM pg_proc WHERE proname IN ('fn_zalo_bot_upsert','fn_zalo_bot_secrets','fn_zalo_bot_delete','fn_zalo_link_class')`)).rows
assert.equal(defs.length, 4)
assert.ok(defs.every((d) => d.prosecdef && String(d.proconfig).includes('search_path=public')))
console.log('✓ multi-bot privileges')

// ===== Thông báo bài mới (20261209000000) =====
const sqlNotice = readFileSync(new URL('../migrations/20261209000000_zalo_new_homework_notice.sql', import.meta.url), 'utf8')
await db.exec(sqlNotice)
await db.exec(sqlNotice)
assert.equal((await db.query('SELECT notify_new_homework FROM public.zalo_configs LIMIT 1')).rows[0].notify_new_homework, true)
await db.query(`INSERT INTO public.zalo_reminder_log (kind, ref_key, chat_id) VALUES ('HW_NEW', 'hw-1', 'g9')`)
assert.equal((await db.query(`INSERT INTO public.zalo_reminder_log (kind, ref_key, chat_id) VALUES ('HW_NEW', 'hw-1', 'g9') ON CONFLICT (kind, ref_key, chat_id) DO NOTHING RETURNING id`)).rows.length, 0)
await db.query(`INSERT INTO public.zalo_reminder_log (kind, ref_key, chat_id) VALUES ('SCHEDULE_30', 's:1', 'g9')`)
await fails(`INSERT INTO public.zalo_reminder_log (kind, ref_key, chat_id) VALUES ('HW_EVE', 'x', 'g9')`, [], /check/i)
console.log('✓ new-homework notice column + HW_NEW kind')
await db.exec(readFileSync(new URL('../migrations/20261212020000_zalo_meet_notice.sql', import.meta.url), 'utf8'))
assert.equal((await db.query('SELECT notify_meet_created FROM public.zalo_configs LIMIT 1')).rows[0].notify_meet_created,true)
const claim = () => db.query(`INSERT INTO public.zalo_reminder_log (kind,ref_key,chat_id) VALUES ('MEET_NEW','session-1','g9')
  ON CONFLICT (kind,ref_key,chat_id) DO NOTHING RETURNING id`)
assert.equal((await claim()).rows.length,1)
assert.equal((await claim()).rows.length,0)
console.log('ALL OK')
