#!/usr/bin/env node
/**
 * 运行中卡片实时活动截图夹具（真实 `lib/client.js` + jsdom + 真实 CSS/token）：
 * 四张「运行中」卡 —— 工具执行中（含 5 条轨迹）、刚派发无工具、会话已停止、紧凑卡；
 * 生成自包含 HTML 供无头 Chrome 截图，并断言活动块/紧凑指示只出现在运行中卡、
 * hover 浮层不改变卡片高度。
 *
 * 用法：node board-activity-shot.mjs [lib/client.js] [out-dir]
 * 默认输出：packages/dsh-commander/tests/artifacts/board-activity/
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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
    console.error(`[board-activity-shot] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-activity-shot] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
    process.exit(2)
  }
}

const { JSDOM } = load('jsdom')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const outDir = process.argv[3] ?? resolve(here, '../../artifacts/board-activity')
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost/', pretendToBeVisual: true,
})
const { window } = dom
globalThis.window = window
globalThis.document = window.document
try { globalThis.navigator = window.navigator } catch { /* read-only */ }
for (const key of ['Node', 'Element', 'HTMLElement', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent']) {
  if (window[key] !== undefined) globalThis[key] = window[key]
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
// jsdom 没有布局：给活动块一个稳定的矩形，浮层下方展开（与真实 Chrome 中的位置一致）。
const originalRect = window.Element.prototype.getBoundingClientRect
window.Element.prototype.getBoundingClientRect = function patchedRect() {
  const rect = (top, bottom) => ({ x: 20, y: top, top, left: 20, right: 220, bottom, width: 200, height: bottom - top, toJSON() { return this } })
  if (this instanceof window.HTMLElement && this.classList.contains('dshc-activity')) return rect(300, 348)
  // 列 body 在地面上从 0 到 1100：让浮层判定「下方有空间」，与真实看板一致（否则 jsdom 零矩形会选上方并被裁）。
  if (this instanceof window.HTMLElement && this.classList.contains('dshc-board-column-body')) return rect(0, 1100)
  return originalRect.call(this)
}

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

const now = Date.now()
const WS = 'ws_activity'
const runRuntime = (extra = {}) => ({
  round: 1,
  startedAt: now - 9 * 60_000,
  elapsedMs: 9 * 60_000,
  steps: 24,
  sessionRunning: true,
  sessionLive: true,
  turnStateKnown: true,
  ...extra,
})
const tool = (extra) => ({
  callId: 'c1', name: 'read', detail: 'src/host/index.ts', startedAt: now - 8_000,
  endedAt: now - 7_800, durationMs: 200, status: 'done', ...extra,
})

const tasks = [
  {
    id: 'task_live', title: '让运行中卡片展示当前会话的 tool call', status: 'running',
    workspaceId: WS, requirement: '运行中实时状态', priority: 'high',
    updatedAt: now - 3_000, createdAt: now - 9 * 60_000, statusEnteredAt: now - 1_000, round: 1,
    primarySessionId: 'sess_live', primarySessionTitle: '看板运行中卡片实时活动',
    acceptanceCount: 0,
    runtime: runRuntime({
      steps: 24,
      activity: {
        phase: 'tool',
        current: tool({ callId: 'c_build', name: 'bash', detail: 'npm run build --watch', startedAt: now - 5_000, endedAt: undefined, durationMs: undefined, status: 'running' }),
        recent: [
          tool({ callId: 'c_build', name: 'bash', detail: 'npm run build --watch', startedAt: now - 5_000, endedAt: undefined, durationMs: undefined, status: 'running' }),
          tool({ callId: 'c_edit', name: 'edit', detail: 'src/client/BoardPage.tsx', startedAt: now - 12_000, endedAt: now - 11_660, durationMs: 340 }),
          tool({ callId: 'c_read', name: 'read', detail: 'src/client/styles.ts', startedAt: now - 15_000, endedAt: now - 13_800, durationMs: 1_200 }),
          tool({ callId: 'c_grep', name: 'grep', detail: 'dshc-board-card-identity', startedAt: now - 17_000, endedAt: now - 16_920, durationMs: 80 }),
          tool({ callId: 'c_write', name: 'write', detail: 'docs/architecture/board-card-activity-contract-patch.md', startedAt: now - 21_000, endedAt: now - 18_900, durationMs: 2_100 }),
        ],
        lastEventAt: now - 3_000,
        turnStartedAt: now - 9 * 60_000,
        lastReplyAt: now - 40_000,
        toolCalls: 24,
      },
    }),
  },
  {
    id: 'task_think', title: '整理活动数据来源与刷新策略', status: 'running',
    workspaceId: WS, requirement: '运行中实时状态', priority: 'normal',
    updatedAt: now - 3_000, createdAt: now - 4 * 60_000, statusEnteredAt: now - 3_000, round: 1,
    primarySessionId: 'sess_think', primarySessionTitle: '刷新与合并策略讨论',
    acceptanceCount: 0,
    runtime: runRuntime({
      startedAt: now - 4 * 60_000, steps: 8,
      activity: {
        phase: 'thinking', recent: [], toolCalls: 0,
        lastEventAt: now - 3_000, turnStartedAt: now - 60_000, lastReplyAt: now - 40_000,
      },
    }),
  },
  {
    id: 'task_stopped', title: '把工具耗时写进迷你时间线', status: 'running',
    workspaceId: WS, requirement: '运行中实时状态', priority: 'normal',
    updatedAt: now - 125_000, createdAt: now - 30 * 60_000, statusEnteredAt: now - 4_000, round: 1,
    primarySessionId: 'sess_stopped', primarySessionTitle: '耗时字段与事件中断',
    acceptanceCount: 0,
    runtime: runRuntime({
      startedAt: now - 30 * 60_000, elapsedMs: 1_675_000, steps: 17,
      sessionRunning: false, sessionLive: false, endedAt: now - 125_000,
      activity: {
        phase: 'ended', toolCalls: 17, lastEventAt: now - 125_000, turnStartedAt: now - 20 * 60_000,
        current: tool({ callId: 'c_sleep', name: 'bash', detail: 'sleep 600 && npm test', startedAt: now - 167_000, endedAt: now - 125_000, durationMs: 42_000, status: 'error', error: 'session-stopped' }),
        recent: [
          tool({ callId: 'c_sleep', name: 'bash', detail: 'sleep 600 && npm test', startedAt: now - 167_000, endedAt: now - 125_000, durationMs: 42_000, status: 'error', error: 'session-stopped' }),
          tool({ callId: 'c_test', name: 'bash', detail: 'pnpm test', startedAt: now - 180_000, endedAt: now - 170_000, durationMs: 10_000 }),
          tool({ callId: 'c_read2', name: 'read', detail: 'src/host/query/task-runtime.ts', startedAt: now - 185_000, endedAt: now - 184_600, durationMs: 400 }),
        ],
      },
    }),
  },
  {
    id: 'task_compact', title: '紧凑卡只保留脉冲点与工具名', status: 'running',
    workspaceId: WS, requirement: '运行中实时状态', priority: 'low',
    updatedAt: now - 2_000, createdAt: now - 2 * 60_000, statusEnteredAt: now - 2_000, round: 1,
    primarySessionId: 'sess_compact', primarySessionTitle: '紧凑密度下的活动指示',
    acceptanceCount: 0,
    runtime: runRuntime({
      startedAt: now - 2 * 60_000, steps: 3,
      activity: {
        phase: 'tool', toolCalls: 3, lastEventAt: now - 2_000, turnStartedAt: now - 90_000,
        current: tool({ callId: 'c_glob', name: 'glob', detail: 'src/client/**/*.tsx', startedAt: now - 2_000, endedAt: undefined, durationMs: undefined, status: 'running' }),
        recent: [tool({ callId: 'c_glob', name: 'glob', detail: 'src/client/**/*.tsx', startedAt: now - 2_000, endedAt: undefined, durationMs: undefined, status: 'running' })],
      },
    }),
  },
  {
    id: 'task_queued', title: '排队中的任务不显示活动块', status: 'queued',
    workspaceId: WS, requirement: '运行中实时状态', priority: 'low',
    updatedAt: now - 9_000, createdAt: now - 60_000, statusEnteredAt: now - 5_000, round: 1,
    primarySessionId: 'sess_queued', primarySessionTitle: '排队占位',
    acceptanceCount: 0,
  },
]

function makeView(taskRows) {
  return {
    rev: 1, connection: 'live',
    binding: { sessionId: 'sess_commander', workspaceId: WS, workspacePath: '/tmp/activity', model: { provider: 'deepseek', model: 'deepseek-flash' } },
    commanderStatus: 'bound', panel: 'present', counts: {},
    workspaces: [{ id: WS, name: 'dsh-commander', path: '/tmp/activity', allowed: true, summary: '任务卡与看板', policy: 'inherit' }],
    tasks: taskRows, workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
    ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
  }
}
const listeners = new Set()
let view = makeView(tasks)
const store = {
  getSnapshot: () => view,
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
  notify(next) { view = { ...view, ...next }; for (const listener of listeners) listener() },
  start() {}, dispose() {}, refresh: async () => {},
  send: async () => ({ ok: true, messageId: 'req_1' }),
  sendInjection: async () => ({ ok: true, messageId: 'req_1' }),
  loadConfig: async () => {}, listSessions: async () => ({ ok: true, data: { sessions: [], truncated: false } }),
  bind: async () => ({ ok: true, data: {} }), saveConfig: async () => ({ ok: true, data: {} }),
  saveWorkspaces: async () => ({ ok: true, data: [] }), testJev: async () => ({ ok: true, data: { ok: true } }),
  patchBoardTask: async () => ({ ok: true, data: {} }), archiveTask: async () => ({ ok: true, data: {} }),
  cancelTask: async () => ({ ok: true, data: {} }), restoreTask: async () => ({ ok: true, data: {} }),
  acceptTask: async () => ({ ok: true, data: {} }), reworkTask: async () => ({ ok: true, data: {} }),
  repairTaskReply: async () => ({ ok: true, data: {} }),
  getTaskDetail: async taskId => ({ ok: true, data: { task: view.tasks.find(row => row.id === taskId) ?? { id: taskId }, acceptance: [], timeline: [], sessions: [] } }),
  clearNotice() {}, setEntryPosition() {}, saveEntryPos: async () => {},
}

const TOKENS = `${WINDOW_STYLES}\n${STYLES}\nhtml, body { margin: 0; height: 100%; }\nbody { background: var(--dsw-alias-bg-base); overflow: hidden; }\n#root { height: 100vh; }\n`
mkdirSync(outDir, { recursive: true })

let rootContainer = document.createElement('div')
document.body.appendChild(rootContainer)
function snapshotHtml(title) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>${TOKENS}</style></head><body><div id="root">${rootContainer.innerHTML}</div></body></html>`
}

let root = createRoot(rootContainer)
await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
await act(async () => {})

const cards = () => [...rootContainer.querySelectorAll('.dshc-board-card')]
const cardOf = taskId => cards().find(card => card.dataset.taskId === taskId)
const activityOf = taskId => cardOf(taskId)?.querySelector('.dshc-activity') ?? undefined

// 断言：只有带 activity 的 running 卡渲染详细活动块；queued 卡没有。
for (const [taskId, expected] of [['task_live', true], ['task_think', true], ['task_stopped', true], ['task_compact', true], ['task_queued', false]]) {
  const has = activityOf(taskId) !== undefined
  if (has !== expected) throw new Error(`task ${taskId}: activity block=${String(has)}, expected ${String(expected)}`)
}
const live = activityOf('task_live')
if (live === null || live === undefined) throw new Error('live activity block missing')
if (!live.textContent.includes('bash') || !live.textContent.includes('npm run build --watch')) throw new Error(`live headline missing tool/detail: ${live.textContent}`)
if (!live.textContent.includes('执行中')) throw new Error(`live status missing: ${live.textContent}`)
if (live.querySelectorAll('.dshc-activity-row').length !== 3) throw new Error('detailed card must render exactly 3 timeline rows')
if (!live.textContent.includes('edit') || !live.textContent.includes('read')) throw new Error('timeline rows missing')
const stopped = activityOf('task_stopped')
if (stopped?.getAttribute('data-state') !== 'stopped') throw new Error(`stopped card state=${String(stopped?.getAttribute('data-state'))}`)
if (stopped === undefined || !stopped.textContent.includes('会话已停止')) throw new Error('stopped card must say the session stopped')
const think = activityOf('task_think')
if (think === undefined || !think.textContent.includes('思考中')) throw new Error('thinking card must show 思考中')
const heightBefore = Math.round(live.getBoundingClientRect().height)

// 详细卡静态截图（无 hover）。
writeFileSync(resolve(outDir, 'running-detailed.html'), snapshotHtml('dsh-commander · running card activity'))

// hover：在真实 React 事件下打开浮层；浮层是绝对定位子节点，卡片高度不变。
const hoverTarget = live.querySelector('.dshc-activity-head') ?? live
await act(async () => {
  hoverTarget.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true, relatedTarget: null }))
})
await act(async () => {})
if (live.getAttribute('data-open') !== 'true') throw new Error('hover did not open the activity popover')
const popover = live.querySelector('.dshc-activity-popover')
if (popover === null) throw new Error('activity popover missing after hover')
if (!popover.textContent.includes('本轮工具轨迹') || !popover.textContent.includes('24 次工具调用')) throw new Error(`popover header wrong: ${popover.textContent}`)
if (popover.querySelectorAll('.dshc-activity-pop-row').length !== 5) throw new Error('popover must list 5 recent tools')
if (!popover.textContent.includes('失败') && !popover.textContent.includes('完成')) throw new Error('popover must show success/failure')
const heightAfter = Math.round(live.getBoundingClientRect().height)
if (heightAfter !== heightBefore) throw new Error(`hover changed card height: ${String(heightBefore)} → ${String(heightAfter)}`)
writeFileSync(resolve(outDir, 'running-hover.html'), snapshotHtml('dsh-commander · running card activity hover'))

// 紧凑卡：只有脉冲点 + 工具名，不新增活动块。
await act(async () => { root.unmount() })
rootContainer.remove()
window.localStorage.setItem('dshc:board-density:v1', 'compact')
rootContainer = document.createElement('div')
document.body.appendChild(rootContainer)
root = createRoot(rootContainer)
await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
await act(async () => {})
const compactCard = cardOf('task_compact')
const compact = compactCard?.querySelector('.dshc-activity-compact')
if (compact === null || compact === undefined) throw new Error('compact card must show the activity indicator')
if (compact.textContent.trim() !== 'glob') throw new Error(`compact indicator text=${compact.textContent}`)
if (compactCard?.querySelector('.dshc-activity') !== null) throw new Error('compact card must not render the detailed activity block')
const workspaceRow = compactCard?.querySelector('.dshc-board-card-compact-workspace')
if (workspaceRow === null || workspaceRow === undefined) throw new Error('compact workspace row missing')
if (workspaceRow.querySelectorAll(':scope > *').length !== 2) throw new Error('compact activity must stay on the workspace row')
writeFileSync(resolve(outDir, 'running-compact.html'), snapshotHtml('dsh-commander · running compact activity'))

console.log(JSON.stringify({
  outDir,
  cards: cards().length,
  detailedHeight: heightBefore,
  hoverRows: popover.querySelectorAll('.dshc-activity-pop-row').length,
  compactText: compact.textContent.trim(),
}, null, 2))
await act(async () => { root.unmount() })
rootContainer.remove()
process.exit(0)
