import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const storage = { getItem: () => null, setItem() {}, removeItem() {} }
globalThis.localStorage = storage
globalThis.sessionStorage = storage
globalThis.window = { location: { hash: '', search: '', origin: 'https://exam.test', pathname: '/' }, addEventListener() {}, matchMedia: () => ({ matches: false }) }
globalThis.location = globalThis.window.location
globalThis.document = {
  documentElement: { dataset: {}, style: {} }, addEventListener() {}, dispatchEvent() {},
  querySelector: () => null, querySelectorAll: () => [], getElementById: () => null
}

const { buildPlaces } = await import('../src/js/utils/guest-catalog.js')
const up = await import('../src/js/views/admin-guest/upload.js')

const catalog = {
  classes: [
    { id: 'hoa', grade: 12, subject: 'Hóa', chapters: [{ id: 'este', name: 'Ester – Lipid', lessons: [{ id: 'este-1', name: 'Ester' }] }] },
    { id: 'toan', grade: 11, subject: 'Toán', chapters: [{ id: 'lg', name: 'Lượng giác', lessons: [] }] }
  ],
  tracks: [{ id: 'hsa', code: 'HSA', name: 'HSA', visible: true, chapters: [{ id: 'pt', name: 'Toán học', lessons: [] }] }]
}
const places = buildPlaces(catalog)
const pdf = (name, body = '%PDF-1.4 x') => new File([body], name, { type: 'application/pdf' })
const item = (n, patch = {}) => ({
  ...up.createQueueItem(pdf(`tep-${n}.pdf`), catalog, places, { classId: 'hoa', chapterId: 'este' }, `i${n}`),
  title: `Tài liệu ${n}`, ...patch
})
const tick = () => new Promise(resolve => setTimeout(resolve, 5))

test('mỗi tệp có vị trí riêng: đoán từ tên, thiếu thì lấy nơi đang đứng, không ghép chương sai lớp', () => {
  const fallback = up.createQueueItem(pdf('abc.pdf'), catalog, places, { classId: 'hoa', chapterId: 'este', lessonId: 'este-1' }, 'a')
  assert.deepEqual([fallback.classId, fallback.chapterId, fallback.lessonId], ['hoa', 'este', 'este-1'])
  const empty = up.createQueueItem(pdf('abc.pdf'), catalog, places, {}, 'b')
  assert.equal(up.itemStatus(empty, places).code, 'needs-chapter')
  assert.deepEqual(up.resolveDefaultPlace(new URLSearchParams('classId=toan&chapterId=este'), places), { classId: 'toan', chapterId: '', lessonId: '' })

  const rows = [item(1), item(2, { state: 'done' })]
  assert.equal(up.applyBulkToItems(rows, places, { classId: 'hsa', kind: 'THEORY' }), 1)
  assert.deepEqual([rows[0].classId, rows[0].chapterId, rows[0].kind], ['hsa', '', 'THEORY'])
  assert.equal(rows[1].classId, 'hoa')
})

test('tối đa 3 tệp chạy cùng lúc, một tệp lỗi không ảnh hưởng tệp khác', async () => {
  const items = Array.from({ length: 7 }, (_, i) => item(i))
  let running = 0
  let peak = 0
  const posted = []
  const result = await up.runUploadQueue(items, {
    places,
    upload: async file => { running++; peak = Math.max(peak, running); await tick(); running--; return `https://files.test/${file.name}` },
    save: async payload => { if (payload.title === 'Tài liệu 3') throw new Error('Máy chủ bận'); posted.push(payload) }
  })
  assert.equal(peak, 3)
  assert.deepEqual(result, { succeeded: 6, failed: 1, skipped: 0 })
  assert.equal(items[3].state, 'error')
  assert.match(up.itemStatus(items[3], places).label, /Máy chủ bận/)
  assert.ok(items.every((it, i) => i === 3 || it.state === 'done'))
  assert.ok(posted.every(p => p.live === true && p.chapterId === 'este' && p.lessonId === null && p.sizeBytes > 0))
})

test('thử lại chỉ gửi tệp lỗi, không tải tệp lên lần hai và không đăng đôi', async () => {
  const items = [item(1), item(2)]
  const uploads = []
  const saves = []
  let broken = true
  const options = {
    places,
    upload: async file => { uploads.push(file.name); return `https://files.test/${file.name}` },
    save: async payload => { saves.push(payload); if (broken && payload.title === 'Tài liệu 2') throw new Error('Mất kết nối') }
  }
  await up.runUploadQueue(items, options)
  broken = false
  assert.deepEqual(await up.runUploadQueue(items, options), { succeeded: 1, failed: 0, skipped: 0 })
  assert.deepEqual(await up.runUploadQueue(items, options), { succeeded: 0, failed: 0, skipped: 0 })
  assert.equal(uploads.length, 2)
  assert.deepEqual(saves.map(s => s.title), ['Tài liệu 1', 'Tài liệu 2', 'Tài liệu 2'])
  assert.equal(saves[1].url, saves[2].url)
})

test('tệp bị bỏ, bị sửa hỏng hoặc trùng tên trong lúc chờ thì không được đăng', async () => {
  const items = [item(1), item(2), item(3), item(4), item(5)]
  const saves = []
  await up.runUploadQueue(items, {
    places,
    concurrency: 1,
    upload: async () => 'https://files.test/x.pdf',
    save: async payload => {
      saves.push(payload.title)
      if (saves.length > 1) return
      items.splice(1, 1)
      items[1].chapterId = ''
      items[2].title = items[3].title
    }
  })
  assert.deepEqual(saves, ['Tài liệu 1'])
})

test('tệp không phải PDF báo lỗi và không được tải lên; rời trang thì dừng hàng đợi', async () => {
  const bad = [item(1, { file: pdf('gia.pdf', 'PK zip') })]
  let uploads = 0
  await up.runUploadQueue(bad, { places, upload: async () => { uploads++; return 'x' }, save: async () => {} })
  assert.equal(uploads, 0)
  assert.match(bad[0].error, /không phải PDF/)

  const items = [item(1), item(2)]
  let left = false
  const saves = []
  await up.runUploadQueue(items, {
    places, concurrency: 1, isAborted: () => left,
    upload: async () => { left = true; return 'https://files.test/x.pdf' }, save: async p => saves.push(p)
  })
  assert.equal(saves.length, 0)
  assert.deepEqual(items.map(it => it.state), ['pending', 'pending'])
  assert.equal(up.shouldConfirmLeave(items, false), true)
  assert.equal(up.shouldConfirmLeave([item(1, { state: 'done' })], false), false)
})

test('trùng tên phải chọn cách xử lý; thay tệp cũ giữ id và trạng thái công khai', async () => {
  const items = [item(1)]
  const fresh = { title: 'Tài liệu 1', id: 'moi', existingTitle: 'Tài liệu 1', downloads: 9 }
  up.applyTitleMatches(items, { checkedTitles: new Set(['Tài liệu 1']), matches: [fresh, { ...fresh, id: 'cu' }] })
  assert.equal(items[0].serverMatch.id, 'moi', 'nhiều bản trùng thì lấy bản mới nhất')
  assert.equal(up.itemStatus(items[0], places).code, 'duplicate')

  const saves = []
  const options = { places, upload: async () => 'https://files.test/x.pdf', save: async p => saves.push(p) }
  await up.runUploadQueue(items, options)
  assert.equal(saves.length, 0)
  items[0].duplicateChoice = 'replace'
  await up.runUploadQueue(items, options)
  assert.equal(saves[0].id, 'moi')
  assert.equal(Object.hasOwn(saves[0], 'live'), false)
})

test('kiểm tra tên: gộp nhịp gõ, bỏ phản hồi cũ và biết còn đang chờ', async () => {
  const calls = []
  const results = []
  const checker = up.createTitleChecker({
    debounceMs: 5,
    checkTitles: titles => new Promise(resolve => calls.push({ titles, resolve })),
    onResult: r => results.push([...r.checkedTitles])
  })
  checker.schedule([item(1, { title: 'A' })])
  checker.schedule([item(1, { title: 'AB' })])
  assert.equal(checker.isPending(), true)
  await tick(); await tick()
  assert.deepEqual(calls.map(c => c.titles), [['AB']])
  const latest = checker.run([item(1, { title: 'ABC' })])
  calls[0].resolve({ matches: [] })
  await tick()
  assert.equal(checker.isPending(), true)
  calls[1].resolve({ matches: [] })
  await latest
  assert.deepEqual(results, [['ABC']])
  assert.equal(checker.isPending(), false)
})

test('dữ liệu động được escape', () => {
  const xss = '"><img src=x onerror=alert(1)>'
  const row = item(1, { title: xss, file: { name: `${xss}.pdf`, size: 9 }, state: 'error', error: xss })
  row.serverMatch = { id: 'x', existingTitle: xss, downloads: 1 }
  const html = up.renderRowHtml(row, places, new Set()) + up.renderDuplicateBannersHtml([row], new Set())
  assert.doesNotMatch(html, /<img/)
})

test('CSS chỉ áp dụng trong khung Site khách của giao diện mới', () => {
  const css = readFileSync(new URL('../src/css/admin-pro/pages/guest-site-upload.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const selectors = [...css.matchAll(/(?:^|[{}])\s*([^{}@]+?)\s*\{/g)].map(m => m[1]).filter(s => !/^(from|to|\d+%)/.test(s))
  assert.ok(selectors.length > 20)
  for (const list of selectors) for (const one of list.split(/,(?![^(]*\))/)) assert.match(one.trim(), /^html\[data-admin-ui="pro"\] (body:has\()?#guest-site\b/)
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b(?![^{]*\{)/i)
})
