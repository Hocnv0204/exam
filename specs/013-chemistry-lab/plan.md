# Kế hoạch 013 — Phòng thí nghiệm ảo

## Các đợt bàn giao

| Đợt | Mã trong danh mục | Số mục | Kết quả |
|---|---|---:|---|
| 1 | 12-18, 12-34, 12-35, 12-38, 12-39 | 5 | Phòng học, pin Daniell, cầu muối, điện phân CuSO₄, Faraday và màn so sánh |
| 2 | 12-14…17, 12-19…20, 12-33, 12-36…37, 12-40 | 10 | Hoàn thành chương 5: pin đơn giản, đổi điện cực, mạ đồng, điện phân nước và NaCl |
| 3 | 11-01, 04, 05, 06, 12, 25; 12-03, 07, 12, 27, 31 | 11 | Các mục ưu tiên A còn lại: cân bằng, chuẩn độ, nhận biết, màu ngọn lửa |
| 4 | Các mã 11 còn lại | 26 | Hoàn tất Hóa 11, gồm tách chất và hóa hữu cơ |
| 5 | Các mã 12 còn lại | 20 | Hoàn tất Hóa 12, gồm carbohydrate, protein, ăn mòn và phức chất |

## Thiết kế

- Thêm route công khai `#chem-lab` và `#chem-lab?id=12-34` trong `app.js`, kiểm tra cả hai nhánh phân quyền khách. Liên kết từ `mochi-public-topbar.js` và bài tương ứng trong `views/mochi/roadmap.js`. Chỉ hiển thị bài đã hoàn thiện. Mã không hợp lệ quay về danh mục kèm thông báo.
- Dùng Vanilla JS, SVG và CSS theo màu Mochi. Tải mô-đun theo nhóm khi mở; dữ liệu gồm mã, lớp, bài, nguồn, dự đoán, cấu hình cảnh và lời giải. Tách phép tính thuần khỏi phần vẽ. Dùng chung cảnh cho các biến thể nhưng mỗi mã có nhiệm vụ và tiêu chí riêng.
- Đồng hồ theo thời gian mô phỏng; dừng khi tạm dừng, rời trang hoặc ẩn tab. Không phụ thuộc tốc độ khung hình. Hỗ trợ bàn phím, chạm, giảm chuyển động và nhãn chữ. Không cần thay đổi API hay cơ sở dữ liệu.
- Kiểm tra từng đợt bằng dữ liệu mẫu, test Node, `npm test` và `npm run build` tại `fe/`, kiểm thử trình duyệt trên 360/412/768/1024/1440 px, bốn màu Mochi và hồi quy Classic. Đối chiếu nội dung với nguồn trước khi công khai.
