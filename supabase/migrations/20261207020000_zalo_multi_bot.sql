-- 008 bổ sung 2: nhiều bot Zalo (mỗi bot Zalo tối đa 3 nhóm).
-- Token và secret webhook của từng bot lưu trong Supabase Vault (mã hoá); bảng chỉ giữ id secret.
-- Mọi bảng/RPC chỉ service role (Edge Function) dùng.

CREATE TABLE IF NOT EXISTS public.zalo_bots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  zalo_bot_id TEXT NOT NULL UNIQUE CHECK (char_length(zalo_bot_id) BETWEEN 1 AND 64),
  display_name TEXT CHECK (display_name IS NULL OR char_length(display_name) <= 200),
  account_name TEXT CHECK (account_name IS NULL OR char_length(account_name) <= 200),
  token_secret_id UUID NOT NULL,
  webhook_secret_id UUID NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_error TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 300),
  last_error_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.zalo_bots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.zalo_bots FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON public.zalo_bots FROM anon'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'REVOKE ALL ON public.zalo_bots FROM authenticated'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN EXECUTE 'GRANT ALL ON public.zalo_bots TO service_role'; END IF;
END $$;

DROP TRIGGER IF EXISTS set_zalo_bots_updated_at ON public.zalo_bots;
CREATE TRIGGER set_zalo_bots_updated_at
  BEFORE UPDATE ON public.zalo_bots
  FOR EACH ROW EXECUTE FUNCTION public.handle_zalo_configs_updated_at();

-- Nhóm nào dùng bot nào (bot đã nhận lệnh /link trong nhóm). Xoá bot → liên kết mất bot (job bỏ qua, thẻ lớp báo).
ALTER TABLE public.zalo_configs
  ADD COLUMN IF NOT EXISTS bot_id UUID REFERENCES public.zalo_bots(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_zalo_configs_bot_id ON public.zalo_configs(bot_id);

-- Thêm bot mới hoặc cập nhật token của bot đã có (theo zalo_bot_id). Trả id và created.
CREATE OR REPLACE FUNCTION public.fn_zalo_bot_upsert(
  p_zalo_bot_id TEXT,
  p_display_name TEXT,
  p_account_name TEXT,
  p_token TEXT,
  p_webhook_secret TEXT,
  p_created_by UUID
)
RETURNS TABLE (id UUID, created BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bot public.zalo_bots%ROWTYPE;
  v_id UUID;
  v_token_id UUID;
  v_hook_id UUID;
BEGIN
  IF coalesce(btrim(p_zalo_bot_id), '') = '' OR char_length(p_zalo_bot_id) > 64
     OR coalesce(p_token, '') = '' OR char_length(p_token) > 400
     OR coalesce(p_webhook_secret, '') = '' OR char_length(p_webhook_secret) NOT BETWEEN 8 AND 256 THEN
    RAISE EXCEPTION 'invalid bot input' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_bot FROM public.zalo_bots b WHERE b.zalo_bot_id = btrim(p_zalo_bot_id) FOR UPDATE;
  IF FOUND THEN
    PERFORM vault.update_secret(v_bot.token_secret_id, p_token);
    PERFORM vault.update_secret(v_bot.webhook_secret_id, p_webhook_secret);
    UPDATE public.zalo_bots
       SET display_name = left(nullif(btrim(coalesce(p_display_name, '')), ''), 200),
           account_name = left(nullif(btrim(coalesce(p_account_name, '')), ''), 200),
           is_active = TRUE, last_error = NULL, last_error_at = NULL
     WHERE zalo_bots.id = v_bot.id;
    RETURN QUERY SELECT v_bot.id, FALSE;
    RETURN;
  END IF;

  v_id := gen_random_uuid();
  v_token_id := vault.create_secret(p_token, 'zalo_bot_token:' || v_id::text, 'Token bot Zalo (spec 008)');
  v_hook_id := vault.create_secret(p_webhook_secret, 'zalo_bot_webhook:' || v_id::text, 'Secret webhook bot Zalo (spec 008)');
  INSERT INTO public.zalo_bots (id, zalo_bot_id, display_name, account_name, token_secret_id, webhook_secret_id, created_by)
  VALUES (v_id, btrim(p_zalo_bot_id),
          left(nullif(btrim(coalesce(p_display_name, '')), ''), 200),
          left(nullif(btrim(coalesce(p_account_name, '')), ''), 200),
          v_token_id, v_hook_id, p_created_by);
  RETURN QUERY SELECT v_id, TRUE;
END;
$$;

-- Đọc token + secret webhook của 1 bot (chỉ Edge Function).
CREATE OR REPLACE FUNCTION public.fn_zalo_bot_secrets(p_bot_id UUID)
RETURNS TABLE (token TEXT, webhook_secret TEXT, is_active BOOLEAN)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT t.decrypted_secret, w.decrypted_secret, b.is_active
    FROM public.zalo_bots b
    JOIN vault.decrypted_secrets t ON t.id = b.token_secret_id
    JOIN vault.decrypted_secrets w ON w.id = b.webhook_secret_id
   WHERE b.id = p_bot_id;
$$;

-- Xoá bot và secret Vault của nó. Liên kết nhóm còn lại mất bot (bot_id = NULL).
CREATE OR REPLACE FUNCTION public.fn_zalo_bot_delete(p_bot_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bot public.zalo_bots%ROWTYPE;
BEGIN
  SELECT * INTO v_bot FROM public.zalo_bots b WHERE b.id = p_bot_id FOR UPDATE;
  IF NOT FOUND THEN RETURN FALSE; END IF;
  DELETE FROM public.zalo_bots WHERE zalo_bots.id = p_bot_id;
  DELETE FROM vault.secrets WHERE vault.secrets.id IN (v_bot.token_secret_id, v_bot.webhook_secret_id);
  RETURN TRUE;
END;
$$;

-- Liên kết nhóm: thêm bot đã nhận lệnh (p_bot_id).
DROP FUNCTION IF EXISTS public.fn_zalo_link_class(TEXT, TEXT, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.fn_zalo_link_class(
  p_code TEXT,
  p_chat_id TEXT,
  p_chat_title TEXT,
  p_admin_zalo_user_id TEXT,
  p_admin_zalo_name TEXT,
  p_bot_id UUID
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
     OR v_admin = '' OR char_length(v_admin) > 128
     OR p_bot_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.zalo_bots b WHERE b.id = p_bot_id AND b.is_active) THEN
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

  INSERT INTO public.zalo_configs AS z (class_id, chat_id, chat_title, is_enabled, linked_by, last_error, last_error_at, admin_zalo_user_id, admin_zalo_name, bot_id)
  VALUES (v_code.class_id, btrim(p_chat_id), left(nullif(btrim(coalesce(p_chat_title, '')), ''), 200), TRUE, v_code.created_by, NULL, NULL,
          v_admin, left(nullif(btrim(coalesce(p_admin_zalo_name, '')), ''), 200), p_bot_id)
  ON CONFLICT ON CONSTRAINT zalo_configs_class_id_key DO UPDATE
    SET chat_id = EXCLUDED.chat_id,
        chat_title = EXCLUDED.chat_title,
        is_enabled = TRUE,
        linked_by = EXCLUDED.linked_by,
        last_error = NULL,
        last_error_at = NULL,
        admin_zalo_user_id = EXCLUDED.admin_zalo_user_id,
        admin_zalo_name = EXCLUDED.admin_zalo_name,
        bot_id = EXCLUDED.bot_id;

  UPDATE public.zalo_link_codes SET used_at = NOW() WHERE code = v_norm;
  DELETE FROM public.zalo_link_codes WHERE zalo_link_codes.class_id = v_code.class_id AND used_at IS NULL;

  RETURN QUERY SELECT 'OK'::TEXT, v_code.class_id, v_name;
END;
$$;

DO $$
DECLARE
  f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.fn_zalo_bot_upsert(TEXT, TEXT, TEXT, TEXT, TEXT, UUID)',
    'public.fn_zalo_bot_secrets(UUID)',
    'public.fn_zalo_bot_delete(UUID)',
    'public.fn_zalo_link_class(TEXT, TEXT, TEXT, TEXT, TEXT, UUID)'
  ] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION ' || f || ' FROM PUBLIC';
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON FUNCTION ' || f || ' FROM anon'; END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'REVOKE ALL ON FUNCTION ' || f || ' FROM authenticated'; END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN EXECUTE 'GRANT EXECUTE ON FUNCTION ' || f || ' TO service_role'; END IF;
  END LOOP;
END $$;
