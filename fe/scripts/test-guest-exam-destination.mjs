import test from 'node:test'
import assert from 'node:assert/strict'

globalThis.Option = class { constructor(text, value) { this.text = text; this.value = value } }
class Select extends EventTarget {
  dataset = {}
  options = []
  value = ''
  replaceChildren(...options) { this.options = options; this.value = options[0]?.value ?? '' }
}
const { bindGuestExamDestination, guestPlaces } = await import('../src/js/utils/guest-exam-destination.js')
const lesson = id => ({ id, name: `Bài ${id}` })
const catalog = {
  classes: [{ id: 'hoa12', subject: 'Hóa', grade: 12, chapters: [{ id: 'este', name: 'Ester', lessons: [lesson('b1'), lesson('b2')] }] }],
  tracks: [{ id: 'hsa', code: 'HSA', name: 'HSA', chapters: [{ id: 'toan', name: 'Toán học', lessons: [{ id: 'thu', name: 'Đề thi thử' }] }, { id: 'hoa', name: 'Khoa học', lessons: [lesson('h1')] }] }]
}
const bind = query => {
  const selects = [new Select(), new Select(), new Select()]
  bindGuestExamDestination(guestPlaces(catalog), new URLSearchParams(query), ...selects)
  return selects
}

test('Phần thi của kì thi chọn được làm nơi lưu đề và quay lại đúng kì thi', () => {
  const [cls, chapter, topic] = bind('guestClassId=hsa&chapterId=toan')
  assert.deepEqual(cls.options.map(o => o.text), ['Cổng khách · Hóa 12', 'Cổng khách · HSA'])
  assert.deepEqual([cls.value, chapter.value, topic.value], ['hsa', 'toan', 'thu'])
  assert.equal(cls.dataset.guestReturn, '#admin-guest-portal?tab=exams&classId=hsa')
  cls.value = 'hoa12'
  cls.dispatchEvent(new Event('change'))
  assert.equal(cls.dataset.guestReturn, '#admin-guest-portal?tab=exams&grade=12&classId=hoa12')
  assert.deepEqual([chapter.value, topic.value], ['este', ''])
})

test('Backend cũ chưa trả tracks vẫn dùng được; lớp lạ bị từ chối', () => {
  assert.deepEqual(guestPlaces({ classes: catalog.classes }).map(p => p.label), ['Hóa 12'])
  assert.throws(() => bind('guestClassId=khac'), /Không tìm thấy/)
})
