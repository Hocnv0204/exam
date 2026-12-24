import { api } from '../../api.js'
import { escapeHtml as esc, normalizeSearchText as fold } from '../../utils/curriculum-search.js'
import { findBranch, words } from '../../utils/guest-catalog.js'
import { button, icon, loading, message, number, search, select } from './ui.js'
import { card, examHref } from './stats.js'
import { bindDestination, destinationFields } from './exams.js'

const quiet = { silent: true }
const MAX = 20
const PAGE_SIZE = 8
const TITLE_MAX = 120

/** Tên gợi ý gồm nơi đặt và chương để khách phân biệt; bỏ phần tên gốc đã có sẵn. */
export function suggestTitle(places, dest, name) {
  const { place, chapter } = findBranch(places, dest)
  const base = String(name || '').trim()
  const parts = [place?.name, chapter?.name].filter(part => part && !fold(base).includes(fold(part)))
  for (const prefix of [parts, parts.slice(0, 1)]) {
    const title = [...prefix, base].join(' - ')
    if (title.length <= TITLE_MAX) return title
  }
  return base.slice(0, TITLE_MAX).trim()
}

/** Lỗi đầu tiên của một đề trước khi gửi, rỗng nếu đủ. */
export function checkItem(places, item) {
  const { place, chapter, lesson } = findBranch(places, item.dest)
  const w = words(place)
  if (!item.title.trim()) return ['title', 'Hãy nhập tên đề.']
  if (!place) return ['classId', 'Hãy chọn lớp hoặc kì thi.']
  if (!chapter) return ['chapterId', `Hãy chọn ${w.chapter.toLowerCase()}.`]
  if (!lesson) return ['lessonId', `Hãy chọn ${w.lesson.toLowerCase()}.`]
  return null
}

export function sourceRow(it, checked, full) {
  const meta = [it.className, it.chapterTitle, it.durationMinutes ? `${number(it.durationMinutes)} phút` : ''].filter(Boolean).join(' · ')
  return `<li class="${checked ? 'is-picked' : ''}"><label><input type="checkbox" data-source value="${esc(it.id)}"${checked ? ' checked' : ''}${!checked && full ? ' disabled' : ''}>
    <span class="gsi-lines"><strong>${esc(it.title)}</strong><small>${esc(meta)}</small></span></label>
    <a class="gsi-link" href="#create-homework?homeworkId=${encodeURIComponent(it.id)}" target="_blank" rel="noopener" aria-label="Xem đề ${esc(it.title)} trong tab mới">${icon('eye')} Xem đề</a></li>`
}

export function itemHtml(places, item) {
  return `<article class="gsp-item" data-item="${esc(item.id)}"><header><h3>${esc(item.source.title)}</h3>${button({ label: `Bỏ đề ${item.source.title}`, icon: 'xmark', kind: 'quiet', act: 'remove', iconOnly: true })}</header>
    <label class="gs-field"><span>Tên đề trên site khách</span><input class="gs-input" name="title" maxlength="${TITLE_MAX}" value="${esc(item.title)}" autocomplete="off"></label>
    <div>${destinationFields(places, item.dest)}</div>
    <p class="gs-dialog-error" role="alert" data-item-error>${esc(item.error)}</p></article>`
}

export async function mount(ctx) {
  const places = await ctx.places()
  if (!ctx.alive()) return
  const start = findBranch(places, { classId: ctx.params.get('classId'), chapterId: ctx.params.get('chapterId'), lessonId: ctx.params.get('lessonId') })
  const picked = new Map()
  let lastDest = { classId: start.place?.id || '', chapterId: start.chapter?.id || '', lessonId: start.lesson?.id || '' }
  let sources = []
  let page = 1
  let pages = 1
  let total = 0
  let request = null
  let timer = 0
  let busy = false

  ctx.setHead({ title: 'Sao chép đề học sinh', subtitle: 'Dùng lại đề của lớp đang dạy cho khách.', back: { label: 'Phòng thi', href: ctx.listHref() } })
  const ALL = { sourceClass: 'Mọi lớp', sourceChapter: 'Tất cả chương', sourceLesson: 'Tất cả bài học' }
  ctx.body.innerHTML = `<div class="gsp-grid">
    <section class="gsi-panel" aria-label="1. Chọn đề nguồn">
      <header class="gsi-card-head is-inset"><div><h2>1. Chọn đề nguồn</h2><p>Chọn được tối đa ${MAX} đề cùng lúc.</p></div></header>
      <div class="gsp-filters">${search('', 'Tìm đề nguồn', { name: 'sourceSearch', label: 'Tìm đề nguồn' })}
        ${select('sourceClass', 'Lớp nguồn', [['', 'Đang tải…']], '', { disabled: true })}
        ${select('sourceChapter', 'Chương nguồn', [['', ALL.sourceChapter]], '', { disabled: true })}
        ${select('sourceLesson', 'Bài học nguồn', [['', ALL.sourceLesson]], '', { disabled: true })}</div>
      <div data-sources aria-live="polite"></div>
    </section>
    <div class="gsi-main"><div data-done></div>
    ${card({ title: '2. Lưu vào phòng thi của khách', hint: 'Đề gốc của lớp không đổi. Bài làm của học sinh không được sao chép.', body: `<form class="gsp-form" data-form novalidate>
      <fieldset data-fields><div class="gsp-items" data-items></div>
      <fieldset class="gsp-after"><legend>Sau khi sao chép</legend>
        <label><input type="radio" name="open" value="" checked> Lưu bản nháp để xem lại</label>
        <label><input type="radio" name="open" value="1"> Mở cho khách ngay</label></fieldset></fieldset>
      <p class="gs-dialog-error" role="alert" data-form-error></p>
      <div class="gsp-foot">${button({ label: 'Hủy', href: ctx.listHref() })}<button type="submit" class="gs-btn gs-btn--primary" data-submit disabled></button></div></form>` })}</div></div>`
  const $ = selector => ctx.body.querySelector(selector)
  const form = $('[data-form]')
  const levels = ['sourceClass', 'sourceChapter', 'sourceLesson'].map(name => $(`[name="${name}"]`))
  const boxOf = id => $(`[data-item="${CSS.escape(id)}"]`)

  /* ---- Đề nguồn ---- */

  const loaders = [
    signal => api.getClasses('', { ...quiet, signal }),
    signal => api.getChapters(levels[0].value, { ...quiet, signal }),
    signal => api.getLessons(levels[1].value, { ...quiet, signal })
  ]
  const levelRequests = []
  const setOptions = (el, rows) => { el.innerHTML = rows.map(([value, text]) => `<option value="${esc(value)}">${esc(text)}</option>`).join('') }

  async function fillLevel(index) {
    for (let i = index; i < levels.length; i++) {
      levelRequests[i]?.abort()
      levels[i].disabled = true
      setOptions(levels[i], [['', ALL[levels[i].name]]])
    }
    const el = levels[index]
    if (!el || (index && !levels[index - 1].value)) return
    const mine = levelRequests[index] = new AbortController()
    setOptions(el, [['', 'Đang tải…']])
    try {
      const result = await loaders[index](mine.signal)
      if (mine.signal.aborted || !ctx.alive()) return
      setOptions(el, [['', ALL[el.name]], ...(Array.isArray(result) ? result : result?.items || []).map(x => [x.id, x.name || x.title])])
    } catch {
      if (mine.signal.aborted || !ctx.alive()) return
      setOptions(el, [['', 'Chưa tải được'], ['retry', 'Thử lại']])
    }
    el.disabled = false
  }

  function drawSources() {
    const full = picked.size >= MAX
    const from = (page - 1) * PAGE_SIZE + 1
    $('[data-sources]').innerHTML = sources.length ? `<ul class="gsp-sources">${sources.map(it => sourceRow(it, picked.has(it.id), full)).join('')}</ul>
      <div class="gsp-pager"><span>${number(from)}–${number(from + sources.length - 1)} / ${number(total)} đề</span>
        ${button({ label: 'Trang trước', icon: 'chevron-left', act: 'prev', iconOnly: true, disabled: page <= 1 })}
        ${button({ label: 'Trang sau', icon: 'chevron-right', act: 'next', iconOnly: true, disabled: page >= pages })}</div>`
      : '<p class="gsi-empty is-inset">Không có đề phù hợp. Thử từ khóa hoặc lớp khác.</p>'
  }

  async function loadSources(next = 1) {
    clearTimeout(timer)
    request?.abort()
    const mine = request = new AbortController()
    page = next
    const box = $('[data-sources]')
    if (sources.length) box.setAttribute('aria-busy', 'true')
    else box.innerHTML = loading('Đang tải đề nguồn…')
    const [classId, chapterId, lessonId] = levels.map(el => (el.value === 'retry' ? '' : el.value))
    try {
      const data = await api.getHomeworks({ classId, chapterId, lessonId, search: $('[name="sourceSearch"]').value.trim().slice(0, 150), page, pageSize: PAGE_SIZE }, '', '', { ...quiet, signal: mine.signal })
      if (mine.signal.aborted || !ctx.alive()) return
      sources = Array.isArray(data) ? data : data?.items || []
      total = Number(data?.total) || sources.length
      pages = Math.max(1, Number(data?.totalPages) || 1)
      drawSources()
    } catch (error) {
      if (mine.signal.aborted || !ctx.alive()) return
      sources = []
      box.innerHTML = `<div class="gsi-failed is-inset" role="alert"><p>${esc(message(error))}</p>${button({ label: 'Thử lại', icon: 'rotate-right', act: 'retry' })}</div>`
    } finally {
      if (request === mine) box.removeAttribute('aria-busy')
    }
  }

  /* ---- Đề đã chọn ---- */

  function drawSubmit() {
    const n = picked.size
    const btn = $('[data-submit]')
    btn.disabled = busy || !n
    btn.innerHTML = `${icon('copy')}<span>${busy ? 'Đang sao chép…' : n ? `Sao chép ${number(n)} đề` : 'Sao chép đề'}</span>`
  }

  function drawItems() {
    $('[data-items]').innerHTML = picked.size ? [...picked.values()].map(it => itemHtml(places, it)).join('')
      : '<p class="gsi-empty">Chọn đề ở danh sách bên cạnh để bắt đầu.</p>'
    drawSubmit()
  }

  function add(source) {
    const dest = { ...lastDest }
    const item = { id: source.id, source, dest, title: suggestTitle(places, dest, source.title), edited: false, error: '' }
    if (!picked.size) $('[data-items]').innerHTML = ''
    picked.set(source.id, item)
    $('[data-items]').insertAdjacentHTML('beforeend', itemHtml(places, item))
  }

  function place(item, dest) {
    item.dest = lastDest = { ...dest }
    if (!item.edited) item.title = suggestTitle(places, dest, item.source.title)
  }

  function drop(id) {
    picked.delete(id)
    boxOf(id)?.remove()
    if (!picked.size) drawItems()
  }

  function setError(item, text, field) {
    item.error = text
    const box = boxOf(item.id)
    box.querySelector('[data-item-error]').textContent = text
    if (field) box.querySelector(`[name="${field}"]`)?.focus()
  }

  async function submit() {
    if (busy || !picked.size) return
    let bad = false
    for (const item of picked.values()) {
      const problem = checkItem(places, item)
      setError(item, problem?.[1] || '', !bad && problem?.[0])
      bad ||= Boolean(problem)
    }
    const errorBox = $('[data-form-error]')
    errorBox.textContent = ''
    if (bad) return
    const open = Boolean(form.elements.open.value)
    busy = true
    $('[data-fields]').disabled = true
    drawSubmit()
    try {
      const { results } = await api.guestAction('copy-exams', { open, items: [...picked.values()].map(it => ({ homeworkId: it.id, lessonId: it.dest.lessonId, title: it.title.trim() })) }, quiet)
      if (!ctx.alive()) return
      const done = []
      for (const result of results) {
        const item = picked.get(result.homeworkId)
        if (!item) continue
        if (result.error) setError(item, result.error)
        else {
          done.push({ ...result, title: item.title.trim() })
          drop(result.homeworkId)
        }
      }
      drawSources()
      if (done.length) {
        const drafts = done.filter(it => !it.live).length
        $('[data-done]').innerHTML = card({ title: `Đã sao chép ${number(done.length)} đề`, cls: 'gsp-done',
          hint: !drafts ? 'Khách đã vào làm được.' : drafts < done.length || open ? `${number(drafts)} đề đang là bản nháp.` : 'Đang là bản nháp, khách chưa thấy.',
          body: `<ul class="gsp-links">${done.map(it => `<li><a href="${esc(examHref(it.id))}">${esc(it.title)}</a>${it.live ? '' : ' (nháp)'}</li>`).join('')}</ul>` })
        $('[data-done]').scrollIntoView?.({ block: 'nearest' })
        ctx.toast(picked.size ? `Đã sao chép ${number(done.length)} đề, còn ${number(picked.size)} đề lỗi.` : `Đã sao chép ${number(done.length)} đề.`, { tone: picked.size ? 'warn' : 'ok' })
        ctx.catalog({ force: true }).catch(() => {})
      } else ctx.toast('Chưa sao chép được đề nào. Xem lỗi ở từng đề.', { tone: 'error' })
    } catch (error) {
      if (!ctx.alive()) return
      // Mất kết nối giữa chừng thì máy chủ có thể đã tạo xong một phần.
      errorBox.textContent = error?.status >= 400 && error.status < 500 ? message(error)
        : `${message(error)} Có thể một số đề đã được tạo. Hãy xem Phòng thi trước khi thử lại để tránh trùng.`
    } finally {
      busy = false
      if (ctx.alive()) {
        $('[data-fields]').disabled = false
        drawSubmit()
      }
    }
  }

  const listen = (type, fn) => ctx.body.addEventListener(type, fn, { signal: ctx.signal })
  listen('click', event => {
    const btn = event.target.closest('[data-act]')
    if (!btn || btn.disabled) return
    const { act } = btn.dataset
    if (act === 'prev') void loadSources(page - 1)
    if (act === 'next') void loadSources(page + 1)
    if (act === 'retry') void loadSources(page)
    if (act === 'remove') {
      drop(btn.closest('[data-item]').dataset.item)
      drawSubmit()
      drawSources()
    }
  })
  listen('change', event => {
    const el = event.target
    if (el.matches('[data-source]')) {
      const source = sources.find(it => it.id === el.value)
      if (busy || (el.checked && picked.size >= MAX)) el.checked = !el.checked
      else {
        if (el.checked) add(source)
        else drop(el.value)
        drawSubmit()
        drawSources()
        $(`[data-source][value="${CSS.escape(source.id)}"]`)?.focus({ preventScroll: true })
      }
    }
    const level = levels.indexOf(el)
    if (level >= 0) {
      const again = el.value === 'retry'
      void fillLevel(again ? level : level + 1)
      if (!again) void loadSources()
    }
  })
  listen('input', event => {
    const el = event.target
    if (el.name === 'sourceSearch') {
      clearTimeout(timer)
      timer = setTimeout(() => { if (ctx.alive()) void loadSources() }, 300)
    }
    if (el.name === 'title') {
      const item = picked.get(el.closest('[data-item]').dataset.item)
      item.title = el.value
      item.edited = Boolean(el.value.trim())
    }
  })
  listen('submit', event => {
    if (event.target !== form) return
    event.preventDefault()
    void submit()
  })
  bindDestination(ctx, $('[data-items]'), () => places, (box, dest) => {
    const item = picked.get(box.closest('[data-item]').dataset.item)
    place(item, dest)
    boxOf(item.id).querySelector('[name="title"]').value = item.title
    if (!dest.lessonId) return
    // Đề nào chưa chọn nơi lưu thì đi cùng nơi vừa chọn, khỏi phải chọn lại từng đề.
    for (const other of picked.values()) {
      if (other.dest.classId) continue
      place(other, dest)
      boxOf(other.id).outerHTML = itemHtml(places, other)
    }
  })

  drawItems()
  void fillLevel(0)
  void loadSources()
  return () => {
    clearTimeout(timer)
    request?.abort()
    levelRequests.forEach(r => r?.abort())
  }
}
