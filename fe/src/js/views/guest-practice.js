import { api } from '../api.js'
import { state } from '../state.js'
import { getStudentTheme } from '../theme.js'
import '../components/mochi-public-topbar.js'
import { learningStore, practiceHash, readPractice, todayVN } from '../utils/guest-learning.js'
import { renderMath, renderMarkdown } from '../utils/exam-parser.js'
import { safeImage } from '../utils/homework-markdown-preview.js'
import { escapeHtml } from '../utils/download-helper.js'

const esc = v => escapeHtml(String(v ?? ''))
const keys = ['a','b','c','d']
const icon = name => `<i class="fa-solid fa-${name}" aria-hidden="true"></i>`
function renderQuestion({prompt,type}, index) {
  const name = `q${index}`
  const image = safeImage(prompt.imageUrl)
  const choice = (group,value,label) => `<label><input type="radio" name="${group}" value="${value}">${label}</label>`
  let controls
  if (type === 'TRUE_FALSE') {
    const statements = prompt.statements.length ? prompt.statements : prompt.options
    controls = keys.map((k,i)=>`<div class="gp-statement" role="radiogroup" aria-label="Mệnh đề ${k}"><div><b>${k})</b> ${renderMarkdown(statements[i]?.text)}</div>
      ${choice(name+k,'1','Đúng')}${choice(name+k,'0','Sai')}</div>`).join('')
  } else if (type === 'MULTIPLE_CHOICE') {
    controls = (prompt.options.length ? prompt.options : Array(4).fill({})).map((o,i)=>{
      const k = /^[A-D]$/i.test(o.id) ? o.id.toUpperCase() : 'ABCD'[i]
      return choice(name,k,`<b>${k}.</b><span>${renderMarkdown(o.text)}</span>`)
    }).join('')
  } else controls = `<input maxlength="250" autocomplete="off" name="${name}" placeholder="Nhập câu trả lời" aria-label="Trả lời câu ${index+1}">`
  return `<fieldset class="gp-q" tabindex="-1"><legend>Câu ${index+1}</legend><div class="gp-q-text">${renderMarkdown(prompt.text)}</div>
    ${image ? `<img src="${image}" alt="Minh họa câu ${index+1}">` : ''}
    ${controls}<div class="gp-feedback"></div></fieldset>`
}

function solution(answer) {
  if (typeof answer !== 'object' || !answer) return String(answer ?? '')
  return keys.map((k,i)=>`${k}) ${[true,'true',1,'1'].includes(answer[k] ?? answer['s'+(i+1)])?'Đúng':'Sai'}`).join(' · ')
}

function saveCard(result) {
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 608
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#4524a2'
  ctx.fillRect(0,0,1080,608)
  ctx.textAlign = 'center'
  ctx.fillStyle = '#fff'
  ctx.font = 'bold 44px sans-serif'
  ctx.fillText('EduPortal  ·  Luyện tập',540,105)
  ctx.font = 'bold 110px sans-serif'
  ctx.fillText(`${result.score} / 10`,540,280)
  ctx.font = '36px sans-serif'
  ctx.fillText(result.title,540,380,990)
  ctx.fillText(`${location.origin}/#guest-exams`,540,520,990)
  const a = document.createElement('a')
  a.download = 'ket-qua-luyen-tap.png'
  a.href = canvas.toDataURL()
  a.click()
}

// Bài đang làm được giữ trong tab để tải lại hoặc quay lại không mất câu trả lời.
// Trình duyệt chặn hoặc hết chỗ lưu thì chỉ giữ trong bộ nhớ.
const memory = new Map()
const drafts = {
  key: options => `gp-practice:${state.user?.id || 'public'}:${options.mode === 'daily' ? todayVN() : ''}:${JSON.stringify(options)}`,
  read(key) {
    let draft = memory.get(key)
    try { draft ||= JSON.parse(sessionStorage.getItem(key)) } catch {}
    return draft?.data?.ticket?.expiresAt > Date.now() ? draft : null
  },
  save(key, draft) {
    memory.set(key, draft)
    try { sessionStorage.setItem(key, JSON.stringify(draft)) } catch {
      try { sessionStorage.removeItem(key) } catch {}
    }
  },
  clear(key) {
    memory.delete(key)
    try { sessionStorage.removeItem(key) } catch {}
  }
}

const backTo = from => from === 'library' ? ['#guest-library', 'Tài liệu'] : ['#guest-exams', 'Phòng thi']
const routeParams = () => new URLSearchParams(window.location.hash.split('?')[1])

export function renderGuestPracticeView() {
  const { options, from } = readPractice(routeParams())
  const [href, label] = backTo(from)
  return `<div class="m-roadmap gp-portal gp-practice" data-roadmap-theme="${getStudentTheme()}">
    <header class="gp-practice-head"><div>
      <a href="${href}" aria-label="Quay lại ${label}">${icon('arrow-left')}<span>${label}</span></a>
      <h1>${options?.mode === 'daily' ? 'Thử thách hôm nay' : 'Luyện tập miễn phí'}</h1>
    </div></header>
    <main class="gp-main" data-practice-body></main>
  </div>`
}

export function bindGuestPracticeEvents() {
  const root = document.querySelector('.gp-practice')
  if (!root) return
  const { options, from } = readPractice(routeParams())
  const body = root.querySelector('[data-practice-body]')
  const session = state.sessionVersion
  const active = () => root.isConnected && session === state.sessionVersion
  const store = learningStore(state.user?.isGuest === true, active)
  let controller
  window.addEventListener('hashchange', () => controller?.abort(), { once: true })

  function fail(text, retry) {
    body.innerHTML = `<div class="gp-panel gp-empty" role="alert"><p>${esc(text)}</p>
      <div class="gp-actions">${retry ? '<button type="button" class="gp-primary" data-retry>Thử lại</button>' : ''}<a class="gp-outline" href="#guest-exams">Đến Phòng thi</a></div></div>`
    body.querySelector('[data-retry]')?.addEventListener('click', () => start())
  }
  async function start(fresh = false) {
    controller?.abort()
    controller = new AbortController()
    const signal = controller.signal
    const key = drafts.key(options)
    if (fresh) drafts.clear(key)
    window.scrollTo(0, 0)
    let draft = drafts.read(key)
    if (!draft) {
      body.innerHTML = `<div class="gp-panel" role="status"><span class="gp-sr">Đang tải câu hỏi…</span>
        ${'<div class="gp-skeleton" aria-hidden="true"><i></i><div><i></i><i></i></div></div>'.repeat(4)}</div>`
      try {
        draft = { data: await api.guestAction('start-practice', options, { signal, silent: true }), answers: {} }
      } catch (err) {
        if (active() && !signal.aborted) fail(err?.message || 'Không thể tải câu hỏi. Hãy thử lại.', true)
        return
      }
      if (!active() || signal.aborted) return
      drafts.save(key, draft)
    }
    showPractice(body, draft, options, signal, {
      save: answers => drafts.save(key, { data: draft.data, answers }),
      record(result) {
        drafts.clear(key)
        if (active()) store.record(result)
      },
      restart: () => start(true),
      redo: ids => { window.location.hash = practiceHash({ ...options, ids }, from) }
    })
  }
  if (!options) return fail('Liên kết luyện tập không hợp lệ. Hãy chọn lại đề.', false)
  return start()
}

function showPractice(body,{data,answers:saved},options,signal,{save,record,restart,redo}) {
  const total = data.questions.length
  const deadline = new Date(data.ticket.expiresAt).toLocaleTimeString('vi-VN', { hour:'2-digit', minute:'2-digit' })
  body.innerHTML = `<div class="gp-practice-grid">
    <div class="gp-practice-main">
      <div class="gp-practice-intro"><h2>${esc(data.title)}</h2><p>${total} câu tự chấm · Không trừ lượt thi · Nộp trước ${deadline}</p></div>
      <section class="gp-result" tabindex="-1" aria-live="polite"></section>
      <form id="gp-practice-form" novalidate>${data.questions.map(renderQuestion).join('')}</form>
    </div>
    <aside class="gp-map" aria-label="Tiến độ làm bài">
      <div class="gp-map-status"><strong data-answered role="status"></strong>
        <button type="button" data-map aria-expanded="false" aria-controls="gp-map-list">${icon('table-cells')} Các câu</button></div>
      <progress max="${total}" value="0" aria-label="Số câu đã trả lời"></progress>
      <ol id="gp-map-list">${data.questions.map((_,i)=>`<li><button type="button" data-jump="${i}">${i+1}</button></li>`).join('')}</ol>
      <p data-message role="alert"></p>
      <button class="gp-primary" type="submit" form="gp-practice-form">Chấm bài</button>
    </aside></div>`
  renderMath(body)
  const form = body.querySelector('form')
  const submit = body.querySelector('[type=submit]')
  const map = body.querySelector('.gp-map')
  const toggle = map.querySelector('[data-map]')
  const message = map.querySelector('[data-message]')
  const jumps = [...map.querySelectorAll('[data-jump]')]
  const groups = [...form.querySelectorAll('fieldset')]
  for (const input of form.querySelectorAll('input')) {
    if (input.type === 'radio') input.checked = saved[input.name] === input.value
    else input.value = saved[input.name] || ''
  }
  const openMap = open => {
    map.classList.toggle('gp-open', open)
    toggle.setAttribute('aria-expanded', String(open))
  }
  const jump = i => {
    openMap(false)
    groups[i].scrollIntoView({ block:'start' })
    groups[i].focus({ preventScroll:true })
  }
  const answered = i => {
    const text = groups[i].querySelector('input:not([type=radio])')
    if (text) return !!text.value.trim()
    const names = new Set([...groups[i].querySelectorAll('input[type=radio]')].map(x=>x.name))
    return groups[i].querySelectorAll('input:checked').length === names.size
  }
  // Trả về vị trí các câu chưa làm xong.
  function track() {
    const missing = []
    jumps.forEach((btn,i)=>{
      const ok = answered(i)
      if (!ok) missing.push(i)
      btn.dataset.state = ok ? 'done' : ''
      btn.setAttribute('aria-label',`Câu ${i+1}, ${ok ? 'đã trả lời' : 'chưa trả lời'}`)
    })
    const text = `Đã trả lời ${total-missing.length}/${total}`
    const label = body.querySelector('[data-answered]')
    if (label.textContent !== text) label.textContent = text
    body.querySelector('progress').value = total-missing.length
    return missing
  }
  form.addEventListener('input',()=>{
    message.textContent = ''
    track()
    save(Object.fromEntries(new FormData(form)))
  })
  toggle.onclick = () => openMap(!map.classList.contains('gp-open'))
  jumps.forEach((btn,i)=>{ btn.onclick = ()=>jump(i) })
  track()
  form.onsubmit = async e => {
    e.preventDefault()
    if (submit.disabled || signal.aborted) return
    const missing = track()
    if (missing.length) {
      message.textContent = `Còn ${missing.length} câu chưa trả lời xong.`
      return jump(missing[0])
    }
    const fields = new FormData(form)
    const answers = data.questions.map((q,i)=>q.type==='TRUE_FALSE'
      ? Object.fromEntries(keys.map(k=>[k,fields.get(`q${i}${k}`)==='1'])) : fields.get(`q${i}`))
    submit.disabled = true
    groups.forEach(group=>{group.disabled = true})
    message.textContent = 'Đang chấm…'
    let result
    try {
      result = await api.guestAction('submit-practice',{...options,ticket:data.ticket,answers},{signal,silent:true})
    } catch (err) {
      if (signal.aborted) return
      message.innerHTML = `${esc(err.message)} <button type="button">Lấy lượt mới</button>`
      message.querySelector('button').onclick = () => {
        if (confirm('Lấy lượt mới sẽ xóa các câu đã trả lời. Tiếp tục?')) restart()
      }
      groups.forEach(group=>{group.disabled = false})
      submit.disabled = false
      return
    }
    let warning = ''
    try { record(result) } catch { warning = 'Đã chấm bài nhưng chưa lưu được kết quả trên máy này.' }
    if (signal.aborted || !body.isConnected) return
    message.textContent = warning
    submit.remove()
    openMap(false)
    const wrong = result.feedback.filter(f=>!f.correct)
    const right = `Đúng ${total-wrong.length}/${total} câu`
    const section = body.querySelector('.gp-result')
    section.innerHTML = `<div class="gp-result-score"><strong>${esc(result.score)}</strong><span>/10</span></div>
      <div><h2>${wrong.length ? right : 'Đúng tất cả!'}</h2><p>${wrong.length ? 'Xem lại các câu đánh dấu sai bên dưới.' : right}</p>
      <div class="gp-actions">${wrong.length && options.mode==='exam' ? '<button type="button" class="gp-primary" data-wrong>Luyện câu sai</button>' : ''}
      <button type="button" class="gp-outline" data-again>Làm lại</button>
      <button type="button" class="gp-outline" data-card>Tải ảnh kết quả</button></div></div>`
    body.querySelector('[data-answered]').textContent = right
    const bar = body.querySelector('progress')
    bar.value = total-wrong.length
    bar.setAttribute('aria-label','Số câu đúng')
    section.querySelector('[data-again]').onclick = restart
    section.querySelector('[data-wrong]')?.addEventListener('click',()=>{
      const ids = wrong.map(f=>f.id)
      // Sai lại đúng các câu vừa luyện thì địa chỉ trang không đổi.
      if (ids.join() === options.ids?.join()) restart()
      else redo(ids)
    })
    section.querySelector('[data-card]').onclick = ()=>saveCard(result)
    result.feedback.forEach((f,i)=>{
      jumps[i].dataset.state = groups[i].dataset.state = f.correct ? 'right' : 'wrong'
      jumps[i].setAttribute('aria-label',`Câu ${i+1}, ${f.correct ? 'đúng' : 'sai'}`)
      const area = groups[i].querySelector('.gp-feedback')
      area.innerHTML = `<strong>${icon(f.correct ? 'check' : 'xmark')} ${f.correct?'Chính xác':'Chưa đúng'}</strong>
        ${f.answer != null ? `<div>Đáp án: ${esc(solution(f.answer))}</div>` : ''}
        ${f.explanation ? renderMarkdown(f.explanation) : ''}`
      renderMath(area)
    })
    window.scrollTo(0,0)
    section.focus({ preventScroll:true })
  }
}
