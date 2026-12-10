#!/usr/bin/env node
/**
 * 依赖门禁行内切换 harness（真实 `lib/client.js` + jsdom，2026-12-11）：
 *  - 卡片第 4 行：单条=锁链 icon + 标题 + 两档开关（无彩色圆点）；多条=折叠摘要
 *    「依赖 N · 阻塞 n · 等待 n」，点击展开逐条切换；
 *  - 右上角依赖胶囊已移除（其它角标保留）；无依赖不渲染依赖区；
 *  - 行内改档位：点开关直接写 store.setDependencyUnlock，不打开浮层/不二次确认；
 *  - 悬停某条依赖行：只高亮对应入边（data-edge-key）；
 *  - 明细抽屉同一开关语义（默认/人设按设置页默认档位判定），不再打开 chip 浮层；
 *  - 人用依赖编辑器（补/删边 + 开工提示 + 5 秒撤销）回归。
 *
 * 用法：node board-dependency-gate.mjs [lib/client.js]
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
    console.error(`[board-dependency-gate] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-dependency-gate] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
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
for (const key of ['Node', 'Element', 'HTMLElement', 'HTMLButtonElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'CustomEvent', 'getComputedStyle']) {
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
const wait = (ms = 10) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)) })

const now = Date.now()
const taskB = {
  id: 'task_b', title: '补回滚步骤', status: 'review', workspaceId: 'ws-a', workspaceIds: ['ws-a'],
  priority: 'normal', round: 1, createdAt: now - 80_000, updatedAt: now - 8_000, lastActivityAt: now - 8_000,
  dependsOn: [], waitingFor: [], dependencyEdges: [], reportPending: { since: now - 8_000 },
  acceptanceCount: 0, evidenceInsufficientCount: 0, sessionCount: 1,
}
const taskUp = {
  id: 'task_up', title: '导出流程重构', status: 'review', workspaceId: 'ws-a', workspaceIds: ['ws-a'],
  priority: 'normal', round: 1, createdAt: now - 90_000, updatedAt: now - 9_000, lastActivityAt: now - 9_000,
  dependsOn: [], waitingFor: [], dependencyEdges: [], blockingDownstream: 1,
  acceptanceCount: 1, evidenceInsufficientCount: 0, sessionCount: 1,
}
const taskC = {
  id: 'task_c', title: '已放行任务', status: 'done', workspaceId: 'ws-a', priority: 'normal', round: 1,
  createdAt: now - 70_000, updatedAt: now - 7_000, dependsOn: [], waitingFor: [], dependencyEdges: [],
}
const taskDown = {
  id: 'task_down', title: '推送代码', status: 'draft', workspaceId: 'ws-a', workspaceIds: ['ws-a'], priority: 'normal', round: 1,
  createdAt: now - 60_000, updatedAt: now - 6_000, lastActivityAt: now - 6_000,
  dependsOn: ['task_b', 'task_up', 'task_c'],
  waitingFor: ['task_b', 'task_up'],
  gatingWaitingFor: ['task_b', 'task_up'],
  dependencyEdges: [
    { taskId: 'task_b', title: '补回滚步骤', status: 'review', mode: 'done', explicit: false, state: 'waiting-accept', reportPending: true, unlockableDownstream: 2 },
    { taskId: 'task_up', title: '导出流程重构', status: 'review', mode: 'report', explicit: true, state: 'waiting-report' },
    { taskId: 'task_c', title: '已放行任务', status: 'done', mode: 'done', explicit: false, state: 'done' },
  ],
  blockingDownstream: 0,
}
const taskSingle = {
  id: 'task_single', title: '单条依赖卡', status: 'draft', workspaceId: 'ws-a', priority: 'normal', round: 1,
  createdAt: now - 55_000, updatedAt: now - 5_000,
  dependsOn: ['task_b'], waitingFor: ['task_b'], gatingWaitingFor: ['task_b'],
  dependencyEdges: [{ taskId: 'task_b', title: '补回滚步骤', status: 'review', mode: 'done', explicit: false, state: 'waiting-accept', reportPending: true, unlockableDownstream: 2 }],
}
const taskDone2 = {
  id: 'task_done2', title: '已验收任务', status: 'done', workspaceId: 'ws-a', priority: 'normal', round: 1,
  createdAt: now - 68_000, updatedAt: now - 6_500, dependsOn: [], waitingFor: [], dependencyEdges: [],
}
const taskAll = {
  id: 'task_all', title: '全部已放行', status: 'draft', workspaceId: 'ws-a', priority: 'normal', round: 1,
  createdAt: now - 50_000, updatedAt: now - 5_000, dependsOn: ['task_c', 'task_done2'], waitingFor: [],
  dependencyEdges: [
    { taskId: 'task_c', title: '已放行任务', status: 'done', mode: 'done', explicit: false, state: 'done' },
    { taskId: 'task_done2', title: '已验收任务', status: 'done', mode: 'done', explicit: false, state: 'done' },
  ],
}
const taskRun = {
  id: 'task_run', title: '补依赖后继续', status: 'running', workspaceId: 'ws-a', workspaceIds: ['ws-a'],
  priority: 'normal', round: 1, createdAt: now - 45_000, updatedAt: now - 4_000, lastActivityAt: now - 4_000,
  primarySessionId: 's-work', sessionCount: 1, dependsOn: ['task_b'], waitingFor: ['task_b'], gatingWaitingFor: ['task_b'],
  dependencyEdges: [{ taskId: 'task_b', title: '补回滚步骤', status: 'review', mode: 'done', explicit: false, state: 'waiting-accept', reportPending: true }],
}
const detailOf = row => ({ task: { ...row }, acceptance: [], timeline: [], sessions: [], reportMaterials: [] })
const calls = []
const depCalls = []
const view = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_commander', workspaceId: 'ws-a', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: { done: 1, draft: 3, review: 2, running: 1 },
  workspaces: [{ id: 'ws-a', name: 'dsh-commander', path: '/tmp/a', allowed: true, summary: '', policy: 'inherit' }],
  tasks: [taskUp, taskB, taskC, taskDone2, taskDown, taskSingle, taskAll, taskRun], workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
  dependencyDefaultMode: 'done',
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
  repairTaskReply: async () => ({ ok: true, data: {} }),
  setDependencyUnlock: async (taskId, dependencyId, mode, options = {}) => {
    calls.push({ taskId, dependencyId, mode, reset: options.reset === true })
    return { ok: true, data: {} }
  },
  setTaskDependencies: async (taskId, dependsOn, options = {}) => {
    depCalls.push({ taskId, dependsOn: [...dependsOn], reason: options.reason })
    return { ok: true, data: {} }
  },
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
const all = selector => [...container.querySelectorAll(selector)]
const card = id => q(`.dshc-board-card[data-task-id="${id}"]`)
const row = (taskId, depId) => q(`.dshc-board-card[data-task-id="${taskId}"] .dshc-dep-row[data-dep-id="${depId}"]`)
const click = async element => { await act(async () => { element?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) }) }

// 1) 卡片第 4 行：单条 / 多条折叠 / 空态 / 右上角胶囊移除
check('单条依赖：锁链 + 标题 + 开关', row('task_single', 'task_b') !== null
  && row('task_single', 'task_b')?.querySelector('.dshc-dep-row-icon svg') !== null
  && row('task_single', 'task_b')?.querySelector('.dshc-dep-row-title')?.textContent === '补回滚步骤'
  && row('task_single', 'task_b')?.querySelector('.dshc-dep-switch')?.getAttribute('data-mode') === 'done')
check('标题前没有彩色圆点', card('task_single')?.querySelector('.dshc-dep-row .dshc-dep-dot') == null)
check('单条未满足显示「阻塞」', row('task_single', 'task_b')?.querySelector('.dshc-dep-state')?.textContent === '阻塞')
check('多条默认折叠：不渲染逐条列表', card('task_down')?.querySelector('.dshc-dep-list') == null)
const summaryText = card('task_down')?.querySelector('.dshc-dep-summary')?.textContent ?? ''
check('多条摘要：依赖 N · 阻塞 n · 等待 n', summaryText.includes('依赖 3') && summaryText.includes('阻塞 1') && summaryText.includes('等待 1'), summaryText)
check('种子旧 chip 不再渲染', card('task_down')?.querySelector('.dshc-dep-chip') == null)
check('全部放行：摘要显示已放行', card('task_all')?.querySelector('.dshc-dep-summary')?.textContent?.includes('已放行') === true)
check('无依赖任务不渲染依赖区', card('task_up')?.querySelector('.dshc-deps') == null)
check('右上角不再有阻塞胶囊', card('task_up')?.querySelector('.dshc-board-badge[data-tone="blocking"]') == null)
check('其它角标保留（待报/未读）', card('task_b')?.querySelector('.dshc-board-badge[data-tone="report"]') !== null
  && card('task_b')?.querySelector('.dshc-board-badge[data-tone="unread"]') !== null)

// 2) 展开 / 收起
const summary = card('task_down')?.querySelector('.dshc-dep-summary')
await click(summary)
check('点击摘要展开 3 条依赖', card('task_down')?.querySelectorAll('.dshc-dep-list .dshc-dep-row').length === 3)
check('展开后摘要仍显示同一组计数', card('task_down')?.querySelector('.dshc-dep-summary')?.textContent?.includes('阻塞 1') === true)
await click(card('task_down')?.querySelector('.dshc-dep-summary'))
check('再次点击收起', card('task_down')?.querySelector('.dshc-dep-list') == null)
await click(card('task_down')?.querySelector('.dshc-dep-summary'))

// 3) 行内改档位：立即写、无浮层、无二次确认
await click(row('task_single', 'task_b')?.querySelector('.dshc-dep-switch'))
await wait(10)
check('单条开关直接写 report', calls.length === 1 && calls[0].taskId === 'task_single' && calls[0].dependencyId === 'task_b' && calls[0].mode === 'report' && calls[0].reset === false, JSON.stringify(calls[0] ?? null))
check('不再出现任何浮层', q('.dshc-gate-pop') == null && q('.dshc-gate-sheet') == null && q('.dshc-gate-confirm') == null)
check('改档位后有 toast 反馈', q('.dshc-gate-toast')?.textContent?.includes('报告后放行') === true, q('.dshc-gate-toast')?.textContent ?? 'null')
await click(row('task_down', 'task_up')?.querySelector('.dshc-dep-switch'))
await wait(10)
check('展开行开关写 done', calls.length === 2 && calls[1].taskId === 'task_down' && calls[1].dependencyId === 'task_up' && calls[1].mode === 'done', JSON.stringify(calls[1] ?? null))
check('点开关不打开明细', q('.dshc-dm') == null)

// 4) 悬停依赖行 → 只高亮对应入边
const wrap = q('.dshc-board-columns-wrap')
check('找到看板覆盖层容器', wrap !== null)
if (wrap !== null) {
  Object.defineProperty(wrap, 'clientWidth', { configurable: true, value: 900 })
  Object.defineProperty(wrap, 'clientHeight', { configurable: true, value: 600 })
  const rectOf = (left, top) => ({
    left, top, width: 180, height: 110,
    right: left + 180, bottom: top + 110, x: left, y: top, toJSON() { return this },
  })
  wrap.getBoundingClientRect = () => rectOf(0, 0)
  const rects = {
    task_down: rectOf(20, 300),
    task_b: rectOf(232, 40),
    task_up: rectOf(232, 160),
    task_c: rectOf(232, 280),
  }
  for (const [id, rect] of Object.entries(rects)) {
    const element = card(id)
    if (element !== null) element.getBoundingClientRect = () => ({ ...rect, toJSON() { return this } })
  }
  await act(async () => { card('task_down')?.focus() })
  await flush()
  const rowB = row('task_down', 'task_b')
  await act(async () => { rowB?.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true })) })
  await flush()
  const highlighted = all('.dshc-dep-edge[data-highlight="true"]')
  check('悬停某条依赖只高亮一条入边', highlighted.length === 1, String(highlighted.length))
  check('高亮的边 = 当前依赖行对应的边', highlighted[0]?.getAttribute('data-edge-key') === 'task_b->task_down', highlighted[0]?.getAttribute('data-edge-key') ?? 'null')
  await act(async () => { rowB?.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true })) })
  await flush()
  check('移出依赖行取消高亮', all('.dshc-dep-edge[data-highlight="true"]').length === 0)
}

// 5) 明细抽屉：同一行内开关，不再打开浮层
await act(async () => { card('task_down')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await wait(40)
check('明细打开', q('.dshc-dm') !== null)
check('明细逐条依赖都有行内开关', all('.dshc-dm-dep-row .dshc-dep-switch').length === 3, String(all('.dshc-dm-dep-row .dshc-dep-switch').length))
check('明细不再打开档位浮层', q('.dshc-gate-pop') == null && q('.dshc-gate-sheet') == null)
const drawerRowB = q('.dshc-dm-dep-row[data-dep-id="task_b"]')
check('明细默认档位：显示「默认」', drawerRowB?.querySelector('.dshc-dm-dep-source')?.textContent === '默认', drawerRowB?.querySelector('.dshc-dm-dep-source')?.textContent ?? 'null')
check('明细人设档位：显示「人设」', q('.dshc-dm-dep-row[data-dep-id="task_up"] .dshc-dm-dep-source')?.textContent === '人设')
await click(drawerRowB?.querySelector('.dshc-dep-switch'))
await wait(10)
check('明细开关写 report', calls.length === 3 && calls[2].taskId === 'task_down' && calls[2].dependencyId === 'task_b' && calls[2].mode === 'report', JSON.stringify(calls[2] ?? null))
check('明细开关后抽屉保持打开', q('.dshc-dm') !== null)
await act(async () => {
  const closeButton = q(`.dshc-dm-head-actions [aria-label="${t('board.drawer.close')}"]`)
  closeButton?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
})
await wait(30)
check('关闭明细', q('.dshc-dm') == null)

// 6) 人用依赖编辑器（补/删边 + 开工提示 + 5 秒撤销）回归
await act(async () => { card('task_run')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await wait(30)
check('抽屉打开（已开工任务）', q('.dshc-dm') !== null && q('.dshc-dm-deps-edit') !== null)
check('抽屉依赖行显示「下一轮等待」', [...all('.dshc-dm-dep-meta')].some(node => node.textContent === '下一轮等待验收'), all('.dshc-dm-dep-meta').map(node => node.textContent).join('|'))
await click(q('.dshc-dm-deps-edit'))
check('编辑器打开', q('.dshc-dm-dep-editor') !== null)
check('编辑器有开工提示', q('.dshc-dm-dep-editor-hint[data-tone="warning"]')?.textContent?.includes('只影响下一次派发') === true)
check('编辑器列出当前依赖', q('.dshc-dm-dep-editor-list li[data-dep-id="task_b"]') !== null)
await click(q('.dshc-dm-dep-editor-list li[data-dep-id="task_b"] .dshc-dm-dep-editor-remove'))
check('移除依赖后草稿清空', q('.dshc-dm-dep-editor-list li[data-dep-id="task_b"]') == null)
const candidate = [...all('.dshc-dm-dep-editor-candidate')].find(button => button.textContent?.includes('导出流程重构'))
await click(candidate)
check('添加候选依赖', q('.dshc-dm-dep-editor-list li[data-dep-id="task_up"]') !== null)
await click(q('.dshc-dm-dep-editor-actions .dshc-dm-btn[data-variant="primary"]'))
await wait(30)
check('保存调用人用依赖路由（全量替换）', depCalls.length === 1 && depCalls[0].taskId === 'task_run' && JSON.stringify(depCalls[0].dependsOn) === JSON.stringify(['task_up']), JSON.stringify(depCalls[0] ?? null))
check('保存后编辑器关闭', q('.dshc-dm-dep-editor') == null)
check('保存 toast 提示只影响下一次派发', q('.dshc-gate-toast')?.textContent?.includes('只影响下一次派发') === true, q('.dshc-gate-toast')?.textContent ?? 'null')
await click(q('.dshc-gate-toast-undo'))
await wait(30)
check('5 秒撤销写回旧依赖', depCalls.length === 2 && JSON.stringify(depCalls[1].dependsOn) === JSON.stringify(['task_b']), JSON.stringify(depCalls[1] ?? null))

// 7) 设置页默认档位影响「默认/人设」判定（读回 dependencyDefaultMode）
await act(async () => {
  const closeButton = q(`.dshc-dm-head-actions [aria-label="${t('board.drawer.close')}"]`)
  closeButton?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
})
await wait(20)
await act(async () => { store.notify({ dependencyDefaultMode: 'report' }) })
await act(async () => { card('task_down')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await wait(30)
check('默认档位改为 report 后，同档位显示「默认」', q('.dshc-dm-dep-row[data-dep-id="task_up"] .dshc-dm-dep-source')?.textContent === '默认')
check('低于默认档位的显式边显示「人设」', q('.dshc-dm-dep-row[data-dep-id="task_b"] .dshc-dm-dep-source')?.textContent === '人设')

const failed = checks.filter(item => !item.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
if (failed.length > 0) {
  for (const item of failed) console.error(`FAILED: ${item.id} — ${item.detail}`)
  process.exit(1)
}
// jsdom/React 的 toast/标题重试定时器会让进程保持存活；断言结束后显式退出。
process.exit(0)
