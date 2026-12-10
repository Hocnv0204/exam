# 009 — Nhiều tài khoản Google cho Google Meet (kết nối bằng "Đăng nhập với Google")

> Trạng thái: **PLAN + TASKS (2026-12-10) — người dùng sẽ giao implement cho AI khác.** Chưa implement, chưa deploy.
> Người implement: đọc `AGENTS.md`, `CLAUDE.md`, file này; mọi điểm "Quyết định" dưới đây đã chốt, không đổi khi chưa hỏi người dùng.

## Bối cảnh & vấn đề
- Meet hiện dùng **một** tài khoản Google cố định: `supabase/functions/_shared/google.ts` đọc `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
  `GOOGLE_REFRESH_TOKEN` (env, token lấy tay từ OAuth Playground). `meet-create` tạo Space, `meet-sync` (cron `x-cron-secret` = `CRON_SECRET`
  hoặc admin bấm "Đồng bộ ngay") đọc conferenceRecords/recordings.
- **Ràng buộc Google**: Space thuộc tài khoản đã tạo nó; recordings nằm trong Drive tài khoản đó; chỉ token của chính tài khoản đó đọc được.
  → Đổi tài khoản phải **nhớ tài khoản theo từng phòng**, nếu không phòng cũ (PENDING) sẽ không đồng bộ được.
- Dữ liệu cloud (2026-12-10): `meeting_sessions` 105 READY, 4 PENDING, 4 EXPIRED.

## Mục tiêu
1. Admin bấm **"Kết nối tài khoản Google"** → đăng nhập + **Cho phép** như "Đăng nhập với Google" → hệ thống tự lấy refresh token, email, lưu mã hoá.
   Không ai copy token, không đặt secret tay.
2. Nhiều tài khoản; chọn **tài khoản mặc định** để tạo phòng mới; đổi bất kỳ lúc nào.
3. Mỗi phòng ghi `google_account_id`; tạo/đồng bộ luôn dùng đúng tài khoản của phòng → đổi mặc định không làm hỏng phòng cũ.
4. Token hỏng (thu hồi, hết hạn) → tài khoản hiện "Cần kết nối lại"; bấm kết nối lại cùng email là chữa được, không mất phòng.

## Quyết định đã chốt
- OAuth **Authorization Code flow** phía server (Edge Function), `access_type=offline`, `prompt=consent` (luôn có refresh_token), `include_granted_scopes=true`.
- **Scopes**: `openid email` + **đúng các scope Meet mà token hiện tại đang dùng**. T0 xác định chính xác (gọi
  `https://oauth2.googleapis.com/tokeninfo?access_token=…` với access token sinh từ `GOOGLE_REFRESH_TOKEN` hiện tại; không in token ra log/chat).
  Kỳ vọng: `https://www.googleapis.com/auth/meetings.space.created` (+ `meetings.space.readonly` nếu đang có). Không xin scope Drive nếu token hiện tại không có.
- Dùng lại **OAuth client hiện tại** (`GOOGLE_CLIENT_ID/SECRET` giữ trong env). Người dùng thêm **một lần** redirect URI
  `https://fpeqddxhhsngntybyson.supabase.co/functions/v1/google-oauth` vào *Authorized redirect URIs* của client đó (Google Cloud Console).
- Refresh token lưu **Supabase Vault** (giống `zalo_bots`, xem `supabase/migrations/20261207020000_zalo_multi_bot.sql`); bảng chỉ giữ `token_secret_id`.
  Token không bao giờ trả về trình duyệt, không log.
- `state` OAuth: chuỗi ngẫu nhiên 32 byte lưu DB (hết hạn 10 phút, dùng 1 lần, gắn admin tạo) — chống CSRF và chặn người lạ gắn tài khoản.
- Định danh tài khoản theo `google_sub` (claim `sub` của id_token/userinfo), hiển thị `email`. Kết nối lại cùng `sub` → cập nhật token, giữ id.
- Tài khoản env hiện tại được **nhập vào bảng** khi deploy (action `import-env`), đặt làm mặc định, gán cho mọi `meeting_sessions` chưa có tài khoản.
  Sau đó code **không còn đọc `GOOGLE_REFRESH_TOKEN`** (giữ biến để rollback, xoá sau).
- Xoá tài khoản: chặn nếu còn phòng PENDING dùng nó (409) trừ khi xác nhận; phòng READY vẫn giữ link video đã lưu (không cần token nữa).
- Không đổi luồng đăng nhập của học sinh/admin (không dùng Supabase Auth Google provider).

## Thiết kế dữ liệu — migration `supabase/migrations/20261210000000_google_accounts.sql`
```text
google_accounts
  id uuid pk default gen_random_uuid()
  google_sub text not null unique (≤128)
  email text not null (≤320)
  display_name text null (≤200)
  scopes text null (≤1000)                 -- scope Google trả về khi đổi code
  token_secret_id uuid not null            -- vault.secrets.id của refresh token
  is_default boolean not null default false
  status text not null default 'ACTIVE' check in ('ACTIVE','NEEDS_RECONNECT')
  last_error text null (≤300), last_error_at timestamptz null
  created_by uuid → profiles(id) on delete set null
  created_at, updated_at (trigger)
  UNIQUE INDEX partial: (is_default) WHERE is_default   -- tối đa 1 mặc định

google_oauth_states
  state text pk (64 hex)  ·  created_by uuid not null → profiles(id) on delete cascade
  return_hash text null (≤200, chỉ dạng '#…' nội bộ)  ·  expires_at timestamptz not null  ·  used_at timestamptz null  ·  created_at

meeting_sessions: ADD COLUMN google_account_id uuid null → google_accounts(id) on delete set null; index.
```
- RLS bật cả 2 bảng mới, REVOKE PUBLIC/anon/authenticated, GRANT service_role.
- RPC (SECURITY DEFINER, `SET search_path = public`, chỉ `service_role`):
  - `fn_google_account_upsert(p_sub, p_email, p_display_name, p_scopes, p_refresh_token, p_created_by) → (id uuid, created boolean)`:
    có `sub` → `vault.update_secret`, cập nhật email/scopes, `status='ACTIVE'`, xoá lỗi; chưa có → `vault.create_secret(token, 'google_account_token:'||id)`
    và insert; **nếu chưa có tài khoản mặc định nào thì đặt tài khoản này mặc định**.
  - `fn_google_account_token(p_id) → (refresh_token text, status text)` đọc `vault.decrypted_secrets`.
  - `fn_google_account_set_default(p_id) → boolean` (atomic: bỏ mặc định cũ, đặt mới; chỉ cho tài khoản ACTIVE).
  - `fn_google_account_delete(p_id) → boolean` xoá dòng + secret Vault.
  - `fn_google_oauth_state_consume(p_state) → (created_by uuid, return_hash text)`: khoá dòng, kiểm chưa dùng + chưa hết hạn, đánh dấu used; sai → 0 dòng.

## Edge Functions
### `google-oauth` (MỚI, `verify_jwt = false` trong `supabase/config.toml` — Google redirect không có JWT)
- `POST ?action=start` (**ADMIN**, `requireAuth` + role) body `{ returnHash? }` → sinh state, lưu `google_oauth_states`, trả
  `{ authUrl }` = `https://accounts.google.com/o/oauth2/v2/auth?client_id&redirect_uri&response_type=code&scope&access_type=offline&prompt=consent&include_granted_scopes=true&state`.
  `returnHash` chỉ chấp nhận chuỗi bắt đầu `#` và không chứa `//`, `\`, ký tự điều khiển (chống open redirect); mặc định `#curriculum`.
- `GET` (callback Google) `?code&state` hoặc `?error&state`:
  1. `fn_google_oauth_state_consume(state)` — không hợp lệ → trang HTML lỗi ngắn (không redirect theo tham số lạ).
  2. Đổi `code` tại `https://oauth2.googleapis.com/token` (`grant_type=authorization_code`, `redirect_uri` y hệt). Thiếu `refresh_token` → lỗi rõ
     ("Google không trả refresh token — hãy thu hồi quyền ứng dụng trong tài khoản Google rồi kết nối lại").
  3. Lấy `sub`, `email`, `name` từ `https://openidconnect.googleapis.com/v1/userinfo` (Bearer access_token).
  4. Kiểm scope trả về có đủ scope Meet bắt buộc; thiếu → lỗi "Bạn cần tick đủ quyền Google Meet".
  5. `fn_google_account_upsert(...)`.
  6. **302** về `${APP_PUBLIC_URL || 'https://exam-oex4.vercel.app'}/${return_hash}` kèm `google=connected|error` (+ `reason` mã ngắn) — ghép vào hash an toàn.
  - Không log code/token/userinfo; chỉ log mã lỗi.
- Redirect URI cố định: `${SUPABASE_URL}/functions/v1/google-oauth` (hàm thuần `buildRedirectUri`).

### `google-accounts` (MỚI, ADMIN mỗi request; verify_jwt mặc định)
- `GET` → `{ accounts: [{ id, email, displayName, isDefault, status, lastError, lastErrorAt, pendingSessions, totalSessions, createdAt }], redirectUri }`
  (đếm theo `meeting_sessions.google_account_id`; `redirectUri` để UI hướng dẫn bước Console nếu kết nối lỗi `redirect_uri_mismatch`).
- `PUT ?action=set-default { accountId }` → account.
- `DELETE ?action=delete&accountId&force=true|false` → còn phòng PENDING và không force → 409 `{ pendingSessions }`;
  không cho xoá tài khoản mặc định khi còn tài khoản khác (bắt chọn mặc định khác trước). Best effort thu hồi token: `POST https://oauth2.googleapis.com/revoke`.
- `POST ?action=import-env` → đọc `GOOGLE_REFRESH_TOKEN` env, đổi access token, lấy userinfo (cần token có `openid email`; nếu token cũ không có
  scope này → dùng `tokeninfo` lấy `sub`/`email`, nếu vẫn không có → đặt email `"Tài khoản hiện tại"` và `google_sub = 'legacy-env'`), upsert,
  đặt mặc định nếu chưa có, `UPDATE meeting_sessions SET google_account_id = <id> WHERE google_account_id IS NULL`. Idempotent.

### Sửa `supabase/functions/_shared/google.ts`
- `getAccessTokenForAccount(svc, accountId)` thay `getAccessToken()`: đọc refresh token qua RPC, cache access token **theo accountId** (Map).
- Refresh lỗi `invalid_grant` → `status='NEEDS_RECONNECT'`, ghi `last_error`; ném lỗi có mã `GOOGLE_RECONNECT_REQUIRED`.
- `getDefaultAccount(svc)` → tài khoản `is_default` ACTIVE hoặc lỗi `NO_GOOGLE_ACCOUNT`.

### Sửa `meet-create`
- POST: lấy tài khoản mặc định (hoặc `body.googleAccountId` nếu admin chọn, phải ACTIVE) → tạo Space bằng token của nó → insert `meeting_sessions.google_account_id`.
- GET: trả thêm `session.googleAccount: { id, email } | null`.
- Lỗi `NO_GOOGLE_ACCOUNT` → 409 "Chưa kết nối tài khoản Google"; `GOOGLE_RECONNECT_REQUIRED` → 409 "Tài khoản <email> cần kết nối lại".

### Sửa `meet-sync`
- Cron: nhóm batch theo `google_account_id`, lấy token theo từng tài khoản; tài khoản lỗi chỉ làm phòng của nó ghi `last_error`
  (KHÔNG đổi sang ERROR/EXPIRED vì lỗi xác thực — để đồng bộ lại sau khi kết nối lại), các tài khoản khác vẫn chạy.
- Phòng `google_account_id` NULL (chỉ có trước `import-env`): bỏ qua + ghi `last_error` "Chưa gán tài khoản Google".
- "Đồng bộ ngay": dùng tài khoản của phòng.

## Giao diện (admin Pro + classic; `?ui=classic` vẫn có chức năng, style inline như thẻ Telegram classic)
- **Modal "Tài khoản Google"** (`fe/src/js/views/google-accounts-modal.js`, mẫu: `fe/src/js/views/zalo-bots-modal.js`):
  danh sách tài khoản (email, Mặc định, trạng thái ACTIVE / "Cần kết nối lại", số phòng chờ video / tổng phòng, lỗi gần nhất);
  nút **Kết nối tài khoản Google** (gọi `start` → `location.href = authUrl`), **Đặt làm mặc định**, **Kết nối lại** (cùng luồng start),
  **Xoá** (mochiConfirm; 409 → hỏi tiếp). Trạng thái tải/lỗi/trống ("Chưa kết nối tài khoản Google nào").
  Nếu Google trả `redirect_uri_mismatch`: hiện hướng dẫn thêm `redirectUri` (nút Sao chép) vào Google Cloud Console.
- **Điểm vào**: khu vực Meet hiện có trong `fe/src/js/views/curriculum.js` (chỗ gọi `createMeetSession`/`syncMeetNow`): thêm dòng
  "Tài khoản Google: <email mặc định> · Đổi" mở modal; thẻ phòng hiện "Tạo bằng: <email>".
- **Quay về sau OAuth**: app đọc `google=connected|error&reason=…` trong hash → toast ("Đã kết nối <email>" / lỗi dễ hiểu theo `reason`),
  mở lại modal, xoá tham số khỏi URL (`history.replaceState`).
- `api.js` (một owner sửa): `getGoogleAccounts()`, `startGoogleConnect(returnHash)`, `setDefaultGoogleAccount(id)`, `deleteGoogleAccount(id, force)`.
- CSS Pro: `fe/src/css/admin-pro/pages/google-accounts.css` scope `html[data-admin-ui="pro"]`, token `--ap-*`; chạy `node fe/scripts/gen-admin-pro-light.mjs`.
- Escape mọi dữ liệu động, nút ≥ 44px, chống bấm 2 lần, không lưu gì nhạy cảm ở localStorage.

## Tasks (thứ tự & phụ thuộc)
- [ ] **T0 (người dùng + implementer, 5 phút)** Xác định scope token hiện tại (tokeninfo, không in token); người dùng thêm redirect URI vào Google Cloud
      Console; kiểm OAuth consent screen ở **In production** (Testing → token chết sau 7 ngày) — ghi kết quả vào mục "Ghi chú" cuối file.
- [x] **T1 Migration + RPC + test PGlite** (`supabase/scripts/test-google-accounts-db.mjs`, giả lập schema `vault` như `test-zalo-bot-db.mjs`):
      upsert mới/cập nhật theo sub, chỉ 1 mặc định, tài khoản đầu tiên tự mặc định, state dùng 1 lần + hết hạn, xoá xoá secret, quyền anon/authenticated bị chặn,
      SECURITY DEFINER + search_path.
- [x] **T2 `_shared/google.ts` theo tài khoản** + test Node logic thuần (cache theo account, map `invalid_grant` → NEEDS_RECONNECT, buildAuthUrl, buildRedirectUri,
      sanitize returnHash, kiểm scope bắt buộc).
- [x] **T3 `google-oauth`** (start + callback) + `supabase/config.toml` khối `verify_jwt = false` + test Node cho phần thuần (callback không có state / state sai /
      Google `error=access_denied` / thiếu refresh_token / thiếu scope → redirect đúng `reason`; không open redirect).
- [x] **T4 `google-accounts`** (list, set-default, delete, import-env) + test Node (map không lộ token_secret_id, rule xoá/409, idempotent import).
- [x] **T5 `meet-create` + `meet-sync` dùng tài khoản theo phòng**; giữ nguyên test `supabase/scripts/test-meet-sync-reliability.mjs` xanh và bổ sung ca:
      2 tài khoản, 1 tài khoản lỗi không làm hỏng phòng của tài khoản kia; lỗi xác thực không đổi status phòng.
- [x] **T6 FE**: modal + điểm vào curriculum + xử lý quay về OAuth + `api.js` + CSS + test `fe/scripts/test-google-accounts-modal.mjs` (đăng ký `npm test`).
- [x] **T7 Review chéo chỉ đọc** (provider khác người implement): bảo mật OAuth (state, open redirect, lộ token), quyền ADMIN, Vault.
- [x] **T8 Kiểm thử**: `cd fe && npm test && npm run build`; test backend; headless Brave (mock `functions/v1/*`) 360/768/1440 Sáng/Tối + classic: modal, trạng thái
      "Cần kết nối lại", quay về `#…?google=connected`.
- [ ] **T9 Deploy (CHỜ NGƯỜI DÙNG CHO PHÉP)**: `db push --dry-run` → `db push` → deploy `google-oauth`, `google-accounts`, `meet-create`, `meet-sync` →
      gọi `import-env` (admin) → kiểm 4 phòng PENDING đã có `google_account_id` và "Đồng bộ ngay" chạy → thử kết nối tài khoản thứ 2 thật, đặt mặc định,
      tạo phòng thử, đổi mặc định lại → commit + push FE. Thứ tự backend trước FE.

## Tiêu chí nghiệm thu
- Admin kết nối tài khoản mới chỉ bằng đăng nhập + Cho phép; không bước tay nào ngoài T0 (một lần).
- Đổi tài khoản mặc định: phòng mới dùng tài khoản mới; 4 phòng PENDING cũ vẫn đồng bộ bằng tài khoản cũ.
- Thu hồi quyền một tài khoản → modal hiện "Cần kết nối lại"; phòng của nó không bị đánh ERROR/EXPIRED vì lỗi này; kết nối lại là chạy tiếp.
- Không có token/secret trong response, log, localStorage, git. Người không phải ADMIN không gọi được `start`/`google-accounts`.
- `?ui=classic` dùng được chức năng; giao diện cũ khác giữ nguyên.

## Rủi ro / lưu ý
- Ứng dụng OAuth chưa xác minh → Google hiện "ứng dụng chưa được xác minh" (bấm Nâng cao → Tiếp tục); giới hạn 100 người dùng — đủ cho dùng nội bộ.
- `prompt=consent` bắt buộc để luôn nhận refresh token; mỗi lần kết nối lại Google cấp token mới, token cũ của cùng client có thể bị vô hiệu — đúng ý (cập nhật theo sub).
- Google giới hạn số refresh token sống cho mỗi tài khoản/client (~100): không phải vấn đề ở quy mô này.
- Cron `meet-sync` hiện chạy theo `CRON_SECRET` (cấu hình ngoài repo) — không đổi.

## Ghi chú (người implement điền)
- T0 scope thực tế: …
- T0 redirect URI đã thêm (ngày, người): …
- Consent screen: Testing / In production
