import { gradeQuestion } from '../../shared/grading-service.ts'

type Rpc = (action: string, input: Record<string, unknown>) => Promise<Record<string, any>>

export class InvalidReview extends Error {}

// `prepare` is private: only the RPC's public state or committed feedback
// crosses the HTTP boundary. The client never supplies a grade or a student ID.
export async function review(body: any, rpc: Rpc) {
  const subject = body?.subject
  if (subject !== undefined && (typeof subject !== 'string' || !subject.trim() || subject.length > 120)) throw new InvalidReview()
  if (body?.action === 'status' || body?.action === 'start') return rpc(body.action, { subject })
  if (body?.action !== 'answer' || typeof body.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(body.id)
    || typeof body.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.day)) {
    throw new InvalidReview()
  }
  const input = { id: body.id, day: body.day, subject }
  const prepared = await rpc('prepare', input)
  if (prepared.stale || prepared.feedback) return prepared
  const { key, type, revision } = prepared
  const mc = type === 'MULTIPLE_CHOICE'
  const labels = ['A', 'B', 'C', 'D']
  const value = body.value
  if (mc ? !labels.includes(value) : type !== 'TRUE_FALSE' || !value || Array.isArray(value)
    || Object.keys(value).length !== 4 || !labels.every(k => typeof value[k] === 'boolean')) {
    throw new InvalidReview()
  }
  const tf = (v: Record<string, boolean>) => ({ a: v.A, b: v.B, c: v.C, d: v.D })
  const { isCorrect } = gradeQuestion({
    questionId: input.id, questionType: type, points: 1,
    mcAnswer: mc ? key : null, tfAnswers: mc ? null : tf(key),
    saAnswer: null, saTolerance: null,
    givenAnswer: mc ? { type: 'MULTIPLE_CHOICE', value } : { type: 'TRUE_FALSE', value: tf(value) }
  })
  return rpc('answer', { ...input, value, revision, correct: isCorrect })
}

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
  && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v)

// Admin reads. The caller has already checked the ADMIN role.
export async function adminReview(body: any, rpc: (name: string, args: Record<string, unknown>) => Promise<any>) {
  if (typeof body?.studentId !== 'string' || !/^[a-f0-9-]{36}$/i.test(body.studentId)) throw new InvalidReview()
  if (body.action === 'history' && isDay(body.from) && isDay(body.to) && body.from <= body.to) {
    const rows = await rpc('admin_review_history', { p_student: body.studentId, p_from: body.from, p_to: body.to })
    return { items: rows.slice(0, 200), more: rows.length > 200 }
  }
  if (body.action === 'detail' && isDay(body.day) && typeof body.subject === 'string' && body.subject && body.subject.length <= 120) {
    return { items: await rpc('admin_review_detail', { p_student: body.studentId, p_day: body.day, p_subject: body.subject }) }
  }
  throw new InvalidReview()
}

export const isFinished = (s: any) => !s?.stale && s?.total > 0 && s.done === s.total && !!s.subject && isDay(s.day)

export function buildReviewNotice(n: any, day: string, subject: string) {
  const esc = (v: unknown) => String(v ?? '').slice(0, 250).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const time = new Date(n.finishedAt).toLocaleTimeString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' })
  return `🧠 <b>Hoàn thành Chinh phục lỗi sai</b>\n`
    + `Học sinh: <b>${esc(n.studentName || n.username || '—')}</b>${n.username ? ` (${esc(n.username)})` : ''}\n`
    + `Lớp: ${esc(n.classes || '—')}\n`
    + `Môn: ${esc(subject)} · Bài ôn ngày ${day.split('-').reverse().join('/')}\n`
    + `Kết quả: <b>đúng ${n.correct}/${n.total} câu</b>\n`
    + `Cần ôn lại: ${n.total - n.correct - n.exhausted} · Hết 5 lượt: ${n.exhausted}\n`
    + `Xong lúc: ${time} giờ VN`
}
