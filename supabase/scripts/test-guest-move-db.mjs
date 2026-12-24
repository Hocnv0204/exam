// Kiểm tra bước chuyển HSA, TSA trên dữ liệu giả.
// Chạy: PGLITE_MODULE=<...>/@electric-sql/pglite/dist/index.js node supabase/scripts/test-guest-move-db.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

if (!process.env.PGLITE_MODULE) {
  console.log('SKIP: set PGLITE_MODULE')
  process.exit(0)
}
const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE).href)
const at = path => new URL(path, import.meta.url)
const sql = file => readFileSync(at(`../migrations/${file}.sql`), 'utf8')
const name = '20261225000000_guest_move_hsa_tsa.sql'
const move = readFileSync(at(`../migrations/${name}`), 'utf8')
const db = new PGlite()
const rows = async (query, args = []) => (await db.query(query, args)).rows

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
    create table exam_sessions(id uuid primary key default gen_random_uuid(), homework_id uuid, student_id uuid, session_token text, status text,
      attempt_no int, created_at timestamptz default clock_timestamp(), last_heartbeat_at timestamptz, draft_answers jsonb default '[]',
      auto_submit_state text, auto_submission_id uuid, submission_fingerprint text);
    create table exam_logs(id uuid primary key default gen_random_uuid(), session_id uuid, counted boolean);
  `)
  const dashboard = sql('20261111000000_exclude_locked_students_from_aggregates')
  const start = dashboard.indexOf('CREATE OR REPLACE FUNCTION public.fn_get_dashboard_financial_stats()')
  await db.exec(dashboard.slice(start, dashboard.indexOf('$$;', dashboard.indexOf('AS $$', start) + 5) + 3))
  for (const file of ['20261031000000_allow_late_exam_attempts', '20261113000000_exam_attempt_requests', '20261114000000_exam_attempt_notifications',
    '20261212000000_guest_portal', '20261212010000_guest_learning', '20261224000000_guest_tracks']) await db.exec(sql(file))

  // Đúng hình dạng dữ liệu thật ngày 24/12/2026: 4 chương, mỗi chương 3 tài liệu, chưa có bài học.
  const expected = {}
  const target = { 'HSA 12-Toán': 'Toán học và xử lí số liệu', 'HSA 12-Hóa': 'Khoa học, chủ đề Hóa học',
    'TSA 12-Toán': 'Tư duy Toán học', 'TSA 12-Hóa': 'Tư duy Khoa học, phần Hóa học' }
  const add = async (chapter, title, downloads) => (await rows(`insert into guest_documents(chapter_id,title,kind,url,size_bytes,downloads)
    values($1,$2,'REVIEW',$3,10,$4) returning id`, [chapter, title, `https://files.example/${crypto.randomUUID()}`, downloads]))[0].id
  let n = 0
  for (const block of ['12-Toán', '12-Hóa']) {
    for (const title of ['HSA (Đánh giá năng lực)', 'TSA (Đánh giá tư duy)', 'Đề thi thử']) {
      const [{ id }] = await rows(`insert into chapters(class_id,title) select id,$2 from classes where grade_block=$1 returning id`, [block, title])
      for (let i = 0; i < 3; i++) {
        const doc = await add(id, `${title} ${i}`, ++n)
        expected[doc] = { downloads: n, section: target[`${title.slice(0, 3)} ${block}`] || title, url: null }
      }
    }
  }
  const snapshot = () => rows(`select d.id,d.downloads::int downloads,d.url,ch.title section,l.title topic,t.code
    from guest_documents d join chapters ch on ch.id=d.chapter_id left join lessons l on l.id=d.lesson_id
    left join guest_tracks t on t.class_id=ch.class_id order by d.id`)
  const before = await snapshot()

  // Thừa một tài liệu ở chương cuối: phải dừng và không đổi gì, kể cả các chương đã xử lý trước đó.
  const [{ id: extraChapter }] = await rows(`select ch.id from chapters ch join classes c on c.id=ch.class_id where c.grade_block='12-Hóa' and ch.title like 'TSA%'`)
  const extra = await add(extraChapter, 'thừa', 0)
  await assert.rejects(db.exec(move), /Cần đúng 3 tài liệu/)
  await db.query('delete from guest_documents where id=$1', [extra])
  assert.deepEqual(await snapshot(), before)
  assert.equal((await rows('select from guest_tracks where visible')).length, 0)

  await db.exec(move)
  const after = await snapshot()
  assert.equal(after.length, before.length)
  for (const [i, doc] of after.entries()) {
    const track = Object.values(target).includes(expected[doc.id].section)
    assert.deepEqual([doc.downloads, doc.url, doc.section], [expected[doc.id].downloads, before[i].url, expected[doc.id].section])
    assert.deepEqual([doc.topic, !!doc.code], track ? ['Đề thi thử', true] : [null, false])
  }
  assert.deepEqual((await rows('select code from guest_tracks where visible order by code')).map(r => r.code), ['HSA', 'TSA'])
  assert.equal((await rows(`select from chapters ch join classes c on c.id=ch.class_id where c.grade_block like '12-%' and ch.title ~ '^(HSA|TSA)'`)).length, 0)
  // Khách tải được ngay bằng mã cũ; chạy lại lần hai bị từ chối thay vì làm hỏng dữ liệu.
  for (const doc of after) assert.equal((await rows('select guest_download($1) url', [doc.id]))[0].url, doc.url)
  await assert.rejects(db.exec(move), /Mục lục khác dự kiến/)
  console.log('Guest HSA/TSA move checks passed')
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await db.close()
}
