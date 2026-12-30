#!/usr/bin/env node
/**
 * 全状态列「统一任务卡」harness（真实 lib/client.js + jsdom）。
 * 覆盖五列（draft/proposed/queued/running/blocked/review/done）：
 * 顶行工作区 chip（颜色底 + 文件夹 icon + 文本）+ 右侧角标、独立标题、需求/会话两行属性网格、
 * review 的 round-well / 关键词 well、旧记录降级、各列原有脚注/能力/运行信息仍在。
 * 窄卡与暗/亮实际几何见 tools/dev/board-unified-shot.mjs（无头 Chrome）。
 * 用法：DSH_COMMANDER_HARNESS_MODULES=<dir> node board-unified-card.mjs [lib/client.js]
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
    console.error(`[board-unified-card] missing optional dependency "${name}": ${error.message}`)
    process.exit(2)
  }
}

const { JSDOM } = load('jsdom')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const htmlOut = process.argv.find(a => a.startsWith('--html='))?.slice('--html='.length)
const htmlOwnerOut = process.argv.find(a => a.startsWith('--html-owner='))?.slice('--html-owner='.length)
const htmlMissingOut = process.argv.find(a => a.startsWith('--html-missing='))?.slice('--html-missing='.length)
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
const checks = []
const check = (id, ok, detail = '') => {
  checks.push({ id, ok: Boolean(ok), detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail === '' ? '' : ` — ${detail}`}`)
}
const textOf = (node) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim()

const now = Date.now()
const at = (minutesAgo) => now - minutesAgo * 60_000
const cap = { status: 'applied', enabledCount: 2, disabledCount: 3 }
function task(id, status, extra = {}) {
  return {
    id, title: `任务 ${id}`, status, workspaceId: 'ws-a', workspaceIds: ['ws-a', 'ws-b'], priority: 'normal', round: 1,
    pendingContinue: false, primarySessionId: `sess-${id}`, primarySessionTitle: `会话 ${id}`,
    createdAt: at(60), statusEnteredAt: at(20), sessionCount: 1,
    acceptanceCount: 0, evidenceInsufficientCount: 0,
    lastActivityAt: at(20), updatedAt: at(20), capability: cap,
    dependsOn: [], waitingFor: [], gatingWaitingFor: [], dependencyEdges: [], blockingDownstream: 0,
    ready: false, hasPendingDependents: false, pendingDispatch: false,
    ...extra,
  }
}
const runtime = (() => {
  const startedAt = now - 120_000
  return {
    round: 1, startedAt, endedAt: now - 10_000, elapsedMs: 110_000, steps: 38, sessionRunning: false, sessionLive: false, turnStateKnown: true,
    roundTokens: 12_345, contextPct: 47, contextUsedTokens: 60_000, contextWindowTokens: 128_000,
  }
})()
const context = (pct) => ({ pct, usedTokens: Math.round(128_000 * pct / 100), windowTokens: 128_000 })
const reviewRound = {
  round: 1, isCurrent: true, sessionId: 'sess-t-review', sessionTitle: '会话 t-review', sessionMode: 'new',
  conclusionTags: [{ text: '当前结论', tone: 'positive' }], startedAt: at(20), endedAt: at(10),
  acceptanceTotal: 1, acceptanceEvidence: 1, hasReport: true,
}
const TIMELINE = {
  planTitle: '收紧任务卡行间距与边距', updatedAt: now - 60_000, progress: 1, status: 'done',
  parts: { done: 1, active: 0, pending: 0, blocked: 0 },
  stages: Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, title: `阶段 ${i + 1}`, status: 'done', progress: 1, weight: 1 })),
}
const ACTIVITY = {
  phase: 'tool', current: { callId: 'c1', name: 'read_image', detail: 'docs/shot.png', startedAt: now - 2_000, endedAt: now - 1_800, durationMs: 200, status: 'done' },
  recent: [{ callId: 'c1', name: 'read_image', detail: 'docs/shot.png', startedAt: now - 2_000, endedAt: now - 1_800, durationMs: 200, status: 'done' }],
  lastEventAt: now - 2_000, turnStartedAt: now - 60_000, lastReplyAt: now - 20_000, toolCalls: 1,
}
const baseTasks = () => [
  task('t-draft', 'draft', { title: '待派发：先确认范围', priority: 'high', workspaceId: 'ws-b', primarySessionId: 'sess-t-draft', sessionContext: context(35) }),
  // 待派发且没有会话信息：不显示上下文占比（用户：「待派发（如果已经有会话信息）」）。
  task('t-proposed', 'proposed', { title: '待派发：等待确认的提案', priority: 'low', primarySessionId: undefined, primarySessionTitle: undefined, capability: null }),
  task('t-queued', 'queued', { title: '排队中的任务', sessionContext: context(12) }),
  task('t-running', 'running', { title: '运行中的任务', runtime, sessionContext: context(47), roundStartedAt: at(30), roundEndedAt: at(10), createdAt: at(40), capability: { status: 'applied', enabledCount: 13, disabledCount: 177 } }),
  task('t-timeline', 'running', { title: '修复定位回报时重复出现的顶部说明条', runtime: { ...runtime, sessionRunning: true, sessionLive: true, activity: ACTIVITY }, sessionContext: context(47), workTimeline: TIMELINE, roundStartedAt: at(30), roundEndedAt: at(10), createdAt: at(40) }),
  task('t-blocked', 'blocked', { title: '受阻的任务', priority: 'urgent', sessionContext: context(52) }),
  task('t-review', 'review', { title: '待验收的统一卡', workspaceId: 'ws-b', round: 1, roundStartedAt: at(20), roundEndedAt: at(10), conclusionTags: [{ text: '当前结论', tone: 'positive' }], acceptanceCount: 1, reportOutcome: 'delivered', pendingDispatch: true, rounds: [reviewRound], sessionContext: context(61), capability: { status: 'applied', enabledCount: 23, disabledCount: 161 } }),
  task('t-review-four', 'review', { title: '待验收的四角标', round: 1, roundStartedAt: at(20), roundEndedAt: at(10), conclusionTags: [{ text: '四角标', tone: 'positive' }], acceptanceCount: 1, reportOutcome: 'delivered', pendingDispatch: true, pendingContinue: true, rounds: [{ ...reviewRound, sessionId: 'sess-t-review-four', sessionTitle: '会话 t-review-four' }], sessionContext: context(23) }),
  task('t-legacy', 'review', { title: '旧记录没有关键词', acceptanceCount: 2, reportOutcome: 'delivered', rounds: [], sessionContext: context(44) }),
  task('t-done', 'done', { title: '已验收的任务', acceptanceCount: 2, reportOutcome: 'delivered', sessionContext: context(71) }),
]
let state = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_commander', workspaceId: 'ws-a', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: {},
  workspaces: [{ id: 'ws-a', name: 'dsh-commander', path: '/tmp/a', allowed: true, summary: '', policy: 'inherit' }, { id: 'ws-b', name: 'Research', path: '/tmp/b', allowed: true, summary: '', policy: 'inherit' }],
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
const container = document.createElement('div')
document.body.appendChild(container)
const root = createRoot(container)
// v0.5.19：owner 角标与 runtime 角标可能同时出现。提供最小 foreignSessions owner 快照（无 foreign 卡），
// 先默认筛选（showAllSessions=false），最后再切「显示全部对话」验证组合布局。
const foreignSnapshot = { available: true, owner: true, cards: [] }
const fakeForeignSessions = { getSnapshot: () => foreignSnapshot, subscribe: () => () => {}, dismiss() {}, markRead: async () => {}, refresh() {}, dispose() {} }
await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t, foreignSessions: fakeForeignSessions })) })
await act(async () => { await Promise.resolve(); await Promise.resolve() })

const cardOf = (id) => container.querySelector(`.dshc-board-card[data-task-id="${id}"]`)
const cards = [...container.querySelectorAll('.dshc-board-card')]
if (htmlOut !== undefined) { (await import('node:fs')).writeFileSync(htmlOut, '<!doctype html>\n' + document.documentElement.outerHTML); console.log('html → ' + htmlOut) }
const topOf = (id) => cardOf(id)?.querySelector('.dshc-board-card-top')
const rowsOf = (id) => [...(cardOf(id)?.querySelectorAll('.dshc-board-card-identity-row') ?? [])]
const wsOf = (id) => topOf(id)?.querySelector('.dshc-ws-chip')
const headOf = (id) => cardOf(id)?.querySelector('.dshc-board-card-head')
const footOf = (id) => cardOf(id)?.querySelector('.dshc-board-card-foot')
const styleBlock = (selector) => { const at = STYLES.indexOf(`\n${selector} {`); return at < 0 ? '' : STYLES.slice(at, STYLES.indexOf('}', at)) }

check('五列十卡（含 3/4 角标 review 与 Timeline+activity 的 running 卡）全部渲染', cards.length === 10 && ['t-draft', 't-proposed', 't-queued', 't-running', 't-timeline', 't-blocked', 't-review', 't-review-four', 't-legacy', 't-done'].every(id => cardOf(id) !== null), String(cards.length))
check('所有状态列：顶行在工作区 chip 与角标，标题独立下一行', cards.every(card => {
  const top = card.querySelector('.dshc-board-card-top')
  const head = card.querySelector('.dshc-board-card-head')
  return top !== null && head !== null && top.contains(card.querySelector('.dshc-ws-chip')) && !head.contains(card.querySelector('.dshc-ws-chip'))
    && (top.compareDocumentPosition(head) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
}))
check('所有状态列：属性网格只有需求 / 会话两行，用 ICON + aria-label，不再有文字标签', cards.every(card => {
  const rows = [...card.querySelectorAll('.dshc-board-card-identity-row')]
  const reqIcon = rows[0]?.querySelector('.dshc-board-card-identity-icon[data-icon="requirement"]')
  const sessIcon = rows[1]?.querySelector('.dshc-board-card-identity-icon[data-icon="session"]')
  return rows.length === 2 && rows[0].dataset.kind === 'requirement' && rows[1].dataset.kind === 'session'
    && reqIcon?.getAttribute('role') === 'img' && reqIcon?.getAttribute('aria-label') === '需求'
    && sessIcon?.getAttribute('role') === 'img' && sessIcon?.getAttribute('aria-label') === '会话'
    && rows[0].querySelector('.dshc-board-card-identity-label') === null
    && rows[1].querySelector('.dshc-board-card-identity-label') === null
    && card.querySelector('.dshc-board-card-identity-row[data-kind="workspace"]') === null
}))
check('工作区 chip 保留颜色底 + 文件夹 icon + 文本（全列）；紧凑版 24px、左内边距 7px、icon 16px', cards.every(card => {
  const chip = card.querySelector('.dshc-board-card-top .dshc-ws-chip')
  return chip !== null && chip.dataset.tone !== undefined && chip.dataset.tone !== 'unknown'
    && chip.querySelector('.dshc-board-card-identity-icon[data-icon="workspace"]') !== null
    && textOf(chip).length > 0
}) && styleBlock('.dshc-ws-chip').includes('background: var(--dshc-ws-bg') && styleBlock('.dshc-ws-chip').includes('color: var(--dshc-ws-fg') && styleBlock('.dshc-board-card-top .dshc-ws-chip').includes('height: 24px;') && styleBlock('.dshc-board-card-top .dshc-ws-chip').includes('padding: 0 9px 0 7px;') && styleBlock('.dshc-board-card-top .dshc-ws-chip .dshc-board-card-identity-icon').includes('width: 16px; height: 16px;'))
check('顶行角标统一壳（非 verdict）：22px / radius6 / padding7 / 10px 650 / currentColor 13% 浅底', styleBlock('.dshc-board-card-top .dshc-board-card-flags > *').includes('height: 22px;') && styleBlock('.dshc-board-card-top .dshc-board-card-flags > *').includes('border-radius: 6px;') && styleBlock('.dshc-board-card-top .dshc-board-card-flags > *').includes('padding: 0 7px;') && styleBlock('.dshc-board-card-top .dshc-board-card-flags > *').includes('font-size: 10px;') && styleBlock('.dshc-board-card-top .dshc-board-card-flags > *').includes('font-weight: 650;') && styleBlock('.dshc-board-card-top .dshc-board-card-flags > *').includes('background: color-mix(in srgb, currentColor 13%, transparent);'))
check('v0.5.30 待确认/未读仍在顶行 flags（2 个）；verdict 已移出', (() => {
  const flags = cardOf('t-review')?.querySelector('.dshc-board-card-top .dshc-board-card-flags')
  return flags !== null && flags.dataset.flagCount === '2' && flags.querySelectorAll('.dshc-board-badge').length === 2 && textOf(flags).includes('待确认') && textOf(flags).includes('未读') && flags.querySelector('.dshc-concl-verdict') === null
})())
check('v0.5.30 review-four：flags 组 data-flag-count=3，含未读/待确认/继续派发；verdict 已移出', (() => {
  const flags = cardOf('t-review-four')?.querySelector('.dshc-board-card-top .dshc-board-card-flags')
  return flags !== null && flags.dataset.flagCount === '3' && flags.querySelectorAll('.dshc-board-badge').length === 3 && textOf(flags).includes('待确认') && textOf(flags).includes('继续派发') && flags.querySelector('.dshc-concl-verdict') === null
})())
check('顶行可整组换行（flex-wrap:wrap），flags 组带 margin-left:auto；不会拆成单个角标换行（4/5 个用网格）', styleBlock('.dshc-board-card-top').includes('flex-wrap: wrap;') && styleBlock('.dshc-board-card-top .dshc-board-card-flags').includes('margin-left: auto;') && STYLES.includes(".dshc-board-card-top .dshc-board-card-flags[data-flag-count='4'] { display: grid; grid-template-columns: repeat(2, auto); justify-content: end; }") && STYLES.includes(".dshc-board-card-top .dshc-board-card-flags[data-flag-count='5'] { display: grid; grid-template-columns: repeat(3, auto); justify-content: end; }"))
check('顶行工作区颜色随 workspace 变（两个 workspace tone 都非 unknown）', wsOf('t-review')?.dataset.tone !== undefined && wsOf('t-draft')?.dataset.tone !== undefined)
check('v0.5.30 review：verdict 在标题下指标带，不在顶行/评审面板；round-well 在属性网格之后', (() => {
  const card = cardOf('t-review')
  const metrics = card?.querySelector('.dshc-card-metrics')
  const verdict = metrics?.querySelector('.dshc-concl-verdict')
  const well = card?.querySelector('.dshc-round-well')
  const rows = rowsOf('t-review')
  const top = topOf('t-review')
  const head = headOf('t-review')
  const panel = card?.querySelector('.dshc-review-panel')
  return metrics !== undefined && metrics !== null && verdict !== undefined && verdict !== null
    && top?.contains(verdict) === false && head?.contains(verdict) === false && panel?.contains(verdict) === false
    && verdict.getAttribute('data-metric') === 'verdict'
    && well !== null && well.querySelector('.dshc-round-switch') !== null && well.querySelector('.dshc-round-well-label') !== null && well.querySelector('.dshc-round-state') !== null
    && (rows[1].compareDocumentPosition(well) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
})())
check('queued：既有「排队中」角标在顶行 flags；非 review 不渲染 verdict', (() => {
  const queued = cardOf('t-queued')?.querySelector('.dshc-board-card-top .dshc-board-badge[data-tone="queued"]')
  return queued !== null && textOf(queued) === '排队中'
    && ['t-draft', 't-proposed', 't-queued', 't-running', 't-blocked', 't-done'].every(id => cardOf(id)?.querySelector('.dshc-concl-verdict') === null)
})())
check('v0.5.28 标题独立：title 15/600/20 + 自然换行；卡 padding 12 / gap 6', cards.every(card => card.querySelector('.dshc-board-card-head .dshc-board-card-title') !== null && card.querySelector('.dshc-board-card-head .dshc-board-badge') === null) && STYLES.includes('font-size: 15px;') && !STYLES.includes('text-wrap: balance;') && STYLES.includes('padding: 12px;') && STYLES.includes('gap: 6px;'))
check('review 关键词 well：微标题/计数/list 已移除，chips 直接在外围框内；chip 无内描边', (() => {
  const kw = cardOf('t-review')?.querySelector('.dshc-concl-kw--board')
  return kw !== null && kw.querySelector('.dshc-concl-kw-head, .dshc-concl-kw-title, .dshc-concl-kw-count, .dshc-concl-kw-list') === null
    && kw.querySelectorAll(':scope > .dshc-concl-kw-chip').length === kw.querySelectorAll('.dshc-concl-kw-chip').length
    && !textOf(kw).includes('结论关键词')
    && styleBlock('.dshc-review-panel > .dshc-concl-kw--board').includes('padding: 0;') && !STYLES.includes('dshc-concl-kw-head')
    && !styleBlock('.dshc-concl-kw-chip').includes('box-shadow')
})())
check('v0.5.28 review panel 统一承载 round-well + 关键词（8px / 1px / 3% 表面）', styleBlock('.dshc-review-panel').includes('border-radius: 8px;') && styleBlock('.dshc-review-panel').includes('var(--dsw-alias-label-primary) 3%') && cardOf('t-review')?.querySelector('.dshc-review-panel .dshc-round-well') !== null)
check('旧记录无 conclusionTags：无关键词块、无空框，但仍有顶行 / 标题 / 两行属性 / verdict', (() => {
  const c = cardOf('t-legacy')
  return c !== null && c.querySelector('.dshc-concl-kw') === null && c.querySelector('.dshc-concl-kw--board') === null
    && c.querySelector('.dshc-board-card-top .dshc-ws-chip') !== null && c.querySelector('.dshc-card-metrics .dshc-concl-verdict') !== null
    && c.querySelectorAll('.dshc-board-card-identity-row').length === 2
})())
const metricsOf = (id) => cardOf(id)?.querySelector('.dshc-card-metrics')
const metricOf = (id, kind) => cardOf(id)?.querySelector(`.dshc-card-metrics .dshc-card-metric[data-metric="${kind}"]`)
check('各列 footer 保留 when；旧 footer 能力 span 已移除', cards.every(card => card.querySelector('.dshc-board-card-when') !== null) && cards.every(card => card.querySelector('.dshc-board-card-cap') === null))
check('v0.5.47 元信息行能力数量：只显示已启用数 13、23，无总数/斜杠；aria 为语义摘要（无原生 title）', textOf(metricOf('t-running', 'capability')) === '13'
  && metricOf('t-running', 'capability')?.getAttribute('aria-label') === '能力 13 项'
  && metricOf('t-running', 'capability')?.getAttribute('title') === null
  && textOf(metricOf('t-review', 'capability')) === '23'
  && metricOf('t-review', 'capability')?.getAttribute('aria-label') === '能力 23 项'
  && metricOf('t-review', 'capability')?.getAttribute('title') === null
  && metricOf('t-running', 'capability')?.getAttribute('aria-label')?.includes('/') === false
  && metricOf('t-running', 'capability')?.getAttribute('aria-label')?.includes('177') === false
  && metricOf('t-running', 'capability')?.querySelector('.dshc-card-metric-icon svg path')?.getAttribute('d') === 'M12 2.2 14.1 9.9 21.8 12 14.1 14.1 12 21.8 9.9 14.1 2.2 12 9.9 9.9Z'
  && metricOf('t-running', 'capability')?.querySelector('.dshc-card-metric-icon svg rect') === null,
  `${textOf(metricOf('t-running', 'capability'))} | ${textOf(metricOf('t-review', 'capability'))}`)
check('v0.5.47 能力数量所有有数据状态都显示（只显示已启用数 2；含 done / draft / queued / blocked），缺数据隐藏', ['t-draft', 't-queued', 't-timeline', 't-blocked', 't-review-four', 't-legacy', 't-done'].every(id => textOf(metricOf(id, 'capability')) === '2')
  && metricOf('t-proposed', 'capability') === null
  && cards.every(card => card.querySelector('.dshc-board-card-foot [data-metric="capability"]') === null))
check('v0.5.28 运行中卡：body 指标带五项（时间/步数/用量/上下文/优先级），无旧顶行角标', ['t-running', 't-timeline'].every(id => {
  const card = cardOf(id)
  const metrics = metricsOf(id)
  const head = card?.querySelector('.dshc-board-card-head')
  const identity = card?.querySelector('.dshc-board-card-identity')
  const run = metricOf(id, 'duration')?.querySelector('.dshc-board-card-run')
  const steps = metricOf(id, 'steps')?.querySelector('.dshc-board-card-steps')
  const token = metricOf(id, 'tokens')?.querySelector('.dshc-board-card-tokens')
  const context = metricOf(id, 'context')
  const capability = metricOf(id, 'capability')
  const priority = metricOf(id, 'priority')
  return metrics !== null && metrics !== undefined && head !== null && identity !== null
    && (head.compareDocumentPosition(metrics) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    && (metrics.compareDocumentPosition(identity) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    && run !== null && run !== undefined && /^\d+:\d{2}(?::\d{2})?$/u.test(textOf(run)) && run.getAttribute('data-running') === 'false'
    && steps !== null && steps !== undefined && textOf(steps) === '38'
    && metricOf(id, 'steps')?.getAttribute('aria-label')?.includes('38 步') === true
    && token !== null && token !== undefined && textOf(token) === '0.01M'
    && metricOf(id, 'tokens')?.getAttribute('aria-label')?.includes('12,345 tokens') === true
    && metricOf(id, 'tokens')?.getAttribute('aria-label')?.includes('128,000 tokens') === false
    && metricOf(id, 'tokens')?.getAttribute('title') === null
    && textOf(context) === '47%' && context?.getAttribute('aria-label')?.includes('最近一次请求 60,000 / 128,000 tokens') === true
    && textOf(capability) === (id === 't-running' ? '13' : '2')
    && textOf(priority) === 'P2' && priority?.getAttribute('aria-label') === '优先级：P2'
    && metricOf(id, 'tokens')?.querySelector('svg') !== null && metricOf(id, 'priority')?.querySelector('svg') === null
    && metricOf(id, 'priority')?.querySelector('.dshc-card-metric-icon') === null
    && card?.querySelector('.dshc-board-card-top .dshc-board-card-run-badge') === null
    && footOf(id)?.querySelector('.dshc-board-card-run') === null && footOf(id)?.querySelector('.dshc-board-card-steps') === null
}))
check('v0.5.28：非 running 卡无 runtime 指标；Timeline + activity 仍保留', cards.filter(card => !['t-running', 't-timeline'].includes(card.dataset.taskId)).every(card => card.querySelector('.dshc-board-card-run') === null && card.querySelector('.dshc-board-card-steps') === null) && cardOf('t-timeline')?.querySelector('.dshc-wtl-badge') !== null && cardOf('t-timeline')?.querySelector('.dshc-activity') !== null)
check('v0.5.28：顶行 flags 不再包含 runtime badge', cards.every(card => card.querySelector('.dshc-board-card-top .dshc-board-card-run-badge') === null))
check('v0.5.31 优先级四档：data-level 与 P 级文案/tooltip 对应，且无旗帜图标', [
  ['t-draft', 'high', 'P1'], ['t-proposed', 'low', 'P3'], ['t-blocked', 'urgent', 'P0'], ['t-running', 'normal', 'P2'],
].every(([id, level, label]) => {
  const metric = metricOf(id, 'priority')
  return metric?.dataset.level === level && metric?.dataset.priority === level && textOf(metric) === label && metric?.getAttribute('aria-label') === `优先级：${label}` && metric?.getAttribute('title') === null
    && metric?.querySelector('svg') === null && metric?.querySelector('.dshc-card-metric-icon') === null
}))
check('v0.5.28 tokens 用堆叠令牌图标（ellipse），上下文仍是双圆环', metricOf('t-running', 'tokens')?.querySelector('ellipse') !== null && metricOf('t-running', 'context')?.querySelectorAll('circle').length === 2)
check('v0.5.29 除纯文本 priority 外，每个指标图标都包在 .dshc-card-metric-icon 居中 wrapper 内', cards.every(card => [...card.querySelectorAll('.dshc-card-metric')].filter(metric => metric.dataset.metric !== 'priority').every(metric => {
  const icon = metric.querySelector(':scope > .dshc-card-metric-icon')
  return icon !== null && icon.querySelector(':scope > svg') !== null
})))
const expectedContexts = {
  't-draft': '35%', 't-queued': '12%', 't-running': '47%', 't-timeline': '47%',
  't-blocked': '52%', 't-review': '61%', 't-review-four': '23%', 't-legacy': '44%', 't-done': '71%',
}
check('v0.5.28 全状态有会话的卡：上下文圆环指标在 body 指标带内', cards.every(card => {
  const id = card.dataset.taskId
  const context = metricOf(id, 'context')
  const metrics = metricsOf(id)
  if (id === 't-proposed') return context === null
  const expected = expectedContexts[id]
  return expected !== undefined && textOf(context) === expected
    && context?.getAttribute('aria-label')?.includes('最近一次请求') === true
    && context?.getAttribute('aria-label')?.includes(`会话上下文已用 ${expected.slice(0, -1)}%`) === true
    && metrics !== null && metrics !== undefined && context !== null && context !== undefined
    && metrics.contains(context)
}))
check('v0.5.28：待派发无会话不渲染上下文；非运行中不渲染本轮 token；所有卡有优先级指标', cardOf('t-proposed')?.querySelector('.dshc-card-metrics [data-metric="context"]') === null
  && cards.filter(card => !['t-running', 't-timeline'].includes(card.dataset.taskId)).every(card => card.querySelector('.dshc-card-metrics [data-metric="tokens"]') === null)
  && cards.every(card => card.querySelector('.dshc-card-metrics [data-metric="priority"]') !== null))
check('v0.5.38：第 1 轮也在 footer 同一位置显示「第 1 轮」；轮次不在会话行；review round-switch 仍用 review-panel 的 round-well', (() => {
  const roundOne = ['t-draft', 't-proposed', 't-queued', 't-running', 't-timeline', 't-blocked', 't-done', 't-legacy']
  const footerRoundOk = roundOne.every(id => {
    const tag = footOf(id)?.querySelector('.dshc-round-metric[data-kind="round"]')
    return tag?.textContent === '第 1 轮' && tag.getAttribute('title') === '第 1 轮' && tag.getAttribute('data-current') === null
  })
  const noIdentityRound = roundOne.every(id => rowsOf(id)[1]?.querySelector('.dshc-board-card-identity-status[data-kind="round"]') === null)
  const reviewWell = cardOf('t-review')?.querySelector('.dshc-review-panel .dshc-round-well .dshc-round-label')?.textContent === '第 1 轮'
  const switchNoFooterRound = cardOf('t-review')?.querySelector('.dshc-board-card-foot [data-kind="round"]') === null
    && cardOf('t-review-four')?.querySelector('.dshc-board-card-foot [data-kind="round"]') === null
  return footerRoundOk && noIdentityRound && reviewWell && switchNoFooterRound
})(), ['t-done', 't-running', 't-review'].map(id => `${id}:${footOf(id)?.querySelector('[data-kind="round"]')?.textContent ?? '-'}`).join(','))
check('v0.5.28：body 指标带/胶囊样式存在，窄卡不再靠旧 13.5 标题规则', STYLES.includes('.dshc-card-metrics {') && STYLES.includes('.dshc-card-metric {') && STYLES.includes('.dshc-review-panel {') && STYLES.includes('.dshc-card-metric[data-metric=\'tokens\']') && STYLES.includes('.dshc-card-metric[data-metric=\'priority\'][data-level=\'urgent\']'))
check('v0.5.28：footer 仍可换行，旧能力 span 已移出；运行指标已移入 body', styleBlock('.dshc-board-card-foot').includes('flex-wrap: wrap;') && (() => {
  const f = footOf('t-running'); const when = f?.querySelector('.dshc-board-card-when')
  return when !== null && when !== undefined && f?.querySelector('.dshc-board-card-cap') === null && f?.querySelector('.dshc-board-card-run') === null && f?.querySelector('.dshc-board-card-steps') === null
})())

// v0.5.19：切「显示全部对话」→ owner 角标 + runtime 角标同时在运行中卡顶行；只多一个 owner（共 2 个），不能变 orphan。
const filterToggle = container.querySelector('.dshc-board-filter-toggle')
await act(async () => { filterToggle?.click() })
const showAllInput = container.querySelector('.dshc-board-filter-show-all input[type="checkbox"]')
await act(async () => { showAllInput?.click() })
await act(async () => { await Promise.resolve(); await Promise.resolve() })
const ownerRunFlags = topOf('t-running')?.querySelector('.dshc-board-card-flags')
check('v0.5.28 owner 仍可加到运行中卡 flags；runtime 不再占用 flags', ownerRunFlags?.dataset.flagCount === '1' && ownerRunFlags?.children.length === 1 && ownerRunFlags?.children[0]?.getAttribute('data-tone') === 'commander' && ownerRunFlags?.querySelector('.dshc-board-card-run-badge') === null)
check('v0.5.30 owner 角标：review 卡 flags 2→3 / 3→4（verdict 已移出，网格规则由 flagCount 驱动）', cardOf('t-review')?.querySelector('.dshc-board-card-flags')?.dataset.flagCount === '3' && cardOf('t-review-four')?.querySelector('.dshc-board-card-flags')?.dataset.flagCount === '4')
if (htmlOwnerOut !== undefined) { (await import('node:fs')).writeFileSync(htmlOwnerOut, '<!doctype html>\n' + document.documentElement.outerHTML); console.log('html owner → ' + htmlOwnerOut) }

// v0.5.25：store 推送新 runtime（整行 task.updated 的本地等价）后，两项数字实时换字；缺失字段只换成 — 占位。
const pushTasks = async (tasks) => {
  await act(async () => {
    state = { ...state, tasks }
    for (const listener of [...listeners]) listener()
    await Promise.resolve()
  })
}
await pushTasks(state.tasks.map(t => t.id === 't-running' && t.runtime !== undefined
  ? { ...t, runtime: { ...t.runtime, steps: 39, roundTokens: 13_100, contextPct: 48, contextUsedTokens: 61_440, contextWindowTokens: 128_000 } }
  : t))
check('v0.5.28 实时刷新：步骤 39 / 本轮 0.01M（13,100）/ 上下文 48% 随 store 更新立即重绘', textOf(cardOf('t-running')?.querySelector('.dshc-card-metric[data-metric="steps"] .dshc-board-card-steps')) === '39'
  && textOf(cardOf('t-running')?.querySelector('.dshc-card-metric[data-metric="tokens"] .dshc-board-card-tokens')) === '0.01M'
  && textOf(cardOf('t-running')?.querySelector('.dshc-card-metric[data-metric="context"]')) === '48%')
await pushTasks(state.tasks.map(t => t.id === 't-review' && t.sessionContext !== undefined
  ? { ...t, sessionContext: { ...t.sessionContext, pct: 62 } }
  : t))
check('v0.5.28 实时刷新：非运行中卡随 sessionContext 整行更新立即重绘', textOf(cardOf('t-review')?.querySelector('.dshc-card-metric[data-metric="context"]')) === '62%')
await pushTasks(state.tasks.map(t => t.id === 't-done' ? { ...t, sessionContext: undefined } : t))
check('v0.5.28 旧 Host / 无 sessionContext：非运行中卡不渲染上下文指标', cardOf('t-done')?.querySelector('.dshc-card-metric[data-metric="context"]') === null)
await pushTasks(state.tasks.map(t => t.id === 't-timeline' && t.runtime !== undefined
  ? {
      ...t,
      sessionContext: undefined,
      runtime: {
        round: t.runtime.round, startedAt: t.runtime.startedAt, endedAt: t.runtime.endedAt, elapsedMs: t.runtime.elapsedMs, steps: 38,
        sessionRunning: true, sessionLive: true, turnStateKnown: true,
        activity: t.runtime.activity,
      },
    }
  : t))
check('v0.5.28 无数据分支：缺 token/context 不渲染，时间/步数/Timeline/activity 仍完整', (() => {
  const card = cardOf('t-timeline')
  return card !== null && card !== undefined
    && card.querySelector('.dshc-card-metric[data-metric="tokens"]') === null
    && card.querySelector('.dshc-card-metric[data-metric="context"]') === null
    && card.querySelector('.dshc-card-metric[data-metric="duration"] .dshc-board-card-run') !== null
    && card.querySelector('.dshc-card-metric[data-metric="steps"] .dshc-board-card-steps') !== null
    && card.querySelector('.dshc-card-metric[data-metric="priority"]') !== null
    && card.querySelector('.dshc-card-metric[data-metric="capability"]') !== null
    && card.querySelector('.dshc-wtl-badge') !== null && card.querySelector('.dshc-activity') !== null
})())
if (htmlMissingOut !== undefined) { (await import('node:fs')).writeFileSync(htmlMissingOut, '<!doctype html>\n' + document.documentElement.outerHTML); console.log('html missing → ' + htmlMissingOut) }
const compactToggle = cardOf('t-running')?.querySelector('[data-action="toggle-density"]')
await act(async () => { compactToggle?.click() })
check('v0.5.45 compact：保留顶行 + 标题 + 指标胶囊行，身份/底行/活动收起', (() => {
  const card = cardOf('t-running')
  return card?.dataset.density === 'compact'
    && card.querySelector('.dshc-board-card-top') !== null
    && card.querySelector('.dshc-card-metrics .dshc-board-card-density-toggle') !== null
    && card.querySelector('.dshc-card-metrics') !== null
    && card.querySelector('.dshc-card-metric[data-metric="duration"]') !== null
    && card.querySelector('.dshc-card-metric[data-metric="priority"]') !== null
    && card.querySelector('.dshc-board-card-identity') === null
    && card.querySelector('.dshc-board-card-foot') === null
    && card.querySelector('.dshc-activity') === null
})())

const failed = checks.filter(c => !c.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
if (failed.length) console.log('FAILED: ' + failed.map(c => c.id).join(' | '))
await act(async () => { root.unmount() })
process.exit(failed.length === 0 ? 0 : 1)
