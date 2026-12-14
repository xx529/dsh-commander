#!/usr/bin/env node
/**
 * 任务卡「标题点击复制」与明细加载关闭竞态 harness（真实 `lib/client.js` + jsdom）：
 *
 *  1) 点击卡片标题复制「任务标题 + 空格 + 任务 id」，出现「已复制」toast，
 *     且不打开任务明细；
 *  2) 点击卡片其他区域仍打开明细（加载态）；
 *  3) 明细加载中按 Esc 关闭 → 加载完成后弹框不得重新出现（关闭优先）；
 *  4) 再次主动点击卡片才重新打开并展示明细。
 *
 * 用法：node board-task-reference.mjs [lib/client.js]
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
    console.error(`[board-task-reference] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-task-reference] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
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
const clipboardWrites = []
const clipboard = { writeText: async (text) => { clipboardWrites.push(String(text)) } }
Object.defineProperty(window.navigator, 'clipboard', { value: clipboard, configurable: true })
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true })
for (const key of ['Node', 'Element', 'HTMLElement', 'HTMLTextAreaElement', 'HTMLInputElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'CompositionEvent', 'CustomEvent', 'MutationObserver', 'getComputedStyle']) {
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
  throw new Error(`unexpected runtime require: ${id}`)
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
const check = (id, ok, detail = '') => {
  checks.push({ id, ok: Boolean(ok), detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail === '' ? '' : ` — ${detail}`}`)
}

const now = Date.now()
const task = {
  id: 'task_p0', title: '实现足球实验调优平台P0', status: 'running', workspaceId: 'ws-a', workspaceIds: ['ws-a'],
  priority: 'normal', round: 1, pendingContinue: false, primarySessionId: 'sess-1', primarySessionTitle: '实验调优',
  createdAt: now - 600_000, sessionCount: 1, acceptanceCount: 0, evidenceInsufficientCount: 0,
  lastActivityAt: now - 60_000, updatedAt: now - 60_000, capability: { status: 'applied', enabledCount: 1, disabledCount: 0 },
  dependsOn: [], waitingFor: [], ready: false, hasPendingDependents: false, pendingDispatch: false,
}
const detailOf = (row) => ({
  task: { ...row },
  acceptance: [],
  timeline: [],
  sessions: [],
  reportMaterials: [],
})
const detailRequests = []
const view = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_commander', workspaceId: 'ws-a', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: { running: 1 },
  workspaces: [{ id: 'ws-a', name: 'dsh-commander', path: '/tmp/a', allowed: true, summary: '', policy: 'inherit' }],
  tasks: [task], workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
}
const listeners = new Set()
let state = view
const store = {
  getSnapshot: () => state,
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
  start() {}, dispose() {}, refresh: async () => {},
  send: async () => ({ ok: true }), sendInjection: async () => ({ ok: true }),
  loadConfig: async () => {}, listSessions: async () => ({ ok: true, data: { sessions: [], truncated: false } }),
  bind: async () => ({ ok: true, data: {} }), saveConfig: async () => ({ ok: true, data: {} }),
  saveWorkspaces: async () => ({ ok: true, data: [] }), testJev: async () => ({ ok: true, data: { ok: true } }),
  patchBoardTask: async () => ({ ok: true, data: {} }), archiveTask: async () => ({ ok: true, data: {} }),
  cancelTask: async () => ({ ok: true, data: {} }), restoreTask: async () => ({ ok: true, data: {} }),
  acceptTask: async () => ({ ok: true, data: {} }), reworkTask: async () => ({ ok: true, data: {} }),
  repairTaskReply: async () => ({ ok: true, data: {} }),
  markBoardTaskRead: async () => ({ ok: true, data: { boardRead: {} } }),
  getTaskDetail: (taskId) => new Promise(resolve => {
    detailRequests.push({ taskId, resolve })
  }),
  clearNotice() {}, setEntryPosition() {}, saveEntryPos: async () => {},
}
const TOKENS = `${WINDOW_STYLES}\n${STYLES}\nhtml, body { margin: 0; height: 100%; }\nbody { background: var(--dsw-alias-bg-base); }\n#root { height: 100vh; }\n`
const style = document.createElement('style')
style.textContent = TOKENS
document.head.appendChild(style)

const container = document.createElement('div')
document.body.appendChild(container)
const root = createRoot(container)
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve() })
await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
await flush()

const q = (selector) => container.querySelector(selector)
const click = async (element) => {
  await act(async () => { element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })) })
  await flush()
}
const pressEscape = async () => {
  await act(async () => {
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  })
  await flush()
}

const card = q('.dshc-board-card[data-task-id="task_p0"]')
const title = card?.querySelector('.dshc-board-card-title')
check('卡片标题渲染为可点击按钮', title?.tagName === 'BUTTON', title?.tagName ?? 'null')

// 1) 点标题：复制「标题 taskId」，有短暂反馈，不打开明细
await click(title)
check('点击标题复制「标题 taskId」', clipboardWrites.length === 1 && clipboardWrites[0] === '实现足球实验调优平台P0 task_p0', JSON.stringify(clipboardWrites))
check('复制后显示「已复制」短反馈', q('.dshc-gate-toast')?.textContent?.includes('已复制') === true, q('.dshc-gate-toast')?.textContent ?? 'null')
check('点击标题不打开任务明细', q('.dshc-dm') === null && detailRequests.length === 0, `requests=${String(detailRequests.length)}`)

// 2) 点卡片其他区域：仍然打开明细（处于加载中）
await click(card)
check('点击卡片其他区域打开加载中的明细', q('.dshc-dm') !== null && detailRequests.length === 1, `requests=${String(detailRequests.length)}`)
check('明细加载态文案可见', q('.dshc-dm .dshc-board-state')?.textContent?.includes('加载中') === true, q('.dshc-dm .dshc-board-state')?.textContent ?? 'null')

// 3) 加载中按 Esc 关闭 → 加载完成不得重新打开
await pressEscape()
check('加载中按 Esc 关闭明细', q('.dshc-dm') === null)
await act(async () => {
  detailRequests[0].resolve({ ok: true, data: detailOf(task) })
  await Promise.resolve()
  await Promise.resolve()
})
await flush()
check('关闭后加载完成不重新弹出明细', q('.dshc-dm') === null, q('.dshc-dm') === null ? 'closed' : 'reopened')

// 4) 再次主动点击才打开，且能看到详情
await click(card)
check('再次点击卡片重新打开明细（新请求）', q('.dshc-dm') !== null && detailRequests.length === 2, `requests=${String(detailRequests.length)}`)
await act(async () => {
  detailRequests[1].resolve({ ok: true, data: detailOf(task) })
  await Promise.resolve()
  await Promise.resolve()
})
await flush()
check('第二次请求完成后展示明细标题', q('.dshc-dm-title-input')?.value === '实现足球实验调优平台P0', q('.dshc-dm-title-input')?.value ?? 'null')

await pressEscape()
check('详情就绪后 Esc 正常关闭', q('.dshc-dm') === null)

await act(async () => { root.unmount() })
const failed = checks.filter(item => !item.ok).length
console.log(`\n${checks.length - failed}/${checks.length} checks passed`)
process.exit(failed === 0 ? 0 : 1)
