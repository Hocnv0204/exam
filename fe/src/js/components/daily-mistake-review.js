import { api } from '../api.js'
import { state } from '../state.js'
import { escapeHtml } from '../utils/curriculum-search.js'
import { renderMarkdown, renderMath } from '../utils/exam-parser.js'
import { renderMascot } from './mascot.js'
import { openModal, closeModal } from './modal.js'

if (typeof document !== 'undefined' && document.head) import('../../css/daily-mistake-review.css')

const letters = ['A', 'B', 'C', 'D']
const markdown = text => renderMarkdown(text, { escapeMath: escapeHtml })
const busy = () => document.querySelector('#active-modal-backdrop, .m-tour, #newbie-tour-overlay')

export function renderReviewStatus(s) {
  if (s.subjects?.length > 1) {
    return `<fieldset class="dr-subjects"><legend>Hôm nay bạn muốn ôn môn nào?</legend>
      ${s.subjects.map((item, index) => {
        const available = item.total > item.done
        const info = !item.total ? 'Không có câu cần ôn' : !available ? 'Đã hoàn thành'
          : [item.mc && `${item.mc} trắc nghiệm`, (item.total - item.mc) && `${item.total - item.mc} đúng/sai`].filter(Boolean).join(' · ')
        return `<label class="dr-option">
          <input type="radio" name="review-subject" value="${index}" ${available ? '' : 'disabled'}>
          <span><strong>${escapeHtml(item.subject)}</strong><small>${info}</small></span>
          ${item.total ? `<b>${item.done}/${item.total}</b>` : ''}
        </label>`
      }).join('')}
    </fieldset>`
  }
  if (!s.total) return '<p>Hôm nay bạn không còn câu nào cần ôn.</p>'
  const complete = s.done === s.total
  const counts = complete
    ? [[s.correct, 'Đã khắc phục'], [s.total - s.correct - s.exhausted, 'Cần ôn lại'], [s.exhausted, 'Hết lượt']]
    : [[s.mc, 'Trắc nghiệm'], [s.total - s.mc, 'Đúng / Sai']].filter(([n]) => n)
  return `<div class="dr-status">
    ${renderMascot({ mood: complete ? 'happy' : 'wink', size: 84 })}
    <strong>${s.subject ? `${escapeHtml(s.subject)} · ` : ''}${complete ? 'Hoàn thành bài ôn hôm nay!' : `Còn ${s.total - s.done} câu cần ôn hôm nay`}</strong>
    <p>${complete ? 'Hẹn gặp lại bạn vào ngày mai.' : 'Luyện lại các câu Nhận biết và Thông hiểu bạn chưa làm đúng.'}</p>
    <div class="dr-counts">${counts.map(([n, label]) => `<span><b>${n}</b>${label}</span>`).join('')}</div>
    <label>Tiến độ hôm nay · ${s.done}/${s.total}<progress max="${s.total}" value="${s.done}"></progress></label>
  </div>`
}

export function renderReviewQuestion(s, feedback = null) {
  const q = s.question
  const mc = q.type === 'MULTIPLE_CHOICE'
  const image = /^https:\/\/[^\s]+$/i.test(q.imageUrl) ? `<img src="${escapeHtml(q.imageUrl)}" alt="Hình minh họa câu hỏi">` : ''
  const choices = letters.map(k => {
    const label = `<b>${mc ? k : k.toLowerCase()}.</b> ${markdown(q.choices[k])}`
    if (mc) return `<label class="dr-option"><input type="radio" required name="choice" value="${k}"><span>${label}</span></label>`
    return `<fieldset><legend>${label}</legend><div class="dr-tf">
      ${['Đúng','Sai'].map((v,i) => `<label class="dr-option"><input type="radio" required name="${k}" value="${i}">${v}</label>`).join('')}
    </div></fieldset>`
  }).join('')
  let result = ''
  if (feedback) {
    const describe = v => mc ? escapeHtml(v) : letters.map(k => `${k.toLowerCase()}) ${v[k] ? 'Đ' : 'S'}`).join(' · ')
    const note = feedback.correct ? 'Chính xác! Bạn đã khắc phục lỗi sai này.'
      : feedback.attempt === 5 ? 'Chưa đúng. Bạn đã hết 5 lượt luyện câu này.'
      : `Chưa đúng. Bạn còn ${5 - feedback.attempt} lượt luyện vào những ngày sau.`
    result = `<div class="dr-feedback ${feedback.correct ? 'dr-ok' : ''}" role="status">
      <strong>${note}</strong><p>Bạn chọn: ${describe(feedback.value)}</p>
      ${feedback.key ? `<p>Đáp án: ${describe(feedback.key)}</p>` : ''}
    </div>${feedback.explanation ? `<section><strong>Lời giải</strong><div>${markdown(feedback.explanation)}</div></section>` : ''}`
  }
  return `<div class="dr-meta"><strong>${s.subject ? `${escapeHtml(s.subject)} · ` : ''}Câu ${s.done + 1}/${s.total}</strong><span>${q.level === 'NHAN_BIET' ? 'Nhận biết' : 'Thông hiểu'}</span><span>Lần luyện ${q.attempt}/5</span></div>
    <progress aria-label="Tiến độ" max="${s.total}" value="${s.done + Number(!!feedback)}"></progress>
    <div class="dr-stem">${markdown(q.text)}${image}</div>
    <form class="dr-choices">${choices}</form>${result}`
}

function showReview(button, initial, version) {
  const controller = new AbortController()
  const { signal } = controller
  openModal('Chinh phục lỗi sai', '<div class="dr-body" tabindex="-1"></div><p class="dr-error" role="alert"></p>', null, {
    contentClass: 'dr-dialog', cancelLabel: 'Đóng', shellFlex: true, dismissOnBackdrop: false,
    contentStyle: 'width:min(680px,96vw);max-width:680px;max-height:90dvh;display:flex;flex-direction:column;',
    bodyStyle: 'overflow-y:auto;min-height:0;overscroll-behavior:contain;',
    onClose() { controller.abort(); if (button.isConnected) button.focus({ preventScroll: true }) }
  })
  const body = document.querySelector('.dr-body')
  const error = body.nextElementSibling
  const action = document.createElement('button')
  action.type = 'button'
  action.className = 'btn-primary'
  document.getElementById('modal-cancel-btn').after(action)
  document.getElementById('modal-close-btn').setAttribute('aria-label', 'Đóng')
  const current = () => body.isConnected && !signal.aborted && state.sessionVersion === version && button.isConnected
  window.addEventListener('hashchange', () => {
    if (body.isConnected) closeModal()
    controller.abort()
  }, { signal, once: true })

  function screen(html, label, next) {
    body.innerHTML = html
    error.textContent = ''
    action.hidden = !label
    action.textContent = label
    action.disabled = false
    const handler = async () => {
      if (!current() || action.disabled) return
      action.disabled = true
      const picker = body.querySelector('.dr-subjects')
      if (picker) picker.disabled = true
      error.textContent = ''
      try {
        await next()
      } catch {
        if (current()) {
          error.textContent = 'Không thể kết nối. Bạn hãy thử lại.'
          error.scrollIntoView({ block: 'nearest' })
        }
      } finally {
        if (picker) picker.disabled = false
        if (current() && action.onclick === handler) action.disabled = false
      }
    }
    action.onclick = handler
    renderMath(body)
    body.parentElement.scrollTop = 0
    body.focus({ preventScroll: true })
  }
  let multiple = false
  async function reload() {
    const status = await api.dailyMistakeReview({ action: 'status' }, signal)
    if (current()) choose(status)
  }
  function choose(status) {
    multiple = status.subjects?.length > 1
    let subject = status.subject
    screen(renderReviewStatus(status), status.done < status.total ? (multiple || !status.done ? 'Làm bài' : 'Làm tiếp') : '', async () => {
      const s = await api.dailyMistakeReview({ action: 'start', subject }, signal)
      if (!current()) return
      if (s.stale) return reload()
      if (s.subjects?.length > 1) return choose(s)
      question(s)
    })
    if (multiple) {
      action.disabled = true
      body.querySelector('.dr-subjects').onchange = event => {
        const item = status.subjects[event.target.value]
        subject = item.subject
        action.textContent = item.done ? 'Làm tiếp' : 'Làm bài'
        action.disabled = false
      }
    }
  }
  function question(s) {
    if (!s.question) return screen(renderReviewStatus(s), multiple ? 'Chọn môn khác' : '', reload)
    const q = s.question
    screen(renderReviewQuestion(s), 'Kiểm tra', async () => {
      const form = body.querySelector('form')
      if (!form.reportValidity()) return
      const data = new FormData(form)
      const value = q.type === 'MULTIPLE_CHOICE' ? data.get('choice')
        : Object.fromEntries(letters.map(k => [k, data.get(k) === '0']))
      form.inert = true
      let response
      try {
        response = await api.dailyMistakeReview({ action: 'answer', id: q.id, day: s.day, subject: s.subject, value }, signal)
      } finally { form.inert = false }
      if (!current()) return
      if (response.stale) {
        screen('<p>Đã sang ngày mới hoặc đề đã thay đổi. Câu vừa rồi không mất lượt.</p>', 'Tải bài ôn', reload)
        return
      }
      const f = response.feedback
      screen(renderReviewQuestion(s, f), response.question ? 'Câu tiếp theo' : 'Xem kết quả', () => question(response))
      for (const input of body.querySelectorAll('input')) {
        input.disabled = true
        input.checked = input.name === 'choice' ? f.value === input.value : f.value[input.name] === (input.value === '0')
      }
      body.querySelector('.dr-feedback').scrollIntoView({ block: 'nearest' })
    })
  }
  choose(initial)
}

// Only a fresh student login sets dailyReviewPending. A route change leaves it
// pending until a dashboard can safely show the reminder.
export async function launchDailyReview(button, automatic) {
  const version = state.sessionVersion
  const valid = () => button.isConnected && version === state.sessionVersion && state.user?.role === 'STUDENT'
    && !state.user.isGuest && (!automatic || state.dailyReviewPending)
  if (!valid() || button.disabled) return
  const controller = new AbortController()
  const { signal } = controller
  window.addEventListener('hashchange', () => controller.abort(), { signal, once: true })
  button.disabled = true
  try {
    if (automatic) {
      // Allow the dashboard's scheduled first-visit tour to mount.
      await new Promise(resolve => setTimeout(resolve, 1000))
      if (signal.aborted || !valid()) return
    }
    const s = await api.dailyMistakeReview({ action: 'status' }, signal)
    if (signal.aborted || !valid()) return
    if (automatic && s.done >= s.total) {
      state.dailyReviewPending = false
      return
    }
    if (busy()) {
      await new Promise(resolve => {
        const observer = new MutationObserver(() => { if (!busy() || !valid()) finish() })
        function finish() { observer.disconnect(); resolve() }
        signal.addEventListener('abort', finish, { once: true })
        observer.observe(document.body, { childList: true, subtree: true })
      })
    }
    if (signal.aborted || !valid() || busy()) return
    state.dailyReviewPending = false
    showReview(button, s, version)
  } finally {
    controller.abort()
    button.disabled = false
  }
}
