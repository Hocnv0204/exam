import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { requireAuth } from '../../shared/auth-middleware.ts'
import { fetchAllRows } from '../../shared/fetch-all-rows.ts'
import { handleCors, jsonResponse, errorResponse } from '../../shared/response-helper.ts'
import { zaloCall, ZaloDeliveryError } from '../../shared/zalo.ts'
import { getZaloBotCredentials, zaloWebhookUrl, ZALO_BOT_MAX_GROUPS } from '../../shared/zalo-bots.ts'
import {
  countGroupsByBot,
  generateWebhookSecret,
  mapBot,
  parseZaloGetMe,
  validateAddBotBody,
  validateBotIdBody,
  validateDeleteQuery,
  validateSetActiveBody,
  type ZaloBotRow,
  type ZaloConfigBotRow,
} from './logic.ts'

const BOT_SELECT =
  'id, zalo_bot_id, display_name, account_name, is_active, last_error, last_error_at, created_at'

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

async function loadBotGroupCount(svc: ServiceClient, botId: string): Promise<number> {
  const rows = await fetchAllRows<ZaloConfigBotRow>(() =>
    svc
      .from('zalo_configs' as any)
      .select('bot_id, chat_id')
      .eq('bot_id', botId)
      .order('id', { ascending: true }),
  )
  return countGroupsByBot(rows).get(botId) ?? 0
}

function safeZaloErrorMessage(err: unknown, fallback: string): string {
  const raw = err instanceof ZaloDeliveryError ? err.message : fallback
  return raw.slice(0, 300)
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

    // GET -> { maxGroups, bots }
    if (req.method === 'GET') {
      const [botRows, configRows] = await Promise.all([
        fetchAllRows<ZaloBotRow>(() =>
          serviceRoleClient
            .from('zalo_bots' as any)
            .select(BOT_SELECT)
            .order('created_at', { ascending: true })
            .order('id', { ascending: true }),
        ),
        fetchAllRows<ZaloConfigBotRow>(() =>
          serviceRoleClient
            .from('zalo_configs' as any)
            .select('bot_id, chat_id')
            .not('bot_id', 'is', null)
            .order('id', { ascending: true }),
        ),
      ])

      const counts = countGroupsByBot(configRows)
      return jsonResponse({
        maxGroups: ZALO_BOT_MAX_GROUPS,
        bots: botRows.map((row) => mapBot(row, counts.get(String(row.id)) ?? 0)),
      }, 200)
    }

    // POST ?action=add | reset-webhook
    if (req.method === 'POST') {
      if (action !== 'add' && action !== 'reset-webhook') {
        return errorResponse('Action không hợp lệ', 400)
      }

      const parsed = await parseJsonBody(req)
      if (!parsed.ok) return parsed.response

      const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim() || ''
      if (!supabaseUrl) {
        return errorResponse('Thiếu cấu hình SUPABASE_URL', 500)
      }

      if (action === 'add') {
        const validation = validateAddBotBody(parsed.body)
        if (!validation.ok) {
          return errorResponse(validation.error, 400)
        }
        const { token } = validation.data

        let meInfo
        try {
          const rawMe = await zaloCall('getMe', {}, token)
          meInfo = parseZaloGetMe(rawMe)
        } catch {
          meInfo = null
        }
        if (!meInfo) {
          return errorResponse('Token không hợp lệ hoặc bot bị khoá', 400)
        }

        const webhookSecret = generateWebhookSecret()
        const { data: upsertData, error: upsertErr } = await (serviceRoleClient as any).rpc(
          'fn_zalo_bot_upsert',
          {
            p_zalo_bot_id: meInfo.zaloBotId,
            p_display_name: meInfo.displayName,
            p_account_name: meInfo.accountName,
            p_token: token,
            p_webhook_secret: webhookSecret,
            p_created_by: user.id,
          },
        )

        const upsertRow = (Array.isArray(upsertData) ? upsertData[0] : upsertData) as
          | { id?: string; created?: boolean }
          | null
        if (upsertErr || !upsertRow?.id) {
          console.error('[zalo-bots] fn_zalo_bot_upsert error:', upsertErr?.code || 'rpc_error')
          return errorResponse('Không thể lưu bot Zalo', 500)
        }

        const botId = upsertRow.id
        const created = Boolean(upsertRow.created)
        let webhookOk = true

        try {
          await zaloCall(
            'setWebhook',
            { url: zaloWebhookUrl(supabaseUrl, botId), secret_token: webhookSecret },
            token,
          )
        } catch (hookErr) {
          webhookOk = false
          const errMsg = safeZaloErrorMessage(hookErr, 'Không thể đăng ký webhook Zalo')
          await serviceRoleClient
            .from('zalo_bots' as any)
            .update({
              last_error: errMsg,
              last_error_at: new Date().toISOString(),
            })
            .eq('id', botId)
        }

        const [{ data: savedBot, error: loadErr }, groupCount] = await Promise.all([
          serviceRoleClient
            .from('zalo_bots' as any)
            .select(BOT_SELECT)
            .eq('id', botId)
            .single(),
          loadBotGroupCount(serviceRoleClient, botId),
        ])

        if (loadErr || !savedBot) {
          console.error('[zalo-bots] load saved bot error:', loadErr?.code || 'db_error')
          return errorResponse('Đã lưu nhưng không tải lại được thông tin bot', 500)
        }

        return jsonResponse({
          bot: mapBot(savedBot as unknown as ZaloBotRow, groupCount),
          created,
          webhookOk,
        }, 200)
      }

      // action === 'reset-webhook'
      const validation = validateBotIdBody(parsed.body)
      if (!validation.ok) {
        return errorResponse(validation.error, 400)
      }
      const { botId } = validation.data

      const creds = await getZaloBotCredentials(serviceRoleClient, botId)
      if (!creds) {
        return errorResponse('Không tìm thấy bot Zalo', 404)
      }

      try {
        await zaloCall(
          'setWebhook',
          { url: zaloWebhookUrl(supabaseUrl, botId), secret_token: creds.webhookSecret },
          creds.token,
        )
      } catch (hookErr) {
        const errMsg = safeZaloErrorMessage(hookErr, 'Không thể đăng ký webhook Zalo')
        await serviceRoleClient
          .from('zalo_bots' as any)
          .update({
            last_error: errMsg,
            last_error_at: new Date().toISOString(),
          })
          .eq('id', botId)
        return jsonResponse({ webhookOk: false }, 200)
      }

      const { error: clearErr } = await serviceRoleClient
        .from('zalo_bots' as any)
        .update({ last_error: null, last_error_at: null })
        .eq('id', botId)
      if (clearErr) {
        console.error('[zalo-bots] clear last_error error:', clearErr.code || 'db_error')
      }

      return jsonResponse({ webhookOk: true }, 200)
    }

    // PUT ?action=set-active
    if (req.method === 'PUT') {
      if (action !== 'set-active') {
        return errorResponse('Action không hợp lệ', 400)
      }

      const parsed = await parseJsonBody(req)
      if (!parsed.ok) return parsed.response

      const validation = validateSetActiveBody(parsed.body)
      if (!validation.ok) {
        return errorResponse(validation.error, 400)
      }
      const { botId, isActive } = validation.data

      const { data: updatedRow, error: updateErr } = await serviceRoleClient
        .from('zalo_bots' as any)
        .update({ is_active: isActive })
        .eq('id', botId)
        .select(BOT_SELECT)
        .maybeSingle()

      if (updateErr) {
        console.error('[zalo-bots] set-active error:', updateErr.code || 'db_error')
        return errorResponse('Không thể cập nhật trạng thái bot Zalo', 500)
      }
      if (!updatedRow) {
        return errorResponse('Không tìm thấy bot Zalo', 404)
      }

      const groupCount = await loadBotGroupCount(serviceRoleClient, botId)
      return jsonResponse(mapBot(updatedRow as unknown as ZaloBotRow, groupCount), 200)
    }

    // DELETE ?action=delete&botId=...&force=true|false
    if (req.method === 'DELETE') {
      if (action !== 'delete') {
        return errorResponse('Action không hợp lệ', 400)
      }

      const validation = validateDeleteQuery(
        url.searchParams.get('botId'),
        url.searchParams.get('force'),
      )
      if (!validation.ok) {
        return errorResponse(validation.error, 400)
      }
      const { botId, force } = validation.data

      const { data: existingBot, error: findErr } = await serviceRoleClient
        .from('zalo_bots' as any)
        .select('id')
        .eq('id', botId)
        .maybeSingle()

      if (findErr) {
        console.error('[zalo-bots] delete check bot error:', findErr.code || 'db_error')
        return errorResponse('Không thể kiểm tra thông tin bot Zalo', 500)
      }
      if (!existingBot) {
        return errorResponse('Không tìm thấy bot Zalo', 404)
      }

      const groupCount = await loadBotGroupCount(serviceRoleClient, botId)
      if (groupCount > 0 && !force) {
        return errorResponse(
          `Bot đang được liên kết với ${groupCount} nhóm Zalo`,
          409,
          { groupCount },
        )
      }

      // Đọc credential trước khi xoá bot/secret để gọi deleteWebhook (best effort).
      const creds = await getZaloBotCredentials(serviceRoleClient, botId).catch(() => null)

      if (force) {
        const { error: delCfgErr } = await serviceRoleClient
          .from('zalo_configs' as any)
          .delete()
          .eq('bot_id', botId)
        if (delCfgErr) {
          console.error('[zalo-bots] delete zalo_configs error:', delCfgErr.code || 'db_error')
          return errorResponse('Không thể huỷ liên kết các nhóm của bot', 500)
        }
      }

      if (creds?.token) {
        try {
          await zaloCall('deleteWebhook', {}, creds.token)
        } catch {
          // Best effort: vẫn tiếp tục xoá bot nếu Zalo trả lỗi hoặc token đã hết hiệu lực.
        }
      }

      const { data: deleted, error: delErr } = await (serviceRoleClient as any).rpc(
        'fn_zalo_bot_delete',
        { p_bot_id: botId },
      )
      if (delErr) {
        console.error('[zalo-bots] fn_zalo_bot_delete error:', delErr.code || 'rpc_error')
        return errorResponse('Không thể xoá bot Zalo', 500)
      }
      if (!deleted) {
        return errorResponse('Không tìm thấy bot Zalo', 404)
      }

      return jsonResponse({ ok: true }, 200)
    }

    return errorResponse('Method Not Allowed', 405)
  } catch (err) {
    console.error('[zalo-bots] internal error:', err instanceof Error ? err.name : 'UnknownError')
    return errorResponse('Đã xảy ra lỗi máy chủ nội bộ', 500)
  }
})
