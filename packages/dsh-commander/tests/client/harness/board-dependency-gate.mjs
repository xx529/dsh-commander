#!/usr/bin/env node
/**
 * 依赖档位 chip 浮层 harness（真实 `lib/client.js` + jsdom）：
 *  - 卡片第 4 行：chip 档位词、+N、全放行汇总、标题「阻塞 N」；
 *  - 点 chip 弹浮层：当前档位/默认/人设、放宽二次确认（含可解锁下游数）、
 *    收紧立即生效 + 5 秒撤销、↺ 恢复默认、Esc 关闭并回到 chip；
 *  - 640 以下 / 粗指针：底部面板 + 遮罩。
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
// jsdom 没有 matchMedia：按当前 innerWidth 模拟 NARROW_QUERY（620 以下为窄屏）。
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
const taskUp = {
  id: 'task_up', title: '导出流程重构', status: 'review', workspaceId: 'ws-a', workspaceIds: ['ws-a'],
  priority: 'normal', round: 1, createdAt: now - 90_000, updatedAt: now - 9_000, lastActivityAt: now - 9_000,
  dependsOn: [], waitingFor: [], dependencyEdges: [], blockingDownstream: 1,
  acceptanceCount: 1, evidenceInsufficientCount: 0, sessionCount: 1, capability: { status: 'applied', enabledCount: 1, disabledCount: 0 },
}
const taskB = {
  id: 'task_b', title: '补回滚步骤', status: 'review', workspaceId: 'ws-a', priority: 'normal', round: 1,
  createdAt: now - 80_000, updatedAt: now - 8_000, dependsOn: [], waitingFor: [], dependencyEdges: [],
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
    { taskId: 'task_up', title: '导出流程重构', status: 'review', mode: 'report', explicit: true, state: 'report-ready' },
    { taskId: 'task_c', title: '已放行任务', status: 'done', mode: 'done', explicit: false, state: 'done' },
  ],
  blockingDownstream: 0,
}
const taskAll = {
  id: 'task_all', title: '全部已放行', status: 'draft', workspaceId: 'ws-a', priority: 'normal', round: 1,
  createdAt: now - 50_000, updatedAt: now - 5_000, dependsOn: ['task_c'], waitingFor: [],
  dependencyEdges: [{ taskId: 'task_c', title: '已放行任务', status: 'done', mode: 'done', explicit: false, state: 'done' }],
}
const detailOf = row => ({ task: { ...row }, acceptance: [], timeline: [], sessions: [], reportMaterials: [] })
const calls = []
const view = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_commander', workspaceId: 'ws-a', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: { done: 1, draft: 2, review: 1 },
  workspaces: [{ id: 'ws-a', name: 'dsh-commander', path: '/tmp/a', allowed: true, summary: '', policy: 'inherit' }],
  tasks: [taskUp, taskB, taskC, taskDown, taskAll], workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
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
  repairTaskReply: async () => ({ ok: true, data: {} }),
  setDependencyUnlock: async (taskId, dependencyId, mode, options = {}) => {
    calls.push({ taskId, dependencyId, mode, reset: options.reset === true })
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
const chipOf = depId => q(`.dshc-board-card[data-task-id="task_down"] .dshc-dep-chip[data-dep-id="${depId}"]`)

// 1) 卡片第 4 行
check('依赖条渲染', q('.dshc-board-card[data-task-id="task_down"] .dshc-dep-strip') !== null)
check('宽屏显示 2 枚 chip', all('.dshc-board-card[data-task-id="task_down"] .dshc-dep-chip').length === 2, String(all('.dshc-board-card[data-task-id="task_down"] .dshc-dep-chip').length))
check('+N 显示剩余 1 条', q('.dshc-board-card[data-task-id="task_down"] .dshc-dep-more')?.textContent === '+1', q('.dshc-board-card[data-task-id="task_down"] .dshc-dep-more')?.textContent ?? 'null')
check('chip 显示报告后档位', chipOf('task_up')?.getAttribute('data-mode') === 'report')
check('阻塞徽标显示 1', q('.dshc-board-card[data-task-id="task_up"] .dshc-board-badge[data-tone="blocking"]')?.textContent === '阻塞 1', q('.dshc-board-card[data-task-id="task_up"] .dshc-board-badge[data-tone="blocking"]')?.textContent ?? 'null')
check('全放行卡显示汇总 chip', q('.dshc-board-card[data-task-id="task_all"] .dshc-dep-summary') !== null)

// 2) 点 chip 弹浮层：默认档位 + 当前档位文案
const chipB = chipOf('task_b')
await act(async () => { chipB?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await wait(20)
check('浮层打开（宽屏锚定）', q('.dshc-gate-pop') !== null)
check('浮层无底部面板', q('.dshc-gate-sheet') === null)
check('当前档位：验收后（默认）', q('.dshc-gate-current')?.textContent?.includes('验收后（默认）') === true, q('.dshc-gate-current')?.textContent ?? 'null')
check('默认时 ↺ 置灰', q('.dshc-gate-link[data-disabled="true"]') !== null)

// 3) 放宽 → 二次确认（含可解锁下游数）→ 取消不写盘
await act(async () => { all('.dshc-gate-seg-btn')[1]?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await flush()
check('选中报告后进入确认态', q('.dshc-gate-confirm') !== null)
check('确认文案含「不等人验收」', q('.dshc-gate-confirm-body')?.textContent?.includes('不等人验收') === true)
check('确认文案含可解锁下游数', q('.dshc-gate-confirm-count')?.textContent?.includes('2 个下游') === true, q('.dshc-gate-confirm-count')?.textContent ?? 'null')
const cancel = all('.dshc-gate-confirm-actions .dshc-gate-btn')[0]
await act(async () => { cancel?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await flush()
check('取消不写盘', calls.length === 0)
// 取消后回到 open 态；再次点「报告后」进入确认，再确认。
await act(async () => { all('.dshc-gate-seg-btn')[1]?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await flush()
const confirm = all('.dshc-gate-confirm-actions .dshc-gate-btn')[1]
await act(async () => { confirm?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await wait(20)
check('确认放宽写入 report', calls.length === 1 && calls[0].mode === 'report' && calls[0].reset === false, JSON.stringify(calls))
check('确认后浮层关闭', q('.dshc-gate-pop') === null)
check('放宽 toast', q('.dshc-gate-toast')?.textContent?.includes('报告后放行') === true, q('.dshc-gate-toast')?.textContent ?? 'null')

// 4) 收紧立即生效 + 5 秒撤销
await act(async () => { chipOf('task_up')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await wait(20)
check('人设报告后：当前档位文案', q('.dshc-gate-current')?.textContent?.includes('报告后（人设）') === true, q('.dshc-gate-current')?.textContent ?? 'null')
check('人设时有 ↺', q('.dshc-gate-link')?.textContent?.includes('恢复默认') === true)
await act(async () => { all('.dshc-gate-seg-btn')[0]?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await wait(20)
check('收紧写入 done 且不二次确认', calls.length === 2 && calls[1].mode === 'done' && q('.dshc-gate-pop') === null, JSON.stringify(calls))
check('收紧 toast 带撤销', q('.dshc-gate-toast-undo') !== null)
await act(async () => { q('.dshc-gate-toast-undo')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await wait(20)
check('撤销写回 report', calls.length === 3 && calls[2].mode === 'report')

// 5) ↺ 恢复默认
await act(async () => { chipOf('task_up')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await wait(20)
const reset = all('.dshc-gate-link').find(button => button.textContent?.includes('恢复默认'))
await act(async () => { reset?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await wait(20)
check('恢复默认写 reset=true', calls.length === 4 && calls[3].reset === true, JSON.stringify(calls))
check('恢复默认 toast', q('.dshc-gate-toast')?.textContent?.includes('恢复默认') === true)

// 6) Esc 关闭并把焦点还给 chip
// 宽屏只渲染前 2 枚 chip（task_c 在 +1 后面）；用可见的 task_b 验证 Esc/焦点返回。
const chipForEsc = chipOf('task_b')
await act(async () => { chipForEsc?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await wait(20)
const pop = q('.dshc-gate-pop')
check('重新打开浮层', pop !== null)
await act(async () => { pop?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
await wait(30)
check('Esc 关闭浮层', q('.dshc-gate-pop') === null)
check('Esc 后焦点回到 chip', document.activeElement?.getAttribute?.('data-dep-id') === 'task_b', `${document.activeElement?.className ?? 'null'}|${document.activeElement?.getAttribute?.('data-dep-id') ?? 'none'}`)

// 7) 640 以下：底部面板 + 遮罩
window.innerWidth = 620
await act(async () => { window.dispatchEvent(new window.Event('resize')) })
await flush()
// 620 下只渲染 1 枚 chip（blocking 最优先 = task_b）
const chipNarrow = q('.dshc-board-card[data-task-id="task_down"] .dshc-dep-chip')
await act(async () => { chipNarrow?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await wait(20)
check('窄屏改用底部面板', q('.dshc-gate-sheet') !== null && q('.dshc-gate-pop') === null)
check('面板有遮罩', q('.dshc-gate-sheet-overlay') !== null)
check('面板 dialog aria-modal', q('.dshc-gate-sheet')?.getAttribute('role') === 'dialog' && q('.dshc-gate-sheet')?.getAttribute('aria-modal') === 'true')
await act(async () => { q('.dshc-gate-sheet-overlay')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await wait(20)
check('点遮罩关闭面板', q('.dshc-gate-sheet') === null)

await act(async () => { root.unmount() })
container.remove()
const failed = checks.filter(item => !item.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
if (failed.length > 0) process.exitCode = 1
process.exit(process.exitCode ?? 0)
