#!/usr/bin/env node
/**
 * 工作区 chip 宽度 / 三行 icon 栅格截图夹具（真实 `lib/client.js` + jsdom + 真实 CSS/token）：
 * 生成 rest / 同需求 / 同会话 / 工作区筛选 自包含 HTML，供无头 Chrome 在 1440、
 * 1100、570 三档宽度截图 + 几何测量（icon 左缘、文本起点、chip 宽度、状态列右缘）。
 *
 * 同屏有「dsh-commander」「Research」两个短名、一个中长名
 * 「Ubuntu-server-dsh-agent-workspace」和一个超长名
 * 「Ubuntu-server-football-adversarial-optimization-playground」，长短同屏可比。
 *
 * 用法：node board-chip-shot.mjs [lib/client.js] [out-dir]
 * 默认输出：packages/dsh-commander/tests/artifacts/board-chip/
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
    console.error(`[board-chip-shot] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-chip-shot] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
    process.exit(2)
  }
}

const { JSDOM } = load('jsdom')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const outDir = process.argv[3] ?? resolve(here, '../../artifacts/board-chip')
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
const TINY = 'dsh-commander'
const SHORT = 'Research'
const MID = 'Ubuntu-server-dsh-agent-workspace'
const LONG = 'Ubuntu-server-football-adversarial-optimization-playground'
const REQ = '看板布局统一'
const REQ_LONG = '工作区 chip 宽度统一与三行左对齐'
const SESSION = '三行栅格对齐'
const SESSION_LONG = '把工作区 chip 长度统一并把三行 icon 与文本起点对齐'

const tasks = [
  { id: 'chip_tiny', title: '极短工作区名 dsh-commander', status: 'proposed', workspaceId: 'ws_tiny', requirement: REQ, priority: 'low', updatedAt: now - 700_000, createdAt: now - 2_100_000, round: 1 },
  { id: 'chip_short', title: '短工作区名', status: 'proposed', workspaceId: 'ws_short', requirement: REQ, priority: 'normal', updatedAt: now - 1_000_000, createdAt: now - 5_000_000, round: 1, primarySessionId: 'sess_align', primarySessionTitle: SESSION },
  { id: 'chip_mid', title: '中等长度工作区名', status: 'proposed', workspaceId: 'ws_mid', requirement: REQ, priority: 'high', updatedAt: now - 2_000_000, createdAt: now - 4_000_000, round: 3, primarySessionId: 'sess_align', primarySessionTitle: SESSION },
  { id: 'chip_long', title: '超长工作区名与超长需求/会话', status: 'proposed', workspaceId: 'ws_long', requirement: REQ_LONG, priority: 'urgent', updatedAt: now - 3_000_000, createdAt: now - 3_000_000, round: 12, primarySessionId: 'sess_long', primarySessionTitle: SESSION_LONG },
  { id: 'chip_running', title: '运行中的中长名卡', status: 'running', workspaceId: 'ws_mid', requirement: REQ, priority: 'normal', updatedAt: now - 600_000, createdAt: now - 2_500_000, round: 2, primarySessionId: 'sess_align', primarySessionTitle: SESSION, runtime: { round: 2, startedAt: now - 92_000, elapsedMs: 92_000, steps: 5, sessionRunning: true, sessionLive: true, turnStateKnown: true }, capability: { status: 'applied', enabledCount: 3, disabledCount: 1 } },
  { id: 'chip_blocked', title: '受阻短名卡', status: 'blocked', workspaceId: 'ws_short', requirement: '依赖等待', priority: 'low', updatedAt: now - 900_000, createdAt: now - 2_200_000, round: 1, block: { code: 'delivery_failed', since: now - 600_000 } },
  { id: 'chip_unread', title: '未读长名卡：工作区名应停在未读徽标左缘', status: 'review', workspaceId: 'ws_long', requirement: REQ_LONG, priority: 'high', updatedAt: now - 600_000, createdAt: now - 1_800_000, round: 4, primarySessionId: 'sess_long', primarySessionTitle: SESSION_LONG, acceptanceCount: 2, capability: { status: 'applied', enabledCount: 2, disabledCount: 1 } },
  { id: 'chip_read', title: '已读中长名卡', status: 'review', workspaceId: 'ws_mid', requirement: REQ, priority: 'normal', updatedAt: now - 900_000, createdAt: now - 1_500_000, round: 3, primarySessionId: 'sess_align', primarySessionTitle: SESSION, acceptanceCount: 1, capability: { status: 'applied', enabledCount: 1, disabledCount: 1 } },
  { id: 'chip_done_short', title: '已验收短名卡', status: 'done', workspaceId: 'ws_short', requirement: REQ, priority: 'normal', updatedAt: now - 86_400_000, createdAt: now - 90_000_000, round: 2 },
  { id: 'chip_done_mid', title: '已验收中长名卡', status: 'done', workspaceId: 'ws_mid', requirement: REQ, priority: 'normal', updatedAt: now - 172_800_000, createdAt: now - 180_000_000, round: 1 },
]

function makeView(taskRows) {
  return {
    rev: 1, connection: 'live',
    binding: { sessionId: 'sess_align', workspaceId: 'ws_mid', workspacePath: '/tmp/chip', model: { provider: 'deepseek', model: 'deepseek-flash' } },
    commanderStatus: 'bound', panel: 'present', counts: {},
    workspaces: [
      { id: 'ws_tiny', name: TINY, path: '/tmp/commander', allowed: true, summary: '极短名称', policy: 'inherit' },
      { id: 'ws_short', name: SHORT, path: '/tmp/research', allowed: true, summary: '短名称', policy: 'inherit' },
      { id: 'ws_mid', name: MID, path: '/tmp/agent', allowed: true, summary: '中长名称', policy: 'inherit' },
      { id: 'ws_long', name: LONG, path: '/tmp/football', allowed: true, summary: '超长名称', policy: 'inherit' },
    ],
    tasks: taskRows, workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
    ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
  }
}
// chip_read 预置已读锚点：它仍是 review（本轮），但 lastSeenAt 晚于进入时间 → 已读。
window.localStorage.setItem('dshc:board-read:v1', JSON.stringify({
  chip_read: { lastSeenAt: now, reviewRound: 3, reviewEnteredAt: now - 1_000_000 },
}))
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

function snapshotHtml(title) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>${TOKENS}</style></head><body><div id="root">${rootContainer.innerHTML}</div></body></html>`
}

let rootContainer = document.createElement('div')
document.body.appendChild(rootContainer)
let root = createRoot(rootContainer)
await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
await act(async () => {})

function cardById(id) { return rootContainer.querySelector(`.dshc-board-card[data-task-id="${id}"]`) }
async function focus(id) {
  const card = cardById(id)
  if (card === null) throw new Error(`card not found: ${id}`)
  await act(async () => { card.focus() })
  await act(async () => {})
}
function stateCounts() {
  return {
    cards: rootContainer.querySelectorAll('.dshc-board-card').length,
    rows: rootContainer.querySelectorAll('.dshc-board-card-identity-row').length,
    unread: rootContainer.querySelectorAll('.dshc-board-card[data-unread="true"]').length,
    req: rootContainer.querySelectorAll('.dshc-board-card[data-req-match="true"]').length,
    session: rootContainer.querySelectorAll('.dshc-board-card[data-session-match="true"]').length,
    dim: rootContainer.querySelectorAll('.dshc-board-card[data-card-dim="true"]').length,
    chips: rootContainer.querySelectorAll('.dshc-ws-chip').length,
  }
}
async function write(name, id, title) {
  if (id !== null) await focus(id)
  writeFileSync(resolve(outDir, `${name}.html`), snapshotHtml(title))
  console.log(`[board-chip-shot] ${name} ${JSON.stringify(stateCounts())}`)
  if (id !== null) await act(async () => { cardById(id)?.blur() })
}

await write('rest', null, 'dsh-commander · workspace chip grid rest')
await write('focus-requirement', 'chip_mid', 'dsh-commander · workspace chip grid requirement')
await write('focus-session', 'chip_short', 'dsh-commander · workspace chip grid session')

// 字段点击筛选：点中长名卡的工作区 → 全板筛到 ws_mid，胶囊激活态可见。
await act(async () => {
  cardById('chip_mid')?.querySelector('.dshc-ws-chip')?.click()
})
await act(async () => {})
// 静态快照丢 React 的 select value 属性；补 selected 只为了让截图里的下拉与筛选结果一致。
const filterHtml = snapshotHtml('dsh-commander · workspace chip grid filter')
  .replace('<option value="ws_mid">', '<option value="ws_mid" selected>')
writeFileSync(resolve(outDir, 'filter-workspace.html'), filterHtml)
console.log(`[board-chip-shot] filter-workspace ${JSON.stringify(stateCounts())}`)
await act(async () => { cardById('chip_mid')?.querySelector('.dshc-ws-chip')?.click() })
await act(async () => {})

await act(async () => { root.unmount() })
rootContainer.remove()
console.log(JSON.stringify({ outDir }, null, 2))
process.exit(0)
