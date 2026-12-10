import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { requireAuth } from '../../shared/auth-middleware.ts'
import { fetchAllRows } from '../../shared/fetch-all-rows.ts'
import { handleCors, jsonResponse, errorResponse } from '../../shared/response-helper.ts'
import {
  buildRedirectUri,
  clearCachedAccessToken,
  exchangeRefreshToken,
} from '../_shared/google.ts'
import {
  canDeleteAccount,
  countSessionsByAccount,
  mapGoogleAccount,
  resolveImportedAccountIdentity,
  validateAccountIdBody,
  validateDeleteQuery,
  type GoogleAccountRow,
} from './logic.ts'

const ACCOUNT_SELECT =
  'id, email, display_name, is_default, status, last_error, last_error_at, created_at'

const OIDC_USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo'
const TOKENINFO_URL = 'https://oauth2.googleapis.com/tokeninfo'
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke'

type ServiceClient = Awaited<ReturnType<typeof requireAuth>>['serviceRoleClient']

async function parseJsonBody(
  req: Request,
): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; response: Response }> {
  try {
    const raw = await req.json()
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, response: errorResponse('Dữ liệu yêu cầu phải là JSON object', 400) }
    }
    return { ok: true, body: raw as Record<string, unknown> }
  } catch {
    return { ok: false, response: errorResponse('Dữ liệu yêu cầu không phải JSON hợp lệ', 400) }
  }
}

async function loadAccountSessionCounts(svc: ServiceClient) {
  const rows = await fetchAllRows<{ google_account_id: string | null; status: string }>(() =>
    svc
      .from('meeting_sessions' as any)
      .select('google_account_id, status')
      .not('google_account_id', 'is', null)
      .order('id', { ascending: true }),
  )
  return countSessionsByAccount(rows)
}

async function revokeTokenBestEffort(refreshToken: string): Promise<void> {
  try {
    await fetch(REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: refreshToken }).toString(),
    })
  } catch {
    // Best effort: bỏ qua nếu mạng lỗi hoặc token đã hết hạn.
  }
}

serve(async (req: Request) => {
  const corsRes = handleCors(req)
  if (corsRes) return corsRes

  try {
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

    const url = new URL(req.url)
    const action = url.searchParams.get('action')
    const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim() || ''
    const redirectUri = supabaseUrl ? buildRedirectUri(supabaseUrl) : ''

    // GET -> { accounts, redirectUri }
    if (req.method === 'GET') {
      const [accountRows, counts] = await Promise.all([
        fetchAllRows<GoogleAccountRow>(() =>
          serviceRoleClient
            .from('google_accounts' as any)
            .select(ACCOUNT_SELECT)
            .order('is_default', { ascending: false })
            .order('created_at', { ascending: true })
            .order('id', { ascending: true }),
        ),
        loadAccountSessionCounts(serviceRoleClient),
      ])

      return jsonResponse({
        accounts: accountRows.map((row) => mapGoogleAccount(row, counts.get(String(row.id)))),
        redirectUri,
      }, 200)
    }

    // PUT ?action=set-default { accountId }
    if (req.method === 'PUT') {
      if (action !== 'set-default') {
        return errorResponse('Action không hợp lệ', 400)
      }

      const parsed = await parseJsonBody(req)
      if (!parsed.ok) return parsed.response

      const validation = validateAccountIdBody(parsed.body)
      if (!validation.ok) return errorResponse(validation.error, 400)
      const { accountId } = validation.data

      const { data: existing, error: findErr } = await serviceRoleClient
        .from('google_accounts' as any)
        .select(ACCOUNT_SELECT)
        .eq('id', accountId)
        .maybeSingle()

      if (findErr) {
        console.error('[google-accounts] find error:', findErr.code || 'db_error')
        return errorResponse('Không thể kiểm tra tài khoản Google', 500)
      }
      if (!existing) {
        return errorResponse('Không tìm thấy tài khoản Google', 404)
      }
      if ((existing as { status?: string }).status !== 'ACTIVE') {
        return errorResponse(
          'Tài khoản cần kết nối lại trước khi đặt làm mặc định',
          409,
          null,
          'GOOGLE_RECONNECT_REQUIRED',
        )
      }

      const { data: ok, error: rpcErr } = await (serviceRoleClient as any).rpc(
        'fn_google_account_set_default',
        { p_id: accountId },
      )
      if (rpcErr) {
        console.error('[google-accounts] set-default rpc error:', rpcErr.code || 'rpc_error')
        return errorResponse('Không thể đặt tài khoản mặc định', 500)
      }
      if (!ok) {
        return errorResponse('Không tìm thấy tài khoản Google', 404)
      }

      const [{ data: updated, error: reloadErr }, counts] = await Promise.all([
        serviceRoleClient
          .from('google_accounts' as any)
          .select(ACCOUNT_SELECT)
          .eq('id', accountId)
          .single(),
        loadAccountSessionCounts(serviceRoleClient),
      ])
      if (reloadErr || !updated) {
        return errorResponse('Đã cập nhật nhưng không tải lại được tài khoản', 500)
      }

      return jsonResponse({
        account: mapGoogleAccount(updated as unknown as GoogleAccountRow, counts.get(accountId)),
      }, 200)
    }

    // DELETE ?action=delete&accountId=...&force=true|false
    if (req.method === 'DELETE') {
      if (action !== 'delete') {
        return errorResponse('Action không hợp lệ', 400)
      }

      const validation = validateDeleteQuery(
        url.searchParams.get('accountId'),
        url.searchParams.get('force'),
      )
      if (!validation.ok) return errorResponse(validation.error, 400)
      const { accountId, force } = validation.data

      const [allAccounts, counts] = await Promise.all([
        fetchAllRows<GoogleAccountRow>(() =>
          serviceRoleClient
            .from('google_accounts' as any)
            .select(ACCOUNT_SELECT)
            .order('id', { ascending: true }),
        ),
        loadAccountSessionCounts(serviceRoleClient),
      ])

      const target = allAccounts.find((a) => String(a.id) === accountId)
      if (!target) {
        return errorResponse('Không tìm thấy tài khoản Google', 404)
      }

      const accountCounts = counts.get(accountId) || { pending: 0, total: 0 }
      const check = canDeleteAccount({
        isDefault: Boolean(target.is_default),
        totalAccounts: allAccounts.length,
        pendingSessions: accountCounts.pending,
        force,
      })
      if (!check.ok) {
        return errorResponse(check.error, check.status, check.details || null, check.code)
      }

      // Đọc refresh token trước khi xoá để revoke best effort.
      const { data: tokData } = await (serviceRoleClient as any)
        .rpc('fn_google_account_token', { p_id: accountId })
        .catch(() => ({ data: null }))
      const tokRow = (Array.isArray(tokData) ? tokData[0] : tokData) as
        | { refresh_token?: string }
        | null

      const { data: deleted, error: delErr } = await (serviceRoleClient as any).rpc(
        'fn_google_account_delete',
        { p_id: accountId },
      )
      if (delErr) {
        console.error('[google-accounts] delete rpc error:', delErr.code || 'rpc_error')
        return errorResponse('Không thể xoá tài khoản Google', 500)
      }
      if (!deleted) {
        return errorResponse('Không tìm thấy tài khoản Google', 404)
      }

      clearCachedAccessToken(accountId)
      if (tokRow?.refresh_token) {
        await revokeTokenBestEffort(tokRow.refresh_token)
      }

      return jsonResponse({ ok: true }, 200)
    }

    // POST ?action=import-env
    if (req.method === 'POST') {
      if (action !== 'import-env') {
        return errorResponse('Action không hợp lệ', 400)
      }

      const envRefreshToken = Deno.env.get('GOOGLE_REFRESH_TOKEN')?.trim() || ''
      if (!envRefreshToken) {
        return errorResponse(
          'Không có GOOGLE_REFRESH_TOKEN trong biến môi trường',
          400,
          null,
          'MISSING_ENV_TOKEN',
        )
      }

      let accessToken: string
      let tokenScope = ''
      try {
        const refreshed = await exchangeRefreshToken(envRefreshToken)
        accessToken = refreshed.accessToken
        tokenScope = refreshed.scope || ''
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'refresh_failed'
        return errorResponse(`Không thể đổi token từ biến môi trường: ${msg}`, 502)
      }

      let userinfo: { sub?: string; email?: string; name?: string } | null = null
      try {
        const uiRes = await fetch(OIDC_USERINFO_URL, {
          headers: { Authorization: `Bearer ${accessToken}` },
        })
        if (uiRes.ok) {
          userinfo = (await uiRes.json().catch(() => null)) as {
            sub?: string
            email?: string
            name?: string
          } | null
        }
      } catch {
        userinfo = null
      }

      let tokeninfo: { sub?: string; email?: string; scope?: string } | null = null
      if (!userinfo?.sub || !userinfo?.email) {
        try {
          const tiRes = await fetch(
            `${TOKENINFO_URL}?access_token=${encodeURIComponent(accessToken)}`,
          )
          if (tiRes.ok) {
            tokeninfo = (await tiRes.json().catch(() => null)) as {
              sub?: string
              email?: string
              scope?: string
            } | null
          }
        } catch {
          tokeninfo = null
        }
      }

      const identity = resolveImportedAccountIdentity({
        userinfo,
        tokeninfo,
        tokenScope,
      })

      const { data: upsertData, error: upsertErr } = await (serviceRoleClient as any).rpc(
        'fn_google_account_upsert',
        {
          p_sub: identity.sub,
          p_email: identity.email,
          p_display_name: identity.displayName,
          p_scopes: identity.scopes,
          p_refresh_token: envRefreshToken,
          p_created_by: user.id,
        },
      )
      const upsertRow = (Array.isArray(upsertData) ? upsertData[0] : upsertData) as
        | { id?: string; created?: boolean }
        | null
      if (upsertErr || !upsertRow?.id) {
        console.error('[google-accounts] import-env upsert error:', upsertErr?.code || 'rpc_error')
        return errorResponse('Không thể lưu tài khoản Google từ env', 500)
      }

      const accountId = upsertRow.id
      const created = Boolean(upsertRow.created)

      // Đặt làm mặc định nếu chưa có tài khoản mặc định nào (fn_google_account_upsert đã xử lý khi tạo mới).
      const { data: existingDefault } = await serviceRoleClient
        .from('google_accounts' as any)
        .select('id')
        .eq('is_default', true)
        .maybeSingle()
      if (!existingDefault) {
        await (serviceRoleClient as any).rpc('fn_google_account_set_default', {
          p_id: accountId,
        })
      }

      // Gán cho mọi meeting_sessions chưa có google_account_id (idempotent).
      const { data: assignedRows, error: assignErr } = await serviceRoleClient
        .from('meeting_sessions' as any)
        .update({ google_account_id: accountId })
        .is('google_account_id', null)
        .select('id')

      if (assignErr) {
        console.error('[google-accounts] assign sessions error:', assignErr.code || 'db_error')
        return errorResponse('Đã lưu tài khoản nhưng không gán được phòng cũ', 500)
      }

      clearCachedAccessToken(accountId)

      const [{ data: savedAcc }, counts] = await Promise.all([
        serviceRoleClient
          .from('google_accounts' as any)
          .select(ACCOUNT_SELECT)
          .eq('id', accountId)
          .single(),
        loadAccountSessionCounts(serviceRoleClient),
      ])

      return jsonResponse({
        account: savedAcc
          ? mapGoogleAccount(savedAcc as unknown as GoogleAccountRow, counts.get(accountId))
          : { id: accountId, email: identity.email },
        created,
        assignedSessions: Array.isArray(assignedRows) ? assignedRows.length : 0,
      }, 200)
    }

    return errorResponse('Method Not Allowed', 405)
  } catch (err: unknown) {
    console.error('[google-accounts] internal error:', err instanceof Error ? err.name : 'UnknownError')
    return errorResponse('Đã xảy ra lỗi máy chủ nội bộ', 500)
  }
})
