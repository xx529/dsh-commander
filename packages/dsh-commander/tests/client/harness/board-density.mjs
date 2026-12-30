#!/usr/bin/env node
/**
 * 看板卡片密度（全局 + 单卡）harness：jsdom + 真实 lib/client.js。
 *
 * 断言：
 *   1. 默认详细：筛选栏右侧有「详细 | 紧凑」分段控件，卡片仍是三段身份 + 底行。
 *   2. 单卡切换：两种密度共用指标行末（最后一个 chip 之后）的同一个密度按钮（v0.5.53）；只改该卡，顶部仍按
 *      全局基准高亮（无混合 pill），点击不会打开详情/触发筛选。
 *   3. 全局重置：顶部「详细 / 紧凑」清空全部覆盖，所有卡统一形态。
 *   4. 覆盖持久化：`dshc:board-density-overrides:v1` 按 taskId 保存；重新挂载保留。
 *   5. 全局紧凑：每张卡只剩标题 + 工作区；切换不影响筛选与列内顺序。
 *   6. 两种形态：主面板与右侧栏页签同步全局值与单卡覆盖。
 *   7. 紧凑卡点击仍打开任务详情。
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
function workspaceFilterText(container) {
  return container.querySelector('.dshc-board-filter-ws-trigger')?.textContent ?? 'missing'
}
function cardOf(container, taskId) {
  return container.querySelector(`.dshc-board-card[data-task-id="${taskId}"]`)
}
function densityOfCard(container, taskId) {
  return cardOf(container, taskId)?.getAttribute('data-density') ?? 'missing'
}
function topPressed(container) {
  return {
    detailed: detailedOption(container)?.getAttribute('aria-pressed') === 'true',
    compact: compactOption(container)?.getAttribute('aria-pressed') === 'true',
  }
}
function hasPill(container) {
  return container.querySelector('.dshc-board-density-mixed') !== null
}
function overridesOf() {
  try {
    return JSON.parse(window.localStorage.getItem('dshc:board-density-overrides:v1') ?? '{}')
  } catch {
    return {}
  }
}
function cardButton(container, taskId, selector = '[data-action="toggle-density"]') {
  return cardOf(container, taskId)?.querySelector(selector) ?? null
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

// ---- 2. per-card toggle: detailed → compact → detailed --------------------
const detailedDensityButton = cardButton(main.container, 't_p', '.dshc-card-metrics [data-action="toggle-density"]')
check('detailed card places the collapse toggle last in the metrics strip, right after the last chip (not the action row)',
  detailedDensityButton !== null
  && cardOf(main.container, 't_p')?.querySelector('.dshc-card-metrics [data-action="toggle-density"]') === detailedDensityButton
  && detailedDensityButton.parentElement?.classList.contains('dshc-card-metrics') === true
  && detailedDensityButton.parentElement?.lastElementChild === detailedDensityButton
  && detailedDensityButton.previousElementSibling?.classList.contains('dshc-card-metric') === true
  && cardOf(main.container, 't_p')?.querySelector('.dshc-board-card-head [data-action="toggle-density"]') === null
  && cardOf(main.container, 't_p')?.querySelector('.dshc-board-card-actions [data-action="toggle-density"]') === null
  && detailedDensityButton?.getAttribute('aria-expanded') === 'true')
check('detailed toggle targets compact with a Chinese tooltip',
  detailedDensityButton?.getAttribute('data-target-density') === 'compact'
  && detailedDensityButton?.getAttribute('aria-label') === '折叠为紧凑卡',
  detailedDensityButton?.getAttribute('aria-label') ?? 'missing')
await click(detailedDensityButton)
check('single-card collapse changes only that card',
  densityOfCard(main.container, 't_p') === 'compact'
  && densityOfCard(main.container, 't_q') === 'detailed',
  `${densityOfCard(main.container, 't_p')} / ${densityOfCard(main.container, 't_q')}`)
check('single-card toggle does not open the detail modal', document.querySelector('.dshc-dm') === null)
// 方案 B：有单卡覆盖时，顶部仍按全局基准高亮（此时全局 = detailed），且不出现任何 pill。
check('top keeps the global detailed option active when an override exists',
  topPressed(main.container).detailed === true
  && topPressed(main.container).compact === false
  && hasPill(main.container) === false,
  JSON.stringify({ ...topPressed(main.container), pill: hasPill(main.container) }))
check('single-card override is persisted by task id',
  overridesOf().t_p === 'compact', JSON.stringify(overridesOf()))
const floatingExpand = cardButton(main.container, 't_p', '.dshc-board-card-density-toggle[data-action="toggle-density"]')
check('density toggle keeps the same DOM node after switching density', floatingExpand === detailedDensityButton)
check('compact card exposes the same metrics-row expand button, last after the last chip',
  floatingExpand !== null
  && floatingExpand?.getAttribute('data-target-density') === 'detailed'
  && floatingExpand?.getAttribute('aria-label') === '展开为详细卡'
  && floatingExpand?.getAttribute('aria-expanded') === 'false'
  && floatingExpand?.closest('.dshc-card-metrics') !== null
  && floatingExpand?.parentElement?.lastElementChild === floatingExpand
  && floatingExpand?.previousElementSibling?.classList.contains('dshc-card-metric') === true,
  floatingExpand?.getAttribute('aria-label') ?? 'missing')
await act(async () => { floatingExpand.focus() })
check('compact density button is keyboard reachable', document.activeElement === floatingExpand)
await click(floatingExpand)
check('compact card toggle back restores detailed and clears the override',
  densityOfCard(main.container, 't_p') === 'detailed'
  && hasPill(main.container) === false
  && topPressed(main.container).detailed === true
  && topPressed(main.container).compact === false
  && JSON.stringify(overridesOf()) === '{}',
  JSON.stringify(overridesOf()))

// 再来一次，验证顶部「详细」一键清空覆盖。
await click(cardButton(main.container, 't_p', '.dshc-card-metrics [data-action="toggle-density"]'))
await click(detailedOption(main.container))
check('global detailed resets every card and clears all overrides',
  cardsOf(main.container).every(card => card.getAttribute('data-density') === 'detailed')
  && hasPill(main.container) === false
  && JSON.stringify(overridesOf()) === '{}'
  && topPressed(main.container).detailed === true
  && topPressed(main.container).compact === false)

// ---- 3. filter first, then switch density ---------------------------------
const orderDetailed = orderOf(main.container)
await click(main.container.querySelector('.dshc-board-card[data-task-id="t_p"] .dshc-ws-chip'))
check('workspace chip filters to ws_1', workspaceFilterText(main.container) === 'HtDot'
  && cardsOf(main.container).length === 4, `${workspaceFilterText(main.container)} / ${String(cardsOf(main.container).length)}`)
const filteredOrder = orderOf(main.container)
const filterTextBefore = workspaceFilterText(main.container)

await click(compactOption(main.container))
check('compact option activates', densityOf(main.container) === 'compact'
  && compactOption(main.container)?.getAttribute('aria-pressed') === 'true'
  && detailedOption(main.container)?.getAttribute('aria-pressed') === 'false', densityOf(main.container))
check('switching density keeps the filter and card order',
  workspaceFilterText(main.container) === filterTextBefore
  && orderOf(main.container) === filteredOrder,
  `${workspaceFilterText(main.container)} / ${orderOf(main.container)}`)
check('workspace chip stays active in compact mode',
  main.container.querySelector('.dshc-board-card[data-task-id="t_p"] .dshc-ws-chip')?.getAttribute('data-filter-active') === 'true')
check('compact cards share top row + head + metrics, and hide the rest of the body', cardsOf(main.container).every(card => (
  card.getAttribute('data-density') === 'compact'
  && card.querySelectorAll('.dshc-board-card-top').length === 1
  && card.querySelectorAll('.dshc-board-card-head').length === 1
  && card.querySelectorAll('.dshc-ws-chip').length === 1
  && card.querySelectorAll('.dshc-board-card-title').length === 1
  && card.querySelectorAll('.dshc-board-card-identity-row').length === 0
  && card.querySelectorAll('.dshc-board-card-identity').length === 0
  && card.querySelectorAll('.dshc-board-card-compact-workspace').length === 0
  && card.querySelectorAll('.dshc-board-card-foot, .dshc-board-card-actions, .dshc-dep-strip, .dshc-board-card-block').length === 0
)))
check('compact cards retain the metrics capsule row (shared .dshc-card-metrics)',
  main.container.querySelectorAll('.dshc-board-card .dshc-card-metrics').length > 0)
const compactTitle = main.container.querySelector('.dshc-board-card[data-task-id="t_p"] .dshc-board-card-title')
check('compact title keeps the full name in title tooltip',
  compactTitle?.getAttribute('title') === '待派发任务', compactTitle?.getAttribute('title') ?? 'missing')
check('compact card keeps the same title text and workspace chip as detailed',
  compactTitle?.textContent === '待派发任务'
  && (main.container.querySelector('.dshc-board-card[data-task-id="t_p"] .dshc-ws-chip')?.textContent ?? '').includes('HtDot'))
check('density persists to localStorage',
  window.localStorage.getItem('dshc:board-density:v1') === 'compact',
  window.localStorage.getItem('dshc:board-density:v1') ?? 'null')
check('global compact clears earlier overrides', JSON.stringify(overridesOf()) === '{}', JSON.stringify(overridesOf()))

// ---- 3. per-card expand under global compact ------------------------------
const compactExpand = cardButton(main.container, 't_q', '.dshc-board-card-density-toggle[data-action="toggle-density"]')
await click(compactExpand)
// 方案 B：全局是 compact，单卡展开后顶部仍高亮 compact，且没有 pill。
check('single-card expand changes only that card and keeps the global compact active',
  densityOfCard(main.container, 't_q') === 'detailed'
  && densityOfCard(main.container, 't_p') === 'compact'
  && topPressed(main.container).compact === true
  && topPressed(main.container).detailed === false
  && hasPill(main.container) === false,
  `${densityOfCard(main.container, 't_q')} / ${densityOfCard(main.container, 't_p')} / ${JSON.stringify(topPressed(main.container))}`)
check('compact-mode override is persisted by task id',
  overridesOf().t_q === 'detailed', JSON.stringify(overridesOf()))
await click(compactOption(main.container))
check('global compact resets every card and clears all overrides',
  cardsOf(main.container).every(card => card.getAttribute('data-density') === 'compact')
  && hasPill(main.container) === false
  && JSON.stringify(overridesOf()) === '{}'
  && topPressed(main.container).compact === true
  && topPressed(main.container).detailed === false)

// ---- 4. compact card still opens detail -----------------------------------
await click(main.container.querySelector('.dshc-board-card[data-task-id="t_p"]'))
check('compact card opens task detail', await waitFor(() => document.querySelector('.dshc-dm') !== null))
await click(document.querySelector('.dshc-dm-backdrop'))
check('task detail closes again', await waitFor(() => document.querySelector('.dshc-dm') === null))

// ---- 5. remount keeps compact + per-card overrides -----------------------
await act(async () => { main.root.unmount() })
main.container.remove()
const remount = await mount(React.createElement(board.component, mainProps))
check('remount reads compact from localStorage',
  densityOf(remount.container) === 'compact'
  && compactOption(remount.container)?.getAttribute('aria-pressed') === 'true',
  densityOf(remount.container))
await click(cardButton(remount.container, 't_p', '.dshc-board-card-density-toggle[data-action="toggle-density"]'))
check('per-card override is written in compact mode',
  densityOfCard(remount.container, 't_p') === 'detailed'
  && hasPill(remount.container) === false
  && topPressed(remount.container).compact === true
  && overridesOf().t_p === 'detailed',
  JSON.stringify(overridesOf()))
await act(async () => { remount.root.unmount() })
remount.container.remove()
const remount2 = await mount(React.createElement(board.component, mainProps))
check('remount keeps the per-card override; top stays on the global compact',
  densityOf(remount2.container) === 'compact'
  && densityOfCard(remount2.container, 't_p') === 'detailed'
  && hasPill(remount2.container) === false
  && topPressed(remount2.container).compact === true
  && topPressed(remount2.container).detailed === false,
  `${densityOfCard(remount2.container, 't_p')} / ${JSON.stringify(overridesOf())}`)
await click(compactOption(remount2.container))
check('global compact clears the persisted override',
  cardsOf(remount2.container).every(card => card.getAttribute('data-density') === 'compact')
  && hasPill(remount2.container) === false
  && JSON.stringify(overridesOf()) === '{}')

// ---- 6. sidebar shape + same-document sync --------------------------------
const descriptor = moduleExports.createBoardCard({ store, t })
const sidebar = await mount(React.createElement(descriptor.component, {}))
check('sidebar board exposes the same workspace multi-select',
  sidebar.container.querySelector('.dshc-board-filter-ws-trigger')?.textContent === '全部工作区',
  workspaceFilterText(sidebar.container))
check('sidebar renders the same board in compact mode',
  densityOf(sidebar.container) === 'compact'
  && cardsOf(sidebar.container).every(card => card.querySelectorAll('.dshc-board-card-identity-row').length === 0))
const sidebarUnread = sidebar.container.querySelector('.dshc-board-card[data-task-id="t_v"]')
check('unread state keeps its border and unread badge in compact (top row shared)',
  sidebarUnread?.getAttribute('data-unread') === 'true'
  && sidebarUnread?.querySelector('.dshc-board-badge[data-tone="unread"]') !== null)
await click(detailedOption(sidebar.container))
check('sidebar toggle syncs the main board instance',
  densityOf(sidebar.container) === 'detailed' && densityOf(remount2.container) === 'detailed',
  `${densityOf(sidebar.container)} / ${densityOf(remount2.container)}`)
check('main board returns to detailed rows after sync',
  remount2.container.querySelector('.dshc-board-card .dshc-board-card-identity-row') !== null)
// 单卡覆盖也要跨主面板/侧栏同步。
await click(cardButton(sidebar.container, 't_b', '.dshc-card-metrics [data-action="toggle-density"]'))
check('sidebar single-card override syncs the main board; both tops stay on detailed',
  densityOfCard(sidebar.container, 't_b') === 'compact'
  && densityOfCard(remount2.container, 't_b') === 'compact'
  && hasPill(sidebar.container) === false
  && hasPill(remount2.container) === false
  && topPressed(sidebar.container).detailed === true
  && topPressed(remount2.container).detailed === true,
  `${densityOfCard(sidebar.container, 't_b')} / ${densityOfCard(remount2.container, 't_b')}`)
await click(detailedOption(remount2.container))
check('main global reset clears the sidebar override',
  densityOf(sidebar.container) === 'detailed'
  && densityOf(remount2.container) === 'detailed'
  && hasPill(sidebar.container) === false
  && topPressed(sidebar.container).detailed === true
  && JSON.stringify(overridesOf()) === '{}')
await click(compactOption(remount2.container))
check('main toggle syncs the sidebar instance back to compact',
  densityOf(remount2.container) === 'compact' && densityOf(sidebar.container) === 'compact',
  `${densityOf(remount2.container)} / ${densityOf(sidebar.container)}`)
check('sidebar container marker stays authentic',
  sidebar.container.querySelector('[data-commander-board-sidebar="true"]') !== null)

// ---- cleanup --------------------------------------------------------------
await act(async () => { sidebar.root.unmount() })
await act(async () => { remount2.root.unmount() })
sidebar.container.remove()
remount2.container.remove()

const failed = results.filter(result => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length === 0 ? 0 : 1)
