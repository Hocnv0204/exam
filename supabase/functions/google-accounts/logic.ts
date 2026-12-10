// Pure logic cho Edge Function google-accounts (test trực tiếp bằng Node).

export interface GoogleAccountRow {
  id: string
  email: string
  display_name?: string | null
  is_default: boolean
  status: string
  last_error?: string | null
  last_error_at?: string | null
  created_at: string
  // Các trường nhạy cảm (nếu lỡ select) KHÔNG bao giờ được trả ra ngoài:
  token_secret_id?: unknown
  google_sub?: unknown
}

export interface MappedGoogleAccount {
  id: string
  email: string
  displayName: string | null
  isDefault: boolean
  status: 'ACTIVE' | 'NEEDS_RECONNECT'
  lastError: string | null
  lastErrorAt: string | null
  pendingSessions: number
  totalSessions: number
  createdAt: string
}

export interface SessionCount {
  pending: number
  total: number
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function validateUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value.trim())
}

export function countSessionsByAccount(
  rows: Array<{ google_account_id?: string | null; status?: string | null }>,
): Map<string, SessionCount> {
  const counts = new Map<string, SessionCount>()
  for (const row of rows) {
    const accId = row?.google_account_id ? String(row.google_account_id) : ''
    if (!accId) continue
    const cur = counts.get(accId) || { pending: 0, total: 0 }
    cur.total += 1
    if (row.status === 'PENDING') cur.pending += 1
    counts.set(accId, cur)
  }
  return counts
}

export function mapGoogleAccount(
  row: GoogleAccountRow,
  counts: SessionCount = { pending: 0, total: 0 },
): MappedGoogleAccount {
  return {
    id: String(row.id),
    email: String(row.email),
    displayName: row.display_name ? String(row.display_name) : null,
    isDefault: Boolean(row.is_default),
    status: row.status === 'NEEDS_RECONNECT' ? 'NEEDS_RECONNECT' : 'ACTIVE',
    lastError: row.last_error ? String(row.last_error) : null,
    lastErrorAt: row.last_error_at ? String(row.last_error_at) : null,
    pendingSessions: counts.pending,
    totalSessions: counts.total,
    createdAt: String(row.created_at),
  }
}

export function validateAccountIdBody(
  body: Record<string, unknown>,
): { ok: true; data: { accountId: string } } | { ok: false; error: string } {
  const raw = body?.accountId
  if (!validateUuid(raw)) {
    return { ok: false, error: 'accountId không hợp lệ' }
  }
  return { ok: true, data: { accountId: raw.trim() } }
}

export function validateDeleteQuery(
  accountIdRaw: string | null,
  forceRaw: string | null,
): { ok: true; data: { accountId: string; force: boolean } } | { ok: false; error: string } {
  if (!validateUuid(accountIdRaw)) {
    return { ok: false, error: 'accountId không hợp lệ' }
  }
  let force = false
  if (forceRaw !== null && forceRaw !== '') {
    if (forceRaw === 'true') force = true
    else if (forceRaw === 'false') force = false
    else return { ok: false, error: 'Tham số force phải là true hoặc false' }
  }
  return { ok: true, data: { accountId: accountIdRaw.trim(), force } }
}

export function canDeleteAccount(input: {
  isDefault: boolean
  totalAccounts: number
  pendingSessions: number
  force: boolean
}):
  | { ok: true }
  | { ok: false; status: 409; code: string; error: string; details?: Record<string, unknown> } {
  if (input.isDefault && input.totalAccounts > 1) {
    return {
      ok: false,
      status: 409,
      code: 'DEFAULT_ACCOUNT_DELETE_BLOCKED',
      error: 'Hãy chọn tài khoản mặc định khác trước khi xoá tài khoản này',
    }
  }
  if (input.pendingSessions > 0 && !input.force) {
    return {
      ok: false,
      status: 409,
      code: 'PENDING_SESSIONS_EXIST',
      error: `Tài khoản đang có ${input.pendingSessions} buổi học chờ đồng bộ video`,
      details: { pendingSessions: input.pendingSessions },
    }
  }
  return { ok: true }
}

export function resolveImportedAccountIdentity(input: {
  userinfo?: { sub?: string | null; email?: string | null; name?: string | null } | null
  tokeninfo?: { sub?: string | null; email?: string | null; scope?: string | null } | null
  tokenScope?: string | null
}): { sub: string; email: string; displayName: string | null; scopes: string } {
  const scopes = String(input.tokeninfo?.scope || input.tokenScope || '').trim()
  const uiSub = input.userinfo?.sub ? String(input.userinfo.sub).trim() : ''
  const uiEmail = input.userinfo?.email ? String(input.userinfo.email).trim() : ''
  if (uiSub && uiEmail) {
    return {
      sub: uiSub,
      email: uiEmail,
      displayName: input.userinfo?.name ? String(input.userinfo.name).trim() || null : null,
      scopes,
    }
  }

  const tiSub = input.tokeninfo?.sub ? String(input.tokeninfo.sub).trim() : ''
  const tiEmail = input.tokeninfo?.email ? String(input.tokeninfo.email).trim() : ''
  if (tiSub || tiEmail) {
    return {
      sub: tiSub || 'legacy-env',
      email: tiEmail || 'Tài khoản hiện tại',
      displayName: null,
      scopes,
    }
  }

  return {
    sub: 'legacy-env',
    email: 'Tài khoản hiện tại',
    displayName: null,
    scopes,
  }
}
