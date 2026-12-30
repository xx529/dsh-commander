#!/usr/bin/env node
/**
 * 设计预览夹具：用当前生产 `lib/client.js` + 真实 BoardPage 渲染 5 张卡，
 * 再交给 preview-tooltip.js 叠加「预览专用」浮窗。只写本目录的 preview.html，
 * 不连 Host、不改生产源码。数值来源见同目录 README.md。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fallbackTranslate } from '../../../../packages/dsh-commander/src/client/locales.ts'
import { WINDOW_STYLES } from '../../../../packages/dsh-commander/src/client/window-styles.ts'

const here = dirname(fileURLToPath(import.meta.url))
const modules = process.env.DSH_COMMANDER_HARNESS_MODULES ?? '/tmp/dshc-harness-modules/node_modules'
const clientPath = process.env.DSH_COMMANDER_CLIENT ?? resolve(here, '../../../../packages/dsh-commander/lib/client.js')
const variant = process.env.DSH_PREVIEW_VARIANT === 'running' ? 'running' : 'review'
const htmlOut = resolve(here, variant === 'running' ? 'preview-running.html' : 'preview.html')
const req = createRequire(resolve(modules, 'harness-anchor.cjs'))
const load = name => req(name)
const { JSDOM } = load('jsdom')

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

// 固定预览时间，避免截图因运行时长/今日标签变化。
const now = Date.parse('2026-12-30T16:45:00+08:00')
Date.now = () => now
const dayAt = (hour, minute, second = 0) => {
  const date = new Date(now)
  date.setHours(hour, minute, second, 0)
  return date.getTime()
}
const yesterdayAt = (hour, minute) => dayAt(hour, minute) - 24 * 60 * 60 * 1000
const ctx = pct => ({ pct, usedTokens: Math.round(128_000 * pct / 100), windowTokens: 128_000 })
const cap = (enabledCount, disabledCount, extra = {}) => ({ status: 'applied', enabledCount, disabledCount, ...extra })
const noCap = cap(0, 190, { reason: 'no_capability_selected' })

function task(id, status, extra = {}) {
  return {
    id, title: `任务 ${id}`, status, workspaceId: 'commander', workspaceName: 'dsh-commander', priority: 'normal', round: 1,
    pendingContinue: false, primarySessionId: `sess-${id}`, primarySessionTitle: `会话 ${id}`,
    createdAt: dayAt(9, 15), statusEnteredAt: dayAt(9, 15), sessionCount: 1,
    acceptanceCount: 0, evidenceInsufficientCount: 0, lastActivityAt: dayAt(9, 15), updatedAt: dayAt(9, 15),
    capability: undefined,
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
  round: 3, startedAt: now - 1_385_000, endedAt: now, elapsedMs: 1_385_000, steps: 90,
  roundTokens: 15_800_000, contextPct: 25, contextUsedTokens: 32_000, contextWindowTokens: 128_000,
  sessionRunning: false, sessionLive: true, turnStateKnown: true,
  activity: {
    phase: 'tool', current: bash, recent: [bash], toolCalls: 90,
    lastEventAt: now - 700, turnStartedAt: now - 1_385_000, lastReplyAt: now - 28_000,
  },
}

const reviewStart = dayAt(15, 55)
const reviewEnd = dayAt(16, 30)
const reviewId = 't-review-research'
const runningId = 't-research-run'
// 真实任务 task_my8fvmqvb03122 的 capabilities.enabled（只读 Commander store，24 个名称）。
// kind/scope 由 2026-12-30 的本机 dsh-capability-settings 配置核对：19 SKILL + 5 MCP，全部 global；
// TaskRecord 本身只有名称，未存 kind/scope（历史值需要 enabledItems 快照才能锁定）。
const capabilityItems = [
  { name: 'AnySearch', kind: 'MCP', scope: 'global' },
  { name: 'context7', kind: 'MCP', scope: 'global' },
  { name: 'deepwiki', kind: 'MCP', scope: 'global' },
  { name: 'Parallel-Search', kind: 'MCP', scope: 'global' },
  { name: 'tavily', kind: 'MCP', scope: 'global' },
  { name: 'as-is-process-investigator', kind: 'SKILL', scope: 'global' },
  { name: 'assumptions-constraints-log', kind: 'SKILL', scope: 'global' },
  { name: 'autonomous-investigation', kind: 'SKILL', scope: 'global' },
  { name: 'constraint-detector', kind: 'SKILL', scope: 'global' },
  { name: 'deliverable-consistency-check', kind: 'SKILL', scope: 'global' },
  { name: 'diagram-design', kind: 'SKILL', scope: 'global' },
  { name: 'evidence-gap-review', kind: 'SKILL', scope: 'global' },
  { name: 'functional-vs-nonfunctional-splitter', kind: 'SKILL', scope: 'global' },
  { name: 'intelligence-collection-disciplines', kind: 'SKILL', scope: 'global' },
  { name: 'pm-plan-roadmap', kind: 'SKILL', scope: 'global' },
  { name: 'process-model-spec', kind: 'SKILL', scope: 'global' },
  { name: 'process-modelling-and-improvement', kind: 'SKILL', scope: 'global' },
  { name: 'requirements-gap-auditor', kind: 'SKILL', scope: 'global' },
  { name: 'requirements-prioritizer', kind: 'SKILL', scope: 'global' },
  { name: 'roadmap-planning', kind: 'SKILL', scope: 'global' },
  { name: 'stack-diagram', kind: 'SKILL', scope: 'global' },
  { name: 'strategy-analysis', kind: 'SKILL', scope: 'global' },
  { name: 'to-be-process-designer', kind: 'SKILL', scope: 'global' },
  { name: 'use-case-specification', kind: 'SKILL', scope: 'global' },
]
const capabilityNames = capabilityItems.map(item => item.name)

// Qwen 任务的 15 个能力（真实 enabled 名称；kind/scope 依据当前面板核对，用于预览页交互）。
const qwenCapabilityItems = [
  { name: 'context7', kind: 'MCP', scope: 'global' },
  { name: 'deepwiki', kind: 'MCP', scope: 'global' },
  { name: 'agent-orchestration-advisor', kind: 'SKILL', scope: 'global' },
  { name: 'assumptions-constraints-log', kind: 'SKILL', scope: 'global' },
  { name: 'autonomous-investigation', kind: 'SKILL', scope: 'global' },
  { name: 'codemap', kind: 'SKILL', scope: 'global' },
  { name: 'computer-use', kind: 'SKILL', scope: 'external' },
  { name: 'constraint-detector', kind: 'SKILL', scope: 'global' },
  { name: 'definition-of-done-drafter', kind: 'SKILL', scope: 'global' },
  { name: 'deliverable-consistency-check', kind: 'SKILL', scope: 'global' },
  { name: 'dsh-teammate-charters-for-coding', kind: 'SKILL', scope: 'global' },
  { name: 'evidence-gap-review', kind: 'SKILL', scope: 'global' },
  { name: 'ponytail', kind: 'SKILL', scope: 'global' },
  { name: 'dsh-commander', kind: 'Plugin', scope: 'external' },
  { name: 'dsh-remote', kind: 'Plugin', scope: 'external' },
]
const qwenCapabilityNames = qwenCapabilityItems.map(item => item.name)

// 06b 混合态示意：真实名称跨来源拼合，不是同一任务；用于展示 MCP/SKILL/Plugin × 全局/项目/外部。
const mixedCapabilityItems = [
  { name: 'AnySearch', kind: 'MCP', scope: 'global' },
  { name: 'robot-ssh', kind: 'MCP', scope: 'project' },
  { name: 'autonomous-investigation', kind: 'SKILL', scope: 'global' },
  { name: 'computer-use', kind: 'SKILL', scope: 'external' },
  { name: 'htdot-order-supply', kind: 'SKILL', scope: 'project' },
  { name: 'dsh-commander', kind: 'Plugin', scope: 'external' },
]
const mixedCapabilityNames = mixedCapabilityItems.map(item => item.name)
const researchShared = {
  title: '调研dsh-commander跨实例的Agent协议与架构', requirement: '跨实例 Agent 协议', priority: 'normal',
  workspaceId: 'commander', workspaceName: 'dsh-commander',
  primarySessionId: 'sess-research', primarySessionTitle: '调研跨实例 Agent 协议',
  sessionContext: ctx(68), sessionMembers: { subagents: 3, teammates: 3 },
  round: 3, createdAt: dayAt(9, 15),
  capability: {
    status: 'applied', enabledCount: 24, disabledCount: 161, unclosableCount: 4,
    enabled: capabilityNames,
  },
}
const reviewTask = task(reviewId, 'review', {
  ...researchShared,
  roundStartedAt: reviewStart, roundEndedAt: reviewEnd, statusEnteredAt: reviewEnd,
  acceptanceCount: 7, evidenceInsufficientCount: 0, reportOutcome: 'delivered',
  rounds: [{
    round: 3, isCurrent: true, sessionId: 'sess-research', sessionTitle: '调研跨实例 Agent 协议', sessionMode: 'new',
    startedAt: reviewStart, endedAt: reviewEnd, acceptanceTotal: 7, acceptanceEvidence: 7, hasReport: true,
  }],
})
const researchRuntime = {
  round: 3, startedAt: now - 1_385_000, endedAt: now, elapsedMs: 1_385_000, steps: 90,
  roundTokens: 38_192_989, roundTokensTotal: 54_210_947, roundTokensSubagents: 16_017_958,
  roundTokensComplete: true, roundTokensMissing: 0,
  contextPct: 68, contextUsedTokens: 87_040, contextWindowTokens: 128_000,
  sessionRunning: false, sessionLive: true, turnStateKnown: true,
  activity: { ...runtime.activity },
}
const runningTask = task(runningId, 'running', {
  ...researchShared,
  roundStartedAt: dayAt(14, 20), statusEnteredAt: dayAt(9, 15), runtime: researchRuntime,
})
const researchTask = variant === 'running' ? runningTask : reviewTask
const tasks = [
  task('t-proposed', 'proposed', {
    title: '待派发的看板视觉回归任务', requirement: '看板卡片显示验证', priority: 'normal',
    workspaceId: 'workspace-companion-life-ui', workspaceName: 'companion-life-ui',
    primarySessionId: 'sess-proposed', primarySessionTitle: '待派发视觉回归会话', sessionContext: ctx(12),
    sessionMembers: { subagents: 1, teammates: 0 },
    round: 1, createdAt: yesterdayAt(19, 28), statusEnteredAt: yesterdayAt(19, 28), capability: undefined,
  }),
  task('t-run-qwen', 'running', {
    title: '迁移Qwen Realtime到C++并改接测试页面', requirement: 'Qwen Realtime C++ 迁移', priority: 'high',
    workspaceId: 'ws-agent-22', workspaceName: 'agent-workspace',
    primarySessionId: 'sess-qwen', primarySessionTitle: 'Qwen Realtime 迁 C++ 并实测',
    sessionContext: ctx(25), sessionMembers: { subagents: 8, teammates: 8 }, runtime,
    round: 3, roundStartedAt: dayAt(14, 5), createdAt: dayAt(9, 15), statusEnteredAt: dayAt(9, 15),
    capability: {
      status: 'applied', enabledCount: 15, disabledCount: 181, unclosableCount: 4,
      enabled: qwenCapabilityNames,
    },
  }),
  task('t-blocked', 'blocked', {
    title: '验证任务派发后暂停进入受阻', requirement: '指挥官状态流转验证', priority: 'urgent',
    workspaceId: 'ws-gateway-9', workspaceName: 'voice-gateway',
    primarySessionId: 'sess-blocked', primarySessionTitle: '受阻状态测试任务（留窗）', sessionContext: ctx(3),
    sessionMembers: { subagents: 3, teammates: 0 },
    round: 1, roundStartedAt: dayAt(13, 30), createdAt: dayAt(11, 20), statusEnteredAt: dayAt(11, 20), capability: noCap,
  }),
  researchTask,
  task('t-done', 'done', {
    title: '验证任务派发后暂停进入受阻', requirement: '指挥官状态流转验证', priority: 'low',
    workspaceId: 'workspace-companion-life-ui', workspaceName: 'companion-life-ui',
    primarySessionId: 'sess-done', primarySessionTitle: '受阻状态测试任务', sessionContext: ctx(3),
    sessionMembers: { subagents: 0, teammates: 0 },
    round: 1, roundStartedAt: dayAt(12, 0), roundEndedAt: dayAt(12, 30),
    createdAt: yesterdayAt(17, 30), statusEnteredAt: yesterdayAt(17, 30), capability: noCap,
  }),
]
if (variant === 'running') {
  // 仅用于 06b 混合态示意；名称来自真实来源，跨来源拼合，不是同一真实任务。
  tasks.push(task('t-cap-mixed', 'review', {
    title: '能力标签混合态示意', requirement: '标签系统示意', priority: 'normal',
    workspaceId: 'commander', workspaceName: 'dsh-commander',
    primarySessionId: 'sess-cap-mixed', primarySessionTitle: '能力标签混合态示意',
    round: 1, createdAt: dayAt(11, 0), statusEnteredAt: dayAt(11, 30),
    acceptanceCount: 0, evidenceInsufficientCount: 0,
    capability: { status: 'applied', enabledCount: 6, enabled: mixedCapabilityNames },
  }))
}
const state = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_commander', workspaceId: 'ws-commander-2', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: {},
  workspaces: [
    { id: 'commander', name: 'dsh-commander', path: '/tmp/commander', allowed: true, summary: '', policy: 'inherit' },
    { id: 'ws-agent-22', name: 'agent-workspace', path: '/tmp/agent', allowed: true, summary: '', policy: 'inherit' },
    { id: 'ws-gateway-9', name: 'voice-gateway', path: '/tmp/gateway', allowed: true, summary: '', policy: 'inherit' },
    { id: 'workspace-companion-life-ui', name: 'companion-life-ui', path: '/tmp/companion', allowed: true, summary: '', policy: 'inherit' },
  ],
  tasks, workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
  boardRead: {
    [reviewId]: { lastSeenAt: reviewEnd + 60_000, reviewRound: 3, reviewEnteredAt: reviewEnd },
    ...(variant === 'running' ? { 't-cap-mixed': { lastSeenAt: now, reviewRound: 1, reviewEnteredAt: dayAt(11, 30) } } : {}),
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
const expectedCards = variant === 'running' ? 6 : 5
if (cards.length !== expectedCards) throw new Error(`expected ${expectedCards} cards, got ${cards.length}`)
for (const card of cards) {
  console.log(card.dataset.taskId, card.dataset.status, 'tone=' + String(card.dataset.workspaceTone), '|', card.querySelector('.dshc-board-card-title')?.textContent)
}

// 预览专用文案；所有数值来源见 README。仅本预览使用，不写生产代码。
const qwenAgents = [
  { name: 'scout', status: '工作中', tone: 'working', teammate: true, task: '进行中 · 迁移盘点：旧 Qwen 能力→C++ 落点 + 网关改接评估' },
  { name: 'wire-dev', status: '工作中', tone: 'working', teammate: true, task: '进行中 · C++ WSS 客户端 qwen_wire（TLS/RFC6455）' },
  { name: 'adapter-dev', status: '空闲', tone: 'idle', teammate: true, task: '已完成 · C++ Qwen Realtime 适配器 + ReplyPermit 控制面' },
  { name: 'service-dev', status: '空闲', tone: 'idle', teammate: true, task: '待处理 · C++ 回环 HTTP 服务 + main + 本地构建' },
  { name: 'page-dev', status: '空闲', tone: 'idle', teammate: true, task: '已完成 · C++ 驱动的 Qwen Realtime Web 测试页' },
  { name: 'tester', status: '空闲', tone: 'idle', teammate: true, task: '已完成 · 真实 Qwen 联调脚本 + 脱敏证据 + 既有回归' },
  { name: 'e2e-dev', status: '空闲', tone: 'idle', teammate: true, task: '已完成 · R3-E2E：CES 主路径真实云端端到端（Linux gtest fixture）' },
  { name: 'bridge-dev', status: '空闲', tone: 'idle', teammate: true, task: '已完成 · R3-Bridge：ABI2 voice.capture 桥 + EventPump/HTTP client' },
]
const reviewAgents = [
  { name: 'adk-beeai', status: '空闲', tone: 'idle', teammate: true, task: '无任务板任务', sub: '委托：调研 ADK / official SDK / BeeAI' },
  { name: 'ms-openai', status: '空闲', tone: 'idle', teammate: true, task: '无任务板任务', sub: '委托：调研微软 / OpenAI Agent A2A' },
  { name: 'lang-crew-platform', status: '空闲', tone: 'idle', teammate: true, task: '无任务板任务', sub: '委托：调研 LangGraph / CrewAI / 平台' },
]
const qwenTips = {
    duration: {
      title: '运行时长', kicker: '第 3 轮', hero: '23 分 5 秒',
      rows: [['开始', '今日 16:21'], ['结束', '今日 16:45'], ['状态', '已冻结']],
    },
    steps: {
      title: '步数', kicker: '第 3 轮', hero: '90 步',
      rows: [['范围', '本轮 · 全部 turn'], ['状态', '已冻结']],
    },
    tokens: {
      title: '本轮 Token', kicker: '', hero: '15,800,000 tokens',
      rows: [['范围', '仅主会话'], ['主会话', '15,800,000']],
    },
    context: {
      title: '上下文占用', kicker: '主会话 · 最近一次请求', hero: '25%',
      rows: [['已用', '32,000 tokens'], ['窗口', '128,000 tokens']],
    },
    agents: {
      title: '智能体', kicker: '主会话 · Agent Team', hero: '8',
      rows: [['状态', '2 工作中 · 6 空闲'], ['任务', '2 进行中 · 1 待处理 · 5 已完成']],
      agents: qwenAgents,
    },
    capability: {
      title: '能力', hero: '15 项',
      capabilities: qwenCapabilityItems,
    },
    priority: {
      title: '优先级', kicker: '', hero: 'P1',
      rows: [['含义', '高'], ['档位', 'P0 紧急 > P1 高 > P2 普通 > P3 低']],
    },
}
const baseResearchTips = {
    context: {
      title: '上下文占用', kicker: '主会话 · 最近一次请求', hero: '68%',
      rows: [['已用', '87,040 tokens'], ['窗口', '128,000 tokens']],
    },
    agents: {
      title: '智能体', kicker: '主会话 · Agent Team', hero: '3',
      rows: [['状态', '0 工作中 · 3 空闲']],
      agents: reviewAgents,
    },
    capability: {
      title: '能力', hero: '24 项',
      capabilities: capabilityItems,
    },
    priority: {
      title: '优先级', kicker: '', hero: 'P2',
      rows: [['含义', '普通'], ['档位', 'P0 紧急 > P1 高 > P2 普通 > P3 低']],
    },
}
const runningResearchTips = {
  ...baseResearchTips,
  duration: {
    title: '运行时长', kicker: '第 3 轮', hero: '23 分 5 秒',
    rows: [['开始', '今日 16:21'], ['结束', '今日 16:45'], ['状态', '已冻结']],
  },
  steps: {
    title: '步数', kicker: '第 3 轮', hero: '90 步',
    rows: [['范围', '本轮 · 全部 turn'], ['状态', '已冻结']],
  },
  tokens: {
    title: '本轮 Token', kicker: '第 3 轮', hero: '54.2M tokens',
    rows: [['主会话', '38.2M'], ['子 agent / teammate · 3 个', '16.0M']],
    tokens: [
      { name: 'adk-beeai', value: '3.0M' },
      { name: 'ms-openai', value: '3.9M' },
      { name: 'lang-crew-platform', value: '9.1M' },
    ],
  },
}
const tips = {
  't-run-qwen': qwenTips,
  [variant === 'running' ? runningId : reviewId]: variant === 'running' ? runningResearchTips : baseResearchTips,
  ...(variant === 'running'
    ? {
        't-cap-mixed': {
          capability: {
            title: '能力', hero: '6 项',
            capabilities: mixedCapabilityItems,
          },
        },
      }
    : {}),
}

let html = '<!doctype html>\n' + document.documentElement.outerHTML
html = html.replace('</head>', '<link rel="stylesheet" href="./preview-tooltip.css">\n</head>')
html = html.replace('</body>', `<script>window.__PREVIEW_TIPS__ = ${JSON.stringify(tips)}</script>\n<script src="./preview-tooltip.js"></script>\n</body>`)
writeFileSync(htmlOut, html)
console.log(`wrote ${htmlOut} (${cards.length} cards)`)
process.exit(0)
