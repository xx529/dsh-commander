#!/usr/bin/env node
/**
 * 工作区色轨 / header 着色改造的前后对照夹具（真实 lib/client.js + jsdom + 真实 CSS/token）。
 *
 * 生成两个 HTML：`five-states.html`（五状态各 1 张卡，3 个工作区混排）与
 * `compact.html`（紧凑密度，便于核对紧凑卡不回归）。同时输出 `cards.json`：
 * 每张卡的 innerText、关键元素 computed style（字号/内边距/圆角/行高）与几何矩形，
 * 用于「除轨道色与 header 淡底外，其余信息与排版未变」的前后对比。
 *
 * 用法：node board-workspace-tone-shot.mjs [lib/client.js] [out-dir]
 * 只读：不连 Host、不发请求；只写 out-dir。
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
  try { return req(name) } catch (error) {
    console.error(`[board-workspace-tone] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-workspace-tone] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
    process.exit(2)
  }
}

const { JSDOM } = load('jsdom')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const outDir = process.argv[3] ?? resolve(here, '../../artifacts/board-workspace-tone')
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

// 固定时间锚点：改动前/后两次生成的卡片文案（含相对时间）完全一致，便于逐字对比。
const FIXED_NOW = new Date('2026-12-27T15:00:00+08:00').getTime()
// 固定 Date.now：运行中卡的计时器（9:38:24 → 9:38:25）也冻结，前后两次生成逐字一致。
const RealDate = Date
class FrozenDate extends RealDate {
  constructor(...args) { if (args.length === 0) super(FIXED_NOW); else super(...args) }
  static now() { return FIXED_NOW }
}
globalThis.Date = FrozenDate
const now = FIXED_NOW
const REQ = 'Qwen 实时语音受控集成'
const SESSION = 'Qwen 取代 ASR 语义链改造'
const TAGS = [
  { text: 'Qwen转写即语义', tone: 'positive' },
  { text: '准入不靠置信度', tone: 'positive' },
  { text: '回复仍要三关', tone: 'neutral' },
  { text: '真实Qwen已闭环', tone: 'positive' },
  { text: '真机未验收', tone: 'risk' },
]
const tasks = [
  { id: 'ws_proposed', title: '拆分 Qwen 流式转写的灰度准入清单', status: 'proposed', workspaceId: 'ws_gateway', requirement: REQ, priority: 'normal', updatedAt: now - 3_600_000, round: 1, acceptanceCount: 0, primarySessionId: 'sess_gate', primarySessionTitle: '灰度准入清单梳理' },
  { id: 'ws_running', title: '修复语音链断句后状态未复位', status: 'running', workspaceId: 'ws_life', requirement: REQ, priority: 'high', updatedAt: now - 900_000, round: 3, acceptanceCount: 0, primarySessionId: 'sess_life', primarySessionTitle: SESSION, capability: { status: 'applied', enabledCount: 3, disabledCount: 2 }, runtime: { round: 3, startedAt: now - 762_000, elapsedMs: 762_000, steps: 34, sessionRunning: true, sessionLive: true, turnStateKnown: true } },
  { id: 'ws_blocked', title: '恢复 Qwen 流式转写断线重连', status: 'blocked', workspaceId: 'ws_cmd', requirement: REQ, priority: 'urgent', updatedAt: now - 2_700_000, round: 2, acceptanceCount: 0, primarySessionId: 'sess_cmd', primarySessionTitle: '流式转写断线重连', block: { code: 'delivery_failed', since: now - 172_800_000 }, capability: { status: 'applied', enabledCount: 2, disabledCount: 3 } },
  { id: 'ws_review', title: '按 Qwen 取代 ASR 口径改造实时语音语义链', status: 'review', workspaceId: 'ws_life', requirement: REQ, priority: 'high', updatedAt: now - 300_000, round: 2, acceptanceCount: 12, primarySessionId: 'sess_life', primarySessionTitle: SESSION, conclusionTags: TAGS, capability: { status: 'applied', enabledCount: 4, disabledCount: 1 } },
  { id: 'ws_done', title: '实现 companion-life-ui 千问实时语音受控集成', status: 'done', workspaceId: 'ws_life', requirement: REQ, priority: 'normal', updatedAt: now - 86_400_000, round: 10, acceptanceCount: 6, primarySessionId: 'sess_life', primarySessionTitle: SESSION, conclusionTags: TAGS.slice(0, 3) },
]
function makeView(taskRows) {
  return {
    rev: 1, connection: 'live',
    binding: { sessionId: 'sess_life', workspaceId: 'ws_life', workspacePath: '/tmp/life', model: { provider: 'deepseek', model: 'deepseek-flash' } },
    commanderStatus: 'bound', panel: 'present', counts: {},
    workspaces: [
      { id: 'ws_life', name: 'companion-life-ui', path: '/tmp/life', allowed: true, summary: '语音伴侣', policy: 'inherit' },
      { id: 'ws_cmd', name: 'dsh-commander', path: '/tmp/cmd', allowed: true, summary: '指挥官插件', policy: 'inherit' },
      { id: 'ws_gateway', name: 'voice-gateway', path: '/tmp/gateway', allowed: true, summary: '语音网关', policy: 'inherit' },
    ],
    tasks: taskRows, workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
    ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
  }
}
const listeners = new Set()
let view = makeView(tasks)
const store = {
  getSnapshot: () => view,
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
  notify(next) { view = { ...view, ...next }; for (const listener of listeners) listener() },
  start() {}, dispose() {}, refresh: async () => {},
  send: async () => ({ ok: true, messageId: 'req_1' }),
  sendInjection: async () => ({ ok: true, messageId: 'req_1' }),
  loadConfig: async () => {}, listSessions: async () => ({ ok: true, data: { sessions: [], truncated: false } }),
  bind: async () => ({ ok: true, data: {} }), saveConfig: async () => ({ ok: true, data: {} }),
  saveWorkspaces: async () => ({ ok: true, data: [] }), testJev: async () => ({ ok: true, data: { ok: true } }),
  patchBoardTask: async () => ({ ok: true, data: {} }), archiveTask: async () => ({ ok: true, data: {} }),
  cancelTask: async () => ({ ok: true, data: {} }), restoreTask: async () => ({ ok: true, data: {} }),
  acceptTask: async () => ({ ok: true, data: {} }), reworkTask: async () => ({ ok: true, data: {} }),
  repairTaskReply: async () => ({ ok: true, data: {} }),
  getTaskDetail: async taskId => ({ ok: true, data: { task: view.tasks.find(row => row.id === taskId) ?? { id: taskId }, acceptance: [], timeline: [], sessions: [] } }),
  clearNotice() {}, setEntryPosition() {}, saveEntryPos: async () => {},
}

const TOKENS = `${WINDOW_STYLES}\n${STYLES}\nhtml, body { margin: 0; height: 100%; }\nbody { background: var(--dsw-alias-bg-base); overflow: hidden; }\n#root { height: 100vh; }\n`
mkdirSync(outDir, { recursive: true })

const report = []
function snapshotHtml(title) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>${TOKENS}</style></head><body><div id="root">${rootContainer.innerHTML}</div></body></html>`
}
function collect(label) {
  const cards = [...rootContainer.querySelectorAll('.dshc-board-card')]
  report.push({
    label,
    cards: cards.map(card => ({
      id: card.dataset.taskId,
      status: card.dataset.status,
      density: card.dataset.density,
      tone: card.dataset.workspaceTone ?? null,
      chipTone: card.querySelector('.dshc-ws-chip')?.dataset.tone ?? null,
      chipText: card.querySelector('.dshc-ws-chip')?.textContent ?? null,
      titleText: card.querySelector('.dshc-board-card-title')?.textContent ?? null,
      text: (card.textContent ?? '').replace(/\s+/g, ' ').trim(),
      classes: [...card.querySelectorAll('*')].map(node => (typeof node.className === 'string' ? node.className : '')).filter(value => value !== '').join('|'),
      order: [...card.querySelectorAll(':scope > *')].map(node => (typeof node.className === 'string' ? node.className : node.tagName)).join('>'),
    })),
  })
}

let rootContainer = document.createElement('div')
document.body.appendChild(rootContainer)
let root = createRoot(rootContainer)
await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
await act(async () => {})
collect('detailed')
writeFileSync(resolve(outDir, 'five-states.html'), snapshotHtml('dsh-commander · workspace tone · five states'))
await act(async () => { root.unmount() })
rootContainer.remove()

// 紧凑密度：同一批任务，改全局密度为 compact。
view = { ...makeView(tasks) }
rootContainer = document.createElement('div')
document.body.appendChild(rootContainer)
root = createRoot(rootContainer)
await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
await act(async () => {})
const compactBtn = rootContainer.querySelector('.dshc-board-density-option[data-density="compact"]')
if (compactBtn !== null) { await act(async () => { compactBtn.click() }); await act(async () => {}) }
collect('compact-or-mixed')
writeFileSync(resolve(outDir, 'compact.html'), snapshotHtml('dsh-commander · workspace tone · compact'))
await act(async () => { root.unmount() })
rootContainer.remove()

writeFileSync(resolve(outDir, 'cards.json'), JSON.stringify({ clientPath, report }, null, 2) + '\n')
const tones = [...new Set(report.flatMap(entry => entry.cards.map(card => `${card.id}:${String(card.tone)}:${String(card.chipTone)}`)))]
console.log(JSON.stringify({ outDir, cards: report[0].cards.length, states: report[0].cards.map(c => c.status), tones }, null, 2))
process.exit(0)
