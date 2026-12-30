#!/usr/bin/env node
/**
 * 任务明细抽屉「通用评论」输入稳定性 harness（真实 `lib/client.js` + jsdom）：
 *
 * 复现/回归：SSE `task.updated` 引起的 BoardPage 重渲染期间，
 *  1) 焦点必须留在 textarea（不能每来一条更新就被弹回弹窗容器）；
 *  2) 正在输入的文本不被覆盖/清空；
 *  3) Enter（非 composing、非 Shift）提交；Shift+Enter 换行；composing 时 Enter 不提交；
 *  4) 提交后清空并回到「评论」按钮；长文本粘贴不被截断。
 *
 * 用法：node board-drawer-input.mjs [lib/client.js]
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
    console.error(`[board-drawer-input] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-drawer-input] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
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
for (const key of ['Node', 'Element', 'HTMLElement', 'HTMLTextAreaElement', 'HTMLInputElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'CompositionEvent', 'CustomEvent', 'getComputedStyle']) {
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

const checks = []
const check = (id, ok, detail = '') => { checks.push({ id, ok: Boolean(ok), detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail === '' ? '' : ` — ${detail}`}`) }

const now = Date.now()
const task = {
  id: 'task_input', title: '继续派发输入稳定性', status: 'review', workspaceId: 'ws-a', workspaceIds: ['ws-a'],
  priority: 'normal', round: 1, pendingContinue: false, primarySessionId: 'sess-1', primarySessionTitle: '导出流程重构',
  createdAt: now - 600_000, sessionCount: 1, acceptanceCount: 1, evidenceInsufficientCount: 0,
  lastActivityAt: now - 60_000, updatedAt: now - 60_000, capability: { status: 'applied', enabledCount: 1, disabledCount: 0 },
  dependsOn: [], waitingFor: [], ready: false, hasPendingDependents: false, pendingDispatch: false,
}
const detailOf = (row) => ({
  task: { ...row },
  acceptance: [{ id: 'acc_1', text: '导出可用', state: 'evidence_present', evidence: '截图' }],
  timeline: [],
  sessions: [],
  reportMaterials: [],
})
const commentCalls = []
const view = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_commander', workspaceId: 'ws-a', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: { review: 1 },
  workspaces: [{ id: 'ws-a', name: 'dsh-commander', path: '/tmp/a', allowed: true, summary: '', policy: 'inherit' }],
  tasks: [task], workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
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
  acceptTask: async () => ({ ok: true, data: {} }),
  reworkTask: async () => ({ ok: true, data: {} }),
  commentTask: async (taskId, text) => { commentCalls.push({ taskId, text }); return { ok: true, data: { ok: true, taskId, commentId: 'cmt_harness', notified: true, duplicate: false } } },
  repairTaskReply: async () => ({ ok: true, data: {} }),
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
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve() })
await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
await flush()

const q = (selector) => container.querySelector(selector)
const textareaValue = (el) => el === null ? '' : el.value
/** React 受控输入：用原型 setter 改值 + 派发 input 事件。 */
function typeInto(el, text) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
  setter.call(el, text)
  el.dispatchEvent(new window.Event('input', { bubbles: true }))
}
function pressEnter(el, init = {}) {
  const event = new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init })
  if (init.composing === true) Object.defineProperty(event, 'isComposing', { value: true })
  let prevented = false
  el.dispatchEvent(event)
  prevented = event.defaultPrevented
  return prevented
}

// 1) 打开看板卡片 → 抽屉 → 通用评论输入区（不再有独立继续派发入口）
const card = q('.dshc-board-card[data-task-id="task_input"]')
if (card === null) throw new Error('card missing')
await act(async () => { card.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await flush()
const dialog = q('.dshc-dm')
check('打开详情抽屉', dialog !== null)
const commentTrigger = () => q('.dshc-dm [data-action="detail-comment-open"]')
check('待验收抽屉不再有独立继续派发按钮', [...container.querySelectorAll('.dshc-dm-foot button')].every(button => !button.textContent.includes('继续派发'))
  && q('.dshc-dm-rework') === null)
const trigger = commentTrigger()
check('待验收抽屉有「评论」入口', trigger !== null)
await act(async () => { trigger?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await flush()
const textarea = q('.dshc-dm [data-role="detail-comment-input"]')
check('点击后出现评论输入框', textarea !== null)
if (textarea === null) { finish(); process.exit(1) }

// 输入框打开时应自动获得焦点
check('打开输入区后焦点在 textarea', document.activeElement === textarea, document.activeElement?.className ?? '')

// 2) 输入期间来一条 task.updated（整行覆盖，对象引用变化）→ 不丢焦点、不丢字
const typed = '请继续派发下一轮，并补回滚步骤'
await act(async () => { textarea.focus(); typeInto(textarea, typed) })
await flush()
check('输入文本已写入', textareaValue(textarea) === typed, textareaValue(textarea))
const before = document.activeElement
for (let round = 1; round <= 3; round += 1) {
  await act(async () => {
    store.notify({ tasks: [{ ...task, acceptanceCount: 1 + round, updatedAt: task.updatedAt + round * 1_000 }] })
  })
  await flush()
}
check('3 次 task.updated 后焦点仍在 textarea', document.activeElement === before && document.activeElement === textarea, document.activeElement?.tagName ?? 'null')
check('3 次 task.updated 后输入文本未丢', textareaValue(textarea) === typed, textareaValue(textarea))

// 3) Shift+Enter 不提交；composing Enter 不提交
const shiftPrevented = (() => { const event = new window.KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }); textarea.dispatchEvent(event); return event.defaultPrevented })()
check('Shift+Enter 不触发提交', commentCalls.length === 0 && shiftPrevented === false, `calls=${String(commentCalls.length)} prevented=${String(shiftPrevented)}`)
pressEnter(textarea, { composing: true })
check('composing 时 Enter 不触发提交', commentCalls.length === 0, `calls=${String(commentCalls.length)}`)

// 4) Enter 提交：清空输入并回到「评论」按钮
await act(async () => { pressEnter(textarea) })
await flush()
check('Enter 提交调用 commentTask 且带完整文本', commentCalls.length === 1 && commentCalls[0]?.text === typed, JSON.stringify(commentCalls))
check('提交后输入区收起', q('.dshc-dm [data-role="detail-comment-input"]') === null)
const triggerAfter = commentTrigger()
check('提交后「评论」入口仍在', triggerAfter !== null && triggerAfter !== undefined)

// 5) 长文本（模拟粘贴）保持不变
await act(async () => { triggerAfter?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await flush()
const textarea2 = q('.dshc-dm [data-role="detail-comment-input"]')
check('再次打开输入区', textarea2 !== null)
const longText = '长文本测试'.repeat(800).slice(0, 4000)
await act(async () => { textarea2.focus(); typeInto(textarea2, longText) })
await flush()
check('长文本（4000 字）完整保留', textareaValue(textarea2) === longText && longText.length === 4000, `len=${String(textareaValue(textarea2).length)}`)

function finish() {
  const failed = checks.filter(item => !item.ok)
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
  if (failed.length > 0) process.exitCode = 1
}
await act(async () => { root.unmount() })
container.remove()
finish()
process.exit(process.exitCode ?? 0)
