import { api } from '../../api.js'
import { renderMochiPublicTopbar, bindMochiPublicTopbar } from '../../components/mochi-public-topbar.js'
import { getStudentTheme } from '../../theme.js'
import { PLATFORM_BENEFITS } from '../../data/tutor-profile.js'
import { currentContent, loadSiteContent, normalizeContent, zaloLink } from '../../data/site-content.js'
import { escapeHtml } from '../../utils/curriculum-search.js'
import { ROADMAP_SUBJECTS } from '../../data/roadmaps/index.js'
import { renderMascot } from '../../components/mascot.js'

if (typeof document !== 'undefined' && document.head) {
  import('../../../css/mochi/tutor-intro.css')
}

let classesRequestId = 0

const START_LINKS = [
  ['guest-library', 'book-open', 'Tài liệu PDF', 'Lý thuyết, bài tập và đề ôn, đọc ngay trên máy hoặc tải về.'],
  ['guest-exams', 'file-pen', 'Phòng thi', 'Đề luyện miễn phí, nộp xong có điểm và câu cần xem lại.'],
  ['trial?tab=lessons', 'circle-play', 'Bài học thử', 'Xem bài giảng mẫu rồi làm bài tập của đúng bài đó.'],
  ['chem-lab', 'flask', 'Thí nghiệm ảo', 'Đổi điều kiện và quan sát phản ứng Hóa 11, 12.']
]

// Câu hỏi mẫu cố định, chấm ngay tại chỗ, không gửi hay lưu kết quả.
export const SAMPLE_QUESTIONS = [
  { subject: 'Toán', text: 'Hàm số y = x³ − 3x + 1 đạt cực đại tại điểm nào?', options: ['x = −1', 'x = 0', 'x = 1', 'x = 3'], answer: 0,
    explanation: 'y′ = 3x² − 3 bằng 0 khi x = ±1. Qua x = −1, y′ đổi dấu từ dương sang âm nên đây là điểm cực đại.' },
  { subject: 'Hóa', text: 'Ester CH₃COOC₂H₅ có tên gọi là gì?', options: ['Methyl acetate', 'Ethyl acetate', 'Ethyl formate', 'Methyl propionate'], answer: 1,
    explanation: 'Gốc C₂H₅ của alcohol là ethyl, gốc CH₃COO là acetate. Ghép lại là ethyl acetate.' }
]

const asCount = value => {
  const number = Number(value)
  return Number.isFinite(number) ? Math.max(0, Math.trunc(number)) : 0
}

export function formatScheduleSlot({ day, start, end } = {}) {
  const dayNumber = Number(day)
  const dayLabel = dayNumber === 7
    ? 'Chủ nhật'
    : (dayNumber >= 1 && dayNumber <= 6 ? `Thứ ${dayNumber + 1}` : '')
  if (!dayLabel || !start) return ''
  return `${dayLabel} · ${start}${end ? `–${end}` : ''}`
}

export function renderIntroClassesError() {
  return `
    <div class="m-intro-classes-state m-intro-classes-state-error" role="alert">
      <i class="fa-solid fa-cloud-arrow-down" aria-hidden="true"></i>
      <p>Chưa tải được lịch lớp</p>
      <button type="button" class="m-intro-btn m-intro-btn-outline" data-action="retry-classes">
        <i class="fa-solid fa-rotate-right" aria-hidden="true"></i> Thử lại
      </button>
    </div>
  `
}

export function renderIntroClassesEmpty() {
  return `
    <div class="m-intro-classes-state">
      <i class="fa-solid fa-calendar-day" aria-hidden="true"></i>
      <p>Hiện chưa có lớp mở công khai — liên hệ để được xếp lớp</p>
      <a class="m-intro-btn m-intro-btn-outline" href="tel:${currentContent().phone}">
        <i class="fa-solid fa-phone" aria-hidden="true"></i> Liên hệ ngay
      </a>
    </div>
  `
}

export function renderIntroClassCards(data = {}) {
  const classes = Array.isArray(data?.classes) ? data.classes : []
  if (classes.length === 0) return renderIntroClassesEmpty()

  const totalClasses = asCount(data?.totals?.classes)
  const totalStudents = asCount(data?.totals?.activeStudents)
  const cards = classes.map(item => {
    const activeStudents = asCount(item?.activeStudents)
    const sessionsHeld = asCount(item?.sessionsHeld)
    const parsedMax = Number(item?.maxStudents)
    const hasCapacity = Number.isFinite(parsedMax) && parsedMax > 0
    const maxStudents = hasCapacity ? Math.trunc(parsedMax) : 0
    const seatsLeft = hasCapacity ? Math.max(0, maxStudents - activeStudents) : 0
    const isFull = hasCapacity && seatsLeft === 0
    const occupancy = hasCapacity ? Math.min(100, Math.round((activeStudents / maxStudents) * 100)) : 0
    const schedule = Array.isArray(item?.schedule)
      ? item.schedule.map(formatScheduleSlot).filter(Boolean)
      : []
    const fee = Number.isFinite(item?.tuitionFee) && item.tuitionFee >= 0
      ? `${item.tuitionFee.toLocaleString('vi-VN')} đ/buổi` : 'liên hệ'

    return `
      <article class="m-intro-class-card">
        <div class="m-intro-class-head">
          <span class="m-intro-grade">${escapeHtml(item?.gradeBlock || 'Lớp học')}</span>
          ${sessionsHeld > 0 ? `<span class="m-intro-sessions">Đã học ${sessionsHeld} buổi</span>` : ''}
        </div>
        <h3>${escapeHtml(item?.name || 'Lớp học')}</h3>
        ${item?.description ? `<p class="m-intro-class-description">${escapeHtml(item.description)}</p>` : ''}
        <div class="m-intro-schedule">
          <i class="fa-regular fa-clock" aria-hidden="true"></i>
          ${schedule.length > 0
            ? `<ul>${schedule.map(slot => `<li>${escapeHtml(slot)}</li>`).join('')}</ul>`
            : '<span>Lịch học: liên hệ</span>'}
        </div>
        <div class="m-intro-student-count">
          <i class="fa-solid fa-wallet" aria-hidden="true"></i>
          <span>Học phí: <strong>${fee}</strong></span>
        </div>
        <div class="m-intro-student-count">
          <i class="fa-solid fa-user-group" aria-hidden="true"></i>
          <span><strong>${activeStudents}</strong> học sinh đang theo học</span>
        </div>
        ${hasCapacity ? `
          <div class="m-intro-capacity">
            <div class="m-intro-capacity-label">
              <span>Sĩ số ${activeStudents}/${maxStudents}</span>
              <strong class="${isFull ? 'is-full' : ''}">${isFull ? 'Đã đủ sĩ số' : `Còn ${seatsLeft} chỗ`}</strong>
            </div>
            <div class="m-intro-meter" role="progressbar" aria-label="Sĩ số lớp" aria-valuemin="0" aria-valuemax="${maxStudents}" aria-valuenow="${Math.min(activeStudents, maxStudents)}">
              <span style="width:${occupancy}%"></span>
            </div>
          </div>
        ` : ''}
      </article>
    `
  }).join('')

  return `
    <div class="m-intro-totals" aria-label="Tổng quan lớp đang mở">
      <span><i class="fa-solid fa-chalkboard" aria-hidden="true"></i> <strong>${totalClasses}</strong> lớp đang mở</span>
      <span><i class="fa-solid fa-user-graduate" aria-hidden="true"></i> <strong>${totalStudents}</strong> học sinh đang học</span>
    </div>
    <div class="m-intro-class-grid">${cards}</div>
  `
}

function renderClassesSkeleton() {
  return `
    <div class="m-intro-class-grid" aria-label="Đang tải lịch lớp" aria-busy="true">
      ${Array.from({ length: 3 }, () => `
        <div class="m-intro-class-card m-intro-skeleton" aria-hidden="true">
          <span></span><span></span><span></span><span></span>
        </div>
      `).join('')}
    </div>
  `
}

const icon = name => `<i class="fa-solid fa-${name}" aria-hidden="true"></i>`

export function renderSampleQuestion(index, picked = null) {
  const q = SAMPLE_QUESTIONS[index]
  const done = picked !== null
  return `
    <div class="m-intro-quiz-tabs" role="group" aria-label="Chọn môn">
      ${SAMPLE_QUESTIONS.map((item, i) => `<button type="button" data-quiz="${i}" aria-pressed="${i === index}">${item.subject}</button>`).join('')}
    </div>
    <p class="m-intro-quiz-text">${escapeHtml(q.text)}</p>
    <div class="m-intro-quiz-options">
      ${q.options.map((text, i) => {
        const state = !done ? '' : i === q.answer ? 'right' : i === picked ? 'wrong' : 'off'
        return `<button type="button" data-pick="${i}" data-state="${state}" ${done ? 'disabled' : ''}><b>${'ABCD'[i]}</b><span>${escapeHtml(text)}</span>${state === 'right' ? icon('check') : state === 'wrong' ? icon('xmark') : ''}</button>`
      }).join('')}
    </div>
    <div class="m-intro-quiz-result" role="status">${done ? `
      <strong>${picked === q.answer ? 'Chính xác!' : `Chưa đúng, đáp án là ${'ABCD'[q.answer]}.`}</strong>
      <p>${escapeHtml(q.explanation)}</p>
      <a href="#guest-exams">Luyện tiếp trong Phòng thi ${icon('arrow-right')}</a>` : ''}</div>
  `
}

// Dữ liệu từ API công khai; chỉ hiện khi có nội dung.
export function renderIntroLatest(documents = [], exams = []) {
  const kinds = { THEORY: 'Lý thuyết', EXERCISE: 'Bài tập', REVIEW: 'Đề ôn tập' }
  const group = (title, route, items, meta) => items.length ? `
    <div class="m-intro-latest">
      <div class="m-intro-latest-head"><h3>${title}</h3><a href="#${route}">Xem tất cả ${icon('arrow-right')}</a></div>
      <ul>${items.slice(0, 4).map(item => `<li><a href="#${route}?id=${encodeURIComponent(item.id)}">
        <span class="m-intro-subject" data-subject="${escapeHtml(item.subject || '')}">${escapeHtml(item.track?.name || `${item.subject} ${item.grade}`)}</span>
        <span><strong>${escapeHtml(item.title)}</strong><small>${meta(item)}</small></span>${icon('chevron-right')}</a></li>`).join('')}</ul>
    </div>` : ''
  return group('Tài liệu mới', 'guest-library', documents, d => `${escapeHtml(kinds[d.kind] || 'PDF')} · PDF`)
    + group('Đề mới nhất', 'guest-exams', exams, x => `${escapeHtml(x.questionCount)} câu · ${escapeHtml(x.durationMinutes)} phút${x.allowGuestPractice ? ' · Luyện miễn phí' : ''}`)
}

function renderExperience(experience) {
  return `
    <article>
      <div><h3>${escapeHtml(experience.title)}</h3>${experience.period ? `<span>${escapeHtml(experience.period)}</span>` : ''}</div>
      ${experience.organization ? `<p>${escapeHtml(experience.organization)}</p>` : ''}
      ${experience.achievements.length ? `<ul>${experience.achievements.map(item => {
        const [cohort, ...rest] = item.split(':')
        return rest.length ? `<li><b>${escapeHtml(cohort)}</b><span>${escapeHtml(rest.join(':').trim())}</span></li>` : `<li><span>${escapeHtml(item)}</span></li>`
      }).join('')}</ul>` : ''}
    </article>`
}

const heading = (id, title, text = '') => `<div class="m-intro-heading"><h2 id="${id}">${title}</h2>${text ? `<p>${text}</p>` : ''}</div>`
const initials = name => {
  const parts = name.trim().split(/\s+/)
  return [parts[0], parts.length > 1 && parts.at(-1)].filter(Boolean).map(p => [...p][0]).join('').toLocaleUpperCase('vi')
}
const lines = value => value.split('\n').map(escapeHtml).join('<br>')

const startNav = () => `<nav class="m-intro-start" aria-labelledby="m-intro-start-title">
            ${heading('m-intro-start-title', 'Học miễn phí, không cần tài khoản')}
            <div>${START_LINKS.map(([href, name, title, text]) => `
              <a href="#${href}">${icon(name)}<span><strong>${title}</strong><small>${text}</small></span></a>`).join('')}
            </div>
          </nav>`

const quizBox = () => `<div class="m-intro-quiz">
            <div class="m-intro-quiz-head"><h3>Thử một câu</h3><div aria-hidden="true">${renderMascot({ size: 84, mood: 'cheer' })}</div></div>
            <div data-quiz-body>${renderSampleQuestion(0)}</div>
          </div>`

const SECTION_HTML = {
  work: ({ experiences }) => experiences.length ? `<section class="m-intro-section" aria-labelledby="m-intro-work-title">
          ${heading('m-intro-work-title', 'Kinh nghiệm giảng dạy')}
          <div class="m-intro-work">
            <div>${experiences.filter(item => !item.achievements.length).map(renderExperience).join('')}</div>
            <div>${experiences.filter(item => item.achievements.length).map(renderExperience).join('')}</div>
          </div>
        </section>` : '',
  classes: () => `<section class="m-intro-section" aria-labelledby="m-intro-classes-title">
          ${heading('m-intro-classes-title', 'Lớp đang mở', 'Lịch học, học phí và số chỗ còn lại của từng lớp.')}
          <div id="m-intro-classes" aria-live="polite">${renderClassesSkeleton()}</div>
        </section>`,
  free: () => `<section class="m-intro-section" aria-labelledby="m-intro-start-title">
          ${startNav()}
        </section>`,
  quiz: () => `<section class="m-intro-section" aria-label="Câu hỏi mẫu">
          ${quizBox()}
        </section>`,
  // Hai mục này đứng cạnh nhau thì xếp thành hai cột.
  'free+quiz': () => `<section class="m-intro-section m-intro-free" aria-labelledby="m-intro-start-title">
          ${startNav()}
          ${quizBox()}
        </section>`,
  latest: () => '<div class="m-intro-section" data-latest hidden></div>',
  roads: () => `<section class="m-intro-section" aria-labelledby="m-intro-roads-title">
          ${heading('m-intro-roads-title', 'Lộ trình theo từng tuần', 'Biết tuần này học bài nào, dạng nào hay gặp trong đề.')}
          <div class="m-intro-roads">${ROADMAP_SUBJECTS.map(s => `
            <a href="#${escapeHtml(s.route)}"><i class="fa-solid ${escapeHtml(s.icon)}" aria-hidden="true"></i><strong>${escapeHtml(s.label)}</strong><small>${escapeHtml(s.tagline)}</small></a>`).join('')}
          </div>
        </section>`,
  benefits: () => `<section class="m-intro-section" aria-labelledby="m-intro-benefits-title">
          ${heading('m-intro-benefits-title', 'Khi vào lớp, bạn có thêm')}
          <ul class="m-intro-benefits">
            ${PLATFORM_BENEFITS.map(benefit => `<li><i class="${escapeHtml(benefit.icon)}" aria-hidden="true"></i><div><h3>${escapeHtml(benefit.title)}</h3><p>${escapeHtml(benefit.description)}</p></div></li>`).join('')}
          </ul>
        </section>`
}

function renderMain(content) {
  const zalo = escapeHtml(zaloLink(content.phone))
  const phone = escapeHtml(content.phone)
  const ids = content.sections.filter(s => s.visible).map(s => s.id).join(' ').replace('free quiz', 'free+quiz').split(' ').filter(Boolean)
  const hasProfile = content.scores.length || content.facts.length
  return `
        <section class="m-intro-hero" aria-labelledby="m-intro-title">
          <div class="m-intro-hero-copy">
            <div class="m-intro-who">
              <div class="m-intro-avatar" aria-hidden="true">${escapeHtml(initials(content.name))}</div>
              <p>${escapeHtml(content.title)}</p>
            </div>
            <h1 id="m-intro-title">${escapeHtml(content.name)}</h1>
            <p>${lines(content.intro)}</p>
            <div class="m-intro-actions">
              <a class="m-intro-btn m-intro-btn-zalo" href="${zalo}" target="_blank" rel="noopener noreferrer">${icon('comment-dots')} Nhắn Zalo</a>
              <a class="m-intro-btn m-intro-btn-outline" href="tel:${phone}">${icon('phone')} ${phone}</a>
              <a class="m-intro-btn m-intro-btn-outline" href="mailto:${escapeHtml(content.email)}">${icon('envelope')} Email</a>
            </div>
          </div>
          ${hasProfile ? `<div class="m-intro-profile">
            ${content.scores.length ? `<h2>${escapeHtml(content.scoreTitle || 'Điểm thi')}</h2>
            <ul class="m-intro-scores">${content.scores.map(({ subject, point }) => `<li><strong>${escapeHtml(point)}</strong><span>${escapeHtml(subject)}</span></li>`).join('')}</ul>` : ''}
            ${content.facts.length ? `<dl>
              ${content.facts.map(({ label, text }) => `<div><dt>${escapeHtml(label)}</dt><dd>${lines(text)}</dd></div>`).join('\n              ')}
            </dl>` : ''}
          </div>` : ''}
        </section>

        ${ids.map(id => SECTION_HTML[id](content)).filter(Boolean).join('\n\n        ')}

        <section class="m-intro-section m-intro-final" aria-labelledby="m-intro-cta-title">
          <div><h2 id="m-intro-cta-title">Chưa biết nên bắt đầu từ đâu?</h2><p>Nhắn Zalo để được tư vấn lớp phù hợp, hoặc học thử trước.</p></div>
          <div class="m-intro-actions">
            <a class="m-intro-btn m-intro-btn-zalo" href="${zalo}" target="_blank" rel="noopener noreferrer">${icon('comment-dots')} Nhắn Zalo</a>
            <a class="m-intro-btn m-intro-btn-outline" href="#trial?tab=lessons">Học thử miễn phí</a>
          </div>
        </section>
      `
}

export function renderTutorIntroView(content = currentContent()) {
  return `
    <div class="m-roadmap m-intro" data-roadmap-theme="${escapeHtml(getStudentTheme())}">
      ${renderMochiPublicTopbar({ active: 'gioi-thieu' })}
      <main>${renderMain(content)}</main>
    </div>
  `
}

function bindSampleQuestion(root) {
  const body = root?.querySelector('[data-quiz-body]')
  let index = 0
  body?.addEventListener('click', event => {
    const button = event.target.closest('button')
    if (!button || button.disabled) return
    const picked = button.dataset.pick === undefined ? null : Number(button.dataset.pick)
    if (picked === null) index = Number(button.dataset.quiz)
    body.innerHTML = renderSampleQuestion(index, picked)
    // Nút vừa bấm đã bị thay, trả lại vị trí bàn phím.
    body.querySelector(picked === null ? `[data-quiz="${index}"]` : '.m-intro-quiz-result a')?.focus({ preventScroll: true })
  })
}

const fetchLatest = (resource, params = {}) => api.guestList(resource, { page: 1, limit: 5, ...params }, { silent: true })
  .then(data => data?.items || [], () => [])

// Đề mới nhất của từng môn và khối; không lấy được thì dùng danh sách mới nhất chung.
export async function fetchNewestExams() {
  const catalog = await api.guestList('catalog', {}, { silent: true }).catch(() => null)
  const groups = await Promise.all([...catalog?.classes || [], ...(catalog?.tracks || []).filter(t => t.counts?.exams)].map(c => fetchLatest('exams', { classId: c.id })))
  const newest = groups.flatMap(items => items.slice(0, 1))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  return newest.length ? newest : fetchLatest('exams')
}

// cache giữ kết quả trong một lần mở trang, để vẽ lại nội dung không phải tải lại.
async function loadLatest(root, cache) {
  const slot = root?.querySelector('[data-latest]')
  if (!slot) return
  cache.latest ||= Promise.all([fetchLatest('documents'), fetchNewestExams()])
  const [documents, exams] = await cache.latest
  if (!slot.isConnected) return
  slot.innerHTML = renderIntroLatest(documents, exams)
  slot.hidden = !slot.innerHTML
}

function bindClasses(cache) {
  const container = document.getElementById('m-intro-classes')
  if (!container) return

  const loadClasses = async () => {
    const requestId = ++classesRequestId
    const retryButton = container.querySelector('[data-action="retry-classes"]')
    if (retryButton) {
      retryButton.disabled = true
      retryButton.setAttribute('aria-busy', 'true')
    }
    try {
      cache.classes ||= api.getPublicIntro()
      const data = await cache.classes
      if (requestId !== classesRequestId || document.getElementById('m-intro-classes') !== container) return
      container.innerHTML = Array.isArray(data?.classes) && data.classes.length > 0
        ? renderIntroClassCards(data)
        : renderIntroClassesEmpty()
    } catch (_) {
      cache.classes = null
      if (requestId !== classesRequestId || document.getElementById('m-intro-classes') !== container) return
      container.innerHTML = renderIntroClassesError()
    }
  }

  container.addEventListener('click', event => {
    const retryButton = event.target.closest?.('[data-action="retry-classes"]')
    if (!retryButton || retryButton.disabled) return
    loadClasses()
  })

  loadClasses()
}

/** Tên khung xem trước trong trang quản trị; nội dung nháp được gửi vào bằng postMessage. */
export const PREVIEW_FRAME = 'site-preview'

export function bindTutorIntroEvents() {
  const root = document.querySelector('.m-intro')
  const main = root?.querySelector('main')
  bindMochiPublicTopbar(root)
  const cache = {}
  const bindMain = () => {
    bindSampleQuestion(root)
    void loadLatest(root, cache)
    bindClasses(cache)
  }
  bindMain()
  if (!main) return

  let shown = currentContent()
  const show = content => {
    if (!main.isConnected || JSON.stringify(content) === JSON.stringify(shown)) return
    shown = content
    main.innerHTML = renderMain(content)
    bindMain()
  }

  if (window.name === PREVIEW_FRAME && window.parent !== window) {
    // Trong khung xem trước chỉ cuộn được, bấm liên kết không rời trang.
    root.addEventListener('click', event => {
      event.preventDefault()
      event.stopPropagation()
    }, true)
    window.addEventListener('message', event => {
      if (event.origin === window.location.origin && event.source === window.parent && event.data?.type === PREVIEW_FRAME) show(normalizeContent(event.data.content))
    })
    window.parent.postMessage({ type: `${PREVIEW_FRAME}-ready` }, window.location.origin)
    return
  }
  void loadSiteContent().then(show)
}
