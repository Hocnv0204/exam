/**
 * Khối "Hoạt động Cổng khách" trong Trung tâm thống kê (admin Pro).
 *
 * Chỉ đọc dữ liệu tổng hợp qua `api.guestList('analytics', ...)`; lỗi của khối
 * này không được ảnh hưởng tới phần dashboard còn lại. Mọi tên tài liệu/đề do
 * người dùng nhập đều được escape trước khi chèn vào HTML.
 */
import { api } from '../api.js'
import { escapeHtml } from '../utils/zero-balance.js'

const GUEST_PERIODS = [
  { id: 'today', label: 'Hôm nay' },
  { id: '7d', label: '7 ngày' },
  { id: '30d', label: '30 ngày' },
  { id: 'all', label: 'Tất cả' }
]
const PERIOD_IDS = GUEST_PERIODS.map(period => period.id)
const DEFAULT_PERIOD = '7d'
const metrics = [
  ['visits', 'Lượt truy cập', 'fa-arrow-pointer', 'blue', 'Phiên trình duyệt'],
  ['downloads', 'Lượt tải PDF', 'fa-file-pdf', 'warn', 'Không gồm xem trước'],
  ['examStarts', 'Bắt đầu thi', 'fa-file-pen', 'accent', 'Lượt vào thi mới'],
  ['submissions', 'Bài thi đã nộp', 'fa-clipboard-check', 'ok', 'Gồm cả tự nộp'],
  ['practices', 'Lượt luyện tập', 'fa-dumbbell', 'pink', 'Lượt luyện đã chấm'],
  ['guestAccounts', 'Tài khoản khách', 'fa-users', 'blue', 'Kể cả đã khóa']
]

/** Mã trang do backend ghi nhận, theo đúng thứ tự hiển thị. */
const GUEST_PAGE_LABELS = [
  ['intro', 'Giới thiệu'],
  ['roadmap', 'Lộ trình'],
  ['trial', 'Học thử'],
  ['lab', 'Phòng thí nghiệm'],
  ['library', 'Thư viện'],
  ['exams', 'Phòng thi'],
  ['results', 'Kết quả']
]

const formatCount = new Intl.NumberFormat('vi-VN').format
const vnDateFormat = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric'
})

/** Mốc đo là thời điểm máy chủ; hiển thị theo ngày Việt Nam (UTC+7). */
function normalizeTrackedSince(value) {
  if (value == null || value === '') return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) throw new Error('Dữ liệu thống kê không hợp lệ: trackedSince')
  return vnDateFormat.format(date)
}

function periodLabel(id) {
  return (GUEST_PERIODS.find(period => period.id === id) || GUEST_PERIODS[1]).label
}

function requireCount(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`Dữ liệu thống kê không hợp lệ: ${label}`)
  return value
}

function loadingMarkup(text) {
  return `<p class="ap-guest-empty"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> ${text}</p>`
}

function emptyMarkup(text) {
  return `<p class="ap-guest-empty">${text}</p>`
}

function renderMetricCards(totals, { mode = 'ready', period = DEFAULT_PERIOD, legacyDownloads = null } = {}) {
  const valueOf = key => {
    if (mode === 'loading') return '…'
    if (mode === 'error') return '—'
    return formatCount(totals[key])
  }
  const legacy = period === 'all' ? legacyDownloads : null

  return metrics.map(([key, label, icon, tone, note]) => `<article class="ap-guest-metric ap-tone-${tone}${mode === 'loading' ? ' ap-guest-skeleton' : ''}">
      <div class="ap-dashboard-kpi-top"><span>${label}</span><i class="fa-solid ${icon}" aria-hidden="true"></i></div>
      <strong>${valueOf(key)}</strong>
      <small>${key === 'guestAccounts' ? '<span class="ap-guest-badge">Hiện tại</span> ' : ''}${note}</small>
      ${key === 'downloads' && legacy !== null ? `<span class="ap-guest-legacy">Trước khi đo: ${formatCount(legacy)} lượt (tính riêng)</span>` : ''}
    </article>`).join('')
}

function renderPages(payload) {
  const counts = new Map(payload.pages.map(item => [item.page, item.visits]))
  const rows = GUEST_PAGE_LABELS.map(([code, label]) => ({ code, label, visits: counts.get(code) || 0 }))
  const hasVisits = rows.some(row => row.visits > 0) || payload.totals.visits > 0

  if (!hasVisits) return emptyMarkup('Chưa ghi nhận lượt truy cập nào trong kỳ này.')

  const max = Math.max(...rows.map(row => row.visits), 1)
  return rows.map(row => {
    const percent = row.visits / max * 100
    return `<div class="ap-guest-page-row">
      <span class="ap-guest-page-name">${row.label}</span>
      <span class="ap-guest-page-bar" aria-hidden="true"><i style="width:${percent}%"></i></span>
      <b>${formatCount(row.visits)}</b>
    </div>`
  }).join('')
}

function renderTopList(items, emptyText) {
  const list = items.slice(0, 5)
  if (!list.length) return emptyMarkup(emptyText)
  return `<ol class="ap-guest-top-list">${list.map((item, index) => {
    const title = escapeHtml(item.title)
    return `<li class="ap-guest-top-item">
      <span class="ap-guest-rank">${index + 1}</span>
      <div class="ap-guest-top-main"><strong title="${title}">${title}</strong></div>
      <b>${formatCount(item.count)}</b>
    </li>`
  }).join('')}</ol>`
}

export function renderGuestAnalyticsSection() {
  return `
    <section class="ap-dashboard-panel ap-guest-analytics" id="dash-guest-analytics" aria-labelledby="ap-guest-title">
      <header class="ap-dashboard-panel-head ap-guest-head">
        <div>
          <h2 id="ap-guest-title">Hoạt động Cổng khách</h2>
          <p>Phiên mới bắt đầu sau 30 phút không hoạt động.</p>
        </div>
        <div class="ap-guest-head-actions">
          <div class="ap-guest-periods" role="group" aria-label="Chọn kỳ xem hoạt động Cổng khách">
            ${GUEST_PERIODS.map(period => `<button type="button" class="ap-guest-period" data-ap-guest-period="${period.id}" aria-pressed="${period.id === DEFAULT_PERIOD}">${period.label}</button>`).join('')}
          </div>
          <a class="ap-guest-link" href="#admin-guest-portal"><i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i> Quản lý Cổng khách</a>
        </div>
      </header>
      <div class="ap-guest-status" id="ap-guest-status" role="status" aria-live="polite">
        <span><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Đang tải hoạt động Cổng khách…</span>
      </div>
      <div class="ap-guest-metrics" id="ap-guest-metrics">${renderMetricCards({}, { mode: 'loading' })}</div>
      <div class="ap-guest-grid">
        <article class="ap-guest-card">
          <h3>Lượt theo trang</h3>
          <p class="ap-guest-hint">Mỗi phiên có thể ghé nhiều trang. Mỗi trang chỉ tính một lần trong phiên.</p>
          <div id="ap-guest-pages" class="ap-guest-pages">${loadingMarkup('Đang tải lượt theo trang…')}</div>
        </article>
        <article class="ap-guest-card">
          <h3>Top 5 tài liệu</h3>
          <p class="ap-guest-hint">Theo lượt tải PDF trong kỳ.</p>
          <div id="ap-guest-documents">${loadingMarkup('Đang tải tài liệu…')}</div>
        </article>
        <article class="ap-guest-card">
          <h3>Top 5 đề thi</h3>
          <p class="ap-guest-hint">Theo số bài khách đã nộp trong kỳ.</p>
          <div id="ap-guest-exams">${loadingMarkup('Đang tải đề thi…')}</div>
        </article>
      </div>
    </section>`
}

// Dữ liệu thiếu phải hiện lỗi thay vì biến thành số 0.
function normalizePayload(raw, requestedPeriod) {
  if (raw?.period !== requestedPeriod || !Array.isArray(raw.pages) ||
      !Array.isArray(raw.topDocuments) || !Array.isArray(raw.topExams)) {
    throw new Error('Dữ liệu thống kê không hợp lệ')
  }
  for (const [key] of metrics) requireCount(raw.totals?.[key], key)
  for (const item of raw.pages) requireCount(item?.visits, 'pages')
  for (const item of [...raw.topDocuments, ...raw.topExams]) {
    requireCount(item?.count, 'count')
    if (typeof item.title !== 'string') throw new Error('Thiếu tên tài liệu hoặc đề thi')
  }
  if (raw.period === 'all') requireCount(raw.legacyDownloads, 'legacyDownloads')
  return { ...raw, trackedSince: normalizeTrackedSince(raw.trackedSince) }
}

function coverageNote(trackedSince) {
  if (!trackedSince) {
    return 'Chưa xác định mốc bắt đầu đo: lượt truy cập, tải PDF, bắt đầu thi và luyện tập có thể chưa đầy đủ. Bài thi đã nộp tính theo lịch sử nộp.'
  }
  return `Ghi nhận truy cập, tải PDF, bắt đầu thi và luyện tập từ <strong>${trackedSince}</strong> (giờ Việt Nam). Bài đã nộp có cả lịch sử trước đó.`
}

/**
 * Gắn sự kiện cho khối khách. An toàn khi khối không tồn tại (route khác,
 * dashboard classic hoặc test DOM tối thiểu). Mỗi lần mount có controller
 * riêng; phản hồi cũ bị bỏ khi đổi kỳ hoặc khi khối đã rời DOM.
 */
export function bindGuestAnalyticsEvents() {
  const root = document.getElementById('dash-guest-analytics')
  if (!root || root.dataset.bound === 'true') return
  root.dataset.bound = 'true'

  const get = id => root.querySelector(`#${id}`)
  const statusEl = get('ap-guest-status')
  const metricsEl = get('ap-guest-metrics')
  const pagesEl = get('ap-guest-pages')
  const documentsEl = get('ap-guest-documents')
  const examsEl = get('ap-guest-exams')
  if (!statusEl || !metricsEl || !pagesEl || !documentsEl || !examsEl) return

  let period = DEFAULT_PERIOD
  let reqId = 0
  let controller = null

  const syncPressed = () => {
    root.querySelectorAll('[data-ap-guest-period]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-ap-guest-period') === period))
    })
  }

  const renderLoading = () => {
    statusEl.innerHTML = '<span><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Đang tải hoạt động Cổng khách…</span>'
    metricsEl.innerHTML = renderMetricCards({}, { mode: 'loading', period })
    pagesEl.innerHTML = loadingMarkup('Đang tải lượt theo trang…')
    documentsEl.innerHTML = loadingMarkup('Đang tải tài liệu…')
    examsEl.innerHTML = loadingMarkup('Đang tải đề thi…')
  }

  const renderError = () => {
    statusEl.innerHTML = `<span class="ap-guest-status-error"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Không tải được hoạt động Cổng khách.</span>
      <button type="button" class="ap-guest-retry" data-ap-guest-retry><i class="fa-solid fa-rotate-right" aria-hidden="true"></i> Thử lại</button>`
    metricsEl.innerHTML = renderMetricCards({}, { mode: 'error', period })
    pagesEl.innerHTML = emptyMarkup('Không tải được dữ liệu.')
    documentsEl.innerHTML = emptyMarkup('Không tải được dữ liệu.')
    examsEl.innerHTML = emptyMarkup('Không tải được dữ liệu.')
  }

  const renderReady = payload => {
    statusEl.innerHTML = `<span><i class="fa-solid fa-circle-info" aria-hidden="true"></i> ${escapeHtml(periodLabel(payload.period))} · ${coverageNote(payload.trackedSince)}</span>`
    metricsEl.innerHTML = renderMetricCards(payload.totals, {
      period: payload.period,
      legacyDownloads: payload.legacyDownloads
    })
    pagesEl.innerHTML = renderPages(payload)
    documentsEl.innerHTML = renderTopList(payload.topDocuments, 'Chưa có lượt tải tài liệu trong kỳ này.')
    examsEl.innerHTML = renderTopList(payload.topExams, 'Chưa có lượt nộp đề thi trong kỳ này.')
  }

  const load = async nextPeriod => {
    period = PERIOD_IDS.includes(nextPeriod) ? nextPeriod : DEFAULT_PERIOD
    const current = ++reqId
    if (controller) controller.abort()
    controller = new AbortController()
    const { signal } = controller
    syncPressed()
    renderLoading()

    try {
      const payload = await api.guestList('analytics', { admin: true, period }, { silent: true, signal })
      if (current !== reqId || signal.aborted || !root.isConnected) return
      renderReady(normalizePayload(payload, period))
    } catch (error) {
      if (current !== reqId || signal.aborted || !root.isConnected) return
      if (error?.name === 'AbortError') return
      console.warn('[guest-analytics] Không tải được hoạt động Cổng khách:', error?.message || error)
      renderError()
    }
  }

  root.addEventListener('click', event => {
    const target = event.target
    const periodButton = target?.closest?.('[data-ap-guest-period]')
    if (periodButton && root.contains(periodButton)) {
      const next = periodButton.getAttribute('data-ap-guest-period')
      if (PERIOD_IDS.includes(next) && next !== period) load(next)
      return
    }
    const retryButton = target?.closest?.('[data-ap-guest-retry]')
    if (retryButton && root.contains(retryButton)) load(period)
  })

  load(DEFAULT_PERIOD)
}
