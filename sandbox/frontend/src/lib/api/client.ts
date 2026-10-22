/**
 * The single HTTP client. Every request in the app goes through it.
 *
 * Three things happen here and nowhere else: the bearer token is attached, a
 * 401 clears the session, and every failure becomes an `ApiError`. A screen
 * that builds its own `axios.create()` (or calls `fetch`) skips all three, so
 * `check-frontend-api-layer` forbids it.
 *
 * `api.stream` is the one verb axios cannot serve: XHR hands over a response
 * only when it is complete, so a server-sent stream would arrive as one lump
 * after the last event. It is `fetch` with the same token and the same error
 * mapping - the reason the ban is on raw `fetch` in a screen, not on `fetch`
 * here.
 */

import axios from 'axios'
import type { AxiosRequestConfig, InternalAxiosRequestConfig } from 'axios'
import { API_BASE_URL, API_TIMEOUT_MS } from '@/config'
import type { ApiErrorBody } from '@/types/api'
import { ApiError, NETWORK_ERROR_CODE, toApiError } from '@/lib/api/errors'
import { emitSessionExpired, getAccessToken, setAccessToken } from '@/lib/api/token'

/**
 * 401s that mean what they say, not an expired session: login is bad
 * credentials, refresh is the session ending (retrying it with itself would
 * recurse), logout is already-out.
 */
const AUTH_PATHS = ['/auth/login', '/auth/refresh', '/auth/logout']

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: API_TIMEOUT_MS,
  headers: { 'Content-Type': 'application/json' },
  // The refresh credential is an httpOnly cookie scoped to /api/v1/auth —
  // without credentials the browser never attaches it and every refresh 401s.
  withCredentials: true,
})

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = getAccessToken()
  if (token !== null) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

/**
 * The transport for spending the session cookie is injected by `AuthProvider`
 * (it is `authService.refresh` — transport lives in the service layer, and this
 * module cannot import a service that imports it back). Until something
 * registers, a 401 simply ends the session, same as before the feature existed.
 */
type SessionRefresher = () => Promise<string>

let sessionRefresher: SessionRefresher | null = null

export function setSessionRefresher(refresher: SessionRefresher): void {
  sessionRefresher = refresher
}

/**
 * One refresh at a time: a burst of 401s (a screen firing three requests as a
 * token dies) must spend the cookie once — rotation makes the second concurrent
 * refresh a theft signature that kills the whole session.
 */
let refreshInFlight: Promise<string> | null = null

function refreshAccessToken(): Promise<string> {
  if (sessionRefresher === null) {
    return Promise.reject(new Error('no session refresher registered'))
  }
  refreshInFlight ??= sessionRefresher().finally(() => {
    refreshInFlight = null
  })
  return refreshInFlight
}

interface RetryableConfig extends InternalAxiosRequestConfig {
  _retriedAfterRefresh?: boolean
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    const apiError = toApiError(error)
    const config = axios.isAxiosError(error) ? (error.config as RetryableConfig | undefined) : undefined
    const url = config?.url ?? ''
    const isAuthRequest = AUTH_PATHS.some((path) => url.startsWith(path))
    if (apiError.status !== 401 || isAuthRequest) {
      return Promise.reject(apiError)
    }
    // One retry per request: the cookie may still buy a new access token, and
    // the user should never see a session end the server can still avert.
    if (config !== undefined && config._retriedAfterRefresh !== true) {
      try {
        const token = await refreshAccessToken()
        setAccessToken(token)
        config._retriedAfterRefresh = true
        return await apiClient.request(config)
      } catch {
        // fall through — the session is genuinely over
      }
    }
    setAccessToken(null)
    emitSessionExpired()
    return Promise.reject(apiError)
  },
)

/**
 * Typed verb helpers. They exist so a service reads as one line per endpoint and
 * never repeats `.then((res) => res.data)` — the unwrap is the contract, not a
 * detail each service re-decides.
 */
export const api = {
  get: <T>(url: string, config?: AxiosRequestConfig) =>
    apiClient.get<T>(url, config).then((res) => res.data),

  post: <T>(url: string, data?: unknown, config?: AxiosRequestConfig) =>
    apiClient.post<T>(url, data, config).then((res) => res.data),

  put: <T>(url: string, data?: unknown, config?: AxiosRequestConfig) =>
    apiClient.put<T>(url, data, config).then((res) => res.data),

  patch: <T>(url: string, data?: unknown, config?: AxiosRequestConfig) =>
    apiClient.patch<T>(url, data, config).then((res) => res.data),

  delete: <T>(url: string, config?: AxiosRequestConfig) =>
    apiClient.delete<T>(url, config).then((res) => res.data),

  /**
   * A file the server makes, with the name it gives it (`Content-Disposition`,
   * the RFC 5987 `filename*` first). No timeout: the reader asked for the file
   * and the server reads every row before it answers.
   */
  download: (url: string, data: unknown): Promise<{ file: Blob; name: string | null }> =>
    apiClient
      .post<Blob>(url, data, { responseType: 'blob', timeout: 0 })
      .then((res) => ({ file: res.data, name: dispositionName(res.headers['content-disposition']) })),

  /**
   * A server-sent stream, event by event, until the server ends it or the
   * caller's signal aborts it.
   *
   * Yields the frames as the network delivers them: a chunk can split an
   * event in half and can carry three, so the buffer keeps what is left over
   * rather than assuming a chunk is a frame. A non-2xx is an `ApiError`
   * before the first frame, the same shape a failed `get` throws; a 401 is
   * retried once after a refresh, as the interceptor does for every other
   * call (measured before: an expired token mid-chat read as "wrong user name
   * or password"). A request that never reached the server, or a stream the
   * network cut, is `network_error` - not the unknown fallback. POST carries a
   * body; GET is for taking a running stream up again by its id.
   */
  stream: async function* (
    url: string,
    body: unknown,
    signal?: AbortSignal,
    method: 'POST' | 'GET' = 'POST',
  ): AsyncGenerator<ServerSentEvent> {
    const response = await openStream(url, body, signal, method, false)
    const stream = response.body
    if (stream === null) throw new ApiError(response.status, 'unknown_error', response.statusText, null)
    const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
    let buffer = ''
    try {
      for (;;) {
        const { done, value } = await reader.read().catch((error: unknown) => {
          throw signal?.aborted === true ? error : networkError(error)
        })
        if (done) break
        buffer += value
        let boundary = buffer.indexOf('\n\n')
        while (boundary !== -1) {
          const frame = parseServerSentEvent(buffer.slice(0, boundary))
          buffer = buffer.slice(boundary + 2)
          if (frame !== null) yield frame
          boundary = buffer.indexOf('\n\n')
        }
      }
    } finally {
      // The generator's caller may stop early; the socket must not stay open.
      await reader.cancel().catch(() => undefined)
    }
  },
}

/**
 * The stream's response once it is a 2xx: a 401 spends the session cookie
 * once and asks again, the same refresh every axios call gets; a second 401,
 * or a refresh refused, ends the session.
 */
async function openStream(
  url: string,
  body: unknown,
  signal: AbortSignal | undefined,
  method: 'POST' | 'GET',
  retried: boolean,
): Promise<Response> {
  const token = getAccessToken()
  const response = await fetch(`${API_BASE_URL}${url}`, {
    method,
    headers: {
      ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }),
      Accept: 'text/event-stream',
      ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
    },
    body: method === 'GET' ? undefined : JSON.stringify(body),
    credentials: 'include',
    signal,
  }).catch((error: unknown) => {
    throw signal?.aborted === true ? error : networkError(error)
  })
  if (response.status === 401 && !retried) {
    const refreshed = await refreshAccessToken().catch(() => null)
    if (refreshed !== null) {
      setAccessToken(refreshed)
      return openStream(url, body, signal, method, true)
    }
  }
  if (response.status === 401) {
    setAccessToken(null)
    emitSessionExpired()
  }
  if (!response.ok) {
    // The same body every failure has, read here because there is no
    // interceptor on this path (`ApiErrorBody`).
    const failure = (await response.json().catch(() => null)) as ApiErrorBody | null
    throw new ApiError(
      response.status,
      failure?.code ?? 'unknown_error',
      failure?.detail ?? response.statusText,
      failure?.request_id ?? null,
    )
  }
  return response
}

/** A request the network never delivered, or a stream it cut - no server code to read. */
function networkError(error: unknown): ApiError {
  return new ApiError(0, NETWORK_ERROR_CODE, error instanceof Error ? error.message : String(error), null)
}

/** The file name a `Content-Disposition` gives: `filename*=UTF-8''…` decoded, else `filename="…"`. */
function dispositionName(header: unknown): string | null {
  if (typeof header !== 'string') return null
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1]
  if (encoded !== undefined) return decodeURIComponent(encoded)
  return /filename="([^"]+)"/i.exec(header)?.[1] ?? null
}

export interface ServerSentEvent {
  /** The event's name, as the server wrote it (`patch`, `end`, `error`). */
  event: string
  /** Its `data` line, parsed - the server sends one JSON object per event. */
  data: unknown
}

/**
 * One frame's `event:` and `data:` lines. A keep-alive is a comment line and
 * carries neither, so it is dropped rather than delivered as an empty event.
 */
function parseServerSentEvent(frame: string): ServerSentEvent | null {
  let event = 'message'
  const data: string[] = []
  for (const line of frame.split('\n')) {
    if (line.startsWith('event:')) event = line.slice('event:'.length).trim()
    if (line.startsWith('data:')) data.push(line.slice('data:'.length).trim())
  }
  if (data.length === 0) return null
  return { event, data: JSON.parse(data.join('\n')) }
}
