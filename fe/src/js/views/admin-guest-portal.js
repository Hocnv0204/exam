import { renderSidebar, bindSidebarEvents } from '../components/sidebar.js'
import { renderNavbar } from '../components/navbar.js'
import { state } from '../state.js'
import { api } from '../api.js'
import { isAdminProUI } from '../ui-flag.js'
import { escapeHtml as esc, normalizeSearchText as fold } from '../utils/curriculum-search.js'
import { renderGuestSiteView, bindGuestSiteEvents } from './admin-guest/index.js'

if (typeof document !== 'undefined' && document.head) import('../../css/admin-pro/pages/guest-portal.css')

const sections = {
  documents: ['Tài liệu học tập', 'book', 'PDF công khai cho mọi người, kể cả khách chưa đăng nhập.', 'Tải nhiều PDF lên'],
  catalog: ['Chương & bài học', 'folder', 'Quản lý danh mục dùng chung cho tài liệu và phòng thi của khách.', 'Thêm chương'],
  exams: ['Phòng thi', 'file-pen', 'Đề thi riêng cho tài khoản khách, tách khỏi lớp đang dạy.', 'Tạo đề cho khách'],
  results: ['Kết quả thi', 'chart-column', 'Theo dõi lượt thi của tài khoản khách.'],
  accounts: ['Tài khoản khách', 'users', 'Tạo tài khoản để khách đăng nhập và làm bài thi.', 'Tạo tài khoản']
}
const kinds = { THEORY: 'Lý thuyết', EXERCISE: 'Bài tập', REVIEW: 'Đề ôn tập' }
const icon = name => `<i class="fa-solid fa-${name}" aria-hidden="true"></i>`
const find = (list, id) => list?.find(x => String(x.id) === String(id))
const pairs = list => (list || []).map(x => [x.id, x.name])
const message = error => error?.message || 'Không thể hoàn thành yêu cầu. Vui lòng thử lại.'
const size = bytes => bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.ceil((bytes || 0) / 1024)} KB`
const courseName = course => `${course.subject} ${course.grade}`
const button = (action, label, attrs = '') => `<button type="button" data-act="${action}" ${attrs}>${label}</button>`
const options = (entries, value) => entries.map(([id, text]) =>
  `<option value="${esc(id)}" ${String(id) === String(value) ? 'selected' : ''}>${esc(text)}</option>`).join('')
const select = (name, label, entries, value, attrs = '') =>
  `<select name="${name}" aria-label="${label}" ${attrs}>${options(entries, value)}</select>`
const field = (name, label, value = '', attrs = '') =>
  `<label>${label}<input required name="${name}" value="${esc(value)}" ${attrs}></label>`
const examLink = (classId, id) => `#create-homework?guestClassId=${encodeURIComponent(classId)}${id ? `&amp;homeworkId=${encodeURIComponent(id)}` : ''}`

export function renderClassicGuestPortalBody() {
  return `<div id="admin-guest-portal">
        <section><header></header><div class="gp-filters"></div>
          <div class="gp-notice" role="status"></div><div class="gp-list" aria-live="polite">Đang tải…</div>
        </section>
        <dialog aria-labelledby="gp-modal-title"></dialog>
      </div>`
}

export function renderAdminGuestPortalView() {
  if (isAdminProUI()) return renderGuestSiteView()
  if (state.user?.role !== 'ADMIN') return '<p>Không có quyền truy cập.</p>'
  return `<div class="app-layout ${isAdminProUI() ? 'admin-dark' : ''}" data-role="ADMIN" data-route="admin-guest-portal">
    ${renderSidebar('admin-guest-portal')}
    <div class="main-content">${renderNavbar('Quản trị / Cổng học tập cho khách')}
      <div class="content-body">${renderClassicGuestPortalBody()}</div>
    </div></div>`
}

function pager(page, limit, total) {
  const last = Math.max(1, Math.ceil(total / limit))
  const pages = [...new Set([1, page - 1, page, page + 1, last])].filter(n => n > 0 && n <= last)
  return `<footer class="gp-row">
    <small class="gp-grow">${(page - 1) * limit + 1}–${Math.min(page * limit, total)} / ${total}</small>
    ${select('limit', 'Số mục mỗi trang', [5, 10, 20].map(n => [n, `${n} / trang`]), limit)}
    ${last > 1 ? pages.map((n, i) => (n - pages[i - 1] > 1 ? '…' : '') +
      button('page', n, `data-page="${n}" aria-label="Trang ${n}" ${page === n ? 'aria-current="page"' : ''}`)).join('') : ''}
  </footer>`
}

function topicRow(chapter, index) {
  const actions = (item, type) => ['rename', 'delete'].map((act, i) =>
    button(act, icon(i ? 'trash' : 'pen'), `data-type="${type}" data-id="${esc(item.id)}" aria-label="${i ? 'Xóa' : 'Sửa tên'} ${esc(item.name)}"`)).join('')
  return `<article class="gp-panel" data-chapter="${esc(chapter.id)}">
    <div class="gp-row">${icon('folder')}<div class="gp-grow"><h3>Chương ${index + 1}. ${esc(chapter.name)}</h3>
    <small>${chapter.lessons.length} bài học</small></div>${button('lesson', '+ Thêm bài')}${actions(chapter, 'chapter')}</div>
    ${chapter.lessons.map((lesson, i) => `<div class="gp-row"><span class="gp-grow">${i + 1}. ${esc(lesson.name)}</span>
      ${actions(lesson, 'lesson')}</div>`).join('')}</article>`
}

function itemRow(tab, item, course, index) {
  if (tab === 'accounts') return `<article class="gp-row" data-index="${index}">${icon('user')}
    <div class="gp-grow"><h3>${esc(item.fullName)}</h3><small>${esc(item.username)}</small></div>
    <span class="gp-tag ${item.isLocked ? '' : 'gp-live'}">${item.isLocked ? 'Đã khóa' : 'Hoạt động'}</span>
    ${button('lock', item.isLocked ? 'Mở khóa' : 'Khóa')}</article>`
  const chapter = find(course?.chapters, item.chapterId)
  const lesson = find(chapter?.lessons, item.lessonId)
  const location = [courseName(course || item), chapter?.name, lesson?.name || (!item.lessonId && 'Cả chương')].filter(Boolean).map(esc).join(' · ')
  if (tab === 'results') return `<article class="gp-row">
    <strong class="gp-score">${esc(item.score)} / ${esc(item.maxScore)}</strong>
    <div class="gp-grow"><h3>${esc(item.title)}</h3><p>${esc(item.studentName)} · ${location}</p>
    <small>${esc(new Date(item.submittedAt).toLocaleString('vi-VN'))} · ${esc(item.correctCount)} đúng · ${esc(item.wrongCount)} sai</small></div>
    <a href="#assignment-review?submissionId=${encodeURIComponent(item.submissionId)}&amp;from=guest">Xem bài</a></article>`
  const doc = tab === 'documents'
  const live = doc ? 'Công khai' : 'Đang mở'
  const edit = `aria-label="Chỉnh sửa ${esc(item.title)}"`
  return `<article class="gp-row" data-index="${index}">
    <span class="gp-symbol">${icon(doc ? 'file-pdf' : 'file-pen')}</span>
    <div class="gp-grow"><h3>${esc(item.title)}</h3>
      <p>${location} · ${doc ? `${esc(kinds[item.kind])} · ${size(item.sizeBytes)}` : `${esc(item.questionCount)} câu · ${esc(item.durationMinutes)} phút`}</p>
      <span class="gp-tag ${item.live ? 'gp-live' : ''}">${item.live ? live : doc ? 'Đã ẩn' : 'Bản nháp'}</span>
      <small>${doc ? `${esc(item.downloads)} lượt tải` : item.allowGuestPractice ? 'Cho phép luyện miễn phí khi đề mở' : 'Chỉ tài khoản khách'}</small>
    </div>
    <div class="gp-row">${doc ? '' : button('practice', item.allowGuestPractice ? 'Tắt luyện miễn phí' : 'Bật luyện miễn phí', `aria-pressed="${!!item.allowGuestPractice}"`)}
    ${button('toggle', item.live ? 'Ẩn' : doc ? live : 'Mở thi')}
    ${doc ? button('edit', icon('pen'), edit) : `<a href="${examLink(item.classId, item.id)}" ${edit}>${icon('pen')}</a>`}</div>
  </article>`
}

export function bindClassicGuestPortalEvents({ skipSidebar = false } = {}) {
  const root = document.getElementById('admin-guest-portal')
  if (!root || state.user?.role !== 'ADMIN' || root.dataset.bound) return
  root.dataset.bound = 'true'
  if (!skipSidebar) bindSidebarEvents()
  const $ = selector => root.querySelector(selector)
  const filters = $('.gp-filters')
  const list = $('.gp-list')
  const notice = $('.gp-notice')
  const dialog = $('dialog')
  const params = new URLSearchParams(window.location.hash.split('?')[1])
  const tab = Object.hasOwn(sections, params.get('tab')) ? params.get('tab') : 'documents'
  let classes = null
  let items = []
  let page = 1
  let limit = 10
  let filter = { grade: params.get('grade') === '11' ? '11' : '12' }
  let request, timer
  const course = () => find(classes, filter.classId)
  const byGrade = () => (classes || []).filter(c => String(c.grade) === filter.grade)

  function heading() {
    const [title, , description, action] = sections[tab]
    const target = course() || byGrade()[0]
    const query = tab === 'exams' && target && esc(new URLSearchParams({
      guestClassId: target.id, grade: target.grade, chapterId: filter.chapterId || '', lessonId: filter.lessonId || ''
    }).toString())
    $('header').innerHTML = `<div class="gp-row"><div class="gp-grow"><h1>${title}</h1><p>${description}</p></div>
      ${query ? `${button('copy', `${icon('copy')} Sao chép đề học sinh`)}
        <a href="#question-bank?${query}">${icon('boxes-stacked')} Ngân hàng câu hỏi</a>
        <a class="gp-primary" href="#create-homework?${query}">${icon('plus')} ${action}</a>` :
        action && tab !== 'exams' && (tab === 'accounts' || classes?.length) ? button('add', `${icon(tab === 'documents' ? 'upload' : 'plus')} ${action}`, 'class="gp-primary"') : ''}</div>`
  }

  function renderFilters() {
    const tree = tab === 'catalog'
    const doc = tab === 'documents'
    const chapter = find(course()?.chapters, filter.chapterId)
    const search = { catalog: 'chương, bài học', accounts: 'tên, tài khoản', results: 'học sinh, đề thi', exams: 'đề thi', documents: 'tài liệu' }
    const control = (key, label, entries) => select(key, label, [['', label], ...entries], filter[key])
    filters.innerHTML = `<input type="search" name="q" aria-label="Tìm kiếm" placeholder="Tìm ${search[tab]}…" value="${esc(filter.q)}">
      ${tab === 'accounts' ? '' : `
        ${select('grade', 'Lớp', [11, 12].map(n => [n, `Lớp ${n}`]), filter.grade)}
        ${select('classId', 'Môn', [...(tree ? [] : [['', 'Tất cả môn']]), ...byGrade().map(c => [c.id, c.subject])], filter.classId)}
        ${course() ? control('chapterId', 'Tất cả chương', pairs(course().chapters)) : ''}
        ${chapter && !tree ? control('lessonId', 'Tất cả bài', pairs(chapter.lessons)) : ''}
        ${doc ? control('kind', 'Tất cả loại', Object.entries(kinds)) + select('sort', 'Sắp xếp', [['new', 'Mới nhất'], ['popular', 'Nhiều lượt tải']], filter.sort) : ''}
        ${tree ? '' : tab === 'results'
          ? control('scoreBand', 'Mọi mức điểm', [['high', 'Từ 80%'], ['mid', '50% đến dưới 80%'], ['low', 'Dưới 50%']])
          : control('status', 'Mọi trạng thái', [['live', doc ? 'Công khai' : 'Đang mở'], ['draft', doc ? 'Đã ẩn' : 'Bản nháp']])}`}
      ${button('clear', 'Xóa lọc')}`
  }

  function resetFilters() {
    filter = { grade: filter.grade }
    if (tab === 'catalog') filter.classId = byGrade()[0]?.id
    page = 1
  }

  async function load(redraw = true, delay = 0) {
    clearTimeout(timer)
    request?.abort()
    request = new AbortController()
    const { signal } = request
    const stale = () => signal.aborted || !root.isConnected
    list.innerHTML = '<p>Đang tải…</p>'
    if (delay) {
      timer = setTimeout(() => { if (!stale()) load(false) }, delay)
      return
    }
    try {
      if (redraw) {
        filters.innerHTML = ''
        heading()
        if (!classes && tab !== 'accounts') {
          const data = await api.guestList('catalog', { admin: true }, { signal, silent: true })
          if (stale()) return
          classes = data.classes
          heading()
        }
        if (tab === 'catalog' && !course()) filter.classId = byGrade()[0]?.id
        renderFilters()
      }
      let total
      if (tab === 'catalog') {
        const query = fold(filter.q)
        items = (course()?.chapters || []).filter(c =>
          (!filter.chapterId || String(c.id) === filter.chapterId) &&
          [c, ...c.lessons].some(x => fold(x.name).includes(query)))
        total = items.length
        page = Math.min(page, Math.ceil(total / limit) || 1)
        items = items.slice((page - 1) * limit, page * limit)
      } else {
        const params = tab === 'accounts' ? { q: filter.q } : filter
        const active = Object.fromEntries(Object.entries(params).filter(([, value]) => value))
        const data = await api.guestList(tab, { admin: true, ...active, page, limit }, { signal, silent: true })
        if (stale()) return
        total = Number(data.total)
        items = data.items
        if (page > 1 && page > Math.ceil(total / limit)) {
          page = Math.ceil(total / limit) || 1
          return load(false)
        }
      }
      const rows = items.map((x, i) => tab === 'catalog' ? topicRow(x, course().chapters.indexOf(x)) :
        itemRow(tab, x, find(classes, x.classId), i)).join('')
      const unit = { catalog: 'chương', documents: 'tài liệu PDF', accounts: 'tài khoản', results: 'lượt thi', exams: 'đề thi' }[tab]
      list.innerHTML = rows ? `<p><strong>${total} ${unit}</strong></p>
        <div class="${tab === 'catalog' ? 'gp-tree' : 'gp-panel'}">${rows}</div>${pager(page, limit, total)}` :
        '<p class="gp-panel">Không có nội dung phù hợp.</p>'
    } catch (error) {
      if (!stale()) list.innerHTML = `<p role="alert">${esc(message(error))} ${button('retry', 'Thử lại')}</p>`
    }
  }

  filters.oninput = ({ target }) => {
    if (target.name !== 'q') return
    filter.q = target.value.trim()
    page = 1
    load(false, 300)
  }
  root.onchange = ({ target }) => {
    if (!target.matches('select') || dialog.contains(target)) return
    const { name, value } = target
    if (name === 'limit') limit = Number(value)
    else filter[name] = value
    if (name === 'grade') delete filter.classId
    if (['grade', 'classId'].includes(name)) delete filter.chapterId
    if (['grade', 'classId', 'chapterId'].includes(name)) delete filter.lessonId
    page = 1
    load()
    filters.querySelector(`[name="${name}"]`)?.focus()
  }

  function modal(title, body, submit, save) {
    dialog.innerHTML = `<form><h2 id="gp-modal-title">${title}</h2>
      <fieldset>${body}</fieldset><p role="alert"></p>
      <div class="gp-row">${button('close', 'Hủy')}<button class="gp-primary" type="submit">${submit}</button></div></form>`
    const form = dialog.querySelector('form')
    const close = form.querySelector('[data-act="close"]')
    const primary = form.querySelector('[type="submit"]')
    const errorBox = form.querySelector('[role="alert"]')
    let busy = false
    close.onclick = () => dialog.close()
    dialog.oncancel = e => { if (busy) e.preventDefault() }
    dialog.onclose = () => { if (!dialog.open) form.remove() }
    form.onsubmit = async e => {
      e.preventDefault()
      if (busy) return
      const values = Object.fromEntries(new FormData(form))
      for (const key of Object.keys(values)) {
        if (key !== 'password') values[key] = values[key].trim()
        if (form.elements.namedItem(key)?.required && !values[key]) {
          errorBox.textContent = 'Vui lòng điền đủ thông tin.'
          return
        }
      }
      busy = close.disabled = primary.disabled = form.querySelector('fieldset').disabled = true
      errorBox.textContent = 'Đang xử lý…'
      try {
        const keepOpen = await save(values)
        if (!root.isConnected) return
        errorBox.textContent = ''
        if (keepOpen) return
        dialog.close()
        notice.textContent = 'Đã lưu thay đổi.'
        if (tab === 'catalog') classes = null
        load()
      } catch (error) {
        errorBox.textContent = message(error)
      } finally {
        busy = close.disabled = primary.disabled = form.querySelector('fieldset').disabled = false
      }
    }
    dialog.showModal()
    return form
  }

  function editTopic(action, type, chapter, item) {
    const label = type === 'chapter' ? 'chương' : 'bài học'
    if (action === 'delete') {
      modal(`Xóa ${label}?`, `<p>${esc(item.name)}</p><p>Chỉ xóa được khi không còn nội dung phụ thuộc, kể cả bản nháp.</p>`,
        'Xóa', async () => {
          await api.guestAction(`delete-${type}`, { id: item.id })
          if (filter.chapterId === String(item.id)) delete filter.chapterId
        })
      return
    }
    modal(`${item ? 'Đổi tên' : 'Thêm'} ${label}`, field('name', `Tên ${label}`, item?.name), 'Lưu', async ({ name }) => {
      await api.guestAction(`save-${type}`, {
        classId: course().id, name, ...(item && { id: item.id }), ...(chapter && type === 'lesson' && { chapterId: chapter.id })
      })
    })
  }

  function editContent(item) {
    const exam = tab === 'exams'
    const initial = item || filter
    const choices = classes.map(c => [c.id, courseName(c)])
    const destination = `<label>Môn và lớp${select('classId', 'Môn và lớp', choices, initial.classId || byGrade()[0]?.id, 'required')}</label>
      <div class="gp-destination"></div>`
    if (exam) {
      const form = modal('Sao chép đề học sinh', `<h3>Đề nguồn</h3>
        <div class="gp-levels">
          ${['Lớp', 'Chương', 'Bài học'].map((label, i) => `<label>${label}${select(['sourceClass','sourceChapter','sourceLesson'][i], label + ' nguồn', [['', 'Tất cả']], '', 'disabled')}</label>`).join('')}
        </div>
        <input type="search" aria-label="Tìm đề nguồn" placeholder="Tìm đề nguồn…">
        <div class="gp-source" aria-live="polite"></div>
        <h3>Lưu bản nháp vào Cổng khách</h3>
        <div class="gp-levels">${destination}</div>${field('title', 'Tên đề mới')}`, 'Sao chép đề', async ({ homeworkId, lessonId, title }) => {
        if (!homeworkId || !lessonId) throw new Error('Hãy chọn đề nguồn và bài học đích.')
        await api.guestAction('copy-exam', { homeworkId, lessonId, title })
      })
      bindDestination(form, classes, initial, true)
      bindSource(form)
      return
    }
    const jobs = []
    const form = modal(item ? 'Chỉnh sửa tài liệu' : 'Tải nhiều PDF lên', `${destination}
      <label>Loại tài liệu${select('kind', 'Loại tài liệu', Object.entries(kinds), initial.kind)}</label>
      ${item ? field('title', 'Tên tài liệu', item.title) :
        `<label>Chọn một hoặc nhiều PDF<input type="file" multiple accept=".pdf,application/pdf"></label>
        <div class="gp-jobs" aria-live="polite"></div>`}`, 'Lưu tài liệu', async values => {
      const meta = { ...values, lessonId: values.lessonId || null }
      if (item) {
        await api.guestAction('save-document', { ...meta, id: item.id })
        return
      }
      if (!jobs.length) throw new Error('Hãy chọn ít nhất một tệp PDF.')
      await saveBatch(jobs, meta, draw, () => root.isConnected)
      if (jobs.some(job => job.done)) load(false)
      return true
    })
    bindDestination(form, classes, initial, false)
    if (item) return
    const input = form.querySelector('[type="file"]')
    const queue = form.querySelector('.gp-jobs')
    function draw() {
      queue.innerHTML = (jobs.length ? `<strong>${jobs.length} tệp · ${size(jobs.reduce((sum, job) => sum + job.file.size, 0))}</strong>` : '') + jobs.map(({ file, title, done, status }, i) => `<div class="gp-row">
        <label class="gp-grow">${esc(file.name)} · ${size(file.size)}
          <input maxlength="120" aria-label="Tên tài liệu ${i + 1}" value="${esc(title)}" data-job="${i}" ${done ? 'disabled' : 'required'}>
          <small class="${done ? 'gp-live' : 'gp-error'}">${esc(status)}</small>
        </label>${done ? '' : button('remove', 'Bỏ', `data-job="${i}"`)}</div>`).join('')
      const pending = jobs.some(job => !job.done)
      const primary = form.querySelector('[type="submit"]')
      primary.hidden = jobs.length > 0 && !pending
      primary.textContent = jobs.some(job => job.failed) ? 'Thử lại tệp lỗi' : 'Lưu tài liệu'
      if (jobs.some(job => job.done)) form.querySelector('[data-act="close"]').textContent = 'Đóng'
    }
    function addFiles(files) {
      if (input.matches(':disabled')) return
      const skipped = []
      for (const file of files) {
        if (!jobs.some(x => x.file.name === file.name && x.file.size === file.size && x.file.lastModified === file.lastModified)) {
          jobs.push({ file, title: file.name.replace(/\.pdf$/i, '').slice(0,120) })
        } else skipped.push(file.name)
      }
      form.querySelector('[role="alert"]').textContent = skipped.length ? `Bỏ qua tệp trùng: ${skipped.join(', ')}` : ''
      input.value = ''
      draw()
    }
    input.onchange = () => addFiles(input.files)
    form.ondragover = e => e.preventDefault()
    form.ondrop = e => { e.preventDefault(); addFiles(e.dataTransfer.files) }
    queue.oninput = ({ target }) => { jobs[target.dataset.job].title = target.value }
    queue.onclick = ({ target }) => {
      if (target.dataset.act !== 'remove') return
      jobs.splice(Number(target.dataset.job), 1)
      draw()
    }
  }

  root.onclick = async event => {
    const el = event.target.closest('[data-act]')
    if (!el || event.composedPath().includes(dialog) || el.disabled) return
    const action = el.dataset.act
    const item = items[el.closest('[data-index]')?.dataset.index]
    notice.textContent = ''
    if (action === 'clear') {
      resetFilters()
      return load()
    }
    if (action === 'retry') return load()
    if (action === 'page') {
      page = Number(el.dataset.page)
      return load(false)
    }
    if (action === 'lock' && tab === 'accounts') {
      const label = item.isLocked ? 'Mở khóa' : 'Khóa'
      modal(`${label} tài khoản khách`, `<p>${label} tài khoản <strong>${esc(item.username)}</strong>?</p>`, label,
        async () => { await api.setUserLock(item.id, !item.isLocked) })
      return
    }
    if (action === 'toggle' || action === 'practice') {
      const resource = tab
      el.disabled = true
      try {
        if (action === 'practice') await api.guestAction('set-practice', { id:item.id, enabled:!item.allowGuestPractice })
        else await api.guestAction('toggle', { resource, id: item.id, live: !item.live })
        if (root.isConnected && resource === tab) load(false)
      } catch (error) {
        if (resource === tab) notice.textContent = message(error)
        el.disabled = false
      }
      return
    }
    if (tab === 'catalog') {
      const chapter = find(course()?.chapters, el.closest('[data-chapter]')?.dataset.chapter)
      const type = el.dataset.type || (chapter ? 'lesson' : 'chapter')
      const topic = type === 'chapter' ? chapter : find(chapter.lessons, el.dataset.id)
      editTopic(action, type, chapter, topic)
    } else if (tab === 'accounts') {
      modal('Tạo tài khoản khách', field('fullName', 'Họ và tên') +
        field('username', 'Tên đăng nhập', '', 'autocomplete="off" minlength="3" maxlength="64" pattern="[a-zA-Z0-9_.\\-]+" title="Dùng chữ cái không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang."') +
        field('password', 'Mật khẩu (ít nhất 6 ký tự)', '', 'type="password" minlength="6" autocomplete="new-password"'), 'Tạo tài khoản', async values => {
        await api.guestAction('create-account', values)
      })
    } else if (['copy', 'add', 'edit'].includes(action)) editContent(item)
  }
  load()
}

export function bindAdminGuestPortalEvents() {
  if (isAdminProUI()) return bindGuestSiteEvents()
  return bindClassicGuestPortalEvents()
}

function bindDestination(form, classes, initial, exam) {
  const target = form.querySelector('.gp-destination')
  const classSelect = form.elements.classId
  function update(chapterId, lessonId) {
    const course = find(classes, classSelect.value)
    const chapter = find(course.chapters, chapterId) || course.chapters[0]
    const lessons = pairs(chapter?.lessons)
    target.innerHTML = `<label>Chương${select('chapterId', 'Chương', chapter ? pairs(course.chapters) : [['', 'Chưa có chương']], chapter?.id, 'required')}</label>
      <label>Bài học${select('lessonId', 'Bài học', exam ? (lessons.length ? lessons : [['', 'Chưa có bài học']]) :
        [['', 'Cả chương'], ...lessons], lessonId, exam ? 'required' : '')}</label>`
  }
  classSelect.onchange = () => update()
  target.onchange = ({ target }) => { if (target.name === 'chapterId') update(target.value) }
  update(initial.chapterId, initial.lessonId)
}

function bindSource(form) {
  const search = form.querySelector('[type="search"]')
  const box = form.querySelector('.gp-source')
  const { sourceClass, sourceChapter, sourceLesson } = form.elements
  const levels = [sourceClass, sourceChapter, sourceLesson]
  const loaders = [() => api.getClasses(), id => api.getChapters(id), id => api.getLessons(id)]
  async function populate(index) {
    const parent = levels[index - 1]
    const parentId = parent?.value
    for (const el of levels.slice(index)) {
      el.disabled = true
      el.replaceChildren(new Option('Tất cả', ''))
    }
    const el = levels[index]
    if (!el || (parent && !parentId)) return
    const loading = new Option('Đang tải…', '')
    el.replaceChildren(loading)
    try {
      const result = await loaders[index](parentId)
      if (!loading.isConnected) return
      const rows = result.items || result
      el.replaceChildren(new Option('Tất cả', ''), ...rows.map(x => new Option(x.name || x.title, x.id)))
    } catch {
      if (!loading.isConnected) return
      el.replaceChildren(new Option('Lỗi tải bộ lọc', ''), new Option('Thử lại', 'retry'))
    }
    el.disabled = false
  }
  levels.forEach((el, index) => {
    el.onchange = () => {
      const retry = el.value === 'retry'
      populate(retry ? index : index + 1)
      load(1)
    }
  })
  populate(0)
  let revision = 0
  let timer
  async function load(page) {
    clearTimeout(timer)
    form.elements.title.value = ''
    const id = ++revision
    box.textContent = 'Đang tải đề nguồn…'
    try {
      const result = await api.getHomeworks({
        classId: sourceClass.value, chapterId: sourceChapter.value, lessonId: sourceLesson.value,
        search: search.value.trim(), page, pageSize: 10
      }, '', '', { silent: true })
      if (id !== revision || !form.isConnected) return
      const rows = result.items || result
      const last = Number(result.totalPages) || 1
      box.innerHTML = `<label>Đề nguồn${select('homeworkId', 'Đề nguồn', [['', rows.length ? 'Chọn đề' : 'Không có đề phù hợp'],
        ...rows.map(x => [x.id, [x.title, x.className].filter(Boolean).join(' · ')])], '', 'required')}</label>
        ${last > 1 ? `<div class="gp-row">${button('prev', 'Trước', page <= 1 ? 'disabled' : '')}
          ${page} / ${last} ${button('next', 'Sau', page >= last ? 'disabled' : '')}</div>` : ''}`
      box.querySelector('select').onchange = e => { form.elements.title.value = find(rows, e.target.value)?.title || '' }
    } catch (error) {
      if (id !== revision) return
      box.innerHTML = `${esc(message(error))} ${button('retry-source', 'Thử lại')}`
    }
    box.onclick = ({ target }) => {
      if (target.dataset.act) load(page + ({ prev: -1, next: 1 }[target.dataset.act] || 0))
    }
  }
  search.oninput = () => {
    revision++
    clearTimeout(timer)
    box.textContent = 'Đang tìm…'
    timer = setTimeout(() => { if (form.isConnected) load(1) }, 300)
  }
  load(1)
}

async function saveBatch(jobs, meta, draw, active) {
  for (const job of jobs) {
    if (!active()) break
    if (job.done) continue
    const { file } = job
    try {
      if (!job.title.trim()) throw new Error('Hãy nhập tên tài liệu.')
      if (!file.size || !/\.pdf$/i.test(file.name) || await file.slice(0, 5).text() !== '%PDF-') {
        throw new Error('Tệp PDF không hợp lệ.')
      }
      job.status = 'Đang lưu…'
      draw()
      // Giữ URL sau PUT để thử lại bước lưu thông tin mà không tải lại PDF.
      job.url ||= await api.uploadFile(new File([file], `${crypto.randomUUID()}.pdf`, { type: 'application/pdf' }))
      if (!job.url) throw new Error('Không nhận được URL của tệp.')
      await api.guestAction('save-document', { ...meta, title: job.title.trim(), url: job.url, sizeBytes: file.size })
      job.status = 'Đã lưu'
      job.done = true
      job.failed = false
    } catch (error) {
      job.status = message(error)
      job.failed = true
    }
    draw()
  }
}
