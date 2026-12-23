// Bản câu hỏi gửi cho người chưa nộp bài. Chỉ giữ các trường cần để hiển thị đề:
// prompt lưu trong DB có thể kèm lời giải, đáp án hoặc JSON lồng nhau từ dữ liệu cũ.
type Json = Record<string, unknown>

const ITEM_FIELDS = ['id', 'key', 'text', 'content', 'prompt', 'imageUrl']
const MAX_NESTING = 5

const str = (value: unknown) => (typeof value === 'string' ? value : '')

function parseObject(value: unknown): Json | null {
  if (value && typeof value === 'object') return value as Json
  if (typeof value !== 'string' || !value.trim().startsWith('{')) return null
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null // Văn bản/LaTeX bắt đầu bằng "{", không phải JSON.
  }
}

const hasItems = (value: unknown) =>
  Array.isArray(value) ? value.length > 0 : !!value && typeof value === 'object' && Object.keys(value).length > 0

/** Phương án/mệnh đề: mảng chuỗi, mảng object hoặc map {A: '...'}; bỏ cờ đúng/sai đi kèm. */
function publicItems(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => {
      if (!item || typeof item !== 'object') return str(item)
      return Object.fromEntries(
        ITEM_FIELDS.filter((field) => typeof item[field] === 'string').map((field) => [field, item[field]])
      )
    })
  }
  if (!value || typeof value !== 'object') return null
  return Object.fromEntries(Object.entries(value).filter(([key, text]) => /^[a-d]$/i.test(key) && typeof text === 'string'))
}

function publicPayload(value: unknown): Json | null {
  let data = parseObject(value)
  if (!data) return null
  for (let depth = 0; depth < MAX_NESTING; depth++) {
    const inner: Json | null = parseObject(data.text)
    if (!inner) break
    data = {
      ...data,
      ...inner,
      text: inner.text ?? '',
      options: hasItems(inner.options) ? inner.options : data.options,
      statements: hasItems(inner.statements) ? inner.statements : data.statements,
      imageUrl: inner.imageUrl || data.imageUrl,
    }
  }
  return {
    isInteractive: data.isInteractive === true,
    // Vẫn còn JSON sau giới hạn lồng nhau thì bỏ, không gửi nguyên văn.
    text: parseObject(data.text) ? '' : str(data.text),
    imageUrl: str(data.imageUrl),
    partTitle: str(data.partTitle),
    options: publicItems(data.options) ?? [],
    statements: publicItems(data.statements) ?? [],
  }
}

export function toPublicQuestion(q: Json): Json {
  const prompt = publicPayload(q.prompt)
  const content = publicPayload(q.content)
  return {
    id: q.id,
    question_number: q.question_number,
    question_type: q.question_type,
    prompt: prompt ? JSON.stringify(prompt) : q.prompt,
    content: content ? content.text : q.content,
    options: publicItems(q.options),
    statements: publicItems(q.statements),
    part_title: q.part_title,
    points: q.points,
  }
}
