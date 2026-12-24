import { api } from '../../api.js'
import { escapeHtml as esc, normalizeSearchText as fold } from '../../utils/curriculum-search.js'
import { button, icon, loading, message, number, segmented } from './ui.js'
import { bars, bucketLabel, card, examHref, meter, metric, PERIODS, PERIOD_TEXT, when } from './stats.js'

if (typeof document !== 'undefined' && document.head) import('../../../css/admin-pro/pages/guest-site-overview.css')

const quiet = { silent: true }
const count = (node, key) => Number(node?.counts?.[key]) || 0
const blank = node => !count(node, 'documents') && !count(node, 'exams')
const link = params => `#admin-guest-portal?${new URLSearchParams(params)}`

const PAGES = { library: 'Thư viện', intro: 'Giới thiệu', exams: 'Phòng thi', roadmap: 'Lộ trình', trial: 'Học thử', lab: 'Thí nghiệm ảo', results: 'Kết quả' }

/** Tên ngắn cho ô độ phủ. Chương thường đánh số theo thứ tự, bỏ qua các mục kiểm tra và ôn tập. */
export function shortNames(chapters = []) {
  let n = 0
  return chapters.map(ch => {
    const name = fold(ch.name)
    const term = /^(giua|cuoi) k[iy] (ii|i|2|1)\b/.exec(name)
    if (term) return `${term[1] === 'giua' ? 'GK' : 'CK'} ${/^(ii|2)$/.test(term[2]) ? 'II' : 'I'}`
    if (/thi thu/.test(name)) return 'Thi thử'
    if (/^on tap/.test(name)) return /khong gian/.test(name) ? 'Ôn HHKG' : /lop 11/.test(name) ? 'Ôn 11' : 'Ôn tập'
    if (/^ngan hang/.test(name)) return 'Ngân hàng'
    if (/^(review|hsg)$/.test(name)) return ch.name
    return `Ch. ${++n}`
  })
}

const partName = name => (/toan/.test(fold(name)) ? 'Toán' : /hoa/.test(fold(name)) ? 'Hóa' : name)

export const levelOf = node => {
  const docs = count(node, 'documents')
  if (!docs) return count(node, 'exams') ? 'exams' : 'blank'
  return docs < 10 ? 'some' : docs < 25 ? 'good' : 'full'
}

/** Các mục còn trống. Số trên màn hình luôn là độ dài của đúng danh sách mở ra. */
export function findGaps(places = []) {
  const classes = places.filter(p => p.kind !== 'track')
  const chapters = classes.flatMap(place => place.chapters.map(chapter => ({ place, chapter })))
  return {
    lessons: chapters.flatMap(({ place, chapter }) => (chapter.lessons || []).filter(blank).map(lesson => ({ place, chapter, lesson }))),
    lessonTotal: chapters.reduce((n, { chapter }) => n + (chapter.lessons?.length || 0), 0),
    chapters: chapters.filter(({ chapter }) => blank(chapter)),
    tracks: places.filter(p => p.kind === 'track' && blank(p)).map(place => ({ place }))
  }
}

const listed = names => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} và ${names.at(-1)}`)

export function todoItems(places, issues = {}) {
  const gaps = findGaps(places)
  const perClass = new Map()
  for (const { place } of gaps.chapters) perClass.set(place.name, (perClass.get(place.name) || 0) + 1)
  return [
    { n: Number(issues.unassignedDocuments) || 0, title: 'tài liệu chưa gắn bài học', text: 'Khách lọc theo bài sẽ không thấy các tệp này.',
      label: 'Gắn theo lô', href: link({ tab: 'documents', unassigned: 'true' }) },
    { n: gaps.lessons.length, title: 'bài học chưa có tài liệu và đề', text: `Trong tổng số ${number(gaps.lessonTotal)} bài.`, label: 'Xem bài trống', act: 'gaps', value: 'lessons' },
    { n: gaps.tracks.length, title: 'kì thi riêng chưa có nội dung', text: `${listed(gaps.tracks.map(g => g.place.name))}.`, label: 'Bổ sung', act: 'gaps', value: 'tracks' },
    { n: Number(issues.duplicateExams) || 0, title: 'đề trùng tên với đề khác', text: 'Khách khó phân biệt khi chọn đề.',
      label: 'Đổi tên', href: link({ tab: 'exams', duplicate: 'true' }) },
    { n: gaps.chapters.length, title: 'chương hoàn toàn trống', text: `${listed([...perClass].map(([name, n]) => `${number(n)} chương ${name}`))}.`, label: 'Bổ sung', act: 'gaps', value: 'chapters' }
  ].filter(it => it.n > 0)
}

export function todoHtml(items) {
  if (!items.length) return `<p class="gsi-empty">${icon('circle-check')} Không có việc nào cần xử lý.</p>`
  return `<ul class="gso-todo">${items.map(it => `<li><b>${number(it.n)}</b><div><strong>${esc(it.title)}</strong><p>${esc(it.text)}</p></div>
    ${button({ label: it.label, href: it.href, act: it.act, attrs: { 'aria-label': `${it.label}: ${number(it.n)} ${it.title}`, 'data-value': it.value } })}</li>`).join('')}</ul>`
}

function cell(place, chapter, label) {
  const docs = count(chapter, 'documents')
  const exams = count(chapter, 'openExams')
  const level = levelOf(chapter)
  const href = link({ tab: level === 'exams' ? 'exams' : 'documents', classId: place.id, chapterId: chapter.id })
  const hidden = chapter.hidden ? ', đang ẩn' : ''
  return `<li><span aria-hidden="true">${esc(label)}</span><a class="gso-cell is-${level}" href="${esc(href)}" title="${esc(chapter.name + hidden)}"
    aria-label="${esc(`${place.name}, ${chapter.name}: ${number(docs)} tài liệu, ${number(exams)} đề đang mở${hidden}`)}"><b>${number(docs)}</b><small>${number(exams)} đề</small></a></li>`
}

export function coverageHtml(places) {
  const classes = places.filter(p => p.kind !== 'track')
  const tracks = places.filter(p => p.kind === 'track')
  return `${classes.map(place => {
    const names = shortNames(place.chapters)
    return `<div class="gso-row"><div class="gso-row-name"><h3>${esc(place.name)}</h3><p>${number(count(place, 'documents'))} tài liệu</p><p>${number(count(place, 'openExams'))} đề</p></div>
      <ul class="gso-cells">${place.chapters.map((ch, i) => cell(place, ch, names[i])).join('')}</ul></div>`
  }).join('')}
  ${tracks.length ? `<h3 class="gso-tracks-title">Kì thi riêng</h3><div class="gso-tracks">${tracks.map(place => {
    const parts = place.chapters.filter(ch => !ch.hidden || !blank(ch))
    return `<article><h4>${esc(place.name)}</h4><p>${esc(place.fullName)}${place.visible ? '' : ' (đang ẩn)'}</p>
      ${parts.length ? `<ul class="gso-cells">${parts.map(ch => cell(place, ch, partName(ch.name))).join('')}</ul>`
        : `<a class="gsi-link" href="${esc(link({ tab: 'catalog', kind: 'track', classId: place.id }))}">Thêm phần thi</a>`}</article>`
  }).join('')}</div>` : ''}`
}

const LEGEND = [['blank', 'Trống'], ['exams', 'Chỉ có đề'], ['some', '1–9 tài liệu'], ['good', '10–24'], ['full', 'Từ 25']]

export function activityHtml(data) {
  const t = data.totals
  const period = data.period
  const unit = data.bucketUnit
  const items = (data.buckets || []).map((b, i, all) => {
    const { short, long } = bucketLabel(b.start, unit)
    const last = i === all.length - 1
    return { value: b.visits, label: last && unit === 'day' ? 'Hôm nay' : short, long: last && unit === 'day' ? 'Hôm nay' : long }
  })
  const every = items.length > 24 ? 5 : items.length > 12 ? 3 : 1
  return `<div class="gsi-metrics">
    ${metric({ label: 'Truy cập', value: t.visits, note: 'phiên mới' })}
    ${metric({ label: 'Tải PDF', value: t.downloads, note: 'không gồm xem trước' })}
    ${metric({ label: 'Luyện tập', value: t.practices, note: 'lượt đã chấm' })}
    ${metric({ label: 'Bài nộp', value: t.submissions, note: `trên ${number(t.examStarts)} lượt vào thi`, href: link({ tab: 'results', period }) })}
    ${metric({ label: 'Tài khoản', value: t.guestAccounts, note: 'kể cả đã khóa', href: link({ tab: 'accounts' }) })}
  </div>
  <h3 class="gsi-sub">Lượt truy cập theo ${{ hour: 'giờ', week: 'tuần' }[unit] || 'ngày'}</h3>
  ${t.visits ? bars(items, { label: 'Lượt truy cập', every }) : '<p class="gsi-empty">Chưa có lượt truy cập nào trong kỳ này.</p>'}
  <p class="gsi-note">Truy cập, tải PDF, vào thi và luyện tập đo từ ${esc(when(data.trackedSince, { time: false }))}.${
    period === 'all' && data.legacyDownloads ? ` Trước đó có ${number(data.legacyDownloads)} lượt tải, tính riêng.` : ''}</p>`
}

export function pagesHtml(data) {
  const rows = data.pages.filter(p => PAGES[p.page]).sort((a, b) => b.visits - a.visits)
  const max = Math.max(...rows.map(r => r.visits), 0)
  if (!max) return '<p class="gsi-empty">Chưa có lượt xem trang nào trong kỳ này.</p>'
  return `<ul class="gso-pages">${rows.map(r => `<li><span>${PAGES[r.page]}</span>${meter(r.visits / max * 100)}<b>${number(r.visits)}</b></li>`).join('')}</ul>`
}

export function topHtml(items, hrefOf, emptyText) {
  if (!items.length) return `<p class="gsi-empty">${esc(emptyText)}</p>`
  return `<ol class="gso-top">${items.map(it => `<li><a href="${esc(hrefOf(it))}">${esc(it.title)}</a><b>${number(it.count)}</b></li>`).join('')}</ol>`
}

export async function mount(ctx) {
  const read = ctx.params.get('period')
  let period = PERIODS.some(([id]) => id === read) ? read : '7d'
  let request = null
  let places = []

  const retry = (error, act) => `<div class="gsi-failed" role="alert"><p>${esc(message(error))}</p>${button({ label: 'Thử lại', icon: 'rotate-right', act })}</div>`

  function drawHead(subtitle = 'Hoạt động của khách, việc cần xử lý và độ phủ nội dung.') {
    ctx.setHead({
      title: 'Tổng quan site khách',
      subtitle,
      actions: segmented(PERIODS.map(([value, label]) => ({ value, label, active: value === period })), { label: 'Kỳ thống kê' })
        + button({ label: 'Xem như khách', icon: 'arrow-up-right-from-square', href: '#gioi-thieu', attrs: { target: '_blank', rel: 'noopener' } })
        + button({ label: 'Tải PDF lên', icon: 'upload', kind: 'primary', href: link({ tab: 'documents', view: 'upload' }) })
    })
  }

  let subtitle
  drawHead()
  ctx.body.innerHTML = `<div class="gso-grid is-top"><div data-activity></div><div data-todo></div></div><div data-coverage></div><div class="gso-grid is-three" data-tops></div>`
  const $ = selector => ctx.body.querySelector(selector)

  async function loadActivity() {
    request?.abort()
    const mine = new AbortController()
    request = mine
    const title = period === 'all' ? 'Hoạt động từ trước đến nay' : `Hoạt động ${PERIOD_TEXT[period]}`
    const frame = body => card({ title, hint: 'Phiên mới tính sau 30 phút không hoạt động.', body })
    const box = $('[data-activity]')
    if (box.innerHTML) box.setAttribute('aria-busy', 'true')
    else box.innerHTML = frame(loading('Đang tải hoạt động…'))
    try {
      const data = await api.guestList('analytics', { admin: true, period }, { ...quiet, signal: mine.signal })
      if (mine.signal.aborted || !ctx.alive()) return
      const hint = period === 'all' ? 'Từ khi bắt đầu đo.' : `Trong ${PERIOD_TEXT[period]}.`
      box.innerHTML = frame(activityHtml(data))
      $('[data-tops]').innerHTML = card({ title: 'Khách vào trang nào', hint: 'Mỗi trang tính một lần trong phiên.', body: pagesHtml(data) })
        + card({ title: 'Tài liệu tải nhiều', hint, body: topHtml(data.topDocuments, it => link({ tab: 'documents', q: it.title }), 'Chưa có lượt tải nào trong kỳ này.') })
        + card({ title: 'Đề được nộp nhiều', hint, body: topHtml(data.topExams, it => examHref(it.id), 'Chưa có bài nộp nào trong kỳ này.') })
    } catch (error) {
      if (mine.signal.aborted || !ctx.alive()) return
      box.innerHTML = frame(retry(error, 'retry-activity'))
      $('[data-tops]').innerHTML = ''
    } finally {
      if (request === mine) box.removeAttribute('aria-busy')
    }
  }

  async function loadCatalog(force = false) {
    const todo = body => card({ title: 'Cần xử lý', hint: 'Lỗi nội dung khách đang gặp, xếp theo mức ảnh hưởng.', body })
    const cover = body => card({ title: 'Độ phủ nội dung', hint: 'Số lớn là tài liệu, số nhỏ là đề đang mở. Bấm một ô để mở chương đó.', cls: 'gso-coverage', body,
      aside: `<ul class="gso-legend">${LEGEND.map(([id, text]) => `<li><i class="gso-cell is-${id}"></i>${text}</li>`).join('')}</ul>` })
    $('[data-todo]').innerHTML = todo(loading('Đang tải…'))
    $('[data-coverage]').innerHTML = cover(loading('Đang tải mục lục…'))
    try {
      const { issues } = await ctx.catalog({ force })
      places = await ctx.places()
      if (!ctx.alive()) return
      const open = places.filter(p => p.visible).flatMap(p => p.chapters).filter(ch => !ch.hidden)
      const total = key => number(open.reduce((n, ch) => n + count(ch, key), 0))
      subtitle = `${total('liveDocuments')} tài liệu và ${total('openExams')} đề đang mở cho Toán, Hóa lớp 11, 12 và các kì thi riêng.`
      drawHead(subtitle)
      $('[data-todo]').innerHTML = todo(todoHtml(todoItems(places, issues)))
      $('[data-coverage]').innerHTML = cover(coverageHtml(places))
    } catch (error) {
      if (!ctx.alive()) return
      $('[data-todo]').innerHTML = todo(retry(error, 'retry-catalog'))
      $('[data-coverage]').innerHTML = ''
    }
  }

  function openGaps(kind) {
    const gaps = findGaps(places)[kind]
    const title = { lessons: 'Bài học chưa có tài liệu và đề', chapters: 'Chương hoàn toàn trống', tracks: 'Kì thi riêng chưa có nội dung' }[kind]
    const groups = Map.groupBy ? Map.groupBy(gaps, g => g.place) : gaps.reduce((m, g) => m.set(g.place, [...(m.get(g.place) || []), g]), new Map())
    const row = ({ place, chapter, lesson }) => {
      const href = kind === 'tracks' ? link({ tab: 'catalog', kind: 'track', classId: place.id })
        : link({ tab: 'documents', classId: place.id, chapterId: chapter.id, ...(lesson && { lessonId: lesson.id }) })
      return `<li><a href="${esc(href)}"><span><strong>${esc((lesson || chapter || place).name)}</strong><small>${esc(lesson ? chapter.name : chapter ? place.name : place.fullName)}</small></span>${icon('chevron-right')}</a></li>`
    }
    const dialog = ctx.dialog({
      title: `${title} (${number(gaps.length)})`,
      body: `<div class="gso-gaps">${[...groups].map(([place, list]) => `${kind === 'tracks' ? '' : `<h3>${esc(place.name)} (${number(list.length)})</h3>`}<ul>${list.map(row).join('')}</ul>`).join('')}</div>`,
      submitLabel: 'Đóng'
    })
    dialog?.querySelector('[data-dialog-cancel]')?.remove()
  }

  ctx.head.addEventListener('click', event => {
    const next = event.target.closest('[data-seg]')?.dataset.seg
    if (!next || next === period) return
    period = next
    ctx.updateParams({ period: period === '7d' ? '' : period })
    drawHead(subtitle)
    ctx.head.querySelector(`[data-seg="${period}"]`)?.focus({ preventScroll: true })
    void loadActivity()
  }, { signal: ctx.signal })
  ctx.body.addEventListener('click', event => {
    const btn = event.target.closest('[data-act]')
    if (btn?.dataset.act === 'gaps') openGaps(btn.dataset.value)
    if (btn?.dataset.act === 'retry-activity') void loadActivity()
    if (btn?.dataset.act === 'retry-catalog') void loadCatalog(true)
  }, { signal: ctx.signal })

  void loadActivity()
  void loadCatalog()
  return () => request?.abort()
}
