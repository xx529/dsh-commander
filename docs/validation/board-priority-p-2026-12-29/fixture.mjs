#!/usr/bin/env node
/**
 * 看板视觉提案：用当前真实 lib/client.js 渲染一组与用户截图同构的 6 卡 / 5 列数据。
 * 只导出静态 HTML，不修改任何生产文件；before 即当前真实 UI，after 由 shot.mjs 注入隔离提案样式/DOM。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fallbackTranslate } from '../../../packages/dsh-commander/src/client/locales.ts'
import { STYLES } from '../../../packages/dsh-commander/src/client/styles.ts'
import { WINDOW_STYLES } from '../../../packages/dsh-commander/src/client/window-styles.ts'

const here = dirname(fileURLToPath(import.meta.url))
const modules = process.env.DSH_COMMANDER_HARNESS_MODULES
  ?? resolve(here, '../../../packages/dsh-commander/tests/artifacts/harness-modules/node_modules')
const req = createRequire(resolve(modules, 'harness-anchor.cjs'))
const load = (name) => req(name)
const { JSDOM } = load('jsdom')
const clientPath = process.env.DSH_COMMANDER_CLIENT ?? resolve(here, '../../../packages/dsh-commander/lib/client.js')
const htmlOut = process.argv[2] ? resolve(process.argv[2]) : resolve(here, 'before.html')

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true })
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
const legacyPriority = process.env.DSH_COMMANDER_PRIORITY_LEGACY === '1'
const LEGACY_LABEL = { P0: 'Urgent', P1: 'High', P2: 'Normal', P3: 'Low' }
const t = (key, vars) => {
  if (!legacyPriority) return fallbackTranslate(key, vars)
  if (key === 'board.priority.low') return 'Low'
  if (key === 'board.priority.normal') return 'Normal'
  if (key === 'board.priority.high') return 'High'
  if (key === 'board.priority.urgent') return 'Urgent'
  if (key === 'board.card.priorityHint') return `优先级：${LEGACY_LABEL[vars?.priority] ?? vars?.priority}`
  return fallbackTranslate(key, vars)
}

const now = Date.now()
const dayAt = (hour, minute, second = 0) => {
  const date = new Date(now)
  date.setHours(hour, minute, second, 0)
  return date.getTime()
}
const at = (minutesAgo) => now - minutesAgo * 60_000
const ctx = (pct) => ({ pct, usedTokens: Math.round(128_000 * pct / 100), windowTokens: 128_000 })
const cap = (enabledCount, disabledCount, extra = {}) => ({ status: 'applied', enabledCount, disabledCount, ...extra })
const noCap = cap(0, 190, { reason: 'no_capability_selected' })

function task(id, status, extra = {}) {
  return {
    id, title: `任务 ${id}`, status, workspaceId: 'ws-commander', workspaceName: 'dsh-commander', priority: 'normal', round: 1,
    pendingContinue: false, primarySessionId: `sess-${id}`, primarySessionTitle: `会话 ${id}`,
    createdAt: dayAt(21, 30), statusEnteredAt: dayAt(21, 30), sessionCount: 1,
    acceptanceCount: 0, evidenceInsufficientCount: 0, lastActivityAt: dayAt(21, 30), updatedAt: dayAt(21, 30),
    capability: cap(2, 190),
    dependsOn: [], waitingFor: [], gatingWaitingFor: [], dependencyEdges: [], blockingDownstream: 0,
    ready: false, hasPendingDependents: false, pendingDispatch: false,
    ...extra,
  }
}

const bash = {
  callId: 'call-bash', name: 'bash', detail: '细分大目录占用定位', detailSource: 'description',
  startedAt: now - 24_000, endedAt: now - 700, durationMs: 23_300, status: 'done',
}
const runtime = {
  round: 1, startedAt: now - 186_000, endedAt: now, elapsedMs: 186_000, steps: 12,
  roundTokens: 414_000, contextPct: 4, contextUsedTokens: 5_120, contextWindowTokens: 128_000,
  sessionRunning: false, sessionLive: true, turnStateKnown: true,
  activity: {
    phase: 'tool', current: bash, recent: [bash], toolCalls: 12,
    lastEventAt: now - 700, turnStartedAt: now - 186_000, lastReplyAt: now - 28_000,
  },
}
const workTimeline = {
  planTitle: '检查本机磁盘空间现状', updatedAt: now - 2_000, progress: 0, status: 'active',
  parts: { done: 0, active: 0.08, pending: 0.92, blocked: 0 },
  stages: [
    { id: 'disk-1', title: '实读系统盘与 APFS 容量', status: 'active', progress: 0, weight: 1 },
    { id: 'disk-2', title: '定位大目录占用', status: 'pending', progress: 0, weight: 1 },
    { id: 'disk-3', title: '汇总可回收空间', status: 'pending', progress: 0, weight: 1 },
  ],
}
const reviewTags = [
  { text: '配置已收未启用', tone: 'warn' },
  { text: '无realtime连接', tone: 'risk' },
  { text: '缺VoiceApp链路', tone: 'warn' },
  { text: '配置仅内存', tone: 'warn' },
  { text: '网关日志无报错', tone: 'neutral' },
]
const reviewStart = dayAt(18, 54, 50)
const reviewEnd = dayAt(19, 6, 10)
const reviewRounds = [
  {
    round: 1, isCurrent: false, sessionId: 'sess-companion-r1', sessionTitle: '部署companion到robot并启动（首轮）', sessionMode: 'new',
    conclusionTags: [{ text: '首轮已确认部署脚本', tone: 'positive' }], startedAt: dayAt(18, 22, 0), endedAt: dayAt(18, 43, 0),
    acceptanceTotal: 3, acceptanceEvidence: 3, hasReport: true,
  },
  {
    round: 2, isCurrent: true, sessionId: 'sess-companion', sessionTitle: '部署companion到robot并启动', sessionMode: 'attach',
    conclusionTags: reviewTags, startedAt: reviewStart, endedAt: reviewEnd,
    acceptanceTotal: 5, acceptanceEvidence: 5, hasReport: true,
  },
]
const reviewId = 't-review'
const tasks = [
  task('t-dispatch', 'draft', {
    title: '验证指定工作区的任务派发', requirement: '指挥官派发验证', priority: 'low',
    workspaceId: 'ws-agent', workspaceName: 'agent-workspace', primarySessionId: undefined, primarySessionTitle: undefined,
    createdAt: dayAt(21, 40), statusEnteredAt: dayAt(21, 40), capability: undefined,
  }),
  task('t-no-workspace', 'proposed', {
    title: '验证待派发任务卡的显示', requirement: '看板卡片显示验证', priority: 'normal',
    workspaceId: undefined, workspaceName: undefined, primarySessionId: undefined, primarySessionTitle: undefined,
    createdAt: dayAt(21, 32), statusEnteredAt: dayAt(21, 32), capability: undefined,
  }),
  task('t-running', 'running', {
    title: '检查本机磁盘空间现状', requirement: '本机磁盘空间巡检', priority: 'normal',
    workspaceId: 'ws-agent', workspaceName: 'agent-workspace', primarySessionId: 'sess-disk', primarySessionTitle: '巡检本机磁盘空间现状',
    sessionContext: ctx(4), runtime, workTimeline, createdAt: dayAt(21, 37), statusEnteredAt: dayAt(21, 37), capability: cap(2, 188),
  }),
  task('t-blocked', 'blocked', {
    title: '验证任务派发后暂停进入受阻', requirement: '指挥官状态流转验证', priority: 'urgent',
    primarySessionId: 'sess-blocked', primarySessionTitle: '受阻状态测试任务（留窗）', sessionContext: ctx(3),
    createdAt: dayAt(21, 39), statusEnteredAt: dayAt(21, 39), capability: noCap,
  }),
  task(reviewId, 'review', {
    title: '上传companion-life-ui到robot并启动', requirement: 'companion-life-ui 机器人部署', priority: 'high',
    workspaceId: 'ws-companion', workspaceName: 'companion-life-ui', primarySessionId: 'sess-companion', primarySessionTitle: '部署companion到robot并启动',
    round: 2, roundStartedAt: reviewStart, roundEndedAt: reviewEnd, sessionContext: ctx(25),
    acceptanceCount: 5, evidenceInsufficientCount: 0, reportOutcome: 'delivered', conclusionTags: reviewTags, rounds: reviewRounds,
    createdAt: dayAt(18, 30), statusEnteredAt: reviewEnd, capability: cap(2, 185),
  }),
  task('t-done', 'done', {
    title: '验证任务派发后暂停进入受阻', requirement: '指挥官状态流转验证', priority: 'low',
    primarySessionId: 'sess-done', primarySessionTitle: '受阻状态测试任务', sessionContext: ctx(3),
    createdAt: dayAt(21, 38), statusEnteredAt: dayAt(21, 38), capability: noCap,
  }),
]

const state = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_commander', workspaceId: 'ws-commander', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: {},
  workspaces: [
    { id: 'ws-agent', name: 'agent-workspace', path: '/tmp/agent', allowed: true, summary: '', policy: 'inherit' },
    { id: 'ws-commander', name: 'dsh-commander', path: '/tmp/a', allowed: true, summary: '', policy: 'inherit' },
    { id: 'ws-companion', name: 'companion-life-ui', path: '/tmp/companion', allowed: true, summary: '', policy: 'inherit' },
  ],
  tasks, workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
  boardRead: { [reviewId]: { lastSeenAt: reviewEnd + 60_000, reviewRound: 2, reviewEnteredAt: reviewEnd } },
}
const listeners = new Set()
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
  getTaskDetail: () => new Promise(() => {}),
  clearNotice() {}, setEntryPosition() {}, saveEntryPos: async () => {},
}
const style = document.createElement('style')
style.textContent = `${WINDOW_STYLES}\n${STYLES}\nhtml, body { margin: 0; height: 100%; }\n#root { height: 100vh; }\n`
document.head.appendChild(style)
const container = document.getElementById('root')
const root = createRoot(container)
const foreignSnapshot = { available: true, owner: true, cards: [] }
const fakeForeignSessions = { getSnapshot: () => foreignSnapshot, subscribe: () => () => {}, dismiss() {}, markRead: async () => {}, refresh() {}, dispose() {} }
await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t, foreignSessions: fakeForeignSessions })) })
await act(async () => { await Promise.resolve(); await Promise.resolve() })

const cards = [...container.querySelectorAll('.dshc-board-card')]
if (cards.length !== 6) throw new Error(`expected 6 cards, got ${cards.length}`)
writeFileSync(htmlOut, '<!doctype html>\n' + document.documentElement.outerHTML)
console.log(`wrote ${htmlOut} (${cards.length} cards)`)
for (const card of cards) {
  console.log(card.dataset.taskId, card.dataset.status, '|', card.querySelector('.dshc-board-card-title')?.textContent, '|', card.querySelector('.dshc-board-card-when')?.textContent)
}
process.exit(0)
