import { api } from '../../api.js'
import { escapeHtml as esc } from '../../utils/curriculum-search.js'
import { findBranch } from '../../utils/guest-catalog.js'
import { renderMath } from '../../utils/exam-parser.js'
import { button, failure, flipSwitch, icon, loading, message, number, table, toggle } from './ui.js'
import { bars, binItems, card, copyText, markText, meter, metric, minutes, resultRow, when } from './stats.js'
import { bindDestination, destinationFields, editExamLink, examLink } from './exams.js'

const quiet = { silent: true }

const switchRow = (title, text, control) => `<li><div><strong>${esc(title)}</strong><p>${esc(text)}</p></div>${control}</li>`

/** Máy chủ cắt ở 300 ký tự: nếu cắt giữa công thức thì bỏ phần công thức dở, tránh hiện ký hiệu thô. */
const wholeMath = text => (text.split('$').length % 2 ? text : `${text.slice(0, text.lastIndexOf('$')).trimEnd()}…`)

export function hardestHtml(rows) {
  if (!rows.length) return '<p class="gsi-empty">Chưa có câu nào bị làm sai.</p>'
  return `<ul class="gsx-hardest">${rows.map(q => {
    const percent = Math.round(q.wrong / q.total * 100)
    return `<li><b>Câu ${number(q.number)}</b><span>${esc(wholeMath(q.text) || 'Câu hỏi dạng hình ảnh')}</span>${meter(percent, 'low')}<strong>${percent}%</strong></li>`
  }).join('')}</ul>`
}

export function detailHtml(data, results, places) {
  const s = data.stats
  const { place, chapter, lesson } = findBranch(places, data)
  const position = [place?.name, chapter?.name, lesson?.name].filter(Boolean).join(', ')
  // Ít bài nên gộp hai mức một cột cho dễ đọc, như thiết kế.
  const pairs = [0, 2, 4, 6, 8].map(i => ({ ...binItems(s.bins)[i], label: `${i}–${i + 2}`, long: `Từ ${i} đến ${i === 8 ? '' : 'dưới '}${i + 2} điểm`, value: s.bins[i] + s.bins[i + 1] }))
  return `<div class="gsi-split"><div class="gsi-main">
    ${card({ title: 'Kết quả của đề', body: `<div class="gsi-metrics">
      ${metric({ label: 'Bài nộp', value: s.submissions, note: s.submissions ? `của ${number(s.guests)} khách` : 'chưa ai nộp bài' })}
      ${metric({ label: 'Điểm trung bình', value: markText(s.average), note: s.best == null ? 'thang 10' : `cao nhất ${markText(s.best)}` })}
      ${metric({ label: 'Thời gian làm', value: minutes(s.averageSeconds), note: data.durationMinutes ? `giới hạn ${number(data.durationMinutes)} phút` : 'không giới hạn' })}
      ${metric({ label: 'Lượt luyện', value: data.practices, note: `đo từ ${when(data.practiceSince, { time: false })}` })}</div>
      ${s.submissions ? bars(pairs, { label: 'Phân bố điểm', allValues: true }) : ''}` })}
    ${card({ title: 'Câu khách hay sai', hint: s.submissions ? `Tỉ lệ làm sai trên ${number(s.submissions)} bài nộp.` : '', body: hardestHtml(data.hardest) })}
    <section class="gsi-panel" aria-label="Bài nộp gần đây"><header class="gsi-card-head is-inset"><div><h2>Bài nộp gần đây</h2></div>${
      results.total ? `<a class="gsi-link" href="${esc(`#admin-guest-portal?tab=results&homeworkId=${encodeURIComponent(data.id)}`)}">Xem tất cả ${icon('chevron-right')}</a>` : ''}</header>
      ${results.items.length ? table({ caption: 'Bài nộp gần đây', minWidth: 680,
        columns: [{ label: 'Khách' }, { label: 'Điểm / 10', width: '156px' }, { label: 'Thời gian làm', width: '120px' }, { label: 'Nộp lúc', width: '120px' }, { label: 'Thao tác', srOnly: true, width: '140px', align: 'right' }],
        rows: results.items.map(it => ({ cells: resultRow(it, places, { showExam: false, showCounts: false, showTime: true }) })) }) : '<p class="gsi-empty is-inset">Chưa có bài nộp nào.</p>'}</section>
  </div><div class="gsi-side">
    ${card({ title: 'Quyền truy cập', body: `${data.live && !data.open ? `<p class="gsx-warn">${icon('eye-slash')} Đề đang mở nhưng ${place?.kind === 'track' ? 'kì thi hoặc phần thi' : 'chương'} chứa đề đang ẩn, nên khách chưa thấy.</p>` : ''}<ul class="gsx-access">
      ${switchRow('Mở đề cho khách', 'Tắt để chuyển về bản nháp', toggle({ label: 'Mở đề cho khách', checked: data.live, attrs: { 'data-live': true } }))}
      ${switchRow('Luyện miễn phí', 'Khách chưa đăng nhập vẫn làm được', toggle({ label: 'Luyện miễn phí', checked: data.allowGuestPractice, attrs: { 'data-practice': true } }))}
      ${switchRow('Vị trí', position || 'Chưa có', button({ label: 'Đổi', act: 'move', attrs: { 'aria-label': 'Đổi vị trí đề' } }))}</ul>` })}
    ${card({ title: 'Chia sẻ đề', hint: 'Khách quét mã hoặc mở đường dẫn là vào thẳng đề.', body: `<div class="gsx-share"><canvas width="116" height="116" data-qr role="img" aria-label="Mã QR của đề"></canvas>
      <div class="gsa-stack">${button({ label: 'Sao chép đường dẫn', icon: 'link', act: 'copy' })}${button({ label: 'Tải mã QR', icon: 'qrcode', act: 'qr' })}</div></div>
      <input class="gs-input gsx-link" readonly value="${esc(examLink(data.id))}" aria-label="Đường dẫn cho khách" data-link>` })}
    ${card({ title: 'Khu vực nguy hiểm', hint: 'Xóa đề sẽ xóa cả lịch sử làm bài. Tắt “Mở đề cho khách” nếu chỉ muốn ngừng nhận bài.', body: button({ label: 'Xóa đề', icon: 'trash', kind: 'danger', act: 'delete' }) })}
  </div></div>`
}

export async function mount(ctx) {
  const id = ctx.params.get('id') || ''
  const back = { label: 'Phòng thi', href: ctx.listHref() }
  let data = null
  let places = []
  let qr = null
  ctx.setHead({ title: 'Chi tiết đề', back })
  const $ = selector => ctx.body.querySelector(selector)

  function drawHead() {
    ctx.setHead({
      title: data.title, back,
      subtitle: `${number(data.questionCount)} câu${data.durationMinutes ? `, ${number(data.durationMinutes)} phút` : ''}, ${data.maxAttempts ? `mỗi khách thi tối đa ${number(data.maxAttempts)} lần` : 'không giới hạn lượt thi'}`,
      actions: button({ label: 'Xem như khách', icon: 'arrow-up-right-from-square', href: examLink(data.id), attrs: { target: '_blank', rel: 'noopener' } })
        + button({ label: 'Sửa đề', icon: 'pen', kind: 'primary', href: editExamLink(data) })
    })
  }

  async function loadQr() {
    try {
      const mod = await import('qrcode')
      qr = mod.toCanvas ? mod : mod.default
      const canvas = $('[data-qr]')
      if (canvas) await qr.toCanvas(canvas, examLink(data.id), { width: 116, margin: 1 })
    } catch {
      qr = null
      $('[data-qr]')?.remove()
    }
  }

  async function load() {
    if (!data) ctx.body.innerHTML = loading('Đang tải chi tiết đề…')
    try {
      const [detail, results, tree] = await Promise.all([
        api.guestList('exam-detail', { id, admin: true }, { ...quiet, signal: ctx.signal }),
        api.guestList('results', { homeworkId: id, admin: true, limit: 5 }, { ...quiet, signal: ctx.signal }),
        ctx.places()
      ])
      if (!ctx.alive()) return
      data = detail
      places = tree
      drawHead()
      ctx.body.innerHTML = detailHtml(data, results, places)
      renderMath($('.gsx-hardest'))
      void loadQr()
    } catch (error) {
      if (!ctx.alive()) return
      ctx.body.innerHTML = failure({ title: 'Không mở được đề', text: [400, 404].includes(error?.status) ? 'Đề này không còn hoặc đường dẫn không đúng.' : message(error) })
    }
  }

  function openMove() {
    const dialog = ctx.dialog({
      title: 'Đổi vị trí đề',
      body: `<p>Bài đã nộp và đường dẫn chia sẻ vẫn giữ nguyên.</p>${destinationFields(places, data)}`,
      submitLabel: 'Đổi vị trí',
      onSubmit: async values => {
        if (!values.lessonId) throw new Error('Hãy chọn đủ lớp hoặc kì thi, chương và bài học.')
        if (values.lessonId === data.lessonId) return
        await api.guestAction('move-exam', { id: data.id, lessonId: values.lessonId }, quiet)
        if (!ctx.alive()) return
        ctx.toast('Đã đổi vị trí đề.', { tone: 'ok' })
        await ctx.catalog({ force: true }).catch(() => {})
        if (ctx.alive()) void load()
      }
    })
    if (dialog) bindDestination(ctx, dialog, () => places)
  }

  async function remove() {
    const n = data.attempts
    const official = data.stats.submissions
    const done = await ctx.confirm({
      title: 'Xóa đề?',
      body: `<p>“${esc(data.title)}” sẽ bị xóa hẳn khỏi phòng thi. Không hoàn tác được.</p>${n
        ? `<p><strong>${number(n)} lượt làm bài sẽ mất</strong>, gồm ${number(official)} bài khách đã nộp${n > official ? ` và ${number(n - official)} bài khác hoặc đang làm dở` : ''}, cùng câu trả lời và điểm.</p>` : '<p>Đề chưa có lượt làm bài nào.</p>'}`,
      requireText: n ? data.title : '',
      confirmLabel: 'Xóa đề', danger: true,
      onConfirm: () => api.deleteHomework(data.id, quiet)
    })
    if (!done || !ctx.alive()) return
    ctx.go(ctx.listHref())
  }

  async function saveQr() {
    if (!qr) return ctx.toast('Chưa tạo được mã QR. Hãy dùng đường dẫn.', { tone: 'warn' })
    const canvas = document.createElement('canvas')
    await qr.toCanvas(canvas, examLink(data.id), { width: 720, margin: 2 })
    canvas.toBlob(blob => {
      if (!blob) return
      const url = URL.createObjectURL(blob)
      Object.assign(document.createElement('a'), { href: url, download: `qr-${data.title.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80)}.png` }).click()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
    })
  }

  const actions = {
    retry: load,
    move: openMove,
    delete: remove,
    qr: saveQr,
    copy: async () => {
      const done = await copyText(examLink(data.id), $('[data-link]'))
      ctx.toast(!done ? 'Hãy sao chép đường dẫn trong ô bên dưới.' : data.live ? 'Đã sao chép đường dẫn.' : 'Đã sao chép. Đề đang nháp nên khách chưa mở được.', { tone: done && data.live ? 'ok' : 'warn' })
    }
  }
  ctx.body.addEventListener('click', event => {
    const act = event.target.closest('[data-act]')?.dataset.act
    if (act && !event.target.closest('dialog')) void actions[act]?.()
  }, { signal: ctx.signal })
  ctx.body.addEventListener('change', event => {
    const el = event.target
    if (el.matches('[data-live]')) void flipSwitch(el, live => api.guestAction('toggle', { resource: 'exams', id: data.id, live }, quiet), { toast: ctx.toast, onSaved: live => { data.live = live; if (!data.open) void load() } })
    if (el.matches('[data-practice]')) void flipSwitch(el, enabled => api.guestAction('set-practice', { id: data.id, enabled }, quiet), { toast: ctx.toast, onSaved: enabled => { data.allowGuestPractice = enabled } })
  }, { signal: ctx.signal })
  await load()
}
