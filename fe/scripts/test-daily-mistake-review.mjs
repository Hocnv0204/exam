import test from 'node:test'
import assert from 'node:assert/strict'
globalThis.localStorage = { getItem: () => null }
globalThis.window = globalThis
globalThis.location = { hash: '#student-dashboard' }
globalThis.addEventListener = () => {}
globalThis.document = { documentElement: { dataset: {}, style: {} }, addEventListener() {} }
const { renderReviewStatus, renderReviewQuestion } = await import('../src/js/components/daily-mistake-review.js')

test('Only available types appear; completion and exhaustion use actual count', () => {
  const initial = renderReviewStatus({total: 3, mc: 0, done: 1})
  assert.match(initial, /Còn 2 câu/)
  assert.doesNotMatch(initial, /Trắc nghiệm/)
  const summary = renderReviewStatus({total: 3, done: 3, correct: 1, exhausted: 1})
  assert.match(summary, /3\/3/)
  assert.match(summary, />1<\/b>Cần ôn lại/)
  assert.match(summary, />1<\/b>Hết lượt/)
})

test('Independent daily subjects: choose unfinished sets, skip chooser for a single subject', () => {
  const math = {subject:'Toán',total:20,mc:16,done:7}
  const html = renderReviewStatus({subjects:[math,{subject:'Hóa',total:4,mc:2,done:4},{subject:'<svg>',total:0,mc:0,done:0}]})
  assert.match(html,/16 trắc nghiệm · 4 đúng\/sai/)
  assert.match(html,/7\/20/)
  assert.equal(html.match(/disabled/g).length,2)
  assert.doesNotMatch(html,/<svg>/)
  assert.doesNotMatch(renderReviewStatus({...math,subjects:[math]}),/review-subject/)
})

test('Four TF radio groups, no answer key before grading, safe rich content', () => {
  const s = { done: 0, total: 5, question: {
    type: 'TRUE_FALSE', level: 'NHAN_BIET', attempt: 5, text: 'Cho $0<x$',
    imageUrl: 'javascript:alert(1)', choices: {A:'<script>',B:'B',C:'C',D:'D'},
    explanation: 'hidden'
  }}
  const html = renderReviewQuestion(s)
  assert.equal(html.match(/type="radio"/g).length,8)
  assert.doesNotMatch(html, /javascript:|<script>|hidden|0<x/)
  const value = { A:true,B:false,C:false,D:false }
  const feedback = renderReviewQuestion(s,{attempt:5,correct:false,value,key:{...value,D:true},explanation:'Giải thích'})
  assert.match(feedback,/hết 5 lượt/)
  assert.match(feedback,/d\) Đ/)
  assert.match(feedback,/Giải thích/)
})
