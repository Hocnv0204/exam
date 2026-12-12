alter table public.profiles add column is_guest boolean not null default false,
  add constraint guest_student check (not is_guest or (role='STUDENT' and class_id is null and balance=0));
alter table public.classes add column is_guest_catalog boolean not null default false,
  add constraint private_catalog check (not is_guest_catalog or
    (not public_listed and grade_block in ('11-Hóa','12-Hóa','11-Toán','12-Toán')));
create unique index guest_grade_subject on public.classes(grade_block) where is_guest_catalog;
insert into public.classes(name,grade_block,is_guest_catalog,public_listed,tuition_fee)
select 'Cổng khách · '||g,g,true,false,0 from unnest(array['11-Hóa','12-Hóa','11-Toán','12-Toán']) g;

-- Virtual membership only for exam checks. No attendance, fees or class rosters.
create view public.exam_memberships as
  select sc.student_id,sc.class_id,sc.status::text as status
  from public.student_classes sc join public.profiles p on p.id=sc.student_id
  join public.classes c on c.id=sc.class_id where not p.is_guest and not c.is_guest_catalog
  union all
  select p.id,c.id,'ACTIVE' from public.profiles p cross join public.classes c
  where p.is_guest and not p.is_locked and c.is_guest_catalog;
revoke all on public.exam_memberships from public,anon,authenticated;
grant select on public.exam_memberships to service_role;

-- Preserve existing exam locking, deadlines, attempt limits and grading code.
-- Fail the migration on schema drift rather than silently skipping an authorization check.
do $$
declare fn text; src text;
begin
  foreach fn in array array['init_exam_attempt','commit_exam_submission','request_exam_attempt',
                             'get_exam_attempt_request_status','decide_exam_attempt_request'] loop
    select pg_get_functiondef(p.oid) into strict src from pg_proc p
      where p.pronamespace='public'::regnamespace and p.proname=fn;
    if strpos(src,'FROM public.student_classes ')=0 then raise exception 'Review membership in %',fn; end if;
    execute replace(replace(src,'FROM public.student_classes WHERE','FROM public.exam_memberships student_classes WHERE'),
      'FROM public.student_classes sc ','FROM public.exam_memberships sc ');
  end loop;
end $$;

-- Keep the existing financial calculations, excluding the four system classes
-- and guest accounts from the totals and attendance breakdown.
do $$
declare src text:=pg_get_functiondef('public.fn_get_dashboard_financial_stats()'::regprocedure);
begin
  if strpos(src,'FROM public.classes;')=0 or strpos(src,'WHERE role = ''STUDENT''')=0
    or strpos(src,'WHERE p.role = ''STUDENT''')=0 then raise exception 'Review dashboard scope'; end if;
  src:=replace(src,'FROM public.classes;','FROM public.classes WHERE NOT is_guest_catalog;');
  src:=replace(src,'WHERE role = ''STUDENT''','WHERE NOT is_guest AND role = ''STUDENT''');
  execute replace(src,'WHERE p.role = ''STUDENT''','WHERE NOT p.is_guest AND p.role = ''STUDENT''');
end $$;

create function public.guard_catalog_identity() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_table_name='profiles' then
    if tg_op='UPDATE' and old.is_guest<>new.is_guest then raise exception 'Immutable account type'; end if;
    if exists(select from classes where id=new.class_id and is_guest_catalog) then raise exception 'Invalid teaching class'; end if;
  else
    if old.is_guest_catalog then raise exception 'Protected system class'; end if;
    if tg_op='DELETE' then return old; end if;
    if new.is_guest_catalog then raise exception 'Immutable class type'; end if;
  end if;
  return new;
end $$;
create trigger catalog_class before update or delete on public.classes for each row execute function public.guard_catalog_identity();
create trigger catalog_profile before insert or update of is_guest,class_id on public.profiles for each row execute function public.guard_catalog_identity();
revoke all on function public.guard_catalog_identity() from public,anon,authenticated;
grant execute on function public.guard_catalog_identity() to service_role;

create function public.guard_guest_enrollment() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if exists(select from profiles where id=new.student_id and is_guest)
    or exists(select from classes where id=new.class_id and is_guest_catalog)
  then raise exception 'Guest catalog is not a teaching class'; end if;
  return new;
end $$;
create trigger guard_guest_enrollment before insert or update on public.student_classes
for each row execute function public.guard_guest_enrollment();

create table public.guest_documents(
  id uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references public.chapters(id) on delete restrict,
  lesson_id uuid references public.lessons(id) on delete restrict,
  title text not null check(length(trim(title)) between 1 and 120),
  kind text not null check(kind in ('THEORY','EXERCISE','REVIEW')),
  url text not null unique,
  size_bytes bigint not null check(size_bytes>0),
  live boolean not null default true,
  downloads bigint not null default 0,
  created_at timestamptz not null default now()
);
create index guest_docs_branch on public.guest_documents(chapter_id,lesson_id,created_at desc);
alter table public.guest_documents enable row level security;
revoke all on public.guest_documents from public,anon,authenticated;
grant all on public.guest_documents to service_role;

create function public.guard_guest_content() returns trigger language plpgsql security definer set search_path=public as $$
declare catalog boolean;
begin
  if tg_table_name='guest_documents' then
    if not exists(select from chapters ch join classes c on c.id=ch.class_id where ch.id=new.chapter_id and c.is_guest_catalog)
      or (new.lesson_id is not null and not exists(select from lessons where id=new.lesson_id and chapter_id=new.chapter_id))
    then raise exception 'Invalid document branch'; end if;
  elsif tg_table_name='chapters' then
    select is_guest_catalog into catalog from classes where id=old.class_id;
    if tg_op='DELETE' then
      if catalog and exists(select from lessons where chapter_id=old.id) then raise exception 'Chapter not empty'; end if;
      return old;
    end if;
    if old.class_id<>new.class_id and (catalog or exists(select from classes where id=new.class_id and is_guest_catalog))
      then raise exception 'Cannot move guest chapter'; end if;
  elsif tg_table_name='lessons' then
    if tg_op<>'INSERT' then
      select c.is_guest_catalog into catalog from chapters ch join classes c on c.id=ch.class_id where ch.id=old.chapter_id;
      if tg_op='DELETE' then
        if catalog and exists(select from homeworks where lesson_id=old.id) then raise exception 'Lesson not empty'; end if;
        return old;
      end if;
      if old.chapter_id<>new.chapter_id and (catalog or exists(select from chapters ch join classes c on c.id=ch.class_id where ch.id=new.chapter_id and c.is_guest_catalog))
        then raise exception 'Cannot move guest lesson'; end if;
    end if;
    if new.is_trial and exists(select from chapters ch join classes c on c.id=ch.class_id where ch.id=new.chapter_id and c.is_guest_catalog)
      then raise exception 'Guest lessons cannot be trial lessons'; end if;
  elsif tg_table_name='homeworks' then
    select c.is_guest_catalog into catalog from lessons l join chapters ch on ch.id=l.chapter_id join classes c on c.id=ch.class_id where l.id=new.lesson_id;
    if catalog and new.type is distinct from 'EXAM' then raise exception 'Guest exams only'; end if;
    if catalog and tg_op='INSERT' then new.is_published:=false; end if;
    if tg_op='UPDATE' and old.lesson_id<>new.lesson_id and catalog is distinct from
      (select c.is_guest_catalog from lessons l join chapters ch on ch.id=l.chapter_id join classes c on c.id=ch.class_id where l.id=old.lesson_id)
      then raise exception 'Copy instead of moving exams'; end if;
  end if;
  return new;
end $$;
create trigger guest_branch before insert or update of chapter_id,lesson_id on public.guest_documents for each row execute function public.guard_guest_content();
create trigger guest_chapter before delete or update of class_id on public.chapters for each row execute function public.guard_guest_content();
create trigger guest_lesson before insert or delete or update of chapter_id,is_trial on public.lessons for each row execute function public.guard_guest_content();
create trigger guest_exam before insert or update of lesson_id,type on public.homeworks for each row execute function public.guard_guest_content();

create function public.guest_download(p_id uuid) returns text language sql security definer set search_path=public as $$
  update guest_documents set downloads=downloads+1 where id=p_id and live returning url
$$;

create function public.guest_copy_exam(p_source uuid,p_lesson uuid,p_title text) returns uuid
language plpgsql security definer set search_path=public as $$
declare dest uuid; q questions%rowtype; old_id uuid;
begin
  if not exists(select from lessons l join chapters ch on ch.id=l.chapter_id join classes c on c.id=ch.class_id
                where l.id=p_lesson and c.is_guest_catalog)
    or not exists(select from questions where homework_id=p_source) then raise exception 'Invalid exam'; end if;
  insert into homeworks(lesson_id,title,type,pdf_path,duration_minutes,pass_score,max_score,max_attempts,max_violations,show_solutions,is_published)
  select p_lesson,p_title,'EXAM',pdf_path,duration_minutes,pass_score,max_score,max_attempts,max_violations,show_solutions,false
    from homeworks where id=p_source returning id into strict dest;
  for q in select * from questions where homework_id=p_source loop
    old_id:=q.id; q.id:=gen_random_uuid(); q.homework_id:=dest;
    insert into questions select q.*;
    insert into question_answers(question_id,mc_answer,tf_answers,sa_answer,sa_tolerance,explanation)
    select q.id,mc_answer,tf_answers,sa_answer,sa_tolerance,explanation from question_answers where question_id=old_id;
  end loop;
  return dest;
end $$;

create function public.guest_fold(t text) returns text language sql immutable security definer set search_path=public as $$
  select translate(lower(normalize(t,NFD)), 'đ'||U&'\0300\0301\0303\0309\0323\0302\0306\031B','d')
$$;
create function public.guest_page(p_resource text,p_actor uuid,p_admin boolean,p_filter jsonb)
returns jsonb language sql stable security definer set search_path=public as $$
with args as (
  select (p_filter->>'page')::int pg,(p_filter->>'limit')::int lim,
    coalesce(p_filter->>'status','') st,guest_fold(coalesce(p_filter->>'q','')) term
), branches as (
  select ch.id, ch.title, jsonb_build_object('classId',c.id,'chapterId',ch.id,
    'grade',left(c.grade_block,2)::int,'subject',split_part(c.grade_block,'-',2)) base
  from chapters ch join classes c on c.id=ch.class_id
  where c.is_guest_catalog and (not p_filter?'classId' or c.id::text=p_filter->>'classId')
    and (not p_filter?'grade' or left(c.grade_block,2)=p_filter->>'grade')
    and (not p_filter?'chapterId' or ch.id::text=p_filter->>'chapterId')
), entries as (
  select d.id,d.created_at,d.downloads popularity,d.live,d.lesson_id,
    concat_ws(' ',d.title,b.title,l.title) searchable,
    b.base||jsonb_build_object('id',d.id,'title',d.title,'kind',d.kind,'lessonId',d.lesson_id,
      'sizeBytes',d.size_bytes,'downloads',d.downloads,'createdAt',d.created_at,'live',d.live)
      ||case when p_admin then jsonb_build_object('url',d.url) else '{}'::jsonb end item
  from guest_documents d join branches b on b.id=d.chapter_id left join lessons l on l.id=d.lesson_id
  where p_resource='documents' and (p_admin or d.live) and (not p_filter?'kind' or d.kind=p_filter->>'kind')
  union all
  select h.id,h.created_at,0,h.is_published,l.id,concat_ws(' ',h.title,b.title,l.title),
    b.base||jsonb_build_object('id',h.id,'title',h.title,'lessonId',l.id,'live',h.is_published,
      'durationMinutes',h.duration_minutes,'createdAt',h.created_at,'maxAttempts',h.max_attempts,
      'questionCount',(select count(*) from questions where homework_id=h.id),'attempts',a.n,'bestScore',a.best)
  from homeworks h join lessons l on l.id=h.lesson_id join branches b on b.id=l.chapter_id
  cross join lateral (select count(*) n,max(total_score) best from submissions where homework_id=h.id and student_id=p_actor and status='SUBMITTED') a
  where p_resource='exams' and h.type='EXAM' and (p_admin or h.is_published)
  union all
  select s.id,s.submitted_at,0,true,l.id,concat_ws(' ',h.title,p.full_name,p.username),
    b.base||jsonb_build_object('id',s.id,'submissionId',s.id,'homeworkId',h.id,'title',h.title,'lessonId',l.id,
      'score',s.total_score,'maxScore',s.max_score,'submittedAt',s.submitted_at,'correctCount',s.correct_count,
      'wrongCount',s.wrong_count,'studentName',p.full_name)
  from submissions s join profiles p on p.id=s.student_id join homeworks h on h.id=s.homework_id
    join lessons l on l.id=h.lesson_id join branches b on b.id=l.chapter_id
  where p_resource='results' and p.is_guest and s.status='SUBMITTED' and (p_admin or s.student_id=p_actor)
    and (not p_filter?'homeworkId' or h.id::text=p_filter->>'homeworkId')
    and (not p_filter?'scoreBand' or p_filter->>'scoreBand'=case when s.total_score>=s.max_score*.8 then 'high'
      when s.total_score>=s.max_score*.5 then 'mid' else 'low' end)
  union all
  select p.id,p.created_at,0,not p.is_locked,null,concat_ws(' ',p.full_name,p.username),
    jsonb_build_object('id',p.id,'username',p.username,'fullName',p.full_name,'isLocked',p.is_locked)
  from profiles p where p_resource='accounts' and p_admin and p.is_guest
), filtered as (
  select e.* from entries e,args where strpos(guest_fold(searchable),term)>0
    and (not p_filter?'lessonId' or lesson_id::text=p_filter->>'lessonId')
    and case st when 'live' then live when 'draft' then not live when 'done' then (item->>'attempts')::int>0
      when 'todo' then (item->>'attempts')::int=0 else true end
), sliced as (
  select item from filtered order by case when p_filter->>'sort'='popular' then popularity end desc,created_at desc,id
    limit (select lim from args) offset (select (pg-1)*lim from args)
)
select jsonb_build_object('items',coalesce((select jsonb_agg(item) from sliced),'[]'::jsonb),
  'total',(select count(*) from filtered),'page',pg,'limit',lim) from args
$$;
revoke all on function public.guard_guest_content(), public.guard_guest_enrollment(), public.guest_download(uuid),
  public.guest_copy_exam(uuid,uuid,text),public.guest_fold(text),public.guest_page(text,uuid,boolean,jsonb) from public,anon,authenticated;
grant execute on function public.guard_guest_content(), public.guard_guest_enrollment(), public.guest_download(uuid),
  public.guest_copy_exam(uuid,uuid,text),public.guest_fold(text),public.guest_page(text,uuid,boolean,jsonb) to service_role;
