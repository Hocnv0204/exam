import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { handleCors, jsonResponse, errorResponse } from '../../shared/response-helper.ts'
import { createServiceRoleClient } from '../../shared/supabase-client.ts'
import { mapIntroRows } from './logic.ts'

serve(async (req: Request) => {
  const corsRes = handleCors(req)
  if (corsRes) return corsRes

  // Chỉ chấp nhận GET, method khác trả 405
  if (req.method !== 'GET') {
    return errorResponse('Method Not Allowed', 405)
  }

  try {
    const serviceRoleClient = createServiceRoleClient()
    const [classesRes, totalRes] = await Promise.all([
      serviceRoleClient.rpc('fn_public_class_intro'),
      serviceRoleClient.rpc('fn_public_active_student_total'),
    ])

    if (classesRes.error) {
      console.error('fn_public_class_intro rpc error:', classesRes.error)
      return errorResponse('Không tải được danh sách lớp', 500)
    }
    // Tổng học sinh lỗi thì vẫn trả danh sách lớp (dự phòng cộng dồn theo lớp trong mapIntroRows).
    if (totalRes.error) console.error('fn_public_active_student_total rpc error:', totalRes.error)

    const rows = classesRes.data || []
    const details = rows.length ? await serviceRoleClient.from('classes')
      .select('id,tuition_fee,class_schedule_slots(weekday,start_time,end_time)')
      .in('id', rows.map((row: {class_id: string}) => row.class_id))
      .eq('public_listed', true).eq('is_archived', false)
      : { data: [], error: null }
    if (details.error) {
      console.error('public-intro class schedule:', details.error.code)
      return errorResponse('Không tải được lịch học và học phí', 500)
    }
    const byId = new Map(details.data.map(item => [item.id, item]))
    const payload = mapIntroRows(rows.filter((row: {class_id: string}) => byId.has(row.class_id))
      .map((row: {class_id: string}) => ({ ...row, ...byId.get(row.class_id) })),
      totalRes.error ? undefined : totalRes.data)
    return jsonResponse(payload, 200, {
      'Cache-Control': 'public, max-age=300',
    })
  } catch (err) {
    console.error('public-intro error:', err)
    return errorResponse('Không tải được danh sách lớp', 500)
  }
})
