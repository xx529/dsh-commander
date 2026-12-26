#!/usr/bin/env node
/**
 * dsh-ui 围栏渲染 harness（真实 lib/window.js + jsdom，原生壳聊天面板）。
 *
 * 覆盖：
 *  - callout / table / list / keyvalue / steps / card / stat / badge / progress / chart 真渲染；
 *  - 非法 JSON、未知 type、未闭合围栏、超长围栏 → 原文代码块 + 可读提示，且不影响同一消息的其它内容；
 *  - 回归：普通 GFM 表格、标题、链接、图片、js 代码块保持原样，非 dsh-ui 围栏不进入组件渲染。
 *
 * Requires react/react-dom/jsdom via DSH_COMMANDER_HARNESS_MODULES (see README).
 * Usage: node dsh-ui.mjs [out-html]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const windowPath = resolve(here, '../../../lib/window.js')
const outHtml = process.argv[2]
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
  console.error(`[dsh-ui] missing optional dependency "jsdom": ${error.message}`)
  process.exit(2)
}

const results = []
function check(name, condition, detail) {
  results.push({ name, ok: Boolean(condition) })
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}
const sleep = ms => new Promise(resolvePromise => setTimeout(resolvePromise, ms))
async function waitFor(predicate, attempts = 150) {
  for (let i = 0; i < attempts; i += 1) {
    if (predicate()) return true
    await sleep(20)
  }
  return false
}

const fence = (body, lang = 'dsh-ui') => `\`\`\`${lang}\n${body}\n\`\`\``
const validMain = JSON.stringify({
  title: '发布检查',
  items: [
    { type: 'callout', tone: 'success', title: '结论', content: 'callout / table / list 三种组件全部渲染成功。' },
    { type: 'table', columns: ['组件', '状态', '备注'], rows: [['callout', '✓', '提示卡'], ['table', '✓', '表格'], ['list', '✓', '列表']] },
    { type: 'list', items: ['callout 提示卡', { title: 'table 表格', desc: '含表头与两行数据' }, 'list 列表'] },
  ],
})
const validMore = JSON.stringify({
  title: '其余展示组件',
  items: [
    { type: 'keyvalue', pairs: [{ key: '负责人', value: 'Hang' }, { key: '版本', value: '0.5.21' }] },
    { type: 'steps', current: 1, steps: [{ title: '调研', desc: '实读渲染链路' }, { title: '实现' }, { title: '发布' }] },
    { type: 'card', title: '发布卡片', items: [{ type: 'badge', label: '已通过', tone: 'success' }, { type: 'stat', label: '测试通过', value: '10/10', delta: '+2' }] },
    { type: 'badge', label: '进行中', tone: 'accent' },
    { type: 'progress', label: '完成率', value: 82 },
    { type: 'progress', label: '环形进度', value: 60, variant: 'ring' },
    { type: 'chart', kind: 'bars', data: [{ label: '一月', value: 98 }, { label: '二月', value: 112 }, { label: '三月', value: 128 }] },
    { type: 'chart', kind: 'line', data: [{ label: 'A', value: 3 }, { label: 'B', value: 7 }, { label: 'C', value: 5 }] },
    { type: 'chart', kind: 'donut', data: [{ label: '通过', value: 72 }, { label: '其余', value: 28 }] },
  ],
})
const invalidJson = '{"items":[{"type":"callout","content":"缺少收尾"}'
const unknownType = JSON.stringify({ items: [{ type: 'hologram', label: 'x' }] })
const unclosedBody = JSON.stringify({ items: [{ type: 'badge', label: '未闭合' }] })
const oversizedBody = JSON.stringify({ items: [{ type: 'callout', content: 'x'.repeat(66000) }] })

const normalMarkdown = [
  '### 普通 Markdown 回归',
  '',
  '**加粗**、`行内代码` 与 [示例链接](https://example.com)。',
  '',
  '| 列 A | 列 B |',
  '| --- | --- |',
  '| 值 1 | 值 2 |',
  '',
  '![示意图](https://example.com/pic.png)',
  '',
  '```js',
  'const ok = true',
  '```',
].join('\n')

const messages = [
  { messageId: 'm1', role: 'assistant', text: `## 发布检查\n\n${fence(validMain)}\n\n${fence(validMore)}`, at: 1, order: 1 },
  { messageId: 'm2', role: 'assistant', text: `**非法 JSON 降级**\n\n${fence(invalidJson)}\n\n这一行在坏围栏之后仍应正常渲染。`, at: 2, order: 2 },
  { messageId: 'm3', role: 'assistant', text: `**未知组件降级**\n\n${fence(unknownType)}`, at: 3, order: 3 },
  { messageId: 'm4', role: 'assistant', text: `**未闭合围栏降级**\n\n\`\`\`dsh-ui\n${unclosedBody}`, at: 4, order: 4 },
  { messageId: 'm5', role: 'assistant', text: `**超长围栏降级**\n\n${fence(oversizedBody)}`, at: 5, order: 5 },
  { messageId: 'm6', role: 'assistant', text: normalMarkdown, at: 6, order: 6 },
]

const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', {
  runScripts: 'dangerously',
  url: 'http://127.0.0.1:55115/',
  pretendToBeVisual: true,
})
const { window } = dom
window.__COMMANDER_SHELL__ = { token: 'harness', locale: 'zh', role: 'panel', panel: true }
const snapshot = {
  ok: true,
  rev: 1,
  binding: { sessionId: 'sess_1', workspaceId: 'ws_1' },
  commanderStatus: 'bound',
  panel: 'present',
  counts: {},
  workspaces: [{ id: 'ws_1', name: 'Demo', path: '/tmp/demo', allowed: true, summary: '', policy: 'inherit' }],
  tasks: [],
  pendingDispatch: null,
  workSessions: [],
  messages,
  commanderBusy: false,
  commanderActivity: null,
  lastTurnId: 2,
  lastEventAt: 0,
  nativeShell: 'running',
  rotation: null,
  formerCommanders: [],
}
window.fetch = async (url) => {
  if (String(url).includes('/commander/config')) return { ok: true, status: 200, json: async () => ({ rev: 1, config: {} }) }
  return { ok: true, status: 200, json: async () => snapshot }
}
class FakeEventSource {
  constructor() {
    this.readyState = 0
    this.listeners = new Map()
    window.__eventSource = this
  }
  addEventListener(name, listener) { this.listeners.set(name, listener) }
  close() { this.readyState = 2 }
}
window.EventSource = FakeEventSource
const listeners = new Map()
window.__TAURI__ = {
  core: { invoke: async () => undefined },
  window: { getCurrentWindow: () => ({ startDragging: async () => {} }) },
  event: { listen: async (name, callback) => { listeners.set(name, callback); return () => {} } },
}
window.Element.prototype.animate = function animate() {
  return { playState: 'running', finished: Promise.resolve(), cancel() { this.playState = 'cancelled' } }
}
window.Element.prototype.scrollIntoView = function scrollIntoView() {}
window.ResizeObserver = class ResizeObserver { observe() {} disconnect() {} unobserve() {} }

const errors = []
window.addEventListener('error', event => errors.push(String(event.error ?? event.message)))
window.console.error = (...args) => { errors.push(args.map(String).join(' ')) }

window.eval(readFileSync(windowPath, 'utf8'))
const doc = window.document

check('panel chat page loads', await waitFor(() => doc.querySelector('.dshcn-panel') !== null))
check('dsh-ui fences render as components', await waitFor(() => doc.querySelectorAll('.dshui-block').length >= 2), String(doc.querySelectorAll('.dshui-block').length))

const blocks = [...doc.querySelectorAll('.dshui-block')]
const blockText = blocks.map(node => node.textContent).join('\n')
check('callout renders with tone + title + content',
  doc.querySelector('.dshui-callout[data-tone="success"] .dshui-callout-title')?.textContent === '结论'
  && (doc.querySelector('.dshui-callout .dshui-callout-content')?.textContent ?? '').includes('全部渲染成功'))
check('table renders columns + rows',
  doc.querySelectorAll('.dshui-table thead th').length === 3
  && doc.querySelectorAll('.dshui-table tbody tr').length === 3
  && doc.querySelector('.dshui-table tbody td')?.textContent === 'callout')
check('list renders strings and {title,desc} entries',
  doc.querySelectorAll('.dshui-list > li').length === 3
  && (doc.querySelector('.dshui-list .dshui-list-desc')?.textContent ?? '').includes('含表头'))
check('keyvalue renders pairs', doc.querySelectorAll('.dshui-kv-row').length === 2)
check('steps renders steps with current state',
  doc.querySelectorAll('.dshui-step').length === 3
  && doc.querySelector('.dshui-step[data-state="current"] .dshui-step-title')?.textContent === '实现')
check('card renders nested items', doc.querySelector('.dshui-card .dshui-card-title')?.textContent === '发布卡片'
  && doc.querySelector('.dshui-card .dshui-badge') !== null)
check('stat renders label/value/delta', doc.querySelector('.dshui-stat .dshui-stat-value')?.textContent === '10/10'
  && doc.querySelector('.dshui-stat .dshui-stat-delta')?.textContent === '+2')
check('badge renders', [...doc.querySelectorAll('.dshui-badge')].some(node => node.textContent === '进行中'))
check('progress bar renders', doc.querySelector('.dshui-progress-track .dshui-progress-fill') !== null)
check('progress ring renders', doc.querySelector('.dshui-progress-ring') !== null)
check('charts render bars / line / donut',
  doc.querySelectorAll('.dshui-chart[data-kind="bars"]').length >= 1
  && doc.querySelectorAll('.dshui-chart[data-kind="line"]').length >= 1
  && doc.querySelectorAll('.dshui-chart[data-kind="donut"]').length >= 1)
check('root title renders', blocks[0]?.querySelector('.dshui-title')?.textContent === '发布检查')
check('valid fence does not leave a raw dsh-ui code block',
  doc.querySelectorAll('.dshui-block').length === 2
  && !blockText.includes('"type": "callout"'))

// 降级：非法 JSON / 未知 type / 未闭合 / 超长
const fallbacks = [...doc.querySelectorAll('.dshui-fallback')]
check('four degraded fences fall back to raw + hint', fallbacks.length === 4, String(fallbacks.length))
const hints = fallbacks.map(node => node.querySelector('.dshui-hint')?.textContent ?? '')
check('invalid JSON hint is readable and keeps the raw body',
  hints.some(text => text.includes('JSON 解析失败'))
  && fallbacks.some(node => (node.querySelector('pre.dshcn-md-pre[data-lang="dsh-ui"] code')?.textContent ?? '').includes('缺少收尾')))
check('unknown type hint names the type',
  hints.some(text => text.includes('不支持的 dsh-ui 组件类型') && text.includes('hologram')))
check('unclosed fence hint is explicit',
  hints.some(text => text.includes('未闭合')))
check('oversized fence hint is explicit',
  hints.some(text => text.includes('内容过长')))
check('bad fence does not break the rest of the same message',
  [...doc.querySelectorAll('.dshcn-msg-assistant')].some(node => (node.textContent ?? '').includes('这一行在坏围栏之后仍应正常渲染。')))

// Markdown 回归
check('ordinary markdown heading still renders', [...doc.querySelectorAll('.dshcn-md-h')].some(node => node.textContent === '普通 Markdown 回归'))
check('ordinary markdown table still renders', doc.querySelectorAll('.dshcn-md-table tbody tr').length === 1)
check('ordinary markdown link still renders', doc.querySelector('.dshcn-md a[href="https://example.com"]') !== null)
check('ordinary markdown image still renders', doc.querySelector('.dshcn-md img') !== null)
check('ordinary js fence stays a code block',
  doc.querySelectorAll('pre.dshcn-md-pre[data-lang="js"]').length === 1
  && (doc.querySelector('pre.dshcn-md-pre[data-lang="js"] code')?.textContent ?? '').includes('const ok = true'))
check('non-dsh-ui fences never become components',
  doc.querySelectorAll('.dshui-block .dshui-badge').length >= 1
  && ![...doc.querySelectorAll('pre.dshcn-md-pre[data-lang="js"]')].some(node => node.closest('.dshui-block') !== null))

check('no uncaught client errors during dsh-ui rendering',
  !errors.some(text => /TypeError|ReferenceError|is not a function|Cannot read/.test(text)), errors.slice(0, 3).join(' | '))

if (outHtml !== undefined) {
  const styles = [...doc.querySelectorAll('style')].map(node => node.textContent).join('\n')
  writeFileSync(outHtml, `<!doctype html><html lang="zh"><head><meta charset="utf-8"><style>${styles}</style><style>body{margin:0;background:#f5f6f8}.dshcn-panel{position:relative!important;left:0!important;top:0!important;width:420px!important;height:auto!important;max-height:none!important}</style></head><body>${doc.querySelector('.dshcn-panel')?.outerHTML ?? ''}</body></html>`)
  console.log(`wrote ${outHtml}`)
}

window.close()
const failed = results.filter(result => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length === 0 ? 0 : 1)
