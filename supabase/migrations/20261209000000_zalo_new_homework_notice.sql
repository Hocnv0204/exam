-- 008 bổ sung 3: bot Zalo thông báo vào nhóm lớp khi có bài mới (mỗi bài 1 lần).
-- Công tắc theo lớp, mặc định bật.

ALTER TABLE public.zalo_configs
  ADD COLUMN IF NOT EXISTS notify_new_homework BOOLEAN NOT NULL DEFAULT TRUE;

-- HW_NEW: ref_key = '<homework_id>' — chặn thông báo trùng cho cùng bài trong cùng nhóm.
ALTER TABLE public.zalo_reminder_log DROP CONSTRAINT IF EXISTS zalo_reminder_log_kind_check;
ALTER TABLE public.zalo_reminder_log
  ADD CONSTRAINT zalo_reminder_log_kind_check CHECK (kind IN ('HW_DAILY', 'SCHEDULE_60', 'SCHEDULE_30', 'HW_NEW'));
