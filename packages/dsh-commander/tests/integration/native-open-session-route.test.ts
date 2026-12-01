import test from 'node:test'
import assert from 'node:assert/strict'
import { createOpenSessionChannel } from '../../src/host/native/open-session-channel.ts'
import { createCommanderApi, type ApiDeps } from '../../src/host/api/server.ts'
import { createFakeWebServer } from '../fakes/fakes.ts'

interface Harness {
  webServer: ReturnType<typeof createFakeWebServer>
  broadcasts: Array<{ event: string; data: Record<string, unknown> }>
  focusCalls: () => number
  setMainClients: (count: number) => void
}

function setup(options: { mainClients?: number; mainClientWaitMs?: number } = {}): Harness {
  let mainClients = options.mainClients ?? 1
  const broadcasts: Array<{ event: string; data: Record<string, unknown> }> = []
  let focusCalls = 0
  const channel = createOpenSessionChannel({
    windowToken: () => 'window-token',
    mainClientCount: () => mainClients,
    pendingCards: () => [{ sessionId: 'session-1', workspaceId: 'ws-1' }],
    broadcast: (event, data) => { broadcasts.push({ event, data: data as Record<string, unknown> }) },
    focusMainWindow: () => { focusCalls += 1 },
    mainClientWaitMs: options.mainClientWaitMs ?? 0,
    sleep: async () => {},
    randomToken: () => 'route-ack-token-0123456789abcdef',
  })
  const api = createCommanderApi({
    ctx: {} as never,
    stores: {} as never,
    binding: {} as never,
    deliverer: {} as never,
    messages: {} as never,
    sse: {
      rev: 0,
      nextRev: () => 1,
      attach: () => { throw new Error('not used') },
      broadcast: () => {},
      clientCount: () => 1,
      mainClientCount: () => mainClients,
      dispose: () => {},
    } as never,
    getStatus: () => ({}) as never,
    panelPresence: () => 'present',
    version: 'test',
    windowPage: { token: 'window-token', html: () => null },
    nativeOpenSession: channel,
  } as unknown as ApiDeps)
  const webServer = createFakeWebServer()
  webServer.register({ kind: 'prefix', path: '/commander', handler: api.handler })
  return {
    webServer,
    broadcasts,
    focusCalls: () => focusCalls,
    setMainClients: (count) => { mainClients = count },
  }
}

const body = {
  requestId: 'req_route_open_main',
  sessionId: 'session-1',
  workspaceId: 'ws-1',
  at: Date.now(),
}

async function waitFor(predicate: () => boolean, attempts = 100): Promise<boolean> {
  for (let index = 0; index < attempts; index += 1) {
    if (predicate()) return true
    await new Promise((resolve) => setTimeout(resolve, 1))
  }
  return predicate()
}

test('POST /commander/native/open-session requires the window token', async () => {
  const harness = setup()
  const response = await harness.webServer.invoke('POST', '/commander/native/open-session', body)
  assert.equal(response.status, 403)
  assert.equal((response.body as { code: string }).code, 'forbidden')
  assert.equal(harness.broadcasts.length, 0)
})

test('POST /commander/native/open-session relays to the main window and settles on ack', async () => {
  const harness = setup()
  const pending = harness.webServer.invoke(
    'POST',
    '/commander/native/open-session',
    body,
    { 'x-commander-window-token': 'window-token' },
  )
  assert.equal(await waitFor(() => harness.broadcasts.length === 1), true)
  assert.equal(harness.focusCalls(), 1)
  const frame = harness.broadcasts[0] as { event: string; data: Record<string, unknown> }
  assert.equal(frame.event, 'native.open-session')
  const ackResponse = await harness.webServer.invoke('POST', '/commander/native/open-session/ack', {
    requestId: body.requestId,
    ackToken: frame.data.ackToken,
    status: 'switched',
  })
  assert.equal(ackResponse.status, 200)
  const response = await pending
  assert.equal(response.status, 200)
  assert.deepEqual(response.body, { ok: true, status: 'switched' })
})

test('POST /commander/native/open-session/ack without a pending request is 404', async () => {
  const harness = setup()
  const response = await harness.webServer.invoke('POST', '/commander/native/open-session/ack', {
    requestId: 'req_missing',
    ackToken: 'token',
    status: 'switched',
  })
  assert.equal(response.status, 404)
  assert.equal((response.body as { code: string }).code, 'not_pending')
})

test('POST /commander/native/open-session returns 503 when the main window is not connected', async () => {
  const harness = setup({ mainClients: 0 })
  const response = await harness.webServer.invoke(
    'POST',
    '/commander/native/open-session',
    body,
    { 'x-commander-window-token': 'window-token' },
  )
  assert.equal(response.status, 503)
  assert.equal((response.body as { code: string }).code, 'channel_unavailable')
  assert.equal(harness.focusCalls(), 1)
})
