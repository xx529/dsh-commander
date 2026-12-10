#!/usr/bin/env node
/**
 * 看板卡片密度（详细 / 紧凑）harness：jsdom + 真实 lib/client.js。
 *
 * 断言：
 *   1. 默认详细：筛选栏右侧有「详细 | 紧凑」分段控件，卡片仍是三段身份 + 底行。
 *   2. 切紧凑：每张卡只剩标题（单行 tooltip）与工作区 chip；需求/会话/底行/依赖/
 *      徽标/操作按钮都不渲染；未读描边等不占内容位的状态保留。
 *   3. 切换不影响筛选与排序：先按工作区筛到 4 张，再切密度，可见卡数量与列内顺序不变，
 *      筛选 select 的值与工作区 chip 的激活态也不变。
 *   4. 持久化：localStorage `dshc:board-density:v1` 写入 compact；重新挂载后仍是紧凑。
 *   5. 两种形态：主面板与右侧栏页签同时挂载时，任一侧切换通过自定义事件同步另一侧；
 *      两侧卡片都按同一密度渲染。
 *   6. 紧凑卡点击仍打开任务详情。
 *
 * 用法：node board-density.mjs [lib/client.js]
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fallbackTranslate } from '../../../src/client/locales.ts'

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
    console.error(`[board-density] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-density] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see README.md')
    process.exit(2)
  }
}

const { JSDOM } = load('jsdom')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
})
const { window } = dom
globalThis.window = window
globalThis.document = window.document
try { globalThis.navigator = window.navigator } catch { /* read-only */ }
for (const key of ['Node', 'Element', 'HTMLElement', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent', 'StorageEvent']) {
  if (window[key] !== undefined) globalThis[key] = window[key]
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
window.localStorage.clear()

const React = load('react')
const { createRoot } = load('react-dom/client')
const { act } = React

const results = []
function check(name, condition, detail) {
  results.push({ name, ok: Boolean(condition) })
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
async function waitFor(predicate, attempts = 80) {
  for (let i = 0; i < attempts; i += 1) {
    if (predicate()) return true
    await sleep(20)
  }
  return false
}

// ---- load bundle ----------------------------------------------------------
let loaded = null
window.__ModuleLoader__ = { load(options) { loaded = options } }
// eslint-disable-next-line no-new-func
new Function('window', readFileSync(clientPath, 'utf8'))(window)
check('bundle registers module', loaded?.id === 'dsh-commander')
const jsxRuntime = load('react/jsx-runtime')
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

// ---- fake store -----------------------------------------------------------
const now = Date.now()
const tasks = [
  { id: 't_p', title: '待派发任务', status: 'draft', workspaceId: 'ws_1', priority: 'normal', round: 1, updatedAt: now - 1_000, createdAt: now - 1_000 },
  { id: 't_q', title: '待运行任务', status: 'queued', workspaceId: 'ws_1', priority: 'normal', round: 1, updatedAt: now - 2_000, createdAt: now - 2_000 },
  { id: 't_r', title: '运行中任务', status: 'running', workspaceId: 'ws_1', priority: 'high', round: 2, updatedAt: now - 3_000, createdAt: now - 3_000, primarySessionId: 'sess_a', primarySessionTitle: '登录问题排查' },
  { id: 't_b', title: '受阻任务', status: 'blocked', workspaceId: 'ws_2', priority: 'low', round: 1, updatedAt: now - 4_000, createdAt: now - 4_000 },
  { id: 't_v', title: '待验收任务', status: 'review', workspaceId: 'ws_2', priority: 'urgent', round: 3, updatedAt: now - 5_000, createdAt: now - 5_000 },
  { id: 't_d', title: '已验收任务', status: 'done', workspaceId: 'ws_1', priority: 'normal', round: 1, updatedAt: now - 6_000, createdAt: now - 6_000 },
]
const view = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_1', workspaceId: 'ws_1', workspacePath: '/tmp/ws' },
  commanderStatus: 'bound', panel: 'present', counts: {},
  workspaces: [
    { id: 'ws_1', name: 'HtDot', path: '/tmp/htdot', allowed: true, summary: '', policy: 'inherit' },
    { id: 'ws_2', name: 'Research', path: '/tmp/research', allowed: true, summary: '', policy: 'inherit' },
  ],
  tasks, workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
}
const listeners = new Set()
const store = {
  getSnapshot: () => view,
  subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
  start() {}, dispose() {}, refresh: async () => {},
  loadArchive: async () => ({ ok: true, data: { tasks: [], nextCursor: null, total: 0, summary: { archivedCount: 0, cancelledCount: 0, last30dCount: 0 }, months: [] } }),
  getTaskDetail: async taskId => ({ ok: true, data: { task: view.tasks.find(row => row.id === taskId) ?? { id: taskId }, acceptance: [], timeline: [], sessions: [] } }),
  patchBoardTask: async () => ({ ok: true, data: {} }),
  archiveTask: async () => ({ ok: true, data: {} }),
  cancelTask: async () => ({ ok: true, data: {} }),
  pauseTask: async () => ({ ok: true, data: {} }),
  restoreTask: async () => ({ ok: true, data: {} }),
  acceptTask: async () => ({ ok: true, data: {} }),
  reworkTask: async () => ({ ok: true, data: {} }),
  repairTaskReply: async () => ({ ok: true, data: {} }),
  setTaskDependencies: async () => ({ ok: true, data: {} }),
  setDependencyUnlock: async () => ({ ok: true, data: {} }),
  clearNotice() {}, setEntryPosition() {}, saveEntryPos: async () => {},
}

// ---- helpers --------------------------------------------------------------
function cardsOf(container) {
  return [...container.querySelectorAll('.dshc-board-card')]
}
function orderOf(container) {
  return cardsOf(container).map(card => card.getAttribute('data-task-id') ?? '').join('|')
}
function densityOf(container) {
  return container.querySelector('.dshc-board')?.getAttribute('data-density') ?? 'missing'
}
async function mount(element, container = document.createElement('div')) {
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => { root.render(element) })
  await act(async () => {})
  return { container, root }
}
async function click(element) {
  if (element === null || element === undefined) throw new Error('click target missing')
  await act(async () => { element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
  await act(async () => {})
}
function compactOption(container) {
  return container.querySelector('.dshc-board-density-option[data-density="compact"]')
}
function detailedOption(container) {
  return container.querySelector('.dshc-board-density-option[data-density="detailed"]')
}
function workspaceSelect(container) {
  return container.querySelector('.dshc-board-filter-select[aria-label="工作区"]')
}

// ---- 1. default detailed --------------------------------------------------
const mainProps = { ...board.options.inject(), store, t }
const main = await mount(React.createElement(board.component, mainProps))
check('default density is detailed', densityOf(main.container) === 'detailed', densityOf(main.container))
check('density control has both options',
  main.container.querySelectorAll('.dshc-board-density-option').length === 2)
check('detailed option is active by default',
  detailedOption(main.container)?.getAttribute('aria-pressed') === 'true'
  && compactOption(main.container)?.getAttribute('aria-pressed') === 'false')
check('detailed cards keep identity rows and foot',
  main.container.querySelector('.dshc-board-card .dshc-board-card-identity-row') !== null
  && main.container.querySelector('.dshc-board-card .dshc-board-card-foot') !== null)
const reviewCardBefore = main.container.querySelector('.dshc-board-card[data-task-id="t_v"]')
check('review card starts unread before the density switch',
  reviewCardBefore?.getAttribute('data-unread') === 'true')

// ---- 2. filter first, then switch density ---------------------------------
const orderDetailed = orderOf(main.container)
await click(main.container.querySelector('.dshc-board-card[data-task-id="t_p"] .dshc-ws-chip'))
check('workspace chip filters to ws_1', workspaceSelect(main.container)?.value === 'ws_1'
  && cardsOf(main.container).length === 4, `${workspaceSelect(main.container)?.value ?? 'missing'} / ${String(cardsOf(main.container).length)}`)
const filteredOrder = orderOf(main.container)
const filterSelectBefore = workspaceSelect(main.container)?.value ?? ''

await click(compactOption(main.container))
check('compact option activates', densityOf(main.container) === 'compact'
  && compactOption(main.container)?.getAttribute('aria-pressed') === 'true'
  && detailedOption(main.container)?.getAttribute('aria-pressed') === 'false', densityOf(main.container))
check('switching density keeps the filter and card order',
  workspaceSelect(main.container)?.value === filterSelectBefore
  && orderOf(main.container) === filteredOrder,
  `${workspaceSelect(main.container)?.value ?? 'missing'} / ${orderOf(main.container)}`)
check('workspace chip stays active in compact mode',
  main.container.querySelector('.dshc-board-card[data-task-id="t_p"] .dshc-ws-chip')?.getAttribute('data-filter-active') === 'true')
check('compact cards render title + workspace only', cardsOf(main.container).every(card => (
  card.getAttribute('data-density') === 'compact'
  && card.querySelectorAll('.dshc-board-card-identity-row').length === 0
  && card.querySelectorAll('.dshc-board-card-identity').length === 0
  && card.querySelectorAll('.dshc-board-card-compact-workspace').length === 1
  && card.querySelectorAll('.dshc-ws-chip').length === 1
  && card.querySelectorAll('.dshc-board-card-title').length === 1
  && card.querySelectorAll('.dshc-board-card-foot, .dshc-board-card-actions, .dshc-board-card-flags, .dshc-dep-strip, .dshc-board-card-block').length === 0
)))
const compactTitle = main.container.querySelector('.dshc-board-card[data-task-id="t_p"] .dshc-board-card-title')
check('compact title keeps the full name in title tooltip',
  compactTitle?.getAttribute('title') === '待派发任务', compactTitle?.getAttribute('title') ?? 'missing')
check('compact card text is just title + workspace',
  (main.container.querySelector('.dshc-board-card[data-task-id="t_p"]')?.textContent ?? '').trim() === '待派发任务HtDot',
  JSON.stringify((main.container.querySelector('.dshc-board-card[data-task-id="t_p"]')?.textContent ?? '').trim()))
check('density persists to localStorage',
  window.localStorage.getItem('dshc:board-density:v1') === 'compact',
  window.localStorage.getItem('dshc:board-density:v1') ?? 'null')

// ---- 3. compact card still opens detail -----------------------------------
await click(main.container.querySelector('.dshc-board-card[data-task-id="t_p"]'))
check('compact card opens task detail', await waitFor(() => document.querySelector('.dshc-dm') !== null))
await click(document.querySelector('.dshc-dm-backdrop'))
check('task detail closes again', await waitFor(() => document.querySelector('.dshc-dm') === null))

// ---- 4. remount keeps compact --------------------------------------------
await act(async () => { main.root.unmount() })
main.container.remove()
const remount = await mount(React.createElement(board.component, mainProps))
check('remount reads compact from localStorage',
  densityOf(remount.container) === 'compact'
  && compactOption(remount.container)?.getAttribute('aria-pressed') === 'true',
  densityOf(remount.container))

// ---- 5. sidebar shape + same-document sync --------------------------------
const descriptor = moduleExports.createBoardCard({ store, t })
const sidebar = await mount(React.createElement(descriptor.component, {}))
check('sidebar renders the same board in compact mode',
  densityOf(sidebar.container) === 'compact'
  && cardsOf(sidebar.container).every(card => card.querySelectorAll('.dshc-board-card-identity-row').length === 0))
const sidebarUnread = sidebar.container.querySelector('.dshc-board-card[data-task-id="t_v"]')
check('unread state survives as a border, without a badge',
  sidebarUnread?.getAttribute('data-unread') === 'true'
  && sidebarUnread?.querySelector('.dshc-board-badge') === null)
await click(detailedOption(sidebar.container))
check('sidebar toggle syncs the main board instance',
  densityOf(sidebar.container) === 'detailed' && densityOf(remount.container) === 'detailed',
  `${densityOf(sidebar.container)} / ${densityOf(remount.container)}`)
check('main board returns to detailed rows after sync',
  remount.container.querySelector('.dshc-board-card .dshc-board-card-identity-row') !== null)
await click(compactOption(remount.container))
check('main toggle syncs the sidebar instance back to compact',
  densityOf(remount.container) === 'compact' && densityOf(sidebar.container) === 'compact',
  `${densityOf(remount.container)} / ${densityOf(sidebar.container)}`)
check('sidebar container marker stays authentic',
  sidebar.container.querySelector('[data-commander-board-sidebar="true"]') !== null)

// ---- cleanup --------------------------------------------------------------
await act(async () => { sidebar.root.unmount() })
await act(async () => { remount.root.unmount() })
sidebar.container.remove()
remount.container.remove()

const failed = results.filter(result => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length === 0 ? 0 : 1)
