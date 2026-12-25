-- Đề vừa tắt phát hành: ai đang thi dở (phiên ACTIVE còn giờ) vẫn lưu nháp, vào lại và nộp được;
-- lượt mới vẫn bị chặn. Trước đây cả ba hàm từ chối, học sinh bị đá khỏi phòng thi rồi mất bài.
-- Vá trên định nghĩa đang chạy (20261212000000_guest_portal đã đổi student_classes → exam_memberships),
-- và dừng migration nếu không khớp thay vì bỏ sót. CREATE OR REPLACE giữ nguyên quyền EXECUTE.
do $$
declare
  r record; src text;
begin
  for r in select * from (values
    ('update_exam_attempt', ' OR NOT h.is_published', ''),
    ('commit_exam_submission', ' OR NOT h.is_published', ''),
    ('init_exam_attempt', ' OR NOT h.is_published', ''),
    -- Kiểm sau khi đã khóa phiên: nộp xong ở tab khác cùng lúc cũng không mở được lượt mới.
    -- 90 giây khớp thời gian ân hạn của commit_exam_submission.
    ('init_exam_attempt', E'AND status = ''ACTIVE'' FOR UPDATE;\n',
     E'AND status = ''ACTIVE'' FOR UPDATE;\n'
     '  IF NOT h.is_published AND (s.id IS NULL OR clock_timestamp() >\n'
     '    s.created_at + h.duration_minutes * interval ''1 minute'' + interval ''90 seconds'')\n'
     '    THEN RAISE EXCEPTION ''INVALID_EXAM''; END IF;\n')
  ) v(fn, old_text, new_text) loop
    select pg_get_functiondef(p.oid) into strict src from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    if (length(src) - length(replace(src, r.old_text, ''))) <> length(r.old_text) then
      raise exception 'Review publication check in %', r.fn;
    end if;
    execute replace(src, r.old_text, r.new_text);
  end loop;
end $$;
