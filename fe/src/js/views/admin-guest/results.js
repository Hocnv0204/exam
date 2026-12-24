import { api } from '../../api.js'
import { escapeHtml as esc } from '../../utils/curriculum-search.js'
import { findBranch, words } from '../../utils/guest-catalog.js'
import { button, empty, failure, icon, loading, message, number, pager, search, select, table } from './ui.js'
import { bars, binItems, card, markText, metric, resultRow } from './stats.js'

if (typeof document !== 'undefined' && document.head) {
  import('../../../css/admin-pro/pages/guest-site-documents.css')
  import('../../../css/admin-pro/pages/guest-site-exams.css')
}

const quiet = { silent: true }
const LIMITS = [10, 20, 50]
const BANDS = [['', 'Mọi mức điểm'], ['high', 'Từ 8 điểm'], ['mid', '5 đến dưới 8'], ['low', 'Dưới 5 điểm']]
const TIMES = [['', 'Mọi thời gian'], ['today', 'Hôm nay'], ['7d', '7 ngày qua'], ['30d', '30 ngày qua']]
const FILTER_KEYS = ['q', 'classId', 'chapterId', 'scoreBand', 'scoreBin', 'period', 'homeworkId', 'studentId']
const oneOf = (value, allowed, fallback = '') => (allowed.includes(value) ? value : fallback)
const values = entries => entries.map(([value]) => value)

export function readFilter(params, places) {
  const get = key => params.get(key) || ''
  const { place, chapter } = findBranch(places, { classId: get('classId'), chapterId: get('chapterId') })
  return {
    classId: place?.id || '',
    chapterId: chapter?.id || '',
    scoreBand: oneOf(get('scoreBand'), values(BANDS)),
    scoreBin: /^[0-9]$/.test(get('scoreBin')) ? get('scoreBin') : '',
    period: oneOf(get('period'), values(TIMES)),
    homeworkId: get('homeworkId'),
    studentId: get('studentId'),
    q: get('q').trim().slice(0, 150),
    page: Math.max(1, Math.floor(Number(get('page'))) || 1),
    limit: oneOf(Number(get('limit')), LIMITS, 10)
  }
}

export const queryOf = filter => ({ ...filter, admin: true })
export const urlPatch = filter => ({ ...filter, page: filter.page > 1 ? filter.page : '', limit: filter.limit === 10 ? '' : filter.limit })

/* ---- Xuất tệp ---- */

// Excel chạy ô bắt đầu bằng các ký tự này như công thức; tên khách và tên đề là chữ người khác nhập.
const cell = value => {
  const text = String(value ?? '')
  const safe = typeof value === 'string' && /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`
}

const COLUMNS = ['Khách', 'Tên đăng nhập', 'Đề thi', 'Lớp hoặc kì thi', 'Chương hoặc phần thi', 'Bài học hoặc chủ đề',
  'Điểm thang 10', 'Điểm', 'Điểm tối đa', 'Số câu đúng', 'Số câu sai', 'Thời gian làm (phút)', 'Nộp lúc']
const stamp = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'medium' })

export function resultsCsv(items, places) {
  const rows = items.map(it => {
    const { place, chapter, lesson } = findBranch(places, it)
    return [it.studentName, it.username, it.title, place?.name, chapter?.name, lesson?.name, it.mark, it.score, it.maxScore,
      it.correctCount, it.wrongCount, it.durationSeconds ? Math.round(it.durationSeconds / 6) / 10 : '', stamp.format(new Date(it.submittedAt))]
  })
  return `\ufeff${[COLUMNS, ...rows].map(row => row.map(cell).join(',')).join('\r\n')}`
}

export function download(name, blob) {
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

/* ---- Màn hình ---- */

export function summaryHtml(summary) {
  const s = summary
  return `<div class="gsi-metrics is-three">
    ${metric({ label: 'Bài đã nộp', value: s.submissions, note: `${number(s.guests)} khách` })}
    ${metric({ label: 'Điểm trung bình', value: markText(s.average), note: 'thang 10' })}
    ${metric({ label: 'Dưới 5 điểm', value: s.belowFive, note: s.belowFive ? `bài của ${number(s.belowFiveGuests)} khách` : 'không có bài nào' })}
  </div>`
}

export function binsHtml(summary, scoreBin) {
  if (!summary.bins.some(Boolean)) return '<p class="gsi-empty">Chưa có bài nộp để vẽ biểu đồ.</p>'
  return bars(binItems(summary.bins, i => ({ act: 'bin', pressed: String(i) === scoreBin })), { label: 'Phân bố điểm', allValues: true })
}

export async function mount(ctx) {
  const places = await ctx.places()
  if (!ctx.alive()) return
  let filter = readFilter(ctx.params, places)
  let items = []
  let total = 0
  let request = null
  let searchTimer = 0
  let exporting = false

  ctx.setHead({
    title: 'Kết quả thi',
    subtitle: 'Bài thi chính thức của tài khoản khách.',
    actions: button({ label: 'Xuất Excel', icon: 'download', act: 'export', disabled: true })
  })
  ctx.body.innerHTML = `
    <div class="gso-grid is-half" data-summary></div>
    <section class="gsi-panel" aria-label="Danh sách bài nộp">
      <div class="gsd-tools">
        <div class="gsd-search">${search(filter.q, 'Tìm khách hoặc đề thi', { label: 'Tìm khách hoặc đề thi' })}
          <button type="button" class="gs-btn gs-btn--plain gsd-filter-btn" data-act="filters" aria-expanded="false">${icon('filter')}<span>Lọc</span><b data-filter-count></b></button></div>
        <div class="gsd-selects" data-selects></div>
      </div>
      <div class="gsi-only" data-only></div>
      <div data-list></div>
      <div data-pager></div>
    </section>`
  const $ = selector => ctx.body.querySelector(selector)
  const listEl = $('[data-list]')

  function drawFilters() {
    const box = $('[data-selects]')
    const focused = box.contains(document.activeElement) ? document.activeElement.name : ''
    const { place } = findBranch(places, filter)
    const changed = FILTER_KEYS.filter(key => filter[key]).length
    box.innerHTML = [
      select('classId', 'Lớp hoặc kì thi', [['', 'Mọi lớp, kì thi'], ...places.map(p => [p.id, p.name])], filter.classId),
      place ? select('chapterId', words(place).chapter, [['', `Tất cả ${words(place).chapter.toLowerCase()}`], ...place.chapters.map(ch => [ch.id, ch.name])], filter.chapterId) : '',
      select('scoreBand', 'Mức điểm', BANDS, filter.scoreBand),
      select('period', 'Thời gian', TIMES, filter.period),
      changed ? button({ label: 'Xóa lọc', icon: 'xmark', kind: 'quiet', act: 'clear' }) : ''
    ].join('')
    $('[data-filter-count]').textContent = changed - (filter.q ? 1 : 0) || ''
    if (focused) (box.querySelector(`[name="${focused}"]`) || $('.gs-search-input'))?.focus({ preventScroll: true })
  }

  /** Bộ lọc đến từ màn khác hoặc từ biểu đồ, không có ô chọn riêng nên phải nêu rõ. */
  function drawOnly() {
    const first = items[0]
    const only = [
      filter.homeworkId && ['homeworkId', first ? `Đề: ${first.title}` : 'Một đề đã chọn'],
      filter.studentId && ['studentId', first ? `Khách: ${first.studentName}` : 'Một khách đã chọn'],
      filter.scoreBin && ['scoreBin', `Điểm từ ${filter.scoreBin} đến ${Number(filter.scoreBin) + 1}`]
    ].filter(Boolean)
    $('[data-only]').innerHTML = only.map(([key, text]) => `<button type="button" class="gsi-only-chip" data-act="drop" data-key="${key}" aria-label="Bỏ lọc ${esc(text)}">${esc(text)} ${icon('xmark')}</button>`).join('')
  }

  function drawEmpty() {
    if (FILTER_KEYS.some(key => filter[key])) {
      return empty({ title: 'Không có bài nộp khớp bộ lọc', text: 'Thử từ khóa khác hoặc bỏ bớt điều kiện.', actions: button({ label: 'Xóa lọc', icon: 'xmark', kind: 'primary', act: 'clear' }) })
    }
    return empty({
      title: 'Chưa có bài nộp nào', text: 'Bài thi chính thức cần tài khoản khách. Lượt luyện miễn phí không tính ở đây.',
      actions: button({ label: 'Tạo tài khoản khách', icon: 'user-plus', kind: 'primary', href: '#admin-guest-portal?tab=accounts' })
    })
  }

  function draw(summary) {
    $('[data-summary]').innerHTML = card({ title: 'Tóm tắt', hint: 'Theo bộ lọc bên dưới.', body: summaryHtml(summary) })
      + card({ title: 'Phân bố điểm', hint: 'Bấm một cột để lọc danh sách. Biểu đồ bỏ qua lọc theo mức điểm.', body: binsHtml(summary, filter.scoreBin) })
    listEl.innerHTML = items.length ? table({
      caption: 'Bài thi đã nộp', minWidth: 960,
      columns: [{ label: 'Khách' }, { label: 'Đề thi' }, { label: 'Điểm / 10', width: '170px' }, { label: 'Đúng, sai', width: '140px' }, { label: 'Nộp lúc', width: '140px' }, { label: 'Thao tác', srOnly: true, width: '140px', align: 'right' }],
      rows: items.map(it => ({ cells: resultRow(it, places) }))
    }) : drawEmpty()
    $('[data-pager]').innerHTML = pager({ page: filter.page, limit: filter.limit, total, unit: 'bài' })
    const btn = ctx.head.querySelector('[data-act="export"]')
    if (btn && !exporting) btn.disabled = !total
  }

  async function load() {
    request?.abort()
    const mine = new AbortController()
    request = mine
    if (listEl.innerHTML) listEl.setAttribute('aria-busy', 'true')
    else listEl.innerHTML = loading('Đang tải kết quả thi…')
    try {
      const data = await api.guestList('results', queryOf(filter), { ...quiet, signal: mine.signal })
      if (mine.signal.aborted || !ctx.alive()) return
      total = Number(data.total) || 0
      const last = Math.max(1, Math.ceil(total / filter.limit))
      if (filter.page > last) return void apply({ page: last })
      items = data.items || []
      const focusBin = document.activeElement?.closest?.('[data-act="bin"]')?.dataset.value
      drawFilters()
      drawOnly()
      draw(data.summary)
      if (focusBin) $(`[data-act="bin"][data-value="${focusBin}"]`)?.focus({ preventScroll: true })
    } catch (error) {
      if (mine.signal.aborted || !ctx.alive()) return
      items = []
      total = 0
      $('[data-summary]').innerHTML = ''
      $('[data-pager]').innerHTML = ''
      listEl.innerHTML = failure({ text: `${message(error)} Bộ lọc bạn chọn vẫn được giữ.` })
    } finally {
      if (request === mine) listEl.removeAttribute('aria-busy')
    }
  }

  function apply(patch) {
    filter = { ...filter, page: 1, ...patch }
    ctx.updateParams(urlPatch(filter))
    drawFilters()
    drawOnly()
    return load()
  }

  async function exportFile(btn) {
    if (exporting) return
    exporting = true
    btn.disabled = true
    try {
      const { page, limit, ...rest } = queryOf(filter)
      const data = await api.guestList('results-export', rest, { ...quiet, signal: ctx.signal })
      if (!ctx.alive()) return
      download(`ket-qua-khach-${stamp.format(new Date()).slice(0, 10)}.csv`, new Blob([resultsCsv(data.items, places)], { type: 'text/csv;charset=utf-8' }))
      if (data.total > data.items.length) {
        ctx.toast(`Tệp chỉ có ${number(data.items.length)} bài mới nhất trong ${number(data.total)} bài. Lọc hẹp lại để lấy phần còn lại.`, { tone: 'warn', duration: 12000 })
      } else ctx.toast(`Đã xuất ${number(data.items.length)} bài.`, { tone: 'ok' })
    } catch (error) {
      if (ctx.alive()) ctx.toast(`Chưa xuất được tệp. ${message(error)}`, { tone: 'error' })
    } finally {
      exporting = false
      if (btn.isConnected) btn.disabled = !total
    }
  }

  const actions = {
    retry: () => load(),
    clear: () => {
      clearTimeout(searchTimer)
      $('.gs-search-input').value = ''
      return apply(Object.fromEntries(FILTER_KEYS.map(key => [key, ''])))
    },
    drop: btn => apply({ [btn.dataset.key]: '' }),
    bin: btn => apply({ scoreBin: filter.scoreBin === btn.dataset.value ? '' : btn.dataset.value, scoreBand: '' }),
    page: async btn => {
      await apply({ page: Number(btn.dataset.page) })
      if (ctx.alive()) $('.gsd-tools')?.scrollIntoView({ block: 'nearest' })
    },
    filters: btn => btn.setAttribute('aria-expanded', String($('.gsd-tools').classList.toggle('is-open')))
  }
  const listen = (type, fn) => ctx.body.addEventListener(type, fn, { signal: ctx.signal })
  listen('click', event => {
    const btn = event.target.closest('[data-act]')
    if (btn && !btn.disabled) actions[btn.dataset.act]?.(btn)
  })
  ctx.head.addEventListener('click', event => {
    const btn = event.target.closest('[data-act="export"]')
    if (btn && !btn.disabled) void exportFile(btn)
  }, { signal: ctx.signal })
  listen('input', event => {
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
    else if (name === 'classId') void apply({ classId: value, chapterId: '' })
    else if (name === 'scoreBand') void apply({ scoreBand: value, scoreBin: '' })
    else if (['chapterId', 'period'].includes(name)) void apply({ [name]: value })
  })

  drawFilters()
  drawOnly()
  void load()
  return () => {
    clearTimeout(searchTimer)
    request?.abort()
  }
}
