import { escapeHtml as esc } from '../../utils/curriculum-search.js'
import { findBranch, placeLabel } from '../../utils/guest-catalog.js'
import { button, chip, number } from './ui.js'

if (typeof document !== 'undefined' && document.head) import('../../../css/admin-pro/pages/guest-site-insights.css')

/* Mảnh giao diện dùng chung cho Tổng quan, Kết quả, Tài khoản và Chi tiết đề. */

export const PERIODS = [['today', 'Hôm nay'], ['7d', '7 ngày'], ['30d', '30 ngày'], ['all', 'Tất cả']]
export const PERIOD_TEXT = { today: 'hôm nay', '7d': '7 ngày qua', '30d': '30 ngày qua', all: 'từ trước đến nay' }

export function card({ title, hint = '', body = '', aside = '', cls = '', attrs = '' }) {
  return `<section class="gsi-card${cls ? ` ${cls}` : ''}" aria-label="${esc(title)}"${attrs ? ` ${attrs}` : ''}>
    <header class="gsi-card-head"><div><h2>${esc(title)}</h2>${hint ? `<p>${esc(hint)}</p>` : ''}</div>${aside}</header>
    ${body}</section>`
}

/** Một con số lớn. Có href thì bấm được và mở danh sách tương ứng. */
export function metric({ label, value, note = '', href = '' }) {
  const missing = value === null || value === undefined
  const inner = `<span>${esc(label)}</span><strong${missing ? ' class="is-missing"' : ''}>${esc(typeof value === 'string' ? value : number(value))}</strong><small>${esc(note)}</small>`
  return href ? `<a class="gsi-metric" href="${esc(href)}">${inner}</a>` : `<div class="gsi-metric">${inner}</div>`
}

const initials = name => {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean)
  return parts.slice(-2).map(p => p[0]).join('').toLocaleUpperCase('vi') || '?'
}

export const accountHref = id => `#admin-guest-portal?tab=accounts&view=account&id=${encodeURIComponent(id)}`
export const examHref = id => `#admin-guest-portal?tab=exams&view=exam&id=${encodeURIComponent(id)}`
export const reviewHref = id => `#assignment-review?submissionId=${encodeURIComponent(id)}&from=guest`

export function person({ id, name, username }) {
  return `<div class="gsi-person"><span class="gsi-avatar" aria-hidden="true">${esc(initials(name))}</span>
    <span class="gsi-lines"><a href="${esc(accountHref(id))}">${esc(name)}</a><small>${esc(username)}</small></span></div>`
}

export const markText = value => (value === null || value === undefined ? 'Chưa có'
  : Number(value).toLocaleString('vi-VN', { maximumFractionDigits: 1 }))

const toneOf = mark => (mark >= 8 ? 'ok' : mark >= 5 ? 'mid' : 'low')

/** Thanh tỉ lệ 0–100, kèm chữ ở nơi gọi nên chỉ để nhìn. */
export const meter = (percent, tone = 'mid') =>
  `<span class="gsi-meter is-${tone}" aria-hidden="true"><i style="width:${Math.min(100, Math.max(0, Number(percent) || 0))}%"></i></span>`

export const markCell = (mark, pending) => `<span class="gsi-mark"><b>${pending ? 'Chờ chấm' : markText(mark)}</b>${mark == null ? '' : meter(mark * 10, toneOf(mark))}</span>`

const VN = 'Asia/Ho_Chi_Minh'
const partsOf = (value, options) => Object.fromEntries(new Intl.DateTimeFormat('vi-VN', { timeZone: VN, ...options })
  .formatToParts(new Date(value)).map(p => [p.type, p.value]))

/** 24/12, 09:12 — thêm năm khi khác năm nay. Luôn theo giờ Việt Nam như máy chủ. */
export function when(iso, { time = true } = {}) {
  if (!iso || Number.isNaN(Date.parse(iso))) return 'Chưa có'
  const p = partsOf(iso, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const year = p.year === partsOf(Date.now(), { year: 'numeric' }).year ? '' : `/${p.year}`
  return `${p.day}/${p.month}${year}${time ? `, ${p.hour}:${p.minute}` : ''}`
}

export function minutes(seconds) {
  if (!seconds) return 'Chưa có'
  return seconds < 60 ? 'Dưới 1 phút' : `${number(Math.round(seconds / 60))} phút`
}

/** Tên cột theo đơn vị máy chủ trả: giờ, ngày hoặc tuần. */
export function bucketLabel(start, unit) {
  const p = partsOf(start, { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', hourCycle: 'h23' })
  if (unit === 'hour') return { short: p.hour, long: `${p.hour} giờ` }
  if (unit === 'week') return { short: `${p.day}/${p.month}`, long: `Tuần từ ${p.day}/${p.month}` }
  return { short: `${p.day}/${p.month}`, long: `${p.weekday}, ${p.day}/${p.month}` }
}

/**
 * Biểu đồ cột một dãy số. items: [{ label, long, value, act?, pressed? }].
 * Chỉ ghi số trên cột cao nhất và cột cuối; các cột khác hiện khi rê chuột hoặc focus.
 */
export function bars(items, { label, every = 1, allValues = false } = {}) {
  const max = Math.max(1, ...items.map(it => it.value))
  const top = items.findIndex(it => it.value === max)
  return `<div class="gsi-bars${allValues ? '' : ' is-timeline'}" role="group" aria-label="${esc(label)}">${items.map((it, i) => {
    const text = `${it.long || it.label}: ${number(it.value)}`
    const shown = it.value > 0 && (allValues || i === top || i === items.length - 1)
    const inner = `<span class="gsi-bar-area"><span class="gsi-bar-value${shown ? '' : ' is-quiet'}">${number(it.value)}</span>
      <i style="height:${it.value / max * 100}%"></i></span><span class="gsi-bar-label">${(items.length - 1 - i) % every ? '' : esc(it.label)}</span>`
    const cls = `gsi-bar${i === items.length - 1 ? ' is-last' : ''}`
    return it.act
      ? `<button type="button" class="${cls}" data-act="${esc(it.act)}" data-value="${i}" aria-pressed="${Boolean(it.pressed)}" aria-label="${esc(text)}"${it.value || it.pressed ? '' : ' disabled'}>${inner}</button>`
      : `<span class="${cls}" role="img" aria-label="${esc(text)}" title="${esc(text)}">${inner}</span>`
  }).join('')}</div>`
}

export const binItems = (bins, extra = () => ({})) => (bins || []).map((value, i) => (
  { label: `${i}–${i + 1}`, long: `Từ ${i} đến ${i === 9 ? '' : 'dưới '}${i + 1} điểm`, value, ...extra(i) }))

export function whereOf(item, places) {
  const { place, chapter } = findBranch(places, item)
  return [place?.name || placeLabel(item), chapter?.name].filter(Boolean).join(' · ')
}

export function resultRow(item, places, { showPerson = true, showExam = true, showCounts = true, showTime = false } = {}) {
  return [
    showPerson && person({ id: item.studentId, name: item.studentName, username: item.username }),
    showExam && `<span class="gsi-lines"><a href="${esc(examHref(item.homeworkId))}">${esc(item.title)}</a><small>${esc(whereOf(item, places))}</small></span>`,
    markCell(item.mark, item.pending),
    showTime && esc(minutes(item.durationSeconds)),
    showCounts && `${number(item.correctCount)} đúng, ${number(item.wrongCount)} sai`,
    esc(when(item.submittedAt)),
    button({ label: 'Xem bài', icon: 'chevron-right', href: reviewHref(item.submissionId), attrs: { 'aria-label': `Xem bài ${item.title} của ${item.studentName}` } })
  ].filter(cell => cell !== false)
}

export const accountStatus = item => (item.isLocked ? chip('Đã khóa', 'danger', 'lock')
  : item.lastActiveAt ? chip('Hoạt động', 'ok') : chip('Chưa đăng nhập', 'warn'))

export async function copyText(text, input) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    input?.focus?.()
    input?.select?.()
    return false
  }
}
