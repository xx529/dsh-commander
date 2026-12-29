#!/usr/bin/env node
/**
 * 任务卡指标带「子 agent N / teammate M」harness（真实 lib/client.js + jsdom）。
 * 覆盖：both / subagent only / teammate only / none / 旧 Host 缺省；
 * 位置（context → subagents → teammates → priority）、图标 wrapper、0 不渲染、整行更新后实时重绘。
 * 用法：DSH_COMMANDER_HARNESS_MODULES=<dir> node board-session-members.mjs [lib/client.js]
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DICTIONARIES, fallbackTranslate } from '../../../src/client/locales.ts'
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
    console.error(`[board-session-members] missing optional dependency "${name}": ${error.message}`)
    process.exit(2)
  }
}

const { JSDOM } = load('jsdom')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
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
    id, title: `任务 ${id}`, status, workspaceId: 'ws-a', workspaceIds: ['ws-a'], priority: 'normal', round: 1,
    pendingContinue: false, primarySessionId: `sess-${id}`, primarySessionTitle: `会话 ${id}`,
    createdAt: at(60), statusEnteredAt: at(20), sessionCount: 1,
    acceptanceCount: 0, evidenceInsufficientCount: 0,
    lastActivityAt: at(20), updatedAt: at(20), capability: cap,
    dependsOn: [], waitingFor: [], gatingWaitingFor: [], dependencyEdges: [], blockingDownstream: 0,
    ready: false, hasPendingDependents: false, pendingDispatch: false,
    ...extra,
  }
}
const context = { pct: 47, usedTokens: 60_000, windowTokens: 128_000 }
const baseTasks = () => [
  task('t-both', 'review', { sessionContext: context, sessionMembers: { subagents: 3, teammates: 2 } }),
  task('t-sub', 'done', { sessionContext: context, sessionMembers: { subagents: 2, teammates: 0 } }),
  task('t-team', 'done', { sessionContext: context, sessionMembers: { subagents: 0, teammates: 2 } }),
  task('t-none', 'done', { sessionContext: context, sessionMembers: { subagents: 0, teammates: 0 } }),
  task('t-legacy', 'done', { sessionContext: context }),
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
await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
await act(async () => { await Promise.resolve(); await Promise.resolve() })

const cardOf = (id) => container.querySelector(`.dshc-board-card[data-task-id="${id}"]`)
const metricOf = (id, kind) => cardOf(id)?.querySelector(`.dshc-card-metrics .dshc-card-metric[data-metric="${kind}"]`)
const kindsOf = (id) => [...(cardOf(id)?.querySelectorAll('.dshc-card-metrics .dshc-card-metric') ?? [])].map(el => el.dataset.metric)
const pushTasks = async (tasks) => {
  await act(async () => {
    state = { ...state, tasks }
    for (const listener of [...listeners]) listener()
    await Promise.resolve()
  })
}

check('both: ICON + 数量 渲染两枚可区分指标（3 / 2），title 说明「子 agent 3」「teammate 2」', textOf(metricOf('t-both', 'subagents')) === '3'
  && textOf(metricOf('t-both', 'teammates')) === '2'
  && (metricOf('t-both', 'subagents')?.getAttribute('title') ?? '').includes('子 agent')
  && (metricOf('t-both', 'teammates')?.getAttribute('title') ?? '').includes('teammate'), `${textOf(metricOf('t-both', 'subagents'))} | ${textOf(metricOf('t-both', 'teammates'))}`)
check('both: subagents/teammates 各有线性 svg 图标，包在 .dshc-card-metric-icon 居中 wrapper 内', (() => {
  const a = metricOf('t-both', 'subagents')
  const b = metricOf('t-both', 'teammates')
  const ia = a?.querySelector(':scope > .dshc-card-metric-icon > svg')
  const ib = b?.querySelector(':scope > .dshc-card-metric-icon > svg')
  return ia !== null && ia !== undefined && ib !== null && ib !== undefined
    && ia.getAttribute('fill') === 'none' && ia.getAttribute('stroke') === 'currentColor'
    && ib.getAttribute('fill') === 'none' && ib.getAttribute('stroke') === 'currentColor'
})())
check('both: 指标带顺序保持 context → subagents → teammates → priority（verdict 仍在最后）', (() => {
  const kinds = kindsOf('t-both')
  const i = (k) => kinds.indexOf(k)
  return i('context') >= 0 && i('context') < i('subagents') && i('subagents') < i('teammates') && i('teammates') < i('priority')
    && i('priority') < i('verdict')
}, kindsOf('t-both').join(',')))
check('both: 两个指标都有 title/aria-label 提示（含数字）', (metricOf('t-both', 'subagents')?.getAttribute('title') ?? '').includes('3')
  && (metricOf('t-both', 'teammates')?.getAttribute('title') ?? '').includes('2')
  && metricOf('t-both', 'subagents')?.getAttribute('aria-label') === metricOf('t-both', 'subagents')?.getAttribute('title'))
check('subagent only: 只渲染子 agent 2，不渲染 teammate', textOf(metricOf('t-sub', 'subagents')) === '2'
  && metricOf('t-sub', 'teammates') === null)
check('teammate only: 只渲染 teammate 2，不渲染子 agent（展示层独立）', textOf(metricOf('t-team', 'teammates')) === '2'
  && metricOf('t-team', 'subagents') === null)
check('none（两个 0）: 两个指标都不渲染，priority 仍在', metricOf('t-none', 'subagents') === null
  && metricOf('t-none', 'teammates') === null && metricOf('t-none', 'priority') !== null)
check('旧 Host 无 sessionMembers: 两个指标都不渲染，其它指标不受影响', metricOf('t-legacy', 'subagents') === null
  && metricOf('t-legacy', 'teammates') === null && metricOf('t-legacy', 'context') !== null && metricOf('t-legacy', 'priority') !== null)
check('新指标的 accent 来自既有 token（subagents 次级文字 / teammates 看板强调）', STYLES.includes(".dshc-card-metric[data-metric='subagents']") && STYLES.includes(".dshc-card-metric[data-metric='teammates']"))
check('窄卡既有容器查询仍在（不新增固定宽度/不禁止换行）', STYLES.includes('@container card (max-width: 208px)') && /\.dshc-card-metrics \{[\s\S]*?flex-wrap: wrap;/u.test(STYLES))
check('指标 hint 文案 zh/en 都有（含子 agent / teammate 与数量）', fallbackTranslate('board.card.subagentsHint', { n: '3' }).includes('子 agent')
  && fallbackTranslate('board.card.subagentsHint', { n: '3' }).includes('3')
  && fallbackTranslate('board.card.teammatesHint', { n: '2' }).includes('teammate')
  && fallbackTranslate('board.card.teammatesHint', { n: '2' }).includes('2')
  && DICTIONARIES.en['board.card.subagentsHint'].includes('Subagents')
  && DICTIONARIES.en['board.card.subagentsHint'].includes('{n}')
  && DICTIONARIES.en['board.card.teammatesHint'].includes('teammates')
  && DICTIONARIES.en['board.card.teammatesHint'].includes('{n}'))

// 整行更新（task.updated 本地等价）：数字变化立刻重绘。
await pushTasks(state.tasks.map(item => item.id === 't-both' ? { ...item, sessionMembers: { subagents: 5, teammates: 4 } } : item))
check('实时刷新：sessionMembers 3/2 → 5/4 立刻换字', textOf(metricOf('t-both', 'subagents')) === '5'
  && textOf(metricOf('t-both', 'teammates')) === '4')
// team 关闭：teammates 归零不显示，subagents 保留。
await pushTasks(state.tasks.map(item => item.id === 't-both' ? { ...item, sessionMembers: { subagents: 5, teammates: 0 } } : item))
check('实时刷新：teammates→0 即消失，子 agent 仍显示', textOf(metricOf('t-both', 'subagents')) === '5'
  && metricOf('t-both', 'teammates') === null)
// 新 subagent 出现 → 重新显示。
await pushTasks(state.tasks.map(item => item.id === 't-both' ? { ...item, sessionMembers: { subagents: 6, teammates: 1 } } : item))
check('实时刷新：sessionMembers 再变为 6/1 时重新渲染两枚指标', textOf(metricOf('t-both', 'subagents')) === '6'
  && textOf(metricOf('t-both', 'teammates')) === '1')
// 旧 Host 数组（无字段）→ 消失。
await pushTasks(state.tasks.map(item => item.id === 't-both' ? { ...item, sessionMembers: undefined } : item))
check('实时刷新：sessionMembers 字段消失（旧 Host）→ 两枚指标都消失', metricOf('t-both', 'subagents') === null
  && metricOf('t-both', 'teammates') === null)

const failed = checks.filter(c => !c.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
if (failed.length) console.log('FAILED: ' + failed.map(c => c.id).join(' | '))
await act(async () => { root.unmount() })
process.exit(failed.length === 0 ? 0 : 1)
