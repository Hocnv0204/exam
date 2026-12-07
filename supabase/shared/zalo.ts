// Helper Zalo Bot API dùng chung (bot-api.zaloplatforms.com). Không log token / nội dung tin nhắn.
// API giống Telegram: POST https://bot-api.zaloplatforms.com/bot<TOKEN>/<method>, trả {ok, result} hoặc {ok:false, error_code, description}.
const TOKEN_ENV = 'ZALO_BOT_TOKEN'
const API_BASE = 'https://bot-api.zaloplatforms.com'

/** Giới hạn của Zalo: text 1–2000 ký tự. Giữ dư để an toàn. */
export const ZALO_TEXT_LIMIT = 1900

export class ZaloDeliveryError extends Error {
  method: string
  status: number
  retryable: boolean
  constructor(method: string, status: number, retryable: boolean) {
    super(`Zalo ${method} failed (${status || 'network'})`)
    this.name = 'ZaloDeliveryError'
    this.method = method
    this.status = status
    this.retryable = retryable
  }
}

type ZaloResult<T> = { ok?: boolean; error_code?: number; description?: string; result?: T }

export async function zaloCall<T = unknown>(
  method: string,
  payload: Record<string, unknown>,
  token = Deno.env.get(TOKEN_ENV) || '',
  fetcher: typeof fetch = fetch,
): Promise<T> {
  if (!token) throw new ZaloDeliveryError(method, 0, false)
  let response: Response
  try {
    response = await fetcher(`${API_BASE}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    throw new ZaloDeliveryError(method, 0, true)
  }
  let body: ZaloResult<T> | null = null
  try { body = await response.json() } catch { /* malformed */ }
  if (!response.ok || body?.ok !== true) {
    const status = response.status >= 400 ? response.status : Number(body?.error_code) || 0
    throw new ZaloDeliveryError(method, status, ![400, 401, 403, 404].includes(status))
  }
  return body.result as T
}

/** Chia văn bản dài thành nhiều phần ≤ limit, ưu tiên cắt ở xuống dòng. */
export function splitZaloText(text: string, limit = ZALO_TEXT_LIMIT): string[] {
  const chars = Array.from(String(text ?? '').trim())
  if (chars.length === 0) return []
  const parts: string[] = []
  let start = 0
  while (start < chars.length) {
    let end = Math.min(chars.length, start + limit)
    if (end < chars.length) {
      const slice = chars.slice(start, end).join('')
      const cut = slice.lastIndexOf('\n')
      if (cut > limit / 2) end = start + Array.from(slice.slice(0, cut)).length
    }
    const piece = chars.slice(start, end).join('').trim()
    if (piece) parts.push(piece)
    start = end
    while (start < chars.length && chars[start] === '\n') start++
  }
  return parts
}

/** Gửi tin chữ thường (không parse_mode); tự chia nếu dài. */
export async function sendZaloMessage(
  chatId: string,
  text: string,
  options: { token?: string; fetcher?: typeof fetch } = {},
): Promise<void> {
  for (const part of splitZaloText(text)) {
    await zaloCall('sendMessage', { chat_id: chatId, text: part }, options.token ?? (Deno.env.get(TOKEN_ENV) || ''), options.fetcher ?? fetch)
  }
}

/** So sánh hằng thời gian (secret webhook / cron). */
export function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder()
  const bufA = enc.encode(a)
  const bufB = enc.encode(b)
  if (bufA.length !== bufB.length) return false
  let diff = 0
  for (let i = 0; i < bufA.length; i++) diff |= bufA[i] ^ bufB[i]
  return diff === 0
}
