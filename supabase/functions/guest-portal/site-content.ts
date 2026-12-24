/** Kiểm tra nội dung trang giới thiệu. Chỉ nhận đúng các khóa dưới đây, mọi giá trị là chữ thường. */

// 'profile' luôn đứng đầu và luôn hiện nên không nằm trong danh sách sắp xếp.
export const SECTIONS = ['work', 'classes', 'free', 'quiz', 'latest', 'roads', 'benefits']

const has = (input: any, keys: string[]) => input && typeof input === 'object' && !Array.isArray(input)
  && Object.keys(input).length === keys.length && keys.every(key => Object.hasOwn(input, key))
// Bỏ ký tự điều khiển, giữ xuống dòng khi cho phép.
const line = (value: unknown, max: number, min = 0, multiline = false) => {
  if (typeof value !== 'string') return null
  const text = value.replace(/\r\n?/g, '\n').trim()
  if (text.length < min || text.length > max) return null
  return (multiline ? /[\u0000-\u0009\u000b-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/).test(text) ? null : text
}
const list = <T>(input: unknown, max: number, read: (item: any) => T | null): T[] | null => {
  if (!Array.isArray(input) || input.length > max) return null
  const items = input.map(read)
  return items.includes(null) ? null : items as T[]
}

const KEYS = ['name', 'title', 'intro', 'phone', 'email', 'scoreTitle', 'scores', 'facts', 'experiences', 'sections']

/** Trả { content } đã làm sạch hoặc { error } nêu đúng phần sai. */
export function readSiteContent(input: any): { content?: Record<string, unknown>; error?: string } {
  if (!has(input, KEYS)) return { error: 'Nội dung trang giới thiệu không đúng định dạng.' }
  const phone = typeof input.phone === 'string' ? input.phone.replace(/[\s.]/g, '') : ''
  const content = {
    name: line(input.name, 60, 2),
    title: line(input.title, 80, 2),
    intro: line(input.intro, 300, 1, true),
    phone: /^0\d{9}$/.test(phone) ? phone : null,
    email: line(input.email, 120) && /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(input.email.trim()) ? input.email.trim() : null,
    scoreTitle: line(input.scoreTitle, 60),
    scores: list(input.scores, 6, it => {
      const subject = has(it, ['subject', 'point']) && line(it.subject, 20, 1), point = subject && line(it.point, 10, 1)
      return point ? { subject, point } : null
    }),
    facts: list(input.facts, 6, it => {
      const label = has(it, ['label', 'text']) && line(it.label, 40, 1), text = label && line(it.text, 300, 1, true)
      return text ? { label, text } : null
    }),
    experiences: list(input.experiences, 10, it => {
      if (!has(it, ['title', 'organization', 'period', 'achievements'])) return null
      const title = line(it.title, 80, 1), organization = line(it.organization, 160), period = line(it.period, 40)
      const achievements = list(it.achievements, 12, text => line(text, 300, 1))
      return title && organization !== null && period !== null && achievements ? { title, organization, period, achievements } : null
    }),
    sections: list(input.sections, SECTIONS.length, it =>
      has(it, ['id', 'visible']) && SECTIONS.includes(it.id) && typeof it.visible === 'boolean' ? { id: it.id, visible: it.visible } : null),
  }
  const names: Record<string, string> = { name: 'Tên', title: 'Chức danh', intro: 'Lời giới thiệu', phone: 'Số điện thoại', email: 'Email',
    scoreTitle: 'Tiêu đề điểm thi', scores: 'Điểm thi', facts: 'Học vấn, giải thưởng', experiences: 'Kinh nghiệm giảng dạy', sections: 'Các mục trên trang' }
  const bad = Object.entries(content).find(([, value]) => value === null)
  if (bad) return { error: `${names[bad[0]]} chưa hợp lệ. Hãy kiểm tra lại.` }
  if (new Set(content.sections!.map(s => s.id)).size !== SECTIONS.length) return { error: `${names.sections} chưa hợp lệ. Hãy kiểm tra lại.` }
  return { content }
}
