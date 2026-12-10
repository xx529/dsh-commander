#!/usr/bin/env node
/**
 * 看板「关键词模糊匹配 + 整列隐藏泳道」harness（jsdom + 真实 lib/client.js）。
 *
 * 语义：列头隐藏按钮 → **整列（含列头）不渲染**，剩余列按 fr 重新分配宽度；
 * 筛选条右侧出现「已隐藏 N 列（列名）· 恢复」唯一恢复入口；隐藏状态存
 * localStorage `dshc:board-hidden:v2`，刷新（重新挂载）后保持。
 *
 * 断言：
 *   1. 关键词匹配标题 / 需求 / 会话标题（含 `workSessions` 索引兜底），大小写不敏感、
 *      中文子串；与工作区 AND；清空筛选一并清关键词；「显示 X/Y」跟随过滤结果。
 *   2. 隐藏两列后：列头与卡片一起消失、grid 只剩 3 条轨道、列计数/筛选语义不变、
 *      恢复按钮显示列数与列名。
 *   3. 隐藏 + 关键词叠加：隐藏列里的命中卡仍计入「显示 X/Y」，但不在 DOM。
 *   4. 恢复：点一次恢复全部，五列回来，localStorage 清空、恢复入口消失。
 *   5. 重新挂载（模拟刷新）后仍隐藏。
 *
 * 用法：node board-keyword-hide.mjs [lib/client.js]
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fallbackTranslate } from '../../../src/client/locales.ts'

const here = dirname(fileURLToPath(import.meta.url))
function depRequire() {
  const modules = process.env.DSH_COMMANDER_HARNESS_MODULES
  if (modules !== undefined && modules !== '') return createRequire(resolve(modules, 'harness-anchor.cjs'))
  return createRequire(fileURLToPath(import.meta.url))
}
const req = depRequire()
function load(name) {
  try {
    return req(name)
  } catch (error) {
    console.error(`[board-keyword-hide] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-keyword-hide] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see README.md')
    process.exit(2)
  }
}

const { JSDOM } = load('jsdom')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
})
const { window } = dom
globalThis.window = window
globalThis.document = window.document
try { globalThis.navigator = window.navigator } catch { /* read-only */ }
for (const key of ['Node', 'Element', 'HTMLElement', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent']) {
  if (window[key] !== undefined) globalThis[key] = window[key]
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = load('react')
const { createRoot } = load('react-dom/client')
const { act } = React

const results = []
function check(name, condition, detail) {
  results.push({ name, ok: Boolean(condition) })
  if (!condition) console.error(`FAIL ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}

// ---- load bundle ----------------------------------------------------------
let loaded = null
window.__ModuleLoader__ = { load(options) { loaded = options } }
// eslint-disable-next-line no-new-func
new Function('window', readFileSync(clientPath, 'utf8'))(window)
check('bundle registers module', loaded?.id === 'dsh-commander')
const jsxRuntime = load('react/jsx-runtime')
const moduleExports = loaded.factory(id => {
  if (id === 'react') return React
  if (id === 'react/jsx-runtime') return jsxRuntime
  if (id === '@deepseek-ai/dsh-client-ui-primitives') return { MarkdownText: ({ text }) => React.createElement('div', null, text) }
  throw new Error(`unexpected require: ${id}`)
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
check('board slot registered', board !== undefined)
const t = (key, vars) => fallbackTranslate(key, vars)

// ---- fake snapshot --------------------------------------------------------
const NOW = Date.now()
const tasks = [
  {
    id: 't_title', title: 'API Gateway 重构', requirement: '登录改造', status: 'running',
    workspaceId: 'ws_1', priority: 'high', round: 2, updatedAt: NOW - 60_000, createdAt: NOW - 600_000,
    primarySessionId: 'sess_a', primarySessionTitle: '登录问题排查',
  },
  {
    id: 't_req', title: '导出联调', requirement: '登录 改造', status: 'proposed',
    workspaceId: 'ws_2', priority: 'normal', round: 1, updatedAt: NOW - 120_000, createdAt: NOW - 500_000,
    primarySessionId: 'sess_b', primarySessionTitle: '导出接口联调',
  },
  {
    id: 't_session', title: '收尾', requirement: '交付', status: 'done',
    workspaceId: 'ws_1', priority: 'low', round: 1, updatedAt: NOW - 180_000, createdAt: NOW - 400_000,
    primarySessionId: 'sess_index',
  },
  {
    id: 't_other', title: '无关卡', requirement: '其他', status: 'review',
    workspaceId: 'ws_2', priority: 'normal', round: 1, updatedAt: NOW - 240_000, createdAt: NOW - 300_000,
  },
  {
    id: 't_blocked', title: '受阻卡', requirement: '依赖等待', status: 'blocked',
    workspaceId: 'ws_1', priority: 'urgent', round: 1, updatedAt: NOW - 300_000, createdAt: NOW - 200_000,
    block: { code: 'manual', reason: '等外部依赖' },
  },
  {
    id: 't_review', title: '验收卡', requirement: '交付', status: 'review',
    workspaceId: 'ws_2', priority: 'high', round: 1, updatedAt: NOW - 360_000, createdAt: NOW - 100_000,
    primarySessionId: 'sess_c', primarySessionTitle: '验收会话', dependsOn: ['t_req'],
  },
]
const view = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_a', workspaceId: 'ws_1', workspacePath: '/tmp/kw', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: {},
  workspaces: [
    { id: 'ws_1', name: '登录与看板', path: '/tmp/login', allowed: true, summary: '', policy: 'inherit' },
    { id: 'ws_2', name: '导出流水线', path: '/tmp/export', allowed: true, summary: '', policy: 'inherit' },
  ],
  tasks,
  workSessions: [{ sessionId: 'sess_index', taskId: 't_session', title: '支付回调排查' }],
  pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
}
const store = {
  getSnapshot: () => view,
  subscribe: () => () => {},
  start() {}, dispose() {}, refresh: async () => {},
  getTaskDetail: async taskId => ({ ok: true, data: { task: tasks.find(row => row.id === taskId) ?? { id: taskId }, acceptance: [], timeline: [], sessions: [] } }),
  patchBoardTask: async () => ({ ok: true, data: {} }), archiveTask: async () => ({ ok: true, data: {} }),
  cancelTask: async () => ({ ok: true, data: {} }), restoreTask: async () => ({ ok: true, data: {} }),
  acceptTask: async () => ({ ok: true, data: {} }), reworkTask: async () => ({ ok: true, data: {} }),
  repairTaskReply: async () => ({ ok: true, data: {} }), pauseTask: async () => ({ ok: true, data: {} }),
}

// ---- 布局 stub（只为依赖覆盖层） -----------------------------------------
// jsdom 的 clientWidth/rect 都是 0，覆盖层会直接早退；这里给看板容器和卡片固定几何，
// 让「隐藏列不再成为连线锚点」可以在 jsdom 里被真实绘制逻辑验证。
const rectOf = window.Element.prototype.getBoundingClientRect
const clientWidthOf = Object.getOwnPropertyDescriptor(window.Element.prototype, 'clientWidth').get
const clientHeightOf = Object.getOwnPropertyDescriptor(window.Element.prototype, 'clientHeight').get
const box = (x, y, w, h) => ({ x, y, left: x, top: y, right: x + w, bottom: y + h, width: w, height: h, toJSON() { return this } })
window.Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
  if (this.classList?.contains('dshc-board-columns-wrap')) return box(0, 0, 1200, 900)
  if (this.classList?.contains('dshc-board-card')) {
    const column = this.closest('.dshc-board-column')
    const columns = [...document.querySelectorAll('.dshc-board-column')]
    const columnIndex = columns.indexOf(column)
    const cards = [...column.querySelectorAll('.dshc-board-card')]
    const cardIndex = cards.indexOf(this)
    return box(20 + columnIndex * 280, 150 + cardIndex * 150, 260, 130)
  }
  return rectOf.call(this)
}
Object.defineProperty(window.Element.prototype, 'clientWidth', {
  configurable: true,
  get() { return this.classList?.contains('dshc-board-columns-wrap') ? 1200 : clientWidthOf.call(this) },
})
Object.defineProperty(window.Element.prototype, 'clientHeight', {
  configurable: true,
  get() { return this.classList?.contains('dshc-board-columns-wrap') ? 900 : clientHeightOf.call(this) },
})

// ---- helpers --------------------------------------------------------------
const nativeInputValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
const nativeSelectValue = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set
let container
let root

async function mount() {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
  await act(async () => {})
}
async function unmount() {
  await act(async () => { root.unmount() })
  container.remove()
}
const q = selector => container.querySelector(selector)
const qa = selector => [...container.querySelectorAll(selector)]
const column = id => q(`.dshc-board-column[data-column="${id}"]`)
const cardIds = () => qa('.dshc-board-card').map(card => card.dataset.taskId).sort()
const summary = () => q('.dshc-board-filter-count')?.textContent ?? ''
const keywordInput = () => q('.dshc-board-filter-input')
const columnIds = () => qa('.dshc-board-column').map(node => node.dataset.column)
const gridTracks = () => (q('.dshc-board-columns')?.style.gridTemplateColumns.match(/minmax\(/gu) ?? []).length
const restoreButton = () => q('.dshc-board-filter-restore')
async function setKeyword(value) {
  await act(async () => {
    nativeInputValue.call(keywordInput(), value)
    keywordInput().dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}
async function setSelectValue(select, value) {
  await act(async () => {
    nativeSelectValue.call(select, value)
    select.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
}
// 工作区多选：打开下拉 → 只保留 ids 勾选 → 关闭。用于与关键词的 AND 叠加断言。
async function setWorkspaceIds(ids) {
  const trigger = q('.dshc-board-filter-ws-trigger')
  if (q('.dshc-board-filter-ws-popover') === null) await click(trigger)
  for (const input of qa('.dshc-board-filter-ws-option[data-workspace-option] input')) {
    const wanted = ids.includes(input.dataset.workspaceId)
    if (input.checked !== wanted) await click(input)
  }
  if (q('.dshc-board-filter-ws-popover') !== null) await click(trigger)
}
async function click(element) {
  if (element === null || element === undefined) throw new Error('element not found')
  await act(async () => { element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
}
const clearButton = () => q('.dshc-board-filter-clear')
const hideButton = id => q(`.dshc-board-column[data-column="${id}"] .dshc-board-column-hide`)
const columnCount = id => column(id)?.querySelector('.dshc-board-count')?.textContent ?? ''
const hitTexts = () => qa('.dshc-board-keyword-hit').map(mark => mark.textContent)
const edgeCount = () => qa('.dshc-dep-edge').length
async function hover(taskId) {
  const card = q(`.dshc-board-card[data-task-id="${taskId}"]`)
  if (card === null) throw new Error(`card not found: ${taskId}`)
  await act(async () => { card.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true })) })
  await act(async () => {})
}

// ---- 初始态 ---------------------------------------------------------------
await mount()
check('initial: five columns', columnIds().join(',') === 'proposed,running,blocked,review,done', columnIds().join(','))
check('initial: all six cards render', cardIds().length === 6, cardIds().join(','))
check('initial: five grid tracks', gridTracks() === 5, String(gridTracks()))
check('initial: summary shows 6/6', summary() === t('board.filter.summary', { shown: 6, total: 6 }), summary())
check('initial: no restore button', restoreButton() === null)
check('initial: hide button offers the lane name', (hideButton('proposed')?.getAttribute('title') ?? '').includes('待派发'), hideButton('proposed')?.getAttribute('title') ?? '')

// ---- 关键词：标题（大小写不敏感） ------------------------------------------
await setKeyword('api')
check('keyword title (lowercase vs API): only t_title', cardIds().join(',') === 't_title', cardIds().join(','))
check('keyword title: summary 1/6', summary() === t('board.filter.summary', { shown: 1, total: 6 }), summary())
check('keyword title: clear enabled', clearButton()?.disabled === false)
check('keyword title: inline highlight preserved case', hitTexts().includes('API'), JSON.stringify(hitTexts()))
check('keyword title: input keeps raw value', keywordInput()?.value === 'api')

// ---- 关键词：需求（中文子串 + 归一化） -------------------------------------
await setKeyword('登录 改')
check('keyword requirement: only t_req', cardIds().join(',') === 't_req', cardIds().join(','))
check('keyword requirement: mark text is the matched substring', hitTexts().includes('登录 改'), JSON.stringify(hitTexts()))

// ---- 关键词：会话标题（workSessions 索引兜底） ------------------------------
await setKeyword('支付')
check('keyword session title (index fallback): only t_session', cardIds().join(',') === 't_session', cardIds().join(','))
check(
  'keyword session title: highlight sits in the session row',
  qa('.dshc-board-card-identity-row[data-kind="session"] .dshc-board-keyword-hit').length === 1,
)

// ---- 关键词 × 工作区（AND） ------------------------------------------------
await setKeyword('登录')
check('keyword 登录 matches t_title + t_req', cardIds().join(',') === ['t_title', 't_req'].sort().join(','), cardIds().join(','))
await setWorkspaceIds(['ws_1'])
check('keyword + workspace: AND intersection is t_title', cardIds().join(',') === 't_title', cardIds().join(','))
check('主面板工作区多选摘要显示单个工作区名', q('.dshc-board-filter-ws-trigger')?.textContent === '登录与看板',
  q('.dshc-board-filter-ws-trigger')?.textContent ?? 'missing')
await setWorkspaceIds(['ws_1', 'ws_2'])
check('工作区多选并集 × 关键词仍按 AND（t_title + t_req）',
  cardIds().join(',') === ['t_title', 't_req'].sort().join(','), cardIds().join(','))
check('主面板多选摘要显示「2 个工作区」', q('.dshc-board-filter-ws-trigger')?.textContent === '2 个工作区',
  q('.dshc-board-filter-ws-trigger')?.textContent ?? 'missing')
check('主面板多选摘要 hover 名单同步', q('.dshc-board-filter-ws-trigger')?.getAttribute('title') === '登录与看板、导出流水线',
  q('.dshc-board-filter-ws-trigger')?.getAttribute('title') ?? 'missing')
await setWorkspaceIds([])
await click(clearButton())
check('clear: keyword emptied', keywordInput()?.value === '', keywordInput()?.value)
check('clear: all cards back', cardIds().length === 6)
check('clear: button disabled again', clearButton()?.disabled === true)

// ---- 整列隐藏 -------------------------------------------------------------
const countsBefore = ['proposed', 'running', 'blocked', 'review', 'done'].map(columnCount)
await click(hideButton('proposed'))
await click(hideButton('done'))
check('hide: proposed column fully gone (header + cards)', column('proposed') === null)
check('hide: done column fully gone', column('done') === null)
check('hide: only three columns remain', columnIds().join(',') === 'running,blocked,review', columnIds().join(','))
check('hide: grid drops to three tracks', gridTracks() === 3, String(gridTracks()))
check('hide: remaining column counts unchanged', columnCount('running') === countsBefore[1] && columnCount('blocked') === countsBefore[2] && columnCount('review') === countsBefore[3], `${columnCount('running')}/${columnCount('blocked')}/${columnCount('review')}`)
check('hide: hidden cards leave the DOM', cardIds().length === 4, String(cardIds().length))
check('hide: summary still 6/6 (filters unchanged)', summary() === t('board.filter.summary', { shown: 6, total: 6 }), summary())
check(
  'hide: restore entry shows count + names + restore',
  restoreButton()?.textContent === t('board.filter.hidden', { n: 2, names: `待派发${t('board.filter.listSeparator')}已验收` }),
  restoreButton()?.textContent ?? '',
)
check('hide: restore entry carries the names in its hint', (restoreButton()?.getAttribute('title') ?? '').includes('待派发') && (restoreButton()?.getAttribute('title') ?? '').includes('已验收'))
check('hide: restore entry sits in the filter bar', q('.dshc-board-filters')?.contains(restoreButton()) === true)
check(
  'hide: localStorage v2 stores both ids',
  window.localStorage.getItem('dshc:board-hidden:v2') === JSON.stringify(['proposed', 'done']),
  String(window.localStorage.getItem('dshc:board-hidden:v2')),
)
check('hide: old v1 key untouched / unused', window.localStorage.getItem('dshc:board-collapsed:v1') === null)

// ---- 隐藏 + 关键词叠加 ----------------------------------------------------
await setKeyword('登录')
check('hidden + keyword: summary 2/6 includes the hidden lane hit', summary() === t('board.filter.summary', { shown: 2, total: 6 }), summary())
check('hidden + keyword: DOM only shows the running hit', cardIds().join(',') === 't_title', cardIds().join(','))
check('hidden + keyword: restore entry still visible', restoreButton() !== null)
await setKeyword('')

// ---- 一键恢复 -------------------------------------------------------------
await click(restoreButton())
check('restore: five columns back', columnIds().join(',') === 'proposed,running,blocked,review,done', columnIds().join(','))
check('restore: proposed header and cards back', column('proposed')?.querySelector('.dshc-board-card') !== null)
check('restore: grid back to five tracks', gridTracks() === 5, String(gridTracks()))
check('restore: restore entry disappears', restoreButton() === null)
check('restore: localStorage cleared', window.localStorage.getItem('dshc:board-hidden:v2') === '[]', String(window.localStorage.getItem('dshc:board-hidden:v2')))
check('restore: counts unchanged', ['proposed', 'running', 'blocked', 'review', 'done'].map(columnCount).join(',') === countsBefore.join(','), ['proposed', 'running', 'blocked', 'review', 'done'].map(columnCount).join(','))

// ---- 依赖覆盖层：隐藏列的锚点不能悬空 --------------------------------------
await hover('t_review')
check('dependency: visible anchor draws one edge', edgeCount() === 1, String(edgeCount()))
await click(hideButton('proposed'))
check('dependency: hiding the anchor lane drops its edge', edgeCount() === 0, String(edgeCount()))
await hover('t_review')
check('dependency: hover cannot re-draw an edge to a hidden anchor', edgeCount() === 0, String(edgeCount()))
await click(hideButton('blocked'))
await click(restoreButton())
await hover('t_review')
check('dependency: restoring the lane re-draws the edge', edgeCount() === 1, String(edgeCount()))
await act(async () => { q('.dshc-board')?.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })) })

// ---- 模拟刷新：重新挂载后保持隐藏 ------------------------------------------
window.localStorage.setItem('dshc:board-hidden:v2', JSON.stringify(['running', 'review']))
await unmount()
await mount()
check('refresh: running column stays hidden', column('running') === null)
check('refresh: review column stays hidden', column('review') === null)
check('refresh: three columns after reload', columnIds().join(',') === 'proposed,blocked,done', columnIds().join(','))
check('refresh: three grid tracks', gridTracks() === 3, String(gridTracks()))
check('refresh: counts still correct (proposed 1 / blocked 1 / done 1)', columnCount('proposed') === '1' && columnCount('blocked') === '1' && columnCount('done') === '1')
check('refresh: summary 6/6', summary() === t('board.filter.summary', { shown: 6, total: 6 }), summary())
check('refresh: restore entry restored from storage', restoreButton()?.textContent === t('board.filter.hidden', { n: 2, names: `运行中${t('board.filter.listSeparator')}待验收` }), restoreButton()?.textContent ?? '')

await unmount()
const passed = results.filter(item => item.ok).length
const failed = results.length - passed
console.log(`[board-keyword-hide] ${passed}/${results.length} checks passed`)
if (failed > 0) process.exit(1)
process.exit(0)
