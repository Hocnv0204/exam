import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { requireStudent } from '../../shared/auth-middleware.ts'
import { createServiceRoleClient } from '../../shared/supabase-client.ts'
import { handleCors, jsonResponse, errorResponse } from '../../shared/response-helper.ts'
import { InvalidReview, review } from './logic.ts'

serve(async req => {
  const cors = handleCors(req)
  if (cors) return cors
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405)
  const context = await requireStudent(req).catch(() => null)
  if (!context) return errorResponse('Cần đăng nhập bằng tài khoản học sinh.', 401)
  if (context.user.isGuest) return errorResponse('Chỉ dành cho học sinh chính thức.', 403)
  const db = createServiceRoleClient()
  try {
    const data = await review(await req.json(), async (action, input) => {
      const { data, error } = await db.rpc('daily_mistake_review', {
        p_student: context.user.id, p_action: action, p_input: input
      })
      if (error) throw error
      return data
    })
    return jsonResponse(data, 200, { 'Cache-Control': 'no-store' })
  } catch (error) {
    if (error instanceof InvalidReview || error instanceof SyntaxError) {
      return errorResponse('Câu trả lời không hợp lệ.', 400)
    }
    console.error('daily-mistake-review', error instanceof Error ? error.message : (error as any)?.code)
    return errorResponse('Không thể tải bài ôn. Vui lòng thử lại.', 500)
  }
})
