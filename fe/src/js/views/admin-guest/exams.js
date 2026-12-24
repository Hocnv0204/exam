import { api } from '../../api.js'
import { renderMascot } from '../../components/mascot.js'
import { escapeHtml as esc } from '../../utils/curriculum-search.js'
import { findBranch, placeLabel, words } from '../../utils/guest-catalog.js'
import { scopeText } from './documents.js'
import {
  bindPicker, button, chip, empty, failure, flipSwitch, icon, loading, message, number, pager, picker,
  search, select, table, toggle
} from './ui.js'

if (typeof document !== 'undefined' && document.head) import('../../../css/admin-pro/pages/guest-site-exams.css')

const STATUSES = [['', 'Mọi trạng thái'], ['live', 'Đang mở'], ['draft', 'Bản nháp'], ['duplicate', 'Trùng tên']]
const PRACTICES = [['', 'Mọi hình thức'], ['true', 'Luyện miễn phí'], ['false', 'Chỉ tài khoản khách']]
const SORTS = [['attention', 'Cần xử lý trước'], ['new', 'Mới nhất'], ['attempts', 'Nhiều lượt thi'], ['title', 'Tên A–Z']]
const LIMITS = [10, 20, 50]
const FILTER_KEYS = ['q', 'lessonId', 'status', 'duplicate', 'practice']
const quiet = { silent: true }

const oneOf = (value, allowed, fallback = '') => (allowed.includes(value) ? value : fallback)

/** Đọc bộ lọc từ địa chỉ; chấp nhận cả status=duplicate hoặc duplicate=true. */
export function readFilter(params, places) {
  const get = key => params.get(key) || ''
  const { place, chapter, lesson } = findBranch(places, {
    classId: get('classId'), chapterId: get('chapterId'), lessonId: get('lessonId')
  })
  const rawStatus = get('status')
  const isDup = get('duplicate') === 'true' || rawStatus === 'duplicate'
  return {
    classId: place?.id || '',
    chapterId: chapter?.id || '',
    lessonId: lesson?.id || '',
    status: isDup ? '' : oneOf(rawStatus, ['live', 'draft']),
    duplicate: isDup ? 'true' : '',
    practice: oneOf(get('practice'), ['true', 'false']),
    sort: oneOf(get('sort'), SORTS.map(s => s[0]), 'attention'),
    q: get('q').trim().slice(0, 150),
    page: Math.max(1, Math.floor(Number(get('page'))) || 1),
    limit: oneOf(Number(get('limit')), LIMITS, 10)
  }
}

export const queryOf = filter => ({ ...filter, admin: true })

export const urlPatch = filter => ({
  ...filter,
  sort: filter.sort === 'attention' ? '' : filter.sort,
  page: filter.page > 1 ? filter.page : '',
  limit: filter.limit === 10 ? '' : filter.limit
})

export const examLink = id =>
  `${globalThis.location?.origin || ''}${globalThis.location?.pathname || '/'}#guest-exams?id=${encodeURIComponent(id)}`

export function editExamLink(item, fallbackClassId = '') {
  const params = new URLSearchParams()
  const classId = item?.classId || fallbackClassId
  if (classId) params.set('guestClassId', classId)
  if (item?.id) params.set('homeworkId', item.id)
  return `#create-homework?${params.toString()}`
}

/** Vị trí đích khi tạo đề mới; chưa chọn lớp/kì thi thì dùng lớp đầu tiên. */
export function examCreateTarget(places, filter = {}, overrides = {}) {
  const list = Array.isArray(places) ? places : []
  const rawClassId = overrides.classId !== undefined ? overrides.classId : filter.classId
  const fallback = list.find(p => p.kind !== 'track') || list[0]
  const place = (rawClassId && list.find(p => String(p.id) === String(rawClassId))) || fallback
  if (!place) return null
  const samePlace = String(place.id) === String(rawClassId)
  const chapterId = samePlace ? (overrides.chapterId !== undefined ? overrides.chapterId : filter.chapterId || '') : ''
  const lessonId = samePlace ? (overrides.lessonId !== undefined ? overrides.lessonId : filter.lessonId || '') : ''
  const params = new URLSearchParams({ guestClassId: place.id })
  if (chapterId) params.set('chapterId', chapterId)
  if (lessonId) params.set('lessonId', lessonId)
  return { place, chapterId, lessonId, query: params.toString() }
}

export function createCardsHtml(places, filter = {}) {
  const target = examCreateTarget(places, filter)
  const qs = target ? `?${target.query}` : ''
  return `<div class="gse-create" role="group" aria-label="Tạo đề cho khách">
    <a class="gse-create-card" href="#create-homework${esc(qs)}">
      <span class="gse-create-icon">${icon('pen')}</span>
      <span class="gse-create-copy"><b>Soạn đề mới</b><span>Dán Markdown, xem trước rồi lưu</span></span>
      ${icon('chevron-right', 'gse-create-arrow')}
    </a>
    <a class="gse-create-card" href="#question-bank${esc(qs)}">
      <span class="gse-create-icon">${icon('layer-group')}</span>
      <span class="gse-create-copy"><b>Từ ngân hàng câu hỏi</b><span>Lọc theo chương và chọn câu</span></span>
      ${icon('chevron-right', 'gse-create-arrow')}
    </a>
    <button type="button" class="gse-create-card" data-act="copy-open">
      <span class="gse-create-icon">${icon('copy')}</span>
      <span class="gse-create-copy"><b>Sao chép đề học sinh</b><span>Dùng lại đề của lớp đang dạy</span></span>
      ${icon('chevron-right', 'gse-create-arrow')}
    </button>
  </div>`
}

function examLocationText(item, places, filter) {
  const { place, chapter, lesson } = findBranch(places, item)
  const isTrack = Boolean(item.track) || place?.kind === 'track'
  const showLesson = Boolean(lesson?.name)
    && (Boolean(filter.chapterId) || lesson.name !== chapter?.name)
    && !(isTrack && chapter?.lessons?.length === 1)
  const parts = [
    !filter.classId && (place?.name || placeLabel(item)),
    !filter.chapterId && chapter?.name,
    showLesson && lesson.name
  ].filter(Boolean)
  if (parts.length) return parts.join(' · ')
  return !lesson ? words(place).whole : ''
}

export function rowOf(item, places, filter) {
  const where = examLocationText(item, places, filter)
  const qCount = item.questionCount == null ? 'Chưa có' : `${number(item.questionCount)} câu`
  const duration = item.durationMinutes == null ? 'Chưa có' : `${number(item.durationMinutes)} phút`
  const attempts = item.attemptCount == null ? 'Chưa có' : `${number(item.attemptCount)} lượt`
  const avg = item.averageScore == null ? 'Chưa có điểm' : `TB ${number(item.averageScore)}`
  return {
    attrs: { 'data-id': item.id },
    cells: [
      `<div class="gse-title">
        <strong>${esc(item.title)}</strong>
        ${where ? `<span class="gsd-where">${esc(where)}</span>` : ''}
        ${item.duplicateTitle ? `<div>${chip('Trùng tên với đề khác', 'warn', 'triangle-exclamation')}</div>` : ''}
      </div>`,
      `<div class="gse-stack"><span>${esc(qCount)}</span><small>${esc(duration)}</small></div>`,
      `<div class="gse-stack"><span>${esc(attempts)}</span><small>${esc(avg)}</small></div>`,
      toggle({ label: `Luyện miễn phí ${item.title}`, checked: Boolean(item.allowGuestPractice), attrs: { 'data-practice': true } }),
      toggle({ label: `Mở đề ${item.title}`, checked: Boolean(item.live), attrs: { 'data-live': true } }),
      `<div class="gse-actions">
        ${button({ label: `Sửa đề ${item.title}`, icon: 'pen', kind: 'plain', iconOnly: true, href: editExamLink(item, filter.classId) })}
        ${button({ label: `Chia sẻ đề ${item.title}`, icon: 'link', kind: 'plain', act: 'share', iconOnly: true })}
      </div>`
    ]
  }
}

export function emptyTrackHtml(place, chapter) {
  const target = chapter || place
  const parts = chapter ? [chapter] : (place?.chapters || []).filter(ch => !ch.hidden)
  if (!parts.length) {
    return empty({
      title: `${place.name} chưa có phần thi đang hiện`,
      text: 'Thêm hoặc hiện phần thi trong Mục lục để bắt đầu tạo đề.',
      actions: button({
        label: 'Mở Mục lục',
        icon: 'folder',
        kind: 'primary',
        href: `#admin-guest-portal?tab=catalog&kind=track&classId=${encodeURIComponent(place.id)}`
      })
    })
  }
  return `<div class="gse-track-empty">
    <div class="gs-state-mascot">${renderMascot({ mood: 'happy', size: 96 })}</div>
    <h3>${esc(target.name)} chưa có đề luyện</h3>
    <p>Chọn phần thi để tạo đề đầu tiên. Thời gian, số câu và luyện miễn phí đặt riêng cho từng đề.</p>
    <div class="gse-parts-grid">
      ${parts.map(ch => `<div class="gse-part-card">
        <b>${esc(ch.name)}</b>
        <div class="gse-part-meta">
          ${chip(`${number(ch.counts?.documents || 0)} tài liệu`, 'neutral', 'file-lines')}
          ${chip(`${number(ch.counts?.exams || 0)} đề`, Number(ch.counts?.exams) > 0 ? 'neutral' : 'warn', 'file-pen')}
          ${ch.hidden ? chip('Đang ẩn', 'neutral', 'eye-slash') : ''}
        </div>
        <button type="button" class="gs-btn gs-btn--plain" data-act="create-part" data-chapter="${esc(ch.id)}">${icon('plus')}<span>Tạo đề cho phần này</span></button>
      </div>`).join('')}
    </div>
  </div>`
}

/** Bộ chọn lớp/kì thi → chương → bài học đích khi sao chép đề (bắt buộc có bài học). */
export function destinationFields(places, value = {}) {
  const { place, chapter, lesson } = findBranch(places, value)
  const w = words(place)
  const group = kind => (places || []).filter(p => (p.kind === 'track') === (kind === 'track'))
    .map(p => `<option value="${esc(p.id)}"${p === place ? ' selected' : ''}>${esc(p.name)}</option>`).join('')
  const chapters = (place?.chapters || []).map(ch => [ch.id, ch.hidden ? `${ch.name} (đang ẩn)` : ch.name])
  const lessons = (chapter?.lessons || []).map(l => [l.id, l.name])
  const lessonValue = lesson?.id || (lessons.length === 1 ? lessons[0][0] : '')
  const needInlineLesson = Boolean(place && chapter && !lessons.length)

  return `<div class="gsd-fields" data-dest-fields>
    <label class="gs-field"><span>Lớp hoặc kì thi</span><select class="gs-select" name="classId">
      ${place ? '' : '<option value="" selected>Chọn lớp hoặc kì thi</option>'}
      <optgroup label="Theo lớp">${group('class')}</optgroup>
      ${(places || []).some(p => p.kind === 'track') ? `<optgroup label="Kì thi riêng">${group('track')}</optgroup>` : ''}
    </select></label>
    <label class="gs-field"><span>${w.chapter}</span>${select('chapterId', w.chapter,
      [...(chapter ? [] : [['', chapters.length ? `Chọn ${w.chapter.toLowerCase()}` : `Chưa có ${w.chapter.toLowerCase()}`]]), ...chapters],
      chapter?.id || '', { disabled: !place || !chapters.length })}</label>
    <label class="gs-field"><span>${w.lesson}</span>${select('lessonId', w.lesson,
      [...(lessonValue ? [] : [['', lessons.length ? `Chọn ${w.lesson.toLowerCase()}` : `Chưa có ${w.lesson.toLowerCase()}`]]), ...lessons],
      lessonValue, { disabled: !chapter || !lessons.length })}</label>
    ${needInlineLesson ? `<div class="gse-inline-lesson">
      <p>${esc(w.chapter)} “${esc(chapter.name)}” chưa có ${esc(w.lesson.toLowerCase())}. Tạo nhanh tại đây để lưu đề:</p>
      <div class="gse-inline-lesson-row">
        <input type="text" class="gs-input" data-new-lesson-name maxlength="120" autocomplete="off"
          aria-label="Tên ${esc(w.lesson.toLowerCase())} mới" placeholder="Tên ${esc(w.lesson.toLowerCase())} mới">
        <button type="button" class="gs-btn gs-btn--plain" data-create-lesson>${icon('plus')}<span>Tạo ${esc(w.lesson.toLowerCase())}</span></button>
      </div>
      <span class="gse-inline-error" data-lesson-error role="status"></span>
    </div>` : ''}
  </div>`
}

/* ---- Màn hình ---- */

export async function mount(ctx) {
  let places = await ctx.places()
  if (!ctx.alive()) return
  let filter = readFilter(ctx.params, places)
  let items = []
  let total = 0
  let request = null
  let searchTimer = 0

  ctx.setHead({
    title: 'Phòng thi',
    subtitle: 'Đề dành riêng cho khách, tách khỏi lớp đang dạy.'
  })

  ctx.body.innerHTML = `
    <div data-create></div>
    <div data-picker></div>
    <section class="gse-panel" aria-label="Danh sách đề thi">
      <div class="gsd-tools">
        <div class="gsd-search">${search(filter.q, 'Tìm đề thi', { label: 'Tìm đề thi' })}
          <button type="button" class="gs-btn gs-btn--plain gsd-filter-btn" data-act="filters" aria-expanded="false">${icon('filter')}<span>Lọc</span><b data-filter-count></b></button></div>
        <div class="gsd-selects" data-selects></div>
      </div>
      <div class="gse-bar"><p data-summary role="status"></p></div>
      <div data-list></div>
      <div data-pager></div>
    </section>`

  const $ = selector => ctx.body.querySelector(selector)
  const listEl = $('[data-list]')
  const branch = () => findBranch(places, filter)

  function drawCreate() {
    $('[data-create]').innerHTML = createCardsHtml(places, filter)
  }

  function drawPicker() {
    $('[data-picker]').innerHTML = picker({ places, classId: filter.classId, chapterId: filter.chapterId, countKey: 'exams', unit: 'đề' })
  }

  function drawFilters() {
    const { place, chapter } = branch()
    const w = words(place)
    const box = $('[data-selects]')
    const focused = box.contains(document.activeElement) ? document.activeElement.name || document.activeElement.dataset.act : ''
    const showLesson = Boolean(chapter?.lessons?.length > (place?.kind === 'track' ? 1 : 0))
    const changed = FILTER_KEYS.filter(key => filter[key]).length
    const statusValue = filter.duplicate ? 'duplicate' : filter.status
    box.innerHTML = [
      showLesson ? select('lessonId', w.lesson, [['', `Tất cả ${w.lesson.toLowerCase()}`], ...chapter.lessons.map(l => [l.id, l.name])], filter.lessonId) : '',
      select('status', 'Trạng thái', STATUSES, statusValue),
      select('practice', 'Hình thức luyện tập', PRACTICES, filter.practice),
      select('sort', 'Sắp xếp', SORTS, filter.sort),
      changed ? button({ label: 'Xóa lọc', icon: 'xmark', kind: 'quiet', act: 'clear' }) : ''
    ].join('')
    const extra = changed - (filter.q ? 1 : 0)
    $('[data-filter-count]').textContent = extra || ''
    if (focused) (box.querySelector(`[name="${focused}"]`) || $('.gs-search-input'))?.focus({ preventScroll: true })
  }

  function drawEmpty() {
    if (FILTER_KEYS.some(key => filter[key])) {
      return empty({
        title: 'Không có đề thi khớp bộ lọc',
        text: 'Thử từ khóa khác hoặc bỏ bớt điều kiện.',
        actions: button({ label: 'Xóa lọc', icon: 'xmark', kind: 'primary', act: 'clear' })
      })
    }
    const { place, chapter } = branch()
    if (place?.kind === 'track') return emptyTrackHtml(place, chapter)
    const target = chapter || place
    const w = words(place)
    const kind = chapter ? w.chapter : ''
    const createTarget = examCreateTarget(places, filter)
    const createHref = `#create-homework${createTarget ? `?${createTarget.query}` : ''}`
    return empty({
      title: target ? `${kind ? `${kind} ` : ''}${target.name} chưa có đề thi` : 'Chưa có đề thi nào',
      text: 'Soạn đề mới, chọn từ ngân hàng câu hỏi hoặc sao chép đề từ lớp đang dạy.',
      actions: button({ label: 'Soạn đề mới', icon: 'pen', kind: 'primary', href: createHref })
        + button({ label: 'Sao chép đề học sinh', icon: 'copy', act: 'copy-open' })
    })
  }

  function drawList() {
    const scope = branch()
    const hidden = scope.chapter?.hidden || (scope.place && !scope.place.visible)
    $('[data-summary]').innerHTML = `${number(total)} đề thi trong ${esc(scopeText(scope))}${hidden ? ` ${chip('Đang ẩn với khách', 'warn', 'eye-slash')}` : ''}`
    listEl.innerHTML = items.length ? table({
      caption: `Đề thi trong ${scopeText(scope)}`,
      minWidth: 840,
      columns: [
        { label: 'Đề thi' },
        { label: 'Độ dài', width: '110px' },
        { label: 'Lượt thi', width: '130px' },
        { label: 'Luyện miễn phí', width: '126px', align: 'center' },
        { label: 'Đang mở', width: '100px', align: 'center' },
        { label: 'Thao tác', srOnly: true, width: '116px', align: 'right' }
      ],
      rows: items.map(it => rowOf(it, places, filter))
    }) : drawEmpty()
    $('[data-pager]').innerHTML = pager({ page: filter.page, limit: filter.limit, total, unit: 'đề' })
  }

  async function load() {
    request?.abort()
    const mine = new AbortController()
    request = mine
    if (items.length) listEl.setAttribute('aria-busy', 'true')
    else listEl.innerHTML = loading('Đang tải đề thi…')
    try {
      const data = await api.guestList('exams', queryOf(filter), { ...quiet, signal: mine.signal })
      if (mine.signal.aborted || !ctx.alive()) return
      total = Number(data.total) || 0
      const last = Math.max(1, Math.ceil(total / filter.limit))
      if (filter.page > last) return void apply({ page: last })
      items = data.items || []
      drawFilters()
      drawList()
    } catch (error) {
      if (mine.signal.aborted || !ctx.alive()) return
      items = []
      total = 0
      $('[data-summary]').textContent = ''
      $('[data-pager]').innerHTML = ''
      listEl.innerHTML = failure({ text: `${message(error)} Bộ lọc bạn chọn vẫn được giữ.` })
    } finally {
      if (request === mine) listEl.removeAttribute('aria-busy')
    }
  }

  function apply(patch) {
    const moved = 'classId' in patch || 'chapterId' in patch
    filter = { ...filter, page: 1, ...patch }
    if (moved || 'lessonId' in patch) drawCreate()
    if (moved) drawPicker()
    ctx.updateParams(urlPatch(filter))
    drawFilters()
    return load()
  }

  async function refreshCounts() {
    try {
      await ctx.catalog({ force: true })
      places = await ctx.places()
      if (!ctx.alive()) return
      drawCreate()
      drawPicker()
    } catch { /* giữ số cũ, lần tải sau sẽ cập nhật */ }
  }

  async function reload() {
    await refreshCounts()
    if (ctx.alive()) await load()
  }

  async function openShareDialog(item) {
    const link = examLink(item.id)
    const dialog = ctx.dialog({
      title: 'Chia sẻ đề thi',
      body: `<p class="gse-share-title"><strong>${esc(item.title)}</strong></p>
        ${item.live ? '' : `<div class="gse-share-warn" role="status">${icon('triangle-exclamation')}<span>Đề đang ở trạng thái bản nháp nên khách chưa mở được. Hãy bật “Đang mở” khi sẵn sàng.</span></div>`}
        <div class="gse-qr-wrap">
          <canvas class="gse-qr" aria-label="Mã QR dẫn tới ${esc(item.title)}"></canvas>
          <p class="gse-qr-status" role="status">Đang tạo mã QR…</p>
        </div>
        <div class="gse-share-url">
          <label class="gs-field"><span>Đường dẫn cho khách</span>
            <input class="gs-input" type="text" readonly value="${esc(link)}" data-share-input>
          </label>
          <button type="button" class="gs-btn gs-btn--primary" data-copy-link>${icon('copy')}<span>Sao chép</span></button>
        </div>`,
      submitLabel: 'Đóng',
      onSubmit: () => {}
    })
    if (!dialog) return
    dialog.querySelector('[data-dialog-cancel]')?.remove?.()
    const copyBtn = dialog.querySelector('[data-copy-link]')
    const shareInput = dialog.querySelector('[data-share-input]')
    copyBtn?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(link)
        copyBtn.innerHTML = `${icon('check')}<span>Đã sao chép</span>`
        ctx.toast(item.live ? 'Đã sao chép đường dẫn khách.' : 'Đã sao chép. Đề đang nháp nên khách chưa mở được.', {
          tone: item.live ? 'ok' : 'warn'
        })
      } catch {
        shareInput?.focus?.()
        shareInput?.select?.()
        ctx.toast('Hãy sao chép đường dẫn trong ô bên trên.', { tone: 'info' })
      }
    })
    const canvas = dialog.querySelector('.gse-qr')
    const qrStatus = dialog.querySelector('.gse-qr-status')
    try {
      const qrMod = await import('qrcode')
      const qr = qrMod?.toCanvas ? qrMod : qrMod?.default
      if (!dialog.isConnected || !ctx.alive() || typeof qr?.toCanvas !== 'function') return
      await qr.toCanvas(canvas, link, { width: 200, margin: 1 })
      if (qrStatus && dialog.isConnected) qrStatus.textContent = ''
    } catch {
      if (qrStatus && dialog.isConnected) qrStatus.textContent = 'Không tạo được mã QR.'
    }
  }

  function openCopyDialog() {
    const startTarget = examCreateTarget(places, filter)
    const startDest = {
      classId: startTarget?.place?.id || '',
      chapterId: startTarget?.chapterId || '',
      lessonId: startTarget?.lessonId || ''
    }
    const dialog = ctx.dialog({
      title: 'Sao chép đề học sinh',
      body: `<div class="gse-copy-section">
          <h3>1. Chọn đề nguồn (lớp đang dạy)</h3>
          <div class="gse-source-filters">
            <label class="gs-field"><span>Lớp nguồn</span>${select('sourceClass', 'Lớp nguồn', [['', 'Tất cả']], '', { disabled: true })}</label>
            <label class="gs-field"><span>Chương nguồn</span>${select('sourceChapter', 'Chương nguồn', [['', 'Tất cả']], '', { disabled: true })}</label>
            <label class="gs-field"><span>Bài học nguồn</span>${select('sourceLesson', 'Bài học nguồn', [['', 'Tất cả']], '', { disabled: true })}</label>
          </div>
          ${search('', 'Tìm đề nguồn…', { name: 'sourceSearch', label: 'Tìm đề nguồn' })}
          <div class="gse-source-box" data-source-box aria-live="polite"></div>
        </div>
        <div class="gse-copy-section">
          <h3>2. Lưu bản nháp vào phòng thi của khách</h3>
          ${destinationFields(places, startDest)}
          <label class="gs-field"><span>Tên đề mới</span>
            <input class="gs-input" name="title" maxlength="120" required placeholder="Nhập tên đề trên site khách">
          </label>
        </div>`,
      submitLabel: 'Sao chép đề',
      onSubmit: async values => {
        if (!values.homeworkId) throw new Error('Hãy chọn đề nguồn.')
        const { place } = findBranch(places, { classId: values.classId })
        const w = words(place)
        if (!values.classId) throw new Error('Hãy chọn lớp hoặc kì thi đích.')
        if (!values.chapterId) throw new Error(`Hãy chọn ${w.chapter.toLowerCase()} đích.`)
        if (!values.lessonId) throw new Error(`Hãy chọn ${w.lesson.toLowerCase()} đích.`)
        if (!values.title) throw new Error('Hãy nhập tên đề mới.')
        await api.guestAction('copy-exam', {
          homeworkId: values.homeworkId,
          lessonId: values.lessonId,
          title: values.title
        }, quiet)
        if (!ctx.alive()) return
        ctx.toast('Đã sao chép đề thành bản nháp.', { tone: 'ok' })
        void reload()
      }
    })
    if (!dialog) return
    dialog.classList?.add('gse-copy-dialog')

    const form = dialog.querySelector('form')
    const sourceBox = dialog.querySelector('[data-source-box]')
    const sourceClass = form?.elements?.sourceClass
    const sourceChapter = form?.elements?.sourceChapter
    const sourceLesson = form?.elements?.sourceLesson
    const sourceSearch = form?.elements?.sourceSearch
    const titleInput = form?.elements?.title
    const levels = [sourceClass, sourceChapter, sourceLesson]
    const loaders = [
      (sig) => api.getClasses('', { silent: true, signal: sig }),
      (id, sig) => api.getChapters(id, { silent: true, signal: sig }),
      (id, sig) => api.getLessons(id, { silent: true, signal: sig })
    ]
    const levelCtrl = [null, null, null]
    let sourceCtrl = null
    let revision = 0
    let sourceTimer = 0
    let lastAutoTitle = ''
    let lessonBusy = false

    const cleanupCopy = () => {
      clearTimeout(sourceTimer)
      sourceCtrl?.abort()
      for (const c of levelCtrl) c?.abort()
    }
    dialog.addEventListener('close', cleanupCopy, { once: true })
    ctx.signal?.addEventListener('abort', cleanupCopy, { once: true })

    function setOptions(el, rows) {
      if (!el) return
      if (typeof el.replaceChildren === 'function' && typeof Option === 'function') {
        el.replaceChildren(...rows.map(([val, text]) => new Option(text, val)))
      } else {
        el.innerHTML = rows.map(([val, text]) => `<option value="${esc(val)}">${esc(text)}</option>`).join('')
      }
    }

    async function populate(index) {
      const parent = levels[index - 1]
      const parentId = parent?.value
      for (let i = index; i < levels.length; i++) {
        levelCtrl[i]?.abort()
        if (levels[i]) {
          levels[i].disabled = true
          setOptions(levels[i], [['', 'Tất cả']])
        }
      }
      const el = levels[index]
      if (!el || (parent && !parentId)) return
      const ctrl = new AbortController()
      levelCtrl[index] = ctrl
      setOptions(el, [['', 'Đang tải…']])
      try {
        const result = await loaders[index](index === 0 ? ctrl.signal : parentId, ctrl.signal)
        if (ctrl.signal.aborted || !dialog.isConnected || !ctx.alive()) return
        const rows = Array.isArray(result) ? result : (result?.items || [])
        setOptions(el, [['', 'Tất cả'], ...rows.map(x => [x.id, x.name || x.title])])
      } catch {
        if (ctrl.signal.aborted || !dialog.isConnected || !ctx.alive()) return
        setOptions(el, [['', 'Lỗi tải bộ lọc'], ['retry', 'Thử lại']])
      }
      el.disabled = false
    }

    async function loadSource(page = 1) {
      clearTimeout(sourceTimer)
      sourceCtrl?.abort()
      const ctrl = new AbortController()
      sourceCtrl = ctrl
      const id = ++revision
      if (titleInput && titleInput.value.trim() === lastAutoTitle) {
        titleInput.value = ''
        lastAutoTitle = ''
      }
      if (sourceBox) sourceBox.innerHTML = '<p class="gs-loading-text">Đang tải đề nguồn…</p>'
      try {
        const result = await api.getHomeworks({
          classId: sourceClass?.value || '',
          chapterId: sourceChapter?.value || '',
          lessonId: sourceLesson?.value || '',
          search: sourceSearch?.value?.trim() || '',
          page,
          pageSize: 10
        }, '', '', { silent: true, signal: ctrl.signal })
        if (id !== revision || ctrl.signal.aborted || !dialog.isConnected || !ctx.alive()) return
        const rows = Array.isArray(result) ? result : (result?.items || [])
        const last = Math.max(1, Number(result?.totalPages) || 1)
        const entries = [
          ['', rows.length ? 'Chọn đề nguồn' : 'Không có đề phù hợp'],
          ...rows.map(x => [x.id, [x.title, x.className].filter(Boolean).join(' · ')])
        ]
        sourceBox.innerHTML = `<label class="gs-field"><span>Đề nguồn</span>${select('homeworkId', 'Đề nguồn', entries, '', { required: true })}</label>
          ${last > 1 ? `<div class="gse-source-pager">
            <span>Trang ${number(page)} / ${number(last)}</span>
            <div class="gse-source-pager-btns">
              ${button({ label: 'Trước', icon: 'chevron-left', act: 'src-prev', disabled: page <= 1, attrs: { 'data-page': page - 1 } })}
              ${button({ label: 'Sau', icon: 'chevron-right', act: 'src-next', disabled: page >= last, attrs: { 'data-page': page + 1 } })}
            </div>
          </div>` : ''}`
        sourceBox.querySelector('[name="homeworkId"]')?.addEventListener('change', e => {
          const picked = rows.find(x => String(x.id) === String(e.target.value))
          if (titleInput && picked?.title && (!titleInput.value.trim() || titleInput.value.trim() === lastAutoTitle)) {
            titleInput.value = lastAutoTitle = picked.title.trim().slice(0, 120).trim()
          }
        })
      } catch (error) {
        if (id !== revision || ctrl.signal.aborted || !dialog.isConnected || !ctx.alive()) return
        sourceBox.innerHTML = `<div class="gse-source-error"><span>${esc(message(error))}</span>
          ${button({ label: 'Thử lại', icon: 'rotate-right', act: 'src-retry' })}</div>`
      }
    }

    levels.forEach((el, index) => {
      el?.addEventListener('change', () => {
        const retry = el.value === 'retry'
        void populate(retry ? index : index + 1)
        if (!retry) void loadSource(1)
      })
    })
    sourceSearch?.addEventListener('input', () => {
      revision++
      clearTimeout(sourceTimer)
      if (sourceBox) sourceBox.innerHTML = '<p class="gs-loading-text">Đang tìm…</p>'
      sourceTimer = setTimeout(() => { if (dialog.isConnected && ctx.alive()) void loadSource(1) }, 300)
    })
    sourceBox?.addEventListener('click', event => {
      const btn = event.target.closest('[data-act]')
      if (!btn || btn.disabled) return
      if (btn.dataset.act === 'src-retry') void loadSource(1)
      else if (btn.dataset.act === 'src-prev' || btn.dataset.act === 'src-next') {
        void loadSource(Math.max(1, Number(btn.dataset.page) || 1))
      }
    })

    // Đích đến: lớp hoặc kì thi -> chương -> bài học (tạo bài tại chỗ khi chương chưa có bài)
    function renderDest(nextDest, focusSelector = '') {
      const box = dialog.querySelector('[data-dest-fields]')
      if (!box) return
      box.outerHTML = destinationFields(places, nextDest)
      if (focusSelector) dialog.querySelector(`[data-dest-fields] ${focusSelector}`)?.focus()
    }

    async function handleCreateLesson() {
      if (lessonBusy) return
      const box = dialog.querySelector('[data-dest-fields]')
      const nameInput = box?.querySelector('[data-new-lesson-name]')
      const createBtn = box?.querySelector('[data-create-lesson]')
      const errEl = box?.querySelector('[data-lesson-error]')
      const classId = box?.querySelector('[name="classId"]')?.value || ''
      const chapterId = box?.querySelector('[name="chapterId"]')?.value || ''
      const { place, chapter } = findBranch(places, { classId, chapterId })
      const w = words(place)
      const name = nameInput?.value?.trim() || ''
      if (!name) {
        if (errEl) errEl.textContent = `Hãy nhập tên ${w.lesson.toLowerCase()}.`
        nameInput?.focus()
        return
      }
      lessonBusy = true
      if (nameInput) nameInput.disabled = true
      if (createBtn) createBtn.disabled = true
      if (errEl) errEl.textContent = ''
      try {
        const res = await api.guestAction('save-lesson', { classId, chapterId, name }, quiet)
        if (!dialog.isConnected || !ctx.alive()) return
        const createdId = res?.id
        if (chapter && createdId) {
          chapter.lessons = [...(chapter.lessons || []), { id: createdId, name, order: (chapter.lessons?.length || 0) + 1, counts: {} }]
        }
        renderDest({ classId, chapterId, lessonId: createdId }, '[name="lessonId"]')
        ctx.toast(`Đã tạo ${w.lesson.toLowerCase()} ${name}.`, { tone: 'ok' })
        void refreshCounts()
      } catch (error) {
        if (dialog.isConnected && ctx.alive() && errEl) errEl.textContent = message(error)
      } finally {
        lessonBusy = false
        if (nameInput && nameInput.isConnected) nameInput.disabled = false
        if (createBtn && createBtn.isConnected) createBtn.disabled = false
      }
    }

    dialog.addEventListener('change', event => {
      const box = event.target.closest?.('[data-dest-fields]')
      const name = event.target.name
      if (!box || !['classId', 'chapterId'].includes(name)) return
      const next = { classId: box.querySelector('[name="classId"]')?.value || '' }
      if (name === 'chapterId') next.chapterId = event.target.value
      renderDest(next, `[name="${name}"]`)
    })
    dialog.addEventListener('click', event => {
      if (event.target.closest('[data-create-lesson]')) void handleCreateLesson()
    })
    dialog.addEventListener('keydown', event => {
      if (event.key === 'Enter' && event.target.matches?.('[data-new-lesson-name]')) {
        event.preventDefault()
        void handleCreateLesson()
      }
    })

    void populate(0)
    void loadSource(1)
  }

  const clear = () => {
    clearTimeout(searchTimer)
    $('.gs-search-input').value = ''
    return apply({ q: '', lessonId: '', status: '', duplicate: '', practice: '' })
  }

  const itemOf = el => items.find(it => String(it.id) === String(el.closest('[data-id]')?.dataset.id))

  const actions = {
    clear,
    filters: btn => {
      const open = $('.gsd-tools').classList.toggle('is-open')
      btn.setAttribute('aria-expanded', String(open))
    },
    retry: () => load(),
    page: async btn => {
      await apply({ page: Number(btn.dataset.page) })
      if (ctx.alive()) $('.gse-bar')?.scrollIntoView({ block: 'nearest' })
    },
    'copy-open': () => openCopyDialog(),
    share: btn => {
      const item = itemOf(btn)
      if (item) void openShareDialog(item)
    },
    'create-part': btn => {
      const chId = btn.dataset.chapter || ''
      const { chapter } = findBranch(places, { classId: filter.classId, chapterId: chId })
      const singleLessonId = chapter?.lessons?.length === 1 ? chapter.lessons[0].id : ''
      const target = examCreateTarget(places, filter, { chapterId: chId, lessonId: singleLessonId })
      ctx.go(`#create-homework${target ? `?${target.query}` : ''}`)
    }
  }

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
      if (ctx.alive() && q !== filter.q) void apply({ q })
    }, 300)
  })

  listen('change', event => {
    const el = event.target
    if (el.matches('[data-practice]')) {
      const item = itemOf(el)
      if (!item) return
      return void flipSwitch(el, enabled => api.guestAction('set-practice', { id: item.id, enabled }, quiet), {
        toast: ctx.toast,
        onSaved: enabled => { item.allowGuestPractice = enabled }
      })
    }
    if (el.matches('[data-live]')) {
      const item = itemOf(el)
      if (!item) return
      return void flipSwitch(el, live => api.guestAction('toggle', { resource: 'exams', id: item.id, live }, quiet), {
        toast: ctx.toast,
        onSaved: live => { item.live = live }
      })
    }
    if (el.name === 'limit') return void apply({ limit: Number(el.value) })
    if (el.name === 'status') {
      return void apply(el.value === 'duplicate' ? { status: '', duplicate: 'true' } : { status: el.value, duplicate: '' })
    }
    if (['lessonId', 'practice', 'sort'].includes(el.name)) void apply({ [el.name]: el.value })
  })

  bindPicker($('[data-picker]'), { signal: ctx.signal, onChange: next => apply({ ...next, lessonId: '' }) })

  drawCreate()
  drawPicker()
  drawFilters()
  void load()

  return () => {
    clearTimeout(searchTimer)
    request?.abort()
  }
}
