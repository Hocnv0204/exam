import { escapeHtml as esc } from '../utils/download-helper.js'
import { advance, cellPairs, maxCharge } from './electro.js'
import { pin, bath, gases, sample } from './scenes.js'
import { lessons, milestones, stepAt, sourceUrl } from './lessons.js'
import { practicals } from './practicals.js'

const choices = (key, labels) => labels.map((label,i) =>
  `<button data-key="${key}" data-index="${i}" draggable="true" aria-pressed="${i === 0}">${esc(label)}</button>`).join('')

function apparatus(id, samples) {
  if (practicals[id]) return {kind:'sample',duration:16,controls:''}
  if (samples?.[0][3] === 'titrate') return {kind:'sample',duration:12,controls:''}
  if (samples) return {
    kind: 'sample', duration: lessons[id] ? 12 : 8,
    controls: choices('sample',['So sánh', ...samples.map(row => row[0])])
  }
  if (['12-17','12-19','12-40'].includes(id)) return { kind: 'gas', duration: 10, controls: '' }
  if (['12-18','12-37','12-38','12-39'].includes(id)) return {
    kind: 'bath', duration: 400,
    controls: (id === '12-38' ? choices('anode',['Hai bình','Graphite','Đồng']) :
      id === '12-37' ? choices('plating',['Fe ở cực âm','Fe ở cực dương']) : '') +
      `<label>Dòng điện <input type="range" min="0.5" max="5" step="0.5" value="2" data-current> <output>2 A</output></label>
       <label>Thời gian (s) <input data-duration type="number" value="400" min="1" max="400"></label>`
  }
  const simple = ['12-16','12-33'].includes(id)
  return {
    kind: 'pin', duration: 20,
    controls: (id === '12-36' || simple ? choices('pair',simple ? cellPairs.slice(0,2) : cellPairs) : '') +
      (simple ? choices('medium',id === '12-16' ? ['Chanh','Cam','Chuối'] : ['Nước muối','Nước chanh']) +
        '<button data-toggle="reverse">Đảo que đo</button>' : '<button data-toggle="bridge">Tháo cầu muối</button>')
  }
}

function scene(s, samples) {
  if (s.kind === 'sample') {
    const progress = s.time / s.duration
    if (practicals[s.id]) return practicals[s.id](progress)
    const selected = samples[0][3] === 'titrate' ? [samples[1]] : s.sample ? [samples[s.sample-1]] : samples
    return `<div class="cl-samples">${selected.map(row => sample(row,progress,s.reduced ? 0 : s.time,s.id)).join('')}</div>`
  }
  if (s.kind === 'pin') return pin(s)
  if (s.kind === 'gas') return gases(s)
  if (s.plating) return '<p>Vật làm anode sẽ bị oxi hóa thay vì được mạ. Chuyển vật sang cực âm để bắt đầu.</p>'
  const types = s.id === '12-38' ? [[false,true],[false],[true]][s.anode] : [s.id === '12-37']
  return `<div class="cl-baths">${types.map(cu => `<div>${bath(s,cu)}</div>`).join('')}</div>
    <p>Q = ${s.q.toFixed(2)} C · 1 mmol Cu²⁺ ban đầu · hiệu suất 100%</p>`
}

export function mountExperiment(panel,item,record,compare,signal) {
  const { id } = item
  const [goal,question,right,wrong,why,samples] = record
  const { kind, duration, controls } = apparatus(id,samples)
  const answers = Math.random() < 0.5 ? [right,wrong] : [wrong,right]
  const titrate = samples?.[0][3] === 'titrate'
  const lesson = lessons[id]
  const marks = milestones(id)
  const $ = selector => panel.querySelector(selector)
  let state, frame, last, running
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  function reset() {
    cancelAnimationFrame(frame)
    running = false
    state = {
      id, kind, duration, reduced, time: 0, active: 0, q: 0, current: 2, speed: 1,
      sample: 0, medium: 0, anode: 0, plating: 0, pair: cellPairs[0],
      connected: true, bridge: true, reverse: false, done: false, started: false
    }
    panel.innerHTML = `
      <header><small>Hóa ${item.grade} · Bài ${item.lesson} · ${esc(item.source)}
        ${sourceUrl(id) ? ` · <a href="${sourceUrl(id)}" target="_blank" rel="noopener noreferrer">Đối chiếu hoạt động ↗</a>` : ''}</small>
        ${compare ? `<h2>${esc(item.title)}</h2><b>${kind === 'pin' ? 'Hóa năng → điện năng' : 'Điện năng → hóa năng'}</b>` : ''}
        <p>${esc(goal)}</p></header>
      <div class="cl-work">
        <div>
          ${lesson ? `<div class="cl-steps" aria-label="Chọn bước quan sát">${lesson.steps.map(([name],i)=>
            `<button data-step="${i}"><span>${i+1}</span>${esc(name)}</button>`).join('')}</div>` : ''}
          <div class="cl-stage" data-stage></div>
          <progress aria-label="Tiến trình" max="1" value="0"></progress>
          ${lesson ? '<div class="cl-instruction" data-instruction role="status"></div>' : ''}
          <div class="cl-row cl-play">
            <button data-play class="cl-primary">Chạy</button>
            <button data-reset>Làm lại</button>
            <select aria-label="Tốc độ" data-speed>${[1,2,5].map(n => `<option value="${n}">${n}×</option>`).join('')}</select>
            <span data-time></span>
          </div>
          <div class="cl-row cl-options">${controls}
            ${kind !== 'sample' ? '<button data-toggle="connected">Ngắt mạch</button>' : ''}
          </div>
          ${titrate ? '<label>Thể tích trên burette (mL) <input type="range" min="0" max="12" value="0" step="0.05" data-volume></label>' : ''}
          <small>${kind === 'bath' ? '1 giây thực = 10 giây mô phỏng ở tốc độ 1×.' :
            titrate ? 'Mẫu mô phỏng có điểm tương đương ở 10,00 mL.' : (lesson?.note || 'Mô phỏng định tính · thời gian và màu sắc minh họa.')}
            ${panelHint(controls)}</small>
        </div>
        <aside>
          <h2>Dự đoán</h2><p>${esc(question)}</p>
          ${answers.map((a,i) => `<button data-answer="${i}">${esc(a)}</button>`).join('')}
          <p role="status" data-feedback></p>
          <details><summary>Giải thích hiện tượng</summary><p>${esc(why)}</p>
            ${(lesson?.equations || []).map(eq=>`<p class="cl-equation">${esc(eq)}</p>`).join('')}</details>
        </aside>
      </div>`
    draw()
  }

  function panelHint(html) {
    return html.includes('draggable') ? ' Chọn hoặc kéo một thẻ vào vùng mô phỏng.' : ''
  }
  function draw() {
    const s = state
    s.running = running
    $('[data-stage]').innerHTML = scene(s,samples)
    $('progress').value = s.time / s.duration
    if (lesson) {
      const index = stepAt(id,s.time/s.duration)
      if (s.step !== index) {
        s.step = index
        panel.querySelectorAll('[data-step]').forEach((btn,i)=>btn.setAttribute('aria-pressed',i===index))
        $('[data-instruction]').textContent = lesson.steps[index][1]
      }
    }
    const play = $('[data-play]')
    play.textContent = s.done ? 'Chạy lại' : running ? 'Tạm dừng' : s.started ? 'Tiếp tục' : 'Chạy'
    play.disabled = !!s.plating
    if (titrate) $('[data-volume]').value = s.time
    $('[data-time]').textContent = titrate ? `${s.time.toFixed(2).replace('.',',')} mL` :
      s.done ? (s.q === maxCharge ? 'Đạt giới hạn điện lượng' : 'Hoàn tất') : `${s.time.toFixed(1)} s`
  }
  function pause() {
    running = false
    cancelAnimationFrame(frame)
    draw()
  }
  function tick(now) {
    if (!panel.isConnected || signal.aborted || !running) return
    if (now-last >= (reduced ? 500 : 65)) {
      integrate(now)
      draw()
    }
    if (running) frame = requestAnimationFrame(tick)
  }
  // Chốt điện lượng trước mỗi thay đổi, kể cả giữa hai khung hình.
  function integrate(now = performance.now()) {
    if (!running || now <= last) return
    const before = state.time
    advance(state,(now-last)/1000 * state.speed * (kind === 'bath' ? 10 : 1))
    last = now
    // Không để tua nhanh làm học sinh bỏ qua giọt đầu tiên cho màu bền.
    if (titrate && before < 10.05 && state.time >= 10.05) {
      state.time = 10.05
      state.done = false
      running = false
    }
    if (state.done) running = false
  }
  function rewind() {
    Object.assign(state,{time:0,active:0,q:0,done:false,started:false})
    pause()
  }
  function choose(button) {
    const { key,index } = button.dataset
    panel.querySelectorAll(`[data-key="${key}"]`).forEach(b => b.setAttribute('aria-pressed',b === button))
    state[key] = key === 'pair' ? cellPairs[index] : Number(index)
    if (key === 'anode' || key === 'sample') draw()
    else rewind()
  }
  reset()
  panel.onclick = event => {
    const button = event.target.closest('button')
    if (!button) return
    const d = button.dataset
    if ('reset' in d) reset()
    else if ('step' in d) {
      state.time = marks[Number(d.step)] * duration
      state.started = state.time > 0
      state.done = state.time === duration
      pause()
    }
    else if ('answer' in d) {
      const correct = answers[d.answer] === right
      panel.querySelectorAll('[data-answer]').forEach(b => b.setAttribute('aria-pressed',b === button))
      $('[data-feedback]').textContent = correct ? 'Chính xác! ' + why : 'Chưa đúng. Hãy quan sát lại hoặc mở phần giải thích.'
      $('[data-feedback]').className = correct ? 'cl-ok' : 'cl-warn'
    } else if ('play' in d) {
      if (running) { integrate(); return pause() }
      if (state.done) rewind()
      state.started = running = true
      last = performance.now()
      draw()
      frame = requestAnimationFrame(tick)
    } else if (d.key) choose(button)
    else if (d.toggle) {
      integrate()
      const value = state[d.toggle] = !state[d.toggle]
      if (d.toggle === 'connected') button.textContent = value ? 'Ngắt mạch' : 'Đóng mạch'
      if (d.toggle === 'bridge') button.textContent = value ? 'Tháo cầu muối' : 'Lắp cầu muối'
      if (d.toggle === 'reverse') button.setAttribute('aria-pressed',value)
      draw()
    }
  }
  panel.oninput = ({target}) => {
    integrate()
    if (target.matches('[data-current]')) {
      state.current = Number(target.value)
      $('output').textContent = `${state.current} A`
      draw()
    } else if (target.matches('[data-speed]')) state.speed = Number(target.value)
    else if (target.matches('[data-volume]')) {
      state.time = Number(target.value)
      state.started = true
      state.done = state.time === state.duration
      pause()
    }
  }
  panel.onchange = ({target}) => {
    if (!target.matches('[data-duration]')) return
    state.duration = Math.max(1, Math.min(400,Number(target.value) || duration))
    target.value = state.duration
    rewind()
  }
  let dragged
  panel.ondragstart = e => {
    dragged = e.target.closest('[data-key]')
    if (dragged) e.dataTransfer.setData('text/plain',dragged.textContent)
  }
  panel.ondragover = e => { if (dragged && e.target.closest('[data-stage]')) e.preventDefault() }
  panel.ondrop = e => {
    if (dragged && e.target.closest('[data-stage]')) {
      e.preventDefault()
      choose(dragged)
    }
  }
  panel.ondragend = () => { dragged = null }
  document.addEventListener('visibilitychange', () => { if (document.hidden && running) pause() }, {signal})
  signal.addEventListener('abort', () => cancelAnimationFrame(frame))
}
