import { renderSidebar, bindSidebarEvents } from '../components/sidebar.js'
import { renderNavbar } from '../components/navbar.js'
import { state } from '../state.js'
import { api } from '../api.js'
import { showToast } from '../components/toast.js'
import { openModal, closeModal } from '../components/modal.js'
import { showAddBalanceModal, showEditBalanceModal } from './student-mgmt.js'
import { canViewHomeworkPdf } from '../utils/homework-pdf-policy.js'
import { getHomeworkDisplayStatus, formatHomeworkProgress } from '../utils/class-homework-progress.js'
import { openClassHomeworkHistoryModal } from './class-homework-history-modal.js'
import { renderHomeworkMarkdownPreview } from '../utils/homework-markdown-preview.js'
import { renderMath } from '../utils/exam-parser.js'
import { downloadHomeworkPdf } from '../utils/download-helper.js'
import { exportExamPdf } from '../utils/exam-print.js'
import { renderCurriculumTabHTML, bindCurriculumTabEvents, ensureCurriculumLoaded } from './curriculum.js'
import { isAdminProUI } from '../ui-flag.js'
import { mochiConfirm, mochiPrompt } from '../components/mochi-dialog.js'
import { renderClassPublicIntroCard, bindClassPublicIntroCard } from './class-public-intro.js'
import { renderZaloCards, bindZaloSettings } from './class-zalo-settings.js'

if (typeof document !== 'undefined' && document.head) { import('../../css/admin-pro/pages/classes.css') }

// Module-level state for the active class view
let activeTab = 'students' // 'students' | 'curriculum' | 'attendance' | 'tuition' | 'homework' | 'settings'
let currentViewingClassId = null
let cachedKpiStats = null
let cachedDebtSummary = null
let cachedAttendanceHistory = null
let attendancePage = 1
let attendanceMonth = 'all'
let attendanceTotal = 0
let attendanceTotalPages = 1
let attendanceMonths = []
const ATTENDANCE_PAGE_SIZE = 10
let cachedHomeworks = null
let homeworkLoadError = ''
let homeworkLoadRequest = 0
let cachedClassStudents = []
let studentSearchQuery = ''
let studentStatusFilter = 'ALL' // 'ALL' | 'ACTIVE' | 'PAUSED'
// Lazy-load: scope nào đã tải xong cho lớp nào (`${classId}:${scope}`), scope: kpi | students | attendance | homework | curriculum
let loadedScopes = {}
let pendingLoads = {} // dedup request đang bay
const weakTopicsCache = new Map()

export function renderClassDetailsView() {
  const hashUrl = window.location.hash.replace('#', '')
  const [_, queryString] = hashUrl.split('?')
  const params = new URLSearchParams(queryString || '')
  const classId = params.get('classId')
  const requestedTab = params.get('tab')

  if (requestedTab && ['students', 'curriculum', 'attendance', 'tuition', 'homework', 'settings'].includes(requestedTab)) {
    activeTab = requestedTab
  }

  if (currentViewingClassId !== classId) {
    currentViewingClassId = classId
    cachedKpiStats = null
    cachedDebtSummary = null
    cachedAttendanceHistory = null
    attendancePage = 1
    attendanceMonth = 'all'
    attendanceTotal = 0
    attendanceTotalPages = 1
    attendanceMonths = []
    quickAttendanceDate = ''
    attendanceDayCache.clear()
    cachedHomeworks = null
    homeworkLoadError = ''
    homeworkLoadRequest++
    cachedClassStudents = []
    loadedScopes = {}
    pendingLoads = {}
    if (!requestedTab) {
      activeTab = 'students'
    }
  }

  const currentClass = state.classes.find(c => c.id === classId)
  const proUI = isAdminProUI()
  if (!currentClass) {
    if (proUI) {
      return `
        <div class="app-layout admin-dark" id="class-details" data-route="class-details" data-role="ADMIN">
          ${renderSidebar('classes-admin')}
          <div class="main-content">
            ${renderNavbar('Nền tảng / Chi tiết lớp học')}
            <div class="content-body" style="padding: 24px;">
              <div class="card ap-not-found-card" style="text-align:center; padding:48px 24px; color:var(--ap-warn); border-radius:20px; border:2px solid var(--ap-line); background:var(--ap-surface); box-shadow:0 4px 0 var(--ap-block);">
                <i class="fa-solid fa-triangle-exclamation" style="font-size:42px; margin-bottom:16px;"></i>
                <h2 style="font-family:var(--ap-font-heading); font-size:22px; font-weight:800; margin-bottom:8px; color:var(--ap-ink);">Không tìm thấy thông tin lớp học!</h2>
                <p style="color:var(--ap-muted); font-size:14px; margin-bottom:20px; font-weight:600;">Lớp học có thể đã bị xóa hoặc đường dẫn không hợp lệ.</p>
                <a href="#classes-admin" class="btn-primary" style="display:inline-flex; align-items:center; gap:8px; width:auto; text-decoration:none; padding:10px 20px;">
                  <i class="fa-solid fa-arrow-left"></i> Quay lại danh sách lớp
                </a>
              </div>
            </div>
          </div>
        </div>
      `
    }
    return `
      <div class="app-layout">
        ${renderSidebar('classes-admin')}
        <div class="main-content">
          ${renderNavbar('Nền tảng / Chi tiết lớp học')}
          <div class="content-body" style="padding: 24px;">
            <div class="card" style="text-align:center; padding:48px 24px; color:#ef4444; border-radius:16px;">
              <i class="fa-solid fa-triangle-exclamation" style="font-size:42px; margin-bottom:16px;"></i>
              <h2 style="font-size:20px; font-weight:700; margin-bottom:8px;">Không tìm thấy thông tin lớp học!</h2>
              <p style="color:#64748b; font-size:14px; margin-bottom:20px;">Lớp học có thể đã bị xóa hoặc đường dẫn không hợp lệ.</p>
              <a href="#classes-admin" class="btn-primary" style="display:inline-flex; align-items:center; gap:8px; width:auto; text-decoration:none; padding:10px 20px;">
                <i class="fa-solid fa-arrow-left"></i> Quay lại danh sách lớp
              </a>
            </div>
          </div>
        </div>
      </div>
    `
  }

  // Initial student filter from local state
  const classStudents = state.students.filter(s => s.classIds ? s.classIds.includes(classId) : (s.classId === classId))
  const shortId = currentClass.id ? `${currentClass.id.substring(0, 8)}...${currentClass.id.substring(currentClass.id.length - 4)}` : 'N/A'

  if (proUI) {
    return renderProClassDetailsView(currentClass, classStudents, shortId)
  }
  return renderClassicClassDetailsView(currentClass, classStudents, shortId)
}

export function renderClassicClassDetailsView(currentClass, classStudents, shortId) {
  return `
    <div class="app-layout">
      ${renderSidebar('classes-admin')}
      <div class="main-content">
        ${renderNavbar('Nền tảng / Chi tiết lớp học')}
        <div class="content-body">
          
          <!-- Top Breadcrumb & Actions -->
          <div class="class-top-bar">
            <div class="class-top-breadcrumb">
              <a href="#classes-admin" style="color:#0066cc; text-decoration:none; font-weight:600; display:inline-flex; align-items:center; gap:6px; white-space:nowrap; flex-shrink:0;">
                <i class="fa-solid fa-arrow-left"></i> Danh sách lớp
              </a>
              <span>/</span>
              <select id="quick-class-switcher" class="form-input" style="padding: 4px 32px 4px 12px; font-weight: 600; color: #0f172a; border: 1px solid #e2e8f0; background-color: #f8fafc; border-radius: 8px; height: 32px; font-size: 14px; cursor: pointer; max-width: 300px; margin-left: 4px; box-shadow: 0 1px 2px rgba(0,0,0,0.05);">
                ${state.classes.map(c => `<option value="${c.id}" ${c.id === currentClass.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
              </select>
              ${currentClass.is_archived ? `<span class="badge" style="background:#fee2e2; color:#b91c1c; font-size:11px; margin-left: 8px;">Đã lưu trữ</span>` : ''}
            </div>
            <div class="class-top-actions">
              <button id="btn-edit-class-info" class="btn-secondary" style="padding:8px 16px; font-size:13px; font-weight:600; display:inline-flex; align-items:center; gap:6px; cursor:pointer; border-radius:10px;">
                <i class="fa-solid fa-pen-to-square" style="color:#0066cc;"></i> Sửa thông tin lớp
              </button>
              <a href="#classes-admin" class="btn-secondary" style="padding:8px 16px; font-size:13px; font-weight:600; text-decoration:none; display:inline-flex; align-items:center; gap:6px; border-radius:10px;">
                <i class="fa-solid fa-arrow-left"></i> Quay lại
              </a>
            </div>
          </div>

          <!-- Class Header Banner -->
          <div class="card class-banner-card">
            <div class="class-banner-container">
              <div class="class-banner-main">
                <div class="class-banner-icon">
                  <i class="fa-solid fa-graduation-cap"></i>
                </div>
                <div class="class-banner-details">
                  <div class="class-banner-title-row">
                    <h1 class="page-title class-title-heading">${escapeHtml(currentClass.name)}</h1>
                    <span class="badge badge-class-grade">
                      <i class="fa-solid fa-layer-group" style="font-size:11px;"></i> ${escapeHtml(currentClass.gradeBlock || 'Chưa phân khối')}
                    </span>
                  </div>
                  <div class="class-banner-meta">
                    <div class="class-id-pill" title="${currentClass.id}">
                      <span>ID: <strong>${shortId}</strong></span>
                      <button class="btn-copy-id" id="btn-copy-class-id" data-copy="${currentClass.id}" title="Sao chép toàn bộ ID">
                        <i class="fa-regular fa-copy"></i>
                      </button>
                    </div>
                    ${currentClass.description ? `<span class="class-banner-desc">${escapeHtml(currentClass.description)}</span>` : ''}
                  </div>
                </div>
              </div>
              <div class="class-banner-metrics">
                <div class="class-banner-metric-item">
                  <div class="class-metric-label">Học phí / Buổi</div>
                  <strong class="class-metric-value text-emerald">
                    ${(Number(currentClass.tuitionFee || 0)).toLocaleString('vi-VN')} <span class="class-metric-unit">VND</span>
                  </strong>
                </div>
                <div class="class-banner-metric-item has-divider">
                  <div class="class-metric-label">Sĩ số hiện tại</div>
                  <strong id="header-student-count" class="class-metric-value text-slate">
                    <i class="fa-solid fa-users" style="color:#0066cc; font-size:16px;"></i> ${classStudents.length} <span class="class-metric-unit">học sinh</span>
                  </strong>
                </div>
              </div>
            </div>
          </div>

          <!-- Dashboard Stats (5 KPI Cards) -->
          <div class="class-kpi-grid" id="class-kpi-container">
            <!-- Card 2: Tổng số buổi đã học -->
            <div class="class-kpi-card">
              <div class="class-kpi-icon" style="background:#f0fdf4; color:#16a34a;">
                <i class="fa-solid fa-calendar-check"></i>
              </div>
              <div class="class-kpi-content">
                <div class="class-kpi-title">Tổng số buổi đã học</div>
                <div class="class-kpi-value" id="kpi-total-sessions" style="color:#0f172a;">--</div>
                <div class="class-kpi-subtitle">Số buổi học lớp đã diễn ra</div>
              </div>
            </div>

            <!-- Card 3: Học phí chưa thu -->
            <div class="class-kpi-card">
              <div class="class-kpi-icon" style="background:#fef3c7; color:#d97706;">
                <i class="fa-solid fa-hand-holding-dollar"></i>
              </div>
              <div class="class-kpi-content">
                <div class="class-kpi-title">Học phí chưa thu</div>
                <div class="class-kpi-value" id="kpi-unpaid-tuition" style="color:#b45309;">0 VND</div>
                <div class="class-kpi-subtitle" id="kpi-unpaid-students-count">0 học sinh còn nợ</div>
              </div>
            </div>

            <!-- Card 4: Buổi học tháng này -->
            <div class="class-kpi-card">
              <div class="class-kpi-icon" style="background:#f5f3ff; color:#7c3aed;">
                <i class="fa-solid fa-calendar-days"></i>
              </div>
              <div class="class-kpi-content">
                <div class="class-kpi-title">Buổi học tháng này</div>
                <div class="class-kpi-value" id="kpi-month-sessions">0</div>
                <div class="class-kpi-subtitle" id="kpi-month-sessions-sub">Tính đến hôm nay</div>
              </div>
            </div>

            <!-- Card 5: Buổi học gần nhất -->
            <div class="class-kpi-card">
              <div class="class-kpi-icon" style="background:#f0f9ff; color:#0284c7;">
                <i class="fa-solid fa-clock-rotate-left"></i>
              </div>
              <div class="class-kpi-content">
                <div class="class-kpi-title">Buổi học gần nhất</div>
                <div class="class-kpi-value" id="kpi-latest-session-date" style="font-size:16px;">Chưa có</div>
                <div class="class-kpi-subtitle" id="kpi-latest-session-present">Chưa điểm danh</div>
              </div>
            </div>

            <!-- Card 6: Bài tập đang mở -->
            <div class="class-kpi-card">
              <div class="class-kpi-icon" style="background:#fff7ed; color:#ea580c;">
                <i class="fa-solid fa-list-check"></i>
              </div>
              <div class="class-kpi-content">
                <div class="class-kpi-title">Bài tập đang mở</div>
                <div class="class-kpi-value" id="kpi-open-homeworks">0</div>
                <div class="class-kpi-subtitle" id="kpi-pending-submissions">Hạn sau thời điểm hiện tại</div>
              </div>
            </div>
          </div>

          <!-- Navigation Tab Bar -->
          <div class="class-tabs-nav">
            <button class="class-tab-item ${activeTab === 'students' ? 'active' : ''}" data-tab="students">
              <i class="fa-solid fa-users"></i> Học sinh
              <span class="class-tab-badge" id="tab-badge-students">${classStudents.length}</span>
            </button>
            <button class="class-tab-item ${activeTab === 'curriculum' ? 'active' : ''}" data-tab="curriculum">
              <i class="fa-solid fa-book-open"></i> Chương trình học
              <span class="class-tab-badge" id="tab-badge-curriculum" style="display:none;">0</span>
            </button>
            <button class="class-tab-item ${activeTab === 'attendance' ? 'active' : ''}" data-tab="attendance">
              <i class="fa-solid fa-clipboard-check"></i> Điểm danh
              <span class="class-tab-badge" id="tab-badge-attendance">0</span>
            </button>
            <button class="class-tab-item ${activeTab === 'tuition' ? 'active' : ''}" data-tab="tuition">
              <i class="fa-solid fa-money-bill-wave"></i> Học phí
              <span class="class-tab-badge" id="tab-badge-tuition" style="display:none;">0 nợ</span>
            </button>
            <button class="class-tab-item ${activeTab === 'homework' ? 'active' : ''}" data-tab="homework">
              <i class="fa-solid fa-file-pen"></i> Bài tập
              <span class="class-tab-badge" id="tab-badge-homework">0</span>
            </button>
            <button class="class-tab-item ${activeTab === 'settings' ? 'active' : ''}" data-tab="settings">
              <i class="fa-solid fa-gear"></i> Cài đặt
            </button>
          </div>

          <!-- Tab Content Container -->
          <div id="class-tab-content-container">
            ${renderActiveTabContent(currentClass, classStudents)}
          </div>

        </div>
      </div>
    </div>
  `
}

function renderProClassDetailsView(currentClass, classStudents, shortId) {
  const hasCachedKpi = Boolean(cachedKpiStats)
  const totalSessions = hasCachedKpi ? (cachedKpiStats.sessions?.totalHeld ?? 0) : '--'
  const monthSessions = hasCachedKpi ? (cachedKpiStats.sessions?.monthHeld ?? 0) : 0
  const unpaidTuition = Number(cachedKpiStats?.uncollectedTuition?.totalAmount ?? 0)
  const unpaidStudentsCount = cachedKpiStats?.uncollectedTuition?.owingStudentsCount ?? 0
  const latestSession = cachedKpiStats?.latestSession
  const [latestYear, latestMonth, latestDay] = (latestSession?.sessionDate || '').split('-')
  const latestSessionDate = latestDay && latestMonth && latestYear
    ? `${latestDay}/${latestMonth}/${latestYear}`
    : 'Chưa có'
  const latestSessionPresent = latestSession
    ? `${latestSession.presentCount ?? 0}/${latestSession.totalCount ?? 0} có mặt`
    : 'Chưa điểm danh'
  const openHomeworks = hasCachedKpi ? (cachedKpiStats.homeworks?.openCount ?? 0) : 0

  return `
    <div class="app-layout admin-dark" id="class-details" data-route="class-details" data-role="ADMIN">
      ${renderSidebar('classes-admin')}
      <div class="main-content">
        ${renderNavbar('Nền tảng / Chi tiết lớp học')}
        <div class="content-body ap-class-details-body">
          
          <!-- Top Breadcrumb & Actions -->
          <div class="class-top-bar ap-details-top-bar">
            <div class="class-top-breadcrumb ap-details-breadcrumb">
              <a href="#classes-admin" class="ap-breadcrumb-link">
                <i class="fa-solid fa-arrow-left"></i> Danh sách lớp
              </a>
              <span class="ap-breadcrumb-sep">/</span>
              <select id="quick-class-switcher" class="form-input ap-quick-switcher">
                ${state.classes.map(c => `<option value="${c.id}" ${c.id === currentClass.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
              </select>
              ${currentClass.is_archived ? `<span class="badge badge-paused" style="margin-left: 8px;">Đã lưu trữ</span>` : ''}
            </div>
            <div class="class-top-actions ap-details-top-actions">
              <button type="button" id="btn-edit-class-info" class="btn-secondary">
                <i class="fa-solid fa-pen-to-square"></i> Sửa thông tin lớp
              </button>
              <a href="#classes-admin" class="btn-secondary" style="text-decoration:none;">
                <i class="fa-solid fa-arrow-left"></i> Quay lại
              </a>
            </div>
          </div>

          <!-- Class Header Banner (Hero) -->
          <div class="card class-banner-card ap-class-hero">
            <div class="class-banner-container">
              <div class="class-banner-main">
                <div class="class-banner-icon ap-hero-avatar">
                  <i class="fa-solid fa-graduation-cap"></i>
                </div>
                <div class="class-banner-details">
                  <div class="class-banner-title-row">
                    <h1 class="page-title class-title-heading">${escapeHtml(currentClass.name)}</h1>
                    <span class="badge badge-class-grade">
                      <i class="fa-solid fa-layer-group" style="font-size:11px;"></i> ${escapeHtml(currentClass.gradeBlock || 'Chưa phân khối')}
                    </span>
                  </div>
                  <div class="class-banner-meta">
                    <div class="class-id-pill" title="${currentClass.id}">
                      <span>ID: <strong>${shortId}</strong></span>
                      <button type="button" class="btn-copy-id" id="btn-copy-class-id" data-copy="${currentClass.id}" title="Sao chép toàn bộ ID" aria-label="Sao chép toàn bộ ID">
                        <i class="fa-regular fa-copy"></i>
                      </button>
                    </div>
                    ${currentClass.description ? `<span class="class-banner-desc">${escapeHtml(currentClass.description)}</span>` : ''}
                  </div>
                </div>
              </div>
              <div class="class-banner-metrics ap-hero-metrics">
                <div class="class-banner-metric-item">
                  <div class="class-metric-label">Học phí / Buổi</div>
                  <strong class="class-metric-value text-emerald">
                    ${(Number(currentClass.tuitionFee || 0)).toLocaleString('vi-VN')} <span class="class-metric-unit">VND</span>
                  </strong>
                </div>
                <div class="class-banner-metric-item has-divider">
                  <div class="class-metric-label">Sĩ số hiện tại</div>
                  <strong id="header-student-count" class="class-metric-value text-slate">
                    <i class="fa-solid fa-users" style="color:var(--ap-accent); font-size:16px;"></i> ${classStudents.length} <span class="class-metric-unit">học sinh</span>
                  </strong>
                </div>
              </div>
            </div>
          </div>

          <!-- Dashboard Stats (5 KPI Cards) -->
          <div class="class-kpi-grid ap-details-kpi-grid" id="class-kpi-container">
            <!-- Card 1: Tổng số buổi đã học -->
            <div class="class-kpi-card ap-kpi-box">
              <div class="class-kpi-icon icon-green">
                <i class="fa-solid fa-calendar-check"></i>
              </div>
              <div class="class-kpi-content">
                <div class="class-kpi-title">Tổng số buổi đã học</div>
                <div class="class-kpi-value" id="kpi-total-sessions">${totalSessions}</div>
                <div class="class-kpi-subtitle">Số buổi học lớp đã diễn ra</div>
              </div>
            </div>

            <!-- Card 2: Học phí chưa thu -->
            <div class="class-kpi-card ap-kpi-box">
              <div class="class-kpi-icon icon-amber">
                <i class="fa-solid fa-hand-holding-dollar"></i>
              </div>
              <div class="class-kpi-content">
                <div class="class-kpi-title">Học phí chưa thu</div>
                <div class="class-kpi-value text-warn" id="kpi-unpaid-tuition">${unpaidTuition.toLocaleString('vi-VN')} VND</div>
                <div class="class-kpi-subtitle" id="kpi-unpaid-students-count">${unpaidStudentsCount} học sinh còn nợ</div>
              </div>
            </div>

            <!-- Card 3: Buổi học tháng này -->
            <div class="class-kpi-card ap-kpi-box">
              <div class="class-kpi-icon icon-purple">
                <i class="fa-solid fa-calendar-days"></i>
              </div>
              <div class="class-kpi-content">
                <div class="class-kpi-title">Buổi học tháng này</div>
                <div class="class-kpi-value" id="kpi-month-sessions">${monthSessions}</div>
                <div class="class-kpi-subtitle" id="kpi-month-sessions-sub">Tính đến hôm nay</div>
              </div>
            </div>

            <!-- Card 4: Buổi học gần nhất -->
            <div class="class-kpi-card ap-kpi-box">
              <div class="class-kpi-icon icon-blue">
                <i class="fa-solid fa-clock-rotate-left"></i>
              </div>
              <div class="class-kpi-content">
                <div class="class-kpi-title">Buổi học gần nhất</div>
                <div class="class-kpi-value" id="kpi-latest-session-date" style="font-size:16px;">${latestSessionDate}</div>
                <div class="class-kpi-subtitle" id="kpi-latest-session-present">${latestSessionPresent}</div>
              </div>
            </div>

            <!-- Card 5: Bài tập đang mở -->
            <div class="class-kpi-card ap-kpi-box">
              <div class="class-kpi-icon icon-orange">
                <i class="fa-solid fa-list-check"></i>
              </div>
              <div class="class-kpi-content">
                <div class="class-kpi-title">Bài tập đang mở</div>
                <div class="class-kpi-value" id="kpi-open-homeworks">${openHomeworks}</div>
                <div class="class-kpi-subtitle" id="kpi-pending-submissions">Hạn sau thời điểm hiện tại</div>
              </div>
            </div>
          </div>

          <!-- Navigation Tab Bar -->
          <div class="class-tabs-nav ap-details-tabs-bar" role="tablist">
            <button class="class-tab-item ${activeTab === 'students' ? 'active' : ''}" data-tab="students" role="tab" aria-selected="${activeTab === 'students'}">
              <i class="fa-solid fa-users"></i> Học sinh
              <span class="class-tab-badge" id="tab-badge-students">${classStudents.length}</span>
            </button>
            <button class="class-tab-item ${activeTab === 'curriculum' ? 'active' : ''}" data-tab="curriculum" role="tab" aria-selected="${activeTab === 'curriculum'}">
              <i class="fa-solid fa-book-open"></i> Chương trình học
              <span class="class-tab-badge" id="tab-badge-curriculum" style="display:none;">0</span>
            </button>
            <button class="class-tab-item ${activeTab === 'attendance' ? 'active' : ''}" data-tab="attendance" role="tab" aria-selected="${activeTab === 'attendance'}">
              <i class="fa-solid fa-clipboard-check"></i> Điểm danh
              <span class="class-tab-badge" id="tab-badge-attendance">${attendanceTotal || 0}</span>
            </button>
            <button class="class-tab-item ${activeTab === 'tuition' ? 'active' : ''}" data-tab="tuition" role="tab" aria-selected="${activeTab === 'tuition'}">
              <i class="fa-solid fa-money-bill-wave"></i> Học phí
              <span class="class-tab-badge" id="tab-badge-tuition" style="display:none;">0 nợ</span>
            </button>
            <button class="class-tab-item ${activeTab === 'homework' ? 'active' : ''}" data-tab="homework" role="tab" aria-selected="${activeTab === 'homework'}">
              <i class="fa-solid fa-file-pen"></i> Bài tập
              <span class="class-tab-badge" id="tab-badge-homework">${cachedHomeworks?.length || 0}</span>
            </button>
            <button class="class-tab-item ${activeTab === 'settings' ? 'active' : ''}" data-tab="settings" role="tab" aria-selected="${activeTab === 'settings'}">
              <i class="fa-solid fa-gear"></i> Cài đặt
            </button>
          </div>

          <!-- Tab Content Container -->
          <div id="class-tab-content-container" class="ap-details-tab-content">
            ${renderActiveTabContent(currentClass, classStudents)}
          </div>

        </div>
      </div>
    </div>
  `
}

function renderActiveTabContent(currentClass, classStudents) {
  if (isAdminProUI()) {
    switch (activeTab) {
      case 'curriculum':
        return renderCurriculumTabHTML(currentClass)
      case 'attendance':
        return renderProAttendanceTabHTML(currentClass)
      case 'tuition':
        return renderProTuitionTabHTML(currentClass)
      case 'homework':
        return renderProHomeworkTabHTML(currentClass)
      case 'settings':
        return renderProSettingsTabHTML(currentClass)
      case 'students':
      default:
        return renderProStudentsTabHTML(currentClass, classStudents)
    }
  }

  switch (activeTab) {
    case 'curriculum':
      return renderCurriculumTabHTML(currentClass)
    case 'attendance':
      return renderAttendanceTabHTML(currentClass)
    case 'tuition':
      return renderTuitionTabHTML(currentClass)
    case 'homework':
      return renderHomeworkTabHTML(currentClass)
    case 'settings':
      return renderSettingsTabHTML(currentClass)
    case 'students':
    default:
      return renderStudentsTabHTML(currentClass, classStudents)
  }
}

// =========================================================
// PRO RENDERERS FOR PRO UI
// =========================================================
function renderProStudentsTabHTML(currentClass, classStudents) {
  const studentsToRender = cachedClassStudents.length > 0 ? cachedClassStudents : classStudents

  const filtered = studentsToRender.filter(s => {
    const matchSearch = !studentSearchQuery || 
      (s.fullName && s.fullName.toLowerCase().includes(studentSearchQuery.toLowerCase())) ||
      (s.username && s.username.toLowerCase().includes(studentSearchQuery.toLowerCase())) ||
      (s.studentCode && s.studentCode.toLowerCase().includes(studentSearchQuery.toLowerCase()))
    
    const status = s.status || 'ACTIVE'
    const matchStatus = studentStatusFilter === 'ALL' || status === studentStatusFilter

    return matchSearch && matchStatus
  })

  return `
    <div class="card ap-tab-card">
      <!-- Toolbar -->
      <div class="class-tab-toolbar ap-tab-toolbar">
        <div class="class-toolbar-filters ap-toolbar-filters">
          <div class="search-box ap-search-box">
            <i class="fa-solid fa-magnifying-glass"></i>
            <input type="text" id="tab-student-search-input" placeholder="Tìm theo tên, mã HS, tên đăng nhập..." value="${escapeHtml(studentSearchQuery)}">
          </div>
          <select id="tab-student-status-filter" class="class-filter-select form-input">
            <option value="ALL" ${studentStatusFilter === 'ALL' ? 'selected' : ''}>Tất cả trạng thái</option>
            <option value="ACTIVE" ${studentStatusFilter === 'ACTIVE' ? 'selected' : ''}>Đang học</option>
            <option value="PAUSED" ${studentStatusFilter === 'PAUSED' ? 'selected' : ''}>Tạm nghỉ</option>
          </select>
        </div>
        <div class="class-toolbar-actions">
          <button type="button" id="btn-add-student-to-class" class="btn-primary">
            <i class="fa-solid fa-user-plus"></i> Thêm học sinh vào lớp
          </button>
        </div>
      </div>

      <!-- Table -->
      <div class="table-responsive ap-tab-table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th scope="col">Học sinh</th>
              <th scope="col">Mã học sinh</th>
              <th scope="col">Trạng thái</th>
              <th scope="col">Chuyên cần</th>
              <th scope="col" style="text-align:center;">Thao tác</th>
            </tr>
          </thead>
          <tbody id="class-students-tbody">
            ${filtered.length === 0 ? `
              <tr>
                <td colspan="5" style="text-align:center; padding:48px 20px; color:var(--ap-muted);">
                  <i class="fa-solid fa-users-slash" style="font-size:36px; color:var(--ap-line); display:block; margin-bottom:12px;"></i>
                  ${studentSearchQuery || studentStatusFilter !== 'ALL' ? 'Không tìm thấy học sinh nào khớp với bộ lọc.' : 'Chưa có học sinh nào trong lớp này.'}
                </td>
              </tr>
            ` : filtered.map(s => {
              const sid = s.id || s.studentId
              const initials = s.fullName ? s.fullName.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() : 'HS'
              const isActive = (s.status || 'ACTIVE') === 'ACTIVE'
              const attendanceRate = s.attendanceRate !== undefined ? s.attendanceRate : 100
              
              return `
                <tr id="student-row-${sid}">
                  <td>
                    <div class="student-info-cell">
                      <div class="avatar-circle">${initials}</div>
                      <div>
                        <strong style="color:var(--ap-ink); display:block; font-size:15px;">${escapeHtml(s.fullName)}</strong>
                        <span style="font-size:12px; color:var(--ap-muted);">${escapeHtml(s.username)}</span>
                      </div>
                    </div>
                  </td>
                  <td style="font-family:monospace; font-weight:700; color:var(--ap-ink);">${escapeHtml(s.studentCode || 'N/A')}</td>
                  <td>
                    <button type="button" class="btn-toggle-student-status badge ${isActive ? 'badge-present' : 'badge-paused'}" data-student-id="${sid}" data-current-status="${isActive ? 'ACTIVE' : 'PAUSED'}" title="Nhấn để đổi trạng thái" aria-label="Đổi trạng thái học sinh ${escapeHtml(s.fullName)}">
                      <i class="fa-solid fa-circle" style="font-size:6px;"></i> ${isActive ? 'Đang học' : 'Tạm nghỉ'}
                    </button>
                  </td>
                  <td>
                    ${s.attendedSessions !== undefined ? `<div style="font-size:13px; font-weight:700; color:var(--ap-ink);"><i class="fa-regular fa-calendar-check" style="color:var(--ap-accent);"></i> ${s.attendedSessions} buổi đã học <span style="color:var(--ap-muted); font-weight:600;">(${attendanceRate}%)</span></div>` : '<div style="font-size:13px; font-weight:700; color:var(--ap-muted);">Chưa điểm danh</div>'}
                    <div style="font-size:11px; color:var(--ap-muted); margin-top:2px;">Xem học phí ở tab Học phí</div>
                  </td>
                  <td style="text-align:center;">
                    <div style="display:inline-flex; align-items:center; justify-content:center; gap:8px;">
                      <a href="#student-details?studentId=${sid}&classId=${currentClass.id}" class="btn-secondary" title="Xem chi tiết học tập & lịch học" aria-label="Chi tiết học sinh ${escapeHtml(s.fullName)}" style="padding:6px 12px; font-size:12px; text-decoration:none; display:inline-flex; align-items:center; gap:6px; border-radius:8px;">
                        <i class="fa-solid fa-calendar-day" style="color:var(--ap-accent);"></i> Chi tiết
                      </a>
                      <button type="button" class="btn-remove-from-class" data-student-id="${sid}" data-student-name="${escapeHtml(s.fullName)}" title="Xóa khỏi lớp học" aria-label="Xóa ${escapeHtml(s.fullName)} khỏi lớp" style="padding:6px 10px; font-size:12px; border-radius:8px; cursor:pointer; background:var(--ap-warn-soft); border:1px solid var(--ap-warn); color:var(--ap-warn); font-weight:700; display:inline-flex; align-items:center; gap:4px;">
                        <i class="fa-solid fa-user-minus"></i> Xóa
                      </button>
                    </div>
                  </td>
                </tr>
              `
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `
}

// ---- Điểm danh (Pro): 2 chức năng chính — điểm danh 1 buổi & xem lại lịch sử ----
// Ngày theo giờ Việt Nam (tránh lệch 1 ngày khi dùng UTC lúc 0h–7h sáng).
function vnTodayISO() {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
  const get = type => parts.find(p => p.type === type)?.value || ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

function shiftISODate(date, days) {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

const VN_WEEKDAYS = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
function formatAttendanceDateLong(date) {
  const d = new Date(`${date}T12:00:00Z`)
  if (!date || Number.isNaN(d.getTime())) return escapeHtml(date || '—')
  return `${VN_WEEKDAYS[d.getUTCDay()]}, ${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`
}

// Cache kết quả get-attendance theo `${classId}:${date}` (dùng cho trạng thái ngày & chi tiết buổi).
// Xoá sau khi lưu/xoá điểm danh để không hiển thị dữ liệu cũ.
const attendanceDayCache = new Map()
let quickAttendanceDate = ''

function fetchAttendanceDay(classId, date, force = false) {
  const key = `${classId}:${date}`
  if (!force && attendanceDayCache.has(key)) return attendanceDayCache.get(key)
  const p = api.getAttendance(classId, date)
  attendanceDayCache.set(key, p)
  p.catch(() => { if (attendanceDayCache.get(key) === p) attendanceDayCache.delete(key) })
  return p
}

function splitAttendanceStudents(data) {
  const students = Array.isArray(data?.students) ? data.students : []
  const present = students.filter(s => s.isPresent)
  const absent = students.filter(s => !s.isPresent && s.recordId)
  return { present, absent }
}

function renderAttendanceDetailHTML(data) {
  const { present, absent } = splitAttendanceStudents(data)
  if (!present.length && !absent.length) {
    return '<p class="ap-att-detail-empty">Không có dữ liệu học sinh cho buổi này.</p>'
  }
  const chips = (list, cls) => list.map(s => `<span class="ap-att-name ${cls}" title="${escapeHtml(s.username || '')}">${escapeHtml(s.fullName || s.username || 'Học sinh')}</span>`).join('')
  return `
    <div class="ap-att-detail-group is-absent">
      <h4><i class="fa-solid fa-user-xmark" aria-hidden="true"></i> Vắng <span>${absent.length}</span></h4>
      <div class="ap-att-names">${absent.length ? chips(absent, 'is-absent') : '<span class="ap-att-detail-none">Không ai vắng</span>'}</div>
    </div>
    <div class="ap-att-detail-group is-present">
      <h4><i class="fa-solid fa-user-check" aria-hidden="true"></i> Có mặt <span>${present.length}</span></h4>
      <div class="ap-att-names">${present.length ? chips(present, 'is-present') : '<span class="ap-att-detail-none">Không ai có mặt</span>'}</div>
    </div>
  `
}

function renderProAttendanceSessionHTML(h, classId) {
  const date = h.sessionDate || ''
  const [y, m, d] = date.split('-')
  const formattedDate = d && m && y ? `${d}/${m}/${y}` : date
  const present = Number(h.presentCount || 0)
  const total = Number(h.totalCount || 0)
  const absent = Math.max(0, total - present)
  const rate = h.attendanceRate !== undefined ? Number(h.attendanceRate) || 0 : (total > 0 ? Math.round((present / total) * 100) : 0)
  const fee = Number(h.totalFee || (present * (h.feePerSession || 0)))
  const sid = escapeHtml(String(h.id || date))
  return `
    <div class="attendance-row ap-att-session" id="session-row-${sid}" data-month="${escapeHtml(date.substring(0, 7))}">
      <div class="ap-att-session-main">
        <div class="ap-att-date-tile" aria-hidden="true"><strong>${escapeHtml(d || '—')}</strong><span>Th${Number(m) || ''}</span></div>
        <div class="ap-att-session-info">
          <strong class="ap-att-session-date">${formatAttendanceDateLong(date)}</strong>
          <span class="ap-att-session-note ${h.note ? '' : 'is-empty'}">${h.note ? escapeHtml(h.note) : 'Không ghi nội dung'}</span>
        </div>
        <div class="ap-att-session-stats">
          <div class="ap-att-rate-line"><span><strong>${present}/${total}</strong> có mặt</span><span class="ap-att-rate-pct">${rate}%</span></div>
          <div class="ap-att-rate-track" aria-hidden="true"><i style="width:${Math.min(100, Math.max(0, rate))}%"></i></div>
        </div>
        <div class="ap-att-session-badges">
          ${absent > 0 ? `<span class="ap-att-chip is-absent">${absent} vắng</span>` : '<span class="ap-att-chip is-full">Đủ lớp</span>'}
          <span class="ap-att-fee" title="Học phí ghi nhận cho buổi này">${fee.toLocaleString('vi-VN')}đ</span>
        </div>
        <div class="ap-att-session-actions">
          <button type="button" class="ap-att-detail-toggle" data-date="${escapeHtml(date)}" aria-expanded="false" aria-controls="att-detail-${sid}" title="Xem ai có mặt / vắng">
            <i class="fa-solid fa-chevron-down" aria-hidden="true"></i><span>Chi tiết</span>
          </button>
          <button type="button" class="btn-edit-attendance btn-secondary" data-date="${escapeHtml(date)}" title="Sửa buổi điểm danh" aria-label="Sửa buổi ${formattedDate}">
            <i class="fa-solid fa-pen-to-square" aria-hidden="true"></i><span>Sửa</span>
          </button>
          <button type="button" class="btn-delete-attendance" data-session-id="${escapeHtml(String(h.id || ''))}" data-class-id="${escapeHtml(String(classId))}" data-session-date="${escapeHtml(date)}" data-date="${formattedDate}" title="Xóa buổi điểm danh" aria-label="Xóa buổi ${formattedDate}">
            <i class="fa-solid fa-trash" aria-hidden="true"></i>
          </button>
        </div>
      </div>
      <div class="ap-att-session-detail" id="att-detail-${sid}" hidden></div>
    </div>
  `
}

function renderProAttendanceTabHTML(currentClass) {
  const history = cachedAttendanceHistory || []
  const uniqueMonths = (attendanceMonths.length > 0 ? attendanceMonths : [...new Set(history.map(h => (h.sessionDate || '').substring(0, 7)))].filter(Boolean)).sort().reverse()
  const today = vnTodayISO()
  const yesterday = shiftISODate(today, -1)
  if (!quickAttendanceDate || quickAttendanceDate > today) quickAttendanceDate = today
  const selectedDate = quickAttendanceDate
  const formatMonth = (mo) => {
    const [year, month] = mo.split('-')
    return `Tháng ${Number(month)}/${year}`
  }
  const fee = Number(currentClass.tuitionFee || 0)

  // Nhóm theo tháng (trong trang hiện tại) để dễ quét lại lịch sử.
  const groups = []
  history.forEach(h => {
    const key = (h.sessionDate || '').substring(0, 7)
    const last = groups[groups.length - 1]
    if (last && last.key === key) last.items.push(h)
    else groups.push({ key, items: [h] })
  })

  return `
    <div class="ap-att-layout">
      <article class="card ap-att-take-card" aria-labelledby="att-take-title">
        <div class="ap-att-take-head">
          <span class="ap-att-take-icon" aria-hidden="true"><i class="fa-solid fa-clipboard-user"></i></span>
          <div>
            <h2 class="ap-card-section-title" id="att-take-title">Điểm danh buổi học</h2>
            <p class="ap-att-sub">Chọn ngày rồi bấm điểm danh. Mặc định cả lớp có mặt — chỉ cần chạm vào học sinh vắng.</p>
          </div>
        </div>

        <div class="ap-att-take-row">
          <div class="ap-att-date-block">
            <label class="ap-att-date-label" for="attendance-quick-date">Ngày học</label>
            <div class="ap-att-date-controls">
              <input type="date" id="attendance-quick-date" class="form-input" value="${selectedDate}" max="${today}">
              <div class="ap-att-quick-dates" role="group" aria-label="Chọn nhanh ngày">
                <button type="button" class="ap-att-quick-date" data-att-quick-date="${today}" aria-pressed="${selectedDate === today}">Hôm nay</button>
                <button type="button" class="ap-att-quick-date" data-att-quick-date="${yesterday}" aria-pressed="${selectedDate === yesterday}">Hôm qua</button>
              </div>
            </div>
          </div>
          <div class="ap-att-day-status is-loading" id="attendance-day-status" aria-live="polite">
            <i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i><span>Đang kiểm tra ngày ${formatAttendanceDateLong(selectedDate)}…</span>
          </div>
          <button type="button" id="btn-open-attendance-modal" class="btn-primary ap-att-take-btn">
            <i class="fa-solid fa-clipboard-check" aria-hidden="true"></i><span id="attendance-take-label">Điểm danh</span>
          </button>
        </div>

        <div class="ap-att-take-meta">
          <span class="ap-att-meta-chip"><i class="fa-solid fa-coins" aria-hidden="true"></i> Học phí/buổi: <strong>${fee.toLocaleString('vi-VN')}đ</strong></span>
          <span class="ap-att-meta-chip"><i class="fa-solid fa-circle-info" aria-hidden="true"></i> Vắng không bị trừ học phí · HS tạm nghỉ/bị khoá không được tính</span>
        </div>
      </article>

      <article class="card ap-att-history-card" aria-labelledby="att-history-title">
        <div class="ap-att-history-head">
          <div>
            <h2 class="ap-card-section-title" id="att-history-title">Lịch sử điểm danh</h2>
            <p class="ap-att-sub">${attendanceTotal || 0} buổi${attendanceMonth !== 'all' ? ` trong ${formatMonth(attendanceMonth)}` : ''} · bấm “Chi tiết” để xem ai vắng</p>
          </div>
          ${uniqueMonths.length > 0 ? `
            <label class="ap-att-month-label">
              <span class="ap-sr-only">Lọc theo tháng</span>
              <select id="attendance-month-filter" class="form-input">
                <option value="all">Tất cả các tháng</option>
                ${uniqueMonths.map(mo => `<option value="${escapeHtml(mo)}" ${mo === attendanceMonth ? 'selected' : ''}>${formatMonth(mo)}</option>`).join('')}
              </select>
            </label>
          ` : ''}
        </div>

        <div id="attendance-history-tbody" class="ap-att-history-list">
          ${history.length === 0 ? `
            <div id="attendance-empty-row" class="ap-att-empty">
              <i class="fa-solid fa-calendar-xmark" aria-hidden="true"></i>
              <strong>Chưa có buổi điểm danh nào${attendanceMonth !== 'all' ? ' trong tháng này' : ''}</strong>
              <span>Buổi đầu tiên sẽ xuất hiện ở đây sau khi bạn lưu điểm danh.</span>
            </div>
          ` : groups.map(g => `
            <section class="ap-att-month-group" aria-label="${g.key ? formatMonth(g.key) : 'Không rõ tháng'}">
              <h3 class="ap-att-month-title">${g.key ? formatMonth(g.key) : 'Không rõ tháng'}</h3>
              ${g.items.map(h => renderProAttendanceSessionHTML(h, currentClass.id)).join('')}
            </section>
          `).join('')}
        </div>

        <div id="attendance-pagination" class="ap-att-pager"></div>
      </article>
    </div>
  `
}

function renderProTuitionTabHTML(currentClass) {
  const debtList = cachedDebtSummary || []
  const feePerSession = Number(currentClass.tuitionFee || 0)
  const fmt = (n) => (Number(n || 0)).toLocaleString('vi-VN')

  let totalAttended = 0, totalPaidSessions = 0, totalUnpaidSessions = 0, totalWaived = 0
  let totalPaidAmount = 0, totalDebt = 0, totalBalance = 0

  debtList.forEach(s => {
    totalAttended += (s.attendedSessions || 0)
    totalPaidSessions += (s.paidSessions || 0)
    totalUnpaidSessions += (s.unpaidSessions || 0)
    totalWaived += (s.waivedSessions || 0)
    totalPaidAmount += (s.paidAmount !== undefined ? s.paidAmount : ((s.paidSessions || 0) * feePerSession))
    totalDebt += (s.unpaidDebt || 0)
    totalBalance += (s.balance || 0)
  })
  const owingCount = debtList.filter(s => (s.unpaidDebt || 0) > 0).length

  const monthMap = new Map()
  debtList.forEach(s => {
    ;(s.sessions || []).forEach(sess => {
      if (!sess.isPresent || !sess.sessionDate) return
      const key = String(sess.sessionDate).slice(0, 7)
      if (!/^\d{4}-\d{2}$/.test(key)) return
      if (!monthMap.has(key)) monthMap.set(key, { sessions: 0, paid: 0, debt: 0, waived: 0 })
      const m = monthMap.get(key)
      m.sessions += 1
      if (sess.paymentStatus === 'waived') m.waived += 1
      else if (sess.isPaid) m.paid += Number(sess.feeAmount || 0)
      else m.debt += Number(sess.feeAmount || 0)
    })
  })
  const monthRows = Array.from(monthMap.entries()).sort((a, b) => b[0].localeCompare(a[0]))

  return `
    <div style="display:flex; flex-direction:column; gap:20px;">
      <!-- Toolbar thao tác nhanh -->
      <div class="card ap-tab-card" style="padding:16px 20px;">
        <div class="class-tab-toolbar ap-tab-toolbar" style="margin:0;">
          <div>
            <h2 class="ap-card-section-title" style="margin:0 0 4px 0;">
              <i class="fa-solid fa-money-bill-wave" style="color:var(--ap-ok);"></i> Quản lý Học phí & Công nợ
            </h2>
            <p style="margin:0; font-size:13px; color:var(--ap-muted); font-weight:600;">
              Mức học phí định mức: <strong>${fmt(feePerSession)} VND / buổi</strong>
            </p>
          </div>
          <div class="class-toolbar-actions ap-tuition-actions">
            <button type="button" id="btn-quick-edit-tuition" class="btn-secondary">
              <i class="fa-solid fa-pen"></i> Đổi mức học phí
            </button>
            <button type="button" id="btn-goto-ledger" class="btn-secondary">
              <i class="fa-solid fa-receipt"></i> Sổ giao dịch
            </button>
            <button type="button" id="btn-tuition-export" class="btn-secondary">
              <i class="fa-solid fa-file-excel"></i> Xuất Excel
            </button>
            <button type="button" id="btn-collect-all-class-tuition" class="btn-primary" style="${owingCount > 0 ? '' : 'display:none;'}">
              <i class="fa-solid fa-check-double"></i> Thu tất cả nợ
            </button>
          </div>
        </div>
      </div>

      <!-- 3 Summary KPI Cards -->
      <div class="ap-tuition-kpi-grid">
        <article class="ap-kpi-card">
          <div class="ap-kpi-header">
            <span class="ap-kpi-label">Buổi đã học</span>
            <span class="ap-kpi-icon blue"><i class="fa-regular fa-calendar-check"></i></span>
          </div>
          <strong class="ap-kpi-val">${totalAttended}</strong>
          <span class="ap-kpi-sub">${totalPaidSessions} đã đóng • ${totalUnpaidSessions} chưa đóng${totalWaived ? ` • ${totalWaived} miễn` : ''}</span>
        </article>

        <article class="ap-kpi-card">
          <div class="ap-kpi-header">
            <span class="ap-kpi-label">Đã thu</span>
            <span class="ap-kpi-icon ok"><i class="fa-solid fa-sack-dollar"></i></span>
          </div>
          <strong class="ap-kpi-val text-emerald">${fmt(totalPaidAmount)} đ</strong>
          <span class="ap-kpi-sub">Cộng dồn các buổi đã đóng</span>
        </article>

        <article class="ap-kpi-card">
          <div class="ap-kpi-header">
            <span class="ap-kpi-label">Số dư ví</span>
            <span class="ap-kpi-icon pink"><i class="fa-solid fa-wallet"></i></span>
          </div>
          <strong class="ap-kpi-val" style="color:var(--ap-accent2);">${fmt(totalBalance)} đ</strong>
          <span class="ap-kpi-sub">Tổng tiền HS đã nạp còn trong ví</span>
        </article>
      </div>

      <!-- Nợ & thu theo tháng -->
      <div class="card ap-tab-card">
        <h2 class="ap-card-section-title" style="margin-bottom:4px;">
          <i class="fa-solid fa-calendar-days" style="color:var(--ap-accent);"></i> Nợ & thu theo tháng
        </h2>
        <p style="font-size:13px; color:var(--ap-muted); margin:0 0 14px 0; font-weight:600;">Tổng hợp từ các buổi điểm danh có mặt, theo từng tháng học.</p>
        <div class="table-responsive ap-tab-table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th scope="col">Tháng</th>
                <th scope="col">Lượt học</th>
                <th scope="col">Đã thu</th>
                <th scope="col">Chưa thu (nợ)</th>
                <th scope="col">Được miễn</th>
              </tr>
            </thead>
            <tbody>
              ${monthRows.length === 0 ? `
                <tr><td colspan="5" style="text-align:center; padding:24px; color:var(--ap-muted);">Chưa có buổi điểm danh nào.</td></tr>
              ` : monthRows.map(([key, m]) => {
                const [yy, mm] = key.split('-')
                return `
                  <tr>
                    <td><strong>Tháng ${mm}/${yy}</strong></td>
                    <td>${m.sessions} lượt</td>
                    <td style="color:var(--ap-ok); font-weight:800;">${fmt(m.paid)} đ</td>
                    <td style="color:var(--ap-warn); font-weight:800;">${fmt(m.debt)} đ</td>
                    <td>${m.waived} buổi</td>
                  </tr>
                `
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Bảng công nợ từng học sinh -->
      <div class="card ap-tab-card">
        <h2 class="ap-card-section-title" style="margin-bottom:14px;">
          <i class="fa-solid fa-file-invoice-dollar" style="color:var(--ap-accent);"></i> Công nợ từng học sinh
        </h2>

        <div class="table-responsive ap-tab-table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th scope="col">Học sinh</th>
                <th scope="col">Đã học</th>
                <th scope="col">Số dư ví</th>
                <th scope="col">Đã đóng</th>
                <th scope="col">Chưa đóng</th>
                <th scope="col">Trạng thái</th>
                <th scope="col" style="text-align:center;">Thao tác</th>
              </tr>
            </thead>
            <tbody id="tuition-debt-tbody">
              ${debtList.length === 0 ? `
                <tr>
                  <td colspan="7" style="text-align:center; padding:48px 20px; color:var(--ap-muted);">
                    <i class="fa-solid fa-receipt" style="font-size:36px; color:var(--ap-line); display:block; margin-bottom:12px;"></i>
                    Chưa có dữ liệu học phí hoặc điểm danh cho lớp học này.
                  </td>
                </tr>
              ` : debtList.map(s => {
                const initials = s.fullName ? s.fullName.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() : 'HS'
                const hasDebt = (s.unpaidDebt || 0) > 0
                const paidMoney = s.paidAmount !== undefined ? s.paidAmount : ((s.paidSessions || 0) * feePerSession)

                return `
                  <tr id="debt-row-${s.studentId}">
                    <td>
                      <div class="student-info-cell">
                        <div class="avatar-circle">${initials}</div>
                        <div>
                          <strong style="color:var(--ap-ink); display:block; font-size:15px;">${escapeHtml(s.fullName)}</strong>
                          <span style="font-size:12px; color:var(--ap-muted);">${escapeHtml(s.username)}</span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <strong style="color:var(--ap-ink);">${s.attendedSessions || 0} buổi</strong>
                      ${(s.waivedSessions || 0) > 0 ? `<div style="font-size:11px; color:var(--ap-muted);">${s.waivedSessions} buổi miễn</div>` : ''}
                    </td>
                    <td>
                      <strong style="color:var(--ap-accent2);">${fmt(s.balance || 0)} đ</strong>
                    </td>
                    <td>
                      <strong style="color:var(--ap-ok);">${s.paidSessions || 0} buổi</strong>
                      <div style="font-size:12px; color:var(--ap-muted);">${fmt(paidMoney)} đ</div>
                    </td>
                    <td>
                      ${(s.unpaidSessions || 0) > 0 ? `
                        <strong style="color:var(--ap-warn);">${s.unpaidSessions} buổi</strong>
                        <div style="font-size:12px; color:var(--ap-warn); font-weight:700;">${fmt(s.unpaidDebt)} đ</div>
                      ` : `<span style="font-size:12px; color:var(--ap-muted);">—</span>`}
                    </td>
                    <td>
                      ${hasDebt ? `
                        <span class="badge badge-unpaid">
                          <i class="fa-solid fa-clock" style="font-size:9px;"></i> Nợ ${fmt(s.unpaidDebt)} đ
                        </span>
                      ` : `
                        <span class="badge badge-paid">
                          <i class="fa-solid fa-check" style="font-size:10px;"></i> Đủ
                        </span>
                      `}
                    </td>
                    <td style="text-align:center;">
                      <div style="display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap; justify-content:center;">
                        <button type="button" class="btn-add-balance-class-tab" data-id="${s.studentId}" title="Nạp tiền vào ví" aria-label="Nạp tiền cho ${escapeHtml(s.fullName)}" style="padding:6px 10px; font-size:12px; border-radius:8px; cursor:pointer; background:var(--ap-warn-soft); border:1px solid var(--ap-warn); color:var(--ap-warn); font-weight:700; display:inline-flex; align-items:center; gap:4px;">
                          <i class="fa-solid fa-wallet"></i> Nạp tiền
                        </button>
                        <button type="button" class="btn-edit-balance-class-tab btn-secondary" data-id="${s.studentId}" title="Sửa trực tiếp số dư ví" aria-label="Sửa số dư ${escapeHtml(s.fullName)}" style="padding:6px 10px; font-size:12px; border-radius:8px; cursor:pointer; font-weight:700; display:inline-flex; align-items:center; gap:4px;">
                          <i class="fa-solid fa-pen"></i> Sửa số dư
                        </button>
                        ${hasDebt ? `
                          <button type="button" class="btn-collect-student-tuition btn-primary" data-student-id="${s.studentId}" data-student-name="${escapeHtml(s.fullName)}" data-debt="${s.unpaidDebt}" style="padding:6px 12px; font-size:12px; border-radius:8px; cursor:pointer; width:auto; display:inline-flex; align-items:center; gap:4px; font-weight:700;">
                            <i class="fa-solid fa-check"></i> Thu nợ
                          </button>
                          <button type="button" class="btn-waive-student-tuition btn-secondary" data-student-id="${s.studentId}" data-student-name="${escapeHtml(s.fullName)}" style="padding:6px 12px; font-size:12px; border-radius:8px; cursor:pointer; font-weight:700; display:inline-flex; align-items:center; gap:4px;" title="Miễn toàn bộ nợ còn lại">
                            <i class="fa-solid fa-hand-holding-heart"></i> Miễn
                          </button>
                        ` : ''}
                        <button type="button" class="btn-view-student-sessions btn-secondary" data-student-id="${s.studentId}" data-student-name="${escapeHtml(s.fullName)}" style="padding:6px 12px; font-size:12px; border-radius:8px; cursor:pointer; font-weight:700; display:inline-flex; align-items:center; gap:4px;">
                          <i class="fa-solid fa-list-check"></i> Xem buổi
                        </button>
                        <a href="#student-details?studentId=${s.studentId}&classId=${currentClass.id}" class="btn-secondary" title="Mở lịch học cá nhân của học sinh" aria-label="Lịch học của ${escapeHtml(s.fullName)}" style="padding:6px 10px; font-size:12px; border-radius:8px; text-decoration:none; display:inline-flex; align-items:center; gap:4px; font-weight:700;">
                          <i class="fa-regular fa-calendar-check" style="color:var(--ap-accent);"></i> Lịch học
                        </a>
                      </div>
                    </td>
                  </tr>
                `
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `
}

function renderProHomeworkTabHTML(currentClass) {
  const homeworks = cachedHomeworks || []

  return `
    <div class="card ap-tab-card">
      <div class="class-tab-toolbar ap-tab-toolbar">
        <div>
          <h2 class="ap-card-section-title" style="margin:0 0 4px 0;">
            <i class="fa-solid fa-book-open" style="color:var(--ap-accent);"></i> Danh sách Bài tập & Bài thi
          </h2>
          <p style="font-size:13px; color:var(--ap-muted); margin:0; font-weight:600;">
            Các bài tập, bài thi trắc nghiệm và tự luận được phân bổ cho lớp học này.
          </p>
        </div>
        <div class="class-toolbar-actions ap-homework-actions">
          <button type="button" id="btn-generate-practice" class="btn-secondary ap-btn-ai-spark" title="Tự sinh đề luyện tập từ các chương cả lớp đang yếu">
            <i class="fa-solid fa-wand-magic-sparkles"></i> Tạo đề luyện bù
          </button>
          <a href="#create-homework" class="btn-primary" style="text-decoration:none;">
            <i class="fa-solid fa-plus"></i> Tạo bài tập mới
          </a>
        </div>
      </div>

      <div class="table-responsive ap-tab-table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th scope="col">Tiêu đề bài tập</th>
              <th scope="col">Loại bài</th>
              <th scope="col">Đã nộp / Được giao</th>
              <th scope="col">Hạn nộp</th>
              <th scope="col">Trạng thái</th>
              <th scope="col" style="text-align:center;">Thao tác</th>
            </tr>
          </thead>
          <tbody id="class-homeworks-tbody">
            ${homeworkLoadError ? `
              <tr><td colspan="6" style="text-align:center;padding:32px;color:var(--ap-warn);">
                ${escapeHtml(homeworkLoadError)} <button type="button" id="btn-retry-class-homeworks" class="btn-secondary" style="width:auto;margin-left:8px;">Thử lại</button>
              </td></tr>
            ` : cachedHomeworks === null ? `
              <tr><td colspan="6" style="text-align:center;padding:32px;color:var(--ap-muted);">Đang tải danh sách và tiến độ nộp bài...</td></tr>
            ` : homeworks.length === 0 ? `
              <tr>
                <td colspan="6" style="text-align:center; padding:48px 20px; color:var(--ap-muted);">
                  <i class="fa-solid fa-folder-open" style="font-size:36px; color:var(--ap-line); display:block; margin-bottom:12px;"></i>
                  Lớp học này chưa có bài tập nào. Hãy tạo bài tập mới để giao cho học sinh.
                </td>
              </tr>
            ` : homeworks.map(hw => {
              const isExam = hw.type === 'EXAM'
              const status = getHomeworkDisplayStatus(hw)
              const isOverdue = status.label === 'Quá hạn'

              return `
                <tr>
                  <td>
                    <strong style="color:var(--ap-ink); display:block; font-size:15px;">${escapeHtml(hw.title)}</strong>
                    <div style="font-size:12px; color:var(--ap-muted);">Thời lượng: ${hw.durationMinutes || 45} phút | Điểm tối đa: ${hw.maxScore || 10}</div>
                  </td>
                  <td>
                    <span class="badge ${isExam ? 'badge-paused' : 'badge-present'}">
                      ${isExam ? '<i class="fa-solid fa-stopwatch"></i> Bài thi' : '<i class="fa-solid fa-feather-pointed"></i> Luyện tập'}
                    </span>
                  </td>
                  <td style="color:var(--ap-ink); font-size:13px; font-weight:800;" title="Số học sinh trong lớp đã nộp ít nhất một lần / số học sinh được giao bài">
                    ${formatHomeworkProgress(hw.progress)}
                  </td>
                  <td>
                    ${hw.deadline ? `
                      <span class="badge ${isOverdue ? 'badge-absent' : 'badge-unpaid'}">
                        <i class="fa-regular fa-clock"></i> ${new Date(hw.deadline).toLocaleString('vi-VN')}
                      </span>
                    ` : '<span style="color:var(--ap-muted); font-size:12px;">Không có hạn</span>'}
                  </td>
                  <td>
                    <span class="badge ${status.badge}">
                      <i class="fa-solid fa-circle" style="font-size:6px;"></i> ${status.label}
                    </span>
                  </td>
                  <td style="text-align:center;">
                    <div style="display:inline-flex; align-items:center; gap:6px;">
                      <button type="button" class="btn-primary btn-class-homework-results" data-homework-id="${hw.id}" title="Xem lịch sử và tiến độ nộp riêng bài này" aria-label="Xem tiến độ ${escapeHtml(hw.title)}" style="padding:6px 12px; font-size:12px; display:inline-flex; align-items:center; gap:4px; width:auto;">
                        <i class="fa-solid fa-square-poll-vertical"></i> Kết quả
                      </button>
                      <button type="button" class="btn-secondary btn-class-homework-preview" data-homework-id="${hw.id}" title="Xem trước nội dung đề" aria-label="Xem trước đề ${escapeHtml(hw.title)}" style="padding:6px 10px; font-size:12px; border-radius:8px; cursor:pointer; display:inline-flex; align-items:center; gap:4px; width:auto;">
                        <i class="fa-regular fa-eye"></i> Xem đề
                      </button>
                      ${(hw.pdfPath && hw.pdfPath !== 'Homework_Attachment.pdf' && hw.pdfPath !== 'INTERACTIVE' && canViewHomeworkPdf(state.user?.role, hw)) ? `
                      <button type="button" class="btn-secondary btn-class-homework-download" data-homework-id="${hw.id}" title="Tải file PDF đề bài" aria-label="Tải file PDF ${escapeHtml(hw.title)}" style="padding:6px 10px; font-size:12px; border-radius:8px; cursor:pointer; display:inline-flex; align-items:center; gap:4px; width:auto;">
                        <i class="fa-solid fa-file-pdf" style="color:var(--ap-warn);"></i> Tải PDF
                      </button>` : ''}
                    </div>
                  </td>
                </tr>
              `
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `
}

function renderProSettingsTabHTML(currentClass) {
  return `
    <div class="ap-settings-grid">
      <!-- Cột Trái: Thông tin lớp học -->
      <div class="ap-settings-left-col">
        <div class="card ap-tab-card">
          <h2 class="ap-card-section-title" style="margin-bottom:16px;">
            <i class="fa-solid fa-sliders" style="color:var(--ap-accent);"></i> Cấu hình thông tin lớp học
          </h2>
          <form id="form-update-class-settings" onsubmit="return false;" class="ap-settings-form">
            <label class="ap-field-label">
              <span>Tên lớp học <strong style="color:var(--ap-accent2);">*</strong></span>
              <input type="text" id="setting-class-name" class="form-input" value="${escapeHtml(currentClass.name)}" required>
            </label>

            <label class="ap-field-label">
              <span>Học phí (VND/Buổi) <strong style="color:var(--ap-accent2);">*</strong></span>
              <input type="number" id="setting-class-tuition" class="form-input" min="0" value="${Number(currentClass.tuitionFee || 0)}" required>
            </label>

            <label class="ap-field-label">
              <span>Mô tả ngắn</span>
              <textarea id="setting-class-description" class="form-input" rows="4">${escapeHtml(currentClass.description || '')}</textarea>
            </label>

            <div style="display:flex; justify-content:flex-end; margin-top:8px;">
              <button type="submit" id="btn-save-class-settings" class="btn-primary">
                <i class="fa-solid fa-floppy-disk"></i> Lưu thay đổi
              </button>
            </div>
          </form>
        </div>
        ${renderClassPublicIntroCard(currentClass)}
      </div>

      <!-- Cột Phải: Bot Telegram & Vùng nguy hiểm -->
      <div class="ap-settings-right-col">
        <!-- Bot Telegram -->
        <div class="card ap-tab-card" id="telegram-config-card">
          <h2 class="ap-card-section-title" style="margin-bottom:12px;">
            <i class="fa-brands fa-telegram" style="color:var(--ap-blue);"></i> Bot Telegram của lớp
          </h2>
          <div id="telegram-config-body">
            <div style="color:var(--ap-muted); font-size:14px; font-weight:600;">Đang tải cấu hình Telegram...</div>
          </div>
        </div>
        ${renderZaloCards(true)}

        <!-- Danger Zone -->
        <div class="card ap-tab-card ap-danger-zone-card">
          <h2 class="ap-card-section-title text-warn" style="margin-bottom:8px;">
            <i class="fa-solid fa-triangle-exclamation"></i> Vùng nguy hiểm (Danger Zone)
          </h2>
          <p style="font-size:13px; color:var(--ap-muted); margin:0 0 16px 0; font-weight:600;">
            Lưu trữ để ẩn lớp khỏi danh sách đang mở, dữ liệu điểm danh và học phí vẫn được giữ. Xoá vĩnh viễn không thể hoàn tác.
          </p>
          <div style="display:flex; gap:12px; flex-wrap:wrap;">
            <button type="button" id="btn-archive-class" class="btn-secondary">
              <i class="fa-solid fa-box-archive"></i> ${currentClass.is_archived ? 'Hủy lưu trữ lớp' : 'Lưu trữ lớp học'}
            </button>
            <button type="button" id="btn-delete-class-permanent" class="ap-btn-danger">
              <i class="fa-solid fa-trash"></i> Xóa vĩnh viễn
            </button>
          </div>
        </div>
      </div>
    </div>
  `
}

// =========================================================
// TAB 1: HỌC SINH (STUDENTS)
// =========================================================
function renderStudentsTabHTML(currentClass, classStudents) {
  const studentsToRender = cachedClassStudents.length > 0 ? cachedClassStudents : classStudents

  // Filter students based on search and status
  const filtered = studentsToRender.filter(s => {
    const matchSearch = !studentSearchQuery || 
      (s.fullName && s.fullName.toLowerCase().includes(studentSearchQuery.toLowerCase())) ||
      (s.username && s.username.toLowerCase().includes(studentSearchQuery.toLowerCase())) ||
      (s.studentCode && s.studentCode.toLowerCase().includes(studentSearchQuery.toLowerCase()))
    
    const status = s.status || 'ACTIVE'
    const matchStatus = studentStatusFilter === 'ALL' || status === studentStatusFilter

    return matchSearch && matchStatus
  })

  return `
    <div class="card" style="padding:24px; border-radius:16px;">
      <!-- Toolbar -->
      <div class="class-tab-toolbar">
        <div class="class-toolbar-filters">
          <!-- Search input -->
          <div class="search-box" style="flex:1; min-width:220px; position:relative;">
            <i class="fa-solid fa-magnifying-glass" style="position:absolute; left:14px; top:12px; color:#94a3b8;"></i>
            <input type="text" id="tab-student-search-input" placeholder="Tìm theo tên, mã HS, tên đăng nhập..." value="${escapeHtml(studentSearchQuery)}" style="width:100%; padding:10px 14px 10px 38px; border:1px solid #cbd5e1; border-radius:10px; font-size:13px; outline:none; background:#ffffff;">
          </div>
          <!-- Status Filter -->
          <select id="tab-student-status-filter" class="class-filter-select">
            <option value="ALL" ${studentStatusFilter === 'ALL' ? 'selected' : ''}>Tất cả trạng thái</option>
            <option value="ACTIVE" ${studentStatusFilter === 'ACTIVE' ? 'selected' : ''}>Đang học</option>
            <option value="PAUSED" ${studentStatusFilter === 'PAUSED' ? 'selected' : ''}>Tạm nghỉ</option>
          </select>
        </div>
        <div class="class-toolbar-actions">
          <button id="btn-add-student-to-class" class="btn-primary" style="padding:10px 20px; font-size:13px; font-weight:700; width:auto; border-radius:10px; display:inline-flex; align-items:center; gap:8px;">
            <i class="fa-solid fa-user-plus"></i> Thêm học sinh vào lớp
          </button>
        </div>
      </div>

      <!-- Table -->
      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th>Học sinh</th>
              <th>Mã học sinh</th>
              <th>Trạng thái</th>
              <th>Chuyên cần</th>
              <th style="text-align:center;">Thao tác</th>
            </tr>
          </thead>
          <tbody id="class-students-tbody">
            ${filtered.length === 0 ? `
              <tr>
                <td colspan="5" style="text-align:center; padding:48px 20px; color:#64748b;">
                  <i class="fa-solid fa-users-slash" style="font-size:36px; color:#cbd5e1; display:block; margin-bottom:12px;"></i>
                  ${studentSearchQuery || studentStatusFilter !== 'ALL' ? 'Không tìm thấy học sinh nào khớp với bộ lọc.' : 'Chưa có học sinh nào trong lớp này.'}
                </td>
              </tr>
            ` : filtered.map(s => {
              const initials = s.fullName ? s.fullName.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() : 'HS'
              const isActive = (s.status || 'ACTIVE') === 'ACTIVE'
              const attendanceRate = s.attendanceRate !== undefined ? s.attendanceRate : 100
              
              return `
                <tr id="student-row-${s.id}">
                  <td>
                    <div class="student-info-cell">
                      <div class="avatar-circle" style="background:#eff6ff; color:#0066cc; font-weight:800;">${initials}</div>
                      <div>
                        <div style="font-weight:700; color:#0f172a;">${escapeHtml(s.fullName)}</div>
                        <div style="font-size:12px; color:#64748b;">${escapeHtml(s.username)}</div>
                      </div>
                    </div>
                  </td>
                  <td style="font-family:monospace; font-weight:600; color:#334155;">${escapeHtml(s.studentCode || 'N/A')}</td>
                  <td>
                    <button class="btn-toggle-student-status badge ${isActive ? 'badge-present' : 'badge-paused'}" data-student-id="${s.id}" data-current-status="${isActive ? 'ACTIVE' : 'PAUSED'}" title="Nhấn để đổi trạng thái" style="border:none; cursor:pointer;">
                      <i class="fa-solid fa-circle" style="font-size:6px;"></i> ${isActive ? 'Đang học' : 'Tạm nghỉ'}
                    </button>
                  </td>
                  <td>
                    ${s.attendedSessions !== undefined ? `<div style="font-size:13px; font-weight:600; color:#334155; margin-top:3px;"><i class="fa-regular fa-calendar-check" style="color:#0066cc;"></i> ${s.attendedSessions} buổi đã học <span style="color:#94a3b8; font-weight:500;">(${attendanceRate}%)</span></div>` : '<div style="font-size:13px; font-weight:600; color:#94a3b8;">Chưa điểm danh</div>'}
                    <div style="font-size:11px; color:#94a3b8; margin-top:2px;">Chi tiết học phí xem ở tab Học phí</div>
                  </td>
                  <td style="text-align:center;">
                    <div style="display:inline-flex; align-items:center; justify-content:center; gap:8px;">
                      <a href="#student-details?studentId=${s.id || s.studentId}&classId=${currentClass.id}" class="btn-secondary" title="Xem chi tiết học tập & lịch học" style="padding:6px 12px; font-size:12px; text-decoration:none; display:inline-flex; align-items:center; gap:6px; border-radius:8px;">
                        <i class="fa-solid fa-calendar-day" style="color:#0066cc;"></i> Chi tiết
                      </a>
                      <button class="btn-remove-from-class" data-student-id="${s.id || s.studentId}" data-student-name="${escapeHtml(s.fullName)}" title="Xóa khỏi lớp học" style="padding:6px 10px; font-size:12px; border-radius:8px; cursor:pointer; background:#fee2e2; border:1px solid #fecaca; color:#b91c1c; font-weight:600; display:inline-flex; align-items:center; gap:4px;">
                        <i class="fa-solid fa-user-minus"></i> Xóa
                      </button>
                    </div>
                  </td>
                </tr>
              `
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `
}

// =========================================================
// TAB 2: ĐIỂM DANH (ATTENDANCE)
// =========================================================
function renderAttendanceTabHTML(currentClass) {
  const history = cachedAttendanceHistory || []

  // Extract unique months (YYYY-MM): ưu tiên danh sách server trả về
  const uniqueMonths = (attendanceMonths.length > 0 ? attendanceMonths : [...new Set(history.map(h => (h.sessionDate || '').substring(0, 7)))].filter(Boolean)).sort().reverse()
  
  // Format month function
  const formatMonth = (m) => {
    const [year, month] = m.split('-')
    return `Tháng ${month}/${year}`
  }

  return `
    <div class="card" style="padding:24px; border-radius:16px;">
      <!-- Action Header -->
      <div class="class-tab-toolbar">
        <div>
          <h2 style="font-family:var(--font-heading); font-size:18px; font-weight:700; color:#0f172a; margin:0 0 4px 0;">
            <i class="fa-solid fa-clipboard-user" style="color:#0066cc;"></i> Quản lý Điểm danh
          </h2>
          <p style="font-size:13px; color:#64748b; margin:0;">
            Điểm danh học sinh từng buổi học. Mỗi học sinh có mặt sẽ tự động phát sinh học phí buổi đó.
          </p>
        </div>
        <div class="class-toolbar-actions" style="display:flex; align-items:center; gap:12px;">
          ${uniqueMonths.length > 0 ? `
            <select id="attendance-month-filter" class="form-input" style="width:auto; min-width:140px; font-size:13px; font-weight:600; padding:8px 12px; border-radius:8px; border:1px solid #cbd5e1; outline:none; cursor:pointer;">
              <option value="all">Tất cả các tháng</option>
              ${uniqueMonths.map(m => `<option value="${m}" ${m === attendanceMonth ? 'selected' : ''}>${formatMonth(m)}</option>`).join('')}
            </select>
          ` : ''}
          <button id="btn-open-attendance-modal" class="btn-primary" style="padding:10px 22px; font-size:14px; font-weight:700; width:auto; border-radius:10px; background:#10b981; border-color:#10b981; box-shadow:0 4px 12px rgba(16,185,129,0.25); display:inline-flex; align-items:center; gap:8px;">
            <i class="fa-solid fa-clipboard-check"></i> Điểm danh hôm nay
          </button>
        </div>
      </div>

      <!-- Attendance History Table -->
      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th>Ngày học</th>
              <th>Sĩ số có mặt</th>
              <th>Tỷ lệ chuyên cần</th>
              <th>Học phí phát sinh</th>
              <th>Ghi chú buổi học</th>
              <th style="text-align:center;">Thao tác</th>
            </tr>
          </thead>
          <tbody id="attendance-history-tbody">
            ${history.length === 0 ? `
              <tr>
                <td colspan="6" style="text-align:center; padding:48px 20px; color:#64748b;">
                  <i class="fa-solid fa-calendar-xmark" style="font-size:36px; color:#cbd5e1; display:block; margin-bottom:12px;"></i>
                  Lớp học này chưa có buổi điểm danh nào. Nhấn <strong>"Điểm danh hôm nay"</strong> để bắt đầu.
                </td>
              </tr>
            ` : history.map(h => {
              const [y, m, d] = (h.sessionDate || '').split('-')
              const formattedDate = d && m && y ? `${d}/${m}/${y}` : h.sessionDate
              const rate = h.attendanceRate !== undefined ? h.attendanceRate : (h.totalCount > 0 ? Math.round((h.presentCount / h.totalCount) * 100) : 0)
              
              return `
                <tr id="session-row-${h.id}" class="attendance-row" data-month="${(h.sessionDate || '').substring(0, 7)}">
                  <td>
                    <div style="font-weight:700; color:#0f172a; display:inline-flex; align-items:center; gap:8px;">
                      <i class="fa-regular fa-calendar" style="color:#0066cc;"></i> ${formattedDate}
                    </div>
                  </td>
                  <td>
                    <span class="badge ${h.presentCount > 0 ? 'badge-present' : 'badge-absent'}">
                      <i class="fa-solid fa-user-check" style="font-size:11px;"></i> ${h.presentCount}/${h.totalCount} học sinh
                    </span>
                  </td>
                  <td>
                    <div style="display:flex; align-items:center; gap:8px;">
                      <div class="progress-bar-bg" style="width:60px; height:6px; background:#e2e8f0; border-radius:3px; overflow:hidden;">
                        <div class="progress-bar-fill" style="width:${rate}%; height:100%; background:${rate >= 80 ? '#10b981' : '#f59e0b'};"></div>
                      </div>
                      <span style="font-size:12px; font-weight:700; color:#334155;">${rate}%</span>
                    </div>
                  </td>
                  <td>
                    <strong style="color:#10b981; font-size:13px;">
                      ${(Number(h.totalFee || (h.presentCount * (h.feePerSession || 0)))).toLocaleString('vi-VN')} VND
                    </strong>
                    <div style="font-size:11px; color:#64748b;">${(Number(h.feePerSession || 0)).toLocaleString('vi-VN')} đ/buổi</div>
                  </td>
                  <td style="max-width:240px; color:#64748b; font-size:13px;">
                    ${h.note ? escapeHtml(h.note) : '<span style="color:#cbd5e1; font-style:italic;">Không có ghi chú</span>'}
                  </td>
                  <td style="text-align:center;">
                    <div style="display:inline-flex; align-items:center; gap:8px;">
                      <button class="btn-edit-attendance btn-secondary" data-date="${h.sessionDate}" style="padding:6px 12px; font-size:12px; border-radius:8px; cursor:pointer; font-weight:600; display:inline-flex; align-items:center; gap:6px;">
                        <i class="fa-solid fa-pen-to-square" style="color:#0066cc;"></i> Xem / Sửa
                      </button>
                      <button class="btn-delete-attendance" data-session-id="${h.id}" data-class-id="${currentClass.id}" data-session-date="${h.sessionDate}" data-date="${formattedDate}" style="padding:6px 10px; font-size:12px; border-radius:8px; cursor:pointer; background:#fee2e2; border:1px solid #fecaca; color:#b91c1c; font-weight:600; display:inline-flex; align-items:center; gap:4px;">
                        <i class="fa-solid fa-trash"></i>
                      </button>
                    </div>
                  </td>
                </tr>
              `
            }).join('')}
          </tbody>
        </table>
      </div>

      <!-- Pagination -->
      <div id="attendance-pagination" style="display:flex; align-items:center; justify-content:space-between; margin-top:14px; flex-wrap:wrap; gap:10px;">
      </div>
    </div>
  `
}

// =========================================================
// TAB 3: HỌC PHÍ (TUITION & CÔNG NỢ)
// =========================================================
function renderTuitionTabHTML(currentClass) {
  const debtList = cachedDebtSummary || []
  const feePerSession = Number(currentClass.tuitionFee || 0)
  const fmt = (n) => (Number(n || 0)).toLocaleString('vi-VN')

  // ---- Tổng hợp toàn lớp ----
  let totalAttended = 0, totalPaidSessions = 0, totalUnpaidSessions = 0, totalWaived = 0
  let totalPaidAmount = 0, totalDebt = 0, totalBalance = 0
  debtList.forEach(s => {
    totalAttended += (s.attendedSessions || 0)
    totalPaidSessions += (s.paidSessions || 0)
    totalUnpaidSessions += (s.unpaidSessions || 0)
    totalWaived += (s.waivedSessions || 0)
    totalPaidAmount += (s.paidAmount !== undefined ? s.paidAmount : ((s.paidSessions || 0) * feePerSession))
    totalDebt += (s.unpaidDebt || 0)
    totalBalance += (s.balance || 0)
  })
  const owingCount = debtList.filter(s => (s.unpaidDebt || 0) > 0).length

  // ---- Nợ theo tháng: gom các buổi có mặt theo YYYY-MM ----
  const monthMap = new Map()
  debtList.forEach(s => {
    ;(s.sessions || []).forEach(sess => {
      if (!sess.isPresent || !sess.sessionDate) return
      const key = String(sess.sessionDate).slice(0, 7)
      if (!/^\d{4}-\d{2}$/.test(key)) return
      if (!monthMap.has(key)) monthMap.set(key, { sessions: 0, paid: 0, debt: 0, waived: 0 })
      const m = monthMap.get(key)
      m.sessions += 1
      if (sess.paymentStatus === 'waived') m.waived += 1
      else if (sess.isPaid) m.paid += Number(sess.feeAmount || 0)
      else m.debt += Number(sess.feeAmount || 0)
    })
  })
  const monthRows = Array.from(monthMap.entries()).sort((a, b) => b[0].localeCompare(a[0]))

  const summaryCard = (label, value, sub, color, bg, border, icon) => `
    <div class="card" style="margin:0; padding:16px 18px; border-radius:16px; border:1px solid ${border}; background:${bg};">
      <div style="display:flex; align-items:center; gap:8px; font-size:12px; font-weight:700; color:${color}; text-transform:uppercase;">
        <i class="${icon}"></i> ${label}
      </div>
      <div style="font-size:22px; font-weight:800; color:#0f172a; font-family:var(--font-heading); margin-top:6px;">${value}</div>
      <div style="font-size:12px; color:#64748b; margin-top:2px;">${sub}</div>
    </div>
  `

  return `
    <div style="display:flex; flex-direction:column; gap:24px;">
      <!-- Overview: tổng quan học phí (bỏ các số đã có ở header/KPI: mức phí/buổi, tổng HS, còn nợ tổng) -->
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:16px;">
        ${summaryCard('Buổi đã học', totalAttended, `${totalPaidSessions} đã đóng • ${totalUnpaidSessions} chưa đóng${totalWaived ? ` • ${totalWaived} miễn` : ''}`, '#0f172a', '#f8fafc', '#e2e8f0', 'fa-regular fa-calendar-check')}
        ${summaryCard('Đã thu', fmt(totalPaidAmount) + ' đ', 'Cộng dồn các buổi đã đóng', '#15803d', '#f0fdf4', '#bbf7d0', 'fa-solid fa-sack-dollar')}
        ${summaryCard('Số dư ví', fmt(totalBalance) + ' đ', 'Tổng tiền HS đã nạp còn lại trong ví', '#7c3aed', '#faf5ff', '#e9d5ff', 'fa-solid fa-wallet')}
      </div>

      <!-- Nợ theo tháng -->
      <div class="card" style="padding:24px; border-radius:16px;">
        <h2 style="font-family:var(--font-heading); font-size:16px; font-weight:700; color:#0f172a; margin:0 0 4px 0;">
          <i class="fa-solid fa-calendar-days" style="color:#0066cc;"></i> Nợ & thu theo tháng
        </h2>
        <div style="font-size:12px; color:#64748b; margin-bottom:14px;">Tổng hợp từ các buổi điểm danh có mặt, theo tháng học.</div>
        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr>
                <th>Tháng</th>
                <th>Lượt học</th>
                <th>Đã thu</th>
                <th>Chưa thu (nợ)</th>
                <th>Được miễn</th>
              </tr>
            </thead>
            <tbody>
              ${monthRows.length === 0 ? `
                <tr><td colspan="5" style="text-align:center; padding:24px; color:#64748b;">Chưa có buổi điểm danh nào.</td></tr>
              ` : monthRows.map(([key, m]) => {
                const [yy, mm] = key.split('-')
                return `
                  <tr>
                    <td style="font-weight:700;">Tháng ${mm}/${yy}</td>
                    <td>${m.sessions} lượt</td>
                    <td style="color:#15803d; font-weight:700;">${fmt(m.paid)} đ</td>
                    <td style="color:#b45309; font-weight:700;">${fmt(m.debt)} đ</td>
                    <td>${m.waived} buổi</td>
                  </tr>
                `
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Debt Table by Student -->
      <div class="card" style="padding:24px; border-radius:16px;">
        <div class="class-tab-toolbar">
          <h2 style="font-family:var(--font-heading); font-size:18px; font-weight:700; color:#0f172a; margin:0;">
            <i class="fa-solid fa-file-invoice-dollar" style="color:#0066cc;"></i> Công nợ từng học sinh
          </h2>
          <div class="class-toolbar-actions">
            <button id="btn-quick-edit-tuition" class="btn-secondary" style="padding:8px 16px; font-size:13px; font-weight:600; border-radius:10px; cursor:pointer; display:inline-flex; align-items:center; gap:6px;" title="Đổi mức học phí/buổi của lớp (${fmt(feePerSession)} VND)">
              <i class="fa-solid fa-pen"></i> Đổi mức học phí
            </button>
            <button id="btn-goto-ledger" class="btn-secondary" style="padding:8px 16px; font-size:13px; font-weight:600; border-radius:10px; cursor:pointer; display:inline-flex; align-items:center; gap:6px;">
              <i class="fa-solid fa-receipt"></i> Sổ giao dịch
            </button>
            <button id="btn-tuition-export" class="btn-secondary" style="padding:8px 16px; font-size:13px; font-weight:600; border-radius:10px; cursor:pointer; display:inline-flex; align-items:center; gap:6px;">
              <i class="fa-solid fa-file-excel"></i> Xuất Excel
            </button>
            ${owingCount > 0 ? `
              <button id="btn-collect-all-class-tuition" class="btn-primary" style="padding:8px 18px; font-size:13px; font-weight:700; border-radius:10px; width:auto; background:#10b981; border-color:#10b981; display:inline-flex; align-items:center; gap:6px;">
                <i class="fa-solid fa-check-double"></i> Thu tất cả nợ
              </button>
            ` : ''}
          </div>
        </div>

        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr>
                <th>Học sinh</th>
                <th>Đã học</th>
                <th>Số dư ví</th>
                <th>Đã đóng</th>
                <th>Chưa đóng</th>
                <th>Trạng thái</th>
                <th style="text-align:center;">Thao tác</th>
              </tr>
            </thead>
            <tbody id="tuition-debt-tbody">
              ${debtList.length === 0 ? `
                <tr>
                  <td colspan="7" style="text-align:center; padding:48px 20px; color:#64748b;">
                    <i class="fa-solid fa-receipt" style="font-size:36px; color:#cbd5e1; display:block; margin-bottom:12px;"></i>
                    Chưa có dữ liệu học phí hoặc điểm danh cho lớp học này.
                  </td>
                </tr>
              ` : debtList.map(s => {
                const initials = s.fullName ? s.fullName.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() : 'HS'
                const hasDebt = (s.unpaidDebt || 0) > 0
                const paidMoney = s.paidAmount !== undefined ? s.paidAmount : ((s.paidSessions || 0) * feePerSession)

                return `
                  <tr id="debt-row-${s.studentId}">
                    <td>
                      <div class="student-info-cell">
                        <div class="avatar-circle" style="background:#eff6ff; color:#0066cc; font-weight:800;">${initials}</div>
                        <div>
                          <div style="font-weight:700; color:#0f172a;">${escapeHtml(s.fullName)}</div>
                          <div style="font-size:12px; color:#64748b;">${escapeHtml(s.username)}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div style="font-weight:700; color:#0f172a;">${s.attendedSessions || 0} buổi</div>
                      ${(s.waivedSessions || 0) > 0 ? `<div style="font-size:11px; color:#64748b;">${s.waivedSessions} buổi miễn</div>` : ''}
                    </td>
                    <td>
                      <div style="font-weight:700; color:#7c3aed;">${fmt(s.balance || 0)} đ</div>
                    </td>
                    <td>
                      <div style="font-weight:600; color:#15803d;">${s.paidSessions || 0} buổi</div>
                      <div style="font-size:12px; color:#64748b;">${fmt(paidMoney)} đ</div>
                    </td>
                    <td>
                      ${(s.unpaidSessions || 0) > 0 ? `
                        <div style="font-weight:700; color:#b45309;">${s.unpaidSessions} buổi</div>
                        <div style="font-size:12px; color:#b45309;">${fmt(s.unpaidDebt)} đ</div>
                      ` : `<span style="font-size:12px; color:#94a3b8;">—</span>`}
                    </td>
                    <td>
                      ${hasDebt ? `
                        <span class="badge badge-unpaid">
                          <i class="fa-solid fa-clock" style="font-size:9px;"></i> Nợ ${fmt(s.unpaidDebt)} đ
                        </span>
                      ` : `
                        <span class="badge badge-paid">
                          <i class="fa-solid fa-check" style="font-size:10px;"></i> Đủ
                        </span>
                      `}
                    </td>
                    <td style="text-align:center;">
                      <div style="display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap; justify-content:center;">
                        <button class="btn-add-balance-class-tab" data-id="${s.studentId}" title="Nạp tiền vào ví" style="padding:6px 10px; font-size:12px; border-radius:8px; cursor:pointer; background:#fff7ed; border:1px solid #ffedd5; color:#f59e0b; font-weight:600; display:inline-flex; align-items:center; gap:4px;">
                          <i class="fa-solid fa-wallet"></i> Nạp tiền
                        </button>
                        <button class="btn-edit-balance-class-tab" data-id="${s.studentId}" title="Sửa trực tiếp số dư ví" style="padding:6px 10px; font-size:12px; border-radius:8px; cursor:pointer; background:#f8fafc; border:1px solid #cbd5e1; color:#475569; font-weight:600; display:inline-flex; align-items:center; gap:4px;">
                          <i class="fa-solid fa-pen"></i> Sửa số dư
                        </button>
                        ${hasDebt ? `
                          <button class="btn-collect-student-tuition btn-primary" data-student-id="${s.studentId}" data-student-name="${escapeHtml(s.fullName)}" data-debt="${s.unpaidDebt}" style="padding:6px 12px; font-size:12px; border-radius:8px; cursor:pointer; width:auto; background:#10b981; border-color:#10b981; display:inline-flex; align-items:center; gap:4px; font-weight:600;">
                            <i class="fa-solid fa-check"></i> Thu nợ
                          </button>
                          <button class="btn-waive-student-tuition btn-secondary" data-student-id="${s.studentId}" data-student-name="${escapeHtml(s.fullName)}" style="padding:6px 12px; font-size:12px; border-radius:8px; cursor:pointer; font-weight:600; display:inline-flex; align-items:center; gap:4px;" title="Miễn toàn bộ nợ còn lại">
                            <i class="fa-solid fa-hand-holding-heart"></i> Miễn
                          </button>
                        ` : ''}
                        <button class="btn-view-student-sessions btn-secondary" data-student-id="${s.studentId}" data-student-name="${escapeHtml(s.fullName)}" style="padding:6px 12px; font-size:12px; border-radius:8px; cursor:pointer; font-weight:600; display:inline-flex; align-items:center; gap:4px;">
                          <i class="fa-solid fa-list-check"></i> Xem buổi
                        </button>
                        <a href="#student-details?studentId=${s.studentId}&classId=${currentClass.id}" class="btn-secondary" title="Mở lịch học cá nhân của học sinh" style="padding:6px 10px; font-size:12px; border-radius:8px; text-decoration:none; display:inline-flex; align-items:center; gap:4px; font-weight:600;">
                          <i class="fa-regular fa-calendar-check" style="color:#0066cc;"></i> Lịch học
                        </a>
                      </div>
                    </td>
                  </tr>
                `
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `
}

// =========================================================
// TAB 4: BÀI TẬP (HOMEWORKS & ASSIGNMENTS)
// =========================================================
function renderHomeworkTabHTML(currentClass) {
  const homeworks = cachedHomeworks || []

  return `
    <div class="card" style="padding:24px; border-radius:16px;">
      <div class="class-tab-toolbar">
        <div>
          <h2 style="font-family:var(--font-heading); font-size:18px; font-weight:700; color:#0f172a; margin:0 0 4px 0;">
            <i class="fa-solid fa-book-open" style="color:#0066cc;"></i> Danh sách Bài tập & Bài thi
          </h2>
          <p style="font-size:13px; color:#64748b; margin:0;">
            Các bài tập, bài thi trắc nghiệm và tự luận được phân bổ cho lớp học này.
          </p>
        </div>
        <div class="class-toolbar-actions" style="display:flex; gap:8px; flex-wrap:wrap;">
          <button id="btn-generate-practice" style="padding:10px 20px; font-size:13px; font-weight:700; border-radius:10px; width:auto; display:inline-flex; align-items:center; gap:8px; cursor:pointer; border:none; color:#ffffff; background:linear-gradient(135deg,#7c3aed,#0066cc); box-shadow:0 2px 8px rgba(124,58,237,0.3);" title="Tự sinh đề luyện tập từ các chương cả lớp đang yếu">
            <i class="fa-solid fa-wand-magic-sparkles"></i> Tạo đề luyện bù
          </button>
          <a href="#create-homework" class="btn-primary" style="padding:10px 20px; font-size:13px; font-weight:700; border-radius:10px; width:auto; text-decoration:none; display:inline-flex; align-items:center; gap:8px;">
            <i class="fa-solid fa-plus"></i> Tạo bài tập mới
          </a>
        </div>
      </div>

      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th>Tiêu đề bài tập</th>
              <th>Loại bài</th>
              <th>Đã nộp / Được giao</th>
              <th>Hạn nộp</th>
              <th>Trạng thái</th>
              <th style="text-align:center;">Thao tác</th>
            </tr>
          </thead>
          <tbody id="class-homeworks-tbody">
            ${homeworkLoadError ? `
              <tr><td colspan="6" style="text-align:center;padding:32px;color:#b91c1c;">
                ${escapeHtml(homeworkLoadError)} <button type="button" id="btn-retry-class-homeworks" class="btn-secondary" style="width:auto;margin-left:8px;">Thử lại</button>
              </td></tr>
            ` : cachedHomeworks === null ? `
              <tr><td colspan="6" style="text-align:center;padding:32px;color:#64748b;">Đang tải danh sách và tiến độ nộp bài...</td></tr>
            ` : homeworks.length === 0 ? `
              <tr>
                <td colspan="6" style="text-align:center; padding:48px 20px; color:#64748b;">
                  <i class="fa-solid fa-folder-open" style="font-size:36px; color:#cbd5e1; display:block; margin-bottom:12px;"></i>
                  Lớp học này chưa có bài tập nào. Hãy tạo bài tập mới để giao cho học sinh.
                </td>
              </tr>
            ` : homeworks.map(hw => {
              const isExam = hw.type === 'EXAM'
              const status = getHomeworkDisplayStatus(hw)
              const isOverdue = status.label === 'Quá hạn'

              return `
                <tr>
                  <td>
                    <div style="font-weight:700; color:#0f172a;">${escapeHtml(hw.title)}</div>
                    <div style="font-size:12px; color:#64748b;">Thời lượng: ${hw.durationMinutes || 45} phút | Điểm tối đa: ${hw.maxScore || 10}</div>
                  </td>
                  <td>
                    <span class="badge" style="background:${isExam ? '#fef2f2' : '#f0fdf4'}; color:${isExam ? '#b91c1c' : '#15803d'}; border:1px solid ${isExam ? '#fecaca' : '#bbf7d0'};">
                      ${isExam ? '<i class="fa-solid fa-stopwatch"></i> Bài thi' : '<i class="fa-solid fa-feather-pointed"></i> Luyện tập'}
                    </span>
                  </td>
                  <td style="color:#334155; font-size:13px; font-weight:700;" title="Số học sinh trong lớp đã nộp ít nhất một lần / số học sinh được giao bài">
                    ${formatHomeworkProgress(hw.progress)}
                  </td>
                  <td>
                    ${hw.deadline ? `
                      <span class="badge ${isOverdue ? 'badge-absent' : 'badge-unpaid'}">
                        <i class="fa-regular fa-clock"></i> ${new Date(hw.deadline).toLocaleString('vi-VN')}
                      </span>
                    ` : '<span style="color:#94a3b8; font-size:12px;">Không có hạn</span>'}
                  </td>
                  <td>
                    <span class="badge ${status.badge}">
                      <i class="fa-solid fa-circle" style="font-size:6px;"></i> ${status.label}
                    </span>
                  </td>
                  <td style="text-align:center;">
                    <div style="display:inline-flex; align-items:center; gap:8px;">
                      <button type="button" class="btn-primary btn-class-homework-results" data-homework-id="${hw.id}" title="Xem lịch sử và tiến độ nộp riêng bài này" style="padding:6px 12px; font-size:12px; display:inline-flex; align-items:center; gap:6px; border-radius:8px; width:auto;cursor:pointer;">
                        <i class="fa-solid fa-square-poll-vertical"></i> Kết quả
                      </button>
                      <a href="#create-homework?homeworkId=${hw.id}" class="btn-secondary" title="Sửa đề & đáp án" style="padding:6px 12px; font-size:12px; text-decoration:none; display:inline-flex; align-items:center; gap:6px; border-radius:8px;">
                        <i class="fa-solid fa-pen-to-square" style="color:#0066cc;"></i> Sửa bài
                      </a>
                      <button type="button" class="btn-secondary btn-class-homework-preview" data-homework-id="${hw.id}" title="Xem trước đề bài đã render Markdown" style="padding:6px 10px;font-size:12px;border-radius:8px;cursor:pointer;width:auto;">
                        <i class="fa-solid fa-eye"></i> Xem trước
                      </button>
                      ${(hw.pdfPath && hw.pdfPath !== 'Homework_Attachment.pdf' && hw.pdfPath !== 'INTERACTIVE' && canViewHomeworkPdf(state.user?.role, hw)) ? `
                      <button type="button" class="btn-secondary btn-class-homework-download" data-homework-id="${hw.id}" title="Tải file PDF đề bài" style="padding:6px 10px; font-size:12px; border-radius:8px; cursor:pointer; display:inline-flex; align-items:center; gap:4px;width:auto;">
                        <i class="fa-solid fa-file-pdf" style="color:#ef4444;"></i> Tải PDF
                      </button>` : ''}
                    </div>
                  </td>
                </tr>
              `
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `
}

// =========================================================
// TAB 5: CÀI ĐẶT (SETTINGS)
// =========================================================
function renderSettingsTabHTML(currentClass) {
  return `
    <div style="display:flex; flex-direction:column; gap:24px;">
      <!-- Class Basic Settings Card -->
      <div class="card" style="padding:24px; border-radius:16px;">
        <h2 style="font-family:var(--font-heading); font-size:18px; font-weight:700; color:#0f172a; margin:0 0 16px 0; display:flex; align-items:center; gap:8px;">
          <i class="fa-solid fa-sliders" style="color:#0066cc;"></i> Cấu hình thông tin lớp học
        </h2>
        <form id="form-update-class-settings" onsubmit="return false;" style="display:flex; flex-direction:column; gap:16px; max-width:600px;">
          <div>
            <label style="font-size:13px; font-weight:600; color:#334155; display:block; margin-bottom:6px;">Tên lớp học</label>
            <input type="text" id="setting-class-name" class="form-input" value="${escapeHtml(currentClass.name)}" required>
          </div>
          <div>
            <label style="font-size:13px; font-weight:600; color:#334155; display:block; margin-bottom:6px;">Học phí (VND/Buổi)</label>
            <input type="number" id="setting-class-tuition" class="form-input" min="0" value="${Number(currentClass.tuitionFee || 0)}" required>
          </div>
          <div>
            <label style="font-size:13px; font-weight:600; color:#334155; display:block; margin-bottom:6px;">Mô tả ngắn</label>
            <textarea id="setting-class-description" class="form-input" rows="3" style="resize:vertical;">${escapeHtml(currentClass.description || '')}</textarea>
          </div>
          <div>
            <button type="submit" id="btn-save-class-settings" class="btn-primary" style="padding:10px 24px; font-size:14px; font-weight:700; width:auto; border-radius:10px;">
              <i class="fa-solid fa-floppy-disk"></i> Lưu thay đổi
            </button>
          </div>
        </form>
      </div>

      <!-- Telegram Bot Config Card -->
      <div class="card" id="telegram-config-card" style="padding:24px; border-radius:16px;">
        <h2 style="font-family:var(--font-heading); font-size:18px; font-weight:700; color:#0f172a; margin:0 0 16px 0; display:flex; align-items:center; gap:8px;">
          <i class="fa-brands fa-telegram" style="color:#0088cc;"></i> Cấu hình Bot Telegram
        </h2>
        <div id="telegram-config-body">
          <div style="color:#64748b;">Đang tải cấu hình Telegram...</div>
        </div>
      </div>
      ${renderZaloCards(false)}

      <!-- Danger Zone Card -->
      <div class="card" style="padding:24px; border-radius:16px; border:1px solid #fee2e2; background:#fffafa;">
        <h2 style="font-family:var(--font-heading); font-size:18px; font-weight:700; color:#b91c1c; margin:0 0 8px 0; display:flex; align-items:center; gap:8px;">
          <i class="fa-solid fa-triangle-exclamation"></i> Vùng nguy hiểm (Danger Zone)
        </h2>
        <p style="font-size:13px; color:#64748b; margin:0 0 16px 0;">
          Các thao tác này ảnh hưởng trực tiếp tới dữ liệu lớp học, hãy cẩn trọng khi thực hiện.
        </p>
        <div style="display:flex; gap:12px; flex-wrap:wrap;">
          <button id="btn-archive-class" class="btn-secondary" style="padding:10px 18px; font-size:13px; font-weight:600; border-radius:10px; cursor:pointer;">
            <i class="fa-solid fa-box-archive"></i> ${currentClass.is_archived ? 'Hủy lưu trữ lớp' : 'Lưu trữ lớp học'}
          </button>
          <button id="btn-delete-class-permanent" style="padding:10px 18px; font-size:13px; font-weight:600; border-radius:10px; cursor:pointer; background:#ef4444; border:none; color:#ffffff;">
            <i class="fa-solid fa-trash"></i> Xóa vĩnh viễn lớp học
          </button>
        </div>
      </div>
    </div>
  `
}

// =========================================================
// EVENT BINDINGS & CONTROLLERS
// =========================================================
export function bindClassDetailsEvents() {
  bindSidebarEvents()

  const hashUrl = window.location.hash.replace('#', '')
  const [_, queryString] = hashUrl.split('?')
  const params = new URLSearchParams(queryString || '')
  const classId = params.get('classId')
  if (!classId) return

  const currentClass = state.classes.find(c => c.id === classId)
  if (!currentClass) return

  // 0. Quick Class Switcher
  const switcher = document.getElementById('quick-class-switcher')
  if (switcher) {
    switcher.onchange = (e) => {
      const newClassId = e.target.value
      if (newClassId) {
        window.location.hash = `#class-details?classId=${newClassId}&tab=${activeTab}`
      }
    }
  }

  // 1. Copy Class ID
  const copyBtn = document.getElementById('btn-copy-class-id')
  if (copyBtn) {
    copyBtn.onclick = () => {
      const text = copyBtn.getAttribute('data-copy') || ''
      navigator.clipboard.writeText(text).then(() => {
        showToast('Đã sao chép mã ID lớp học', 'success')
      }).catch(() => {
        showToast('Sao chép thất bại', 'error')
      })
    }
  }

  // 2. Edit class header quick button
  const editHeaderBtn = document.getElementById('btn-edit-class-info')
  if (editHeaderBtn) {
    editHeaderBtn.onclick = () => showEditClassModal(currentClass)
  }

  // 3. Tab switching buttons
  document.querySelectorAll('.class-tab-item').forEach(btn => {
    btn.onclick = async () => {
      const targetTab = btn.getAttribute('data-tab')
      if (!targetTab || targetTab === activeTab) return

      activeTab = targetTab
      // Cập nhật cả aria-selected: CSS Pro tô [role="tab"][aria-selected="true"], nếu chỉ đổi class
      // thì tab mở ban đầu vẫn bị tô cùng tab vừa chọn.
      document.querySelectorAll('.class-tab-item').forEach(b => {
        const selected = b === btn
        b.classList.toggle('active', selected)
        if (b.hasAttribute('aria-selected')) b.setAttribute('aria-selected', String(selected))
      })

      const container = document.getElementById('class-tab-content-container')
      if (container) {
        container.innerHTML = renderActiveTabContent(currentClass, state.students.filter(s => s.classIds ? s.classIds.includes(classId) : (s.classId === classId)))
        bindActiveTabEvents(classId, currentClass)
      }

      // Lazy: chỉ gọi API của tab vừa mở (dùng cache nếu đã tải)
      loadTabData(targetTab, classId, currentClass)
    }
  })

  // 4. Header KPI + dữ liệu của tab đang mở (lazy, không gọi toàn bộ)
  loadKpiStats(classId)
  loadTabData(activeTab, classId, currentClass)
  bindActiveTabEvents(classId, currentClass)
}

function refreshCurriculumTabUI(classId, currentClass) {
  const container = document.getElementById('class-tab-content-container')
  if (container && activeTab === 'curriculum') {
    container.innerHTML = renderCurriculumTabHTML(currentClass)
    bindCurriculumTabEvents(classId, currentClass, () => refreshCurriculumTabUI(classId, currentClass))
    // Admin: gắn huy hiệu tỉ lệ sai cả lớp lên từng chương (học thích ứng)
    if (state.user?.role === 'ADMIN') {
      const cached = weakTopicsCache.get(classId)
      const weakTopicsPromise = cached && Date.now() - cached.fetchedAt < 60000
        ? Promise.resolve(cached.data)
        : api.getWeakTopics({ classId, limit: 50 }).then(data => {
          weakTopicsCache.set(classId, { data, fetchedAt: Date.now() })
          return data
        })
      weakTopicsPromise.then(res => {
        const chapters = res?.chapters || []
        chapters.forEach(c => {
          document.querySelectorAll(`[data-weak-chapter="${c.chapterId}"]`).forEach(el => {
            el.style.display = 'inline-flex'
            el.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> ${c.wrongRate}% sai`
            el.title = `${c.wrong} / ${c.answered} câu sai cả lớp ở chương này`
          })
        })
      }).catch(() => {})
    }
  }
}

function bindActiveTabEvents(classId, currentClass) {
  // Bind events according to active tab
  if (activeTab === 'students') {
    bindStudentsTabEvents(classId, currentClass)
  } else if (activeTab === 'curriculum') {
    bindCurriculumTabEvents(classId, currentClass, () => refreshCurriculumTabUI(classId, currentClass))
  } else if (activeTab === 'attendance') {
    bindAttendanceTabEvents(classId, currentClass)
  } else if (activeTab === 'tuition') {
    bindTuitionTabEvents(classId, currentClass)
  } else if (activeTab === 'homework') {
    bindHomeworkTabEvents(classId, currentClass)
  } else if (activeTab === 'settings') {
    bindSettingsTabEvents(classId, currentClass)
  }
}

// ---------------------------------------------------------
// LAZY DATA FETCHING — vào tab nào mới gọi API của tab đó
// Scope dùng chung: 'students' phục vụ cả tab Học sinh + Học phí
// ---------------------------------------------------------
function scopeKey(classId, scope) {
  return `${classId}:${scope}`
}

function isScopeLoaded(classId, scope) {
  return !!loadedScopes[scopeKey(classId, scope)]
}

function markScopeLoaded(classId, scope) {
  loadedScopes[scopeKey(classId, scope)] = true
}

// Dispatcher: tab -> loader tương ứng (settings không cần API upfront,
// telegram config đã lazy trong bindTelegramConfigEvents)
function loadTabData(tab, classId, currentClass, force = false) {
  switch (tab) {
    case 'students':
    case 'tuition':
      return loadStudentsScope(classId, currentClass, force)
    case 'attendance':
      return loadAttendanceScope(classId, currentClass, force)
    case 'homework':
      return loadHomeworkScope(classId, currentClass, force)
    case 'curriculum':
      return loadCurriculumScope(classId, currentClass, force)
    case 'settings':
    default:
      return Promise.resolve()
  }
}

// KPI header luôn hiển thị nên vẫn tải khi vào trang
function loadKpiStats(classId, force = false) {
  const key = scopeKey(classId, 'kpi')
  if (!force && isScopeLoaded(classId, 'kpi')) return Promise.resolve(cachedKpiStats)
  if (!force && pendingLoads[key]) return pendingLoads[key]
  const p = api.getClassKpiStats(classId).then(kpi => {
    cachedKpiStats = kpi
    updateKpiUI(kpi)
    markScopeLoaded(classId, 'kpi')
    return kpi
  }).catch(err => console.warn('Failed to load KPI stats:', err))
    .finally(() => { if (pendingLoads[key] === p) delete pendingLoads[key] })
  pendingLoads[key] = p
  return p
}

// Tab Học sinh + Học phí: đồng bộ danh sách HS toàn cục + công nợ lớp
function loadStudentsScope(classId, currentClass, force = false) {
  const key = scopeKey(classId, 'students')
  if (!force && isScopeLoaded(classId, 'students')) return Promise.resolve(cachedClassStudents)
  if (!force && pendingLoads[key]) return pendingLoads[key]
  // Router vừa prefetch students cho route class-details -> lần tải đầu tiên
  // tái sử dụng dữ liệu đó, tránh gọi trùng create-student ngay sau prefetch.
  const PREFETCH_TTL_MS = 15000
  const canReusePrefetched = !force &&
    Array.isArray(state.students) && state.students.length > 0 &&
    Date.now() - (state.studentsFetchedAt || 0) < PREFETCH_TTL_MS
  const p = (async () => {
    const [updatedStudents, debtList] = await Promise.all([
      canReusePrefetched
        ? Promise.resolve(null)
        : api.getStudents({}, { silent: true }).catch(err => {
            console.warn('Failed to refresh students list:', err)
            return null
          }),
      api.getClassDebtSummary(classId).catch(err => {
        console.warn('Failed to load debt summary:', err)
        return null
      }),
    ])
    if (updatedStudents && Array.isArray(updatedStudents)) {
      state.students = updatedStudents
    }
    if (debtList) {
      applyDebtSummary(classId, currentClass, debtList)
    }
    if (updatedStudents || debtList) {
      markScopeLoaded(classId, 'students')
    }
    return cachedClassStudents
  })().finally(() => { if (pendingLoads[key] === p) delete pendingLoads[key] })
  pendingLoads[key] = p
  return p
}

function applyDebtSummary(classId, currentClass, debtList) {
  cachedDebtSummary = debtList
  const list = debtList || []
  const totalDebt = list.reduce((sum, s) => sum + (s.unpaidDebt || 0), 0)
  const owingCount = list.filter(s => (s.unpaidDebt || 0) > 0).length

  // Ensure KPI card 3 stays perfectly in sync with the debt summary list
  const unpaidEl = document.getElementById('kpi-unpaid-tuition')
  const unpaidCountEl = document.getElementById('kpi-unpaid-students-count')
  if (unpaidEl) unpaidEl.textContent = `${totalDebt.toLocaleString('vi-VN')} VND`
  if (unpaidCountEl) unpaidCountEl.textContent = `${owingCount} học sinh còn nợ`

  const tabBadgeTui = document.getElementById('tab-badge-tuition')
  if (tabBadgeTui) {
    if (owingCount > 0) {
      tabBadgeTui.textContent = `${owingCount} nợ`
      tabBadgeTui.style.display = 'inline-block'
      tabBadgeTui.style.background = '#fef3c7'
      tabBadgeTui.style.color = '#b45309'
    } else {
      tabBadgeTui.style.display = 'none'
    }
  }

  // Sync debt into cached student list and sync balances with state.students
  if (debtList && debtList.length > 0) {
    cachedClassStudents = debtList.map(d => {
      const globalS = state.students.find(s => s.id === d.studentId) || {}
      const resolvedBalance = (d.balance !== undefined ? d.balance : globalS.balance) || 0
      if (globalS.id) {
        globalS.balance = resolvedBalance
      }
      return {
        id: d.studentId,
        fullName: d.fullName,
        username: d.username,
        studentCode: d.studentCode,
        status: d.status,
        balance: resolvedBalance,
        attendanceRate: d.attendanceRate,
        unpaidDebt: d.unpaidDebt,
        attendedSessions: d.attendedSessions,
        totalSessions: d.totalSessions,
        unpaidSessions: d.unpaidSessions
      }
    })
  }

  if (activeTab === 'tuition' || activeTab === 'students') {
    const container = document.getElementById('class-tab-content-container')
    if (container) {
      container.innerHTML = renderActiveTabContent(currentClass, cachedClassStudents)
      bindActiveTabEvents(classId, currentClass)
    }
  }
}

// Chống bấm lặp cho thao tác tiền / xoá: khoá nút từ lúc bấm (kể cả lúc chờ hộp thoại xác nhận)
// tới khi xử lý xong. Nút có thể bị render lại sau khi tải lại dữ liệu — finally vẫn an toàn.
async function withBusyButton(btn, fn) {
  if (!btn || btn.dataset.busy === 'true') return
  btn.dataset.busy = 'true'
  btn.disabled = true
  btn.setAttribute('aria-busy', 'true')
  try {
    return await fn()
  } finally {
    delete btn.dataset.busy
    btn.disabled = false
    btn.removeAttribute('aria-busy')
  }
}

// Tab Điểm danh: lịch sử các buổi học (phân trang + lọc tháng ở server)
function loadAttendanceScope(classId, currentClass, force = false) {
  const key = scopeKey(classId, `attendance:${attendanceMonth}:${attendancePage}`)
  if (!force && isScopeLoaded(classId, 'attendance') && activeTab !== 'attendance') return Promise.resolve(cachedAttendanceHistory)
  if (!force && pendingLoads[key]) return pendingLoads[key]
  const params = { page: attendancePage, pageSize: ATTENDANCE_PAGE_SIZE }
  if (attendanceMonth && attendanceMonth !== 'all') params.month = attendanceMonth
  const p = api.getAttendanceHistory(classId, params).then(res => {
    let history = []
    if (Array.isArray(res)) {
      // Tương thích ngược backend cũ (trả mảng)
      history = res
      attendanceTotal = res.length
      attendanceTotalPages = Math.max(1, Math.ceil(res.length / ATTENDANCE_PAGE_SIZE))
      attendanceMonths = [...new Set(res.map(h => (h.sessionDate || '').substring(0, 7)))].filter(Boolean).sort().reverse()
    } else if (res && typeof res === 'object') {
      history = res.items || []
      attendanceTotal = res.total ?? history.length
      attendanceTotalPages = res.totalPages ?? 1
      attendancePage = res.page ?? attendancePage
      if (Array.isArray(res.months)) attendanceMonths = res.months
    }
    cachedAttendanceHistory = history
    const tabBadgeAtt = document.getElementById('tab-badge-attendance')
    if (tabBadgeAtt) tabBadgeAtt.textContent = attendanceTotal

    if (activeTab === 'attendance') {
      const container = document.getElementById('class-tab-content-container')
      if (container) {
        container.innerHTML = isAdminProUI() ? renderProAttendanceTabHTML(currentClass) : renderAttendanceTabHTML(currentClass)
        bindAttendanceTabEvents(classId, currentClass)
      }
    }
    markScopeLoaded(classId, 'attendance')
    return history
  }).catch(err => console.warn('Failed to load attendance history:', err))
    .finally(() => { if (pendingLoads[key] === p) delete pendingLoads[key] })
  pendingLoads[key] = p
  return p
}

// Tab Bài tập: danh sách bài tập của lớp
function loadHomeworkScope(classId, currentClass, force = false) {
  const key = scopeKey(classId, 'homework')
  if (!force && isScopeLoaded(classId, 'homework')) return Promise.resolve(cachedHomeworks)
  if (!force && pendingLoads[key]) return pendingLoads[key]
  homeworkLoadError = ''
  if (force) cachedHomeworks = null
  const requestId = ++homeworkLoadRequest
  const p = api.getHomeworks('', classId, 'includeProgress=true').then(hws => {
    if (currentViewingClassId !== classId || requestId !== homeworkLoadRequest) return null
    cachedHomeworks = Array.isArray(hws) ? hws : (hws?.items || [])
    const tabBadgeHw = document.getElementById('tab-badge-homework')
    if (tabBadgeHw) tabBadgeHw.textContent = cachedHomeworks.length

    if (activeTab === 'homework') {
      const container = document.getElementById('class-tab-content-container')
      if (container) {
        container.innerHTML = isAdminProUI() ? renderProHomeworkTabHTML(currentClass) : renderHomeworkTabHTML(currentClass)
        bindHomeworkTabEvents(classId, currentClass)
      }
    }
    markScopeLoaded(classId, 'homework')
    return cachedHomeworks
  }).catch(err => {
    if (currentViewingClassId !== classId || requestId !== homeworkLoadRequest) return null
    console.warn('Failed to load homeworks:', err)
    cachedHomeworks = null
    homeworkLoadError = 'Không tải được danh sách hoặc tiến độ nộp bài.'
    if (activeTab === 'homework') {
      const container = document.getElementById('class-tab-content-container')
      if (container) {
        container.innerHTML = isAdminProUI() ? renderProHomeworkTabHTML(currentClass) : renderHomeworkTabHTML(currentClass)
        bindHomeworkTabEvents(classId, currentClass)
      }
    }
    return null
  })
    .finally(() => { if (pendingLoads[key] === p) delete pendingLoads[key] })
  pendingLoads[key] = p
  return p
}

// Tab Chương trình học: chapters/lessons
function loadCurriculumScope(classId, currentClass, force = false) {
  const key = scopeKey(classId, 'curriculum')
  if (!force && isScopeLoaded(classId, 'curriculum')) return Promise.resolve()
  if (!force && pendingLoads[key]) return pendingLoads[key]
  const p = ensureCurriculumLoaded(classId).then(chapters => {
    const tabBadgeCur = document.getElementById('tab-badge-curriculum')
    if (tabBadgeCur) {
      tabBadgeCur.textContent = (chapters || []).length
      tabBadgeCur.style.display = 'inline-block'
    }

    if (activeTab === 'curriculum') {
      refreshCurriculumTabUI(classId, currentClass)
    }
    markScopeLoaded(classId, 'curriculum')
  }).catch(err => console.warn('Failed to load curriculum for class:', err))
    .finally(() => { if (pendingLoads[key] === p) delete pendingLoads[key] })
  pendingLoads[key] = p
  return p
}

// Refresh sau mutation: chỉ tải lại KPI + tab đang mở (không quét toàn bộ)
function refreshClassData(classId, currentClass) {
  return Promise.all([
    loadKpiStats(classId, true),
    loadTabData(activeTab, classId, currentClass, true),
  ])
}

function updateKpiUI(kpi) {
  if (!kpi) return

  // KPI 1: Students
  const totalEl = document.getElementById('kpi-total-students')
  const breakdownEl = document.getElementById('kpi-student-status-breakdown')
  if (totalEl) totalEl.textContent = kpi.totalStudents?.total ?? 0
  // Header "Sĩ số hiện tại" + badge tab Học sinh cũng lấy từ KPI để khỏi gọi riêng API học sinh
  if (kpi.totalStudents?.total !== undefined) {
    const headerCountEl = document.getElementById('header-student-count')
    if (headerCountEl) {
      headerCountEl.innerHTML = `<i class="fa-solid fa-users" style="color:#0066cc; font-size:16px;"></i> ${kpi.totalStudents.total} <span class="class-metric-unit">học sinh</span>`
    }
    const tabBadgeStudents = document.getElementById('tab-badge-students')
    if (tabBadgeStudents) tabBadgeStudents.textContent = kpi.totalStudents.total
  }  if (breakdownEl) {
    breakdownEl.innerHTML = `
      <span style="color:#15803d; font-weight:700;">${kpi.totalStudents?.active ?? 0} đang học</span> / 
      <span style="color:#b45309; font-weight:600;">${kpi.totalStudents?.paused ?? 0} tạm nghỉ</span>
    `
  }

  // KPI 2: Tổng số buổi đã học
  const totalSessEl = document.getElementById('kpi-total-sessions')
  if (totalSessEl) {
    totalSessEl.textContent = kpi.sessions?.totalHeld ?? 0
  }

  // KPI 3: Unpaid Tuition
  const unpaidEl = document.getElementById('kpi-unpaid-tuition')
  const unpaidCountEl = document.getElementById('kpi-unpaid-students-count')
  if (unpaidEl) {
    const amount = kpi.uncollectedTuition?.totalAmount ?? 0
    unpaidEl.textContent = `${amount.toLocaleString('vi-VN')} VND`
  }
  if (unpaidCountEl) {
    unpaidCountEl.textContent = `${kpi.uncollectedTuition?.owingStudentsCount ?? 0} học sinh còn nợ`
  }

  // KPI 4: Buổi học tháng này (tính đến hôm nay)
  const monthSessEl = document.getElementById('kpi-month-sessions')
  const monthSessSub = document.getElementById('kpi-month-sessions-sub')
  if (monthSessEl) monthSessEl.textContent = kpi.sessions?.monthHeld ?? 0
  if (monthSessSub) {
    const [y, m] = (kpi.sessions?.month || '').split('-')
    monthSessSub.textContent = y && m ? `Tháng ${m}/${y}, tính đến hôm nay` : 'Tính đến hôm nay'
  }

  // KPI 5: Latest Session
  const sessDateEl = document.getElementById('kpi-latest-session-date')
  const sessPresentEl = document.getElementById('kpi-latest-session-present')
  if (sessDateEl && kpi.latestSession) {
    const [y, m, d] = (kpi.latestSession.sessionDate || '').split('-')
    sessDateEl.textContent = d && m && y ? `${d}/${m}/${y}` : kpi.latestSession.sessionDate
  }
  if (sessPresentEl && kpi.latestSession) {
    sessPresentEl.innerHTML = `<span style="color:#15803d; font-weight:700;">${kpi.latestSession.presentCount}/${kpi.latestSession.totalCount} có mặt</span>`
  }

  // KPI 6: Bài tập đang mở (deadline sau thời điểm hiện tại)
  const openHwEl = document.getElementById('kpi-open-homeworks')
  const pendingEl = document.getElementById('kpi-pending-submissions')
  if (openHwEl) openHwEl.textContent = kpi.homeworks?.openCount ?? 0
  if (pendingEl) {
    const pending = kpi.homeworks?.pendingSubmissionsCount ?? 0
    pendingEl.textContent = `${pending} lượt chưa nộp`
  }
}

// ---------------------------------------------------------
// TAB 1 BINDINGS: HỌC SINH
// ---------------------------------------------------------
function bindStudentsTabEvents(classId, currentClass) {
  // Search input
  const searchInput = document.getElementById('tab-student-search-input')
  if (searchInput) {
    searchInput.oninput = () => {
      studentSearchQuery = searchInput.value.trim()
      refreshStudentsTable(currentClass)
    }
  }

  // Status Filter
  const statusFilter = document.getElementById('tab-student-status-filter')
  if (statusFilter) {
    statusFilter.onchange = () => {
      studentStatusFilter = statusFilter.value
      refreshStudentsTable(currentClass)
    }
  }

  // Add student to class modal
  const addStudentBtn = document.getElementById('btn-add-student-to-class')
  if (addStudentBtn) {
    addStudentBtn.onclick = () => showAddStudentModal(classId, currentClass)
  }

  // Toggle student status (ACTIVE <-> PAUSED)
  document.querySelectorAll('.btn-toggle-student-status').forEach(btn => {
    btn.onclick = async () => {
      const studentId = btn.getAttribute('data-student-id')
      const currentStatus = btn.getAttribute('data-current-status')
      const nextStatus = currentStatus === 'ACTIVE' ? 'PAUSED' : 'ACTIVE'
      const label = nextStatus === 'ACTIVE' ? 'Đang học' : 'Tạm nghỉ'

      showToast(`Đang chuyển trạng thái sang "${label}"...`, 'info')
      try {
        await api.updateStudentClassStatus(classId, studentId, nextStatus)
        showToast(`Đã chuyển học sinh sang trạng thái ${label}`, 'success')

        // Refresh students scope (trạng thái/công nợ) + KPI
        await Promise.all([loadStudentsScope(classId, currentClass, true), loadKpiStats(classId, true)])
      } catch (err) {
        showToast(`Cập nhật thất bại: ${err.message}`, 'error')
      }
    }
  })

  // Remove student from class
  document.querySelectorAll('.btn-remove-from-class').forEach(btn => {
    btn.onclick = () => withBusyButton(btn, async () => {
      const studentId = btn.getAttribute('data-student-id')
      const studentName = btn.getAttribute('data-student-name')

      if (await mochiConfirm({
        title: 'Xóa học sinh?',
        message: `Bạn có chắc chắn muốn xóa học sinh "${studentName}" ra khỏi lớp học này?`,
        confirmLabel: 'Xóa',
        tone: 'danger'
      })) {
        try {
          showToast('Đang xóa học sinh khỏi lớp...', 'info')
          await api.removeStudentFromClass(classId, studentId)

          // Update local state
          cachedClassStudents = cachedClassStudents.filter(s => s.id !== studentId && s.studentId !== studentId)
          const stdObj = state.students.find(s => s.id === studentId)
          if (stdObj) {
            const currentClassIds = stdObj.classIds || (stdObj.classId ? [stdObj.classId] : [])
            stdObj.classIds = currentClassIds.filter(id => id !== classId)
            stdObj.classId = stdObj.classIds[0] || null
          }

          showToast(`Đã xóa học sinh "${studentName}" khỏi lớp`, 'success')
          refreshStudentsTable(currentClass)
          api.getClassKpiStats(classId).then(updateKpiUI)
        } catch (e) {
          showToast(`Xóa thất bại: ${e.message}`, 'error')
        }
      }
    })
  })
}

function refreshStudentsTable(currentClass) {
  const container = document.getElementById('class-tab-content-container')
  if (container && activeTab === 'students') {
    container.innerHTML = isAdminProUI() ? renderProStudentsTabHTML(currentClass, cachedClassStudents) : renderStudentsTabHTML(currentClass, cachedClassStudents)
    bindStudentsTabEvents(currentClass.id, currentClass)
  }
}

// Modal: Thêm học sinh vào lớp
function showAddStudentModal(classId, currentClass) {
  // Find students in system who are NOT yet enrolled in this class
  const enrolledIds = new Set(cachedClassStudents.map(s => s.id || s.studentId))
  const candidateStudents = state.students.filter(s => !enrolledIds.has(s.id))

  const bodyHTML = `
    <div style="display:flex; flex-direction:column; gap:16px;">
      <p style="margin:0; font-size:13px; color:#64748b;">
        Chọn học sinh để thêm vào lớp <strong>${escapeHtml(currentClass.name)}</strong>:
      </p>
      
      <div class="search-box" style="position:relative;">
        <i class="fa-solid fa-magnifying-glass" style="position:absolute; left:14px; top:12px; color:#94a3b8;"></i>
        <input type="text" id="modal-search-candidate-input" placeholder="Tìm theo tên hoặc tên đăng nhập..." style="width:100%; padding:10px 14px 10px 38px; border:1px solid #cbd5e1; border-radius:10px; font-size:13px; outline:none; background:#ffffff;">
      </div>

      <div id="modal-candidate-list" style="max-height:300px; overflow-y:auto; border:1px solid #e2e8f0; border-radius:10px; padding:8px;">
        ${candidateStudents.length === 0 ? `
          <div style="text-align:center; padding:24px; color:#94a3b8; font-size:13px;">
            Tất cả học sinh hiện tại đã có trong lớp hoặc hệ thống chưa có học sinh khác.
          </div>
        ` : candidateStudents.map(s => `
          <label class="modal-candidate-item" style="display:flex; align-items:center; gap:12px; padding:10px 12px; border-radius:8px; cursor:pointer; transition:background 0.15s; margin-bottom:4px;">
            <input type="checkbox" name="candidate-student-cb" value="${s.id}" style="width:18px; height:18px; accent-color:#0066cc;">
            <div style="flex:1;">
              <div style="font-weight:700; color:#0f172a; font-size:14px;">${escapeHtml(s.fullName)}</div>
              <div style="font-size:12px; color:#64748b;">${escapeHtml(s.username)}</div>
            </div>
          </label>
        `).join('')}
      </div>
    </div>
  `

  openModal('Thêm Học Sinh Vào Lớp', bodyHTML, async () => {
    const selectedCheckboxes = document.querySelectorAll('input[name="candidate-student-cb"]:checked')
    const selectedIds = Array.from(selectedCheckboxes).map(cb => cb.value)

    if (selectedIds.length === 0) {
      showToast('Vui lòng chọn ít nhất một học sinh!', 'error')
      return false
    }

    showToast(`Đang thêm ${selectedIds.length} học sinh vào lớp...`, 'info')
    try {
      const result = await api.addStudentsToClass(classId, selectedIds)
      const added = Array.isArray(result?.added) ? result.added : []
      const skipped = Array.isArray(result?.skipped) ? result.skipped : []

      // Server đã trả danh sách thực sự thêm được; chỉ đồng bộ các em này.
      for (const sId of added) {
        const studentObj = state.students.find(s => s.id === sId)
        if (!studentObj) continue
        studentObj.classIds = studentObj.classIds || []
        if (!studentObj.classIds.includes(classId)) {
          studentObj.classIds.push(classId)
        }
        studentObj.classId = classId
      }

      if (skipped.length > 0) {
        const reasons = [...new Set(skipped.map(s => s.reason).filter(Boolean))].join('; ')
        showToast(
          `Đã thêm ${added.length} học sinh. Bỏ qua ${skipped.length} học sinh${reasons ? `: ${reasons}` : ''}`,
          'error'
        )
      } else {
        showToast(`Đã thêm thành công ${added.length} học sinh vào lớp`, 'success')
      }

      await Promise.all([
        loadStudentsScope(classId, currentClass, true),
        loadKpiStats(classId, true),
      ])
      return true
    } catch (err) {
      showToast(`Thêm thất bại: ${err.message}`, 'error')
      return false
    }
  })

  // Candidate search filtering
  setTimeout(() => {
    const searchInput = document.getElementById('modal-search-candidate-input')
    const listEl = document.getElementById('modal-candidate-list')
    if (searchInput && listEl) {
      searchInput.oninput = () => {
        const query = searchInput.value.toLowerCase().trim()
        listEl.querySelectorAll('.modal-candidate-item').forEach(item => {
          const text = item.textContent.toLowerCase()
          item.style.display = text.includes(query) ? 'flex' : 'none'
        })
      }
    }
  }, 100)
}

// Phân trang tab điểm danh bằng dữ liệu server (kết hợp lọc tháng)
function updateAttendancePager() {
  const pager = document.getElementById('attendance-pagination')
  const tbody = document.getElementById('attendance-history-tbody')
  if (!tbody || !pager) return

  const rows = [...tbody.querySelectorAll('.attendance-row')]
  rows.forEach(row => { row.style.display = '' })

  let emptyRow = document.getElementById('attendance-empty-row')
  if (rows.length === 0) {
    if (!emptyRow) {
      emptyRow = document.createElement('tr')
      emptyRow.id = 'attendance-empty-row'
      emptyRow.innerHTML = `
        <td colspan="6" style="text-align:center; padding:48px 20px; color:#64748b;">
          <i class="fa-solid fa-calendar-xmark" style="font-size:36px; color:#cbd5e1; display:block; margin-bottom:12px;"></i>
          Không có buổi điểm danh nào trong phạm vi này.
        </td>
      `
      tbody.appendChild(emptyRow)
    }
    emptyRow.style.display = ''
  } else if (emptyRow) {
    emptyRow.style.display = 'none'
  }

  if (rows.length === 0 || attendanceTotalPages <= 1) {
    pager.innerHTML = rows.length === 0 ? '' : (isAdminProUI() ? `<div class="ap-att-pager-info">Tổng ${attendanceTotal} buổi</div>` : `<div style="font-size:13px; color:#64748b;">Tổng ${attendanceTotal} buổi</div>`)
    return
  }
  const from = (attendancePage - 1) * ATTENDANCE_PAGE_SIZE + 1
  const to = Math.min(attendancePage * ATTENDANCE_PAGE_SIZE, attendanceTotal)
  let nums = ''
  const startP = Math.max(1, Math.min(attendancePage - 2, attendanceTotalPages - 4))
  const endP = Math.min(attendanceTotalPages, startP + 4)
  if (isAdminProUI()) {
    for (let p = startP; p <= endP; p++) {
      nums += `<button type="button" class="ap-att-page-btn" data-att-page="${p}" ${p === attendancePage ? 'aria-current="page"' : ''}>${p}</button>`
    }
    pager.innerHTML = `
      <div class="ap-att-pager-info">Hiển thị ${from}–${to} / ${attendanceTotal} buổi</div>
      <div class="ap-att-pager-btns">
        <button type="button" class="ap-att-page-btn" data-att-page="prev" ${attendancePage <= 1 ? 'disabled' : ''} aria-label="Trang trước"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
        ${nums}
        <button type="button" class="ap-att-page-btn" data-att-page="next" ${attendancePage >= attendanceTotalPages ? 'disabled' : ''} aria-label="Trang sau"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
      </div>
    `
  } else {
  for (let p = startP; p <= endP; p++) {
    nums += `<button data-att-page="${p}" style="min-width:32px; height:32px; border-radius:8px; border:1px solid ${p === attendancePage ? '#0066cc' : '#cbd5e1'}; background:${p === attendancePage ? '#0066cc' : '#ffffff'}; color:${p === attendancePage ? '#ffffff' : '#334155'}; font-weight:700; font-size:13px; cursor:pointer;">${p}</button>`
  }
  pager.innerHTML = `
    <div style="font-size:13px; color:#64748b;">Hiển thị ${from}–${to} / ${attendanceTotal} buổi</div>
    <div style="display:flex; align-items:center; gap:6px;">
      <button data-att-page="prev" ${attendancePage <= 1 ? 'disabled' : ''} style="height:32px; padding:0 12px; border-radius:8px; border:1px solid #cbd5e1; background:#ffffff; font-size:13px; font-weight:600; cursor:pointer; opacity:${attendancePage <= 1 ? '0.4' : '1'};">‹ Trước</button>
      ${nums}
      <button data-att-page="next" ${attendancePage >= attendanceTotalPages ? 'disabled' : ''} style="height:32px; padding:0 12px; border-radius:8px; border:1px solid #cbd5e1; background:#ffffff; font-size:13px; font-weight:600; cursor:pointer; opacity:${attendancePage >= attendanceTotalPages ? '0.4' : '1'};">Sau ›</button>
    </div>
  `
  }
  pager.querySelectorAll('[data-att-page]').forEach(btn => {
    btn.onclick = () => {
      const v = btn.getAttribute('data-att-page')
      if (v === 'prev') attendancePage--
      else if (v === 'next') attendancePage++
      else attendancePage = parseInt(v, 10) || 1
      const classId = currentViewingClassId
      const currentClass = state.classes.find(c => c.id === classId)
      if (classId && currentClass) loadAttendanceScope(classId, currentClass, true)
    }
  })
}

// ---------------------------------------------------------
// TAB 2 BINDINGS: ĐIỂM DANH (ATTENDANCE ENGINE)
// ---------------------------------------------------------
function bindAttendanceTabEvents(classId, currentClass) {
  // Bộ lọc theo tháng (gọi server, reset về trang 1)
  const monthFilter = document.getElementById('attendance-month-filter')
  if (monthFilter) {
    monthFilter.addEventListener('change', () => {
      attendanceMonth = monthFilter.value || 'all'
      attendancePage = 1
      loadAttendanceScope(classId, currentClass, true)
    })
  }
  updateAttendancePager()

  // Nút Điểm danh: Pro lấy ngày từ ô chọn ngày của tab, classic mở ngày hôm nay
  const openModalBtn = document.getElementById('btn-open-attendance-modal')
  if (openModalBtn) {
    const today = new Date().toISOString().split('T')[0]
    openModalBtn.onclick = () => {
      const quickDate = document.getElementById('attendance-quick-date')?.value
      showAttendanceModal(classId, currentClass, quickDate || today)
    }
  }

  // Nút Xem / Sửa buổi điểm danh
  document.querySelectorAll('.btn-edit-attendance').forEach(btn => {
    btn.onclick = () => {
      const date = btn.getAttribute('data-date')
      if (date) showAttendanceModal(classId, currentClass, date)
    }
  })

  // Nút Xóa buổi điểm danh
  document.querySelectorAll('.btn-delete-attendance').forEach(btn => {
    btn.onclick = () => withBusyButton(btn, async () => {
      const sessionId = btn.getAttribute('data-session-id')
      const classIdAttr = btn.getAttribute('data-class-id') || classId
      const sessionDate = btn.getAttribute('data-session-date')
      const date = btn.getAttribute('data-date')
      if (!(await mochiConfirm({
        title: 'Xóa buổi điểm danh?',
        message: `Bạn có chắc chắn muốn xóa buổi điểm danh ngày ${date}? Toàn bộ dữ liệu điểm danh và khoản phí liên quan sẽ được gỡ bỏ.`,
        confirmLabel: 'Xóa',
        tone: 'danger'
      }))) return

      showToast('Đang xóa buổi điểm danh...', 'info')
      try {
        await api.deleteAttendanceSession(sessionId, classIdAttr, sessionDate)
        showToast('Đã xóa buổi điểm danh', 'success')
        attendanceDayCache.clear()

        // Reload attendance + học phí liên quan + KPI (không quét các tab khác)
        await Promise.all([
          loadAttendanceScope(classId, currentClass, true),
          loadStudentsScope(classId, currentClass, true),
          loadKpiStats(classId, true),
        ])
      } catch (err) {
        showToast(`Xóa thất bại: ${err.message}`, 'error')
      }
    })
  })

  if (isAdminProUI()) bindProAttendanceExtras(classId)
}

// Pro: trạng thái ngày đã chọn + chọn nhanh ngày + mở rộng chi tiết từng buổi
let attendanceDayStatusRequest = 0
function bindProAttendanceExtras(classId) {
  const dateInput = document.getElementById('attendance-quick-date')
  const statusEl = document.getElementById('attendance-day-status')
  const takeLabel = document.getElementById('attendance-take-label')

  const refreshDayStatus = async () => {
    if (!dateInput || !statusEl) return
    const date = dateInput.value
    const reqId = ++attendanceDayStatusRequest
    document.querySelectorAll('[data-att-quick-date]').forEach(b => b.setAttribute('aria-pressed', String(b.getAttribute('data-att-quick-date') === date)))
    if (!date) {
      statusEl.className = 'ap-att-day-status is-error'
      statusEl.innerHTML = '<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><span>Vui lòng chọn ngày học.</span>'
      return
    }
    statusEl.className = 'ap-att-day-status is-loading'
    statusEl.innerHTML = `<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i><span>Đang kiểm tra ${formatAttendanceDateLong(date)}…</span>`
    try {
      const data = await fetchAttendanceDay(classId, date)
      if (reqId !== attendanceDayStatusRequest || !statusEl.isConnected) return
      if (data?.session) {
        const { present, absent } = splitAttendanceStudents(data)
        const total = present.length + absent.length
        statusEl.className = 'ap-att-day-status is-done'
        statusEl.innerHTML = `<i class="fa-solid fa-circle-check" aria-hidden="true"></i><span><strong>Đã điểm danh</strong> ${formatAttendanceDateLong(date)} · ${present.length}/${total} có mặt${absent.length ? ` · ${absent.length} vắng` : ''}</span>`
        if (takeLabel) takeLabel.textContent = 'Xem / sửa điểm danh'
      } else {
        const students = Array.isArray(data?.students) ? data.students.filter(s => s.status === 'ACTIVE') : []
        statusEl.className = 'ap-att-day-status is-new'
        statusEl.innerHTML = `<i class="fa-regular fa-circle" aria-hidden="true"></i><span><strong>Chưa điểm danh</strong> ${formatAttendanceDateLong(date)}${students.length ? ` · ${students.length} học sinh đang học` : ''}</span>`
        if (takeLabel) takeLabel.textContent = 'Điểm danh'
      }
    } catch (err) {
      if (reqId !== attendanceDayStatusRequest || !statusEl.isConnected) return
      statusEl.className = 'ap-att-day-status is-error'
      statusEl.innerHTML = '<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><span>Không kiểm tra được ngày này — vẫn có thể mở điểm danh.</span>'
      if (takeLabel) takeLabel.textContent = 'Điểm danh'
    }
  }

  if (dateInput) {
    dateInput.addEventListener('change', () => {
      quickAttendanceDate = dateInput.value
      refreshDayStatus()
    })
    document.querySelectorAll('[data-att-quick-date]').forEach(btn => {
      btn.onclick = () => {
        dateInput.value = btn.getAttribute('data-att-quick-date')
        quickAttendanceDate = dateInput.value
        refreshDayStatus()
      }
    })
    refreshDayStatus()
  }

  document.querySelectorAll('.ap-att-detail-toggle').forEach(btn => {
    btn.onclick = async () => {
      const panel = document.getElementById(btn.getAttribute('aria-controls'))
      const date = btn.getAttribute('data-date')
      if (!panel || !date) return
      const expanded = btn.getAttribute('aria-expanded') === 'true'
      btn.setAttribute('aria-expanded', String(!expanded))
      btn.closest('.ap-att-session')?.classList.toggle('is-open', !expanded)
      if (expanded) {
        panel.hidden = true
        return
      }
      panel.hidden = false
      if (panel.dataset.loaded === 'true') return
      panel.innerHTML = '<p class="ap-att-detail-loading"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Đang tải danh sách…</p>'
      try {
        const data = await fetchAttendanceDay(classId, date)
        if (!panel.isConnected) return
        panel.innerHTML = renderAttendanceDetailHTML(data)
        panel.dataset.loaded = 'true'
      } catch (err) {
        if (!panel.isConnected) return
        panel.innerHTML = `<p class="ap-att-detail-error">Không tải được chi tiết: ${escapeHtml(err?.message || 'lỗi không xác định')}</p>`
      }
    }
  })
}

// Thân popup điểm danh cho giao diện Pro: giữ nguyên id/class mà handler của modal dùng.
function renderProAttendanceModalBody({ currentClass, attendanceData, activeStudents, hasPreRecorded, initialPresentCount, percent, targetDate, today, isEditMode }) {
  const fee = Number(currentClass.tuitionFee || 0)
  return `
    <div class="ap-att-modal">
      <div class="ap-att-modal-top">
        <label class="ap-att-modal-date">
          <span><i class="fa-regular fa-calendar" aria-hidden="true"></i> Ngày học</span>
          <input type="date" id="attendance-session-date-input" value="${escapeHtml(targetDate)}" max="${today}">
        </label>
        <div id="attendance-mode-badge">
          ${isEditMode
            ? '<span class="ap-att-mode is-edit"><i class="fa-solid fa-pen-to-square" aria-hidden="true"></i> Sửa buổi đã điểm danh</span>'
            : '<span class="ap-att-mode is-new"><i class="fa-solid fa-plus" aria-hidden="true"></i> Buổi mới</span>'}
        </div>
      </div>
      ${isEditMode ? '<p class="ap-att-modal-hint">Ngày này đã có điểm danh. Lưu lại sẽ cập nhật trạng thái và học phí theo thay đổi.</p>' : ''}

      <div class="ap-att-modal-toolbar">
        <span id="attendance-realtime-counter" class="badge badge-present">
          Có mặt <strong id="att-present-num">${initialPresentCount}</strong> / ${activeStudents.length} (${percent}%)
        </span>
        <div class="ap-att-modal-tools">
          <button type="button" id="btn-att-select-all" class="btn-secondary"><i class="fa-solid fa-check-double" aria-hidden="true"></i> Tất cả có mặt</button>
          <button type="button" id="btn-att-deselect-all" class="btn-secondary"><i class="fa-solid fa-xmark" aria-hidden="true"></i> Tất cả vắng</button>
        </div>
      </div>
      <p class="ap-att-modal-tip">Chạm vào học sinh để chuyển <strong>Có mặt</strong> ↔ <strong>Vắng</strong>.</p>

      <div id="attendance-roster-list" class="ap-att-modal-roster">
        ${activeStudents.length === 0 ? `
          <div class="ap-att-empty"><i class="fa-solid fa-users-slash" aria-hidden="true"></i><strong>Không có học sinh đang học trong lớp này.</strong></div>
        ` : activeStudents.map(s => {
          const isChecked = hasPreRecorded ? s.isPresent : true
          const initials = s.fullName ? s.fullName.split(' ').filter(Boolean).map(n => n[0]).join('').substring(0, 2).toUpperCase() : 'HS'
          const isPaid = s.paymentStatus === 'paid'
          const sid = escapeHtml(String(s.studentId || ''))
          return `
            <label class="attendance-roster-item ${isChecked ? 'present' : ''}" id="att-item-${sid}">
              <input type="checkbox" class="attendance-check-box" data-student-id="${sid}" data-is-paid="${isPaid}" ${isChecked ? 'checked' : ''}>
              <span class="avatar-circle" aria-hidden="true">${escapeHtml(initials)}</span>
              <span class="ap-student-details">
                <span class="attendance-student-name">${escapeHtml(s.fullName)}</span>
                <span class="attendance-student-sub">${escapeHtml(s.username)}</span>
              </span>
              ${isPaid ? '<span class="ap-att-paid" title="Học sinh đã đóng học phí cho buổi này"><i class="fa-solid fa-circle-check" aria-hidden="true"></i><span class="ap-att-paid-text"> Đã đóng</span></span>' : ''}
              <span class="att-status-pill badge ${isChecked ? 'badge-present' : 'badge-absent'}">${isChecked ? 'Có mặt' : 'Vắng'}</span>
            </label>
          `
        }).join('')}
      </div>

      <label class="ap-att-modal-field">
        <span>Nội dung buổi học <em>(tuỳ chọn)</em></span>
        <input type="text" id="attendance-session-note" class="form-input" placeholder="Ví dụ: Ôn tập cực trị hàm số, đề 15 phút..." value="${escapeHtml(attendanceData?.session?.note || '')}">
      </label>

      <div class="ap-att-modal-foot">
        <label class="ap-att-modal-tg">
          <input type="checkbox" id="cb-send-telegram-recap" checked>
          <span>Gửi tóm tắt vào nhóm Telegram lớp</span>
        </label>
        <span class="ap-att-modal-fee"><i class="fa-solid fa-coins" aria-hidden="true"></i> ${fee.toLocaleString('vi-VN')}đ/buổi · vắng không tính phí</span>
      </div>
    </div>
  `
}

// MODAL ĐIỂM DANH CHUẨN ĐẶC TẢ
async function showAttendanceModal(classId, currentClass, initialDate) {
  const today = isAdminProUI() ? vnTodayISO() : new Date().toISOString().split('T')[0]
  const targetDate = initialDate || today

  // Load existing session for this date
  showToast('Đang tải danh sách học sinh...', 'info')
  let attendanceData = null
  try {
    attendanceData = await api.getAttendance(classId, targetDate)
  } catch (err) {
    console.warn('Failed to load attendance:', err)
  }

  const isEditMode = !!(attendanceData?.session)
  const students = attendanceData?.students || []
  // Only present active students, or students who already have a record/session for this date
  const activeStudents = students.filter(s => s.status === 'ACTIVE' || s.recordId || s.isPresent)

  // Pre-calculate present count
  const hasPreRecorded = activeStudents.some(s => s.isPresent)
  let initialPresentCount = activeStudents.filter(s => s.isPresent).length
  if (!hasPreRecorded) {
    // Default in create mode with no pre-scheduled sessions: all present
    initialPresentCount = activeStudents.length
  }

  const percent = activeStudents.length > 0 ? Math.round((initialPresentCount / activeStudents.length) * 100) : 0

  const bodyHTML = isAdminProUI() ? renderProAttendanceModalBody({ currentClass, attendanceData, activeStudents, hasPreRecorded, initialPresentCount, percent, targetDate, today, isEditMode }) : `
    <div style="display:flex; flex-direction:column; gap:16px;">
      <!-- Date Picker & Mode Banner -->
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; background:#f8fafc; padding:14px 16px; border-radius:12px; border:1px solid #e2e8f0;">
        <div style="display:flex; align-items:center; gap:10px;">
          <label style="font-size:13px; font-weight:700; color:#334155;">
            <i class="fa-regular fa-calendar" style="color:#0066cc;"></i> Ngày điểm danh:
          </label>
          <input type="date" id="attendance-session-date-input" value="${targetDate}" max="${today}" style="padding:6px 12px; border:1px solid #cbd5e1; border-radius:8px; font-size:13px; font-weight:600; outline:none; background:#ffffff; color:#0f172a;">
        </div>
        <div id="attendance-mode-badge">
          ${isEditMode ? `
            <span class="badge" style="background:#e0f2fe; color:#0369a1; border:1px solid #bae6fd;">
              <i class="fa-solid fa-pen-to-square"></i> Chế độ: Sửa điểm danh
            </span>
          ` : `
            <span class="badge badge-paid">
              <i class="fa-solid fa-plus"></i> Chế độ: Điểm danh mới
            </span>
          `}
        </div>
      </div>

      <!-- Quick Toolbar: Select All / Deselect All + Realtime Counter -->
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
        <div style="display:flex; gap:8px;">
          <button type="button" id="btn-att-select-all" class="btn-secondary" style="padding:6px 12px; font-size:12px; font-weight:600; border-radius:8px; cursor:pointer;">
            <i class="fa-solid fa-check-double"></i> Chọn tất cả
          </button>
          <button type="button" id="btn-att-deselect-all" class="btn-secondary" style="padding:6px 12px; font-size:12px; font-weight:600; border-radius:8px; cursor:pointer;">
            <i class="fa-solid fa-xmark"></i> Bỏ chọn tất cả
          </button>
        </div>
        <div>
          <span id="attendance-realtime-counter" class="badge badge-present" style="font-size:13px; padding:6px 14px;">
            Có mặt <strong id="att-present-num">${initialPresentCount}</strong> / ${activeStudents.length} (${percent}%)
          </span>
        </div>
      </div>

      <!-- Student List Checklist -->
      <div id="attendance-roster-list" style="max-height:360px; overflow-y:auto; padding:2px;">
        ${activeStudents.length === 0 ? `
          <div style="text-align:center; padding:32px; color:#64748b; font-size:13px;">
            Không có học sinh nào đang hoạt động trong lớp học này.
          </div>
        ` : activeStudents.map(s => {
          const isChecked = hasPreRecorded ? s.isPresent : true
          const initials = s.fullName ? s.fullName.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() : 'HS'
          const isPaid = s.paymentStatus === 'paid'

          return `
            <div class="attendance-roster-item ${isChecked ? 'present' : ''}" id="att-item-${s.studentId}">
              <div class="attendance-roster-info">
                <input type="checkbox" class="attendance-check-box" data-student-id="${s.studentId}" data-is-paid="${isPaid}" ${isChecked ? 'checked' : ''}>
                <div class="avatar-circle" style="width:36px; height:36px; font-size:13px; background:#eff6ff; color:#0066cc; flex-shrink:0;">${initials}</div>
                <div style="min-width:0; flex:1;">
                  <div class="attendance-student-name">${escapeHtml(s.fullName)}</div>
                  <div class="attendance-student-sub">${escapeHtml(s.username)}</div>
                </div>
              </div>
              <div class="attendance-roster-actions">
                ${isPaid ? `
                  <span class="badge badge-paid" title="Học sinh này đã đóng học phí cho buổi học này">
                    <i class="fa-solid fa-circle-check"></i> Đã đóng
                  </span>
                ` : ''}
                <span class="att-status-pill badge ${isChecked ? 'badge-present' : 'badge-absent'}">
                  ${isChecked ? 'Có mặt' : 'Vắng'}
                </span>
              </div>
            </div>
          `
        }).join('')}
      </div>

      <!-- Note Input -->
      <div>
        <label style="font-size:13px; font-weight:600; color:#334155; display:block; margin-bottom:6px;">
          Ghi chú buổi học (tùy chọn)
        </label>
        <input type="text" id="attendance-session-note" class="form-input" placeholder="Ví dụ: Ôn tập chương 1, bài thi thử..." value="${escapeHtml(attendanceData?.session?.note || '')}">
      </div>

      <!-- Telegram Send Option -->
      <div style="display:flex; align-items:center; gap:8px;">
        <input type="checkbox" id="cb-send-telegram-recap" style="width:16px; height:16px; accent-color:#0066cc; cursor:pointer;" checked>
        <label for="cb-send-telegram-recap" style="font-size:13px; color:#334155; cursor:pointer; font-weight:500;">
          Gửi thông báo tóm tắt sĩ số buổi học vào nhóm Telegram lớp (nếu có liên kết)
        </label>
      </div>
    </div>
  `

  openModal(
    `Điểm danh: ${currentClass.name}`,
    bodyHTML,
    async () => {
      const dateInput = document.getElementById('attendance-session-date-input')
      const noteInput = document.getElementById('attendance-session-note')
      const tgCheckbox = document.getElementById('cb-send-telegram-recap')
      
      const sessionDate = dateInput?.value || today
      const note = noteInput?.value?.trim() || ''
      const sendTelegram = tgCheckbox?.checked ?? true

      // Collect records
      const checkboxes = document.querySelectorAll('#modal-container .attendance-check-box')
      const records = Array.from(checkboxes).map(cb => ({
        studentId: cb.getAttribute('data-student-id'),
        isPresent: cb.checked
      }))

      // Warning check: if user uncheck someone who is paid
      let hasUncheckedPaidStudent = false
      checkboxes.forEach(cb => {
        const isPaid = cb.getAttribute('data-is-paid') === 'true'
        if (isPaid && !cb.checked) {
          hasUncheckedPaidStudent = true
        }
      })

      if (hasUncheckedPaidStudent) {
        if (!(await mochiConfirm({
          title: 'Cảnh báo học phí',
          message: 'Cảnh báo: Có học sinh đã ĐÓNG HỌC PHÍ bị đánh dấu vắng mặt. Bạn có chắc chắn muốn bỏ tích học sinh này không?',
          confirmLabel: 'Tiếp tục',
          tone: 'warning'
        }))) {
          return false
        }
      }

      showToast('Đang lưu dữ liệu điểm danh...', 'info')
      try {
        await api.saveAttendance({
          classId,
          sessionDate,
          note,
          records,
          sendTelegram
        })

        showToast('Điểm danh thành công!', 'success')
        attendanceDayCache.clear()

        // Refresh attendance + học phí liên quan + KPI (không quét các tab khác)
        await Promise.all([
          loadAttendanceScope(classId, currentClass, true),
          loadStudentsScope(classId, currentClass, true),
          loadKpiStats(classId, true),
        ])
        return true
      } catch (err) {
        showToast(`Lưu điểm danh thất bại: ${err.message}`, 'error')
        return false
      }
    },
    isAdminProUI() ? { confirmLabel: '<i class="fa-solid fa-floppy-disk"></i> Lưu điểm danh', contentClass: 'ap-att-modal-shell', shellFlex: true, contentStyle: 'display:flex; flex-direction:column; max-height:min(92vh, 860px);', bodyStyle: 'flex:1 1 auto; min-height:0; overflow-y:auto; margin-bottom:12px; padding-right:4px;' } : {}
  )

  // Attach real-time event handlers inside modal
  setTimeout(() => {
    const listEl = document.getElementById('attendance-roster-list')
    const dateInput = document.getElementById('attendance-session-date-input')

    // 1. Date change handler: re-fetch attendance for selected date
    if (dateInput) {
      dateInput.onchange = () => {
        const newDate = dateInput.value
        if (newDate) {
          closeModal()
          showAttendanceModal(classId, currentClass, newDate)
        }
      }
    }

    // 2. Real-time counter updater
    const updateRealtimeCounter = () => {
      const cbs = document.querySelectorAll('#modal-container .attendance-check-box')
      const checked = Array.from(cbs).filter(c => c.checked).length
      const total = cbs.length
      const pct = total > 0 ? Math.round((checked / total) * 100) : 0

      const numEl = document.getElementById('att-present-num')
      const counterEl = document.getElementById('attendance-realtime-counter')
      if (numEl) numEl.textContent = checked
      if (counterEl) {
        counterEl.innerHTML = `Có mặt <strong id="att-present-num">${checked}</strong> / ${total} (${pct}%)`
      }
    }

    // 3. Checkbox toggles
    document.querySelectorAll('#modal-container .attendance-check-box').forEach(cb => {
      cb.onchange = () => {
        const parentItem = cb.closest('.attendance-roster-item')
        const pill = parentItem?.querySelector('.att-status-pill')

        if (cb.checked) {
          parentItem?.classList.add('present')
          if (pill) {
            pill.className = 'att-status-pill badge badge-present'
            pill.textContent = 'Có mặt'
          }
        } else {
          parentItem?.classList.remove('present')
          if (pill) {
            pill.className = 'att-status-pill badge badge-absent'
            pill.textContent = 'Vắng'
          }
        }
        updateRealtimeCounter()
      }
    })

    // 4. Select all
    const selectAllBtn = document.getElementById('btn-att-select-all')
    if (selectAllBtn) {
      selectAllBtn.onclick = () => {
        document.querySelectorAll('#modal-container .attendance-check-box').forEach(cb => {
          cb.checked = true
          const parentItem = cb.closest('.attendance-roster-item')
          const pill = parentItem?.querySelector('.att-status-pill')
          parentItem?.classList.add('present')
          if (pill) {
            pill.className = 'att-status-pill badge badge-present'
            pill.textContent = 'Có mặt'
          }
        })
        updateRealtimeCounter()
      }
    }

    // 5. Deselect all
    const deselectAllBtn = document.getElementById('btn-att-deselect-all')
    if (deselectAllBtn) {
      deselectAllBtn.onclick = () => {
        document.querySelectorAll('#modal-container .attendance-check-box').forEach(cb => {
          cb.checked = false
          const parentItem = cb.closest('.attendance-roster-item')
          const pill = parentItem?.querySelector('.att-status-pill')
          parentItem?.classList.remove('present')
          if (pill) {
            pill.className = 'att-status-pill badge badge-absent'
            pill.textContent = 'Vắng'
          }
        })
        updateRealtimeCounter()
      }
    }
  }, 100)
}

// ---------------------------------------------------------
// TAB 3 BINDINGS: HỌC PHÍ & CÔNG NỢ
// ---------------------------------------------------------
function bindTuitionTabEvents(classId, currentClass) {
  // Quick edit tuition fee
  const quickEditBtn = document.getElementById('btn-quick-edit-tuition')
  if (quickEditBtn) {
    quickEditBtn.onclick = () => showEditClassModal(currentClass)
  }

  // Top-up wallet moved here from Students tab
  document.querySelectorAll('.btn-add-balance-class-tab').forEach(btn => {
    btn.onclick = () => {
      const studentId = btn.getAttribute('data-id')
      window._refreshClassDetailsTab = (sId, newBal) => {
        if (sId && newBal !== undefined) {
          const cachedItem = cachedClassStudents.find(s => s.id === sId || s.studentId === sId)
          if (cachedItem) cachedItem.balance = newBal
          const stateItem = state.students.find(s => s.id === sId)
          if (stateItem) stateItem.balance = newBal
        }
        refreshClassData(classId, currentClass)
      }
      showAddBalanceModal(studentId)
    }
  })

  // Edit wallet balance directly (next to Top-up)
  document.querySelectorAll('.btn-edit-balance-class-tab').forEach(btn => {
    btn.onclick = () => {
      const studentId = btn.getAttribute('data-id')
      // showEditBalanceModal tra cứu state.students — đảm bảo HS của lớp có mặt trong đó
      if (!state.students.some(s => s.id === studentId)) {
        const debt = (cachedDebtSummary || []).find(s => s.studentId === studentId)
        if (debt) {
          state.students.push({ id: studentId, fullName: debt.fullName, username: debt.username, balance: debt.balance || 0 })
        }
      }
      window._refreshClassDetailsTab = () => {
        refreshClassData(classId, currentClass)
      }
      showEditBalanceModal(studentId)
    }
  })

  // Collect single student's debt
  document.querySelectorAll('.btn-collect-student-tuition').forEach(btn => {
    btn.onclick = () => withBusyButton(btn, async () => {
      const studentId = btn.getAttribute('data-student-id')
      const studentName = btn.getAttribute('data-student-name')
      const debt = Number(btn.getAttribute('data-debt') || 0)

      if (!(await mochiConfirm({
        title: 'Xác nhận thu học phí',
        message: `Xác nhận đã thu toàn bộ học phí nợ (${debt.toLocaleString('vi-VN')} VND) của học sinh "${studentName}"?`,
        confirmLabel: 'Xác nhận thu',
        tone: 'danger'
      }))) return

      showToast('Đang cập nhật trạng thái học phí...', 'info')
      try {
        await api.markStudentTuitionPaid(classId, studentId)
        showToast(`Đã thu toàn bộ nợ của học sinh ${studentName}`, 'success')
        await Promise.all([loadStudentsScope(classId, currentClass, true), loadKpiStats(classId, true)])
      } catch (err) {
        showToast(`Thu học phí thất bại: ${err.message}`, 'error')
      }
    })
  })

  // Collect all debt for entire class
  const collectAllBtn = document.getElementById('btn-collect-all-class-tuition')
  if (collectAllBtn) {
    collectAllBtn.onclick = async () => {
      if (collectAllBtn.disabled) return
      if (!(await mochiConfirm({
        title: 'Xác nhận thu học phí',
        message: 'Bạn có chắc chắn muốn đánh dấu đã đóng học phí cho TẤT CẢ các học sinh còn nợ trong lớp?',
        confirmLabel: 'Xác nhận thu',
        tone: 'danger'
      }))) return

      collectAllBtn.disabled = true
      collectAllBtn.style.opacity = '0.6'
      collectAllBtn.style.cursor = 'wait'
      showToast('Đang xử lý thu toàn bộ nợ của lớp...', 'info')

      // Chụp tên trước khi refresh để vẫn hiển thị được học sinh bị skip
      // kể cả khi cache học sinh/debt vừa bị thay mới.
      const nameById = new Map(
        (cachedDebtSummary || []).map(d => [d.studentId, d.fullName || d.username || ''])
      )
      try {
        const result = await api.collectClassTuition(classId)
        const collected = Array.isArray(result?.collected) ? result.collected : []
        const skipped = Array.isArray(result?.skipped) ? result.skipped : []
        const totalAmount = collected.reduce((sum, item) => sum + Number(item.amount || 0), 0)

        await Promise.all([loadStudentsScope(classId, currentClass, true), loadKpiStats(classId, true)])

        if (skipped.length > 0) {
          const skippedRows = skipped.map(item => {
            const studentId = item?.studentId ? String(item.studentId) : ''
            const cachedStudent = state.students.find(s => s.id === studentId)
            const displayName = nameById.get(studentId) || cachedStudent?.fullName || cachedStudent?.username || studentId || 'Không xác định'
            const reason = item?.reason ? String(item.reason) : 'Không rõ lý do'
            return `
              <li style="display:flex; gap:10px; align-items:flex-start; padding:8px 0; border-bottom:1px solid #f1f5f9;">
                <i class="fa-solid fa-circle-exclamation" style="color:#dc2626; margin-top:3px;"></i>
                <div style="flex:1;">
                  <div style="font-weight:700; color:#0f172a; font-size:13px;">${escapeHtml(displayName)}</div>
                  <div style="font-size:12px; color:#b91c1c;">${escapeHtml(reason)}</div>
                  ${studentId && displayName !== studentId ? `<div style="font-size:11px; color:#94a3b8;">ID: ${escapeHtml(studentId)}</div>` : ''}
                </div>
              </li>
            `
          }).join('')

          openModal('Kết quả thu học phí', `
            <div style="display:flex; flex-direction:column; gap:14px;">
              <div style="background:#ecfdf5; border:1px solid #a7f3d0; border-radius:10px; padding:12px 14px; color:#065f46; font-size:13px;">
                Đã thu <strong>${collected.length}</strong> học sinh
                (<strong>${totalAmount.toLocaleString('vi-VN')} VND</strong>).
                Bỏ qua <strong>${skipped.length}</strong> học sinh.
              </div>
              <div>
                <div style="font-weight:700; color:#0f172a; font-size:13px; margin-bottom:6px;">Học sinh bị bỏ qua:</div>
                <ul style="list-style:none; margin:0; padding:0; max-height:320px; overflow-y:auto;">
                  ${skippedRows}
                </ul>
              </div>
            </div>
          `, () => true, {
            showCancel: false,
            confirmLabel: 'Đóng',
            contentStyle: 'max-width:640px;',
          })
        } else {
          showToast(
            `Đã thu toàn bộ nợ của ${collected.length} học sinh (${totalAmount.toLocaleString('vi-VN')} VND)`,
            'success'
          )
        }
      } catch (err) {
        showToast(`Xử lý thất bại: ${err.message}`, 'error')
      } finally {
        collectAllBtn.disabled = false
        collectAllBtn.style.opacity = ''
        collectAllBtn.style.cursor = ''
      }
    }
  }

  // View detailed sessions for student
  document.querySelectorAll('.btn-view-student-sessions').forEach(btn => {
    btn.onclick = () => {
      const studentId = btn.getAttribute('data-student-id')
      const studentName = btn.getAttribute('data-student-name')
      showStudentSessionDebtModal(classId, currentClass, studentId, studentName)
    }
  })

  // Waive all unpaid debt of a student
  document.querySelectorAll('.btn-waive-student-tuition').forEach(btn => {
    btn.onclick = () => withBusyButton(btn, async () => {
      const studentId = btn.getAttribute('data-student-id')
      const studentName = btn.getAttribute('data-student-name')
      const reason = await mochiPrompt({
        title: 'Miễn học phí',
        message: `Nhập lý do miễn học phí cho "${studentName}" (để trống nếu không cần):`,
        label: 'Lý do miễn học phí',
        defaultValue: '',
        confirmLabel: 'Tiếp tục',
        tone: 'warning'
      })
      if (reason === null) return
      if (!(await mochiConfirm({
        title: 'Xác nhận miễn học phí',
        message: `Xác nhận MIỄN toàn bộ nợ còn lại của "${studentName}"?`,
        confirmLabel: 'Xác nhận miễn',
        tone: 'danger'
      }))) return
      showToast('Đang miễn học phí...', 'info')
      try {
        await api.waiveTuition({ classId, studentId, reason: reason || '' })
        showToast(`Đã miễn nợ cho ${studentName}`, 'success')
        await Promise.all([loadStudentsScope(classId, currentClass, true), loadKpiStats(classId, true)])
      } catch (err) {
        showToast(`Miễn thất bại: ${err.message}`, 'error')
      }
    })
  })

  // Open global ledger page filtered to this class
  const gotoLedger = document.getElementById('btn-goto-ledger')
  if (gotoLedger) {
    gotoLedger.onclick = () => {
      window.location.hash = `#tuition-ledger?classId=${classId}`
    }
  }

  // Export debt + transactions to CSV
  const exportBtn = document.getElementById('btn-tuition-export')
  if (exportBtn) {
    exportBtn.onclick = () => exportTuitionCsv(classId, currentClass)
  }
}

// Modal xem chi tiết từng buổi học và toggle trạng thái đóng tiền của học sinh
function showStudentSessionDebtModal(classId, currentClass, studentId, studentName) {
  const student = (cachedDebtSummary || []).find(s => s.studentId === studentId)
  const sessions = student?.sessions || []

  const bodyHTML = `
    <div style="display:flex; flex-direction:column; gap:16px;">
      <div style="display:flex; justify-content:space-between; align-items:center; background:#f8fafc; padding:12px 16px; border-radius:12px; border:1px solid #e2e8f0; flex-wrap:wrap; gap:12px;">
        <div>
          <div style="font-weight:700; color:#0f172a; font-size:15px;">${escapeHtml(studentName)}</div>
          <div style="font-size:12px; color:#64748b;">Tổng số buổi tham gia: ${sessions.length} buổi</div>
        </div>
        <div style="display:flex; align-items:center; gap:16px;">
          <div style="text-align:right;">
            <div style="font-size:11px; color:#64748b; font-weight:600; text-transform:uppercase;">Còn nợ</div>
            <strong style="color:#b45309; font-size:16px; font-family:var(--font-heading);">${(student?.unpaidDebt || 0).toLocaleString('vi-VN')} VND</strong>
          </div>
          <a href="#student-details?studentId=${studentId}&classId=${classId}" onclick="closeModal()" class="btn-secondary" style="font-size:12px; padding:6px 12px; border-radius:8px; display:inline-flex; align-items:center; gap:6px; text-decoration:none; font-weight:600; color:#0066cc; background:#ffffff; border:1px solid #cbd5e1;" title="Mở lịch học cá nhân của học sinh">
            <i class="fa-regular fa-calendar-check"></i> Mở lịch học học sinh
          </a>
        </div>
      </div>

      <div style="max-height:340px; overflow-y:auto; border:1px solid #e2e8f0; border-radius:10px;">
        <table class="data-table" style="margin:0;">
          <thead>
            <tr>
              <th>Ngày học</th>
              <th>Học phí</th>
              <th>Trạng thái</th>
              <th style="text-align:center;">Thao tác</th>
            </tr>
          </thead>
          <tbody>
            ${sessions.length === 0 ? `
              <tr>
                <td colspan="4" style="text-align:center; padding:24px; color:#64748b;">Chưa có buổi học nào.</td>
              </tr>
            ` : sessions.map(sess => {
              const [y, m, d] = (sess.sessionDate || '').split('-')
              const formattedDate = d && m && y ? `${d}/${m}/${y}` : sess.sessionDate
              const isPaid = sess.paymentStatus === 'paid'
              const isWaived = sess.paymentStatus === 'waived'

              return `
                <tr>
                  <td>
                    <div style="font-weight:600; color:#0f172a;">${formattedDate}</div>
                    ${sess.sessionNote ? `<div style="font-size:11px; color:#64748b;">${escapeHtml(sess.sessionNote)}</div>` : ''}
                  </td>
                  <td>
                    <strong>${(sess.feeAmount || 0).toLocaleString('vi-VN')} đ</strong>
                  </td>
                  <td>
                    <span class="badge ${isPaid ? 'badge-paid' : (isWaived ? 'badge-waived' : 'badge-unpaid')}">
                      ${isPaid ? 'Đã đóng' : (isWaived ? 'Được miễn' : 'Chưa đóng')}
                    </span>
                  </td>
                  <td style="text-align:center;">
                    <button class="btn-toggle-session-payment btn-secondary" data-record-id="${sess.recordId || ''}" data-student-id="${studentId}" data-session-date="${sess.sessionDate}" data-current-status="${sess.paymentStatus}" style="padding:4px 10px; font-size:11px; border-radius:6px; cursor:pointer; font-weight:600;">
                      ${isPaid ? 'Đổi sang Chưa đóng' : 'Đánh dấu Đã đóng'}
                    </button>
                    ${(!isPaid && !isWaived) ? `
                      <button class="btn-waive-session-payment btn-secondary" data-record-id="${sess.recordId || ''}" style="padding:4px 10px; font-size:11px; border-radius:6px; cursor:pointer; font-weight:600; margin-left:6px;" title="Miễn buổi này">
                        Miễn
                      </button>
                    ` : ''}
                  </td>
                </tr>
              `
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `

  openModal(`Chi tiết học phí: ${studentName}`, bodyHTML)

  setTimeout(() => {
    document.querySelectorAll('.btn-toggle-session-payment').forEach(btn => {
      btn.onclick = async () => {
        const recordId = btn.getAttribute('data-record-id')
        const studentIdAttr = btn.getAttribute('data-student-id') || studentId
        const sessionDate = btn.getAttribute('data-session-date')
        const currentStatus = btn.getAttribute('data-current-status')
        const nextStatus = currentStatus === 'paid' ? 'unpaid' : 'paid'

        showToast('Đang cập nhật...', 'info')
        try {
          await api.markTuitionPaid({
            classId,
            studentId: studentIdAttr,
            sessionDate,
            status: nextStatus,
            isPaid: nextStatus === 'paid',
            recordIds: recordId ? [recordId] : []
          })
          showToast('Đã cập nhật trạng thái buổi học', 'success')
          closeModal()
          await Promise.all([loadStudentsScope(classId, currentClass, true), loadKpiStats(classId, true)])
        } catch (err) {
          showToast(`Lỗi: ${err.message}`, 'error')
        }
      }
    })
    document.querySelectorAll('.btn-waive-session-payment').forEach(btn => {
      btn.onclick = () => withBusyButton(btn, async () => {
        const recordId = btn.getAttribute('data-record-id')
        if (!recordId) return
        const reason = await mochiPrompt({
          title: 'Miễn học phí',
          message: 'Nhập lý do miễn buổi này (để trống nếu không cần):',
          label: 'Lý do miễn học phí',
          defaultValue: '',
          confirmLabel: 'Xác nhận miễn',
          tone: 'warning'
        })
        if (reason === null) return
        showToast('Đang miễn buổi học...', 'info')
        try {
          await api.waiveTuition({ recordIds: [recordId], reason: reason || '' })
          showToast('Đã miễn buổi học', 'success')
          closeModal()
          await Promise.all([loadStudentsScope(classId, currentClass, true), loadKpiStats(classId, true)])
        } catch (err) {
          showToast(`Lỗi: ${err.message}`, 'error')
        }
      })
    })
  }, 100)
}

const TUITION_TX_LABELS = {
  topup: 'Nạp ví',
  auto_deduct: 'Trừ ví (điểm danh)',
  refund: 'Hoàn tiền',
  manual_collect: 'Thu tay',
  waive: 'Miễn'
}

// In biên lai thu học phí (mở cửa sổ in)
function printTuitionReceipt(tx, currentClass) {
  const w = window.open('', '_blank', 'width=640,height=760')
  if (!w) {
    showToast('Trình duyệt chặn popup, hãy cho phép popup để in biên lai', 'error')
    return
  }
  const amountText = Number(tx.amount).toLocaleString('vi-VN')
  w.document.write(`
    <html><head><title>Biên lai ${escapeHtml(tx.receiptNo || '')}</title>
    <style>body{font-family:Arial,sans-serif;padding:32px;color:#111}h1{font-size:20px}.box{border:1px solid #333;border-radius:8px;padding:20px;margin-top:16px}table{width:100%;border-collapse:collapse;margin-top:12px}td{padding:8px;border-bottom:1px dotted #999;font-size:14px}.sign{display:flex;justify-content:space-between;margin-top:48px;font-size:13px}@media print{button{display:none}}</style>
    </head><body>
      <h1>BIÊN LAI HỌC PHÍ</h1>
      <div>Số biên lai: <strong>${escapeHtml(tx.receiptNo || '')}</strong></div>
      <div class="box"><table>
        <tr><td>Lớp</td><td><strong>${escapeHtml(currentClass?.name || '')}</strong></td></tr>
        <tr><td>Học sinh</td><td><strong>${escapeHtml(tx.studentName || '')}</strong></td></tr>
        <tr><td>Loại giao dịch</td><td>${escapeHtml(TUITION_TX_LABELS[tx.type] || tx.type)}</td></tr>
        <tr><td>Số tiền</td><td><strong>${amountText} VND</strong></td></tr>
        <tr><td>Thời gian</td><td>${escapeHtml(new Date(tx.createdAt).toLocaleString('vi-VN'))}</td></tr>
        <tr><td>Ghi chú</td><td>${escapeHtml(tx.note || '')}</td></tr>
      </table></div>
      <div class="sign"><span>Người nộp</span><span>Người thu</span></div>
      <br><button onclick="window.print()">In biên lai</button>
    </body></html>
  `)
  w.document.close()
}

// Xuất công nợ + giao dịch ra CSV
async function exportTuitionCsv(classId, currentClass) {
  showToast('Đang chuẩn bị file xuất...', 'info')
  try {
    const [txs] = await Promise.all([
      api.getTuitionTransactions(`classId=${classId}&limit=200`).catch(() => [])
    ])
    const debtList = (typeof cachedDebtSummary !== 'undefined' ? cachedDebtSummary : []) || []
    const lines = ['Lop,' + `"${(currentClass?.name || '').replace(/"/g, '""')}"`, '']
    lines.push('CONG NO THEO HOC SINH')
    lines.push('Ho ten,Tai khoan,So buoi da hoc,So du vi (VND),Da dong (buoi),Da dong (VND),Chua dong (buoi),Con no (VND)')
    debtList.forEach(s => {
      const paidMoney = s.paidAmount !== undefined ? s.paidAmount : ((s.paidSessions || 0) * (Number(currentClass?.tuitionFee) || 0))
      lines.push([s.fullName, s.username, s.attendedSessions || 0, s.balance || 0, s.paidSessions || 0, paidMoney, s.unpaidSessions || 0, s.unpaidDebt || 0].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
    })
    lines.push('', 'NO VA THU THEO THANG (tu diem danh)')
    lines.push('Thang,Luot hoc,Da thu (VND),Chua thu (VND),Mien (buoi)')
    const monthAgg = new Map()
    debtList.forEach(s => {
      ;(s.sessions || []).forEach(sess => {
        if (!sess.isPresent || !sess.sessionDate) return
        const key = String(sess.sessionDate).slice(0, 7)
        if (!/^\d{4}-\d{2}$/.test(key)) return
        if (!monthAgg.has(key)) monthAgg.set(key, { sessions: 0, paid: 0, debt: 0, waived: 0 })
        const m = monthAgg.get(key)
        m.sessions += 1
        if (sess.paymentStatus === 'waived') m.waived += 1
        else if (sess.isPaid) m.paid += Number(sess.feeAmount || 0)
        else m.debt += Number(sess.feeAmount || 0)
      })
    })
    Array.from(monthAgg.entries()).sort((a, b) => b[0].localeCompare(a[0])).forEach(([key, m]) => {
      lines.push([key, m.sessions, m.paid, m.debt, m.waived].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
    })
    lines.push('', 'SO GIAO DICH GAN NHAT')
    lines.push('Thoi gian,So bien lai,Hoc sinh,Loai,So tien,Ghi chu')
    ;(Array.isArray(txs) ? txs : []).forEach(t => {
      lines.push([new Date(t.createdAt).toLocaleString('vi-VN'), t.receiptNo || '', t.studentName || '', TUITION_TX_LABELS[t.type] || t.type, t.amount, (t.note || '').replace(/\r?\n/g, ' ')].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
    })
    const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `hoc-phi-${(currentClass?.name || 'lop').replace(/\s+/g, '-')}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 2000)
    showToast('Đã xuất file Excel (CSV)', 'success')
  } catch (err) {
    showToast(`Xuất thất bại: ${err.message}`, 'error')
  }
}

// ---------------------------------------------------------
// TAB BINDINGS: BÀI TẬP — sinh đề luyện bù từ chương yếu
// ---------------------------------------------------------
function bindHomeworkTabEvents(classId, currentClass) {
  document.querySelectorAll('.btn-class-homework-preview').forEach(button => {
    button.onclick = async () => {
      if (button.disabled || currentViewingClassId !== classId || activeTab !== 'homework' || state.user?.role !== 'ADMIN') return
      const homework = cachedHomeworks?.find(hw => hw.id === button.dataset.homeworkId)
      if (!homework) return
      button.disabled = true
      const userId = state.user?.id
      openModal(`Xem trước: ${escapeHtml(homework.title)}`, '<p id="class-homework-preview-loading">Đang tải nội dung đề bài...</p>', null, {
        cancelLabel: 'Đóng',
        contentClass: 'class-homework-preview-modal',
        contentStyle: 'max-width:900px;',
      })
      const loading = document.getElementById('class-homework-preview-loading')
      try {
        const detail = await api.getHomeworkDetail(homework.id)
        if (currentViewingClassId !== classId || activeTab !== 'homework' || state.user?.role !== 'ADMIN' || state.user?.id !== userId || !loading?.isConnected) return
        const body = document.getElementById('modal-container')?.querySelector('.modal-body')
        if (!body || !body.contains(loading)) return
        if (detail?.homework?.id !== homework.id || detail.homework.classId !== classId) throw new Error('Dữ liệu bài tập không hợp lệ.')
        const hasQuestions = Array.isArray(detail.questions) && detail.questions.length > 0
        body.innerHTML = `${hasQuestions ? `<div class="class-homework-print-actions" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
            <button type="button" class="btn-secondary" data-print-mode="student" style="width:auto;padding:7px 12px;font-size:13px;cursor:pointer;"><i class="fa-regular fa-file-pdf"></i> Xuất PDF đề trắng</button>
            <button type="button" class="btn-primary" data-print-mode="answer" style="width:auto;padding:7px 12px;font-size:13px;cursor:pointer;"><i class="fa-solid fa-file-pdf"></i> Xuất PDF kèm đáp án</button>
          </div>` : ''}<div style="line-height:1.6;">${renderHomeworkMarkdownPreview(detail.questions)}</div>`
        renderMath(body)
        body.querySelectorAll('[data-print-mode]').forEach(printBtn => {
          printBtn.onclick = async () => {
            if (printBtn.disabled || state.user?.role !== 'ADMIN' || state.user?.id !== userId) return
            const all = body.querySelectorAll('[data-print-mode]')
            all.forEach(b => { b.disabled = true })
            try {
              await exportExamPdf({
                title: detail.homework.title || homework.title,
                meta: { durationMinutes: detail.homework.durationMinutes },
                questions: detail.questions,
                mode: printBtn.dataset.printMode,
                role: state.user?.role,
                homework: detail.homework
              })
            } finally { all.forEach(b => { b.disabled = false }) }
          }
        })
      } catch (err) {
        if (loading?.isConnected && currentViewingClassId === classId && state.user?.id === userId) loading.textContent = `Không tải được nội dung đề bài: ${err.message || 'Vui lòng thử lại.'}`
      } finally { button.disabled = false }
    }
  })
  document.querySelectorAll('.btn-class-homework-download').forEach(button => {
    button.onclick = async () => {
      if (button.disabled || currentViewingClassId !== classId) return
      button.disabled = true
      try { await downloadHomeworkPdf(button.dataset.homeworkId) } finally { button.disabled = false }
    }
  })
  document.querySelectorAll('.btn-class-homework-results').forEach(button => {
    button.onclick = () => {
      const homework = cachedHomeworks?.find(hw => hw.id === button.dataset.homeworkId)
      if (homework && currentViewingClassId === classId) openClassHomeworkHistoryModal(classId, homework)
    }
  })
  const retryBtn = document.getElementById('btn-retry-class-homeworks')
  if (retryBtn) retryBtn.onclick = () => {
    retryBtn.disabled = true
    homeworkLoadError = ''
    const container = document.getElementById('class-tab-content-container')
    if (container) container.innerHTML = isAdminProUI() ? renderProHomeworkTabHTML(currentClass) : renderHomeworkTabHTML(currentClass)
    loadHomeworkScope(classId, currentClass, true)
  }
  const genBtn = document.getElementById('btn-generate-practice')
  if (!genBtn) return

  genBtn.onclick = () => {
    const modalHTML = `
      <div style="display:flex; flex-direction:column; gap:14px;">
        <p style="font-size:13px; color:#64748b; margin:0; line-height:1.5;">
          Hệ thống phân tích kết quả cả lớp <strong>${escapeHtml(currentClass.name)}</strong>, chia số câu theo mức độ yếu từng chương (ưu tiên câu dễ) rồi tạo đề <strong>Luyện tập</strong>.
        </p>
        <div>
          <label style="font-size:13px; font-weight:600; display:block; margin-bottom:6px;">Tổng số câu</label>
          <input type="number" id="modal-practice-total" class="form-input" min="3" max="50" value="10">
        </div>
        <div>
          <label style="font-size:13px; font-weight:600; display:block; margin-bottom:6px;">Tiêu đề (để trống để tự đặt)</label>
          <input type="text" id="modal-practice-title" class="form-input" placeholder="Ví dụ: Luyện bù tuần 6">
        </div>
      </div>
    `
    openModal('Tạo đề luyện bù', modalHTML, async () => {
      const total = Math.min(50, Math.max(3, parseInt(document.getElementById('modal-practice-total')?.value, 10) || 10))
      const title = document.getElementById('modal-practice-title')?.value.trim() || undefined
      try {
        showToast('Đang phân tích điểm yếu và bốc câu hỏi...', 'info')
        const res = await api.generatePractice({ classId, totalQuestions: total, title })
        showToast(res?.message || 'Đã tạo đề luyện bù!', 'success')
        await loadHomeworkScope(classId, currentClass, true)
        return true
      } catch (err) {
        showToast(`Tạo đề thất bại: ${err.message}`, 'error')
        return false
      }
    })
  }
}

// ---------------------------------------------------------
// TAB 5 BINDINGS: CÀI ĐẶT (SETTINGS)
// ---------------------------------------------------------
function bindSettingsTabEvents(classId, currentClass) {
  if (document.getElementById('class-public-intro-card')) bindClassPublicIntroCard(classId, currentClass)

  // 1. Update class settings form
  const form = document.getElementById('form-update-class-settings')
  if (form) {
    form.onsubmit = async (e) => {
      e.preventDefault()
      const name = document.getElementById('setting-class-name')?.value.trim()
      const tuitionFee = parseFloat(document.getElementById('setting-class-tuition')?.value) || 0
      const description = document.getElementById('setting-class-description')?.value.trim() || ''

      if (!name) {
        showToast('Tên lớp học không được để trống!', 'error')
        return
      }

      showToast('Đang cập nhật thông tin lớp...', 'info')
      try {
        const updated = await api.updateClass({
          classId,
          name,
          tuitionFee,
          description
        })

        // Update state
        Object.assign(currentClass, updated)
        showToast('Đã lưu thông tin lớp học thành công', 'success')
        window.location.reload()
      } catch (err) {
        showToast(`Cập nhật thất bại: ${err.message}`, 'error')
      }
    }
  }

  // 2. Telegram config
  bindTelegramConfigEvents(classId)
  bindZaloSettings(classId)

  // 3. Archive class button
  const archiveBtn = document.getElementById('btn-archive-class')
  if (archiveBtn) {
    archiveBtn.onclick = async () => {
      const isArchived = !currentClass.is_archived
      const actionText = isArchived ? 'lưu trữ' : 'hủy lưu trữ'
      if (!(await mochiConfirm({
        title: `Xác nhận ${actionText} lớp`,
        message: `Bạn có chắc muốn ${actionText} lớp học này?`,
        confirmLabel: actionText === 'lưu trữ' ? 'Lưu trữ' : 'Hủy lưu trữ',
        tone: 'primary'
      }))) return

      showToast(`Đang ${actionText} lớp học...`, 'info')
      try {
        await api.archiveClass(classId, isArchived)
        currentClass.is_archived = isArchived
        showToast(`Đã ${actionText} lớp học thành công`, 'success')
        window.location.reload()
      } catch (err) {
        showToast(`Thất bại: ${err.message}`, 'error')
      }
    }
  }

  // 4. Permanent delete class
  const deleteBtn = document.getElementById('btn-delete-class-permanent')
  if (deleteBtn) {
    deleteBtn.onclick = () => withBusyButton(deleteBtn, async () => {
      if (await mochiConfirm({
        title: 'Xóa vĩnh viễn lớp học?',
        message: `CẢNH BÁO NGUY HIỂM: Bạn có chắc chắn muốn xóa VĨNH VIỄN lớp học "${currentClass.name}"? Toàn bộ bài tập, dữ liệu điểm danh và thông tin lớp sẽ bị xóa hoàn toàn.`,
        confirmLabel: 'Xóa vĩnh viễn',
        tone: 'danger'
      })) {
        showToast('Đang xóa lớp học...', 'info')
        try {
          await api.deleteClass(classId)
          state.classes = state.classes.filter(c => c.id !== classId)
          showToast(`Đã xóa vĩnh viễn lớp ${currentClass.name}`, 'success')
          window.location.hash = '#classes-admin'
        } catch (err) {
          showToast(`Xóa thất bại: ${err.message}`, 'error')
        }
      }
    })
  }
}

// Modal sửa thông tin lớp (Header & Settings)
function showEditClassModal(currentClass) {
  const modalHTML = `
    <form id="edit-class-modal-form" onsubmit="return false;" style="display:flex; flex-direction:column; gap:16px;">
      <div>
        <label style="font-size:13px; font-weight:600; color:#334155; display:block; margin-bottom:6px;">Tên lớp học *</label>
        <input type="text" id="modal-edit-class-name" class="form-input" value="${escapeHtml(currentClass.name)}" required>
      </div>
      <div>
        <label style="font-size:13px; font-weight:600; color:#334155; display:block; margin-bottom:6px;">Học phí (VND/Buổi) *</label>
        <input type="number" id="modal-edit-class-tuition" class="form-input" min="0" value="${Number(currentClass.tuitionFee || 0)}" required>
      </div>
      <div>
        <label style="font-size:13px; font-weight:600; color:#334155; display:block; margin-bottom:6px;">Mô tả</label>
        <textarea id="modal-edit-class-desc" class="form-input" rows="3">${escapeHtml(currentClass.description || '')}</textarea>
      </div>
    </form>
  `

  openModal('Sửa thông tin lớp học', modalHTML, async () => {
    const name = document.getElementById('modal-edit-class-name')?.value.trim()
    const tuitionFee = parseFloat(document.getElementById('modal-edit-class-tuition')?.value) || 0
    const description = document.getElementById('modal-edit-class-desc')?.value.trim() || ''

    if (!name) {
      showToast('Tên lớp không được để trống!', 'error')
      return false
    }

    showToast('Đang cập nhật...', 'info')
    try {
      const updated = await api.updateClass({
        classId: currentClass.id,
        name,
        tuitionFee,
        description
      })

      Object.assign(currentClass, updated)
      showToast('Đã cập nhật thông tin lớp học', 'success')
      window.location.reload()
      return true
    } catch (err) {
      showToast(`Cập nhật thất bại: ${err.message}`, 'error')
      return false
    }
  })
}

// ---------------------------------------------------------
// TELEGRAM BOT HELPERS
// ---------------------------------------------------------
async function loadTelegramConfig(classId) {
  try {
    const config = await api.getTelegramConfig(classId)
    return config
  } catch (e) {
    console.error('Failed to load telegram config:', e)
    return null
  }
}

async function bindTelegramConfigEvents(classId) {
  const bodyEl = document.getElementById('telegram-config-body')
  if (!bodyEl) return

  const config = await loadTelegramConfig(classId)
  renderTelegramConfigUI(classId, config, bodyEl)

  bodyEl.querySelectorAll('.btn-copy-link').forEach(btn => {
    btn.onclick = () => {
      const text = btn.getAttribute('data-copy') || ''
      navigator.clipboard.writeText(text).then(() => {
        showToast('Đã sao chép lệnh vào clipboard', 'success')
      }).catch(() => {
        showToast('Sao chép thất bại', 'error')
      })
    }
  })
}

function renderTelegramConfigUI(classId, config, container) {
  const botUsername = (window.TELEGRAM_BOT_USERNAME || 'MyExamSystemBot').startsWith('@')
    ? window.TELEGRAM_BOT_USERNAME || 'MyExamSystemBot'
    : `@${window.TELEGRAM_BOT_USERNAME || 'MyExamSystemBot'}`

  if (!config) {
    container.innerHTML = `
      <div style="background:#f8fafc; border:1px dashed #cbd5e1; padding:18px; border-radius:12px;">
        <p style="margin:0 0 8px 0; color:#334155; font-weight:700;">Chưa liên kết Telegram</p>
        <p style="margin:0 0 12px 0; color:#64748b; font-size:13px; line-height:1.5;">
          Để nhận thông báo nộp bài và tóm tắt điểm danh, mời bot <strong>${botUsername}</strong> vào nhóm/kênh của lớp và gõ lệnh:
        </p>
        <div style="display:flex; align-items:center; gap:8px; background:#ffffff; border:1px solid #e2e8f0; padding:8px 12px; border-radius:8px; max-width:500px;">
          <code style="flex:1; font-family:monospace; color:#0f172a; font-size:13px;">/link ${classId}</code>
          <button class="btn-copy-link" data-copy="/link ${classId}" style="padding:6px 14px; font-size:12px; border-radius:8px; cursor:pointer; background:#0066cc; border:none; color:#ffffff; font-weight:600;">Copy</button>
        </div>
      </div>
    `
    return
  }

  const statusLabel = config.is_enabled ? 'Đang bật' : 'Đã tắt'
  const statusColor = config.is_enabled ? '#10b981' : '#94a3b8'

  container.innerHTML = `
    <div style="background:#f8fafc; border:1px solid #e2e8f0; padding:18px; border-radius:12px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:16px;">
        <div>
          <div style="color:#334155; font-weight:700; font-size:15px;">Nhóm/kênh: <span style="color:#0f172a;">${escapeHtml(config.chat_title || 'N/A')}</span></div>
          <div style="color:#64748b; font-size:13px; margin-top:4px;">Chat ID: <span style="font-family:monospace;">${escapeHtml(config.chat_id)}</span></div>
          <div style="color:#64748b; font-size:13px; margin-top:4px;">Trạng thái: <span style="color:${statusColor}; font-weight:700;">${statusLabel}</span></div>
        </div>
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          <button class="btn-toggle-telegram" data-enabled="${!config.is_enabled}" style="padding:8px 16px; font-size:13px; border-radius:8px; cursor:pointer; background:${config.is_enabled ? '#f1f5f9' : '#0066cc'}; border:none; color:${config.is_enabled ? '#0f172a' : '#ffffff'}; font-weight:600;">
            ${config.is_enabled ? 'Tắt thông báo' : 'Bật thông báo'}
          </button>
          <button class="btn-unlink-telegram" style="padding:8px 16px; font-size:13px; border-radius:8px; cursor:pointer; background:#fee2e2; border:1px solid #fecaca; color:#b91c1c; font-weight:600;">
            Hủy liên kết
          </button>
        </div>
      </div>
    </div>
  `

  const toggleBtn = container.querySelector('.btn-toggle-telegram')
  if (toggleBtn) {
    toggleBtn.onclick = async () => {
      const enabled = toggleBtn.getAttribute('data-enabled') === 'true'
      showToast('Đang cập nhật cấu hình Telegram...', 'info')
      try {
        const updated = await api.updateTelegramConfig({
          classId,
          chatId: config.chat_id,
          chatTitle: config.chat_title,
          isEnabled: enabled,
        })
        showToast('Đã cập nhật trạng thái thông báo', 'success')
        renderTelegramConfigUI(classId, updated, container)
      } catch (e) {
        showToast(`Cập nhật thất bại: ${e.message}`, 'error')
      }
    }
  }

  const unlinkBtn = container.querySelector('.btn-unlink-telegram')
  if (unlinkBtn) {
    unlinkBtn.onclick = async () => {
      if (!(await mochiConfirm({
        title: 'Hủy liên kết Telegram?',
        message: 'Bạn có chắc muốn hủy liên kết Telegram của lớp học này?',
        confirmLabel: 'Hủy liên kết',
        tone: 'primary'
      }))) return
      showToast('Đang hủy liên kết...', 'info')
      try {
        await api.deleteTelegramConfig(classId)
        showToast('Đã hủy liên kết Telegram', 'success')
        renderTelegramConfigUI(classId, null, container)
      } catch (e) {
        showToast(`Hủy liên kết thất bại: ${e.message}`, 'error')
      }
    }
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}
