#!/usr/bin/env node
/**
 * A2 卡片身份/高亮截图夹具（真实 `lib/client.js` + jsdom + 真实 CSS/token）：
 * 生成 rest / 同需求 / 同会话 / 叠加 / 无关联 / 120 卡静止 / 120 卡聚焦 自包含 HTML，
 * 供无头 Chrome 截图与 DOM/几何检查。只读测试：不连 Host、不发请求。
 *
 * 用法：node board-a2-shot.mjs [lib/client.js] [out-dir]
 * 默认输出：packages/dsh-commander/tests/artifacts/board-a2/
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
    console.error(`[board-a2-shot] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-a2-shot] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
    process.exit(2)
  }
}

const { JSDOM } = load('jsdom')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const outDir = process.argv[3] ?? resolve(here, '../../artifacts/board-a2')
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
const LONG_REQ = '看板 0.3 · 身份与高亮 · 长文本压力测试与窄列降级'
const LONG_SESSION = '把看板会话归属与需求归属一次讲清楚'
const tasks = [
  { id: 'task_rel_q', title: '关系数据模型对齐', status: 'proposed', workspaceId: 'ws_rel', requirement: LONG_REQ, priority: 'high', updatedAt: now - 3_600_000, round: 1, primarySessionId: 'sess_rel', primarySessionTitle: LONG_SESSION, dependsOn: ['task_rel_r'], waitingFor: ['task_rel_r'], acceptanceCount: 0 },
  { id: 'task_spec', title: '关系类型扩展规则', status: 'proposed', workspaceId: 'ws_rel', requirement: LONG_REQ, priority: 'normal', updatedAt: now - 5_400_000, round: 1, acceptanceCount: 0 },
  { id: 'task_doc', title: '关系轨设计评审', status: 'proposed', workspaceId: 'ws_wide', requirement: '关系文档', priority: 'normal', updatedAt: now - 7_200_000, round: 1, acceptanceCount: 0 },
  { id: 'task_rel_r', title: '关系索引缓存', status: 'running', workspaceId: 'ws_rel', requirement: LONG_REQ, priority: 'normal', updatedAt: now - 900_000, round: 2, acceptanceCount: 0, primarySessionId: 'sess_rel', primarySessionTitle: LONG_SESSION, capability: { status: 'applied', enabledCount: 3, disabledCount: 1 }, runtime: { round: 2, startedAt: now - 275_000, elapsedMs: 275_000, steps: 12, sessionRunning: true, sessionLive: true, turnStateKnown: true } },
  { id: 'task_run', title: '导出接口联调', status: 'running', workspaceId: 'ws_export', requirement: '导出接口', priority: 'normal', updatedAt: now - 1_800_000, round: 1, acceptanceCount: 0, primarySessionId: 'sess_export', primarySessionTitle: '导出接口联调', capability: { status: 'inherited', enabledCount: 2, disabledCount: 0 }, runtime: { round: 1, startedAt: now - 92_000, elapsedMs: 92_000, steps: 5, sessionRunning: true, sessionLive: true, turnStateKnown: true } },
  { id: 'task_block', title: '权限校验阻塞', status: 'blocked', workspaceId: 'ws_export', requirement: '权限校验', priority: 'high', updatedAt: now - 2_700_000, round: 1, acceptanceCount: 0, primarySessionId: 'sess_perm', primarySessionTitle: '权限校验会话', block: { code: 'delivery_failed', since: now - 600_000 } },
  { id: 'task_rel_p', title: '关系轨视觉验收', status: 'review', workspaceId: 'ws_rel', requirement: LONG_REQ, priority: 'high', updatedAt: now - 300_000, round: 1, acceptanceCount: 3, primarySessionId: 'sess_rel', primarySessionTitle: LONG_SESSION, dependsOn: ['task_rel_q'], waitingFor: [], ready: true, capability: { status: 'applied', enabledCount: 3, disabledCount: 0 } },
  { id: 'task_rel_s', title: '关系标记组件', status: 'review', workspaceId: 'ws_wide', requirement: LONG_REQ, priority: 'normal', updatedAt: now - 480_000, round: 1, acceptanceCount: 2, primarySessionId: 'sess_rel', primarySessionTitle: LONG_SESSION, capability: { status: 'applied', enabledCount: 2, disabledCount: 1 } },
  { id: 'task_review2', title: '任务卡状态徽标', status: 'review', workspaceId: 'ws_rel', requirement: LONG_REQ, priority: 'normal', updatedAt: now - 1_200_000, round: 1, acceptanceCount: 1 },
  { id: 'task_done1', title: '看板五列重构', status: 'done', workspaceId: 'ws_rel', requirement: LONG_REQ, priority: 'normal', updatedAt: now - 86_400_000, round: 3, acceptanceCount: 4 },
  { id: 'task_done2', title: '卡片移动动效', status: 'done', workspaceId: 'ws_export', requirement: '动效', priority: 'normal', updatedAt: now - 172_800_000, round: 2, acceptanceCount: 2, primarySessionId: 'sess_export', primarySessionTitle: '导出接口联调' },
]
function makeView(taskRows) {
  return {
    rev: 1, connection: 'live',
    binding: { sessionId: 'sess_rel', workspaceId: 'ws_rel', workspacePath: '/tmp/rel', model: { provider: 'deepseek', model: 'deepseek-flash' } },
    commanderStatus: 'bound', panel: 'present', counts: {},
    workspaces: [
      { id: 'ws_rel', name: '看板关系重构', path: '/tmp/rel', allowed: true, summary: '关系轨', policy: 'inherit' },
      { id: 'ws_export', name: '订单导出与结算流水线', path: '/tmp/export', allowed: true, summary: '导出后端', policy: 'inherit' },
      { id: 'ws_wide', name: '看板关系重构与卡片视觉验收工作区（长名称）', path: '/tmp/wide', allowed: true, summary: '长名称', policy: 'inherit' },
    ],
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
const results = []

function snapshotHtml(title) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>${TOKENS}</style></head><body><div id="root">${rootContainer.innerHTML}</div></body></html>`
}

let rootContainer = document.createElement('div')
document.body.appendChild(rootContainer)
let root = createRoot(rootContainer)
await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
await act(async () => {})

function cardById(id) { return rootContainer.querySelector(`.dshc-board-card[data-task-id="${id}"]`) }
function stateCounts() {
  return {
    cards: rootContainer.querySelectorAll('.dshc-board-card').length,
    rows: rootContainer.querySelectorAll('.dshc-board-card-identity-row').length,
    req: rootContainer.querySelectorAll('.dshc-board-card[data-req-match="true"]').length,
    session: rootContainer.querySelectorAll('.dshc-board-card[data-session-match="true"]').length,
    overlap: rootContainer.querySelectorAll('.dshc-board-card[data-overlap="true"]').length,
    dim: rootContainer.querySelectorAll('.dshc-board-card[data-card-dim="true"]').length,
    rail: rootContainer.querySelectorAll('.dshc-rel-rail, .dshc-rel-seg').length,
    anchor: rootContainer.querySelectorAll('.dshc-board-card[data-anchor="true"]').length,
  }
}
async function focus(id) {
  const card = cardById(id)
  if (card === null) throw new Error(`card not found: ${id}`)
  await act(async () => { card.focus() })
  await act(async () => {})
}
async function write(name, id, title) {
  if (id !== null) await focus(id)
  writeFileSync(resolve(outDir, `${name}.html`), snapshotHtml(title))
  results.push({ state: name, focus: id, ...stateCounts() })
  if (id !== null) await act(async () => { cardById(id)?.blur(); })
}

await write('rest', null, 'dsh-commander · A2 rest')
await write('focus-requirement', 'task_spec', 'dsh-commander · A2 requirement')
await write('focus-session', 'task_run', 'dsh-commander · A2 session')
await write('focus-overlap', 'task_rel_p', 'dsh-commander · A2 overlap')
await write('focus-isolated', 'task_doc', 'dsh-commander · A2 isolated')
await act(async () => { root.unmount() })
rootContainer.remove()

// 会话行三态：ready / pending / missing；用于截图与 DOM 检查。
const titleTasks = [
  { id: 'title_ready', title: '标题已加载', status: 'proposed', workspaceId: 'ws_rel', requirement: '会话标题状态', priority: 'normal', round: 1, updatedAt: now - 1_000, primarySessionId: 'sess_ready_1234', primarySessionTitle: '完整会话标题', primarySessionTitleState: 'ready' },
  { id: 'title_pending', title: '标题加载中', status: 'proposed', workspaceId: 'ws_rel', requirement: '会话标题状态', priority: 'normal', round: 1, updatedAt: now - 2_000, primarySessionId: 'sess_pending_8b9e', primarySessionTitleState: 'pending' },
  { id: 'title_missing', title: '标题不可用', status: 'proposed', workspaceId: 'ws_rel', requirement: '会话标题状态', priority: 'normal', round: 1, updatedAt: now - 3_000, primarySessionId: 'sess_missing_9d3a', primarySessionTitleState: 'missing' },
]
view = makeView(titleTasks)
rootContainer = document.createElement('div')
document.body.appendChild(rootContainer)
root = createRoot(rootContainer)
await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
await act(async () => {})
await write('session-title-states', null, 'dsh-commander · session title states')
await act(async () => { root.unmount() })
rootContainer.remove()

// 120 卡压力场景：24 张/列，同需求 12 张、同会话 6 张。
const stressTasks = []
for (let i = 1; i <= 120; i += 1) {
  const column = i % 5
  const status = column === 0 ? 'proposed' : column === 1 ? 'running' : column === 2 ? 'blocked' : column === 3 ? 'review' : 'done'
  stressTasks.push({
    id: `stress_${String(i).padStart(3, '0')}`,
    title: ['压测卡片身份行', '需求与会话高亮', '依赖闭包连线', '窄列状态列', '长文本截断'][i % 5],
    status,
    workspaceId: i % 2 === 0 ? 'ws_rel' : 'ws_export',
    requirement: `压测需求 ${String(i % 10)}`,
    priority: ['normal', 'high', 'low', 'urgent'][i % 4],
    round: (i % 3) + 1,
    primarySessionId: `sess_stress_${String(i % 20)}`,
    primarySessionTitle: i % 20 === 17 ? LONG_SESSION : '',
    updatedAt: now - i * 60_000,
    acceptanceCount: 0,
    capability: { status: 'applied', enabledCount: 2, disabledCount: 1 },
  })
}
view = makeView(stressTasks)
rootContainer = document.createElement('div')
document.body.appendChild(rootContainer)
root = createRoot(rootContainer)
await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
await act(async () => {})
await write('stress-rest', null, 'dsh-commander · A2 stress rest')
const stressFocus = 'stress_017'
await write('stress-focus', stressFocus, 'dsh-commander · A2 stress focus')

console.log(JSON.stringify({ outDir, results }, null, 2))
process.exit(0)
