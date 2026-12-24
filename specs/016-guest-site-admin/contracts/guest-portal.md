# Hợp đồng `guest-portal` — đợt 1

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
