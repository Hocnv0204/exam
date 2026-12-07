import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createServiceRoleClient } from '../../shared/supabase-client.ts'
import { handleCors, jsonResponse, errorResponse } from '../../shared/response-helper.ts'
import { fetchAllRows } from '../../shared/fetch-all-rows.ts'
import { sendZaloMessage, constantTimeEqual, ZaloDeliveryError } from '../../shared/zalo.ts'
import { getZaloBotCredentials, isUuid } from '../../shared/zalo-bots.ts'
import { buildManualHomeworkReminders, buildScheduleText, homeworkWindow, nextScheduleOccurrence } from '../zalo-reminders/logic.ts'
import {
  parseZaloCommand,
  extractZaloTextEvent,
  buildMissedReportText,
  buildHelpText,
  buildUnlinkedGuideText,
  formatLinkResultMessage,
  isGroupAdmin,
  buildNotAdminText,
  type ReportHomework,
  type ReportStudent,
  type ReportSubmission,
} from './logic.ts'

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000

function getHeader(req: Request, name: string): string | null {
  return req.headers.get(name) ?? req.headers.get(name.toLowerCase()) ?? null
}

async function safeSendZalo(chatId: string, text: string, token: string): Promise<void> {
  try {
    await sendZaloMessage(chatId, text, { token })
  } catch (err) {
    if (err instanceof ZaloDeliveryError) {
      console.error('[zalo-bot] send failed:', err.method, err.status, err.retryable ? 'retryable' : 'permanent')
    } else {
      console.error('[zalo-bot] send failed:', err instanceof Error ? err.name : 'UnknownError')
    }
  }
}

async function sendMissedReportForClass(
  svc: ReturnType<typeof createServiceRoleClient>,
  chatId: string,
  classId: string,
  className: string,
  token: string,
): Promise<void> {
  const now = new Date()
  const fromIso = new Date(now.getTime() - SEVEN_DAYS_MS).toISOString()
  const toIso = new Date(now.getTime() + SEVEN_DAYS_MS).toISOString()

  const { data: hws, error: hwErr } = await svc
    .from('homeworks')
    .select('id, title, deadline, type, max_score, is_published, lessons!inner(chapters!inner(class_id)), homework_targets(student_id)')
    .eq('lessons.chapters.class_id', classId)
    .eq('is_published', true)
    .not('deadline', 'is', null)
    .gte('deadline', fromIso)
    .lte('deadline', toIso)
    .order('deadline', { ascending: true })

  if (hwErr) {
    console.error('[zalo-bot] load homeworks failed:', hwErr.code || 'db_error')
    await safeSendZalo(chatId, `❌ Không thể tải bài tập của lớp ${className}. Vui lòng thử lại sau.`, token)
    return
  }

  const hwList = (hws || []) as ReportHomework[]
  if (hwList.length === 0) {
    await safeSendZalo(chatId, buildMissedReportText(className, [], [], [], now), token)
    return
  }

  const students = await fetchAllRows<ReportStudent>(() =>
    svc
      .from('student_classes')
      .select('student_id, status, profiles!inner(id, full_name, username, role)')
      .eq('class_id', classId)
      .order('student_id', { ascending: true }),
  )

  const hwIds = hwList.map((h) => h.id)
  const submissions: ReportSubmission[] = []
  for (let i = 0; i < hwIds.length; i += 50) {
    const batch = hwIds.slice(i, i + 50)
    const rows = await fetchAllRows<ReportSubmission>(() =>
      svc
        .from('submissions')
        .select('id, homework_id, student_id, is_late, submitted_at, total_score, status')
        .in('homework_id', batch)
        .eq('status', 'SUBMITTED')
        .order('id', { ascending: true }),
    )
    submissions.push(...rows)
  }

  const report = buildMissedReportText(className, hwList, students, submissions, now)
  await safeSendZalo(chatId, report, token)
}

serve(async (req: Request) => {
  const corsRes = handleCors(req)
  if (corsRes) return corsRes

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405)
  }

  // Mỗi bot có webhook riêng: …/zalo-bot?bot=<id>; secret webhook riêng lưu trong Vault.
  const botId = new URL(req.url).searchParams.get('bot') || ''
  if (!isUuid(botId)) {
    return errorResponse('Unknown bot', 404)
  }
  const svc = createServiceRoleClient()
  let creds
  try {
    creds = await getZaloBotCredentials(svc, botId)
  } catch {
    return errorResponse('Bot lookup failed', 500)
  }
  if (!creds) {
    return errorResponse('Unknown bot', 404)
  }

  const headerSecret = getHeader(req, 'X-Bot-Api-Secret-Token')
  if (!headerSecret || !constantTimeEqual(headerSecret, creds.webhookSecret)) {
    return errorResponse('Unauthorized', 401)
  }
  // Bot đã tắt: nhận nhưng không phản hồi.
  if (!creds.isActive) {
    return jsonResponse({ ok: true })
  }
  const token = creds.token
  const send = (chatId: string, text: string) => safeSendZalo(chatId, text, token)

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return errorResponse('Invalid JSON', 400)
  }

  const update = extractZaloTextEvent(body)
  if (!update) {
    return jsonResponse({ ok: true })
  }

  const command = parseZaloCommand(update.text)
  if (!command) {
    return jsonResponse({ ok: true })
  }

  try {
    if (command.name === 'start' || command.name === 'help') {
      await send(update.chatId, buildHelpText())
      return jsonResponse({ ok: true })
    }


    if (command.name === 'link') {
      if (!command.code) {
        await send(update.chatId, formatLinkResultMessage('INVALID'))
        return jsonResponse({ ok: true })
      }
      const { data, error } = await svc.rpc('fn_zalo_link_class', {
        p_code: command.code,
        p_chat_id: update.chatId,
        p_chat_title: update.chatTitle,
        p_admin_zalo_user_id: update.fromId,
        p_admin_zalo_name: update.fromName,
        p_bot_id: botId,
      })
      if (error) {
        console.error('[zalo-bot] fn_zalo_link_class failed:', error.code || 'rpc_error')
        await send(update.chatId, '❌ Không thể liên kết lớp lúc này. Vui lòng thử lại sau.')
        return jsonResponse({ ok: true })
      }
      const row = (Array.isArray(data) ? data[0] : data) as
        | { status?: string; class_id?: string; class_name?: string }
        | null
      await send(update.chatId, formatLinkResultMessage(row?.status, row?.class_name))
      return jsonResponse({ ok: true })
    }

    if (command.name === 'kiemtra') {
      const { data: rows, error } = await svc
        .from('zalo_configs')
        .select('class_id, is_enabled, admin_zalo_name, admin_zalo_user_id, classes(name)')
        .eq('chat_id', update.chatId)
        .eq('bot_id', botId)

      if (error) {
        console.error('[zalo-bot] kiemtra query failed:', error.code || 'db_error')
        await send(update.chatId, '❌ Không thể kiểm tra liên kết lúc này. Vui lòng thử lại sau.')
        return jsonResponse({ ok: true })
      }

      if (!rows || rows.length === 0) {
        await send(
          update.chatId,
          buildUnlinkedGuideText('🔍 KIỂM TRA LIÊN KẾT\nTrạng thái: ❌ Nhóm này chưa liên kết với lớp nào.'),
        )
        return jsonResponse({ ok: true })
      }

      const lines = (rows as Array<{ class_id: string; is_enabled: boolean; admin_zalo_name: string | null; admin_zalo_user_id: string | null; classes: { name: string } | null }>).map(
        (r) => `• ${r.classes?.name || r.class_id} — ${r.is_enabled ? '✅ đang bật' : '⏸ đang tắt'} — quản lý: ${r.admin_zalo_user_id ? (r.admin_zalo_name || 'đã có') : 'chưa có (gõ /link lại)'}`,
      )
      await send(
        update.chatId,
        `🔍 KIỂM TRA LIÊN KẾT\nNhóm này đang liên kết với ${rows.length} lớp:\n${lines.join('\n')}`,
      )
      return jsonResponse({ ok: true })
    }

    if (command.name === 'chuabai') {
      const { data: cfgs, error } = await svc
        .from('zalo_configs')
        .select('class_id, classes(id, name)')
        .eq('chat_id', update.chatId)
        .eq('bot_id', botId)
        .eq('is_enabled', true)

      if (error) {
        console.error('[zalo-bot] chuabai lookup failed:', error.code || 'db_error')
        await send(update.chatId, '❌ Không thể tải thông tin lớp lúc này. Vui lòng thử lại sau.')
        return jsonResponse({ ok: true })
      }

      if (!cfgs || cfgs.length === 0) {
        await send(
          update.chatId,
          buildUnlinkedGuideText('⚠️ Nhóm này chưa liên kết với lớp học nào (hoặc đang tắt thông báo).'),
        )
        return jsonResponse({ ok: true })
      }

      for (const cfg of cfgs as Array<{ class_id: string; classes: { id?: string; name?: string } | null }>) {
        await sendMissedReportForClass(svc, update.chatId, cfg.class_id, cfg.classes?.name || 'Lớp học', token)
      }
      return jsonResponse({ ok: true })
    }

    if (command.name === 'huy' || command.name === 'nhacbai' || command.name === 'nhaclich') {
      const { data: cfgRows, error } = await svc
        .from('zalo_configs')
        .select('class_id, admin_zalo_user_id, classes(name)')
        .eq('chat_id', update.chatId)
        .eq('bot_id', botId)
      if (error) {
        console.error('[zalo-bot] admin lookup failed:', error.code || 'db_error')
        await send(update.chatId, '❌ Không thể kiểm tra liên kết lúc này. Vui lòng thử lại sau.')
        return jsonResponse({ ok: true })
      }
      const linked = (cfgRows || []) as Array<{ class_id: string; admin_zalo_user_id: string | null; classes: { name?: string } | null }>
      if (linked.length === 0) {
        await send(update.chatId, buildUnlinkedGuideText('ℹ️ Nhóm này hiện chưa liên kết với lớp học nào.'))
        return jsonResponse({ ok: true })
      }
      // Chỉ thao tác trên lớp mà người gửi là người quản lý (đã gõ /link).
      const mine = linked.filter((c) => isGroupAdmin(c, update.fromId))
      if (mine.length === 0) {
        await send(update.chatId, buildNotAdminText(linked.some((c) => Boolean(c.admin_zalo_user_id))))
        return jsonResponse({ ok: true })
      }
      const classIds = mine.map((c) => c.class_id)

      if (command.name === 'huy') {
        const { data: deleted, error: delErr } = await svc
          .from('zalo_configs')
          .delete()
          .eq('chat_id', update.chatId)
        .eq('bot_id', botId)
          .in('class_id', classIds)
          .eq('admin_zalo_user_id', update.fromId!)
          .select('class_id')
        if (delErr) {
          console.error('[zalo-bot] huy delete failed:', delErr.code || 'db_error')
          await send(update.chatId, '❌ Không thể huỷ liên kết lúc này. Vui lòng thử lại sau.')
          return jsonResponse({ ok: true })
        }
        await send(update.chatId, `✅ Đã huỷ liên kết nhóm Zalo với ${(deleted || []).length} lớp học.`)
        return jsonResponse({ ok: true })
      }

      const now = new Date()
      if (command.name === 'nhacbai') {
        const win = homeworkWindow(now)
        const hwRows = await fetchAllRows<any>(() => svc
          .from('homeworks')
          .select('id, title, type, deadline, lessons!inner(chapters!inner(class_id))')
          .in('lessons.chapters.class_id', classIds)
          .eq('is_published', true)
          .gte('deadline', win.from)
          .lte('deadline', win.to)
          .order('id', { ascending: true }))
        const homeworks = hwRows
          .map((h) => ({ id: h.id, title: h.title, type: h.type, deadline: h.deadline, class_id: h.lessons?.chapters?.class_id }))
          .filter((h) => h.class_id && classIds.includes(h.class_id))
        const hwIds = homeworks.map((h) => h.id)
        const [students, submissions, targets] = await Promise.all([
          fetchAllRows<any>(() => svc.from('student_classes')
            .select('class_id, student_id, status, profiles!inner(full_name, username, role)')
            .in('class_id', classIds).order('class_id', { ascending: true }).order('student_id', { ascending: true })),
          hwIds.length
            ? fetchAllRows<any>(() => svc.from('submissions').select('id, homework_id, student_id')
              .in('homework_id', hwIds).eq('status', 'SUBMITTED').order('id', { ascending: true }))
            : Promise.resolve([]),
          hwIds.length
            ? fetchAllRows<any>(() => svc.from('homework_targets').select('homework_id, student_id')
              .in('homework_id', hwIds).order('homework_id', { ascending: true }).order('student_id', { ascending: true }))
            : Promise.resolve([]),
        ])
        const roster = students.map((r) => ({
          class_id: r.class_id, student_id: r.student_id, status: r.status,
          role: r.profiles?.role, name: r.profiles?.full_name || r.profiles?.username || '',
        }))
        let sent = 0
        for (const cfg of mine) {
          const className = cfg.classes?.name || 'Lớp học'
          const texts = buildManualHomeworkReminders({
            now, classId: cfg.class_id, className, homeworks, students: roster, submissions, targets,
            appBaseUrl: Deno.env.get('APP_PUBLIC_URL') || undefined,
          })
          for (const text of texts) {
            await send(update.chatId, text)
            sent++
          }
        }
        if (sent === 0) {
          await send(update.chatId, '✅ Không có bài nào hạn trong hôm nay, ngày mai, ngày kia mà còn bạn chưa làm.')
        }
        return jsonResponse({ ok: true })
      }

      // nhaclich
      const slots = await fetchAllRows<any>(() => svc.from('class_schedule_slots')
        .select('id, class_id, weekday, start_time, end_time, note')
        .in('class_id', classIds).order('id', { ascending: true }))
      let sentSchedule = 0
      for (const cfg of mine) {
        const next = nextScheduleOccurrence(slots, cfg.class_id, now)
        if (!next) continue
        await send(update.chatId, buildScheduleText(cfg.classes?.name || 'Lớp học', next.slot, next.date, next.minutesUntil))
        sentSchedule++
      }
      if (sentSchedule === 0) {
        await send(update.chatId, 'ℹ️ Lớp chưa có lịch học hằng tuần. Admin nhập ở Cài đặt lớp → Lịch học hằng tuần.')
      }
      return jsonResponse({ ok: true })
    }
  } catch (err) {
    console.error('[zalo-bot] handler failed:', err instanceof Error ? err.name : 'UnknownError')
  }

  return jsonResponse({ ok: true })
})
