import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { adminReview, buildReviewNotice, isFinished, review, InvalidReview } from '../functions/daily-mistake-review/logic.ts'

const { PGlite } = await import(process.env.PGLITE_MODULE ? pathToFileURL(process.env.PGLITE_MODULE).href : '@electric-sql/pglite')
const db = new PGlite()
const student = '00000000-0000-0000-0000-000000000001'
const rpc = async (action, input = {}) => (await db.query(
  'select daily_mistake_review($1,$2,$3) as state', [student, action, JSON.stringify(input)]
)).rows[0].state
const call = body => review(body, rpc)
const start = () => call({ action: 'start' })
const answer = (s, value) => call({ action: 'answer', day: s.day, id: s.question.id, value, correct: true })
const migrate = await readFile(new URL('../migrations/20261218010000_daily_mistake_review.sql', import.meta.url),'utf8')
const adminSql = await readFile(new URL('../migrations/20261222000000_daily_review_admin.sql', import.meta.url),'utf8')
const subjects = await readFile(new URL('../migrations/20261218020000_daily_review_subjects.sql', import.meta.url),'utf8')
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create table profiles(id uuid primary key, role text, is_guest boolean, is_locked boolean, full_name text default 'An <b>', username text default 'an');
  create table student_classes(student_id uuid,class_id int,status text);
  create table classes(id int,grade_block text,name text generated always as ('Lớp '||grade_block) stored);
  insert into classes values (1,'Toán-11'),(2,'Hóa-12'),(3,'Toán-12');
  create table lessons(id int,chapter_id int,is_trial boolean);
  create table chapters(id int,class_id int);
  create table homeworks(id int,lesson_id int,type text,is_published boolean,show_solutions boolean);
  create table homework_targets(homework_id int,student_id uuid);
  create table submissions(id int,student_id uuid,homework_id int,status text,is_trial boolean, submitted_at timestamptz,attempt_no int);
  create table submission_answers(submission_id int,question_id uuid,is_correct boolean);
  create table question_bank(id int,difficulty text);
  create table questions(id uuid primary key,homework_id int,question_bank_id int,question_type text,
    content text,options jsonb,statements jsonb,prompt text);
  create table question_answers(question_id uuid,mc_answer text,tf_answers jsonb,explanation text);
  insert into profiles values ('${student}','STUDENT',false,false);
  insert into student_classes values ('${student}',1,'ACTIVE');
  insert into lessons values(1,1,false); insert into chapters values(1,1);
  insert into homeworks values (1,1,'PRACTICE',true,true);
  insert into submissions values (1,'${student}',1,'SUBMITTED',false,now(),1);
  insert into question_bank values (1,'VAN_DUNG');
  ${migrate}
`)
async function seed(m,t) {
  await db.exec(`
    truncate student_daily_mistakes,student_mistake_progress,questions,question_answers,submission_answers;
    insert into questions select md5(n::text)::uuid,1,null,
      case when n<=${m} then 'MULTIPLE_CHOICE' else 'TRUE_FALSE' end,'Question '||n,
      '[{"id":"B","text":"two","isTrue":true},{"id":"A","text":"one"},{"id":"C","text":"three"},{"id":"D","text":"four"}]',null,
      '{"difficulty":"NHAN_BIET","mcAnswer":"A","explanation":"hidden"}'
      from generate_series(1,${m+t}) n;
    insert into question_answers select id,'A','{"s1":true,"s2":false,"s3":true,"s4":false}','Solution' from questions;
    insert into submission_answers select 1,id,false from questions;
  `)
}
try {
  await seed(2,1)
  const original = await start()
  await answer(original,'A')
  await db.exec(subjects)
  assert.equal((await start()).done,1)
  assert.equal((await rpc('status')).subject,'Toán')
  await seed(0,0)
  assert.equal((await db.query(`select has_function_privilege('authenticated','daily_mistake_review(uuid,text,jsonb)','EXECUTE') as allowed`)).rows[0].allowed,false)
  await db.exec('set role service_role')
  assert.equal((await start()).total,0)
  await db.exec('reset role')
  for (const [m,t,mc,total] of [[0,0,0,0],[28,9,16,20],[27,2,18,20],[12,15,12,20],[0,22,0,20],[7,4,7,11],[5,0,5,5]]) {
    await seed(m,t)
    const status = await rpc('status')
    assert.deepEqual([status.mc,status.total],[mc,total])
    assert.equal((await db.query('select * from student_daily_mistakes')).rows.length,0)
    const s = await start()
    assert.deepEqual([s.mc,s.total],[mc,total])
    assert.deepEqual(await start(),s)
    assert.doesNotMatch(JSON.stringify(s),/isTrue|explanation|hidden|mcAnswer|Solution|"key"/)
  }
  await seed(1,1)
  let s = await start()
  assert.equal(s.question.choices.A,'one')
  await assert.rejects(answer(s,''),InvalidReview)
  assert.deepEqual(await call({action:'answer',id:s.question.id,day:'2001-01-01',value:'A'}),{stale:true})
  const [first,duplicate] = await Promise.all([answer(s,'A'),answer(s,'B')])
  assert.deepEqual(first,duplicate)
  assert.equal(first.done,1)
  assert.equal(first.feedback.explanation,'Solution')
  s = await start()
  assert.equal(s.question.type,'TRUE_FALSE')
  await assert.rejects(answer(s,{A:true}),InvalidReview)
  const wrong = {A:true,B:false,C:true,D:true}
  const right = {...wrong,D:false}
  const end = await answer(s,wrong)
  assert.deepEqual([end.done,end.correct,end.question,end.feedback.correct],[2,1,null,false])
  assert.deepEqual(end.feedback.key,right)
  assert.equal((await start()).question,null)
  const nextDay = () => db.exec(`update student_daily_mistakes set practice_day=practice_day-1;
    update student_mistake_progress set last_day=last_day-1;`)
  for (let n=2;n<=5;n++) {
    await nextDay()
    s = await start()
    assert.deepEqual([s.total,s.question.attempt],[1,n])
    assert.equal((await answer(s,wrong)).exhausted,n===5?1:0)
  }
  await nextDay()
  assert.equal((await start()).total,0)
  await seed(0,1)
  await db.exec(`insert into student_mistake_progress select '${student}',id,4,false,current_date-1 from questions`)
  assert.equal((await answer(await start(),right)).correct,1)
  await nextDay()
  assert.equal((await start()).total,0)
  await seed(3,0)
  await db.exec(`update questions set prompt='not JSON' where content='Question 1';
    update questions set prompt='{"difficulty":"VAN_DUNG_CAO"}' where content='Question 2';
    update questions set options=null where content='Question 3'`)
  assert.equal((await start()).total,0)
  await seed(1,0)
  await db.exec(`insert into homework_targets values(1,gen_random_uuid())`)
  assert.equal((await start()).total,0)
  await db.exec(`truncate homework_targets; update homeworks set type='EXAM'`)
  assert.equal((await start()).total,0)
  await db.exec(`update homeworks set type='PRACTICE'`)
  await seed(1,0)
  s = await start()
  await db.exec(`update questions set content='Changed'`)
  assert.deepEqual(await answer(s,'A'),{stale:true})
  assert.equal((await start()).total,0)
  await seed(1,0)
  await db.exec(`update homeworks set show_solutions=false`)
  assert.equal((await start()).total,0)
  await db.exec(`update homeworks set show_solutions=true; update questions set question_bank_id=1`)
  assert.equal((await start()).total,0)
  await db.exec(`update questions set question_bank_id=null;
    insert into submissions values (2,'${student}',1,'SUBMITTED',false,now(),2);
    insert into submission_answers select 2,id,true from questions;`)
  assert.equal((await start()).total,0)
  await db.exec(`update submissions set status='DRAFT' where id=2`)
  s=await start()
  await db.exec(`update student_classes set status='PAUSED'`)
  assert.deepEqual(await answer(s,'A'),{stale:true})
  await seed(44,12)
  await db.exec(`
    update student_classes set status='ACTIVE';
    insert into student_classes values ('${student}',2,'ACTIVE'),('${student}',3,'ACTIVE');
    insert into chapters values(2,2),(3,3);
    insert into lessons values(2,2,false),(3,3,false);
    insert into homeworks values(2,2,'PRACTICE',true,true),(3,3,'PRACTICE',true,true);
    insert into submissions values (3,'${student}',2,'SUBMITTED',false,now(),1),(4,'${student}',3,'SUBMITTED',false,now(),1);
    update questions set homework_id=case when split_part(content,' ',2)::int%2=0 then 2
      when split_part(content,' ',2)::int%3=0 then 3 else 1 end;
    update submission_answers a set submission_id=q.homework_id+1 from questions q
      where q.id=a.question_id and q.homework_id>1;
  `)
  const menu = await rpc('status')
  assert.equal(menu.subjects.length,2)
  assert.equal(menu.total,40)
  assert.ok(menu.subjects.every(m=>m.mc===16 && m.total===20))
  assert.deepEqual(await start(),menu)
  const math = await call({action:'start',subject:'Toán'})
  assert.equal((await db.query('select * from student_daily_mistakes')).rows.length,20)
  assert.deepEqual(await call({action:'start',subject:'Văn'}),{stale:true})
  assert.deepEqual(await call({action:'answer',subject:'Hóa',day:math.day,id:math.question.id,value:'A'}),{stale:true})
  let chem = await call({action:'start',subject:'Hóa'})
  for(let i=0;i<20;i++){
    assert.equal(chem.subject,'Hóa')
    assert.equal(Number(chem.question.text.split(' ')[1])%2,0)
    chem = await answer(chem,i<16?'A':right)
  }
  assert.equal(chem.question,null)
  assert.deepEqual(await call({action:'start',subject:'Toán'}),math)
  const progress = await rpc('status')
  assert.equal(progress.done,20)
  assert.equal(progress.subjects.find(m=>m.subject==='Toán').done,0)
  assert.equal(progress.subjects.find(m=>m.subject==='Hóa').done,20)
  // Admin notice and read model, checked against answers recorded above.
  await db.exec(adminSql)
  for (const fn of ['claim_review_notice(uuid,date,text)','admin_review_history(uuid,date,date)','admin_review_detail(uuid,date,text)']) {
    const { rows: [r] } = await db.query(`select has_function_privilege('authenticated',$1,'EXECUTE') a, has_function_privilege('service_role',$1,'EXECUTE') s`,[fn])
    assert.deepEqual(r,{a:false,s:true})
  }
  const admin = body => adminReview({studentId:student,...body}, async (name,args) => {
    const keys = Object.keys(args)
    return (await db.query(`select ${name}(${keys.map((k,i)=>`${k}=>$${i+1}`)}) as r`,Object.values(args))).rows[0].r
  })
  const claim = async subject => (await db.query('select claim_review_notice($1,$2,$3) r',[student,chem.day,subject])).rows[0].r
  assert.equal(isFinished(chem),true)
  assert.equal(isFinished(math),false)
  assert.equal(isFinished({stale:true}),false)
  assert.equal(await claim('Toán'),null)
  assert.equal(await claim('Văn'),null)
  const notices = (await Promise.all([claim('Hóa'),claim('Hóa')])).filter(Boolean)
  assert.equal(notices.length,1)
  assert.deepEqual([notices[0].total,notices[0].correct,notices[0].exhausted,notices[0].classes],[20,20,0,'Lớp Hóa-12'])
  const text = buildReviewNotice({...notices[0],correct:14,exhausted:2,finishedAt:'2026-12-22T17:05:00Z'},'2026-12-23','Hóa')
  assert.match(text,/An &lt;b&gt;<\/b> \(an\)/)
  assert.match(text,/ngày 23\/12\/2026/)
  assert.match(text,/đúng 14\/20 câu/)
  assert.match(text,/Cần ôn lại: 4 · Hết 5 lượt: 2/)
  assert.match(text,/00:05 giờ VN/)
  const range = {action:'history',from:chem.day,to:chem.day}
  const list = await admin(range)
  assert.equal(list.more,false)
  assert.deepEqual(list.items.map(x=>[x.subject,x.done,x.total,x.correct]),[['Hóa',20,20,20],['Toán',0,20,0]])
  assert.deepEqual((await admin({...range,studentId:'00000000-0000-0000-0000-000000000009'})).items,[])
  assert.deepEqual((await admin({...range,from:'2001-01-01',to:'2001-12-31'})).items,[])
  const detail = {action:'detail',day:chem.day,subject:'Hóa'}
  const { items } = await admin(detail)
  assert.equal(items.length,20)
  assert.deepEqual([items[0].type,items[0].value,items[0].key,items[0].choices.A,items[0].correct],['MULTIPLE_CHOICE','A','A','one',true])
  assert.deepEqual([items[16].type,items[16].value,items[16].key],['TRUE_FALSE',right,right])
  assert.equal((await admin({...detail,subject:'Toán'})).items[0].correct,null)
  for (const bad of [{...range,from:'2026-02-30'},{...range,from:'9999-01-01'},{...range,studentId:'x'},{...detail,subject:''},{action:'answer'}]) {
    await assert.rejects(admin(bad),InvalidReview)
  }
  await db.exec('delete from question_answers; delete from questions')
  const gone = (await admin(detail)).items
  assert.deepEqual([gone.length,gone[0].text,gone[0].choices,gone[0].correct],[20,null,null,true])
  await db.exec(`update profiles set is_guest=true`)
  await assert.rejects(start(),/Forbidden/)
  console.log('PASS: daily selection, access, grading, rollover, retries and attempt cap')
} finally { await db.close() }
