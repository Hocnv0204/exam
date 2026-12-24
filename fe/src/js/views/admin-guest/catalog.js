import { api } from '../../api.js'
import { escapeHtml as esc, normalizeSearchText as fold } from '../../utils/curriculum-search.js'
import { button, chip, empty, failure, flipSwitch, icon, loading, message, number, search, segmented, select, table, toggle } from './ui.js'

if (typeof document !== 'undefined' && document.head) import('../../../css/admin-pro/pages/guest-site-catalog.css')

const quiet = { silent: true }
const count = (node, key) => Number(node?.counts?.[key]) || 0

/** Tình trạng một chương hoặc kì thi, xét từ việc thiếu nặng nhất. */
export function statusOf(node) {
  const docs = count(node, 'documents')
  const exams = count(node, 'exams')
  const lessons = node?.lessons || []
  const lacking = lessons.filter(l => !count(l, 'documents'))
  const blank = lacking.filter(l => !count(l, 'exams')).length
  if (!docs && !exams) return { text: 'Trống', tone: 'warn' }
  if (blank) return { text: `${blank} bài trống`, tone: 'warn' }
  if (!exams) return { text: 'Chưa có đề', tone: 'blue' }
  if (!docs) return { text: 'Chưa có tài liệu', tone: 'blue' }
  if (lacking.length) return { text: `${lacking.length} bài thiếu tài liệu`, tone: 'blue' }
  return { text: 'Đủ', tone: 'ok', icon: 'check' }
}

/** Lý do chưa xóa được, hoặc null. Phần thi luôn có sẵn chủ đề nên chủ đề rỗng không tính là nội dung. */
export function deleteBlock(type, node, track) {
  const parts = [
    count(node, 'documents') && `${number(count(node, 'documents'))} tài liệu`,
    count(node, 'exams') && `${number(count(node, 'exams'))} đề`,
    type === 'track' && node.chapters.length && `${number(node.chapters.length)} phần thi`,
    type === 'chapter' && !track && node.lessons.length && `${number(node.lessons.length)} bài học`
  ].filter(Boolean)
  if (!parts.length) return null
  const listed = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} và ${parts.at(-1)}` : parts[0]
  const hasContent = Boolean(count(node, 'documents') || count(node, 'exams'))
  return {
    listed, hasContent,
    advice: hasContent ? 'Chuyển hoặc xóa các nội dung này trước, kể cả bản nháp.' : 'Hãy xóa các mục này trước.'
  }
}

export function moveTo(ids, id, index) {
  const rest = ids.filter(x => x !== id)
  rest.splice(Math.max(0, Math.min(rest.length, index)), 0, id)
  return rest
}

export function matchChapters(chapters, term) {
  const q = fold(term)
  return q ? chapters.filter(ch => [ch, ...ch.lessons].some(x => fold(x.name).includes(q))) : chapters
}

/**
 * Gửi lần lượt từng lần đổi thứ tự. Đổi tiếp khi lần trước chưa xong thì chỉ giữ bản mới nhất
 * của mỗi danh sách. Lỗi thì bỏ phần đang chờ, vì chúng dựa trên thứ tự máy chủ đã từ chối.
 */
export function orderQueue(send, { onSaved, onError } = {}) {
  const waiting = new Map()
  let running = null
  async function run() {
    let failed = null
    while (waiting.size) {
      const [key, job] = waiting.entries().next().value
      waiting.delete(key)
      try {
        await send(job)
      } catch (error) {
        waiting.clear()
        failed = error
      }
    }
    running = null
    if (failed) onError?.(failed)
    else onSaved?.()
  }
  return {
    push(job) {
      waiting.set(`${job.type}:${job.parentId}`, job)
      running ||= run()
      return running
    },
    idle: () => running || Promise.resolve()
  }
}

const handle = (name, index, total, off) => `<button type="button" class="gsc-handle" data-handle${off ? ' disabled' : ''}
  aria-label="Đổi thứ tự ${esc(name)}, đang ở vị trí ${index + 1} trên ${total}. Phím mũi tên lên, xuống để chuyển."
  title="${off ? 'Xóa ô tìm kiếm để đổi thứ tự' : 'Kéo để đổi thứ tự'}">${icon('grip-vertical')}</button>`
const tag = (kind, n) => chip(kind === 'documents' ? `${number(n)} tài liệu` : `${number(n)} đề`, n ? 'neutral' : 'warn', kind === 'documents' ? 'file-lines' : 'file-pen')
const tool = (act, name, iconName, label) => button({ label: `${label} ${name}`, icon: iconName, kind: 'quiet', act, iconOnly: true })

function addForm(type, parentId, label, action) {
  return `<form class="gsc-add" data-add="${type}" data-parent="${esc(parentId)}">
    <input class="gs-input" name="name" maxlength="120" autocomplete="off" aria-label="${label}" placeholder="${label}">
    <button type="submit" class="gs-btn gs-btn--plain">${icon('plus')}<span>${action}</span></button>
    <p role="alert"></p></form>`
}

const uploadHref = (place, chapter, lesson) => `#admin-guest-portal?${new URLSearchParams({
  tab: 'documents', view: 'upload', classId: place.id, chapterId: chapter.id, ...(lesson && { lessonId: lesson.id })
})}`

export function chapterDetail(place, chapter) {
  const loose = count(chapter, 'unassigned')
  const lessons = chapter.lessons
  return `<div class="gsc-detail-head" data-node="chapter" data-id="${esc(chapter.id)}">
      <div><h2 tabindex="-1">${esc(chapter.name)}</h2>
        <p>${number(count(chapter, 'documents'))} tài liệu, ${number(count(chapter, 'exams'))} đề, ${number(lessons.length)} bài học</p></div>
      ${tool('rename', chapter.name, 'pen', 'Đổi tên')}${tool('delete', chapter.name, 'trash', 'Xóa')}
      <div class="gsc-visible">${toggle({ label: 'Hiện với khách', checked: !chapter.hidden, showLabel: true, attrs: { 'data-visible': 'chapter' } })}</div>
    </div>
    ${loose && lessons.length ? `<div class="gsc-notice">${icon('triangle-exclamation')}
      <p>${number(loose)} tài liệu đang gắn cho cả chương. Khách mở từng bài sẽ không thấy chúng.</p>
      ${button({ label: 'Phân vào từng bài', icon: 'folder', act: 'spread' })}</div>` : ''}
    <ul class="gsc-items" data-sort="lesson" data-parent="${esc(chapter.id)}">${lessons.map((l, i) => `
      <li data-sort-id="${esc(l.id)}" data-node="lesson" data-id="${esc(l.id)}">
        <div class="gsc-item">${handle(l.name, i, lessons.length)}<strong>${i + 1}. ${esc(l.name)}</strong>
          ${tool('rename', l.name, 'pen', 'Đổi tên')}${tool('delete', l.name, 'trash', 'Xóa')}</div>
        <div class="gsc-meta">${tag('documents', count(l, 'documents'))}${tag('exams', count(l, 'exams'))}
          ${button({ label: 'Thêm tài liệu', icon: 'plus', kind: 'quiet', href: uploadHref(place, chapter, l) })}</div>
      </li>`).join('')}</ul>
    ${lessons.length ? '' : '<p class="gsc-none">Chương này chưa có bài học.</p>'}
    ${addForm('lesson', chapter.id, 'Tên bài học mới', 'Thêm bài')}`
}

export function trackDetail(track, opened = new Set()) {
  const parts = track.chapters
  return `<div class="gsc-detail-head" data-node="track" data-id="${esc(track.id)}">
      <div><h2 tabindex="-1">${esc(track.name)}</h2>${track.fullName === track.name ? '' : `<p>${esc(track.fullName)}</p>`}</div>
      ${tool('delete', track.name, 'trash', 'Xóa')}
    </div>
    <form class="gsc-names" data-names>
      <label class="gs-field"><span>Tên hiển thị</span><input class="gs-input" name="name" maxlength="40" value="${esc(track.name)}"></label>
      <label class="gs-field"><span>Tên đầy đủ</span><input class="gs-input" name="fullName" maxlength="120" value="${esc(track.fullName)}"></label>
      <p role="alert"></p><button type="submit" class="gs-btn gs-btn--primary" hidden>Lưu tên</button>
    </form>
    <h3>Phần thi</h3>
    <ul class="gsc-items" data-sort="chapter" data-parent="${esc(track.id)}">${parts.map((ch, i) => `
      <li data-sort-id="${esc(ch.id)}" data-node="chapter" data-id="${esc(ch.id)}">
        <div class="gsc-item">${handle(ch.name, i, parts.length)}<strong>${i + 1}. ${esc(ch.name)}</strong>
          ${tool('rename', ch.name, 'pen', 'Đổi tên')}${tool('delete', ch.name, 'trash', 'Xóa')}
          ${toggle({ label: `Hiện ${ch.name} với khách`, checked: !ch.hidden, attrs: { 'data-visible': 'chapter' } })}</div>
        <div class="gsc-meta">${ch.hidden && !count(ch, 'documents') && !count(ch, 'exams') ? '<span class="gsc-off">Đang ẩn với khách</span>'
          : `${tag('documents', count(ch, 'documents'))}${tag('exams', count(ch, 'exams'))}${ch.hidden ? chip('Đang ẩn', 'warn', 'eye-slash') : ''}
            ${button({ label: 'Thêm tài liệu', icon: 'plus', kind: 'quiet', href: uploadHref(track, ch) })}`}</div>
        <details class="gsc-topics" data-topics="${esc(ch.id)}"${opened.has(ch.id) ? ' open' : ''}><summary>${number(ch.lessons.length)} chủ đề</summary>
          <ul data-sort="lesson" data-parent="${esc(ch.id)}">${ch.lessons.map((l, j) => `
            <li data-sort-id="${esc(l.id)}" data-node="lesson" data-id="${esc(l.id)}" data-chapter-of="${esc(ch.id)}"><div class="gsc-item">
              ${handle(l.name, j, ch.lessons.length)}<span>${esc(l.name)} <small>${number(count(l, 'documents'))} tài liệu, ${number(count(l, 'exams'))} đề</small></span>
              ${tool('rename', l.name, 'pen', 'Đổi tên')}${tool('delete', l.name, 'trash', 'Xóa')}</div></li>`).join('')}</ul>
          ${addForm('lesson', ch.id, 'Tên chủ đề mới', 'Thêm chủ đề')}
        </details>
      </li>`).join('')}</ul>
    ${parts.length ? '' : '<p class="gsc-none">Kì thi này chưa có phần thi.</p>'}
    ${addForm('chapter', track.id, 'Tên phần thi mới', 'Thêm phần')}`
}

export function mainTable(nodes, { track, total, selectedId, searching }) {
  return table({
    caption: track ? 'Các kì thi' : 'Các chương',
    columns: [
      { label: 'Thứ tự', srOnly: true, width: '56px' }, { label: track ? 'Kì thi' : 'Chương' },
      { label: track ? 'Phần thi' : 'Bài', align: 'right', width: '72px' }, { label: 'Tài liệu', align: 'right', width: '72px' },
      { label: 'Đề', align: 'right', width: '48px' }, { label: 'Tình trạng', width: track ? '136px' : '172px' },
      ...(track ? [{ label: 'Hiện', align: 'center', width: '78px' }] : [])
    ],
    rows: nodes.map(({ node, index }) => {
      const status = statusOf(node)
      const selected = node.id === selectedId
      return {
        selected,
        attrs: { 'data-sort-id': node.id, 'data-id': node.id, 'data-node': track ? 'track' : 'chapter' },
        cells: [
          handle(node.name, index, total, searching),
          `<button type="button" class="gsc-open" data-act="open"${selected ? ' aria-current="true"' : ''}><strong>${track ? '' : `${index + 1}. `}${esc(node.name)}</strong>${
            track && node.fullName !== node.name ? `<small>${esc(node.fullName)}</small>` : ''}</button>`,
          number(track ? node.chapters.length : node.lessons.length), number(count(node, 'documents')), number(count(node, 'exams')),
          `<span class="gsc-status">${chip(status.text, status.tone, status.icon)}${!track && node.hidden ? chip('Đang ẩn', 'neutral', 'eye-slash') : ''}</span>`,
          ...(track ? [toggle({ label: `Hiện ${node.name} với khách`, checked: node.visible, attrs: { 'data-visible': 'track' } })] : [])
        ]
      }
    })
  })
}

/** Kéo bằng chuột hoặc ngón tay; bấm phím mũi tên trên tay nắm; bấm tay nắm mà không kéo thì gọi onPick. */
export function bindSort(root, { signal, onDrop, onStep, onPick }) {
  let drag = null
  const rowsOf = list => [...list.children].filter(el => el.dataset.sortId)
  const ids = list => rowsOf(list).map(el => el.dataset.sortId)
  const end = commit => {
    if (!drag) return
    const { list, row, life, moved, before } = drag
    drag = null
    life.abort()
    row.classList.remove('is-dragging')
    if (!moved) return
    if (commit && ids(list).join() !== before.join()) onDrop(list, ids(list), row.dataset.sortId)
    else if (!commit) before.forEach(id => list.append(rowsOf(list).find(el => el.dataset.sortId === id)))
  }
  root.addEventListener('pointerdown', event => {
    const grip = event.target.closest('[data-handle]')
    if (!grip || grip.disabled || event.button || drag) return
    const list = grip.closest('[data-sort]')
    const row = [...list.children].find(el => el.contains(grip))
    const life = new AbortController()
    drag = { list, row, life, moved: false, before: ids(list), y: event.clientY }
    const on = (type, fn) => document.addEventListener(type, fn, { signal: life.signal })
    on('pointermove', e => {
      if (!drag.moved && Math.abs(e.clientY - drag.y) < 5) return
      if (!drag.moved) {
        drag.moved = true
        row.classList.add('is-dragging')
      }
      const target = rowsOf(list).find(el => {
        const box = el.getBoundingClientRect()
        return el !== row && e.clientY > box.top && e.clientY < box.bottom
      })
      if (target) {
        const box = target.getBoundingClientRect()
        const down = Boolean(row.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING)
        // Chỉ đổi chỗ khi đã qua quá nửa dòng, tránh nhấp nháy giữa hai dòng cao thấp khác nhau.
        if (down ? e.clientY > box.top + box.height / 2 : e.clientY < box.top + box.height / 2) target[down ? 'after' : 'before'](row)
      }
      if (e.clientY < 90 || e.clientY > innerHeight - 60) row.scrollIntoView({ block: e.clientY < 90 ? 'center' : 'nearest' })
    })
    on('pointerup', () => end(true))
    on('pointercancel', () => end(false))
    on('keydown', e => { if (e.key === 'Escape') end(false) })
  }, { signal })
  signal.addEventListener('abort', () => end(false), { once: true })
  root.addEventListener('click', event => {
    const grip = event.target.closest('[data-handle]')
    if (grip && !grip.disabled) onPick(grip.closest('[data-sort]'), grip.closest('[data-sort-id]').dataset.sortId)
  }, { signal })
  root.addEventListener('keydown', event => {
    const grip = event.target.closest?.('[data-handle]')
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key]
    if (!grip || !step || drag?.moved) return
    event.preventDefault()
    onStep(grip.closest('[data-sort]'), grip.closest('[data-sort-id]').dataset.sortId, step)
  }, { signal })
}

export async function mount(ctx) {
  const track = ctx.params.get('kind') === 'track'
  const name = { track: 'kì thi', chapter: track ? 'phần thi' : 'chương', lesson: track ? 'chủ đề' : 'bài học' }
  const title = text => text[0].toUpperCase() + text.slice(1)
  const opened = new Set()
  let places = []
  let confirmed = []
  let selectedId = ctx.params.get(track ? 'classId' : 'chapterId') || ''
  let term = track ? '' : ctx.params.get('q') || ''

  ctx.setHead({
    title: 'Mục lục',
    subtitle: track ? 'Mỗi kì thi có các phần thi riêng, không phụ thuộc lớp 11 hay 12.' : 'Dùng chung cho tài liệu và phòng thi. Kéo để đổi thứ tự khách nhìn thấy.',
    actions: segmented([
      { label: 'Theo lớp', href: '#admin-guest-portal?tab=catalog', active: !track },
      { label: 'Kì thi riêng', href: '#admin-guest-portal?tab=catalog&kind=track', active: track }
    ], { label: 'Loại mục lục' }) + button({ label: `Thêm ${track ? name.track : name.chapter}`, icon: 'plus', kind: 'primary', attrs: { 'data-create': true } })
  })
  ctx.body.innerHTML = loading('Đang tải mục lục…')

  const listOf = kind => places.filter(p => (p.kind === 'track') === (kind === 'track'))
  const place = () => {
    const all = listOf(track ? 'track' : 'class')
    return all.find(p => p.id === (track ? selectedId : ctx.params.get('classId'))) || all[0]
  }
  const chapter = () => track ? null : place()?.chapters.find(ch => ch.id === selectedId) || matchChapters(place()?.chapters || [], term)[0]
  const $ = selector => ctx.body.querySelector(selector)
  const say = text => { if ($('[data-say]')) $('[data-say]').textContent = text }

  function draw() {
    if (!$('[data-main]')) {
      ctx.body.innerHTML = `<p class="gs-sr" data-say aria-live="assertive"></p>
        <div class="gsc-layout"><section class="gsc-panel" data-main aria-label="${track ? 'Các kì thi' : 'Các chương'}">
          <div class="gsc-tools">${track ? '<div><h2>Các kì thi</h2><p>Tắt “Hiện” để giấu kì thi với khách cho đến khi có nội dung.</p></div>'
            : `<div data-classes></div>${search(term, 'Tìm chương, bài học', { label: 'Tìm chương, bài học' })}`}</div>
          <div data-table></div></section>
        <section class="gsc-panel gsc-detail" data-detail aria-label="Chi tiết"></section></div>`
    }
    const here = place()
    if (!track) {
      $('[data-classes]').innerHTML = segmented(listOf('class').map(p => ({ label: p.name, value: p.id, active: p === here })), { label: 'Chọn lớp' })
    }
    const all = track ? listOf('track') : here?.chapters || []
    const shown = track ? all : matchChapters(all, term)
    const current = track ? here : chapter()
    selectedId = current?.id || ''
    $('[data-table]').innerHTML = shown.length
      ? mainTable(shown.map(node => ({ node, index: all.indexOf(node) })), { track, total: all.length, selectedId, searching: Boolean(fold(term)) })
      : term ? empty({ title: 'Không tìm thấy chương hay bài học', actions: button({ label: 'Xóa tìm kiếm', kind: 'primary', act: 'clear' }) })
        : empty({ title: track ? 'Chưa có kì thi nào' : `${here?.name || 'Lớp này'} chưa có chương` })
    const body = $('[data-table] tbody')
    if (body) {
      body.dataset.sort = track ? 'track' : 'chapter'
      body.dataset.parent = track ? '' : here.id
    }
    $('[data-detail]').hidden = !current
    $('[data-detail]').innerHTML = !current ? '' : track ? trackDetail(current, opened) : chapterDetail(here, current)
  }

  /** Vẽ lại mà không làm mất ô đang đứng và chữ đang gõ dở. */
  function redraw(focus) {
    const typed = [...ctx.body.querySelectorAll('[data-add]')].map(f => [f.dataset.parent, f.elements.name.value]).filter(x => x[1])
    draw()
    for (const [parent, value] of typed) {
      const input = $(`[data-add][data-parent="${CSS.escape(parent)}"] [name="name"]`)
      if (input) input.value = value
    }
    if (focus) $(focus)?.focus({ preventScroll: true })
  }

  async function read(force) {
    if (force) await ctx.catalog({ force: true })
    const fresh = structuredClone(await ctx.places())
    places = fresh
    confirmed = structuredClone(fresh)
  }
  async function refresh(focus) {
    await queue.idle()
    try {
      await read(true)
    } catch (error) {
      if (ctx.alive()) ctx.toast(`Đã lưu nhưng chưa tải lại được mục lục. ${message(error)}`, { tone: 'warn', actionLabel: 'Tải lại', onAction: () => refresh(focus) })
      return
    }
    if (ctx.alive()) redraw(focus)
  }

  const queue = orderQueue(job => api.guestAction('reorder', job, quiet), {
    onSaved: () => { confirmed = structuredClone(places) },
    onError: error => {
      if (!ctx.alive()) return
      places = structuredClone(confirmed)
      redraw()
      say('Không đổi được thứ tự.')
      ctx.toast(`${message(error)}${error?.status === 409 ? '' : ' Thứ tự đã trở về như cũ.'}`, { tone: 'error' })
      if (error?.status === 409) void refresh()
    }
  })

  const listFor = (type, parentId) => type === 'track' ? listOf('track')
    : type === 'chapter' ? places.find(p => p.id === parentId)?.chapters
      : places.flatMap(p => p.chapters).find(ch => ch.id === parentId)?.lessons
  function reorder(type, parentId, ids, movedId) {
    const list = listFor(type, parentId)
    const sorted = ids.map(id => list.find(x => x.id === id))
    if (type === 'track') places = [...listOf('class'), ...sorted]
    else list.splice(0, list.length, ...sorted)
    redraw(`[data-sort="${type}"] [data-sort-id="${CSS.escape(movedId)}"] [data-handle]`)
    say(`${sorted.find(x => x.id === movedId).name} đã chuyển tới vị trí ${ids.indexOf(movedId) + 1} trên ${ids.length}.`)
    void queue.push({ type, ...(type !== 'track' && { parentId }), ids })
  }
  const idsOf = (type, parentId) => listFor(type, parentId).map(x => x.id)

  function pickPosition(type, parentId, id) {
    const ids = idsOf(type, parentId)
    if (ids.length < 2) return
    const node = listFor(type, parentId).find(x => x.id === id)
    ctx.dialog({
      title: `Chuyển ${node.name}`,
      body: `<label class="gs-field"><span>Vị trí mới</span>${select('position', 'Vị trí mới',
        listFor(type, parentId).map((x, i) => [i, x.id === id ? `${i + 1} (hiện tại)` : `${i + 1}, chỗ của ${x.name}`]), ids.indexOf(id))}</label>`,
      submitLabel: 'Chuyển',
      onSubmit: ({ position }) => {
        // Đóng hộp trước rồi mới vẽ lại, để con trỏ về đúng tay nắm vừa chuyển.
        if (Number(position) !== ids.indexOf(id)) setTimeout(() => ctx.alive() && reorder(type, parentId, moveTo(ids, id, Number(position)), id))
      }
    })
  }

  /** Tìm mục từ nút vừa bấm: { type, node, parentChapter }. */
  function target(el) {
    const host = el.closest('[data-node]')
    const { node: type, id } = host.dataset
    if (type === 'track') return { type, node: places.find(p => p.id === id) }
    const chapters = place().chapters
    if (type === 'chapter') return { type, node: chapters.find(ch => ch.id === id) }
    const parent = chapters.find(ch => ch.lessons.some(l => l.id === id))
    return { type, node: parent.lessons.find(l => l.id === id), parent }
  }

  function rename({ type, node, parent }) {
    ctx.dialog({
      title: `Đổi tên ${name[type]}`,
      body: `<label class="gs-field"><span>Tên ${name[type]}</span><input class="gs-input" name="name" maxlength="120" value="${esc(node.name)}"></label>`,
      onSubmit: async values => {
        if (!values.name) throw new Error(`Hãy nhập tên ${name[type]}.`)
        if (values.name === node.name) return
        await api.guestAction(`save-${type}`, { id: node.id, classId: place().id, ...(parent && { chapterId: parent.id }), name: values.name }, quiet)
        if (!ctx.alive()) return
        ctx.toast('Đã đổi tên.', { tone: 'ok' })
        void refresh()
      }
    })
  }

  async function remove({ type, node, parent }) {
    const block = deleteBlock(type, node, track)
    if (block) {
      const dialog = ctx.dialog({
        title: `Chưa thể xóa ${name[type]} ${node.name}`,
        body: `<p>${title(name[type])} còn ${block.listed}. ${block.advice}</p>`,
        cancelLabel: 'Đóng', submitLabel: 'Xem nội dung',
        onSubmit: () => {
          const chapterId = type === 'chapter' ? node.id : parent?.id
          ctx.go({ tab: count(node, 'documents') ? 'documents' : 'exams', classId: place().id, chapterId, lessonId: type === 'lesson' ? node.id : '' })
        }
      })
      if (!block.hasContent) dialog?.querySelector('[type="submit"]')?.remove()
      return
    }
    const done = await ctx.confirm({
      title: `Xóa ${name[type]}?`,
      text: `“${node.name}” sẽ bị xóa khỏi mục lục${track && type === 'chapter' && node.lessons.length ? ', cùng các chủ đề trống bên trong' : ''}. Không hoàn tác được.`,
      confirmLabel: 'Xóa', danger: true,
      onConfirm: () => api.guestAction(`delete-${type}`, { id: node.id }, quiet)
    })
    if (!done || !ctx.alive()) return
    if (node.id === selectedId) selectedId = ''
    ctx.toast(`Đã xóa ${name[type]} ${node.name}.`, { tone: 'ok' })
    await refresh()
  }

  function create() {
    if (!places.length) return
    const type = track ? 'track' : 'chapter'
    ctx.dialog({
      title: `Thêm ${name[type]}${track ? '' : ` vào ${place().name}`}`,
      body: `<label class="gs-field"><span>${track ? 'Tên hiển thị' : 'Tên chương'}</span><input class="gs-input" name="name" maxlength="${track ? 40 : 120}" autocomplete="off"></label>
        ${track ? '<label class="gs-field"><span>Tên đầy đủ</span><input class="gs-input" name="fullName" maxlength="120" autocomplete="off"></label><p>Kì thi mới đang ẩn. Thêm phần thi rồi bật “Hiện” khi có nội dung.</p>' : ''}`,
      submitLabel: `Thêm ${name[type]}`,
      onSubmit: async values => {
        if (!values.name) throw new Error(`Hãy nhập tên ${name[type]}.`)
        const { id } = await api.guestAction(`save-${type}`, track
          ? { name: values.name, fullName: values.fullName || values.name } : { classId: place().id, name: values.name }, quiet)
        if (!ctx.alive()) return
        term = ''
        if (!track) $('.gs-search-input').value = ''
        selectId(id)
        ctx.toast(`Đã thêm ${name[type]} ${values.name}.`, { tone: 'ok' })
        void refresh('[data-detail] h2')
      }
    })
  }

  function selectId(id) {
    selectedId = id
    ctx.updateParams(track ? { classId: id } : { classId: place().id, chapterId: id, q: term })
  }

  async function submitForm(form, work, focus) {
    const btn = form.querySelector('[type="submit"]')
    const alert = form.querySelector('[role="alert"]')
    if (btn.disabled) return
    btn.disabled = true
    alert.textContent = ''
    try {
      await work()
      if (!ctx.alive()) return
      if (form.elements.name && form.dataset.add) form.elements.name.value = ''
      await refresh(focus)
    } catch (error) {
      if (ctx.alive()) alert.textContent = message(error)
    } finally {
      btn.disabled = false
    }
  }

  const actions = {
    open: btn => {
      selectId(btn.closest('[data-id]').dataset.id)
      redraw(`[data-table] [data-id="${CSS.escape(selectedId)}"] [data-act="open"]`)
      // Màn hẹp: chi tiết nằm dưới bảng, đưa người dùng tới đó.
      if (matchMedia('(max-width: 1100px)').matches) {
        $('[data-detail]').scrollIntoView({ block: 'start' })
        $('[data-detail] h2').focus({ preventScroll: true })
      }
    },
    rename: btn => rename(target(btn)),
    delete: btn => remove(target(btn)),
    spread: () => ctx.go({ tab: 'documents', classId: place().id, chapterId: chapter().id, unassigned: 'true', limit: 50 }),
    clear: () => {
      term = ''
      $('.gs-search-input').value = ''
      ctx.updateParams({ q: '' })
      redraw('.gs-search-input')
    },
    retry: () => start()
  }

  const listen = (type, fn, root = ctx.body) => root.addEventListener(type, fn, { signal: ctx.signal })
  listen('click', event => { if (event.target.closest('[data-create]')) create() }, ctx.head)
  listen('click', event => {
    const seg = event.target.closest('[data-seg]')
    if (seg) {
      ctx.updateParams({ classId: seg.dataset.seg, chapterId: '' })
      selectedId = ''
      return redraw(`[data-seg="${CSS.escape(seg.dataset.seg)}"]`)
    }
    const btn = event.target.closest('[data-act]')
    if (btn && !btn.disabled) actions[btn.dataset.act]?.(btn)
  })
  listen('input', event => {
    const names = event.target.closest('[data-names]')
    if (names) {
      const { name: a, fullName: b } = names.elements
      names.querySelector('[type="submit"]').hidden = a.value.trim() === place().name && b.value.trim() === place().fullName
    }
    if (event.target.matches('.gs-search-input')) {
      term = event.target.value
      ctx.updateParams({ q: term.trim() })
      redraw()
    }
  })
  listen('submit', event => {
    event.preventDefault()
    const form = event.target
    const value = form.elements.name.value.trim()
    if (form.matches('[data-names]')) {
      const { id, name: old } = place()
      return void submitForm(form, async () => {
        if (!value) throw new Error('Hãy nhập tên hiển thị.')
        await api.guestAction('save-track', { id, name: value, fullName: form.elements.fullName.value.trim() || value }, quiet)
        ctx.toast(`Đã lưu tên ${value === old ? 'đầy đủ' : value}.`, { tone: 'ok' })
      })
    }
    const { add: type, parent } = form.dataset
    if (!type) return
    if (type === 'lesson') opened.add(parent)
    void submitForm(form, async () => {
      if (!value) throw new Error(`Hãy nhập tên ${name[type]}.`)
      await api.guestAction(`save-${type}`, { classId: place().id, ...(type === 'lesson' && { chapterId: parent }), name: value }, quiet)
    }, `[data-add][data-parent="${CSS.escape(parent)}"] [name="name"]`)
  })
  // Sự kiện toggle không nổi bọt nên nghe ở pha bắt.
  ctx.body.addEventListener('toggle', event => {
    const id = event.target.dataset?.topics
    if (id) opened[event.target.open ? 'add' : 'delete'](id)
  }, { capture: true, signal: ctx.signal })
  listen('change', event => {
    const input = event.target
    const type = input.dataset.visible
    if (!type) return
    const { node } = target(input)
    void flipSwitch(input, visible => api.guestAction('set-visible', { type, id: node.id, visible }, quiet), {
      toast: ctx.toast,
      onSaved: visible => {
        for (const copy of [places, confirmed].map(list => type === 'track' ? list : list.flatMap(p => p.chapters))) {
          const found = copy.find(x => x.id === node.id)
          if (found && type === 'track') found.visible = visible
          else if (found) found.hidden = !visible
        }
        const blank = visible && !count(node, 'liveDocuments') && !count(node, 'openExams')
        ctx.toast(blank ? `Đã hiện ${node.name}. Khách sẽ thấy trang trống vì chưa có nội dung công khai.`
          : `Đã ${visible ? 'hiện' : 'ẩn'} ${node.name} với khách.`, { tone: blank ? 'warn' : 'ok' })
        redraw(`${input.closest('[data-table]') ? '[data-table]' : '[data-detail]'} [data-id="${CSS.escape(node.id)}"] [data-visible]`)
      }
    })
  })
  bindSort(ctx.body, {
    signal: ctx.signal,
    onDrop: (list, ids, id) => reorder(list.dataset.sort, list.dataset.parent, ids, id),
    onStep: (list, id, step) => {
      const { sort: type, parent } = list.dataset
      const ids = idsOf(type, parent)
      const next = ids.indexOf(id) + step
      if (next >= 0 && next < ids.length) reorder(type, parent, moveTo(ids, id, next), id)
    },
    onPick: (list, id) => pickPosition(list.dataset.sort, list.dataset.parent, id)
  })

  async function start() {
    ctx.body.innerHTML = loading('Đang tải mục lục…')
    try {
      await read()
      if (ctx.alive()) draw()
    } catch (error) {
      if (ctx.alive()) ctx.body.innerHTML = failure({ text: message(error) })
    }
  }
  await start()
}
