#!/usr/bin/env node
/**
 * 看板「关键词筛选 + 整列隐藏泳道」截图夹具（真实 lib/client.js + jsdom + 真实 CSS/token）。
 *
 * 生成自包含 HTML 供无头 Chrome 在 1440 / 1100 / 570 三档截图与几何测量：
 *   - rest：全量、五列；
 *   - keyword-title / keyword-requirement / keyword-session：关键词分别命中标题（大小写差异）、
 *     需求（中文子串）、会话标题（workSessions 索引兜底）；
 *   - keyword-and-workspace：关键词 × 工作区 AND；
 *   - hidden：点列头隐藏按钮藏掉待派发/已验收 → **整列（含列头）消失**，只剩三列；
 *   - hidden-keyword：隐藏 + 关键词叠加（隐藏列的命中仍计入显示 X/Y）；
 *   - restored：点「已隐藏 2 列（…）· 恢复」→ 五列复原；
 *   - refresh-hidden：预置 localStorage v2 后重新挂载，模拟刷新后仍隐藏。
 *
 * 只读测试：不连 Host、不发请求；默认输出 tests/artifacts/board-keyword-hide/。
 * 用法：node board-keyword-hide-shot.mjs [lib/client.js] [out-dir]
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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
  try {
    return req(name)
  } catch (error) {
    console.error(`[board-keyword-hide-shot] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-keyword-hide-shot] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see README.md')
    process.exit(2)
  }
}

const { JSDOM } = load('jsdom')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const outDir = process.argv[3] ?? resolve(here, '../../artifacts/board-keyword-hide')
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost/', pretendToBeVisual: true,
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
if (board === undefined) throw new Error('board slot not registered')
const t = (key, vars) => fallbackTranslate(key, vars)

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
    capability: { status: 'applied', enabledCount: 1, disabledCount: 1 },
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
const listeners = new Set()
const store = {
  getSnapshot: () => view,
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
  start() {}, dispose() {}, refresh: async () => {},
  getTaskDetail: async taskId => ({ ok: true, data: { task: tasks.find(row => row.id === taskId) ?? { id: taskId }, acceptance: [], timeline: [], sessions: [] } }),
  patchBoardTask: async () => ({ ok: true, data: {} }), archiveTask: async () => ({ ok: true, data: {} }),
  cancelTask: async () => ({ ok: true, data: {} }), restoreTask: async () => ({ ok: true, data: {} }),
  acceptTask: async () => ({ ok: true, data: {} }), reworkTask: async () => ({ ok: true, data: {} }),
  repairTaskReply: async () => ({ ok: true, data: {} }), pauseTask: async () => ({ ok: true, data: {} }),
}

const TOKENS = `${WINDOW_STYLES}\n${STYLES}\nhtml, body { margin: 0; height: 100%; }\nbody { background: var(--dsw-alias-bg-base); }\n#root { height: 100vh; }\n`
mkdirSync(outDir, { recursive: true })
let rootContainer
let root

async function mount() {
  rootContainer = document.createElement('div')
  document.body.appendChild(rootContainer)
  root = createRoot(rootContainer)
  await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
  await act(async () => {})
}
async function unmount() {
  await act(async () => { root.unmount() })
  rootContainer.remove()
}
const q = selector => rootContainer.querySelector(selector)
const nativeInputValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
const nativeSelectValue = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set
async function setKeyword(value) {
  const input = q('.dshc-board-filter-input')
  await act(async () => {
    nativeInputValue.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}
async function setWorkspaceIds(ids) {
  const trigger = q('.dshc-board-filter-ws-trigger')
  if (q('.dshc-board-filter-ws-popover') === null) {
    await act(async () => { trigger.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
  }
  for (const input of [...rootContainer.querySelectorAll('.dshc-board-filter-ws-option[data-workspace-option] input')]) {
    const wanted = ids.includes(input.dataset.workspaceId)
    if (input.checked !== wanted) {
      await act(async () => { input.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
    }
  }
  if (q('.dshc-board-filter-ws-popover') !== null) {
    await act(async () => { trigger.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
  }
}
async function click(element) {
  if (element === null || element === undefined) throw new Error('element not found')
  await act(async () => { element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
}
const hideButton = id => q(`.dshc-board-column[data-column="${id}"] .dshc-board-column-hide`)

const results = []
function write(name, title) {
  // 受控 input / select 的当前值只是 DOM property；截图前同步成 attribute，静态页才和操作后状态一致。
  for (const input of rootContainer.querySelectorAll('input')) input.setAttribute('value', input.value)
  for (const select of rootContainer.querySelectorAll('select')) {
    for (const option of select.options) option.toggleAttribute('selected', option.value === select.value)
  }
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>${TOKENS}</style></head><body><div id="root">${rootContainer.innerHTML}</div></body></html>`
  writeFileSync(resolve(outDir, `${name}.html`), html)
  results.push({
    state: name,
    cards: rootContainer.querySelectorAll('.dshc-board-card').length,
    columns: [...rootContainer.querySelectorAll('.dshc-board-column')].map(column => ({
      id: column.dataset.column,
      count: column.querySelector('.dshc-board-count')?.textContent ?? '',
    })),
    gridTracks: (q('.dshc-board-columns')?.style.gridTemplateColumns.match(/minmax\(/gu) ?? []).length,
    keyword: q('.dshc-board-filter-input')?.value ?? '',
    workspace: q('.dshc-board-filter-ws-trigger')?.textContent ?? '',
    workspaceTitle: q('.dshc-board-filter-ws-trigger')?.getAttribute('title') ?? '',
    summary: q('.dshc-board-filter-count')?.textContent ?? '',
    restore: q('.dshc-board-filter-restore')?.textContent ?? '',
    hits: [...rootContainer.querySelectorAll('.dshc-board-keyword-hit')].map(mark => mark.textContent),
  })
}

await mount()
write('rest', 'dsh-commander · keyword rest')

await setKeyword('api')
write('keyword-title', 'dsh-commander · keyword hits task title (case-insensitive)')
await setKeyword('登录 改')
write('keyword-requirement', 'dsh-commander · keyword hits requirement (Chinese substring)')
await setKeyword('支付')
write('keyword-session', 'dsh-commander · keyword hits session title (index fallback)')
await setKeyword('登录')
await setWorkspaceIds(['ws_1'])
write('keyword-and-workspace', 'dsh-commander · keyword AND workspace')
await setKeyword('')
await setWorkspaceIds(['ws_1', 'ws_2'])
write('workspace-multi', 'dsh-commander · workspace multi-select (2 workspaces)')
await act(async () => {
  q('.dshc-board-filter-ws-trigger').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
})
write('workspace-multi-open', 'dsh-commander · workspace multi-select dropdown open')
await act(async () => {
  q('.dshc-board-filter-ws-trigger').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
})
await setWorkspaceIds([])
await click(q('.dshc-board-filter-clear'))
write('filter-cleared', 'dsh-commander · filters cleared')

await click(hideButton('proposed'))
await click(hideButton('done'))
write('hidden', 'dsh-commander · two lanes hidden (headers gone)')
await setKeyword('登录')
write('hidden-keyword', 'dsh-commander · hidden lanes + keyword')
await setKeyword('')
await click(q('.dshc-board-filter-restore'))
write('restored', 'dsh-commander · hidden lanes restored')

// 570 补充：3 列隐藏后剩 2 列，列宽可以超过 180px 最小值。
await click(hideButton('proposed'))
await click(hideButton('blocked'))
await click(hideButton('done'))
write('hidden-three', 'dsh-commander · three lanes hidden')
await unmount()

// 刷新：预置 localStorage v2 再挂载，验证隐藏状态从存储恢复。
window.localStorage.setItem('dshc:board-hidden:v2', JSON.stringify(['proposed', 'done']))
await mount()
write('refresh-hidden', 'dsh-commander · hidden lanes restored after reload')

await unmount()
console.log(JSON.stringify({ outDir, results }, null, 2))
process.exit(0)
