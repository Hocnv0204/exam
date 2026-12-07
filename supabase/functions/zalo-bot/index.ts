import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createServiceRoleClient } from '../../shared/supabase-client.ts'
import { handleCors, jsonResponse, errorResponse } from '../../shared/response-helper.ts'
import { fetchAllRows } from '../../shared/fetch-all-rows.ts'
import { sendZaloMessage, constantTimeEqual, ZaloDeliveryError } from '../../shared/zalo.ts'
import {
  parseZaloCommand,
  extractZaloTextEvent,
  buildMissedReportText,
  buildHelpText,
  buildUnlinkedGuideText,
  formatLinkResultMessage,
  type ReportHomework,
  type ReportStudent,
  type ReportSubmission,
} from './logic.ts'

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000

function getHeader(req: Request, name: string): string | null {
  return req.headers.get(name) ?? req.headers.get(name.toLowerCase()) ?? null
}

async function safeSendZalo(chatId: string, text: string): Promise<void> {
  try {
    await sendZaloMessage(chatId, text)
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
    await safeSendZalo(chatId, `❌ Không thể tải bài tập của lớp ${className}. Vui lòng thử lại sau.`)
    return
  }

  const hwList = (hws || []) as ReportHomework[]
  if (hwList.length === 0) {
    await safeSendZalo(chatId, buildMissedReportText(className, [], [], [], now))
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
  await safeSendZalo(chatId, report)
}

serve(async (req: Request) => {
  const corsRes = handleCors(req)
  if (corsRes) return corsRes

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405)
  }

  const webhookSecret = Deno.env.get('ZALO_WEBHOOK_SECRET')?.trim() || ''
  if (!webhookSecret) {
    return errorResponse('Webhook secret not configured', 503)
  }

  const headerSecret = getHeader(req, 'X-Bot-Api-Secret-Token')
  if (!headerSecret || !constantTimeEqual(headerSecret, webhookSecret)) {
    return errorResponse('Unauthorized', 401)
  }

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
      await safeSendZalo(update.chatId, buildHelpText())
      return jsonResponse({ ok: true })
    }

    const svc = createServiceRoleClient()

    if (command.name === 'link') {
      if (!command.code) {
        await safeSendZalo(update.chatId, formatLinkResultMessage('INVALID'))
        return jsonResponse({ ok: true })
      }
      const { data, error } = await svc.rpc('fn_zalo_link_class', {
        p_code: command.code,
        p_chat_id: update.chatId,
        p_chat_title: update.chatTitle,
      })
      if (error) {
        console.error('[zalo-bot] fn_zalo_link_class failed:', error.code || 'rpc_error')
        await safeSendZalo(update.chatId, '❌ Không thể liên kết lớp lúc này. Vui lòng thử lại sau.')
        return jsonResponse({ ok: true })
      }
      const row = (Array.isArray(data) ? data[0] : data) as
        | { status?: string; class_id?: string; class_name?: string }
        | null
      await safeSendZalo(update.chatId, formatLinkResultMessage(row?.status, row?.class_name))
      return jsonResponse({ ok: true })
    }

    if (command.name === 'kiemtra') {
      const { data: rows, error } = await svc
        .from('zalo_configs')
        .select('class_id, is_enabled, classes(name)')
        .eq('chat_id', update.chatId)

      if (error) {
        console.error('[zalo-bot] kiemtra query failed:', error.code || 'db_error')
        await safeSendZalo(update.chatId, '❌ Không thể kiểm tra liên kết lúc này. Vui lòng thử lại sau.')
        return jsonResponse({ ok: true })
      }

      if (!rows || rows.length === 0) {
        await safeSendZalo(
          update.chatId,
          buildUnlinkedGuideText('🔍 KIỂM TRA LIÊN KẾT\nTrạng thái: ❌ Nhóm này chưa liên kết với lớp nào.'),
        )
        return jsonResponse({ ok: true })
      }

      const lines = (rows as Array<{ class_id: string; is_enabled: boolean; classes: { name: string } | null }>).map(
        (r) => `• ${r.classes?.name || r.class_id} — ${r.is_enabled ? '✅ đang bật' : '⏸ đang tắt'}`,
      )
      await safeSendZalo(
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
        .eq('is_enabled', true)

      if (error) {
        console.error('[zalo-bot] chuabai lookup failed:', error.code || 'db_error')
        await safeSendZalo(update.chatId, '❌ Không thể tải thông tin lớp lúc này. Vui lòng thử lại sau.')
        return jsonResponse({ ok: true })
      }

      if (!cfgs || cfgs.length === 0) {
        await safeSendZalo(
          update.chatId,
          buildUnlinkedGuideText('⚠️ Nhóm này chưa liên kết với lớp học nào (hoặc đang tắt thông báo).'),
        )
        return jsonResponse({ ok: true })
      }

      for (const cfg of cfgs as Array<{ class_id: string; classes: { id?: string; name?: string } | null }>) {
        await sendMissedReportForClass(svc, update.chatId, cfg.class_id, cfg.classes?.name || 'Lớp học')
      }
      return jsonResponse({ ok: true })
    }

    if (command.name === 'huy') {
      const { data: deleted, error } = await svc
        .from('zalo_configs')
        .delete()
        .eq('chat_id', update.chatId)
        .select('class_id')

      if (error) {
        console.error('[zalo-bot] huy delete failed:', error.code || 'db_error')
        await safeSendZalo(update.chatId, '❌ Không thể huỷ liên kết lúc này. Vui lòng thử lại sau.')
        return jsonResponse({ ok: true })
      }

      const count = (deleted || []).length
      if (count === 0) {
        await safeSendZalo(
          update.chatId,
          buildUnlinkedGuideText('ℹ️ Nhóm này hiện chưa liên kết với lớp học nào.'),
        )
      } else {
        await safeSendZalo(update.chatId, `✅ Đã huỷ liên kết nhóm Zalo với ${count} lớp học.`)
      }
      return jsonResponse({ ok: true })
    }
  } catch (err) {
    console.error('[zalo-bot] handler failed:', err instanceof Error ? err.name : 'UnknownError')
  }

  return jsonResponse({ ok: true })
})
