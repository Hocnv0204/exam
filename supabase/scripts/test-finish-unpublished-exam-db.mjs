// PGlite: đề vừa tắt, người đang thi dở vẫn lưu/vào lại/nộp được, người mới thì không.
// PGLITE_MODULE=<…>/@electric-sql/pglite/dist/index.js node supabase/scripts/test-finish-unpublished-exam-db.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

if (!process.env.PGLITE_MODULE) throw new Error('Set PGLITE_MODULE to an external @electric-sql/pglite dist/index.js path.')
const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE).href)
const db = new PGlite()
const sql = file => readFileSync(new URL(`../migrations/${file}.sql`, import.meta.url), 'utf8')
const scalar = async (query, args = []) => Object.values((await db.query(query, args)).rows[0])[0]
const migration = sql('20261228000000_finish_unpublished_exam')
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    ${sql('20260801000000_initial_schema').split('CREATE TABLE IF NOT EXISTS public.submission_answers')[0].replace(/^CREATE EXTENSION.*$/gim, '')}
    alter table classes add grade_block text, add public_listed boolean default true, add tuition_fee numeric;
    alter table profiles add is_locked boolean default false,add balance numeric not null default 0;
    alter table lessons add is_trial boolean default false;
    alter table homeworks add type text,add max_attempts int default 1,add max_violations int,add show_solutions boolean,add deadline timestamptz;
    ${sql('20260801000023_add_interactive_question_fields')}
    alter table submissions add status text,add duration_seconds_taken int,add is_late boolean,add is_trial boolean,add attempt_no int,add exam_session_id uuid;
    create table submission_answers(submission_id uuid,question_id uuid,given_answer jsonb,is_correct boolean,score_earned numeric,grading_status text,teacher_feedback text);
    create table student_classes(student_id uuid,class_id uuid,status text default 'ACTIVE');
    create table homework_targets(homework_id uuid,student_id uuid);
    create table exam_sessions(id uuid primary key default gen_random_uuid(), homework_id uuid, student_id uuid, session_token text,
      status text, attempt_no int, created_at timestamptz default clock_timestamp(), last_heartbeat_at timestamptz, draft_answers jsonb default '[]',
      auto_submit_state text,auto_submission_id uuid,submission_fingerprint text);
    create table exam_logs(id uuid primary key default gen_random_uuid(), session_id uuid, counted boolean);
  `)
  const dashboard = sql('20261111000000_exclude_locked_students_from_aggregates')
  const start = dashboard.indexOf('CREATE OR REPLACE FUNCTION public.fn_get_dashboard_financial_stats()')
  await db.exec(dashboard.slice(start, dashboard.indexOf('$$;', dashboard.indexOf('AS $$', start) + 5) + 3))
  for (const file of ['20261031000000_allow_late_exam_attempts', '20261113000000_exam_attempt_requests',
    '20261114000000_exam_attempt_notifications', '20261212000000_guest_portal']) await db.exec(sql(file))

  const profile = (name, guest) => scalar(`with u as (insert into auth.users values(gen_random_uuid()) returning id)
    insert into profiles(id,username,full_name,is_guest) select id,$1,$1,$2 from u returning id`, [name, guest])
  const real = await scalar("insert into classes(name) values('real') returning id")
  const catalog = await scalar("select id from classes where grade_block='12-Hóa'")
  const exam = async classId => {
    const chapter = await scalar("insert into chapters(class_id,title) values($1,'C') returning id", [classId])
    const lesson = await scalar("insert into lessons(chapter_id,title) values($1,'B') returning id", [chapter])
    const id = await scalar("insert into homeworks(lesson_id,title,type,pdf_path,is_published,duration_minutes,max_attempts) values($1,'Đề','EXAM','',true,45,0) returning id", [lesson])
    const question = await scalar("insert into questions(homework_id,question_number,question_type,prompt) values($1,1,'MULTIPLE_CHOICE','A?') returning id", [id])
    await db.query('update homeworks set is_published=true where id=$1', [id]) // đề khách luôn tạo ở trạng thái tắt
    return { id, question }
  }
  const init = (e, user, token = 't') => scalar('select init_exam_attempt($1,$2,$3)', [e.id, user, token])
  const save = (e, user, draft, token = 't') => scalar('select update_exam_attempt($1,$2,$3,$4)', [e.id, user, token, draft && JSON.stringify(draft)])
  const submit = (e, user, token = 't', answers = []) => scalar('select commit_exam_submission($1,$2,$3,$4,$5,10,1,0,10)',
    [e.id, user, token, JSON.stringify(answers), JSON.stringify([{ question_id: e.question, is_correct: true, score_earned: 10 }])])
  const publish = (e, on) => db.query('update homeworks set is_published=$2 where id=$1', [e.id, on])
  const age = (e, user, seconds) => db.query("update exam_sessions set created_at=clock_timestamp()-$3*interval '1 second' where homework_id=$1 and student_id=$2 and status='ACTIVE'", [e.id, user, seconds])

  // Trước migration: đúng lỗi đang gặp.
  const old = await exam(real), victim = await profile('victim', false)
  await db.query('insert into student_classes values($1,$2)', [victim, real])
  await init(old, victim)
  await publish(old, false)
  assert.equal(await save(old, victim, []), false)
  await assert.rejects(submit(old, victim), /INVALID_EXAM/)

  const acl = () => scalar("select string_agg(proname||proacl::text, ',' order by proname) from pg_proc where proname in ('init_exam_attempt','update_exam_attempt','commit_exam_submission')")
  const before = await acl()
  await db.exec(migration)
  assert.equal(await acl(), before, 'giữ nguyên quyền thực thi')
  assert.equal(await scalar("select has_function_privilege('authenticated','commit_exam_submission(uuid,uuid,text,jsonb,jsonb,numeric,integer,integer,integer,boolean)','execute')"), false)
  await assert.rejects(db.exec(migration), /Review publication check/, 'không khớp thì dừng, không vá mù')
  assert.equal((await submit(old, victim)).already_submitted, false, 'người bị kẹt trước đó nộp được')

  for (const [classId, guest] of [[real, false], [catalog, true]]) {
    const e = await exam(classId)
    const member = async name => {
      const id = await profile(`${name}-${guest}`, guest)
      if (!guest) await db.query('insert into student_classes values($1,$2)', [id, real])
      return id
    }
    const taking = await member('taking'), late = await member('late'), expired = await member('expired'), grace = await member('grace')
    for (const user of [taking, expired, grace]) assert.ok((await init(e, user)).success)
    const draft = [{ questionId: e.question, givenAnswer: { value: 'A' } }]
    await save(e, grace, draft)
    await publish(e, false)

    // Đang thi dở: lưu nháp, tải lại trang (kể cả đổi thiết bị), nộp, gửi lặp.
    assert.equal(await save(e, taking, draft), true)
    assert.deepEqual((await init(e, taking)).draftAnswers, draft)
    assert.equal((await init(e, taking, 'new')).takeover, true)
    await assert.rejects(submit(e, taking, 't'), /INVALID_SESSION/)
    const first = await submit(e, taking, 'new', draft)
    assert.equal(first.already_submitted, false)
    assert.equal((await submit(e, taking, 'new', draft)).id, first.id)
    // Nộp xong thì không mở được lượt nữa, dù đề không giới hạn lượt.
    await assert.rejects(init(e, taking, 'again'), /INVALID_EXAM/)

    // Người mới bị chặn và không để lại phiên.
    await assert.rejects(init(e, late), /INVALID_EXAM/)
    await assert.rejects(submit(e, late), /INVALID_SESSION/)
    assert.equal(await scalar('select count(*)::int from exam_sessions where student_id=$1', [late]), 0)

    // Phiên bỏ dở quá hạn không mở được đề đã tắt; trong 90 giây ân hạn vẫn nộp được bản nháp.
    await age(e, expired, 45 * 60 + 100)
    await assert.rejects(init(e, expired), /INVALID_EXAM/)
    await assert.rejects(submit(e, expired), /EXAM_EXPIRED/)
    await age(e, grace, 45 * 60 + 30)
    assert.ok((await init(e, grace)).success)
    assert.equal((await submit(e, grace, 't', draft)).already_submitted, false)

    // Bật lại: như cũ.
    await publish(e, true)
    assert.ok((await init(e, late)).success)
    assert.ok((await init(e, taking, 'again')).success)
  }
  console.log('Finish unpublished exam DB checks passed')
} catch (e) {
  console.error(e.stack || e.message, e.where || '')
  process.exitCode = 1
} finally { await db.close() }
