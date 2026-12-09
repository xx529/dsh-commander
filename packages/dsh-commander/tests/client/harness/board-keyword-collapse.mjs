#!/usr/bin/env node
/**
 * 看板「关键词模糊匹配 + 泳道折叠」harness（jsdom + 真实 lib/client.js）。
 *
 * 断言三件事：
 *   1. 关键词同时匹配任务标题 / 需求 / 会话标题（含 `workSessions` 索引兜底），
 *      大小写不敏感、中文子串；与工作区筛选按 AND 叠加；清空筛选一并清关键词；
 *      「显示 X/Y」跟随过滤结果；命中文本带 inline 高亮。
 *   2. 列头折叠按钮收起只隐藏卡片区：列计数、筛选语义、列宽 fr 都不变；
 *      展开恢复；localStorage 记录，重新挂载后仍是折叠状态（模拟刷新）。
 *   3. 收起状态与筛选可叠加：折叠列里的命中卡仍计入列计数与「显示 X/Y」。
 *
 * 用法：node board-keyword-collapse.mjs [lib/client.js]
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
    console.error(`[board-keyword-collapse] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-keyword-collapse] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see README.md')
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
    primarySessionId: 'sess_c', primarySessionTitle: '验收会话',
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
async function click(element) {
  if (element === null || element === undefined) throw new Error('element not found')
  await act(async () => { element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
}
const clearButton = () => q('.dshc-board-filter-clear')
const collapseButton = id => q(`.dshc-board-column[data-column="${id}"] .dshc-board-column-collapse`)
const columnCount = id => column(id)?.querySelector('.dshc-board-count')?.textContent ?? ''
const hitTexts = () => qa('.dshc-board-keyword-hit').map(mark => mark.textContent)

// ---- 初始态 ---------------------------------------------------------------
await mount()
check('initial: five columns', qa('.dshc-board-column').length === 5, String(qa('.dshc-board-column').length))
check('initial: all six cards render', cardIds().join(',') === ['t_title', 't_req', 't_session', 't_other', 't_blocked', 't_review'].sort().join(','), cardIds().join(','))
check('initial: summary shows 6/6', summary() === t('board.filter.summary', { shown: 6, total: 6 }), summary())
check('initial: clear disabled', clearButton()?.disabled === true)
check('initial: nothing collapsed', qa('.dshc-board-column[data-collapsed="true"]').length === 0)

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
check('keyword session title: summary 1/6', summary() === t('board.filter.summary', { shown: 1, total: 6 }), summary())

// ---- 关键词 × 工作区（AND） ------------------------------------------------
await setKeyword('登录')
const workspaceSelect = q('.dshc-board-filter-select[aria-label="' + t('board.filter.workspace') + '"]')
check('keyword 登录 matches t_title + t_req', cardIds().join(',') === ['t_title', 't_req'].sort().join(','), cardIds().join(','))
await setSelectValue(workspaceSelect, 'ws_1')
check('keyword + workspace: AND intersection is t_title', cardIds().join(',') === 't_title', cardIds().join(','))
check('keyword + workspace: summary 1/6', summary() === t('board.filter.summary', { shown: 1, total: 6 }), summary())
await setSelectValue(workspaceSelect, '')
check('workspace cleared: keyword result restored', cardIds().join(',') === ['t_title', 't_req'].sort().join(','), cardIds().join(','))

// ---- 清空筛选 -------------------------------------------------------------
await click(clearButton())
check('clear: keyword emptied', keywordInput()?.value === '', keywordInput()?.value)
check('clear: all cards back', cardIds().length === 6)
check('clear: summary 6/6', summary() === t('board.filter.summary', { shown: 6, total: 6 }), summary())
check('clear: button disabled again', clearButton()?.disabled === true)

// ---- 泳道折叠 -------------------------------------------------------------
const grid = q('.dshc-board-columns')
const gridBefore = grid.style.gridTemplateColumns
const countsBefore = ['proposed', 'running', 'blocked', 'review', 'done'].map(columnCount)
await click(collapseButton('proposed'))
await click(collapseButton('done'))
check('collapse: proposed marked collapsed', column('proposed')?.dataset.collapsed === 'true')
check('collapse: done marked collapsed', column('done')?.dataset.collapsed === 'true')
check('collapse: proposed body removed', column('proposed')?.querySelector('.dshc-board-column-body') === null)
check('collapse: done body removed', column('done')?.querySelector('.dshc-board-column-body') === null)
check('collapse: other column bodies stay', ['running', 'blocked', 'review'].every(id => column(id)?.querySelector('.dshc-board-column-body') !== null))
check('collapse: heading + count stay', column('proposed')?.querySelector('.dshc-board-column-title') !== null && columnCount('proposed') === '1')
check(
  'collapse: column counts unchanged',
  ['proposed', 'running', 'blocked', 'review', 'done'].map(columnCount).join(',') === countsBefore.join(','),
  `${countsBefore.join(',')} -> ${['proposed', 'running', 'blocked', 'review', 'done'].map(columnCount).join(',')}`,
)
check('collapse: grid fr unchanged', grid.style.gridTemplateColumns === gridBefore, `${gridBefore} -> ${grid.style.gridTemplateColumns}`)
check('collapse: summary still 6/6 (filter semantics unchanged)', summary() === t('board.filter.summary', { shown: 6, total: 6 }), summary())
check('collapse: collapsed cards leave the DOM', cardIds().length === 4, String(cardIds().length))
check('collapse: aria-expanded=false', collapseButton('proposed')?.getAttribute('aria-expanded') === 'false')
check('collapse: title offers expand', (collapseButton('proposed')?.getAttribute('title') ?? '').includes('展开'), collapseButton('proposed')?.getAttribute('title') ?? '')
check(
  'collapse: localStorage stores both ids',
  window.localStorage.getItem('dshc:board-collapsed:v1') === JSON.stringify(['proposed', 'done']),
  String(window.localStorage.getItem('dshc:board-collapsed:v1')),
)

// ---- 折叠 + 关键词叠加 ----------------------------------------------------
await setKeyword('登录')
check('collapsed + keyword: summary 2/6', summary() === t('board.filter.summary', { shown: 2, total: 6 }), summary())
check('collapsed + keyword: hidden proposed count still reflects filter (1)', columnCount('proposed') === '1', columnCount('proposed'))
check('collapsed + keyword: done count 0', columnCount('done') === '0', columnCount('done'))
check('collapsed + keyword: DOM only has the running hit', cardIds().join(',') === 't_title', cardIds().join(','))
await setKeyword('')

// ---- 展开恢复 -------------------------------------------------------------
await click(collapseButton('proposed'))
check('expand: proposed body back', column('proposed')?.querySelector('.dshc-board-column-body') !== null)
check('expand: aria-expanded=true', collapseButton('proposed')?.getAttribute('aria-expanded') === 'true')
check(
  'expand: localStorage drops proposed',
  window.localStorage.getItem('dshc:board-collapsed:v1') === JSON.stringify(['done']),
  String(window.localStorage.getItem('dshc:board-collapsed:v1')),
)

// ---- 模拟刷新：重新挂载后保持折叠 ------------------------------------------
window.localStorage.setItem('dshc:board-collapsed:v1', JSON.stringify(['running', 'review']))
await unmount()
await mount()
check('refresh: running stays collapsed', column('running')?.dataset.collapsed === 'true')
check('refresh: review stays collapsed', column('review')?.dataset.collapsed === 'true')
check('refresh: collapsed bodies are gone', column('running')?.querySelector('.dshc-board-column-body') === null && column('review')?.querySelector('.dshc-board-column-body') === null)
check('refresh: counts preserved (running 1 / review 2)', columnCount('running') === '1' && columnCount('review') === '2', `${columnCount('running')}/${columnCount('review')}`)
check('refresh: summary 6/6', summary() === t('board.filter.summary', { shown: 6, total: 6 }), summary())
check('refresh: five grid columns kept', (q('.dshc-board-columns')?.style.gridTemplateColumns.match(/minmax\(/gu) ?? []).length === 5)
check('refresh: expanded columns still show cards', cardIds().length === 3, String(cardIds().length))

await unmount()
const passed = results.filter(item => item.ok).length
const failed = results.length - passed
console.log(`[board-keyword-collapse] ${passed}/${results.length} checks passed`)
if (failed > 0) process.exit(1)
process.exit(0)
