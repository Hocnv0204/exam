import { renderSidebar, bindSidebarEvents } from '../components/sidebar.js'
import { renderNavbar } from '../components/navbar.js'
import { state } from '../state.js'
import { api } from '../api.js'
import { isAdminProUI } from '../ui-flag.js'
import { escapeHtml } from '../utils/download-helper.js'
import { mountGoogleAccountsPanel } from './google-accounts-modal.js'
import { mountZaloBotsPanel } from './zalo-bots-modal.js'
import { renderZaloCard, bindZaloSettings } from './class-zalo-settings.js'
import { renderTelegramCard, bindTelegramSettings } from './class-telegram-settings.js'

if (typeof document !== 'undefined' && document.head) {
  import('../../css/admin-pro/pages/integrations.css')
}

let activeSession = null

function getRequestedClassIdFromHash() {
  if (typeof window === 'undefined') return ''
  const raw = String(window.location?.hash || '').replace(/^#/, '')
  const qIdx = raw.indexOf('?')
  if (qIdx < 0) return ''
  const params = new URLSearchParams(raw.slice(qIdx + 1))
  return params.get('classId') || ''
}

function replaceIntegrationsClassQuery(classId) {
  if (typeof window === 'undefined' || !window.history?.replaceState) return
  const base = `${window.location?.pathname || ''}${window.location?.search || ''}`
  const nextHash = classId ? `#integrations?classId=${encodeURIComponent(classId)}` : '#integrations'
  window.history.replaceState(null, '', `${base}${nextHash}`)
}

function normalizeClassesList(res) {
  const raw = Array.isArray(res)
    ? res
    : (Array.isArray(res?.items) ? res.items : (Array.isArray(res?.classes) ? res.classes : []))
  return raw.map(c => ({
    ...c,
    id: c.id,
    name: c.name,
    gradeBlock: c.gradeBlock || c.grade_block || '',
    studentsCount: c.studentsCount || 0,
    tuitionFee: c.tuitionFee || 0
  }))
}

export function renderIntegrationsView() {
  const proUI = typeof isAdminProUI === 'function' && isAdminProUI()

  if (proUI) {
    return `
      <div class="app-layout admin-dark" id="integrations" data-route="integrations" data-role="ADMIN">
        ${renderSidebar('integrations')}
        <div class="main-content">
          ${renderNavbar('Tài chính & hệ thống / Kết nối & Bot')}
          <div class="content-body ap-integrations">
            <section class="ap-page-head ap-int-head">
              <div>
                <p class="ap-page-kicker">Tài chính &amp; hệ thống</p>
                <h1 class="ap-page-title">Kết nối &amp; Bot</h1>
                <p class="ap-page-desc">Quản lý tài khoản Google Meet, bot Zalo và nhóm Zalo/Telegram theo từng lớp học.</p>
              </div>
            </section>

            <div class="ap-int-top-grid">
              <section class="card ap-tab-card ap-int-panel" id="integrations-google-card" aria-labelledby="integrations-google-heading">
                <h2 class="ap-card-section-title ap-int-panel-title" id="integrations-google-heading">
                  <i class="fa-brands fa-google" aria-hidden="true"></i> Tài khoản Google (Meet)
                </h2>
                <div id="integrations-google-panel"></div>
              </section>

              <section class="card ap-tab-card ap-int-panel" id="integrations-zalo-bots-card" aria-labelledby="integrations-zalo-bots-heading">
                <h2 class="ap-card-section-title ap-int-panel-title" id="integrations-zalo-bots-heading">
                  <i class="fa-solid fa-robot" aria-hidden="true"></i> Bot Zalo
                </h2>
                <div id="integrations-zalo-bots-panel"></div>
              </section>
            </div>

            <section class="card ap-tab-card ap-int-class-section" id="integrations-class-section" aria-labelledby="integrations-class-heading">
              <div class="ap-int-class-head">
                <div>
                  <h2 class="ap-card-section-title ap-int-panel-title" id="integrations-class-heading">
                    <i class="fa-solid fa-comments" aria-hidden="true"></i> Nhóm Zalo &amp; Telegram theo lớp
                  </h2>
                  <p class="ap-int-class-sub">Chọn lớp học để liên kết hoặc cấu hình thông báo nhóm Zalo và Telegram.</p>
                </div>
                <div id="integrations-class-picker" class="ap-int-class-picker"></div>
              </div>
              <div id="integrations-class-panels" class="ap-int-class-panels"></div>
            </section>
          </div>
        </div>
      </div>
    `
  }

  return `
    <div class="app-layout">
      ${renderSidebar('integrations')}
      <div class="main-content">
        ${renderNavbar('Tài chính & hệ thống / Kết nối & Bot')}
        <div class="content-body">
          <div class="page-header">
            <div>
              <h1 class="page-title">Kết nối &amp; Bot</h1>
              <p class="page-description">Quản lý tài khoản Google Meet, bot Zalo và nhóm Zalo/Telegram theo từng lớp học.</p>
            </div>
          </div>

          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 360px), 1fr)); gap:20px; align-items:start; margin-bottom:20px;">
            <section class="card" id="integrations-google-card" style="padding:24px; border-radius:16px; min-width:0; box-sizing:border-box;">
              <h2 style="font-family:var(--font-heading); font-size:18px; font-weight:700; color:#0f172a; margin:0 0 16px 0; display:flex; align-items:center; gap:8px;">
                <i class="fa-brands fa-google" style="color:#2563eb;" aria-hidden="true"></i> Tài khoản Google (Meet)
              </h2>
              <div id="integrations-google-panel"></div>
            </section>

            <section class="card" id="integrations-zalo-bots-card" style="padding:24px; border-radius:16px; min-width:0; box-sizing:border-box;">
              <h2 style="font-family:var(--font-heading); font-size:18px; font-weight:700; color:#0f172a; margin:0 0 16px 0; display:flex; align-items:center; gap:8px;">
                <i class="fa-solid fa-robot" style="color:#0066cc;" aria-hidden="true"></i> Bot Zalo
              </h2>
              <div id="integrations-zalo-bots-panel"></div>
            </section>
          </div>

          <section class="card" id="integrations-class-section" style="padding:24px; border-radius:16px; min-width:0; box-sizing:border-box;">
            <div style="display:flex; align-items:flex-end; justify-content:space-between; flex-wrap:wrap; gap:14px; margin-bottom:18px;">
              <div>
                <h2 style="font-family:var(--font-heading); font-size:18px; font-weight:700; color:#0f172a; margin:0 0 4px 0; display:flex; align-items:center; gap:8px;">
                  <i class="fa-solid fa-comments" style="color:#0066cc;" aria-hidden="true"></i> Nhóm Zalo &amp; Telegram theo lớp
                </h2>
                <p style="margin:0; font-size:13px; color:#64748b;">Chọn lớp học để liên kết hoặc cấu hình thông báo nhóm Zalo và Telegram.</p>
              </div>
              <div id="integrations-class-picker" style="min-width:220px; max-width:100%;"></div>
            </div>
            <div id="integrations-class-panels" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 340px), 1fr)); gap:18px; align-items:start;"></div>
          </section>
        </div>
      </div>
    </div>
  `
}

export function showGoogleOAuthBanner(banner) {
  if (!activeSession || !activeSession.isAlive() || !activeSession.googlePanel) {
    return false
  }
  activeSession.googlePanel.setBanner(banner || null)
  return true
}

export function bindIntegrationsEvents() {
  bindSidebarEvents()

  if (activeSession) {
    activeSession.destroy()
    activeSession = null
  }

  const googlePanelEl = document.getElementById('integrations-google-panel')
  const zaloBotsPanelEl = document.getElementById('integrations-zalo-bots-panel')
  const classPickerEl = document.getElementById('integrations-class-picker')
  const classPanelsEl = document.getElementById('integrations-class-panels')
  if (!googlePanelEl || !zaloBotsPanelEl || !classPickerEl || !classPanelsEl) return

  const isPro = Boolean(document.getElementById('integrations-google-card')?.classList?.contains('ap-tab-card'))

  let destroyed = false
  let classLoadReqId = 0
  let zaloClassHandle = null
  let telegramClassHandle = null

  const isAlive = () => (
    !destroyed &&
    document.getElementById('integrations-google-panel') === googlePanelEl &&
    document.getElementById('integrations-zalo-bots-panel') === zaloBotsPanelEl &&
    document.getElementById('integrations-class-panels') === classPanelsEl
  )

  const destroyClassBindings = () => {
    zaloClassHandle?.destroy?.()
    zaloClassHandle = null
    telegramClassHandle?.destroy?.()
    telegramClassHandle = null
  }

  const googlePanel = mountGoogleAccountsPanel(googlePanelEl, {
    isPro,
    isActive: isAlive
  })

  const zaloBotsPanel = mountZaloBotsPanel(zaloBotsPanelEl, {
    isPro,
    isActive: isAlive,
    onChange: () => {
      if (!isAlive()) return
      zaloClassHandle?.reload?.()
    }
  })

  const mountClassCards = (classId) => {
    if (!isAlive() || !classId) return
    destroyClassBindings()
    classPanelsEl.innerHTML = `
      ${renderZaloCard(isPro, { showManageBots: false })}
      ${renderTelegramCard(isPro)}
    `
    zaloClassHandle = bindZaloSettings(classId)
    telegramClassHandle = bindTelegramSettings(classId)
  }

  const renderClassPicker = (classes, selectedId) => {
    const optionsHtml = classes.map(c => (
      `<option value="${escapeHtml(c.id)}" ${String(c.id) === String(selectedId) ? 'selected' : ''}>${escapeHtml(c.name || c.id)}</option>`
    )).join('')

    if (isPro) {
      classPickerEl.innerHTML = `
        <label for="integrations-class-select" class="ap-int-class-label">Chọn lớp học</label>
        <select id="integrations-class-select" class="form-input">${optionsHtml}</select>
      `
    } else {
      classPickerEl.innerHTML = `
        <label for="integrations-class-select" style="display:block; font-size:12px; font-weight:700; color:#475569; margin-bottom:4px;">Chọn lớp học</label>
        <select id="integrations-class-select" class="form-input" style="min-height:44px; min-width:220px; max-width:100%; padding:8px 12px; border:1px solid #cbd5e1; border-radius:8px; background:#ffffff; color:#0f172a; font-size:14px; font-weight:600; box-sizing:border-box;">${optionsHtml}</select>
      `
    }

    const selectEl = classPickerEl.querySelector?.('#integrations-class-select')
    if (selectEl) {
      selectEl.onchange = () => {
        if (!isAlive()) return
        const nextId = selectEl.value
        if (!nextId) return
        replaceIntegrationsClassQuery(nextId)
        mountClassCards(nextId)
      }
    }
  }

  const renderClassesLoading = () => {
    classPickerEl.innerHTML = ''
    classPanelsEl.innerHTML = isPro
      ? `<div class="ap-int-state" role="status">Đang tải danh sách lớp...</div>`
      : `<div role="status" style="padding:16px; border:1px dashed #cbd5e1; border-radius:12px; background:#f8fafc; color:#64748b; font-size:14px;">Đang tải danh sách lớp...</div>`
  }

  const renderClassesEmpty = () => {
    classPickerEl.innerHTML = ''
    classPanelsEl.innerHTML = isPro
      ? `<div class="ap-int-state">Chưa có lớp nào</div>`
      : `<div style="padding:16px; border:1px dashed #cbd5e1; border-radius:12px; background:#f8fafc; color:#64748b; font-size:14px;">Chưa có lớp nào</div>`
  }

  const renderClassesError = (message) => {
    classPickerEl.innerHTML = ''
    if (isPro) {
      classPanelsEl.innerHTML = `
        <div class="ap-int-state ap-int-state--error" role="alert">
          <div class="ap-int-state-title">
            <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>
            Không tải được danh sách lớp
          </div>
          <div>${escapeHtml(message)}</div>
          <button type="button" id="btn-integrations-classes-retry" class="btn-secondary">
            <i class="fa-solid fa-rotate-right" aria-hidden="true"></i> Thử lại
          </button>
        </div>
      `
    } else {
      classPanelsEl.innerHTML = `
        <div role="alert" style="padding:16px; border:1px solid #fecaca; border-radius:12px; background:#fef2f2; color:#b91c1c; font-size:13px; display:flex; flex-direction:column; gap:12px; align-items:flex-start;">
          <div><strong>Không tải được danh sách lớp:</strong> ${escapeHtml(message)}</div>
          <button type="button" id="btn-integrations-classes-retry" style="min-height:44px; padding:10px 16px; font-size:13px; border-radius:8px; cursor:pointer; background:#ffffff; border:1px solid #cbd5e1; color:#0f172a; font-weight:600; display:inline-flex; align-items:center; gap:6px;">
            <i class="fa-solid fa-rotate-right" aria-hidden="true"></i> Thử lại
          </button>
        </div>
      `
    }
    const retryBtn = classPanelsEl.querySelector?.('#btn-integrations-classes-retry')
    if (retryBtn) {
      retryBtn.onclick = () => loadClasses()
    }
  }

  const loadClasses = async () => {
    if (!isAlive()) return
    const myReqId = ++classLoadReqId
    destroyClassBindings()
    renderClassesLoading()

    try {
      let classes
      if (typeof api.getClasses === 'function') {
        const res = await api.getClasses('', { silent: true })
        if (!isAlive() || myReqId !== classLoadReqId) return
        classes = normalizeClassesList(res)
        state.classes = classes
      } else {
        classes = Array.isArray(state.classes) ? state.classes : []
      }

      if (!isAlive() || myReqId !== classLoadReqId) return
      if (!classes.length) {
        renderClassesEmpty()
        return
      }

      const requestedId = getRequestedClassIdFromHash()
      const matched = requestedId
        ? classes.find(c => String(c.id) === String(requestedId))
        : null
      const initialId = String(matched ? matched.id : classes[0].id)

      renderClassPicker(classes, initialId)
      mountClassCards(initialId)
    } catch (err) {
      if (!isAlive() || myReqId !== classLoadReqId) return
      renderClassesError(err?.message || 'Không thể tải danh sách lớp.')
    }
  }

  const onHashChange = () => {
    const route = String(window.location?.hash || '').replace(/^#/, '').split('?')[0]
    if (route !== 'integrations') {
      session.destroy()
    }
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('hashchange', onHashChange)
  }

  const session = {
    googlePanel,
    zaloBotsPanel,
    isAlive,
    destroy: () => {
      if (destroyed) return
      destroyed = true
      classLoadReqId++
      destroyClassBindings()
      googlePanel?.destroy?.()
      zaloBotsPanel?.destroy?.()
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('hashchange', onHashChange)
      }
      if (activeSession === session) {
        activeSession = null
      }
    }
  }

  activeSession = session
  loadClasses()
  return session
}
