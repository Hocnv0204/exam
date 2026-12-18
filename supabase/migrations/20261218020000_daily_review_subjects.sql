-- Map each teaching block to its subject, e.g. Toán-11 and Toán-12 share one quota.
create function public.review_subject(block text) returns text
language sql immutable security definer set search_path = public as $$
  select coalesce(nullif(btrim(regexp_replace(block, '[[:space:]_-]+(1[012]|[1-9])[[:space:]]*$', '')), ''), 'Khác')
$$;

create view public.review_question_subjects as
  select q.id as question_id, public.review_subject(c.grade_block) as subject
  from public.questions q join public.homeworks h on h.id=q.homework_id
  join public.lessons l on l.id=h.lesson_id join public.chapters ch on ch.id=l.chapter_id
  join public.classes c on c.id=ch.class_id;
revoke all on public.review_question_subjects from public,anon,authenticated;
revoke execute on function public.review_subject(text) from public,anon,authenticated;

alter table public.student_daily_mistakes add column subject text;
update public.student_daily_mistakes d set subject=s.subject
from public.review_question_subjects s where s.question_id=d.question_id;
update public.student_daily_mistakes set subject='Khác' where subject is null;
alter table public.student_daily_mistakes
  alter column subject set not null,
  drop constraint student_daily_mistakes_pkey,
  add primary key(student_id,practice_day,subject,position);
-- Keep the existing unique (student_id,practice_day,question_id) across subjects.

create or replace function public.daily_mistake_review(p_student uuid, p_action text, p_input jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  today date;
  selected text := nullif(p_input->>'subject','');
  enrolled text[];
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
  select array_agg(distinct public.review_subject(c.grade_block)) into enrolled
    from public.student_classes sc join public.classes c on c.id=sc.class_id
    where sc.student_id=p_student and sc.status='ACTIVE';
  if p_action in ('prepare','answer') then
    if p_input->>'day' is distinct from today::text then return '{"stale":true}'; end if;
    -- Infer the subject for an in-flight answer from an older client.
    select d.subject into selected from public.student_daily_mistakes d
      where d.student_id=p_student and d.practice_day=today and d.question_id::text=p_input->>'id'
        and (selected is null or d.subject=selected);
    if not found then return '{"stale":true}'; end if;
  elsif selected is null and cardinality(enrolled)=1 then
    selected := enrolled[1];
  end if;
  if selected is not null and not coalesce(selected=any(enrolled),false) then return '{"stale":true}'; end if;

  -- Recheck only unanswered items in existing sets. A removed question does not
  -- reopen a finished set or consume a practice attempt.
  select array_agg(question_id) into ids from public.student_daily_mistakes
    where student_id=p_student and practice_day=today and not removed and correct is null
      and (selected is null or subject=selected);
  if ids is not null then
    select jsonb_agg(jsonb_build_object('q',payload,'subject',s.subject)) into picked
      from public.mistake_source(p_student,ids) m join public.review_question_subjects s on s.question_id=m.qid;
    update public.student_daily_mistakes d set removed=true
      where d.student_id=p_student and d.practice_day=today and d.question_id=any(ids)
        and not exists(select 1 from jsonb_array_elements(picked) v
          where v#>>'{q,id}'=d.question_id::text and v->>'subject'=d.subject and md5((v->'q')::text)=d.revision);
  end if;

  if p_action='status' or selected is null or (p_action='start' and not exists(
      select 1 from public.student_daily_mistakes where student_id=p_student and practice_day=today and subject=selected
  )) then
    -- Freeze only the subject started by the student. A preview never creates a set.
    with fresh as (
      select unnest(enrolled) as subject
      except select subject from public.student_daily_mistakes where student_id=p_student and practice_day=today
    ), ranked as (
      select m.*,s.subject,row_number() over(partition by s.subject,kind order by last_day nulls first,qid) as rn
      from public.mistake_source(p_student,null) m
      join public.review_question_subjects s on s.question_id=m.qid
      join fresh f on f.subject=s.subject
      where (selected is null or s.subject=selected)
        and not exists(select 1 from public.student_daily_mistakes d
          where d.student_id=p_student and d.practice_day=today and d.question_id=m.qid)
    ), chosen as (
      select *,row_number() over(partition by subject order by
        (rn <= case kind when 'MULTIPLE_CHOICE' then 16 else 4 end) desc,rn,qid) as slot
      from ranked
    )
    select jsonb_agg(jsonb_build_object('q',payload,'subject',subject,'attempt',attempt) order by subject,kind,rn)
      into picked from chosen where slot<=20;

    if p_action='status' or selected is null then
      with sets as (
        select subject,kind,correct,attempt from public.student_daily_mistakes
          where student_id=p_student and practice_day=today and not removed
        union all
        select v->>'subject',v#>>'{q,type}',null,null from jsonb_array_elements(picked) v
      ), counts as (
        select e.subject,count(s.kind) as total,count(s.correct) as done,
          count(*) filter(where s.kind='MULTIPLE_CHOICE') as mc,
          count(*) filter(where s.correct) as correct,
          count(*) filter(where not s.correct and s.attempt=5) as exhausted
        from unnest(enrolled) e(subject) left join sets s on s.subject=e.subject
        where selected is null or e.subject=selected group by e.subject
      )
      select jsonb_build_object('day',today,'total',coalesce(sum(total),0),'done',coalesce(sum(done),0),
        'mc',coalesce(sum(mc),0),'subjects',coalesce(jsonb_agg(to_jsonb(counts) order by subject),'[]'::jsonb))
        into result from counts;
      if selected is not null then return result || (result#>'{subjects,0}'); end if;
      return result;
    end if;
    insert into public.student_daily_mistakes(student_id,practice_day,subject,position,question_id,kind,revision,attempt)
      select p_student,today,selected,n,(v#>>'{q,id}')::uuid,v#>>'{q,type}',md5((v->'q')::text),(v->>'attempt')::int
      from jsonb_array_elements(picked) with ordinality t(v,n);
  end if;

  if p_action in ('prepare','answer') then
    select * into row_item from public.student_daily_mistakes
      where student_id=p_student and practice_day=today and subject=selected and not removed
        and question_id::text=p_input->>'id';
    if not found then return '{"stale":true}'; end if;
    if row_item.correct is null then
      if exists(select 1 from public.student_daily_mistakes where student_id=p_student and practice_day=today
        and subject=selected and not removed and correct is null and position<row_item.position) then return '{"stale":true}'; end if;
      select v->'q' into current_item from jsonb_array_elements(picked) v where v#>>'{q,id}'=p_input->>'id';
      if p_action='prepare' then
        return jsonb_build_object('key',current_item->'key','type',row_item.kind,'revision',row_item.revision);
      end if;
      if row_item.revision is distinct from p_input->>'revision' or jsonb_typeof(p_input->'correct') is distinct from 'boolean'
        then return '{"stale":true}'; end if;
      update public.student_daily_mistakes set given_answer=p_input->'value',correct=(p_input->>'correct')::boolean,
        answered_at=clock_timestamp() where student_id=p_student and practice_day=today and question_id=row_item.question_id
        returning * into row_item;
      insert into public.student_mistake_progress(student_id,question_id,attempts,mastered,last_day)
        values(p_student,row_item.question_id,row_item.attempt,row_item.correct,today)
        on conflict(student_id,question_id) do update set attempts=excluded.attempts,
          mastered=excluded.mastered,last_day=excluded.last_day;
    else
      select payload into current_item from public.mistake_source(p_student,array[row_item.question_id])
        where md5(payload::text)=row_item.revision;
    end if;
    feedback := jsonb_build_object('correct',row_item.correct,'attempt',row_item.attempt,
      'value',row_item.given_answer,'key',current_item->'key','explanation',current_item->>'explanation');
  end if;
  select jsonb_build_object('day',today,'subject',selected,'total',count(*),'mc',count(*) filter(where kind='MULTIPLE_CHOICE'),
    'done',count(correct),'correct',count(*) filter(where correct),
    'exhausted',count(*) filter(where not correct and attempt=5))
  into result from public.student_daily_mistakes where student_id=p_student and practice_day=today and subject=selected and not removed;
  select ((v->'q') - 'key' - 'explanation') || jsonb_build_object('attempt',d.attempt)
    into current_item from public.student_daily_mistakes d
    join jsonb_array_elements(picked) v on v#>>'{q,id}'=d.question_id::text
    where d.student_id=p_student and d.practice_day=today and d.subject=selected and not d.removed and d.correct is null
    order by d.position limit 1;
  return result || jsonb_build_object('question',current_item,'feedback',feedback);
end $$;
revoke execute on function public.daily_mistake_review(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.daily_mistake_review(uuid,text,jsonb) to service_role;
