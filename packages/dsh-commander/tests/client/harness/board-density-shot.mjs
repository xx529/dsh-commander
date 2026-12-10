#!/usr/bin/env node
/**
 * 卡片密度截图夹具：用真实 `lib/client.js` 在 jsdom 里挂载看板，导出
 * 详细卡 / 紧凑卡 / 混合态 / 侧栏紧凑卡四份自包含 HTML，供无头 Chrome 出图。
 *
 * 用法：node board-density-shot.mjs [lib/client.js] [out-dir]
 * 输出：detailed.html / compact.html / mixed.html / compact-sidebar.html
 * 默认：packages/dsh-commander/tests/artifacts/board-density/
 *
 * 只读测试：不连 Host、不发请求；只写 out-dir 下的 HTML。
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
  try {
    return req(name)
  } catch (error) {
    console.error(`[board-density-shot] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-density-shot] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
    process.exit(2)
  }
}

const { JSDOM } = load('jsdom')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const outDir = process.argv[3] ?? resolve(here, '../../artifacts/board-density')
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
const DAY = 86_400_000
const workspaces = [
  { id: 'ws_commander', name: 'dsh-commander', summary: '插件主仓' },
  { id: 'ws_board', name: '看板关系重构', summary: '五列与卡片' },
  { id: 'ws_export', name: '订单导出与结算流水线', summary: '导出后端' },
  { id: 'ws_research', name: 'Research', summary: '研究材料' },
]
const titles = {
  proposed: ['整理发布检查清单', '生成安装包并上传', '把发布说明补成可执行清单', '拆分周报的固定模板', '核对工作区权限白名单', '补一版空态与错误态文案'],
  running: ['发布到生产环境', '更新变更日志', '同步变更到文档站', '对照需求验收卡片密度', '跑一轮窄列压力测试', '修复侧栏页签的顶部空带'],
  blocked: ['权限校验阻塞', '回滚脚本等待审批', '等待宿主的报告接口', '依赖上游验收后再派发', '确认 agent 预设冲突', '等待模型配额恢复'],
  review: ['关系轨视觉验收', '关系标记组件', '任务卡状态徽标', '依赖档位浮层验收', '窄列省略号回归', '未读锚点与排序回归'],
  done: ['看板五列重构', '卡片移动动效', '计数器徽标重设计', '列宽拖拽持久化', '关键词高亮', '侧栏快捷入口'],
}
const requirements = ['发布流程', '看板关系重构', '导出接口', '卡片密度', '权限校验', null]
const sessions = ['发布编排', '卡片密度与密度切换', '导出接口联调', '权限校验会话', '看板视觉验收', null]
const priorities = ['normal', 'high', 'low', 'urgent']
const statuses = ['proposed', 'running', 'blocked', 'review', 'done']

const tasks = []
let seq = 0
for (const status of statuses) {
  const statusEnteredAt = now - (statuses.indexOf(status) + 1) * 3_600_000
  titles[status].forEach((title, index) => {
    seq += 1
    // 让前几列覆盖四个工作区（含长名），截图能同时看到 tone 色与窄列省略。
    const workspace = workspaces[(index + statuses.indexOf(status)) % workspaces.length]
    const requirement = requirements[(index + statuses.indexOf(status) * 2) % requirements.length]
    const session = sessions[(index + statuses.indexOf(status) * 2) % sessions.length]
    const id = `task_${status}_${String(index + 1)}`
    const row = {
      id,
      title,
      status: status === 'running' && index === 4 ? 'queued' : status,
      workspaceId: workspace.id,
      priority: priorities[(seq + index) % priorities.length],
      round: (seq % 3) + 1,
      requirement: requirement ?? undefined,
      createdAt: now - seq * 900_000,
      updatedAt: now - seq * 600_000,
      statusEnteredAt: statusEnteredAt - index * 120_000,
      lastActivityAt: now - seq * 300_000,
    }
    if (session !== null) {
      row.primarySessionId = `sess_${String(index + 1)}`
      row.primarySessionTitle = session
    }
    if (status === 'running' || status === 'review') {
      row.capability = { status: 'applied', enabledCount: 2 + (index % 3), disabledCount: index % 2 }
    }
    if (status === 'running') {
      row.runtime = {
        round: row.round,
        startedAt: now - (index + 1) * 80_000,
        elapsedMs: (index + 1) * 80_000,
        steps: 4 + index * 3,
        sessionRunning: true,
        sessionLive: true,
        turnStateKnown: true,
      }
    }
    if (status === 'blocked' && index === 0) {
      row.block = { code: 'delivery_failed', since: now - 600_000 }
    }
    if (status === 'proposed' && index === 0) {
      row.dependsOn = ['task_running_1']
      row.waitingFor = []
    }
    tasks.push(row)
  })
}

const view = {
  rev: 1,
  connection: 'live',
  binding: { sessionId: 'sess_1', workspaceId: 'ws_commander', workspacePath: '/tmp/commander', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: {},
  workspaces: workspaces.map(workspace => ({ ...workspace, path: `/tmp/${workspace.id}`, allowed: true, policy: 'inherit' })),
  tasks,
  workSessions: [],
  pendingDispatch: null,
  messages: [],
  busy: false,
  lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' },
  sending: false,
  notice: null,
  config: null,
  configLoaded: true,
}
const store = {
  getSnapshot: () => view,
  subscribe: () => () => {},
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

const TOKENS = `${WINDOW_STYLES}\n${STYLES}`
function snapshotHtml(title, width) {
  const widthCss = width === undefined
    ? 'html, body { height: 100%; } #root { height: 100vh; }'
    : `html, body { width: ${String(width)}px; height: 100%; } #root { width: ${String(width)}px; height: 100vh; }`
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${TOKENS}
html, body { margin: 0; background: var(--dsw-alias-bg-base); overflow: hidden; }
${widthCss}
</style>
</head>
<body><div id="root">${rootContainer.innerHTML}</div></body>
</html>
`
}

async function mount(element, container = document.createElement('div')) {
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => { root.render(element) })
  await act(async () => {})
  return { container, root }
}

mkdirSync(outDir, { recursive: true })
let rootContainer = document.createElement('div')
document.body.appendChild(rootContainer)
let root = createRoot(rootContainer)
await act(async () => {
  root.render(React.createElement(board.component, { ...board.options.inject(), store, t }))
})
await act(async () => {})
writeFileSync(resolve(outDir, 'detailed.html'), snapshotHtml('dsh-commander · detailed cards'))

const compact = rootContainer.querySelector('.dshc-board-density-option[data-density="compact"]')
if (compact === null) throw new Error('compact density option missing')
async function click(element) {
  if (element === null || element === undefined) throw new Error('click target missing')
  await act(async () => { element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
  await act(async () => {})
}
await click(compact)
writeFileSync(resolve(outDir, 'compact.html'), snapshotHtml('dsh-commander · compact cards'))

// 回到详细，再单卡切出「混合态」：每列挑一张变紧凑。
await click(rootContainer.querySelector('.dshc-board-density-option[data-density="detailed"]'))
const mixedTaskIds = ['task_proposed_2', 'task_running_2', 'task_blocked_3', 'task_review_4', 'task_done_3']
for (const taskId of mixedTaskIds) {
  await click(rootContainer.querySelector(`.dshc-board-card[data-task-id="${taskId}"] .dshc-board-card-actions [data-action="toggle-density"]`))
}
writeFileSync(resolve(outDir, 'mixed.html'), snapshotHtml('dsh-commander · mixed card density'))
const topDetailedPressed = rootContainer.querySelector('.dshc-board-density-option[data-density="detailed"]')?.getAttribute('aria-pressed') ?? 'missing'
const topCompactPressed = rootContainer.querySelector('.dshc-board-density-option[data-density="compact"]')?.getAttribute('aria-pressed') ?? 'missing'
const mixedPillPresent = rootContainer.querySelector('.dshc-board-density-mixed') !== null
const mixedCards = rootContainer.querySelectorAll('.dshc-board-card[data-density="compact"]').length
const overrideStored = window.localStorage.getItem('dshc:board-density-overrides:v1') ?? 'null'

// 侧栏截图回到全局紧凑，避免混合态干扰。
await click(rootContainer.querySelector('.dshc-board-density-option[data-density="compact"]'))
await act(async () => { root.unmount() })
rootContainer.remove()

const descriptor = moduleExports.createBoardCard({ store, t })
const sidebar = await mount(React.createElement(descriptor.component, {}))
rootContainer = sidebar.container
writeFileSync(resolve(outDir, 'compact-sidebar.html'), snapshotHtml('dsh-commander · compact cards (sidebar)', 560))

const summary = {
  outDir,
  tasks: tasks.length,
  detailedCards: readFileSync(resolve(outDir, 'detailed.html'), 'utf8').match(/class="dshc-board-card"/gu)?.length ?? 0,
  compactCards: readFileSync(resolve(outDir, 'compact.html'), 'utf8').match(/class="dshc-board-card"/gu)?.length ?? 0,
  mixedCards,
  topDetailedPressed,
  topCompactPressed,
  mixedPillPresent,
  overrideStored,
  sidebarCards: readFileSync(resolve(outDir, 'compact-sidebar.html'), 'utf8').match(/class="dshc-board-card"/gu)?.length ?? 0,
  density: sidebar.container.querySelector('.dshc-board')?.getAttribute('data-density') ?? 'missing',
}
console.log(JSON.stringify(summary, null, 2))
process.exit(0)
