#!/usr/bin/env node
/**
 * 注入消息预览标题（客户端桥）harness：
 * - 用真实 lib/client.js 注册 session-scoped 隐形座位；
 * - 用真实 React 19 + jsdom 挂载座位，喂一个含 commander 注入的 Chat 快照；
 * - 断言只改写指挥官来源的 turn-trigger 卡片，聊天重渲染后会自动补写，座位卸载后停止。
 *
 * Usage: node injection-titles.mjs [path-to-lib/client.js]
 * 需要 react / react-dom / jsdom（见 README.md 的可选依赖说明）。
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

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
    console.error(`[injection-titles] missing optional dependency "${name}": ${error.message}`)
    console.error('[injection-titles] install react/react-dom/jsdom and set DSH_COMMANDER_HARNESS_MODULES=<dir>, see README.md')
    process.exit(2)
  }
}

const { JSDOM } = load('jsdom')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true })
const { window } = dom
globalThis.window = window
globalThis.document = window.document
try { globalThis.navigator = window.navigator } catch { /* read-only in Node */ }
for (const key of ['Node', 'Element', 'HTMLElement', 'MutationObserver']) {
  if (window[key] !== undefined) globalThis[key] = window[key]
}
globalThis.requestAnimationFrame = window.requestAnimationFrame.bind(window)
globalThis.cancelAnimationFrame = window.cancelAnimationFrame.bind(window)
globalThis.IS_REACT_ACT_ENVIRONMENT = true

// 统计桥对标记属性的写入次数：这是「有没有做无变化的 DOM 写」的直接证据。
const titleAttrWrites = { count: 0 }
const originalSetAttribute = window.Element.prototype.setAttribute
window.Element.prototype.setAttribute = function setAttribute(name, value) {
  if (name === 'data-commander-injection-title') titleAttrWrites.count += 1
  return originalSetAttribute.call(this, name, value)
}
// 统计桥的全页扫描次数：内容不变的流式快照不应再触发扫描。
const titleScans = { count: 0 }
const originalQuerySelectorAll = window.Document.prototype.querySelectorAll
window.Document.prototype.querySelectorAll = function querySelectorAll(selector) {
  if (selector === '[data-chat-flow-kind="turn-trigger"]') titleScans.count += 1
  return originalQuerySelectorAll.call(this, selector)
}

const React = load('react')
const { createRoot } = load('react-dom/client')
const { act } = React

const results = []
function check(name, condition, detail) {
  results.push({ name, ok: Boolean(condition) })
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}

// ---- load the built client bundle ----------------------------------------
let loaded = null
window.__ModuleLoader__ = { load(options) { loaded = options } }
new Function('window', readFileSync(clientPath, 'utf8'))(window)
check('bundle registers module', loaded?.id === 'dsh-commander')

const jsxRuntime = load('react/jsx-runtime')
const moduleExports = loaded.factory(id => {
  if (id === 'react') return React
  if (id === 'react/jsx-runtime') return jsxRuntime
  if (id === '@deepseek-ai/dsh-client-ui-primitives') return { MarkdownText: ({ text }) => React.createElement('div', null, text) }
  throw new Error(`unexpected runtime require: ${id}`)
})

// ---- fake Cordis context -------------------------------------------------
const registrations = []
const ctx = {
  slots: {
    inject(name, register) {
      const disposer = register()
      return typeof disposer === 'function' ? disposer : () => {}
    },
    register(options, component) {
      registrations.push({ options, component })
      return () => {}
    },
  },
  effect(callback) {
    const dispose = callback()
    return typeof dispose === 'function' ? dispose : () => {}
  },
  get() { return undefined },
  locale: { register: () => () => {}, bind: () => key => key },
}
let applyError = null
try { moduleExports.apply(ctx) } catch (error) { applyError = error }
check('apply() does not throw', applyError === null, applyError?.message)

const seat = registrations.find(entry => entry.options.name === 'conversation.session.header.utilities')
check('injection title seat registered', seat?.options.id === 'commander-injection-title', String(seat?.options.id))

// ---- fake DSH turn-trigger cards ----------------------------------------
function makeCard(key) {
  const card = window.document.createElement('div')
  card.setAttribute('data-chat-flow-kind', 'turn-trigger')
  card.setAttribute('data-chat-node-key', key)
  const header = window.document.createElement('button')
  header.setAttribute('aria-expanded', 'false')
  const icon = window.document.createElement('span')
  icon.innerHTML = '<svg></svg>'
  const title = window.document.createElement('span')
  title.textContent = '收到执行请求'
  const time = window.document.createElement('time')
  header.append(icon, title, time)
  card.append(header)
  window.document.body.append(card)
  return { card, title }
}

const ours = makeCard('node-continue')
const oursTextNode = ours.title.firstChild
const reply = makeCard('node-reply')
const comment = makeCard('node-comment')
const other = makeCard('node-other')
const snapshot = {
  nodes: {
    values: () => [
      { key: 'node-continue', data: { source: { kind: 'commander-task-continue', previewTitle: '任务续派 · 优化登录重试' } } },
      { key: 'node-reply', data: { source: { kind: 'commander-session-reply', previewTitle: '任务回报 · 登录重试 · 第 1 轮' } } },
      { key: 'node-comment', data: { source: { kind: 'task-comment', previewTitle: '任务评论 · 联调' } } },
      { key: 'node-other', data: { source: { kind: 'diff-comment' } } },
      // 映射里已有、但卡片晚出现的节点：用来验证首帧补写不再依赖 rAF。
      { key: 'node-late', data: { source: { kind: 'commander-task-continue', previewTitle: '任务续派 · 晚出现的卡片' } } },
    ],
  },
}
const useChat = selector => selector(snapshot)

const container = window.document.createElement('div')
window.document.body.append(container)
let root = null
await act(async () => {
  root = createRoot(container)
  root.render(React.createElement(seat.component, { useChat }))
  await new Promise(resolve => window.requestAnimationFrame(() => resolve()))
})
await act(async () => { await new Promise(resolve => window.requestAnimationFrame(() => resolve())) })

check('commander task-continue card retitled', ours.title.textContent === '任务续派 · 优化登录重试', ours.title.textContent)
check('commander session-reply card retitled with round', reply.title.textContent === '任务回报 · 登录重试 · 第 1 轮', reply.title.textContent)
check('task-comment card retitled with comment preview (not DSH default)', comment.title.textContent === '任务评论 · 联调'
  && comment.title.textContent !== '收到执行请求', comment.title.textContent)
check('non-commander card untouched', other.title.textContent === '收到执行请求', other.title.textContent)
check('retitled card marked', ours.card.hasAttribute('data-commander-injection-title'))
check('retitle keeps the React-owned text node', ours.title.firstChild === oursTextNode)

// 发布/流式快照内容不变时不得重写 DOM。构造 10 个只有节点身份变化、标题映射不变的新快照：
// 旧实现每次 publish 都会重扫全页并给每张卡重写标记属性；新实现应保持 0 次额外写入。
const writesBeforeStreaming = titleAttrWrites.count
const scansBeforeStreaming = titleScans.count
for (let index = 0; index < 10; index += 1) {
  const sameTitles = {
    nodes: {
      values: () => [
        { key: 'node-continue', data: { source: { kind: 'commander-task-continue', previewTitle: '任务续派 · 优化登录重试' } } },
        { key: 'node-reply', data: { source: { kind: 'commander-session-reply', previewTitle: '任务回报 · 登录重试 · 第 1 轮' } } },
        { key: 'node-comment', data: { source: { kind: 'task-comment', previewTitle: '任务评论 · 联调' } } },
        { key: 'node-other', data: { source: { kind: 'diff-comment' } } },
        { key: 'node-late', data: { source: { kind: 'commander-task-continue', previewTitle: '任务续派 · 晚出现的卡片' } } },
        { key: 'node-streaming', data: { source: { kind: 'assistant-step' }, text: `chunk-${index}` } },
      ],
    },
  }
  await act(async () => {
    root.render(React.createElement(seat.component, { useChat: selector => selector(sameTitles) }))
  })
}
check('unchanged title map writes no attribute again', titleAttrWrites.count === writesBeforeStreaming, `writes=${titleAttrWrites.count - writesBeforeStreaming}`)
check('unchanged title map triggers no full-page scan', titleScans.count === scansBeforeStreaming, `scans=${titleScans.count - scansBeforeStreaming}`)

// 无关的聊天文本变化（流式输出/计时器）不得触发标题扫描与写入。
const stream = window.document.createElement('div')
const streamText = window.document.createTextNode('stream')
stream.append(streamText)
window.document.body.append(stream)
const writesBeforeUnrelated = titleAttrWrites.count
for (let index = 0; index < 60; index += 1) {
  streamText.nodeValue = `stream-${index}`
  await new Promise(resolve => setTimeout(resolve, 0))
}
check('unrelated chat mutations write no title attribute', titleAttrWrites.count === writesBeforeUnrelated, `writes=${titleAttrWrites.count - writesBeforeUnrelated}`)
check('unrelated chat mutations keep the title', ours.title.textContent === '任务续派 · 优化登录重试', ours.title.textContent)

// 聊天重渲染会把标题重置成 DSH 默认值；MutationObserver 桥应补写回来。
ours.title.textContent = '收到执行请求'
await act(async () => { await new Promise(resolve => window.requestAnimationFrame(() => resolve())) })
await act(async () => { await new Promise(resolve => window.requestAnimationFrame(() => resolve())) })
check('bridge restores title after a chat re-render', ours.title.textContent === '任务续派 · 优化登录重试', ours.title.textContent)

// 首帧回归：标题映射已发布、卡片晚于座位出现时，补写必须在 MutationObserver 的
// microtask 里同步完成，不能等 requestAnimationFrame（旧实现会等一帧，正是闪烁来源）。
const late = makeCard('node-late')
const realRaf = window.requestAnimationFrame
let rafUsed = false
window.requestAnimationFrame = () => { rafUsed = true; return 0 }
globalThis.requestAnimationFrame = window.requestAnimationFrame
await new Promise(resolve => setTimeout(resolve, 0))
check('late card retitled without requestAnimationFrame', late.title.textContent === '任务续派 · 晚出现的卡片', late.title.textContent)
check('late card bridge did not schedule a frame', rafUsed === false)
window.requestAnimationFrame = realRaf
globalThis.requestAnimationFrame = realRaf

act(() => { root.unmount() })
ours.title.textContent = '收到执行请求'
await act(async () => { await new Promise(resolve => window.requestAnimationFrame(() => resolve())) })
check('unmounted seat stops publishing', ours.title.textContent === '收到执行请求', ours.title.textContent)

const failed = results.filter(item => !item.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
dom.window.close()
process.exit(failed.length > 0 ? 1 : 0)
