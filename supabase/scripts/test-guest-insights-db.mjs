// PGlite tests cho 20261226000000_guest_site_insights.sql (không mạng, chỉ dữ liệu giả).
// Chạy: PGLITE_MODULE=<...>/@electric-sql/pglite/dist/index.js node supabase/scripts/test-guest-insights-db.mjs
// Mọi số liệu được tính lại bằng JS từ dữ liệu nạp vào, không dùng lại câu SQL của migration.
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
const fails = (promise, pattern) => assert.rejects(promise, error => pattern.test(error.message))

const DAY = 86400000
const HOUR = 3600000
const VN = 7 * HOUR
const vnMidnight = ms => Math.floor((ms + VN) / DAY) * DAY - VN
const ms = value => (value == null ? null : Date.parse(value))
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const fold = s => s.normalize('NFD').toLowerCase().replace(/đ/g, 'd').replace(/[\u0300-\u036f]/g, '')
// Làm tròn nửa lên trên số nguyên để không dính sai số dấu phẩy động.
const mean2 = pairs => {
  if (!pairs.length) return null
  const lcm = pairs.reduce((acc, [, max]) => acc * BigInt(max), 1n)
  const sum = pairs.reduce((acc, [score, max]) => acc + BigInt(Math.round(score * 100)) * 10n * (lcm / BigInt(max)), 0n)
  const den = lcm * BigInt(pairs.length) // tổng đang ở đơn vị phần trăm điểm
  return Number((2n * sum + den) / (2n * den)) / 100
}

try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    ${sql('20260801000000_initial_schema').split('CREATE TABLE IF NOT EXISTS public.submission_answers')[0].replace(/^CREATE EXTENSION.*$/gim, '')}
    alter table classes add grade_block text, add public_listed boolean default true, add tuition_fee numeric;
    alter table profiles add balance numeric not null default 0;
    alter table lessons add is_trial boolean default false;
    alter table homeworks add type text, add max_attempts int default 1, add max_violations int, add show_solutions boolean, add deadline timestamptz;
    ${sql('20260801000023_add_interactive_question_fields')}
    alter table submissions add status text, add duration_seconds_taken int default 0, add is_late boolean, add is_trial boolean, add attempt_no int, add exam_session_id uuid;
    create table submission_answers(submission_id uuid references submissions on delete cascade, question_id uuid references questions on delete cascade,
      given_answer jsonb, is_correct boolean, score_earned numeric, grading_status text, teacher_feedback text);
    create table student_classes(student_id uuid, class_id uuid, status text default 'ACTIVE');
    create table homework_targets(homework_id uuid, student_id uuid);
    create table exam_sessions(id uuid primary key default gen_random_uuid(), homework_id uuid, student_id uuid, session_token text,
      status text, attempt_no int, created_at timestamptz default clock_timestamp(), last_heartbeat_at timestamptz,
      draft_answers jsonb default '[]', auto_submit_state text, auto_submission_id uuid, submission_fingerprint text);
    create table exam_logs(id uuid primary key default gen_random_uuid(), session_id uuid, counted boolean);
    create function public.is_admin() returns boolean language sql as 'select false';
    create or replace function auth.uid() returns uuid language sql as 'select null::uuid';
  `.replace('create function public.is_admin()', 'create or replace function public.is_admin()'))
  await db.exec(sql('20261009000000_user_activity_logs'))
  const finance = sql('20261111000000_exclude_locked_students_from_aggregates')
  const at = finance.indexOf('CREATE OR REPLACE FUNCTION public.fn_get_dashboard_financial_stats()')
  await db.exec(finance.slice(at, finance.indexOf('$$;', finance.indexOf('AS $$', at) + 5) + 3))
  for (const file of ['20261031000000_allow_late_exam_attempts', '20261113000000_exam_attempt_requests',
    '20261114000000_exam_attempt_notifications', '20261212000000_guest_portal', '20261212010000_guest_learning',
    '20261218000000_guest_dashboard', '20261224000000_guest_tracks']) await db.exec(sql(file))

  // Dữ liệu giả
  const person = (username, name, guest = true, locked = false, role = 'STUDENT') => scalar(
    `with u as (insert into auth.users values(gen_random_uuid()) returning id)
     insert into profiles(id,username,full_name,role,is_guest,is_locked,created_at)
     select id,$1,$2,$3::user_role,$4,$5,now()-interval '90 days'+(select count(*) from profiles)*interval '1 minute' from u returning id`,
    [username, name, role, guest, locked])
  const an = await person('khach.an', 'Nguyễn Đức An')
  const binh = await person('khach.binh', 'Trần Bình')
  const locked = await person('khach.khoa', 'Lê Khóa', true, true)
  const never = await person('khach.moi', 'Phạm Mới')
  const student = await person('hocsinh', 'Học Sinh Thật', false)
  const people = { [an]: 'Nguyễn Đức An khach.an', [binh]: 'Trần Bình khach.binh', [locked]: 'Lê Khóa khach.khoa' }

  const chem = await scalar("select id from classes where grade_block='12-Hóa'")
  const math11 = await scalar("select id from classes where grade_block='11-Toán'")
  const hsa = await scalar("select class_id from guest_tracks where code='HSA'")
  const real = await scalar("insert into classes(name) values('Lớp thật') returning id")
  const branch = async (classId, name) => {
    const chapter = await scalar('insert into chapters(class_id,title) values($1,$2) returning id', [classId, name])
    const lesson = await scalar('insert into lessons(chapter_id,title) values($1,$2) returning id', [chapter, `Bài ${name}`])
    return { classId, chapter, lesson }
  }
  const ester = await branch(chem, 'Ester'), limit11 = await branch(math11, 'Giới hạn'), teach = await branch(real, 'Lớp thật')
  const part = await scalar('select id from chapters where class_id=$1 order by order_index limit 1', [hsa])
  const track = { classId: hsa, chapter: part, lesson: await scalar('select id from lessons where chapter_id=$1', [part]) }
  const exam = async (place, title, questions = 3) => {
    const id = await scalar("insert into homeworks(lesson_id,title,type,pdf_path,duration_minutes) values($1,$2,'EXAM','',60) returning id", [place.lesson, title])
    const qs = []
    for (let n = 1; n <= questions; n++) qs.push(await scalar(
      "insert into questions(homework_id,question_number,question_type,prompt) values($1,$2,'MULTIPLE_CHOICE',$3) returning id", [id, n, `Câu ${n} của ${title}`]))
    return { ...place, id, title, qs }
  }
  const exams = { chem: await exam(ester, 'Đề Ester'), math: await exam(limit11, 'Đề Giới hạn'), track: await exam(track, 'Đề HSA'), real: await exam(teach, 'Đề lớp thật') }

  const now = Date.now()
  const today = vnMidnight(now)
  const subs = []
  const submit = async (who, ex, score, max, when, { wrong = [], status = 'SUBMITTED', seconds = 0, pending = [] } = {}) => {
    const id = await scalar(`insert into submissions(homework_id,student_id,total_score,max_score,correct_count,wrong_count,status,submitted_at,duration_seconds_taken)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`, [ex.id, who, score, max, 3 - wrong.length, wrong.length, status, new Date(when).toISOString(), seconds])
    for (const [i, q] of ex.qs.entries()) await db.query('insert into submission_answers(submission_id,question_id,is_correct,grading_status) values($1,$2,$3,$4)',
      [id, q, !wrong.includes(i), pending.includes(i) ? 'PENDING' : 'AUTO_GRADED'])
    subs.push({ id, who, ex, score, max, when, wrong, status, seconds, pending })
  }
  // Sát nửa đêm Việt Nam: một bài ngay trước, một bài đúng mốc của mỗi kỳ.
  await submit(an, exams.chem, 10, 10, today, { seconds: 1200 })
  await submit(an, exams.chem, 4.99, 10, today - 1000, { wrong: [0, 1], seconds: 2400 })
  await submit(an, exams.math, 5, 10, today - 6 * DAY, { wrong: [1] })
  await submit(an, exams.track, 80, 100, today - 6 * DAY - 1000, { wrong: [2] })
  await submit(binh, exams.chem, 3, 20, today - 29 * DAY, { wrong: [0, 1, 2], seconds: 600 })
  await submit(binh, exams.track, 7.75, 10, today - 29 * DAY - 1000, { wrong: [0], pending: [0] })
  await submit(locked, exams.chem, 0, 10, today - 40 * DAY, { wrong: [0, 1, 2] })
  await submit(binh, exams.chem, 9, 10, today, { status: 'DRAFT' })
  await submit(student, exams.chem, 9, 10, today)
  await submit(an, exams.real, 9, 10, today)

  const visits = [today, today - 1000, today + 1, today - 6 * DAY, today - 6 * DAY - 1, today - 29 * DAY, today - 29 * DAY - 1, today - 65 * DAY]
    .filter(t => t <= now)
  for (const t of visits) await db.query('insert into guest_visits(id,created_at) values(gen_random_uuid(),$1)', [new Date(t).toISOString()])

  const old = {}
  for (const p of ['today', '7d', '30d', 'all']) old[p] = await scalar('select guest_analytics($1)', [p])
  const page = (resource, filter) => scalar('select guest_page($1,null,true,$2)', [resource, JSON.stringify(filter)])
  const oldResults = await page('results', { page: 1, limit: 20 })
  const oldAccounts = await page('accounts', { page: 1, limit: 20 })

  await db.exec(sql('20261226000000_guest_site_insights'))

  // 1. Thống kê cũ giữ nguyên, cột theo thời gian cộng lại đúng bằng tổng.
  const starts = { today, '7d': today - 6 * DAY, '30d': today - 29 * DAY, all: -Infinity }
  for (const p of Object.keys(starts)) {
    const { buckets, bucketUnit, ...rest } = await scalar('select guest_analytics($1)', [p])
    assert.deepEqual(rest, old[p], p)
    const unit = { today: HOUR, '7d': DAY, '30d': DAY, all: 7 * DAY }[p]
    assert.equal(bucketUnit, { today: 'hour', all: 'week' }[p] || 'day')
    // Thứ Hai đầu tuần theo giờ Việt Nam (1970-01-01 là thứ Năm).
    const monday = t => vnMidnight(t) - ((Math.floor((t + VN) / DAY) + 3) % 7) * DAY
    const first = p === 'all' ? monday(Math.min(...visits)) : starts[p]
    const expected = []
    for (let t = first; t <= now; t += unit) expected.push({ start: t, visits: visits.filter(v => v >= t && v < t + unit).length })
    assert.deepEqual(buckets.map(b => ({ start: ms(b.start), visits: b.visits })), expected, p)
    assert.equal(buckets.reduce((n, b) => n + b.visits, 0), rest.totals.visits, p)
  }

  // 2. Kết quả: danh sách, tóm tắt và phân bố so với phép tính JS.
  const official = subs.filter(s => s.status === 'SUBMITTED' && s.who !== student && s.ex !== exams.real)
  const results = filter => scalar('select guest_results($1)', [JSON.stringify({ page: 1, limit: 50, ...filter })])
  // Bài còn câu chờ chấm: đếm là bài nộp, không có điểm.
  const graded = s => !s.pending.length
  const average = list => mean2(list.filter(graded).map(s => [s.score, s.max]))
  const binOf = s => (graded(s) ? Math.min(9, Math.floor(s.score * 10 / s.max)) : -1)
  const oracle = f => {
    const base = official.filter(s => (!f.period || s.when >= starts[f.period]) && (!f.classId || s.ex.classId === f.classId)
      && (!f.chapterId || s.ex.chapter === f.chapterId) && (!f.lessonId || s.ex.lesson === f.lessonId)
      && (!f.homeworkId || s.ex.id === f.homeworkId) && (!f.studentId || s.who === f.studentId)
      && (!f.q || fold(`${s.ex.title} ${people[s.who]}`).includes(fold(f.q))))
    const kept = base.filter(s => (f.scoreBin === undefined || binOf(s) === f.scoreBin)
      && (!f.scoreBand || graded(s) && f.scoreBand === (s.score * 10 >= s.max * 8 ? 'high' : s.score * 10 >= s.max * 5 ? 'mid' : 'low')))
    const low = kept.filter(s => graded(s) && s.score * 10 < s.max * 5)
    return { ids: kept.sort((a, b) => b.when - a.when || cmp(a.id, b.id)).map(s => s.id), summary: {
      submissions: kept.length, guests: new Set(kept.map(s => s.who)).size, average: average(kept),
      belowFive: low.length, belowFiveGuests: new Set(low.map(s => s.who)).size,
      bins: Array.from({ length: 10 }, (_, b) => base.filter(s => binOf(s) === b).length) } }
  }
  const cases = [{}, { q: 'duc an' }, { q: 'đề hsa' }, { q: 'không có' }, { classId: chem }, { classId: hsa }, { chapterId: limit11.chapter },
    { lessonId: ester.lesson }, { homeworkId: exams.chem.id }, { studentId: binh }, { scoreBand: 'low' }, { scoreBand: 'mid' }, { scoreBand: 'high' },
    ...Object.keys(starts).map(period => ({ period })), ...Array.from({ length: 10 }, (_, scoreBin) => ({ scoreBin })),
    { period: '7d', classId: chem, scoreBand: 'low' }]
  for (const f of cases) {
    const got = await results(f), want = oracle(f), label = JSON.stringify(f)
    assert.deepEqual(got.items.map(i => i.id), want.ids, label)
    assert.equal(got.total, want.ids.length, label)
    assert.deepEqual(got.summary, want.summary, label)
  }
  // Con số "Bài nộp" ở Tổng quan mở ra đúng số dòng (SC-006).
  for (const period of Object.keys(starts)) assert.equal((await results({ period })).total, old[period].totals.submissions, period)
  // Trang 2 nối tiếp trang 1.
  const paged = [...(await results({ limit: 5 })).items, ...(await results({ page: 2, limit: 5 })).items]
  assert.deepEqual(paged.map(i => i.id), oracle({}).ids)
  // Mọi trường của danh sách cũ còn nguyên giá trị.
  const all = await results({})
  assert.equal(all.total, oldResults.total)
  for (const [i, item] of oldResults.items.entries()) for (const [key, value] of Object.entries(item)) assert.deepEqual(all.items[i][key], value, key)
  assert.equal(all.items.find(i => i.homeworkId === exams.math.id).durationSeconds, null)
  assert.deepEqual(all.items.filter(i => i.pending).map(i => [i.homeworkId, i.mark, i.score]), [[exams.track.id, null, 7.75]])
  for (const ex of [exams.track, exams.chem]) {
    const listed = await scalar("select guest_page('exams',null,true,$1)", [JSON.stringify({ page: 1, limit: 50, classId: ex.classId })])
    const it = listed.items.find(i => i.id === ex.id), papers = official.filter(s => s.ex === ex)
    assert.deepEqual([it.averageScore, it.attemptCount], [average(papers), papers.length], ex.title)
  }

  // 3. Tài khoản
  const log = (who, action, when) => db.query('insert into user_activity_logs(user_id,action,created_at) values($1,$2,$3)', [who, action, new Date(when).toISOString()])
  await log(an, 'LOGIN', today - 3 * DAY)
  await log(binh, 'LOGIN', today - HOUR)
  await log(never, 'LOGOUT', today)
  const doc = await scalar(`insert into guest_documents(chapter_id,title,kind,url,size_bytes) values($1,'PDF Ester','THEORY','https://x/1.pdf',1) returning id`, [ester.chapter])
  await db.query('insert into guest_learning_items(actor,document_id,page,viewed_at) values($1,$2,3,$3)', [locked, doc, new Date(today - 2 * DAY).toISOString()])
  await db.query('insert into guest_learning_items(actor,document_id,favorite) values($1,$2,true)', [never, doc])
  const practised = today + 1
  await db.query('insert into guest_practice_results(id,actor,summary,created_at) values(gen_random_uuid(),$1,$2,$3)', [an, JSON.stringify({ questions: [
    { lessonId: ester.lesson, lesson: 'x', correct: false }, { lessonId: limit11.lesson, lesson: 'x', correct: true }] }), new Date(practised).toISOString()])
  const active = { [an]: practised, [binh]: today - HOUR, [locked]: today - 2 * DAY, [never]: null }
  const accounts = filter => scalar('select guest_accounts($1)', [JSON.stringify({ page: 1, limit: 20, ...filter })])
  const list = await accounts({})
  assert.deepEqual(list.items.map(({ id, username, fullName, isLocked }) => ({ id, username, fullName, isLocked })), oldAccounts.items)
  for (const it of list.items) {
    const mine = official.filter(s => s.who === it.id)
    assert.equal(ms(it.lastActiveAt), active[it.id], it.username)
    assert.equal(it.submissions, mine.length)
    assert.equal(it.average, average(mine))
  }
  const ids = async filter => (await accounts(filter)).items.map(i => i.id)
  assert.deepEqual(await ids({ sort: 'active' }), [an, binh, locked, never])
  assert.deepEqual(await ids({ sort: 'submissions' }), [an, binh, locked, never])
  assert.deepEqual(await ids({ sort: 'title' }), [locked, an, never, binh])
  assert.deepEqual(await ids({ status: 'active' }), [binh, an])
  assert.deepEqual(await ids({ status: 'never' }), [never])
  assert.deepEqual(await ids({ status: 'locked' }), [locked])
  assert.deepEqual(await ids({ q: 'DUC' }), [an])
  assert.equal((await accounts({ limit: 1, page: 2 })).total, 4)

  // 4. Hồ sơ khách
  const detail = await scalar('select guest_account_detail($1)', [an])
  const mine = official.filter(s => s.who === an)
  assert.deepEqual(detail.stats, { submissions: 4, exams: 3, average: average(mine), best: 10, practices: 1 })
  assert.deepEqual(detail.trend.map(t => t.id), [...mine].sort((a, b) => a.when - b.when).map(s => s.id))
  const tally = {}
  for (const s of mine) s.ex.qs.forEach((_, i) => { const t = tally[s.ex.lesson] ||= [0, 0]; t[1]++; if (!s.wrong.includes(i)) t[0]++ })
  tally[ester.lesson][1]++
  tally[limit11.lesson][0]++; tally[limit11.lesson][1]++
  assert.deepEqual(Object.fromEntries(detail.lessons.map(l => [l.lessonId, [l.correct, l.total]])), tally)
  const rates = detail.lessons.map(l => l.correct / l.total)
  assert.deepEqual(rates, [...rates].sort((a, b) => a - b))
  assert.equal((await scalar('select guest_account_detail($1)', [locked])).documents[0].page, 3)
  const blank = await scalar('select guest_account_detail($1)', [never])
  assert.deepEqual([blank.stats.average, blank.stats.best, blank.lastActiveAt, blank.trend, blank.lessons, blank.documents], [null, null, null, [], [], []])
  assert.equal(await scalar('select guest_account_detail($1)', [student]), null, 'không xem được học sinh lớp')

  // 5. Luyện theo đề và chi tiết đề
  const event = (kind, id, d = null, h = null) => scalar('select guest_record_event($1,$2,$3,$4)', [kind, id, d, h])
  const e1 = crypto.randomUUID()
  assert.equal(await event('practice', e1, null, exams.chem.id), true)
  assert.equal(await event('practice', e1, null, exams.chem.id), false, 'gửi lại không cộng thêm')
  assert.equal(await event('practice', crypto.randomUUID()), true, 'thử thách ngày không gắn đề')
  assert.equal(await scalar('select guest_record_event(p_kind=>$1,p_event_id=>$2,p_document_id=>null)', ['practice', crypto.randomUUID()]), true, 'hàm bản cũ vẫn gọi được')
  await fails(event('practice', crypto.randomUUID(), null, exams.real.id), /INVALID_EXAM/)
  await fails(event('download', crypto.randomUUID(), doc, exams.chem.id), /INVALID_EVENT/)
  await fails(event('exam_start', crypto.randomUUID(), null, exams.chem.id), /INVALID_EVENT/)
  const session = who => scalar("insert into exam_sessions(homework_id,student_id,status) values($1,$2,'ACTIVE') returning id", [exams.chem.id, who])
  const guestSession = await session(binh), studentSession = await session(student)
  assert.equal(await event('exam_start', guestSession), true)
  await fails(event('exam_start', studentSession), /INVALID_EXAM_SESSION/)
  await db.query('delete from exam_sessions where id=$1', [studentSession])
  const info = await scalar('select guest_exam_detail($1)', [exams.chem.id])
  const papers = official.filter(s => s.ex === exams.chem)
  assert.deepEqual(info.stats, { submissions: 4, guests: 3, average: average(papers), best: 10,
    averageSeconds: 1400, bins: Array.from({ length: 10 }, (_, b) => papers.filter(s => binOf(s) === b).length) })
  assert.equal(info.practices, 1)
  assert.ok(ms(info.practiceSince) >= now)
  assert.equal(info.attempts, subs.filter(s => s.ex === exams.chem).length + 1, 'gồm bài nháp, bài học sinh và lượt đang làm')
  assert.deepEqual(info.hardest.map(q => [q.number, q.wrong, q.total]), [[1, 3, 4], [2, 3, 4], [3, 2, 4]])
  const trackInfo = await scalar('select guest_exam_detail($1)', [exams.track.id])
  assert.deepEqual(trackInfo.hardest.map(q => [q.number, q.wrong, q.total]), [[3, 1, 2]], 'câu chờ chấm không tính là sai')
  assert.equal(trackInfo.open, false)
  assert.equal(await scalar('select guest_exam_detail($1)', [exams.real.id]), null)

  // 6. Đổi vị trí đề
  assert.equal(await scalar('select guest_move_exam($1,$2)', [exams.math.id, track.lesson]), true)
  assert.equal((await results({ classId: hsa })).total, 3)
  assert.equal(await scalar('select guest_move_exam($1,$2)', [exams.real.id, ester.lesson]), false, 'không kéo đề lớp thật sang')
  await fails(scalar('select guest_move_exam($1,$2)', [exams.math.id, teach.lesson]), /INVALID_LESSON/)

  // Xóa đề không làm mất tổng lượt luyện.
  await db.query('delete from homeworks where id=$1', [exams.chem.id])
  assert.equal((await scalar("select guest_analytics('all')")).totals.practices, 3)

  // 7. Quyền: chỉ service_role.
  for (const role of ['anon', 'authenticated']) {
    for (const fn of ['guest_results(jsonb)', 'guest_accounts(jsonb)', 'guest_account_detail(uuid)', 'guest_exam_detail(uuid)',
      'guest_move_exam(uuid,uuid)', 'guest_last_active(uuid)', 'guest_analytics(text)', 'guest_visit_buckets(text,timestamptz)', 'guest_record_event(text,uuid,uuid,uuid)'])
      assert.equal(await scalar('select has_function_privilege($1,$2,$3)', [role, fn, 'execute']), false, `${role} ${fn}`)
    assert.equal(await scalar('select has_table_privilege($1,$2,$3)', [role, 'guest_marks', 'select']), false)
  }
  assert.equal(await scalar("select has_function_privilege('service_role','guest_results(jsonb)','execute')"), true)
  console.log('PASS guest-insights-db')
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await db.close()
}
