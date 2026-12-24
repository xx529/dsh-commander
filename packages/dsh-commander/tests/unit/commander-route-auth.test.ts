import test from 'node:test'
import assert from 'node:assert/strict'
import { commanderWindowRouteAuth, registerCommanderApi, type CommanderApi } from '../../src/host/api/server.ts'
import { createFakeWebServer } from '../fakes/fakes.ts'
import type { WebAuthRequest } from '../../src/host/dsh-types.ts'

const WINDOW_TOKEN = '0123456789abcdef0123456789abcdef'

function request(path: string, headers: Record<string, string> = {}): WebAuthRequest {
  return {
    headers,
    method: 'GET',
    url: new URL(path, 'http://127.0.0.1:54218'),
    transport: 'http',
  }
}

function stubApi(): CommanderApi {
  return {
    handler: async () => {},
    snapshot: async () => ({}) as never,
    broadcastSnapshot: async () => {},
    dispose() {},
    idempotency: {
      get: () => undefined,
      set() {},
      size: () => 0,
      clear() {},
    },
  }
}

test('commander window auth accepts only the matching shell token', () => {
  const auth = commanderWindowRouteAuth(WINDOW_TOKEN)

  assert.equal(auth(request(`/commander/window?token=${WINDOW_TOKEN}`)), 'anonymous')
  assert.equal(auth(request('/commander/window?token=wrong')), 'required')
  assert.equal(auth(request(`/commander/state?token=${WINDOW_TOKEN}`)), 'required')

  assert.equal(auth(request('/commander/state', { cookie: `commander_window=${WINDOW_TOKEN}` })), 'anonymous')
  assert.equal(auth(request('/commander/state', { cookie: `theme=dark; commander_window=${WINDOW_TOKEN}` })), 'anonymous')
  assert.equal(auth(request('/commander/state', { cookie: 'commander_window=wrong' })), 'required')
  assert.equal(auth(request('/commander/state', { cookie: `commander_window=${WINDOW_TOKEN}; commander_window=${WINDOW_TOKEN}` })), 'required')

  assert.equal(auth(request('/commander/state', { 'x-commander-window-token': WINDOW_TOKEN })), 'anonymous')
  assert.equal(auth(request('/commander/state', { 'x-commander-window-token': 'wrong' })), 'required')

  assert.equal(auth(request('/commander/state')), 'required')
  assert.equal(auth(request('/commander/state', { cookie: 'dsh-desktop-session=desktop-owner' })), 'required')
  assert.equal(auth({ ...request('/commander/state'), headers: new Headers({ cookie: `commander_window=${WINDOW_TOKEN}` }) }), 'anonymous')
})

test('registered /commander route lets DSH 0.3 required auth gate shell-window requests with its token', () => {
  const webServer = createFakeWebServer()
  registerCommanderApi(webServer, stubApi(), { windowToken: WINDOW_TOKEN })
  const registration = webServer.registrations.find((item) => item.path === '/commander')
  assert.ok(registration)
  assert.equal(typeof registration.auth, 'function')

  // 模拟 DSH 0.3.0-rc3 WebServer：未声明 auth 默认 required；required 且没有 DSH peer 时 401。
  const admit = (req: WebAuthRequest): number => {
    if (registration.auth === undefined) return 401
    const policy = typeof registration.auth === 'function' ? registration.auth(req) : registration.auth
    return policy === 'anonymous' ? 200 : 401
  }

  assert.equal(admit(request(`/commander/window?token=${WINDOW_TOKEN}`)), 200)
  assert.equal(admit(request('/commander/window?token=wrong')), 401)
  assert.equal(admit(request('/commander/state', { cookie: `commander_window=${WINDOW_TOKEN}` })), 200)
  assert.equal(admit(request('/commander/state', { 'x-commander-window-token': WINDOW_TOKEN })), 200)
  assert.equal(admit(request('/commander/state')), 401)
})
