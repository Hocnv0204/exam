export function uuid(value: unknown) {
  return typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
}

export function pdfKey(url: unknown, domain: string) {
  const prefix = domain.replace(/\/+$/, '') + '/'
  if (!domain || typeof url !== 'string' || !url.startsWith(prefix)) return null
  const key = url.slice(prefix.length)
  return /^\d{13}_[\da-f_]{36}\.pdf$/i.test(key) ? key : null
}

export function pageFilters(params: URLSearchParams) {
  const page = Number(params.get('page') || 1)
  const limit = Number(params.get('limit') || 10)
  if (!Number.isInteger(page) || page < 1 || page > 100000 || ![5, 10, 20].includes(limit)) return null
  const filters: Record<string, string | number> = { page, limit }
  for (const key of ['classId', 'lessonId', 'chapterId', 'homeworkId', 'id']) {
    const id = params.get(key)
    if (id && !uuid(id)) return null
    if (id) filters[key] = id
  }
  for (const [key, values] of Object.entries({
    grade: ['11', '12'], kind: ['THEORY', 'EXERCISE', 'REVIEW'], sort: ['new', 'popular'],
    status: ['live', 'draft', 'done', 'todo'], scoreBand: ['low', 'mid', 'high'],
  })) {
    const value = params.get(key)
    if (value && !values.includes(value)) return null
    if (value) filters[key] = value
  }
  filters.q = (params.get('q') || '').trim().slice(0, 150)
  return filters
}
