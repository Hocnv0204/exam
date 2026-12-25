import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

globalThis.localStorage = globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} }
globalThis.window = { location: { hash: '', search: '', pathname: '/', origin: 'https://exam.test' }, addEventListener() {}, matchMedia: () => ({ matches: false }) }
globalThis.location = window.location
// Không có document.head để các màn không nạp CSS trong Node.
globalThis.document = { documentElement: { dataset: {}, style: {} }, addEventListener() {}, dispatchEvent() {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null }

const load = name => import(`../src/js/views/admin-guest/${name}.js`)
const [stats, overview, results, accounts, account, exam, copy] = await Promise.all(
  ['stats', 'overview', 'results', 'accounts', 'account-detail', 'exam-detail', 'copy-exams'].map(load))
const { buildPlaces } = await import('../src/js/utils/guest-catalog.js')

const counts = (documents, exams = 0, openExams = exams) => ({ documents, exams, openExams, liveDocuments: documents })
const chapter = (id, name, c, lessons = [], extra = {}) => ({ id, name, counts: c, lessons, ...extra })
const catalog = {
  classes: [
    { id: 'c12', grade: 12, subject: 'Hóa', counts: counts(41, 3, 2), chapters: [
      chapter('h1', 'Ester – Lipid', counts(41, 3, 2), [{ id: 'l1', name: 'Ester', counts: counts(41, 3) }, { id: 'l2', name: 'Xà phòng', counts: counts(0) }]),
      chapter('h2', 'Pin điện', counts(0), [{ id: 'l3', name: 'Pin <Galvani>', counts: counts(0) }])] },
    { id: 'c11', grade: 11, subject: 'Toán', counts: counts(0, 1), chapters: [chapter('h3', 'Giữa kì II', counts(0, 1), [])] }
  ],
  tracks: [
    { id: 't1', code: 'HSA', name: 'HSA', fullName: 'ĐGNL Hà Nội', visible: true, counts: counts(3), chapters: [chapter('p1', 'Toán học', counts(3), [{ id: 'pl1', name: 'Chung', counts: counts(3) }])] },
    { id: 't2', code: 'QDA', name: 'QDA', fullName: 'ĐGNL Quốc phòng', visible: false, counts: counts(0), chapters: [] }
  ]
}
const places = buildPlaces(catalog)
const row = extra => ({ classId: 'c12', chapterId: 'h1', lessonId: 'l1', submissionId: 's1', homeworkId: 'e1', title: 'Đề <1>', mark: 8.25, score: 33, maxScore: 40,
  submittedAt: '2026-12-23T18:30:00Z', correctCount: 20, wrongCount: 8, durationSeconds: 2820, studentId: 'g1', studentName: 'Trần "Khôi"', username: 'khach.khoi', ...extra })

test('Cần xử lý: số việc bằng đúng danh sách mở ra, mục 0 không hiện', () => {
  const gaps = overview.findGaps(places)
  assert.deepEqual(gaps.lessons.map(g => g.lesson.id), ['l2', 'l3'])
  assert.deepEqual(gaps.chapters.map(g => g.chapter.id), ['h2'])
  assert.deepEqual(gaps.tracks.map(g => g.place.id), ['t2'])
  const items = overview.todoItems(places, { unassignedDocuments: 5, duplicateExams: 0 })
  assert.deepEqual(items.map(it => it.n), [5, 2, 1, 1])
  assert.match(overview.todoHtml([]), /Không có việc nào/)
})

test('Độ phủ: tên cột ngắn, mức màu và ô dẫn đúng chương', () => {
  assert.deepEqual(overview.shortNames([{ name: 'Ester' }, { name: 'Giữa kì I' }, { name: 'Cuối kỳ II' }, { name: 'Đại cương' }]), ['Ch. 1', 'GK I', 'CK II', 'Ch. 2'])
  assert.deepEqual([counts(0), counts(0, 2), counts(9), counts(10), counts(25)].map(c => overview.levelOf({ counts: c })), ['blank', 'exams', 'some', 'good', 'full'])
  const html = overview.coverageHtml(places)
  assert.match(html, /is-full" href="#admin-guest-portal\?tab=documents&amp;classId=c12&amp;chapterId=h1"/)
  assert.match(html, /is-exams" href="#admin-guest-portal\?tab=exams&amp;classId=c11/)
  assert.match(html, /41 tài liệu, 2 đề đang mở/)
})

test('Tổng quan: chưa có lượt nào thì nói rõ, không vẽ biểu đồ rỗng', () => {
  const totals = { visits: 0, downloads: 0, practices: 0, submissions: 0, examStarts: 0, guestAccounts: 0 }
  const html = overview.activityHtml({ period: '7d', bucketUnit: 'day', buckets: [], totals, trackedSince: '2026-12-18T00:00:00Z' })
  assert.match(html, /Chưa có lượt truy cập/)
  assert.doesNotMatch(html, /gsi-bars/)
  assert.match(overview.topHtml([{ id: 'x', title: '<b>', count: 2 }], () => '#x', ''), /&lt;b&gt;/)
})

test('Giờ luôn theo Việt Nam, điểm dùng dấu phẩy, dữ liệu thiếu hiện Chưa có', () => {
  assert.match(stats.when('2025-12-23T18:30:00Z'), /^24\/12\/2025, 01:30$/)
  assert.equal(stats.when(null), 'Chưa có')
  assert.equal(stats.markText(8.25), '8,3')
  assert.equal(stats.markText(null), 'Chưa có')
  assert.equal(stats.minutes(40), 'Dưới 1 phút')
  assert.equal(stats.bucketLabel('2026-12-20T17:00:00Z', 'day').short, '21/12')
})

test('Dòng kết quả: escape, dẫn tới hồ sơ, đề và bài làm', () => {
  const html = stats.resultRow(row(), places).join('')
  assert.match(html, /Đề &lt;1&gt;/)
  assert.doesNotMatch(html, /Trần "Khôi"/)
  assert.match(html, /view=account&amp;id=g1/)
  assert.match(html, /view=exam&amp;id=e1/)
  assert.match(html, /#assignment-review\?submissionId=s1/)
  assert.match(html, /Hóa 12 · Ester – Lipid/)
  assert.equal(stats.resultRow(row(), places, { showPerson: false, showCounts: false }).length, 4)
  assert.match(stats.resultRow(row({ mark: null, pending: true }), places).join(''), /<b>Chờ chấm<\/b><\/span>/)
})

test('Kết quả: bộ lọc bỏ giá trị lạ, CSV chặn công thức và giữ tiếng Việt', () => {
  const filter = results.readFilter(new URLSearchParams('classId=la&scoreBand=x&period=7d&scoreBin=3&page=-2&limit=999'), places)
  assert.equal(filter.classId, '')
  assert.equal(filter.scoreBand, '')
  assert.equal(filter.period, '7d')
  assert.equal(filter.scoreBin, '3')
  assert.equal(filter.page, 1)
  assert.equal(filter.limit, 10)
  const csv = results.resultsCsv([row({ studentName: '=HYPERLINK("x")', title: 'Đề "A"\nB', username: '  +1' })], places)
  assert.equal(csv.charCodeAt(0), 0xfeff)
  const [head, line, ...rest] = csv.slice(1).split('\r\n')
  assert.equal(rest.length, 0)
  assert.equal(head.split(',').length, 13)
  assert.match(line, /^"'=HYPERLINK\(""x""\)","'  \+1","Đề ""A"" B","Hóa 12"/)
  assert.match(line, /"8\.25"/)
  assert.match(line, /"2026-12-24 01:30:00"$/)
})

test('Tài khoản: gợi ý tên không dấu, mật khẩu đủ mạnh, tin nhắn có đủ thông tin', () => {
  assert.equal(accounts.suggestUsername('Đặng Thị Phượng'), 'khach.phuong')
  assert.equal(accounts.suggestUsername('  '), '')
  const passwords = new Set(Array.from({ length: 200 }, accounts.suggestPassword))
  assert.equal(passwords.size, 200)
  for (const p of passwords) assert.match(p, /^[a-hj-kmnp-z]{6}[2-9]{4}$/)
  const text = accounts.accountMessage({ fullName: 'Trần Minh Khôi', username: 'khach.khoi', password: 'abcdef2345' })
  for (const part of ['Minh Khôi', 'khach.khoi', 'abcdef2345', 'https://exam.test/#login?guest=1']) assert.ok(text.includes(part), part)
  assert.match(accounts.rowOf({ id: 'g1', fullName: 'A', username: 'a', submissions: 0, average: null, isLocked: true }).cells.join(''), /Mở khóa a/)
})

test('Hồ sơ: chuỗi ngày luyện tính theo giờ Việt Nam, đứt ngày thì dừng', () => {
  const now = Date.parse('2026-12-24T18:00:00Z') // 01:00 ngày 25 ở Việt Nam
  assert.equal(account.streakOf(['2026-12-25', '2026-12-24', '2026-12-22'], now), 2)
  assert.equal(account.streakOf(['2026-12-24', '2026-12-23'], now), 2)
  assert.equal(account.streakOf(['2026-12-23'], now), 0)
  assert.equal(account.streakOf([], now), 0)
  assert.equal(account.trendHtml([{ mark: 5, title: 'x', submittedAt: '2026-12-01' }]), '')
  assert.match(account.lessonsHtml([{ lessonId: 'l', name: '<i>', correct: 2, total: 5 }]), /&lt;i&gt;[\s\S]*40%[\s\S]*is-low/)
})

const examData = { id: 'e1', title: 'Đề', live: true, open: true, allowGuestPractice: false, durationMinutes: 50, maxAttempts: 1, questionCount: 28, classId: 'c12', chapterId: 'h1', lessonId: 'l1',
  stats: { submissions: 0, guests: 0, average: null, best: null, averageSeconds: null, bins: Array(10).fill(0) }, practices: 0, attempts: 0, practiceSince: '2026-12-24T00:00:00Z', hardest: [] }

test('Chi tiết đề: chưa có bài thì không vẽ cột; chương đang ẩn thì cảnh báo', () => {
  const none = exam.detailHtml(examData, { items: [], total: 0 }, places)
  assert.match(none, /chưa ai nộp bài/)
  assert.doesNotMatch(none, /gsi-bars|gsx-warn/)
  assert.match(exam.detailHtml({ ...examData, open: false }, { items: [], total: 0 }, places), /gsx-warn/)
  const some = exam.detailHtml({ ...examData, stats: { ...examData.stats, submissions: 3, guests: 2, average: 6, best: 9, averageSeconds: 60, bins: [0, 0, 0, 0, 1, 0, 0, 0, 1, 1] } }, { items: [row()], total: 3 }, places)
  assert.deepEqual([...some.matchAll(/điểm: (\d+)"/g)].map(m => m[1]).filter((_, i) => i % 2 === 0), ['0', '0', '1', '0', '2'])
  assert.match(exam.hardestHtml([{ number: 3, wrong: 2, total: 3, text: '' }]), /dạng hình ảnh[\s\S]*67%/)
  const cut = exam.hardestHtml([{ number: 1, wrong: 1, total: 1, text: 'Cho $x=1$ và $y = \\fra' }, { number: 2, wrong: 1, total: 1, text: 'Tính $a<b$' }])
  assert.match(cut, /Cho \$x=1\$ và…</, 'công thức bị cắt dở thì bỏ')
  assert.match(cut, /Tính \$a&lt;b\$</)
})

test('Sao chép: tên gợi ý không lặp, không quá 120 ký tự; thiếu nơi lưu thì chỉ đúng ô', () => {
  const dest = { classId: 'c12', chapterId: 'h1', lessonId: 'l1' }
  assert.equal(copy.suggestTitle(places, dest, ' Đề 1 '), 'Hóa 12 - Ester – Lipid - Đề 1')
  assert.equal(copy.suggestTitle(places, dest, 'Hóa 12 Đề 1'), 'Ester – Lipid - Hóa 12 Đề 1')
  assert.equal(copy.suggestTitle(places, {}, 'Đề 1'), 'Đề 1')
  assert.equal(copy.suggestTitle(places, dest, 'a'.repeat(108)), `Hóa 12 - ${'a'.repeat(108)}`)
  assert.ok(copy.suggestTitle(places, dest, 'b'.repeat(200)).length <= 120)
  const field = item => copy.checkItem(places, { title: 'x', dest, ...item })?.[0]
  assert.equal(field({}), undefined)
  assert.equal(field({ title: ' ' }), 'title')
  assert.equal(field({ dest: {} }), 'classId')
  assert.equal(field({ dest: { classId: 'c12' } }), 'chapterId')
  assert.equal(field({ dest: { classId: 'c12', chapterId: 'h1' } }), 'lessonId')
  assert.match(copy.sourceRow({ id: 's', title: 'A' }, false, true), / disabled/)
  assert.doesNotMatch(copy.sourceRow({ id: 's', title: 'A' }, true, true), / disabled/)
})

test('CSS mới chỉ áp trong Site khách Admin Pro và không có màu cứng', () => {
  for (const name of ['guest-site-insights', 'guest-site-overview']) {
    const css = readFileSync(new URL(`../src/css/admin-pro/pages/${name}.css`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const preludes = [...css.matchAll(/([^{}]+)\{/g)].map(m => m[1].trim()).filter(p => !p.startsWith('@media'))
    assert.ok(preludes.length > 40)
    for (const line of preludes.flatMap(p => p.split(/,\n/))) assert.ok(line.trim().startsWith('html[data-admin-ui="pro"] #guest-site '), line)
    assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/)
  }
})
