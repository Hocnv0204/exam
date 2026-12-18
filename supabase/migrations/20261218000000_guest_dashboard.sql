-- Guest portal activity analytics: baseline snapshot, anonymous sessions/events, and admin dashboard RPCs.

create table if not exists public.guest_analytics_meta (
  id smallint primary key default 1 check (id = 1),
  tracked_since timestamptz not null default now()
);

create table if not exists public.guest_legacy_downloads (
  document_id uuid primary key,
  downloads bigint not null check (downloads >= 0)
);

-- Capture measurement start and existing document counters once; never re-snapshot on re-run.
do $$
begin
  if not exists (select 1 from public.guest_analytics_meta where id = 1) then
    insert into public.guest_analytics_meta (id, tracked_since)
    values (1, now());

    insert into public.guest_legacy_downloads (document_id, downloads)
    select d.id, greatest(d.downloads, 0)
    from public.guest_documents d;
  end if;
end $$;

create table if not exists public.guest_visits (
  id uuid primary key,
  created_at timestamptz not null default now()
);
create index if not exists idx_guest_visits_created_at on public.guest_visits(created_at);

create table if not exists public.guest_visit_pages (
  session_id uuid not null references public.guest_visits(id) on delete cascade,
  page text not null check (page in ('intro', 'roadmap', 'trial', 'lab', 'library', 'exams', 'results')),
  created_at timestamptz not null default now(),
  primary key (session_id, page)
);
create index if not exists idx_guest_visit_pages_created_at on public.guest_visit_pages(created_at, page);

create table if not exists public.guest_events (
  kind text not null check (kind in ('download', 'practice', 'exam_start')),
  event_id uuid not null,
  -- Deleting a PDF removes its ranking, not the download from historical totals.
  document_id uuid references public.guest_documents(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (kind, event_id),
  constraint guest_events_document_check check (kind = 'download' or document_id is null)
);
create index if not exists idx_guest_events_kind_created_at on public.guest_events(kind, created_at);
create index if not exists idx_guest_events_download_doc on public.guest_events(created_at, document_id) where kind = 'download';
create index if not exists idx_submissions_guest_analytics on public.submissions(submitted_at, homework_id, student_id) where status = 'SUBMITTED';

alter table public.guest_analytics_meta enable row level security;
alter table public.guest_legacy_downloads enable row level security;
alter table public.guest_visits enable row level security;
alter table public.guest_visit_pages enable row level security;
alter table public.guest_events enable row level security;

revoke all on public.guest_analytics_meta, public.guest_legacy_downloads,
  public.guest_visits, public.guest_visit_pages, public.guest_events from public, anon, authenticated;
grant all on public.guest_analytics_meta, public.guest_legacy_downloads,
  public.guest_visits, public.guest_visit_pages, public.guest_events to service_role;

-- Idempotently record a session start and first visit to each allowed page within that session.
create or replace function public.guest_record_visit(
  p_session_id uuid,
  p_page text,
  p_rate_key text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_session_id is null then
    raise exception 'INVALID_SESSION';
  end if;
  if p_page is null or p_page not in ('intro', 'roadmap', 'trial', 'lab', 'library', 'exams', 'results') then
    raise exception 'INVALID_PAGE';
  end if;
  if p_rate_key is null or p_rate_key !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_RATE_KEY';
  end if;

  -- Reuse short-lived storage but allow a classroom sharing one IP to visit
  -- all seven pages without using up the separate practice budget.
  delete from public.guest_practice_limits where expires_at < now();
  insert into public.guest_practice_limits (key, expires_at)
    values ('visit:' || p_rate_key, now() + interval '1 minute')
  on conflict (key) do update set hits = guest_practice_limits.hits + 1
    where guest_practice_limits.hits < 420;
  if not found then return false; end if;

  insert into public.guest_visits (id)
  values (p_session_id)
  on conflict (id) do nothing;

  insert into public.guest_visit_pages (session_id, page)
  values (p_session_id, p_page)
  on conflict (session_id, page) do nothing;

  return true;
end $$;

-- Idempotently record guest portal events; exam_start must belong to a guest profile and guest catalog exam.
create or replace function public.guest_record_event(
  p_kind text,
  p_event_id uuid,
  p_document_id uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inserted boolean := false;
begin
  if p_event_id is null then
    raise exception 'INVALID_EVENT';
  end if;

  if p_kind = 'download' then
    if p_document_id is null or not exists (
      select 1 from public.guest_documents where id = p_document_id
    ) then
      raise exception 'INVALID_DOCUMENT';
    end if;
  elsif p_kind = 'practice' then
    if p_document_id is not null then
      raise exception 'INVALID_EVENT';
    end if;
  elsif p_kind = 'exam_start' then
    if p_document_id is not null then
      raise exception 'INVALID_EVENT';
    end if;
    if not exists (
      select 1
      from public.exam_sessions es
      join public.profiles p on p.id = es.student_id
      join public.homeworks h on h.id = es.homework_id
      join public.lessons l on l.id = h.lesson_id
      join public.chapters ch on ch.id = l.chapter_id
      join public.classes c on c.id = ch.class_id
      where es.id = p_event_id
        and p.is_guest
        and h.type = 'EXAM'
        and c.is_guest_catalog
    ) then
      raise exception 'INVALID_EXAM_SESSION';
    end if;
  else
    raise exception 'INVALID_KIND';
  end if;

  insert into public.guest_events (kind, event_id, document_id)
  values (p_kind, p_event_id, p_document_id)
  on conflict (kind, event_id) do nothing
  returning true into v_inserted;

  return coalesce(v_inserted, false);
end $$;

-- Aggregate guest portal metrics from 00:00 of the starting day in Asia/Ho_Chi_Minh through now.
create or replace function public.guest_analytics(p_period text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_today_local timestamp := date_trunc('day', v_now at time zone 'Asia/Ho_Chi_Minh');
  v_since timestamptz;
  v_tracked_since timestamptz;
  v_legacy_downloads bigint;
  v_result jsonb;
begin
  if p_period is null or p_period not in ('today', '7d', '30d', 'all') then
    raise exception 'INVALID_PERIOD';
  end if;

  v_since := case p_period
    when 'today' then v_today_local at time zone 'Asia/Ho_Chi_Minh'
    when '7d' then (v_today_local - interval '6 days') at time zone 'Asia/Ho_Chi_Minh'
    when '30d' then (v_today_local - interval '29 days') at time zone 'Asia/Ho_Chi_Minh'
    else '-infinity'::timestamptz
  end;

  select m.tracked_since into v_tracked_since
  from public.guest_analytics_meta m
  where m.id = 1;

  with event_counts as (
    select
      count(*) filter (where e.kind = 'download')::bigint as downloads,
      count(*) filter (where e.kind = 'exam_start')::bigint as exam_starts,
      count(*) filter (where e.kind = 'practice')::bigint as practices
    from public.guest_events e
    where e.created_at >= v_since
      and e.created_at <= v_now
  ),
  guest_submissions as (
    select h.id as exam_id, h.title as exam_title
    from public.submissions s
    join public.profiles p on p.id = s.student_id
    join public.homeworks h on h.id = s.homework_id
    join public.lessons l on l.id = h.lesson_id
    join public.chapters ch on ch.id = l.chapter_id
    join public.classes c on c.id = ch.class_id
    where s.status = 'SUBMITTED'
      and p.is_guest
      and h.type = 'EXAM'
      and c.is_guest_catalog
      and s.submitted_at >= v_since
      and s.submitted_at <= v_now
  ),
  page_counts as (
    select gvp.page, count(*)::bigint as visits
    from public.guest_visit_pages gvp
    where gvp.created_at >= v_since
      and gvp.created_at <= v_now
    group by gvp.page
  ),
  pages_json as (
    select coalesce(jsonb_agg(
      jsonb_build_object('page', p.page, 'visits', coalesce(pc.visits, 0))
      order by p.ord
    ), '[]'::jsonb) as items
    from unnest(array['intro', 'roadmap', 'trial', 'lab', 'library', 'exams', 'results']) with ordinality as p(page, ord)
    left join page_counts pc on pc.page = p.page
  ),
  top_docs as (
    select d.id, d.title, count(*)::bigint as cnt
    from public.guest_events e
    join public.guest_documents d on d.id = e.document_id
    where e.kind = 'download'
      and e.created_at >= v_since
      and e.created_at <= v_now
    group by d.id, d.title
    order by cnt desc, d.title asc, d.id asc
    limit 5
  ),
  top_exams as (
    select gs.exam_id as id, gs.exam_title as title, count(*)::bigint as cnt
    from guest_submissions gs
    group by gs.exam_id, gs.exam_title
    order by cnt desc, gs.exam_title asc, gs.exam_id asc
    limit 5
  )
  select jsonb_build_object(
    'period', p_period,
    'trackedSince', v_tracked_since,
    'totals', jsonb_build_object(
      'visits', (select count(*)::bigint from public.guest_visits v where v.created_at >= v_since and v.created_at <= v_now),
      'downloads', (select ec.downloads from event_counts ec),
      'examStarts', (select ec.exam_starts from event_counts ec),
      'submissions', (select count(*)::bigint from guest_submissions),
      'practices', (select ec.practices from event_counts ec),
      'guestAccounts', (select count(*)::bigint from public.profiles p where p.is_guest)
    ),
    'pages', (select pj.items from pages_json pj),
    'topDocuments', coalesce((
      select jsonb_agg(jsonb_build_object('id', td.id, 'title', td.title, 'count', td.cnt) order by td.cnt desc, td.title asc, td.id asc)
      from top_docs td
    ), '[]'::jsonb),
    'topExams', coalesce((
      select jsonb_agg(jsonb_build_object('id', te.id, 'title', te.title, 'count', te.cnt) order by te.cnt desc, te.title asc, te.id asc)
      from top_exams te
    ), '[]'::jsonb)
  ) into v_result;

  if p_period = 'all' then
    select coalesce(sum(ld.downloads), 0)::bigint into v_legacy_downloads
    from public.guest_legacy_downloads ld;
    v_result := v_result || jsonb_build_object('legacyDownloads', v_legacy_downloads);
  end if;

  return v_result;
end $$;

revoke all on function
  public.guest_record_visit(uuid, text, text),
  public.guest_record_event(text, uuid, uuid),
  public.guest_analytics(text)
from public, anon, authenticated;

grant execute on function
  public.guest_record_visit(uuid, text, text),
  public.guest_record_event(text, uuid, uuid),
  public.guest_analytics(text)
to service_role;
