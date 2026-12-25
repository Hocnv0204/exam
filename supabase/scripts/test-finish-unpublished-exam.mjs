// Hàm máy chủ thật chạy với DB giả: đề vừa tắt chỉ mở cho người có phiên thi.
// node --test supabase/scripts/test-finish-unpublished-exam.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'

const { transformSync } = createRequire(new URL('../../fe/package.json', import.meta.url))('esbuild')
const load = path => transformSync(readFileSync(new URL(path, import.meta.url), 'utf8')
  .replace(/^import .*$/gm, '').replace(/^export (?=(async )?function|const)/gm, ''), { loader: 'ts' }).code
const responses = load('../shared/response-helper.ts')
const student = { id: 'student', role: 'STUDENT', classIds: ['class'] }

function run(name, { published = false, type = 'EXAM', session = null, sessionError = null, user = student, rpc, trial = false } = {}) {
  const calls = []
  const homework = { id: 'hw', type, is_published: published, duration_minutes: 45, max_score: 10, max_attempts: 0,
    title: 'Đề', lessons: { is_trial: trial, chapters: { class_id: 'class' } } }
  const rows = { homeworks: { data: homework }, exam_sessions: { data: session, error: sessionError },
    homework_targets: { data: [] }, exam_logs: { count: 0 }, submissions: { count: 0, data: { id: 'practice' } }, profiles: { data: null },
    questions: { data: [{ id: 'q', question_number: 1, question_type: 'MULTIPLE_CHOICE', prompt: 'A?', question_answers: { mc_answer: 'A' } }] } }
  const db = {
    from(table) {
      const result = { error: null, ...rows[table] }
      const query = new Proxy({}, { get: (_, key) => {
        if (key === 'then') return (ok, fail) => Promise.resolve(result).then(ok, fail)
        return (...args) => {
          if (key === 'eq' && args[0] === 'session_token' && session?.session_token !== args[1]) result.data = null
          if (key === 'insert') calls.push([`insert ${table}`])
          return query
        }
      } })
      return query
    },
    rpc: async (fn, args) => { calls.push([fn, args]); return rpc?.(fn, args) || { data: { id: 'sub', already_submitted: true, total_score: 10 }, error: null } },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) },
  }
  let handle
  const auth = async () => { if (user instanceof Error) throw user; return { user, serviceRoleClient: db } }
  runInNewContext(`${responses}\n${load(`../functions/${name}/index.ts`)}`, {
    serve: fn => { handle = fn }, Response, URL, console: { error() {}, warn() {}, log() {} }, Date, Promise, JSON,
    createServiceRoleClient: () => db, requireStudent: auth, requireAuth: auth, toPublicQuestion: q => ({ id: q.id }),
    submitHomeworkSchema: { safeParse: data => ({ success: true, data: { answers: [], ...data } }) },
    gradeExam: () => ({ totalScore: 10, correctCount: 1, wrongCount: 0, questionResults: [{ isCorrect: true, scoreEarned: 0.25 }] }),
    Deno: { env: { get: () => undefined } }, EdgeRuntime: { waitUntil() {} },
  })
  const headers = { Authorization: 'Bearer x', 'Content-Type': 'application/json' }
  const send = async body => {
    const res = await handle(name === 'submit-homework'
      ? new Request('https://x.test/', { method: 'POST', headers, body: JSON.stringify({ homeworkId: 'hw', ...body }) })
      : new Request('https://x.test/?homeworkId=hw&id=hw', { headers }))
    return { status: res.status, body: await res.json() }
  }
  return { send, calls }
}
const active = (ageSeconds = 60) => ({ id: 's', session_token: 'tok', status: 'ACTIVE', attempt_no: 1, draft_answers: [],
  created_at: new Date(Date.now() - ageSeconds * 1000).toISOString() })

test('nộp bài: đề tắt chỉ nhận khi có đúng phiên thi', async () => {
  const ok = run('submit-homework', { session: active() })
  assert.equal((await ok.send({ sessionToken: 'tok' })).status, 200)
  assert.equal(ok.calls[0][0], 'commit_exam_submission')

  for (const [label, options, body] of [
    ['không có phiên', {}, { sessionToken: 'tok' }],
    ['sai token', { session: active() }, { sessionToken: 'other' }],
    ['thiếu token', { session: active() }, {}],
    ['bài tập thường', { type: 'PRACTICE', session: active() }, { sessionToken: 'tok' }],
    ['làm thử không đăng nhập', { trial: true, user: Error('Unauthorized') }, { sessionToken: 'tok' }],
  ]) {
    const denied = run('submit-homework', options)
    assert.equal((await denied.send(body)).status, 404, label)
    assert.deepEqual(denied.calls, [], label)
  }
})

test('nộp bài: máy chủ dữ liệu báo đề tắt là từ chối dứt khoát (404), lỗi lạ vẫn 500', async () => {
  for (const [message, status] of [['INVALID_EXAM', 404], ['deadlock detected', 500], ['SUBMISSION_CONFLICT', 409]]) {
    const { send } = run('submit-homework', { session: active(), rpc: () => ({ data: null, error: { message } }) })
    assert.equal((await send({ sessionToken: 'tok' })).status, status, message)
  }
})

test('chi tiết đề: đề tắt chỉ mở lại cho người đang thi còn giờ', async () => {
  const status = async options => (await run('homework-detail', options).send()).status
  assert.equal(await status({ session: active() }), 200)
  assert.equal(await status({ session: active(45 * 60 + 60) }), 200, 'còn trong 90 giây ân hạn')
  assert.equal(await status({ session: active(45 * 60 + 120) }), 403, 'phiên quá hạn')
  assert.equal(await status({}), 403)
  assert.equal(await status({ type: 'PRACTICE', session: active() }), 403)
  assert.equal(await status({ sessionError: { message: 'x' } }), 500)
  assert.equal(await status({ session: active(), user: { ...student, classIds: ['khác'] } }), 403, 'vẫn kiểm lớp')
  assert.equal(await status({ published: true }), 200)
})
