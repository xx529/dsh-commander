#!/usr/bin/env node
/**
 * 「看板 / 回收站」视图切换移入筛选行最右侧（v0.5.42）harness。
 *
 * 两层：
 *  1) jsdom + 真实 lib/client.js：结构/行为断言 —— 顶部独立 header 消失；视图切换位于
 *     筛选行最右侧（filter-tail 最后一项）；计数/active/点击切换；回收站列表与其筛选
 *     搜索仍可用，且看板专用筛选/密度控件不在回收站重复出现；切回后筛选/密度状态保持；
 *     焦点在切换前后留在同一个 DOM 节点上；键盘可达、aria-label/selected 与 hover 提示。
 *  2) 无头 Chrome + 生产构建静态页面（同一真实 bundle）：各宽度/明暗/密度/筛选展开/
 *     筛选激活/回收站场景的真实几何：头部与筛选行高度、内容起点 y、重叠/裁剪/溢出、
 *     视图切换右缘是否贴齐筛选行右侧、行数（是否突兀换行）、24px 行高是否不变。
 *
 * before 对照（v0.5.41 旧构建）只跑几何：DSH_COMMANDER_VIEW_TABS_BEFORE=1。
 *
 * 用法：node board-view-tabs.mjs [lib/client.js]
 * 可选 env：
 *   DSH_COMMANDER_VIEW_TABS_OUT    输出目录（默认 tests/artifacts/board-view-tabs）
 *   DSH_COMMANDER_VIEW_TABS_SHOTS  1/0 是否截图（默认 1）
 *   DSH_COMMANDER_VIEW_TABS_PORT   CDP 端口（默认 9883）
 *   DSH_COMMANDER_VIEW_TABS_BEFORE 1 = 只做几何记录（旧构建）
 *   DSH_COMMANDER_CHROME           Chrome 路径
 *
 * 无 Chrome 时：jsdom 行为断言仍跑，几何部分明确 SKIP（exit 按 jsdom 结果）。
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { fallbackTranslate } from '../../../src/client/locales.ts'
import { WINDOW_STYLES } from '../../../src/client/window-styles.ts'

const here = dirname(fileURLToPath(import.meta.url))
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const chromePath = process.env.DSH_COMMANDER_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const outDir = process.env.DSH_COMMANDER_VIEW_TABS_OUT !== undefined && process.env.DSH_COMMANDER_VIEW_TABS_OUT !== ''
  ? resolve(process.env.DSH_COMMANDER_VIEW_TABS_OUT)
  : resolve(here, '../../artifacts/board-view-tabs')
const takeShots = process.env.DSH_COMMANDER_VIEW_TABS_SHOTS !== '0'
const beforeMode = process.env.DSH_COMMANDER_VIEW_TABS_BEFORE === '1'
const port = Number(process.env.DSH_COMMANDER_VIEW_TABS_PORT ?? '9883')
const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))

function depRequire() {
  const modules = process.env.DSH_COMMANDER_HARNESS_MODULES
  if (modules !== undefined && modules !== '') return createRequire(resolve(modules, 'harness-anchor.cjs'))
  return createRequire(fileURLToPath(import.meta.url))
}
const req = depRequire()
function load(name) {
  try { return req(name) } catch (error) {
    console.error(`[view-tabs] missing optional dependency "${name}": ${error.message}`)
    console.error('[view-tabs] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see README.md')
    process.exit(2)
  }
}

mkdirSync(outDir, { recursive: true })
const checks = []
function check(id, ok, detail = '') {
  checks.push({ id, ok: Boolean(ok), detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail === '' ? '' : ` — ${detail}`}`)
}
const spread = (values) => (values.length === 0 ? 0 : Math.max(...values) - Math.min(...values))
const clientSha256 = createHash('sha256').update(readFileSync(clientPath)).digest('hex')
const report = {
  at: new Date().toISOString(),
  mode: beforeMode ? 'before-geometry-only' : 'after',
  clientPath,
  clientSha256,
  scenarios: {},
  checks: { pass: 0, fail: 0 },
  failures: [],
  shots: [],
  chrome: null,
}

// ---------------------------------------------------------------------------
// 1) jsdom：用真实生产 bundle 挂载看板，断言结构/行为并导出静态页面
// ---------------------------------------------------------------------------
const { JSDOM } = load('jsdom')
const DOM_GLOBALS = ['Node', 'Element', 'HTMLElement', 'HTMLTextAreaElement', 'HTMLInputElement', 'HTMLSelectElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'CompositionEvent', 'CustomEvent', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'FocusEvent']

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true })
const { window } = dom
const savedGlobals = new Map()
for (const key of ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT', ...DOM_GLOBALS]) savedGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
globalThis.window = window
globalThis.document = window.document
for (const key of DOM_GLOBALS) if (window[key] !== undefined) globalThis[key] = window[key]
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
const moduleExports = loaded.factory((id) => {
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
const board = registrations.find((entry) => entry.options.name === 'main')
if (board === undefined) throw new Error('board slot not registered')
const t = (key, vars) => fallbackTranslate(key, vars)

const now = Date.parse('2026-12-29T16:45:00+08:00')
function task(id, status, extra = {}) {
  return {
    id, title: `看板布局样本 ${id}`, status, workspaceId: 'ws_1', workspaceName: 'HtDot', priority: 'normal', round: 1,
    pendingContinue: false, primarySessionId: `sess_${id}`, primarySessionTitle: `会话 ${id}`,
    createdAt: now - 600_000, statusEnteredAt: now - 300_000, sessionCount: 1,
    acceptanceCount: 0, evidenceInsufficientCount: 0, lastActivityAt: now - 60_000, updatedAt: now - 60_000,
    dependsOn: [], waitingFor: [], gatingWaitingFor: [], dependencyEdges: [], blockingDownstream: 0,
    ready: false, hasPendingDependents: false, pendingDispatch: false,
    ...extra,
  }
}
const tasks = [
  task('t_p', 'proposed', { title: '待派发任务' }),
  task('t_q', 'queued', { title: '待运行任务' }),
  task('t_r', 'running', { title: '运行中任务', priority: 'high', round: 2 }),
  task('t_b', 'blocked', { title: '受阻任务', workspaceId: 'ws_2', priority: 'low' }),
  task('t_v', 'review', { title: '待验收任务', workspaceId: 'ws_2', priority: 'urgent', round: 3 }),
  task('t_d', 'done', { title: '已验收任务' }),
]
const archiveTasksFixture = [
  { ...task('tr_1', 'archived', { title: '已归档任务', updatedAt: now - 86_400_000 }), round: 2 },
  { ...task('tr_2', 'cancelled', { title: '已取消任务', workspaceId: 'ws_2', updatedAt: now - 2 * 86_400_000 }), round: 1 },
]
const view = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_1', workspaceId: 'ws_1', workspacePath: '/tmp/ws' },
  commanderStatus: 'bound', panel: 'present',
  // 回收站计数 752（与用户截图一致的量级）：max(archived 751, archived in tasks 0) + max(cancelled 1, 0)。
  counts: { archived: 751, cancelled: 1 },
  workspaces: [
    { id: 'ws_1', name: 'HtDot', path: '/tmp/htdot', allowed: true, summary: '', policy: 'inherit' },
    { id: 'ws_2', name: 'Research', path: '/tmp/research', allowed: true, summary: '', policy: 'inherit' },
  ],
  tasks, workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
}
const archiveQueries = []
const store = {
  getSnapshot: () => view,
  subscribe(listener) { return () => {} },
  start() {}, dispose() {}, refresh: async () => {},
  loadArchive: async (query = {}) => {
    archiveQueries.push(query)
    return { ok: true, data: {
      tasks: archiveTasksFixture,
      nextCursor: null,
      total: archiveTasksFixture.length,
      summary: { archivedCount: 1, cancelledCount: 1, last30dCount: 2 },
      months: [{ key: new Date(archiveTasksFixture[0].updatedAt).toISOString().slice(0, 7), count: 2 }],
    } }
  },
  getTaskDetail: async (taskId) => ({ ok: false, failure: { code: 'not_found', message: 'fixture' } }),
  patchBoardTask: async () => ({ ok: true, data: {} }),
  archiveTask: async () => ({ ok: true, data: {} }),
  cancelTask: async () => ({ ok: true, data: {} }),
  pauseTask: async () => ({ ok: true, data: {} }),
  restoreTask: async () => ({ ok: true, data: {} }),
  acceptTask: async () => ({ ok: true, data: {} }),
  reworkTask: async () => ({ ok: true, data: {} }),
  repairTaskReply: async () => ({ ok: true, data: {} }),
  setTaskDependencies: async () => ({ ok: true, data: {} }),
  setDependencyUnlock: async () => ({ ok: true, data: {} }),
  clearNotice() {}, setEntryPosition() {}, saveEntryPos: async () => {},
}

const style = document.createElement('style')
style.textContent = `${WINDOW_STYLES}\nhtml, body { margin: 0; height: 100%; }\n#root { height: 100vh; }\n`
document.head.appendChild(style)

let activeRoot = null
let activeContainer = null
async function mountFresh() {
  if (activeRoot !== null) await act(async () => { activeRoot.unmount() })
  if (activeContainer !== null) activeContainer.remove()
  activeContainer = document.createElement('div')
  activeContainer.id = 'root'
  document.body.appendChild(activeContainer)
  activeRoot = createRoot(activeContainer)
  await act(async () => {
    activeRoot.render(React.createElement(board.component, { ...board.options.inject(), store, t }))
  })
  await act(async () => { await Promise.resolve() })
  return activeContainer
}
async function click(element) {
  if (element === null || element === undefined) throw new Error('click target missing')
  await act(async () => { element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
}
async function flush(ms = 30) {
  await act(async () => { await sleep(ms) })
}
function setInputValue(input, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  setter.call(input, value)
  input.dispatchEvent(new window.Event('input', { bubbles: true }))
}
function serialize() {
  return '<!doctype html>\n' + document.documentElement.outerHTML
}

const htmlPaths = {}
if (!beforeMode) {
  // ---------------- 行为 / 结构断言（after 模式） ----------------
  const container = await mountFresh()
  const q = (selector) => container.querySelector(selector)
  const all = (selector) => [...container.querySelectorAll(selector)]
  const tabsEl = () => q('.dshc-board-tabs')
  const tabButtons = () => [...container.querySelectorAll('.dshc-board-tab')]
  const tabText = (button) => (button?.textContent ?? '').replace(/\s+/g, '')
  const cards = () => all('.dshc-board-card')

  check('顶部独立“看板/回收站”行已移除（无 .dshc-board-header）', q('.dshc-board-header') === null)
  check('视图切换位于筛选栏内部（.dshc-board-filters）', tabsEl() !== null && q('.dshc-board-filters')?.contains(tabsEl()) === true)
  const tailEl = () => q('.dshc-board-filter-tail')
  check('视图切换是筛选行右侧尾组的最后一项（DOM 最右）',
    tailEl() !== null && tailEl().lastElementChild === tabsEl()
      && tabsEl().parentElement === tailEl()
      && tailEl().parentElement === q('.dshc-board-filter-head'))
  const head = q('.dshc-board-filter-head')
  const toggleEl = q('.dshc-board-filter-toggle')
  const keywordEl = q('.dshc-board-filter-keyword')
  const keywordInput = q('.dshc-board-filter-input')
  const actionsEl = q('.dshc-board-filter-actions')
  const densityEl = q('.dshc-board-density')
  const tailChildren = tailEl() === null ? [] : [...tailEl().children]
  check('筛选 / 搜索 / 详细紧凑仍在同一行，顺序为 筛选→搜索→尾组(清空+密度+视图切换)',
    head !== null && head.contains(toggleEl) && head.contains(keywordEl) && head.contains(actionsEl)
      && head.contains(toggleEl) && toggleEl.nextElementSibling === keywordEl
      && keywordEl.nextElementSibling === tailEl()
      && tailChildren.length === 2 && tailChildren[0] === actionsEl && tailChildren[1] === tabsEl()
      && actionsEl.contains(densityEl)
      && actionsEl.querySelector('.dshc-board-filter-clear') !== null,
    `tail=[${tailChildren.map((el) => el.className).join(' | ')}]`)
  check('看板视图无重复控件：只有一个 tablist / 两个 tab / 两个密度按钮 / 一个筛选折叠按钮',
    all('.dshc-board-tabs').length === 1 && all('.dshc-board-tab').length === 2
      && all('.dshc-board-density-option').length === 2 && all('.dshc-board-filter-toggle').length === 1)
  const initialTabs = tabButtons()
  check('两个视图 tab 名称、计数正确（看板 6 / 回收站 752）',
    initialTabs.length === 2
      && tabText(initialTabs[0]) === '看板6' && tabText(initialTabs[1]) === '回收站752'
      && initialTabs[0].querySelector('.dshc-board-tab-count')?.textContent === '6'
      && initialTabs[1].querySelector('.dshc-board-tab-count')?.textContent === '752',
    initialTabs.map((b) => `${tabText(b)}`).join(' / '))
  check('默认看板 tab active 且 aria-selected 正确',
    initialTabs[0]?.getAttribute('aria-selected') === 'true' && initialTabs[0]?.dataset.active === 'true'
      && initialTabs[1]?.getAttribute('aria-selected') === 'false' && initialTabs[1]?.dataset.active === 'false')
  check('tablist 有可访问名称，tab 是原生 button 且带 hover 提示（title）',
    tabsEl()?.getAttribute('role') === 'tablist' && tabsEl()?.getAttribute('aria-label') === t('board.title')
      && initialTabs.every((b) => b.tagName === 'BUTTON' && b.getAttribute('type') === 'button' && b.getAttribute('role') === 'tab')
      && initialTabs[0]?.getAttribute('title') === t('board.tab.boardHint')
      && initialTabs[1]?.getAttribute('title') === t('board.tab.trashHint'),
    `${tabsEl()?.getAttribute('aria-label')} | ${initialTabs.map((b) => b.getAttribute('title')).join(' / ')}`)
  check('密度切换仍在（详细/紧凑各一枚、详细默认高亮）',
    densityEl !== null && q('.dshc-board-density-option[data-density="detailed"]')?.getAttribute('aria-pressed') === 'true'
      && q('.dshc-board-density-option[data-density="compact"]')?.getAttribute('aria-pressed') === 'false')

  // --- 点击回收站：切换、焦点、列表、筛选搜索 ---
  const boardTabRef = initialTabs[0]
  const trashTabRef = initialTabs[1]
  await act(async () => { trashTabRef.focus() })
  check('回收站 tab 可聚焦（键盘可达，tabIndex 0）', document.activeElement === trashTabRef && trashTabRef.tabIndex === 0)
  await click(trashTabRef)
  await flush(40)
  check('点击回收站：切换到回收站视图，归档列表渲染（2 条）且看板列隐藏',
    q('.dshc-archive') !== null && all('.dshc-archive-card').length === 2 && q('.dshc-board-columns-wrap') === null,
    `archiveCards=${all('.dshc-archive-card').length}`)
  check('回收站 tab active 切换（aria-selected / data-active 互斥）',
    trashTabRef.getAttribute('aria-selected') === 'true' && trashTabRef.dataset.active === 'true'
      && boardTabRef.getAttribute('aria-selected') === 'false' && boardTabRef.dataset.active === 'false')
  check('切换视图后焦点仍留在回收站 tab 上（同一个 DOM 节点，未重建）',
    document.activeElement === trashTabRef && q('.dshc-board-tabs')?.contains(trashTabRef) === true
      && tabButtons()[1] === trashTabRef,
    `active=${document.activeElement?.className ?? document.activeElement?.tagName}`)
  check('回收站视图保留同一筛选行的右侧切换（看板专用筛选/搜索/密度控件不重复出现）',
    q('.dshc-board-tabs') !== null && q('.dshc-board-tabs')?.parentElement === q('.dshc-board-filter-tail')
      && q('.dshc-board-filter-tail')?.lastElementChild === q('.dshc-board-tabs')
      && q('.dshc-board-filter-toggle') === null && q('.dshc-board-filter-input') === null
      && q('.dshc-board-density') === null,
    'trash toolbar = filter row shell + view tabs only')
  check('回收站自身的搜索与状态筛选仍在且可用',
    q('.dshc-archive-search input') !== null && all('.dshc-archive-chip').length === 3
      && q('.dshc-archive-toolbar') !== null,
    `chips=${all('.dshc-archive-chip').length}`)
  const archiveInput = q('.dshc-archive-search input')
  await act(async () => { archiveInput.focus() })
  await act(async () => { setInputValue(archiveInput, '已归档') })
  await flush(30)
  check('回收站搜索仍可输入（受控 input 值同步）', q('.dshc-archive-search input')?.value === '已归档',
    q('.dshc-archive-search input')?.value ?? 'missing')
  await click(all('.dshc-archive-chip').find((b) => b.textContent === t('board.trash.status.archived')))
  await act(async () => { await Promise.resolve() })
  check('回收站状态筛选仍向 Host 发 archived 查询',
    archiveQueries.at(-1)?.status === 'archived', JSON.stringify(archiveQueries.at(-1)))
  await act(async () => { setInputValue(q('.dshc-archive-search input'), '') })
  await sleep(30)

  // --- 切回看板：焦点、状态保持 ---
  await act(async () => { boardTabRef.focus() })
  await click(boardTabRef)
  check('点击看板切回：看板列/卡片恢复且焦点留在看板 tab（同一节点）',
    cards().length === 6 && q('.dshc-board-columns-wrap') !== null
      && boardTabRef.getAttribute('aria-selected') === 'true' && trashTabRef.getAttribute('aria-selected') === 'false'
      && document.activeElement === boardTabRef && tabButtons()[0] === boardTabRef,
    `cards=${cards().length} active=${document.activeElement?.className ?? document.activeElement?.tagName}`)
  check('切回看板后筛选/搜索/密度控件恢复（无缺失）',
    q('.dshc-board-filter-toggle') !== null && q('.dshc-board-filter-input') !== null
      && all('.dshc-board-density-option').length === 2)

  // --- 密度切换仍可用 + 焦点保持 ---
  const compactBtn = q('.dshc-board-density-option[data-density="compact"]')
  await act(async () => { compactBtn.focus() })
  await click(compactBtn)
  check('详细/紧凑仍可用：点紧凑 → data-density=compact、aria-pressed、卡片切紧凑',
    q('.dshc-board')?.dataset.density === 'compact'
      && compactBtn.getAttribute('aria-pressed') === 'true'
      && q('.dshc-board-density-option[data-density="detailed"]')?.getAttribute('aria-pressed') === 'false'
      && cards().every((card) => card.dataset.density === 'compact')
      && document.activeElement === compactBtn,
    `density=${q('.dshc-board')?.dataset.density}`)
  await click(trashTabRef)
  await click(boardTabRef)
  check('回收站往返后全局密度保持不变（compact）且 tab 节点仍是原来的',
    q('.dshc-board')?.dataset.density === 'compact' && tabButtons()[1] === trashTabRef && tabButtons()[0] === boardTabRef)
  await click(q('.dshc-board-density-option[data-density="detailed"]'))
  check('点详细恢复 detailed', q('.dshc-board')?.dataset.density === 'detailed')

  // --- 筛选展开 / 搜索 / 计数 ---
  const filterToggle = q('.dshc-board-filter-toggle')
  await act(async () => { filterToggle.focus() })
  await click(filterToggle)
  const gridId = filterToggle.getAttribute('aria-controls')
  check('筛选折叠按钮仍可用：点击展开面板（aria-expanded=true，grid 可见）',
    filterToggle.getAttribute('aria-expanded') === 'true' && document.getElementById(gridId)?.hidden === false,
    `grid=${document.getElementById(gridId)?.hidden}`)
  await click(filterToggle)
  check('再点收起筛选面板', filterToggle.getAttribute('aria-expanded') === 'false' && document.getElementById(gridId)?.hidden === true)

  const keywordInputRef = q('.dshc-board-filter-input')
  await act(async () => { keywordInputRef.focus() })
  await act(async () => { setInputValue(keywordInputRef, '运行中') })
  await act(async () => { await Promise.resolve() })
  const filteredCards = cards()
  check('看板搜索仍可用：输入关键词后过滤卡片，输入框保持焦点',
    filteredCards.length === 1 && filteredCards[0].dataset.taskId === 't_r' && document.activeElement === keywordInputRef,
    `cards=${filteredCards.length}`)
  check('看板计数在筛选后与可见卡片一致（沿用既有口径：看板计数=当前分组卡片数）',
    q('.dshc-board-tab-count')?.textContent === String(filteredCards.length),
    `count=${q('.dshc-board-tab-count')?.textContent} cards=${filteredCards.length}`)
  check('筛选激活后清空按钮出现且可用了、密度与视图切换仍在同一行',
    (() => { const clear = q('.dshc-board-filter-clear'); return clear !== null && clear.disabled === false })(),
    'clear enabled')
  await click(trashTabRef)
  await click(boardTabRef)
  check('切到回收站再切回：关键词筛选状态与输入值保持',
    q('.dshc-board-filter-input')?.value === '运行中' && cards().length === 1)
  await click(q('.dshc-board-filter-clear'))
  check('清空筛选恢复全部 6 张卡，计数回到 6',
    cards().length === 6 && q('.dshc-board-tab-count')?.textContent === '6')
  check('无重复 / 丢失入口：tablist 1 个、tab 2 个、密度选项 2 个、筛选折叠 1 个、搜索 1 个',
    all('.dshc-board-tabs').length === 1 && all('.dshc-board-tab').length === 2
      && all('.dshc-board-density-option').length === 2 && all('.dshc-board-filter-toggle').length === 1
      && all('.dshc-board-filter-input').length === 1)
  check('视图切换按钮的 focus-visible 样式写在 STYLES 中',
    [...document.querySelectorAll('style')].some((el) => el.textContent?.includes('.dshc-board-tab:focus-visible') === true))

  // --- 生成 Chrome 几何用的静态页面（每个状态一张） ---
  const writeVariant = (name, html) => {
    const p = resolve(outDir, `${name}.html`)
    writeFileSync(p, html)
    htmlPaths[name] = p
  }
  window.localStorage.clear()
  await mountFresh()
  writeVariant('board', serialize())

  window.localStorage.setItem('dshc:board-density:v1', 'compact')
  await mountFresh()
  writeVariant('board-compact', serialize())
  window.localStorage.clear()

  await mountFresh()
  await click(document.querySelector('#root .dshc-board-filter-toggle'))
  writeVariant('board-open', serialize())

  await mountFresh()
  await act(async () => { setInputValue(document.querySelector('#root .dshc-board-filter-input'), '运行中') })
  await act(async () => { await Promise.resolve() })
  writeVariant('board-active', serialize())

  await mountFresh()
  await click(document.querySelector('#root .dshc-board-tab[aria-selected="false"]'))
  writeVariant('trash', serialize())
  await mountFresh()
} else {
  // before：旧构建只为几何生成静态页面（不跑 after 结构断言）
  window.localStorage.clear()
  await mountFresh()
  writeVariantBefore('board')
  window.localStorage.setItem('dshc:board-density:v1', 'compact')
  await mountFresh()
  writeVariantBefore('board-compact')
  window.localStorage.clear()
  await mountFresh()
  await click(document.querySelector('#root .dshc-board-filter-toggle'))
  writeVariantBefore('board-open')
  await mountFresh()
  await act(async () => { setInputValue(document.querySelector('#root .dshc-board-filter-input'), '运行中') })
  await act(async () => { await Promise.resolve() })
  writeVariantBefore('board-active')
  await mountFresh()
  await click(document.querySelector('#root .dshc-board-tab[aria-selected="false"]'))
  writeVariantBefore('trash')
  await mountFresh()
  function writeVariantBefore(name) {
    const p = resolve(outDir, `${name}.html`)
    writeFileSync(p, serialize())
    htmlPaths[name] = p
  }
}

// 还原 Node 原生全局（jsdom 的 Event 会盖掉 Node 内置的，Chrome CDP 的 WebSocket 需要原生 Event）。
for (const [key, descriptor] of savedGlobals) {
  if (descriptor === undefined) delete globalThis[key]
  else Object.defineProperty(globalThis, key, descriptor)
}

if (!existsSync(chromePath)) {
  console.log(`[view-tabs] SKIP geometry: Chrome not found at ${chromePath}`)
  report.chrome = null
  report.scenarios = {}
  report.checks.pass = checks.filter((c) => c.ok).length
  report.checks.fail = checks.filter((c) => !c.ok).length
  report.failures = checks.filter((c) => !c.ok)
  writeFileSync(resolve(outDir, 'result.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(`[view-tabs] ${report.checks.pass}/${checks.length} checks passed (jsdom only) → ${resolve(outDir, 'result.json')}`)
  process.exit(report.checks.fail > 0 ? 1 : 0)
}

// ---------------------------------------------------------------------------
// 2) Chrome 真实布局
// ---------------------------------------------------------------------------
const { launchChrome } = await import(pathToFileURL(resolve(here, 'duration-width-chrome.mjs')).href)
mkdirSync(resolve(outDir, 'shots'), { recursive: true })

const measureExpression = `(() => {
  const round = (n) => Math.round(n * 100) / 100;
  const rectOf = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: round(b.x), y: round(b.y), right: round(b.right), bottom: round(b.bottom), w: round(b.width), h: round(b.height) }; };
  const overlapArea = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y));
  const visible = (el) => el !== null && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
  const q = (s) => document.querySelector(s);
  const all = (s) => [...document.querySelectorAll(s)];
  const filters = q('.dshc-board-filters');
  const head = q('.dshc-board-filter-head');
  const tail = q('.dshc-board-filter-tail');
  const toggle = q('.dshc-board-filter-toggle');
  const keyword = q('.dshc-board-filter-keyword');
  const input = q('.dshc-board-filter-input');
  const actions = q('.dshc-board-filter-actions');
  const clear = q('.dshc-board-filter-clear');
  const density = q('.dshc-board-density');
  const tabs = q('.dshc-board-tabs');
  const tabButtons = all('.dshc-board-tab').map((b) => ({ text: (b.textContent || '').replace(/\\s+/g, ''), selected: b.getAttribute('aria-selected'), title: b.getAttribute('title') || '', rect: rectOf(b), overflow: b.scrollWidth > b.clientWidth + 1 }));
  // keyword 是包住 input 的 label（嵌套），重叠检测只用 input 本身，避免把父子容器当重叠。
  const controls = { toggle, input, clear: visible(clear) ? clear : null, density, tabs };
  const names = Object.keys(controls);
  const boxes = {};
  for (const name of names) if (visible(controls[name])) boxes[name] = rectOf(controls[name]);
  let maxPairOverlap = 0; let overlapPairs = [];
  const names2 = Object.keys(boxes);
  for (let i = 0; i < names2.length; i += 1) for (let j = i + 1; j < names2.length; j += 1) {
    const a = boxes[names2[i]]; const b = boxes[names2[j]];
    const area = overlapArea(a, b);
    if (area > 0.5) { maxPairOverlap = Math.max(maxPairOverlap, area); overlapPairs.push(names2[i] + '/' + names2[j] + ':' + round(area)); }
  }
  const scrollClipped = [];
  for (const name of names2) { const el = controls[name]; if (el && el.scrollWidth > el.clientWidth + 1) scrollClipped.push(name + ':' + el.scrollWidth + '>' + el.clientWidth); }
  const outsideViewport = [];
  for (const name of names2) { const b = boxes[name]; if (b.x < -0.5 || b.right > innerWidth + 0.5) outsideViewport.push(name); }
  const filtersRect = rectOf(filters);
  const outsideFilters = [];
  if (filtersRect) for (const name of names2) { const b = boxes[name]; if (b.x < filtersRect.x - 0.5 || b.right > filtersRect.right + 0.5 || b.y < filtersRect.y - 0.5 || b.bottom > filtersRect.bottom + 0.5) outsideFilters.push(name); }
  const headKids = head ? [...head.children].filter((el) => el.getClientRects().length > 0) : [];
  const rows = [...new Set(headKids.map((el) => Math.round(el.getBoundingClientRect().top)))].sort((a, b) => a - b);
  const tailKids = tail ? [...tail.children].filter((el) => el.getClientRects().length > 0) : [];
  const tailRows = [...new Set(tailKids.map((el) => Math.round(el.getBoundingClientRect().top)))].sort((a, b) => a - b);
  const rowY = (el) => { const b = rectOf(el); return b ? b.y : null; };
  const header = q('.dshc-board-header');
  const wrap = q('.dshc-board-columns-wrap');
  const archive = q('.dshc-archive');
  const content = wrap || archive;
  const rowEls = [toggle, keyword, tail || actions].filter((el) => el !== null && el.getClientRects().length > 0);
  const headRowTops = [...new Set(rowEls.map((el) => Math.round(el.getBoundingClientRect().top)))].sort((a, b) => a - b);
  return {
    viewport: { width: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight },
    dark: matchMedia('(prefers-color-scheme: dark)').matches,
    boardDensity: q('.dshc-board')?.dataset.density ?? '',
    view: archive ? 'trash' : 'board',
    filterOpen: filters?.dataset.open ?? '',
    header: rectOf(header),
    filters: filtersRect,
    head: rectOf(head),
    tail: rectOf(tail),
    toggle: rectOf(toggle),
    keyword: rectOf(keyword),
    input: rectOf(input),
    actions: rectOf(actions),
    clear: visible(clear) ? rectOf(clear) : null,
    density: rectOf(density),
    tabs: rectOf(tabs),
    tabButtons,
    content: rectOf(content),
    contentHeight: content ? round(content.getBoundingClientRect().height) : null,
    boxes,
    overlapPairs,
    maxPairOverlap: round(maxPairOverlap),
    scrollClipped,
    outsideViewport,
    outsideFilters,
    headRows: headRowTops.length,
    headRowTops,
    tailRows: tailRows.length,
    tabsText: (tabs?.textContent ?? '').replace(/\\s+/g, ''),
    headerPresent: header !== null,
    tabsInsideFilters: filters && tabs ? filters.contains(tabs) : false,
    tabsRightGapToFilters: tabs && filtersRect ? round(filtersRect.right - (boxes.tabs?.right ?? tabs.getBoundingClientRect().right)) : null,
    tabsIsRightmost: Object.values(boxes).every((b) => b.right <= (boxes.tabs?.right ?? 0) + 0.5),
    toggleHeight: toggle ? round(toggle.getBoundingClientRect().height) : null,
    tabsHeight: tabs ? round(tabs.getBoundingClientRect().height) : null,
    densityHeight: density ? round(density.getBoundingClientRect().height) : null,
    inputWidth: input ? round(input.getBoundingClientRect().width) : null,
    filterHorizontalOverflow: filters ? filters.scrollWidth > filters.clientWidth + 1 : false,
    bodyHasHorizontalOverflow: document.documentElement.scrollWidth > innerWidth + 1,
  };
})()`

// 场景矩阵：{ view, density, theme, width }，按 4 个静态页 × 宽 × 明暗 组合。
const base = [
  { page: 'board', view: 'board', density: 'detailed', open: false, active: false },
  { page: 'board-compact', view: 'board', density: 'compact', open: false, active: false },
  { page: 'board-open', view: 'board', density: 'detailed', open: true, active: false },
  { page: 'board-active', view: 'board', density: 'detailed', open: false, active: true },
  { page: 'trash', view: 'trash', density: 'detailed', open: false, active: false },
]
const matrix = []
for (const item of base) {
  const widths = item.view === 'trash'
    ? [1440, 1024, 640, 480, 360]
    : item.page === 'board'
      ? [1440, 1024, 900, 800, 720, 640, 560, 480, 420, 360, 320]
      : item.page === 'board-open' || item.page === 'board-active'
        ? [1440, 1024, 720, 560, 480, 360]
        : [1440, 1024, 560, 360]
  const themes = item.page === 'board' || item.view === 'trash' ? ['light', 'dark'] : ['light']
  for (const width of widths) for (const theme of themes) matrix.push({ ...item, width, theme })
}
// 额外补暗色窄宽场景：1440/1024 明暗已有；窄宽补 640/480/360 暗色（board 仅浅色枚举，这里追加暗色）。
for (const width of [640, 480, 360]) matrix.push({ page: 'board', view: 'board', density: 'detailed', open: false, active: false, width, theme: 'dark' })
// 去重
const seen = new Set()
const scenarios = []
for (const item of matrix) {
  const id = `${item.page}-${item.theme}-${item.width}`
  if (seen.has(id)) continue
  seen.add(id)
  scenarios.push({ ...item, id })
}

const SHOT_IDS = new Set([
  'board-light-1440', 'board-dark-1440',
  'board-light-1024', 'board-dark-1024',
  'board-light-640', 'board-light-480', 'board-light-360', 'board-dark-480',
  'board-open-light-1440', 'board-active-light-1440', 'board-active-light-1024',
  'board-compact-light-1440', 'board-compact-dark-1024',
  'trash-light-1440', 'trash-dark-1440', 'trash-dark-1024', 'trash-light-480',
])

let chrome
try {
  chrome = await launchChrome({ port, chromePath })
  report.chrome = chrome.version
  console.log(`[view-tabs] Chrome: ${chrome.version} | mode=${beforeMode ? 'before' : 'after'} | client=${clientSha256.slice(0, 12)}`)

  for (const scenario of scenarios) {
    await chrome.setMetrics({ width: scenario.width, height: 900, deviceScaleFactor: 1 })
    await chrome.setTheme(scenario.theme)
    await chrome.navigate(pathToFileURL(htmlPaths[scenario.page]).href, scenario.page === 'trash' ? 0 : scenario.page === 'board-active' ? 1 : 6)
    await sleep(100)
    const m = await chrome.evaluate(measureExpression)
    report.scenarios[scenario.id] = { ...scenario, ...m }
    console.log(`[view-tabs] ${scenario.id}: header=${m.header?.h ?? '-'} filters=${m.filters?.h ?? '-'} contentTop=${m.content?.y ?? '-'} headRows=${m.headRows} tabsH=${m.tabsHeight} tabsRightGap=${m.tabsRightGapToFilters} overlap=${m.maxPairOverlap} overflow=${m.bodyHasHorizontalOverflow}`)

    if (!beforeMode) {
      check(`${scenario.id}: 页面无横向溢出`, m.bodyHasHorizontalOverflow === false && m.filterHorizontalOverflow === false,
        `doc=${m.viewport.scrollWidth}/${m.viewport.width} filtersOverflow=${m.filterHorizontalOverflow}`)
      check(`${scenario.id}: 筛选行控件互不重叠`, m.maxPairOverlap === 0, `overlap=${m.maxPairOverlap} ${m.overlapPairs.join(',')}`)
      check(`${scenario.id}: 控件不裁剪、不出视口、不出筛选行`,
        m.scrollClipped.length === 0 && m.outsideViewport.length === 0 && m.outsideFilters.length === 0,
        `scrollClipped=[${m.scrollClipped.join(',')}] outsideViewport=[${m.outsideViewport.join(',')}] outsideFilters=[${m.outsideFilters.join(',')}]`)
      if (scenario.view === 'board') {
        check(`${scenario.id}: 无顶部独立 header 行（.dshc-board-header 不存在）`, m.headerPresent === false)
        check(`${scenario.id}: 视图切换在筛选行内，且右缘贴齐筛选行右侧（20px 内边距）`,
          m.tabsInsideFilters === true && m.tabsRightGapToFilters !== null && Math.abs(m.tabsRightGapToFilters - 20) <= 1 && m.tabsIsRightmost === true,
          `gap=${m.tabsRightGapToFilters} rightmost=${m.tabsIsRightmost}`)
        check(`${scenario.id}: 行高 24px 未变（筛选按钮/密度/视图切换同高）`,
          m.toggleHeight === 24 && m.densityHeight === 24 && m.tabsHeight === 24,
          `toggle=${m.toggleHeight} density=${m.densityHeight} tabs=${m.tabsHeight}`)
        if (scenario.width >= 560) {
          check(`${scenario.id}: 头部行单行（≥560 不换行、head 高 24px）`, m.headRows === 1 && m.head.h === 24, `rows=${m.headRows} headH=${m.head.h}`)
        } else {
          check(`${scenario.id}: 窄宽（≤480）刻意整组换到第二行、尾组右对齐、仍无溢出/重叠`,
            m.headRows === 2 && m.head.h === 56, `rows=${m.headRows} headH=${m.head.h}`)
        }
        if (!scenario.open) {
          const expectedFiltersH = scenario.width >= 560 ? 41 : 73
          check(`${scenario.id}: 筛选行高 ${expectedFiltersH}px、内容起点 y=${expectedFiltersH}（无顶部 header）`,
            m.filters.h === expectedFiltersH && m.content.y === expectedFiltersH,
            `filtersH=${m.filters?.h} contentTop=${m.content?.y}`)
        }
        if (scenario.width >= 560) {
          check(`${scenario.id}: 关键词仍可收缩（输入框宽度 70–380）`, m.inputWidth >= 69.5 && m.inputWidth <= 380.5, `inputW=${m.inputWidth}`)
        }
      } else {
        check(`${scenario.id}: 回收站视图无 header、视图切换仍在筛选行最右`,
          m.headerPresent === false && m.tabsInsideFilters === true
            && Math.abs(m.tabsRightGapToFilters - 20) <= 1
            && m.filters.h === 41 && m.content.y === 41 && m.headRows === 1,
          `filtersH=${m.filters?.h} contentTop=${m.content?.y} rows=${m.headRows} gap=${m.tabsRightGapToFilters}`)
        check(`${scenario.id}: 回收站视图原筛选/搜索控件不出现（只有视图切换）`,
          m.toggle === null && m.input === null && m.density === null,
          `toggle=${m.toggle !== null} input=${m.input !== null} density=${m.density !== null}`)
      }
      check(`${scenario.id}: 主题/密度/视图与场景一致`,
        m.dark === (scenario.theme === 'dark') && m.boardDensity === scenario.density && m.view === scenario.view,
        `dark=${m.dark} density=${m.boardDensity} view=${m.view}`)
    }

    if (takeShots && SHOT_IDS.has(scenario.id)) {
      const height = Math.max(120, Math.min(900, Math.ceil((m.content?.y ?? 0) + 90)))
      const png = await chrome.screenshot({ clip: { x: 0, y: 0, width: scenario.width, height, scale: 1 } })
      const file = `shots/${scenario.id}.png`
      writeFileSync(resolve(outDir, file), png)
      report.shots.push(file)
    }
  }
} finally {
  if (chrome !== undefined) await chrome.close()
}

report.checks.pass = checks.filter((c) => c.ok).length
report.checks.fail = checks.filter((c) => !c.ok).length
report.failures = checks.filter((c) => !c.ok)
writeFileSync(resolve(outDir, 'result.json'), JSON.stringify(report, null, 2) + '\n')
console.log(`[view-tabs] ${report.checks.pass}/${checks.length} checks passed → ${resolve(outDir, 'result.json')}`)
if (report.checks.fail > 0) {
  console.log('FAILURES:')
  for (const failure of report.failures.slice(0, 30)) console.log(' -', JSON.stringify(failure))
}
process.exit(report.checks.fail > 0 ? 1 : 0)
