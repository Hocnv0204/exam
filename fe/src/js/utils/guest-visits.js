const storageKey = 'edu-guest-visit'
const timeout = 30 * 60 * 1000
const pages = new Map([
  ['gioi-thieu', 'intro'], ['chem-lab', 'lab'], ['trial', 'trial'],
  ['guest-library', 'library'], ['guest-exams', 'exams'], ['guest-results', 'results'],
  ...['roadmap', 'roadmap-11', 'roadmap-12', 'roadmap-math-11', 'roadmap-math-12'].map(route => [route, 'roadmap'])
])

export function guestPage(route, params, { user, token }) {
  if ((user || token) && !user?.isGuest) return null
  if (route === 'guest-results' && !user?.isGuest) return null
  if (['homework-attempt', 'assignment-review'].includes(route) && params.get('trial') === 'true') return 'trial'
  // Luyện tập thuộc trang đã mở nó, để thống kê không đổi.
  if (route === 'guest-practice') return params.get('from') === 'library' ? 'library' : 'exams'
  return pages.get(route) || null
}

// Web Locks đồng bộ lúc hai tab cùng mở lần đầu. DB vẫn khử trùng khi
// reload trước khi nhận phản hồi hoặc nhiều tab cùng gửi một trang.
export function createVisitTracker(send, env = window) {
  let memory, active = false, lastTouch = 0
  const pending = new Set()
  async function locked(fn) {
    // Một số trình duyệt cũng chặn Web Locks khi tắt lưu trữ trang.
    try {
      if (env.navigator?.locks) return await env.navigator.locks.request(storageKey, fn)
    } catch (error) {
      if (error?.name !== 'SecurityError') throw error
    }
    return fn()
  }

  function read() {
    let session = memory
    try {
      const saved = JSON.parse(env.localStorage.getItem(storageKey))
      if (saved && (!session || saved.last >= session.last)) session = saved
    } catch { /* Lưu tạm khi trình duyệt chặn storage. */ }
    const age = Date.now() - session?.last
    if (typeof session?.id === 'string' && Array.isArray(session.pages)
      && Number.isFinite(session.last) && age >= 0 && age < timeout) return session
  }

  function save(session) {
    memory = session
    try { env.localStorage.setItem(storageKey, JSON.stringify(session)) } catch {}
  }

  function touch() {
    if (!active || Date.now() - lastTouch < 15000) return
    lastTouch = Date.now()
    void locked(() => {
      const session = read()
      if (session) save({ ...session, last: Date.now() })
    }).catch(() => {})
  }
  for (const event of ['pointerdown', 'keydown', 'scroll']) {
    env.addEventListener(event, touch, { passive: true, capture: true })
  }

  return async function track(page) {
    active = Boolean(page)
    if (!active) return
    const sessionId = await locked(() => {
      const session = read() || { id: env.crypto.randomUUID(), pages: [] }
      save({ ...session, last: Date.now() })
      if (!session.pages.includes(page)) return session.id
    })
    const key = `${sessionId}:${page}`
    if (!sessionId || pending.has(key)) return
    pending.add(key)
    try {
      await send({ sessionId, page })
      await locked(() => {
        const current = read()
        if (current?.id === sessionId && !current.pages.includes(page)) {
          save({ ...current, pages: [...current.pages, page] })
        }
      })
    } finally {
      pending.delete(key)
    }
  }
}
