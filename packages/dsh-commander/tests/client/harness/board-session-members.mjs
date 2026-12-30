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
  // both 14/14
  task('t-both', 'review', { sessionContext: context, sessionMembers: { subagents: 14, teammates: 14 } }),
  // 用户截图同款 6/6 running 卡
  task('t-running', 'running', { title: '迁移 Qwen Realtime 到 C++ 并改接测试页面', sessionContext: context, sessionMembers: { subagents: 6, teammates: 6 } }),
  // subagent-only 1/0
  task('t-sub', 'done', { sessionContext: context, sessionMembers: { subagents: 1, teammates: 0 } }),
  // 全是 teammate 的树（2/2）
  task('t-team', 'done', { sessionContext: context, sessionMembers: { subagents: 2, teammates: 2 } }),
  // 旧 teammate-only 合成态（Host 不会产生）：N=subagents=0 → 不显示
  task('t-zero-teamonly', 'done', { sessionContext: context, sessionMembers: { subagents: 0, teammates: 2 } }),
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

const agentsPills = (id) => [...(cardOf(id)?.querySelectorAll('.dshc-card-metrics .dshc-card-metric[data-metric="agents"]') ?? [])]
const oldPills = [...container.querySelectorAll('.dshc-card-metric[data-metric="subagents"], .dshc-card-metric[data-metric="teammates"]')]

check('全板旧 subagents/teammates 胶囊 0 个；有成员的 4 张卡各恰有 1 枚 agents 胶囊（每卡成员胶囊数=1）',
  oldPills.length === 0
  && agentsPills('t-both').length === 1 && agentsPills('t-running').length === 1
  && agentsPills('t-sub').length === 1 && agentsPills('t-team').length === 1
  && agentsPills('t-zero-teamonly').length === 0 && agentsPills('t-none').length === 0 && agentsPills('t-legacy').length === 0,
  `old=${oldPills.length} perCard=${['t-both', 't-running', 't-sub', 't-team', 't-zero-teamonly', 't-none', 't-legacy'].map(id => `${id}:${agentsPills(id).length}`).join(',')}`)
check('both 14/14: 一枚「智能体 14」胶囊，aria = 智能体 14 个 · teammate 14 个（已移除原生 title）',
  textOf(metricOf('t-both', 'agents')) === '14'
  && metricOf('t-both', 'agents')?.getAttribute('aria-label') === '智能体 14 个 · teammate 14 个'
  && metricOf('t-both', 'agents')?.getAttribute('title') === null
  && metricOf('t-both', 'agents')?.getAttribute('tabindex') === '0')
check('running 6/6（截图同款卡）: 一枚「智能体 6」胶囊，aria = 智能体 6 个 · teammate 6 个（无原生 title）',
  textOf(metricOf('t-running', 'agents')) === '6'
  && metricOf('t-running', 'agents')?.getAttribute('aria-label') === '智能体 6 个 · teammate 6 个'
  && metricOf('t-running', 'agents')?.getAttribute('title') === null)
check('both 14/14: agents 有机器人 agents-outline 线性图标，包在 .dshc-card-metric-icon 居中 wrapper 内',
  (() => {
    const a = metricOf('t-both', 'agents')
    const icon = a?.querySelector(':scope > .dshc-card-metric-icon > svg')
    return icon !== null && icon !== undefined
      && icon.getAttribute('fill') === 'none' && icon.getAttribute('stroke') === 'currentColor'
      && (icon.innerHTML ?? '').includes('M11.95 4.45H12.15')
      && !(icon.innerHTML ?? '').includes('M6.18 8.2275')
  })())
check('both 14/14: 指标带顺序 = context → agents → capability → priority → verdict（其它指标原序不变）',
  JSON.stringify(kindsOf('t-both')) === JSON.stringify(['context', 'agents', 'capability', 'priority', 'verdict']), kindsOf('t-both').join(','))
check('subagent-only 1/0: 一枚「智能体 1」胶囊，aria 如实写 teammate 0',
  textOf(metricOf('t-sub', 'agents')) === '1'
  && metricOf('t-sub', 'agents')?.getAttribute('aria-label') === '智能体 1 个 · teammate 0 个'
  && metricOf('t-sub', 'agents')?.getAttribute('title') === null)
check('全 teammate 树 2/2: 一枚「智能体 2」胶囊，不出现第二枚',
  textOf(metricOf('t-team', 'agents')) === '2'
  && metricOf('t-team', 'agents')?.getAttribute('aria-label') === '智能体 2 个 · teammate 2 个'
  && metricOf('t-team', 'agents')?.getAttribute('title') === null
  && kindsOf('t-team').filter(k => ['agents', 'subagents', 'teammates'].includes(k)).length === 1)
check('旧 teammate-only 合成态 {0,2}: N=subagents=0 → 不显示任何成员胶囊',
  agentsPills('t-zero-teamonly').length === 0 && metricOf('t-zero-teamonly', 'priority') !== null)
check('none 0/0: 不渲染；旧 Host 无 sessionMembers: 不渲染且其它指标不受影响',
  agentsPills('t-none').length === 0 && metricOf('t-none', 'priority') !== null
  && agentsPills('t-legacy').length === 0 && metricOf('t-legacy', 'context') !== null && metricOf('t-legacy', 'priority') !== null)
check('新指标 accent 来自既有 token（agents → 次级文字），旧 subagents/teammates 选择器已删除',
  STYLES.includes(".dshc-card-metric[data-metric='agents']") && !STYLES.includes("data-metric='subagents'") && !STYLES.includes("data-metric='teammates'"))
check('窄卡既有容器查询仍在（不新增固定宽度/不禁止换行）', STYLES.includes('@container card (max-width: 208px)') && /\.dshc-card-metrics \{[\s\S]*?flex-wrap: wrap;/u.test(STYLES))
check('agents 胶囊 aria 文案 zh/en 都有，含 {n} 与 {teammates}',
  fallbackTranslate('board.metricTip.chip.agents', { n: '6', teammates: '6' }) === '智能体 6 个 · teammate 6 个'
  && fallbackTranslate('board.metricTip.chip.agents', { n: '1', teammates: '0' }) === '智能体 1 个 · teammate 0 个'
  && DICTIONARIES.en['board.metricTip.chip.agents'] === '{n} agents · {teammates} teammates')
check('旧 subagentsHint / teammatesHint 文案已移除（不再渲染两枚）',
  !('board.card.subagentsHint' in DICTIONARIES.zh) && !('board.card.teammatesHint' in DICTIONARIES.zh)
  && !('board.card.subagentsHint' in DICTIONARIES.en) && !('board.card.teammatesHint' in DICTIONARIES.en))

// 整行更新（task.updated 本地等价）：总数与 tooltip 明细立刻重绘。
await pushTasks(state.tasks.map(item => item.id === 't-both' ? { ...item, sessionMembers: { subagents: 17, teammates: 9 } } : item))
check('实时刷新：14/14 → 17/9 立刻换字为 17，aria 明细同步',
  textOf(metricOf('t-both', 'agents')) === '17'
  && metricOf('t-both', 'agents')?.getAttribute('aria-label') === '智能体 17 个 · teammate 9 个'
  && agentsPills('t-both').length === 1)
// team 关闭：teammates 归零，总数胶囊仍是一枚，tooltip 写 teammate 0。
await pushTasks(state.tasks.map(item => item.id === 't-both' ? { ...item, sessionMembers: { subagents: 17, teammates: 0 } } : item))
check('实时刷新：teammates→0 仍只有一枚智能体 17，aria = 智能体 17 个 · teammate 0 个',
  textOf(metricOf('t-both', 'agents')) === '17'
  && metricOf('t-both', 'agents')?.getAttribute('aria-label') === '智能体 17 个 · teammate 0 个'
  && agentsPills('t-both').length === 1 && oldPills.every(p => !p.isConnected))
// 新 subagent 出现 → 数字变化，仍只一枚。
await pushTasks(state.tasks.map(item => item.id === 't-both' ? { ...item, sessionMembers: { subagents: 18, teammates: 1 } } : item))
check('实时刷新：18/1 仍只渲染一枚智能体 18 胶囊',
  textOf(metricOf('t-both', 'agents')) === '18'
  && metricOf('t-both', 'agents')?.getAttribute('aria-label') === '智能体 18 个 · teammate 1 个'
  && agentsPills('t-both').length === 1)
// 旧 Host 数组（无字段）→ 消失。
await pushTasks(state.tasks.map(item => item.id === 't-both' ? { ...item, sessionMembers: undefined } : item))
check('实时刷新：sessionMembers 字段消失（旧 Host）→ agents 胶囊消失',
  agentsPills('t-both').length === 0 && metricOf('t-both', 'priority') !== null)

const failed = checks.filter(c => !c.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
if (failed.length) console.log('FAILED: ' + failed.map(c => c.id).join(' | '))
await act(async () => { root.unmount() })
process.exit(failed.length === 0 ? 0 : 1)
