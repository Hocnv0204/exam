import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { requireAuth } from '../../shared/auth-middleware.ts'
import { handleCors, jsonResponse, errorResponse } from '../../shared/response-helper.ts'
import { parseIdList, telegramCall, TelegramDeliveryError } from '../../shared/telegram.ts'
import { adminReview, buildReviewNotice, InvalidReview, isFinished, review } from './logic.ts'

// Delivery problems never affect the student. The result stays readable on the admin page.
async function notifyAdmin(db: any, student: string, day: string, subject: string) {
  try {
    const chats = parseIdList(Deno.env.get('TELEGRAM_ADMIN_CHAT_ID'))
    if (!chats.length || !Deno.env.get('TELEGRAM_BOT_TOKEN')) return console.warn('daily-mistake-review telegram not configured')
    const { data, error } = await db.rpc('claim_review_notice', { p_student: student, p_day: day, p_subject: subject })
    if (error) throw error
    if (!data) return
    const text = buildReviewNotice(data, day, subject)
    await Promise.all(chats.map(async chat_id => {
      const send = () => telegramCall('sendMessage', { chat_id, text, parse_mode: 'HTML' })
      try {
        await send().catch(async err => {
          // Retry only when Telegram answered with an error: a timeout may have been delivered.
          if (!(err instanceof TelegramDeliveryError) || !err.retryable || !err.status) throw err
          await new Promise(resolve => setTimeout(resolve, 2000))
          await send()
        })
      } catch (err) {
        console.error('daily-mistake-review telegram', (err as any)?.status ?? 'error')
      }
    }))
  } catch (err) {
    console.error('daily-mistake-review notice', (err as any)?.code ?? 'error')
  }
}

serve(async req => {
  const cors = handleCors(req)
  if (cors) return cors
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405)
  const context = await requireAuth(req, { allowGuest: true }).catch(() => null)
  const role = context?.user.role
  if (!context || (role !== 'STUDENT' && role !== 'ADMIN')) return errorResponse('Cần đăng nhập bằng tài khoản học sinh.', 401)
  if (context.user.isGuest) return errorResponse('Chỉ dành cho học sinh chính thức.', 403)
  const db = context.serviceRoleClient
  const rpc = async (name: string, args: Record<string, unknown>) => {
    const { data, error } = await db.rpc(name, args)
    if (error) throw error
    return data
  }
  try {
    const body = await req.json()
    if (role === 'ADMIN') return jsonResponse(await adminReview(body, rpc), 200, { 'Cache-Control': 'no-store' })
    const student = context.user.id
    const data = await review(body, (action, input) => rpc('daily_mistake_review', {
      p_student: student, p_action: action, p_input: input
    }))
    if (body.action !== 'status' && isFinished(data)) {
      const task = notifyAdmin(db, student, data.day, data.subject)
      // @ts-ignore EdgeRuntime is available in Supabase Edge Functions
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(task)
    }
    return jsonResponse(data, 200, { 'Cache-Control': 'no-store' })
  } catch (error) {
    if (error instanceof InvalidReview || error instanceof SyntaxError) {
      return errorResponse('Yêu cầu không hợp lệ.', 400)
    }
    console.error('daily-mistake-review', error instanceof Error ? error.message : (error as any)?.code)
    return errorResponse('Không thể tải bài ôn. Vui lòng thử lại.', 500)
  }
})
