// node --test supabase/scripts/test-zalo-new-homework.mjs — thông báo bài mới qua bot Zalo (spec 008 bổ sung 3).
import { test } from 'node:test'
import assert from 'node:assert/strict'
globalThis.Deno ??= { env: { get: () => undefined } }
const { isNewlyPublished, buildNewHomeworkText, formatVnDeadline, notifyNewHomeworkZalo, scheduleNewHomeworkZalo } = await import('../functions/create-homework/zalo-notify.ts')

test('isNewlyPublished: chỉ khi bài mới được công bố', () => {
  assert.equal(isNewlyPublished(null, { is_published: true }), true) // tạo mới đã công bố / giao cho lớp
  assert.equal(isNewlyPublished({ is_published: false }, { is_published: true }), true) // nháp → công bố
  assert.equal(isNewlyPublished(null, { is_published: false }), false) // tạo nháp
  assert.equal(isNewlyPublished({ is_published: true }, { is_published: true }), false) // sửa bài đã công bố / đổi hạn
  assert.equal(isNewlyPublished({ is_published: true }, { is_published: false }), false)
})

test('buildNewHomeworkText: cả lớp / giao riêng / bài thi / không hạn', () => {
  const t = buildNewHomeworkText({ className: 'Hóa 12', homework: { id: 'h1', title: 'Luyện tập\nEste', type: 'PRACTICE', deadline: '2026-12-10T16:59:00Z' }, targetNames: [], appBaseUrl: 'https://app.test/' })
  assert.equal(t, [
    '@Tất cả 📣 Có bài mới — Hóa 12',
    '📄 Bài tập: Luyện tập Este',
    '⏰ Hạn nộp: 23:59 10/12/2026',
    '👥 Giao cho: cả lớp',
    '👉 Làm bài tại: https://app.test/#homework-attempt?homeworkId=h1',
    'Chúc các bạn làm bài tốt!',
  ].join('\n'))
  const exam = buildNewHomeworkText({ className: 'Lý', homework: { id: 'e1', title: 'KT 15p', type: 'EXAM', deadline: null }, targetNames: ['An', 'Bình'] })
  assert.match(exam, /📝 Bài thi: KT 15p/)
  assert.match(exam, /Hạn nộp: Không có hạn nộp/)
  assert.match(exam, /Giao cho 2 bạn: An, Bình/)
  assert.match(exam, /#exam-room\?homeworkId=e1/)
  const many = buildNewHomeworkText({ className: 'X', homework: { id: 'h', title: 'T' }, targetNames: Array.from({ length: 33 }, (_, i) => `HS${i}`) })
  assert.match(many, /Giao cho 33 bạn: .*HS29 … và 3 bạn khác/)
  assert.equal(formatVnDeadline('not-a-date'), 'Không có hạn nộp')
})

// Client giả lập Supabase tối thiểu cho luồng gửi.
function fakeClient({ cfg = {}, targets = [], claimTaken = false, creds = { token: 't', webhook_secret: 'w', is_active: true }, archived = false } = {}) {
  const calls = { claims: 0, deletes: 0, updates: [] }
  const chain = (table) => {
    const q = {
      _table: table,
      select() { return q }, eq() { return q }, maybeSingle() {
        if (table === 'lessons') return Promise.resolve({ data: { chapters: { class_id: 'c1', classes: { name: 'Hóa 12', is_archived: archived } } }, error: null })
        if (table === 'zalo_configs') return Promise.resolve({ data: { class_id: 'c1', chat_id: 'g1', bot_id: '11111111-1111-1111-1111-111111111111', is_enabled: true, notify_new_homework: true, ...cfg }, error: null })
        return Promise.resolve({ data: null, error: null })
      },
      upsert() { calls.claims++; return { select: () => Promise.resolve({ data: claimTaken ? [] : [{ id: 'log1' }], error: null }) } },
      delete() { calls.deletes++; return { eq: () => Promise.resolve({ error: null }) } },
      update(v) { calls.updates.push(v); return { eq: () => Promise.resolve({ error: null }) } },
      then(res) { return Promise.resolve({ data: table === 'homework_targets' ? targets : [], error: null }).then(res) },
    }
    return q
  }
  return { calls, from: chain, rpc: () => Promise.resolve({ data: creds ? [creds] : [], error: null }) }
}

async function withFetch(impl, fn) {
  const orig = globalThis.fetch
  const sent = []
  globalThis.fetch = async (url, init) => { sent.push({ url: String(url), body: JSON.parse(init.body) }); return impl() }
  try { await fn(sent) } finally { globalThis.fetch = orig }
}
const ok = () => new Response(JSON.stringify({ ok: true, result: { message_id: 'm' } }), { status: 200 })
const hw = { id: 'h1', lesson_id: 'l1', title: 'Este', type: 'PRACTICE', is_published: true, deadline: null }

test('notify: gửi 1 tin bằng token của bot nhóm, kèm tên học sinh được giao riêng', async () => {
  await withFetch(ok, async (sent) => {
    const client = fakeClient({ targets: [{ profiles: { full_name: 'Bình' } }, { profiles: { username: 'an' } }] })
    await notifyNewHomeworkZalo(client, hw)
    assert.equal(sent.length, 1)
    assert.match(sent[0].url, /\/bott\/sendMessage$/)
    assert.equal(sent[0].body.chat_id, 'g1')
    assert.match(sent[0].body.text, /Giao cho 2 bạn: an, Bình/)
    assert.equal(client.calls.claims, 1)
  })
})

test('notify: không gửi khi tắt công tắc / tắt bot nhóm / bot tắt / lớp lưu trữ / đã thông báo / bài nháp', async () => {
  const cases = [
    fakeClient({ cfg: { notify_new_homework: false } }),
    fakeClient({ cfg: { is_enabled: false } }),
    fakeClient({ cfg: { bot_id: null } }),
    fakeClient({ creds: { token: 't', webhook_secret: 'w', is_active: false } }),
    fakeClient({ archived: true }),
    fakeClient({ claimTaken: true }),
  ]
  await withFetch(ok, async (sent) => {
    for (const c of cases) await notifyNewHomeworkZalo(c, hw)
    await notifyNewHomeworkZalo(fakeClient(), { ...hw, is_published: false })
    assert.equal(sent.length, 0)
  })
})

test('notify: Zalo lỗi tạm thời → bỏ claim + ghi lỗi; lỗi 403 → giữ claim', async () => {
  await withFetch(() => new Response('{}', { status: 500 }), async () => {
    const c = fakeClient()
    await notifyNewHomeworkZalo(c, hw)
    assert.equal(c.calls.deletes, 1)
    assert.match(c.calls.updates[0].last_error, /Thông báo bài mới thất bại \(500\)/)
  })
  await withFetch(() => new Response(JSON.stringify({ ok: false, error_code: 403 }), { status: 403 }), async () => {
    const c = fakeClient()
    await notifyNewHomeworkZalo(c, hw)
    assert.equal(c.calls.deletes, 0)
  })
})

test('schedule: chỉ chạy nền khi bài mới được công bố', () => {
  const queued = []
  globalThis.EdgeRuntime = { waitUntil: (p) => queued.push(p) }
  const c = fakeClient()
  scheduleNewHomeworkZalo(c, { ...hw, is_published: false })
  scheduleNewHomeworkZalo(c, hw, { is_published: true })
  scheduleNewHomeworkZalo(c, null)
  assert.equal(queued.length, 0)
  scheduleNewHomeworkZalo(c, hw, { is_published: false })
  assert.equal(queued.length, 1)
  delete globalThis.EdgeRuntime
  return Promise.allSettled(queued)
})
