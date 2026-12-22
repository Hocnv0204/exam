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

test('Admin: trạng thái từng bài ôn, câu đã xóa và nội dung không an toàn', async () => {
  const { renderReviewSessions, renderReviewQuestions } = await import('../src/js/views/student-review-history.js')
  assert.match(renderReviewSessions({items:[]}),/chưa làm bài ôn/)
  const html = renderReviewSessions({items:[
    {day:'2026-12-22',subject:'<svg>',total:20,done:20,correct:14,exhausted:2},
    {day:'2026-12-21',subject:'Hóa',total:20,done:8,correct:8,exhausted:0}
  ]})
  assert.doesNotMatch(html,/<svg>/)
  assert.match(html,/Đúng <b>14\/20<\/b> · 6 sai · 2 hết lượt/)
  assert.match(html,/Chưa xong 8\/20/)
  assert.match(html,/21\/12\/2026/)
  const choices = {A:'<script>',B:'b',C:'c',D:'d'}
  const list = renderReviewQuestions([
    {type:'MULTIPLE_CHOICE',attempt:2,correct:false,value:'B',key:'A',text:'x',imageUrl:'javascript:1',choices},
    {type:'TRUE_FALSE',attempt:1,correct:null,value:null,key:{A:true,B:false,C:true,D:true},text:'y',choices},
    {type:'MULTIPLE_CHOICE',attempt:1,correct:true,value:'A',key:null,text:null,choices:null}
  ])
  assert.doesNotMatch(list,/<script>|javascript:/)
  assert.match(list,/class="is-right"><span><b>A\./)
  assert.match(list,/class="is-wrong"><span><b>B\./)
  assert.match(list,/Chưa làm/)
  assert.match(list,/Câu hỏi gốc đã bị xóa/)
})
