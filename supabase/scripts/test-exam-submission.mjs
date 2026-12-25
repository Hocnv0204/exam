// Independent transaction oracle: run with `node --test supabase/scripts/test-exam-submission.mjs`.
// This models the database row lock/rollback boundary; it does not connect to production.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const sql = readFileSync(new URL('../migrations/20261031000000_allow_late_exam_attempts.sql', import.meta.url), 'utf8')
const edge = readFileSync(new URL('../functions/submit-homework/index.ts', import.meta.url), 'utf8')
assert.match(sql, /FOR UPDATE/)
assert.match(sql, /deadlineAt'\s*,\s*s\.created_at \+ h\.duration_minutes/g)
assert.doesNotMatch(sql, /least\(coalesce\(h\.deadline/)
assert.doesNotMatch(sql, /RAISE EXCEPTION 'EXAM_EXPIRED'; END IF;\s*SELECT count\(\*\) INTO attempts/)
assert.match(sql, /h\.deadline IS NOT NULL AND now_at > h\.deadline/)
assert.match(sql, /now_at > cutoff \+ interval '90 seconds'/)
assert.match(sql, /REVOKE ALL ON FUNCTION public\.commit_exam_submission/)
assert.match(edge, /rpc\('commit_exam_submission'/)
assert.match(edge, /const cutoff = new Date\(session\.created_at\)\.getTime\(\) \+ Number\(homework\.duration_minutes\) \* 60000/)

const minute = 60_000
const grace = 90_000
function newExam(overrides = {}) {
  return { published: true, role: 'STUDENT', enrolled: true, targeted: true, maxAttempts: 1,
    submittedCount: 0, started: 0, deadline: 10 * minute, duration: 5 * minute,
    status: null, token: null, draft: [], answer: null, rows: [], violations: 0, maxViolations: 3, ...overrides }
}
function sessionView(s, now) {
  return { deadlineAt: s.started + s.duration, serverNow: now, draftAnswers: structuredClone(s.draft) }
}
function start(s, token, now) {
  if (s.role !== 'STUDENT' || (!s.published && (s.status !== 'ACTIVE' || now > s.started + s.duration + grace)) || !s.enrolled || !s.targeted) throw Error('FORBIDDEN')
  if (s.status === 'ACTIVE') { s.token = token; return sessionView(s, now) }
  if (s.maxAttempts > 0 && s.submittedCount >= s.maxAttempts) throw Error('ATTEMPT_LIMIT')
  s.status = 'ACTIVE'; s.started = now; s.token = token
  return sessionView(s, now)
}
function autosave(s, token, answers, now) {
  if (s.status !== 'ACTIVE' || s.token !== token || s.violations >= s.maxViolations || now >= s.started + s.duration) throw Error('INVALID_TOKEN')
  s.draft = answers
}
function commit(s, token, answers, now, fail = false) {
  if (s.token !== token || !['ACTIVE', 'SUBMITTED'].includes(s.status)) throw Error('INVALID_SESSION')
  if (s.answer !== null) {
    if (JSON.stringify(s.answer) !== JSON.stringify(answers)) throw Error('SUBMISSION_CONFLICT')
    return s.submission
  }
  const cutoff = s.started + s.duration
  if (now >= cutoff && (now > cutoff + grace || JSON.stringify(s.draft) !== JSON.stringify(answers))) throw Error('EXAM_EXPIRED')
  if (!s.enrolled || !s.targeted) throw Error('FORBIDDEN')
  if (s.violations >= s.maxViolations && JSON.stringify(s.draft) !== JSON.stringify(answers)) throw Error('SUBMISSION_CONFLICT')
  // Transaction rollback: simulated answer insert failure leaves every row untouched.
  if (fail) throw Error('ANSWER_INSERT_FAILED')
  s.answer = structuredClone(answers)
  s.rows = structuredClone(answers)
  s.submission = { id: 'stable-id', late: s.deadline !== null && now > s.deadline }
  s.submittedCount++
  s.status = 'SUBMITTED'
  return s.submission
}

test('access, publication, class and target are required even on restart', () => {
  for (const field of ['role', 'published', 'enrolled', 'targeted']) {
    const s = newExam({ [field]: field === 'role' ? 'ADMIN' : false })
    assert.throws(() => start(s, 't', 0), /FORBIDDEN/)
    assert.equal(s.status, null)
  }
  const s = newExam()
  start(s, 'first', 0)
  assert.equal(start(s, 'second', minute).deadlineAt, 5 * minute)
  assert.equal(s.token, 'second')
  assert.throws(() => commit(s, 'first', [], minute), /INVALID_SESSION/)
})

test('exam switched off mid-attempt: running attempt finishes, new attempts stay blocked', () => {
  const s = newExam({ maxAttempts: 0 }); start(s, 't', 0)
  s.published = false
  autosave(s, 't', [{ questionId: 'q' }], minute)
  assert.equal(start(s, 'reload', 2 * minute).draftAnswers.length, 1)
  assert.equal(commit(s, 'reload', s.draft, 3 * minute).id, 'stable-id')
  assert.throws(() => start(s, 'again', 4 * minute), /FORBIDDEN/)
})

test('attempt limit and admin-created active reopen semantics', () => {
  const s = newExam({ submittedCount: 1 })
  assert.throws(() => start(s, 't', 0), /ATTEMPT_LIMIT/)
  s.status = 'ACTIVE'; s.started = 300; s.token = 'admin-placeholder'
  assert.equal(start(s, 'new', 500).deadlineAt, 300 + 5 * minute)
})

test('expiry rejects new drafts and final answers but permits only saved draft for bounded grace', () => {
  const s = newExam(); start(s, 't', 0)
  const draft = [{ questionId: 'q', givenAnswer: { value: 'A' } }]
  autosave(s, 't', draft, 4 * minute)
  assert.throws(() => autosave(s, 't', [], 5 * minute), /INVALID_TOKEN/)
  assert.throws(() => commit(s, 't', [], 5 * minute), /EXAM_EXPIRED/)
  assert.equal(commit(s, 't', draft, 5 * minute + 30_000).late, false)
  const expired = newExam(); start(expired, 't', 0); autosave(expired, 't', draft, minute)
  assert.throws(() => commit(expired, 't', draft, 5 * minute + grace + 1), /EXAM_EXPIRED/)
})

test('due date passed: new exam has full timer and is late only when submitted after due date', () => {
  const s = newExam({ deadline: minute, duration: 5 * minute })
  const view = start(s, 't', 2 * minute)
  assert.deepEqual(view, { deadlineAt: 7 * minute, serverNow: 2 * minute, draftAnswers: [] })
  autosave(s, 't', [{ questionId: 'q' }], 3 * minute)
  assert.equal(commit(s, 't', s.draft, 4 * minute).late, true)
})

test('submission after timer grace but before due date is not late', () => {
  const s = newExam({ deadline: 20 * minute })
  start(s, 't', 0)
  const draft = [{ questionId: 'q' }]
  autosave(s, 't', draft, 4 * minute)
  assert.equal(commit(s, 't', draft, 5 * minute + grace).late, false)
  assert.equal(commit(s, 't', draft, 21 * minute).late, false) // persisted replay
})

test('no due date stays on time, and exact due date is not late', () => {
  const withoutDue = newExam({ deadline: null })
  start(withoutDue, 't', 0)
  assert.equal(commit(withoutDue, 't', [], minute).late, false)
  const exactDue = newExam({ deadline: minute })
  start(exactDue, 't', 0)
  assert.equal(commit(exactDue, 't', [], minute).late, false)
})

test('active session crossing due date resumes with unchanged timer, draft and server clock', () => {
  const s = newExam({ deadline: 2 * minute, duration: 5 * minute })
  start(s, 'old', minute)
  const draft = [{ questionId: 'q' }]
  autosave(s, 'old', draft, minute + 30_000)
  assert.deepEqual(start(s, 'new', 3 * minute), { deadlineAt: 6 * minute, serverNow: 3 * minute, draftAnswers: draft })
  assert.throws(() => autosave(s, 'old', [], 3 * minute), /INVALID_TOKEN/)
  autosave(s, 'new', draft, 4 * minute)
  assert.equal(commit(s, 'new', draft, 5 * minute).late, true)
})

test('due date does not override attempt limit or revoked access', () => {
  const s = newExam({ deadline: 0, submittedCount: 1 })
  assert.throws(() => start(s, 't', minute), /ATTEMPT_LIMIT/)
  s.submittedCount = 0
  start(s, 't', minute)
  s.targeted = false
  assert.throws(() => start(s, 'again', 2 * minute), /FORBIDDEN/)
  assert.throws(() => commit(s, 't', [], 2 * minute), /FORBIDDEN/)
})

test('violations freeze answers and replay survives timer expiration without extending it', () => {
  const s = newExam({ deadline: minute })
  start(s, 't', 2 * minute)
  const draft = [{ questionId: 'q' }]
  autosave(s, 't', draft, 3 * minute)
  s.violations = s.maxViolations
  assert.throws(() => autosave(s, 't', [], 4 * minute), /INVALID_TOKEN/)
  assert.throws(() => commit(s, 't', [], 4 * minute), /SUBMISSION_CONFLICT/)
  assert.equal(commit(s, 't', draft, 7 * minute + 30_000).late, true)
  assert.equal(commit(s, 't', draft, 50 * minute).id, 'stable-id')
})

test('failed insert rolls back; concurrent/retried identical submissions have one result, conflict fails', async () => {
  const s = newExam(); start(s, 't', 0)
  const answer = [{ questionId: 'q', givenAnswer: { value: 'B' } }]
  assert.throws(() => commit(s, 't', answer, minute, true), /ANSWER_INSERT_FAILED/)
  assert.equal(s.status, 'ACTIVE'); assert.equal(s.answer, null); assert.deepEqual(s.rows, [])
  const results = await Promise.all(Array.from({ length: 8 }, () => Promise.resolve().then(() => commit(s, 't', answer, minute))))
  assert.ok(results.every(r => r === results[0]))
  assert.equal(s.submittedCount, 1); assert.equal(s.rows.length, 1)
  assert.throws(() => commit(s, 't', [], minute), /SUBMISSION_CONFLICT/)
  assert.equal(commit(s, 't', answer, 20 * minute).id, 'stable-id')
})
