-- 009: Nhiều tài khoản Google cho Google Meet (kết nối qua OAuth Authorization Code).
-- Refresh token lưu trong Supabase Vault; bảng google_accounts chỉ giữ token_secret_id.
-- Mọi bảng/RPC mới chỉ service_role (Edge Function) sử dụng.

CREATE TABLE IF NOT EXISTS public.google_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  google_sub TEXT NOT NULL UNIQUE CHECK (char_length(google_sub) BETWEEN 1 AND 128),
  email TEXT NOT NULL CHECK (char_length(email) BETWEEN 1 AND 320),
  display_name TEXT CHECK (display_name IS NULL OR char_length(display_name) <= 200),
  scopes TEXT CHECK (scopes IS NULL OR char_length(scopes) <= 1000),
  token_secret_id UUID NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'NEEDS_RECONNECT')),
  last_error TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 300),
  last_error_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_google_accounts_single_default
  ON public.google_accounts (is_default)
  WHERE is_default;

CREATE OR REPLACE FUNCTION public.handle_google_accounts_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_google_accounts_updated_at ON public.google_accounts;
CREATE TRIGGER set_google_accounts_updated_at
  BEFORE UPDATE ON public.google_accounts
  FOR EACH ROW EXECUTE FUNCTION public.handle_google_accounts_updated_at();

CREATE TABLE IF NOT EXISTS public.google_oauth_states (
  state TEXT PRIMARY KEY CHECK (state ~ '^[0-9a-f]{64}$'),
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  return_hash TEXT CHECK (return_hash IS NULL OR (char_length(return_hash) <= 200 AND return_hash LIKE '#%')),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_google_oauth_states_expires_at
  ON public.google_oauth_states (expires_at);

ALTER TABLE public.meeting_sessions
  ADD COLUMN IF NOT EXISTS google_account_id UUID REFERENCES public.google_accounts(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_meeting_sessions_google_account_id
  ON public.meeting_sessions (google_account_id);

ALTER TABLE public.google_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.google_oauth_states ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.google_accounts FROM PUBLIC;
REVOKE ALL ON public.google_oauth_states FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON public.google_accounts FROM anon';
    EXECUTE 'REVOKE ALL ON public.google_oauth_states FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON public.google_accounts FROM authenticated';
    EXECUTE 'REVOKE ALL ON public.google_oauth_states FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT ALL ON public.google_accounts TO service_role';
    EXECUTE 'GRANT ALL ON public.google_oauth_states TO service_role';
  END IF;
END $$;

-- Thêm tài khoản mới hoặc cập nhật token theo google_sub.
-- Tài khoản đầu tiên (khi chưa có mặc định) tự động đặt làm mặc định.
CREATE OR REPLACE FUNCTION public.fn_google_account_upsert(
  p_sub TEXT,
  p_email TEXT,
  p_display_name TEXT,
  p_scopes TEXT,
  p_refresh_token TEXT,
  p_created_by UUID
)
RETURNS TABLE (id UUID, created BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub TEXT := btrim(coalesce(p_sub, ''));
  v_email TEXT := btrim(coalesce(p_email, ''));
  v_acc public.google_accounts%ROWTYPE;
  v_id UUID;
  v_secret_id UUID;
  v_has_default BOOLEAN;
BEGIN
  IF v_sub = '' OR char_length(v_sub) > 128
     OR v_email = '' OR char_length(v_email) > 320
     OR coalesce(p_refresh_token, '') = '' OR char_length(p_refresh_token) > 2000 THEN
    RAISE EXCEPTION 'invalid google account input' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('google_accounts_default'));

  SELECT * INTO v_acc FROM public.google_accounts a WHERE a.google_sub = v_sub FOR UPDATE;
  IF FOUND THEN
    PERFORM vault.update_secret(v_acc.token_secret_id, p_refresh_token);
    v_has_default := EXISTS (SELECT 1 FROM public.google_accounts a WHERE a.is_default AND a.id <> v_acc.id);
    UPDATE public.google_accounts
       SET email = v_email,
           display_name = left(nullif(btrim(coalesce(p_display_name, '')), ''), 200),
           scopes = left(nullif(btrim(coalesce(p_scopes, '')), ''), 1000),
           status = 'ACTIVE',
           last_error = NULL,
           last_error_at = NULL,
           is_default = CASE WHEN v_acc.is_default THEN TRUE ELSE NOT v_has_default END
     WHERE google_accounts.id = v_acc.id;
    RETURN QUERY SELECT v_acc.id, FALSE;
    RETURN;
  END IF;

  v_id := gen_random_uuid();
  v_secret_id := vault.create_secret(
    p_refresh_token,
    'google_account_token:' || v_id::text,
    'Google OAuth refresh token (spec 009)'
  );
  v_has_default := EXISTS (SELECT 1 FROM public.google_accounts a WHERE a.is_default);

  INSERT INTO public.google_accounts (
    id, google_sub, email, display_name, scopes, token_secret_id, is_default, status, created_by
  )
  VALUES (
    v_id,
    v_sub,
    v_email,
    left(nullif(btrim(coalesce(p_display_name, '')), ''), 200),
    left(nullif(btrim(coalesce(p_scopes, '')), ''), 1000),
    v_secret_id,
    NOT v_has_default,
    'ACTIVE',
    p_created_by
  );

  RETURN QUERY SELECT v_id, TRUE;
END;
$$;

-- Đọc refresh token đã giải mã từ Vault cho 1 tài khoản (chỉ service_role).
CREATE OR REPLACE FUNCTION public.fn_google_account_token(p_id UUID)
RETURNS TABLE (refresh_token TEXT, status TEXT, email TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT d.decrypted_secret, a.status, a.email
    FROM public.google_accounts a
    JOIN vault.decrypted_secrets d ON d.id = a.token_secret_id
   WHERE a.id = p_id;
$$;

-- Đặt tài khoản mặc định nguyên tử (chỉ áp dụng cho tài khoản đang ACTIVE).
CREATE OR REPLACE FUNCTION public.fn_google_account_set_default(p_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_acc public.google_accounts%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('google_accounts_default'));

  SELECT * INTO v_acc FROM public.google_accounts a WHERE a.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  IF v_acc.status <> 'ACTIVE' THEN
    RAISE EXCEPTION 'account requires reconnect before setting default' USING ERRCODE = '22023';
  END IF;

  UPDATE public.google_accounts SET is_default = FALSE WHERE is_default = TRUE AND google_accounts.id <> p_id;
  UPDATE public.google_accounts SET is_default = TRUE WHERE google_accounts.id = p_id;
  RETURN TRUE;
END;
$$;

-- Xoá tài khoản và secret tương ứng trong Vault.
CREATE OR REPLACE FUNCTION public.fn_google_account_delete(p_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_acc public.google_accounts%ROWTYPE;
BEGIN
  SELECT * INTO v_acc FROM public.google_accounts a WHERE a.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  DELETE FROM public.google_accounts WHERE google_accounts.id = p_id;
  DELETE FROM vault.secrets WHERE vault.secrets.id = v_acc.token_secret_id;
  RETURN TRUE;
END;
$$;

-- Tiêu thụ state OAuth dùng 1 lần (chống CSRF và replay).
CREATE OR REPLACE FUNCTION public.fn_google_oauth_state_consume(p_state TEXT)
RETURNS TABLE (created_by UUID, return_hash TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.google_oauth_states%ROWTYPE;
BEGIN
  IF coalesce(p_state, '') !~ '^[0-9a-f]{64}$' THEN
    RETURN;
  END IF;

  SELECT * INTO v_row FROM public.google_oauth_states s WHERE s.state = p_state FOR UPDATE;
  IF NOT FOUND OR v_row.used_at IS NOT NULL OR v_row.expires_at <= NOW() THEN
    RETURN;
  END IF;

  UPDATE public.google_oauth_states SET used_at = NOW() WHERE google_oauth_states.state = p_state;
  RETURN QUERY SELECT v_row.created_by, v_row.return_hash;
END;
$$;

DO $$
DECLARE
  f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.handle_google_accounts_updated_at()',
    'public.fn_google_account_upsert(TEXT, TEXT, TEXT, TEXT, TEXT, UUID)',
    'public.fn_google_account_token(UUID)',
    'public.fn_google_account_set_default(UUID)',
    'public.fn_google_account_delete(UUID)',
    'public.fn_google_oauth_state_consume(TEXT)'
  ] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION ' || f || ' FROM PUBLIC';
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON FUNCTION ' || f || ' FROM anon'; END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'REVOKE ALL ON FUNCTION ' || f || ' FROM authenticated'; END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN EXECUTE 'GRANT EXECUTE ON FUNCTION ' || f || ' TO service_role'; END IF;
  END LOOP;
END $$;
