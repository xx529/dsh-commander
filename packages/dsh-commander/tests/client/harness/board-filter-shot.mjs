#!/usr/bin/env node
/**
 * 看板「卡片字段点击即筛选」截图夹具（真实 `lib/client.js` + jsdom + 真实 CSS/token）。
 *
 * 生成三份自包含 HTML，供无头 Chrome 截图：
 *   - filter-requirement：点需求名 → 全板按该需求筛选，需求行激活；
 *   - filter-session：清空后点会话名 → 全板按该会话筛选，会话行激活；
 *   - filter-cleared：再点同一会话名 → 取消筛选，看板恢复全量。
 *
 * 只读测试：不连 Host、不发请求；默认输出 tests/artifacts/board-filter/。
 * 用法：node board-filter-shot.mjs [lib/client.js] [out-dir]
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
let JSDOM
try {
  JSDOM = req('jsdom').JSDOM
} catch (error) {
  console.error(`[board-filter-shot] missing optional dependency "jsdom": ${error.message}`)
  console.error('[board-filter-shot] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
  process.exit(2)
}

const { window } = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost/', pretendToBeVisual: true,
})
globalThis.window = window
globalThis.document = window.document
try { globalThis.navigator = window.navigator } catch { /* read-only */ }
for (const key of ['Node', 'Element', 'HTMLElement', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent']) {
  if (window[key] !== undefined) globalThis[key] = window[key]
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = req('react')
const { createRoot } = req('react-dom/client')
const { act } = React
const jsxRuntime = req('react/jsx-runtime')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const outDir = process.argv[3] ?? resolve(here, '../../artifacts/board-filter')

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
const tasks = [
  { id: 'f_p', title: '登录入口改造', status: 'proposed', workspaceId: 'ws_rel', requirement: '登录改造', priority: 'high', round: 1, updatedAt: now - 900_000, primarySessionId: 'sess_login', primarySessionTitle: '登录问题排查' },
  { id: 'f_r', title: '登录态刷新联调', status: 'running', workspaceId: 'ws_rel', requirement: '登录改造', priority: 'normal', round: 2, updatedAt: now - 300_000, primarySessionId: 'sess_login', primarySessionTitle: '登录问题排查', capability: { status: 'applied', enabledCount: 2, disabledCount: 1 }, runtime: { round: 2, startedAt: now - 125_000, elapsedMs: 125_000, steps: 8, sessionRunning: true, sessionLive: true, turnStateKnown: true } },
  { id: 'f_b', title: '登录验收边界', status: 'review', workspaceId: 'ws_rel', requirement: '登录改造', priority: 'urgent', round: 1, updatedAt: now - 600_000, primarySessionId: 'sess_review', primarySessionTitle: '登录验收会话', capability: { status: 'applied', enabledCount: 1, disabledCount: 1 } },
  { id: 'f_x', title: '导出接口联调', status: 'running', workspaceId: 'ws_export', requirement: '导出接口', priority: 'normal', round: 1, updatedAt: now - 1_200_000, primarySessionId: 'sess_export', primarySessionTitle: '导出接口联调' },
  { id: 'f_d', title: '导出验收归档', status: 'done', workspaceId: 'ws_export', requirement: '导出接口', priority: 'normal', round: 1, updatedAt: now - 86_400_000 },
]
const view = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_login', workspaceId: 'ws_rel', workspacePath: '/tmp/rel', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: {},
  workspaces: [
    { id: 'ws_rel', name: '登录与看板', path: '/tmp/rel', allowed: true, summary: '', policy: 'inherit' },
    { id: 'ws_export', name: '订单导出流水线', path: '/tmp/export', allowed: true, summary: '', policy: 'inherit' },
  ],
  tasks, workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
}
const listeners = new Set()
const store = {
  getSnapshot: () => view,
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
  start() {}, dispose() {}, refresh: async () => {},
  getTaskDetail: async taskId => ({ ok: true, data: { task: tasks.find(row => row.id === taskId) ?? { id: taskId }, acceptance: [], timeline: [], sessions: [] } }),
  patchBoardTask: async () => ({ ok: true, data: {} }), archiveTask: async () => ({ ok: true, data: {} }),
  cancelTask: async () => ({ ok: true, data: {} }), restoreTask: async () => ({ ok: true, data: {} }),
  acceptTask: async () => ({ ok: true, data: {} }), reworkTask: async () => ({ ok: true, data: {} }),
  repairTaskReply: async () => ({ ok: true, data: {} }), pauseTask: async () => ({ ok: true, data: {} }),
}

const TOKENS = `${WINDOW_STYLES}\n${STYLES}\nhtml, body { margin: 0; height: 100%; }\nbody { background: var(--dsw-alias-bg-base); }\n#root { height: 100vh; }\n`
mkdirSync(outDir, { recursive: true })
const rootContainer = document.createElement('div')
document.body.appendChild(rootContainer)
const root = createRoot(rootContainer)
await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
await act(async () => {})

const results = []
const cardField = (taskId, field) => rootContainer.querySelector(`.dshc-board-card[data-task-id="${taskId}"] [data-filter-field="${field}"]`)
const click = async element => {
  if (element === null) throw new Error('filter field not found')
  await act(async () => { element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
  await act(async () => {})
}
function write(name, title) {
  // 受控 <select> 的当前值只是 DOM property，innerHTML 不会带上 selected 属性；
  // 截图前把选中的 option 同步成 attribute，导出的静态页才和点击后的筛选状态一致。
  for (const select of rootContainer.querySelectorAll('select')) {
    for (const option of select.options) option.toggleAttribute('selected', option.value === select.value)
  }
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>${TOKENS}</style></head><body><div id="root">${rootContainer.innerHTML}</div></body></html>`
  writeFileSync(resolve(outDir, `${name}.html`), html)
  results.push({
    state: name,
    cards: rootContainer.querySelectorAll('.dshc-board-card').length,
    activeWorkspace: rootContainer.querySelectorAll('[data-filter-field="workspace"][data-filter-active="true"]').length,
    activeRequirement: rootContainer.querySelectorAll('[data-filter-field="requirement"][data-filter-active="true"]').length,
    activeSession: rootContainer.querySelectorAll('[data-filter-field="session"][data-filter-active="true"]').length,
    summary: rootContainer.querySelector('.dshc-board-filter-count')?.textContent ?? '',
  })
}

write('rest', 'dsh-commander · filter rest')
await click(cardField('f_b', 'requirement'))
write('filter-requirement', 'dsh-commander · filter by requirement')
await click(cardField('f_b', 'requirement'))
write('filter-cleared', 'dsh-commander · filter cleared')
await click(cardField('f_r', 'session'))
write('filter-session', 'dsh-commander · filter by session')
await click(cardField('f_r', 'session'))
await click(cardField('f_x', 'workspace'))
write('filter-workspace', 'dsh-commander · filter by workspace')

await act(async () => { root.unmount() })
rootContainer.remove()
console.log(JSON.stringify({ outDir, results }, null, 2))
process.exit(0)
