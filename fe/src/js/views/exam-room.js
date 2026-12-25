if (typeof document !== 'undefined' && document.head) {
  import('../../css/mochi/exam-room.css')
  import('../../css/exam-focus-shield.css')
}
import { createFocusShield, applyShieldState } from '../utils/exam-focus-shield.js'
import { renderExamFocusShield } from '../components/exam-focus-shield.js'
import { renderNavbar } from '../components/navbar.js'
import { showToast } from '../components/toast.js'
import { state } from '../state.js'
import { api } from '../api.js'
import { openModal, closeModal } from '../components/modal.js'
import { renderMath, renderMarkdown } from '../utils/exam-parser.js'
import { getStudentTheme, getClassicStudentTheme, renderStudentThemeToggle } from '../theme.js'
import { isMochiUI } from '../ui-flag.js'
import { renderMascot } from '../components/mascot.js'
import { mochiConfirm, mochiAlert } from '../components/mochi-dialog.js'

// Mã lỗi máy chủ trả khi bắt đầu / tiếp tục phiên thi (exam-session) → xử lý thân thiện.
const EXAM_START_ERROR_CODES = ['ATTEMPT_LIMIT', 'EXAM_EXPIRED', 'INVALID_TOKEN']
export function examStartErrorCode(err) {
  const raw = `${err?.code || ''} ${err?.message || ''}`
  return EXAM_START_ERROR_CODES.find(code => raw.includes(code)) || ''
}
export function examStartErrorMessage(err) {
  switch (examStartErrorCode(err)) {
    case 'ATTEMPT_LIMIT': return 'Bạn đã dùng hết số lượt làm bài thi này.'
    case 'EXAM_EXPIRED': return 'Phiên thi đã hết giờ.'
    case 'INVALID_TOKEN': return 'Phiên thi trên thiết bị này không còn hợp lệ. Vui lòng tải lại trang.'
    default: return err?.message || 'Không thể bắt đầu phiên thi. Vui lòng thử lại.'
  }
}

// Máy chủ trả lời dứt khoát là không ghi bài (đề tắt, sai phiên, dữ liệu lỗi, hết đăng nhập) → nộp lại an toàn.
// Mất mạng, 5xx, 409 (đã có bài nộp / hết giờ) không thuộc nhóm này: vẫn khóa để tránh nộp trùng.
export function isSubmitRejected(err) {
  return [400, 403, 404].includes(err?.status) || isLoginExpired(err)
}
function submitRejectedReason(err) {
  const message = String(err?.message || '')
  if (/not found or not published/i.test(message)) return 'Đề thi đang tắt hoặc không còn tồn tại.'
  if (/session|INVALID_TOKEN/i.test(message)) return 'Phiên thi trên thiết bị này không còn hợp lệ.'
  if (/Forbidden|not assigned/i.test(message)) return 'Bạn không còn quyền làm đề thi này.'
  return message || 'Yêu cầu nộp bài bị từ chối.'
}
function isLoginExpired(err) {
  return String(err?.message || '').startsWith('Phiên làm việc đã hết hạn')
}

function escapeHtml(str) {
  if (!str) return ''
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

function getSessionTokenKey(hwId) {
  return `exam_session_token_${hwId}_${state.user?.id || 'guest'}`
}
function getActiveKey(hwId) {
  return `exam_active_${hwId}_${state.user?.id || 'guest'}`
}
function clearSessionStorageData(hwId) {
  if (!hwId) return
  try {
    localStorage.removeItem(getSessionTokenKey(hwId))
    localStorage.removeItem(getActiveKey(hwId))
    sessionStorage.removeItem(getSessionTokenKey(hwId))
    sessionStorage.removeItem(getActiveKey(hwId))
    sessionStorage.removeItem(`exam_session_token_${hwId}`)
    sessionStorage.removeItem(`exam_active_${hwId}`)
    sessionStorage.removeItem('mock_violations_count')
  } catch (e) {
    console.warn('clearSessionStorageData failed:', e)
  }
}

/**
 * Định dạng thời điểm yêu cầu theo giờ Việt Nam: HH:mm dd/MM
 */
export function formatAttemptTime(isoString) {
  if (!isoString) return ''
  try {
    const d = new Date(isoString)
    if (Number.isNaN(d.getTime())) return ''
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      hour12: false
    }).formatToParts(d)
    const p = {}
    for (const part of parts) {
      p[part.type] = part.value
    }
    return `${p.hour}:${p.minute} ${p.day}/${p.month}`
  } catch {
    return ''
  }
}

/**
 * Chuyển mã lỗi gửi yêu cầu thêm lượt thi sang thông báo tiếng Việt.
 * Tuyệt đối không trả về mã kỹ thuật thô.
 */
export function attemptRequestErrorMessage(errOrCode) {
  const code = typeof errOrCode === 'string'
    ? errOrCode
    : (errOrCode?.code || '')

  switch (code) {
    case 'NOT_AT_LIMIT':
      return 'Bạn vẫn còn lượt làm bài, hãy tải lại trang.'
    case 'REQUEST_PENDING':
      return 'Bạn đã có một yêu cầu đang chờ giáo viên duyệt.'
    case 'REQUEST_DAILY_LIMIT':
      return 'Bạn đã gửi tối đa 3 yêu cầu hôm nay.'
    case 'FORBIDDEN':
      return 'Bạn không có quyền gửi yêu cầu cho bài thi này.'
    case 'INVALID_EXAM':
      return 'Bài thi không hợp lệ hoặc chưa được mở.'
    default: {
      const msg = typeof errOrCode?.message === 'string' ? errOrCode.message : ''
      const hasRawCode = /NOT_AT_LIMIT|REQUEST_PENDING|REQUEST_DAILY_LIMIT|FORBIDDEN|INVALID_EXAM|ATTEMPT_LIMIT|HTTP\s+\d+|500|404|403|400|409|429/i.test(msg)
      if (msg && !hasRawCode && /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(msg)) {
        return msg
      }
      return 'Không gửi được yêu cầu, vui lòng thử lại.'
    }
  }
}

/**
 * Kiểm tra học sinh đã hết lượt thi chưa.
 * Ưu tiên hwData.effectiveMaxAttempts (0 = không giới hạn).
 */
// homework-detail trả effectiveMaxAttempts trong data.homework; chấp nhận cả cấp data.
export function effectiveMaxAttemptsOf(hwData) {
  const hw = hwData?.homework || hwData
  const value = hwData?.effectiveMaxAttempts ?? hw?.effectiveMaxAttempts
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export function isExamAttemptExceeded(hwData) {
  const hw = hwData?.homework || hwData
  if (!hw || !hw.id) return false
  const attemptsCount = hwData?.attemptsCount || 0
  const effective = effectiveMaxAttemptsOf(hwData)
  if (effective !== undefined) {
    const allowance = effective
    if (allowance === 0) return false // 0 = không giới hạn
    return attemptsCount >= allowance
  }
  const maxAttempts = hw.maxAttempts || hw.max_attempts || 1
  const grantedExtra = Math.max(0, (hwData?.activeAttemptNo || 0) - 1)
  const attemptAllowance = maxAttempts + grantedExtra
  return maxAttempts > 0 && attemptsCount >= attemptAllowance
}

const ATTEMPT_REQUEST_WAIT_MINUTES = 5
const ATTEMPT_REQUEST_WAIT_MESSAGE = 'Vui lòng chờ trong 5 phút để giáo viên duyệt. Nếu quá 5 phút vẫn chưa được duyệt, hãy liên hệ giáo viên.'

/** Yêu cầu đang chờ quá 5 phút (theo requestedAt) → nhắc học sinh liên hệ giáo viên. */
export function isAttemptRequestOverdue(requestedAt, now = Date.now()) {
  const t = Date.parse(requestedAt)
  return Number.isFinite(t) && (Number(now) || Date.now()) - t > ATTEMPT_REQUEST_WAIT_MINUTES * 60 * 1000
}

/** Yêu cầu đã duyệt nhưng lượt được cấp đã dùng hết (số lần nộp ≥ hạn mức hiệu lực). */
export function isAttemptGrantConsumed({ status, allowance, attemptsUsed } = {}) {
  const limit = Number(allowance)
  const used = Number(attemptsUsed)
  return status === 'APPROVED' && Number.isFinite(limit) && limit > 0 && Number.isFinite(used) && used >= limit
}

/**
 * Render HTML cho trạng thái yêu cầu thêm lượt thi trong popup.
 * Hỗ trợ các trạng thái: null / loading / PENDING / REJECTED / APPROVED.
 */
export function renderAttemptRequestState(state, options = {}) {
  const latest = state?.latest !== undefined ? state.latest : state
  const rawStatus = latest?.status || null
  const requestedAt = latest?.requestedAt || state?.requestedAt || null
  const remainingToday = typeof state?.remainingToday === 'number'
    ? state.remainingToday
    : (typeof latest?.remainingToday === 'number' ? latest.remainingToday : 3)
  // Yêu cầu gần nhất đã duyệt nhưng lượt được cấp đã dùng hết (đã nộp đủ allowance) → coi như chưa có
  // yêu cầu: cho gửi yêu cầu mới thay vì hiện "Vào thi".
  const grantConsumed = isAttemptGrantConsumed({ status: rawStatus, allowance: state?.allowance, attemptsUsed: state?.attemptsUsed })
  const status = grantConsumed ? null : rawStatus
  const notified = state?.notified !== undefined ? state.notified : latest?.notified
  const isLoading = state?.loading === true
  const errorMessage = options?.error || state?.error || ''

  let statusHtml = ''
  let actionHtml = ''

  if (isLoading) {
    statusHtml = `
      <div class="attempt-request-status-loading" style="font-size:14px; line-height:1.6; color:#64748b; display:flex; align-items:center; justify-content:center; gap:8px;">
        <i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Đang kiểm tra yêu cầu…
      </div>
    `
    actionHtml = `
      <div class="attempt-request-actions" style="margin-top:12px; display:flex; justify-content:center;">
        <button type="button" id="btn-request-attempt" class="btn-primary" disabled aria-disabled="true" aria-busy="true" style="min-height:44px; padding:10px 24px; width:auto; opacity:0.7; cursor:not-allowed;">
          <i class="fa-solid fa-spinner fa-spin" style="margin-right:6px;" aria-hidden="true"></i>Đang kiểm tra yêu cầu…
        </button>
      </div>
    `
  } else if (status === 'PENDING') {
    const timeText = formatAttemptTime(requestedAt)
    const overdue = isAttemptRequestOverdue(requestedAt, options?.now)
    statusHtml = `
      <div class="attempt-request-status-pending" style="font-size:14.5px; line-height:1.6; color:#0284c7; font-weight:600;">
        Đã gửi yêu cầu${timeText ? ` lúc ${escapeHtml(timeText)}` : ''}. Đang chờ giáo viên duyệt.
      </div>
      <div class="attempt-request-wait-hint" style="font-size:13.5px; line-height:1.55; color:${overdue ? '#b45309' : '#64748b'};">
        ${overdue
          ? '<i class="fa-solid fa-phone" aria-hidden="true" style="margin-right:6px;"></i>Đã quá 5 phút mà yêu cầu chưa được duyệt — vui lòng liên hệ trực tiếp giáo viên.'
          : `<i class="fa-regular fa-clock" aria-hidden="true" style="margin-right:6px;"></i>${escapeHtml(ATTEMPT_REQUEST_WAIT_MESSAGE)}`}
      </div>
    `
    actionHtml = `
      <div class="attempt-request-actions" style="margin-top:12px; display:none;">
        <button type="button" id="btn-request-attempt" class="btn-primary" disabled aria-disabled="true" style="min-height:44px; padding:10px 24px; width:auto; display:none;">
          Đang chờ giáo viên duyệt
        </button>
      </div>
    `
  } else if (status === 'REJECTED') {
    if (remainingToday > 0) {
      statusHtml = `
        <div class="attempt-request-status-rejected" style="font-size:14.5px; line-height:1.6; color:#ef4444; font-weight:600;">
          Yêu cầu gần nhất đã bị từ chối.
        </div>
        <div class="attempt-request-remaining" style="font-size:13.5px; line-height:1.5; color:#64748b;">
          Còn ${remainingToday} lần gửi hôm nay.
        </div>
      `
      actionHtml = `
        <div class="attempt-request-actions" style="margin-top:12px; display:flex; justify-content:center;">
          <button type="button" id="btn-request-attempt" class="btn-primary" data-action="request" style="min-height:44px; padding:10px 24px; width:auto; cursor:pointer;">
            <i class="fa-solid fa-hand-holding-hand" style="margin-right:8px;" aria-hidden="true"></i>Yêu cầu thêm lượt thi
          </button>
        </div>
      `
    } else {
      statusHtml = `
        <div class="attempt-request-status-rejected" style="font-size:14.5px; line-height:1.6; color:#ef4444; font-weight:600;">
          Yêu cầu gần nhất đã bị từ chối.
        </div>
        <div class="attempt-request-daily-limit" style="font-size:13.5px; line-height:1.5; color:#64748b;">
          Bạn đã gửi tối đa 3 yêu cầu hôm nay.
        </div>
      `
      actionHtml = `
        <div class="attempt-request-actions" style="margin-top:12px; display:flex; justify-content:center;">
          <button type="button" id="btn-request-attempt" class="btn-primary" disabled aria-disabled="true" style="min-height:44px; padding:10px 24px; width:auto; opacity:0.5; cursor:not-allowed;">
            <i class="fa-solid fa-hand-holding-hand" style="margin-right:8px;" aria-hidden="true"></i>Yêu cầu thêm lượt thi
          </button>
        </div>
      `
    }
  } else if (status === 'APPROVED') {
    statusHtml = `
      <div class="attempt-request-status-approved" style="font-size:14.5px; line-height:1.6; color:#059669; font-weight:600;">
        Giáo viên đã cấp thêm lượt thi.
      </div>
    `
    actionHtml = `
      <div class="attempt-request-actions" style="margin-top:12px; display:flex; justify-content:center;">
        <button type="button" id="btn-request-attempt" class="btn-primary" data-action="enter" style="min-height:44px; padding:10px 24px; width:auto; cursor:pointer; background:#059669;">
          <i class="fa-solid fa-play" style="margin-right:6px;" aria-hidden="true"></i>Vào thi
        </button>
      </div>
    `
  } else {
    // null / không có (kể cả khi lượt được cấp trước đó đã dùng hết)
    const canRequest = remainingToday > 0
    statusHtml = `
      ${grantConsumed ? `<div class="attempt-request-status-consumed" style="font-size:13.5px; line-height:1.5; color:#64748b;">Lượt thi được cấp trước đó đã được sử dụng.</div>` : ''}
      <div class="attempt-request-status-none" style="font-size:14px; line-height:1.6; color:#64748b;">
        ${canRequest ? 'Nếu cần làm lại, hãy gửi yêu cầu để được giáo viên cấp thêm lượt thi.' : 'Bạn đã gửi tối đa 3 yêu cầu hôm nay.'}
      </div>
    `
    actionHtml = `
      <div class="attempt-request-actions" style="margin-top:12px; display:flex; justify-content:center;">
        <button type="button" id="btn-request-attempt" class="btn-primary" ${canRequest ? 'data-action="request"' : 'disabled aria-disabled="true"'} style="min-height:44px; padding:10px 24px; width:auto; ${canRequest ? 'cursor:pointer;' : 'opacity:0.5; cursor:not-allowed;'}">
          <i class="fa-solid fa-hand-holding-hand" style="margin-right:8px;" aria-hidden="true"></i>Yêu cầu thêm lượt thi
        </button>
      </div>
    `
  }

  const noteHtml = notified === false
    ? `
      <div class="attempt-request-note" style="font-size:13px; line-height:1.5; color:#d97706; background:#fffbeb; border:1px solid #fef3c7; border-radius:8px; padding:8px 12px; text-align:left;">
        <i class="fa-solid fa-circle-info" style="margin-right:6px;" aria-hidden="true"></i>Hệ thống chưa gửi được thông báo, giáo viên sẽ thấy yêu cầu khi kiểm tra.
      </div>
    `
    : ''

  // Không lặp lại câu đã có trong phần trạng thái (vd "Bạn đã gửi tối đa 3 yêu cầu hôm nay").
  const errorHtml = errorMessage && !statusHtml.includes(escapeHtml(errorMessage))
    ? `
      <div class="attempt-request-error" style="font-size:13px; line-height:1.5; color:#dc2626; background:#fef2f2; border:1px solid #fee2e2; border-radius:8px; padding:8px 12px; text-align:left;">
        <i class="fa-solid fa-triangle-exclamation" style="margin-right:6px;" aria-hidden="true"></i>${escapeHtml(errorMessage)}
      </div>
    `
    : ''

  return `
    <div class="attempt-request-state-content" style="display:flex; flex-direction:column; gap:10px; text-align:center;">
      ${statusHtml}
      ${noteHtml}
      ${errorHtml}
      ${actionHtml}
    </div>
  `
}

export function shouldPollAttemptRequest(requestState, visibilityState = (typeof document !== 'undefined' ? document.visibilityState : 'visible')) {
  if (!requestState || requestState.status !== 'PENDING') return false
  if (visibilityState !== 'visible') return false
  return true
}

/**
 * Hiển thị popup hết lượt làm bài, tích hợp chức năng gửi yêu cầu thêm lượt thi.
 */
export function showAttemptLimitModal(homework = null, homeworkData = null) {
  const hwData = homeworkData || state.currentHomework
  const hw = homework || hwData?.homework || hwData
  if (!hw || !hw.id) return

  clearSessionStorageData(hw.id)

  let currentRequestState = { loading: true }
  let isSubmitting = false
  let pollIntervalId = null
  let inFlight = false

  const stopPolling = () => {
    if (pollIntervalId) {
      clearInterval(pollIntervalId)
      pollIntervalId = null
    }
  }

  const pollAttemptRequest = async () => {
    const container = document.getElementById('attempt-request-state-container')
    if (!container) {
      stopPolling()
      return
    }

    const vis = typeof document !== 'undefined' ? document.visibilityState : 'visible'
    if (!shouldPollAttemptRequest(currentRequestState, vis)) {
      if (currentRequestState?.status !== 'PENDING') {
        stopPolling()
      }
      return
    }

    if (inFlight) return
    inFlight = true

    try {
      const res = await api.getExamAttemptRequest(hw.id)
      if (!document.getElementById('attempt-request-state-container')) {
        stopPolling()
        return
      }

      const latest = res?.latest || null
      const newStatus = latest?.status || null

      if (newStatus === 'APPROVED') {
        stopPolling()
        currentRequestState = {
          latest,
          status: 'APPROVED',
          requestedAt: latest?.requestedAt || null,
          decidedAt: latest?.decidedAt || null,
          remainingToday: typeof res?.remainingToday === 'number' ? res.remainingToday : 3,
          allowance: res?.allowance,
          attemptsUsed: res?.attemptsUsed
        }
        updateModalBody(currentRequestState)
        showToast('Giáo viên đã cấp thêm lượt thi cho bạn!', 'success')
      } else if (newStatus === 'REJECTED') {
        stopPolling()
        currentRequestState = {
          latest,
          status: 'REJECTED',
          requestedAt: latest?.requestedAt || null,
          decidedAt: latest?.decidedAt || null,
          remainingToday: typeof res?.remainingToday === 'number' ? res.remainingToday : 0,
          allowance: res?.allowance,
          attemptsUsed: res?.attemptsUsed
        }
        updateModalBody(currentRequestState)
        showToast('Yêu cầu thêm lượt thi đã bị từ chối.', 'info')
      } else if (newStatus === 'PENDING') {
        // Vẽ lại để lời nhắc "quá 5 phút → liên hệ giáo viên" tự xuất hiện khi popup còn mở.
        updateModalBody(currentRequestState)
      } else {
        stopPolling()
      }
    } catch (_e) {
      // Lỗi mạng: im lặng, thử lại lần sau.
    } finally {
      inFlight = false
    }
  }

  const startPolling = () => {
    stopPolling()
    if (currentRequestState?.status === 'PENDING') {
      pollIntervalId = setInterval(pollAttemptRequest, 15000)
    }
  }

  const cleanupNav = () => {
    stopPolling()
    window.removeEventListener('hashchange', cleanupNav)
    window.removeEventListener('beforeunload', cleanupNav)
  }
  window.addEventListener('hashchange', cleanupNav)
  window.addEventListener('beforeunload', cleanupNav)

  const bindButtons = () => {
    const btn = document.getElementById('btn-request-attempt')
    if (!btn) return

    btn.onclick = async () => {
      const action = btn.dataset.action
      if (action === 'enter') {
        window.location.reload()
        return
      }
      if (action === 'request') {
        if (isSubmitting || btn.disabled) return
        isSubmitting = true
        btn.disabled = true
        btn.setAttribute('aria-busy', 'true')
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin" style="margin-right:6px;" aria-hidden="true"></i>Đang gửi yêu cầu…'

        try {
          const res = await api.requestExamAttempt(hw.id)
          showToast('Đã gửi yêu cầu tới giáo viên.', 'success')
          // Thông báo rõ thời gian chờ (hộp thoại Mochi nằm trên popup hết lượt).
          void mochiAlert({ title: 'Đã gửi yêu cầu thêm lượt thi', message: ATTEMPT_REQUEST_WAIT_MESSAGE, confirmLabel: 'Đã hiểu', tone: 'success' })
          currentRequestState = {
            status: 'PENDING',
            requestId: res?.requestId,
            requestedAt: res?.requestedAt || new Date().toISOString(),
            remainingToday: res?.remainingToday,
            notified: res?.notified
          }
          updateModalBody(currentRequestState)
          startPolling()
        } catch (err) {
          console.warn('[exam-room] Gửi yêu cầu thêm lượt thi thất bại:', err)
          const errCode = err?.code || ''
          const errMsg = attemptRequestErrorMessage(err)
          showToast(errMsg, 'error')

          if (errCode === 'REQUEST_DAILY_LIMIT') {
            stopPolling()
            currentRequestState = {
              status: 'REJECTED',
              remainingToday: 0
            }
            updateModalBody(currentRequestState, { error: errMsg })
          } else if (errCode === 'REQUEST_PENDING') {
            currentRequestState = {
              status: 'PENDING',
              requestedAt: new Date().toISOString()
            }
            updateModalBody(currentRequestState, { error: errMsg })
            startPolling()
          } else {
            updateModalBody(currentRequestState, { error: errMsg })
          }
        } finally {
          isSubmitting = false
        }
      }
    }
  }

  const updateModalBody = (reqState, options = {}) => {
    const container = document.getElementById('attempt-request-state-container')
    if (container) {
      container.innerHTML = renderAttemptRequestState(reqState, {
        hwTitle: hw.title,
        ...options
      })
      bindButtons()
    }
  }

  openModal(
    'Bạn đã hết lượt làm bài',
    `<div id="attempt-limit-modal-body" style="display:flex; flex-direction:column; gap:12px; text-align:center;">
      <div style="font-size:15px; line-height:1.6;">Bạn đã dùng hết số lượt làm bài thi <strong>${escapeHtml(hw.title || '')}</strong>.</div>
      <div id="attempt-request-state-container">
        ${renderAttemptRequestState(currentRequestState, { hwTitle: hw.title })}
      </div>
    </div>`,
    null,
    {
      cancelLabel: 'Đóng',
      showCancel: true,
      dismissOnBackdrop: false,
      onCancel: () => {
        stopPolling()
        window.location.hash = '#my-classes'
      }
    }
  )

  bindButtons()

  // Khi mở: gọi api.getExamAttemptRequest(hw.id) để hiện trạng thái
  if (typeof api?.getExamAttemptRequest === 'function') {
    api.getExamAttemptRequest(hw.id)
      .then(res => {
        const latest = res?.latest || null
        currentRequestState = {
          latest,
          status: latest?.status || null,
          requestedAt: latest?.requestedAt || null,
          decidedAt: latest?.decidedAt || null,
          remainingToday: typeof res?.remainingToday === 'number' ? res.remainingToday : 3,
          allowance: res?.allowance,
          attemptsUsed: res?.attemptsUsed
        }
        updateModalBody(currentRequestState)
        if (currentRequestState.status === 'PENDING') {
          startPolling()
        } else {
          stopPolling()
        }
      })
      .catch(err => {
        console.warn('[exam-room] Không tải được trạng thái yêu cầu:', err)
        // Lỗi tải: vẫn cho gửi
        stopPolling()
        currentRequestState = { latest: null, remainingToday: 3 }
        updateModalBody(currentRequestState)
      })
  } else {
    stopPolling()
    currentRequestState = { latest: null, remainingToday: 3 }
    updateModalBody(currentRequestState)
  }
}

// The exam room has no .app-layout root; app.js updates this shell on theme changes.
const examShell = () => {
  // Giao diện cũ chỉ có navy/hồng; Mochi dùng đủ 4 bảng màu.
  const theme = isMochiUI() ? getStudentTheme() : getClassicStudentTheme()
  return `exam-room-layout${theme === 'dark' ? ' navy-student' : theme === 'sakura' ? ' pastel-student' : ''}`
}

// Student's current answers state for exam
let studentAnswers = {
  mc: {}, // { 1: 'A', 2: 'B', ... }
  tf: {}, // { 1: { a: true, b: false, c: true, d: false }, ... }
  sa: {},
  essay: {}  // { 1: 'Văn bản nhiều dòng', ... }
}
let isDraftRestored = false
let flaggedQuestions = new Set()

function formatExamContent(str) {
  if (!str) return ''
  return renderMarkdown(str)
}

function parsePromptPayload(rawPrompt, fallbackContent) {
  let promptData = { text: '', imageUrl: '', options: [], statements: [], explanation: '', isInteractive: false }
  try {
    if (typeof rawPrompt === 'string') {
      const parsed = JSON.parse(rawPrompt)
      if (parsed && typeof parsed === 'object') promptData = { ...promptData, ...parsed }
      else promptData.text = rawPrompt
    } else if (typeof rawPrompt === 'object' && rawPrompt !== null) {
      promptData = { ...promptData, ...rawPrompt }
    }
  } catch (_) {
    promptData.text = rawPrompt || ''
  }

  // Unwrap if promptData.text is itself a stringified JSON (prevent double-nested JSON bug)
  let unwrapLimit = 0
  while (typeof promptData.text === 'string' && promptData.text.trim().startsWith('{') && unwrapLimit < 3) {
    try {
      const inner = JSON.parse(promptData.text)
      if (inner && typeof inner === 'object' && (inner.text !== undefined || inner.options || inner.statements)) {
        promptData = {
          ...promptData,
          ...inner,
          text: inner.text !== undefined ? inner.text : promptData.text,
          options: (inner.options && inner.options.length) ? inner.options : promptData.options,
          statements: (inner.statements && inner.statements.length) ? inner.statements : promptData.statements,
          explanation: inner.explanation || promptData.explanation || '',
          imageUrl: inner.imageUrl || promptData.imageUrl || '',
          isInteractive: inner.isInteractive !== undefined ? inner.isInteractive : promptData.isInteractive
        }
        unwrapLimit++
      } else {
        break
      }
    } catch (_) {
      break
    }
  }

  if (!Array.isArray(promptData.options)) promptData.options = []
  if (!Array.isArray(promptData.statements)) promptData.statements = []
  if (!promptData.text && fallbackContent) promptData.text = fallbackContent

  return promptData
}

function getDraftStorageKey(hwId) {
  const userId = state.user?.id || 'anonymous'
  return `exam_draft_${userId}_${hwId}`
}

function loadDraftFromStorage(hwId) {
  try {
    const raw = localStorage.getItem(getDraftStorageKey(hwId))
    if (!raw) return null
    return JSON.parse(raw)
  } catch (e) {
    return null
  }
}

function saveDraftToStorage(hwId, answers, timeLeft) {
  try {
    const data = {
      answers,
      timeLeft,
      updatedAt: new Date().toISOString()
    }
    localStorage.setItem(getDraftStorageKey(hwId), JSON.stringify(data))
    const el = document.getElementById('exam-autosave-status')
    if (el) el.textContent = 'Nháp đã lưu trên thiết bị (chưa xác nhận trên máy chủ)'
  } catch (e) {}
}

function clearDraftStorage(hwId) {
  try {
    localStorage.removeItem(getDraftStorageKey(hwId))
  } catch (e) {}
}

function updateAutosaveIndicator(saved = true) {
  const el = document.getElementById('exam-autosave-status')
  if (!el) return
  if (saved) {
    const now = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    el.innerHTML = `<i class="fa-solid fa-cloud-arrow-up" style="color:#10b981;"></i> Đã lưu nháp (${now})`
    el.style.color = '#065f46'
    el.style.background = '#ecfdf5'
    el.style.borderColor = '#a7f3d0'
  } else {
    el.innerHTML = `<i class="fa-solid fa-spinner fa-spin" style="color:#0284c7;"></i> Đang lưu nháp...`
    el.style.color = '#0369a1'
    el.style.background = '#f0f9ff'
    el.style.borderColor = '#bae6fd'
  }
}

function showAutosaveError() {
  const el = document.getElementById('exam-autosave-status')
  if (el) {
    el.textContent = 'Chưa lưu được nháp lên máy chủ (nháp trên thiết bị vẫn được giữ)'
    el.style.color = '#b45309'
  }
}

// === EXAM_AUTOSAVE_ENGINE_START ===
// Autosave server ngay sau mỗi thay đổi đáp án (MC/TF/SA/essay incl. bỏ chọn).
// Local ghi ngay qua saveDraftToStorage; engine bên dưới debounce ~800ms,
// serialize (chỉ 1 request bay; sửa trong lúc chờ được gửi lượt kế với bản mới
// nhất, không ghi đè ngược), snapshot clone để confirmedServerDraft chỉ chứa
// bản ĐÃ được máy chủ xác nhận. Lỗi: giữ dirty cục bộ + retry tối đa 2 lần.
function createExamAutosaveEngine(deps) {
  const delayMs = deps.delayMs != null ? deps.delayMs : 800
  let timer = null
  let dirty = false
  let revision = 0
  let retryCount = 0
  let inFlight = null
  let disposed = false
  const clearTimer = () => { if (timer) { clearTimeout(timer); timer = null } }
  const alive = () => !disposed && deps.isEnabled() && !deps.isLocked()
  function schedule() {
    if (!alive()) return
    dirty = true; revision++; retryCount = 0
    clearTimer()
    timer = setTimeout(() => { timer = null; void flush() }, delayMs)
  }
  function flush() {
    clearTimer()
    if (!alive()) return Promise.resolve(false)
    if (inFlight) return inFlight
    if (!dirty) return Promise.resolve(true)
    const run = (async () => {
      while (dirty && alive()) {
        const rev = revision
        const snap = deps.snapshot()
        dirty = false
        try {
          await deps.save(snap)
          retryCount = 0
          if (deps.onSaved) deps.onSaved(snap, rev === revision && !dirty)
        } catch (err) {
          dirty = true
          retryCount++
          if (deps.onError) deps.onError(err, retryCount <= 2)
          if (retryCount <= 2 && alive()) {
            clearTimer()
            timer = setTimeout(() => { timer = null; void flush() }, 800 * retryCount)
          }
          break
        }
      }
      return true
    })()
    inFlight = run
    void run.finally(() => { if (inFlight === run) inFlight = null })
    return run
  }
  return { schedule, flush, dispose() { disposed = true; clearTimer() }, isDirty: () => dirty, getRevision: () => revision }
}
// === EXAM_AUTOSAVE_ENGINE_END ===

function cloneJSON(value) {
  try { return JSON.parse(JSON.stringify(value)) } catch (_) { return value }
}

function isMochiMode() {
  return Boolean(state.token) && state.user?.role === 'STUDENT' && isMochiUI()
}

// =========================================================
// MAIN RENDER: EXAM ROOM VIEW (NO SIDEBAR)
// =========================================================
export function renderClassicExamRoomView() {
  const hwData = state.currentHomework
  const hw = hwData?.homework || hwData
  const questions = hwData?.questions || []

  if (!hw || !hw.id) {
    return `
      <div class="${examShell()}">
        <div style="padding:60px 20px; text-align:center; color:#64748b;">
          <i class="fa-solid fa-spinner fa-spin" style="font-size:32px; color:#0284c7; margin-bottom:12px;"></i>
          <p style="font-size:15px; font-weight:600;">Đang chuẩn bị đề thi...</p>
        </div>
      </div>
    `
  }

  const maxAttempts = hw.maxAttempts || hw.max_attempts || 1
  const isExceeded = isExamAttemptExceeded(hwData)
  const displayLimit = (effectiveMaxAttemptsOf(hwData) || 0) > 0 ? effectiveMaxAttemptsOf(hwData) : maxAttempts

  if (isExceeded) {
    return `
      <div class="${examShell()}">
        <div style="max-width:540px; margin: 80px auto; padding: 40px; background:#ffffff; border-radius: 16px; box-shadow: 0 4px 24px rgba(0,0,0,0.06); border: 1px solid #e2e8f0; text-align:center;">
          <i class="fa-solid fa-lock" style="font-size:56px; color:#ef4444; margin-bottom:20px;"></i>
          <h2 style="font-weight:700; color:#0f172a; margin-bottom:12px; font-family:var(--font-heading);">Đạt Giới Hạn Lượt Thi</h2>
          <p style="font-size:14.5px; color:#475569; line-height:1.6; margin-bottom:24px;">
            Bài thi chính thức <strong>${escapeHtml(hw.title)}</strong> chỉ cho phép thực hiện tối đa <strong>${displayLimit}</strong> lần.<br>
            Bạn đã nộp bài thi này và không thể làm lại trừ khi được giáo viên cấp quyền.
          </p>
          <button class="btn-primary" onclick="window.location.hash='#my-classes'" style="padding:10px 24px; font-size:14px; cursor:pointer;">
            <i class="fa-solid fa-arrow-left"></i> Quay lại danh sách lớp học
          </button>
        </div>
      </div>
    `
  }

  // Check saved draft
  const savedDraft = loadDraftFromStorage(hw.id)
  isDraftRestored = !!(savedDraft && savedDraft.answers && (
    Object.keys(savedDraft.answers.mc || {}).length > 0 ||
    Object.keys(savedDraft.answers.tf || {}).length > 0 ||
    Object.keys(savedDraft.answers.sa || {}).length > 0
    || Object.keys(savedDraft.answers.essay || {}).length > 0
  ))

  studentAnswers = {
    mc: savedDraft?.answers?.mc || {},
    tf: savedDraft?.answers?.tf || {},
    sa: savedDraft?.answers?.sa || {},
    essay: savedDraft?.answers?.essay || {}
  }

  // Parse questions
  const parsedQuestionList = questions.map(q => {
    const pObj = parsePromptPayload(q.prompt, q.content)
    const qNum = q.question_number || q.questionNumber
    const rawType = (q.question_type || q.questionType || '').toUpperCase()
    const isTf = rawType === 'TRUE_FALSE' || rawType === 'TF' || (pObj.statements && pObj.statements.length > 0)
    const isSa = rawType === 'SHORT_ANSWER' || rawType === 'SA'
    const isEssay = rawType === 'ESSAY' || rawType === 'TL'
    const questionType = isTf ? 'TRUE_FALSE' : (isEssay ? 'ESSAY' : (isSa ? 'SHORT_ANSWER' : 'MULTIPLE_CHOICE'))

    let promptText = pObj.text || q.content || (typeof q.prompt === 'string' && !q.prompt.trim().startsWith('{') ? q.prompt : '') || `Câu hỏi số ${qNum}`
    let options = []

    if (isTf) {
      let rawStatements = []
      if (Array.isArray(q.statements) && q.statements.length > 0) rawStatements = q.statements
      else if (Array.isArray(pObj.statements) && pObj.statements.length > 0) rawStatements = pObj.statements
      else if (Array.isArray(q.options) && q.options.length > 0) rawStatements = q.options
      else if (Array.isArray(pObj.options) && pObj.options.length > 0) rawStatements = pObj.options
      else if (typeof q.statements === 'object' && q.statements !== null) {
        rawStatements = ['a', 'b', 'c', 'd'].map(k => ({ key: k, text: q.statements[k] || '' }))
      } else if (typeof pObj.statements === 'object' && pObj.statements !== null) {
        rawStatements = ['a', 'b', 'c', 'd'].map(k => ({ key: k, text: pObj.statements[k] || '' }))
      }

      const tfKeys = ['a', 'b', 'c', 'd']
      options = tfKeys.map((k, idx) => {
        const found = rawStatements.find(s => {
          if (!s) return false
          const sKey = String(s.key || s.id || '').trim().toLowerCase()
          return sKey === k
        }) || rawStatements[idx]

        let stmtText = ''
        if (found) {
          if (typeof found === 'string') stmtText = found
          else if (typeof found === 'object') stmtText = found.text || found.content || found.prompt || ''
        }
        stmtText = stmtText.replace(/^[a-d]\s*[\)\.:]\s*/i, '').trim()
        return { id: k, text: stmtText }
      })
    } else if (!isSa && !isEssay) {
      let rawOptions = pObj.options.length > 0 ? pObj.options : (q.options || [])
      if (Array.isArray(rawOptions) && rawOptions.length > 0) {
        options = rawOptions.map((opt, idx) => {
          if (typeof opt === 'string') return { id: ['A', 'B', 'C', 'D'][idx] || String(idx + 1), text: opt }
          return { id: (opt.id || opt.key || ['A', 'B', 'C', 'D'][idx] || '').toUpperCase(), text: opt.text || opt.content || '' }
        })
      } else if (typeof rawOptions === 'object' && rawOptions !== null) {
        options = ['A', 'B', 'C', 'D'].map(k => ({ id: k, text: rawOptions[k] || '' }))
      }
      if (!options || options.length === 0) {
        options = ['A', 'B', 'C', 'D'].map(k => ({ id: k, text: '' }))
      }
    }

    return {
      id: q.id,
      questionNumber: qNum,
      questionType,
      points: q.points || (questionType === 'TRUE_FALSE' ? 1.0 : (questionType === 'SHORT_ANSWER' ? 0.5 : 1.0)),
      promptText,
      imageUrl: pObj.imageUrl || '',
      options,
      explanation: pObj.explanation || q.explanation || ''
    }
  })

  // Count answered
  const totalQuestions = parsedQuestionList.length
  let answeredCount = 0
  parsedQuestionList.forEach(q => {
    const qNum = q.questionNumber
    if (q.questionType === 'MULTIPLE_CHOICE' && studentAnswers.mc[qNum]) answeredCount++
    else if (q.questionType === 'TRUE_FALSE') {
      const tf = studentAnswers.tf[qNum] || {}
      if (['a', 'b', 'c', 'd'].every(k => tf[k] !== undefined)) answeredCount++
    } else if (q.questionType === 'SHORT_ANSWER' && studentAnswers.sa[qNum] && String(studentAnswers.sa[qNum]).trim() !== '') {
      answeredCount++
    } else if (q.questionType === 'ESSAY' && studentAnswers.essay[qNum] && String(studentAnswers.essay[qNum]).trim() !== '') {
      answeredCount++
    }
  })
  const progressPercent = totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0

  const hasAttachedPdf = !!(hw && (hw.pdfUrl || (hw.pdfPath && hw.pdfPath !== 'INTERACTIVE' && hw.pdfPath !== 'Homework_Attachment.pdf' && hw.pdfPath.endsWith('.pdf'))))
  const pdfDownloadUrl = (hw?.pdfUrl || '').replace(/https?:\/\/kong:8000/, import.meta.env.VITE_SUPABASE_URL || 'http://localhost:54321')
  const studentFullName = state.user?.fullName || state.user?.username || 'Thí sinh'

  return `
    <div class="${examShell()}">
      ${renderExamFocusShield({ mochi: false })}
      <!-- TOP EXAM TOOLBAR (Dedicated Focus Bar, No Sidebar button) -->
      <header class="exam-top-toolbar">
        <div class="exam-toolbar-identity" style="display:flex; align-items:center; gap:16px; min-width:0; flex:1 1 auto;">
          <button type="button" class="exam-toolbar-back" aria-label="Rời phòng thi" title="Rời phòng thi">
            <i class="fa-solid fa-arrow-left" aria-hidden="true"></i><span>Quay lại</span>
          </button>
          <div class="brand-logo" style="margin:0; padding:0; cursor:default; font-size:18px;">
            <i class="fa-solid fa-graduation-cap"></i>
            <span>EduPortal</span>
          </div>
          <div style="height:24px; width:1px; background:#cbd5e1;"></div>
          <div class="exam-toolbar-heading" style="min-width:0; overflow:hidden;">
            <div class="exam-toolbar-badges" style="display:flex; align-items:center; gap:8px; margin-bottom:2px; flex-wrap:wrap;">
              <span style="background:#fee2e2; color:#b91c1c; border:1px solid #fecaca; font-weight:800; font-size:11px; padding:2px 8px; border-radius:6px; display:inline-flex; align-items:center; gap:4px;">
                <i class="fa-solid fa-shield-halved"></i> PHÒNG THI CHÍNH THỨC
              </span>
              <span id="exam-autosave-status" style="font-size:11.5px; color:#065f46; background:#ecfdf5; border:1px solid #a7f3d0; padding:2px 10px; border-radius:12px; font-weight:600; display:inline-flex; align-items:center; gap:4px;">
                <i class="fa-solid fa-cloud-arrow-up" style="color:#10b981;"></i> Tự động lưu nháp
              </span>
            </div>
            <h1 style="font-family:var(--font-heading); font-size:16px; font-weight:700; color:#0f172a; margin:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
              ${escapeHtml(hw.title)}
            </h1>
          </div>
        </div>

        <div class="exam-toolbar-actions" style="display:flex; align-items:center; gap:12px; flex-shrink:0;">
          ${renderStudentThemeToggle('exam-student-theme-toggle')}
          <div style="display:flex; align-items:center; gap:8px; font-size:13px; color:#475569; background:#f8fafc; padding:6px 12px; border-radius:8px; border:1px solid #e2e8f0;">
            <i class="fa-solid fa-user-graduate" style="color:#0284c7;"></i>
            <strong style="color:#0f172a;">${escapeHtml(studentFullName)}</strong>
          </div>

          ${hasAttachedPdf ? `
            <button type="button" id="btn-toggle-exam-pdf" class="btn-secondary" style="padding:7px 14px; font-size:12.5px; font-weight:600; background:#f0fdf4; color:#16a34a; border:1px solid #bbf7d0; border-radius:8px; display:inline-flex; align-items:center; gap:6px; cursor:pointer;" title="Mở đối chiếu đề bài PDF đính kèm">
              <i class="fa-solid fa-file-pdf"></i> Xem Đề PDF
            </button>
          ` : ''}

          <!-- Countdown Timer Box -->
          <div class="timer-box" style="padding:7px 18px; font-size:16px; font-weight:800; border-radius:8px; background:#eff6ff; color:#0066cc; border:1.5px solid #bfdbfe; display:inline-flex; align-items:center; gap:7px; letter-spacing:0.5px;">
            <i class="fa-regular fa-clock" style="color:#0284c7;"></i> 
            <span id="exam-timer-display">${String(hw.durationMinutes || 45).padStart(2, '0')}:00</span>
          </div>

          <button type="button" id="btn-top-submit-exam" class="btn-primary" style="padding:8px 20px; font-size:13px; font-weight:700; background:#059669; border-color:#059669; cursor:pointer; display:inline-flex; align-items:center; gap:6px;">
            <i class="fa-solid fa-paper-plane"></i> Nộp bài
          </button>
        </div>
      </header>

      <!-- MAIN BODY CONTAINER -->
      <main class="exam-room-body">
        <div class="exam-split-grid">
          
          <!-- LEFT COLUMN: QUESTION CARDS WITH RICH MARKDOWN -->
          <div id="exam-questions-container" style="min-width:0;">
            ${renderExamQuestionCards(parsedQuestionList)}
          </div>

          <!-- RIGHT COLUMN: STICKY NAVIGATION PALETTE -->
          <aside class="exam-sidebar-palette" style="position:sticky; top:80px; background:#ffffff; border:1px solid #e2e8f0; border-radius:14px; padding:20px; box-shadow:0 4px 16px rgba(0,0,0,0.04); display:flex; flex-direction:column; gap:18px; max-height:calc(100vh - 110px); overflow-y:auto;">
            
            <!-- Progress Section -->
            <div>
              <div style="display:flex; justify-content:space-between; font-size:13px; font-weight:600; color:#475569; margin-bottom:6px;">
                <span>Tiến độ làm bài:</span>
                <span id="exam-progress-text" style="color:#0066cc; font-weight:700;">${answeredCount}/${totalQuestions} câu (${progressPercent}%)</span>
              </div>
              <div style="height:8px; background:#f1f5f9; border-radius:6px; overflow:hidden;">
                <div id="exam-progress-bar" style="height:100%; width:${progressPercent}%; background:linear-gradient(90deg, #0284c7, #10b981); border-radius:6px; transition:width 0.25s ease;"></div>
              </div>
            </div>

            <!-- Legend -->
            <div style="display:flex; flex-wrap:wrap; gap:10px; font-size:11px; color:#64748b; padding-bottom:10px; border-bottom:1px solid #f1f5f9;">
              <div style="display:flex; align-items:center; gap:5px;"><span style="width:10px; height:10px; border-radius:3px; background:#0066cc; display:inline-block;"></span> Đã làm</div>
              <div style="display:flex; align-items:center; gap:5px;"><span style="width:10px; height:10px; border-radius:3px; background:#e0f2fe; border:1px solid #0284c7; display:inline-block;"></span> Làm 1 phần</div>
              <div style="display:flex; align-items:center; gap:5px;"><span style="width:10px; height:10px; border-radius:3px; background:#ffffff; border:1px solid #cbd5e1; display:inline-block;"></span> Chưa làm</div>
              <div style="display:flex; align-items:center; gap:5px;"><span style="width:10px; height:10px; border-radius:3px; background:#f59e0b; display:inline-block;"></span> Đã cắm cờ</div>
            </div>

            <!-- Question Grid Palette -->
            <div>
              <div style="font-weight:700; font-size:13px; color:#1e293b; margin-bottom:12px; display:flex; align-items:center; justify-content:space-between;">
                <span>BẢNG ĐIỀU HƯỚNG</span>
                <span style="font-size:11px; color:#64748b; font-weight:normal;">Bấm số để cuộn tới câu</span>
              </div>

              <div class="exam-nav-grid" id="exam-nav-palette" style="display:grid; grid-template-columns:repeat(5, 1fr); gap:6px;">
                ${parsedQuestionList.map(q => {
                  const qNum = q.questionNumber
                  const isFlagged = flaggedQuestions.has(qNum)
                  let isAnswered = false
                  let isPartial = false
                  if (q.questionType === 'MULTIPLE_CHOICE') {
                    isAnswered = !!studentAnswers.mc[qNum]
                  } else if (q.questionType === 'TRUE_FALSE') {
                    const tf = studentAnswers.tf[qNum] || {}
                    const ansCount = ['a', 'b', 'c', 'd'].filter(k => tf[k] !== undefined).length
                    isAnswered = ansCount === 4
                    isPartial = ansCount > 0 && ansCount < 4
                  } else if (q.questionType === 'SHORT_ANSWER') {
                    isAnswered = studentAnswers.sa[qNum] !== undefined && String(studentAnswers.sa[qNum]).trim() !== ''
                  } else if (q.questionType === 'ESSAY') {
                    isAnswered = studentAnswers.essay[qNum] !== undefined && String(studentAnswers.essay[qNum]).trim() !== ''
                  }

                  return `
                    <button type="button" class="exam-nav-btn ${isAnswered ? 'answered' : (isPartial ? 'partial' : '')} ${isFlagged ? 'flagged' : ''}" data-qnum="${qNum}">
                      ${qNum}
                    </button>
                  `
                }).join('')}
              </div>
            </div>

            <!-- Anti-Cheat Status Summary in Sidebar -->
            <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:12px; font-size:12px; color:#475569; display:flex; flex-direction:column; gap:6px;">
              <div style="display:flex; align-items:center; gap:6px; font-weight:700; color:#0f172a;">
                <i class="fa-solid fa-shield-cat" style="color:#0284c7;"></i> Giám sát thi tự động
              </div>
              <div style="font-size:11px; color:#64748b;">Không chuyển thẻ hoặc mở ứng dụng khác khi đang làm bài.</div>
            </div>

            <!-- Submit Button in Sticky Sidebar -->
            <div style="padding-top:12px; border-top:1px solid #f1f5f9; display:flex; flex-direction:column; gap:8px;">
              <button type="button" id="btn-submit-exam-sidebar" class="btn-primary" style="width:100%; padding:12px; font-size:14px; font-weight:700; background:#059669; border-color:#059669; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:8px; border-radius:10px; box-shadow:0 2px 8px rgba(5,150,105,0.2);">
                <i class="fa-solid fa-check-double"></i> NỘP BÀI THI
              </button>
              
              <button type="button" id="btn-exit-exam-room" style="background:transparent; border:none; color:#94a3b8; font-size:12px; font-weight:600; cursor:pointer; padding:6px; display:flex; align-items:center; justify-content:center; gap:6px;">
                <i class="fa-solid fa-door-open"></i> Rời khỏi phòng thi
              </button>
            </div>
          </aside>
        </div>
      </main>
    </div>
  `
}

function renderExamQuestionCards(parsedQuestions) {
  let currentSection = ''

  return parsedQuestions.map(q => {
    const qNum = q.questionNumber
    let sectionHeader = ''

    let newSection = ''
    if (q.questionType === 'MULTIPLE_CHOICE') newSection = 'PHẦN I: TRẮC NGHIỆM NHIỀU LỰA CHỌN (A, B, C, D)'
    else if (q.questionType === 'TRUE_FALSE') newSection = 'PHẦN II: TRẮC NGHIỆM ĐÚNG / SAI (4 Ý a, b, c, d)'
    else if (q.questionType === 'SHORT_ANSWER') newSection = 'PHẦN III: TRẢ LỜI NGẮN (ĐIỀN KẾT QUẢ SỐ)'
    else if (q.questionType === 'ESSAY') newSection = 'PHẦN IV: TỰ LUẬN (NHẬP VĂN BẢN)'

    if (newSection !== currentSection) {
      currentSection = newSection
      sectionHeader = `
        <div style="background:linear-gradient(135deg, #f8fafc, #f1f5f9); border:1px solid #e2e8f0; border-radius:10px; padding:12px 18px; margin:${qNum === 1 ? '0' : '28px'} 0 16px 0; font-weight:700; font-size:14px; color:#0f172a; display:flex; align-items:center; gap:8px;">
          <i class="fa-solid fa-bookmark" style="color:#0284c7;"></i> ${currentSection}
        </div>
      `
    }

    const isFlagged = flaggedQuestions.has(qNum)

    const tfStatements = (q.options && q.options.length > 0) ? q.options : [
      { id: 'a', text: '' },
      { id: 'b', text: '' },
      { id: 'c', text: '' },
      { id: 'd', text: '' }
    ]

    return `
      ${sectionHeader}
      <article class="interactive-q-card ${isFlagged ? 'flagged' : ''}" id="exam-q-card-${qNum}" data-qnum="${qNum}">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; padding-bottom:10px; border-bottom:1px solid #f1f5f9;">
          <div style="display:flex; align-items:center; gap:8px;">
            <span style="font-weight:700; font-size:15px; color:#0f172a;">Câu ${qNum}:</span>
            <span style="background:#f1f5f9; color:#475569; font-size:12px; font-weight:600; padding:2px 8px; border-radius:6px;">
              (${q.points || (q.questionType === 'TRUE_FALSE' ? 1.0 : (q.questionType === 'SHORT_ANSWER' ? 0.5 : 1.0))} điểm)
            </span>
          </div>
          <button type="button" class="btn-flag-question ${isFlagged ? 'active' : ''}" data-qnum="${qNum}" style="background:transparent; border:none; color:${isFlagged ? '#f59e0b' : '#94a3b8'}; cursor:pointer; font-size:12.5px; font-weight:600; display:inline-flex; align-items:center; gap:5px;" title="Đánh dấu để xem lại">
            <i class="fa-solid fa-bookmark"></i> ${isFlagged ? 'Đã đánh dấu' : 'Đánh dấu'}
          </button>
        </div>

        <!-- Prompt with Math -->
        <div class="interactive-q-prompt">${formatExamContent(q.promptText || '')}</div>

        <!-- Attached Image (if any) -->
        ${q.imageUrl ? `
          <div style="margin:12px 0 16px 0; text-align:center;">
            <img src="${q.imageUrl}" alt="Hình câu ${qNum}" style="max-width:100%; max-height:360px; object-fit:contain; border-radius:8px; border:1px solid #e2e8f0;" />
          </div>
        ` : ''}

        <!-- Answering Options -->
        ${q.questionType === 'MULTIPLE_CHOICE' ? `
          <div class="exam-options-grid grid-2col">
            ${(q.options || []).map(opt => {
              const isSelected = studentAnswers.mc[qNum] === opt.id
              return `
                <div class="exam-option-card ${isSelected ? 'selected' : ''}" data-qnum="${qNum}" data-optid="${opt.id}">
                  <div class="exam-opt-badge">${opt.id}</div>
                  <div style="flex:1 1 auto; line-height:1.5;">${formatExamContent(opt.text || '')}</div>
                </div>
              `
            }).join('')}
          </div>
        ` : (q.questionType === 'TRUE_FALSE' ? `
          <div style="display:flex; flex-direction:column; gap:10px; margin-top:12px;">
            ${tfStatements.map(sub => {
              const subKey = String(sub.id || '').toLowerCase()
              const val = studentAnswers.tf[qNum]?.[subKey] !== undefined 
                ? studentAnswers.tf[qNum][subKey] 
                : studentAnswers.tf[qNum]?.[sub.id]
              const displayText = sub.text ? formatExamContent(sub.text) : `<span style="color:#64748b; font-style:italic;">Ý ${subKey.toUpperCase()}</span>`
              const isTrue = val === true || val === 'true'
              const isFalse = val === false || val === 'false'
              const isSelected = isTrue || isFalse

              return `
                <div class="tf-statement-row" style="border:1.5px solid ${isSelected ? (isTrue ? '#86efac' : '#fca5a5') : '#e2e8f0'}; background:${isSelected ? (isTrue ? '#f0fdf4' : '#fef2f2') : '#ffffff'};">
                  <div style="font-size:14px; color:#1e293b; line-height:1.5; flex:1;">
                    <strong style="color:#0284c7; margin-right:6px;">${subKey})</strong> ${displayText}
                  </div>
                  <div style="display:flex; gap:6px; flex-shrink:0;">
                    <button type="button" class="tf-toggle-btn ${isTrue ? 'active' : ''}" data-qnum="${qNum}" data-sub="${subKey}" data-val="true" style="border-color:${isTrue ? '#16a34a' : '#cbd5e1'}; background:${isTrue ? '#16a34a' : '#ffffff'}; color:${isTrue ? '#ffffff' : '#475569'};">
                      <i class="fa-solid fa-check"></i> Đúng
                    </button>
                    <button type="button" class="tf-toggle-btn ${isFalse ? 'active' : ''}" data-qnum="${qNum}" data-sub="${subKey}" data-val="false" style="border-color:${isFalse ? '#dc2626' : '#cbd5e1'}; background:${isFalse ? '#dc2626' : '#ffffff'}; color:${isFalse ? '#ffffff' : '#475569'};">
                      <i class="fa-solid fa-xmark"></i> Sai
                    </button>
                  </div>
                </div>
              `
            }).join('')}
          </div>
        ` : (q.questionType === 'ESSAY' ? `
          <div style="background:#faf5ff; border:1px solid #e9d5ff; border-radius:10px; padding:14px 16px;">
            <label style="display:block; font-size:12.5px; font-weight:600; color:#6b21a8; margin-bottom:8px;">Nhập câu trả lời tự luận:</label>
            <textarea class="student-interactive-essay-input" data-qnum="${qNum}" rows="7" placeholder="Nhập câu trả lời của em..." style="width:100%; resize:vertical; line-height:1.5;">${escapeHtml(studentAnswers.essay[qNum] || '')}</textarea>
          </div>
        ` : `
          <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:14px 16px;">
            <label style="display:block; font-size:12.5px; font-weight:600; color:#475569; margin-bottom:8px;">
              <i class="fa-solid fa-pen"></i> Nhập kết quả của bạn:
            </label>
            <input type="text" class="student-interactive-sa-input" data-qnum="${qNum}" value="${studentAnswers.sa[qNum] || ''}" placeholder="Điền đáp án số (ví dụ: 2.67 hoặc -5)...">
          </div>
        `))}
      </article>
    `
  }).join('')
}

function renderMochiExamQuestionCards(parsedQuestions) {
  let currentSection = ''

  return parsedQuestions.map(q => {
    const qNum = q.questionNumber
    let sectionHeader = ''

    let newSection = ''
    if (q.questionType === 'MULTIPLE_CHOICE') newSection = 'PHẦN I: TRẮC NGHIỆM NHIỀU LỰA CHỌN (A, B, C, D)'
    else if (q.questionType === 'TRUE_FALSE') newSection = 'PHẦN II: TRẮC NGHIỆM ĐÚNG / SAI (4 Ý a, b, c, d)'
    else if (q.questionType === 'SHORT_ANSWER') newSection = 'PHẦN III: TRẢ LỜI NGẮN (ĐIỀN KẾT QUẢ SỐ)'
    else if (q.questionType === 'ESSAY') newSection = 'PHẦN IV: TỰ LUẬN (NHẬP VĂN BẢN)'

    if (newSection !== currentSection) {
      currentSection = newSection
      sectionHeader = `
        <div class="m-exam-section-header" style="background:var(--m-surface2); border:2px solid var(--m-line); border-radius:var(--m-radius-md); padding:12px 18px; margin:${qNum === 1 ? '0' : '28px'} 0 16px 0; font-weight:800; font-family:var(--m-font-heading); font-size:15px; color:var(--m-ink); display:flex; align-items:center; gap:10px;">
          <i class="fa-solid fa-bookmark" style="color:var(--m-accent);" aria-hidden="true"></i> ${currentSection}
        </div>
      `
    }

    const isFlagged = flaggedQuestions.has(qNum)

    const tfStatements = (q.options && q.options.length > 0) ? q.options : [
      { id: 'a', text: '' },
      { id: 'b', text: '' },
      { id: 'c', text: '' },
      { id: 'd', text: '' }
    ]

    return `
      ${sectionHeader}
      <article class="interactive-q-card m-card ${isFlagged ? 'flagged' : ''}" id="exam-q-card-${qNum}" data-qnum="${qNum}">
        <div class="m-q-header" style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; padding-bottom:12px; border-bottom:2px solid var(--m-line);">
          <div style="display:flex; align-items:center; gap:10px;">
            <span style="font-family:var(--m-font-heading); font-weight:800; font-size:18px; color:var(--m-ink);">Câu ${qNum}</span>
            <span class="m-chip" style="font-size:12px; font-weight:700;">
              (${q.points || (q.questionType === 'TRUE_FALSE' ? 1.0 : (q.questionType === 'SHORT_ANSWER' ? 0.5 : 1.0))} điểm)
            </span>
          </div>
          <button type="button" class="btn-flag-question ${isFlagged ? 'active' : ''}" data-qnum="${qNum}" title="Đánh dấu để xem lại">
            <i class="fa-solid fa-bookmark" aria-hidden="true"></i> <span>${isFlagged ? 'Đã đánh dấu' : 'Đánh dấu'}</span>
          </button>
        </div>

        <!-- Prompt with Math -->
        <div class="interactive-q-prompt">${formatExamContent(q.promptText || '')}</div>

        <!-- Attached Image (if any) -->
        ${q.imageUrl ? `
          <div style="margin:12px 0 16px 0; text-align:center;">
            <img src="${q.imageUrl}" alt="Hình câu ${qNum}" style="max-width:100%; max-height:360px; object-fit:contain; border-radius:14px; border:2px solid var(--m-line);" />
          </div>
        ` : ''}

        <!-- Answering Options -->
        ${q.questionType === 'MULTIPLE_CHOICE' ? `
          <div class="exam-options-grid grid-2col">
            ${(q.options || []).map(opt => {
              const isSelected = studentAnswers.mc[qNum] === opt.id
              return `
                <div class="exam-option-card m-option ${isSelected ? 'selected' : ''}" data-qnum="${qNum}" data-optid="${opt.id}" role="button" tabindex="0" aria-pressed="${isSelected}">
                  <div class="exam-opt-badge m-option-key">${opt.id}</div>
                  <div style="flex:1 1 auto; line-height:1.5;">${formatExamContent(opt.text || '')}</div>
                </div>
              `
            }).join('')}
          </div>
        ` : (q.questionType === 'TRUE_FALSE' ? `
          <div class="tf-statements-container" style="display:flex; flex-direction:column; gap:10px; margin-top:12px;">
            ${tfStatements.map(sub => {
              const subKey = String(sub.id || '').toLowerCase()
              const val = studentAnswers.tf[qNum]?.[subKey] !== undefined 
                ? studentAnswers.tf[qNum][subKey] 
                : studentAnswers.tf[qNum]?.[sub.id]
              const displayText = sub.text ? formatExamContent(sub.text) : `<span style="color:var(--m-muted); font-style:italic;">Ý ${subKey.toUpperCase()}</span>`
              const isTrue = val === true || val === 'true'
              const isFalse = val === false || val === 'false'

              return `
                <div class="tf-statement-row" style="display:flex; justify-content:space-between; align-items:center; padding:12px 16px; border:2px solid var(--m-line); border-radius:var(--m-radius-md); background:var(--m-surface2); gap:12px;">
                  <div style="font-size:14.5px; color:var(--m-ink); line-height:1.5; flex:1;">
                    <strong style="color:var(--m-accent); margin-right:6px;">${subKey})</strong> ${displayText}
                  </div>
                  <div style="display:flex; gap:8px; flex-shrink:0;">
                    <button type="button" class="tf-toggle-btn ${isTrue ? 'active' : ''}" data-qnum="${qNum}" data-sub="${subKey}" data-val="true">
                      <i class="fa-solid fa-check" aria-hidden="true"></i> Đúng
                    </button>
                    <button type="button" class="tf-toggle-btn ${isFalse ? 'active' : ''}" data-qnum="${qNum}" data-sub="${subKey}" data-val="false">
                      <i class="fa-solid fa-xmark" aria-hidden="true"></i> Sai
                    </button>
                  </div>
                </div>
              `
            }).join('')}
          </div>
        ` : (q.questionType === 'ESSAY' ? `
          <div style="background:var(--m-surface2); border:2px solid var(--m-line); border-radius:var(--m-radius-md); padding:16px;">
            <label style="display:block; font-size:13px; font-weight:800; color:var(--m-ink); margin-bottom:8px;">Nhập câu trả lời tự luận:</label>
            <textarea class="student-interactive-essay-input" data-qnum="${qNum}" rows="7" placeholder="Nhập câu trả lời của em..." style="width:100%; resize:vertical; line-height:1.5;">${escapeHtml(studentAnswers.essay[qNum] || '')}</textarea>
          </div>
        ` : `
          <div style="background:var(--m-surface2); border:2px solid var(--m-line); border-radius:var(--m-radius-md); padding:16px;">
            <label style="display:block; font-size:13px; font-weight:800; color:var(--m-ink); margin-bottom:8px;">
              <i class="fa-solid fa-pen" aria-hidden="true"></i> Nhập kết quả của bạn:
            </label>
            <input type="text" class="student-interactive-sa-input" data-qnum="${qNum}" value="${escapeHtml(studentAnswers.sa[qNum] || '')}" placeholder="Điền đáp án số (ví dụ: 2.67 hoặc -5)...">
          </div>
        `))}
      </article>
    `
  }).join('')
}

function renderMochiExamRoomView() {
  const hwData = state.currentHomework
  const hw = hwData?.homework || hwData
  const questions = hwData?.questions || []

  if (!hw || !hw.id) {
    return `
      <div class="${examShell()} m-exam-room">
        <div class="m-card m-empty-state" style="padding:60px 20px; text-align:center; max-width:540px; margin:80px auto;">
          ${renderMascot({ mood: 'happy', size: 100 })}
          <p style="font-size:16px; font-weight:800; font-family:var(--m-font-heading); margin-top:14px; color:var(--m-ink);">Đang chuẩn bị đề thi...</p>
        </div>
      </div>
    `
  }

  const maxAttempts = hw.maxAttempts || hw.max_attempts || 1
  const isExceeded = isExamAttemptExceeded(hwData)
  const displayLimit = (effectiveMaxAttemptsOf(hwData) || 0) > 0 ? effectiveMaxAttemptsOf(hwData) : maxAttempts

  if (isExceeded) {
    return `
      <div class="${examShell()} m-exam-room">
        <div class="m-card m-empty-state" style="max-width:540px; margin: 80px auto; padding: 40px; text-align:center;">
          ${renderMascot({ mood: 'wink', size: 120 })}
          <h2 style="font-weight:800; color:var(--m-ink); margin:16px 0 12px; font-family:var(--m-font-heading);">Đạt Giới Hạn Lượt Thi</h2>
          <p style="font-size:14.5px; color:var(--m-muted); line-height:1.6; margin-bottom:24px;">
            Bài thi chính thức <strong>${escapeHtml(hw.title)}</strong> chỉ cho phép thực hiện tối đa <strong>${displayLimit}</strong> lần.<br>
            Bạn đã nộp bài thi này và không thể làm lại trừ khi được giáo viên cấp quyền.
          </p>
          <button class="m-btn m-btn--primary" onclick="window.location.hash='#my-classes'" style="min-height:44px; padding:0 24px; font-size:14px; cursor:pointer;">
            <i class="fa-solid fa-arrow-left" aria-hidden="true"></i> Quay lại danh sách lớp học
          </button>
        </div>
      </div>
    `
  }

  const savedDraft = loadDraftFromStorage(hw.id)
  isDraftRestored = !!(savedDraft && savedDraft.answers && (
    Object.keys(savedDraft.answers.mc || {}).length > 0 ||
    Object.keys(savedDraft.answers.tf || {}).length > 0 ||
    Object.keys(savedDraft.answers.sa || {}).length > 0
    || Object.keys(savedDraft.answers.essay || {}).length > 0
  ))

  studentAnswers = {
    mc: savedDraft?.answers?.mc || {},
    tf: savedDraft?.answers?.tf || {},
    sa: savedDraft?.answers?.sa || {},
    essay: savedDraft?.answers?.essay || {}
  }

  const parsedQuestionList = questions.map(q => {
    const pObj = parsePromptPayload(q.prompt, q.content)
    const qNum = q.question_number || q.questionNumber
    const rawType = (q.question_type || q.questionType || '').toUpperCase()
    const isTf = rawType === 'TRUE_FALSE' || rawType === 'TF' || (pObj.statements && pObj.statements.length > 0)
    const isSa = rawType === 'SHORT_ANSWER' || rawType === 'SA'
    const isEssay = rawType === 'ESSAY' || rawType === 'TL'
    const questionType = isTf ? 'TRUE_FALSE' : (isEssay ? 'ESSAY' : (isSa ? 'SHORT_ANSWER' : 'MULTIPLE_CHOICE'))

    let promptText = pObj.text || q.content || (typeof q.prompt === 'string' && !q.prompt.trim().startsWith('{') ? q.prompt : '') || `Câu hỏi số ${qNum}`
    let options = []

    if (isTf) {
      let rawStatements = []
      if (Array.isArray(q.statements) && q.statements.length > 0) rawStatements = q.statements
      else if (Array.isArray(pObj.statements) && pObj.statements.length > 0) rawStatements = pObj.statements
      else if (Array.isArray(q.options) && q.options.length > 0) rawStatements = q.options
      else if (Array.isArray(pObj.options) && pObj.options.length > 0) rawStatements = pObj.options
      else if (typeof q.statements === 'object' && q.statements !== null) {
        rawStatements = ['a', 'b', 'c', 'd'].map(k => ({ key: k, text: q.statements[k] || '' }))
      } else if (typeof pObj.statements === 'object' && pObj.statements !== null) {
        rawStatements = ['a', 'b', 'c', 'd'].map(k => ({ key: k, text: pObj.statements[k] || '' }))
      }

      const tfKeys = ['a', 'b', 'c', 'd']
      options = tfKeys.map((k, idx) => {
        const found = rawStatements.find(s => {
          if (!s) return false
          const sKey = String(s.key || s.id || '').trim().toLowerCase()
          return sKey === k
        }) || rawStatements[idx]

        let stmtText = ''
        if (found) {
          if (typeof found === 'string') stmtText = found
          else if (typeof found === 'object') stmtText = found.text || found.content || found.prompt || ''
        }
        stmtText = stmtText.replace(/^[a-d]\s*[\)\.:]\s*/i, '').trim()
        return { id: k, text: stmtText }
      })
    } else if (!isSa && !isEssay) {
      let rawOptions = pObj.options.length > 0 ? pObj.options : (q.options || [])
      if (Array.isArray(rawOptions) && rawOptions.length > 0) {
        options = rawOptions.map((opt, idx) => {
          if (typeof opt === 'string') return { id: ['A', 'B', 'C', 'D'][idx] || String(idx + 1), text: opt }
          return { id: (opt.id || opt.key || ['A', 'B', 'C', 'D'][idx] || '').toUpperCase(), text: opt.text || opt.content || '' }
        })
      } else if (typeof rawOptions === 'object' && rawOptions !== null) {
        options = ['A', 'B', 'C', 'D'].map(k => ({ id: k, text: rawOptions[k] || '' }))
      }
      if (!options || options.length === 0) {
        options = ['A', 'B', 'C', 'D'].map(k => ({ id: k, text: '' }))
      }
    }

    return {
      id: q.id,
      questionNumber: qNum,
      questionType,
      points: q.points || (questionType === 'TRUE_FALSE' ? 1.0 : (questionType === 'SHORT_ANSWER' ? 0.5 : 1.0)),
      promptText,
      imageUrl: pObj.imageUrl || '',
      options,
      explanation: pObj.explanation || q.explanation || ''
    }
  })

  const totalQuestions = parsedQuestionList.length
  let answeredCount = 0
  parsedQuestionList.forEach(q => {
    const qNum = q.questionNumber
    if (q.questionType === 'MULTIPLE_CHOICE' && studentAnswers.mc[qNum]) answeredCount++
    else if (q.questionType === 'TRUE_FALSE') {
      const tf = studentAnswers.tf[qNum] || {}
      if (['a', 'b', 'c', 'd'].every(k => tf[k] !== undefined)) answeredCount++
    } else if (q.questionType === 'SHORT_ANSWER' && studentAnswers.sa[qNum] && String(studentAnswers.sa[qNum]).trim() !== '') {
      answeredCount++
    } else if (q.questionType === 'ESSAY' && studentAnswers.essay[qNum] && String(studentAnswers.essay[qNum]).trim() !== '') {
      answeredCount++
    }
  })
  const progressPercent = totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0

  const hasAttachedPdf = !!(hw && (hw.pdfUrl || (hw.pdfPath && hw.pdfPath !== 'INTERACTIVE' && hw.pdfPath !== 'Homework_Attachment.pdf' && hw.pdfPath.endsWith('.pdf'))))
  const studentFullName = state.user?.fullName || state.user?.username || 'Thí sinh'

  return `
    <div class="${examShell()} m-exam-room">
      ${renderExamFocusShield({ mochi: true })}
      <!-- TOP EXAM TOOLBAR -->
      <header class="exam-top-toolbar m-exam-top">
        <div class="exam-toolbar-identity" style="display:flex; align-items:center; gap:14px; min-width:0; flex:1 1 auto;">
          <button type="button" class="exam-toolbar-back m-exam-back-btn" aria-label="Rời phòng thi" title="Rời phòng thi">
            <i class="fa-solid fa-arrow-left" aria-hidden="true"></i><span>Quay lại</span>
          </button>
          <div class="brand-logo" style="margin:0; padding:0; cursor:default; font-size:18px;">
            <i class="fa-solid fa-graduation-cap"></i>
            <span>EduPortal</span>
          </div>
          <div class="m-toolbar-sep" style="height:24px; width:1px; background:#cbd5e1;"></div>
          <div class="exam-toolbar-heading" style="min-width:0; overflow:hidden;">
            <div class="exam-toolbar-badges" style="display:flex; align-items:center; gap:8px; margin-bottom:2px; flex-wrap:wrap;">
              <span class="m-chip m-chip--accent2" style="font-weight:800; font-size:11px; padding:2px 8px; border-radius:6px; display:inline-flex; align-items:center; gap:4px;" title="PHÒNG THI CHÍNH THỨC" aria-label="Phòng thi chính thức">
                <i class="fa-solid fa-shield-halved" aria-hidden="true"></i> <span class="m-chip-full">PHÒNG THI CHÍNH THỨC</span><span class="m-chip-short">THI</span>
              </span>
              <span id="exam-autosave-status" class="m-chip m-chip--ok" style="font-size:11.5px; padding:2px 10px; border-radius:12px; font-weight:600; display:inline-flex; align-items:center; gap:4px;" title="Tự động lưu nháp" aria-label="Tự động lưu nháp">
                <i class="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i> <span class="m-chip-full">Tự động lưu nháp</span><span class="m-chip-short">Tự lưu</span>
              </span>
            </div>
            <h1 style="font-family:var(--font-heading); font-size:16px; font-weight:700; margin:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
              ${escapeHtml(hw.title)}
            </h1>
          </div>
        </div>

        <div class="exam-toolbar-actions" style="display:flex; align-items:center; gap:12px; flex-shrink:0;">
          ${renderStudentThemeToggle('exam-student-theme-toggle')}
          <div class="m-user-chip" style="display:flex; align-items:center; gap:8px; font-size:13px; color:#475569; background:#f8fafc; padding:6px 12px; border-radius:8px; border:1px solid #e2e8f0;">
            <i class="fa-solid fa-user-graduate" style="color:#0284c7;" aria-hidden="true"></i>
            <strong style="color:#0f172a;">${escapeHtml(studentFullName)}</strong>
          </div>

          ${hasAttachedPdf ? `
            <button type="button" id="btn-toggle-exam-pdf" class="btn-secondary" style="padding:7px 14px; font-size:12.5px; font-weight:600; background:#f0fdf4; color:#16a34a; border:1px solid #bbf7d0; border-radius:8px; display:inline-flex; align-items:center; gap:6px; cursor:pointer;" title="Mở đối chiếu đề bài PDF đính kèm">
              <i class="fa-solid fa-file-pdf" aria-hidden="true"></i> Xem Đề PDF
            </button>
          ` : ''}

          <!-- Countdown Timer Box -->
          <div class="timer-box" style="padding:7px 18px; font-size:16px; font-weight:800; border-radius:8px; background:#eff6ff; color:#0066cc; border:1.5px solid #bfdbfe; display:inline-flex; align-items:center; gap:7px; letter-spacing:0.5px;">
            <i class="fa-regular fa-clock" style="color:#0284c7;" aria-hidden="true"></i> 
            <span id="exam-timer-display">${String(hw.durationMinutes || 45).padStart(2, '0')}:00</span>
          </div>

          <button type="button" id="btn-top-submit-exam" class="btn-primary" style="padding:8px 20px; font-size:13px; font-weight:700; background:#059669; border-color:#059669; cursor:pointer; display:inline-flex; align-items:center; gap:6px;">
            <i class="fa-solid fa-paper-plane" aria-hidden="true"></i> Nộp bài
          </button>
        </div>
      </header>

      <!-- MAIN BODY CONTAINER -->
      <main class="exam-room-body">
        <div class="exam-split-grid">
          
          <!-- LEFT COLUMN: QUESTION CARDS WITH RICH MARKDOWN -->
          <div id="exam-questions-container" style="min-width:0;">
            ${renderMochiExamQuestionCards(parsedQuestionList)}
          </div>

          <!-- RIGHT COLUMN: STICKY NAVIGATION PALETTE -->
          <aside class="exam-sidebar-palette m-exam-side" style="position:sticky; top:80px; background:#ffffff; border:1px solid #e2e8f0; border-radius:14px; padding:20px; box-shadow:0 4px 16px rgba(0,0,0,0.04); display:flex; flex-direction:column; gap:18px; max-height:calc(100vh - 110px); overflow-y:auto;">
            
            <!-- Progress Section -->
            <div>
              <div style="display:flex; justify-content:space-between; font-size:13px; font-weight:600; color:#475569; margin-bottom:6px;">
                <span>Tiến độ làm bài:</span>
                <span id="exam-progress-text" style="color:#0066cc; font-weight:700;">${answeredCount}/${totalQuestions} câu (${progressPercent}%)</span>
              </div>
              <div style="height:8px; background:#f1f5f9; border-radius:6px; overflow:hidden;">
                <div id="exam-progress-bar" style="height:100%; width:${progressPercent}%; background:linear-gradient(90deg, #0284c7, #10b981); border-radius:6px; transition:width 0.25s ease;"></div>
              </div>
            </div>

            <!-- Legend -->
            <div class="m-palette-legend" style="display:flex; flex-wrap:wrap; gap:10px; font-size:11px; color:#64748b; padding-bottom:10px; border-bottom:1px solid #f1f5f9;">
              <div style="display:flex; align-items:center; gap:5px;"><span style="width:10px; height:10px; border-radius:3px; background:#0066cc; display:inline-block;"></span> Đã làm</div>
              <div style="display:flex; align-items:center; gap:5px;"><span style="width:10px; height:10px; border-radius:3px; background:#e0f2fe; border:1px solid #0284c7; display:inline-block;"></span> Làm 1 phần</div>
              <div style="display:flex; align-items:center; gap:5px;"><span style="width:10px; height:10px; border-radius:3px; background:#ffffff; border:1px solid #cbd5e1; display:inline-block;"></span> Chưa làm</div>
              <div style="display:flex; align-items:center; gap:5px;"><span style="width:10px; height:10px; border-radius:3px; background:#f59e0b; display:inline-block;"></span> Đã cắm cờ</div>
            </div>

            <!-- Question Grid Palette -->
            <div>
              <div style="font-weight:700; font-size:13px; color:#1e293b; margin-bottom:12px; display:flex; align-items:center; justify-content:space-between;">
                <span>BẢNG ĐIỀU HƯỚNG</span>
                <span style="font-size:11px; color:#64748b; font-weight:normal;">Bấm số để cuộn tới câu</span>
              </div>

              <div class="exam-nav-grid" id="exam-nav-palette" style="display:grid; grid-template-columns:repeat(5, 1fr); gap:6px;">
                ${parsedQuestionList.map(q => {
                  const qNum = q.questionNumber
                  const isFlagged = flaggedQuestions.has(qNum)
                  let isAnswered = false
                  let isPartial = false
                  if (q.questionType === 'MULTIPLE_CHOICE') {
                    isAnswered = !!studentAnswers.mc[qNum]
                  } else if (q.questionType === 'TRUE_FALSE') {
                    const tf = studentAnswers.tf[qNum] || {}
                    const ansCount = ['a', 'b', 'c', 'd'].filter(k => tf[k] !== undefined).length
                    isAnswered = ansCount === 4
                    isPartial = ansCount > 0 && ansCount < 4
                  } else if (q.questionType === 'SHORT_ANSWER') {
                    isAnswered = studentAnswers.sa[qNum] !== undefined && String(studentAnswers.sa[qNum]).trim() !== ''
                  } else if (q.questionType === 'ESSAY') {
                    isAnswered = studentAnswers.essay[qNum] !== undefined && String(studentAnswers.essay[qNum]).trim() !== ''
                  }

                  return `
                    <button type="button" class="exam-nav-btn ${isAnswered ? 'answered' : (isPartial ? 'partial' : '')} ${isFlagged ? 'flagged' : ''}" data-qnum="${qNum}">
                      ${qNum}
                    </button>
                  `
                }).join('')}
              </div>
            </div>

            <!-- Anti-Cheat Status Summary in Sidebar -->
            <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:12px; font-size:12px; color:#475569; display:flex; flex-direction:column; gap:6px;">
              <div style="display:flex; align-items:center; gap:6px; font-weight:700; color:#0f172a;">
                <i class="fa-solid fa-shield-cat" style="color:#0284c7;" aria-hidden="true"></i> Giám sát thi tự động
              </div>
              <div style="font-size:11px; color:#64748b;">Không chuyển thẻ hoặc mở ứng dụng khác khi đang làm bài.</div>
            </div>

            <!-- Mascot Encouragement Box -->
            <div class="m-mascot-box" style="display:flex; align-items:center; gap:12px; padding:12px 14px; background:var(--m-surface2); border:1px solid var(--m-line); border-radius:var(--m-radius-md);">
              ${renderMascot({ mood: 'cheer', size: 60 })}
              <div style="font-size:13px; font-weight:700; line-height:1.4; color:var(--m-ink);">
                Bình tĩnh nhé, hãy rà soát kỹ bài trước khi nộp!
              </div>
            </div>

            <!-- Submit Button in Sticky Sidebar -->
            <div style="padding-top:12px; border-top:1px solid #f1f5f9; display:flex; flex-direction:column; gap:8px;">
              <button type="button" id="btn-submit-exam-sidebar" class="btn-primary" style="width:100%; padding:12px; font-size:14px; font-weight:700; background:#059669; border-color:#059669; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:8px; border-radius:10px; box-shadow:0 2px 8px rgba(5,150,105,0.2);">
                <i class="fa-solid fa-check-double" aria-hidden="true"></i> NỘP BÀI THI
              </button>
              
              <button type="button" id="btn-exit-exam-room" style="background:transparent; border:none; color:#94a3b8; font-size:12px; font-weight:600; cursor:pointer; padding:6px; display:flex; align-items:center; justify-content:center; gap:6px;">
                <i class="fa-solid fa-door-open" aria-hidden="true"></i> Rời khỏi phòng thi
              </button>
            </div>
          </aside>
        </div>
      </main>
    </div>
  `
}

export function renderExamRoomView() {
  if (!isMochiMode()) return renderClassicExamRoomView()
  return renderMochiExamRoomView()
}

// =========================================================
// BIND EVENTS & PROCTORING ENGINE
// =========================================================
export function bindExamRoomEvents() {
  const hwData = state.currentHomework
  const hw = hwData?.homework || hwData
  const questions = hwData?.questions || []

  if (!hw || !hw.id) return

  if (isExamAttemptExceeded(hwData)) {
    showAttemptLimitModal(hw, hwData)
    return
  }

  // =========================================================
  // TIMER & PROCTORING STATE ENGINE
  // =========================================================
  let timeLeftSeconds = (hw.durationMinutes || 45) * 60
  let deadlineMs = null
  let clockBaseMs = null
  let clockBaseTick = null
  let confirmedServerDraft = []
  let autosaveFailed = false
  let submittedOrUncertain = false
  let examAutosave = null
  const getExamAutosave = () => {
    if (!examAutosave) {
      examAutosave = createExamAutosaveEngine({
        delayMs: 800,
        isEnabled: () => examStarted && !!examSessionToken,
        isLocked: () => engineClosed || examLocked || isSubmitting || remainingSeconds() <= 0,
        snapshot: () => cloneJSON(buildSubmissionAnswers()),
        save: (snap) => api.autosaveExamSession(hw.id, examSessionToken, snap),
        onSaved: (snap, latest) => {
          if (!engineClosed && !examLocked && !isSubmitting && remainingSeconds() > 0) {
            confirmedServerDraft = snap
            if (latest) updateAutosaveIndicator(true)
            if (autosaveFailed) { autosaveFailed = false; recordSignal('AUTOSAVE_RECOVERED') }
          }
        },
        onError: (e) => {
          if (e?.message && (e.message.includes('INVALID_TOKEN') || e.message.includes('ghi đè') || e.message.includes('403'))) {
            handleSessionOverridden()
          } else {
            console.warn('Autosave blip:', e)
            autosaveFailed = true
            showAutosaveError()
          }
        },
      })
    }
    return examAutosave
  }
  const scheduleExamAutosave = () => { saveDraftToStorage(hw.id, studentAnswers, timeLeftSeconds); if (examStarted) getExamAutosave().schedule() }
  const remainingSeconds = () => deadlineMs === null ? timeLeftSeconds :
    Math.max(0, Math.ceil((deadlineMs - (clockBaseMs + performance.now() - clockBaseTick)) / 1000))
  const configureDeadline = (res) => {
    const parsed = Date.parse(res?.deadlineAt)
    if (!Number.isFinite(parsed)) throw new Error('Máy chủ chưa cung cấp thời hạn thi hợp lệ')
    deadlineMs = parsed
    // Prefer serverNow and monotonic elapsed time; without it the device clock at init is approximate.
    const serverNow = Date.parse(res?.serverNow)
    clockBaseMs = Number.isFinite(serverNow) ? serverNow : Date.now()
    clockBaseTick = performance.now()
    timeLeftSeconds = remainingSeconds()
    updateTimerDisplay()
  }
  const getSessionTokenKey = (hwId) => `exam_session_token_${hwId}_${state.user?.id || 'guest'}`
  const getActiveKey = (hwId) => `exam_active_${hwId}_${state.user?.id || 'guest'}`
  const submitAttemptKey = `exam_submit_attempt_${hw.id}_${state.user?.id || 'guest'}`
  const pendingLogKey = `exam_pending_log_${hw.id}_${state.user?.id || 'guest'}`
  const signalKey = `exam_pending_signals_${hw.id}_${state.user?.id || 'guest'}`
  localStorage.removeItem(pendingLogKey)
  const clearSessionStorageData = (hwId) => {
    localStorage.removeItem(getSessionTokenKey(hwId))
    localStorage.removeItem(getActiveKey(hwId))
    sessionStorage.removeItem(getSessionTokenKey(hwId))
    sessionStorage.removeItem(getActiveKey(hwId))
    sessionStorage.removeItem(`exam_session_token_${hwId}`)
    sessionStorage.removeItem(`exam_active_${hwId}`)
    sessionStorage.removeItem('mock_violations_count')
  }

  let timerInterval = null
  let heartbeatInterval = null
  let autosaveInterval = null
  let examSessionToken = localStorage.getItem(getSessionTokenKey(hw.id)) || 
                         sessionStorage.getItem(getSessionTokenKey(hw.id)) || 
                         sessionStorage.getItem(`exam_session_token_${hw.id}`) || null
  let examStarted = false
  let examSessionId = null
  let examLocked = false
  let isSubmitting = false
  let signalQueue = []
  let signalFlush = null
  let wasOffline = typeof navigator !== 'undefined' && navigator.onLine === false
  let engineClosed = false

  const shield = createFocusShield({
    win: window,
    doc: document,
    isActive: () => examStarted && !examLocked && !isSubmitting && !submittedOrUncertain && remainingSeconds() > 0,
    onChange: (shielded) => {
      applyShieldState({
        shielded,
        shieldEl: document.getElementById('exam-focus-shield'),
        contentEls: [
          document.querySelector('.exam-room-body'),
          document.querySelector('.exam-top-toolbar'),
        ].filter(Boolean),
        rootEl: document.querySelector('.exam-room-layout'),
      })
    },
  })
  shield.attach()

  const persistSignals = () => localStorage.setItem(signalKey, JSON.stringify(signalQueue))
  const loadSignals = () => {
    try {
      const stored = JSON.parse(localStorage.getItem(signalKey))
      signalQueue = Array.isArray(stored) ? stored.filter(e => e.sessionId === examSessionId &&
        ['EXAM_STARTED', 'EXAM_RESUMED', 'CONNECTION_RESTORED', 'AUTOSAVE_RECOVERED'].includes(e.action) &&
        /^[A-Za-z0-9_-]{1,128}$/.test(e.eventId)) : []
    } catch (_) { signalQueue = [] }
    persistSignals()
  }
  const flushSignals = () => {
    if (signalFlush || !examStarted || examLocked || isSubmitting || engineClosed || !examSessionId || !examSessionToken ||
      (typeof navigator !== 'undefined' && navigator.onLine === false)) return signalFlush
    signalFlush = (async () => {
      while (signalQueue.length && !examLocked && !isSubmitting && !engineClosed) {
        const event = signalQueue[0]
        try {
          const result = await api.submitExamLog({ homeworkId: hw.id, action: event.action,
            eventId: event.eventId, sessionId: event.sessionId, sessionToken: examSessionToken })
          if (result?.success !== true) throw new Error('Chưa xác nhận tín hiệu')
          signalQueue.shift()
          persistSignals()
        } catch (error) {
          // Unknown outcome: keep the exact event ID for the next connectivity/recovery attempt.
          console.warn('[ExamRoom] Signal status uncertain:', error)
          break
        }
      }
    })().finally(() => { signalFlush = null })
    return signalFlush
  }
  const recordSignal = action => {
    if (!examStarted || examLocked || isSubmitting || engineClosed || !examSessionId || remainingSeconds() <= 0) return
    signalQueue.push({ action, eventId: crypto.randomUUID().replace(/-/g, ''), sessionId: examSessionId })
    persistSignals()
    flushSignals()
  }
  const handleOffline = () => { wasOffline = true }
  const handleOnline = () => {
    if (!wasOffline) return
    wasOffline = false
    if (!examStarted || examLocked || isSubmitting || engineClosed) return
    recordSignal('CONNECTION_RESTORED')
    flushSignals()
  }

  // Render KaTeX Math across questions container (same proven approach as homework-solver.js)
  const qContainer = document.getElementById('exam-questions-container')
  if (qContainer) {
    renderMath(qContainer)
    setTimeout(() => renderMath(qContainer), 150)
  }

  // Answer selection handlers (clicking selected option again deselects it)
  document.querySelectorAll('.exam-option-card').forEach(card => {
    card.addEventListener('click', () => {
      if (!examStarted || examLocked || isSubmitting || remainingSeconds() <= 0) {
        showToast('Vui lòng đọc và xác nhận quy chế phòng thi để bắt đầu làm bài!', 'warning')
        return
      }
      const qNum = parseInt(card.dataset.qnum, 10)
      const optId = card.dataset.optid
      const isAlreadySelected = studentAnswers.mc[qNum] === optId

      if (isAlreadySelected) {
        // Bỏ chọn đáp án khi click lại lần 2
        studentAnswers.mc[qNum] = null
        card.classList.remove('selected')
        updatePaletteButton(qNum, false)
      } else {
        studentAnswers.mc[qNum] = optId
        // Update card visual
        document.querySelectorAll(`.exam-option-card[data-qnum="${qNum}"]`).forEach(c => c.classList.remove('selected'))
        card.classList.add('selected')
        updatePaletteButton(qNum, true)
      }

      updateExamProgress(questions.length)
      scheduleExamAutosave()
    })
  })

  // True/False toggle buttons (clicking active button again deselects it)
  document.querySelectorAll('.tf-toggle-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      if (!examStarted || examLocked || isSubmitting || remainingSeconds() <= 0) {
        showToast('Vui lòng đọc và xác nhận quy chế phòng thi để bắt đầu làm bài!', 'warning')
        return
      }
      const qNum = parseInt(btn.dataset.qnum, 10)
      const sub = btn.dataset.sub
      const val = btn.dataset.val === 'true'

      if (!studentAnswers.tf[qNum]) studentAnswers.tf[qNum] = {}
      const currentVal = studentAnswers.tf[qNum][sub]
      const row = btn.closest('.tf-statement-row')

      if (currentVal === val) {
        // Bỏ chọn đáp án Đúng/Sai khi click lại
        delete studentAnswers.tf[qNum][sub]
        btn.classList.remove('active')
        btn.style.background = '#ffffff'
        btn.style.color = '#475569'
        btn.style.borderColor = '#cbd5e1'
        btn.style.boxShadow = 'none'
        if (row) {
          row.style.background = '#ffffff'
          row.style.borderColor = '#e2e8f0'
        }
      } else {
        studentAnswers.tf[qNum][sub] = val
        if (row) {
          row.querySelectorAll('.tf-toggle-btn').forEach(b => {
            b.classList.remove('active')
            b.style.background = '#ffffff'
            b.style.color = '#475569'
            b.style.borderColor = '#cbd5e1'
            b.style.boxShadow = 'none'
          })
          btn.classList.add('active')
          btn.style.background = val ? '#16a34a' : '#dc2626'
          btn.style.color = '#ffffff'
          btn.style.borderColor = val ? '#16a34a' : '#dc2626'
          btn.style.boxShadow = val ? '0 2px 4px rgba(22,163,74,0.2)' : '0 2px 4px rgba(220,38,38,0.2)'
          row.style.background = val ? '#f0fdf4' : '#fef2f2'
          row.style.borderColor = val ? '#86efac' : '#fca5a5'
        }
      }

      // Check how many of 4 answered
      const tfCount = ['a', 'b', 'c', 'd'].filter(k => studentAnswers.tf[qNum][k] !== undefined).length
      updatePaletteButton(qNum, tfCount === 4, tfCount > 0 && tfCount < 4)
      updateExamProgress(questions.length)
      scheduleExamAutosave()
    })
  })

  // Short answer inputs
  document.querySelectorAll('.student-interactive-sa-input').forEach(input => {
    input.addEventListener('focus', (e) => {
      if (!examStarted || examLocked || isSubmitting || remainingSeconds() <= 0) {
        e.target.blur()
        showToast('Vui lòng đọc và xác nhận quy chế phòng thi để bắt đầu làm bài!', 'warning')
      }
    })
    input.addEventListener('input', (e) => {
      if (!examStarted || examLocked || isSubmitting || remainingSeconds() <= 0) {
        e.target.value = ''
        return
      }
      const qNum = parseInt(input.dataset.qnum, 10)
      const val = e.target.value.trim()
      studentAnswers.sa[qNum] = val

      const hasVal = val.length > 0
      updatePaletteButton(qNum, hasVal)
      updateExamProgress(questions.length)

      // Ghi local ngay + debounce server (~800ms) qua engine, không chặn gõ.
      scheduleExamAutosave()
    })
  })
  document.querySelectorAll('.student-interactive-essay-input').forEach(input => {
    input.addEventListener('focus', (e) => {
      if (!examStarted || examLocked || isSubmitting || remainingSeconds() <= 0) { e.target.blur(); return }
    })
    input.addEventListener('input', (e) => {
      if (!examStarted || examLocked || isSubmitting || remainingSeconds() <= 0) return
      const qNum = parseInt(input.dataset.qnum, 10)
      const val = e.target.value
      studentAnswers.essay[qNum] = val
      updatePaletteButton(qNum, !!val.trim())
      updateExamProgress(questions.length)
      scheduleExamAutosave()
    })
  })

  // Quick jump palette buttons
  document.querySelectorAll('.exam-nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const qNum = btn.dataset.qnum
      const targetCard = document.getElementById(`exam-q-card-${qNum}`)
      if (targetCard) {
        targetCard.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
    })
  })

  // Flag question button
  document.querySelectorAll('.btn-flag-question').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      const qNum = parseInt(btn.dataset.qnum, 10)
      const card = document.getElementById(`exam-q-card-${qNum}`)
      const palBtn = document.querySelector(`.exam-nav-btn[data-qnum="${qNum}"]`)

      if (flaggedQuestions.has(qNum)) {
        flaggedQuestions.delete(qNum)
        btn.innerHTML = '<i class="fa-solid fa-bookmark"></i> Đánh dấu'
        btn.style.color = '#94a3b8'
        card?.classList.remove('flagged')
        palBtn?.classList.remove('flagged')
      } else {
        flaggedQuestions.add(qNum)
        btn.innerHTML = '<i class="fa-solid fa-bookmark"></i> Đã đánh dấu'
        btn.style.color = '#f59e0b'
        card?.classList.add('flagged')
        palBtn?.classList.add('flagged')
      }
    })
  })

  // Helpers to update palette
  function updatePaletteButton(qNum, isAnswered, isPartial = false) {
    const btn = document.querySelector(`.exam-nav-btn[data-qnum="${qNum}"]`)
    if (!btn) return
    btn.classList.remove('answered', 'partial')
    if (isAnswered) btn.classList.add('answered')
    else if (isPartial) btn.classList.add('partial')
  }

  function updateExamProgress(total) {
    let answered = 0
    questions.forEach(q => {
      const qNum = q.question_number || q.questionNumber
      if (q.question_type === 'MULTIPLE_CHOICE' && studentAnswers.mc[qNum]) answered++
      else if (q.question_type === 'TRUE_FALSE') {
        const tf = studentAnswers.tf[qNum] || {}
        if (['a', 'b', 'c', 'd'].every(k => tf[k] !== undefined)) answered++
      } else if (q.question_type === 'SHORT_ANSWER' && studentAnswers.sa[qNum] && String(studentAnswers.sa[qNum]).trim() !== '') {
        answered++
      } else if (q.question_type === 'ESSAY' && studentAnswers.essay[qNum] && String(studentAnswers.essay[qNum]).trim() !== '') {
        answered++
      }
    })

    const pct = total > 0 ? Math.round((answered / total) * 100) : 0
    const txt = document.getElementById('exam-progress-text')
    const bar = document.getElementById('exam-progress-bar')
    if (txt) txt.textContent = `${answered}/${total} câu (${pct}%)`
    if (bar) bar.style.width = `${pct}%`
  }

  // Build submission payload
  const buildSubmissionAnswers = () => {
    return questions.map(q => {
      const qNum = q.question_number || q.questionNumber
      const rawType = (q.question_type || q.questionType || '').toUpperCase()
      const isTf = rawType === 'TRUE_FALSE' || rawType === 'TF' || (Array.isArray(q.statements) && q.statements.length > 0)
      const isSa = rawType === 'SHORT_ANSWER' || rawType === 'SA'
      const isEssay = rawType === 'ESSAY' || rawType === 'TL'

      if (isTf) {
        const tfObj = studentAnswers.tf[qNum] || {}
        const valObj = {}
        const getBool = (v) => {
          if (v === true || v === 'true' || v === 1 || v === '1') return true
          if (v === false || v === 'false' || v === 0 || v === '0') return false
          return undefined
        }
        ;['a', 'b', 'c', 'd'].forEach(k => {
          const b = getBool(tfObj[k])
          if (b !== undefined) valObj[k] = b
        })
        return { questionId: q.id, givenAnswer: { type: 'TRUE_FALSE', value: valObj } }
      } else if (isEssay) {
        return { questionId: q.id, givenAnswer: { type: 'ESSAY', value: String(studentAnswers.essay[qNum] || '') } }
      } else if (isSa) {
        return {
          questionId: q.id,
          givenAnswer: {
            type: 'SHORT_ANSWER',
            value: studentAnswers.sa[qNum] !== undefined && studentAnswers.sa[qNum] !== null ? String(studentAnswers.sa[qNum]) : ''
          }
        }
      } else {
        return {
          questionId: q.id,
          givenAnswer: {
            type: 'MULTIPLE_CHOICE',
            value: studentAnswers.mc[qNum] || null
          }
        }
      }
    })
  }

  const disableAllInputs = () => {
    const root = document.querySelector('.exam-room-layout') || document.body
    const elements = root.querySelectorAll('input, textarea, button:not(#retry-submit-btn), select')
    elements.forEach(el => {
      if (el.id !== 'modal-close-btn' && el.id !== 'modal-cancel-btn') {
        el.disabled = true
        el.style.pointerEvents = 'none'
      }
    })

    // Specifically disable interactive markdown option cards, toggle buttons, and nav palette
    const interactiveCards = root.querySelectorAll('.exam-option-card, .tf-toggle-btn, .tf-statement-row, .btn-flag-question, .exam-nav-btn')
    interactiveCards.forEach(card => {
      card.style.pointerEvents = 'none'
      card.style.cursor = 'not-allowed'
    })

    // Freeze question containers
    const questionContainers = root.querySelectorAll('#exam-questions-container, .exam-room-body, .exam-sidebar-palette')
    questionContainers.forEach(qc => {
      qc.style.pointerEvents = 'none'
      qc.style.opacity = '0.75'
    })
  }

  const enableExamInputs = () => {
    const root = document.querySelector('.exam-room-layout')
    root?.querySelectorAll('input, textarea, button, select').forEach(el => {
      el.disabled = false
      el.style.pointerEvents = ''
    })
    root?.querySelectorAll('.exam-option-card, .tf-toggle-btn, .tf-statement-row, .btn-flag-question, .exam-nav-btn, #exam-questions-container, .exam-room-body, .exam-sidebar-palette').forEach(el => {
      el.style.pointerEvents = ''
      el.style.opacity = ''
      el.style.cursor = ''
    })
  }

  // Bài chắc chắn chưa được ghi: bỏ dấu "đã gửi" để thiết bị không bị khóa, cho gửi lại đúng bài này.
  const showSubmitRejectedModal = (err, expired) => {
    localStorage.removeItem(submitAttemptKey)
    const needLogin = isLoginExpired(err)
    let resent = false
    const goToClasses = () => { window.location.hash = '#my-classes' }
    showToast('Máy chủ chưa nhận bài.', 'error')
    openModal(
      'MÁY CHỦ CHƯA NHẬN BÀI',
      `
        <div style="text-align:center; padding:12px; color:#ef4444;">
          <i class="fa-solid fa-triangle-exclamation" style="font-size:44px; margin-bottom:12px;"></i>
          <p style="font-size:15px; color:#1e293b; font-weight:600; margin-bottom:8px;">Bài làm chưa được ghi nhận, bạn vẫn nộp lại được.</p>
          <p style="font-size:13px; color:#64748b; line-height:1.5; margin-bottom:12px;">
            ${needLogin
              ? 'Bạn đã bị đăng xuất. Hãy đăng nhập lại rồi mở lại bài thi để nộp.'
              : `Chi tiết: ${escapeHtml(submitRejectedReason(err))}<br>Hãy bấm Nộp lại. Nếu vẫn không được, hãy báo giáo viên.`}<br>
            Đồng hồ vẫn đang chạy, nên nộp lại sớm.
          </p>
        </div>
      `,
      () => {
        if (needLogin) { window.location.hash = '#login'; return true }
        if (resent) return true
        resent = true
        isSubmitting = submittedOrUncertain = examLocked = false
        performSubmit(expired)
        return true
      },
      { confirmLabel: needLogin ? 'Đăng nhập lại' : 'Nộp lại', showCancel: !needLogin, cancelLabel: 'Về lớp học',
        dismissOnBackdrop: false, onCancel: needLogin ? null : goToClasses }
    )
  }

  // Submit Handler
  const performSubmit = async (expired = false) => {
    expired = expired || remainingSeconds() <= 0
    if (isSubmitting || submittedOrUncertain || (examLocked && !expired)) return
    isSubmitting = true
    submittedOrUncertain = true
    examLocked = true
    shield.sync()
    localStorage.setItem(submitAttemptKey, examSessionToken || '')

    // After expiry only the last acknowledged server snapshot is eligible; never claim
    // a debounced/local or in-flight autosave was accepted.
    // Khóa autosave trước khi nộp: không gửi thêm nháp sau submit/lock.
    if (examAutosave) examAutosave.dispose()
    if (!expired) saveDraftToStorage(hw.id, studentAnswers, remainingSeconds())
    closeModal()
    disableAllInputs()

    try {
      cleanupExamEngine()
       showToast(expired ? 'Hết giờ: đang gửi bản nháp đã được máy chủ xác nhận...' : 'Đang nộp bài làm và chấm điểm...', 'info')
      const submissionAnswers = expired ? confirmedServerDraft : buildSubmissionAnswers()
      const totalDurationSeconds = (hw.durationMinutes || 45) * 60
      const durationSecondsTaken = Math.max(0, totalDurationSeconds - remainingSeconds())

      const payload = {
        homeworkId: hw.id,
        answers: submissionAnswers,
        durationSecondsTaken,
         sessionToken: examSessionToken
      }

       const result = await api.submitHomework(payload)
       if (!result?.submissionId) throw new Error('Chưa xác nhận được bài nộp từ máy chủ')
       clearDraftStorage(hw.id)
        clearSessionStorageData(hw.id)
        localStorage.removeItem(pendingLogKey)
        localStorage.removeItem(signalKey)
        localStorage.removeItem(submitAttemptKey)

      state.lastSubmissionResult = result
       showToast('Nộp bài thành công!', 'success')
       window.location.hash = `#assignment-review?submissionId=${result.submissionId}`
      return result
    } catch (err) {
      console.error('Submit failed:', err)
      if (isSubmitRejected(err)) {
        showSubmitRejectedModal(err, expired)
        return null
      }
      const expiredOnServer = String(err?.message || '').includes('EXAM_EXPIRED')
      showToast(expiredOnServer ? 'Máy chủ báo phiên thi đã hết giờ.' : 'Chưa xác nhận được kết quả nộp bài.', 'error')

       {
         openModal(
          expiredOnServer ? 'PHIÊN THI ĐÃ HẾT GIỜ' : 'CHƯA XÁC NHẬN KẾT QUẢ NỘP BÀI',
          `
            <div style="text-align:center; padding:12px; color:#ef4444;">
              <i class="fa-solid fa-triangle-exclamation" style="font-size:44px; margin-bottom:12px;"></i>
               <p style="font-size:15px; color:#1e293b; font-weight:600; margin-bottom:8px;">${expiredOnServer ? 'Máy chủ từ chối vì thời lượng phiên thi đã hết; hạn nộp bài tập không ngăn nộp muộn.' : 'Chưa biết yêu cầu nộp bài đã được xử lý hay chưa.'}</p>
              <p style="font-size:13px; color:#64748b; line-height:1.5; margin-bottom:12px;">
                 Chi tiết: ${escapeHtml(err.message || 'Lỗi mạng')}.<br>
                  ${expired ? 'Những thay đổi chưa được máy chủ xác nhận trước lúc hết giờ có thể không nằm trong bài nộp.<br>' : ''}
                  Bản nháp trên thiết bị vẫn được giữ. Hãy kiểm tra kết quả trong lớp học hoặc liên hệ giáo viên; không gửi lại bài khi chưa xác minh.
              </p>
            </div>
          `,
            () => { window.location.hash = '#my-classes'; return true },
            { confirmLabel: 'Kiểm tra trong lớp học', showCancel: false }
         )
      }
      return null
    }
  }

  // Bind Submit Buttons (top & sidebar)
  const handleConfirmSubmit = () => {
    if (!examStarted || isSubmitting || submittedOrUncertain || examLocked || remainingSeconds() <= 0) return
    let unansweredCount = 0
    questions.forEach(q => {
      const qNum = q.question_number || q.questionNumber
      if (q.question_type === 'MULTIPLE_CHOICE' && !studentAnswers.mc[qNum]) unansweredCount++
      else if (q.question_type === 'TRUE_FALSE') {
        const tf = studentAnswers.tf[qNum] || {}
        if (!['a', 'b', 'c', 'd'].every(k => tf[k] !== undefined)) unansweredCount++
      } else if (q.question_type === 'SHORT_ANSWER' && (!studentAnswers.sa[qNum] || String(studentAnswers.sa[qNum]).trim() === '')) {
        unansweredCount++
      } else if (q.question_type === 'ESSAY' && (!studentAnswers.essay[qNum] || String(studentAnswers.essay[qNum]).trim() === '')) {
        unansweredCount++
      }
    })

    if (isMochiUI()) {
      const mochiModalBody = `
        <div class="m-modal-submit-body" style="text-align:center; display:flex; flex-direction:column; align-items:center; gap:10px; padding:4px 0;">
          <div class="m-mascot-box" style="margin-bottom:2px;">
            ${renderMascot({ mood: unansweredCount > 0 ? 'thinking' : 'cheer', size: 96 })}
          </div>
          <div style="font-family:var(--m-font-heading); font-size:18px; font-weight:800; color:var(--m-ink); line-height:1.3;">
            Bạn có chắc chắn muốn nộp bài thi?
          </div>
          <p style="font-size:14.5px; color:var(--m-muted); line-height:1.6; margin:0; max-width:390px;">
            Bài thi chính thức chỉ được nộp <strong>01 lần duy nhất</strong>. Sau khi nộp bài, hệ thống sẽ kết thúc phiên thi và lưu kết quả.
          </p>
          ${unansweredCount > 0 ? `
            <div class="m-chip m-chip--warn" style="font-size:13px; font-weight:800; padding:6px 14px; border-radius:var(--m-radius-pill); display:inline-flex; align-items:center; gap:6px; margin-top:4px;">
              <i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>
              <span>Bạn còn <strong>${unansweredCount}</strong> câu chưa hoàn thành!</span>
            </div>
          ` : `
            <div class="m-chip m-chip--ok" style="font-size:13px; font-weight:800; padding:6px 14px; border-radius:var(--m-radius-pill); display:inline-flex; align-items:center; gap:6px; margin-top:4px;">
              <i class="fa-solid fa-circle-check" aria-hidden="true"></i>
              <span>Bạn đã trả lời đầy đủ tất cả câu hỏi!</span>
            </div>
          `}
        </div>
      `
      openModal(
        'XÁC NHẬN NỘP BÀI THI',
        mochiModalBody,
        async () => !!(await performSubmit()),
        { confirmLabel: 'Nộp bài ngay', cancelLabel: 'Ở lại làm tiếp' }
      )
      return
    }

    const warningText = unansweredCount > 0 
      ? `<p style="color:#d97706; font-weight:600; margin-top:8px;">⚠️ Bạn còn <strong>${unansweredCount}</strong> câu chưa hoàn thành!</p>`
      : ''

    openModal(
      'XÁC NHẬN NỘP BÀI THI',
      `
        <div style="font-size:14.5px; line-height:1.6; color:#334155; text-align:center;">
          <i class="fa-solid fa-paper-plane" style="font-size:42px; color:#059669; margin-bottom:12px;"></i><br>
          Bạn có chắc chắn muốn nộp bài thi ngay bây giờ?<br>
          Bài thi chính thức chỉ được nộp <strong>01 lần duy nhất</strong>.
          ${warningText}
        </div>
      `,
       async () => !!(await performSubmit())
    )
  }

  document.getElementById('btn-top-submit-exam')?.addEventListener('click', handleConfirmSubmit)
  document.getElementById('btn-submit-exam-sidebar')?.addEventListener('click', handleConfirmSubmit)

  // Exit Exam Room: nộp bài theo prototype chuẩn nếu đang trong bài thi
  const confirmExitExamRoom = () => {
    if (!examStarted || isSubmitting || submittedOrUncertain) {
      cleanupExamEngine()
      window.location.hash = '#my-classes'
      return
    }
    handleConfirmSubmit()
  }
  document.getElementById('btn-exit-exam-room')?.addEventListener('click', confirmExitExamRoom)
  document.querySelector('.exam-toolbar-back')?.addEventListener('click', confirmExitExamRoom)

  // View PDF Attachment Modal if requested
  document.getElementById('btn-toggle-exam-pdf')?.addEventListener('click', () => {
    const pdfUrl = (hw.pdfUrl || '').replace(/https?:\/\/kong:8000/, import.meta.env.VITE_SUPABASE_URL || 'http://localhost:54321')
    openModal(
      `Đề bài PDF: ${escapeHtml(hw.pdfPath || hw.title)}`,
      `
        <div style="height:70vh; width:100%;">
          <iframe src="${pdfUrl}" style="width:100%; height:100%; border:none; border-radius:8px; background:#f8fafc;"></iframe>
        </div>
      `
    )
  })

  // =========================================================
  // TIMER & PROCTORING UI UPDATERS
  // =========================================================
  const updateTimerDisplay = () => {
    timeLeftSeconds = remainingSeconds()
    const safeSeconds = timeLeftSeconds
    const minutes = Math.floor(safeSeconds / 60)
    const seconds = safeSeconds % 60
    const timeText = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`

    const timerDisplay = document.getElementById('exam-timer-display')
    if (timerDisplay) {
      timerDisplay.textContent = timeText

      if (safeSeconds <= 300) {
        timerDisplay.style.color = '#dc2626'
        timerDisplay.style.fontWeight = '800'
        const timerBox = timerDisplay.closest('.timer-box') || timerDisplay.parentElement
        if (timerBox) {
          timerBox.style.background = '#fef2f2'
          timerBox.style.borderColor = '#fca5a5'
          timerBox.style.color = '#dc2626'
        }
      }
    }

    document.querySelectorAll('[data-exam-shield-timer]').forEach(el => {
      el.textContent = timeText
    })
  }

  const startTimer = () => {
    updateTimerDisplay()
      if (timerInterval) clearInterval(timerInterval)

    if (timeLeftSeconds <= 0) {
      if (!examLocked) performSubmit(true)
      return
    }

    let warnedFive = false
    let warnedOne = false
    timerInterval = setInterval(() => {
      updateTimerDisplay()
      if (timeLeftSeconds <= 0) {
        clearInterval(timerInterval)
        if (!examLocked) performSubmit(true)
        return
      }

      if (timeLeftSeconds <= 300 && !warnedFive) {
        warnedFive = true
        showToast('Thời gian làm bài thi của bạn còn 5 phút!', 'warning')
      } else if (timeLeftSeconds <= 60 && !warnedOne) {
        warnedOne = true
        showToast('Thời gian làm bài thi của bạn còn 1 phút!', 'warning')
      }
    }, 1000)
  }

  const handleSessionOverridden = () => {
    cleanupExamEngine()
    openModal(
      'PHIÊN THI BỊ THAY THẾ',
      `
        <div style="text-align:center; padding:18px; color:#ef4444;">
          <i class="fa-solid fa-desktop" style="font-size:52px; margin-bottom:16px;"></i><br>
          <h3 style="font-size:17px; font-weight:700; color:#0f172a; margin-bottom:10px;">Bài thi đang mở ở thiết bị hoặc tab khác</h3>
          <p style="font-size:14px; color:#475569; line-height:1.6; margin-bottom:12px;">
            Hệ thống phát hiện phiên thi của bạn đã được tiếp tục ở một cửa sổ trình duyệt hoặc thiết bị khác.<br>
            Để đảm bảo tính trung thực, cửa sổ này đã dừng hoạt động.
          </p>
        </div>
      `,
      () => {
        window.location.hash = '#my-classes'
        return true
      }
    )
  }

  const startHeartbeat = () => {
    if (heartbeatInterval) clearInterval(heartbeatInterval)
    heartbeatInterval = setInterval(async () => {
      if (!examSessionToken || examLocked || isSubmitting || remainingSeconds() <= 0) return
      try {
        await api.heartbeatExamSession(hw.id, examSessionToken)
      } catch (e) {
        if (e.message && (e.message.includes('INVALID_TOKEN') || e.message.includes('ghi đè') || e.message.includes('403'))) {
          handleSessionOverridden()
        } else {
          console.warn('Heartbeat blip:', e)
        }
      }
    }, 15000)
  }

  // Backup định kỳ mỗi 15s (giữ nguyên hành vi cũ) qua cùng engine đã serialize:
  // nếu đang có request bay, flush() trả về promise của request đó, không gửi trùng.
  const startAutosave = () => {
    if (autosaveInterval) clearInterval(autosaveInterval)
    autosaveInterval = setInterval(() => {
      if (!examSessionToken || examLocked || isSubmitting || remainingSeconds() <= 0) return
      if (examAutosave?.isDirty()) void examAutosave.flush()
    }, 15000)
  }

  const handleKeyDown = (e) => {
    if (!examStarted) return
    const key = e.key
    const ctrl = e.ctrlKey || e.metaKey
    const shift = e.shiftKey

    // Trap DevTools & Source Inspect Shortcuts
    if (
      key === 'F12' ||
      (ctrl && shift && (key === 'I' || key === 'i' || key === 'J' || key === 'j' || key === 'C' || key === 'c')) ||
      (ctrl && (key === 'U' || key === 'u' || key === 'S' || key === 's' || key === 'P' || key === 'p'))
    ) {
      e.preventDefault()
      e.stopPropagation()
      showToast('Phím tắt bị vô hiệu hóa trong phòng thi chính thức!', 'error')
      return false
    }

    // Trap Copy / Paste / Cut Shortcuts
    if (ctrl && (key === 'C' || key === 'c' || key === 'V' || key === 'v' || key === 'X' || key === 'x')) {
      const activeEl = document.activeElement
      const isInput = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')
      if (!isInput || (key === 'C' || key === 'c' || key === 'X' || key === 'x')) {
        e.preventDefault()
        e.stopPropagation()
        showToast('Thao tác sao chép / dán bị vô hiệu hóa trong phòng thi!', 'error')
        return false
      }
    }
  }

  const handleBeforeUnload = (e) => {
    if (examStarted && !submittedOrUncertain && !isSubmitting && remainingSeconds() > 0) {
      e.preventDefault()
      e.returnValue = 'Bạn đang trong bài thi chính thức. Nếu rời khỏi trang, hệ thống sẽ tự động nộp bài làm hiện tại của bạn.'
      return e.returnValue
    }
  }

  const handlePageHide = () => {
    if (!examStarted || isSubmitting || submittedOrUncertain || remainingSeconds() <= 0) return
    isSubmitting = true
    submittedOrUncertain = true

    const submissionAnswers = buildSubmissionAnswers()
    const totalDurationSeconds = (hw.durationMinutes || 45) * 60
    const durationSecondsTaken = Math.max(0, totalDurationSeconds - remainingSeconds())
    const payload = {
      homeworkId: hw.id,
      answers: submissionAnswers,
      durationSecondsTaken,
      sessionToken: examSessionToken
    }

    saveDraftToStorage(hw.id, studentAnswers, remainingSeconds())
    localStorage.setItem(submitAttemptKey, examSessionToken || '')

    try {
      const headers = {
        'Content-Type': 'application/json',
        'x-region': 'ap-southeast-2'
      }
      if (state.token) headers['Authorization'] = `Bearer ${state.token}`
      if (import.meta.env?.VITE_SUPABASE_ANON_KEY) {
        headers['apikey'] = import.meta.env.VITE_SUPABASE_ANON_KEY
      }
      const baseUrl = import.meta.env?.VITE_SUPABASE_URL
        ? `${import.meta.env.VITE_SUPABASE_URL}/functions/v1`
        : 'http://localhost:54321/functions/v1'

      fetch(`${baseUrl}/submit-homework`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        keepalive: true
      })
    } catch (err) {
      console.warn('[ExamRoom] PageHide auto-submit failed:', err)
    }
  }

  const handleCopy = (e) => {
    if (!examStarted) return
    e.preventDefault()
    showToast('Không được phép sao chép nội dung trong phòng thi!', 'error')
  }

  const handlePaste = (e) => {
    if (!examStarted) return
    const activeEl = document.activeElement
    if (!activeEl || activeEl.tagName !== 'INPUT') {
      e.preventDefault()
      showToast('Không được phép dán nội dung trong phòng thi!', 'error')
    }
  }

  const handleContextMenu = (e) => {
    if (!examStarted) return
    e.preventDefault()
    showToast('Menu chuột phải bị khóa trong phòng thi!', 'warning')
  }

  let rulesModalOpen = false
  // Bấm Back / chuyển trang khi đang làm bài: cảnh báo như khi đóng tab (trước đây rời đi ngay).
  let leaveConfirmed = false
  const isExamInProgress = () => examStarted && !engineClosed && !examLocked && !isSubmitting && !submittedOrUncertain && remainingSeconds() > 0
  const routeLeaveGuard = (newHash, oldUrl) => {
    if (leaveConfirmed || !isExamInProgress()) return true
    if (String(newHash).split('?')[0] === '#exam-room') return true
    // Giữ URL ở phòng thi (pushState không phát hashchange), rồi hỏi học sinh.
    try { window.history.pushState(null, '', oldUrl || `#exam-room?homeworkId=${hw.id}`) } catch (_) {}
    mochiConfirm({
      title: 'Rời phòng thi?',
      message: 'Bạn đang làm bài thi chính thức. Nếu rời phòng thi, đồng hồ vẫn tiếp tục chạy. Khi quay lại, nếu đã hết giờ hệ thống sẽ nộp phần bài đã lưu.',
      confirmLabel: 'Rời phòng thi',
      cancelLabel: 'Ở lại làm bài',
      tone: 'warning'
    }).then(leave => {
      if (!leave || !isExamInProgress()) return
      leaveConfirmed = true
      window.location.hash = newHash
    })
    return false
  }
  window.__routeLeaveGuard = routeLeaveGuard

  const cleanupExamEngine = () => {
    if (window.__routeLeaveGuard === routeLeaveGuard) window.__routeLeaveGuard = null
    engineClosed = true
    // Rời phòng thi khi popup quy chế còn mở: đóng popup để nút "Bắt đầu" không thể tạo lượt thi
    // và khởi động đồng hồ trên một engine đã dọn.
    if (rulesModalOpen) {
      rulesModalOpen = false
      closeModal()
    }
    shield.detach()
    if (examAutosave) examAutosave.dispose()
    if (timerInterval) clearInterval(timerInterval)
    if (heartbeatInterval) clearInterval(heartbeatInterval)
    if (autosaveInterval) clearInterval(autosaveInterval)
    window.removeEventListener('keydown', handleKeyDown, true)
    window.removeEventListener('beforeunload', handleBeforeUnload)
    window.removeEventListener('pagehide', handlePageHide)
    document.removeEventListener('copy', handleCopy)
    document.removeEventListener('paste', handlePaste)
    document.removeEventListener('contextmenu', handleContextMenu)
    window.removeEventListener('hashchange', cleanupExamEngine)
    window.removeEventListener('offline', handleOffline)
    window.removeEventListener('online', handleOnline)
  }
  window.addEventListener('hashchange', cleanupExamEngine)
  window.addEventListener('offline', handleOffline)
  window.addEventListener('online', handleOnline)

  // Attach event listeners
  window.addEventListener('keydown', handleKeyDown, true)
  window.addEventListener('beforeunload', handleBeforeUnload)
  window.addEventListener('pagehide', handlePageHide)
  document.addEventListener('copy', handleCopy)
  document.addEventListener('paste', handlePaste)
  document.addEventListener('contextmenu', handleContextMenu)

  // =========================================================
  // INIT OR RESUME EXAM SESSION
  // =========================================================
  const restoreDraftAnswersFromServer = (drafts) => {
    if (!Array.isArray(drafts)) return
    confirmedServerDraft = structuredClone(drafts)
    studentAnswers = { mc: {}, tf: {}, sa: {}, essay: {} }
    document.querySelectorAll('.exam-option-card').forEach(el => el.classList.remove('selected'))
    document.querySelectorAll('.tf-toggle-btn').forEach(el => { el.classList.remove('active'); el.style.background = '#ffffff'; el.style.color = '#475569' })
    document.querySelectorAll('.student-interactive-sa-input, .student-interactive-essay-input').forEach(el => { el.value = '' })
    questions.forEach(q => updatePaletteButton(q.question_number || q.questionNumber, false))
    drafts.forEach(ans => {
      const q = questions.find(item => item.id === ans.questionId)
      if (!q) return
      const qNum = q.question_number || q.questionNumber
      if (ans.givenAnswer?.type === 'MULTIPLE_CHOICE' && ans.givenAnswer.value) {
        studentAnswers.mc[qNum] = ans.givenAnswer.value
        const card = document.querySelector(`.exam-option-card[data-qnum="${qNum}"][data-optid="${ans.givenAnswer.value}"]`)
        card?.classList.add('selected')
        updatePaletteButton(qNum, true)
      } else if (ans.givenAnswer?.type === 'TRUE_FALSE' && ans.givenAnswer.value) {
        if (!studentAnswers.tf[qNum]) studentAnswers.tf[qNum] = {}
        Object.entries(ans.givenAnswer.value).forEach(([sub, val]) => {
          studentAnswers.tf[qNum][sub] = val
          const b = document.querySelector(`.tf-toggle-btn[data-qnum="${qNum}"][data-sub="${sub}"][data-val="${val}"]`)
          if (b) {
            const row = b.closest('.tf-statement-row')
            if (row) {
              row.style.background = val ? '#f0fdf4' : '#fef2f2'
              row.style.borderColor = val ? '#86efac' : '#fca5a5'
            }
            b.style.background = val ? '#16a34a' : '#dc2626'
            b.style.color = '#ffffff'
            b.style.borderColor = val ? '#16a34a' : '#dc2626'
          }
        })
        const tfCount = ['a', 'b', 'c', 'd'].filter(k => studentAnswers.tf[qNum][k] !== undefined).length
        updatePaletteButton(qNum, tfCount === 4, tfCount > 0 && tfCount < 4)
      } else if (ans.givenAnswer?.type === 'SHORT_ANSWER' && ans.givenAnswer.value) {
        studentAnswers.sa[qNum] = ans.givenAnswer.value
        const inp = document.querySelector(`.student-interactive-sa-input[data-qnum="${qNum}"]`)
        if (inp) inp.value = ans.givenAnswer.value
        updatePaletteButton(qNum, true)
      } else if (ans.givenAnswer?.type === 'ESSAY' && ans.givenAnswer.value) {
        studentAnswers.essay[qNum] = ans.givenAnswer.value
        const inp = document.querySelector(`.student-interactive-essay-input[data-qnum="${qNum}"]`)
        if (inp) inp.value = ans.givenAnswer.value
        updatePaletteButton(qNum, true)
      }
    })
    updateExamProgress(questions.length)
  }

  const startExamFlow = async () => {
    let resumeFailed = false
    // Initial display of timer before starting
    updateTimerDisplay()

    const isExamActive = localStorage.getItem(getActiveKey(hw.id)) === 'true' ||
                         sessionStorage.getItem(getActiveKey(hw.id)) === 'true' ||
                         sessionStorage.getItem(`exam_active_${hw.id}`) === 'true'

    // If active session token exists and was already confirmed active (e.g. reload F5 during exam), resume directly
    if (isExamActive && examSessionToken) {
      try {
        const res = await api.initExamSession(hw.id, examSessionToken)
        if (engineClosed) return
        if (res && res.success !== false) {
          examSessionId = res.sessionId || null
          configureDeadline(res)
          restoreDraftAnswersFromServer(res.draftAnswers || [])
          examStarted = true
          shield.sync()
          loadSignals()
          if (localStorage.getItem(submitAttemptKey) === examSessionToken) {
            submittedOrUncertain = true
            examLocked = true
            shield.sync()
            disableAllInputs()
            openModal('CHƯA XÁC NHẬN KẾT QUẢ NỘP BÀI',
              '<p>Thiết bị này đã gửi yêu cầu nộp bài nhưng chưa nhận xác nhận. Hãy kiểm tra kết quả trong lớp học hoặc liên hệ giáo viên; không gửi lại bài.</p>',
              () => { window.location.hash = '#my-classes'; return true },
              { confirmLabel: 'Kiểm tra trong lớp học', showCancel: false })
            return
          }
          if (examLocked) return
          if (remainingSeconds() <= 0) {
            performSubmit(true)
            return
          }
          startTimer()
          startHeartbeat()
          startAutosave()
          recordSignal('EXAM_RESUMED')
          showToast('Đã tự động tiếp tục phiên thi của bạn! Đồng hồ đang tính giờ.', 'success')
          return
        }
      } catch (e) {
        console.warn('Cannot resume existing token, presenting rules modal:', e)
        if (engineClosed) return
        if (examStartErrorCode(e) === 'ATTEMPT_LIMIT') {
          disableAllInputs()
          showAttemptLimitModal(hw, hwData)
          return
        }
        resumeFailed = true
        if (examStartErrorCode(e) === 'EXAM_EXPIRED') {
          disableAllInputs()
          openModal('PHIÊN THI ĐÃ HẾT GIỜ', '<p>Máy chủ báo thời lượng phiên thi đã hết. Hãy kiểm tra kết quả trong lớp học hoặc liên hệ giáo viên.</p>',
            () => { window.location.hash = '#my-classes'; return true }, { confirmLabel: 'Kiểm tra trong lớp học', showCancel: false })
          return
        }
      }
    }

    // Otherwise (fresh entry from my-classes or unconfirmed session), always show Official Exam Rules Modal
    const examRulesBody = `
      <div style="display:flex; flex-direction:column; gap:16px;">
        <div style="display:flex; align-items:center; gap:12px; background:#fef2f2; border:1px solid #fee2e2; padding:14px 16px; border-radius:12px; color:#991b1b;">
          <i class="fa-solid fa-shield-cat" style="font-size:32px; color:#ef4444; flex-shrink:0;"></i>
          <div style="font-size:13px; line-height:1.5;">
            Đây là <strong>Bài thi chính thức</strong>. Vui lòng đọc kỹ các quy chế dưới đây trước khi bắt đầu:
          </div>
        </div>

        <div style="display:flex; flex-direction:column; gap:12px; font-size:13px; color:#334155; background:#f8fafc; padding:16px; border-radius:12px; border:1px solid #e2e8f0;">
          <div style="display:flex; align-items:flex-start; gap:10px;">
            <i class="fa-solid fa-triangle-exclamation" style="color:#ef4444; margin-top:2px; font-size:16px; flex-shrink:0;"></i>
            <div><strong>Luôn ở trong màn hình thi:</strong> Nếu chuyển tab, mở ứng dụng khác hoặc thu nhỏ trình duyệt, đề thi sẽ bị che lại cho tới khi bạn quay về. Đồng hồ vẫn tiếp tục chạy.</div>
          </div>
          
          <div style="display:flex; align-items:flex-start; gap:10px;">
            <i class="fa-solid fa-ban" style="color:#ef4444; margin-top:2px; font-size:16px; flex-shrink:0;"></i>
            <div><strong>Cấm Sao chép & Dán (Copy/Paste):</strong> Thao tác copy, chuột phải và phím tắt đều bị khóa.</div>
          </div>

          <div style="display:flex; align-items:flex-start; gap:10px;">
            <i class="fa-solid fa-desktop" style="color:#d97706; margin-top:2px; font-size:16px; flex-shrink:0;"></i>
            <div><strong>Thiết bị thi duy nhất (Single Session):</strong> Tuyệt đối không mở bài thi trên 2 máy hoặc 2 tab đồng thời.</div>
          </div>

          <div style="display:flex; align-items:flex-start; gap:10px;">
            <i class="fa-solid fa-stopwatch" style="color:#0284c7; margin-top:2px; font-size:16px; flex-shrink:0;"></i>
            <div><strong>Thời gian thi:</strong> Đếm ngược <strong>${hw.durationMinutes || 45} phút</strong>. Đồng hồ sẽ <strong>bắt đầu đếm ngược ngay khi bấm Bắt đầu</strong>. Hết giờ hệ thống tự động khóa và thu bài.</div>
          </div>

          <div style="display:flex; align-items:flex-start; gap:10px;">
            <i class="fa-solid fa-lock" style="color:#7c3aed; margin-top:2px; font-size:16px; flex-shrink:0;"></i>
            <div><strong>Số lượt làm bài:</strong> Mỗi học sinh chỉ có <strong>01 lần nộp bài duy nhất</strong>.</div>
          </div>
        </div>

        <div style="font-size:12px; color:#64748b; text-align:center; font-weight:600;">
          Nhấn nút <strong style="color:#059669;">"Bắt đầu làm bài"</strong> để đồng ý tuân thủ quy chế phòng thi và kích hoạt tính giờ.
        </div>
      </div>
    `

    const handleExitModal = () => {
      rulesModalOpen = false
      clearSessionStorageData(hw.id)
      cleanupExamEngine()
      window.location.hash = '#my-classes'
    }
    rulesModalOpen = true
    openModal(
      resumeFailed ? 'TIẾP TỤC BÀI THI' : 'QUY CHẾ PHÒNG THI CHÍNH THỨC',
      resumeFailed
        ? `<div style="display:flex; flex-direction:column; gap:12px; font-size:14px; line-height:1.6;">
            <div>Không tự tiếp tục được phiên thi đang làm (có thể do mất kết nối).</div>
            <div>Bấm <strong>"Tiếp tục làm bài"</strong> để thử lại. Thời gian vẫn được tính từ lúc bạn bắt đầu bài thi, không bắt đầu lại.</div>
          </div>${examRulesBody}`
        : examRulesBody,
      async () => {
        try {
          const token = examSessionToken || (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2))
          const res = await api.initExamSession(hw.id, token)
          // Học sinh đã rời phòng thi trong lúc chờ máy chủ: không khởi động phiên trên engine đã dọn.
          if (engineClosed) return true
          if (!res || res.success === false || !res.sessionId) throw new Error('Chưa xác nhận được phiên thi')
          examSessionId = res.sessionId
          examSessionToken = token
          localStorage.setItem(getSessionTokenKey(hw.id), token)
          localStorage.setItem(getActiveKey(hw.id), 'true')
          sessionStorage.setItem(getSessionTokenKey(hw.id), token)
          sessionStorage.setItem(getActiveKey(hw.id), 'true')
          sessionStorage.setItem(`exam_session_token_${hw.id}`, token)
          sessionStorage.setItem(`exam_active_${hw.id}`, 'true')
          configureDeadline(res)
          restoreDraftAnswersFromServer(res.draftAnswers || [])
        } catch (e) {
          if (engineClosed) return true
          const code = examStartErrorCode(e)
          if (code === 'ATTEMPT_LIMIT') {
            rulesModalOpen = false
            disableAllInputs()
            showAttemptLimitModal(hw, hwData) // thay popup quy chế bằng popup hết lượt
            return true
          }
          if (code === 'EXAM_EXPIRED') {
            rulesModalOpen = false
            disableAllInputs()
            openModal('PHIÊN THI ĐÃ HẾT GIỜ', '<p>Máy chủ báo thời lượng phiên thi đã hết. Hãy kiểm tra kết quả trong lớp học hoặc liên hệ giáo viên.</p>',
              () => { window.location.hash = '#my-classes'; return true }, { confirmLabel: 'Kiểm tra trong lớp học', showCancel: false, dismissOnBackdrop: false })
            return true
          }
          showToast(examStartErrorMessage(e), 'error')
          return false
        }

        rulesModalOpen = false
        examStarted = true
        shield.sync()
        loadSignals()
        if (examLocked) return true
        if (remainingSeconds() <= 0) { performSubmit(true); return true }
        startTimer()
        startHeartbeat()
        startAutosave()
        recordSignal('EXAM_STARTED')
        showToast('Bài thi đã bắt đầu! Thời gian đang đếm ngược.', 'info')
        return true
      },
      {
        // Bắt buộc chọn: bấm nền mờ không đóng popup (trước đây popup biến mất, học sinh bị kẹt).
        dismissOnBackdrop: false,
        onBackdropClick: () => showToast('Vui lòng chọn "Bắt đầu làm bài" hoặc "Quay lại"', 'warning'),
        onCancel: handleExitModal,
        // Nút luôn nằm ở chân popup, chỉ phần quy chế cuộn (màn hình điện thoại thấp).
        shellFlex: true,
        contentStyle: 'display:flex; flex-direction:column; max-height:calc(100vh - 32px); max-height:calc(100dvh - 32px);',
        bodyStyle: 'flex:1 1 auto; min-height:0; overflow-y:auto; margin-bottom:12px;'
      }
    )

    // Customize Modal buttons
    const confirmBtn = document.getElementById('modal-confirm-btn')
    const cancelBtn = document.getElementById('modal-cancel-btn')
    if (confirmBtn) {
      confirmBtn.innerHTML = resumeFailed
        ? '<i class="fa-solid fa-play"></i> Tiếp tục làm bài'
        : '<i class="fa-solid fa-play"></i> Bắt đầu làm bài'
      confirmBtn.style.background = '#059669'
    }
    if (cancelBtn) {
      cancelBtn.innerHTML = '<i class="fa-solid fa-arrow-left"></i> Quay lại'
      cancelBtn.style.whiteSpace = 'nowrap'
    }
  }

  startExamFlow()
}
