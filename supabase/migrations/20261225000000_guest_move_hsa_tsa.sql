-- Bước cuối của đợt 1: chuyển 12 tài liệu HSA, TSA từ chương của Toán 12, Hóa 12 sang kì thi riêng.
-- Chạy sau 20261224000000_guest_tracks và sau khi FE mới đã phát hành.
-- Mã tài liệu, URL, lượt tải và lịch sử đọc không đổi. Số liệu khác dự kiến thì dừng, không đổi gì.
do $$
declare m record; old_id uuid; new_id uuid; topic uuid; n integer; moved integer:=0; before record; after record;
begin
  select count(*) docs,sum(downloads) downloads into before from guest_documents;
  for m in select * from (values
    ('HSA','12-Toán','HSA','Toán học và xử lí số liệu'),
    ('HSA','12-Hóa','HSA','Khoa học, chủ đề Hóa học'),
    ('TSA','12-Toán','TSA','Tư duy Toán học'),
    ('TSA','12-Hóa','TSA','Tư duy Khoa học, phần Hóa học')
  ) v(prefix,grade_block,code,section) loop
    begin
      select ch.id into strict old_id from chapters ch join classes c on c.id=ch.class_id
        where c.is_guest_catalog and c.grade_block=m.grade_block and (ch.title=m.prefix or ch.title like m.prefix||' (%');
      select ch.id into strict new_id from chapters ch join guest_tracks t on t.class_id=ch.class_id where t.code=m.code and ch.title=m.section;
      select id into strict topic from lessons where chapter_id=new_id and title='Đề thi thử';
    exception when no_data_found or too_many_rows then raise exception 'Mục lục khác dự kiến: % %',m.code,m.grade_block;
    end;
    if exists(select from lessons where chapter_id=old_id) then raise exception 'Chương cũ còn bài học: % %',m.code,m.grade_block; end if;
    update guest_documents set chapter_id=new_id,lesson_id=topic where chapter_id=old_id;
    get diagnostics n=row_count;
    if n<>3 then raise exception 'Cần đúng 3 tài liệu, gặp %: % %',n,m.code,m.grade_block; end if;
    moved:=moved+n;
    delete from chapters where id=old_id;
  end loop;
  update guest_tracks set visible=true where code in ('HSA','TSA');
  select count(*) docs,sum(downloads) downloads into after from guest_documents;
  if moved<>12 or before is distinct from after then raise exception 'Tổng tài liệu hoặc lượt tải bị lệch'; end if;
end $$;
