// node --test supabase/scripts/test-zalo-reminders-logic.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planReminders, vnParts, vnInstant, addDays, missingStudents, homeworkWindow, sentKey, activeHomeworkSlot, splitCheck } from './zalo-reminders-logic-shim.mjs'

const C1 = 'c1'
const cfg = (over = {}) => ({ class_id: C1, chat_id: 'g1', class_name: 'Hóa 12', is_enabled: true, remind_homework: true, remind_schedule: true, ...over })
const vn = (date, time) => new Date(vnInstant(date, time))
const students = [
  { class_id: C1, student_id: 's1', name: 'Nguyễn Văn A', status: 'ACTIVE', role: 'STUDENT' },
  { class_id: C1, student_id: 's2', name: 'Trần Thị B', status: null, role: 'STUDENT' },
  { class_id: C1, student_id: 's3', name: 'Lê Tạm Nghỉ', status: 'PAUSED', role: 'STUDENT' },
  { class_id: C1, student_id: 's1', name: 'Nguyễn Văn A', status: 'ACTIVE', role: 'STUDENT' }, // trùng
  { class_id: C1, student_id: 't1', name: 'Giáo viên', status: 'ACTIVE', role: 'ADMIN' },
]
const base = (over = {}) => ({ now: vn('2026-12-07', '07:05'), configs: [cfg()], homeworks: [], students, submissions: [], targets: [], slots: [], sentKeys: new Set(), appBaseUrl: 'https://app.test', ...over })
const hw = (id, deadline, extra = {}) => ({ id, class_id: C1, title: `Bài ${id}`, type: 'PRACTICE', deadline: new Date(deadline).toISOString(), ...extra })

test('vnParts / vnInstant / addDays theo giờ Việt Nam', () => {
  assert.deepEqual(vnParts(new Date('2026-12-07T17:30:00Z')), { date: '2026-12-08', hour: 0, minute: 30, weekday: 2 })
  assert.equal(new Date(vnInstant('2026-12-07', '07:00')).toISOString(), '2026-12-07T00:00:00.000Z')
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(vnParts(vn('2026-12-13', '10:00')).weekday, 7)
})

test('activeHomeworkSlot: mở 30 phút sau 07:00, 12:00, 20:00', () => {
  assert.deepEqual(activeHomeworkSlot(vn('2026-12-07', '07:00')), { date: '2026-12-07', hour: 7 })
  assert.deepEqual(activeHomeworkSlot(vn('2026-12-07', '12:29')), { date: '2026-12-07', hour: 12 })
  assert.deepEqual(activeHomeworkSlot(vn('2026-12-07', '20:15')), { date: '2026-12-07', hour: 20 })
  for (const t of ['06:59', '07:30', '11:45', '12:30', '19:59', '20:30', '23:00']) assert.equal(activeHomeworkSlot(vn('2026-12-07', t)), null, t)
})

test('missingStudents: bỏ tạm nghỉ, trùng, không phải học sinh; tôn trọng giao riêng', () => {
  const h = hw('h1', vn('2026-12-07', '23:59'))
  assert.deepEqual(missingStudents(h, { students, submissions: [], targets: [] }), { missing: ['Nguyễn Văn A', 'Trần Thị B'], total: 2 })
  assert.deepEqual(missingStudents(h, { students, submissions: [{ homework_id: 'h1', student_id: 's2' }], targets: [] }).missing, ['Nguyễn Văn A'])
  assert.deepEqual(missingStudents(h, { students, submissions: [], targets: [{ homework_id: 'h1', student_id: 's2' }] }), { missing: ['Trần Thị B'], total: 1 })
})

test('Ngày 7/12 lúc 07:00: nhắc bài hạn 7/12, 8/12, 9/12 — mỗi bài 1 tin; bỏ bài quá hạn, ngoài 3 ngày, đã làm hết', () => {
  const plan = planReminders(base({
    homeworks: [
      hw('h9', vn('2026-12-09', '23:59')), hw('h7', vn('2026-12-07', '21:00')), hw('h8', vn('2026-12-08', '10:00')),
      hw('past', vn('2026-12-07', '06:00')), hw('far', vn('2026-12-10', '00:00')), hw('done', vn('2026-12-08', '12:00')),
    ],
    submissions: [{ homework_id: 'done', student_id: 's1' }, { homework_id: 'done', student_id: 's2' }],
  }))
  assert.deepEqual(plan.map((p) => p.refKey), ['h7:2026-12-07:07', 'h8:2026-12-07:07', 'h9:2026-12-07:07'])
  assert.ok(plan.every((p) => p.kind === 'HW_DAILY' && p.chatId === 'g1'))
  const t = plan[0].text
  assert.match(t, /^@Tất cả 📢 Nhắc làm bài — Hóa 12/)
  assert.match(t, /📄 Bài tập: Bài h7/)
  assert.match(t, /Hạn nộp: 21:00 07\/12\/2026 \(hôm nay\)/)
  assert.match(t, /Các bạn chưa làm \(2\/2\):\n1\. Nguyễn Văn A\n2\. Trần Thị B/)
  assert.match(t, /Làm bài tại: https:\/\/app\.test\/#homework-attempt\?homeworkId=h7/)
  assert.doesNotMatch(t, /Tạm Nghỉ|Giáo viên/)
  assert.match(plan[1].text, /\(ngày mai\)/)
  assert.match(plan[2].text, /\(ngày kia\)/)
})

test('3 mốc/ngày: khoá riêng từng mốc; đã gửi mốc này thì không gửi lại; mốc sau vẫn gửi', () => {
  const homeworks = [hw('h1', vn('2026-12-08', '23:59'))]
  const sent = new Set([sentKey('HW_DAILY', 'h1:2026-12-07:07', 'g1')])
  assert.equal(planReminders(base({ homeworks, sentKeys: sent })).length, 0)
  const noon = planReminders(base({ homeworks, sentKeys: sent, now: vn('2026-12-07', '12:10') }))
  assert.deepEqual(noon.map((p) => p.refKey), ['h1:2026-12-07:12'])
  assert.deepEqual(planReminders(base({ homeworks, now: vn('2026-12-07', '20:00') })).map((p) => p.refKey), ['h1:2026-12-07:20'])
  assert.equal(planReminders(base({ homeworks, now: vn('2026-12-07', '15:00') })).length, 0)
})

test('Bài hạn 12:15 hôm nay: mốc 12:00 vẫn nhắc; mốc 20:00 thì không (đã quá hạn)', () => {
  const homeworks = [hw('h1', vn('2026-12-07', '12:15'))]
  assert.equal(planReminders(base({ homeworks, now: vn('2026-12-07', '12:00') })).length, 1)
  assert.equal(planReminders(base({ homeworks, now: vn('2026-12-07', '20:00') })).length, 0)
})

test('Tắt remind_homework / is_enabled → không nhắc bài; bài thi dùng link exam-room', () => {
  const homeworks = [hw('h1', vn('2026-12-08', '10:00'), { type: 'EXAM' })]
  assert.equal(planReminders(base({ homeworks, configs: [cfg({ remind_homework: false })] })).length, 0)
  assert.equal(planReminders(base({ homeworks, configs: [cfg({ is_enabled: false })] })).length, 0)
  const [p] = planReminders(base({ homeworks }))
  assert.match(p.text, /📝 Bài thi: Bài h1/)
  assert.match(p.text, /#exam-room\?homeworkId=h1/)
})

test('Lịch học: nhắc trước 1 tiếng và 30 phút, mỗi mốc 1 lần; đúng thứ; có ghi chú', () => {
  const slots = [
    { id: 'sl1', class_id: C1, weekday: 1, start_time: '18:30:00', end_time: '20:00:00', note: 'Phòng 2' },
    { id: 'sl3', class_id: C1, weekday: 3, start_time: '18:30:00', end_time: null, note: null },
  ]
  // 2026-12-07 là Thứ 2.
  const at = (time, sentKeys = new Set()) => planReminders(base({ now: vn('2026-12-07', time), slots, sentKeys }))
  assert.equal(at('17:29').length, 0)
  const p60 = at('17:30')
  assert.deepEqual(p60.map((p) => [p.kind, p.refKey]), [['SCHEDULE_60', 'sl1:2026-12-07']])
  assert.match(p60[0].text, /^@Tất cả 📚 Mọi người có lịch học vào lúc 18:30 — Thứ 2 07\/12\/2026/)
  assert.match(p60[0].text, /18:30–20:00 \(còn khoảng 1 tiếng\)/)
  assert.match(p60[0].text, /📝 Phòng 2/)
  assert.equal(at('17:45', new Set([sentKey('SCHEDULE_60', 'sl1:2026-12-07', 'g1')])).length, 0)
  const p30 = at('18:00', new Set([sentKey('SCHEDULE_60', 'sl1:2026-12-07', 'g1')]))
  assert.deepEqual(p30.map((p) => p.kind), ['SCHEDULE_30'])
  assert.match(p30[0].text, /còn khoảng 30 phút/)
  assert.equal(at('18:30').length, 0)
  assert.equal(planReminders(base({ now: vn('2026-12-07', '17:30'), slots, configs: [cfg({ remind_schedule: false })] })).length, 0)
})

test('Lịch học 00:30 Thứ 3: nhắc từ tối Thứ 2', () => {
  const slots = [{ id: 'sl2', class_id: C1, weekday: 2, start_time: '00:30', end_time: null, note: null }]
  const plan = planReminders(base({ now: vn('2026-12-07', '23:35'), slots }))
  assert.deepEqual(plan.map((p) => [p.kind, p.refKey]), [['SCHEDULE_60', 'sl2:2026-12-08']])
})

test('Danh sách dài: tối đa 50 tên + "… và N bạn khác"; tên thu về một dòng', () => {
  const many = Array.from({ length: 55 }, (_, i) => ({ class_id: C1, student_id: `x${i}`, name: `HS ${String(i).padStart(2, '0')}\nxuống dòng`, status: 'ACTIVE', role: 'STUDENT' }))
  const [p] = planReminders(base({ students: many, homeworks: [hw('h1', vn('2026-12-07', '23:59'))] }))
  assert.match(p.text, /chưa làm \(55\/55\)/)
  assert.match(p.text, /… và 5 bạn khác/)
  assert.doesNotMatch(p.text, /HS 00\nxuống/)
})

test('homeworkWindow: từ bây giờ tới hết ngày kia giờ VN', () => {
  const w = homeworkWindow(vn('2026-12-07', '07:00'))
  assert.equal(w.from, '2026-12-07T00:00:00.000Z')
  assert.equal(w.to, '2026-12-09T16:59:59.999Z')
})

test('splitZaloText chia ≤ giới hạn, ưu tiên xuống dòng', () => {
  splitCheck()
})

test('formatRemaining', async () => {
  const { formatRemaining } = await import('./zalo-reminders-logic-shim.mjs')
  assert.equal(formatRemaining(30), '30 phút')
  assert.equal(formatRemaining(60), '1 tiếng')
  assert.equal(formatRemaining(135), '2 tiếng 15 phút')
  assert.equal(formatRemaining(1440 + 180), '1 ngày 3 tiếng')
})

test('/nhacbai: mỗi bài hạn trong 3 ngày còn bạn chưa làm = 1 tin, không phụ thuộc giờ', async () => {
  const { buildManualHomeworkReminders } = await import('./zalo-reminders-logic-shim.mjs')
  const texts = buildManualHomeworkReminders({
    now: vn('2026-12-07', '16:20'), classId: C1, className: 'Hóa 12', students, targets: [], appBaseUrl: 'https://app.test',
    homeworks: [hw('h1', vn('2026-12-07', '21:00')), hw('h2', vn('2026-12-09', '08:00')), hw('old', vn('2026-12-07', '10:00')), hw('far', vn('2026-12-11', '08:00')), hw('other', vn('2026-12-08', '08:00'), { class_id: 'c2' })],
    submissions: [{ homework_id: 'h2', student_id: 's1' }],
  })
  assert.equal(texts.length, 2)
  assert.match(texts[0], /^@Tất cả .*\n.*Bài h1/)
  assert.match(texts[1], /Bài h2[\s\S]*chưa làm \(1\/2\):\n1\. Trần Thị B/)
})

test('/nhaclich: buổi sắp tới gần nhất (bỏ buổi đã bắt đầu hôm nay, xét tuần sau)', async () => {
  const { nextScheduleOccurrence, buildScheduleText } = await import('./zalo-reminders-logic-shim.mjs')
  const slots = [
    { id: 'a', class_id: C1, weekday: 1, start_time: '08:00', end_time: null, note: null }, // T2 sáng: đã qua → T2 tuần sau
    { id: 'b', class_id: C1, weekday: 3, start_time: '18:30', end_time: '20:00', note: null }, // T4
    { id: 'x', class_id: 'c2', weekday: 1, start_time: '17:00', end_time: null, note: null },
  ]
  const next = nextScheduleOccurrence(slots, C1, vn('2026-12-07', '16:20'))
  assert.deepEqual([next.slot.id, next.date, Math.round(next.minutesUntil)], ['b', '2026-12-09', 2 * 1440 + 130])
  assert.match(buildScheduleText('Hóa 12', next.slot, next.date, next.minutesUntil), /lúc 18:30 — Thứ 4 09\/12\/2026[\s\S]*còn khoảng 2 ngày 2 tiếng/)
  assert.deepEqual(nextScheduleOccurrence([slots[0]], C1, vn('2026-12-07', '16:20')).date, '2026-12-14')
  assert.equal(nextScheduleOccurrence([], C1, vn('2026-12-07', '16:20')), null)
})
