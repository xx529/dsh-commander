#!/usr/bin/env node
/**
 * 壳内任务面板 harness（role=panel，lib/window.js）。
 *
 * 锁本轮「点数字 → 壳内 panel」：气泡页 invoke('open_board') 后由 Rust 广播
 * `commander:board-open`，面板页切到 board 并滚动/高亮对应列；不触发 DSH、不代调 open_board。
 *
 * Requires react/react-dom/jsdom via DSH_COMMANDER_HARNESS_MODULES (see README).
 * Usage: node board-panel.mjs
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
  console.error(`[board-panel] missing optional dependency "jsdom": ${error.message}`)
  process.exit(2)
}
const source = readFileSync(windowPath, 'utf8')

const results = []
function check(name, condition, detail) {
  results.push({ name, ok: Boolean(condition) })
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function waitFor(predicate, attempts = 120) {
  for (let i = 0; i < attempts; i += 1) {
    if (predicate()) return true
    await sleep(20)
  }
  return false
}

const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', {
  runScripts: 'dangerously',
  url: 'http://127.0.0.1:55114/',
  pretendToBeVisual: true,
})
const { window } = dom
window.__COMMANDER_SHELL__ = { token: 'harness', locale: 'zh', role: 'panel', panel: true }

const snapshot = {
  ok: true,
  rev: 1,
  binding: { sessionId: 'sess_1', workspaceId: 'ws_1' },
  commanderStatus: 'bound',
  panel: 'absent',
  counts: {},
  workspaces: [{ id: 'ws_1', name: 'HtDot', path: '/tmp/htdot', allowed: true, summary: '', policy: 'inherit' }],
  tasks: [
    { id: 't_p', status: 'draft', title: '待派发任务', workspaceId: 'ws_1', updatedAt: 1 },
    { id: 't_q', status: 'queued', title: '待运行任务', workspaceId: 'ws_1', updatedAt: 1 },
    { id: 't_r', status: 'running', title: '运行中任务', workspaceId: 'ws_1', updatedAt: 1 },
    { id: 't_b', status: 'blocked', title: '受阻任务', workspaceId: 'ws_1', updatedAt: 1 },
    { id: 't_v', status: 'review', title: '待验收任务', workspaceId: 'ws_1', updatedAt: 1 },
    { id: 't_d', status: 'done', title: '已验收任务', workspaceId: 'ws_1', updatedAt: 1 },
  ],
  pendingDispatch: null,
  workSessions: [],
  messages: [],
  commanderBusy: false,
  commanderActivity: null,
  lastTurnId: 2,
  lastEventAt: 0,
  nativeShell: 'running',
  rotation: null,
  formerCommanders: [],
}
const requests = []
window.fetch = async (url, init = {}) => {
  requests.push({ url: String(url), method: init.method ?? 'GET', body: init.body ?? null })
  if (String(url).includes('/commander/config')) return { ok: true, status: 200, json: async () => ({ rev: 1, config: {} }) }
  return { ok: true, status: 200, json: async () => snapshot }
}
class FakeEventSource {
  static all = []
  constructor() {
    this.readyState = 0
    this.listeners = new Map()
    FakeEventSource.all.push(this)
    window.__eventSource = this
  }
  addEventListener(name, listener) { this.listeners.set(name, listener) }
  close() { this.readyState = 2 }
}
window.EventSource = FakeEventSource

const listeners = new Map()
const invokes = []
window.__TAURI__ = {
  core: { invoke: async (command, args) => { invokes.push({ command, args }) } },
  window: { getCurrentWindow: () => ({ startDragging: async () => {} }) },
  event: { listen: async (name, callback) => { listeners.set(name, callback); return () => {} } },
}
window.Element.prototype.animate = function animate() {
  return { playState: 'running', finished: Promise.resolve(), cancel() { this.playState = 'cancelled' } }
}
// BoardPage 的列定位会调 scrollIntoView；jsdom 没有，补成 no-op 以便断言 data-focus。
window.Element.prototype.scrollIntoView = function scrollIntoView() {}

window.eval(source)
const doc = window.document
const emitBoardOpen = (column) => {
  const listener = listeners.get('commander:board-open')
  if (listener === undefined) throw new Error('commander:board-open listener missing')
  listener({ payload: column })
}

check('panel page loads', await waitFor(() => doc.querySelector('.dshcn-panel') !== null))
check('panel opens exactly one EventSource', await waitFor(() => FakeEventSource.all.length === 1), String(FakeEventSource.all.length))
check('commander:board-open listener is wired', await waitFor(() => listeners.has('commander:board-open')), String(listeners.size))
check('panel starts in chat mode (no board)', doc.querySelector('.dshc-board') === null)

emitBoardOpen('running')
check('board-open renders the board', await waitFor(() => doc.querySelector('.dshc-board') !== null))
check('board-open focuses the requested column', await waitFor(() => {
  const column = doc.querySelector('.dshc-board-column[data-column="running"]')
  return column?.getAttribute('data-focus') === 'true'
}))
check('focused column is 运行中', await waitFor(() => {
  const title = doc.querySelector('.dshc-board-column[data-column="running"] .dshc-board-column-title')?.textContent ?? ''
  return title.includes('运行中')
}), doc.querySelector('.dshc-board-column[data-column="running"] .dshc-board-column-title')?.textContent ?? 'missing')

emitBoardOpen('review')
check('a second board-open re-focuses the new column', await waitFor(() =>
  doc.querySelector('.dshc-board-column[data-column="review"]')?.getAttribute('data-focus') === 'true'))

check('panel page never invokes open_board (Rust owns panel open)', invokes.every(row => row.command !== 'open_board'), invokes.map(row => row.command).join(','))
check('panel page never invokes focus_dsh', invokes.every(row => row.command !== 'focus_dsh'))
check('panel page never POSTs the old native board route', requests.every(row => !(row.method === 'POST' && row.url === '/commander/native/board')))
check('still exactly one EventSource after board-open', FakeEventSource.all.length === 1, String(FakeEventSource.all.length))

window.close()
const failed = results.filter(result => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length === 0 ? 0 : 1)
