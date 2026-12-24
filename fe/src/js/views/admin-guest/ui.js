import { escapeHtml as esc } from '../../utils/curriculum-search.js'
import { words } from '../../utils/guest-catalog.js'
import { renderMascot } from '../../components/mascot.js'

const BUTTON_KINDS = new Set(['primary', 'plain', 'quiet', 'danger'])
const TOAST_TONES = new Set(['info', 'ok', 'success', 'warn', 'error'])
const MAX_TOASTS = 3

function renderAttrs(attrs) {
  if (!attrs) return ''
  if (typeof attrs === 'string') return attrs.trim() ? ` ${attrs.trim()}` : ''
  if (typeof attrs !== 'object') return ''
  return Object.entries(attrs)
    .filter(([, v]) => v !== undefined && v !== null && v !== false)
    .map(([k, v]) => (v === true ? ` ${esc(k)}` : ` ${esc(k)}="${esc(v)}"`))
    .join('')
}

function attrSelectorValue(value) {
  const str = String(value ?? '')
  return typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? CSS.escape(str)
    : str.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

export function icon(name, extraClass = '') {
  const clean = String(name ?? '').replace(/^fa-/, '')
  if (!clean) return ''
  const cls = extraClass ? ` ${esc(extraClass)}` : ''
  return `<i class="fa-solid fa-${esc(clean)}${cls}" aria-hidden="true"></i>`
}

export function button({
  label = '',
  icon: iconName = '',
  kind = 'plain',
  act,
  href,
  attrs = '',
  iconOnly = false,
  disabled = false,
  pressed
} = {}) {
  const variant = BUTTON_KINDS.has(kind) ? kind : 'plain'
  const cls = `gs-btn gs-btn--${variant}${iconOnly ? ' gs-btn--icon' : ''}`
  const iconHtml = iconName ? icon(iconName) : ''
  const content = iconOnly
    ? (iconHtml || esc(label))
    : `${iconHtml}${iconHtml && label ? ' ' : ''}${label ? `<span>${esc(label)}</span>` : ''}`
  const aria = iconOnly && label ? ` aria-label="${esc(label)}" title="${esc(label)}"` : ''
  const extra = renderAttrs(attrs)

  if (href) {
    return `<a class="${cls}" href="${esc(href)}"${aria}${extra}>${content}</a>`
  }
  return `<button type="button" class="${cls}"${act ? ` data-act="${esc(act)}"` : ''}${pressed !== undefined && pressed !== null ? ` aria-pressed="${Boolean(pressed)}"` : ''}${disabled ? ' disabled' : ''}${aria}${extra}>${content}</button>`
}

export function chip(text, tone = 'neutral', iconName = '') {
  const iconHtml = iconName ? `${icon(iconName)} ` : ''
  return `<span class="gs-chip gs-chip--${esc(tone)}">${iconHtml}${esc(text)}</span>`
}

export function toggle({ label = '', checked = false, attrs = '', name, disabled = false, showLabel = false } = {}) {
  return `<label class="gs-switch">
    <input type="checkbox" role="switch" class="gs-switch-input"
      aria-label="${esc(label)}"
      ${name ? `name="${esc(name)}"` : ''}
      ${checked ? 'checked' : ''}
      ${disabled ? 'disabled' : ''}${renderAttrs(attrs)}>
    <span class="gs-switch-track" aria-hidden="true"><span class="gs-switch-thumb"></span></span>
    ${label ? `<span class="${showLabel ? 'gs-switch-text' : 'gs-sr'}">${esc(label)}</span>` : ''}
  </label>`
}

export function select(name, label, entries = [], value = '', attrs = '') {
  const opts = (entries || []).map(entry => {
    const [val, text] = Array.isArray(entry) ? entry : [entry?.value, entry?.label]
    const selected = String(val ?? '') === String(value ?? '')
    return `<option value="${esc(val ?? '')}"${selected ? ' selected' : ''}>${esc(text ?? '')}</option>`
  }).join('')
  return `<select class="gs-select" name="${esc(name)}" aria-label="${esc(label)}"${renderAttrs(attrs)}>${opts}</select>`
}

export function search(value = '', placeholder = 'Tìm kiếm…', { name = 'q', label = 'Tìm kiếm', attrs = '' } = {}) {
  return `<label class="gs-search">
    ${icon('magnifying-glass')}
    <input type="search" class="gs-search-input" name="${esc(name)}" aria-label="${esc(label)}"
      placeholder="${esc(placeholder)}" value="${esc(value ?? '')}"${renderAttrs(attrs)}>
  </label>`
}

export function segmented(items = [], { label = 'Chuyển chế độ', attrs = '' } = {}) {
  const body = (items || []).map(item => {
    const active = Boolean(item?.active)
    const iconHtml = item?.icon ? `${icon(item.icon)} ` : ''
    const inner = `${iconHtml}<span>${esc(item?.label ?? '')}</span>`
    const cls = `gs-seg-item${active ? ' is-active' : ''}`
    if (item?.href) {
      return `<a class="${cls}" href="${esc(item.href)}"${active ? ' aria-current="page"' : ''}${renderAttrs(item.attrs)}>${inner}</a>`
    }
    return `<button type="button" class="${cls}"${item?.value !== undefined ? ` data-seg="${esc(item.value)}"` : ''}${item?.act ? ` data-act="${esc(item.act)}"` : ''} aria-pressed="${active}"${renderAttrs(item?.attrs)}>${inner}</button>`
  }).join('')
  return `<div class="gs-segmented" role="group" aria-label="${esc(label)}"${renderAttrs(attrs)}>${body}</div>`
}

export function number(n) {
  if (n === null || n === undefined || n === '') return 'Chưa có'
  const num = Number(n)
  if (!Number.isFinite(num)) return 'Chưa có'
  return num.toLocaleString('vi-VN', { maximumFractionDigits: 2 })
}

export function size(bytes) {
  const b = Number(bytes)
  if (!Number.isFinite(b) || b <= 0) return '0 KB'
  if (b >= 1048576) return `${(b / 1048576).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} MB`
  return `${Math.ceil(b / 1024).toLocaleString('vi-VN')} KB`
}

export function dateTime(iso, { withTime = true } = {}) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return withTime
    ? d.toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
    : d.toLocaleDateString('vi-VN')
}

export function message(error) {
  if (!error) return 'Không thể hoàn thành yêu cầu. Vui lòng thử lại.'
  if (typeof error === 'string') return error || 'Không thể hoàn thành yêu cầu. Vui lòng thử lại.'
  return error.message || 'Không thể hoàn thành yêu cầu. Vui lòng thử lại.'
}

function resolveCount(item, countKey) {
  if (item?.counts && item.counts[countKey] !== undefined && item.counts[countKey] !== null) {
    return Number(item.counts[countKey]) || 0
  }
  if (Array.isArray(item?.chapters)) {
    return item.chapters.reduce((sum, ch) => sum + resolveCount(ch, countKey), 0)
  }
  return 0
}

export function picker({ places = [], classId = '', chapterId = '', countKey = 'documents', unit = 'tài liệu' } = {}) {
  const list = Array.isArray(places) ? places : []
  const classes = list.filter(p => p.kind !== 'track')
  const tracks = list.filter(p => p.kind === 'track')
  const activePlace = list.find(p => String(p.id) === String(classId)) || null

  const renderPlaceBtn = p => {
    const selected = String(p.id) === String(classId)
    const count = resolveCount(p, countKey)
    const chaptersMeta = (p.chapters || []).map(ch => ({
      id: ch.id,
      name: ch.name,
      count: resolveCount(ch, countKey)
    }))
    return `<button type="button" class="gs-place-btn" data-place="${esc(p.id)}" data-kind="${esc(p.kind)}" data-name="${esc(p.name)}" data-count="${count}" data-chapters="${esc(JSON.stringify(chaptersMeta))}" aria-pressed="${selected}">
      <strong class="gs-place-name">${esc(p.name)}</strong>
      <small class="gs-picker-count${count === 0 ? ' is-zero' : ''}">${number(count)} ${esc(unit)}</small>
    </button>`
  }

  let chaptersHtml = ''
  if (activePlace) {
    const vocab = words(activePlace)
    const allLabel = vocab.chapter === 'Phần thi' ? 'Tất cả phần thi' : 'Tất cả chương'
    const placeCount = resolveCount(activePlace, countKey)
    const allChip = `<button type="button" class="gs-chapter-chip" data-chapter="" aria-pressed="${!chapterId}">
      <span>${allLabel}</span>
      <span class="gs-chip-count">${number(placeCount)}</span>
    </button>`
    const chapterChips = (activePlace.chapters || []).map(ch => {
      const chCount = resolveCount(ch, countKey)
      const isSelected = String(ch.id) === String(chapterId)
      return `<button type="button" class="gs-chapter-chip" data-chapter="${esc(ch.id)}" aria-pressed="${isSelected}">
        <span>${esc(ch.name)}</span>
        <span class="gs-chip-count${chCount === 0 ? ' is-zero' : ''}">${number(chCount)}</span>
      </button>`
    }).join('')
    chaptersHtml = `<div class="gs-picker-chapters">
      <span class="gs-picker-label gs-picker-chapter-label">${esc(vocab.chapter)} của ${esc(activePlace.name)}</span>
      <div class="gs-picker-chips" role="group" aria-label="${esc(vocab.chapter)} của ${esc(activePlace.name)}">
        ${allChip}${chapterChips}
      </div>
    </div>`
  }

  const triggerText = activePlace
    ? `<strong>${esc(activePlace.name)}</strong> <span>(${number(resolveCount(activePlace, countKey))} ${esc(unit)})</span>`
    : `<strong>Tất cả lớp &amp; kì thi</strong>`

  return `<section class="gs-picker" aria-label="Lọc theo lớp, kì thi và chương" data-count-key="${esc(countKey)}" data-unit="${esc(unit)}">
    <button type="button" class="gs-picker-mobile-trigger" data-act="picker-open" aria-haspopup="dialog">
      <span class="gs-picker-mobile-label">${triggerText}</span>
      ${icon('chevron-down')}
    </button>
    <div class="gs-picker-groups">
      ${classes.length ? `<div class="gs-picker-group">
        <span class="gs-picker-label">Theo lớp</span>
        <div class="gs-picker-row">${classes.map(renderPlaceBtn).join('')}</div>
      </div>` : ''}
      ${tracks.length ? `<div class="gs-picker-group">
        <span class="gs-picker-label">Kì thi riêng</span>
        <div class="gs-picker-row">${tracks.map(renderPlaceBtn).join('')}</div>
      </div>` : ''}
    </div>
    ${chaptersHtml}
  </section>`
}

function readPlacesFromDom(container) {
  const buttons = [...(container.querySelectorAll?.('[data-place]') || [])]
  return buttons.map(btn => {
    let chapters = []
    try {
      chapters = JSON.parse(btn.dataset?.chapters || btn.getAttribute?.('data-chapters') || '[]')
    } catch { chapters = [] }
    return {
      id: btn.dataset?.place ?? btn.getAttribute?.('data-place') ?? '',
      kind: btn.dataset?.kind ?? btn.getAttribute?.('data-kind') ?? 'class',
      name: btn.dataset?.name ?? btn.getAttribute?.('data-name') ?? '',
      count: Number(btn.dataset?.count ?? btn.getAttribute?.('data-count') ?? 0),
      selected: btn.getAttribute?.('aria-pressed') === 'true',
      chapters
    }
  })
}

export function bindPicker(container, { onChange, signal } = {}) {
  if (!container || typeof container.addEventListener !== 'function') return
  let pendingFocus = null
  let lastClicked = null

  function findFocusTarget(spec) {
    if (!spec) return null
    if (spec.type === 'trigger') return container.querySelector?.('[data-act="picker-open"]') || null
    if (spec.type === 'place') return container.querySelector?.(`[data-place="${attrSelectorValue(spec.value)}"]`) || null
    if (spec.type === 'chapter') return container.querySelector?.(`[data-chapter="${attrSelectorValue(spec.value)}"]`) || null
    return null
  }

  function restoreFocus() {
    if (!pendingFocus) return
    const target = findFocusTarget(pendingFocus)
    if (target && target !== lastClicked) {
      pendingFocus = null
      lastClicked = null
      target.focus?.({ preventScroll: true })
    }
  }

  if (typeof MutationObserver === 'function' && typeof Node !== 'undefined' && container instanceof Node) {
    const observer = new MutationObserver(() => restoreFocus())
    observer.observe(container, { childList: true, subtree: true })
    signal?.addEventListener('abort', () => observer.disconnect(), { once: true })
  }

  function openMobileSheet(trigger) {
    const pickerEl = container.querySelector?.('.gs-picker') || container
    const unit = pickerEl?.dataset?.unit || pickerEl?.getAttribute?.('data-unit') || 'mục'
    const places = readPlacesFromDom(container)
    const activeChBtn = container.querySelector?.('[data-chapter][aria-pressed="true"]')
    let tempClassId = places.find(p => p.selected)?.id || ''
    let tempChapterId = activeChBtn?.dataset?.chapter ?? activeChBtn?.getAttribute?.('data-chapter') ?? ''

    const host = document.querySelector?.('#guest-site') || document.body
    if (!host || typeof document.createElement !== 'function') return
    const dialog = document.createElement('dialog')
    dialog.className = 'gs-dialog gs-picker-sheet'
    dialog.setAttribute('aria-labelledby', 'gs-picker-sheet-title')

    function renderSheet() {
      const classes = places.filter(p => p.kind !== 'track')
      const tracks = places.filter(p => p.kind === 'track')
      const active = places.find(p => String(p.id) === String(tempClassId)) || null
      const vocab = words(active)
      const allLabel = vocab.chapter === 'Phần thi' ? 'Tất cả phần thi' : 'Tất cả chương'
      const renderGridBtn = p => `<button type="button" class="gs-place-btn" data-sheet-place="${esc(p.id)}" aria-pressed="${String(p.id) === String(tempClassId)}">
        <strong class="gs-place-name">${esc(p.name)}</strong>
        <small class="gs-picker-count${p.count === 0 ? ' is-zero' : ''}">${number(p.count)} ${esc(unit)}</small>
      </button>`
      const selectedChapter = active?.chapters.find(ch => String(ch.id) === String(tempChapterId))
      const totalSelected = selectedChapter ? selectedChapter.count : (active ? active.count : places.reduce((s, p) => s + p.count, 0))

      dialog.innerHTML = `<div class="gs-sheet-panel">
        <div class="gs-dialog-head">
          <h2 id="gs-picker-sheet-title">Chọn mục</h2>
          <button type="button" class="gs-btn gs-btn--quiet gs-btn--icon" data-sheet-close aria-label="Đóng">${icon('xmark')}</button>
        </div>
        <div class="gs-sheet-body">
          ${classes.length ? `<div class="gs-picker-group"><span class="gs-picker-label">Theo lớp</span><div class="gs-sheet-grid">${classes.map(renderGridBtn).join('')}</div></div>` : ''}
          ${tracks.length ? `<div class="gs-picker-group"><span class="gs-picker-label">Kì thi riêng</span><div class="gs-sheet-grid">${tracks.map(renderGridBtn).join('')}</div></div>` : ''}
          ${active ? `<div class="gs-picker-group">
            <span class="gs-picker-label">${esc(vocab.chapter)} của ${esc(active.name)}</span>
            <div class="gs-sheet-chips">
              <button type="button" class="gs-chapter-chip" data-sheet-chapter="" aria-pressed="${!tempChapterId}"><span>${allLabel}</span><span class="gs-chip-count">${number(active.count)}</span></button>
              ${active.chapters.map(ch => `<button type="button" class="gs-chapter-chip" data-sheet-chapter="${esc(ch.id)}" aria-pressed="${String(ch.id) === String(tempChapterId)}"><span>${esc(ch.name)}</span><span class="gs-chip-count${ch.count === 0 ? ' is-zero' : ''}">${number(ch.count)}</span></button>`).join('')}
            </div>
          </div>` : ''}
        </div>
        <div class="gs-sheet-foot">
          <button type="button" class="gs-btn gs-btn--primary gs-sheet-apply" data-sheet-apply>Xem ${number(totalSelected)} ${esc(unit)}</button>
        </div>
      </div>`
    }

    const closeSheet = () => {
      dialog.close?.()
      dialog.remove?.()
    }
    dialog.addEventListener('close', () => {
      dialog.remove?.()
      trigger?.focus?.({ preventScroll: true })
    })
    dialog.addEventListener('click', e => {
      if (e.target === dialog || e.target?.closest?.('[data-sheet-close]')) {
        closeSheet()
        return
      }
      const pBtn = e.target?.closest?.('[data-sheet-place]')
      if (pBtn) {
        const id = pBtn.dataset?.sheetPlace ?? pBtn.getAttribute?.('data-sheet-place') ?? ''
        tempClassId = String(tempClassId) === String(id) ? '' : id
        tempChapterId = ''
        renderSheet()
        return
      }
      const cBtn = e.target?.closest?.('[data-sheet-chapter]')
      if (cBtn) {
        const id = cBtn.dataset?.sheetChapter ?? cBtn.getAttribute?.('data-sheet-chapter') ?? ''
        tempChapterId = !id || String(tempChapterId) === String(id) ? '' : id
        renderSheet()
        return
      }
      if (e.target?.closest?.('[data-sheet-apply]')) {
        closeSheet()
        lastClicked = trigger
        pendingFocus = { type: 'trigger' }
        onChange?.({ classId: tempClassId, chapterId: tempChapterId })
        restoreFocus()
      }
    })
    signal?.addEventListener('abort', closeSheet, { once: true })

    renderSheet()
    host.appendChild(dialog)
    dialog.showModal?.()
  }

  container.addEventListener('click', event => {
    const placeBtn = event.target?.closest?.('[data-place]')
    if (placeBtn && container.contains?.(placeBtn) !== false) {
      const id = placeBtn.dataset?.place ?? placeBtn.getAttribute?.('data-place') ?? ''
      const pressed = placeBtn.getAttribute?.('aria-pressed') === 'true'
      lastClicked = placeBtn
      pendingFocus = { type: 'place', value: id }
      onChange?.({ classId: pressed ? '' : id, chapterId: '' })
      restoreFocus()
      return
    }

    const chapterBtn = event.target?.closest?.('[data-chapter]')
    if (chapterBtn && container.contains?.(chapterBtn) !== false) {
      const id = chapterBtn.dataset?.chapter ?? chapterBtn.getAttribute?.('data-chapter') ?? ''
      const pressed = chapterBtn.getAttribute?.('aria-pressed') === 'true'
      const activePlace = container.querySelector?.('[data-place][aria-pressed="true"]')
      const classId = activePlace?.dataset?.place ?? activePlace?.getAttribute?.('data-place') ?? ''
      const nextChapterId = !id || pressed ? '' : id
      lastClicked = chapterBtn
      pendingFocus = { type: 'chapter', value: id }
      onChange?.({ classId, chapterId: nextChapterId })
      restoreFocus()
      return
    }

    const openBtn = event.target?.closest?.('[data-act="picker-open"]')
    if (openBtn) openMobileSheet(openBtn)
  }, signal ? { signal } : undefined)
}

const ALIGN_VALUES = new Set(['left', 'center', 'right'])

export function table({ caption = '', columns = [], rows = [], minWidth } = {}) {
  const cols = Array.isArray(columns) ? columns : []
  const rowList = Array.isArray(rows) ? rows : []

  const ths = cols.map(col => {
    const styles = []
    if (col?.width) {
      const safeWidth = String(col.width).replace(/[;"'<>]/g, '').trim()
      if (safeWidth) styles.push(`width:${esc(safeWidth)}`)
    }
    if (col?.align && ALIGN_VALUES.has(col.align)) styles.push(`text-align:${col.align}`)
    const styleAttr = styles.length ? ` style="${styles.join(';')}"` : ''
    const labelHtml = col?.srOnly ? `<span class="gs-sr">${esc(col.label ?? '')}</span>` : esc(col?.label ?? '')
    return `<th scope="col"${styleAttr}>${labelHtml}</th>`
  }).join('')

  const trs = rowList.map(row => {
    const cells = Array.isArray(row?.cells) ? row.cells : []
    const tds = cols.map((col, idx) => {
      const alignStyle = col?.align && ALIGN_VALUES.has(col.align) ? ` style="text-align:${col.align}"` : ''
      const actionsAttr = col?.srOnly ? ' data-cell-actions="true"' : ''
      return `<td data-label="${esc(col?.label ?? '')}"${actionsAttr}${alignStyle}>${cells[idx] ?? ''}</td>`
    }).join('')
    const rowCls = row?.selected ? ' class="is-selected"' : ''
    return `<tr${rowCls}${renderAttrs(row?.attrs)}>${tds}</tr>`
  }).join('')

  const widthStyle = minWidth
    ? ` style="min-width:${Number.isFinite(Number(minWidth)) ? `${Number(minWidth)}px` : esc(minWidth)}"`
    : ''

  return `<div class="gs-table-wrap"><table class="gs-table"${widthStyle}>
    ${caption ? `<caption class="gs-sr">${esc(caption)}</caption>` : ''}
    <thead><tr>${ths}</tr></thead>
    <tbody>${trs}</tbody>
  </table></div>`
}

export function pager({ page = 1, limit = 10, total = 0, unit = 'mục' } = {}) {
  const safeTotal = Math.max(0, Number(total) || 0)
  if (!safeTotal) return ''
  const safeLimit = [10, 20, 50].includes(Number(limit)) ? Number(limit) : 10
  const last = Math.max(1, Math.ceil(safeTotal / safeLimit))
  const safePage = Math.min(last, Math.max(1, Number(page) || 1))
  const start = (safePage - 1) * safeLimit + 1
  const end = Math.min(safePage * safeLimit, safeTotal)
  const pages = [...new Set([1, safePage - 1, safePage, safePage + 1, last])].filter(n => n > 0 && n <= last)

  const pageBtns = last > 1
    ? pages.map((n, i) => {
      const gap = i > 0 && n - pages[i - 1] > 1 ? '<span class="gs-pager-gap" aria-hidden="true">…</span>' : ''
      return `${gap}<button type="button" class="gs-btn gs-btn--plain gs-pager-btn" data-act="page" data-page="${n}" aria-label="Trang ${n}"${n === safePage ? ' aria-current="page"' : ''}>${n}</button>`
    }).join('')
    : ''

  return `<nav class="gs-pager" aria-label="Phân trang">
    <small class="gs-pager-info">${number(start)}–${number(end)} / ${number(safeTotal)} ${esc(unit)}</small>
    <div class="gs-pager-controls">
      ${select('limit', 'Số mục mỗi trang', [10, 20, 50].map(n => [n, `${n} / trang`]), safeLimit)}
      ${pageBtns ? `<div class="gs-pager-pages">${pageBtns}</div>` : ''}
    </div>
  </nav>`
}

export function loading(text = 'Đang tải…') {
  const skeletonRow = `<div class="gs-skeleton-row" aria-hidden="true">
    <span class="gs-skel gs-skel-box"></span>
    <span class="gs-skel-lines"><i class="gs-skel gs-skel-lg"></i><i class="gs-skel gs-skel-sm"></i></span>
    <span class="gs-skel gs-skel-pill"></span>
  </div>`
  return `<div class="gs-state-card gs-state-loading" role="status" aria-live="polite">
    <p class="gs-loading-text">${esc(text)}</p>
    <div class="gs-skeleton-list">${skeletonRow.repeat(4)}</div>
  </div>`
}

export function empty({ title = 'Chưa có nội dung', text = '', actions = '' } = {}) {
  return `<div class="gs-state-card gs-state-empty">
    <div class="gs-state-mascot">${renderMascot({ mood: 'happy', size: 108 })}</div>
    <h3>${esc(title)}</h3>
    ${text ? `<p>${esc(text)}</p>` : ''}
    ${actions ? `<div class="gs-state-actions">${actions}</div>` : ''}
  </div>`
}

export function failure({ text = 'Không thể tải dữ liệu.', title = 'Không tải được danh sách', retryLabel = 'Thử lại' } = {}) {
  return `<div class="gs-state-card gs-state-error" role="alert">
    <span class="gs-state-icon">${icon('triangle-exclamation')}</span>
    <h3>${esc(title)}</h3>
    <p>${esc(text)}</p>
    <div class="gs-state-actions">${button({ label: retryLabel, icon: 'rotate-right', kind: 'primary', act: 'retry' })}</div>
  </div>`
}

export function createToaster(el) {
  const timers = new Set()

  function dismiss(item, timer) {
    if (timer) {
      clearTimeout(timer)
      timers.delete(timer)
    }
    item?.remove?.()
  }

  function show(msg, { tone = 'info', actionLabel = '', onAction, duration = 6000 } = {}) {
    if (!el || typeof document?.createElement !== 'function') return () => {}
    const safeTone = TOAST_TONES.has(tone) ? tone : 'info'
    const iconName = safeTone === 'ok' || safeTone === 'success'
      ? 'circle-check'
      : (safeTone === 'error' || safeTone === 'warn' ? 'triangle-exclamation' : 'circle-info')

    const item = document.createElement('div')
    item.className = `gs-toast gs-toast--${safeTone}`
    item.setAttribute('role', safeTone === 'error' ? 'alert' : 'status')

    const iconWrap = document.createElement('span')
    iconWrap.className = 'gs-toast-icon'
    iconWrap.innerHTML = icon(iconName)

    const textEl = document.createElement('span')
    textEl.className = 'gs-toast-msg'
    textEl.textContent = String(msg ?? '')

    item.append(iconWrap, textEl)

    let timer = null
    if (actionLabel && typeof onAction === 'function') {
      const actionBtn = document.createElement('button')
      actionBtn.type = 'button'
      actionBtn.className = 'gs-toast-action'
      actionBtn.textContent = String(actionLabel)
      actionBtn.addEventListener('click', async () => {
        if (actionBtn.disabled) return
        actionBtn.disabled = true
        try {
          const result = await onAction()
          if (result !== false) dismiss(item, timer)
          else actionBtn.disabled = false
        } catch {
          actionBtn.disabled = false
        }
      })
      item.append(actionBtn)
    }

    el.appendChild(item)
    while (el.children?.length > MAX_TOASTS) {
      el.firstElementChild?.remove?.()
    }

    if (Number.isFinite(duration) && duration > 0) {
      timer = setTimeout(() => dismiss(item, timer), duration)
      timers.add(timer)
    }
    return () => dismiss(item, timer)
  }

  function clear() {
    for (const t of timers) clearTimeout(t)
    timers.clear()
    if (el) el.innerHTML = ''
  }

  return { show, clear, destroy: clear }
}

function getDialogHost() {
  return document.querySelector?.('#guest-site') || document.body
}

export function openDialog({
  title = '',
  body = '',
  submitLabel = 'Lưu',
  cancelLabel = 'Hủy',
  danger = false,
  onSubmit
} = {}) {
  const host = getDialogHost()
  if (!host || typeof document?.createElement !== 'function') return null

  const opener = document.activeElement
  const dialog = document.createElement('dialog')
  dialog.className = 'gs-dialog'
  dialog.setAttribute('aria-labelledby', 'gs-dialog-title')
  dialog.innerHTML = `<form class="gs-dialog-form" novalidate>
    <div class="gs-dialog-head">
      <h2 id="gs-dialog-title">${esc(title)}</h2>
      <button type="button" class="gs-btn gs-btn--quiet gs-btn--icon" data-dialog-close aria-label="Đóng">${icon('xmark')}</button>
    </div>
    <fieldset class="gs-dialog-body">${body}</fieldset>
    <p class="gs-dialog-error" role="alert"></p>
    <div class="gs-dialog-foot">
      <button type="button" class="gs-btn gs-btn--plain" data-dialog-cancel>${esc(cancelLabel)}</button>
      <button type="submit" class="gs-btn ${danger ? 'gs-btn--danger' : 'gs-btn--primary'}">${esc(submitLabel)}</button>
    </div>
  </form>`

  const form = dialog.querySelector('form')
  const fieldset = dialog.querySelector('fieldset')
  const closeBtn = dialog.querySelector('[data-dialog-close]')
  const cancelBtn = dialog.querySelector('[data-dialog-cancel]')
  const submitBtn = dialog.querySelector('[type="submit"]')
  const errorBox = dialog.querySelector('[role="alert"]')
  let busy = false
  let finalized = false

  const finalizeDialog = () => {
    if (finalized) return
    finalized = true
    dialog.remove?.()
    if (opener && opener.isConnected !== false) opener.focus?.({ preventScroll: true })
  }

  const setBusy = state => {
    busy = state
    if (fieldset) fieldset.disabled = state
    if (closeBtn) closeBtn.disabled = state
    if (cancelBtn) cancelBtn.disabled = state
    if (submitBtn) submitBtn.disabled = state
  }

  const close = () => {
    if (busy) return
    dialog.close?.()
    finalizeDialog()
  }

  dialog.addEventListener('cancel', e => {
    if (busy) e.preventDefault()
  })
  dialog.addEventListener('click', e => {
    if (e.target === dialog && !busy) close()
  })
  dialog.addEventListener('close', finalizeDialog)
  closeBtn?.addEventListener('click', close)
  cancelBtn?.addEventListener('click', close)

  form?.addEventListener('submit', async e => {
    e.preventDefault()
    if (busy) return
    const values = {}
    if (typeof FormData === 'function') {
      for (const [k, v] of new FormData(form).entries()) {
        values[k] = typeof v === 'string' ? v.trim() : v
      }
    }
    if (errorBox) errorBox.textContent = ''
    setBusy(true)
    try {
      const result = await onSubmit?.(values, form, dialog)
      if (result === false) {
        setBusy(false)
        return
      }
      setBusy(false)
      dialog.close?.()
      finalizeDialog()
    } catch (err) {
      setBusy(false)
      if (errorBox) errorBox.textContent = message(err)
    }
  })

  host.appendChild(dialog)
  dialog.showModal?.()
  return dialog
}

export function confirmDialog({
  title = 'Xác nhận',
  body = '',
  text = '',
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy',
  danger = false,
  requireText = '',
  onConfirm
} = {}) {
  return new Promise(resolve => {
    const host = getDialogHost()
    if (!host || typeof document?.createElement !== 'function') {
      resolve(false)
      return
    }
    const opener = document.activeElement
    const dialog = document.createElement('dialog')
    dialog.className = 'gs-dialog gs-confirm-dialog'
    dialog.setAttribute('aria-labelledby', 'gs-confirm-title')

    const bodyHtml = text ? `<p>${esc(text)}</p>` : body
    const requireHtml = requireText
      ? `<label class="gs-field">
          <span>Nhập <strong>${esc(requireText)}</strong> để xác nhận</span>
          <input type="text" class="gs-input" name="confirmText" autocomplete="off" required>
        </label>`
      : ''

    dialog.innerHTML = `<form class="gs-dialog-form" novalidate>
      <div class="gs-dialog-head">
        <h2 id="gs-confirm-title">${esc(title)}</h2>
        <button type="button" class="gs-btn gs-btn--quiet gs-btn--icon" data-dialog-close aria-label="Đóng">${icon('xmark')}</button>
      </div>
      <fieldset class="gs-dialog-body">${bodyHtml}${requireHtml}</fieldset>
      <p class="gs-dialog-error" role="alert"></p>
      <div class="gs-dialog-foot">
        <button type="button" class="gs-btn gs-btn--plain" data-dialog-cancel>${esc(cancelLabel)}</button>
        <button type="submit" class="gs-btn ${danger ? 'gs-btn--danger' : 'gs-btn--primary'}"${requireText ? ' disabled' : ''}>${esc(confirmLabel)}</button>
      </div>
    </form>`

    const form = dialog.querySelector('form')
    const fieldset = dialog.querySelector('fieldset')
    const closeBtn = dialog.querySelector('[data-dialog-close]')
    const cancelBtn = dialog.querySelector('[data-dialog-cancel]')
    const submitBtn = dialog.querySelector('[type="submit"]')
    const errorBox = dialog.querySelector('[role="alert"]')
    const matchInput = requireText ? dialog.querySelector('[name="confirmText"]') : null
    let busy = false
    let settled = false
    let finalized = false

    const finalizeDialog = () => {
      if (finalized) return
      finalized = true
      dialog.remove?.()
      if (opener && opener.isConnected !== false) opener.focus?.({ preventScroll: true })
    }

    const finish = result => {
      if (settled) return
      settled = true
      resolve(result)
    }

    const syncMatch = () => {
      if (!requireText || !submitBtn || !matchInput) return
      submitBtn.disabled = busy || matchInput.value.trim() !== String(requireText).trim()
    }
    matchInput?.addEventListener('input', syncMatch)

    const setBusy = state => {
      busy = state
      if (fieldset) fieldset.disabled = state
      if (closeBtn) closeBtn.disabled = state
      if (cancelBtn) cancelBtn.disabled = state
      if (submitBtn) submitBtn.disabled = state || (Boolean(requireText) && matchInput?.value.trim() !== String(requireText).trim())
    }

    const cancelClose = () => {
      if (busy) return
      dialog.close?.()
      finalizeDialog()
      finish(false)
    }

    dialog.addEventListener('cancel', e => {
      if (busy) {
        e.preventDefault()
        return
      }
      finish(false)
    })
    dialog.addEventListener('click', e => {
      if (e.target === dialog && !busy) cancelClose()
    })
    dialog.addEventListener('close', () => {
      finalizeDialog()
      finish(false)
    })
    closeBtn?.addEventListener('click', cancelClose)
    cancelBtn?.addEventListener('click', cancelClose)

    form?.addEventListener('submit', async e => {
      e.preventDefault()
      if (busy) return
      if (requireText && matchInput?.value.trim() !== String(requireText).trim()) {
        if (errorBox) errorBox.textContent = `Vui lòng nhập đúng "${requireText}".`
        return
      }
      if (errorBox) errorBox.textContent = ''
      setBusy(true)
      try {
        if (typeof onConfirm === 'function') {
          const ok = await onConfirm()
          if (ok === false) {
            setBusy(false)
            return
          }
        }
        setBusy(false)
        finish(true)
        dialog.close?.()
        finalizeDialog()
      } catch (err) {
        setBusy(false)
        if (errorBox) errorBox.textContent = message(err)
      }
    })

    host.appendChild(dialog)
    dialog.showModal?.()
  })
}

export async function flipSwitch(input, save, { toast, onSaved } = {}) {
  if (!input || input.disabled) return false
  const next = Boolean(input.checked)
  const prev = !next
  const notify = typeof toast === 'function' ? toast : toast?.show?.bind(toast)
  input.disabled = true
  try {
    const result = await save(next)
    if (input.isConnected === false) return true
    onSaved?.(next, result)
    return true
  } catch (err) {
    if (input.isConnected !== false) {
      input.checked = prev
    }
    notify?.(message(err), {
      tone: 'error',
      actionLabel: 'Thử lại',
      onAction: () => {
        if (input.isConnected === false || input.disabled) return false
        input.checked = next
        return flipSwitch(input, save, { toast, onSaved })
      }
    })
    return false
  } finally {
    if (input.isConnected !== false) {
      input.disabled = false
    }
  }
}
