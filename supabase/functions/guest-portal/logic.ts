export function uuid(value: unknown) {
  return typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
}

export function pdfKey(url: unknown, domain: string) {
  const prefix = domain.replace(/\/+$/, '') + '/'
  if (!domain || typeof url !== 'string' || !url.startsWith(prefix)) return null
  const key = url.slice(prefix.length)
  return /^\d{13}_[\da-f_]{36}\.pdf$/i.test(key) ? key : null
}

export const EXPORT_LIMIT = 5000

export function pageFilters(params: URLSearchParams, admin = false) {
  const page = Number(params.get('page') || 1)
  const limit = Number(params.get('limit') || 10)
  if (!Number.isInteger(page) || page < 1 || page > 100000 || ![5, 10, 20, ...(admin ? [50] : [])].includes(limit)) return null
  const filters: Record<string, string | number> = { page, limit }
  for (const key of ['classId', 'lessonId', 'chapterId', 'homeworkId', 'id', ...(admin ? ['studentId'] : [])]) {
    const id = params.get(key)
    if (id && !uuid(id)) return null
    if (id) filters[key] = id
  }
  for (const [key, values] of Object.entries({
    grade: ['11', '12'], kind: ['THEORY', 'EXERCISE', 'REVIEW'], sort: ['new', 'popular', 'title', ...(admin ? ['attempts', 'attention', 'active', 'submissions'] : [])],
    status: ['live', 'draft', 'done', 'todo', ...(admin ? ['active', 'never', 'locked'] : [])], scoreBand: ['low', 'mid', 'high'],
    ...(admin && { unassigned: ['true'], duplicate: ['true'], practice: ['true', 'false'],
      period: ['today', '7d', '30d', 'all'], scoreBin: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] }),
  })) {
    const value = params.get(key)
    if (value && !values.includes(value)) return null
    if (value) filters[key] = value
  }
  filters.q = (params.get('q') || '').trim().slice(0, 150)
  return filters
}

const kinds = ['THEORY', 'EXERCISE', 'REVIEW']
const has = (o: object, key: string) => Object.hasOwn(o, key)

// Chỉ giữ khóa cho phép; một mục sai là từ chối cả lô.
export function documentPatches(input: unknown) {
  if (!Array.isArray(input) || !input.length || input.length > 200) return null
  const items: Record<string, unknown>[] = []
  for (const it of input) {
    if (!it || typeof it !== 'object' || !uuid(it.id)) return null
    for (const key of ['chapterId', 'fromChapterId']) if (it[key] !== undefined && !uuid(it[key])) return null
    if (it.lessonId !== undefined && it.lessonId !== null && !uuid(it.lessonId)) return null
    if (it.kind !== undefined && !kinds.includes(it.kind)) return null
    if (it.live !== undefined && typeof it.live !== 'boolean') return null
    const keys = ['chapterId', 'lessonId', 'kind', 'live'].filter(key => has(it, key) && it[key] !== undefined)
    if (!keys.length) return null
    items.push(Object.fromEntries(['id', 'fromChapterId', ...keys]
      .filter(key => it[key] !== undefined).map(key => [key, it[key]])))
  }
  return new Set(items.map(it => String(it.id).toLowerCase())).size === items.length ? items : null
}

export function titleList(input: unknown) {
  return Array.isArray(input) && input.length > 0 && input.length <= 200
    && input.every(t => typeof t === 'string' && t.trim() && t.length <= 200) ? input as string[] : null
}

export function orderedIds(input: unknown) {
  return Array.isArray(input) && input.length > 0 && input.length <= 500 && input.every(uuid) ? input as string[] : null
}

export function copyItems(input: unknown) {
  if (!Array.isArray(input) || !input.length || input.length > 20) return null
  const items = input.map(it => ({ homeworkId: it?.homeworkId, lessonId: it?.lessonId,
    title: typeof it?.title === 'string' ? it.title.trim() : '' }))
  return items.every(it => uuid(it.homeworkId) && uuid(it.lessonId) && it.title && it.title.length <= 120) ? items : null
}
