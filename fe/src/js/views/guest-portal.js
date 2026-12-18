import { api } from '../api.js'
import { state } from '../state.js'
import { getStudentTheme } from '../theme.js'
import { isMochiUI } from '../ui-flag.js'
import { escapeHtml } from '../utils/download-helper.js'
import { renderMascot } from '../components/mascot.js'
import { renderMochiPublicTopbar, bindMochiPublicTopbar } from '../components/mochi-public-topbar.js'
import { TUTOR_PROFILE } from '../data/tutor-profile.js'
import { bindLearning } from './guest-learning.js'

const pages = {
  'guest-library': ['documents', 'Tài liệu học tập', 'Chọn lớp, tìm bài và tải PDF miễn phí.'],
  'guest-exams': ['exams', 'Phòng thi', 'Chọn đề phù hợp và luyện tập theo nhịp của bạn.'],
  'guest-results': ['results', 'Kết quả thi', 'Xem lại điểm số và từng lần làm bài của bạn.']
}
const kinds = { THEORY: 'Lý thuyết', EXERCISE: 'Bài tập', REVIEW: 'Đề ôn tập' }
const esc = value => escapeHtml(String(value ?? ''))
const icon = name => `<i class="fa-solid fa-${name}" aria-hidden="true"></i>`
const label = item => `${esc(item.subject)} ${esc(item.grade)}`
const number = value => Number(value).toLocaleString('vi-VN', { maximumFractionDigits: 2 })
const loading = '<div class="gp-panel gp-empty" role="status">Đang tải…</div>'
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
        <div><h1>${title}</h1><p>${subtitle}</p>
          <div class="gp-grade">${icon('graduation-cap')}<span>Lớp của tôi</span>
            ${select('grade', 'Lớp của tôi', [[11, 'Lớp 11'], [12, 'Lớp 12']], savedGrade())}
          </div>
        </div>
        <div class="gp-art" aria-hidden="true">${icon('flask')}${renderMascot({ size: 178, mood: 'cheer' })}${icon('square-root-variable')}</div>
      </section>
      ${restricted ? '<p class="gp-panel gp-empty">Cần tài khoản khách để xem kết quả. <a href="#login?guest=1">Đăng nhập</a></p>' : `
        <div data-learning class="gp-learning"></div>
        <div class="${resource === 'documents' ? 'gp-library' : ''}">
          <div data-subjects></div>
          <section>
            <div data-tools class="gp-tools"></div>
            <div data-list tabindex="-1" aria-live="polite">${loading}</div>
          </section>
        </div>`}
      <dialog class="gp-dialog" aria-labelledby="gp-dialog-title"></dialog>
      <dialog class="gp-study" aria-labelledby="gp-study-title"></dialog>
    </main>
  </div>`
}

// HSA/TSA vẫn dùng chương của từng môn để giữ nguyên liên kết và bộ lọc API.
function libraryTracks(classes, grade) {
  const tracks = [{ code: 'HSA', icon: 'graduation-cap' }, { code: 'TSA', icon: 'brain' }]
  return tracks.map(track => {
    const branches = []
    for (const subject of classes) {
      if (subject.grade !== grade) continue
      const chapter = subject.chapters.find(ch => ch.name.trim().split(/[\s(]/, 1)[0].toUpperCase() === track.code)
      if (chapter) branches.push({ subject, chapter })
    }
    return { ...track, branches }
  }).filter(track => track.branches.length)
}

const subjectIcon = c => c.subject === 'Hóa' ? 'flask' : 'square-root-variable'
const selectedTrack = (tracks, chapterId) => tracks.find(t => t.branches.some(b => b.chapter.id === chapterId))

function libraryMenu(chapters, tracks, activeTrack, { classId, chapterId, lessonId }) {
  const lessonList = chapter => `<div class="gp-lessons"><button type="button" data-lesson="" aria-pressed="${!lessonId}">Cả chương</button>
    ${chapter.lessons.map((l, j) => `<button type="button" data-lesson="${esc(l.id)}" aria-pressed="${l.id === lessonId}">Bài ${j + 1}. ${esc(l.name)}</button>`).join('')}</div>`
  if (activeTrack) {
    const chapter = chapters.find(ch => ch.id === chapterId)
    return `<h4>${esc(chapter.name)}</h4>
      ${activeTrack.branches.map(({ subject }) => `<button type="button" data-branch="${esc(subject.id)}" aria-pressed="${subject.id === classId}">
        ${icon(subjectIcon(subject))}${label(subject)}</button>`).join('')}
      ${chapter.lessons.length ? lessonList(chapter) : ''}`
  }
  const regular = chapters.filter(ch => !selectedTrack(tracks, ch.id))
  if (!regular.length) return ''
  return `<h4>Chương &amp; bài học</h4>
    ${regular.map((c, i) => {
      const open = chapterId === c.id
      return `<button type="button" data-chapter="${esc(c.id)}" aria-expanded="${open}">
        ${icon(open ? 'chevron-down' : 'chevron-right')}<span>${i + 1}. ${esc(c.name)}</span></button>
        ${open ? lessonList(c) : ''}`
    }).join('')}`
}

function filters(resource, classes, params, member, tracks) {
  const { grade, classId, chapterId, lessonId, kind, sort, q, status, scoreBand } = params
  const library = resource === 'documents'
  const current = classes.find(c => c.id === classId)
  const chapters = current?.chapters || []
  const activeTrack = selectedTrack(tracks, chapterId)
  const tab = (id, text, symbol) => `<button type="button" data-class="${esc(id)}" aria-pressed="${!activeTrack && id === classId}">${library ? icon(symbol) : ''}${text}</button>`
  const tabs = tab('', 'Tất cả môn', 'table-cells-large') + classes.filter(c => c.grade === grade)
    .map(c => tab(c.id, label(c), subjectIcon(c))).join('')
  const trackTabs = tracks.map(t => `<button type="button" data-track="${t.code}" aria-pressed="${t === activeTrack}">
    ${icon(t.icon)}${t.code}</button>`).join('')
  const subjects = library ? `<aside class="gp-panel gp-side"><h3>Môn học</h3>${tabs}${trackTabs}
    ${libraryMenu(chapters, tracks, activeTrack, params)}</aside>` : `<div class="gp-tabs">${tabs}</div>`
  const tools = `<label class="gp-search">${icon('magnifying-glass')}
    <input type="search" aria-label="Tìm kiếm" maxlength="150" value="${esc(q)}" placeholder="${library ? 'Tìm tài liệu theo tên, chương hoặc bài…' : 'Tìm đề thi…'}"></label>
    ${library ? select('kind', 'Loại tài liệu', [['', 'Tất cả loại'], ...Object.entries(kinds)], kind)
      + select('sort', 'Sắp xếp', [['new', 'Mới nhất'], ['popular', 'Tải nhiều']], sort) : ''}
    ${resource === 'exams' && current ? select('chapterId', 'Chương', [['', 'Tất cả chương'], ...chapters.map(c => [c.id, c.name])], chapterId) : ''}
    ${resource === 'exams' && chapterId ? select('lessonId', 'Bài học', [['', 'Tất cả bài'], ...(chapters.find(c=>c.id===chapterId)?.lessons || []).map(l=>[l.id,l.name])],lessonId) : ''}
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

function related(item, target) {
  const query = new URLSearchParams({ grade:item.grade,classId:item.classId,chapterId:item.chapterId })
  if (item.lessonId) query.set('lessonId',item.lessonId)
  return `<a class="gp-outline" href="#guest-${target}?${esc(query.toString())}">${target === 'exams' ? 'Luyện theo bài' : 'Tài liệu liên quan'}</a>`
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
      return `<article class="gp-file">
        <span class="gp-paper">${icon('file-pdf')}</span>
        <div><h3>${esc(d.title)}</h3><p>${[label(d), esc(ch?.name), esc(topic?.name)].filter(Boolean).join(' · ')}</p>
          <div class="gp-meta"><span class="gp-tag ${d.kind === 'REVIEW' ? 'gp-ok' : d.kind === 'EXERCISE' ? 'gp-blue' : ''}">${esc(kinds[d.kind])}</span>
            PDF · ${size} · <span data-count>${number(d.downloads)} lượt tải</span></div>
          <div class="gp-actions">
            <button class="gp-primary" data-read="${esc(d.id)}">${icon('book-open')} Xem bài tập</button>
            ${related(d,'exams')}
            <button data-favorite="${esc(d.id)}" aria-pressed="false" aria-label="Yêu thích" title="Yêu thích">${icon('heart')}</button>
            <button data-share="${esc(d.id)}" aria-label="Chia sẻ tài liệu" title="Chia sẻ và QR">${icon('share-nodes')}</button>
          </div><span role="status"></span>
        </div>
        <button type="button" data-download="${esc(d.id)}">${icon('download')} Tải PDF</button>
      </article>`
    }).join('')}</div>`
}

function exams(items, member) {
  return `<div class="gp-cards">${items.map(x => {
    const done = member && x.attempts > 0
    const status = done ? `Đã thi${x.bestScore == null ? '' : ` · ${number(x.bestScore)} điểm`}` : 'Đang mở'
    return `<article class="gp-panel gp-exam">
      <div class="gp-between"><span class="gp-tag ${x.subject === 'Toán' ? 'gp-blue' : ''}">${label(x)}</span><span class="gp-tag gp-ok">${status}</span></div>
      <h2>${esc(x.title)}</h2>
      <div class="gp-meta">${icon('file-lines')} ${esc(x.questionCount)} câu ${icon('clock')} ${esc(x.durationMinutes)} phút</div>
      ${x.allowGuestPractice ? `<button class="gp-primary" data-practice="${esc(x.id)}">${icon('pen')} Luyện miễn phí</button>` : ''}
      <button type="button" class="${x.allowGuestPractice ? 'gp-outline' : 'gp-primary'}" data-exam="${esc(x.id)}">${member ? '' : icon('lock')}${done ? 'Thi lại' : 'Vào thi'} ${icon('arrow-right')}</button>
      <div class="gp-actions">${related(x,'library')}<button data-share="${esc(x.id)}" aria-label="Chia sẻ đề" title="Chia sẻ và QR">${icon('share-nodes')}</button></div>
    </article>`
  }).join('')}</div>`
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
      <span class="gp-score">${x.score == null ? 'Chờ chấm' : `${number(x.score)}/${number(x.maxScore)}`}</span>
      <div><h3>${esc(x.title)}</h3><p>${label(x)} · ${new Date(x.submittedAt).toLocaleString('vi-VN')}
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
      <div class="gp-between"><b>Zalo · ${esc(TUTOR_PROFILE.phone)}</b><button type="button" data-copy>${icon('copy')} Sao chép</button></div>
      <a class="gp-primary" href="${esc(TUTOR_PROFILE.zalo)}" target="_blank" rel="noopener noreferrer">Liên hệ admin qua Zalo ${icon('arrow-right')}</a>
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
  const learning = bindLearning(root, member, active, params, () => items)
  function leaveSharedLink() {
    if (params.id && !params.grade) params.grade = savedGrade()
    params.id = ''
    if (url.size) history.replaceState(null,'',window.location.hash.split('?')[0])
  }

  function controls() {
    const current = classes.find(c => c.id === params.classId && c.grade === params.grade)
    if (!current) params.classId = ''
    const chapter = current?.chapters.find(ch=>ch.id===params.chapterId)
    if (!chapter) params.chapterId = ''
    if (!chapter?.lessons.some(l=>l.id===params.lessonId)) params.lessonId = ''
    if (!params.id) {
      try { localStorage.setItem(filterKey,new URLSearchParams({classId:params.classId,chapterId:params.chapterId,lessonId:params.lessonId}).toString()) } catch {}
    }
    const grade = root.querySelector('[data-filter=grade]')
    if (grade) grade.value = String(params.grade || savedGrade())
    const focused = document.activeElement
    tracks = resource === 'documents' && isMochiUI() ? libraryTracks(classes, params.grade) : []
    const { subjects, tools } = filters(resource, classes, params, member, tracks)
    root.querySelector('[data-subjects]').innerHTML = subjects
    root.querySelector('[data-tools]').innerHTML = tools
    // Giữ vị trí bàn phím khi thay nhánh chương/bài.
    for (const attr of ['data-class', 'data-track', 'data-branch', 'data-chapter', 'data-lesson']) {
      if (focused?.hasAttribute(attr)) root.querySelector(`[${attr}="${CSS.escape(focused.getAttribute(attr))}"]`)?.focus()
    }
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
        controls()
      }
      const query = Object.fromEntries(Object.entries({ ...params, q: params.q.trim() }).filter(([, value]) => value !== ''))
      const data = await api.guestList(resource, query, options)
      if (stale()) return
      const last = Math.max(1, Math.ceil(data.total / params.limit))
      if (params.page > last) {
        params.page = last
        return load(scroll)
      }
      items = data.items
      if (params.id && items.length) {
        params.grade = items[0].grade
        controls()
      }
      if (!items.length) {
        const text = { documents: 'Chưa có tài liệu phù hợp', exams: 'Chưa có đề đang mở', results: 'Chưa có kết quả thi' }
        list.innerHTML = `<div class="gp-panel gp-empty"><h3>${text[resource]}</h3><p>Thử chọn lớp hoặc môn học khác.</p>${reset}</div>`
      } else {
        const rows = resource === 'documents' ? documents(data, classes, params)
          : resource === 'exams' ? exams(items, member) : results(data)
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
    }
    load(key === 'limit')
  })
  root.addEventListener('click', async e => {
    const button = e.target.closest('button')
    if (!button || !active()) return
    const d = button.dataset
    if ('retry' in d) return load()
    if ('copy' in d) {
      try {
        await navigator.clipboard.writeText(TUTOR_PROFILE.phone)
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
    if ('track' in d || 'branch' in d) {
      const track = d.track ? tracks.find(t => t.code === d.track) : selectedTrack(tracks, params.chapterId)
      const branch = track?.branches.find(b => b.subject.id === (d.branch || params.classId)) || track?.branches[0]
      if (!branch) return
      Object.assign(params, { classId: branch.subject.id, chapterId: branch.chapter.id, lessonId: '' })
    } else if ('class' in d) Object.assign(params, { classId: d.class, chapterId: '', lessonId: '' })
    else if ('chapter' in d) Object.assign(params, { chapterId: params.chapterId === d.chapter ? '' : d.chapter, lessonId: '' })
    else if ('lesson' in d) params.lessonId = d.lesson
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
