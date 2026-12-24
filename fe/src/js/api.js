import { state, logout, updateTokens } from './state.js'
import { redactQueryFromEndpoint } from './utils/report-share.js'

// Supabase URL from Vite environment variables (falls back to local dev URL)
// Dùng `?.` để module này import được trong môi trường Node (unit test) khi
// không có `import.meta.env` (Vite luôn cung cấp nên hành vi prod không đổi).
export const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL || 'http://127.0.0.1:54321'

const SUPABASE_FUNCTIONS_URL = `${SUPABASE_URL}/functions/v1`

// Region chạy Edge Function.
//
// Mặc định Supabase thực thi function ở region GẦN NGƯỜI DÙNG (từ VN thường là
// ap-northeast-2/Seoul), trong khi Database + Auth của project nằm ở region của
// project (project này: ap-southeast-2/Sydney). Mỗi lời gọi Supabase bên trong
// function vì thế là 1 round-trip xuyên region ~160ms => các API nhiều truy vấn
// (create-student, create-class, dashboard...) bị cộng thêm 0.3~0.8s.
// Pin về đúng region của DB đã đo được: create-student?classId giảm 1.09s -> 0.54s.
// Override bằng VITE_SUPABASE_FUNCTION_REGION nếu project đổi region.
// Ghi chú: khi chỉ định region, request sẽ KHÔNG được tự động chuyển vùng khi
// region đó gặp sự cố (theo tài liệu Supabase).
const FUNCTION_REGION = import.meta.env?.VITE_SUPABASE_FUNCTION_REGION || 'ap-southeast-2'

let activeRequests = 0
let loadingOverlay = null
// Single-flight refresh: mọi request cần refresh cùng lúc chờ chung MỘT promise.
// Trước đây cờ boolean khiến request thứ 2 nhận 401 trong lúc đang refresh bị logout.
let refreshPromise = null
const CLASSES_CACHE_TTL = 60 * 1000
const classesCache = new Map()

export function invalidateClassesCache() {
  classesCache.clear()
}

function classesCacheKey(params) {
  if (typeof params === 'string') return params.startsWith('?') ? params : (params ? `?${params}` : '')
  const sp = new URLSearchParams()
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') sp.set(key, value)
  })
  const query = sp.toString()
  return query ? `?${query}` : ''
}

function getClassesCached(params = '', options = {}) {
  const { force = false, ...requestOptions } = options
  const key = classesCacheKey(params)
  const cacheKey = `${state.user?.id || 'anonymous'}:${state.sessionVersion}:${key}`
  const now = Date.now()
  const cached = classesCache.get(cacheKey)
  if (!force && cached && now - cached.createdAt < CLASSES_CACHE_TTL) return cached.promise
  const promise = request(`create-class${key}`, { method: 'GET', ...requestOptions })
  classesCache.set(cacheKey, { createdAt: now, promise })
  promise.catch(() => {
    if (classesCache.get(cacheKey)?.promise === promise) classesCache.delete(cacheKey)
  })
  return promise
}

const classMutation = (endpoint, options) => request(endpoint, options).then(result => {
  invalidateClassesCache()
  return result
})

/**
 * Làm mới access token (dùng chung giữa các request đồng thời).
 * @returns {Promise<string|null>} access token mới, hoặc null nếu không refresh được.
 */
export function refreshAccessToken() {
  if (refreshPromise) return refreshPromise
  const refreshTokenAtStart = state.refreshToken
  if (!refreshTokenAtStart) return Promise.resolve(null)
  refreshPromise = (async () => {
    try {
      const refreshRes = await fetch(`${SUPABASE_FUNCTIONS_URL}/refresh-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-region': FUNCTION_REGION },
        body: JSON.stringify({ refreshToken: refreshTokenAtStart })
      })
      if (!refreshRes.ok) return null
      const refreshResult = await refreshRes.json()
      if (!refreshResult?.success || !refreshResult.data?.accessToken) return null
      // Người dùng đã đăng xuất / đổi phiên trong lúc chờ → bỏ kết quả cũ.
      if (state.refreshToken !== refreshTokenAtStart || !state.user) return null
      const { accessToken, refreshToken } = refreshResult.data
      updateTokens(accessToken, refreshToken)
      return accessToken
    } catch (err) {
      console.error('[API] Silent token refresh failed:', err)
      return null
    } finally {
      refreshPromise = null
    }
  })()
  return refreshPromise
}

function showLoading() {
  activeRequests++
  if (activeRequests === 1) {
    if (!loadingOverlay) {
      loadingOverlay = document.createElement('div')
      loadingOverlay.className = 'loading-overlay'
      loadingOverlay.innerHTML = `
        <div class="spinner-ring">
          <div></div><div></div><div></div><div></div>
        </div>
        <div class="loading-text">Đang tải dữ liệu...</div>
      `
      document.body.appendChild(loadingOverlay)
    }
    // Force reflow
    loadingOverlay.getBoundingClientRect()
    loadingOverlay.classList.add('active')
  }
}

function hideLoading() {
  activeRequests = Math.max(0, activeRequests - 1)
  if (activeRequests === 0 && loadingOverlay) {
    loadingOverlay.classList.remove('active')
  }
}

async function request(endpoint, options = {}) {
  // Mock mode interceptor for demo student account
  if (state.token === 'mock_student_token') {
    console.log(`[API Mock] Intercepting endpoint: ${redactQueryFromEndpoint(endpoint)}`)
    if (endpoint.startsWith('create-homework?todoOnly=true')) {
      return Promise.resolve([
        {
          id: 'mock-hw-1',
          title: 'Bài thi thử nghiệm chính thức (Demo Exam)',
          deadline: new Date(Date.now() + 86400000).toISOString(),
          durationMinutes: 45,
          maxAttempts: 3,
          type: 'EXAM',
          maxViolations: 3,
          lessonTitle: 'Bài học mẫu',
          chapterTitle: 'Chương mẫu',
          className: 'Lớp học mẫu 12A'
        }
      ])
    }
    if (endpoint.startsWith('create-class')) {
      return Promise.resolve([
        {
          id: 'c1',
          name: 'Lớp học mẫu 12A',
          description: 'Lớp học demo cho học sinh'
        }
      ])
    }
    if (endpoint.startsWith('create-lesson?lessonId')) {
      return Promise.resolve({
        id: 'l1',
        chapterId: 'ch1',
        title: 'Lý thuyết cơ bản',
        orderIndex: 1,
        content: 'Nội dung bài học demo',
        isTrial: false,
        videoUrl: 'https://youtube.com/watch?v=demo',
        theoryFiles: [],
        createdAt: new Date().toISOString()
      })
    }
    if (endpoint.startsWith('create-lesson?action=search')) {
      return Promise.resolve({
        classId: 'c1',
        totalChapters: 1,
        totalLessons: 1,
        query: '',
        results: [
          {
            id: 'l1',
            chapterId: 'ch1',
            chapterTitle: 'Chương 1',
            chapterOrderIndex: 1,
            code: '1',
            title: 'Lý thuyết cơ bản',
            orderIndex: 1,
            content: 'Nội dung bài học demo',
            isTrial: false,
            hasVideo: true,
            theoryFilesCount: 1,
            homeworksCount: 1,
            createdAt: new Date().toISOString()
          }
        ]
      })
    }
    if (endpoint.startsWith('student-history')) {
      return Promise.resolve({
        studentId: 's1',
        totalSubmissions: 1,
        history: [
          {
            id: 'mock-sub-1',
            homeworkTitle: 'Bài tập ôn tập số 1',
            score: 8.5,
            maxScore: 10,
            passScore: 5,
            isPassed: true,
            correctCount: 8,
            wrongCount: 2,
            durationSecondsTaken: 150,
            submittedAt: new Date(Date.now() - 3600000 * 2).toISOString(),
            lessonTitle: 'Lý thuyết cơ bản',
            chapterTitle: 'Chương 1',
            className: 'Lớp học mẫu 12A'
          }
        ]
      })
    }
    if (endpoint.startsWith('homework-detail')) {
      return Promise.resolve({
        homework: {
          id: 'mock-hw-1',
          title: 'Bài thi thử nghiệm chính thức (Demo Exam)',
          durationMinutes: 45,
          passScore: 5,
          maxScore: 10,
          isPublished: true,
          createdAt: new Date().toISOString(),
          deadline: new Date(Date.now() + 86400000).toISOString(),
          maxAttempts: 3,
          type: 'EXAM',
          maxViolations: 3,
          showSolutions: true,
          lessonTitle: 'Bài học mẫu',
          chapterTitle: 'Chương mẫu',
          lessonId: 'l1',
          chapterId: 'ch1',
          classId: 'c1',
          pdfPath: '',
          pdfUrl: ''
        },
        questions: [
          {
            id: 'q1',
            question_number: 1,
            question_type: 'MULTIPLE_CHOICE',
            prompt: JSON.stringify({
              text: 'Cho hàm số $y = f(x)$ có bảng biến thiên như hình vẽ. Hàm số đồng biến trên khoảng nào sau đây?',
              options: [
                { id: 'A', text: '$(-\\infty; -1)$' },
                { id: 'B', text: '$(-1; 1)$' },
                { id: 'C', text: '$(1; +\\infty)$' },
                { id: 'D', text: '$(0; 2)$' }
              ]
            }),
            points: 1
          },
          {
            id: 'q2',
            question_number: 2,
            question_type: 'TRUE_FALSE',
            prompt: JSON.stringify({
              text: 'Cho hình lăng trụ tam giác đều $ABC.A\'B\'C\'$ có tất cả các cạnh bằng $a$. Xét tính đúng sai của các khẳng định sau:',
              statements: [
                { key: 'a', text: 'Góc giữa $A\'B$ và $(ABC)$ bằng $45^\\circ$.' },
                { key: 'b', text: 'Thể tích khối lăng trụ bằng $\\frac{a^3\\sqrt{3}}{4}$.' },
                { key: 'c', text: 'Khoảng cách giữa $AA\'$ và $BC$ bằng $a\\frac{\\sqrt{3}}{2}$.' },
                { key: 'd', text: 'Mặt phẳng $(A\'BC)$ vuông góc với mặt phẳng $(ABB\'A\')$.' }
              ]
            }),
            points: 1
          },
          {
            id: 'q3',
            question_number: 3,
            question_type: 'SHORT_ANSWER',
            prompt: JSON.stringify({
              text: 'Tìm giá trị lớn nhất của hàm số $f(x) = -x^2 + 4x + 5$ trên đoạn $[0; 3]$.'
            }),
            points: 1
          }
        ],
        attemptsCount: 0
      })
    }
    if (endpoint.startsWith('exam-session')) {
      return Promise.resolve({
        success: true,
        resumed: false,
        draftAnswers: null
      })
    }
    if (endpoint.startsWith('exam-log')) {
      try {
        const body = options.body ? JSON.parse(options.body) : {}
        const penalizedActions = ['LEAVE_TAB', 'BLUR_TAB', 'LEAVE_EXAM', 'DEVTOOLS', 'FULLSCREEN_EXIT', 'COPY', 'PASTE', 'SHORTCUT_DEVTOOLS']
        let currentVio = parseInt(sessionStorage.getItem('mock_violations_count') || '0', 10)
        if (penalizedActions.includes(body.action)) {
          currentVio++
          sessionStorage.setItem('mock_violations_count', String(currentVio))
        }
        const maxV = 3
        return Promise.resolve({
          success: true,
          currentViolations: currentVio,
          maxViolations: maxV,
          autoSubmitted: currentVio >= maxV
        })
      } catch (e) {
        return Promise.resolve({
          success: true,
          currentViolations: 0,
          maxViolations: 3,
          autoSubmitted: false
        })
      }
    }
    if (endpoint.startsWith('submit-homework')) {
      return Promise.resolve({
        submission: {
          id: "mock-submission-id",
          homeworkTitle: "Bài thi thử nghiệm chính thức",
          studentName: state.user?.fullName || "Nguyễn Văn An",
          score: 8.5,
          maxScore: 10,
          passScore: 5,
          correctCount: 2,
          wrongCount: 1,
          durationSecondsTaken: 120,
          submittedAt: new Date().toISOString(),
          pdfUrl: ""
        },
        questionReview: [
          {
            questionNumber: 1,
            prompt: "Cho hàm số $y = f(x)$ có bảng biến thiên...",
            questionType: "MULTIPLE_CHOICE",
            givenAnswer: { type: "MULTIPLE_CHOICE", value: "A" },
            isCorrect: true,
            scoreEarned: 1.0,
            pointsPossible: 1.0
          },
          {
            questionNumber: 2,
            prompt: "Cho hình lăng trụ tam giác đều $ABC.A'B'C'$...",
            questionType: "TRUE_FALSE",
            givenAnswer: { type: "TRUE_FALSE", value: { a: true, b: false, c: true, d: false } },
            isCorrect: false,
            scoreEarned: 0.5,
            pointsPossible: 1.0
          },
          {
            questionNumber: 3,
            prompt: "Tìm giá trị lớn nhất của hàm số...",
            questionType: "SHORT_ANSWER",
            givenAnswer: { type: "SHORT_ANSWER", value: "9" },
            isCorrect: true,
            scoreEarned: 1.0,
            pointsPossible: 1.0
          }
        ]
      })
    }
    return Promise.resolve([])
  }

  const isPublicEndpoint = endpoint.startsWith('login') ||
    endpoint.startsWith('refresh-token') ||
    endpoint.includes('isTrial=true') ||
    endpoint.includes('trial=true') ||
    options.isPublic === true ||
    (endpoint.startsWith('homework-detail') && !state.token) ||
    (endpoint.startsWith('submit-homework') && !state.token) ||
    (endpoint.startsWith('student-history') && !state.token)

  // Option nội bộ (chỉ gọi bởi api.getSharedReport, api.getPublicIntro): TUYỆT ĐỐI không gửi header
  // Authorization nào (cả token user lẫn anon bearer) theo contract verify_jwt=false
  // của function public. `apikey` vẫn giữ nếu env có (chuẩn Supabase client).
  const omitAuthorization = options.omitAuthorization === true
  // Thống kê chạy nền không được kết thúc phiên đăng nhập của trang chính.
  const preserveSession = options.preserveSession === true

  // If access token is missing but refresh token exists, attempt refresh before sending request
  if (!state.token && !isPublicEndpoint && !omitAuthorization && state.refreshToken) {
    await refreshAccessToken()
  }

  // If still no token for protected endpoint, logout cleanly
  if (!state.token && !isPublicEndpoint) {
    if (!preserveSession) logout()
    throw new Error('Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.')
  }

  const headers = {
    'Content-Type': 'application/json',
    // Pin Edge Function về đúng region của Database (xem FUNCTION_REGION)
    'x-region': FUNCTION_REGION,
    ...(import.meta.env?.VITE_SUPABASE_ANON_KEY ? { 'apikey': import.meta.env?.VITE_SUPABASE_ANON_KEY } : {}),
    ...(options.headers || {})
  }

  // Token thực sự gửi đi — để khi 401 biết token đã được request khác làm mới hay chưa.
  let sentToken = null
  if (state.token && !isPublicEndpoint && !omitAuthorization) {
    sentToken = state.token
    headers['Authorization'] = `Bearer ${state.token}`
  } else if (!omitAuthorization && import.meta.env?.VITE_SUPABASE_ANON_KEY) {
    headers['Authorization'] = `Bearer ${import.meta.env?.VITE_SUPABASE_ANON_KEY}`
  }

  const isSilent = Boolean(options.silent || options.skipLoading)
  const fetchOptions = { ...options }
  delete fetchOptions.silent
  delete fetchOptions.skipLoading
  delete fetchOptions.isPublic
  delete fetchOptions.omitAuthorization
  delete fetchOptions.preserveSession
  delete fetchOptions.allowPartialFailure
  if (!isSilent) {
    showLoading()
  }
  try {
    let response = await fetch(`${SUPABASE_FUNCTIONS_URL}/${endpoint}`, {
      ...fetchOptions,
      headers
    })

    if (response.status === 401) {
      // If we have a refresh token and we're not currently refreshing, try to refresh
      // (endpoint public omitAuthorization KHÔNG refresh/retry vì không coi như đã auth)
      // Chỉ retry request đã gửi kèm token user (401 = bị từ chối ở bước auth, chưa thực thi
      // nên gửi lại 1 lần là an toàn, kể cả request ghi).
      if (sentToken && !omitAuthorization && endpoint !== 'refresh-token') {
        // Request khác đã làm mới token trong lúc request này chạy → dùng luôn token mới,
        // không refresh lần nữa (refresh token cũ có thể đã bị vô hiệu sau khi xoay vòng).
        const newToken = (state.token && state.token !== sentToken)
          ? state.token
          : (state.refreshToken ? await refreshAccessToken() : null)
        if (newToken) {
          headers['Authorization'] = `Bearer ${newToken}`
          response = await fetch(`${SUPABASE_FUNCTIONS_URL}/${endpoint}`, {
            ...fetchOptions,
            headers
          })
        }
      }
      if (response.status === 401) {
        if (!isPublicEndpoint) {
          if (!preserveSession) logout()
          throw new Error('Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.')
        } else {
          throw new Error('Không thể truy cập dữ liệu công khai.')
        }
      }
    }

    const result = await response.json()
    if (!response.ok || (result.success === false && !(options.allowPartialFailure && result.partialFailure === true))) {
      const errMsg = (typeof result.error === 'string' && result.error) ||
        result.message ||
        (typeof result.data === 'object' && (result.data?.message || result.data?.error)) ||
        `HTTP ${response.status}`
      // Giữ status/code để caller mới phân loại được lỗi (vd SETUP_REQUIRED 503);
      // caller cũ chỉ đọc err.message nên hành vi cũ không đổi.
      const errWithMeta = new Error(errMsg)
      errWithMeta.status = response.status
      if (typeof result.code === 'string' && result.code) errWithMeta.code = result.code
      if (result.details !== undefined && result.details !== null) errWithMeta.details = result.details
      if (response.status === 401 || errMsg.includes('Authorization') || errMsg.includes('Unauthorized')) {
        if (!isPublicEndpoint) {
          if (!preserveSession) logout()
          throw new Error('Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.')
        }
      }
      throw errWithMeta
    }

    return result.data
  } catch (err) {
    // REDACT query: endpoint public chứa shareToken raw trong query -> tuyệt đối không log cả query.
    console.warn(`[API] Edge Function call ${redactQueryFromEndpoint(endpoint)} failed:`, err.message)
    throw err
  } finally {
    if (!isSilent) {
      hideLoading()
    }
  }
}

function progressQuery(scope, params = {}) {
  const sp = new URLSearchParams({ scope })
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') sp.set(k, String(v))
  })
  return sp.toString()
}

export const api = {
  dailyMistakeReview: (body, signal) => request('daily-mistake-review', {
    method: 'POST', body: JSON.stringify(body), signal, silent: true, preserveSession: true
  }),
  login: (username, password) => request('login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  completeOnboarding: (tourKey) => request('login', { method: 'PATCH', body: JSON.stringify({ tourKey }) }),
  impersonateStudent: (studentId) => request('impersonate', { method: 'POST', body: JSON.stringify({ studentId }) }),
  createStudent: (data) => classMutation('create-student', { method: 'POST', body: JSON.stringify(data) }),
  updateStudent: (data) => classMutation('create-student', { method: 'PUT', body: JSON.stringify(data) }),
  addStudentBalance: (studentId, amount) => request('create-student?action=add-balance', { method: 'POST', body: JSON.stringify({ studentId, amount }) }),
  resetPassword: (data, options = {}) => request('reset-password', { ...options, method: 'POST', body: JSON.stringify(data) }),
  createClass: (data) => classMutation('create-class', { method: 'POST', body: JSON.stringify(data) }),
  updateClass: (data) => classMutation('create-class?action=update', { method: 'PUT', body: JSON.stringify(data) }),
  // Trang giới thiệu (spec 005): bật lớp hiện công khai + lịch học + sĩ số tối đa (ADMIN).
  updateClassPublicIntro: ({ classId, publicListed, schedule, maxStudents }) => classMutation('create-class?action=update-public-intro', { method: 'PATCH', body: JSON.stringify({ action: 'update-public-intro', classId, publicListed, schedule, maxStudents }) }),
  getClasses: (params = '', options = {}) => getClassesCached(params, options),
  getWeeklyCalendar: (params = {}, options = {}) => {
    const sp = new URLSearchParams()
    if (params.weekStart) sp.set('weekStart', params.weekStart)
    if (params.classId) sp.set('classId', params.classId)
    return request(`weekly-calendar?${sp.toString()}`, { ...options, method: 'GET', silent: true })
  },
  deleteClass: (classId) => classMutation(`create-class?classId=${classId}`, { method: 'DELETE' }),
  removeStudentFromClass: (classId, studentId) => classMutation('create-class?action=remove-student', { method: 'POST', body: JSON.stringify({ classId, studentId }) }),
  getGradeBlocks: (params = {}) => request(`create-class?action=get-grade-blocks${params?.includeStats ? '&includeStats=true' : ''}`, { method: 'GET' }),
  createGradeBlock: (data) => classMutation('create-class?action=create-grade-block', { method: 'POST', body: JSON.stringify(data) }),
  updateGradeBlock: (data) => classMutation('create-class?action=update-grade-block', { method: 'PUT', body: JSON.stringify(data) }),
  deleteGradeBlock: (id) => classMutation(`create-class?action=delete-grade-block&id=${id}`, { method: 'DELETE' }),
  getClassSessions: (classId, month) => request(`create-class?action=get-sessions&classId=${classId}&month=${month}`, { method: 'GET' }),
  setClassSessions: (classId, sessionDates, month) => request('create-class?action=set-sessions', { method: 'POST', body: JSON.stringify({ classId, sessionDates, month }) }),
  getStudentSessions: (studentId, classId, month) => request(`create-class?action=get-student-sessions&studentId=${studentId}&classId=${classId}&month=${month}`, { method: 'GET' }),
  setStudentSessions: (studentId, classId, sessionDates, month) => request('create-class?action=set-student-sessions', { method: 'POST', body: JSON.stringify({ studentId, classId, sessionDates, month }) }),
  getAttendance: (classId, date) => request(`create-class?action=get-attendance&classId=${classId}&date=${date}`, { method: 'GET' }),
  saveAttendance: (data) => request('create-class?action=save-attendance', { method: 'POST', body: JSON.stringify(data) }),
  getAttendanceHistory: (classId, params = {}) => {
    const sp = new URLSearchParams({ action: 'get-attendance-history', classId })
    if (params.month) sp.set('month', params.month)
    if (params.page) sp.set('page', String(params.page))
    if (params.pageSize) sp.set('pageSize', String(params.pageSize))
    return request(`create-class?${sp.toString()}`, { method: 'GET' })
  },
  deleteAttendanceSession: (sessionId, classId, sessionDate) => request(`create-class?action=delete-attendance-session&sessionId=${sessionId || ''}${classId ? `&classId=${classId}` : ''}${sessionDate ? `&sessionDate=${sessionDate}` : ''}`, { method: 'DELETE' }),
  getClassKpiStats: (classId) => request(`create-class?action=get-class-kpi-stats&classId=${classId}`, { method: 'GET' }),
  getClassDebtSummary: (classId) => request(`create-class?action=get-class-debt-summary&classId=${classId}`, { method: 'GET' }),
  markTuitionPaid: (data) => request('create-class?action=mark-tuition-paid', { method: 'POST', body: JSON.stringify(data) }),
  markStudentTuitionPaid: (classId, studentId) => request('create-class?action=mark-student-tuition-paid', { method: 'POST', body: JSON.stringify({ classId, studentId }) }),
  collectClassTuition: (classId) => classMutation('create-class?action=collect-class-tuition', { method: 'POST', body: JSON.stringify({ classId }) }),
  waiveTuition: (data) => request('create-class?action=waive-tuition', { method: 'POST', body: JSON.stringify(data) }),
  getTuitionTransactions: (params = '') => request(`create-class?action=list-transactions${params ? `&${params}` : ''}`, { method: 'GET' }),
  updateStudentClassStatus: (classId, studentId, status) => classMutation('create-class?action=update-student-class-status', { method: 'POST', body: JSON.stringify({ classId, studentId, status }) }),
  addStudentToClass: (classId, studentId) => classMutation('create-class?action=add-student-to-class', { method: 'POST', body: JSON.stringify({ classId, studentId }) }),
  addStudentsToClass: (classId, studentIds) => classMutation('create-class?action=add-students-to-class', { method: 'POST', body: JSON.stringify({ classId, studentIds }) }),
  archiveClass: (classId, isArchived) => classMutation('create-class?action=archive-class', { method: 'POST', body: JSON.stringify({ classId, isArchived }) }),
  createChapter: (data) => request('create-chapter', { method: 'POST', body: JSON.stringify(data) }),
  getChapters: (classId = '', options = {}) => {
    let includeLessons = false
    const qParams = []

    if (typeof options === 'boolean') {
      includeLessons = options
      if (includeLessons) qParams.push('includeLessons=true')
    } else if (typeof options === 'object' && options !== null) {
      if (options.includeLessons) qParams.push('includeLessons=true')
      if (options.page !== undefined && options.page !== null) qParams.push(`page=${encodeURIComponent(options.page)}`)
      if (options.pageSize !== undefined && options.pageSize !== null) qParams.push(`pageSize=${encodeURIComponent(options.pageSize)}`)
      if (options.sort) qParams.push(`sort=${encodeURIComponent(options.sort)}`)
      if (options.q) qParams.push(`q=${encodeURIComponent(options.q)}`)
      if (options.format) qParams.push(`format=${encodeURIComponent(options.format)}`)
    }

    if (classId) qParams.unshift(`classId=${encodeURIComponent(classId)}`)
    const qs = qParams.length ? `?${qParams.join('&')}` : ''
    const fetchOpts = typeof options === 'object' && options !== null ? { ...options } : {}
    delete fetchOpts.includeLessons
    delete fetchOpts.page
    delete fetchOpts.pageSize
    delete fetchOpts.sort
    delete fetchOpts.q
    delete fetchOpts.format
    return request(`create-chapter${qs}`, { method: 'GET', ...fetchOpts })
  },
  deleteChapter: (chapterId) => request(`create-chapter?chapterId=${chapterId}`, { method: 'DELETE' }),
  updateChapter: (data) => request('create-chapter', { method: 'PUT', body: JSON.stringify(data) }),
  createLesson: (data) => request('create-lesson', { method: 'POST', body: JSON.stringify(data) }),
  updateLesson: (data) => request('create-lesson?action=update', { method: 'PUT', body: JSON.stringify(data) }),
  getLessons: (chapterId = '', options = {}) => {
    const qParams = []
    if (chapterId) qParams.push(`chapterId=${encodeURIComponent(chapterId)}`)
    if (typeof options === 'object' && options !== null) {
      if (options.page !== undefined && options.page !== null) qParams.push(`page=${encodeURIComponent(options.page)}`)
      if (options.pageSize !== undefined && options.pageSize !== null) qParams.push(`pageSize=${encodeURIComponent(options.pageSize)}`)
      if (options.format) qParams.push(`format=${encodeURIComponent(options.format)}`)
    }
    const qs = qParams.length ? `?${qParams.join('&')}` : ''
    const fetchOpts = typeof options === 'object' && options !== null ? { ...options } : {}
    delete fetchOpts.page
    delete fetchOpts.pageSize
    delete fetchOpts.format
    return request(`create-lesson${qs}`, { method: 'GET', ...fetchOpts })
  },
  getLesson: (lessonId, options = {}) => request(`create-lesson?lessonId=${lessonId}`, { method: 'GET', ...options }),
  searchClassLessons: (classId, q = '', options = {}) => {
    const { chapterId, sort, page, pageSize, isTrial, hasVideo, hasTheory, hasHomework, ...fetchOpts } = options
    const qParams = ['action=search']
    if (classId) qParams.push(`classId=${encodeURIComponent(classId)}`)
    if (q && q.trim()) qParams.push(`q=${encodeURIComponent(q.trim())}`)
    if (chapterId && chapterId !== 'all') qParams.push(`chapterId=${encodeURIComponent(chapterId)}`)
    if (sort) qParams.push(`sort=${encodeURIComponent(sort)}`)
    if (page !== undefined && page !== null) qParams.push(`page=${encodeURIComponent(page)}`)
    if (pageSize !== undefined && pageSize !== null) qParams.push(`pageSize=${encodeURIComponent(pageSize)}`)
    if (isTrial !== undefined && isTrial !== null) qParams.push(`isTrial=${encodeURIComponent(isTrial)}`)
    if (hasVideo !== undefined && hasVideo !== null) qParams.push(`hasVideo=${encodeURIComponent(hasVideo)}`)
    if (hasTheory !== undefined && hasTheory !== null) qParams.push(`hasTheory=${encodeURIComponent(hasTheory)}`)
    if (hasHomework !== undefined && hasHomework !== null) qParams.push(`hasHomework=${encodeURIComponent(hasHomework)}`)
    return request(`create-lesson?${qParams.join('&')}`, { method: 'GET', ...fetchOpts })
  },
  getClassCurriculumSummary: (classId, options = {}) => request(`create-lesson?action=search&classId=${encodeURIComponent(classId)}`, { method: 'GET', ...options }),
  getTrialLessons: () => request('create-lesson?isTrial=true', { method: 'GET', isPublic: true }),
  // Trang giới thiệu công khai (Edge Function public-intro, verify_jwt=false): danh sách lớp đang mở,
  // lịch học, sĩ số đang theo học. Không gửi Authorization; view tự xử lý loading/lỗi.
  getPublicIntro: (options = {}) => request('public-intro', { method: 'GET', isPublic: true, omitAuthorization: true, silent: true, ...options }),
  // Quản lý học thử (ADMIN) qua Edge Function trial-management.
  // - getTrialCatalog: GET toàn bộ catalog + KPI + metadata lớp/chương.
  // - saveTrialVideo: PATCH save-video (lưu nháp, giữ is_trial).
  // - publishTrialLesson: PATCH publish (URL + is_trial=true, bắt buộc video hợp lệ).
  // - revokeTrialLesson: PATCH revoke (chỉ is_trial=false, giữ video_url, idempotent).
  // Tất cả silent: view tự quản lý trạng thái loading/error, tránh overlay toàn cục.
  getTrialCatalog: (options = {}) => request('trial-management', { method: 'GET', silent: true, ...options }),
  saveTrialVideo: (lessonId, videoUrl) => request('trial-management', { method: 'PATCH', body: JSON.stringify({ lessonId, action: 'save-video', videoUrl }), silent: true }),
  publishTrialLesson: (lessonId, videoUrl) => request('trial-management', { method: 'PATCH', body: JSON.stringify({ lessonId, action: 'publish', videoUrl }), silent: true }),
  revokeTrialLesson: (lessonId) => request('trial-management', { method: 'PATCH', body: JSON.stringify({ lessonId, action: 'revoke' }), silent: true }),
  deleteLesson: (lessonId) => request(`create-lesson?lessonId=${lessonId}`, { method: 'DELETE' }),
  createMeetSession: (lessonId, title, googleAccountId) => request('meet-create', { method: 'POST', body: JSON.stringify({ lesson_id: lessonId, title, ...(googleAccountId ? { googleAccountId } : {}) }) }),
  getMeetSession: (lessonId) => request(`meet-create?lessonId=${lessonId}`, { method: 'GET', silent: true }),
  syncMeetNow: (lessonId) => request('meet-sync', { method: 'POST', body: JSON.stringify({ lesson_id: lessonId }) }),
  // Quản lý nhiều tài khoản Google cho Google Meet (chỉ ADMIN; token lưu Vault ở backend).
  getGoogleAccounts: () => request('google-accounts', { method: 'GET', silent: true }),
  startGoogleConnect: (returnHash) => request('google-oauth?action=start', { method: 'POST', body: JSON.stringify({ returnHash }) }),
  setDefaultGoogleAccount: (accountId) => request('google-accounts?action=set-default', { method: 'PUT', body: JSON.stringify({ accountId }) }),
  deleteGoogleAccount: (accountId, force = false) => request(`google-accounts?action=delete&accountId=${encodeURIComponent(accountId)}&force=${force ? 'true' : 'false'}`, { method: 'DELETE' }),
  importEnvGoogleAccount: () => request('google-accounts?action=import-env', { method: 'POST' }),
  generatePractice: (data) => request('question-bank?action=generate-practice', { method: 'POST', body: JSON.stringify(data) }),
  getWeakTopics: (params = {}) => {
    const sp = new URLSearchParams({ action: 'weak-topics' })
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') sp.set(k, String(v))
    })
    return request(`adaptive?${sp.toString()}`, { method: 'GET', silent: true })
  },
  createHomework: (data) => request('create-homework', { method: 'POST', body: JSON.stringify(data) }),
  assignHomeworkToClass: (data) => request('create-homework?action=assign-to-class', { method: 'POST', body: JSON.stringify(data) }),
  updateHomework: (data) => request('create-homework', { method: 'PUT', body: JSON.stringify(data) }),
  deleteHomework: (homeworkId, options = {}) => request(`create-homework?homeworkId=${homeworkId}`, { ...options, method: 'DELETE' }),
  getHomeworks: (lessonIdOrQuery = '', classId = '', extraParams = '', options = {}) => {
    let query = ''
    if (lessonIdOrQuery && typeof lessonIdOrQuery === 'object') {
      const sp = new URLSearchParams()
      Object.entries(lessonIdOrQuery).forEach(([k, v]) => {
        if (v !== undefined && v !== null && v !== '') {
          sp.set(k, v)
        }
      })
      query = sp.toString()
    } else if (typeof lessonIdOrQuery === 'string' && lessonIdOrQuery.includes('=')) {
      query = lessonIdOrQuery.startsWith('?') ? lessonIdOrQuery.substring(1) : lessonIdOrQuery
    } else if (lessonIdOrQuery) {
      query = `lessonId=${lessonIdOrQuery}`
    }
    if (classId) {
      query += `${query ? '&' : ''}classId=${classId}`
    }
    if (extraParams) {
      const extra = extraParams.startsWith('?') ? extraParams.substring(1) : extraParams
      query += `${query ? '&' : ''}${extra}`
    }
    return request(`create-homework${query ? `?${query}` : ''}`, { method: 'GET', ...options })
  },
  getTodoHomeworks: (params = '') => request(`create-homework?todoOnly=true${params ? (params.startsWith('&') ? params : `&${params}`) : ''}`, { method: 'GET' }),
  getMyHomeworks: (params = '') => request(`create-homework?action=my-homeworks${params ? (params.startsWith('&') ? params : `&${params}`) : ''}`, { method: 'GET' }),
  submitHomework: (data) => request('submit-homework', { method: 'POST', body: JSON.stringify(data) }),
  submitExamLog: (data, options = {}) => request('exam-log', { method: 'POST', body: JSON.stringify(data), keepalive: true, silent: true, ...options }),
  getExamLogs: (homeworkId, params = '', options = {}) => {
    if (params && typeof params === 'object') {
      options = params
      params = ''
    }
    const query = params ? (params.startsWith('&') ? params : `&${params}`) : ''
    return request(`exam-log?homeworkId=${homeworkId}${query}`, { method: 'GET', ...options })
  },
  getExamSessions: (homeworkId, options = {}) => request(`exam-session?homeworkId=${homeworkId}`, { method: 'GET', ...options }),
  reopenSubmission: (homeworkId, studentId, resetTimer, resetAnswers, options = {}) => request(`reopen-submission`, { method: 'POST', body: JSON.stringify({ homeworkId, studentId, resetTimer, resetAnswers }), ...options }),
  awardQuestionPoints: (submissionId, answerId, options = {}) => {
    const { awardMode, ...requestOptions } = options
    return request('reopen-submission?action=award-question', { method: 'POST', body: JSON.stringify({ submissionId, answerId, mode: awardMode || 'award' }), ...requestOptions })
  },
  editReviewQuestion: (submissionAnswerId, question, options = {}) => request('create-homework?action=edit-question', { method: 'POST', body: JSON.stringify({ submissionAnswerId, question }), ...options }),
  gradeEssay: (submissionId, answerId, score, feedback = '', options = {}) => request('reopen-submission?action=grade-essay', { method: 'POST', body: JSON.stringify({ submissionId, answerId, score, feedback }), ...options }),
  setBonus: (data) => request(`reopen-submission?action=set-bonus`, { method: 'POST', body: JSON.stringify(data) }),
  // Yêu cầu thêm lượt thi EXAM (specs/002-exam-attempt-request). Lỗi có err.code:
  // NOT_AT_LIMIT | REQUEST_PENDING | REQUEST_DAILY_LIMIT | FORBIDDEN | INVALID_EXAM
  // Thông báo của chính học sinh (vd kết quả yêu cầu thêm lượt thi).
  // GET → { items: [{ id, title, content, type, relatedId, isRead, createdAt }] }
  getStudentNotifications: ({ unreadOnly = true, limit = 20 } = {}, options = {}) => request(`student-notifications?unread=${unreadOnly ? 1 : 0}&limit=${Number(limit) || 20}`, { method: 'GET', silent: true, ...options }),
  // ids: mảng UUID, hoặc 'all' để đánh dấu tất cả → { updated }
  markNotificationsRead: (ids, options = {}) => request('student-notifications', { method: 'POST', body: JSON.stringify(ids === 'all' ? { all: true } : { ids }), silent: true, ...options }),
  requestExamAttempt: (homeworkId, options = {}) => request('exam-attempt-request', { method: 'POST', body: JSON.stringify({ homeworkId }), silent: true, ...options }),
  getExamAttemptRequest: (homeworkId, options = {}) => request(`exam-attempt-request?homeworkId=${encodeURIComponent(homeworkId)}`, { method: 'GET', silent: true, ...options }),
  initExamSession: (homeworkId, sessionToken, options = {}) => request(`exam-session`, { method: 'POST', body: JSON.stringify({ action: 'init', homeworkId, sessionToken }), silent: true, ...options }),
  heartbeatExamSession: (homeworkId, sessionToken, options = {}) => request(`exam-session`, { method: 'POST', body: JSON.stringify({ action: 'heartbeat', homeworkId, sessionToken }), silent: true, ...options }),
  autosaveExamSession: (homeworkId, sessionToken, draftAnswers, options = {}) => request(`exam-session`, { method: 'POST', body: JSON.stringify({ action: 'autosave', homeworkId, sessionToken, draftAnswers }), silent: true, ...options }),
  getDashboard: () => request('dashboard', { method: 'GET' }),
  getStatistics: (params = '') => request(`statistics?${params}`, { method: 'GET' }),
  getStudentHistory: (params = '', options = {}) => {
    let qs = ''
    if (typeof params === 'string') {
      qs = params ? (params.startsWith('?') ? params : `?${params}`) : ''
    } else if (params && typeof params === 'object') {
      const sp = new URLSearchParams()
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== null && v !== '') {
          sp.set(k, v)
        }
      })
      const str = sp.toString()
      qs = str ? `?${str}` : ''
    }
    return request(`student-history${qs}`, { method: 'GET', ...options })
  },
  listQuestionAppeals: (params = {}, options = {}) => {
    const sp = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') sp.set(key, String(value))
    }
    const qs = sp.toString()
    return request(`question-appeals${qs ? `?${qs}` : ''}`, { method: 'GET', ...options })
  },
  createQuestionAppeal: (data) => request('question-appeals', { method: 'POST', body: JSON.stringify(data) }),
  replyQuestionAppeal: (data) => request('question-appeals', { method: 'PATCH', body: JSON.stringify({ ...data, action: 'reply' }) }),
  closeQuestionAppeal: (data) => request('question-appeals', { method: 'PATCH', body: JSON.stringify({ ...data, action: 'close' }) }),
  // Báo cáo tiến độ học sinh (scope=report) — GET student-history?scope=report...
  // Respone: { scope, studentId, classId, period, summary, comparison, scoreTrend, topicBreakdown, submissions }
  // Wrapper riêng thay vì gọi getStudentHistory để caller cũ (params string) giữ nguyên hành vi.
  getStudentProgressReport: (params = {}, options = {}) => {
    const sp = new URLSearchParams({ scope: 'report' })
    Object.entries(params || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') sp.set(k, String(v))
    })
    return request(`student-history?${sp.toString()}`, { method: 'GET', ...options })
  },
  // Tiến độ cá nhân của học sinh (Edge Function student-progress, chỉ STUDENT, chỉ dữ liệu của chính mình).
  // - attendance: { classId, fromDate?, toDate? } -> { classId, className, fromDate, toDate, summary, sessions }
  // - achievements: {} -> { today, xp, streak, badges, rules }
  // - leaderboard: { classId, period: 'week'|'month' } -> { classId, className, period, fromDate, toDate, entries, me, totalStudents }
  getStudentAttendance: (params = {}, options = {}) => request(`student-progress?${progressQuery('attendance', params)}`, { method: 'GET', ...options }),
  getStudentAchievements: (options = {}) => request(`student-progress?${progressQuery('achievements')}`, { method: 'GET', ...options }),
  getClassLeaderboard: (params = {}, options = {}) => request(`student-progress?${progressQuery('leaderboard', params)}`, { method: 'GET', ...options }),
  // Nhận xét giáo viên cho báo cáo tiến độ (spec 007, ADMIN): GET trả { saved, draft }, PUT upsert trả bản đã lưu.
  // silent: khối soạn nhận xét tự quản lý loading/lỗi.
  getStudentReportNotes: (params = {}, options = {}) => {
    const sp = new URLSearchParams()
    ;['studentId', 'classId', 'fromDate', 'toDate'].forEach(k => { if (params[k]) sp.set(k, params[k]) })
    return request(`student-report-notes?${sp.toString()}`, { method: 'GET', silent: true, ...options })
  },
  saveStudentReportNotes: (payload = {}) => request('student-report-notes', { method: 'PUT', body: JSON.stringify(payload), silent: true }),
  // Quản lý link chia sẻ báo cáo tiến độ công khai (student-report-shares).
  // - createStudentReportShare POST /student-report-shares: { studentId, classId, fromDate, toDate, expiresInDays? }
  //   -> 201 { shareId, shareToken, expiresAt, createdAt, ..., status, period } (raw token chỉ 1 lần).
  // - listStudentReportShares GET /student-report-shares?studentId=..&classId=.. -> { studentId, classId, shares: [...] }
  //   (mỗi share: { shareId, studentId, classId, fromDate, toDate, createdBy, createdAt, expiresAt, revokedAt, status }).
  // - revokeStudentReportShare DELETE /student-report-shares?shareId=.. -> soft revoke idempotent.
  // KHÔNG có endpoint nào trả raw token/hash ở GET/DELETE nên client chỉ giữ token tạm thời sau khi create.
  createStudentReportShare: (data = {}) => request('student-report-shares', { method: 'POST', body: JSON.stringify(data) }),
  listStudentReportShares: (params = {}) => {
    const sp = new URLSearchParams()
    if (params.studentId) sp.set('studentId', params.studentId)
    if (params.classId) sp.set('classId', params.classId)
    const qs = sp.toString()
    return request(`student-report-shares${qs ? `?${qs}` : ''}`, { method: 'GET', ...(params.options || {}) })
  },
  revokeStudentReportShare: (shareId) => request(`student-report-shares?shareId=${encodeURIComponent(shareId || '')}`, { method: 'DELETE' }),
  // Báo cáo tiến độ đã chia sẻ công khai (scope=shared-report): KHÔNG Authorization (public).
  // Response: { scope:'SHARED_REPORT', shareId, expiresAt, studentName, className, period, summary, comparison, scoreTrend, topicBreakdown, submissions }
  // Payload không chứa internal IDs nhạy cảm (studentId/submissionId/homeworkId/...).
  getSharedReport: (params = {}, options = {}) => {
    const sp = new URLSearchParams({ scope: 'shared-report', shareToken: params.shareToken || '' })
    return request(`student-history?${sp.toString()}`, { method: 'GET', isPublic: true, omitAuthorization: true, ...options })
  },
  getStudents: (params = '', options = {}) => {
    let qs = ''
    if (typeof params === 'string') {
      qs = params ? (params.startsWith('?') ? params : `?${params}`) : ''
    } else if (params && typeof params === 'object') {
      const sp = new URLSearchParams()
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== null && v !== '') {
          sp.set(k, v)
        }
      })
      const str = sp.toString()
      qs = str ? `?${str}` : ''
    }
    return request(`create-student${qs}`, { method: 'GET', ...options })
  },
  // Thống kê học sinh có số dư BẰNG 0 (role = 'STUDENT' AND balance = 0).
  // - getZeroBalanceCount  -> { count }
  // - getZeroBalanceStudents -> { items, total, page, pageSize }
  // Chỉ ADMIN gọi được (Edge Function kiểm tra requireAdmin).
  getZeroBalanceCount: (filters = {}, options = {}) => {
    const sp = new URLSearchParams({ action: 'zero-balance-count' })
    if (filters.classId) sp.set('classId', filters.classId)
    if (filters.search) sp.set('search', filters.search)
    return request(`create-student?${sp.toString()}`, { method: 'GET', silent: true, ...options })
  },
  getZeroBalanceStudents: (params = {}, options = {}) => {
    const sp = new URLSearchParams({ action: 'zero-balance-list' })
    if (params.classId) sp.set('classId', params.classId)
    if (params.search) sp.set('search', params.search)
    if (params.page) sp.set('page', String(params.page))
    if (params.pageSize) sp.set('pageSize', String(params.pageSize))
    return request(`create-student?${sp.toString()}`, { method: 'GET', silent: true, ...options })
  },
  // 2 hàm dưới đây vẫn đang được gọi ở app.js / exam-proctoring.js / student-mgmt.js
  // nên giữ lại để tránh lỗi runtime "api.xxx is not a function".
  getHomeworkDetail: (homeworkId, options = {}) => request(`homework-detail?homeworkId=${homeworkId}`, { method: 'GET', ...options }),
  saveDraft: (data, options = {}) => request('homework-detail?action=save-draft', { method: 'POST', body: JSON.stringify(data), silent: true, ...options }),
  getMyDrafts: () => request('homework-detail?action=my-drafts', { method: 'GET', silent: true }),
  getDraft: (homeworkId) => request(`homework-detail?action=get-draft&homeworkId=${homeworkId}`, { method: 'GET', silent: true }),
  deleteDraft: (homeworkId) => request(`homework-detail?action=delete-draft&homeworkId=${homeworkId}`, { method: 'DELETE', silent: true }),
  deleteStudent: (studentId) => request(`create-student?studentId=${studentId}`, { method: 'DELETE' }),
  setUserLock: (userId, locked, options = {}) => request('user-activity?action=set-lock', { ...options, method: 'POST', body: JSON.stringify({ userId, locked }) }),
  logActivity: (data, options = {}) => request('user-activity', { method: 'POST', body: JSON.stringify(data), silent: true, ...options }),
  getUserActivity: (params = {}) => {
    const sp = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') sp.set(k, String(v))
    })
    return request(`user-activity?${sp.toString()}`, { method: 'GET', silent: true })
  },
  getTelegramConfig: (classId) => request(`create-class?action=get-telegram-config&classId=${classId}`, { method: 'GET' }),
  updateTelegramConfig: (data) => request('create-class?action=update-telegram-config', { method: 'PUT', body: JSON.stringify(data) }),
  deleteTelegramConfig: (classId) => request(`create-class?action=delete-telegram-config&classId=${classId}`, { method: 'DELETE' }),
  // Bot Zalo (spec 008): liên kết nhóm, bật/tắt nhắc, lịch học hằng tuần — chỉ ADMIN.
  getClassZalo: (classId) => request(`class-zalo?classId=${encodeURIComponent(classId)}`, { method: 'GET' }),
  createZaloLinkCode: (classId) => request('class-zalo?action=create-link-code', { method: 'POST', body: JSON.stringify({ classId }) }),
  updateZaloSettings: (data) => request('class-zalo?action=update-settings', { method: 'PUT', body: JSON.stringify(data) }),
  setClassSchedule: (classId, slots) => request('class-zalo?action=set-schedule', { method: 'PUT', body: JSON.stringify({ classId, slots }) }),
  sendZaloTest: (classId) => request('class-zalo?action=send-test', { method: 'POST', body: JSON.stringify({ classId }) }),
  unlinkZalo: (classId) => request(`class-zalo?action=unlink&classId=${encodeURIComponent(classId)}`, { method: 'DELETE' }),
  // Quản lý nhiều bot Zalo (mỗi bot tối đa 3 nhóm) — chỉ ADMIN; token không bao giờ trả về.
  getZaloBots: () => request('zalo-bots', { method: 'GET' }),
  addZaloBot: (token) => request('zalo-bots?action=add', { method: 'POST', body: JSON.stringify({ token }) }),
  setZaloBotActive: (botId, isActive) => request('zalo-bots?action=set-active', { method: 'PUT', body: JSON.stringify({ botId, isActive }) }),
  resetZaloBotWebhook: (botId) => request('zalo-bots?action=reset-webhook', { method: 'POST', body: JSON.stringify({ botId }) }),
  deleteZaloBot: (botId, force = false) => request(`zalo-bots?action=delete&botId=${encodeURIComponent(botId)}&force=${force ? 'true' : 'false'}`, { method: 'DELETE' }),
  getQuestionBank: (params = '') => request(`question-bank${params ? (params.startsWith('?') ? params : `?${params}`) : ''}`, { method: 'GET' }),
  getQuestionBankStats: (params = '') => request(`question-bank?stats=true${params ? `&${params}` : ''}`, { method: 'GET' }),
  checkQuestionBankAvailability: (params = '') => request(`question-bank?action=check-availability${params ? `&${params}` : ''}`, { method: 'GET' }),
  importQuestionBank: (data) => request('question-bank?action=import', { method: 'POST', body: JSON.stringify(data), allowPartialFailure: true }),
  importQuestionBankFromHomework: (data) => request('question-bank?action=import-from-homework', { method: 'POST', body: JSON.stringify(data) }),
  generateRandomExam: (data) => request('question-bank?action=generate-exam', { method: 'POST', body: JSON.stringify(data) }),
  swapQuestionInExam: (data) => request('question-bank?action=swap-question', { method: 'POST', body: JSON.stringify(data) }),
  createHomeworkFromBankQuestions: (data) => request('question-bank?action=create-from-selected', { method: 'POST', body: JSON.stringify(data) }),
  deleteQuestionFromBank: (id) => request(`question-bank?id=${id}`, { method: 'DELETE' }),
  deleteQuestionsBulkFromBank: (ids) => request('question-bank?action=bulk-delete', { method: 'POST', body: JSON.stringify({ ids }) }),
  updateQuestionInBank: (data) => request('question-bank', { method: 'PUT', body: JSON.stringify(data) }),
  getConstantTaxonomy: (params = '') => request(`question-bank?action=constant-taxonomy${params ? (params.startsWith('?') || params.startsWith('&') ? params : `&${params}`) : ''}`, { method: 'GET' }),
  previewSyncDynamicToConstant: (data) => request('question-bank?action=preview-sync', { method: 'POST', body: JSON.stringify(data) }),
  syncDynamicToConstant: (data) => request('question-bank?action=sync-dynamic-to-constant', { method: 'POST', body: JSON.stringify(data) }),
  createConstantTaxonomyItem: (data) => request('question-bank?action=create-constant-taxonomy', { method: 'POST', body: JSON.stringify(data) }),
  updateConstantTaxonomyItem: (data) => request('question-bank?action=update-constant-taxonomy', { method: 'PUT', body: JSON.stringify(data) }),
  deleteConstantTaxonomyItem: (data) => request('question-bank?action=delete-constant-taxonomy', { method: 'POST', body: JSON.stringify(data) }),
  guestList: (resource, params = {}, options = {}) => {
    const search = new URLSearchParams({ resource })
    for (const [key, value] of Object.entries(params)) {
      if (value != null && value !== '') search.set(key, value)
    }
    // Nội dung giới thiệu là công khai: không gửi token, để phiên hết hạn không làm đăng xuất.
    const anonymous = !params.admin && (resource === 'site-content' || !state.token && ['catalog', 'documents', 'exams'].includes(resource))
    return request(`guest-portal?${search}`, { ...options, method: 'GET', isPublic: anonymous, omitAuthorization: anonymous,
      preserveSession: resource === 'analytics' })
  },
  guestAction: (action, data = {}, options = {}) => {
    const anonymous = ['download','preview','start-practice','submit-practice','visit'].includes(action) && !state.token
    if (action === 'download') data = { requestId: globalThis.crypto?.randomUUID?.(), ...data }
    return request('guest-portal', { ...options, method: 'POST', isPublic: anonymous, omitAuthorization: anonymous,
      preserveSession: action === 'visit', body: JSON.stringify({ ...data, action }) })
  },
  uploadFile: async (file) => {
    const fileName = `${Date.now()}_${file.name.replace(/[^a-zA-Z0-9.]/g, '_')}`
    const contentType = file.type || 'application/pdf'
    showLoading()
    try {
      // 1. Lấy Pre-signed URL từ Edge Function mới
      const result = await request('upload-r2', {
        method: 'POST',
        body: JSON.stringify({ fileName, contentType })
      })

      if (!result || !result.uploadUrl) {
        throw new Error('Không thể lấy đường dẫn upload (Pre-signed URL) từ server.')
      }

      // 2. Upload file trực tiếp lên R2 bằng Pre-signed URL
      const uploadRes = await fetch(result.uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': contentType
        },
        body: file
      })

      if (!uploadRes.ok) {
        const errText = await uploadRes.text()
        throw new Error(`Upload to R2 failed: ${errText}`)
      }

      // 3. Trả về publicUrl thay vì fileName
      return result.publicUrl
    } finally {
      hideLoading()
    }
  }
}

export function unwrapPaginated(res) {
  if (res && res.items && Array.isArray(res.items)) {
    return {
      items: res.items,
      pagination: res.pagination || {
        page: 1,
        limit: res.items.length,
        total: res.items.length,
        totalPages: 1,
        hasPrevPage: false,
        hasNextPage: false
      }
    }
  }
  if (Array.isArray(res)) {
    return {
      items: res,
      pagination: {
        page: 1,
        limit: res.length,
        total: res.length,
        totalPages: 1,
        hasPrevPage: false,
        hasNextPage: false
      }
    }
  }
  return { items: [], pagination: null }
}
