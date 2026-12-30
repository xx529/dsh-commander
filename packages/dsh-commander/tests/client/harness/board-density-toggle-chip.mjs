#!/usr/bin/env node
/**
 * 任务卡密度切换按钮「紧跟元信息行最后一个 chip」— 真实布局 harness。
 *
 * 背景（2026-12-30 用户批注）：详细↔紧凑按钮从标题行右端移到指标胶囊行
 * （`.dshc-card-metrics`）最后一个 chip 之后，同排居中对齐；chip 多/窄卡时随
 * flex-wrap 自然换行；按钮外观、hover/focus 显隐、aria-label 与点击切换保持原样。
 *
 * 覆盖：
 *   1. 结构：每张卡唯一密度按钮在 `.dshc-card-metrics` 内、是最后一个子元素，
 *      前一个兄弟节点就是最后一个 `.dshc-card-metric` chip；标题行不再有按钮。
 *   2. 交互：点击切换详细⇄紧凑，节点不重建、焦点保留、不打开明细；指标行仍在。
 *   3. 几何（无头 Chrome 真实布局）：按钮与末 chip 间距 3px、垂直居中；
 *      换行时落到下一行左缘；无 chip/toggle 重叠、无横向溢出、无越界；
 *      指标行高度不被 26px 按钮撑高；1440 / 1024 / 强制 164·208·252 宽。
 *   4. 截图那张 review 卡同款 chips（42% / 11 / P2 / 10/10，四枚同排）覆盖。
 *   5. hover 显隐：常态 opacity 0 / pointer-events none；鼠标移入卡片后 opacity 1、
 *      位置不变；移出恢复。
 *   6. before 模式（DSH_COMMANDER_TOGGLE_BEFORE=1）：只对旧构建采样并截图，用于对比。
 *
 * 用法：node board-density-toggle-chip.mjs [lib/client.js]
 * env：DSH_COMMANDER_TOGGLE_OUT（默认 tests/artifacts/board-density-toggle-chip）、
 *      DSH_COMMANDER_TOGGLE_SHOTS=0 关截图、DSH_COMMANDER_TOGGLE_BEFORE=1 旧构建对比、
 *      DSH_COMMANDER_TOGGLE_PORT（默认 9882）。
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
const outDir = process.env.DSH_COMMANDER_TOGGLE_OUT !== undefined && process.env.DSH_COMMANDER_TOGGLE_OUT !== ''
  ? resolve(process.env.DSH_COMMANDER_TOGGLE_OUT)
  : resolve(here, '../../artifacts/board-density-toggle-chip')
const takeShots = process.env.DSH_COMMANDER_TOGGLE_SHOTS !== '0'
const beforeMode = process.env.DSH_COMMANDER_TOGGLE_BEFORE === '1'
const prefix = beforeMode ? 'before' : 'after'

if (!existsSync(chromePath)) {
  console.log(`[toggle-chip] SKIP: Chrome not found at ${chromePath}`)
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
    console.error(`[toggle-chip] missing optional dependency "${name}": ${error.message}`)
    console.error('[toggle-chip] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see README.md')
    process.exit(2)
  }
}
const { JSDOM } = load('jsdom')

/* ————————————————————————— 夹具：截图卡 + 多状态/多 chip 数 ————————————————————————— */
const NOW = Date.parse('2026-12-30T21:45:00+08:00')
const dayAt = (hour, minute, second = 0) => new Date(2026, 11, 30, hour, minute, second).getTime()
const ctx = pct => ({ pct, usedTokens: Math.round(128_000 * pct / 100), windowTokens: 128_000 })
const cap = (enabledCount, disabledCount, extra = {}) => ({ status: 'applied', enabledCount, disabledCount, ...extra })
function task(id, status, extra = {}) {
  return {
    id, title: `任务 ${id}`, status, workspaceId: 'ws-commander', workspaceName: 'dsh-commander', priority: 'normal', round: 1,
    pendingContinue: false, primarySessionTitle: `会话 ${id}`,
    createdAt: dayAt(21, 30), statusEnteredAt: dayAt(21, 30), sessionCount: 1,
    acceptanceCount: 0, evidenceInsufficientCount: 0, lastActivityAt: dayAt(21, 30), updatedAt: dayAt(21, 30),
    dependsOn: [], waitingFor: [], gatingWaitingFor: [], dependencyEdges: [], blockingDownstream: 0,
    ready: false, hasPendingDependents: false, pendingDispatch: false, ...extra,
  }
}
const bash = { callId: 'call-bash', name: 'bash', detail: '核对密度按钮与最后一个 chip 的间距', detailSource: 'description', startedAt: NOW - 24_000, endedAt: NOW - 700, durationMs: 23_300, status: 'done' }
const runtime = {
  round: 1, startedAt: NOW - 2_015_000, endedAt: NOW, elapsedMs: 2_015_000, steps: 132,
  roundTokens: 19_300_000, roundTokensTotal: 19_300_000, roundTokensComplete: true, roundTokensSubagents: 0, roundTokensMissing: 0,
  contextPct: 25, contextUsedTokens: 32_000, contextWindowTokens: 128_000,
  sessionRunning: false, sessionLive: true, turnStateKnown: true,
  activity: { phase: 'tool', current: bash, recent: [bash], toolCalls: 132, lastEventAt: NOW - 700, turnStartedAt: NOW - 2_015_000, lastReplyAt: NOW - 28_000 },
}
const tasks = [
  // 用户截图同款：review 卡，四枚 chip 同排「42% 11 P2 10/10」（无 capability chip）。
  task('t-shot-review', 'review', {
    title: '设计任务卡评论区的历史评论展示界面',
    requirement: '任务卡评论区界面与交互',
    workspaceId: 'ws-commander', workspaceName: 'dsh-commander',
    primarySessionId: 'sess-shot', primarySessionTitle: '任务卡评论历史展示设计',
    priority: 'normal', round: 1,
    roundStartedAt: dayAt(20, 42), roundEndedAt: dayAt(21, 0),
    sessionContext: ctx(42),
    sessionMembers: { subagents: 11, teammates: 0 },
    acceptanceCount: 10, evidenceInsufficientCount: 0, reportOutcome: 'delivered',
    createdAt: dayAt(21, 10), statusEnteredAt: dayAt(21, 0),
  }),
  // 运行中：duration + steps + tokens + context + agents + capability + priority = 7 枚，必然折行。
  task('t-running-many', 'running', {
    title: '修正任务卡本轮 token 为会话及子代理合计', requirement: '任务卡运行中信息布局',
    workspaceId: 'ws-commander', workspaceName: 'dsh-commander',
    primarySessionId: 'sess-tokens', primarySessionTitle: '本轮 token 合计会话与子代理',
    roundStartedAt: NOW - 2_015_000, sessionContext: ctx(25), runtime,
    sessionMembers: { subagents: 3, teammates: 1 },
    createdAt: dayAt(20, 50), statusEnteredAt: dayAt(20, 50), capability: cap(2, 188),
  }),
  task('t-queued', 'queued', {
    title: '排队中：补齐任务卡密度的暗色与窄列验收', requirement: '任务卡密度统一', priority: 'low',
    primarySessionId: 'sess-queued', primarySessionTitle: '任务卡密度验收', sessionContext: ctx(12),
    createdAt: dayAt(21, 36), statusEnteredAt: dayAt(21, 36), capability: cap(0, 190, { reason: 'no_capability_selected' }),
  }),
  task('t-blocked', 'blocked', {
    title: '验证任务派发后暂停进入受阻', requirement: '指挥官状态流转验证', priority: 'low',
    workspaceId: 'ws-companion', workspaceName: 'companion-life-ui',
    primarySessionId: 'sess-blocked', primarySessionTitle: '受阻状态测试任务（留窗）', sessionContext: ctx(3),
    roundStartedAt: dayAt(21, 15), block: { reason: '等待用户确认后续派发' }, createdAt: dayAt(21, 12), statusEnteredAt: dayAt(21, 15),
  }),
  task('t-proposed', 'proposed', {
    title: '拆分 Qwen 流式转写灰度准入清单', requirement: 'Qwen 流式转写灰度', priority: 'high',
    workspaceId: 'ws-voice', workspaceName: 'voice-gateway', createdAt: dayAt(21, 32), statusEnteredAt: dayAt(21, 32),
  }),
  task('t-review-cap', 'review', {
    title: '修复任务卡第 1 轮不显示轮次标签', requirement: '任务卡轮次标签',
    primarySessionId: 'sess-round-label', primarySessionTitle: '任务卡轮次标签', priority: 'urgent',
    roundStartedAt: dayAt(20, 26), roundEndedAt: dayAt(20, 34), sessionContext: ctx(26),
    acceptanceCount: 2, evidenceInsufficientCount: 0, reportOutcome: 'delivered', capability: cap(2, 188),
    createdAt: dayAt(19, 50), statusEnteredAt: dayAt(20, 34),
  }),
  task('t-done', 'done', {
    title: '调研 dsh-commander 跨实例的 Agent 发现', requirement: '跨实例 Agent 发现', priority: 'low',
    workspaceId: 'ws-research', workspaceName: 'Research',
    primarySessionId: 'sess-research', primarySessionTitle: '跨实例 Agent 发现', sessionContext: ctx(26),
    acceptanceCount: 1, reportOutcome: 'delivered', createdAt: dayAt(17, 40), statusEnteredAt: dayAt(18, 5),
  }),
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
}

const jsdomGlobals = ['window', 'document', 'Node', 'Element', 'HTMLElement', 'HTMLTextAreaElement', 'HTMLInputElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'CompositionEvent', 'CustomEvent', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'FocusEvent']
const savedGlobals = new Map()

/** 挂载真实 lib/client.js 的看板（jsdom）。返回可交互的容器与卸载函数。 */
async function mountBoard(density, overrides) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true })
  const { window } = dom
  globalThis.window = window
  globalThis.document = window.document
  for (const key of jsdomGlobals) {
    if (key === 'window' || key === 'document') continue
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
  // eslint-disable-next-line no-new-func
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
  return { dom, window, container, root, act, React, moduleExports }
}

function saveGlobals() {
  for (const key of ['window', 'document', ...jsdomGlobals]) savedGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
}
function restoreGlobals() {
  for (const [key, descriptor] of savedGlobals) {
    if (descriptor === undefined) delete globalThis[key]
    else Object.defineProperty(globalThis, key, descriptor)
  }
  savedGlobals.clear()
}

const checks = []
function check(name, ok, detail) {
  checks.push({ name, ok: Boolean(ok) })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}

mkdirSync(outDir, { recursive: true })

/* ————————————————————————— jsdom：结构 + 点击切换 ————————————————————————— */
saveGlobals()
const detailedMount = await mountBoard('detailed')
const compactMount = await mountBoard('compact')

function cardOf(container, id) { return container.querySelector(`.dshc-board-card[data-task-id="${id}"]`) }
function toggleOf(container, id) { return cardOf(container, id)?.querySelector('[data-action="toggle-density"]') ?? null }
function metricsOf(container, id) { return cardOf(container, id)?.querySelector('.dshc-card-metrics') ?? null }
function chipTexts(container, id) { return [...(metricsOf(container, id)?.querySelectorAll(':scope > .dshc-card-metric') ?? [])].map(el => (el.textContent ?? '').trim()) }
function isToggleLastAfterLastChip(container, id) {
  const metrics = metricsOf(container, id)
  const toggle = toggleOf(container, id)
  if (metrics === null || toggle === null) return false
  const chips = [...metrics.querySelectorAll(':scope > .dshc-card-metric')]
  return toggle.parentElement === metrics
    && metrics.lastElementChild === toggle
    && chips.length > 0
    && chips[chips.length - 1].nextElementSibling === toggle
}
const allDetailedIds = [...detailedMount.container.querySelectorAll('.dshc-board-card')].map(card => card.dataset.taskId)
const allCompactIds = [...compactMount.container.querySelectorAll('.dshc-board-card')].map(card => card.dataset.taskId)
if (!beforeMode) {
  check('fixture renders 7 cards across 5 columns in both densities', allDetailedIds.length === 7 && allCompactIds.length === 7, `${allDetailedIds.length} / ${allCompactIds.length}`)
  check('every detailed card has exactly one density toggle inside .dshc-card-metrics, last after the last chip',
    allDetailedIds.every(id => cardOf(detailedMount.container, id).querySelectorAll('[data-action="toggle-density"]').length === 1 && isToggleLastAfterLastChip(detailedMount.container, id)),
    JSON.stringify(allDetailedIds.map(id => [id, isToggleLastAfterLastChip(detailedMount.container, id)])))
  check('every compact card has exactly one density toggle inside .dshc-card-metrics, last after the last chip',
    allCompactIds.every(id => cardOf(compactMount.container, id).querySelectorAll('[data-action="toggle-density"]').length === 1 && isToggleLastAfterLastChip(compactMount.container, id)))
  check('no density toggle remains in the title row (head)',
    allDetailedIds.concat(allCompactIds).every(id => {
      const container = allDetailedIds.includes(id) ? detailedMount.container : compactMount.container
      return cardOf(container, id).querySelector('.dshc-board-card-head [data-action="toggle-density"]') === null
    }))
  check('screenshot review card: four chips in order 42% / 11 / P2 / 10/10, toggle right after 10/10',
    JSON.stringify(chipTexts(detailedMount.container, 't-shot-review')) === JSON.stringify(['42%', '11', 'P2', '10/10'])
    && isToggleLastAfterLastChip(detailedMount.container, 't-shot-review'),
    JSON.stringify(chipTexts(detailedMount.container, 't-shot-review')))
  const shotToggle = toggleOf(detailedMount.container, 't-shot-review')
  check('screenshot card toggle keeps target/label/aria semantics',
    shotToggle?.getAttribute('data-target-density') === 'compact'
    && shotToggle?.getAttribute('aria-label') === '折叠为紧凑卡'
    && shotToggle?.getAttribute('title') === '折叠为紧凑卡'
    && shotToggle?.getAttribute('aria-expanded') === 'true')
  const chipsBefore = [...metricsOf(detailedMount.container, 't-shot-review').children].map(el => el.className)
  await detailedMount.act(async () => { shotToggle.focus() })
  await detailedMount.act(async () => { shotToggle.dispatchEvent(new detailedMount.window.MouseEvent('click', { bubbles: true })) })
  await detailedMount.act(async () => {})
  const afterToggle = toggleOf(detailedMount.container, 't-shot-review')
  check('click switches detailed → compact, same DOM node, focus kept, no detail modal',
    cardOf(detailedMount.container, 't-shot-review').dataset.density === 'compact'
    && afterToggle === shotToggle
    && detailedMount.window.document.activeElement === shotToggle
    && detailedMount.window.document.querySelector('.dshc-dm') === null)
  check('after click the same node stays last in metrics, aria/label flip to expand',
    isToggleLastAfterLastChip(detailedMount.container, 't-shot-review')
    && afterToggle?.getAttribute('data-target-density') === 'detailed'
    && afterToggle?.getAttribute('aria-label') === '展开为详细卡'
    && afterToggle?.getAttribute('aria-expanded') === 'false'
    && [...metricsOf(detailedMount.container, 't-shot-review').children].map(el => el.className).join('|') === chipsBefore.join('|'))
  check('compact card keeps metrics + toggle and hides the body',
    metricsOf(detailedMount.container, 't-shot-review') !== null
    && cardOf(detailedMount.container, 't-shot-review').querySelector('.dshc-board-card-identity') === null
    && cardOf(detailedMount.container, 't-shot-review').querySelector('.dshc-board-card-foot') === null)
  await detailedMount.act(async () => { afterToggle.dispatchEvent(new detailedMount.window.MouseEvent('click', { bubbles: true })) })
  await detailedMount.act(async () => {})
  check('second click restores detailed; label/target/aria flip back; node retained',
    cardOf(detailedMount.container, 't-shot-review').dataset.density === 'detailed'
    && toggleOf(detailedMount.container, 't-shot-review') === shotToggle
    && shotToggle.getAttribute('data-target-density') === 'compact'
    && shotToggle.getAttribute('aria-label') === '折叠为紧凑卡'
    && shotToggle.getAttribute('aria-expanded') === 'true'
    && isToggleLastAfterLastChip(detailedMount.container, 't-shot-review'))
  check('chips after toggle: context 42% / agents 11 / priority P2 / verdict 10/10',
    JSON.stringify(chipTexts(detailedMount.container, 't-shot-review')) === JSON.stringify(['42%', '11', 'P2', '10/10']))
}

/* 生成 Chrome 用的静态快照（详细 / 紧凑），先序列化再卸载。 */
const htmlDetailed = '<!doctype html>\n' + detailedMount.dom.serialize()
const htmlCompact = '<!doctype html>\n' + compactMount.dom.serialize()
await detailedMount.act(async () => { detailedMount.root.unmount() })
await compactMount.act(async () => { compactMount.root.unmount() })
detailedMount.dom.window.close()
compactMount.dom.window.close()
restoreGlobals()

const detailedHtmlPath = resolve(outDir, `fixture-${prefix}-detailed.html`)
const compactHtmlPath = resolve(outDir, `fixture-${prefix}-compact.html`)
writeFileSync(detailedHtmlPath, htmlDetailed)
writeFileSync(compactHtmlPath, htmlCompact)

/* ————————————————————————— Chrome：真实布局几何 ————————————————————————— */
const near = (a, b, eps = 0.6) => Math.abs(a - b) <= eps
const MAX = xs => xs.length === 0 ? 0 : Math.max(...xs)
const MIN = xs => xs.length === 0 ? 0 : Math.min(...xs)

const MEASURE = `(() => {
  const round = (n) => Math.round(n * 100) / 100
  const rect = (el) => { const b = el.getBoundingClientRect(); return { x: round(b.x), y: round(b.y), w: round(b.width), h: round(b.height), right: round(b.right), bottom: round(b.bottom), cx: round(b.x + b.width / 2), cy: round(b.y + b.height / 2) } }
  const cards = [...document.querySelectorAll('.dshc-board-card')].map(card => {
    const cr = card.getBoundingClientRect()
    const metrics = card.querySelector('.dshc-card-metrics')
    const toggle = card.querySelector('.dshc-board-card-density-toggle')
    const head = card.querySelector('.dshc-board-card-head')
    const chips = metrics ? [...metrics.querySelectorAll(':scope > .dshc-card-metric')] : []
    const chipRects = chips.map(el => ({ kind: el.dataset.metric, text: (el.textContent || '').trim(), ...rect(el) }))
    const tr = toggle ? rect(toggle) : null
    const mr = metrics ? rect(metrics) : null
    const hr = head ? rect(head) : null
    const last = chips.length > 0 ? chips[chips.length - 1] : null
    const lr = last ? rect(last) : null
    const prev = toggle ? toggle.previousElementSibling : null
    const tcs = toggle ? getComputedStyle(toggle) : null
    const svg = toggle ? toggle.querySelector('svg') : null
    const svgs = svg ? getComputedStyle(svg) : null
    let chipOverlap = 0
    for (let i = 0; i < chipRects.length; i += 1) for (let j = i + 1; j < chipRects.length; j += 1) {
      const a = chipRects[i], b = chipRects[j]
      if (Math.min(a.right, b.right) - Math.max(a.x, b.x) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > 0.5) chipOverlap += 1
    }
    let toggleChipOverlap = 0
    if (tr) for (const c of chipRects) {
      if (Math.min(tr.right, c.right) - Math.max(tr.x, c.x) > 0.5 && Math.min(tr.bottom, c.bottom) - Math.max(tr.y, c.y) > 0.5) toggleChipOverlap += 1
    }
    const bad = [...card.querySelectorAll('*')].filter(el => {
      const r = el.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0) return false
      return r.left < cr.left - 1 || r.right > cr.right + 1
    }).length
    const sameRow = tr !== null && lr !== null && Math.abs(tr.cy - lr.cy) <= 0.75
    const wrapped = tr !== null && lr !== null && tr.y >= lr.bottom - 0.6
    const lineYs = []
    for (const item of [...chipRects, ...(tr ? [{ cy: tr.cy }] : [])]) {
      if (!lineYs.some(y => Math.abs(y - item.cy) <= 1.5)) lineYs.push(item.cy)
    }
    const lineCount = lineYs.length
    const chipH = lr ? lr.h : 0
    // 期望指标行高 = 每行 chip 高 + 行间 3px gap + 底部 1px padding；
    // 26px 按钮以 -3px 负外边距参与，其所在行高仍为 20px（≤208 时 chip 19px → 该行 +1px）。
    const expectedMetricsHeight = lineCount * chipH + (lineCount - 1) * 3 + 1 + (tr && lr ? Math.max(0, 20 - chipH) : 0)
    return {
      id: card.dataset.taskId, status: card.dataset.status, density: card.dataset.density,
      rect: { x: round(cr.x), y: round(cr.y), w: round(cr.width), h: round(cr.height) },
      metrics: mr ? { ...mr, height: mr.h, childCount: metrics.children.length, childClasses: [...metrics.children].map(el => el.className) } : null,
      chips: chipRects,
      toggle: tr ? {
        ...tr,
        inMetrics: toggle.parentElement === metrics,
        isLastChild: metrics ? metrics.lastElementChild === toggle : false,
        prevIsLastChip: prev !== null && last !== null && prev === last,
        prevClass: prev ? prev.className : null,
        position: tcs.position,
        opacity: tcs.opacity,
        pointerEvents: tcs.pointerEvents,
        borderRadius: tcs.borderRadius,
        borderTopWidth: tcs.borderTopWidth,
        borderTopColor: tcs.borderTopColor,
        backgroundColor: tcs.backgroundColor,
        color: tcs.color,
        transition: tcs.transition,
        svgW: svg ? round(svg.getBoundingClientRect().width) : null,
        svgH: svg ? round(svg.getBoundingClientRect().height) : null,
        svgDisplay: svgs ? svgs.display : null,
        pathCount: svg ? svg.querySelectorAll('path').length : 0,
        svgStrokeWidth: svg ? svg.getAttribute('stroke-width') : null,
        ariaLabel: toggle.getAttribute('aria-label'),
        title: toggle.getAttribute('title'),
        target: toggle.getAttribute('data-target-density'),
        expanded: toggle.getAttribute('aria-expanded'),
      } : null,
      head: hr ? { ...hr, paddingRight: getComputedStyle(head).paddingRight } : null,
      lastChip: lr,
      sameRow,
      wrapped,
      gapAfterLast: tr !== null && lr !== null ? round(tr.x - lr.right) : null,
      rowGap: tr !== null && mr !== null ? round(tr.y - mr.y) : null,
      lineCount,
      chipHeight: chipH,
      expectedMetricsHeight,
      metricsHeightDelta: mr !== null ? round(mr.h - expectedMetricsHeight) : null,
      chipOverlap,
      toggleChipOverlap,
      overflowX: card.scrollWidth - card.clientWidth,
      descendantOverflow: bad,
    }
  })
  return { cards, viewport: { w: innerWidth, h: innerHeight, sw: document.documentElement.scrollWidth }, boardDensity: document.querySelector('.dshc-board')?.dataset.density }
})()`

const chrome = await launchChrome({ port: Number(process.env.DSH_COMMANDER_TOGGLE_PORT ?? '9882'), chromePath })
const report = { mode: prefix, clientPath, viewport: {}, summaries: {}, checks: [], shots: [] }
const URLS = { detailed: pathToFileURL(detailedHtmlPath).href, compact: pathToFileURL(compactHtmlPath).href }
const CARD_COUNT = tasks.length
async function loadSnapshot(density, width, height, theme) {
  await chrome.setMetrics({ width, height, deviceScaleFactor: 1 })
  await chrome.setTheme(theme)
  await chrome.navigate(URLS[density], CARD_COUNT)
  await sleep(120)
}
async function measure() { return chrome.evaluate(MEASURE) }
async function moveMouse(x, y) {
  const params = { type: 'mouseMoved', x, y }
  try {
    await chrome.send('Input.dispatchMouseEvent', params)
  } catch (error) {
    // 极少数情况下无头 Chrome 的 Input 域响应会丢（30s 超时）；同一坐标重试一次。
    await sleep(200)
    await chrome.send('Input.dispatchMouseEvent', params)
  }
}

try {
  mkdirSync(resolve(outDir, 'shots'), { recursive: true })
  if (!beforeMode) {
    /* ——— 1440 暗色：详细 / 紧凑 ——— */
    await loadSnapshot('detailed', 1440, 900, 'dark')
    const d1440 = await measure()
    await loadSnapshot('compact', 1440, 900, 'dark')
    const c1440 = await measure()
    report.viewport['1440-dark'] = { detailed: d1440, compact: c1440 }

    const dShot = d1440.cards.find(c => c.id === 't-shot-review')
    const cShot = c1440.cards.find(c => c.id === 't-shot-review')
    check('1440 detailed screenshot review card: 4 chips on one row with toggle, 3px after last chip, vertically centered',
      dShot?.chips.length === 4
      && dShot.sameRow === true && dShot.wrapped === false
      && near(dShot.gapAfterLast, 3)
      && dShot.toggle?.prevIsLastChip === true && dShot.toggle?.isLastChild === true && dShot.toggle?.inMetrics === true
      && near(dShot.toggle.cy, dShot.lastChip.cy, 0.75),
      JSON.stringify({ chips: dShot?.chips.map(c => c.text), gap: dShot?.gapAfterLast, sameRow: dShot?.sameRow, cy: [dShot?.toggle?.cy, dShot?.lastChip?.cy] }))
    check('1440 compact screenshot review card: same four chips + toggle in same order/position',
      cShot?.chips.length === 4 && cShot.sameRow === true && near(cShot.gapAfterLast, 3)
      && cShot.toggle?.inMetrics === true && cShot.toggle?.isLastChild === true && cShot.toggle?.prevIsLastChip === true)
    check('1440: every card places the toggle last in .dshc-card-metrics, directly after the last chip',
      d1440.cards.every(c => c.toggle?.inMetrics === true && c.toggle?.isLastChild === true && c.toggle?.prevIsLastChip === true)
      && c1440.cards.every(c => c.toggle?.inMetrics === true && c.toggle?.isLastChild === true && c.toggle?.prevIsLastChip === true),
      JSON.stringify(d1440.cards.map(c => [c.id, c.chips.length, c.sameRow, c.wrapped, c.gapAfterLast])))
    check('1440: toggle is 26×26, radius 6, 14px two-path icon, transparent border/bg at rest (same as before)',
      d1440.cards.every(c => c.toggle !== null && near(c.toggle.w, 26) && near(c.toggle.h, 26) && c.toggle.borderRadius === '6px'
        && near(c.toggle.svgW, 14) && near(c.toggle.svgH, 14) && c.toggle.pathCount === 2
        && c.toggle.borderTopWidth === '1px' && c.toggle.backgroundColor === 'rgba(0, 0, 0, 0)'
        && c.toggle.position !== 'absolute'),
      JSON.stringify(d1440.cards.slice(0, 1).map(c => c.toggle)))
    check('1440: chips/toggle never overlap; no horizontal overflow; no descendant clipped',
      d1440.cards.concat(c1440.cards).every(c => c.chipOverlap === 0 && c.toggleChipOverlap === 0 && c.overflowX <= 0.5 && c.descendantOverflow === 0))
    check('1440: each card is either same-row gap 3px or wrapped to the next line at metrics left edge',
      d1440.cards.concat(c1440.cards).every(c => (c.sameRow && near(c.gapAfterLast, 3) && near(c.toggle.cy, c.lastChip.cy, 0.75))
        || (c.wrapped && c.toggle !== null && c.metrics !== null && near(c.toggle.x, c.metrics.x, 0.75))),
      JSON.stringify(d1440.cards.concat(c1440.cards).map(c => [c.id, c.sameRow, c.wrapped, c.gapAfterLast])))
    check('1440: metrics row height equals the chips-only layout (26px toggle with -3px margins does not grow any line)',
      d1440.cards.concat(c1440.cards).every(c => Math.abs(c.metricsHeightDelta) <= 0.75),
      JSON.stringify(d1440.cards.map(c => [c.id, c.lineCount, c.metrics.height, c.expectedMetricsHeight, c.metricsHeightDelta])))
    check('1440: detailed and compact have identical per-card chip count, row mode, gap and metrics height',
      d1440.cards.every(d => { const c = c1440.cards.find(x => x.id === d.id); return c && c.chips.length === d.chips.length && c.sameRow === d.sameRow && c.wrapped === d.wrapped && (d.sameRow ? near(c.gapAfterLast, d.gapAfterLast) : true) && near(c.metrics.height, d.metrics.height) }))
    check('1440: running card with 7 chips wraps chips and still ends with the toggle directly after the last chip',
      (() => { const c = d1440.cards.find(x => x.id === 't-running-many'); return c !== undefined && c.chips.length === 7 && (c.wrapped || c.sameRow) && c.toggle?.prevIsLastChip === true })(),
      JSON.stringify(d1440.cards.find(x => x.id === 't-running-many')?.chips.map(c => c.text)))

    /* ——— 1024 暗色 ——— */
    await loadSnapshot('detailed', 1024, 768, 'dark')
    const d1024 = await measure()
    await loadSnapshot('compact', 1024, 768, 'dark')
    const c1024 = await measure()
    report.viewport['1024-dark'] = { detailed: d1024, compact: c1024 }
    check('1024: every card keeps toggle last after last chip; same-row gap 3 or wrapped at metrics left; no overlap/overflow',
      d1024.cards.concat(c1024.cards).every(c => c.toggle?.inMetrics === true && c.toggle?.isLastChild === true && c.toggle?.prevIsLastChip === true
        && ((c.sameRow && near(c.gapAfterLast, 3) && near(c.toggle.cy, c.lastChip.cy, 0.75)) || (c.wrapped && near(c.toggle.x, c.metrics.x, 0.75)))
        && c.chipOverlap === 0 && c.toggleChipOverlap === 0 && c.overflowX <= 0.5 && c.descendantOverflow === 0 && Math.abs(c.metricsHeightDelta) <= 0.75)
      && d1024.viewport.sw <= 1025 && c1024.viewport.sw <= 1025,
      JSON.stringify(d1024.cards.map(c => [c.id, c.chips.length, c.sameRow, c.wrapped, c.gapAfterLast, c.lineCount, c.metricsHeightDelta])))
    check('1024: detailed/compact geometry parity per card',
      d1024.cards.every(d => { const c = c1024.cards.find(x => x.id === d.id); return c && c.chips.length === d.chips.length && c.sameRow === d.sameRow && c.wrapped === d.wrapped && near(c.toggle.w, d.toggle.w) && near(c.metrics.height, d.metrics.height) }))

    /* ——— 强制宽度 164 / 208 / 252 ——— */
    for (const target of [164, 208, 252]) {
      const inject = `(() => { const st = document.createElement('style'); st.id = 'toggle-forced'; st.textContent = ${JSON.stringify(forcedWidthCss(target))}; document.head.appendChild(st); return true })()`
      await loadSnapshot('detailed', 1440, 4200, 'dark')
      await chrome.evaluate(inject)
      await sleep(160)
      const dw = await measure()
      await loadSnapshot('compact', 1440, 4200, 'dark')
      await chrome.evaluate(inject)
      await sleep(160)
      const cw = await measure()
      report.summaries[`forced-${target}`] = { detailed: dw.cards.map(c => ({ id: c.id, h: c.rect.h, chips: c.chips.length, sameRow: c.sameRow, wrapped: c.wrapped, gap: c.gapAfterLast })), compact: cw.cards.map(c => ({ id: c.id, h: c.rect.h, chips: c.chips.length, sameRow: c.sameRow, wrapped: c.wrapped, gap: c.gapAfterLast })) }
      check(`forced ${target}px: card width ≈ target; toggle last after last chip; same-row 3px or wrapped left; no overlap/overflow`,
        near(dw.cards[0].rect.w, target, 1)
        && dw.cards.concat(cw.cards).every(c => c.toggle?.inMetrics === true && c.toggle?.isLastChild === true && c.toggle?.prevIsLastChip === true
          && ((c.sameRow && near(c.gapAfterLast, 3) && near(c.toggle.cy, c.lastChip.cy, 0.75)) || (c.wrapped && near(c.toggle.x, c.metrics.x, 0.75)))
          && c.chipOverlap === 0 && c.toggleChipOverlap === 0 && c.overflowX <= 0.5 && c.descendantOverflow === 0 && Math.abs(c.metricsHeightDelta) <= 0.75)
        && dw.cards.every(c => near(c.toggle.w, 26) && near(c.toggle.h, 26)),
        JSON.stringify(dw.cards.map(c => [c.id, c.chips.length, c.sameRow, c.wrapped, c.gapAfterLast])))
      check(`forced ${target}px: detailed and compact share chip count + wrap mode`,
        dw.cards.every(d => { const c = cw.cards.find(x => x.id === d.id); return c && c.chips.length === d.chips.length && c.sameRow === d.sameRow && c.wrapped === d.wrapped }))
    }

    /* ——— light 1440 ——— */
    await loadSnapshot('detailed', 1440, 900, 'light')
    const dLight = await measure()
    await loadSnapshot('compact', 1440, 900, 'light')
    const cLight = await measure()
    report.viewport['1440-light'] = { detailed: dLight, compact: cLight }
    check('light theme: toggle geometry/size same as dark; border/background tokens differ from dark',
      dLight.cards.concat(cLight.cards).every(c => c.toggle?.inMetrics === true && c.toggle?.isLastChild === true && near(c.toggle.w, 26) && near(c.toggle.h, 26)
        && ((c.sameRow && near(c.gapAfterLast, 3)) || c.wrapped) && c.overflowX <= 0.5 && c.toggleChipOverlap === 0)
      && (dLight.cards[0].toggle.borderTopColor !== d1440.cards[0].toggle.borderTopColor || dLight.cards[0].toggle.color !== d1440.cards[0].toggle.color))

    /* ——— hover 显隐（CDP 真实鼠标） ——— */
    await loadSnapshot('detailed', 1440, 900, 'dark')
    const rest = await measure()
    const restShot = rest.cards.find(c => c.id === 't-shot-review')
    check('hover rest: toggle opacity 0 / pointer-events none; layout still reserves its slot',
      restShot.toggle.opacity === '0' && restShot.toggle.pointerEvents === 'none' && restShot.toggle.isLastChild === true)
    await moveMouse(restShot.toggle.cx, restShot.toggle.cy)
    await sleep(220)
    const hovered = await measure()
    const hovShot = hovered.cards.find(c => c.id === 't-shot-review')
    check('hover over card: toggle becomes visible (opacity 1) and clickable, bbox unchanged',
      hovShot.toggle.opacity === '1' && hovShot.toggle.pointerEvents === 'auto'
      && near(hovShot.toggle.x, restShot.toggle.x, 0.1) && near(hovShot.toggle.y, restShot.toggle.y, 0.1)
      && near(hovShot.toggle.w, restShot.toggle.w, 0.1) && near(hovShot.toggle.h, restShot.toggle.h, 0.1))
    await moveMouse(2, 2)
    await sleep(220)
    const left = await measure()
    check('mouse leaves: toggle fades back to opacity 0',
      left.cards.find(c => c.id === 't-shot-review').toggle.opacity === '0')

    /* ——— 截图（after） ——— */
    if (takeShots) {
      const shotDir = resolve(outDir, 'shots')
      for (const theme of ['dark', 'light']) {
        await loadSnapshot('detailed', 1440, 900, theme)
        writeFileSync(resolve(shotDir, `${prefix}-detailed-1440-${theme}.png`), await chrome.screenshot({ clip: { x: 0, y: 0, width: 1440, height: 900, scale: 1 } }))
        await loadSnapshot('compact', 1440, 900, theme)
        writeFileSync(resolve(shotDir, `${prefix}-compact-1440-${theme}.png`), await chrome.screenshot({ clip: { x: 0, y: 0, width: 1440, height: 900, scale: 1 } }))
      }
      await loadSnapshot('detailed', 1024, 768, 'dark')
      writeFileSync(resolve(shotDir, `${prefix}-detailed-1024-dark.png`), await chrome.screenshot({ clip: { x: 0, y: 0, width: 1024, height: 768, scale: 1 } }))
      await loadSnapshot('compact', 1024, 768, 'dark')
      writeFileSync(resolve(shotDir, `${prefix}-compact-1024-dark.png`), await chrome.screenshot({ clip: { x: 0, y: 0, width: 1024, height: 768, scale: 1 } }))
      // 同款 chips 的 review 卡特写（hover 才显示按钮，故先移动鼠标到卡片）。
      for (const density of ['detailed', 'compact']) {
        await loadSnapshot(density, 1440, 900, 'dark')
        const m = await measure()
        const c = m.cards.find(x => x.id === 't-shot-review')
        await moveMouse(c.rect.x + c.rect.w / 2, c.rect.y + 40)
        await sleep(220)
        const clip = { x: Math.max(0, Math.round(c.rect.x - 10)), y: Math.max(0, Math.round(c.rect.y - 10)), width: Math.round(c.rect.w + 20), height: Math.round(c.rect.h + 20), scale: 2 }
        writeFileSync(resolve(shotDir, `${prefix}-card-shot-review-${density}-1440-dark.png`), await chrome.screenshot({ clip }))
        writeFileSync(resolve(shotDir, `${prefix}-card-shot-review-${density}-1440-dark-hover.png`), await chrome.screenshot({ clip }))
        await moveMouse(2, 2)
        await sleep(220)
        writeFileSync(resolve(shotDir, `${prefix}-card-shot-review-${density}-1440-dark-rest.png`), await chrome.screenshot({ clip }))
      }
      // 强制 164 窄卡（最窄）+ 252（1440 自然宽）特写：验证换行。
      for (const target of [164, 252]) {
        const inject = `(() => { const st = document.createElement('style'); st.id = 'toggle-forced-shot'; st.textContent = ${JSON.stringify(forcedWidthCss(target))}; document.head.appendChild(st); return true })()`
        for (const density of ['detailed', 'compact']) {
          await loadSnapshot(density, 1440, 4200, 'dark')
          await chrome.evaluate(inject)
          await sleep(160)
          const m = await measure()
          const c = m.cards.find(x => x.id === 't-shot-review')
          await moveMouse(c.rect.x + c.rect.w / 2, c.rect.y + 40)
          await sleep(220)
          const clip = { x: Math.max(0, Math.round(c.rect.x - 10)), y: Math.max(0, Math.round(c.rect.y - 10)), width: Math.round(c.rect.w + 20), height: Math.round(c.rect.h + 20), scale: 2 }
          writeFileSync(resolve(shotDir, `${prefix}-card-shot-review-${density}-${target}-dark-hover.png`), await chrome.screenshot({ clip }))
          await moveMouse(2, 2)
          await sleep(220)
        }
      }
      report.shots = ['detailed/compact 1440 dark/light', 'detailed/compact 1024 dark', 'card shot-review close-ups', 'forced 164/252 close-ups']
    }

    report.summaries['1440-dark'] = {
      detailedHeights: d1440.cards.map(c => Math.round(c.rect.h)),
      compactHeights: c1440.cards.map(c => Math.round(c.rect.h)),
      chipCounts: Object.fromEntries(d1440.cards.map(c => [c.id, c.chips.length])),
      screenshotCard: { chips: dShot.chips.map(c => c.text), gapAfterLast: dShot.gapAfterLast, sameRow: dShot.sameRow, toggle: dShot.toggle },
    }
  } else {
    /* ——— before 模式：只采样旧构建 + 截图 ——— */
    await loadSnapshot('detailed', 1440, 900, 'dark')
    const d1440 = await measure()
    await loadSnapshot('compact', 1440, 900, 'dark')
    const c1440 = await measure()
    report.viewport['1440-dark'] = { detailed: d1440, compact: c1440 }
    const shot = d1440.cards.find(c => c.id === 't-shot-review')
    report.summaries['1440-dark'] = {
      detailedHeights: d1440.cards.map(c => Math.round(c.rect.h)),
      compactHeights: c1440.cards.map(c => Math.round(c.rect.h)),
      chipCounts: Object.fromEntries(d1440.cards.map(c => [c.id, c.chips.length])),
      screenshotCard: shot ? { chips: shot.chips.map(c => c.text), toggleInMetrics: shot.toggle?.inMetrics, toggleRect: shot.toggle, head: shot.head, gapAfterLast: shot.gapAfterLast } : null,
    }
    if (takeShots) {
      const shotDir = resolve(outDir, 'shots')
      for (const theme of ['dark', 'light']) {
        await loadSnapshot('detailed', 1440, 900, theme)
        writeFileSync(resolve(shotDir, `${prefix}-detailed-1440-${theme}.png`), await chrome.screenshot({ clip: { x: 0, y: 0, width: 1440, height: 900, scale: 1 } }))
        await loadSnapshot('compact', 1440, 900, theme)
        writeFileSync(resolve(shotDir, `${prefix}-compact-1440-${theme}.png`), await chrome.screenshot({ clip: { x: 0, y: 0, width: 1440, height: 900, scale: 1 } }))
      }
      await loadSnapshot('detailed', 1024, 768, 'dark')
      writeFileSync(resolve(shotDir, `${prefix}-detailed-1024-dark.png`), await chrome.screenshot({ clip: { x: 0, y: 0, width: 1024, height: 768, scale: 1 } }))
      await loadSnapshot('compact', 1024, 768, 'dark')
      writeFileSync(resolve(shotDir, `${prefix}-compact-1024-dark.png`), await chrome.screenshot({ clip: { x: 0, y: 0, width: 1024, height: 768, scale: 1 } }))
      for (const density of ['detailed', 'compact']) {
        await loadSnapshot(density, 1440, 900, 'dark')
        const m = await measure()
        const c = m.cards.find(x => x.id === 't-shot-review')
        await moveMouse(c.rect.x + c.rect.w / 2, c.rect.y + 40)
        await sleep(220)
        const clip = { x: Math.max(0, Math.round(c.rect.x - 10)), y: Math.max(0, Math.round(c.rect.y - 10)), width: Math.round(c.rect.w + 20), height: Math.round(c.rect.h + 20), scale: 2 }
        writeFileSync(resolve(shotDir, `${prefix}-card-shot-review-${density}-1440-dark-hover.png`), await chrome.screenshot({ clip }))
        await moveMouse(2, 2)
        await sleep(220)
      }
      report.shots = ['before detailed/compact 1440 dark/light', 'before detailed/compact 1024 dark', 'before card shot-review close-ups']
    }
  }
} finally {
  await chrome.close()
}

report.checks = checks
writeFileSync(resolve(outDir, `result-${prefix}.json`), JSON.stringify(report, null, 2))
const failed = checks.filter(c => !c.ok)
console.log(`\n[toggle-chip:${prefix}] ${checks.length - failed.length}/${checks.length} checks passed → ${resolve(outDir, `result-${prefix}.json`)}`)
if (failed.length > 0) console.log('FAILED: ' + failed.map(c => c.name).join(' | '))
process.exit(failed.length === 0 ? 0 : 1)
