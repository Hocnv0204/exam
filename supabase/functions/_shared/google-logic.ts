// Pure helpers cho Google OAuth & Meet API (không phụ thuộc Deno runtime, test trực tiếp bằng Node).

export const REQUIRED_MEET_SCOPE = 'https://www.googleapis.com/auth/meetings.space.created'
export const DEFAULT_OAUTH_SCOPES = ['openid', 'email', REQUIRED_MEET_SCOPE]
export const DEFAULT_APP_PUBLIC_URL = 'https://exam-oex4.vercel.app'

export type GoogleAuthErrorCode =
  | 'NO_GOOGLE_ACCOUNT'
  | 'GOOGLE_RECONNECT_REQUIRED'
  | 'GOOGLE_AUTH_FAILED'

export class GoogleAuthError extends Error {
  code: GoogleAuthErrorCode
  accountId?: string
  email?: string

  constructor(
    code: GoogleAuthErrorCode,
    message: string,
    meta: { accountId?: string; email?: string } = {},
  ) {
    super(message)
    this.name = 'GoogleAuthError'
    this.code = code
    this.accountId = meta.accountId
    this.email = meta.email
  }
}

export class AccountTokenCache {
  private readonly cache = new Map<string, { value: string; expiresAt: number }>()

  get(accountId: string, now = Date.now()): string | null {
    if (!accountId) return null
    const entry = this.cache.get(accountId)
    if (!entry) return null
    if (now >= entry.expiresAt - 60_000) {
      this.cache.delete(accountId)
      return null
    }
    return entry.value
  }

  set(accountId: string, value: string, expiresInSeconds = 3600, now = Date.now()): void {
    if (!accountId || !value) return
    const ttl = Number.isFinite(expiresInSeconds) && expiresInSeconds > 0 ? expiresInSeconds : 3600
    this.cache.set(accountId, {
      value,
      expiresAt: now + ttl * 1000,
    })
  }

  delete(accountId: string): void {
    if (!accountId) return
    this.cache.delete(accountId)
  }

  clear(): void {
    this.cache.clear()
  }
}

export function parseConfiguredScopes(raw?: string | null): string[] {
  const extras = String(raw || '')
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  const merged = new Set<string>([...DEFAULT_OAUTH_SCOPES, ...extras])
  return Array.from(merged)
}

export function buildRedirectUri(supabaseUrl: string): string {
  const base = String(supabaseUrl || '').trim().replace(/\/+$/, '')
  if (!base) {
    throw new Error('Missing SUPABASE_URL')
  }
  return `${base}/functions/v1/google-oauth`
}

export function sanitizeReturnHash(input: unknown, fallback = '#curriculum'): string {
  if (typeof input !== 'string') return fallback
  const trimmed = input.trim()
  if (!trimmed.startsWith('#') || trimmed.length > 200) return fallback
  if (/\/\/|\\|[\u0000-\u001F\u007F]/.test(trimmed)) return fallback
  // Chặn mọi scheme hoặc ký tự lạ ở phần route (vd #javascript:..., #http:..., #@evil).
  const body = trimmed.slice(1)
  const qIdx = body.indexOf('?')
  const routePart = qIdx >= 0 ? body.slice(0, qIdx) : body
  if (routePart && !/^[a-zA-Z0-9_-]+$/.test(routePart)) return fallback

  if (qIdx < 0) {
    return routePart ? `#${routePart}` : fallback
  }

  const sp = new URLSearchParams(body.slice(qIdx + 1))
  sp.delete('google')
  sp.delete('reason')
  sp.delete('email')
  const cleanQuery = sp.toString()
  const safeRoute = routePart || fallback.replace(/^#/, '')
  return cleanQuery ? `#${safeRoute}?${cleanQuery}` : `#${safeRoute}`
}

export function buildAuthUrl(params: {
  clientId: string
  redirectUri: string
  state: string
  scopes?: string[]
}): string {
  const scopes = params.scopes && params.scopes.length > 0 ? params.scopes : DEFAULT_OAUTH_SCOPES
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.searchParams.set('client_id', params.clientId)
  url.searchParams.set('redirect_uri', params.redirectUri)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', scopes.join(' '))
  url.searchParams.set('access_type', 'offline')
  url.searchParams.set('prompt', 'consent')
  url.searchParams.set('include_granted_scopes', 'true')
  url.searchParams.set('state', params.state)
  return url.toString()
}

export function hasRequiredMeetScopes(
  grantedScopeStr: string | null | undefined,
  requiredScopes: string[] = [REQUIRED_MEET_SCOPE],
): boolean {
  const granted = new Set(
    String(grantedScopeStr || '')
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean),
  )
  return requiredScopes.every((req) => granted.has(req))
}

export function buildCallbackRedirectUrl(
  appPublicUrl: string | null | undefined,
  returnHash: string | null | undefined,
  outcome: { google: 'connected' | 'error'; reason?: string; email?: string },
): string {
  const rawBase = String(appPublicUrl || '').trim() || DEFAULT_APP_PUBLIC_URL
  const base = rawBase.replace(/\/+$/, '')
  const safeHash = sanitizeReturnHash(returnHash, '#curriculum')
  const withoutHash = safeHash.slice(1)
  const qIdx = withoutHash.indexOf('?')
  const routePart = (qIdx >= 0 ? withoutHash.slice(0, qIdx) : withoutHash) || 'curriculum'
  const sp = new URLSearchParams(qIdx >= 0 ? withoutHash.slice(qIdx + 1) : '')
  sp.delete('google')
  sp.delete('reason')
  sp.delete('email')
  sp.set('google', outcome.google)
  if (outcome.reason) sp.set('reason', outcome.reason)
  if (outcome.email) sp.set('email', outcome.email)
  return `${base}/#${routePart}?${sp.toString()}`
}

export function isInvalidGrantError(status: number, bodyText: string): boolean {
  if (status < 400 || status >= 500) return false
  try {
    const parsed = JSON.parse(bodyText) as { error?: unknown }
    if (parsed?.error === 'invalid_grant') return true
  } catch {
    // Fallback regex
  }
  return /\binvalid_grant\b/i.test(bodyText || '')
}
