import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { requireAdmin, requireAuth } from '../../shared/auth-middleware.ts'
import { scheduleMeetZalo } from './zalo-notify.ts'
import { createServiceRoleClient } from '../../shared/supabase-client.ts'
import { handleCors, jsonResponse, errorResponse } from '../_shared/cors.ts'
import {
  getAccessTokenForAccount,
  getDefaultAccount,
  GoogleAuthError,
  meetApiFetch,
} from '../_shared/google.ts'

interface SpaceResponse {
  name?: string // "spaces/xxxx" (khóa map Meet API)
  meetingUri?: string
  meetingCode?: string
  config?: unknown
}

async function loadSessionGoogleAccount(
  svc: ReturnType<typeof createServiceRoleClient>,
  googleAccountId: string | null | undefined,
): Promise<{ id: string; email: string } | null> {
  if (!googleAccountId) return null
  const { data } = await svc
    .from('google_accounts' as any)
    .select('id, email')
    .eq('id', googleAccountId)
    .maybeSingle()
  if (!data) return null
  return { id: String((data as { id: string }).id), email: String((data as { email: string }).email) }
}

serve(async (req: Request) => {
  const corsRes = handleCors(req)
  if (corsRes) return corsRes

  try {
    // GET ?lessonId=... : trả về session mới nhất + recordings của bài học.
    // Frontend dùng để render 3 scenarios (chưa có / chờ video / hoàn tất).
    if (req.method === 'GET') {
      const { user } = await requireAuth(req)
      if (user.role !== 'ADMIN') {
        return errorResponse('Forbidden: Only admins can view meeting sessions', 403)
      }
      const lessonId = new URL(req.url).searchParams.get('lessonId') || new URL(req.url).searchParams.get('lesson_id')
      if (!lessonId) return errorResponse('Missing lessonId query param', 400)

      const svc = createServiceRoleClient()
      const { data: session, error: sessErr } = await svc
        .from('meeting_sessions')
        .select('*')
        .eq('lesson_id', lessonId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (sessErr) return errorResponse(sessErr.message, 500)
      if (!session) return jsonResponse({ session: null, recordings: [] })

      const sessObj = session as Record<string, unknown> & { id: string; google_account_id?: string | null }
      const [{ data: recordings }, googleAccount] = await Promise.all([
        svc
          .from('meeting_recordings')
          .select('*')
          .eq('session_id', sessObj.id)
          .order('end_time', { ascending: false }),
        loadSessionGoogleAccount(svc, sessObj.google_account_id),
      ])
      return jsonResponse({
        session: { ...sessObj, googleAccount },
        recordings: recordings || [],
      })
    }

    if (req.method !== 'POST') {
      return errorResponse('Method not allowed', 405)
    }

    // 1-2. Xác thực JWT, chặn request nếu role không phải Admin.
    const { user, serviceRoleClient } = await requireAdmin(req)

    // 3. Parse body { lesson_id, title, googleAccountId } (chấp nhận cả camelCase từ FE).
    const body = await req.json().catch(() => ({}))
    const lessonId: string | undefined = body.lesson_id || body.lessonId
    const title: string | undefined = body.title
    const requestedAccountId: string | undefined = body.googleAccountId || body.google_account_id
    if (!lessonId) return errorResponse('Missing lesson_id', 400)

    // Idempotent: bài học đã có session PENDING/READY thì trả về luôn,
    // tránh tạo nhiều Space rác trên Google.
    const { data: existing } = await serviceRoleClient
      .from('meeting_sessions')
      .select('*')
      .eq('lesson_id', lessonId)
      .in('status', ['PENDING', 'READY'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (existing) {
      const existingRow = existing as { id: string; meeting_uri: string; google_account_id?: string | null }
      const googleAccount = await loadSessionGoogleAccount(serviceRoleClient, existingRow.google_account_id)
      return jsonResponse({
        meeting_uri: existingRow.meeting_uri,
        meetingUri: existingRow.meeting_uri,
        session_id: existingRow.id,
        sessionId: existingRow.id,
        reused: true,
        googleAccount,
      })
    }

    // Đảm bảo lesson tồn tại để lấy title fallback.
    const { data: lesson } = await serviceRoleClient
      .from('lessons')
      .select('id, title')
      .eq('id', lessonId)
      .maybeSingle()
    if (!lesson) return errorResponse('Lesson not found', 404)

    // 4. Chọn tài khoản Google & lấy access token.
    let targetAccount: { id: string; email: string }
    let accessToken: string
    try {
      if (requestedAccountId) {
        const { data: acc, error: accErr } = await serviceRoleClient
          .from('google_accounts' as any)
          .select('id, email, status')
          .eq('id', requestedAccountId)
          .maybeSingle()
        if (accErr) {
          return errorResponse(`Không thể kiểm tra tài khoản Google: ${accErr.message}`, 500)
        }
        if (!acc) {
          return errorResponse('Chưa kết nối tài khoản Google đã chọn', 409, null, 'NO_GOOGLE_ACCOUNT')
        }
        const accRow = acc as { id: string; email: string; status: string }
        if (accRow.status !== 'ACTIVE') {
          return errorResponse(
            `Tài khoản ${accRow.email} cần kết nối lại`,
            409,
            null,
            'GOOGLE_RECONNECT_REQUIRED',
          )
        }
        targetAccount = { id: accRow.id, email: accRow.email }
      } else {
        targetAccount = await getDefaultAccount(serviceRoleClient)
      }
      accessToken = await getAccessTokenForAccount(serviceRoleClient, targetAccount.id)
    } catch (e) {
      if (e instanceof GoogleAuthError) {
        if (e.code === 'NO_GOOGLE_ACCOUNT') {
          return errorResponse('Chưa kết nối tài khoản Google', 409, null, 'NO_GOOGLE_ACCOUNT')
        }
        if (e.code === 'GOOGLE_RECONNECT_REQUIRED') {
          return errorResponse(
            e.email ? `Tài khoản ${e.email} cần kết nối lại` : 'Tài khoản Google cần kết nối lại',
            409,
            null,
            'GOOGLE_RECONNECT_REQUIRED',
          )
        }
      }
      return errorResponse(`Google auth failed: ${(e as Error).message}`, 502)
    }

    // 5. Tạo Space: POST https://meet.googleapis.com/v2/spaces
    let space: SpaceResponse
    try {
      space = (await meetApiFetch('/v2/spaces', accessToken, {
        method: 'POST',
        body: JSON.stringify({ config: { accessType: 'TRUSTED' } }),
      })) as SpaceResponse
    } catch (e) {
      return errorResponse(`Create Meet space failed: ${(e as Error).message}`, 502)
    }
    if (!space?.name || !space?.meetingUri) {
      return errorResponse(`Create Meet space returned invalid payload: ${JSON.stringify(space)}`, 502)
    }

    // 6. Insert vào meeting_sessions (gán lesson_id + google_account_id).
    const { data: session, error: insertErr } = await serviceRoleClient
      .from('meeting_sessions')
      .insert({
        lesson_id: lessonId,
        space_name: space.name,
        meeting_uri: space.meetingUri,
        meeting_code: space.meetingCode || null,
        title: title || (lesson as { title: string }).title || null,
        created_by: user.id,
        google_account_id: targetAccount.id,
        status: 'PENDING',
      })
      .select()
      .single()
    if (insertErr) return errorResponse(insertErr.message, 500)

    // 7. Trả về link cho FE mở tab mới sang Meet.
    const row = session as { id: string; meeting_uri: string; lesson_id: string }
    scheduleMeetZalo(serviceRoleClient, row)
    return jsonResponse({
      meeting_uri: row.meeting_uri,
      meetingUri: row.meeting_uri,
      session_id: row.id,
      sessionId: row.id,
      googleAccount: { id: targetAccount.id, email: targetAccount.email },
    })
  } catch (err: unknown) {
    const error = err as Error
    const status = /forbidden|admin/i.test(error.message) ? 403 : 401
    return errorResponse(error.message || 'Unauthorized', status)
  }
})
