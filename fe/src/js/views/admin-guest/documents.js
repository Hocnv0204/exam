import { api } from '../../api.js'
import { escapeHtml as esc } from '../../utils/curriculum-search.js'
import { findBranch, placeLabel, words } from '../../utils/guest-catalog.js'
import {
  bindPicker, button, chip, dateTime, empty, failure, flipSwitch, icon, loading, message, number, pager, picker,
  search, select, size, table, toggle
} from './ui.js'

if (typeof document !== 'undefined' && document.head) import('../../../css/admin-pro/pages/guest-site-documents.css')

export const KINDS = { THEORY: 'Lý thuyết', EXERCISE: 'Bài tập', REVIEW: 'Đề ôn tập' }
const STATUSES = [['', 'Mọi trạng thái'], ['live', 'Công khai'], ['draft', 'Đã ẩn']]
const SORTS = [['new', 'Mới nhất'], ['popular', 'Nhiều lượt tải'], ['title', 'Tên A–Z']]
const LIMITS = [10, 20, 50]
const FILTER_KEYS = ['q', 'lessonId', 'unassigned', 'kind', 'status']
const NO_LESSON = 'none'
const quiet = { silent: true }

const oneOf = (value, allowed, fallback = '') => (allowed.includes(value) ? value : fallback)

/** Đọc bộ lọc từ địa chỉ; giá trị lạ hoặc mục đã bị xóa thì bỏ qua thay vì để máy chủ báo lỗi. */
export function readFilter(params, places) {
  const get = key => params.get(key) || ''
  const { place, chapter, lesson } = findBranch(places, {
    classId: get('classId'), chapterId: get('chapterId'), lessonId: get('lessonId')
  })
  return {
    classId: place?.id || '',
    chapterId: chapter?.id || '',
    lessonId: lesson?.id || '',
    unassigned: !lesson && get('unassigned') === 'true' ? 'true' : '',
    kind: oneOf(get('kind'), Object.keys(KINDS)),
    status: oneOf(get('status'), ['live', 'draft']),
    sort: oneOf(get('sort'), SORTS.map(s => s[0]), 'new'),
    q: get('q').trim().slice(0, 150),
    page: Math.max(1, Math.floor(Number(get('page'))) || 1),
    limit: oneOf(Number(get('limit')), LIMITS, 10)
  }
}

export const queryOf = filter => ({ ...filter, admin: true })

/** Phần ghi lên địa chỉ: bỏ các giá trị mặc định cho gọn. */
export const urlPatch = filter => ({
  ...filter,
  sort: filter.sort === 'new' ? '' : filter.sort,
  page: filter.page > 1 ? filter.page : '',
  limit: filter.limit === 10 ? '' : filter.limit
})

export function scopeText({ place, chapter }) {
  if (!place) return 'mọi lớp và kì thi'
  if (!chapter) return place.name
  return `${place.name}, ${words(place).chapter.toLowerCase()} ${chapter.name}`
}

/** Số tệp chưa gắn bài trong phạm vi; null khi không có bài nào để gắn. */
export function looseIn(places, { place, chapter }) {
  const nodes = chapter ? [{ place, chapters: [chapter], counts: chapter.counts }]
    : (place ? [place] : places).map(p => ({ place: p, chapters: p.chapters, counts: p.counts }))
  const usable = nodes.filter(n => (n.place || n).kind !== 'track' && n.chapters.some(ch => ch.lessons?.length))
  const sum = key => usable.reduce((total, n) => total + (Number(n.counts?.[key]) || 0), 0)
  return usable.length && sum('unassigned') ? { loose: sum('unassigned'), total: sum('documents') } : null
}

export const documentLink = id => `${location.origin}${location.pathname}#guest-library?id=${encodeURIComponent(id)}`

function positionCell(item, places, filter) {
  const { place, chapter, lesson } = findBranch(places, item)
  const track = Boolean(item.track)
  const parents = [
    !filter.classId && (place?.name || placeLabel(item)),
    !filter.chapterId && chapter?.name
  ].filter(Boolean)
  const where = parents.length ? `<span class="gsd-where">${esc(parents.join(' · '))}</span>` : ''
  if (lesson) return `${where}<span>${esc(lesson.name)}</span>`
  if (track || !chapter?.lessons?.length) return where || `<span class="gsd-muted">${words(place).whole}</span>`
  return `${where}<button type="button" class="gsd-assign" data-act="assign-one" aria-label="Chọn bài học cho ${esc(item.title)}">${icon('folder')}<span>Chọn bài học</span></button>`
}

export function rowOf(item, places, filter, selected) {
  return {
    selected,
    attrs: { 'data-id': item.id },
    cells: [
      `<label class="gsd-check"><input type="checkbox" data-pick aria-label="Chọn ${esc(item.title)}"${selected ? ' checked' : ''}></label>`,
      `<div class="gsd-name"><strong>${esc(item.title)}</strong><small>${size(item.sizeBytes)} · ${dateTime(item.createdAt, { withTime: false })}</small></div>`,
      `<div class="gsd-position">${positionCell(item, places, filter)}</div>`,
      esc(KINDS[item.kind] || ''),
      number(item.downloads),
      toggle({ label: `Công khai ${item.title}`, checked: item.live, attrs: { 'data-live': true } }),
      button({ label: `Thao tác khác với ${item.title}`, icon: 'ellipsis', kind: 'quiet', act: 'menu', iconOnly: true, attrs: { 'aria-haspopup': 'menu', 'aria-expanded': 'false' } })
    ]
  }
}

export function positionLabel(filter, place) {
  if (!filter.classId) return 'Vị trí'
  if (place?.kind === 'track') return filter.chapterId ? 'Chủ đề' : 'Phần thi'
  return filter.chapterId ? 'Bài học' : 'Chương, bài học'
}

/**
 * Lệnh hoàn tác: chỉ trả lại đúng khóa vừa đổi, để không đè lên chỉnh sửa khác,
 * và kèm nơi tệp đang nằm để máy chủ từ chối nếu tệp đã bị chuyển tiếp.
 */
export function undoItems(previous, patch) {
  return previous.map(old => ({
    id: old.id,
    fromChapterId: patch.chapterId || old.chapterId,
    ...Object.fromEntries(Object.keys(patch).map(key => [key, old[key]]))
  }))
}

/* ---- Bộ chọn lớp/kì thi → chương → bài trong hộp thoại ---- */

export function placeFields(places, value = {}, { needLesson = false } = {}) {
  const { place, chapter, lesson } = findBranch(places, value)
  const w = words(place)
  const group = kind => places.filter(p => (p.kind === 'track') === (kind === 'track'))
    .map(p => `<option value="${esc(p.id)}"${p === place ? ' selected' : ''}>${esc(p.name)}</option>`).join('')
  const chapters = (place?.chapters || []).map(ch => [ch.id, ch.hidden ? `${ch.name} (đang ẩn)` : ch.name])
  const lessons = (chapter?.lessons || []).map(l => [l.id, l.name])
  const lessonValue = lesson?.id || (value.lessonId === NO_LESSON || !needLesson || !lessons.length ? NO_LESSON
    : lessons.length === 1 ? lessons[0][0] : '')
  return `<div class="gsd-fields" data-place-fields data-need-lesson="${needLesson}">
    <label class="gs-field"><span>Lớp hoặc kì thi</span><select class="gs-select" name="classId">
      ${place ? '' : '<option value="" selected>Chọn lớp hoặc kì thi</option>'}
      <optgroup label="Theo lớp">${group('class')}</optgroup>
      ${places.some(p => p.kind === 'track') ? `<optgroup label="Kì thi riêng">${group('track')}</optgroup>` : ''}
    </select></label>
    <label class="gs-field"><span>${w.chapter}</span>${select('chapterId', w.chapter,
      [...(chapter ? [] : [['', `Chọn ${w.chapter.toLowerCase()}`]]), ...chapters], chapter?.id || '', { disabled: !place })}</label>
    <label class="gs-field"><span>${w.lesson}</span>${select('lessonId', w.lesson,
      [...(lessonValue ? [] : [['', `Chọn ${w.lesson.toLowerCase()}`]]), ...lessons, [NO_LESSON, `${w.whole}, không gắn ${w.lesson.toLowerCase()}`]],
      lessonValue, { disabled: !chapter })}</label>
  </div>`
}

export function bindPlaceFields(dialog, places) {
  dialog?.addEventListener('change', event => {
    const { name } = event.target
    const box = event.target.closest?.('[data-place-fields]')
    if (!box || !['classId', 'chapterId'].includes(name)) return
    const value = { classId: box.querySelector('[name="classId"]').value }
    if (name === 'chapterId') value.chapterId = event.target.value
    box.outerHTML = placeFields(places, value, { needLesson: box.dataset.needLesson === 'true' })
    dialog.querySelector(`[name="${name}"]`)?.focus()
  })
}

export function readPlace(values, place) {
  const w = words(place)
  if (!values.classId) throw new Error('Hãy chọn lớp hoặc kì thi.')
  if (!values.chapterId) throw new Error(`Hãy chọn ${w.chapter.toLowerCase()}.`)
  if (!values.lessonId) throw new Error(`Hãy chọn ${w.lesson.toLowerCase()}.`)
  return { classId: values.classId, chapterId: values.chapterId, lessonId: values.lessonId === NO_LESSON ? null : values.lessonId }
}

export async function checkPdf(file) {
  if (!file?.size || !/\.pdf$/i.test(file.name) || await file.slice(0, 5).text() !== '%PDF-') {
    throw new Error('Tệp này không phải PDF hợp lệ.')
  }
}

/* ---- Menu thao tác của một dòng ---- */

function openMenu(trigger, entries, signal) {
  const host = trigger.closest('#guest-site')
  const menu = document.createElement('div')
  menu.className = 'gsd-menu'
  menu.setAttribute('role', 'menu')
  menu.innerHTML = entries.map((e, i) => {
    const inner = `${icon(e.icon)}<span>${esc(e.label)}</span>`
    return e.href
      ? `<a role="menuitem" tabindex="-1" data-i="${i}" href="${esc(e.href)}" target="_blank" rel="noopener noreferrer">${inner}</a>`
      : `<button type="button" role="menuitem" tabindex="-1" data-i="${i}">${inner}</button>`
  }).join('')
  host.appendChild(menu)
  const box = trigger.getBoundingClientRect()
  const top = box.bottom + menu.offsetHeight + 8 > innerHeight ? Math.max(8, box.top - menu.offsetHeight - 4) : box.bottom + 4
  menu.style.top = `${top}px`
  menu.style.left = `${Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, box.right - menu.offsetWidth))}px`
  trigger.setAttribute('aria-expanded', 'true')

  const life = new AbortController()
  const on = (target, type, fn, capture) => target.addEventListener(type, fn, { signal: life.signal, capture })
  const close = refocus => {
    if (life.signal.aborted) return
    life.abort()
    menu.remove()
    trigger.setAttribute('aria-expanded', 'false')
    if (refocus) trigger.focus({ preventScroll: true })
  }
  signal.addEventListener('abort', () => close(false), { signal: life.signal })
  on(document, 'pointerdown', e => { if (!menu.contains(e.target) && !trigger.contains(e.target)) close(false) }, true)
  on(window, 'scroll', () => close(false), true)
  on(window, 'resize', () => close(false))
  const options = [...menu.children]
  on(menu, 'keydown', e => {
    const at = options.indexOf(document.activeElement)
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: options.length - 1 }[e.key]
    if (next !== undefined) {
      e.preventDefault()
      options.at(next % options.length).focus()
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      if (e.key === 'Escape') e.preventDefault()
      close(true)
    }
  })
  on(menu, 'click', e => {
    const entry = entries[e.target.closest('[data-i]')?.dataset.i]
    if (!entry) return
    close(true)
    entry.run?.()
  })
  options[0].focus({ preventScroll: true })
  return close
}

/* ---- Màn hình ---- */

export async function mount(ctx) {
  let places = await ctx.places()
  if (!ctx.alive()) return
  let filter = readFilter(ctx.params, places)
  let items = []
  let total = 0
  let facets = {}
  let request = null
  let searchTimer = 0
  let bulkBusy = false
  let closeMenu = null
  const picked = new Set()

  ctx.body.innerHTML = `
    <div data-picker></div>
    <section class="gsd-panel" aria-label="Danh sách tài liệu">
      <div class="gsd-tools">
        <div class="gsd-search">${search(filter.q, 'Tìm theo tên tài liệu', { label: 'Tìm theo tên tài liệu' })}
          <button type="button" class="gs-btn gs-btn--plain gsd-filter-btn" data-act="filters" aria-expanded="false">${icon('filter')}<span>Lọc</span><b data-filter-count></b></button></div>
        <div class="gsd-selects" data-selects></div>
      </div>
      <div data-notice></div>
      <div class="gsd-bar"><label class="gsd-all"><input type="checkbox" data-pick-all disabled><span>Chọn cả trang</span></label>
        <p data-summary role="status"></p></div>
      <div data-bulk></div>
      <div data-list></div>
      <div data-pager></div>
    </section>`
  const $ = selector => ctx.body.querySelector(selector)
  const listEl = $('[data-list]')
  const allBox = $('[data-pick-all]')
  const branch = () => findBranch(places, filter)
  const uploadHref = () => `#admin-guest-portal?${new URLSearchParams(Object.entries({
    tab: 'documents', view: 'upload', classId: filter.classId, chapterId: filter.chapterId, lessonId: filter.lessonId
  }).filter(([, v]) => v))}`

  function drawHead() {
    ctx.setHead({
      title: 'Tài liệu',
      subtitle: 'PDF công khai, khách tải được mà không cần đăng nhập.',
      actions: button({ label: 'Xem như khách', icon: 'arrow-up-right-from-square', href: '#guest-library', attrs: { target: '_blank', rel: 'noopener' } })
        + button({ label: 'Tải nhiều PDF', icon: 'upload', kind: 'primary', href: uploadHref() })
    })
  }

  function drawPicker() {
    $('[data-picker]').innerHTML = picker({ places, classId: filter.classId, chapterId: filter.chapterId, countKey: 'documents', unit: 'tài liệu' })
  }

  function drawFilters() {
    const { place, chapter } = branch()
    const w = words(place)
    const box = $('[data-selects]')
    const focused = box.contains(document.activeElement) ? document.activeElement.name || document.activeElement.dataset.act : ''
    const kindEntries = Object.entries(KINDS).map(([key, label]) => [key, facets[key] === undefined ? label : `${label} (${number(facets[key])})`])
    const changed = FILTER_KEYS.filter(key => filter[key]).length
    box.innerHTML = [
      chapter?.lessons.length ? select('lessonId', w.lesson, [['', `Tất cả ${w.lesson.toLowerCase()}`], ...chapter.lessons.map(l => [l.id, l.name]),
        [NO_LESSON, `Chưa gắn ${place.kind === 'track' ? 'chủ đề' : 'bài'}`]], filter.lessonId || (filter.unassigned ? NO_LESSON : '')) : '',
      select('kind', 'Loại', [['', 'Tất cả loại'], ...kindEntries], filter.kind),
      select('status', 'Trạng thái', STATUSES, filter.status),
      select('sort', 'Sắp xếp', SORTS, filter.sort),
      changed ? button({ label: 'Xóa lọc', icon: 'xmark', kind: 'quiet', act: 'clear' }) : ''
    ].join('')
    const extra = changed - (filter.q ? 1 : 0)
    $('[data-filter-count]').textContent = extra || ''
    if (focused) (box.querySelector(`[name="${focused}"]`) || $('.gs-search-input')).focus({ preventScroll: true })
  }

  function drawNotice() {
    const scope = branch()
    const found = looseIn(places, scope)
    const where = scope.chapter ? ' của chương này' : scope.place ? ` của ${scope.place.name}` : ''
    $('[data-notice]').innerHTML = found ? `<div class="gsd-notice">${icon('triangle-exclamation')}
      <span>${number(found.loose)} trong ${number(found.total)} tài liệu${esc(where)} chưa gắn bài học.</span>
      ${button({ label: filter.unassigned ? 'Hiện tất cả tệp' : 'Chỉ hiện tệp chưa gắn', icon: 'filter', act: 'loose', pressed: Boolean(filter.unassigned) })}</div>` : ''
  }

  function drawBulk() {
    const chosen = items.filter(it => picked.has(it.id))
    allBox.checked = items.length > 0 && chosen.length === items.length
    allBox.indeterminate = chosen.length > 0 && !allBox.checked
    allBox.disabled = !items.length || bulkBusy
    const bulk = $('[data-bulk]')
    const focused = bulk.contains(document.activeElement)
    bulk.innerHTML = chosen.length ? `<div class="gsd-bulk" role="region" aria-label="Thao tác với mục đã chọn" aria-busy="${bulkBusy}">
      <strong role="status">Đã chọn ${number(chosen.length)} tài liệu</strong>
      ${button({ label: 'Gắn bài học', icon: 'folder', act: 'bulk-assign', disabled: bulkBusy })}
      ${button({ label: 'Đổi loại', icon: 'pen', act: 'bulk-kind', disabled: bulkBusy })}
      ${chosen.some(it => it.live) ? button({ label: 'Ẩn', icon: 'eye-slash', act: 'bulk-hide', disabled: bulkBusy }) : ''}
      ${chosen.some(it => !it.live) ? button({ label: 'Hiện', icon: 'eye', act: 'bulk-show', disabled: bulkBusy }) : ''}
      ${button({ label: 'Bỏ chọn', icon: 'xmark', act: 'unpick', iconOnly: true, disabled: bulkBusy })}</div>` : ''
    if (focused && !chosen.length) allBox.focus({ preventScroll: true })
  }

  function drawEmpty() {
    if (FILTER_KEYS.some(key => filter[key])) {
      const onlyLoose = filter.unassigned && !FILTER_KEYS.some(key => key !== 'unassigned' && filter[key])
      return onlyLoose
        ? empty({ title: 'Mọi tài liệu ở đây đã gắn bài học', actions: button({ label: 'Hiện tất cả tệp', kind: 'primary', act: 'loose' }) })
        : empty({ title: 'Không có tài liệu khớp bộ lọc', text: 'Thử từ khóa khác hoặc bỏ bớt điều kiện.',
          actions: button({ label: 'Xóa lọc', icon: 'xmark', kind: 'primary', act: 'clear' }) })
    }
    const { place, chapter } = branch()
    const target = chapter || place
    const w = words(place)
    const kind = chapter ? w.chapter : place?.kind === 'track' ? 'Kì thi' : ''
    const hidden = chapter ? chapter.hidden : place && !place.visible
    // Còn đề đang có thì không gợi ý ẩn, vì ẩn chương là ẩn luôn các đề đó.
    const canHide = kind && !hidden && !target.counts?.exams
    return empty({
      title: target ? `${kind ? `${kind} ` : ''}${target.name} chưa có tài liệu` : 'Chưa có tài liệu nào',
      text: canHide ? `Khách chọn ${kind.toLowerCase()} này sẽ thấy trang trống. Thêm tài liệu hoặc ẩn ${kind.toLowerCase()} cho đến khi có nội dung.` : 'Tải PDF lên để khách bắt đầu xem.',
      actions: button({ label: 'Tải PDF lên', icon: 'upload', kind: 'primary', href: uploadHref() })
        + (canHide ? button({ label: `Ẩn ${kind.toLowerCase()}`, icon: 'eye-slash', act: 'hide-scope' }) : '')
    })
  }

  function drawList() {
    const scope = branch()
    const hidden = scope.chapter?.hidden || (scope.place && !scope.place.visible)
    $('[data-summary]').innerHTML = `${number(total)} tài liệu trong ${esc(scopeText(scope))}${hidden ? ` ${chip('Đang ẩn với khách', 'warn', 'eye-slash')}` : ''}`
    listEl.innerHTML = items.length ? table({
      caption: `Tài liệu trong ${scopeText(scope)}`,
      minWidth: 860,
      columns: [
        { label: 'Chọn', srOnly: true, width: '56px' }, { label: 'Tài liệu' }, { label: positionLabel(filter, scope.place), width: '24%' },
        { label: 'Loại', width: '110px' }, { label: 'Lượt tải', width: '90px', align: 'right' },
        { label: 'Công khai', width: '110px', align: 'center' }, { label: 'Thao tác', srOnly: true, width: '64px' }
      ],
      rows: items.map(it => rowOf(it, places, filter, picked.has(it.id)))
    }) : drawEmpty()
    $('[data-pager]').innerHTML = pager({ page: filter.page, limit: filter.limit, total, unit: 'tài liệu' })
    drawBulk()
  }

  async function load() {
    request?.abort()
    const mine = new AbortController()
    request = mine
    picked.clear()
    closeMenu?.()
    if (items.length) listEl.setAttribute('aria-busy', 'true')
    else listEl.innerHTML = loading('Đang tải tài liệu…')
    drawBulk()
    try {
      const data = await api.guestList('documents', queryOf(filter), { ...quiet, signal: mine.signal })
      if (mine.signal.aborted || !ctx.alive()) return
      total = Number(data.total) || 0
      const last = Math.max(1, Math.ceil(total / filter.limit))
      if (filter.page > last) return void apply({ page: last })
      items = data.items || []
      facets = data.facets || {}
      drawFilters()
      drawList()
    } catch (error) {
      if (mine.signal.aborted || !ctx.alive()) return
      items = []
      total = 0
      $('[data-summary]').textContent = ''
      $('[data-pager]').innerHTML = ''
      drawBulk()
      listEl.innerHTML = failure({ text: `${message(error)} Bộ lọc bạn chọn vẫn được giữ.` })
    } finally {
      if (request === mine) listEl.removeAttribute('aria-busy')
    }
  }

  function apply(patch) {
    const moved = 'classId' in patch || 'chapterId' in patch
    filter = { ...filter, page: 1, ...patch }
    if (moved) {
      facets = {}
      drawHead()
      drawPicker()
    }
    ctx.updateParams(urlPatch(filter))
    drawFilters()
    drawNotice()
    return load()
  }

  /** Số đếm trên chip đổi sau khi ghi; lỗi ở đây không ảnh hưởng việc đã lưu xong. */
  async function refreshCounts() {
    try {
      await ctx.catalog({ force: true })
      places = await ctx.places()
      if (!ctx.alive()) return
      drawPicker()
      drawNotice()
    } catch { /* giữ số cũ, lần tải sau sẽ cập nhật */ }
  }
  const reload = async () => {
    await refreshCounts()
    if (ctx.alive()) await load()
  }

  async function updateDocuments(chosen, patch, done) {
    const { previous } = await api.guestAction('update-documents', {
      items: chosen.map(it => ({ id: it.id, fromChapterId: it.chapterId, ...patch }))
    }, quiet)
    if (!ctx.alive()) return
    ctx.toast(done, {
      tone: 'ok', duration: 10000, actionLabel: 'Hoàn tác',
      onAction: async () => {
        try {
          await api.guestAction('update-documents', { items: undoItems(previous, patch) }, quiet)
          if (ctx.alive()) ctx.toast('Đã trả lại như cũ.', { tone: 'ok' })
        } catch (error) {
          if (ctx.alive()) ctx.toast(message(error), { tone: 'error' })
        }
        if (ctx.alive()) await reload()
      }
    })
    void reload()
  }

  /** 409 nghĩa là danh sách đang xem đã cũ: tải lại và bỏ chọn. */
  function handleStale(error) {
    if (error?.status === 409) void reload()
    throw error
  }

  function assign(chosen) {
    if (!chosen.length) return
    const same = key => chosen.every(it => it[key] === chosen[0][key]) ? chosen[0][key] : ''
    const start = { classId: same('classId'), chapterId: same('chapterId') }
    const dialog = ctx.dialog({
      title: chosen.length > 1 ? `Gắn ${chosen.length} tài liệu vào bài học` : 'Chọn bài học',
      body: `${chosen.length === 1 ? `<p><strong>${esc(chosen[0].title)}</strong></p>` : ''}${placeFields(places, start, { needLesson: true })}`,
      submitLabel: 'Gắn vào bài',
      onSubmit: async values => {
        const target = readPlace(values, findBranch(places, values).place)
        const { place, chapter, lesson } = findBranch(places, target)
        const w = words(place)
        await updateDocuments(chosen, { chapterId: target.chapterId, lessonId: target.lessonId },
          `Đã gắn ${number(chosen.length)} tài liệu vào ${lesson ? `${w.lesson === 'Bài học' ? 'bài' : 'chủ đề'} ${lesson.name}` : `${w.chapter.toLowerCase()} ${chapter.name}`}.`)
          .catch(handleStale)
      }
    })
    bindPlaceFields(dialog, places)
  }

  function changeKind(chosen) {
    ctx.dialog({
      title: `Đổi loại ${chosen.length} tài liệu`,
      body: `<label class="gs-field"><span>Loại tài liệu</span>${select('kind', 'Loại tài liệu', Object.entries(KINDS), chosen[0].kind)}</label>`,
      submitLabel: 'Đổi loại',
      onSubmit: ({ kind }) => updateDocuments(chosen, { kind }, `Đã đổi ${number(chosen.length)} tài liệu thành ${KINDS[kind]}.`).catch(handleStale)
    })
  }

  async function setLive(chosen, live) {
    const targets = chosen.filter(it => it.live !== live)
    if (bulkBusy || !targets.length) return
    bulkBusy = true
    drawBulk()
    try {
      await updateDocuments(targets, { live }, live
        ? `Đã hiện ${number(targets.length)} tài liệu với khách.` : `Đã ẩn ${number(targets.length)} tài liệu với khách.`)
    } catch (error) {
      if (!ctx.alive()) return
      ctx.toast(message(error), { tone: 'error' })
      if (error?.status === 409) void reload()
    } finally {
      bulkBusy = false
      if (ctx.alive()) drawBulk()
    }
  }

  function edit(item) {
    const dialog = ctx.dialog({
      title: 'Sửa tài liệu',
      body: `<label class="gs-field"><span>Tên tài liệu</span><input class="gs-input" name="title" maxlength="120" required value="${esc(item.title)}"></label>
        ${placeFields(places, { ...item, lessonId: item.lessonId || NO_LESSON })}
        <label class="gs-field"><span>Loại tài liệu</span>${select('kind', 'Loại tài liệu', Object.entries(KINDS), item.kind)}</label>`,
      onSubmit: async values => {
        if (!values.title) throw new Error('Hãy nhập tên tài liệu.')
        const target = readPlace(values, findBranch(places, values).place)
        await api.guestAction('save-document', { id: item.id, title: values.title, kind: values.kind, ...target }, quiet)
        if (!ctx.alive()) return
        ctx.toast('Đã lưu tài liệu.', { tone: 'ok' })
        void reload()
      }
    })
    bindPlaceFields(dialog, places)
  }

  function replaceFile(item) {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.pdf,application/pdf'
    input.addEventListener('change', async () => {
      const file = input.files[0]
      try {
        await checkPdf(file)
      } catch (error) {
        return ctx.toast(message(error), { tone: 'error' })
      }
      if (!ctx.alive()) return
      let url = ''
      const saved = await ctx.confirm({
        title: 'Thay tệp PDF?',
        text: `“${item.title}” sẽ dùng tệp ${file.name} (${size(file.size)}). Tên, vị trí, lượt tải và liên kết đã chia sẻ giữ nguyên.`,
        confirmLabel: 'Thay tệp',
        onConfirm: async () => {
          // Giữ URL sau khi tải để bấm lại chỉ lưu, không tải lại tệp.
          url ||= await api.uploadFile(new File([file], `${crypto.randomUUID()}.pdf`, { type: 'application/pdf' }))
          if (!url) throw new Error('Không nhận được địa chỉ của tệp vừa tải.')
          await api.guestAction('save-document', {
            id: item.id, title: item.title, classId: item.classId, chapterId: item.chapterId, lessonId: item.lessonId || null,
            kind: item.kind, url, sizeBytes: file.size
          }, quiet)
        }
      })
      if (!saved || !ctx.alive()) return
      ctx.toast('Đã thay tệp PDF.', { tone: 'ok' })
      void load()
    })
    input.click()
  }

  async function copyLink(item) {
    const link = documentLink(item.id)
    try {
      await navigator.clipboard.writeText(link)
      ctx.toast(item.live ? 'Đã sao chép liên kết khách.' : 'Đã sao chép. Tài liệu đang ẩn nên khách chưa mở được.', { tone: item.live ? 'ok' : 'warn' })
    } catch {
      ctx.dialog({ title: 'Liên kết khách', body: `<label class="gs-field"><span>Sao chép liên kết này</span><input class="gs-input" readonly value="${esc(link)}"></label>`,
        submitLabel: 'Xong', onSubmit: () => {} })
    }
  }

  async function hideScope(btn) {
    const { place, chapter } = branch()
    btn.disabled = true
    try {
      await api.guestAction('set-visible', { type: chapter ? 'chapter' : 'track', id: (chapter || place).id, visible: false }, quiet)
      if (!ctx.alive()) return
      ctx.toast(`Đã ẩn ${(chapter || place).name} với khách. Bật lại trong Mục lục.`, { tone: 'ok' })
      await reload()
    } catch (error) {
      if (!ctx.alive()) return
      btn.disabled = false
      ctx.toast(message(error), { tone: 'error' })
    }
  }

  const clear = () => {
    clearTimeout(searchTimer)
    $('.gs-search-input').value = ''
    return apply({ q: '', lessonId: '', unassigned: '', kind: '', status: '' })
  }
  const chosen = () => items.filter(it => picked.has(it.id))
  const actions = {
    clear,
    loose: () => apply(filter.unassigned ? { unassigned: '' }
      // Lọc tệp chưa gắn là để gắn theo lô, nên mở sẵn trang dài nhất.
      : { unassigned: 'true', lessonId: '', limit: 50 }),
    filters: btn => {
      const open = $('.gsd-tools').classList.toggle('is-open')
      btn.setAttribute('aria-expanded', String(open))
    },
    retry: () => load(),
    page: async btn => {
      await apply({ page: Number(btn.dataset.page) })
      if (ctx.alive()) $('.gsd-bar').scrollIntoView({ block: 'nearest' })
    },
    unpick: () => { picked.clear(); drawList() },
    'assign-one': btn => assign([itemOf(btn)]),
    'bulk-assign': () => assign(chosen()),
    'bulk-kind': () => changeKind(chosen()),
    'bulk-hide': () => setLive(chosen(), false),
    'bulk-show': () => setLive(chosen(), true),
    'hide-scope': hideScope,
    menu: btn => {
      if (btn.getAttribute('aria-expanded') === 'true') return closeMenu?.(true)
      const item = itemOf(btn)
      closeMenu = openMenu(btn, [
        { label: 'Sửa', icon: 'pen', run: () => edit(item) },
        { label: 'Xem PDF', icon: 'eye', href: item.url },
        { label: 'Sao chép liên kết khách', icon: 'link', run: () => copyLink(item) },
        { label: 'Thay tệp PDF', icon: 'rotate', run: () => replaceFile(item) }
      ], ctx.signal)
    }
  }
  const itemOf = el => items.find(it => it.id === el.closest('[data-id]')?.dataset.id)
  const listen = (type, fn) => ctx.body.addEventListener(type, fn, { signal: ctx.signal })

  listen('click', event => {
    const btn = event.target.closest('[data-act]')
    if (btn && !btn.disabled) actions[btn.dataset.act]?.(btn)
  })
  listen('input', event => {
    if (!event.target.matches('.gs-search-input')) return
    clearTimeout(searchTimer)
    searchTimer = setTimeout(() => {
      const q = $('.gs-search-input').value.trim().slice(0, 150)
      if (ctx.alive() && q !== filter.q) apply({ q })
    }, 300)
  })
  listen('change', event => {
    const el = event.target
    if (el === allBox) {
      picked.clear()
      if (allBox.checked) for (const it of items) picked.add(it.id)
      for (const box of listEl.querySelectorAll('[data-pick]')) {
        box.checked = allBox.checked
        box.closest('tr').classList.toggle('is-selected', allBox.checked)
      }
      return drawBulk()
    }
    if (el.matches('[data-pick]')) {
      const { id } = itemOf(el)
      if (el.checked) picked.add(id)
      else picked.delete(id)
      el.closest('tr').classList.toggle('is-selected', el.checked)
      return drawBulk()
    }
    if (el.matches('[data-live]')) {
      const item = itemOf(el)
      return void flipSwitch(el, live => api.guestAction('toggle', { resource: 'documents', id: item.id, live }, quiet), {
        toast: ctx.toast,
        onSaved: live => {
          item.live = live
          drawBulk()
        }
      })
    }
    if (el.name === 'limit') return void apply({ limit: Number(el.value) })
    if (el.name === 'lessonId') return void apply({ lessonId: el.value === NO_LESSON ? '' : el.value, unassigned: el.value === NO_LESSON ? 'true' : '' })
    if (['kind', 'status', 'sort'].includes(el.name)) void apply({ [el.name]: el.value })
  })
  bindPicker($('[data-picker]'), { signal: ctx.signal, onChange: next => apply({ ...next, lessonId: '' }) })

  drawHead()
  drawPicker()
  drawFilters()
  drawNotice()
  void load()

  return () => {
    clearTimeout(searchTimer)
    request?.abort()
    closeMenu?.()
  }
}
