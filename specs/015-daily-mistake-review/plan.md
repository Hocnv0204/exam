# Chinh phục lỗi sai

1. Query trong PostgreSQL, không gửi lịch sử về client. `questions.prompt` là text có thể chứa JSON; ưu tiên độ khó lưu trong đề, không tự suy ra TH. Chỉ lấy PRACTICE, lớp đang học, đáp án được phép xem, có đủ bốn lựa chọn/ý. Xét lần nộp cuối theo từng câu trước khi lọc sai.
2. Hai bảng theo học sinh: tiến độ mỗi câu và danh sách ngày. Khoá theo học sinh, chọn 16/4 rồi dùng suất còn lại cho loại kia. Đối chiếu lại phiên bản và quyền khi ghi, không cộng lượt nếu gửi trùng. Ngày lấy từ server Asia/Ho_Chi_Minh.
3. POST `daily-mistake-review` qua `api.js`: `status` trả ngày và số liệu, `start` tạo hoặc tiếp tục và trả câu hiện tại, `answer` nhận ngày, ID câu, giá trị và trả kết quả cùng câu tiếp. Tổng kết nằm trong số liệu trả về. Không nhận studentId từ client. Chỉ trả lời giải sau khi ghi thành công.
4. Đánh dấu lần đăng nhập tại login.js; dashboard mở lời nhắc sau modal khác, có nút mở lại. Google OAuth hiện chỉ liên kết tài khoản admin, không phải luồng đăng nhập học sinh.
5. Thử bằng PGlite, Node và trình duyệt dữ liệu giả. Thứ tự phát hành: migration, Edge Function rồi FE.

## Bổ sung chọn môn (phương án A)

Migration `20261218020000_daily_review_subjects.sql` phân loại lại các lượt đã lưu theo lớp nguồn, giữ nguyên kết quả và lượt luyện. `status` trả `subjects[]` và số liệu tổng để quyết định nhắc; `start` nhận `subject` nếu có nhiều môn; `answer` đối chiếu môn với câu và lớp học hiện tại. Chỉ chốt bộ khi bắt đầu môn đó. Khóa duy nhất học sinh/ngày/câu vẫn áp dụng trên tất cả môn.

## Bổ sung gửi kết quả cho admin

Migration `20261222000000_daily_review_admin.sql`: bảng `student_review_notices` (khóa học sinh/ngày/môn, chống gửi trùng) và ba RPC chỉ cho service_role. `daily-mistake-review` nhận thêm `history` {studentId, from, to} và `detail` {studentId, day, subject}, chỉ ADMIN. Hợp đồng của học sinh không đổi. Phát hành: migration, Edge Function rồi FE.
