# Kế hoạch 016 — Quản lý Site khách và kì thi riêng

Ngày 24/12/2026 · Theo [đặc tả](spec.md). Chưa được duyệt triển khai. Có thay đổi DB và API.

## 1. Cách làm chính

**Mỗi kì thi là một lớp hệ thống.** Thêm dòng `classes` có `is_guest_catalog=true`, phần thi là `chapters`, chủ đề là `lessons`. Tài liệu, đề, lượt thi, chấm điểm, thống kê và quyền thi của khách dùng lại nguyên vẹn, vì `exam_memberships` và `requireAuth` đã cấp quyền theo `is_guest_catalog`.

| Phương án khác | Lý do không chọn |
|---|---|
| Giữ HSA, TSA là chương của Toán 12, Hóa 12 | Kì thi bị buộc vào lớp 12, không có chỗ cho phần Văn, Anh, không ẩn được cả kì thi |
| Bảng riêng cho kì thi, đề và tài liệu | Phải viết lại quyền thi, chấm điểm và thống kê, rủi ro cao cho luồng thi |

**API trả kì thi ở khóa riêng.** `catalog` giữ `classes` gồm 4 lớp như cũ và thêm `tracks`. Bản FE đang mở trong trình duyệt khách không gặp lớp thiếu số khối.

**Màn quản trị mới tách file.** `admin-guest-portal.js` hiện tại giữ cho classic. Khi `isAdminProUI()` thì gọi mô-đun mới. Không sửa route trong `app.js`.

## 2. Ràng buộc trong code hiện tại

| Chỗ | Vấn đề | Xử lý |
|---|---|---|
| `classes.private_catalog` | Chỉ nhận 4 giá trị `grade_block` | Nhận thêm mã dạng `KT-<MÃ>` |
| `guest_page` | `left(grade_block,2)::int` lỗi với `KT-HSA`, làm hỏng cả danh sách | Viết lại hàm, `grade` và `subject` là null với kì thi |
| `guard_catalog_identity` | Chặn sửa, xóa lớp hệ thống | Giữ nguyên, chỉ cho xóa lớp `KT-` không còn chương. Tên và trạng thái đặt ở bảng `guest_tracks` |
| `guest_practice_pool` | Lọc lớp 11, 12 theo `grade_block` | Kì thi tự nằm ngoài thử thách ngày. Chỉ thêm điều kiện ẩn |
| `libraryTracks()` trong `guest-portal.js` | Suy ra HSA, TSA từ tên chương | Thay bằng `tracks` từ API |
| `guest-exam-destination.js`, `create-hw.js`, `question-bank.js` | Ghép nhãn `môn + lớp`, chỉ biết `classes` | Dùng danh sách gộp và nhãn chung |
| `auto-bank-sync.ts` | Suy khối, môn từ lớp của đề | Đề kì thi chỉ đồng bộ câu có `[LỚP]`, `[MÔN]`. Thiếu thì bỏ qua và báo, không cản lưu đề |
| Triển khai backend | `db push` áp dụng mọi migration đang chờ | Migration chuyển dữ liệu chỉ thêm vào nhánh `main` sau khi FE mới đã chạy |

## 3. Dữ liệu

### Migration A, đợt 1: `<ngày>_guest_tracks.sql`

- `guest_tracks(class_id PK → classes ON DELETE CASCADE, code UNIQUE, name, full_name, order_index, visible default false)`. Tên duy nhất không phân biệt hoa thường. Bật RLS, thu hồi quyền của `PUBLIC`, `anon`, `authenticated`.
- `chapters.guest_hidden boolean not null default false`. Trigger chỉ cho đặt `true` với chương thuộc lớp hệ thống.
- Tạo 5 lớp `KT-HSA`, `KT-TSA`, `KT-QDA`, `KT-VACT`, `KT-BCA`, phần thi và chủ đề theo FR-002, tất cả kì thi đang ẩn.
- Hàm mới, đều `SECURITY DEFINER`, `search_path=public`, chỉ `service_role` được gọi:

| Hàm | Việc |
|---|---|
| `guest_open_chapter(chapter)` | Một nơi duy nhất quyết định chương có hiện với khách không |
| `guest_catalog(admin)` | Danh mục lớp và kì thi. Bản quản trị thêm số tài liệu, đề theo chương, bài và `issues` |
| `guest_update_documents(items)` | Đổi nhiều tài liệu trong một giao dịch, trả giá trị cũ để hoàn tác |
| `guest_reorder(type, parent, ids)` | Đổi thứ tự. Từ chối nếu `ids` không khớp đúng tập hiện tại |
| `guest_save_track`, `guest_delete_track` | Tạo, sửa, xóa kì thi rỗng |

- Viết lại `guest_page` đầy đủ, gộp các lần vá bằng `replace()` trước đây. Thêm điều kiện ẩn cho khách, thông tin kì thi, bộ lọc và cột mới.
- `guest_download`, `guest_practice_pool`: thêm `guest_open_chapter`.

### Migration B, đợt 1: `<ngày>_guest_move_hsa_tsa.sql`

Chạy sau khi FE mới đã phát hành. Trong một giao dịch: chuyển 12 tài liệu vào phần thi tương ứng và chủ đề "Đề thi thử"; dừng và hoàn tác nếu số tài liệu ở mỗi chương khác 3 hoặc chương có bài, đề; xóa 4 chương HSA, TSA cũ đã rỗng; bật hiện HSA và TSA. Mã tài liệu, URL, lượt tải không đổi. Trước khi chạy, xuất bản sao `id, chapter_id, lesson_id` của 12 tài liệu để có thể trả lại.

### Migration C, đợt 2: `<ngày>_guest_site_insights.sql`

- `guest_events.homework_id` (tùy chọn) để đếm lượt luyện theo đề, chỉ từ lúc áp dụng.
- `guest_analytics` thêm `buckets` (giờ, ngày hoặc tuần theo kỳ). Khóa cũ giữ nguyên cho dashboard.
- Hàm `guest_results_summary`, `guest_accounts`, `guest_account_detail`, `guest_exam_detail`.

### Migration D, đợt 3: `<ngày>_guest_site_content.sql`

- `guest_site_content`: một dòng gồm `draft`, `published`, `version`, `updated_at`, `published_at`.

## 4. Hợp đồng API `guest-portal`

Chi tiết payload đợt 1: [contracts/guest-portal.md](contracts/guest-portal.md). Giữ nguyên mọi tham số và khóa đang có. Mọi dòng có "QT" yêu cầu ADMIN.

### Đợt 1

| Điểm gọi | Thay đổi |
|---|---|
| `GET catalog` | Thêm `tracks: [{id, code, name, fullName, order, chapters}]`. Khách chỉ nhận phần đang hiện |
| `GET catalog&admin=true` (QT) | Thêm `visible`, `hidden`, `counts {documents, exams, unassigned}` theo chương và bài, `issues {unassignedDocuments, emptyLessons, emptyChapters, emptyTracks, duplicateExams}` |
| `GET documents` | Mỗi mục thêm `track {code, name}` hoặc null. QT thêm lọc `unassigned`, sắp xếp `title`, `facets` theo loại |
| `GET exams` | Thêm `track`. QT thêm `attemptCount`, `averageScore`, `duplicateTitle`, lọc `practice`, `duplicate`, sắp xếp `attention`, `attempts` |
| Phân trang | Nhận thêm `limit=50` với QT |
| `POST update-documents` (QT) | `{items:[{id, chapterId?, lessonId?, kind?, live?}]}`, 1–200 mục → `{updated, previous}`. Hoàn tác là gọi lại với `previous` |
| `POST check-titles` (QT) | `{titles}`, tối đa 200 → tài liệu trùng tên kèm `downloads`, `createdAt` |
| `POST save-document` (QT) | Thêm `live` tùy chọn |
| `POST reorder` (QT) | `{type: track\|chapter\|lesson, parentId, ids}`. Danh sách cũ → 409 |
| `POST set-visible` (QT) | `{type: track\|chapter, id, visible}` |
| `POST save-track`, `delete-track` (QT) | `{id?, name, fullName}`; `{id}`. Còn nội dung → 409 |
| `POST save-chapter` (QT) | Với kì thi, tự tạo chủ đề "Đề thi thử" |
| `exam-session` `init` | Khách, không có lượt đang làm và chương đang ẩn → 404 như đề đã đóng. Không sửa RPC `init_exam_attempt` |
| `homework-detail` | Cùng điều kiện trên. Hiện hàm này trả câu hỏi của mọi đề đang mở cho tài khoản khách, nên phải chặn ở đây để đáp ứng SC-005 |

### Đợt 2

| Điểm gọi | Thay đổi |
|---|---|
| `GET results` (QT) | Thêm lọc `period`, `scoreBin`, trả `summary {submissions, guests, average, belowFive, belowFiveGuests, bins}` |
| `GET results-export` (QT) | Cùng bộ lọc, tối đa 5.000 dòng, báo rõ nếu bị cắt |
| `GET accounts` (QT) | Thêm `lastActiveAt`, `submissions`, `average`; lọc `active`, `never`, `locked`; sắp xếp |
| `GET account-detail`, `exam-detail` (QT) | Dữ liệu màn 09 và 08 |
| `POST copy-exams` (QT) | `{items:[{homeworkId, lessonId, title}], open}`, tối đa 20 → kết quả từng đề |
| `POST move-exam` (QT) | `{id, lessonId}`, chỉ trong danh mục khách |

Đặt lại mật khẩu, khóa tài khoản, xóa đề dùng API sẵn có: `resetPassword`, `setUserLock`, `deleteHomework`. "Xuất Excel" tạo CSV UTF-8 có BOM như các màn đang có, không thêm thư viện. Ô bắt đầu bằng `=`, `+`, `-`, `@` được vô hiệu hóa để không thành công thức.

### Đợt 3

`GET site-content` trả bản đã đăng. `POST save-site-draft`, `publish-site` (QT) kiểm tra danh sách khóa cho phép, độ dài, số điện thoại, email, đường dẫn `https`; sai `version` trả 409.

## 5. Giao diện

```text
fe/src/js/views/admin-guest-portal.js      # classic giữ nguyên, thêm nhánh gọi giao diện mới
fe/src/js/views/admin-guest/
  index.js        # khung, tab, địa chỉ trang, dọn dẹp khi rời màn
  ui.js           # bộ chọn ngang, bảng, phân trang, thông báo hoàn tác, xác nhận
  documents.js  upload.js  exams.js  catalog.js  tracks.js            # đợt 1
  overview.js  results.js  accounts.js  account-detail.js
  exam-detail.js  copy-exams.js                                        # đợt 2
  site-content.js                                                      # đợt 3
fe/src/js/utils/guest-catalog.js           # gộp lớp và kì thi, nhãn, tìm vị trí
fe/src/js/utils/guest-file-match.js        # đoán vị trí từ tên PDF
fe/src/css/admin-pro/pages/guest-site.css  # chỉ dưới html[data-admin-ui="pro"]
```

- Địa chỉ: `#admin-guest-portal?tab=overview|documents|exams|catalog|results|accounts|site`, thêm `view=upload|copy|exam|account` và `id`. Tên tab cũ giữ nguyên.
- Đợt 1 mở mặc định Tài liệu. Kết quả và Tài khoản hiện nội dung cũ dưới thanh tab mới. Tab chưa làm thì không hiện. Đợt 2 chuyển mặc định sang Tổng quan.
- Màu và khung lấy từ `admin-pro/tokens.css`. Không chép màu cứng từ canvas.
- Đoán vị trí PDF: tách tên tệp thành từ khóa không dấu; tìm lớp hoặc kì thi, rồi chương theo tên hoặc viết tắt (GK1, CK1), bài theo "Bài N", loại theo LT, BT, Đề. Chỉ điền khi có đúng một kết quả.
- Tải PDF: tối đa 3 tệp cùng lúc. Giữ URL đã tải để thử lại bước lưu như hiện nay.

## 6. Kiểm chứng

- **DB (PGlite, dữ liệu giả):** so kết quả `guest_page` cũ và mới trên 4 lớp; quyền từng hàm; ẩn kì thi, phần thi, chương ở mọi đường truy cập; cập nhật lô lỗi giữa chừng không đổi gì; thứ tự cũ bị từ chối; migration B giữ nguyên tổng và dừng khi số liệu khác dự kiến.
- **Luồng thi:** đang làm thì bị ẩn vẫn lưu nháp, nộp và xem lại được; lượt mới bị chặn; đề của lớp đang dạy không đổi.
- **Edge Function:** quyền, dữ liệu sai, giới hạn số mục, phản hồi cho khách không chứa số liệu quản trị hay mục đang ẩn.
- **FE:** quy tắc đoán tên tệp, địa chỉ trang, phản hồi muộn, hoàn tác, bấm hai lần, escape HTML, classic không đổi. Sửa test HSA/TSA hiện có theo nguồn `tracks`.
- **Trình duyệt với API giả:** 360, 412, 768, 1024, 1440px; quản trị sáng, tối; site khách 4 chế độ màu và classic. So với canvas.
- **Máy này chưa có `@electric-sql/pglite`.** Cài vào thư mục tạm khi chạy test, không thêm vào repo.

## 7. Phát hành và quay lui

Từng bước cần bạn cho phép trước khi chạy.

1. Đợt 1: migration A → deploy `guest-portal`, `exam-session`, `homework-detail`, `create-homework` (nếu có sửa) → FE qua `main` → kiểm tra → migration B.
2. Đợt 2: migration C → `guest-portal` và các hàm dùng `guest-analytics.ts` → FE.
3. Đợt 3: migration D → `guest-portal` → FE.

Migration A, C, D chỉ thêm cột, bảng và khóa trả về, nên có thể quay lại FE cũ mà không gỡ DB. Trước migration B, tài liệu HSA, TSA vẫn nằm trong chương cũ nên không lúc nào biến mất. Sau migration B, nếu phải quay lại FE cũ thì trả 12 tài liệu về chương cũ bằng bản sao đã xuất.

## 8. Phân việc

Theo `CLAUDE.md`: model free của OpenCode → Gemini Hydrogen qua `agy` → Claude. Kiểm tra danh mục model ngay trước khi gọi.

| Phần | Người làm | Review |
|---|---|---|
| Migration, RPC, `exam-session` | Gemini Hydrogen `xhigh` | Model khác chỉ đọc, sau đó Claude |
| Edge Function, màn lớn | Gemini Hydrogen `high` | Claude |
| Tiện ích, test đơn giản | OpenCode free, dự phòng Hydrogen `medium` | Claude |
| File dùng chung (`sidebar.js`, `api.js`, `package.json`), tích hợp, kiểm tra trình duyệt | Claude | — |
