// Logic thuần cho Edge Function zalo-bot (tách khỏi Deno/HTTP để test trực tiếp bằng Node).

export type ZaloCommandName = 'start' | 'link' | 'kiemtra' | 'chuabai' | 'huy' | 'help' | 'nhacbai' | 'nhaclich'

export interface ParsedZaloCommand {
  name: ZaloCommandName
  args: string
  code: string | null
}

export interface ZaloTextUpdate {
  eventName: string | null
  chatId: string
  chatType: string | null
  chatTitle: string | null
  fromId: string | null
  fromName: string | null
  text: string
  messageId: string | null
}

export interface ReportHomework {
  id: string
  title: string
  deadline: string | null
  type?: string | null
  max_score?: number | null
  is_published?: boolean | null
  homework_targets?: Array<{ student_id: string }> | null
  targetStudentIds?: string[] | null
  assignedStudentIds?: string[] | null
}

export interface ReportStudent {
  id?: string
  student_id?: string
  name?: string | null
  full_name?: string | null
  username?: string | null
  status?: string | null
  role?: string | null
  profiles?: {
    id?: string
    full_name?: string | null
    username?: string | null
    role?: string | null
  } | null
}

export interface ReportSubmission {
  homework_id: string
  student_id: string | null
  is_late?: boolean | null
  submitted_at?: string | null
  total_score?: number | null
  status?: string | null
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000
const VN_TIME_ZONE = 'Asia/Ho_Chi_Minh'
// Lệnh phải đứng đầu tin; trong nhóm cho phép một @nhắc-tên-bot đứng trước (vd "@Bot Exam Edu /link ABC123").
// Không nhận lệnh giữa câu ("nhắn /huy đi") để tránh huỷ liên kết ngoài ý muốn.
const COMMAND_RE = /^\s*(?:@[^/\n]{1,60}?\s+)?\/(start|link|kiemtra|chuabai|huy|help|nhacbai|nhaclich)(?=\s|$)(?:\s+([\s\S]*))?$/i

/**
 * Tìm lệnh hợp lệ ở bất kỳ vị trí nào trong tin nhắn (hỗ trợ @TênBot ở đầu tin trong nhóm).
 * Trả về null nếu không có lệnh hợp lệ để bot giữ im lặng.
 */
export function parseZaloCommand(text: unknown): ParsedZaloCommand | null {
  if (typeof text !== 'string') return null
  const match = COMMAND_RE.exec(text)
  if (!match) return null

  const name = match[1].toLowerCase() as ZaloCommandName
  const rawArgs = (match[2] || '').trim()

  if (name === 'link') {
    const codeMatch = /^([A-Za-z0-9]{6})(?=\s|$)/.exec(rawArgs)
    const code = codeMatch ? codeMatch[1].toUpperCase() : null
    return {
      name,
      args: code ?? rawArgs,
      code,
    }
  }

  return {
    name,
    args: rawArgs,
    code: null,
  }
}

/**
 * Chuẩn hoá payload webhook Zalo (hỗ trợ cả dạng bọc {ok, result} và dạng phẳng).
 * Chỉ nhận event_name = 'message.text.received' hoặc khi thiếu event_name nhưng có message.text.
 */
export function extractZaloTextEvent(payload: unknown): ZaloTextUpdate | null {
  if (!payload || typeof payload !== 'object') return null
  const root = payload as Record<string, any>
  const body = root.result && typeof root.result === 'object' ? (root.result as Record<string, any>) : root

  const eventName =
    typeof body.event_name === 'string' && body.event_name.trim() ? body.event_name.trim() : null
  if (eventName !== null && eventName !== 'message.text.received') {
    return null
  }

  const message = body.message
  if (!message || typeof message !== 'object') return null
  if (typeof message.text !== 'string') return null

  const chat = message.chat
  if (!chat || typeof chat !== 'object') return null
  if (chat.id === undefined || chat.id === null) return null
  const chatId = String(chat.id).trim()
  if (!chatId) return null

  const rawTitle =
    typeof chat.title === 'string' && chat.title.trim()
      ? chat.title.trim()
      : typeof chat.display_name === 'string' && chat.display_name.trim()
        ? chat.display_name.trim()
        : ''
  const chatTitle = rawTitle ? rawTitle.slice(0, 200) : null
  const chatType = typeof chat.chat_type === 'string' && chat.chat_type.trim() ? chat.chat_type.trim() : null

  const from = message.from && typeof message.from === 'object' ? message.from : null
  const fromId =
    from?.id !== undefined && from?.id !== null && String(from.id).trim() ? String(from.id).trim() : null
  const fromName =
    typeof from?.display_name === 'string' && from.display_name.trim() ? from.display_name.trim() : null

  const messageId =
    message.message_id !== undefined && message.message_id !== null && String(message.message_id).trim()
      ? String(message.message_id).trim()
      : null

  return {
    eventName,
    chatId,
    chatType,
    chatTitle,
    fromId,
    fromName,
    text: message.text,
    messageId,
  }
}

/** Định dạng thời gian theo múi giờ Asia/Ho_Chi_Minh: DD/MM/YYYY HH:mm. */
export function formatVnDateTime(dateInput: string | number | Date): string {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput)
  if (!Number.isFinite(d.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: VN_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    hourCycle: 'h23',
  }).formatToParts(d)
  const map: Record<string, string> = {}
  for (const p of parts) map[p.type] = p.value
  const hour = map.hour === '24' ? '00' : (map.hour || '00')
  return `${map.day || '01'}/${map.month || '01'}/${map.year || '1970'} ${hour}:${map.minute || '00'}`
}

function getHomeworkTargetIds(hw: ReportHomework): string[] {
  if (Array.isArray(hw.homework_targets) && hw.homework_targets.length > 0) {
    return hw.homework_targets.map((t) => t?.student_id).filter((id): id is string => Boolean(id))
  }
  if (Array.isArray(hw.targetStudentIds) && hw.targetStudentIds.length > 0) {
    return hw.targetStudentIds.filter((id): id is string => Boolean(id))
  }
  if (Array.isArray(hw.assignedStudentIds) && hw.assignedStudentIds.length > 0) {
    return hw.assignedStudentIds.filter((id): id is string => Boolean(id))
  }
  return []
}

function formatScore(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '?'
  return String(Math.round(Number(v) * 100) / 100)
}

/**
 * Soạn báo cáo nộp bài chữ thường (không HTML) giống Telegram /chuabai:
 * - Chỉ tính bài đã công bố có hạn trong 7 ngày trước/sau `now`.
 * - Tôn trọng homework_targets (bài có target chỉ tính học sinh được giao).
 * - Bỏ học sinh status === 'PAUSED' và profile role !== 'STUDENT'.
 */
export function buildMissedReportText(
  className: string,
  homeworks: ReportHomework[],
  students: ReportStudent[],
  submissions: ReportSubmission[],
  now: Date | string | number = new Date(),
): string {
  const safeClassName = String(className || '').trim() || 'Lớp học'
  const nowDate = now instanceof Date ? now : new Date(now)
  const nowMs = Number.isFinite(nowDate.getTime()) ? nowDate.getTime() : Date.now()
  const minDeadlineMs = nowMs - SEVEN_DAYS_MS
  const maxDeadlineMs = nowMs + SEVEN_DAYS_MS

  const activeStudents: Array<{ id: string; name: string }> = []
  const seenStudentIds = new Set<string>()
  for (const row of students || []) {
    if (!row || typeof row !== 'object') continue
    if ('profiles' in row && row.profiles === null) continue
    const prof = row.profiles ?? null
    const role = prof ? prof.role : row.role
    if (role !== undefined && role !== 'STUDENT') continue
    if ((row.status || 'ACTIVE') === 'PAUSED') continue

    const id = String(prof?.id || row.id || row.student_id || '').trim()
    if (!id || seenStudentIds.has(id)) continue
    seenStudentIds.add(id)

    const name =
      String(row.name || prof?.full_name || prof?.username || row.full_name || row.username || id).trim() || id
    activeStudents.push({ id, name })
  }

  const filteredHws = (homeworks || [])
    .filter((hw) => {
      if (!hw || typeof hw !== 'object') return false
      if (hw.is_published === false) return false
      if (!hw.deadline) return false
      const dlMs = new Date(hw.deadline).getTime()
      if (!Number.isFinite(dlMs)) return false
      return dlMs >= minDeadlineMs && dlMs <= maxDeadlineMs
    })
    .sort((a, b) => new Date(a.deadline!).getTime() - new Date(b.deadline!).getTime())

  if (filteredHws.length === 0) {
    return (
      `📊 BÁO CÁO NỘP BÀI — ${safeClassName}\n` +
      `✅ Không có bài tập nào có hạn trong 7 ngày gần đây.`
    )
  }

  const subByHw = new Map<string, ReportSubmission[]>()
  for (const s of submissions || []) {
    if (!s || !s.homework_id || !s.student_id) continue
    if (s.status !== undefined && s.status !== null && s.status !== 'SUBMITTED') continue
    if (!subByHw.has(s.homework_id)) subByHw.set(s.homework_id, [])
    subByHw.get(s.homework_id)!.push(s)
  }

  const timeStr = formatVnDateTime(nowMs)
  const lines: string[] = [
    `📊 BÁO CÁO NỘP BÀI — ${safeClassName}`,
    `⏰ Tính đến: ${timeStr}`,
    `📌 Bài có hạn trong 7 ngày qua/tới: ${filteredHws.length} | Sĩ số: ${activeStudents.length}`,
  ]

  let fullyDone = 0

  filteredHws.forEach((hw, idx) => {
    const targetIds = getHomeworkTargetIds(hw)
    const targetSet = targetIds.length > 0 ? new Set(targetIds) : null
    const eligible = targetSet ? activeStudents.filter((st) => targetSet.has(st.id)) : activeStudents
    const eligibleIds = new Set(eligible.map((st) => st.id))

    const rawSubs = subByHw.get(hw.id) || []
    const eligibleSubs = rawSubs.filter((s) => s.student_id && eligibleIds.has(s.student_id))
    const submittedIds = new Set(eligibleSubs.map((s) => s.student_id!))
    const dlMs = new Date(hw.deadline!).getTime()

    const lateIds = new Set(
      eligibleSubs
        .filter((s) => Boolean(s.is_late) || (s.submitted_at ? new Date(s.submitted_at).getTime() > dlMs : false))
        .map((s) => s.student_id!),
    )

    const missing = eligible.filter((st) => !submittedIds.has(st.id))
    const onTime = eligible.filter((st) => submittedIds.has(st.id) && !lateIds.has(st.id))
    const lateStudents = eligible.filter((st) => lateIds.has(st.id))

    const maxScore = hw.max_score ?? 10
    const scoreOf = (studentId: string) => {
      const sub = eligibleSubs.find((x) => x.student_id === studentId)
      return formatScore(sub?.total_score)
    }

    const typeIcon = hw.type === 'EXAM' ? '📝' : '📄'
    const block: string[] = [
      '',
      `${typeIcon} ${idx + 1}. ${hw.title}`,
      `   ⏳ Hạn: ${formatVnDateTime(hw.deadline!)}`,
    ]

    if (eligible.length === 0) {
      block.push('   ℹ️ Không có học sinh đang học được giao bài này.')
    } else if (missing.length === 0 && lateStudents.length === 0) {
      fullyDone++
      const scored = eligible.map((st) => `${st.name} (${scoreOf(st.id)}/${maxScore})`)
      block.push(`   ✅ 100% nộp đúng hạn (${eligible.length}/${eligible.length})`)
      block.push(`   🏆 Điểm: ${scored.join(', ')}`)
    } else {
      const doneCount = eligible.length - missing.length
      block.push(`   📥 Đã nộp: ${doneCount}/${eligible.length}`)
      if (onTime.length > 0) {
        const onTimeText = onTime.map((st) => `${st.name} (${scoreOf(st.id)}/${maxScore})`).join(', ')
        block.push(`   ✅ Đúng hạn (${onTime.length}): ${onTimeText}`)
      }
      if (missing.length > 0) {
        block.push(`   ❌ Chưa nộp (${missing.length}): ${missing.map((s) => s.name).join(', ')}`)
      }
      if (lateStudents.length > 0) {
        const lateText = lateStudents.map((st) => `${st.name} (${scoreOf(st.id)}/${maxScore})`).join(', ')
        block.push(`   ⚠️ Nộp muộn (${lateStudents.length}): ${lateText}`)
      }
    }

    lines.push(...block)
  })

  lines.push('', `✅ Hoàn thành 100%: ${fullyDone}/${filteredHws.length} bài`)
  return lines.join('\n')
}

export function buildHelpText(): string {
  return [
    '🤖 HƯỚNG DẪN BOT ZALO EXAM EDU',
    '',
    '🔗 Cách liên kết nhóm với lớp học:',
    '1. Admin vào Cài đặt lớp → Bot Zalo → Tạo mã (hiệu lực 15 phút).',
    '2. Gõ lệnh trong nhóm: /link MÃ (ví dụ: /link ABC123).',
    '',
    '📌 Các lệnh hỗ trợ:',
    '• /chuabai — Thống kê bài tập hạn 7 ngày qua/tới (chưa nộp, nộp muộn)',
    '• /kiemtra — Kiểm tra nhóm đang liên kết với lớp nào',
    '• /help — Xem lại hướng dẫn',
    '',
    '👤 Chỉ người đã gõ /link (người quản lý bot trong nhóm):',
    '• /nhacbai — Nhắc ngay các bài có hạn hôm nay, ngày mai, ngày kia (mỗi bài 1 tin)',
    '• /nhaclich — Nhắc ngay buổi học sắp tới gần nhất',
    '• /huy — Huỷ liên kết Bot Zalo khỏi nhóm này',
  ].join('\n')
}

export function buildUnlinkedGuideText(prefix = '⚠️ Nhóm này chưa liên kết với lớp học nào.'): string {
  return (
    `${prefix}\n` +
    'Hướng dẫn: Admin vào Cài đặt lớp → Bot Zalo → Tạo mã, rồi gõ /link MÃ trong nhóm.'
  )
}

export function formatLinkResultMessage(status: string | null | undefined, className?: string | null): string {
  switch (status) {
    case 'OK':
      return (
        `✅ Đã liên kết nhóm với lớp ${className || 'lớp học'}.\n` +
        'Gõ /chuabai để xem báo cáo nộp bài hoặc /help để xem hướng dẫn.'
      )
    case 'EXPIRED':
      return '⏰ Mã liên kết đã hết hạn (hiệu lực 15 phút). Vui lòng tạo mã mới trong Cài đặt lớp → Bot Zalo.'
    case 'USED':
      return '⚠️ Mã liên kết này đã được sử dụng. Vui lòng tạo mã mới trong Cài đặt lớp → Bot Zalo nếu cần liên kết lại.'
    case 'INVALID':
    default:
      return '❌ Mã liên kết không hợp lệ hoặc không tồn tại. Admin vào Cài đặt lớp → Bot Zalo → Tạo mã, rồi gõ /link MÃ.'
  }
}

/** Người gửi có phải người quản lý bot (đã gõ /link) của cấu hình này không. */
export function isGroupAdmin(cfg: { admin_zalo_user_id?: string | null }, fromId: string | null): boolean {
  return Boolean(fromId && cfg.admin_zalo_user_id && cfg.admin_zalo_user_id === fromId)
}

export function buildNotAdminText(hasAdmin: boolean): string {
  return hasAdmin
    ? '⛔ Chỉ người đã liên kết bot (gõ /link) mới dùng được lệnh này.'
    : '⚠️ Nhóm chưa có người quản lý bot. Admin vào Cài đặt lớp → Bot Zalo → Tạo mã mới, rồi gõ /link MÃ trong nhóm để trở thành người quản lý.'
}
