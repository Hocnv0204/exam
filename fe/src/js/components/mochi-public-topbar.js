import { escapeHtml } from '../utils/download-helper.js'
import { ROADMAP_SUBJECTS } from '../data/roadmaps/index.js'
import { renderMascot } from './mascot.js'
import { getStudentTheme, setStudentTheme, STUDENT_THEMES } from '../theme.js'
import { state, logout } from '../state.js'
import { isMochiUI } from '../ui-flag.js'

if (typeof document !== 'undefined' && document.head) {
  import('../../css/mochi/roadmap.css')
  import('../../css/guest-portal.css')
}

export const MOCHI_PUBLIC_THEMES = [
  { id: 'light', label: 'Sáng', colour: '#6A4CF0' },
  { id: 'dark', label: 'Tối', colour: '#141127' },
  { id: 'sakura', label: 'Sakura', colour: '#C2285F' },
  { id: 'mint', label: 'Bạc hà', colour: '#0A7A60' }
]

export function renderMochiPublicTopbar({ active = '' } = {}) {
  const currentTheme = getStudentTheme()
  const subject = ROADMAP_SUBJECTS.find(s => s.route === active)
  const guest = state.user?.isGuest === true
  const current = route => route === active ? 'aria-current="page"' : ''
  const link = (route, text, icon) => `<a href="#${route}" ${current(route.split('?')[0])}>
    ${icon ? `<i class="fa-solid fa-${icon}" aria-hidden="true"></i>` : ''}${text}</a>`
  const arrow = '<i class="fa-solid fa-chevron-down" aria-hidden="true"></i>'
  const name = state.user?.fullName || state.user?.username || 'Tài khoản'
  return `<header class="gp-header"><div class="gp-bar">
    <a class="gp-logo" href="#gioi-thieu">${renderMascot({ size: 42 })}EduPortal</a>
    <nav aria-label="Cổng học tập">
      ${link('gioi-thieu', 'Giới thiệu', 'house')}
      <details class="gp-roads">
        <summary class="${subject ? 'gp-current' : ''}"><i class="fa-solid fa-route" aria-hidden="true"></i><span>Lộ trình${subject ? `<span class="gp-road"> · ${escapeHtml(subject.label)}</span>` : ''}</span> ${arrow}</summary>
        <div class="gp-menu">${ROADMAP_SUBJECTS.map(s => `
          <a href="#${escapeHtml(s.route)}" ${current(s.route)}>
            <i class="fa-solid ${escapeHtml(s.icon)}" aria-hidden="true"></i>
            <span>${escapeHtml(s.label)}<small>${escapeHtml(s.tagline)}</small></span>
          </a>`).join('')}</div>
      </details>
      ${link('trial?tab=lessons', 'Bài học thử', 'wand-magic-sparkles')}
      ${link('guest-library', 'Tài liệu miễn phí', 'book-open')}
      ${isMochiUI() ? link('chem-lab', 'Thí nghiệm', 'flask') : ''}
      ${link('guest-exams', 'Phòng thi', 'file-pen')}
      ${guest ? link('guest-results', 'Kết quả thi', 'chart-column') : ''}
    </nav>
    <div class="gp-actions">
      <details>
        <summary aria-label="Chế độ màu" title="Chế độ màu"><i class="fa-solid fa-palette" aria-hidden="true"></i></summary>
        <div class="gp-menu">${MOCHI_PUBLIC_THEMES.filter(t => STUDENT_THEMES.includes(t.id)).map(t => `
          <button type="button" data-roadmap-theme-option="${t.id}" aria-pressed="${t.id === currentTheme}">
            <span class="gp-swatch" style="background:${t.colour}"></span>${t.label}
          </button>`).join('')}</div>
      </details>
      ${state.user ? `<details>
        <summary aria-label="Tài khoản: ${escapeHtml(name)}"><span class="gp-avatar">${escapeHtml(name.trim().charAt(0))}</span><span class="gp-name">${escapeHtml(name)}</span>${arrow}</summary>
        <div class="gp-menu">
          ${guest ? '' : link(state.user.role === 'ADMIN' ? 'admin-dashboard' : 'student-dashboard', 'Trang của tôi', 'house')}
          <button type="button" data-gp-logout><i class="fa-solid fa-right-from-bracket" aria-hidden="true"></i>Đăng xuất</button>
        </div>
      </details>` : `<a class="gp-login" href="${active.startsWith('guest-') ? '#login?guest=1' : '#login'}"><i class="fa-solid fa-user" aria-hidden="true"></i>Đăng nhập</a>`}
    </div>
  </div></header>`
}

export function bindMochiPublicTopbar(root) {
  if (!root?.querySelectorAll) return
  const menus = root.querySelectorAll('.gp-header details')
  const closeOthers = target => menus.forEach(menu => {
    if (!menu.contains(target)) menu.open = false
  })
  root.addEventListener('click', e => closeOthers(e.target.closest('a,button') ? null : e.target))
  root.addEventListener('focusin', e => closeOthers(e.target))
  root.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return
    const menu = e.target.closest('.gp-header details[open]')
    if (menu) {
      menu.open = false
      menu.querySelector('summary').focus()
    }
  })
  root.querySelector('[data-gp-logout]')?.addEventListener('click', logout)
  const options = root.querySelectorAll('[data-roadmap-theme-option]')
  options.forEach(btn => {
    btn.addEventListener('click', () => {
      const nextTheme = setStudentTheme(btn.dataset.roadmapThemeOption)
      root.dataset.roadmapTheme = nextTheme
      options.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.roadmapThemeOption === nextTheme)))
      btn.closest('details').querySelector('summary').focus()
    })
  })
}
