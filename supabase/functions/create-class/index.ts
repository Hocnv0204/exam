import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { requireAdmin, requireAuth } from '../../shared/auth-middleware.ts'
import { handleCors, jsonResponse, errorResponse } from '../../shared/response-helper.ts'
import {
  createClassSchema,
  updateClassSchema,
  deleteClassSchema,
  removeStudentFromClassSchema,
} from '../../shared/validators.ts'
import {
  fetchLockedStudentIdsForDate,
  fetchLockIntervalsForStudents,
  fetchStudentLockIntervals,
  filterStudentSessionDates,
  isStudentLockedOn,
} from '../../shared/student-lock.ts'
import { fetchAllRows, isFetchAllRowsError } from '../../shared/fetch-all-rows.ts'
import { validatePublicIntroInput } from '../public-intro/logic.ts'

serve(async (req: Request) => {
  const corsRes = handleCors(req)
  if (corsRes) return corsRes

  try {
    const { user, serviceRoleClient } = await requireAuth(req)
    const url = new URL(req.url)
    const action = url.searchParams.get('action')

    // GET: List all classes or get study sessions
    if (req.method === 'GET') {
      if (action === 'get-grade-blocks') {
        const includeStats = url.searchParams.get('includeStats') === 'true'

        if (!includeStats) {
          const { data: blocks, error } = await serviceRoleClient
            .from('grade_blocks')
            .select('*')
            .order('name', { ascending: true })

          if (error) return errorResponse(error.message, 500)
          return jsonResponse(blocks || [])
        }

        // When stats are requested (e.g. for Grade Blocks Management view)
        const [blocksRes, classesRes] = await Promise.all([
          serviceRoleClient
            .from('grade_blocks')
            .select('*')
            .order('name', { ascending: true }),
          serviceRoleClient
            .from('classes')
            .select('id, name, grade_block').eq('is_guest_catalog', false),
        ])

        if (blocksRes.error) return errorResponse(blocksRes.error.message, 500)

        const blocks = blocksRes.data || []
        const classesData = classesRes.data || []

        const qbCountMap: Record<string, number> = {}
        await Promise.all(
          blocks.map(async (b: any) => {
            if (!b.name) return
            const { count } = await serviceRoleClient
              .from('question_bank')
              .select('*', { count: 'exact', head: true })
              .eq('grade_block', b.name)
            qbCountMap[b.name] = count || 0
          })
        )

        const classMap: Record<string, { count: number; names: string[] }> = {}
        classesData.forEach((c: any) => {
          const gb = c.grade_block || '12-Toán'
          if (!classMap[gb]) classMap[gb] = { count: 0, names: [] }
          classMap[gb].count += 1
          if (c.name) classMap[gb].names.push(c.name)
        })

        const enriched = blocks.map((b: any) => ({
          ...b,
          classesCount: classMap[b.name]?.count || 0,
          classesList: classMap[b.name]?.names || [],
          questionsCount: qbCountMap[b.name] || 0,
        }))

        return jsonResponse(enriched)
      }

      if (action === 'get-sessions') {
        const classId = url.searchParams.get('classId')
        const month = url.searchParams.get('month') // format: YYYY-MM
        if (!classId) return errorResponse('Class ID is required', 400)
        
        if (user.role === 'STUDENT' && (!user.classIds || !user.classIds.includes(classId))) {
          return errorResponse('Forbidden: You are not enrolled in this class', 403)
        }
        
        let query = serviceRoleClient
          .from('class_sessions')
          .select('session_date')
          .eq('class_id', classId)
          
        if (month) {
          const startDate = `${month}-01`
          const [year, m] = month.split('-').map(Number)
          const endDate = `${year}-${String(m).padStart(2, '0')}-${String(new Date(year, m, 0).getDate()).padStart(2, '0')}`
          query = query.gte('session_date', startDate).lte('session_date', endDate)
        }
        
        const { data: sessions, error } = await query
        if (error) return errorResponse(error.message, 500)
        
        return jsonResponse((sessions || []).map(s => s.session_date))
      }

      if (action === 'get-student-sessions') {
        const studentId = url.searchParams.get('studentId')
        const classId = url.searchParams.get('classId')
        const month = url.searchParams.get('month') // format: YYYY-MM
        if (!studentId || !classId) return errorResponse('studentId and classId are required', 400)
        
        if (user.role === 'STUDENT' && user.id !== studentId) {
          return errorResponse('Forbidden: Cannot view other student sessions', 403)
        }
        
        let query = serviceRoleClient
          .from('student_sessions')
          .select('session_date, is_paid')
          .eq('student_id', studentId)
          .eq('class_id', classId)
          
        if (month) {
          const startDate = `${month}-01`
          const [year, m] = month.split('-').map(Number)
          const endDate = `${year}-${String(m).padStart(2, '0')}-${String(new Date(year, m, 0).getDate()).padStart(2, '0')}`
          query = query.gte('session_date', startDate).lte('session_date', endDate)
        }
        
        const { data: sessions, error } = await query
        if (error) return errorResponse(error.message, 500)
        let intervals
        try { intervals = await fetchStudentLockIntervals(serviceRoleClient, studentId) }
        catch (err) { return errorResponse((err as Error).message, 500) }
        const formatted = (sessions || []).filter(s => !isStudentLockedOn(studentId, s.session_date, intervals)).map(s => ({
          sessionDate: s.session_date,
          isPaid: s.is_paid
        }))
        return jsonResponse(formatted)
      }

      if (action === 'get-telegram-config') {
        if (user.role !== 'ADMIN') return errorResponse('Forbidden: Admin access required', 403)
        const classId = url.searchParams.get('classId')
        if (!classId) return errorResponse('Class ID is required', 400)
        
        const { data, error } = await serviceRoleClient
          .from('telegram_configs')
          .select('*')
          .eq('class_id', classId)
          .single()

        if (error && error.code !== 'PGRST116') {
          return errorResponse(error.message, 500)
        }

        return jsonResponse(data || null)
      }

      if (action === 'get-attendance') {
        if (user.role !== 'ADMIN') return errorResponse('Forbidden: Admin access required', 403)
        const classId = url.searchParams.get('classId')
        const date = url.searchParams.get('date') // YYYY-MM-DD
        if (!classId || !date) return errorResponse('classId and date are required', 400)

        // Fetch class info
        const { data: classData, error: classErr } = await serviceRoleClient
          .from('classes')
          .select('id, name, tuition_fee, is_archived, grade_block, public_listed, public_schedule, max_students')
          .eq('id', classId)
          .single()

        if (classErr) return errorResponse(classErr.message, 500)

        // Fetch students enrolled in this class with their status, session and student_sessions for that date
        const [studentClassesData, legacyStudentsData, sessionRes, studentSessionsRes] = await Promise.all([
          fetchAllRows(() =>
            serviceRoleClient
              .from('student_classes')
              .select('student_id, status, profiles:student_id(id, username, full_name, role)')
              .eq('class_id', classId)
              .order('student_id')
          ),
          fetchAllRows(() =>
            serviceRoleClient
              .from('profiles')
              .select('id, username, full_name, role')
              .eq('class_id', classId)
              .eq('role', 'STUDENT')
              .order('id')
          ),
          serviceRoleClient
            .from('attendance_sessions')
            .select('id, class_id, session_date, note, fee_per_session, created_at, updated_at')
            .eq('class_id', classId)
            .eq('session_date', date)
            .maybeSingle(),
          serviceRoleClient
            .from('student_sessions')
            .select('id, student_id, session_date, is_paid')
            .eq('class_id', classId)
            .eq('session_date', date)
        ])

        const studentMap = new Map<string, { id: string; username: string; fullName: string; status: string }>()
        
        for (const sc of studentClassesData) {
          const prof = (sc as any).profiles
          if (prof && prof.role === 'STUDENT') {
            studentMap.set(prof.id, {
              id: prof.id,
              username: prof.username,
              fullName: prof.full_name || prof.username,
              status: sc.status || 'ACTIVE'
            })
          }
        }
        for (const ls of legacyStudentsData) {
          if (!studentMap.has(ls.id)) {
            studentMap.set(ls.id, {
              id: ls.id,
              username: ls.username,
              fullName: ls.full_name || ls.username,
              status: 'ACTIVE'
            })
          }
        }

        // Học sinh bị khóa đúng ngày này không còn thuộc phạm vi điểm danh.
        // Buổi pre-lock vẫn hiển thị bình thường.
        let lockedStudentIds = new Set<string>()
        try {
          lockedStudentIds = await fetchLockedStudentIdsForDate(
            serviceRoleClient,
            Array.from(studentMap.keys()),
            date,
          )
        } catch (lockErr) {
          return errorResponse((lockErr as Error).message, 500)
        }

        const session = sessionRes.data || null
        let records: any[] = []
        if (session) {
          const { data: recData } = await serviceRoleClient
            .from('attendance_records')
            .select('id, session_id, student_id, is_present, fee_amount, payment_status, paid_at')
            .eq('session_id', session.id)
          records = recData || []
        }

        const recordMap = new Map<string, any>()
        records.forEach(r => recordMap.set(r.student_id, r))

        const studentSessionsMap = new Map<string, any>()
        ;(studentSessionsRes.data || []).forEach((ss: any) => studentSessionsMap.set(ss.student_id, ss))

        const tuitionFee = Number(classData.tuition_fee || 0)
        const feePerSession = session ? Number(session.fee_per_session || tuitionFee) : tuitionFee

        const students = Array.from(studentMap.values())
          .filter(s => !lockedStudentIds.has(s.id))
          .map(s => {
          const rec = recordMap.get(s.id)
          const sSess = studentSessionsMap.get(s.id)

          let isPresent = false
          let paymentStatus = 'none'
          let paidAt = null
          let feeAmount = feePerSession
          let recordId = rec ? rec.id : null

          if (rec) {
            isPresent = rec.is_present === true
            paymentStatus = rec.payment_status || 'none'
            paidAt = rec.paid_at || null
            feeAmount = Number(rec.fee_amount || feePerSession)
            if (sSess && sSess.is_paid && paymentStatus !== 'paid') {
              paymentStatus = 'paid'
            }
          } else if (sSess) {
            // Ticked from student calendar (#student-details)
            isPresent = true
            paymentStatus = sSess.is_paid ? 'paid' : 'unpaid'
            feeAmount = feePerSession
          }

          return {
            studentId: s.id,
            username: s.username,
            fullName: s.fullName,
            status: s.status, // ACTIVE / PAUSED
            isPresent,
            feeAmount,
            paymentStatus,
            paidAt,
            recordId
          }
        })

        return jsonResponse({
          session: session || ((studentSessionsRes.data || []).length > 0 ? {
            id: `session-${date}`,
            class_id: classId,
            session_date: date,
            note: null,
            fee_per_session: feePerSession,
            source: 'student_sessions'
          } : null),
          classInfo: {
            id: classData.id,
            name: classData.name,
            tuitionFee,
            isArchived: classData.is_archived || false,
            gradeBlock: classData.grade_block || '12-Toán',
            publicListed: classData.public_listed ?? false,
            publicSchedule: classData.public_schedule || [],
            maxStudents: classData.max_students ?? null
          },
          students
        })
      }

      if (action === 'get-attendance-history') {
        if (user.role !== 'ADMIN') return errorResponse('Forbidden: Admin access required', 403)
        const classId = url.searchParams.get('classId')
        if (!classId) return errorResponse('classId is required', 400)
        const monthParam = url.searchParams.get('month')
        const hasPaging = monthParam !== null || url.searchParams.get('page') !== null || url.searchParams.get('pageSize') !== null
        const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1)
        const pageSize = Math.min(100, Math.max(1, parseInt(url.searchParams.get('pageSize') || '10', 10) || 10))
        if (monthParam !== null && monthParam !== '' && !/^\d{4}-\d{2}$/.test(monthParam)) {
          return errorResponse('month phải có dạng YYYY-MM', 400)
        }

        const { data, error } = await serviceRoleClient.rpc('fn_get_class_attendance_history', {
          p_class_id: classId,
          p_month: monthParam || null,
          p_page: page,
          p_page_size: pageSize,
          p_has_paging: hasPaging
        })
        if (error) return errorResponse(error.message, 500)
        return jsonResponse(data)
      }
      if (action === 'get-class-kpi-stats') {
        if (user.role !== 'ADMIN') return errorResponse('Forbidden: Admin access required', 403)
        const classId = url.searchParams.get('classId')
        if (!classId) return errorResponse('classId is required', 400)

        const { data, error } = await serviceRoleClient.rpc('fn_get_class_kpi_stats', {
          p_class_id: classId,
          p_now: new Date().toISOString()
        })
        if (error) return errorResponse(error.message, 500)
        return jsonResponse(data)
      }
      if (action === 'get-class-debt-summary') {
        if (user.role !== 'ADMIN') return errorResponse('Forbidden: Admin access required', 403)
        const classId = url.searchParams.get('classId')
        if (!classId) return errorResponse('classId is required', 400)

        const { data, error } = await serviceRoleClient.rpc('fn_get_class_debt_summary', {
          p_class_id: classId
        })
        if (error) return errorResponse(error.message, 500)
        return jsonResponse(data)
      }

      if (action === 'list-transactions') {
        if (user.role !== 'ADMIN') return errorResponse('Forbidden: Admin access required', 403)
        const classId = url.searchParams.get('classId')
        const studentId = url.searchParams.get('studentId')
        const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit') || '50', 10)))
        let query = serviceRoleClient
          .from('tuition_transactions')
          .select('id, student_id, class_id, type, amount, balance_after, receipt_no, note, created_at, profiles:student_id(username, full_name), classes:class_id(name)')
          .order('created_at', { ascending: false })
          .limit(limit)
        if (classId) query = query.eq('class_id', classId)
        if (studentId) query = query.eq('student_id', studentId)
        const { data, error } = await query
        if (error) return errorResponse(error.message, 500)
        return jsonResponse((data || []).map((t: any) => ({
          id: t.id,
          studentId: t.student_id,
          studentName: t.profiles?.full_name || t.profiles?.username || '',
          username: t.profiles?.username || '',
          classId: t.class_id,
          className: (t as any).classes?.name || '',
          type: t.type,
          amount: Number(t.amount),
          balanceAfter: t.balance_after !== null ? Number(t.balance_after) : null,
          receiptNo: t.receipt_no,
          note: t.note,
          createdAt: t.created_at
        })))
      }

      if (user.role === 'ADMIN') {
        const { data: classes, error } = await serviceRoleClient
          .from('classes')
          .select(`
            *,
            student_classes (
              student_id,
              profiles:student_id!inner(is_locked)
            )
          `)
          .eq('is_guest_catalog', false)
          .eq('student_classes.profiles.is_locked', false)
          .order('created_at', { ascending: false })

        if (error) return errorResponse(error.message, 500)
        
        const formatted = (classes || []).map(c => {
          const { student_classes, ...rest } = c
          return {
            ...rest,
            gradeBlock: c.grade_block || '12-Toán',
            tuitionFee: c.tuition_fee ? Number(c.tuition_fee) : 0,
            studentsCount: student_classes ? student_classes.length : 0,
            publicListed: c.public_listed ?? false,
            publicSchedule: c.public_schedule || [],
            maxStudents: c.max_students ?? null
          }
        })
        return jsonResponse(formatted)
      } else {
        // STUDENT: Use user.classIds from requireAuth context
        const enrolledClassIds = user.classIds || []
        if (enrolledClassIds.length === 0) {
          return jsonResponse([])
        }

        const { data: studentClasses, error } = await serviceRoleClient
          .from('classes')
          .select(`
            *,
            student_classes (
              student_id,
              profiles:student_id!inner(is_locked)
            )
          `)
          .eq('student_classes.profiles.is_locked', false)
          .eq('is_guest_catalog', false)
          .in('id', enrolledClassIds)

        if (error) return jsonResponse([])
        
        const formatted = (studentClasses || []).map(c => {
          const { student_classes, ...rest } = c
          return {
            ...rest,
            gradeBlock: c.grade_block || '12-Toán',
            tuitionFee: c.tuition_fee ? Number(c.tuition_fee) : 0,
            studentsCount: student_classes ? student_classes.length : 0,
            publicListed: c.public_listed ?? false,
            publicSchedule: c.public_schedule || [],
            maxStudents: c.max_students ?? null
          }
        })
        return jsonResponse(formatted)
      }
    }

    // Role Guard: Write Operations (POST, PUT, DELETE) are Admin-only
    if (user.role !== 'ADMIN') {
      return errorResponse('Forbidden: Only admins can manage classes', 403)
    }

    // POST: Create Class or Set Sessions
    if (req.method === 'POST') {
      if (action === 'set-sessions') {
        const body = await req.json()
        const { classId, sessionDates, month } = body // sessionDates: array of 'YYYY-MM-DD'
        if (!classId || !Array.isArray(sessionDates) || !month) {
          return errorResponse('classId, month and sessionDates are required', 400)
        }
        
        const startDate = `${month}-01`
        const [year, m] = month.split('-').map(Number)
        const endDate = `${year}-${String(m).padStart(2, '0')}-${String(new Date(year, m, 0).getDate()).padStart(2, '0')}`
        
        const { error: deleteError } = await serviceRoleClient
          .from('class_sessions')
          .delete()
          .eq('class_id', classId)
          .gte('session_date', startDate)
          .lte('session_date', endDate)
          
        if (deleteError) return errorResponse(deleteError.message, 500)
        
        if (sessionDates.length > 0) {
          const inserts = sessionDates.map(date => ({
            class_id: classId,
            session_date: date
          }))
          const { error: insertError } = await serviceRoleClient
            .from('class_sessions')
            .insert(inserts)
            
          if (insertError) return errorResponse(insertError.message, 500)
        }
        
        return jsonResponse({ message: 'Sessions updated successfully' })
      }

      if (action === 'set-student-sessions') {
        const body = await req.json()
        const { studentId, classId, sessionDates, month } = body
        if (!studentId || !classId || !Array.isArray(sessionDates) || !month) {
          return errorResponse('studentId, classId, month and sessionDates are required', 400)
        }

        // Interval khóa là lịch sử bền vững: chặn cả khi tài khoản đã mở khóa,
        // nhưng vẫn cho sửa các ngày pre-lock.
        let lockIntervals: Awaited<ReturnType<typeof fetchStudentLockIntervals>>
        try {
          lockIntervals = await fetchStudentLockIntervals(serviceRoleClient, studentId)
        } catch (lockErr) {
          return errorResponse((lockErr as Error).message, 500)
        }
        const requestedDates = sessionDates
          .map((s: any) => (typeof s === 'string' ? s : s?.date))
          .filter((d: any): d is string => typeof d === 'string' && d.length > 0)
        const { allowed: allowedDates, skipped: skippedLockedDates } =
          filterStudentSessionDates(requestedDates, lockIntervals)
        const allowedDateSet = new Set(allowedDates)
        const effectiveSessionDates = sessionDates.filter((s: any) => {
          const date = typeof s === 'string' ? s : s?.date
          return typeof date === 'string' && allowedDateSet.has(date)
        })
        
        const startDate = `${month}-01`
        const [year, m] = month.split('-').map(Number)
        const endDate = `${year}-${String(m).padStart(2, '0')}-${String(new Date(year, m, 0).getDate()).padStart(2, '0')}`
        
        const { error: deleteError } = await serviceRoleClient
          .from('student_sessions')
          .delete()
          .eq('student_id', studentId)
          .eq('class_id', classId)
          .gte('session_date', startDate)
          .lte('session_date', endDate)
          
        if (deleteError) return errorResponse(deleteError.message, 500)
        
        if (effectiveSessionDates.length > 0) {
          const inserts = effectiveSessionDates.map((s: any) => {
            if (typeof s === 'string') {
              return {
                student_id: studentId,
                class_id: classId,
                session_date: s,
                is_paid: false
              }
            }
            const isPaidVal = s.isPaid === true || s.isPaid === 'true' || s.is_paid === true || s.is_paid === 'true'
            return {
              student_id: studentId,
              class_id: classId,
              session_date: s.date,
              is_paid: isPaidVal
            }
          })
          const { error: insertError } = await serviceRoleClient
            .from('student_sessions')
            .insert(inserts)
            
          if (insertError) {
            if (isLockedStudentError(insertError)) {
              return errorResponse(
                'Không thể thêm buổi học: có ngày thuộc khoảng khóa tài khoản của học sinh.',
                409,
              )
            }
            return errorResponse(insertError.message, 500)
          }
        }
        
        return jsonResponse({
          message: 'Student sessions updated successfully',
          skippedLockedDates: skippedLockedDates.length
        })
      }

      if (action === 'save-attendance') {
        const body = await req.json()
        const { classId, sessionDate, note, records, sendTelegram } = body

        if (!classId || !sessionDate || !Array.isArray(records)) {
          return errorResponse('classId, sessionDate and records array are required', 400)
        }

        // Pre-filter để không gửi học sinh đang khóa đúng ngày này vào RPC.
        // RPC + trigger vẫn là guard cuối (chống race với thao tác khóa).
        let lockedStudentIds = new Set<string>()
        try {
          lockedStudentIds = await fetchLockedStudentIdsForDate(
            serviceRoleClient,
            records.map((r: any) => r?.studentId).filter(Boolean),
            sessionDate,
          )
        } catch (lockErr) {
          return errorResponse((lockErr as Error).message, 500)
        }
        const effectiveRecords = records.filter((r: any) => !lockedStudentIds.has(r?.studentId))
          // Khóa profile trong RPC theo thứ tự ổn định để tránh deadlock khi hai
          // lớp có chung học sinh được điểm danh đồng thời.
          .sort((a: any, b: any) => String(a?.studentId || '').localeCompare(String(b?.studentId || '')))
        const preSkippedLockedCount = records.length - effectiveRecords.length

        // 1. Try atomic PostgreSQL RPC first
        let sessionResult: any = null

        const { data: rpcData, error: rpcErr } = await serviceRoleClient.rpc('fn_save_attendance', {
          p_class_id: classId,
          p_session_date: sessionDate,
          p_note: note || null,
          p_records: effectiveRecords.map((r: any) => ({
            student_id: r.studentId,
            is_present: r.isPresent === true
          })),
          p_created_by: user.id
        })

        if (!rpcErr && rpcData?.success) {
          sessionResult = {
            ...rpcData,
            skippedLockedCount: Number(rpcData.skippedLockedCount || 0) + preSkippedLockedCount
          }
        } else if (rpcErr && isMissingRpcError(rpcErr)) {
          // JS Fallback chỉ khi remote chưa có fn_save_attendance. Trigger khóa
          // trong migration vẫn là lớp bảo vệ cuối nếu có ghi đồng thời.
          const { data: cls } = await serviceRoleClient
            .from('classes')
            .select('tuition_fee')
            .eq('id', classId)
            .single()

          const tuitionFee = Number(cls?.tuition_fee || 0)

          // Upsert attendance_sessions
          const { data: existingSession } = await serviceRoleClient
            .from('attendance_sessions')
            .select('id, fee_per_session')
            .eq('class_id', classId)
            .eq('session_date', sessionDate)
            .maybeSingle()

          let sessionId = existingSession?.id
          let feePerSession = existingSession ? Number(existingSession.fee_per_session) : tuitionFee

          if (sessionId) {
            await serviceRoleClient
              .from('attendance_sessions')
              .update({ note: note || null, updated_at: new Date().toISOString() })
              .eq('id', sessionId)
          } else {
            const { data: newSess, error: sessErr } = await serviceRoleClient
              .from('attendance_sessions')
              .insert({
                class_id: classId,
                session_date: sessionDate,
                note: note || null,
                fee_per_session: feePerSession,
                created_by: user.id
              })
              .select('id')
              .single()

            if (sessErr) return errorResponse(sessErr.message, 500)
            sessionId = newSess.id
          }

          // Sync class_sessions
          await serviceRoleClient
            .from('class_sessions')
            .upsert({ class_id: classId, session_date: sessionDate }, { onConflict: 'class_id,session_date' })

          // Upsert records — batch toàn bộ điểm danh trong 3 query thay vì 3 query/học sinh
          const recordStudentIds = effectiveRecords.map((r: any) => r.studentId).filter(Boolean)

          const { data: existingRecs } = recordStudentIds.length > 0
            ? await serviceRoleClient
                .from('attendance_records')
                .select('student_id, payment_status, paid_at')
                .eq('session_id', sessionId)
                .in('student_id', recordStudentIds)
            : { data: [] as any[] }

          const existingRecMap = new Map<string, { payment_status: string; paid_at: string | null }>()
          for (const rec of (existingRecs || [])) {
            existingRecMap.set(rec.student_id, rec)
          }

          // Dùng Map theo student_id để tránh trùng khóa trong cùng 1 câu upsert
          const attendanceRowMap = new Map<string, any>()
          const presentSessionMap = new Map<string, any>()

          for (const r of effectiveRecords) {
            const isPresent = r.isPresent === true
            const studentId = r.studentId
            const existingRec = existingRecMap.get(studentId)

            let status = 'none'
            let fee = 0
            let paidAt: string | null = null

            if (isPresent) {
              fee = feePerSession
              if (existingRec?.payment_status === 'paid') {
                status = 'paid'
                paidAt = existingRec.paid_at
              } else if (existingRec?.payment_status === 'waived') {
                status = 'waived'
              } else {
                status = 'unpaid'
              }

              presentSessionMap.set(studentId, {
                student_id: studentId,
                class_id: classId,
                session_date: sessionDate,
                is_paid: status === 'paid'
              })
            } else {
              presentSessionMap.delete(studentId)
            }

            attendanceRowMap.set(studentId, {
              session_id: sessionId,
              student_id: studentId,
              is_present: isPresent,
              fee_amount: fee,
              payment_status: status,
              paid_at: paidAt,
              updated_at: new Date().toISOString()
            })
          }

          const presentSessionRows = Array.from(presentSessionMap.values())
          const attendanceRows = Array.from(attendanceRowMap.values())
          const absentStudentIds = attendanceRows
            .filter((row) => row.is_present !== true)
            .map((row) => row.student_id)

          if (presentSessionRows.length > 0) {
            const { error: ssErr } = await serviceRoleClient
              .from('student_sessions')
              .upsert(presentSessionRows, { onConflict: 'student_id,class_id,session_date' })
            if (ssErr) return errorResponse(lockAwareErrorMessage(ssErr), isLockedStudentError(ssErr) ? 409 : 500)
          }

          if (absentStudentIds.length > 0) {
            const { error: ssDelErr } = await serviceRoleClient
              .from('student_sessions')
              .delete()
              .in('student_id', absentStudentIds)
              .eq('class_id', classId)
              .eq('session_date', sessionDate)
            if (ssDelErr) return errorResponse(lockAwareErrorMessage(ssDelErr), isLockedStudentError(ssDelErr) ? 409 : 500)
          }

          if (attendanceRows.length > 0) {
            const { error: arErr } = await serviceRoleClient
              .from('attendance_records')
              .upsert(attendanceRows, { onConflict: 'session_id,student_id' })
            if (arErr) return errorResponse(lockAwareErrorMessage(arErr), isLockedStudentError(arErr) ? 409 : 500)
          }

          sessionResult = {
            success: true,
            sessionId,
            sessionDate,
            feePerSession,
            presentCount: effectiveRecords.filter((r: any) => r.isPresent).length,
            absentCount: effectiveRecords.filter((r: any) => !r.isPresent).length,
            skippedLockedCount: preSkippedLockedCount
          }
        } else {
          const message = String(rpcErr?.message || '')
          if (/ATTENDANCE_LOCKED_STUDENT/.test(message)) {
            return errorResponse(
              'Không thể điểm danh: học sinh đang bị khóa trong ngày này (buổi khóa không được tính lại khi mở khóa).',
              409,
            )
          }
          return errorResponse(message || 'Không thể lưu điểm danh', 500)
        }

        // Send Telegram notification if enabled (chạy nền, không chặn response)
        if (sendTelegram !== false) {
          const presentCount = effectiveRecords.filter((r: any) => r.isPresent).length
          const totalCount = effectiveRecords.length
          const absentIds = effectiveRecords.filter((r: any) => !r.isPresent).map((r: any) => r.studentId)

          const sendNotifyTask = async () => {
            try {
              let absentNames: string[] = []
              if (absentIds.length > 0) {
                const { data: absentProfiles } = await serviceRoleClient
                  .from('profiles')
                  .select('full_name, username')
                  .in('id', absentIds)

                absentNames = (absentProfiles || []).map((p: any) => p.full_name || p.username)
              }

              await sendTelegramAttendanceNotification(
                serviceRoleClient,
                classId,
                sessionDate,
                presentCount,
                totalCount,
                absentNames,
                note
              )
            } catch (e: any) {
              console.warn('[create-class] Telegram notification error:', e)
            }
          }

          // @ts-ignore EdgeRuntime is available in Supabase Edge Functions
          if (typeof EdgeRuntime !== 'undefined' && typeof EdgeRuntime.waitUntil === 'function') {
            EdgeRuntime.waitUntil(sendNotifyTask())
          } else {
            sendNotifyTask().catch((e: any) => console.warn('[create-class] Telegram notification error:', e))
          }
        }

        return jsonResponse(sessionResult)
      }

      if (action === 'mark-tuition-paid') {
        const body = await req.json()
        const { recordIds, status, classId, studentId, sessionDate } = body

        const newStatus = status || 'paid'
        const isPaid = newStatus === 'paid'
        const paidAt = isPaid ? new Date().toISOString() : null

        // 1. If specific student session by date
        if (classId && studentId && sessionDate) {
          let lockedStudentIds = new Set<string>()
          try {
            lockedStudentIds = await fetchLockedStudentIdsForDate(
              serviceRoleClient,
              [studentId],
              sessionDate,
            )
          } catch (lockErr) {
            return errorResponse((lockErr as Error).message, 500)
          }
          if (lockedStudentIds.has(studentId)) {
            return errorResponse(
              'Không thể thu học phí: học sinh đang bị khóa trong ngày này.',
              409,
            )
          }

          const { error: ssErr } = await serviceRoleClient
            .from('student_sessions')
            .update({ is_paid: isPaid })
            .eq('student_id', studentId)
            .eq('class_id', classId)
            .eq('session_date', sessionDate)
          if (ssErr) return errorResponse(lockAwareErrorMessage(ssErr), isLockedStudentError(ssErr) ? 409 : 500)

          const { data: recs } = await serviceRoleClient
            .from('attendance_records')
            .select('id, attendance_sessions!inner(class_id, session_date)')
            .eq('attendance_sessions.class_id', classId)
            .eq('attendance_sessions.session_date', sessionDate)
            .eq('student_id', studentId)

          if (recs && recs.length > 0) {
            const { error: recErr } = await serviceRoleClient
              .from('attendance_records')
              .update({
                payment_status: newStatus,
                paid_at: paidAt,
                updated_at: new Date().toISOString()
              })
              .in('id', recs.map((r: any) => r.id))
            if (recErr) return errorResponse(lockAwareErrorMessage(recErr), isLockedStudentError(recErr) ? 409 : 500)
          }

          return jsonResponse({ success: true })
        }

        // 2. If entire class
        if (classId && !studentId && (!recordIds || recordIds.length === 0)) {
          const { error: ssErr } = await serviceRoleClient
            .from('student_sessions')
            .update({ is_paid: isPaid })
            .eq('class_id', classId)
            .eq('is_paid', !isPaid)
          if (ssErr) return errorResponse(lockAwareErrorMessage(ssErr), isLockedStudentError(ssErr) ? 409 : 500)

          const { data: recs } = await serviceRoleClient
            .from('attendance_records')
            .select('id, attendance_sessions!inner(class_id)')
            .eq('attendance_sessions.class_id', classId)
            .eq('payment_status', 'unpaid')

          if (recs && recs.length > 0) {
            const { error: recErr } = await serviceRoleClient
              .from('attendance_records')
              .update({
                payment_status: newStatus,
                paid_at: paidAt,
                updated_at: new Date().toISOString()
              })
              .in('id', recs.map((r: any) => r.id))
            if (recErr) return errorResponse(lockAwareErrorMessage(recErr), isLockedStudentError(recErr) ? 409 : 500)
          }

          return jsonResponse({ success: true })
        }

        // 3. If recordIds array
        if (Array.isArray(recordIds) && recordIds.length > 0) {
          const { error: updErr } = await serviceRoleClient
            .from('attendance_records')
            .update({
              payment_status: newStatus,
              paid_at: paidAt,
              updated_at: new Date().toISOString()
            })
            .in('id', recordIds)

          if (updErr) {
            if (/ATTENDANCE_LOCKED_STUDENT/.test(String(updErr.message || ''))) {
              return errorResponse(
                'Không thể thu học phí: có buổi thuộc khoảng khóa tài khoản của học sinh.',
                409,
              )
            }
            return errorResponse(updErr.message, 500)
          }

          // Lấy 1 lần dữ liệu cần cho cả đồng bộ student_sessions và ghi sổ thu tay
          const { data: affectedRecords } = await serviceRoleClient
            .from('attendance_records')
            .select('student_id, fee_amount, attendance_sessions!inner(class_id, session_date)')
            .in('id', recordIds)

          // Gom theo (class_id, session_date) để mỗi buổi chỉ cần 1 câu update
          const sessionGroups = new Map<string, { classId: string; sessionDate: string; studentIds: string[] }>()
          for (const r of (affectedRecords || [])) {
            const sess = (r as any).attendance_sessions
            if (!sess?.class_id || !sess?.session_date) continue
            const key = `${sess.class_id}|${sess.session_date}`
            const group = sessionGroups.get(key) || {
              classId: sess.class_id,
              sessionDate: sess.session_date,
              studentIds: []
            }
            group.studentIds.push(r.student_id)
            sessionGroups.set(key, group)
          }

          const sessionUpdateResults = await Promise.all(
            Array.from(sessionGroups.values()).map((group) =>
              serviceRoleClient
                .from('student_sessions')
                .update({ is_paid: isPaid })
                .in('student_id', group.studentIds)
                .eq('class_id', group.classId)
                .eq('session_date', group.sessionDate)
            )
          )
          const sessionUpdateError = sessionUpdateResults.find((r: any) => r?.error)?.error
          if (sessionUpdateError) {
            if (/ATTENDANCE_LOCKED_STUDENT/.test(String(sessionUpdateError.message || ''))) {
              return errorResponse(
                'Không thể thu học phí: có buổi thuộc khoảng khóa tài khoản của học sinh.',
                409,
              )
            }
            return errorResponse(sessionUpdateError.message, 500)
          }

          // Ghi sổ thu tay (manual_collect) khi đánh dấu đã đóng
          if (isPaid) {
            try {
              const rows = (affectedRecords || []).map((r: any) => ({
                student_id: r.student_id,
                class_id: (r as any).attendance_sessions?.class_id || classId || null,
                type: 'manual_collect',
                amount: Number(r.fee_amount || 0),
                receipt_no: 'BL-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + crypto.randomUUID().slice(0, 6).toUpperCase(),
                note: 'Thu học phí thủ công' + (classId ? '' : ''),
                created_by: user.id
              }))
              if (rows.length > 0) await serviceRoleClient.from('tuition_transactions').insert(rows)
            } catch (_) {}
          }

          return jsonResponse({ success: true, updatedCount: recordIds.length })
        }

        return errorResponse('Invalid parameters for mark-tuition-paid', 400)
      }

      if (action === 'mark-student-tuition-paid') {
        const body = await req.json()
        const { classId, studentId } = body
        if (!classId || !studentId) return errorResponse('classId and studentId are required', 400)

        // Toàn bộ việc thu nợ (student_sessions + attendance_records + ledger)
        // chạy trong một transaction ở DB. Lỗi trigger khóa hoặc lỗi ghi sổ
        // sẽ rollback toàn bộ thay vì để trạng thái nửa vời như code cũ.
        const { data: collectResult, error: collectErr } = await serviceRoleClient
          .rpc('fn_collect_student_tuition', {
            p_class_id: classId,
            p_student_id: studentId,
            p_actor_id: user.id,
            p_receipt_no: generateTuitionReceiptNo(),
          })

        if (collectErr) {
          return errorResponse(
            lockAwareErrorMessage(collectErr),
            isLockedStudentError(collectErr) ? 409 : 500,
          )
        }

        return jsonResponse({
          success: true,
          updatedCount: Number(collectResult?.updated_records || 0),
        })
      }

      if (action === 'collect-class-tuition') {
        if (user.role !== 'ADMIN') return errorResponse('Forbidden: Admin access required', 403)
        const body = await req.json().catch(() => ({}))
        const { classId } = body
        if (!classId) return errorResponse('classId is required', 400)

        // Cùng định nghĩa nợ với get-class-debt-summary: present + chưa đóng
        // và không waived, đã loại các buổi thuộc khoảng khóa tài khoản.
        let debtRows: Array<{ studentId: string; debt: number }>
        try {
          debtRows = await loadClassDebtStudents(serviceRoleClient, classId)
        } catch (err) {
          return errorResponse((err as Error).message, 500)
        }

        const collected: Array<{ studentId: string; amount: number; updatedCount: number }> = []
        const skipped: Array<{ studentId: string; reason: string }> = []

        // Mỗi học sinh là một transaction riêng. Không retry: lỗi được báo
        // lại trong skipped để admin xử lý thủ công.
        for (const row of debtRows) {
          const { data: collectResult, error: collectErr } = await serviceRoleClient
            .rpc('fn_collect_student_tuition', {
              p_class_id: classId,
              p_student_id: row.studentId,
              p_actor_id: user.id,
              p_receipt_no: generateTuitionReceiptNo(),
            })

          if (collectErr) {
            skipped.push({
              studentId: row.studentId,
              reason: isLockedStudentError(collectErr)
                ? 'Học sinh đang bị khóa tài khoản, không thể thu học phí.'
                : String(collectErr.message || 'Thu học phí thất bại'),
            })
            continue
          }

          collected.push({
            studentId: row.studentId,
            amount: Number(collectResult?.amount || 0),
            updatedCount: Number(collectResult?.updated_records || 0),
          })
        }

        return jsonResponse({ success: true, collected, skipped })
      }

      if (action === 'waive-tuition') {
        const body = await req.json()
        const { recordIds, classId, studentId, reason } = body
        const nowIso = new Date().toISOString()
        let targetIds: string[] = Array.isArray(recordIds) ? recordIds : []
        if (targetIds.length === 0 && classId && studentId) {
          const { data: unpaid } = await serviceRoleClient
            .from('attendance_records')
            .select('id, attendance_sessions!inner(class_id)')
            .eq('attendance_sessions.class_id', classId)
            .eq('student_id', studentId)
            .eq('is_present', true)
            .eq('payment_status', 'unpaid')
          targetIds = (unpaid || []).map((r: any) => r.id)
        }
        if (targetIds.length === 0) return errorResponse('Không có buổi chưa đóng nào để miễn', 400)
        const { data: recs } = await serviceRoleClient
          .from('attendance_records')
          .select('id, student_id, fee_amount, attendance_sessions!inner(class_id, session_date)')
          .in('id', targetIds)
        const { error: waiveErr } = await serviceRoleClient
          .from('attendance_records')
          .update({ payment_status: 'waived', paid_at: null, updated_at: nowIso })
          .in('id', targetIds)
        if (waiveErr) return errorResponse(lockAwareErrorMessage(waiveErr), isLockedStudentError(waiveErr) ? 409 : 500)
        // Ghi sổ miễn (không thu tiền, amount = +fee được miễn để đối chiếu)
        try {
          const rows = (recs || []).map((r: any) => ({
            student_id: r.student_id,
            class_id: (r as any).attendance_sessions?.class_id || classId || null,
            type: 'waive',
            amount: Number(r.fee_amount || 0),
            receipt_no: 'BL-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + crypto.randomUUID().slice(0, 6).toUpperCase(),
            note: (reason ? reason + ' | ' : '') + 'Miễn học phí buổi ' + ((r as any).attendance_sessions?.session_date || ''),
            created_by: user.id
          }))
          if (rows.length > 0) await serviceRoleClient.from('tuition_transactions').insert(rows)
        } catch (_) {}
        return jsonResponse({ success: true, updatedCount: targetIds.length })
      }

      if (action === 'update-student-class-status') {
        const body = await req.json()
        const { classId, studentId, status } = body
        if (!classId || !studentId || !['ACTIVE', 'PAUSED'].includes(status)) {
          return errorResponse('classId, studentId and valid status (ACTIVE/PAUSED) are required', 400)
        }

        if (status === 'ACTIVE') {
          const { data: profile, error: profileErr } = await serviceRoleClient
            .from('profiles').select('is_locked').eq('id', studentId).maybeSingle()
          if (profileErr) return errorResponse(profileErr.message, 500)
          if (profile?.is_locked) return errorResponse('Tài khoản đang khóa, không thể chuyển sang Đang học', 409)
        }

        const { error } = await serviceRoleClient
          .from('student_classes')
          .update({ status, lock_interval_id: null })
          .eq('class_id', classId)
          .eq('student_id', studentId)

        if (error) return errorResponse(error.message, 500)
        return jsonResponse({ success: true, status })
      }

      if (action === 'add-student-to-class') {
        const body = await req.json()
        const { classId, studentId } = body
        if (!classId || !studentId) return errorResponse('classId and studentId are required', 400)

        // Học sinh đang khóa không được ghi danh vào lớp mới (future functionality).
        const { data: targetProfile, error: targetErr } = await serviceRoleClient
          .from('profiles')
          .select('id, is_locked')
          .eq('id', studentId)
          .maybeSingle()
        if (targetErr) return errorResponse(targetErr.message, 500)
        if (!targetProfile) return errorResponse('Không tìm thấy học sinh', 404)

        let lockIntervals: Awaited<ReturnType<typeof fetchStudentLockIntervals>>
        try {
          lockIntervals = await fetchStudentLockIntervals(serviceRoleClient, studentId)
        } catch (lockErr) {
          return errorResponse((lockErr as Error).message, 500)
        }
        if (targetProfile.is_locked === true || lockIntervals.some((i) => i.end_date == null)) {
          return errorResponse('Học sinh đang bị khóa tài khoản, không thể thêm vào lớp', 409)
        }

        // Upsert into student_classes
        const { error: joinErr } = await serviceRoleClient
          .from('student_classes')
          .upsert({
            class_id: classId,
            student_id: studentId,
            status: 'ACTIVE',
            lock_interval_id: null
          }, { onConflict: 'student_id,class_id' })

        if (joinErr) return errorResponse(joinErr.message, 500)

        // Also update profiles.class_id if currently null
        await serviceRoleClient
          .from('profiles')
          .update({ class_id: classId, updated_at: new Date().toISOString() })
          .eq('id', studentId)
          .is('class_id', null)

        return jsonResponse({ success: true, message: 'Student added to class successfully' })
      }

      if (action === 'add-students-to-class') {
        if (user.role !== 'ADMIN') return errorResponse('Forbidden: Admin access required', 403)
        const body = await req.json().catch(() => ({}))
        const { classId } = body
        const rawStudentIds = body.studentIds

        if (!classId || typeof classId !== 'string') {
          return errorResponse('classId is required', 400)
        }
        if (!Array.isArray(rawStudentIds)) {
          return errorResponse('studentIds phải là một mảng UUID', 400)
        }

        const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
        const studentIds: string[] = []
        const seen = new Set<string>()
        for (const raw of rawStudentIds) {
          if (typeof raw !== 'string' || !UUID_RE.test(raw.trim())) {
            return errorResponse('studentIds chứa ID không hợp lệ', 400)
          }
          const id = raw.trim()
          if (!seen.has(id)) {
            seen.add(id)
            studentIds.push(id)
          }
        }
        if (studentIds.length === 0) {
          return errorResponse('studentIds không được rỗng', 400)
        }
        if (studentIds.length > 200) {
          return errorResponse('Chỉ được thêm tối đa 200 học sinh mỗi lần', 400)
        }

        const { data: targetClass, error: classErr } = await serviceRoleClient
          .from('classes')
          .select('id')
          .eq('id', classId)
          .maybeSingle()
        if (classErr) return errorResponse(classErr.message, 500)
        if (!targetClass) return errorResponse('Không tìm thấy lớp học', 404)

        const { data: addResult, error: addErr } = await serviceRoleClient
          .rpc('fn_add_students_to_class', {
            p_class_id: classId,
            p_student_ids: studentIds,
          })

        if (addErr) {
          if (/Không tìm thấy lớp học/.test(String(addErr.message || ''))) {
            return errorResponse('Không tìm thấy lớp học', 404)
          }
          return errorResponse(addErr.message, 500)
        }

        return jsonResponse({
          success: true,
          added: addResult?.added || [],
          skipped: addResult?.skipped || [],
        })
      }

      if (action === 'archive-class') {
        const body = await req.json()
        const { classId, isArchived } = body
        if (!classId) return errorResponse('classId is required', 400)

        const { error } = await serviceRoleClient
          .from('classes')
          .update({
            is_archived: isArchived === true,
            updated_at: new Date().toISOString()
          })
          .eq('id', classId)

        if (error) return errorResponse(error.message, 500)
        return jsonResponse({ success: true, isArchived: isArchived === true })
      }

      if (action === 'remove-student' || action === 'remove-student-from-class') {
        const body = await req.json()
        const validation = removeStudentFromClassSchema.safeParse(body)
        if (!validation.success) {
          return errorResponse('Validation error', 400, validation.error.format())
        }

        const { classId, studentId } = validation.data

        // 1. Delete relationship from student_classes
        const { error: deleteJoinError } = await serviceRoleClient
          .from('student_classes')
          .delete()
          .eq('student_id', studentId)
          .eq('class_id', classId)

        if (deleteJoinError) {
          return errorResponse(deleteJoinError.message, 500)
        }

        // 2. Query remaining classes for this student
        const { data: remainingClasses } = await serviceRoleClient
          .from('student_classes')
          .select('class_id')
          .eq('student_id', studentId)

        const remainingClassId = remainingClasses && remainingClasses.length > 0
          ? remainingClasses[0].class_id
          : null

        // 3. Update profile's fallback class_id
        await serviceRoleClient
          .from('profiles')
          .update({
            class_id: remainingClassId,
            updated_at: new Date().toISOString()
          })
          .eq('id', studentId)

        return jsonResponse({
          message: 'Student removed from class successfully',
          studentId,
          classId,
          remainingClassIds: (remainingClasses || []).map((r: any) => r.class_id)
        })
      }

      if (action === 'create-grade-block') {
        const body = await req.json()
        const name = (body.name || '').trim()
        const description = (body.description || '').trim() || null

        if (!name) {
          return errorResponse('Tên khối không được để trống', 400)
        }

        const { data: created, error: createErr } = await serviceRoleClient
          .from('grade_blocks')
          .insert({ name, description })
          .select()
          .single()

        if (createErr) {
          if (createErr.code === '23505') {
            return errorResponse(`Khối "${name}" đã tồn tại trong hệ thống!`, 400)
          }
          return errorResponse(createErr.message, 500)
        }

        return jsonResponse(created, 201)
      }

      // Create Class
      if (!action || action === 'create') {
        const body = await req.json()
        const validation = createClassSchema.safeParse(body)
        if (!validation.success) {
          return errorResponse('Validation error', 400, validation.error.format())
        }

        const { name, description, tuitionFee, gradeBlock } = validation.data

        const { data: newClass, error } = await serviceRoleClient
          .from('classes')
          .insert({
            name,
            description: description || null,
            tuition_fee: tuitionFee || 0,
            grade_block: gradeBlock || '12-Toán',
          })
          .select()
          .single()

        if (error) return errorResponse(error.message, 500)
        return jsonResponse({
          ...newClass,
          gradeBlock: newClass.grade_block || '12-Toán',
          tuitionFee: newClass.tuition_fee ? Number(newClass.tuition_fee) : 0,
          publicListed: newClass.public_listed ?? false,
          publicSchedule: newClass.public_schedule || [],
          maxStudents: newClass.max_students ?? null
        }, 201)
      }
    }

    // PUT / PATCH: Update Class, Grade Block, Telegram Config, or Public Intro
    if (req.method === 'PUT' || req.method === 'PATCH' || action === 'update' || action === 'update-telegram-config' || action === 'update-grade-block' || action === 'update-public-intro') {
      const handleUpdatePublicIntro = async (body: any) => {
        const validation = validatePublicIntroInput(body)
        if (!validation.ok) {
          return errorResponse(validation.error, 400)
        }

        const { classId, publicListed, schedule, maxStudents } = validation.value

        const { data: existingClass, error: findErr } = await serviceRoleClient
          .from('classes')
          .select('id')
          .eq('id', classId)
          .maybeSingle()

        if (findErr) return errorResponse(findErr.message, 500)
        if (!existingClass) return errorResponse('Không tìm thấy lớp học', 404)

        const { data: updatedClass, error: updateErr } = await serviceRoleClient
          .from('classes')
          .update({
            public_listed: publicListed,
            public_schedule: schedule,
            max_students: maxStudents,
            updated_at: new Date().toISOString()
          })
          .eq('id', classId)
          .select('id, public_listed, public_schedule, max_students')
          .single()

        if (updateErr) return errorResponse(updateErr.message, 500)

        return jsonResponse({
          classId: updatedClass.id,
          publicListed: updatedClass.public_listed,
          publicSchedule: updatedClass.public_schedule,
          maxStudents: updatedClass.max_students
        })
      }

      if (action === 'update-public-intro') {
        const body = await req.json()
        return await handleUpdatePublicIntro(body)
      }

      if (action === 'update-grade-block') {
        const body = await req.json()
        const id = body.id
        const name = (body.name || '').trim()
        const description = body.description !== undefined ? (body.description || '').trim() : undefined

        if (!id || !name) {
          return errorResponse('ID và tên khối là bắt buộc', 400)
        }

        const { data: oldBlock, error: getErr } = await serviceRoleClient
          .from('grade_blocks')
          .select('*')
          .eq('id', id)
          .single()

        if (getErr || !oldBlock) {
          return errorResponse('Khối học không tồn tại', 404)
        }

        const updateData: Record<string, unknown> = { updated_at: new Date().toISOString() }
        if (name) updateData.name = name
        if (description !== undefined) updateData.description = description || null

        const { data: updated, error: updateErr } = await serviceRoleClient
          .from('grade_blocks')
          .update(updateData)
          .eq('id', id)
          .select()
          .single()

        if (updateErr) {
          if (updateErr.code === '23505') {
            return errorResponse(`Tên khối "${name}" đã được sử dụng!`, 400)
          }
          return errorResponse(updateErr.message, 500)
        }

        // If name changed, cascade update to classes and question_bank!
        if (oldBlock.name !== name) {
          await serviceRoleClient
            .from('classes')
            .update({ grade_block: name })
            .eq('grade_block', oldBlock.name)

          await serviceRoleClient
            .from('question_bank')
            .update({ grade_block: name })
            .eq('grade_block', oldBlock.name)
        }

        return jsonResponse(updated)
      }
      if (action === 'update-telegram-config') {
        const body = await req.json()
        const { classId, chatId, chatTitle, isEnabled } = body
        if (!classId || !chatId) {
          return errorResponse('classId and chatId are required', 400)
        }

        const { data, error } = await serviceRoleClient
          .from('telegram_configs')
          .upsert(
            {
              class_id: classId,
              chat_id: chatId,
              chat_title: chatTitle || null,
              is_enabled: isEnabled ?? true,
            },
            { onConflict: 'class_id' }
          )
          .select()
          .single()

        if (error) return errorResponse(error.message, 500)
        return jsonResponse(data)
      }

      const body = await req.json()
      if (body.action === 'update-public-intro') {
        return await handleUpdatePublicIntro(body)
      }

      const validation = updateClassSchema.safeParse(body)
      if (!validation.success) {
        return errorResponse('Validation error', 400, validation.error.format())
      }

      const { classId, name, description, tuitionFee, gradeBlock } = validation.data
      const updateData: Record<string, unknown> = { updated_at: new Date().toISOString() }
      if (name) updateData.name = name
      if (description !== undefined) updateData.description = description
      if (tuitionFee !== undefined) updateData.tuition_fee = tuitionFee
      if (gradeBlock !== undefined) updateData.grade_block = gradeBlock

      const { data: updatedClass, error } = await serviceRoleClient
        .from('classes')
        .update(updateData)
        .eq('id', classId)
        .eq('is_guest_catalog', false)
        .select()
        .single()

      if (error) return errorResponse(error.message, 500)
      return jsonResponse({
        ...updatedClass,
        gradeBlock: updatedClass.grade_block || '12-Toán',
        tuitionFee: updatedClass.tuition_fee ? Number(updatedClass.tuition_fee) : 0,
        publicListed: updatedClass.public_listed ?? false,
        publicSchedule: updatedClass.public_schedule || [],
        maxStudents: updatedClass.max_students ?? null
      })
    }

    if (req.method === 'DELETE' || action === 'delete' || action === 'delete-telegram-config' || action === 'delete-grade-block' || action === 'remove-student' || action === 'remove-student-from-class') {
      if (action === 'remove-student' || action === 'remove-student-from-class') {
        const body = await req.json().catch(() => ({}))
        const classId = url.searchParams.get('classId') || body.classId
        const studentId = url.searchParams.get('studentId') || body.studentId

        const validation = removeStudentFromClassSchema.safeParse({ classId, studentId })
        if (!validation.success) {
          return errorResponse('Validation error', 400, validation.error.format())
        }

        // 1. Delete relationship from student_classes
        const { error: deleteJoinError } = await serviceRoleClient
          .from('student_classes')
          .delete()
          .eq('student_id', studentId)
          .eq('class_id', classId)

        if (deleteJoinError) {
          return errorResponse(deleteJoinError.message, 500)
        }

        // 2. Query remaining classes for this student
        const { data: remainingClasses } = await serviceRoleClient
          .from('student_classes')
          .select('class_id')
          .eq('student_id', studentId)

        const remainingClassId = remainingClasses && remainingClasses.length > 0
          ? remainingClasses[0].class_id
          : null

        // 3. Update profile's fallback class_id
        await serviceRoleClient
          .from('profiles')
          .update({
            class_id: remainingClassId,
            updated_at: new Date().toISOString()
          })
          .eq('id', studentId)

        return jsonResponse({
          message: 'Student removed from class successfully',
          studentId,
          classId,
          remainingClassIds: (remainingClasses || []).map((r: any) => r.class_id)
        })
      }

      if (action === 'delete-grade-block') {
        const blockId = url.searchParams.get('id')
        if (!blockId) return errorResponse('ID khối là bắt buộc', 400)

        const { data: targetBlock } = await serviceRoleClient
          .from('grade_blocks')
          .select('name')
          .eq('id', blockId)
          .single()

        if (targetBlock) {
          const { count } = await serviceRoleClient
            .from('classes')
            .select('id', { count: 'exact', head: true })
            .eq('grade_block', targetBlock.name)

          if (count && count > 0) {
            return errorResponse(`Không thể xóa khối "${targetBlock.name}" vì đang có ${count} lớp học thuộc khối này!`, 400)
          }
        }

        const { error: delErr } = await serviceRoleClient
          .from('grade_blocks')
          .delete()
          .eq('id', blockId)

        if (delErr) return errorResponse(delErr.message, 500)
        return jsonResponse({ message: 'Xóa khối thành công' })
      }

      if (action === 'delete-telegram-config') {
        const classId = url.searchParams.get('classId')
        if (!classId) return errorResponse('Class ID is required', 400)

        const { error } = await serviceRoleClient
          .from('telegram_configs')
          .delete()
          .eq('class_id', classId)

        if (error) return errorResponse(error.message, 500)
        return jsonResponse({ message: 'Telegram config deleted successfully' })
      }

      if (action === 'delete-attendance-session') {
        const sessionId = url.searchParams.get('sessionId')
        const classId = url.searchParams.get('classId')
        const sessionDate = url.searchParams.get('sessionDate')

        if (!sessionId && (!classId || !sessionDate)) {
          return errorResponse('sessionId or (classId and sessionDate) is required', 400)
        }

        let targetClassId = classId
        let targetDate = sessionDate

        if (sessionId && !sessionId.startsWith('session-')) {
          const { data: session } = await serviceRoleClient
            .from('attendance_sessions')
            .select('class_id, session_date')
            .eq('id', sessionId)
            .maybeSingle()

          if (session) {
            targetClassId = session.class_id
            targetDate = session.session_date
          }

          // 1. Fetch records to refund before deleting
          const { data: recordsToRefund } = await serviceRoleClient
            .from('attendance_records')
            .select('student_id, fee_amount')
            .eq('session_id', sessionId)
            .eq('payment_status', 'paid')

          // 2. Refund to balance (mỗi học sinh độc lập -> chạy song song)
          if (recordsToRefund && recordsToRefund.length > 0) {
            await Promise.all(
              recordsToRefund.map((r) => serviceRoleClient.rpc('fn_add_student_balance', {
                p_student_id: r.student_id,
                p_amount: r.fee_amount
              }))
            )
          }

          // 3. Delete session
          await serviceRoleClient
            .from('attendance_sessions')
            .delete()
            .eq('id', sessionId)
        }

        if (targetClassId && targetDate) {
          // Clean up class_sessions and student_sessions for that day (song song)
          await Promise.all([
            serviceRoleClient
              .from('class_sessions')
              .delete()
              .eq('class_id', targetClassId)
              .eq('session_date', targetDate),
            serviceRoleClient
              .from('student_sessions')
              .delete()
              .eq('class_id', targetClassId)
              .eq('session_date', targetDate),
            serviceRoleClient
              .from('attendance_sessions')
              .delete()
              .eq('class_id', targetClassId)
              .eq('session_date', targetDate)
          ])
        }

        return jsonResponse({ message: 'Attendance session deleted successfully' })
      }

      const body = await req.json().catch(() => ({}))
      const classIdQuery = url.searchParams.get('classId') || body.classId

      const validation = deleteClassSchema.safeParse({ classId: classIdQuery })
      if (!validation.success) {
        return errorResponse('Validation error', 400, validation.error.format())
      }

      const { classId } = validation.data

      const { error } = await serviceRoleClient
        .from('classes')
        .delete()
        .eq('id', classId)
        .eq('is_guest_catalog', false)
        .select('id').single()

      if (error) return errorResponse(error.message, 500)
      return jsonResponse({ message: 'Class deleted successfully', classId })
    }

    return errorResponse('Method not allowed', 405)
  } catch (err: unknown) {
    const error = err as Error
    // Lỗi đọc DB (fetchAllRows) là lỗi máy chủ — trả 401 sẽ khiến FE đăng xuất người dùng.
    return errorResponse(error.message || 'Unauthorized / Error', isFetchAllRowsError(err) ? 500 : 401)
  }
})

function generateTuitionReceiptNo(): string {
  return 'BL-' +
    new Date().toISOString().slice(0, 10).replace(/-/g, '') +
    '-' +
    crypto.randomUUID().slice(0, 6).toUpperCase()
}

/**
 * Trả danh sách học sinh còn nợ của lớp theo đúng định nghĩa
 * get-class-debt-summary (present & unpaid & !waived, theo cả
 * student_sessions lẫn attendance_records, loại buổi thuộc khoảng khóa).
 */
async function loadClassDebtStudents(
  serviceRoleClient: any,
  classId: string,
): Promise<Array<{ studentId: string; debt: number }>> {
  const [classRes, scData, legacyData, studentSessionsRaw, recordsRaw] = await Promise.all([
    serviceRoleClient
      .from('classes')
      .select('id, tuition_fee')
      .eq('id', classId)
      .single(),
    fetchAllRows(() =>
      serviceRoleClient
        .from('student_classes')
        .select('student_id, status, profiles:student_id(id, role, is_locked)')
        .eq('class_id', classId)
        .order('student_id')
    ),
    fetchAllRows(() =>
      serviceRoleClient
        .from('profiles')
        .select('id, role, is_locked')
        .eq('class_id', classId)
        .eq('role', 'STUDENT')
        .eq('is_locked', false)
        .order('id')
    ),
    fetchAllRows(() =>
      serviceRoleClient
        .from('student_sessions')
        .select('id, student_id, session_date, is_paid')
        .eq('class_id', classId)
        .order('id')
    ),
    fetchAllRows(() =>
      serviceRoleClient
        .from('attendance_records')
        .select(`
          id,
          student_id,
          is_present,
          fee_amount,
          payment_status,
          attendance_sessions!inner(
            id,
            class_id,
            session_date
          )
        `)
        .eq('attendance_sessions.class_id', classId)
        .order('id')
    ),
  ])

  if (classRes.error) throw new Error(classRes.error.message)
  const tuitionFee = Number(classRes.data?.tuition_fee || 0)

  const studentIds = new Set<string>()
  for (const sc of scData) {
    const prof = (sc as any).profiles
    if (prof?.role === 'STUDENT' && prof.id && prof.is_locked !== true) studentIds.add(String(prof.id))
  }
  for (const ls of legacyData) {
    if ((ls as any).id) studentIds.add(String((ls as any).id))
  }

  const lockIntervals = await fetchLockIntervalsForStudents(serviceRoleClient, [...studentIds])
  const intervalsByStudent = new Map<string, any[]>()
  for (const interval of lockIntervals) {
    if (!interval?.student_id) continue
    let list = intervalsByStudent.get(interval.student_id)
    if (!list) {
      list = []
      intervalsByStudent.set(interval.student_id, list)
    }
    list.push(interval)
  }
  const eligible = (studentId: string, date: string) =>
    !isStudentLockedOn(studentId, date, intervalsByStudent.get(studentId) || [])

  const sessionsByStudent = new Map<string, any[]>()
  for (const ss of studentSessionsRaw) {
    if (!studentIds.has(String(ss.student_id))) continue
    let list = sessionsByStudent.get(ss.student_id)
    if (!list) {
      list = []
      sessionsByStudent.set(ss.student_id, list)
    }
    list.push(ss)
  }

  const recordsByStudent = new Map<string, any[]>()
  for (const ar of recordsRaw) {
    if (!studentIds.has(String(ar.student_id))) continue
    let list = recordsByStudent.get(ar.student_id)
    if (!list) {
      list = []
      recordsByStudent.set(ar.student_id, list)
    }
    list.push(ar)
  }

  const result: Array<{ studentId: string; debt: number }> = []
  for (const studentId of studentIds) {
    const sMap = new Map<string, { isPresent: boolean; isPaid: boolean; isWaived: boolean; feeAmount: number }>()

    // student_sessions là nguồn chính (mỗi ngày 1 buổi có mặt).
    for (const ss of sessionsByStudent.get(studentId) || []) {
      if (!ss.session_date || !eligible(studentId, ss.session_date)) continue
      sMap.set(ss.session_date, {
        isPresent: true,
        isPaid: ss.is_paid === true,
        isWaived: false,
        feeAmount: tuitionFee,
      })
    }

    // attendance_records override theo cùng ngày, giống debt summary.
    for (const ar of recordsByStudent.get(studentId) || []) {
      const sess = (ar as any).attendance_sessions
      const date = sess?.session_date
      if (!date || !eligible(studentId, date)) continue
      const existing = sMap.get(date)
      if (ar.is_present) {
        const isPaid = ar.payment_status === 'paid' || (existing?.isPaid ?? false)
        const isWaived = ar.payment_status === 'waived'
        sMap.set(date, {
          isPresent: true,
          isPaid,
          isWaived,
          feeAmount: isWaived
            ? 0
            : Number(ar.fee_amount || existing?.feeAmount || tuitionFee),
        })
      } else if (!existing) {
        sMap.set(date, {
          isPresent: false,
          isPaid: false,
          isWaived: false,
          feeAmount: 0,
        })
      }
    }

    let debt = 0
    sMap.forEach((sess) => {
      if (sess.isPresent && !sess.isPaid && !sess.isWaived) {
        debt += Number(sess.feeAmount || 0)
      }
    })
    if (debt > 0) result.push({ studentId, debt })
  }

  return result
}

async function sendTelegramAttendanceNotification(
  serviceRoleClient: any,
  classId: string,
  sessionDate: string,
  presentCount: number,
  totalCount: number,
  absentNames: string[],
  note?: string
) {
  try {
    const { data: config } = await serviceRoleClient
      .from('telegram_configs')
      .select('chat_id, is_enabled')
      .eq('class_id', classId)
      .maybeSingle()

    if (!config || !config.is_enabled || !config.chat_id) return

    const { data: cls } = await serviceRoleClient
      .from('classes')
      .select('name')
      .eq('id', classId)
      .maybeSingle()

    const className = cls?.name || 'Lớp học'
    const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN')
    if (!botToken) return

    const [y, m, d] = sessionDate.split('-')
    const formattedDate = `${d}/${m}/${y}`
    const percent = totalCount > 0 ? Math.round((presentCount / totalCount) * 100) : 0

    let text = `📋 <b>THÔNG BÁO ĐIỂM DANH BUỔI HỌC</b>\n`
    text += `🏫 <b>Lớp:</b> ${escapeHtmlForTg(className)}\n`
    text += `📅 <b>Ngày học:</b> ${formattedDate}\n`
    text += `👥 <b>Sĩ số có mặt:</b> ${presentCount}/${totalCount} (${percent}%)\n`
    if (absentNames.length > 0) {
      text += `❌ <b>Vắng mặt (${absentNames.length}):</b> ${absentNames.map(escapeHtmlForTg).join(', ')}\n`
    }
    if (note && note.trim()) {
      text += `📝 <b>Ghi chú:</b> ${escapeHtmlForTg(note.trim())}\n`
    }

    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: config.chat_id,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true
      })
    })
  } catch (err) {
    console.warn('[create-class] Failed to send Telegram attendance notification:', err)
  }
}

function escapeHtmlForTg(str: string) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// Chỉ fallback JS khi DB chưa có RPC. Mọi lỗi khác (đặc biệt guard khóa)
// phải trả lỗi để transaction/guard không bị vô hiệu hóa âm thầm.
function isMissingRpcError(error: { code?: string; message?: string } | null | undefined): boolean {
  const message = String(error?.message || '')
  return error?.code === 'PGRST202' ||
    /could not find the function|function .* does not exist/i.test(message)
}

// Trigger DB là guard cuối cho khoảng khóa. Map lỗi guard thành 409 để FE hiển
// thị đúng lý do thay vì 500 chung chung.
function isLockedStudentError(error: { message?: string } | null | undefined): boolean {
  return /ATTENDANCE_LOCKED_STUDENT/.test(String(error?.message || ''))
}

function lockAwareErrorMessage(error: { message?: string } | null | undefined): string {
  return isLockedStudentError(error)
    ? 'Không thể cập nhật học phí: có buổi thuộc khoảng khóa tài khoản của học sinh.'
    : String(error?.message || 'Không thể cập nhật học phí')
}
