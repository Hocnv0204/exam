import test from 'node:test'
import assert from 'node:assert/strict'
import {
  parseZaloCommand,
  extractZaloTextEvent,
  formatVnDateTime,
  buildMissedReportText,
  buildHelpText,
  buildUnlinkedGuideText,
  formatLinkResultMessage,
} from '../functions/zalo-bot/logic.ts'

test('parseZaloCommand: nhận diện lệnh cơ bản không có @mention', () => {
  assert.deepEqual(parseZaloCommand('/start'), { name: 'start', args: '', code: null })
  assert.deepEqual(parseZaloCommand('  /help  '), { name: 'help', args: '', code: null })
  assert.deepEqual(parseZaloCommand('/kiemtra'), { name: 'kiemtra', args: '', code: null })
  assert.deepEqual(parseZaloCommand('/CHUABAI'), { name: 'chuabai', args: '', code: null })
  assert.deepEqual(parseZaloCommand('/huy'), { name: 'huy', args: '', code: null })
})

test('parseZaloCommand: nhận diện lệnh sau @mention trong nhóm', () => {
  assert.deepEqual(parseZaloCommand('@Bot Exam Edu /chuabai'), { name: 'chuabai', args: '', code: null })
  assert.deepEqual(parseZaloCommand('@ExamBot /kiemtra'), { name: 'kiemtra', args: '', code: null })
  // Lệnh giữa câu không được nhận (tránh vô tình /huy).
  assert.equal(parseZaloCommand('Nhờ @Bot /help nhé'), null)
  assert.equal(parseZaloCommand('nhắn /huy đi'), null)
})

test('parseZaloCommand: /link lấy mã 6 ký tự và chuyển in hoa', () => {
  assert.deepEqual(parseZaloCommand('/link ab12cd'), { name: 'link', args: 'AB12CD', code: 'AB12CD' })
  assert.deepEqual(parseZaloCommand('@Bot Exam /link x9y8z7'), { name: 'link', args: 'X9Y8Z7', code: 'X9Y8Z7' })
  assert.deepEqual(parseZaloCommand('@Bot /LINK a1B2c3 cảm ơn'), { name: 'link', args: 'A1B2C3', code: 'A1B2C3' })
  assert.deepEqual(parseZaloCommand('/link'), { name: 'link', args: '', code: null })
  assert.deepEqual(parseZaloCommand('/link 123'), { name: 'link', args: '123', code: null })
  assert.deepEqual(parseZaloCommand('/link abc1234'), { name: 'link', args: 'abc1234', code: null })
  assert.deepEqual(parseZaloCommand('/link ab_123'), { name: 'link', args: 'ab_123', code: null })
})

test('parseZaloCommand: bỏ qua tin không có lệnh và lệnh lạ', () => {
  assert.equal(parseZaloCommand('Chào cả lớp hôm nay học tốt nhé'), null)
  assert.equal(parseZaloCommand('https://example.com/start'), null)
  assert.equal(parseZaloCommand(''), null)
  assert.equal(parseZaloCommand(null), null)
  assert.equal(parseZaloCommand(undefined), null)
  assert.equal(parseZaloCommand('/unknown'), null)
  assert.equal(parseZaloCommand('/baitap'), null)
  assert.equal(parseZaloCommand('/helpful'), null)
  assert.equal(parseZaloCommand('@Bot /start2'), null)
})

test('extractZaloTextEvent: hỗ trợ payload bọc result, không bọc result và thiếu event_name', () => {
  const wrapped = extractZaloTextEvent({
    ok: true,
    result: {
      event_name: 'message.text.received',
      message: {
        message_id: 'm-1',
        chat: { id: 'chat-group-1', chat_type: 'GROUP', title: 'Lớp 10A1' },
        from: { id: 'u-1', display_name: 'Thầy An' },
        text: '@Bot /chuabai',
      },
    },
  })
  assert.deepEqual(wrapped, {
    eventName: 'message.text.received',
    chatId: 'chat-group-1',
    chatType: 'GROUP',
    chatTitle: 'Lớp 10A1',
    fromId: 'u-1',
    fromName: 'Thầy An',
    text: '@Bot /chuabai',
    messageId: 'm-1',
  })

  const unwrappedNoEvent = extractZaloTextEvent({
    message: {
      chat: { id: 999, chat_type: 'PRIVATE', display_name: 'Cá nhân' },
      from: { id: 'u-2', display_name: 'Minh' },
      text: '/start',
    },
  })
  assert.equal(unwrappedNoEvent?.chatId, '999')
  assert.equal(unwrappedNoEvent?.chatTitle, 'Cá nhân')
  assert.equal(unwrappedNoEvent?.eventName, null)

  const noTitle = extractZaloTextEvent({
    event_name: 'message.text.received',
    message: { chat: { id: 'c2' }, text: '/help' },
  })
  assert.equal(noTitle?.chatTitle, null)

  assert.equal(
    extractZaloTextEvent({
      ok: true,
      result: {
        event_name: 'message.image.received',
        message: { chat: { id: 'c1' }, text: '/start' },
      },
    }),
    null,
  )
  assert.equal(
    extractZaloTextEvent({
      result: { event_name: 'message.text.received', message: { chat: { id: 'c1' } } },
    }),
    null,
  )
})

test('formatVnDateTime: hiển thị đúng múi giờ Asia/Ho_Chi_Minh', () => {
  // 2026-12-07T17:30:00Z = 00:30 ngày 08/12/2026 theo giờ Việt Nam (UTC+7)
  assert.equal(formatVnDateTime('2026-12-07T17:30:00.000Z'), '08/12/2026 00:30')
})

test('buildMissedReportText: không có bài tập trong 7 ngày', () => {
  const now = new Date('2026-12-07T12:00:00.000Z')
  const msg = buildMissedReportText(
    '10A1',
    [
      { id: 'hw-old', title: 'Bài cũ', deadline: '2026-11-20T12:00:00.000Z', is_published: true },
      { id: 'hw-draft', title: 'Bài nháp', deadline: '2026-12-08T12:00:00.000Z', is_published: false },
    ],
    [{ student_id: 's1', status: 'ACTIVE', profiles: { id: 's1', full_name: 'An', role: 'STUDENT' } }],
    [],
    now,
  )
  assert.match(msg, /BÁO CÁO NỘP BÀI — 10A1/)
  assert.match(msg, /Không có bài tập nào có hạn trong 7 ngày gần đây/)
  assert.doesNotMatch(msg, /<\/?[a-z]+>/i)
})

test('buildMissedReportText: tôn trọng homework_targets, bỏ PAUSED và non-STUDENT, phân biệt nộp muộn', () => {
  const now = new Date('2026-12-07T10:00:00.000Z') // 17:00 07/12/2026 VN

  const students = [
    { student_id: 's1', status: 'ACTIVE', profiles: { id: 's1', full_name: 'Nguyễn An', role: 'STUDENT' } },
    { student_id: 's2', status: 'ACTIVE', profiles: { id: 's2', full_name: 'Trần Bình', role: 'STUDENT' } },
    { student_id: 's3', status: 'ACTIVE', profiles: { id: 's3', full_name: 'Lê Chi', role: 'STUDENT' } },
    { student_id: 's4', status: 'PAUSED', profiles: { id: 's4', full_name: 'Phạm Nghỉ', role: 'STUDENT' } },
    { student_id: 'adm', status: 'ACTIVE', profiles: { id: 'adm', full_name: 'Admin Lớp', role: 'ADMIN' } },
  ]

  const homeworks = [
    {
      id: 'hw-all',
      title: 'Đề ôn số 1',
      type: 'EXAM',
      max_score: 10,
      is_published: true,
      deadline: '2026-12-07T17:30:00.000Z', // 08/12/2026 00:30 VN
      homework_targets: [],
    },
    {
      id: 'hw-target',
      title: 'Bài bổ trợ riêng',
      type: 'HOMEWORK',
      max_score: 10,
      is_published: true,
      deadline: '2026-12-06T12:00:00.000Z', // 06/12/2026 19:00 VN
      homework_targets: [{ student_id: 's1' }, { student_id: 's4' }], // s4 PAUSED -> chỉ tính s1
    },
  ]

  const submissions = [
    // hw-all: s1 đúng hạn, s2 nộp muộn (submitted_at > deadline), s3 chưa nộp
    {
      homework_id: 'hw-all',
      student_id: 's1',
      status: 'SUBMITTED',
      is_late: false,
      submitted_at: '2026-12-07T16:00:00.000Z',
      total_score: 9.5,
    },
    {
      homework_id: 'hw-all',
      student_id: 's2',
      status: 'SUBMITTED',
      is_late: false, // vẫn tính muộn vì submitted_at > deadline
      submitted_at: '2026-12-07T18:00:00.000Z',
      total_score: 7,
    },
    // hw-target: s1 nộp đúng hạn -> 100% (1/1)
    {
      homework_id: 'hw-target',
      student_id: 's1',
      status: 'SUBMITTED',
      is_late: false,
      submitted_at: '2026-12-06T11:00:00.000Z',
      total_score: 10,
    },
  ]

  const report = buildMissedReportText('12A1', homeworks, students, submissions, now)

  // Không chứa HTML tag
  assert.doesNotMatch(report, /<\/?[a-z]+>/i)

  // Sĩ số chỉ tính 3 học sinh ACTIVE có role STUDENT (bỏ PAUSED & ADMIN)
  assert.match(report, /Sĩ số: 3\b/)
  assert.doesNotMatch(report, /Phạm Nghỉ/)
  assert.doesNotMatch(report, /Admin Lớp/)

  // hw-target có hạn sớm hơn (06/12) nên đứng trước (mục 1), hoàn thành 100% (1/1)
  assert.match(report, /1\. Bài bổ trợ riêng/)
  assert.match(report, /Hạn: 06\/12\/2026 19:00/)
  assert.match(report, /100% nộp đúng hạn \(1\/1\)/)

  // hw-all đứng thứ 2 (08/12 00:30 VN): 2/3 đã nộp, Nguyễn An đúng hạn, Lê Chi chưa nộp, Trần Bình nộp muộn
  assert.match(report, /2\. Đề ôn số 1/)
  assert.match(report, /Hạn: 08\/12\/2026 00:30/)
  assert.match(report, /Đã nộp: 2\/3/)
  assert.match(report, /Đúng hạn \(1\): Nguyễn An \(9\.5\/10\)/)
  assert.match(report, /Chưa nộp \(1\): Lê Chi/)
  assert.match(report, /Nộp muộn \(1\): Trần Bình \(7\/10\)/)

  // Tổng kết 1/2 bài hoàn thành 100%
  assert.match(report, /Hoàn thành 100%: 1\/2 bài/)
})

test('helpers: thông điệp /link, /help và nhóm chưa liên kết', () => {
  assert.match(formatLinkResultMessage('OK', '10A2'), /✅ Đã liên kết nhóm với lớp 10A2/)
  assert.match(formatLinkResultMessage('INVALID'), /không hợp lệ/i)
  assert.match(formatLinkResultMessage('EXPIRED'), /hết hạn/i)
  assert.match(formatLinkResultMessage('USED'), /đã được sử dụng/i)
  assert.match(buildHelpText(), /Cài đặt lớp → Bot Zalo → Tạo mã/)
  assert.match(buildHelpText(), /\/link MÃ/)
  assert.match(buildUnlinkedGuideText(), /Cài đặt lớp → Bot Zalo → Tạo mã/)
})

test('Lệnh nhắc thủ công + quyền người quản lý', async () => {
  const { parseZaloCommand, isGroupAdmin, buildNotAdminText, buildHelpText } = await import('../functions/zalo-bot/logic.ts')
  assert.equal(parseZaloCommand('/nhacbai').name, 'nhacbai')
  assert.equal(parseZaloCommand('@Bot Exam Edu /nhaclich').name, 'nhaclich')
  assert.equal(parseZaloCommand('ai /nhacbai giúp'), null)
  assert.equal(isGroupAdmin({ admin_zalo_user_id: 'u1' }, 'u1'), true)
  assert.equal(isGroupAdmin({ admin_zalo_user_id: 'u1' }, 'u2'), false)
  assert.equal(isGroupAdmin({ admin_zalo_user_id: null }, 'u1'), false)
  assert.equal(isGroupAdmin({ admin_zalo_user_id: 'u1' }, null), false)
  assert.match(buildNotAdminText(true), /Chỉ người đã liên kết/)
  assert.match(buildNotAdminText(false), /gõ \/link MÃ/)
  assert.match(buildHelpText(), /\/nhacbai[\s\S]*\/nhaclich[\s\S]*\/huy/)
})
