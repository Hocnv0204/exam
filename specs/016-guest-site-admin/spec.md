# 016 — Quản lý Site khách và kì thi riêng

Ngày 24/12/2026 · Trạng thái: thiết kế đã duyệt, đặc tả chờ xác nhận. Kế thừa [Cổng khách](../010-guest-portal/spec.md), [Học và luyện tập](../011-guest-learning/spec.md), [Thống kê khách](../014-guest-dashboard/spec.md). Xem [kế hoạch](plan.md) và [công việc](tasks.md).

Thiết kế: [canvas 20 màn](https://claude.ai/artifact/JFMUAp9pfKceEZ6PRmDFr2) (chỉ chủ tài khoản mở được). Số màn trong đặc tả là số trên canvas.

## Vấn đề

Số liệu site thật ngày 24/12/2026: 725 tài liệu, 214 đề, 56 chương, 107 bài học.

- 539 tài liệu chưa gắn bài học và chỉ sửa được từng tệp một.
- Mỗi lần tải nhiều PDF, cả nhóm phải vào cùng một chương, bài và loại.
- 36 bài học và 5 chương không có nội dung, 15 đề trùng tên với đề khác. Không có màn nào báo việc này.
- HSA và TSA đang là chương của Toán 12 và Hóa 12. QDA, V-ACT và Bộ Công an chưa có chỗ trong danh mục. Chưa kì thi nào có đề.
- Nội dung trang giới thiệu nằm trong mã nguồn, sửa một số điện thoại cũng phải phát hành lại.

## Phạm vi theo đợt

Mỗi đợt phát hành và dùng được độc lập.

| Đợt | Nội dung | Màn |
|---|---|---|
| 1. Nội dung | Khung Site khách, tài liệu, tải nhiều PDF, phòng thi, mục lục, kì thi riêng, phần hiển thị kì thi trên site khách | 02, 03, 04, 10, 12, 14, 17, 18, 19, 20 |
| 2. Theo dõi | Tổng quan, kết quả, tài khoản, chi tiết đề, hồ sơ khách, sao chép nhiều đề | 01, 05, 06, 08, 09, 11, 13, 15, 16 |
| 3. Trang giới thiệu | Sửa nội dung trang giới thiệu, xem trước, đăng | 07 |

**Ngoài phạm vi:** đề thi thử nhiều phần có đồng hồ riêng từng phần; chấm tự luận; khách tự đăng ký; xóa tệp PDF khỏi kho lưu trữ; phân quyền nhiều quản trị viên.

## Tình huống sử dụng

### Đợt 1

**US1 — Kì thi riêng (P1).** Quản trị viên quản lý HSA, TSA, QDA, V-ACT, Bộ Công an ngang hàng với lớp, không thuộc lớp 11 hay 12.

1. Khi mở Mục lục và chọn "Kì thi riêng", tôi thấy 5 kì thi kèm số phần thi, tài liệu, đề và tình trạng.
2. Khi thêm, đổi tên, sắp xếp hoặc ẩn một kì thi hay phần thi, site khách phản ánh đúng ở lần tải trang tiếp theo.
3. Khi một kì thi đang ẩn, khách không thấy nó trong danh mục và danh sách. Mở đường dẫn cũ cũng không tải được tài liệu, không luyện và không bắt đầu lượt thi mới.
4. Khi khách đang làm dở mà tôi ẩn kì thi, khách vẫn tiếp tục và nộp được bài.
5. Khi kì thi còn phần thi, hoặc phần thi còn nội dung, hệ thống không cho xóa và nói rõ còn gì.
6. 12 tài liệu HSA, TSA hiện có nằm đúng kì thi mới, giữ nguyên mã, đường dẫn chia sẻ, lượt tải và lịch sử đọc.

**US2 — Khách học theo kì thi (P1).** Khách chọn HSA, TSA ở Thư viện và Phòng thi như chọn môn, không cần chọn lớp trước.

1. Khi chọn một kì thi, khách thấy các phần thi đang hiện và nội dung của phần được chọn.
2. Đổi giữa lớp 11 và 12 không làm mất hàng kì thi.
3. Kì thi đang ẩn, hoặc chưa có nội dung công khai ở trang đang xem, thì không hiện nút trên trang đó.

**US3 — Sắp xếp tài liệu theo lô (P1).** Quản trị viên gắn bài, đổi loại, ẩn hoặc hiện nhiều tài liệu cùng lúc.

1. Khi chọn Hóa 12 → Ester – Lipid → "Chỉ hiện tệp chưa gắn", tôi thấy đúng các tệp chưa gắn bài.
2. Khi chọn nhiều tệp rồi "Gắn bài học", tất cả được đổi hoặc không tệp nào đổi.
3. Sau thao tác có thông báo kèm "Hoàn tác", trả từng tệp về đúng giá trị cũ.

**US4 — Tải nhiều PDF vào nhiều nơi (P1).** Mỗi tệp có lớp hoặc kì thi, chương, bài và loại riêng.

1. Khi thả 7 tệp thuộc các lớp khác nhau, hệ thống điền sẵn vị trí đoán từ tên tệp. Không chắc thì để trống và ghi "Cần chọn chương".
2. Khi tên trùng tài liệu đã có, tôi thấy tệp cũ, số lượt tải và chọn thay tệp cũ hoặc đăng thêm.
3. Khi một tệp lỗi, các tệp khác vẫn đăng. Tệp lỗi được giữ lại để thử tiếp, tệp đã tải lên không phải tải lại.

**US5 — Phòng thi (P1).** Tìm, lọc, mở, ẩn và tạo đề cho lớp hoặc kì thi.

1. Danh sách có số câu, thời gian, lượt thi, điểm trung bình, luyện miễn phí, trạng thái mở và nhãn "Trùng tên với đề khác".
2. Ba lối tạo đề (soạn mới, ngân hàng câu hỏi, sao chép) mang theo vị trí đang chọn, kể cả khi vị trí là phần thi của HSA.
3. Khi kì thi chưa có đề, màn hình mời tạo đề cho từng phần thi đang hiện (màn 19).

**US6 — Mục lục (P2).** Xem số lượng, tình trạng từng chương và bài; đổi thứ tự; ẩn chương chưa có nội dung.

1. Kéo thả hoặc dùng nút lên, xuống bằng bàn phím để đổi thứ tự. Khách thấy đúng thứ tự mới.
2. Khi hai cửa sổ cùng sửa, thao tác dựa trên danh sách cũ bị từ chối và danh sách được tải lại.

### Đợt 2

**US7 — Tổng quan (P1).** Xem hoạt động theo kỳ, việc cần xử lý và độ phủ nội dung. Bấm vào một việc sẽ mở đúng danh sách đã lọc.

**US8 — Kết quả thi (P2).** Lọc theo lớp hoặc kì thi, chương, mức điểm, thời gian. Phần tóm tắt và phân bố điểm luôn khớp bộ lọc. Xuất tệp mở được bằng Excel.

**US9 — Tài khoản và hồ sơ khách (P2).** Tạo tài khoản với tên đăng nhập, mật khẩu gợi ý, rồi sao chép tin nhắn gửi khách. Xem hoạt động cuối, bài nộp, tỉ lệ đúng theo bài học và tài liệu đã đọc. Đặt lại mật khẩu, khóa, mở khóa.

**US10 — Chi tiết đề (P2).** Xem điểm, thời gian làm, câu hay sai, bài nộp gần đây. Đổi vị trí, chia sẻ mã QR, xóa đề.

**US11 — Sao chép nhiều đề (P3).** Chọn nhiều đề của lớp đang dạy, đặt tên và vị trí riêng cho từng đề. Đề lỗi được báo riêng và thử lại được.

### Đợt 3

**US12 — Trang giới thiệu (P2).** Sửa thông tin gia sư, liên hệ, kinh nghiệm, thứ tự và ẩn hiện các mục. Xem trước rồi mới đăng.

1. Bản nháp không ảnh hưởng site cho đến khi bấm "Đăng lên site".
2. Nếu không đọc được nội dung đã đăng, trang giới thiệu dùng nội dung hiện có trong mã nguồn, không để trống.

## Yêu cầu

### Kì thi riêng

- **FR-001** Kì thi có tên hiển thị, tên đầy đủ, thứ tự, trạng thái hiện hoặc ẩn. Kì thi gồm các phần thi, phần thi gồm các chủ đề. Tài liệu gắn vào phần thi hoặc chủ đề. Đề gắn vào chủ đề.
- **FR-002** Tạo sẵn 5 kì thi với phần thi trong bảng dưới. Phần in đậm được hiện, các phần còn lại ẩn. Mỗi phần có sẵn chủ đề "Đề thi thử". Tên sửa được trong màn 17.

| Kì thi | Phần thi tạo sẵn | Hiện với khách lúc đầu |
|---|---|---|
| HSA | **Toán học và xử lí số liệu**; Văn học – Ngôn ngữ; **Khoa học, chủ đề Hóa học**; Tiếng Anh | Có |
| TSA | **Tư duy Toán học**; Tư duy Đọc hiểu; **Tư duy Khoa học, phần Hóa học** | Có |
| QDA | **Toán học và tư duy định lượng**; Ngôn ngữ và tư duy định tính; **Khoa học, chủ đề Hóa học**; Tiếng Anh | Chưa, vì chưa có nội dung |
| V-ACT | Tiếng Việt; Tiếng Anh; **Toán học**; **Tư duy khoa học, chủ đề Hóa học** | Chưa |
| Bộ Công an | Ngữ văn; **Toán**; Lịch sử; Tiếng Anh; **Môn tự chọn: Hóa học** | Chưa |

- **FR-003** Ẩn kì thi, phần thi hoặc chương được kiểm tra ở máy chủ, áp dụng cho danh mục, danh sách, xem, tải, luyện và bắt đầu lượt thi mới. Kết quả cũ của khách vẫn xem được.
- **FR-004** Thử thách hằng ngày vẫn chỉ lấy câu của lớp 11 và 12.

### Danh sách và thao tác

- **FR-005** Bộ lọc lớp, kì thi, chương, phần thi **nằm ngang**. Trên máy tính các chương tự xuống dòng, trên điện thoại vuốt ngang và chọn lớp hoặc kì thi trong bảng "Chọn mục" (màn 20).
- **FR-006** Bấm lại ô lớp hoặc kì thi đang chọn để bỏ chọn và tìm trong toàn bộ nội dung. Dòng số kết quả ghi rõ phạm vi đang xem.
- **FR-007** Tìm kiếm, lọc, sắp xếp và phân trang (10, 20, 50) xử lý ở máy chủ. Bộ lọc nằm trên địa chỉ trang để tải lại và quay lại không mất.
- **FR-008** Mỗi lần thao tác theo lô tối đa 200 tài liệu. Đổi trang hoặc bộ lọc sẽ bỏ chọn.
- **FR-009** Công tắc đổi ngay trên màn hình. Nếu máy chủ từ chối, công tắc trở về như cũ và báo lỗi kèm "Thử lại".
- **FR-010** Mọi danh sách có trạng thái đang tải, trống, lỗi (màn 12). Phản hồi đến muộn không ghi đè bộ lọc mới. Không gửi trùng khi bấm hai lần.
- **FR-011** Đoán vị trí PDF chạy trên trình duyệt theo quy tắc cố định, không gửi tên tệp hay nội dung cho dịch vụ khác. Người dùng luôn sửa được kết quả đoán.
- **FR-012** "Trùng tên" là trùng sau khi bỏ dấu, chữ hoa, khoảng trắng và ký tự phân cách. Đây là cảnh báo, không chặn lưu.

### Số liệu

- **FR-013** Điểm trung bình và phân bố quy về thang 10, chỉ tính bài chính thức đã nộp của tài khoản khách. Lượt luyện hiện riêng.
- **FR-014** "Hoạt động cuối" là lần gần nhất trong: đăng nhập, nộp bài, luyện tập, đọc tài liệu.
- **FR-015** Số lượt luyện theo từng đề chỉ đo được từ ngày phát hành đợt 2. Màn chi tiết đề ghi rõ mốc này.
- **FR-016** Không hiện số liệu mẫu ở bản chạy thật. Thiếu dữ liệu ghi "Chưa có", không ghi 0.

### Quyền, an toàn, tương thích

- **FR-017** Mọi thao tác quản trị kiểm tra quyền ADMIN ở máy chủ.
- **FR-018** Mật khẩu khách chỉ hiện ngay sau khi tạo hoặc đặt lại, không lưu trên trình duyệt hay trong nhật ký.
- **FR-019** Xóa đề đã có bài nộp phải gõ lại tên đề. Hộp xác nhận nêu số bài nộp sẽ mất.
- **FR-020** Thanh bên quản trị gộp 5 mục "Cổng khách" thành một mục "Site khách". Đường dẫn cũ vẫn mở đúng mục.
- **FR-021** Giao diện quản trị classic (`?ui=classic`) giữ nguyên nên không quản lý được kì thi riêng. Trên site khách, classic có thêm nút kì thi, vì tài liệu HSA, TSA không còn nằm trong chương của Toán 12 và Hóa 12.
- **FR-022** Dùng được ở 360, 412, 768, 1024, 1440px, giao diện sáng và tối, bằng bàn phím. Vùng bấm tối thiểu 44px.

## Trường hợp biên

- Lớp hoặc kì thi chưa có chương, chương chưa có bài: cho tải tài liệu vào cả chương; không cho tạo đề, có lối tạo bài ngay tại chỗ.
- Tài liệu bị xóa hoặc đổi chỗ ở cửa sổ khác giữa lúc đang chọn: cả lô bị từ chối, danh sách tải lại.
- Chuyển tài liệu sang chương khác: bài học cũ bị gỡ, trừ khi chọn bài mới thuộc chương mới.
- Hai kì thi trùng tên hiển thị, hoặc hai phần thi trùng tên trong một kì thi: từ chối.
- Thay tệp cũ: giữ mã tài liệu, lượt tải và đường dẫn chia sẻ trên site. Địa chỉ tệp PDF cũ đã phát tán vẫn mở được, như quy ước ở đặc tả 010.
- Kết quả của kì thi đã ẩn: vẫn hiện đúng tên kì thi, không hiện "null".

## Nghiệm thu

- **SC-001** Gắn 41 tài liệu của chương Ester – Lipid vào bài học không quá 5 thao tác.
- **SC-002** Đăng 7 PDF vào 7 vị trí khác nhau trong một lần.
- **SC-003** Tổng tài liệu và lượt tải trước, sau khi chuyển HSA, TSA bằng nhau. 12 đường dẫn chia sẻ cũ vẫn mở đúng tài liệu.
- **SC-004** Các API và màn của lớp Toán, Hóa 11, 12 trả kết quả như trước khi chưa ẩn chương nào.
- **SC-005** Khách không lấy được nội dung đang ẩn bằng cách gọi thẳng API.
- **SC-006** Mỗi con số trên Tổng quan khớp số dòng của danh sách mở ra khi bấm vào.

## Giả định

- Bạn tự tải tài liệu và đề QDA, V-ACT, Bộ Công an sau đợt 1. Dự án hiện chưa có nội dung này.
- Tên phần thi là đề xuất từ thiết kế và nguồn công khai, có chỗ các nguồn chưa thống nhất (rõ nhất là Bộ Công an). Bạn cần xác nhận bảng ở FR-002.
