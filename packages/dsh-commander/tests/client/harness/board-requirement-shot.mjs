#!/usr/bin/env node
/**
 * 需求截图夹具：用真实 `lib/client.js` 在 jsdom 里挂载看板，分别导出
 * 「静止态」「同需求成组」「需求+依赖+会话混合」三份自包含 HTML，供无头 Chrome 截图。
 *
 * 用法：node board-relations-shot.mjs [path-to-lib/client.js] [out-dir]
 * 输出：rest.html / highlight.html（默认 packages/dsh-commander/tests/artifacts/board-relations/）
 *
 * 只读测试：不连 Host、不写 localStorage、不发请求。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fallbackTranslate } from '../../../src/client/locales.ts'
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
    console.error(`[board-relations-shot] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-requirement-shot] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
    process.exit(2)
  }
}

const { JSDOM } = load('jsdom')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const outDir = process.argv[3] ?? resolve(here, '../../artifacts/board-requirement')
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
})
const { window } = dom
globalThis.window = window
globalThis.document = window.document
try { globalThis.navigator = window.navigator } catch { /* Node exposes a read-only navigator */ }
for (const key of ['Node', 'Element', 'HTMLElement', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent']) {
  if (window[key] !== undefined) globalThis[key] = window[key]
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = load('react')
const { createRoot } = load('react-dom/client')
const { act } = React
const jsxRuntime = load('react/jsx-runtime')

const results = []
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

const now = Date.now()
const tasks = [
  // 同需求、无依赖、无共享会话：悬停任一张只靠第 3 段「同需求」成组。
  { id: 'task_req_a', title: '改：需求字段落库', status: 'proposed', workspaceId: 'ws_rel', priority: 'high', updatedAt: now - 3_600_000, round: 1, acceptanceCount: 0, requirement: '任务板关联与需求层' },
  { id: 'task_req_b', title: '改：需求选择器', status: 'proposed', workspaceId: 'ws_rel', priority: 'normal', updatedAt: now - 5_400_000, round: 1, acceptanceCount: 0, requirement: '任务板关联与需求层' },
  // 混合连通：同需求 + 依赖 + 共享会话，四张卡传递成一组。
  { id: 'task_mix_a', title: '改：需求关系边', status: 'running', workspaceId: 'ws_rel', priority: 'high', updatedAt: now - 900_000, round: 1, acceptanceCount: 0, requirement: '权限校验与交付', dependsOn: ['task_mix_dep'], waitingFor: ['task_mix_dep'], ready: false, capability: { status: 'applied', enabledCount: 3, disabledCount: 1 }, runtime: { round: 1, startedAt: now - 275_000, elapsedMs: 275_000, steps: 12, sessionRunning: true, sessionLive: true, turnStateKnown: true } },
  { id: 'task_mix_dep', title: '改：会话索引', status: 'running', workspaceId: 'ws_rel', priority: 'normal', updatedAt: now - 1_800_000, round: 1, acceptanceCount: 0, primarySessionId: 'sess_mix', capability: { status: 'inherited', enabledCount: 2, disabledCount: 0 }, runtime: { round: 1, startedAt: now - 92_000, elapsedMs: 92_000, steps: 5, sessionRunning: true, sessionLive: true, turnStateKnown: true } },
  { id: 'task_mix_b', title: '测：需求混合链路', status: 'review', workspaceId: 'ws_rel', priority: 'normal', updatedAt: now - 480_000, round: 1, acceptanceCount: 2, requirement: '权限校验与交付', capability: { status: 'applied', enabledCount: 2, disabledCount: 1 } },
  { id: 'task_mix_sess', title: '测：共享会话', status: 'review', workspaceId: 'ws_rel', priority: 'normal', updatedAt: now - 300_000, round: 1, acceptanceCount: 1, primarySessionId: 'sess_mix', capability: { status: 'applied', enabledCount: 3, disabledCount: 0 } },
  { id: 'task_plain', title: '改：无需求任务', status: 'proposed', workspaceId: 'ws_rel', priority: 'normal', updatedAt: now - 7_200_000, round: 1, acceptanceCount: 0 },
  { id: 'task_done', title: '发布：关系轨', status: 'done', workspaceId: 'ws_rel', priority: 'normal', updatedAt: now - 86_400_000, round: 3, acceptanceCount: 4 },
]

let view = {
  rev: 1,
  connection: 'live',
  binding: { sessionId: 'sess_rel', workspaceId: 'ws_rel', workspacePath: '/tmp/rel', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound',
  panel: 'present',
  counts: {},
  workspaces: [
    { id: 'ws_rel', name: '看板关系重构', path: '/tmp/rel', allowed: true, summary: '关系轨', policy: 'inherit' },
    { id: 'ws_export', name: '订单导出', path: '/tmp/export', allowed: true, summary: '导出后端', policy: 'inherit' },
  ],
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
const listeners = new Set()
const store = {
  getSnapshot: () => view,
  subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
  notify(next) { view = { ...view, ...next }; for (const listener of listeners) listener() },
  start() {}, dispose() {}, refresh: async () => {},
  send: async () => ({ ok: true, messageId: 'req_1' }),
  sendInjection: async () => ({ ok: true, messageId: 'req_1' }),
  loadConfig: async () => {},
  listSessions: async () => ({ ok: true, data: { sessions: [], truncated: false } }),
  bind: async () => ({ ok: true, data: {} }),
  saveConfig: async () => ({ ok: true, data: {} }),
  saveWorkspaces: async () => ({ ok: true, data: [] }),
  testJev: async () => ({ ok: true, data: { ok: true } }),
  patchBoardTask: async () => ({ ok: true, data: {} }),
  archiveTask: async () => ({ ok: true, data: {} }),
  cancelTask: async () => ({ ok: true, data: {} }),
  restoreTask: async () => ({ ok: true, data: {} }),
  acceptTask: async () => ({ ok: true, data: {} }),
  reworkTask: async () => ({ ok: true, data: {} }),
  repairTaskReply: async () => ({ ok: true, data: {} }),
  loadArchive: async () => ({ ok: true, data: { tasks: [], nextCursor: null, total: 0, summary: { archivedCount: 0, cancelledCount: 0, last30dCount: 0 }, months: [] } }),
  getTaskDetail: async (taskId) => ({ ok: true, data: { task: tasks.find(row => row.id === taskId) ?? { id: taskId }, acceptance: [], timeline: [], sessions: [] } }),
  clearNotice() {},
  setEntryPosition() {},
  saveEntryPos: async () => {},
}

const boardContainer = document.createElement('div')
document.body.appendChild(boardContainer)
const root = createRoot(boardContainer)
const t = (key, vars) => fallbackTranslate(key, vars)
await act(async () => {
  root.render(React.createElement(board.component, { ...board.options.inject(), store, t }))
})

const TOKENS = `${WINDOW_STYLES}
html, body { margin: 0; height: 100%; }
body { background: var(--dsw-alias-bg-base); overflow: hidden; }
#root { height: 100vh; }
`

function snapshotHtml() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>dsh-commander · 需求分组</title>
<style>${TOKENS}</style>
</head>
<body><div id="root">${boardContainer.innerHTML}</div></body>
</html>
`
}

mkdirSync(outDir, { recursive: true })

function writeState(name) {
  writeFileSync(resolve(outDir, `${name}.html`), snapshotHtml())
  return {
    state: name,
    group: boardContainer.querySelectorAll('.dshc-board-card[data-rel-chain="true"]').length,
    dim: boardContainer.querySelectorAll('.dshc-board-card[data-rel-dim="true"]').length,
    segments: [...boardContainer.querySelectorAll('.dshc-board-card[data-rel-chain="true"]')]
      .map(card => `${card.getAttribute('data-task-id')}:${String(card.querySelectorAll('.dshc-rel-seg').length)}`),
  }
}

writeFileSync(resolve(outDir, 'rest.html'), snapshotHtml())
results.push({ state: 'rest', rails: boardContainer.querySelectorAll('.dshc-rel-rail').length, lit: boardContainer.querySelectorAll('.dshc-board-card[data-rel-chain="true"]').length })

const anchorPair = boardContainer.querySelector('.dshc-board-card[data-task-id="task_req_a"]')
if (anchorPair === null) throw new Error('requirement anchor missing')
await act(async () => { anchorPair.focus() })
await act(async () => {})
if (anchorPair.getAttribute('data-rel-chain') !== 'true') throw new Error('requirement group did not activate')
results.push(writeState('requirement'))

const anchorMix = boardContainer.querySelector('.dshc-board-card[data-task-id="task_mix_a"]')
if (anchorMix === null) throw new Error('mixed anchor missing')
await act(async () => { anchorPair.blur() })
await act(async () => { anchorMix.focus() })
await act(async () => {})
if (anchorMix.getAttribute('data-rel-chain') !== 'true') throw new Error('mixed group did not activate')
results.push(writeState('mixed'))

console.log(JSON.stringify({ outDir, results }, null, 2))
process.exit(0)
