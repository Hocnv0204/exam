import test from 'node:test'
import assert from 'node:assert/strict'
import {
  LINK_CODE_ALPHABET,
  LINK_CODE_LENGTH,
  generateLinkCode,
  validateScheduleSlots,
  validateSettingsPatch,
  mapConfig,
  mapSlot,
  isUuid,
} from '../functions/class-zalo/logic.ts'

test('isUuid validates UUID format', () => {
  assert.equal(isUuid('11111111-2222-4333-8444-555555555555'), true)
  assert.equal(isUuid('not-a-uuid'), false)
  assert.equal(isUuid(null), false)
})

test('generateLinkCode produces 6-char codes from allowed alphabet', () => {
  const allowed = new Set(LINK_CODE_ALPHABET.split(''))
  assert.equal(LINK_CODE_ALPHABET, 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789')

  for (let i = 0; i < 50; i += 1) {
    const code = generateLinkCode()
    assert.equal(code.length, LINK_CODE_LENGTH)
    for (const ch of code) {
      assert.equal(allowed.has(ch), true, `Unexpected character: ${ch}`)
      assert.equal('01IO'.includes(ch), false, `Ambiguous character: ${ch}`)
    }
  }
})

test('generateLinkCode uses provided randomBytes deterministically', () => {
  const code = generateLinkCode((buf) => {
    for (let i = 0; i < buf.length; i += 1) {
      buf[i] = i
    }
    return buf
  })
  assert.equal(code, LINK_CODE_ALPHABET.slice(0, 6))
})

test('validateScheduleSlots normalizes valid slots and allows empty list', () => {
  const emptyRes = validateScheduleSlots([])
  assert.deepEqual(emptyRes, { ok: true, slots: [] })

  const res = validateScheduleSlots([
    { weekday: 2, startTime: ' 18:00 ', endTime: '19:30', note: '  Phòng A1  ' },
    { weekday: 5, startTime: '08:05', endTime: '', note: '   ' },
    { weekday: 7, startTime: '00:00', endTime: '23:59', note: null },
  ])

  assert.equal(res.ok, true)
  if (res.ok) {
    assert.deepEqual(res.slots, [
      { weekday: 2, startTime: '18:00', endTime: '19:30', note: 'Phòng A1' },
      { weekday: 5, startTime: '08:05', endTime: null, note: null },
      { weekday: 7, startTime: '00:00', endTime: '23:59', note: null },
    ])
  }
})

test('validateScheduleSlots rejects invalid inputs', () => {
  assert.equal(validateScheduleSlots(null).ok, false)
  assert.equal(validateScheduleSlots('invalid').ok, false)

  // > 14 slots
  const tooMany = Array.from({ length: 15 }, (_, idx) => ({
    weekday: (idx % 7) + 1,
    startTime: `${String(idx).padStart(2, '0')}:00`,
  }))
  assert.equal(validateScheduleSlots(tooMany).ok, false)

  // Invalid weekday
  assert.equal(validateScheduleSlots([{ weekday: 0, startTime: '08:00' }]).ok, false)
  assert.equal(validateScheduleSlots([{ weekday: 8, startTime: '08:00' }]).ok, false)
  assert.equal(validateScheduleSlots([{ weekday: 1.5, startTime: '08:00' }]).ok, false)
  assert.equal(validateScheduleSlots([{ weekday: '2', startTime: '08:00' }]).ok, false)

  // Invalid startTime
  assert.equal(validateScheduleSlots([{ weekday: 1, startTime: '24:00' }]).ok, false)
  assert.equal(validateScheduleSlots([{ weekday: 1, startTime: '8:00' }]).ok, false)
  assert.equal(validateScheduleSlots([{ weekday: 1, startTime: '12:60' }]).ok, false)

  // Invalid endTime or endTime <= startTime
  assert.equal(validateScheduleSlots([{ weekday: 1, startTime: '10:00', endTime: '10:00' }]).ok, false)
  assert.equal(validateScheduleSlots([{ weekday: 1, startTime: '10:00', endTime: '09:30' }]).ok, false)
  assert.equal(validateScheduleSlots([{ weekday: 1, startTime: '10:00', endTime: '25:00' }]).ok, false)

  // Note > 200 chars
  assert.equal(
    validateScheduleSlots([{ weekday: 1, startTime: '10:00', note: 'a'.repeat(201) }]).ok,
    false,
  )

  // Duplicate (weekday, startTime)
  assert.equal(
    validateScheduleSlots([
      { weekday: 3, startTime: '18:00' },
      { weekday: 3, startTime: '18:00', endTime: '19:00' },
    ]).ok,
    false,
  )
})

test('validateSettingsPatch accepts 1..3 boolean flags and rejects invalid payloads', () => {
  assert.deepEqual(
    validateSettingsPatch({
      classId: '11111111-2222-4333-8444-555555555555',
      isEnabled: false,
      remindHomework: true,
    }),
    {
      ok: true,
      patch: { isEnabled: false, remindHomework: true },
    },
  )

  assert.deepEqual(
    validateSettingsPatch({
      isEnabled: true,
      remindHomework: false,
      remindSchedule: true,
    }),
    {
      ok: true,
      patch: {
        isEnabled: true,
        remindHomework: false,
        remindSchedule: true,
      },
    },
  )

  // Missing flags
  assert.equal(validateSettingsPatch({}).ok, false)
  assert.equal(validateSettingsPatch({ classId: '11111111-2222-4333-8444-555555555555' }).ok, false)

  // Non-boolean value
  assert.equal(validateSettingsPatch({ isEnabled: 'true' }).ok, false)
  assert.equal(validateSettingsPatch({ remindHomework: 1 }).ok, false)
  assert.equal(validateSettingsPatch({ remindSchedule: null }).ok, false)

  // Unknown / removed legacy fields
  assert.equal(validateSettingsPatch({ isEnabled: true, extra: true }).ok, false)
  assert.equal(validateSettingsPatch({ chatId: '123', isEnabled: true }).ok, false)
  assert.equal(validateSettingsPatch({ remindEve: true }).ok, false)
  assert.equal(validateSettingsPatch({ remindDay: true }).ok, false)
  assert.equal(validateSettingsPatch({ remind2h: true }).ok, false)
})

test('mapConfig maps fields to camelCase without exposing chat_id', () => {
  assert.equal(mapConfig(null), null)
  assert.equal(mapConfig(undefined), null)

  const dto = mapConfig({
    id: 'row-id',
    class_id: 'class-id',
    chat_id: 'secret-chat-id-123',
    chat_title: 'Lớp Toán 10A',
    is_enabled: true,
    remind_homework: true,
    remind_schedule: false,
    last_error: 'Zalo 403',
    last_error_at: '2026-12-07T10:00:00Z',
    updated_at: '2026-12-07T10:05:00Z',
  })

  assert.deepEqual(dto, {
    chatTitle: 'Lớp Toán 10A',
    isEnabled: true,
    remindHomework: true,
    remindSchedule: false,
    lastError: 'Zalo 403',
    lastErrorAt: '2026-12-07T10:00:00Z',
    updatedAt: '2026-12-07T10:05:00Z',
    notifyNewHomework: true,
    notifyMeetCreated: true,
    bot: null,
  })
  assert.equal('chat_id' in dto, false)
  assert.equal('chatId' in dto, false)
})

test('mapSlot slices HH:MM from Postgres TIME strings', () => {
  assert.deepEqual(
    mapSlot({
      id: 'slot-1',
      weekday: 2,
      start_time: '18:30:00',
      end_time: '20:00:00',
      note: 'Online',
    }),
    {
      id: 'slot-1',
      weekday: 2,
      startTime: '18:30',
      endTime: '20:00',
      note: 'Online',
    },
  )

  assert.deepEqual(
    mapSlot({
      id: 'slot-2',
      weekday: 7,
      start_time: '09:00:00',
      end_time: null,
      note: null,
    }),
    {
      id: 'slot-2',
      weekday: 7,
      startTime: '09:00',
      endTime: null,
      note: null,
    },
  )
})

test('mapConfig.bot: chỉ id/tên/trạng thái, không lộ secret; bot bị xoá → null', async () => {
  const { mapConfig, mapConfigBot } = await import('../functions/class-zalo/logic.ts')
  const bot = mapConfigBot({ id: 'b1', display_name: 'Bot 2', account_name: 'bot.x', is_active: true, token_secret_id: 's', webhook_secret_id: 'w' })
  assert.deepEqual(bot, { id: 'b1', displayName: 'Bot 2', accountName: 'bot.x', isActive: true })
  assert.deepEqual(mapConfigBot([{ id: 'b2', display_name: null, account_name: null, is_active: false }]), { id: 'b2', displayName: null, accountName: null, isActive: false })
  assert.equal(mapConfigBot(null), null)
  assert.equal(mapConfig({ is_enabled: true, zalo_bots: null }).bot, null)
  assert.ok(!JSON.stringify(mapConfig({ is_enabled: true, chat_id: 'g', zalo_bots: { id: 'b', token_secret_id: 's' } })).includes('secret'))
})

test('notifyNewHomework: nhận trong patch, mặc định true khi thiếu cột', async () => {
  const { validateSettingsPatch, mapConfig } = await import('../functions/class-zalo/logic.ts')
  const r = validateSettingsPatch({ notifyNewHomework: false })
  assert.equal(r.ok, true)
  assert.equal(r.patch.notifyNewHomework, false)
  assert.equal(validateSettingsPatch({ notifyNewHomework: 'no' }).ok, false)
  assert.equal(mapConfig({ is_enabled: true }).notifyNewHomework, true)
  assert.equal(mapConfig({ is_enabled: true, notify_new_homework: false }).notifyNewHomework, false)
  assert.equal(validateSettingsPatch({ notifyMeetCreated: false }).patch.notifyMeetCreated, false)
  assert.equal(validateSettingsPatch({ notifyMeetCreated: 'false' }).ok, false)
  assert.equal(mapConfig({ is_enabled: true, notify_meet_created: false }).notifyMeetCreated, false)
})
