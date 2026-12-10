import { api } from '../api.js'
import { openModal } from '../components/modal.js'
import { showToast } from '../components/toast.js'
import { mochiConfirm } from '../components/mochi-dialog.js'
import { escapeHtml } from '../utils/download-helper.js'
import { isAdminProUI } from '../ui-flag.js'

if (typeof document !== 'undefined' && document.head) {
  import('../../css/admin-pro/pages/class-zalo.css')
}

export const DEFAULT_ZALO_BOT_MAX_GROUPS = 3

export function getZaloBotDisplayName(bot) {
  const name = String(bot?.displayName ?? '').trim() || String(bot?.accountName ?? '').trim()
  return name || 'Bot'
}

export function isZaloBotFull(bot, maxGroups = DEFAULT_ZALO_BOT_MAX_GROUPS) {
  const max = Number(maxGroups) > 0 ? Number(maxGroups) : DEFAULT_ZALO_BOT_MAX_GROUPS
  const count = Math.max(0, Number(bot?.groupCount) || 0)
  return count >= max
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

function isBotBusy(busyBotIds, botId) {
  if (!botId || !busyBotIds) return false
  if (typeof busyBotIds.has === 'function') return busyBotIds.has(botId)
  if (Array.isArray(busyBotIds)) return busyBotIds.includes(botId)
  if (typeof busyBotIds === 'object') return Boolean(busyBotIds[botId])
  return false
}

export function renderZaloBotsModalShellHTML({ isPro = true } = {}) {
  const guideText = 'Tạo bot ở Zalo Bot Platform, dán token vào đây. Mỗi bot vào tối đa 3 nhóm.'

  if (isPro) {
    return `
      <div class="ap-zalo-bots-shell">
        <div class="ap-zalo-notice">
          <div class="ap-zalo-notice-title"><i class="fa-solid fa-circle-info" aria-hidden="true"></i> Hướng dẫn</div>
          <div>${guideText}</div>
        </div>
        <form id="zalo-bot-add-form" class="ap-zalo-bot-add-form" autocomplete="off">
          <label for="zalo-bot-token-input" class="ap-zalo-bot-add-label">Thêm bot mới</label>
          <div class="ap-zalo-bot-add-row">
            <input
              type="password"
              id="zalo-bot-token-input"
              class="form-input ap-zalo-bot-token-input"
              autocomplete="off"
              spellcheck="false"
              autocapitalize="off"
              placeholder="Dán token bot Zalo..."
            >
            <button type="submit" id="btn-zalo-bot-add" class="btn-primary">
              <i class="fa-solid fa-plus" aria-hidden="true"></i> Thêm
            </button>
          </div>
        </form>
        <div id="zalo-bots-list-container" class="ap-zalo-bots-list-wrap"></div>
      </div>
    `
  }

  return `
    <div style="display:flex; flex-direction:column; gap:14px;">
      <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:12px 14px; font-size:13px; color:#334155; line-height:1.5;">
        <strong style="color:#0f172a;"><i class="fa-solid fa-circle-info" aria-hidden="true"></i> Hướng dẫn:</strong> ${guideText}
      </div>
      <form id="zalo-bot-add-form" autocomplete="off" style="display:flex; flex-direction:column; gap:8px; padding:12px 14px; border:1px solid #e2e8f0; border-radius:10px; background:#ffffff;">
        <label for="zalo-bot-token-input" style="font-size:13px; font-weight:700; color:#0f172a;">Thêm bot mới</label>
        <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
          <input
            type="password"
            id="zalo-bot-token-input"
            class="form-input"
            autocomplete="off"
            spellcheck="false"
            autocapitalize="off"
            placeholder="Dán token bot Zalo..."
            style="flex:1 1 220px; min-width:0; min-height:44px; box-sizing:border-box;"
          >
          <button type="submit" id="btn-zalo-bot-add" class="btn-primary" style="min-height:44px; padding:10px 18px; width:auto; border-radius:8px; font-weight:700; display:inline-flex; align-items:center; justify-content:center; gap:6px; cursor:pointer;">
            <i class="fa-solid fa-plus" aria-hidden="true"></i> Thêm
          </button>
        </div>
      </form>
      <div id="zalo-bots-list-container" style="display:flex; flex-direction:column; gap:10px;"></div>
    </div>
  `
}

export function renderBotsListHTML(botsState = {}, { isPro = true } = {}) {
  if (botsState.loading) {
    return isPro
      ? `<div class="ap-zalo-muted" role="status">Đang tải danh sách bot Zalo...</div>`
      : `<div role="status" style="color:#64748b; font-size:13px; padding:8px 0;">Đang tải danh sách bot Zalo...</div>`
  }

  if (botsState.error) {
    if (isPro) {
      return `
        <div class="ap-zalo-notice ap-zalo-notice--danger" role="alert">
          <div class="ap-zalo-notice-title"><i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i> Không tải được danh sách bot Zalo</div>
          <div>${escapeHtml(botsState.error)}</div>
        </div>
        <div class="ap-zalo-actions">
          <button type="button" id="btn-zalo-bots-retry" class="btn-secondary">
            <i class="fa-solid fa-rotate-right" aria-hidden="true"></i> Thử lại
          </button>
        </div>
      `
    }

    return `
      <div role="alert" style="background:#fef2f2; border:1px solid #fecaca; padding:12px 14px; border-radius:10px; color:#b91c1c; font-size:13px;">
        <strong>Không tải được danh sách bot Zalo:</strong> ${escapeHtml(botsState.error)}
      </div>
      <div>
        <button type="button" id="btn-zalo-bots-retry" style="min-height:44px; padding:10px 16px; font-size:13px; border-radius:8px; cursor:pointer; background:#f1f5f9; border:1px solid #cbd5e1; color:#0f172a; font-weight:600; display:inline-flex; align-items:center; gap:6px;">
          <i class="fa-solid fa-rotate-right" aria-hidden="true"></i> Thử lại
        </button>
      </div>
    `
  }

  const bots = Array.isArray(botsState.bots) ? botsState.bots : []
  if (!bots.length) {
    return isPro
      ? `<div class="ap-zalo-bots-empty">Chưa có bot Zalo nào. Hãy dán token bot ở trên để thêm.</div>`
      : `<div style="padding:14px; border:1px dashed #cbd5e1; border-radius:10px; background:#f8fafc; color:#64748b; font-size:13px;">Chưa có bot Zalo nào. Hãy dán token bot ở trên để thêm.</div>`
  }

  const maxGroups = Number(botsState.maxGroups) > 0 ? Number(botsState.maxGroups) : DEFAULT_ZALO_BOT_MAX_GROUPS

  return bots.map(bot => {
    const id = String(bot?.id ?? '')
    const safeId = escapeHtml(id)
    const name = getZaloBotDisplayName(bot)
    const accountName = String(bot?.accountName ?? '').trim()
    const groupCount = Math.max(0, Number(bot?.groupCount) || 0)
    const full = groupCount >= maxGroups
    const isActive = bot?.isActive !== false
    const statusText = isActive ? 'Đang bật' : 'Đã tắt'
    const toggleLabel = isActive ? 'Tắt' : 'Bật'
    const busy = isBotBusy(botsState.busyBotIds, id)
    const disabledAttr = busy ? 'disabled' : ''
    const lastError = String(bot?.lastError ?? '').trim()
    const errAt = formatErrorTimestamp(bot?.lastErrorAt)

    if (isPro) {
      const fullBadge = full ? `<span class="ap-zalo-bot-badge is-full">Đã đầy</span>` : ''
      const errHtml = lastError ? `
        <div class="ap-zalo-notice ap-zalo-notice--warn" role="alert">
          <div class="ap-zalo-notice-title"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Lỗi gần nhất</div>
          <div>${escapeHtml(lastError)}${errAt ? ` <small>(${escapeHtml(errAt)})</small>` : ''}</div>
        </div>
      ` : ''

      return `
        <div class="ap-zalo-bot-item" data-bot-id="${safeId}">
          <div class="ap-zalo-bot-head">
            <div class="ap-zalo-bot-identity">
              <div class="ap-zalo-bot-name">${escapeHtml(name)}</div>
              <div class="ap-zalo-bot-meta">
                <span>Tài khoản: <strong>${accountName ? escapeHtml(accountName) : '—'}</strong></span>
                <span aria-hidden="true">·</span>
                <span>${groupCount}/${maxGroups} nhóm</span>
                ${fullBadge}
              </div>
            </div>
            <span class="ap-zalo-status-pill ${isActive ? 'is-on' : 'is-off'}">${statusText}</span>
          </div>
          ${errHtml}
          <div class="ap-zalo-bot-actions">
            <button type="button" class="btn-secondary btn-zalo-bot-toggle" data-bot-id="${safeId}" data-next-active="${isActive ? 'false' : 'true'}" ${disabledAttr}>
              <i class="fa-solid ${isActive ? 'fa-pause' : 'fa-play'}" aria-hidden="true"></i> ${toggleLabel}
            </button>
            <button type="button" class="btn-secondary btn-zalo-bot-reset-webhook" data-bot-id="${safeId}" ${disabledAttr}>
              <i class="fa-solid fa-rotate" aria-hidden="true"></i> Đăng ký lại webhook
            </button>
            <button type="button" class="ap-btn-danger btn-zalo-bot-delete" data-bot-id="${safeId}" ${disabledAttr}>
              <i class="fa-solid fa-trash-can" aria-hidden="true"></i> Xoá
            </button>
          </div>
        </div>
      `
    }

    const classicFullBadge = full
      ? `<span style="font-size:11px; font-weight:700; padding:2px 8px; border-radius:999px; background:#fef3c7; color:#b45309; border:1px solid #fde68a;">Đã đầy</span>`
      : ''
    const classicErrHtml = lastError ? `
      <div role="alert" style="background:#fffbeb; border:1px solid #fde68a; padding:10px 12px; border-radius:8px; color:#b45309; font-size:12px; line-height:1.45;">
        <strong><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Lỗi gần nhất:</strong>
        ${escapeHtml(lastError)}${errAt ? ` <span style="opacity:0.85;">(${escapeHtml(errAt)})</span>` : ''}
      </div>
    ` : ''

    return `
      <div data-bot-id="${safeId}" style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:12px; padding:14px; display:flex; flex-direction:column; gap:10px;">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">
          <div style="min-width:0; display:flex; flex-direction:column; gap:4px;">
            <div style="font-size:14px; font-weight:700; color:#0f172a; word-break:break-word;">${escapeHtml(name)}</div>
            <div style="font-size:12px; color:#475569; display:flex; align-items:center; flex-wrap:wrap; gap:6px;">
              <span>Tài khoản: <strong style="color:#0f172a;">${accountName ? escapeHtml(accountName) : '—'}</strong></span>
              <span aria-hidden="true">·</span>
              <span>${groupCount}/${maxGroups} nhóm</span>
              ${classicFullBadge}
            </div>
          </div>
          <span style="font-size:12px; font-weight:700; padding:4px 10px; border-radius:999px; background:${isActive ? '#dcfce7' : '#f1f5f9'}; color:${isActive ? '#15803d' : '#64748b'};">${statusText}</span>
        </div>
        ${classicErrHtml}
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="btn-zalo-bot-toggle" data-bot-id="${safeId}" data-next-active="${isActive ? 'false' : 'true'}" ${disabledAttr} style="min-height:44px; padding:8px 14px; font-size:13px; border-radius:8px; cursor:pointer; background:#ffffff; border:1px solid #cbd5e1; color:#0f172a; font-weight:600; display:inline-flex; align-items:center; gap:6px;">
            <i class="fa-solid ${isActive ? 'fa-pause' : 'fa-play'}" aria-hidden="true"></i> ${toggleLabel}
          </button>
          <button type="button" class="btn-zalo-bot-reset-webhook" data-bot-id="${safeId}" ${disabledAttr} style="min-height:44px; padding:8px 14px; font-size:13px; border-radius:8px; cursor:pointer; background:#ffffff; border:1px solid #cbd5e1; color:#0f172a; font-weight:600; display:inline-flex; align-items:center; gap:6px;">
            <i class="fa-solid fa-rotate" aria-hidden="true"></i> Đăng ký lại webhook
          </button>
          <button type="button" class="btn-zalo-bot-delete" data-bot-id="${safeId}" ${disabledAttr} style="min-height:44px; padding:8px 14px; font-size:13px; border-radius:8px; cursor:pointer; background:#fee2e2; border:1px solid #fecaca; color:#b91c1c; font-weight:600; display:inline-flex; align-items:center; gap:6px;">
            <i class="fa-solid fa-trash-can" aria-hidden="true"></i> Xoá
          </button>
        </div>
      </div>
    `
  }).join('')
}

function resolveConflictGroupCount(err, bot) {
  const fromErr = err?.groupCount ?? err?.data?.groupCount
  if (Number.isFinite(Number(fromErr)) && Number(fromErr) > 0) return Number(fromErr)
  if (Number.isFinite(Number(bot?.groupCount)) && Number(bot.groupCount) > 0) return Number(bot.groupCount)
  const msgMatch = String(err?.message || '').match(/(\d+)/)
  if (msgMatch) return Number(msgMatch[1])
  return 1
}

function isContainerConnected(container) {
  if (!container) return false
  if (typeof container.isConnected === 'boolean') return container.isConnected
  if (typeof document !== 'undefined' && typeof document.contains === 'function') {
    return document.contains(container)
  }
  return true
}

export function mountZaloBotsPanel(container, { isPro = isAdminProUI(), onChange, isActive = () => true } = {}) {
  if (!container) {
    return {
      reload: () => Promise.resolve(),
      destroy: () => {}
    }
  }

  let destroyed = false
  let requestId = 0

  const panelState = {
    loading: true,
    error: '',
    maxGroups: DEFAULT_ZALO_BOT_MAX_GROUPS,
    bots: [],
    adding: false,
    busyBotIds: new Set()
  }

  container.innerHTML = renderZaloBotsModalShellHTML({ isPro })

  const listContainer = container.querySelector('#zalo-bots-list-container')
  const addForm = container.querySelector('#zalo-bot-add-form')
  const tokenInput = container.querySelector('#zalo-bot-token-input')
  const addBtn = container.querySelector('#btn-zalo-bot-add')

  const isAlive = () => {
    if (destroyed) return false
    if (typeof isActive === 'function' && !isActive()) return false
    if (!isContainerConnected(container)) return false
    if (!listContainer) return false
    if (typeof container.querySelector === 'function') {
      if (container.querySelector('#zalo-bots-list-container') !== listContainer) return false
    }
    return true
  }

  const renderList = () => {
    if (!isAlive()) return
    listContainer.innerHTML = renderBotsListHTML(panelState, { isPro })
    bindListEvents()
  }

  const loadBots = async () => {
    if (!isAlive()) return
    const myReqId = ++requestId
    panelState.loading = true
    panelState.error = ''
    renderList()

    try {
      const res = await api.getZaloBots()
      if (!isAlive() || myReqId !== requestId) return
      panelState.loading = false
      panelState.maxGroups = Number(res?.maxGroups) > 0 ? Number(res.maxGroups) : DEFAULT_ZALO_BOT_MAX_GROUPS
      panelState.bots = Array.isArray(res?.bots) ? res.bots : (Array.isArray(res) ? res : [])
      renderList()
    } catch (err) {
      if (!isAlive() || myReqId !== requestId) return
      panelState.loading = false
      panelState.error = err?.message || 'Không thể tải danh sách bot Zalo.'
      renderList()
    }
  }

  const setAddingUi = (adding) => {
    panelState.adding = adding
    if (!isAlive()) return
    if (addBtn) {
      addBtn.disabled = adding
      addBtn.innerHTML = adding
        ? '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Đang thêm...'
        : '<i class="fa-solid fa-plus" aria-hidden="true"></i> Thêm'
    }
    if (tokenInput) tokenInput.disabled = adding
  }

  if (addForm) {
    addForm.onsubmit = async (e) => {
      e.preventDefault()
      if (!isAlive() || panelState.adding) return
      const token = String(tokenInput?.value ?? '').trim()
      if (!token) {
        showToast('Vui lòng dán token bot Zalo', 'warning')
        tokenInput?.focus?.()
        return
      }

      setAddingUi(true)
      try {
        const res = await api.addZaloBot(token)
        if (tokenInput) tokenInput.value = ''
        const botName = getZaloBotDisplayName(res?.bot)
        if (res?.webhookOk === false) {
          showToast(`Đã thêm bot ${botName}. Chưa đăng ký được webhook, bấm Đăng ký lại`, 'warning', { duration: 6000 })
        } else {
          showToast(`Đã thêm bot ${botName}`, 'success')
        }
        await loadBots()
        onChange?.()
      } catch (err) {
        showToast(`Thêm bot thất bại: ${err?.message || 'Lỗi không xác định'}`, 'error')
      } finally {
        if (isAlive()) setAddingUi(false)
        else panelState.adding = false
      }
    }
  }

  const bindListEvents = () => {
    if (!isAlive()) return

    const retryBtn = listContainer.querySelector?.('#btn-zalo-bots-retry')
    if (retryBtn) retryBtn.onclick = () => loadBots()

    const toggleBtns = listContainer.querySelectorAll?.('.btn-zalo-bot-toggle') || []
    toggleBtns.forEach(btn => {
      btn.onclick = async () => {
        if (!isAlive()) return
        const botId = btn.dataset?.botId || btn.getAttribute?.('data-bot-id')
        if (!botId || panelState.busyBotIds.has(botId)) return
        const bot = panelState.bots.find(b => String(b?.id) === botId)
        const nextActive = bot ? bot.isActive === false : (btn.dataset?.nextActive === 'true')

        panelState.busyBotIds.add(botId)
        renderList()
        try {
          await api.setZaloBotActive(botId, nextActive)
          panelState.busyBotIds.delete(botId)
          showToast(nextActive ? 'Đã bật bot Zalo' : 'Đã tắt bot Zalo', 'success')
          await loadBots()
          onChange?.()
        } catch (err) {
          showToast(`Cập nhật trạng thái bot thất bại: ${err?.message || 'Lỗi không xác định'}`, 'error')
        } finally {
          if (panelState.busyBotIds.delete(botId) && isAlive()) renderList()
        }
      }
    })

    const resetBtns = listContainer.querySelectorAll?.('.btn-zalo-bot-reset-webhook') || []
    resetBtns.forEach(btn => {
      btn.onclick = async () => {
        if (!isAlive()) return
        const botId = btn.dataset?.botId || btn.getAttribute?.('data-bot-id')
        if (!botId || panelState.busyBotIds.has(botId)) return

        panelState.busyBotIds.add(botId)
        renderList()
        try {
          const res = await api.resetZaloBotWebhook(botId)
          panelState.busyBotIds.delete(botId)
          if (!isAlive()) return
          if (res?.webhookOk === false) {
            showToast('Chưa đăng ký được webhook, bấm Đăng ký lại để thử lại', 'warning')
          } else {
            showToast('Đã đăng ký lại webhook cho bot Zalo', 'success')
          }
          await loadBots()
          onChange?.()
        } catch (err) {
          showToast(`Đăng ký lại webhook thất bại: ${err?.message || 'Lỗi không xác định'}`, 'error')
        } finally {
          if (panelState.busyBotIds.delete(botId) && isAlive()) renderList()
        }
      }
    })

    const deleteBtns = listContainer.querySelectorAll?.('.btn-zalo-bot-delete') || []
    deleteBtns.forEach(btn => {
      btn.onclick = async () => {
        if (!isAlive()) return
        const botId = btn.dataset?.botId || btn.getAttribute?.('data-bot-id')
        if (!botId || panelState.busyBotIds.has(botId)) return
        const bot = panelState.bots.find(b => String(b?.id) === botId)
        const botName = getZaloBotDisplayName(bot)

        panelState.busyBotIds.add(botId)
        renderList()
        try {
          const confirmed = await mochiConfirm({
            title: 'Xoá bot Zalo?',
            message: `Bạn có chắc muốn xoá bot "${botName}"?`,
            confirmLabel: 'Xoá bot',
            tone: 'danger'
          })
          if (!confirmed || !isAlive()) return

          try {
            await api.deleteZaloBot(botId, false)
          } catch (err) {
            if (err?.status === 409) {
              if (!isAlive()) return
              const count = resolveConflictGroupCount(err, bot)
              const forceConfirmed = await mochiConfirm({
                title: 'Bot đang được sử dụng',
                message: `Bot đang dùng cho ${count} nhóm — huỷ liên kết các nhóm và xoá?`,
                confirmLabel: 'Huỷ liên kết và xoá',
                tone: 'danger'
              })
              if (!forceConfirmed || !isAlive()) return
              await api.deleteZaloBot(botId, true)
            } else {
              throw err
            }
          }

          panelState.busyBotIds.delete(botId)
          showToast(`Đã xoá bot ${botName}`, 'success')
          await loadBots()
          onChange?.()
        } catch (err) {
          showToast(`Xoá bot thất bại: ${err?.message || 'Lỗi không xác định'}`, 'error')
        } finally {
          if (panelState.busyBotIds.delete(botId) && isAlive()) renderList()
        }
      }
    })
  }

  const destroy = () => {
    destroyed = true
    requestId++
    if (addForm) addForm.onsubmit = null
  }

  loadBots()

  return { reload: loadBots, destroy }
}

export function openZaloBotsModal({ onChange } = {}) {
  const isPro = isAdminProUI()
  let isOpen = true
  let panel = null

  openModal(
    'Quản lý bot Zalo',
    '',
    null,
    {
      cancelLabel: 'Đóng',
      contentClass: isPro ? 'ap-zalo-bots-modal' : 'zalo-bots-modal',
      contentStyle: 'max-width:680px;',
      bodyStyle: 'max-height:70vh; overflow-y:auto;',
      onClose: () => {
        isOpen = false
        panel?.destroy?.()
      }
    }
  )

  const modalContainer = document.getElementById('modal-container')
  const modalBody = modalContainer?.querySelector?.('.modal-body')
  const panelContainer = modalBody || {
    isConnected: true,
    set innerHTML(_) {},
    querySelector: sel => (sel?.startsWith('#') ? document.getElementById(sel.slice(1)) : null)
  }

  panel = mountZaloBotsPanel(panelContainer, {
    isPro,
    onChange,
    isActive: () => isOpen
  })
}
