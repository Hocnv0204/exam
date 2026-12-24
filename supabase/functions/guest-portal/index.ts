import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { handleCors, jsonResponse, errorResponse } from '../../shared/response-helper.ts'
import { requireAuth, type AuthenticatedUser } from '../../shared/auth-middleware.ts'
import { createServiceRoleClient } from '../../shared/supabase-client.ts'
import { copyItems, documentPatches, EXPORT_LIMIT, orderedIds, pageFilters, pdfKey, titleList, uuid } from './logic.ts'
import { createStudentSchema } from '../../shared/validators.ts'
import { practice, publicPrompt } from './practice.ts'
import { readSiteContent } from './site-content.ts'
import { visitRateKey, recordGuestEvent } from '../../shared/guest-analytics.ts'

const invalid = () => errorResponse('Thông tin không hợp lệ.', 400)
const missing = () => errorResponse('Không tìm thấy nội dung.', 404)
const forbidden = () => errorResponse('Không có quyền truy cập.', 403)
const failed = () => errorResponse('Không thể xử lý yêu cầu. Vui lòng thử lại.', 500)
const text = (v: unknown) => typeof v === 'string' && v.trim().length <= 120 ? v.trim() : ''

const noStore = { 'Cache-Control': 'no-store' }
const conflict = (message: string) => errorResponse(message, 409)
// Chỉ báo "còn nội dung" khi DB thật sự chặn vì lý do đó; sự cố khác trả 500 để người dùng thử lại.
const notEmpty = (error: any) => error?.code === '23503' || /Protected system class|not empty/.test(error?.message || '')

async function catalog(db: ReturnType<typeof createServiceRoleClient>, admin: boolean) {
  const { data, error } = await db.rpc('guest_catalog', { p_admin: admin })
  if (error) throw error
  return data as any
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
        return error ? failed() : jsonResponse(data, 200, noStore)
      }
      if (resource === 'catalog') return jsonResponse(await catalog(db, admin))
      if (resource === 'site-content') {
        const { data, error } = await db.rpc('guest_site_state')
        if (error) return failed()
        // Bản nháp chỉ dành cho quản trị.
        return jsonResponse(admin ? data : { content: data.published }, 200, noStore)
      }
      if (['account-detail', 'exam-detail'].includes(resource)) {
        if (!admin) return forbidden()
        if (!uuid(params.get('id'))) return invalid()
        const { data, error } = await db.rpc(resource === 'exam-detail' ? 'guest_exam_detail' : 'guest_account_detail', { p_id: params.get('id') })
        if (error) return failed()
        if (!data) return missing()
        if (data.hardest) data.hardest = data.hardest.map(({ prompt, content, ...q }: any) => ({ ...q, text: publicPrompt(prompt, { content }).text.slice(0, 300) }))
        return jsonResponse(data, 200, noStore)
      }
      if (resource === 'learning') {
        if (!user?.isGuest) return forbidden()
        const filter = pageFilters(params)
        if (!filter) return invalid()
        const start = (Number(filter.page)-1)*Number(filter.limit)
        const docs = params.get('kindOfData') === 'documents'
        // Lấy dư một mục để biết còn trang sau hay không.
        const { data,error } = docs
          ? await db.rpc('guest_reading_list',{ p_actor:user.id,p_start:start,p_limit:Number(filter.limit)+1 })
          : await db.from('guest_practice_results').select('summary').order('created_at',{ ascending:false }).order('id')
            .eq('actor',user.id).range(start,start+Number(filter.limit))
        if (error) return failed()
        const items = data.slice(0,Number(filter.limit)).map((r:any) => docs ? r : r.summary)
        if (!docs && !start) {
          const days = await db.rpc('guest_daily_days',{p_actor:user.id})
          if (days.error) return failed()
          return jsonResponse({ items, more:data.length>items.length, days:days.data })
        }
        return jsonResponse({ items, more:data.length>items.length })
      }
      const exporting = resource === 'results-export'
      if (!exporting && !['documents','exams','results','accounts'].includes(resource)) return invalid()
      if ((exporting || resource === 'accounts') && !admin || resource === 'results' && !admin && !user?.isGuest) return forbidden()
      const filter = pageFilters(params, admin)
      if (!filter) return invalid()
      if (admin && resource !== 'documents' && resource !== 'exams') {
        const { data, error } = await db.rpc(resource === 'accounts' ? 'guest_accounts' : 'guest_results', {
          p_filter: exporting ? { ...filter, page: 1, limit: EXPORT_LIMIT } : filter,
        })
        return error ? failed() : jsonResponse(data, 200, noStore)
      }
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
      const { data, error } = await db.rpc('guest_preview', { p_id: id })
      if (error) return failed()
      return data ? jsonResponse({ url: data }) : missing()
    }
    if (action === 'save-learning') {
      if (!user?.isGuest) return forbidden()
      if (!uuid(b.documentId) || (b.favorite !== undefined && typeof b.favorite !== 'boolean') ||
        (b.page !== undefined && (!Number.isInteger(b.page) || b.page<1 || b.page>100000)) ||
        (b.favorite === undefined && !b.viewed && !b.page)) return invalid()
      const { data:doc, error:docError } = await db.rpc('guest_preview',{ p_id:b.documentId })
      if (docError) return failed()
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
      if (!user || user.isGuest) await recordGuestEvent(db, 'download', b.requestId ?? crypto.randomUUID(), { documentId: id })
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
    if (action === 'copy-exams' && typeof b.open === 'boolean') {
      const items = copyItems(b.items)
      if (!items) return invalid()
      // Mỗi đề một giao dịch: đề lỗi không ảnh hưởng đề khác và thử lại riêng được.
      const results = []
      for (const it of items) {
        const { data, error } = await db.rpc('guest_copy_exam', { p_source: it.homeworkId, p_lesson: it.lessonId, p_title: it.title })
        if (error) {
          results.push({ homeworkId: it.homeworkId, error: /Invalid exam/.test(error.message || '')
            ? 'Đề nguồn chưa có câu hỏi hoặc bài học đích không còn.' : 'Chưa sao chép được đề này. Hãy thử lại.' })
          continue
        }
        const opened = b.open && !(await db.from('homeworks').update({ is_published: true }).eq('id', data)).error
        results.push({ homeworkId: it.homeworkId, id: data, live: opened })
      }
      return jsonResponse({ results })
    }
    if (action === 'move-exam' && id && uuid(b.lessonId)) {
      const { data, error } = await db.rpc('guest_move_exam', { p_id: id, p_lesson: b.lessonId })
      if (error) return /INVALID_LESSON/.test(error.message || '') ? conflict('Bài học đích không còn. Hãy tải lại rồi chọn lại.') : failed()
      return data ? jsonResponse({ id }) : missing()
    }
    if (['save-site-draft', 'publish-site'].includes(action)) {
      if (!Number.isInteger(b.version) || b.version < 1) return invalid()
      const draft = action === 'save-site-draft'
      const checked = draft && b.content !== null ? readSiteContent(b.content) : { content: null }
      if (checked.error) return errorResponse(checked.error, 400)
      const { data, error } = draft
        ? await db.rpc('guest_save_site_draft', { p_version: b.version, p_draft: checked.content })
        : await db.rpc('guest_publish_site', { p_version: b.version })
      if (error) return failed()
      return data ? jsonResponse(data) : conflict('Nội dung vừa được sửa ở một cửa sổ khác. Hãy tải lại.')
    }
    if (action === 'update-documents') {
      const items = documentPatches(b.items)
      if (!items) return invalid()
      const { data, error } = await db.rpc('guest_update_documents', { p_items: items })
      if (!error) return jsonResponse(data)
      return /STALE_DOCUMENTS|Invalid document branch/.test(error.message || '')
        ? conflict('Một số tài liệu vừa được chuyển hoặc bài học không còn đúng chương. Chưa có thay đổi nào được lưu.') : failed()
    }
    if (action === 'check-titles') {
      const titles = titleList(b.titles)
      if (!titles) return invalid()
      const { data, error } = await db.rpc('guest_title_matches', { p_titles: titles })
      return error ? failed() : jsonResponse({ matches: data })
    }
    if (action === 'reorder') {
      const ids = orderedIds(b.ids)
      if (!ids || !['track', 'chapter', 'lesson'].includes(b.type) || (b.type !== 'track' && !uuid(b.parentId))) return invalid()
      const { error } = await db.rpc('guest_reorder', { p_type: b.type, p_parent: b.type === 'track' ? null : b.parentId, p_ids: ids })
      if (!error) return jsonResponse({ saved: true })
      return /STALE_ORDER|INVALID_PARENT/.test(error.message || '')
        ? conflict('Mục lục vừa thay đổi ở nơi khác. Hãy tải lại rồi sắp xếp tiếp.') : failed()
    }
    if (action === 'set-visible' && id && typeof b.visible === 'boolean' && ['track', 'chapter'].includes(b.type)) {
      const { data, error } = await db.rpc('guest_set_visible', { p_type: b.type, p_id: id, p_visible: b.visible })
      return error ? failed() : data ? jsonResponse({ saved: true }) : missing()
    }
    if (action === 'save-track') {
      const name = text(b.name)
      if (!name || name.length > 40 || (b.fullName !== undefined && typeof b.fullName !== 'string')
        || (b.fullName || '').trim().length > 120) return invalid()
      const { data, error } = await db.rpc('guest_save_track', { p_id: id ?? null, p_name: name, p_full_name: (b.fullName || '').trim() })
      if (error) return error.code === '23505' ? conflict('Tên kì thi đã tồn tại.') : failed()
      return data ? jsonResponse({ id: data }) : missing()
    }
    if (action === 'delete-track' && id) {
      const { data, error } = await db.rpc('guest_delete_track', { p_id: id })
      if (error) return !notEmpty(error) ? failed() : conflict('Kì thi còn phần thi. Hãy xóa các phần thi trước.')
      return data ? jsonResponse({ id }) : missing()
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
        ...(typeof b.live === 'boolean' && { live: b.live }),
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
    const tree = await catalog(db, true)
    const classes: any[] = [...tree.classes, ...tree.tracks]
    const lesson = action.endsWith('lesson')
    const table = db.from(lesson ? 'lessons' : 'chapters')
    const all = classes.flatMap(c => c.chapters)
    if (action.startsWith('delete')) {
      const existing = (lesson ? all.flatMap((ch: any) => ch.lessons) : all).find((row: any) => row.id === id)
      if (!existing) return missing()
      if (!lesson && tree.tracks.some((t: any) => t.chapters.some((ch: any) => ch.id === id))) {
        const { data, error } = await db.rpc('guest_delete_section', { p_id: id })
        if (error) return !notEmpty(error) ? failed() : conflict('Phần thi còn tài liệu hoặc đề, kể cả bản nháp. Hãy chuyển hoặc xóa trước.')
        return data ? jsonResponse({ id }) : missing()
      }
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
