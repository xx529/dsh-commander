#!/usr/bin/env node
/**
 * dsh-ui 围栏在「DSH 页内浮层」渲染链路的 harness（真实 lib/client.js + jsdom）。
 *
 * 真实 DSH 的 primitives 用 `MarkdownDelegateProvider.renderCode` 把围栏交给
 * ChatView 的 HOC 槽位；指挥官浮层直接调用 MarkdownText，不经过 ChatView。
 * 这里用一个**契约忠实**的 primitives 替身复刻 primitives 的
 * `MarkdownFenceSeat` 行为（有 renderCode 就调用，没有就回退 FenceCodeBlock），
 * 验证 CommanderMarkdown 已经把 dsh-ui 围栏接到 DshUiFence，且普通围栏/math
 * 仍走宿主默认渲染。
 *
 * Usage: node dsh-ui-overlay.mjs
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const clientPath = resolve(here, '../../../lib/client.js')
function depRequire() {
  const modules = process.env.DSH_COMMANDER_HARNESS_MODULES
  if (modules !== undefined && modules !== '') return createRequire(resolve(modules, 'harness-anchor.cjs'))
  return createRequire(fileURLToPath(import.meta.url))
}
const req = depRequire()
let JSDOM
try {
  JSDOM = req('jsdom').JSDOM
} catch (error) {
  console.error(`[dsh-ui-overlay] missing optional dependency "jsdom": ${error.message}`)
  process.exit(2)
}

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
})
const { window } = dom
globalThis.window = window
globalThis.document = window.document
try { globalThis.navigator = window.navigator } catch { /* read-only in Node */ }
for (const key of ['Node', 'Element', 'HTMLElement', 'HTMLTextAreaElement', 'HTMLInputElement', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent']) {
  if (window[key] !== undefined) globalThis[key] = window[key]
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = req('react')
const { createRoot } = req('react-dom/client')
const { act } = React
if (typeof window.HTMLElement.prototype.attachEvent !== 'function') window.HTMLElement.prototype.attachEvent = () => {}
if (typeof window.HTMLElement.prototype.detachEvent !== 'function') window.HTMLElement.prototype.detachEvent = () => {}
window.document.attachEvent = () => {}
window.document.detachEvent = () => {}

const results = []
function check(name, condition, detail) {
  results.push({ name, ok: Boolean(condition) })
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}

let loaded = null
window.__ModuleLoader__ = { load(options) { loaded = options } }
new Function('window', readFileSync(clientPath, 'utf8'))(window)
check('client bundle registers module', loaded?.id === 'dsh-commander')

const jsxRuntime = req('react/jsx-runtime')
// ---- faithful primitives stub (mirrors MarkdownFenceSeat's renderCode contract) ----
const DelegateContext = React.createContext({})
function MarkdownDelegateProvider({ children, renderCode }) {
  const value = React.useMemo(() => ({ renderCode }), [renderCode])
  return React.createElement(DelegateContext.Provider, { value }, children)
}
function FenceCodeBlock({ lang, code }) {
  return React.createElement('pre', { className: 'stub-fence', 'data-fence-lang': lang }, React.createElement('code', null, code))
}
function FenceMathBlock({ code }) {
  return React.createElement('div', { className: 'stub-math' }, code)
}
function MarkdownText({ text }) {
  const delegate = React.useContext(DelegateContext)
  const out = []
  const pattern = /```([\w-]+)\n([\s\S]*?)\n```/g
  let last = 0
  let match
  let key = 0
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) out.push(React.createElement('p', { key: key++ }, text.slice(last, match.index)))
    const lang = match[1].toLowerCase()
    const code = match[2]
    if (typeof delegate.renderCode === 'function') out.push(React.createElement(React.Fragment, { key: key++ }, delegate.renderCode({ lang, code, streaming: false })))
    else out.push(React.createElement(FenceCodeBlock, { key: key++, lang, code, streaming: false }))
    last = match.index + match[0].length
  }
  if (last < text.length) out.push(React.createElement('p', { key: key++ }, text.slice(last)))
  return React.createElement('div', { className: 'markdown' }, out)
}
const primitivesStub = {
  MarkdownText,
  MarkdownDelegateProvider,
  FenceCodeBlock,
  FenceMathBlock,
  Modal: () => null,
  Button: ({ children, onClick }) => React.createElement('button', { type: 'button', onClick }, children),
}

const moduleExports = loaded.factory(id => {
  if (id === 'react') return React
  if (id === 'react/jsx-runtime') return jsxRuntime
  if (id === '@deepseek-ai/dsh-client-ui-primitives') return primitivesStub
  throw new Error(`unexpected require: ${id}`)
})

const registrations = []
const ctx = {
  slots: {
    inject(name, register) { return register() },
    register(options, component) { registrations.push({ options, component }); return () => {} },
  },
  effect(callback) { return callback() },
  get() { return undefined },
  inject() {},
}
moduleExports.apply(ctx)
const overlay = registrations.find(entry => entry.options.name === 'shell.overlay')
check('overlay slot registered', overlay !== undefined)
const zhT = key => key
// Use a t that interpolates so the hint text is fully readable.
const t = (key, vars) => {
  let text = {
    'genui.degraded.unclosed': 'dsh-ui 围栏未闭合，已按原文显示',
    'genui.degraded.tooLarge': 'dsh-ui 内容过长（上限 {limit} 字符），已按原文显示',
    'genui.degraded.tooDeep': 'dsh-ui 组件嵌套过深（上限 {limit} 层），已按原文显示',
    'genui.degraded.invalidJson': 'dsh-ui JSON 解析失败：{detail}；已按原文显示',
    'genui.degraded.invalidShape': 'dsh-ui 组件字段不完整或不合法：{detail}；已按原文显示',
    'genui.degraded.unknownType': '不支持的 dsh-ui 组件类型：{type}；已按原文显示',
    'genui.degraded.renderFailed': 'dsh-ui 组件渲染出错，已回退为原文',
    'markdown.copy': '复制', 'markdown.copied': '已复制', 'markdown.code': '代码',
    'markdown.wrap': '自动换行', 'markdown.unwrap': '取消换行', 'markdown.footnotes': '脚注',
  }[key] ?? key
  for (const [name, value] of Object.entries(vars ?? {})) text = text.split(`{${name}}`).join(String(value))
  return text
}

const fence = body => `\`\`\`dsh-ui\n${body}\n\`\`\``
const validSpec = JSON.stringify({
  title: '浮层检查',
  items: [
    { type: 'callout', tone: 'success', title: '结论', content: '页内浮层也能渲染 callout。' },
    { type: 'table', columns: ['组件', '状态'], rows: [['callout', '✓'], ['table', '✓']] },
    { type: 'list', items: ['第一条', { title: '第二条', desc: '列表说明' }] },
  ],
})
const badSpec = '{"items":[{"type":"callout","content":"缺括号"}'
const unknownSpec = JSON.stringify({ items: [{ type: 'hologram' }] })
const assistantText = [
  '### 页内浮层',
  '',
  fence(validSpec),
  '',
  fence(badSpec),
  '',
  fence(unknownSpec),
  '',
  '```js',
  'const overlay = true',
  '```',
  '',
  '```math',
  'E = mc^2',
  '```',
  '',
  '普通正文仍然显示。',
].join('\n')

let view = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_1', workspaceId: 'ws_1', workspacePath: '/tmp/demo' },
  commanderStatus: 'bound', panel: 'present', counts: {}, workspaces: [], tasks: [],
  pendingDispatch: null,
  messages: [{ id: 'asst_1', role: 'assistant', text: assistantText, at: 1_760_000_001_000, order: 1 }],
  busy: false, lastTurnId: 2, lastEventAt: 1_760_000_001_000,
  ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
}
const store = {
  getSnapshot: () => view,
  subscribe: () => () => {},
  start() {}, dispose() {}, refresh: async () => {}, clearNotice() {},
  send: async () => ({ ok: true }), saveConfig: async () => ({ ok: true, data: {} }),
  saveWorkspaces: async () => ({ ok: true, data: [] }), loadConfig: async () => {},
  setEntryPosition() {}, saveEntryPos: async () => {},
}

const container = document.getElementById('root')
const root = createRoot(container)
await act(async () => {
  root.render(React.createElement(overlay.component, { ...overlay.options.inject(), store, t }))
})
const ball = container.querySelector('.dshc-ball')
check('overlay ball rendered', ball !== null)
await act(async () => {
  ball.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
})
check('overlay panel opened', container.querySelector('.dshc-panel') !== null)
check('dsh-ui fence renders components in the overlay', container.querySelectorAll('.dshui-block').length === 1, String(container.querySelectorAll('.dshui-block').length))
check('overlay callout / table / list rendered',
  container.querySelector('.dshui-callout') !== null
  && container.querySelectorAll('.dshui-table tbody tr').length === 2
  && container.querySelectorAll('.dshui-list > li').length === 2)
check('invalid JSON degrades with hint + raw block in overlay',
  [...container.querySelectorAll('.dshui-hint')].some(node => node.textContent.includes('JSON 解析失败'))
  && [...container.querySelectorAll('.dshui-fallback pre.stub-fence[data-fence-lang="dsh-ui"]')].length === 2)
check('unknown type degrades with hint naming it in overlay',
  [...container.querySelectorAll('.dshui-hint')].some(node => node.textContent.includes('hologram')))
check('ordinary js fence still goes through FenceCodeBlock',
  container.querySelectorAll('pre.stub-fence[data-fence-lang="js"]').length === 1
  && (container.querySelector('pre.stub-fence[data-fence-lang="js"]')?.textContent ?? '').includes('const overlay = true'))
check('math fence still goes to the host math renderer',
  container.querySelectorAll('.stub-math').length === 1)
check('ordinary prose still renders', container.textContent.includes('普通正文仍然显示。'))

await act(async () => { root.unmount() })
window.close()
const failed = results.filter(result => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length === 0 ? 0 : 1)
