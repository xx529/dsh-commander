#!/usr/bin/env node
/**
 * 运行中卡片实时活动截图夹具（真实 `lib/client.js` + jsdom + 真实 CSS/token）。
 *
 * 覆盖第 2 轮交互：默认一行折叠、点击展开/再点收起、点外部/Esc 收起、
 * 已完成工具时间冻结、新 tool 到达时 data-fresh 入场、reduced-motion 直接跳变。
 * 输出自包含 HTML 供无头 Chrome 截图：
 *   - running-collapsed.html        折叠态（一行）
 *   - running-expanded.html         展开态（5 条）
 *   - running-transition-before.html 新 tool 到达前（4 条）
 *   - running-transition-mid.html   入场动画 60ms 处（脚本暂停 CSS 动画）
 *   - running-compact.html          紧凑卡单行指示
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
  round: 1, startedAt: now - 9 * 60_000, elapsedMs: 9 * 60_000, steps: 24,
  sessionRunning: true, sessionLive: true, turnStateKnown: true, ...extra,
})
const tool = (extra) => ({
  callId: 'c1', name: 'read', detail: 'src/host/index.ts', startedAt: now - 8_000,
  endedAt: now - 7_800, durationMs: 200, status: 'done', ...extra,
})
const bashRunning = tool({ callId: 'c_bash', name: 'bash', detail: 'npm run build --watch', startedAt: now - 5_000, endedAt: undefined, durationMs: undefined, status: 'running' })
const editDone = tool({ callId: 'c_edit', name: 'edit', detail: 'src/client/BoardPage.tsx', startedAt: now - 12_000, endedAt: now - 11_660, durationMs: 340 })
const readDone = tool({ callId: 'c_read', name: 'read', detail: 'src/client/styles.ts', startedAt: now - 15_000, endedAt: now - 13_800, durationMs: 1_200 })
const grepDone = tool({ callId: 'c_grep', name: 'grep', detail: 'dshc-board-card-identity', startedAt: now - 17_000, endedAt: now - 16_920, durationMs: 80 })
const writeRunning = tool({ callId: 'c_write', name: 'write', detail: 'docs/architecture/board-card-activity-contract-patch.md', startedAt: now - 1_000, endedAt: undefined, durationMs: undefined, status: 'running' })
const bashDone = tool({ callId: 'c_bash', name: 'bash', detail: 'npm run build --watch', startedAt: now - 6_000, endedAt: now - 800, durationMs: 5_200, status: 'done' })
// 同一批数据：同名工具、同一命令，只差一个 description 参数。
const bashDescribed = tool({ callId: 'c_bash_desc', name: 'bash', detail: '监听构建并增量重新打包', detailSource: 'description', startedAt: now - 2_000, endedAt: undefined, durationMs: undefined, status: 'running' })
const readFallback = tool({ callId: 'c_read_fallback', name: 'read', detail: 'src/client/BoardActivity.tsx', startedAt: now - 9_000, endedAt: now - 8_800, durationMs: 200, status: 'done' })
// 已完成但没有 endTime/duration：界面必须显示「已完成」且没有时间。
const readMissingEnd = tool({ callId: 'c_missing', name: 'read', detail: 'src/host/query/tool-activity.ts', startedAt: now - 20_000, endedAt: undefined, durationMs: undefined, status: 'done' })

const liveActivity = (recent, current, toolCalls) => ({
  phase: 'tool', current, recent, toolCalls,
  lastEventAt: now - 1_000, turnStartedAt: now - 9 * 60_000, lastReplyAt: now - 40_000,
})

const baseTasks = [
  {
    id: 'task_live', title: '让运行中卡片展示当前会话的 tool call', status: 'running',
    workspaceId: WS, requirement: '运行中实时状态', priority: 'high',
    updatedAt: now - 3_000, createdAt: now - 9 * 60_000, statusEnteredAt: now - 1_000, round: 1,
    primarySessionId: 'sess_live', primarySessionTitle: '看板运行中卡片实时活动',
    acceptanceCount: 0,
    runtime: runRuntime({
      steps: 24,
      activity: liveActivity([bashRunning, editDone, readDone, grepDone], bashRunning, 11),
    }),
  },
  {
    id: 'task_desc', title: '同一命令带 description 的摘要', status: 'running',
    workspaceId: WS, requirement: '运行中实时状态', priority: 'normal',
    updatedAt: now - 2_000, createdAt: now - 3 * 60_000, statusEnteredAt: now - 1_500, round: 1,
    primarySessionId: 'sess_desc', primarySessionTitle: 'description 优先展示',
    acceptanceCount: 0,
    runtime: runRuntime({
      startedAt: now - 3 * 60_000, steps: 2,
      activity: {
        phase: 'tool', current: bashDescribed, recent: [bashDescribed, readFallback], toolCalls: 2,
        lastEventAt: now - 2_000, turnStartedAt: now - 3 * 60_000, lastReplyAt: now - 30_000,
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
        phase: 'waiting', current: readMissingEnd, recent: [readMissingEnd], toolCalls: 1,
        lastEventAt: now - 3_000, turnStartedAt: now - 60_000, lastReplyAt: now - 3_000,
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
let view = makeView(baseTasks)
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
function snapshotHtml(title, extraScript = '') {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>${TOKENS}</style></head><body><div id="root">${rootContainer.innerHTML}</div>${extraScript}</body></html>`
}
function mount() {
  const root = createRoot(rootContainer)
  return { root, ready: (async () => {
    await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
    await act(async () => {})
  })() }
}

let mounted = mount()
await mounted.ready

const cards = () => [...rootContainer.querySelectorAll('.dshc-board-card')]
const cardOf = taskId => cards().find(card => card.dataset.taskId === taskId)
const activityOf = taskId => cardOf(taskId)?.querySelector('.dshc-activity') ?? undefined
const lineOf = taskId => activityOf(taskId)?.querySelector('.dshc-activity-line') ?? undefined
const expandOf = taskId => activityOf(taskId)?.querySelector('.dshc-activity-expand') ?? undefined
const rowsOf = taskId => [...(activityOf(taskId)?.querySelectorAll('.dshc-activity-row') ?? [])]
const rowByName = (taskId, name) => rowsOf(taskId).find(row => row.querySelector('.dshc-activity-row-name')?.textContent === name)

// ---------------------------------------------------------------- 折叠态（默认一行）
const live = activityOf('task_live')
if (live === undefined) throw new Error('live activity block missing')
if (live.getAttribute('data-expanded') !== 'false') throw new Error('activity must start collapsed')
if (live.getAttribute('data-motion') !== 'animated') throw new Error(`unexpected motion mode: ${String(live.getAttribute('data-motion'))}`)
const lineText = lineOf('task_live')?.textContent ?? ''
if (!lineText.includes('bash') || !lineText.includes('npm run build --watch')) throw new Error(`collapsed line missing tool/detail: ${lineText}`)
if (lineText.includes('执行中') || lineText.includes('完成') || lineText.includes('失败')) {
  throw new Error(`collapsed line must not render status text: ${lineText}`)
}
if (!/\d/.test(lineText)) throw new Error(`collapsed line missing live time: ${lineText}`)
const liveIcon = lineOf('task_live')?.querySelector('.dshc-activity-status-icon')
if (liveIcon?.getAttribute('data-status') !== 'running') throw new Error('running tool must show the running icon')
if (liveIcon?.getAttribute('aria-label') !== '执行中') throw new Error(`running icon aria-label=${String(liveIcon?.getAttribute('aria-label'))}`)
if (liveIcon?.getAttribute('role') !== 'img') throw new Error('status icon must expose role=img')
// 图标→工具名间距：与卡片身份行共用 6px（--dshc-board-identity-x-gap）。
const lineGap = window.getComputedStyle(lineOf('task_live')).columnGap
if (lineGap !== '' && lineGap !== '6px') throw new Error(`activity line gap=${lineGap}, expected 6px`)
// description 优先：带 description 的卡片显示「工具名 · description」，不带的不显示点号。
const descLine = lineOf('task_desc')?.textContent ?? ''
if (!descLine.includes('监听构建并增量重新打包')) throw new Error(`description card missing description: ${descLine}`)
if (lineOf('task_desc')?.querySelector('.dshc-activity-desc-dot') === null) throw new Error('description card must show the dot separator')
if ((lineOf('task_live')?.textContent ?? '').includes('监听构建')) throw new Error('fallback card must not borrow another tool description')
if (lineOf('task_live')?.querySelector('.dshc-activity-desc-dot') !== null) throw new Error('fallback card must not show the description dot')
const expand = expandOf('task_live')
if (expand?.getAttribute('aria-hidden') !== 'true') throw new Error('collapsed rows must be aria-hidden')
if (expand?.getAttribute('data-open') !== 'false') throw new Error('collapsed expand area must be closed')
if (expand?.style.height !== '0px') throw new Error(`collapsed height=${String(expand?.style.height)}`)
if (rowsOf('task_live').length !== 4) throw new Error('collapsed block should still keep 4 rows for height measurement')
for (const taskId of ['task_desc', 'task_think', 'task_stopped', 'task_compact']) {
  if (activityOf(taskId) === undefined) throw new Error(`missing activity block on ${taskId}`)
}
if (activityOf('task_queued') !== undefined) throw new Error('queued card must not render activity')
const missingCard = activityOf('task_think')
const missingLine = lineOf('task_think')?.textContent ?? ''
const missingIcon = lineOf('task_think')?.querySelector('.dshc-activity-status-icon')
if (missingIcon?.getAttribute('data-status') !== 'done') throw new Error('missing-end tool must show the done icon')
if (missingIcon?.getAttribute('aria-label') !== '已完成') throw new Error(`missing-end icon aria-label=${String(missingIcon?.getAttribute('aria-label'))}`)
if (missingLine.includes('完成')) throw new Error(`missing-end tool must not render status text: ${missingLine}`)
if (missingCard === undefined || missingCard.querySelector('.dshc-activity-time') !== null) throw new Error('missing-end tool must not show a time')
const collapsedHtml = snapshotHtml('dsh-commander · running activity collapsed')

// 已完成工具的时间必须冻结；进行中工具每秒自增。
const timeBefore = lineOf('task_live')?.querySelector('.dshc-activity-time')?.textContent ?? ''
const editBefore = rowByName('task_live', 'edit')?.querySelector('.dshc-activity-row-time')?.textContent ?? ''
await act(async () => { await new Promise(resolve => setTimeout(resolve, 1_100)) })
const timeAfter = lineOf('task_live')?.querySelector('.dshc-activity-time')?.textContent ?? ''
const editAfter = rowByName('task_live', 'edit')?.querySelector('.dshc-activity-row-time')?.textContent ?? ''
if (timeBefore === timeAfter) throw new Error(`running time did not tick: ${timeBefore} → ${timeAfter}`)
if (editBefore !== editAfter) throw new Error(`finished time changed: ${editBefore} → ${editAfter}`)

// ---------------------------------------------------------------- 点击展开
await act(async () => {
  lineOf('task_live')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
})
if (live.getAttribute('data-expanded') !== 'true') throw new Error('click did not expand activity')
if (expandOf('task_live')?.style.height !== '96px') throw new Error(`expanded 4-row height=${String(expandOf('task_live')?.style.height)}`)
if (expandOf('task_live')?.getAttribute('aria-hidden') !== 'false') throw new Error('expanded rows must be visible')
if (rowsOf('task_live').length !== 4) throw new Error('expanded list should show the 4 existing tools')

// 展开列表的状态 icon 必须与行数据一致：已完成打勾（不是转圈），进行中转圈（不是勾）。
const iconStatusOf = (row) => row.querySelector('.dshc-activity-status-icon')?.getAttribute('data-status')
for (const row of rowsOf('task_live')) {
  const status = row.getAttribute('data-status')
  if (iconStatusOf(row) !== status) throw new Error(`row icon status ${String(iconStatusOf(row))} != row ${String(status)}`)
  const glyph = row.querySelector('.dshc-activity-status-icon .dshc-activity-glyph')
  if (status === 'done') {
    if (glyph?.querySelector('circle') !== null) throw new Error('done tool must not render the running spinner glyph')
    if (glyph?.querySelector('path') === null) throw new Error('done tool must render the check glyph')
  } else if (status === 'running') {
    if (glyph?.querySelector('circle') === null) throw new Error('running tool must render the spinner glyph')
    if (glyph?.querySelector('path') !== null) throw new Error('running tool must not render the check glyph')
  }
}
// 状态从 running 切到 done（真实 task.updated 形状）：icon 立即从转圈换勾，耗时冻结。
const bashDoneNow = { ...bashRunning, status: 'done', endedAt: now - 1_000, durationMs: 4_000 }
const bashDoneTasks = baseTasks.map(task => task.id === 'task_live'
  ? { ...task, updatedAt: now, runtime: { ...task.runtime, activity: liveActivity([bashDoneNow, editDone, readDone, grepDone], bashDoneNow, 11) } }
  : task)
await act(async () => { store.notify({ tasks: bashDoneTasks }) })
await act(async () => {})
const switchedRow = rowByName('task_live', 'bash')
if (switchedRow?.getAttribute('data-status') !== 'done') throw new Error('finished tool row must switch to done')
if (iconStatusOf(switchedRow) !== 'done') throw new Error('finished tool icon must switch to done')
if (switchedRow?.querySelector('.dshc-activity-status-icon .dshc-activity-glyph circle') !== null) throw new Error('finished tool must not keep the running spinner')
if (lineOf('task_live')?.querySelector('.dshc-activity-status-icon')?.getAttribute('data-status') !== 'done') throw new Error('collapsed line icon must switch to done')
const bashTime = switchedRow?.querySelector('.dshc-activity-row-time')?.textContent ?? ''
if (bashTime !== '4.0s') throw new Error(`finished tool time=${bashTime}, expected 4.0s`)
await act(async () => { await new Promise(resolve => setTimeout(resolve, 1_100)) })
const bashTimeLater = switchedRow?.querySelector('.dshc-activity-row-time')?.textContent ?? ''
if (bashTimeLater !== bashTime) throw new Error(`finished tool time changed after icon switch: ${bashTime} → ${bashTimeLater}`)
writeFileSync(resolve(outDir, 'running-transition-before.html'), snapshotHtml('dsh-commander · before new tool'))

// 展开列表混排：带 description 与不带 description 各一条，使用同一套摘要逻辑。
await act(async () => {
  lineOf('task_desc')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
})
await act(async () => {})
const descRows = rowsOf('task_desc')
if (activityOf('task_desc')?.getAttribute('data-expanded') !== 'true') throw new Error('description card did not expand')
if (descRows.length !== 2) throw new Error(`description card should expand to 2 rows, got ${String(descRows.length)}`)
if (descRows[0]?.querySelector('.dshc-activity-desc-dot') === null) throw new Error('described row must show the dot separator')
if (descRows[0]?.textContent?.includes('监听构建并增量重新打包') !== true) throw new Error('described row lost its description')
if (descRows[1]?.querySelector('.dshc-activity-desc-dot') !== null) throw new Error('fallback row must not show the dot separator')
if (descRows[1]?.textContent?.includes('src/client/BoardActivity.tsx') !== true) throw new Error('fallback row lost its path summary')
writeFileSync(resolve(outDir, 'running-description-expanded.html'), snapshotHtml('dsh-commander · description mixed rows'))
await act(async () => {
  lineOf('task_desc')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
})

// ---------------------------------------------------------------- 新 tool 到达（展开状态）
const nextTasks = baseTasks.map(task => task.id === 'task_live'
  ? { ...task, updatedAt: now, runtime: { ...task.runtime, activity: liveActivity([writeRunning, bashDone, editDone, readDone, grepDone], writeRunning, 12) } }
  : task)
await act(async () => { store.notify({ tasks: nextTasks }) })
await act(async () => {})
const afterLive = activityOf('task_live')
if (afterLive?.getAttribute('data-expanded') !== 'true') throw new Error('new tool must not collapse the expanded panel')
const afterRows = rowsOf('task_live')
if (afterRows.length !== 5) throw new Error(`expected 5 rows after new tool, got ${String(afterRows.length)}`)
if (afterRows[0]?.querySelector('.dshc-activity-row-name')?.textContent !== 'write') throw new Error('new tool must be the first row')
if (afterRows[0]?.getAttribute('data-fresh') !== 'true') throw new Error('new tool row must carry the entry animation flag')
if (afterRows[0]?.getAttribute('data-status') !== 'running') throw new Error('new tool row status must be running')
if (expandOf('task_live')?.style.height !== '120px') throw new Error(`expanded 5-row height=${String(expandOf('task_live')?.style.height)}`)
const afterHeight = expandOf('task_live')?.style.height
if (!(lineOf('task_live')?.textContent ?? '').includes('本轮工具轨迹')) throw new Error('expanded header should show the section title')
for (const row of afterRows) {
  const text = row.textContent ?? ''
  if (text.includes('执行中') || text.includes('完成') || text.includes('失败')) throw new Error(`expanded row must not render status text: ${text}`)
  const icon = row.querySelector('.dshc-activity-status-icon')
  if (icon === null) throw new Error('expanded row must keep the status icon')
  if ((icon.getAttribute('aria-label') ?? '') === '') throw new Error('expanded row icon needs an aria-label')
}
// 展开列表里已完成 tool 必须是完成 icon，不得再渲染 running icon / 转圈 glyph。
const doneRows = afterRows.filter(row => row.getAttribute('data-status') === 'done')
if (doneRows.length !== 4) throw new Error(`expected 4 finished rows, got ${String(doneRows.length)}`)
for (const row of doneRows) {
  const icon = row.querySelector('.dshc-activity-status-icon')
  if (icon?.getAttribute('data-status') !== 'done') throw new Error(`finished row icon=${String(icon?.getAttribute('data-status'))}, expected done`)
  if (icon?.getAttribute('role') !== 'img') throw new Error('finished row icon must expose role=img')
  if (icon?.querySelector('.dshc-activity-glyph circle') !== null) throw new Error('finished row must not render the running spinner')
  if (icon?.querySelector('.dshc-activity-glyph path') === null) throw new Error('finished row must render the check glyph')
}
const runningRow = afterRows.find(row => row.getAttribute('data-status') === 'running')
if (runningRow === undefined) throw new Error('expected one running row')
const runningIcon = runningRow.querySelector('.dshc-activity-status-icon')
if (runningIcon?.getAttribute('data-status') !== 'running') throw new Error('running row icon must stay running')
if (runningIcon?.querySelector('.dshc-activity-glyph circle') === null) throw new Error('running row must render the spinner glyph')
const expandedHtml = snapshotHtml('dsh-commander · running activity expanded')
writeFileSync(resolve(outDir, 'running-expanded.html'), expandedHtml)

// 入场动画 60ms 帧：把 DOM 从 4 行状态重放到 5 行，暂停在 60ms（真实 CSS keyframes / height transition）。
const freezeScript = `<script>(function(){
  function freeze(){
    var root = document.querySelector('[data-task-id="task_live"] .dshc-activity');
    if (!root) return;
    var expand = root.querySelector('.dshc-activity-expand');
    var rows = root.querySelectorAll('.dshc-activity-row');
    var first = rows[0];
    var older = Array.prototype.slice.call(rows, 1);
    if (!expand || !first) return;
    first.setAttribute('data-fresh', 'false');
    first.style.display = 'none';
    older.forEach(function(row){ row.style.transition = 'none'; row.style.transform = 'translateY(-24px)' });
    expand.style.transition = 'none';
    expand.style.height = '96px';
    void expand.offsetHeight;
    requestAnimationFrame(function(){
      first.style.display = '';
      void first.offsetHeight;
      expand.style.transition = 'height 200ms cubic-bezier(.4, 0, .2, 1)';
      expand.style.height = '120px';
      older.forEach(function(row){ row.style.transition = 'transform 200ms cubic-bezier(.4, 0, .2, 1)'; row.style.transform = '' });
      first.setAttribute('data-fresh', 'true');
      setTimeout(function(){
        (document.getAnimations ? document.getAnimations() : []).forEach(function(animation){
          try { animation.pause(); animation.currentTime = 60 } catch (error) { /* ignore */ }
        });
      }, 90);
    });
  }
  if (document.readyState === 'complete') freeze(); else window.addEventListener('load', freeze);
})();</script>`
writeFileSync(resolve(outDir, 'running-transition-mid.html'), snapshotHtml('dsh-commander · new tool transition frame', freezeScript))

// ---------------------------------------------------------------- 收起：再点一次
await act(async () => {
  lineOf('task_live')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
})
if (activityOf('task_live')?.getAttribute('data-expanded') !== 'false') throw new Error('second click did not collapse')
if (expandOf('task_live')?.style.height !== '0px') throw new Error('collapsed height must return to 0')

// 点外部收起
await act(async () => {
  lineOf('task_live')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
})
await act(async () => {
  document.body.dispatchEvent(new window.Event('pointerdown', { bubbles: true }))
})
if (activityOf('task_live')?.getAttribute('data-expanded') !== 'false') throw new Error('outside pointerdown did not collapse')

// Esc 收起
await act(async () => {
  lineOf('task_live')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
})
await act(async () => {
  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
})
if (activityOf('task_live')?.getAttribute('data-expanded') !== 'false') throw new Error('Escape did not collapse')

writeFileSync(resolve(outDir, 'running-collapsed.html'), collapsedHtml)

// ---------------------------------------------------------------- reduced-motion 分支
await act(async () => { mounted.root.unmount() })
rootContainer.remove()
const originalMatchMedia = window.matchMedia
window.matchMedia = (query) => ({
  matches: String(query).includes('prefers-reduced-motion'),
  media: query, onchange: null,
  addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
  dispatchEvent() { return false },
})
rootContainer = document.createElement('div')
document.body.appendChild(rootContainer)
mounted = mount()
await mounted.ready
const reduced = activityOf('task_live')
if (reduced?.getAttribute('data-motion') !== 'instant') throw new Error(`reduced-motion should be instant, got ${String(reduced?.getAttribute('data-motion'))}`)
writeFileSync(resolve(outDir, 'running-reduced.html'), snapshotHtml('dsh-commander · reduced motion'))
await act(async () => { mounted.root.unmount() })
rootContainer.remove()
window.matchMedia = originalMatchMedia

// ---------------------------------------------------------------- 紧凑卡
window.localStorage.setItem('dshc:board-density:v1', 'compact')
rootContainer = document.createElement('div')
document.body.appendChild(rootContainer)
mounted = mount()
await mounted.ready
const compactCard = cardOf('task_compact')
if (compactCard === null || compactCard === undefined) throw new Error('compact card missing')
// v0.5.45 密度统一：紧凑 = 顶行 + 标题 + 指标胶囊行；活动行 / 工作区行 / 正文都收起。
if (compactCard.getAttribute('data-density') !== 'compact') throw new Error('compact card density mismatch')
if (compactCard.querySelector('.dshc-activity-compact') !== null) throw new Error('v0.5.45 compact must not render the legacy compact activity indicator')
if (compactCard.querySelector('.dshc-activity') !== null) throw new Error('compact card must not render the detailed activity block')
if (compactCard.querySelector('.dshc-board-card-top') === null) throw new Error('compact card must keep the shared top row')
if (compactCard.querySelector('.dshc-card-metrics') === null) throw new Error('compact card must keep the shared metrics capsule row')
if (compactCard.querySelector('.dshc-board-card-compact-workspace') !== null) throw new Error('legacy compact workspace row must be gone')
writeFileSync(resolve(outDir, 'running-compact.html'), snapshotHtml('dsh-commander · running compact (shared top row + metrics)'))

console.log(JSON.stringify({
  outDir,
  collapsedLine: lineText,
  finishedTime: editAfter,
  expandedRows: afterRows.length,
  lineGap,
  expandedHeight: afterHeight,
  motion: reduced?.getAttribute('data-motion'),
  compactHasActivity: compactCard.querySelector('.dshc-activity') !== null,
  compactHasMetrics: compactCard.querySelector('.dshc-card-metrics') !== null,
}, null, 2))
await act(async () => { mounted.root.unmount() })
rootContainer.remove()
process.exit(0)
