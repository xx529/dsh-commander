#!/usr/bin/env node
/**
 * 运行中列「非 commander 会话卡」（方案 A 纯 Client）harness：jsdom + 真实 lib/client.js。
 *
 * 断言：
 *   1. 默认「显示全部对话」= 否：运行中列只有 commander 任务卡，无会话卡、无分类标签。
 *   2. 开启后：只新增 running / completionUnread 的非 commander 会话；排除 commander
 *      归属（binding / former / task primary / round / workSessions / attach）、
 *      subagent / side / blank / archived / idle；列头计数含会话卡。
 *   3. 标签：「用户直接对话」在会话卡上；「指挥官派发」只在开启后出现在任务卡上。
 *   4. 整卡点击 → uiWorkspace.openSession(sessionId)；不打开任务详情。
 *   5. 进行中点击 → 本地 dismissed 立即隐藏；updatedAt 前进（新活动）→ 再出现。
 *   6. 完成未读点击 → sessionStatus.mark(id,false) 置读并消失。
 *   7. 既有筛选：工作区筛选对会话卡按 cwd 生效；清空筛选回到默认否。
 *   8. 隐藏运行中列 → 会话卡一并隐藏；恢复列后回来。
 *   9. 非 owner（__DSH_REMOTE_ACCESS__ owner:false）→ 不显示开关与会话卡。
 *  10. 侧栏页签入口共享数据源与 dismissed，但自己的开关默认仍为否。
 *
 * 用法：node foreign-sessions.mjs [lib/client.js]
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
    console.error(`[foreign-sessions] missing optional dependency "${name}": ${error.message}`)
    console.error('[foreign-sessions] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see README.md')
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
delete globalThis.__DSH_REMOTE_ACCESS__

const React = load('react')
const { createRoot } = load('react-dom/client')
const { act } = React

const results = []
function check(name, condition, detail) {
  results.push({ name, ok: Boolean(condition) })
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
async function waitFor(predicate, attempts = 100) {
  for (let i = 0; i < attempts; i += 1) {
    if (predicate()) return true
    await sleep(20)
  }
  return predicate()
}

// ---- fixture --------------------------------------------------------------
const NOW = Date.now()
const snapshot = {
  ok: true, rev: 1, serverTime: NOW,
  binding: { sessionId: 's_cmd_self', workspaceId: 'ws_a', workspacePath: '/tmp/alpha' },
  commanderStatus: 'bound', panel: 'present', capabilityPanel: 'present',
  counts: { running: 2, review: 1, done: 1 },
  tasks: [
    { id: 't_run', title: '派发给 commander 的运行中任务', status: 'running', workspaceId: 'ws_a', priority: 'high', round: 1, createdAt: NOW - 5000, updatedAt: NOW - 4000, primarySessionId: 's_cmd_task', primarySessionTitle: '任务会话' },
    { id: 't_attach', title: '用户会话被 attach 进任务', status: 'running', workspaceId: 'ws_b', priority: 'normal', round: 1, createdAt: NOW - 5000, updatedAt: NOW - 3000, primarySessionId: 's_attached', primarySessionTitle: '被 attach 的用户会话' },
    { id: 't_review', title: '待验收任务', status: 'review', workspaceId: 'ws_a', priority: 'normal', round: 1, createdAt: NOW - 6000, updatedAt: NOW - 5000, primarySessionId: 's_cmd_task', rounds: [{ round: 1, isCurrent: true, sessionId: 's_cmd_round' }] },
    { id: 't_done', title: '已验收任务', status: 'done', workspaceId: 'ws_a', priority: 'normal', round: 1, createdAt: NOW - 7000, updatedAt: NOW - 6000 },
  ],
  archiveSummary: { archivedCount: 0, cancelledCount: 0 },
  workSessions: [{ sessionId: 's_cmd_link', taskId: 't_done', title: '历史工作会话' }],
  workspaces: [
    { id: 'ws_a', name: 'Alpha', path: '/tmp/alpha', allowed: true, summary: '', policy: 'inherit' },
    { id: 'ws_b', name: 'Beta', path: '/tmp/beta', allowed: true, summary: '', policy: 'inherit' },
  ],
  pendingDispatch: null,
  metrics: { injections: 0, deduped: 0, pendingSkipped: 0, injectFailures: 0, projectionUnavailable: 0 },
  commanderBusy: false, commanderActivity: null,
  messages: [],
  formerCommanders: [{ sessionId: 's_cmd_former', generation: 1, startedAt: NOW - 1000, retiredAt: NOW - 500 }],
  boardRead: {},
}

function sessionRow(id, overrides = {}) {
  return { id, displayTitle: `会话 ${id}`, updatedAt: NOW - 1000, running: false, blank: false, ...overrides }
}
let listState = {
  ids: ['s_run', 's_both', 's_unread', 's_idle', 's_sub', 's_side', 's_blank', 's_archived',
    's_cmd_self', 's_cmd_task', 's_cmd_round', 's_cmd_link', 's_cmd_former', 's_attached'],
  byId: {
    s_run: sessionRow('s_run', { title: '直接对话：运行中', cwd: '/tmp/alpha', running: true, updatedAt: NOW - 1000 }),
    s_both: sessionRow('s_both', { title: '直接对话：运行中未读', cwd: '/tmp/alpha/sub', running: true, updatedAt: NOW - 500 }),
    s_unread: sessionRow('s_unread', { title: '直接对话：完成未读', cwd: '/tmp/beta', updatedAt: NOW - 2000 }),
    s_idle: sessionRow('s_idle', { title: '直接对话：空闲', cwd: '/tmp/alpha' }),
    s_sub: sessionRow('s_sub', { title: '子代理', running: true, origin: 'subagent', parentId: 's_run' }),
    s_side: sessionRow('s_side', { title: '侧聊', running: true, origin: 'side', parentId: 's_run' }),
    s_blank: sessionRow('s_blank', { title: '空白新会话', running: true, blank: true }),
    s_archived: sessionRow('s_archived', { title: '已归档对话', running: true }),
    s_cmd_self: sessionRow('s_cmd_self', { title: '指挥官自身', running: true }),
    s_cmd_task: sessionRow('s_cmd_task', { title: '任务主会话', running: true }),
    s_cmd_round: sessionRow('s_cmd_round', { title: '任务历史轮会话', running: true }),
    s_cmd_link: sessionRow('s_cmd_link', { title: 'workSessions 里的历史会话', running: true }),
    s_cmd_former: sessionRow('s_cmd_former', { title: '历任指挥官', running: true }),
    s_attached: sessionRow('s_attached', { title: '被 attach 的用户会话', running: true }),
  },
}
const listListeners = new Set()
// 真实 DSH 0.3.x 的 ctx.sessions 是 ClientSessions：它没有顶层 getSnapshot/subscribe，
// 可订阅快照在 .list（SnapshotStore<SessionListState>）。fake 必须照这个形状，
// 否则会像 v0.5.13 一样掩盖「把服务当快照」的缺陷。
const sessionsService = {
  list: {
    getSnapshot: () => listState,
    subscribe(listener) { listListeners.add(listener); return () => { listListeners.delete(listener) } },
  },
  retain(target) { return { sessionId: target, binding: {}, release() {} } },
}
function notifyList() { for (const listener of [...listListeners]) listener() }

let statusMap = new Map([
  ['s_run', { running: true }],
  ['s_both', { running: true, completionUnread: true }],
  ['s_unread', { completionUnread: true }],
  ['s_idle', { running: false }],
  ['s_sub', { running: true }],
  ['s_side', { running: true }],
  ['s_blank', { running: true }],
  ['s_archived', { running: true }],
  ['s_cmd_self', { running: true }],
  ['s_cmd_task', { running: true }],
  ['s_cmd_round', { running: true }],
  ['s_cmd_link', { running: true }],
  ['s_cmd_former', { running: true }],
  ['s_attached', { running: true }],
])
const statusListeners = new Set()
const marked = []
const statusSource = {
  getSnapshot: () => statusMap,
  subscribe(listener) { statusListeners.add(listener); return () => { statusListeners.delete(listener) } },
  async mark(sessionId, unread) {
    marked.push([sessionId, unread])
    if (unread === false) {
      const next = new Map(statusMap)
      const prior = next.get(sessionId) ?? {}
      next.set(sessionId, { ...prior, completionUnread: false, completionFailed: false })
      statusMap = next
      for (const listener of [...statusListeners]) listener()
    }
  },
}
let archivedSessionIds = ['s_archived']
// 真实 DSH 0.3.x 的 ctx.workspaces 是 WorkspaceController：快照在 .list（WorkspaceSource）。
const workspacesService = {
  list: {
    getSnapshot: () => ({ archivedSessionIds }),
    subscribe: () => () => {},
  },
}
const uiSession = { sessionStatus: statusSource }

// ---- fake network for the real commander store ----------------------------
const fetchCalls = []
globalThis.fetch = async (input) => {
  const url = String(input)
  fetchCalls.push(url)
  const json = payload => ({ ok: true, status: 200, json: async () => payload })
  if (url.includes('/commander/state')) return json(snapshot)
  if (url.includes('/commander/config')) return json({ ok: true, config: {} })
  return json({ ok: true })
}
window.fetch = globalThis.fetch

// ---- load bundle ----------------------------------------------------------
let loaded = null
window.__ModuleLoader__ = { load(options) { loaded = options } }
// eslint-disable-next-line no-new-func
new Function('window', readFileSync(clientPath, 'utf8'))(window)
check('bundle registers module', loaded?.id === 'dsh-commander')
const jsxRuntime = load('react/jsx-runtime')
const moduleExports = loaded.factory((id) => {
  if (id === 'react') return React
  if (id === 'react/jsx-runtime') return jsxRuntime
  if (id === '@deepseek-ai/dsh-client-ui-primitives') return { MarkdownText: ({ text }) => React.createElement('div', null, text) }
  throw new Error(`unexpected require: ${id}`)
})

const registrations = []
const openedSessions = []
const selectedPanels = []
const layout = { selectPanel(panelId) { selectedPanels.push(panelId) } }
const uiWorkspace = { openSession(sessionId) { openedSessions.push(sessionId) } }
const ctx = {
  slots: {
    inject(name, register) { return register() },
    register(options, component) { registrations.push({ options, component }); return () => {} },
  },
  effect(callback) { const dispose = callback(); return () => { if (typeof dispose === 'function') dispose() } },
  get(name) {
    if (name === 'layout') return layout
    if (name === 'uiWorkspace') return uiWorkspace
    if (name === 'sessions') return sessionsService
    if (name === 'uiSession.sessionStatus') return statusSource
    if (name === 'uiSession') return uiSession
    if (name === 'workspaces') return workspacesService
    return undefined
  },
  inject() { return () => {} },
}
moduleExports.apply(ctx)
const board = registrations.find(entry => entry.options.name === 'main')
if (board === undefined) throw new Error('board slot not registered')
const t = (key, vars) => fallbackTranslate(key, vars)

const injected = board.options.inject()
const loadedSnapshot = await waitFor(() => injected.store.getSnapshot().tasks.length > 0)
check('real commander store loaded snapshot via fake Host', loadedSnapshot, JSON.stringify(fetchCalls.slice(0, 4)))
check('foreignSessions source is injected into the main board face', injected.foreignSessions !== undefined)

// ---- helpers --------------------------------------------------------------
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
const foreignCardsOf = container => [...container.querySelectorAll('.dshc-foreign-card')]
const foreignIds = container => foreignCardsOf(container).map(card => card.getAttribute('data-foreign-session-id'))
const foreignCardOf = (container, id) => container.querySelector(`.dshc-foreign-card[data-foreign-session-id="${id}"]`)
const runningCountOf = container => container.querySelector('.dshc-board-column[data-column="running"] .dshc-board-count')?.textContent ?? 'missing'
const showAllInput = container => container.querySelector('.dshc-board-filter-show-all input[type="checkbox"]')

// ---- 1. default: only commander tasks ------------------------------------
const main = await mount(React.createElement(board.component, { ...injected, t }))
check('default: show-all checkbox exists and is off', showAllInput(main.container) !== null && showAllInput(main.container).checked === false)
check('default: no foreign session cards', foreignCardsOf(main.container).length === 0, String(foreignCardsOf(main.container).length))
check('default: running column count is commander tasks only (2)', runningCountOf(main.container) === '2', runningCountOf(main.container))
check('default: no classification tags on task cards', main.container.querySelectorAll('.dshc-board-badge[data-tone="commander"]').length === 0
  && main.container.querySelectorAll('.dshc-board-badge[data-tone="user"]').length === 0)
check('default: show-all label reads 显示全部对话 / 否', main.container.querySelector('.dshc-board-filter-show-all')?.textContent?.includes('显示全部对话') === true
  && main.container.querySelector('.dshc-board-filter-show-all')?.textContent?.includes('否（仅 commander）') === true)

// ---- 2. turn on: candidates + exclusions + tags + count -------------------
await click(showAllInput(main.container))
check('show-all turns on', showAllInput(main.container).checked === true)
check('show-all label switches to 是', main.container.querySelector('.dshc-board-filter-show-all')?.textContent?.includes('是（含用户直接对话）') === true)
check('running column adds only running / completionUnread non-commander sessions',
  JSON.stringify(foreignIds(main.container)) === JSON.stringify(['s_both', 's_run', 's_unread']), JSON.stringify(foreignIds(main.container)))
check('excluded: commander binding/task/round/link/former/attach, subagent/side/blank/archived/idle',
  foreignIds(main.container).every(id => ['s_both', 's_run', 's_unread'].includes(id)))
check('running column count includes foreign cards (2 + 3 = 5)', runningCountOf(main.container) === '5', runningCountOf(main.container))
check('commander task cards get 指挥官派发 tags only while show-all is on',
  main.container.querySelectorAll('.dshc-board-badge[data-tone="commander"]').length === 4
  && [...main.container.querySelectorAll('.dshc-board-badge[data-tone="commander"]')].every(el => el.textContent === '指挥官派发'))
check('foreign cards get 用户直接对话 tags', main.container.querySelectorAll('.dshc-board-badge[data-tone="user"]').length === 3
  && [...main.container.querySelectorAll('.dshc-board-badge[data-tone="user"]')].every(el => el.textContent === '用户直接对话'))
check('running badge on running cards; unread badge on unread cards',
  foreignCardOf(main.container, 's_run')?.querySelector('.dshc-board-badge[data-tone="running"]') !== null
  && foreignCardOf(main.container, 's_run')?.querySelector('.dshc-board-badge[data-tone="unread"]') === null
  && foreignCardOf(main.container, 's_unread')?.querySelector('.dshc-board-badge[data-tone="unread"]') !== null
  && foreignCardOf(main.container, 's_unread')?.querySelector('.dshc-board-badge[data-tone="running"]') === null
  && foreignCardOf(main.container, 's_both')?.querySelector('.dshc-board-badge[data-tone="running"]') !== null
  && foreignCardOf(main.container, 's_both')?.querySelector('.dshc-board-badge[data-tone="unread"]') !== null)
check('foreign card title + workspace label resolved from cwd (exact and subdir)',
  foreignCardOf(main.container, 's_run')?.querySelector('.dshc-foreign-card-title')?.textContent === '直接对话：运行中'
  && foreignCardOf(main.container, 's_run')?.querySelector('.dshc-foreign-card-workspace')?.textContent === 'Alpha'
  && foreignCardOf(main.container, 's_both')?.querySelector('.dshc-foreign-card-workspace')?.textContent === 'Alpha'
  && foreignCardOf(main.container, 's_unread')?.querySelector('.dshc-foreign-card-workspace')?.textContent === 'Beta')

// ---- 3. click a running card: jump + dismiss; new activity brings it back --
await click(foreignCardOf(main.container, 's_run'))
check('clicking a foreign card opens that session', openedSessions.at(-1) === 's_run', JSON.stringify(openedSessions))
check('clicking a foreign card does not open the task modal', document.querySelector('.dshc-dm') === null)
check('running card is dismissed immediately after click', !foreignIds(main.container).includes('s_run'), JSON.stringify(foreignIds(main.container)))
check('dismissed running card: column count drops to 4', runningCountOf(main.container) === '4', runningCountOf(main.container))
// 新活动：updatedAt 前进 → 再出现。
const priorRun = listState.byId.s_run
listState = { ...listState, byId: { ...listState.byId, s_run: { ...priorRun, updatedAt: NOW } } }
await act(async () => { notifyList() })
check('new activity (updatedAt advances) brings the running card back', foreignIds(main.container).includes('s_run'), JSON.stringify(foreignIds(main.container)))

// ---- 4. click an unread card: mark read + disappear ------------------------
await click(foreignCardOf(main.container, 's_unread'))
check('clicking an unread card opens that session', openedSessions.at(-1) === 's_unread', JSON.stringify(openedSessions))
check('clicking an unread card calls sessionStatus.mark(id,false)', marked.some(([id, unread]) => id === 's_unread' && unread === false), JSON.stringify(marked))
check('unread card disappears after mark read', !foreignIds(main.container).includes('s_unread'), JSON.stringify(foreignIds(main.container)))

// ---- 5. existing workspace filter applies to foreign cards via cwd ---------
await click(main.container.querySelector('.dshc-board-card[data-task-id="t_attach"] .dshc-ws-chip'))
check('workspace filter ws_b hides Alpha foreign cards, keeps Beta',
  JSON.stringify(foreignIds(main.container)) === JSON.stringify([]), JSON.stringify(foreignIds(main.container)))
await click(main.container.querySelector('.dshc-board-filter-clear'))
check('clear filter resets show-all to off (default) and hides foreign cards',
  showAllInput(main.container).checked === false && foreignCardsOf(main.container).length === 0)

// ---- 6. re-enable, hide running column, restore ----------------------------
await click(showAllInput(main.container))
check('show-all back on: foreign cards return (s_run newest, s_both)', JSON.stringify(foreignIds(main.container)) === JSON.stringify(['s_run', 's_both']), JSON.stringify(foreignIds(main.container)))
await click(main.container.querySelector('.dshc-board-column[data-column="running"] .dshc-board-column-hide'))
check('hiding the running column removes its foreign cards', main.container.querySelector('.dshc-board-column[data-column="running"]') === null
  && foreignCardsOf(main.container).length === 0)
await click(main.container.querySelector('.dshc-board-filter-restore'))
check('restoring the running column brings its foreign cards back', foreignIds(main.container).includes('s_both'))

// ---- 7. non-owner privacy gate ---------------------------------------------
globalThis.__DSH_REMOTE_ACCESS__ = { type: 'baseline', owner: false, grants: [] }
await act(async () => { notifyList() })
check('non-owner: no foreign cards and no show-all checkbox', foreignCardsOf(main.container).length === 0
  && showAllInput(main.container) === null)
delete globalThis.__DSH_REMOTE_ACCESS__
await act(async () => { notifyList() })
check('owner again: show-all checkbox and foreign cards return', showAllInput(main.container) !== null && foreignCardsOf(main.container).length > 0)

// ---- 8. sidebar tab: same source + dismissed, own default-off filter -------
const descriptor = moduleExports.createBoardCard({
  store: injected.store, t, openSession: sessionId => uiWorkspace.openSession(sessionId),
  showConversation: () => {}, foreignSessions: injected.foreignSessions,
})
const sidebar = await mount(React.createElement(descriptor.component, {}))
check('sidebar tab: show-all default off, no foreign cards', showAllInput(sidebar.container)?.checked === false
  && foreignCardsOf(sidebar.container).length === 0)
await click(showAllInput(sidebar.container))
check('sidebar tab: enabling shows the same foreign cards', JSON.stringify(foreignIds(sidebar.container)) === JSON.stringify(['s_run', 's_both']), JSON.stringify(foreignIds(sidebar.container)))
// 主面板点击 s_both（running）→ dismissed 在同一 source 上共享，侧栏也隐藏。
await click(foreignCardOf(main.container, 's_both'))
check('main panel dismiss of s_both is shared with the sidebar board', !foreignIds(sidebar.container).includes('s_both')
  && openedSessions.at(-1) === 's_both', JSON.stringify(foreignIds(sidebar.container)))

// ---- summary --------------------------------------------------------------
const failed = results.filter(item => !item.ok)
console.log(`\n[foreign-sessions] ${results.length - failed.length}/${results.length} checks passed`)
if (failed.length > 0) {
  console.error(`[foreign-sessions] failed: ${failed.map(item => item.name).join(' | ')}`)
  process.exit(1)
}
await act(async () => { main.root.unmount(); sidebar.root.unmount() })
process.exit(0)
