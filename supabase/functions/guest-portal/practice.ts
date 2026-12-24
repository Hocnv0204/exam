import { gradeExam } from '../../shared/grading-service.ts'
import { errorResponse, jsonResponse } from '../../shared/response-helper.ts'
import { uuid } from './logic.ts'
import { recordGuestEvent } from '../../shared/guest-analytics.ts'

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
const dayVN = (ms: number) => new Date(ms + 7 * 3600000).toISOString().slice(0, 10)
const invalid = () => errorResponse('Lượt luyện tập không hợp lệ hoặc đã hết hạn. Hãy mở lại đề.', 400)
const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), n => n.toString(16).padStart(2, '0')).join('')

// Prompts from older imports may contain nested JSON and inline explanations.
export function publicPrompt(raw: string, fallback: any = {}) {
  let data: any = { text: raw }
  for (let i = 0; i < 4 && typeof data.text === 'string' && data.text.trim().startsWith('{'); i++) {
    try {
      const parsed = JSON.parse(data.text)
      data = { ...data, ...parsed, text: parsed.text ?? parsed.content ?? '' }
    } catch { break }
  }
  const text = (v: unknown) => typeof v === 'string' ? v : ''
  const choices = (input: any) => (Array.isArray(input) ? input : Object.values(input || {}))
    .map((opt: any) => ({ text: text(opt?.text ?? opt?.content ?? opt), id: text(opt?.id ?? opt?.key) }))
  return { text: text(data.text) || text(fallback.content), imageUrl: text(data.imageUrl),
    options: choices(data.options?.length ? data.options : fallback.options),
    statements: choices(data.statements?.length ? data.statements : fallback.statements) }
}

export async function practice(db: any, actor: string | null, body: any, address: string, secret: string) {
  const now = Date.now()
  const daily = body.mode === 'daily'
  const submit = body.action === 'submit-practice'
  if (!secret || !['daily','exam'].includes(body.mode) ||
    (daily ? ![11,12].includes(body.grade) || body.ids != null : !uuid(body.homeworkId)) ||
    (body.ids != null && (!Array.isArray(body.ids) || !body.ids.length || body.ids.length > 300 || !body.ids.every(uuid)))) return invalid()
  const key = await crypto.subtle.importKey('raw', encode(['guest-practice-v1',secret]), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign','verify'])
  const sign = async (value: unknown) => hex(await crypto.subtle.sign('HMAC',key,encode(value)))
  const claim = async (p_key: string, p_once: boolean) => {
    const { data, error } = await db.rpc('guest_claim',{ p_key,p_once })
    if (error) throw error
    return data
  }
  if (!await claim(await sign(['rate', actor || address]),false)) return errorResponse('Quá nhiều yêu cầu. Hãy thử lại sau một phút.',429)
  const ticket = submit ? body.ticket : { id: crypto.randomUUID(), expiresAt: now + 7200000 }
  if (!uuid(ticket?.id) || !Number.isSafeInteger(ticket.expiresAt) || ticket.expiresAt <= now) return invalid()
  const params = { p_exam: daily ? null : body.homeworkId, p_grade: daily ? body.grade : null,
    p_day: daily ? dayVN(now) : null, p_ids: body.ids ?? null }
  const { data: rows, error } = await db.rpc('guest_practice_pool',params)
  if (error) throw error
  if (!rows.length || (daily && rows.length !== 5)) return errorResponse(daily
    ? 'Chưa đủ 5 câu cho lớp này. Bạn có thể luyện theo bài trong Phòng thi.'
    : 'Đề đã đóng hoặc không có câu tự chấm phù hợp.',404)
  if (rows.length > 300) return errorResponse('Đề vượt giới hạn 300 câu luyện tập.',400)
  const payload = ['attempt',actor,ticket.id,ticket.expiresAt,params,rows]
  if (!submit) {
    return jsonResponse({
      ticket: { ...ticket, signature: await sign(payload) },
      title: daily ? `Thử thách lớp ${body.grade}` : rows[0].title,
      questions: rows.map((q: any) => ({ id:q.id, type:q.question_type, prompt:publicPrompt(q.prompt,q) }))
    })
  }
  if (typeof ticket.signature !== 'string' || !/^[0-9a-f]{64}$/.test(ticket.signature) ||
    !await crypto.subtle.verify('HMAC',key,Uint8Array.from(ticket.signature.match(/../g)!, v=>parseInt(v,16)),encode(payload))) return invalid()
  const answers = body.answers
  if (!Array.isArray(answers) || answers.length !== rows.length) return invalid()
  for (const [i,q] of rows.entries()) {
    const v = answers[i]
    if (q.question_type === 'TRUE_FALSE') {
      if (!v || typeof v !== 'object' || !['a','b','c','d'].every(k=>typeof v[k] === 'boolean')) return invalid()
    } else if (typeof v !== 'string' || !v.trim() || v.length > 250 ||
      (q.question_type === 'MULTIPLE_CHOICE' && !/^[A-D]$/.test(v))) return invalid()
  }
  const graded = gradeExam(rows.map((q: any,i: number) => ({
    questionId:q.id, questionType:q.question_type, points:Number(q.points), mcAnswer:q.mc_answer,
    tfAnswers:q.tf_answers, saAnswer:q.sa_answer, saTolerance:Number(q.sa_tolerance || 0),
    givenAnswer:{ type:q.question_type, value:answers[i] }
  })))
  const feedback = graded.questionResults.map((r,i) => {
    const q = rows[i]
    return { id:q.id, correct:r.isCorrect, ...(q.show_solutions === true
      ? { answer:r.correctAnswerSummary, explanation:q.explanation } : {}) }
  })
  const summary = {
    id:ticket.id, date:dayVN(now), daily, score:graded.totalScore, maxScore:10,
    title:daily ? `Thử thách lớp ${body.grade}` : rows[0].title,
    questions:rows.map((q:any,i:number) => ({
      id:q.id, correct:feedback[i].correct, homeworkId:q.homework_id, lessonId:q.lesson_id,
      lesson:q.lesson, chapterId:q.chapter_id, classId:q.class_id, course:q.grade_block
    }))
  }
  let firstToday = false
  // Daily attempts share an achievement key, but every ticket is still single-use.
  if ((!actor || daily) && !await claim(ticket.id,true)) return errorResponse('Lượt này đã được chấm.',409)
  if (actor) {
    const { error } = await db.from('guest_practice_results').insert({
      id:ticket.id, actor, daily_date:params.p_day, summary
    })
    if (error && error.code !== '23505') throw error
    if (error && !daily) return errorResponse('Lượt này đã được chấm.',409)
    firstToday = daily && !error
  }
  await recordGuestEvent(db, 'practice', ticket.id, daily ? {} : { homeworkId: body.homeworkId })
  return jsonResponse({ ...summary, feedback, firstToday })
}
