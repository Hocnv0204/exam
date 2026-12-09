# 008 — Bot Zalo nhắc bài tập đến hạn & lịch học

> Trạng thái: **ĐÃ IMPLEMENT LOCAL (2026-12-07) — chờ cho phép deploy/push.**

## Mục tiêu
Bot Zalo ("Bot Exam Edu", Zalo Bot Platform) đã được thêm vào nhóm Zalo của lớp. Bot tự động:
1. Nhắc **bài tập đến hạn** trong nhóm lớp, kèm danh sách học sinh chưa làm.
2. Nhắc **lịch học** sắp diễn ra.
Bot Telegram hiện có giữ nguyên, không đổi hành vi.

## Hiện trạng (đã khảo sát)
- Telegram: `supabase/functions/telegram-bot` (webhook, `/link`, `/chuabai`, `/baitap`, `/kiemtra`), bảng `telegram_configs`
  (class_id → chat_id), thông báo bài mới trong `create-homework/telegram-notify.ts`. **Không có job định kỳ nào** (chưa dùng pg_cron).
- Zalo Bot API giống Telegram: `POST https://bot-api.zaloplatforms.com/bot<TOKEN>/<method>` (`getMe`, `sendMessage {chat_id,text}`,
  `setWebhook {url, secret_token}`, header webhook `X-Bot-Api-Secret-Token`). Kiểm tra token: `getMe` OK, `can_join_groups: true`,
  chưa có webhook. Chưa có update nào nên chưa biết chat_id nhóm → cần lệnh liên kết qua webhook.
  Lưu ý: tài liệu chính thức về nhóm còn ít; hành vi trong nhóm phải thử thật ở bước kiểm thử.
- Lịch học: **chưa có dữ liệu có cấu trúc** (chỉ `classes.public_schedule` dạng chữ tự do cho trang giới thiệu;
  `class_sessions` chỉ có ngày, dùng cho điểm danh/học phí).

## Thiết kế đề xuất
- **Bí mật**: token lưu Supabase secret `ZALO_BOT_TOKEN`, `ZALO_WEBHOOK_SECRET`; không ghi vào code/git/log.
- **Bảng `zalo_configs`** (class_id UNIQUE → chat_id, chat_title, is_enabled, remind_homework, remind_schedule), RLS bật, chỉ service role.
- **Bảng `zalo_link_codes`** (mã 6 ký tự, hết hạn 15 phút, dùng 1 lần) — admin lấy mã ở trang lớp, gõ `/link <mã>` trong nhóm.
- **Bảng `class_schedule_slots`** (class_id, weekday 1–7, start_time, end_time, note) — lịch cố định hằng tuần nhập ở Cài đặt lớp.
- **Bảng `zalo_reminder_log`** (kind, ref_id, chat_id, for_date UNIQUE) — chống gửi trùng khi job chạy lại.
- **Edge Function `zalo-bot`** (webhook, verify_jwt=false, kiểm secret hằng thời gian): `/start`, `/link <mã>`, `/kiemtra`, `/huy`,
  `/chuabai` (giống Telegram, theo lớp đã liên kết với nhóm).
- **Edge Function `zalo-reminders`** (chỉ gọi được bằng secret cron): quét lớp có liên kết, gửi nhắc đến hạn và nhắc lịch học; logic thuần `logic.ts` test bằng Node.
- **pg_cron + pg_net** gọi `zalo-reminders` mỗi 15 phút.
- **FE (admin Pro + classic)**: thẻ "Bot Zalo" trong Cài đặt lớp (tạo mã liên kết, trạng thái, bật/tắt từng loại nhắc, huỷ liên kết)
  và thẻ "Lịch học hằng tuần". `api.js`: wrapper mới.

## Quyết định đã chốt với người dùng (2026-12-07)
- Nhắc bài tập: **cả 3 mốc** — 20:00 tối hôm trước (bài có hạn ngày mai), 19:00 ngày đến hạn (bài hạn hôm nay, chưa qua hạn),
  2 giờ trước hạn (từng bài). Mỗi mốc bật/tắt được theo lớp; mặc định bật cả 3.
- Tin nhắn **ghi tên học sinh chưa làm** (chỉ bài đã công bố, giao cho cả lớp hoặc học sinh được chỉ định; bỏ học sinh nghỉ học).
- Lịch học: **lịch cố định hằng tuần** nhập ở Cài đặt lớp; nhắc **trước giờ học 1 tiếng**.
- Liên kết: **mã liên kết** tạo ở trang lớp, gõ `/link <mã>` trong nhóm.

## Plan
- Giờ Việt Nam (Asia/Ho_Chi_Minh) cho mọi mốc. Job chạy mỗi 15 phút; mốc "đúng giờ" (19:00, 20:00) gửi ở lần chạy đầu tiên
  trong khung giờ đó, sau đó `zalo_reminder_log` chặn gửi lại. Bài đã qua hạn hoặc mọi học sinh đã làm → không gửi.
- Gộp tin: mốc 19:00/20:00 gửi **một tin mỗi lớp** liệt kê các bài + tên chưa làm; mốc 2 giờ gửi riêng từng bài. Tin dài cắt ở ~1.800 ký tự
  ("… và N bạn khác").
- Cron: migration bật `pg_cron`, `pg_net`; job đọc URL + secret từ **Supabase Vault** (`zalo_reminders_url`, `zalo_cron_secret`) —
  người dùng tạo 2 secret này một lần (hướng dẫn trong README). Function `zalo-reminders` từ chối nếu header secret sai.
- Lỗi Zalo (403 bot bị xoá khỏi nhóm…) → ghi `last_error` vào `zalo_configs`, không retry vô hạn; không log token/nội dung.

## Tasks
- [x] T1 (Backend — Claude viết thay Gemini) Migration: `zalo_configs`, `zalo_link_codes`, `class_schedule_slots`, `zalo_reminder_log`, RLS,
      RPC tạo/đổi mã liên kết (SECURITY DEFINER, service_role), pg_cron job; test PGlite (bỏ phần pg_cron).
- [x] T2 (Backend — Gemini high) `supabase/shared/zalo.ts` + function `zalo-bot` (webhook, /start /link /kiemtra /huy /chuabai) + test logic.
- [x] T3 (Backend — Claude) function `zalo-reminders` + `logic.ts` (chọn mốc, gom học sinh chưa làm, soạn tin, chống trùng) + test Node.
- [x] T4 (Backend — Gemini medium) function mới `class-zalo` (ADMIN): CRUD lịch hằng tuần, tạo mã liên kết, bật/tắt nhắc, huỷ liên kết Zalo.
- [x] T5 (FE — Gemini high) Cài đặt lớp: thẻ "Bot Zalo" + "Lịch học hằng tuần" (Pro + classic), `api.js` wrapper (Claude sửa api.js).
- [x] T6 Review chéo T1/T3 (model free), `npm test`, build, chụp headless; README phần Zalo.
- [ ] T7 (chờ cho phép) Đặt secret, `db push`, deploy `zalo-bot`, `zalo-reminders`, `create-class`, `setWebhook`, tạo Vault secret, thử trong nhóm thật; commit + push.

## Hợp đồng API (chốt khi implement, 2026-12-07)
Thay đổi so với plan: phần cài đặt dùng **function mới `class-zalo`** (không sửa `create-class` ~2.000 dòng). Migration T1 do Claude viết.

### `class-zalo` (ADMIN, kiểm ở backend mỗi request; response bọc `{success,data}` qua `jsonResponse`)
- `GET ?classId` → `{ botConfigured: bool, config: null | { chatTitle, isEnabled, remindEve, remindDay, remind2h, remindSchedule, lastError, lastErrorAt, updatedAt }, pendingCode: null | { code, expiresAt }, schedule: [{ id, weekday(1=T2..7=CN), startTime:'HH:MM', endTime:'HH:MM'|null, note|null }] }` (không trả chat_id).
- `POST ?action=create-link-code {classId}` → `{ code, expiresAt }` (6 ký tự `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, hạn 15 phút, xoá mã chưa dùng cũ của lớp).
- `PUT ?action=update-settings {classId, isEnabled?, remindEve?, remindDay?, remind2h?, remindSchedule?}` → `config` (404 nếu chưa liên kết).
- `PUT ?action=set-schedule {classId, slots:[{weekday, startTime, endTime?, note?}]}` (≤ 14, thay toàn bộ; giờ `HH:MM`; end > start; không trùng thứ+giờ) → `schedule`.
- `POST ?action=send-test {classId}` → `{ sent: true }` (gửi "✅ Bot Zalo đã kết nối với lớp …" vào nhóm; 404 chưa liên kết, 502 Zalo lỗi).
- `DELETE ?action=unlink&classId` → `{ ok: true }`.

### `zalo-bot` (webhook, verify_jwt=false; header `X-Bot-Api-Secret-Token` = `ZALO_WEBHOOK_SECRET`)
Payload `{ok, result:{event_name, message:{chat:{id, chat_type}, from:{id, display_name}, text}}}` (chấp nhận cả dạng không bọc `result`).
Lệnh nhận ở bất kỳ vị trí trong tin (nhóm có thể yêu cầu @bot): `/start`, `/link <mã>`, `/kiemtra`, `/chuabai`, `/huy` (huỷ liên kết nhóm này).

### `zalo-reminders` (verify_jwt=false; header `x-cron-secret` = `ZALO_CRON_SECRET`; POST) → `{ sent, skipped, errors }`.

## Thay đổi rule theo người dùng (2026-12-07, thay cho các mốc 20:00 / 19:00 / 2 giờ ở trên)
- **Nhắc bài tập**: mỗi ngày 3 lần **07:00, 12:00, 20:00** (giờ VN). Mỗi lần: các bài đã công bố có hạn trong **hôm nay, ngày mai, ngày kia**
  (chưa qua hạn, còn ít nhất 1 học sinh chưa làm). **Mỗi bài 1 tin**: "@Tất cả" + tên bài + hạn + danh sách chưa làm + link bài.
  Khoá chống trùng `HW_DAILY` = `<homework_id>:<YYYY-MM-DD>:<07|12|20>`. Cửa sổ gửi 30 phút sau mỗi mốc.
- **Nhắc lịch học**: trước giờ học **1 tiếng và 30 phút**: "@Tất cả Mọi người có lịch học vào lúc HH:MM …".
  Khoá `SCHEDULE_60` / `SCHEDULE_30` = `<slot_id>:<YYYY-MM-DD>`; cửa sổ [−60′, −30′) và [−30′, giờ học).
- "@Tất cả" là chữ thường trong tin: Zalo Bot API không có tài liệu về gắn thẻ cả nhóm → cần thử trong nhóm thật.
- Cờ cấu hình lớp: `is_enabled`, `remind_homework`, `remind_schedule` (bỏ `remind_eve`, `remind_day`, `remind_2h` — migration chưa deploy nên sửa trực tiếp).
- API `class-zalo`: `config` = `{ chatTitle, isEnabled, remindHomework, remindSchedule, lastError, lastErrorAt, updatedAt }`;
  `update-settings` nhận `isEnabled?, remindHomework?, remindSchedule?`.

## Ghi chú kiểm thử (2026-12-07)
- Test Node: zalo-bot logic 9, class-zalo logic 8, zalo-reminders logic 12 (rule mới 07/12/20h × 3 ngày, lịch −60′/−30′), PGlite migration (RPC liên kết mã, ràng buộc, quyền, RLS, cascade).
- FE: `npm test` + build; headless Pro 1440/768/360 Sáng/Tối + classic: không tràn ngang, nút ≥44px, escape tên nhóm, bật/tắt gửi đúng cờ,
  lịch học: chặn giờ sai tại chỗ, bấm Lưu 2 lần chỉ 1 request; tạo mã hiển thị mã + lệnh `/link`.
- Vòng sửa: Gemini sửa lỗi nút xoá mang `data-slot-index` làm "Lưu lịch" không gửi (+ test hồi quy) và nút < 44px; Claude siết lệnh bot phải đứng đầu tin
  (tránh "nhắn /huy đi" huỷ liên kết), chuyển truy vấn job sang `fetchAllRows` (giới hạn 1.000 dòng).
- Review chéo model free `deepseek-v4.1-flash-free`: hết 20 phút không ra kết luận → bỏ; Claude tự review quyền/secret/chống trùng.
- Chưa kiểm: hành vi thật của bot trong nhóm Zalo (nhận lệnh trong nhóm, "@Tất cả" có thành thẻ không), pg_cron/Vault trên cloud.

## Bổ sung: lệnh nhắc thủ công (2026-12-07, người dùng chốt)
- `/nhacbai`: gửi ngay tin nhắc từng bài (cùng mẫu tin tự động: bài hạn hôm nay/ngày mai/ngày kia, chưa qua hạn, còn bạn chưa làm); không ghi `zalo_reminder_log`.
- `/nhaclich`: gửi ngay tin nhắc buổi học sắp tới gần nhất trong 7 ngày (theo lịch hằng tuần), "còn khoảng …".
- Quyền: chỉ **người đã gõ `/link`** (lưu `zalo_configs.admin_zalo_user_id/admin_zalo_name` từ `message.from`) dùng được `/nhacbai`, `/nhaclich`, `/huy`.
  Liên kết lại bằng mã mới để đổi người quản lý. Lớp liên kết trước bổ sung này phải `/link` lại một lần.
- Migration `20261207010000_zalo_group_admin.sql`: thêm 2 cột, thay `fn_zalo_link_class` 3 tham số bằng bản 5 tham số (thêm người gõ lệnh, bắt buộc).
- Kiểm thử: test Node (lệnh, quyền, buổi kế tiếp, tin thủ công) + PGlite; review chỉ đọc Gemini `gemini-4-hydrogen-medium --mode plan`: không lỗi quyền,
  lưu ý khoảng lệch vài giây giữa migration và deploy `zalo-bot` (chấp nhận, deploy liền nhau).

## Bổ sung 2: nhiều bot Zalo (2026-12-07) — ĐÃ DEPLOY
Lý do: Zalo giới hạn 1 bot tối đa 3 nhóm. Người dùng chọn: **admin tự thêm bot trên web**.

### Thiết kế
- Bảng `zalo_bots`: id, zalo_bot_id (từ getMe, UNIQUE), display_name, account_name, token_secret_id + webhook_secret_id (**Supabase Vault**, mã hoá),
  is_active, last_error, created_by, created_at. RLS bật, chỉ service role. RPC SECURITY DEFINER (service_role): tạo bot (ghi Vault), đọc secret của 1 bot,
  đổi token, xoá bot (xoá cả secret Vault).
- `zalo_configs.bot_id` → bot đã nhận lệnh `/link` trong nhóm đó. Bot hiện tại (token trong biến môi trường) được chuyển vào bảng khi deploy
  (để mọi bot quản lý một chỗ); lớp đang liên kết được gán bot này.
- Webhook mỗi bot: `…/zalo-bot?bot=<id>`, secret riêng từng bot. `zalo-bot` tra bot theo `bot`, kiểm secret, trả lời bằng token của bot đó; `/link` lưu `bot_id`.
- `zalo-reminders` và "Gửi tin thử" gửi bằng token của bot gắn với lớp. Bot bị tắt/xoá → không gửi, báo lỗi ở thẻ lớp.
- Function mới `zalo-bots` (ADMIN): danh sách (tên, tài khoản, số nhóm đang liên kết, trạng thái webhook), thêm bot bằng token (getMe kiểm tra token,
  chống trùng, sinh secret, setWebhook tự động), bật/tắt, xoá (chặn nếu còn nhóm liên kết, trừ khi xác nhận huỷ liên kết), đăng ký lại webhook.
  Token **không bao giờ trả về trình duyệt**.
- Giao diện: thẻ **Bot Zalo** trong Cài đặt lớp hiện lớp đang dùng bot nào; nút **Quản lý bot Zalo** mở modal danh sách bot + "Thêm bot" (dán token).
  Khi chưa liên kết, hướng dẫn gợi ý bot còn chỗ (vd "Bot Exam Edu 3/3 nhóm — đã đầy", "Bot Exam Edu 2 — 0/3").

### Tasks
- [x] M1 (Backend — Claude) Migration `zalo_bots` + Vault RPC + `zalo_configs.bot_id`; test PGlite (stub schema vault).
- [x] M2 (Backend — Claude) `zalo-bot` đa bot + `zalo-reminders`/`class-zalo` gửi theo bot; test Node.
- [x] M3 (Backend — Gemini high) Function `zalo-bots` + logic + test.
- [x] M4 (FE — Gemini high) Modal Quản lý bot + thẻ lớp hiện bot; `api.js` (Claude).
- [x] M5 Review chéo (Gemini plan), test, build, headless.
- [x] M6 (chờ cho phép) db push, chuyển bot hiện tại vào bảng, deploy, đăng ký lại webhook bot hiện tại sang URL mới, commit + push.

### Hợp đồng API nhiều bot (chốt khi implement)
`zalo-bots` (ADMIN, kiểm mỗi request; token KHÔNG BAO GIỜ trả về):
- `GET` → `{ maxGroups: 3, bots: [{ id, zaloBotId, displayName, accountName, isActive, groupCount, lastError, lastErrorAt, createdAt }] }`
  (`groupCount` = số `chat_id` khác nhau trong `zalo_configs` có `bot_id` = bot; sắp xếp theo created_at).
- `POST ?action=add { token }` → kiểm hình thức (`looksLikeZaloToken`), `getMe` bằng token đó (lỗi → 400 "Token không hợp lệ hoặc bot bị khoá"),
  sinh secret webhook 32 byte hex, `rpc fn_zalo_bot_upsert` (thêm mới hoặc cập nhật token nếu cùng zalo_bot_id), `setWebhook { url: zaloWebhookUrl(SUPABASE_URL, id), secret_token }`.
  setWebhook lỗi → vẫn lưu bot, ghi last_error, trả `{ bot, created, webhookOk: false }`; thành công `webhookOk: true`.
- `PUT ?action=set-active { botId, isActive }` → bot.
- `POST ?action=reset-webhook { botId }` → đọc secret (`getZaloBotCredentials`), setWebhook lại → `{ webhookOk }`.
- `DELETE ?action=delete&botId&force=true|false` → còn nhóm liên kết và không force → 409 `{ groupCount }`; force → xoá `zalo_configs` của bot,
  `deleteWebhook` (best effort), `rpc fn_zalo_bot_delete` → `{ ok: true }`.

`class-zalo GET`: `config` thêm `bot: { id, displayName, accountName, isActive } | null` (null = bot đã bị xoá → cảnh báo "liên kết lại").

### Ghi chú deploy nhiều bot (2026-12-07)
- Test: Node 41 (logic bot/API/nhắc) + PGlite (Vault giả lập: upsert/đọc/xoá secret, /link lưu bot_id, chặn bot tắt, quyền); `npm test`, build;
  headless modal Quản lý bot (Đã đầy, escape, token xoá sau khi thêm, không vào localStorage), nút ≥44px (Claude sửa CSS `!important` trong phạm vi modal).
- Review chỉ đọc Gemini `gemini-4-hydrogen-medium --mode plan`: không phát hiện lỗi thật.
- Cutover: migration → bot hiện tại vào Vault (secret webhook mới) + gán `bot_id` cho lớp đã liên kết → deploy 4 function → setWebhook `?bot=<id>` (webhook.ok).
  Biến môi trường `ZALO_BOT_TOKEN` / `ZALO_WEBHOOK_SECRET` không còn được dùng (giữ lại, có thể xoá sau).

## Bổ sung 3: thông báo bài mới qua bot Zalo (2026-12-09) — ĐÃ DEPLOY
- Người dùng chốt: chỉ khi có **bài mới** (tạo đã công bố, nháp → công bố, giao thêm cho lớp); mỗi bài 1 lần / nhóm; công tắc `notify_new_homework`
  theo lớp, mặc định bật. Telegram giữ nguyên trạng thái tắt (commit 1083ac1).
- `create-homework/zalo-notify.ts` (chạy nền `EdgeRuntime.waitUntil`, gửi bằng bot của nhóm, claim `HW_NEW` = homework_id); job dọn nhật ký bỏ qua `HW_NEW`.
- Migration `20261209000000_zalo_new_homework_notice.sql`. Test: Node 6 (sự kiện, nội dung, không gửi khi tắt/bot tắt/lưu trữ/đã gửi, lỗi tạm thời bỏ claim) + PGlite.
