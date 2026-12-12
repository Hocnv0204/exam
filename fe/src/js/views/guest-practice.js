import { api } from '../api.js'
import { renderMath, renderMarkdown } from '../utils/exam-parser.js'
import { safeImage } from '../utils/homework-markdown-preview.js'
import { escapeHtml } from '../utils/download-helper.js'

const esc = v => escapeHtml(String(v ?? ''))
const keys = ['a','b','c','d']
function renderQuestion({prompt,type}, index) {
  const name = `q${index}`
  const image = safeImage(prompt.imageUrl)
  const choice = (group,value,label) => `<label><input type="radio" required name="${group}" value="${value}">${label}</label>`
  let controls
  if (type === 'TRUE_FALSE') {
    const statements = prompt.statements.length ? prompt.statements : prompt.options
    controls = keys.map((k,i)=>`<div class="gp-statement"><div>${k}) ${renderMarkdown(statements[i]?.text)}</div>
      ${choice(name+k,'1','Đúng')}${choice(name+k,'0','Sai')}</div>`).join('')
  } else if (type === 'MULTIPLE_CHOICE') {
    controls = (prompt.options.length ? prompt.options : Array(4).fill({})).map((o,i)=>{
      const k = /^[A-D]$/i.test(o.id) ? o.id.toUpperCase() : 'ABCD'[i]
      return choice(name,k,`<b>${k}.</b><span>${renderMarkdown(o.text)}</span>`)
    }).join('')
  } else controls = `<input required maxlength="250" pattern=".*\\S.*" name="${name}" placeholder="Nhập câu trả lời" aria-label="Trả lời câu ${index+1}">`
  return `<fieldset><legend>Câu ${index+1}</legend><div>${renderMarkdown(prompt.text)}</div>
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

export function showPractice(body,data,options,signal,record,start) {
  body.innerHTML = `<h3>${esc(data.title)}</h3><p>${data.questions.length} câu tự chấm · Không trừ lượt thi · Nộp trước ${new Date(data.ticket.expiresAt).toLocaleTimeString('vi-VN')}</p>
    <section aria-live="polite"></section>
    <form>${data.questions.map(renderQuestion).join('')}
      <p role="alert"></p><button class="gp-primary" type="submit">Chấm bài</button></form>`
  renderMath(body)
  const form = body.querySelector('form')
  const submit = form.querySelector('button')
  form.onsubmit = async e => {
    e.preventDefault()
    if (submit.disabled || signal.aborted) return
    const fields = new FormData(form)
    const answers = data.questions.map((q,i)=>q.type==='TRUE_FALSE'
      ? Object.fromEntries(keys.map(k=>[k,fields.get(`q${i}${k}`)==='1'])) : fields.get(`q${i}`))
    submit.disabled = true
    const groups = [...form.querySelectorAll('fieldset')]
    groups.forEach(group=>{group.disabled = true})
    form.querySelector('[role=alert]').textContent = 'Đang chấm…'
    let result
    try {
      result = await api.guestAction('submit-practice',{...options,ticket:data.ticket,answers},{signal,silent:true})
    } catch (err) {
      form.querySelector('[role=alert]').textContent = err.message
      groups.forEach(group=>{group.disabled = false})
      submit.disabled = false
      return
    }
    if (signal.aborted || !body.isConnected) return
    await record(result)
    form.querySelector('[role=alert]').remove()
    submit.remove()
    const section = body.querySelector('section')
    const wrong = result.feedback.filter(f=>!f.correct)
    section.innerHTML = `<h2>${esc(result.score)}/10 · Đúng ${groups.length-wrong.length}/${groups.length} câu</h2>
      <div class="gp-actions"><button class="gp-primary" data-again>Làm lại</button>
      ${wrong.length && options.mode==='exam' ? '<button data-wrong>Luyện câu sai</button>' : ''}
      <button data-card>Tải ảnh kết quả</button></div>`
    section.querySelector('[data-again]').onclick = ()=>start(options)
    section.querySelector('[data-wrong]')?.addEventListener('click',()=>start({...options,ids:wrong.map(f=>f.id)}))
    section.querySelector('[data-card]').onclick = ()=>saveCard(result)
    result.feedback.forEach((f,i)=>{
      const area = groups[i].querySelector('.gp-feedback')
      area.innerHTML = `<strong>${f.correct?'✓ Chính xác':'✗ Chưa đúng'}</strong>
        ${f.answer != null ? `<div>Đáp án: ${esc(solution(f.answer))}</div>` : ''}
        ${f.explanation ? renderMarkdown(f.explanation) : ''}`
      renderMath(area)
    })
    body.closest('dialog').scrollTop = 0
  }
}
