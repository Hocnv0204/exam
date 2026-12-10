// Module gọi Google Meet REST API & quản lý OAuth token theo từng tài khoản Google.
// - Đọc refresh_token mã hoá từ Supabase Vault qua RPC fn_google_account_token
// - Cache access_token theo accountId trong isolate (~1h)
// - Đánh dấu NEEDS_RECONNECT khi refresh lỗi invalid_grant
// - Wrap fetch tới https://meet.googleapis.com/v2/...

import {
  AccountTokenCache,
  GoogleAuthError,
  isInvalidGrantError,
} from './google-logic.ts'

export * from './google-logic.ts'

const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const MEET_API_BASE = 'https://meet.googleapis.com'

export interface GoogleOAuthClientEnv {
  clientId: string
  clientSecret: string
}

export function getGoogleOAuthClientEnv(): GoogleOAuthClientEnv {
  const clientId = Deno.env.get('GOOGLE_CLIENT_ID') || ''
  const clientSecret = Deno.env.get('GOOGLE_CLIENT_SECRET') || ''
  if (!clientId || !clientSecret) {
    throw new GoogleAuthError(
      'GOOGLE_AUTH_FAILED',
      'Thiếu cấu hình GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET.',
    )
  }
  return { clientId, clientSecret }
}

const tokenCache = new AccountTokenCache()

export function clearCachedAccessToken(accountId: string): void {
  tokenCache.delete(accountId)
}

export async function exchangeRefreshToken(
  refreshToken: string,
  clientId?: string,
  clientSecret?: string,
): Promise<{ accessToken: string; expiresIn: number; scope?: string; rawErrorStatus?: number; rawErrorBody?: string }> {
  const env = clientId && clientSecret ? { clientId, clientSecret } : getGoogleOAuthClientEnv()
  const res = await fetch(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.clientId,
      client_secret: env.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }).toString(),
  })
  if (!res.ok) {
    const text = await res.text()
    const err = new Error(`Google OAuth refresh failed (${res.status})`) as Error & {
      status?: number
      bodyText?: string
    }
    err.status = res.status
    err.bodyText = text
    throw err
  }
  const body = (await res.json()) as {
    access_token?: string
    expires_in?: number
    scope?: string
  }
  if (!body.access_token) {
    throw new Error('Google OAuth refresh returned no access_token')
  }
  return {
    accessToken: body.access_token,
    expiresIn: body.expires_in || 3600,
    scope: body.scope,
  }
}

export async function getDefaultAccount(
  svc: any,
): Promise<{ id: string; email: string }> {
  const { data, error } = await svc
    .from('google_accounts')
    .select('id, email, status')
    .eq('is_default', true)
    .maybeSingle()

  if (error) {
    throw new GoogleAuthError('GOOGLE_AUTH_FAILED', `Không thể đọc tài khoản Google mặc định: ${error.message}`)
  }
  if (!data) {
    throw new GoogleAuthError('NO_GOOGLE_ACCOUNT', 'Chưa kết nối tài khoản Google')
  }
  if (data.status !== 'ACTIVE') {
    throw new GoogleAuthError(
      'GOOGLE_RECONNECT_REQUIRED',
      `Tài khoản ${data.email} cần kết nối lại`,
      { accountId: data.id, email: data.email },
    )
  }
  return { id: data.id, email: data.email }
}

export async function getAccessTokenForAccount(
  svc: any,
  accountId: string,
): Promise<string> {
  if (!accountId) {
    throw new GoogleAuthError('NO_GOOGLE_ACCOUNT', 'Chưa gán tài khoản Google')
  }

  const cached = tokenCache.get(accountId)
  if (cached) return cached

  const { data, error } = await svc.rpc('fn_google_account_token', { p_id: accountId })
  if (error) {
    throw new GoogleAuthError('GOOGLE_AUTH_FAILED', `Không thể đọc token tài khoản Google: ${error.message}`, {
      accountId,
    })
  }
  const row = (Array.isArray(data) ? data[0] : data) as
    | { refresh_token?: string; status?: string; email?: string }
    | null
  if (!row || !row.refresh_token) {
    throw new GoogleAuthError('NO_GOOGLE_ACCOUNT', 'Không tìm thấy tài khoản Google', { accountId })
  }
  if (row.status !== 'ACTIVE') {
    throw new GoogleAuthError(
      'GOOGLE_RECONNECT_REQUIRED',
      `Tài khoản ${row.email || ''} cần kết nối lại`.trim(),
      { accountId, email: row.email },
    )
  }

  try {
    const refreshed = await exchangeRefreshToken(row.refresh_token)
    tokenCache.set(accountId, refreshed.accessToken, refreshed.expiresIn)
    return refreshed.accessToken
  } catch (err: unknown) {
    const e = err as Error & { status?: number; bodyText?: string }
    if (e.status && isInvalidGrantError(e.status, e.bodyText || '')) {
      tokenCache.delete(accountId)
      const errMsg = 'Token Google đã hết hạn hoặc bị thu hồi (invalid_grant)'
      await svc
        .from('google_accounts')
        .update({
          status: 'NEEDS_RECONNECT',
          last_error: errMsg.slice(0, 300),
          last_error_at: new Date().toISOString(),
        })
        .eq('id', accountId)

      throw new GoogleAuthError(
        'GOOGLE_RECONNECT_REQUIRED',
        `Tài khoản ${row.email || ''} cần kết nối lại`.trim(),
        { accountId, email: row.email },
      )
    }
    throw new GoogleAuthError(
      'GOOGLE_AUTH_FAILED',
      `Làm mới token Google thất bại (${e.status || 'network'})`,
      { accountId, email: row.email },
    )
  }
}

export async function meetApiFetch(
  path: string,
  accessToken: string,
  init: RequestInit = {},
): Promise<unknown> {
  const res = await fetch(`${MEET_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Meet API ${path} failed (${res.status}): ${text}`)
  }
  if (res.status === 204) return null
  return await res.json()
}

interface PagedListResponse {
  nextPageToken?: string
  [key: string]: unknown
}

// GET một list endpoint và tự động gộp mọi trang qua pageToken.
async function fetchAllPages<T>(
  buildPath: (pageToken?: string) => string,
  accessToken: string,
  itemsKey: string,
): Promise<T[]> {
  const all: T[] = []
  let pageToken: string | undefined = undefined
  for (let page = 0; page < 20; page++) {
    const data = (await meetApiFetch(buildPath(pageToken), accessToken)) as PagedListResponse
    const items = (data?.[itemsKey] as T[] | undefined) || []
    all.push(...items)
    pageToken = data?.nextPageToken
    if (!pageToken) break
  }
  return all
}

export interface ConferenceRecord {
  name: string // "conferenceRecords/xxxx"
  space?: { name?: string }
  startTime?: string
  endTime?: string
  expireTime?: string
}

export interface MeetRecording {
  name: string // "conferenceRecords/xxxx/recordings/yyyy" (khóa upsert)
  state: string // ENDED | FILE_GENERATED | ...
  startTime?: string
  endTime?: string
  driveDestination?: {
    file?: string
    folder?: string
    exportUri?: string
  }
}

// Lọc conference records theo space: GET /v2/conferenceRecords?filter=space.name="spaces/xxxx"
export async function listConferenceRecordsForSpace(
  spaceName: string,
  accessToken: string,
): Promise<ConferenceRecord[]> {
  const filter = `space.name="${spaceName}"`
  return await fetchAllPages<ConferenceRecord>(
    (pageToken) => {
      const params = new URLSearchParams({ filter, pageSize: '50' })
      if (pageToken) params.set('pageToken', pageToken)
      return `/v2/conferenceRecords?${params.toString()}`
    },
    accessToken,
    'conferenceRecords',
  )
}

export async function listRecordings(
  conferenceRecordName: string,
  accessToken: string,
): Promise<MeetRecording[]> {
  return await fetchAllPages<MeetRecording>(
    (pageToken) => {
      const params = new URLSearchParams({ pageSize: '50' })
      if (pageToken) params.set('pageToken', pageToken)
      return `/v2/${conferenceRecordName}/recordings?${params.toString()}`
    },
    accessToken,
    'recordings',
  )
}
