-- 008 bổ sung: người quản lý bot trong nhóm = tài khoản Zalo đã gõ /link MÃ.
-- Chỉ người này dùng được lệnh nhắc thủ công (/nhacbai, /nhaclich) và /huy.

ALTER TABLE public.zalo_configs
  ADD COLUMN IF NOT EXISTS admin_zalo_user_id TEXT CHECK (admin_zalo_user_id IS NULL OR char_length(admin_zalo_user_id) <= 128),
  ADD COLUMN IF NOT EXISTS admin_zalo_name TEXT CHECK (admin_zalo_name IS NULL OR char_length(admin_zalo_name) <= 200);

DROP FUNCTION IF EXISTS public.fn_zalo_link_class(TEXT, TEXT, TEXT);

-- Dùng mã liên kết (atomic). status = OK | INVALID | EXPIRED | USED; class_id, class_name khi OK.
CREATE OR REPLACE FUNCTION public.fn_zalo_link_class(
  p_code TEXT,
  p_chat_id TEXT,
  p_chat_title TEXT,
  p_admin_zalo_user_id TEXT,
  p_admin_zalo_name TEXT
)
RETURNS TABLE (status TEXT, class_id UUID, class_name TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code public.zalo_link_codes%ROWTYPE;
  v_name TEXT;
  v_norm TEXT := upper(btrim(coalesce(p_code, '')));
  v_admin TEXT := btrim(coalesce(p_admin_zalo_user_id, ''));
BEGIN
  IF v_norm !~ '^[A-Z0-9]{6}$'
     OR coalesce(btrim(p_chat_id), '') = '' OR char_length(p_chat_id) > 128
     OR v_admin = '' OR char_length(v_admin) > 128 THEN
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

  INSERT INTO public.zalo_configs AS z (class_id, chat_id, chat_title, is_enabled, linked_by, last_error, last_error_at, admin_zalo_user_id, admin_zalo_name)
  VALUES (v_code.class_id, btrim(p_chat_id), left(nullif(btrim(coalesce(p_chat_title, '')), ''), 200), TRUE, v_code.created_by, NULL, NULL,
          v_admin, left(nullif(btrim(coalesce(p_admin_zalo_name, '')), ''), 200))
  ON CONFLICT ON CONSTRAINT zalo_configs_class_id_key DO UPDATE
    SET chat_id = EXCLUDED.chat_id,
        chat_title = EXCLUDED.chat_title,
        is_enabled = TRUE,
        linked_by = EXCLUDED.linked_by,
        last_error = NULL,
        last_error_at = NULL,
        admin_zalo_user_id = EXCLUDED.admin_zalo_user_id,
        admin_zalo_name = EXCLUDED.admin_zalo_name;

  UPDATE public.zalo_link_codes SET used_at = NOW() WHERE code = v_norm;
  DELETE FROM public.zalo_link_codes WHERE zalo_link_codes.class_id = v_code.class_id AND used_at IS NULL;

  RETURN QUERY SELECT 'OK'::TEXT, v_code.class_id, v_name;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_zalo_link_class(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.fn_zalo_link_class(TEXT, TEXT, TEXT, TEXT, TEXT) FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.fn_zalo_link_class(TEXT, TEXT, TEXT, TEXT, TEXT) FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.fn_zalo_link_class(TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role';
  END IF;
END $$;
