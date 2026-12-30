#!/usr/bin/env node
/**
 * v0.5.45 任务卡密度统一 · Chrome 真实布局 harness（jsdom 搭真实 lib/client.js 页面 → Chrome CDP 量）。
 *
 * 覆盖已确认的 round2 设计：
 *   - 紧凑 = 顶行（工作区 chip + 状态徽标）+ 标题 + 指标胶囊行；身份/验收面板/Timeline/活动/footer/操作条不渲染；
 *   - v0.5.53：按钮在 .dshc-card-metrics 末尾、紧跟最后一个 chip（同排 gap 3px 居中 / 随 chip 行 flex-wrap
 *     落到下一行左缘），外框 26×26；detailed/compact 逐卡 bbox 相同（Δ=0）；
 *   - 顶行不再给按钮让位，状态徽标右缘 = 无按钮基线 13px；
 *   - 两种密度共享同一容器尺寸/字体；紧凑高 1440 101–144、详细 198–325；1024 119–167 / 196–374；
 *   - 1440/1024/明暗/强制 164·208·252 窄卡；无越界、无裁剪、无胶囊重叠；点击按钮后锚点 bbox 不动、节点不重建。
 *
 * 用法：node board-density-unified.mjs [lib/client.js]
 * env：DSH_COMMANDER_DENSITY_OUT（默认 tests/artifacts/board-density-unified）、DSH_COMMANDER_DENSITY_SHOTS=0 可关截图。
 * 无 Chrome 时 SKIP（exit 0）。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { launchChrome, forcedWidthCss } from './duration-width-chrome.mjs'
import { fallbackTranslate } from '../../../src/client/locales.ts'
import { WINDOW_STYLES } from '../../../src/client/window-styles.ts'

const here = dirname(fileURLToPath(import.meta.url))
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const chromePath = process.env.DSH_COMMANDER_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const outDir = process.env.DSH_COMMANDER_DENSITY_OUT !== undefined && process.env.DSH_COMMANDER_DENSITY_OUT !== ''
  ? resolve(process.env.DSH_COMMANDER_DENSITY_OUT)
  : resolve(here, '../../artifacts/board-density-unified')
const takeShots = process.env.DSH_COMMANDER_DENSITY_SHOTS !== '0'

if (!existsSync(chromePath)) {
  console.log(`[density-unified] SKIP: Chrome not found at ${chromePath}`)
  process.exit(0)
}

const sleep = ms => new Promise(resolveSleep => setTimeout(resolveSleep, ms))
function depRequire() {
  const modules = process.env.DSH_COMMANDER_HARNESS_MODULES
  if (modules !== undefined && modules !== '') return createRequire(resolve(modules, 'harness-anchor.cjs'))
  return createRequire(fileURLToPath(import.meta.url))
}
const req = depRequire()
function load(name) {
  try { return req(name) } catch (error) {
    console.error(`[density-unified] missing optional dependency "${name}": ${error.message}`)
    console.error('[density-unified] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see README.md')
    process.exit(2)
  }
}
const { JSDOM } = load('jsdom')

/* ————————————————————————— 与 round2 设计稿同一组 8 卡 5 列夹具 ————————————————————————— */
const NOW = Date.parse('2026-12-29T21:45:00+08:00')
const dayAt = (hour, minute, second = 0) => new Date(2026, 11, 29, hour, minute, second).getTime()
const ctx = pct => ({ pct, usedTokens: Math.round(128_000 * pct / 100), windowTokens: 128_000 })
const cap = (enabledCount, disabledCount, extra = {}) => ({ status: 'applied', enabledCount, disabledCount, ...extra })
function task(id, status, extra = {}) {
  return {
    id, title: `任务 ${id}`, status, workspaceId: 'ws-commander', workspaceName: 'dsh-commander', priority: 'normal', round: 1,
    pendingContinue: false, primarySessionTitle: `会话 ${id}`,
    createdAt: dayAt(21, 30), statusEnteredAt: dayAt(21, 30), sessionCount: 1,
    acceptanceCount: 0, evidenceInsufficientCount: 0, lastActivityAt: dayAt(21, 30), updatedAt: dayAt(21, 30),
    capability: cap(2, 188), dependsOn: [], waitingFor: [], gatingWaitingFor: [], dependencyEdges: [], blockingDownstream: 0,
    ready: false, hasPendingDependents: false, pendingDispatch: false, ...extra,
  }
}
const bash = { callId: 'call-bash', name: 'bash', detail: '核对任务卡顶行与页脚的间距', detailSource: 'description', startedAt: NOW - 24_000, endedAt: NOW - 700, durationMs: 23_300, status: 'done' }
const runtime = {
  round: 1, startedAt: NOW - 2_015_000, endedAt: NOW, elapsedMs: 2_015_000, steps: 132,
  roundTokens: 19_300_000, roundTokensTotal: 19_300_000, roundTokensComplete: true, roundTokensSubagents: 0, roundTokensMissing: 0,
  contextPct: 25, contextUsedTokens: 32_000, contextWindowTokens: 128_000,
  sessionRunning: false, sessionLive: true, turnStateKnown: true,
  activity: { phase: 'tool', current: bash, recent: [bash], toolCalls: 132, lastEventAt: NOW - 700, turnStartedAt: NOW - 2_015_000, lastReplyAt: NOW - 28_000 },
}
const workTimeline = {
  planTitle: '任务卡密度统一设计', updatedAt: NOW - 2_000, progress: 0.42, status: 'active',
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
  { round: 1, isCurrent: false, sessionId: 'sess-rotate-r1', sessionTitle: '自动轮换会话（首轮）', sessionMode: 'new', conclusionTags: [{ text: '确认现有换任流程', tone: 'positive' }], startedAt: dayAt(19, 58, 0), endedAt: dayAt(20, 21, 0), acceptanceTotal: 2, acceptanceEvidence: 2, hasReport: true },
  { round: 2, isCurrent: true, sessionId: 'sess-rotate', sessionTitle: '自动轮换会话', sessionMode: 'attach', conclusionTags: reviewTags1, startedAt: review1Start, endedAt: review1End, acceptanceTotal: 4, acceptanceEvidence: 4, hasReport: true },
]
const review2Start = dayAt(20, 26, 0)
const review2End = dayAt(20, 34, 0)
const review2Rounds = [
  { round: 1, isCurrent: true, sessionId: 'sess-round-label', sessionTitle: '任务卡轮次标签', sessionMode: 'new', conclusionTags: [{ text: '第 1 轮标签已显示', tone: 'positive' }], startedAt: review2Start, endedAt: review2End, acceptanceTotal: 2, acceptanceEvidence: 2, hasReport: true },
]
const tasks = [
  task('t-proposed-1', 'proposed', { title: '拆分 Qwen 流式转写灰度准入清单', requirement: 'Qwen 流式转写灰度', priority: 'high', workspaceId: 'ws-voice', workspaceName: 'voice-gateway', createdAt: dayAt(21, 32), statusEnteredAt: dayAt(21, 32), capability: cap(0, 0, { reason: 'no_capability_selected' }) }),
  task('t-proposed-2', 'proposed', { title: '补齐任务卡密度的窄列与明暗视觉基线', requirement: '任务卡密度统一', workspaceId: 'ws-commander', workspaceName: 'dsh-commander', pendingDispatch: true, createdAt: dayAt(21, 28), statusEnteredAt: dayAt(21, 28), capability: cap(0, 0, { reason: 'no_capability_selected' }) }),
  task('t-running', 'running', { title: '修正任务卡本轮 token 为会话及子代理合计', requirement: '任务卡运行中信息布局', workspaceId: 'ws-commander', workspaceName: 'dsh-commander', primarySessionId: 'sess-tokens', primarySessionTitle: '本轮 token 合计会话与子代理', roundStartedAt: NOW - 2_015_000, sessionContext: ctx(25), runtime, workTimeline, createdAt: dayAt(20, 50), statusEnteredAt: dayAt(20, 50), capability: cap(2, 188) }),
  task('t-queued', 'queued', { title: '排队中：补齐任务卡密度的暗色与窄列验收', requirement: '任务卡密度统一', priority: 'low', workspaceId: 'ws-commander', workspaceName: 'dsh-commander', primarySessionId: 'sess-queued', primarySessionTitle: '任务卡密度验收', sessionContext: ctx(12), createdAt: dayAt(21, 36), statusEnteredAt: dayAt(21, 36), capability: cap(0, 190, { reason: 'no_capability_selected' }) }),
  task('t-blocked', 'blocked', { title: '验证任务派发后暂停进入受阻', requirement: '指挥官状态流转验证', priority: 'low', workspaceId: 'ws-companion', workspaceName: 'companion-life-ui', primarySessionId: 'sess-blocked', primarySessionTitle: '受阻状态测试任务（留窗）', sessionContext: ctx(3), roundStartedAt: dayAt(21, 15), block: { reason: '等待用户确认后续派发' }, createdAt: dayAt(21, 12), statusEnteredAt: dayAt(21, 15), capability: cap(0, 190, { reason: 'no_capability_selected' }) }),
  task('t-review-1', 'review', { title: '增加按上下文用量自动轮换会话功能', requirement: '自动轮换会话', priority: 'high', workspaceId: 'ws-commander', workspaceName: 'dsh-commander', primarySessionId: 'sess-rotate', primarySessionTitle: '自动轮换会话', round: 2, roundStartedAt: review1Start, roundEndedAt: review1End, sessionContext: ctx(61), acceptanceCount: 4, reportOutcome: 'delivered', conclusionTags: reviewTags1, rounds: review1Rounds, createdAt: dayAt(19, 30), statusEnteredAt: review1End, capability: cap(2, 188) }),
  task('t-review-2', 'review', { title: '修复任务卡第 1 轮不显示轮次标签', requirement: '任务卡轮次标签', workspaceId: 'ws-commander', workspaceName: 'dsh-commander', primarySessionId: 'sess-round-label', primarySessionTitle: '任务卡轮次标签', round: 1, roundStartedAt: review2Start, roundEndedAt: review2End, sessionContext: ctx(26), acceptanceCount: 2, reportOutcome: 'delivered', reportPending: { since: review2End, sessionId: 'sess-round-label' }, conclusionTags: review2Rounds[0].conclusionTags, rounds: review2Rounds, createdAt: dayAt(19, 50), statusEnteredAt: review2End, capability: cap(2, 188) }),
  task('t-done-1', 'done', { title: '调研 dsh-commander 跨实例的 Agent 发现', requirement: '跨实例 Agent 发现', workspaceId: 'ws-research', workspaceName: 'Research', primarySessionId: 'sess-research', primarySessionTitle: '跨实例 Agent 发现', sessionContext: ctx(26), acceptanceCount: 1, reportOutcome: 'delivered', createdAt: dayAt(17, 40), statusEnteredAt: dayAt(18, 5), capability: cap(0, 0, { reason: 'no_capability_selected' }) }),
]
const state = {
  rev: 1, connection: 'live', binding: { sessionId: 'sess_commander', workspaceId: 'ws-commander', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: {},
  workspaces: [
    { id: 'ws-commander', name: 'dsh-commander', path: '/tmp/a', allowed: true, summary: '', policy: 'inherit' },
    { id: 'ws-voice', name: 'voice-gateway', path: '/tmp/voice', allowed: true, summary: '', policy: 'inherit' },
    { id: 'ws-companion', name: 'companion-life-ui', path: '/tmp/companion', allowed: true, summary: '', policy: 'inherit' },
    { id: 'ws-research', name: 'Research', path: '/tmp/research', allowed: true, summary: '', policy: 'inherit' },
  ],
  tasks, workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
  boardRead: { 't-review-2': { lastSeenAt: review2End + 60_000, reviewRound: 1, reviewEnteredAt: review2End } },
}

async function buildHtml(density, overrides) {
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
  if (overrides !== undefined) window.localStorage.setItem('dshc:board-density-overrides:v1', JSON.stringify(overrides))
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
    slots: { inject(name, register) { return register() }, register(options, component) { registrations.push({ options, component }); return () => {} } },
    effect(callback) { return callback() }, get() { return undefined },
  })
  const board = registrations.find(entry => entry.options.name === 'main')
  if (board === undefined) throw new Error('board slot not registered')
  const t = (key, vars) => fallbackTranslate(key, vars)
  const listeners = new Set()
  const store = {
    getSnapshot: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    start() {}, dispose() {}, refresh: async () => {},
    send: async () => ({ ok: true }), sendInjection: async () => ({ ok: true }), loadConfig: async () => {},
    listSessions: async () => ({ ok: true, data: { sessions: [], truncated: false } }),
    bind: async () => ({ ok: true, data: {} }), saveConfig: async () => ({ ok: true, data: {} }),
    saveWorkspaces: async () => ({ ok: true, data: [] }), testJev: async () => ({ ok: true, data: { ok: true } }),
    patchBoardTask: async () => ({ ok: true, data: {} }), archiveTask: async () => ({ ok: true, data: {} }),
    cancelTask: async () => ({ ok: true, data: {} }), restoreTask: async () => ({ ok: true, data: {} }),
    acceptTask: async () => ({ ok: true, data: {} }), reworkTask: async () => ({ ok: true, data: {} }),
    repairTaskReply: async () => ({ ok: true, data: {} }), markBoardTaskRead: async () => ({ ok: true, data: { boardRead: {} } }),
    getTaskDetail: () => new Promise(() => {}), clearNotice() {}, setEntryPosition() {}, saveEntryPos: async () => {},
  }
  const style = document.createElement('style')
  style.textContent = `${WINDOW_STYLES}\nhtml, body { margin: 0; height: 100%; }\n#root { height: 100vh; }\n`
  document.head.appendChild(style)
  const container = document.getElementById('root')
  const root = createRoot(container)
  const foreignSnapshot = { available: true, owner: true, cards: [] }
  const fakeForeignSessions = { getSnapshot: () => foreignSnapshot, subscribe: () => () => {}, dismiss() {}, markRead: async () => {}, refresh() {}, dispose() {} }
  await act(async () => {
    root.render(React.createElement(board.component, { ...board.options.inject(), store, t, foreignSessions: fakeForeignSessions }))
  })
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
  return '<!doctype html>\n' + document.documentElement.outerHTML
}

mkdirSync(outDir, { recursive: true })
// jsdom 会顶掉 Node 的全局 Event/HTMLElement 等；页面序列化后必须还原，Node 内置 WebSocket 才能启动 Chrome。
const DOM_GLOBALS = ['window', 'document', 'Node', 'Element', 'HTMLElement', 'HTMLTextAreaElement', 'HTMLInputElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'CompositionEvent', 'CustomEvent', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'FocusEvent', 'IS_REACT_ACT_ENVIRONMENT']
const savedGlobals = new Map()
for (const key of DOM_GLOBALS) savedGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
const htmlDetailed = await buildHtml('detailed')
const htmlCompact = await buildHtml('compact')
// 单卡覆盖快照 ≡ 详细态点击 t-running 的密度按钮后（全局仍 detailed，只有这一张变 compact）。
const htmlOverride = await buildHtml('detailed', { 't-running': 'compact' })
for (const [key, descriptor] of savedGlobals) {
  if (descriptor === undefined) delete globalThis[key]
  else Object.defineProperty(globalThis, key, descriptor)
}
const detailedHtmlPath = resolve(outDir, 'fixture-detailed.html')
const compactHtmlPath = resolve(outDir, 'fixture-compact.html')
const overrideHtmlPath = resolve(outDir, 'fixture-override.html')
writeFileSync(detailedHtmlPath, htmlDetailed)
writeFileSync(compactHtmlPath, htmlCompact)
writeFileSync(overrideHtmlPath, htmlOverride)

const checks = []
function check(name, ok, detail) {
  checks.push({ name, ok: Boolean(ok) })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}
const MAX = (xs) => xs.length === 0 ? 0 : Math.max(...xs)
const MIN = (xs) => xs.length === 0 ? 0 : Math.min(...xs)
const near = (a, b, eps = 0.6) => Math.abs(a - b) <= eps
const bboxEqual = (a, b) => a !== null && b !== null && near(a.x, b.x, 0.1) && near(a.y, b.y, 0.1) && near(a.w, b.w, 0.1) && near(a.h, b.h, 0.1)
// v0.5.53：密度按钮在 .dshc-card-metrics 内、是最后一个子项、紧跟最后一个 chip；26×26。
const togglePlaced = c => c.toggleInMetrics === true && c.toggleLast === true && c.togglePrevIsLastChip === true
  && c.anchor !== null && near(c.anchor.w, 26) && near(c.anchor.h, 26)
// 同排：距末 chip 3px 且垂直居中；换行：落到下一行指标行左缘。
const toggleRow = c => (c.sameRow && near(c.gapAfterLast, 3) && near(c.anchorAbs.y + c.anchorAbs.h / 2, c.lastChipCy, 0.75))
  || (c.wrapped && c.metricsAbs !== null && near(c.anchorAbs.x, c.metricsAbs.x, 0.75))
// 26px 按钮（±3px 负外边距）不撑高 chip 行：实测行高 = 按行数推导的 chips-only 行高（≤208 窄卡 +1px）。
const metricsRowOk = c => c.metricsHeightDelta !== null && Math.abs(c.metricsHeightDelta) <= 0.75

const MEASURE = `(() => {
  const round = (n) => Math.round(n * 100) / 100
  const cards = [...document.querySelectorAll('.dshc-board-card')].map(card => {
    const cr = card.getBoundingClientRect()
    const q = (s) => card.querySelector(s)
    const toggle = q('.dshc-board-card-density-toggle')
    const tr = toggle?.getBoundingClientRect() ?? null
    const fr = q('.dshc-board-card-flags')?.getBoundingClientRect() ?? null
    const metricsEl = q('.dshc-card-metrics')
    const metrics = [...card.querySelectorAll('.dshc-card-metrics > .dshc-card-metric')]
    const mrects = metrics.map(el => el.getBoundingClientRect())
    const lastMetric = metrics.length > 0 ? metrics[metrics.length - 1] : null
    const lr = lastMetric?.getBoundingClientRect() ?? null
    const mr = metricsEl?.getBoundingClientRect() ?? null
    let metricOverlap = 0
    for (let i = 0; i < mrects.length; i += 1) for (let j = i + 1; j < mrects.length; j += 1) {
      const a = mrects[i], b = mrects[j]
      const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left)
      const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
      if (ox > 0.5 && oy > 0.5) metricOverlap += 1
    }
    const t = q('.dshc-board-card-title')
    const ts = t ? getComputedStyle(t) : null
    const cs = getComputedStyle(card)
    const chip = q('.dshc-ws-chip')
    const chipR = chip?.getBoundingClientRect() ?? null
    const bad = [...card.querySelectorAll('*')].filter(el => {
      const r = el.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0) return false
      return r.left < cr.left - 1 || r.right > cr.right + 1
    }).length
    const toggleInMetrics = toggle !== null && metricsEl !== null && toggle.parentElement === metricsEl
    const toggleLast = metricsEl !== null && toggle !== null && metricsEl.lastElementChild === toggle
    const togglePrevIsLastChip = toggle !== null && lastMetric !== null && toggle.previousElementSibling === lastMetric
    const sameRow = tr !== null && lr !== null && Math.abs((tr.top + tr.height / 2) - (lr.top + lr.height / 2)) <= 0.75
    const wrapped = tr !== null && lr !== null && tr.top >= lr.bottom - 0.6
    const gapAfterLast = tr !== null && lr !== null ? round(tr.left - lr.right) : null
    // 指标行应保持「chip 行」的自然高度：行数 × chip 高 + 行间 3px + 1px 底部 padding；
    // 26px 按钮以 -3px 负外边距参与，其所在行 20px（≤208 时 chip 19px → 该行 +1px）。
    const lineYs = []
    for (const item of [...mrects, ...(tr ? [{ cy: tr.top + tr.height / 2 }] : [])]) {
      const cy = item.top !== undefined ? item.top + item.height / 2 : item.cy
      if (!lineYs.some(y => Math.abs(y - cy) <= 1.5)) lineYs.push(cy)
    }
    const lineCount = lineYs.length
    const chipHeight = lr ? round(lr.height) : null
    const expectedMetricsHeight = lr !== null ? lineCount * lr.height + (lineCount - 1) * 3 + 1 + (tr ? Math.max(0, 20 - lr.height) : 0) : null
    const metricsHeightDelta = mr !== null && expectedMetricsHeight !== null ? round(mr.height - expectedMetricsHeight) : null
    return {
      id: card.dataset.taskId, status: card.dataset.status, density: card.dataset.density,
      rect: { x: round(cr.x), y: round(cr.y), w: round(cr.width), h: round(cr.height) },
      anchor: tr ? { x: round(tr.x - cr.x), y: round(tr.y - cr.y), w: round(tr.width), h: round(tr.height), right: round(cr.right - tr.right), top: round(tr.top - cr.top), cx: round(tr.x - cr.x + tr.width / 2), cy: round(tr.y - cr.top + tr.height / 2) } : null,
      anchorAbs: tr ? { x: round(tr.x), y: round(tr.y), w: round(tr.width), h: round(tr.height) } : null,
      metricsAbs: mr ? { x: round(mr.x), y: round(mr.y), w: round(mr.width), h: round(mr.height) } : null,
      lastChipCy: lr ? round(lr.top + lr.height / 2) : null,
      toggleInMetrics, toggleLast, togglePrevIsLastChip, sameRow, wrapped, gapAfterLast,
      metricsHeight: mr ? round(mr.height) : null, chipHeight, lineCount, metricsHeightDelta,
      flags: fr ? { right: round(cr.right - fr.right), top: round(fr.top - cr.y), w: round(fr.width), h: round(fr.height), overlapAnchor: tr !== null && Math.min(fr.right, tr.right) - Math.max(fr.left, tr.left) > 0.5 && Math.min(fr.bottom, tr.bottom) - Math.max(fr.top, tr.top) > 0.5 } : null,
      chipHeight: chipR ? round(chipR.height) : null,
      has: { top: q('.dshc-board-card-top') !== null, head: q('.dshc-board-card-head') !== null, metrics: q('.dshc-card-metrics') !== null, identity: q('.dshc-board-card-identity') !== null, review: q('.dshc-review-panel') !== null, timeline: q('.dshc-wtl-badge') !== null, activity: q('.dshc-activity') !== null, foot: q('.dshc-board-card-foot') !== null, actions: q('.dshc-board-card-actions') !== null, legacyCompact: q('.dshc-activity-compact') !== null || q('.dshc-board-card-compact-workspace') !== null },
      metrics: metrics.length, metricOverlap,
      style: { padding: cs.padding, gap: cs.gap, radius: cs.borderRadius, bg: cs.backgroundColor, borderTop: cs.borderTopWidth, titleFont: ts?.fontSize, titleLine: ts?.lineHeight, titleWeight: ts?.fontWeight, titleWidth: t ? round(t.getBoundingClientRect().width) : null },
      overflowX: card.scrollWidth - card.clientWidth,
      descendantOverflow: bad,
    }
  })
  return { cards, viewport: { w: innerWidth, h: innerHeight, sw: document.documentElement.scrollWidth }, boardDensity: document.querySelector('.dshc-board')?.dataset.density }
})()`

const chrome = await launchChrome({ port: Number(process.env.DSH_COMMANDER_DENSITY_PORT ?? '9881'), chromePath })
const report = { viewport: {}, summaries: {}, checks: [], shots: [] }
let detailed1440 = null, compact1440 = null

async function evaluate(expression) { return chrome.evaluate(expression) }
async function measure() { return evaluate(MEASURE) }
const URLS = { detailed: pathToFileURL(detailedHtmlPath).href, compact: pathToFileURL(compactHtmlPath).href, override: pathToFileURL(overrideHtmlPath).href }
async function loadSnapshot(density, width, height, theme) {
  await chrome.setMetrics({ width, height, deviceScaleFactor: 1 })
  await chrome.setTheme(theme)
  await chrome.navigate(URLS[density], 8)
  await sleep(120)
}

try {
  // ——— 1440 dark · detailed ———
  await loadSnapshot('detailed', 1440, 900, 'dark')
  detailed1440 = await measure()
  const d1440h = detailed1440.cards.map(c => Math.round(c.rect.h))
  check('1440 detailed renders 8 cards / 6 statuses', detailed1440.cards.length === 8 && new Set(detailed1440.cards.map(c => c.status)).size === 6, detailed1440.cards.map(c => c.status).join(','))
  check('1440 detailed heights 198–325 (with capability chip: running 278 → 301)', MIN(d1440h) >= 198 && MAX(d1440h) <= 325 && d1440h.includes(301) && d1440h.includes(325), d1440h.join(','))
  check('1440 detailed: toggle is last in .dshc-card-metrics after the last chip, 26×26, same-row gap 3 or wrapped left', detailed1440.cards.every(c => togglePlaced(c) && toggleRow(c)), JSON.stringify(detailed1440.cards.map(c => [c.id, c.sameRow, c.wrapped, c.gapAfterLast, c.metricsHeightDelta])))
  check('1440 detailed flags right inset = baseline 13px on all flagged cards', detailed1440.cards.filter(c => c.flags).length === 4 && detailed1440.cards.filter(c => c.flags).every(c => near(c.flags.right, 13)), JSON.stringify(detailed1440.cards.filter(c => c.flags).map(c => [c.id, c.flags.right])))
  check('1440 detailed: no horizontal overflow / descendant clip / flag-anchor overlap; metrics row height not grown', detailed1440.cards.every(c => c.overflowX <= 0.5 && c.descendantOverflow === 0 && c.metricOverlap === 0 && metricsRowOk(c) && (c.flags === null || c.flags.overlapAnchor === false)), JSON.stringify(detailed1440.cards.map(c => [c.id, c.overflowX, c.descendantOverflow, c.metricOverlap, c.metricsHeightDelta])))

  // ——— 单卡切换后的几何：用“只有 t-running=compact”的快照（= 详细态点击它之后的真实 React 输出）————
  await loadSnapshot('override', 1440, 900, 'dark')
  const pc = await measure()
  const preCard = detailed1440.cards.find(c => c.id === 't-running')
  const postCard = pc.cards.find(c => c.id === 't-running')
  check('single-card toggle result: card top & anchor screen bbox unchanged (Δ=0), height 301 → 144',
    postCard.density === 'compact' && postCard.rect.y === preCard.rect.y && bboxEqual(preCard.anchorAbs, postCard.anchorAbs) && Math.round(postCard.rect.h) === 144 && Math.round(preCard.rect.h) === 301,
    JSON.stringify({ before: preCard.anchorAbs, after: postCard.anchorAbs, h: [preCard.rect.h, postCard.rect.h] }))
  check('single-card compact does not move cards below or other columns in that snapshot',
    pc.cards.filter(c => c.id !== 't-running').every(c => Math.round(c.rect.h) === Math.round(detailed1440.cards.find(d => d.id === c.id).rect.h)),
    JSON.stringify(pc.cards.map(c => [c.id, Math.round(c.rect.h)])))
  check('post-toggle compact card hides the body & keeps top/head/metrics', !postCard.has.identity && !postCard.has.foot && !postCard.has.actions && postCard.has.metrics && postCard.has.top && postCard.has.head)

  // ——— global compact 1440 ———
  await loadSnapshot('compact', 1440, 900, 'dark')
  compact1440 = await measure()
  const c1440h = compact1440.cards.map(c => Math.round(c.rect.h))
  check('1440 compact heights 101–144 (with capability chip)', MIN(c1440h) >= 101 && MAX(c1440h) <= 144 && Math.max(...c1440h) < Math.min(...d1440h), c1440h.join(','))
  check('1440 compact keeps top + head + metrics on all cards; hides the rest', compact1440.cards.every(c => c.has.top && c.has.head && c.has.metrics && !c.has.identity && !c.has.review && !c.has.timeline && !c.has.activity && !c.has.foot && !c.has.actions && !c.has.legacyCompact), JSON.stringify(compact1440.cards.map(c => [c.id, c.has])))
  check('anchor card-relative bbox identical per card detailed ⇄ compact (max Δ = 0)', compact1440.cards.every(c => { const d = detailed1440.cards.find(x => x.id === c.id); return bboxEqual(d.anchor, c.anchor) }), JSON.stringify(compact1440.cards.map(c => [c.id, c.anchor])))
  check('1440 compact: toggle is last in .dshc-card-metrics after the last chip, 26×26, same-row gap 3 or wrapped left', compact1440.cards.every(c => togglePlaced(c) && toggleRow(c)))
  check('1440 compact flags right inset stays 13 (not shifted by the density button)', compact1440.cards.filter(c => c.flags).every(c => near(c.flags.right, 13)) && compact1440.cards.filter(c => c.flags).every(c => c.flags.overlapAnchor === false))
  check('detailed & compact share container styles (padding 12 / gap 6 / radius 10 / same title font)', compact1440.cards.every(c => { const d = detailed1440.cards.find(x => x.id === c.id); return c.style.padding === d.style.padding && c.style.gap === d.style.gap && c.style.radius === d.style.radius && c.style.bg === d.style.bg && c.style.borderTop === d.style.borderTop && c.style.titleFont === d.style.titleFont && c.style.titleLine === d.style.titleLine && c.style.titleWeight === d.style.titleWeight && c.chipHeight === d.chipHeight }), compact1440.cards[0].style.padding + ' / ' + compact1440.cards[0].style.gap + ' / ' + compact1440.cards[0].style.titleFont + ' / chip ' + compact1440.cards[0].chipHeight)
  check('1440 compact: no horizontal overflow / descendant clip / metric overlap; metrics row height not grown', compact1440.cards.every(c => c.overflowX <= 0.5 && c.descendantOverflow === 0 && c.metricOverlap === 0 && metricsRowOk(c)), JSON.stringify(compact1440.cards.map(c => [c.id, c.overflowX, c.descendantOverflow, c.metricOverlap, c.metricsHeightDelta])))
  check('compact keeps the exact same metric counts per card (review-1 = context+capability+priority+verdict = 4)',
    compact1440.cards.every(c => c.metrics === (detailed1440.cards.find(x => x.id === c.id)?.metrics ?? -1))
    && (compact1440.cards.find(c => c.id === 't-review-1')?.metrics ?? 0) === 4
    && (compact1440.cards.find(c => c.id === 't-running')?.metrics ?? 0) === 6,
    JSON.stringify(compact1440.cards.map(c => [c.id, c.metrics])))

  // ——— light 1440 ———
  await loadSnapshot('detailed', 1440, 900, 'light')
  const dLight = await measure()
  await loadSnapshot('compact', 1440, 900, 'light')
  const cLight = await measure()
  check('light theme: detailed/compact heights & toggle placement equal dark-theme layout',
    JSON.stringify(dLight.cards.map(c => Math.round(c.rect.h))) === JSON.stringify(d1440h)
    && JSON.stringify(cLight.cards.map(c => Math.round(c.rect.h))) === JSON.stringify(c1440h)
    && dLight.cards.every(c => togglePlaced(c) && toggleRow(c))
    && cLight.cards.every(c => togglePlaced(c) && toggleRow(c))
    && dLight.cards[0].style.bg !== detailed1440.cards[0].style.bg)

  // ——— 1024 dark: container query ≤208, wrapped flags top = 64 ———
  await loadSnapshot('detailed', 1024, 768, 'dark')
  const d1024 = await measure()
  await loadSnapshot('compact', 1024, 768, 'dark')
  const c1024 = await measure()
  check('1024 detailed heights 196–374 / compact 119–167 (≤208: chip 19px, toggle line 20px → +1px)', MIN(d1024.cards.map(c => c.rect.h)) >= 196 && MAX(d1024.cards.map(c => c.rect.h)) <= 374 && MIN(c1024.cards.map(c => c.rect.h)) >= 119 && MAX(c1024.cards.map(c => c.rect.h)) <= 167, `${d1024.cards.map(c => Math.round(c.rect.h)).join(',')} | ${c1024.cards.map(c => Math.round(c.rect.h)).join(',')}`)
  check('1024: toggle is last in .dshc-card-metrics after the last chip, 26×26, same-row gap 3 or wrapped left; equal per card in both densities', d1024.cards.every(c => togglePlaced(c) && toggleRow(c)) && c1024.cards.every(c => togglePlaced(c) && toggleRow(c)) && c1024.cards.every(c => bboxEqual(d1024.cards.find(x => x.id === c.id).anchor, c.anchor)), JSON.stringify(d1024.cards.map(c => [c.id, c.sameRow, c.wrapped, c.gapAfterLast])))
  check('1024 flags right inset still 13 / no overlap with anchor', d1024.cards.filter(c => c.flags).every(c => near(c.flags.right, 13) && c.flags.overlapAnchor === false) && c1024.cards.filter(c => c.flags).every(c => near(c.flags.right, 13) && c.flags.overlapAnchor === false))
  check('1024 title steps down to 14/19 and compact equals detailed', d1024.cards.every(c => c.style.titleFont === '14px' && c.style.titleLine === '19px') && c1024.cards.every(c => { const d = d1024.cards.find(x => x.id === c.id); return c.style.titleFont === d.style.titleFont && c.style.titleLine === d.style.titleLine && c.style.padding === d.style.padding && c.style.gap === d.style.gap }), d1024.cards[0].style.titleFont + '/' + d1024.cards[0].style.titleLine)
  check('1024: no horizontal overflow / descendant clip / metric overlap; metrics row height = chips-only layout', d1024.cards.concat(c1024.cards).every(c => c.overflowX <= 0.5 && c.descendantOverflow === 0 && c.metricOverlap === 0 && metricsRowOk(c)) && d1024.viewport.sw <= 1024 + 1 && c1024.viewport.sw <= 1024 + 1)

  // ——— forced widths 164/208/252 ———
  for (const target of [164, 208, 252]) {
    const inject = `(() => { const st = document.createElement('style'); st.id = 'density-forced'; st.textContent = ${JSON.stringify(forcedWidthCss(target))}; document.head.appendChild(st); return true })()`
    await loadSnapshot('detailed', 1440, 4200, 'dark')
    await evaluate(inject)
    await sleep(160)
    const dw = await measure()
    await loadSnapshot('compact', 1440, 4200, 'dark')
    await evaluate(inject)
    await sleep(160)
    const cw = await measure()
    check(`forced width ${target}: card width ≈ ${target}px, compact < detailed, no overflow`,
      near(dw.cards[0].rect.w, target, 1) && cw.cards.every(c => c.rect.h < (dw.cards.find(x => x.id === c.id)?.rect.h ?? 0)) && dw.cards.every(c => c.overflowX <= 0.5 && c.descendantOverflow === 0) && cw.cards.every(c => c.overflowX <= 0.5 && c.descendantOverflow === 0),
      `${dw.cards[0].rect.w} ${dw.cards.map(c => Math.round(c.rect.h)).join(',')} | ${cw.cards.map(c => Math.round(c.rect.h)).join(',')}`)
    check(`forced width ${target}: toggle is last in .dshc-card-metrics after the last chip, 26×26, same-row 3px or wrapped left, equal across densities`,
      dw.cards.every(c => togglePlaced(c) && toggleRow(c) && metricsRowOk(c)) && cw.cards.every(c => togglePlaced(c) && toggleRow(c) && metricsRowOk(c) && bboxEqual(dw.cards.find(x => x.id === c.id).anchor, c.anchor)),
      JSON.stringify(dw.cards.map(c => [c.id, c.sameRow, c.wrapped, c.gapAfterLast, c.metricsHeightDelta])))
    if (target <= 208) check(`forced width ${target}: title 14/19 (≤208 container query)`, dw.cards.every(c => c.style.titleFont === '14px' && c.style.titleLine === '19px') && cw.cards.every(c => c.style.titleFont === '14px' && c.style.titleLine === '19px'), dw.cards[0].style.titleFont + '/' + dw.cards[0].style.titleLine)
    report.summaries[`forced-${target}`] = { detailedHeights: dw.cards.map(c => Math.round(c.rect.h)), compactHeights: cw.cards.map(c => Math.round(c.rect.h)), cardWidth: dw.cards[0].rect.w }
  }

  // ——— screenshots (after) ———
  if (takeShots) {
    const shotDir = resolve(outDir, 'shots'); mkdirSync(shotDir, { recursive: true })
    for (const theme of ['dark', 'light']) {
      await loadSnapshot('detailed', 1440, 900, theme)
      writeFileSync(resolve(shotDir, `after-detailed-1440-${theme}.png`), await chrome.screenshot({ clip: { x: 0, y: 0, width: 1440, height: 900, scale: 1 } }))
      await loadSnapshot('compact', 1440, 900, theme)
      writeFileSync(resolve(shotDir, `after-compact-1440-${theme}.png`), await chrome.screenshot({ clip: { x: 0, y: 0, width: 1440, height: 900, scale: 1 } }))
    }
    await loadSnapshot('detailed', 1024, 768, 'dark')
    writeFileSync(resolve(shotDir, 'after-detailed-1024-dark.png'), await chrome.screenshot({ clip: { x: 0, y: 0, width: 1024, height: 768, scale: 1 } }))
    await loadSnapshot('compact', 1024, 768, 'dark')
    writeFileSync(resolve(shotDir, 'after-compact-1024-dark.png'), await chrome.screenshot({ clip: { x: 0, y: 0, width: 1024, height: 768, scale: 1 } }))
    report.shots = ['after-detailed-1440-dark.png', 'after-compact-1440-dark.png', 'after-detailed-1440-light.png', 'after-compact-1440-light.png', 'after-detailed-1024-dark.png', 'after-compact-1024-dark.png']
  }

  report.summaries['1440-dark'] = { detailedHeights: d1440h, compactHeights: c1440h, detailedAvg: +(d1440h.reduce((a, b) => a + b, 0) / 8).toFixed(1), compactAvg: +(c1440h.reduce((a, b) => a + b, 0) / 8).toFixed(1), anchors: [...new Set(detailed1440.cards.map(c => `${c.anchor.right}/${c.anchor.top}/${c.anchor.w}`))], flagsRight: [...new Set(detailed1440.cards.filter(c => c.flags).map(c => c.flags.right))] }
  report.summaries['1024-dark'] = { detailedHeights: d1024.cards.map(c => Math.round(c.rect.h)), compactHeights: c1024.cards.map(c => Math.round(c.rect.h)) }
  report.cards = { detailed1440: detailed1440.cards, compact1440: compact1440.cards }
  report.checks = checks
} finally {
  await chrome.close()
}
writeFileSync(resolve(outDir, 'result.json'), JSON.stringify(report, null, 2))
const failed = checks.filter(c => !c.ok)
console.log(`\n[density-unified] ${checks.length - failed.length}/${checks.length} checks passed → ${resolve(outDir, 'result.json')}`)
if (failed.length > 0) console.log('FAILED: ' + failed.map(c => c.name).join(' | '))
process.exit(failed.length === 0 ? 0 : 1)
