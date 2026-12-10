/**
 * Hàm thuần tính chỉ số & lọc dữ liệu cho trang chi tiết học sinh (Admin Pro).
 * Không truy cập DOM hay API để test trực tiếp bằng Node.
 */

export const TRANSACTION_TYPE_LABELS = Object.freeze({
  topup: 'Nạp học phí',
  auto_deduct: 'Trừ học phí buổi học',
  refund: 'Hoàn tiền',
  manual_collect: 'Thu học phí',
  waive: 'Miễn học phí',
  lock_settlement: 'Chốt số dư khi khoá'
})

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

const vnDatePartsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
})

/**
 * Chuyển ngày hoặc ISO timestamp sang khóa ngày YYYY-MM-DD theo múi giờ Việt Nam.
 * @param {string|Date|number|null|undefined} input
 * @returns {string}
 */
export function toVNDateKey(input) {
  if (input === null || input === undefined || input === '') return ''
  if (typeof input === 'string') {
    const trimmed = input.trim()
    if (DATE_RE.test(trimmed)) return trimmed
  }
  const d = input instanceof Date ? input : new Date(input)
  if (Number.isNaN(d.getTime())) return ''
  const parts = vnDatePartsFormatter.formatToParts(d)
  let year = ''
  let month = ''
  let day = ''
  for (const p of parts) {
    if (p.type === 'year') year = p.value
    else if (p.type === 'month') month = p.value
    else if (p.type === 'day') day = p.value
  }
  return year && month && day ? `${year}-${month}-${day}` : ''
}

function isValidCalendarDate(raw) {
  if (typeof raw !== 'string' || !DATE_RE.test(raw)) return false
  const [y, m, d] = raw.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

/**
 * Tạo khoảng ngày theo preset: 'month' (tháng này), 'd30' (30 ngày qua), 'custom' (tuỳ chọn).
 * @param {'month'|'d30'|'custom'} id
 * @param {Date|string} [today]
 * @returns {{ id: string, label: string, from: string, to: string }}
 */
export function presetRange(id, today = new Date()) {
  const to = toVNDateKey(today) || toVNDateKey(new Date())
  const [y, m, d] = to.split('-').map(Number)
  const pad = (n) => String(n).padStart(2, '0')

  if (id === 'd30') {
    const startUtc = new Date(Date.UTC(y, m - 1, d) - 30 * 86400000)
    const from = `${startUtc.getUTCFullYear()}-${pad(startUtc.getUTCMonth() + 1)}-${pad(startUtc.getUTCDate())}`
    return { id: 'd30', label: '30 ngày qua', from, to }
  }

  const monthStart = `${y}-${pad(m)}-01`
  if (id === 'custom') {
    return { id: 'custom', label: 'Tuỳ chọn', from: monthStart, to }
  }
  return { id: 'month', label: 'Tháng này', from: monthStart, to }
}

/**
 * Kiểm tra hợp lệ khoảng ngày YYYY-MM-DD (từ <= đến).
 * @param {string} from
 * @param {string} to
 * @returns {{ valid: true, from: string, to: string } | { valid: false, error: string }}
 */
export function validateRange(from, to) {
  const f = typeof from === 'string' ? from.trim() : ''
  const t = typeof to === 'string' ? to.trim() : ''
  if (!f || !t) {
    return { valid: false, error: 'Vui lòng chọn đủ Từ ngày và Đến ngày.' }
  }
  if (!isValidCalendarDate(f) || !isValidCalendarDate(t)) {
    return { valid: false, error: 'Ngày không hợp lệ. Định dạng yêu cầu là YYYY-MM-DD.' }
  }
  if (f > t) {
    return { valid: false, error: 'Từ ngày không được sau Đến ngày. Vui lòng kiểm tra lại.' }
  }
  return { valid: true, from: f, to: t }
}

/**
 * Định dạng ngày sang dd/MM hoặc dd/MM/yyyy (hoặc kèm thứ T2..CN).
 * @param {string|Date|null|undefined} input
 * @param {{ withYear?: boolean, withWeekday?: boolean }} [opts]
 * @returns {string}
 */
export function formatVNDate(input, opts = {}) {
  const key = toVNDateKey(input)
  if (!key) return '—'
  const [y, m, d] = key.split('-').map(Number)
  const dd = String(d).padStart(2, '0')
  const mm = String(m).padStart(2, '0')
  const base = opts.withYear ? `${dd}/${mm}/${y}` : `${dd}/${mm}`
  if (!opts.withWeekday) return base
  const wdIdx = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  const weekdays = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
  return `${weekdays[wdIdx]}, ${base}`
}

/**
 * Nhãn khoảng ngày hiển thị dưới tiêu đề Kết quả học tập.
 * @param {'month'|'d30'|'custom'} presetId
 * @param {string} from
 * @param {string} to
 * @returns {string}
 */
export function formatRangeSubtitle(presetId, from, to) {
  const fromShort = formatVNDate(from)
  const toShort = formatVNDate(to)
  const toFull = formatVNDate(to, { withYear: true })
  if (presetId === 'month') return `Tháng này (${fromShort} – ${toShort})`
  if (presetId === 'd30') return `30 ngày qua (${fromShort} – ${toShort})`
  return `Từ ${fromShort} đến ${toFull}`
}

/**
 * Định dạng điểm số 1 chữ số thập phân dùng dấu phẩy, thiếu -> '—'.
 * @param {number|string|null|undefined} n
 * @returns {string}
 */
export function formatScoreComma(n) {
  if (n === null || n === undefined || n === '') return '—'
  const num = Number(n)
  if (!Number.isFinite(num)) return '—'
  return num.toFixed(1).replace('.', ',')
}

/**
 * Tổng hợp học phí đã đóng: topup + manual_collect - refund (bỏ auto_deduct, waive).
 * truncated = true khi số giao dịch nhận về >= 200.
 * @param {Array<object>} transactions
 * @returns {{ total: number, lastTopupAt: string|null, truncated: boolean }}
 */
export function summarizeTuitionPaid(transactions) {
  const list = Array.isArray(transactions) ? transactions : []
  const truncated = list.length >= 200
  let total = 0
  let lastTopupAt = null
  let lastTopupMs = -Infinity

  for (const tx of list) {
    if (!tx || typeof tx !== 'object') continue
    const type = tx.type
    const rawAmount = Number(tx.amount || 0)
    const amt = Number.isFinite(rawAmount) ? Math.abs(rawAmount) : 0

    if (type === 'topup') {
      total += amt
      const createdAt = tx.createdAt || tx.created_at || null
      if (createdAt) {
        const ms = new Date(createdAt).getTime()
        if (Number.isFinite(ms) && ms > lastTopupMs) {
          lastTopupMs = ms
          lastTopupAt = createdAt
        }
      }
    } else if (type === 'manual_collect') {
      total += amt
    } else if (type === 'refund') {
      total -= amt
    }
  }

  return { total, lastTopupAt, truncated }
}

/**
 * Lọc giao dịch học phí theo khoảng ngày [from, to] theo ngày giờ Việt Nam, mới nhất trước.
 * @param {Array<object>} transactions
 * @param {string} [from]
 * @param {string} [to]
 * @returns {Array<object>}
 */
export function filterTransactionsInRange(transactions, from = '', to = '') {
  const list = Array.isArray(transactions) ? transactions : []
  return list
    .filter((tx) => {
      if (!tx || typeof tx !== 'object') return false
      const key = toVNDateKey(tx.createdAt || tx.created_at)
      if (!key) return false
      if (from && key < from) return false
      if (to && key > to) return false
      return true
    })
    .slice()
    .sort((a, b) => {
      const ta = new Date(a.createdAt || a.created_at || 0).getTime()
      const tb = new Date(b.createdAt || b.created_at || 0).getTime()
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0)
    })
}

function toScaledScore10(sub, hw) {
  if (sub?.scaledScore !== null && sub?.scaledScore !== undefined && sub?.scaledScore !== '') {
    const s = Number(sub.scaledScore)
    if (Number.isFinite(s)) return Math.max(0, Math.min(10, Math.round(s * 100) / 100))
  }
  const rawScore = Number(sub?.score)
  const rawMax = Number(sub?.maxScore ?? hw?.maxScore ?? hw?.max_score ?? 10)
  if (Number.isFinite(rawScore) && Number.isFinite(rawMax) && rawMax > 0) {
    return Math.max(0, Math.min(10, Math.round(((rawScore / rawMax) * 10) * 100) / 100))
  }
  if (Number.isFinite(rawScore)) {
    return Math.max(0, Math.min(10, Math.round(rawScore * 100) / 100))
  }
  return null
}

/**
 * Tính trạng thái danh sách bài tập trong kỳ:
 * - Đã nộp: lấy lượt điểm cao nhất mỗi bài, phân loại đúng hạn / nộp muộn.
 * - Chưa làm / Quá hạn: bài thuộc kỳ (deadline trong [from, to] hoặc không deadline) chưa có bài nộp,
 *   so deadline với `now` để xác định quá hạn.
 * Sắp xếp: chưa làm & quá hạn lên đầu, sau đó bài đã nộp mới nhất trước.
 * @param {Array<object>} homeworks
 * @param {Array<object>} submissions
 * @param {string} [from]
 * @param {string} [to]
 * @param {Date|string|number} [now]
 * @param {{ studentId?: string|null, submittedHomeworkIds?: Iterable<string> }} [options]
 */
export function computeHomeworkStatus(homeworks, submissions, from = '', to = '', now = new Date(), options = {}) {
  const hwList = Array.isArray(homeworks) ? homeworks : []
  const subList = Array.isArray(submissions) ? submissions : []
  const nowDate = now instanceof Date ? now : new Date(now)
  const nowMs = Number.isNaN(nowDate.getTime()) ? Date.now() : nowDate.getTime()
  const studentId = options?.studentId || null
  // Bài đã nộp ở BẤT KỲ thời điểm nào (kể cả trước khoảng ngày) không được tính là chưa làm.
  const submittedAnytime = new Set(Array.from(options?.submittedHomeworkIds || []).map(String))

  const hwById = new Map()
  for (const hw of hwList) {
    if (hw && hw.id) hwById.set(hw.id, hw)
  }

  // Lọc lượt nộp nằm trong [from, to] theo ngày VN và gom lượt điểm cao nhất mỗi bài.
  const bestByHw = new Map()
  for (const sub of subList) {
    if (!sub || typeof sub !== 'object') continue
    const hwId = sub.homeworkId || sub.homework_id
    if (!hwId) continue

    const subAt = sub.submittedAt || sub.submitted_at || ''
    const subDateKey = toVNDateKey(subAt || sub.date)
    if (from && (!subDateKey || subDateKey < from)) continue
    if (to && (!subDateKey || subDateKey > to)) continue

    const hw = hwById.get(hwId)
    const scaledScore = toScaledScore10(sub, hw)
    const isBestFlag = sub.isBest === true
    const cur = bestByHw.get(hwId)

    if (!cur) {
      bestByHw.set(hwId, { ...sub, _scaledScore: scaledScore, _dateKey: subDateKey })
      continue
    }

    const curBestFlag = cur.isBest === true
    if (isBestFlag && !curBestFlag) {
      bestByHw.set(hwId, { ...sub, _scaledScore: scaledScore, _dateKey: subDateKey })
      continue
    }
    if (curBestFlag && !isBestFlag) continue

    const sNew = scaledScore ?? -1
    const sCur = cur._scaledScore ?? -1
    if (sNew > sCur) {
      bestByHw.set(hwId, { ...sub, _scaledScore: scaledScore, _dateKey: subDateKey })
    } else if (sNew === sCur) {
      const tNew = new Date(subAt || 0).getTime()
      const tCur = new Date(cur.submittedAt || cur.submitted_at || 0).getTime()
      if ((Number.isFinite(tNew) ? tNew : 0) > (Number.isFinite(tCur) ? tCur : 0)) {
        bestByHw.set(hwId, { ...sub, _scaledScore: scaledScore, _dateKey: subDateKey })
      }
    }
  }

  const doneItems = []
  for (const [homeworkId, best] of bestByHw.entries()) {
    const hw = hwById.get(homeworkId)
    const submittedAt = best.submittedAt || best.submitted_at || null
    const isLate = Boolean(
      best.isLate === true ||
      best.is_late === true ||
      best.isLate === 'true' ||
      best.is_late === 'true' ||
      (hw?.deadline && submittedAt && new Date(submittedAt).getTime() > new Date(hw.deadline).getTime())
    )
    doneItems.push({
      homeworkId,
      title: hw?.title || best.homeworkTitle || 'Bài tập',
      homeworkType: hw?.type || best.homeworkType || 'PRACTICE',
      deadline: hw?.deadline || null,
      submittedAt,
      date: best._dateKey,
      score: best.score ?? null,
      maxScore: best.maxScore ?? hw?.maxScore ?? hw?.max_score ?? 10,
      scaledScore: best._scaledScore,
      status: isLate ? 'late' : 'on_time',
      isLate,
      submissionId: best.submissionId || best.id || null
    })
  }

  doneItems.sort((a, b) => {
    const ka = String(a.submittedAt || a.date || '')
    const kb = String(b.submittedAt || b.date || '')
    return kb.localeCompare(ka)
  })

  const notDoneItems = []
  for (const hw of hwList) {
    if (!hw || !hw.id || bestByHw.has(hw.id) || submittedAnytime.has(String(hw.id))) continue
    if (hw.isPublished === false || hw.is_published === false) continue
    if (studentId && Array.isArray(hw.assignedStudentIds) && hw.assignedStudentIds.length > 0) {
      if (!hw.assignedStudentIds.includes(studentId)) continue
    }
    if (hw.deadline) {
      const deadlineKey = toVNDateKey(hw.deadline)
      if (!deadlineKey) continue
      if (from && deadlineKey < from) continue
      if (to && deadlineKey > to) continue
    }

    const deadlineMs = hw.deadline ? new Date(hw.deadline).getTime() : NaN
    const isOverdue = Number.isFinite(deadlineMs) && deadlineMs < nowMs
    notDoneItems.push({
      homeworkId: hw.id,
      title: hw.title || 'Bài tập',
      homeworkType: hw.type || 'PRACTICE',
      deadline: hw.deadline || null,
      submittedAt: null,
      date: '',
      score: null,
      maxScore: hw.maxScore ?? hw.max_score ?? 10,
      scaledScore: null,
      status: isOverdue ? 'overdue' : 'not_done',
      isLate: false,
      submissionId: null
    })
  }

  // Chưa làm & quá hạn lên đầu: quá hạn trước, rồi chưa làm còn hạn (hạn gần nhất trước).
  notDoneItems.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'overdue' ? -1 : 1
    const da = a.deadline ? new Date(a.deadline).getTime() : Infinity
    const db = b.deadline ? new Date(b.deadline).getTime() : Infinity
    return da - db
  })

  const items = [...notDoneItems, ...doneItems]
  const onTime = doneItems.filter((i) => i.status === 'on_time').length
  const late = doneItems.filter((i) => i.status === 'late').length
  const overdue = notDoneItems.filter((i) => i.status === 'overdue').length
  const pending = notDoneItems.filter((i) => i.status === 'not_done').length
  const done = doneItems.length
  const notDone = notDoneItems.length
  const total = items.length

  const validScores = doneItems
    .map((i) => i.scaledScore)
    .filter((s) => typeof s === 'number' && Number.isFinite(s))
  const scores = validScores.length > 0
    ? {
        average: Math.round((validScores.reduce((acc, v) => acc + v, 0) / validScores.length) * 100) / 100,
        highest: Math.max(...validScores),
        lowest: Math.min(...validScores)
      }
    : { average: null, highest: null, lowest: null }

  return {
    items,
    counts: { total, done, notDone, overdue, pending, onTime, late },
    scores
  }
}

/**
 * Chuẩn hoá dữ liệu điểm danh trong kỳ (mới nhất trước).
 * @param {object|null|undefined} attendance
 */
export function summarizeAttendance(attendance) {
  if (!attendance || typeof attendance !== 'object' || attendance.error) {
    return {
      hasData: false,
      error: attendance?.error || null,
      total: 0,
      counted: 0,
      present: 0,
      absent: 0,
      notCounted: 0,
      rate: null,
      classAverageRate: null,
      sessions: []
    }
  }

  const rawSessions = Array.isArray(attendance.sessions) ? attendance.sessions : []
  const sessions = rawSessions
    .filter((s) => s && typeof s.date === 'string')
    .map((s) => ({
      ...(s.sessionId ? { sessionId: String(s.sessionId) } : {}),
      date: s.date,
      status: s.status === 'PRESENT' || s.status === 'ABSENT' ? s.status : 'NOT_COUNTED'
    }))
    .sort((a, b) => b.date.localeCompare(a.date))

  const s = attendance.summary || {}
  const present = Number.isFinite(Number(s.present)) ? Number(s.present) : sessions.filter((x) => x.status === 'PRESENT').length
  const absent = Number.isFinite(Number(s.absent)) ? Number(s.absent) : sessions.filter((x) => x.status === 'ABSENT').length
  const notCounted = Number.isFinite(Number(s.notCounted)) ? Number(s.notCounted) : sessions.filter((x) => x.status === 'NOT_COUNTED').length
  const total = Number.isFinite(Number(s.classSessions)) ? Number(s.classSessions) : sessions.length
  const counted = Number.isFinite(Number(s.countedSessions)) ? Number(s.countedSessions) : (present + absent)

  const hasSummaryRate = s.attendanceRate !== null && s.attendanceRate !== undefined && s.attendanceRate !== '' && Number.isFinite(Number(s.attendanceRate))
  const rate = hasSummaryRate
    ? Number(s.attendanceRate)
    : (counted > 0 ? Math.round((present / counted) * 1000) / 10 : null)

  const hasClassRate = s.classAverageRate !== null && s.classAverageRate !== undefined && s.classAverageRate !== '' && Number.isFinite(Number(s.classAverageRate))
  const classAverageRate = hasClassRate ? Number(s.classAverageRate) : null

  const hasData = total > 0 || sessions.length > 0 || rate !== null

  return {
    hasData,
    error: null,
    total,
    counted,
    present,
    absent,
    notCounted,
    rate,
    classAverageRate,
    sessions
  }
}
