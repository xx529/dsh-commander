#!/usr/bin/env node
/**
 * 待验收卡底部「最后一轮起止 + 时长」harness（真实 lib/client.js + jsdom）。
 * 覆盖：review 卡渲染 verdict 角标 + ≤5 个关键词全直列（无 +N/收起/浮层）、6 个输入只渲染前 5、
 * 长词完整显示、旧记录无结论字段不显示关键词、非 review 卡不渲染；
 * 关键词块在卡片主体、DOM 位于 `.dshc-board-card-foot` 发丝分割线之前；hover/focus tooltip、
 * 点关键词 → 详情并高亮该词、点角标 → 详情、无标签详情不显示占位。
 * 用法：DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules node board-conclusion-tags.mjs [lib/client.js]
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
    console.error(`[board-conclusion-tags] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-conclusion-tags] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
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


const { formatBoardTime } = await import('../../../src/client/board.ts')

const checks = []
const check = (id, ok, detail = '') => {
  checks.push({ id, ok: Boolean(ok), detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail === '' ? '' : ` — ${detail}`}`)
}

const realNow = new Date()
const pad = (n) => String(n).padStart(2, '0')
const dayStr = (ts) => `${pad(new Date(ts).getMonth() + 1)}/${pad(new Date(ts).getDate())}`
const at = (h, m, s = 0) => new Date(realNow.getFullYear(), realNow.getMonth(), realNow.getDate(), h, m, s, 0).getTime()
const yesterdayAt = (h, m, s = 0) => new Date(realNow.getFullYear(), realNow.getMonth(), realNow.getDate() - 1, h, m, s, 0).getTime()
const crossStart = yesterdayAt(23, 50)
const legacyAt = yesterdayAt(19, 28)
const cap = { status: 'applied', enabledCount: 3, disabledCount: 2 }
function task(id, status, extra = {}) {
  return {
    id, title: `任务 ${id}`, status, workspaceId: 'ws-a', workspaceIds: ['ws-a'], priority: 'normal', round: 3,
    pendingContinue: false, primarySessionId: `sess-${id}`, primarySessionTitle: `会话 ${id}`,
    createdAt: legacyAt, statusEnteredAt: at(10, 44), sessionCount: 1,
    acceptanceCount: 5, evidenceInsufficientCount: 0,
    lastActivityAt: at(10, 44), updatedAt: at(10, 44), capability: cap,
    dependsOn: [], waitingFor: [], gatingWaitingFor: [], dependencyEdges: [], blockingDownstream: 0,
    ready: false, hasPendingDependents: false, pendingDispatch: false,
    ...extra,
  }
}
// 第 8 轮：本地时区「今天」→ 今日；跨天端点各自判断（昨日→今日 的结束端显示 今日）。
const EXPECTED = {
  't-24': '今日 10:20 → 10:44 · 24m',
  't-cross': `${dayStr(crossStart)} 23:50 → 今日 00:10 · 20m`,
  't-hours': '今日 08:00 → 09:40 · 1h 40m',
  't-exact-hour': '今日 08:00 → 09:00 · 1h',
  't-subminute': '今日 10:36 → 10:36 · <1m',
  't-missing-end': '今日 10:30',
}
// 运行中：endedAt 固定，不滴答；13m59s = 13:59，38 步。
const taskRuntime = (() => {
  const startedAt = at(12, 31, 0)
  const endedAt = startedAt + 839_000
  return { round: 1, startedAt, endedAt, elapsedMs: 839_000, steps: 38, sessionRunning: false, sessionLive: false, turnStateKnown: true }
})()
const baseTasks = () => [
  task('t-24', 'review', { roundStartedAt: at(10, 20), roundEndedAt: at(10, 44), statusEnteredAt: at(10, 44) }),
  task('t-cross', 'review', { roundStartedAt: crossStart, roundEndedAt: at(0, 10), statusEnteredAt: at(0, 10) }),
  task('t-hours', 'review', { roundStartedAt: at(8, 0), roundEndedAt: at(9, 40), statusEnteredAt: at(9, 40) }),
  task('t-exact-hour', 'review', { roundStartedAt: at(8, 0), roundEndedAt: at(9, 0), statusEnteredAt: at(9, 0) }),
  task('t-subminute', 'review', { roundStartedAt: at(10, 36), roundEndedAt: at(10, 36, 42), statusEnteredAt: at(10, 36, 42) }),
  task('t-missing-end', 'review', { roundStartedAt: at(10, 30), roundEndedAt: undefined, statusEnteredAt: at(10, 30) }),
  task('t-legacy', 'review', { roundStartedAt: undefined, roundEndedAt: undefined, createdAt: at(10, 15) }),
  task('t-legacy-old', 'review', { roundStartedAt: undefined, roundEndedAt: undefined, createdAt: legacyAt }),
  task('t-draft', 'draft', { createdAt: at(10, 15), round: 1 }),
  task('t-proposed', 'proposed', { createdAt: legacyAt, round: 1 }),
  task('t-queued', 'queued', { createdAt: at(10, 15), round: 1 }),
  task('t-blocked', 'blocked', { createdAt: at(10, 15), round: 1 }),
  task('t-running', 'running', { round: 1, roundStartedAt: at(10, 20), roundEndedAt: at(10, 44), createdAt: at(11, 37), runtime: taskRuntime }),
  task('t-done', 'done', { roundStartedAt: at(10, 20), roundEndedAt: at(10, 44), createdAt: legacyAt }),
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
const container = document.createElement('div')
document.body.appendChild(container)
const root = createRoot(container)
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }
const render = async () => { await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) }); await flush() }
const q = (selector) => container.querySelector(selector)
const cardOf = (id) => q(`.dshc-board-card[data-task-id="${id}"]`)
const textOf = (node) => node?.textContent?.replace(/\s+/gu, ' ').trim() ?? ''
const footOf = (id) => cardOf(id)?.querySelector('.dshc-board-card-foot')
const whenOf = (id) => cardOf(id)?.querySelector('.dshc-board-card-when')
const partCountOf = (id) => cardOf(id)?.querySelectorAll('.dshc-board-card-when-part').length ?? -1

await render()

// 1) 6 种有效轮次时间（今天）显示「今日」/跨天端点今日；时长与原格式一致
for (const [id, expected] of Object.entries(EXPECTED)) {
  const node = whenOf(id)
  check(`${id}：脚注时间 = ${expected}`, textOf(node) === expected, textOf(node))
  check(`${id}：foot/when 标记 data-round-time=true`, footOf(id)?.dataset.roundTime === 'true' && node?.dataset.roundTime === 'true', `${footOf(id)?.dataset.roundTime} / ${node?.dataset.roundTime}`)
}
for (const id of ['t-24', 't-cross', 't-hours', 't-exact-hour', 't-subminute']) {
  check(`${id}：在「→」后拆两段（开始→ / 结束·时长），可优先断行`, partCountOf(id) === 2 && textOf(whenOf(id)) === EXPECTED[id], `parts=${partCountOf(id)}`)
}
check('t-missing-end：不渲染第二段（无箭头/时长）', partCountOf('t-missing-end') === 0 && !textOf(whenOf('t-missing-end')).includes('→') && !textOf(whenOf('t-missing-end')).includes('·'), textOf(whenOf('t-missing-end')))
check('t-subminute：刚结束（42 秒）显示 <1m', textOf(whenOf('t-subminute')).endsWith('· <1m'), textOf(whenOf('t-subminute')))

// 2) 旧记录无轮次字段：回退旧版单时间；createdAt 是今天 → 今日，昨日 → 日期
const legacyExpected = formatBoardTime(legacyAt)
check('旧 review 记录 createdAt 今日 → 回退旧单时间为「今日 10:15」', textOf(whenOf('t-legacy')) === '今日 10:15', textOf(whenOf('t-legacy')))
check('旧 review 记录 createdAt 非今日 → 旧日期单时间（无箭头/时长）', textOf(whenOf('t-legacy-old')) === legacyExpected && !textOf(whenOf('t-legacy-old')).includes('→'), `${textOf(whenOf('t-legacy-old'))} vs ${legacyExpected}`)
check('旧 review 记录：foot 无 data-round-time=true', footOf('t-legacy')?.dataset.roundTime === undefined && footOf('t-legacy-old')?.dataset.roundTime === undefined)

// 3) 其它列（running/done）：仍用旧单时间（不用 round 区间），但今天也显示「今日」
check('running 卡（createdAt 今日）脚注时间 = 今日 11:37（不显示 round 区间）', textOf(whenOf('t-running')) === '今日 11:37' && footOf('t-running')?.dataset.roundTime === undefined && whenOf('t-running')?.dataset.roundTime === undefined, textOf(whenOf('t-running')))
check('done 卡（createdAt 昨日）脚注 = 旧日期（不用 round 区间）', textOf(whenOf('t-done')) === legacyExpected && footOf('t-done')?.dataset.roundTime === undefined, `${textOf(whenOf('t-done'))} vs ${legacyExpected}`)
const follows = (a, b) => a !== null && a !== undefined && b !== null && b !== undefined && (a.compareDocumentPosition(b) & window.Node.DOCUMENT_POSITION_FOLLOWING) !== 0

// 3b) 第 9 轮：所有状态脚注统一「时间在最前 → 运行时长/步数 → 能力计数」
const runCard = cardOf('t-running')
const runWhen = runCard?.querySelector('.dshc-board-card-when')
const runDur = runCard?.querySelector('.dshc-board-card-run')
const runSteps = runCard?.querySelector('.dshc-board-card-steps')
const runCap = runCard?.querySelector('.dshc-board-card-cap')
const runFlags = runCard?.querySelector('.dshc-board-card-top .dshc-board-card-flags')
const runBadge = runFlags?.querySelector('.dshc-board-card-run-badge')
check('running 卡：footer 仍保留今日 11:37 + 能力 (3/5)；计时 13:59 + 38 步在顶行 flags', textOf(runWhen) === '今日 11:37' && textOf(runDur) === '13:59' && textOf(runSteps).includes('38') && textOf(runCap).includes('能力 (3/5)') && runFlags?.dataset.flagCount === '1' && runBadge?.contains(runDur) === true && runBadge?.contains(runSteps) === true, `${textOf(runWhen)} | ${textOf(runDur)} | ${textOf(runSteps)} | ${textOf(runCap)}`)
check('running 卡：runtime badge 内 run < steps；footer 只有 when < cap，不含 run/steps', follows(runDur, runSteps) && runBadge?.contains(runDur) === true && runBadge?.contains(runSteps) === true && runCard?.querySelector('.dshc-board-card-foot .dshc-board-card-run') === null && runCard?.querySelector('.dshc-board-card-foot .dshc-board-card-steps') === null && follows(runWhen, runCap))
check('review 卡：时间区间在能力计数之前（when < cap）', follows(whenOf('t-24'), footOf('t-24')?.querySelector('.dshc-board-card-cap')) && cardOf('t-24')?.querySelector('.dshc-board-card-run') === null)

const statusExpected = { 't-draft': '今日 10:15', 't-queued': '今日 10:15', 't-blocked': '今日 10:15', 't-proposed': legacyExpected, 't-done': legacyExpected }
for (const [id, expected] of Object.entries(statusExpected)) {
  const card = cardOf(id)
  check(`${id} 卡：脚注时间 = ${expected}（今日/日期沿用）`, textOf(whenOf(id)) === expected, textOf(whenOf(id)))
  check(`${id} 卡：时间在能力计数之前，且无运行时长/步数`, follows(whenOf(id), card?.querySelector('.dshc-board-card-cap')) && card?.querySelector('.dshc-board-card-run') === null && card?.querySelector('.dshc-board-card-steps') === null, `${textOf(whenOf(id))} → ${textOf(card?.querySelector('.dshc-board-card-cap'))}`)
}
check('CSS：review 轮次时间仍可在窄卡显示（data-round-time 规则 display:inline 覆盖旧隐藏）', STYLES.includes(".dshc-board-card-when[data-round-time='true'] { display: inline; min-width: 0; white-space: normal; overflow-wrap: anywhere; line-height: 14px; }"))
check('CSS：窄卡不再隐藏绝对时间；所有列 footer/run-group 都可换行', !STYLES.includes(".dshc-board-card-when, .dshc-board-card-sep[data-when-sep='true'] { display: none; }") && STYLES.includes('display: flex; flex-wrap: wrap; align-items: center; gap: 3px 6px; min-height: 14px; padding-top: 5px;') && STYLES.includes('display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px 5px; min-width: 0;'))

// 4) 其它脚注元素未坏：能力计数仍在、无 tooltip 提示节点；CSS 新规则存在
check('review 卡脚注仍有能力计数', textOf(footOf('t-24')?.querySelector('.dshc-board-card-cap')).includes('能力 (3/5)'), textOf(footOf('t-24')?.querySelector('.dshc-board-card-cap')))
check('CSS 含 data-round-time 的 footer 换行 / run-group 可换行 / when-part 不断行规则', STYLES.includes(".dshc-board-card-foot[data-round-time='true'] { flex-wrap: wrap; row-gap: 2px; }") && STYLES.includes(".dshc-board-card-when[data-round-time='true']") && STYLES.includes('.dshc-board-card-when-part { display: inline-block; white-space: nowrap; }'))
check('没有结论 tooltip 残留在 DOM（.dshc-concl-tip）', q('.dshc-concl-tip') === null)

// summary
const failed = checks.filter(item => !item.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
if (failed.length > 0) console.log('FAILED:', failed.map(item => item.id).join(' | '))
await act(async () => { root.unmount() })
dom.window.close()
process.exit(failed.length === 0 ? 0 : 1)
