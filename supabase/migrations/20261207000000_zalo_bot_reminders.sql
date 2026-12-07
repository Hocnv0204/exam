-- 008 — Bot Zalo nhắc bài tập đến hạn & lịch học.
-- Mọi bảng chỉ đọc/ghi qua Edge Function (service role): RLS bật, không có policy cho anon/authenticated.

-- 1) Liên kết lớp ↔ nhóm Zalo (mỗi lớp tối đa 1 nhóm).
CREATE TABLE IF NOT EXISTS public.zalo_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id UUID NOT NULL UNIQUE REFERENCES public.classes(id) ON DELETE CASCADE,
  chat_id TEXT NOT NULL CHECK (char_length(chat_id) BETWEEN 1 AND 128),
  chat_title TEXT CHECK (chat_title IS NULL OR char_length(chat_title) <= 200),
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  remind_homework BOOLEAN NOT NULL DEFAULT TRUE,  -- 07:00 / 12:00 / 20:00: bài có hạn trong 3 ngày, mỗi bài 1 tin
  remind_schedule BOOLEAN NOT NULL DEFAULT TRUE,  -- 1 tiếng và 30 phút trước giờ học
  linked_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  last_error TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 300),
  last_error_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_zalo_configs_chat_id ON public.zalo_configs(chat_id);

-- 2) Mã liên kết dùng một lần, hết hạn sau 15 phút (admin tạo ở trang lớp, gõ /link <mã> trong nhóm).
CREATE TABLE IF NOT EXISTS public.zalo_link_codes (
  code TEXT PRIMARY KEY CHECK (code ~ '^[A-Z0-9]{6}$'),
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_zalo_link_codes_class_id ON public.zalo_link_codes(class_id);

-- 3) Lịch học cố định hằng tuần. weekday theo ISO: 1 = Thứ 2 … 7 = Chủ nhật. Giờ Việt Nam.
CREATE TABLE IF NOT EXISTS public.class_schedule_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  weekday SMALLINT NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  start_time TIME NOT NULL,
  end_time TIME,
  note TEXT CHECK (note IS NULL OR char_length(note) <= 200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT class_schedule_slots_time_order CHECK (end_time IS NULL OR end_time > start_time),
  CONSTRAINT class_schedule_slots_unique UNIQUE (class_id, weekday, start_time)
);
CREATE INDEX IF NOT EXISTS idx_class_schedule_slots_class_id ON public.class_schedule_slots(class_id);

-- 4) Nhật ký nhắc đã gửi — chống gửi trùng khi job chạy lại.
-- ref_key: HW_DAILY = '<homework_id>:<YYYY-MM-DD>:<07|12|20>', SCHEDULE_60/SCHEDULE_30 = '<slot_id>:<YYYY-MM-DD>'.
CREATE TABLE IF NOT EXISTS public.zalo_reminder_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('HW_DAILY', 'SCHEDULE_60', 'SCHEDULE_30')),
  ref_key TEXT NOT NULL CHECK (char_length(ref_key) <= 200),
  chat_id TEXT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT zalo_reminder_log_unique UNIQUE (kind, ref_key, chat_id)
);
CREATE INDEX IF NOT EXISTS idx_zalo_reminder_log_sent_at ON public.zalo_reminder_log(sent_at);

ALTER TABLE public.zalo_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.zalo_link_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_schedule_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.zalo_reminder_log ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.zalo_configs, public.zalo_link_codes, public.class_schedule_slots, public.zalo_reminder_log FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON public.zalo_configs, public.zalo_link_codes, public.class_schedule_slots, public.zalo_reminder_log FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON public.zalo_configs, public.zalo_link_codes, public.class_schedule_slots, public.zalo_reminder_log FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT ALL ON public.zalo_configs, public.zalo_link_codes, public.class_schedule_slots, public.zalo_reminder_log TO service_role';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.handle_zalo_configs_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_zalo_configs_updated_at ON public.zalo_configs;
CREATE TRIGGER set_zalo_configs_updated_at
  BEFORE UPDATE ON public.zalo_configs
  FOR EACH ROW EXECUTE FUNCTION public.handle_zalo_configs_updated_at();

-- 5) Dùng mã liên kết (atomic): khoá mã, kiểm hạn + chưa dùng, upsert liên kết, đánh dấu đã dùng.
-- Trả về 1 dòng: status = OK | INVALID | EXPIRED | USED; class_id, class_name khi OK.
CREATE OR REPLACE FUNCTION public.fn_zalo_link_class(p_code TEXT, p_chat_id TEXT, p_chat_title TEXT)
RETURNS TABLE (status TEXT, class_id UUID, class_name TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code public.zalo_link_codes%ROWTYPE;
  v_name TEXT;
  v_norm TEXT := upper(btrim(coalesce(p_code, '')));
BEGIN
  IF v_norm !~ '^[A-Z0-9]{6}$' OR coalesce(btrim(p_chat_id), '') = '' OR char_length(p_chat_id) > 128 THEN
    RETURN QUERY SELECT 'INVALID'::TEXT, NULL::UUID, NULL::TEXT;
    RETURN;
  END IF;

  SELECT * INTO v_code FROM public.zalo_link_codes c WHERE c.code = v_norm FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'INVALID'::TEXT, NULL::UUID, NULL::TEXT;
    RETURN;
  END IF;
  IF v_code.used_at IS NOT NULL THEN
    RETURN QUERY SELECT 'USED'::TEXT, NULL::UUID, NULL::TEXT;
    RETURN;
  END IF;
  IF v_code.expires_at <= NOW() THEN
    RETURN QUERY SELECT 'EXPIRED'::TEXT, NULL::UUID, NULL::TEXT;
    RETURN;
  END IF;

  SELECT cl.name INTO v_name FROM public.classes cl WHERE cl.id = v_code.class_id;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'INVALID'::TEXT, NULL::UUID, NULL::TEXT;
    RETURN;
  END IF;

  INSERT INTO public.zalo_configs AS z (class_id, chat_id, chat_title, is_enabled, linked_by, last_error, last_error_at)
  VALUES (v_code.class_id, btrim(p_chat_id), left(nullif(btrim(coalesce(p_chat_title, '')), ''), 200), TRUE, v_code.created_by, NULL, NULL)
  ON CONFLICT ON CONSTRAINT zalo_configs_class_id_key DO UPDATE
    SET chat_id = EXCLUDED.chat_id,
        chat_title = EXCLUDED.chat_title,
        is_enabled = TRUE,
        linked_by = EXCLUDED.linked_by,
        last_error = NULL,
        last_error_at = NULL;

  UPDATE public.zalo_link_codes SET used_at = NOW() WHERE code = v_norm;
  -- Mã cũ chưa dùng của cùng lớp không còn ý nghĩa.
  DELETE FROM public.zalo_link_codes WHERE zalo_link_codes.class_id = v_code.class_id AND used_at IS NULL;

  RETURN QUERY SELECT 'OK'::TEXT, v_code.class_id, v_name;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_zalo_link_class(TEXT, TEXT, TEXT) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.fn_zalo_link_class(TEXT, TEXT, TEXT) FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.fn_zalo_link_class(TEXT, TEXT, TEXT) FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.fn_zalo_link_class(TEXT, TEXT, TEXT) TO service_role';
  END IF;
END $$;
