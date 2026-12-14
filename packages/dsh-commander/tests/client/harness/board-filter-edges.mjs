#!/usr/bin/env node
/**
 * 看板筛选后的依赖连线同步 harness（真实 `lib/client.js` + jsdom）。
 *
 * 覆盖：
 *  - hover 卡片时按当前可见卡片画依赖连线（扇出 3 条）；
 *  - 关键词筛选隐藏一个依赖 → 只保留仍可见两端的边，无悬空线；
 *  - 隐藏锚点 / 空结果 / 只显示单卡片 → 0 条边；
 *  - 恢复筛选 → 连线完整回来且坐标对齐当前卡片矩形；
 *  - 密度切换导致卡片位移 → 连线重算对齐；
 *  - 隐藏列再恢复后，新列滚动容器滚动仍重算连线（旧监听不漏绑）。
 *
 * 用法：node board-filter-edges.mjs [lib/client.js]
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fallbackTranslate } from '../../../src/client/locales.ts'
import { STYLES } from '../../../src/client/styles.ts'
import { WINDOW_STYLES } from '../../../src/client/window-styles.ts'
import { dependencyEdgePath } from '../../../src/client/board.ts'

const here = dirname(fileURLToPath(import.meta.url))
function depRequire() {
  const modules = process.env.DSH_COMMANDER_HARNESS_MODULES
  if (modules !== undefined && modules !== '') return createRequire(resolve(modules, 'harness-anchor.cjs'))
  return createRequire(fileURLToPath(import.meta.url))
}
const req = depRequire()
function load(name) {
  try { return req(name) } catch (error) {
    console.error(`[board-filter-edges] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-filter-edges] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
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
for (const key of ['Node', 'Element', 'HTMLElement', 'HTMLInputElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'CustomEvent', 'getComputedStyle']) {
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
const wait = (ms = 30) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)) })

const now = Date.now()
const base = { workspaceId: 'ws-a', priority: 'normal', round: 1, createdAt: now - 90_000, updatedAt: now - 9_000 }
const tasks = [
  {
    ...base, id: 'task_target', title: 'KEEP_TARGET', requirement: 'req_keep', status: 'proposed',
    dependsOn: ['dep_a', 'dep_b', 'dep_c'], waitingFor: ['dep_a', 'dep_b'], gatingWaitingFor: ['dep_a', 'dep_b'],
    dependencyEdges: [
      { taskId: 'dep_a', title: 'KEEP_DEP_A', status: 'running', mode: 'done', explicit: false, state: 'waiting-accept' },
      { taskId: 'dep_b', title: 'HIDE_DEP_B', status: 'review', mode: 'report', explicit: true, state: 'waiting-report' },
      { taskId: 'dep_c', title: 'KEEP_DEP_C', status: 'done', mode: 'done', explicit: false, state: 'done' },
    ],
  },
  { ...base, id: 'dep_a', title: 'KEEP_DEP_A', requirement: 'req_keep', status: 'running', dependsOn: [], waitingFor: [], dependencyEdges: [] },
  { ...base, id: 'dep_b', title: 'HIDE_DEP_B', requirement: 'req_hide', status: 'review', dependsOn: [], waitingFor: [], dependencyEdges: [] },
  { ...base, id: 'dep_c', title: 'KEEP_DEP_C', requirement: 'req_keep', status: 'done', dependsOn: [], waitingFor: [], dependencyEdges: [] },
  { ...base, id: 'solo', title: 'SOLO_ONLY', requirement: 'req_solo', status: 'running', dependsOn: [], waitingFor: [], dependencyEdges: [] },
]
const detailOf = row => ({ task: { ...row }, acceptance: [], timeline: [], sessions: [], reportMaterials: [] })
const view = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_commander', workspaceId: 'ws-a', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: {},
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
  setTaskDependencies: async () => ({ ok: true, data: {} }),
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

const q = selector => container.querySelector(selector)
const qa = selector => [...container.querySelectorAll(selector)]
const cardEl = id => q(`.dshc-board-card[data-task-id="${id}"]`)
const boardWrap = q('.dshc-board-columns-wrap')
const RECTS = {
  task_target: { left: 20, top: 40, width: 180, height: 120 },
  dep_a: { left: 232, top: 40, width: 180, height: 120 },
  dep_b: { left: 232, top: 180, width: 180, height: 120 },
  dep_c: { left: 232, top: 320, width: 180, height: 120 },
  solo: { left: 444, top: 40, width: 180, height: 120 },
}
const boxOf = id => {
  const rect = RECTS[id]
  return { left: rect.left, right: rect.left + rect.width, top: rect.top, bottom: rect.top + rect.height }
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
const click = async element => { await act(async () => { element?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) }); await flush() }
const setKeyword = async value => {
  const input = q('.dshc-board-filter-input')
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  await act(async () => {
    setter.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await flush()
}
const edgeKeys = () => qa('.dshc-dep-edge').map(el => el.getAttribute('data-edge-key')).sort()
const edgePath = key => q(`.dshc-dep-edge[data-edge-key="${key}"]`)?.getAttribute('d') ?? null
const expectedPath = (depId, taskId) => dependencyEdgePath(boxOf(depId), boxOf(taskId))
const cardIds = () => qa('.dshc-board-card[data-task-id]').map(el => el.dataset.taskId).sort()

// 1) 初始 hover：扇出 3 条连线，坐标对齐
await focusCard('task_target')
check('hover 目标卡画出 3 条扇出依赖边', edgeKeys().join(',') === ['dep_a->task_target', 'dep_b->task_target', 'dep_c->task_target'].join(','), edgeKeys().join(','))
check('初始边坐标对齐卡片矩形', edgeKeys().every(key => {
  const [depId, taskId] = key.split('->')
  return edgePath(key) === expectedPath(depId, taskId)
}))

// 2) 筛选隐藏一个依赖：仅移除对应边，不残留悬空线
await setKeyword('KEEP')
check('筛选后只渲染匹配卡片', cardIds().join(',') === ['dep_a', 'dep_c', 'task_target'].join(','), cardIds().join(','))
check('筛选隐藏 dep_b 后不残留它的连线', edgeKeys().join(',') === ['dep_a->task_target', 'dep_c->task_target'].join(','), edgeKeys().join(','))
check('筛选后保留的边仍对齐当前卡片', edgeKeys().every(key => {
  const [depId, taskId] = key.split('->')
  return edgePath(key) === expectedPath(depId, taskId)
}) && edgeKeys().length === 2)

// 3) 隐藏锚点 / 空结果 / 单卡片
await setKeyword('DEP')
check('筛选隐藏锚点后无任何连线', cardIds().join(',') === ['dep_a', 'dep_b', 'dep_c'].join(',') && edgeKeys().length === 0, `${cardIds().join(',')} / ${edgeKeys().length}`)
await setKeyword('NO_SUCH_TASK')
check('空结果卡片与连线都为空', cardIds().length === 0 && edgeKeys().length === 0)
await setKeyword('SOLO_ONLY')
check('单卡片结果无悬空线', cardIds().join(',') === 'solo', cardIds().join(','))
await focusCard('solo')
check('单卡片 hover 无依赖边', edgeKeys().length === 0)
await blurCard('solo')

// 4) 清空筛选恢复：连线完整回来且重新对齐
await click(q('.dshc-board-filter-clear'))
await flush()
stubAll()
await focusCard('task_target')
check('清空筛选后 3 条边完整恢复', edgeKeys().join(',') === ['dep_a->task_target', 'dep_b->task_target', 'dep_c->task_target'].join(','), edgeKeys().join(','))
check('恢复后每条边端点对齐当前卡片', edgeKeys().every(key => {
  const [depId, taskId] = key.split('->')
  return edgePath(key) === expectedPath(depId, taskId)
}))

// 5) 布局变化（密度切换导致卡片位移）：连线重算对齐
RECTS.dep_a = { ...RECTS.dep_a, top: 120 }
stubAll()
await click(q('.dshc-board-density-option[data-density="compact"]'))
await flush()
check('密度切换后连线按新位置重算', edgePath('dep_a->task_target') === expectedPath('dep_a', 'task_target'),
  `${String(edgePath('dep_a->task_target'))} vs ${String(expectedPath('dep_a', 'task_target'))}`)

// 6) 隐藏列再恢复：新列滚动容器滚动时仍重算
await click(q('.dshc-board-column[data-column="done"] .dshc-board-column-hide'))
await flush()
await blurCard('task_target')
await focusCard('task_target')
check('隐藏含 dep_c 的列后只剩两条可见边', edgeKeys().join(',') === ['dep_a->task_target', 'dep_b->task_target'].join(','), edgeKeys().join(','))
await click(q('.dshc-board-filter-restore'))
await flush()
stubAll()
await blurCard('task_target')
await focusCard('task_target')
check('恢复隐藏列后三条边重新出现', edgeKeys().join(',') === ['dep_a->task_target', 'dep_b->task_target', 'dep_c->task_target'].join(','), edgeKeys().join(','))
RECTS.dep_c = { ...RECTS.dep_c, top: 420 }
stubAll()
const doneBody = q('.dshc-board-column[data-column="done"] .dshc-board-column-body')
await act(async () => { doneBody?.dispatchEvent(new window.Event('scroll')) })
await wait(30)
check('恢复列后的滚动容器滚动仍重算连线', edgePath('dep_c->task_target') === expectedPath('dep_c', 'task_target'),
  `${String(edgePath('dep_c->task_target'))} vs ${String(expectedPath('dep_c', 'task_target'))}`)

const failed = checks.filter(entry => !entry.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
await act(async () => { root.unmount() })
container.remove()
process.exit(failed.length === 0 ? 0 : 1)
