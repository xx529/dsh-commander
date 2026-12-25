#!/usr/bin/env node
/**
 * 待验收卡「轮次切换 / 点轮次文本定位回报 / 底部图标继续派发」harness（真实 lib/client.js + jsdom）。
 *
 * 覆盖：
 * - 轮次控件只有 ‹ 第 N 轮 › 三个 button（无菜单/aria-haspopup）；默认当前最新轮；非 review 卡不变；
 * - ‹ › 切轮：session 标题 / 结论关键词 / 时间脚注 / verdict 联动；历史提示条 + 回到当前轮；当前轮不变；
 * - 点「第 N 轮」文本：调 showConversation、按 data-chat-node-key 找回报锚点并滚动高亮；
 *   无回报同轮续派锚点降级 + 说明条「不会伪造回报」+ toast；无锚点只保留下方 toast（无上方说明条、不滚动）；
 * - 轮次推进（SSE task.updated round+1）→ 自动回当前最新轮；
 * - 继续派发纯图标按钮（与相邻同 class/SVG 规格、无文字、aria-label/title/data-tip）；
 *   点开 composer（自动聚焦/1000 字/计数）、空输入确认、取消保留草稿、Esc 保留草稿、
 *   Shift+Enter 不提交、Enter 提交（调用 store.continueTask）、成功后清空收起。
 *
 * 用法：DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules node board-round-switch.mjs [lib/client.js]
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
    console.error(`[board-round-switch] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-round-switch] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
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
for (const key of ['Node', 'Element', 'HTMLElement', 'HTMLTextAreaElement', 'HTMLInputElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'CompositionEvent', 'CustomEvent', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'FocusEvent']) {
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

// ---------------------------------------------------------------- fixtures
const now = new Date()
const at = (h, m) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0, 0).getTime()
const ROUNDS = [
  { round: 1, isCurrent: false, sessionId: 'sess-1', sessionTitle: '第一轮会话', sessionMode: 'new', conclusionTags: [{ text: '旧结论一', tone: 'positive' }], startedAt: at(10, 0), endedAt: at(10, 5), acceptanceTotal: 2, acceptanceEvidence: 2, hasReport: true, anchor: { kind: 'report', round: 1, commanderSessionId: 'sess-c', messageId: 'msg-r1', turnId: 11, at: at(10, 6) } },
  { round: 2, isCurrent: false, sessionId: 'sess-2', sessionTitle: '第二轮会话', sessionMode: 'new', startedAt: at(10, 10), endedAt: at(10, 15), acceptanceTotal: 0, acceptanceEvidence: 0, hasReport: false, fallbackAnchor: { kind: 'continue', round: 2, commanderSessionId: 'sess-c', messageId: 'msg-r2-continue', turnId: 12, at: at(10, 9) } },
  { round: 3, isCurrent: false, sessionId: 'sess-3', sessionTitle: '第三轮会话', sessionMode: 'new', conclusionTags: [{ text: '旧结论三', tone: 'warn' }], startedAt: at(10, 20), endedAt: at(10, 25), acceptanceTotal: 2, acceptanceEvidence: 1, hasReport: true, anchor: { kind: 'report', round: 3, commanderSessionId: 'sess-c', messageId: 'msg-r3', turnId: 13, at: at(10, 26) } },
  { round: 4, isCurrent: false, sessionId: 'sess-4', sessionTitle: '第四轮会话', sessionMode: 'new', startedAt: at(10, 30), endedAt: at(10, 35), acceptanceTotal: 1, acceptanceEvidence: 1, hasReport: false },
  { round: 5, isCurrent: true, sessionId: 'sess-5', sessionTitle: '第五轮会话', sessionMode: 'attach', conclusionTags: [{ text: '当前结论', tone: 'positive' }], startedAt: at(12, 0), endedAt: at(12, 10), acceptanceTotal: 2, acceptanceEvidence: 2, hasReport: true, anchor: { kind: 'report', round: 5, commanderSessionId: 'sess-c', messageId: 'msg-r5', turnId: 15, at: at(12, 11) } },
]
function reviewTask(overrides = {}) {
  return {
    id: 'task_rounds', title: '待验收轮次样例', status: 'review', workspaceId: 'ws-a', workspaceIds: ['ws-a'],
    priority: 'normal', round: 5, pendingContinue: false,
    primarySessionId: 'sess-5', primarySessionTitle: '第五轮会话',
    createdAt: at(9, 0), statusEnteredAt: at(12, 10), sessionCount: 1,
    acceptanceCount: 2, evidenceInsufficientCount: 0,
    lastActivityAt: at(12, 10), updatedAt: at(12, 10),
    capability: { status: 'applied', enabledCount: 1, disabledCount: 0 },
    dependsOn: [], waitingFor: [], gatingWaitingFor: [], dependencyEdges: [], blockingDownstream: 0,
    ready: false, hasPendingDependents: false, pendingDispatch: false,
    conclusionTags: [{ text: '当前结论', tone: 'positive' }],
    roundStartedAt: at(12, 0), roundEndedAt: at(12, 10),
    rounds: ROUNDS,
    ...overrides,
  }
}
function otherTask(id, status) {
  return {
    id, title: `其它列 ${id}`, status, workspaceId: 'ws-a', workspaceIds: ['ws-a'], priority: 'normal', round: 2,
    pendingContinue: false, primarySessionId: `sess-${id}`, primarySessionTitle: `会话 ${id}`,
    createdAt: at(9, 0), statusEnteredAt: at(9, 30), sessionCount: 1, acceptanceCount: 0, evidenceInsufficientCount: 0,
    lastActivityAt: at(9, 30), updatedAt: at(9, 30), dependsOn: [], waitingFor: [], gatingWaitingFor: [],
    dependencyEdges: [], blockingDownstream: 0, ready: false, hasPendingDependents: false, pendingDispatch: false,
  }
}
const continueCalls = []
let state = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess-c', workspaceId: 'ws-a', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: {},
  workspaces: [{ id: 'ws-a', name: 'dsh-commander', path: '/tmp/a', allowed: true, summary: '', policy: 'inherit' }],
  tasks: [reviewTask(), otherTask('task-running', 'running'), otherTask('task-done', 'done')],
  workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
  boardRead: {},
}
const listeners = new Set()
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
  acceptTask: async () => ({ ok: true, data: {} }), reworkTask: async () => ({ ok: true, data: {} }),
  continueTask: async (taskId, comment) => { continueCalls.push({ taskId, comment }); return { ok: true, data: { id: taskId, pendingContinue: true } } },
  repairTaskReply: async () => ({ ok: true, data: {} }),
  markBoardTaskRead: async () => ({ ok: true, data: { boardRead: {} } }),
  getTaskDetail: () => new Promise(() => {}),
  clearNotice() {}, setEntryPosition() {}, saveEntryPos: async () => {},
}
const style = document.createElement('style')
style.textContent = `${WINDOW_STYLES}\n${STYLES}\nhtml, body { margin: 0; height: 100%; }\n#root:empty { display: none; }\n#board-root { height: 100vh; }\n`
document.head.appendChild(style)

// fake 主对话面板里的 Chat 节点（ChatNodeSeat 的 DOM 契约）
const scrolled = []
function chatNode(key, turnId, kind = 'context') {
  const el = document.createElement('div')
  el.setAttribute('data-chat-node-key', key)
  el.setAttribute('data-chat-turn', String(turnId))
  el.setAttribute('data-chat-flow-kind', kind)
  el.textContent = `fake chat node ${key}`
  el.style.display = 'none'
  el.scrollIntoView = (opts) => { scrolled.push({ key, opts }) }
  document.body.appendChild(el)
  return el
}
const nodeOf = (messageId) => chatNode(`13:input-message${messageId}`, 0)
const chatR1 = nodeOf('msg-r1')
const chatR2c = nodeOf('msg-r2-continue')
const chatR3 = nodeOf('msg-r3')
const chatR5 = nodeOf('msg-r5')

let showConversationCalls = 0
// 模拟 DSH layout 状态：左右栏展开/宽度/可见性 + 主面板。showConversation 是唯一会碰 layout 的入口。
const layoutState = { leftOpen: true, leftWidth: 280, rightOpen: true, rightWidth: 360, activePanel: 'conversation' }
const layoutSnapshot = JSON.stringify(layoutState)
const container = document.createElement('div')
container.id = 'board-root'
document.body.appendChild(container)
const shotDir = process.env.BOARD_ROUND_SWITCH_SHOT_DIR
const saveShot = (name) => {
  if (shotDir === undefined || shotDir === '') return
  mkdirSync(shotDir, { recursive: true })
  writeFileSync(resolve(shotDir, `${name}.html`), `<!doctype html>\n${document.documentElement.outerHTML}`)
}
const root = createRoot(container)
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }
const render = async () => {
  await act(async () => {
    root.render(React.createElement(board.component, {
      ...board.options.inject(), store, t,
      showConversation: () => {
        showConversationCalls += 1
        layoutState.activePanel = 'conversation'
        // DSH 窄屏 selectPanel 的真实副作用：左侧抽屉被收起。
        if (window.innerWidth < 768) layoutState.leftOpen = false
      },
    }))
  })
  await flush()
}
const q = (selector) => container.querySelector(selector)
const qa = (selector) => [...container.querySelectorAll(selector)]
const cardOf = (id = 'task_rounds') => q(`.dshc-board-card[data-task-id="${id}"]`)
const textOf = (node) => node?.textContent?.replace(/\s+/gu, ' ').trim() ?? ''
const click = async (el) => {
  if (el === null || el === undefined) throw new Error('click: element missing')
  await act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })) })
  await flush()
}
const typeInto = async (el, text) => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
  await act(async () => {
    setter.call(el, text)
    el.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await flush()
}
const pressKey = async (el, key, init = {}) => {
  const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  await act(async () => { el.dispatchEvent(event) })
  await flush()
  return event.defaultPrevented
}
const cleanOverlays = () => { document.querySelectorAll('.dshc-round-locate-note, .dshc-round-locate-toast').forEach(n => n.remove()) }
const notifyState = async (next) => { await act(async () => { store.notify(next) }); await flush(); await flush() }

await render()
saveShot('initial')

// 1) 初始：默认当前最新轮；只有 review 卡有轮次切换
const card = cardOf()
check('初始：review 卡 data-round-view = 5（当前最新）', card?.dataset.roundView === '5', card?.dataset.roundView ?? '')
check('初始：轮次控件只有 ‹ / 第 5 轮 / › 三个 button，无 aria-haspopup / 菜单', (() => {
  const sw = card?.querySelector('[data-role="round-switch"]')
  return sw !== null && sw !== undefined && sw.querySelectorAll('button').length === 3
    && sw.querySelector('[aria-haspopup]') === null
    && sw.querySelector('.dshc-round-label')?.textContent.trim() === '第 5 轮'
    && sw.querySelector('[data-action="round-prev"]')?.disabled === false
    && sw.querySelector('[data-action="round-next"]')?.disabled === true
})())
check('初始：非 review 卡没有轮次切换（running/done 保持静态轮次）', (() => {
  const running = cardOf('task-running'); const done = cardOf('task-done')
  return running?.querySelector('[data-role="round-switch"]') === null
    && done?.querySelector('[data-role="round-switch"]') === null
    && textOf(running?.querySelector('.dshc-board-card-identity-status[data-kind="round"]')) === '第 2 轮'
})())

// 2) 切到第 4 轮（无锚点 / 无关键词 / 无报告）
const prev = card?.querySelector('[data-action="round-prev"]')
await click(prev)
check('‹ 上一轮：5 → 4', cardOf()?.dataset.roundView === '4', cardOf()?.dataset.roundView ?? '')
check('第 4 轮：session 标题换成该轮会话', textOf(cardOf()?.querySelector('.dshc-board-card-identity-row[data-kind="session"] .dshc-board-card-identity-text')) === '第四轮会话')
check('第 4 轮：无关键词 → 显示旧记录/无报告原因，不渲染占位关键词 chip', (() => {
  const c = cardOf()
  return c.querySelectorAll('.dshc-concl-kw-chip').length === 0
    && c.querySelector('[data-role="round-keyword-empty"]')?.dataset.reason === 'missing'
})())
check('第 4 轮：时间脚注换成第 4 轮时间窗', textOf(cardOf()?.querySelector('.dshc-board-card-when')).includes('10:30 → 10:35'), textOf(cardOf()?.querySelector('.dshc-board-card-when')))
check('第 4 轮：verdict 换成该轮计数（1/1）', textOf(cardOf()?.querySelector('.dshc-concl-verdict')) === '1/1', textOf(cardOf()?.querySelector('.dshc-concl-verdict')))
saveShot('history-round4')
check('历史轮：显示提示条「正在看第 4 轮（历史）· 任务当前第 5 轮」+ 回到当前轮', (() => {
  const hint = cardOf()?.querySelector('[data-role="round-history-hint"]')
  return textOf(hint).includes('正在看第 4 轮（历史）· 任务当前第 5 轮') && textOf(hint).includes('回到当前轮')
    && cardOf()?.dataset.currentRound === '5' && cardOf()?.dataset.viewingHistory === 'true'
})())

// 3) 无锚点：点「第 4 轮」文本 → 切主对话 + 说明条 + toast，不滚动/不伪造
cleanOverlays()
const beforeScroll = scrolled.length
await click(cardOf()?.querySelector('[data-action="round-locate"]'))
check('无锚点：点轮次文本不切换面板（布局保持不变）', showConversationCalls === 0 && JSON.stringify(layoutState) === layoutSnapshot, JSON.stringify({ calls: showConversationCalls, layoutState }))
check('无锚点：只保留 1 条下方 toast（第 4 轮没有可定位的回报锚点·不会伪造回报），无上方说明条/气泡、不滚动', (() => {
  const notes = document.querySelectorAll('.dshc-round-locate-note')
  const toasts = document.querySelectorAll('.dshc-round-locate-toast')
  const toast = textOf(toasts[0])
  return notes.length === 0 && toasts.length === 1
    && toast === '第 4 轮没有可定位的回报锚点（不会伪造回报）'
    && scrolled.length === beforeScroll
    && document.querySelectorAll('[data-role="round-locate-note"]').length === 0
})(), `notes=${document.querySelectorAll('.dshc-round-locate-note').length} toasts=${document.querySelectorAll('.dshc-round-locate-toast').length} text=${textOf(document.querySelector('.dshc-round-locate-toast'))}`)

// 4) 第 3 轮：有回报锚点 → 滚动 + 高亮 + toast
await click(cardOf()?.querySelector('[data-action="round-prev"]'))
check('第 3 轮：session 标题 = 第三轮会话', textOf(cardOf()?.querySelector('.dshc-board-card-identity-row[data-kind="session"] .dshc-board-card-identity-text')) === '第三轮会话')
check('第 3 轮：关键词换成归档 1 词（warn）', (() => {
  const chips = cardOf()?.querySelectorAll('.dshc-concl-kw-chip') ?? []
  return chips.length === 1 && textOf(chips[0]).includes('旧结论三') && chips[0].dataset.tone === 'warn'
})())
check('第 3 轮：verdict = 缺 1 项（2 项缺 1）', textOf(cardOf()?.querySelector('.dshc-concl-verdict')) === '缺 1 项', textOf(cardOf()?.querySelector('.dshc-concl-verdict')))
cleanOverlays()
const beforeR3 = scrolled.length
await click(cardOf()?.querySelector('[data-action="round-locate"]'))
check('有回报锚点：点文本 → 找到 data-chat-node-key 节点、scrollIntoView + 高亮', (() => {
  return scrolled.length === beforeR3 + 1 && scrolled[scrolled.length - 1]?.key === '13:input-messagemsg-r3'
    && chatR3.classList.contains('dshc-round-anchor-highlight')
    && String(chatR3.style.outline).includes('solid')
})())
check('有回报锚点：toast 已定位第 3 轮回报', textOf(document.querySelector('.dshc-round-locate-toast')).includes('已定位第 3 轮回报'))
check('有回报锚点：无说明条', document.querySelector('.dshc-round-locate-note') === null)
saveShot('report-locate')

// 5) 第 2 轮：无回报，同轮续派锚点降级
await click(cardOf()?.querySelector('[data-action="round-prev"]'))
check('第 2 轮：无关键词/无报告 → 提示该轮没有报告', (() => {
  const empty = cardOf()?.querySelector('[data-role="round-keyword-empty"]')
  return empty?.dataset.reason === 'missing' && cardOf()?.querySelectorAll('.dshc-concl-kw-chip').length === 0
})())
cleanOverlays()
const beforeR2 = scrolled.length
await click(cardOf()?.querySelector('[data-action="round-locate"]'))
check('无回报降级：定位到同轮续派锚点并高亮', scrolled.length === beforeR2 + 1 && scrolled[scrolled.length - 1]?.key === '13:input-messagemsg-r2-continue'
  && chatR2c.classList.contains('dshc-round-anchor-highlight'), JSON.stringify(scrolled[scrolled.length - 1]))
check('无回报降级：只保留 1 条下方 toast（含没有回报/续派记录/不会伪造回报），无顶部说明条', (() => {
  const toast = textOf(document.querySelector('.dshc-round-locate-toast'))
  return document.querySelectorAll('.dshc-round-locate-note').length === 0
    && document.querySelectorAll('.dshc-round-locate-toast').length === 1
    && toast.includes('第 2 轮没有回报')
    && toast.includes('续派记录') && toast.includes('不会伪造回报')
})(), textOf(document.querySelector('.dshc-round-locate-toast')) + ' notes=' + document.querySelectorAll('.dshc-round-locate-note').length)

// 6) 回到当前轮：显示/关键词/verdict/session 全恢复，任务当前轮始终 5
await click(cardOf()?.querySelector('[data-action="round-current"]'))
check('回到当前轮：view=5、历史提示消失', cardOf()?.dataset.roundView === '5' && cardOf()?.dataset.viewingHistory === 'false'
  && cardOf()?.querySelector('[data-role="round-history-hint"]') === null)
check('回到当前轮：关键词/verdict/session 恢复当前轮', (() => {
  const c = cardOf()
  return c?.querySelectorAll('.dshc-concl-kw-chip').length === 1
    && textOf(c.querySelector('.dshc-concl-kw-chip')).includes('当前结论')
    && textOf(c.querySelector('.dshc-concl-verdict')) === '2/2'
    && textOf(c.querySelector('.dshc-board-card-identity-row[data-kind="session"] .dshc-board-card-identity-text')) === '第五轮会话'
})())

// 6b) 布局保护回归：有锚点定位时也绝不调用 layout.selectPanel / 任何 collapse/toggle
check('布局保护：多次点轮次文本定位后 showConversation 调用数仍为 0，左右栏状态/宽度不变', showConversationCalls === 0 && JSON.stringify(layoutState) === layoutSnapshot, JSON.stringify({ calls: showConversationCalls, layoutState }))
// 6c) 窄屏（<768）且会话面板未显示：不调用 selectPanel（否则 DSH 会收起左侧抽屉），只说明+toast
for (const node of [...document.querySelectorAll('[data-chat-node-key]')]) node.remove()
Object.defineProperty(window, 'innerWidth', { value: 600, configurable: true })
cleanOverlays()
await click(cardOf()?.querySelector('[data-action="round-locate"]'))
await act(async () => { await new Promise(resolve => setTimeout(resolve, 1700)) })
await flush()
check('窄屏无会话面板：不调用 selectPanel、不收起左栏，只保留 1 条 toast（含请先打开会话面板），无顶部说明条', (() => {
  const toast = textOf(document.querySelector('.dshc-round-locate-toast'))
  return showConversationCalls === 0 && layoutState.leftOpen === true && JSON.stringify(layoutState) === layoutSnapshot
    && document.querySelectorAll('.dshc-round-locate-note').length === 0
    && document.querySelectorAll('.dshc-round-locate-toast').length === 1
    && toast.includes('为保持当前布局未自动切换') && toast.includes('请先打开会话面板') && toast.includes('第 5 轮未定位')
})())
cleanOverlays()
Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true })

// 6d) 截图分支回归：锚点存在，但回报消息不在当前已加载窗口（有界加载后仍找不到）→ 只保留底部 toast，无顶部说明条
cleanOverlays()
const flowProbe = document.createElement('div')
flowProbe.setAttribute('data-chat-flow', '')
document.body.appendChild(flowProbe)
const beforeNotFound = scrolled.length
await click(cardOf()?.querySelector('[data-action="round-locate"]'))
await act(async () => { await new Promise(resolve => setTimeout(resolve, 1700)) })
await flush()
check('锚点存在但消息未加载：只保留 1 条 lower toast（含请先在对话里加载更早消息 / 不会伪造回报），无顶部说明条', (() => {
  const toast = textOf(document.querySelector('.dshc-round-locate-toast'))
  return document.querySelectorAll('.dshc-round-locate-note').length === 0
    && document.querySelectorAll('.dshc-round-locate-toast').length === 1
    && toast.includes('未能定位第 5 轮会话消息')
    && toast.includes('请先在对话里加载更早消息')
    && toast.includes('不会伪造回报')
    && scrolled.length === beforeNotFound && showConversationCalls === 0
})(), 'toast=' + textOf(document.querySelector('.dshc-round-locate-toast')) + ' notes=' + document.querySelectorAll('.dshc-round-locate-note').length)
saveShot('not-found-toast')
flowProbe.remove()
cleanOverlays()

// 7) 继续派发：同款纯图标按钮
const continueBtn = cardOf()?.querySelector('[data-action="continue"]')
const siblingBtn = cardOf()?.querySelector('[data-action="open-session"]')
check('继续派发：纯图标 .dshc-board-card-icon 按钮，无可见文字，含 SVG', continueBtn !== null && continueBtn !== undefined
  && continueBtn.classList.contains('dshc-board-card-icon')
  && continueBtn.textContent.trim() === ''
  && continueBtn.querySelector('svg') !== null)
check('继续派发：与相邻操作同 class / SVG viewBox / 尺寸 / 描边', (() => {
  const a = continueBtn?.querySelector('svg'); const b = siblingBtn?.querySelector('svg')
  return siblingBtn !== null && siblingBtn !== undefined && a !== null && b !== null
    && siblingBtn.classList.contains('dshc-board-card-icon')
    && a.getAttribute('viewBox') === b.getAttribute('viewBox')
    && a.getAttribute('width') === b.getAttribute('width')
    && a.getAttribute('height') === b.getAttribute('height')
    && a.getAttribute('stroke-width') === b.getAttribute('stroke-width')
    && a.getAttribute('stroke') === b.getAttribute('stroke')
})())
check('继续派发：aria-label / title / data-tip 写明第 6 轮，aria-expanded=false', (() => {
  return continueBtn?.getAttribute('aria-label')?.includes('继续派发') === true
    && continueBtn.getAttribute('aria-label').includes('第 6 轮')
    && continueBtn.getAttribute('title') === '继续派发 → 第 6 轮'
    && continueBtn.getAttribute('data-tip') === '继续派发 → 第 6 轮'
    && continueBtn.getAttribute('aria-expanded') === 'false'
})())
check('继续派发：tooltip CSS 含 hover / focus-visible', STYLES.includes('.dshc-board-card-icon[data-tip]:hover::after') && STYLES.includes('.dshc-board-card-icon[data-tip]:focus-visible::after'))

// 8) 点开 composer
await click(continueBtn)
check('点继续派发图标：卡内出现 composer，aria-expanded=true', cardOf()?.querySelector('[data-role="continue-composer"]') !== null
  && cardOf()?.querySelector('[data-action="continue"]')?.getAttribute('aria-expanded') === 'true'
  && cardOf()?.dataset.continueOpen === 'true')
const ta = () => cardOf()?.querySelector('[data-role="continue-input"]')
check('composer：textarea 自动聚焦、placeholder、maxLength=1000', document.activeElement === ta() && ta()?.maxLength === 1000
  && (ta()?.placeholder ?? '').includes('下一轮要做什么'), ta()?.placeholder ?? '')
cleanOverlays()
saveShot('composer')
check('composer：头写「继续派发 → 第 6 轮」，主按钮 = 通知指挥官继续派发，计数 0/1000', (() => {
  const head = textOf(cardOf()?.querySelector('.dshc-board-continue-head'))
  return head.includes('继续派发') && head.includes('→ 第 6 轮')
    && textOf(cardOf()?.querySelector('[data-action="continue-submit"]')) === '通知指挥官继续派发'
    && textOf(cardOf()?.querySelector('.dshc-board-continue-count')) === '0/1000'
})(), textOf(cardOf()?.querySelector('.dshc-board-continue-head')))

// 9) 空输入确认
await click(cardOf()?.querySelector('[data-action="continue-submit"]'))
check('空输入：不直接提交，先出「无批注」确认', continueCalls.length === 0
  && cardOf()?.querySelector('[data-kind="confirm-empty"]') !== null
  && cardOf()?.querySelector('[data-kind="confirm-empty"]')?.textContent.includes('没有填写批注')
  && cardOf()?.querySelector('[data-action="continue-confirm-empty"]') !== null)
check('空输入确认：主按钮变「确认继续派发」+ 返回修改', textOf(cardOf()?.querySelector('[data-action="continue-confirm-empty"]')) === '确认继续派发'
  && cardOf()?.querySelector('[data-action="continue-dismiss-confirm"]') !== null)
await click(cardOf()?.querySelector('[data-action="continue-dismiss-confirm"]'))
check('返回修改：确认说明消失，仍可编辑', cardOf()?.querySelector('[data-kind="confirm-empty"]') === null && ta() !== null)

// 10) 输入 + Shift+Enter 不提交 + 计数
await typeInto(ta(), '补一次真实云端联调')
check('输入：计数同步 9/1000', textOf(cardOf()?.querySelector('.dshc-board-continue-count')) === '9/1000', textOf(cardOf()?.querySelector('.dshc-board-continue-count')))
const preventedShift = await pressKey(ta(), 'Enter', { shiftKey: true })
check('Shift+Enter：不提交、composer 仍在', preventedShift === false && continueCalls.length === 0 && ta() !== null)

// 11) 取消保留草稿
await click(cardOf()?.querySelector('[data-action="continue-cancel"]'))
check('取消：收起 composer、不调用 continueTask、toast 说明草稿保留', cardOf()?.querySelector('[data-role="continue-composer"]') === null
  && continueCalls.length === 0 && textOf(document.querySelector('.dshc-gate-toast')).includes('草稿保留'))
await click(cardOf()?.querySelector('[data-action="continue"]'))
check('再次打开：草稿文本还在', ta()?.value === '补一次真实云端联调', ta()?.value ?? '')
await pressKey(ta(), 'Escape')
check('Esc：收起 composer、草稿保留', cardOf()?.querySelector('[data-role="continue-composer"]') === null && continueCalls.length === 0)
await click(cardOf()?.querySelector('[data-action="continue"]'))
check('Esc 后再次打开：草稿仍保留', ta()?.value === '补一次真实云端联调')

// 12) Enter 提交
await pressKey(ta(), 'Enter')
await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })
await flush()
check('Enter：提交调用 store.continueTask(taskId, 文本)', continueCalls.length === 1
  && continueCalls[0]?.taskId === 'task_rounds' && continueCalls[0]?.comment === '补一次真实云端联调', JSON.stringify(continueCalls))
check('提交成功：composer 收起、草稿清空、toast 说明等指挥官确认', cardOf()?.querySelector('[data-role="continue-composer"]') === null
  && textOf(document.querySelector('.dshc-gate-toast')).includes('第 6 轮') && textOf(document.querySelector('.dshc-gate-toast')).includes('等待指挥官确认'))

// 13) 空输入确认后提交无批注
await click(cardOf()?.querySelector('[data-action="continue"]'))
await click(cardOf()?.querySelector('[data-action="continue-submit"]'))
await click(cardOf()?.querySelector('[data-action="continue-confirm-empty"]'))
await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })
await flush()
check('空输入确认后：调用 continueTask，comment 为空', continueCalls.length === 2 && continueCalls[1]?.comment === undefined, JSON.stringify(continueCalls[1] ?? null))

// 14) 轮次推进（确认派发）→ 自动回当前最新轮
await click(cardOf()?.querySelector('[data-action="round-prev"]'))
check('推进前：正在看第 4 轮', cardOf()?.dataset.roundView === '4' && cardOf()?.dataset.viewingHistory === 'true')
const round6 = { round: 6, isCurrent: true, sessionId: 'sess-6', sessionTitle: '第六轮会话', sessionMode: 'attach', startedAt: at(13, 0), endedAt: at(13, 10), acceptanceTotal: 0, acceptanceEvidence: 0, hasReport: false }
const nextRounds = ROUNDS.map(row => ({ ...row, isCurrent: false })).concat([round6])
await notifyState({ tasks: [reviewTask({ round: 6, primarySessionId: 'sess-6', primarySessionTitle: '第六轮会话', roundStartedAt: at(13, 0), roundEndedAt: at(13, 10), conclusionTags: undefined, acceptanceCount: 0, rounds: nextRounds }), otherTask('task-running', 'running'), otherTask('task-done', 'done')] })
check('确认派发后：自动回当前最新轮 6，历史提示消失', cardOf()?.dataset.roundView === '6' && cardOf()?.dataset.currentRound === '6'
  && cardOf()?.dataset.viewingHistory === 'false' && cardOf()?.querySelector('[data-role="round-history-hint"]') === null,
  JSON.stringify({ view: cardOf()?.dataset.roundView, current: cardOf()?.dataset.currentRound }))
check('确认派发后：› 禁用、‹ 可点；标签 = 第 6 轮', cardOf()?.querySelector('[data-action="round-next"]')?.disabled === true
  && cardOf()?.querySelector('[data-action="round-prev"]')?.disabled === false
  && textOf(cardOf()?.querySelector('.dshc-round-label')) === '第 6 轮')

// 15) pendingContinue 状态：显示等待确认行；再点图标不重开输入框，toast 提示等待确认
await notifyState({ tasks: [reviewTask({ round: 6, pendingContinue: true, rounds: nextRounds }), otherTask('task-running', 'running'), otherTask('task-done', 'done')] })
check('pendingContinue：显示「已请求继续派发第 7 轮，等待指挥官确认」行', textOf(cardOf()?.querySelector('[data-role="continue-pending"]')).includes('第 7 轮'))
await click(cardOf()?.querySelector('[data-action="continue"]'))
check('等待确认中再点继续派发：不重开 composer，toast 提示等待确认', cardOf()?.querySelector('[data-role="continue-composer"]') === null
  && textOf(document.querySelector('.dshc-gate-toast')).includes('等待指挥官确认'))

check('全程布局状态一致（左右栏展开/宽度/可见性不变，未调用 layout 切换）', JSON.stringify(layoutState) === layoutSnapshot && showConversationCalls === 0, JSON.stringify({ calls: showConversationCalls, layoutState }))

const failed = checks.filter(item => !item.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
if (failed.length > 0) {
  for (const item of failed) console.log('FAIL', item.id, item.detail)
  process.exit(1)
}
process.exit(0)
