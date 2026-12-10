import test from 'node:test'
import assert from 'node:assert/strict'
import {
  toVNDateKey,
  presetRange,
  validateRange,
  formatVNDate,
  formatRangeSubtitle,
  formatScoreComma,
  summarizeTuitionPaid,
  filterTransactionsInRange,
  computeHomeworkStatus,
  summarizeAttendance
} from '../src/js/utils/student-detail-metrics.js'

test('presetRange và validateRange xử lý đúng month, d30, custom và khoảng sai', () => {
  const today = '2026-12-10'
  assert.deepEqual(presetRange('month', today), {
    id: 'month',
    label: 'Tháng này',
    from: '2026-12-01',
    to: '2026-12-10'
  })
  assert.deepEqual(presetRange('d30', today), {
    id: 'd30',
    label: '30 ngày qua',
    from: '2026-11-10',
    to: '2026-12-10'
  })
  assert.deepEqual(presetRange('custom', today), {
    id: 'custom',
    label: 'Tuỳ chọn',
    from: '2026-12-01',
    to: '2026-12-10'
  })

  assert.equal(validateRange('2026-12-01', '2026-12-10').valid, true)
  assert.equal(validateRange('2026-12-10', '2026-12-10').valid, true)
  assert.equal(validateRange('2026-12-11', '2026-12-10').valid, false)
  assert.equal(validateRange('2026-02-30', '2026-03-01').valid, false)
  assert.equal(validateRange('', '2026-12-10').valid, false)

  assert.equal(formatRangeSubtitle('month', '2026-12-01', '2026-12-10'), 'Tháng này (01/12 – 10/12)')
  assert.equal(formatRangeSubtitle('d30', '2026-11-10', '2026-12-10'), '30 ngày qua (10/11 – 10/12)')
  assert.equal(formatRangeSubtitle('custom', '2026-11-01', '2026-12-10'), 'Từ 01/11 đến 10/12/2026')
})

test('toVNDateKey và formatVNDate quy đổi đúng múi giờ VN + thứ', () => {
  // 2026-12-09T18:30:00.000Z là 01:30 sáng ngày 10/12/2026 giờ VN (UTC+7).
  assert.equal(toVNDateKey('2026-12-09T18:30:00.000Z'), '2026-12-10')
  assert.equal(formatVNDate('2026-12-04', { withWeekday: true }), 'T6, 04/12')
  assert.equal(formatVNDate('2026-12-06', { withWeekday: true, withYear: true }), 'CN, 06/12/2026')
  assert.equal(formatScoreComma(8.5), '8,5')
  assert.equal(formatScoreComma(null), '—')
})

test('summarizeTuitionPaid tính topup + manual_collect - refund, bỏ auto_deduct/waive, và gắn cờ truncated >= 200', () => {
  const txs = [
    { type: 'topup', amount: 1200000, createdAt: '2026-11-15T03:00:00Z' },
    { type: 'auto_deduct', amount: -150000, createdAt: '2026-11-16T12:00:00Z' },
    { type: 'manual_collect', amount: 300000, createdAt: '2026-11-20T05:00:00Z' },
    { type: 'refund', amount: 100000, createdAt: '2026-11-21T05:00:00Z' },
    { type: 'waive', amount: 150000, createdAt: '2026-11-22T05:00:00Z' },
    { type: 'topup', amount: 600000, createdAt: '2026-12-01T02:00:00Z' }
  ]
  const summary = summarizeTuitionPaid(txs)
  assert.equal(summary.total, 2000000)
  assert.equal(summary.lastTopupAt, '2026-12-01T02:00:00Z')
  assert.equal(summary.truncated, false)

  const big = Array.from({ length: 200 }, (_, i) => ({
    type: 'topup',
    amount: 10000,
    createdAt: `2026-12-01T00:00:${String(i % 60).padStart(2, '0')}Z`
  }))
  const truncSummary = summarizeTuitionPaid(big)
  assert.equal(truncSummary.truncated, true)
  assert.equal(truncSummary.total, 2000000)
})

test('filterTransactionsInRange lọc đúng theo ngày VN và sắp xếp mới nhất trước', () => {
  const txs = [
    { id: '1', type: 'topup', amount: 500000, createdAt: '2026-11-30T16:59:59Z' }, // 23:59:59 VN ngày 30/11
    { id: '2', type: 'topup', amount: 600000, createdAt: '2026-11-30T17:00:00Z' }, // 00:00:00 VN ngày 01/12
    { id: '3', type: 'auto_deduct', amount: -120000, createdAt: '2026-12-05T12:00:00Z' },
    { id: '4', type: 'refund', amount: 120000, createdAt: '2026-12-10T16:59:59Z' }, // 23:59:59 VN ngày 10/12
    { id: '5', type: 'topup', amount: 100000, createdAt: '2026-12-10T17:00:00Z' } // 00:00:00 VN ngày 11/12
  ]
  const filtered = filterTransactionsInRange(txs, '2026-12-01', '2026-12-10')
  assert.deepEqual(filtered.map((t) => t.id), ['4', '3', '2'])
})

test('computeHomeworkStatus tổng hợp đúng đã nộp (lượt cao nhất, đúng hạn/muộn) và chưa làm / quá hạn, xếp chưa làm lên đầu', () => {
  const homeworks = [
    { id: 'hw1', title: 'Điện phân - BT1', deadline: '2026-12-05T23:59:00+07:00', maxScore: 10, isPublished: true },
    { id: 'hw2', title: 'Thế điện cực - BT2', deadline: '2026-12-03T23:59:00+07:00', maxScore: 10, isPublished: true },
    { id: 'hw3', title: 'Pin điện hóa - BT3', deadline: '2026-12-08T23:59:00+07:00', maxScore: 10, isPublished: true },
    { id: 'hw4', title: 'Ôn tập chương 4 - OT1', deadline: '2026-12-12T23:59:00+07:00', maxScore: 10, isPublished: true },
    { id: 'hw5', title: 'Bài nháp', deadline: '2026-12-09T23:59:00+07:00', maxScore: 10, isPublished: false },
    { id: 'hw6', title: 'Bài tháng trước chưa làm', deadline: '2026-11-20T23:59:00+07:00', maxScore: 10, isPublished: true }
  ]
  const scoreTrend = [
    { homeworkId: 'hw1', homeworkTitle: 'Điện phân - BT1', score: 6.5, maxScore: 10, scaledScore: 6.5, isLate: false, isBest: false, submittedAt: '2026-12-04T10:00:00+07:00' },
    { homeworkId: 'hw1', homeworkTitle: 'Điện phân - BT1', score: 8.5, maxScore: 10, scaledScore: 8.5, isLate: false, isBest: true, submittedAt: '2026-12-04T11:00:00+07:00' },
    { homeworkId: 'hw2', homeworkTitle: 'Thế điện cực - BT2', score: 7.4, maxScore: 10, scaledScore: 7.4, isLate: true, isBest: true, submittedAt: '2026-12-04T15:00:00+07:00' }
  ]

  const res = computeHomeworkStatus(homeworks, scoreTrend, '2026-12-01', '2026-12-15', '2026-12-10T14:00:00+07:00')
  assert.deepEqual(res.counts, {
    total: 4,
    done: 2,
    notDone: 2,
    overdue: 1,
    pending: 1,
    onTime: 1,
    late: 1
  })
  assert.equal(res.scores.average, 7.95)
  assert.equal(res.scores.highest, 8.5)
  assert.equal(res.scores.lowest, 7.4)
  assert.deepEqual(
    res.items.map((i) => [i.homeworkId, i.status, i.scaledScore]),
    [
      ['hw3', 'overdue', null],
      ['hw4', 'not_done', null],
      ['hw2', 'late', 7.4],
      ['hw1', 'on_time', 8.5]
    ]
  )
})

test('summarizeAttendance sắp xếp mới nhất trước và xử lý thiếu/lỗi dữ liệu', () => {
  const att = summarizeAttendance({
    summary: { classSessions: 3, countedSessions: 2, present: 1, absent: 1, notCounted: 1, attendanceRate: 50 },
    sessions: [
      { date: '2026-12-01', status: 'PRESENT' },
      { date: '2026-12-04', status: 'ABSENT' },
      { date: '2026-12-02', status: 'NOT_COUNTED' }
    ]
  })
  assert.equal(att.hasData, true)
  assert.equal(att.total, 3)
  assert.equal(att.present, 1)
  assert.equal(att.absent, 1)
  assert.equal(att.rate, 50)
  assert.deepEqual(att.sessions.map((s) => s.date), ['2026-12-04', '2026-12-02', '2026-12-01'])

  const emptyAtt = summarizeAttendance(null)
  assert.equal(emptyAtt.hasData, false)
  assert.equal(emptyAtt.rate, null)

  const errAtt = summarizeAttendance({ error: 'Không tải được dữ liệu điểm danh.' })
  assert.equal(errAtt.hasData, false)
  assert.equal(errAtt.error, 'Không tải được dữ liệu điểm danh.')
})

test('computeHomeworkStatus: bài nộp trước khoảng ngày (hạn nằm trong khoảng) không bị tính là chưa làm', async () => {
  const { computeHomeworkStatus } = await import('../src/js/utils/student-detail-metrics.js')
  const homeworks = [
    { id: 'hw-early', title: 'Nộp sớm', deadline: '2026-12-02T16:59:00Z' },
    { id: 'hw-miss', title: 'Chưa nộp', deadline: '2026-12-03T16:59:00Z' }
  ]
  const res = computeHomeworkStatus(homeworks, [], '2026-12-01', '2026-12-10', new Date('2026-12-10T05:00:00Z'), {
    studentId: 's1',
    submittedHomeworkIds: new Set(['hw-early'])
  })
  assert.deepEqual(res.items.map(i => i.homeworkId), ['hw-miss'])
  assert.equal(res.counts.overdue, 1)
})
