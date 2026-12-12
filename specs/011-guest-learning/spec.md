# 011 — Học và luyện tập trên Cổng khách

Trạng thái: đã duyệt phát hành. Ngày 2026-12-12 đã áp dụng migration và deploy `guest-portal` trên production. FE phát hành qua `main`. Kế thừa `010-guest-portal`.

## Hành trình và nghiệm thu

1. Khách chọn lớp, môn, chương, bài. Ghi nhớ bộ lọc; có mục xem gần đây, yêu thích, tài liệu phổ biến và đề mới. Thay lớp phải bỏ bộ lọc con không hợp lệ.
2. Đọc PDF trên thiết bị di động và máy tính, chuyển trang, phóng to, toàn màn hình, nhớ trang đọc và tải bản gốc. Xem trước không tăng lượt tải. Nếu không đọc được thì cung cấp nút mở ngoài/tải. Link và QR trỏ về trang nội dung, kiểm tra lại trạng thái công khai.
3. Từ tài liệu mở bài luyện cùng bài học và ngược lại; tài liệu cấp chương gợi ý theo chương. Không hiển thị nội dung ẩn/nháp. Có trạng thái trống và thử lại.
4. Đề mở luyện tập cho phép khách tự do làm, nộp, xem điểm và luyện lại theo chính sách lời giải. Đề giới hạn vẫn hiện liên hệ/đăng nhập và quay về đúng đề. Tài khoản khách thi theo quy chế hiện tại. Không dùng kết quả luyện tự do để cấp lượt, điểm chính thức hoặc xếp hạng.
5. Khách tự do lưu tiến độ cục bộ, có thể xóa; khách có tài khoản đồng bộ yêu thích, lịch sử, tiến độ đọc và kết quả riêng. Không tự gộp lịch sử trên máy dùng chung. Sổ câu sai, phân tích theo bài, gợi ý ôn tập và lộ trình cá nhân chỉ dựa trên nội dung được phép xem.
6. Thử thách 5 câu mỗi ngày, chuỗi ngày học và huy hiệu theo giờ Việt Nam; tính thành tích một lần mỗi ngày, xử lý thiếu câu. Chia sẻ kết quả tự nguyện, không kèm thông tin tài khoản hoặc lời giải.

## Quyết định đã xác nhận

- Quyền làm bài không đăng nhập: admin bật từng đề; mặc định yêu cầu tài khoản với đề cũ và mới.
- Danh tính luyện tự do: không yêu cầu tên hoặc điện thoại; kết quả chỉ lưu trên thiết bị.
- Nguồn thử thách: chỉ lấy từ đề được phép luyện công khai, không lấy đề lớp thật hoặc đề giới hạn.

## Ràng buộc

- `guard_guest_content` cấm `is_trial` cho bài khách. Không nới quyền `exam_memberships`, không sửa cơ chế thi chính thức. Backend kiểm tra quyền mỗi lần mở, nộp và xem lại; không gửi khóa đáp án trước khi chấm.
- `guest_download` đang tính lượt tải; cần tách xem trước khỏi tải. Thử với R2 qua fixture và kiểm tra CORS/Range trước phát hành.
- Tái sử dụng Mochi, lộ trình, kết quả và API qua `api.js`. Kiểm thử quyền, stale request, nộp trùng, chuyển phiên, thiết bị nhỏ và bốn giao diện màu.
- Ưu tiên phần khách. Tự động hóa quản trị, SEO toàn site và dashboard chuyển đổi thuộc đợt riêng.
