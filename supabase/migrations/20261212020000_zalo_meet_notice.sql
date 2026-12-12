ALTER TABLE public.zalo_configs
  ADD COLUMN IF NOT EXISTS notify_meet_created BOOLEAN NOT NULL DEFAULT TRUE;

-- MEET_NEW: ref_key = meeting_sessions.id, một lần cho mỗi phiên và nhóm.
ALTER TABLE public.zalo_reminder_log DROP CONSTRAINT IF EXISTS zalo_reminder_log_kind_check;
ALTER TABLE public.zalo_reminder_log
  ADD CONSTRAINT zalo_reminder_log_kind_check
  CHECK (kind IN ('HW_DAILY', 'SCHEDULE_60', 'SCHEDULE_30', 'HW_NEW', 'MEET_NEW'));
