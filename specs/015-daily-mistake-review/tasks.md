# Kiểm tra triển khai

- [x] SQL: quyền, nguồn câu, phân bổ, giới hạn, đổi ngày, gửi trùng.
- [x] Edge Function: xác thực, chấm, lọc dữ liệu trước khi trả về.
- [x] Dashboard và modal: nhắc, làm tiếp, kiểm tra, tổng kết.
- [x] Kiểm thử dữ liệu mẫu, giao diện, build.

Kiểm chứng cục bộ: `PGLITE_MODULE=<đường dẫn pglite/dist/index.js> node supabase/scripts/test-daily-mistake-review-db.mjs` (Node 24), `node supabase/scripts/test-regrade-preserve.mjs`, bundle Edge bằng esbuild, `npm test` và `npm run build` trong `fe`. Chrome với API giả lập: đăng nhập, chờ popup học phí, đóng, mở lại, chống bấm trùng, tiếp tục và hoàn thành; Mochi/Classic, 360–1440 px. Chưa xác minh trên dữ liệu thật hoặc hai thiết bị thật.

## Bổ sung gửi kết quả cho admin

- [x] SQL: chống gửi trùng, quyền service_role, lịch sử và chi tiết theo khoảng ngày.
- [x] Edge Function: báo Telegram khi xong môn, hai lệnh đọc chỉ cho ADMIN.
- [x] Trang chi tiết học sinh (admin Pro): danh sách, chi tiết từng câu, lỗi và trống.
- [x] Phát hành migration, Edge Function, FE (2026-12-22).
- [ ] Xác nhận tin Telegram thật khi học sinh đầu tiên làm xong một môn.
