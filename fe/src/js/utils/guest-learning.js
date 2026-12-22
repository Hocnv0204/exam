import { api } from '../api.js'

const key = 'edu-guest-learning-v1'
export const todayVN = (ms = Date.now()) => new Date(ms + 7 * 3600000).toISOString().slice(0, 10)

export function progress(results, today = todayVN(), dailyDays = []) {
  const days = [...new Set([...dailyDays,...results.filter(r => r.daily).map(r => r.date)])].sort().reverse()
  let run = 0, best = 0, streak = 0
  const day = d => Date.parse(d) / 86400000
  days.forEach((d, i) => {
    run = day(days[i-1]) - day(d) === 1 ? run + 1 : 1
    best = Math.max(best, run)
    if (run === i+1 && day(today)-day(days[0]) <= 1) streak = run
  })
  const topics = new Map()
  const latest = new Map()
  for (const result of results) {
    for (const q of result.questions) {
      const topic = topics.get(q.lessonId) || { ...q, right:0, count:0 }
      topic.count++
      if (q.correct) topic.right++
      topics.set(q.lessonId,topic)
      if (!latest.has(q.id)) latest.set(q.id,q)
    }
  }
  const wrong = new Map()
  for (const q of latest.values()) {
    if (q.correct) continue
    const group = wrong.get(q.homeworkId) || { ...q, ids:[] }
    group.ids.push(q.id)
    wrong.set(q.homeworkId,group)
  }
  return {
    streak, best, done:days.includes(today), wrong:[...wrong.values()],
    topics:[...topics.values()].sort((a,b) => a.right/a.count-b.right/b.count)
  }
}

export function learningStore(member, active) {
  let docs = [], results = [], days = []
  let queue = Promise.resolve()
  const pages = { documents:1, results:1 }
  const more = { documents:false, results:false }
  function restore() {
    try {
      const saved = JSON.parse(localStorage.getItem(key))
      days = Array.isArray(saved?.days) ? saved.days : []
      docs = Array.isArray(saved?.docs) ? saved.docs : []
      results = Array.isArray(saved?.results) ? saved.results : []
    } catch { docs = []; results = [] }
  }
  if (!member) restore()
  function persist() {
    localStorage.setItem(key, JSON.stringify({ docs, days, results: results.slice(0,200) }))
  }
  async function load(kind) {
    if (!member || !active()) return
    const response = await api.guestList('learning', { kindOfData:kind, page:pages[kind], limit:20 }, { silent:true })
    if (!active()) return
    if (response.days) days = response.days
    const list = kind === 'documents' ? docs : results
    for (const row of response.items) if (!list.some(x=>x.id===row.id)) list.push(row)
    more[kind] = !!response.more
    pages[kind]++
  }
  function save(item, patch) {
    const task = queue.then(async () => {
      if (!active()) return
      if (member) await api.guestAction('save-learning', { documentId:item.id, ...patch }, { silent:true })
      else restore()
      if (!active()) return
      const row = { ...(member && item.learning),...docs.find(d=>d.id===item.id),id:item.id,title:item.title,...patch }
      if (patch.viewed || patch.page) row.viewed = new Date().toISOString()
      docs = [row,...docs.filter(d=>d.id!==row.id)]
      if (!member) persist()
    })
    queue = task.catch(()=>{})
    return task
  }
  return {
    load, more, save,
    progress: () => progress(results, todayVN(), days),
    document(item) {
      return docs.find(d=>d.id===item.id) || (member ? item.learning : null)
    },
    get docs() { return docs },
    get results() { return results },
    record({ feedback, firstToday, ...summary }) {
      if (!member) restore()
      if (summary.daily && (member ? !firstToday : days.includes(summary.date))) return
      if (summary.daily) days.push(summary.date)
      results.unshift(summary)
      if (!member) persist()
    },
    clear() {
      if (member) return
      localStorage.removeItem(key)
      docs = []; results = []; days = []
    }
  }
}

// Địa chỉ trang luyện tập. `from` giữ nơi để quay lại.
export function practiceHash({ mode, grade, homeworkId, ids }, from = 'exams') {
  const query = new URLSearchParams(mode === 'daily' ? { mode, grade } : { homeworkId })
  if (ids?.length) query.set('ids', ids.join(','))
  query.set('from', from)
  return `#guest-practice?${query}`
}

export function readPractice(params) {
  const from = params.get('from') === 'library' ? 'library' : 'exams'
  const homeworkId = params.get('homeworkId')
  const ids = params.get('ids')?.split(',').filter(Boolean)
  const options = params.get('mode') === 'daily' ? { mode: 'daily', grade: params.get('grade') === '11' ? 11 : 12 }
    : homeworkId ? { mode: 'exam', homeworkId, ...(ids?.length && { ids }) } : null
  return { options, from }
}
