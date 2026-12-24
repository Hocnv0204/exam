// PGlite tests độc lập cho 20261224000000_guest_tracks.sql (không mạng, chỉ dữ liệu giả).
// Chạy: PGLITE_MODULE=<...>/@electric-sql/pglite/dist/index.js node supabase/scripts/test-guest-tracks-db.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const modulePath = process.env.PGLITE_MODULE
if (!modulePath) {
  console.log('SKIP: set PGLITE_MODULE')
  process.exit(0)
}

const { PGlite } = await import(pathToFileURL(modulePath).href)
const db = new PGlite()
const t0 = performance.now()
const sql = file => readFileSync(new URL(`../migrations/${file}.sql`, import.meta.url), 'utf8')
const scalar = async (query, args = []) => Object.values((await db.query(query, args)).rows[0])[0]
const rowsOf = async (query, args = []) => (await db.query(query, args)).rows

const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100
const jsFold = text => String(text || '')
  .normalize('NFD')
  .toLowerCase()
  .replace(/đ/g, 'd')
  .replace(/[\u0300-\u036f]/g, '')
const jsTitleKey = text => jsFold(text).replace(/[^a-z0-9]+/g, ' ').trim()

// Chuẩn hóa chuỗi thời gian PostgreSQL/JS về epoch ms để so sánh độc lập format múi giờ.
function normalizeTime(value) {
  if (value == null) return value
  const ms = Date.parse(value)
  assert.ok(Number.isFinite(ms), `Invalid timestamp: ${value}`)
  return ms
}

function normalizeResultTimestamps(res) {
  if (!res || !Array.isArray(res.items)) return res
  return {
    ...res,
    items: res.items.map(it => {
      const copy = { ...it }
      if ('createdAt' in copy) copy.createdAt = normalizeTime(copy.createdAt)
      if ('submittedAt' in copy) copy.submittedAt = normalizeTime(copy.submittedAt)
      if (copy.learning && 'viewed' in copy.learning) {
        copy.learning = { ...copy.learning, viewed: normalizeTime(copy.learning.viewed) }
      }
      return copy
    }),
  }
}

// Oracle JS độc lập theo spec/016-guest-site-admin và contracts/guest-portal.md.
function oracleCatalog(state, admin) {
  const isChapterOpen = (container, ch, isTrack) => !ch.hidden && (!isTrack || container.visible)

  const duplicateKeys = new Set()
  const keyCount = new Map()
  for (const ex of state.exams) {
    const k = jsTitleKey(ex.title)
    keyCount.set(k, (keyCount.get(k) || 0) + 1)
  }
  for (const [k, n] of keyCount.entries()) {
    if (n > 1) duplicateKeys.add(k)
  }

  let unassignedDocuments = 0
  let emptyLessons = 0
  let emptyChapters = 0
  let emptyTracks = 0

  const projectContainer = (container, isTrack) => {
    const visibleChapters = state.chapters
      .filter(ch => ch.classId === container.id && (admin || isChapterOpen(container, ch, isTrack)))
      .sort((a, b) => a.order - b.order || cmpStr(a.id, b.id))

    let totalDocs = 0
    let totalExams = 0
    let totalUnassigned = 0
    let totalLiveDocs = 0
    let totalOpenExams = 0

    const chapters = visibleChapters.map(ch => {
      const chDocs = state.docs.filter(d => d.chapterId === ch.id)
      const chLessons = state.lessons
        .filter(l => l.chapterId === ch.id)
        .sort((a, b) => a.order - b.order || cmpStr(a.id, b.id))

      let chDocCount = chDocs.length
      let chLiveDocCount = chDocs.filter(d => d.live).length
      let chLoose = chDocs.filter(d => d.lessonId == null).length
      let chExamCount = 0
      let chOpenExamCount = 0

      const lessons = chLessons.map(l => {
        const lDocs = chDocs.filter(d => d.lessonId === l.id)
        const lExams = state.exams.filter(e => e.lessonId === l.id)
        const docN = lDocs.length
        const exN = lExams.length
        const liveDocN = lDocs.filter(d => d.live).length
        const openExN = lExams.filter(e => e.live).length
        chExamCount += exN
        chOpenExamCount += openExN
        if (!isTrack && docN + exN === 0) emptyLessons += 1
        return admin
          ? { id: l.id, name: l.title, order: l.order, counts: { documents: docN, exams: exN, liveDocuments: liveDocN, openExams: openExN } }
          : { id: l.id, name: l.title, order: l.order }
      })

      totalDocs += chDocCount
      totalExams += chExamCount
      totalUnassigned += chLoose
      totalLiveDocs += chLiveDocCount
      totalOpenExams += chOpenExamCount
      unassignedDocuments += chLoose
      if (!isTrack && chDocCount + chExamCount === 0) emptyChapters += 1

      const chObj = {
        id: ch.id,
        name: ch.title,
        order: ch.order,
        lessons,
        counts: admin
          ? { documents: chDocCount, exams: chExamCount, unassigned: chLoose, liveDocuments: chLiveDocCount, openExams: chOpenExamCount }
          : { documents: chLiveDocCount, exams: chOpenExamCount },
      }
      if (admin) chObj.hidden = ch.hidden
      return chObj
    })

    if (isTrack && totalDocs + totalExams === 0) emptyTracks += 1

    const counts = admin
      ? { documents: totalDocs, exams: totalExams, unassigned: totalUnassigned, liveDocuments: totalLiveDocs, openExams: totalOpenExams }
      : { documents: totalLiveDocs, exams: totalOpenExams }

    if (!isTrack) {
      return { id: container.id, grade: container.grade, subject: container.subject, chapters, counts }
    }
    const trObj = {
      id: container.id,
      code: container.code,
      name: container.name,
      fullName: container.fullName,
      order: container.order,
      chapters,
      counts,
    }
    if (admin) trObj.visible = container.visible
    return trObj
  }

  const classes = [...state.classes]
    .sort((a, b) => cmpStr(b.gradeBlock, a.gradeBlock))
    .map(c => projectContainer(c, false))

  const tracks = state.tracks
    .filter(t => admin || t.visible)
    .sort((a, b) => a.order - b.order || cmpStr(a.id, b.id))
    .map(t => projectContainer(t, true))

  const res = { classes, tracks }
  if (admin) {
    let duplicateExams = 0
    for (const ex of state.exams) {
      if (duplicateKeys.has(jsTitleKey(ex.title))) duplicateExams += 1
    }
    res.issues = { unassignedDocuments, emptyLessons, emptyChapters, emptyTracks, duplicateExams }
  }
  return res
}

function oraclePage(state, { resource, actor = null, admin = false, filter = {} }) {
  const page = Number(filter.page || 1)
  const limit = Number(filter.limit || 10)
  const term = jsFold(filter.q || '')
  const status = filter.status || ''

  const classMap = new Map(state.classes.map(c => [c.id, c]))
  const trackMap = new Map(state.tracks.map(t => [t.id, t]))
  const chapterMap = new Map(state.chapters.map(ch => [ch.id, ch]))
  const lessonMap = new Map(state.lessons.map(l => [l.id, l]))
  const profileMap = new Map(state.profiles.map(p => [p.id, p]))
  const examMap = new Map(state.exams.map(e => [e.id, e]))

  const branchAllowed = ch => {
    if (!ch) return false
    const cls = classMap.get(ch.classId)
    const tr = trackMap.get(ch.classId)
    if (!cls && !tr) return false
    if (filter.classId && ch.classId !== filter.classId) return false
    if (filter.grade && (!cls || String(cls.grade) !== String(filter.grade))) return false
    if (filter.chapterId && ch.id !== filter.chapterId) return false
    if (!admin && resource !== 'results') {
      if (ch.hidden) return false
      if (tr && !tr.visible) return false
    }
    return true
  }

  const baseFor = ch => {
    const cls = classMap.get(ch.classId)
    const tr = trackMap.get(ch.classId)
    return {
      classId: ch.classId,
      chapterId: ch.id,
      grade: tr ? null : cls.grade,
      subject: tr ? null : cls.subject,
      track: tr ? { code: tr.code, name: tr.name } : null,
    }
  }

  const examKeyCount = new Map()
  if (admin && resource === 'exams') {
    for (const e of state.exams) {
      const k = jsTitleKey(e.title)
      examKeyCount.set(k, (examKeyCount.get(k) || 0) + 1)
    }
  }

  let entries = []
  if (resource === 'documents') {
    for (const d of state.docs) {
      const ch = chapterMap.get(d.chapterId)
      if (!branchAllowed(ch)) continue
      if (!admin && !d.live) continue
      if (filter.unassigned === true || filter.unassigned === 'true') {
        if (d.lessonId != null) continue
      }
      const l = d.lessonId ? lessonMap.get(d.lessonId) : null
      const m = state.learning.find(x => x.actor === actor && x.documentId === d.id)
      const item = {
        ...baseFor(ch),
        id: d.id,
        title: d.title,
        kind: d.kind,
        lessonId: d.lessonId,
        learning: m ? { favorite: m.favorite, page: m.page, viewed: normalizeTime(m.viewedAt) } : null,
        sizeBytes: d.sizeBytes,
        downloads: d.downloads,
        createdAt: normalizeTime(d.createdAt),
        live: d.live,
      }
      if (admin) item.url = d.url
      entries.push({
        id: d.id,
        createdAt: normalizeTime(d.createdAt),
        popularity: d.downloads,
        live: d.live,
        lessonId: d.lessonId,
        attention: 0,
        title: d.title,
        searchable: [d.title, ch.title, l?.title].filter(x => x != null).join(' '),
        item,
      })
    }
  } else if (resource === 'exams') {
    const nowMs = Date.now()
    for (const h of state.exams) {
      const l = lessonMap.get(h.lessonId)
      const ch = l ? chapterMap.get(l.chapterId) : null
      if (!branchAllowed(ch)) continue
      if (!admin && !h.live) continue
      if ('practice' in filter && String(h.allowGuestPractice) !== String(filter.practice)) continue
      const isDup = admin && (examKeyCount.get(jsTitleKey(h.title)) || 0) > 1
      if ((filter.duplicate === true || filter.duplicate === 'true') && !isDup) continue

      const actorSubs = state.submissions.filter(s => s.homeworkId === h.id && s.studentId === actor && s.status === 'SUBMITTED')
      const actorAttempts = actorSubs.length
      const actorBest = actorSubs.length ? Math.max(...actorSubs.map(s => s.totalScore)) : null

      const guestSubs = admin
        ? state.submissions.filter(s => s.homeworkId === h.id && s.status === 'SUBMITTED' && profileMap.get(s.studentId)?.isGuest)
        : []
      const avg = guestSubs.length
        ? round2(guestSubs.reduce((sum, s) => sum + (s.maxScore ? 10 * s.totalScore / s.maxScore : 0), 0) / guestSubs.length)
        : null

      const item = {
        ...baseFor(ch),
        id: h.id,
        title: h.title,
        lessonId: l.id,
        live: h.live,
        allowGuestPractice: Boolean(h.allowGuestPractice && (admin || !h.deadline || Date.parse(h.deadline) > nowMs)),
        durationMinutes: h.durationMinutes,
        createdAt: normalizeTime(h.createdAt),
        maxAttempts: h.maxAttempts,
        questionCount: h.questionCount,
        attempts: actorAttempts,
        bestScore: actorBest,
      }
      if (admin) {
        item.attemptCount = guestSubs.length
        item.averageScore = avg
        item.duplicateTitle = isDup
      }
      entries.push({
        id: h.id,
        createdAt: normalizeTime(h.createdAt),
        popularity: admin ? guestSubs.length : 0,
        live: h.live,
        lessonId: l.id,
        attention: isDup ? 2 : (!h.live ? 1 : 0),
        title: h.title,
        searchable: [h.title, ch.title, l.title].filter(x => x != null).join(' '),
        item,
      })
    }
  } else if (resource === 'results') {
    for (const s of state.submissions) {
      const p = profileMap.get(s.studentId)
      const h = examMap.get(s.homeworkId)
      if (!p?.isGuest || s.status !== 'SUBMITTED' || !h) continue
      const l = lessonMap.get(h.lessonId)
      const ch = l ? chapterMap.get(l.chapterId) : null
      if (!branchAllowed(ch)) continue
      if (!admin && s.studentId !== actor) continue
      if (filter.homeworkId && h.id !== filter.homeworkId) continue
      const band = s.totalScore >= s.maxScore * 0.8 ? 'high' : (s.totalScore >= s.maxScore * 0.5 ? 'mid' : 'low')
      if (filter.scoreBand && filter.scoreBand !== band) continue

      const item = {
        ...baseFor(ch),
        id: s.id,
        submissionId: s.id,
        homeworkId: h.id,
        title: h.title,
        lessonId: l.id,
        score: s.totalScore,
        maxScore: s.maxScore,
        submittedAt: normalizeTime(s.submittedAt),
        correctCount: s.correctCount,
        wrongCount: s.wrongCount,
        studentName: p.fullName,
      }
      entries.push({
        id: s.id,
        createdAt: normalizeTime(s.submittedAt),
        popularity: 0,
        live: true,
        lessonId: l.id,
        attention: 0,
        title: h.title,
        searchable: [h.title, p.fullName, p.username].filter(x => x != null).join(' '),
        item,
      })
    }
  } else if (resource === 'accounts' && admin) {
    for (const p of state.profiles) {
      if (!p.isGuest) continue
      entries.push({
        id: p.id,
        createdAt: normalizeTime(p.createdAt),
        popularity: 0,
        live: !p.isLocked,
        lessonId: null,
        attention: 0,
        title: p.fullName,
        searchable: [p.fullName, p.username].filter(x => x != null).join(' '),
        item: { id: p.id, username: p.username, fullName: p.fullName, isLocked: p.isLocked },
      })
    }
  }

  const scoped = entries.filter(e => {
    if (!jsFold(e.searchable).includes(term)) return false
    if (filter.id && e.id !== filter.id) return false
    if (filter.lessonId && e.lessonId !== filter.lessonId) return false
    if (status === 'live') return e.live
    if (status === 'draft') return !e.live
    if (status === 'done') return e.item.attempts > 0
    if (status === 'todo') return e.item.attempts === 0
    return true
  })

  const filtered = scoped.filter(e => resource !== 'documents' || !filter.kind || e.item.kind === filter.kind)

  const sort = filter.sort || ''
  filtered.sort((a, b) => {
    if (sort === 'popular' || sort === 'attempts') {
      if (b.popularity !== a.popularity) return b.popularity - a.popularity
    } else if (sort === 'attention') {
      if (b.attention !== a.attention) return b.attention - a.attention
    } else if (sort === 'title') {
      const c = cmpStr(jsFold(a.title), jsFold(b.title))
      if (c !== 0) return c
    }
    if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt
    return cmpStr(a.id, b.id)
  })

  const start = (page - 1) * limit
  const res = {
    items: filtered.slice(start, start + limit).map(e => e.item),
    total: filtered.length,
    page,
    limit,
  }
  if (admin && resource === 'documents') {
    const facets = {}
    for (const e of scoped) {
      facets[e.item.kind] = (facets[e.item.kind] || 0) + 1
    }
    res.facets = facets
  }
  return res
}

function oracleTitleMatches(state, titles) {
  const chMap = new Map(state.chapters.map(c => [c.id, c]))
  const uniq = [...new Set(titles)]
  const out = []
  for (const title of uniq) {
    const k = jsTitleKey(title)
    if (!k) continue
    for (const d of state.docs) {
      if (jsTitleKey(d.title) === k) {
        const ch = chMap.get(d.chapterId)
        out.push({
          title,
          id: d.id,
          existingTitle: d.title,
          classId: ch.classId,
          chapterId: d.chapterId,
          lessonId: d.lessonId,
          downloads: d.downloads,
          createdAt: normalizeTime(d.createdAt),
          live: d.live,
        })
      }
    }
  }
  out.sort((a, b) => cmpStr(a.title, b.title) || (b.createdAt - a.createdAt) || cmpStr(a.id, b.id))
  return out
}

try {
  // 0. Dựng schema trước migration 20261224000000_guest_tracks.
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    ${sql('20260801000000_initial_schema').split('CREATE TABLE IF NOT EXISTS public.submission_answers')[0].replace(/^CREATE EXTENSION.*$/gim, '')}
    alter table classes add grade_block text, add public_listed boolean default true, add tuition_fee numeric;
    alter table profiles add is_locked boolean default false, add balance numeric not null default 0;
    alter table lessons add is_trial boolean default false;
    alter table homeworks add type text, add max_attempts int default 1, add max_violations int, add show_solutions boolean, add deadline timestamptz;
    ${sql('20260801000023_add_interactive_question_fields')}
    alter table submissions add status text, add duration_seconds_taken int, add is_late boolean, add is_trial boolean, add attempt_no int, add exam_session_id uuid;
    create table submission_answers(submission_id uuid, question_id uuid, given_answer jsonb, is_correct boolean, score_earned numeric, grading_status text, teacher_feedback text);
    create table student_classes(student_id uuid, class_id uuid, status text default 'ACTIVE');
    create table homework_targets(homework_id uuid, student_id uuid);
    create table exam_sessions(
      id uuid primary key default gen_random_uuid(),
      homework_id uuid,
      student_id uuid,
      session_token text,
      status text,
      attempt_no int,
      created_at timestamptz default clock_timestamp(),
      last_heartbeat_at timestamptz,
      draft_answers jsonb default '[]',
      auto_submit_state text,
      auto_submission_id uuid,
      submission_fingerprint text
    );
    create table exam_logs(id uuid primary key default gen_random_uuid(), session_id uuid, counted boolean);
  `)
  const dashboard = sql('20261111000000_exclude_locked_students_from_aggregates')
  const startFn = dashboard.indexOf('CREATE OR REPLACE FUNCTION public.fn_get_dashboard_financial_stats()')
  await db.exec(dashboard.slice(startFn, dashboard.indexOf('$$;', dashboard.indexOf('AS $$', startFn) + 5) + 3))
  for (const file of [
    '20261031000000_allow_late_exam_attempts',
    '20261113000000_exam_attempt_requests',
    '20261114000000_exam_attempt_notifications',
    '20261212000000_guest_portal',
    '20261212010000_guest_learning',
    '20261218000000_guest_dashboard',
  ]) {
    await db.exec(sql(file))
  }

  // Trạng thái JS độc lập đồng bộ với dữ liệu fixture đã nạp.
  const state = { classes: [], tracks: [], chapters: [], lessons: [], docs: [], exams: [], profiles: [], submissions: [], learning: [] }
  let tsCounter = 0
  const nextIso = () => new Date(Date.UTC(2026, 11, 1, 8, 0, ++tsCounter)).toISOString()

  const addProfile = async (username, fullName, isGuest, role = 'STUDENT', isLocked = false) => {
    const createdAt = nextIso()
    const id = await scalar(
      `with u as (insert into auth.users values(gen_random_uuid()) returning id)
       insert into profiles(id, username, full_name, role, is_guest, is_locked, created_at)
       select id, $1, $2, $3::user_role, $4, $5, $6::timestamptz from u returning id`,
      [username, fullName, role, isGuest, isLocked, createdAt]
    )
    state.profiles.push({ id, username, fullName, role, isGuest, isLocked, createdAt })
    return id
  }

  const addChapter = async (classId, title, order, hidden = false) => {
    const id = await scalar(
      'insert into chapters(class_id, title, order_index) values($1, $2, $3) returning id',
      [classId, title, order]
    )
    state.chapters.push({ id, classId, title, order, hidden })
    return id
  }

  const addLesson = async (chapterId, title, order) => {
    const id = await scalar(
      'insert into lessons(chapter_id, title, order_index) values($1, $2, $3) returning id',
      [chapterId, title, order]
    )
    state.lessons.push({ id, chapterId, title, order })
    return id
  }

  const addDoc = async ({ chapterId, lessonId = null, title, kind = 'THEORY', live = true, downloads = 0 }) => {
    const createdAt = nextIso()
    const url = `https://files.example/${crypto.randomUUID()}.pdf`
    const sizeBytes = 1024 + state.docs.length * 10
    const id = await scalar(
      `insert into guest_documents(chapter_id, lesson_id, title, kind, url, size_bytes, live, downloads, created_at)
       values($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz) returning id`,
      [chapterId, lessonId, title, kind, url, sizeBytes, live, downloads, createdAt]
    )
    state.docs.push({ id, chapterId, lessonId, title, kind, url, sizeBytes, live, downloads, createdAt })
    return id
  }

  const addExam = async ({
    lessonId, title, live = true, allowGuestPractice = false, durationMinutes = 45,
    maxAttempts = 3, deadline = null, questions = [{ type: 'MULTIPLE_CHOICE', prompt: `Câu mẫu ${tsCounter + 1}`, answer: 'A' }],
  }) => {
    const createdAt = nextIso()
    const id = await scalar(
      `insert into homeworks(lesson_id, title, type, pdf_path, duration_minutes, max_attempts, max_score, allow_guest_practice, deadline, created_at)
       values($1, $2, 'EXAM', '', $3, $4, 10, $5, $6::timestamptz, $7::timestamptz) returning id`,
      [lessonId, title, durationMinutes, maxAttempts, allowGuestPractice, deadline, createdAt]
    )
    if (live) {
      await db.query('update homeworks set is_published = true where id = $1', [id])
    }
    const qIds = []
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i]
      const qid = await scalar(
        `insert into questions(homework_id, question_number, question_type, prompt, points)
         values($1, $2, $3::question_type, $4, 10) returning id`,
        [id, i + 1, q.type, q.prompt]
      )
      if (q.type === 'MULTIPLE_CHOICE') {
        await db.query('insert into question_answers(question_id, mc_answer) values($1, $2)', [qid, q.answer])
      } else if (q.type === 'SHORT_ANSWER') {
        await db.query('insert into question_answers(question_id, sa_answer) values($1, $2)', [qid, q.answer])
      }
      qIds.push(qid)
    }
    state.exams.push({
      id, lessonId, title, live, allowGuestPractice, durationMinutes, maxAttempts, deadline, createdAt,
      questionCount: questions.length, qIds,
    })
    return { id, qIds }
  }

  const addSubmission = async ({ homeworkId, studentId, totalScore, maxScore = 10, status = 'SUBMITTED', correctCount = 1, wrongCount = 0 }) => {
    const submittedAt = nextIso()
    const id = await scalar(
      `insert into submissions(homework_id, student_id, total_score, max_score, correct_count, wrong_count, status, submitted_at)
       values($1, $2, $3, $4, $5, $6, $7, $8::timestamptz) returning id`,
      [homeworkId, studentId, totalScore, maxScore, correctCount, wrongCount, status, submittedAt]
    )
    state.submissions.push({ id, homeworkId, studentId, totalScore, maxScore, status, correctCount, wrongCount, submittedAt })
    return id
  }

  const addLearning = async ({ actor, documentId, favorite = false, page = 1 }) => {
    const viewedAt = nextIso()
    await db.query(
      'insert into guest_learning_items(actor, document_id, favorite, page, viewed_at) values($1, $2, $3, $4, $5::timestamptz)',
      [actor, documentId, favorite, page, viewedAt]
    )
    state.learning.push({ actor, documentId, favorite, page, viewedAt })
  }

  // Nạp 4 lớp cũ + lớp thật + người dùng.
  const classRows = await rowsOf("select id, grade_block from classes where is_guest_catalog order by grade_block desc")
  for (const row of classRows) {
    const [gStr, subject] = row.grade_block.split('-')
    state.classes.push({ id: row.id, gradeBlock: row.grade_block, grade: Number(gStr), subject })
  }
  const byBlock = Object.fromEntries(state.classes.map(c => [c.gradeBlock, c]))

  const guest1 = await addProfile('guest1', 'Nguyễn Văn Khách', true)
  const guest2 = await addProfile('guest2', 'Trần Thị B', true)
  const guestLocked = await addProfile('guest_locked', 'Khách Khóa', true, 'STUDENT', true)
  const student = await addProfile('student1', 'Học Sinh Chính Thức', false)
  const admin = await addProfile('admin1', 'Quản Trị Viên', false, 'ADMIN')

  const realClassId = await scalar("insert into classes(name) values('Lớp 12A1') returning id")
  await db.query('insert into student_classes values($1, $2)', [student, realClassId])
  const realChapterId = await scalar("insert into chapters(class_id, title, order_index) values($1, 'Chương thật 1', 1) returning id", [realClassId])
  const realLessonId = await scalar("insert into lessons(chapter_id, title, order_index) values($1, 'Bài thật 1', 1) returning id", [realChapterId])
  const realExamId = await scalar("insert into homeworks(lesson_id, title, type, pdf_path, is_published) values($1, 'Đề lớp thật', 'EXAM', '', true) returning id", [realLessonId])

  const chT12 = await addChapter(byBlock['12-Toán'].id, 'Hàm số 12', 1)
  const chH12 = await addChapter(byBlock['12-Hóa'].id, 'Ester – Lipid', 1)
  const chH12_2 = await addChapter(byBlock['12-Hóa'].id, 'Cacbohidrat', 2)
  const chT11 = await addChapter(byBlock['11-Toán'].id, 'Lượng giác 11', 1)
  const chH11 = await addChapter(byBlock['11-Hóa'].id, 'Cân bằng hóa học', 1)
  const chEmptyH11 = await addChapter(byBlock['11-Hóa'].id, 'Chương trống 11', 2)

  const lT12 = await addLesson(chT12, 'Bài 1: Cực trị', 1)
  const lH12_1 = await addLesson(chH12, 'Bài 1: Ester', 1)
  const lH12_2 = await addLesson(chH12, 'Bài 2: Lipid', 2)
  const lH12_2_1 = await addLesson(chH12_2, 'Bài 1: Glucozơ', 1)
  const lT11 = await addLesson(chT11, 'Bài 1: Góc lượng giác', 1)
  const lH11 = await addLesson(chH11, 'Bài 1: Tốc độ', 1)
  await addLesson(chH11, 'Bài trống 11', 2)

  const d1 = await addDoc({ chapterId: chH12, lessonId: lH12_1, title: 'Đề cương Ester – Lipid', kind: 'THEORY', live: true, downloads: 25 })
  const d2 = await addDoc({ chapterId: chH12, lessonId: lH12_2, title: 'Bài tập Xà phòng hóa', kind: 'EXERCISE', live: true, downloads: 12 })
  const d3 = await addDoc({ chapterId: chH12, lessonId: null, title: 'Tổng ôn Ester chưa gắn bài', kind: 'REVIEW', live: true, downloads: 4 })
  const d4 = await addDoc({ chapterId: chH12_2, lessonId: lH12_2_1, title: 'Nháp Glucozơ', kind: 'THEORY', live: false, downloads: 2 })
  const d5 = await addDoc({ chapterId: chT12, lessonId: lT12, title: 'Chuyên đề Cực trị hàm số', kind: 'THEORY', live: true, downloads: 18 })
  const d6 = await addDoc({ chapterId: chT12, lessonId: null, title: 'Đề ôn hàm số số 1', kind: 'REVIEW', live: true, downloads: 7 })
  const d7 = await addDoc({ chapterId: chT11, lessonId: lT11, title: 'Công thức Lượng giác', kind: 'THEORY', live: true, downloads: 9 })
  const d8 = await addDoc({ chapterId: chH11, lessonId: lH11, title: 'Chuyển dịch cân bằng', kind: 'EXERCISE', live: false, downloads: 0 })
  const d9 = await addDoc({ chapterId: chH11, lessonId: lH11, title: 'Ôn tập Cân bằng', kind: 'REVIEW', live: true, downloads: 15 })
  const d10 = await addDoc({ chapterId: chH12, lessonId: lH12_1, title: 'Bản nháp Ester nâng cao', kind: 'EXERCISE', live: false, downloads: 1 })

  await addLearning({ actor: guest1, documentId: d1, favorite: true, page: 7 })
  await addLearning({ actor: guest1, documentId: d5, favorite: false, page: 3 })
  await addLearning({ actor: guest2, documentId: d2, favorite: true, page: 12 })

  const ex1 = await addExam({
    lessonId: lH12_1, title: 'Đề thi số 1', live: true, allowGuestPractice: true, maxAttempts: 5,
    questions: [
      { type: 'MULTIPLE_CHOICE', prompt: 'Ester có mùi chuối chín?', answer: 'B' },
      { type: 'SHORT_ANSWER', prompt: 'Số đồng phân C4H8O2?', answer: 4 },
    ],
  })
  const ex2 = await addExam({
    lessonId: lT12, title: 'De thi so-1', live: true, allowGuestPractice: true,
    deadline: new Date(Date.now() - 86400000).toISOString(),
    questions: [{ type: 'MULTIPLE_CHOICE', prompt: 'Hàm bậc 3 có tối đa bao nhiêu cực trị?', answer: 'C' }],
  })
  const ex3 = await addExam({
    lessonId: lH12_2, title: 'Đề kiểm tra Lipid', live: false, allowGuestPractice: true,
    questions: [{ type: 'MULTIPLE_CHOICE', prompt: 'Chất béo là triester của?', answer: 'A' }],
  })
  const ex4 = await addExam({
    lessonId: lT11, title: 'Đề lượng giác 11', live: true, allowGuestPractice: false,
    questions: [{ type: 'MULTIPLE_CHOICE', prompt: 'Chu kỳ sin(x)?', answer: 'D' }],
  })
  const ex5 = await addExam({
    lessonId: lH11, title: 'Đề cân bằng 11', live: true, allowGuestPractice: true,
    questions: [{ type: 'MULTIPLE_CHOICE', prompt: 'Hằng số K phụ thuộc vào?', answer: 'A' }],
  })
  const ex6 = await addExam({
    lessonId: lH12_2_1, title: 'Đề nháp Cacbohidrat', live: false, allowGuestPractice: false,
    questions: [{ type: 'MULTIPLE_CHOICE', prompt: 'Glucozơ có vị ngọt?', answer: 'A' }],
  })

  await addSubmission({ homeworkId: ex1.id, studentId: guest1, totalScore: 9, maxScore: 10, correctCount: 2, wrongCount: 0 })
  await addSubmission({ homeworkId: ex4.id, studentId: guest1, totalScore: 3, maxScore: 10, correctCount: 0, wrongCount: 1 })
  await addSubmission({ homeworkId: ex5.id, studentId: guest1, totalScore: 5, maxScore: 10, status: 'DRAFT' })
  await addSubmission({ homeworkId: ex1.id, studentId: guest2, totalScore: 6, maxScore: 10, correctCount: 1, wrongCount: 1 })
  await addSubmission({ homeworkId: ex2.id, studentId: guestLocked, totalScore: 8, maxScore: 10, correctCount: 1, wrongCount: 0 })
  await addSubmission({ homeworkId: ex1.id, studentId: student, totalScore: 10, maxScore: 10, correctCount: 2, wrongCount: 0 })

  // =========================================================================
  // 1. TƯƠNG THÍCH: lưu guest_page trước migration, áp migration, đối chiếu.
  // =========================================================================
  const callPage = (resource, actor = null, isAdmin = false, filter = {}) =>
    scalar('select guest_page($1, $2, $3, $4::jsonb)', [resource, actor, isAdmin, JSON.stringify({ page: 1, limit: 10, ...filter })])

  const compatMatrix = [
    ['documents', null, false, { page: 1, limit: 5, sort: 'new' }],
    ['documents', null, false, { page: 2, limit: 5, sort: 'new' }],
    ['documents', null, false, { sort: 'popular' }],
    ['documents', null, false, { grade: '12', kind: 'THEORY' }],
    ['documents', null, false, { classId: byBlock['12-Hóa'].id, chapterId: chH12 }],
    ['documents', null, false, { lessonId: lH12_1, q: 'ester' }],
    ['documents', guest1, false, { sort: 'popular', limit: 20 }],
    ['documents', guest1, false, { grade: '11', q: 'can bang' }],
    ['documents', admin, true, { limit: 20 }],
    ['documents', admin, true, { status: 'live', sort: 'popular' }],
    ['documents', admin, true, { status: 'draft', kind: 'EXERCISE' }],
    ['exams', null, false, { page: 1, limit: 5 }],
    ['exams', null, false, { grade: '12', q: 'de thi' }],
    ['exams', null, false, { classId: byBlock['11-Toán'].id, chapterId: chT11, lessonId: lT11 }],
    ['exams', guest1, false, { limit: 20 }],
    ['exams', guest1, false, { status: 'done' }],
    ['exams', guest1, false, { status: 'todo' }],
    ['exams', admin, true, { limit: 20 }],
    ['exams', admin, true, { status: 'live' }],
    ['exams', admin, true, { status: 'draft', grade: '12' }],
    ['results', guest1, false, { page: 1, limit: 5 }],
    ['results', guest1, false, { scoreBand: 'high' }],
    ['results', guest1, false, { scoreBand: 'low', grade: '11' }],
    ['results', guest2, false, { scoreBand: 'mid', homeworkId: ex1.id }],
    ['results', admin, true, { page: 1, limit: 5 }],
    ['results', admin, true, { q: 'guest1' }],
    ['results', admin, true, { scoreBand: 'high', classId: byBlock['12-Hóa'].id }],
    ['accounts', admin, true, { page: 1, limit: 5 }],
    ['accounts', admin, true, { status: 'live', q: 'guest' }],
    ['accounts', admin, true, { status: 'draft' }],
  ]

  const beforeCompat = []
  for (const [resource, actor, isAdmin, filter] of compatMatrix) {
    beforeCompat.push(await callPage(resource, actor, isAdmin, filter))
  }

  // Áp migration mới.
  await db.exec(sql('20261224000000_guest_tracks'))

  for (let i = 0; i < compatMatrix.length; i++) {
    const [resource, actor, isAdmin, filter] = compatMatrix[i]
    const before = beforeCompat[i]
    const after = await callPage(resource, actor, isAdmin, filter)

    assert.equal(after.total, before.total)
    assert.equal(after.page, before.page)
    assert.equal(after.limit, before.limit)
    assert.equal(after.items.length, before.items.length)

    if (resource === 'documents' && isAdmin) {
      assert.ok(after.facets && typeof after.facets === 'object')
    } else {
      assert.equal(after.facets, undefined)
    }

    const strippedAfter = {
      items: after.items.map(item => {
        const copy = { ...item }
        if (resource !== 'accounts') {
          assert.equal(copy.track, null)
          delete copy.track
        } else {
          assert.equal('track' in copy, false)
        }
        if (resource === 'exams') {
          if (isAdmin) {
            assert.ok('attemptCount' in copy && 'averageScore' in copy && 'duplicateTitle' in copy)
            delete copy.attemptCount
            delete copy.averageScore
            delete copy.duplicateTitle
          } else {
            assert.equal('attemptCount' in copy, false)
            assert.equal('averageScore' in copy, false)
            assert.equal('duplicateTitle' in copy, false)
          }
        }
        return copy
      }),
      total: after.total,
      page: after.page,
      limit: after.limit,
    }
    assert.deepEqual(strippedAfter, before, `Compatibility mismatch at case #${i} (${resource})`)

    // Đối chiếu luôn với oracle JS độc lập.
    const expected = oraclePage(state, { resource, actor, admin: isAdmin, filter })
    assert.deepEqual(normalizeResultTimestamps(after), expected, `Oracle mismatch at compat #${i}`)
  }

  // =========================================================================
  // 2. SEED ĐÚNG BẢNG FR-002.
  // =========================================================================
  const publicCatalogSeed = await scalar('select guest_catalog(false)')
  assert.deepEqual(publicCatalogSeed.tracks, [])
  assert.equal(publicCatalogSeed.issues, undefined)

  const adminCatalogSeed = await scalar('select guest_catalog(true)')
  const expectedSeed = [
    {
      code: 'HSA', name: 'HSA', fullName: 'ĐGNL ĐH Quốc gia Hà Nội', order: 1,
      sections: [
        ['Toán học và xử lí số liệu', false],
        ['Văn học – Ngôn ngữ', true],
        ['Khoa học, chủ đề Hóa học', false],
        ['Tiếng Anh', true],
      ],
    },
    {
      code: 'TSA', name: 'TSA', fullName: 'Đánh giá tư duy ĐH Bách khoa Hà Nội', order: 2,
      sections: [
        ['Tư duy Toán học', false],
        ['Tư duy Đọc hiểu', true],
        ['Tư duy Khoa học, phần Hóa học', false],
      ],
    },
    {
      code: 'QDA', name: 'QDA', fullName: 'ĐGNL Bộ Quốc phòng', order: 3,
      sections: [
        ['Toán học và tư duy định lượng', false],
        ['Ngôn ngữ và tư duy định tính', true],
        ['Khoa học, chủ đề Hóa học', false],
        ['Tiếng Anh', true],
      ],
    },
    {
      code: 'VACT', name: 'V-ACT', fullName: 'ĐGNL ĐH Quốc gia TP.HCM', order: 4,
      sections: [
        ['Tiếng Việt', true],
        ['Tiếng Anh', true],
        ['Toán học', false],
        ['Tư duy khoa học, chủ đề Hóa học', false],
      ],
    },
    {
      code: 'BCA', name: 'Bộ Công an', fullName: 'ĐGNL Bộ Công an', order: 5,
      sections: [
        ['Ngữ văn', true],
        ['Toán', false],
        ['Lịch sử', true],
        ['Tiếng Anh', true],
        ['Môn tự chọn: Hóa học', false],
      ],
    },
  ]

  assert.equal(adminCatalogSeed.tracks.length, 5)
  for (let i = 0; i < expectedSeed.length; i++) {
    const exp = expectedSeed[i]
    const got = adminCatalogSeed.tracks[i]
    assert.equal(got.code, exp.code)
    assert.equal(got.name, exp.name)
    assert.equal(got.fullName, exp.fullName)
    assert.equal(got.order, exp.order)
    assert.equal(got.visible, false)
    assert.equal(got.chapters.length, exp.sections.length)

    state.tracks.push({ id: got.id, code: got.code, name: got.name, fullName: got.fullName, order: got.order, visible: false })
    for (let j = 0; j < exp.sections.length; j++) {
      const [secTitle, secHidden] = exp.sections[j]
      const ch = got.chapters[j]
      assert.equal(ch.name, secTitle)
      assert.equal(ch.order, j + 1)
      assert.equal(ch.hidden, secHidden)
      assert.equal(ch.lessons.length, 1)
      assert.equal(ch.lessons[0].name, 'Đề thi thử')
      assert.equal(ch.lessons[0].order, 1)
      state.chapters.push({ id: ch.id, classId: got.id, title: ch.name, order: ch.order, hidden: ch.hidden })
      state.lessons.push({ id: ch.lessons[0].id, chapterId: ch.id, title: ch.lessons[0].name, order: 1 })
    }
  }
  const trackClasses = await rowsOf("select grade_block, is_guest_catalog, public_listed from classes where grade_block like 'KT-%' order by grade_block")
  assert.deepEqual(trackClasses.map(r => r.grade_block), ['KT-BCA', 'KT-HSA', 'KT-QDA', 'KT-TSA', 'KT-VACT'])
  assert.ok(trackClasses.every(r => r.is_guest_catalog && !r.public_listed))

  // =========================================================================
  // 3. ẨN / HIỆN: kì thi ẩn, phần thi ẩn, chương lớp thường ẩn.
  // =========================================================================
  const trackOf = code => state.tracks.find(t => t.code === code)
  const hsa = trackOf('HSA')
  const tsa = trackOf('TSA')
  const hsaSec1 = state.chapters.find(c => c.classId === hsa.id && c.order === 1)
  const hsaTopic1 = state.lessons.find(l => l.chapterId === hsaSec1.id)
  const tsaSec1 = state.chapters.find(c => c.classId === tsa.id && c.order === 1)
  const tsaTopic1 = state.lessons.find(l => l.chapterId === tsaSec1.id)
  const tsaSec3 = state.chapters.find(c => c.classId === tsa.id && c.order === 3)
  const tsaTopic3 = state.lessons.find(l => l.chapterId === tsaSec3.id)

  // Cho TSA hiện (visible = true), còn HSA vẫn ẩn (visible = false).
  assert.equal(await scalar("select guest_set_visible('track', $1, true)", [tsa.id]), true)
  tsa.visible = true

  // Tạo nội dung đang ở trạng thái public (live = true) trước khi ẩn phần thi / chương.
  const docHsa = await addDoc({ chapterId: hsaSec1.id, lessonId: hsaTopic1.id, title: 'Tài liệu HSA Toán', kind: 'THEORY', live: true, downloads: 3 })
  const examHsa = await addExam({
    lessonId: hsaTopic1.id, title: 'Đề HSA 01', live: true, allowGuestPractice: true, maxAttempts: 5,
    questions: [{ type: 'MULTIPLE_CHOICE', prompt: 'HSA Câu 1?', answer: 'A' }],
  })
  await addLearning({ actor: guest1, documentId: docHsa, favorite: true, page: 4 })
  await addSubmission({ homeworkId: examHsa.id, studentId: guest1, totalScore: 8, maxScore: 10 })

  const docTsa = await addDoc({ chapterId: tsaSec1.id, lessonId: tsaTopic1.id, title: 'Tài liệu TSA Toán', kind: 'EXERCISE', live: true, downloads: 5 })
  const docTsaVisible = await addDoc({ chapterId: tsaSec3.id, lessonId: tsaTopic3.id, title: 'Tài liệu TSA Hóa hiện', kind: 'THEORY', live: true, downloads: 2 })
  const examTsa = await addExam({
    lessonId: tsaTopic1.id, title: 'Đề TSA 01', live: true, allowGuestPractice: true, maxAttempts: 5,
    questions: [{ type: 'MULTIPLE_CHOICE', prompt: 'TSA Câu 1?', answer: 'B' }],
  })
  await addLearning({ actor: guest1, documentId: docTsa, favorite: false, page: 9 })
  await addSubmission({ homeworkId: examTsa.id, studentId: guest1, totalScore: 7, maxScore: 10 })

  const docHoa = await addDoc({ chapterId: chH12_2, lessonId: lH12_2_1, title: 'Tài liệu Glucozơ ẩn chương', kind: 'THEORY', live: true, downloads: 6 })
  const examHoa = await addExam({
    lessonId: lH12_2_1, title: 'Đề Glucozơ ẩn chương', live: true, allowGuestPractice: true, maxAttempts: 5,
    questions: [{ type: 'MULTIPLE_CHOICE', prompt: 'Glucozơ công thức?', answer: 'C' }],
  })
  await addLearning({ actor: guest1, documentId: docHoa, favorite: true, page: 2 })
  await addSubmission({ homeworkId: examHoa.id, studentId: guest1, totalScore: 6, maxScore: 10 })

  // Kiểm tra preview vs download trên tài liệu đang hiện trước khi ẩn.
  assert.ok(await scalar('select guest_preview($1)', [docTsaVisible]))
  assert.equal(await scalar('select downloads from guest_documents where id = $1', [docTsaVisible]), 2)
  assert.ok(await scalar('select guest_download($1)', [docTsaVisible]))
  assert.equal(await scalar('select downloads from guest_documents where id = $1', [docTsaVisible]), 3)
  state.docs.find(d => d.id === docTsaVisible).downloads = 3

  // Mở phiên ACTIVE cho guest1 trên cả 3 đề (HSA tạm bật visible để init, rồi ẩn lại như admin ẩn giữa chừng).
  assert.equal(await scalar("select guest_set_visible('track', $1, true)", [hsa.id]), true)
  const tokHsa = 'tok-hsa-active'
  const tokTsa = 'tok-tsa-active'
  const tokHoa = 'tok-hoa-active'
  assert.equal((await scalar('select init_exam_attempt($1, $2, $3)', [examHsa.id, guest1, tokHsa])).success, true)
  assert.equal((await scalar('select init_exam_attempt($1, $2, $3)', [examTsa.id, guest1, tokTsa])).success, true)
  assert.equal((await scalar('select init_exam_attempt($1, $2, $3)', [examHoa.id, guest1, tokHoa])).success, true)

  // Thực hiện 3 kiểu ẩn: kì thi ẩn (HSA), phần thi ẩn (tsaSec1), chương lớp thường ẩn (chH12_2).
  assert.equal(await scalar("select guest_set_visible('track', $1, false)", [hsa.id]), true)
  assert.equal(await scalar("select guest_set_visible('chapter', $1, false)", [tsaSec1.id]), true)
  assert.equal(await scalar("select guest_set_visible('chapter', $1, false)", [chH12_2]), true)
  tsaSec1.hidden = true
  state.chapters.find(c => c.id === chH12_2).hidden = true

  const hiddenCases = [
    { label: 'kì thi ẩn (HSA)', classId: hsa.id, chapterId: hsaSec1.id, docId: docHsa, exam: examHsa, token: tokHsa, track: { code: 'HSA', name: 'HSA' }, beforeDownloads: 3 },
    { label: 'phần thi ẩn (TSA)', classId: tsa.id, chapterId: tsaSec1.id, docId: docTsa, exam: examTsa, token: tokTsa, track: { code: 'TSA', name: 'TSA' }, beforeDownloads: 5 },
    { label: 'chương lớp thường ẩn (12-Hóa)', classId: byBlock['12-Hóa'].id, chapterId: chH12_2, docId: docHoa, exam: examHoa, token: tokHoa, track: null, beforeDownloads: 6 },
  ]

  const catPublic = await scalar('select guest_catalog(false)')
  assert.equal(catPublic.tracks.some(t => t.id === hsa.id), false)
  const catTsa = catPublic.tracks.find(t => t.id === tsa.id)
  assert.ok(catTsa)
  assert.equal(catTsa.chapters.some(ch => ch.id === tsaSec1.id), false)
  assert.equal(catTsa.counts.documents, 1)
  const catHoa12 = catPublic.classes.find(c => c.id === byBlock['12-Hóa'].id)
  assert.equal(catHoa12.chapters.some(ch => ch.id === chH12_2), false)

  const readingPublic = await scalar('select guest_reading_list($1, 0, 50)', [guest1])
  for (const hc of hiddenCases) {
    // 1. guest_page cho khách
    assert.equal((await callPage('documents', guest1, false, { id: hc.docId })).total, 0, `${hc.label}: doc by id`)
    assert.equal((await callPage('documents', guest1, false, { chapterId: hc.chapterId })).total, 0, `${hc.label}: doc by chapter`)
    assert.equal((await callPage('exams', guest1, false, { id: hc.exam.id })).total, 0, `${hc.label}: exam by id`)
    assert.equal((await callPage('exams', guest1, false, { chapterId: hc.chapterId })).total, 0, `${hc.label}: exam by chapter`)
    // 2. guest_download, guest_preview, guest_reading_list, guest_practice_pool
    assert.equal(await scalar('select guest_download($1)', [hc.docId]), null, `${hc.label}: download`)
    assert.equal(await scalar('select downloads from guest_documents where id = $1', [hc.docId]), hc.beforeDownloads)
    assert.equal(await scalar('select guest_preview($1)', [hc.docId]), null, `${hc.label}: preview`)
    assert.equal(readingPublic.some(r => r.id === hc.docId), false, `${hc.label}: reading list`)
    assert.deepEqual(await scalar('select guest_practice_pool($1, null, null, null)', [hc.exam.id]), [], `${hc.label}: practice pool`)
    // 3. guest_exam_allowed cho khách không có phiên ACTIVE vs khách có phiên ACTIVE
    assert.equal(await scalar('select guest_exam_allowed($1, $2)', [hc.exam.id, guest2]), false, `${hc.label}: allowed no session`)
    assert.equal(await scalar('select guest_exam_allowed($1, $2)', [hc.exam.id, guest1]), true, `${hc.label}: allowed active session`)
    // 4. Lưu nháp + nộp bài khi đã ẩn
    assert.equal(await scalar('select update_exam_attempt($1, $2, $3, $4::jsonb)', [
      hc.exam.id, guest1, hc.token, JSON.stringify([{ questionId: hc.exam.qIds[0], answer: 'A' }]),
    ]), true)
    const subCommit = await scalar(
      "select commit_exam_submission($1, $2, $3, '[]'::jsonb, $4::jsonb, 10, 1, 0, 15)",
      [hc.exam.id, guest1, hc.token, JSON.stringify([{ question_id: hc.exam.qIds[0], is_correct: true, score_earned: 10 }])]
    )
    assert.equal(subCommit.already_submitted, false, `${hc.label}: commit active session`)
    state.submissions.push({
      id: subCommit.id, homeworkId: hc.exam.id, studentId: guest1, totalScore: 10, maxScore: 10,
      status: 'SUBMITTED', correctCount: 1, wrongCount: 0, submittedAt: subCommit.submitted_at,
    })
    // Sau khi nộp xong (không còn ACTIVE), lượt mới phải bị chặn.
    assert.equal(await scalar('select guest_exam_allowed($1, $2)', [hc.exam.id, guest1]), false, `${hc.label}: blocked after commit`)
    // 5. Kết quả cũ và vừa nộp vẫn nằm trong guest_page('results') của khách.
    const guestResults = await callPage('results', guest1, false, { homeworkId: hc.exam.id, limit: 20 })
    assert.equal(guestResults.total, 2, `${hc.label}: guest results preserved`)
    for (const rItem of guestResults.items) {
      assert.deepEqual(rItem.track, hc.track, `${hc.label}: track label preserved`)
    }
    // Khách đang lọc khối 11 hoặc 12 vẫn thấy bài của kì thi riêng; bài của lớp thường thì theo đúng khối.
    for (const grade of ['11', '12']) {
      const total = (await callPage('results', guest1, false, { homeworkId: hc.exam.id, grade, limit: 20 })).total
      assert.equal(total, hc.track || grade === '12' ? 2 : 0, `${hc.label}: results by grade ${grade}`)
    }
    // 6. Admin vẫn thấy hết.
    assert.equal((await callPage('documents', admin, true, { id: hc.docId })).total, 1, `${hc.label}: admin doc`)
    assert.equal((await callPage('exams', admin, true, { id: hc.exam.id })).total, 1, `${hc.label}: admin exam`)
    assert.equal((await callPage('results', admin, true, { homeworkId: hc.exam.id })).total, 2, `${hc.label}: admin results`)
  }

  // Hiện lại chương lớp thường chH12_2 và kiểm tra guest_reading_list phục hồi mục đã lưu.
  assert.equal(await scalar("select guest_set_visible('chapter', $1, true)", [chH12_2]), true)
  state.chapters.find(c => c.id === chH12_2).hidden = false
  const readingRestored = await scalar('select guest_reading_list($1, 0, 50)', [guest1])
  assert.ok(readingRestored.some(r => r.id === docHoa))
  assert.equal(readingRestored.some(r => r.id === docHsa), false)
  assert.equal(readingRestored.some(r => r.id === docTsa), false)

  // =========================================================================
  // 4. guest_update_documents: đổi bài/loại/ẩn, đổi chương gỡ bài, lỗi atomic, hoàn tác.
  // =========================================================================
  const docSnapshot = () => rowsOf('select id, chapter_id, lesson_id, kind, live from guest_documents order by id')
  const docU1 = await addDoc({ chapterId: chH12, lessonId: lH12_1, title: 'Batch 1', kind: 'THEORY', live: true })
  const docU2 = await addDoc({ chapterId: chH12, lessonId: lH12_1, title: 'Batch 2', kind: 'EXERCISE', live: true })
  const docU3 = await addDoc({ chapterId: chH12, lessonId: null, title: 'Batch 3', kind: 'REVIEW', live: false })
  const docU4 = await addDoc({ chapterId: chH12, lessonId: lH12_2, title: 'Batch 4', kind: 'THEORY', live: true })
  const docU5 = await addDoc({ chapterId: chT12, lessonId: lT12, title: 'Batch 5', kind: 'EXERCISE', live: true })

  const beforeBatchSnap = await docSnapshot()
  const batchRes = await scalar('select guest_update_documents($1::jsonb)', [JSON.stringify([
    { id: docU1, lessonId: lH12_2, kind: 'REVIEW', live: false },
    { id: docU2, chapterId: chH12_2 }, // đổi chương không gửi lessonId -> tự gỡ bài
    { id: docU3, chapterId: chT12, lessonId: lT12, kind: 'THEORY', live: true },
    { id: docU4, lessonId: null, live: false }, // gỡ bài trong cùng chương
    { id: docU5, fromChapterId: chT12, chapterId: hsaSec1.id, lessonId: hsaTopic1.id },
  ])])
  assert.equal(batchRes.updated, 5)
  assert.equal(batchRes.previous.length, 5)

  const checkDocRow = async (id, exp) => {
    const r = (await rowsOf('select chapter_id, lesson_id, kind, live from guest_documents where id = $1', [id]))[0]
    assert.deepEqual(r, exp)
  }
  await checkDocRow(docU1, { chapter_id: chH12, lesson_id: lH12_2, kind: 'REVIEW', live: false })
  await checkDocRow(docU2, { chapter_id: chH12_2, lesson_id: null, kind: 'EXERCISE', live: true })
  await checkDocRow(docU3, { chapter_id: chT12, lesson_id: lT12, kind: 'THEORY', live: true })
  await checkDocRow(docU4, { chapter_id: chH12, lesson_id: null, kind: 'THEORY', live: false })
  await checkDocRow(docU5, { chapter_id: hsaSec1.id, lesson_id: hsaTopic1.id, kind: 'EXERCISE', live: true })

  // Hoàn tác bằng previous.
  const undoRes = await scalar('select guest_update_documents($1::jsonb)', [JSON.stringify(batchRes.previous)])
  assert.equal(undoRes.updated, 5)
  assert.deepEqual(await docSnapshot(), beforeBatchSnap)

  // Các ca lỗi: toàn bộ giao dịch phải rollback, không đổi dòng nào.
  const badBatches = [
    // Bài sai chương (mục đầu hợp lệ, mục sau sai -> cả lô không đổi)
    [{ id: docU1, live: false }, { id: docU2, chapterId: chH12, lessonId: lT12 }],
    // Giữ nguyên chương nhưng gán bài của chương khác
    [{ id: docU1, lessonId: lT12 }],
    // Chương thuộc lớp thật
    [{ id: docU1, live: false }, { id: docU2, chapterId: realChapterId }],
    // ID không có
    [{ id: docU1, live: false }, { id: crypto.randomUUID(), live: false }],
    // ID trùng
    [{ id: docU1, live: false }, { id: docU1, live: true }],
    // fromChapterId cũ (sai chương hiện tại)
    [{ id: docU1, live: false }, { id: docU5, fromChapterId: chH12, live: false }],
    // 0 mục
    [],
    // 201 mục
    Array.from({ length: 201 }, () => ({ id: crypto.randomUUID(), live: false })),
  ]
  for (const items of badBatches) {
    await assert.rejects(scalar('select guest_update_documents($1::jsonb)', [JSON.stringify(items)]))
    assert.deepEqual(await docSnapshot(), beforeBatchSnap)
  }

  // =========================================================================
  // 5. guest_reorder: 3 loại, từ chối thiếu/thừa/trùng và lớp thật.
  // =========================================================================
  const hsaTopic2 = await addLesson(hsaSec1.id, 'Chuyên đề Phương trình', 2)

  // Track reorder
  const trackIdsOrig = state.tracks.map(t => t.id)
  const trackIdsRev = [...trackIdsOrig].reverse()
  assert.equal(await scalar("select guest_reorder('track', null, $1::uuid[])", [trackIdsRev]), true)
  trackIdsRev.forEach((id, idx) => { state.tracks.find(t => t.id === id).order = idx + 1 })
  assert.deepEqual((await scalar('select guest_catalog(true)')).tracks.map(t => t.id), trackIdsRev)

  // Chapter reorder (lớp thường & kì thi)
  const h12ChaptersRev = [chH12_2, chH12]
  assert.equal(await scalar("select guest_reorder('chapter', $1, $2::uuid[])", [byBlock['12-Hóa'].id, h12ChaptersRev]), true)
  h12ChaptersRev.forEach((id, idx) => { state.chapters.find(c => c.id === id).order = idx + 1 })
  assert.deepEqual(
    (await scalar('select guest_catalog(true)')).classes.find(c => c.id === byBlock['12-Hóa'].id).chapters.map(c => c.id),
    h12ChaptersRev
  )

  const hsaChaptersOrig = state.chapters.filter(c => c.classId === hsa.id).sort((a, b) => a.order - b.order).map(c => c.id)
  const hsaChaptersRev = [...hsaChaptersOrig].reverse()
  assert.equal(await scalar("select guest_reorder('chapter', $1, $2::uuid[])", [hsa.id, hsaChaptersRev]), true)
  hsaChaptersRev.forEach((id, idx) => { state.chapters.find(c => c.id === id).order = idx + 1 })
  assert.deepEqual(
    (await scalar('select guest_catalog(true)')).tracks.find(t => t.id === hsa.id).chapters.map(c => c.id),
    hsaChaptersRev
  )

  // Lesson reorder (lớp thường & kì thi)
  const h12LessonsRev = [lH12_2, lH12_1]
  assert.equal(await scalar("select guest_reorder('lesson', $1, $2::uuid[])", [chH12, h12LessonsRev]), true)
  h12LessonsRev.forEach((id, idx) => { state.lessons.find(l => l.id === id).order = idx + 1 })

  const hsaTopicsRev = [hsaTopic2, hsaTopic1.id]
  assert.equal(await scalar("select guest_reorder('lesson', $1, $2::uuid[])", [hsaSec1.id, hsaTopicsRev]), true)
  hsaTopicsRev.forEach((id, idx) => { state.lessons.find(l => l.id === id).order = idx + 1 })
  const catAfterReorder = await scalar('select guest_catalog(true)')
  assert.deepEqual(
    catAfterReorder.tracks.find(t => t.id === hsa.id).chapters.find(c => c.id === hsaSec1.id).lessons.map(l => l.id),
    hsaTopicsRev
  )

  // Từ chối thiếu / thừa / trùng / lớp thật / loại sai, giữ nguyên order_index.
  const orderSnap = async () => ({
    tracks: await rowsOf('select class_id, order_index from guest_tracks order by class_id'),
    chapters: await rowsOf('select id, order_index from chapters where class_id = any($1) order by id', [[byBlock['12-Hóa'].id, hsa.id]]),
    lessons: await rowsOf('select id, order_index from lessons where chapter_id = any($1) order by id', [[chH12, hsaSec1.id]]),
  })
  const beforeOrder = await orderSnap()
  const badReorders = [
    ['track', null, trackIdsRev.slice(1)], // thiếu
    ['track', null, [...trackIdsRev, crypto.randomUUID()]], // thừa
    ['track', null, [trackIdsRev[0], trackIdsRev[0], ...trackIdsRev.slice(2)]], // trùng
    ['chapter', byBlock['12-Hóa'].id, [chH12]], // thiếu
    ['chapter', byBlock['12-Hóa'].id, [chH12, chH12_2, chT12]], // thừa (chương lớp khác)
    ['chapter', byBlock['12-Hóa'].id, [chH12, chH12]], // trùng
    ['lesson', hsaSec1.id, [hsaTopic2]], // thiếu
    ['lesson', hsaSec1.id, [hsaTopic2, hsaTopic1.id, lH12_1]], // thừa
    ['lesson', hsaSec1.id, [hsaTopic2, hsaTopic2]], // trùng
    ['chapter', realClassId, [realChapterId]], // lớp thật
    ['lesson', realChapterId, [realLessonId]], // chương lớp thật
    ['invalid', null, []],
  ]
  for (const [type, parent, ids] of badReorders) {
    await assert.rejects(scalar('select guest_reorder($1, $2, $3::uuid[])', [type, parent, ids]))
    assert.deepEqual(await orderSnap(), beforeOrder)
  }

  // =========================================================================
  // 6. guest_save_track / guest_delete_track / guest_delete_section / guest_set_visible.
  // =========================================================================
  const accentedId = await scalar("select guest_save_track(null, 'Đánh Giá Hóa Học', 'Đánh giá chuyên sâu Hóa học')")
  const symId = await scalar("select guest_save_track(null, '---!!!---', 'Kì thi ký tự đặc biệt')")
  const singleCharId = await scalar("select guest_save_track(null, 'X', 'Một ký tự')")
  const samePrefix1 = await scalar("select guest_save_track(null, 'Kì thi Toán 12 A', '')")
  const samePrefix2 = await scalar("select guest_save_track(null, 'Kì thi Toán 12 B', '')")
  const hsaDotCodeId = await scalar("select guest_save_track(null, 'H.S.A', 'Trùng mã suy ra với HSA')")

  const customTracks = await rowsOf(
    'select class_id, code, name, full_name, visible from guest_tracks where class_id = any($1)',
    [[accentedId, symId, singleCharId, samePrefix1, samePrefix2, hsaDotCodeId]]
  )
  assert.equal(customTracks.length, 6)
  for (const ct of customTracks) {
    assert.match(ct.code, /^[A-Z0-9]{2,12}$/)
    assert.equal(ct.visible, false)
  }
  assert.equal(new Set(customTracks.map(t => t.code)).size, 6)

  // Trùng tên không phân biệt hoa thường / khoảng trắng đầu cuối / có dấu.
  for (const dupName of ['hsa', '  HsA ', 'đánh giá hóa học', 'bộ công an', 'kì thi toán 12 a']) {
    await assert.rejects(scalar('select guest_save_track(null, $1, $2)', [dupName, '']))
  }
  // Rỗng hoặc vượt giới hạn ký tự.
  await assert.rejects(scalar("select guest_save_track(null, '   ', '')"))
  await assert.rejects(scalar('select guest_save_track(null, $1, $2)', ['a'.repeat(41), '']))
  await assert.rejects(scalar('select guest_save_track(null, $1, $2)', ['Hợp lệ', 'a'.repeat(121)]))

  // Cập nhật tên giữ nguyên chính nó (khác hoa thường) được, đụng tên kì thi khác bị từ chối.
  assert.equal(await scalar("select guest_save_track($1, 'Kì Thi Toán 12 A', 'Tên đầy đủ mới')", [samePrefix1]), samePrefix1)
  await assert.rejects(scalar("select guest_save_track($1, 'tsa', '')", [samePrefix1]))

  // Xóa phần thi và kì thi: chặn khi còn nội dung kể cả bản nháp.
  const tmpSec = await scalar("insert into chapters(class_id, title, order_index) values($1, 'Phần nháp', 1) returning id", [accentedId])
  const tmpTopic = await scalar('select id from lessons where chapter_id = $1', [tmpSec])
  const tmpExtraTopic = await scalar("insert into lessons(chapter_id, title, order_index) values($1, 'Chủ đề phụ rỗng', 2) returning id", [tmpSec])
  assert.ok(tmpTopic && tmpExtraTopic)

  // Còn phần thi (dù rỗng) vẫn không xóa được kì thi.
  await assert.rejects(scalar('select guest_delete_track($1)', [accentedId]), /Protected system/)

  // Phần thi có tài liệu nháp -> không xóa được.
  const draftDocTmp = await scalar(
    "insert into guest_documents(chapter_id, lesson_id, title, kind, url, size_bytes, live) values($1, null, 'TL nháp', 'THEORY', $2, 100, false) returning id",
    [tmpSec, `https://files.example/${crypto.randomUUID()}.pdf`]
  )
  await assert.rejects(scalar('select guest_delete_section($1)', [tmpSec]), /Section not empty/)
  await db.query('delete from guest_documents where id = $1', [draftDocTmp])

  // Phần thi có đề nháp -> không xóa được.
  const draftExamTmp = await scalar(
    "insert into homeworks(lesson_id, title, type, pdf_path) values($1, 'Đề nháp', 'EXAM', '') returning id",
    [tmpTopic]
  )
  await assert.rejects(scalar('select guest_delete_section($1)', [tmpSec]), /Section not empty/)
  await db.query('delete from homeworks where id = $1', [draftExamTmp])

  // Phần thi chỉ còn các chủ đề rỗng -> xóa được; sau đó kì thi hết phần thi -> xóa được.
  assert.equal(await scalar('select guest_delete_section($1)', [tmpSec]), true)
  assert.equal(await scalar('select guest_delete_track($1)', [accentedId]), true)

  // Xóa các kì thi tạm khác để giữ state gọn (hoặc đưa vào state nếu giữ).
  for (const tid of [symId, singleCharId, samePrefix1, samePrefix2, hsaDotCodeId]) {
    assert.equal(await scalar('select guest_delete_track($1)', [tid]), true)
  }

  // 4 lớp cũ vẫn không sửa / xóa được qua cả SQL trực tiếp lẫn hàm mới.
  for (const c of state.classes) {
    await assert.rejects(db.query('delete from classes where id = $1', [c.id]), /Protected system/)
    await assert.rejects(db.query("update classes set name = 'Bị sửa' where id = $1", [c.id]), /Protected system/)
    assert.equal(await scalar('select guest_delete_track($1)', [c.id]), false)
    assert.equal(await scalar("select guest_save_track($1, 'Tên mới', '')", [c.id]), null)
    assert.equal(await scalar("select guest_set_visible('track', $1, false)", [c.id]), false)
  }
  assert.equal(await scalar('select guest_delete_section($1)', [chEmptyH11]), false)
  assert.equal(await scalar("select guest_set_visible('chapter', $1, false)", [realChapterId]), false)
  await assert.rejects(scalar("select guest_set_visible('other', $1, true)", [hsa.id]), /INVALID_TYPE/)

  // =========================================================================
  // 7. guest_catalog oracle JS + Thử thách ngày (p_grade) không lấy câu kì thi.
  // =========================================================================
  const adminCatActual = await scalar('select guest_catalog(true)')
  const adminCatExpected = oracleCatalog(state, true)
  assert.deepEqual(adminCatActual, adminCatExpected)

  const guestCatActual = await scalar('select guest_catalog(false)')
  const guestCatExpected = oracleCatalog(state, false)
  assert.deepEqual(guestCatActual, guestCatExpected)

  // Thử thách ngày: thêm kì thi hiện có tên bắt đầu bằng "12" và 6 câu hợp lệ luyện tập.
  const track12Id = await scalar("select guest_save_track(null, '12 Chuyên đề', 'Kì thi thử tên bắt đầu bằng 12')")
  assert.equal(await scalar("select guest_set_visible('track', $1, true)", [track12Id]), true)
  const tr12Sec = await scalar("insert into chapters(class_id, title, order_index) values($1, 'Phần 12', 1) returning id", [track12Id])
  const tr12Top = await scalar('select id from lessons where chapter_id = $1', [tr12Sec])
  state.tracks.push({ id: track12Id, code: await scalar('select code from guest_tracks where class_id = $1', [track12Id]), name: '12 Chuyên đề', fullName: 'Kì thi thử tên bắt đầu bằng 12', order: Math.max(...state.tracks.map(t => t.order)) + 1, visible: true })
  state.chapters.push({ id: tr12Sec, classId: track12Id, title: 'Phần 12', order: 1, hidden: false })
  state.lessons.push({ id: tr12Top, chapterId: tr12Sec, title: 'Đề thi thử', order: 1 })

  const trackQs = Array.from({ length: 6 }, (_, i) => ({
    type: 'SHORT_ANSWER', prompt: `Câu hỏi kì thi 12 độc lập #${i + 1}`, answer: i + 10,
  }))
  const trExam = await addExam({
    lessonId: tr12Top, title: 'Đề luyện kì thi 12', live: true, allowGuestPractice: true, questions: trackQs,
  })

  // Tạo đủ 5 câu hợp lệ trong lớp 12-Hóa (chương hiện) và 6 câu trong chương ẩn của 11-Toán.
  const h12DailyQs = Array.from({ length: 5 }, (_, i) => ({
    type: 'SHORT_ANSWER', prompt: `Thử thách ngày Hóa 12 câu #${i + 1}`, answer: i + 1,
  }))
  await addExam({
    lessonId: lH12_1, title: 'Đề ngân hàng ngày 12', live: true, allowGuestPractice: true, questions: h12DailyQs,
  })
  assert.equal(await scalar("select guest_set_visible('chapter', $1, false)", [chT11]), true)
  state.chapters.find(c => c.id === chT11).hidden = true
  const t11DailyQs = Array.from({ length: 6 }, (_, i) => ({
    type: 'SHORT_ANSWER', prompt: `Thử thách ngày Toán 11 ẩn #${i + 1}`, answer: i + 1,
  }))
  await addExam({
    lessonId: lT11, title: 'Đề ngày 11 trong chương ẩn', live: true, allowGuestPractice: true, questions: t11DailyQs,
  })

  const daily12 = await scalar("select guest_practice_pool(null, 12, (now() at time zone 'Asia/Ho_Chi_Minh')::date, null)")
  assert.equal(daily12.length, 5)
  assert.ok(daily12.every(q => !state.tracks.some(t => t.id === q.class_id) && q.homework_id !== trExam.id && (q.grade_block === '12-Hóa' || q.grade_block === '12-Toán')))

  // Chương ẩn của lớp 11 (chT11) bị loại; chỉ còn 1 câu hợp lệ ở chương hiện (chH11).
  const daily11 = await scalar("select guest_practice_pool(null, 11, (now() at time zone 'Asia/Ho_Chi_Minh')::date, null)")
  assert.equal(daily11.length, 1)
  assert.equal(daily11[0].homework_id, ex5.id)
  assert.ok(daily11.every(q => q.chapter_id !== chT11 && !state.tracks.some(t => t.id === q.class_id)))

  assert.equal(await scalar("select guest_set_visible('chapter', $1, false)", [chH11]), true)
  assert.deepEqual(await scalar("select guest_practice_pool(null, 11, (now() at time zone 'Asia/Ho_Chi_Minh')::date, null)"), [])
  assert.equal(await scalar("select guest_set_visible('chapter', $1, true)", [chH11]), true)

  // =========================================================================
  // 8. guest_title_key / guest_title_matches, lọc duplicate/practice/unassigned,
  //    sort attention/attempts/title, facets.
  // =========================================================================
  const keySamples = [
    'Đề 1.1', 'de 1-1', '  DE__1/1 ', 'Đề 11',
    'Hóa hữu cơ — Este & Lipit (2026)', 'ĐẶC BIỆT: Ăn mòn kim loại!',
    '   ___---   ', 'Ôn tập Chương I - II', 'on tap chuong i ii',
  ]
  for (const s of keySamples) {
    assert.equal(await scalar('select guest_title_key($1)', [s]), jsTitleKey(s), `guest_title_key mismatch: ${s}`)
  }
  assert.equal(await scalar("select guest_title_key('Đề 1.1')"), await scalar("select guest_title_key('de 1-1')"))
  assert.notEqual(await scalar("select guest_title_key('Đề 1.1')"), await scalar("select guest_title_key('Đề 11')"))

  const docDup1 = await addDoc({ chapterId: chH12, lessonId: lH12_1, title: 'Đề 1.1', kind: 'REVIEW', live: true, downloads: 11 })
  const docDup2 = await addDoc({ chapterId: tr12Sec, lessonId: tr12Top, title: 'DE 1-1', kind: 'REVIEW', live: false, downloads: 0 })
  const docNonDup = await addDoc({ chapterId: tr12Sec, lessonId: tr12Top, title: 'DE 1/1 (bản nháp)', kind: 'REVIEW', live: false, downloads: 0 })
  assert.ok(docDup1 && docDup2 && docNonDup)
  await addDoc({ chapterId: chH12, lessonId: lH12_1, title: 'Đề 1.1', kind: 'EXERCISE', live: false, downloads: 4 })

  const askTitles = ['de 1-1', 'Ancol không có', 'de cuong ester - lipid', 'Đề 11', '---!!!---', 'de 1-1']
  const matchesActual = (await scalar('select guest_title_matches($1::text[])', [askTitles])).map(m => ({
    ...m,
    createdAt: normalizeTime(m.createdAt),
  }))
  // Đề 1.1 -> match docDup1 & bản nháp Đề 1.1; 'de cuong ester - lipid' -> match d1; 'Đề 11', 'Ancol...', '---!!!---' -> không match.
  // So khớp theo nhóm title để độc lập locale sắp xếp chuỗi có dấu của từng hệ thống.
  const matchesExpected = oracleTitleMatches(state, askTitles)
  assert.equal(matchesActual.length, matchesExpected.length)
  assert.ok(matchesActual.length >= 3)
  const groupByTitle = list => {
    const map = new Map()
    for (const item of list) {
      if (!map.has(item.title)) map.set(item.title, [])
      map.get(item.title).push(item)
    }
    return map
  }
  const actualGroups = groupByTitle(matchesActual)
  const expectedGroups = groupByTitle(matchesExpected)
  assert.deepEqual([...actualGroups.keys()].sort(), [...expectedGroups.keys()].sort())
  for (const [k, expList] of expectedGroups.entries()) {
    assert.deepEqual(actualGroups.get(k), expList)
  }

  // Thêm 1 đề trùng tên ở kì thi để kiểm tra duplicate xuyên lớp/kì thi.
  await addExam({ lessonId: tr12Top, title: 'Đề Thi Số--1', live: false, allowGuestPractice: false })

  const pageOracleCases = [
    ['documents', admin, true, { unassigned: true, limit: 50 }],
    ['documents', admin, true, { unassigned: 'true', kind: 'REVIEW', limit: 50 }],
    ['documents', admin, true, { classId: byBlock['12-Hóa'].id, kind: 'THEORY', limit: 50 }],
    ['documents', admin, true, { q: 'khong tim thay gi het', limit: 50 }],
    ['documents', admin, true, { sort: 'title', limit: 50 }],
    ['documents', guest1, false, { sort: 'title', limit: 50 }],
    ['exams', admin, true, { duplicate: true, limit: 50 }],
    ['exams', admin, true, { practice: 'true', limit: 50 }],
    ['exams', admin, true, { practice: 'false', limit: 50 }],
    ['exams', admin, true, { sort: 'attention', limit: 50 }],
    ['exams', admin, true, { sort: 'attempts', limit: 50 }],
    ['exams', admin, true, { sort: 'title', limit: 50 }],
    ['exams', admin, true, { classId: track12Id, limit: 50 }],
    ['results', guest1, false, { classId: hsa.id, limit: 50 }],
  ]
  for (let i = 0; i < pageOracleCases.length; i++) {
    const [resource, actor, isAdmin, filter] = pageOracleCases[i]
    const actual = await callPage(resource, actor, isAdmin, filter)
    const expected = oraclePage(state, { resource, actor, admin: isAdmin, filter })
    assert.deepEqual(normalizeResultTimestamps(actual), expected, `Page oracle mismatch at #${i}: ${JSON.stringify(filter)}`)
  }
  // Kiểm tra facets bỏ qua kind nhưng vẫn áp dụng các lọc khác.
  const theoryOnly = await callPage('documents', admin, true, { classId: byBlock['12-Hóa'].id, kind: 'THEORY', limit: 50 })
  assert.ok(theoryOnly.items.every(it => it.kind === 'THEORY'))
  assert.ok((theoryOnly.facets.EXERCISE || 0) > 0 && (theoryOnly.facets.REVIEW || 0) > 0)
  assert.equal(theoryOnly.facets.THEORY, theoryOnly.total)
  const emptyDocs = await callPage('documents', admin, true, { q: 'khong_co_tai_lieu_nao', limit: 50 })
  assert.deepEqual(emptyDocs.facets, {})

  // =========================================================================
  // 9. QUYỀN: mọi hàm mới & guest_tracks bị từ chối với anon/authenticated;
  //    guest_hidden không đặt được cho chương lớp thật.
  // =========================================================================
  const newFunctions = [
    'guard_guest_chapter()',
    'guest_default_topic()',
    'guard_catalog_identity()',
    'guest_open_chapter(uuid)',
    'guest_exam_allowed(uuid,uuid)',
    'guest_title_key(text)',
    'guest_catalog(boolean)',
    'guest_page(text,uuid,boolean,jsonb)',
    'guest_download(uuid)',
    'guest_preview(uuid)',
    'guest_reading_list(uuid,integer,integer)',
    'guest_practice_pool(uuid,integer,date,uuid[])',
    'guest_update_documents(jsonb)',
    'guest_title_matches(text[])',
    'guest_reorder(text,uuid,uuid[])',
    'guest_set_visible(text,uuid,boolean)',
    'guest_save_track(uuid,text,text)',
    'guest_delete_track(uuid)',
    'guest_delete_section(uuid)',
  ]
  for (const fn of newFunctions) {
    assert.equal(await scalar(`select has_function_privilege('public', $1, 'execute')`, [fn]), false, `public execute on ${fn}`)
    assert.equal(await scalar(`select has_function_privilege('anon', $1, 'execute')`, [fn]), false, `anon execute on ${fn}`)
    assert.equal(await scalar(`select has_function_privilege('authenticated', $1, 'execute')`, [fn]), false, `auth execute on ${fn}`)
    assert.equal(await scalar(`select has_function_privilege('service_role', $1, 'execute')`, [fn]), true, `service_role execute on ${fn}`)
  }

  for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
    for (const role of ['public', 'anon', 'authenticated']) {
      assert.equal(await scalar(`select has_table_privilege($1, 'public.guest_tracks', $2)`, [role, priv]), false)
    }
  }

  for (const role of ['anon', 'authenticated']) {
    await db.exec(`set role ${role}`)
    try {
      await assert.rejects(db.query('select * from public.guest_tracks'), /permission denied/)
      await assert.rejects(db.query("insert into public.guest_tracks(class_id, code, name) values($1, 'XX', 'XX')", [realClassId]), /permission denied/)
      await assert.rejects(db.query('select guest_open_chapter($1)', [hsaSec1.id]), /permission denied/)
      await assert.rejects(db.query('select guest_exam_allowed($1, $2)', [examHsa.id, guest1]), /permission denied/)
      await assert.rejects(db.query("select guest_title_key('abc')"), /permission denied/)
      await assert.rejects(db.query('select guest_catalog(false)'), /permission denied/)
      await assert.rejects(db.query("select guest_page('documents', null, false, '{}'::jsonb)"), /permission denied/)
      await assert.rejects(db.query('select guest_download($1)', [docTsaVisible]), /permission denied/)
      await assert.rejects(db.query('select guest_preview($1)', [docTsaVisible]), /permission denied/)
      await assert.rejects(db.query('select guest_reading_list($1, 0, 10)', [guest1]), /permission denied/)
      await assert.rejects(db.query('select guest_practice_pool($1, null, null, null)', [ex1.id]), /permission denied/)
      await assert.rejects(db.query("select guest_update_documents('[]'::jsonb)"), /permission denied/)
      await assert.rejects(db.query("select guest_title_matches(array['a'])"), /permission denied/)
      await assert.rejects(db.query("select guest_reorder('track', null, array[]::uuid[])"), /permission denied/)
      await assert.rejects(db.query("select guest_set_visible('track', $1, true)", [hsa.id]), /permission denied/)
      await assert.rejects(db.query("select guest_save_track(null, 'Hack', '')"), /permission denied/)
      await assert.rejects(db.query('select guest_delete_track($1)', [hsa.id]), /permission denied/)
      await assert.rejects(db.query('select guest_delete_section($1)', [hsaSec1.id]), /permission denied/)
    } finally {
      await db.exec('reset role')
    }
  }

  // guest_hidden không đặt được cho chương lớp thật.
  await assert.rejects(
    db.query("insert into chapters(class_id, title, order_index, guest_hidden) values($1, 'Chương thật ẩn', 2, true)", [realClassId]),
    /Guest chapters only/
  )
  await assert.rejects(
    db.query('update chapters set guest_hidden = true where id = $1', [realChapterId]),
    /Guest chapters only/
  )
  await assert.rejects(
    db.query('update chapters set class_id = $1 where id = $2', [realClassId, tsaSec1.id]),
    /Guest chapters only|Cannot move guest chapter/
  )
  assert.equal(await scalar("select guest_set_visible('chapter', $1, false)", [realChapterId]), false)
  assert.equal(await scalar('select guest_hidden from chapters where id = $1', [realChapterId]), false)
  assert.ok(realExamId)

  // =========================================================================
  // 10. HIỆU NĂNG: 1.000 tài liệu + 300 đề, mỗi lệnh dưới 3 giây, tổng < 30 giây.
  // =========================================================================
  const beforePerfDocs = state.docs.length
  const beforePerfExams = state.exams.length

  const perfDocs = await rowsOf(
    `insert into guest_documents(chapter_id, lesson_id, title, kind, url, size_bytes, live, downloads)
     select
       case when i % 2 = 0 then $1::uuid else $2::uuid end,
       case when i % 5 = 0 then null when i % 2 = 0 then $3::uuid else $4::uuid end,
       'Tài liệu hiệu năng số ' || i,
       (array['THEORY','EXERCISE','REVIEW'])[1 + (i % 3)],
       'https://files.example/perf-' || i || '.pdf',
       2048 + i,
       (i % 4 <> 0),
       i % 50
     from generate_series(1, 1000) i
     returning id`,
    [chH12, tr12Sec, lH12_1, tr12Top]
  )

  // Kiểm tra biên tối đa 200 mục cho guest_update_documents + hoàn tác.
  const batch200 = perfDocs.slice(0, 200).map(r => ({ id: r.id, kind: 'REVIEW', live: false }))
  const res200 = await scalar('select guest_update_documents($1::jsonb)', [JSON.stringify(batch200)])
  assert.equal(res200.updated, 200)
  const undo200 = await scalar('select guest_update_documents($1::jsonb)', [JSON.stringify(res200.previous)])
  assert.equal(undo200.updated, 200)

  const perfExams = await rowsOf(
    `insert into homeworks(lesson_id, title, type, pdf_path, duration_minutes, max_attempts, max_score, allow_guest_practice)
     select
       case when i % 2 = 0 then $1::uuid else $2::uuid end,
       'Đề hiệu năng ' || (case when i <= 20 then 'trùng ' || (i % 5) else 'riêng ' || i end),
       'EXAM', '', 45, 3, 10, (i % 2 = 0)
     from generate_series(1, 300) i
     returning id`,
    [lH12_1, tr12Top]
  )
  const allPerfExamIds = perfExams.map(r => r.id)
  const pubPerfExamIds = allPerfExamIds.filter((_, idx) => idx % 5 !== 0)
  await db.query('update homeworks set is_published = true where id = any($1::uuid[])', [pubPerfExamIds])
  const perfQuestions = await rowsOf(
    `insert into questions(homework_id, question_number, question_type, prompt, points)
     select id, 1, 'MULTIPLE_CHOICE', 'Câu hỏi hiệu năng ' || id, 10
     from unnest($1::uuid[]) id
     returning id`,
    [allPerfExamIds]
  )
  await db.query(
    "insert into question_answers(question_id, mc_answer) select id, 'A' from unnest($1::uuid[]) id",
    [perfQuestions.map(q => q.id)]
  )
  await db.query(
    "insert into submissions(homework_id, student_id, total_score, max_score, correct_count, wrong_count, status) select id, $2::uuid, 8, 10, 1, 0, 'SUBMITTED' from unnest($1::uuid[]) id",
    [allPerfExamIds, guest1]
  )

  const perfTitles = [
    ...Array.from({ length: 100 }, (_, i) => `tai lieu hieu nang so ${i + 1}`),
    ...Array.from({ length: 100 }, (_, i) => `khong ton tai ${i + 1}`),
  ]

  const measure = async (label, fn) => {
    const s = performance.now()
    const res = await fn()
    const ms = performance.now() - s
    assert.ok(ms < 3000, `${label} took ${ms.toFixed(1)}ms (>= 3000ms)`)
    return { res, ms }
  }

  const p1 = await measure('guest_page(documents, admin, title)', () => callPage('documents', admin, true, { page: 1, limit: 50, sort: 'title' }))
  const p2 = await measure('guest_page(documents, guest, q)', () => callPage('documents', guest1, false, { page: 1, limit: 20, sort: 'popular', q: 'tai lieu hieu nang' }))
  const p3 = await measure('guest_page(exams, admin, attention)', () => callPage('exams', admin, true, { page: 1, limit: 50, sort: 'attention' }))
  const p4 = await measure('guest_page(exams, admin, attempts)', () => callPage('exams', admin, true, { page: 1, limit: 50, sort: 'attempts' }))
  const p5 = await measure('guest_page(exams, guest, new)', () => callPage('exams', guest1, false, { page: 1, limit: 20, sort: 'new' }))
  const p6 = await measure('guest_catalog(true)', () => scalar('select guest_catalog(true)'))
  const p7 = await measure('guest_catalog(false)', () => scalar('select guest_catalog(false)'))
  const p8 = await measure('guest_title_matches(200)', () => scalar('select guest_title_matches($1::text[])', [perfTitles]))

  assert.equal(p1.res.total, beforePerfDocs + 1000)
  assert.equal(p3.res.total, beforePerfExams + 300)
  assert.equal(p8.res.length, 100)
  const totalCatDocs = [...p6.res.classes, ...p6.res.tracks].reduce((sum, x) => sum + x.counts.documents, 0)
  const totalCatExams = [...p6.res.classes, ...p6.res.tracks].reduce((sum, x) => sum + x.counts.exams, 0)
  assert.equal(totalCatDocs, beforePerfDocs + 1000)
  assert.equal(totalCatExams, beforePerfExams + 300)

  const totalMs = performance.now() - t0
  assert.ok(totalMs < 30000, `Total suite took ${totalMs.toFixed(1)}ms (>= 30000ms)`)
  console.log(
    `Guest tracks DB checks passed in ${totalMs.toFixed(0)}ms ` +
    `(perf max: ${Math.max(p1.ms, p2.ms, p3.ms, p4.ms, p5.ms, p6.ms, p7.ms, p8.ms).toFixed(1)}ms)`
  )
} catch (err) {
  console.error(err.message, err.detail, err.where, err.position, err.query?.slice(Number(err.position) - 90, Number(err.position) + 90))
  process.exitCode = 1
} finally {
  await db.close()
}
