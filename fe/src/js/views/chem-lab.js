import { renderMochiPublicTopbar, bindMochiPublicTopbar } from '../components/mochi-public-topbar.js'
import { getStudentTheme } from '../theme.js'
import { escapeHtml as esc } from '../utils/download-helper.js'
import { catalog } from '../lab/catalog.js'
import { ROADMAP_SUBJECTS } from '../data/roadmaps/index.js'
import '../../css/mochi/chem-lab.css'

const groups = {
  electro: () => import('../lab/electro.js'),
  11: () => import('../lab/grade11.js'),
  12: () => import('../lab/grade12.js')
}

export function renderChemLab() {
  return `<div class="m-roadmap chem-lab" data-roadmap-theme="${getStudentTheme()}">
    ${renderMochiPublicTopbar({ active: 'chem-lab' })}
    <main class="cl-main"><p role="status">Đang mở phòng thí nghiệm…</p></main>
  </div>`
}

const paths = {
  flask: 'M8 3h8M10 3v7l-6 9q-1 2 2 2h12q3 0 2-2l-6-9V3M7 15h10',
  vials: 'M3 3h7M4 3v15a2.5 2.5 0 0 0 5 0V3M4 11h5M14 3h7M15 3v15a2.5 2.5 0 0 0 5 0V3M15 14h5',
  bolt: 'M14 2 4 14h7l-1 8 10-12h-7z',
  'angle-right': 'm9 6 6 6-6 6',
  'arrow-left': 'M21 12H3m7-7-7 7 7 7',
  'scale-balanced': 'M12 3v18m-5 0h10M4 6h16M6 6l-4 9q4 4 8 0L6 6m12 0-4 9q4 4 8 0l-4-9'
}
const icon = name => `<svg aria-hidden="true" width="1.15em" height="1.15em" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="${paths[name]}"/></svg>`
function lessons(grade) {
  const subject = ROADMAP_SUBJECTS.find(s => s.id === `hoa-${grade}`)
  const available = new Set(catalog.filter(item => item.grade === grade).map(item => item.lesson))
  return subject?.data.chapters.flatMap(c => c.lessons || []).filter(l => available.has(l.no)) || []
}
const href = id => `#chem-lab?id=${id}`
const compare = `<a class="cl-action" href="${href('compare')}">${icon('scale-balanced')} So sánh pin & điện phân</a>`

function library(main, params) {
  let grade = ['11','12'].includes(params.get('grade')) ? params.get('grade') : ''
  let lesson = Number(params.get('lesson'))
  if (!lessons(grade).some(l => l.no === lesson)) lesson = 0
  main.innerHTML = `
    <section class="cl-hero">
      <div><strong>${icon('flask')} HÓA HỌC 11 · 12</strong>
        <h1>Phòng thí nghiệm ảo</h1>
        <p>Dự đoán hiện tượng, thay đổi điều kiện và kiểm tra kết quả qua ${catalog.length} hoạt động.</p>
        <div class="cl-row"><a href="${href('12-34')}" class="cl-action cl-primary">${icon('bolt')} Khám phá pin Daniell</a>${compare}</div>
      </div>
      <svg viewBox="0 0 280 190" aria-hidden="true" fill="none" stroke-linecap="round" stroke-linejoin="round">
        <ellipse cx="143" cy="171" rx="123" ry="10" fill="#7662bb" opacity=".18"/>
        <g stroke="#403574" stroke-width="5">
          <path d="M19 78H132L122 160Q120 170 110 170H43Q31 170 31 159L24 78" fill="#effaff"/>
          <path d="M152 78H266L256 160Q254 170 244 170H177Q165 170 165 159L158 78" fill="#effaff"/>
          <path d="M63 89V31H217V89"/>
          <rect x="103" y="9" width="73" height="43" rx="12" fill="#504587"/>
          <path d="M52 58h21v90H52z" fill="#a4bad1"/><path d="M207 58h21v90H207z" fill="#ed9367"/>
          <path d="M101 136V84Q101 65 119 65H161Q183 65 183 84V136" stroke="#9883ec" stroke-width="14"/>
        </g>
        <path d="M30 111q28-12 47 0t45 0l-6 47q-1 6-8 6H44q-7 0-7-6z" fill="#4dd6bc" opacity=".8"/>
        <path d="M164 111q28-12 47 0t45 0l-6 47q-1 6-8 6h-64q-7 0-7-6z" fill="#47b8f3" opacity=".8"/>
        <path d="M142 16l-16 18h12l-3 12 18-20h-13z" fill="#ffd465"/>
        <path d="M22 36h18m-9-9v18m213-1h16m-8-8v16" stroke="#ed9e37" stroke-width="5"/>
      </svg>
    </section>
    ${params.has('id') ? '<p role="alert">Không tìm thấy hoạt động. Hãy chọn lại từ danh mục.</p>' : ''}
    <div class="cl-row cl-filters">
      <input type="search" aria-label="Tìm thí nghiệm" placeholder="Tìm tên hoặc mã thí nghiệm…">
      <div class="cl-grades" role="group" aria-label="Lớp">${[['','Tất cả'],['11','Hóa 11'],['12','Hóa 12']].map(([value,text]) =>
        `<button type="button" data-grade="${value}">${text}</button>`).join('')}</div>
      <select aria-label="Bài học"></select>
    </div>
    <p data-count role="status"></p><div class="cl-cards"></div>
    <button type="button" class="cl-more" data-more hidden></button>`
  const numbers = main.querySelector('select')
  const more = main.querySelector('[data-more]')
  const step = matchMedia('(max-width: 720px)').matches ? 12 : 24
  let limit = step
  const input = main.querySelector('input')
  const normalize = str => str.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replaceAll('đ','d')
  function filter() {
    const q = normalize(input.value.trim())
    const items = catalog.filter(x => (!grade || x.grade === grade) && (!lesson || lesson === x.lesson) &&
      normalize(`${x.id} ${x.title} ${x.electro ? 'điện hóa' : ''}`).includes(q))
    main.querySelector('[data-count]').textContent = items.length ? `${items.length} hoạt động` : 'Không có kết quả. Thử đổi lớp, bài hoặc từ khóa.'
    more.hidden = items.length <= limit
    more.textContent = `Xem thêm ${Math.min(step, items.length - limit)} hoạt động`
    main.querySelector('.cl-cards').innerHTML = items.slice(0, limit).map(x => `
      <a class="cl-card" href="${href(x.id)}">
        <span class="cl-icon" data-type="${x.electro ? 'electro' : x.grade}">${icon(x.electro ? 'bolt' : x.grade === '11' ? 'flask' : 'vials')}</span>
        <span><small>Hóa ${x.grade} · Bài ${x.lesson} · ${x.id}</small><b>${esc(x.title)}</b></span>
        ${icon('angle-right')}
      </a>`).join('')
  }
  function update() {
    numbers.innerHTML = `<option value="0">${grade ? 'Tất cả bài' : 'Chọn lớp để lọc bài'}</option>` +
      lessons(grade).map(({no,title}) => `<option value="${no}">Bài ${no} – ${esc(title)}</option>`).join('')
    numbers.disabled = !grade
    numbers.value = String(lesson)
    main.querySelectorAll('[data-grade]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.grade === grade)))
    filter()
  }
  main.querySelectorAll('[data-grade]').forEach(btn => {
    btn.onclick = () => { grade = btn.dataset.grade; lesson = 0; limit = step; update() }
  })
  numbers.onchange = () => { lesson = Number(numbers.value); limit = step; filter() }
  input.oninput = () => { limit = step; filter() }
  more.onclick = () => {
    const from = limit
    limit += step
    filter()
    main.querySelectorAll('.cl-card')[from]?.focus({ preventScroll: true })
  }
  update()
}

export async function bindChemLab() {
  const root = document.querySelector('.chem-lab')
  const main = root.querySelector('main')
  bindMochiPublicTopbar(root)
  const params = new URLSearchParams(location.hash.split('?')[1])
  const id = params.get('id')
  const pair = id === 'compare'
  const items = (pair ? ['12-34','12-18'] : [id]).map(key => catalog.find(x => x.id === key))
  if (!items[0]) return library(main,params)
  const item = items[0]
  try {
    const [{ default: records }, { mountExperiment }] = await Promise.all([
      groups[item.electro ? 'electro' : item.grade](), import('../lab/experiment.js')
    ])
    if (!root.isConnected) return
    const next = catalog.filter(x => x.grade === item.grade && x.lesson === item.lesson && x.id !== id)
    main.innerHTML = `
      <div class="cl-row cl-nav"><a href="#chem-lab">${icon('arrow-left')} Phòng thí nghiệm</a>
        ${!pair && item.electro ? compare : ''}</div>
      <h1>${pair ? 'Pin điện và điện phân' : esc(item.title)}</h1>
      ${pair ? '<p>Ở cả hai hệ, anode xảy ra oxi hóa và cathode xảy ra khử. Hãy so sánh dấu hai cực và chiều chuyển hóa năng lượng.</p>' : ''}
      <div class="${pair ? 'cl-pair' : ''}">${items.map(()=>'<section class="cl-experiment"></section>').join('')}</div>
      ${pair ? '' : `<nav class="cl-row cl-nav" aria-label="Cùng bài"><strong>Cùng bài ${item.lesson}</strong>
        ${next.map(x => `<a href="${href(x.id)}">${esc(x.title)}</a>`).join('')}
        <a href="#chem-lab?grade=${item.grade}&lesson=${item.lesson}">Xem danh sách</a></nav>`}`
    const controller = new AbortController()
    window.addEventListener('hashchange', () => controller.abort(), { once: true })
    main.querySelectorAll('.cl-experiment').forEach((panel,i) =>
      mountExperiment(panel,items[i],records[items[i].id],pair,controller.signal))
  } catch (error) {
    console.error('Chem lab:', error)
    if (root.isConnected) main.innerHTML = '<p role="alert">Không mở được mô phỏng. Hãy tải lại trang hoặc <a href="#chem-lab">về danh mục</a>.</p>'
  }
}
