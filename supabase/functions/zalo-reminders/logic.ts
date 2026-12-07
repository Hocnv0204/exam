// Logic thuần của job nhắc Zalo (spec 008, rule người dùng chốt 2026-12-07) — test bằng Node, không gọi DB/mạng.
// Mọi mốc theo giờ Việt Nam (UTC+7, không có giờ mùa hè).
//  - Bài tập: 07:00, 12:00, 20:00 mỗi ngày — các bài có hạn hôm nay / ngày mai / ngày kia, chưa qua hạn, MỖI BÀI 1 TIN.
//  - Lịch học: trước giờ học 1 tiếng và 30 phút.

export type ReminderKind = 'HW_DAILY' | 'SCHEDULE_60' | 'SCHEDULE_30'

export type ZaloConfig = {
  class_id: string
  chat_id: string
  class_name: string
  is_enabled: boolean
  remind_homework: boolean
  remind_schedule: boolean
}
export type Homework = { id: string; class_id: string; title: string; type?: string | null; deadline: string }
export type ClassStudent = { class_id: string; student_id: string; name: string; status?: string | null; role?: string | null }
export type Submission = { homework_id: string; student_id: string }
export type Target = { homework_id: string; student_id: string }
export type ScheduleSlot = { id: string; class_id: string; weekday: number; start_time: string; end_time?: string | null; note?: string | null }

export type PlannedReminder = {
  kind: ReminderKind
  refKey: string
  chatId: string
  classId: string
  text: string
}

export type PlanInput = {
  now: Date
  configs: ZaloConfig[]
  homeworks: Homework[]
  students: ClassStudent[]
  submissions: Submission[]
  targets: Target[]
  slots: ScheduleSlot[]
  /** Khoá đã gửi: `${kind}|${refKey}|${chatId}` */
  sentKeys: Set<string>
  appBaseUrl?: string
}

const VN_OFFSET_MS = 7 * 3600_000
const MIN = 60_000
/** Job chạy mỗi 15 phút: cửa sổ 30 phút đủ cho 1 lần chạy lỡ. */
const TICK_WINDOW_MS = 30 * MIN
/** Giờ nhắc bài tập trong ngày (giờ VN). */
export const HOMEWORK_HOURS = [7, 12, 20]
/** Số ngày tính từ hôm nay: hôm nay, ngày mai, ngày kia. */
export const HOMEWORK_DAYS_AHEAD = 3
const MAX_NAMES = 50
const MENTION_ALL = '@Tất cả'
const WEEKDAY_LABEL = ['', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật']

export const sentKey = (kind: ReminderKind, refKey: string, chatId: string) => `${kind}|${refKey}|${chatId}`

/** Ngày/giờ Việt Nam của một thời điểm. weekday ISO: 1 = Thứ 2 … 7 = Chủ nhật. */
export function vnParts(date: Date) {
  const d = new Date(date.getTime() + VN_OFFSET_MS)
  const y = d.getUTCFullYear()
  const m = d.getUTCMonth() + 1
  const day = d.getUTCDate()
  const js = d.getUTCDay()
  return {
    date: `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    weekday: js === 0 ? 7 : js,
  }
}

/** Thời điểm UTC (ms) của `HH:MM` ngày `YYYY-MM-DD` giờ Việt Nam. */
export function vnInstant(dateStr: string, time = '00:00'): number {
  const [y, m, d] = dateStr.split('-').map(Number)
  const [hh, mm] = time.split(':').map(Number)
  return Date.UTC(y, m - 1, d, hh || 0, mm || 0) - VN_OFFSET_MS
}

export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

function hhmm(value: string | null | undefined): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value || ''))
  return match ? `${match[1].padStart(2, '0')}:${match[2]}` : ''
}

function formatDeadline(iso: string, today: string): string {
  const p = vnParts(new Date(iso))
  const [y, m, d] = p.date.split('-')
  const time = `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`
  const rel = p.date === today ? ' (hôm nay)' : p.date === addDays(today, 1) ? ' (ngày mai)' : p.date === addDays(today, 2) ? ' (ngày kia)' : ''
  return `${time} ${d}/${m}/${y}${rel}`
}

function oneLine(value: unknown, max = 200): string {
  return Array.from(String(value ?? '').replace(/\s+/g, ' ').trim()).slice(0, max).join('')
}

export function homeworkUrl(base: string, hw: Pick<Homework, 'id' | 'type'>): string {
  const route = hw.type === 'EXAM' ? 'exam-room' : 'homework-attempt'
  return `${base.replace(/\/+$/, '')}/#${route}?homeworkId=${encodeURIComponent(hw.id)}`
}

/** Học sinh phải làm bài nhưng chưa nộp (tôn trọng giao riêng, bỏ học sinh tạm nghỉ / không phải học sinh / trùng). */
export function missingStudents(hw: Homework, input: Pick<PlanInput, 'students' | 'submissions' | 'targets'>): { missing: string[]; total: number } {
  const seen = new Set<string>()
  let roster = input.students.filter((s) => {
    if (s.class_id !== hw.class_id) return false
    if ((s.role || 'STUDENT') !== 'STUDENT') return false
    if ((s.status || 'ACTIVE') === 'PAUSED') return false
    if (seen.has(s.student_id)) return false
    seen.add(s.student_id)
    return true
  })
  const targeted = new Set(input.targets.filter((t) => t.homework_id === hw.id).map((t) => t.student_id))
  if (targeted.size > 0) roster = roster.filter((s) => targeted.has(s.student_id))
  const done = new Set(input.submissions.filter((s) => s.homework_id === hw.id).map((s) => s.student_id))
  const missing = roster.filter((s) => !done.has(s.student_id)).map((s) => oneLine(s.name, 80) || 'Học sinh')
  missing.sort((a, b) => a.localeCompare(b, 'vi'))
  return { missing, total: roster.length }
}

export function buildHomeworkText(className: string, hw: Homework, missing: string[], total: number, base: string, today: string): string {
  const names = missing.slice(0, MAX_NAMES).map((n, i) => `${i + 1}. ${n}`)
  if (missing.length > MAX_NAMES) names.push(`… và ${missing.length - MAX_NAMES} bạn khác`)
  return [
    `${MENTION_ALL} 📢 Nhắc làm bài — ${oneLine(className, 120)}`,
    `${hw.type === 'EXAM' ? '📝 Bài thi' : '📄 Bài tập'}: ${oneLine(hw.title)}`,
    `⏰ Hạn nộp: ${formatDeadline(hw.deadline, today)}`,
    `👥 Các bạn chưa làm (${missing.length}/${total}):`,
    ...names,
    `👉 Làm bài tại: ${homeworkUrl(base, hw)}`,
    'Các bạn hoàn thành trước hạn nhé!',
  ].join('\n')
}

export function buildScheduleText(className: string, slot: ScheduleSlot, dateStr: string, minutesBefore: number): string {
  const [y, m, d] = dateStr.split('-')
  const start = hhmm(slot.start_time)
  const end = hhmm(slot.end_time)
  const lines = [
    `${MENTION_ALL} 📚 Mọi người có lịch học vào lúc ${start} — ${WEEKDAY_LABEL[slot.weekday] || ''} ${d}/${m}/${y}`,
    `🏫 Lớp: ${oneLine(className, 120)}`,
    `⏰ ${start}${end ? `–${end}` : ''} (còn khoảng ${formatRemaining(minutesBefore)})`,
  ]
  const note = oneLine(slot.note)
  if (note) lines.push(`📝 ${note}`)
  lines.push('Các bạn chuẩn bị và vào lớp đúng giờ nhé!')
  return lines.join('\n')
}

/** "45 phút", "1 tiếng", "2 tiếng 15 phút", "1 ngày 3 tiếng". */
export function formatRemaining(minutes: number): string {
  const m = Math.max(0, Math.round(minutes))
  if (m < 60) return `${m} phút`
  const days = Math.floor(m / 1440)
  const hours = Math.floor((m % 1440) / 60)
  const mins = m % 60
  if (days > 0) return `${days} ngày${hours ? ` ${hours} tiếng` : ''}`
  return `${hours} tiếng${mins ? ` ${mins} phút` : ''}`
}

/** Lệnh /nhacbai: tin nhắc từng bài (giống tin tự động) cho 1 lớp, không ghi nhật ký chống trùng. */
export function buildManualHomeworkReminders(input: {
  now: Date
  classId: string
  className: string
  homeworks: Homework[]
  students: ClassStudent[]
  submissions: Submission[]
  targets: Target[]
  appBaseUrl?: string
}): string[] {
  const now = input.now.getTime()
  const today = vnParts(input.now).date
  const rangeEnd = vnInstant(addDays(today, HOMEWORK_DAYS_AHEAD))
  const base = input.appBaseUrl || 'https://exam-oex4.vercel.app'
  return input.homeworks
    .filter((h) => h.class_id === input.classId && h.deadline && Number.isFinite(Date.parse(h.deadline)))
    .filter((h) => Date.parse(h.deadline) > now && Date.parse(h.deadline) < rangeEnd)
    .sort((a, b) => Date.parse(a.deadline) - Date.parse(b.deadline) || a.id.localeCompare(b.id))
    .map((hw) => ({ hw, ...missingStudents(hw, input) }))
    .filter((x) => x.missing.length > 0)
    .map(({ hw, missing, total }) => buildHomeworkText(input.className, hw, missing, total, base, today))
}

/** Lệnh /nhaclich: buổi học sắp tới gần nhất (trong 7 ngày, chưa bắt đầu) của 1 lớp. */
export function nextScheduleOccurrence(slots: ScheduleSlot[], classId: string, now: Date): { slot: ScheduleSlot; date: string; minutesUntil: number } | null {
  const today = vnParts(now).date
  let best: { slot: ScheduleSlot; date: string; minutesUntil: number } | null = null
  for (const slot of slots) {
    if (slot.class_id !== classId || !hhmm(slot.start_time)) continue
    for (let i = 0; i <= 7; i++) {
      const day = addDays(today, i)
      if (vnParts(new Date(vnInstant(day, '12:00'))).weekday !== slot.weekday) continue
      const start = vnInstant(day, hhmm(slot.start_time))
      if (start <= now.getTime()) continue
      const minutesUntil = (start - now.getTime()) / MIN
      if (!best || minutesUntil < best.minutesUntil) best = { slot, date: day, minutesUntil }
      break
    }
  }
  return best
}

/** Mốc nhắc bài tập đang mở (trong 30 phút sau 07:00/12:00/20:00), hoặc null. */
export function activeHomeworkSlot(now: Date): { date: string; hour: number } | null {
  const vn = vnParts(now)
  for (const hour of HOMEWORK_HOURS) {
    const mark = vnInstant(vn.date, `${hour}:00`)
    if (now.getTime() >= mark && now.getTime() < mark + TICK_WINDOW_MS) return { date: vn.date, hour }
  }
  return null
}

/** Chọn các tin cần gửi ở lần chạy này. Không có tác dụng phụ. */
export function planReminders(input: PlanInput): PlannedReminder[] {
  const now = input.now.getTime()
  const base = input.appBaseUrl || 'https://exam-oex4.vercel.app'
  const today = vnParts(input.now).date
  const tomorrow = addDays(today, 1)
  const hwSlot = activeHomeworkSlot(input.now)
  const rangeEnd = vnInstant(addDays(today, HOMEWORK_DAYS_AHEAD)) // hết ngày kia
  const out: PlannedReminder[] = []
  const isSent = (kind: ReminderKind, refKey: string, chatId: string) => input.sentKeys.has(sentKey(kind, refKey, chatId))

  for (const cfg of input.configs) {
    if (!cfg.is_enabled || !cfg.chat_id) continue

    if (cfg.remind_homework && hwSlot) {
      const list = input.homeworks
        .filter((h) => h.class_id === cfg.class_id && h.deadline && Number.isFinite(Date.parse(h.deadline)))
        .filter((h) => Date.parse(h.deadline) > now && Date.parse(h.deadline) < rangeEnd)
        .sort((a, b) => Date.parse(a.deadline) - Date.parse(b.deadline) || a.id.localeCompare(b.id))
      for (const hw of list) {
        const refKey = `${hw.id}:${hwSlot.date}:${String(hwSlot.hour).padStart(2, '0')}`
        if (isSent('HW_DAILY', refKey, cfg.chat_id)) continue
        const { missing, total } = missingStudents(hw, input)
        if (!missing.length) continue
        out.push({ kind: 'HW_DAILY', refKey, chatId: cfg.chat_id, classId: cfg.class_id, text: buildHomeworkText(cfg.class_name, hw, missing, total, base, today) })
      }
    }

    if (cfg.remind_schedule) {
      for (const slot of input.slots) {
        if (slot.class_id !== cfg.class_id || !hhmm(slot.start_time)) continue
        // Xét cả buổi ngày mai (buổi bắt đầu trước 01:00 được nhắc từ tối hôm trước).
        for (const day of [today, tomorrow]) {
          if (vnParts(new Date(vnInstant(day, '12:00'))).weekday !== slot.weekday) continue
          const start = vnInstant(day, hhmm(slot.start_time))
          const refKey = `${slot.id}:${day}`
          let kind: ReminderKind | null = null
          let before = 0
          if (now >= start - 60 * MIN && now < start - 30 * MIN) { kind = 'SCHEDULE_60'; before = 60 }
          else if (now >= start - 30 * MIN && now < start) { kind = 'SCHEDULE_30'; before = 30 }
          if (!kind || isSent(kind, refKey, cfg.chat_id)) continue
          out.push({ kind, refKey, chatId: cfg.chat_id, classId: cfg.class_id, text: buildScheduleText(cfg.class_name, slot, day, before) })
        }
      }
    }
  }
  return out
}

/** Khoảng deadline cần tải: từ bây giờ tới hết ngày kia (giờ VN). */
export function homeworkWindow(now: Date): { from: string; to: string } {
  const today = vnParts(now).date
  return { from: now.toISOString(), to: new Date(vnInstant(addDays(today, HOMEWORK_DAYS_AHEAD)) - 1).toISOString() }
}
