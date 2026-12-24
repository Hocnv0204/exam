import { state } from '../../state.js'
import { api } from '../../api.js'
import { renderSidebar, bindSidebarEvents } from '../../components/sidebar.js'
import { renderNavbar } from '../../components/navbar.js'
import { buildPlaces } from '../../utils/guest-catalog.js'
import { escapeHtml as esc } from '../../utils/curriculum-search.js'
import { icon, loading, failure, createToaster, confirmDialog, openDialog, message } from './ui.js'

if (typeof document !== 'undefined' && document.head) {
  import('../../../css/admin-pro/pages/guest-site.css')
}

export const TABS = [
  { id: 'overview', label: 'Tổng quan', icon: 'house', subtitle: 'Hoạt động của khách, việc cần xử lý và độ phủ nội dung.' },
  { id: 'documents', label: 'Tài liệu', icon: 'file-lines', subtitle: 'PDF công khai, khách tải được mà không cần đăng nhập.' },
  { id: 'exams', label: 'Phòng thi', icon: 'file-pen', subtitle: 'Đề dành riêng cho khách, tách khỏi lớp đang dạy.' },
  { id: 'catalog', label: 'Mục lục', icon: 'folder', subtitle: 'Dùng chung cho tài liệu và phòng thi.' },
  { id: 'results', label: 'Kết quả thi', icon: 'chart-column', subtitle: 'Theo dõi lượt thi của tài khoản khách.' },
  { id: 'accounts', label: 'Tài khoản khách', icon: 'users', subtitle: 'Tạo tài khoản để khách đăng nhập và làm bài thi.' },
  { id: 'site', label: 'Trang giới thiệu', icon: 'globe', subtitle: 'Nội dung khách thấy đầu tiên khi vào site.' }
]

// Màn con mở từ một tab: ?tab=exams&view=exam&id=…
const SUBVIEWS = { documents: ['upload'], exams: ['copy', 'exam'], accounts: ['account'] }

let globScreens = null
try {
  // Vite tự mở rộng glob thành map chunk khi build, kể cả khi các file màn chưa tồn tại.
  globScreens = import.meta.glob(['./*.js', '!./index.js', '!./ui.js'])
} catch {
  globScreens = null
}

// Đường lùi cho môi trường Node test không có import.meta.glob.
const loadFallback = name => import(/* @vite-ignore */ `./${name}.js`)

const loadScreen = name => {
  if (globScreens) {
    const loader = globScreens[`./${name}.js`]
    if (!loader) return Promise.reject(new Error(`Màn "${name}" chưa được cài đặt.`))
    return loader()
  }
  return loadFallback(name)
}

export const screens = {
  overview: () => loadScreen('overview'),
  documents: () => loadScreen('documents'),
  upload: () => loadScreen('upload'),
  exams: () => loadScreen('exams'),
  copy: () => loadScreen('copy-exams'),
  exam: () => loadScreen('exam-detail'),
  catalog: () => loadScreen('catalog'),
  results: () => loadScreen('results'),
  accounts: () => loadScreen('accounts'),
  account: () => loadScreen('account-detail'),
  site: () => loadScreen('site-content')
}

export function resolveGuestSiteRoute(hash = globalThis.window?.location?.hash || '') {
  const query = String(hash || '').split('?')[1] || ''
  const params = new URLSearchParams(query)
  const rawTab = params.get('tab')
  const tab = TABS.find(t => t.id === rawTab) || TABS[0]
  const view = SUBVIEWS[tab.id]?.includes(params.get('view')) ? params.get('view') : tab.id
  return { tab, view, params }
}

export function renderGuestSiteView() {
  if (state.user?.role !== 'ADMIN') return '<p>Không có quyền truy cập.</p>'
  const { tab, view } = resolveGuestSiteRoute()
  return `<div class="app-layout admin-dark" data-role="ADMIN" data-route="admin-guest-portal">
    ${renderSidebar('admin-guest-portal')}
    <div class="main-content">${renderNavbar(`Site khách / ${tab.label}`)}
      <div class="content-body">
        <div id="guest-site" data-tab="${esc(tab.id)}" data-view="${esc(view)}">
          <nav class="gs-tabs" aria-label="Site khách">
            ${TABS.map(t => {
              const active = t.id === tab.id
              return `<a class="gs-tab${active ? ' is-active' : ''}" href="#admin-guest-portal?tab=${t.id}"${active ? ' aria-current="page"' : ''}>${icon(t.icon)}<span>${esc(t.label)}</span></a>`
            }).join('')}
          </nav>
          <header class="gs-head" data-gs-head></header>
          <div class="gs-body" data-gs-body></div>
          <div class="gs-toaster" data-gs-toaster aria-live="polite" aria-atomic="false"></div>
        </div>
      </div>
    </div>
  </div>`
}

let activeCleanup = null

export function bindGuestSiteEvents({ screenLoaders = screens } = {}) {
  const root = document.getElementById('guest-site')
  if (!root || state.user?.role !== 'ADMIN' || root.dataset.bound) return null

  activeCleanup?.()
  root.dataset.bound = 'true'
  bindSidebarEvents()

  root.querySelector?.('.gs-tab[aria-current="page"]')?.scrollIntoView?.({
    block: 'nearest',
    inline: 'nearest'
  })

  const head = root.querySelector('[data-gs-head]')
  const body = root.querySelector('[data-gs-body]')
  const toasterEl = root.querySelector('[data-gs-toaster]')
  const toaster = createToaster(toasterEl)
  const { tab, view, params } = resolveGuestSiteRoute()

  const controller = new AbortController()
  const { signal } = controller
  const alive = () => !signal.aborted && root.isConnected !== false

  let screenCleanup = null
  let catalogPromise = null
  let cleaned = false

  function cleanup() {
    if (cleaned) return
    cleaned = true
    controller.abort()
    try {
      if (typeof screenCleanup === 'function') screenCleanup()
    } catch (err) {
      console.warn('[admin-guest] Lỗi khi dọn màn hình:', err)
    }
    screenCleanup = null
    toaster.destroy()
    if (activeCleanup === cleanup) activeCleanup = null
  }
  activeCleanup = cleanup
  window.addEventListener?.('hashchange', cleanup, { signal })

  const setHead = ({ title = '', subtitle = '', actions = '', back } = {}) => {
    if (!head || !alive()) return
    head.hidden = false
    head.innerHTML = `<div class="gs-head-copy">
      ${back ? `<a class="gs-back" href="${esc(back.href)}">${icon('chevron-left')}<span>${esc(back.label)}</span></a>` : ''}
      <h1>${esc(title)}</h1>
      ${subtitle ? `<p class="gs-subtitle">${esc(subtitle)}</p>` : ''}
    </div>
    ${actions ? `<div class="gs-head-actions">${actions}</div>` : ''}`
  }

  const updateParams = (patch = {}) => {
    const currentQuery = String(window.location?.hash || '').split('?')[1] || ''
    const next = new URLSearchParams(currentQuery)
    for (const [key, value] of Object.entries(patch || {})) {
      if (value === undefined || value === null || value === '') {
        next.delete(key)
        params.delete(key)
      } else {
        const str = String(value)
        next.set(key, str)
        params.set(key, str)
      }
    }
    const qs = next.toString()
    const hash = `#admin-guest-portal${qs ? `?${qs}` : ''}`
    const base = `${window.location?.pathname || ''}${window.location?.search || ''}`
    window.history?.replaceState?.(null, '', `${base}${hash}`)
  }

  const go = (patch = {}) => {
    if (typeof patch === 'string') {
      window.location.hash = patch.startsWith('#') ? patch : `#${patch}`
      return
    }
    const hasTab = patch && Object.hasOwn(patch, 'tab')
    const targetTab = hasTab ? (patch.tab || TABS[0].id) : tab.id
    const switchingTab = hasTab && targetTab !== tab.id
    const next = switchingTab ? new URLSearchParams() : new URLSearchParams(params)
    next.set('tab', targetTab)
    for (const [key, value] of Object.entries(patch || {})) {
      if (key === 'tab') continue
      if (value === undefined || value === null || value === '') next.delete(key)
      else next.set(key, String(value))
    }
    const qs = next.toString()
    window.location.hash = `#admin-guest-portal${qs ? `?${qs}` : ''}`
  }

  const catalog = ({ force = false } = {}) => {
    if (force || !catalogPromise) {
      const pending = api.guestList('catalog', { admin: true }, { signal, silent: true })
      catalogPromise = pending
      // Lần tải lỗi không được giữ lại, để lần gọi sau tải lại.
      pending.catch(() => {
        if (catalogPromise === pending) catalogPromise = null
      })
    }
    return catalogPromise
  }

  const places = async () => buildPlaces(await catalog())

  /** Địa chỉ quay lại danh sách của tab, giữ nguyên bộ lọc đang chọn. */
  const listHref = () => {
    const next = new URLSearchParams(params)
    for (const key of ['view', 'id']) next.delete(key)
    next.set('tab', tab.id)
    return `#admin-guest-portal?${next}`
  }

  const ctx = {
    head,
    body,
    params,
    signal,
    alive,
    setHead,
    updateParams,
    go,
    listHref,
    catalog,
    places,
    toast: (msg, options) => toaster.show(msg, options),
    confirm: options => confirmDialog(options),
    dialog: options => openDialog(options)
  }

  // Chỉ khi chính khung không dựng được màn; lỗi tải dữ liệu do từng màn tự xử lý.
  let mountFailed = false

  async function mountScreen() {
    mountFailed = false
    setHead({ title: tab.label, subtitle: tab.subtitle })
    if (body) body.innerHTML = loading('Đang tải màn hình…')
    try {
      const loader = screenLoaders?.[view]
      if (typeof loader !== 'function') {
        throw new Error(`Không tìm thấy màn hình "${view}".`)
      }
      const mod = await loader()
      if (!alive()) return
      if (typeof mod?.mount !== 'function') {
        throw new Error(`Màn hình "${view}" thiếu hàm mount.`)
      }
      const teardown = await mod.mount(ctx)
      if (!alive()) {
        if (typeof teardown === 'function') teardown()
        return
      }
      screenCleanup = typeof teardown === 'function' ? teardown : null
    } catch (err) {
      if (!alive()) return
      mountFailed = true
      if (body) body.innerHTML = failure({ text: message(err) })
    }
  }

  body?.addEventListener?.('click', event => {
    if (mountFailed && event.target?.closest?.('[data-act="retry"]')) mountScreen()
  }, { signal })

  void mountScreen()
  return cleanup
}
