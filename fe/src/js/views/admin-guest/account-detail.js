import { api } from '../../api.js'
import { escapeHtml as esc } from '../../utils/curriculum-search.js'
import { button, failure, icon, loading, message, number, table } from './ui.js'
import { accountStatus, card, markText, meter, metric, resultRow, when } from './stats.js'
import { lockDialog, resetDialog } from './accounts.js'

const quiet = { silent: true }

/** Số ngày liên tiếp làm thử thách, tính đến hôm nay hoặc hôm qua. days: 'YYYY-MM-DD'. */
export function streakOf(days = [], now = Date.now()) {
  const index = new Set(days.map(day => Date.parse(`${day}T00:00:00Z`) / 86400000))
  let at = Math.floor((now + 7 * 3600000) / 86400000)
  if (!index.has(at)) at--
  let n = 0
  while (index.has(at)) { n++; at-- }
  return n
}

/** Đường điểm thang 10. Chấm và chữ đặt bằng CSS để không bị méo khi co giãn. */
export function trendHtml(trend) {
  if (trend.length < 2) return ''
  const x = i => i / (trend.length - 1) * 100
  const y = mark => 100 - mark * 10
  const last = trend.length - 1
  return `<figure class="gsa-trend" role="img" aria-label="${esc(`Điểm ${trend.length} bài gần nhất: ${trend.map(t => markText(t.mark)).join('; ')}`)}">
    <div class="gsa-trend-plot"><span style="top:0">10</span><span style="top:50%">5</span><span style="top:100%">0</span>
      <div class="gsa-trend-area"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path class="is-grid" d="M0 0H100M0 50H100M0 100H100"/><polyline points="${trend.map((t, i) => `${x(i).toFixed(2)},${y(t.mark).toFixed(2)}`).join(' ')}"/></svg>
      ${trend.map((t, i) => `<i style="left:${x(i).toFixed(2)}%;top:${y(t.mark).toFixed(2)}%" title="${esc(`${t.title}: ${markText(t.mark)}, ${when(t.submittedAt)}`)}">${
        i === 0 || i === last ? `<b class="${t.mark > 8.5 ? 'is-below' : ''}">${markText(t.mark)}</b>` : ''}</i>`).join('')}</div></div>
    <figcaption><span>${esc(when(trend[0].submittedAt, { time: false }))}</span><span>${esc(when(trend[last].submittedAt, { time: false }))}</span></figcaption>
  </figure>`
}

export function lessonsHtml(lessons) {
  if (!lessons.length) return '<p class="gsi-empty">Chưa có câu trả lời nào.</p>'
  const row = l => {
    const percent = Math.round(l.correct / l.total * 100)
    return `<li><span>${esc(l.name || 'Bài học đã xóa')}</span><b>${percent}%</b>${meter(percent, percent < 50 ? 'low' : percent >= 80 ? 'ok' : 'mid')}<small>${number(l.correct)} / ${number(l.total)} câu đúng</small></li>`
  }
  const more = lessons.slice(6)
  return `<ul class="gsa-lessons">${lessons.slice(0, 6).map(row).join('')}</ul>${more.length
    ? `<details class="gsi-more"><summary>Xem thêm ${number(more.length)} bài học</summary><ul class="gsa-lessons">${more.map(row).join('')}</ul></details>` : ''}`
}

const documentsHtml = docs => docs.length
  ? `<ul class="gsa-docs">${docs.map(d => `<li>${icon('file-lines')}<div><strong>${esc(d.title)}</strong><small>${d.page ? `Đọc đến trang ${number(d.page)}, ` : 'Đã mở, '}${esc(when(d.viewedAt, { time: false }))}</small></div></li>`).join('')}</ul>`
  : '<p class="gsi-empty">Chưa đọc tài liệu nào.</p>'

export function detailHtml(data, results, places) {
  const s = data.stats
  const streak = streakOf(data.days)
  const more = `#admin-guest-portal?tab=results&studentId=${encodeURIComponent(data.id)}`
  return `<div class="gsi-split"><div class="gsi-main">
    ${card({ title: 'Điểm qua các bài đã nộp', hint: 'Thang 10, theo thứ tự nộp.', body: `<div class="gsi-metrics is-three">
      ${metric({ label: 'Bài đã nộp', value: s.submissions, note: s.submissions ? `${number(s.exams)} đề khác nhau` : 'chưa làm đề nào' })}
      ${metric({ label: 'Điểm trung bình', value: markText(s.average), note: s.best == null ? 'thang 10' : `cao nhất ${markText(s.best)}` })}
      ${metric({ label: 'Lượt luyện', value: s.practices, note: streak ? `chuỗi luyện ${number(streak)} ngày` : 'không tính vào điểm' })}</div>${trendHtml(data.trend)}` })}
    <section class="gsi-panel" aria-label="Bài đã nộp"><header class="gsi-card-head is-inset"><div><h2>Bài đã nộp</h2></div>${results.total > results.items.length ? `<a class="gsi-link" href="${esc(more)}">Xem tất cả ${number(results.total)} bài ${icon('chevron-right')}</a>` : ''}</header>
      ${results.items.length ? table({ caption: 'Bài đã nộp', minWidth: 560,
        columns: [{ label: 'Đề thi' }, { label: 'Điểm / 10', width: '156px' }, { label: 'Nộp lúc', width: '126px' }, { label: 'Thao tác', srOnly: true, width: '140px', align: 'right' }],
        rows: results.items.map(it => ({ cells: resultRow(it, places, { showPerson: false, showCounts: false }) })) }) : '<p class="gsi-empty is-inset">Chưa nộp bài thi nào.</p>'}</section>
  </div><div class="gsi-side">
    ${card({ title: 'Tài khoản', body: `<dl class="gsa-facts"><dt>Tên đăng nhập</dt><dd>${esc(data.username)}</dd><dt>Trạng thái</dt><dd>${accountStatus(data)}</dd>
      <dt>Ngày tạo</dt><dd>${esc(when(data.createdAt, { time: false }))}</dd><dt>Hoạt động cuối</dt><dd>${esc(when(data.lastActiveAt))}</dd></dl>
      <div class="gsa-stack">${button({ label: 'Đặt lại mật khẩu', icon: 'key', act: 'reset' })}${data.isLocked
        ? button({ label: 'Mở khóa tài khoản', icon: 'lock-open', kind: 'primary', act: 'lock' }) : button({ label: 'Khóa tài khoản', icon: 'lock', kind: 'danger', act: 'lock' })}</div>` })}
    ${card({ title: 'Tỉ lệ đúng theo bài học', hint: 'Gộp bài thi và lượt luyện, thấp nhất trước.', body: lessonsHtml(data.lessons) })}
    ${card({ title: 'Tài liệu đã đọc', body: documentsHtml(data.documents) })}
  </div></div>`
}

export async function mount(ctx) {
  const id = ctx.params.get('id') || ''
  const back = { label: 'Tài khoản khách', href: ctx.listHref() }
  let data = null
  ctx.setHead({ title: 'Hồ sơ khách', back })

  async function load() {
    if (!data) ctx.body.innerHTML = loading('Đang tải hồ sơ khách…')
    try {
      const [detail, results, places] = await Promise.all([
        api.guestList('account-detail', { id, admin: true }, { ...quiet, signal: ctx.signal }),
        api.guestList('results', { studentId: id, admin: true, limit: 10 }, { ...quiet, signal: ctx.signal }),
        ctx.places()
      ])
      if (!ctx.alive()) return
      data = detail
      ctx.setHead({ title: data.fullName, subtitle: 'Kết quả, điểm yếu và tài liệu đã đọc.', back })
      ctx.body.innerHTML = detailHtml(data, results, places)
    } catch (error) {
      if (!ctx.alive()) return
      ctx.body.innerHTML = failure({ title: 'Không mở được hồ sơ', text: [400, 404].includes(error?.status) ? 'Tài khoản này không còn hoặc đường dẫn không đúng.' : message(error) })
    }
  }

  ctx.body.addEventListener('click', async event => {
    const act = event.target.closest('[data-act]')?.dataset.act
    if (act === 'retry') void load()
    if (act === 'reset') resetDialog(ctx, data)
    if (act === 'lock') {
      const locked = data.isLocked
      if (!await lockDialog(ctx, data) || !ctx.alive()) return
      ctx.toast(locked ? 'Đã mở khóa tài khoản.' : 'Đã khóa tài khoản.', { tone: 'ok' })
      void load()
    }
  }, { signal: ctx.signal })
  await load()
}
