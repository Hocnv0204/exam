# Công việc 014 — Hoạt động Cổng khách

Các bước theo [kế hoạch](plan.md). Chỉ đánh dấu sau khi review và xác minh.

- [x] T01 — Migration và RPC: mốc đo, lượt tải cũ, khóa chống trùng, quyền truy cập, đếm theo kỳ và top 5. Test PGlite với dữ liệu khách/lớp thật giả lập, đồng hạng, hơn 1.000 dòng, ngày Việt Nam và kỳ chỉ có một phần lịch sử.
- [x] T02 — `guest-portal`: xử lý `visit`, `analytics`, tải PDF và luyện tập. Kiểm tra quyền, trang/kỳ không hợp lệ, giới hạn tần suất, gửi trùng, xem trước, lỗi cấp URL, luyện ẩn danh và luyện lại trong ngày.
- [x] T03 — `exam-session`: ghi lần đầu khách vào từng lượt sau `init`; kiểm tra phiên admin mở sẵn, tiếp tục/đổi thiết bị, thi lại, tự nộp và lỗi thống kê. Review chéo RPC và luồng thi.
- [x] T04 — FE: một đầu mối cho `api.js`, theo dõi 7 nhóm trang trong router, mã yêu cầu tải. Kiểm tra F5, nhiều tab, đăng nhập khách, 30 phút, lưu trữ bị chặn, `#trial` chuyển trang và loại tài khoản thường.
- [x] T05 — Dashboard Pro: 6 chỉ số, 4 kỳ, phân loại theo trang, top tài liệu và đề thi, trạng thái lỗi/trống, thử lại, chống dữ liệu cũ. Test đổi kỳ nhanh, tên dài/ký tự HTML và lỗi riêng của khối khách.
- [x] T06 — Đối chiếu đặc tả, review diff và quyền backend. Chạy test backend liên quan, esbuild TS, `npm test`, `npm run build` tại `fe/` và `git diff --check`. Kiểm tra trình duyệt với API giả tại 360/412/768/1024/1440px, admin sáng/tối, các màu Mochi và hồi quy classic. Không dùng tài khoản thật.

Kiểm chứng cục bộ: các kiểm tra trên đạt với dữ liệu giả. PGlite kiểm tra thêm giới hạn truy cập riêng cho mạng dùng chung và giữ tổng lượt tải sau khi xóa tài liệu. Khi phát hành cần áp dụng migration `20261218000000_guest_dashboard.sql`, deploy `guest-portal`, `exam-session` rồi phát hành FE.
