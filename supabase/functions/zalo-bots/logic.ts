// Logic thuần cho Edge Function zalo-bots (tách khỏi Deno/HTTP để test trực tiếp bằng Node).
import { ZALO_BOT_MAX_GROUPS, isUuid, looksLikeZaloToken } from '../../shared/zalo-bots.ts'

export { ZALO_BOT_MAX_GROUPS, isUuid, looksLikeZaloToken }

export interface ZaloBotDto {
  id: string
  zaloBotId: string
  displayName: string | null
  accountName: string | null
  isActive: boolean
  groupCount: number
  lastError: string | null
  lastErrorAt: string | null
  createdAt: string | null
}

export interface ZaloBotRow {
  id: unknown
  zalo_bot_id?: unknown
  display_name?: unknown
  account_name?: unknown
  is_active?: unknown
  last_error?: unknown
  last_error_at?: unknown
  created_at?: unknown
  [key: string]: unknown
}

export interface ZaloConfigBotRow {
  bot_id?: unknown
  chat_id?: unknown
}

export interface ZaloGetMeInfo {
  zaloBotId: string
  displayName: string | null
  accountName: string | null
}

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string }

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function optionalTrimmedString(value: unknown, maxLen: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, maxLen) : null
}

/**
 * Sinh secret webhook 32 byte ngẫu nhiên dạng hex (64 ký tự thường).
 */
export function generateWebhookSecret(
  randomBytes: (buf: Uint8Array) => Uint8Array = (buf) => crypto.getRandomValues(buf),
): string {
  const buf = new Uint8Array(32)
  const filled = randomBytes(buf) ?? buf
  let hex = ''
  for (let i = 0; i < filled.length; i += 1) {
    hex += filled[i].toString(16).padStart(2, '0')
  }
  return hex
}

/**
 * Ánh xạ dòng `zalo_bots` sang DTO camelCase, tuyệt đối không trả token/secret ID.
 */
export function mapBot(row: ZaloBotRow, groupCount = 0): ZaloBotDto {
  const safeCount =
    typeof groupCount === 'number' && Number.isFinite(groupCount) && groupCount >= 0
      ? Math.trunc(groupCount)
      : 0

  return {
    id: String(row.id ?? ''),
    zaloBotId: typeof row.zalo_bot_id === 'string' ? row.zalo_bot_id : String(row.zalo_bot_id ?? ''),
    displayName: typeof row.display_name === 'string' ? row.display_name : null,
    accountName: typeof row.account_name === 'string' ? row.account_name : null,
    isActive: Boolean(row.is_active),
    groupCount: safeCount,
    lastError: typeof row.last_error === 'string' ? row.last_error : null,
    lastErrorAt: typeof row.last_error_at === 'string' ? row.last_error_at : null,
    createdAt: typeof row.created_at === 'string' ? row.created_at : null,
  }
}

/**
 * Đếm số `chat_id` khác nhau trong `zalo_configs` theo từng `bot_id`.
 */
export function countGroupsByBot(
  configRows: ReadonlyArray<ZaloConfigBotRow> | null | undefined,
): Map<string, number> {
  const chatsByBot = new Map<string, Set<string>>()
  if (!Array.isArray(configRows)) return new Map()

  for (const row of configRows) {
    if (!row || typeof row.bot_id !== 'string' || typeof row.chat_id !== 'string') continue
    const botId = row.bot_id.trim()
    const chatId = row.chat_id.trim()
    if (!botId || !chatId) continue

    let chats = chatsByBot.get(botId)
    if (!chats) {
      chats = new Set<string>()
      chatsByBot.set(botId, chats)
    }
    chats.add(chatId)
  }

  const counts = new Map<string, number>()
  for (const [botId, chats] of chatsByBot) {
    counts.set(botId, chats.size)
  }
  return counts
}

export function validateAddBotBody(body: unknown): ValidationResult<{ token: string }> {
  if (!isPlainObject(body)) {
    return { ok: false, error: 'Dữ liệu yêu cầu phải là JSON object' }
  }
  if (typeof body.token !== 'string' || body.token.trim() === '') {
    return { ok: false, error: 'Thiếu token bot Zalo' }
  }
  const token = body.token.trim()
  if (!looksLikeZaloToken(token)) {
    return { ok: false, error: 'Token bot Zalo không đúng định dạng' }
  }
  return { ok: true, data: { token } }
}

export function validateSetActiveBody(
  body: unknown,
): ValidationResult<{ botId: string; isActive: boolean }> {
  if (!isPlainObject(body)) {
    return { ok: false, error: 'Dữ liệu yêu cầu phải là JSON object' }
  }
  if (!isUuid(body.botId)) {
    return { ok: false, error: 'botId không phải UUID hợp lệ' }
  }
  if (typeof body.isActive !== 'boolean') {
    return { ok: false, error: 'isActive phải là kiểu boolean' }
  }
  return { ok: true, data: { botId: body.botId, isActive: body.isActive } }
}

export function validateBotIdBody(body: unknown): ValidationResult<{ botId: string }> {
  if (!isPlainObject(body)) {
    return { ok: false, error: 'Dữ liệu yêu cầu phải là JSON object' }
  }
  if (!isUuid(body.botId)) {
    return { ok: false, error: 'botId không phải UUID hợp lệ' }
  }
  return { ok: true, data: { botId: body.botId } }
}

export function validateDeleteQuery(
  botId: unknown,
  forceRaw: unknown,
): ValidationResult<{ botId: string; force: boolean }> {
  if (!isUuid(botId)) {
    return { ok: false, error: 'botId không phải UUID hợp lệ' }
  }
  if (forceRaw === undefined || forceRaw === null || forceRaw === '' || forceRaw === 'false') {
    return { ok: true, data: { botId, force: false } }
  }
  if (forceRaw === 'true') {
    return { ok: true, data: { botId, force: true } }
  }
  return { ok: false, error: 'Tham số force phải là true hoặc false' }
}

/**
 * Chuẩn hoá kết quả `getMe` từ Zalo Bot API (`{ id, account_name, display_name }`).
 */
export function parseZaloGetMe(raw: unknown): ZaloGetMeInfo | null {
  if (!isPlainObject(raw)) return null
  let zaloBotId = ''
  if (typeof raw.id === 'string') {
    zaloBotId = raw.id.trim()
  } else if (typeof raw.id === 'number' && Number.isFinite(raw.id)) {
    zaloBotId = String(Math.trunc(raw.id))
  }
  if (!zaloBotId || zaloBotId.length > 64) return null

  return {
    zaloBotId,
    displayName: optionalTrimmedString(raw.display_name, 200),
    accountName: optionalTrimmedString(raw.account_name, 200),
  }
}
