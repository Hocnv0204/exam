# 011 — Công việc và điều kiện nghiệm thu

- [x] T01. Migration và RPC: quyền mặc định, ID lớp thật, khóa tài khoản, cách ly dữ liệu và trùng lượt bằng PGlite.
- [x] T02. API theo ID, xem riêng với tải, liên kết và lưu tiến độ.
- [x] T03. FE thư viện, QR, PDF, đề liên quan, yêu thích và lịch sử. Chrome + PDF.js với PDF 3 trang.
- [x] T04. Công tắc admin và API cấp/chấm lượt luyện. Kiểm tra thu hồi, vé sửa, ẩn đáp án, điểm và lượt thi chính thức riêng.
- [x] T05. FE luyện tự do, kết quả cục bộ, xóa lịch sử, luyện lại và tải ảnh kết quả.
- [x] T06. Đồng bộ tài khoản, sổ sai, thống kê theo bài, gợi ý lộ trình. Kiểm thử cách ly DB, FE giả lập.
- [x] T07. Thử thách, chuỗi và huy hiệu. Kiểm tra thiếu 5 câu, đổi ngày VN, hai tab nộp cùng lúc và đề bị thu hồi.
- [x] T08. Tự review, `npm test`, `npm run build`, Chrome mock 360/412/768/1024/1440px, bốn màu Mochi, Classic và Admin Pro.
- [ ] Kiểm tra bổ sung: review độc lập và xác minh E2E trên môi trường tích hợp với tài khoản thử, hai thiết bị và R2 thật.

Kiểm thử backend: `node --test supabase/scripts/test-guest-portal.mjs` và `node supabase/scripts/test-guest-portal-db.mjs` với `PGLITE_MODULE` như 010.
Đã áp dụng `20261212010000_guest_learning.sql` và deploy `guest-portal` trên production. FE phát hành qua `main`.
Chỉ dùng câu tự chấm, không cấp PDF đề thi. Mỗi vé có hiệu lực tối đa 2 giờ. Lịch sử cục bộ giữ 200 lượt mới nhất. Chuỗi ngày đồng bộ độc lập với phân trang.
