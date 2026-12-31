#!/usr/bin/env node
/**
 * 任务卡元信息 chip 悬停浮窗（7 类）client harness：真实 lib/client.js + jsdom + 无头 Chrome。
 *
 * 覆盖：真实 BoardPage 渲染（zh/en）；7 类 chip 内容（真实证据数值：主会话 38,192,989；
 * 三个子会话 2,992,513 / 3,929,184 / 9,096,261；合计 54,210,947；24 个真实能力名称）；
 * hover 350ms / focus 0ms / 离开 120ms / 热切换 80ms；单浮窗；Esc 关闭保留焦点；aria-describedby；
 * 浮窗 role=tooltip/只读/无 aria-live；hover 进入浮窗保持打开；placement 下方/翻转/夹取/箭头 x；
 * resize/scroll 重定位、出视口/DOM 移除关闭；键盘 ↑↓/PageUp/PageDown 滚动（preventDefault）；
 * running 时长每秒刷新；SSE 原地更新；旧 Host/旧任务降级；未知类型图标；英文文案；
 * 真实 Chrome 量宽高/滚动/浅色 token/截图。
 *
 * 用法：DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules node board-metric-tooltip.mjs [lib/client.js] [outDir]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DICTIONARIES, fallbackTranslate, interpolate } from '../../../src/client/locales.ts'
import { STYLES } from '../../../src/client/styles.ts'
import { WINDOW_STYLES } from '../../../src/client/window-styles.ts'
import { launchChrome } from './duration-width-chrome.mjs'
import { DSH_HOST_THEME_CSS, contrastRatio, parseCssRgb } from './host-theme.mjs'

const here = dirname(fileURLToPath(import.meta.url))
function depRequire() {
  const modules = process.env.DSH_COMMANDER_HARNESS_MODULES
  if (modules !== undefined && modules !== '') return createRequire(resolve(modules, 'harness-anchor.cjs'))
  return createRequire(fileURLToPath(import.meta.url))
}
const req = depRequire()
function load(name) {
  try { return req(name) } catch (error) {
    console.error(`[board-metric-tooltip] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-metric-tooltip] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
    process.exit(2)
  }
}

const { JSDOM } = load('jsdom')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const outDir = process.argv[3] ?? resolve(here, '../../artifacts/board-metric-tooltip')
const shotsDir = resolve(outDir, 'shots')
const fixturesDir = resolve(outDir, 'fixtures')
mkdirSync(shotsDir, { recursive: true })
mkdirSync(fixturesDir, { recursive: true })

const dom = new JSDOM('<!doctype html><html lang="zh-CN"><body><div id="root"></div></body></html>', {
  url: 'http://localhost/', pretendToBeVisual: true,
})
const { window } = dom
globalThis.window = window
globalThis.document = window.document
const JSDOM_GLOBALS = ['Node', 'Element', 'HTMLElement', 'HTMLTextAreaElement', 'HTMLInputElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'CompositionEvent', 'CustomEvent', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'FocusEvent']
const nodeOriginals = {}
for (const key of JSDOM_GLOBALS) {
  nodeOriginals[key] = globalThis[key]
  if (window[key] !== undefined) globalThis[key] = window[key]
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
window.localStorage.clear()
const sleep = (ms) => new Promise(resolvePromise => setTimeout(resolvePromise, ms))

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
const zhT = (key, vars) => fallbackTranslate(key, vars)
const enT = (key, vars) => interpolate(DICTIONARIES.en[key] ?? key, vars)

const checks = []
const check = (id, ok, detail = '') => {
  checks.push({ id, ok: Boolean(ok), detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail === '' ? '' : ` — ${detail}`}`)
}

/* ----------------------------- realistic fixtures ----------------------------- */
const NOW = Date.now()
const SESSION = 'session-381b7bec-d01c-4bcc-ba1c-f8ec69d9ea55'
const IDS = {
  adk: 'a8531075-be87-4a24-8f48-12df8e08290a',
  ms: '13948d9d-6f34-4c74-be9c-0fde92db17e1',
  lang: 'f4825096-ef28-483d-8861-9d6acd53eae1',
}
const MCP_NAMES = ['AnySearch', 'context7', 'deepwiki', 'Parallel-Search', 'tavily']
const SKILL_NAMES = [
  'as-is-process-investigator', 'assumptions-constraints-log', 'autonomous-investigation', 'constraint-detector',
  'deliverable-consistency-check', 'diagram-design', 'evidence-gap-review', 'functional-vs-nonfunctional-splitter',
  'intelligence-collection-disciplines', 'pm-plan-roadmap', 'process-model-spec', 'process-modelling-and-improvement',
  'requirements-gap-auditor', 'requirements-prioritizer', 'roadmap-planning', 'stack-diagram', 'strategy-analysis',
  'to-be-process-designer', 'use-case-specification',
]
const CAP_ITEMS_24 = [
  ...MCP_NAMES.map((name, i) => ({ id: `cap_m_${String(i)}`, name, kind: 'mcp', source: 'global' })),
  ...SKILL_NAMES.map((name, i) => ({ id: `cap_s_${String(i)}`, name, kind: 'skill', source: 'global' })),
]
const CAP_NAMES_24 = CAP_ITEMS_24.map(item => item.name)
const cap24 = () => ({
  status: 'applied', enabledCount: 24, disabledCount: 161, unclosableCount: 4,
  enabled: CAP_NAMES_24, enabledItems: CAP_ITEMS_24,
})
const MIXED_ITEMS = [
  { id: 'm1', name: 'AnySearch', kind: 'mcp', source: 'global' },
  { id: 'm2', name: 'robot-ssh', kind: 'mcp', source: 'project' },
  { id: 'm3', name: 'autonomous-investigation', kind: 'skill', source: 'global' },
  { id: 'm4', name: 'computer-use', kind: 'skill', source: 'external' },
  { id: 'm5', name: 'htdot-order-supply', kind: 'skill', source: 'project' },
  { id: 'm6', name: 'dsh-commander', kind: 'tool', source: 'external' },
  { id: 'm7', name: 'mystery-tool' },
  { id: 'm8', name: 'unknown-source', kind: 'mcp' },
  { id: 'm9', name: 'unknown-kind', source: 'global' },
]
const researchAgents = [
  { id: IDS.adk, name: 'adk-beeai', rawName: 'adk-beeai', label: '调研 ADK / official SDK / BeeAI', teammate: true, working: false, tasks: [] },
  { id: IDS.ms, name: 'ms-openai', rawName: 'ms-openai', label: '调研微软 / OpenAI Agent A2A', teammate: true, working: false, tasks: [] },
  { id: IDS.lang, name: 'lang-crew-platform', rawName: 'lang-crew-platform', label: '调研 LangGraph / CrewAI / 平台', teammate: true, working: false, tasks: [] },
]
const qwenAgents = [
  { id: 'q1', name: 'scout', teammate: true, working: true, tasks: [{ id: 'qt1', subject: '迁移盘点：旧 Qwen 能力→C++ 落点 + 网关改接评估', status: 'in_progress' }, { id: 'qt1b', subject: '第二条进行中任务', status: 'in_progress' }] },
  { id: 'q2', name: 'wire-dev', teammate: true, working: true, tasks: [{ id: 'qt2', subject: 'C++ WSS 客户端 qwen_wire（TLS/RFC6455）', status: 'in_progress' }] },
  { id: 'q3', name: 'adapter-dev', teammate: true, working: false, tasks: [{ id: 'qt3', subject: 'C++ Qwen Realtime 适配器 + ReplyPermit 控制面', status: 'completed' }] },
  { id: 'q4', name: 'service-dev', teammate: true, working: false, tasks: [{ id: 'qt4', subject: 'C++ 回环 HTTP 服务 + main + 本地构建', status: 'pending' }] },
  { id: 'q5', name: 'page-dev', teammate: true, working: false, tasks: [{ id: 'qt5', subject: 'C++ 驱动的 Qwen Realtime Web 测试页', status: 'completed' }] },
  { id: 'q6', name: 'tester', teammate: true, working: false, tasks: [{ id: 'qt6', subject: '真实 Qwen 联调脚本 + 脱敏证据 + 既有回归', status: 'in_progress' }] },
  { id: 'q7', name: 'e2e-dev', teammate: true, working: false, tasks: [{ id: 'qt7', subject: 'R3-E2E：CES 主路径真实云端端到端（Linux gtest fixture）', status: 'completed' }] },
  { id: 'q8', name: 'bridge-dev', teammate: true, working: false, tasks: [{ id: 'qt8', subject: 'R3-Bridge：ABI2 voice.capture 桥 + EventPump/HTTP client', status: 'completed' }] },
]
const researchRuntime = {
  round: 3, startedAt: NOW - 1_385_000, endedAt: NOW, elapsedMs: 1_385_000, steps: 90,
  roundTokens: 38_192_989, roundTokensTotal: 54_210_947, roundTokensComplete: true,
  roundTokensSubagents: 16_017_958, roundTokensMissing: 0,
  roundTokensByAgent: [
    { sessionId: IDS.adk, tokens: 2_992_513, missing: false },
    { sessionId: IDS.ms, tokens: 3_929_184, missing: false },
    { sessionId: IDS.lang, tokens: 9_096_261, missing: false },
  ],
  contextPct: 68, contextUsedTokens: 87_040, contextWindowTokens: 128_000,
  sessionRunning: false, sessionLive: true, turnStateKnown: true,
}
const ctx = (pct, windowTokens = 128_000) => ({ pct, usedTokens: Math.round(windowTokens * pct / 100), windowTokens })
function task(id, status, extra = {}) {
  return {
    id, title: `任务 ${id}`, status, workspaceId: 'ws-a', workspaceIds: ['ws-a'], priority: 'normal', round: 3,
    pendingContinue: false, primarySessionId: `sess-${id}`, primarySessionTitle: `会话 ${id}`,
    createdAt: NOW - 3_600_000, statusEnteredAt: NOW - 60_000, sessionCount: 1,
    acceptanceCount: 0, evidenceInsufficientCount: 0,
    lastActivityAt: NOW - 30_000, updatedAt: NOW - 30_000,
    dependsOn: [], waitingFor: [], gatingWaitingFor: [], dependencyEdges: [], blockingDownstream: 0,
    ready: false, hasPendingDependents: false, pendingDispatch: false,
    ...extra,
  }
}
const baseTasks = () => [
  task('t-run-research', 'running', {
    title: '调研dsh-commander跨实例的Agent协议与架构', primarySessionId: SESSION, primarySessionTitle: '调研跨实例 Agent 协议',
    statusEnteredAt: NOW - 10_000, roundStartedAt: NOW - 1_385_000, round: 3,
    runtime: researchRuntime, sessionMembers: { subagents: 3, teammates: 3 }, sessionAgents: researchAgents,
    capability: cap24(), priority: 'normal',
  }),
  task('t-qwen', 'running', {
    title: '迁移Qwen Realtime到C++并改接测试页面', requirement: 'Qwen Realtime C++ 迁移', priority: 'high', round: 3,
    statusEnteredAt: NOW - 20_000, roundStartedAt: NOW - 2_015_000,
    runtime: {
      round: 3, startedAt: NOW - 2_015_000, elapsedMs: 2_015_000, steps: 132,
      roundTokens: 15_800_000, roundTokensTotal: 15_800_000, roundTokensComplete: true, roundTokensSubagents: 0, roundTokensMissing: 0,
      contextPct: 25, contextUsedTokens: 32_000, contextWindowTokens: 128_000,
      sessionRunning: false, sessionLive: true, turnStateKnown: true,
    },
    sessionMembers: { subagents: 8, teammates: 8 }, sessionAgents: qwenAgents,
    capability: { status: 'applied', enabledCount: 2, disabledCount: 188 },
  }),
  task('t-ticking', 'running', {
    title: '正在计时的任务（每秒刷新时长浮窗）', statusEnteredAt: NOW - 30_000, round: 1, roundStartedAt: NOW - 125_000,
    runtime: {
      round: 1, startedAt: NOW - 125_000, elapsedMs: 125_000, steps: 2,
      sessionRunning: true, sessionLive: true, turnStateKnown: true,
    },
  }),
  task('t-review', 'review', {
    title: '调研dsh-commander跨实例的Agent协议与架构（待验收）', primarySessionId: SESSION, primarySessionTitle: '调研跨实例 Agent 协议',
    statusEnteredAt: NOW - 40_000, roundStartedAt: NOW - 1_500_000, roundEndedAt: NOW - 30_000,
    acceptanceCount: 7, evidenceInsufficientCount: 0, reportOutcome: 'delivered',
    sessionContext: ctx(68), sessionMembers: { subagents: 3, teammates: 3 }, sessionAgents: researchAgents,
    capability: cap24(), priority: 'normal',
    rounds: [{
      round: 3, isCurrent: true, sessionId: SESSION, sessionTitle: '调研跨实例 Agent 协议', sessionMode: 'new',
      startedAt: NOW - 1_500_000, endedAt: NOW - 30_000, acceptanceTotal: 7, acceptanceEvidence: 7, hasReport: true,
    }],
  }),
  task('t-mixed', 'review', {
    title: '能力标签混合态 + 未知类型图标', statusEnteredAt: NOW - 50_000,
    capability: { status: 'applied', enabledCount: 9, disabledCount: 158, enabled: MIXED_ITEMS.map(i => i.name), enabledItems: MIXED_ITEMS },
  }),
  task('t-oldnames', 'done', {
    title: '旧任务：只有能力名称（无 enabledItems）', statusEnteredAt: NOW - 60_000,
    capability: { status: 'applied', enabledCount: 24, disabledCount: 161, enabled: CAP_NAMES_24 },
  }),
  task('t-oldhost', 'done', {
    title: '旧 Host：只有 sessionMembers 计数', statusEnteredAt: NOW - 70_000,
    sessionMembers: { subagents: 3, teammates: 3 },
  }),
]
/* ---- supplemental fixtures for states not reachable on live (round 8) ---- */
const MANY_TOKEN_AGENTS = Array.from({ length: 12 }, (_, i) => ({
  id: `mt-${String(i + 1)}`, name: `worker-${String(i + 1)}`, teammate: true, working: false, tasks: [],
}))
const MANY_TOKEN_BY_AGENT = MANY_TOKEN_AGENTS.map((agent, i) => ({ sessionId: agent.id, tokens: (i + 1) * 1_100_000, missing: false }))
const MANY_TOKEN_SUM = MANY_TOKEN_BY_AGENT.reduce((sum, item) => sum + item.tokens, 0)
const MIXED_AGENTS = [
  { id: 'xa', name: 'leadish', teammate: false, working: true, tasks: [{ id: 'xt1', subject: '进行中的任务（非 teammate）', status: 'in_progress' }] },
  { id: 'xb', name: 'helper', teammate: true, working: false, tasks: [{ id: 'xt2', subject: '待处理任务', status: 'pending' }] },
  { id: 'xc', name: 'orphan', teammate: false, tasks: [], label: '只有委托说明' },
]
const supplementalTasks = () => [
  task('t-tokens-many', 'running', {
    title: '本轮 Token 分项 12 行（列表滚动）', statusEnteredAt: NOW - 2_000, roundStartedAt: NOW - 300_000,
    runtime: {
      round: 3, startedAt: NOW - 300_000, elapsedMs: 300_000, steps: 7,
      roundTokens: 1_000_000, roundTokensTotal: 1_000_000 + MANY_TOKEN_SUM, roundTokensComplete: true,
      roundTokensSubagents: MANY_TOKEN_SUM, roundTokensMissing: 0, roundTokensByAgent: MANY_TOKEN_BY_AGENT,
      contextPct: 10, contextUsedTokens: 12_800, contextWindowTokens: 128_000,
      sessionRunning: false, sessionLive: true, turnStateKnown: true,
    },
    sessionMembers: { subagents: 12, teammates: 12 }, sessionAgents: MANY_TOKEN_AGENTS,
  }),
  task('t-tokens-partial', 'running', {
    title: '本轮 Token 不完整态（≥ / — / 缺失）', statusEnteredAt: NOW - 3_000, roundStartedAt: NOW - 300_000,
    runtime: {
      round: 3, startedAt: NOW - 300_000, elapsedMs: 300_000, steps: 5,
      roundTokens: 38_192_989, roundTokensTotal: 54_210_947, roundTokensComplete: false,
      roundTokensSubagents: 16_017_958, roundTokensMissing: 2,
      roundTokensByAgent: [
        { sessionId: IDS.adk, tokens: 2_992_513, missing: false },
        { sessionId: IDS.ms, tokens: 3_929_184, missing: false },
        { sessionId: IDS.lang, missing: true },
      ],
      contextPct: 68, contextUsedTokens: 87_040, contextWindowTokens: 128_000,
      sessionRunning: false, sessionLive: true, turnStateKnown: true,
    },
    sessionMembers: { subagents: 3, teammates: 3 }, sessionAgents: researchAgents,
  }),
  task('t-agents-mixed', 'running', {
    title: '智能体混合 teammate（行内标签）', statusEnteredAt: NOW - 4_000, roundStartedAt: NOW - 300_000,
    runtime: {
      round: 3, startedAt: NOW - 300_000, elapsedMs: 300_000, steps: 3,
      roundTokens: 2_000_000, roundTokensTotal: 2_000_000, roundTokensComplete: true, roundTokensSubagents: 0, roundTokensMissing: 0,
      contextPct: 5, contextUsedTokens: 6_400, contextWindowTokens: 128_000,
      sessionRunning: false, sessionLive: true, turnStateKnown: true,
    },
    sessionMembers: { subagents: 3, teammates: 1 }, sessionAgents: MIXED_AGENTS,
  }),
]
let state = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_commander', workspaceId: 'ws-a', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: {},
  workspaces: [{ id: 'ws-a', name: 'dsh-commander', path: '/tmp/a', allowed: true, summary: '', policy: 'inherit' }],
  tasks: baseTasks(), workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
  boardRead: {},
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
// 覆盖为 DSH 宿主真实主题 token（含 bg-overlay=#61666b 中灰）。WINDOW_STYLES 的近似 token
// 没有 bg-overlay，旧代码 fallback 到 bg-layer-2 会掩盖「浮层底色发灰、文字发虚」。
const hostThemeStyle = document.createElement('style')
hostThemeStyle.textContent = DSH_HOST_THEME_CSS
document.head.appendChild(hostThemeStyle)
const container = document.getElementById('root')

/* -------------------- jsdom rect stubs (deterministic placement) -------------------- */
const rect = (x, y, w, h) => ({ x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, toJSON() { return { x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h } } })
const chipRects = new Map()
const TIP_HEIGHTS = { duration: 176, steps: 148, tokens: 372, context: 168, agents: 500, capability: 900, priority: 176 }
const baseGetRect = window.HTMLElement.prototype.getBoundingClientRect
window.HTMLElement.prototype.getBoundingClientRect = function () {
  if (this.classList && this.classList.contains('dshc-metric-tip')) {
    const kind = this.dataset.kind ?? 'duration'
    const width = ['tokens', 'agents', 'capability'].includes(kind) ? 336 : 288
    return rect(0, 0, width, TIP_HEIGHTS[kind] ?? 200)
  }
  if (this.classList && this.classList.contains('dshc-card-metric')) {
    const card = this.closest('.dshc-board-card')
    const key = `${card?.dataset.taskId ?? ''}|${this.dataset.metric ?? ''}`
    const r = chipRects.get(key)
    if (r !== undefined) return rect(r.x, r.y, r.w, r.h)
    return rect(300, 200, 60, 20)
  }
  return baseGetRect.call(this)
}

const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }
let root = null
const mountBoard = async (t) => {
  root = createRoot(container)
  await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
  await flush()
}
const pushTasks = async (tasks) => {
  state = { ...state, rev: state.rev + 1, tasks }
  await act(async () => { for (const listener of [...listeners]) listener(); await Promise.resolve() })
  await flush()
}
const q = (selector, scope = container) => scope.querySelector(selector)
const cardOf = (id, scope = container) => q(`.dshc-board-card[data-task-id="${id}"]`, scope)
const chipOf = (id, kind, scope = container) => cardOf(id, scope)?.querySelector(`.dshc-card-metric[data-metric="${kind}"]`)
const tipOf = (scope = container) => q('.dshc-metric-tip', scope)
const tipCount = (scope = container) => scope.querySelectorAll('.dshc-metric-tip').length
const textOf = (node) => (node?.textContent ?? '').replace(/\s+/gu, ' ').trim()
const textsOf = (selector, scope) => [...(scope?.querySelectorAll(selector) ?? [])].map(el => textOf(el))
const attr = (el, name) => (el === null || el === undefined ? null : el.getAttribute(name))

const enterChip = async (chip) => { await act(async () => { chip.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body })) }) }
const leaveChip = async (chip) => { await act(async () => { chip.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })) }) }
const enterTooltip = async (tip) => { await act(async () => { tip.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body })) }) }
const leaveTooltip = async (tip) => { await act(async () => { tip.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })) }) }
const wait = async (ms) => { await act(async () => { await sleep(ms) }) }
const pressEscape = async () => {
  let event
  await act(async () => {
    event = new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    document.dispatchEvent(event)
  })
  return event
}
const blurActive = async () => { await act(async () => { document.activeElement?.blur?.() }); await wait(150) }
const openByFocus = async (taskId, kind, scope = container) => {
  const chip = chipOf(taskId, kind, scope)
  if (chip === null || chip === undefined) throw new Error(`chip missing ${taskId} ${kind}`)
  await act(async () => { chip.focus() })
  await flush()
  return chip
}
const closeTip = async () => {
  if (tipOf(document) !== null) await pressEscape()
  await blurActive()
  if (tipOf(document) !== null) await pressEscape()
}

/* ------------------------------ snapshots ------------------------------ */
const snapshotScript = `<script>
(function(){
  function place(){
    var tip = document.querySelector('.dshc-metric-tip');
    if (!tip) return;
    var chip = document.querySelector('[aria-describedby="' + tip.id + '"]');
    if (!chip) return;
    var r = chip.getBoundingClientRect(), b = tip.getBoundingClientRect();
    var vw = window.innerWidth, vh = window.innerHeight, m = 12, gap = 8;
    var top = r.bottom + gap, p = 'bottom';
    if (top + b.height > vh - m) {
      var above = r.top - b.height - gap;
      if (above >= m) { top = above; p = 'top'; }
      else { top = Math.max(m, Math.min(vh - b.height - m, above)); p = top < r.top ? 'top' : 'bottom'; }
    }
    top = Math.max(m, Math.min(Math.max(m, vh - b.height - m), top));
    var left = Math.max(m, Math.min(Math.max(m, vw - b.width - m), r.left + r.width / 2 - b.width / 2));
    var ax = Math.max(18, Math.min(b.width - 18, r.left + r.width / 2 - left));
    tip.dataset.placement = p;
    tip.style.left = Math.round(left) + 'px';
    tip.style.top = Math.round(top) + 'px';
    tip.style.setProperty('--arrow-x', Math.round(ax) + 'px');
  }
  window.addEventListener('load', place);
  requestAnimationFrame(function(){ place(); requestAnimationFrame(place); });
})();
</script>`
const serializeSnapshot = () => {
  let html = '<!doctype html>\n' + document.documentElement.outerHTML
  const lang = document.documentElement.getAttribute('lang') ?? 'zh-CN'
  html = html.replace(/<html[^>]*>/, `<html lang="${lang}">`)
  return html.replace('</body>', `${snapshotScript}\n</body>`)
}
const fixtureHtml = new Map()
const saveFixture = (name) => {
  const html = serializeSnapshot()
  fixtureHtml.set(name, html)
  writeFileSync(resolve(fixturesDir, `${name}.html`), html)
}
const openAndSave = async (fixtureName, taskId, kind, scope = container) => {
  await openByFocus(taskId, kind, scope)
  const tip = tipOf(scope)
  if (tip === null) throw new Error(`fixture ${fixtureName}: tooltip did not open`)
  saveFixture(fixtureName)
  return tip
}

/* =========================== zh: structural + content =========================== */
await mountBoard(zhT)

const runCard = cardOf('t-run-research')
const runKinds = [...(runCard?.querySelectorAll('.dshc-card-metrics .dshc-card-metric') ?? [])].map(el => el.dataset.metric)
check('运行中卡渲染 7 类 chip（顺序 duration→steps→tokens→context→agents→capability→priority）',
  JSON.stringify(runKinds) === JSON.stringify(['duration', 'steps', 'tokens', 'context', 'agents', 'capability', 'priority']), runKinds.join(','))
check('7 类 chip 均可键盘聚焦（tabIndex=0）、无原生 title、aria-label 为语义摘要',
  runKinds.every(kind => {
    const el = chipOf('t-run-research', kind)
    return el !== null && el !== undefined && el.getAttribute('tabindex') === '0' && el.getAttribute('title') === null
      && (el.getAttribute('aria-label') ?? '') !== '' && el.getAttribute('aria-describedby') === null
  }))
const reviewCard = cardOf('t-review')
const verdictBtn = reviewCard?.querySelector('.dshc-card-metric[data-metric="verdict"]')
check('review 卡保留 verdict button（不参与悬停；不加 tabIndex 属性、无 tooltip 描述）',
  verdictBtn !== null && verdictBtn !== undefined && verdictBtn.tagName === 'BUTTON' && verdictBtn.getAttribute('tabindex') === null && verdictBtn.getAttribute('title') === null && verdictBtn.getAttribute('aria-describedby') === null)
await act(async () => { verdictBtn.focus() })
check('聚焦 verdict 不打开浮窗', tipOf(container) === null && tipCount(container) === 0)
await act(async () => { verdictBtn.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body })) })
await wait(420)
check('悬停 verdict 350ms 后仍不打开浮窗（verdict 不做悬停）', tipOf(container) === null)
await blurActive()
await act(async () => { verdictBtn.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })) })

const ariaDuration = chipOf('t-run-research', 'duration')?.getAttribute('aria-label') ?? ''
check('duration aria-label：完整时长', ariaDuration.startsWith('运行时长 ') && ariaDuration.includes('23 分 5 秒'), ariaDuration)
const ariaSteps = chipOf('t-run-research', 'steps')?.getAttribute('aria-label') ?? ''
check('steps aria-label：步数', ariaSteps.includes('90'), ariaSteps)
const ariaTokens = chipOf('t-run-research', 'tokens')?.getAttribute('aria-label') ?? ''
const tokensChipText = textOf(chipOf('t-run-research', 'tokens')?.querySelector('.dshc-board-card-tokens'))
check('tokens chip 可见值统一 M/B（54.2M）+ aria 精确原值', tokensChipText === '54.2M' && ariaTokens.includes('54,210,947 tokens'), `${tokensChipText} / ${ariaTokens}`)
const ariaContext = chipOf('t-run-research', 'context')?.getAttribute('aria-label') ?? ''
check('context aria-label：百分比 + 用量', ariaContext.includes('68%') && ariaContext.includes('87,040') && ariaContext.includes('128,000'), ariaContext)
const ariaAgents = chipOf('t-run-research', 'agents')?.getAttribute('aria-label') ?? ''
check('agents aria-label：数量 + teammate', ariaAgents.includes('3') && ariaAgents.includes('teammate 3'), ariaAgents)
const ariaCap = chipOf('t-run-research', 'capability')?.getAttribute('aria-label') ?? ''
check('capability aria-label：数量', ariaCap === '能力 24 项', ariaCap)
const ariaPriority = chipOf('t-run-research', 'priority')?.getAttribute('aria-label') ?? ''
check('priority aria-label：P 文案', ariaPriority === '优先级：P2', ariaPriority)

/* duration */
let chip = await openByFocus('t-run-research', 'duration')
let tip = tipOf(container)
check('focus 立即打开（0ms）duration 浮窗', tip !== null)
check('同一时刻仅一个浮窗；触发 chip 设置 aria-describedby 指向浮窗 id',
  tip !== null && tipCount(container) === 1 && tip.id !== '' && tip.getAttribute('role') === 'tooltip' && chip.getAttribute('aria-describedby') === tip.id)
check('duration 浮窗：标题/第 3 轮/英雄时长', textOf(tip?.querySelector('.dshc-metric-tip-title')) === '运行时长' && textOf(tip?.querySelector('.dshc-metric-tip-kicker')) === '第 3 轮' && textOf(tip?.querySelector('.dshc-metric-tip-hero')) === '23 分 5 秒', `${textOf(tip?.querySelector('.dshc-metric-tip-title'))} | ${textOf(tip?.querySelector('.dshc-metric-tip-hero'))}`)
check('duration 行：开始/结束/状态 = 今日 HH:mm / 已冻结', JSON.stringify(textsOf('.dshc-metric-tip-label', tip)) === JSON.stringify(['开始', '结束', '状态']) && textsOf('.dshc-metric-tip-value', tip).at(-1) === '已冻结' && textsOf('.dshc-metric-tip-value', tip).slice(0, 2).every(v => v.startsWith('今日 ')), textsOf('.dshc-metric-tip-value', tip).join(' | '))
check('浮窗只读：无 button/a 且不抢焦点（无 tabindex）、无 aria-live',
  tip.querySelectorAll('button, a, input, select, textarea').length === 0 && tip.getAttribute('tabindex') === null && tip.querySelector('[aria-live]') === null && tip.getAttribute('aria-live') === null)
check('浮窗固定在 BoardPage 根节点内（列滚动容器外），z-index 35',
  tip.parentElement?.className.includes('dshc-board') === true && (() => { const styleEl = container.querySelector('style'); const css = styleEl?.textContent ?? ''; return /\.dshc-metric-tip\s*\{[^}]*position:\s*fixed;[^}]*z-index:\s*35;/u.test(css) })())
saveFixture('zh-duration')
await act(async () => { chip.blur() })
await wait(50)
check('blur 后 50ms 仍保持（120ms 宽限）', tipOf(container) !== null)
await wait(110)
check('blur 后 120ms 关闭并移除 aria-describedby', tipOf(container) === null && chip.getAttribute('aria-describedby') === null)

/* steps */
chip = await openByFocus('t-run-research', 'steps')
tip = tipOf(container)
check('steps 浮窗：步数/范围/状态', textOf(tip?.querySelector('.dshc-metric-tip-title')) === '步数' && textOf(tip?.querySelector('.dshc-metric-tip-hero')) === '90 步'
  && textsOf('.dshc-metric-tip-label', tip).join(',') === '范围,状态' && textsOf('.dshc-metric-tip-value', tip).join('|') === '本轮 · 全部 turn|已冻结', textsOf('.dshc-metric-tip-value', tip).join('|'))
saveFixture('zh-steps')
await pressEscape()

/* tokens */
chip = await openByFocus('t-run-research', 'tokens')
tip = tipOf(container)
check('tokens 浮窗：主指标 54.2M tokens + 摘要主会话 38.2M / 子 3 个 16.0M',
  textOf(tip?.querySelector('.dshc-metric-tip-title')) === '本轮 Token' && textOf(tip?.querySelector('.dshc-metric-tip-hero')) === '54.2M tokens'
  && JSON.stringify(textsOf('.dshc-metric-tip-label', tip)) === JSON.stringify(['主会话', '子 agent / teammate · 3 个'])
  && JSON.stringify(textsOf('.dshc-metric-tip-value', tip)) === JSON.stringify(['38.2M', '16.0M']))
const tokenRows = [...(tip?.querySelectorAll('.dshc-metric-tip-token-row') ?? [])]
check('tokens 分项按目录顺序列名（adk-beeai / ms-openai / lang-crew-platform）与 M 值',
  JSON.stringify(tokenRows.map(row => textOf(row.querySelector('.dshc-metric-tip-token-name')))) === JSON.stringify(['adk-beeai', 'ms-openai', 'lang-crew-platform'])
  && JSON.stringify(tokenRows.map(row => textOf(row.querySelector('.dshc-metric-tip-token-value')))) === JSON.stringify(['3.0M', '3.9M', '9.1M']))
check('tokens 分项 aria-label 保留精确原值（不嵌套 title）',
  tokenRows.map(row => row.getAttribute('aria-label')).join('|') === 'adk-beeai，2,992,513 tokens（本轮）|ms-openai，3,929,184 tokens（本轮）|lang-crew-platform，9,096,261 tokens（本轮）'
  && tokenRows.every(row => row.getAttribute('title') === null))
check('tokens 摘要行 aria 精确原值；不重复 contextWindow', tip.querySelector('.dshc-metric-tip-row')?.getAttribute('aria-label') === '主会话，38,192,989 tokens（本轮）' && !textOf(tip).includes('128,000') && !textOf(tip).includes('上下文窗口'))
check('tokens 列表可滚动（max-height 220px / overflow-y auto / overscroll-behavior contain）', (() => { const css = container.querySelector('style')?.textContent ?? ''; return /\.dshc-metric-tip-token-list\s*\{[^}]*max-height:\s*220px;[^}]*overflow-y:\s*auto;[^}]*overscroll-behavior:\s*contain;/u.test(css) })())
check('tokens 列表容器标记 data-metric-tip-scroll', tip.querySelector('.dshc-metric-tip-token-list')?.getAttribute('data-metric-tip-scroll') === 'true')
saveFixture('zh-tokens')
await pressEscape()

/* context */
chip = await openByFocus('t-run-research', 'context')
tip = tipOf(container)
check('context 浮窗：68% + 已用 87,040 tokens / 窗口 128,000 tokens',
  textOf(tip?.querySelector('.dshc-metric-tip-title')) === '上下文占用' && textOf(tip?.querySelector('.dshc-metric-tip-kicker')) === '主会话 · 最近一次请求'
  && textOf(tip?.querySelector('.dshc-metric-tip-hero')) === '68%'
  && textsOf('.dshc-metric-tip-label', tip).join(',') === '已用,窗口'
  && textsOf('.dshc-metric-tip-value', tip).join('|') === '87,040 tokens|128,000 tokens')
saveFixture('zh-context')
await pressEscape()

/* agents (3 real names) */
chip = await openByFocus('t-run-research', 'agents')
tip = tipOf(container)
check('agents 浮窗：主会话 · Agent Team / 3 / 状态 0 工作中 · 3 空闲',
  textOf(tip?.querySelector('.dshc-metric-tip-title')) === '智能体' && textOf(tip?.querySelector('.dshc-metric-tip-kicker')) === '主会话 · Agent Team'
  && textOf(tip?.querySelector('.dshc-metric-tip-hero')) === '3'
  && textsOf('.dshc-metric-tip-label', tip).join(',') === '状态' && textOf(tip?.querySelector('.dshc-metric-tip-value')) === '0 工作中 · 3 空闲')
const agentRows = [...(tip?.querySelectorAll('.dshc-metric-tip-agent') ?? [])]
check('agents 列表 3 行：名称 + 空闲（空心点）+ 无任务板任务 + 委托 label',
  agentRows.length === 3
  && JSON.stringify(agentRows.map(row => textOf(row.querySelector('.dshc-metric-tip-agent-name')))) === JSON.stringify(['adk-beeai', 'ms-openai', 'lang-crew-platform'])
  && agentRows.every(row => row.getAttribute('data-tone') === 'idle' && row.querySelector('.dshc-metric-tip-agent-dot')?.getAttribute('data-tone') === 'idle' && textOf(row.querySelector('.dshc-metric-tip-agent-status')) === '空闲' && textOf(row.querySelector('.dshc-metric-tip-agent-task')) === '无任务板任务')
  && agentRows.map(row => textOf(row.querySelector('.dshc-metric-tip-agent-sub'))).join('|') === '委托：调研 ADK / official SDK / BeeAI|委托：调研微软 / OpenAI Agent A2A|委托：调研 LangGraph / CrewAI / 平台')
check('agents 全 teammate 时行内不重复 teammate 标签', textOf(tip).includes('teammate') === false || tip.querySelectorAll('.dshc-metric-tip-teammate').length === 0)
saveFixture('zh-agents')
await pressEscape()

/* agents many (Qwen, 8) */
chip = await openByFocus('t-qwen', 'agents')
tip = tipOf(container)
check('agents 多成员：8 个真实名称 + 排序（working 先前）+ 状态/任务摘要',
  textOf(tip?.querySelector('.dshc-metric-tip-hero')) === '8'
  && textsOf('.dshc-metric-tip-label', tip).join(',') === '状态,任务'
  && textsOf('.dshc-metric-tip-value', tip).join('|') === '2 工作中 · 6 空闲|4 进行中 · 1 待处理 · 4 已完成', textsOf('.dshc-metric-tip-value', tip).join('|'))
const manyRows = [...(tip?.querySelectorAll('.dshc-metric-tip-agent') ?? [])]
check('agents 排序 working→idle 且组内保持目录顺序；任务文本 +N / 已认领未运行 / 状态色 data-tone',
  manyRows.length === 8 && manyRows.slice(0, 2).every(row => row.getAttribute('data-tone') === 'working')
  && manyRows.map(row => textOf(row.querySelector('.dshc-metric-tip-agent-name'))).join(',') === 'scout,wire-dev,adapter-dev,service-dev,page-dev,tester,e2e-dev,bridge-dev'
  && textOf(manyRows[0]?.querySelector('.dshc-metric-tip-agent-task')) === '进行中 · 迁移盘点：旧 Qwen 能力→C++ 落点 + 网关改接评估 +1'
  && manyRows[0]?.querySelector('.dshc-metric-tip-agent-task')?.getAttribute('data-tone') === 'running'
  && textOf(manyRows[1]?.querySelector('.dshc-metric-tip-agent-task')) === '进行中 · C++ WSS 客户端 qwen_wire（TLS/RFC6455）'
  && manyRows[2]?.querySelector('.dshc-metric-tip-agent-task')?.getAttribute('data-tone') === 'done'
  && manyRows[3]?.querySelector('.dshc-metric-tip-agent-task')?.getAttribute('data-tone') === 'pending'
  && manyRows[5]?.querySelector('.dshc-metric-tip-agent-task')?.getAttribute('data-tone') === 'claimed'
  && manyRows[2]?.querySelector('.dshc-metric-tip-agent-task')?.getAttribute('aria-label') === textOf(manyRows[2]?.querySelector('.dshc-metric-tip-agent-task'))
  && manyRows.every(row => row.querySelector('.dshc-metric-tip-agent-task')?.getAttribute('title') === null))
check('agents 列表 data-metric-tip-scroll + CSS max-height 372px', tip.querySelector('.dshc-metric-tip-agent-list')?.getAttribute('data-metric-tip-scroll') === 'true'
  && /\.dshc-metric-tip-agent-list\s*\{[^}]*max-height:\s*372px;[^}]*overflow-y:\s*auto;/u.test(container.querySelector('style')?.textContent ?? ''))
saveFixture('zh-agents-many')
await pressEscape()

/* capability 24 */
chip = await openByFocus('t-run-research', 'capability')
tip = tipOf(container)
check('capability 浮窗：能力 / 24 项；无「未启用/已启用/状态」行', textOf(tip?.querySelector('.dshc-metric-tip-title')) === '能力' && textOf(tip?.querySelector('.dshc-metric-tip-hero')) === '24 项' && tip.querySelectorAll('.dshc-metric-tip-row').length === 0 && !textOf(tip).includes('未启用') && !textOf(tip).includes('已启用'))
const typeCounts = [...(tip?.querySelectorAll('.dshc-metric-tip-type-count') ?? [])].map(group => ({ kind: group.querySelector('.dshc-metric-tip-type-icon')?.getAttribute('data-kind'), count: textOf(group.querySelector('.dshc-metric-tip-type-count-num')), aria: group.querySelector('.dshc-metric-tip-type-icon')?.getAttribute('aria-label'), title: group.querySelector('.dshc-metric-tip-type-icon')?.getAttribute('title'), role: group.querySelector('.dshc-metric-tip-type-icon')?.getAttribute('role') }))
check('capability kicker 是类型图标计数：MCP 5 → SKILL 19（role=img + aria/title 语义）',
  JSON.stringify(typeCounts) === JSON.stringify([
    { kind: 'MCP', count: '5', aria: '类型：MCP', title: '类型：MCP', role: 'img' },
    { kind: 'SKILL', count: '19', aria: '类型：SKILL', title: '类型：SKILL', role: 'img' },
  ]), JSON.stringify(typeCounts))
const capRows = [...(tip?.querySelectorAll('.dshc-metric-tip-capability-row') ?? [])]
check('capability 24 行按 MCP→SKILL 名称 A→Z 排序，行序 来源胶囊 → 类型图标 → 名称',
  capRows.length === 24
  && JSON.stringify(capRows.slice(0, 5).map(row => textOf(row.querySelector('.dshc-metric-tip-capability-name')))) === JSON.stringify(MCP_NAMES)
  && JSON.stringify(capRows.slice(5).map(row => textOf(row.querySelector('.dshc-metric-tip-capability-name')))) === JSON.stringify(SKILL_NAMES)
  && capRows.every(row => row.children.length === 3 && row.children[0].classList.contains('dshc-metric-tip-cap-tag') && row.children[1].classList.contains('dshc-metric-tip-type-icon') && row.children[2].classList.contains('dshc-metric-tip-capability-name'))
  && capRows.every(row => textOf(row.children[0]) === '全局' && row.children[0].getAttribute('data-scope') === 'global')
  && capRows.slice(0, 5).every(row => row.children[1].getAttribute('data-kind') === 'MCP' && row.children[1].getAttribute('aria-label') === '类型：MCP' && row.children[1].getAttribute('title') === '类型：MCP' && row.children[1].getAttribute('tabindex') === null)
  && capRows.slice(5).every(row => row.children[1].getAttribute('data-kind') === 'SKILL' && row.children[1].getAttribute('aria-label') === '类型：SKILL'))
check('capability 名称 title 与读屏全名；列表 role=list/listitem；CSS max-height 420px', capRows.every(row => row.children[2].getAttribute('title') === textOf(row.children[2])) && tip.querySelector('.dshc-metric-tip-capability-list')?.getAttribute('role') === 'list' && capRows.every(row => row.getAttribute('role') === 'listitem') && /\.dshc-metric-tip-capability-list\s*\{[^}]*max-height:\s*420px;[^}]*overflow-y:\s*auto;/u.test(container.querySelector('style')?.textContent ?? ''))
saveFixture('zh-capability')
await pressEscape()

/* capability mixed + unknown icons */
chip = await openByFocus('t-mixed', 'capability')
tip = tipOf(container)
const unknownIcons = [...(tip?.querySelectorAll('.dshc-metric-tip-capability-row .dshc-metric-tip-type-icon[data-kind="unknown"]') ?? [])]
const unknownTags = [...(tip?.querySelectorAll('.dshc-metric-tip-cap-tag[data-scope="unknown"]') ?? [])]
const unknownHeadIcons = [...(tip?.querySelectorAll('.dshc-metric-tip-type-count .dshc-metric-tip-type-icon[data-kind="unknown"]') ?? [])]
check('capability 混合态：未知 kind → unknown 图标（role=img + aria/title 类型：未知）；缺失 source → 未知虚线胶囊',
  unknownIcons.length === 2 && unknownTags.length === 2 && unknownHeadIcons.length === 1
  && [...unknownIcons, ...unknownHeadIcons].every(icon => icon.getAttribute('role') === 'img' && icon.getAttribute('aria-label') === '类型：未知' && icon.getAttribute('title') === '类型：未知')
  && unknownTags.every(tag => textOf(tag) === '未知'))
check('capability 混合态：含 MCP/SKILL/Plugin 图标语义与来源胶囊（全局/项目/外部）',
  tip.querySelector('.dshc-metric-tip-type-icon[data-kind="Plugin"]')?.getAttribute('aria-label') === '类型：Plugin'
  && textsOf('.dshc-metric-tip-cap-tag', tip).includes('项目') && textsOf('.dshc-metric-tip-cap-tag', tip).includes('外部')
  && tip.querySelector('.dshc-metric-tip-type-icon[data-kind="Plugin"]')?.getAttribute('title') === '类型：Plugin')
const mixedNames = textsOf('.dshc-metric-tip-capability-name', tip)
check('capability 混合态排序：MCP → SKILL → Plugin → 未知，同类型 A→Z 大小写不敏感', JSON.stringify(mixedNames) === JSON.stringify(['AnySearch', 'robot-ssh', 'unknown-source', 'autonomous-investigation', 'computer-use', 'htdot-order-supply', 'dsh-commander', 'mystery-tool', 'unknown-kind']), mixedNames.join(','))
saveFixture('zh-capability-unknown')
await pressEscape()

/* old task names-only */
chip = await openByFocus('t-oldnames', 'capability')
tip = tipOf(container)
check('旧任务只有 enabled 名称：仅名称列表（无图标/胶囊）+ 「类型与来源暂不可用」',
  tip.querySelectorAll('.dshc-metric-tip-capability-row').length === 24
  && tip.querySelectorAll('.dshc-metric-tip-type-icon').length === 0 && tip.querySelectorAll('.dshc-metric-tip-cap-tag').length === 0
  && textsOf('.dshc-metric-tip-note', tip).join('|') === '类型与来源暂不可用'
  && textOf(tip.querySelector('.dshc-metric-tip-hero')) === '24 项')
saveFixture('zh-capability-names')
await pressEscape()

/* old Host agents (counts only) */
chip = await openByFocus('t-oldhost', 'agents')
tip = tipOf(container)
check('旧 Host 无 sessionAgents：只显示总数 + teammate 计数 + 明细暂不可用（不编名字/任务）',
  textOf(tip?.querySelector('.dshc-metric-tip-hero')) === '3' && tip.querySelectorAll('.dshc-metric-tip-agent').length === 0
  && JSON.stringify(textsOf('.dshc-metric-tip-label', tip)) === JSON.stringify(['teammate']) && textsOf('.dshc-metric-tip-value', tip).join('|') === '3'
  && textsOf('.dshc-metric-tip-note', tip).join('|') === '明细暂不可用')
await pressEscape()

/* priority */
chip = await openByFocus('t-run-research', 'priority')
tip = tipOf(container)
check('priority 浮窗：P2 / 普通 / 档位；无来源行（已设置）',
  textOf(tip?.querySelector('.dshc-metric-tip-title')) === '优先级' && textOf(tip?.querySelector('.dshc-metric-tip-kicker')) === 'P2' && textOf(tip?.querySelector('.dshc-metric-tip-hero')) === 'P2'
  && textsOf('.dshc-metric-tip-label', tip).join(',') === '含义,档位'
  && textsOf('.dshc-metric-tip-value', tip).join('|') === '普通|P0 紧急 > P1 高 > P2 普通 > P3 低')
saveFixture('zh-priority')
await pressEscape()

/* ================= supplemental: states not reachable on live (round 8) ================= */
await pushTasks([...baseTasks(), ...supplementalTasks()])
await openByFocus('t-tokens-many', 'tokens')
let extraTip = tipOf(container)
const manyTokenRows = [...(extraTip?.querySelectorAll('.dshc-metric-tip-token-row') ?? [])]
check('tokens 12 个分项：全部渲染（目录顺序 worker-1…worker-12），hero 为合计，列表标记可滚动',
  manyTokenRows.length === 12
  && textOf(manyTokenRows[0]?.querySelector('.dshc-metric-tip-token-name')) === 'worker-1'
  && textOf(manyTokenRows[11]?.querySelector('.dshc-metric-tip-token-name')) === 'worker-12'
  && textOf(extraTip?.querySelector('.dshc-metric-tip-hero')) === '86.8M tokens'
  && extraTip?.querySelector('.dshc-metric-tip-token-list')?.getAttribute('data-metric-tip-scroll') === 'true')
saveFixture('zh-tokens-many')
await pressEscape()
await blurActive()

await openByFocus('t-tokens-partial', 'tokens')
extraTip = tipOf(container)
check('tokens 不完整态：hero ≥54.2M tokens、子小计 ≥16.0M、缺失行 —、缺 2 个子会话用量',
  textOf(extraTip?.querySelector('.dshc-metric-tip-hero')) === '≥54.2M tokens'
  && JSON.stringify(textsOf('.dshc-metric-tip-value', extraTip)) === JSON.stringify(['38.2M', '≥16.0M'])
  && JSON.stringify([...extraTip.querySelectorAll('.dshc-metric-tip-token-row')].map(row => textOf(row.querySelector('.dshc-metric-tip-token-value')))) === JSON.stringify(['3.0M', '3.9M', '—'])
  && JSON.stringify(textsOf('.dshc-metric-tip-note', extraTip)) === JSON.stringify(['缺 2 个子会话用量']))
saveFixture('zh-tokens-partial')
await pressEscape()
await blurActive()

await openByFocus('t-agents-mixed', 'agents')
extraTip = tipOf(container)
const mixedAgentRows = [...(extraTip?.querySelectorAll('.dshc-metric-tip-agent') ?? [])]
check('agents 混合 teammate：仅 teammate 行有标签（1 个）；working/idle/unknown 三态、任务三态、委托空态',
  mixedAgentRows.length === 3
  && extraTip.querySelectorAll('.dshc-metric-tip-teammate').length === 1
  && textOf(extraTip.querySelector('.dshc-metric-tip-kicker')) === '主会话'
  && textOf(mixedAgentRows[0]?.querySelector('.dshc-metric-tip-agent-name')) === 'leadish'
  && textOf(mixedAgentRows[1]?.querySelector('.dshc-metric-tip-agent-name')) === 'helper'
  && textOf(mixedAgentRows[2]?.querySelector('.dshc-metric-tip-agent-name')) === 'orphan'
  && textOf(mixedAgentRows[1]?.querySelector('.dshc-metric-tip-teammate')) === 'teammate'
  && JSON.stringify(textsOf('.dshc-metric-tip-value', extraTip)) === JSON.stringify(['1 工作中 · 1 空闲 · 1 状态未知', '1 进行中 · 1 待处理 · 0 已完成'])
  && textOf(mixedAgentRows[0]?.querySelector('.dshc-metric-tip-agent-task')) === '进行中 · 进行中的任务（非 teammate）'
  && textOf(mixedAgentRows[1]?.querySelector('.dshc-metric-tip-agent-task')) === '待处理 · 待处理任务'
  && textOf(mixedAgentRows[2]?.querySelector('.dshc-metric-tip-agent-task')) === '无任务板任务'
  && textOf(mixedAgentRows[2]?.querySelector('.dshc-metric-tip-agent-sub')) === '委托：只有委托说明')
saveFixture('zh-agents-mixed')
await pressEscape()
await blurActive()
await pushTasks(baseTasks())

/* =========================== interactions (jsdom) =========================== */
/* hover 350ms open + leave 120ms close */
const dChip = chipOf('t-run-research', 'duration')
check('开始交互前无浮窗残留', tipOf(container) === null)
await enterChip(dChip)
await wait(240)
check('hover 240ms 尚未打开（需 350ms）', tipOf(container) === null)
await wait(150)
const hoverTip = tipOf(container)
check('hover 350ms 后打开 duration 浮窗', hoverTip !== null && hoverTip.getAttribute('data-kind') === 'duration' && dChip.getAttribute('aria-describedby') === hoverTip.id)
await leaveChip(dChip)
await wait(50)
check('离开 50ms 仍保持（120ms 宽限）', tipOf(container) === hoverTip)
await wait(110)
check('离开 120ms 后关闭并清 aria-describedby', tipOf(container) === null && dChip.getAttribute('aria-describedby') === null)

/* hover into tooltip keeps open, leaving tooltip closes 120ms */
await enterChip(dChip)
await wait(360)
const tipForHover = tipOf(container)
await leaveChip(dChip)
await wait(40)
await enterTooltip(tipForHover)
await wait(180)
check('鼠标移入浮窗后保持打开（可悬停查看/滚动）', tipOf(container) === tipForHover)
await leaveTooltip(tipForHover)
await wait(40)
check('离开浮窗 40ms 仍保持（120ms 宽限）', tipOf(container) === tipForHover)
await wait(110)
check('离开浮窗 120ms 后关闭', tipOf(container) === null)

/* hot switch 80ms */
const sChip = chipOf('t-run-research', 'steps')
await enterChip(dChip)
await wait(360)
check('热切换前：duration 打开', tipOf(container)?.getAttribute('data-kind') === 'duration')
await act(async () => {
  dChip.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }))
  sChip.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }))
})
await wait(35)
check('热切换 35ms：仍显示 duration（80ms 才切换）', tipOf(container)?.getAttribute('data-kind') === 'duration' && tipCount(container) === 1)
await wait(65)
const switched = tipOf(container)
check('热切换 80ms 后：只剩一个 steps 浮窗，aria-describedby 只在新 chip', switched?.getAttribute('data-kind') === 'steps' && tipCount(container) === 1 && sChip.getAttribute('aria-describedby') === switched?.id && dChip.getAttribute('aria-describedby') === null)
await leaveChip(sChip)
await wait(140)
check('热切换后离开关闭', tipOf(container) === null)

/* focus 0ms + Esc keeps focus */
chip = await openByFocus('t-run-research', 'duration')
tip = tipOf(container)
check('focus 0ms 立即打开', tip !== null && tip.getAttribute('data-kind') === 'duration')
const escEvent = await pressEscape()
check('Esc 关闭浮窗（preventDefault）并保留 chip 焦点 + 清 aria-describedby',
  escEvent?.defaultPrevented === true && tipOf(container) === null && document.activeElement === chip && chip.getAttribute('aria-describedby') === null)
await blurActive()

/* focus open -> blur closes 120ms */
chip = await openByFocus('t-run-research', 'duration')
await act(async () => { chip.blur() })
await wait(40)
check('blur 40ms 仍保持（120ms 宽限）', tipOf(container) !== null)
await wait(110)
check('blur 120ms 后关闭', tipOf(container) === null)

/* flip above when no room below; clamp horizontal; arrow x */
chipRects.set('t-run-research|duration', { x: 300, y: 740, w: 60, h: 20 })
chip = await openByFocus('t-run-research', 'duration')
tip = tipOf(container)
check('下方放不下 → 翻转上方（data-placement=top，top=rect.top-height-8，不压 chip）',
  tip?.dataset.placement === 'top' && tip.style.top === `${740 - 176 - 8}px` && (parseInt(tip.style.top, 10) + 176) <= 740,
  `${tip?.dataset.placement} top=${tip?.style.top}`)
await pressEscape(); await blurActive()

chipRects.set('t-run-research|duration', { x: 1000, y: 200, w: 20, h: 20 })
chip = await openByFocus('t-run-research', 'duration')
tip = tipOf(container)
check('右缘溢出 → 水平夹取到 12px 边距，箭头 x 跟随并夹在 ±18px 内',
  tip?.dataset.placement === 'bottom' && tip.style.left === `${1024 - 288 - 12}px` && tip.style.top === '228px' && tip.style.getPropertyValue('--arrow-x') === `${288 - 18}px`,
  `left=${tip?.style.left} top=${tip?.style.top} arrow=${tip?.style.getPropertyValue('--arrow-x')}`)
await pressEscape(); await blurActive()

chipRects.set('t-run-research|duration', { x: 300, y: 200, w: 60, h: 20 })
chip = await openByFocus('t-run-research', 'duration')
tip = tipOf(container)
check('默认下方 gap 8px、水平居中、箭头 x 指向 chip 中心', tip?.dataset.placement === 'bottom' && tip.style.top === '228px' && tip.style.left === '186px' && tip.style.getPropertyValue('--arrow-x') === '144px', `top=${tip?.style.top} left=${tip?.style.left} arrow=${tip?.style.getPropertyValue('--arrow-x')}`)

/* scroll reposition + out of viewport close */
chipRects.set('t-run-research|duration', { x: 300, y: 100, w: 60, h: 20 })
await act(async () => { window.dispatchEvent(new window.Event('scroll')) })
check('scroll（capture）后重新定位：top 随 chip 移动到 128px', tipOf(container)?.style.top === '128px', tipOf(container)?.style.top ?? '')
chipRects.set('t-run-research|duration', { x: 300, y: -60, w: 60, h: 20 })
await act(async () => { window.dispatchEvent(new window.Event('scroll')) })
check('chip 滚出视口 → 关闭浮窗', tipOf(container) === null)
chipRects.set('t-run-research|duration', { x: 300, y: 200, w: 60, h: 20 })
await blurActive()

/* resize reposition */
chipRects.set('t-run-research|duration', { x: 700, y: 200, w: 60, h: 20 })
chip = await openByFocus('t-run-research', 'duration')
const leftBefore = tipOf(container)?.style.left
const originalInnerWidth = window.innerWidth
Object.defineProperty(window, 'innerWidth', { value: 800, configurable: true })
await act(async () => { window.dispatchEvent(new window.Event('resize')) })
check('resize 后重新夹取到新视口宽度', leftBefore === '586px' && tipOf(container)?.style.left === `${800 - 288 - 12}px`, `${leftBefore} → ${tipOf(container)?.style.left}`)
Object.defineProperty(window, 'innerWidth', { value: originalInnerWidth, configurable: true })
await pressEscape(); await blurActive()

/* too tall tooltip clamps top 12px */
chipRects.set('t-review|capability', { x: 500, y: 500, w: 60, h: 20 })
chip = await openByFocus('t-review', 'capability')
tip = tipOf(container)
check('上下都放不下（浮窗高于视口可用区）→ 夹取进视口（top=12px）', tip !== null && tip.style.top === '12px' && tip.dataset.placement === 'top', `${tip?.style.top}/${tip?.dataset.placement}`)
await pressEscape(); await blurActive()
chipRects.delete('t-review|capability')

/* keyboard scroll on focused capability chip */
chip = await openByFocus('t-review', 'capability')
tip = tipOf(container)
const scrollEl = tip?.querySelector('.dshc-metric-tip-capability-list')
Object.defineProperty(scrollEl, 'scrollHeight', { value: 900, configurable: true })
Object.defineProperty(scrollEl, 'clientHeight', { value: 420, configurable: true })
const pressKey = async (target, key) => {
  let ev
  await act(async () => {
    ev = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    target.dispatchEvent(ev)
  })
  return ev
}
let ev = await pressKey(chip, 'ArrowDown')
check('焦点在 chip：↓ 滚动浮窗（+44，preventDefault）', ev.defaultPrevented && scrollEl.scrollTop === 44, `prevented=${ev.defaultPrevented} top=${scrollEl.scrollTop}`)
ev = await pressKey(chip, 'PageDown')
check('PageDown 向下翻页（+336，preventDefault）', ev.defaultPrevented && scrollEl.scrollTop === 380, `top=${scrollEl.scrollTop}`)
ev = await pressKey(chip, 'ArrowUp')
check('↑ 向上滚（-44，preventDefault）', ev.defaultPrevented && scrollEl.scrollTop === 336, `top=${scrollEl.scrollTop}`)
ev = await pressKey(chip, 'PageUp')
check('PageUp 向上翻页（-336，preventDefault）', ev.defaultPrevented && scrollEl.scrollTop === 0, `top=${scrollEl.scrollTop}`)
const bottomEv = await pressKey(chip, 'PageDown'); const bottomEv2 = await pressKey(chip, 'PageDown'); const bottomEv3 = await pressKey(chip, 'PageDown')
check('滚动位置夹在 [0, scrollHeight-clientHeight] 之内', bottomEv.defaultPrevented && bottomEv2.defaultPrevented && bottomEv3.defaultPrevented && scrollEl.scrollTop === 480, `top=${scrollEl.scrollTop}`)
check('浮窗自身不被键盘聚焦（activeElement 仍是 chip）', document.activeElement === chip)
await pressEscape(); await blurActive()

/* compact tooltip has no scroll container → arrow keys not prevented */
chip = await openByFocus('t-run-research', 'duration')
ev = await pressKey(chip, 'ArrowDown')
check('紧凑浮窗无滚动列表：ArrowDown 不 preventDefault', ev.defaultPrevented === false)
await pressEscape(); await blurActive()

/* touch does not simulate hover */
await act(async () => { document.dispatchEvent(new window.Event('touchstart', { bubbles: true })) })
await enterChip(dChip)
await wait(380)
check('触屏（touchstart 后）不模拟 hover 打开', tipOf(container) === null)
await wait(700)
await enterChip(dChip)
await wait(420)
check('超过触屏抑制窗口后 hover 恢复正常', tipOf(container)?.getAttribute('data-kind') === 'duration')
await leaveChip(dChip)
await wait(140)

/* running duration ticks every second */
chip = await openByFocus('t-ticking', 'duration')
tip = tipOf(container)
const heroBefore = textOf(tip?.querySelector('.dshc-metric-tip-hero'))
const tickingStatus = textsOf('.dshc-metric-tip-value', tip).at(-1)
check('计时中 duration：状态 计时中、无结束行、kicker 第 1 轮', tickingStatus === '计时中' && textsOf('.dshc-metric-tip-label', tip).join(',') === '开始,状态' && textOf(tip?.querySelector('.dshc-metric-tip-kicker')) === '第 1 轮', `${tickingStatus}/${heroBefore}`)
await wait(1100)
const heroAfter = textOf(tipOf(container)?.querySelector('.dshc-metric-tip-hero'))
check('running 时长每秒刷新：hero 从「' + heroBefore + '」变为「' + heroAfter + '」', heroBefore !== heroAfter && heroAfter !== '')
await pressEscape(); await blurActive()

/* SSE updates in place while open */
chip = await openByFocus('t-run-research', 'tokens')
const tokensTipBefore = tipOf(container)
check('SSE 前 tokens 浮窗 54.2M tokens', textOf(tokensTipBefore?.querySelector('.dshc-metric-tip-hero')) === '54.2M tokens')
await pushTasks(state.tasks.map(item => item.id === 't-run-research'
  ? { ...item, runtime: { ...item.runtime, roundTokens: 40_000_000, roundTokensTotal: 60_000_000, roundTokensSubagents: 20_000_000 } }
  : item))
const tokensTipAfter = tipOf(container)
check('SSE 更新时原地更新（同一浮窗节点、hero→60.0M tokens、仍只有一个浮窗）',
  tokensTipAfter === tokensTipBefore && textOf(tokensTipAfter?.querySelector('.dshc-metric-tip-hero')) === '60.0M tokens' && tipCount(container) === 1,
  textOf(tokensTipAfter?.querySelector('.dshc-metric-tip-hero')))
await pressEscape(); await blurActive()

/* SSE reorders agents while open */
chip = await openByFocus('t-qwen', 'agents')
const agentsTipBefore = tipOf(container)
const firstBefore = textOf(agentsTipBefore?.querySelector('.dshc-metric-tip-agent-name'))
await pushTasks(state.tasks.map(item => item.id === 't-qwen'
  ? { ...item, sessionAgents: item.sessionAgents.map(agent => agent.id === 'q1' ? { ...agent, working: false } : agent) }
  : item))
const agentsTipAfter = tipOf(container)
check('SSE 更新 agents：同一浮窗内 working 排序重排 + 状态摘要更新',
  agentsTipAfter === agentsTipBefore && textOf(agentsTipAfter?.querySelector('.dshc-metric-tip-agent-name')) === 'wire-dev' && firstBefore === 'scout'
  && textsOf('.dshc-metric-tip-value', agentsTipAfter)[0] === '1 工作中 · 7 空闲', `${firstBefore}→${textOf(agentsTipAfter?.querySelector('.dshc-metric-tip-agent-name'))} / ${textsOf('.dshc-metric-tip-value', agentsTipAfter).join('|')}`)
await pressEscape(); await blurActive()

/* chip leaves DOM on SSE → close */
chip = await openByFocus('t-run-research', 'tokens')
check('DOM 移除前 tokens 浮窗打开', tipOf(container) !== null)
await pushTasks(state.tasks.map(item => item.id === 't-run-research' ? { ...item, status: 'review', runtime: undefined } : item))
check('chip 离开 DOM（SSE 状态变化）→ 浮窗关闭', tipOf(container) === null && tipCount(container) === 0)
// restore state for en/screenshot root
await pushTasks(baseTasks())

/* old host tokens fallback popup */
chip = await openByFocus('t-oldhost', 'agents')
await pressEscape(); await blurActive()

/* =========================== English root =========================== */
await act(async () => { root.unmount() })
document.documentElement.setAttribute('lang', 'en')
await mountBoard(enT)
const enCard = cardOf('t-run-research')
check('英文：7 类 chip 仍渲染', [...(enCard?.querySelectorAll('.dshc-card-metrics .dshc-card-metric') ?? [])].length === 7)
chip = await openByFocus('t-run-research', 'tokens')
tip = tipOf(container)
check('英文 tokens 浮窗：Tokens this round / 主会话 / Subagents / teammates · 3（组件文案）',
  textOf(tip?.querySelector('.dshc-metric-tip-title')) === 'Tokens this round' && textOf(tip?.querySelector('.dshc-metric-tip-kicker')) === 'Round 3'
  && textOf(tip?.querySelector('.dshc-metric-tip-hero')) === '54.2M tokens'
  && JSON.stringify(textsOf('.dshc-metric-tip-label', tip)) === JSON.stringify(['Main session', 'Subagents / teammates · 3'])
  && tip.querySelector('.dshc-metric-tip-token-row')?.getAttribute('aria-label') === 'adk-beeai, 2,992,513 tokens (this round)')
saveFixture('en-tokens')
await pressEscape()

chip = await openByFocus('t-run-research', 'agents')
tip = tipOf(container)
check('英文 agents 浮窗：Agents / Main session · Agent Team / Status / Idle / No board task / Brief',
  textOf(tip?.querySelector('.dshc-metric-tip-title')) === 'Agents' && textOf(tip?.querySelector('.dshc-metric-tip-kicker')) === 'Main session · Agent Team'
  && textsOf('.dshc-metric-tip-label', tip).join(',') === 'Status' && textOf(tip?.querySelector('.dshc-metric-tip-value')) === '0 working · 3 idle'
  && textOf(tip?.querySelector('.dshc-metric-tip-agent-status')) === 'Idle' && textOf(tip?.querySelector('.dshc-metric-tip-agent-task')) === 'No board task'
  && textOf(tip?.querySelector('.dshc-metric-tip-agent-sub')) === 'Brief: 调研 ADK / official SDK / BeeAI')
saveFixture('en-agents')
await pressEscape()

chip = await openByFocus('t-run-research', 'capability')
tip = tipOf(container)
check('英文 capability 浮窗：Capabilities / 24 items / type icons aria "Type: MCP" / source Global',
  textOf(tip?.querySelector('.dshc-metric-tip-title')) === 'Capabilities' && textOf(tip?.querySelector('.dshc-metric-tip-hero')) === '24 items'
  && tip.querySelector('.dshc-metric-tip-type-icon')?.getAttribute('aria-label') === 'Type: MCP' && tip.querySelector('.dshc-metric-tip-type-icon')?.getAttribute('title') === 'Type: MCP'
  && textOf(tip.querySelector('.dshc-metric-tip-cap-tag')) === 'Global')
saveFixture('en-capability')
await pressEscape()

chip = await openByFocus('t-run-research', 'context')
tip = tipOf(container)
check('英文 context 浮窗：Context used / Main session · latest request / Used / Window',
  textOf(tip?.querySelector('.dshc-metric-tip-title')) === 'Context used' && textOf(tip?.querySelector('.dshc-metric-tip-kicker')) === 'Main session · latest request'
  && textsOf('.dshc-metric-tip-label', tip).join(',') === 'Used,Window' && textsOf('.dshc-metric-tip-value', tip).join('|') === '87,040 tokens|128,000 tokens')
saveFixture('en-context')
await pressEscape()

chip = await openByFocus('t-run-research', 'priority')
tip = tipOf(container)
check('英文 priority 浮窗：Priority / Meaning Normal / Scale',
  textOf(tip?.querySelector('.dshc-metric-tip-title')) === 'Priority' && textsOf('.dshc-metric-tip-label', tip).join(',') === 'Meaning,Scale'
  && textsOf('.dshc-metric-tip-value', tip).join('|') === 'Normal|P0 Urgent > P1 High > P2 Normal > P3 Low')
saveFixture('en-priority')
await pressEscape()

chip = await openByFocus('t-mixed', 'capability')
tip = tipOf(container)
check('英文 unknown 图标语义：Type: Unknown', tip.querySelector('.dshc-metric-tip-type-icon[data-kind="unknown"]')?.getAttribute('aria-label') === 'Type: Unknown')
saveFixture('en-capability-unknown')
await pressEscape()

/* =========================== real Chrome geometry + screenshots =========================== */
await act(async () => { if (root !== null) root.unmount() })
root = null
// 还原 Node 原生 Event 等全局：undici WebSocket（CDP 助手）需要 Node 原生 Event 类。
for (const key of JSDOM_GLOBALS) {
  if (nodeOriginals[key] === undefined) delete globalThis[key]
  else globalThis[key] = nodeOriginals[key]
}
const chromePath = process.env.DSH_COMMANDER_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const report = { checks: [], shots: [], geometry: {} }
let chrome = null
if (existsSync(chromePath)) {
  chrome = await launchChrome({ port: Number(process.env.DSH_COMMANDER_METRIC_TIP_PORT ?? '9896'), chromePath })
  const measure = `(() => {
    const tip = document.querySelector('.dshc-metric-tip');
    if (!tip) return null;
    const chip = document.querySelector('[aria-describedby="' + tip.id + '"]');
    const r = tip.getBoundingClientRect();
    const c = chip ? chip.getBoundingClientRect() : null;
    const cs = getComputedStyle(tip);
    const scroller = tip.querySelector('[data-metric-tip-scroll="true"]');
    const scs = scroller ? getComputedStyle(scroller) : null;
    // 优先级「档位」行：用 Range 的 client rects 数出行数（span 作为 flex/grid item 的
    // getClientRects 只给块盒，不反映换行）；scrollWidth/clientWidth 看是否被截断/溢出。
    const scaleRow = [...tip.querySelectorAll('.dshc-metric-tip-row')].find(row => {
      const label = row.querySelector('.dshc-metric-tip-label');
      const text = label ? label.textContent : '';
      return text === '档位' || text === 'Scale';
    });
    let priorityScale = null;
    if (scaleRow) {
      const value = scaleRow.querySelector('.dshc-metric-tip-value');
      const label = scaleRow.querySelector('.dshc-metric-tip-label');
      const range = document.createRange();
      range.selectNodeContents(value);
      const rects = [...range.getClientRects()];
      const vr = value.getBoundingClientRect();
      const lr = label.getBoundingClientRect();
      priorityScale = {
        text: value.textContent,
        lines: rects.length,
        lineWidth: Math.round(rects[0] ? rects[0].width : 0),
        valueW: Math.round(vr.width),
        scrollW: value.scrollWidth,
        clientW: value.clientWidth,
        rowH: Math.round(scaleRow.getBoundingClientRect().height),
        labelTop: Math.round(lr.top),
        valueTop: Math.round(vr.top),
        whiteSpace: getComputedStyle(value).whiteSpace,
        textOverflow: getComputedStyle(value).textOverflow,
        overflow: getComputedStyle(value).overflow,
        display: getComputedStyle(scaleRow).display,
        flexWrap: getComputedStyle(scaleRow).flexWrap,
      };
    }
    return {
      tip: { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom },
      chip: c ? { x: c.x, y: c.y, w: c.width, h: c.height, top: c.top, bottom: c.bottom } : null,
      kind: tip.dataset.kind, placement: tip.dataset.placement,
      bg: cs.backgroundColor, color: cs.color, borderColor: cs.borderColor, radius: cs.borderTopLeftRadius, zIndex: cs.zIndex,
      fontSize: cs.fontSize, maxWidth: cs.maxWidth,
      backdropFilter: cs.backdropFilter, filter: cs.filter, textShadow: cs.textShadow,
      opacity: cs.opacity, mixBlendMode: cs.mixBlendMode, transform: cs.transform, backgroundImage: cs.backgroundImage,
      textProbe: ['.dshc-metric-tip-title', '.dshc-metric-tip-hero', '.dshc-metric-tip-label', '.dshc-metric-tip-value',
        '.dshc-metric-tip-kicker', '.dshc-metric-tip-note', '.dshc-metric-tip-cap-tag', '.dshc-metric-tip-teammate',
        '.dshc-metric-tip-token-name', '.dshc-metric-tip-token-value', '.dshc-metric-tip-agent-name', '.dshc-metric-tip-agent-sub']
        .flatMap(sel => [...tip.querySelectorAll(sel)].map(el => ({ sel, color: getComputedStyle(el).color }))),
      overflowY: scs ? scs.overflowY : null, scrollable: scroller ? scroller.scrollHeight > scroller.clientHeight : null,
      scrollHeight: scroller ? scroller.scrollHeight : null, clientHeight: scroller ? scroller.clientHeight : null,
      priorityScale,
      text: tip.textContent.replace(/\\s+/gu, ' ').trim(),
      teammateBadges: tip.querySelectorAll('.dshc-metric-tip-teammate').length,
      viewport: { w: innerWidth, h: innerHeight },
    };
  })()`
  try {
    const specs = [
      { name: 'zh-duration', theme: 'dark', cards: 7 },
      { name: 'zh-steps', theme: 'dark', cards: 7 },
      { name: 'zh-tokens', theme: 'dark', cards: 7 },
      { name: 'zh-context', theme: 'dark', cards: 7 },
      { name: 'zh-agents', theme: 'dark', cards: 7 },
      { name: 'zh-agents-many', theme: 'dark', cards: 7 },
      { name: 'zh-capability', theme: 'dark', cards: 7 },
      { name: 'zh-capability-unknown', theme: 'dark', cards: 7 },
      { name: 'zh-capability-names', theme: 'dark', cards: 7 },
      { name: 'zh-priority', theme: 'dark', cards: 7 },
      { name: 'zh-tokens-many', theme: 'dark', cards: 10 },
      { name: 'zh-tokens-partial', theme: 'dark', cards: 10 },
      { name: 'zh-agents-mixed', theme: 'dark', cards: 10 },
      { name: 'en-tokens', theme: 'dark', cards: 7 },
      { name: 'en-agents', theme: 'dark', cards: 7 },
      { name: 'en-capability', theme: 'dark', cards: 7 },
      { name: 'en-context', theme: 'dark', cards: 7 },
      { name: 'en-priority', theme: 'dark', cards: 7 },
      { name: 'en-capability-unknown', theme: 'dark', cards: 7 },
      { name: 'zh-tokens', label: 'light-tokens', theme: 'light', cards: 7 },
      { name: 'zh-agents', label: 'light-agents', theme: 'light', cards: 7 },
      { name: 'zh-capability', label: 'light-capability', theme: 'light', cards: 7 },
    ]
    let darkTokensInfo = null
    let lightTokensInfo = null
    for (const spec of specs) {
      const label = spec.label ?? spec.name
      await chrome.setMetrics({ width: 1440, height: 1000, deviceScaleFactor: 1 })
      await chrome.setTheme(spec.theme)
      const url = pathToFileURL(resolve(fixturesDir, `${spec.name}.html`)).href
      await chrome.navigate(url, spec.cards)
      await sleep(260)
      const info = await chrome.evaluate(measure)
      report.geometry[label] = info
      if (label === 'zh-tokens') darkTokensInfo = info
      if (label === 'light-tokens') lightTokensInfo = info
      if (info === null) { check(`Chrome ${label}: 浮窗渲染`, false, 'no tooltip'); continue }
      const pad = 16
      const x = Math.max(0, Math.floor(Math.min(info.tip.x, info.chip?.x ?? info.tip.x) - pad))
      const y = Math.max(0, Math.floor(Math.min(info.tip.y, info.chip?.y ?? info.tip.y) - pad))
      const r = Math.min(info.viewport.w - 1, Math.ceil(Math.max(info.tip.right, info.chip ? info.chip.x + info.chip.w : info.tip.right) + pad))
      const b = Math.min(info.viewport.h - 1, Math.ceil(Math.max(info.tip.bottom, info.chip ? info.chip.bottom : info.tip.bottom) + pad))
      const buf = await chrome.screenshot({ clip: { x, y, width: r - x, height: b - y, scale: 2 } })
      const fileName = `${label}.png`
      writeFileSync(resolve(shotsDir, fileName), buf)
      report.shots.push(fileName)
      if (label === 'zh-tokens') {
        const full = await chrome.screenshot()
        writeFileSync(resolve(shotsDir, 'overview-dark-tokens.png'), full)
        report.shots.push('overview-dark-tokens.png')
      }
    }
    const g = report.geometry
    check('Chrome 实测：紧凑浮窗宽 288px；列表浮窗（tokens/agents/capability）宽 336px',
      ['zh-duration', 'zh-steps', 'zh-context', 'zh-priority'].every(k => Math.round(g[k].tip.w) === 288)
      && ['zh-tokens', 'zh-agents', 'zh-agents-many', 'zh-capability'].every(k => Math.round(g[k].tip.w) === 336),
      ['zh-duration', 'zh-tokens', 'zh-capability'].map(k => `${k}:${g[k].tip.w}`).join(' '))
    // 第 8 轮 P3 修复：优先级档位全文在 288px 紧凑浮窗里单行（中文 label+value 同行；英文长值
    // 整段换到下一行仍单行），不折行成孤字、不截断/省略/溢出。
    const zhScale = g['zh-priority'] ? g['zh-priority'].priorityScale : null
    const enScale = g['en-priority'] ? g['en-priority'].priorityScale : null
    check('Chrome 实测：优先级档位中文全文单行（288px；不折行、不截断、不溢出）',
      zhScale !== null
      && zhScale.text === 'P0 紧急 > P1 高 > P2 普通 > P3 低'
      && zhScale.lines === 1
      && zhScale.scrollW <= zhScale.clientW + 1
      && zhScale.valueW > zhScale.lineWidth
      && zhScale.rowH <= 17
      && zhScale.labelTop === zhScale.valueTop
      && zhScale.textOverflow !== 'ellipsis'
      && Math.round(g['zh-priority'].tip.w) === 288
      && zhScale.display === 'flex' && zhScale.flexWrap === 'wrap',
      JSON.stringify(zhScale))
    check('Chrome 实测：优先级档位英文全文单行（长值整段换行到下一行；288px；不截断/不溢出）',
      enScale !== null
      && enScale.text === 'P0 Urgent > P1 High > P2 Normal > P3 Low'
      && enScale.lines === 1
      && enScale.scrollW <= enScale.clientW + 1
      && enScale.rowH > 17
      && enScale.valueTop > enScale.labelTop
      && enScale.textOverflow !== 'ellipsis'
      && Math.round(g['en-priority'].tip.w) === 288,
      JSON.stringify(enScale))
    check('Chrome 实测：默认下方 gap 8px、箭头指向 chip、不超出 12px 视口边距',
      ['zh-duration', 'zh-steps', 'zh-tokens', 'zh-context', 'zh-agents', 'zh-capability', 'zh-priority'].every(k => g[k].placement === 'bottom' && Math.abs(g[k].tip.y - (g[k].chip.bottom + 8)) <= 1 && g[k].tip.x >= 12 && g[k].tip.right <= g[k].viewport.w - 12),
      ['zh-duration', 'zh-tokens', 'zh-capability'].map(k => `${k}:${g[k].placement}@${g[k].tip.y}`).join(' '))
    check('Chrome 实测：圆角 12px / z-index 35 / border token 生效', ['zh-duration', 'zh-tokens'].every(k => g[k].radius === '12px' && g[k].zIndex === '35' && g[k].borderColor !== '' && g[k].borderColor !== 'rgba(0, 0, 0, 0)'), `${g['zh-duration'].radius}/${g['zh-duration'].zIndex}/${g['zh-duration'].borderColor}`)
    check('Chrome 实测：列表浮窗可滚动（overflow-y auto；capability 24 项 scrollHeight > clientHeight 且 ≤420；agents 列表 ≤372）',
      g['zh-tokens'].overflowY === 'auto' && g['zh-capability'].overflowY === 'auto' && g['zh-agents-many'].overflowY === 'auto'
      && g['zh-capability'].scrollable === true && g['zh-capability'].clientHeight <= 420 && g['zh-capability'].scrollHeight > g['zh-capability'].clientHeight
      && g['zh-agents-many'].clientHeight <= 372,
      `cap ${g['zh-capability'].clientHeight}/${g['zh-capability'].scrollHeight} agents ${g['zh-agents-many'].clientHeight}/${g['zh-agents-many'].scrollHeight}`)
    check('Chrome 实测：浅色主题背景与深色不同（走主题 token 自动适配）；浅色背景为亮色',
      darkTokensInfo?.bg !== lightTokensInfo?.bg && (() => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/u.exec(lightTokensInfo?.bg ?? ''); if (m === null) return false; return (Number(m[1]) + Number(m[2]) + Number(m[3])) / 3 > 180 })(),
      `dark=${darkTokensInfo?.bg} light=${lightTokensInfo?.bg}`)
    check('Chrome 实测：浅色主题文字仍为深色（可读）', (() => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/u.exec(lightTokensInfo?.color ?? ''); if (m === null) return false; return (Number(m[1]) + Number(m[2]) + Number(m[3])) / 3 < 120 })(), lightTokensInfo?.color)
    // v0.5.60：浮层底色必须是不透明实色表面 layer-2；不能再用 bg-overlay 的中灰（深色 #61666b）。
    const darkKeys = specs.filter(s => s.theme === 'dark').map(s => s.label ?? s.name)
    const lightKeys = specs.filter(s => s.theme === 'light').map(s => s.label ?? s.name)
    const opaque = (value) => { const p = parseCssRgb(value ?? ''); return p !== null && p[3] === 1 }
    check('Chrome 实测：8 类浮窗深色底色为不透明 layer-2 rgb(44,44,46)（不再取 bg-overlay 中灰 rgb(97,102,107)）',
      darkKeys.every(k => opaque(g[k].bg) && g[k].bg === 'rgb(44, 44, 46)'),
      darkKeys.slice(0, 3).map(k => `${k}:${g[k].bg}`).join(' '))
    check('Chrome 实测：浅色浮窗底色为不透明 #fff（layer-2）',
      lightKeys.every(k => opaque(g[k].bg) && g[k].bg === 'rgb(255, 255, 255)'),
      lightKeys.map(k => `${k}:${g[k].bg}`).join(' '))
    check('Chrome 实测：浮窗无 backdrop-filter/filter/text-shadow/混合模式，稳定态 opacity=1 transform=none',
      darkKeys.every(k => g[k].backdropFilter === 'none' && g[k].filter === 'none' && g[k].textShadow === 'none'
        && g[k].mixBlendMode === 'normal' && g[k].opacity === '1' && g[k].transform === 'none' && g[k].backgroundImage === 'none'),
      darkKeys.slice(0, 2).map(k => `${k}:${g[k].backdropFilter}/${g[k].filter}/${g[k].textShadow}/${g[k].transform}`).join(' '))
    const contrastFailures = []
    let minContrast = Infinity
    for (const info of Object.values(g)) {
      if (!info) continue
      for (const probe of info.textProbe ?? []) {
        const ratio = contrastRatio(probe.color, info.bg)
        if (ratio !== null) minContrast = Math.min(minContrast, ratio)
        if (ratio === null || ratio < 4.5) contrastFailures.push(`${info.kind}/${probe.sel}:${probe.color}@${info.bg}=${ratio}`)
      }
    }
    check('Chrome 实测：浮窗正文/标签/说明对比度均 ≥ 4.5:1（深色 + 浅色，全部 8 类）',
      contrastFailures.length === 0 && Number.isFinite(minContrast),
      contrastFailures.length === 0 ? `min=${minContrast.toFixed(2)}:1` : contrastFailures.slice(0, 4).join(' | '))
    check('Chrome 实测：capability 24 项截图完整（tooltip 高度 > 420 且底边在视口内）', g['zh-capability'].tip.h > 420 && g['zh-capability'].tip.bottom <= g['zh-capability'].viewport.h - 12, `h=${g['zh-capability'].tip.h} bottom=${g['zh-capability'].tip.bottom}/${g['zh-capability'].viewport.h}`)
    check('Chrome 实测：tokens 12 分项列表可滚动（clientHeight ≤ 220 且 scrollHeight > clientHeight）',
      g['zh-tokens-many'].overflowY === 'auto' && g['zh-tokens-many'].scrollable === true
      && g['zh-tokens-many'].clientHeight <= 220 && g['zh-tokens-many'].scrollHeight > g['zh-tokens-many'].clientHeight,
      `client=${g['zh-tokens-many'].clientHeight} scroll=${g['zh-tokens-many'].scrollHeight}`)
    check('Chrome 实测：tokens 不完整态可见 ≥54.2M / ≥16.0M / — / 缺 2 个子会话用量',
      g['zh-tokens-partial'].text.includes('≥54.2M tokens') && g['zh-tokens-partial'].text.includes('≥16.0M')
      && g['zh-tokens-partial'].text.includes('—') && g['zh-tokens-partial'].text.includes('缺 2 个子会话用量')
      && Math.round(g['zh-tokens-partial'].tip.w) === 336,
      g['zh-tokens-partial'].text.slice(0, 160))
    check('Chrome 实测：agents 混合 teammate 仅 teammate 行有标签（1 个）',
      g['zh-agents-mixed'].teammateBadges === 1 && g['zh-agents-mixed'].text.includes('teammate'),
      `badges=${g['zh-agents-mixed'].teammateBadges}`)
  } finally {
    await chrome.close()
  }
} else {
  console.log(`[board-metric-tooltip] SKIP Chrome geometry/screenshots: Chrome not found at ${chromePath}`)
}

const failed = checks.filter(item => !item.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed${report.shots.length > 0 ? `; ${report.shots.length} screenshots → ${shotsDir}` : ''}`)
if (failed.length > 0) console.log('FAILED:', failed.map(item => item.id).join(' | '))
writeFileSync(resolve(outDir, 'result.json'), JSON.stringify({ at: new Date().toISOString(), total: checks.length, passed: checks.length - failed.length, failed: failed.map(item => ({ id: item.id, detail: item.detail })), checks, geometry: report.geometry, shots: report.shots }, null, 2))
if (root !== null) await act(async () => { root.unmount() })
process.exit(failed.length === 0 ? 0 : 1)
