#!/usr/bin/env node
/**
 * Board motion harness (jsdom): mounts the real client bundle's `main` board,
 * stubs deterministic layout + WAAPI, then drives real status-store updates and
 * asserts:
 *   - cross-column move creates 1 ghost + 1 target slot; it lands and cleans up;
 *   - same-column reorder produces FLIP + z-index sort marker, no ghost;
 *   - rapid status changes keep at most one ghost per card and end clean;
 *   - prefers-reduced-motion takes the instant path with no ghost/target slot;
 *   - transaction timings (jsdom only) are collected for p50/p95 reporting.
 *
 * Usage:
 *   pnpm --filter dsh-commander build
 *   DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
 *     node packages/dsh-commander/tests/client/harness/board-motion.mjs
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
    console.error(`[board-motion] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-motion] install react/react-dom/jsdom in a scratch dir and set DSH_COMMANDER_HARNESS_MODULES=<dir>, see README.md')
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
try { globalThis.navigator = window.navigator } catch { /* Node exposes a read-only navigator */ }
for (const key of ['Node', 'Element', 'HTMLElement', 'HTMLTextAreaElement', 'HTMLInputElement', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent']) {
  if (window[key] !== undefined) globalThis[key] = window[key]
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = load('react')
const { createRoot } = load('react-dom/client')
const { act } = React
const jsxRuntime = load('react/jsx-runtime')

// React 19's legacy input-event polyfill is not used here, but the board bundle
// shares the same entry; keep the same guard as interact.mjs.
if (typeof window.HTMLElement.prototype.attachEvent !== 'function') window.HTMLElement.prototype.attachEvent = () => {}
if (typeof window.HTMLElement.prototype.detachEvent !== 'function') window.HTMLElement.prototype.detachEvent = () => {}
window.document.attachEvent = () => {}
window.document.detachEvent = () => {}

// ---- deterministic layout + WAAPI ---------------------------------------
const COLUMN_LEFT = { proposed: 20, running: 240, blocked: 460, review: 680, done: 900 }
function makeRect(left, top, width, height) {
  return {
    left, top, width, height, right: left + width, bottom: top + height, x: left, y: top,
    toJSON() { return this },
  }
}
window.Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
  if (this.classList?.contains('dshc-board-flight-card') || this.classList?.contains('dshc-board-exit-card')) {
    return makeRect(
      Number.parseFloat(this.style.left || '0') || 0,
      Number.parseFloat(this.style.top || '0') || 0,
      Number.parseFloat(this.style.width || '180') || 180,
      Number.parseFloat(this.style.height || '96') || 96,
    )
  }
  if (this.classList?.contains('dshc-board-card')) {
    const column = this.closest('.dshc-board-column')?.dataset.column
    const siblings = this.parentElement === null
      ? []
      : [...this.parentElement.children].filter(child => child.classList.contains('dshc-board-card'))
    const index = Math.max(0, siblings.indexOf(this))
    return makeRect(COLUMN_LEFT[column] ?? 0, 8 + index * 110, 180, 96)
  }
  if (this.classList?.contains('dshc-board')
    || this.classList?.contains('dshc-board-flight-layer')
    || this.classList?.contains('dshc-board-columns-wrap')) {
    return makeRect(0, 0, 1200, 800)
  }
  if (this.classList?.contains('dshc-board-column-body') || this.classList?.contains('dshc-board-column')) {
    return makeRect(0, 0, 180, 700)
  }
  return makeRect(0, 0, 0, 0)
}

let animationSeq = 0
window.Element.prototype.animate = function animate(_frames, options) {
  const duration = typeof options === 'number' ? options : Number(options?.duration ?? 0)
  const delay = typeof options === 'number' ? 0 : Number(options?.delay ?? 0)
  const animation = {
    id: ++animationSeq,
    playState: 'running',
    currentTime: 0,
    effect: { getComputedTiming: () => ({ delay, duration, endTime: delay + duration }) },
    onfinish: null,
    oncancel: null,
    cancel() {
      if (this.playState === 'idle') return
      this.playState = 'idle'
      this.oncancel?.()
    },
    finish() {
      if (this.playState !== 'running') return
      this.playState = 'finished'
      this.onfinish?.()
    },
  }
  setTimeout(() => {
    if (animation.playState === 'running') animation.finish()
  }, delay + duration + 5)
  return animation
}

window.matchMedia = function matchMedia() {
  return {
    matches: false,
    media: '',
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent() { return false },
  }
}

// ---- load the built client bundle ---------------------------------------
const registrations = []
const effectDisposers = []
const ctx = {
  slots: {
    inject(_name, register) { return register() },
    register(options, component) { registrations.push({ options, component }); return () => {} },
  },
  effect(callback) { const dispose = callback(); if (typeof dispose === 'function') effectDisposers.push(dispose); return dispose },
  get() { return undefined },
}
let loaded = null
window.__ModuleLoader__ = { load(options) { loaded = options } }
// eslint-disable-next-line no-new-func
new Function('window', readFileSync(clientPath, 'utf8'))(window)
const primitivesStub = { MarkdownText: ({ text }) => React.createElement('div', { className: 'markdown' }, text) }
const moduleExports = loaded.factory(id => {
  if (id === 'react') return React
  if (id === 'react/jsx-runtime') return jsxRuntime
  if (id === '@deepseek-ai/dsh-client-ui-primitives') return primitivesStub
  throw new Error(`unexpected require: ${id}`)
})
moduleExports.apply(ctx)
const board = registrations.find(entry => entry.options.name === 'main')
if (board === undefined) {
  console.error('[board-motion] main board slot not registered')
  process.exit(3)
}
const t = key => key

// ---- fake store ---------------------------------------------------------
function task(id, status, createdAt, extra = {}) {
  return {
    id, title: `任务 ${id}`, status, workspaceId: 'ws_1', priority: 'normal',
    createdAt, statusEnteredAt: createdAt, updatedAt: createdAt, round: 1, lastActivityAt: createdAt, ...extra,
  }
}
function baseTasks() {
  return [
    task('task_p', 'proposed', 1),
    task('task_q', 'queued', 2),
    task('task_a', 'running', 3),
    task('task_b', 'blocked', 4),
    task('task_r', 'review', 5),
    task('task_r2', 'review', 6),
    task('task_d', 'done', 7),
    task('task_e', 'running', 8),
    task('task_f', 'running', 9),
  ]
}
function baseView(tasks) {
  return {
    rev: 1,
    connection: 'live',
    binding: { sessionId: 'sess_1', workspaceId: 'ws_1', workspacePath: '/tmp/htdot', model: { provider: 'p', model: 'm' } },
    commanderStatus: 'bound',
    panel: 'present',
    counts: {},
    workspaces: [{ id: 'ws_1', name: 'HtDot', path: '/tmp/htdot', allowed: true, summary: '电商后台', policy: 'inherit' }],
    tasks,
    workSessions: [],
    pendingDispatch: null,
    messages: [],
    busy: false,
    lastTurnId: 0,
    lastEventAt: 0,
    ui: { theme: 'follow', entryPosition: 'br' },
    sending: false,
    notice: null,
    config: null,
    configLoaded: true,
  }
}
function makeStore(tasks) {
  let view = baseView(tasks)
  const listeners = new Set()
  return {
    getSnapshot: () => view,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
    notify(next) {
      view = { ...view, ...next, rev: view.rev + 1 }
      for (const listener of listeners) listener()
    },
    start() {}, dispose() {}, refresh: async () => {},
    send: async () => ({ ok: true }),
    sendInjection: async () => ({ ok: true }),
    saveConfig: async () => ({ ok: true, data: {} }),
    saveWorkspaces: async () => ({ ok: true, data: [] }),
    testJev: async () => ({ ok: true, data: {} }),
    patchBoardTask: async () => ({ ok: true, data: {} }),
    archiveTask: async () => ({ ok: true, data: {} }),
    cancelTask: async () => ({ ok: true, data: {} }),
    restoreTask: async () => ({ ok: true, data: {} }),
    acceptTask: async () => ({ ok: true, data: {} }),
    reworkTask: async () => ({ ok: true, data: {} }),
    repairTaskReply: async () => ({ ok: true, data: {} }),
    loadArchive: async () => ({ ok: true, data: { tasks: [], nextCursor: null, total: 0, summary: {}, months: [] } }),
    getTaskDetail: async taskId => ({ ok: true, data: { task: { id: taskId } } }),
    listSessions: async () => ({ ok: true, data: { truncated: false, sessions: [] } }),
    bind: async () => ({ ok: true, data: {} }),
    loadConfig: async () => {},
    onEvent: () => () => {},
  }
}

const results = []
function check(name, condition, detail) {
  results.push({ name, ok: Boolean(condition), detail })
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const byId = (container, id) => container.querySelector(`.dshc-board-card[data-task-id="${id}"]`)
const ghosts = container => container.querySelectorAll('.dshc-board-flight-card').length
const targets = container => container.querySelectorAll('.dshc-board-card[data-motion-target="true"]').length
const animated = container => container.querySelectorAll('.dshc-board-card[data-motion="true"]').length

async function mount(store) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(React.createElement(board.component, { ...board.options.inject(), store, t }))
  })
  return { container, root }
}

async function updateTasks(store, tasks) {
  await act(async () => { store.notify({ tasks }) })
}

const initialTasks = baseTasks()
const store = makeStore(initialTasks)
const { container, root } = await mount(store)
check('board renders five columns', container.querySelectorAll('.dshc-board-column').length === 5)
check('board renders all initial cards', container.querySelectorAll('.dshc-board-card').length === initialTasks.length)
check('flight layer is mounted inside the board', container.querySelector('.dshc-board > .dshc-board-flight-layer') !== null)

// ---- cross-column move ---------------------------------------------------
const movedTasks = initialTasks.map(row => (row.id === 'task_a' ? { ...row, status: 'review' } : row))
await updateTasks(store, movedTasks)
const rootBoard = container.querySelector('.dshc-board')
check('cross-column move creates exactly one ghost', ghosts(container) === 1, String(ghosts(container)))
check('cross-column move reserves one target slot', targets(container) === 1, String(targets(container)))
check('cross-column move marks motion active', rootBoard?.getAttribute('data-motion-active') === 'true')
check('cross-column move uses full mode', rootBoard?.getAttribute('data-motion-mode') === 'full', rootBoard?.getAttribute('data-motion-mode') ?? '')
check('cross-column move FLIPs source/target neighbours', animated(container) > 0, String(animated(container)))
check('cross-column target slot is the moved card',
  byId(container, 'task_a')?.getAttribute('data-motion-target') === 'true')
const lastMs = Number(rootBoard?.getAttribute('data-motion-last-ms') ?? 'NaN')
check('cross-column transaction records a duration', Number.isFinite(lastMs) && lastMs >= 0, String(lastMs))
await sleep(500)
check('cross-column ghost is removed after landing', ghosts(container) === 0, String(ghosts(container)))
check('cross-column target slot is revealed after landing', targets(container) === 0, String(targets(container)))
check('cross-column card ended in the review column',
  byId(container, 'task_a')?.closest('.dshc-board-column')?.getAttribute('data-column') === 'review')
check('cross-column motion active flag is cleared', rootBoard?.getAttribute('data-motion-active') === 'false')

// ---- same-column reorder ------------------------------------------------
await updateTasks(store, baseTasks())
await sleep(450)
// 列内排序键是 statusEnteredAt（进入待验收的时间）：把 r2 的进入时间改早 → 它移到 r 之后。
const reordered = initialTasks.map(row => (row.id === 'task_r2' ? { ...row, statusEnteredAt: 4 } : row))
await updateTasks(store, reordered)
check('same-column reorder creates no flight ghost', ghosts(container) === 0, String(ghosts(container)))
check('same-column reorder FLIPs the affected cards', animated(container) >= 2, String(animated(container)))
check('same-column reorder lifts exactly one card',
  container.querySelectorAll('.dshc-board-card[data-motion-sort="true"]').length === 1,
  String(container.querySelectorAll('.dshc-board-card[data-motion-sort="true"]').length))
check('same-column reorder keeps status-entered-desc order',
  [...container.querySelectorAll('.dshc-board-column[data-column="review"] .dshc-board-card')]
    .map(element => element.getAttribute('data-task-id')).join(',') === 'task_r,task_r2')
await sleep(350)
check('same-column reorder cleans motion attributes', animated(container) === 0, String(animated(container)))

// ---- rapid latest-wins --------------------------------------------------
await updateTasks(store, baseTasks())
await sleep(450)
const rapidStatuses = ['review', 'blocked', 'done', 'running', 'review']
const rapidMarks = []
for (const status of rapidStatuses) {
  await updateTasks(store, baseTasks().map(row => (row.id === 'task_a' ? { ...row, status } : row)))
  rapidMarks.push(ghosts(container))
  await sleep(60)
}
check('rapid switching never stacks more than one ghost', rapidMarks.every(count => count <= 1), JSON.stringify(rapidMarks))
await sleep(650)
check('rapid switching lands on the final column',
  byId(container, 'task_a')?.closest('.dshc-board-column')?.getAttribute('data-column') === 'review')
check('rapid switching leaves no ghost', ghosts(container) === 0, String(ghosts(container)))
check('rapid switching leaves no hidden target slot', targets(container) === 0, String(targets(container)))
check('rapid switching keeps exactly one DOM node for the card',
  container.querySelectorAll('.dshc-board-card[data-task-id="task_a"]').length === 1,
  String(container.querySelectorAll('.dshc-board-card[data-task-id="task_a"]').length))

// ---- transaction timing sample (jsdom; planner + DOM setup only) ---------
const timingSamples = []
for (let index = 0; index < 24; index += 1) {
  await updateTasks(store, baseTasks().map(row => (
    row.id === 'task_e' ? { ...row, status: index % 2 === 0 ? 'blocked' : 'running' } : row
  )))
  const value = Number(container.querySelector('.dshc-board')?.getAttribute('data-motion-last-ms') ?? 'NaN')
  if (Number.isFinite(value)) timingSamples.push(value)
  await sleep(260)
}
timingSamples.sort((left, right) => left - right)
const p50 = timingSamples[Math.floor(timingSamples.length * 0.5)] ?? 0
const p95 = timingSamples[Math.floor(timingSamples.length * 0.95)] ?? 0
console.log(`[board-motion] jsdom transaction n=${String(timingSamples.length)} p50=${p50.toFixed(3)}ms p95=${p95.toFixed(3)}ms`)

// ---- prefers-reduced-motion: instant path -------------------------------
await act(async () => { root.unmount() })
window.matchMedia = function matchMedia() {
  return {
    matches: true,
    media: '(prefers-reduced-motion: reduce)',
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent() { return false },
  }
}
const reducedStore = makeStore(baseTasks())
const reduced = await mount(reducedStore)
await updateTasks(reducedStore, baseTasks().map(row => (row.id === 'task_a' ? { ...row, status: 'review' } : row)))
check('reduced motion creates no ghost', ghosts(reduced.container) === 0, String(ghosts(reduced.container)))
check('reduced motion creates no target slot', targets(reduced.container) === 0, String(targets(reduced.container)))
check('reduced motion reports instant mode',
  reduced.container.querySelector('.dshc-board')?.getAttribute('data-motion-mode') === 'instant',
  reduced.container.querySelector('.dshc-board')?.getAttribute('data-motion-mode') ?? '')
check('reduced motion still lands in the target column',
  byId(reduced.container, 'task_a')?.closest('.dshc-board-column')?.getAttribute('data-column') === 'review')
await act(async () => { reduced.root.unmount() })

const failed = results.filter(item => !item.ok)
for (const item of results) {
  if (!item.ok && item.detail !== undefined) console.log(`  ${item.name}: ${item.detail}`)
}
console.log(`\n${failed.length === 0 ? 'ALL PASS' : `${String(failed.length)} FAILED`} · ${String(results.length)} checks`)
process.exit(failed.length === 0 ? 0 : 1)
