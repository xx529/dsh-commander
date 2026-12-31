#!/usr/bin/env node
/**
 * 任务卡元信息新增「会话模型 + 思考强度」chip 的 client harness：
 * 真实 lib/client.js + jsdom + 无头 Chrome 几何/截图。
 *
 * 覆盖：chip 文案（模型 · 思考强度）、aria-label、无原生 title、tabIndex=0；
 * 位置（priority 之后、verdict 之前，verdict 仍无悬停）；focus 0ms / hover 350ms / 离开 120ms /
 * 热切换 80ms / Esc 保留焦点 / 单浮窗 / aria-describedby / role=tooltip 只读；
 * 浮窗显示供应商 provider（display name，缺省回退 id）+ 模型 + 思考强度；默认档位 / 未知档位原样；
 * 中文 / English；SSE 热更新（模型、强度、移除）；旧 Host 无 sessionModel 不显示；空模型不显示；
 * 真实 Chrome：288px 宽、chip 不撑破卡片、浅色 / 深色截图。
 *
 * 用法：DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules node board-session-model.mjs [lib/client.js] [outDir]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DICTIONARIES, fallbackTranslate, interpolate } from '../../../src/client/locales.ts'
import { STYLES } from '../../../src/client/styles.ts'
import { WINDOW_STYLES } from '../../../src/client/window-styles.ts'
import { launchChrome } from './duration-width-chrome.mjs'
import { DSH_HOST_THEME_CSS, contrastRatio, parseCssRgb } from './host-theme.mjs'

const here = dirname(fileURLToPath(import.meta.url))
function depRequire() {
  const modules = process.env.DSH_COMMANDER_HARNESS_MODULES
  if (modules !== undefined && modules !== '') return createRequire(resolve(modules, 'harness-anchor.cjs'))
  return createRequire(fileURLToPath(import.meta.url))
}
const req = depRequire()
function load(name) {
  try { return req(name) } catch (error) {
    console.error(`[board-session-model] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-session-model] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
    process.exit(2)
  }
}

const { JSDOM } = load('jsdom')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const outDir = process.argv[3] ?? resolve(here, '../../artifacts/board-session-model')
const shotsDir = resolve(outDir, 'shots')
const fixturesDir = resolve(outDir, 'fixtures')
mkdirSync(shotsDir, { recursive: true })
mkdirSync(fixturesDir, { recursive: true })

const dom = new JSDOM('<!doctype html><html lang="zh-CN"><body><div id="root"></div></body></html>', {
  url: 'http://localhost/', pretendToBeVisual: true,
})
const { window } = dom
globalThis.window = window
globalThis.document = window.document
const JSDOM_GLOBALS = ['Node', 'Element', 'HTMLElement', 'HTMLTextAreaElement', 'HTMLInputElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'CompositionEvent', 'CustomEvent', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'FocusEvent']
const nodeOriginals = {}
for (const key of JSDOM_GLOBALS) {
  nodeOriginals[key] = globalThis[key]
  if (window[key] !== undefined) globalThis[key] = window[key]
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
window.localStorage.clear()
const sleep = (ms) => new Promise(resolvePromise => setTimeout(resolvePromise, ms))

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
const zhT = (key, vars) => fallbackTranslate(key, vars)
const enT = (key, vars) => interpolate(DICTIONARIES.en[key] ?? key, vars)

const checks = []
const check = (id, ok, detail = '') => {
  checks.push({ id, ok: Boolean(ok), detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail === '' ? '' : ` — ${detail}`}`)
}

/* ----------------------------- fixtures ----------------------------- */
const NOW = Date.now()
function task(id, status, extra = {}) {
  return {
    id, title: `任务 ${id}`, status, workspaceId: 'ws-a', workspaceIds: ['ws-a'], priority: 'normal', round: 1,
    pendingContinue: false, primarySessionId: `sess-${id}`, primarySessionTitle: `会话 ${id}`,
    createdAt: NOW - 3_600_000, statusEnteredAt: NOW - 60_000, sessionCount: 1,
    acceptanceCount: 0, evidenceInsufficientCount: 0,
    lastActivityAt: NOW - 30_000, updatedAt: NOW - 30_000,
    dependsOn: [], waitingFor: [], gatingWaitingFor: [], dependencyEdges: [], blockingDownstream: 0,
    ready: false, hasPendingDependents: false, pendingDispatch: false,
    ...extra,
  }
}
const MODEL_HIGH = { provider: 'tokfans', providerName: 'tokfans-deepseek', model: 'deepseek-flash', reasoningEffort: 'high' }
const runtime = () => ({
  round: 1, startedAt: NOW - 125_000, elapsedMs: 125_000, steps: 2,
  sessionRunning: false, sessionLive: true, turnStateKnown: true,
})
const baseTasks = () => [
  task('t-model', 'running', {
    title: '会话模型 chip：running 当前轮（deepseek-flash · High）',
    runtime: runtime(), sessionModel: MODEL_HIGH,
  }),
  task('t-noname', 'review', {
    title: '没有 providerName、没有 reasoningEffort（旧数据降级）',
    sessionModel: { provider: 'deepseek-official', model: 'deepseek-v4.1-flash-1214' },
    acceptanceCount: 2, evidenceInsufficientCount: 0, reportOutcome: 'delivered',
  }),
  task('t-custom', 'done', {
    title: '未知思考强度 id 原样显示 + 长模型名',
    sessionModel: { provider: 'custom-gateway', providerName: 'Custom Gateway', model: 'custom-vendor-super-long-model-name-2026-12-31', reasoningEffort: 'custom-tier' },
  }),
  task('t-oldhost', 'done', { title: '旧 Host：没有 sessionModel（不显示 chip）' }),
  task('t-emptymodel', 'review', { title: '空模型：不显示 chip', sessionModel: { provider: 'p', model: '' } }),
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
// 与 board-metric-tooltip 相同：补齐 DSH 宿主真实主题 token（尤其 bg-overlay=#61666b 中灰），
// 否则旧代码 fallback 到 bg-layer-2 会让 model 浮窗「发灰」问题在 harness 里漏检。
const hostThemeStyle = document.createElement('style')
hostThemeStyle.textContent = DSH_HOST_THEME_CSS
document.head.appendChild(hostThemeStyle)
const container = document.getElementById('root')

/* -------------------- jsdom rect stubs -------------------- */
const rect = (x, y, w, h) => ({ x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, toJSON() { return { x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h } } })
const chipRects = new Map()
const baseGetRect = window.HTMLElement.prototype.getBoundingClientRect
window.HTMLElement.prototype.getBoundingClientRect = function () {
  if (this.classList && this.classList.contains('dshc-metric-tip')) {
    const kind = this.dataset.kind ?? 'duration'
    const width = ['tokens', 'agents', 'capability'].includes(kind) ? 336 : 288
    return rect(0, 0, width, 168)
  }
  if (this.classList && this.classList.contains('dshc-card-metric')) {
    const card = this.closest('.dshc-board-card')
    const key = `${card?.dataset.taskId ?? ''}|${this.dataset.metric ?? ''}`
    const r = chipRects.get(key)
    if (r !== undefined) return rect(r.x, r.y, r.w, r.h)
    return rect(300, 200, 60, 20)
  }
  return baseGetRect.call(this)
}

const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }
let root = null
const mountBoard = async (t) => {
  root = createRoot(container)
  await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
  await flush()
}
const pushTasks = async (tasks) => {
  state = { ...state, rev: state.rev + 1, tasks }
  await act(async () => { for (const listener of [...listeners]) listener(); await Promise.resolve() })
  await flush()
}
const q = (selector, scope = container) => scope.querySelector(selector)
const cardOf = (id, scope = container) => q(`.dshc-board-card[data-task-id="${id}"]`, scope)
const chipOf = (id, kind, scope = container) => cardOf(id, scope)?.querySelector(`.dshc-card-metric[data-metric="${kind}"]`)
const tipOf = (scope = container) => q('.dshc-metric-tip', scope)
const tipCount = (scope = container) => scope.querySelectorAll('.dshc-metric-tip').length
const textOf = (node) => (node?.textContent ?? '').replace(/\s+/gu, ' ').trim()
const textsOf = (selector, scope) => [...(scope?.querySelectorAll(selector) ?? [])].map(el => textOf(el))
const attr = (el, name) => (el === null || el === undefined ? null : el.getAttribute(name))
const wait = async (ms) => { await act(async () => { await sleep(ms) }) }
const blurActive = async () => { await act(async () => { document.activeElement?.blur?.() }); await wait(150) }
const pressEscape = async () => {
  await act(async () => {
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  })
}
const openByFocus = async (taskId, kind, scope = container) => {
  const chip = chipOf(taskId, kind, scope)
  if (chip === null || chip === undefined) throw new Error(`chip missing ${taskId} ${kind}`)
  await act(async () => { chip.focus() })
  await flush()
  return chip
}
const closeTip = async () => {
  if (tipOf(document) !== null) await pressEscape()
  await blurActive()
  if (tipOf(document) !== null) await pressEscape()
}

/* ------------------------------ snapshots ------------------------------ */
const snapshotScript = `<script>
(function(){
  function place(){
    var tip = document.querySelector('.dshc-metric-tip');
    if (!tip) return;
    var chip = document.querySelector('[aria-describedby="' + tip.id + '"]');
    if (!chip) return;
    var r = chip.getBoundingClientRect(), b = tip.getBoundingClientRect();
    var vw = window.innerWidth, vh = window.innerHeight, m = 12, gap = 8;
    var top = r.bottom + gap, p = 'bottom';
    if (top + b.height > vh - m) {
      var above = r.top - b.height - gap;
      if (above >= m) { top = above; p = 'top'; }
      else { top = Math.max(m, Math.min(vh - b.height - m, above)); p = top < r.top ? 'top' : 'bottom'; }
    }
    top = Math.max(m, Math.min(Math.max(m, vh - b.height - m), top));
    var left = Math.max(m, Math.min(Math.max(m, vw - b.width - m), r.left + r.width / 2 - b.width / 2));
    var ax = Math.max(18, Math.min(b.width - 18, r.left + r.width / 2 - left));
    tip.dataset.placement = p;
    tip.style.left = Math.round(left) + 'px';
    tip.style.top = Math.round(top) + 'px';
    tip.style.setProperty('--arrow-x', Math.round(ax) + 'px');
  }
  window.addEventListener('load', place);
  requestAnimationFrame(function(){ place(); requestAnimationFrame(place); });
})();
</script>`
const serializeSnapshot = () => {
  const html = '<!doctype html>\n' + document.documentElement.outerHTML
  const lang = document.documentElement.getAttribute('lang') ?? 'zh-CN'
  return html.replace(/<html[^>]*>/, `<html lang="${lang}">`).replace('</body>', `${snapshotScript}\n</body>`)
}
const fixtureHtml = new Map()
const saveFixture = (name) => {
  const html = serializeSnapshot()
  fixtureHtml.set(name, html)
  writeFileSync(resolve(fixturesDir, `${name}.html`), html)
}
const openAndSave = async (fixtureName, taskId, kind = 'model') => {
  await openByFocus(taskId, kind)
  const tip = tipOf(container)
  if (tip === null) throw new Error(`fixture ${fixtureName}: tooltip did not open`)
  saveFixture(fixtureName)
  return tip
}

/* =========================== zh =========================== */
await mountBoard(zhT)

const modelChip = chipOf('t-model', 'model')
check('running 卡渲染 model chip', modelChip !== null && modelChip !== undefined)
check('model chip 文案 = 模型 + 思考强度（deepseek-flash·High，与模型选择器一致）', textOf(modelChip) === 'deepseek-flash·High', textOf(modelChip))
check('model chip 无原生 title、tabIndex=0、aria-label 语义摘要',
  attr(modelChip, 'title') === null && attr(modelChip, 'tabindex') === '0'
  && attr(modelChip, 'aria-label') === '会话模型 deepseek-flash · 思考强度 High',
  String(attr(modelChip, 'aria-label')))
const reviewKinds = [...(cardOf('t-noname')?.querySelectorAll('.dshc-card-metrics .dshc-card-metric') ?? [])].map(el => el.dataset.metric)
check('review 卡顺序：model → priority → verdict（verdict 仍在末尾）',
  JSON.stringify(reviewKinds) === JSON.stringify(['model', 'priority', 'verdict']), reviewKinds.join(','))
const verdictBtn = cardOf('t-noname')?.querySelector('.dshc-card-metric[data-metric="verdict"]')
await act(async () => { verdictBtn.focus() })
check('聚焦 verdict 仍不打开浮窗（不破坏验收证据不悬停）', tipCount(container) === 0)
await blurActive()

/* focus 立即打开 */
let chip = await openByFocus('t-model', 'model')
let tip = tipOf(container)
check('focus 立即打开 model 浮窗（0ms）', tip !== null)
check('同一时刻仅一个浮窗；aria-describedby 指向浮窗 id；role=tooltip',
  tip !== null && tipCount(container) === 1 && tip.id !== '' && tip.getAttribute('role') === 'tooltip' && chip.getAttribute('aria-describedby') === tip.id)
check('model 浮窗：标题会话模型 / kicker 当前会话 / hero deepseek-flash',
  textOf(tip?.querySelector('.dshc-metric-tip-title')) === '会话模型'
  && textOf(tip?.querySelector('.dshc-metric-tip-kicker')) === '当前会话'
  && textOf(tip?.querySelector('.dshc-metric-tip-hero')) === 'deepseek-flash',
  `${textOf(tip?.querySelector('.dshc-metric-tip-title'))} | ${textOf(tip?.querySelector('.dshc-metric-tip-hero'))}`)
check('model 浮窗行：供应商 tokfans-deepseek / 模型 deepseek-flash / 思考强度 High',
  JSON.stringify(textsOf('.dshc-metric-tip-label', tip)) === JSON.stringify(['供应商', '模型', '思考强度'])
  && JSON.stringify(textsOf('.dshc-metric-tip-value', tip)) === JSON.stringify(['tokfans-deepseek', 'deepseek-flash', 'High']),
  textsOf('.dshc-metric-tip-value', tip).join(' | '))
check('浮窗只读：无 button/link、无 aria-live', tip.querySelectorAll('button,a').length === 0 && tip.getAttribute('aria-live') === null)
check('model 浮窗不参与列表滚动（无 scroll 容器）', tip.querySelector('[data-metric-tip-scroll="true"]') === null)
saveFixture('zh-model')
await pressEscape()
check('Esc 关闭浮窗且保留 chip 焦点', tipCount(container) === 0 && document.activeElement === chip)

/* 热切换：priority → model → 单浮窗 */
await openByFocus('t-model', 'priority')
check('热切换起点：priority 浮窗打开', tipOf(container)?.dataset.kind === 'priority')
await wait(30)
await openByFocus('t-model', 'model')
await wait(120)
check('热切换后仅一个浮窗且为 model', tipCount(container) === 1 && tipOf(container)?.dataset.kind === 'model')
await blurActive()

/* hover 350ms 打开 / 离开 120ms 关闭 */
chip = chipOf('t-model', 'model')
await act(async () => { chip.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body })) })
await wait(200)
check('hover 200ms 时尚未打开（350ms 延迟）', tipCount(container) === 0)
await wait(230)
check('hover 超过 350ms 打开 model 浮窗', tipOf(container)?.dataset.kind === 'model')
await act(async () => { chip.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })) })
await wait(50)
check('离开 50ms 时仍保持（120ms 关闭延迟）', tipCount(container) === 1)
await wait(110)
check('离开 120ms 后关闭', tipCount(container) === 0)

/* 无 providerName / 无 effort → 回退 provider id / 默认 */
await openByFocus('t-noname', 'model')
tip = tipOf(container)
check('无 providerName 回退 provider id；无 effort = Default；长模型名完整显示',
  JSON.stringify(textsOf('.dshc-metric-tip-value', tip)) === JSON.stringify(['deepseek-official', 'deepseek-v4.1-flash-1214', 'Default'])
  && textOf(tip?.querySelector('.dshc-metric-tip-hero')) === 'deepseek-v4.1-flash-1214',
  textsOf('.dshc-metric-tip-value', tip).join(' | '))
check('无 effort 的 chip 仍显示「· Default」（textContent 无空格，靠 flex gap）', textOf(chipOf('t-noname', 'model')) === 'deepseek-v4.1-flash-1214·Default', textOf(chipOf('t-noname', 'model')))
saveFixture('zh-model-default')
await pressEscape()
await blurActive()

/* 未知 effort 原样显示 + 长模型名截断结构 */
await openByFocus('t-custom', 'model')
tip = tipOf(container)
check('未知 effort id 原样显示（custom-tier），providerName 优先',
  textsOf('.dshc-metric-tip-value', tip).at(0) === 'Custom Gateway'
  && textsOf('.dshc-metric-tip-value', tip).at(-1) === 'custom-tier',
  textsOf('.dshc-metric-tip-value', tip).join(' | '))
check('长模型名 chip 有可截断结构（dshc-model-chip-model）且 aria-label 保留完整模型名',
  chipOf('t-custom', 'model')?.querySelector('.dshc-model-chip-model') !== null
  && (attr(chipOf('t-custom', 'model'), 'aria-label') ?? '').includes('custom-vendor-super-long-model-name-2026-12-31'))
saveFixture('zh-model-custom')
await pressEscape()
await blurActive()

/* 旧 Host / 空模型不显示 chip */
check('旧 Host 无 sessionModel → 无 model chip', chipOf('t-oldhost', 'model') === null)
check('空模型（model=""）→ 无 model chip', chipOf('t-emptymodel', 'model') === null)
const oldKinds = [...(cardOf('t-oldhost')?.querySelectorAll('.dshc-card-metric') ?? [])].map(el => el.dataset.metric)
check('旧 Host 卡其它 chip 不受影响（仅 priority）', JSON.stringify(oldKinds) === JSON.stringify(['priority']), oldKinds.join(','))

/* 各思考强度值统一为 DSH 模型选择器文案（zh 界面也显示英文名，不本地化） */
for (const [effort, label] of [['off', 'Off'], ['minimal', 'Minimal'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['xhigh', 'Xhigh'], ['max', 'Max']]) {
  const list = baseTasks()
  list[0] = { ...list[0], sessionModel: { ...MODEL_HIGH, reasoningEffort: effort } }
  await pushTasks(list)
  const effortChip = chipOf('t-model', 'model')
  check(`zh 界面 effort=${effort} → chip 显示 ${label}（不本地化）`,
    textOf(effortChip) === `deepseek-flash·${label}`
    && (attr(effortChip, 'aria-label') ?? '') === `会话模型 deepseek-flash · 思考强度 ${label}`,
    textOf(effortChip))
}
// 缺省：DSH 的 effort.providerDefault -> Default（zh 界面也是英文 Default）
{
  const list = baseTasks()
  list[0] = { ...list[0], sessionModel: { provider: 'tokfans', providerName: 'tokfans-deepseek', model: 'deepseek-flash' } }
  await pushTasks(list)
  check('zh 界面 effort 缺省 → Default', textOf(chipOf('t-model', 'model')) === 'deepseek-flash·Default', textOf(chipOf('t-model', 'model')))
  await openByFocus('t-model', 'model')
  check('zh 浮窗 effort 缺省 → Default', textsOf('.dshc-metric-tip-value', tipOf(container)).at(-1) === 'Default', textsOf('.dshc-metric-tip-value', tipOf(container)).join(' | '))
  await pressEscape()
  await blurActive()
}
// Host 按选择器目录解析出的 effort.name 优先（自定义名 / defaultEffort 的 name）
{
  const list = baseTasks()
  list[0] = { ...list[0], sessionModel: { ...MODEL_HIGH, reasoningEffortLabel: 'Deep' } }
  await pushTasks(list)
  await openByFocus('t-model', 'model')
  check('Host 解析的 reasoningEffortLabel 优先（catalog name）',
    textOf(chipOf('t-model', 'model')) === 'deepseek-flash·Deep'
    && textsOf('.dshc-metric-tip-value', tipOf(container)).at(-1) === 'Deep',
    `${textOf(chipOf('t-model', 'model'))} / ${textsOf('.dshc-metric-tip-value', tipOf(container)).join(' | ')}`)
  await pressEscape()
  await blurActive()
}
await pushTasks(baseTasks())

/* SSE 热更新：chip + 打开的浮窗同步更新；移除后 chip 消失 */
chip = await openByFocus('t-model', 'model')
let tasks = baseTasks()
tasks[0] = { ...tasks[0], sessionModel: { provider: 'deepseek-official', providerName: 'DeepSeek 官方', model: 'deepseek-pro', reasoningEffort: 'max' } }
await pushTasks(tasks)
check('SSE 更新后 chip 文案更新（deepseek-pro·Max）', textOf(chipOf('t-model', 'model')) === 'deepseek-pro·Max', textOf(chipOf('t-model', 'model')))
tip = tipOf(container)
check('SSE 更新后已打开的浮窗原地刷新（供应商/模型/强度）',
  tip !== null && JSON.stringify(textsOf('.dshc-metric-tip-value', tip)) === JSON.stringify(['DeepSeek 官方', 'deepseek-pro', 'Max']),
  textsOf('.dshc-metric-tip-value', tip).join(' | '))
tasks = baseTasks()
tasks[0] = { ...tasks[0], sessionModel: undefined }
await pushTasks(tasks)
check('SSE 移除 sessionModel → chip 消失、浮窗关闭', chipOf('t-model', 'model') === null && tipCount(container) === 0)
await blurActive()
await pushTasks(baseTasks())

/* =========================== English =========================== */
await act(async () => { root.unmount() })
root = null
await mountBoard(enT)
check('English chip：deepseek-flash·High',
  textOf(chipOf('t-model', 'model')) === 'deepseek-flash·High', textOf(chipOf('t-model', 'model')))
check('English aria-label：Session model … reasoning effort High',
  attr(chipOf('t-model', 'model'), 'aria-label') === 'Session model deepseek-flash · reasoning effort High',
  String(attr(chipOf('t-model', 'model'), 'aria-label')))
await openByFocus('t-model', 'model')
tip = tipOf(container)
check('English 浮窗：Session model / Current session / Provider · Model · Reasoning',
  textOf(tip?.querySelector('.dshc-metric-tip-title')) === 'Session model'
  && textOf(tip?.querySelector('.dshc-metric-tip-kicker')) === 'Current session'
  && JSON.stringify(textsOf('.dshc-metric-tip-label', tip)) === JSON.stringify(['Provider', 'Model', 'Reasoning'])
  && JSON.stringify(textsOf('.dshc-metric-tip-value', tip)) === JSON.stringify(['tokfans-deepseek', 'deepseek-flash', 'High']),
  textsOf('.dshc-metric-tip-value', tip).join(' | '))
saveFixture('en-model')
await pressEscape()
await blurActive()
await openByFocus('t-noname', 'model')
tip = tipOf(container)
check('English 默认档位：Default', textsOf('.dshc-metric-tip-value', tip).at(-1) === 'Default', textsOf('.dshc-metric-tip-value', tip).join(' | '))
saveFixture('en-model-default')
await pressEscape()
await blurActive()

/* =========================== real Chrome =========================== */
await act(async () => { if (root !== null) root.unmount() })
root = null
for (const key of JSDOM_GLOBALS) {
  if (nodeOriginals[key] === undefined) delete globalThis[key]
  else globalThis[key] = nodeOriginals[key]
}
const chromePath = process.env.DSH_COMMANDER_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const report = { checks: [], shots: [], geometry: {} }
let chrome = null
if (existsSync(chromePath)) {
  chrome = await launchChrome({ port: Number(process.env.DSH_COMMANDER_SESSION_MODEL_PORT ?? '9898'), chromePath })
  const measure = `(() => {
    const tip = document.querySelector('.dshc-metric-tip');
    if (!tip) return null;
    const chip = document.querySelector('[aria-describedby="' + tip.id + '"]');
    const r = tip.getBoundingClientRect();
    const c = chip ? chip.getBoundingClientRect() : null;
    const card = chip ? chip.closest('.dshc-board-card') : null;
    const cr = card ? card.getBoundingClientRect() : null;
    const cs = getComputedStyle(tip);
    const modelEl = chip ? chip.querySelector('.dshc-model-chip-model') : null;
    return {
      tip: { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom },
      chip: c ? { x: c.x, y: c.y, w: c.width, h: c.height, right: c.right } : null,
      card: cr ? { x: cr.x, width: cr.width, right: cr.right } : null,
      kind: tip.dataset.kind, placement: tip.dataset.placement,
      bg: cs.backgroundColor, color: cs.color, borderColor: cs.borderColor, radius: cs.borderTopLeftRadius, zIndex: cs.zIndex,
      backdropFilter: cs.backdropFilter, filter: cs.filter, textShadow: cs.textShadow,
      opacity: cs.opacity, mixBlendMode: cs.mixBlendMode, transform: cs.transform, backgroundImage: cs.backgroundImage,
      textProbe: ['.dshc-metric-tip-title', '.dshc-metric-tip-hero', '.dshc-metric-tip-label', '.dshc-metric-tip-value', '.dshc-metric-tip-kicker']
        .flatMap(sel => [...tip.querySelectorAll(sel)].map(el => ({ sel, color: getComputedStyle(el).color }))),
      text: tip.textContent.replace(/\\s+/gu, ' ').trim(),
      chipText: chip ? chip.textContent.replace(/\\s+/gu, ' ').trim() : null,
      chipOverflow: chip ? chip.scrollWidth > chip.clientWidth + 1 : null,
      modelClipped: modelEl ? modelEl.scrollWidth > modelEl.clientWidth + 1 : null,
      viewport: { w: innerWidth, h: innerHeight },
    };
  })()`
  try {
    const specs = [
      { name: 'zh-model', theme: 'dark' },
      { name: 'zh-model-default', theme: 'dark' },
      { name: 'zh-model-custom', theme: 'dark' },
      { name: 'en-model', theme: 'dark' },
      { name: 'zh-model', label: 'light-model', theme: 'light' },
    ]
    const seen = {}
    for (const spec of specs) {
      const label = spec.label ?? spec.name
      await chrome.setMetrics({ width: 1440, height: 1000, deviceScaleFactor: 1 })
      await chrome.setTheme(spec.theme)
      await chrome.navigate(pathToFileURL(resolve(fixturesDir, `${spec.name}.html`)).href, 5)
      await sleep(260)
      const info = await chrome.evaluate(measure)
      report.geometry[label] = info
      seen[label] = info
      if (info === null) { check(`Chrome ${label}: 浮窗渲染`, false, 'no tooltip'); continue }
      const pad = 24
      const x = Math.max(0, Math.floor(Math.min(info.tip.x, info.chip?.x ?? info.tip.x) - pad))
      const y = Math.max(0, Math.floor(Math.min(info.tip.y, info.chip?.y ?? info.tip.y) - pad))
      const r = Math.min(info.viewport.w - 1, Math.ceil(Math.max(info.tip.right, info.chip ? info.chip.right : info.tip.right) + pad))
      const b = Math.min(info.viewport.h - 1, Math.ceil(Math.max(info.tip.bottom, info.chip ? info.chip.y + info.chip.h : info.tip.bottom) + pad))
      const buf = await chrome.screenshot({ clip: { x, y, width: r - x, height: b - y, scale: 2 } })
      writeFileSync(resolve(shotsDir, `${label}.png`), buf)
      report.shots.push(`${label}.png`)
      if (label === 'zh-model') {
        const full = await chrome.screenshot()
        writeFileSync(resolve(shotsDir, 'overview-dark-model.png'), full)
        report.shots.push('overview-dark-model.png')
      }
    }
    const z = seen['zh-model']
    const e = seen['en-model']
    const l = seen['light-model']
    check('Chrome 实测：model 浮窗仍为紧凑 288px 宽（圆角 12px / z-index 35）',
      z !== null && Math.round(z.tip.w) === 288 && z.radius === '12px' && z.zIndex === '35',
      `w=${z?.tip.w} r=${z?.radius} z=${z?.zIndex}`)
    check('Chrome 实测：英文浮窗同样 288px 宽', e !== null && Math.round(e.tip.w) === 288, `w=${e?.tip.w}`)
    check('Chrome 实测：默认下方 gap 8px、不超出 12px 视口边距',
      z !== null && z.placement === 'bottom' && z.tip.x >= 12 && z.tip.right <= z.viewport.w - 12
      && Math.abs(z.tip.y - (z.chip.y + z.chip.h + 8)) <= 1,
      `${z?.placement}@${z?.tip.y} chipBottom=${z ? z.chip.y + z.chip.h : '?'}`)
    check('Chrome 实测：chip 不溢出卡片、模型文本可截断（长模型名）、文案含模型与强度',
      z !== null && z.card !== null && z.chip !== null && z.chip.right <= z.card.right + 1
      && z.chipOverflow === false && z.chipText === 'deepseek-flash·High',
      `chipRight=${z?.chip?.right} cardRight=${z?.card?.right} chipText=${z?.chipText}`)
    check('Chrome 实测：长模型 chip 在窄宽度下由 ellipsis 截断而不撑破卡片（zh-model-custom 卡）',
      seen['zh-model-custom'] !== null && seen['zh-model-custom'].chip !== null && seen['zh-model-custom'].card !== null
      && seen['zh-model-custom'].chip.right <= seen['zh-model-custom'].card.right + 1,
      `chipRight=${seen['zh-model-custom']?.chip?.right} cardRight=${seen['zh-model-custom']?.card?.right} clipped=${seen['zh-model-custom']?.modelClipped}`)
    check('Chrome 实测：浮窗文本 = 会话模型 当前会话 deepseek-flash 供应商 tokfans-deepseek 模型 deepseek-flash 思考强度 High',
      z !== null && (z.text ?? '').replace(/\\s+/gu, '') === '会话模型当前会话deepseek-flash供应商tokfans-deepseek模型deepseek-flash思考强度High', z?.text)
    check('Chrome 实测：浅色主题背景为亮色、文字为深色（主题 token 自适应）',
      l !== null && l.bg !== z?.bg && (() => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/u.exec(l.bg ?? ''); return m !== null && (Number(m[1]) + Number(m[2]) + Number(m[3])) / 3 > 180 })()
      && (() => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/u.exec(l.color ?? ''); return m !== null && (Number(m[1]) + Number(m[2]) + Number(m[3])) / 3 < 120 })(),
      `dark=${z?.bg} light=${l?.bg}`)
    // v0.5.60：model 浮窗与 7 类旧浮窗统一：不透明 layer-2 实色底 + 无滤镜/阴影 + 正文对比度 ≥4.5。
    const opaque = (value) => { const p = parseCssRgb(value ?? ''); return p !== null && p[3] === 1 }
    check('Chrome 实测：model 浮窗底色为不透明 layer-2（深色 rgb(44,44,46) / 浅色 rgb(255,255,255)），不再是 bg-overlay 中灰',
      z !== null && l !== null && opaque(z.bg) && z.bg === 'rgb(44, 44, 46)' && opaque(l.bg) && l.bg === 'rgb(255, 255, 255)',
      `dark=${z?.bg} light=${l?.bg}`)
    check('Chrome 实测：model 浮窗无 backdrop-filter/filter/text-shadow/混合模式，稳定态 opacity=1 transform=none',
      z !== null && z.backdropFilter === 'none' && z.filter === 'none' && z.textShadow === 'none' && z.mixBlendMode === 'normal'
      && z.opacity === '1' && z.transform === 'none' && z.backgroundImage === 'none',
      `${z?.backdropFilter}/${z?.filter}/${z?.textShadow}/${z?.transform}`)
    const modelProbes = Object.values(seen).filter(Boolean)
    const failures = []
    let minContrast = Infinity
    for (const info of modelProbes) {
      for (const probe of info.textProbe ?? []) {
        const ratio = contrastRatio(probe.color, info.bg)
        if (ratio !== null) minContrast = Math.min(minContrast, ratio)
        if (ratio === null || ratio < 4.5) failures.push(`${probe.sel}:${probe.color}@${info.bg}=${ratio}`)
      }
    }
    check('Chrome 实测：model 浮窗 title/hero/label/value/kicker 对比度均 ≥ 4.5:1（深色 + 浅色 + 英文）',
      failures.length === 0 && Number.isFinite(minContrast),
      failures.length === 0 ? `min=${minContrast.toFixed(2)}:1` : failures.slice(0, 4).join(' | '))
  } finally {
    await chrome.close()
  }
} else {
  console.log(`[board-session-model] SKIP Chrome geometry/screenshots: Chrome not found at ${chromePath}`)
}

const failed = checks.filter(item => !item.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed${report.shots.length > 0 ? `; ${report.shots.length} screenshots → ${shotsDir}` : ''}`)
if (failed.length > 0) console.log('FAILED:', failed.map(item => item.id).join(' | '))
writeFileSync(resolve(outDir, 'result.json'), JSON.stringify({ at: new Date().toISOString(), total: checks.length, passed: checks.length - failed.length, failed: failed.map(item => ({ id: item.id, detail: item.detail })), checks, geometry: report.geometry, shots: report.shots }, null, 2))
if (root !== null) await act(async () => { root.unmount() })
process.exit(failed.length === 0 ? 0 : 1)
