import { api } from '../api.js'
import { TUTOR_PROFILE } from './tutor-profile.js'

/** Các mục khách thấy bên dưới phần thông tin gia sư, theo thứ tự mặc định. */
export const SITE_SECTIONS = [
  ['work', 'Kinh nghiệm giảng dạy'],
  ['classes', 'Lớp đang mở'],
  ['free', 'Học miễn phí'],
  ['quiz', 'Câu hỏi mẫu'],
  ['latest', 'Tài liệu và đề mới'],
  ['roads', 'Lộ trình theo tuần'],
  ['benefits', 'Quyền lợi khi vào lớp']
]

const { education, experiences } = TUTOR_PROFILE

/** Nội dung trong mã nguồn: dùng khi chưa đăng lần nào hoặc không đọc được bản đã đăng. */
export const DEFAULT_CONTENT = {
  name: TUTOR_PROFILE.name,
  title: TUTOR_PROFILE.title,
  intro: 'Kèm Toán, Hóa lớp 11 và 12. Vào lớp có bài tập chấm điểm ngay, lời giải chi tiết và lộ trình từng tuần.',
  phone: TUTOR_PROFILE.phone,
  email: TUTOR_PROFILE.email,
  scoreTitle: 'Điểm thi THPT 2022',
  scores: education.examScores.map(score => {
    const at = score.lastIndexOf(' ')
    return { subject: score.slice(0, at), point: score.slice(at + 1) }
  }),
  facts: [
    { label: 'Học vấn', text: `${education.major}, ${education.institution} (${education.period})` },
    { label: 'Kết quả học tập', text: [`${education.classification}, ${education.cpa}`, ...education.scholarships].join('\n') },
    { label: 'Giải thưởng', text: education.award }
  ],
  experiences: experiences.map(it => ({ title: it.title, organization: it.organization || '', period: it.period || '', achievements: it.achievements || [] })),
  sections: SITE_SECTIONS.map(([id]) => ({ id, visible: true }))
}

export const zaloLink = phone => `https://zalo.me/${phone}`

const text = value => (typeof value === 'string' ? value : '')
const rows = value => (Array.isArray(value) ? value.filter(it => it && typeof it === 'object') : [])

/** Ghép nội dung nhận được với mặc định, để thiếu hoặc sai kiểu ở đâu cũng không làm trống trang. */
export function normalizeContent(raw) {
  if (!raw || typeof raw !== 'object' || !text(raw.name) || !/^0\d{9}$/.test(raw.phone)) return DEFAULT_CONTENT
  const known = new Set(SITE_SECTIONS.map(([id]) => id))
  const sections = rows(raw.sections).filter(it => known.delete(it.id)).map(it => ({ id: it.id, visible: it.visible !== false }))
  return {
    name: raw.name,
    title: text(raw.title),
    intro: text(raw.intro),
    phone: raw.phone,
    email: text(raw.email),
    scoreTitle: text(raw.scoreTitle),
    scores: rows(raw.scores).map(it => ({ subject: text(it.subject), point: text(it.point) })),
    facts: rows(raw.facts).map(it => ({ label: text(it.label), text: text(it.text) })),
    experiences: rows(raw.experiences).map(it => ({ title: text(it.title), organization: text(it.organization), period: text(it.period),
      achievements: Array.isArray(it.achievements) ? it.achievements.filter(a => typeof a === 'string') : [] })),
    // Mục mới thêm trong mã nguồn mà bản đã đăng chưa biết thì xếp cuối.
    sections: [...sections, ...[...known].map(id => ({ id, visible: true }))]
  }
}

const CACHE_KEY = 'eduportal-site-content'
let current = null

/** Bản gần nhất đã đọc được, trả ngay để trang không phải chờ mạng. */
export function currentContent() {
  if (!current) {
    try { current = normalizeContent(JSON.parse(localStorage.getItem(CACHE_KEY))) } catch { current = DEFAULT_CONTENT }
  }
  return current
}

/** Đọc bản đã đăng. Lỗi mạng hoặc máy chủ thì giữ bản đang có. */
export async function loadSiteContent() {
  try {
    const { content } = await api.guestList('site-content', {}, { silent: true })
    current = normalizeContent(content)
    try {
      if (content) localStorage.setItem(CACHE_KEY, JSON.stringify(current))
      else localStorage.removeItem(CACHE_KEY)
    } catch { /* máy chặn lưu trữ thì vẫn dùng bản vừa đọc */ }
  } catch { /* giữ bản đang có */ }
  return currentContent()
}
