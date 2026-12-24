import test from 'node:test'
import assert from 'node:assert/strict'

globalThis.localStorage = globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} }
globalThis.window = { location: { hash: '', search: '', pathname: '/', origin: 'https://site.example' }, addEventListener() {}, matchMedia: () => ({ matches: false }) }
globalThis.location = window.location
globalThis.document = { documentElement: { dataset: {} }, addEventListener() {}, querySelector: () => null, getElementById: () => null }

const { buildPlaces } = await import('../src/js/utils/guest-catalog.js')
const m = await import('../src/js/views/admin-guest/documents.js')

const lesson = (id, name) => ({ id, name, counts: { documents: 1, exams: 0 } })
const places = buildPlaces({
  classes: [{
    id: 'c1', grade: 12, subject: 'Hóa', counts: { documents: 9, exams: 0, unassigned: 6 },
    chapters: [
      { id: 'ch1', name: 'Ester', hidden: false, lessons: [lesson('l1', 'Bài A'), lesson('l2', 'Bài B')], counts: { documents: 5, unassigned: 3 } },
      { id: 'ch2', name: 'Cuối kì', hidden: true, lessons: [], counts: { documents: 4, unassigned: 3 } }
    ]
  }],
  tracks: [{
    id: 't1', code: 'HSA', name: 'HSA', visible: true, counts: { documents: 6, unassigned: 6 },
    chapters: [{ id: 'p1', name: 'Toán', hidden: false, lessons: [lesson('s1', 'Đề thi thử')], counts: { documents: 6, unassigned: 6 } }]
  }]
})
const filterOf = query => m.readFilter(new URLSearchParams(query), places)

test('bộ lọc đọc từ địa chỉ bỏ giá trị lạ và mục không còn', () => {
  const f = filterOf('classId=c1&chapterId=ch1&lessonId=l2&kind=REVIEW&status=draft&sort=popular&page=3&limit=50&q=%20amin%20')
  assert.deepEqual(f, { classId: 'c1', chapterId: 'ch1', lessonId: 'l2', unassigned: '', kind: 'REVIEW', status: 'draft', sort: 'popular', q: 'amin', page: 3, limit: 50 })
  const bad = filterOf('classId=c1&chapterId=p1&lessonId=l1&kind=X&status=done&sort=attempts&page=-2&limit=999&unassigned=1')
  assert.deepEqual(bad, { classId: 'c1', chapterId: '', lessonId: '', unassigned: '', kind: '', status: '', sort: 'new', q: '', page: 1, limit: 10 })
  assert.equal(filterOf('page=abc').page, 1)
  assert.equal(filterOf('page=2.7').page, 2)
  assert.equal(filterOf('classId=c1&chapterId=ch1&lessonId=l1&unassigned=true').unassigned, '')
  assert.equal(m.queryOf(f).admin, true)
  assert.deepEqual(m.urlPatch(filterOf('')).page, '')
})

test('số tệp chưa gắn bài chỉ tính nơi có bài để gắn', () => {
  const [hoa, hsa] = places
  assert.deepEqual(m.looseIn(places, { place: hoa, chapter: hoa.chapters[0] }), { loose: 3, total: 5 })
  assert.equal(m.looseIn(places, { place: hoa, chapter: hoa.chapters[1] }), null)
  assert.equal(m.looseIn(places, { place: hsa }), null)
  assert.deepEqual(m.looseIn(places, {}), { loose: 6, total: 9 })
})

test('dòng tài liệu escape tên và chỉ mời chọn bài khi chương có bài', () => {
  const item = { id: 'd1', title: '<img src=x>"', kind: 'EXERCISE', sizeBytes: 2048, downloads: 0, createdAt: '2026-12-18T00:00:00Z', live: true, classId: 'c1', chapterId: 'ch1', lessonId: null, track: null }
  const html = m.rowOf(item, places, filterOf('classId=c1&chapterId=ch1'), true).cells.join('')
  assert.doesNotMatch(html, /<img/)
  assert.match(html, /data-act="assign-one"/)
  assert.doesNotMatch(html, /undefined|null/)
  assert.doesNotMatch(m.rowOf({ ...item, chapterId: 'ch2' }, places, filterOf('classId=c1&chapterId=ch2'), false).cells.join(''), /assign-one/)
  const track = m.rowOf({ ...item, classId: 't1', chapterId: 'p1', track: { code: 'HSA', name: 'HSA' } }, places, filterOf(''), false).cells[2]
  assert.match(track, /HSA · Toán/)
  assert.doesNotMatch(track, /assign-one/)
})

test('hoàn tác chỉ trả lại khóa đã đổi và báo đúng nơi tệp đang nằm', () => {
  const previous = [{ id: 'd1', chapterId: 'ch1', lessonId: null, kind: 'REVIEW', live: true }]
  assert.deepEqual(m.undoItems(previous, { chapterId: 'ch2', lessonId: 'x' }), [{ id: 'd1', fromChapterId: 'ch2', chapterId: 'ch1', lessonId: null }])
  assert.deepEqual(m.undoItems(previous, { live: false }), [{ id: 'd1', fromChapterId: 'ch1', live: true }])
})

test('vị trí trong hộp thoại: bắt chọn đủ, một bài thì chọn sẵn', () => {
  assert.throws(() => m.readPlace({ classId: '' }), /lớp hoặc kì thi/)
  assert.throws(() => m.readPlace({ classId: 't1', chapterId: '' }, places[1]), /phần thi/)
  assert.throws(() => m.readPlace({ classId: 'c1', chapterId: 'ch1', lessonId: '' }, places[0]), /bài học/)
  assert.equal(m.readPlace({ classId: 'c1', chapterId: 'ch1', lessonId: 'none' }, places[0]).lessonId, null)
  assert.match(m.placeFields(places, { classId: 't1', chapterId: 'p1' }, { needLesson: true }), /value="s1" selected/)
  assert.match(m.placeFields(places, { classId: 'c1', chapterId: 'ch1' }, { needLesson: true }), /<option value="" selected>Chọn bài học/)
  assert.match(m.placeFields(places, { classId: 'c1' }), /Cuối kì \(đang ẩn\)/)
})

test('chỉ nhận PDF thật', async () => {
  await m.checkPdf(new File(['%PDF-1.7 x'], 'a.PDF'))
  await assert.rejects(m.checkPdf(new File(['%PDF-1.7'], 'a.txt')))
  await assert.rejects(m.checkPdf(new File(['hello'], 'a.pdf')))
  await assert.rejects(m.checkPdf(new File([], 'a.pdf')))
  await assert.rejects(m.checkPdf(undefined))
})
