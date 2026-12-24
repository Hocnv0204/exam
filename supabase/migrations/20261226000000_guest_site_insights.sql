-- Số liệu cho Tổng quan, Kết quả, Tài khoản, Chi tiết đề của Site khách.
-- Chỉ thêm cột, view và hàm; guest_page chỉ đổi cách tính điểm trung bình của đề nên FE cũ vẫn chạy.

alter table public.guest_events
  add column homework_id uuid references public.homeworks(id) on delete set null,
  add constraint guest_events_homework_check check(kind='practice' or homework_id is null);
create index idx_guest_events_homework on public.guest_events(homework_id) where homework_id is not null;

-- Lượt luyện theo từng đề chỉ đo được từ lúc migration này chạy.
alter table public.guest_analytics_meta add column exam_practice_since timestamptz not null default now();

drop function public.guest_record_event(text,uuid,uuid);
create function public.guest_record_event(p_kind text,p_event_id uuid,p_document_id uuid default null,p_homework_id uuid default null)
returns boolean language plpgsql security definer set search_path=public as $$
declare v_inserted boolean:=false;
begin
  if p_event_id is null then raise exception 'INVALID_EVENT'; end if;
  if p_kind='download' then
    if p_homework_id is not null then raise exception 'INVALID_EVENT'; end if;
    if p_document_id is null or not exists(select from guest_documents where id=p_document_id) then raise exception 'INVALID_DOCUMENT'; end if;
  elsif p_kind='practice' then
    if p_document_id is not null then raise exception 'INVALID_EVENT'; end if;
    if p_homework_id is not null and not exists(select from homeworks h join lessons l on l.id=h.lesson_id
      join chapters ch on ch.id=l.chapter_id join classes c on c.id=ch.class_id
      where h.id=p_homework_id and h.type='EXAM' and c.is_guest_catalog) then raise exception 'INVALID_EXAM'; end if;
  elsif p_kind='exam_start' then
    if p_document_id is not null or p_homework_id is not null then raise exception 'INVALID_EVENT'; end if;
    if not exists(select from exam_sessions es join profiles p on p.id=es.student_id join homeworks h on h.id=es.homework_id
      join lessons l on l.id=h.lesson_id join chapters ch on ch.id=l.chapter_id join classes c on c.id=ch.class_id
      where es.id=p_event_id and p.is_guest and h.type='EXAM' and c.is_guest_catalog) then raise exception 'INVALID_EXAM_SESSION'; end if;
  else raise exception 'INVALID_KIND'; end if;

  insert into guest_events(kind,event_id,document_id,homework_id) values(p_kind,p_event_id,p_document_id,p_homework_id)
    on conflict(kind,event_id) do nothing returning true into v_inserted;
  return coalesce(v_inserted,false);
end $$;

-- Ngày bắt đầu theo giờ Việt Nam, giống guest_analytics.
create function public.guest_period_start(p_period text) returns timestamptz
language sql stable security definer set search_path=public as $$
  select case when p_period in ('today','7d','30d') then
    (date_trunc('day',now() at time zone 'Asia/Ho_Chi_Minh')
      -case p_period when '7d' then interval '6 days' when '30d' then interval '29 days' else interval '0' end)
      at time zone 'Asia/Ho_Chi_Minh' else '-infinity'::timestamptz end
$$;

create function public.guest_visit_buckets(p_period text,p_now timestamptz) returns jsonb
language sql stable security definer set search_path=public as $$
with span as (
  select u,('1 '||u)::interval step,now_local,case p_period
    when 'today' then date_trunc('day',now_local)
    when '7d' then date_trunc('day',now_local)-interval '6 days'
    when '30d' then date_trunc('day',now_local)-interval '29 days'
    else date_trunc('week',coalesce((select min(created_at) from guest_visits) at time zone 'Asia/Ho_Chi_Minh',now_local)) end from_local
  from (select case p_period when 'today' then 'hour' when 'all' then 'week' else 'day' end u,
    p_now at time zone 'Asia/Ho_Chi_Minh' now_local) x
)
select jsonb_build_object('bucketUnit',u,'buckets',(
  select jsonb_agg(jsonb_build_object('start',b at time zone 'Asia/Ho_Chi_Minh','visits',(
    select count(*) from guest_visits v where v.created_at>=b at time zone 'Asia/Ho_Chi_Minh'
      and v.created_at<(b+step) at time zone 'Asia/Ho_Chi_Minh' and v.created_at<=p_now)) order by b)
  from generate_series(from_local,now_local,step) b)) from span
$$;

do $$
declare src text:=pg_get_functiondef('public.guest_analytics(text)'::regprocedure); anchor text:='if p_period = ''all'' then';
begin
  if (length(src)-length(replace(src,anchor,'')))/length(anchor)<>1 then raise exception 'Unexpected guest_analytics definition'; end if;
  execute replace(src,anchor,'v_result := v_result || public.guest_visit_buckets(p_period, v_now);'||chr(10)||'  '||anchor);
end $$;

-- Nơi duy nhất định nghĩa "bài chính thức đã nộp của khách" và điểm thang 10.
-- Bài còn câu tự luận chưa chấm mới có điểm tạm: vẫn là một bài nộp nhưng mark null, không vào trung bình hay nhóm điểm.
create view public.guest_marks as
  select s.id,s.student_id,p.full_name,p.username,s.homework_id,h.title,h.lesson_id,l.chapter_id,ch.class_id,c.grade_block,
    s.total_score,s.max_score,s.correct_count,s.wrong_count,s.submitted_at,nullif(s.duration_seconds_taken,0) seconds,
    case when not w.pending then 10.0*s.total_score/nullif(s.max_score,0) end mark,w.pending
  from public.submissions s join public.profiles p on p.id=s.student_id join public.homeworks h on h.id=s.homework_id
    join public.lessons l on l.id=h.lesson_id join public.chapters ch on ch.id=l.chapter_id join public.classes c on c.id=ch.class_id
    cross join lateral (select exists(select from public.submission_answers a where a.submission_id=s.id and a.grading_status='PENDING') pending) w
  where s.status='SUBMITTED' and p.is_guest and h.type='EXAM' and c.is_guest_catalog;
revoke all on public.guest_marks from public,anon,authenticated;
grant select on public.guest_marks to service_role;

-- Điểm trung bình ở danh sách đề khớp với chi tiết đề.
do $$
declare src text:=pg_get_functiondef('public.guest_page(text,uuid,boolean,jsonb)'::regprocedure);
  anchor text:='round(avg(10.0*s.total_score/nullif(s.max_score,0)),2) average';
begin
  if (length(src)-length(replace(src,anchor,'')))/length(anchor)<>1 then raise exception 'Unexpected guest_page definition'; end if;
  execute replace(src,anchor,'(select round(avg(mark),2) from guest_marks where p_admin and homework_id=h.id) average');
end $$;

create function public.guest_mark_bins(p_marks numeric[]) returns jsonb
language sql immutable security definer set search_path=public as $$
  select jsonb_agg((select count(*) from unnest(p_marks) m where m is not null and least(9,floor(m))=b) order by b) from generate_series(0,9) b
$$;

-- Danh sách, tóm tắt và tệp xuất dùng chung một bộ lọc. bins bỏ qua lọc theo điểm
-- để biểu đồ vẫn đủ cột sau khi bấm vào một cột.
create function public.guest_results(p_filter jsonb) returns jsonb
language sql stable security definer set search_path=public as $$
with args as (
  select (p_filter->>'page')::int pg,(p_filter->>'limit')::int lim,guest_fold(coalesce(p_filter->>'q','')) term,
    guest_period_start(p_filter->>'period') since
), found as (
  select m.*,case when m.mark is not null then least(9,floor(m.mark))::int end bin,t.code,t.name track_name
  from guest_marks m cross join args left join guest_tracks t on t.class_id=m.class_id
  where m.submitted_at>=since and strpos(guest_fold(concat_ws(' ',m.title,m.full_name,m.username)),term)>0
    and (not p_filter?'classId' or m.class_id::text=p_filter->>'classId')
    and (not p_filter?'grade' or left(m.grade_block,2)=p_filter->>'grade' or t.class_id is not null)
    and (not p_filter?'chapterId' or m.chapter_id::text=p_filter->>'chapterId')
    and (not p_filter?'lessonId' or m.lesson_id::text=p_filter->>'lessonId')
    and (not p_filter?'homeworkId' or m.homework_id::text=p_filter->>'homeworkId')
    and (not p_filter?'studentId' or m.student_id::text=p_filter->>'studentId')
    and (not p_filter?'id' or m.id::text=p_filter->>'id')
), matched as (
  select * from found where (not p_filter?'scoreBin' or bin=(p_filter->>'scoreBin')::int)
    and (not p_filter?'scoreBand' or p_filter->>'scoreBand'=case when mark>=8 then 'high' when mark>=5 then 'mid' when mark<5 then 'low' end)
), sliced as (
  select * from matched order by submitted_at desc,id limit (select lim from args) offset (select (pg-1)*lim from args)
)
select jsonb_build_object('items',coalesce((select jsonb_agg(jsonb_build_object(
    'classId',class_id,'chapterId',chapter_id,'lessonId',lesson_id,
    'grade',case when code is null then left(grade_block,2)::int end,'subject',case when code is null then split_part(grade_block,'-',2) end,
    'track',case when code is not null then jsonb_build_object('code',code,'name',track_name) end,
    'id',id,'submissionId',id,'homeworkId',homework_id,'title',title,'score',total_score,'maxScore',max_score,'mark',round(mark,2),'pending',pending,
    'submittedAt',submitted_at,'correctCount',correct_count,'wrongCount',wrong_count,'durationSeconds',seconds,
    'studentId',student_id,'studentName',full_name,'username',username) order by submitted_at desc,id) from sliced),'[]'::jsonb),
  'total',(select count(*) from matched),'page',pg,'limit',lim,
  'summary',(select jsonb_build_object('submissions',count(*),'guests',count(distinct student_id),'average',round(avg(mark),2),
    'belowFive',count(*) filter(where mark<5),'belowFiveGuests',count(distinct student_id) filter(where mark<5)) from matched)
    ||jsonb_build_object('bins',(select guest_mark_bins(array_agg(mark)) from found)))
from args
$$;

create function public.guest_last_active(p_actor uuid) returns timestamptz
language sql stable security definer set search_path=public as $$
  select greatest(
    (select max(created_at) from user_activity_logs where user_id=p_actor and action='LOGIN'),
    (select max(submitted_at) from guest_marks where student_id=p_actor),
    (select max(created_at) from guest_practice_results where actor=p_actor),
    (select max(viewed_at) from guest_learning_items where actor=p_actor))
$$;

create function public.guest_accounts(p_filter jsonb) returns jsonb
language sql stable security definer set search_path=public as $$
with args as (
  select (p_filter->>'page')::int pg,(p_filter->>'limit')::int lim,coalesce(p_filter->>'sort','new') sort,
    guest_fold(coalesce(p_filter->>'q','')) term
), people as materialized (
  select p.id,p.username,p.full_name,p.is_locked,p.created_at,guest_last_active(p.id) active_at,m.n,m.average
  from profiles p cross join args
  cross join lateral (select count(*) n,round(avg(mark),2) average from guest_marks where student_id=p.id) m
  where p.is_guest and strpos(guest_fold(concat_ws(' ',p.full_name,p.username)),term)>0
), matched as (
  select * from people where case p_filter->>'status' when 'locked' then is_locked
    when 'never' then not is_locked and active_at is null when 'active' then not is_locked and active_at is not null else true end
), sliced as (
  select matched.*,row_number() over(order by case when sort='active' then active_at end desc nulls last,
    case when sort='submissions' then n end desc,case when sort='title' then guest_fold(full_name) end,created_at desc,id) place
  from matched,args order by place limit (select lim from args) offset (select (pg-1)*lim from args)
)
select jsonb_build_object('items',coalesce((select jsonb_agg(jsonb_build_object('id',id,'username',username,'fullName',full_name,
    'isLocked',is_locked,'createdAt',created_at,'lastActiveAt',active_at,'submissions',n,'average',average) order by place) from sliced),'[]'::jsonb),
  'total',(select count(*) from matched),'page',pg,'limit',lim) from args
$$;

create function public.guest_account_detail(p_id uuid) returns jsonb
language sql stable security definer set search_path=public as $$
with marks as (select * from guest_marks where student_id=p_id),
answered as (
  select h.lesson_id,null::text lesson,a.is_correct ok from marks m join submission_answers a on a.submission_id=m.id
    join homeworks h on h.id=m.homework_id where a.grading_status is distinct from 'PENDING'
  union all
  select (q->>'lessonId')::uuid,q->>'lesson',(q->>'correct')::boolean
    from guest_practice_results r cross join lateral jsonb_array_elements(r.summary->'questions') q where r.actor=p_id
)
select jsonb_build_object('id',p.id,'username',p.username,'fullName',p.full_name,'isLocked',p.is_locked,'createdAt',p.created_at,
  'lastActiveAt',guest_last_active(p.id),
  'stats',(select jsonb_build_object('submissions',count(*),'exams',count(distinct homework_id),'average',round(avg(mark),2),
    'best',round(max(mark),2)) from marks)
    ||jsonb_build_object('practices',(select count(*) from guest_practice_results where actor=p_id)),
  'days',guest_daily_days(p_id),
  -- Đủ để vẽ xu hướng; danh sách đầy đủ xem ở Kết quả thi.
  'trend',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'mark',round(mark,2),'submittedAt',submitted_at)
    order by submitted_at,id),'[]'::jsonb) from (select * from marks where mark is not null order by submitted_at desc,id desc limit 30) x),
  'lessons',(select coalesce(jsonb_agg(jsonb_build_object('lessonId',lesson_id,'name',name,'correct',ok,'total',n) order by ok::numeric/n,n desc,lesson_id),'[]'::jsonb)
    from (select a.lesson_id,coalesce(max(l.title),max(a.lesson)) name,count(*) filter(where a.ok) ok,count(*) n
      from answered a left join lessons l on l.id=a.lesson_id group by 1 order by count(*) filter(where a.ok)::numeric/count(*),count(*) desc,1 limit 50) x),
  'documents',(select coalesce(jsonb_agg(jsonb_build_object('id',document_id,'title',title,'page',page,'viewedAt',viewed_at)
    order by viewed_at desc,document_id),'[]'::jsonb) from (select i.document_id,d.title,i.page,i.viewed_at
    from guest_learning_items i join guest_documents d on d.id=i.document_id
    where i.actor=p_id and i.viewed_at is not null order by i.viewed_at desc,i.document_id limit 10) x))
from profiles p where p.id=p_id and p.is_guest
$$;

create function public.guest_exam_detail(p_id uuid) returns jsonb
language sql stable security definer set search_path=public as $$
with marks as (select * from guest_marks where homework_id=p_id)
select jsonb_build_object('id',h.id,'title',h.title,'live',h.is_published,'allowGuestPractice',h.allow_guest_practice,
  'durationMinutes',h.duration_minutes,'maxAttempts',h.max_attempts,'createdAt',h.created_at,
  'questionCount',(select count(*) from questions where homework_id=h.id),
  'classId',c.id,'chapterId',ch.id,'lessonId',l.id,'open',guest_open_chapter(ch.id),
  'stats',(select jsonb_build_object('submissions',count(*),'guests',count(distinct student_id),'average',round(avg(mark),2),
    'best',round(max(mark),2),'averageSeconds',round(avg(seconds)),'bins',guest_mark_bins(array_agg(mark))) from marks),
  -- Mọi bài làm, kể cả bài đang làm dở và của học sinh lớp: xóa đề sẽ mất hết.
  'attempts',(select count(*) from submissions where homework_id=h.id)
    +(select count(*) from exam_sessions where homework_id=h.id and status='ACTIVE'),
  'practices',(select count(*) from guest_events where homework_id=h.id),
  'practiceSince',(select exam_practice_since from guest_analytics_meta where id=1),
  'hardest',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'number',question_number,'prompt',prompt,'content',content,'wrong',wrong,'total',n)
    order by wrong::numeric/n desc,question_number,id),'[]'::jsonb) from (
    select q.id,q.question_number,q.prompt,q.content,count(*) filter(where not a.is_correct) wrong,count(*) n
    from marks m join submission_answers a on a.submission_id=m.id join questions q on q.id=a.question_id
    where a.grading_status is distinct from 'PENDING' group by q.id having count(*) filter(where not a.is_correct)>0
    order by count(*) filter(where not a.is_correct)::numeric/count(*) desc,q.question_number,q.id limit 5) x))
from homeworks h join lessons l on l.id=h.lesson_id join chapters ch on ch.id=l.chapter_id join classes c on c.id=ch.class_id
where h.id=p_id and h.type='EXAM' and c.is_guest_catalog
$$;

create function public.guest_move_exam(p_id uuid,p_lesson uuid) returns boolean
language plpgsql security definer set search_path=public as $$
begin
  if not exists(select from lessons l join chapters ch on ch.id=l.chapter_id join classes c on c.id=ch.class_id
    where l.id=p_lesson and c.is_guest_catalog) then raise exception 'INVALID_LESSON'; end if;
  update homeworks h set lesson_id=p_lesson from lessons l join chapters ch on ch.id=l.chapter_id join classes c on c.id=ch.class_id
    where h.id=p_id and h.type='EXAM' and l.id=h.lesson_id and c.is_guest_catalog;
  return found;
end $$;

do $$
declare fn regprocedure;
begin
  foreach fn in array array['guest_record_event(text,uuid,uuid,uuid)','guest_period_start(text)','guest_visit_buckets(text,timestamptz)',
    'guest_analytics(text)','guest_mark_bins(numeric[])','guest_results(jsonb)','guest_last_active(uuid)','guest_accounts(jsonb)',
    'guest_account_detail(uuid)','guest_exam_detail(uuid)','guest_move_exam(uuid,uuid)']::regprocedure[] loop
    execute format('revoke all on function %s from public,anon,authenticated',fn);
    execute format('grant execute on function %s to service_role',fn);
  end loop;
end $$;
