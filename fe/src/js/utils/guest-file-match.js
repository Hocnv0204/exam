// Đoán vị trí tài liệu PDF từ tên tệp, dựa trên danh mục guestList('catalog').

const DEFAULT_KIND = 'EXERCISE'
const PERIOD_TOKENS = {
  'giua-i': ['giua', 'ki', 'i'],
  'giua-ii': ['giua', 'ki', 'ii'],
  'cuoi-i': ['cuoi', 'ki', 'i'],
  'cuoi-ii': ['cuoi', 'ki', 'ii']
}
const COMPACT_PERIODS = {
  gki: 'giua-i',
  ghki: 'giua-i',
  gkii: 'giua-ii',
  ghkii: 'giua-ii',
  cki: 'cuoi-i',
  chki: 'cuoi-i',
  ckii: 'cuoi-ii',
  chkii: 'cuoi-ii'
}
const SUBJECT_TOKENS = ['toan', 'hoa']
// Tên chương chung chung dễ trùng với loại tài liệu hoặc mục ôn tập, để trống an toàn hơn đoán sai
const GENERIC_CHAPTERS = new Set(['review', 'hsg', 'ngan hang'])

function normalizeText(text) {
  let s = String(text ?? '')
  s = s.replace(/[đĐ]/g, 'd')
  s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  // Tách camelCase trước khi hạ chữ: DaoHam -> Dao Ham, HTTPServer -> HTTP Server
  s = s.replace(/([a-z])([A-Z])/g, '$1 $2')
  s = s.replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
  // Tách ở ranh giới chữ/số: Toan12 -> Toan 12, H11 -> H 11
  s = s.replace(/([A-Za-z])([0-9])/g, '$1 $2')
  s = s.replace(/([0-9])([A-Za-z])/g, '$1 $2')
  return s
}

function tokenize(text) {
  const s = normalizeText(text).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  return s ? s.split(' ') : []
}

export function titleKey(text) {
  return tokenize(text).join(' ')
}

function readableTitle(fileName) {
  if (typeof fileName !== 'string') return ''
  let title = fileName.trim().replace(/\.pdf$/i, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
  if (title.length > 120) title = title.slice(0, 120).trim()
  return title
}

function findSeq(tokens, seq) {
  if (!seq.length || seq.length > tokens.length) return -1
  outer: for (let i = 0; i + seq.length <= tokens.length; i++) {
    for (let j = 0; j < seq.length; j++) {
      if (tokens[i + j] !== seq[j]) continue outer
    }
    return i
  }
  return -1
}

function hasSeq(tokens, seq) {
  return findSeq(tokens, seq) !== -1
}

function hasToken(tokens, token) {
  return tokens.includes(token)
}

function setKey(list) {
  return list.join(' ')
}

function periodCode(value) {
  if (value === '1' || value === 'i') return 'i'
  if (value === '2' || value === 'ii') return 'ii'
  return null
}

function detectPeriods(tokens) {
  const found = new Set()
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (COMPACT_PERIODS[token]) found.add(COMPACT_PERIODS[token])
    if (token === 'gk' || token === 'ghk' || token === 'ck' || token === 'chk') {
      const kind = token === 'ck' || token === 'chk' ? 'cuoi' : 'giua'
      const roman = periodCode(tokens[i + 1])
      if (roman) found.add(`${kind}-${roman}`)
    }
    if (token === 'giua' || token === 'cuoi') {
      let pos = i + 1
      if (tokens[pos] === 'hoc') pos++
      if (tokens[pos] !== 'ki') continue
      const roman = periodCode(tokens[pos + 1])
      if (roman) found.add(`${token}-${roman}`)
    }
  }
  return found
}

function chapterInfo(chapter) {
  const raw = typeof chapter?.name === 'string' ? chapter.name : ''
  const full = tokenize(raw)
  const prefixRaw = raw.split(/[.,:;!?()\/\-–—]+/)[0] || ''
  const prefix = tokenize(prefixRaw)
  const variants = [full]
  if (prefix.length && setKey(prefix) !== setKey(full)) variants.push(prefix)
  return { chapter, variants, full }
}

function longestChapterCandidates(tokens, chapters) {
  const scores = new Map()
  for (const chapter of chapters) {
    if (!chapter) continue
    const { variants } = chapterInfo(chapter)
    for (const variant of variants) {
      if (variant.length && hasSeq(tokens, variant)) {
        const score = variant.length
        if (score > (scores.get(chapter) || 0)) scores.set(chapter, score)
      }
    }
  }
  if (!scores.size) return { chapter: null, ambiguous: false }
  const max = Math.max(...scores.values())
  const best = [...scores.entries()].filter(([, score]) => score === max).map(([chapter]) => chapter)
  return { chapter: best.length === 1 ? best[0] : null, ambiguous: best.length > 1 }
}

function findClass(tokens, classes) {
  const infos = classes.map(c => ({
    item: c,
    subjects: tokenize(c?.subject),
    grade: tokenize(c?.grade)
  })).filter(info => info.subjects.length && info.grade.length)
  const matched = new Map()
  for (let i = 0; i < tokens.length; i++) {
    for (const info of infos) {
      const subj = info.subjects
      if (tokens.slice(i, i + subj.length).join(' ') !== setKey(subj)) continue
      let pos = i + subj.length
      if (tokens[pos] === 'hoc') pos++
      if (tokens.slice(pos, pos + info.grade.length).join(' ') === setKey(info.grade)) {
        matched.set(info.item.id ?? info.item, info.item)
      }
    }
    // Dạng viết tắt T12, H11 (bỏ qua khi dính sau số, ví dụ mã đề 004H12AGK)
    if (tokens[i].length === 1 && tokens[i + 1] && !/^\d+$/.test(tokens[i - 1] || '')) {
      for (const info of infos) {
        if (info.subjects[0][0] !== tokens[i] || info.grade[0] !== tokens[i + 1]) continue
        matched.set(info.item.id ?? info.item, info.item)
      }
    }
  }
  return matched.size === 1 ? [...matched.values()][0] : null
}

function findTrack(tokens, tracks) {
  const matched = new Map()
  for (const track of tracks) {
    if (!track) continue
    const keys = []
    for (const raw of [track.code, track.name]) {
      const seq = tokenize(raw)
      if (seq.length && !keys.some(key => setKey(key) === setKey(seq))) keys.push(seq)
    }
    if (keys.some(seq => hasSeq(tokens, seq))) matched.set(track.id ?? track, track)
  }
  if (matched.size === 1) return { track: [...matched.values()][0], ambiguous: false }
  return { track: null, ambiguous: matched.size > 1 }
}

function isGenericChapter(chapter) {
  const key = setKey(tokenize(chapter?.name))
  return GENERIC_CHAPTERS.has(key) || key.startsWith('on tap ')
}

function matchClassChapter(tokens, chapters) {
  const periods = detectPeriods(tokens)
  if (periods.size > 1) return null
  const scores = new Map()
  for (const chapter of chapters) {
    if (!chapter || isGenericChapter(chapter)) continue
    const { variants } = chapterInfo(chapter)
    for (const variant of variants) {
      if (variant.length && hasSeq(tokens, variant)) {
        const score = variant.length
        if (score > (scores.get(chapter) || 0)) scores.set(chapter, score)
      }
    }
  }
  if (periods.size === 1) {
    const targetKey = setKey(PERIOD_TOKENS[[...periods][0]])
    const target = chapters.find(ch => ch && setKey(tokenize(ch.name)) === targetKey)
    if (target) {
      const score = targetKey.split(' ').length
      if (score > (scores.get(target) || 0)) scores.set(target, score)
    }
  }
  if (!scores.size) return null
  const max = Math.max(...scores.values())
  const best = [...scores.entries()].filter(([, score]) => score === max).map(([chapter]) => chapter)
  return best.length === 1 ? best[0] : null
}

function matchTrackChapter(tokens, chapters) {
  const nameMatch = longestChapterCandidates(tokens, chapters)
  const subjects = SUBJECT_TOKENS.filter(subject => hasToken(tokens, subject))
  let subjectMatch = null
  let subjectAmbiguous = false
  if (subjects.length) {
    const candidates = chapters.filter(ch => {
      if (!ch) return false
      const fullTokens = tokenize(ch.name)
      return subjects.some(subject => fullTokens.includes(subject))
    })
    if (candidates.length === 1) subjectMatch = candidates[0]
    else if (candidates.length > 1) subjectAmbiguous = true
  }
  if (nameMatch.chapter && subjectMatch && nameMatch.chapter !== subjectMatch) return null
  if (nameMatch.chapter) return nameMatch.chapter
  if (nameMatch.ambiguous) return null
  if (subjectMatch) return subjectMatch
  if (subjectAmbiguous) return null
  return chapters.length === 1 ? chapters[0] : null
}

function hasBaiTap(tokens) {
  return hasSeq(tokens, ['bai', 'tap']) || hasToken(tokens, 'bt')
}

function hasTheory(tokens) {
  return hasToken(tokens, 'lt') || hasSeq(tokens, ['ly', 'thuyet'])
}

function hasDeMarker(tokens) {
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] !== 'de') continue
    if (i === 0 || i === tokens.length - 1 || /^\d+$/.test(tokens[i + 1] || '')) return true
    if (['thi', 'so', 'on', 'trac', 'kiem', 'dap'].includes(tokens[i + 1])) return true
  }
  return false
}

function detectKind(tokens) {
  if (hasBaiTap(tokens)) return 'EXERCISE'
  if (hasTheory(tokens)) return 'THEORY'
  const periods = detectPeriods(tokens)
  if (
    periods.size ||
    hasSeq(tokens, ['de', 'thi']) ||
    hasSeq(tokens, ['thi', 'thu']) ||
    hasSeq(tokens, ['kiem', 'tra']) ||
    hasSeq(tokens, ['on', 'tap']) ||
    hasSeq(tokens, ['giua', 'ki']) ||
    hasSeq(tokens, ['cuoi', 'ki']) ||
    hasToken(tokens, 'gk') ||
    hasToken(tokens, 'ck') ||
    hasToken(tokens, 'ghk') ||
    hasToken(tokens, 'chk') ||
    hasDeMarker(tokens)
  ) return 'REVIEW'
  if (hasToken(tokens, 'tn')) return 'EXERCISE'
  return DEFAULT_KIND
}

function sortedLessons(chapter) {
  const raw = Array.isArray(chapter?.lessons) ? chapter.lessons : []
  return raw.map((lesson, index) => ({ lesson, index }))
    .sort((a, b) => {
      const ao = Number.isFinite(a.lesson?.order) ? a.lesson.order : a.index
      const bo = Number.isFinite(b.lesson?.order) ? b.lesson.order : b.index
      return ao - bo
    })
    .map(entry => entry.lesson)
    .filter(Boolean)
}

function matchLesson(tokens, chapter, isTrack) {
  const lessons = sortedLessons(chapter)
  if (!lessons.length) return null
  const infos = lessons.map(lesson => ({ lesson, tokens: tokenize(lesson.name) }))
    .filter(info => info.tokens.length)

  // Kì thi: "De ..." ứng với chủ đề "Đề thi thử" nếu có
  const deLesson = isTrack && hasToken(tokens, 'de')
    ? infos.filter(info => setKey(info.tokens) === 'de thi thu')
    : []
  const candidates = new Set()

  if (deLesson.length === 1) candidates.add(deLesson[0].lesson)
  else if (deLesson.length > 1) return null

  // "Bai N" lấy bài thứ N theo thứ tự trong chương
  let baiPos = -1
  let baiNumber = null
  let baiConflict = false
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] !== 'bai' || !/^\d+$/.test(tokens[i + 1] || '')) continue
    const n = Number(tokens[i + 1])
    if (/^\d+$/.test(tokens[i + 2] || '')) { baiConflict = true; continue }
    if (baiNumber !== null && baiNumber !== n) baiConflict = true
    baiNumber = n
    baiPos = i
  }
  if (baiConflict && baiNumber !== null) return null
  if (baiNumber !== null && baiNumber >= 1 && baiNumber <= lessons.length) {
    candidates.add(lessons[baiNumber - 1])
  }

  // Khớp tên bài; nếu có "Bài N" thì chỉ xét phần sau mốc đó
  const search = baiPos !== -1 ? tokens.slice(baiPos + 2) : tokens
  const caChuong = hasSeq(tokens, ['ca', 'chuong'])
  const hasLessonCaChuong = infos.some(info => setKey(info.tokens) === 'ca chuong')
  if (!caChuong || hasLessonCaChuong) {
    const matched = infos.filter(info => hasSeq(search, info.tokens))
    if (matched.length === 1) candidates.add(matched[0].lesson)
    else if (matched.length > 1) return candidates.size === 1 ? [...candidates][0] : null
  }

  return candidates.size === 1 ? [...candidates][0] : null
}

export function matchPdf(fileName, catalog) {
  const title = readableTitle(fileName)
  const tokens = tokenize(title)
  const classes = Array.isArray(catalog?.classes) ? catalog.classes : []
  const tracks = Array.isArray(catalog?.tracks) ? catalog.tracks : []

  const result = {
    title,
    classId: null,
    chapterId: null,
    lessonId: null,
    kind: detectKind(tokens),
    status: 'needs-chapter'
  }

  const trackHit = findTrack(tokens, tracks)
  if (trackHit.ambiguous) return result
  let owner = null
  let isTrack = false
  if (trackHit.track) {
    owner = trackHit.track
    isTrack = true
  } else {
    owner = findClass(tokens, classes)
  }
  if (!owner) return result

  result.classId = owner.id ?? null
  const chapters = Array.isArray(owner.chapters) ? owner.chapters : []
  const chapter = isTrack ? matchTrackChapter(tokens, chapters) : matchClassChapter(tokens, chapters)
  if (chapter) {
    result.chapterId = chapter.id ?? null
    const lesson = matchLesson(tokens, chapter, isTrack)
    result.lessonId = lesson?.id ?? null
  }
  if (result.classId && result.chapterId) result.status = 'ready'
  return result
}
