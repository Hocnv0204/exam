import { getZaloBotCredentials } from '../../shared/zalo-bots.ts'
import { sendZaloMessage, ZaloDeliveryError } from '../../shared/zalo.ts'

type MeetSession = { id: string; meeting_uri: string; lesson_id: string }
const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim().slice(0, 180)

export async function notifyMeetZalo(client: any, session: MeetSession) {
  if (!session.id || !session.lesson_id || !/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(session.meeting_uri)) return
  const { data: lesson, error: lessonError } = await client.from('lessons')
    .select('title,chapters(class_id,classes(name,is_archived,is_guest_catalog))')
    .eq('id', session.lesson_id).maybeSingle()
  if (lessonError) throw new Error('lesson lookup')
  const classId = lesson?.chapters?.class_id
  const course = lesson?.chapters?.classes
  if (!classId || !course || course.is_archived || course.is_guest_catalog) return

  const { data: cfg, error } = await client.from('zalo_configs')
    .select('bot_id,chat_id,is_enabled,notify_meet_created').eq('class_id', classId).maybeSingle()
  if (error) throw new Error('config lookup')
  if (!cfg?.is_enabled || !cfg.notify_meet_created || !cfg.chat_id || !cfg.bot_id) return
  const creds = await getZaloBotCredentials(client, cfg.bot_id)
  if (!creds?.isActive) return
  const chatId = String(cfg.chat_id)
  const text = [
    '@Tất cả 🔔 THÔNG BÁO VÀO HỌC',
    '',
    `🏫 Lớp: ${oneLine(course.name || 'Lớp học')}`,
    `📚 Bài học: ${oneLine(lesson.title || 'Buổi học trực tuyến')}`,
    '🎥 Hình thức: Google Meet',
    '',
    '👉 Link tham gia:',
    session.meeting_uri,
    '',
    'Các em vào lớp đúng giờ nhé!',
  ].join('\n')
  const claim = await client.from('zalo_reminder_log')
    .upsert({ kind: 'MEET_NEW', ref_key: session.id, chat_id: chatId },
      { onConflict: 'kind,ref_key,chat_id', ignoreDuplicates: true }).select('id')
  if (claim.error) throw new Error('claim')
  if (!claim.data?.length) return
  try {
    await sendZaloMessage(chatId, text, { token: creds.token })
  } catch (err) {
    const status = err instanceof ZaloDeliveryError ? err.status : 0
    await client.from('zalo_configs').update({
      last_error: `Gửi link Google Meet thất bại (${status || 'mạng'})`,
      last_error_at: new Date().toISOString(),
    }).eq('class_id', classId).eq('chat_id', chatId).eq('bot_id', cfg.bot_id)
    console.warn('[meet-create] Zalo delivery failed:', status || 'network')
  }
}

export function scheduleMeetZalo(client: any, session: MeetSession) {
  const job = notifyMeetZalo(client, session).catch(() => {
    console.warn('[meet-create] Zalo lookup or scheduling failed')
  })
  try {
    (globalThis as any).EdgeRuntime?.waitUntil(job)
  } catch {
    console.warn('[meet-create] Zalo background scheduling unavailable')
  }
}
