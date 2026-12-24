// Kì thi riêng có cùng cấu trúc với lớp: phần thi là chương, chủ đề là bài học.
export const guestPlaces = ({ classes, tracks }) => [
  ...classes.map(c => ({ ...c, label: `${c.subject} ${c.grade}` })),
  ...(tracks || []).map(t => ({ ...t, label: t.name }))
]

// Guest classes include their entire chapter/lesson tree. Never use the student class cache.
export function bindGuestExamDestination(classes, params, classEl, chapterEl, lessonEl, locked = false) {
  const id = params.get('guestClassId')
  if (!classes.some(c => c.id === id)) throw new Error('Không tìm thấy lớp khách')
  classEl.replaceChildren(...classes.map(c => new Option(`Cổng khách · ${c.label}`, c.id)))
  classEl.value = id
  classEl.disabled = locked
  function fill(el, rows, label, selected) {
    el.replaceChildren(new Option(rows.length ? `Chọn ${label}` : `Chưa có ${label}`, ''),
      ...rows.map(row => new Option(row.name, row.id)))
    if (rows.some(row => row.id === selected)) el.value = selected
    else if (!locked && rows.length === 1) el.value = rows[0].id
  }
  const course = () => classes.find(c => c.id === classEl.value)
  function lessons(selected) {
    const chapter = course().chapters.find(ch => ch.id === chapterEl.value)
    fill(lessonEl, chapter?.lessons || [], 'bài học', selected)
    lessonEl.dispatchEvent(new Event('change'))
  }
  function chapters(chapterId, lessonId) {
    classEl.dataset.guestReturn = `#admin-guest-portal?tab=exams&${course().grade ? `grade=${course().grade}&` : ''}classId=${course().id}`
    fill(chapterEl, course().chapters, 'chương', chapterId)
    lessons(lessonId)
  }
  classEl.addEventListener('change', () => chapters())
  chapterEl.addEventListener('change', () => lessons())
  chapters(params.get('chapterId'), params.get('lessonId'))
}
