import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readSiteContent, SECTIONS } from '../../supabase/functions/guest-portal/site-content.ts'

const saved = new Map()
globalThis.localStorage = globalThis.sessionStorage = { getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: k => saved.delete(k) }
globalThis.window = { location: { hash: '', search: '', pathname: '/' }, addEventListener() {}, matchMedia: () => ({ matches: false }) }
globalThis.location = window.location
globalThis.document = { documentElement: { dataset: {}, style: {} }, addEventListener() {}, dispatchEvent() {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null }

const { api } = await import('../src/js/api.js')
const data = await import('../src/js/data/site-content.js')
const { renderTutorIntroView } = await import('../src/js/views/mochi/tutor-intro.js')
const screen = await import('../src/js/views/admin-guest/site-content.js')
const { DEFAULT_CONTENT, normalizeContent } = data
const clone = value => JSON.parse(JSON.stringify(value))

test('Nội dung gốc trong mã nguồn hợp lệ với máy chủ, danh sách mục khớp hai bên', () => {
  assert.deepEqual(data.SITE_SECTIONS.map(([id]) => id), SECTIONS)
  assert.deepEqual(readSiteContent(clone(DEFAULT_CONTENT)).content, DEFAULT_CONTENT)
  assert.deepEqual(normalizeContent(DEFAULT_CONTENT), DEFAULT_CONTENT)
  assert.equal(screen.firstProblem(screen.tidy(clone(DEFAULT_CONTENT))), null)
})

test('Bản đã đăng thiếu, sai kiểu hoặc cũ vẫn hiện được trang', () => {
  for (const raw of [null, undefined, 'x', {}, { name: 'A' }, { name: 'A', phone: 'javascript:' }]) assert.equal(normalizeContent(raw), DEFAULT_CONTENT)
  const old = normalizeContent({ name: 'A', phone: '0912345678', scores: 'x', facts: [null, { label: 'L' }], experiences: [{ title: 'T', achievements: 'x' }], sections: [{ id: 'quiz', visible: false }, { id: 'la' }, { id: 'quiz', visible: true }] })
  assert.deepEqual(old.sections.map(s => s.id), ['quiz', 'work', 'classes', 'free', 'latest', 'roads', 'benefits'])
  assert.equal(old.sections[0].visible, false)
  assert.match(renderTutorIntroView(old), /<h1 id="m-intro-title">A<\/h1>/)
})

test('Đọc bản đã đăng: lỗi thì giữ nội dung đang có, đọc được thì lưu cho lần sau', async t => {
  let answer = () => { throw new Error('mất mạng') }
  t.mock.method(api, 'guestList', async () => answer())
  assert.equal(await data.loadSiteContent(), DEFAULT_CONTENT)
  answer = () => ({ content: { ...clone(DEFAULT_CONTENT), phone: '0912345678' } })
  assert.equal((await data.loadSiteContent()).phone, '0912345678')
  assert.match(saved.get('eduportal-site-content'), /0912345678/)
  answer = () => { throw new Error('500') }
  assert.equal((await data.loadSiteContent()).phone, '0912345678')
  answer = () => ({ content: null })
  assert.equal(await data.loadSiteContent(), DEFAULT_CONTENT)
  assert.equal(saved.has('eduportal-site-content'), false)
})

test('Trang giới thiệu: theo đúng thứ tự, ẩn mục, escape mọi ô, ghép cột khi liền nhau', () => {
  const content = clone(DEFAULT_CONTENT)
  const x = '<img src=x onerror=1>'
  Object.assign(content, { name: x, title: x, intro: `a\n${x}`, scoreTitle: x, scores: [{ subject: x, point: x }], facts: [{ label: x, text: x }],
    experiences: [{ title: x, organization: x, period: x, achievements: [x, `${x}: ${x}`] }] })
  assert.doesNotMatch(renderTutorIntroView(content), /<img src=x/)
  assert.match(renderTutorIntroView(content), /a<br>&lt;img/)

  const at = (html, text) => html.indexOf(text)
  const base = renderTutorIntroView(DEFAULT_CONTENT)
  assert.match(base, /m-intro-free/)
  const moved = { ...DEFAULT_CONTENT, sections: ['quiz', 'benefits', 'free', 'work', 'classes', 'latest', 'roads'].map(id => ({ id, visible: !['classes', 'latest'].includes(id) })) }
  const html = renderTutorIntroView(moved)
  assert.doesNotMatch(html, /m-intro-free|id="m-intro-classes"|data-latest/)
  assert.ok(at(html, 'data-quiz-body') < at(html, 'm-intro-benefits-title') && at(html, 'm-intro-benefits-title') < at(html, 'm-intro-start-title'))
  const empty = renderTutorIntroView({ ...DEFAULT_CONTENT, scores: [], facts: [], experiences: [], sections: DEFAULT_CONTENT.sections.map(s => ({ ...s, visible: false })) })
  assert.doesNotMatch(empty, /m-intro-profile|m-intro-work/)
  assert.match(empty, /m-intro-final/)
  assert.match(renderTutorIntroView({ ...DEFAULT_CONTENT, phone: '0911111111' }), /https:\/\/zalo\.me\/0911111111[\s\S]*tel:0911111111/)
})

test('Form: bỏ dòng trống, chỉ đúng ô lỗi, escape giá trị, đủ giới hạn thì khóa nút thêm', () => {
  const content = clone(DEFAULT_CONTENT)
  content.scores.push({ subject: ' ', point: '' })
  content.experiences[0].achievements = ['', ' a ', '']
  content.phone = '0912.345 678'
  const clean = screen.tidy(content)
  assert.equal(clean.scores.length, 3)
  assert.deepEqual(clean.experiences[0].achievements, ['a'])
  assert.equal(clean.phone, '0912345678')
  const problem = patch => screen.firstProblem(screen.tidy({ ...clone(DEFAULT_CONTENT), ...patch }))?.[0]
  assert.equal(problem({ phone: '12' }), 'phone')
  assert.equal(problem({ email: 'a@' }), 'email')
  assert.equal(problem({ intro: ' ' }), 'intro')
  assert.equal(problem({ scores: [{ subject: 'Toán', point: '9' }, { subject: '', point: '8' }] }), 'scores.1.subject')
  assert.equal(problem({ experiences: [{ title: '', organization: 'A', period: '', achievements: [] }] }), 'experiences.0.title')
  assert.match(screen.formHtml({ ...DEFAULT_CONTENT, name: '"><b>' }), /value="&quot;&gt;&lt;b&gt;"/)
  assert.match(screen.scoresHtml({ scores: Array(6).fill({ subject: 'A', point: '1' }) }), /data-act="add-row" disabled/)
})

test('guest-site-content.css chỉ áp trong Site khách Admin Pro và không có màu cứng', () => {
  const css = readFileSync(new URL('../src/css/admin-pro/pages/guest-site-content.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const preludes = [...css.matchAll(/([^{}]+)\{/g)].map(m => m[1].trim()).filter(p => !p.startsWith('@media'))
  for (const line of preludes.flatMap(p => p.split(/,\n/))) assert.ok(line.trim().startsWith('html[data-admin-ui="pro"] #guest-site '), line)
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/)
})

test('Hộp Đăng ký khóa học: dùng số đã đăng, thay tại chỗ khi vừa đọc được số mới', async t => {
  const container = { innerHTML: '', dataset: {} }
  const body = { innerHTML: '' }
  const { getElementById, querySelector } = document
  document.body = { classList: { add() {}, remove() {} }, appendChild() {} }
  document.getElementById = id => (id === 'modal-container' ? container : null)
  document.querySelector = q => (q === '#modal-container .modal-body' ? body : null)
  t.after(() => Object.assign(document, { getElementById, querySelector }))
  const { showTrialRegistrationModal } = await import('../src/js/components/modal.js')
  const calls = []
  let phone = '0987654321'
  t.mock.method(api, 'guestList', async (...args) => { calls.push(args); return { content: { ...clone(DEFAULT_CONTENT), phone } } })

  for (const ui of ['classic', 'mochi']) {
    saved.set('eduportal-ui', ui)
    const old = data.currentContent().phone
    showTrialRegistrationModal()
    assert.equal(container.innerHTML.includes('class="m-reg"'), ui === 'mochi')
    assert.ok(container.innerHTML.includes(`https://zalo.me/${old}"`))
    body.innerHTML = container.innerHTML
    await new Promise(r => setTimeout(r))
    assert.ok(!body.innerHTML.includes(old) && body.innerHTML.includes(`https://zalo.me/${phone}"`), ui)
    phone = '0911111111'
  }
  assert.equal(calls[0][0], 'site-content')
  assert.doesNotMatch(readFileSync(new URL('../src/js/components/modal.js', import.meta.url), 'utf8'), /\b0\d{9}\b/)
})
