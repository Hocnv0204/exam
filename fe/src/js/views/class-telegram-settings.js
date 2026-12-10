import { api } from '../api.js'
import { showToast } from '../components/toast.js'
import { mochiConfirm } from '../components/mochi-dialog.js'
import { isAdminProUI } from '../ui-flag.js'

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

export function renderTelegramCard(isPro = isAdminProUI()) {
  if (isPro) {
    return `
      <!-- Bot Telegram -->
      <div class="card ap-tab-card ap-tg-card" id="telegram-config-card">
        <h2 class="ap-card-section-title ap-tg-card-title" style="margin-bottom:12px;">
          <i class="fa-brands fa-telegram" style="color:var(--ap-blue);" aria-hidden="true"></i> Bot Telegram của lớp
        </h2>
        <div id="telegram-config-body" class="ap-tg-body">
          <div class="ap-tg-muted" style="color:var(--ap-muted); font-size:14px; font-weight:600;">Đang tải cấu hình Telegram...</div>
        </div>
      </div>
    `
  }

  return `
    <!-- Telegram Bot Config Card -->
    <div class="card" id="telegram-config-card" style="padding:24px; border-radius:16px;">
      <h2 style="font-family:var(--font-heading); font-size:18px; font-weight:700; color:#0f172a; margin:0 0 16px 0; display:flex; align-items:center; gap:8px;">
        <i class="fa-brands fa-telegram" style="color:#0088cc;" aria-hidden="true"></i> Cấu hình Bot Telegram
      </h2>
      <div id="telegram-config-body">
        <div style="color:#64748b;">Đang tải cấu hình Telegram...</div>
      </div>
    </div>
  `
}

export async function loadTelegramConfig(classId) {
  try {
    const config = await api.getTelegramConfig(classId)
    return config
  } catch (e) {
    console.error('Failed to load telegram config:', e)
    return null
  }
}

export function renderTelegramConfigUI(classId, config, container, { isPro, isAlive = () => true } = {}) {
  if (!container || !isAlive()) return

  const resolvedPro = typeof isPro === 'boolean'
    ? isPro
    : Boolean(typeof document !== 'undefined' && document.getElementById?.('telegram-config-card')?.classList?.contains('ap-tab-card'))

  const rawBot = typeof window !== 'undefined' && window.TELEGRAM_BOT_USERNAME
    ? String(window.TELEGRAM_BOT_USERNAME)
    : 'MyExamSystemBot'
  const botUsername = rawBot.startsWith('@') ? rawBot : `@${rawBot}`
  const linkCmd = `/link ${classId ?? ''}`

  let busy = false

  if (!config) {
    if (resolvedPro) {
      container.innerHTML = `
        <div class="ap-tg-box ap-tg-box--empty">
          <p class="ap-tg-box-title">Chưa liên kết Telegram</p>
          <p class="ap-tg-box-desc">
            Để nhận thông báo nộp bài và tóm tắt điểm danh, mời bot <strong>${escapeHtml(botUsername)}</strong> vào nhóm/kênh của lớp và gõ lệnh:
          </p>
          <div class="ap-tg-cmd-row">
            <code class="ap-tg-cmd-text">${escapeHtml(linkCmd)}</code>
            <button type="button" class="btn-primary btn-copy-link" data-copy="${escapeHtml(linkCmd)}" style="min-height:44px;">
              <i class="fa-regular fa-copy" aria-hidden="true"></i> Copy
            </button>
          </div>
        </div>
      `
    } else {
      container.innerHTML = `
        <div style="background:#f8fafc; border:1px dashed #cbd5e1; padding:18px; border-radius:12px;">
          <p style="margin:0 0 8px 0; color:#334155; font-weight:700;">Chưa liên kết Telegram</p>
          <p style="margin:0 0 12px 0; color:#64748b; font-size:13px; line-height:1.5;">
            Để nhận thông báo nộp bài và tóm tắt điểm danh, mời bot <strong>${escapeHtml(botUsername)}</strong> vào nhóm/kênh của lớp và gõ lệnh:
          </p>
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; background:#ffffff; border:1px solid #e2e8f0; padding:8px 12px; border-radius:8px; max-width:500px;">
            <code style="flex:1 1 140px; font-family:monospace; color:#0f172a; font-size:13px; word-break:break-all;">${escapeHtml(linkCmd)}</code>
            <button type="button" class="btn-copy-link" data-copy="${escapeHtml(linkCmd)}" style="min-height:44px; padding:8px 14px; font-size:13px; border-radius:8px; cursor:pointer; background:#0066cc; border:none; color:#ffffff; font-weight:600; display:inline-flex; align-items:center; gap:6px;">
              <i class="fa-regular fa-copy" aria-hidden="true"></i> Copy
            </button>
          </div>
        </div>
      `
    }

    container.querySelectorAll?.('.btn-copy-link')?.forEach(btn => {
      btn.onclick = () => {
        if (!isAlive()) return
        const text = btn.getAttribute?.('data-copy') || ''
        if (typeof navigator === 'undefined' || !navigator?.clipboard?.writeText) {
          showToast('Trình duyệt không hỗ trợ sao chép tự động', 'error')
          return
        }
        navigator.clipboard.writeText(text).then(() => {
          showToast('Đã sao chép lệnh vào clipboard', 'success')
        }).catch(() => {
          showToast('Sao chép thất bại', 'error')
        })
      }
    })
    return
  }

  const enabled = Boolean(config.is_enabled)
  const statusLabel = enabled ? 'Đang bật' : 'Đã tắt'
  const statusColor = enabled ? '#10b981' : '#94a3b8'

  if (resolvedPro) {
    container.innerHTML = `
      <div class="ap-tg-box">
        <div class="ap-tg-linked-row">
          <div class="ap-tg-meta">
            <div class="ap-tg-group-name">Nhóm/kênh: <span>${escapeHtml(config.chat_title || 'N/A')}</span></div>
            <div class="ap-tg-sub">Chat ID: <code>${escapeHtml(config.chat_id)}</code></div>
            <div class="ap-tg-sub">Trạng thái: <span class="ap-tg-status-pill ${enabled ? 'is-on' : 'is-off'}">${statusLabel}</span></div>
          </div>
          <div class="ap-tg-actions">
            <button type="button" class="btn-toggle-telegram ${enabled ? 'btn-secondary' : 'btn-primary'}" data-enabled="${!enabled}" style="min-height:44px;">
              ${enabled ? 'Tắt thông báo' : 'Bật thông báo'}
            </button>
            <button type="button" class="ap-btn-danger btn-unlink-telegram" style="min-height:44px;">
              Hủy liên kết
            </button>
          </div>
        </div>
      </div>
    `
  } else {
    container.innerHTML = `
      <div style="background:#f8fafc; border:1px solid #e2e8f0; padding:18px; border-radius:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:16px;">
          <div style="min-width:0;">
            <div style="color:#334155; font-weight:700; font-size:15px; word-break:break-word;">Nhóm/kênh: <span style="color:#0f172a;">${escapeHtml(config.chat_title || 'N/A')}</span></div>
            <div style="color:#64748b; font-size:13px; margin-top:4px; word-break:break-all;">Chat ID: <span style="font-family:monospace;">${escapeHtml(config.chat_id)}</span></div>
            <div style="color:#64748b; font-size:13px; margin-top:4px;">Trạng thái: <span style="color:${statusColor}; font-weight:700;">${statusLabel}</span></div>
          </div>
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            <button type="button" class="btn-toggle-telegram" data-enabled="${!enabled}" style="min-height:44px; padding:8px 16px; font-size:13px; border-radius:8px; cursor:pointer; background:${enabled ? '#f1f5f9' : '#0066cc'}; border:${enabled ? '1px solid #cbd5e1' : 'none'}; color:${enabled ? '#0f172a' : '#ffffff'}; font-weight:600;">
              ${enabled ? 'Tắt thông báo' : 'Bật thông báo'}
            </button>
            <button type="button" class="btn-unlink-telegram" style="min-height:44px; padding:8px 16px; font-size:13px; border-radius:8px; cursor:pointer; background:#fee2e2; border:1px solid #fecaca; color:#b91c1c; font-weight:600;">
              Hủy liên kết
            </button>
          </div>
        </div>
      </div>
    `
  }

  const toggleBtn = container.querySelector?.('.btn-toggle-telegram')
  const unlinkBtn = container.querySelector?.('.btn-unlink-telegram')

  const setButtonsDisabled = (disabled) => {
    if (toggleBtn) toggleBtn.disabled = disabled
    if (unlinkBtn) unlinkBtn.disabled = disabled
  }

  if (toggleBtn) {
    toggleBtn.onclick = async () => {
      if (busy || !isAlive()) return
      busy = true
      setButtonsDisabled(true)
      const nextEnabled = toggleBtn.getAttribute?.('data-enabled') === 'true'
      showToast('Đang cập nhật cấu hình Telegram...', 'info')
      try {
        const updated = await api.updateTelegramConfig({
          classId,
          chatId: config.chat_id,
          chatTitle: config.chat_title,
          isEnabled: nextEnabled
        })
        if (!isAlive()) return
        showToast('Đã cập nhật trạng thái thông báo', 'success')
        renderTelegramConfigUI(classId, updated, container, { isPro: resolvedPro, isAlive })
      } catch (e) {
        if (!isAlive()) return
        busy = false
        setButtonsDisabled(false)
        showToast(`Cập nhật thất bại: ${e?.message || 'Lỗi không xác định'}`, 'error')
      }
    }
  }

  if (unlinkBtn) {
    unlinkBtn.onclick = async () => {
      if (busy || !isAlive()) return
      busy = true
      setButtonsDisabled(true)
      try {
        const confirmed = await mochiConfirm({
          title: 'Hủy liên kết Telegram?',
          message: 'Bạn có chắc muốn hủy liên kết Telegram của lớp học này?',
          confirmLabel: 'Hủy liên kết',
          tone: 'primary'
        })
        if (!confirmed || !isAlive()) {
          if (isAlive()) {
            busy = false
            setButtonsDisabled(false)
          }
          return
        }
        showToast('Đang hủy liên kết...', 'info')
        await api.deleteTelegramConfig(classId)
        if (!isAlive()) return
        showToast('Đã hủy liên kết Telegram', 'success')
        renderTelegramConfigUI(classId, null, container, { isPro: resolvedPro, isAlive })
      } catch (e) {
        if (!isAlive()) return
        busy = false
        setButtonsDisabled(false)
        showToast(`Hủy liên kết thất bại: ${e?.message || 'Lỗi không xác định'}`, 'error')
      }
    }
  }
}

export function bindTelegramSettings(classId) {
  const card = document.getElementById('telegram-config-card')
  const bodyEl = document.getElementById('telegram-config-body')
  if (!bodyEl) return { destroy: () => {} }

  const isPro = Boolean(card?.classList?.contains('ap-tab-card'))
  let destroyed = false
  let requestId = 0

  const isAlive = () => (
    !destroyed &&
    document.getElementById('telegram-config-body') === bodyEl &&
    (!card || document.getElementById('telegram-config-card') === card)
  )

  const run = async () => {
    if (!isAlive()) return
    const myReqId = ++requestId
    bodyEl.innerHTML = isPro
      ? `<div class="ap-tg-muted" style="color:var(--ap-muted); font-size:14px; font-weight:600;">Đang tải cấu hình Telegram...</div>`
      : `<div style="color:#64748b; font-size:14px;">Đang tải cấu hình Telegram...</div>`

    const config = await loadTelegramConfig(classId)
    if (!isAlive() || myReqId !== requestId) return
    renderTelegramConfigUI(classId, config, bodyEl, { isPro, isAlive })
  }

  run()

  return {
    destroy: () => {
      destroyed = true
      requestId++
    }
  }
}

export function bindTelegramConfigEvents(classId) {
  return bindTelegramSettings(classId)
}
