import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ackOpenSession,
  installOpenSessionChannel,
  openSessionInMainWindow,
  parseOpenSessionEvent,
  type OpenSessionAck,
} from '../../src/client/open-session-channel.ts'
import type { ClientContext, UiWorkspaceService } from '../../src/client/types.ts'

function fakeStore() {
  let listener: ((event: string, data: Record<string, unknown>) => void) | undefined
  return {
    store: {
      onEvent(next: (event: string, data: Record<string, unknown>) => void): () => void {
        listener = next
        return () => { listener = undefined }
      },
    },
    emit(event: string, data: Record<string, unknown>): void {
      listener?.(event, data)
    },
    hasListener(): boolean {
      return listener !== undefined
    },
  }
}

function fakeCtx(service: Partial<UiWorkspaceService> | undefined): ClientContext {
  return {
    slots: {} as never,
    effect: () => {},
    get: <T>(name: string) => (name === 'uiWorkspace' ? (service as T | undefined) : undefined),
  } as unknown as ClientContext
}

function fakeResponse(body: unknown, ok = true, status = 200): typeof fetch {
  return (async () => ({
    ok,
    status,
    json: async () => body,
  }) as unknown as Response) as typeof fetch
}

async function settle(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

test('parseOpenSessionEvent accepts the Host frame and rejects malformed frames', () => {
  assert.deepEqual(
    parseOpenSessionEvent({ requestId: 'req_open_main_1', ackToken: 'ack-token-0123456789abcdef', sessionId: ' s1 ' }),
    { requestId: 'req_open_main_1', ackToken: 'ack-token-0123456789abcdef', sessionId: 's1' },
  )
  assert.equal(parseOpenSessionEvent({ requestId: 'bad', ackToken: 'ack-token-0123456789abcdef', sessionId: 's1' }), undefined)
  assert.equal(parseOpenSessionEvent({ requestId: 'req_open_main_1', ackToken: '', sessionId: 's1' }), undefined)
  assert.equal(parseOpenSessionEvent({ requestId: 'req_open_main_1', ackToken: 'ack-token-0123456789abcdef', sessionId: '' }), undefined)
})

test('installOpenSessionChannel calls uiWorkspace.openSession and acks switched', async () => {
  const store = fakeStore()
  const opened: string[] = []
  const acks: OpenSessionAck[] = []
  const ctx = fakeCtx({ openSession: (sessionId) => { opened.push(sessionId) } })
  const dispose = installOpenSessionChannel(store.store, ctx, {
    fetchFn: (async (_url: string, init?: RequestInit) => {
      acks.push(JSON.parse(String(init?.body)) as OpenSessionAck)
      return { ok: true, status: 200, json: async () => ({ ok: true }) } as unknown as Response
    }) as typeof fetch,
  })
  store.emit('native.open-session', {
    requestId: 'req_open_main_1',
    ackToken: 'ack-token-0123456789abcdef',
    sessionId: 'session-1',
  })
  await settle()
  assert.deepEqual(opened, ['session-1'])
  assert.equal(acks.length, 1)
  assert.deepEqual(acks[0], {
    requestId: 'req_open_main_1',
    ackToken: 'ack-token-0123456789abcdef',
    status: 'switched',
  })
  dispose()
  assert.equal(store.hasListener(), false)
})

test('installOpenSessionChannel acks ui_unavailable when uiWorkspace is missing', async () => {
  const store = fakeStore()
  const acks: OpenSessionAck[] = []
  installOpenSessionChannel(store.store, fakeCtx(undefined), {
    fetchFn: (async (_url: string, init?: RequestInit) => {
      acks.push(JSON.parse(String(init?.body)) as OpenSessionAck)
      return { ok: true, status: 200, json: async () => ({ ok: true }) } as unknown as Response
    }) as typeof fetch,
  })
  store.emit('native.open-session', {
    requestId: 'req_open_main_2',
    ackToken: 'ack-token-0123456789abcdef',
    sessionId: 'session-1',
  })
  await settle()
  assert.equal(acks[0]?.status, 'failed')
  assert.equal(acks[0]?.code, 'ui_unavailable')
})

test('openSessionInMainWindow converts a synchronous throw into session_unavailable', () => {
  const ctx = fakeCtx({
    openSession: () => { throw new Error('no such session') },
  })
  assert.deepEqual(openSessionInMainWindow(ctx, 'session-missing', { focusWindow: () => {} }), {
    ok: false,
    code: 'session_unavailable',
    message: 'no such session',
  })
})

test('installOpenSessionChannel ignores malformed events, other event names, and duplicate request ids', async () => {
  const store = fakeStore()
  const opened: string[] = []
  let acks = 0
  const ctx = fakeCtx({ openSession: (id) => { opened.push(id) } })
  installOpenSessionChannel(store.store, ctx, {
    fetchFn: (async () => {
      acks += 1
      return { ok: true, status: 200, json: async () => ({ ok: true }) } as unknown as Response
    }) as typeof fetch,
  })
  store.emit('native.approval', { requestId: 'req_open_main_1', ackToken: 'ack-token-0123456789abcdef', sessionId: 's1' })
  store.emit('native.open-session', { sessionId: 's1' })
  store.emit('native.open-session', {
    requestId: 'req_open_main_1',
    ackToken: 'ack-token-0123456789abcdef',
    sessionId: 'session-1',
  })
  store.emit('native.open-session', {
    requestId: 'req_open_main_1',
    ackToken: 'ack-token-0123456789abcdef',
    sessionId: 'session-1',
  })
  await settle()
  assert.deepEqual(opened, ['session-1'])
  assert.equal(acks, 1)
})

test('ackOpenSession reports HTTP failures and network errors without throwing', async () => {
  const ack: OpenSessionAck = { requestId: 'req_open_main_1', ackToken: 'ack-token-0123456789abcdef', status: 'switched' }
  const rejected = await ackOpenSession(ack, {
    fetchFn: fakeResponse({ ok: false }, false, 403),
  })
  assert.equal(rejected, false)
  const offline = await ackOpenSession(ack, {
    fetchFn: (async () => { throw new Error('offline') }) as typeof fetch,
  })
  assert.equal(offline, false)
  const ok = await ackOpenSession(ack, { fetchFn: fakeResponse({ ok: true }) })
  assert.equal(ok, true)
})
