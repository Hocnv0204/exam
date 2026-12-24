/**
 * Tiện ích xử lý danh mục Site khách (lớp học + kì thi riêng).
 * Thuần dữ liệu, không phụ thuộc DOM.
 */

function normalizeChapters(chapters) {
  return Array.isArray(chapters) ? chapters : []
}

function normalizeCounts(counts) {
  return counts && typeof counts === 'object' ? { ...counts } : {}
}

/**
 * Nhãn ngắn gọn cho một mục từ API (tài liệu, đề thi, kết quả, lớp hoặc kì thi).
 * Không bao giờ trả về "null" hoặc "undefined".
 * @param {object|null|undefined} item
 * @returns {string}
 */
export function placeLabel(item) {
  if (!item || typeof item !== 'object') return ''
  const trackName = item.track && typeof item.track === 'object' ? item.track.name : ''
  if (trackName && String(trackName).trim()) return String(trackName).trim()

  if (item.kind === 'track' && item.name && String(item.name).trim()) {
    return String(item.name).trim()
  }

  const parts = [item.subject, item.grade]
    .filter(v => v !== null && v !== undefined && String(v).trim() !== '' && String(v).trim().toLowerCase() !== 'null')
    .map(v => String(v).trim())
  if (parts.length > 0) return parts.join(' ')

  if (!item.subject && !item.grade && item.name && String(item.name).trim()) {
    return String(item.name).trim()
  }
  return ''
}

/**
 * Gộp `classes` và `tracks` thành danh sách thống nhất (lớp trước, kì thi sau).
 * Chịu được trường hợp `tracks` thiếu từ backend cũ.
 * @param {{ classes?: Array, tracks?: Array }} [catalog]
 * @returns {Array<{ id: *, kind: 'class'|'track', name: string, fullName: string, code: string|null, grade: number|null, subject: string|null, visible: boolean, chapters: Array, counts: object }>}
 */
export function buildPlaces({ classes, tracks } = {}) {
  const classList = Array.isArray(classes) ? classes : []
  const trackList = Array.isArray(tracks) ? tracks : []

  const mappedClasses = classList.map(c => {
    const name = placeLabel(c)
    return {
      id: c.id,
      kind: 'class',
      name,
      fullName: c.fullName ? String(c.fullName) : name,
      code: c.code ?? null,
      grade: c.grade ?? null,
      subject: c.subject ?? null,
      visible: c.visible !== false,
      chapters: normalizeChapters(c.chapters),
      counts: normalizeCounts(c.counts)
    }
  })

  const mappedTracks = trackList.map(t => {
    const name = String(t.name || t.code || '').trim()
    return {
      id: t.id,
      kind: 'track',
      name,
      fullName: String(t.fullName || name).trim(),
      code: t.code ?? null,
      grade: null,
      subject: null,
      visible: t.visible !== false,
      chapters: normalizeChapters(t.chapters),
      counts: normalizeCounts(t.counts)
    }
  })

  return [...mappedClasses, ...mappedTracks]
}

const hasId = value => value !== null && value !== undefined && String(value) !== ''

/**
 * Tìm nhánh { place, chapter, lesson } trong danh sách places; thiếu trả về undefined.
 * @param {Array} places
 * @param {{ classId?: *, chapterId?: *, lessonId?: * }} [ids]
 * @returns {{ place: object|undefined, chapter: object|undefined, lesson: object|undefined }}
 */
export function findBranch(places, { classId, chapterId, lessonId } = {}) {
  if (!Array.isArray(places) || !hasId(classId)) {
    return { place: undefined, chapter: undefined, lesson: undefined }
  }
  const place = places.find(p => String(p?.id) === String(classId))
  if (!place || !hasId(chapterId)) {
    return { place, chapter: undefined, lesson: undefined }
  }
  const chapter = (place.chapters || []).find(ch => String(ch?.id) === String(chapterId))
  if (!chapter || !hasId(lessonId)) {
    return { place, chapter, lesson: undefined }
  }
  const lesson = (chapter.lessons || []).find(l => String(l?.id) === String(lessonId))
  return { place, chapter, lesson }
}

/**
 * Từ vựng hiển thị theo loại nơi chứa (lớp hoặc kì thi riêng).
 * @param {object|null|undefined} place
 * @returns {{ chapter: 'Chương'|'Phần thi', lesson: 'Bài học'|'Chủ đề', whole: 'Cả chương'|'Cả phần thi' }}
 */
export function words(place) {
  if (place?.kind === 'track') {
    return { chapter: 'Phần thi', lesson: 'Chủ đề', whole: 'Cả phần thi' }
  }
  return { chapter: 'Chương', lesson: 'Bài học', whole: 'Cả chương' }
}
