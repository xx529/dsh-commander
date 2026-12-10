#!/usr/bin/env node
/**
 * 「任务看板」快捷入口的右侧栏内容 harness（jsdom + 真实 lib/client.js）。
 *
 * 回归背景（v0.2.34 事故）：点击侧栏卡片后代理页调用
 * `layout.selectPanel('commander-board')`，把主区域从会话切到看板，且看板页没有
 * 返回入口，用户无法回到对话。
 *
 * 本脚本直接构造 bundle 导出的 `createBoardCard` 描述符，把它的 content 组件
 * 挂到 DOM 上，断言：
 *   1. 页签内容里出现 `.dshc-board`（看板确实在右侧栏内容位置渲染）；
 *   2. 不调用 `layout.selectPanel`（主区域状态不变）；
 *   3. 不调用 `sidebarRight.close`（页签保留，用户可用页签 × 关闭）。
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DICTIONARIES } from '../../../src/client/locales.ts'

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
    console.error(`[board-card] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-card] install react/react-dom/jsdom in a scratch dir and set DSH_COMMANDER_HARNESS_MODULES=<dir>, see README.md')
    process.exit(2)
  }
}

const { JSDOM } = load('jsdom')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
})
const { window } = dom
globalThis.window = window
globalThis.document = window.document
try { globalThis.navigator = window.navigator } catch { /* read-only */ }
for (const key of ['Node', 'Element', 'HTMLElement', 'Event', 'MouseEvent', 'CustomEvent']) {
  if (window[key] !== undefined) globalThis[key] = window[key]
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = load('react')
const { createRoot } = load('react-dom/client')
const { act } = React

const results = []
function check(name, condition, detail) {
  results.push({ name, ok: Boolean(condition) })
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}

// ---- load bundle ----------------------------------------------------------
let loaded = null
window.__ModuleLoader__ = { load(options) { loaded = options } }
// eslint-disable-next-line no-new-func
new Function('window', readFileSync(clientPath, 'utf8'))(window)
const jsxRuntime = load('react/jsx-runtime')
const primitivesStub = { MarkdownText: ({ text }) => React.createElement('div', null, text) }
const moduleExports = loaded.factory(id => {
  if (id === 'react') return React
  if (id === 'react/jsx-runtime') return jsxRuntime
  if (id === '@deepseek-ai/dsh-client-ui-primitives') return primitivesStub
  throw new Error(`unexpected require: ${id}`)
})
check('bundle registers module', loaded?.id === 'dsh-commander')
check('bundle exports createBoardCard', typeof moduleExports.createBoardCard === 'function')

// ---- fake store (BoardPage 只读这五个快照字段) ----------------------------
const view = {
  rev: 7,
  connection: 'live',
  binding: { sessionId: 'sess_1', workspaceId: 'ws_1', workspacePath: '/tmp/ws' },
  commanderStatus: 'bound',
  pendingDispatch: null,
  tasks: [
    {
      id: 'task_1', title: '订单导出加开关', goal: '导出 CSV 可配置', status: 'running',
      workspaceId: 'ws_1', priority: 'normal', round: 1, updatedAt: 1_760_000_300_000,
      primarySessionId: 'sess_1',
    },
    {
      id: 'task_2', title: '结算页空态', status: 'draft', workspaceId: 'ws_1',
      priority: 'high', round: 0, updatedAt: 1_760_000_200_000,
    },
  ],
  workSessions: [],
  workspaces: [{ id: 'ws_1', name: 'HtDot', path: '/tmp/ws', allowed: true }],
}
const store = {
  getSnapshot: () => view,
  subscribe: () => () => {},
  refresh: async () => {},
  loadArchive: async () => ({ ok: true, data: { tasks: [], nextCursor: null } }),
  getTaskDetail: async () => ({ ok: false, data: null }),
  patchBoardTask: async () => ({ ok: true, data: {} }),
  acceptTask: async () => ({ ok: true, data: {} }),
  archiveTask: async () => ({ ok: true, data: {} }),
  restoreTask: async () => ({ ok: true, data: {} }),
  cancelTask: async () => ({ ok: true, data: {} }),
  pauseTask: async () => ({ ok: true, data: {} }),
  reworkTask: async () => ({ ok: true, data: {} }),
  repairTaskReply: async () => ({ ok: true, data: {} }),
}

// ---- render the card content ---------------------------------------------
const selectedPanels = []
const closedTabs = []
const ctx = {
  get(name) {
    if (name === 'layout') return { selectPanel: (panelId) => { selectedPanels.push(panelId) } }
    if (name === 'sidebarRight') return { close: (tabId) => { closedTabs.push(tabId) } }
    return undefined
  },
}
const t = (key) => DICTIONARIES.zh[key] ?? key
const descriptor = moduleExports.createBoardCard({ store, t, openSession: () => {} })

check('card id', descriptor.id === 'commander-board', descriptor.id)
check('card title', descriptor.title() === '任务看板', descriptor.title())
check('card description', typeof descriptor.description() === 'string' && descriptor.description() !== '', descriptor.description())
check('card single instance', descriptor.single === true)
check('card has content component', typeof descriptor.component === 'function')

const container = document.createElement('div')
document.body.appendChild(container)
const root = createRoot(container)
let renderError = null
try {
  await act(async () => {
    root.render(React.createElement(descriptor.component, {
      tab: { id: 'tab_board_1' },
      ctx,
      scope: { sessionId: 'sess_1' },
      visible: true,
    }))
  })
} catch (error) {
  renderError = error
}
check('card content renders without error', renderError === null, renderError?.message)
check('board rendered inside the sidebar tab', container.querySelector('.dshc-board') !== null)
check('sidebar container marker present', container.querySelector('[data-commander-board-sidebar="true"]') !== null)
// 侧栏形态必须消掉主面板的 48px 顶部让位：否则看板顶部多出一条空带（2026-12-10 反馈）。
const bundleStyles = (container.querySelector('style')?.textContent ?? '').replace(/\s+/g, ' ')
check(
  'sidebar drops frame top clearance',
  /\[data-commander-board-sidebar\] \.dshc-board \{ padding-top: 0; \}/.test(bundleStyles),
  bundleStyles.includes('[data-commander-board-sidebar] .dshc-board'),
)
check('task rows rendered', container.textContent.includes('订单导出加开关'))
check('main panel never switched', selectedPanels.length === 0, JSON.stringify(selectedPanels))
check('sidebar tab not auto-closed', closedTabs.length === 0, JSON.stringify(closedTabs))
await act(async () => { root.unmount() })

const failed = results.filter(result => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length === 0 ? 0 : 1)
