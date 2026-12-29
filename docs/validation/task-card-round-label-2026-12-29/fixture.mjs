#!/usr/bin/env node
/**
 * 任务卡第 1 轮轮次标签（v0.5.38）Chrome 几何验证夹具。
 *
 * 基于 v0.5.36 同款真实 `lib/client.js` jsdom 渲染夹具，改造成覆盖用户截图场景：
 *   - running：round=1（截图中间卡「实现会话自动继续与重复派发冲突治理方案B」）、
 *     round=2、round=3（「调研dsh-commander跨实例的Agent协议与架构」/「迁移Qwen Realtime到C++并改接测试页面」）
 *   - running + awaitingAutoContinue（恢复中，round=1）
 *   - draft/proposed/queued/blocked/done 的 round=1
 *   - review：round=1 round-switch、round=2 round-switch、无 rounds 的旧记录 round=1
 *   - 无 round 字段的 queued 卡（应继续隐藏，不显示「第 — 轮」）
 *   - blocked round=1 带 noCapability（footer 同时有轮次 + 能力计数）
 *
 * 用法：
 *   DSH_COMMANDER_HARNESS_MODULES=<node_modules> node fixture.mjs <out.html>
 * 环境变量：
 *   DSH_COMMANDER_CLIENT           覆盖 client.js 路径（默认本仓库 lib/client.js）
 *   DSH_COMMANDER_FIXTURE_DENSITY  detailed（默认）| compact
 *   DSH_COMMANDER_FIXTURE_NOW      固定时间戳（毫秒），保证 before/after 文本逐字一致
 *
 * 只读：不连 Host、不发请求；只写 <out.html>。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fallbackTranslate } from '../../../packages/dsh-commander/src/client/locales.ts'
import { WINDOW_STYLES } from '../../../packages/dsh-commander/src/client/window-styles.ts'

const here = dirname(fileURLToPath(import.meta.url))
const modules = process.env.DSH_COMMANDER_HARNESS_MODULES
  ?? '/tmp/dshc-harness-modules/node_modules'
const req = createRequire(resolve(modules, 'harness-anchor.cjs'))
const load = (name) => req(name)
const { JSDOM } = load('jsdom')
const clientPath = process.env.DSH_COMMANDER_CLIENT ?? resolve(here, '../../../packages/dsh-commander/lib/client.js')
const htmlOut = process.argv[2] ? resolve(process.argv[2]) : resolve(here, 'fixture.html')
const density = process.env.DSH_COMMANDER_FIXTURE_DENSITY === 'compact' ? 'compact' : 'detailed'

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
const t = (key, vars) => fallbackTranslate(key, vars)

const fixedNow = process.env.DSH_COMMANDER_FIXTURE_NOW
const now = fixedNow !== undefined && fixedNow !== '' ? Number(fixedNow) : Date.parse('2026-12-29T16:45:00+08:00')
// 固定「今天」：client 的 formatBoardTime 使用 Date.now() 判断今日。
Date.now = () => now
const dayAt = (hour, minute, second = 0) => {
  const date = new Date(now)
  date.setHours(hour, minute, second, 0)
  return date.getTime()
}
const ctx = (pct) => ({ pct, usedTokens: Math.round(128_000 * pct / 100), windowTokens: 128_000 })
const cap = (enabledCount, disabledCount, extra = {}) => ({ status: 'applied', enabledCount, disabledCount, ...extra })
const noCap = cap(0, 190, { reason: 'no_capability_selected' })

function task(id, status, extra = {}) {
  return {
    id, title: `任务 ${id}`, status, workspaceId: 'dsh-commander', workspaceName: 'dsh-commander', priority: 'normal', round: 1,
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
  round: 2, startedAt: now - 1_385_000, endedAt: now, elapsedMs: 1_385_000, steps: 90,
  roundTokens: 15_800_000, contextPct: 25, contextUsedTokens: 32_000, contextWindowTokens: 128_000,
  sessionRunning: false, sessionLive: true, turnStateKnown: true,
  activity: {
    phase: 'tool', current: bash, recent: [bash], toolCalls: 90,
    lastEventAt: now - 700, turnStartedAt: now - 1_385_000, lastReplyAt: now - 28_000,
  },
}
const workTimeline = {
  planTitle: '基线取证与旧 Qwen 能力盘点', updatedAt: now - 2_000, progress: 0, status: 'active',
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
const yesterdayAt = (hour, minute) => dayAt(hour, minute) - 24 * 60 * 60 * 1000
const reviewStart = dayAt(14, 54)
const reviewEnd = dayAt(15, 6)
const reviewRounds = [
  {
    round: 1, isCurrent: false, sessionId: 'sess-companion-r1', sessionTitle: '部署companion到robot并启动（首轮）', sessionMode: 'new',
    conclusionTags: [{ text: '首轮已确认部署脚本', tone: 'positive' }], startedAt: dayAt(13, 20), endedAt: dayAt(13, 42),
    acceptanceTotal: 3, acceptanceEvidence: 3, hasReport: true,
  },
  {
    round: 2, isCurrent: true, sessionId: 'sess-companion', sessionTitle: '部署companion到robot并启动', sessionMode: 'attach',
    conclusionTags: reviewTags, startedAt: reviewStart, endedAt: reviewEnd,
    acceptanceTotal: 5, acceptanceEvidence: 5, hasReport: true,
  },
]
const reviewRoundOne = [
  {
    round: 1, isCurrent: true, sessionId: 'sess-review-r1', sessionTitle: '首轮待验收会话', sessionMode: 'new',
    conclusionTags: [{ text: '首轮待验收', tone: 'positive' }], startedAt: dayAt(13, 10), endedAt: dayAt(13, 30),
    acceptanceTotal: 2, acceptanceEvidence: 2, hasReport: true,
  },
]
const runtimeFor = round => ({ ...runtime, round })
const reviewId = 't-review'
// workspaceId 与显示名必须不同（readableWorkspaceName 会把 name===id 当不可读），
// 且下列 id 的 FNV 首选色槽分别为 3/7/6/10（紫/橙/青/靛），与截图配色一致。
const purple = { workspaceId: 'workspace-companion-life-ui', workspaceName: 'companion-life-ui' }
const orange = { workspaceId: 'ws-commander-2', workspaceName: 'dsh-commander' }
const cyan = { workspaceId: 'ws-gateway-9', workspaceName: 'voice-gateway' }
const indigo = { workspaceId: 'ws-agent-22', workspaceName: 'agent-workspace' }
const tasks = [
  task('t-draft', 'draft', {
    title: '整理 companion-life-ui 部署检查单', requirement: 'companion-life-ui 机器人部署', priority: 'low',
    ...cyan, primarySessionId: 'sess-draft', primarySessionTitle: '部署检查单会话', sessionContext: ctx(35),
    sessionMembers: { subagents: 12, teammates: 9 },
    round: 1, createdAt: dayAt(10, 15), statusEnteredAt: dayAt(10, 15), capability: undefined,
  }),
  task('t-proposed', 'proposed', {
    title: '待派发的看板视觉回归任务', requirement: '看板卡片显示验证', priority: 'normal',
    ...orange, primarySessionId: 'sess-proposed', primarySessionTitle: '待派发视觉回归会话', sessionContext: ctx(12),
    sessionMembers: { subagents: 1, teammates: 0 },
    round: 1, createdAt: yesterdayAt(19, 28), statusEnteredAt: yesterdayAt(19, 28), capability: undefined,
  }),
  task('t-queued', 'queued', {
    title: '排队中的磁盘空间巡检', requirement: '本机磁盘空间巡检', priority: 'normal',
    ...indigo, primarySessionId: 'sess-disk-queued', primarySessionTitle: '巡检本机磁盘空间现状',
    sessionContext: ctx(4), sessionMembers: { subagents: 2, teammates: 2 },
    round: 1, roundStartedAt: dayAt(13, 5),
    createdAt: dayAt(11, 20), statusEnteredAt: dayAt(11, 20), capability: cap(2, 188),
  }),
  task('t-run-research', 'running', {
    title: '调研dsh-commander跨实例的Agent协议与架构', requirement: '跨实例 Agent 协议', priority: 'high',
    ...indigo, primarySessionId: 'sess-research', primarySessionTitle: '调研跨实例 Agent 协议',
    sessionContext: ctx(41), sessionMembers: { subagents: 2, teammates: 0 }, runtime: runtimeFor(3),
    round: 3, roundStartedAt: dayAt(14, 20), createdAt: dayAt(9, 15), statusEnteredAt: dayAt(9, 15), capability: cap(2, 188),
  }),
  task('t-run-conflict', 'running', {
    title: '实现会话自动继续与重复派发冲突治理方案B', requirement: '自动继续冲突治理', priority: 'high',
    ...orange, primarySessionId: 'sess-conflict', primarySessionTitle: '自动继续冲突治理会话',
    sessionContext: ctx(27), sessionMembers: { subagents: 1, teammates: 0 }, runtime: runtimeFor(1), workTimeline,
    round: 1, roundStartedAt: dayAt(14, 42), createdAt: dayAt(14, 42), statusEnteredAt: dayAt(14, 42), capability: cap(2, 188),
  }),
  task('t-run-qwen', 'running', {
    title: '迁移Qwen Realtime到C++并改接测试页面', requirement: 'Qwen Realtime C++ 迁移', priority: 'high',
    ...indigo, primarySessionId: 'sess-qwen', primarySessionTitle: 'Qwen Realtime 迁 C++ 并实测',
    sessionContext: ctx(25), sessionMembers: { subagents: 6, teammates: 6 }, runtime: runtimeFor(3),
    round: 3, roundStartedAt: dayAt(14, 5), createdAt: dayAt(9, 15), statusEnteredAt: dayAt(9, 15), capability: cap(2, 188),
  }),
  task('t-run-r2', 'running', {
    title: '第 2 轮运行卡对照', requirement: '轮次标签一致性', priority: 'normal',
    ...cyan, primarySessionId: 'sess-r2', primarySessionTitle: '第 2 轮运行会话',
    sessionContext: ctx(18), sessionMembers: { subagents: 0, teammates: 0 }, runtime: runtimeFor(2),
    round: 2, roundStartedAt: dayAt(13, 55), createdAt: dayAt(11, 0), statusEnteredAt: dayAt(11, 0), capability: cap(2, 188),
  }),
  task('t-recovering', 'running', {
    title: '恢复中：同轮自动继续等待', requirement: '自动继续冲突治理', priority: 'high',
    ...orange, primarySessionId: 'sess-recovering', primarySessionTitle: '恢复中会话',
    sessionContext: ctx(30), sessionMembers: { subagents: 0, teammates: 0 }, runtime: runtimeFor(1),
    round: 1, roundStartedAt: dayAt(14, 10), createdAt: dayAt(14, 10), statusEnteredAt: dayAt(14, 10),
    awaitingAutoContinue: { since: now - 5_000, sessionId: 'sess-recovering', turn: 1, reason: 'error' },
    capability: cap(2, 188),
  }),
  task('t-blocked', 'blocked', {
    title: '验证任务派发后暂停进入受阻', requirement: '指挥官状态流转验证', priority: 'urgent',
    ...orange, primarySessionId: 'sess-blocked', primarySessionTitle: '受阻状态测试任务（留窗）', sessionContext: ctx(3),
    sessionMembers: { subagents: 3, teammates: 0 },
    round: 1, roundStartedAt: dayAt(13, 30),
    createdAt: dayAt(11, 20), statusEnteredAt: dayAt(11, 20), capability: noCap,
  }),
  task(reviewId, 'review', {
    title: '上传companion-life-ui到robot并启动', requirement: 'companion-life-ui 机器人部署', priority: 'high',
    ...purple, primarySessionId: 'sess-companion', primarySessionTitle: '部署companion到robot并启动',
    round: 2, roundStartedAt: reviewStart, roundEndedAt: reviewEnd, sessionContext: ctx(25),
    sessionMembers: { subagents: 14, teammates: 14 },
    acceptanceCount: 5, evidenceInsufficientCount: 0, reportOutcome: 'delivered', conclusionTags: reviewTags, rounds: reviewRounds,
    createdAt: yesterdayAt(18, 30), statusEnteredAt: reviewEnd, capability: cap(2, 185),
  }),
  task('t-review-switch-r1', 'review', {
    title: '待验收：第 1 轮 round-switch 卡片', requirement: '轮次标签一致性', priority: 'normal',
    ...cyan, primarySessionId: 'sess-review-switch-r1', primarySessionTitle: '首轮待验收会话',
    round: 1, roundStartedAt: dayAt(13, 10), roundEndedAt: dayAt(13, 30), sessionContext: ctx(12),
    sessionMembers: { subagents: 4, teammates: 4 },
    acceptanceCount: 2, evidenceInsufficientCount: 0, reportOutcome: 'delivered', rounds: reviewRoundOne,
    createdAt: dayAt(12, 40), statusEnteredAt: dayAt(13, 30), capability: noCap,
  }),
  task('t-done', 'done', {
    title: '验证任务派发后暂停进入受阻', requirement: '指挥官状态流转验证', priority: 'low',
    ...purple, primarySessionId: 'sess-done', primarySessionTitle: '受阻状态测试任务', sessionContext: ctx(3),
    sessionMembers: { subagents: 0, teammates: 0 },
    round: 1, roundStartedAt: dayAt(12, 0), roundEndedAt: dayAt(12, 30),
    createdAt: yesterdayAt(17, 30), statusEnteredAt: yesterdayAt(17, 30), capability: noCap,
  }),
  task('t-review-legacy', 'review', {
    title: '旧 Host 缺轮次起止的待验收卡', requirement: '看板卡片显示验证', priority: 'normal',
    ...orange, primarySessionId: 'sess-review-legacy', primarySessionTitle: '旧 Host 待验收会话', sessionContext: ctx(8),
    round: 1, roundStartedAt: undefined, roundEndedAt: undefined,
    createdAt: yesterdayAt(19, 28), statusEnteredAt: yesterdayAt(19, 28), capability: noCap,
  }),
  task('t-no-round', 'queued', {
    title: '无轮次字段的队列卡（应继续隐藏）', requirement: '轮次标签一致性', priority: 'normal',
    ...indigo, primarySessionId: 'sess-no-round', primarySessionTitle: '无轮次队列会话',
    sessionContext: ctx(2), sessionMembers: { subagents: 0, teammates: 0 },
    round: undefined, roundStartedAt: undefined, createdAt: dayAt(10, 30), statusEnteredAt: dayAt(10, 30), capability: undefined,
  }),
]

const state = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_commander', workspaceId: 'ws-commander-2', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: {},
  workspaces: [
    { id: 'ws-agent-22', name: 'agent-workspace', path: '/tmp/agent', allowed: true, summary: '', policy: 'inherit' },
    { id: 'ws-commander-2', name: 'dsh-commander', path: '/tmp/a', allowed: true, summary: '', policy: 'inherit' },
    { id: 'workspace-companion-life-ui', name: 'companion-life-ui', path: '/tmp/companion', allowed: true, summary: '', policy: 'inherit' },
    { id: 'ws-gateway-9', name: 'voice-gateway', path: '/tmp/gateway', allowed: true, summary: '', policy: 'inherit' },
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
// 只注入宿主主题 token（WINDOW_STYLES）与页面基础规则；卡片/看板 CSS 由 bundle 自己渲染的 <style> 提供。
const style = document.createElement('style')
style.textContent = `${WINDOW_STYLES}\nhtml, body { margin: 0; height: 100%; }\n#root { height: 100vh; }\n`
document.head.appendChild(style)
const container = document.getElementById('root')
const root = createRoot(container)
const foreignSnapshot = { available: true, owner: true, cards: [] }
const fakeForeignSessions = { getSnapshot: () => foreignSnapshot, subscribe: () => () => {}, dismiss() {}, markRead: async () => {}, refresh() {}, dispose() {} }
await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t, foreignSessions: fakeForeignSessions })) })
await act(async () => { await Promise.resolve(); await Promise.resolve() })
if (density === 'compact') {
  const compactBtn = container.querySelector('.dshc-board-density-option[data-density="compact"]')
  if (compactBtn === null) throw new Error('compact density button not found')
  await act(async () => { compactBtn.click() })
  await act(async () => {})
}

const cards = [...container.querySelectorAll('.dshc-board-card')]
if (cards.length !== 14) throw new Error(`expected 14 cards, got ${cards.length}`)
const railRuleInBundleStyle = [...container.querySelectorAll('style')].some(el => (el.textContent ?? '').includes('.dshc-board-card::before'))
if (!railRuleInBundleStyle) throw new Error('bundle-rendered <style> does not contain the rail CSS')
writeFileSync(htmlOut, '<!doctype html>\n' + document.documentElement.outerHTML)
console.log(`wrote ${htmlOut} (${cards.length} cards, density=${density}, client=${clientPath})`)
for (const card of cards) {
  console.log(card.dataset.taskId, card.dataset.status, 'tone=' + String(card.dataset.workspaceTone), 'density=' + String(card.dataset.density), '|', card.querySelector('.dshc-board-card-title')?.textContent)
}
process.exit(0)
