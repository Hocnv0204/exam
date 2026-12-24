import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const saved = new Map([
  ['eduportal-ui', 'mochi'],
  ['eduportal-theme', 'light']
])
const storage = {
  getItem: key => saved.get(key) ?? null,
  setItem: (key, value) => saved.set(key, String(value)),
  removeItem: key => saved.delete(key)
}

globalThis.localStorage = storage
globalThis.sessionStorage = storage
globalThis.CustomEvent = class {
  constructor(type, options = {}) {
    this.type = type
    this.detail = options.detail
  }
}
globalThis.window = {
  location: { hash: '#admin-guest-portal?tab=exams', search: '', origin: 'https://exam.test', pathname: '/' },
  history: { replaceState() {} },
  addEventListener() {},
  matchMedia: () => ({ matches: false })
}
globalThis.location = globalThis.window.location
globalThis.document = {
  documentElement: { dataset: {}, style: {} },
  activeElement: null,
  body: null,
  addEventListener() {},
  dispatchEvent() {},
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null
}

const { api } = await import('../src/js/api.js')
const { buildPlaces } = await import('../src/js/utils/guest-catalog.js')
const exams = await import('../src/js/views/admin-guest/exams.js')

const scriptDir = dirname(fileURLToPath(import.meta.url))
const examsCss = readFileSync(resolve(scriptDir, '../src/css/admin-pro/pages/guest-site-exams.css'), 'utf8')

function samplePlaces() {
  return buildPlaces({
    classes: [
      {
        id: 'c-hoa-12',
        grade: 12,
        subject: 'Hóa',
        counts: { documents: 10, exams: 4 },
        chapters: [
          {
            id: 'ch-ester',
            name: 'Ester – Lipid',
            counts: { documents: 4, exams: 2 },
            lessons: [
              { id: 'l-ester-1', name: 'Ester', counts: { documents: 2, exams: 1 } },
              { id: 'l-ester-2', name: 'Lipid', counts: { documents: 2, exams: 1 } }
            ]
          },
          {
            id: 'ch-empty',
            name: 'Chương trống',
            counts: { documents: 0, exams: 0 },
            lessons: []
          }
        ]
      },
      {
        id: 'c-toan-12',
        grade: 12,
        subject: 'Toán',
        counts: { documents: 5, exams: 1 },
        chapters: []
      }
    ],
    tracks: [
      {
        id: 't-hsa',
        code: 'HSA',
        name: 'HSA',
        fullName: 'Đánh giá năng lực ĐHQGHN',
        visible: true,
        counts: { documents: 6, exams: 0 },
        chapters: [
          {
            id: 'pt-toan',
            name: 'Toán học và xử lí số liệu',
            hidden: false,
            counts: { documents: 3, exams: 0 },
            lessons: [{ id: 'cd-toan-thu', name: 'Đề thi thử', counts: { documents: 3, exams: 0 } }]
          },
          {
            id: 'pt-hoa',
            name: 'Khoa học, chủ đề Hóa học',
            hidden: false,
            counts: { documents: 3, exams: 0 },
            lessons: [{ id: 'cd-hoa-thu', name: 'Đề thi thử', counts: { documents: 3, exams: 0 } }]
          },
          {
            id: 'pt-van',
            name: 'Văn học – Ngôn ngữ',
            hidden: true,
            counts: { documents: 0, exams: 0 },
            lessons: [{ id: 'cd-van-thu', name: 'Đề thi thử', counts: { documents: 0, exams: 0 } }]
          }
        ]
      }
    ]
  })
}

function makeEl(tag = 'div', props = {}) {
  const listeners = new Map()
  const classes = new Set((props.className || '').split(/\s+/).filter(Boolean))
  const attrs = new Map()
  const el = {
    tagName: tag.toUpperCase(),
    dataset: {},
    attributes: attrs,
    innerHTML: '',
    textContent: '',
    value: '',
    name: '',
    checked: false,
    disabled: false,
    hidden: false,
    isConnected: true,
    children: [],
    classList: {
      add: (...list) => list.forEach(c => classes.add(c)),
      remove: (...list) => list.forEach(c => classes.delete(c)),
      contains: c => classes.has(c),
      toggle: (c, force) => {
        const next = force === undefined ? !classes.has(c) : Boolean(force)
        if (next) classes.add(c)
        else classes.delete(c)
        return next
      }
    },
    setAttribute(k, v) { attrs.set(k, String(v)) },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null },
    removeAttribute(k) { attrs.delete(k) },
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, [])
      const list = listeners.get(type)
      list.push(fn)
      opts?.signal?.addEventListener('abort', () => {
        const idx = list.indexOf(fn)
        if (idx >= 0) list.splice(idx, 1)
      }, { once: true })
    },
    dispatch(type, event = {}) {
      const ev = {
        type,
        target: this,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true },
        ...event
      }
      for (const fn of [...(listeners.get(type) || [])]) fn(ev)
      return ev
    },
    focus() { document.activeElement = this },
    select() {},
    scrollIntoView() {},
    contains: () => false,
    closest: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    remove() { this.isConnected = false },
    ...props
  }
  return el
}

function collectRuleSelectors(css) {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const selectors = []
  function walk(block) {
    let cursor = 0
    while (cursor < block.length) {
      const open = block.indexOf('{', cursor)
      if (open < 0) break
      const prelude = block.slice(cursor, open).trim()
      let depth = 1
      let close = open + 1
      while (close < block.length && depth > 0) {
        if (block[close] === '{') depth++
        if (block[close] === '}') depth--
        close++
      }
      const body = block.slice(open + 1, close - 1)
      if (/^@(?:media|supports|layer)\b/.test(prelude)) walk(body)
      else if (prelude && !prelude.startsWith('@')) selectors.push(prelude)
      cursor = close
    }
  }
  walk(source)
  return selectors
}

function splitSelectorList(selectorList) {
  const selectors = []
  let start = 0
  let depth = 0
  for (let i = 0; i < selectorList.length; i++) {
    if (selectorList[i] === '(' || selectorList[i] === '[') depth++
    if (selectorList[i] === ')' || selectorList[i] === ']') depth--
    if (selectorList[i] === ',' && depth === 0) {
      selectors.push(selectorList.slice(start, i))
      start = i + 1
    }
  }
  selectors.push(selectorList.slice(start))
  return selectors
}

test('readFilter, queryOf, urlPatch xử lý mặc định, duplicate, practice, sort và bỏ giá trị lạ', () => {
  const places = samplePlaces()

  const def = exams.readFilter(new URLSearchParams(), places)
  assert.deepEqual(def, {
    classId: '',
    chapterId: '',
    lessonId: '',
    status: '',
    duplicate: '',
    practice: '',
    sort: 'attention',
    q: '',
    page: 1,
    limit: 10
  })
  assert.deepEqual(exams.queryOf(def), { ...def, admin: true })
  assert.equal(exams.urlPatch(def).sort, '')
  assert.equal(exams.urlPatch(def).page, '')
  assert.equal(exams.urlPatch(def).limit, '')

  // Chấp nhận cả status=duplicate lẫn duplicate=true
  const dupViaStatus = exams.readFilter(new URLSearchParams('status=duplicate&practice=true&sort=attempts&page=2&limit=50'), places)
  assert.equal(dupViaStatus.status, '')
  assert.equal(dupViaStatus.duplicate, 'true')
  assert.equal(dupViaStatus.practice, 'true')
  assert.equal(dupViaStatus.sort, 'attempts')
  assert.equal(dupViaStatus.page, 2)
  assert.equal(dupViaStatus.limit, 50)
  assert.equal(exams.urlPatch(dupViaStatus).duplicate, 'true')
  assert.equal(exams.urlPatch(dupViaStatus).status, '')

  const dupViaFlag = exams.readFilter(new URLSearchParams('duplicate=true&classId=c-hoa-12&chapterId=ch-ester&lessonId=l-ester-1'), places)
  assert.equal(dupViaFlag.duplicate, 'true')
  assert.equal(dupViaFlag.classId, 'c-hoa-12')
  assert.equal(dupViaFlag.chapterId, 'ch-ester')
  assert.equal(dupViaFlag.lessonId, 'l-ester-1')

  // Bỏ giá trị không hợp lệ hoặc mục không tồn tại
  const invalid = exams.readFilter(new URLSearchParams('classId=missing&chapterId=x&status=bogus&practice=yes&sort=bad&limit=99&page=-3&q=%20abc%20'), places)
  assert.equal(invalid.classId, '')
  assert.equal(invalid.chapterId, '')
  assert.equal(invalid.status, '')
  assert.equal(invalid.practice, '')
  assert.equal(invalid.sort, 'attention')
  assert.equal(invalid.limit, 10)
  assert.equal(invalid.page, 1)
  assert.equal(invalid.q, 'abc')
})

test('ba lối tạo đề và liên kết sửa/chia sẻ mang đúng tham số vị trí, mặc định lớp đầu tiên', () => {
  const places = samplePlaces()

  // Chưa chọn lớp/kì thi -> dùng lớp đầu tiên (c-hoa-12)
  const fallbackTarget = exams.examCreateTarget(places, { classId: '', chapterId: '', lessonId: '' })
  assert.equal(fallbackTarget.place.id, 'c-hoa-12')
  assert.equal(fallbackTarget.query, 'guestClassId=c-hoa-12')

  const cardsDefault = exams.createCardsHtml(places, {})
  assert.match(cardsDefault, /href="#create-homework\?guestClassId=c-hoa-12"/)
  assert.match(cardsDefault, /href="#question-bank\?guestClassId=c-hoa-12"/)
  assert.match(cardsDefault, /data-act="copy-open"/)

  // Đang chọn kì thi + phần thi -> mang theo đúng guestClassId & chapterId
  const cardsTrack = exams.createCardsHtml(places, { classId: 't-hsa', chapterId: 'pt-hoa', lessonId: 'cd-hoa-thu' })
  assert.match(cardsTrack, /href="#create-homework\?guestClassId=t-hsa&amp;chapterId=pt-hoa&amp;lessonId=cd-hoa-thu"/)
  assert.match(cardsTrack, /href="#question-bank\?guestClassId=t-hsa&amp;chapterId=pt-hoa&amp;lessonId=cd-hoa-thu"/)

  assert.equal(exams.editExamLink({ id: 'ex-1', classId: 'c-hoa-12' }), '#create-homework?guestClassId=c-hoa-12&homeworkId=ex-1')
  assert.equal(exams.examLink('ex-1'), 'https://exam.test/#guest-exams?id=ex-1')
})

test('rowOf, emptyTrackHtml, destinationFields render đúng dữ liệu, trạng thái thiếu và escape XSS', () => {
  const xss = '"><img src=x onerror=alert(1)><script>1</script>'
  const places = samplePlaces()
  const item = {
    id: `ex${xss}`,
    title: `Đề thi${xss}`,
    classId: 't-hsa',
    chapterId: 'pt-toan',
    lessonId: 'cd-toan-thu',
    grade: null,
    subject: null,
    track: { code: 'HSA', name: `HSA${xss}` },
    questionCount: 28,
    durationMinutes: 90,
    attemptCount: 3,
    averageScore: 7.2,
    allowGuestPractice: true,
    live: false,
    duplicateTitle: true
  }

  const row = exams.rowOf(item, places, { classId: '', chapterId: '' })
  const joined = row.cells.join(' ')
  assert.doesNotMatch(joined, /<script|<img/)
  assert.doesNotMatch(joined, /\bnull\b/)
  assert.match(joined, /Trùng tên với đề khác/)
  assert.match(joined, /28 câu/)
  assert.match(joined, /90 phút/)
  assert.match(joined, /3 lượt/)
  assert.match(joined, /TB 7,2/)
  assert.match(joined, /type="checkbox"[^>]*\schecked[^>]*\sdata-practice\b/)
  assert.match(joined, /\sdata-live\b/)
  assert.match(joined, /homeworkId=ex/)
  assert.match(joined, /data-act="share"/)
  assert.doesNotMatch(joined, /Đổi tên nhanh/)

  // Thiếu điểm / thiếu số liệu
  const emptyMetrics = exams.rowOf({
    id: 'ex-2',
    title: 'Đề mới',
    classId: 'c-hoa-12',
    chapterId: 'ch-ester',
    lessonId: 'l-ester-1',
    questionCount: null,
    durationMinutes: null,
    attemptCount: 0,
    averageScore: null,
    allowGuestPractice: false,
    live: true,
    duplicateTitle: false
  }, places, { classId: 'c-hoa-12', chapterId: '' })
  const emptyJoined = emptyMetrics.cells.join(' ')
  assert.match(emptyJoined, /0 lượt/)
  assert.match(emptyJoined, /Chưa có điểm/)
  assert.match(emptyJoined, /Chưa có/)
  assert.doesNotMatch(emptyJoined, /Trùng tên với đề khác/)

  // emptyTrackHtml chỉ hiện phần thi đang hiện (không hiện phần thi ẩn pt-van)
  const hsa = places.find(p => p.id === 't-hsa')
  const trackEmpty = exams.emptyTrackHtml(hsa, null)
  assert.match(trackEmpty, /HSA chưa có đề luyện/)
  assert.match(trackEmpty, /Toán học và xử lí số liệu/)
  assert.match(trackEmpty, /Khoa học, chủ đề Hóa học/)
  assert.match(trackEmpty, /3 tài liệu/)
  assert.match(trackEmpty, /0 đề/)
  assert.match(trackEmpty, /Tạo đề cho phần này/)
  assert.doesNotMatch(trackEmpty, /Văn học – Ngôn ngữ/)

  // destinationFields: không có NO_LESSON; chương chưa có bài hiện ô tạo bài tại chỗ
  const destEmpty = exams.destinationFields(places, { classId: 'c-hoa-12', chapterId: 'ch-empty' })
  assert.doesNotMatch(destEmpty, /value="none"/)
  assert.match(destEmpty, /data-new-lesson-name/)
  assert.match(destEmpty, /data-create-lesson/)
})

test('mount: lọc, trễ tìm kiếm 300ms, bỏ phản hồi cũ, thử lại lỗi, công tắc và chia sẻ/sao chép', async t => {
  const places = samplePlaces()
  const bodyEl = makeEl('div')
  const els = new Map([
    ['[data-create]', makeEl('div')],
    ['[data-picker]', makeEl('div')],
    ['[data-selects]', makeEl('div')],
    ['[data-filter-count]', makeEl('b')],
    ['[data-summary]', makeEl('p')],
    ['[data-list]', makeEl('div')],
    ['[data-pager]', makeEl('div')],
    ['.gs-search-input', makeEl('input')],
    ['.gsd-tools', makeEl('div')]
  ])
  bodyEl.querySelector = sel => els.get(sel) || null

  const urlHistory = []
  const toasts = []
  const navigated = []
  let openDialogs = []
  let catalogCalls = 0
  let apiQueue = []

  const controller = new AbortController()
  const ctx = {
    body: bodyEl,
    params: new URLSearchParams(),
    signal: controller.signal,
    alive: () => !controller.signal.aborted,
    setHead() {},
    updateParams: patch => urlHistory.push(patch),
    go: target => navigated.push(target),
    catalog: async ({ force } = {}) => {
      if (force) catalogCalls++
      return { classes: [], tracks: [] }
    },
    places: async () => places,
    toast: (msg, opts) => toasts.push({ msg, opts }),
    dialog: opts => {
      const dlg = makeEl('dialog')
      dlg._opts = opts
      dlg._form = makeEl('form')
      dlg._form.elements = {
        sourceClass: makeEl('select'),
        sourceChapter: makeEl('select'),
        sourceLesson: makeEl('select'),
        sourceSearch: makeEl('input'),
        title: makeEl('input')
      }
      const sourceBox = makeEl('div')
      const destBox = makeEl('div')
      const copyBtn = makeEl('button')
      const qrCanvas = makeEl('canvas')
      const qrStatus = makeEl('p')
      const newLessonInput = makeEl('input')
      const createLessonBtn = makeEl('button')
      const lessonErrEl = makeEl('span')
      destBox.querySelector = sel => ({
        '[name="classId"]': makeEl('select', { value: 'c-hoa-12' }),
        '[name="chapterId"]': makeEl('select', { value: 'ch-empty' }),
        '[name="lessonId"]': makeEl('select', { value: '' }),
        '[data-new-lesson-name]': newLessonInput,
        '[data-create-lesson]': createLessonBtn,
        '[data-lesson-error]': lessonErrEl
      })[sel] || null
      dlg.querySelector = sel => ({
        form: dlg._form,
        '[data-source-box]': sourceBox,
        '[data-dest-fields]': destBox,
        '[data-copy-link]': copyBtn,
        '[data-share-input]': makeEl('input'),
        '.gse-qr': qrCanvas,
        '.gse-qr-status': qrStatus,
        '[data-dialog-cancel]': makeEl('button')
      })[sel] || null
      dlg._refs = { sourceBox, destBox, copyBtn, newLessonInput, createLessonBtn, lessonErrEl }
      openDialogs.push(dlg)
      return dlg
    }
  }

  let failNext = false
  let holdResolve = null
  const actionsCalled = []

  t.mock.method(api, 'guestList', async (resource, params, options) => {
    if (resource !== 'exams') return { classes: [], tracks: [] }
    apiQueue.push({ params, signal: options?.signal })
    if (failNext) {
      failNext = false
      throw new Error('Mất kết nối')
    }
    if (params.q === 'slow' && !holdResolve) {
      return new Promise(resolve => { holdResolve = resolve })
    }
    return {
      items: [{
        id: 'ex-1',
        title: 'Đề kiểm tra 1',
        classId: 'c-hoa-12',
        chapterId: 'ch-ester',
        lessonId: 'l-ester-1',
        questionCount: 28,
        durationMinutes: 90,
        attemptCount: 2,
        averageScore: 7.5,
        allowGuestPractice: false,
        live: false,
        duplicateTitle: false
      }],
      total: 1
    }
  })

  t.mock.method(api, 'guestAction', async (action, data) => {
    actionsCalled.push({ action, data })
    if (action === 'save-lesson') return { id: 'l-created-1' }
    if (action === 'copy-exam') return { id: 'ex-copied-1' }
    return { id: data.id }
  })

  t.mock.method(api, 'getClasses', async () => [{ id: 'teach-1', name: 'Hóa 12 A1' }])
  t.mock.method(api, 'getChapters', async () => [])
  t.mock.method(api, 'getLessons', async () => [])
  t.mock.method(api, 'getHomeworks', async () => ({
    items: [{ id: 'hw-src-1', title: 'Đề gốc lớp A1', className: 'Hóa 12 A1' }],
    totalPages: 1
  }))

  const teardown = await exams.mount(ctx)
  await new Promise(resolve => setImmediate(resolve))

  assert.equal(apiQueue[0].params.sort, 'attention')
  assert.match(els.get('[data-list]').innerHTML, /Đề kiểm tra 1/)

  // Lọc Trùng tên -> gửi duplicate='true', reset page=1
  bodyEl.dispatch('change', { target: { name: 'status', value: 'duplicate', matches: () => false } })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(apiQueue.at(-1).params.duplicate, 'true')
  assert.equal(apiQueue.at(-1).params.status, '')
  assert.equal(urlHistory.at(-1).duplicate, 'true')

  // Xóa lọc -> reset filter
  bodyEl.dispatch('click', {
    target: { closest: sel => sel === '[data-act]' ? { dataset: { act: 'clear' }, disabled: false } : null }
  })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(apiQueue.at(-1).params.duplicate, '')

  // Hủy request chậm khi đổi bộ lọc mới -> phản hồi muộn không ghi đè
  els.get('.gs-search-input').value = 'slow'
  bodyEl.dispatch('input', { target: { matches: sel => sel === '.gs-search-input' } })
  await new Promise(resolve => setTimeout(resolve, 330))
  const slowCall = apiQueue.at(-1)
  assert.equal(slowCall.params.q, 'slow')
  assert.equal(slowCall.signal.aborted, false)

  bodyEl.dispatch('change', { target: { name: 'practice', value: 'true', matches: () => false } })
  assert.equal(slowCall.signal.aborted, true, 'Yêu cầu cũ phải bị abort')
  holdResolve({ items: [{ id: 'stale', title: 'Đề cũ bị trễ', classId: 'c-hoa-12' }], total: 1 })
  await new Promise(resolve => setImmediate(resolve))
  assert.doesNotMatch(els.get('[data-list]').innerHTML, /Đề cũ bị trễ/)

  // Lỗi tải -> hiện nút Thử lại và giữ nguyên bộ lọc
  failNext = true
  bodyEl.dispatch('change', { target: { name: 'sort', value: 'title', matches: () => false } })
  await new Promise(resolve => setImmediate(resolve))
  assert.match(els.get('[data-list]').innerHTML, /data-act="retry"/)
  bodyEl.dispatch('click', {
    target: { closest: sel => sel === '[data-act]' ? { dataset: { act: 'retry' }, disabled: false } : null }
  })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(apiQueue.at(-1).params.sort, 'title')
  assert.equal(apiQueue.at(-1).params.practice, 'true')

  // Bật công tắc Luyện miễn phí và Đang mở
  const practiceInput = {
    checked: true,
    disabled: false,
    isConnected: true,
    matches: sel => sel === '[data-practice]',
    closest: () => ({ dataset: { id: 'ex-1' } })
  }
  bodyEl.dispatch('change', { target: practiceInput })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(actionsCalled.at(-1), { action: 'set-practice', data: { id: 'ex-1', enabled: true } })

  const liveInput = {
    checked: true,
    disabled: false,
    isConnected: true,
    matches: sel => sel === '[data-live]',
    closest: () => ({ dataset: { id: 'ex-1' } })
  }
  bodyEl.dispatch('change', { target: liveInput })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(actionsCalled.at(-1), { action: 'toggle', data: { resource: 'exams', id: 'ex-1', live: true } })

  // Mở Chia sẻ cho đề đang nháp (item.live lúc này là true; mở lại với bản nháp để kiểm tra cảnh báo)
  bodyEl.dispatch('click', {
    target: {
      closest: sel => sel === '[data-act]'
        ? { dataset: { act: 'share' }, disabled: false, closest: () => ({ dataset: { id: 'ex-1' } }) }
        : null
    }
  })
  await new Promise(resolve => setImmediate(resolve))
  const shareDlg = openDialogs.at(-1)
  assert.match(shareDlg._opts.body, /#guest-exams\?id=ex-1/)

  // Tắt Đang mở -> về bản nháp, rồi mở Chia sẻ để kiểm tra lời nhắc bản nháp
  liveInput.checked = false
  bodyEl.dispatch('change', { target: liveInput })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(actionsCalled.at(-1), { action: 'toggle', data: { resource: 'exams', id: 'ex-1', live: false } })

  bodyEl.dispatch('click', {
    target: {
      closest: sel => sel === '[data-act]'
        ? { dataset: { act: 'share' }, disabled: false, closest: () => ({ dataset: { id: 'ex-1' } }) }
        : null
    }
  })
  await new Promise(resolve => setImmediate(resolve))
  const draftShareDlg = openDialogs.at(-1)
  assert.match(draftShareDlg._opts.body, /bản nháp nên khách chưa mở được/)

  // Mở hộp thoại Sao chép đề -> tạo bài học tại chỗ -> sao chép -> catalog({force:true})
  bodyEl.dispatch('click', {
    target: { closest: sel => sel === '[data-act]' ? { dataset: { act: 'copy-open' }, disabled: false } : null }
  })
  await new Promise(resolve => setImmediate(resolve))
  const copyDlg = openDialogs.at(-1)
  assert.equal(copyDlg._opts.title, 'Sao chép đề học sinh')
  assert.match(copyDlg._refs.sourceBox.innerHTML, /Đề gốc lớp A1/)

  // Tạo bài học tại chỗ
  copyDlg._refs.newLessonInput.value = 'Bài mới tại chỗ'
  copyDlg.dispatch('click', { target: { closest: sel => sel === '[data-create-lesson]' ? copyDlg._refs.createLessonBtn : null } })
  await new Promise(resolve => setImmediate(resolve))
  assert.ok(actionsCalled.some(x => x.action === 'save-lesson' && x.data.name === 'Bài mới tại chỗ' && x.data.chapterId === 'ch-empty'))

  // Gửi form Sao chép đề
  const beforeCatalogCalls = catalogCalls
  await copyDlg._opts.onSubmit({
    homeworkId: 'hw-src-1',
    classId: 'c-hoa-12',
    chapterId: 'ch-empty',
    lessonId: 'l-created-1',
    title: 'Đề sao chép mới'
  })
  assert.ok(actionsCalled.some(x => x.action === 'copy-exam' && x.data.homeworkId === 'hw-src-1' && x.data.lessonId === 'l-created-1'))
  assert.equal(catalogCalls, beforeCatalogCalls + 1, 'Phải gọi ctx.catalog({force:true}) sau khi sao chép đề')

  teardown()
  controller.abort()
})

test('guest-site-exams.css chỉ scope dưới html[data-admin-ui="pro"] #guest-site và chỉ dùng biến --ap-*', () => {
  const selectors = collectRuleSelectors(examsCss)
  assert.ok(selectors.length > 0)
  for (const selectorList of selectors) {
    for (const selector of splitSelectorList(selectorList)) {
      assert.match(
        selector.trim(),
        /^html\[data-admin-ui="pro"\] #guest-site\b/,
        `Selector chưa scope: ${selector.trim()}`
      )
    }
  }
  assert.doesNotMatch(examsCss, /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/, 'Không dùng màu cứng trong guest-site-exams.css')
  assert.match(examsCss, /@media\s*\(max-width:\s*720px\)/)
})
