# 010 — Cổng học tập cho khách

Trạng thái: đã duyệt phương án R2, tài khoản và lớp hệ thống. Ngày 2026-12-12 đã áp dụng migration và deploy backend production. FE phát hành qua `main`.

## Người dùng và tiêu chí nghiệm thu

1. Khách tự do: mở Giới thiệu, chọn một trong bốn lộ trình Mochi từ `ROADMAP_SUBJECTS`, duyệt thư viện, tải PDF đã công khai không cần tài khoản. Xem được tên, số câu, thời lượng đề đang mở. Vào thi mở popup liên hệ admin qua Zalo hoặc đăng nhập; đăng nhập xong trở lại đề đã chọn.
2. Khách có tài khoản: giao diện riêng gồm chọn lớp 11/12, tài liệu, phòng thi, kết quả cá nhân. Thi qua `exam-room` thật, giữ giới hạn lượt, thời gian, lưu nháp, giám sát, chấm điểm và chính sách lời giải. Quay về cổng khách khi thoát/nộp bài. Chọn lớp là bộ lọc, không cấp quyền vào lớp dạy thật.
3. Admin: quản lý tài khoản khách; CRUD chương/bài theo khối và môn, chặn xóa nếu có nội dung phụ thuộc kể cả nháp. Chọn nhiều PDF cho một bài hoặc cả chương, đổi tên và bỏ từng tệp, công khai mặc định khi lưu thành công, không có trường hiển thị trong popup. Đổi trạng thái ẩn/hiện từ danh sách. Báo thành công/lỗi từng tệp, chỉ thử lại tệp lỗi. Đề cho khách có bản nháp/mở thi; tạo bằng Markdown, ngân hàng câu hỏi hoặc sao chép đề; xem kết quả theo học sinh và đề.
4. Tìm kiếm không dấu, lọc lớp/môn/chương/bài/loại/trạng thái/điểm theo từng trang, phân trang 5/10/20 phía server. Đổi lọc đặt lại trang; có trạng thái tải, trống, lỗi và chống kết quả trả về muộn. Kiểm tra bàn phím, màn hình nhỏ và giao diện sáng/tối.

## Hợp đồng triển khai

- Tài khoản khách do admin tạo, `profiles.role=STUDENT` kèm `is_guest` mặc định false. Tài khoản cũ giữ quyền hiện tại. Chỉ tài khoản khách thi đề khách; học sinh lớp thật vẫn tải được PDF công khai. Khách chọn lại lớp tùy ý, kết quả cũ vẫn xem được khi đổi bộ lọc. Không tính học phí hoặc ghi danh vào lớp dạy thật.
- Tạo lớp hệ thống riêng theo môn/khối, đánh dấu `classes.is_guest_catalog`; tái sử dụng `chapters`, `lessons`, `homeworks`, `exam_sessions`, `submissions`. Chỉ cấp quan hệ học tập cho lớp hệ thống phù hợp; loại khỏi luồng danh sách lớp thật, học phí, báo cáo, thông báo và lịch. Kiểm quyền đồng nhất ở API và RPC, không tin role, classId hoặc studentId do trình duyệt gửi. Không dùng `is_trial` cho đề khách.
- Bảng tài liệu mới với khóa tới lớp hệ thống, chương và bài tùy chọn, loại, tên, URL R2 duy nhất, dung lượng, trạng thái, số lượt yêu cầu tải qua cổng và thời điểm. Ràng buộc đúng nhánh, phân trang ổn định, chống lưu lặp. RLS và grants chặn truy cập trực tiếp; RPC nội bộ giới hạn service_role.
- `login` trả `user.isGuest`. `refresh-token` chỉ cập nhật token, giữ hồ sơ trong phiên. Backend đọc lại profile thật. `exam_memberships` cấp quyền ảo cho các RPC thi; không ghi `student_classes`. `requireAuth` mặc định chặn tài khoản khách, các luồng cổng khách, thi và xem bài cá nhân bật `allowGuest`.
- Edge Function `guest-portal` và wrapper `api.js`: GET `resource=catalog` → `classes` (cây dùng chung, admin phân trang chương tại trình duyệt). GET `documents|exams|results|accounts` (`page,limit,q,grade,classId,chapterId,lessonId,kind,status,scoreBand,sort` → `items,total,page,limit`), POST `action=download` lấy URL tải, admin tạo tài khoản, tạo/sửa/xóa danh mục, xác nhận từng PDF, ẩn/hiện, sao chép đề. Public chỉ trả trường cho phép, không trả khóa đáp án, câu hỏi thi, dữ liệu cá nhân hoặc URL upload. Kết quả khách luôn theo `user.id`. Tài khoản khách khóa/mở qua `user-activity`.

## Đã chốt — Cloudflare R2

- Dùng `api.uploadFile(file)` → `upload-r2` (ADMIN) → PUT trực tiếp bằng `uploadUrl` ký sẵn → nhận `publicUrl`. Dùng cấu hình R2 và hợp đồng upload hiện có. Không tạo bucket Supabase Storage.
- Mỗi PDF có tên lưu riêng chứa UUID, tách khỏi tên hiển thị để tránh trùng khi upload theo lô. Sau PUT thành công mới lưu metadata; kiểm tra URL thuộc `R2_PUBLIC_URL` và đúng loại tệp ở backend. Nếu chỉ lỗi lưu metadata, thử lại với URL đã có.
- Tải qua cổng không cần đăng nhập. API chỉ trả `publicUrl` của tài liệu đang công khai. Ẩn tài liệu gỡ khỏi danh sách và ngừng trả link qua cổng; URL công khai R2 đã chia sẻ vẫn hoạt động. Thời hạn 1 giờ chỉ áp dụng cho URL ký PUT.

## Kiểm chứng local và triển khai

- [x] Đối chiếu RLS và các điểm kiểm tra quyền thi, tách ghi danh, học phí và lịch.
- [x] `node --test supabase/scripts/test-guest-portal.mjs` và `node supabase/scripts/test-guest-portal-db.mjs` (đặt `PGLITE_MODULE` tới `@electric-sql/pglite/dist/index.js`).
- [x] Tích hợp header, login và route `#guest-library`, `#guest-exams`, `#guest-results`, `#admin-guest-portal`. Kiểm tra Chrome với API giả lập.
- [x] Thi và xem kết quả: kiểm tra fixture lưu/khôi phục nháp, nộp trùng, hết lượt, ẩn đề, quay lại sau đăng nhập.
- [x] Production: `supabase db push --remote --yes` chỉ áp dụng `20261212000000_guest_portal.sql`. `supabase functions deploy <names> --use-api --yes` cho 35 hàm, giữ `verify_jwt=false` cho `upload-r2` như trước. GET công khai catalog trả 4 lớp, tài liệu và đề trả 200, kết quả và tài khoản trả 403.
- [ ] Kiểm tra end-to-end với tài khoản thử và PDF trên R2 thật (`R2_PUBLIC_URL` cần hỗ trợ GET Range trả 206 và CORS).
