import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { requireAuth } from '../../shared/auth-middleware.ts'
import { handleCors, jsonResponse, errorResponse } from '../../shared/response-helper.ts'
import { sendZaloMessage, ZaloDeliveryError } from '../../shared/zalo.ts'
import { getZaloBotCredentials } from '../../shared/zalo-bots.ts'
import {
  generateLinkCode,
  isUuid,
  mapConfig,
  mapSlot,
  validateScheduleSlots,
  validateSettingsPatch,
} from './logic.ts'

const CONFIG_SELECT =
  'chat_title, is_enabled, remind_homework, remind_schedule, notify_new_homework, notify_meet_created, last_error, last_error_at, updated_at, bot_id, zalo_bots(id, display_name, account_name, is_active)'

const LINK_CODE_TTL_MS = 15 * 60 * 1000
const MAX_CODE_INSERT_ATTEMPTS = 5

type ServiceClient = Awaited<ReturnType<typeof requireAuth>>['serviceRoleClient']

async function ensureClassExists(
  serviceRoleClient: ServiceClient,
  classId: unknown,
): Promise<{ ok: true; cls: { id: string; name: string } } | { ok: false; response: Response }> {
  if (!isUuid(classId)) {
    return { ok: false, response: errorResponse('classId không phải UUID hợp lệ', 400) }
  }

  const { data: cls, error } = await serviceRoleClient
    .from('classes')
    .select('id, name')
    .eq('id', classId)
    .maybeSingle()

  if (error) {
    console.error('[class-zalo] check class error:', error)
    return { ok: false, response: errorResponse('Không thể kiểm tra thông tin lớp học', 500) }
  }
  if (!cls) {
    return { ok: false, response: errorResponse('Không tìm thấy lớp học', 404) }
  }

  return { ok: true, cls: cls as { id: string; name: string } }
}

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

    // GET ?classId=...
    if (req.method === 'GET') {
      const classCheck = await ensureClassExists(serviceRoleClient, url.searchParams.get('classId'))
      if (!classCheck.ok) return classCheck.response
      const classId = classCheck.cls.id

      const nowIso = new Date().toISOString()
      const [configRes, codeRes, slotsRes] = await Promise.all([
        serviceRoleClient
          .from('zalo_configs')
          .select(CONFIG_SELECT)
          .eq('class_id', classId)
          .maybeSingle(),
        serviceRoleClient
          .from('zalo_link_codes')
          .select('code, expires_at')
          .eq('class_id', classId)
          .is('used_at', null)
          .gt('expires_at', nowIso)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        serviceRoleClient
          .from('class_schedule_slots')
          .select('id, weekday, start_time, end_time, note')
          .eq('class_id', classId)
          .order('weekday', { ascending: true })
          .order('start_time', { ascending: true }),
      ])

      if (configRes.error || codeRes.error || slotsRes.error) {
        console.error('[class-zalo] GET query error:', configRes.error || codeRes.error || slotsRes.error)
        return errorResponse('Không thể tải cấu hình Zalo của lớp', 500)
      }

      // Có ít nhất 1 bot đang bật (bot quản lý trong bảng zalo_bots, token ở Vault).
      const { count: activeBots, error: botErr } = await serviceRoleClient
        .from('zalo_bots').select('id', { count: 'exact', head: true }).eq('is_active', true)
      if (botErr) {
        console.error('[class-zalo] GET bot count error:', botErr)
        return errorResponse('Không thể tải cấu hình Zalo của lớp', 500)
      }
      const botConfigured = (activeBots || 0) > 0
      return jsonResponse({
        botConfigured,
        config: mapConfig(configRes.data as Record<string, unknown> | null),
        pendingCode: codeRes.data
          ? { code: codeRes.data.code, expiresAt: codeRes.data.expires_at }
          : null,
        schedule: (slotsRes.data || []).map((row) => mapSlot(row as Record<string, unknown>)),
      }, 200)
    }

    // POST ?action=create-link-code | send-test
    if (req.method === 'POST') {
      if (action !== 'create-link-code' && action !== 'send-test') {
        return errorResponse('Action không hợp lệ', 400)
      }

      const parsed = await parseJsonBody(req)
      if (!parsed.ok) return parsed.response
      const classCheck = await ensureClassExists(serviceRoleClient, parsed.body.classId)
      if (!classCheck.ok) return classCheck.response
      const { id: classId, name: className } = classCheck.cls

      if (action === 'create-link-code') {
        const { error: delErr } = await serviceRoleClient
          .from('zalo_link_codes')
          .delete()
          .eq('class_id', classId)
          .is('used_at', null)

        if (delErr) {
          console.error('[class-zalo] delete old link codes error:', delErr)
          return errorResponse('Không thể tạo mã liên kết mới', 500)
        }

        const expiresAt = new Date(Date.now() + LINK_CODE_TTL_MS).toISOString()
        for (let attempt = 0; attempt < MAX_CODE_INSERT_ATTEMPTS; attempt += 1) {
          const code = generateLinkCode()
          const { data: inserted, error: insertErr } = await serviceRoleClient
            .from('zalo_link_codes')
            .insert({
              code,
              class_id: classId,
              created_by: user.id,
              expires_at: expiresAt,
            })
            .select('code, expires_at')
            .single()

          if (!insertErr && inserted) {
            return jsonResponse({ code: inserted.code, expiresAt: inserted.expires_at }, 200)
          }
          if (insertErr?.code === '23505') {
            continue
          }
          console.error('[class-zalo] insert link code error:', insertErr)
          return errorResponse('Không thể tạo mã liên kết mới', 500)
        }

        return errorResponse('Không thể sinh mã liên kết duy nhất, vui lòng thử lại', 500)
      }

      // action === 'send-test'
      const { data: configRow, error: cfgErr } = await serviceRoleClient
        .from('zalo_configs')
        .select('chat_id, bot_id')
        .eq('class_id', classId)
        .maybeSingle()

      if (cfgErr) {
        console.error('[class-zalo] send-test load config error:', cfgErr)
        return errorResponse('Không thể kiểm tra liên kết Zalo', 500)
      }
      if (!configRow) {
        return errorResponse('Lớp chưa liên kết nhóm Zalo', 404)
      }

      const creds = configRow.bot_id ? await getZaloBotCredentials(serviceRoleClient, configRow.bot_id) : null
      if (!creds || !creds.isActive) {
        return errorResponse('Bot của nhóm đang tắt hoặc đã bị xoá — bật lại trong Quản lý bot Zalo hoặc /link lại', 409)
      }

      const testText =
        `✅ Bot Zalo đã kết nối với lớp ${className}. Bot sẽ nhắc bài tập đến hạn và lịch học tại đây.`

      try {
        await sendZaloMessage(configRow.chat_id, testText, { token: creds.token })
      } catch (sendErr) {
        if (sendErr instanceof ZaloDeliveryError) {
          await serviceRoleClient
            .from('zalo_configs')
            .update({
              last_error: sendErr.message.slice(0, 300),
              last_error_at: new Date().toISOString(),
            })
            .eq('class_id', classId)

          return errorResponse('Không gửi được tin Zalo (kiểm tra bot còn trong nhóm)', 502)
        }
        throw sendErr
      }

      await serviceRoleClient
        .from('zalo_configs')
        .update({ last_error: null, last_error_at: null })
        .eq('class_id', classId)

      return jsonResponse({ sent: true }, 200)
    }

    // PUT ?action=update-settings | set-schedule
    if (req.method === 'PUT') {
      if (action !== 'update-settings' && action !== 'set-schedule') {
        return errorResponse('Action không hợp lệ', 400)
      }

      const parsed = await parseJsonBody(req)
      if (!parsed.ok) return parsed.response
      const classCheck = await ensureClassExists(serviceRoleClient, parsed.body.classId)
      if (!classCheck.ok) return classCheck.response
      const classId = classCheck.cls.id

      if (action === 'update-settings') {
        const validation = validateSettingsPatch(parsed.body)
        if (!validation.ok) {
          return errorResponse(validation.error, 400)
        }

        const dbPatch: Record<string, boolean> = {}
        if (validation.patch.isEnabled !== undefined) dbPatch.is_enabled = validation.patch.isEnabled
        if (validation.patch.remindHomework !== undefined) dbPatch.remind_homework = validation.patch.remindHomework
        if (validation.patch.remindSchedule !== undefined) dbPatch.remind_schedule = validation.patch.remindSchedule
        if (validation.patch.notifyNewHomework !== undefined) dbPatch.notify_new_homework = validation.patch.notifyNewHomework
        if (validation.patch.notifyMeetCreated !== undefined) dbPatch.notify_meet_created = validation.patch.notifyMeetCreated

        const { data: updatedRow, error: updateErr } = await serviceRoleClient
          .from('zalo_configs')
          .update(dbPatch)
          .eq('class_id', classId)
          .select(CONFIG_SELECT)
          .maybeSingle()

        if (updateErr) {
          console.error('[class-zalo] update-settings error:', updateErr)
          return errorResponse('Không thể cập nhật cài đặt Zalo', 500)
        }
        if (!updatedRow) {
          return errorResponse('Lớp chưa liên kết nhóm Zalo', 404)
        }

        return jsonResponse(mapConfig(updatedRow as Record<string, unknown>), 200)
      }

      // action === 'set-schedule'
      const validation = validateScheduleSlots(parsed.body.slots)
      if (!validation.ok) {
        return errorResponse(validation.error, 400)
      }

      const { error: delErr } = await serviceRoleClient
        .from('class_schedule_slots')
        .delete()
        .eq('class_id', classId)

      if (delErr) {
        console.error('[class-zalo] set-schedule delete error:', delErr)
        return errorResponse('Không thể cập nhật lịch học', 500)
      }

      if (validation.slots.length === 0) {
        return jsonResponse([], 200)
      }

      const rowsToInsert = validation.slots.map((slot) => ({
        class_id: classId,
        weekday: slot.weekday,
        start_time: slot.startTime,
        end_time: slot.endTime,
        note: slot.note,
      }))

      const { error: insertErr } = await serviceRoleClient
        .from('class_schedule_slots')
        .insert(rowsToInsert)

      if (insertErr) {
        console.error('[class-zalo] set-schedule insert error:', insertErr)
        return errorResponse('Không thể lưu lịch học mới', 500)
      }

      const { data: savedRows, error: selectErr } = await serviceRoleClient
        .from('class_schedule_slots')
        .select('id, weekday, start_time, end_time, note')
        .eq('class_id', classId)
        .order('weekday', { ascending: true })
        .order('start_time', { ascending: true })

      if (selectErr) {
        console.error('[class-zalo] set-schedule select error:', selectErr)
        return errorResponse('Đã lưu nhưng không tải lại được lịch học', 500)
      }

      return jsonResponse((savedRows || []).map((row) => mapSlot(row as Record<string, unknown>)), 200)
    }

    // DELETE ?action=unlink&classId=...
    if (req.method === 'DELETE') {
      if (action !== 'unlink') {
        return errorResponse('Action không hợp lệ', 400)
      }

      const classCheck = await ensureClassExists(serviceRoleClient, url.searchParams.get('classId'))
      if (!classCheck.ok) return classCheck.response
      const classId = classCheck.cls.id

      const { error: delErr } = await serviceRoleClient
        .from('zalo_configs')
        .delete()
        .eq('class_id', classId)

      if (delErr) {
        console.error('[class-zalo] unlink error:', delErr)
        return errorResponse('Không thể huỷ liên kết nhóm Zalo', 500)
      }

      return jsonResponse({ ok: true }, 200)
    }

    return errorResponse('Method Not Allowed', 405)
  } catch (err) {
    console.error('[class-zalo] internal error:', err)
    return errorResponse('Đã xảy ra lỗi máy chủ nội bộ', 500)
  }
})
