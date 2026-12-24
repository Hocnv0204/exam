import type { createServiceRoleClient } from './supabase-client.ts'

type Database = ReturnType<typeof createServiceRoleClient>

// Chỉ gọi sau khi nghiệp vụ thành công. Lỗi thống kê không được đổi kết quả
// trả cho khách, đặc biệt là khi họ vừa được cấp một lượt thi.
export async function recordGuestEvent(
  db: Database, kind: 'download' | 'practice' | 'exam_start', eventId: string,
  { documentId, homeworkId }: { documentId?: string, homeworkId?: string } = {}
) {
  const task = (async () => {
    const { error } = await db.rpc('guest_record_event', {
      p_kind: kind, p_event_id: eventId, p_document_id: documentId ?? null,
      ...(homeworkId && { p_homework_id: homeworkId }),
    })
    if (error) throw error
  })().catch(() => console.warn('[guest-analytics] Không ghi được sự kiện', kind))
  const runtime = (globalThis as typeof globalThis & {
    EdgeRuntime?: { waitUntil(task: Promise<void>): void }
  }).EdgeRuntime
  if (runtime?.waitUntil) runtime.waitUntil(task)
  else await task
}

// Chỉ gửi mã băm tới bộ giới hạn tần suất, không lưu IP hay ID tài khoản.
export async function visitRateKey(source: string, secret: string) {
  const encode = (s: string) => new TextEncoder().encode(s)
  const key = await crypto.subtle.importKey('raw', encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const hash = await crypto.subtle.sign('HMAC', key, encode(`guest-visit:${source}`))
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('')
}
