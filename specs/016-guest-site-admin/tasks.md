# Công việc 016 — Quản lý Site khách và kì thi riêng

Theo [kế hoạch](plan.md). Chỉ đánh dấu sau khi Claude đã review và tự chạy kiểm tra. `[P]` là chạy song song được với các việc `[P]` cùng nhóm vì không sửa trùng file.

## Đợt 1 — Nội dung và kì thi riêng

### Nền tảng (làm trước, tuần tự)

- [x] T01 Migration A `supabase/migrations/<ngày>_guest_tracks.sql`: bảng, cột, trigger, dữ liệu 5 kì thi, các hàm ở mục 3 của kế hoạch. (US1, US3, US6)
- [x] T02 `supabase/scripts/test-guest-tracks-db.mjs`: so `guest_page` cũ và mới trên 4 lớp, quyền, ẩn hiện, cập nhật lô, đổi thứ tự. Review chéo T01.
- [x] T03 `supabase/functions/guest-portal/{index,logic}.ts`: hợp đồng API đợt 1. Mở rộng `test-guest-portal.mjs`. Xong T01.
- [x] T04 `supabase/functions/{exam-session,homework-detail}/index.ts`: chặn đọc câu hỏi và lượt mới khi nội dung ẩn, giữ lượt đang làm. Test tiếp tục, nộp, đổi thiết bị. Review chéo. Xong T01.
- [x] T05 `fe/src/js/utils/guest-catalog.js`: gộp lớp và kì thi, nhãn, tìm vị trí, kèm test.
- [x] T06 `views/admin-guest/{index,ui}.js`, `guest-site.css`, nhánh trong `admin-guest-portal.js`: khung, tab, bộ chọn ngang, bảng, thông báo hoàn tác, xác nhận, trạng thái màn 12. Xong T05.
- [x] T07 `components/sidebar.js`: một mục "Site khách" cho Pro, classic giữ nguyên, đường dẫn cũ vẫn đúng. Cập nhật test thanh bên.

### Màn quản trị (sau T03 và T06)

- [x] T08 [P] `documents.js`: màn 02, 14, 18, 20; chọn nhiều, gắn bài, đổi loại, ẩn hiện, hoàn tác. (US3)
- [x] T09 [P] `utils/guest-file-match.js` kèm bảng test tên tệp thật và tên mơ hồ. (US4)
- [x] T10 [P] `exams.js`: màn 03, 19; ba lối tạo đề mang đúng vị trí. (US5)
- [x] T11 [P] `catalog.js` (gộp cả phần kì thi, không tách `tracks.js`): màn 04, 17; kéo thả, bàn phím, ẩn hiện, thêm, sửa, xóa. (US1, US6)
- [x] T12 `upload.js`: màn 10; vị trí từng tệp, trùng tên, thay tệp, thử lại. Xong T09. (US4)
- [x] T13 `guest-exam-destination.js`, `create-hw.js`, `question-bank.js`: chọn được phần thi làm nơi lưu đề. Kiểm tra `auto-bank-sync.ts` với đề kì thi có và không có `[LỚP]`, `[MÔN]`. (US5)

### Site khách

- [x] T14 `views/guest-portal.js`: hàng kì thi lấy từ `tracks` ở Thư viện và Phòng thi, nhãn kì thi trong kết quả, classic. Sửa test HSA/TSA hiện có. Xong T03. (US2)
- [x] T15 `views/mochi/tutor-intro.js` và các nơi ghép nhãn "môn + lớp": hiện đúng khi mục thuộc kì thi. Xong T05. (US2)

### Hoàn tất đợt 1

- [x] T16 Migration B `release/20261225000000_guest_move_hsa_tsa.sql` (để ngoài `supabase/migrations/` cho đến T19 để `db push` không chạy sớm) kèm test: đủ 12 tài liệu, giữ mã và lượt tải, dừng khi số liệu lệch. Chưa đưa vào `main`. (US1)
- [x] T17 Kiểm tra tổng: test DB và Edge Function, esbuild TS, `npm test`, `npm run build`, trình duyệt theo mục 6 của kế hoạch, đối chiếu SC-001 đến SC-005.
- [ ] T18 **Dừng xin phép** → migration A, deploy hàm, push FE, kiểm tra site thật chỉ đọc.
- [ ] T19 **Dừng xin phép** → xuất bản sao 12 tài liệu, chạy migration B, đối chiếu tổng và 12 đường dẫn (SC-003).

## Đợt 2 — Theo dõi

- [ ] T20 Migration C và `test-guest-insights-db.mjs`: `buckets`, tóm tắt kết quả, tài khoản, chi tiết. Đối chiếu bằng phép tính JS độc lập, gồm mốc nửa đêm Việt Nam. Review chéo.
- [ ] T21 `guest-portal`, `shared/guest-analytics.ts`, `practice.ts`: hợp đồng API đợt 2, ghi mã đề khi luyện. Xong T20.
- [ ] T22 [P] `overview.js`: màn 01, 13, 16; bấm vào số mở danh sách đã lọc (SC-006). (US7)
- [ ] T23 [P] `results.js`: màn 05, xuất CSV an toàn. (US8)
- [ ] T24 [P] `accounts.js`, `account-detail.js`: màn 06, 09, 15; gợi ý tài khoản, tin nhắn, đặt lại mật khẩu, khóa. (US9)
- [ ] T25 [P] `exam-detail.js`: màn 08; đổi vị trí, QR, xóa có xác nhận. (US10)
- [ ] T26 [P] `copy-exams.js`: màn 11, báo lỗi từng đề. (US11)
- [ ] T27 Kiểm tra tổng như T17 → **dừng xin phép** → phát hành.

## Đợt 3 — Trang giới thiệu

- [ ] T28 Migration D, API nội dung và test: quyền, dữ liệu sai, hai cửa sổ cùng sửa.
- [ ] T29 `site-content.js`: màn 07; nháp, xem trước, sắp xếp, đăng, hủy. (US12)
- [ ] T30 `tutor-intro.js`, `guest-portal.js`: đọc nội dung đã đăng, dự phòng bằng `tutor-profile.js`. (US12)
- [ ] T31 Kiểm tra tổng → **dừng xin phép** → phát hành.

## Đối chiếu

| Yêu cầu | Công việc |
|---|---|
| FR-001 đến FR-004 | T01–T04, T11, T14, T16 |
| FR-005 đến FR-010 | T03, T06, T08, T10 |
| FR-011, FR-012 | T01, T03, T09, T12 |
| FR-013 đến FR-016 | T20–T25 |
| FR-017 đến FR-019 | T01–T03, T20, T21, T24, T25, T28 |
| FR-020 đến FR-022 | T06, T07, T14, T17, T27, T31 |
