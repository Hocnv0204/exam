-- Kì thi riêng (HSA, TSA, QDA, V-ACT, Bộ Công an) cho Site khách.
-- Mỗi kì thi là một lớp hệ thống: phần thi = chapters, chủ đề = lessons, nên tài liệu,
-- lượt thi, chấm điểm và exam_memberships dùng lại nguyên vẹn. Tất cả kì thi tạo ra đang ẩn.

alter table public.classes drop constraint private_catalog,
  add constraint private_catalog check (not is_guest_catalog or (not public_listed and
    (grade_block in ('11-Hóa','12-Hóa','11-Toán','12-Toán') or grade_block ~ '^KT-[A-Z0-9]{2,12}$')));

create table public.guest_tracks(
  class_id uuid primary key references public.classes(id) on delete cascade,
  code text not null unique check(code ~ '^[A-Z0-9]{2,12}$'),
  name text not null check(name=trim(name) and length(name) between 1 and 40),
  full_name text not null default '' check(length(full_name)<=120),
  order_index integer not null default 0,
  visible boolean not null default false
);
create unique index guest_tracks_name on public.guest_tracks(lower(name));
alter table public.guest_tracks enable row level security;
revoke all on public.guest_tracks from public,anon,authenticated;
grant all on public.guest_tracks to service_role;

alter table public.chapters add column guest_hidden boolean not null default false;

create function public.guard_guest_chapter() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.guest_hidden and not exists(select from classes where id=new.class_id and is_guest_catalog)
    then raise exception 'Guest chapters only'; end if;
  return new;
end $$;
create trigger guard_guest_chapter before insert or update of guest_hidden,class_id on public.chapters
for each row execute function public.guard_guest_chapter();

-- Đề bắt buộc thuộc một bài học, nên phần thi nào cũng có sẵn một chủ đề để tạo đề được ngay.
create function public.guest_default_topic() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if exists(select from guest_tracks where class_id=new.class_id) then
    insert into lessons(chapter_id,title,order_index) values(new.id,'Đề thi thử',1);
  end if;
  return new;
end $$;
create trigger guest_default_topic after insert on public.chapters
for each row execute function public.guest_default_topic();

-- Lớp hệ thống vẫn bất biến. Ngoại lệ duy nhất: xóa kì thi không còn phần thi.
create or replace function public.guard_catalog_identity() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_table_name='profiles' then
    if tg_op='UPDATE' and old.is_guest<>new.is_guest then raise exception 'Immutable account type'; end if;
    if exists(select from classes where id=new.class_id and is_guest_catalog) then raise exception 'Invalid teaching class'; end if;
  else
    if old.is_guest_catalog and not (tg_op='DELETE' and old.grade_block like 'KT-%'
      and not exists(select from chapters where class_id=old.id)) then raise exception 'Protected system class'; end if;
    if tg_op='DELETE' then return old; end if;
    if new.is_guest_catalog then raise exception 'Immutable class type'; end if;
  end if;
  return new;
end $$;

-- Nơi duy nhất quyết định khách có được thấy một chương hoặc phần thi.
create function public.guest_open_chapter(p_chapter uuid) returns boolean
language sql stable security definer set search_path=public as $$
  select coalesce((select not ch.guest_hidden and (c.grade_block not like 'KT-%' or coalesce(t.visible,false))
    from chapters ch join classes c on c.id=ch.class_id left join guest_tracks t on t.class_id=c.id
    where ch.id=p_chapter and c.is_guest_catalog),false)
$$;

-- Khách đang làm dở được tiếp tục và nộp; nội dung đã ẩn chỉ chặn lượt mới.
create function public.guest_exam_allowed(p_homework uuid,p_student uuid) returns boolean
language sql stable security definer set search_path=public as $$
  select exists(select from exam_sessions where homework_id=p_homework and student_id=p_student and status='ACTIVE')
    or coalesce((select guest_open_chapter(l.chapter_id) from homeworks h join lessons l on l.id=h.lesson_id where h.id=p_homework),false)
$$;

-- "Đề 1.1" và "de 1-1" là một, nhưng khác "Đề 11".
create function public.guest_title_key(t text) returns text
language sql immutable security definer set search_path=public as $$
  select trim(regexp_replace(guest_fold(t),'[^a-z0-9]+',' ','g'))
$$;

create function public.guest_catalog(p_admin boolean) returns jsonb
language sql stable security definer set search_path=public as $$
with branches as (
  select ch.id,ch.class_id,ch.title,ch.order_index,ch.guest_hidden
  from chapters ch join classes c on c.id=ch.class_id
  where c.is_guest_catalog and (p_admin or guest_open_chapter(ch.id))
), docs as (
  select d.chapter_id,d.lesson_id,count(*) n,count(*) filter(where d.live) shown
  from guest_documents d join branches b on b.id=d.chapter_id group by 1,2
), papers as (
  select l.chapter_id,l.id lesson_id,count(*) n,count(*) filter(where h.is_published) shown
  from homeworks h join lessons l on l.id=h.lesson_id join branches b on b.id=l.chapter_id
  where h.type='EXAM' group by 1,2
), topics as (
  select l.id,l.chapter_id,l.title,l.order_index,coalesce(d.n,0) docs,coalesce(p.n,0) papers,
    coalesce(d.shown,0) live_docs,coalesce(p.shown,0) open_papers
  from lessons l join branches b on b.id=l.chapter_id
  left join docs d on d.lesson_id=l.id left join papers p on p.lesson_id=l.id
), sections as (
  select b.*,coalesce(d.n,0) docs,coalesce(d.shown,0) live_docs,coalesce(d.loose,0) loose,
    coalesce(p.n,0) papers,coalesce(p.shown,0) open_papers
  from branches b
  left join (select chapter_id,sum(n) n,sum(shown) shown,sum(n) filter(where lesson_id is null) loose from docs group by 1) d on d.chapter_id=b.id
  left join (select chapter_id,sum(n) n,sum(shown) shown from papers group by 1) p on p.chapter_id=b.id
), trees as (
  select s.class_id,sum(s.docs) docs,sum(s.live_docs) live_docs,sum(s.loose) loose,sum(s.papers) papers,sum(s.open_papers) open_papers,
    jsonb_agg(jsonb_build_object('id',s.id,'name',s.title,'order',s.order_index,'lessons',coalesce((
      select jsonb_agg(jsonb_build_object('id',t.id,'name',t.title,'order',t.order_index)
        ||case when p_admin then jsonb_build_object('counts',jsonb_build_object('documents',t.docs,'exams',t.papers,
          'liveDocuments',t.live_docs,'openExams',t.open_papers)) else '{}'::jsonb end order by t.order_index,t.id)
      from topics t where t.chapter_id=s.id),'[]'::jsonb),
      'counts',case when p_admin then jsonb_build_object('documents',s.docs,'exams',s.papers,'unassigned',s.loose,
        'liveDocuments',s.live_docs,'openExams',s.open_papers)
        else jsonb_build_object('documents',s.live_docs,'exams',s.open_papers) end)
      ||case when p_admin then jsonb_build_object('hidden',s.guest_hidden) else '{}'::jsonb end
      order by s.order_index,s.id) chapters
  from sections s group by 1
), roots as (
  select c.id,c.grade_block,t.code,t.name,t.full_name,t.order_index,t.visible,
    jsonb_build_object('id',c.id,'chapters',coalesce(r.chapters,'[]'::jsonb),'counts',
      case when p_admin then jsonb_build_object('documents',coalesce(r.docs,0),'exams',coalesce(r.papers,0),'unassigned',coalesce(r.loose,0),
        'liveDocuments',coalesce(r.live_docs,0),'openExams',coalesce(r.open_papers,0))
      else jsonb_build_object('documents',coalesce(r.live_docs,0),'exams',coalesce(r.open_papers,0)) end) base,
    coalesce(r.docs,0)+coalesce(r.papers,0) content
  from classes c left join guest_tracks t on t.class_id=c.id left join trees r on r.class_id=c.id
  where c.is_guest_catalog and (p_admin or c.grade_block not like 'KT-%' or t.visible)
)
select jsonb_build_object(
  'classes',coalesce((select jsonb_agg(base||jsonb_build_object('grade',left(grade_block,2)::int,'subject',split_part(grade_block,'-',2))
    order by grade_block desc) from roots where grade_block not like 'KT-%'),'[]'::jsonb),
  'tracks',coalesce((select jsonb_agg(base||jsonb_build_object('code',code,'name',name,'fullName',full_name,'order',order_index)
    ||case when p_admin then jsonb_build_object('visible',visible) else '{}'::jsonb end
    order by order_index,id) from roots where code is not null),'[]'::jsonb))
  ||case when p_admin then jsonb_build_object('issues',jsonb_build_object(
    'unassignedDocuments',(select coalesce(sum(loose),0) from sections),
    'emptyLessons',(select count(*) from topics t join branches b on b.id=t.chapter_id join roots r on r.id=b.class_id
      where r.code is null and t.docs+t.papers=0),
    'emptyChapters',(select count(*) from sections s join roots r on r.id=s.class_id where r.code is null and s.docs+s.papers=0),
    'emptyTracks',(select count(*) from roots where code is not null and content=0),
    'duplicateExams',(select coalesce(sum(n),0) from (select count(*) n from homeworks h join lessons l on l.id=h.lesson_id
      join branches b on b.id=l.chapter_id where h.type='EXAM' group by guest_title_key(h.title) having count(*)>1) x)
  )) else '{}'::jsonb end
$$;

-- Bản đầy đủ của guest_page, gộp hai lần vá trước. Với 4 lớp cũ chỉ thêm khóa 'track'.
create or replace function public.guest_page(p_resource text,p_actor uuid,p_admin boolean,p_filter jsonb)
returns jsonb language sql stable security definer set search_path=public as $$
with args as (
  select (p_filter->>'page')::int pg,(p_filter->>'limit')::int lim,
    coalesce(p_filter->>'status','') st,guest_fold(coalesce(p_filter->>'q','')) term
), branches as (
  select ch.id, ch.title, jsonb_build_object('classId',c.id,'chapterId',ch.id,
    'grade',case when t.class_id is null then left(c.grade_block,2)::int end,
    'subject',case when t.class_id is null then split_part(c.grade_block,'-',2) end,
    'track',case when t.class_id is not null then jsonb_build_object('code',t.code,'name',t.name) end) base
  from chapters ch join classes c on c.id=ch.class_id left join guest_tracks t on t.class_id=c.id
  where c.is_guest_catalog and (not p_filter?'classId' or c.id::text=p_filter->>'classId')
    -- Kì thi không thuộc lớp nào: kết quả của nó hiện cùng mọi lớp để khách không mất bài cũ.
    and (not p_filter?'grade' or left(c.grade_block,2)=p_filter->>'grade' or (p_resource='results' and t.class_id is not null))
    and (not p_filter?'chapterId' or ch.id::text=p_filter->>'chapterId')
    -- Kết quả cũ của khách vẫn xem được khi nội dung đã ẩn.
    and (p_admin or p_resource='results' or guest_open_chapter(ch.id))
), repeated as (
  select guest_title_key(h.title) k from homeworks h join lessons l on l.id=h.lesson_id join chapters ch on ch.id=l.chapter_id
    join classes c on c.id=ch.class_id
  where p_admin and p_resource='exams' and c.is_guest_catalog and h.type='EXAM' group by 1 having count(*)>1
), entries as (
  select d.id,d.created_at,d.downloads popularity,d.live,d.lesson_id,0 attention,d.title,
    concat_ws(' ',d.title,b.title,l.title) searchable,
    b.base||jsonb_build_object('id',d.id,'title',d.title,'kind',d.kind,'lessonId',d.lesson_id,
      'learning',(select jsonb_build_object('favorite',m.favorite,'page',m.page,'viewed',m.viewed_at)
       from guest_learning_items m where m.actor=p_actor and m.document_id=d.id),'sizeBytes',d.size_bytes,
      'downloads',d.downloads,'createdAt',d.created_at,'live',d.live)
      ||case when p_admin then jsonb_build_object('url',d.url) else '{}'::jsonb end item
  from guest_documents d join branches b on b.id=d.chapter_id left join lessons l on l.id=d.lesson_id
  where p_resource='documents' and (p_admin or d.live)
    and (p_filter->>'unassigned' is distinct from 'true' or d.lesson_id is null)
  union all
  select h.id,h.created_at,case when p_admin then g.n else 0 end,h.is_published,l.id,
    case when r.k is not null then 2 when not h.is_published then 1 else 0 end,h.title,
    concat_ws(' ',h.title,b.title,l.title),
    b.base||jsonb_build_object('id',h.id,'title',h.title,'lessonId',l.id,'live',h.is_published,
      'allowGuestPractice',h.allow_guest_practice and (p_admin or h.deadline is null or h.deadline>now()),
      'durationMinutes',h.duration_minutes,'createdAt',h.created_at,'maxAttempts',h.max_attempts,
      'questionCount',(select count(*) from questions where homework_id=h.id),'attempts',a.n,'bestScore',a.best)
      ||case when p_admin then jsonb_build_object('attemptCount',g.n,'averageScore',g.average,'duplicateTitle',r.k is not null)
        else '{}'::jsonb end
  from homeworks h join lessons l on l.id=h.lesson_id join branches b on b.id=l.chapter_id
  left join repeated r on r.k=guest_title_key(h.title)
  cross join lateral (select count(*) n,max(total_score) best from submissions where homework_id=h.id and student_id=p_actor and status='SUBMITTED') a
  cross join lateral (select count(*) n,round(avg(10.0*s.total_score/nullif(s.max_score,0)),2) average
    from submissions s join profiles p on p.id=s.student_id
    where p_admin and s.homework_id=h.id and s.status='SUBMITTED' and p.is_guest) g
  where p_resource='exams' and h.type='EXAM' and (p_admin or h.is_published)
    and (not p_filter?'practice' or h.allow_guest_practice::text=p_filter->>'practice')
    and (p_filter->>'duplicate' is distinct from 'true' or r.k is not null)
  union all
  select s.id,s.submitted_at,0,true,l.id,0,h.title,concat_ws(' ',h.title,p.full_name,p.username),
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
  select p.id,p.created_at,0,not p.is_locked,null,0,p.full_name,concat_ws(' ',p.full_name,p.username),
    jsonb_build_object('id',p.id,'username',p.username,'fullName',p.full_name,'isLocked',p.is_locked)
  from profiles p where p_resource='accounts' and p_admin and p.is_guest
), scoped as (
  select e.* from entries e,args where strpos(guest_fold(searchable),term)>0 and (not p_filter?'id' or e.id::text=p_filter->>'id')
    and (not p_filter?'lessonId' or lesson_id::text=p_filter->>'lessonId')
    and case st when 'live' then live when 'draft' then not live when 'done' then (item->>'attempts')::int>0
      when 'todo' then (item->>'attempts')::int=0 else true end
), filtered as (
  select * from scoped where p_resource<>'documents' or not p_filter?'kind' or item->>'kind'=p_filter->>'kind'
), sliced as (
  select item,row_number() over(order by
    case when p_filter->>'sort' in ('popular','attempts') then popularity end desc,
    case when p_filter->>'sort'='attention' then attention end desc,
    case when p_filter->>'sort'='title' then guest_fold(title) end,
    created_at desc,id) place
  from filtered order by place
    limit (select lim from args) offset (select (pg-1)*lim from args)
)
select jsonb_build_object('items',coalesce((select jsonb_agg(item order by place) from sliced),'[]'::jsonb),
  'total',(select count(*) from filtered),'page',pg,'limit',lim)
  ||case when p_admin and p_resource='documents' then jsonb_build_object('facets',
    (select coalesce(jsonb_object_agg(kind,n),'{}'::jsonb) from (select item->>'kind' kind,count(*) n from scoped group by 1) k))
    else '{}'::jsonb end
from args
$$;

create or replace function public.guest_download(p_id uuid) returns text language sql security definer set search_path=public as $$
  update guest_documents set downloads=downloads+1 where id=p_id and live and guest_open_chapter(chapter_id) returning url
$$;

create function public.guest_preview(p_id uuid) returns text language sql stable security definer set search_path=public as $$
  select url from guest_documents where id=p_id and live and guest_open_chapter(chapter_id)
$$;

create function public.guest_reading_list(p_actor uuid,p_start integer,p_limit integer) returns jsonb
language sql stable security definer set search_path=public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',document_id,'title',title,'favorite',favorite,'page',page,'viewed',viewed_at)
    order by viewed_at desc nulls last,document_id),'[]'::jsonb)
  from (select m.document_id,d.title,m.favorite,m.page,m.viewed_at from guest_learning_items m join guest_documents d on d.id=m.document_id
    where m.actor=p_actor and d.live and guest_open_chapter(d.chapter_id)
    order by m.viewed_at desc nulls last,m.document_id limit p_limit offset p_start) x
$$;

do $$
declare src text:=pg_get_functiondef('public.guest_practice_pool(uuid,integer,date,uuid[])'::regprocedure);
begin
  if strpos(src,'where c.is_guest_catalog and h.is_published')=0 then raise exception 'Unexpected practice pool'; end if;
  execute replace(src,'where c.is_guest_catalog and h.is_published','where c.is_guest_catalog and guest_open_chapter(ch.id) and h.is_published');
end $$;

-- Đổi nhiều tài liệu trong một giao dịch, trả giá trị cũ để hoàn tác. Trigger guest_branch
-- kiểm tra bài học thuộc đúng chương. fromChapterId phát hiện tài liệu đã bị chuyển ở cửa sổ khác.
create function public.guest_update_documents(p_items jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
declare it jsonb; d guest_documents%rowtype; before jsonb:='[]'; n integer; next_chapter uuid;
begin
  n:=jsonb_array_length(p_items);
  if n not between 1 and 200 or n<>(select count(distinct x->>'id') from jsonb_array_elements(p_items) x) then raise exception 'INVALID_ITEMS'; end if;
  perform 1 from guest_documents where id in (select (x->>'id')::uuid from jsonb_array_elements(p_items) x) order by id for update;
  for it in select x from jsonb_array_elements(p_items) with ordinality e(x,i) order by i loop
    select * into d from guest_documents where id=(it->>'id')::uuid;
    if not found or (it?'fromChapterId' and d.chapter_id<>(it->>'fromChapterId')::uuid) then raise exception 'STALE_DOCUMENTS'; end if;
    before:=before||jsonb_build_object('id',d.id,'chapterId',d.chapter_id,'lessonId',d.lesson_id,'kind',d.kind,'live',d.live);
    next_chapter:=coalesce((it->>'chapterId')::uuid,d.chapter_id);
    update guest_documents set chapter_id=next_chapter,
      lesson_id=case when it?'lessonId' then (it->>'lessonId')::uuid when next_chapter<>d.chapter_id then null else d.lesson_id end,
      kind=coalesce(it->>'kind',d.kind),live=coalesce((it->>'live')::boolean,d.live) where id=d.id;
  end loop;
  return jsonb_build_object('updated',n,'previous',before);
end $$;

create function public.guest_title_matches(p_titles text[]) returns jsonb
language sql stable security definer set search_path=public as $$
  with asked as materialized (select title,guest_title_key(title) k from (select distinct unnest(p_titles) title) x),
  existing as materialized (select *,guest_title_key(title) k from guest_documents)
  select coalesce(jsonb_agg(jsonb_build_object('title',q.title,'id',d.id,'existingTitle',d.title,'classId',ch.class_id,
    'chapterId',d.chapter_id,'lessonId',d.lesson_id,'downloads',d.downloads,'createdAt',d.created_at,'live',d.live)
    order by q.title,d.created_at desc,d.id),'[]'::jsonb)
  from asked q join existing d on d.k=q.k join chapters ch on ch.id=d.chapter_id where q.k<>''
$$;

create function public.guest_reorder(p_type text,p_parent uuid,p_ids uuid[]) returns boolean
language plpgsql security definer set search_path=public as $$
declare now_ids uuid[];
begin
  if p_type='track' then
    perform 1 from guest_tracks order by class_id for update;
    select array_agg(class_id order by class_id) into now_ids from guest_tracks;
  elsif p_type='chapter' then
    perform 1 from classes where id=p_parent and is_guest_catalog for update;
    if not found then raise exception 'INVALID_PARENT'; end if;
    perform 1 from chapters where class_id=p_parent order by id for update;
    select array_agg(id order by id) into now_ids from chapters where class_id=p_parent;
  elsif p_type='lesson' then
    perform 1 from chapters ch join classes c on c.id=ch.class_id where ch.id=p_parent and c.is_guest_catalog for update of ch;
    if not found then raise exception 'INVALID_PARENT'; end if;
    perform 1 from lessons where chapter_id=p_parent order by id for update;
    select array_agg(id order by id) into now_ids from lessons where chapter_id=p_parent;
  else raise exception 'INVALID_TYPE'; end if;
  if now_ids is distinct from (select array_agg(x order by x) from unnest(p_ids) x) then raise exception 'STALE_ORDER'; end if;
  if p_type='track' then update guest_tracks t set order_index=o.i from unnest(p_ids) with ordinality o(id,i) where t.class_id=o.id;
  elsif p_type='chapter' then update chapters t set order_index=o.i from unnest(p_ids) with ordinality o(id,i) where t.id=o.id;
  else update lessons t set order_index=o.i from unnest(p_ids) with ordinality o(id,i) where t.id=o.id; end if;
  return true;
end $$;

create function public.guest_set_visible(p_type text,p_id uuid,p_visible boolean) returns boolean
language plpgsql security definer set search_path=public as $$
begin
  if p_type='track' then update guest_tracks set visible=p_visible where class_id=p_id;
  elsif p_type='chapter' then update chapters ch set guest_hidden=not p_visible
    from classes c where ch.id=p_id and c.id=ch.class_id and c.is_guest_catalog;
  else raise exception 'INVALID_TYPE'; end if;
  return found;
end $$;

create function public.guest_save_track(p_id uuid,p_name text,p_full_name text) returns uuid
language plpgsql security definer set search_path=public as $$
declare new_id uuid; new_code text;
begin
  if p_id is not null then
    update guest_tracks set name=trim(p_name),full_name=trim(p_full_name) where class_id=p_id returning class_id into new_id;
    return new_id;
  end if;
  new_code:=left(upper(regexp_replace(guest_fold(p_name),'[^a-z0-9]','','g')),8);
  if length(new_code)<2 or exists(select from guest_tracks where code=new_code)
    then new_code:=new_code||upper(left(md5(gen_random_uuid()::text),4)); end if;
  insert into classes(name,grade_block,is_guest_catalog,public_listed,tuition_fee)
    values('Cổng khách · '||trim(p_name),'KT-'||new_code,true,false,0) returning id into new_id;
  insert into guest_tracks(class_id,code,name,full_name,order_index)
    values(new_id,new_code,trim(p_name),trim(p_full_name),(select coalesce(max(order_index),0)+1 from guest_tracks));
  return new_id;
end $$;

create function public.guest_delete_track(p_id uuid) returns boolean
language plpgsql security definer set search_path=public as $$
begin
  delete from classes where id=p_id and exists(select from guest_tracks where class_id=p_id);
  return found;
end $$;

-- Phần thi luôn có sẵn chủ đề, nên "rỗng" nghĩa là không còn tài liệu và đề, kể cả bản nháp.
create function public.guest_delete_section(p_id uuid) returns boolean
language plpgsql security definer set search_path=public as $$
begin
  perform 1 from chapters ch join guest_tracks t on t.class_id=ch.class_id where ch.id=p_id for update of ch;
  if not found then return false; end if;
  if exists(select from guest_documents where chapter_id=p_id)
    or exists(select from homeworks h join lessons l on l.id=h.lesson_id where l.chapter_id=p_id) then raise exception 'Section not empty'; end if;
  delete from lessons where chapter_id=p_id;
  delete from chapters where id=p_id;
  return true;
end $$;

do $$
declare seed record; cid uuid; part record;
begin
  for seed in select * from (values
    (1,'HSA','HSA','ĐGNL ĐH Quốc gia Hà Nội',array['Toán học và xử lí số liệu','-Văn học – Ngôn ngữ','Khoa học, chủ đề Hóa học','-Tiếng Anh']),
    (2,'TSA','TSA','Đánh giá tư duy ĐH Bách khoa Hà Nội',array['Tư duy Toán học','-Tư duy Đọc hiểu','Tư duy Khoa học, phần Hóa học']),
    (3,'QDA','QDA','ĐGNL Bộ Quốc phòng',array['Toán học và tư duy định lượng','-Ngôn ngữ và tư duy định tính','Khoa học, chủ đề Hóa học','-Tiếng Anh']),
    (4,'VACT','V-ACT','ĐGNL ĐH Quốc gia TP.HCM',array['-Tiếng Việt','-Tiếng Anh','Toán học','Tư duy khoa học, chủ đề Hóa học']),
    (5,'BCA','Bộ Công an','ĐGNL Bộ Công an',array['-Ngữ văn','Toán','-Lịch sử','-Tiếng Anh','Môn tự chọn: Hóa học'])
  ) v(pos,code,name,full_name,parts) order by pos loop
    insert into classes(name,grade_block,is_guest_catalog,public_listed,tuition_fee)
      values('Cổng khách · '||seed.name,'KT-'||seed.code,true,false,0) returning id into cid;
    insert into guest_tracks(class_id,code,name,full_name,order_index) values(cid,seed.code,seed.name,seed.full_name,seed.pos);
    -- Dấu trừ đầu tên: phần thi chưa dạy, tạo ở trạng thái ẩn.
    for part in select * from unnest(seed.parts) with ordinality p(title,i) loop
      insert into chapters(class_id,title,order_index,guest_hidden) values(cid,ltrim(part.title,'-'),part.i,part.title like '-%');
    end loop;
  end loop;
end $$;

do $$
declare fn regprocedure;
begin
  foreach fn in array array['guard_guest_chapter()','guest_default_topic()','guard_catalog_identity()','guest_open_chapter(uuid)',
    'guest_exam_allowed(uuid,uuid)','guest_title_key(text)','guest_catalog(boolean)','guest_page(text,uuid,boolean,jsonb)',
    'guest_download(uuid)','guest_preview(uuid)','guest_reading_list(uuid,integer,integer)','guest_practice_pool(uuid,integer,date,uuid[])',
    'guest_update_documents(jsonb)','guest_title_matches(text[])','guest_reorder(text,uuid,uuid[])','guest_set_visible(text,uuid,boolean)',
    'guest_save_track(uuid,text,text)','guest_delete_track(uuid)','guest_delete_section(uuid)']::regprocedure[] loop
    execute format('revoke all on function %s from public,anon,authenticated',fn);
    execute format('grant execute on function %s to service_role',fn);
  end loop;
end $$;
