-- One admin notice per finished student/day/subject set, even with concurrent requests.
create table public.student_review_notices (
  student_id uuid not null references public.profiles on delete cascade,
  practice_day date not null,
  subject text not null,
  created_at timestamptz not null default now(),
  primary key(student_id, practice_day, subject)
);
alter table public.student_review_notices enable row level security;
revoke all on public.student_review_notices from public, anon, authenticated;

-- Returns the summary to exactly one caller, null when unfinished or already claimed.
create function public.claim_review_notice(p_student uuid, p_day date, p_subject text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare result jsonb;
begin
  select jsonb_build_object('total',count(*),'correct',count(*) filter(where correct),
      'exhausted',count(*) filter(where not correct and attempt=5),'finishedAt',max(answered_at))
    into result from public.student_daily_mistakes
    where student_id=p_student and practice_day=p_day and subject=p_subject and not removed
    having count(*)>0 and count(*)=count(correct);
  if result is null then return null; end if;
  insert into public.student_review_notices(student_id,practice_day,subject)
    values(p_student,p_day,p_subject) on conflict do nothing;
  if not found then return null; end if;
  return result || (select jsonb_build_object('studentName',p.full_name,'username',p.username,
      'classes',(select string_agg(c.name,', ' order by c.name) from public.student_classes sc
        join public.classes c on c.id=sc.class_id
        where sc.student_id=p.id and sc.status='ACTIVE' and public.review_subject(c.grade_block)=p_subject))
    from public.profiles p where p.id=p_student);
end $$;

-- Newest sets first. One extra row tells the caller that the range was cut.
create function public.admin_review_history(p_student uuid, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(s) order by s.day desc, s.subject),'[]'::jsonb) from (
    select practice_day as day, subject, count(*) as total, count(correct) as done,
      count(*) filter(where correct) as correct,
      count(*) filter(where not correct and attempt=5) as exhausted,
      max(answered_at) as "lastAnswer"
    from public.student_daily_mistakes
    where student_id=p_student and practice_day between p_from and p_to and not removed
    group by practice_day, subject order by practice_day desc, subject limit 201
  ) s
$$;

-- Results are the stored ones. Question text is the current one, so it is null once deleted.
create function public.admin_review_detail(p_student uuid, p_day date, p_subject text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('type',d.kind,'attempt',d.attempt,'correct',d.correct,'value',d.given_answer,
      'text',coalesce(nullif(btrim(q.content),''),q.doc->>'text'),'imageUrl',q.doc->>'imageUrl',
      'choices',parts.labels,'key',case when d.kind='TRUE_FALSE' then parts.tf else to_jsonb(k.mc_answer) end
    ) order by d.position),'[]'::jsonb)
  from public.student_daily_mistakes d
  left join lateral (
    select content, options, statements, public.mistake_prompt(prompt) as doc
    from public.questions where id=d.question_id
  ) q on true
  left join public.question_answers k on k.question_id=d.question_id
  left join lateral (
    -- Same option formats as mistake_source.
    select jsonb_object_agg(label,coalesce(opt->>'text',case when jsonb_typeof(opt)='string' then opt#>>'{}' end)) as labels,
      jsonb_object_agg(label,case coalesce(k.tf_answers->>lower(label),k.tf_answers->>('s'||strpos('ABCD',label)))
        when 'true' then true when '1' then true when 'false' then false when '0' then false end) as tf
    from (
      select opt, upper(coalesce(nullif(opt->>'id',''),nullif(opt->>'key',''),chr(65+n))) as label
      from (select case when d.kind='TRUE_FALSE'
          then coalesce(nullif(q.statements,'[]'),q.doc->'statements',q.doc->'options',q.options)
          else coalesce(nullif(q.options,'[]'),q.doc->'options') end as list) c
      cross join generate_series(0,3) n
      cross join lateral (select coalesce(list->n,list->chr(65+n),list->chr(97+n)) as opt) o
      where opt is not null
    ) labeled
  ) parts on true
  where d.student_id=p_student and d.practice_day=p_day and d.subject=p_subject and not d.removed
$$;

revoke execute on function public.claim_review_notice(uuid,date,text),
  public.admin_review_history(uuid,date,date),
  public.admin_review_detail(uuid,date,text) from public,anon,authenticated;
grant execute on function public.claim_review_notice(uuid,date,text),
  public.admin_review_history(uuid,date,date),
  public.admin_review_detail(uuid,date,text) to service_role;
