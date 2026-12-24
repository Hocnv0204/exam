import { api } from '../../api.js'
import { escapeHtml as esc, normalizeSearchText as fold } from '../../utils/curriculum-search.js'
import { button, empty, failure, icon, loading, message, number, pager, search, select, table } from './ui.js'
import { accountStatus, card, copyText, markText, person, when } from './stats.js'

if (typeof document !== 'undefined' && document.head) {
  import('../../../css/admin-pro/pages/guest-site-documents.css')
  import('../../../css/admin-pro/pages/guest-site-exams.css')
}

const quiet = { silent: true }
const LIMITS = [10, 20, 50]
const STATUSES = [['', 'Mọi trạng thái'], ['active', 'Hoạt động'], ['never', 'Chưa đăng nhập'], ['locked', 'Đã khóa']]
const SORTS = [['active', 'Hoạt động gần đây'], ['new', 'Mới tạo'], ['submissions', 'Nhiều bài nộp'], ['title', 'Tên A–Z']]
const oneOf = (value, allowed, fallback = '') => (allowed.includes(value) ? value : fallback)
const values = entries => entries.map(([value]) => value)

export function readFilter(params) {
  const get = key => params.get(key) || ''
  return {
    q: get('q').trim().slice(0, 150),
    status: oneOf(get('status'), values(STATUSES)),
    sort: oneOf(get('sort'), values(SORTS), 'active'),
    page: Math.max(1, Math.floor(Number(get('page'))) || 1),
    limit: oneOf(Number(get('limit')), LIMITS, 10)
  }
}

/* ---- Gợi ý tài khoản và tin nhắn; dùng chung với Hồ sơ khách ---- */

const random = max => {
  // Bỏ phần dư để mọi ký tự có xác suất như nhau.
  const limit = Math.floor(256 / max) * max
  let n
  do { n = crypto.getRandomValues(new Uint8Array(1))[0] } while (n >= limit)
  return n % max
}
// Bỏ các ký tự dễ đọc nhầm khi khách gõ lại từ tin nhắn: 0 o 1 l i.
const LETTERS = 'abcdefghjkmnpqrstuvwxyz'
const DIGITS = '23456789'
const pickFrom = (set, n) => Array.from({ length: n }, () => set[random(set.length)]).join('')
export const suggestPassword = () => pickFrom(LETTERS, 6) + pickFrom(DIGITS, 4)

export function suggestUsername(fullName, suffix = '') {
  const last = fold(fullName).split(/[^a-z0-9]+/).filter(Boolean).at(-1)
  return last ? `khach.${last}${suffix}`.slice(0, 64) : ''
}

export const loginUrl = () => `${globalThis.location?.origin || ''}${globalThis.location?.pathname || '/'}#login?guest=1`

export function accountMessage({ fullName, username, password }) {
  const first = String(fullName || '').trim().split(/\s+/).slice(-2).join(' ')
  return `Chào ${first}, đây là tài khoản làm bài thi trên EduPortal.\nTên đăng nhập: ${username}\nMật khẩu: ${password}\nĐăng nhập tại: ${loginUrl()}`
}

export const messageBox = text => `<textarea class="gs-input gsa-message" readonly rows="6" aria-label="Tin nhắn gửi khách" data-message>${esc(text)}</textarea>
  <div class="gsa-message-actions">${button({ label: 'Sao chép tin nhắn', icon: 'copy', kind: 'primary', act: 'copy-message' })}
  ${button({ label: 'Mở Zalo', icon: 'comment', href: 'https://chat.zalo.me/', attrs: { target: '_blank', rel: 'noopener noreferrer' } })}</div>`

export async function copyMessage(ctx, root) {
  const input = root.querySelector('[data-message]')
  if (!input) return
  const done = await copyText(input.value, input)
  ctx.toast(done ? 'Đã sao chép tin nhắn.' : 'Trình duyệt chặn sao chép. Hãy sao chép phần đang được chọn.', { tone: done ? 'ok' : 'info' })
}

export const passwordField = value => `<div class="gsa-password"><label class="gs-field"><span>Mật khẩu</span>
  <input class="gs-input" name="password" value="${esc(value)}" minlength="6" maxlength="72" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
  ${button({ label: 'Tạo mật khẩu khác', icon: 'rotate-right', act: 'new-password', iconOnly: true })}</div>`

export function resetDialog(ctx, account) {
  const dialog = ctx.dialog({
    title: 'Đặt lại mật khẩu',
    body: `<p>Mật khẩu cũ của <strong>${esc(account.username)}</strong> sẽ không dùng được nữa.</p>${passwordField(suggestPassword())}`,
    submitLabel: 'Đặt lại',
    onSubmit: async values => {
      if (!values.password || values.password.length < 6) throw new Error('Mật khẩu cần ít nhất 6 ký tự.')
      await api.resetPassword({ studentId: account.id, newPassword: values.password }, quiet)
      if (!ctx.alive()) return
      ctx.toast('Đã đặt lại mật khẩu.', { tone: 'ok' })
      showMessage(ctx, { ...account, password: values.password })
    }
  })
  dialog?.addEventListener('click', event => {
    if (event.target.closest('[data-act="new-password"]')) dialog.querySelector('[name="password"]').value = suggestPassword()
  })
}

/** Mật khẩu chỉ nằm trong hộp này; đóng hộp là mất. */
function showMessage(ctx, account) {
  const dialog = ctx.dialog({
    title: 'Tin nhắn gửi khách',
    body: `<p>Mật khẩu chỉ hiện một lần. Sao chép trước khi đóng.</p>${messageBox(accountMessage(account))}`,
    submitLabel: 'Đóng'
  })
  dialog?.querySelector('[data-dialog-cancel]')?.remove()
  dialog?.addEventListener('click', event => {
    if (event.target.closest('[data-act="copy-message"]')) void copyMessage(ctx, dialog)
  })
}

export function lockDialog(ctx, account) {
  const lock = !account.isLocked
  return ctx.confirm({
    title: lock ? 'Khóa tài khoản?' : 'Mở khóa tài khoản?',
    text: lock ? `${account.fullName} (${account.username}) sẽ không đăng nhập và làm bài được. Bài đã nộp vẫn giữ nguyên.`
      : `${account.fullName} (${account.username}) sẽ đăng nhập và làm bài lại được.`,
    confirmLabel: lock ? 'Khóa' : 'Mở khóa',
    danger: lock,
    onConfirm: () => api.setUserLock(account.id, lock, quiet)
  })
}

/* ---- Màn hình ---- */

export function rowOf(it) {
  const lock = it.isLocked ? 'Mở khóa' : 'Khóa'
  return {
    attrs: { 'data-id': it.id },
    cells: [
      person({ id: it.id, name: it.fullName, username: it.username }),
      esc(it.lastActiveAt ? when(it.lastActiveAt) : 'Chưa có'),
      number(it.submissions),
      markText(it.average),
      accountStatus(it),
      `<div class="gse-actions">${button({ label: `Đặt lại mật khẩu ${it.username}`, icon: 'key', act: 'reset', iconOnly: true })}
        ${button({ label: `${lock} ${it.username}`, icon: it.isLocked ? 'lock-open' : 'lock', act: 'lock', iconOnly: true })}</div>`
    ]
  }
}

const createForm = () => `<form class="gsa-form" data-create novalidate>
  <label class="gs-field"><span>Họ và tên</span><input class="gs-input" name="fullName" maxlength="120" autocomplete="off"></label>
  <label class="gs-field"><span>Tên đăng nhập</span><input class="gs-input" name="username" maxlength="64" autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="gsa-username-hint"></label>
  <p class="gsi-note" id="gsa-username-hint">Chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.</p>
  ${passwordField(suggestPassword())}
  <p class="gs-dialog-error" role="alert" data-create-error></p>
  <button type="submit" class="gs-btn gs-btn--primary">${icon('plus')}<span>Tạo tài khoản</span></button>
</form>`

export async function mount(ctx) {
  let filter = readFilter(ctx.params)
  let items = []
  let total = 0
  let request = null
  let searchTimer = 0
  let usernameEdited = false
  let creating = false

  ctx.setHead({ title: 'Tài khoản khách', subtitle: 'Khách nhắn Zalo xin tài khoản, bạn tạo ở đây rồi gửi lại tin nhắn có sẵn.' })
  ctx.body.innerHTML = `<div class="gsi-split">
    <section class="gsi-panel" aria-label="Danh sách tài khoản">
      <div class="gsd-tools"><div class="gsd-search">${search(filter.q, 'Tìm tên hoặc tài khoản', { label: 'Tìm tên hoặc tài khoản' })}</div>
        <div class="gsd-selects is-always" data-selects></div></div>
      <div data-list></div><div data-pager></div>
    </section>
    <div class="gsi-side">
      ${card({ title: 'Tạo tài khoản mới', hint: 'Tên đăng nhập và mật khẩu được gợi ý sẵn.', body: createForm() })}
      <div data-created aria-live="polite"></div>
    </div></div>`
  const $ = selector => ctx.body.querySelector(selector)
  const listEl = $('[data-list]')
  const form = $('[data-create]')

  function drawFilters() {
    const box = $('[data-selects]')
    const focused = box.contains(document.activeElement) ? document.activeElement.name : ''
    box.innerHTML = select('status', 'Trạng thái', STATUSES, filter.status) + select('sort', 'Sắp xếp', SORTS, filter.sort)
    if (focused) box.querySelector(`[name="${focused}"]`)?.focus({ preventScroll: true })
  }

  function draw() {
    const filtered = filter.q || filter.status
    listEl.innerHTML = items.length ? table({
      caption: 'Tài khoản khách', minWidth: 690,
      columns: [{ label: 'Khách' }, { label: 'Hoạt động cuối', width: '126px' }, { label: 'Bài nộp', width: '78px', align: 'right' }, { label: 'Điểm TB', width: '86px', align: 'right' },
        { label: 'Trạng thái', width: '144px' }, { label: 'Thao tác', srOnly: true, width: '122px', align: 'right' }],
      rows: items.map(rowOf)
    }) : empty(filtered ? { title: 'Không có tài khoản khớp bộ lọc', actions: button({ label: 'Xóa lọc', icon: 'xmark', kind: 'primary', act: 'clear' }) }
      : { title: 'Chưa có tài khoản khách', text: 'Nhập họ tên của khách để tạo tài khoản đầu tiên.', actions: button({ label: 'Tạo tài khoản', icon: 'plus', kind: 'primary', act: 'focus-create' }) })
    $('[data-pager]').innerHTML = pager({ page: filter.page, limit: filter.limit, total, unit: 'tài khoản' })
  }

  async function load() {
    request?.abort()
    const mine = new AbortController()
    request = mine
    if (listEl.innerHTML) listEl.setAttribute('aria-busy', 'true')
    else listEl.innerHTML = loading('Đang tải tài khoản…')
    try {
      const data = await api.guestList('accounts', { ...filter, admin: true }, { ...quiet, signal: mine.signal })
      if (mine.signal.aborted || !ctx.alive()) return
      total = Number(data.total) || 0
      const last = Math.max(1, Math.ceil(total / filter.limit))
      if (filter.page > last) return void apply({ page: last })
      items = data.items || []
      draw()
    } catch (error) {
      if (mine.signal.aborted || !ctx.alive()) return
      items = []
      $('[data-pager]').innerHTML = ''
      listEl.innerHTML = failure({ text: message(error) })
    } finally {
      if (request === mine) listEl.removeAttribute('aria-busy')
    }
  }

  function apply(patch) {
    filter = { ...filter, page: 1, ...patch }
    ctx.updateParams({ ...filter, sort: filter.sort === 'active' ? '' : filter.sort, page: filter.page > 1 ? filter.page : '', limit: filter.limit === 10 ? '' : filter.limit })
    drawFilters()
    return load()
  }

  async function create() {
    if (creating) return
    const read = name => form.elements[name].value.trim()
    const account = { fullName: read('fullName'), username: read('username'), password: form.elements.password.value }
    const errorBox = $('[data-create-error]')
    const bad = !account.fullName ? ['fullName', 'Hãy nhập họ và tên khách.']
      : !/^[a-zA-Z0-9_.-]{3,64}$/.test(account.username) ? ['username', 'Tên đăng nhập cần 3 đến 64 ký tự: chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.']
        : account.password.length < 6 ? ['password', 'Mật khẩu cần ít nhất 6 ký tự.'] : null
    errorBox.textContent = bad?.[1] || ''
    if (bad) return form.elements[bad[0]].focus()
    creating = true
    const submit = form.querySelector('[type="submit"]')
    submit.disabled = true
    try {
      await api.guestAction('create-account', account, quiet)
      if (!ctx.alive()) return
      $('[data-created]').innerHTML = card({ title: 'Tin nhắn gửi khách', hint: 'Mật khẩu chỉ hiện một lần. Sao chép trước khi rời trang.', body: messageBox(accountMessage(account)) })
      $('[data-created]').scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
      $('[data-act="copy-message"]')?.focus({ preventScroll: true })
      form.reset()
      form.elements.password.value = suggestPassword()
      usernameEdited = false
      ctx.toast(`Đã tạo tài khoản ${account.username}.`, { tone: 'ok' })
      void apply({ q: '', status: '', sort: 'new' })
      $('.gs-search-input').value = ''
    } catch (error) {
      if (!ctx.alive()) return
      if (error?.status === 409) {
        form.elements.username.value = suggestUsername(account.fullName, pickFrom(DIGITS, 3))
        errorBox.textContent = `Không tạo được với tên “${account.username}”, có thể tên này đã có người dùng. Đã gợi ý tên khác, bấm Tạo tài khoản để thử lại.`
      } else errorBox.textContent = message(error)
    } finally {
      creating = false
      submit.disabled = false
    }
  }

  const itemOf = el => items.find(it => it.id === el.closest('[data-id]')?.dataset.id)
  const actions = {
    retry: () => load(),
    clear: () => { $('.gs-search-input').value = ''; return apply({ q: '', status: '' }) },
    page: btn => apply({ page: Number(btn.dataset.page) }),
    'focus-create': () => form.elements.fullName.focus(),
    'new-password': () => { form.elements.password.value = suggestPassword() },
    'copy-message': () => copyMessage(ctx, $('[data-created]')),
    reset: btn => resetDialog(ctx, itemOf(btn)),
    lock: async btn => {
      const item = itemOf(btn)
      if (!await lockDialog(ctx, item) || !ctx.alive()) return
      ctx.toast(item.isLocked ? `Đã mở khóa ${item.username}.` : `Đã khóa ${item.username}.`, { tone: 'ok' })
      void load()
    }
  }
  const listen = (type, fn) => ctx.body.addEventListener(type, fn, { signal: ctx.signal })
  listen('click', event => {
    const btn = event.target.closest('[data-act]')
    if (btn && !btn.disabled && !btn.closest('dialog')) actions[btn.dataset.act]?.(btn)
  })
  listen('submit', event => {
    if (event.target !== form) return
    event.preventDefault()
    void create()
  })
  listen('input', event => {
    const { name } = event.target
    if (name === 'username') usernameEdited = Boolean(event.target.value)
    if (name === 'fullName' && !usernameEdited) form.elements.username.value = suggestUsername(event.target.value)
    if (!event.target.matches('.gs-search-input')) return
    clearTimeout(searchTimer)
    searchTimer = setTimeout(() => {
      const q = $('.gs-search-input').value.trim().slice(0, 150)
      if (ctx.alive() && q !== filter.q) void apply({ q })
    }, 300)
  })
  listen('change', event => {
    const { name, value } = event.target
    if (name === 'limit') void apply({ limit: Number(value) })
    else if (['status', 'sort'].includes(name)) void apply({ [name]: value })
  })

  drawFilters()
  void load()
  return () => {
    clearTimeout(searchTimer)
    request?.abort()
  }
}
