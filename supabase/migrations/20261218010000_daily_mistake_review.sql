-- Practice is independent of submissions and never awards homework points.
create table public.student_mistake_progress (
  student_id uuid not null references public.profiles on delete cascade,
  question_id uuid not null references public.questions on delete cascade,
  attempts smallint not null check (attempts between 1 and 5),
  mastered boolean not null,
  last_day date not null,
  primary key(student_id, question_id)
);
create table public.student_daily_mistakes (
  student_id uuid not null references public.profiles on delete cascade,
  practice_day date not null,
  position smallint not null check (position between 1 and 20),
  -- Keep the day sealed even if the original question is deleted.
  question_id uuid not null,
  kind text not null check (kind in ('MULTIPLE_CHOICE','TRUE_FALSE')),
  revision text not null,
  attempt smallint not null check (attempt between 1 and 5),
  removed boolean not null default false,
  given_answer jsonb,
  correct boolean,
  answered_at timestamptz,
  primary key(student_id, practice_day, position),
  unique(student_id, practice_day, question_id)
);
alter table public.student_mistake_progress enable row level security;
alter table public.student_daily_mistakes enable row level security;
revoke all on public.student_mistake_progress, public.student_daily_mistakes from public, anon, authenticated;

-- Legacy prompt is TEXT, sometimes JSON encoded twice.
create function public.mistake_prompt(raw text) returns jsonb
language plpgsql immutable security definer set search_path = public as $$
declare doc jsonb;
begin
  doc := raw::jsonb;
  if jsonb_typeof(doc) = 'string' then doc := (doc #>> '{}')::jsonb; end if;
  return case when jsonb_typeof(doc) = 'object' then doc else '{}'::jsonb end;
exception when invalid_text_representation or untranslatable_character then return '{}'::jsonb;
end $$;

-- Produce only displayable, complete questions. Never forward raw prompt/option objects.
create function public.mistake_source(p_student uuid, p_ids uuid[])
returns table(qid uuid, kind text, payload jsonb, last_day date, attempt int)
language sql stable security definer set search_path = public as $$
  with latest as (
    select distinct on (a.question_id) a.question_id, a.is_correct, s.homework_id
    from public.submissions s join public.submission_answers a on a.submission_id = s.id
    where s.student_id = p_student and s.status = 'SUBMITTED' and not coalesce(s.is_trial,false)
      and (p_ids is null or a.question_id = any(p_ids))
    order by a.question_id, s.submitted_at desc nulls last, s.attempt_no desc, s.id desc
  ), eligible as materialized (
    select q.id, q.question_type::text as kind, q.content, q.options, q.statements,
      public.mistake_prompt(q.prompt) as doc, b.difficulty::text as bank_level,
      k.mc_answer, k.tf_answers, k.explanation, r.last_day, coalesce(r.attempts,0)+1 as attempt
    from latest a
    join public.questions q on q.id=a.question_id and q.homework_id=a.homework_id
    join public.question_answers k on k.question_id=q.id
    join public.homeworks h on h.id=q.homework_id
    join public.lessons l on l.id=h.lesson_id
    join public.chapters c on c.id=l.chapter_id
    join public.student_classes sc on sc.class_id=c.class_id and sc.student_id=p_student and sc.status='ACTIVE'
    left join public.question_bank b on b.id=q.question_bank_id
    left join public.student_mistake_progress r on r.question_id=q.id and r.student_id=p_student
    where not a.is_correct and (p_ids is not null or (not coalesce(r.mastered,false) and coalesce(r.attempts,0)<5))
      and h.type='PRACTICE' and h.is_published and h.show_solutions and not coalesce(l.is_trial,false)
      and q.question_type in ('MULTIPLE_CHOICE','TRUE_FALSE')
      and (not exists(select 1 from public.homework_targets t where t.homework_id=h.id)
        or exists(select 1 from public.homework_targets t where t.homework_id=h.id and t.student_id=p_student))
  ), items as (
    select e.*, coalesce(bank_level, doc->>'difficulty',doc#>>'{metadata,difficulty}') as level,
      coalesce(nullif(btrim(content),''),btrim(doc->>'text')) as stem,
      case when kind='TRUE_FALSE' then coalesce(nullif(statements,'[]'),doc->'statements',doc->'options',options)
           else coalesce(nullif(options,'[]'),doc->'options') end as choices
    from eligible e
  )
  select i.id, i.kind, jsonb_build_object(
      'id',i.id,'type',i.kind,'level',i.level,'text',stem,'imageUrl',doc->>'imageUrl',
      'choices',parts.labels,'key',case when i.kind='TRUE_FALSE' then parts.tf else to_jsonb(mc_answer) end,
      'explanation',coalesce(nullif(explanation,''),doc->>'explanation','')
    ), i.last_day, i.attempt
  from items i cross join lateral (
    select jsonb_object_agg(label,txt) as labels, jsonb_object_agg(label,truth) as tf,
      count(distinct label) filter (where nullif(btrim(txt),'') is not null
        and label in ('A','B','C','D') and (i.kind='MULTIPLE_CHOICE' or truth is not null)) as valid
    from (
      select label, coalesce(opt->>'text',case when jsonb_typeof(opt)='string' then opt#>>'{}' end) txt,
        case coalesce(tf_answers->>lower(label),tf_answers->>('s'||strpos('ABCD',label)))
          when 'true' then true when '1' then true when 'false' then false when '0' then false end truth
      from (
        select opt, upper(coalesce(nullif(opt->>'id',''),nullif(opt->>'key',''),chr(65+n))) as label
        from generate_series(0,3) n
        cross join lateral (select coalesce(choices->n,choices->chr(65+n),choices->chr(97+n)) as opt) o
      ) labeled
    ) options
  ) parts
  where i.level in ('NHAN_BIET','THONG_HIEU') and parts.valid=4
    and stem <> '' and stem !~* '^Câu (hỏi số )?[0-9]+[.:]?$'
    and (i.kind='TRUE_FALSE' or mc_answer in ('A','B','C','D'))
$$;

-- The Edge Function obtains the current private key with prepare, grades with
-- grading-service and commits against the same revision. No client can call this RPC.
create function public.daily_mistake_review(p_student uuid, p_action text, p_input jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  today date;
  ids uuid[];
  picked jsonb;
  current_item jsonb;
  result jsonb;
  feedback jsonb;
  row_item public.student_daily_mistakes%rowtype;
begin
  if p_action not in ('status','start','prepare','answer') or not exists(
    select 1 from public.profiles where id=p_student and role='STUDENT' and not is_guest and not is_locked
  ) then raise exception 'Forbidden' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('daily-review:'||p_student,0));
  today := (clock_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date;
  if p_action in ('prepare','answer') and p_input->>'day' is distinct from today::text then
    return '{"stale":true}';
  end if;
  select array_agg(question_id) into ids from public.student_daily_mistakes
    where student_id=p_student and practice_day=today and not removed and correct is null;
  if ids is null and not exists(select 1 from public.student_daily_mistakes
      where student_id=p_student and practice_day=today) then
    if p_action not in ('status','start') then return '{"stale":true}'; end if;
    -- First take both quotas, then fill any vacant places from the other type.
    with ranked as (
      select *,row_number() over(partition by kind order by last_day nulls first,qid) as rn
      from public.mistake_source(p_student,null)
    ), chosen as (
      select * from ranked order by (rn <= case kind when 'MULTIPLE_CHOICE' then 16 else 4 end) desc,
        rn,qid limit 20
    )
    select jsonb_agg(jsonb_build_object('q',payload,'attempt',attempt) order by kind,rn)
      into picked from chosen;
    if p_action='status' then
      return (select jsonb_build_object('day',today,'total',count(*),'done',0,
        'mc',count(*) filter(where v#>>'{q,type}'='MULTIPLE_CHOICE'))
        from jsonb_array_elements(picked) v);
    end if;
    insert into public.student_daily_mistakes(student_id,practice_day,position,question_id,kind,revision,attempt)
      select p_student,today,n,(v#>>'{q,id}')::uuid,v#>>'{q,type}',md5((v->'q')::text),(v->>'attempt')::int
      from jsonb_array_elements(picked) with ordinality t(v,n);
  elsif ids is not null then
    select jsonb_agg(jsonb_build_object('q',payload,'attempt',attempt)) into picked
      from public.mistake_source(p_student,ids);
    update public.student_daily_mistakes d set removed=true
      where student_id=p_student and practice_day=today and not removed and correct is null
        and not exists(select 1 from jsonb_array_elements(picked) v
          where v#>>'{q,id}'=d.question_id::text and md5((v->'q')::text)=d.revision);
  end if;
  if p_action in ('prepare','answer') then
    select * into row_item from public.student_daily_mistakes
      where student_id=p_student and practice_day=today and not removed
        and question_id::text=p_input->>'id';
    if not found then return '{"stale":true}'; end if;
    if row_item.correct is null then
      if exists(select 1 from public.student_daily_mistakes where student_id=p_student and practice_day=today
        and not removed and correct is null and position<row_item.position) then return '{"stale":true}'; end if;
      select v->'q' into current_item from jsonb_array_elements(picked) v where v#>>'{q,id}'=p_input->>'id';
      if p_action='prepare' then
        return jsonb_build_object('key',current_item->'key','type',row_item.kind,'revision',row_item.revision);
      end if;
      if row_item.revision is distinct from p_input->>'revision' or jsonb_typeof(p_input->'correct') is distinct from 'boolean'
        then return '{"stale":true}'; end if;
      update public.student_daily_mistakes set given_answer=p_input->'value',correct=(p_input->>'correct')::boolean,
        answered_at=clock_timestamp() where student_id=p_student and practice_day=today and position=row_item.position
        returning * into row_item;
      insert into public.student_mistake_progress(student_id,question_id,attempts,mastered,last_day)
        values(p_student,row_item.question_id,row_item.attempt,row_item.correct,today)
        on conflict(student_id,question_id) do update set attempts=excluded.attempts,
          mastered=excluded.mastered,last_day=excluded.last_day;
    else
      -- A retry may only recover its own recorded answer and an unchanged solution.
      select payload into current_item from public.mistake_source(p_student,array[row_item.question_id])
        where md5(payload::text)=row_item.revision;
    end if;
    feedback := jsonb_build_object('correct',row_item.correct,'attempt',row_item.attempt,
      'value',row_item.given_answer,'key',current_item->'key','explanation',current_item->>'explanation');
  end if;
  select jsonb_build_object('day',today,'total',count(*),'mc',count(*) filter(where kind='MULTIPLE_CHOICE'),
    'done',count(correct),'correct',count(*) filter(where correct),
    'exhausted',count(*) filter(where not correct and attempt=5))
  into result from public.student_daily_mistakes where student_id=p_student and practice_day=today and not removed;
  if p_action='status' then return result; end if;
  select ((v->'q') - 'key' - 'explanation') || jsonb_build_object('attempt',d.attempt)
    into current_item from public.student_daily_mistakes d
    join jsonb_array_elements(picked) v on v#>>'{q,id}'=d.question_id::text
    where d.student_id=p_student and d.practice_day=today and not d.removed and d.correct is null
    order by d.position limit 1;
  return result || jsonb_build_object('question',current_item,'feedback',feedback);
end $$;

revoke execute on function public.mistake_prompt(text),public.mistake_source(uuid,uuid[]),
  public.daily_mistake_review(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.daily_mistake_review(uuid,text,jsonb) to service_role;
