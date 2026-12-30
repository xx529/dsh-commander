#!/usr/bin/env node
/**
 * 用真实 lib/client.js + 真实 STYLES 在 jsdom 中渲染当前 dsh-commander 看板（只读原型）。
 * 产出：真实组件快照 HTML（后续在 Chrome 中截图 / 注入设计稿 DOM）。
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const REPO = '/Users/lzx/Documents/GitHub/dsh-commander'
export const MODULES = '/tmp/dshc-harness-modules/node_modules'
const req = createRequire(resolve(MODULES, 'harness-anchor.cjs'))
const { JSDOM } = req('jsdom')

const { fallbackTranslate, createTranslate } = await import(REPO + '/packages/dsh-commander/src/client/locales.ts')
const { STYLES } = await import(REPO + '/packages/dsh-commander/src/client/styles.ts')
const { WINDOW_STYLES } = await import(REPO + '/packages/dsh-commander/src/client/window-styles.ts')

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost/', pretendToBeVisual: true,
})
const { window } = dom
globalThis.window = window
globalThis.document = window.document
try { globalThis.navigator = window.navigator } catch { /* read-only */ }
for (const key of ['Node', 'Element', 'HTMLElement', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent', 'localStorage', 'ResizeObserver', 'IntersectionObserver']) {
  if (window[key] !== undefined) globalThis[key] = window[key]
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = req('react')
const { createRoot } = req('react-dom/client')
const { act } = React
const jsxRuntime = req('react/jsx-runtime')

let loaded = null
window.__ModuleLoader__ = { load(options) { loaded = options } }
// eslint-disable-next-line no-new-func
new Function('window', readFileSync(REPO + '/packages/dsh-commander/lib/client.js', 'utf8'))(window)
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

export async function renderBoard({ view, locale = 'zh', width = 1440, outDir = '/tmp/dshc-comment-design/out', name = 'board' }) {
  mkdirSync(outDir, { recursive: true })
  const t = createTranslate(locale)
  // 真实组件，真 store 形状的最小替身
  let state = view
  const listeners = new Set()
  let resolveDetail = () => {}
  const store = {
    getSnapshot: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    notify(next) { state = { ...state, ...next }; for (const listener of listeners) listener() },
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
    getTaskDetail: async taskId => ({ ok: true, data: { task: view.tasks.find(row => row.id === taskId) ?? { id: taskId }, acceptance: [], timeline: [], sessions: [], comments: view.details?.[taskId]?.comments ?? [] } }),
    commentTask: async (taskId, text) => ({ ok: true, data: { ok: true, taskId, commentId: 'cmt_new', notified: true, duplicate: false } }),
    clearNotice() {}, setEntryPosition() {}, saveEntryPos: async () => {},
    markBoardTaskRead: async () => ({ ok: true, data: { boardRead: {}, rev: 1 } }),
    onEvent(listener) { return () => {} },
    loadArchive: async () => ({ ok: true, data: { tasks: view.archiveTasks ?? [], nextCursor: null, total: (view.archiveTasks ?? []).length, summary: { archivedCount: (view.archiveTasks ?? []).length, cancelledCount: 0, last30dCount: (view.archiveTasks ?? []).length }, months: [], rev: 1 } }),
    continueTask: async () => ({ ok: true, data: {} }),
    setDependencyUnlock: async () => ({ ok: true, data: {} }),
    setTaskDependencies: async () => ({ ok: true, data: {} }),
    rotateCommander: async () => ({ ok: true, data: {} }),
  }
  const rootContainer = document.createElement('div')
  document.body.appendChild(rootContainer)
  const root = createRoot(rootContainer)
  await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t, closeBoard: () => {}, openSession: () => {}, showConversation: () => {}, previewSession: () => false })) })
  await act(async () => {})
  return {
    window, document, root, rootContainer, store, t, act, React,
    getState: () => state,
    setState(next) { state = next; for (const listener of listeners) listener() },
    html() {
      const tokens = `${WINDOW_STYLES}\n${STYLES}\nhtml, body { margin: 0; height: 100%; }\nbody { background: var(--dsw-alias-bg-base); }\n#root { height: 100vh; }\n`
      return `<!doctype html><html lang="${locale === 'zh' ? 'zh-CN' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${tokens}</style></head><body><div id="root">${rootContainer.innerHTML}</div></body></html>`
    },
    async unmount() { await act(async () => { root.unmount() }); rootContainer.remove() },
  }
}

export { React, act, fallbackTranslate, STYLES, WINDOW_STYLES }
