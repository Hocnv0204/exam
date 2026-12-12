# 011 — Kế hoạch triển khai

## 1. Thư viện và khám phá

- Mở rộng `guest-portal.js`, dùng bộ lọc `grade/classId/chapterId/lessonId` và `sort=popular|new`. Liên kết nội dung bằng ID trên `#guest-library` và `#guest-exams`. Dùng `qrcode` hiện có. Kiểm tra trạng thái khi mở link trực tiếp.
- Mở rộng `renderPdfViewer` bằng tùy chọn trang khởi đầu và callback thay đổi trang. Hủy tác vụ khi đổi tài liệu. Gọi `preview` riêng; chỉ thao tác tải dùng `guest_download`.
- Lưu cục bộ theo phiên bản và phạm vi khách tự do. Không lưu URL R2, đáp án chuẩn hay thông tin đăng nhập. Khi đăng nhập chuyển kho dữ liệu theo tài khoản, bỏ kết quả bất đồng bộ của phiên cũ.

## 2. Luyện tập và thử thách

- Thêm công tắc riêng cạnh trạng thái mở thi trong Phòng thi admin. Đề chỉ luyện được nếu thuộc lớp khách, đang mở, trong hạn và bật luyện tự do. Sao chép tạo bản nháp với quyền luyện tắt.
- Giao diện luyện riêng; tái sử dụng renderer câu hỏi và `grading-service.ts`. Tách hẳn khỏi `exam_sessions`, `submissions`, `is_trial` và giới hạn thi. Không trả lời giải khi `show_solutions` tắt.
- Cấp vé ký ngắn hạn ràng buộc loại lượt, người dùng nếu có, ID và phiên bản câu hỏi, ngày VN. Không chứa đáp án. Nộp kiểm tra lại quyền, chữ ký và danh sách câu. Chặn gửi trùng; không lưu kết quả ẩn danh phía máy chủ.
- Thử thách cố định theo ngày VN và khối lớp, 5 câu khác nhau từ nguồn hợp lệ. Thiếu câu thì gợi ý luyện theo bài. Lần hoàn thành đầu tiên mỗi ngày được tính chuỗi; ngày không có hoạt động làm ngắt chuỗi. Huy hiệu dựa trên chuỗi 3/7/30 ngày.

## 3. Hợp đồng đề nghị

- Migration mới: `homeworks.allow_guest_practice boolean not null default false`; ràng buộc chỉ đề khách được bật. `guest_learning_items` lưu yêu thích, trang đọc và lần xem theo tài khoản + tài liệu. `guest_practice_results` lưu điểm, ID câu sai, chủ đề, thời điểm và mã lượt cho tài khoản khách; khóa duy nhất cho lượt và một thành tích thử thách mỗi ngày/tài khoản. RLS, RPC chỉ service role, xác thực theo hồ sơ thực.
- `guest-portal` qua `api.js`: bổ sung `allowGuestPractice` vào danh sách đề và lọc ID nội dung. `POST preview {id} → {url}`; `POST set-practice {id,enabled}` chỉ admin. `POST start-practice {mode,homeworkId?|grade?} → {ticket,questions,expiresAt}`; `POST submit-practice {ticket,answers} → {score,maxScore,feedback,achievement?}`. Giới hạn tần suất và kích thước yêu cầu.
- `GET resource=learning` cho khách đăng nhập, phân trang theo loại dữ liệu; `POST save-learning {documentId,favorite?,page?,viewed?}`. Chỉ cập nhật trường gửi lên. Không nhận ID người học hoặc điểm từ client. Sổ câu sai chỉ mở lại câu còn quyền luyện; kết quả thi chính thức xem theo chính sách cũ.
- Phân tích theo tỷ lệ đúng từng bài kèm số câu, gợi ý tài liệu và lộ trình tương ứng. Ghi rõ khi chưa đủ dữ liệu. Ảnh chia sẻ tự nguyện chỉ gồm tiêu đề, điểm và liên kết công khai.

## 4. Kiểm chứng và phát hành

Kiểm thử DB PGlite, handler offline, FE và Chrome mock. Chỉ phát hành sau xác nhận riêng: migration → Edge Function → FE. Nếu cần dừng, tắt quyền luyện và giữ nguyên lịch sử. Không chạy thi hoặc nộp bài bằng tài khoản thật.
