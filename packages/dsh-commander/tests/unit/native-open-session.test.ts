import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createOpenSessionChannel,
  focusMainWindowCommand,
  safeTokenEqual,
  type OpenSessionChannelOptions,
} from '../../src/host/native/open-session-channel.ts'

interface Harness {
  channel: ReturnType<typeof createOpenSessionChannel>
  broadcasts: Array<{ event: string; data: Record<string, unknown> }>
  focusCalls: () => number
  mainClients: (count: number) => void
  cards: (cards: Array<{ sessionId?: string; workspaceId?: string }>) => void
  now: (value?: number) => number
  tick: (ms: number) => void
  pendingTimers: () => number
}

function setup(options: Partial<OpenSessionChannelOptions> = {}): Harness {
  let now = 1_700_000_000_000
  let mainClientCount = 1
  let pendingCards: Array<{ sessionId?: string; workspaceId?: string }> = [
    { sessionId: 'session-1', workspaceId: 'ws-1' },
  ]
  let focusCalls = 0
  const broadcasts: Array<{ event: string; data: Record<string, unknown> }> = []
  const timers = new Map<number, { fn: () => void; at: number }>()
  let seq = 0
  const channel = createOpenSessionChannel({
    windowToken: () => 'window-token',
    mainClientCount: () => mainClientCount,
    pendingCards: () => pendingCards,
    broadcast: (event, data) => { broadcasts.push({ event, data: data as Record<string, unknown> }) },
    focusMainWindow: () => { focusCalls += 1 },
    now: () => now,
    requestTimeoutMs: 1_000,
    mainClientWaitMs: 0,
    randomToken: () => 'ack-token-0123456789abcdef',
    sleep: async () => {},
    setTimeout: (fn, ms) => {
      const id = ++seq
      timers.set(id, { fn, at: now + ms })
      return id
    },
    clearTimeout: (handle) => { timers.delete(handle as number) },
    ...options,
  })
  return {
    channel,
    broadcasts,
    focusCalls: () => focusCalls,
    mainClients: (count) => { mainClientCount = count },
    cards: (cards) => { pendingCards = cards },
    now: (value) => {
      if (value !== undefined) now = value
      return now
    },
    tick: (ms) => {
      now += ms
      for (const [id, timer] of [...timers]) {
        if (timer.at <= now) {
          timers.delete(id)
          timer.fn()
        }
      }
    },
    pendingTimers: () => timers.size,
  }
}

function requestBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    requestId: 'req_open_main_1',
    sessionId: 'session-1',
    workspaceId: 'ws-1',
    at: 1_700_000_000_000,
    ...overrides,
  }
}

async function nextMicrotask(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

test('host open-session: valid request focuses, broadcasts, and switched ack resolves the POST', async () => {
  const harness = setup()
  const pending = harness.channel.handleRequest({ token: 'window-token', body: requestBody() })
  await nextMicrotask()
  assert.equal(harness.focusCalls(), 1)
  assert.equal(harness.broadcasts.length, 1)
  const frame = harness.broadcasts[0] as { event: string; data: Record<string, unknown> }
  assert.equal(frame.event, 'native.open-session')
  assert.equal(frame.data.sessionId, 'session-1')
  assert.equal(frame.data.ackToken, 'ack-token-0123456789abcdef')
  const ack = harness.channel.handleAck({
    body: { requestId: 'req_open_main_1', ackToken: frame.data.ackToken, status: 'switched' },
  })
  assert.equal(ack.status, 200)
  const result = await pending
  assert.equal(result.status, 200)
  assert.deepEqual(result.body, { ok: true, status: 'switched' })
  assert.equal(harness.pendingTimers(), 0)
})

test('host open-session: wrong or missing window token is 403 and has no side effects', async () => {
  const harness = setup()
  const missing = await harness.channel.handleRequest({ token: undefined, body: requestBody() })
  assert.equal(missing.status, 403)
  assert.equal((missing.body as { code: string }).code, 'forbidden')
  const wrong = await harness.channel.handleRequest({ token: 'nope', body: requestBody() })
  assert.equal(wrong.status, 403)
  assert.equal(harness.focusCalls(), 0)
  assert.equal(harness.broadcasts.length, 0)
})

test('host open-session: stale timestamp and replayed requestId are rejected', async () => {
  const harness = setup()
  const stale = await harness.channel.handleRequest({
    token: 'window-token',
    body: requestBody({ requestId: 'req_open_stale', at: 1_700_000_000_000 - 60_000 }),
  })
  assert.equal(stale.status, 408)
  assert.equal((stale.body as { code: string }).code, 'stale_request')

  const first = harness.channel.handleRequest({ token: 'window-token', body: requestBody() })
  await nextMicrotask()
  harness.channel.handleAck({
    body: { requestId: 'req_open_main_1', ackToken: 'ack-token-0123456789abcdef', status: 'switched' },
  })
  await first
  const replay = await harness.channel.handleRequest({ token: 'window-token', body: requestBody() })
  assert.equal(replay.status, 409)
  assert.equal((replay.body as { code: string }).code, 'replayed')
})

test('host open-session: a session with no live approval/question card is not_pending', async () => {
  const harness = setup()
  harness.cards([])
  const result = await harness.channel.handleRequest({ token: 'window-token', body: requestBody() })
  assert.equal(result.status, 403)
  assert.equal((result.body as { code: string }).code, 'not_pending')
  assert.equal(harness.broadcasts.length, 0)
  assert.equal(harness.focusCalls(), 0)
})

test('host open-session: a mismatched workspace id is not_pending', async () => {
  const harness = setup()
  const result = await harness.channel.handleRequest({
    token: 'window-token',
    body: requestBody({ workspaceId: 'ws-other' }),
  })
  assert.equal(result.status, 403)
  assert.equal((result.body as { code: string }).code, 'not_pending')
})

test('host open-session: no connected main window focuses then returns channel_unavailable', async () => {
  const harness = setup({ mainClientWaitMs: 0 })
  harness.mainClients(0)
  const result = await harness.channel.handleRequest({ token: 'window-token', body: requestBody() })
  assert.equal(result.status, 503)
  assert.equal((result.body as { code: string }).code, 'channel_unavailable')
  // 仍尝试唤起主窗口，方便用户下一次点击。
  assert.equal(harness.focusCalls(), 1)
  assert.equal(harness.broadcasts.length, 0)
})

test('host open-session: discarded ack token is 403, then a valid ack still settles', async () => {
  const harness = setup()
  const pending = harness.channel.handleRequest({ token: 'window-token', body: requestBody() })
  await nextMicrotask()
  const bad = harness.channel.handleAck({
    body: { requestId: 'req_open_main_1', ackToken: 'wrong-token-0123456789abcdef', status: 'switched' },
  })
  assert.equal(bad.status, 403)
  const good = harness.channel.handleAck({
    body: { requestId: 'req_open_main_1', ackToken: 'ack-token-0123456789abcdef', status: 'switched' },
  })
  assert.equal(good.status, 200)
  assert.deepEqual((await pending).body, { ok: true, status: 'switched' })
})

test('host open-session: main-window failure code is passed through', async () => {
  const harness = setup()
  const pending = harness.channel.handleRequest({ token: 'window-token', body: requestBody() })
  await nextMicrotask()
  harness.channel.handleAck({
    body: {
      requestId: 'req_open_main_1',
      ackToken: 'ack-token-0123456789abcdef',
      status: 'failed',
      code: 'session_unavailable',
      message: 'session gone',
    },
  })
  const result = await pending
  assert.equal(result.status, 200)
  assert.deepEqual(result.body, { ok: false, status: 'failed', code: 'session_unavailable', message: 'session gone' })
})

test('host open-session: no ack within the timeout returns timeout and clears the entry', async () => {
  const harness = setup()
  const pending = harness.channel.handleRequest({ token: 'window-token', body: requestBody() })
  await nextMicrotask()
  harness.tick(1_000)
  const result = await pending
  assert.equal(result.status, 200)
  assert.deepEqual(result.body, { ok: false, status: 'timeout', code: 'ack_timeout' })
  assert.equal(harness.pendingTimers(), 0)
  // 超时后 ack 不再被接受
  const late = harness.channel.handleAck({
    body: { requestId: 'req_open_main_1', ackToken: 'ack-token-0123456789abcdef', status: 'switched' },
  })
  assert.equal(late.status, 404)
})

test('host open-session: concurrent pending cap returns busy', async () => {
  const harness = setup({ maxPending: 1 })
  const first = harness.channel.handleRequest({
    token: 'window-token',
    body: requestBody({ requestId: 'req_open_main_first' }),
  })
  await nextMicrotask()
  const second = await harness.channel.handleRequest({
    token: 'window-token',
    body: requestBody({ requestId: 'req_open_main_second' }),
  })
  assert.equal(second.status, 429)
  assert.equal((second.body as { code: string }).code, 'busy')
  harness.channel.handleAck({
    body: { requestId: 'req_open_main_first', ackToken: 'ack-token-0123456789abcdef', status: 'switched' },
  })
  await first
})

test('host open-session: dispose settles pending requests as unavailable', async () => {
  const harness = setup()
  const pending = harness.channel.handleRequest({ token: 'window-token', body: requestBody() })
  await nextMicrotask()
  harness.channel.dispose()
  const result = await pending
  assert.equal(result.status, 200)
  assert.equal((result.body as { ok: boolean; code: string }).ok, false)
  assert.equal((result.body as { code: string }).code, 'disposed')
  assert.equal(harness.pendingTimers(), 0)
})

test('focus command is platform-specific and token comparison is length-safe', () => {
  assert.deepEqual(focusMainWindowCommand('darwin'), { command: 'open', args: ['dsh://open'] })
  assert.deepEqual(focusMainWindowCommand('win32'), { command: 'cmd', args: ['/c', 'start', '', 'dsh://open'] })
  assert.deepEqual(focusMainWindowCommand('linux'), { command: 'xdg-open', args: ['dsh://open'] })
  assert.equal(safeTokenEqual('abc', 'abc'), true)
  assert.equal(safeTokenEqual('abc', 'abd'), false)
  assert.equal(safeTokenEqual('abc', 'abcd'), false)
  assert.equal(safeTokenEqual('', ''), false)
})
