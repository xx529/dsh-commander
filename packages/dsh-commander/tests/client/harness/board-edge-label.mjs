#!/usr/bin/env node
/**
 * 依赖连线档位标签 harness（真实 `lib/client.js` + jsdom）：
 *  - hover/聚焦卡片时，连线中点附近显示「验收后 / 报告后」文字标签（与 chip/抽屉同文案）；
 *  - 标签盒子留在看板可视区内，不压任何卡片内容框；
 *  - 覆盖层宽度 < 640（570 档）退化为单字符号 ✓ / ◐；
 *  - 布局变化（layoutKey/卡片位置）后标签重算；隐藏列后跳过锚点，恢复后重新出现。
 *
 * 只读测试：不连 Host、不发请求。
 * 用法：node board-edge-label.mjs [lib/client.js]
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fallbackTranslate } from '../../../src/client/locales.ts'
import { STYLES } from '../../../src/client/styles.ts'
import { WINDOW_STYLES } from '../../../src/client/window-styles.ts'

const here = dirname(fileURLToPath(import.meta.url))
function depRequire() {
  const modules = process.env.DSH_COMMANDER_HARNESS_MODULES
  if (modules !== undefined && modules !== '') return createRequire(resolve(modules, 'harness-anchor.cjs'))
  return createRequire(fileURLToPath(import.meta.url))
}
const req = depRequire()
function load(name) {
  try { return req(name) } catch (error) {
    console.error(`[board-edge-label] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-edge-label] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
    process.exit(2)
  }
}

const { JSDOM } = load('jsdom')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost/', pretendToBeVisual: true,
})
const { window } = dom
globalThis.window = window
globalThis.document = window.document
try { globalThis.navigator = window.navigator } catch { /* read-only */ }
for (const key of ['Node', 'Element', 'HTMLElement', 'Event', 'MouseEvent', 'CustomEvent', 'getComputedStyle']) {
  if (window[key] !== undefined) globalThis[key] = window[key]
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 })
Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 900 })
window.matchMedia = query => ({
  matches: String(query).includes('max-width') && window.innerWidth <= 640,
  media: String(query), onchange: null,
  addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false },
})

const React = load('react')
const { createRoot } = load('react-dom/client')
const { act } = React
const jsxRuntime = load('react/jsx-runtime')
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
const t = (key, vars) => fallbackTranslate(key, vars)

const checks = []
const check = (id, ok, detail = '') => { checks.push({ id, ok: Boolean(ok), detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail === '' ? '' : ` — ${detail}`}`) }
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve() })

const now = Date.now()
const base = { workspaceId: 'ws-a', priority: 'normal', round: 1, createdAt: now - 90_000, updatedAt: now - 9_000 }
// 三个互不相连的组件，避免 closure 把别的边带进来：
// A 同列验收后 p1→p2；B 跨列 d1←r1（验收后）+ d1←r2（报告后）；C 同列报告后 r3→r4。
const tasks = [
  { ...base, id: 'task_p1', title: '梳理导出需求', status: 'proposed', dependsOn: [], waitingFor: [], dependencyEdges: [] },
  {
    ...base, id: 'task_p2', title: '补充回滚步骤', status: 'proposed', dependsOn: ['task_p1'], waitingFor: ['task_p1'],
    dependencyEdges: [{ taskId: 'task_p1', title: '梳理导出需求', status: 'proposed', mode: 'done', explicit: false, state: 'waiting-accept' }],
  },
  {
    ...base, id: 'task_d1', title: '推送代码', status: 'proposed', dependsOn: ['task_r1', 'task_r2'], waitingFor: ['task_r1', 'task_r2'],
    dependencyEdges: [
      { taskId: 'task_r1', title: '重构导出流程', status: 'running', mode: 'done', explicit: false, state: 'waiting-accept' },
      { taskId: 'task_r2', title: '接入新导出链路', status: 'running', mode: 'report', explicit: true, state: 'waiting-report' },
    ],
  },
  { ...base, id: 'task_r1', title: '重构导出流程', status: 'running', dependsOn: [], waitingFor: [], dependencyEdges: [] },
  { ...base, id: 'task_r2', title: '接入新导出链路', status: 'running', dependsOn: [], waitingFor: [], dependencyEdges: [] },
  { ...base, id: 'task_r3', title: '补齐回滚脚本', status: 'running', dependsOn: [], waitingFor: [], dependencyEdges: [] },
  {
    ...base, id: 'task_r4', title: '演练回滚脚本', status: 'running', dependsOn: ['task_r3'], waitingFor: ['task_r3'],
    dependencyEdges: [{ taskId: 'task_r3', title: '补齐回滚脚本', status: 'running', mode: 'report', explicit: true, state: 'waiting-report' }],
  },
]
const detailOf = row => ({ task: { ...row }, acceptance: [], timeline: [], sessions: [], reportMaterials: [] })
const view = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_commander', workspaceId: 'ws-a', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: { proposed: 2, running: 4 },
  workspaces: [{ id: 'ws-a', name: 'dsh-commander', path: '/tmp/a', allowed: true, summary: '', policy: 'inherit' }],
  tasks, workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
}
const listeners = new Set()
let state = view
const store = {
  getSnapshot: () => state,
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
  notify(next) { state = { ...state, ...next }; for (const listener of [...listeners]) listener() },
  start() {}, dispose() {}, refresh: async () => {},
  send: async () => ({ ok: true }), sendInjection: async () => ({ ok: true }),
  loadConfig: async () => {}, listSessions: async () => ({ ok: true, data: { sessions: [], truncated: false } }),
  bind: async () => ({ ok: true, data: {} }), saveConfig: async () => ({ ok: true, data: {} }),
  saveWorkspaces: async () => ({ ok: true, data: [] }), testJev: async () => ({ ok: true, data: { ok: true } }),
  patchBoardTask: async () => ({ ok: true, data: {} }), archiveTask: async () => ({ ok: true, data: {} }),
  cancelTask: async () => ({ ok: true, data: {} }), restoreTask: async () => ({ ok: true, data: {} }),
  acceptTask: async () => ({ ok: true, data: {} }), reworkTask: async () => ({ ok: true, data: {} }),
  repairTaskReply: async () => ({ ok: true, data: {} }), setDependencyUnlock: async () => ({ ok: true, data: {} }),
  getTaskDetail: async taskId => ({ ok: true, data: detailOf((state.tasks ?? []).find(row => row.id === taskId) ?? { id: taskId }) }),
  clearNotice() {}, setEntryPosition() {}, saveEntryPos: async () => {},
}
const TOKENS = `${WINDOW_STYLES}\n${STYLES}\nhtml, body { margin: 0; height: 100%; }\nbody { background: var(--dsw-alias-bg-base); }\n#root { height: 100vh; }\n`
const style = document.createElement('style')
style.textContent = TOKENS
document.head.appendChild(style)
const container = document.createElement('div')
document.body.appendChild(container)
const root = createRoot(container)
await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
await flush()

const cardEl = id => container.querySelector(`.dshc-board-card[data-task-id="${id}"]`)
const boardWrap = container.querySelector('.dshc-board-columns-wrap')
const RECTS = {
  task_p1: { left: 20, top: 40, width: 180, height: 120 },
  task_p2: { left: 20, top: 168, width: 180, height: 120 },
  task_d1: { left: 20, top: 296, width: 180, height: 120 },
  task_r1: { left: 232, top: 40, width: 180, height: 120 },
  task_r2: { left: 232, top: 168, width: 180, height: 120 },
  task_r3: { left: 232, top: 296, width: 180, height: 120 },
  task_r4: { left: 232, top: 424, width: 180, height: 120 },
}
const stubRect = (element, rect) => {
  element.getBoundingClientRect = () => ({
    left: rect.left, top: rect.top, width: rect.width, height: rect.height,
    right: rect.left + rect.width, bottom: rect.top + rect.height, x: rect.left, y: rect.top,
    toJSON() { return this },
  })
}
const stubAll = () => {
  for (const [id, rect] of Object.entries(RECTS)) {
    const element = cardEl(id)
    if (element !== null) stubRect(element, rect)
  }
}
Object.defineProperty(boardWrap, 'clientWidth', { configurable: true, value: 900 })
Object.defineProperty(boardWrap, 'clientHeight', { configurable: true, value: 600 })
stubRect(boardWrap, { left: 0, top: 0, width: 900, height: 600 })
stubAll()

const focusCard = async id => { await act(async () => { cardEl(id)?.focus() }); await flush() }
const blurCard = async id => { await act(async () => { cardEl(id)?.blur() }); await flush() }
const labelBoxes = () => [...container.querySelectorAll('.dshc-dep-label')].map(element => {
  const transform = element.getAttribute('transform') ?? ''
  const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(transform)
  const width = Number(element.getAttribute('data-label-width'))
  const height = Number(element.getAttribute('data-label-height'))
  const x = match === null ? Number.NaN : Number(match[1])
  const y = match === null ? Number.NaN : Number(match[2])
  return {
    element, x, y, width, height, text: element.getAttribute('data-dep-label'),
    tier: element.getAttribute('data-tier'), mode: element.getAttribute('data-mode'),
    left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2,
  }
})
const CONTENT = Object.entries(RECTS).map(([id, rect]) => ({
  id, left: rect.left + 12, right: rect.left + rect.width - 12, top: rect.top + 10, bottom: rect.top + rect.height - 10,
}))
const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
const labelsStayClear = boxes => boxes.every(box =>
  box.left >= 0 && box.right <= 900 && box.top >= 0 && box.bottom <= 600
  && CONTENT.every(content => !overlaps(box, content)))
const textOf = boxes => boxes.map(box => box.text).sort().join('|')

// 1) 跨列 hover：验收后 + 报告后两条标签
await focusCard('task_d1')
let boxes = labelBoxes()
check('hover 跨列链画出两条依赖连线', container.querySelectorAll('.dshc-dep-edge').length === 2, String(container.querySelectorAll('.dshc-dep-edge').length))
check('跨列链显示两条档位标签', boxes.length === 2, String(boxes.length))
check('标签文案与 chip/抽屉一致（验收后 / 报告后）', textOf(boxes) === ['报告后', '验收后'].sort().join('|'), textOf(boxes))
check('宽屏标签使用整词档位', boxes.every(box => box.tier === 'full'), boxes.map(box => box.tier).join(','))
check('标签档位词与 chip long / 抽屉 gate 文案逐字相同',
  boxes.find(box => box.mode === 'done')?.text === fallbackTranslate('board.card.depModeDone')
  && fallbackTranslate('board.card.depModeDone') === fallbackTranslate('board.gate.done')
  && boxes.find(box => box.mode === 'report')?.text === fallbackTranslate('board.card.depModeReport')
  && fallbackTranslate('board.card.depModeReport') === fallbackTranslate('board.gate.report'))
check('标签盒不压卡片内容、不越出看板可视区', labelsStayClear(boxes), JSON.stringify(boxes.map(box => [box.text, Math.round(box.left), Math.round(box.top)])))

// 2) 同列 hover：纵向连线标签落在两卡之间的空隙
await focusCard('task_p2')
boxes = labelBoxes()
check('同列验收后档显示单条标签', boxes.length === 1 && boxes[0].text === '验收后' && boxes[0].mode === 'done', textOf(boxes))
check('同列标签不压上下卡片内容', labelsStayClear(boxes))
await focusCard('task_r4')
boxes = labelBoxes()
check('同列报告后档显示单条绿色标签', boxes.length === 1 && boxes[0].text === '报告后' && boxes[0].mode === 'report', textOf(boxes))
check('同列报告后标签不压卡片内容', labelsStayClear(boxes))

// 3) 570 档：覆盖层宽度 < 640 → 单字符号
await blurCard('task_r4')
Object.defineProperty(boardWrap, 'clientWidth', { configurable: true, value: 570 })
stubRect(boardWrap, { left: 0, top: 0, width: 570, height: 600 })
await act(async () => { store.notify({ rev: 2 }) })
await focusCard('task_d1')
boxes = labelBoxes()
check('570 档标签退化为单字符号', boxes.length === 2 && boxes.every(box => box.tier === 'glyph'), boxes.map(box => `${box.tier}:${box.text}`).join(','))
check('570 档符号与 chip compact 一致（✓ / ◐）', textOf(boxes) === ['◐', '✓'].sort().join('|'), textOf(boxes))
check('570 档标签仍在可视区内且不压内容', boxes.every(box => box.left >= 0 && box.right <= 570 && CONTENT.every(content => !overlaps(box, content))))

// 4) 布局变化（卡片上下移动）后标签重算
Object.defineProperty(boardWrap, 'clientWidth', { configurable: true, value: 900 })
stubRect(boardWrap, { left: 0, top: 0, width: 900, height: 600 })
await act(async () => { store.notify({ rev: 3 }) })
await focusCard('task_d1')
const before = labelBoxes().map(box => Math.round(box.y)).sort((a, b) => a - b)
RECTS.task_r1 = { ...RECTS.task_r1, top: 60 }
stubAll()
await act(async () => { store.notify({ rev: 4 }) })
const after = labelBoxes().map(box => Math.round(box.y)).sort((a, b) => a - b)
check('卡片位置变化后标签坐标随 layoutKey 重算', before.join(',') !== after.join(','), `${before.join(',')} → ${after.join(',')}`)
check('重算后的标签仍不压卡片内容', labelsStayClear(labelBoxes()))

// 5) 隐藏列：整列卡片移出 DOM → 对应锚点与标签跳过；恢复后重算回来
await focusCard('task_d1')
const hideRunning = container.querySelector('.dshc-board-column[data-column="running"] .dshc-board-column-hide')
await act(async () => { hideRunning?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await flush()
check('隐藏运行中列后不残留连线/标签', container.querySelectorAll('.dshc-dep-edge').length === 0 && labelBoxes().length === 0,
  `${String(container.querySelectorAll('.dshc-dep-edge').length)} edge / ${String(labelBoxes().length)} label`)
const restore = container.querySelector('.dshc-board-filter-restore')
await act(async () => { restore?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await flush()
stubAll()
// 隐藏列时 toggleHidden 已把 hover 清空，但 d1 仍是 activeElement；先失焦再重新聚焦。
await blurCard('task_d1')
await act(async () => { await new Promise(resolve => setTimeout(resolve, 160)) })
await focusCard('task_d1')
check('恢复列后标签重新出现且仍避让内容', labelBoxes().length === 2 && labelsStayClear(labelBoxes()), `${String(labelBoxes().length)} label`)

// 6) 无 hover：不画连线与标签（悬停迟滞 HOVER_CLEAR_MS=120 后清空）
await blurCard('task_d1')
await act(async () => { await new Promise(resolve => setTimeout(resolve, 180)) })
check('离开悬停后覆盖层与标签清空', container.querySelectorAll('.dshc-dep-edge').length === 0 && labelBoxes().length === 0)

const failed = checks.filter(entry => !entry.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
await act(async () => { root.unmount() })
container.remove()
process.exit(failed.length === 0 ? 0 : 1)
