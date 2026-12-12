import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { requireAdmin } from '../../shared/auth-middleware.ts'
import { handleCors, jsonResponse, errorResponse } from '../../shared/response-helper.ts'
import {
  createStudentSchema,
  updateStudentSchema,
  deleteStudentSchema,
  removeStudentFromClassSchema,
} from '../../shared/validators.ts'
import {
  handleZeroBalanceAction,
  resolveStudentIdsInClass,
} from '../../shared/zero-balance-action.ts'

serve(async (req: Request) => {
  const corsRes = handleCors(req)
  if (corsRes) return corsRes

  try {
    const { serviceRoleClient } = await requireAdmin(req)
    const url = new URL(req.url)
    const action = url.searchParams.get('action')

    // GET: List all students or filter by classId / search
    if (req.method === 'GET') {
      const classId = url.searchParams.get('classId') || url.searchParams.get('class_id')
      const search = (url.searchParams.get('search') || url.searchParams.get('q') || '').trim()

      // Thống kê học sinh có số dư bằng 0 (role = 'STUDENT' AND balance = 0)
      if (action === 'zero-balance-count' || action === 'zero-balance-list') {
        return await handleZeroBalanceAction(serviceRoleClient, url, action)
      }

      let studentIdsInClass: string[] | null = null
      if (classId) {
        const { ids, error } = await resolveStudentIdsInClass(serviceRoleClient, classId)
        if (error) return errorResponse(error, 500)
        studentIdsInClass = ids

        // If no students belong to this class, return empty list immediately
        if (studentIdsInClass && studentIdsInClass.length === 0) {
          return jsonResponse([])
        }
      }

      let query = serviceRoleClient
        .from('profiles')
        .select(`
          id,
          username,
          full_name,
          role,
          class_id,
          balance,
          is_locked,
          created_at,
          student_classes (
            class_id,
            classes (name)
          )
        `)
        .eq('role', 'STUDENT')
        .eq('is_guest', false)

      if (studentIdsInClass !== null) {
        query = query.in('id', studentIdsInClass)
      }

      if (search) {
        const cleanSearch = search.replace(/[,()]/g, '').trim()
        if (cleanSearch) {
          query = query.or(`full_name.ilike.%${cleanSearch}%,username.ilike.%${cleanSearch}%`)
        }
      }

      query = query.order('created_at', { ascending: false })

      const { data: students, error } = await query

      if (error) return errorResponse(error.message, 500)

      // Map profiles to match FE format
      const formattedStudents = (students || []).map((s) => {
        const studentClasses = (s.student_classes || []) as unknown as Array<{ class_id: string; classes: { name: string } }>
        const classIds = studentClasses.map((sc) => sc.class_id)
        const classNames = studentClasses.map((sc) => sc.classes?.name).filter(Boolean)
        
        return {
          id: s.id,
          username: s.username,
          fullName: s.full_name,
          className: classNames.join(', ') || 'Chưa phân lớp',
          classId: classIds[0] || null,
          classIds,
          status: (s as { is_locked?: boolean }).is_locked ? 'Tạm khóa' : 'Hoạt động',
          isLocked: Boolean((s as { is_locked?: boolean }).is_locked),
          balance: s.balance || 0,
          createdAt: new Date(s.created_at).toLocaleDateString('vi-VN')
        }
      })

      return jsonResponse(formattedStudents)
    }

    // POST: Create student, Remove from class, or Add balance
    if (req.method === 'POST') {
      if (action === 'add-balance') {
        const body = await req.json()
        const { studentId, amount } = body
        if (!studentId || typeof amount !== 'number') {
          return errorResponse('Missing studentId or invalid amount', 400)
        }
        
        const { data: profile } = await serviceRoleClient.from('profiles').select('is_guest').eq('id', studentId).single()
        if (!profile || profile.is_guest) return errorResponse('Không áp dụng học phí cho tài khoản khách.', 403)
        const { data, error } = await serviceRoleClient.rpc('fn_add_student_balance', {
          p_student_id: studentId,
          p_amount: amount
        })

        if (error) {
          return errorResponse(error.message, 500)
        }

        // Ghi sổ nạp tiền vào ví (topup) do SQL fn_add_student_balance tự ghi
        // (giữ single source of truth trong DB để không trùng dòng).
        // Xem migration 20261007000001_tuition_ledger.sql.
        return jsonResponse(data)
      }

      if (action === 'remove-from-class' || action === 'remove-class' || action === 'remove-student') {
        const body = await req.json()
        const validation = removeStudentFromClassSchema.safeParse(body)
        if (!validation.success) {
          return errorResponse('Validation error', 400, validation.error.format())
        }

        const { classId, studentId } = validation.data

        const { error: deleteJoinError } = await serviceRoleClient
          .from('student_classes')
          .delete()
          .eq('student_id', studentId)
          .eq('class_id', classId)

        if (deleteJoinError) {
          return errorResponse(deleteJoinError.message, 500)
        }

        const { data: remainingClasses } = await serviceRoleClient
          .from('student_classes')
          .select('class_id')
          .eq('student_id', studentId)

        const remainingClassId = remainingClasses && remainingClasses.length > 0
          ? remainingClasses[0].class_id
          : null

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

      if (!action || action === 'create') {
        const body = await req.json()
        const validation = createStudentSchema.safeParse(body)
        if (!validation.success) {
          return errorResponse('Validation error', 400, validation.error.format())
        }

        const { username, password, fullName, classId, classIds } = validation.data
        const targetClassIds = classIds && classIds.length > 0 ? classIds : (classId ? [classId] : [])

        const syntheticEmail = `${username.toLowerCase()}@system.local`

        // Create Supabase Auth User
        //
        // LƯU Ý HIỆU NĂNG: trước đây có 1 truy vấn `profiles.select('id').eq('username')`
        // để báo lỗi trùng username, tốn thêm 1 round-trip (~160ms). Email tổng hợp
        // `${username}@system.local` là duy nhất theo username nên GoTrue tự chặn trùng;
        // ta chỉ cần map lỗi đó về 409 như hành vi cũ.
        const { data: authUser, error: createAuthError } = await serviceRoleClient.auth.admin.createUser({
          email: syntheticEmail,
          password: password,
          email_confirm: true,
          user_metadata: { username, role: 'STUDENT' },
        })

        if (createAuthError || !authUser.user) {
          const authErrorMessage = createAuthError?.message || 'Unknown error'
          if (/(already|registered|exists|duplicate)/i.test(authErrorMessage)) {
            return errorResponse('Username already exists', 409)
          }
          return errorResponse(`Auth user creation failed: ${authErrorMessage}`, 400)
        }

        const studentId = authUser.user.id

        // Create Profile
        const { data: profile, error: profileError } = await serviceRoleClient
          .from('profiles')
          .insert({
            id: studentId,
            username,
            full_name: fullName,
            role: 'STUDENT',
            class_id: targetClassIds[0] || null,
          })
          .select('id, username, full_name, role, class_id, created_at')
          .single()

        if (profileError) {
          // Rollback Auth user creation if profile insert fails
          await serviceRoleClient.auth.admin.deleteUser(studentId)
          return errorResponse(`Profile creation failed: ${profileError.message}`, 500)
        }

        // Link student classes
        if (targetClassIds.length > 0) {
          const joinInserts = targetClassIds.map((cid) => ({
            student_id: studentId,
            class_id: cid
          }))
          const { error: joinError } = await serviceRoleClient
            .from('student_classes')
            .insert(joinInserts)
          
          if (joinError) {
            console.error('[create-student] Failed to insert student_classes:', joinError.message)
          }
        }

        return jsonResponse(profile, 201)
      }
    }

    // PUT / PATCH: Update student
    if (req.method === 'PUT' || req.method === 'PATCH' || action === 'update') {
      const body = await req.json()
      const validation = updateStudentSchema.safeParse(body)
      if (!validation.success) {
        return errorResponse('Validation error', 400, validation.error.format())
      }

      const { studentId, fullName, classId, classIds, password, balance } = validation.data
      const { data: target } = await serviceRoleClient.from('profiles').select('is_guest').eq('id', studentId).eq('role','STUDENT').single()
      if (!target || target.is_guest) return errorResponse('Không tìm thấy học sinh trong lớp.', 404)
      const ids = [...new Set(classIds ?? (classId ? [classId] : []))]
      if (ids.length) {
        const { count, error } = await serviceRoleClient.from('classes').select('id', { count: 'exact', head: true })
          .in('id', ids).eq('is_guest_catalog', false)
        if (error || count !== ids.length) return errorResponse('Lớp học không hợp lệ.', 400)
      }

      const updatePayload: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      }
      if (fullName) updatePayload.full_name = fullName
      if (balance !== undefined) updatePayload.balance = balance
      
      if (classIds !== undefined) {
        const targetClassIds = Array.isArray(classIds) ? classIds : (classId ? [classId] : [])
        updatePayload.class_id = targetClassIds.length > 0 ? targetClassIds[0] : null
      } else if (classId !== undefined) {
        updatePayload.class_id = classId || null
      }

      // Đổi mật khẩu (GoTrue) và cập nhật profile (PostgREST) là 2 việc ĐỘC LẬP
      // => chạy song song, tiết kiệm 1 round-trip (~160ms).
      const passwordUpdate: Promise<{ error: { message: string } | null }> = password
        ? serviceRoleClient.auth.admin.updateUserById(studentId, { password })
        : Promise.resolve({ error: null })

      const [passwordRes, profileRes] = await Promise.all([
        passwordUpdate,
        serviceRoleClient
          .from('profiles')
          .update(updatePayload)
          .eq('id', studentId)
          .eq('role', 'STUDENT')
          .select('id, username, full_name, role, class_id, balance, updated_at')
          .single(),
      ])

      if (passwordRes.error) {
        return errorResponse(`Failed to update password: ${passwordRes.error.message}`, 400)
      }

      const updatedProfile = profileRes.data

      if (profileRes.error || !updatedProfile) {
        return errorResponse('Student not found or update failed', 404)
      }

      // Update student classes
      if (classIds !== undefined) {
        const targetClassIds = Array.isArray(classIds) ? classIds : (classId ? [classId] : [])
        
        await serviceRoleClient
          .from('student_classes')
          .delete()
          .eq('student_id', studentId)

        if (targetClassIds.length > 0) {
          const joinInserts = targetClassIds.map((cid) => ({
            student_id: studentId,
            class_id: cid
          }))
          const { error: joinError } = await serviceRoleClient
            .from('student_classes')
            .insert(joinInserts)
          if (joinError) {
            return errorResponse(`Failed to associate classes: ${joinError.message}`, 500)
          }
        }
      } else if (classId !== undefined) {
        await serviceRoleClient
          .from('student_classes')
          .delete()
          .eq('student_id', studentId)

        if (classId) {
          const { error: joinError } = await serviceRoleClient
            .from('student_classes')
            .insert([{ student_id: studentId, class_id: classId }])
          if (joinError) {
            return errorResponse(`Failed to associate classes: ${joinError.message}`, 500)
          }
        }
      }

      return jsonResponse(updatedProfile)
    }

    // DELETE: Delete student or Remove from class
    if (req.method === 'DELETE' || action === 'delete' || action === 'remove-from-class' || action === 'remove-class' || action === 'remove-student') {
      const body = await req.json().catch(() => ({}))

      if (action === 'remove-from-class' || action === 'remove-class' || action === 'remove-student') {
        const classId = url.searchParams.get('classId') || body.classId
        const studentId = url.searchParams.get('studentId') || body.studentId

        const validation = removeStudentFromClassSchema.safeParse({ classId, studentId })
        if (!validation.success) {
          return errorResponse('Validation error', 400, validation.error.format())
        }

        const { error: deleteJoinError } = await serviceRoleClient
          .from('student_classes')
          .delete()
          .eq('student_id', studentId)
          .eq('class_id', classId)

        if (deleteJoinError) {
          return errorResponse(deleteJoinError.message, 500)
        }

        const { data: remainingClasses } = await serviceRoleClient
          .from('student_classes')
          .select('class_id')
          .eq('student_id', studentId)

        const remainingClassId = remainingClasses && remainingClasses.length > 0
          ? remainingClasses[0].class_id
          : null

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

      const queryStudentId = url.searchParams.get('studentId') || body.studentId

      const validation = deleteStudentSchema.safeParse({ studentId: queryStudentId })
      if (!validation.success) {
        return errorResponse('Validation error', 400, validation.error.format())
      }

      const { studentId } = validation.data

      // Delete auth user (cascades profile deletion)
      const { error: deleteError } = await serviceRoleClient.auth.admin.deleteUser(studentId)
      if (deleteError) {
        return errorResponse(`Failed to delete student: ${deleteError.message}`, 400)
      }

      return jsonResponse({ message: 'Student deleted successfully', studentId })
    }

    return errorResponse('Method not allowed', 405)
  } catch (err: unknown) {
    const error = err as Error
    return errorResponse(error.message || 'Unauthorized / Error', 401)
  }
})
