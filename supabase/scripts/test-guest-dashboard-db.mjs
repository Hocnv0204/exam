// PGlite tests for 20261218000000_guest_dashboard.sql (no network, fixture data only).
// Run: PGLITE_MODULE=<...>/@electric-sql/pglite/dist/index.js node supabase/scripts/test-guest-dashboard-db.mjs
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
const sql = file => readFileSync(new URL(`../migrations/${file}.sql`, import.meta.url), 'utf8')
const scalar = async (query, args = []) => Object.values((await db.query(query, args)).rows[0])[0]

try {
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
  const start = dashboard.indexOf('CREATE OR REPLACE FUNCTION public.fn_get_dashboard_financial_stats()')
  await db.exec(dashboard.slice(start, dashboard.indexOf('$$;', dashboard.indexOf('AS $$', start) + 5) + 3))
  for (const file of [
    '20261031000000_allow_late_exam_attempts',
    '20261113000000_exam_attempt_requests',
    '20261114000000_exam_attempt_notifications',
    '20261212000000_guest_portal',
    '20261212010000_guest_learning',
  ]) {
    await db.exec(sql(file))
  }

  const profile = async (name, guest, role = 'STUDENT', locked = false) => scalar(
    `with u as (insert into auth.users values(gen_random_uuid()) returning id)
     insert into profiles(id, username, full_name, role, is_guest, is_locked)
     select id, $1, $1, $2::user_role, $3, $4 from u returning id`,
    [name, role, guest, locked]
  )
  const guest1 = await profile('guest1', true)
  const guestLocked = await profile('guest_locked', true, 'STUDENT', true)
  const student = await profile('student1', false)
  const admin = await profile('admin1', false, 'ADMIN')

  const catalog12 = await scalar("select id from classes where grade_block='12-Hóa'")
  const realClass = await scalar("insert into classes(name) values('Lớp 12A1') returning id")
  await db.query('insert into student_classes values($1, $2)', [student, realClass])

  const makeBranch = async (classId, suffix) => {
    const chapter = await scalar("insert into chapters(class_id, title) values($1, $2) returning id", [classId, `Ch ${suffix}`])
    const lesson = await scalar("insert into lessons(chapter_id, title) values($1, $2) returning id", [chapter, `Bài ${suffix}`])
    const exam = await scalar("insert into homeworks(lesson_id, title, type, pdf_path, max_attempts) values($1, $2, 'EXAM', '', 5) returning id", [lesson, `Đề ${suffix}`])
    const question = await scalar("insert into questions(homework_id, question_number, question_type, prompt) values($1, 1, 'MULTIPLE_CHOICE', 'A?') returning id", [exam])
    await db.query("insert into question_answers(question_id, mc_answer) values($1, 'A')", [question])
    return { chapter, lesson, exam, question }
  }

  const gBranch = await makeBranch(catalog12, 'Khách 1')
  const rBranch = await makeBranch(realClass, 'Lớp thật')
  await db.query('update homeworks set is_published=true where id=any($1)', [[gBranch.exam, rBranch.exam]])
  const rPracticeHw = await scalar(
    "insert into homeworks(lesson_id, title, type, pdf_path, is_published) values($1, 'Luyện lớp thật', 'PRACTICE', '', true) returning id",
    [rBranch.lesson]
  )

  const makeDoc = (title, downloads = 0) => scalar(
    `insert into guest_documents(chapter_id, lesson_id, title, kind, url, size_bytes, downloads)
     values($1, $2, $3, 'THEORY', $4, 1024, $5) returning id`,
    [gBranch.chapter, gBranch.lesson, title, `https://files.example/${crypto.randomUUID()}.pdf`, downloads]
  )

  // Pre-migration legacy download counters and historical guest exam submission.
  const docLegacyA = await makeDoc('Tài liệu A', 7)
  const docLegacyB = await makeDoc('Tài liệu B', 5)
  const vnTodayStart = await scalar("select date_trunc('day', now() at time zone 'Asia/Ho_Chi_Minh') at time zone 'Asia/Ho_Chi_Minh'")
  await db.query(
    `insert into submissions(homework_id, student_id, total_score, max_score, correct_count, wrong_count, status, submitted_at)
     values($1, $2, 10, 10, 1, 0, 'SUBMITTED', $3::timestamptz - interval '2 days')`,
    [gBranch.exam, guest1, vnTodayStart]
  )

  // Apply migration twice to confirm idempotency and single legacy snapshot.
  const migrationSql = sql('20261218000000_guest_dashboard')
  await db.exec(migrationSql)
  await db.exec(migrationSql)

  const analytics = period => scalar('select guest_analytics($1)', [period])
  const recordVisit = (sid, page, key = 'a'.repeat(64)) => scalar('select guest_record_visit($1, $2, $3)', [sid, page, key])
  const recordEvent = (kind, eventId, docId = null) => scalar('select guest_record_event($1, $2, $3)', [kind, eventId, docId])

  const initialAll = await analytics('all')
  assert.equal(initialAll.legacyDownloads, 12)
  assert.equal(initialAll.totals.submissions, 1)
  assert.equal(initialAll.totals.guestAccounts, 2)
  assert.equal((await analytics('7d')).legacyDownloads, undefined)
  assert.equal((await analytics('today')).totals.submissions, 0)

  // 1. Spec baseline: 1 guest account activity -> each new metric = 1 despite page hops, F5, retries, resume.
  const s1 = crypto.randomUUID()
  assert.equal(await recordVisit(s1, 'intro'), true)
  assert.equal(await recordVisit(s1, 'library'), true)
  assert.equal(await recordVisit(s1, 'intro'), true)
  assert.equal(await recordVisit(s1, 'exams'), true)

  assert.ok(await scalar('select guest_download($1)', [docLegacyA]))
  const dlReq1 = crypto.randomUUID()
  assert.equal(await recordEvent('download', dlReq1, docLegacyA), true)
  assert.equal(await recordEvent('download', dlReq1, docLegacyA), false)

  // Re-running migration after live downloads must not alter legacyDownloads snapshot.
  await db.exec(migrationSql)
  assert.equal((await analytics('all')).legacyDownloads, 12)

  const initRes = await scalar("select init_exam_attempt($1, $2, 'tok1')", [gBranch.exam, guest1])
  assert.equal(await recordEvent('exam_start', initRes.sessionId), true)
  const resumeRes = await scalar("select init_exam_attempt($1, $2, 'tok2')", [gBranch.exam, guest1])
  assert.equal(resumeRes.sessionId, initRes.sessionId)
  assert.equal(await recordEvent('exam_start', resumeRes.sessionId), false)

  // Admin reopen creates an ACTIVE session row before the guest enters; must not count until guest_record_event.
  await db.query(
    "insert into exam_sessions(homework_id, student_id, session_token, status, attempt_no) values($1, $2, 'reopen', 'ACTIVE', 2)",
    [gBranch.exam, guestLocked]
  )

  const subRes = await scalar(
    "select commit_exam_submission($1, $2, 'tok2', '[]', $3, 10, 1, 0, 30)",
    [gBranch.exam, guest1, JSON.stringify([{ question_id: gBranch.question, is_correct: true, score_earned: 10 }])]
  )
  assert.equal(subRes.already_submitted, false)

  const practiceTicket = crypto.randomUUID()
  assert.equal(await recordEvent('practice', practiceTicket), true)
  assert.equal(await recordEvent('practice', practiceTicket), false)

  const todaySnap = await analytics('today')
  assert.deepEqual(todaySnap.totals, {
    visits: 1,
    downloads: 1,
    examStarts: 1,
    submissions: 1,
    practices: 1,
    guestAccounts: 2,
  })
  assert.deepEqual(todaySnap.pages, [
    { page: 'intro', visits: 1 },
    { page: 'roadmap', visits: 0 },
    { page: 'trial', visits: 0 },
    { page: 'lab', visits: 0 },
    { page: 'library', visits: 1 },
    { page: 'exams', visits: 1 },
    { page: 'results', visits: 0 },
  ])
  assert.deepEqual(todaySnap.topDocuments, [{ id: docLegacyA, title: 'Tài liệu A', count: 1 }])
  assert.deepEqual(todaySnap.topExams, [{ id: gBranch.exam, title: 'Đề Khách 1', count: 1 }])

  // 2. Real-class, non-guest, non-EXAM, non-SUBMITTED, and invalid inputs must be excluded or rejected.
  const realInit = await scalar("select init_exam_attempt($1, $2, 'rtok')", [rBranch.exam, student])
  await assert.rejects(recordEvent('exam_start', realInit.sessionId), /INVALID_EXAM_SESSION/)
  await scalar(
    "select commit_exam_submission($1, $2, 'rtok', '[]', $3, 10, 1, 0, 20)",
    [rBranch.exam, student, JSON.stringify([{ question_id: rBranch.question, is_correct: true, score_earned: 10 }])]
  )
  const badGuestSess = await scalar(
    "insert into exam_sessions(homework_id, student_id, session_token, status, attempt_no) values($1, $2, 'x', 'ACTIVE', 1) returning id",
    [rBranch.exam, guest1]
  )
  const badStudentSess = await scalar(
    "insert into exam_sessions(homework_id, student_id, session_token, status, attempt_no) values($1, $2, 'x', 'ACTIVE', 1) returning id",
    [gBranch.exam, student]
  )
  const badPracticeSess = await scalar(
    "insert into exam_sessions(homework_id, student_id, session_token, status, attempt_no) values($1, $2, 'x', 'ACTIVE', 1) returning id",
    [rPracticeHw, student]
  )
  await assert.rejects(recordEvent('exam_start', badGuestSess), /INVALID_EXAM_SESSION/)
  await assert.rejects(recordEvent('exam_start', badStudentSess), /INVALID_EXAM_SESSION/)
  await assert.rejects(recordEvent('exam_start', badPracticeSess), /INVALID_EXAM_SESSION/)
  await assert.rejects(recordEvent('download', crypto.randomUUID(), null), /INVALID_DOCUMENT/)
  await assert.rejects(recordEvent('download', crypto.randomUUID(), crypto.randomUUID()), /INVALID_DOCUMENT/)
  await assert.rejects(recordEvent('practice', crypto.randomUUID(), docLegacyA), /INVALID_EVENT/)
  await assert.rejects(recordEvent('exam_start', initRes.sessionId, docLegacyA), /INVALID_EVENT/)
  await assert.rejects(recordEvent('unknown', crypto.randomUUID()), /INVALID_KIND/)
  await assert.rejects(recordVisit(null, 'intro'), /INVALID_SESSION/)
  await assert.rejects(recordVisit(crypto.randomUUID(), 'admin'), /INVALID_PAGE/)
  await assert.rejects(analytics('14d'), /INVALID_PERIOD/)
  await assert.rejects(analytics(null), /INVALID_PERIOD/)

  // Draft/archived guest submission must not be counted.
  await db.query(
    `insert into submissions(homework_id, student_id, status) values($1, $2, 'REOPENED_ARCHIVED'), ($1, $2, 'DRAFT')`,
    [gBranch.exam, guest1]
  )
  assert.equal((await analytics('today')).totals.submissions, 1)

  // 3. Vietnam midnight boundary + 7d / 30d / all windows + partial history.
  const sBoundary = crypto.randomUUID()
  await db.query("insert into guest_visits(id, created_at) values($1, $2::timestamptz - interval '1 second')", [sBoundary, vnTodayStart])
  await db.query("insert into guest_visit_pages(session_id, page, created_at) values($1, 'intro', $2::timestamptz - interval '1 second')", [sBoundary, vnTodayStart])
  await db.query("insert into guest_visit_pages(session_id, page, created_at) values($1, 'lab', $2::timestamptz)", [sBoundary, vnTodayStart])

  const boundaryToday = await analytics('today')
  assert.equal(boundaryToday.totals.visits, 1)
  assert.equal(boundaryToday.pages.find(p => p.page === 'intro').visits, 1)
  assert.equal(boundaryToday.pages.find(p => p.page === 'lab').visits, 1)
  const boundary7d = await analytics('7d')
  assert.equal(boundary7d.totals.visits, 2)
  assert.equal(boundary7d.pages.find(p => p.page === 'intro').visits, 2)

  // Exact day boundaries relative to Asia/Ho_Chi_Minh 00:00.
  await db.query(
    `insert into guest_events(kind, event_id, document_id, created_at) values
       ('practice', gen_random_uuid(), null, $1::timestamptz - interval '6 days'),
       ('practice', gen_random_uuid(), null, $1::timestamptz - interval '6 days 1 second'),
       ('practice', gen_random_uuid(), null, $1::timestamptz - interval '29 days'),
       ('practice', gen_random_uuid(), null, $1::timestamptz - interval '29 days 1 second')`,
    [vnTodayStart]
  )
  assert.equal((await analytics('today')).totals.practices, 1)
  assert.equal((await analytics('7d')).totals.practices, 2)
  assert.equal((await analytics('30d')).totals.practices, 4)
  assert.equal((await analytics('all')).totals.practices, 5)

  // Partial history: tracked_since later than 7d start; historical submissions before tracked_since still count.
  await db.query("update guest_analytics_meta set tracked_since = $1::timestamptz - interval '1 day' where id = 1", [vnTodayStart])
  await db.query(
    `insert into submissions(homework_id, student_id, status, submitted_at)
     values($1, $2, 'SUBMITTED', $3::timestamptz - interval '4 days')`,
    [gBranch.exam, guestLocked, vnTodayStart]
  )
  const partial7d = await analytics('7d')
  assert.ok(new Date(partial7d.trackedSince).getTime() > new Date(vnTodayStart).getTime() - 6 * 86400000)
  assert.equal(partial7d.totals.submissions, 3)

  // 4. Top 5 tie-breaking (count desc, title asc, id asc) and 0-count exclusion.
  const dZero = await makeDoc('000 Không tải', 99)
  const dA = await makeDoc('Beta')
  const dB = await makeDoc('Alpha')
  const dSame1 = await makeDoc('Cùng tên')
  const dSame2 = await makeDoc('Cùng tên')
  const dSame3 = await makeDoc('Cùng tên')
  const dTop = await makeDoc('Zeta Top')
  const docDownloads = [
    [dTop, 4],
    [dB, 3],
    [dA, 3],
    [dSame1, 2],
    [dSame2, 2],
    [dSame3, 2],
    [docLegacyB, 1],
  ]
  for (const [docId, n] of docDownloads) {
    for (let i = 0; i < n; i++) {
      await recordEvent('download', crypto.randomUUID(), docId)
    }
  }
  const sameOrder = [dSame1, dSame2, dSame3].sort()
  const top5Docs = (await analytics('today')).topDocuments
  assert.equal(top5Docs.length, 5)
  assert.ok(!top5Docs.some(d => d.id === dZero || d.id === sameOrder[2]))
  assert.deepEqual(top5Docs.map(d => d.id), [dTop, dB, dA, sameOrder[0], sameOrder[1]])
  assert.deepEqual(top5Docs.map(d => d.count), [4, 3, 3, 2, 2])

  const eZero = (await makeBranch(catalog12, '000 Không nộp')).exam
  const eTop = (await makeBranch(catalog12, 'Zeta')).exam
  const eAlpha = (await makeBranch(catalog12, 'Alpha')).exam
  const eBeta = (await makeBranch(catalog12, 'Beta')).exam
  const eTie1 = (await makeBranch(catalog12, 'Trùng')).exam
  const eTie2 = (await makeBranch(catalog12, 'Trùng')).exam
  const eTie3 = (await makeBranch(catalog12, 'Trùng')).exam
  const examSubs = [[eTop, 4], [eAlpha, 3], [eBeta, 3], [eTie1, 2], [eTie2, 2], [eTie3, 2]]
  for (const [hwId, n] of examSubs) {
    for (let i = 0; i < n; i++) {
      await db.query(
        "insert into submissions(homework_id, student_id, status, submitted_at) values($1, $2, 'SUBMITTED', now())",
        [hwId, guest1]
      )
    }
  }
  const tieExamOrder = [eTie1, eTie2, eTie3].sort()
  const top5Exams = (await analytics('today')).topExams
  assert.equal(top5Exams.length, 5)
  assert.ok(!top5Exams.some(e => e.id === eZero || e.id === tieExamOrder[2]))
  assert.deepEqual(top5Exams.map(e => e.id), [eTop, eAlpha, eBeta, tieExamOrder[0], tieExamOrder[1]])
  assert.deepEqual(top5Exams.map(e => e.count), [4, 3, 3, 2, 2])

  // 5. > 1,000 rows volume accuracy check against independent oracle counts.
  const before = await analytics('all')
  await db.query(`
    with s as (
      insert into guest_visits(id, created_at)
      select gen_random_uuid(), now()
      from generate_series(1, 1100)
      returning id
    )
    insert into guest_visit_pages(session_id, page, created_at)
    select id, 'roadmap', now() from s
  `)
  await db.query(`
    insert into guest_events(kind, event_id, document_id, created_at)
    select 'practice', gen_random_uuid(), null, now()
    from generate_series(1, 1050)
  `)
  await db.query(`
    insert into submissions(homework_id, student_id, status, submitted_at)
    select $1, $2, 'SUBMITTED', now()
    from generate_series(1, 1020)
  `, [eZero, guest1])
  const after = await analytics('all')
  assert.equal(after.totals.visits, before.totals.visits + 1100)
  assert.equal(after.totals.practices, before.totals.practices + 1050)
  assert.equal(after.totals.submissions, before.totals.submissions + 1020)
  assert.equal(after.pages.find(p => p.page === 'roadmap').visits, before.pages.find(p => p.page === 'roadmap').visits + 1100)
  assert.equal(after.topExams[0].id, eZero)
  assert.equal(after.topExams[0].count, 1020)

  // A new attempt counts again. Automatic submission and its retry create one submitted row.
  const retry = await scalar("select init_exam_attempt($1, $2, 'retry')", [gBranch.exam, guest1])
  assert.notEqual(retry.sessionId, initRes.sessionId)
  await recordEvent('exam_start', retry.sessionId)
  await db.query('insert into exam_logs(session_id, counted) select $1, true from generate_series(1,3)', [retry.sessionId])
  const autoSubmit = () => scalar(
    "select commit_exam_submission($1, $2, 'retry', '[]', $3, 0, 0, 1, 30, true)",
    [gBranch.exam, guest1, JSON.stringify([{question_id: gBranch.question, is_correct: false, score_earned: 0}])]
  )
  assert.equal((await autoSubmit()).disqualified, true)
  assert.equal((await autoSubmit()).already_submitted, true)
  const afterRetry = await analytics('all')
  assert.equal(afterRetry.totals.examStarts, after.totals.examStarts + 1)
  assert.equal(afterRetry.totals.submissions, after.totals.submissions + 1)

  // Many students share one IP. Enforce the visit budget separately from grading.
  const bucket = 'b'.repeat(64)
  await db.query(`insert into guest_practice_limits(key,expires_at,hits)
    values ($1,now()+interval '1 minute',419)`, ['visit:'+bucket])
  assert.equal(await recordVisit(s1, 'intro', bucket), true)
  assert.equal(await recordVisit(crypto.randomUUID(), 'intro', bucket), false)
  assert.equal((await analytics('all')).totals.visits, after.totals.visits)
  assert.equal(await scalar('select guest_claim($1,false)',[bucket]), true)
  await db.query(`update guest_practice_limits set expires_at=now()-interval '1 second' where key=$1`, ['visit:'+bucket])
  assert.equal(await recordVisit(crypto.randomUUID(), 'intro', bucket), true)

  await db.query('delete from guest_documents where id=any($1)', [[docLegacyA, dTop]])
  const afterDelete = await analytics('all')
  assert.equal(afterDelete.legacyDownloads, 12)
  assert.equal(afterDelete.totals.downloads, after.totals.downloads)
  assert.ok(!afterDelete.topDocuments.some(row=>row.id===dTop))

  // 6. Existing RPCs intact + strict privilege & RLS checks.
  assert.ok(await scalar("select pg_get_functiondef('public.guest_download(uuid)'::regprocedure)"))
  assert.ok(await scalar("select pg_get_functiondef('public.guest_page(text,uuid,boolean,jsonb)'::regprocedure)"))

  for (const fn of [
    'guest_analytics(text)',
    'guest_record_visit(uuid,text,text)',
    'guest_record_event(text,uuid,uuid)',
  ]) {
    assert.equal(await scalar(`select has_function_privilege('public', $1, 'execute')`, [fn]), false)
    assert.equal(await scalar(`select has_function_privilege('anon', $1, 'execute')`, [fn]), false)
    assert.equal(await scalar(`select has_function_privilege('authenticated', $1, 'execute')`, [fn]), false)
    assert.equal(await scalar(`select has_function_privilege('service_role', $1, 'execute')`, [fn]), true)
  }

  for (const role of ['authenticated', 'anon']) {
    await db.exec(`set role ${role}`)
    for (const tbl of ['guest_analytics_meta', 'guest_legacy_downloads', 'guest_visits', 'guest_visit_pages', 'guest_events']) {
      await assert.rejects(db.query(`select * from public.${tbl}`), /permission denied/)
    }
    await assert.rejects(db.query("select guest_analytics('7d')"), /permission denied/)
    await assert.rejects(recordVisit(crypto.randomUUID(), 'intro'), /permission denied/)
    await assert.rejects(db.query("select guest_record_event('practice', $1)", [crypto.randomUUID()]), /permission denied/)
    await db.exec('reset role')
  }

  console.log('Guest dashboard DB checks passed')
} catch (err) {
  console.error(err.message, err.detail, err.where, err.position)
  process.exitCode = 1
} finally {
  await db.close()
}
