import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { requireAuth } from '../../shared/auth-middleware.ts'
import { createServiceRoleClient } from '../../shared/supabase-client.ts'
import { handleCors, jsonResponse, errorResponse } from '../../shared/response-helper.ts'
import {
  buildAuthUrl,
  buildRedirectUri,
  clearCachedAccessToken,
  DEFAULT_APP_PUBLIC_URL,
  getGoogleOAuthClientEnv,
  parseConfiguredScopes,
  sanitizeReturnHash,
} from '../_shared/google.ts'
import {
  generateOAuthStateHex,
  handleOAuthCallbackCore,
  type TokenExchangeResult,
  type UserInfoResult,
} from './logic.ts'

const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const OIDC_USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo'
const STATE_TTL_MS = 10 * 60 * 1000

async function exchangeAuthCode(
  code: string,
  redirectUri: string,
): Promise<TokenExchangeResult> {
  try {
    const { clientId, clientSecret } = getGoogleOAuthClientEnv()
    const res = await fetch(OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    })

    const body = (await res.json().catch(() => ({}))) as {
      access_token?: string
      refresh_token?: string
      scope?: string
      error?: string
    }

    if (!res.ok) {
      return { ok: false, errorCode: body?.error || `http_${res.status}` }
    }
    return {
      ok: true,
      accessToken: body.access_token,
      refreshToken: body.refresh_token,
      scope: body.scope || '',
    }
  } catch {
    return { ok: false, errorCode: 'network_error' }
  }
}

async function fetchGoogleUserInfo(accessToken: string): Promise<UserInfoResult> {
  try {
    const res = await fetch(OIDC_USERINFO_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    if (!res.ok) return { ok: false }
    const body = (await res.json().catch(() => ({}))) as {
      sub?: string
      email?: string
      name?: string
    }
    if (!body?.sub || !body?.email) return { ok: false }
    return {
      ok: true,
      sub: String(body.sub),
      email: String(body.email),
      name: body.name ? String(body.name) : undefined,
    }
  } catch {
    return { ok: false }
  }
}

serve(async (req: Request) => {
  const corsRes = handleCors(req)
  if (corsRes) return corsRes

  try {
    const url = new URL(req.url)
    const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim() || ''
    if (!supabaseUrl) {
      return errorResponse('Thiếu cấu hình SUPABASE_URL', 500)
    }
    const redirectUri = buildRedirectUri(supabaseUrl)

    // POST ?action=start -> ADMIN khởi tạo luồng OAuth
    if (req.method === 'POST') {
      const action = url.searchParams.get('action')
      if (action !== 'start') {
        return errorResponse('Action không hợp lệ', 400)
      }

      let authContext
      try {
        authContext = await requireAuth(req)
      } catch (authErr) {
        const msg = authErr instanceof Error ? authErr.message : String(authErr)
        const isForbidden = msg.toLowerCase().includes('forbidden')
        return errorResponse(msg, isForbidden ? 403 : 401)
      }

      const { user, serviceRoleClient } = authContext
      if (user.role !== 'ADMIN') {
        return errorResponse('Forbidden: Admin access required', 403)
      }

      const rawBody = await req.json().catch(() => ({}))
      const body = rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)
        ? (rawBody as Record<string, unknown>)
        : {}
      const safeReturnHash = sanitizeReturnHash(body.returnHash, '#curriculum')

      const { clientId } = getGoogleOAuthClientEnv()
      const scopes = parseConfiguredScopes(Deno.env.get('GOOGLE_OAUTH_SCOPES'))
      const state = generateOAuthStateHex()
      const expiresAt = new Date(Date.now() + STATE_TTL_MS).toISOString()

      const { error: insertErr } = await serviceRoleClient
        .from('google_oauth_states' as any)
        .insert({
          state,
          created_by: user.id,
          return_hash: safeReturnHash,
          expires_at: expiresAt,
        })

      if (insertErr) {
        console.error('[google-oauth] state insert error:', insertErr.code || 'db_error')
        return errorResponse('Không thể tạo phiên kết nối Google', 500)
      }

      const authUrl = buildAuthUrl({
        clientId,
        redirectUri,
        state,
        scopes,
      })

      return jsonResponse({ authUrl, redirectUri }, 200)
    }

    // GET -> Google OAuth callback (không có JWT)
    if (req.method === 'GET') {
      const svc = createServiceRoleClient()
      const appPublicUrl = Deno.env.get('APP_PUBLIC_URL')?.trim() || DEFAULT_APP_PUBLIC_URL

      const result = await handleOAuthCallbackCore(
        {
          state: url.searchParams.get('state'),
          code: url.searchParams.get('code'),
          error: url.searchParams.get('error'),
        },
        {
          appPublicUrl,
          consumeState: async (state) => {
            const { data, error } = await (svc as any).rpc('fn_google_oauth_state_consume', {
              p_state: state,
            })
            if (error) throw new Error(error.code || 'rpc_error')
            const row = (Array.isArray(data) ? data[0] : data) as
              | { created_by?: string; return_hash?: string | null }
              | null
            if (!row?.created_by) return null
            return { created_by: row.created_by, return_hash: row.return_hash ?? null }
          },
          exchangeCode: (code) => exchangeAuthCode(code, redirectUri),
          fetchUserInfo: fetchGoogleUserInfo,
          upsertAccount: async (input) => {
            const { data, error } = await (svc as any).rpc('fn_google_account_upsert', {
              p_sub: input.sub,
              p_email: input.email,
              p_display_name: input.displayName,
              p_scopes: input.scopes,
              p_refresh_token: input.refreshToken,
              p_created_by: input.createdBy,
            })
            if (error) {
              console.error('[google-oauth] upsert error:', error.code || 'rpc_error')
              return { ok: false }
            }
            const row = (Array.isArray(data) ? data[0] : data) as { id?: string } | null
            if (!row?.id) return { ok: false }
            return { ok: true, id: row.id }
          },
          clearCachedToken: (accountId) => clearCachedAccessToken(accountId),
          onErrorCode: (reason) => {
            console.error('[google-oauth] callback error:', reason)
          },
        },
      )

      if (result.kind === 'html') {
        return new Response(result.html, {
          status: result.status,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        })
      }

      return new Response(null, {
        status: 302,
        headers: {
          Location: result.location,
          'Cache-Control': 'no-store',
        },
      })
    }

    return errorResponse('Method Not Allowed', 405)
  } catch (err: unknown) {
    console.error('[google-oauth] error:', err instanceof Error ? err.name : 'UnknownError')
    return errorResponse('Không thể xử lý yêu cầu Google OAuth', 500)
  }
})
