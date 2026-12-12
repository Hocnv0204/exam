alter table public.homeworks add column allow_guest_practice boolean not null default false;

create function public.guard_guest_practice() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  if new.allow_guest_practice and (new.type is distinct from 'EXAM' or not exists (
    select from lessons l join chapters ch on ch.id=l.chapter_id join classes c on c.id=ch.class_id
    where l.id=new.lesson_id and c.is_guest_catalog
  )) then raise exception 'Guest exams only'; end if;
  return new;
end $$;
create trigger guard_guest_practice before insert or update of allow_guest_practice,lesson_id,type on public.homeworks
for each row execute function public.guard_guest_practice();

create table public.guest_learning_items (
  actor uuid references public.profiles on delete cascade,
  document_id uuid references public.guest_documents on delete cascade,
  favorite boolean not null default false,
  page integer check(page between 1 and 100000),
  viewed_at timestamptz,
  primary key(actor,document_id)
);
create table public.guest_practice_results (
  id uuid primary key,
  actor uuid not null references public.profiles on delete cascade,
  daily_date date,
  summary jsonb not null,
  created_at timestamptz not null default now(),
  unique(actor,daily_date)
);
create index guest_results_recent on public.guest_practice_results(actor,created_at desc);
create function public.guest_daily_days(p_actor uuid) returns jsonb
language sql stable security definer set search_path=public as $$
  select coalesce(jsonb_agg(daily_date order by daily_date desc),'[]'::jsonb)
  from guest_practice_results where actor=p_actor and daily_date is not null
$$;
-- Anonymous anti-replay keys and short-lived request counters, never answers or scores.
create table public.guest_practice_limits (
  key text primary key, expires_at timestamptz not null, hits integer not null default 1
);
create index guest_limits_expiry on public.guest_practice_limits(expires_at);
alter table public.guest_learning_items enable row level security;
alter table public.guest_practice_results enable row level security;
alter table public.guest_practice_limits enable row level security;
revoke all on public.guest_learning_items,public.guest_practice_results,public.guest_practice_limits from public,anon,authenticated;
grant select,insert,update on public.guest_learning_items to service_role;
grant select,insert on public.guest_practice_results to service_role;

create function public.guest_claim(p_key text,p_once boolean) returns boolean
language plpgsql security definer set search_path=public as $$
declare n integer;
begin
  delete from guest_practice_limits where expires_at<now();
  insert into guest_practice_limits(key,expires_at)
    values(case when p_once then 'ticket:' else 'rate:' end || p_key,
      now()+case when p_once then interval '125 minutes' else interval '1 minute' end)
    on conflict(key) do update set hits=guest_practice_limits.hits+1
      where not p_once and guest_practice_limits.hits<40 returning hits into n;
  return n is not null;
end $$;

-- This RPC returns answer keys to the grading service ONLY. Public responses are projected separately.
create function public.guest_practice_pool(p_exam uuid,p_grade integer,p_day date,p_ids uuid[])
returns jsonb language sql stable security definer set search_path=public as $$
with eligible as (
  select q.id,q.question_number,q.question_type,q.prompt,q.content,q.options,q.statements,q.points,h.id homework_id,h.title,
    h.show_solutions,h.deadline,l.id lesson_id,l.title lesson,ch.id chapter_id,c.id class_id,c.grade_block,
    a.mc_answer,a.tf_answers,a.sa_answer,a.sa_tolerance,a.explanation,
    case when p_exam is null then md5(q.id::text||p_day::text) end ordering,
    row_number() over(partition by case when p_exam is null then md5(q.prompt) else q.id::text end order by q.id) copy_no
  from classes c join chapters ch on ch.class_id=c.id join lessons l on l.chapter_id=ch.id
  join homeworks h on h.lesson_id=l.id join questions q on q.homework_id=h.id
  join question_answers a on a.question_id=q.id
  where c.is_guest_catalog and h.is_published and h.allow_guest_practice and h.type='EXAM'
    and (h.deadline is null or h.deadline>now())
    and ((p_exam is not null and h.id=p_exam) or
      (p_exam is null and p_grade in (11,12) and left(c.grade_block,2)=p_grade::text
        and p_day=(now() at time zone 'Asia/Ho_Chi_Minh')::date and p_ids is null))
    and (p_ids is null or q.id=any(p_ids))
    and q.prompt !~ '^Câu hỏi số [0-9]+$'
    and ((q.question_type='MULTIPLE_CHOICE' and a.mc_answer is not null)
      or (q.question_type='TRUE_FALSE' and a.tf_answers is not null)
      or (q.question_type='SHORT_ANSWER' and a.sa_answer is not null))
), selected as (
  select * from eligible where copy_no=1 order by ordering,question_number,id
  limit case when p_exam is null then 5 else 301 end
)
select coalesce(jsonb_agg(to_jsonb(e) order by ordering,question_number,id),'[]'::jsonb) from selected e
$$;

-- Extend the existing projection, retaining its filtering, pagination and role checks.
do $$
declare src text:=pg_get_functiondef('public.guest_page(text,uuid,boolean,jsonb)'::regprocedure);
begin
  if strpos(src,'''durationMinutes'',h.duration_minutes')=0 or strpos(src,'where strpos(guest_fold(searchable),term)>0')=0
    then raise exception 'Unexpected guest_page definition'; end if;
  src:=replace(src,'''durationMinutes'',h.duration_minutes',
    '''allowGuestPractice'',h.allow_guest_practice and (p_admin or h.deadline is null or h.deadline>now()),''durationMinutes'',h.duration_minutes');
  if strpos(src,'''sizeBytes'',d.size_bytes')=0 then raise exception 'Unexpected document projection'; end if;
  src:=replace(src,'''sizeBytes'',d.size_bytes',
    '''learning'',(select jsonb_build_object(''favorite'',m.favorite,''page'',m.page,''viewed'',m.viewed_at)
       from guest_learning_items m where m.actor=p_actor and m.document_id=d.id),''sizeBytes'',d.size_bytes');
  src:=replace(src,'where strpos(guest_fold(searchable),term)>0',
    'where strpos(guest_fold(searchable),term)>0 and (not p_filter?''id'' or e.id::text=p_filter->>''id'')');
  execute src;
end $$;

revoke all on function public.guest_daily_days(uuid),public.guard_guest_practice(),public.guest_claim(text,boolean),
  public.guest_practice_pool(uuid,integer,date,uuid[]) from public,anon,authenticated;
grant execute on function public.guest_daily_days(uuid),public.guard_guest_practice(),public.guest_claim(text,boolean),
  public.guest_practice_pool(uuid,integer,date,uuid[]) to service_role;
