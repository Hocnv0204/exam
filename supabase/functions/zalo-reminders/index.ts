// Job nhắc Zalo (spec 008): pg_cron gọi mỗi 15 phút với header x-cron-secret.
// Nhắc bài tập (07:00, 12:00, 20:00 — bài hạn trong 3 ngày, mỗi bài 1 tin) và lịch học (1 tiếng + 30 phút trước).
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createServiceRoleClient } from '../../shared/supabase-client.ts'
import { jsonResponse, errorResponse } from '../../shared/response-helper.ts'
import { fetchAllRows } from '../../shared/fetch-all-rows.ts'
import { constantTimeEqual, sendZaloMessage, ZaloDeliveryError } from '../../shared/zalo.ts'
import { getZaloBotCredentials } from '../../shared/zalo-bots.ts'
import { homeworkWindow, planReminders, sentKey, type ZaloConfig, type PlannedReminder } from './logic.ts'

const LOG_KEEP_DAYS = 30

serve(async (req: Request) => {
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405)
  const expected = Deno.env.get('ZALO_CRON_SECRET')?.trim()
  if (!expected) return errorResponse('Cron secret not configured', 503)
  const provided = req.headers.get('x-cron-secret') || ''
  if (!constantTimeEqual(provided, expected)) return errorResponse('Unauthorized', 401)

  const svc = createServiceRoleClient()
  const now = new Date()
  try {
    const { data: cfgRows, error: cfgErr } = await svc
      .from('zalo_configs')
      .select('class_id, chat_id, bot_id, is_enabled, remind_homework, remind_schedule, classes!inner(name, is_archived)')
      .eq('is_enabled', true)
    if (cfgErr) throw new Error('config lookup')
    // Token theo bot của từng lớp (Vault). Lớp mất bot / bot tắt → bỏ qua và báo lỗi ở thẻ lớp.
    const tokenByClass = new Map<string, string>()
    const credsByBot = new Map<string, Awaited<ReturnType<typeof getZaloBotCredentials>>>()
    const usable: any[] = []
    for (const r of ((cfgRows || []) as any[]).filter((row) => row.classes && row.classes.is_archived !== true)) {
      if (!r.bot_id) {
        await markConfigError(svc, r.class_id, 'Bot của nhóm đã bị xoá — tạo mã và /link lại bằng bot khác')
        continue
      }
      if (!credsByBot.has(r.bot_id)) credsByBot.set(r.bot_id, await getZaloBotCredentials(svc, r.bot_id))
      const creds = credsByBot.get(r.bot_id)
      if (!creds || !creds.isActive) {
        await markConfigError(svc, r.class_id, 'Bot của nhóm đang tắt hoặc không còn — bật lại trong Quản lý bot Zalo')
        continue
      }
      tokenByClass.set(r.class_id, creds.token)
      usable.push(r)
    }
    const configs: ZaloConfig[] = usable
      .map((r) => ({
        class_id: r.class_id, chat_id: String(r.chat_id), class_name: r.classes.name || 'Lớp học',
        is_enabled: r.is_enabled === true, remind_homework: r.remind_homework === true,
        remind_schedule: r.remind_schedule === true,
      }))
    if (!configs.length) return jsonResponse({ sent: 0, skipped: 0, errors: 0 })
    const classIds = [...new Set(configs.map((c) => c.class_id))]

    const win = homeworkWindow(now)
    // fetchAllRows: tránh bị PostgREST cắt ở 1.000 dòng (sẽ làm sai danh sách "chưa làm").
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

    const sinceLog = new Date(now.getTime() - 3 * 86400_000).toISOString()
    const [studentRows, submissions, targets, slots, logRows] = await Promise.all([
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
      fetchAllRows<any>(() => svc.from('class_schedule_slots').select('id, class_id, weekday, start_time, end_time, note')
        .in('class_id', classIds).order('id', { ascending: true })),
      fetchAllRows<any>(() => svc.from('zalo_reminder_log').select('id, kind, ref_key, chat_id')
        .gte('sent_at', sinceLog).order('id', { ascending: true })),
    ])

    const students = studentRows.map((r) => ({
      class_id: r.class_id, student_id: r.student_id, status: r.status,
      role: r.profiles?.role, name: r.profiles?.full_name || r.profiles?.username || '',
    }))
    const sentKeys = new Set(logRows.map((r) => sentKey(r.kind, r.ref_key, r.chat_id)))

    const planned = planReminders({
      now, configs, homeworks, students,
      submissions,
      targets,
      slots,
      sentKeys,
      appBaseUrl: Deno.env.get('APP_PUBLIC_URL') || undefined,
    })

    let sent = 0, skipped = 0, errors = 0
    for (const item of planned) {
      const outcome = await deliver(svc, item, tokenByClass.get(item.classId) || '')
      if (outcome === 'sent') sent++
      else if (outcome === 'skipped') skipped++
      else errors++
    }

    // Dọn nhật ký cũ (không chặn kết quả nếu lỗi).
    await svc.from('zalo_reminder_log').delete().neq('kind', 'HW_NEW').lt('sent_at', new Date(now.getTime() - LOG_KEEP_DAYS * 86400_000).toISOString())

    return jsonResponse({ sent, skipped, errors })
  } catch (e) {
    console.error('[zalo-reminders] failed:', e instanceof Error ? e.message : 'unknown')
    return errorResponse('Reminder job failed', 500)
  }
})

async function markConfigError(svc: ReturnType<typeof createServiceRoleClient>, classId: string, message: string) {
  await svc.from('zalo_configs').update({ last_error: message.slice(0, 300), last_error_at: new Date().toISOString() })
    .eq('class_id', classId)
}

async function deliver(svc: ReturnType<typeof createServiceRoleClient>, item: PlannedReminder, token: string): Promise<'sent' | 'skipped' | 'error'> {
  if (!token) return 'error'
  // Claim trước khi gửi: lần chạy song song/lặp lại sẽ không gửi trùng.
  const { data: claimed, error: claimErr } = await svc
    .from('zalo_reminder_log')
    .upsert({ kind: item.kind, ref_key: item.refKey, chat_id: item.chatId }, { onConflict: 'kind,ref_key,chat_id', ignoreDuplicates: true })
    .select('id')
  if (claimErr) return 'error'
  if (!claimed || claimed.length === 0) return 'skipped'
  const claimId = (claimed[0] as { id: string }).id

  try {
    await sendZaloMessage(item.chatId, item.text, { token })
  } catch (e) {
    const retryable = e instanceof ZaloDeliveryError ? e.retryable : true
    const status = e instanceof ZaloDeliveryError ? e.status : 0
    // Lỗi tạm thời → bỏ claim để lần chạy sau (vẫn trong cửa sổ) thử lại.
    if (retryable) await svc.from('zalo_reminder_log').delete().eq('id', claimId)
    await svc.from('zalo_configs').update({
      last_error: `Gửi nhắc thất bại (${status || 'mạng'})${retryable ? ', sẽ thử lại' : ', kiểm tra bot còn trong nhóm'}`,
      last_error_at: new Date().toISOString(),
    }).eq('class_id', item.classId)
    return 'error'
  }

  await svc.from('zalo_configs').update({ last_error: null, last_error_at: null }).eq('class_id', item.classId).not('last_error', 'is', null)
  return 'sent'
}
