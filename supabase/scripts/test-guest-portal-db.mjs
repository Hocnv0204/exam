import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { pdfKey, pageFilters } from '../functions/guest-portal/logic.ts'

const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE).href)
const db = new PGlite()
const sql = file => readFileSync(new URL(`../migrations/${file}.sql`, import.meta.url), 'utf8')
const scalar = async (query, args = []) => Object.values((await db.query(query, args)).rows[0])[0]
const key = `1234567890123_${crypto.randomUUID().replaceAll('-', '_')}.pdf`
assert.equal(pdfKey(`https://files.example/${key}`, 'https://files.example/'), key)
assert.equal(pdfKey(`https://files.example.evil/${key}`, 'https://files.example'), null)
assert.equal(pageFilters(new URLSearchParams('limit=50000')), null)
assert.equal(pageFilters(new URLSearchParams('page=2&grade=12')).page, 2)
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    ${sql('20260801000000_initial_schema').split('CREATE TABLE IF NOT EXISTS public.submission_answers')[0].replace(/^CREATE EXTENSION.*$/gim,'')}
    alter table classes add grade_block text, add public_listed boolean default true, add tuition_fee numeric;
    alter table profiles add is_locked boolean default false,add balance numeric not null default 0;
    alter table lessons add is_trial boolean default false;
    alter table homeworks add type text,add max_attempts int default 1,add max_violations int,add show_solutions boolean,add deadline timestamptz;
    alter table question_answers add explanation text;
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
  await db.exec(dashboard.slice(start,dashboard.indexOf('$$;',dashboard.indexOf('AS $$',start)+5)+3))
  for (const file of ['20261031000000_allow_late_exam_attempts','20261113000000_exam_attempt_requests',
    '20261114000000_exam_attempt_notifications','20261212000000_guest_portal']) await db.exec(sql(file))
  const profile = async (name,guest) => scalar(`with u as (insert into auth.users values(gen_random_uuid()) returning id)
    insert into profiles(id,username,full_name,is_guest) select id,$1,$1,$2 from u returning id`, [name,guest])
  const guest = await profile('guest',true), other = await profile('other',true), student = await profile('student',false)
  const catalog = await scalar("select id from classes where grade_block='12-Hóa'")
  const real = await scalar("insert into classes(name) values('real') returning id")
  await assert.rejects(db.query('delete from classes where id=$1',[catalog]), /Protected system/)
  await assert.rejects(db.query('update profiles set class_id=$1 where id=$2',[catalog,student]), /Invalid teaching/)
  await assert.rejects(db.query('update profiles set balance=100 where id=$1',[guest]), /guest_student/)
  await assert.rejects(db.query('insert into student_classes values($1,$2)', [guest,real]), /Guest catalog/)
  await assert.rejects(db.query('insert into student_classes values($1,$2)', [student,catalog]), /Guest catalog/)
  await db.query('insert into student_classes values($1,$2)', [student,real])
  const branch = async cid => {
    const chapter = await scalar("insert into chapters(class_id,title) values($1,'Tổng ôn') returning id",[cid])
    const lesson = await scalar("insert into lessons(chapter_id,title) values($1,'Bài 1') returning id",[chapter])
    const exam = await scalar("insert into homeworks(lesson_id,title,type,pdf_path) values($1,'Đề thi','EXAM','') returning id",[lesson])
    const question = await scalar("insert into questions(homework_id,question_number,question_type,prompt) values($1,1,'MULTIPLE_CHOICE','A?') returning id",[exam])
    await db.query("insert into question_answers(question_id,mc_answer) values($1,'A')",[question])
    return {chapter,lesson,exam,question}
  }
  const a = await branch(catalog), b = await branch(real)
  const page = (resource,actor=null,admin=false,opts={}) => scalar('select guest_page($1,$2,$3,$4)',[resource,actor,admin,{page:1,limit:5,...opts}])
  assert.equal((await page('exams')).total,0)
  await assert.rejects(db.query('delete from lessons where id=$1',[a.lesson]), /Lesson not empty/)
  const copy = await scalar("select guest_copy_exam($1,$2,'Sao chép')",[b.exam,a.lesson])
  assert.equal(await scalar('select mc_answer from questions q join question_answers qa on qa.question_id=q.id where homework_id=$1',[copy]),'A')
  const doc = (ch,l) => scalar("insert into guest_documents(chapter_id,lesson_id,title,kind,url,size_bytes) values($1,$2,'Đề số 1','THEORY','https://files.example/file.pdf',100) returning id",[ch,l])
  await assert.rejects(doc(a.chapter,b.lesson), /Invalid document/)
  const id = await doc(a.chapter,a.lesson)
  assert.equal((await page('documents',null,false,{q:'de so'})).items[0].url,undefined)
  assert.ok(await scalar('select guest_download($1)',[id]))
  await db.exec('update guest_documents set live=false')
  assert.equal(await scalar('select guest_download($1)',[id]),null)
  assert.equal((await page('documents')).total,0)
  assert.equal((await page('documents',null,true)).items[0].downloads,1)
  const init = (exam,user) => scalar("select init_exam_attempt($1,$2,'test')",[exam,user])
  await assert.rejects(init(a.exam,guest), /INVALID_EXAM/)
  await db.query('update homeworks set is_published=true where id=$1',[a.exam])
  await assert.rejects(init(a.exam,student), /FORBIDDEN/)
  await assert.rejects(init(b.exam,guest), /FORBIDDEN/)
  assert.ok((await init(b.exam,student)).success)
  assert.ok((await init(a.exam,guest)).success)
  const draft = [{questionId:a.question,answer:'A'}]
  assert.ok(await scalar("select update_exam_attempt($1,$2,'test',$3)",[a.exam,guest,JSON.stringify(draft)]))
  const resumed = await init(a.exam,guest)
  assert.ok(resumed.resumed)
  assert.deepEqual(resumed.draftAnswers,draft)
  const submit = () => scalar("select commit_exam_submission($1,$2,'test','[]',$3,10,1,0,10)",[a.exam,guest,JSON.stringify([{question_id:a.question,is_correct:true,score_earned:10}])])
  assert.equal((await submit()).already_submitted,false)
  assert.equal((await submit()).already_submitted,true)
  await assert.rejects(init(a.exam,guest), /ATTEMPT_LIMIT/)
  assert.equal((await page('results',other)).total,0)
  assert.equal((await page('results',guest,false,{scoreBand:'high'})).total,1)
  assert.equal((await page('exams',guest,false,{status:'done'})).total,1)
  await db.query('update profiles set is_locked=true where id=$1',[other])
  await assert.rejects(init(a.exam,other), /FORBIDDEN/)
  await db.exec('set role authenticated')
  await assert.rejects(page('accounts',null,true), /permission denied/)
  console.log('Guest portal DB checks passed')
} catch (e) {
  console.error(e.message,e.detail,e.where,e.position,e.query?.slice(Number(e.position)-90,Number(e.position)+90))
  process.exitCode=1
} finally { await db.close() }
