#!/usr/bin/env node
/**
 * 看板悬停迟滞 harness（真实 `lib/client.js` + jsdom）：
 *
 * - 横穿卡片之间的 8px 空隙 10 次：离开卡片后 25ms 内进入下一张，锚点不得掉空
 *   （旧版逐卡 enter/leave 会在空隙里清空高亮，屏幕闪一下）。
 * - 快速扫过 5 张卡：每次进入都立即换成新锚点，仍逐个响应。
 * - 停在空隙超过迟滞（120ms）：高亮收起，不残留。
 * - 鼠标真正离开看板根节点：立即收起，不等迟滞。
 *
 * 只读测试：不连 Host、不发请求；输出事件日志到 stdout。
 * 用法：node board-hover.mjs [lib/client.js]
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
let JSDOM
try {
  JSDOM = req('jsdom').JSDOM
} catch (error) {
  console.error(`[board-hover] missing optional dependency "jsdom": ${error.message}`)
  console.error('[board-hover] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
  process.exit(2)
}

const { window } = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost/', pretendToBeVisual: true,
})
globalThis.window = window
globalThis.document = window.document
try { globalThis.navigator = window.navigator } catch { /* read-only */ }
for (const key of ['Node', 'Element', 'HTMLElement', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent']) {
  if (window[key] !== undefined) globalThis[key] = window[key]
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = req('react')
const { createRoot } = req('react-dom/client')
const { act } = React
const jsxRuntime = req('react/jsx-runtime')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')

let loaded = null
window.__ModuleLoader__ = { load(options) { loaded = options } }
// eslint-disable-next-line no-new-func
new Function('window', readFileSync(clientPath, 'utf8'))(window)
if (loaded?.id !== 'dsh-commander') throw new Error('client bundle did not register dsh-commander')
const moduleExports = loaded.factory(id => {
  if (id === 'react') return React
  if (id === 'react/jsx-runtime') return jsxRuntime
  if (id === '@deepseek-ai/dsh-client-ui-primitives') return { MarkdownText: ({ text }) => React.createElement('div', null, text) }
  throw new Error(`unexpected require: ${id}`)
})
const registrations = []
moduleExports.apply({
  slots: {
    inject(name, register) { return register() },
    register(options, component) { registrations.push({ options, component }); return () => {} },
  },
  effect(callback) { return callback() },
  get() { return undefined },
})
const board = registrations.find(entry => entry.options.name === 'main')
if (board === undefined) throw new Error('board slot not registered')
// 字典只用于文本；断言只看 data-* 状态。
const t = key => key

const now = Date.now()
const tasks = [
  { id: 'h_a', title: '需求卡 A', status: 'proposed', workspaceId: 'ws_1', requirement: '共享需求', priority: 'normal', updatedAt: now - 6_000, round: 1 },
  { id: 'h_b', title: '需求卡 B', status: 'proposed', workspaceId: 'ws_1', requirement: '共享需求', priority: 'normal', updatedAt: now - 5_000, round: 1 },
  { id: 'h_c', title: '会话卡 C', status: 'running', workspaceId: 'ws_1', primarySessionId: 'sess_shared', primarySessionTitle: '共享会话', priority: 'normal', updatedAt: now - 4_000, round: 1 },
  { id: 'h_d', title: '会话卡 D', status: 'running', workspaceId: 'ws_1', primarySessionId: 'sess_shared', primarySessionTitle: '共享会话', priority: 'normal', updatedAt: now - 3_000, round: 1 },
  { id: 'h_e', title: '孤立卡 E', status: 'blocked', workspaceId: 'ws_1', requirement: '独立需求', priority: 'normal', updatedAt: now - 2_000, round: 1 },
  { id: 'h_solo', title: '孤立卡 F', status: 'blocked', workspaceId: 'ws_1', primarySessionId: 'sess_solo', priority: 'normal', updatedAt: now - 1_000, round: 1 },
]
const view = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_1', workspaceId: 'ws_1', workspacePath: '/tmp/ws', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: {},
  workspaces: [{ id: 'ws_1', name: '悬停迟滞', path: '/tmp/ws', allowed: true, summary: '', policy: 'inherit' }],
  tasks, workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
}
const listeners = new Set()
const store = {
  getSnapshot: () => view,
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
  start() {}, dispose() {}, refresh: async () => {},
  getTaskDetail: async taskId => ({ ok: true, data: { task: view.tasks.find(row => row.id === taskId) ?? { id: taskId }, acceptance: [], timeline: [], sessions: [] } }),
  patchBoardTask: async () => ({ ok: true, data: {} }), archiveTask: async () => ({ ok: true, data: {} }),
  cancelTask: async () => ({ ok: true, data: {} }), restoreTask: async () => ({ ok: true, data: {} }),
  acceptTask: async () => ({ ok: true, data: {} }), reworkTask: async () => ({ ok: true, data: {} }),
  repairTaskReply: async () => ({ ok: true, data: {} }), pauseTask: async () => ({ ok: true, data: {} }),
}

const results = []
function check(name, condition, detail) {
  results.push({ name, ok: Boolean(condition) })
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

const rootContainer = document.createElement('div')
document.body.appendChild(rootContainer)
const root = createRoot(rootContainer)
await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
await act(async () => {})

const card = id => rootContainer.querySelector(`.dshc-board-card[data-task-id="${id}"]`)
const gap = () => rootContainer.querySelector('.dshc-board-column-body')
const anchor = () => rootContainer.querySelector('.dshc-board-card[data-anchor="true"]')?.getAttribute('data-task-id') ?? null
const dimCount = () => rootContainer.querySelectorAll('.dshc-board-card[data-card-dim="true"]').length
const log = []
function record(step, phase) {
  log.push({ step, phase, anchor: anchor(), dim: dimCount() })
}
async function enter(id) {
  const target = card(id)
  if (target === null) throw new Error(`missing card ${id}`)
  // React 19 的 enter 判定在 jsdom 里用无 relatedTarget 的 mouseover 最稳（与 interact.mjs 一致）。
  await act(async () => { target.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true })) })
  await act(async () => {})
}
async function leaveToGap(id) {
  const target = card(id)
  await act(async () => { target.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true, relatedTarget: gap() })) })
  await act(async () => {})
}

// 1) 正常速度横穿卡片间隙 10 次：每次 leave 后先检查锚点未掉空，再进入下一张。
let crossings = 0
let flicker = 0
for (let i = 0; i < 10; i += 1) {
  const from = i % 2 === 0 ? 'h_a' : 'h_b'
  const to = i % 2 === 0 ? 'h_b' : 'h_a'
  await enter(from)
  await leaveToGap(from)
  record(i + 1, 'leave-gap')
  if (anchor() !== from) flicker += 1
  await act(async () => { await sleep(25) })
  if (anchor() !== from) flicker += 1
  await enter(to)
  record(i + 1, 'enter-next')
  if (anchor() !== to) flicker += 1
  crossings += 1
}
check('10 gap crossings keep the highlight and never blink empty', flicker === 0 && anchor() === 'h_a',
  JSON.stringify({ crossings, flicker, anchor: anchor() }))
check('the two same-requirement cards are both lit and the other 4 dim during crossings',
  card('h_a').getAttribute('data-req-match') === 'true'
  && card('h_b').getAttribute('data-req-match') === 'true'
  && dimCount() === 4,
  JSON.stringify({ a: card('h_a').dataset.reqMatch, b: card('h_b').dataset.reqMatch, dim: dimCount() }))

// 2) 快速扫过 5 张：每次进入立即换锚点，事件日志按顺序逐个响应。
const sweep = ['h_a', 'h_b', 'h_c', 'h_d', 'h_e']
const seen = []
for (const id of sweep) {
  await enter(id)
  seen.push(anchor())
  record('sweep', id)
}
check('fast sweep across 5 cards responds to each card in order', seen.join('>') === sweep.join('>'),
  JSON.stringify({ seen }))
check('the isolated card only lights itself and dims the other 5',
  card('h_e').getAttribute('data-anchor') === 'true' && dimCount() === 5,
  JSON.stringify({ anchor: anchor(), dim: dimCount() }))

// 3) 停在空隙超过迟滞：自动收起，不残留高亮。
await leaveToGap('h_e')
record('gap-stay', 'leave-gap')
await act(async () => { await sleep(170) })
check('staying in the gap longer than the hysteresis clears the highlight',
  anchor() === null && dimCount() === 0, JSON.stringify({ anchor: anchor(), dim: dimCount() }))

// 4) 真正离开看板根节点：立即收起（不等 120ms）。
await enter('h_c')
check('hovering the session card gives both session cards a rail flag',
  card('h_c').getAttribute('data-session-match') === 'true'
  && card('h_d').getAttribute('data-session-match') === 'true',
  JSON.stringify({ c: card('h_c').dataset.sessionMatch, d: card('h_d').dataset.sessionMatch }))
const boardRoot = rootContainer.querySelector('.dshc-board')
await act(async () => {
  boardRoot.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }))
})
await act(async () => {})
check('leaving the board root clears immediately',
  anchor() === null && dimCount() === 0, JSON.stringify({ anchor: anchor(), dim: dimCount() }))

console.log(`HOVER_EVENTS ${JSON.stringify(log)}`)
await act(async () => { root.unmount() })
rootContainer.remove()
window.close()

const failed = results.filter(result => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length === 0 ? 0 : 1)
