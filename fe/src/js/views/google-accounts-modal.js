import { api } from '../api.js'
import { openModal } from '../components/modal.js'
import { showToast } from '../components/toast.js'
import { mochiConfirm } from '../components/mochi-dialog.js'
import { escapeHtml } from '../utils/download-helper.js'
import { isAdminProUI } from '../ui-flag.js'

if (typeof document !== 'undefined' && document.head) {
  import('../../css/admin-pro/pages/google-accounts.css')
}

export function parseGoogleOAuthReturnFromHash(hashString) {
  const raw = String(hashString || '').replace(/^#/, '')
  if (!raw) return null
  const qIdx = raw.indexOf('?')
  if (qIdx < 0) return null

  const routePart = raw.slice(0, qIdx)
  const sp = new URLSearchParams(raw.slice(qIdx + 1))
  const google = sp.get('google')
  if (google !== 'connected' && google !== 'error') return null

  const reason = sp.get('reason') || ''
  const email = sp.get('email') || ''
  sp.delete('google')
  sp.delete('reason')
  sp.delete('email')
  const remaining = sp.toString()
  const cleanHash = `#${routePart || 'curriculum'}${remaining ? `?${remaining}` : ''}`

  return { google, reason, email, cleanHash }
}

export function formatGoogleOAuthReturnMessage({ google, reason = '', email = '' } = {}) {
  if (google === 'connected') {
    return {
      tone: 'success',
      text: email ? `Đã kết nối tài khoản Google ${email}` : 'Đã kết nối tài khoản Google'
    }
  }
  switch (reason) {
    case 'access_denied':
      return { tone: 'warning', text: 'Bạn đã huỷ cấp quyền kết nối Google.' }
    case 'redirect_uri_mismatch':
      return {
        tone: 'error',
        text: 'Sai Redirect URI trên Google Cloud Console. Hãy sao chép Redirect URI bên dưới và thêm vào Google Cloud Console.'
      }
    case 'missing_refresh_token':
      return {
        tone: 'error',
        text: 'Google không trả refresh token — hãy thu hồi quyền ứng dụng trong tài khoản Google rồi kết nối lại.'
      }
    case 'missing_scope':
      return {
        tone: 'warning',
        text: 'Bạn cần tick đủ quyền Google Meet khi xác nhận với Google.'
      }
    case 'token_exchange_failed':
      return { tone: 'error', text: 'Không thể đổi mã xác thực với Google. Vui lòng thử lại.' }
    case 'userinfo_failed':
      return { tone: 'error', text: 'Không đọc được thông tin email tài khoản Google.' }
    case 'save_failed':
      return { tone: 'error', text: 'Không thể lưu tài khoản Google vào hệ thống.' }
    default:
      return { tone: 'error', text: 'Kết nối tài khoản Google thất bại. Vui lòng thử lại.' }
  }
}

function formatErrorTimestamp(iso) {
  if (!iso) return ''
  try {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return ''
    return d.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
  } catch (_) {
    return ''
  }
}

function isAccountBusy(busyIds, accountId) {
  if (!accountId || !busyIds) return false
  if (typeof busyIds.has === 'function') return busyIds.has(accountId)
  if (Array.isArray(busyIds)) return busyIds.includes(accountId)
  return Boolean(busyIds[accountId])
}

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch (_) {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(ta)
      return ok
    } catch (_e2) {
      return false
    }
  }
}

function resolvePendingConflictCount(err, acc) {
  const fromDetails = err?.details?.pendingSessions ?? err?.pendingSessions
  if (Number.isFinite(Number(fromDetails)) && Number(fromDetails) > 0) return Number(fromDetails)
  if (Number.isFinite(Number(acc?.pendingSessions)) && Number(acc.pendingSessions) > 0) return Number(acc.pendingSessions)
  const msgMatch = String(err?.message || '').match(/(\d+)/)
  return msgMatch ? Number(msgMatch[1]) : 1
}

function renderOAuthBannerHTML(oauthBanner = null, { isPro = true } = {}) {
  if (!oauthBanner?.text) return ''
  const tone = oauthBanner.tone === 'success' ? 'ok' : (oauthBanner.tone === 'warning' ? 'warn' : 'danger')
  if (isPro) {
    return `
      <div class="ap-gacc-notice ap-gacc-notice--${tone}" role="alert">
        <div class="ap-gacc-notice-title">
          <i class="fa-solid ${tone === 'ok' ? 'fa-circle-check' : 'fa-circle-exclamation'}" aria-hidden="true"></i>
          ${escapeHtml(oauthBanner.text)}
        </div>
      </div>
    `
  }
  const bg = tone === 'ok' ? '#f0fdf4' : (tone === 'warn' ? '#fffbeb' : '#fef2f2')
  const border = tone === 'ok' ? '#bbf7d0' : (tone === 'warn' ? '#fde68a' : '#fecaca')
  const color = tone === 'ok' ? '#15803d' : (tone === 'warn' ? '#b45309' : '#b91c1c')
  return `
    <div role="alert" style="background:${bg}; border:1px solid ${border}; padding:12px 14px; border-radius:10px; color:${color}; font-size:13px; font-weight:600;">
      ${escapeHtml(oauthBanner.text)}
    </div>
  `
}

export function renderGoogleAccountsModalShellHTML({ isPro = true, oauthBanner = null } = {}) {
  const guideText = 'Kết nối tài khoản Google để tạo phòng Google Meet và tự động đồng bộ video ghi hình về bài học. Phòng cũ luôn đồng bộ bằng đúng tài khoản đã tạo ra nó.'
  const bannerHtml = renderOAuthBannerHTML(oauthBanner, { isPro })

  if (isPro) {
    return `
      <div class="ap-gacc-shell">
        <div id="google-oauth-banner-slot">${bannerHtml}</div>
        <div class="ap-gacc-notice">
          <div class="ap-gacc-notice-title"><i class="fa-solid fa-circle-info" aria-hidden="true"></i> Tài khoản Google Meet</div>
          <div>${guideText}</div>
        </div>
        <div class="ap-gacc-top-actions">
          <button type="button" id="btn-google-account-connect" class="btn-primary">
            <i class="fa-brands fa-google" aria-hidden="true"></i> Kết nối tài khoản Google
          </button>
        </div>
        <div id="google-redirect-uri-guide"></div>
        <div id="google-accounts-list-container" class="ap-gacc-list-wrap"></div>
      </div>
    `
  }

  return `
    <div style="display:flex; flex-direction:column; gap:14px;">
      <div id="google-oauth-banner-slot">${bannerHtml}</div>
      <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:12px 14px; font-size:13px; color:#334155; line-height:1.5;">
        <strong style="color:#0f172a;"><i class="fa-solid fa-circle-info" aria-hidden="true"></i> Tài khoản Google Meet:</strong> ${guideText}
      </div>
      <div style="display:flex; gap:10px; flex-wrap:wrap;">
        <button type="button" id="btn-google-account-connect" class="btn-primary" style="min-height:44px; padding:10px 18px; width:auto; border-radius:8px; font-weight:700; display:inline-flex; align-items:center; gap:8px; cursor:pointer;">
          <i class="fa-brands fa-google" aria-hidden="true"></i> Kết nối tài khoản Google
        </button>
      </div>
      <div id="google-redirect-uri-guide"></div>
      <div id="google-accounts-list-container" style="display:flex; flex-direction:column; gap:10px;"></div>
    </div>
  `
}

export function renderRedirectUriGuideHTML({ redirectUri = '', highlight = false, isPro = true } = {}) {
  if (!redirectUri) return ''
  const title = highlight
    ? 'Hướng dẫn sửa lỗi redirect_uri_mismatch trên Google Cloud Console'
    : 'Redirect URI dùng cho Google Cloud Console (Authorized redirect URIs)'

  if (isPro) {
    return `
      <div class="ap-gacc-notice ${highlight ? 'ap-gacc-notice--warn' : ''}">
        <div class="ap-gacc-notice-title"><i class="fa-solid fa-link" aria-hidden="true"></i> ${title}</div>
        <div class="ap-gacc-redirect-box">
          <code class="ap-gacc-redirect-code">${escapeHtml(redirectUri)}</code>
          <button type="button" class="btn-secondary ap-gacc-copy-btn" id="btn-copy-google-redirect-uri" data-uri="${escapeHtml(redirectUri)}">
            <i class="fa-regular fa-copy" aria-hidden="true"></i> Sao chép
          </button>
        </div>
      </div>
    `
  }

  return `
    <div style="background:${highlight ? '#fffbeb' : '#f8fafc'}; border:1px solid ${highlight ? '#fde68a' : '#e2e8f0'}; border-radius:10px; padding:12px 14px; font-size:12.5px; color:#334155; display:flex; flex-direction:column; gap:8px;">
      <strong style="color:${highlight ? '#b45309' : '#0f172a'};">${title}</strong>
      <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; background:#ffffff; border:1px solid #cbd5e1; border-radius:8px; padding:8px 10px;">
        <code style="font-size:12px; color:#0f172a; overflow-wrap:anywhere; flex:1 1 200px;">${escapeHtml(redirectUri)}</code>
        <button type="button" id="btn-copy-google-redirect-uri" data-uri="${escapeHtml(redirectUri)}" style="min-height:44px; padding:8px 14px; font-size:13px; border-radius:8px; cursor:pointer; background:#f1f5f9; border:1px solid #cbd5e1; color:#0f172a; font-weight:600; display:inline-flex; align-items:center; gap:6px;">
          <i class="fa-regular fa-copy" aria-hidden="true"></i> Sao chép
        </button>
      </div>
    </div>
  `
}

export function renderGoogleAccountsListHTML(accountsState = {}, { isPro = true } = {}) {
  if (accountsState.loading) {
    return isPro
      ? `<div class="ap-gacc-muted" role="status">Đang tải danh sách tài khoản Google...</div>`
      : `<div role="status" style="color:#64748b; font-size:13px; padding:8px 0;">Đang tải danh sách tài khoản Google...</div>`
  }

  if (accountsState.error) {
    if (isPro) {
      return `
        <div class="ap-gacc-notice ap-gacc-notice--danger" role="alert">
          <div class="ap-gacc-notice-title"><i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i> Không tải được danh sách tài khoản Google</div>
          <div>${escapeHtml(accountsState.error)}</div>
        </div>
        <div class="ap-gacc-actions">
          <button type="button" id="btn-google-accounts-retry" class="btn-secondary">
            <i class="fa-solid fa-rotate-right" aria-hidden="true"></i> Thử lại
          </button>
        </div>
      `
    }

    return `
      <div role="alert" style="background:#fef2f2; border:1px solid #fecaca; padding:12px 14px; border-radius:10px; color:#b91c1c; font-size:13px;">
        <strong>Không tải được danh sách tài khoản Google:</strong> ${escapeHtml(accountsState.error)}
      </div>
      <div>
        <button type="button" id="btn-google-accounts-retry" style="min-height:44px; padding:10px 16px; font-size:13px; border-radius:8px; cursor:pointer; background:#f1f5f9; border:1px solid #cbd5e1; color:#0f172a; font-weight:600; display:inline-flex; align-items:center; gap:6px;">
          <i class="fa-solid fa-rotate-right" aria-hidden="true"></i> Thử lại
        </button>
      </div>
    `
  }

  const accounts = Array.isArray(accountsState.accounts) ? accountsState.accounts : []
  if (!accounts.length) {
    return isPro
      ? `<div class="ap-gacc-empty">Chưa kết nối tài khoản Google nào.</div>`
      : `<div style="padding:14px; border:1px dashed #cbd5e1; border-radius:10px; background:#f8fafc; color:#64748b; font-size:13px;">Chưa kết nối tài khoản Google nào.</div>`
  }

  return accounts.map(acc => {
    const id = String(acc?.id ?? '')
    const safeId = escapeHtml(id)
    const email = String(acc?.email ?? '')
    const displayName = String(acc?.displayName ?? '').trim()
    const isDefault = Boolean(acc?.isDefault)
    const needsReconnect = acc?.status === 'NEEDS_RECONNECT'
    const statusText = needsReconnect ? 'Cần kết nối lại' : 'Hoạt động'
    const pendingSessions = Math.max(0, Number(acc?.pendingSessions) || 0)
    const totalSessions = Math.max(0, Number(acc?.totalSessions) || 0)
    const lastError = String(acc?.lastError ?? '').trim()
    const errAt = formatErrorTimestamp(acc?.lastErrorAt)
    const busy = isAccountBusy(accountsState.busyIds, id)
    const disabledAttr = busy ? 'disabled' : ''

    if (isPro) {
      const defaultBadge = isDefault ? `<span class="ap-gacc-badge">Mặc định</span>` : ''
      const errHtml = lastError ? `
        <div class="ap-gacc-notice ap-gacc-notice--warn" role="alert">
          <div class="ap-gacc-notice-title"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Lỗi gần nhất</div>
          <div>${escapeHtml(lastError)}${errAt ? ` <small>(${escapeHtml(errAt)})</small>` : ''}</div>
        </div>
      ` : ''

      return `
        <div class="ap-gacc-item" data-account-id="${safeId}">
          <div class="ap-gacc-head">
            <div class="ap-gacc-identity">
              <div class="ap-gacc-email-row">
                <span class="ap-gacc-email">${escapeHtml(email)}</span>
                ${defaultBadge}
              </div>
              <div class="ap-gacc-meta">
                ${displayName ? `<span>${escapeHtml(displayName)}</span><span aria-hidden="true">·</span>` : ''}
                <span>${pendingSessions} phòng chờ video</span>
                <span aria-hidden="true">·</span>
                <span>${totalSessions} tổng phòng</span>
              </div>
            </div>
            <span class="ap-gacc-status-pill ${needsReconnect ? 'is-reconnect' : 'is-active'}">${statusText}</span>
          </div>
          ${errHtml}
          <div class="ap-gacc-actions">
            ${!isDefault && !needsReconnect ? `
              <button type="button" class="btn-secondary btn-google-account-default" data-account-id="${safeId}" ${disabledAttr}>
                <i class="fa-solid fa-star" aria-hidden="true"></i> Đặt làm mặc định
              </button>
            ` : ''}
            ${needsReconnect ? `
              <button type="button" class="btn-primary btn-google-account-reconnect" data-account-id="${safeId}" ${disabledAttr}>
                <i class="fa-solid fa-rotate" aria-hidden="true"></i> Kết nối lại
              </button>
            ` : ''}
            <button type="button" class="ap-gacc-btn-danger btn-google-account-delete" data-account-id="${safeId}" ${disabledAttr}>
              <i class="fa-solid fa-trash-can" aria-hidden="true"></i> Xoá
            </button>
          </div>
        </div>
      `
    }

    const classicDefaultBadge = isDefault
      ? `<span style="font-size:11px; font-weight:700; padding:2px 8px; border-radius:999px; background:#ede9fe; color:#5b21b6; border:1px solid #ddd6fe;">Mặc định</span>`
      : ''
    const classicErrHtml = lastError ? `
      <div role="alert" style="background:#fffbeb; border:1px solid #fde68a; padding:10px 12px; border-radius:8px; color:#b45309; font-size:12px; line-height:1.45;">
        <strong><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Lỗi gần nhất:</strong>
        ${escapeHtml(lastError)}${errAt ? ` <span style="opacity:0.85;">(${escapeHtml(errAt)})</span>` : ''}
      </div>
    ` : ''

    return `
      <div data-account-id="${safeId}" style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:12px; padding:14px; display:flex; flex-direction:column; gap:10px;">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">
          <div style="min-width:0; display:flex; flex-direction:column; gap:4px;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span style="font-size:14px; font-weight:700; color:#0f172a; overflow-wrap:anywhere;">${escapeHtml(email)}</span>
              ${classicDefaultBadge}
            </div>
            <div style="font-size:12px; color:#475569; display:flex; align-items:center; flex-wrap:wrap; gap:6px;">
              ${displayName ? `<span>${escapeHtml(displayName)}</span><span aria-hidden="true">·</span>` : ''}
              <span>${pendingSessions} phòng chờ video</span>
              <span aria-hidden="true">·</span>
              <span>${totalSessions} tổng phòng</span>
            </div>
          </div>
          <span style="font-size:12px; font-weight:700; padding:4px 10px; border-radius:999px; background:${needsReconnect ? '#fef3c7' : '#dcfce7'}; color:${needsReconnect ? '#b45309' : '#15803d'};">${statusText}</span>
        </div>
        ${classicErrHtml}
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          ${!isDefault && !needsReconnect ? `
            <button type="button" class="btn-google-account-default" data-account-id="${safeId}" ${disabledAttr} style="min-height:44px; padding:8px 14px; font-size:13px; border-radius:8px; cursor:pointer; background:#ffffff; border:1px solid #cbd5e1; color:#0f172a; font-weight:600; display:inline-flex; align-items:center; gap:6px;">
              <i class="fa-solid fa-star" aria-hidden="true"></i> Đặt làm mặc định
            </button>
          ` : ''}
          ${needsReconnect ? `
            <button type="button" class="btn-primary btn-google-account-reconnect" data-account-id="${safeId}" ${disabledAttr} style="min-height:44px; padding:8px 14px; font-size:13px; width:auto; border-radius:8px; cursor:pointer; font-weight:600; display:inline-flex; align-items:center; gap:6px;">
              <i class="fa-solid fa-rotate" aria-hidden="true"></i> Kết nối lại
            </button>
          ` : ''}
          <button type="button" class="btn-google-account-delete" data-account-id="${safeId}" ${disabledAttr} style="min-height:44px; padding:8px 14px; font-size:13px; border-radius:8px; cursor:pointer; background:#fee2e2; border:1px solid #fecaca; color:#b91c1c; font-weight:600; display:inline-flex; align-items:center; gap:6px;">
            <i class="fa-solid fa-trash-can" aria-hidden="true"></i> Xoá
          </button>
        </div>
      </div>
    `
  }).join('')
}

function isContainerConnected(container) {
  if (!container) return false
  if (typeof container.isConnected === 'boolean') return container.isConnected
  if (typeof document !== 'undefined' && typeof document.contains === 'function') {
    return document.contains(container)
  }
  return true
}

export function mountGoogleAccountsPanel(
  container,
  { isPro = isAdminProUI(), oauthBanner = null, onChange, isActive = () => true } = {}
) {
  if (!container) {
    return {
      reload: () => Promise.resolve(),
      destroy: () => {},
      setBanner: () => {}
    }
  }

  let destroyed = false
  let requestId = 0
  let currentBanner = oauthBanner || null

  const panelState = {
    loading: true,
    error: '',
    accounts: [],
    redirectUri: '',
    connecting: false,
    busyIds: new Set()
  }

  container.innerHTML = renderGoogleAccountsModalShellHTML({ isPro, oauthBanner: currentBanner })

  const listContainer = container.querySelector('#google-accounts-list-container')
  const redirectGuideEl = container.querySelector('#google-redirect-uri-guide')
  const connectBtn = container.querySelector('#btn-google-account-connect')
  const bannerSlot = container.querySelector('#google-oauth-banner-slot')

  const isAlive = () => {
    if (destroyed) return false
    if (typeof isActive === 'function' && !isActive()) return false
    if (!isContainerConnected(container)) return false
    if (!listContainer) return false
    if (typeof container.querySelector === 'function') {
      if (container.querySelector('#google-accounts-list-container') !== listContainer) return false
    }
    return true
  }

  const renderRedirectGuide = () => {
    if (!redirectGuideEl || !isAlive()) return
    const highlight = currentBanner?.reason === 'redirect_uri_mismatch'
    redirectGuideEl.innerHTML = renderRedirectUriGuideHTML({
      redirectUri: panelState.redirectUri,
      highlight,
      isPro
    })
    const copyBtn = redirectGuideEl.querySelector?.('#btn-copy-google-redirect-uri')
    if (copyBtn) {
      copyBtn.onclick = async () => {
        if (!isAlive()) return
        const uri = copyBtn.getAttribute('data-uri') || panelState.redirectUri
        const ok = await copyToClipboard(uri)
        showToast(ok ? 'Đã sao chép Redirect URI' : 'Không thể sao chép tự động', ok ? 'success' : 'warning')
      }
    }
  }

  const startConnectFlow = async (triggerBtn = null) => {
    if (!isAlive() || panelState.connecting) return
    panelState.connecting = true
    const prevHtml = triggerBtn ? triggerBtn.innerHTML : ''
    if (triggerBtn) {
      triggerBtn.disabled = true
      triggerBtn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i> Đang chuyển hướng...'
    }
    if (connectBtn && connectBtn !== triggerBtn) connectBtn.disabled = true

    try {
      const returnHash = window.location.hash || '#integrations'
      const res = await api.startGoogleConnect(returnHash)
      if (!isAlive()) return
      if (res?.authUrl) {
        window.location.href = res.authUrl
        return
      }
      throw new Error('Không nhận được liên kết xác thực Google')
    } catch (err) {
      showToast(`Không thể mở đăng nhập Google: ${err?.message || 'Lỗi không xác định'}`, 'error')
      panelState.connecting = false
      if (isAlive()) {
        if (triggerBtn) {
          triggerBtn.disabled = false
          triggerBtn.innerHTML = prevHtml
        }
        if (connectBtn) connectBtn.disabled = false
      }
    }
  }

  if (connectBtn) {
    connectBtn.onclick = () => startConnectFlow(connectBtn)
  }

  const bindListEvents = () => {
    if (!isAlive()) return

    const retryBtn = listContainer.querySelector?.('#btn-google-accounts-retry')
    if (retryBtn) retryBtn.onclick = () => loadAccounts()

    listContainer.querySelectorAll?.('.btn-google-account-default')?.forEach(btn => {
      btn.onclick = async () => {
        if (!isAlive()) return
        const accountId = btn.dataset?.accountId || btn.getAttribute?.('data-account-id')
        if (!accountId || panelState.busyIds.has(accountId)) return
        panelState.busyIds.add(accountId)
        renderList()
        try {
          await api.setDefaultGoogleAccount(accountId)
          panelState.busyIds.delete(accountId)
          showToast('Đã đổi tài khoản Google mặc định', 'success')
          await loadAccounts()
          onChange?.()
        } catch (err) {
          showToast(`Đặt mặc định thất bại: ${err?.message || 'Lỗi không xác định'}`, 'error')
        } finally {
          if (panelState.busyIds.delete(accountId) && isAlive()) renderList()
        }
      }
    })

    listContainer.querySelectorAll?.('.btn-google-account-reconnect')?.forEach(btn => {
      btn.onclick = () => startConnectFlow(btn)
    })

    listContainer.querySelectorAll?.('.btn-google-account-delete')?.forEach(btn => {
      btn.onclick = async () => {
        if (!isAlive()) return
        const accountId = btn.dataset?.accountId || btn.getAttribute?.('data-account-id')
        if (!accountId || panelState.busyIds.has(accountId)) return
        const acc = panelState.accounts.find(a => String(a?.id) === accountId)
        const emailLabel = acc?.email || 'tài khoản này'

        panelState.busyIds.add(accountId)
        renderList()
        try {
          const confirmed = await mochiConfirm({
            title: 'Xoá tài khoản Google?',
            message: `Bạn có chắc muốn xoá "${emailLabel}" khỏi hệ thống?`,
            confirmLabel: 'Xoá tài khoản',
            tone: 'danger'
          })
          if (!confirmed || !isAlive()) return

          try {
            await api.deleteGoogleAccount(accountId, false)
          } catch (err) {
            if (err?.status === 409 && (err?.code === 'PENDING_SESSIONS_EXIST' || err?.details?.pendingSessions)) {
              if (!isAlive()) return
              const count = resolvePendingConflictCount(err, acc)
              const forceConfirmed = await mochiConfirm({
                title: 'Tài khoản còn phòng chờ đồng bộ',
                message: `Tài khoản đang có ${count} buổi học chờ lấy video — xoá sẽ làm các buổi đó không tự đồng bộ được nữa. Vẫn xoá?`,
                confirmLabel: 'Vẫn xoá',
                tone: 'danger'
              })
              if (!forceConfirmed || !isAlive()) return
              await api.deleteGoogleAccount(accountId, true)
            } else {
              throw err
            }
          }

          panelState.busyIds.delete(accountId)
          showToast(`Đã xoá ${emailLabel}`, 'success')
          await loadAccounts()
          onChange?.()
        } catch (err) {
          showToast(`Xoá tài khoản thất bại: ${err?.message || 'Lỗi không xác định'}`, 'error')
        } finally {
          if (panelState.busyIds.delete(accountId) && isAlive()) renderList()
        }
      }
    })
  }

  const renderList = () => {
    if (!isAlive()) return
    listContainer.innerHTML = renderGoogleAccountsListHTML(panelState, { isPro })
    bindListEvents()
  }

  const loadAccounts = async () => {
    if (!isAlive()) return
    const myReqId = ++requestId
    panelState.loading = true
    panelState.error = ''
    renderList()

    try {
      const res = await api.getGoogleAccounts()
      if (!isAlive() || myReqId !== requestId) return
      panelState.loading = false
      panelState.accounts = Array.isArray(res?.accounts) ? res.accounts : []
      panelState.redirectUri = String(res?.redirectUri || '')
      renderRedirectGuide()
      renderList()
    } catch (err) {
      if (!isAlive() || myReqId !== requestId) return
      panelState.loading = false
      panelState.error = err?.message || 'Không thể tải danh sách tài khoản Google.'
      renderList()
    }
  }

  const setBanner = (banner) => {
    currentBanner = banner || null
    if (!isAlive()) return
    if (bannerSlot) {
      bannerSlot.innerHTML = renderOAuthBannerHTML(currentBanner, { isPro })
    }
    renderRedirectGuide()
  }

  const destroy = () => {
    destroyed = true
    requestId++
    if (connectBtn) connectBtn.onclick = null
  }

  loadAccounts()

  return { reload: loadAccounts, destroy, setBanner }
}

export function openGoogleAccountsModal({ onChange, oauthBanner = null } = {}) {
  const isPro = isAdminProUI()
  let isOpen = true
  let panel = null

  openModal(
    'Tài khoản Google',
    '',
    null,
    {
      cancelLabel: 'Đóng',
      contentClass: isPro ? 'ap-gacc-modal' : 'google-accounts-modal',
      contentStyle: 'max-width:680px;',
      bodyStyle: 'max-height:72vh; overflow-y:auto;',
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

  panel = mountGoogleAccountsPanel(panelContainer, {
    isPro,
    oauthBanner,
    onChange,
    isActive: () => isOpen
  })
}
