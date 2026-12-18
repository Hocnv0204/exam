# Kế hoạch 014 — Hoạt động Cổng khách

Phạm vi B đã chốt trong [đặc tả](spec.md). Đã duyệt triển khai code, gồm thay đổi DB và API. Phát hành production là bước riêng.

## 1. Dữ liệu và cách tổng hợp

- Một migration tạo bảng mốc đo và số lượt tải cũ theo tài liệu, bảng phiên ẩn danh, bảng lần đầu từng trang trong phiên và bảng sự kiện tải, bắt đầu thi, luyện tập. Dùng thời gian máy chủ, khóa duy nhất `(phiên, trang)` và `(loại, mã sự kiện)`; lập chỉ mục thời gian. Bật RLS, thu hồi quyền trực tiếp của `PUBLIC`, `anon`, `authenticated`. RPC `SECURITY DEFINER`, `search_path = public`, chỉ `service_role` được thực thi.
- Phiên dùng UUID ngẫu nhiên dùng chung giữa các tab cùng trình duyệt, lưu cục bộ với mốc hoạt động; xoay mã sau 30 phút không hoạt động. Không gửi URL, tham số, email, tên, mã tài khoản hay IP thô để đếm phiên. Chỉ ghi mã trang trong danh sách cho phép. Giới hạn tần suất bằng khóa băm ngắn hạn riêng cho truy cập, độc lập hạn mức luyện.
- RPC tổng hợp theo khoảng từ 00:00 ngày đầu đến hiện tại theo `Asia/Ho_Chi_Minh`. Tách tổng phiên và số phiên từng trang. Đếm `profiles.is_guest` hiện tại; dùng `submissions.status='SUBMITTED'` theo `submitted_at`, lọc `is_guest`, đề `EXAM` và lớp `is_guest_catalog` cho cả số nộp và top đề. Xếp top theo lượt giảm dần rồi tên và ID, tối đa 5, bỏ mục 0 lượt.
- Lưu tổng tải cũ trước khi bắt đầu đo, chỉ hiển thị riêng ở “Tất cả” vì chưa phân biệt người tải. KPI và top tài liệu dùng lượt khách ghi nhận mới, cùng kỳ và cùng nhãn mốc đo. Không cộng lại bộ đếm `guest_documents.downloads`. Không suy diễn thời điểm truy cập, bắt đầu thi hay lượt luyện từ dữ liệu thiếu.

## 2. Hợp đồng API

| Điểm gọi | Hành vi |
|---|---|
| `POST guest-portal` với `{action:"visit", sessionId, page}` | Chỉ khách tự do hoặc tài khoản khách. Kiểm tra UUID, mã trang và quyền (Kết quả cần tài khoản khách); ghi phiên và trang một lần, trả `{recorded:true}` khi xử lý thành công, kể cả gửi trùng. |
| `GET guest-portal?resource=analytics&admin=true&period=7d` | Bắt buộc admin ở backend. Chỉ nhận `today`, `7d`, `30d`, `all`. Trả `period`, `trackedSince`, `totals` (`visits`, `downloads`, `examStarts`, `submissions`, `practices`, `guestAccounts`), `pages` (`page`, `visits`), `topDocuments`, `topExams` (mỗi mục `id`, `title`, `count`) và `legacyDownloads` cho `all`. |
| `POST guest-portal` với `download` | Thêm `requestId` UUID tùy chọn, dùng lại khi gửi lại cùng thao tác, tạo ở server nếu client cũ không gửi. Chỉ ghi sau khi `guest_download` cấp URL thành công cho khách. |
| `guest-portal` với `submit-practice` và `exam-session` với `init` | Giữ phản hồi hiện có. Sau khi chấm hợp lệ ghi một lần theo `ticket.id`, kể cả làm lại thử thách bằng vé mới. Sau `init` thành công của khách ghi theo `sessionId` do RPC trả về, kiểm tra đề khách. Không đếm phiên chỉ được tạo bởi `reopen-submission`. |

Dùng `jsonResponse`/`errorResponse`, `api.guestList` và `api.guestAction` trong `fe/src/js/api.js`. Thống kê khách tải riêng với `silent`, không thay hợp đồng `GET dashboard`. Tách lỗi ghi thống kê khỏi kết quả nghiệp vụ, không để lỗi thống kê làm đăng xuất, cản tải PDF, thi hay luyện. Chấp nhận thiếu lượt nếu ghi thất bại; không gửi lại thao tác nghiệp vụ để bù.

## Đối chiếu nguồn dữ liệu

| Nguồn | Điểm cần phân biệt | Công việc |
|---|---|---|
| Router và `guest_record_visit` | `#trial` có thể đổi thành Lộ trình mà không phát `hashchange`. Lần đầu vào một trang có thể thuộc ngày khác với lúc bắt đầu phiên. | T01, T02, T04 |
| `guest_download` và `guest_record_event` | Bộ đếm cũ không có thời gian hay vai trò; chụp một lần khi chạy migration. Sự kiện tải mới chỉ ghi sau khi cấp URL. | T01, T02 |
| `init_exam_attempt` và `submissions` | `reopen-submission` có thể tạo phiên trước khi khách vào. Chỉ đếm lần `init` thành công đầu tiên theo ID phiên, còn bài nộp lấy từ `SUBMITTED`. | T01, T03 |
| `submit-practice` | Kết quả lưu cũ bỏ qua khách tự do và các lần làm lại thử thách cùng ngày; dùng mã vé chấm hợp lệ. | T01, T02 |
| `guest_analytics` | Bộ lọc thời gian áp dụng cho hoạt động, số tài khoản là hiện tại. Dashboard admin mặc định còn có thể mở ở URL không có hash. | T01, T05, T06 |

## 3. Giao diện

- `app.js` gọi bộ theo dõi sau khi trang thực sự render, chỉ khi chưa đăng nhập hoặc là tài khoản khách. Chuẩn hóa `#trial` theo `resolveTrialRoadmapRoute`, các biến thể lộ trình về Lộ trình; bài làm và xem lại học thử về Học thử. Phân biệt ba trang `guest-library`, `guest-exams`, `guest-results`. Bỏ qua chuyển hướng, đăng nhập, báo cáo chia sẻ, trang quản trị và các route ngoài phạm vi. Không gửi khi chỉ đổi bộ lọc. Có phương án lưu tạm trong bộ nhớ nếu trình duyệt chặn lưu trữ.
- Dashboard Pro: phần độc lập dưới KPI chính, 6 chỉ số, bộ lọc mặc định 7 ngày, bảng lượt theo trang có chú thích về phiên, hai danh sách top 5, liên kết `#admin-guest-portal`. Gắn nhãn “Hiện tại” cho số tài khoản. Có trạng thái đang tải, lỗi/thử lại, trống và mốc bắt đầu đo. Chống phản hồi cũ khi đổi kỳ hoặc rời trang; escape tên động. CSS giới hạn trong admin Pro, hỗ trợ sáng/tối, nút tối thiểu 44px.

## 4. Kiểm chứng và phát hành

Dùng fixture và PGlite đối chiếu oracle độc lập, test Node, kiểm cú pháp TS, build FE và kiểm thử trình duyệt theo [công việc](tasks.md). Khi được phép phát hành: migration trước, tiếp theo `guest-portal` và `exam-session`, sau cùng FE qua `main`. Kiểm tra mốc đo khi chuyển phiên bản để ghi rõ khoảng dữ liệu thiếu nếu có.
