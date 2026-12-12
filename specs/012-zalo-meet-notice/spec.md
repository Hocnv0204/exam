# 012 — Gửi Google Meet vào nhóm Zalo của lớp

Khi admin tạo Google Meet từ bài học, `meet-create` chỉ lên lịch gửi sau khi Google trả link hợp lệ và `meeting_sessions` lưu thành công. Không gửi lúc đọc, mở lại phiên `reused`, tạo lỗi hoặc lưu lỗi.

- Tra bài học → chương → lớp bằng dữ liệu backend. Chỉ gửi đến `chat_id` của đúng lớp bằng bot đang hoạt động đã gắn với lớp. Bỏ qua lớp lưu trữ, lớp khách, cấu hình tắt hoặc chưa liên kết.
- Tin nhắn gồm tên lớp, tên bài học và URL Google Meet. Gửi nền; lỗi Zalo không làm hỏng phiên Meet. Ghi lỗi đã lược thông tin nhạy cảm vào cấu hình lớp.
- Chống trùng bằng `zalo_reminder_log` loại `MEET_NEW`, khóa phiên Meet và nhóm. Kiểm thử bằng fixture, không gửi tin vào nhóm thật.
- Đã duyệt `notifyMeetCreated` trong `class-zalo` và công tắc riêng ở cài đặt Zalo từng lớp, lưu `zalo_configs.notify_meet_created` mặc định bật cả với nhóm đã liên kết.
