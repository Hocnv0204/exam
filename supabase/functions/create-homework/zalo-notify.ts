// Bot Zalo thông báo bài mới vào nhóm lớp (spec 008 bổ sung 3).
// Chỉ khi bài MỚI được công bố: tạo ở trạng thái công bố, nháp → công bố, hoặc giao thêm cho lớp. Mỗi bài 1 lần / nhóm.
// Chạy nền (EdgeRuntime.waitUntil): lỗi gửi không bao giờ làm hỏng hay chậm việc lưu bài. Không log token/nội dung.
import { sendZaloMessage, ZaloDeliveryError } from '../../shared/zalo.ts'
import { getZaloBotCredentials } from '../../shared/zalo-bots.ts'

export type NewHomeworkNotice = {
  id: string
  lesson_id: string | null
  title: string
  type?: string | null
  is_published: boolean
  deadline?: string | null
}

/** true khi đây là lúc bài trở thành "bài mới đã công bố". */
export function isNewlyPublished(previous: { is_published?: boolean | null } | null, current: { is_published?: boolean | null }): boolean {
  if (current.is_published !== true) return false
  return !previous || previous.is_published !== true
}

function oneLine(value: unknown, max = 200): string {
  return Array.from(String(value ?? '').replace(/\s+/g, ' ').trim()).slice(0, max).join('')
}

export function formatVnDeadline(iso: string | null | undefined): string {
  if (!iso) return 'Không có hạn nộp'
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return 'Không có hạn nộp'
  const d = new Date(ms + 7 * 3600_000)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())} ${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`
}

export function buildNewHomeworkText(input: {
  className: string
  homework: Pick<NewHomeworkNotice, 'id' | 'title' | 'type' | 'deadline'>
  targetNames: string[]
  appBaseUrl?: string
}): string {
  const base = (input.appBaseUrl || 'https://exam-oex4.vercel.app').replace(/\/+$/, '')
  const route = input.homework.type === 'EXAM' ? 'exam-room' : 'homework-attempt'
  const names = input.targetNames.map((n) => oneLine(n, 80)).filter(Boolean)
  const shown = names.slice(0, 30)
  const assigned = names.length
    ? `👥 Giao cho ${names.length} bạn: ${shown.join(', ')}${names.length > shown.length ? ` … và ${names.length - shown.length} bạn khác` : ''}`
    : '👥 Giao cho: cả lớp'
  return [
    `@Tất cả 📣 Có bài mới — ${oneLine(input.className, 120)}`,
    `${input.homework.type === 'EXAM' ? '📝 Bài thi' : '📄 Bài tập'}: ${oneLine(input.homework.title)}`,
    `⏰ Hạn nộp: ${formatVnDeadline(input.homework.deadline)}`,
    assigned,
    `👉 Làm bài tại: ${base}/#${route}?homeworkId=${encodeURIComponent(input.homework.id)}`,
    'Chúc các bạn làm bài tốt!',
  ].join('\n')
}

export async function notifyNewHomeworkZalo(client: any, homework: NewHomeworkNotice): Promise<void> {
  try {
    if (homework.is_published !== true || !homework.lesson_id) return
    const { data: lesson, error: lessonError } = await client.from('lessons')
      .select('chapters(class_id, classes(name, is_archived))').eq('id', homework.lesson_id).maybeSingle()
    if (lessonError) throw new Error('lesson lookup')
    const chapter = lesson?.chapters
    const classId = chapter?.class_id
    if (!classId || chapter?.classes?.is_archived === true) return

    const { data: cfg, error: cfgError } = await client.from('zalo_configs')
      .select('class_id, chat_id, bot_id, is_enabled, notify_new_homework')
      .eq('class_id', classId).maybeSingle()
    if (cfgError) throw new Error('config lookup')
    if (!cfg || cfg.is_enabled !== true || cfg.notify_new_homework !== true || !cfg.bot_id || !cfg.chat_id) return

    const creds = await getZaloBotCredentials(client, cfg.bot_id)
    if (!creds || !creds.isActive) return

    const { data: targets, error: targetError } = await client.from('homework_targets')
      .select('student_id, profiles(full_name, username)').eq('homework_id', homework.id)
    if (targetError) throw new Error('target lookup')
    const targetNames = ((targets || []) as any[])
      .map((t) => t.profiles?.full_name || t.profiles?.username || '')
      .sort((a: string, b: string) => a.localeCompare(b, 'vi'))

    // Claim trước khi gửi: mỗi bài chỉ thông báo 1 lần cho mỗi nhóm.
    const chatId = String(cfg.chat_id)
    const { data: claimed, error: claimError } = await client.from('zalo_reminder_log')
      .upsert({ kind: 'HW_NEW', ref_key: homework.id, chat_id: chatId }, { onConflict: 'kind,ref_key,chat_id', ignoreDuplicates: true })
      .select('id')
    if (claimError) throw new Error('claim')
    if (!claimed || claimed.length === 0) return

    const text = buildNewHomeworkText({
      className: chapter?.classes?.name || 'Lớp học',
      homework,
      targetNames,
      appBaseUrl: (globalThis as any).Deno?.env.get('APP_PUBLIC_URL') || undefined,
    })
    try {
      await sendZaloMessage(chatId, text, { token: creds.token })
    } catch (e) {
      const retryable = e instanceof ZaloDeliveryError ? e.retryable : true
      // Lỗi tạm thời: bỏ claim (lần công bố/giao lại sau còn thử được). Ghi lỗi cho thẻ lớp.
      if (retryable) await client.from('zalo_reminder_log').delete().eq('id', claimed[0].id)
      const status = e instanceof ZaloDeliveryError ? e.status : 0
      await client.from('zalo_configs').update({
        last_error: `Thông báo bài mới thất bại (${status || 'mạng'})`,
        last_error_at: new Date().toISOString(),
      }).eq('class_id', classId)
      console.warn('[create-homework] Zalo new-homework notice failed:', status || 'network')
    }
  } catch (_) {
    console.warn('[create-homework] Zalo new-homework notice skipped: lookup failed')
  }
}

/** Gọi sau khi lưu bài thành công. Không chặn response. */
export function scheduleNewHomeworkZalo(client: any, homework: NewHomeworkNotice | null | undefined, previous: { is_published?: boolean | null } | null = null) {
  try {
    if (!homework || !isNewlyPublished(previous, homework)) return
    const runtime = (globalThis as any).EdgeRuntime
    if (typeof runtime?.waitUntil !== 'function') return
    runtime.waitUntil(notifyNewHomeworkZalo(client, homework))
  } catch (_) {
    console.warn('[create-homework] Zalo scheduling failed')
  }
}
