import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { transformSync } from '../../fe/node_modules/esbuild/lib/main.js'
import * as responses from '../shared/response-helper.ts'
import { toPublicQuestion } from '../shared/public-question.ts'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const SECRET = 'BI_MAT'
const row = (extra) => ({
  id: 'q1', question_number: 1, question_type: 'MULTIPLE_CHOICE', points: 0.25, part_title: 'Phần I',
  content: 'Tính $x$', options: null, statements: null, ...extra,
})
const options = [{ id: 'A', text: 'một', isCorrect: SECRET }, { id: 'B', text: 'hai' }]
const statements = [{ key: 'a', text: 'ý a', isTrue: SECRET }, 'ý b']
const secrets = {
  explanation: SECRET, mcAnswer: SECRET, tfAnswers: { a: SECRET }, saAnswer: SECRET,
  answerKey: { mc_answer: SECRET }, metadata: { note: SECRET },
}
const prompt = { isInteractive: true, text: 'Tính $x$', imageUrl: 'https://x/a.png', partTitle: 'Phần I', options, statements, ...secrets }
const nest = (value, times) => times ? nest({ text: JSON.stringify(value), ...secrets }, times - 1) : value

// parsePromptPayload thật của hai màn làm bài: bản đã lọc phải hiển thị y như bản gốc.
const parsers = ['homework-solver', 'exam-room'].map(name => {
  const code = read(`../../fe/src/js/views/${name}.js`).match(/^function parsePromptPayload[\s\S]*?^}/m)[0]
  return runInNewContext(`${code}; parsePromptPayload`, { JSON })
})
const shown = (parse, q) => {
  const p = parse(q.prompt, q.content)
  const items = list => list.map(i => typeof i === 'string' ? i : [i.id || i.key, i.text])
  return JSON.stringify([p.text, p.imageUrl, p.isInteractive, items(p.options), items(p.statements)])
}

const rows = {
  markdown: row({ prompt: JSON.stringify(prompt), options, statements }),
  'object prompt': row({ prompt }),
  'nested once': row({ prompt: JSON.stringify(nest(prompt, 1)) }),
  'nested three times': row({ prompt: JSON.stringify(nest(prompt, 3)) }),
  'plain text': row({ prompt: 'Tính $x$' }),
  latex: row({ prompt: '{x} + 1 = 2' }),
  empty: row({ prompt: '' }),
}

for (const [name, q] of Object.entries(rows)) {
  test(`${name}: bỏ đáp án, giữ nguyên hiển thị`, () => {
    const safe = toPublicQuestion(q)
    assert.ok(!JSON.stringify(safe).includes(SECRET))
    for (const parse of parsers) assert.equal(shown(parse, safe), shown(parse, q))
  })
}

test('JSON lồng quá sâu, JSON trong content và map phương án không lộ dữ liệu', () => {
  const safe = toPublicQuestion(row({
    prompt: JSON.stringify(nest(prompt, 8)), content: JSON.stringify(prompt), options: { A: 'một', answer: SECRET },
  }))
  assert.ok(!JSON.stringify(safe).includes(SECRET))
  assert.equal(safe.content, 'Tính $x$')
  assert.equal(JSON.stringify(safe.options), '{"A":"một"}')
})

// Chạy handler thật với DB giả lập.
async function call(role, { trial = false, type = 'EXAM' } = {}) {
  let handle
  const homework = { id: 'h1', is_published: true, type, lessons: { is_trial: trial, chapters: { class_id: 'c1' } } }
  const answer = { mc_answer: 'A', explanation: SECRET }
  const data = {
    homeworks: homework, homework_targets: [], submissions: null, exam_sessions: null, exam_attempt_requests: null,
    questions: [{ ...rows.markdown, ...(role === 'ADMIN' && { question_answers: [answer] }) }],
  }
  const db = {
    rpc: async () => ({ data: 1 }),
    from(table) {
      const query = { then: (ok, fail) => Promise.resolve({ data: data[table], count: 0, error: null }).then(ok, fail) }
      for (const m of ['select', 'eq', 'order', 'limit', 'single', 'maybeSingle']) query[m] = () => query
      return query
    },
  }
  const code = transformSync(read('../functions/homework-detail/index.ts').replace(/^import .*$/gm, ''), { loader: 'ts' }).code
  runInNewContext(code, {
    ...responses, toPublicQuestion, URL, console, serve: fn => { handle = fn },
    createServiceRoleClient: () => db,
    requireAuth: async () => ({ user: { id: 'u1', role, classIds: ['c1'] } }),
  })
  const res = await handle(new Request('https://x/homework-detail?homeworkId=h1', role ? { headers: { Authorization: 'Bearer x' } } : {}))
  return { status: res.status, body: await res.text() }
}

test('homework-detail: học sinh và khách học thử không nhận lời giải', async () => {
  for (const args of [['STUDENT'], ['STUDENT', { type: 'PRACTICE' }], [null, { trial: true }]]) {
    const { status, body } = await call(...args)
    assert.equal(status, 200)
    assert.ok(body.includes('Tính $x$'))
    assert.ok(!body.includes(SECRET))
  }
})

test('homework-detail: admin vẫn nhận đủ lời giải và đáp án', async () => {
  const { body } = await call('ADMIN')
  const [q] = JSON.parse(body).data.questions
  assert.equal(JSON.parse(q.prompt).explanation, SECRET)
  assert.equal(q.answerKey.explanation, SECRET)
})
