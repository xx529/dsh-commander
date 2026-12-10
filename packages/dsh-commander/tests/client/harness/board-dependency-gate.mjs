#!/usr/bin/env node
/**
 * 依赖档位 chip 浮层 harness（真实 `lib/client.js` + jsdom）：
 *  - 卡片第 4 行：chip 档位词、+N、全放行汇总、标题「阻塞 N」；
 *  - 点 chip 弹浮层：当前档位/默认/人设、放宽二次确认（含可解锁下游数）、
 *    收紧立即生效 + 5 秒撤销、↺ 恢复默认、Esc 关闭并回到 chip；
 *  - 640 以下 / 粗指针：底部面板 + 遮罩；
 *  - 人用依赖编辑器（2026-12-10）：抽屉「编辑依赖」补/删边、开工提示、保存调用全量替换、5 秒撤销；
 *    已开工任务 chip 显示「下一轮」而不是「等待」。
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
// 已开工（running）任务：依赖未放行只表示「下一轮等待」，chip 加「下一轮」小标。
const taskRun = {
  id: 'task_run', title: '补依赖后继续', status: 'running', workspaceId: 'ws-a', workspaceIds: ['ws-a'],
  priority: 'normal', round: 1, createdAt: now - 45_000, updatedAt: now - 4_000, lastActivityAt: now - 4_000,
  primarySessionId: 's-work', sessionCount: 1, dependsOn: ['task_b'], waitingFor: ['task_b'], gatingWaitingFor: ['task_b'],
  dependencyEdges: [{ taskId: 'task_b', title: '补回滚步骤', status: 'review', mode: 'done', explicit: false, state: 'waiting-accept' }],
}
const detailOf = row => ({ task: { ...row }, acceptance: [], timeline: [], sessions: [], reportMaterials: [] })
const calls = []
const depCalls = []
const view = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_commander', workspaceId: 'ws-a', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: { done: 1, draft: 2, review: 1 },
  workspaces: [{ id: 'ws-a', name: 'dsh-commander', path: '/tmp/a', allowed: true, summary: '', policy: 'inherit' }],
  tasks: [taskUp, taskB, taskC, taskDown, taskAll, taskRun], workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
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
const chipOf = depId => q(`.dshc-board-card[data-task-id="task_down"] .dshc-dep-chip[data-dep-id="${depId}"]`)

// 1) 卡片第 4 行
check('依赖条渲染', q('.dshc-board-card[data-task-id="task_down"] .dshc-dep-strip') !== null)
check('宽屏显示 2 枚 chip', all('.dshc-board-card[data-task-id="task_down"] .dshc-dep-chip').length === 2, String(all('.dshc-board-card[data-task-id="task_down"] .dshc-dep-chip').length))
check('+N 显示剩余 1 条', q('.dshc-board-card[data-task-id="task_down"] .dshc-dep-more')?.textContent === '+1', q('.dshc-board-card[data-task-id="task_down"] .dshc-dep-more')?.textContent ?? 'null')
check('chip 显示报告后档位', chipOf('task_up')?.getAttribute('data-mode') === 'report')
check('阻塞徽标显示 1', q('.dshc-board-card[data-task-id="task_up"] .dshc-board-badge[data-tone="blocking"]')?.textContent === '阻塞 1', q('.dshc-board-card[data-task-id="task_up"] .dshc-board-badge[data-tone="blocking"]')?.textContent ?? 'null')
check('全放行卡显示汇总 chip', q('.dshc-board-card[data-task-id="task_all"] .dshc-dep-summary') !== null)
check('已开工未放行 chip 标「下一轮」', q('.dshc-board-card[data-task-id="task_run"] .dshc-dep-chip')?.getAttribute('data-next-round') === 'true' && q('.dshc-board-card[data-task-id="task_run"] .dshc-dep-chip-round')?.textContent === '下一轮', q('.dshc-board-card[data-task-id="task_run"] .dshc-dep-chip-round')?.textContent ?? 'null')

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

// 8) 人用依赖编辑器（补/删边 + 开工提示 + 5 秒撤销）
window.innerWidth = 1440
await act(async () => { window.dispatchEvent(new window.Event('resize')) })
await flush()
const cardRun = q('.dshc-board-card[data-task-id="task_run"]')
await act(async () => { cardRun?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await wait(30)
check('抽屉打开（已开工任务）', q('.dshc-dm') !== null && q('.dshc-dm-deps-edit') !== null)
check('抽屉依赖状态显示「下一轮等待」', [...all('.dshc-dm-dep-meta')].some(node => node.textContent === '下一轮等待验收'), all('.dshc-dm-dep-meta').map(node => node.textContent).join('|'))
await act(async () => { q('.dshc-dm-deps-edit')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await flush()
check('编辑器打开', q('.dshc-dm-dep-editor') !== null)
check('编辑器有开工提示', q('.dshc-dm-dep-editor-hint[data-tone="warning"]')?.textContent?.includes('只影响下一次派发') === true, q('.dshc-dm-dep-editor-hint[data-tone="warning"]')?.textContent ?? 'null')
check('编辑器列出当前依赖', q('.dshc-dm-dep-editor-list li[data-dep-id="task_b"]') !== null)
const removeButton = q('.dshc-dm-dep-editor-list li[data-dep-id="task_b"] .dshc-dm-dep-editor-remove')
await act(async () => { removeButton?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await flush()
check('移除依赖后草稿清空', q('.dshc-dm-dep-editor-list li[data-dep-id="task_b"]') === null)
const candidate = [...all('.dshc-dm-dep-editor-candidate')].find(button => button.textContent?.includes('导出流程重构'))
await act(async () => { candidate?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await flush()
check('添加候选依赖', q('.dshc-dm-dep-editor-list li[data-dep-id="task_up"]') !== null)
const saveDeps = q('.dshc-dm-dep-editor-actions .dshc-dm-btn[data-variant="primary"]')
await act(async () => { saveDeps?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await wait(30)
check('保存调用人用依赖路由（全量替换）', depCalls.length === 1 && depCalls[0].taskId === 'task_run' && JSON.stringify(depCalls[0].dependsOn) === JSON.stringify(['task_up']), JSON.stringify(depCalls[0] ?? null))
check('保存后编辑器关闭', q('.dshc-dm-dep-editor') === null)
check('保存 toast 提示只影响下一次派发', q('.dshc-gate-toast')?.textContent?.includes('只影响下一次派发') === true, q('.dshc-gate-toast')?.textContent ?? 'null')
const undoDeps = q('.dshc-gate-toast-undo')
await act(async () => { undoDeps?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await wait(30)
check('5 秒撤销写回旧依赖', depCalls.length === 2 && JSON.stringify(depCalls[1].dependsOn) === JSON.stringify(['task_b']), JSON.stringify(depCalls[1] ?? null))

// 9) 明细内打开档位浮层：关明细（X / Esc / 遮罩）必须同步收掉浮层；
//    重开明细不带出旧浮层，也不残留上一条边的临时档位选择；浮层内 Esc 只关浮层。
const clickDrawerClose = async () => {
  const closeButton = q(`.dshc-dm-head-actions [aria-label="${t('board.drawer.close')}"]`)
  await act(async () => { closeButton?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
  await wait(30)
}
const openDownDrawer = async () => {
  const cardDown = q('.dshc-board-card[data-task-id="task_down"]')
  await act(async () => { cardDown?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
  await wait(40)
}
const openDrawerGate = async depId => {
  const row = q(`.dshc-dm-dep-row[data-dep-id="${depId}"]`)
  await act(async () => { row?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
  await wait(20)
}
const escOn = async node => {
  await act(async () => { node?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
  await wait(30)
}

// 先收掉上一段打开的 task_run 明细。
await clickDrawerClose()
check('上一段明细已关闭', q('.dshc-dm') === null)

// 9a) 点 X 关明细
await openDownDrawer()
check('明细打开（task_down）', q('.dshc-dm') !== null && q('.dshc-dm-dep-row[data-dep-id="task_b"]') !== null)
await openDrawerGate('task_b')
check('明细内打开依赖档位浮层', q('.dshc-gate-pop') !== null)
await act(async () => { all('.dshc-gate-seg-btn')[1]?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await flush()
check('临时选择「报告后」进入确认态', q('.dshc-gate-confirm') !== null)
await clickDrawerClose()
check('X 关明细后浮层消失', q('.dshc-gate-pop') === null && q('.dshc-gate-sheet') === null)
check('X 关明细后明细消失', q('.dshc-dm') === null)

// 9b) 重开明细：无旧浮层、无上一条边的临时选择
await openDownDrawer()
check('重开明细不带出旧浮层', q('.dshc-gate-pop') === null && q('.dshc-gate-confirm') === null)
await openDrawerGate('task_b')
check('重开浮层复位到当前档位（验收后）无确认态',
  q('.dshc-gate-confirm') === null
  && q('.dshc-gate-current')?.textContent?.includes('验收后（默认）') === true
  && all('.dshc-gate-seg-btn')[0]?.getAttribute('data-selected') === 'true',
  q('.dshc-gate-current')?.textContent ?? 'null')

// 9c) 浮层内 Esc：只关浮层，不连带关闭明细
await escOn(q('.dshc-gate-pop'))
check('浮层内 Esc 只关浮层', q('.dshc-gate-pop') === null && q('.dshc-dm') !== null)

// 9d) 焦点不在浮层内时按 Esc（文档级）：关明细，同时浮层必须一起消失
await openDrawerGate('task_b')
check('再次打开浮层', q('.dshc-gate-pop') !== null)
await escOn(q('.dshc-dm'))
check('Esc 关明细后浮层消失', q('.dshc-dm') === null && q('.dshc-gate-pop') === null && q('.dshc-gate-sheet') === null)

// 9e) 点遮罩关明细
await openDownDrawer()
await openDrawerGate('task_up')
check('遮罩场景浮层已打开', q('.dshc-gate-pop') !== null)
await act(async () => { q('.dshc-dm-backdrop')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await wait(30)
check('点遮罩关明细后浮层消失', q('.dshc-dm') === null && q('.dshc-gate-pop') === null)

// 9f) 再开明细：浮层默认关闭，且不残留上一条边（task_up）的临时档位
await openDownDrawer()
check('遮罩关闭后再开明细无旧浮层', q('.dshc-gate-pop') === null)
await openDrawerGate('task_up')
check('重开浮层复位到上一条边的当前档位（报告后）',
  q('.dshc-gate-confirm') === null && q('.dshc-gate-current')?.textContent?.includes('报告后（人设）') === true,
  q('.dshc-gate-current')?.textContent ?? 'null')
await clickDrawerClose()
check('收尾关闭明细无残留浮层', q('.dshc-dm') === null && q('.dshc-gate-pop') === null)

await act(async () => { root.unmount() })
container.remove()
const failed = checks.filter(item => !item.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
if (failed.length > 0) process.exitCode = 1
process.exit(process.exitCode ?? 0)
