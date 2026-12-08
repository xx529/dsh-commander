#!/usr/bin/env node
/**
 * 「待报」徽标截图夹具（真实 `lib/client.js` + jsdom + 真实 CSS/token）：
 * 同一「待验收」列并排三张卡 —— 自动进 review 的待报卡（待报 + 未读）、报告已整理卡（无徽标）、
 * 只有未读的普通待验收卡；生成自包含 HTML 供无头 Chrome 截图，并断言徽标只出现在待报卡上。
 *
 * 用法：node board-report-pending-shot.mjs [lib/client.js] [out-dir]
 * 默认输出：packages/dsh-commander/tests/artifacts/board-report-pending/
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
    console.error(`[board-report-pending-shot] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-report-pending-shot] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
    process.exit(2)
  }
}

const { JSDOM } = load('jsdom')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const outDir = process.argv[3] ?? resolve(here, '../../artifacts/board-report-pending')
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
const REQ = '报告与验收'
const WS = 'ws-review'
const SESSION_PENDING = '导出流程重构：把 CSV 导出从同步改成分批任务'
const SESSION_NORMAL = '登录页错误提示文案统一'

// 同一「待验收」列里三张卡：自动进 review 待报 / 报告已整理 / 只有未读。
const tasks = [
  {
    id: 'task_pending', title: '工作会话已结束：报告待整理', status: 'review', workspaceId: WS, requirement: REQ,
    priority: 'high', updatedAt: now - 60_000, createdAt: now - 600_000, round: 2,
    primarySessionId: 'sess_pending', primarySessionTitle: SESSION_PENDING,
    acceptanceCount: 0, reportPending: { since: now - 60_000, sessionId: 'sess_pending' },
  },
  {
    id: 'task_normal', title: '报告已整理：等待验收', status: 'review', workspaceId: WS, requirement: REQ,
    priority: 'normal', updatedAt: now - 120_000, createdAt: now - 1_200_000, round: 1,
    primarySessionId: 'sess_normal', primarySessionTitle: SESSION_NORMAL,
    acceptanceCount: 3,
  },
  {
    id: 'task_unread', title: '刚进待验收、报告已整理（仅未读）', status: 'review', workspaceId: WS, requirement: '看板徽标',
    priority: 'low', updatedAt: now - 240_000, createdAt: now - 2_400_000, round: 1,
    acceptanceCount: 1,
  },
]

function makeView(taskRows) {
  return {
    rev: 1, connection: 'live',
    binding: { sessionId: 'sess_commander', workspaceId: WS, workspacePath: '/tmp/review', model: { provider: 'deepseek', model: 'deepseek-flash' } },
    commanderStatus: 'bound', panel: 'present', counts: {},
    workspaces: [{ id: WS, name: 'dsh-commander', path: '/tmp/review', allowed: true, summary: '任务卡与看板', policy: 'inherit' }],
    tasks: taskRows, workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
    ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
  }
}
// task_normal 已读（避免未读徽标干扰对比）；task_pending / task_unread 无记录 → 未读。
window.localStorage.setItem('dshc:board-read:v1', JSON.stringify({
  task_normal: { lastSeenAt: now, reviewRound: 1, reviewEnteredAt: now - 2_000_000 },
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

const reviewCards = () => [...rootContainer.querySelectorAll('.dshc-board-card')].filter(card => card.dataset.status === 'review')
const badgesOf = card => [...card.querySelectorAll('.dshc-board-badge')].map(node => node.textContent)

const reportPendingCards = reviewCards().filter(card => card.dataset.reportPending === 'true')
if (reportPendingCards.length !== 1) throw new Error(`expected exactly 1 pending-report card, got ${String(reportPendingCards.length)}`)
if (badgesOf(reportPendingCards[0]).join('|') !== '待报|未读') throw new Error(`unexpected badges on pending card: ${badgesOf(reportPendingCards[0]).join('|')}`)
const normalCard = reviewCards().find(card => card.dataset.taskId === 'task_normal')
if (normalCard === undefined || badgesOf(normalCard).length !== 0) throw new Error('normal review card must not carry badges')
writeFileSync(resolve(outDir, 'review-column.html'), snapshotHtml('dsh-commander · report pending review column'))
console.log(`[board-report-pending-shot] cards=${String(reviewCards().length)} pending=${String(reportPendingCards.length)} normalBadges=${String(badgesOf(normalCard).length)}`)

await act(async () => { root.unmount() })
rootContainer.remove()
console.log(JSON.stringify({ outDir }, null, 2))
process.exit(0)
