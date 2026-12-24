import { api } from '../api.js'
import { state } from '../state.js'
import { getStudentTheme } from '../theme.js'
import { escapeHtml } from '../utils/download-helper.js'
import { renderMascot } from '../components/mascot.js'
import { renderMochiPublicTopbar, bindMochiPublicTopbar } from '../components/mochi-public-topbar.js'
import { currentContent, loadSiteContent, zaloLink } from '../data/site-content.js'
import { bindLearning } from './guest-learning.js'
import { practiceHash } from '../utils/guest-learning.js'

const pages = {
  'guest-library': ['documents', 'Tài liệu học tập', 'Chọn lớp, tìm bài và tải PDF miễn phí.'],
  'guest-exams': ['exams', 'Phòng thi', 'Chọn đề phù hợp và luyện tập theo nhịp của bạn.'],
  'guest-results': ['results', 'Kết quả thi', 'Xem lại điểm số và từng lần làm bài của bạn.']
}
const kinds = { THEORY: 'Lý thuyết', EXERCISE: 'Bài tập', REVIEW: 'Đề ôn tập' }
const esc = value => escapeHtml(String(value ?? ''))
const icon = name => `<i class="fa-solid fa-${name}" aria-hidden="true"></i>`
// Mục API hoặc nút chọn: kì thi riêng dùng tên của nó, lớp dùng môn và khối.
const label = item => esc(item.track?.name || item.name || `${item.subject} ${item.grade}`)
const number = value => Number(value).toLocaleString('vi-VN', { maximumFractionDigits: 2 })
const loading = `<div class="gp-panel" role="status"><span class="gp-sr">Đang tải…</span>
  ${'<div class="gp-skeleton" aria-hidden="true"><i></i><div><i></i><i></i></div></div>'.repeat(4)}</div>`
const reset = '<button type="button" data-reset>Xóa bộ lọc</button>'
const select = (key, title, options, active) => `
  <select data-filter="${key}" aria-label="${title}">${options.map(([value, text]) =>
    `<option value="${esc(value)}" ${String(value) === String(active) ? 'selected' : ''}>${esc(text)}</option>`
  ).join('')}</select>`

function savedGrade() {
  try { return localStorage.getItem('guest-grade') === '11' ? 11 : 12 } catch { return 12 }
}

export function renderGuestPortalView() {
  const route = window.location.hash.slice(1).split('?')[0] || 'guest-library'
  const [resource, title, subtitle] = pages[route]
  const restricted = resource === 'results' && state.user?.isGuest !== true
  return `<div class="m-roadmap gp-portal" data-resource="${resource}" data-roadmap-theme="${getStudentTheme()}">
    ${renderMochiPublicTopbar({ active: route })}
    <main class="gp-main">
      <section class="gp-hero">
        <div class="gp-intro"><h1>${title}</h1><p>${subtitle}</p>
          <div class="gp-grade" role="radiogroup" aria-label="Lớp của tôi">
            ${[11, 12].map(n => `<label><input type="radio" name="gp-grade" data-filter="grade" value="${n}" ${n === savedGrade() ? 'checked' : ''}><span>Lớp ${n}</span></label>`).join('')}
          </div>
        </div>
        <div class="gp-art" aria-hidden="true">${renderMascot({ size: 132, mood: 'cheer' })}</div>
        ${restricted ? '' : '<div data-learning class="gp-learning"></div>'}
      </section>
      ${restricted ? '<p class="gp-panel gp-empty">Cần tài khoản khách để xem kết quả. <a href="#login?guest=1">Đăng nhập</a></p>' : `
        <div data-subjects></div>
        <div data-tools class="gp-tools"></div>
        <div data-list tabindex="-1" aria-live="polite">${loading}</div>`}
      <dialog class="gp-dialog" aria-labelledby="gp-dialog-title"></dialog>
      <dialog class="gp-study" aria-labelledby="gp-study-title"></dialog>
    </main>
  </div>`
}

// Chỉ hiện kì thi, phần thi đã có nội dung công khai ở trang đang xem.
const countKey = resource => resource === 'documents' ? 'documents' : 'exams'
const withContent = (rows, resource) => (rows || []).filter(row => row.counts?.[countKey(resource)] > 0)
const trackIcon = code => ({ HSA: 'graduation-cap', TSA: 'brain', BCA: 'shield-halved' })[code] || 'award'

const subjectIcon = c => c.subject === 'Hóa' ? 'flask' : 'square-root-variable'

function filters(resource, classes, params, member, tracks) {
  const { classId, chapterId, lessonId, kind, sort, q, status, scoreBand } = params
  const grade = params.grade || savedGrade()
  const library = resource === 'documents'
  const activeTrack = tracks.find(t => t.id === classId)
  const chapters = (activeTrack || classes.find(c => c.id === classId))?.chapters || []
  const tab = (id, text, symbol) => `<button type="button" data-class="${esc(id)}" aria-pressed="${!activeTrack && id === classId}">${library ? icon(symbol) : ''}${text}</button>`
  const tabs = tab('', 'Tất cả môn', 'table-cells-large') + classes.filter(c => c.grade === grade)
    .map(c => tab(c.id, label(c), subjectIcon(c))).join('')
  const trackTabs = withContent(tracks, resource).map(t => `<button type="button" data-track="${esc(t.code)}" aria-pressed="${t === activeTrack}">
    ${library ? icon(trackIcon(t.code)) : ''}${label(t)}</button>`).join('')
  const section = (id, text) => `<button type="button" data-branch="${esc(id)}" aria-pressed="${id === chapterId}">${text}</button>`
  const branches = activeTrack ? `<div class="gp-tabs" role="group" aria-label="Phần thi ${label(activeTrack)}">${section('', 'Tất cả phần thi')}${
    withContent(chapters, resource).map(ch => section(ch.id, esc(ch.name))).join('')}</div>` : ''
  const subjects = `<div class="gp-tabs" role="group" aria-label="Môn học và kì thi">${tabs}${trackTabs}</div>${branches}`
  const topics = chapters.map((c, i) => [c.id, library ? `${i + 1}. ${c.name}` : c.name])
  const lessons = chapters.find(c => c.id === chapterId)?.lessons || []
  const places = resource === 'results' ? '' : (topics.length && !activeTrack ? select('chapterId', 'Chương', [['', 'Tất cả chương'], ...topics], chapterId) : '')
    + (lessons.length > (activeTrack ? 1 : 0) ? select('lessonId', activeTrack ? 'Chủ đề' : 'Bài học', [['', activeTrack ? 'Tất cả chủ đề' : 'Tất cả bài'], ...lessons.map((l, i) => [l.id, library && !activeTrack ? `Bài ${i + 1}. ${l.name}` : l.name])], lessonId) : '')
  const tools = `<label class="gp-search">${icon('magnifying-glass')}
    <input type="search" aria-label="Tìm kiếm" maxlength="150" value="${esc(q)}" placeholder="${library ? 'Tìm tài liệu theo tên, chương hoặc bài…' : 'Tìm đề thi…'}"></label>${places}
    ${library ? select('kind', 'Loại tài liệu', [['', 'Tất cả loại'], ...Object.entries(kinds)], kind)
      + select('sort', 'Sắp xếp', [['new', 'Mới nhất'], ['popular', 'Tải nhiều']], sort) : ''}
    ${resource === 'exams' && member ? select('status', 'Trạng thái', [['', 'Mọi trạng thái'], ['done', 'Đã thi'], ['todo', 'Chưa thi']], status) : ''}
    ${resource === 'results' ? select('scoreBand', 'Mức điểm', [['', 'Mọi mức điểm'], ['high', 'Từ 8 điểm'], ['mid', '5 đến dưới 8 điểm'], ['low', 'Dưới 5 điểm']], scoreBand) : ''}`
  return { subjects, tools }
}

function pager({ items, total, page, limit }) {
  const last = Math.ceil(total / limit)
  const start = (page - 1) * limit
  const numbers = [...new Set([1, page - 1, page, page + 1, last])].filter(n => n > 0 && n <= last)
  const go = (n, text, title) => `<button type="button" data-page="${n}" aria-label="${title}" ${n === page ? 'aria-current="page"' : ''}>${text}</button>`
  return `<nav class="gp-between gp-pager" aria-label="Phân trang"><small>${start + 1}–${start + items.length} / ${number(total)}</small>
    <div>${select('limit', 'Số mục mỗi trang', [5, 10, 20].map(n => [n, `${n} / trang`]), limit)}
      ${page > 1 ? go(page - 1, icon('arrow-left'), 'Trang trước') : ''}
      ${last > 1 ? numbers.map((n, i) => (i && n - numbers[i - 1] > 1 ? '…' : '') + go(n, n, `Trang ${n}`)).join('') : ''}
      ${page < last ? go(page + 1, icon('arrow-right'), 'Trang sau') : ''}
    </div></nav>`
}

function related(item, target, places) {
  const track = item.track && places.find(p => p.id === item.classId)
  if (item.track && !withContent(track?.chapters, target === 'exams' ? 'exams' : 'documents').some(ch => ch.id === item.chapterId)) return ''
  const query = new URLSearchParams({ ...(item.grade && { grade:item.grade }),classId:item.classId,chapterId:item.chapterId })
  if (item.lessonId) query.set('lessonId',item.lessonId)
  return `<a class="gp-link" href="#guest-${target}?${esc(query.toString())}">${target === 'exams' ? 'Luyện theo bài' : 'Tài liệu liên quan'} ${icon('arrow-right')}</a>`
}

function documents(data, classes, params) {
  const current = classes.find(c => c.id === params.classId)
  const chapter = current?.chapters.find(c => c.id === params.chapterId)
  const lesson = chapter?.lessons.find(l => l.id === params.lessonId)
  const heading = esc(lesson?.name || chapter?.name) || (current ? label(current) : 'Tất cả môn')
  return `<div class="gp-between gp-title"><h2>${heading} <span class="gp-tag">${number(data.total)}</span></h2>
    <small>${icon('download')} Không cần đăng nhập</small></div>
    <div class="gp-panel">${data.items.map(d => {
      const ch = classes.find(c => c.id === d.classId)?.chapters.find(c => c.id === d.chapterId)
      const topic = ch?.lessons.find(l => l.id === d.lessonId)
      const size = d.sizeBytes >= 1048576 ? `${number(d.sizeBytes / 1048576)} MB` : `${number(Math.ceil(d.sizeBytes / 1024))} KB`
      return `<article class="gp-doc" data-kind="${esc(d.kind)}">
        <span class="gp-paper" aria-hidden="true">${icon({ THEORY: 'book', EXERCISE: 'pen-ruler', REVIEW: 'file-circle-check' }[d.kind] || 'file-pdf')}</span>
        <div class="gp-doc-body"><h3>${esc(d.title)}</h3><p>${[label(d), esc(ch?.name), esc(topic?.name)].filter(Boolean).join(' · ')}</p>
          <div class="gp-meta"><span class="gp-tag gp-kind">${esc(kinds[d.kind])}</span>
            <span>PDF · ${size} · <span data-count>${number(d.downloads)} lượt tải</span></span>${related(d, 'exams', classes)}</div>
        </div>
        <button class="gp-icon gp-fav" type="button" data-favorite="${esc(d.id)}" aria-pressed="false" aria-label="Yêu thích" title="Yêu thích">${icon('heart')}</button>
        <div class="gp-doc-actions">
          <button class="gp-icon" type="button" data-share="${esc(d.id)}" aria-label="Chia sẻ tài liệu" title="Chia sẻ và QR">${icon('share-nodes')}</button>
          <button type="button" data-download="${esc(d.id)}">${icon('download')} Tải PDF</button>
          <button class="gp-primary" type="button" data-read="${esc(d.id)}">${icon('book-open')} Xem bài tập</button>
        </div>
        <span role="status"></span>
      </article>`
    }).join('')}</div>`
}

function exams(items, member, places) {
  return `<div class="gp-cards">${items.map(x => {
    const done = member && x.attempts > 0
    const free = x.allowGuestPractice
    const status = done ? `<span class="gp-tag gp-ok">Đã thi${x.bestScore == null ? '' : ` · ${number(x.bestScore)} điểm`}</span>`
      : member ? '<span class="gp-tag">Chưa thi</span>'
        : free ? '<span class="gp-tag gp-ok">Luyện không cần tài khoản</span>'
          : `<span class="gp-tag gp-quiet">${icon('lock')} Cần tài khoản</span>`
    return `<article class="gp-panel gp-exam">
      <div class="gp-between"><span class="gp-tag gp-subject" data-subject="${esc(x.subject)}">${label(x)}</span>${status}</div>
      <h2>${esc(x.title)}</h2>
      <div class="gp-meta"><span>${icon('file-lines')} ${esc(x.questionCount)} câu</span><span>${icon('clock')} ${esc(x.durationMinutes)} phút</span></div>
      <div class="gp-exam-go">
        ${free ? `<a class="gp-primary" data-practice="${esc(x.id)}" href="${esc(practiceHash({ homeworkId: x.id }))}">${icon('pen')} Luyện miễn phí</a>` : ''}
        <button type="button" class="${free ? 'gp-outline' : 'gp-primary'}" data-exam="${esc(x.id)}">${done ? 'Thi lại' : 'Vào thi'} ${icon('arrow-right')}</button>
      </div>
      <div class="gp-exam-foot">${related(x, 'library', places)}<button class="gp-icon" type="button" data-share="${esc(x.id)}" aria-label="Chia sẻ đề" title="Chia sẻ và QR">${icon('share-nodes')}</button></div>
    </article>`
  }).join('')}</div>`
}

// Cùng mốc với bộ lọc "Mức điểm", quy về thang 10.
function scoreBandOf({ score, maxScore }) {
  if (score == null || !(maxScore > 0)) return 'none'
  const value = 10 * score / maxScore
  return value >= 8 ? 'high' : value >= 5 ? 'mid' : 'low'
}

function results({ items, total }) {
  // API chỉ trả điểm của trang đang xem. Quy đổi về thang 10 để so sánh.
  const scores = items.filter(x => x.score != null && x.maxScore > 0).map(x => 10 * x.score / x.maxScore)
  const scope = items.length < total ? ' · trang này' : ''
  const stats = [
    ['Lượt thi', number(total)],
    [`Điểm trung bình${scope}`, scores.length ? number(scores.reduce((a, b) => a + b, 0) / scores.length) : '—'],
    [`Điểm cao nhất${scope}`, scores.length ? number(Math.max(...scores)) : '—']
  ]
  return `<div class="gp-cards gp-stats">${stats.map(([name, value]) => `<div class="gp-panel"><small>${name}</small><strong>${value}</strong></div>`).join('')}</div>
    <div class="gp-panel">${items.map(x => `<article class="gp-file">
      <span class="gp-score" data-band="${scoreBandOf(x)}">${x.score == null ? 'Chờ chấm' : `<b>${number(x.score)}</b><small>/${number(x.maxScore)}</small>`}</span>
      <div><h3>${esc(x.title)}</h3><p>${label(x)} · ${new Date(x.submittedAt).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })}
        ${x.correctCount == null ? '' : ` · ${esc(x.correctCount)} đúng`}${x.wrongCount == null ? '' : ` · ${esc(x.wrongCount)} sai`}</p></div>
      <a class="gp-outline" href="#assignment-review?submissionId=${encodeURIComponent(x.submissionId)}">Xem chi tiết ${icon('chevron-right')}</a>
    </article>`).join('')}</div>`
}

function examDialog(dialog, item, member) {
  const id = encodeURIComponent(item.id)
  dialog.innerHTML = `<form method="dialog"><button aria-label="Đóng">${icon('xmark')}</button></form>
    <h2 id="gp-dialog-title">${member ? 'Xác nhận vào thi' : 'Bạn cần tài khoản để thi'}</h2>
    <h3>${esc(item.title)}</h3>
    ${member ? `<p>${label(item)} · ${esc(item.questionCount)} câu · ${esc(item.durationMinutes)} phút</p>
      <a class="gp-primary" href="#exam-room?homeworkId=${id}">Bắt đầu thi ${icon('arrow-right')}</a>` : `
      <p>Liên hệ admin qua Zalo để nhận tài khoản khách. Bạn vẫn có thể tải tài liệu miễn phí.</p>
      <div class="gp-between"><b>Zalo · ${esc(currentContent().phone)}</b><button type="button" data-copy>${icon('copy')} Sao chép</button></div>
      <a class="gp-primary" href="${esc(zaloLink(currentContent().phone))}" target="_blank" rel="noopener noreferrer">Liên hệ admin qua Zalo ${icon('arrow-right')}</a>
      <a class="gp-outline" href="#login?guestExamId=${id}">Đã có tài khoản? Đăng nhập</a>`}`
  dialog.showModal()
}

async function download(button, item) {
  if (button.disabled) return
  button.disabled = true
  const row = button.closest('article')
  const message = row.querySelector('[role=status]')
  message.textContent = 'Đang tải PDF…'
  try {
    const { url } = await api.guestAction('download', { id: item.id })
    const file = new URL(url)
    if (file.protocol !== 'https:' || !row.isConnected) throw new Error()
    row.querySelector('[data-count]').textContent = `${number(++item.downloads)} lượt tải`
    const link = document.createElement('a')
    link.textContent = 'Mở PDF'
    link.href = file.href
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    try {
      const response = await fetch(file.href, { credentials: 'omit' })
      if (!response.ok) throw new Error()
      const blob = await response.blob()
      if (!row.isConnected) return
      const url = URL.createObjectURL(blob)
      link.href = url
      link.download = item.title.replace(/\.pdf$/i, '') + '.pdf'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
      message.textContent = ''
    } catch {
      // R2 có thể cho phép mở trực tiếp nhưng chặn fetch khác origin.
      message.textContent = 'Không thể tải tự động. '
      message.append(link)
    }
  } catch {
    message.textContent = 'Không thể tải tài liệu. Vui lòng thử lại.'
  } finally {
    button.disabled = false
  }
}

export function bindGuestPortalEvents() {
  const root = document.querySelector('.gp-portal')
  if (!root) return
  bindMochiPublicTopbar(root)
  const list = root.querySelector('[data-list]')
  if (!list) return
  const resource = root.dataset.resource
  const member = state.user?.isGuest === true
  const session = state.sessionVersion
  const active = () => root.isConnected && session === state.sessionVersion
  const defaults = { id:'', classId: '', chapterId: '', lessonId: '', q: '', page: 1 }
  if (resource === 'documents') Object.assign(defaults, { kind: '', sort: 'new' })
  const params = { ...defaults, grade: savedGrade(), limit: 5 }
  const url = new URLSearchParams(window.location.hash.split('?')[1])
  const filterKey = `guest-selection:${member ? state.user.id : 'public'}:${resource}`
  let selection = url
  if (!url.size) {
    try { selection = new URLSearchParams(localStorage.getItem(filterKey) || '') } catch {}
  }
  for (const key of ['id','classId','chapterId','lessonId']) params[key] = selection.get(key) || ''
  if (params.id) params.grade = ''
  else if (['11','12'].includes(url.get('grade'))) params.grade = Number(url.get('grade'))
  let classes, request, timer, items = [], tracks = []
  if (resource === 'exams' && !member) void loadSiteContent()
  const learning = bindLearning(root, member, active, params, () => items)
  function leaveSharedLink() {
    if (params.id && !params.grade) params.grade = savedGrade()
    params.id = ''
    if (url.size) history.replaceState(null,'',window.location.hash.split('?')[0])
  }

  function controls() {
    const current = classes.find(c => c.id === params.classId && c.grade === params.grade) || tracks.find(t => t.id === params.classId)
    if (!current) params.classId = ''
    const chapter = current?.chapters.find(ch=>ch.id===params.chapterId)
    if (!chapter) params.chapterId = ''
    if (!chapter?.lessons.some(l=>l.id===params.lessonId)) params.lessonId = ''
    if (!params.id) {
      try { localStorage.setItem(filterKey,new URLSearchParams({classId:params.classId,chapterId:params.chapterId,lessonId:params.lessonId}).toString()) } catch {}
    }
    root.querySelectorAll('[data-filter=grade]').forEach(radio => { radio.checked = Number(radio.value) === (params.grade || savedGrade()) })
    const focused = document.activeElement
    const { subjects, tools } = filters(resource, classes, params, member, tracks)
    const side = root.querySelector('[data-subjects]')
    const scrolled = side.querySelector?.('.gp-tabs')?.scrollLeft || 0
    side.innerHTML = subjects
    const tabRow = side.querySelector?.('.gp-tabs')
    if (tabRow) {
      tabRow.scrollLeft = scrolled
      // Điện thoại: hàng môn cuộn ngang, luôn để lộ mục đang chọn.
      const row = tabRow.getBoundingClientRect()
      const chosen = tabRow.querySelector('[aria-pressed=true]')?.getBoundingClientRect()
      if (chosen?.right > row.right) tabRow.scrollLeft += chosen.right - row.right
      else if (chosen?.left < row.left) tabRow.scrollLeft += chosen.left - row.left
    }
    root.querySelector('[data-tools]').innerHTML = tools
    // Giữ vị trí bàn phím khi vẽ lại bộ lọc.
    for (const attr of ['data-class', 'data-track', 'data-branch']) {
      if (focused?.hasAttribute(attr)) root.querySelector(`[${attr}="${CSS.escape(focused.getAttribute(attr))}"]`)?.focus({ preventScroll: true })
    }
    if (focused?.matches?.('select[data-filter]')) root.querySelector(`[data-tools] [data-filter="${focused.dataset.filter}"]`)?.focus({ preventScroll: true })
  }

  async function load(scroll = false) {
    clearTimeout(timer)
    request?.abort()
    request = new AbortController()
    const options = { signal: request.signal, silent: true }
    const stale = () => !active() || options.signal.aborted
    list.innerHTML = loading
    try {
      if (!classes) {
        const catalog = await api.guestList('catalog', {}, options)
        if (stale()) return
        classes = catalog.classes
        tracks = catalog.tracks || []
        controls()
      }
      const query = Object.fromEntries(Object.entries({ ...params, q: params.q.trim() }).filter(([, value]) => value !== ''))
      // Kì thi riêng không thuộc lớp 11 hay 12.
      if (tracks.some(t => t.id === params.classId)) delete query.grade
      const data = await api.guestList(resource, query, options)
      if (stale()) return
      const last = Math.max(1, Math.ceil(data.total / params.limit))
      if (params.page > last) {
        params.page = last
        return load(scroll)
      }
      items = data.items
      if (params.id && items[0]?.grade) {
        params.grade = items[0].grade
        controls()
      }
      if (!items.length) {
        const text = { documents: 'Chưa có tài liệu phù hợp', exams: 'Chưa có đề đang mở', results: 'Chưa có kết quả thi' }
        list.innerHTML = `<div class="gp-panel gp-empty">${renderMascot({ size: 84 })}<h3>${text[resource]}</h3><p>Thử chọn lớp hoặc môn học khác.</p>${reset}</div>`
      } else {
        const rows = resource === 'documents' ? documents(data, [...classes, ...tracks], params)
          : resource === 'exams' ? exams(items, member, tracks) : results(data)
        list.innerHTML = (params.id ? reset : '') + rows + pager(data)
        learning?.refresh()
      }
      if (scroll) {
        list.focus({ preventScroll: true })
        list.scrollIntoView({ block: 'start' })
      }
    } catch {
      if (!stale()) list.innerHTML = '<div class="gp-panel gp-empty" role="alert">Không thể tải dữ liệu. <button type="button" data-retry>Thử lại</button></div>'
    }
  }

  root.addEventListener('input', e => {
    if (!e.target.matches('input[type=search]')) return
    leaveSharedLink()
    params.q = e.target.value
    params.page = 1
    request?.abort()
    clearTimeout(timer)
    list.innerHTML = loading
    timer = setTimeout(() => { if (active()) load() }, 300)
  })
  root.addEventListener('change', e => {
    const key = e.target.dataset.filter
    if (!key) return
    leaveSharedLink()
    params[key] = ['grade', 'limit'].includes(key) ? Number(e.target.value) : e.target.value
    params.page = 1
    if (key === 'grade') {
      try { localStorage.setItem('guest-grade', String(params.grade)) } catch {}
      Object.assign(params, { classId: '', chapterId: '', lessonId: '' })
      if (classes) controls()
    } else if (key === 'chapterId') {
      params.lessonId = ''
      controls()
    } else if (key === 'lessonId') controls()
    load(key === 'limit')
  })
  root.addEventListener('click', async e => {
    const button = e.target.closest('button')
    if (!button || !active()) return
    const d = button.dataset
    if ('retry' in d) return load()
    if ('copy' in d) {
      try {
        await navigator.clipboard.writeText(currentContent().phone)
        button.textContent = 'Đã sao chép'
      } catch { button.textContent = 'Hãy sao chép thủ công' }
      return
    }
    if ('download' in d) return download(button, items.find(x => x.id === d.download))
    if ('exam' in d) return examDialog(root.querySelector('dialog'), items.find(x => x.id === d.exam), member)
    if ('page' in d) {
      params.page = Number(d.page)
      return load(true)
    }
    if ('track' in d) {
      const track = tracks.find(t => t.code === d.track)
      if (!track) return
      Object.assign(params, { classId: track.id, chapterId: '', lessonId: '' })
    } else if ('branch' in d) Object.assign(params, { chapterId: d.branch, lessonId: '' })
    else if ('class' in d) Object.assign(params, { classId: d.class, chapterId: '', lessonId: '' })
    else if ('reset' in d) Object.assign(params, defaults, { scoreBand: '', status: '' })
    else return
    leaveSharedLink()
    if (!params.grade) params.grade = savedGrade()
    params.page = 1
    controls()
    load()
  })
  return load()
}
