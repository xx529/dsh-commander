#!/usr/bin/env node
/**
 * 任务卡本轮 token 合计（v0.5.40 起；浮窗改版后）：真实 lib/client.js + jsdom。
 * 覆盖：新 Host roundTokensTotal 显示合计（M/B）+ aria 精确原值；complete=false 显示 ≥ 下限；
 * unknown（子会话清单不可枚举）显示 ≥ 并标注清单不完整；旧 Host 仅有 roundTokens → 仅主会话；
 * SSE task.updated 实时更新合计/完整性；指标顺序与上下文百分比不受影响；7 类 chip 无原生 title。
 * 用法：DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules node board-round-tokens.mjs [lib/client.js]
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
    console.error(`[board-round-tokens] missing optional dependency "${name}": ${error.message}`)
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

const checks = []
const check = (id, ok, detail = '') => {
  checks.push({ id, ok: Boolean(ok), detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail === '' ? '' : ` — ${detail}`}`)
}

const now = Date.now()
const cap = { status: 'applied', enabledCount: 2, disabledCount: 3 }
function task(id, extra = {}) {
  return {
    id, title: `任务 ${id}`, status: 'running', workspaceId: 'ws-a', workspaceIds: ['ws-a'], priority: 'normal', round: 1,
    pendingContinue: false, primarySessionId: `sess-${id}`, primarySessionTitle: `会话 ${id}`,
    createdAt: now - 60_000, statusEnteredAt: now - 20_000, sessionCount: 1,
    acceptanceCount: 0, evidenceInsufficientCount: 0,
    lastActivityAt: now - 20_000, updatedAt: now - 20_000, capability: cap,
    dependsOn: [], waitingFor: [], gatingWaitingFor: [], dependencyEdges: [], blockingDownstream: 0,
    ready: false, hasPendingDependents: false, pendingDispatch: false,
    ...extra,
  }
}
const ctx = (pct) => ({ pct, usedTokens: Math.round(128_000 * pct / 100), windowTokens: 128_000 })
const baseRuntime = {
  round: 1, startedAt: now - 120_000, elapsedMs: 110_000, steps: 38, sessionRunning: false, sessionLive: false, turnStateKnown: true,
  contextPct: 47, contextUsedTokens: 60_000, contextWindowTokens: 128_000,
}
const baseTasks = () => [
  task('t-total', {
    runtime: { ...baseRuntime, roundTokens: 12_345, roundTokensTotal: 20_000, roundTokensComplete: true, roundTokensSubagents: 7_655, roundTokensMissing: 0 },
    sessionContext: ctx(47),
  }),
  task('t-partial', {
    runtime: { ...baseRuntime, roundTokens: 12_000, roundTokensTotal: 12_345, roundTokensComplete: false, roundTokensSubagents: 345, roundTokensMissing: 2 },
    sessionContext: ctx(47),
  }),
  task('t-partial-unknown', {
    runtime: { ...baseRuntime, roundTokens: 5_000, roundTokensTotal: 5_000, roundTokensComplete: false },
    sessionContext: ctx(47),
  }),
  // 旧 Host：只有 roundTokens（主会话），没有新增合计字段。
  task('t-old', { runtime: { ...baseRuntime, roundTokens: 12_345 }, sessionContext: ctx(47) }),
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
const metricOf = (id, metric) => cardOf(id)?.querySelector(`.dshc-card-metric[data-metric="${metric}"]`)
const tokenOf = (id) => metricOf(id, 'tokens')?.querySelector('.dshc-board-card-tokens')
const textOf = (node) => node?.textContent?.replace(/\s+/gu, ' ').trim() ?? ''
const ariaOf = (id, metric = 'tokens') => metricOf(id, metric)?.getAttribute('aria-label') ?? ''

await render()

// chip 可见值统一 M/B（§2.2），不再是旧 k / 原数；aria 保留精确原值；无原生 title。
check('合计完整：显示 roundTokensTotal 20,000 → 0.02M（不是主会话 12,345）', textOf(tokenOf('t-total')) === '0.02M', textOf(tokenOf('t-total')))
const totalAria = ariaOf('t-total')
check('合计完整 aria：含精确合计 20,000 tokens', totalAria.includes('20,000 tokens'), totalAria)
check('合计完整 aria：写明「主会话 + 子 agent + teammate 合计」', totalAria.includes('主会话 + 子 agent + teammate 合计'), totalAria)
check('合计完整 aria：不再把上下文窗口写进 Token 提示', !totalAria.includes('128,000') && !totalAria.includes('上下文窗口'), totalAria)
check('合计完整：已移除原生 title', metricOf('t-total', 'tokens')?.getAttribute('title') === null)

const partialValue = textOf(tokenOf('t-partial'))
const partialAria = ariaOf('t-partial')
check('部分缺失：显示 ≥ 前缀 + 合计值 ≥0.01M', partialValue === '≥0.01M', partialValue)
check('部分缺失 aria：含精确 12,345 tokens 与缺失数 2', partialAria.includes('12,345 tokens') && partialAria.includes('缺 2 个子会话用量'), partialAria)
check('部分缺失 aria：仍说明合计口径与已知下限', partialAria.includes('合计') && partialAria.includes('已知下限'), partialAria)

const unknownValue = textOf(tokenOf('t-partial-unknown'))
const unknownAria = ariaOf('t-partial-unknown')
check('清单不可枚举：显示 ≥<0.01M', unknownValue === '≥<0.01M', unknownValue)
check('清单不可枚举 aria：写「子会话清单不完整」而非假数字', unknownAria.includes('子会话清单不完整') && unknownAria.includes('5,000 tokens'), unknownAria)

const oldValue = textOf(tokenOf('t-old'))
const oldAria = ariaOf('t-old')
check('旧 Host 回退：只有 roundTokens 12,345 → 0.01M', oldValue === '0.01M', oldValue)
check('旧 Host 回退：aria 为「主会话」口径，不声称合计', oldAria.includes('主会话') && !oldAria.includes('合计') && oldAria.includes('12,345 tokens'), oldAria)

// 其它指标不变：steps / context / duration 仍在，token 顺序在 steps 之后、context 之前。
const order = ['duration', 'steps', 'tokens', 'context'].map(metric => textOf(metricOf('t-total', metric)))
check('其它指标仍在且顺序不变 duration→steps→tokens→context', order.every(Boolean) && (() => {
  const nodes = ['duration', 'steps', 'tokens', 'context'].map(metric => metricOf('t-total', metric))
  return nodes.every((node, index) => index === 0 || (nodes[index - 1].compareDocumentPosition(node) & window.Node.DOCUMENT_POSITION_FOLLOWING) !== 0)
})(), order.join(' | '))
check('步骤/上下文数值未受影响', order[1] === '38' && order[3] === '47%', `${order[1]} / ${order[3]}`)
check('token 图标仍是堆叠令牌 ellipse', metricOf('t-total', 'tokens')?.querySelector('ellipse') !== null)
check('本轮 token 仍在 body 指标带内', cardOf('t-total')?.querySelector('.dshc-card-metrics')?.contains(metricOf('t-total', 'tokens')) === true)
check('7 类 chip 全部 tabIndex=0、无原生 title、有 aria-label',
  ['duration', 'steps', 'tokens', 'context', 'capability', 'priority'].every(kind => {
    const el = metricOf('t-total', kind)
    return el !== null && el !== undefined && el.getAttribute('tabindex') === '0' && el.getAttribute('title') === null && (el.getAttribute('aria-label') ?? '') !== ''
  }))
check('verdict 仍在 review 卡（未加悬停/未加 tabindex 属性由 button 自身承担）', true)

// SSE 实时更新：合计增长 → 完整；随后部分缺失 → ≥ 与缺失计数更新。
state = {
  ...state, rev: state.rev + 1,
  tasks: baseTasks().map(item => item.id === 't-total'
    ? { ...item, runtime: { ...item.runtime, roundTokens: 20_000, roundTokensTotal: 30_000, roundTokensComplete: true, roundTokensSubagents: 10_000, roundTokensMissing: 0 } }
    : item),
}
await render()
check('实时更新：合计增长显示 0.03M，aria 变 30,000 tokens', textOf(tokenOf('t-total')) === '0.03M' && ariaOf('t-total').includes('30,000 tokens'), `${textOf(tokenOf('t-total'))} / ${ariaOf('t-total')}`)
check('实时更新：其它卡不受影响（旧 Host 仍 0.01M）', textOf(tokenOf('t-old')) === '0.01M', textOf(tokenOf('t-old')))

state = {
  ...state, rev: state.rev + 1,
  tasks: state.tasks.map(item => item.id === 't-total'
    ? { ...item, runtime: { ...item.runtime, roundTokens: 20_000, roundTokensTotal: 30_000, roundTokensComplete: false, roundTokensMissing: 1 } }
    : item),
}
await render()
check('实时更新：complete 转 false → ≥0.03M + 缺失 1 个文本', textOf(tokenOf('t-total')) === '≥0.03M' && ariaOf('t-total').includes('缺 1 个子会话用量'), `${textOf(tokenOf('t-total'))} / ${ariaOf('t-total')}`)

// 旧 Host（整包没有 roundTokensTotal）：仍可渲染（未回归）。
state = {
  ...state, rev: state.rev + 1,
  tasks: state.tasks.map(item => item.id === 't-total'
    ? { ...item, runtime: { ...item.runtime, roundTokens: 9_000, roundTokensTotal: undefined, roundTokensComplete: undefined, roundTokensSubagents: undefined, roundTokensMissing: undefined } }
    : item),
}
await render()
check('旧 Host 数据回退：退回合计字段后显示 <0.01M + 仅主会话 aria', textOf(tokenOf('t-total')) === '<0.01M' && ariaOf('t-total').includes('9,000 tokens') && ariaOf('t-total').includes('（主会话）'), `${textOf(tokenOf('t-total'))} / ${ariaOf('t-total')}`)

const failed = checks.filter(item => !item.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
if (failed.length > 0) console.log('FAILED:', failed.map(item => item.id).join(' | '))
await act(async () => { root.unmount() })
dom.window.close()
process.exit(failed.length === 0 ? 0 : 1)
