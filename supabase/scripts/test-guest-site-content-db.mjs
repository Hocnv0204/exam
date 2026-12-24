// PGlite tests cho 20261227000000_guest_site_content.sql (không mạng, chỉ dữ liệu giả).
// Chạy: PGLITE_MODULE=<...>/@electric-sql/pglite/dist/index.js node supabase/scripts/test-guest-site-content-db.mjs
import { readSiteContent, SECTIONS } from '../functions/guest-portal/site-content.ts'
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
const one = async (query, args = []) => Object.values((await db.query(query, args)).rows[0])[0]
const save = (version, draft) => one('select guest_save_site_draft($1,$2::jsonb)', [version, JSON.stringify(draft)])
const publish = version => one('select guest_publish_site($1)', [version])
const pick = ({ draft, published, version }) => ({ draft, published, version })

try {
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls;')
  await db.exec(readFileSync(new URL('../migrations/20261227000000_guest_site_content.sql', import.meta.url), 'utf8'))

  assert.deepEqual(await one('select guest_site_state()'), { draft: null, published: null, version: 1, updatedAt: null, publishedAt: null })

  // Nháp không đụng bản đã đăng
  assert.deepEqual(pick(await save(1, { name: 'A' })), { draft: { name: 'A' }, published: null, version: 2 })
  // Hai cửa sổ: cửa sổ giữ số cũ không ghi đè được, kể cả khi đăng
  assert.equal(await save(1, { name: 'B' }), null)
  assert.equal(await publish(1), null)
  assert.deepEqual(pick(await one('select guest_site_state()')), { draft: { name: 'A' }, published: null, version: 2 })

  const live = await publish(2)
  assert.deepEqual(pick(live), { draft: null, published: { name: 'A' }, version: 3 })
  assert.ok(Math.abs(Date.parse(live.publishedAt) - Date.now()) < 60000)

  // Hủy thay đổi: gửi null để bỏ nháp, bản đã đăng giữ nguyên
  assert.deepEqual(pick(await save(3, { name: 'C' })), { draft: { name: 'C' }, published: { name: 'A' }, version: 4 })
  assert.deepEqual(pick(await save(4, null)), { draft: null, published: { name: 'A' }, version: 5 })
  // Đăng khi không có nháp không xóa nội dung
  const again = await publish(5)
  assert.deepEqual(again.published, { name: 'A' })
  assert.equal(again.publishedAt, live.publishedAt)
  // Mọi ô đầy bằng chữ 3 byte vẫn lưu được
  const x = n => 'ệ'.repeat(n)
  const full = readSiteContent({ name: x(60), title: x(80), intro: x(300), phone: '0912345678', email: 'a@b.vn', scoreTitle: x(60),
    scores: Array(6).fill({ subject: x(20), point: x(10) }), facts: Array(6).fill({ label: x(40), text: x(300) }),
    experiences: Array(10).fill({ title: x(80), organization: x(160), period: x(40), achievements: Array(12).fill(x(300)) }),
    sections: SECTIONS.map(id => ({ id, visible: true })) })
  assert.ok(full.content, full.error)
  assert.equal((await save(6, full.content)).version, 7)

  await assert.rejects(save(7, ['x']), /check/)
  await assert.rejects(save(7, { x: 'a'.repeat(200001) }), /check/)
  await assert.rejects(db.query('insert into guest_site_content(only_row) values(true)'), /unique|duplicate/)
  await assert.rejects(db.query('insert into guest_site_content(only_row) values(false)'), /check/)

  for (const role of ['anon', 'authenticated']) {
    await db.exec(`set role ${role}`)
    await assert.rejects(db.query('select * from guest_site_content'), /permission denied/)
    for (const call of ['guest_site_state()', "guest_save_site_draft(7,'{}')", 'guest_publish_site(7)']) {
      await assert.rejects(db.query(`select ${call}`), /permission denied/, `${role} ${call}`)
    }
    await db.exec('reset role')
  }
  await db.exec('set role service_role')
  assert.equal((await publish(7)).version, 8)
  console.log('PASS guest-site-content-db')
} finally {
  await db.close()
}
