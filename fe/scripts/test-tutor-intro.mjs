import test from 'node:test'
import assert from 'node:assert/strict'

const storage = new Map()
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key)
}

globalThis.sessionStorage = globalThis.localStorage
globalThis.window = globalThis
globalThis.addEventListener = () => {}
globalThis.removeEventListener = () => {}
globalThis.CustomEvent = class { constructor(type, o = {}) { this.type = type; this.detail = o.detail } }
globalThis.document = {
  head: null,
  documentElement: { dataset: {}, style: {} },
  addEventListener: () => {},
  dispatchEvent: () => {},
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null
}

const { api } = await import('../src/js/api.js')
const {
  fetchNewestExams,
  formatScheduleSlot,
  renderIntroClassCards,
  renderIntroLatest,
  renderSampleQuestion,
  renderTutorIntroView
} = await import('../src/js/views/mochi/tutor-intro.js')
const { TUTOR_PROFILE } = await import('../src/js/data/tutor-profile.js')

test('formatScheduleSlot định dạng thứ trong tuần và Chủ nhật', () => {
  assert.equal(formatScheduleSlot({ day: 1, start: '19:30', end: '21:00' }), 'Thứ 2 · 19:30–21:00')
  assert.equal(formatScheduleSlot({ day: 6, start: '08:00', end: '09:30' }), 'Thứ 7 · 08:00–09:30')
  assert.equal(formatScheduleSlot({ day: 7, start: '14:00', end: '16:00' }), 'Chủ nhật · 14:00–16:00')
  assert.equal(formatScheduleSlot({ day: 7, start: '14:00', end: null }), 'Chủ nhật · 14:00')
})

test('renderIntroClassCards escape dữ liệu API và hiển thị tổng quan', () => {
  const html = renderIntroClassCards({
    totals: { classes: 1, activeStudents: 4 },
    classes: [{
      name: '<script>alert(1)</script>',
      gradeBlock: 'Hóa 12',
      description: '<img src=x onerror=alert(1)>',
      schedule: [{ day: 1, start: '19:30', end: '21:00' }],
      activeStudents: 4,
      tuitionFee: 125000,
      sessionsHeld: 3
    }]
  })

  assert.doesNotMatch(html, /<script>/)
  assert.doesNotMatch(html, /<img src=/)
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.match(html, /Thứ 2 · 19:30–21:00/)
  assert.match(html, /<strong>1<\/strong> lớp đang mở/)
  assert.match(html, /Đã học 3 buổi/)
  assert.match(html, /125\.000 đ\/buổi/)
})

test('renderIntroClassCards tính chỗ còn lại và trạng thái đủ sĩ số', () => {
  const seatsLeft = renderIntroClassCards({ classes: [{ name: 'Lớp A', activeStudents: 6, maxStudents: 10 }] })
  assert.match(seatsLeft, /Còn 4 chỗ/)
  assert.match(seatsLeft, /Sĩ số 6\/10/)

  const full = renderIntroClassCards({ classes: [{ name: 'Lớp B', activeStudents: 12, maxStudents: 10 }] })
  assert.match(full, /Đã đủ sĩ số/)
  assert.doesNotMatch(full, /Còn -/)
})

test('renderIntroClassCards dùng lời nhắc liên hệ khi lịch rỗng', () => {
  const html = renderIntroClassCards({ classes: [{ name: 'Lớp chưa xếp lịch', schedule: [] }] })
  assert.match(html, /Lịch học: liên hệ/)
})

test('hồ sơ công khai không chứa thông tin cá nhân bị loại trừ', () => {
  const profileText = JSON.stringify(TUTOR_PROFILE)
  assert.doesNotMatch(profileText, /11\/02\/2004/)
  assert.doesNotMatch(profileText, /Đại Mỗ/)
  assert.doesNotMatch(profileText, /Nam Từ Liêm/)
})

test('Câu hỏi mẫu: chưa chọn thì không lộ đáp án, chọn sai nêu đúng đáp án', () => {
  const fresh = renderSampleQuestion(0)
  assert.doesNotMatch(fresh, /data-state="(right|wrong)"|Chính xác|disabled/)
  // y = x³ − 3x + 1: f″(x) = 6x < 0 tại nghiệm x = −1 của f′.
  const right = [-1, 0, 1, 3].findIndex(x => 3 * x * x - 3 === 0 && 6 * x < 0)
  assert.match(renderSampleQuestion(0, right), /Chính xác/)
  const wrong = renderSampleQuestion(0, 2)
  assert.match(wrong, /đáp án là A/)
  assert.match(wrong, /data-pick="0" data-state="right"/)
  assert.match(wrong, /data-pick="2" data-state="wrong"/)
  assert.match(renderSampleQuestion(1, 1), /Chính xác/)
})

test('Nội dung mới: escape dữ liệu, bỏ nhóm trống, liên kết đúng trang', () => {
  assert.equal(renderIntroLatest([], []), '')
  const html = renderIntroLatest([{ id: 'a b', title: '<img src=x>', subject: 'Toán', grade: 12, kind: 'REVIEW' }], [])
  assert.doesNotMatch(html, /<img|Đề mới nhất/)
  assert.match(html, /#guest-library\?id=a%20b/)
  const exams = [1, 2, 3, 4, 5].map(id => ({ id: `e${id}`, title: `Đề ${id}`, subject: 'Hóa', grade: 11 }))
  const list = renderIntroLatest([], exams)
  assert.match(list, /Đề mới nhất/)
  // Giữ đúng thứ tự mới nhất trước của máy chủ, tối đa 4 đề.
  assert.deepEqual([...list.matchAll(/id=(e\d)/g)].map(m => m[1]), ['e1', 'e2', 'e3', 'e4'])
})

test('Đề mới nhất: mỗi môn và khối một đề, mới nhất trước, có dự phòng khi lỗi', async t => {
  const exams = {
    hoa11: [{ id: 'h11', createdAt: '2026-12-21T11:43:57+00:00' }, { id: 'h11-cu', createdAt: '2026-12-21T11:41:00+00:00' }],
    toan11: [{ id: 't11', createdAt: '2026-12-21T09:04:00+00:00' }],
    hoa12: [{ id: 'h12', createdAt: '2026-12-21T10:17:00+00:00' }],
    trong: []
  }
  let classes = ['toan11', 'trong', 'loi', 'hoa12', 'hoa11'].map(id => ({ id }))
  t.mock.method(api, 'guestList', async (resource, { classId } = {}) => {
    if (resource === 'catalog') {
      if (!classes) throw new Error('lỗi')
      return { classes }
    }
    if (classId === 'loi') throw new Error('lỗi')
    return { items: classId ? exams[classId] : [{ id: 'chung' }] }
  })
  assert.deepEqual((await fetchNewestExams()).map(x => x.id), ['h11', 'h12', 't11'])
  classes = null
  assert.deepEqual((await fetchNewestExams()).map(x => x.id), ['chung'])
})

test('Trang giới thiệu: gia sư đứng đầu, rồi kinh nghiệm, lớp đang mở, học miễn phí', () => {
  const html = renderTutorIntroView()
  const order = ['<h1 id="m-intro-title">Nguyễn Văn Học</h1>', 'Điểm thi THPT 2022', 'Kinh nghiệm giảng dạy', 'id="m-intro-classes"', 'id="m-intro-start-title"', 'data-quiz-body', 'data-latest']
    .map(text => html.indexOf(text))
  assert.ok(order.every((at, i) => at > (order[i - 1] ?? -1)), order.join(','))
  assert.equal(html.match(/<h1/g).length, 1)
  assert.match(html, /<strong>9\.75<\/strong><span>Hóa<\/span>/)
  for (const { title } of TUTOR_PROFILE.experiences) assert.equal(html.split(`<h3>${title}</h3>`).length, 2)
})
