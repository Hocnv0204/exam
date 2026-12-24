import { api } from '../../api.js'
import { escapeHtml as esc } from '../../utils/curriculum-search.js'
import { normalizeContent, SITE_SECTIONS } from '../../data/site-content.js'
import { button, icon, failure, loading, message, number, segmented, toggle } from './ui.js'
import { card, when } from './stats.js'
import { bindSort, moveTo } from './catalog.js'

if (typeof document !== 'undefined' && document.head) import('../../../css/admin-pro/pages/guest-site-content.css')

const quiet = { silent: true }
const FRAME = 'site-preview'
const SAVE_DELAY = 900
const LIMITS = { scores: 6, facts: 6, experiences: 10 }
const BLANK = {
  scores: () => ({ subject: '', point: '' }),
  facts: () => ({ label: '', text: '' }),
  experiences: () => ({ title: '', organization: '', period: '', achievements: [] })
}
const SECTION_NOTE = {
  classes: 'Tự lấy từ Lớp học', free: '4 lối vào: tài liệu, phòng thi, học thử, thí nghiệm', quiz: '2 câu: Toán, Hóa',
  latest: 'Tự lấy nội dung mới nhất', roads: 'Lối vào lộ trình Toán, Hóa', benefits: 'Bài tập, báo cáo, điểm danh và các tiện ích khác'
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** Bỏ khoảng trắng thừa và các dòng để trống hết, như bản sẽ gửi lên máy chủ. */
export function tidy(content) {
  const trim = value => (typeof value === 'string' ? value.trim() : Array.isArray(value) ? value.map(trim).filter(v => v !== '')
    : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, trim(v)])) : value)
  const next = trim(content)
  for (const key of Object.keys(BLANK)) next[key] = next[key].filter(row => !same(row, BLANK[key]()))
  return { ...next, phone: next.phone.replace(/[\s.]/g, '') }
}

/** Lỗi đầu tiên: [tên ô, lời nhắc], hoặc null. Máy chủ kiểm tra lại với cùng giới hạn. */
export function firstProblem(content) {
  if (content.name.length < 2) return ['name', 'Hãy nhập tên gia sư.']
  if (content.title.length < 2) return ['title', 'Hãy nhập chức danh.']
  if (!content.intro) return ['intro', 'Hãy nhập lời giới thiệu.']
  if (!/^0\d{9}$/.test(content.phone)) return ['phone', 'Số điện thoại cần 10 chữ số và bắt đầu bằng 0.']
  if (!/^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(content.email)) return ['email', 'Email chưa đúng, ví dụ ten@gmail.com.']
  const row = (key, fields, text) => {
    const at = content[key].findIndex(it => fields.some(f => !it[f]))
    return at < 0 ? null : [`${key}.${at}.${fields.find(f => !content[key][at][f])}`, text]
  }
  return row('scores', ['subject', 'point'], 'Mỗi điểm thi cần tên môn và số điểm.')
    || row('facts', ['label', 'text'], 'Mỗi dòng học vấn cần tên mục và nội dung.')
    || row('experiences', ['title'], 'Mỗi kinh nghiệm cần tên công việc.')
}

const field = (label, name, value, { max, area = 0, type = 'text', hint = '' } = {}) => `<label class="gs-field"><span>${esc(label)}</span>
  ${area ? `<textarea class="gs-input" name="${name}" rows="${area}" maxlength="${max}">${esc(value)}</textarea>`
    : `<input class="gs-input" name="${name}" type="${type}" value="${esc(value)}" maxlength="${max}" autocomplete="off">`}${hint ? `<small>${esc(hint)}</small>` : ''}</label>`

const removeRow = (key, i, name) => button({ label: `Xóa ${name}`, icon: 'trash', kind: 'quiet', act: 'remove-row', iconOnly: true, attrs: { 'data-list': key, 'data-at': i } })
const addRow = (key, content, label) => button({ label, icon: 'plus', act: 'add-row', disabled: content[key].length >= LIMITS[key], attrs: { 'data-list': key } })

export const scoresHtml = content => `${content.scores.map((it, i) => `<div class="gsw-row is-score">${field('Môn', `scores.${i}.subject`, it.subject, { max: 20 })}
  ${field('Điểm', `scores.${i}.point`, it.point, { max: 10 })}${removeRow('scores', i, `điểm ${it.subject}`)}</div>`).join('')}${addRow('scores', content, 'Thêm môn')}`

export const factsHtml = content => `${content.facts.map((it, i) => `<div class="gsw-row">${field('Tên mục', `facts.${i}.label`, it.label, { max: 40 })}
  ${field('Nội dung', `facts.${i}.text`, it.text, { max: 300, area: Math.min(6, Math.max(2, it.text.split('\n').length)) })}${removeRow('facts', i, it.label || 'mục')}</div>`).join('')}${addRow('facts', content, 'Thêm mục')}`

export const experiencesHtml = (content, open = new Set()) => `${content.experiences.map((it, i) => `<details class="gsw-job" data-job="${i}"${open.has(i) ? ' open' : ''}>
  <summary><span class="gsi-lines"><strong>${esc(it.title || 'Công việc mới')}</strong><small>${esc([it.organization, it.period].filter(Boolean).join(' · ') || 'Chưa có chi tiết')}</small></span>${icon('chevron-down')}</summary>
  <div class="gsw-stack">${field('Công việc', `experiences.${i}.title`, it.title, { max: 80 })}
    <div class="gsw-pair">${field('Nơi làm', `experiences.${i}.organization`, it.organization, { max: 160 })}${field('Thời gian', `experiences.${i}.period`, it.period, { max: 40 })}</div>
    ${field('Kết quả học sinh', `experiences.${i}.achievements`, it.achievements.join('\n'), { max: 3700, area: Math.min(10, Math.max(4, it.achievements.length + 1)), hint: 'Mỗi dòng một ý, tối đa 12 dòng. Phần trước dấu hai chấm được in đậm.' })}
    <div class="gsw-actions">${i ? button({ label: 'Đưa lên trên', icon: 'arrow-up', act: 'job-up', attrs: { 'data-at': i } }) : ''}
      ${button({ label: 'Xóa công việc', icon: 'trash', kind: 'danger', act: 'remove-row', attrs: { 'data-list': 'experiences', 'data-at': i } })}</div></div></details>`).join('')}
  ${addRow('experiences', content, 'Thêm công việc')}`

export function sectionsHtml(content) {
  const names = Object.fromEntries(SITE_SECTIONS)
  const total = content.sections.length
  return `<div class="gsw-section is-fixed">${icon('thumbtack')}<span class="gsi-lines"><strong>Thông tin gia sư</strong><small>Luôn ở đầu trang</small></span></div>
    <ul class="gsw-sections" data-sort="sections">${content.sections.map(({ id, visible }, i) => `<li class="gsw-section${visible ? '' : ' is-off'}" data-sort-id="${id}">
      <button type="button" class="gsc-handle" data-handle aria-label="Đổi vị trí ${esc(names[id])}, đang ở ${i + 1} trên ${total}. Dùng phím mũi tên.">${icon('grip-vertical')}</button>
      <span class="gsi-lines"><strong>${esc(names[id])}</strong><small>${esc(id === 'work' ? `${number(content.experiences.length)} công việc` : SECTION_NOTE[id])}</small></span>
      ${toggle({ label: `Hiện mục ${names[id]}`, checked: visible, attrs: { 'data-section': id } })}</li>`).join('')}</ul>`
}

export function formHtml(content) {
  return `<form class="gsi-main" data-form novalidate>
    ${card({ title: 'Thông tin gia sư', hint: 'Hiện ở đầu trang giới thiệu.', body: `<div class="gsw-stack"><div class="gsw-pair">
      ${field('Tên', 'name', content.name, { max: 60 })}${field('Chức danh', 'title', content.title, { max: 80 })}</div>
      ${field('Lời giới thiệu', 'intro', content.intro, { max: 300, area: 3 })}
      ${field('Tiêu đề điểm thi', 'scoreTitle', content.scoreTitle, { max: 60 })}
      <div class="gsw-stack" data-rows="scores">${scoresHtml(content)}</div></div>` })}
    ${card({ title: 'Liên hệ', hint: 'Dùng chung cho nút Zalo, gọi điện và hộp xin tài khoản thi.', body: `<div class="gsw-pair">
      ${field('Số điện thoại, Zalo', 'phone', content.phone, { max: 15, type: 'tel' })}${field('Email', 'email', content.email, { max: 120, type: 'email' })}</div>` })}
    ${card({ title: 'Học vấn, giải thưởng', hint: 'Xuống dòng trong ô nội dung thì trang cũng xuống dòng.', body: `<div class="gsw-stack" data-rows="facts">${factsHtml(content)}</div>` })}
    ${card({ title: 'Kinh nghiệm giảng dạy', hint: 'Bấm một công việc để sửa.', body: `<div class="gsw-stack" data-rows="experiences">${experiencesHtml(content)}</div>` })}
    ${card({ title: 'Các mục trên trang', hint: 'Kéo để đổi thứ tự, tắt để ẩn với khách.', body: `<div data-rows="sections">${sectionsHtml(content)}</div>` })}
  </form>`
}

export async function mount(ctx) {
  let server = null
  let content = null
  let saved = null // bản tidy đã khớp máy chủ
  let conflict = false
  let saving = null
  let failed = ''
  let publishing = false
  let device = 'phone'
  let saveTimer = 0
  let previewTimer = 0
  const $ = selector => ctx.body.querySelector(selector)
  const base = () => normalizeContent(server.published)
  const dirty = () => Boolean(content) && !same(tidy(content), saved)

  ctx.setHead({
    title: 'Trang giới thiệu', subtitle: 'Nội dung khách thấy đầu tiên khi vào site.',
    actions: `<span class="gs-chip" data-state role="status"></span>${button({ label: 'Hủy thay đổi', act: 'discard', disabled: true })}
      ${button({ label: 'Đăng lên site', icon: 'check', kind: 'primary', act: 'publish', disabled: true })}`
  })

  function drawState() {
    if (!content || !ctx.alive()) return
    const problem = firstProblem(tidy(content))
    const changed = dirty() || Boolean(server.draft)
    const [text, tone] = conflict ? ['Đã đổi ở cửa sổ khác', 'danger']
      : problem && dirty() ? ['Chưa lưu, còn ô cần sửa', 'warn']
        : failed ? ['Chưa lưu được', 'danger']
          : saving || dirty() ? ['Đang lưu nháp…', 'neutral']
            : changed ? ['Có thay đổi chưa đăng', 'warn']
              : server.publishedAt ? [`Đã đăng ${when(server.publishedAt)}`, 'ok'] : ['Đang dùng nội dung gốc', 'neutral']
    const chipEl = ctx.head.querySelector('[data-state]')
    if (chipEl.textContent !== text) chipEl.textContent = text
    chipEl.className = `gs-chip gs-chip--${tone}`
    ctx.head.querySelector('[data-act="discard"]').disabled = !changed || conflict || publishing
    ctx.head.querySelector('[data-act="publish"]').disabled = !changed || conflict || publishing
    const alert = $('[data-alert]')
    alert.innerHTML = conflict ? `<p>Nội dung vừa được sửa ở một cửa sổ khác. Các ô bạn sửa từ lúc đó chưa được lưu.</p>${button({ label: 'Tải bản mới nhất', icon: 'rotate-right', act: 'reload' })}`
      : failed ? `<p>${esc(failed)}</p>${button({ label: 'Lưu lại', icon: 'rotate-right', act: 'save' })}` : ''
  }

  function markProblem(problem, focus) {
    for (const el of ctx.body.querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid')
    $('[data-problem]')?.remove()
    if (!problem) return
    const el = $(`[name="${problem[0]}"]`)
    if (!el) return
    const job = el.closest('details')
    if (job && focus) job.open = true
    el.setAttribute('aria-invalid', 'true')
    el.closest('.gs-field').insertAdjacentHTML('beforeend', `<small class="gsw-problem" data-problem role="alert">${esc(problem[1])}</small>`)
    if (focus) el.focus()
  }

  const preview = () => {
    clearTimeout(previewTimer)
    previewTimer = setTimeout(() => $('iframe')?.contentWindow?.postMessage({ type: FRAME, content: tidy(content) }, location.origin), 120)
  }

  /** Lưu lần lượt; đang lưu mà sửa tiếp thì lưu thêm lượt nữa với bản mới nhất. */
  async function save({ last = false } = {}) {
    clearTimeout(saveTimer)
    if (saving) await saving
    if (!dirty() || conflict || firstProblem(tidy(content))) return drawState()
    const sent = tidy(content)
    const job = (async () => {
      try {
        const next = await api.guestAction('save-site-draft', { version: server.version, content: same(sent, base()) ? null : sent }, { ...quiet, ...(last && { keepalive: true }) })
        server = next
        saved = sent
        failed = ''
      } catch (error) {
        if (error?.status === 409) conflict = true
        else failed = `${message(error)} Nội dung bạn vừa sửa vẫn còn ở đây.`
      }
    })()
    saving = job
    drawState()
    await job
    saving = null
    drawState()
    if (!failed && !conflict && dirty() && ctx.alive()) schedule()
  }

  function schedule() {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => void save(), SAVE_DELAY)
  }

  function changed() {
    failed = ''
    if (!$('[data-problem]') || !firstProblem(tidy(content))) markProblem(null)
    drawState()
    preview()
    schedule()
  }

  const redraw = key => {
    const open = new Set([...ctx.body.querySelectorAll('[data-job][open]')].map(el => Number(el.dataset.job)))
    $(`[data-rows="${key}"]`).innerHTML = { scores: scoresHtml, facts: factsHtml, experiences: c => experiencesHtml(c, open), sections: sectionsHtml }[key](content)
    if (key === 'experiences') $('[data-rows="sections"]').innerHTML = sectionsHtml(content)
  }

  function fitPreview() {
    const box = $('[data-stage]')
    if (!box) return
    const width = device === 'phone' ? 375 : 1200
    const scale = Math.min(1, box.clientWidth / width)
    box.style.setProperty('--w', `${width}px`)
    box.style.setProperty('--h', `${device === 'phone' ? 680 : 1500}px`)
    box.style.setProperty('--s', scale)
  }

  function drawPreviewHead() {
    $('[data-devices]').innerHTML = segmented([{ value: 'phone', label: 'Điện thoại', active: device === 'phone' }, { value: 'desktop', label: 'Máy tính', active: device === 'desktop' }], { label: 'Cỡ màn hình xem trước' })
  }

  function use(next) {
    server = next
    content = structuredClone(normalizeContent(server.draft || server.published))
    saved = tidy(content)
    conflict = false
    failed = ''
  }

  function draw() {
    ctx.body.innerHTML = `<div class="gsw-alert gsi-failed" data-alert role="alert"></div><div class="gsw-grid">${formHtml(content)}
      ${card({ title: 'Xem trước', hint: 'Cập nhật ngay khi bạn sửa.', aside: '<div data-devices></div>', cls: 'gsw-preview',
        body: `<div class="gsw-stage" data-stage><iframe name="${FRAME}" title="Xem trước trang giới thiệu" src="${esc(location.pathname)}#gioi-thieu" loading="lazy"></iframe></div>` })}</div>`
    drawPreviewHead()
    fitPreview()
    drawState()
  }

  async function load() {
    ctx.body.innerHTML = loading('Đang tải nội dung…')
    try {
      const next = await api.guestList('site-content', { admin: true }, { ...quiet, signal: ctx.signal })
      if (!ctx.alive()) return
      use(next)
      draw()
    } catch (error) {
      if (ctx.alive()) ctx.body.innerHTML = failure({ title: 'Không tải được nội dung', text: message(error) })
    }
  }

  async function publish() {
    if (publishing) return
    const problem = firstProblem(tidy(content))
    if (problem) {
      markProblem(problem, true)
      return ctx.toast('Còn ô cần sửa trước khi đăng.', { tone: 'warn' })
    }
    publishing = true
    drawState()
    await save()
    try {
      if (dirty() || conflict || !ctx.alive()) return
      server = await api.guestAction('publish-site', { version: server.version }, quiet)
      if (ctx.alive()) ctx.toast('Đã đăng lên site. Khách mở trang sẽ thấy nội dung mới.', { tone: 'ok' })
    } catch (error) {
      if (error?.status === 409) conflict = true
      else if (ctx.alive()) ctx.toast(`Chưa đăng được. ${message(error)}`, { tone: 'error' })
    } finally {
      publishing = false
      drawState()
    }
  }

  async function discard() {
    clearTimeout(saveTimer)
    const done = await ctx.confirm({
      title: 'Hủy thay đổi?', text: server.published ? 'Mọi thay đổi chưa đăng sẽ mất và trở về bản khách đang thấy.' : 'Mọi thay đổi chưa đăng sẽ mất và trở về nội dung gốc.',
      confirmLabel: 'Hủy thay đổi', cancelLabel: 'Giữ lại', danger: true,
      onConfirm: async () => {
        if (saving) await saving
        const next = await api.guestAction('save-site-draft', { version: server.version, content: null }, quiet)
        if (ctx.alive()) use(next)
      }
    })
    if (!ctx.alive()) return
    if (!done) return schedule()
    $('[data-form]').outerHTML = formHtml(content)
    drawState()
    preview()
  }

  const actions = {
    retry: load,
    reload: load,
    save: () => save(),
    publish,
    discard,
    'add-row': btn => {
      const key = btn.dataset.list
      content[key].push(BLANK[key]())
      redraw(key)
      const rows = ctx.body.querySelectorAll(`[data-rows="${key}"] ${key === 'experiences' ? 'details' : '.gsw-row'}`)
      const last = rows[rows.length - 1]
      if (key === 'experiences') last.open = true
      last.querySelector('input').focus()
      drawState()
    },
    'remove-row': btn => {
      const { list, at } = btn.dataset
      const from = content
      const [gone] = content[list].splice(Number(at), 1)
      redraw(list)
      $(`[data-rows="${list}"] [data-act="add-row"]`)?.focus({ preventScroll: true })
      changed()
      if (!same(gone, BLANK[list]())) ctx.toast('Đã xóa. Chưa đăng nên khách vẫn thấy bản cũ.', { actionLabel: 'Hoàn tác', onAction: () => {
        if (!ctx.alive() || content !== from) return
        content[list].splice(Number(at), 0, gone)
        redraw(list)
        changed()
      } })
    },
    'job-up': btn => {
      const at = Number(btn.dataset.at)
      const [job] = content.experiences.splice(at, 1)
      content.experiences.splice(at - 1, 0, job)
      for (const el of ctx.body.querySelectorAll('[data-job]')) el.open = Number(el.dataset.job) === at - 1
      redraw('experiences')
      $(`[data-job="${at - 1}"] summary`)?.focus()
      changed()
    }
  }
  const act = event => {
    const btn = event.target.closest('[data-act]')
    if (btn && !btn.disabled && !btn.closest('dialog')) void actions[btn.dataset.act]?.(btn)
  }
  ctx.head.addEventListener('click', act, { signal: ctx.signal })
  ctx.body.addEventListener('click', event => {
    act(event)
    const next = event.target.closest('[data-seg]')?.dataset.seg
    if (!next || next === device) return
    device = next
    drawPreviewHead()
    fitPreview()
    $(`[data-seg="${device}"]`)?.focus({ preventScroll: true })
  }, { signal: ctx.signal })
  ctx.body.addEventListener('submit', event => event.preventDefault(), { signal: ctx.signal })
  ctx.body.addEventListener('input', event => {
    const { name, value } = event.target
    if (!name || !event.target.closest('[data-form]')) return
    const [key, at, prop] = name.split('.')
    if (at === undefined) content[key] = value
    else if (prop === 'achievements') content[key][at][prop] = value.split('\n').slice(0, 12)
    else content[key][at][prop] = value
    changed()
  }, { signal: ctx.signal })
  ctx.body.addEventListener('focusout', event => {
    if (!event.target.name || !content) return
    const problem = firstProblem(tidy(content))
    if (problem?.[0] === event.target.name && dirty()) markProblem(problem)
  }, { signal: ctx.signal })
  ctx.body.addEventListener('change', event => {
    const id = event.target.dataset?.section
    if (!id) return
    content.sections.find(s => s.id === id).visible = event.target.checked
    event.target.closest('.gsw-section').classList.toggle('is-off', !event.target.checked)
    changed()
  }, { signal: ctx.signal })

  const reorder = (ids, id) => {
    content.sections = ids.map(x => content.sections.find(s => s.id === x))
    redraw('sections')
    $(`[data-sort-id="${id}"] [data-handle]`)?.focus({ preventScroll: true })
    changed()
  }
  bindSort(ctx.body, {
    signal: ctx.signal,
    onDrop: (_list, ids, id) => reorder(ids, id),
    onStep: (_list, id, step) => {
      const ids = content.sections.map(s => s.id)
      const next = ids.indexOf(id) + step
      if (next >= 0 && next < ids.length) reorder(moveTo(ids, id, next), id)
    },
    onPick: () => ctx.toast('Kéo để đổi thứ tự, hoặc bấm phím mũi tên lên, xuống.')
  })
  window.addEventListener('message', event => {
    if (event.origin === location.origin && event.data?.type === `${FRAME}-ready` && event.source === $('iframe')?.contentWindow && content) preview()
  }, { signal: ctx.signal })
  window.addEventListener('resize', fitPreview, { signal: ctx.signal })
  window.addEventListener('beforeunload', event => { if (content && dirty() && !conflict) event.preventDefault() }, { signal: ctx.signal })

  await load()
  return () => {
    clearTimeout(previewTimer)
    // Rời màn khi vừa gõ xong: lưu nốt bản nháp, không chờ.
    if (content && dirty()) void save({ last: true })
    clearTimeout(saveTimer)
  }
}
