#!/usr/bin/env node
/**
 * 任务卡密度统一 · 第 2 轮设计基线夹具（已发布 v0.5.41，只读快照）。
 *
 * 用当前真实 lib/client.js + 真实 STYLES/WINDOW_STYLES 渲染 8 卡 / 5 列看板，输出静态 HTML。
 * 不修改任何生产文件；不触发构建。
 *
 * 用法：
 *   DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
 *   DSH_DENSITY=detailed|compact node fixture.mjs <out.html>
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// 设计基线 = 已发布 v0.5.41（tag v0.5.41 + 已安装的 release lib/client.js，SHA abba85c2…）。
// 不读当前工作树 src/lib（有 v0.5.42 WIP 在并发改看板头部）。
const BASELINE = process.env.DSH_DESIGN_BASELINE ?? '/tmp/dshc-design-baseline-v0.5.41'
const baselineClient = join(BASELINE, 'packages/dsh-commander/src/client')
const { fallbackTranslate } = await import(pathToFileURL(join(baselineClient, 'locales.ts')).href)
const { WINDOW_STYLES } = await import(pathToFileURL(join(baselineClient, 'window-styles.ts')).href)

const here = dirname(fileURLToPath(import.meta.url))
const modules = process.env.DSH_COMMANDER_HARNESS_MODULES ?? '/tmp/dshc-harness-modules/node_modules'
const req = createRequire(resolve(modules, 'harness-anchor.cjs'))
const load = (name) => req(name)
const { JSDOM } = load('jsdom')
const clientPath = process.env.DSH_COMMANDER_CLIENT ?? join(BASELINE, 'packages/dsh-commander/lib/client.js')
const htmlOut = process.argv[2] ? resolve(process.argv[2]) : resolve(here, '../evidence/before-detailed.html')
const density = process.env.DSH_DENSITY === 'compact' ? 'compact' : 'detailed'

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true })
const { window } = dom
globalThis.window = window
globalThis.document = window.document
for (const key of ['Node', 'Element', 'HTMLElement', 'HTMLTextAreaElement', 'HTMLInputElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'CompositionEvent', 'CustomEvent', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'FocusEvent']) {
  if (window[key] !== undefined) globalThis[key] = window[key]
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
window.localStorage.clear()
if (density === 'compact') window.localStorage.setItem('dshc:board-density:v1', 'compact')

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

// 固定时间锚点：所有“今天 HH:MM”文案可复现。
const now = Date.parse('2026-12-29T21:45:00+08:00')
Date.now = () => now
const dayAt = (hour, minute, second = 0) => new Date(2026, 11, 29, hour, minute, second).getTime()
const ctx = (pct) => ({ pct, usedTokens: Math.round(128_000 * pct / 100), windowTokens: 128_000 })
const cap = (enabledCount, disabledCount, extra = {}) => ({ status: 'applied', enabledCount, disabledCount, ...extra })

function task(id, status, extra = {}) {
  return {
    id, title: `任务 ${id}`, status, workspaceId: 'ws-commander', workspaceName: 'dsh-commander', priority: 'normal', round: 1,
    pendingContinue: false, primarySessionTitle: `会话 ${id}`,
    createdAt: dayAt(21, 30), statusEnteredAt: dayAt(21, 30), sessionCount: 1,
    acceptanceCount: 0, evidenceInsufficientCount: 0, lastActivityAt: dayAt(21, 30), updatedAt: dayAt(21, 30),
    capability: cap(2, 188),
    dependsOn: [], waitingFor: [], gatingWaitingFor: [], dependencyEdges: [], blockingDownstream: 0,
    ready: false, hasPendingDependents: false, pendingDispatch: false,
    ...extra,
  }
}

const bash = {
  callId: 'call-bash', name: 'bash', detail: '核对任务卡顶行与页脚的间距', detailSource: 'description',
  startedAt: now - 24_000, endedAt: now - 700, durationMs: 23_300, status: 'done',
}
const runtime = {
  round: 1, startedAt: now - 2_015_000, endedAt: now, elapsedMs: 2_015_000, steps: 132,
  roundTokens: 19_300_000, roundTokensTotal: 19_300_000, roundTokensComplete: true, roundTokensSubagents: 0, roundTokensMissing: 0,
  contextPct: 25, contextUsedTokens: 32_000, contextWindowTokens: 128_000,
  sessionRunning: false, sessionLive: true, turnStateKnown: true,
  activity: {
    phase: 'tool', current: bash, recent: [bash], toolCalls: 132,
    lastEventAt: now - 700, turnStartedAt: now - 2_015_000, lastReplyAt: now - 28_000,
  },
}
const workTimeline = {
  planTitle: '任务卡密度统一设计', updatedAt: now - 2_000, progress: 0.42, status: 'active',
  parts: { done: 0.42, active: 0.25, pending: 0.3, blocked: 0.03 },
  stages: [
    { id: 'tc-1', title: '实读详细与紧凑两种任务卡', status: 'done', progress: 1, weight: 1 },
    { id: 'tc-2', title: '对照状态与按钮锚点', status: 'active', progress: 0, weight: 1 },
    { id: 'tc-3', title: '输出设计效果图与设计说明', status: 'pending', progress: 0, weight: 1 },
  ],
}

const reviewTags1 = [
  { text: '新增上下文阈值条件', tone: 'positive' },
  { text: '设置页可配置即生效', tone: 'positive' },
  { text: '多条件共存只换一次', tone: 'neutral' },
  { text: '阈值改走 contextPressure', tone: 'warn' },
]
const review1Start = dayAt(20, 42, 0)
const review1End = dayAt(20, 59, 0)
const review1Rounds = [
  {
    round: 1, isCurrent: false, sessionId: 'sess-rotate-r1', sessionTitle: '自动轮换会话（首轮）', sessionMode: 'new',
    conclusionTags: [{ text: '确认现有换任流程', tone: 'positive' }], startedAt: dayAt(19, 58, 0), endedAt: dayAt(20, 21, 0),
    acceptanceTotal: 2, acceptanceEvidence: 2, hasReport: true,
  },
  {
    round: 2, isCurrent: true, sessionId: 'sess-rotate', sessionTitle: '自动轮换会话', sessionMode: 'attach',
    conclusionTags: reviewTags1, startedAt: review1Start, endedAt: review1End,
    acceptanceTotal: 4, acceptanceEvidence: 4, hasReport: true,
  },
]
const review2Start = dayAt(20, 26, 0)
const review2End = dayAt(20, 34, 0)
const review2Rounds = [
  {
    round: 1, isCurrent: true, sessionId: 'sess-round-label', sessionTitle: '任务卡轮次标签', sessionMode: 'new',
    conclusionTags: [{ text: '第 1 轮标签已显示', tone: 'positive' }], startedAt: review2Start, endedAt: review2End,
    acceptanceTotal: 2, acceptanceEvidence: 2, hasReport: true,
  },
]

const tasks = [
  task('t-proposed-1', 'proposed', {
    title: '拆分 Qwen 流式转写灰度准入清单', requirement: 'Qwen 流式转写灰度', priority: 'high',
    workspaceId: 'ws-voice', workspaceName: 'voice-gateway',
    createdAt: dayAt(21, 32), statusEnteredAt: dayAt(21, 32),
    capability: cap(0, 0, { reason: 'no_capability_selected' }),
  }),
  task('t-proposed-2', 'proposed', {
    title: '补齐任务卡密度的窄列与明暗视觉基线', requirement: '任务卡密度统一', priority: 'normal',
    workspaceId: 'ws-commander', workspaceName: 'dsh-commander', pendingDispatch: true,
    createdAt: dayAt(21, 28), statusEnteredAt: dayAt(21, 28),
    capability: cap(0, 0, { reason: 'no_capability_selected' }),
  }),
  task('t-running', 'running', {
    title: '修正任务卡本轮 token 为会话及子代理合计', requirement: '任务卡运行中信息布局', priority: 'normal',
    workspaceId: 'ws-commander', workspaceName: 'dsh-commander',
    primarySessionId: 'sess-tokens', primarySessionTitle: '本轮 token 合计会话与子代理',
    roundStartedAt: now - 2_015_000, sessionContext: ctx(25), runtime, workTimeline,
    createdAt: dayAt(20, 50), statusEnteredAt: dayAt(20, 50), capability: cap(2, 188),
  }),
  task('t-queued', 'queued', {
    title: '排队中：补齐任务卡密度的暗色与窄列验收', requirement: '任务卡密度统一', priority: 'low',
    workspaceId: 'ws-commander', workspaceName: 'dsh-commander',
    primarySessionId: 'sess-queued', primarySessionTitle: '任务卡密度验收', sessionContext: ctx(12),
    createdAt: dayAt(21, 36), statusEnteredAt: dayAt(21, 36), capability: cap(0, 190, { reason: 'no_capability_selected' }),
  }),
  task('t-blocked', 'blocked', {
    title: '验证任务派发后暂停进入受阻', requirement: '指挥官状态流转验证', priority: 'low',
    workspaceId: 'ws-companion', workspaceName: 'companion-life-ui',
    primarySessionId: 'sess-blocked', primarySessionTitle: '受阻状态测试任务（留窗）', sessionContext: ctx(3),
    roundStartedAt: dayAt(21, 15), block: { reason: '等待用户确认后续派发' },
    createdAt: dayAt(21, 12), statusEnteredAt: dayAt(21, 15),
    capability: cap(0, 190, { reason: 'no_capability_selected' }),
  }),
  task('t-review-1', 'review', {
    title: '增加按上下文用量自动轮换会话功能', requirement: '自动轮换会话', priority: 'high',
    workspaceId: 'ws-commander', workspaceName: 'dsh-commander',
    primarySessionId: 'sess-rotate', primarySessionTitle: '自动轮换会话', round: 2,
    roundStartedAt: review1Start, roundEndedAt: review1End, sessionContext: ctx(61),
    acceptanceCount: 4, evidenceInsufficientCount: 0, reportOutcome: 'delivered',
    conclusionTags: reviewTags1, rounds: review1Rounds,
    createdAt: dayAt(19, 30), statusEnteredAt: review1End, capability: cap(2, 188),
  }),
  task('t-review-2', 'review', {
    title: '修复任务卡第 1 轮不显示轮次标签', requirement: '任务卡轮次标签', priority: 'normal',
    workspaceId: 'ws-commander', workspaceName: 'dsh-commander',
    primarySessionId: 'sess-round-label', primarySessionTitle: '任务卡轮次标签', round: 1,
    roundStartedAt: review2Start, roundEndedAt: review2End, sessionContext: ctx(26),
    acceptanceCount: 2, evidenceInsufficientCount: 0, reportOutcome: 'delivered',
    // 第 2 轮新增样例：待验收 + 待报状态 chip（reportPending 定义即显示）。
    reportPending: { since: review2End, sessionId: 'sess-round-label' },
    conclusionTags: review2Rounds[0].conclusionTags, rounds: review2Rounds,
    createdAt: dayAt(19, 50), statusEnteredAt: review2End, capability: cap(2, 188),
  }),
  task('t-done-1', 'done', {
    title: '调研 dsh-commander 跨实例的 Agent 发现', requirement: '跨实例 Agent 发现', priority: 'normal',
    workspaceId: 'ws-research', workspaceName: 'Research',
    primarySessionId: 'sess-research', primarySessionTitle: '跨实例 Agent 发现', sessionContext: ctx(26),
    acceptanceCount: 1, reportOutcome: 'delivered',
    createdAt: dayAt(17, 40), statusEnteredAt: dayAt(18, 5),
    capability: cap(0, 0, { reason: 'no_capability_selected' }),
  }),
]

const state = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_commander', workspaceId: 'ws-commander', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: {},
  workspaces: [
    { id: 'ws-commander', name: 'dsh-commander', path: '/tmp/a', allowed: true, summary: '', policy: 'inherit' },
    { id: 'ws-voice', name: 'voice-gateway', path: '/tmp/voice', allowed: true, summary: '', policy: 'inherit' },
    { id: 'ws-companion', name: 'companion-life-ui', path: '/tmp/companion', allowed: true, summary: '', policy: 'inherit' },
    { id: 'ws-research', name: 'Research', path: '/tmp/research', allowed: true, summary: '', policy: 'inherit' },
  ],
  tasks, workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
  // t-review-1 没有 boardRead 记录 → 未读；t-review-2 已读。
  boardRead: {
    't-review-2': { lastSeenAt: review2End + 60_000, reviewRound: 1, reviewEnteredAt: review2End },
  },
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
style.textContent = `${WINDOW_STYLES}\nhtml, body { margin: 0; height: 100%; }\n#root { height: 100vh; }\n`
document.head.appendChild(style)
const container = document.getElementById('root')
const root = createRoot(container)
const foreignSnapshot = { available: true, owner: true, cards: [] }
const fakeForeignSessions = { getSnapshot: () => foreignSnapshot, subscribe: () => () => {}, dismiss() {}, markRead: async () => {}, refresh() {}, dispose() {} }
await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t, foreignSessions: fakeForeignSessions })) })
await act(async () => { await Promise.resolve(); await Promise.resolve() })

const cards = [...container.querySelectorAll('.dshc-board-card')]
if (cards.length !== 8) throw new Error(`expected 8 cards, got ${cards.length}`)
writeFileSync(htmlOut, '<!doctype html>\n' + document.documentElement.outerHTML)
console.log(`wrote ${htmlOut} (${cards.length} cards, density=${density})`)
for (const card of cards) {
  console.log(card.dataset.taskId, card.dataset.status, card.dataset.density, '|', card.querySelector('.dshc-board-card-title')?.textContent)
}
process.exit(0)
