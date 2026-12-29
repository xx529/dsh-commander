#!/usr/bin/env node
/**
 * 任务卡本轮 token 合计（v0.5.40）Chrome 几何验证夹具。
 * 真实 lib/client.js + jsdom 渲染 8 张卡：4 个 running token 形态（完整合计 / 部分缺失 ≥ / 清单未知 ≥ / 旧 Host 回退）
 * + 超长 1.2M 合计 + queued/review/done 状态卡。
 * 用法：DSH_COMMANDER_HARNESS_MODULES=<node_modules> node fixture.mjs <out.html>
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fallbackTranslate } from '../../../packages/dsh-commander/src/client/locales.ts'
import { WINDOW_STYLES } from '../../../packages/dsh-commander/src/client/window-styles.ts'

const here = dirname(fileURLToPath(import.meta.url))
const modules = process.env.DSH_COMMANDER_HARNESS_MODULES ?? '/tmp/dshc-harness-modules/node_modules'
const req = createRequire(resolve(modules, 'harness-anchor.cjs'))
const load = (name) => req(name)
const { JSDOM } = load('jsdom')
const clientPath = process.env.DSH_COMMANDER_CLIENT ?? resolve(here, '../../../packages/dsh-commander/lib/client.js')
const htmlOut = process.argv[2] ? resolve(process.argv[2]) : resolve('/tmp/dsh-commander-round-tokens/fixture.html')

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

const fixedNow = Date.parse('2026-12-29T16:45:00+08:00')
const now = fixedNow
Date.now = () => now
const ctx = (pct) => ({ pct, usedTokens: Math.round(128_000 * pct / 100), windowTokens: 128_000 })
const cap = (enabledCount, disabledCount) => ({ status: 'applied', enabledCount, disabledCount })

function task(id, status, extra = {}) {
  return {
    id, title: `任务 ${id}`, status, workspaceId: 'dsh-commander', workspaceName: 'dsh-commander', priority: 'normal', round: 1,
    pendingContinue: false, primarySessionId: `sess-${id}`, primarySessionTitle: `会话 ${id}`,
    createdAt: now - 600_000, statusEnteredAt: now - 300_000, sessionCount: 1,
    acceptanceCount: 0, evidenceInsufficientCount: 0, lastActivityAt: now - 60_000, updatedAt: now - 60_000,
    capability: cap(2, 188),
    dependsOn: [], waitingFor: [], gatingWaitingFor: [], dependencyEdges: [], blockingDownstream: 0,
    ready: false, hasPendingDependents: false, pendingDispatch: false,
    ...extra,
  }
}
const runtimeBase = {
  round: 1, startedAt: now - 186_000, endedAt: now - 10_000, elapsedMs: 176_000, steps: 12,
  contextPct: 47, contextUsedTokens: 60_000, contextWindowTokens: 128_000,
  sessionRunning: false, sessionLive: false, turnStateKnown: true,
}
const tasks = [
  task('t-total', 'running', {
    title: '本轮 token 完整合计（主会话 + 子 agent + teammate）',
    runtime: { ...runtimeBase, roundTokens: 12_345, roundTokensTotal: 20_000, roundTokensComplete: true, roundTokensSubagents: 7_655, roundTokensMissing: 0 },
    sessionContext: ctx(47),
  }),
  task('t-partial', 'running', {
    title: '本轮 token 部分缺失（≥ 已知下限）',
    runtime: { ...runtimeBase, roundTokens: 12_000, roundTokensTotal: 12_345, roundTokensComplete: false, roundTokensSubagents: 345, roundTokensMissing: 2 },
    sessionContext: ctx(47),
  }),
  task('t-partial-unknown', 'running', {
    title: '本轮 token 子会话清单未知',
    runtime: { ...runtimeBase, roundTokens: 5_000, roundTokensTotal: 5_000, roundTokensComplete: false },
    sessionContext: ctx(47),
  }),
  task('t-old', 'running', {
    title: '旧 Host 只有 roundTokens（主会话）',
    runtime: { ...runtimeBase, roundTokens: 12_345 },
    sessionContext: ctx(47),
  }),
  task('t-big', 'running', {
    title: '本轮 token 超大合计 1.2M 与长标题换行',
    runtime: { ...runtimeBase, roundTokens: 1_000_000, roundTokensTotal: 1_234_567, roundTokensComplete: true, roundTokensSubagents: 234_567, roundTokensMissing: 0 },
    sessionContext: ctx(47),
  }),
  task('t-queued', 'queued', { title: '排队中的任务（无每轮 token）', sessionContext: ctx(12) }),
  task('t-review', 'review', {
    title: '待验收任务', roundStartedAt: now - 300_000, roundEndedAt: now - 60_000,
    conclusionTags: [{ text: '已核对合计口径', tone: 'positive' }], acceptanceCount: 1, reportOutcome: 'delivered',
    rounds: [{ round: 1, isCurrent: true, sessionId: 'sess-t-review', sessionTitle: '会话 t-review', sessionMode: 'new', conclusionTags: [{ text: '已核对合计口径', tone: 'positive' }], startedAt: now - 300_000, endedAt: now - 60_000, acceptanceTotal: 1, acceptanceEvidence: 1, hasReport: true }],
    sessionContext: ctx(61), statusEnteredAt: now - 60_000,
  }),
  task('t-done', 'done', { title: '已验收任务', acceptanceCount: 1, reportOutcome: 'delivered', sessionContext: ctx(71) }),
]
const state = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_commander', workspaceId: 'ws-a', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: {},
  workspaces: [{ id: 'dsh-commander', name: 'commander-workspace', path: '/tmp/a', allowed: true, summary: '', policy: 'inherit' }],
  tasks, workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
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
style.textContent = `${WINDOW_STYLES}\nhtml, body { margin: 0; height: 100%; }\n#root { height: 100vh; }\n`
document.head.appendChild(style)
const container = document.getElementById('root')
const root = createRoot(container)
await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
await act(async () => { await Promise.resolve(); await Promise.resolve() })

const cards = [...container.querySelectorAll('.dshc-board-card')]
if (cards.length !== 8) throw new Error(`expected 8 cards, got ${cards.length}`)
writeFileSync(htmlOut, '<!doctype html>\n' + document.documentElement.outerHTML)
console.log(`wrote ${htmlOut} (${cards.length} cards, client=${clientPath})`)
process.exit(0)
