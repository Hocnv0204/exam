import { api } from '../api.js'
import { escapeHtml } from '../utils/curriculum-search.js'
import { renderMarkdown, renderMath } from '../utils/exam-parser.js'

const letters = ['A', 'B', 'C', 'D']
const esc = value => escapeHtml(String(value ?? ''))
const markdown = text => renderMarkdown(text || '', { escapeMath: escapeHtml })
const day = value => String(value).split('-').reverse().join('/')
const error = (message, retry) => `<div class="ap-empty-state" role="alert">${esc(message)} <button type="button" class="ap-inline-link ap-review-retry" ${retry}>Thử lại</button></div>`

export function renderReviewSessions({ items = [], more }) {
  if (!items.length) return '<div class="ap-empty-state">Học sinh chưa làm bài ôn lỗi sai nào trong khoảng này.</div>'
  return `${more ? '<p class="ap-muted-note">Chỉ hiện 200 bài gần nhất. Thu hẹp khoảng ngày để xem các bài cũ hơn.</p>' : ''}
    ${items.map((s, i) => {
      const finished = s.done === s.total
      const wrong = s.done - s.correct
      return `<details class="ap-review" data-review="${i}">
        <summary><span class="ap-review-name"><strong>${esc(s.subject)}</strong><small>${esc(day(s.day))}</small></span>
          <span class="ap-review-score">Đúng <b>${Number(s.correct)}/${Number(s.done)}</b>${wrong ? ` · ${wrong} sai` : ''}${s.exhausted ? ` · ${Number(s.exhausted)} hết lượt` : ''}</span>
          <span class="ap-badge ${finished ? 'is-ok' : 'is-warn'}">${finished ? 'Đã xong' : `Chưa xong ${Number(s.done)}/${Number(s.total)}`}</span></summary>
        <div class="ap-review-body"></div>
      </details>`
    }).join('')}`
}

export function renderReviewQuestions(items = []) {
  return `<ol class="ap-review-questions">${items.map(q => {
    const tf = q.type === 'TRUE_FALSE'
    const answered = q.correct !== null && q.correct !== undefined
    const image = /^https:\/\/[^\s]+$/i.test(q.imageUrl || '') ? `<img src="${esc(q.imageUrl)}" alt="Hình minh họa câu hỏi" loading="lazy">` : ''
    const mark = v => v === true ? 'Đúng' : v === false ? 'Sai' : '—'
    const choices = letters.filter(k => q.choices?.[k] != null).map(k => {
      const picked = tf ? answered : q.value === k
      const right = tf ? q.value?.[k] === q.key?.[k] : q.key === k
      const note = tf
        ? `${answered ? `Chọn ${mark(q.value?.[k])} · ` : ''}Đáp án ${mark(q.key?.[k])}`
        : [picked && 'Học sinh chọn', right && 'Đáp án'].filter(Boolean).join(' · ')
      const tone = !answered && tf ? '' : right ? 'is-right' : picked ? 'is-wrong' : ''
      return `<li class="${tone}"><span><b>${tf ? k.toLowerCase() : k}.</b> ${markdown(q.choices[k])}</span>${note ? `<small>${note}</small>` : ''}</li>`
    }).join('')
    return `<li><div class="ap-review-head"><span class="ap-badge ${!answered ? 'is-neutral' : q.correct ? 'is-ok' : 'is-danger'}">${!answered ? 'Chưa làm' : q.correct ? 'Đúng' : 'Sai'}</span>
        <small>Lần ôn ${Number(q.attempt)}/5</small></div>
      ${q.text ? `<div>${markdown(q.text)}</div>${image}` : '<p class="ap-muted-note">Câu hỏi gốc đã bị xóa.</p>'}
      ${choices ? `<ul>${choices}</ul>` : ''}</li>`
  }).join('')}</ol>`
}

export async function loadReviewHistory(root, { studentId, from, to, signal }) {
  const count = document.getElementById('detail-reviews-count')
  if (count) count.textContent = ''
  root.innerHTML = '<div class="ap-empty-state" role="status">Đang tải bài ôn lỗi sai…</div>'
  let data
  try {
    data = await api.dailyMistakeReview({ action: 'history', studentId, from, to }, signal)
  } catch (err) {
    if (signal.aborted) return
    root.innerHTML = error('Không thể tải bài ôn lỗi sai.', 'data-review-reload')
    root.querySelector('[data-review-reload]').onclick = () => loadReviewHistory(root, { studentId, from, to, signal })
    return
  }
  if (signal.aborted) return
  root.innerHTML = renderReviewSessions(data)
  if (count) count.textContent = data.items.length ? `· ${data.items.length} bài` : ''
  root.querySelectorAll('.ap-review').forEach(row => {
    const session = data.items[row.dataset.review]
    const body = row.querySelector('.ap-review-body')
    let state = ''
    async function open() {
      if (!row.open || state) return
      state = 'loading'
      body.innerHTML = '<p class="ap-muted-note" role="status">Đang tải câu hỏi…</p>'
      try {
        const { items } = await api.dailyMistakeReview({ action: 'detail', studentId, day: session.day, subject: session.subject }, signal)
        if (signal.aborted) return
        body.innerHTML = renderReviewQuestions(items)
        renderMath(body)
        state = 'done'
      } catch (err) {
        if (signal.aborted) return
        state = ''
        body.innerHTML = error('Không thể tải câu hỏi.', 'data-detail-reload')
        body.querySelector('[data-detail-reload]').onclick = open
      }
    }
    row.addEventListener('toggle', open)
  })
}
