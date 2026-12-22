import { renderSidebar, bindSidebarEvents } from '../components/sidebar.js'
import { renderNavbar } from '../components/navbar.js'
import { state } from '../state.js'
import { api } from '../api.js'
import { showToast } from '../components/toast.js'
import { mochiConfirm } from '../components/mochi-dialog.js'
import { showAddBalanceModal, showEditBalanceModal } from './student-mgmt.js'
import { buildScoreTrendPoints, scoreLabelBelow } from './report/progress-report.js'
import {
  TRANSACTION_TYPE_LABELS,
  presetRange,
  validateRange,
  formatVNDate,
  formatRangeSubtitle,
  formatScoreComma,
  summarizeTuitionPaid,
  filterTransactionsInRange,
  computeHomeworkStatus,
  summarizeAttendance
} from '../utils/student-detail-metrics.js'
import { loadReviewHistory } from './student-review-history.js'

let periodRequestId = 0
let periodAbortCtrl = null
let reviewAbortCtrl = null
let txRequestId = 0
let weakTopicRequestId = 0
let routeLeaveHookInstalled = false

export function escapeDetailsHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

function teardownProView() {
  periodRequestId++
  txRequestId++
  weakTopicRequestId++
  reviewAbortCtrl?.abort()
  reviewAbortCtrl = null
  if (periodAbortCtrl) {
    try { periodAbortCtrl.abort() } catch (_) {}
    periodAbortCtrl = null
  }
}

function ensureRouteLeaveCleanup() {
  if (routeLeaveHookInstalled || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
  routeLeaveHookInstalled = true
  window.addEventListener('hashchange', () => {
    const routePath = (window.location.hash || '').replace('#', '').split('?')[0]
    if (routePath !== 'student-details') {
      teardownProView()
    }
  })
}

function getRouteContext() {
  const hashUrl = (window.location?.hash || '').replace('#', '')
  const [, queryString] = hashUrl.split('?')
  const params = new URLSearchParams(queryString || '')
  const studentId = params.get('studentId')
  const student = (state.students || []).find((s) => s.id === studentId)
  const studentClassIds = student?.classIds || (student?.classId ? [student.classId] : [])
  const classId = params.get('classId') || studentClassIds[0]
  const currentClass = (state.classes || []).find((c) => c.id === classId)
  const studentClasses = (state.classes || []).filter((c) => studentClassIds.includes(c.id))
  return { studentId, student, classId, currentClass, studentClasses }
}

function renderProDetailsError(message) {
  return `
    <div class="app-layout admin-dark" id="student-details" data-route="student-details" data-role="ADMIN">
      ${renderSidebar('students')}
      <div class="main-content">
        ${renderNavbar('Nền tảng / Chi tiết học sinh')}
        <main class="content-body ap-student-detail-page">
          <section class="ap-detail-error" role="alert">
            <i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>
            <h1>${escapeDetailsHtml(message)}</h1>
            <a href="#students" class="btn-primary">Quay lại danh sách học sinh</a>
          </section>
        </main>
      </div>
    </div>
  `
}

function formatEnrollmentDate(createdAt) {
  if (!createdAt) return ''
  const vn = formatVNDate(createdAt, { withYear: true })
  return vn !== '—' ? vn : String(createdAt)
}

function formatBalanceEstimate(balance, tuitionFee) {
  const fee = Number(tuitionFee || 0)
  const bal = Number(balance || 0)
  if (fee <= 0) return 'Chưa cài học phí buổi học'
  if (bal < 0) {
    return `Đang thiếu ${Math.abs(bal).toLocaleString('vi-VN')} đ · ${fee.toLocaleString('vi-VN')} đ/buổi`
  }
  const sessionsLeft = Math.floor(bal / fee)
  return `Đủ cho khoảng ${sessionsLeft} buổi · ${fee.toLocaleString('vi-VN')} đ/buổi`
}

function formatStatusLabel(student, isLocked) {
  if (isLocked) return 'Tạm khóa'
  const raw = student?.status
  if (!raw || raw === 'Hoạt động') return 'Đang học'
  return raw
}

function renderLoadingBlock(text) {
  return `<div class="ap-loading-state"><i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i><span>${escapeDetailsHtml(text)}</span></div>`
}

function renderErrorBlock(message, retryTarget) {
  return `
    <div class="ap-inline-error-box" role="alert">
      <p><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> ${escapeDetailsHtml(message)}</p>
      <button type="button" class="btn-secondary ap-retry-btn" data-retry="${escapeDetailsHtml(retryTarget)}">
        <i class="fa-solid fa-rotate-right" aria-hidden="true"></i> Thử lại
      </button>
    </div>
  `
}

function renderKpiLoadingSkeleton() {
  const titles = ['Tổng số buổi học', 'Chuyên cần', 'Bài đã làm', 'Chưa làm', 'Điểm trung bình']
  return titles.map((t) => `
    <article class="ap-kpi-card">
      <span class="ap-kpi-label">${escapeDetailsHtml(t)}</span>
      <strong class="ap-kpi-value is-muted">—</strong>
      <span class="ap-kpi-sub">Đang tải…</span>
    </article>
  `).join('')
}

function renderKpiCards(attSummary, hwResult) {
  const attValue = attSummary.hasData && !attSummary.error ? String(attSummary.total) : '—'
  const attSub = attSummary.hasData && !attSummary.error
    ? `Có mặt ${attSummary.present} · Vắng ${attSummary.absent}`
    : (attSummary.error || 'Chưa có dữ liệu điểm danh')

  const rateValue = attSummary.hasData && !attSummary.error && attSummary.rate !== null
    ? `${Number(attSummary.rate).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`
    : '—'
  const rateClass = attSummary.rate !== null ? 'is-ok' : 'is-muted'
  const classRateSub = attSummary.classAverageRate !== null
    ? `<span class="ap-kpi-sub">TB lớp ${Number(attSummary.classAverageRate).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%</span>`
    : ''

  const c = hwResult.counts
  const doneValue = `${c.done}<span class="ap-kpi-denom"> / ${c.total}</span>`
  const doneSub = `Đúng hạn ${c.onTime} · Muộn ${c.late}`

  const notDoneClass = c.notDone > 0 ? 'is-danger' : 'is-ok'
  const notDoneSub = c.notDone === 0
    ? 'Đã hoàn thành hết'
    : (c.overdue > 0 ? `${c.overdue} bài đã quá hạn` : 'Tất cả còn hạn nộp')

  const avgScore = hwResult.scores.average
  const avgValue = formatScoreComma(avgScore)
  const avgClass = avgScore !== null ? 'is-accent' : 'is-muted'
  const avgSub = avgScore !== null
    ? `Cao nhất ${formatScoreComma(hwResult.scores.highest)} · Thấp nhất ${formatScoreComma(hwResult.scores.lowest)}`
    : 'Chưa có bài đã chấm'

  return `
    <article class="ap-kpi-card">
      <span class="ap-kpi-label">Tổng số buổi học</span>
      <strong class="ap-kpi-value">${attValue}</strong>
      <span class="ap-kpi-sub">${escapeDetailsHtml(attSub)}</span>
    </article>
    <article class="ap-kpi-card">
      <span class="ap-kpi-label">Chuyên cần</span>
      <strong class="ap-kpi-value ${rateClass}">${escapeDetailsHtml(rateValue)}</strong>
      ${classRateSub}
    </article>
    <article class="ap-kpi-card">
      <span class="ap-kpi-label">Bài đã làm</span>
      <strong class="ap-kpi-value">${doneValue}</strong>
      <span class="ap-kpi-sub">${escapeDetailsHtml(doneSub)}</span>
    </article>
    <article class="ap-kpi-card">
      <span class="ap-kpi-label">Chưa làm</span>
      <strong class="ap-kpi-value ${notDoneClass}">${c.notDone}</strong>
      <span class="ap-kpi-sub">${escapeDetailsHtml(notDoneSub)}</span>
    </article>
    <article class="ap-kpi-card">
      <span class="ap-kpi-label">Điểm trung bình</span>
      <strong class="ap-kpi-value ${avgClass}">${escapeDetailsHtml(avgValue)}</strong>
      <span class="ap-kpi-sub">${escapeDetailsHtml(avgSub)}</span>
    </article>
  `
}

function renderScoreChartCardBody(scoreTrend, classAverage) {
  const points = buildScoreTrendPoints(scoreTrend)
  const clsAvgRaw = classAverage?.averageScore
  const hasClassAvg = clsAvgRaw !== null && clsAvgRaw !== undefined && Number.isFinite(Number(clsAvgRaw))
  const clsAvgNum = hasClassAvg ? Number(clsAvgRaw) : null

  const legendHtml = `
    <div class="ap-chart-legend">
      <span class="ap-legend-item"><span class="ap-legend-dot"></span>Điểm học sinh</span>
      ${hasClassAvg ? `<span class="ap-legend-item"><span class="ap-legend-dash"></span>TB lớp cả kỳ ${escapeDetailsHtml(formatScoreComma(clsAvgNum))}</span>` : ''}
    </div>
  `

  if (points.length === 0) {
    return `
      <div class="ap-chart-head">
        <h3>Điểm từng bài trong kỳ</h3>
        ${legendHtml}
      </div>
      <div class="ap-empty-state">Chưa có bài làm nào trong khoảng thời gian này.</div>
    `
  }

  const height = 214
  const padLeft = 40
  const padRight = 16
  const padTop = 20
  const padBottom = 34
  const insetX = 20
  const n = points.length
  // Mỗi bài cần tối thiểu MIN_STEP px để nhãn điểm không đè nhau; nhiều bài thì biểu đồ rộng ra và cuộn ngang.
  const MIN_STEP = 34
  const width = Math.max(600, padLeft + padRight + insetX * 2 + (n - 1) * MIN_STEP)
  const chartW = width - padLeft - padRight
  const chartH = height - padTop - padBottom
  const step = n > 1 ? (chartW - insetX * 2) / (n - 1) : chartW

  const getY = (score) => {
    const s = Math.max(0, Math.min(10, Number(score) || 0))
    return Math.round((padTop + chartH - (s / 10) * chartH) * 10) / 10
  }
  const getX = (i) => {
    if (n <= 1) return Math.round((padLeft + chartW / 2) * 10) / 10
    return Math.round((padLeft + insetX + (i / (n - 1)) * (chartW - insetX * 2)) * 10) / 10
  }

  const gridScores = [10, 7.5, 5, 2.5, 0]
  const gridLines = gridScores.map((s) => {
    const y = getY(s)
    const label = s === 0 ? '0' : String(s).replace('.', ',')
    return `
      <line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" class="ap-svg-grid"></line>
      <text x="${padLeft - 8}" y="${y + 4}" class="ap-svg-ylabel" text-anchor="end">${label}</text>
    `
  }).join('')

  const classLine = hasClassAvg
    ? `<line x1="${padLeft}" y1="${getY(clsAvgNum)}" x2="${width - padRight}" y2="${getY(clsAvgNum)}" class="ap-svg-class-avg"><title>TB lớp cả kỳ: ${escapeDetailsHtml(formatScoreComma(clsAvgNum))}</title></line>`
    : ''

  const coords = points.map((p, i) => ({
    ...p,
    x: getX(i),
    y: getY(p.score),
    shortDate: formatVNDate(p.date || p.submittedAt)
  }))

  const polyline = coords.length >= 2
    ? `<polyline fill="none" class="ap-svg-polyline" points="${coords.map((p) => `${p.x},${p.y}`).join(' ')}"></polyline>`
    : ''

  const dots = coords.map((p, i) => {
    const labelY = scoreLabelBelow(coords, i) ? p.y + 18 : p.y - 10
    return `
      <g>
        <title>${escapeDetailsHtml(p.shortDate)} · ${escapeDetailsHtml(p.title)} · ${escapeDetailsHtml(formatScoreComma(p.score))}/10</title>
        <circle cx="${p.x}" cy="${p.y}" r="5" class="ap-svg-dot"></circle>
        <text x="${p.x}" y="${labelY}" class="ap-svg-val" text-anchor="middle">${escapeDetailsHtml(formatScoreComma(p.score))}</text>
      </g>
    `
  }).join('')

  // Nhãn ngày cần ~44px: thưa ra theo khoảng cách thực giữa các bài.
  const labelStep = step >= 44 ? 1 : Math.ceil(44 / step)
  const xLabels = coords.map((p, i) => {
    const show = i === n - 1 || (i % labelStep === 0 && (i === 0 || n - 1 - i >= labelStep))
    if (!show) return ''
    return `<text x="${p.x}" y="${height - 10}" class="ap-svg-xlabel" text-anchor="middle">${escapeDetailsHtml(p.shortDate)}</text>`
  }).join('')

  const scoresArr = coords.map((p) => p.score)
  const minS = formatScoreComma(Math.min(...scoresArr))
  const maxS = formatScoreComma(Math.max(...scoresArr))
  const firstD = coords[0].shortDate
  const lastD = coords[coords.length - 1].shortDate
  const ariaLabel = `Biểu đồ điểm ${n} bài từ ${firstD} đến ${lastD}, thấp nhất ${minS}, cao nhất ${maxS}`

  return `
    <div class="ap-chart-head">
      <h3>Điểm từng bài trong kỳ</h3>
      ${legendHtml}
    </div>
    <div class="ap-score-scroll">
    <svg class="ap-score-svg" viewBox="0 0 ${width} ${height}"${width > 600 ? ` style="min-width:${Math.round(width * 0.8)}px"` : ''} role="img" aria-label="${escapeDetailsHtml(ariaLabel)}">
      <title>${escapeDetailsHtml(ariaLabel)}</title>
      ${gridLines}
      ${classLine}
      ${polyline}
      ${dots}
      ${xLabels}
    </svg>
    </div>
  `
}

function renderHomeworkStatusBars(counts) {
  const total = counts.total || 0
  const pct = (n) => (total > 0 ? `${((n / total) * 100).toFixed(1)}%` : '0%')
  const aria = `${counts.done} bài đã làm, ${counts.notDone} bài chưa làm trên tổng ${total} bài`

  return `
    <div class="ap-stacked-bar" role="img" aria-label="${escapeDetailsHtml(aria)}">
      ${counts.onTime > 0 ? `<div class="ap-seg is-ontime" style="width:${pct(counts.onTime)}"></div>` : ''}
      ${counts.late > 0 ? `<div class="ap-seg is-late" style="width:${pct(counts.late)}"></div>` : ''}
      ${counts.notDone > 0 ? `<div class="ap-seg is-notdone" style="width:${pct(counts.notDone)}"></div>` : ''}
    </div>
    <div class="ap-status-breakdown">
      <div class="ap-breakdown-row"><span><i class="ap-swatch is-ontime" aria-hidden="true"></i>Nộp đúng hạn</span><strong>${counts.onTime}</strong></div>
      <div class="ap-breakdown-row"><span><i class="ap-swatch is-late" aria-hidden="true"></i>Nộp muộn</span><strong>${counts.late}</strong></div>
      <div class="ap-breakdown-row"><span><i class="ap-swatch is-notdone" aria-hidden="true"></i>Chưa làm</span><strong>${counts.notDone}</strong></div>
    </div>
  `
}

function renderTopicBreakdownList(topicBreakdown) {
  return `
    <div class="ap-topic-list">
      ${topicBreakdown.map((t) => {
        const avg = Number(t.averageScore)
        const valid = Number.isFinite(avg)
        const pct = valid ? Math.min(100, Math.max(0, avg * 10)) : 0
        const isWeak = valid && avg < 6.5
        return `
          <div class="ap-topic-item">
            <div class="ap-topic-row">
              <span>${escapeDetailsHtml(t.topicTitle || t.chapterTitle || 'Chương')}</span>
              <strong>${escapeDetailsHtml(formatScoreComma(avg))}</strong>
            </div>
            <div class="ap-topic-track">
              <div class="ap-topic-fill ${isWeak ? 'is-weak' : ''}" style="width:${pct}%"></div>
            </div>
          </div>
        `
      }).join('')}
    </div>
  `
}

function renderAttendanceTableBody(attSummary, showAll) {
  if (attSummary.error) {
    return `<div class="ap-empty-state">${escapeDetailsHtml(attSummary.error)}</div>`
  }
  const sessions = attSummary.sessions || []
  if (sessions.length === 0) {
    return `<div class="ap-empty-state">Chưa có buổi học trong khoảng này.</div>`
  }
  const visible = showAll ? sessions : sessions.slice(0, 6)
  const badgeFor = (status) => {
    if (status === 'PRESENT') return '<span class="ap-badge is-ok">Có mặt</span>'
    if (status === 'ABSENT') return '<span class="ap-badge is-danger">Vắng</span>'
    return '<span class="ap-badge is-neutral">Không tính</span>'
  }
  return `
    <div class="ap-table-wrap">
      <table class="ap-detail-table">
        <thead>
          <tr><th scope="col" style="width:45%">Ngày</th><th scope="col" style="width:55%">Điểm danh</th></tr>
        </thead>
        <tbody>
          ${visible.map((s) => `
            <tr>
              <td>${escapeDetailsHtml(formatVNDate(s.date, { withWeekday: true }))}</td>
              <td>${badgeFor(s.status)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
    ${sessions.length > 6 ? `
      <button type="button" class="ap-expand-link" id="toggle-all-attendance-btn">
        ${showAll ? 'Thu gọn danh sách buổi học' : `Xem tất cả ${sessions.length} buổi →`}
      </button>
    ` : ''}
  `
}

function renderHomeworkTableBody(hwResult, showAll, partialWarning = '') {
  const items = hwResult.items || []
  if (items.length === 0) {
    return `<div class="ap-empty-state">Chưa có bài tập nào trong khoảng này.</div>`
  }
  const visible = showAll ? items : items.slice(0, 7)
  const badgeFor = (status) => {
    if (status === 'on_time') return '<span class="ap-badge is-ok">Đúng hạn</span>'
    if (status === 'late') return '<span class="ap-badge is-warn">Nộp muộn</span>'
    if (status === 'overdue') return '<span class="ap-badge is-danger">Quá hạn</span>'
    return '<span class="ap-badge is-neutral">Chưa làm</span>'
  }
  return `
    ${partialWarning ? `<p class="ap-muted-note">${escapeDetailsHtml(partialWarning)}</p>` : ''}
    <div class="ap-table-wrap">
      <table class="ap-detail-table">
        <thead>
          <tr>
            <th scope="col" style="width:18%">Ngày</th>
            <th scope="col" style="width:46%">Bài</th>
            <th scope="col" style="width:16%; text-align:right">Điểm</th>
            <th scope="col" style="width:20%">Trạng thái</th>
          </tr>
        </thead>
        <tbody>
          ${visible.map((item) => {
            const dateCol = item.submittedAt || item.date ? formatVNDate(item.submittedAt || item.date) : '—'
            const deadlineFmt = item.deadline ? formatVNDate(item.deadline) : ''
            let subLine = ''
            if (item.status === 'overdue' && deadlineFmt !== '—' && deadlineFmt) {
              subLine = `<div class="ap-hw-sub is-overdue">Quá hạn ${escapeDetailsHtml(deadlineFmt)}</div>`
            } else if (item.status === 'not_done' && deadlineFmt !== '—' && deadlineFmt) {
              subLine = `<div class="ap-hw-sub">Hạn ${escapeDetailsHtml(deadlineFmt)}</div>`
            }
            const hasScore = item.scaledScore !== null && item.scaledScore !== undefined
            const scoreCol = hasScore ? escapeDetailsHtml(formatScoreComma(item.scaledScore)) : '—'
            return `
              <tr>
                <td>${escapeDetailsHtml(dateCol)}</td>
                <td>
                  <div class="ap-hw-title">${escapeDetailsHtml(item.title)}</div>
                  ${subLine}
                </td>
                <td class="ap-num-col ${hasScore ? 'is-bold' : 'is-muted'}">${scoreCol}</td>
                <td>${badgeFor(item.status)}</td>
              </tr>
            `
          }).join('')}
        </tbody>
      </table>
    </div>
    ${items.length > 7 ? `
      <button type="button" class="ap-expand-link" id="toggle-all-homeworks-btn">
        ${showAll ? 'Thu gọn danh sách bài tập' : `Xem tất cả ${items.length} bài →`}
      </button>
    ` : ''}
  `
}

function renderTransactionsTableBody(filteredTxs) {
  if (!filteredTxs || filteredTxs.length === 0) {
    return `<div class="ap-empty-state">Chưa có giao dịch học phí trong khoảng này.</div>`
  }
  return `
    <div class="ap-table-wrap">
      <table class="ap-detail-table">
        <thead>
          <tr>
            <th scope="col" style="width:18%">Ngày</th>
            <th scope="col" style="width:36%">Nội dung</th>
            <th scope="col" style="width:23%; text-align:right">Số tiền</th>
            <th scope="col" style="width:23%; text-align:right">Số dư sau</th>
          </tr>
        </thead>
        <tbody>
          ${filteredTxs.map((tx) => {
            const label = TRANSACTION_TYPE_LABELS[tx.type] || tx.type || 'Giao dịch'
            const parts = [label]
            if (tx.receiptNo) parts.push(tx.receiptNo)
            const contentMain = parts.join(' · ')
            const noteHtml = tx.note ? `<div class="ap-tx-note">${escapeDetailsHtml(tx.note)}</div>` : ''
            const rawAmt = Number(tx.amount || 0)
            const absFormatted = Math.abs(rawAmt).toLocaleString('vi-VN')
            let amountText = `${absFormatted} đ`
            let amountCls = 'is-muted'
            if (tx.type === 'auto_deduct' || rawAmt < 0) {
              amountText = `−${absFormatted} đ`
              amountCls = 'is-minus'
            } else if (tx.type === 'waive') {
              amountText = `${absFormatted} đ`
              amountCls = 'is-muted'
            } else {
              amountText = `+${absFormatted} đ`
              amountCls = 'is-plus'
            }
            const balAfter = tx.balanceAfter !== null && tx.balanceAfter !== undefined
              ? `${Number(tx.balanceAfter).toLocaleString('vi-VN')} đ`
              : '—'
            return `
              <tr>
                <td>${escapeDetailsHtml(formatVNDate(tx.createdAt || tx.created_at, { withYear: true }))}</td>
                <td>${escapeDetailsHtml(contentMain)}${noteHtml}</td>
                <td class="ap-num-col is-bold ${amountCls}">${escapeDetailsHtml(amountText)}</td>
                <td class="ap-num-col">${escapeDetailsHtml(balAfter)}</td>
              </tr>
            `
          }).join('')}
        </tbody>
      </table>
    </div>
  `
}

export function renderProStudentDetailsView() {
  const { student, classId, currentClass, studentClasses } = getRouteContext()
  if (!student) return renderProDetailsError('Không tìm thấy thông tin học sinh!')
  if (!currentClass) return renderProDetailsError('Không tìm thấy thông tin lớp học!')

  const now = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  const defaultMonth = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`
  const defaultRange = presetRange('month', now)
  const fullName = escapeDetailsHtml(student.fullName || 'Học sinh')
  const username = escapeDetailsHtml(student.username || '')
  const initials = student.fullName
    ? student.fullName.split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase()
    : 'HS'
  const isLocked = Boolean(student.isLocked) || student.status === 'Tạm khóa'
  const statusLabel = formatStatusLabel(student, isLocked)
  const enrolledDate = formatEnrollmentDate(student.createdAt)
  const balance = Number(student.balance || 0)
  const tuitionFee = Number(currentClass.tuitionFee || 0)
  const reportHref = `#student-report?studentId=${encodeURIComponent(student.id)}&classId=${encodeURIComponent(classId)}&fromDate=${encodeURIComponent(defaultRange.from)}&toDate=${encodeURIComponent(defaultRange.to)}`

  const classPillsHtml = (studentClasses.length > 0 ? studentClasses : [currentClass]).map((c) => {
    const isCurrent = c.id === classId
    return `<button type="button" class="ap-class-pill ${isCurrent ? 'is-current' : ''}" data-switch-class-id="${escapeDetailsHtml(c.id)}" ${isCurrent ? 'aria-current="true"' : ''}>${escapeDetailsHtml(c.name)}</button>`
  }).join('')

  const classSelectOptions = (studentClasses.length > 0 ? studentClasses : [currentClass])
    .map((c) => `<option value="${escapeDetailsHtml(c.id)}" ${c.id === classId ? 'selected' : ''}>${escapeDetailsHtml(c.name)}</option>`)
    .join('')

  return `
    <div class="app-layout admin-dark" id="student-details" data-route="student-details" data-role="ADMIN">
      ${renderSidebar('students')}
      <div class="main-content">
        ${renderNavbar('Nền tảng / Chi tiết học sinh')}
        <main class="content-body ap-student-detail-page">
          <header class="ap-detail-heading">
            <div class="ap-detail-title-group">
              <a href="#students" class="ap-back-link">← Danh sách học sinh</a>
              <h1>Chi tiết học sinh</h1>
            </div>
            <div class="ap-detail-top-actions">
              <button id="detail-toggle-lock-btn" class="${isLocked ? 'btn-secondary' : 'ap-warning-action'}" data-id="${escapeDetailsHtml(student.id)}" data-name="${fullName}" data-locked="${isLocked}" type="button">
                <i class="fa-solid ${isLocked ? 'fa-lock-open' : 'fa-lock'}" aria-hidden="true"></i> ${isLocked ? 'Mở khoá tài khoản' : 'Tạm khoá tài khoản'}
              </button>
              <button id="open-progress-report-shortcut" class="btn-secondary" type="button">
                <i class="fa-solid fa-share-nodes" aria-hidden="true"></i> Chia sẻ báo cáo
              </button>
              <button id="detail-add-balance-btn" class="btn-primary ap-primary-action" type="button">
                <i class="fa-solid fa-wallet" aria-hidden="true"></i> Nạp học phí
              </button>
            </div>
          </header>

          <!-- 1. Thông tin cơ bản -->
          <section class="ap-detail-overview" aria-label="Thông tin cơ bản">
            <article class="ap-profile-card">
              <div class="ap-profile-main">
                <span class="ap-profile-avatar" aria-hidden="true">${escapeDetailsHtml(initials)}</span>
                <div class="ap-profile-info">
                  <div class="ap-profile-name-row">
                    <h2>${fullName}</h2>
                    <span id="detail-profile-status" class="ap-status-chip ${isLocked ? 'is-locked' : 'is-active'}">${escapeDetailsHtml(statusLabel)}</span>
                  </div>
                  <p class="ap-profile-meta">@${username}${enrolledDate ? ` · Vào lớp từ ${escapeDetailsHtml(enrolledDate)}` : ''}</p>
                  <div class="ap-profile-classes">${classPillsHtml}</div>
                </div>
              </div>
            </article>

            <article class="ap-finance-card" id="detail-tuition-paid-card">
              <span class="ap-finance-label">Học phí đã đóng</span>
              <div id="detail-tuition-paid-body">
                <strong class="ap-finance-value is-muted">—</strong>
                <span class="ap-finance-sub">Đang tải lịch sử nạp…</span>
              </div>
              <a href="#student-transactions-section" id="scroll-to-transactions-link" class="ap-finance-link">Xem lịch sử giao dịch →</a>
            </article>

            <article class="ap-finance-card ap-balance-card ap-detail-summary">
              <span class="ap-finance-label">Số dư còn lại</span>
              <strong id="detail-balance-display" class="ap-finance-value ${balance < 0 ? 'is-negative' : 'is-positive'}">${balance.toLocaleString('vi-VN')} đ</strong>
              <span id="detail-balance-estimate" class="ap-finance-sub">${escapeDetailsHtml(formatBalanceEstimate(balance, tuitionFee))}</span>
              <button id="detail-edit-balance-btn" class="btn-secondary ap-finance-btn" type="button">Sửa số dư</button>
            </article>
          </section>

          <!-- Bộ lọc thời gian -->
          <section class="ap-period-filter" aria-label="Khoảng thời gian">
            <div class="ap-period-title">
              <h2>Kết quả học tập</h2>
              <p id="detail-period-subtitle">Lớp ${escapeDetailsHtml(currentClass.name)} · ${escapeDetailsHtml(formatRangeSubtitle('month', defaultRange.from, defaultRange.to))}</p>
            </div>
            <div class="ap-period-presets" role="group" aria-label="Chọn nhanh khoảng thời gian">
              <button type="button" class="ap-preset-pill is-active" data-period-preset="month" aria-pressed="true">Tháng này</button>
              <button type="button" class="ap-preset-pill" data-period-preset="d30" aria-pressed="false">30 ngày qua</button>
              <button type="button" class="ap-preset-pill" data-period-preset="custom" aria-pressed="false">Tuỳ chọn</button>
            </div>
            <label class="ap-period-field" for="report-from-date">
              <span>Từ ngày</span>
              <input type="date" id="report-from-date" class="form-input" value="${defaultRange.from}">
            </label>
            <label class="ap-period-field" for="report-to-date">
              <span>Đến ngày</span>
              <input type="date" id="report-to-date" class="form-input" value="${defaultRange.to}">
            </label>
            <label class="ap-period-field" for="details-class-selector">
              <span>Lớp</span>
              <select id="details-class-selector" class="form-input">${classSelectOptions}</select>
            </label>
            <p id="report-input-error" class="report-inline-error" role="alert" style="display:none;"></p>
          </section>

          <!-- 2. Chỉ số kỳ -->
          <section id="detail-kpi-section" class="ap-detail-kpis" aria-label="Chỉ số trong kỳ">
            ${renderKpiLoadingSkeleton()}
          </section>

          <!-- 3. Biểu đồ & Tình trạng bài tập -->
          <section class="ap-charts-row" aria-label="Biểu đồ và tình trạng bài tập">
            <article class="ap-detail-card ap-chart-card" id="detail-score-chart-body">
              <div class="ap-chart-head"><h3>Điểm từng bài trong kỳ</h3></div>
              ${renderLoadingBlock('Đang tải biểu đồ điểm…')}
            </article>

            <article class="ap-detail-card ap-status-card">
              <h3>Tình trạng bài tập</h3>
              <div id="student-homework-stats-container">
                ${renderLoadingBlock('Đang tải thống kê bài tập…')}
              </div>
              <h3 class="ap-subcard-title">Điểm theo chương</h3>
              <div id="student-weak-topics-container">
                ${renderLoadingBlock('Đang phân tích theo chương…')}
              </div>
            </article>
          </section>

          <!-- 4. Danh sách -->
          <section class="ap-lists-row" aria-label="Chi tiết buổi học và bài tập">
            <article class="ap-detail-card ap-schedule-card">
              <div class="ap-card-heading">
                <h3>Buổi học trong kỳ <span id="detail-attendance-count" class="ap-count-muted"></span></h3>
                <button type="button" id="toggle-personal-schedule-btn" class="btn-secondary ap-compact-btn" aria-expanded="false">Sửa lịch học cá nhân</button>
              </div>
              <div id="personal-schedule-editor-panel" class="ap-schedule-editor" hidden>
                <div class="ap-schedule-editor-top">
                  <div>
                    <strong>Lịch học cá nhân theo tháng</strong>
                    <div class="ap-schedule-meta">
                      <span id="sessions-count-display">0 Buổi</span> ·
                      <span id="tuition-amount-display">0 VND</span>
                    </div>
                    <small id="tuition-formula-display" class="ap-muted-note">0 buổi × 0 VND/buổi</small>
                  </div>
                  <input type="month" id="details-month-picker" class="form-input" value="${defaultMonth}">
                </div>
                <div id="student-calendar-grid-container">
                  ${renderLoadingBlock('Đang tải lịch học tháng…')}
                </div>
                <div class="ap-save-row">
                  <button class="btn-primary" id="save-student-sessions-btn" type="button">
                    <i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> Lưu lịch học học sinh
                  </button>
                </div>
              </div>
              <div id="detail-attendance-body">
                ${renderLoadingBlock('Đang tải buổi học…')}
              </div>
            </article>

            <article class="ap-detail-card ap-homework-card">
              <div class="ap-card-heading">
                <h3>Bài tập trong kỳ <span id="detail-homeworks-count" class="ap-count-muted"></span></h3>
                <a href="${reportHref}" id="open-progress-report-btn" class="ap-inline-link">Mở báo cáo tiến độ →</a>
              </div>
              <div id="detail-homeworks-body">
                ${renderLoadingBlock('Đang tải bài tập…')}
              </div>
            </article>
          </section>

          <!-- 5. Kết quả Chinh phục lỗi sai -->
          <section class="ap-detail-card" aria-label="Chinh phục lỗi sai trong kỳ">
            <div class="ap-card-heading">
              <h3>Chinh phục lỗi sai trong kỳ <span id="detail-reviews-count" class="ap-count-muted"></span></h3>
            </div>
            <div id="detail-reviews-body">
              ${renderLoadingBlock('Đang tải bài ôn lỗi sai…')}
            </div>
          </section>

          <!-- 6. Giao dịch học phí trong kỳ -->
          <section id="student-transactions-section" class="ap-detail-card" aria-label="Giao dịch học phí trong kỳ">
            <div class="ap-card-heading">
              <h3>Giao dịch học phí trong kỳ</h3>
              <a href="#tuition-ledger?classId=${encodeURIComponent(classId)}" class="ap-inline-link">Sổ giao dịch →</a>
            </div>
            <div id="detail-transactions-body">
              ${renderLoadingBlock('Đang tải giao dịch học phí…')}
            </div>
          </section>
        </main>
      </div>
    </div>
  `
}

export function bindProStudentDetailsEvents({ loadMonthlySchedule, saveMonthlySessions } = {}) {
  bindSidebarEvents()
  teardownProView()
  ensureRouteLeaveCleanup()

  const { studentId, student, classId, currentClass } = getRouteContext()
  const kpiSection = document.getElementById('detail-kpi-section')
  const tuitionFee = Number(currentClass?.tuitionFee || 0)

  let activePreset = 'month'
  const initRange = presetRange('month', new Date())
  let currentFrom = initRange.from
  let currentTo = initRange.to
  let cachedTransactions = null
  let txLoadError = null
  let lastAcademicReport = null
  let lastHomeworks = null
  // Mọi bài học sinh từng nộp (không giới hạn ngày): bài nộp trước khoảng đang xem vẫn là "đã làm".
  let allSubmittedHwIds = null
  let allSubmittedPromise = null
  const loadAllSubmittedHwIds = () => {
    if (!allSubmittedPromise) {
      allSubmittedPromise = api.getStudentHistory(`studentId=${encodeURIComponent(studentId)}`, { silent: true })
        .then(res => {
          allSubmittedHwIds = new Set((res?.history || []).map(sub => String(sub?.homeworkId || sub?.homework_id || '')).filter(Boolean))
        })
        .catch(() => { allSubmittedPromise = null })
    }
    return allSubmittedPromise
  }
  let lastHomeworkErr = null
  let showAllAttendance = false
  let showAllHomeworks = false
  let monthlyScheduleLoadedMonth = null

  const fromInput = document.getElementById('report-from-date')
  const toInput = document.getElementById('report-to-date')
  const errorEl = document.getElementById('report-input-error')
  const subtitleEl = document.getElementById('detail-period-subtitle')
  const openReportBtn = document.getElementById('open-progress-report-btn')

  const updateReportHref = () => {
    if (!openReportBtn || !studentId || !classId) return
    const f = fromInput?.value?.trim() || currentFrom
    const t = toInput?.value?.trim() || currentTo
    openReportBtn.setAttribute(
      'href',
      `#student-report?studentId=${encodeURIComponent(studentId)}&classId=${encodeURIComponent(classId)}&fromDate=${encodeURIComponent(f)}&toDate=${encodeURIComponent(t)}`
    )
  }

  const syncSubtitle = () => {
    if (!subtitleEl || !currentClass) return
    subtitleEl.textContent = `Lớp ${currentClass.name} · ${formatRangeSubtitle(activePreset, currentFrom, currentTo)}`
  }

  const syncPresetPills = () => {
    document.querySelectorAll?.('[data-period-preset]').forEach((btn) => {
      const id = btn.getAttribute('data-period-preset')
      const isActive = id === activePreset
      btn.classList?.toggle('is-active', isActive)
      btn.setAttribute('aria-pressed', String(isActive))
    })
  }

  const syncBalanceUI = (nextBalance) => {
    const bal = Number(nextBalance || 0)
    const balanceDisplay = document.getElementById('detail-balance-display')
    if (balanceDisplay) {
      balanceDisplay.textContent = `${bal.toLocaleString('vi-VN')} đ`
      balanceDisplay.className = `ap-finance-value ${bal < 0 ? 'is-negative' : 'is-positive'}`
    }
    const estimateEl = document.getElementById('detail-balance-estimate')
    if (estimateEl) {
      estimateEl.textContent = formatBalanceEstimate(bal, tuitionFee)
    }
  }

  const openProgressReport = () => {
    const fromVal = fromInput?.value?.trim() || ''
    const toVal = toInput?.value?.trim() || ''
    const check = validateRange(fromVal, toVal)
    if (!check.valid) {
      if (errorEl) {
        errorEl.textContent = check.error
        errorEl.style.display = 'block'
      }
      showToast(check.error, 'error')
      return
    }
    if (errorEl) errorEl.style.display = 'none'
    const reportUrl = `${window.location.origin}${window.location.pathname}${window.location.search}` +
      `#student-report?studentId=${encodeURIComponent(studentId)}&classId=${encodeURIComponent(classId)}` +
      `&fromDate=${encodeURIComponent(check.from)}&toDate=${encodeURIComponent(check.to)}`
    window.open(reportUrl, '_blank', 'noopener,noreferrer')
  }

  // Top action buttons
  const addBalanceBtn = document.getElementById('detail-add-balance-btn')
  if (addBalanceBtn && studentId) {
    addBalanceBtn.onclick = () => showAddBalanceModal(studentId, {
      onSuccess: (_, result) => {
        if (Number.isFinite(Number(result?.balance))) {
          syncBalanceUI(Number(result.balance))
        }
        loadTuitionData()
      }
    })
  }

  const editBalanceBtn = document.getElementById('detail-edit-balance-btn')
  if (editBalanceBtn && studentId) {
    editBalanceBtn.onclick = () => {
      showEditBalanceModal(studentId)
      const modalContainer = document.getElementById('modal-container')
      if (modalContainer && typeof MutationObserver !== 'undefined') {
        const observer = new MutationObserver(() => {
          if (modalContainer.innerHTML === '') {
            observer.disconnect()
            const fresh = (state.students || []).find((s) => s.id === studentId)
            if (fresh) syncBalanceUI(fresh.balance)
          }
        })
        observer.observe(modalContainer, { childList: true })
      }
    }
  }

  const lockBtn = document.getElementById('detail-toggle-lock-btn')
  if (lockBtn && student) {
    lockBtn.onclick = async () => {
      const currentlyLocked = lockBtn.getAttribute('data-locked') === 'true'
      const nextLocked = !currentlyLocked
      const action = nextLocked ? 'tạm khóa' : 'mở khóa'
      const lockMsg = nextLocked
        ? `Tạm khóa tài khoản "${student.fullName}"?\nHọc sinh sẽ không đăng nhập được và chuyển sang Tạm nghỉ ở các lớp.`
        : `Mở khóa tài khoản "${student.fullName}"?\nHọc sinh đăng nhập lại được và chuyển về Đang học.`
      if (!(await mochiConfirm({
        title: nextLocked ? 'Tạm khóa tài khoản?' : 'Mở khóa tài khoản?',
        message: lockMsg,
        confirmLabel: nextLocked ? 'Khóa tài khoản' : 'Mở khóa',
        cancelLabel: 'Hủy',
        tone: nextLocked ? 'danger' : 'primary'
      }))) return
      try {
        showToast(`Đang ${action} tài khoản...`, 'info')
        await api.setUserLock(studentId, nextLocked)
        student.isLocked = nextLocked
        student.status = nextLocked ? 'Tạm khóa' : 'Hoạt động'
        lockBtn.setAttribute('data-locked', String(nextLocked))
        lockBtn.className = nextLocked ? 'btn-secondary' : 'ap-warning-action'
        lockBtn.innerHTML = `<i class="fa-solid ${nextLocked ? 'fa-lock-open' : 'fa-lock'}" aria-hidden="true"></i> ${nextLocked ? 'Mở khoá tài khoản' : 'Tạm khoá tài khoản'}`
        const profileStatus = document.getElementById('detail-profile-status')
        if (profileStatus) {
          profileStatus.className = `ap-status-chip ${nextLocked ? 'is-locked' : 'is-active'}`
          profileStatus.textContent = formatStatusLabel(student, nextLocked)
        }
        showToast(`Đã ${action} tài khoản "${student.fullName}"`, 'success')
      } catch (err) {
        showToast(`${nextLocked ? 'Tạm khóa' : 'Mở khóa'} thất bại: ${err.message}`, 'error')
      }
    }
  }

  const reportShortcut = document.getElementById('open-progress-report-shortcut')
  if (reportShortcut && studentId && classId) {
    reportShortcut.onclick = openProgressReport
  }
  if (openReportBtn && studentId && classId) {
    openReportBtn.onclick = (e) => {
      e.preventDefault()
      openProgressReport()
    }
  }

  const scrollToTxLink = document.getElementById('scroll-to-transactions-link')
  if (scrollToTxLink) {
    scrollToTxLink.onclick = (e) => {
      e.preventDefault()
      document.getElementById('student-transactions-section')?.scrollIntoView?.({ behavior: 'smooth' })
    }
  }

  // Class switching
  const switchClass = (newClassId) => {
    if (!newClassId || newClassId === classId) return
    window.location.hash = `#student-details?studentId=${encodeURIComponent(studentId)}&classId=${encodeURIComponent(newClassId)}`
  }

  const classSelector = document.getElementById('details-class-selector')
  if (classSelector) {
    classSelector.onchange = () => switchClass(classSelector.value)
  }
  document.querySelectorAll?.('[data-switch-class-id]').forEach((btn) => {
    btn.onclick = () => switchClass(btn.getAttribute('data-switch-class-id'))
  })

  // Personal monthly schedule drawer
  const toggleScheduleBtn = document.getElementById('toggle-personal-schedule-btn')
  const schedulePanel = document.getElementById('personal-schedule-editor-panel')
  const monthPicker = document.getElementById('details-month-picker')
  if (toggleScheduleBtn && schedulePanel) {
    toggleScheduleBtn.onclick = () => {
      const opening = schedulePanel.hidden
      schedulePanel.hidden = !opening
      toggleScheduleBtn.setAttribute('aria-expanded', String(opening))
      toggleScheduleBtn.textContent = opening ? 'Đóng lịch học cá nhân' : 'Sửa lịch học cá nhân'
      if (opening && monthPicker && monthlyScheduleLoadedMonth !== monthPicker.value && typeof loadMonthlySchedule === 'function') {
        monthlyScheduleLoadedMonth = monthPicker.value
        loadMonthlySchedule(studentId, classId, monthPicker.value)
      }
    }
  }
  if (monthPicker && typeof loadMonthlySchedule === 'function') {
    monthPicker.onchange = () => {
      monthlyScheduleLoadedMonth = monthPicker.value
      loadMonthlySchedule(studentId, classId, monthPicker.value)
    }
  }
  const saveBtn = document.getElementById('save-student-sessions-btn')
  if (saveBtn && typeof saveMonthlySessions === 'function') {
    saveBtn.onclick = () => saveMonthlySessions(studentId, classId, monthPicker?.value || '')
  }

  // Tuition summary + transactions rendering
  const renderTuitionSummaryAndTable = () => {
    const paidBody = document.getElementById('detail-tuition-paid-body')
    const txBody = document.getElementById('detail-transactions-body')

    if (txLoadError) {
      if (paidBody) paidBody.innerHTML = renderErrorBlock(txLoadError, 'tuition')
      if (txBody) txBody.innerHTML = renderErrorBlock(txLoadError, 'tuition')
      bindRetryButtons()
      return
    }
    if (cachedTransactions === null) return

    const paid = summarizeTuitionPaid(cachedTransactions)
    if (paidBody) {
      const totalStr = `${paid.total.toLocaleString('vi-VN')} đ`
      const mainText = paid.truncated ? `Từ ${totalStr} trở lên` : totalStr
      const lastDateText = paid.lastTopupAt ? ` · lần gần nhất ${formatVNDate(paid.lastTopupAt, { withYear: true })}` : ''
      paidBody.innerHTML = `
        <strong class="ap-finance-value">${escapeDetailsHtml(mainText)}</strong>
        <span class="ap-finance-sub">Tổng các lần nạp${escapeDetailsHtml(lastDateText)}</span>
        ${paid.truncated ? '<small class="ap-truncated-note">Tính trên 200 giao dịch gần nhất</small>' : ''}
      `
    }

    if (txBody) {
      const inRange = filterTransactionsInRange(cachedTransactions, currentFrom, currentTo)
      txBody.innerHTML = renderTransactionsTableBody(inRange)
    }
  }

  const loadTuitionData = async () => {
    if (!studentId) return
    const reqId = ++txRequestId
    txLoadError = null
    const paidBody = document.getElementById('detail-tuition-paid-body')
    const txBody = document.getElementById('detail-transactions-body')
    if (paidBody && cachedTransactions === null) {
      paidBody.innerHTML = `<strong class="ap-finance-value is-muted">—</strong><span class="ap-finance-sub">Đang tải lịch sử nạp…</span>`
    }
    if (txBody) txBody.innerHTML = renderLoadingBlock('Đang tải giao dịch học phí…')

    try {
      const res = await api.getTuitionTransactions(`studentId=${encodeURIComponent(studentId)}&limit=200`)
      if (reqId !== txRequestId) return
      cachedTransactions = Array.isArray(res) ? res : []
      renderTuitionSummaryAndTable()
    } catch (err) {
      if (reqId !== txRequestId) return
      txLoadError = err?.message || 'Không thể tải lịch sử giao dịch.'
      renderTuitionSummaryAndTable()
    }
  }

  const renderWeakTopicsFallback = async () => {
    const topicsEl = document.getElementById('student-weak-topics-container')
    if (!topicsEl) return
    const reqId = ++weakTopicRequestId
    topicsEl.innerHTML = renderLoadingBlock('Đang phân tích theo chương…')
    try {
      const res = await api.getWeakTopics({ studentId, classId, limit: 5 })
      if (reqId !== weakTopicRequestId) return
      const topics = res?.topics || []
      if (topics.length === 0) {
        topicsEl.innerHTML = `<p class="ap-muted-note">${res && res.totalAnswered > 0 ? 'Không có chương yếu rõ rệt trong lớp này.' : 'Chưa có dữ liệu điểm theo chương trong khoảng này.'}</p>`
        return
      }
      topicsEl.innerHTML = `
        <div class="ap-topic-list">
          ${topics.map((t) => {
            const rate = Math.min(100, Math.max(0, Number(t.wrongRate ?? 0)))
            return `
              <div class="ap-topic-item">
                <div class="ap-topic-row">
                  <span>${escapeDetailsHtml(t.chapterTitle || 'Chương')}</span>
                  <strong>${rate}% sai (${Number(t.wrong || 0)}/${Number(t.answered || 0)})</strong>
                </div>
                <div class="ap-topic-track">
                  <div class="ap-topic-fill is-weak" style="width:${rate}%"></div>
                </div>
              </div>
            `
          }).join('')}
        </div>
      `
    } catch (_) {
      if (reqId !== weakTopicRequestId) return
      topicsEl.innerHTML = `<p class="ap-muted-note">Chưa có dữ liệu điểm theo chương trong khoảng này.</p>`
    }
  }

  const renderAttendanceCard = () => {
    const body = document.getElementById('detail-attendance-body')
    const countEl = document.getElementById('detail-attendance-count')
    if (!body || !lastAcademicReport) return
    const attSummary = summarizeAttendance(lastAcademicReport.attendance)
    if (countEl) countEl.textContent = attSummary.hasData ? `(${attSummary.total})` : ''
    body.innerHTML = renderAttendanceTableBody(attSummary, showAllAttendance)
    const expandBtn = document.getElementById('toggle-all-attendance-btn')
    if (expandBtn) {
      expandBtn.onclick = () => {
        showAllAttendance = !showAllAttendance
        renderAttendanceCard()
      }
    }
  }

  const renderHomeworkCard = () => {
    const body = document.getElementById('detail-homeworks-body')
    const countEl = document.getElementById('detail-homeworks-count')
    if (!body || !lastAcademicReport) return
    const hwResult = computeHomeworkStatus(
      lastHomeworks || [],
      lastAcademicReport.scoreTrend || [],
      currentFrom,
      currentTo,
      new Date(),
      { studentId, submittedHomeworkIds: allSubmittedHwIds || [] }
    )
    if (countEl) countEl.textContent = `(${hwResult.counts.total})`
    const partialMsg = lastHomeworkErr ? 'Không tải được danh sách bài chưa làm; đang hiển thị các bài đã nộp.' : ''
    body.innerHTML = renderHomeworkTableBody(hwResult, showAllHomeworks, partialMsg)
    const expandBtn = document.getElementById('toggle-all-homeworks-btn')
    if (expandBtn) {
      expandBtn.onclick = () => {
        showAllHomeworks = !showAllHomeworks
        renderHomeworkCard()
      }
    }
  }

  const loadAcademicPeriod = async () => {
    if (!studentId || !classId || !kpiSection) return
    const reqId = ++periodRequestId
    if (periodAbortCtrl) {
      try { periodAbortCtrl.abort() } catch (_) {}
    }
    periodAbortCtrl = new AbortController()
    const signal = periodAbortCtrl.signal

    showAllAttendance = false
    showAllHomeworks = false

    const chartEl = document.getElementById('detail-score-chart-body')
    const hwStatusEl = document.getElementById('student-homework-stats-container')
    const topicsEl = document.getElementById('student-weak-topics-container')
    const attBody = document.getElementById('detail-attendance-body')
    const hwBody = document.getElementById('detail-homeworks-body')

    kpiSection.innerHTML = renderKpiLoadingSkeleton()
    if (chartEl) chartEl.innerHTML = `<div class="ap-chart-head"><h3>Điểm từng bài trong kỳ</h3></div>${renderLoadingBlock('Đang tải biểu đồ điểm…')}`
    if (hwStatusEl) hwStatusEl.innerHTML = renderLoadingBlock('Đang tải thống kê bài tập…')
    if (topicsEl) topicsEl.innerHTML = renderLoadingBlock('Đang phân tích theo chương…')
    if (attBody) attBody.innerHTML = renderLoadingBlock('Đang tải buổi học…')
    if (hwBody) hwBody.innerHTML = renderLoadingBlock('Đang tải bài tập…')

    try {
      const [reportSettled, hwSettled] = await Promise.allSettled([
        api.getStudentProgressReport({ studentId, classId, fromDate: currentFrom, toDate: currentTo }, { signal, silent: true }),
        api.getHomeworks('', classId, '', { signal, silent: true }),
        loadAllSubmittedHwIds()
      ])
      if (reqId !== periodRequestId || signal.aborted) return

      if (reportSettled.status === 'rejected') {
        if (reportSettled.reason?.name === 'AbortError') return
        throw reportSettled.reason
      }

      const reportData = reportSettled.value || {}
      lastAcademicReport = reportData
      if (hwSettled.status === 'fulfilled') {
        lastHomeworks = Array.isArray(hwSettled.value) ? hwSettled.value : (hwSettled.value?.items || [])
        lastHomeworkErr = null
      } else {
        lastHomeworks = []
        lastHomeworkErr = hwSettled.reason?.message || 'Lỗi tải danh sách bài tập'
      }

      const attSummary = summarizeAttendance(reportData.attendance)
      const hwResult = computeHomeworkStatus(
        lastHomeworks,
        reportData.scoreTrend || [],
        currentFrom,
        currentTo,
        new Date(),
        { studentId, submittedHomeworkIds: allSubmittedHwIds || [] }
      )

      kpiSection.innerHTML = renderKpiCards(attSummary, hwResult)
      if (chartEl) chartEl.innerHTML = renderScoreChartCardBody(reportData.scoreTrend, reportData.classAverage)
      if (hwStatusEl) hwStatusEl.innerHTML = renderHomeworkStatusBars(hwResult.counts)

      const topicBreakdown = Array.isArray(reportData.topicBreakdown) ? reportData.topicBreakdown : []
      if (topicsEl) {
        if (topicBreakdown.length > 0) {
          weakTopicRequestId++
          topicsEl.innerHTML = renderTopicBreakdownList(topicBreakdown)
        } else {
          renderWeakTopicsFallback()
        }
      }

      renderAttendanceCard()
      renderHomeworkCard()
    } catch (err) {
      if (reqId !== periodRequestId || signal.aborted || err?.name === 'AbortError') return
      const msg = err?.message || 'Không thể tải kết quả học tập.'
      kpiSection.innerHTML = renderKpiLoadingSkeleton()
      if (chartEl) chartEl.innerHTML = `<div class="ap-chart-head"><h3>Điểm từng bài trong kỳ</h3></div>${renderErrorBlock(msg, 'academic')}`
      if (hwStatusEl) hwStatusEl.innerHTML = renderErrorBlock(msg, 'academic')
      if (topicsEl) topicsEl.innerHTML = ''
      if (attBody) attBody.innerHTML = renderErrorBlock(msg, 'academic')
      if (hwBody) hwBody.innerHTML = renderErrorBlock(msg, 'academic')
      bindRetryButtons()
    }
  }

  function loadReviews() {
    const body = document.getElementById('detail-reviews-body')
    if (!body) return
    reviewAbortCtrl?.abort()
    reviewAbortCtrl = new AbortController()
    loadReviewHistory(body, { studentId, from: currentFrom, to: currentTo, signal: reviewAbortCtrl.signal })
  }

  function bindRetryButtons() {
    document.querySelectorAll?.('.ap-retry-btn').forEach((btn) => {
      btn.onclick = () => {
        const target = btn.getAttribute('data-retry')
        if (target === 'tuition') loadTuitionData()
        else if (target === 'academic') loadAcademicPeriod()
      }
    })
  }

  const applyNewRange = (nextPreset, nextFrom, nextTo) => {
    const check = validateRange(nextFrom, nextTo)
    activePreset = nextPreset
    syncPresetPills()
    if (!check.valid) {
      if (errorEl) {
        errorEl.textContent = check.error
        errorEl.style.display = 'block'
      }
      return
    }
    if (errorEl) errorEl.style.display = 'none'
    currentFrom = check.from
    currentTo = check.to
    syncSubtitle()
    updateReportHref()
    renderTuitionSummaryAndTable()
    loadAcademicPeriod()
    loadReviews()
  }

  document.querySelectorAll?.('[data-period-preset]').forEach((btn) => {
    btn.onclick = () => {
      const id = btn.getAttribute('data-period-preset') || 'month'
      if (id === 'custom') {
        activePreset = 'custom'
        syncPresetPills()
        syncSubtitle()
        fromInput?.focus?.()
        return
      }
      const range = presetRange(id, new Date())
      if (fromInput) fromInput.value = range.from
      if (toInput) toInput.value = range.to
      applyNewRange(id, range.from, range.to)
    }
  })

  const handleDateInputChange = () => {
    const f = fromInput?.value?.trim() || ''
    const t = toInput?.value?.trim() || ''
    applyNewRange('custom', f, t)
  }
  if (fromInput) fromInput.onchange = handleDateInputChange
  if (toInput) toInput.onchange = handleDateInputChange

  // Chỉ tải API khi DOM Pro thực sự đã mount (tránh gọi fetch khi test bind tối thiểu).
  if (kpiSection && studentId && classId) {
    loadTuitionData()
    loadAcademicPeriod()
    loadReviews()
  }
}
