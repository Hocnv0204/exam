import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const storage = new Map()
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key)
}
globalThis.sessionStorage = globalThis.localStorage
globalThis.window = {
  location: { hash: '#class-details?classId=c1&tab=settings', search: '', origin: 'http://localhost', pathname: '/' },
  addEventListener: () => {},
  removeEventListener: () => {}
}
globalThis.CustomEvent = class {
  constructor(type, options = {}) {
    this.type = type
    this.detail = options.detail
  }
}
globalThis.document = {
  head: null,
  documentElement: { dataset: {}, style: {} },
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => {},
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null
}

const {
  buildLinkCommand,
  formatCountdown,
  normalizeScheduleSlots,
  validateSlotsForm,
  readSlotsFromRows,
  SCHEDULE_ROW_SELECTOR,
  renderZaloCard,
  renderScheduleCard,
  renderZaloCards,
  renderZaloCardBodyHTML,
  renderScheduleCardBodyHTML,
  bindZaloSettings,
  MAX_SCHEDULE_SLOTS
} = await import('../src/js/views/class-zalo-settings.js')
const {
  DEFAULT_ZALO_BOT_MAX_GROUPS,
  getZaloBotDisplayName,
  isZaloBotFull,
  renderZaloBotsModalShellHTML,
  renderBotsListHTML,
  openZaloBotsModal
} = await import('../src/js/views/zalo-bots-modal.js')
const { api } = await import('../src/js/api.js')

const scriptDir = dirname(fileURLToPath(import.meta.url))
const zaloCss = readFileSync(resolve(scriptDir, '../src/css/admin-pro/pages/class-zalo.css'), 'utf8')

test('buildLinkCommand chuẩn hóa mã và ghép lệnh /link', () => {
  assert.equal(buildLinkCommand(' ab23cd '), '/link AB23CD')
  assert.equal(buildLinkCommand('XYZ789'), '/link XYZ789')
  assert.equal(buildLinkCommand(''), '')
  assert.equal(buildLinkCommand(null), '')
})

test('formatCountdown tính đúng phút:giây và hết hạn', () => {
  const now = Date.UTC(2026, 11, 7, 10, 0, 0)
  const future = new Date(now + 95_000).toISOString()
  assert.deepEqual(formatCountdown(future, now), {
    expired: false,
    remainingMs: 95_000,
    text: '01:35'
  })

  assert.deepEqual(formatCountdown(new Date(now - 1000).toISOString(), now), {
    expired: true,
    remainingMs: 0,
    text: 'Đã hết hạn'
  })
  assert.deepEqual(formatCountdown('invalid-date', now), {
    expired: true,
    remainingMs: 0,
    text: 'Đã hết hạn'
  })
  assert.deepEqual(formatCountdown(null, now), {
    expired: true,
    remainingMs: 0,
    text: 'Đã hết hạn'
  })
})

test('validateSlotsForm chấp nhận mảng rỗng, endTime tuỳ chọn và chuẩn hóa HH:MM:SS', () => {
  assert.deepEqual(validateSlotsForm([]), { ok: true, value: [] })

  const normalized = normalizeScheduleSlots([
    { id: 's1', weekday: 2, startTime: '19:00:00', endTime: null, note: '  Phòng A1  ' }
  ])
  assert.deepEqual(validateSlotsForm(normalized), {
    ok: true,
    value: [{ weekday: 2, startTime: '19:00', endTime: null, note: 'Phòng A1' }]
  })

  assert.deepEqual(
    validateSlotsForm([{ weekday: 7, startTime: '08:30', endTime: '10:00', note: '   ' }]),
    {
      ok: true,
      value: [{ weekday: 7, startTime: '08:30', endTime: '10:00', note: null }]
    }
  )
})

test('validateSlotsForm từ chối dữ liệu sai: thứ, giờ, end<=start, ghi chú >200, trùng và >14 buổi', () => {
  assert.equal(validateSlotsForm([{ weekday: 0, startTime: '18:00' }]).ok, false)
  assert.equal(validateSlotsForm([{ weekday: 8, startTime: '18:00' }]).ok, false)
  assert.equal(validateSlotsForm([{ weekday: 1, startTime: '25:00' }]).ok, false)
  assert.equal(validateSlotsForm([{ weekday: 1, startTime: '19:00', endTime: '19:00' }]).ok, false)
  assert.equal(validateSlotsForm([{ weekday: 1, startTime: '19:00', endTime: '18:30' }]).ok, false)
  assert.equal(validateSlotsForm([{ weekday: 1, startTime: '19:00', note: 'a'.repeat(201) }]).ok, false)

  assert.equal(
    validateSlotsForm([
      { weekday: 3, startTime: '18:00', endTime: '19:30' },
      { weekday: 3, startTime: '18:00', endTime: '20:00' }
    ]).ok,
    false
  )

  const tooMany = Array.from({ length: MAX_SCHEDULE_SLOTS + 1 }, (_, i) => ({
    weekday: (i % 7) + 1,
    startTime: `${String(8 + Math.floor(i / 7)).padStart(2, '0')}:00`
  }))
  assert.equal(validateSlotsForm(tooMany).ok, false)
})

test('renderZaloCard, renderScheduleCard và renderZaloCards tạo đúng khung cho cả Pro và Classic', () => {
  for (const isPro of [true, false]) {
    const zaloDefault = renderZaloCard(isPro)
    assert.match(zaloDefault, /id="zalo-config-card"/)
    assert.match(zaloDefault, /id="zalo-config-body"/)
    assert.match(zaloDefault, /Bot Zalo của lớp/)
    assert.doesNotMatch(zaloDefault, /id="btn-zalo-manage-bots"/, 'Mặc định không render nút Quản lý bot Zalo')

    const zaloWithBtn = renderZaloCard(isPro, { showManageBots: true })
    assert.match(zaloWithBtn, /id="btn-zalo-manage-bots"/)
    assert.match(zaloWithBtn, /href="#integrations"/)
    assert.match(zaloWithBtn, /Quản lý bot Zalo/)

    const scheduleHtml = renderScheduleCard(isPro)
    assert.match(scheduleHtml, /id="class-schedule-card"/)
    assert.match(scheduleHtml, /id="class-schedule-body"/)
    assert.match(scheduleHtml, /Lịch học hằng tuần/)
    assert.doesNotMatch(scheduleHtml, /id="zalo-config-card"/)

    const bothDefault = renderZaloCards(isPro)
    assert.match(bothDefault, /id="zalo-config-card"/)
    assert.match(bothDefault, /id="class-schedule-card"/)
    assert.doesNotMatch(bothDefault, /id="btn-zalo-manage-bots"/)

    const bothWithBtn = renderZaloCards(isPro, { showManageBots: true })
    assert.match(bothWithBtn, /id="btn-zalo-manage-bots"/)
  }

  assert.match(renderZaloCards(true), /ap-tab-card/)
  assert.doesNotMatch(renderZaloCards(false), /ap-tab-card/)
})

test('renderZaloCardBodyHTML hiển thị đúng các trạng thái và escape XSS', () => {
  const errHtml = renderZaloCardBodyHTML({ loading: false, error: '<img src=x onerror=alert(1)>' }, { isPro: true })
  assert.match(errHtml, /id="btn-zalo-retry"/)
  assert.doesNotMatch(errHtml, /<img src=/)
  assert.match(errHtml, /&lt;img src=x onerror=alert\(1\)&gt;/)

  const notConfigured = renderZaloCardBodyHTML({ loading: false, botConfigured: false }, { isPro: false })
  assert.match(notConfigured, /Máy chủ chưa cấu hình bot Zalo/)

  const now = Date.UTC(2026, 11, 7, 10, 0, 0)
  const unlinked = renderZaloCardBodyHTML(
    {
      loading: false,
      botConfigured: true,
      config: null,
      botsMaxGroups: 3,
      bots: [
        { id: 'b1', displayName: 'Bot Exam Edu', accountName: 'bot1', groupCount: 3, isActive: true },
        { id: 'b2', displayName: 'Bot Exam Edu 2 <script>', accountName: 'bot2', groupCount: 0, isActive: true }
      ],
      pendingCode: { code: 'AB23CD', expiresAt: new Date(now + 120_000).toISOString() }
    },
    { isPro: true, nowMs: now }
  )
  assert.match(unlinked, /Bot Exam Edu<\/strong> — 3\/3 nhóm \(đã đầy\)/)
  assert.match(unlinked, /Bot Exam Edu 2 &lt;script&gt;<\/strong> — 0\/3 nhóm/)
  assert.doesNotMatch(unlinked, /<script>/)
  assert.match(unlinked, /id="btn-zalo-create-code"/)
  assert.match(unlinked, /\/link AB23CD/)
  assert.match(unlinked, /02:00/)
  assert.match(unlinked, /id="btn-zalo-copy-cmd"/)
  assert.match(unlinked, /id="btn-zalo-check-linked"/)

  const unlinkedFallback = renderZaloCardBodyHTML(
    { loading: false, botConfigured: true, config: null, bots: null, botsError: true },
    { isPro: false, nowMs: now }
  )
  assert.match(unlinkedFallback, /Quản lý bot Zalo/)
  assert.match(unlinkedFallback, /id="btn-zalo-create-code"/)

  const linkedConfig = {
    chatTitle: 'Lớp 12A <script>alert(1)</script>',
    isEnabled: true,
    remindHomework: true,
    remindSchedule: true,
    lastError: '403 <svg onload=alert(1)>',
    bot: { id: 'b1', displayName: 'Bot <img src=x>', accountName: 'acc1', isActive: true }
  }
  for (const isPro of [true, false]) {
    const linked = renderZaloCardBodyHTML(
      {
        loading: false,
        botConfigured: true,
        config: linkedConfig
      },
      { isPro }
    )
    assert.doesNotMatch(linked, /<script>/)
    assert.doesNotMatch(linked, /<svg onload=/)
    assert.doesNotMatch(linked, /<img src=/)
    assert.match(linked, /Lớp 12A &lt;script&gt;alert\(1\)&lt;\/script&gt;/)
    assert.match(linked, /Bot:.*?Bot &lt;img src=x&gt;/)
    assert.doesNotMatch(linked, /Bot của nhóm đã bị xoá/)
    assert.match(linked, /403 &lt;svg onload=alert\(1\)&gt;/)
    assert.match(linked, /data-zalo-setting="isEnabled"/)
    assert.match(linked, /data-zalo-setting="remindHomework"/)
    assert.match(linked, /data-zalo-setting="remindSchedule"/)
    assert.match(linked, /data-zalo-setting="notifyNewHomework"/)
    assert.match(linked, /data-zalo-setting="notifyMeetCreated"/)
    assert.match(linked, /Thông báo khi có bài mới/)
    assert.match(linked, /Nhắc bài tập đến hạn \(07:00, 12:00, 20:00 — bài hạn trong 3 ngày\)/)
    assert.match(linked, /Nhắc lịch học \(trước 1 tiếng và 30 phút\)/)
    assert.doesNotMatch(linked, /remindEve|remindDay|remind2h/)
    assert.match(linked, /id="btn-zalo-send-test"/)
    assert.match(linked, /id="btn-zalo-relink"/)
    assert.match(linked, /id="btn-zalo-unlink"/)

    const deletedBotHtml = renderZaloCardBodyHTML(
      {
        loading: false,
        botConfigured: true,
        config: { ...linkedConfig, bot: null }
      },
      { isPro }
    )
    assert.match(deletedBotHtml, /Bot của nhóm đã bị xoá — tạo mã và \/link lại bằng bot khác/)
  }
})

test('renderScheduleCardBodyHTML escape dữ liệu động và khóa nút Thêm buổi khi đạt 14', () => {
  const slots14 = Array.from({ length: 14 }, (_, i) => ({
    weekday: (i % 7) + 1,
    startTime: '18:00',
    endTime: '19:30',
    note: i === 0 ? '"><script>xss()</script>' : ''
  }))
  const html = renderScheduleCardBodyHTML(
    {
      loading: false,
      slots: slots14,
      formError: '"><img src=x onerror=alert(2)>'
    },
    { isPro: true }
  )

  assert.match(html, /Bot nhắc nhóm Zalo trước giờ học 1 tiếng và 30 phút \(giờ Việt Nam\)\./)
  assert.match(html, /id="btn-schedule-add-slot"[^>]*disabled/)
  assert.doesNotMatch(html, /<script>/)
  assert.doesNotMatch(html, /<img src=/)
  assert.match(html, /&quot;&gt;&lt;script&gt;xss\(\)&lt;\/script&gt;/)
  assert.match(html, /&quot;&gt;&lt;img src=x onerror=alert\(2\)&gt;/)
})

test('class-zalo.css scope mọi rule dưới html[data-admin-ui="pro"] và không cứng hex', () => {
  const stripped = zaloCss.replace(/\/\*[\s\S]*?\*\//g, '')
  const hexMatches = stripped.match(/:\s*#[0-9a-fA-F]{3,8}/g) || []
  assert.equal(hexMatches.length, 0, `Không được dùng màu hex cứng: ${hexMatches.join(', ')}`)

  const topBlocks = stripped.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '')
  for (const m of topBlocks.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
    const selectors = m[1].split(',').map(s => s.trim()).filter(Boolean)
    for (const sel of selectors) {
      assert.match(sel, /^html\[data-admin-ui="pro"\]/, `Selector thiếu scope Pro: ${sel}`)
    }
  }

  assert.match(
    zaloCss,
    /html\[data-admin-ui="pro"\]\s+#zalo-config-card\s+button[\s\S]*?html\[data-admin-ui="pro"\]\s+#class-schedule-card\s+button[\s\S]*?min-height:\s*44px/
  )
  assert.match(
    zaloCss,
    /html\[data-admin-ui="pro"\]\s+\.ap-zalo-bots-modal\s+button\s*\{[\s\S]*?min-height:\s*44px/
  )
})

test('Hồi quy LỖI 1: HTML 2 buổi chỉ có đúng 2 .zalo-schedule-row và nút xoá dùng data-remove-index', () => {
  const twoSlots = [
    { weekday: 2, startTime: '18:00', endTime: '19:30', note: 'Ca 1' },
    { weekday: 5, startTime: '19:00', endTime: '20:30', note: 'Ca 2' }
  ]

  for (const isPro of [true, false]) {
    const html = renderScheduleCardBodyHTML({ loading: false, slots: twoSlots }, { isPro })
    const rowMatches = html.match(/class="[^"]*\bzalo-schedule-row\b/g) || []
    assert.equal(rowMatches.length, 2, `isPro=${isPro}: phải có đúng 2 dòng .zalo-schedule-row`)

    const slotIndexAttrMatches = html.match(/\bdata-slot-index="/g) || []
    assert.equal(slotIndexAttrMatches.length, 2, `isPro=${isPro}: data-slot-index chỉ được nằm trên 2 dòng, không nằm trên nút xoá`)

    const removeIndexMatches = html.match(/class="[^"]*\bzalo-slot-remove\b[^"]*"[^>]*\bdata-remove-index="/g) || []
    assert.equal(removeIndexMatches.length, 2, `isPro=${isPro}: 2 nút xoá phải dùng data-remove-index`)
  }
})

test('Hồi quy LỖI 1: readSlotsFromRows chỉ đọc theo SCHEDULE_ROW_SELECTOR và giữ nguyên giá trị 2 buổi', () => {
  assert.equal(SCHEDULE_ROW_SELECTOR, '.zalo-schedule-row')

  const rowA = {
    querySelector: sel => ({
      '.zalo-slot-weekday': { value: '2' },
      '.zalo-slot-start': { value: '18:00' },
      '.zalo-slot-end': { value: '19:30' },
      '.zalo-slot-note': { value: 'Phòng A' }
    }[sel] || null)
  }
  const rowB = {
    querySelector: sel => ({
      '.zalo-slot-weekday': { value: '6' },
      '.zalo-slot-start': { value: '09:00' },
      '.zalo-slot-end': { value: '' },
      '.zalo-slot-note': { value: '' }
    }[sel] || null)
  }
  const fakeButtonWithSlotIndex = { querySelector: () => null }

  const rowsEl = {
    querySelectorAll(selector) {
      if (selector === '.zalo-schedule-row') return [rowA, rowB]
      if (selector === '[data-slot-index]') return [rowA, fakeButtonWithSlotIndex, rowB, fakeButtonWithSlotIndex]
      return []
    }
  }

  const parsed = readSlotsFromRows(rowsEl)
  assert.deepEqual(parsed, [
    { weekday: '2', startTime: '18:00', endTime: '19:30', note: 'Phòng A' },
    { weekday: '6', startTime: '09:00', endTime: '', note: '' }
  ])
})

function buildScheduleDomHarness() {
  const decodeAttr = s => String(s)
    .replaceAll('&quot;', '"')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')

  function parseRowsFromHtml(html) {
    const rowBlocks = [...html.matchAll(/<div class="[^"]*\bzalo-schedule-row\b[^"]*"[^>]*>([\s\S]*?)<\/div>/g)]
    return rowBlocks.map(match => {
      const block = match[1]
      const selectedDay = block.match(/<option value="(\d+)" selected>/)?.[1] ?? '1'
      const startTime = decodeAttr(block.match(/class="form-input zalo-slot-start" value="([^"]*)"/)?.[1] ?? '')
      const endTime = decodeAttr(block.match(/class="form-input zalo-slot-end" value="([^"]*)"/)?.[1] ?? '')
      const note = decodeAttr(block.match(/class="form-input zalo-slot-note"[^>]*value="([^"]*)"/)?.[1] ?? '')
      const removeIdx = block.match(/zalo-slot-remove[^>]*data-remove-index="(\d+)"/)?.[1] ?? ''

      const weekdayEl = { value: selectedDay }
      const startEl = { value: startTime }
      const endEl = { value: endTime }
      const noteEl = { value: note }
      const removeBtn = { dataset: { removeIndex: removeIdx }, onclick: null }

      return {
        rowEl: {
          querySelector(sel) {
            if (sel === '.zalo-slot-weekday') return weekdayEl
            if (sel === '.zalo-slot-start') return startEl
            if (sel === '.zalo-slot-end') return endEl
            if (sel === '.zalo-slot-note') return noteEl
            return null
          }
        },
        weekdayEl,
        startEl,
        endEl,
        noteEl,
        removeBtn
      }
    })
  }

  const zaloCard = { classList: { contains: cls => cls === 'ap-tab-card' } }
  const zaloBody = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] }
  const scheduleCard = { classList: { contains: cls => cls === 'ap-tab-card' } }

  let parsedRows = []
  let addBtn = null
  let saveBtn = null
  let errEl = null
  let rowsEl = null

  const scheduleBody = {
    _html: '',
    set innerHTML(html) {
      this._html = html
      parsedRows = parseRowsFromHtml(html)
      addBtn = html.includes('id="btn-schedule-add-slot"') ? { onclick: null } : null
      saveBtn = html.includes('id="btn-schedule-save"') ? { onclick: null, disabled: /id="btn-schedule-save"[^>]*disabled/.test(html) } : null
      const errMatch = html.match(/<div id="class-schedule-error"[^>]*>([\s\S]*?)<\/div>/)
      errEl = errMatch
        ? { textContent: decodeAttr(errMatch[1]), hidden: /\bhidden\b/.test(errMatch[0]) }
        : null
      rowsEl = html.includes('id="class-schedule-rows"')
        ? { querySelectorAll: sel => (sel === '.zalo-schedule-row' ? parsedRows.map(r => r.rowEl) : []) }
        : null
    },
    get innerHTML() {
      return this._html
    },
    querySelector(sel) {
      if (sel === '#class-schedule-rows') return rowsEl
      if (sel === '#class-schedule-error') return errEl
      if (sel === '#btn-schedule-add-slot') return addBtn
      if (sel === '#btn-schedule-save') return saveBtn
      return null
    },
    querySelectorAll(sel) {
      if (sel === '.zalo-slot-remove') return parsedRows.map(r => r.removeBtn)
      return []
    }
  }

  return {
    zaloCard,
    zaloBody,
    scheduleCard,
    scheduleBody,
    getRows: () => parsedRows,
    getAddBtn: () => addBtn,
    getSaveBtn: () => saveBtn,
    getErrorEl: () => errEl
  }
}

test('Hồi quy LỖI 1: thêm/xoá buổi giữ giá trị, lỗi dữ liệu không gọi API, lưu hợp lệ gọi 1 lần chống double-click', async () => {
  const prevDoc = globalThis.document
  const prevGetClassZalo = api.getClassZalo
  const prevGetZaloBots = api.getZaloBots
  const prevSetClassSchedule = api.setClassSchedule

  const harness = buildScheduleDomHarness()
  const savedPayloads = []
  let resolveSave

  api.getClassZalo = async () => ({ botConfigured: true, config: null, pendingCode: null, schedule: [] })
  api.getZaloBots = async () => { throw new Error('Lỗi tải bots tạm thời') }
  api.setClassSchedule = (classId, slots) => {
    savedPayloads.push({ classId, slots })
    return new Promise(resolve => { resolveSave = resolve })
  }

  globalThis.document = {
    ...prevDoc,
    getElementById(id) {
      if (id === 'zalo-config-card') return harness.zaloCard
      if (id === 'zalo-config-body') return harness.zaloBody
      if (id === 'class-schedule-card') return harness.scheduleCard
      if (id === 'class-schedule-body') return harness.scheduleBody
      return null
    }
  }

  try {
    bindZaloSettings('cls-1')
    await new Promise(r => setImmediate(r))

    // Thêm buổi 1 và nhập dữ liệu
    harness.getAddBtn().onclick()
    assert.equal(harness.getRows().length, 1)
    harness.getRows()[0].weekdayEl.value = '2'
    harness.getRows()[0].startEl.value = '18:00'
    harness.getRows()[0].endEl.value = '19:30'
    harness.getRows()[0].noteEl.value = 'Phòng A'

    // Thêm buổi 2: buổi 1 vẫn giữ nguyên giá trị đang nhập
    harness.getAddBtn().onclick()
    assert.equal(harness.getRows().length, 2)
    assert.equal(harness.getRows()[0].startEl.value, '18:00')
    assert.equal(harness.getRows()[0].noteEl.value, 'Phòng A')

    // Thiếu giờ bắt đầu ở buổi 2 -> báo lỗi tại chỗ, không gọi API
    await harness.getSaveBtn().onclick()
    assert.equal(savedPayloads.length, 0)
    assert.equal(harness.getErrorEl().hidden, false)
    assert.match(harness.getErrorEl().textContent, /giờ bắt đầu/)

    // Giờ kết thúc <= bắt đầu -> báo lỗi tại chỗ, không gọi API
    harness.getRows()[1].weekdayEl.value = '4'
    harness.getRows()[1].startEl.value = '19:00'
    harness.getRows()[1].endEl.value = '19:00'
    await harness.getSaveBtn().onclick()
    assert.equal(savedPayloads.length, 0)
    assert.equal(harness.getErrorEl().hidden, false)
    assert.match(harness.getErrorEl().textContent, /sau giờ bắt đầu/)

    // Trùng thứ + giờ -> báo lỗi tại chỗ, không gọi API
    harness.getRows()[1].weekdayEl.value = '2'
    harness.getRows()[1].startEl.value = '18:00'
    harness.getRows()[1].endEl.value = '20:00'
    await harness.getSaveBtn().onclick()
    assert.equal(savedPayloads.length, 0)
    assert.equal(harness.getErrorEl().hidden, false)
    assert.match(harness.getErrorEl().textContent, /trùng/)

    // Thêm buổi 3, sửa buổi 2 hợp lệ rồi xoá buổi 1 -> giữ nguyên giá trị buổi 2
    harness.getAddBtn().onclick()
    assert.equal(harness.getRows().length, 3)
    harness.getRows()[1].weekdayEl.value = '5'
    harness.getRows()[1].startEl.value = '19:30'
    harness.getRows()[1].endEl.value = '21:00'
    harness.getRows()[1].noteEl.value = 'Ca tối'
    harness.getRows()[2].weekdayEl.value = '7'
    harness.getRows()[2].startEl.value = '08:30'
    harness.getRows()[2].endEl.value = '10:00'
    harness.getRows()[0].removeBtn.onclick()

    assert.equal(harness.getRows().length, 2)
    assert.equal(harness.getRows()[0].weekdayEl.value, '5')
    assert.equal(harness.getRows()[0].startEl.value, '19:30')
    assert.equal(harness.getRows()[0].noteEl.value, 'Ca tối')
    assert.equal(harness.getRows()[1].startEl.value, '08:30')

    // Lưu lịch + bấm 2 lần liên tiếp -> chỉ gọi api.setClassSchedule đúng 1 lần
    const p1 = harness.getSaveBtn().onclick()
    const p2 = harness.getSaveBtn().onclick()
    assert.equal(savedPayloads.length, 1)
    assert.equal(harness.getSaveBtn().disabled, true)
    resolveSave({ schedule: savedPayloads[0].slots })
    await Promise.all([p1, p2])

    assert.equal(savedPayloads.length, 1)
    assert.deepEqual(savedPayloads[0], {
      classId: 'cls-1',
      slots: [
        { weekday: 5, startTime: '19:30', endTime: '21:00', note: 'Ca tối' },
        { weekday: 7, startTime: '08:30', endTime: '10:00', note: null }
      ]
    })
  } finally {
    globalThis.document = prevDoc
    api.getClassZalo = prevGetClassZalo
    api.getZaloBots = prevGetZaloBots
    api.setClassSchedule = prevSetClassSchedule
  }
})

test('zalo-bots-modal: hàm thuần renderZaloBotsModalShellHTML & renderBotsListHTML escape XSS, nhãn Đã đầy và trạng thái', () => {
  assert.equal(getZaloBotDisplayName({ displayName: '  Bot 1  ', accountName: 'acc1' }), 'Bot 1')
  assert.equal(getZaloBotDisplayName({ displayName: '', accountName: 'acc_only' }), 'acc_only')
  assert.equal(getZaloBotDisplayName({}), 'Bot')

  assert.equal(isZaloBotFull({ groupCount: 3 }, 3), true)
  assert.equal(isZaloBotFull({ groupCount: 4 }, 3), true)
  assert.equal(isZaloBotFull({ groupCount: 2 }, 3), false)
  assert.equal(DEFAULT_ZALO_BOT_MAX_GROUPS, 3)

  for (const isPro of [true, false]) {
    const shell = renderZaloBotsModalShellHTML({ isPro })
    assert.match(shell, /Tạo bot ở Zalo Bot Platform, dán token vào đây\. Mỗi bot vào tối đa 3 nhóm\./)
    assert.match(shell, /id="zalo-bot-token-input"/)
    assert.match(shell, /type="password"/)
    assert.match(shell, /autocomplete="off"/)
    assert.match(shell, /id="btn-zalo-bot-add"/)

    const loadingHtml = renderBotsListHTML({ loading: true }, { isPro })
    assert.match(loadingHtml, /Đang tải danh sách bot Zalo/)

    const errorHtml = renderBotsListHTML({ loading: false, error: '<img src=x onerror=alert(1)>' }, { isPro })
    assert.match(errorHtml, /id="btn-zalo-bots-retry"/)
    assert.doesNotMatch(errorHtml, /<img src=/)
    assert.match(errorHtml, /&lt;img src=x onerror=alert\(1\)&gt;/)

    const emptyHtml = renderBotsListHTML({ loading: false, bots: [] }, { isPro })
    assert.match(emptyHtml, /Chưa có bot Zalo nào/)

    const listHtml = renderBotsListHTML(
      {
        loading: false,
        maxGroups: 3,
        busyBotIds: new Set(['b2']),
        bots: [
          {
            id: 'b1',
            displayName: 'Bot <script>xss</script>',
            accountName: 'acc_<svg>',
            groupCount: 3,
            isActive: true,
            lastError: 'Webhook lỗi "401"',
            token: 'SECRET_SHOULD_NEVER_RENDER'
          },
          {
            id: 'b2',
            displayName: '',
            accountName: 'bot_du_phong',
            groupCount: 1,
            isActive: false,
            lastError: null
          }
        ]
      },
      { isPro }
    )
    assert.doesNotMatch(listHtml, /<script>/)
    assert.doesNotMatch(listHtml, /<svg>/)
    assert.doesNotMatch(listHtml, /SECRET_SHOULD_NEVER_RENDER/)
    assert.match(listHtml, /Bot &lt;script&gt;xss&lt;\/script&gt;/)
    assert.match(listHtml, /acc_&lt;svg&gt;/)
    assert.match(listHtml, /3\/3 nhóm/)
    assert.match(listHtml, /Đã đầy/)
    assert.match(listHtml, /Webhook lỗi &quot;401&quot;/)
    assert.match(listHtml, /1\/3 nhóm/)
    assert.match(listHtml, /bot_du_phong/)
    assert.match(listHtml, /Đang bật/)
    assert.match(listHtml, /Đã tắt/)
    assert.match(listHtml, /Đăng ký lại webhook/)
    assert.match(listHtml, /btn-zalo-bot-toggle[^>]*data-bot-id="b2"[^>]*disabled/)
  }
})

test('bindZaloSettings: chạy được khi chỉ có thẻ Zalo hoặc chỉ có thẻ lịch, lỗi getZaloBots không làm hỏng thẻ, destroy chặn async cũ', async () => {
  const prevDoc = globalThis.document
  const prevGetClassZalo = api.getClassZalo
  const prevGetZaloBots = api.getZaloBots

  const zaloCard = { classList: { contains: cls => cls === 'ap-tab-card' } }
  const zaloBody = {
    innerHTML: '',
    querySelector: () => null,
    querySelectorAll: () => []
  }
  const scheduleCard = { classList: { contains: cls => cls === 'ap-tab-card' } }
  const scheduleBody = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] }

  // 1. Chỉ có thẻ Zalo (như trang #integrations)
  globalThis.document = {
    ...prevDoc,
    getElementById(id) {
      if (id === 'zalo-config-card') return zaloCard
      if (id === 'zalo-config-body') return zaloBody
      return null
    }
  }

  api.getClassZalo = async () => ({
    botConfigured: true,
    config: null,
    pendingCode: null,
    schedule: []
  })
  api.getZaloBots = async () => {
    throw new Error('500 Zalo bots unavailable')
  }

  try {
    const handle = bindZaloSettings('cls-bots-err')
    assert.equal(typeof handle.reload, 'function')
    assert.equal(typeof handle.destroy, 'function')
    await new Promise(r => setImmediate(r))
    await new Promise(r => setImmediate(r))

    assert.match(zaloBody.innerHTML, /Chưa liên kết nhóm Zalo/)
    assert.match(zaloBody.innerHTML, /id="btn-zalo-create-code"/)
    assert.doesNotMatch(zaloBody.innerHTML, /Không tải được cấu hình Bot Zalo/)

    // 2. Chỉ có thẻ lịch (như trang #class-details), getZaloBots không được gọi
    let botsCalledForScheduleOnly = false
    api.getZaloBots = async () => {
      botsCalledForScheduleOnly = true
      return { bots: [] }
    }
    api.getClassZalo = async () => ({
      botConfigured: true,
      config: null,
      pendingCode: null,
      schedule: [{ weekday: 2, startTime: '18:00', endTime: '19:30', note: 'Phòng B' }]
    })
    globalThis.document = {
      ...prevDoc,
      getElementById(id) {
        if (id === 'class-schedule-card') return scheduleCard
        if (id === 'class-schedule-body') return scheduleBody
        return null
      }
    }
    const schedHandle = bindZaloSettings('cls-sched-only')
    await new Promise(r => setImmediate(r))
    await new Promise(r => setImmediate(r))

    assert.equal(botsCalledForScheduleOnly, false)
    assert.match(scheduleBody.innerHTML, /Phòng B/)
    assert.match(scheduleBody.innerHTML, /id="btn-schedule-save"/)

    // 3. destroy() chặn async đang bay
    let resolveSlow
    api.getClassZalo = () => new Promise(r => { resolveSlow = r })
    const slowHandle = bindZaloSettings('cls-slow')
    const snapshotBeforeResolve = scheduleBody.innerHTML
    slowHandle.destroy()
    resolveSlow({
      botConfigured: true,
      config: null,
      pendingCode: null,
      schedule: [{ weekday: 7, startTime: '09:00', note: 'STALE_SHOULD_NOT_RENDER' }]
    })
    await new Promise(r => setImmediate(r))
    assert.equal(scheduleBody.innerHTML, snapshotBeforeResolve)
    assert.doesNotMatch(scheduleBody.innerHTML, /STALE_SHOULD_NOT_RENDER/)
    schedHandle.destroy()
    handle.destroy()
  } finally {
    globalThis.document = prevDoc
    api.getClassZalo = prevGetClassZalo
    api.getZaloBots = prevGetZaloBots
  }
})

test('openZaloBotsModal: thêm bot xoá input & không lưu token, xoá bot 409 hỏi force=true', async () => {
  const prevDoc = globalThis.document
  const prevGetZaloBots = api.getZaloBots
  const prevAddZaloBot = api.addZaloBot
  const prevDeleteZaloBot = api.deleteZaloBot

  const toasts = []
  const deleteCalls = []
  let changeCount = 0

  const makeEl = (id = '') => ({
    id,
    dataset: {},
    style: {},
    value: '',
    disabled: false,
    _html: '',
    children: [],
    classList: { add: () => {}, remove: () => {}, contains: () => false },
    addEventListener: () => {},
    removeEventListener: () => {},
    append: (...nodes) => nodes.forEach(n => makeContainerEl._children?.push(n)),
    appendChild: () => {},
    focus: () => {},
    select: () => {},
    querySelector: () => null,
    querySelectorAll: () => [],
    set innerHTML(v) { this._html = v },
    get innerHTML() { return this._html }
  })

  const modalContainer = makeEl('modal-container')
  const dialogRoot = makeEl('m-dialog-root')
  const toastContainer = {
    children: [],
    appendChild(el) {
      el.isConnected = true
      this.children.push(el)
      toasts.push(el._toastText || el.textContent || '')
      return el
    }
  }
  const tokenInput = makeEl('zalo-bot-token-input')
  const addBtn = makeEl('btn-zalo-bot-add')
  const addForm = { onsubmit: null }
  let deleteButtons = []
  const listContainer = {
    _html: '',
    set innerHTML(html) {
      this._html = html
      const ids = [...html.matchAll(/class="[^"]*\bbtn-zalo-bot-delete\b[^"]*"[^>]*data-bot-id="([^"]+)"/g)].map(m => m[1])
      deleteButtons = ids.map(botId => ({
        dataset: { botId },
        getAttribute: attr => (attr === 'data-bot-id' ? botId : null),
        onclick: null
      }))
    },
    get innerHTML() { return this._html },
    querySelector: () => null,
    querySelectorAll: sel => (sel === '.btn-zalo-bot-delete' ? deleteButtons : [])
  }
  const makeContainerEl = modalContainer

  // Hook dialogRoot so mochiConfirm tự động bấm Đồng ý
  let dialogResolveQueue = []
  Object.defineProperty(dialogRoot, 'innerHTML', {
    get() { return this._html || '' },
    set(v) {
      this._html = v
      if (v) {
        const msgMatch = v.match(/class="m-dialog-message"[^>]*>([\s\S]*?)<\/p>/)
        if (msgMatch) dialogResolveQueue.push(msgMatch[1])
      }
    }
  })
  const okBtnStub = {
    _listeners: [],
    addEventListener(ev, fn) { if (ev === 'click') this._listeners.push(fn) },
    focus() {},
    click() { this._listeners.forEach(fn => fn()) }
  }
  dialogRoot.querySelector = sel => {
    if (sel === '[data-m-dialog-ok]') return okBtnStub
    if (sel === '[data-m-dialog-backdrop]') return { addEventListener: () => {} }
    if (sel === '.m-dialog') return { querySelectorAll: () => [] }
    return null
  }

  globalThis.document = {
    ...prevDoc,
    body: {
      classList: { add: () => {}, remove: () => {} },
      appendChild: () => {}
    },
    createElement(tag) {
      const el = makeEl()
      el.remove = () => {}
      el.append = (...nodes) => {
        el._toastText = nodes.map(n => n.textContent || '').join('')
      }
      return el
    },
    getElementById(id) {
      if (id === 'modal-container') return modalContainer
      if (id === 'm-dialog-root') return dialogRoot
      if (id === 'toast-container') return toastContainer
      if (id === 'zalo-bots-list-container') return listContainer
      if (id === 'zalo-bot-add-form') return addForm
      if (id === 'zalo-bot-token-input') return tokenInput
      if (id === 'btn-zalo-bot-add') return addBtn
      return null
    }
  }

  storage.clear()
  api.getZaloBots = async () => ({
    maxGroups: 3,
    bots: [{ id: 'bot-1', displayName: 'Bot Chính', accountName: 'main', groupCount: 2, isActive: true }]
  })
  api.addZaloBot = async token => {
    assert.equal(token, '123456:secret_token_value')
    return { bot: { id: 'bot-2', displayName: 'Bot Mới' }, created: true, webhookOk: false }
  }
  api.deleteZaloBot = async (botId, force) => {
    deleteCalls.push({ botId, force })
    if (!force) {
      const err = new Error('Bot đang dùng cho 2 nhóm')
      err.status = 409
      err.groupCount = 2
      throw err
    }
    return { ok: true }
  }

  try {
    openZaloBotsModal({ onChange: () => { changeCount++ } })
    await new Promise(r => setImmediate(r))
    await new Promise(r => setImmediate(r))

    assert.match(listContainer.innerHTML, /Bot Chính/)
    assert.equal(deleteButtons.length, 1)

    // 1. Test thêm bot: xoá ô nhập, cảnh báo webhookOk=false, không lưu token vào storage
    tokenInput.value = '  123456:secret_token_value  '
    await addForm.onsubmit({ preventDefault: () => {} })
    await new Promise(r => setImmediate(r))

    assert.equal(tokenInput.value, '')
    assert.equal(storage.size, 0)
    assert.equal(changeCount, 1)
    assert.ok(toasts.some(t => t.includes('Đã thêm bot Bot Mới') && t.includes('Chưa đăng ký được webhook')))

    // 2. Test xoá bot trả 409 -> hỏi tiếp rồi gọi deleteZaloBot(id, true)
    const delPromise = deleteButtons[0].onclick()
    await new Promise(r => setImmediate(r))
    okBtnStub.click()
    await new Promise(r => setImmediate(r))
    await new Promise(r => setImmediate(r))
    okBtnStub.click()
    await delPromise

    assert.deepEqual(deleteCalls, [
      { botId: 'bot-1', force: false },
      { botId: 'bot-1', force: true }
    ])
    assert.ok(dialogResolveQueue.some(m => m.includes('Bot đang dùng cho 2 nhóm — huỷ liên kết các nhóm và xoá?')))
    assert.equal(changeCount, 2)
  } finally {
    globalThis.document = prevDoc
    api.getZaloBots = prevGetZaloBots
    api.addZaloBot = prevAddZaloBot
    api.deleteZaloBot = prevDeleteZaloBot
    storage.clear()
  }
})
