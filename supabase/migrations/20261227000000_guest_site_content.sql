-- Nội dung trang giới thiệu cho khách: một dòng, có bản nháp và bản đã đăng.
-- draft null = không có thay đổi chưa đăng; published null = chưa đăng lần nào, trang dùng nội dung trong mã nguồn.
create table public.guest_site_content(
  only_row boolean primary key default true check(only_row),
  draft jsonb check(draft is null or jsonb_typeof(draft)='object' and octet_length(draft::text)<=200000),
  published jsonb check(published is null or jsonb_typeof(published)='object'),
  version int not null default 1,
  updated_at timestamptz,
  published_at timestamptz
);
insert into public.guest_site_content default values;
alter table public.guest_site_content enable row level security;
revoke all on public.guest_site_content from public,anon,authenticated;
grant select on public.guest_site_content to service_role;

create function public.guest_site_state() returns jsonb
language sql stable security definer set search_path=public as $$
select jsonb_build_object('draft',draft,'published',published,'version',version,'updatedAt',updated_at,'publishedAt',published_at)
from guest_site_content
$$;

-- Trả null khi p_version đã cũ: một cửa sổ khác vừa lưu hoặc đăng.
create function public.guest_save_site_draft(p_version int,p_draft jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
begin
  update guest_site_content set draft=nullif(p_draft,'null'::jsonb),version=version+1,updated_at=now() where version=p_version;
  return case when found then guest_site_state() end;
end $$;

create function public.guest_publish_site(p_version int) returns jsonb
language plpgsql security definer set search_path=public as $$
begin
  update guest_site_content set published=coalesce(draft,published),draft=null,version=version+1,updated_at=now(),
    published_at=case when draft is null then published_at else now() end
    where version=p_version;
  return case when found then guest_site_state() end;
end $$;

do $$
declare fn regprocedure;
begin
  foreach fn in array array['guest_site_state()','guest_save_site_draft(int,jsonb)','guest_publish_site(int)']::regprocedure[] loop
    execute format('revoke all on function %s from public,anon,authenticated',fn);
    execute format('grant execute on function %s to service_role',fn);
  end loop;
end $$;
