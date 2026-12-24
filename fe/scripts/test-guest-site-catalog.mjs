import test from 'node:test'
import assert from 'node:assert/strict'

globalThis.localStorage = globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} }
globalThis.window = { location: { hash: '', search: '', pathname: '/' }, addEventListener() {}, matchMedia: () => ({ matches: false }) }
globalThis.document = { documentElement: { dataset: {} }, addEventListener() {}, querySelector: () => null, getElementById: () => null }

const m = await import('../src/js/views/admin-guest/catalog.js')
const L = (documents, exams, name = 'Bài') => ({ id: `${name}-${documents}-${exams}`, name, counts: { documents, exams } })
const node = (documents, exams, lessons = [], more = {}) => ({ id: 'n', name: 'Nút', lessons, chapters: [], counts: { documents, exams, unassigned: 0 }, ...more })

test('tình trạng theo thứ tự ưu tiên', () => {
  const cases = [
    [node(0, 0, [L(0, 0)]), 'Trống'], [node(5, 2, [L(1, 1), L(0, 0)]), '1 bài trống'], [node(5, 0, [L(1, 0), L(0, 0), L(0, 0)]), '2 bài trống'],
    [node(5, 0, [L(1, 0)]), 'Chưa có đề'], [node(4, 0), 'Chưa có đề'], [node(0, 1, [L(0, 1)]), 'Chưa có tài liệu'],
    [node(5, 3, [L(1, 1), L(0, 2)]), '1 bài thiếu tài liệu'], [node(5, 3, [L(1, 1), L(1, 0)]), 'Đủ'], [{ counts: null }, 'Trống']
  ]
  for (const [input, text] of cases) assert.equal(m.statusOf(input).text, text)
})

test('chặn xóa nêu đúng nội dung còn lại', () => {
  assert.equal(m.deleteBlock('chapter', node(33, 7, [L(1, 1), L(1, 1), L(1, 1)]), false).listed, '33 tài liệu, 7 đề và 3 bài học')
  const onlyLessons = m.deleteBlock('chapter', node(0, 0, [L(0, 0)]), false)
  assert.equal(onlyLessons.listed, '1 bài học')
  assert.equal(onlyLessons.hasContent, false)
  assert.equal(m.deleteBlock('chapter', node(0, 0, [L(0, 0)]), true), null)
  assert.equal(m.deleteBlock('lesson', L(0, 0), false), null)
  assert.equal(m.deleteBlock('track', node(0, 0, [], { chapters: [node(0, 0)] }), true).listed, '1 phần thi')
})

test('chuyển vị trí giữ đủ phần tử và chặn ngoài biên', () => {
  assert.deepEqual(m.moveTo(['a', 'b', 'c'], 'a', 2), ['b', 'c', 'a'])
  assert.deepEqual(m.moveTo(['a', 'b', 'c'], 'c', 0), ['c', 'a', 'b'])
  assert.deepEqual(m.moveTo(['a', 'b', 'c'], 'b', 99), ['a', 'c', 'b'])
  assert.deepEqual(m.moveTo(['a', 'b'], 'b', -5), ['b', 'a'])
})

test('tìm chương theo tên chương hoặc tên bài, không cần dấu', () => {
  const chapters = [node(1, 1, [L(1, 1, 'Xà phòng')], { name: 'Ester' }), node(1, 1, [], { name: 'Đại cương' })]
  assert.equal(m.matchChapters(chapters, 'xa phong')[0].name, 'Ester')
  assert.equal(m.matchChapters(chapters, 'ĐAI').length, 1)
  assert.equal(m.matchChapters(chapters, '  ').length, 2)
})

test('đổi thứ tự gửi lần lượt, gộp bản chờ, lỗi thì bỏ phần chờ', async () => {
  let active = 0; let peak = 0
  const sent = []
  const gate = []
  const events = []
  const queue = m.orderQueue(async job => {
    peak = Math.max(peak, ++active)
    sent.push(job.ids.join(''))
    try { await new Promise((ok, no) => gate.push({ ok, no })) } finally { active-- }
  }, { onSaved: () => events.push('saved'), onError: e => events.push(e.message) })
  const job = (ids, parentId = 'p') => ({ type: 'chapter', parentId, ids: [...ids] })
  const done = queue.push(job('ab'))
  queue.push(job('ba'))
  queue.push(job('cab'))
  queue.push(job('xy', 'q'))
  for (let i = 0; i < 3; i++) { gate[i].ok(); await new Promise(r => setTimeout(r)) }
  await done
  assert.deepEqual(sent, ['ab', 'cab', 'xy'])
  assert.equal(peak, 1)
  assert.deepEqual(events, ['saved'])
  const failed = queue.push(job('1'))
  queue.push(job('2'))
  gate[3].no(new Error('hỏng'))
  await failed
  assert.deepEqual(sent.slice(3), ['1'])
  assert.deepEqual(events, ['saved', 'hỏng'])
  await queue.idle()
})

test('chi tiết escape dữ liệu, nêu tệp gắn cho cả chương', () => {
  const evil = '<script>x</script>'
  const chapter = node(5, 1, [L(1, 1, evil)], { name: evil, counts: { documents: 5, exams: 1, unassigned: 4 } })
  const place = { id: 'c1', name: evil, fullName: evil, kind: 'track', visible: true, chapters: [chapter] }
  for (const html of [m.chapterDetail(place, chapter), m.trackDetail(place), m.mainTable([{ node: place, index: 0 }], { track: true, total: 1 })]) {
    assert.doesNotMatch(html, /<script>/)
    assert.doesNotMatch(html, /undefined|NaN/)
  }
  assert.match(m.chapterDetail(place, chapter), /4 tài liệu đang gắn cho cả chương/)
  assert.doesNotMatch(m.chapterDetail(place, { ...chapter, lessons: [] }), /gắn cho cả chương/)
})
