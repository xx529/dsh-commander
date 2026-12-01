import test from 'node:test'
import assert from 'node:assert/strict'
import {
  decideOpenSessionFallback,
  requestOpenInMainWindow,
  type OpenSessionMainResult,
} from '../../src/client/open-session.ts'
import { commanderStreamUrl } from '../../src/client/state.ts'

interface Captured {
  url: string
  init: RequestInit
}

function fakeFetch(response: { ok?: boolean; status?: number; body?: unknown } | Error): { fetchFn: typeof fetch; calls: Captured[] } {
  const calls: Captured[] = []
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} })
    if (response instanceof Error) throw response
    const status = response.status ?? 200
    return {
      ok: response.ok ?? (status >= 200 && status < 300),
      status,
      json: async () => response.body ?? {},
    } as unknown as Response
  }) as typeof fetch
  return { fetchFn, calls }
}

test('requestOpenInMainWindow posts session/workspace/requestId with the window token', async () => {
  const { fetchFn, calls } = fakeFetch({ body: { ok: true, status: 'switched' } })
  const result = await requestOpenInMainWindow({
    sessionId: 'session-1',
    workspaceId: 'ws-1',
    token: 'window-token',
    fetchFn,
    now: () => 1_700_000_000_000,
    requestId: 'req_open_main_test',
  })
  assert.deepEqual(result, { ok: true, status: 'switched' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0]?.url, '/commander/native/open-session')
  assert.equal(calls[0]?.init.method, 'POST')
  const headers = calls[0]?.init.headers as Record<string, string>
  assert.equal(headers['X-Commander-Window-Token'], 'window-token')
  assert.deepEqual(JSON.parse(String(calls[0]?.init.body)), {
    requestId: 'req_open_main_test',
    sessionId: 'session-1',
    workspaceId: 'ws-1',
    at: 1_700_000_000_000,
  })
})

test('requestOpenInMainWindow maps timeout / unavailable / not_pending responses', async () => {
  const timeout = await requestOpenInMainWindow({
    sessionId: 'session-1',
    token: 't',
    fetchFn: fakeFetch({ body: { ok: false, status: 'timeout', code: 'ack_timeout' } }).fetchFn,
  })
  assert.equal(timeout.status, 'timeout')
  assert.equal(decideOpenSessionFallback(timeout), 'fallback')

  const unavailable = await requestOpenInMainWindow({
    sessionId: 'session-1',
    token: 't',
    fetchFn: fakeFetch({ status: 503, body: { ok: false, code: 'channel_unavailable', message: 'no main window' } }).fetchFn,
  })
  assert.equal(unavailable.status, 'unavailable')
  assert.equal(unavailable.code, 'channel_unavailable')
  assert.equal(decideOpenSessionFallback(unavailable), 'fallback')

  const notPending = await requestOpenInMainWindow({
    sessionId: 'session-1',
    token: 't',
    fetchFn: fakeFetch({ status: 403, body: { ok: false, code: 'not_pending', message: 'gone' } }).fetchFn,
  })
  assert.equal(notPending.status, 'failed')
  assert.equal(decideOpenSessionFallback(notPending), 'not-pending')

  const failedAck = await requestOpenInMainWindow({
    sessionId: 'session-1',
    token: 't',
    fetchFn: fakeFetch({ body: { ok: false, status: 'failed', code: 'session_unavailable', message: 'gone' } }).fetchFn,
  })
  assert.equal(decideOpenSessionFallback(failedAck), 'session-gone')
})

test('requestOpenInMainWindow without a token never calls fetch', async () => {
  const { fetchFn, calls } = fakeFetch({ body: { ok: true, status: 'switched' } })
  const result = await requestOpenInMainWindow({ sessionId: 'session-1', token: '', fetchFn })
  assert.equal(result.status, 'unavailable')
  assert.equal(result.code, 'no_window_token')
  assert.equal(calls.length, 0)
})

test('requestOpenInMainWindow maps a network error to fallback and ui_unavailable to fallback', async () => {
  const network = await requestOpenInMainWindow({
    sessionId: 'session-1',
    token: 't',
    fetchFn: fakeFetch(new Error('ECONNREFUSED')).fetchFn,
  })
  assert.equal(network.status, 'unavailable')
  assert.equal(decideOpenSessionFallback(network), 'fallback')
  // 旧 Host 没有新路由：404 按通道不可用降级，不误报业务失败。
  const missingRoute = await requestOpenInMainWindow({
    sessionId: 'session-1',
    token: 't',
    fetchFn: fakeFetch({ status: 404, body: { ok: false, code: 'not_found', message: 'unknown route' } }).fetchFn,
  })
  assert.equal(missingRoute.status, 'unavailable')
  assert.equal(decideOpenSessionFallback(missingRoute), 'fallback')
  const ui: OpenSessionMainResult = { ok: false, status: 'failed', code: 'ui_unavailable' }
  assert.equal(decideOpenSessionFallback(ui), 'fallback')
})

test('the SSE URL carries the window role used by the host channel', () => {
  assert.equal(commanderStreamUrl('', 'main'), '/commander/state?client=main')
  assert.equal(commanderStreamUrl('http://127.0.0.1:1/', 'window'), 'http://127.0.0.1:1/commander/state?client=window')
})

test('requestOpenInMainWindow returns failed for explicit channel rejection', () => {
  const forbidden: OpenSessionMainResult = { ok: false, status: 'failed', code: 'forbidden' }
  assert.equal(decideOpenSessionFallback(forbidden), 'failed')
  assert.equal(decideOpenSessionFallback({ ok: true, status: 'switched' }), 'ok')
})
