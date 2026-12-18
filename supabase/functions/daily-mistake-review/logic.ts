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
