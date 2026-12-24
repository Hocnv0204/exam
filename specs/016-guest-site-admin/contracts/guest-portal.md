# Hợp đồng `guest-portal`

FE gọi qua `api.guestList(resource, params, options)` và `api.guestAction(action, data, options)` trong `fe/src/js/api.js`; cả hai trả thẳng `data`. Lỗi là `Error` có `message` tiếng Việt và `status`. QT = cần ADMIN, FE gửi `admin: true` khi đọc.

## Danh mục: `guestList('catalog', { admin: true })`

```js
{
  classes: [{ id, grade: 12, subject: 'Hóa', chapters: [Chapter], counts: Counts }],      // 4 lớp, thứ tự: Toán 12, Hóa 12, Toán 11, Hóa 11
  tracks:  [{ id, code: 'VACT', name: 'V-ACT', fullName, order, visible, chapters: [Chapter], counts: Counts }],
  issues:  { unassignedDocuments, emptyLessons, emptyChapters, emptyTracks, duplicateExams }  // QT
}
Chapter = { id, name, order, hidden, lessons: [{ id, name, order, counts: { documents, exams, liveDocuments, openExams } }], counts: Counts }
Counts  = { documents, exams, unassigned, liveDocuments, openExams }   // gồm cả bản ẩn, bản nháp
```

Bản cho khách: chỉ kì thi và chương đang hiện; `counts` chỉ có `{ documents, exams }` đang công khai; bài học không có `counts`; không có `visible`, `hidden`, `issues`. `tracks` luôn là mảng, có thể rỗng.

Kì thi dùng chung cấu trúc với lớp: phần thi là `chapters`, chủ đề là `lessons`. `classId` của tài liệu hay đề thuộc kì thi là `track.id`.

## Danh sách: `guestList('documents' | 'exams' | 'results' | 'accounts', params)`

Trả `{ items, total, page, limit }`. Tham số chung: `page`, `limit` (5, 10, 20; QT thêm 50), `q`, `grade`, `classId`, `chapterId`, `lessonId`, `status` (`live`, `draft`), `id`.

- Mọi mục của `documents`, `exams`, `results` có `classId, chapterId, lessonId, grade, subject, track`. Với lớp: `track: null`. Với kì thi: `grade: null, subject: null, track: { code, name }`.
- `documents`: `id, title, kind (THEORY|EXERCISE|REVIEW), sizeBytes, downloads, createdAt, live`, QT thêm `url`. Lọc `kind`, `unassigned: true` (QT). `sort`: `new`, `popular`, `title`. QT nhận `facets: { THEORY: 4, … }`, đếm theo bộ lọc hiện tại nhưng bỏ qua `kind`.
- `exams`: `id, title, live, questionCount, durationMinutes, maxAttempts, allowGuestPractice, createdAt`; QT thêm `attemptCount, averageScore (thang 10 hoặc null), duplicateTitle`. Lọc QT: `practice: 'true' | 'false'`, `duplicate: true`. `sort`: `new`, `title`, QT thêm `attempts`, `attention` (trùng tên trước, rồi bản nháp).

## Thao tác quản trị: `guestAction(action, data)`

| action | data | trả về, lỗi |
|---|---|---|
| `update-documents` | `{ items: [{ id, fromChapterId?, chapterId?, lessonId?: id\|null, kind?, live? }] }`, 1–200 mục, id không trùng | `{ updated, previous: [{ id, chapterId, lessonId, kind, live }] }`. Đổi chương mà không gửi `lessonId` thì bỏ bài học. 409 nếu một mục đã đổi chỗ, bị xóa hoặc sai bài; khi đó không mục nào đổi. Hoàn tác: gửi `previous` làm `items` |
| `check-titles` | `{ titles: [...] }`, 1–200 | `{ matches: [{ title, id, existingTitle, classId, chapterId, lessonId, downloads, createdAt, live }] }` |
| `save-document` | `{ id?, title, classId, chapterId, lessonId, kind, url?, sizeBytes?, live? }` | `{ id }`. Có `id` và `url` là thay tệp |
| `toggle` | `{ resource: 'documents' \| 'exams', id, live }` | `{ id }` |
| `set-practice` | `{ id, enabled }` | `{ id }` |
| `reorder` | `{ type: 'track' \| 'chapter' \| 'lesson', parentId, ids }`; `parentId` là lớp hoặc kì thi, chương; bỏ trống với `track` | `{ saved: true }`. 409 nếu `ids` không đúng tập hiện tại |
| `set-visible` | `{ type: 'track' \| 'chapter', id, visible }` | `{ saved: true }` |
| `save-track` | `{ id?, name, fullName }`, tên tối đa 40, tên đầy đủ tối đa 120 | `{ id }`. Kì thi mới đang ẩn, chưa có phần thi. 409 nếu trùng tên |
| `delete-track` | `{ id }` | 409 nếu còn phần thi |
| `save-chapter`, `save-lesson` | `{ id?, classId, chapterId?, name }` | `{ id }`. Phần thi mới tự có chủ đề "Đề thi thử" |
| `delete-chapter`, `delete-lesson` | `{ id }` | 409 nếu còn nội dung, kể cả bản nháp. Phần thi chỉ còn chủ đề rỗng thì xóa được |
| `copy-exam` | `{ homeworkId, lessonId, title }` | `{ id }`, bản nháp |

# Đợt 2 — Số liệu, tài khoản, chi tiết

Mọi mục dưới đây cần ADMIN. Điểm `mark`, `average`, `best` theo thang 10, làm tròn 2 chữ số, `null` khi chưa có bài. Bài còn câu tự luận chưa chấm vẫn đếm là bài nộp nhưng `mark: null, pending: true` và không vào trung bình, nhóm điểm. Kỳ `today | 7d | 30d | all` tính theo ngày Việt Nam.

## Đọc: `guestList(resource, { admin: true, … })`

- `analytics` (`period`): như cũ, thêm `bucketUnit: 'hour' | 'day' | 'week'` và `buckets: [{ start, visits }]`, có đủ mốc bằng 0.
- `results`: lọc `q, classId, chapterId, lessonId, homeworkId, studentId, period, scoreBand (low | mid | high), scoreBin (0–9)`. Mục có `submissionId, homeworkId, title, score, maxScore, mark, submittedAt, correctCount, wrongCount, durationSeconds, studentId, studentName, username` và vị trí. Kèm `summary: { submissions, guests, average, belowFive, belowFiveGuests, bins: [10 số] }`; riêng `bins` bỏ qua `scoreBand`, `scoreBin`.
- `results-export`: cùng bộ lọc, tối đa 5.000 bài mới nhất; `total` là số bài thật để FE báo khi tệp bị cắt.
- `accounts`: lọc `q, status (active | never | locked)`, `sort (active | new | submissions | title)`. Mục có `id, username, fullName, isLocked, createdAt, lastActiveAt, submissions, average`.
- `account-detail` (`id`): thông tin tài khoản, `stats { submissions, exams, average, best, practices }`, `days` (ngày có làm thử thách, mới trước), `trend` (tối đa 30 bài, cũ trước), `lessons [{ lessonId, name, correct, total }]` thấp nhất trước, `documents` (tối đa 10). 404 nếu không phải tài khoản khách.
- `exam-detail` (`id`): thông tin đề, `open` (khách có thấy thật không), `stats { submissions, guests, average, best, averageSeconds, bins }`, `attempts` (mọi lượt sẽ mất nếu xóa đề), `practices`, `practiceSince`, `hardest [{ id, number, wrong, total, text }]` tối đa 5, `text` là 300 ký tự đầu của câu hỏi. 404 nếu không phải đề khách.

## Thao tác: `guestAction(action, data)`

| action | data | trả về, lỗi |
|---|---|---|
| `copy-exams` | `{ open, items: [{ homeworkId, lessonId, title }] }`, 1–20 mục | `{ results: [{ homeworkId, id, live } \| { homeworkId, error }] }`. Mỗi đề một giao dịch, thử lại riêng được |
| `move-exam` | `{ id, lessonId }` | `{ id }`. 409 nếu bài học đích không còn, 404 nếu không phải đề khách |

Lượt luyện của từng đề chỉ có từ khi migration đợt 2 chạy (`practiceSince`); lượt trước đó không gắn được với đề.

# Đợt 3 — Trang giới thiệu

`content` gồm `name, title, intro, phone, email, scoreTitle, scores [{ subject, point }] (tối đa 6), facts [{ label, text }] (tối đa 6), experiences [{ title, organization, period, achievements [] (tối đa 12) }] (tối đa 10), sections [{ id, visible }]`. `sections` phải có đủ 7 mục `work, classes, free, quiz, latest, roads, benefits`, mỗi mục một lần; thứ tự trong mảng là thứ tự trên trang. Thiếu khóa, thừa khóa hoặc sai kiểu thì 400 kèm lời nhắc.

- `guestList('site-content')` (công khai): `{ content }`, là bản đã đăng hoặc `null` khi chưa đăng lần nào. Không bao giờ trả bản nháp.
- `guestList('site-content', { admin: true })`: `{ draft, published, version, updatedAt, publishedAt }`. `draft: null` là không có thay đổi chưa đăng.

| action | data | trả về, lỗi |
|---|---|---|
| `save-site-draft` | `{ version, content \| null }`; `null` là bỏ bản nháp | Trạng thái mới như trên. 409 nếu `version` đã cũ |
| `publish-site` | `{ version }` | Trạng thái mới. 409 nếu `version` đã cũ |

Trang khách hiện ngay bản đã đọc lần trước (hoặc nội dung trong mã nguồn), rồi vẽ lại khi có bản đã đăng khác. Không đọc được thì giữ nguyên.
