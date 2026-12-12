import { api } from '../api.js'
import { showToast } from '../components/toast.js'
import { mochiConfirm } from '../components/mochi-dialog.js'
import { escapeHtml } from '../utils/download-helper.js'
import { isAdminProUI } from '../ui-flag.js'
import {
  getZaloBotDisplayName,
  DEFAULT_ZALO_BOT_MAX_GROUPS
} from './zalo-bots-modal.js'

if (typeof document !== 'undefined' && document.head) {
  import('../../css/admin-pro/pages/class-zalo.css')
}

export const ZALO_DAY_LABELS = [
  'Thứ 2',
  'Thứ 3',
  'Thứ 4',
  'Thứ 5',
  'Thứ 6',
  'Thứ 7',
  'Chủ nhật'
]

export const MAX_SCHEDULE_SLOTS = 14
export const MAX_SLOT_NOTE_LENGTH = 200
export const SCHEDULE_ROW_SELECTOR = '.zalo-schedule-row'
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/

export const ZALO_REMINDER_SWITCHES = [
  { key: 'remindHomework', label: 'Nhắc bài tập đến hạn (07:00, 12:00, 20:00 — bài hạn trong 3 ngày)' },
  { key: 'remindSchedule', label: 'Nhắc lịch học (trước 1 tiếng và 30 phút)' },
  { key: 'notifyNewHomework', label: 'Thông báo khi có bài mới (mỗi bài 1 lần)' },
  { key: 'notifyMeetCreated', label: 'Tự động gửi link Google Meet khi tạo thành công' }
]

export function buildLinkCommand(code) {
  const normalized = String(code ?? '').trim().toUpperCase()
  return normalized ? `/link ${normalized}` : ''
}

export function formatCountdown(expiresAt, nowMs = Date.now()) {
  if (!expiresAt) return { expired: true, remainingMs: 0, text: 'Đã hết hạn' }
  const targetMs = typeof expiresAt === 'number' ? expiresAt : Date.parse(String(expiresAt))
  if (!Number.isFinite(targetMs)) return { expired: true, remainingMs: 0, text: 'Đã hết hạn' }
  const remainingMs = Math.max(0, targetMs - nowMs)
  if (remainingMs <= 0) return { expired: true, remainingMs: 0, text: 'Đã hết hạn' }
  const totalSeconds = Math.ceil(remainingMs / 1000)
  const mins = String(Math.floor(totalSeconds / 60)).padStart(2, '0')
  const secs = String(totalSeconds % 60).padStart(2, '0')
  return { expired: false, remainingMs, text: `${mins}:${secs}` }
}

export function normalizeTimeHHMM(value) {
  const s = String(value ?? '').trim()
  const match = s.match(/^((?:[01]\d|2[0-3]):[0-5]\d)(?::[0-5]\d)?$/)
  return match ? match[1] : s
}

export function normalizeScheduleSlots(slots) {
  if (!Array.isArray(slots)) return []
  return slots.map(slot => ({
    id: slot?.id ? String(slot.id) : undefined,
    weekday: Number(slot?.weekday) || 1,
    startTime: normalizeTimeHHMM(slot?.startTime ?? slot?.start_time ?? ''),
    endTime: normalizeTimeHHMM(slot?.endTime ?? slot?.end_time ?? ''),
    note: slot?.note == null ? '' : String(slot.note)
  }))
}

export function readSlotsFromRows(rowsEl) {
  if (!rowsEl || typeof rowsEl.querySelectorAll !== 'function') return []
  const rows = [...rowsEl.querySelectorAll(SCHEDULE_ROW_SELECTOR)]
  return rows.map(row => ({
    weekday: row.querySelector?.('.zalo-slot-weekday')?.value ?? '1',
    startTime: row.querySelector?.('.zalo-slot-start')?.value ?? '',
    endTime: row.querySelector?.('.zalo-slot-end')?.value ?? '',
    note: row.querySelector?.('.zalo-slot-note')?.value ?? ''
  }))
}

export function validateSlotsForm(slots) {
  if (!Array.isArray(slots)) {
    return { ok: false, error: 'Danh sách lịch học không hợp lệ.' }
  }
  if (slots.length > MAX_SCHEDULE_SLOTS) {
    return { ok: false, error: `Chỉ được thêm tối đa ${MAX_SCHEDULE_SLOTS} buổi học.` }
  }

  const normalized = []
  const seen = new Set()

  for (let i = 0; i < slots.length; i++) {
    const row = slots[i] || {}
    const weekday = Number(row.weekday)
    const startTime = normalizeTimeHHMM(row.startTime)
    const rawEnd = normalizeTimeHHMM(row.endTime)
    const endTime = rawEnd ? rawEnd : null
    const rawNote = row.note == null ? '' : String(row.note).trim()
    const note = rawNote ? rawNote : null

    if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) {
      return { ok: false, error: `Buổi ${i + 1}: thứ phải từ Thứ 2 đến Chủ nhật.` }
    }
    if (!TIME_PATTERN.test(startTime)) {
      return { ok: false, error: `Buổi ${i + 1}: vui lòng nhập giờ bắt đầu hợp lệ (HH:MM).` }
    }
    if (endTime !== null) {
      if (!TIME_PATTERN.test(endTime)) {
        return { ok: false, error: `Buổi ${i + 1}: giờ kết thúc không hợp lệ (HH:MM).` }
      }
      if (endTime <= startTime) {
        return { ok: false, error: `Buổi ${i + 1}: giờ kết thúc phải sau giờ bắt đầu.` }
      }
    }
    if (note !== null && note.length > MAX_SLOT_NOTE_LENGTH) {
      return { ok: false, error: `Buổi ${i + 1}: ghi chú tối đa ${MAX_SLOT_NOTE_LENGTH} ký tự.` }
    }

    const key = `${weekday}:${startTime}`
    if (seen.has(key)) {
      return { ok: false, error: `Không được có hai buổi trùng ${ZALO_DAY_LABELS[weekday - 1]} lúc ${startTime}.` }
    }
    seen.add(key)
    normalized.push({ weekday, startTime, endTime, note })
  }

  return { ok: true, value: normalized }
}

function formatErrorTimestamp(iso) {
  if (!iso) return ''
  try {
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) return ''
    return date.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
  } catch (_) {
    return ''
  }
}

function dayOptionsHTML(selectedDay) {
  return ZALO_DAY_LABELS.map((label, idx) => {
    const day = idx + 1
    return `<option value="${day}" ${Number(selectedDay) === day ? 'selected' : ''}>${label}</option>`
  }).join('')
}

function renderPendingCodeBlockHTML(pendingCode, { isPro, nowMs = Date.now(), isRelink = false } = {}) {
  if (!pendingCode || !pendingCode.code) return ''
  const code = String(pendingCode.code).trim().toUpperCase()
  const cmd = buildLinkCommand(code)
  const cd = formatCountdown(pendingCode.expiresAt, nowMs)
  const countdownText = cd.expired ? 'Mã đã hết hạn — hãy tạo mã mới' : `Hết hạn sau ${cd.text}`

  if (isPro) {
    return `
      <div class="ap-zalo-code-box" id="zalo-pending-code-box">
        <div class="ap-zalo-code-header">
          <span class="ap-zalo-code-label">${isRelink ? 'Mã liên kết nhóm mới' : 'Mã liên kết của lớp'}</span>
          <span class="ap-zalo-countdown" id="zalo-code-countdown">${escapeHtml(countdownText)}</span>
        </div>
        <div class="ap-zalo-code-value" id="zalo-pending-code-value">${escapeHtml(code)}</div>
        <div class="ap-zalo-cmd-row">
          <code class="ap-zalo-cmd-text">${escapeHtml(cmd)}</code>
          <button type="button" id="btn-zalo-copy-cmd" class="btn-secondary" data-copy="${escapeHtml(cmd)}">
            <i class="fa-regular fa-copy" aria-hidden="true"></i> Sao chép lệnh
          </button>
        </div>
        <div class="ap-zalo-code-actions">
          <button type="button" id="btn-zalo-check-linked" class="btn-primary">
            <i class="fa-solid fa-rotate" aria-hidden="true"></i> Đã gõ lệnh, kiểm tra lại
          </button>
        </div>
      </div>
    `
  }

  return `
    <div id="zalo-pending-code-box" style="background:#eff6ff; border:1px dashed #3b82f6; padding:16px; border-radius:12px; display:flex; flex-direction:column; gap:10px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
        <span style="font-size:12px; font-weight:700; color:#1d4ed8; text-transform:uppercase;">${isRelink ? 'Mã liên kết nhóm mới' : 'Mã liên kết của lớp'}</span>
        <span id="zalo-code-countdown" style="font-size:12px; font-weight:700; color:#334155; background:#ffffff; border:1px solid #cbd5e1; padding:3px 10px; border-radius:999px;">${escapeHtml(countdownText)}</span>
      </div>
      <div id="zalo-pending-code-value" style="font-family:monospace; font-size:26px; font-weight:800; letter-spacing:5px; color:#0f172a; background:#ffffff; border:1px solid #cbd5e1; padding:10px 12px; border-radius:8px; text-align:center; word-break:break-all;">${escapeHtml(code)}</div>
      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; background:#ffffff; border:1px solid #e2e8f0; padding:8px 10px; border-radius:8px;">
        <code style="flex:1 1 140px; font-family:monospace; color:#0f172a; font-size:13px; font-weight:700; word-break:break-all;">${escapeHtml(cmd)}</code>
        <button type="button" id="btn-zalo-copy-cmd" data-copy="${escapeHtml(cmd)}" style="min-height:44px; padding:8px 14px; font-size:13px; border-radius:8px; cursor:pointer; background:#f1f5f9; border:1px solid #cbd5e1; color:#0f172a; font-weight:600;">
          <i class="fa-regular fa-copy" aria-hidden="true"></i> Sao chép lệnh
        </button>
      </div>
      <div>
        <button type="button" id="btn-zalo-check-linked" class="btn-primary" style="min-height:44px; padding:10px 16px; font-size:13px; border-radius:8px; width:auto; font-weight:700;">
          <i class="fa-solid fa-rotate" aria-hidden="true"></i> Đã gõ lệnh, kiểm tra lại
        </button>
      </div>
    </div>
  `
}

function renderUnlinkedBotsStepHTML(zaloState, { isPro }) {
  const bots = zaloState.bots
  if (!Array.isArray(bots)) {
    return isPro
      ? `<li>Thêm một bot Zalo còn chỗ vào nhóm Zalo của lớp (bấm <strong>Quản lý bot Zalo</strong> để xem danh sách bot).</li>`
      : `<li>Thêm một bot Zalo còn chỗ vào nhóm Zalo của lớp (bấm <strong style="color:#0f172a;">Quản lý bot Zalo</strong> để xem danh sách bot).</li>`
  }

  if (bots.length === 0) {
    return isPro
      ? `<li>Chưa có bot Zalo nào — bấm <strong>Quản lý bot Zalo</strong> để thêm bot trước khi liên kết.</li>`
      : `<li>Chưa có bot Zalo nào — bấm <strong style="color:#0f172a;">Quản lý bot Zalo</strong> để thêm bot trước khi liên kết.</li>`
  }

  const maxGroups = Number(zaloState.botsMaxGroups) > 0 ? Number(zaloState.botsMaxGroups) : DEFAULT_ZALO_BOT_MAX_GROUPS
  const itemsHtml = bots.map(bot => {
    const name = getZaloBotDisplayName(bot)
    const count = Math.max(0, Number(bot?.groupCount) || 0)
    const full = count >= maxGroups
    const inactive = bot?.isActive === false
    let suffix = ''
    if (inactive && full) suffix = ' (đang tắt, đã đầy)'
    else if (inactive) suffix = ' (đang tắt)'
    else if (full) suffix = ' (đã đầy)'

    if (isPro) {
      const stateClass = (full || inactive) ? 'is-unavailable' : 'is-available'
      return `<li class="ap-zalo-bot-choice ${stateClass}"><strong>${escapeHtml(name)}</strong> — ${count}/${maxGroups} nhóm${escapeHtml(suffix)}</li>`
    }

    const color = (full || inactive) ? '#64748b' : '#0f172a'
    return `<li style="color:${color};"><strong style="color:${color};">${escapeHtml(name)}</strong> — ${count}/${maxGroups} nhóm${escapeHtml(suffix)}</li>`
  }).join('')

  const hasAvailable = bots.some(bot => {
    const count = Math.max(0, Number(bot?.groupCount) || 0)
    return bot?.isActive !== false && count < maxGroups
  })
  const allFullHint = hasAvailable
    ? ''
    : (isPro
        ? `<div class="ap-zalo-bot-choice-hint">Các bot hiện có đã đầy hoặc đang tắt — bấm <strong>Quản lý bot Zalo</strong> để thêm hoặc bật bot.</div>`
        : `<div style="margin-top:4px; color:#b45309; font-weight:600;">Các bot hiện có đã đầy hoặc đang tắt — bấm Quản lý bot Zalo để thêm hoặc bật bot.</div>`)

  if (isPro) {
    return `
      <li>
        Thêm một bot Zalo còn chỗ vào nhóm Zalo của lớp:
        <ul class="ap-zalo-bot-choices">${itemsHtml}</ul>
        ${allFullHint}
      </li>
    `
  }

  return `
    <li>
      Thêm một bot Zalo còn chỗ vào nhóm Zalo của lớp:
      <ul style="margin:6px 0 0 0; padding-left:18px; display:flex; flex-direction:column; gap:3px;">${itemsHtml}</ul>
      ${allFullHint}
    </li>
  `
}

export function renderZaloCardBodyHTML(zaloState = {}, { isPro = true, nowMs = Date.now() } = {}) {
  if (zaloState.loading) {
    return isPro
      ? `<div class="ap-zalo-muted">Đang tải cấu hình Bot Zalo...</div>`
      : `<div style="color:#64748b; font-size:14px;">Đang tải cấu hình Bot Zalo...</div>`
  }

  if (zaloState.error) {
    if (isPro) {
      return `
        <div class="ap-zalo-notice ap-zalo-notice--danger" role="alert">
          <div class="ap-zalo-notice-title"><i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i> Không tải được cấu hình Bot Zalo</div>
          <div>${escapeHtml(zaloState.error)}</div>
        </div>
        <div class="ap-zalo-actions">
          <button type="button" id="btn-zalo-retry" class="btn-secondary">
            <i class="fa-solid fa-rotate-right" aria-hidden="true"></i> Thử lại
          </button>
        </div>
      `
    }
    return `
      <div role="alert" style="background:#fef2f2; border:1px solid #fecaca; padding:14px; border-radius:10px; color:#b91c1c; font-size:13px; margin-bottom:12px;">
        <strong>Không tải được cấu hình Bot Zalo:</strong> ${escapeHtml(zaloState.error)}
      </div>
      <button type="button" id="btn-zalo-retry" style="min-height:44px; padding:10px 16px; font-size:13px; border-radius:8px; cursor:pointer; background:#f1f5f9; border:1px solid #cbd5e1; color:#0f172a; font-weight:600;">
        <i class="fa-solid fa-rotate-right" aria-hidden="true"></i> Thử lại
      </button>
    `
  }

  if (zaloState.botConfigured === false) {
    if (isPro) {
      return `
        <div class="ap-zalo-notice ap-zalo-notice--warn">
          <div class="ap-zalo-notice-title"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Máy chủ chưa cấu hình bot Zalo</div>
          <div>Cần cấu hình biến môi trường bot Zalo trên máy chủ trước khi liên kết nhóm cho lớp học.</div>
        </div>
      `
    }
    return `
      <div style="background:#fffbeb; border:1px solid #fde68a; padding:14px; border-radius:10px; color:#b45309; font-size:13px; line-height:1.5;">
        <strong>Máy chủ chưa cấu hình bot Zalo.</strong><br/>
        Cần cấu hình bot Zalo trên máy chủ trước khi liên kết nhóm cho lớp học.
      </div>
    `
  }

  const config = zaloState.config
  if (!config) {
    const createBtnLabel = zaloState.creatingCode ? 'Đang tạo mã...' : 'Tạo mã liên kết'
    const pendingHtml = renderPendingCodeBlockHTML(zaloState.pendingCode, { isPro, nowMs, isRelink: false })
    const botStepHtml = renderUnlinkedBotsStepHTML(zaloState, { isPro })

    if (isPro) {
      return `
        <div class="ap-zalo-notice">
          <div class="ap-zalo-notice-title">Chưa liên kết nhóm Zalo</div>
          <ol class="ap-zalo-steps">
            ${botStepHtml}
            <li>Bấm nút <strong>Tạo mã liên kết</strong> bên dưới.</li>
            <li>Gõ <code>/link MÃ</code> trong nhóm (có thể cần <code>@tên bot</code> trước lệnh).</li>
          </ol>
        </div>
        <div class="ap-zalo-actions">
          <button type="button" id="btn-zalo-create-code" class="btn-primary" ${zaloState.creatingCode ? 'disabled' : ''}>
            <i class="fa-solid fa-key" aria-hidden="true"></i> ${escapeHtml(createBtnLabel)}
          </button>
        </div>
        ${pendingHtml}
      `
    }

    return `
      <div style="background:#f8fafc; border:1px dashed #cbd5e1; padding:16px; border-radius:12px; display:flex; flex-direction:column; gap:12px;">
        <div>
          <p style="margin:0 0 8px 0; color:#334155; font-weight:700;">Chưa liên kết nhóm Zalo</p>
          <ol style="margin:0; padding-left:18px; color:#64748b; font-size:13px; line-height:1.6;">
            ${botStepHtml}
            <li>Bấm <strong style="color:#0f172a;">Tạo mã liên kết</strong> bên dưới.</li>
            <li>Gõ <code style="font-family:monospace; background:#ffffff; padding:2px 6px; border-radius:4px; color:#0f172a;">/link MÃ</code> trong nhóm (có thể cần <code style="font-family:monospace; background:#ffffff; padding:2px 6px; border-radius:4px; color:#0f172a;">@tên bot</code> trước lệnh).</li>
          </ol>
        </div>
        <div>
          <button type="button" id="btn-zalo-create-code" class="btn-primary" ${zaloState.creatingCode ? 'disabled' : ''} style="min-height:44px; padding:10px 18px; font-size:13px; font-weight:700; width:auto; border-radius:8px;">
            <i class="fa-solid fa-key" aria-hidden="true"></i> ${escapeHtml(createBtnLabel)}
          </button>
        </div>
        ${pendingHtml}
      </div>
    `
  }

  const groupName = config.chatTitle || 'Nhóm Zalo'
  const hasBot = Boolean(config.bot && typeof config.bot === 'object')
  const botName = hasBot ? getZaloBotDisplayName(config.bot) : ''
  const botActive = hasBot ? config.bot.isActive !== false : false
  const isEnabled = config.isEnabled !== false
  const statusLabel = isEnabled ? 'Đang bật' : 'Đã tắt'
  const errAt = formatErrorTimestamp(config.lastErrorAt)
  const pendingHtml = renderPendingCodeBlockHTML(zaloState.pendingCode, { isPro, nowMs, isRelink: true })
  const disabledAttr = zaloState.savingSetting ? 'disabled' : ''

  if (isPro) {
    const missingBotBanner = !hasBot ? `
      <div class="ap-zalo-notice ap-zalo-notice--warn" role="alert">
        <div class="ap-zalo-notice-title"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Bot của nhóm đã bị xoá</div>
        <div>Bot của nhóm đã bị xoá — tạo mã và /link lại bằng bot khác.</div>
      </div>
    ` : (!botActive ? `
      <div class="ap-zalo-notice ap-zalo-notice--warn" role="alert">
        <div class="ap-zalo-notice-title"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Bot đang tắt</div>
        <div>Bot ${escapeHtml(botName)} đang bị tắt — bật lại trong Quản lý bot Zalo để gửi nhắc.</div>
      </div>
    ` : '')

    const errorBanner = config.lastError ? `
      <div class="ap-zalo-notice ap-zalo-notice--warn" role="alert">
        <div class="ap-zalo-notice-title"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Cảnh báo gửi tin gần nhất</div>
        <div>${escapeHtml(config.lastError)}${errAt ? ` <small>(${escapeHtml(errAt)})</small>` : ''}</div>
      </div>
    ` : ''

    const switchesHtml = ZALO_REMINDER_SWITCHES.map(sw => `
      <label class="ap-zalo-switch-row">
        <span>${escapeHtml(sw.label)}</span>
        <input type="checkbox" class="zalo-setting-checkbox" data-zalo-setting="${sw.key}" ${config[sw.key] ? 'checked' : ''} ${disabledAttr}>
      </label>
    `).join('')

    return `
      <div class="ap-zalo-group-head">
        <div class="ap-zalo-group-meta">
          <div class="ap-zalo-group-name">Nhóm: <span>${escapeHtml(groupName)}</span></div>
          ${hasBot ? `<div class="ap-zalo-bot-label">Bot: <span>${escapeHtml(botName)}</span>${botActive ? '' : ' <span class="ap-zalo-bot-inactive">(đang tắt)</span>'}</div>` : ''}
        </div>
        <span class="ap-zalo-status-pill ${isEnabled ? 'is-on' : 'is-off'}">${statusLabel}</span>
      </div>
      ${missingBotBanner}
      ${errorBanner}
      <div class="ap-zalo-switches">
        <label class="ap-zalo-switch-row ap-zalo-switch-row--master">
          <span>Bật nhắc nhở Bot Zalo cho lớp</span>
          <input type="checkbox" id="zalo-toggle-enabled" class="zalo-setting-checkbox" data-zalo-setting="isEnabled" ${isEnabled ? 'checked' : ''} ${disabledAttr}>
        </label>
        ${switchesHtml}
      </div>
      <div class="ap-zalo-actions">
        <button type="button" id="btn-zalo-send-test" class="btn-secondary" ${zaloState.sendingTest ? 'disabled' : ''}>
          <i class="fa-solid fa-paper-plane" aria-hidden="true"></i> ${zaloState.sendingTest ? 'Đang gửi...' : 'Gửi tin thử'}
        </button>
        <button type="button" id="btn-zalo-relink" class="btn-secondary" ${zaloState.creatingCode ? 'disabled' : ''}>
          <i class="fa-solid fa-link" aria-hidden="true"></i> ${zaloState.creatingCode ? 'Đang tạo mã...' : 'Liên kết lại (tạo mã mới)'}
        </button>
        <button type="button" id="btn-zalo-unlink" class="ap-btn-danger" ${zaloState.unlinking ? 'disabled' : ''}>
          <i class="fa-solid fa-link-slash" aria-hidden="true"></i> ${zaloState.unlinking ? 'Đang huỷ...' : 'Huỷ liên kết'}
        </button>
      </div>
      ${pendingHtml}
    `
  }

  const classicMissingBotBanner = !hasBot ? `
    <div role="alert" style="background:#fffbeb; border:1px solid #fde68a; padding:12px 14px; border-radius:10px; color:#b45309; font-size:13px; line-height:1.5;">
      <strong><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i></strong>
      Bot của nhóm đã bị xoá — tạo mã và /link lại bằng bot khác.
    </div>
  ` : (!botActive ? `
    <div role="alert" style="background:#fffbeb; border:1px solid #fde68a; padding:12px 14px; border-radius:10px; color:#b45309; font-size:13px; line-height:1.5;">
      <strong><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Bot đang tắt:</strong>
      Bot ${escapeHtml(botName)} đang bị tắt — bật lại trong Quản lý bot Zalo để gửi nhắc.
    </div>
  ` : '')

  const classicErrorBanner = config.lastError ? `
    <div role="alert" style="background:#fffbeb; border:1px solid #fde68a; padding:12px 14px; border-radius:10px; color:#b45309; font-size:13px; line-height:1.5;">
      <strong><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Cảnh báo gửi tin gần nhất:</strong>
      ${escapeHtml(config.lastError)}${errAt ? ` <span style="opacity:0.85;">(${escapeHtml(errAt)})</span>` : ''}
    </div>
  ` : ''

  const classicSwitchesHtml = ZALO_REMINDER_SWITCHES.map(sw => `
    <label style="min-height:44px; padding:10px 12px; border:1px solid #e2e8f0; border-radius:10px; background:#ffffff; color:#0f172a; display:flex; align-items:center; justify-content:space-between; gap:12px; cursor:pointer; font-size:13px; font-weight:600; box-sizing:border-box;">
      <span>${escapeHtml(sw.label)}</span>
      <input type="checkbox" class="zalo-setting-checkbox" data-zalo-setting="${sw.key}" ${config[sw.key] ? 'checked' : ''} ${disabledAttr} style="width:20px; height:20px; margin:0; cursor:pointer;">
    </label>
  `).join('')

  return `
    <div style="background:#f8fafc; border:1px solid #e2e8f0; padding:16px; border-radius:12px; display:flex; flex-direction:column; gap:14px;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:10px;">
        <div style="display:flex; flex-direction:column; gap:4px; min-width:0;">
          <div style="color:#334155; font-weight:700; font-size:15px;">Nhóm: <span style="color:#0f172a;">${escapeHtml(groupName)}</span></div>
          ${hasBot ? `<div style="color:#475569; font-size:13px; font-weight:600;">Bot: <span style="color:#0f172a;">${escapeHtml(botName)}</span>${botActive ? '' : ' <span style="color:#b45309;">(đang tắt)</span>'}</div>` : ''}
        </div>
        <span style="font-size:12px; font-weight:700; padding:4px 10px; border-radius:999px; background:${isEnabled ? '#dcfce7' : '#f1f5f9'}; color:${isEnabled ? '#15803d' : '#64748b'};">${statusLabel}</span>
      </div>
      ${classicMissingBotBanner}
      ${classicErrorBanner}
      <div style="display:flex; flex-direction:column; gap:8px;">
        <label style="min-height:44px; padding:10px 12px; border:1px solid #cbd5e1; border-radius:10px; background:#eff6ff; color:#0f172a; display:flex; align-items:center; justify-content:space-between; gap:12px; cursor:pointer; font-size:13px; font-weight:700; box-sizing:border-box;">
          <span>Bật nhắc nhở Bot Zalo cho lớp</span>
          <input type="checkbox" id="zalo-toggle-enabled" class="zalo-setting-checkbox" data-zalo-setting="isEnabled" ${isEnabled ? 'checked' : ''} ${disabledAttr} style="width:20px; height:20px; margin:0; cursor:pointer;">
        </label>
        ${classicSwitchesHtml}
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button type="button" id="btn-zalo-send-test" ${zaloState.sendingTest ? 'disabled' : ''} style="min-height:44px; padding:8px 14px; font-size:13px; border-radius:8px; cursor:pointer; background:#ffffff; border:1px solid #cbd5e1; color:#0f172a; font-weight:600;">
          <i class="fa-solid fa-paper-plane" aria-hidden="true"></i> ${zaloState.sendingTest ? 'Đang gửi...' : 'Gửi tin thử'}
        </button>
        <button type="button" id="btn-zalo-relink" ${zaloState.creatingCode ? 'disabled' : ''} style="min-height:44px; padding:8px 14px; font-size:13px; border-radius:8px; cursor:pointer; background:#ffffff; border:1px solid #cbd5e1; color:#0f172a; font-weight:600;">
          <i class="fa-solid fa-link" aria-hidden="true"></i> ${zaloState.creatingCode ? 'Đang tạo mã...' : 'Liên kết lại (tạo mã mới)'}
        </button>
        <button type="button" id="btn-zalo-unlink" ${zaloState.unlinking ? 'disabled' : ''} style="min-height:44px; padding:8px 14px; font-size:13px; border-radius:8px; cursor:pointer; background:#fee2e2; border:1px solid #fecaca; color:#b91c1c; font-weight:600;">
          <i class="fa-solid fa-link-slash" aria-hidden="true"></i> ${zaloState.unlinking ? 'Đang huỷ...' : 'Huỷ liên kết'}
        </button>
      </div>
      ${pendingHtml}
    </div>
  `
}

function renderScheduleRowsHTML(slots, { isPro }) {
  if (!slots.length) {
    return isPro
      ? `<p class="ap-schedule-empty">Chưa có buổi học cố định nào. Bấm "Thêm buổi" để thiết lập lịch học hằng tuần.</p>`
      : `<p style="margin:0; padding:12px 14px; border:1px dashed #cbd5e1; border-radius:10px; background:#f8fafc; color:#64748b; font-size:13px;">Chưa có buổi học cố định nào. Bấm "Thêm buổi" để thiết lập lịch học hằng tuần.</p>`
  }

  return slots.map((slot, index) => {
    const startVal = escapeHtml(slot?.startTime ?? '')
    const endVal = escapeHtml(slot?.endTime ?? '')
    const noteVal = escapeHtml(slot?.note ?? '')

    if (isPro) {
      return `
        <div class="ap-schedule-row zalo-schedule-row" data-slot-index="${index}">
          <label class="ap-schedule-field ap-schedule-field--day">
            <span>Thứ</span>
            <select class="form-input zalo-slot-weekday" aria-label="Thứ của buổi ${index + 1}">
              ${dayOptionsHTML(slot?.weekday)}
            </select>
          </label>
          <label class="ap-schedule-field ap-schedule-field--start">
            <span>Bắt đầu</span>
            <input type="time" class="form-input zalo-slot-start" value="${startVal}" aria-label="Giờ bắt đầu buổi ${index + 1}">
          </label>
          <label class="ap-schedule-field ap-schedule-field--end">
            <span>Kết thúc (tuỳ chọn)</span>
            <input type="time" class="form-input zalo-slot-end" value="${endVal}" aria-label="Giờ kết thúc buổi ${index + 1}">
          </label>
          <label class="ap-schedule-field ap-schedule-field--note">
            <span>Ghi chú (≤200 ký tự)</span>
            <input type="text" class="form-input zalo-slot-note" maxlength="${MAX_SLOT_NOTE_LENGTH}" value="${noteVal}" placeholder="Ví dụ: Phòng A2 / Mang theo máy tính" aria-label="Ghi chú buổi ${index + 1}">
          </label>
          <button type="button" class="ap-schedule-remove zalo-slot-remove" data-remove-index="${index}" aria-label="Xoá buổi ${index + 1}" title="Xoá buổi">
            <i class="fa-solid fa-trash-can" aria-hidden="true"></i>
          </button>
        </div>
      `
    }

    return `
      <div class="zalo-schedule-row" data-slot-index="${index}" style="display:flex; flex-wrap:wrap; gap:8px; align-items:flex-end; padding:12px; border:1px solid #e2e8f0; border-radius:10px; background:#f8fafc;">
        <label style="flex:1 1 130px; min-width:0; display:flex; flex-direction:column; gap:4px;">
          <span style="font-size:12px; font-weight:600; color:#475569;">Thứ</span>
          <select class="form-input zalo-slot-weekday" aria-label="Thứ của buổi ${index + 1}" style="width:100%; min-width:0; min-height:44px; box-sizing:border-box;">
            ${dayOptionsHTML(slot?.weekday)}
          </select>
        </label>
        <label style="flex:1 1 115px; min-width:0; display:flex; flex-direction:column; gap:4px;">
          <span style="font-size:12px; font-weight:600; color:#475569;">Bắt đầu</span>
          <input type="time" class="form-input zalo-slot-start" value="${startVal}" aria-label="Giờ bắt đầu buổi ${index + 1}" style="width:100%; min-width:0; min-height:44px; box-sizing:border-box;">
        </label>
        <label style="flex:1 1 115px; min-width:0; display:flex; flex-direction:column; gap:4px;">
          <span style="font-size:12px; font-weight:600; color:#475569;">Kết thúc</span>
          <input type="time" class="form-input zalo-slot-end" value="${endVal}" aria-label="Giờ kết thúc buổi ${index + 1}" style="width:100%; min-width:0; min-height:44px; box-sizing:border-box;">
        </label>
        <label style="flex:2 1 180px; min-width:0; display:flex; flex-direction:column; gap:4px;">
          <span style="font-size:12px; font-weight:600; color:#475569;">Ghi chú (≤200 ký tự)</span>
          <input type="text" class="form-input zalo-slot-note" maxlength="${MAX_SLOT_NOTE_LENGTH}" value="${noteVal}" placeholder="Ghi chú ngắn (tuỳ chọn)" aria-label="Ghi chú buổi ${index + 1}" style="width:100%; min-width:0; min-height:44px; box-sizing:border-box;">
        </label>
        <button type="button" class="zalo-slot-remove" data-remove-index="${index}" aria-label="Xoá buổi ${index + 1}" title="Xoá buổi" style="flex:0 0 44px; width:44px; min-height:44px; padding:0; border:1px solid #fecaca; border-radius:8px; background:#fee2e2; color:#b91c1c; cursor:pointer; display:inline-flex; align-items:center; justify-content:center;">
          <i class="fa-solid fa-trash-can" aria-hidden="true"></i>
        </button>
      </div>
    `
  }).join('')
}

export function renderScheduleCardBodyHTML(scheduleState = {}, { isPro = true } = {}) {
  if (scheduleState.loading) {
    return isPro
      ? `<div class="ap-zalo-muted">Đang tải lịch học hằng tuần...</div>`
      : `<div style="color:#64748b; font-size:14px;">Đang tải lịch học hằng tuần...</div>`
  }

  if (scheduleState.error) {
    if (isPro) {
      return `
        <div class="ap-zalo-notice ap-zalo-notice--danger" role="alert">
          <div class="ap-zalo-notice-title"><i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i> Không tải được lịch học</div>
          <div>${escapeHtml(scheduleState.error)}</div>
        </div>
        <div class="ap-schedule-actions">
          <button type="button" id="btn-schedule-retry" class="btn-secondary">
            <i class="fa-solid fa-rotate-right" aria-hidden="true"></i> Thử lại
          </button>
        </div>
      `
    }
    return `
      <div role="alert" style="background:#fef2f2; border:1px solid #fecaca; padding:14px; border-radius:10px; color:#b91c1c; font-size:13px; margin-bottom:12px;">
        <strong>Không tải được lịch học:</strong> ${escapeHtml(scheduleState.error)}
      </div>
      <button type="button" id="btn-schedule-retry" style="min-height:44px; padding:10px 16px; font-size:13px; border-radius:8px; cursor:pointer; background:#f1f5f9; border:1px solid #cbd5e1; color:#0f172a; font-weight:600;">
        <i class="fa-solid fa-rotate-right" aria-hidden="true"></i> Thử lại
      </button>
    `
  }

  const slots = Array.isArray(scheduleState.slots) ? scheduleState.slots : []
  const atLimit = slots.length >= MAX_SCHEDULE_SLOTS
  const rowsHtml = renderScheduleRowsHTML(slots, { isPro })
  const formError = scheduleState.formError ? escapeHtml(scheduleState.formError) : ''

  if (isPro) {
    return `
      <p class="ap-zalo-muted">Bot nhắc nhóm Zalo trước giờ học 1 tiếng và 30 phút (giờ Việt Nam).</p>
      <div class="ap-schedule-head">
        <span class="ap-schedule-count">${slots.length}/${MAX_SCHEDULE_SLOTS} buổi</span>
        <button type="button" id="btn-schedule-add-slot" class="btn-secondary" ${atLimit ? 'disabled' : ''}>
          <i class="fa-solid fa-plus" aria-hidden="true"></i> Thêm buổi
        </button>
      </div>
      <div id="class-schedule-rows" class="ap-schedule-rows">${rowsHtml}</div>
      <div id="class-schedule-error" class="ap-schedule-error" role="alert" ${formError ? '' : 'hidden'}>${formError}</div>
      <div class="ap-schedule-actions">
        <button type="button" id="btn-schedule-save" class="btn-primary" ${scheduleState.saving ? 'disabled' : ''}>
          <i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> ${scheduleState.saving ? 'Đang lưu...' : 'Lưu lịch'}
        </button>
      </div>
    `
  }

  return `
    <p style="margin:0 0 12px 0; color:#64748b; font-size:13px; line-height:1.5;">Bot nhắc nhóm Zalo trước giờ học 1 tiếng và 30 phút (giờ Việt Nam).</p>
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:12px;">
      <span style="font-size:12px; font-weight:700; color:#64748b;">${slots.length}/${MAX_SCHEDULE_SLOTS} buổi</span>
      <button type="button" id="btn-schedule-add-slot" ${atLimit ? 'disabled' : ''} style="min-height:44px; padding:8px 14px; font-size:13px; border-radius:8px; cursor:pointer; background:#f1f5f9; border:1px solid #cbd5e1; color:#0f172a; font-weight:600;">
        <i class="fa-solid fa-plus" aria-hidden="true"></i> Thêm buổi
      </button>
    </div>
    <div id="class-schedule-rows" style="display:flex; flex-direction:column; gap:10px; margin-bottom:12px;">${rowsHtml}</div>
    <div id="class-schedule-error" role="alert" ${formError ? '' : 'hidden'} style="background:#fef2f2; border:1px solid #fecaca; padding:10px 12px; border-radius:8px; color:#b91c1c; font-size:13px; font-weight:600; margin-bottom:12px;">${formError}</div>
    <div style="display:flex; justify-content:flex-end;">
      <button type="button" id="btn-schedule-save" class="btn-primary" ${scheduleState.saving ? 'disabled' : ''} style="min-height:44px; padding:10px 20px; font-size:14px; font-weight:700; width:auto; border-radius:10px;">
        <i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> ${scheduleState.saving ? 'Đang lưu...' : 'Lưu lịch'}
      </button>
    </div>
  `
}

export function renderZaloCard(isPro = isAdminProUI(), { showManageBots = false } = {}) {
  const manageBtnHtml = showManageBots
    ? (isPro
        ? `<a href="#integrations" id="btn-zalo-manage-bots" class="btn-secondary ap-zalo-manage-btn">
            <i class="fa-solid fa-robot" aria-hidden="true"></i> Quản lý bot Zalo
          </a>`
        : `<a href="#integrations" id="btn-zalo-manage-bots" style="min-height:44px; padding:8px 14px; font-size:13px; border-radius:8px; cursor:pointer; background:#f1f5f9; border:1px solid #cbd5e1; color:#0f172a; font-weight:600; display:inline-flex; align-items:center; gap:6px; text-decoration:none; box-sizing:border-box;">
            <i class="fa-solid fa-robot" aria-hidden="true"></i> Quản lý bot Zalo
          </a>`)
    : ''

  if (isPro) {
    return `
      <!-- Bot Zalo -->
      <div class="card ap-tab-card ap-zalo-card" id="zalo-config-card">
        <div class="ap-zalo-card-head">
          <h2 class="ap-card-section-title ap-zalo-card-title">
            <i class="fa-solid fa-comment-dots" aria-hidden="true"></i> Bot Zalo của lớp
          </h2>
          ${manageBtnHtml}
        </div>
        <div id="zalo-config-body" class="ap-zalo-body">
          <div class="ap-zalo-muted">Đang tải cấu hình Bot Zalo...</div>
        </div>
      </div>
    `
  }

  return `
    <!-- Bot Zalo Config Card -->
    <div class="card" id="zalo-config-card" style="padding:24px; border-radius:16px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin:0 0 16px 0;">
        <h2 style="font-family:var(--font-heading); font-size:18px; font-weight:700; color:#0f172a; margin:0; display:flex; align-items:center; gap:8px;">
          <i class="fa-solid fa-comment-dots" style="color:#0066cc;" aria-hidden="true"></i> Bot Zalo của lớp
        </h2>
        ${manageBtnHtml}
      </div>
      <div id="zalo-config-body">
        <div style="color:#64748b;">Đang tải cấu hình Bot Zalo...</div>
      </div>
    </div>
  `
}

export function renderScheduleCard(isPro = isAdminProUI()) {
  if (isPro) {
    return `
      <!-- Lịch học hằng tuần -->
      <div class="card ap-tab-card ap-schedule-card" id="class-schedule-card">
        <h2 class="ap-card-section-title ap-schedule-card-title">
          <i class="fa-solid fa-calendar-week" aria-hidden="true"></i> Lịch học hằng tuần
        </h2>
        <div id="class-schedule-body" class="ap-schedule-body">
          <div class="ap-zalo-muted">Đang tải lịch học hằng tuần...</div>
        </div>
      </div>
    `
  }

  return `
    <!-- Class Weekly Schedule Card -->
    <div class="card" id="class-schedule-card" style="padding:24px; border-radius:16px;">
      <h2 style="font-family:var(--font-heading); font-size:18px; font-weight:700; color:#0f172a; margin:0 0 16px 0; display:flex; align-items:center; gap:8px;">
        <i class="fa-solid fa-calendar-week" style="color:#0066cc;" aria-hidden="true"></i> Lịch học hằng tuần
      </h2>
      <div id="class-schedule-body">
        <div style="color:#64748b;">Đang tải lịch học hằng tuần...</div>
      </div>
    </div>
  `
}

export function renderZaloCards(isPro = isAdminProUI(), options = {}) {
  return `${renderZaloCard(isPro, options)}\n${renderScheduleCard(isPro)}`
}

export function bindZaloSettings(classId) {
  const zaloCard = document.getElementById('zalo-config-card')
  const zaloBody = document.getElementById('zalo-config-body')
  const scheduleCard = document.getElementById('class-schedule-card')
  const scheduleBody = document.getElementById('class-schedule-body')
  const hasZalo = Boolean(zaloCard && zaloBody)
  const hasSchedule = Boolean(scheduleCard && scheduleBody)
  if (!hasZalo && !hasSchedule) {
    return { reload: () => {}, destroy: () => {} }
  }

  const isPro = Boolean((zaloCard || scheduleCard)?.classList?.contains('ap-tab-card'))
  let destroyed = false
  let requestId = 0
  let countdownTimer = null

  const zaloState = {
    loading: true,
    error: '',
    botConfigured: true,
    config: null,
    pendingCode: null,
    bots: null,
    botsMaxGroups: DEFAULT_ZALO_BOT_MAX_GROUPS,
    botsError: false,
    creatingCode: false,
    savingSetting: false,
    sendingTest: false,
    unlinking: false
  }

  const scheduleState = {
    loading: true,
    error: '',
    slots: [],
    formError: '',
    saving: false
  }

  const isMounted = () => {
    if (destroyed) return false
    const zaloOk = !hasZalo || (
      document.getElementById('zalo-config-card') === zaloCard &&
      document.getElementById('zalo-config-body') === zaloBody
    )
    const scheduleOk = !hasSchedule || (
      document.getElementById('class-schedule-card') === scheduleCard &&
      document.getElementById('class-schedule-body') === scheduleBody
    )
    return zaloOk && scheduleOk
  }

  const clearCountdown = () => {
    if (countdownTimer !== null) {
      clearInterval(countdownTimer)
      countdownTimer = null
    }
  }

  const startCountdownIfNeeded = () => {
    clearCountdown()
    if (
      !hasZalo ||
      !zaloState.pendingCode?.expiresAt ||
      zaloState.loading ||
      zaloState.error ||
      zaloState.botConfigured === false
    ) {
      return
    }
    const updateTick = () => {
      if (!isMounted()) {
        clearCountdown()
        return
      }
      const el = zaloBody.querySelector?.('#zalo-code-countdown')
      if (!el) {
        clearCountdown()
        return
      }
      const cd = formatCountdown(zaloState.pendingCode.expiresAt)
      el.textContent = cd.expired ? 'Mã đã hết hạn — hãy tạo mã mới' : `Hết hạn sau ${cd.text}`
      if (cd.expired) clearCountdown()
    }
    if (!formatCountdown(zaloState.pendingCode.expiresAt).expired) {
      countdownTimer = setInterval(updateTick, 1000)
    }
  }

  const syncScheduleFromDOM = () => {
    if (!hasSchedule) return
    const rowsEl = scheduleBody.querySelector?.('#class-schedule-rows')
    if (!rowsEl || typeof rowsEl.querySelectorAll !== 'function') return
    scheduleState.slots = readSlotsFromRows(rowsEl)
  }

  const showInlineScheduleError = (message = '') => {
    scheduleState.formError = message
    if (!hasSchedule) return
    const errEl = scheduleBody.querySelector?.('#class-schedule-error')
    if (!errEl) return
    errEl.textContent = message
    errEl.hidden = !message
  }

  const renderZaloBody = () => {
    if (!hasZalo) return
    if (!isMounted()) {
      clearCountdown()
      return
    }
    zaloBody.innerHTML = renderZaloCardBodyHTML(zaloState, { isPro })
    bindZaloEvents()
    startCountdownIfNeeded()
  }

  const renderScheduleBody = () => {
    if (!hasSchedule) return
    if (!isMounted()) return
    scheduleBody.innerHTML = renderScheduleCardBodyHTML(scheduleState, { isPro })
    bindScheduleEvents()
  }

  const loadAll = async () => {
    if (!isMounted()) return
    const myReqId = ++requestId
    if (hasZalo) {
      zaloState.loading = true
      zaloState.error = ''
      renderZaloBody()
    }
    if (hasSchedule) {
      scheduleState.loading = true
      scheduleState.error = ''
      renderScheduleBody()
    }

    const botsPromise = (hasZalo && typeof api.getZaloBots === 'function')
      ? api.getZaloBots().then(
          data => ({ ok: true, data }),
          err => ({ ok: false, err })
        )
      : Promise.resolve({ ok: false, err: null })

    const classZaloPromise = api.getClassZalo(classId).then(
      data => ({ ok: true, data }),
      err => ({ ok: false, err })
    )

    const [classZaloResult, botsResult] = await Promise.all([classZaloPromise, botsPromise])
    if (myReqId !== requestId || !isMounted()) return

    if (!classZaloResult.ok) {
      const msg = classZaloResult.err?.message || 'Không thể tải dữ liệu.'
      zaloState.loading = false
      zaloState.error = msg
      scheduleState.loading = false
      scheduleState.error = msg
      renderZaloBody()
      renderScheduleBody()
      return
    }

    const res = classZaloResult.data
    zaloState.loading = false
    zaloState.botConfigured = res?.botConfigured !== false
    zaloState.config = res?.config || null
    zaloState.pendingCode = res?.pendingCode || null

    if (botsResult.ok) {
      const bRes = botsResult.data
      zaloState.bots = Array.isArray(bRes?.bots) ? bRes.bots : (Array.isArray(bRes) ? bRes : [])
      zaloState.botsMaxGroups = Number(bRes?.maxGroups) > 0 ? Number(bRes.maxGroups) : DEFAULT_ZALO_BOT_MAX_GROUPS
      zaloState.botsError = false
    } else {
      zaloState.bots = null
      zaloState.botsError = true
    }

    scheduleState.loading = false
    scheduleState.slots = normalizeScheduleSlots(res?.schedule || [])
    scheduleState.formError = ''

    renderZaloBody()
    renderScheduleBody()
  }

  const handleGenerateCode = async () => {
    if (zaloState.creatingCode) return
    zaloState.creatingCode = true
    renderZaloBody()
    try {
      const res = await api.createZaloLinkCode(classId)
      if (!isMounted()) return
      zaloState.pendingCode = res?.code ? { code: res.code, expiresAt: res.expiresAt } : null
      zaloState.creatingCode = false
      renderZaloBody()
      showToast('Đã tạo mã liên kết Zalo', 'success')
    } catch (err) {
      if (!isMounted()) return
      zaloState.creatingCode = false
      renderZaloBody()
      showToast(`Tạo mã thất bại: ${err?.message || 'Lỗi không xác định'}`, 'error')
    }
  }

  const bindZaloEvents = () => {
    const retryBtn = zaloBody.querySelector?.('#btn-zalo-retry')
    if (retryBtn) retryBtn.onclick = () => loadAll()

    const createBtn = zaloBody.querySelector?.('#btn-zalo-create-code')
    if (createBtn) createBtn.onclick = handleGenerateCode

    const relinkBtn = zaloBody.querySelector?.('#btn-zalo-relink')
    if (relinkBtn) relinkBtn.onclick = handleGenerateCode

    const checkBtn = zaloBody.querySelector?.('#btn-zalo-check-linked')
    if (checkBtn) checkBtn.onclick = () => loadAll()

    const copyBtn = zaloBody.querySelector?.('#btn-zalo-copy-cmd')
    if (copyBtn) {
      copyBtn.onclick = () => {
        const text = copyBtn.getAttribute('data-copy') || ''
        if (!navigator?.clipboard?.writeText) {
          showToast('Trình duyệt không hỗ trợ sao chép tự động', 'error')
          return
        }
        navigator.clipboard.writeText(text).then(() => {
          showToast('Đã sao chép lệnh vào clipboard', 'success')
        }).catch(() => {
          showToast('Sao chép thất bại', 'error')
        })
      }
    }

    const checkboxes = zaloBody.querySelectorAll?.('.zalo-setting-checkbox') || []
    checkboxes.forEach(input => {
      input.onchange = async () => {
        if (!zaloState.config || zaloState.savingSetting) {
          input.checked = Boolean(zaloState.config?.[input.dataset.zaloSetting])
          return
        }
        const field = input.dataset.zaloSetting
        const prevValue = Boolean(zaloState.config[field])
        const nextValue = Boolean(input.checked)
        zaloState.savingSetting = true
        checkboxes.forEach(el => { el.disabled = true })

        try {
          const updated = await api.updateZaloSettings({ classId, [field]: nextValue })
          if (!isMounted()) return
          zaloState.config = updated && typeof updated === 'object'
            ? {
                ...zaloState.config,
                ...updated,
                bot: updated.bot !== undefined ? updated.bot : zaloState.config.bot
              }
            : { ...zaloState.config, [field]: nextValue }
          zaloState.savingSetting = false
          renderZaloBody()
          showToast('Đã lưu cài đặt Bot Zalo', 'success')
        } catch (err) {
          if (!isMounted()) return
          zaloState.config[field] = prevValue
          zaloState.savingSetting = false
          renderZaloBody()
          showToast(`Lưu cài đặt thất bại: ${err?.message || 'Lỗi không xác định'}`, 'error')
        }
      }
    })

    const sendTestBtn = zaloBody.querySelector?.('#btn-zalo-send-test')
    if (sendTestBtn) {
      sendTestBtn.onclick = async () => {
        if (zaloState.sendingTest) return
        zaloState.sendingTest = true
        renderZaloBody()
        try {
          await api.sendZaloTest(classId)
          if (!isMounted()) return
          zaloState.sendingTest = false
          renderZaloBody()
          showToast('Đã gửi tin nhắn thử tới nhóm Zalo', 'success')
        } catch (err) {
          if (!isMounted()) return
          zaloState.sendingTest = false
          renderZaloBody()
          showToast(`Gửi tin thử thất bại: ${err?.message || 'Lỗi không xác định'}`, 'error')
        }
      }
    }

    const unlinkBtn = zaloBody.querySelector?.('#btn-zalo-unlink')
    if (unlinkBtn) {
      unlinkBtn.onclick = async () => {
        if (zaloState.unlinking) return
        const confirmed = await mochiConfirm({
          title: 'Huỷ liên kết Bot Zalo?',
          message: 'Lớp học sẽ ngừng nhận thông báo bài tập và lịch học trên nhóm Zalo này.',
          confirmLabel: 'Huỷ liên kết',
          tone: 'danger'
        })
        if (!confirmed || !isMounted()) return

        zaloState.unlinking = true
        renderZaloBody()
        try {
          await api.unlinkZalo(classId)
          if (!isMounted()) return
          zaloState.config = null
          zaloState.pendingCode = null
          zaloState.unlinking = false
          renderZaloBody()
          showToast('Đã huỷ liên kết Bot Zalo', 'success')
        } catch (err) {
          if (!isMounted()) return
          zaloState.unlinking = false
          renderZaloBody()
          showToast(`Huỷ liên kết thất bại: ${err?.message || 'Lỗi không xác định'}`, 'error')
        }
      }
    }
  }

  const bindScheduleEvents = () => {
    const retryBtn = scheduleBody.querySelector?.('#btn-schedule-retry')
    if (retryBtn) retryBtn.onclick = () => loadAll()

    const addBtn = scheduleBody.querySelector?.('#btn-schedule-add-slot')
    if (addBtn) {
      addBtn.onclick = () => {
        if (scheduleState.saving) return
        syncScheduleFromDOM()
        if (scheduleState.slots.length >= MAX_SCHEDULE_SLOTS) return
        const nextWeekday = (scheduleState.slots.length % 7) + 1
        scheduleState.slots.push({ weekday: nextWeekday, startTime: '', endTime: '', note: '' })
        scheduleState.formError = ''
        renderScheduleBody()
      }
    }

    const removeBtns = scheduleBody.querySelectorAll?.('.zalo-slot-remove') || []
    removeBtns.forEach(btn => {
      btn.onclick = () => {
        if (scheduleState.saving) return
        syncScheduleFromDOM()
        const rawIdx = btn.dataset?.removeIndex ?? btn.getAttribute?.('data-remove-index')
        const idx = Number(rawIdx)
        if (Number.isInteger(idx) && idx >= 0 && idx < scheduleState.slots.length) {
          scheduleState.slots.splice(idx, 1)
        }
        scheduleState.formError = ''
        renderScheduleBody()
      }
    })

    const saveBtn = scheduleBody.querySelector?.('#btn-schedule-save')
    if (saveBtn) {
      saveBtn.onclick = async () => {
        if (scheduleState.saving) return
        syncScheduleFromDOM()
        const validation = validateSlotsForm(scheduleState.slots)
        if (!validation.ok) {
          showInlineScheduleError(validation.error)
          return
        }

        showInlineScheduleError('')
        scheduleState.saving = true
        renderScheduleBody()

        try {
          const res = await api.setClassSchedule(classId, validation.value)
          if (!isMounted()) return
          const nextSlots = Array.isArray(res)
            ? res
            : (Array.isArray(res?.schedule) ? res.schedule : validation.value)
          scheduleState.slots = normalizeScheduleSlots(nextSlots)
          scheduleState.saving = false
          scheduleState.formError = ''
          renderScheduleBody()
          showToast('Đã lưu lịch học hằng tuần', 'success')
        } catch (err) {
          if (!isMounted()) return
          const msg = err?.message || 'Không thể lưu lịch học.'
          scheduleState.saving = false
          scheduleState.formError = msg
          renderScheduleBody()
          showToast(`Lưu lịch thất bại: ${msg}`, 'error')
        }
      }
    }
  }

  loadAll()

  return {
    reload: () => {
      if (!isMounted()) return Promise.resolve()
      return loadAll()
    },
    destroy: () => {
      destroyed = true
      requestId++
      clearCountdown()
    }
  }
}
