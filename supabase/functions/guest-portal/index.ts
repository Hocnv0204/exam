import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { handleCors, jsonResponse, errorResponse } from '../../shared/response-helper.ts'
import { requireAuth, type AuthenticatedUser } from '../../shared/auth-middleware.ts'
import { createServiceRoleClient } from '../../shared/supabase-client.ts'
import { pageFilters, pdfKey, uuid } from './logic.ts'
import { createStudentSchema } from '../../shared/validators.ts'
import { practice } from './practice.ts'
import { visitRateKey, recordGuestEvent } from '../../shared/guest-analytics.ts'

const invalid = () => errorResponse('Thông tin không hợp lệ.', 400)
const missing = () => errorResponse('Không tìm thấy nội dung.', 404)
const forbidden = () => errorResponse('Không có quyền truy cập.', 403)
const failed = () => errorResponse('Không thể xử lý yêu cầu. Vui lòng thử lại.', 500)
const text = (v: unknown) => typeof v === 'string' && v.trim().length <= 120 ? v.trim() : ''

async function catalog(db: ReturnType<typeof createServiceRoleClient>) {
  const { data, error } = await db.from('classes')
    .select('id,grade_block,chapters(id,title,order_index,lessons(id,title,order_index))')
    .eq('is_guest_catalog', true).order('grade_block', { ascending: false })
  if (error) throw error
  const order = (a: any, b: any) => a.order_index - b.order_index || a.id.localeCompare(b.id)
  return data.map((c: any) => ({
    id: c.id, grade: Number(c.grade_block.slice(0, 2)), subject: c.grade_block.slice(3),
    chapters: c.chapters.sort(order).map((ch: any) => ({
      id: ch.id, name: ch.title, order: ch.order_index,
      lessons: ch.lessons.sort(order).map((l: any) => ({ id: l.id, name: l.title, order: l.order_index })),
    })),
  }))
}

serve(async req => {
  const cors = handleCors(req)
  if (cors) return cors
  if (!['GET', 'POST'].includes(req.method)) return errorResponse('Method not allowed', 405)
  try {
    const params = new URL(req.url).searchParams
    const db = createServiceRoleClient()
    let user: AuthenticatedUser | undefined
    if (req.headers.has('authorization')) {
      try { user = (await requireAuth(req, { allowGuest: true })).user }
      catch { return errorResponse('Phiên đăng nhập không hợp lệ.', 401) }
    }
    if (req.method === 'GET') {
      const resource = params.get('resource') || ''
      const admin = params.get('admin') === 'true'
      if (admin && user?.role !== 'ADMIN') return forbidden()
      if (resource === 'analytics') {
        if (!admin) return forbidden()
        const period = params.get('period') || ''
        if (!['today', '7d', '30d', 'all'].includes(period)) return invalid()
        const { data, error } = await db.rpc('guest_analytics', { p_period: period })
        return error ? failed() : jsonResponse(data, 200, { 'Cache-Control': 'no-store' })
      }
      if (resource === 'catalog') return jsonResponse({ classes: await catalog(db) })
      if (resource === 'learning') {
        if (!user?.isGuest) return forbidden()
        const filter = pageFilters(params)
        if (!filter) return invalid()
        const start = (Number(filter.page)-1)*Number(filter.limit)
        const docs = params.get('kindOfData') === 'documents'
        const query = docs
          ? db.from('guest_learning_items').select('document_id,favorite,page,viewed_at,guest_documents!inner(title,live)')
            .eq('guest_documents.live',true).order('viewed_at',{ ascending:false,nullsFirst:false }).order('document_id')
          : db.from('guest_practice_results').select('summary').order('created_at',{ ascending:false }).order('id')
        const { data,error } = await query.eq('actor',user.id).range(start,start+Number(filter.limit))
        if (error) return failed()
        const items = data.slice(0,Number(filter.limit)).map((r:any) => docs
          ? {id:r.document_id,title:r.guest_documents.title,favorite:r.favorite,page:r.page,viewed:r.viewed_at}
          : r.summary)
        if (!docs && !start) {
          const days = await db.rpc('guest_daily_days',{p_actor:user.id})
          if (days.error) return failed()
          return jsonResponse({ items, more:data.length>items.length, days:days.data })
        }
        return jsonResponse({ items, more:data.length>items.length })
      }
      if (!['documents','exams','results','accounts'].includes(resource)) return invalid()
      if (resource === 'accounts' && !admin || resource === 'results' && !admin && !user?.isGuest) return forbidden()
      const filter = pageFilters(params)
      if (!filter) return invalid()
      const { data, error } = await db.rpc('guest_page', {
        p_resource: resource, p_actor: user?.isGuest ? user.id : null, p_admin: admin, p_filter: filter,
      })
      return error ? failed() : jsonResponse(data)
    }
    if (Number(req.headers.get('content-length')) > 262144) return invalid()
    const raw = await req.text()
    if (raw.length > 262144) return invalid()
    let b
    try { b = JSON.parse(raw) } catch { return invalid() }
    if (!b || typeof b !== 'object' || (b.id !== undefined && !uuid(b.id))) return invalid()
    const { action, id } = b
    if (action === 'visit') {
      if ((user && !user.isGuest) || (b.page === 'results' && !user?.isGuest)) return forbidden()
      if (!uuid(b.sessionId) || !['intro', 'roadmap', 'trial', 'lab', 'library', 'exams', 'results'].includes(b.page)) return invalid()
      const source = user?.id || req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
      const { data, error } = await db.rpc('guest_record_visit', {
        p_session_id: b.sessionId, p_page: b.page,
        p_rate_key: await visitRateKey(source, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''),
      })
      if (error) return failed()
      return data ? jsonResponse({ recorded: true }) : errorResponse('Quá nhiều yêu cầu. Hãy thử lại sau một phút.', 429)
    }
    if (action === 'preview' && id) {
      const {data,error} = await db.from('guest_documents').select('url').eq('id',id).eq('live',true).maybeSingle()
      if (error) return failed()
      return data ? jsonResponse(data) : missing()
    }
    if (action === 'save-learning') {
      if (!user?.isGuest) return forbidden()
      if (!uuid(b.documentId) || (b.favorite !== undefined && typeof b.favorite !== 'boolean') ||
        (b.page !== undefined && (!Number.isInteger(b.page) || b.page<1 || b.page>100000)) ||
        (b.favorite === undefined && !b.viewed && !b.page)) return invalid()
      const { data:doc } = await db.from('guest_documents').select('id').eq('id',b.documentId).eq('live',true).maybeSingle()
      if (!doc) return missing()
      const {error} = await db.from('guest_learning_items').upsert({
        actor:user.id,document_id:b.documentId,
        ...(b.favorite !== undefined && {favorite:b.favorite}),
        ...(b.page && {page:b.page}),
        ...((b.viewed || b.page) && {viewed_at:new Date().toISOString()})
      },{onConflict:'actor,document_id'})
      return error ? failed() : jsonResponse({saved:true})
    }
    if (action === 'start-practice' || action === 'submit-practice') {
      if (user && !user.isGuest) return forbidden()
      return await practice(db,user?.id || null,b,req.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown',
        Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '')
    }
    if (action === 'download' && id) {
      if (b.requestId !== undefined && !uuid(b.requestId)) return invalid()
      const { data, error } = await db.rpc('guest_download', { p_id: id })
      if (error) return failed()
      if (!data) return missing()
      if (!user || user.isGuest) await recordGuestEvent(db, 'download', b.requestId ?? crypto.randomUUID(), id)
      return jsonResponse({ url: data })
    }
    if (user?.role !== 'ADMIN') return forbidden()
    if (action === 'create-account') {
      const valid = createStudentSchema.safeParse({ username: text(b.username), fullName: text(b.fullName), password: b.password })
      if (!valid.success || !/^[a-zA-Z0-9_.-]{3,64}$/.test(valid.data.username)) return invalid()
      const { username, password, fullName } = valid.data
      const { data, error } = await db.auth.admin.createUser({
        email: `${username.toLowerCase()}@system.local`, password, email_confirm: true,
        user_metadata: { username, role: 'STUDENT' },
      })
      if (error || !data.user) return errorResponse('Không thể tạo tài khoản. Kiểm tra tên đăng nhập và mật khẩu.', 409)
      const result = await db.from('profiles').insert({
        id: data.user.id, username, full_name: fullName, role: 'STUDENT', is_guest: true, auto_intro_pending: false,
      })
      if (result.error) {
        await db.auth.admin.deleteUser(data.user.id)
        return failed()
      }
      return jsonResponse({ id: data.user.id })
    }
    if (action === 'copy-exam' && uuid(b.homeworkId) && uuid(b.lessonId) && text(b.title)) {
      const { data, error } = await db.rpc('guest_copy_exam', {
        p_source: b.homeworkId, p_lesson: b.lessonId, p_title: text(b.title),
      })
      return error ? invalid() : jsonResponse({ id: data })
    }
    const outcome = ({ data, error }: any) => error
      ? errorResponse('Không thể lưu hoặc xóa. Kiểm tra mục trùng và nội dung liên quan.', 409)
      : data ? jsonResponse(data) : missing()
    if (action === 'save-document') {
      if (!text(b.title) || !uuid(b.chapterId) || b.lessonId && !uuid(b.lessonId)
        || !['THEORY','EXERCISE','REVIEW'].includes(b.kind)) return invalid()
      const { data: chapter } = await db.from('chapters').select('class_id').eq('id', b.chapterId).maybeSingle()
      if (!chapter || chapter.class_id !== b.classId) return invalid()
      const fields: Record<string, unknown> = {
        title: text(b.title), chapter_id: b.chapterId, lesson_id: b.lessonId || null, kind: b.kind,
      }
      if (!id || b.url) {
        if (!pdfKey(b.url, Deno.env.get('R2_PUBLIC_URL') || '') || !Number.isSafeInteger(b.sizeBytes) || b.sizeBytes < 1) return invalid()
        const response = await fetch(b.url, { headers: { Range: 'bytes=0-4' }, redirect: 'error' })
        if (response.status !== 206 || response.headers.get('content-range') !== `bytes 0-4/${b.sizeBytes}`
          || !response.headers.get('content-type')?.startsWith('application/pdf') || await response.text() !== '%PDF-') return invalid()
        fields.url = b.url
        fields.size_bytes = b.sizeBytes
      }
      const table = db.from('guest_documents')
      const result = await (id ? table.update(fields).eq('id', id) : table.insert(fields)).select('id').maybeSingle()
      if (!id && result.error?.code === '23505') {
        return outcome(await db.from('guest_documents').select('id').eq('url', b.url).maybeSingle())
      }
      return outcome(result)
    }
    const practiceToggle = action === 'set-practice' && typeof b.enabled === 'boolean'
    if (id && (practiceToggle || (action === 'toggle' && typeof b.live === 'boolean'))) {
      if (!practiceToggle && b.resource === 'documents') return outcome(await db.from('guest_documents').update({ live: b.live }).eq('id', id).select('id').maybeSingle())
      if (!practiceToggle && b.resource !== 'exams') return invalid()
      const { data: hw } = await db.from('homeworks').select('lesson_id,lessons!inner(chapters!inner(classes!inner(is_guest_catalog)))')
        .eq('id', id).eq('lessons.chapters.classes.is_guest_catalog', true).maybeSingle()
      if (!hw) return missing()
      const change = practiceToggle ? { allow_guest_practice:b.enabled } : { is_published:b.live }
      return outcome(await db.from('homeworks').update(change).eq('id', id).eq('lesson_id', hw.lesson_id).select('id').maybeSingle())
    }
    if (!['save-chapter','save-lesson','delete-chapter','delete-lesson'].includes(action)) return invalid()
    const classes = await catalog(db)
    const lesson = action.endsWith('lesson')
    const table = db.from(lesson ? 'lessons' : 'chapters')
    const all = classes.flatMap(c => c.chapters)
    if (action.startsWith('delete')) {
      const existing = (lesson ? all.flatMap(ch => ch.lessons) : all).find(row => row.id === id)
      if (!existing) return missing()
      return outcome(await table.delete().eq('id', id).select('id').maybeSingle())
    }
    const cls = classes.find(c => c.id === b.classId)
    const siblings = lesson ? cls?.chapters.find((ch: any) => ch.id === b.chapterId)?.lessons : cls?.chapters
    const title = text(b.name)
    if (!siblings || !title || id && !siblings.some((s: any) => s.id === id)) return invalid()
    if (siblings.some((s: any) => s.id !== id && s.name.toLowerCase() === title.toLowerCase())) {
      return errorResponse('Tên đã tồn tại.', 409)
    }
    const parent = lesson ? { chapter_id: b.chapterId } : { class_id: b.classId }
    return outcome(await (id ? table.update({ title }).eq('id', id)
      : table.insert({ title, ...parent, order_index: (siblings.at(-1)?.order || 0) + 1 })).select('id').maybeSingle())
  } catch (error) {
    console.error('guest-portal', (error as Error).message)
    return failed()
  }
})
