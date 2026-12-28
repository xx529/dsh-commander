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
  task('t-proposed', 'proposed', { title: '待派发：等待确认的提案', priority: 'low', primarySessionId: undefined, primarySessionTitle: undefined }),
  task('t-queued', 'queued', { title: '排队中的任务', sessionContext: context(12) }),
  task('t-running', 'running', { title: '运行中的任务', runtime, sessionContext: context(47), roundStartedAt: at(30), roundEndedAt: at(10), createdAt: at(40) }),
  task('t-timeline', 'running', { title: '修复定位回报时重复出现的顶部说明条', runtime: { ...runtime, sessionRunning: true, sessionLive: true, activity: ACTIVITY }, sessionContext: context(47), workTimeline: TIMELINE, roundStartedAt: at(30), roundEndedAt: at(10), createdAt: at(40) }),
  task('t-blocked', 'blocked', { title: '受阻的任务', priority: 'urgent', sessionContext: context(52) }),
  task('t-review', 'review', { title: '待验收的统一卡', workspaceId: 'ws-b', round: 1, roundStartedAt: at(20), roundEndedAt: at(10), conclusionTags: [{ text: '当前结论', tone: 'positive' }], acceptanceCount: 1, reportOutcome: 'delivered', pendingDispatch: true, rounds: [reviewRound], sessionContext: context(61) }),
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
check('顶行角标统一壳（紧凑版）：flags 与 verdict 同一 22px / radius6 / padding7 / 10px 650 / currentColor 13% 浅底', styleBlock('.dshc-board-card-top .dshc-board-card-flags > *').includes('height: 22px;') && styleBlock('.dshc-board-card-top .dshc-board-card-flags > *').includes('border-radius: 6px;') && styleBlock('.dshc-board-card-top .dshc-board-card-flags > *').includes('padding: 0 7px;') && styleBlock('.dshc-board-card-top .dshc-board-card-flags > *').includes('font-size: 10px;') && styleBlock('.dshc-board-card-top .dshc-board-card-flags > *').includes('font-weight: 650;') && styleBlock('.dshc-board-card-top .dshc-board-card-flags > *').includes('background: color-mix(in srgb, currentColor 13%, transparent);') && styleBlock('.dshc-concl-verdict').includes('height: 22px;'))
check('待确认/未读/verdict 同时存在（3 个角标）且都在顶行 flags；data-flag-count=3', (() => {
  const flags = cardOf('t-review')?.querySelector('.dshc-board-card-top .dshc-board-card-flags')
  return flags !== null && flags.dataset.flagCount === '3' && flags.querySelectorAll('.dshc-concl-verdict, .dshc-board-badge').length === 3 && textOf(flags).includes('待确认') && textOf(flags).includes('未读') && flags.querySelector('.dshc-concl-verdict') !== null
})())
check('4 角标 review：flags 组 data-flag-count=4，含 verdict/未读/待确认/继续派发', (() => {
  const flags = cardOf('t-review-four')?.querySelector('.dshc-board-card-top .dshc-board-card-flags')
  return flags !== null && flags.dataset.flagCount === '4' && flags.querySelectorAll('.dshc-concl-verdict, .dshc-board-badge').length === 4 && textOf(flags).includes('待确认') && textOf(flags).includes('继续派发')
})())
check('顶行可整组换行（flex-wrap:wrap），flags 组带 margin-left:auto；不会拆成单个角标换行（4/5 个用网格）', styleBlock('.dshc-board-card-top').includes('flex-wrap: wrap;') && styleBlock('.dshc-board-card-top .dshc-board-card-flags').includes('margin-left: auto;') && STYLES.includes(".dshc-board-card-top .dshc-board-card-flags[data-flag-count='4'] { display: grid; grid-template-columns: repeat(2, auto); justify-content: end; }") && STYLES.includes(".dshc-board-card-top .dshc-board-card-flags[data-flag-count='5'] { display: grid; grid-template-columns: repeat(3, auto); justify-content: end; }"))
check('顶行工作区颜色随 workspace 变（两个 workspace tone 都非 unknown）', wsOf('t-review')?.dataset.tone !== undefined && wsOf('t-draft')?.dataset.tone !== undefined)
check('review：verdict 角标在顶行 flags，head 只有标题；round-well 在属性网格之后', (() => {
  const card = cardOf('t-review')
  const verdict = card?.querySelector('.dshc-concl-verdict')
  const well = card?.querySelector('.dshc-round-well')
  const rows = rowsOf('t-review')
  const top = topOf('t-review')
  const head = headOf('t-review')
  return verdict !== null && top?.contains(verdict) && !head?.contains(verdict)
    && well !== null && well.querySelector('.dshc-round-switch') !== null && well.querySelector('.dshc-round-well-label') !== null && well.querySelector('.dshc-round-state') !== null
    && (rows[1].compareDocumentPosition(well) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
})())
check('queued：既有「排队中」角标在顶行 flags；非 review 不渲染 verdict', (() => {
  const queued = cardOf('t-queued')?.querySelector('.dshc-board-card-top .dshc-board-badge[data-tone="queued"]')
  return queued !== null && textOf(queued) === '排队中'
    && ['t-draft', 't-proposed', 't-queued', 't-running', 't-blocked', 't-done'].every(id => cardOf(id)?.querySelector('.dshc-concl-verdict') === null)
})())
check('标题独立：每张卡 title 在 head 内，紧凑版 font-size 13.5px/600；卡 gap 3 / padding 8 10', cards.every(card => card.querySelector('.dshc-board-card-head .dshc-board-card-title') !== null && card.querySelector('.dshc-board-card-head .dshc-board-badge') === null) && styleBlock('.dshc-board-card-title').includes('font-size: 13.5px; font-weight: 600;') && styleBlock('.dshc-board-card').includes('gap: 3px; padding: 8px 10px;'))
check('review 关键词 well：微标题/计数/list 已移除，chips 直接在外围框内；chip 无内描边', (() => {
  const kw = cardOf('t-review')?.querySelector('.dshc-concl-kw--board')
  return kw !== null && kw.querySelector('.dshc-concl-kw-head, .dshc-concl-kw-title, .dshc-concl-kw-count, .dshc-concl-kw-list') === null
    && kw.querySelectorAll(':scope > .dshc-concl-kw-chip').length === kw.querySelectorAll('.dshc-concl-kw-chip').length
    && !textOf(kw).includes('结论关键词')
    && styleBlock('.dshc-concl-kw--board').includes('padding: 3px 6px;') && !STYLES.includes('dshc-concl-kw-head')
    && !styleBlock('.dshc-concl-kw-chip').includes('box-shadow')
})())
check('review round-well 与关键词 well 同款 8px / 1px / 3% 表面', styleBlock('.dshc-round-well').includes('border-radius: 8px;') && styleBlock('.dshc-round-well').includes('var(--dsw-alias-label-primary) 3%') && styleBlock('.dshc-concl-kw--board').includes('border-radius: 8px;') && styleBlock('.dshc-concl-kw--board').includes('var(--dsw-alias-label-primary) 3%'))
check('旧记录无 conclusionTags：无关键词块、无空框，但仍有顶行 / 标题 / 两行属性 / verdict', (() => {
  const c = cardOf('t-legacy')
  return c !== null && c.querySelector('.dshc-concl-kw') === null && c.querySelector('.dshc-concl-kw--board') === null
    && c.querySelector('.dshc-board-card-top .dshc-ws-chip') !== null && c.querySelector('.dshc-concl-verdict') !== null
    && c.querySelectorAll('.dshc-board-card-identity-row').length === 2
})())
check('各列原有脚注/能力保留：所有卡有 when + cap；running 的 run + steps 不再在 footer', cards.every(card => card.querySelector('.dshc-board-card-when') !== null && card.querySelector('.dshc-board-card-cap') !== null) && ['t-running', 't-timeline'].every(id => {
  const f = footOf(id)
  return f?.querySelector('.dshc-board-card-when') !== null && f?.querySelector('.dshc-board-card-cap') !== null && f?.querySelector('.dshc-board-card-run') === null && f?.querySelector('.dshc-board-card-steps') === null
}))
check('v0.5.19 运行中卡：计时 + 步数在顶行 flags（单个统一壳 badge，data-flag-count=1）', ['t-running', 't-timeline'].every(id => {
  const flags = topOf(id)?.querySelector('.dshc-board-card-flags')
  const badge = flags?.querySelector('.dshc-board-card-run-badge')
  const run = badge?.querySelector('.dshc-board-card-run')
  const steps = badge?.querySelector('.dshc-board-card-steps')
  return flags?.dataset.flagCount === '1' && flags.children.length === 1 && badge?.classList.contains('dshc-board-badge') === true
    && run !== null && /^\d+:\d{2}(?::\d{2})?$/u.test(textOf(run)) && steps !== null && /\d+\s*步/u.test(textOf(steps))
    && badge?.getAttribute('title') !== null && badge?.querySelector('.dshc-board-card-run-sep') !== null
}))
check('v0.5.19：非 running 卡不出现 runtime 角标；t-timeline 的 Timeline + activity 仍保留', cards.filter(card => !['t-running', 't-timeline'].includes(card.dataset.taskId)).every(card => card.querySelector('.dshc-board-card-run-badge') === null && card.querySelector('.dshc-board-card-run') === null && card.querySelector('.dshc-board-card-steps') === null) && cardOf('t-timeline')?.querySelector('.dshc-wtl-badge') !== null && cardOf('t-timeline')?.querySelector('.dshc-activity') !== null)
check('v0.5.19：runtime badge 走同一顶行统一壳（无独立 height/padding/font 规则）', styleBlock('.dshc-board-card-top .dshc-board-card-flags > *').includes('height: 22px; padding: 0 7px; border-radius: 6px;') && STYLES.includes('.dshc-board-card-run-badge { color: var(--dsw-alias-label-secondary); }') && STYLES.includes('.dshc-board-card-top .dshc-board-card-flags > .dshc-board-card-run-badge { padding: 0 3px; gap: 2px; }'))
check('v0.5.26 运行中卡：顶行角标只追加本轮数值 12.3k，会话标题之后是 47%', ['t-running', 't-timeline'].every(id => {
  const card = cardOf(id)
  const token = card?.querySelector('.dshc-board-card-run-badge .dshc-board-card-tokens')
  const runBadge = card?.querySelector('.dshc-board-card-run-badge')
  const context = card?.querySelector('.dshc-board-card-identity-row[data-kind="session"] .dshc-board-card-context')
  const sessionField = card?.querySelector('.dshc-board-card-identity-row[data-kind="session"] .dshc-board-card-field')
  const head = card?.querySelector('.dshc-board-card-head')
  return textOf(token) === '12.3k' && token?.dataset.known === 'true'
    && runBadge?.getAttribute('title')?.includes('本轮 12,345 tokens') === true
    && textOf(context) === '47%' && context?.dataset.known === 'true'
    && context?.getAttribute('title')?.includes('最近一次请求 60k / 128k tokens') === true
    && context?.getAttribute('aria-label')?.includes('会话上下文已用 47%') === true
    && sessionField !== null && sessionField !== undefined && context !== null && context !== undefined
    && (sessionField.compareDocumentPosition(context) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    && head?.querySelector('.dshc-board-card-context') === null
}))
const expectedContexts = {
  't-draft': '35%', 't-queued': '12%', 't-running': '47%', 't-timeline': '47%',
  't-blocked': '52%', 't-review': '61%', 't-review-four': '23%', 't-legacy': '44%', 't-done': '71%',
}
check('v0.5.27 全状态有会话的卡：会话标题后显示当前会话上下文占比（待派发/运行中/受阻/待验收/已验收）', cards.every(card => {
  const id = card.dataset.taskId
  const context = card.querySelector('.dshc-board-card-identity-row[data-kind="session"] .dshc-board-card-context')
  const field = card.querySelector('.dshc-board-card-identity-row[data-kind="session"] .dshc-board-card-field')
  if (id === 't-proposed') return context === null
  const expected = expectedContexts[id]
  return expected !== undefined && textOf(context) === expected && context?.dataset.known === 'true'
    && context?.getAttribute('title')?.includes('最近一次请求') === true
    && context?.getAttribute('aria-label')?.includes(`会话上下文已用 ${expected.slice(0, -1)}%`) === true
    && field !== null && context !== null
    && (field.compareDocumentPosition(context) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
}))
check('v0.5.27：待派发无会话信息不显示上下文占比；非运行中卡仍不渲染本轮 token', cardOf('t-proposed')?.querySelector('.dshc-board-card-context') === null
  && cards.filter(card => !['t-running', 't-timeline'].includes(card.dataset.taskId)).every(card => card.querySelector('.dshc-board-card-tokens') === null))
check('非 review 列保留 round 状态在会话行右侧；review 使用 round-well', rowsOf('t-done')[1]?.querySelector('.dshc-board-card-identity-status[data-kind="round"]') !== null && rowsOf('t-review')[1]?.querySelector('.dshc-board-card-identity-status[data-kind="round"]') === null)
check('窄卡 CSS：不再隐藏时间；208/185 收字号/控件但不丢信息', !STYLES.includes(".dshc-board-card-when, .dshc-board-card-sep[data-when-sep='true'] { display: none; }") && STYLES.includes('.dshc-board-card-title { font-size: 13.5px; }') && STYLES.includes('.dshc-round-step { width: 20px; height: 20px; }') && STYLES.includes('.dshc-board-card-icon { width: 20px; height: 20px; }'))
check('footer/run-group 全列可换行，time → cap DOM 顺序；run 计时/步数已在顶行 flags', styleBlock('.dshc-board-card-foot').includes('flex-wrap: wrap;') && styleBlock('.dshc-board-card-run-group').includes('flex-wrap: wrap;') && (() => {
  const f = footOf('t-running'); const nodes = [...(f?.querySelectorAll('.dshc-board-card-when, .dshc-board-card-cap') ?? [])]
  return nodes.length === 2 && nodes[0].classList.contains('dshc-board-card-when') && nodes[1].classList.contains('dshc-board-card-cap') && f.querySelector('.dshc-board-card-run') === null && f.querySelector('.dshc-board-card-steps') === null
})())

// v0.5.19：切「显示全部对话」→ owner 角标 + runtime 角标同时在运行中卡顶行；只多一个 owner（共 2 个），不能变 orphan。
const filterToggle = container.querySelector('.dshc-board-filter-toggle')
await act(async () => { filterToggle?.click() })
const showAllInput = container.querySelector('.dshc-board-filter-show-all input[type="checkbox"]')
await act(async () => { showAllInput?.click() })
await act(async () => { await Promise.resolve(); await Promise.resolve() })
const ownerRunFlags = topOf('t-running')?.querySelector('.dshc-board-card-flags')
check('v0.5.19 owner+runtime 组合：同一个 flags 组 count=2（owner + runtime），owner 是首个、runtime 仍是统一壳 badge', ownerRunFlags?.dataset.flagCount === '2' && ownerRunFlags?.children.length === 2 && ownerRunFlags?.children[0]?.getAttribute('data-tone') === 'commander' && ownerRunFlags?.querySelector('.dshc-board-card-run-badge') !== null && textOf(ownerRunFlags?.querySelector('.dshc-board-card-run')) !== '' && textOf(ownerRunFlags?.querySelector('.dshc-board-card-steps')).includes('38'))
check('v0.5.19 owner+runtime 组合：review 卡仍正常加 owner 角标（3→4 / 4→5，网格规则由 flagCount 驱动）', cardOf('t-review')?.querySelector('.dshc-board-card-flags')?.dataset.flagCount === '4' && cardOf('t-review-four')?.querySelector('.dshc-board-card-flags')?.dataset.flagCount === '5')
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
check('v0.5.26 实时刷新：步骤 39 / 本轮 13.1k / 上下文 48% 随 store 更新立即重绘', textOf(cardOf('t-running')?.querySelector('.dshc-board-card-steps')).includes('39')
  && textOf(cardOf('t-running')?.querySelector('.dshc-board-card-tokens')) === '13.1k'
  && textOf(cardOf('t-running')?.querySelector('.dshc-board-card-context')) === '48%')
await pushTasks(state.tasks.map(t => t.id === 't-review' && t.sessionContext !== undefined
  ? { ...t, sessionContext: { ...t.sessionContext, pct: 62 } }
  : t))
check('v0.5.27 实时刷新：非运行中卡随 sessionContext 整行更新立即重绘', textOf(cardOf('t-review')?.querySelector('.dshc-board-card-context')) === '62%')
await pushTasks(state.tasks.map(t => t.id === 't-done' ? { ...t, sessionContext: undefined } : t))
check('v0.5.27 旧 Host / 无 sessionContext：非运行中卡不显示占位', cardOf('t-done')?.querySelector('.dshc-board-card-context') === null)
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
check('v0.5.26 无数据分支：旧 Host / 缺字段只显示 — 占位，运行信息仍完整', (() => {
  const card = cardOf('t-timeline')
  const token = card?.querySelector('.dshc-board-card-tokens')
  const context = card?.querySelector('.dshc-board-card-context')
  return card !== null && card !== undefined && textOf(token) === '—' && token?.dataset.known === 'false'
    && textOf(context) === '—' && context?.dataset.known === 'false'
    && context?.getAttribute('title')?.includes('会话上下文占用暂不可用') === true
    && card.querySelector('.dshc-board-card-run') !== null && card.querySelector('.dshc-board-card-steps') !== null
    && card.querySelector('.dshc-wtl-badge') !== null && card.querySelector('.dshc-activity') !== null
})())
if (htmlMissingOut !== undefined) { (await import('node:fs')).writeFileSync(htmlMissingOut, '<!doctype html>\n' + document.documentElement.outerHTML); console.log('html missing → ' + htmlMissingOut) }
const compactToggle = cardOf('t-running')?.querySelector('[data-action="toggle-density"]')
await act(async () => { compactToggle?.click() })
check('v0.5.26 compact 保持原样：仍只有标题 + 工作区，不渲染本轮 token 或上下文占用', cardOf('t-running')?.dataset.density === 'compact'
  && cardOf('t-running')?.querySelector('.dshc-board-card-tokens') === null
  && cardOf('t-running')?.querySelector('.dshc-board-card-context') === null
  && cardOf('t-running')?.querySelector('.dshc-board-card-run-badge') === null)

const failed = checks.filter(c => !c.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
if (failed.length) console.log('FAILED: ' + failed.map(c => c.id).join(' | '))
await act(async () => { root.unmount() })
process.exit(failed.length === 0 ? 0 : 1)
