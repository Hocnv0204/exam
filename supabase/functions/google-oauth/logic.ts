import {
  buildCallbackRedirectUrl,
  hasRequiredMeetScopes,
  REQUIRED_MEET_SCOPE,
} from '../_shared/google-logic.ts'

export function generateOAuthStateHex(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function isValidOAuthState(state: unknown): state is string {
  return typeof state === 'string' && /^[0-9a-f]{64}$/.test(state)
}

export function mapGoogleOAuthErrorReason(googleError: string | null | undefined): string {
  const normalized = String(googleError || '').trim().toLowerCase()
  if (normalized === 'access_denied') return 'access_denied'
  if (normalized === 'redirect_uri_mismatch') return 'redirect_uri_mismatch'
  return 'oauth_error'
}

function escapeHtmlBasic(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function renderInvalidStateHtml(
  message = 'Phiên kết nối Google đã hết hạn hoặc không hợp lệ. Vui lòng quay lại trang quản trị và thử kết nối lại.',
): string {
  const safe = escapeHtmlBasic(message)
  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Lỗi kết nối Google</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 32px 16px; display: flex; justify-content: center; }
    .card { max-width: 480px; width: 100%; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 24px; box-shadow: 0 4px 16px rgba(15,23,42,0.06); }
    h1 { margin: 0 0 12px; font-size: 18px; color: #b91c1c; }
    p { margin: 0; font-size: 14px; line-height: 1.6; color: #334155; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Không thể hoàn tất kết nối Google</h1>
    <p>${safe}</p>
  </div>
</body>
</html>`
}

export interface TokenExchangeResult {
  ok: boolean
  accessToken?: string
  refreshToken?: string
  scope?: string
  errorCode?: string
}

export interface UserInfoResult {
  ok: boolean
  sub?: string
  email?: string
  name?: string
}

export interface CallbackDeps {
  appPublicUrl?: string
  consumeState: (state: string) => Promise<{ created_by: string; return_hash: string | null } | null>
  exchangeCode: (code: string) => Promise<TokenExchangeResult>
  fetchUserInfo: (accessToken: string) => Promise<UserInfoResult>
  upsertAccount: (input: {
    sub: string
    email: string
    displayName: string | null
    scopes: string
    refreshToken: string
    createdBy: string
  }) => Promise<{ ok: boolean; id?: string }>
  clearCachedToken?: (accountId: string) => void
  onErrorCode?: (code: string) => void
}

export type CallbackResult =
  | { kind: 'html'; status: number; html: string }
  | { kind: 'redirect'; location: string }

export async function handleOAuthCallbackCore(
  params: { state?: string | null; code?: string | null; error?: string | null },
  deps: CallbackDeps,
): Promise<CallbackResult> {
  const state = params.state || ''
  if (!isValidOAuthState(state)) {
    deps.onErrorCode?.('invalid_state_format')
    return { kind: 'html', status: 400, html: renderInvalidStateHtml() }
  }

  let consumed: { created_by: string; return_hash: string | null } | null = null
  try {
    consumed = await deps.consumeState(state)
  } catch {
    deps.onErrorCode?.('state_consume_error')
    return { kind: 'html', status: 500, html: renderInvalidStateHtml('Không thể xác thực phiên kết nối Google.') }
  }

  if (!consumed) {
    deps.onErrorCode?.('state_not_found_or_expired')
    return { kind: 'html', status: 400, html: renderInvalidStateHtml() }
  }

  const returnHash = consumed.return_hash || '#curriculum'
  const redirectError = (reason: string): CallbackResult => {
    deps.onErrorCode?.(reason)
    return {
      kind: 'redirect',
      location: buildCallbackRedirectUrl(deps.appPublicUrl, returnHash, {
        google: 'error',
        reason,
      }),
    }
  }

  if (params.error) {
    return redirectError(mapGoogleOAuthErrorReason(params.error))
  }

  if (!params.code) {
    return redirectError('missing_code')
  }

  const tokenRes = await deps.exchangeCode(params.code)
  if (!tokenRes.ok || !tokenRes.accessToken) {
    const reason =
      tokenRes.errorCode === 'redirect_uri_mismatch'
        ? 'redirect_uri_mismatch'
        : 'token_exchange_failed'
    return redirectError(reason)
  }

  if (!tokenRes.refreshToken) {
    return redirectError('missing_refresh_token')
  }

  if (!hasRequiredMeetScopes(tokenRes.scope, [REQUIRED_MEET_SCOPE])) {
    return redirectError('missing_scope')
  }

  const userInfo = await deps.fetchUserInfo(tokenRes.accessToken)
  if (!userInfo.ok || !userInfo.sub || !userInfo.email) {
    return redirectError('userinfo_failed')
  }

  const saved = await deps.upsertAccount({
    sub: userInfo.sub,
    email: userInfo.email,
    displayName: userInfo.name || null,
    scopes: tokenRes.scope || '',
    refreshToken: tokenRes.refreshToken,
    createdBy: consumed.created_by,
  })
  if (!saved.ok) {
    return redirectError('save_failed')
  }

  if (saved.id) {
    deps.clearCachedToken?.(saved.id)
  }

  return {
    kind: 'redirect',
    location: buildCallbackRedirectUrl(deps.appPublicUrl, returnHash, {
      google: 'connected',
      email: userInfo.email,
    }),
  }
}
