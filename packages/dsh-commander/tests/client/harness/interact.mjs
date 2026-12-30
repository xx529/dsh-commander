#!/usr/bin/env node
/**
 * Interactive client bundle harness: mounts the overlay entry in jsdom with a
 * fake store, then drives the real click → open → type → Enter → send → close
 * flow, and mounts the settings section to exercise config load + save wiring.
 * This is the M0-1/M0-2 client-side evidence that does not need live DSH.
 *
 * Usage: node interact.mjs [path-to-lib/client.js]
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { DICTIONARIES } from '../../../src/client/locales.ts'

/** Production zh translator (catches missing dictionary keys instead of echoing them). */
const zhT = key => DICTIONARIES.zh[key] ?? key
/** Any surviving raw i18n key literal in rendered text. */
const RAW_KEY_LITERAL = /\b(?:board|approval|system|badge)\.[a-z][a-zA-Z0-9.]*/
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

/** Resolve react/react-dom/jsdom from devDeps or DSH_COMMANDER_HARNESS_MODULES (see README.md). */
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
    console.error(`[interact] missing optional dependency "${name}": ${error.message}`)
    console.error('[interact] install react/react-dom/jsdom in a scratch dir and set DSH_COMMANDER_HARNESS_MODULES=<dir>, see README.md')
    process.exit(2)
  }
}

const { JSDOM } = load('jsdom')

// jsdom globals MUST exist before react-dom is loaded: its input-event support
// detection runs at module init, and a missing `document` silently selects the
// legacy attachEvent path (clicks still work, onChange never fires).
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
})
const { window } = dom
globalThis.window = window
globalThis.document = window.document
try { globalThis.navigator = window.navigator } catch { /* Node exposes a read-only navigator */ }
for (const key of ['Node', 'Element', 'HTMLElement', 'HTMLTextAreaElement', 'HTMLInputElement', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent']) {
  if (window[key] !== undefined) globalThis[key] = window[key]
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = load('react')
const { createRoot } = load('react-dom/client')
const { act } = React

// React 19's legacy input-event polyfill is unreachable in jsdom without the
// old-IE attachEvent/detachEvent pair; stub it so input events take the normal path.
if (typeof window.HTMLElement.prototype.attachEvent !== 'function') window.HTMLElement.prototype.attachEvent = () => {}
if (typeof window.HTMLElement.prototype.detachEvent !== 'function') window.HTMLElement.prototype.detachEvent = () => {}
window.document.attachEvent = () => {}
window.document.detachEvent = () => {}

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
check('bundle registers module', loaded?.id === 'dsh-commander')

const jsxRuntime = load('react/jsx-runtime')
const primitivesStub = {
  MarkdownText: ({ text }) => React.createElement('div', { className: 'markdown' }, text),
  // 官方 Modal 的替身：保留 open/onClose/title/description/footer/children
  // 与 Esc/遮罩两个关闭通路，供会话预览交互断言使用。
  Modal: function ModalStub({ open, onClose, title, description, footer, children, closeLabel }) {
    React.useEffect(() => {
      if (!open) return undefined
      const onKeyDown = (event) => { if (event.key === 'Escape') onClose?.() }
      window.addEventListener('keydown', onKeyDown, true)
      return () => { window.removeEventListener('keydown', onKeyDown, true) }
    }, [open, onClose])
    if (!open) return null
    return React.createElement('div', { 'data-preview-dialog': '' },
      React.createElement('div', { 'data-preview-backdrop': '', onClick: onClose }),
      React.createElement('button', { type: 'button', 'data-preview-close': '', 'aria-label': closeLabel, onClick: onClose }),
      title === undefined ? null : React.createElement('h2', null, title),
      description === undefined ? null : React.createElement('p', null, description),
      React.createElement('div', { 'data-preview-content': '' }, children),
      footer === undefined ? null : React.createElement('div', { 'data-preview-footer': '' }, footer))
  },
  Button: function ButtonStub({ children, onClick, ...rest }) {
    return React.createElement('button', { type: 'button', ...rest, onClick }, children)
  },
}
const moduleExports = loaded.factory(id => {
  if (id === 'react') return React
  if (id === 'react/jsx-runtime') return jsxRuntime
  if (id === '@deepseek-ai/dsh-client-ui-primitives') return primitivesStub
  throw new Error(`unexpected require: ${id}`)
})

// ---- fake context + fake store -------------------------------------------
const registrations = []
const effectDisposers = []
const selectedPanels = []
const openedSessions = []
/** 预览 retain/release 记录（source 必须是独立预览来源，不能是 mainView）。 */
const retainedSessions = []
const releasedSessions = []
/** Entry positions persisted by the fake store (free-drag test). */
const savedEntryPositions = []
const layout = { selectPanel(panelId) { selectedPanels.push(panelId) } }
const uiWorkspace = { openSession(sessionId) { openedSessions.push(sessionId) } }
const sessions = {
  retain(target, options) {
    retainedSessions.push({ target, source: options.source })
    return {
      sessionId: target,
      binding: {},
      release() { releasedSessions.push(target) },
    }
  },
}
const approvalAnswers = []
let sessionStatusMap = new Map()
const sessionStatusListeners = new Set()
const sessionStatusSource = {
  getSnapshot: () => sessionStatusMap,
  subscribe: (listener) => { sessionStatusListeners.add(listener); return () => { sessionStatusListeners.delete(listener) } },
}
function setSessionStatuses(map) {
  sessionStatusMap = map
  for (const listener of sessionStatusListeners) listener()
}
const uiSession = { sessionStatus: sessionStatusSource }
const ctx = {
  slots: {
    inject(name, register) { return register() },
    register(options, component) { registrations.push({ options, component }); return () => {} },
  },
  effect(callback) { const dispose = callback(); if (typeof dispose === 'function') effectDisposers.push(dispose); return dispose },
  get(name) {
    if (name === 'layout') return layout
    if (name === 'uiWorkspace') return uiWorkspace
    if (name === 'sessions') return sessions
    if (name === 'uiSession') return uiSession
    return undefined
  },
  layout,
  uiWorkspace,
  uiSession,
}
moduleExports.apply(ctx)
const overlay = registrations.find(entry => entry.options.name === 'shell.overlay')
const settings = registrations.find(entry => entry.options.name === 'settings.section')
const board = registrations.find(entry => entry.options.name === 'main')
const t = key => key

function baseView() {
  return {
    rev: 1,
    connection: 'live',
    binding: { sessionId: 'sess_1', workspaceId: 'ws_1', workspacePath: '/tmp/htdot', model: { provider: 'tokfans', model: 'deepseek-flash' } },
    commanderStatus: 'bound',
    panel: 'present',
    counts: {},
    workspaces: [{ id: 'ws_1', name: 'HtDot', path: '/tmp/htdot', allowed: true, summary: '电商后台', policy: 'inherit' }],
    tasks: [],
    pendingDispatch: null,
    messages: [
      { id: 'req_1', role: 'user', text: '给订单导出加个开关', at: 1_760_000_000_000, order: 1 },
      { id: 'asst_1_2', role: 'assistant', text: '收到，稍后开始。', at: 1_760_000_001_000, order: 2 },
    ],
    busy: false,
    lastTurnId: 2,
    lastEventAt: 1_760_000_001_000,
    ui: { theme: 'follow', entryPosition: 'br' },
    sending: false,
    notice: null,
    config: null,
    configLoaded: true,
  }
}

// 九轮任务：用户截图里「第 1…9 轮」把每个轮次 tab 挤成三行；这里给出足够多轮次供导航断言。
const multiRoundTask = {
  id: 'task_multi', title: '九轮任务', status: 'running', workspaceId: 'ws_1',
  priority: 'normal', round: 9, updatedAt: 10, primarySessionId: 'sess_1',
}
function multiRoundDetail() {
  return {
    task: multiRoundTask,
    acceptance: [],
    dispatches: Array.from({ length: 9 }, (_, index) => ({
      id: `dec_multi_${index + 1}`,
      outcome: 'confirmed',
      round: index + 1,
      createdAt: 1_760_000_000_000 + index * 60_000,
      finalTarget: { workspaceId: 'ws_1', mode: 'new' },
    })),
    timeline: Array.from({ length: 9 }, (_, index) => ({ at: 1_760_000_000_000 + index * 60_000, type: 'dispatch', actor: 'host', round: index + 1, text: `第 ${index + 1} 轮派发` })),
    sessions: Array.from({ length: 9 }, (_, index) => ({ sessionId: `sess_multi_${index + 1}`, workspaceId: 'ws_1', workspaceName: 'HtDot', sessionTitle: `第 ${index + 1} 轮会话`, status: 'idle', role: 'work', round: index + 1 })),
  }
}

function makeStore() {
  let view = baseView()
  const listeners = new Set()
  const sent = []
  const injections = []
  let bindResult = { ok: true, data: {} }
  let sessionsResult = {
    ok: true,
    data: {
      truncated: false,
      sessions: [
        { sessionId: 'sess_9', title: '订单导出旧会话', lastActiveAt: Date.now() - 2 * 60_000, contextPct: 62, model: 'deepseek-flash', createdAt: 1_760_000_000_000 },
        { sessionId: 'sess_10', title: '结算页会话', lastActiveAt: 1_759_900_000_000, contextPct: 35 },
        { sessionId: 'session-unnamed-4ac7fcd', title: '', lastActiveAt: 0, createdAt: 1_760_000_100_000 },
      ],
    },
  }
  const archiveQueries = []
  return {
    sent,
    injections,
    archiveQueries,
    getSessionsResult() { return sessionsResult },
    setSessionsResult(next) { sessionsResult = next },
    setBindResult(next) { bindResult = next },
    listSessions: async (workspaceId) => { sent.push({ listSessions: workspaceId }); return sessionsResult },
    getSnapshot: () => view,
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    notify(next) { view = { ...view, ...next }; for (const listener of listeners) listener() },
    start() {}, dispose() {}, refresh: async () => {},
    send: async (text) => { sent.push(text); return { ok: true, messageId: 'req_next' } },
    sendInjection: async (injection, text) => { injections.push(injection); sent.push(text); return { ok: true, messageId: 'req_next' } },
    saveConfig: async () => ({ ok: true, data: {} }),
    saveWorkspaces: async (rows) => { sent.push({ workspaces: rows.length }); return { ok: true, data: [] } },
    testJev: async (options) => {
      sent.push({ jevTest: options ?? {} })
      return { ok: true, data: { ok: true, latencyMs: 123, model: 'jev-latest' } }
    },
    patchBoardTask: async (taskId, patch) => {
      sent.push({ boardPatch: { taskId, patch } })
      return { ok: true, data: { task: { id: taskId, status: patch.field === 'status' ? patch.value : undefined } } }
    },
    archiveTask: async (taskId) => { sent.push({ archive: taskId }); return { ok: true, data: { id: taskId, status: 'archived' } } },
    cancelTask: async (taskId) => { sent.push({ cancel: taskId }); return { ok: true, data: { id: taskId, status: 'cancelled' } } },
    restoreTask: async (taskId) => { sent.push({ restore: taskId }); return { ok: true, data: { id: taskId, status: 'draft' } } },
    acceptTask: async (taskId) => { sent.push({ accept: taskId }); return { ok: true, data: { id: taskId, status: 'done' } } },
    reworkTask: async (taskId, comment) => { sent.push({ rework: taskId, comment }); return { ok: true, data: { id: taskId, status: 'running' } } },
    repairTaskReply: async (taskId) => { sent.push({ repairReply: taskId }); return { ok: true, data: { taskId, duplicate: false, sessionId: 'sess_repair' } } },
    loadArchive: async (query = {}) => {
      archiveQueries.push(query)
      const tasks = [
        { id: 'tr_1', title: '已归档任务', status: 'archived', workspaceId: 'ws_1', updatedAt: Date.now() - 86_400_000, round: 2 },
        { id: 'tr_2', title: '已取消任务', status: 'cancelled', workspaceId: 'ws_1', updatedAt: Date.now() - 2 * 86_400_000, round: 1 },
      ]
      return { ok: true, data: {
        tasks,
        nextCursor: null,
        total: tasks.length,
        summary: { archivedCount: 1, cancelledCount: 1, last30dCount: 2 },
        months: [{ key: new Date(tasks[0].updatedAt).toISOString().slice(0, 7), count: 2 }],
      } }
    },
    getTaskDetail: async (taskId) => (taskId === 'task_multi'
      ? { ok: true, data: multiRoundDetail() }
      : { ok: true, data: {
      task: { ...(view.tasks ?? []).find(row => row.id === taskId) ?? { id: taskId }, primarySessionId: 'sess_1', priority: 'normal' },
      acceptance: [{ id: 'acc_1', text: '导出按钮可见', state: 'evidence_present', evidence: '截图' }],
      reportSummary: { text: '本轮完成导出修复，测试通过；边界用例待补。平台 changelog 最新月份条目为 2026 年 10 月，无 11 月条目；在架模型仅 kimi-k3.1-pro、kimi-k3.1-pro-highspeed、kimi-k3 三个；HF moonshotai 20 个仓库最新 Kimi-K3.1-Pro（createdAt 11-02，lastModified 11-05）。', at: 2 },
      reportMaterials: [
        { id: 'mat_img', kind: 'image', title: '配置截图', path: '/tmp/shot.png', imageUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=', source: 'presented', state: 'ok', acceptanceIds: ['acc_1'], meta: { bytes: 1024 } },
        { id: 'mat_link', kind: 'link', title: '官方发布记录', url: 'https://docs.z.ai/release-notes', source: 'commander', state: 'unverified' },
        { id: 'mat_file', kind: 'file', title: '兼容性评估.pdf', path: '/tmp/report.pdf', source: 'presented', state: 'ok', meta: { bytes: 2048 }, previewUrl: 'data:application/json,' + encodeURIComponent(JSON.stringify({ ok: true, previewable: false, reason: 'binary', bytes: 2048, mime: 'application/pdf' })) },
        {
          id: 'mat_md', kind: 'file', title: 'README.md', path: '/tmp/README.md', source: 'presented', state: 'ok',
          meta: { bytes: 42, mime: 'text/markdown' },
          // 故意用绝对 URL：Desktop 页面是 dsh-app://app，Client 必须归一化为同源相对路径。
          previewUrl: 'http://127.0.0.1:54701/commander/tasks/task_hr/materials/mat_md/preview?sig=abc',
        },
        {
          id: 'mat_txt', kind: 'file', title: 'notes.txt', path: '/tmp/notes.txt', source: 'presented', state: 'ok',
          meta: { bytes: 30, mime: 'text/plain' },
          previewUrl: 'http://127.0.0.1:54701/commander/tasks/task_hr/materials/mat_txt/preview?sig=abc',
        },
        {
          id: 'mat_html', kind: 'file', title: 'index.html', path: '/tmp/index.html', source: 'presented', state: 'ok',
          meta: { bytes: 60, mime: 'text/html' },
          previewUrl: 'http://127.0.0.1:54701/commander/tasks/task_hr/materials/mat_html/preview?sig=abc',
          openFileUrl: '/commander/tasks/task_hr/materials/mat_html/open-file',
          openFileToken: 'good-token',
        },
        { id: 'mat_missing', kind: 'file', title: 'gone.md', path: '/tmp/gone.md', source: 'presented', state: 'missing' },
      ],
      capabilities: { status: 'applied', enabled: ['a'], disabled: [] },
      dispatch: { id: 'dec_1', outcome: 'confirmed', createdAt: 4, finalTarget: { workspaceId: 'ws_1', mode: 'new' }, candidates: [{}], userRequest: { text: '给订单导出加个开关', at: 3, source: 'chat' } },
      timeline: [
        { at: 1, type: 'created', actor: 'commander', text: '任务已创建（draft）' },
        { at: 5, type: 'user_edit', actor: 'user', text: '用户改板：title 已更新' },
        { at: 6, type: 'edit', actor: 'commander', text: '指挥官编辑任务', changes: [{ field: 'title', before: '旧标题', after: '新标题' }, { field: 'priority', before: 'normal', after: 'high' }] },
        { at: 7, type: 'set_dependencies', actor: 'commander', text: '指挥官更新依赖', deps: { added: ['dep_b'], removed: ['dep_a'] }, changes: [{ field: 'dependsOn', before: ['dep_a'], after: ['dep_b'] }] },
        { at: 8, type: 'block', actor: 'commander', reason: '等待外部确认', text: '指挥官标记受阻：等待外部确认' },
        { at: 9, type: 'recover', actor: 'commander', reason: '等待外部确认', text: '从受阻恢复为 running（原受阻原因：等待外部确认）' },
        { at: 10, type: 'dispatch', round: 1, text: '派发' },
        { at: 11, type: 'status', round: 1, text: '运行中' },
        { at: 12, type: 'report', actor: 'commander', round: 1, text: '整理报告：outcome=delivered，验收 1 条（证据不足 0），材料 7 项' },
      ],
      sessions: [{ sessionId: 'sess_1', workspaceId: 'ws_1', workspaceName: 'HtDot', sessionTitle: '订单导出改造', status: 'running', role: 'work', round: 1 }],
      boardEdits: [{ editId: 'edit_1', field: 'status', before: 'review', after: 'blocked', at: 5 }],
    } }),
    bind: async (request) => { sent.push({ bind: request }); return bindResult },
    loadConfig: async () => {},
    clearNotice() {},
    setEntryPosition() {},
    saveEntryPos: async (position) => {
      savedEntryPositions.push(position)
      // Mirror the real store: optimistic ui.entryPos drives the ball position.
      view = { ...view, ui: { ...view.ui, entryPos: position } }
      for (const listener of listeners) listener()
    },
  }
}

// ---- mount overlay into jsdom --------------------------------------------
const store = makeStore()
const container = document.getElementById('root')
const root = createRoot(container)

await act(async () => {
  root.render(React.createElement(overlay.component, { ...overlay.options.inject(), store, t }))
})

check('ball rendered', container.querySelector('.dshc-ball') !== null)
check('ball uses the single-signal entry markup (label, no status dot)',
  container.querySelector('.dshc-ball-label')?.textContent?.includes('panel.title') === true
    && container.querySelector('.dshc-ball-dot') === null,
  container.querySelector('.dshc-ball-label')?.textContent)
check('panel closed initially', container.querySelector('.dshc-panel') === null)
check('injected style present', container.querySelector('style')?.textContent?.includes('--dsw-alias-brand-primary') === true)
check('floating entry opts out of Electron window drag regions',
  container.querySelector('style')?.textContent?.includes('.dshc-ball, .dshc-panel { -webkit-app-region: no-drag') === true,
  'no-drag rule missing')

// Free drag: the ball is positioned by inline left/top (no fixed corner) and
// persists a normalized center after the pointer is released.
const ballNode = container.querySelector('.dshc-ball')
check('ball uses a free inline position (not a corner preset)',
  ballNode.getAttribute('data-position') === null && ballNode.style.left !== '' && ballNode.style.top !== '',
  JSON.stringify({ position: ballNode.getAttribute('data-position'), left: ballNode.style.left, top: ballNode.style.top }))
const pointerEvent = (type, x, y) => {
  const event = new window.Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, { clientX: x, clientY: y, pointerId: 1, button: 0, buttons: 1 })
  return event
}
const startLeft = Number.parseInt(ballNode.style.left, 10)
const startTop = Number.parseInt(ballNode.style.top, 10)
await act(async () => { ballNode.dispatchEvent(pointerEvent('pointerdown', 100, 100)) })
await act(async () => { ballNode.dispatchEvent(pointerEvent('pointermove', 160, 40)) })
await act(async () => { ballNode.dispatchEvent(pointerEvent('pointerup', 160, 40)) })
check('dragging the ball persists a normalized center position',
  savedEntryPositions.length === 1
    && typeof savedEntryPositions[0].x === 'number' && savedEntryPositions[0].x > 0 && savedEntryPositions[0].x < 1
    && typeof savedEntryPositions[0].y === 'number' && savedEntryPositions[0].y > 0 && savedEntryPositions[0].y < 1,
  JSON.stringify(savedEntryPositions))
check('dragged ball moved on screen',
  Number.parseInt(ballNode.style.left, 10) !== startLeft || Number.parseInt(ballNode.style.top, 10) !== startTop,
  JSON.stringify({ before: { startLeft, startTop }, after: { left: ballNode.style.left, top: ballNode.style.top } }))
check('dragging does not toggle the panel', container.querySelector('.dshc-panel') === null)
// A real browser still fires click after pointerup: the overlay must swallow that one.
await act(async () => { ballNode.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('click following a drag is swallowed', container.querySelector('.dshc-panel') === null)

// entryEnabled=false hides the whole overlay (per-profile setting, default on).
const hiddenStore = makeStore()
hiddenStore.notify({ ui: { theme: 'follow', entryPosition: 'br', entryEnabled: false } })
const hiddenContainer = document.createElement('div')
const hiddenRoot = createRoot(hiddenContainer)
await act(async () => {
  hiddenRoot.render(React.createElement(overlay.component, { ...overlay.options.inject(), store: hiddenStore, t }))
})
check('entry disabled hides the ball entirely', hiddenContainer.querySelector('.dshc-ball') === null)

await act(async () => {
  container.querySelector('.dshc-ball').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
})
const panel = container.querySelector('.dshc-panel')
check('click opens panel', panel !== null)
check('panel anchors to the ball with an inline position',
  panel !== null && panel.style.left !== '' && panel.style.top !== '' && panel.getAttribute('data-position') === null,
  JSON.stringify({ left: panel?.style.left, top: panel?.style.top }))
check('panel header title', panel?.querySelector('.dshc-panel-title')?.textContent === 'panel.title', panel?.querySelector('.dshc-panel-title')?.textContent)
const boardButton = panel?.querySelectorAll('.dshc-icon-button')[0]
check('panel board button enabled (layout available)', boardButton?.disabled === false)
await act(async () => { boardButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('panel board button switches main panel', selectedPanels.includes('commander-board'), JSON.stringify(selectedPanels))
check('transcript renders host messages', panel?.textContent?.includes('收到，稍后开始。') === true)
check('assistant reply renders through MarkdownText', panel?.querySelector('.dshc-bubble--markdown .markdown')?.textContent === '收到，稍后开始。', panel?.querySelector('.dshc-bubble--markdown')?.textContent)
check('user message stays plain text', panel?.querySelector('.dshc-msg[data-role="user"] .dshc-bubble--markdown') === null)
check('composer present', panel?.querySelector('textarea.dshc-input') !== null)

// M3: approval floating card reads uiSession.sessionStatus (same instance as official UI).
store.notify({
  tasks: [{ id: 'task_1', title: '导出任务', status: 'running', workspaceId: 'ws_1' }],
  workSessions: [{ sessionId: 'sess_1', taskId: 'task_1', title: '导出会话' }],
})
const approvalInstance = {
  kind: 'approval',
  key: 'approval:1',
  sessionId: 'sess_1',
  toolName: 'bash',
  reason: 'rm -rf build 需要确认',
  answerable: true,
  answer: async (outcome) => { approvalAnswers.push(outcome) },
}
await act(async () => { setSessionStatuses(new Map([['sess_1', { pendingInteraction: approvalInstance }]])) })
const ballBadge = container.querySelector('.dshc-ball-badge')
check('ball badge derives the approval count',
  ballBadge?.getAttribute('data-kind') === 'approval' && ballBadge?.textContent === '1',
  `${String(ballBadge?.getAttribute('data-kind'))}/${String(ballBadge?.textContent)}`)
check('C keeps the sheet closed and exposes a pending FAB', panel.querySelector('.dshc-sheet') === null && panel.querySelector('.dshc-pending-fab') !== null)
const fab = panel.querySelector('.dshc-pending-fab')
await act(async () => { fab.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
const approvalCard = panel.querySelector('.dshc-approval-card')
check('pending FAB opens the action sheet', panel.querySelector('.dshc-sheet') !== null && approvalCard !== null)
check('approval card is outside the transcript', panel.querySelector('.dshc-panel-body .dshc-approval-card') === null)
check('approval card drops the disabled always-allow button', findButton(approvalCard, 'approval.always') === undefined)
check('approval card marks UI-only handling', approvalCard?.textContent?.includes('approval.onlyUi') === true)
check('approval card shows task/session/tool',
  approvalCard?.textContent?.includes('导出任务') === true
  && approvalCard?.textContent?.includes('导出会话') === true
  && approvalCard?.textContent?.includes('bash') === true)
check('sheet footer keeps approvals out of commander context', panel.querySelector('.dshc-sheet-foot')?.textContent?.includes('panel.sheet.footer') === true)
await act(async () => { findButton(approvalCard, 'approval.allow').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('approval allow answers the official instance', approvalAnswers[0] === 'allowed-once', JSON.stringify(approvalAnswers))
check('answered approval card disappears', panel.querySelector('.dshc-approval-card') === null)

// A non-answerable request must not call answer(); the card is dropped silently.
await act(async () => {
  setSessionStatuses(new Map([['sess_1', { pendingInteraction: { ...approvalInstance, key: 'approval:2', answerable: false } }]]))
})
if (panel.querySelector('.dshc-sheet') === null) {
  const nextFab = panel.querySelector('.dshc-pending-fab')
  if (nextFab !== null) await act(async () => { nextFab.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
}
const guardCard = panel.querySelector('.dshc-approval-card')
check('non-answerable approval still renders', guardCard !== null)
const guardReject = findButton(guardCard, 'approval.reject')
check('non-answerable approval disables its actions', guardReject?.disabled === true)
await act(async () => { guardReject.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('non-answerable approval does not call answer()', approvalAnswers.length === 1, JSON.stringify(approvalAnswers))
check('non-answerable card waits for the request to end', panel.querySelector('.dshc-approval-card') !== null)
await act(async () => { setSessionStatuses(new Map()) })
await act(async () => {})
check('approval card disappears when the request ends', panel.querySelector('.dshc-approval-card') === null)

// ask_user_question: the panel answers through the same pending question instance
// (kind='question' in the uiSession projection), not a second answerer.
const questionAnswers = []
const questionInstance = {
  kind: 'question',
  key: 'question:sess_1:call_1',
  sessionId: 'sess_1',
  callId: 'call_1',
  questions: [{
    id: 'q1',
    question: '这一轮你想让我做什么？',
    options: [{ label: '派发新的调研任务' }, { label: '跟进 DSH 升级' }],
    multiSelect: false,
  }],
  answer: async (answer) => { questionAnswers.push(answer) },
}
await act(async () => { setSessionStatuses(new Map([['sess_1', { pendingInteraction: questionInstance }]])) })
await act(async () => {})
const questionCard = panel.querySelector('.dshc-question-card')
check('question card renders the pending ask_user_question', questionCard !== null,
  String(panel.querySelector('.dshc-sheet')?.textContent?.slice(0, 200)))
check('question card shows the question text', questionCard?.textContent?.includes('这一轮你想让我做什么？') === true)
check('question submit is disabled until answered',
  findButton(questionCard, 'question.submit')?.disabled === true)
const firstOption = questionCard.querySelectorAll('.dshc-question-option')[0]
await act(async () => { firstOption.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('clicking an option selects it', firstOption.getAttribute('data-selected') === 'true')
await act(async () => { findButton(questionCard, 'question.submit').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('submit answers through the official pending question instance',
  questionAnswers.length === 1
    && questionAnswers[0].answers[0].id === 'q1'
    && questionAnswers[0].answers[0].selected[0] === '派发新的调研任务',
  JSON.stringify(questionAnswers))
await act(async () => { setSessionStatuses(new Map()) })
await act(async () => {})
check('question card disappears when the request ends', panel.querySelector('.dshc-question-card') === null)

// C: status bar opens the binding/task/connection popover; no cards in chat.
const statusBar = panel.querySelector('.dshc-statusbar')
check('status bar renders binding and task context', statusBar?.textContent?.includes('panel.title') === false && statusBar?.textContent?.includes('sess_1') === true)
await act(async () => { statusBar.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('status bar opens the command status popover', panel.querySelector('.dshc-status-pop') !== null)
check('status popover exposes binding + connection', panel.querySelector('.dshc-status-pop')?.textContent?.includes('panel.binding.workspace') === true && panel.querySelector('.dshc-status-pop')?.textContent?.includes('conn.live') === true)
check('transcript has no action cards', panel.querySelectorAll('.dshc-panel-body .dshc-card-dispatch, .dshc-panel-body .dshc-approval-card').length === 0)
await act(async () => { panel.querySelector('.dshc-status-scrim').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('status popover closes via its scrim', panel.querySelector('.dshc-status-pop') === null)

const textarea = panel.querySelector('textarea.dshc-input')
function findButton(root, label) {
  return [...root.querySelectorAll('button')].find(button => button.textContent === label)
}

function setSelectValue(node, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set
  setter.call(node, value)
  node.dispatchEvent(new window.Event('change', { bubbles: true }))
}

function setTextareaValue(node, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
  setter.call(node, value)
  node.dispatchEvent(new window.Event('input', { bubbles: true }))
}

function setNumberValue(node, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  setter.call(node, String(value))
  node.dispatchEvent(new window.Event('input', { bubbles: true }))
}

await act(async () => { setTextareaValue(textarea, '你好指挥官') })
const sendButton = [...panel.querySelectorAll('button')].find(button => button.textContent === 'panel.send')
check('send button enabled after typing', sendButton !== undefined && !sendButton.disabled)

await act(async () => { sendButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('click send posts text', store.sent[0] === '你好指挥官', JSON.stringify(store.sent))
check('composer cleared after send', panel.querySelector('textarea.dshc-input').value === '')

await act(async () => { setTextareaValue(textarea, 'Enter 发送') })
await act(async () => {
  textarea.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
})
check('Enter sends message', store.sent[1] === 'Enter 发送', JSON.stringify(store.sent))

await act(async () => { setTextareaValue(textarea, '换行不进消息') })
await act(async () => {
  textarea.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }))
})
check('Shift+Enter does not send', store.sent.length === 2, String(store.sent.length))

const before = store.sent.length
await act(async () => { store.notify({ messages: [...baseView().messages, { id: 'asst_2_5', role: 'assistant', text: '补充一条回复', at: 1_760_000_002_000, order: 3 }] }) })
check('viewport picks up new assistant message', container.textContent.includes('补充一条回复'), `sent=${before}`)

await act(async () => {
  store.notify({
    messages: [
      ...baseView().messages,
      {
        id: 'decision_msg',
        role: 'user',
        text: '[dispatch-confirm] 采用建议\ndecisionId=dec_record\ntaskId=task_record\ntarget=workspaceId:ws_1;mode:new',
        at: 1_760_000_003_000,
        order: 4,
      },
    ],
  })
})
const decision = container.querySelector('.dshc-decision')
check('dispatch protocol messages render as a collapsed decision record',
  decision !== null && decision.hasAttribute('open') === false && decision.textContent.includes('decision.title') === true)
check('raw protocol text stays out of plain user bubbles',
  [...container.querySelectorAll('.dshc-msg[data-role="user"] .dshc-bubble')].every(bubble => !bubble.textContent.includes('decisionId=')))
await act(async () => {
  window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
})
check('Escape closes panel', container.querySelector('.dshc-panel') === null)

// ---- M1 dispatch confirmation card --------------------------------------
// The composer tests above already recorded two sends; card messages append.
const sentBeforeDispatch = store.sent.length
function pendingDecision(overrides = {}) {
  return {
    decisionId: 'dec_1',
    taskId: 'task_1',
    taskTitle: '给订单导出加开关',
    recommendation: { workspaceId: 'ws_1', mode: 'new' },
    candidates: [
      { workspaceId: 'ws_1', workspaceName: 'HtDot', mode: 'new', pWorkspace: 0.62, pSession: 0.71, score: 0.44 },
      { workspaceId: 'ws_1', mode: 'attach', sessionId: 'sess_9', sessionTitle: '订单导出旧会话', pWorkspace: 0.31 },
    ],
    scores: { pWorkspace: 0.62, pSession: 0.71, pMax: 0.62, concentration: 0.43 },
    reason: 'user_confirm_required',
    createdAt: Date.now(),
    expiresAt: Date.now() + 30 * 60 * 1000,
    ...overrides,
  }
}

await act(async () => { store.notify({ pendingDispatch: pendingDecision() }) })
check('new pending decision auto-opens panel', container.querySelector('.dshc-panel') !== null)
let card = container.querySelector('.dshc-card-dispatch')
check('confirm card renders', card !== null)
check('card shows task title', card?.textContent?.includes('给订单导出加开关') === true)
check('card shows recommendation workspace + pMax', card?.textContent?.includes('HtDot') === true && card?.textContent?.includes('62%') === true)
check('card shows candidate rows (<=3)', card?.querySelectorAll('.dshc-candidate').length === 2, String(card?.querySelectorAll('.dshc-candidate').length))
check('sheet card folds candidates behind a closed disclosure',
  card?.querySelector('.dshc-candidates-details') !== null
    && card?.querySelector('.dshc-candidates-details')?.hasAttribute('open') === false)
check('card shows every-dispatch-needs-confirmation tag', card?.textContent?.includes('dispatch.onlyConfirm') === true)
check('card shows reason line', card?.textContent?.includes('dispatch.reason.userConfirm') === true)

await act(async () => { findButton(card, 'dispatch.adopt').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
const adoptText = store.sent[sentBeforeDispatch]
check('adopt sends the contract message', typeof adoptText === 'string'
  && adoptText.startsWith('[dispatch-confirm] 采用建议')
  && adoptText.includes('decisionId=dec_1')
  && adoptText.includes('target=workspaceId:ws_1;mode:new'), JSON.stringify(adoptText))
check('confirm card closes immediately after adopt', container.querySelector('.dshc-card-dispatch') === null)
check('adopt uses the dispatch-confirm injection channel', store.injections.at(-1) === 'dispatch-confirm', JSON.stringify(store.injections))
check('sent status line reports waiting for the commander',
  container.querySelector('.dshc-dispatch-sent')?.textContent?.includes('dispatch.waiting') === true,
  String(container.querySelector('.dshc-dispatch-sent')?.textContent))

await act(async () => {
  store.notify({
    pendingDispatch: null,
    tasks: [{ id: 'task_1', title: '导出开关', status: 'queued', workspaceId: 'ws_1', updatedAt: 2 }],
    counts: { queued: 1 },
  })
})
check('card stays closed after pendingDispatch=null', container.querySelector('.dshc-card-dispatch') === null)
check('status bar reflects the updated task', container.querySelector('.dshc-statusbar')?.textContent?.includes('task.status.queued') === true)
check('task summary strip shows queued chip', container.textContent.includes('task.status.queued') === true)

await act(async () => { store.notify({ pendingDispatch: pendingDecision({ decisionId: 'dec_2' }) }) })
card = container.querySelector('.dshc-card-dispatch')
await act(async () => { findButton(card, 'dispatch.custom').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('custom picker expands', card.querySelectorAll('.dshc-dispatch-custom select').length >= 1)
await act(async () => { findButton(card, 'dispatch.custom.confirm').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
const customText = store.sent[sentBeforeDispatch + 1]
check('custom sends the contract message', typeof customText === 'string'
  && customText.startsWith('[dispatch-confirm] 自定义')
  && customText.includes('decisionId=dec_2')
  && customText.includes('target=workspaceId:ws_1;mode:new'), JSON.stringify(customText))
check('custom uses the dispatch-confirm injection channel', store.injections.at(-1) === 'dispatch-confirm', JSON.stringify(store.injections))

await act(async () => { store.notify({ pendingDispatch: pendingDecision({ decisionId: 'dec_3' }) }) })
card = container.querySelector('.dshc-card-dispatch')
await act(async () => { findButton(card, 'dispatch.cancel').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
const cancelText = store.sent[sentBeforeDispatch + 2]
check('cancel sends the contract message', typeof cancelText === 'string'
  && cancelText.startsWith('[dispatch-confirm] 取消')
  && cancelText.includes('decisionId=dec_3')
  && cancelText.includes('target=') === false, JSON.stringify(cancelText))
check('cancel uses the dispatch-confirm injection channel', store.injections.at(-1) === 'dispatch-confirm', JSON.stringify(store.injections))

await act(async () => {
  store.notify({ pendingDispatch: pendingDecision({ decisionId: 'dec_4', expiresAt: Date.now() - 1_000 }) })
})
card = container.querySelector('.dshc-card-dispatch')
check('expired card greys out and asks for a new dispatch', card?.textContent?.includes('dispatch.expired') === true)
check('expired card hides actions', findButton(card, 'dispatch.adopt') === undefined)

// ---- M1R: custom attach picker ------------------------------------------
store.setSessionsResult({
  ok: true,
  data: { ...store.getSessionsResult().data, truncated: true },
})
await act(async () => { store.notify({ pendingDispatch: pendingDecision({ decisionId: 'dec_5' }) }) })
card = container.querySelector('.dshc-card-dispatch')
await act(async () => { findButton(card, 'dispatch.custom').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
const customBlock = () => card.querySelector('.dshc-dispatch-custom')
const modeSelect = customBlock().querySelectorAll('select')[1]
check('custom picker offers new and attach modes',
  [...modeSelect.options].map(option => option.value).join(',') === 'new,attach',
  [...modeSelect.options].map(option => option.value).join(','))

await act(async () => { setSelectValue(customBlock().querySelectorAll('select')[1], 'attach') })
await act(async () => {})
check('attach mode requests the workspace session list',
  store.sent.some(entry => entry !== null && typeof entry === 'object' && entry.listSessions === 'ws_1'))
check('attach picker lists the returned sessions', customBlock().querySelectorAll('.dshc-session-row').length === 3,
  String(customBlock().querySelectorAll('.dshc-session-row').length))
check('attach picker shows title and context level',
  customBlock().textContent.includes('订单导出旧会话') && customBlock().textContent.includes('62'))
check('attach picker labels an unnamed session', customBlock().textContent.includes('settings.binding.unnamedSession'))
check('attach picker shows the limit-20 truncated hint',
  customBlock().textContent.includes('sessions.truncatedLimit20') === true)
check('attach confirm disabled until a session is picked',
  findButton(customBlock(), 'dispatch.custom.confirm').disabled === true)

await act(async () => { customBlock().querySelectorAll('.dshc-session-row')[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('attach confirm enabled after picking a session',
  findButton(customBlock(), 'dispatch.custom.confirm').disabled === false)
await act(async () => { findButton(customBlock(), 'dispatch.custom.confirm').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
const attachText = [...store.sent].reverse().find(entry => typeof entry === 'string')
check('attach custom sends the M1R contract message', typeof attachText === 'string'
  && attachText.startsWith('[dispatch-confirm] 自定义')
  && attachText.includes('decisionId=dec_5')
  && attachText.includes('target=workspaceId:ws_1;mode:attach;sessionId:sess_9'), JSON.stringify(attachText))

// Host route absent → degrade to new-session only.
store.setSessionsResult({ ok: false, failure: { ok: false, code: 'not_found', message: 'no route' } })
await act(async () => { store.notify({ pendingDispatch: pendingDecision({ decisionId: 'dec_6' }) }) })
card = container.querySelector('.dshc-card-dispatch')
await act(async () => { findButton(card, 'dispatch.custom').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => { setSelectValue(card.querySelectorAll('.dshc-dispatch-custom select')[1], 'attach') })
await act(async () => {})
check('attach degrades when the Host session route is missing',
  card.textContent.includes('dispatch.custom.session.unavailable') === true)
check('attach confirm stays disabled without a session list',
  findButton(card.querySelector('.dshc-dispatch-custom'), 'dispatch.custom.confirm').disabled === true)

// ---- mount settings section ---------------------------------------------
const settingsStore = makeStore()
let loadConfigCalls = 0
settingsStore.loadConfig = async () => { loadConfigCalls += 1 }
const settingsContainer = document.createElement('div')
const settingsRoot = createRoot(settingsContainer)
let settingsError = null
try {
  await act(async () => {
    settingsRoot.render(React.createElement(settings.component, { store: settingsStore, t }))
  })
} catch (error) {
  settingsError = error
}
check('settings mounts without throwing', settingsError === null, settingsError?.message)
check('settings reads config on mount', loadConfigCalls === 1, String(loadConfigCalls))
const settingsTab = id => settingsContainer.querySelector(`.dshc-settings-tab[data-module="${id}"]`)
const clickSettingsTab = async id => { await act(async () => { settingsTab(id).dispatchEvent(new window.MouseEvent('click', { bubbles: true })) }) }
const settingsSave = () => settingsContainer.querySelector('.dshc-savebar button[data-variant="primary"]')
check('settings renders five top tabs', settingsContainer.querySelectorAll('.dshc-settings-tab').length === 5)
check('settings default tab is commander', settingsTab('commander')?.getAttribute('aria-selected') === 'true')
check('commander tab renders summary + binding + dependency-default + truncation cards (no acceptance card)',
  settingsContainer.querySelectorAll('.dshc-settings-panel section.dshc-card').length === 4,
  String(settingsContainer.querySelectorAll('.dshc-settings-panel section.dshc-card').length))
check('commander tab has no model surface',
  !settingsContainer.textContent.includes('settings.model')
  && !settingsContainer.textContent.includes('reasoningEffort')
  && !settingsContainer.textContent.includes('agentPreset'))
check('settings shows bound session id', settingsContainer.textContent.includes('sess_1') === true)
check('binding summary uses workspace/session/rotation',
  settingsContainer.textContent.includes('settings.binding.summary.workspace')
  && settingsContainer.textContent.includes('settings.binding.summary.session')
  && settingsContainer.textContent.includes('settings.binding.summary.rotation'))
check('settings save bar is always rendered', settingsSave() !== null)

// Appearance: three cards in the v4 tab, old entry toggle still drives UI config.
await clickSettingsTab('appearance')
check('appearance tab renders three cards', settingsContainer.querySelectorAll('.dshc-settings-panel section.dshc-card').length === 3)
const appearanceCard = [...settingsContainer.querySelectorAll('.dshc-settings-panel section.dshc-card')]
  .find(card => card.textContent.includes('settings.appearance.card.theme'))
const entryToggle = appearanceCard?.querySelector('[role="switch"]')
check('settings appearance has the floating-entry toggle', entryToggle !== undefined)
check('settings appearance toggle defaults to on (config default)', entryToggle?.getAttribute('aria-checked') === 'true')
check('settings appearance no longer offers the corner select',
  !settingsContainer.textContent.includes('settings.appearance.position.br'))
check('settings appearance explains drag-to-move', settingsContainer.textContent.includes('settings.appearance.positionHint') === true)
const configPatches = []
settingsStore.saveConfig = async (patch) => { configPatches.push(patch); return { ok: true, data: {} } }
await act(async () => { entryToggle?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => { settingsSave()?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('appearance save sends entryEnabled=false', configPatches.some(patch => patch?.ui?.entryEnabled === false), JSON.stringify(configPatches))

// Workspace: compact rows keep the permission select; save bar posts the list.
await clickSettingsTab('workspace')
check('settings shows workspace row', settingsContainer.textContent.includes('HtDot') === true)
const workspaceCard = [...settingsContainer.querySelectorAll('.dshc-settings-panel section.dshc-card')]
  .find(card => card.textContent.includes('settings.group.workspace'))
const permissionSelect = workspaceCard?.querySelector('[data-role="workspace-permission"]')
check('settings workspace exposes the permission mode select', permissionSelect !== undefined)
check('settings permission control sits inside the workspaces card', workspaceCard?.contains(permissionSelect) === true)
check('settings permission select defaults to unset (host default)', permissionSelect?.value === '')
check('settings permission select offers all three DSH presets',
  [...(permissionSelect?.querySelectorAll('option') ?? [])].map(option => option.value).join(',') === ',read-only,workspace-write,danger-full-access',
  [...(permissionSelect?.querySelectorAll('option') ?? [])].map(option => option.value).join(','))
await act(async () => { setSelectValue(permissionSelect, 'read-only') })
await act(async () => { settingsSave()?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
const workspaceSave = settingsStore.sent.filter(entry => entry !== null && typeof entry === 'object' && 'workspaces' in entry).at(-1)
check('settings save posts full workspace list', workspaceSave?.workspaces === 1, JSON.stringify(workspaceSave))

// Dispatch: timeout stays one field per row; save bar posts Jev.
await clickSettingsTab('dispatch')
check('settings notes confirmation-only dispatch', settingsContainer.textContent.includes('settings.jev.note') === true)
const timeoutLabel = [...settingsContainer.querySelectorAll('.dshc-field-stack label.dshc-field')]
  .find(label => label.textContent.includes('settings.jev.confirmTimeout'))
const timeoutInput = timeoutLabel?.querySelector('input[type="number"]')
check('settings exposes dispatch confirmation timeout (minutes)', timeoutInput !== undefined)
check('settings dispatch timeout defaults to 30', timeoutInput?.value === '30', timeoutInput?.value)
check('dispatch timeout stack is single-column',
  settingsContainer.querySelector('.dshc-field-stack')?.children.length === 2
  && [...settingsContainer.querySelector('.dshc-field-stack').children].every(node => node.classList.contains('dshc-field')))
if (timeoutInput !== undefined) await act(async () => { setNumberValue(timeoutInput, 1) })
await act(async () => { settingsSave()?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('dispatch settings save sends confirmTimeoutMinutes=1',
  configPatches.some(patch => patch?.jev?.confirmTimeoutMinutes === 1), JSON.stringify(configPatches))
const autoRow = [...settingsContainer.querySelectorAll('.dshc-toggle-row')]
  .find(row => row.textContent.includes('settings.jev.autoTitle'))
const autoSwitch = autoRow?.querySelector('[role="switch"]')
check('settings renders autoDispatch switch (default off)', autoSwitch?.getAttribute('aria-checked') === 'false')
await act(async () => { autoSwitch?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('settings autoDispatch toggles on', autoSwitch?.getAttribute('aria-checked') === 'true')
check('settings apiKeyEnv defaults to TYPESAFE_API_KEY', [...settingsContainer.querySelectorAll('input')].some(input => input.value === 'TYPESAFE_API_KEY'))
check('settings shows both stage thresholds', settingsContainer.textContent.includes('settings.jev.workspaceThreshold') === true && settingsContainer.textContent.includes('settings.jev.sessionThreshold') === true)
const testJevButton = findButton(settingsContainer, 'jev.test')
check('settings test-connection button exists', testJevButton !== undefined)
await act(async () => { testJevButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('test connection calls POST /commander/jev/test', settingsStore.sent.some(entry => entry !== null && typeof entry === 'object' && 'jevTest' in entry))
check('test connection renders latency result', settingsContainer.textContent.includes('jev.test.ok') && settingsContainer.textContent.includes('123ms'), settingsContainer.querySelector('.dshc-test-result')?.textContent)

// task-64: binding picker — open → load → select → confirm (POST /commander/binding).
// The picker highlights `state.binding.sessionId`; align the fake binding with the list.
await clickSettingsTab('commander')
await act(async () => {
  settingsStore.notify({ binding: { ...baseView().binding, sessionId: 'sess_9', workspaceId: 'ws_1' } })
})
await act(async () => {})
const selectButton = findButton(settingsContainer, 'settings.binding.select')
check('binding picker button exists and is wired', selectButton !== undefined && selectButton.getAttribute('aria-expanded') === 'false')
await act(async () => { selectButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('binding picker requests sessions for the selected workspace',
  settingsStore.sent.some(entry => entry !== null && typeof entry === 'object' && entry.listSessions === 'ws_1'))
const bindingPicker = () => settingsContainer.querySelector('.dshc-binding-picker')
check('binding picker lists sessions', bindingPicker()?.querySelectorAll('.dshc-session-row').length === 3,
  String(bindingPicker()?.querySelectorAll('.dshc-session-row').length))
const bindingRows = [...bindingPicker().querySelectorAll('.dshc-session-row')]
check('binding picker hides the truncated hint when not truncated', bindingPicker().textContent.includes('sessions.truncatedLimit20') === false)
check('binding row shows the session title', bindingRows[0]?.textContent?.includes('订单导出旧会话') === true)
check('binding row keeps a short id suffix', bindingRows[0]?.textContent?.includes('…') === true)
check('binding row shows relative activity + context + created time',
  bindingRows[0]?.textContent?.includes('2 time.minutesAgo') === true
  && bindingRows[0].textContent.includes('dispatch.custom.session.context 62%')
  && bindingRows[0].textContent.includes('settings.binding.createdAt'))
check('unnamed session row falls back to the labelled title',
  bindingRows[2]?.textContent?.includes('settings.binding.unnamedSession') === true
  && bindingRows[2].textContent.includes('settings.binding.unknownTime')
  && bindingRows[2].textContent.includes('…4ac7fcd'),
  bindingRows[2]?.textContent)
check('binding picker highlights the currently bound session',
  bindingPicker()?.querySelector('.dshc-session-row[data-bound="true"]')?.textContent?.includes('订单导出旧会话') === true
  && bindingPicker().querySelector('.dshc-session-row[data-bound="true"]')?.textContent?.includes('settings.binding.selectBound') === true)
check('binding confirm disabled before selecting a session',
  findButton(bindingPicker(), 'settings.binding.selectConfirm')?.disabled === true)
await act(async () => { bindingPicker().querySelectorAll('.dshc-session-row')[1].dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('binding confirm enabled after selecting a session',
  findButton(bindingPicker(), 'settings.binding.selectConfirm')?.disabled === false)
await act(async () => { findButton(bindingPicker(), 'settings.binding.selectConfirm').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
const bindRequest = settingsStore.sent.filter(entry => entry !== null && typeof entry === 'object' && entry.bind).at(-1)
check('binding confirm posts mode=select with workspaceId+sessionId',
  bindRequest?.bind?.mode === 'select' && bindRequest?.bind?.workspaceId === 'ws_1' && bindRequest?.bind?.sessionId === 'sess_10',
  JSON.stringify(bindRequest))
check('binding picker closes after success', bindingPicker() === null)
check('binding picker reports success', settingsContainer.textContent.includes('settings.save.ok'))

// Failure copy maps the Host code but keeps it visible.
settingsStore.setBindResult({ ok: false, failure: { ok: false, code: 'not_found', message: 'session gone' } })
await act(async () => { findButton(settingsContainer, 'settings.binding.select').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
await act(async () => { settingsContainer.querySelector('.dshc-binding-picker .dshc-session-row').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => { findButton(settingsContainer.querySelector('.dshc-binding-picker'), 'settings.binding.selectConfirm').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('binding failure shows mapped copy and keeps the code',
  settingsContainer.textContent.includes('settings.binding.error.notFound')
  && settingsContainer.textContent.includes('not_found'),
  settingsContainer.querySelector('.dshc-result[data-kind="error"]')?.textContent)
// invalid_request keeps the Host message verbatim (backend includes "可用会话 N 个").
settingsStore.setBindResult({ ok: false, failure: { ok: false, code: 'invalid_request', message: '可用会话 0 个' } })
await act(async () => { findButton(settingsContainer.querySelector('.dshc-binding-picker'), 'settings.binding.selectConfirm').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('invalid_request failure shows the Host message and the code',
  settingsContainer.textContent.includes('可用会话 0 个')
  && settingsContainer.textContent.includes('invalid_request'),
  settingsContainer.querySelector('.dshc-result[data-kind="error"]')?.textContent)
settingsStore.setBindResult({ ok: true, data: {} })
await act(async () => { findButton(settingsContainer.querySelector('.dshc-binding-picker'), 'settings.binding.selectCancel').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})

// Empty state.
settingsStore.setSessionsResult({ ok: true, data: { sessions: [], truncated: false } })
await act(async () => { findButton(settingsContainer, 'settings.binding.select').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('binding picker renders the empty state', bindingPicker()?.textContent?.includes('settings.binding.selectEmpty') === true)
check('binding confirm stays disabled in the empty state',
  findButton(bindingPicker(), 'settings.binding.selectConfirm')?.disabled === true)
await act(async () => { findButton(bindingPicker(), 'settings.binding.selectCancel').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})

// Error state + retry recovery.
settingsStore.setSessionsResult({ ok: false, failure: { ok: false, code: 'internal', message: 'list failed' } })
await act(async () => { findButton(settingsContainer, 'settings.binding.select').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('binding picker renders the error state', bindingPicker()?.textContent?.includes('settings.binding.selectError') === true)
settingsStore.setSessionsResult({
  ok: true,
  data: { truncated: true, sessions: [{ sessionId: 'sess_10', title: '结算页会话', lastActiveAt: 1_759_900_000_000, contextPct: 35 }] },
})
await act(async () => { findButton(bindingPicker(), 'settings.binding.selectRetry').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('binding picker retry recovers the list', bindingPicker()?.querySelectorAll('.dshc-session-row').length === 1,
  String(bindingPicker()?.querySelectorAll('.dshc-session-row').length))
check('binding picker shows the limit-20 truncated hint',
  bindingPicker()?.textContent?.includes('sessions.truncatedLimit20') === true)

// ---- M2 board page -------------------------------------------------------
const boardStore = makeStore()
const boardTasks = [
  { id: 'task_p', title: '待确认任务', status: 'proposed', workspaceId: 'ws_1', priority: 'high', updatedAt: 9, acceptanceCount: 0, primarySessionId: 'sess_1', primarySessionTitle: 'block 任务未停止会话复现与定位', assignments: ['sess_old_round'], requirement: '会话修复', dependsOn: ['task_q'], waitingFor: ['task_q'], ready: false },
  { id: 'task_q', title: '待运行任务', status: 'queued', workspaceId: 'ws_1', priority: 'normal', lastActivityAt: 1 },
  { id: 'task_a', title: '进行中任务', status: 'running', workspaceId: 'ws_1', requirement: '会话修复', priority: 'normal', lastActivityAt: 2, primarySessionId: 'sess_repair', capability: { status: 'inherited', enabledCount: 0, disabledCount: 0 }, runtime: { round: 1, startedAt: Date.now() - 65_000, elapsedMs: 65_000, steps: 7, sessionRunning: false, sessionLive: true, turnStateKnown: true } },
  { id: 'task_b', title: '受阻任务', status: 'blocked', workspaceId: 'ws_1', block: { code: 'delivery_failed', since: 4 }, primarySessionId: 'sess_dead', primarySessionTitle: '已停止会话', sessionLive: false, sessionRunning: false },
  { id: 'task_r', title: '待验收任务', goal: '把订单导出开关做好，覆盖边界用例与回滚路径', status: 'review', workspaceId: 'ws_1', requirement: '会话修复', round: 1, acceptanceCount: 2, updatedAt: 5, primarySessionId: 'sess_1', primarySessionTitle: 'block 任务未停止会话复现与定位', capability: { status: 'applied', enabledCount: 3, disabledCount: 2 } },
  { id: 'task_d', title: '完成的任务', status: 'done', workspaceId: 'ws_1', updatedAt: 3 },
]
boardStore.notify({ tasks: boardTasks, counts: { review: 1, done: 1 }, pendingDispatch: null })
const boardContainer = document.createElement('div')
// Focus-driven dependency highlighting needs the container in the document.
document.body.appendChild(boardContainer)
const boardRoot = createRoot(boardContainer)
await act(async () => {
  boardRoot.render(React.createElement(board.component, { ...board.options.inject(), store: boardStore, t }))
})
check('board renders five columns', boardContainer.querySelectorAll('.dshc-board-column').length === 5,
  String(boardContainer.querySelectorAll('.dshc-board-column').length))
check('board columns default to equal grid tracks with 4 drag handles',
  boardContainer.querySelectorAll('.dshc-board-resizer').length === 4
  && (boardContainer.querySelector('.dshc-board-columns')?.getAttribute('style') ?? '').split('minmax').length - 1 === 5,
  boardContainer.querySelector('.dshc-board-columns')?.getAttribute('style'))
check('board column heads carry the frozen labels',
  ['board.column.proposed', 'board.column.running', 'board.column.blocked', 'board.column.review', 'board.column.done']
    .every(key => boardContainer.textContent.includes(key)))
check('queued task renders inside the running column with the 排队中 badge', (() => {
  const card = boardContainer.querySelector('.dshc-board-column[data-column="running"] .dshc-board-card[data-task-id="task_q"]')
  return card !== null && card.textContent.includes('board.card.queued')
})(), boardContainer.querySelector('.dshc-board-card[data-task-id="task_q"]')?.textContent ?? 'missing')
check('board renders cards across columns', boardContainer.querySelectorAll('.dshc-board-card').length === 6)
check('board cards no longer render upstream/downstream counts or the dependency gate',
  !boardContainer.textContent.includes('board.card.downstream')
  && !boardContainer.textContent.includes('board.card.prereq')
  && boardContainer.querySelectorAll('.dshc-dep-gate').length === 0)
check('running card shows the compact elapsed time in the foot',
  /^\d+:\d{2}(?::\d{2})?$/u.test(boardContainer.querySelector('.dshc-board-card[data-task-id="task_a"] .dshc-board-card-run')?.textContent ?? ''),
  String(boardContainer.querySelector('.dshc-board-card[data-task-id="task_a"] .dshc-board-card-run')?.textContent))
check('running card shows the step count in the same run group',
  boardContainer.querySelector('.dshc-board-card[data-task-id="task_a"] .dshc-card-metric[data-metric="steps"] .dshc-board-card-steps')?.textContent === '7',
  String(boardContainer.querySelector('.dshc-board-card[data-task-id="task_a"] .dshc-board-card-steps')?.textContent))
check('running card keeps the absolute time in the foot',
  boardContainer.querySelector('.dshc-board-card[data-task-id="task_a"] .dshc-board-card-when') !== null)
check('stopped-turn running card freezes the run timer', (() => {
  const run = boardContainer.querySelector('.dshc-board-card[data-task-id="task_a"] .dshc-board-card-run')
  return run?.getAttribute('data-running') === 'false'
})(), String(boardContainer.querySelector('.dshc-board-card[data-task-id="task_a"] .dshc-board-card-run')?.getAttribute('data-running')))
const cardById = id => boardContainer.querySelector(`.dshc-board-card[data-task-id="${id}"]`)
check('cards render unified top row + two-row property grid: requirement / session',
  boardContainer.querySelectorAll('.dshc-board-card-top').length === 6
  && boardContainer.querySelectorAll('.dshc-board-card-top .dshc-ws-chip').length === 6
  && boardContainer.querySelectorAll('.dshc-board-card-identity-row').length === 12
  && boardContainer.querySelectorAll('.dshc-board-card-identity-row[data-kind="requirement"]').length === 6
  && boardContainer.querySelectorAll('.dshc-board-card-identity-row[data-kind="workspace"]').length === 0
  && boardContainer.querySelectorAll('.dshc-board-card-identity-row[data-kind="session"]').length === 6)
check('priority is in the body metrics strip; identity rows no longer carry priority/round status',
  cardById('task_p').querySelector('.dshc-card-metric[data-metric="priority"]')?.textContent === 'board.priority.high'
  && cardById('task_p').querySelector('.dshc-board-card-identity-status[data-kind="priority"]') === null
  && cardById('task_p').querySelector('.dshc-board-card-identity-status[data-kind="round"]') === null)
check('identity row titles are wired to full-info locale keys (workspace title moved to top row)',
  cardById('task_p').querySelector('.dshc-board-card-identity-row[data-kind="requirement"]')?.getAttribute('title') === 'board.card.requirementGroupHint'
  && cardById('task_p').querySelector('.dshc-board-card-top-workspace')?.getAttribute('title') === 'board.card.workspaceCountHint'
  && cardById('task_p').querySelector('.dshc-board-card-identity-row[data-kind="session"]')?.getAttribute('title') === 'board.card.sessionGroupHint',
  JSON.stringify({
    req: cardById('task_p').querySelector('.dshc-board-card-identity-row[data-kind="requirement"]')?.getAttribute('title'),
    workspace: cardById('task_p').querySelector('.dshc-board-card-top-workspace')?.getAttribute('title'),
    session: cardById('task_p').querySelector('.dshc-board-card-identity-row[data-kind="session"]')?.getAttribute('title'),
  }))
check('rail and card-level relation attributes are gone',
  boardContainer.querySelectorAll('.dshc-rel-rail, .dshc-rel-seg').length === 0
  && [...boardContainer.querySelectorAll('.dshc-board-card')].every(card => ![...card.attributes].some(attr => attr.name.startsWith('data-rel-') || attr.name.startsWith('data-dep-') || ['data-session-chain', 'data-session-active', 'data-session-dim'].includes(attr.name))))

await act(async () => { cardById('task_p').focus() })
check('focusing a card highlights same-requirement, same-session and dependency cards',
  cardById('task_p').getAttribute('data-req-match') === 'true'
  && cardById('task_r').getAttribute('data-req-match') === 'true'
  && cardById('task_a').getAttribute('data-req-match') === 'true'
  && cardById('task_p').getAttribute('data-session-match') === 'true'
  && cardById('task_r').getAttribute('data-session-match') === 'true'
  // p 依赖 q：依赖邻居也属于高亮并集，不再被淡化。
  && cardById('task_q').getAttribute('data-card-dim') === 'false'
  && cardById('task_b').getAttribute('data-card-dim') === 'true'
  && cardById('task_d').getAttribute('data-card-dim') === 'true'
  && boardContainer.querySelectorAll('.dshc-board-card[data-card-dim="true"]').length === 2,
  JSON.stringify({ p: cardById('task_p').dataset, r: cardById('task_r').dataset, a: cardById('task_a').dataset, q: cardById('task_q').dataset }))
check('overlap and session count are explicit without a second frame',
  cardById('task_p').getAttribute('data-overlap') === 'true'
  && cardById('task_r').getAttribute('data-overlap') === 'true'
  && cardById('task_a').getAttribute('data-overlap') === 'false'
  && cardById('task_p').querySelector('.dshc-board-card-identity-count')?.textContent === 'board.card.sessionCountShort')
check('dependency joins the highlight union without claiming a requirement/session rail',
  cardById('task_q').getAttribute('data-card-dim') === 'false'
  && cardById('task_q').getAttribute('data-session-match') === 'false'
  && cardById('task_q').getAttribute('data-req-match') === 'false')
await act(async () => { cardById('task_p').blur() })
check('blur clears identity highlight and dimming',
  boardContainer.querySelectorAll('.dshc-board-card[data-card-dim="true"]').length === 0
  && boardContainer.querySelectorAll('.dshc-board-card[data-req-match="true"]').length === 0
  && boardContainer.querySelectorAll('.dshc-board-card[data-session-match="true"]').length === 0)

await act(async () => { cardById('task_a').focus() })
check('same-requirement-only focus does not claim a session group',
  cardById('task_a').getAttribute('data-req-match') === 'true'
  && cardById('task_a').getAttribute('data-session-match') === 'false'
  && cardById('task_p').getAttribute('data-req-match') === 'true'
  && cardById('task_a').querySelector('.dshc-board-card-identity-count') === null)
await act(async () => { cardById('task_a').blur() })

await act(async () => { cardById('task_q').focus() })
check('a card with only a dependency relation lights the neighbour and dims the rest',
  cardById('task_q').getAttribute('data-card-dim') === 'false'
  && cardById('task_p').getAttribute('data-card-dim') === 'false'
  && boardContainer.querySelectorAll('.dshc-board-card[data-card-dim="true"]').length === 4)
await act(async () => { cardById('task_q').blur() })

// 鼠标悬停与键盘聚焦走同一状态。
await act(async () => { cardById('task_r').dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true })) })
check('mouse hover uses the same identity highlight as keyboard focus',
  cardById('task_p').getAttribute('data-session-match') === 'true'
  && cardById('task_a').getAttribute('data-req-match') === 'true',
  cardById('task_p').dataset.sessionMatch)
await act(async () => { cardById('task_r').dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true, relatedTarget: boardContainer.querySelector('.dshc-board-column-body') })) })
// 悬停迟滞：离开卡片后立即检查仍然保持高亮（空隙死区不闪断），超过迟滞才收起。
check('leaving a card keeps the highlight during the gap',
  boardContainer.querySelectorAll('.dshc-board-card[data-card-dim="true"]').length > 0)
await act(async () => { await new Promise(resolve => setTimeout(resolve, 180)) })
check('leaving the gap clears the highlight after the hysteresis delay',
  boardContainer.querySelectorAll('.dshc-board-card[data-card-dim="true"]').length === 0)

// 边界：唯一同会话的另一张卡在回收站（cancelled，不渲染）时，不能把整板淡掉。
const tasksWithGhost = [
  ...boardTasks,
  { id: 'task_solo', title: '独占会话卡', status: 'proposed', workspaceId: 'ws_1', primarySessionId: 'sess_solo' },
  { id: 'task_ghost', title: '回收站里的同会话卡', status: 'cancelled', workspaceId: 'ws_1', primarySessionId: 'sess_solo' },
]
await act(async () => { boardStore.notify({ tasks: tasksWithGhost, counts: { review: 1, done: 1 }, pendingDispatch: null }) })
await act(async () => { cardById('task_solo').focus() })
check('a session shared only with a trashed task stays anchored on itself and dims the rest',
  boardContainer.querySelectorAll('.dshc-board-card[data-card-dim="true"]').length === 6
  && cardById('task_solo').getAttribute('data-anchor') === 'true'
  && cardById('task_solo').getAttribute('data-session-match') === 'false')
await act(async () => { cardById('task_solo').blur() })
await act(async () => { boardStore.notify({ tasks: boardTasks, counts: { review: 1, done: 1 }, pendingDispatch: null }) })

// 依赖连线覆盖层：jsdom 没有布局，用固定矩形驱动一次真实的绘制，
// 锁住 SVG 连线与箭头（等待中琥珀箭头 / 前置已完成绿色箭头）。
const boardWrap = boardContainer.querySelector('.dshc-board-columns-wrap')
const cardEl = id => boardContainer.querySelector(`.dshc-board-card[data-task-id="${id}"]`)
const stubRect = (element, left, top, width, height) => {
  element.getBoundingClientRect = () => ({
    left, top, width, height, right: left + width, bottom: top + height, x: left, y: top,
    toJSON() { return this },
  })
}
Object.defineProperty(boardWrap, 'clientWidth', { configurable: true, value: 900 })
Object.defineProperty(boardWrap, 'clientHeight', { configurable: true, value: 600 })
stubRect(boardWrap, 0, 0, 900, 600)
stubRect(cardEl('task_q'), 220, 40, 180, 120)
stubRect(cardEl('task_p'), 20, 300, 180, 120)
await act(async () => { cardEl('task_p').focus() })
const waitingEdge = boardContainer.querySelector('.dshc-dep-edge[data-state="waiting"]')
check('dependency overlay draws a waiting edge with the amber arrow',
  waitingEdge !== null && waitingEdge.getAttribute('marker-end') === 'url(#dshc-dep-arrow)',
  waitingEdge?.getAttribute('d') ?? 'no edge')
await act(async () => { cardEl('task_p').blur() })
// 前置改为 done：连线换成绿色，并带绿色箭头（用户反馈「绿色没有了箭头」）。
await act(async () => {
  boardStore.notify({
    tasks: boardTasks.map(row => (row.id === 'task_q' ? { ...row, status: 'done' } : row)),
    counts: { review: 1, done: 2 }, pendingDispatch: null,
  })
})
stubRect(cardEl('task_q'), 220, 40, 180, 120)
stubRect(cardEl('task_p'), 20, 300, 180, 120)
await act(async () => { cardEl('task_p').focus() })
const readyEdge = boardContainer.querySelector('.dshc-dep-edge[data-state="ready"]')
check('ready dependency edge keeps its arrow in the success colour',
  readyEdge !== null && readyEdge.getAttribute('marker-end') === 'url(#dshc-dep-arrow-ready)'
  && boardContainer.querySelector('#dshc-dep-arrow-ready path')?.getAttribute('fill')?.includes('state-success-primary'),
  readyEdge?.getAttribute('d') ?? 'no edge')
await act(async () => { cardEl('task_p').blur() })
await act(async () => {
  boardStore.notify({ tasks: boardTasks, counts: { review: 1, done: 1 }, pendingDispatch: null })
})
delete boardWrap.clientWidth
delete boardWrap.clientHeight
delete boardWrap.getBoundingClientRect
for (const id of ['task_p', 'task_q']) delete cardEl(id).getBoundingClientRect
check('long-silent running card shows no stall badge',
  boardContainer.querySelectorAll('.dshc-board-stale').length === 0
  && !boardContainer.textContent.includes('board.card.staleBadge'))
check('board shows blocked code', boardContainer.textContent.includes('delivery_failed'))
check('board hides the capability count when nothing was enabled (no 0/0 noise)',
  !boardContainer.textContent.includes('task.capability (0/0)'))
check('board hides the normal capability count when capabilities were applied',
  !boardContainer.textContent.includes('task.capability (3/5)'))
check('board shows high priority status',
  boardContainer.querySelector('.dshc-card-metric[data-metric="priority"][data-priority="high"]')?.textContent.includes('board.priority.high') === true)
const sessionCard = boardContainer.querySelector('.dshc-board-card[data-status="proposed"]')
const openSessionButton = sessionCard?.querySelector('.dshc-board-card-actions button[data-action="open-session"]')
check('board card offers a preview-session action with a matching Chinese tooltip/aria label',
  openSessionButton?.getAttribute('aria-label') === 'board.action.previewSession'
  && openSessionButton?.getAttribute('title') === 'board.action.previewSession'
  && openSessionButton?.textContent === '',
  JSON.stringify({ label: openSessionButton?.getAttribute('aria-label'), text: openSessionButton?.textContent }))
await act(async () => { openSessionButton?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check(
  'board card preview retains the current-round primary session and does not jump yet',
  retainedSessions.some(item => item.target === 'sess_1' && item.source === 'commanderPreview')
  && !openedSessions.includes('sess_1'),
  JSON.stringify({ retainedSessions, openedSessions }),
)
check(
  'preview never falls back to an old-round assignment session',
  retainedSessions.every(item => item.target !== 'sess_old_round'),
  JSON.stringify(retainedSessions.map(item => item.target)),
)

// ---- session preview dialog: official Modal shell + factory host -----------
const sessionPreviewEntry = registrations.find(entry =>
  entry.options.name === 'shell.overlay' && entry.options.id === 'commander.session-preview')
const previewFace = sessionPreviewEntry?.options.inject?.() ?? {}
const previewHost = document.createElement('div')
document.body.appendChild(previewHost)
const previewRoot = createRoot(previewHost)
await act(async () => {
  previewRoot.render(sessionPreviewEntry === undefined ? null : React.createElement(sessionPreviewEntry.component, {
    ...previewFace,
    renderSlot: (name) => React.createElement('div', { 'data-preview-slot': name }),
    SessionProvider: ({ children }) => React.createElement(React.Fragment, null, children),
  }))
})
const previewDialog = () => previewHost.querySelector('[data-preview-dialog]')
const previewBoardScroll = boardContainer.querySelector('.dshc-board-columns-wrap')
if (previewBoardScroll !== null) previewBoardScroll.scrollTop = 42
check('preview dialog opens from the card action', previewDialog() !== null)
check(
  'preview dialog shows title, task/session context and the second-click action',
  previewHost.textContent?.includes('会话预览') === true
  && previewHost.textContent?.includes('待确认任务') === true
  && previewHost.querySelector('[data-action="preview-open"]') !== null,
  (previewHost.textContent ?? '').slice(0, 160),
)
const previewOpenButton = previewHost.querySelector('[data-action="preview-open"]')
await act(async () => { previewOpenButton?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check(
  '「打开会话」is the second click: it releases preview and jumps to the real session',
  openedSessions.includes('sess_1') && releasedSessions.includes('sess_1') && previewDialog() === null,
  JSON.stringify({ openedSessions, releasedSessions }),
)
check('closing the preview does not change board scroll position', previewBoardScroll?.scrollTop === 42, String(previewBoardScroll?.scrollTop))

// Esc / backdrop / top-right close each release the reference without jumping.
const reopenPreview = async () => {
  await act(async () => { openSessionButton?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
}
await reopenPreview()
await act(async () => { window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
check('Escape closes the preview without a second jump', previewDialog() === null && openedSessions.length === 1, JSON.stringify(openedSessions))
await reopenPreview()
const previewBackdrop = previewHost.querySelector('[data-preview-backdrop]')
await act(async () => { previewBackdrop?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('backdrop click closes the preview', previewDialog() === null)
await reopenPreview()
const previewCloseButton = previewHost.querySelector('[data-preview-close]')
await act(async () => { previewCloseButton?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('top-right close closes the preview', previewDialog() === null)
check(
  'every preview reference is released (no leaked retained session)',
  retainedSessions.length > 0 && releasedSessions.length === retainedSessions.length,
  JSON.stringify({ retained: retainedSessions.length, released: releasedSessions.length }),
)
check(
  'preview never opens a historical session id',
  retainedSessions.every(item => item.target === 'sess_1'),
  JSON.stringify(retainedSessions.map(item => item.target)),
)
await act(async () => { previewRoot.unmount() })
previewHost.remove()

// ---- preview slow-path fallback: recent transcript shows while official loading ----
const previewBodyEntry = registrations.find(entry => entry.options.name === 'commander.preview.body')
const fallbackHost = document.createElement('div')
document.body.appendChild(fallbackHost)
const fallbackRoot = createRoot(fallbackHost)
const originalFetch = globalThis.fetch
let transcriptFetches = 0
globalThis.fetch = async (input, init) => {
  const url = String(input)
  if (url.includes('/commander/session-transcript')) {
    transcriptFetches += 1
    return {
      ok: true,
      status: 200,
      json: async () => ({ messages: [
        { role: 'user', text: '最近一次用户问题' },
        { role: 'assistant', text: '最近一次助手回答' },
      ] }),
    }
  }
  if (originalFetch !== undefined) return originalFetch(input, init)
  throw new Error('fetch unavailable')
}
const renderPreviewBody = async (openState) => {
  const useSession = (selector) => selector({ openState, running: openState === 'loading' })
  await act(async () => {
    fallbackRoot.render(React.createElement(previewBodyEntry.component, {
      sessionId: 'sess_1',
      t: key => DICTIONARIES.zh[key] ?? key,
      useSession,
      renderFactorySlot: () => React.createElement('div', { 'data-fake-official-view': '' }, '官方视图'),
      onRetry: () => {},
      onOpen: () => {},
      attempt: 1,
    }))
  })
}
await renderPreviewBody('loading')
await act(async () => { await new Promise(resolve => setTimeout(resolve, 800)) })
const fallbackEl = fallbackHost.querySelector('[data-session-preview-fallback]')
check(
  'official history still loading: recent transcript fallback shows instead of a blank dialog',
  fallbackEl !== null
  && fallbackEl.textContent.includes('最近一次用户问题')
  && fallbackEl.textContent.includes('最近一次助手回答')
  && transcriptFetches >= 1
  && fallbackHost.querySelector('[data-fake-official-view]') !== null,
  JSON.stringify({ transcriptFetches, text: fallbackEl?.textContent?.slice(0, 120) }),
)
check(
  'fallback labels itself as recent messages and offers retry/open actions',
  fallbackEl?.textContent.includes(DICTIONARIES.zh['board.preview.fallbackTitle']) === true
  && fallbackEl?.textContent.includes(DICTIONARIES.zh['board.preview.retry']) === true
  && fallbackEl?.textContent.includes(DICTIONARIES.zh['board.preview.open']) === true,
)
await renderPreviewBody('open')
check(
  'when official history opens, the fallback unmounts and the official view takes over',
  fallbackHost.querySelector('[data-session-preview-fallback]') === null
  && fallbackHost.querySelector('[data-fake-official-view]') !== null,
)
globalThis.fetch = originalFetch
await act(async () => { fallbackRoot.unmount() })
fallbackHost.remove()

// Task modal: click a card, wait for GET /commander/tasks/:id.
await act(async () => { boardContainer.querySelectorAll('.dshc-board-card')[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
const modal = () => boardContainer.querySelector('.dshc-dm')
check('board opens the centered task detail modal', modal() !== null && boardContainer.querySelector('.dshc-dm-backdrop') !== null)
check('modal header carries title/priority/workspace/round, while status stays in the left summary', (() => {
  const title = modal()?.querySelector('.dshc-dm-title-input')
  const headerStatus = modal()?.querySelector('.dshc-dm-head .dshc-d-status')
  const leftStatus = modal()?.querySelector('.dshc-dm-meta .dshc-d-status')
  const priority = modal()?.querySelector('.dshc-dm-priority')
  const meta = modal()?.querySelector('.dshc-dm-submeta')
  return title?.value === '待确认任务'
    && headerStatus === null
    && leftStatus?.textContent === 'task.status.proposed'
    && priority?.value === 'high'
    && meta?.textContent?.includes('HtDot') === true
    && meta?.textContent?.includes('board.modal.roundNone') === true
})(), JSON.stringify({
  title: modal()?.querySelector('.dshc-dm-title-input')?.value,
  headerStatus: modal()?.querySelector('.dshc-dm-head .dshc-d-status')?.textContent ?? null,
  leftStatus: modal()?.querySelector('.dshc-dm-meta .dshc-d-status')?.textContent,
  meta: modal()?.querySelector('.dshc-dm-submeta')?.textContent,
}))
check('modal left keeps the goal empty state', modal()?.querySelector('.dshc-dm-goal')?.textContent === 'board.drawer.goalEmpty')
check('modal left shows the current round acceptance and materials',
  modal()?.textContent?.includes('导出按钮可见') === true
    && modal()?.querySelectorAll('.dshc-dm-mat-list .dshc-d-mat-row').length === 7,
  String(modal()?.querySelectorAll('.dshc-dm-mat-list .dshc-d-mat-row').length))
check('timeline groups by round and keeps task-level events', (() => {
  const groups = [...(modal()?.querySelectorAll('.dshc-dm-group') ?? [])]
  return groups.some(group => group.getAttribute('data-group') === 'task')
    && groups.some(group => group.getAttribute('data-group') === 'r1')
    && modal()?.textContent?.includes('board.timeline.group.task') === true
})(), String(modal()?.querySelectorAll('.dshc-dm-group').length))
check('timeline uses role icons, kind chips and risk marks',
  modal()?.querySelector('.dshc-dm-dot[data-actor="commander"]') !== null
    && modal()?.querySelector('.dshc-dm-dot[data-actor="user"]') !== null
    && modal()?.querySelector('.dshc-dm-dot[data-actor="host"]') !== null
    && modal()?.textContent?.includes('board.timeline.kind.report') === true
    && modal()?.querySelector('.dshc-dm-event[data-type="block"][data-risk="danger"]') !== null)
const editEvent = modal()?.querySelector('.dshc-dm-event[data-type="edit"]')
await act(async () => { editEvent?.querySelector('.dshc-dm-event-body')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('clicking the whole event card expands structured details', (() => {
  const body = editEvent?.querySelector('.dshc-dm-event-body')
  const rows = [...(editEvent?.querySelectorAll('.dshc-dm-diff-row') ?? [])]
  return body?.getAttribute('aria-expanded') === 'true'
    && rows.some(row => row.textContent.includes('旧标题') && row.textContent.includes('新标题'))
    && rows.some(row => row.textContent.includes('board.priority.normal') && row.textContent.includes('board.priority.high'))
})(), String(editEvent?.querySelector('.dshc-dm-diff')?.textContent))
const blockEvent = modal()?.querySelector('.dshc-dm-event[data-type="block"]')
const recoverEvent = modal()?.querySelector('.dshc-dm-event[data-type="recover"]')
check('block row carries the reason and the recover row is rendered',
  blockEvent?.textContent?.includes('等待外部确认') === true
    && recoverEvent !== null && recoverEvent !== undefined)
const reportEvent = modal()?.querySelector('.dshc-dm-event[data-type="report"]')
await act(async () => { reportEvent?.querySelector('.dshc-dm-event-body')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('expanded report event shows the report summary, acceptance and materials',
  reportEvent?.querySelector('.dshc-dm-details')?.textContent?.includes('本轮完成导出修复') === true
    && reportEvent?.textContent?.includes('导出按钮可见') === true
    && reportEvent?.querySelectorAll('.dshc-dm-mini-mat span').length === 7,
  String(reportEvent?.querySelector('.dshc-dm-details')?.textContent?.slice(0, 200)))

const materialsBlock = modal()?.querySelector('.dshc-dm-mat-list')
await act(async () => {
  [...(materialsBlock?.querySelectorAll('.dshc-d-mat-row') ?? [])].find(row => row.textContent?.includes('配置截图'))
    ?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
})
await act(async () => {})
check('clicking a material image opens the lightbox', boardContainer.querySelector('.dshc-d-lb') !== null)
await act(async () => {
  boardContainer.querySelector('.dshc-d-lb-close')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
})
await act(async () => {})
check('lightbox close button closes it', boardContainer.querySelector('.dshc-d-lb') === null)

// 文件材料预览统一走 fetch；仅拦截 /materials/ 请求，其余请求照常。
const realFetch = globalThis.fetch
const previewCalls = []
const openFileCalls = []
let openFileMode = 'ok'
globalThis.fetch = async (input, init) => {
  const url = String(input)
  if (url.endsWith('/open-file')) {
    openFileCalls.push({ url, init })
    if (openFileMode === 'fail') {
      return new Response(JSON.stringify({ ok: false, code: 'delivery_failed' }), { status: 502, headers: { 'content-type': 'application/json' } })
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  if (!url.includes('/materials/')) return realFetch(input, init)
  previewCalls.push(url)
  const payload = url.includes('mat_txt')
    ? { ok: true, previewable: true, text: '纯文本行一\n纯文本行二', truncated: false, bytes: 30, mime: 'text/plain' }
    : { ok: true, previewable: true, text: '# 预览标题\n\n- 条目一\n- 条目二', truncated: false, bytes: 42, mime: 'text/markdown' }
  return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } })
}
const materialRow = title => [...(materialsBlock?.querySelectorAll('.dshc-d-mat-row') ?? [])].find(row => row.textContent?.includes(title))
await act(async () => { materialRow('兼容性评估')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('clicking an unsupported document opens the preview dialog with a fallback',
  boardContainer.querySelector('.dshc-d-pv')?.textContent?.includes('兼容性评估') === true
    && boardContainer.querySelector('.dshc-d-pv')?.textContent?.includes('board.drawer.materialPreviewBinary') === true,
  String(boardContainer.querySelector('.dshc-d-pv')?.textContent?.slice(0, 200)))
await act(async () => { boardContainer.querySelector('.dshc-d-pv .dshc-d-pv-btn.primary')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('preview dialog closes', boardContainer.querySelector('.dshc-d-pv') === null)
await act(async () => { materialRow('README.md')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)) })
check('markdown material previews rendered content instead of only a path',
  boardContainer.querySelector('.dshc-d-pv-md')?.textContent?.includes('预览标题') === true,
  String(boardContainer.querySelector('.dshc-d-pv-md')?.textContent))
check('absolute preview URL is normalized to the same-origin path before fetch',
  previewCalls.length > 0 && previewCalls.every(url => url.startsWith('/commander/tasks/') && !url.startsWith('http')),
  JSON.stringify(previewCalls))
await act(async () => { boardContainer.querySelector('.dshc-d-pv .dshc-d-pv-btn.primary')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
await act(async () => { materialRow('notes.txt')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)) })
check('plain text material previews in a scrollable code block',
  boardContainer.querySelector('.dshc-d-pv-code')?.textContent?.includes('纯文本行一') === true,
  String(boardContainer.querySelector('.dshc-d-pv-code')?.textContent))
await act(async () => { boardContainer.querySelector('.dshc-d-pv .dshc-d-pv-btn.primary')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
await act(async () => { materialRow('index.html')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)) })
check('html click posts to the file-open route and shows no result dialog',
  boardContainer.querySelector('.dshc-d-pv') === null
    && boardContainer.querySelector('.dshc-d-mat-notice') === null
    && openFileCalls.length === 1
    && openFileCalls[0].url === '/commander/tasks/task_hr/materials/mat_html/open-file'
    && openFileCalls[0].init?.method === 'POST'
    && JSON.parse(String(openFileCalls[0].init?.body ?? '{}')).token === 'good-token',
  JSON.stringify({ dialog: boardContainer.querySelector('.dshc-d-pv') !== null, calls: openFileCalls.length }))
openFileMode = 'fail'
await act(async () => { materialRow('index.html')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)) })
check('html open failure shows one lightweight notice and no dialog',
  boardContainer.querySelector('.dshc-d-mat-notice')?.textContent?.includes('board.drawer.materialHtmlOpenFallback') === true,
  String(boardContainer.querySelector('.dshc-d-mat-notice')?.textContent))
openFileMode = 'ok'
const callsBeforeMissing = previewCalls.length
await act(async () => { materialRow('gone.md')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('missing file keeps the fallback message and never fetches',
  boardContainer.querySelector('.dshc-d-pv')?.textContent?.includes('board.drawer.materialMissing') === true
    && previewCalls.length === callsBeforeMissing)
await act(async () => { boardContainer.querySelector('.dshc-d-pv .dshc-d-pv-btn.primary')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
globalThis.fetch = realFetch

await act(async () => { boardContainer.querySelector('.dshc-dm-backdrop')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('task modal closes via the backdrop', modal() === null)

// M5: 轮数多时 timeline 只保留轮次 chip；轮次很多时仍是一行可横向滚动的胶囊。
const tasksBeforeMulti = boardStore.getSnapshot().tasks ?? []
await act(async () => {
  boardStore.notify({ tasks: [...tasksBeforeMulti, multiRoundTask], counts: { review: 1, done: 1 }, pendingDispatch: null })
})
await act(async () => { cardEl('task_multi')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
const roundChips = [...(modal()?.querySelectorAll('.dshc-dm-filter') ?? [])]
check('round filter renders all rounds plus 全部轮次', roundChips.length === 10, String(roundChips.length))
check('round filter starts on all rounds', roundChips[0]?.getAttribute('data-active') === 'true' && roundChips[0]?.getAttribute('aria-pressed') === 'true')
await act(async () => { roundChips[9]?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('clicking a round chip filters the timeline and shows the filtered count',
  modal()?.textContent?.includes('board.timeline.summaryFiltered') === true
    && roundChips[9]?.getAttribute('data-active') === 'true'
    && modal()?.querySelectorAll('.dshc-dm-group').length === 1,
  String(modal()?.querySelectorAll('.dshc-dm-group').length))
await act(async () => { boardContainer.querySelector('.dshc-dm-backdrop')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('nine-round modal closes', modal() === null)
await act(async () => {
  boardStore.notify({ tasks: tasksBeforeMulti, counts: { review: 1, done: 1 }, pendingDispatch: null })
})

// 悬停操作顺序固定：打开会话 → 评论 → 暂停会话 → 补投回报 → 取消。
// v0.5.45：密度按钮已移出悬停操作条，改挂标题行右端（见 board-card / 几何 harness）。
// task_a 当前回合已结束（sessionRunning=false）→ 不显示暂停，只保留补投回报与取消。
check('card actions keep the fixed order open → repair → cancel for stopped turn',
  JSON.stringify([...cardEl('task_a').querySelectorAll('.dshc-board-card-actions button')].map(button => button.getAttribute('data-action')))
  === JSON.stringify(['open-session', 'comment', 'repair-reply', 'cancel'])
  && cardEl('task_a').querySelector('.dshc-board-card-head [data-action="toggle-density"]') !== null,
  JSON.stringify([...cardEl('task_a').querySelectorAll('.dshc-board-card-actions button')].map(button => button.getAttribute('data-action'))))
// 受阻且 session 已停止：不显示暂停按钮（用户截图回归）。
check('blocked card with a stopped session does not offer pause',
  cardEl('task_b').querySelector('.dshc-board-card-actions button[data-action="pause"]') === null,
  JSON.stringify([...cardEl('task_b').querySelectorAll('.dshc-board-card-actions button')].map(button => button.getAttribute('data-action'))))
// 受阻但 keepSession 会话仍在跑：保留补停入口。
await act(async () => {
  boardStore.notify({
    tasks: boardTasks.map(row => (row.id === 'task_b'
      ? { ...row, sessionLive: true, sessionRunning: true }
      : row)),
    counts: { review: 1, done: 1 }, pendingDispatch: null,
  })
})
check('blocked keepSession card with a running session still offers pause',
  cardEl('task_b').querySelector('.dshc-board-card-actions button[data-action="pause"]') !== null)
await act(async () => {
  boardStore.notify({ tasks: boardTasks, counts: { review: 1, done: 1 }, pendingDispatch: null })
})

// Review 卡片 hover 快捷验收：一次点击直接 POST，不打开详情抽屉。
const quickAcceptCard = cardEl('task_r')
const quickAcceptButton = quickAcceptCard.querySelector('.dshc-board-card-actions button[data-action="accept"]')
check('review card hover offers a one-click accept icon action', quickAcceptButton !== null
  && quickAcceptButton.getAttribute('aria-label') === 'board.action.quickAccept',
  JSON.stringify([...quickAcceptCard.querySelectorAll('.dshc-board-card-actions button')].map(button => button.getAttribute('data-action'))))
const nonReviewQuickAccept = ['task_p', 'task_a', 'task_b', 'task_d']
  .some(id => cardEl(id).querySelector('.dshc-board-card-actions button[data-action="accept"]') !== null)
check('quick accept is only offered on review cards', nonReviewQuickAccept === false)
const acceptsBeforeQuick = boardStore.sent.filter(entry => entry !== null && typeof entry === 'object' && entry.accept === 'task_r').length
await act(async () => { quickAcceptButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('quick accept posts /accept without opening the detail drawer',
  boardStore.sent.filter(entry => entry !== null && typeof entry === 'object' && entry.accept === 'task_r').length === acceptsBeforeQuick + 1
  && boardContainer.querySelector('.dshc-board-drawer') === null)

// running 卡「补投回报」：一次点击直接调用 Host 恢复入口，不打开详情。
const repairCard = cardEl('task_a')
const repairButton = repairCard.querySelector('.dshc-board-card-actions button[data-action="repair-reply"]')
check('running card with a stopped turn offers a replay-report icon action', repairButton !== null
  && repairButton.getAttribute('aria-label') === 'board.action.repairReply',
  JSON.stringify([...repairCard.querySelectorAll('.dshc-board-card-actions button')].map(button => button.getAttribute('data-action'))))
const nonRunningRepair = ['task_p', 'task_q', 'task_b', 'task_r', 'task_d']
  .some(id => cardEl(id).querySelector('.dshc-board-card-actions button[data-action="repair-reply"]') !== null)
check('replay-report action is only offered when a running task has a stopped turn', nonRunningRepair === false)
// 正常在跑（回合未结束）时不显示补投回报。
await act(async () => {
  boardStore.notify({
    tasks: boardTasks.map(row => (row.id === 'task_a'
      ? { ...row, runtime: { ...row.runtime, sessionRunning: true, endedAt: undefined } }
      : row)),
    counts: { review: 1, done: 1 }, pendingDispatch: null,
  })
})
check('normal running card does not offer replay-report', cardEl('task_a').querySelector('.dshc-board-card-actions button[data-action="repair-reply"]') === null)
check('normal running card keeps the timer live',
  cardEl('task_a').querySelector('.dshc-board-card-run')?.getAttribute('data-running') === 'true')
check('normal running card keeps the pause action in fixed order (density toggle is in the head)',
  JSON.stringify([...cardEl('task_a').querySelectorAll('.dshc-board-card-actions button')].map(button => button.getAttribute('data-action')))
  === JSON.stringify(['open-session', 'comment', 'pause', 'cancel'])
  && cardEl('task_a').querySelector('.dshc-board-card-head [data-action="toggle-density"]') !== null,
  JSON.stringify([...cardEl('task_a').querySelectorAll('.dshc-board-card-actions button')].map(button => button.getAttribute('data-action'))))
await act(async () => {
  boardStore.notify({
    tasks: boardTasks.map(row => (row.id === 'task_a'
      ? { ...row, runtime: { ...row.runtime, sessionRunning: false, endedAt: Date.now() } }
      : row)),
    counts: { review: 1, done: 1 }, pendingDispatch: null,
  })
})
check('stopped-turn running card shows replay-report again', cardEl('task_a').querySelector('.dshc-board-card-actions button[data-action="repair-reply"]') !== null)
check('stopped-turn running card hides pause again',
  cardEl('task_a').querySelector('.dshc-board-card-actions button[data-action="pause"]') === null)
const repairsBefore = boardStore.sent.filter(entry => entry !== null && typeof entry === 'object' && entry.repairReply === 'task_a').length
const repairButtonAgain = cardEl('task_a').querySelector('.dshc-board-card-actions button[data-action="repair-reply"]')
await act(async () => { repairButtonAgain?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('replay-report posts the Host repair route without opening the detail drawer',
  boardStore.sent.filter(entry => entry !== null && typeof entry === 'object' && entry.repairReply === 'task_a').length === repairsBefore + 1
  && boardContainer.querySelector('.dshc-board-drawer') === null)

// M3: review modal accept + rework (human-only routes).
const reviewCard = [...boardContainer.querySelectorAll('.dshc-board-card')].find(card => card.textContent.includes('待验收任务'))
await act(async () => { reviewCard.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
const reviewModal = boardContainer.querySelector('.dshc-dm')
check('review modal shows accept/rework actions', findButton(reviewModal, 'board.action.accept') !== undefined
  && findButton(reviewModal, 'board.action.rework') !== undefined)
check('review modal states the review rule', reviewModal.textContent.includes('board.modal.reviewPlain')
  || reviewModal.textContent.includes('board.modal.reviewDependents'))
const reviewTitle = reviewModal.querySelector('.dshc-dm-title-input')
const reviewHeaderStatus = reviewModal.querySelector('.dshc-dm-head .dshc-d-status')
const reviewLeftStatus = reviewModal.querySelector('.dshc-dm-meta .dshc-d-status')
const reviewPriority = reviewModal.querySelector('.dshc-dm-priority')
check('review modal header carries title/workspace/priority without a status pill',
  reviewTitle?.value === '待验收任务'
    && reviewModal.textContent.includes('HtDot')
    && reviewHeaderStatus === null
    && reviewLeftStatus?.textContent?.trim() === 'task.status.review'
    && reviewPriority?.value === 'normal',
  JSON.stringify({ title: reviewTitle?.value, headerStatus: reviewHeaderStatus?.textContent ?? null, leftStatus: reviewLeftStatus?.textContent, priority: reviewPriority?.value }))
check('review modal shows the four-stage rail',
  reviewModal.querySelectorAll('.dshc-dm-stage').length === 4
    && reviewModal.textContent.includes('board.drawer.stage.proposed')
    && reviewModal.textContent.includes('board.drawer.stage.done'))
const reviewGoal = reviewModal.querySelector('.dshc-dm-goal')
check('review modal shows the full task goal',
  reviewGoal?.textContent?.includes('把订单导出开关做好') === true,
  String(reviewGoal?.textContent))
check('left column does not repeat the task title',
  reviewModal.querySelector('.dshc-dm-meta .dshc-dm-title-input') === null
    && reviewModal.querySelectorAll('.dshc-dm-title-input').length === 1)
check('current-round session row shows workspace and session title',
  [...reviewModal.querySelectorAll('.dshc-dm-entity')].some(row => row.textContent.includes('订单导出改造') && row.textContent.includes('HtDot')))
const reviewEditEvent = reviewModal.querySelector('.dshc-dm-event[data-type="edit"]')
await act(async () => { reviewEditEvent?.querySelector('.dshc-dm-event-body')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('review timeline audit rows show before → after diff',
  [...reviewModal.querySelectorAll('.dshc-dm-diff-row')].some(row => row.textContent.includes('board.priority.normal') && row.textContent.includes('board.priority.high')),
  String(reviewModal.querySelector('.dshc-dm-diff')?.textContent))
const acceptsBeforeDrawer = boardStore.sent.filter(entry => entry !== null && typeof entry === 'object' && entry.accept === 'task_r').length
await act(async () => { findButton(reviewModal, 'board.action.accept').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('accept without pending dependents posts directly without a second confirmation',
  !reviewModal.textContent.includes('board.accept.confirm')
    && boardStore.sent.filter(entry => entry !== null && typeof entry === 'object' && entry.accept === 'task_r').length === acceptsBeforeDrawer + 1)
await act(async () => { findButton(reviewModal, 'board.action.rework').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
const reworkArea = reviewModal.querySelector('.dshc-dm-rework textarea')
check('rework opens the comment box', reworkArea !== null)
await act(async () => { setTextareaValue(reworkArea, '请补充截图证据') })
await act(async () => { findButton(reviewModal, 'board.rework.submit').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('rework posts the comment to /rework',
  boardStore.sent.some(entry => entry !== null && typeof entry === 'object' && entry.rework === 'task_r' && entry.comment === '请补充截图证据'),
  JSON.stringify(boardStore.sent.filter(entry => entry !== null && typeof entry === 'object' && entry.rework)))
await act(async () => { boardContainer.querySelector('.dshc-dm-backdrop').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })

// 有未终结后继任务：仍先确认并填交接说明，二次确认后才 POST。
await act(async () => {
  boardStore.notify({
    tasks: boardTasks.map(row => (row.id === 'task_r' ? { ...row, hasPendingDependents: true } : row)),
    counts: { review: 1, done: 1 }, pendingDispatch: null,
  })
})
await act(async () => { cardEl('task_r').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
const dependentModal = boardContainer.querySelector('.dshc-dm')
const acceptsBeforeDependent = boardStore.sent.filter(entry => entry !== null && typeof entry === 'object' && entry.accept === 'task_r').length
await act(async () => { findButton(dependentModal, 'board.action.accept').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('accept with pending dependents still asks for confirmation and a handoff note',
  dependentModal.textContent.includes('board.accept.confirm')
  && dependentModal.querySelector('.dshc-dm-confirm textarea') !== null)
check('dependent accept does not post before the second click',
  boardStore.sent.filter(entry => entry !== null && typeof entry === 'object' && entry.accept === 'task_r').length === acceptsBeforeDependent)
await act(async () => { findButton(dependentModal, 'board.accept.ok').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('confirming a dependent accept posts /accept',
  boardStore.sent.filter(entry => entry !== null && typeof entry === 'object' && entry.accept === 'task_r').length === acceptsBeforeDependent + 1)
await act(async () => { boardContainer.querySelector('.dshc-dm-backdrop').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {
  boardStore.notify({ tasks: boardTasks, counts: { review: 1, done: 1 }, pendingDispatch: null })
})

// No drag/drop: cards are not draggable, and the only status action is cancel (human route).
const cardP = boardContainer.querySelectorAll('.dshc-board-card')[0]
check('board cards are not draggable (no status drag)', cardP.getAttribute('draggable') === null)
const patchesBefore = boardStore.sent.filter(entry => entry !== null && typeof entry === 'object' && entry.boardPatch).length
const cancelButton = cardP.querySelector('.dshc-board-card-actions button[data-action="cancel"]')
check('board card offers an icon cancel action', cancelButton !== null && cancelButton.getAttribute('aria-label') === 'board.action.cancel')
await act(async () => { cancelButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('cancel calls POST /commander/tasks/:id/cancel',
  boardStore.sent.some(entry => entry !== null && typeof entry === 'object' && entry.cancel !== undefined),
  JSON.stringify(boardStore.sent.filter(entry => entry !== null && typeof entry === 'object' && entry.cancel)))
check('board no longer renders action toasts', boardContainer.querySelector('.dshc-board-toast') === null)
check('no board PATCH was sent by the card', boardStore.sent.filter(entry => entry !== null && typeof entry === 'object' && entry.boardPatch).length === patchesBefore)

// Trash tab + restore.
const trashTab = [...boardContainer.querySelectorAll('button')].find(button => button.textContent.startsWith('board.tab.trash'))
await act(async () => { trashTab.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
await act(async () => {})
check('trash tab renders the archive stream', boardContainer.querySelectorAll('.dshc-archive-card').length === 2,
  String(boardContainer.querySelectorAll('.dshc-archive-card').length))
check('trash requests the first archive batch with the page size',
  boardStore.archiveQueries.at(-1)?.limit === 60,
  JSON.stringify(boardStore.archiveQueries.at(-1)))
check('trash shows filters and stats', boardContainer.querySelectorAll('.dshc-archive-chip').length === 3
  && boardContainer.textContent.includes('board.trash.stats.total')
  && boardContainer.textContent.includes('board.trash.stats.recent'))
const archivedChip = [...boardContainer.querySelectorAll('.dshc-archive-chip')].find(button => button.textContent === 'board.trash.status.archived')
await act(async () => { archivedChip.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('trash status filter is sent to the Host', boardStore.archiveQueries.at(-1)?.status === 'archived',
  JSON.stringify(boardStore.archiveQueries.at(-1)))
const archivedCard = boardContainer.querySelector('.dshc-archive-card[data-status="archived"]')
const cancelledCard = boardContainer.querySelector('.dshc-archive-card[data-status="cancelled"]')
check('trash offers restore for archived tasks', archivedCard?.querySelector('.dshc-archive-restore') != null)
check('trash offers restore for cancelled tasks', cancelledCard?.querySelector('.dshc-archive-restore') != null)
const restoreCalls = () => boardStore.sent.filter(entry => entry !== null && typeof entry === 'object' && entry.restore !== undefined)
const restoresBefore = restoreCalls().length
await act(async () => { archivedCard.querySelector('.dshc-archive-restore').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('first restore click asks for confirmation instead of calling the Host',
  restoreCalls().length === restoresBefore
    && archivedCard.querySelector('.dshc-archive-confirm') !== null
    && archivedCard.textContent.includes('board.trash.restoreConfirm'))
const confirmRestore = archivedCard.querySelector('.dshc-archive-confirm [data-action="restore-confirm"]')
check('restore confirmation exposes the confirm action', confirmRestore !== null)
await act(async () => { confirmRestore.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('second restore confirmation calls the Host route',
  restoreCalls().length === restoresBefore + 1 && restoreCalls().at(-1)?.restore === 'tr_1')

// Header no longer carries a back button (removed by design).
check('board header has no back button', [...boardContainer.querySelectorAll('button')].every(button => button.textContent !== 'board.back'))

// ---- production dictionary render: no raw key literals (task-63) ----------
const boardZhContainer = document.createElement('div')
const boardZhRoot = createRoot(boardZhContainer)
await act(async () => {
  boardZhRoot.render(React.createElement(board.component, { ...board.options.inject(), store: boardStore, t: zhT }))
})
check('board zh render has no raw i18n keys', !RAW_KEY_LITERAL.test(boardZhContainer.textContent ?? ''))
check('board zh render shows localized headings/columns',
  boardZhContainer.textContent.includes('看板')
  && boardZhContainer.textContent.includes('待派发')
  && boardZhContainer.textContent.includes('待运行')
  && boardZhContainer.textContent.includes('运行中')
  && boardZhContainer.textContent.includes('已验收')
  && boardZhContainer.textContent.includes('P2'))
const zhReviewCard = [...boardZhContainer.querySelectorAll('.dshc-board-card')].find(card => card.textContent.includes('待验收任务'))
await act(async () => { zhReviewCard.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
const zhDrawer = boardZhContainer.querySelector('.dshc-dm')
check('task modal zh render has no raw i18n keys', !RAW_KEY_LITERAL.test(zhDrawer?.textContent ?? ''))
const zhTitle = zhDrawer?.querySelector('.dshc-dm-title-input')
const zhHeaderStatus = zhDrawer?.querySelector('.dshc-dm-head .dshc-d-status')
const zhLeftStatus = zhDrawer?.querySelector('.dshc-dm-meta .dshc-d-status')
const zhPriority = zhDrawer?.querySelector('.dshc-dm-priority')
check('task modal zh header is localized and keeps status in the left summary',
  zhTitle?.value === '待验收任务' && zhHeaderStatus === null && zhLeftStatus?.textContent?.trim() === '待验收'
    && zhDrawer?.textContent?.includes('HtDot') === true && zhPriority?.value === 'normal',
  JSON.stringify({ title: zhTitle?.value, headerStatus: zhHeaderStatus?.textContent ?? null, leftStatus: zhLeftStatus?.textContent, priority: zhPriority?.value }))
check('task modal zh feed labels are localized',
  zhDrawer?.textContent?.includes('派发') === true
  && zhDrawer.textContent.includes('人工改动')
  && zhDrawer.textContent.includes('依赖变更')
  && zhDrawer.textContent.includes('受阻'))
const zhReportEvent = zhDrawer?.querySelector('.dshc-dm-event[data-type="report"]')
await act(async () => { zhReportEvent?.querySelector('.dshc-dm-event-body')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
check('task modal zh report details are localized',
  zhReportEvent?.querySelector('.dshc-dm-details')?.textContent?.includes('报告摘要') === true
    && zhReportEvent?.textContent?.includes('本轮完成导出修复') === true
    && zhReportEvent?.textContent?.includes('导出按钮可见') === true,
  String(zhReportEvent?.querySelector('.dshc-dm-details')?.textContent?.slice(0, 160)))

// ---- 2026-12-07 需求（同需求自动成组）------------------------------------
// 独立挂载一份看板：两组需求 + 一个混合连通场景，避免改动前面既有夹具的卡片数/暗淡计数。
//   req_a / req_b：同需求、无依赖、无会话 → 仅「同需求」边。
//   mix_a / mix_b：同需求；mix_a 依赖 mix_dep，mix_dep 与 mix_sess 共享会话 → 需求+依赖+会话传递。
const reqTasks = [
  { id: 'req_a', title: '改：需求字段', status: 'proposed', workspaceId: 'ws_1', priority: 'high', updatedAt: 1, requirement: '任务板关联与需求层' },
  { id: 'req_b', title: '加：需求选择器', status: 'proposed', workspaceId: 'ws_1', priority: 'normal', updatedAt: 2, requirement: '任务板关联与需求层' },
  { id: 'req_out', title: '无关任务', status: 'proposed', workspaceId: 'ws_1', priority: 'normal', updatedAt: 3 },
  { id: 'mix_a', title: '改：需求关系边', status: 'running', workspaceId: 'ws_1', priority: 'high', updatedAt: 4, requirement: '权限校验与交付', dependsOn: ['mix_dep'], waitingFor: ['mix_dep'], ready: false },
  { id: 'mix_dep', title: '改：会话数据源', status: 'running', workspaceId: 'ws_1', priority: 'normal', updatedAt: 5, primarySessionId: 'sess_mix' },
  { id: 'mix_b', title: '测：需求混合链路', status: 'review', workspaceId: 'ws_1', priority: 'normal', updatedAt: 6, requirement: '权限校验与交付' },
  { id: 'mix_sess', title: '测：共享会话', status: 'review', workspaceId: 'ws_1', priority: 'normal', updatedAt: 7, primarySessionId: 'sess_mix' },
]
const reqStore = makeStore()
reqStore.notify({ tasks: reqTasks, workSessions: [] })
const reqBoardContainer = document.createElement('div')
document.body.appendChild(reqBoardContainer)
const reqBoardRoot = createRoot(reqBoardContainer)
await act(async () => {
  reqBoardRoot.render(React.createElement(board.component, { ...board.options.inject(), store: reqStore, t }))
})
const reqCard = id => reqBoardContainer.querySelector(`.dshc-board-card[data-task-id="${id}"]`)
check('requirement renders as a full identity row on the card, not a relation marker',
  reqCard('req_a').querySelector('.dshc-board-card-identity-row[data-kind="requirement"] .dshc-board-card-identity-text')?.textContent.includes('任务板关联与需求层')
  && reqCard('req_out').querySelector('.dshc-board-card-identity-row[data-kind="requirement"] .dshc-board-card-identity-text')?.textContent.includes('board.card.noRequirement')
  && reqBoardContainer.querySelectorAll('.dshc-rel-rail, .dshc-rel-seg').length === 0,
  reqCard('req_a').querySelector('.dshc-board-card-identity-row[data-kind="requirement"]')?.textContent ?? '')
check('requirement cards stay static until hover/focus',
  reqBoardContainer.querySelectorAll('.dshc-board-card[data-req-match="true"]').length === 0
  && reqBoardContainer.querySelectorAll('.dshc-board-card[data-card-dim="true"]').length === 0
  && reqBoardContainer.querySelectorAll('.dshc-board-card-identity-row').length === reqTasks.length * 2
  && reqBoardContainer.querySelectorAll('.dshc-board-card-top').length === reqTasks.length)
await act(async () => { reqCard('req_a').focus() })
check('two same-requirement tasks highlight as one group and dim the non-members',
  reqCard('req_a').getAttribute('data-req-match') === 'true'
  && reqCard('req_b').getAttribute('data-req-match') === 'true'
  && reqCard('req_a').getAttribute('data-session-match') === 'false'
  && reqCard('req_b').getAttribute('data-session-match') === 'false'
  && reqCard('mix_a').getAttribute('data-req-match') === 'false'
  && reqBoardContainer.querySelectorAll('.dshc-board-card[data-card-dim="true"]').length === 5,
  JSON.stringify({ a: reqCard('req_a').dataset, b: reqCard('req_b').dataset, dim: reqBoardContainer.querySelectorAll('.dshc-board-card[data-card-dim="true"]').length }))
await act(async () => { reqCard('req_a').blur() })
check('blur clears the requirement-only group',
  reqBoardContainer.querySelectorAll('.dshc-board-card[data-req-match="true"]').length === 0
  && reqBoardContainer.querySelectorAll('.dshc-board-card[data-card-dim="true"]').length === 0)
await act(async () => { reqCard('mix_a').focus() })
check('requirement focus also lights the dependency neighbour but keeps the session card dim',
  reqCard('mix_a').getAttribute('data-req-match') === 'true'
  && reqCard('mix_a').getAttribute('data-session-match') === 'false'
  && reqCard('mix_b').getAttribute('data-req-match') === 'true'
  && reqCard('mix_dep').getAttribute('data-session-match') === 'false'
  && reqCard('mix_dep').getAttribute('data-card-dim') === 'false'
  && reqCard('mix_sess').getAttribute('data-card-dim') === 'true'
  && reqBoardContainer.querySelectorAll('.dshc-board-card[data-card-dim="true"]').length === 4,
  JSON.stringify({
    a: reqCard('mix_a').dataset, b: reqCard('mix_b').dataset,
    dep: reqCard('mix_dep').dataset, sess: reqCard('mix_sess').dataset,
    dim: reqBoardContainer.querySelectorAll('.dshc-board-card[data-card-dim="true"]').length,
  }))
await act(async () => { reqCard('mix_a').blur() })
await act(async () => { reqCard('mix_dep').focus() })
check('session focus lights the dependency source and leaves the other requirement card dim',
  reqCard('mix_dep').getAttribute('data-session-match') === 'true'
  && reqCard('mix_sess').getAttribute('data-session-match') === 'true'
  && reqCard('mix_dep').getAttribute('data-req-match') === 'false'
  && reqCard('mix_a').getAttribute('data-card-dim') === 'false'
  && reqCard('mix_b').getAttribute('data-card-dim') === 'true'
  && reqBoardContainer.querySelectorAll('.dshc-board-card[data-card-dim="true"]').length === 4,
  JSON.stringify({
    dep: reqCard('mix_dep').dataset, sess: reqCard('mix_sess').dataset,
    a: reqCard('mix_a').dataset, dim: reqBoardContainer.querySelectorAll('.dshc-board-card[data-card-dim="true"]').length,
  }))
await act(async () => { reqCard('mix_dep').blur() })
// 明细：可查看/编辑需求，候选来自已有需求名；空串清空。
await act(async () => { reqCard('req_a').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
await act(async () => {})
const reqInput = reqBoardContainer.querySelector('.dshc-dm-req-input')
const reqOptions = [...reqBoardContainer.querySelectorAll('datalist option')].map(option => option.getAttribute('value'))
check('task modal shows and edits the requirement with existing-name options',
  reqInput !== null
  && reqInput.value === '任务板关联与需求层'
  && reqInput.getAttribute('maxlength') === '80'
  && reqOptions.includes('任务板关联与需求层')
  && reqOptions.includes('权限校验与交付'),
  JSON.stringify({ value: reqInput?.value, maxlength: reqInput?.getAttribute('maxlength'), options: reqOptions }))
if (reqInput !== null) {
  reqInput.value = '权限校验与交付'
  await act(async () => { reqInput.dispatchEvent(new window.Event('focusout', { bubbles: true })) })
  await act(async () => {})
}
const reqPatches = reqStore.sent.filter(item => item !== null && typeof item === 'object' && 'boardPatch' in item)
check('editing the requirement writes a board patch with the requirement field',
  reqPatches.length === 1
  && reqPatches[0].boardPatch.patch.field === 'requirement'
  && reqPatches[0].boardPatch.patch.value === '权限校验与交付',
  JSON.stringify(reqPatches))
await act(async () => { reqBoardRoot.unmount() })

// Overlay with the production dictionary: approval card + injected system messages.
const zhStore = makeStore()
zhStore.notify({
  tasks: [{ id: 'task_1', title: '导出任务', status: 'running', workspaceId: 'ws_1' }],
  workSessions: [{ sessionId: 'sess_1', taskId: 'task_1', title: '导出会话' }],
  messages: [
    { id: 'rep_1', role: 'user', text: '[session-reply] 订单导出开关已完成。\n---\ntaskId=task_1 sessionId=sess_1 turnId=4 seq=37 truncated=false', at: 1_760_000_000_000, order: 1 },
    { id: 'edit_1', role: 'user', text: '[board-edit] taskId=task_1 by=user\nstatus: review → blocked\n---\neditIds=edit_1 injectionKey=k1', at: 1_760_000_001_000, order: 2 },
  ],
})
await act(async () => {
  setSessionStatuses(new Map([['sess_1', { pendingInteraction: { ...approvalInstance, key: 'approval:zh', answerable: true } }]]))
})
const zhOverlayContainer = document.createElement('div')
const zhOverlayRoot = createRoot(zhOverlayContainer)
await act(async () => {
  zhOverlayRoot.render(React.createElement(overlay.component, { ...overlay.options.inject(), store: zhStore, t: zhT }))
})
await act(async () => {
  zhOverlayContainer.querySelector('.dshc-ball').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
})
await act(async () => {})
check('overlay zh render has no raw i18n keys', !RAW_KEY_LITERAL.test(zhOverlayContainer.textContent ?? ''))
check('approval card is localized',
  zhOverlayContainer.textContent.includes('工作会话审批')
  && zhOverlayContainer.textContent.includes('允许')
  && zhOverlayContainer.textContent.includes('拒绝'))
check('injected system messages are localized cards',
  zhOverlayContainer.textContent.includes('工作会话汇报')
  && zhOverlayContainer.textContent.includes('看板改动'))
check('C sheet is localized', zhOverlayContainer.textContent.includes('需要你处理') && zhOverlayContainer.textContent.includes('仅在界面处理') && zhOverlayContainer.textContent.includes('暂时收起'))
await act(async () => { setSessionStatuses(new Map()) })

// ---- 会话行三态：ready / pending / missing ---------------------------------
const titleStore = makeStore()
const titleTasks = [
  { id: 'title_ready', title: '标题已加载', status: 'proposed', workspaceId: 'ws_1', priority: 'normal', updatedAt: 3, primarySessionId: 'sess_ready_1234', primarySessionTitle: '完整会话标题', primarySessionTitleState: 'ready' },
  { id: 'title_pending', title: '标题加载中', status: 'proposed', workspaceId: 'ws_1', priority: 'normal', updatedAt: 2, primarySessionId: 'sess_pending_8b9e', primarySessionTitleState: 'pending' },
  { id: 'title_missing', title: '标题不可用', status: 'proposed', workspaceId: 'ws_1', priority: 'normal', updatedAt: 1, primarySessionId: 'sess_missing_9d3a', primarySessionTitleState: 'missing' },
]
titleStore.notify({ tasks: titleTasks, counts: { proposed: 3 }, pendingDispatch: null })
const titleContainer = document.createElement('div')
document.body.appendChild(titleContainer)
const titleRoot = createRoot(titleContainer)
await act(async () => {
  titleRoot.render(React.createElement(board.component, { ...board.options.inject(), store: titleStore, t }))
})
await act(async () => {})
const titleCard = id => titleContainer.querySelector(`.dshc-board-card[data-task-id="${id}"]`)
const sessionText = id => titleCard(id)?.querySelector('.dshc-board-card-identity-row[data-kind="session"] .dshc-board-card-identity-text')
check('session row renders ready title',
  sessionText('title_ready')?.textContent === '完整会话标题'
  && sessionText('title_ready')?.getAttribute('data-session-title-state') === 'ready'
  && titleCard('title_ready')?.querySelector('.dshc-board-card-identity-row[data-kind="session"]')?.getAttribute('title') === 'board.card.sessionNameHint')
check('session row renders pending as loading, not a final short id',
  sessionText('title_pending')?.textContent === 'board.card.sessionTitlePending'
  && sessionText('title_pending')?.getAttribute('data-session-title-state') === 'pending'
  && titleCard('title_pending')?.querySelector('.dshc-board-card-identity-row[data-kind="session"]')?.getAttribute('title') === 'board.card.sessionTitlePendingHint')
check('session row renders missing as last4 with full id in tooltip',
  sessionText('title_missing')?.textContent === '#9d3a'
  && sessionText('title_missing')?.getAttribute('data-session-title-state') === 'missing'
  && titleCard('title_missing')?.querySelector('.dshc-board-card-identity-row[data-kind="session"]')?.getAttribute('title') === 'board.card.sessionMissingHint')
await act(async () => { titleRoot.unmount() })
await act(async () => { zhOverlayRoot.unmount() })
await act(async () => { boardZhRoot.unmount() })
await act(async () => { root.unmount() })
await act(async () => { boardRoot.unmount() })
await act(async () => { settingsRoot.unmount() })
for (const dispose of effectDisposers) {
  try { dispose() } catch { /* best effort */ }
}
window.close()

const failed = results.filter(result => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length === 0 ? 0 : 1)
