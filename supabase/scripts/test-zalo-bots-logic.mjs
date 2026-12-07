import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ZALO_BOT_MAX_GROUPS,
  generateWebhookSecret,
  mapBot,
  countGroupsByBot,
  validateAddBotBody,
  validateSetActiveBody,
  validateBotIdBody,
  validateDeleteQuery,
  parseZaloGetMe,
} from '../functions/zalo-bots/logic.ts'

test('generateWebhookSecret creates 64 lowercase hex chars (32 bytes)', () => {
  const s1 = generateWebhookSecret()
  const s2 = generateWebhookSecret()
  assert.match(s1, /^[0-9a-f]{64}$/)
  assert.match(s2, /^[0-9a-f]{64}$/)
  assert.notEqual(s1, s2)

  const deterministic = generateWebhookSecret((buf) => {
    for (let i = 0; i < buf.length; i += 1) {
      buf[i] = i === 0 ? 0x00 : i === 1 ? 0x0f : 0xff
    }
    return buf
  })
  assert.equal(deterministic, '000f' + 'ff'.repeat(30))
  assert.equal(deterministic.length, 64)
})

test('mapBot maps to camelCase and never exposes token_secret_id or webhook_secret_id', () => {
  const secretTokenId = 'aaaa1111-2222-4333-8444-555555555555'
  const secretWebhookId = 'bbbb1111-2222-4333-8444-666666666666'
  const dto = mapBot({
    id: 'bot-uuid-1',
    zalo_bot_id: '123456789',
    display_name: 'Bot Exam Edu',
    account_name: 'exam_edu_bot',
    token_secret_id: secretTokenId,
    webhook_secret_id: secretWebhookId,
    token: '123456:secret-token-should-not-leak',
    webhook_secret: 'raw-webhook-secret-should-not-leak',
    created_by: 'admin-user-id',
    is_active: true,
    last_error: 'Zalo setWebhook failed (500)',
    last_error_at: '2026-12-07T10:00:00Z',
    created_at: '2026-12-07T09:00:00Z',
  }, 2)

  assert.deepEqual(dto, {
    id: 'bot-uuid-1',
    zaloBotId: '123456789',
    displayName: 'Bot Exam Edu',
    accountName: 'exam_edu_bot',
    isActive: true,
    groupCount: 2,
    lastError: 'Zalo setWebhook failed (500)',
    lastErrorAt: '2026-12-07T10:00:00Z',
    createdAt: '2026-12-07T09:00:00Z',
  })

  for (const forbiddenKey of [
    'token_secret_id',
    'webhook_secret_id',
    'tokenSecretId',
    'webhookSecretId',
    'token',
    'webhook_secret',
    'webhookSecret',
    'created_by',
  ]) {
    assert.equal(forbiddenKey in dto, false, `Must not expose ${forbiddenKey}`)
  }

  const serialized = JSON.stringify(dto)
  assert.equal(serialized.includes(secretTokenId), false)
  assert.equal(serialized.includes(secretWebhookId), false)
  assert.equal(serialized.includes('secret-token-should-not-leak'), false)
  assert.equal(serialized.includes('raw-webhook-secret-should-not-leak'), false)

  const minimal = mapBot({ id: 'bot-uuid-2', zalo_bot_id: '999', is_active: false }, -3)
  assert.equal(minimal.displayName, null)
  assert.equal(minimal.accountName, null)
  assert.equal(minimal.isActive, false)
  assert.equal(minimal.groupCount, 0)
  assert.equal(minimal.lastError, null)
  assert.equal(minimal.lastErrorAt, null)
  assert.equal(minimal.createdAt, null)
})

test('countGroupsByBot counts distinct chat_id per bot_id', () => {
  assert.equal(ZALO_BOT_MAX_GROUPS, 3)

  const empty = countGroupsByBot(null)
  assert.equal(empty.size, 0)

  const counts = countGroupsByBot([
    { bot_id: 'bot-1', chat_id: 'chat-A' },
    { bot_id: 'bot-1', chat_id: 'chat-A' }, // 2 lớp dùng chung 1 nhóm → chỉ tính 1 nhóm
    { bot_id: 'bot-1', chat_id: 'chat-B' },
    { bot_id: 'bot-2', chat_id: 'chat-C' },
    { bot_id: 'bot-2', chat_id: 'chat-D' },
    { bot_id: 'bot-2', chat_id: 'chat-E' },
    { bot_id: null, chat_id: 'chat-X' },
    { bot_id: 'bot-3', chat_id: null },
    { bot_id: 'bot-3', chat_id: '   ' },
  ])

  assert.equal(counts.get('bot-1'), 2)
  assert.equal(counts.get('bot-2'), 3)
  assert.equal(counts.get('bot-3'), undefined)
})

test('validateAddBotBody validates and trims Zalo bot token', () => {
  const ok = validateAddBotBody({ token: '  12345678:AbCdEfGhIjKlMnOpQrStUvWxYz_12345  ' })
  assert.deepEqual(ok, {
    ok: true,
    data: { token: '12345678:AbCdEfGhIjKlMnOpQrStUvWxYz_12345' },
  })

  assert.equal(validateAddBotBody(null).ok, false)
  assert.equal(validateAddBotBody([]).ok, false)
  assert.equal(validateAddBotBody({}).ok, false)
  assert.equal(validateAddBotBody({ token: 12345 }).ok, false)
  assert.equal(validateAddBotBody({ token: '   ' }).ok, false)
  assert.equal(validateAddBotBody({ token: 'not-a-valid-token' }).ok, false)
  assert.equal(validateAddBotBody({ token: '123:short' }).ok, false)
})

test('validateSetActiveBody validates botId UUID and boolean isActive', () => {
  const botId = '11111111-2222-4333-8444-555555555555'
  assert.deepEqual(validateSetActiveBody({ botId, isActive: false }), {
    ok: true,
    data: { botId, isActive: false },
  })
  assert.deepEqual(validateSetActiveBody({ botId, isActive: true }), {
    ok: true,
    data: { botId, isActive: true },
  })

  assert.equal(validateSetActiveBody(null).ok, false)
  assert.equal(validateSetActiveBody({ botId: 'bad-uuid', isActive: true }).ok, false)
  assert.equal(validateSetActiveBody({ botId, isActive: 'true' }).ok, false)
  assert.equal(validateSetActiveBody({ botId, isActive: 1 }).ok, false)
  assert.equal(validateSetActiveBody({ botId }).ok, false)
})

test('validateBotIdBody and validateDeleteQuery validate inputs', () => {
  const botId = '11111111-2222-4333-8444-555555555555'
  assert.deepEqual(validateBotIdBody({ botId }), { ok: true, data: { botId } })
  assert.equal(validateBotIdBody({ botId: 'invalid' }).ok, false)
  assert.equal(validateBotIdBody([]).ok, false)

  assert.deepEqual(validateDeleteQuery(botId, null), { ok: true, data: { botId, force: false } })
  assert.deepEqual(validateDeleteQuery(botId, ''), { ok: true, data: { botId, force: false } })
  assert.deepEqual(validateDeleteQuery(botId, 'false'), { ok: true, data: { botId, force: false } })
  assert.deepEqual(validateDeleteQuery(botId, 'true'), { ok: true, data: { botId, force: true } })

  assert.equal(validateDeleteQuery('not-uuid', 'false').ok, false)
  assert.equal(validateDeleteQuery(botId, 'yes').ok, false)
  assert.equal(validateDeleteQuery(botId, '1').ok, false)
})

test('parseZaloGetMe parses { id, account_name, display_name }', () => {
  assert.deepEqual(
    parseZaloGetMe({
      id: '987654321',
      account_name: ' bot_exam ',
      display_name: ' Bot Exam Edu ',
    }),
    {
      zaloBotId: '987654321',
      displayName: 'Bot Exam Edu',
      accountName: 'bot_exam',
    },
  )

  assert.deepEqual(
    parseZaloGetMe({
      id: 456789,
      account_name: '   ',
      display_name: null,
    }),
    {
      zaloBotId: '456789',
      displayName: null,
      accountName: null,
    },
  )

  assert.equal(parseZaloGetMe(null), null)
  assert.equal(parseZaloGetMe({}), null)
  assert.equal(parseZaloGetMe({ id: '   ' }), null)
  assert.equal(parseZaloGetMe({ id: 'x'.repeat(65) }), null)
})
