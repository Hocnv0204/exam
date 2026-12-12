export const LINK_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const LINK_CODE_LENGTH = 6
export const MAX_SCHEDULE_SLOTS = 14
export const MAX_NOTE_LENGTH = 200

const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface NormalizedScheduleSlot {
  weekday: number
  startTime: string
  endTime: string | null
  note: string | null
}

export type ScheduleValidationResult =
  | { ok: true; slots: NormalizedScheduleSlot[] }
  | { ok: false; error: string }

export interface SettingsPatch {
  isEnabled?: boolean
  remindHomework?: boolean
  remindSchedule?: boolean
  notifyNewHomework?: boolean
  notifyMeetCreated?: boolean
}

export type SettingsValidationResult =
  | { ok: true; patch: SettingsPatch }
  | { ok: false; error: string }

export interface ZaloConfigDto {
  chatTitle: string | null
  isEnabled: boolean
  remindHomework: boolean
  remindSchedule: boolean
  notifyNewHomework: boolean
  notifyMeetCreated: boolean
  lastError: string | null
  lastErrorAt: string | null
  updatedAt: string | null
  bot: { id: string; displayName: string | null; accountName: string | null; isActive: boolean } | null
}

export interface ScheduleSlotDto {
  id: string
  weekday: number
  startTime: string
  endTime: string | null
  note: string | null
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value)
}

/**
 * Sinh mã liên kết 6 ký tự từ LINK_CODE_ALPHABET.
 * Dùng rejection sampling để tránh modulo bias.
 */
export function generateLinkCode(
  randomBytes: (buf: Uint8Array) => Uint8Array = (buf) => crypto.getRandomValues(buf),
): string {
  const alphabetLen = LINK_CODE_ALPHABET.length
  const maxValid = Math.floor(256 / alphabetLen) * alphabetLen
  let code = ''
  const buf = new Uint8Array(16)

  while (code.length < LINK_CODE_LENGTH) {
    const filled = randomBytes(buf) ?? buf
    for (let i = 0; i < filled.length && code.length < LINK_CODE_LENGTH; i += 1) {
      const byte = filled[i]
      if (byte < maxValid) {
        code += LINK_CODE_ALPHABET[byte % alphabetLen]
      }
    }
  }

  return code
}

export function validateScheduleSlots(slots: unknown): ScheduleValidationResult {
  if (!Array.isArray(slots)) {
    return { ok: false, error: 'Danh sách lịch học phải là mảng' }
  }
  if (slots.length > MAX_SCHEDULE_SLOTS) {
    return { ok: false, error: `Tối đa ${MAX_SCHEDULE_SLOTS} khung giờ học mỗi tuần` }
  }

  const normalized: NormalizedScheduleSlot[] = []
  const seen = new Set<string>()

  for (let i = 0; i < slots.length; i += 1) {
    const raw = slots[i]
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: `Khung giờ #${i + 1} không hợp lệ` }
    }

    const item = raw as Record<string, unknown>
    const weekday = item.weekday
    if (typeof weekday !== 'number' || !Number.isInteger(weekday) || weekday < 1 || weekday > 7) {
      return { ok: false, error: `Khung giờ #${i + 1}: thứ phải là số nguyên từ 1 đến 7` }
    }

    if (typeof item.startTime !== 'string') {
      return { ok: false, error: `Khung giờ #${i + 1}: thiếu giờ bắt đầu` }
    }
    const startTime = item.startTime.trim()
    if (!TIME_HHMM_REGEX.test(startTime)) {
      return { ok: false, error: `Khung giờ #${i + 1}: giờ bắt đầu phải đúng định dạng HH:MM (00:00–23:59)` }
    }

    let endTime: string | null = null
    if (item.endTime !== undefined && item.endTime !== null) {
      if (typeof item.endTime !== 'string') {
        return { ok: false, error: `Khung giờ #${i + 1}: giờ kết thúc không hợp lệ` }
      }
      const trimmedEnd = item.endTime.trim()
      if (trimmedEnd !== '') {
        if (!TIME_HHMM_REGEX.test(trimmedEnd)) {
          return { ok: false, error: `Khung giờ #${i + 1}: giờ kết thúc phải đúng định dạng HH:MM (00:00–23:59)` }
        }
        if (trimmedEnd <= startTime) {
          return { ok: false, error: `Khung giờ #${i + 1}: giờ kết thúc phải sau giờ bắt đầu` }
        }
        endTime = trimmedEnd
      }
    }

    let note: string | null = null
    if (item.note !== undefined && item.note !== null) {
      if (typeof item.note !== 'string') {
        return { ok: false, error: `Khung giờ #${i + 1}: ghi chú phải là chuỗi` }
      }
      const trimmedNote = item.note.trim()
      if (trimmedNote.length > MAX_NOTE_LENGTH) {
        return { ok: false, error: `Khung giờ #${i + 1}: ghi chú tối đa ${MAX_NOTE_LENGTH} ký tự` }
      }
      note = trimmedNote === '' ? null : trimmedNote
    }

    const key = `${weekday}:${startTime}`
    if (seen.has(key)) {
      return { ok: false, error: `Khung giờ #${i + 1}: bị trùng thứ và giờ bắt đầu` }
    }
    seen.add(key)

    normalized.push({ weekday, startTime, endTime, note })
  }

  return { ok: true, slots: normalized }
}

const SETTINGS_KEYS = [
  'isEnabled',
  'remindHomework',
  'remindSchedule',
  'notifyNewHomework',
  'notifyMeetCreated',
] as const

type SettingsKey = (typeof SETTINGS_KEYS)[number]

export function validateSettingsPatch(body: unknown): SettingsValidationResult {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Dữ liệu cài đặt không hợp lệ' }
  }

  const record = body as Record<string, unknown>
  const allowed = new Set<string>(['classId', ...SETTINGS_KEYS])
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      return { ok: false, error: `Trường không hợp lệ: ${key}` }
    }
  }

  const patch: SettingsPatch = {}
  let count = 0

  for (const key of SETTINGS_KEYS) {
    if (record[key] === undefined) continue
    if (typeof record[key] !== 'boolean') {
      return { ok: false, error: `Trường ${key} phải là kiểu boolean` }
    }
    patch[key as SettingsKey] = record[key] as boolean
    count += 1
  }

  if (count === 0) {
    return { ok: false, error: 'Cần cung cấp ít nhất 1 cờ cài đặt để cập nhật' }
  }

  return { ok: true, patch }
}

export function mapConfig(row: Record<string, unknown> | null | undefined): ZaloConfigDto | null {
  if (!row) return null
  return {
    chatTitle: typeof row.chat_title === 'string' ? row.chat_title : null,
    isEnabled: Boolean(row.is_enabled),
    remindHomework: Boolean(row.remind_homework),
    remindSchedule: Boolean(row.remind_schedule),
    notifyNewHomework: row.notify_new_homework !== false,
    notifyMeetCreated: row.notify_meet_created !== false,
    lastError: typeof row.last_error === 'string' ? row.last_error : null,
    lastErrorAt: typeof row.last_error_at === 'string' ? row.last_error_at : null,
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
    bot: mapConfigBot(row.zalo_bots),
  }
}

/** Bot gắn với nhóm (không có token/secret). null = bot đã bị xoá hoặc chưa gắn. */
export function mapConfigBot(raw: unknown): { id: string; displayName: string | null; accountName: string | null; isActive: boolean } | null {
  const b = (Array.isArray(raw) ? raw[0] : raw) as Record<string, unknown> | null | undefined
  if (!b || typeof b.id !== 'string') return null
  return {
    id: b.id,
    displayName: typeof b.display_name === 'string' ? b.display_name : null,
    accountName: typeof b.account_name === 'string' ? b.account_name : null,
    isActive: b.is_active === true,
  }
}

function formatTimeHHMM(value: unknown): string | null {
  if (typeof value !== 'string' || value.length < 5) return null
  return value.slice(0, 5)
}

export function mapSlot(row: Record<string, unknown>): ScheduleSlotDto {
  return {
    id: String(row.id),
    weekday: Number(row.weekday),
    startTime: formatTimeHHMM(row.start_time) ?? '',
    endTime: formatTimeHHMM(row.end_time),
    note: typeof row.note === 'string' ? row.note : null,
  }
}
