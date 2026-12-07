// Đọc token / secret webhook của bot Zalo từ Vault qua RPC (spec 008, nhiều bot). Không log giá trị.
export type ZaloBotCredentials = { token: string; webhookSecret: string; isActive: boolean }

export const ZALO_BOT_MAX_GROUPS = 3
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value)
}

/** null nếu bot không tồn tại hoặc thiếu secret. Lỗi DB → throw. */
export async function getZaloBotCredentials(svc: any, botId: string): Promise<ZaloBotCredentials | null> {
  if (!isUuid(botId)) return null
  const { data, error } = await svc.rpc('fn_zalo_bot_secrets', { p_bot_id: botId })
  if (error) throw new Error('zalo bot secret lookup failed')
  const row = (Array.isArray(data) ? data[0] : data) as { token?: string; webhook_secret?: string; is_active?: boolean } | null
  if (!row?.token || !row?.webhook_secret) return null
  return { token: row.token, webhookSecret: row.webhook_secret, isActive: row.is_active === true }
}

/** URL webhook riêng của từng bot. */
export function zaloWebhookUrl(supabaseUrl: string, botId: string): string {
  return `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/zalo-bot?bot=${encodeURIComponent(botId)}`
}

/** Token Zalo: "<số id>:<chuỗi>". Kiểm hình thức trước khi gọi getMe. */
export function looksLikeZaloToken(token: unknown): token is string {
  return typeof token === 'string' && /^\d{5,25}:[A-Za-z0-9_-]{20,200}$/.test(token.trim())
}
