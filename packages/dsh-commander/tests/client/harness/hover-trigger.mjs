#!/usr/bin/env node
/**
 * 未打开态悬停唤起快捷输入的 harness（针对构建后的 lib/window.js，role=ball）。
 *
 * 锁两件事：
 *   1) 原生 `commander:ball-hover` 到达时，球窗除了加 hover 样式，还会主动调
 *      `set_quick_input(true)`——原生 watcher 的 120ms 主路径之外的第二条路；
 *   2) 原生 hover 事件缺失时，DOM 的 pointerover（React 的 onPointerEnter 来源）
 *      仍能触发同一条唤起路径；
 *   3) 面板已展开时不再触发，避免打开面板后鼠标扫过球又弹输入框。
 *
 * Requires react/react-dom/jsdom via `DSH_COMMANDER_HARNESS_MODULES` (see README).
 * Usage: node hover-trigger.mjs
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const windowPath = resolve(here, '../../../lib/window.js')

function depRequire() {
  const modules = process.env.DSH_COMMANDER_HARNESS_MODULES
  if (modules !== undefined && modules !== '') return createRequire(resolve(modules, 'harness-anchor.cjs'))
  return createRequire(fileURLToPath(import.meta.url))
}
const req = depRequire()
let JSDOM
try {
  JSDOM = req('jsdom').JSDOM
} catch (error) {
  console.error(`[hover-trigger] missing optional dependency "jsdom": ${error.message}`)
  process.exit(2)
}

const results = []
function check(name, condition, detail) {
  results.push({ name, ok: Boolean(condition) })
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}
const sleep = ms => new Promise(resolvePromise => setTimeout(resolvePromise, ms))
async function waitFor(predicate) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (predicate()) return true
    await sleep(20)
  }
  return false
}

const snapshot = {
  ok: true, rev: 1, binding: { sessionId: 'sess_1', workspaceId: 'ws_1' }, commanderStatus: 'bound', panel: 'absent',
  counts: {}, workspaces: [], tasks: [], pendingDispatch: null, workSessions: [], messages: [],
  commanderBusy: false, commanderActivity: null, lastTurnId: 1, lastEventAt: 0, nativeShell: 'running',
  rotation: null, formerCommanders: [],
}

const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', {
  runScripts: 'dangerously',
  url: 'http://127.0.0.1:55112/',
  pretendToBeVisual: true,
})
const { window } = dom
window.__COMMANDER_SHELL__ = { token: 'harness', locale: 'zh', role: 'ball' }
window.fetch = async url => (String(url).includes('/commander/native/')
  ? { ok: true, status: 200, json: async () => ({ approvals: [], questions: [] }) }
  : String(url).includes('/commander/config')
    ? { ok: true, status: 200, json: async () => ({ config: { ui: {} } }) }
    : { ok: true, status: 200, json: async () => snapshot })
class FakeEventSource {
  constructor() { this.listeners = new Map(); window.__eventSource = this }
  addEventListener(name, listener) { this.listeners.set(name, listener) }
  close() {}
}
window.EventSource = FakeEventSource

const listeners = new Map()
const invokes = []
window.__TAURI__ = {
  core: {
    invoke: async (command, args) => {
      invokes.push({ command, args })
      return null
    },
  },
  window: { getCurrentWindow: () => ({ startDragging: async () => {} }) },
  event: { listen: async (name, callback) => { listeners.set(name, callback); return () => {} } },
}
window.eval(readFileSync(windowPath, 'utf8'))

const doc = window.document
const ball = () => doc.querySelector('.dshcn-ball')
const quickCalls = () => invokes.filter(call => call.command === 'set_quick_input' && call.args?.open === true)
const emitTauri = (name, payload) => {
  const listener = listeners.get(name)
  if (listener === undefined) throw new Error(`${name} listener missing`)
  listener({ payload })
}

check('ball window renders the ball', await waitFor(() => ball() !== null))
check('ball hover listener is wired', await waitFor(() => listeners.has('commander:ball-hover')), [...listeners.keys()].join(','))

const beforeNative = quickCalls().length
emitTauri('commander:ball-hover', true)
check('native ball-hover opens the quick input from the ball window', await waitFor(() => quickCalls().length > beforeNative), JSON.stringify(quickCalls().at(-1)))
check('ball gets the is-hover class from the same event', await waitFor(() => ball()?.classList.contains('is-hover') === true))
emitTauri('commander:ball-hover', false)
check('leaving hover clears the is-hover class', await waitFor(() => ball()?.classList.contains('is-hover') === false))

const beforePointer = quickCalls().length
ball()?.dispatchEvent(new window.MouseEvent('pointerover', { bubbles: true, relatedTarget: null }))
check('pointerover fallback opens the quick input when the native event is missing', await waitFor(() => quickCalls().length > beforePointer), JSON.stringify(quickCalls().at(-1)))
ball()?.dispatchEvent(new window.MouseEvent('pointerout', { bubbles: true, relatedTarget: doc.body }))
check('pointerout clears the fallback hover state', await waitFor(() => ball()?.classList.contains('is-hover') === false))

// 面板已展开：鼠标扫过球不应再弹输入框。
emitTauri('commander:mode', true)
await sleep(30)
const beforeExpanded = quickCalls().length
emitTauri('commander:ball-hover', true)
ball()?.dispatchEvent(new window.MouseEvent('pointerover', { bubbles: true, relatedTarget: null }))
await sleep(260)
check('expanded panel suppresses the hover quick input', quickCalls().length === beforeExpanded, `${quickCalls().length - beforeExpanded} unexpected call(s)`)

window.close()
const failed = results.filter(result => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length === 0 ? 0 : 1)
