// Re-export logic .ts cho test Node (Node 24 import .ts trực tiếp). shared/zalo.ts dùng Deno.env khi gọi hàm, nên stub tối thiểu.
import assert from 'node:assert/strict'
globalThis.Deno ??= { env: { get: () => undefined } }
export * from '../functions/zalo-reminders/logic.ts'
const { splitZaloText } = await import('../shared/zalo.ts')

export function splitCheck() {
  const lines = Array.from({ length: 300 }, (_, i) => `dòng ${i} ${'x'.repeat(20)}`).join('\n')
  const parts = splitZaloText(lines, 500)
  assert.ok(parts.length > 1)
  for (const p of parts) assert.ok(Array.from(p).length <= 500)
  assert.equal(parts.join('\n'), lines)
  assert.deepEqual(splitZaloText('   '), [])
  const long = 'a'.repeat(1200)
  assert.deepEqual(splitZaloText(long, 500).map((p) => p.length), [500, 500, 200])
}
