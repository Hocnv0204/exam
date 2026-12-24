import { api } from '../../api.js'
import { escapeHtml as esc } from '../../utils/curriculum-search.js'
import { findBranch, words } from '../../utils/guest-catalog.js'
import { matchPdf, titleKey } from '../../utils/guest-file-match.js'
import { checkPdf, KINDS } from './documents.js'
import {
  button, chip, dateTime, failure, icon, loading, message, number, size, toggle
} from './ui.js'

if (typeof document !== 'undefined' && document.head) {
  import('../../../css/admin-pro/pages/guest-site-upload.css')
}

const DEFAULT_CONCURRENCY = 3
const TITLE_CHECK_DEBOUNCE_MS = 400
const TITLE_CHECK_BATCH_LIMIT = 200
const quiet = { silent: true }

const defaultUuid = () => globalThis.crypto?.randomUUID?.()
  || `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`

export function documentsHrefFromParams(params) {
  const sp = new URLSearchParams({ tab: 'documents' })
  for (const key of ['classId', 'chapterId', 'lessonId']) {
    const val = typeof params?.get === 'function' ? params.get(key) : params?.[key]
    if (val) sp.set(key, String(val))
  }
  return `#admin-guest-portal?${sp.toString()}`
}

export function resolveDefaultPlace(params, places) {
  const get = key => (typeof params?.get === 'function' ? params.get(key) : params?.[key]) || ''
  const { place, chapter, lesson } = findBranch(places, {
    classId: get('classId'),
    chapterId: get('chapterId'),
    lessonId: get('lessonId')
  })
  return {
    classId: place ? place.id : '',
    chapterId: chapter ? chapter.id : '',
    lessonId: lesson ? lesson.id : ''
  }
}

export function createQueueItem(file, catalog, places, defaultPlace = {}, id = defaultUuid()) {
  const guessed = matchPdf(file?.name || '', catalog)
  let classId = guessed.classId ?? ''
  let chapterId = guessed.chapterId ?? ''
  let lessonId = guessed.lessonId ?? ''

  if (!classId && defaultPlace?.classId) {
    classId = defaultPlace.classId
    chapterId = defaultPlace.chapterId || ''
    lessonId = defaultPlace.lessonId || ''
  } else if (classId && !chapterId && defaultPlace?.classId && String(defaultPlace.classId) === String(classId) && defaultPlace.chapterId) {
    chapterId = defaultPlace.chapterId
    lessonId = defaultPlace.lessonId || ''
  } else if (classId && chapterId && !lessonId && defaultPlace?.classId && String(defaultPlace.classId) === String(classId) && String(defaultPlace.chapterId) === String(chapterId) && defaultPlace.lessonId) {
    lessonId = defaultPlace.lessonId
  }

  const branch = findBranch(places, { classId, chapterId, lessonId })
  return {
    id,
    file,
    title: guessed.title || '',
    classId: branch.place ? branch.place.id : '',
    chapterId: branch.chapter ? branch.chapter.id : '',
    lessonId: branch.lesson ? branch.lesson.id : '',
    kind: Object.hasOwn(KINDS, guessed.kind) ? guessed.kind : 'EXERCISE',
    url: '',
    state: 'pending',
    progress: null,
    error: '',
    serverMatch: null,
    duplicateChoice: null,
    resolvedTitleKey: '',
    replaced: false
  }
}

export function applyBulkToItems(items, places, { classId = '', kind = '' } = {}) {
  const validClass = classId ? findBranch(places, { classId }).place : null
  const validKind = kind && Object.hasOwn(KINDS, kind) ? kind : ''
  let updated = 0

  for (const item of items || []) {
    if (!item || item.state === 'done' || item.state === 'uploading') continue
    let changed = false
    if (validClass) {
      const sameClass = String(item.classId) === String(validClass.id)
      item.classId = validClass.id
      if (!sameClass) {
        const kept = findBranch(places, { classId: validClass.id, chapterId: item.chapterId, lessonId: item.lessonId })
        item.chapterId = kept.chapter ? kept.chapter.id : ''
        item.lessonId = kept.lesson ? kept.lesson.id : ''
      }
      changed = true
    }
    if (validKind) {
      item.kind = validKind
      changed = true
    }
    if (changed) updated++
  }
  return updated
}

export function findBatchDuplicateKeys(items) {
  const counts = new Map()
  for (const item of items || []) {
    if (!item || item.state === 'done') continue
    const key = titleKey(item.title)
    if (!key) continue
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  const dups = new Set()
  for (const [key, count] of counts) {
    if (count > 1) dups.add(key)
  }
  return dups
}

export function itemStatus(item, places, batchDupKeys = new Set()) {
  if (item.state === 'done') {
    return { code: 'done', label: 'Đã đăng', tone: 'ok', icon: 'circle-check' }
  }
  if (item.state === 'uploading') {
    const hasPct = Number.isFinite(item.progress) && item.progress >= 0
    return {
      code: 'uploading',
      label: hasPct ? `Đang tải ${Math.round(item.progress)}%` : 'Đang tải',
      tone: 'blue',
      icon: 'spinner fa-spin'
    }
  }
  const { place, chapter } = findBranch(places, { classId: item.classId, chapterId: item.chapterId })
  if (!place || !chapter) {
    return { code: 'needs-chapter', label: `Cần chọn ${words(place).chapter.toLowerCase()}`, tone: 'warn', icon: 'triangle-exclamation' }
  }
  if (!String(item.title || '').trim()) {
    return { code: 'needs-title', label: 'Cần nhập tên', tone: 'warn', icon: 'triangle-exclamation' }
  }
  const key = titleKey(item.title)
  const isBatchDup = Boolean(key) && batchDupKeys.has(key)
  const isUnresolvedServerDup = Boolean(item.serverMatch) && !['replace', 'add-new'].includes(item.duplicateChoice)
  if (isBatchDup || isUnresolvedServerDup) {
    return { code: 'duplicate', label: 'Trùng tên', tone: 'warn', icon: 'triangle-exclamation' }
  }
  if (item.state === 'error') {
    return {
      code: 'error',
      label: `Lỗi: ${item.error || 'Không thể lưu tệp.'}`,
      tone: 'danger',
      icon: 'circle-xmark'
    }
  }
  return { code: 'ready', label: 'Sẵn sàng', tone: 'ok', icon: 'check' }
}

export function summarizeItems(items, places) {
  const batchDupKeys = findBatchDuplicateKeys(items)
  const summary = {
    total: items.length,
    readyCount: 0,
    errorCount: 0,
    doneCount: 0,
    uploadingCount: 0,
    needsReviewCount: 0,
    duplicateCount: 0
  }
  for (const item of items) {
    const st = itemStatus(item, places, batchDupKeys)
    if (st.code === 'done') summary.doneCount++
    else if (st.code === 'uploading') summary.uploadingCount++
    else if (st.code === 'ready') summary.readyCount++
    else if (st.code === 'error') summary.errorCount++
    else {
      summary.needsReviewCount++
      if (st.code === 'duplicate') summary.duplicateCount++
    }
  }
  return summary
}

function renderPlaceOptions(places, selectedId, placeholderLabel) {
  const list = Array.isArray(places) ? places : []
  const classes = list.filter(p => p.kind !== 'track')
  const tracks = list.filter(p => p.kind === 'track')
  const opts = group => group.map(p =>
    `<option value="${esc(p.id)}"${String(p.id) === String(selectedId) ? ' selected' : ''}>${esc(p.name)}</option>`
  ).join('')
  return `${!selectedId ? `<option value="" selected>${esc(placeholderLabel)}</option>` : ''}
    ${classes.length ? `<optgroup label="Theo lớp">${opts(classes)}</optgroup>` : ''}
    ${tracks.length ? `<optgroup label="Kì thi riêng">${opts(tracks)}</optgroup>` : ''}`
}

function renderChapterSelect(item, place, disabled) {
  const chapters = place?.chapters || []
  const placeholder = place?.kind === 'track' ? 'Chọn phần thi' : 'Chọn chương'
  const opts = chapters.map(ch => {
    const label = ch.hidden ? `${ch.name} (đang ẩn)` : ch.name
    return `<option value="${esc(ch.id)}"${String(ch.id) === String(item.chapterId) ? ' selected' : ''}>${esc(label)}</option>`
  }).join('')
  return `<select class="gs-select${!item.chapterId ? ' is-warn' : ''}" data-field="chapterId" aria-label="Chương hoặc phần thi"${disabled || !place ? ' disabled' : ''}>
    ${!item.chapterId ? `<option value="" selected>${esc(placeholder)}</option>` : ''}
    ${opts}
  </select>`
}

function renderLessonSelect(item, place, chapter, disabled) {
  const w = words(place)
  const lessons = chapter?.lessons || []
  const opts = lessons.map(l =>
    `<option value="${esc(l.id)}"${String(l.id) === String(item.lessonId) ? ' selected' : ''}>${esc(l.name)}</option>`
  ).join('')
  return `<select class="gs-select" data-field="lessonId" aria-label="Bài học hoặc chủ đề"${disabled || !chapter ? ' disabled' : ''}>
    <option value=""${!item.lessonId ? ' selected' : ''}>${esc(w.whole)}</option>
    ${opts}
  </select>`
}

function renderKindSelect(item, disabled) {
  const opts = Object.entries(KINDS).map(([val, label]) =>
    `<option value="${esc(val)}"${val === item.kind ? ' selected' : ''}>${esc(label)}</option>`
  ).join('')
  return `<select class="gs-select" data-field="kind" aria-label="Loại"${disabled ? ' disabled' : ''}>${opts}</select>`
}

export function renderStatusCell(item, places, batchDupKeys) {
  const st = itemStatus(item, places, batchDupKeys)
  const locked = item.state === 'uploading' || item.state === 'done'
  let note = ''
  if (st.code === 'ready' && item.serverMatch && item.duplicateChoice) {
    const choiceText = item.duplicateChoice === 'replace' ? 'Sẽ thay tệp cũ' : 'Sẽ đăng thêm'
    note = `<div class="gsu-status-note">${esc(choiceText)}${locked ? '' : ` · <button type="button" class="gsu-inline-link" data-act="reset-dup">Đổi</button>`}</div>`
  } else if (st.code === 'done' && item.replaced) {
    note = '<div class="gsu-status-note">Đã thay tệp cũ</div>'
  }
  return `<div class="gsu-status-cell">${chip(st.label, st.tone, st.icon)}${note}</div>`
}

export function renderRowHtml(item, places, batchDupKeys) {
  const locked = item.state === 'uploading' || item.state === 'done'
  const { place, chapter } = findBranch(places, { classId: item.classId, chapterId: item.chapterId })
  const titleWarn = !String(item.title || '').trim() ? ' is-warn' : ''
  return `<tr data-row-id="${esc(item.id)}"${item.state === 'done' ? ' class="is-done"' : ''}>
    <th scope="row" data-label="Tên hiển thị">
      <input type="text" class="gs-input${titleWarn}" data-field="title" maxlength="120"
        aria-label="Tên tài liệu của ${esc(item.file?.name || '')}" value="${esc(item.title)}"${locked ? ' disabled' : ''}>
      <div class="gsu-file-meta">${esc(item.file?.name || '')} · ${esc(size(item.file?.size || 0))}</div>
    </th>
    <td data-label="Lớp, kì thi">
      <select class="gs-select${!item.classId ? ' is-warn' : ''}" data-field="classId" aria-label="Lớp hoặc kì thi"${locked ? ' disabled' : ''}>
        ${renderPlaceOptions(places, item.classId, 'Chọn mục')}
      </select>
    </td>
    <td data-label="Chương, phần thi" data-cell-chapter>${renderChapterSelect(item, place, locked)}</td>
    <td data-label="Bài, chủ đề" data-cell-lesson>${renderLessonSelect(item, place, chapter, locked)}</td>
    <td data-label="Loại">${renderKindSelect(item, locked)}</td>
    <td data-label="Tình trạng" class="gsu-status-td" data-status-cell>${renderStatusCell(item, places, batchDupKeys)}</td>
    <td>${locked ? '' : button({ label: `Bỏ tệp ${item.file?.name || ''}`, icon: 'xmark', kind: 'quiet', act: 'remove', iconOnly: true })}</td>
  </tr>`
}

export function renderDuplicateBannersHtml(items, batchDupKeys) {
  const bars = []
  const batchGroups = new Map()
  for (const item of items || []) {
    if (!item || item.state === 'done') continue
    const key = titleKey(item.title)
    if (key && batchDupKeys.has(key)) {
      if (!batchGroups.has(key)) batchGroups.set(key, [])
      batchGroups.get(key).push(item)
    }
    if (item.serverMatch && !['replace', 'add-new'].includes(item.duplicateChoice)) {
      const m = item.serverMatch
      const existing = m.existingTitle || item.title
      bars.push(`<div class="gsu-dup-bar" data-dup-row="${esc(item.id)}" role="status">
        ${icon('triangle-exclamation')}
        <span class="gsu-dup-text">“${esc(existing)}” đã có trên site với ${number(m.downloads ?? 0)} lượt tải.</span>
        <div class="gsu-dup-actions">
          ${button({ label: 'Xem tệp cũ', act: 'view-old' })}
          ${button({ label: 'Thay tệp cũ', act: 'dup-replace' })}
          ${button({ label: 'Vẫn đăng thêm', act: 'dup-add-new' })}
        </div>
      </div>`)
    }
  }
  for (const group of batchGroups.values()) {
    bars.push(`<div class="gsu-dup-bar" role="status">
      ${icon('triangle-exclamation')}
      <span class="gsu-dup-text">Có ${number(group.length)} tệp trong lô cùng tên “${esc(group[0].title.trim())}”. Hãy đổi tên hoặc bỏ bớt trước khi đăng.</span>
    </div>`)
  }
  return bars.join('')
}

export function renderFooterHtml(summary, { publishLive = true, documentsHref = '#admin-guest-portal?tab=documents', isUploading = false } = {}) {
  const { total, readyCount, errorCount, doneCount, uploadingCount, needsReviewCount } = summary
  const allDone = total > 0 && doneCount === total

  let headline = ''
  let subtext = 'Tệp lỗi được giữ lại để thử tiếp, không phải chọn lại từ đầu.'
  if (isUploading) {
    headline = `Đang đăng ${number(uploadingCount)} tệp lên Site khách…`
    subtext = 'Tệp đang tải sẽ tiếp tục hoàn tất; không đóng cửa sổ cho đến khi xong.'
  } else if (allDone) {
    headline = `Đã đăng xong ${number(doneCount)} tệp PDF`
    subtext = 'Tất cả tài liệu đã được lưu lên Site khách.'
  } else if (errorCount > 0) {
    const parts = []
    if (doneCount) parts.push(`Đã đăng ${number(doneCount)} tệp`)
    parts.push(`${number(errorCount)} tệp lỗi`)
    if (readyCount) parts.push(`${number(readyCount)} tệp sẵn sàng`)
    if (needsReviewCount) parts.push(`${number(needsReviewCount)} tệp cần xem lại`)
    headline = parts.join(', ')
  } else {
    const parts = []
    if (doneCount) parts.push(`Đã đăng ${number(doneCount)} tệp`)
    parts.push(`${number(readyCount)} tệp sẵn sàng`)
    if (needsReviewCount) parts.push(`${number(needsReviewCount)} tệp cần xem lại`)
    headline = parts.join(', ')
  }

  let primaryHtml = ''
  if (allDone) {
    primaryHtml = button({ label: 'Về Tài liệu', icon: 'check', kind: 'primary', href: documentsHref })
  } else if (isUploading) {
    primaryHtml = button({ label: 'Đang đăng…', icon: 'spinner fa-spin', kind: 'primary', act: 'submit', disabled: true })
  } else if (errorCount > 0 && readyCount === 0) {
    primaryHtml = button({ label: `Thử lại ${number(errorCount)} tệp lỗi`, icon: 'rotate-right', kind: 'primary', act: 'submit' })
  } else if (errorCount > 0 && readyCount > 0) {
    primaryHtml = button({ label: `Đăng ${number(readyCount + errorCount)} tệp (${number(errorCount)} thử lại)`, icon: 'upload', kind: 'primary', act: 'submit' })
  } else {
    primaryHtml = button({
      label: `Đăng ${number(readyCount)} tệp sẵn sàng`,
      icon: 'upload',
      kind: 'primary',
      act: 'submit',
      disabled: readyCount === 0
    })
  }

  return `<div class="gsu-footer">
    <div class="gsu-summary" role="status" aria-live="polite">
      <strong>${esc(headline)}</strong>
      <div class="gsu-summary-sub">${esc(subtext)}</div>
    </div>
    ${allDone ? '' : toggle({ label: 'Công khai ngay', checked: publishLive, showLabel: true, name: 'publishLive', disabled: isUploading })}
    <div class="gsu-footer-actions">
      ${allDone ? '' : button({ label: 'Hủy', href: documentsHref })}
      ${primaryHtml}
    </div>
  </div>`
}

function createRenamedFile(file, uuid) {
  const newName = `${uuid()}.pdf`
  if (typeof File === 'function' && typeof Blob === 'function' && file instanceof Blob) {
    return new File([file], newName, { type: 'application/pdf' })
  }
  return {
    ...file,
    name: newName,
    type: 'application/pdf',
    size: file?.size ?? 0,
    slice: typeof file?.slice === 'function' ? file.slice.bind(file) : undefined
  }
}

export async function runUploadQueue(items, {
  places = [],
  publishLive = true,
  concurrency = DEFAULT_CONCURRENCY,
  upload,
  save,
  checkPdf: validatePdf = checkPdf,
  uuid = defaultUuid,
  isAborted = () => false,
  onUpdate = () => {}
} = {}) {
  const batchDupKeys = findBatchDuplicateKeys(items)
  const candidates = (items || []).filter(item => {
    if (!item || item.state === 'done' || item.state === 'uploading') return false
    const code = itemStatus(item, places, batchDupKeys).code
    return code === 'ready' || code === 'error'
  })
  if (!candidates.length) return { succeeded: 0, failed: 0, skipped: 0 }

  let cursor = 0
  let succeeded = 0
  let failed = 0
  const maxWorkers = Math.max(1, Math.min(Number(concurrency) || DEFAULT_CONCURRENCY, candidates.length))

  async function worker() {
    while (true) {
      if (isAborted()) break
      const index = cursor++
      if (index >= candidates.length) break
      const item = candidates[index]
      // Trong lúc chờ tới lượt, tệp có thể đã bị bỏ khỏi danh sách hoặc bị sửa thành chưa hợp lệ.
      if (!items.includes(item) || item.state === 'done' || item.state === 'uploading') continue
      if (!['ready', 'error'].includes(itemStatus(item, places, findBatchDuplicateKeys(items)).code)) continue

      item.state = 'uploading'
      item.error = ''
      item.progress = null
      onUpdate(item)

      try {
        const title = String(item.title || '').trim()
        if (!title) throw new Error('Hãy nhập tên tài liệu.')
        if (title.length > 120) throw new Error('Tên tài liệu tối đa 120 ký tự.')
        await validatePdf(item.file)

        if (!item.url) {
          const renamed = createRenamedFile(item.file, uuid)
          const uploadedUrl = await upload(renamed, pct => {
            if (Number.isFinite(pct)) {
              item.progress = pct
              onUpdate(item)
            }
          })
          if (!uploadedUrl) throw new Error('Không nhận được địa chỉ của tệp vừa tải.')
          // Giữ URL đã tải để thử lại bước lưu mà không tải lại tệp.
          item.url = uploadedUrl
        }

        if (isAborted()) {
          item.state = 'pending'
          item.progress = null
          onUpdate(item)
          break
        }

        const isReplace = item.duplicateChoice === 'replace' && Boolean(item.serverMatch?.id)
        const payload = {
          ...(isReplace ? { id: item.serverMatch.id } : {}),
          title,
          classId: item.classId,
          chapterId: item.chapterId,
          lessonId: item.lessonId || null,
          kind: item.kind,
          url: item.url,
          sizeBytes: item.file.size,
          ...(isReplace ? {} : { live: Boolean(publishLive) })
        }

        await save(payload, item)
        item.state = 'done'
        item.progress = 100
        item.error = ''
        item.replaced = isReplace
        succeeded++
      } catch (err) {
        item.state = 'error'
        item.progress = null
        item.error = message(err)
        failed++
      }
      onUpdate(item)
    }
  }

  await Promise.all(Array.from({ length: maxWorkers }, () => worker()))
  return { succeeded, failed, skipped: candidates.length - succeeded - failed }
}

export function createTitleChecker({ checkTitles, debounceMs = TITLE_CHECK_DEBOUNCE_MS, onResult, onError } = {}) {
  let timer = 0
  let controller = null
  let currentSeq = 0
  let pending = false

  async function run(items) {
    clearTimeout(timer)
    pending = true
    controller?.abort()
    const mine = new AbortController()
    controller = mine
    const seq = ++currentSeq

    const seen = new Set()
    const titles = []
    for (const item of items || []) {
      if (!item || item.state === 'done') continue
      const t = String(item.title || '').trim()
      if (!t || seen.has(t)) continue
      seen.add(t)
      titles.push(t)
    }

    if (!titles.length) {
      pending = false
      onResult?.({ checkedTitles: seen, matches: [] })
      return
    }

    try {
      const matches = []
      for (let i = 0; i < titles.length; i += TITLE_CHECK_BATCH_LIMIT) {
        if (mine.signal.aborted || seq !== currentSeq) return
        const chunk = titles.slice(i, i + TITLE_CHECK_BATCH_LIMIT)
        const res = await checkTitles(chunk, { signal: mine.signal })
        if (mine.signal.aborted || seq !== currentSeq) return
        if (Array.isArray(res?.matches)) matches.push(...res.matches)
      }
      if (mine.signal.aborted || seq !== currentSeq) return
      pending = false
      onResult?.({ checkedTitles: seen, matches })
    } catch (err) {
      if (mine.signal.aborted || seq !== currentSeq) return
      pending = false
      onError?.(err)
    }
  }

  function schedule(items, { immediate = false } = {}) {
    clearTimeout(timer)
    pending = true
    if (immediate) {
      void run(items)
      return
    }
    timer = setTimeout(() => { void run(items) }, debounceMs)
  }

  function cancel() {
    clearTimeout(timer)
    pending = false
    controller?.abort()
    currentSeq++
  }

  return { schedule, run, cancel, isPending: () => pending }
}

export function applyTitleMatches(items, { checkedTitles, matches }) {
  const byKey = new Map()
  for (const m of matches || []) {
    if (!m) continue
    // Backend xếp bản mới nhất trước; giữ bản đầu tiên.
    for (const key of [titleKey(m.title || ''), titleKey(m.existingTitle || '')]) {
      if (key && !byKey.has(key)) byKey.set(key, m)
    }
  }
  let changed = false
  for (const item of items || []) {
    if (!item || item.state === 'done') continue
    const trimmed = String(item.title || '').trim()
    if (!checkedTitles.has(trimmed)) continue
    const key = titleKey(trimmed)
    const hit = byKey.get(key) || null
    if (hit) {
      const keepChoice = item.serverMatch?.id === hit.id && item.resolvedTitleKey === key
      if (item.serverMatch?.id !== hit.id || item.serverMatch?.downloads !== hit.downloads) changed = true
      item.serverMatch = hit
      if (!keepChoice) {
        item.duplicateChoice = null
        item.resolvedTitleKey = ''
      }
    } else if (item.serverMatch) {
      item.serverMatch = null
      item.duplicateChoice = null
      item.resolvedTitleKey = ''
      changed = true
    }
  }
  return changed
}

/** Tải lên kho tệp; đổi lỗi kỹ thuật của kho thành câu người dùng hiểu được. */
async function uploadPdf(file) {
  try {
    return await api.uploadFile(file)
  } catch (err) {
    if (err instanceof TypeError) throw new Error('Mất kết nối khi tải tệp. Hãy kiểm tra mạng rồi thử lại.')
    if (/^Upload to R2 failed/.test(err?.message || '')) throw new Error('Kho lưu trữ chưa nhận được tệp. Hãy thử lại.')
    throw err
  }
}

export function shouldConfirmLeave(items, isUploading) {
  if (isUploading) return true
  return (items || []).some(item => item && item.state !== 'done')
}

function safeHrefUrl(raw) {
  if (!raw || typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) return trimmed
  return ''
}

function openOldDocumentDialog(match, places, signal) {
  const host = document.querySelector?.('#guest-site') || document.body
  if (!host || typeof document?.createElement !== 'function') return
  const opener = document.activeElement
  const branch = findBranch(places, match)
  const where = [branch.place?.name, branch.chapter?.name, branch.lesson?.name].filter(Boolean).join(' · ') || 'Chưa rõ vị trí'
  const dialog = document.createElement('dialog')
  dialog.className = 'gs-dialog'
  dialog.setAttribute('aria-labelledby', 'gsu-old-doc-title')

  const renderLink = url => {
    const safeUrl = safeHrefUrl(url)
    return safeUrl
      ? `<a class="gs-btn gs-btn--primary" href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer">${icon('arrow-up-right-from-square')} <span>Mở tệp PDF</span></a>`
      : ''
  }

  dialog.innerHTML = `<div class="gs-dialog-form">
    <div class="gs-dialog-head">
      <h2 id="gsu-old-doc-title">Tài liệu đã có trên site</h2>
      <button type="button" class="gs-btn gs-btn--quiet gs-btn--icon" data-old-close aria-label="Đóng">${icon('xmark')}</button>
    </div>
    <div class="gs-dialog-body">
      <p><strong>${esc(match.existingTitle || '')}</strong></p>
      <dl class="gsu-old-meta">
        <div class="gsu-old-row"><dt>Vị trí</dt><dd>${esc(where)}</dd></div>
        <div class="gsu-old-row"><dt>Lượt tải</dt><dd>${esc(number(match.downloads ?? 0))}</dd></div>
        <div class="gsu-old-row"><dt>Trạng thái</dt><dd>${match.live ? 'Công khai' : 'Đã ẩn'}</dd></div>
        ${match.createdAt ? `<div class="gsu-old-row"><dt>Ngày đăng</dt><dd>${esc(dateTime(match.createdAt, { withTime: false }))}</dd></div>` : ''}
      </dl>
      <div data-old-link-slot>${match.url ? '' : '<span class="gsu-status-note">Đang lấy liên kết tệp PDF…</span>'}</div>
    </div>
    <div class="gs-dialog-foot">
      <button type="button" class="gs-btn gs-btn--plain" data-old-close>Đóng</button>
      <span data-old-action>${renderLink(match.url)}</span>
    </div>
  </div>`

  let finalized = false
  const life = new AbortController()
  const close = () => {
    if (finalized) return
    finalized = true
    life.abort()
    dialog.close?.()
    dialog.remove?.()
    if (opener && opener.isConnected !== false) opener.focus?.({ preventScroll: true })
  }
  dialog.addEventListener('cancel', close, { signal: life.signal })
  dialog.addEventListener('close', close, { signal: life.signal })
  dialog.addEventListener('click', e => {
    if (e.target === dialog || e.target?.closest?.('[data-old-close]')) close()
  }, { signal: life.signal })
  signal?.addEventListener('abort', close, { once: true })

  host.appendChild(dialog)
  dialog.showModal?.()

  if (!match.url && match.id) {
    api.guestList('documents', { admin: true, id: match.id }, { signal: life.signal, ...quiet })
      .then(data => {
        if (life.signal.aborted || finalized) return
        const doc = (data?.items || []).find(d => String(d.id) === String(match.id)) || data?.items?.[0]
        const slot = dialog.querySelector('[data-old-link-slot]')
        const action = dialog.querySelector('[data-old-action]')
        if (doc?.url) {
          match.url = doc.url
          if (slot) slot.innerHTML = ''
          if (action) action.innerHTML = renderLink(doc.url)
        } else if (slot) {
          slot.innerHTML = '<span class="gsu-status-note">Không tìm thấy đường dẫn PDF của tài liệu cũ.</span>'
        }
      })
      .catch(err => {
        if (life.signal.aborted || finalized) return
        const slot = dialog.querySelector('[data-old-link-slot]')
        if (slot) slot.innerHTML = `<span class="gsu-status-note">${esc(message(err))}</span>`
      })
  }
}

export async function mount(ctx) {
  const docsHref = documentsHrefFromParams(ctx.params)
  const drawHead = () => {
    ctx.setHead({
      title: 'Tải nhiều PDF',
      subtitle: 'Mỗi tệp có chương và bài riêng, không còn phải tải từng nhóm.'
    })
    ctx.head?.insertAdjacentHTML?.(
      'afterbegin',
      `<div class="gsu-back-wrap"><a class="gsu-back" href="${esc(docsHref)}">${icon('chevron-left')}<span>Tài liệu</span></a></div>`
    )
  }
  drawHead()

  let catalogData = null
  let places = []

  async function initCatalog() {
    if (ctx.body) ctx.body.innerHTML = loading('Đang tải danh mục…')
    try {
      catalogData = await ctx.catalog()
      if (!ctx.alive()) return false
      places = await ctx.places()
      if (!ctx.alive()) return false
      return true
    } catch (err) {
      if (!ctx.alive()) return false
      if (ctx.body) ctx.body.innerHTML = failure({ text: message(err) })
      return false
    }
  }

  let catalogReady = await initCatalog()
  if (!ctx.alive()) return

  const items = []
  let publishLive = true
  let isUploading = false
  let queueAborted = false
  let leaveConfirmed = false
  let leaveDialogOpen = false
  let dragDepth = 0

  const defaultPlace = () => resolveDefaultPlace(ctx.params, places)

  const titleChecker = createTitleChecker({
    checkTitles: (titles, options) => api.guestAction('check-titles', { titles }, { ...quiet, ...options }),
    debounceMs: TITLE_CHECK_DEBOUNCE_MS,
    onResult: res => {
      if (!ctx.alive()) return
      applyTitleMatches(items, res)
      refreshStatusesAndFooter()
    },
    onError: () => {
      // Cảnh báo trùng tên không chặn việc tải lên.
    }
  })

  const $ = selector => ctx.body?.querySelector(selector)

  function renderWorkspace() {
    if (!ctx.body) return
    ctx.body.innerHTML = `
      <div class="gsu-top">
        <label class="gsu-dropzone" data-dropzone>
          <span class="gsu-dropzone-icon">${icon('upload')}</span>
          <span class="gsu-dropzone-copy">
            <strong>Kéo thả PDF vào đây hoặc bấm để chọn</strong>
            <span>Lớp hoặc kì thi, chương, bài và loại được đoán từ tên tệp. Bạn chỉ sửa chỗ sai.</span>
          </span>
          <input type="file" class="gsu-file-input" multiple accept=".pdf,application/pdf" aria-label="Chọn tệp PDF">
        </label>
        <section class="gsu-bulk-card" aria-label="Áp dụng cho mọi tệp">
          <b class="gsu-bulk-title">Áp dụng cho mọi tệp</b>
          <div class="gsu-bulk-controls">
            <select class="gs-select" name="bulkClassId" aria-label="Môn và lớp cho mọi tệp">
              ${renderPlaceOptions(places, '', 'Lớp, kì thi: giữ nguyên')}
            </select>
            <select class="gs-select" name="bulkKind" aria-label="Loại cho mọi tệp">
              <option value="" selected>Loại: giữ nguyên</option>
              ${Object.entries(KINDS).map(([val, label]) => `<option value="${esc(val)}">${esc(label)}</option>`).join('')}
            </select>
            ${button({ label: 'Áp dụng', act: 'apply-bulk' })}
          </div>
        </section>
      </div>
      <div data-board></div>`
    renderBoard()
  }

  function renderBoard() {
    const board = $('[data-board]')
    if (!board) return
    if (!items.length) {
      board.innerHTML = '<div class="gsu-empty-hint">Chưa có tệp PDF nào. Kéo thả hoặc bấm chọn tệp ở trên để bắt đầu.</div>'
      return
    }
    const batchDupKeys = findBatchDuplicateKeys(items)
    const summary = summarizeItems(items, places)
    board.innerHTML = `<section class="gsu-panel" aria-label="Danh sách tệp sắp tải lên">
      <div class="gsu-table-wrap">
        <table class="gsu-table" aria-label="Tệp sắp tải lên">
          <thead>
            <tr>
              <th scope="col" style="width:26%">Tên hiển thị</th>
              <th scope="col" style="width:12%">Lớp, kì thi</th>
              <th scope="col" style="width:16%">Chương, phần thi</th>
              <th scope="col" style="width:14%">Bài, chủ đề</th>
              <th scope="col" style="width:12%">Loại</th>
              <th scope="col" style="width:15%">Tình trạng</th>
              <th scope="col" style="width:5%"><span class="gs-sr">Bỏ tệp</span></th>
            </tr>
          </thead>
          <tbody data-tbody>
            ${items.map(item => renderRowHtml(item, places, batchDupKeys)).join('')}
          </tbody>
        </table>
      </div>
      <div class="gsu-dup-list" data-duplicates>${renderDuplicateBannersHtml(items, batchDupKeys)}</div>
      <div data-footer>${renderFooterHtml(summary, { publishLive, documentsHref: docsHref, isUploading })}</div>
    </section>`
  }

  function refreshStatusesAndFooter() {
    if (!items.length) return
    const batchDupKeys = findBatchDuplicateKeys(items)
    for (const item of items) {
      const tr = ctx.body?.querySelector(`tr[data-row-id="${item.id}"]`)
      if (!tr) continue
      const cell = tr.querySelector('[data-status-cell]')
      if (cell) cell.innerHTML = renderStatusCell(item, places, batchDupKeys)
    }
    const dupEl = $('[data-duplicates]')
    if (dupEl) dupEl.innerHTML = renderDuplicateBannersHtml(items, batchDupKeys)
    const footEl = $('[data-footer]')
    if (footEl) footEl.innerHTML = renderFooterHtml(summarizeItems(items, places), { publishLive, documentsHref: docsHref, isUploading })
  }

  function patchRowDom(item, focusField = '') {
    const tr = ctx.body?.querySelector(`tr[data-row-id="${item.id}"]`)
    if (!tr) return
    const batchDupKeys = findBatchDuplicateKeys(items)
    const focusKey = focusField
    tr.outerHTML = renderRowHtml(item, places, batchDupKeys)
    const newTr = ctx.body?.querySelector(`tr[data-row-id="${item.id}"]`)
    if (focusKey && newTr) {
      newTr.querySelector(`[data-field="${focusKey}"]`)?.focus({ preventScroll: true })
    }
    refreshStatusesAndFooter()
  }

  function syncDropzoneBusy(busy) {
    const dropzone = $('[data-dropzone]')
    const fileInput = $('.gsu-file-input')
    const bulkBtn = $('[data-act="apply-bulk"]')
    const bulkClass = $('[name="bulkClassId"]')
    const bulkKind = $('[name="bulkKind"]')
    dropzone?.classList.toggle('is-disabled', busy)
    if (fileInput) fileInput.disabled = busy
    if (bulkBtn) bulkBtn.disabled = busy
    if (bulkClass) bulkClass.disabled = busy
    if (bulkKind) bulkKind.disabled = busy
  }

  function addFiles(fileList) {
    if (isUploading || !catalogReady) return
    const files = [...(fileList || [])]
    if (!files.length) return
    const def = defaultPlace()
    const skipped = []
    let added = 0
    for (const file of files) {
      const exists = items.some(it =>
        it.state !== 'done'
        && it.file?.name === file.name
        && it.file?.size === file.size
        && it.file?.lastModified === file.lastModified
      )
      if (exists) {
        skipped.push(file.name)
        continue
      }
      items.push(createQueueItem(file, catalogData, places, def))
      added++
    }
    if (skipped.length) {
      ctx.toast(`Đã bỏ qua tệp trùng trong danh sách: ${skipped.join(', ')}`, { tone: 'warn' })
    }
    if (added) {
      renderBoard()
      titleChecker.schedule(items, { immediate: true })
    }
  }

  async function startUpload() {
    if (isUploading || !catalogReady) return
    const summaryBefore = summarizeItems(items, places)
    if (summaryBefore.readyCount === 0 && summaryBefore.errorCount === 0) return

    isUploading = true
    queueAborted = false
    syncDropzoneBusy(true)
    renderBoard()

    // Vừa đổi tên rồi bấm đăng ngay: chờ kiểm tra trùng tên để không bỏ qua cảnh báo.
    if (titleChecker.isPending()) await titleChecker.run(items)
    if (!ctx.alive() || queueAborted) return

    const { succeeded, failed } = await runUploadQueue(items, {
      places,
      publishLive,
      concurrency: DEFAULT_CONCURRENCY,
      upload: uploadPdf,
      save: payload => api.guestAction('save-document', payload, quiet),
      checkPdf,
      isAborted: () => queueAborted || !ctx.alive(),
      onUpdate: item => {
        if (!ctx.alive()) return
        const tr = ctx.body?.querySelector(`tr[data-row-id="${item.id}"]`)
        if (tr) {
          const locked = item.state === 'uploading' || item.state === 'done'
          tr.classList.toggle('is-done', item.state === 'done')
          for (const el of tr.querySelectorAll('input, select')) el.disabled = locked
          const removeBtn = tr.querySelector('[data-act="remove"]')
          if (removeBtn) removeBtn.hidden = locked
        }
        refreshStatusesAndFooter()
      }
    })

    if (!ctx.alive()) return
    isUploading = false
    syncDropzoneBusy(false)
    renderBoard()

    if (succeeded > 0) {
      void ctx.catalog({ force: true }).catch(() => {})
    }
    if (failed === 0 && succeeded > 0) {
      ctx.toast(`Đã đăng ${number(succeeded)} tệp PDF lên Site khách.`, { tone: 'ok' })
    } else if (failed > 0 && succeeded > 0) {
      ctx.toast(`Đã đăng ${number(succeeded)} tệp, còn ${number(failed)} tệp lỗi cần thử lại.`, { tone: 'warn' })
    } else if (failed > 0) {
      ctx.toast(`${number(failed)} tệp gặp lỗi. Kiểm tra thông báo ở từng dòng rồi thử lại.`, { tone: 'error' })
    } else if (summarizeItems(items, places).duplicateCount) {
      ctx.toast('Có tệp trùng tên. Hãy chọn cách xử lý ở cuối danh sách rồi đăng.', { tone: 'warn' })
    }
  }

  const onBeforeUnload = event => {
    if (!shouldConfirmLeave(items, isUploading)) return
    event.preventDefault()
    event.returnValue = ''
  }

  const routeLeaveGuard = (newHash, oldUrl) => {
    if (leaveConfirmed || !shouldConfirmLeave(items, isUploading)) return true
    if (leaveDialogOpen) return false
    leaveDialogOpen = true
    const backUrl = oldUrl || `#admin-guest-portal?${ctx.params.toString()}`
    try { window.history?.pushState?.(null, '', backUrl) } catch { /* noop */ }
    ctx.confirm({
      title: isUploading ? 'Dừng tải tài liệu và rời trang?' : 'Rời trang tải tài liệu?',
      text: isUploading
        ? 'Có tệp đang được tải lên. Nếu rời trang, các tệp chưa bắt đầu sẽ bị dừng xếp hàng.'
        : 'Vẫn còn tệp chưa đăng trong danh sách. Nếu rời trang, danh sách hiện tại sẽ bị mất.',
      confirmLabel: 'Rời trang',
      cancelLabel: 'Ở lại',
      danger: true
    }).then(allow => {
      leaveDialogOpen = false
      if (!allow || !ctx.alive()) return
      leaveConfirmed = true
      queueAborted = true
      titleChecker.cancel()
      if (window.__routeLeaveGuard === routeLeaveGuard) window.__routeLeaveGuard = null
      window.location.hash = newHash
    })
    return false
  }

  window.addEventListener?.('beforeunload', onBeforeUnload, { signal: ctx.signal })
  window.__routeLeaveGuard = routeLeaveGuard

  const listen = (type, fn) => ctx.body?.addEventListener(type, fn, { signal: ctx.signal })

  // Nhận tệp thả ở bất kỳ đâu trong trang; nếu không chặn, trình duyệt sẽ mở PDF và rời trang.
  const hasFiles = event => [...(event.dataTransfer?.types || [])].includes('Files')
  const markDrag = on => $('[data-dropzone]')?.classList.toggle('is-dragover', on)
  const listenWindow = (type, fn) => window.addEventListener?.(type, fn, { signal: ctx.signal })

  listenWindow('dragenter', event => {
    if (!hasFiles(event)) return
    event.preventDefault()
    dragDepth++
    markDrag(!isUploading)
  })
  listenWindow('dragover', event => {
    if (hasFiles(event)) event.preventDefault()
  })
  listenWindow('dragleave', event => {
    if (!hasFiles(event)) return
    dragDepth = Math.max(0, dragDepth - 1)
    if (!dragDepth) markDrag(false)
  })
  listenWindow('drop', event => {
    if (!hasFiles(event)) return
    event.preventDefault()
    dragDepth = 0
    markDrag(false)
    addFiles(event.dataTransfer.files)
  })

  listen('input', event => {
    const el = event.target
    if (!el?.matches?.('[data-field="title"]')) return
    const tr = el.closest('[data-row-id]')
    const item = items.find(it => it.id === tr?.dataset.rowId)
    if (!item || item.state === 'done' || item.state === 'uploading') return
    item.title = el.value.slice(0, 120)
    el.classList.toggle('is-warn', !item.title.trim())
    if (item.resolvedTitleKey && titleKey(item.title) !== item.resolvedTitleKey) {
      item.duplicateChoice = null
      item.resolvedTitleKey = ''
      item.serverMatch = null
    }
    refreshStatusesAndFooter()
    titleChecker.schedule(items)
  })

  listen('change', event => {
    const el = event.target
    if (el?.matches?.('.gsu-file-input')) {
      addFiles(el.files)
      el.value = ''
      return
    }
    if (el?.name === 'publishLive') {
      publishLive = Boolean(el.checked)
      return
    }
    const field = el?.dataset?.field
    if (!field || field === 'title') return
    const tr = el.closest('[data-row-id]')
    const item = items.find(it => it.id === tr?.dataset.rowId)
    if (!item || item.state === 'done' || item.state === 'uploading') return

    if (field === 'classId') {
      const branch = findBranch(places, { classId: el.value })
      item.classId = branch.place ? branch.place.id : ''
      item.chapterId = ''
      item.lessonId = ''
      patchRowDom(item, 'classId')
    } else if (field === 'chapterId') {
      const branch = findBranch(places, { classId: item.classId, chapterId: el.value })
      item.chapterId = branch.chapter ? branch.chapter.id : ''
      item.lessonId = ''
      patchRowDom(item, 'chapterId')
    } else if (field === 'lessonId') {
      const branch = findBranch(places, { classId: item.classId, chapterId: item.chapterId, lessonId: el.value })
      item.lessonId = branch.lesson ? branch.lesson.id : ''
      refreshStatusesAndFooter()
    } else if (field === 'kind') {
      if (Object.hasOwn(KINDS, el.value)) item.kind = el.value
      refreshStatusesAndFooter()
    }
  })

  listen('click', async event => {
    const btn = event.target?.closest?.('[data-act]')
    if (!btn || btn.disabled) return
    const act = btn.dataset.act

    if (act === 'retry') {
      catalogReady = await initCatalog()
      if (catalogReady && ctx.alive()) renderWorkspace()
      return
    }

    if (act === 'apply-bulk') {
      if (isUploading) return
      const classVal = $('[name="bulkClassId"]')?.value || ''
      const kindVal = $('[name="bulkKind"]')?.value || ''
      if (!classVal && !kindVal) {
        ctx.toast('Hãy chọn lớp, kì thi hoặc loại trước khi áp dụng.', { tone: 'info' })
        return
      }
      if (!items.some(it => it.state !== 'done' && it.state !== 'uploading')) {
        ctx.toast('Chưa có tệp chưa đăng nào để áp dụng.', { tone: 'info' })
        return
      }
      applyBulkToItems(items, places, { classId: classVal, kind: kindVal })
      renderBoard()
      btn.focus({ preventScroll: true })
      return
    }

    if (act === 'remove') {
      const tr = btn.closest('[data-row-id]')
      const idx = items.findIndex(it => it.id === tr?.dataset.rowId)
      if (idx === -1) return
      const item = items[idx]
      if (item.state === 'uploading' || item.state === 'done') return
      items.splice(idx, 1)
      renderBoard()
      titleChecker.schedule(items, { immediate: true })
      const nextRow = items[idx] || items[idx - 1]
      const focusEl = nextRow
        ? ctx.body?.querySelector(`tr[data-row-id="${nextRow.id}"] [data-act="remove"]`)
        : $('.gsu-file-input')
      focusEl?.focus({ preventScroll: true })
      return
    }

    if (act === 'reset-dup') {
      const tr = btn.closest('[data-row-id]')
      const item = items.find(it => it.id === tr?.dataset.rowId)
      if (!item || item.state === 'uploading' || item.state === 'done') return
      item.duplicateChoice = null
      item.resolvedTitleKey = ''
      refreshStatusesAndFooter()
      ctx.body?.querySelector(`[data-dup-row="${item.id}"] [data-act="dup-replace"]`)?.focus({ preventScroll: true })
      return
    }

    if (act === 'view-old' || act === 'dup-replace' || act === 'dup-add-new') {
      const dupBar = btn.closest('[data-dup-row]')
      const item = items.find(it => it.id === dupBar?.dataset.dupRow)
      if (!item || !item.serverMatch) return
      if (act === 'view-old') {
        openOldDocumentDialog(item.serverMatch, places, ctx.signal)
        return
      }
      item.duplicateChoice = act === 'dup-replace' ? 'replace' : 'add-new'
      item.resolvedTitleKey = titleKey(item.title)
      refreshStatusesAndFooter()
      const nextDup = $('[data-duplicates] [data-act="dup-replace"]')
      ;(nextDup || $('[data-footer] [data-act="submit"]'))?.focus({ preventScroll: true })
      return
    }

    if (act === 'submit') {
      void startUpload()
    }
  })

  if (catalogReady) renderWorkspace()

  return () => {
    queueAborted = true
    titleChecker.cancel()
    window.removeEventListener?.('beforeunload', onBeforeUnload)
    if (window.__routeLeaveGuard === routeLeaveGuard) window.__routeLeaveGuard = null
  }
}
