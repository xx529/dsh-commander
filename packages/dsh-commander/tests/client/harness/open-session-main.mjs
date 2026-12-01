#!/usr/bin/env node
/**
 * 主窗口跨窗口「打开会话」harness（lib/client.js）。
 *
 * 验证生产主窗口 bundle 的真实接线：
 * - SSE 以 `?client=main` 连上（Host 用它判断主窗口在线）；
 * - 收到 `native.open-session` → 调用 uiWorkspace.openSession(sessionId)；
 * - 回 POST /commander/native/open-session/ack，正确带 requestId/ackToken；
 * - uiWorkspace 缺失 / openSession 抛错 → ack failed（壳窗据此降级）；
 * - 脏帧/重复 requestId 不重复执行。
 *
 * Usage: node open-session-main.mjs [path-to-lib/client.js]
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
function depRequire() {
  const modules = process.env.DSH_COMMANDER_HARNESS_MODULES
  if (modules !== undefined && modules !== '') return createRequire(resolve(modules, 'harness-anchor.cjs'))
  return createRequire(fileURLToPath(import.meta.url))
}
const req = depRequire()
function load(name) {
  try {
    return req(name)
  } catch (error) {
    console.error(`[open-session-main] missing optional dependency "${name}": ${error.message}`)
    process.exit(2)
  }
}
const { JSDOM } = load('jsdom')
const React = load('react')
const jsxRuntime = load('react/jsx-runtime')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
})
const { window } = dom
globalThis.window = window
globalThis.document = window.document
try { globalThis.navigator = window.navigator } catch { /* read-only navigator */ }

const results = []
function check(name, condition, detail) {
  results.push(Boolean(condition))
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function waitFor(predicate) {
  for (let index = 0; index < 50; index += 1) {
    if (predicate()) return true
    await sleep(10)
  }
  return predicate()
}

const snapshot = {
  ok: true,
  rev: 1,
  binding: null,
  commanderStatus: 'unbound',
  panel: 'present',
  counts: {},
  workspaces: [],
  tasks: [],
  pendingDispatch: null,
  workSessions: [],
  messages: [],
  commanderBusy: false,
  commanderActivity: null,
  lastTurnId: 0,
  rotation: null,
  formerCommanders: [],
}
const acks = []
const fetchCalls = []
globalThis.fetch = async (url, init) => {
  fetchCalls.push({ url: String(url), init })
  if (String(url).includes('/commander/native/open-session/ack')) {
    acks.push(JSON.parse(String(init?.body ?? '{}')))
    return { ok: true, status: 200, json: async () => ({ ok: true }) }
  }
  return { ok: true, status: 200, json: async () => snapshot }
}
window.fetch = globalThis.fetch

class FakeEventSource {
  static all = []
  constructor(url) {
    this.url = String(url)
    this.readyState = 0
    this.listeners = new Map()
    FakeEventSource.all.push(this)
  }
  addEventListener(name, listener) { this.listeners.set(name, listener) }
  close() { this.readyState = 2 }
  emit(name, payload) { this.listeners.get(name)?.({ data: JSON.stringify(payload) }) }
}
globalThis.EventSource = FakeEventSource
window.EventSource = FakeEventSource

let loaded = null
window.__ModuleLoader__ = { load(options) { loaded = options } }
// eslint-disable-next-line no-new-func
new Function('window', readFileSync(clientPath, 'utf8'))(window)
check('bundle registers module', loaded?.id === 'dsh-commander')
const moduleExports = loaded.factory((id) => {
  if (id === 'react') return React
  if (id === 'react/jsx-runtime') return jsxRuntime
  if (id === '@deepseek-ai/dsh-client-ui-primitives') return { MarkdownText: () => null }
  throw new Error(`unexpected require: ${id}`)
})

function baseContext(service) {
  return {
    slots: {
      inject(_name, register) { return register() },
      register() { return () => {} },
    },
    effect(callback) { const dispose = callback(); return () => { if (typeof dispose === 'function') dispose() } },
    inject() { return () => {} },
    get(name) {
      if (name === 'uiWorkspace') return service
      return undefined
    },
    uiWorkspace: service,
  }
}

// 1) 正常路径：真实 apply + 真实 store + 真实 listener。
const opened = []
moduleExports.apply(baseContext({ openSession(sessionId) { opened.push(sessionId) } }))
check('main client opens exactly one EventSource', await waitFor(() => FakeEventSource.all.length === 1), String(FakeEventSource.all.length))
const mainSource = FakeEventSource.all[0]
check('main SSE is tagged as client=main', (mainSource?.url ?? '').includes('?client=main'), mainSource?.url)
mainSource?.emit('native.open-session', {
  requestId: 'req_open_main_harness',
  ackToken: 'ack-token-0123456789abcdef',
  sessionId: 'session-harness-1',
})
check('native.open-session calls uiWorkspace.openSession', await waitFor(() => opened.includes('session-harness-1')), JSON.stringify(opened))
check('main client acks switched with requestId/ackToken', await waitFor(() => acks.some(ack => ack.requestId === 'req_open_main_harness' && ack.ackToken === 'ack-token-0123456789abcdef' && ack.status === 'switched')), JSON.stringify(acks.at(-1)))
check('ack is posted to the host route', fetchCalls.some(call => call.url.includes('/commander/native/open-session/ack')))
mainSource?.emit('native.open-session', {
  requestId: 'req_open_main_harness',
  ackToken: 'ack-token-0123456789abcdef',
  sessionId: 'session-harness-1',
})
await sleep(30)
check('duplicate requestId is executed once', opened.filter(id => id === 'session-harness-1').length === 1, JSON.stringify(opened))
mainSource?.emit('native.open-session', { sessionId: 'missing-fields' })
await sleep(30)
check('malformed event is ignored', !acks.some(ack => ack.sessionId === 'missing-fields'))

// 2) uiWorkspace 缺失：ack ui_unavailable，让壳窗回退。
const missingAcks = []
globalThis.fetch = async (url, init) => {
  if (String(url).includes('/commander/native/open-session/ack')) missingAcks.push(JSON.parse(String(init?.body ?? '{}')))
  return { ok: true, status: 200, json: async () => snapshot }
}
window.fetch = globalThis.fetch
moduleExports.apply(baseContext(undefined))
const missingSource = FakeEventSource.all.at(-1)
missingSource?.emit('native.open-session', {
  requestId: 'req_open_main_missing_ui',
  ackToken: 'ack-token-0123456789abcdef',
  sessionId: 'session-harness-2',
})
check('missing uiWorkspace acks failed/ui_unavailable', await waitFor(() => missingAcks.some(ack => ack.requestId === 'req_open_main_missing_ui' && ack.status === 'failed' && ack.code === 'ui_unavailable')), JSON.stringify(missingAcks.at(-1)))

// 3) openSession 同步抛错：ack session_unavailable。
const throwAcks = []
globalThis.fetch = async (url, init) => {
  if (String(url).includes('/commander/native/open-session/ack')) throwAcks.push(JSON.parse(String(init?.body ?? '{}')))
  return { ok: true, status: 200, json: async () => snapshot }
}
window.fetch = globalThis.fetch
moduleExports.apply(baseContext({ openSession() { throw new Error('no such session') } }))
const throwSource = FakeEventSource.all.at(-1)
throwSource?.emit('native.open-session', {
  requestId: 'req_open_main_throw',
  ackToken: 'ack-token-0123456789abcdef',
  sessionId: 'session-harness-3',
})
check('sync openSession throw acks failed/session_unavailable', await waitFor(() => throwAcks.some(ack => ack.requestId === 'req_open_main_throw' && ack.status === 'failed' && ack.code === 'session_unavailable')), JSON.stringify(throwAcks.at(-1)))

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} checks passed`)
process.exit(passed === results.length ? 0 : 1)
