# 014 — Hoạt động Cổng khách trên dashboard quản trị

Ngày 18/12/2026 · Đã chốt phương án B: toàn bộ các trang công khai phục vụ khách, phân loại theo trang. Kế thừa [Cổng khách](../010-guest-portal/spec.md) và [Học và luyện tập](../011-guest-learning/spec.md). Xem [kế hoạch](plan.md) và [công việc](tasks.md).

## Nhu cầu và phạm vi

1. **P1 — Theo dõi mức sử dụng.** Admin mở Trung tâm thống kê, thấy mục “Hoạt động Cổng khách” dưới các chỉ số chính, gồm lượt truy cập, lượt tải PDF, lượt bắt đầu thi, bài thi đã nộp, lượt luyện tập đã chấm và tổng tài khoản khách hiện tại (kể cả bị khóa, không đổi theo kỳ).
2. **P1 — Xem theo thời gian.** Chọn Hôm nay, 7 ngày (mặc định), 30 ngày hoặc Tất cả. Tính theo ngày Việt Nam, gồm hôm nay. Ghi rõ ngày bắt đầu đo nếu kỳ chọn bao gồm thời gian chưa có dữ liệu.
3. **P2 — Tìm nội dung phổ biến.** Xem 5 tài liệu được tải nhiều nhất và 5 đề có nhiều lượt nộp nhất trong kỳ, kèm số lượt. Có đường dẫn sang Quản lý Cổng khách.

## Quy ước đếm

- **Truy cập:** một phiên trình duyệt của khách tự do hoặc tài khoản khách. Tải lại, đổi bộ lọc, chuyển trang hoặc đăng nhập trong cùng phiên không tăng tổng. Sau 30 phút không hoạt động, lần vào tiếp theo mở phiên mới. Đây là lượt truy cập, không phải số người duy nhất.
- **Theo trang:** Giới thiệu, Lộ trình, Học thử, Phòng thí nghiệm, Thư viện, Phòng thi và Kết quả. Mỗi trang tính một lần trong phiên. Ví dụ: Giới thiệu → Thư viện → F5 → Giới thiệu là 1 phiên, Giới thiệu 1, Thư viện 1. Không cộng các trang để tính tổng. Phiên tính theo lúc bắt đầu, trang theo lần đầu vào trang trong phiên.
- **Tải PDF:** một yêu cầu tải được cấp liên kết thành công, không phải xác nhận lưu tệp trên thiết bị. Xem trước, mở trang đọc, tải lỗi hoặc tài liệu đã ẩn bị từ chối không tăng lượt.
- **Thi chính thức:** chỉ tính tài khoản khách và đề thuộc Cổng khách. Tính một lần khi khách vào thi thành công; admin mở sẵn lượt, khách vào lại cùng lượt, lưu nháp và heartbeat không tăng số. Bài nộp tính theo thời điểm nộp thành công, kể cả tự nộp. Hai chỉ số độc lập vì có thể bắt đầu và nộp ở hai ngày khác nhau.
- **Luyện tập:** tính một lần cho mỗi lượt luyện đã chấm thành công, gồm khách tự do và tài khoản khách. Không cộng vào bài nộp chính thức.
- Loại hoạt động quản trị và học sinh lớp chính thức khỏi các chỉ số mới. Chỉ admin được đọc tổng hợp; không hiển thị dữ liệu nhận dạng cá nhân hoặc lưu IP thô để đếm khách.

## Dữ liệu lịch sử và nghiệm thu

- `guest_documents.downloads` chỉ có tổng tích lũy theo tài liệu hiện còn, không có thời điểm hay loại người tải. Hiển thị tổng cũ có nhãn riêng khi xem Tất cả, không phân bổ ngược theo ngày hoặc cộng trùng lượt mới. Dùng lịch sử thi có mốc thời gian khi đủ căn cứ.
- Chưa có lịch sử phiên truy cập; `guest_practice_results` chỉ lưu kết quả của khách có tài khoản. Khi thiếu lịch sử, ghi rõ phạm vi đo. Phân biệt chưa có dữ liệu, đã đo nhưng bằng 0 và lỗi tải.
- Kiểm tra bằng dữ liệu giả: một tài khoản khách, một phiên truy cập qua nhiều trang, một lần xem trước và một lần tải, một lượt thi được tiếp tục rồi nộp, một lượt luyện được chấm → mỗi chỉ số bằng 1. Thử thêm phiên mới, mốc nửa đêm Việt Nam, yêu cầu lặp và tài khoản không phải khách.
- Thống kê lỗi không cản trở xem tài liệu, tải, thi, luyện hoặc tải phần dashboard khác. Có trạng thái đang tải, trống, lỗi và thử lại; đổi kỳ nhanh chỉ hiển thị kỳ chọn cuối.
- Kiểm tra admin Pro sáng/tối trên điện thoại và máy tính; giữ giao diện classic và các số liệu lớp, học phí hiện tại.

## Giới hạn lịch sử

Các bài thi đã nộp có thời điểm rõ ràng. Phiên do admin tạo sẵn không chứng minh khách đã vào thi; kết quả luyện cũ cũng thiếu lượt ẩn danh và luyện lại trong ngày. Chỉ công bố các chỉ số này từ khi bắt đầu đo chính xác.
