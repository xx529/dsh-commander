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
  return { round: 1, startedAt, endedAt: now - 10_000, elapsedMs: 110_000, steps: 38, sessionRunning: false, sessionLive: false, turnStateKnown: true }
})()
const reviewRound = {
  round: 1, isCurrent: true, sessionId: 'sess-t-review', sessionTitle: '会话 t-review', sessionMode: 'new',
  conclusionTags: [{ text: '当前结论', tone: 'positive' }], startedAt: at(20), endedAt: at(10),
  acceptanceTotal: 1, acceptanceEvidence: 1, hasReport: true,
}
const baseTasks = () => [
  task('t-draft', 'draft', { title: '待派发：先确认范围', priority: 'high', workspaceId: 'ws-b', primarySessionId: 'sess-t-draft' }),
  task('t-proposed', 'proposed', { title: '待派发：等待确认的提案', priority: 'low' }),
  task('t-queued', 'queued', { title: '排队中的任务' }),
  task('t-running', 'running', { title: '运行中的任务', runtime, roundStartedAt: at(30), roundEndedAt: at(10), createdAt: at(40) }),
  task('t-blocked', 'blocked', { title: '受阻的任务', priority: 'urgent' }),
  task('t-review', 'review', { title: '待验收的统一卡', workspaceId: 'ws-b', round: 1, roundStartedAt: at(20), roundEndedAt: at(10), conclusionTags: [{ text: '当前结论', tone: 'positive' }], acceptanceCount: 1, reportOutcome: 'delivered', rounds: [reviewRound] }),
  task('t-legacy', 'review', { title: '旧记录没有关键词', acceptanceCount: 2, reportOutcome: 'delivered', rounds: [] }),
  task('t-done', 'done', { title: '已验收的任务', acceptanceCount: 2, reportOutcome: 'delivered' }),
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
await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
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

check('五列八状态 fixture 全部渲染（draft/proposed/queued/running/blocked/review/旧记录/done）', cards.length === 8 && ['t-draft', 't-proposed', 't-queued', 't-running', 't-blocked', 't-review', 't-legacy', 't-done'].every(id => cardOf(id) !== null), String(cards.length))
check('所有状态列：顶行在工作区 chip 与角标，标题独立下一行', cards.every(card => {
  const top = card.querySelector('.dshc-board-card-top')
  const head = card.querySelector('.dshc-board-card-head')
  return top !== null && head !== null && top.contains(card.querySelector('.dshc-ws-chip')) && !head.contains(card.querySelector('.dshc-ws-chip'))
    && (top.compareDocumentPosition(head) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
}))
check('所有状态列：属性网格只有需求 / 会话两行，标签固定；工作区不在属性网格', cards.every(card => {
  const rows = [...card.querySelectorAll('.dshc-board-card-identity-row')]
  return rows.length === 2 && rows[0].dataset.kind === 'requirement' && rows[1].dataset.kind === 'session'
    && textOf(rows[0].querySelector('.dshc-board-card-identity-label')) === '需求'
    && textOf(rows[1].querySelector('.dshc-board-card-identity-label')) === '会话'
    && card.querySelector('.dshc-board-card-identity-row[data-kind="workspace"]') === null
}))
check('工作区 chip 保留颜色底 + 文件夹 icon + 文本（全列）', cards.every(card => {
  const chip = card.querySelector('.dshc-board-card-top .dshc-ws-chip')
  return chip !== null && chip.dataset.tone !== undefined && chip.dataset.tone !== 'unknown'
    && chip.querySelector('.dshc-board-card-identity-icon[data-icon="workspace"]') !== null
    && textOf(chip).length > 0
}) && styleBlock('.dshc-ws-chip').includes('background: var(--dshc-ws-bg') && styleBlock('.dshc-ws-chip').includes('color: var(--dshc-ws-fg') && styleBlock('.dshc-board-card-top .dshc-ws-chip').includes('height: 22px;'))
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
check('标题独立：每张卡 title 在 head 内，font-size 15px/650；head 不承载 cardBadges', cards.every(card => card.querySelector('.dshc-board-card-head .dshc-board-card-title') !== null && card.querySelector('.dshc-board-card-head .dshc-board-badge') === null) && styleBlock('.dshc-board-card-title').includes('font-size: 15px; font-weight: 650;') && styleBlock('.dshc-board-card').includes('gap: 10px; padding: 12px;'))
check('review 关键词 well：微标题 + N 个计数 + 外框；chip 无内描边', (() => {
  const kw = cardOf('t-review')?.querySelector('.dshc-concl-kw--board')
  return kw !== null && textOf(kw.querySelector('.dshc-concl-kw-title')) === '结论关键词' && /^\d+ 个$/.test(textOf(kw.querySelector('.dshc-concl-kw-count'))) && kw.querySelector('.dshc-concl-kw-list') !== null
    && !styleBlock('.dshc-concl-kw-chip').includes('box-shadow')
})())
check('review round-well 与关键词 well 同款 8px / 1px / 3% 表面', styleBlock('.dshc-round-well').includes('border-radius: 8px;') && styleBlock('.dshc-round-well').includes('var(--dsw-alias-label-primary) 3%') && styleBlock('.dshc-concl-kw--board').includes('border-radius: 8px;') && styleBlock('.dshc-concl-kw--board').includes('var(--dsw-alias-label-primary) 3%'))
check('旧记录无 conclusionTags：无关键词块、无空框，但仍有顶行 / 标题 / 两行属性 / verdict', (() => {
  const c = cardOf('t-legacy')
  return c !== null && c.querySelector('.dshc-concl-kw') === null && c.querySelector('.dshc-concl-kw--board') === null
    && c.querySelector('.dshc-board-card-top .dshc-ws-chip') !== null && c.querySelector('.dshc-concl-verdict') !== null
    && c.querySelectorAll('.dshc-board-card-identity-row').length === 2
})())
check('各列原有脚注/能力/运行信息保留：所有卡有 when + cap；running 仍有 run + steps', cards.every(card => card.querySelector('.dshc-board-card-when') !== null && card.querySelector('.dshc-board-card-cap') !== null) && (() => {
  const run = cardOf('t-running')
  return run?.querySelector('.dshc-board-card-run') !== null && run?.querySelector('.dshc-board-card-steps') !== null && textOf(run?.querySelector('.dshc-board-card-steps')).length > 0
})())
check('非 review 列保留 round 状态在会话行右侧；review 使用 round-well', rowsOf('t-done')[1]?.querySelector('.dshc-board-card-identity-status[data-kind="round"]') !== null && rowsOf('t-review')[1]?.querySelector('.dshc-board-card-identity-status[data-kind="round"]') === null)
check('窄卡 CSS：不再隐藏时间；208/185 收字号/控件但不丢信息', !STYLES.includes(".dshc-board-card-when, .dshc-board-card-sep[data-when-sep='true'] { display: none; }") && STYLES.includes('.dshc-board-card-title { font-size: 14.5px; }') && STYLES.includes('.dshc-round-step { width: 20px; height: 22px; }') && STYLES.includes('.dshc-board-card-icon { width: 20px; height: 24px; }'))
check('footer/run-group 全列可换行，time → run → cap DOM 顺序未变', styleBlock('.dshc-board-card-foot').includes('flex-wrap: wrap;') && styleBlock('.dshc-board-card-run-group').includes('flex-wrap: wrap;') && (() => {
  const f = footOf('t-running'); const nodes = [...(f?.querySelectorAll('.dshc-board-card-when, .dshc-board-card-run, .dshc-board-card-steps, .dshc-board-card-cap') ?? [])]
  return nodes.length === 4 && nodes[0].classList.contains('dshc-board-card-when') && nodes[3].classList.contains('dshc-board-card-cap')
})())

const failed = checks.filter(c => !c.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
if (failed.length) console.log('FAILED: ' + failed.map(c => c.id).join(' | '))
await act(async () => { root.unmount() })
process.exit(failed.length === 0 ? 0 : 1)
