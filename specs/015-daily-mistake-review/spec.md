# 015 — Ôn lỗi sai NB/TH hằng ngày

Trạng thái: đã duyệt giới hạn A — tối đa 20 câu mỗi môn mỗi ngày, bù chéo 16/4 trong từng môn.

## Trải nghiệm học sinh

- Nếu học nhiều môn, chọn môn trước khi làm. Nhóm các lớp cùng môn theo `grade_block` bỏ hậu tố khối (Toán-11 và Toán-12 là Toán). Một môn thì bỏ qua bước chọn. Hiển thị số câu theo loại, tiến độ và trạng thái từng môn; không cho chọn môn hết câu hoặc đã hoàn thành.
- Bộ câu, tiến độ và tổng kết độc lập theo môn. Sau tổng kết có thể chọn môn khác. Đăng nhập vẫn nhắc khi còn ít nhất một môn chưa hoàn thành. Các quy tắc chọn câu và chốt bộ ngày bên dưới áp dụng riêng cho từng môn.

- Sau khi đăng nhập thành công, học sinh chính thức có câu đủ điều kiện thấy lời nhắc **Chinh phục lỗi sai** với số câu còn lại và tiến độ hôm nay. Hai nút **Đóng** và **Làm bài** (hoặc **Làm tiếp**).
- Đóng lời nhắc không tính lượt. Không nhắc lại khi đổi trang, tải lại hay làm mới token trong phiên. Đăng nhập lần tiếp theo vẫn nhắc nếu còn câu. Có nút mở lại từ trang học sinh trong cùng phiên.
- Không chen vào phòng thi, bài đang làm, luồng mở liên kết trực tiếp hoặc modal đang mở. Hoãn lời nhắc đến trang học sinh phù hợp. Lỗi tải ôn tập không cản đăng nhập.
- Làm bài ngay trong popup, từng câu một. Hiển thị tiến độ, mức độ, đề, hình/công thức, lựa chọn hoặc ô nhập, nút **Kiểm tra**. Không nộp trống. Chấm xong hiện kết quả và lời giải được phép xem, sau đó **Câu tiếp theo**. Đóng giữa chừng chỉ lưu các câu đã chấm.
- Hoàn thành khi đã trả lời toàn bộ câu của ngày, kể cả trả lời sai. Hiện tổng đúng, còn cần ôn, đã đạt giới hạn. Không nhắc lại trong ngày trên bất cứ thiết bị nào. Không còn câu thì không hiện popup.

## Quy tắc

1. Nguồn: toàn bộ lịch sử bài tập chính thức đã nộp của chính học sinh, không giới hạn lớp hay khoảng ngày, lọc theo quyền xem hiện tại. Không lấy thi thử, tài khoản khách, bài thi chính thức, tự luận chưa chấm tự động, bài đang ẩn lời giải hoặc câu chỉ có số thứ tự mà thiếu đề. Thống kê số câu bị loại do thiếu nội dung khi khảo sát dữ liệu.
2. Chỉ lấy `NHAN_BIET` và `THONG_HIEU`. Với mỗi `question_id`, xét lần nộp chính thức mới nhất **trước** khi lọc sai. Tính cả bỏ trống và đúng một phần; câu đúng ở lần nộp sau không cần ôn. Không gộp theo số thứ tự hoặc chuỗi đề gần giống.
3. **Đã chốt:** Mỗi ngày theo giờ Việt Nam chọn tối đa 20 câu khác nhau, ưu tiên **16 câu trắc nghiệm nhiều lựa chọn** (`MULTIPLE_CHOICE`) và **4 câu đúng/sai** (`TRUE_FALSE`), theo thứ tự hai phần này. Nếu một loại thiếu, lấy thêm câu loại kia để đủ 20. Nếu tổng hai loại dưới 20, lấy toàn bộ câu đủ điều kiện, không lặp câu để bù. Lời nhắc, tiến độ và tổng kết dùng số câu thực tế; ẩn phần không có câu. Một câu đúng/sai gồm các ý a–d tính là một câu và một lượt luyện; phải đúng cả 4 ý mới được đánh dấu Đã đúng. Không lấy trả lời ngắn hoặc tự luận.
   - Chốt danh sách khi bấm Làm bài lần đầu, giữ nguyên thứ tự giữa các thiết bị. Trong từng phần ưu tiên câu chưa ôn, tiếp đến câu lâu nhất chưa ôn; dùng ID phân định khi bằng nhau. Không bổ sung câu sau khi hoàn tất ngày. Loại câu mất quyền hoặc bị thay đổi trước khi chấm.
4. Mỗi câu chỉ chấm một lần/ngày, tối đa 5 lần **ôn** trên mỗi học sinh và câu, không tính lượt bài gốc. Đúng ở bất kỳ lần nào, kể cả lần 5, chuyển sang **Đã đúng** và loại khỏi các ngày sau. Sai lần 1–4 thì được chọn lại từ ngày sau; sai lần 5 chuyển **Hết lượt**, không coi là đúng. Không tự đặt lại khi đồng bộ lịch sử.
5. Qua 00:00, câu chưa nộp không mất lượt, vẫn đủ điều kiện cho bộ mới. Nếu đang mở bộ ngày cũ, báo chuyển ngày và tải bộ hôm nay trước khi nhận câu trả lời mới.

## Kế hoạch kỹ thuật dự kiến

1. **Khảo sát dữ liệu và chốt phạm vi.** Đối chiếu `submissions`, `submission_answers`, `questions`, `homeworks` với `student-history`, đặc biệt metadata độ khó, câu đi kèm PDF, trạng thái chấm lại và quyền xem. Kiểm tra chỉ mục truy vấn theo học sinh, tránh tải toàn bộ lịch sử về trình duyệt.
2. **Lưu tiến độ riêng.** Dự kiến bảng trạng thái theo học sinh/câu (số lần, kết quả, ngày ôn gần nhất) và bảng câu theo ngày (học sinh, ngày, thứ tự, câu, phiên bản, kết quả). Khóa duy nhất theo học sinh/ngày/câu và vị trí. Không ghi ngược vào điểm, lượt nộp hoặc báo cáo gốc. Chốt schema, hợp đồng và quyền trước khi triển khai.
3. **Backend.** Edge Function `daily-mistake-review`: kiểm tra trạng thái nhẹ khi đăng nhập, tạo/tiếp tục bộ ngày, nhận đáp án từng câu. Xác thực học sinh, lấy danh tính từ phiên; không gửi khóa đáp án/lời giải trước khi chấm. Dùng chung quy tắc đếm và chọn: với M câu trắc nghiệm và T câu đúng/sai đủ điều kiện, tổng N = min(20, M + T), lấy min(M, max(16, N − T)) câu trắc nghiệm, còn lại là đúng/sai. Dùng `supabase/shared/grading-service.ts` cho trắc nghiệm nhiều lựa chọn và đúng/sai. RPC giao dịch khóa theo học sinh, xác nhận quyền, ngày và phiên bản; gửi trùng trả kết quả đã lưu, không tăng lượt. RLS chặn truy cập trực tiếp, RPC chỉ cho service_role.
4. **Frontend.** Bọc API trong `fe/src/js/api.js`, tích hợp đăng nhập học sinh, điều phối qua modal chung. Phân biệt đăng nhập mới với phục hồi phiên. Bỏ qua phản hồi cũ khi đổi tài khoản, chặn bấm kép, hỗ trợ thử lại sau mất mạng. Dùng renderer công thức/hình hiện có, kiểm tra Mochi và Classic.
5. **Nghiệm thu.** Test logic, PGlite, API với fixture, test và build frontend. Kiểm tra trình duyệt điện thoại/máy tính, các theme, hai phiên đồng thời. Triển khai DB, function và frontend sau khi được duyệt.

## Ca nghiệm thu trọng yếu

- Có 0 câu hợp lệ → không nhắc. Theo thứ tự trắc nghiệm + đúng/sai: 25 + 8 → 16 + 4; 25 + 2 → 18 + 2; 12 + 10 → 12 + 8; 8 + 6 → đủ 14 câu, hoàn thành ở 14/14; 0 + 5 → chỉ hiện 5 câu đúng/sai. Lần nộp sai rồi đúng không còn trong danh sách; VD/VDC, trả lời ngắn và tự luận không xuất hiện.
- Đóng rồi đăng nhập lại → nhắc lại. Làm 8/20 trên máy A → máy B tiếp tục 12 câu còn lại. Đủ 20/20 → không nhắc dù vẫn có câu sai.
- Đúng lần 1 hoặc 5 → không gặp lại; sai đủ 5 → hết lượt. Nộp cùng câu từ hai tab hoặc thử lại sau lỗi mạng → chỉ tính một lần.
- Đổi ngày, mất quyền, sửa đề, tài khoản khác, bài ẩn lời giải → không chấm nhầm hoặc lộ đáp án. Điểm gốc và lịch sử bài tập không thay đổi.

## Bổ sung: gửi kết quả cho admin (chốt 2026-12-22)

- Khi học sinh trả lời câu cuối của một môn trong ngày, bot gửi một tin vào chat riêng của admin (`TELEGRAM_ADMIN_CHAT_ID`): học sinh, lớp, môn, số câu đúng, cần ôn lại, hết lượt, giờ xong. Mỗi học sinh/ngày/môn chỉ một tin. Bỏ dở thì không có tin. Gửi lỗi không ảnh hưởng học sinh.
- Trang chi tiết học sinh (giao diện admin Pro) có mục **Chinh phục lỗi sai trong kỳ** theo khoảng ngày đang chọn, gồm cả bài bỏ dở. Mở từng bài để xem đề, lựa chọn của học sinh, đáp án, lần ôn. Giao diện classic giữ nguyên.
- Kết quả là dữ liệu đã lưu lúc làm. Đề và đáp án hiển thị theo nội dung hiện tại; câu gốc đã xóa thì chỉ còn kết quả.
