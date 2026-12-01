#!/usr/bin/env node
/**
 * 悬停气泡六列计数 harness（针对构建产物 `lib/window.js`）。
 *
 * 锁本轮的验收点：
 *   - 悬停唤起的快捷输入气泡里出现 6 列颜色徽标；0 的列不渲染（无任务时整行不显示）；
 *   - 快照 tasks 为空 → SSE `task.updated` 增量到达后计数实时更新（复用唯一 SSE）；
 *   - 点数字 POST `/commander/native/board { column }` 并 `invoke('focus_dsh')`，
 *     然后收起气泡（不是只改壳内状态）；
 *   - 颜色映射：六列选择器都在窗口样式里。
 *
 * Requires react/react-dom/jsdom via `DSH_COMMANDER_HARNESS_MODULES` (see README).
 * Usage: node counts.mjs
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const windowPath = resolve(here, '../../../lib/window.js')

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
  console.error(`[counts] missing optional dependency "jsdom": ${error.message}`)
  process.exit(2)
}

const results = []
function check(name, condition, detail) {
  results.push({ name, ok: Boolean(condition) })
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}

const source = readFileSync(windowPath, 'utf8')
const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', {
  runScripts: 'dangerously',
  url: 'http://127.0.0.1:55113/',
  pretendToBeVisual: true,
})
const { window } = dom
window.__COMMANDER_SHELL__ = { token: 'harness', locale: 'zh', role: 'bubble' }

const snapshot = {
  ok: true,
  rev: 1,
  binding: { sessionId: 'sess_1', workspaceId: 'ws_1' },
  commanderStatus: 'bound',
  panel: 'absent',
  counts: {},
  workspaces: [],
  tasks: [],
  pendingDispatch: null,
  workSessions: [],
  messages: [],
  commanderBusy: false,
  commanderActivity: null,
  lastTurnId: 2,
  lastEventAt: 0,
  nativeShell: 'running',
  rotation: null,
  formerCommanders: [],
}
const requests = []
window.fetch = async (url, init = {}) => {
  requests.push({ url: String(url), method: init.method ?? 'GET', body: init.body ?? null })
  if (String(url).includes('/commander/config')) return { ok: true, status: 200, json: async () => ({ rev: 1, config: {} }) }
  if (String(url).includes('/commander/native/approvals')) return { ok: true, status: 200, json: async () => ({ approvals: [] }) }
  if (String(url).includes('/commander/native/questions')) return { ok: true, status: 200, json: async () => ({ questions: [] }) }
  return { ok: true, status: 200, json: async () => snapshot }
}

class FakeEventSource {
  static all = []
  constructor() {
    this.readyState = 0
    this.listeners = new Map()
    FakeEventSource.all.push(this)
    window.__eventSource = this
  }
  addEventListener(name, listener) { this.listeners.set(name, listener) }
  close() { this.readyState = 2 }
}
window.EventSource = FakeEventSource

const listeners = new Map()
const invokes = []
window.__TAURI__ = {
  core: {
    invoke: async (command, args) => {
      invokes.push({ command, args })
      if (command === 'set_quick_input' && args?.open === false) {
        listeners.get('commander:quick-input')?.({ payload: false })
      }
    },
  },
  window: { getCurrentWindow: () => ({ startDragging: async () => {} }) },
  event: {
    listen: async (name, callback) => { listeners.set(name, callback); return () => {} },
  },
}
window.Element.prototype.animate = function animate() {
  return {
    playState: 'running',
    finished: Promise.resolve(),
    cancel() { this.playState = 'cancelled' },
  }
}

window.eval(source)

const sleep = ms => new Promise(resolvePromise => setTimeout(resolvePromise, ms))
async function waitFor(predicate) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (predicate()) return true
    await sleep(20)
  }
  return false
}
const doc = window.document
const bar = () => doc.querySelector('.dshcn-quick-bar')
const badges = () => [...doc.querySelectorAll('.dshcn-count-badge')]
const badgeOf = column => badges().find(node => node.getAttribute('data-column') === column)

function emitQuick(open) {
  const listener = listeners.get('commander:quick-input')
  if (listener === undefined) throw new Error('commander:quick-input listener missing')
  listener({ payload: open })
}
let rev = 1
function pushTask(task) {
  rev += 1
  const listener = window.__eventSource?.listeners.get('task.updated')
  if (listener === undefined) throw new Error('task.updated listener missing')
  listener({ data: JSON.stringify({ task, rev }), lastEventId: String(rev) })
}

check('bubble page opens exactly one EventSource', await waitFor(() => FakeEventSource.all.length === 1), String(FakeEventSource.all.length))
check('quick-input listener is wired', await waitFor(() => listeners.has('commander:quick-input')), String(listeners.size))

emitQuick(true)
check('hover opens the quick input', await waitFor(() => bar() !== null), bar()?.className ?? 'null')
check('no task → no empty count badges', badges().length === 0, String(badges().length))

const styleText = doc.querySelector('style')?.textContent ?? ''
const mapped = ['proposed', 'queued', 'running', 'blocked', 'review', 'done']
  .filter(column => styleText.includes(`.dshcn-count-badge[data-column="${column}"]`))
check('six column colors are mapped in the window styles', mapped.length === 6, mapped.join(','))

pushTask({ id: 't_draft', status: 'draft' })
pushTask({ id: 't_proposed', status: 'proposed' })
pushTask({ id: 't_queued', status: 'queued' })
pushTask({ id: 't_running', status: 'running' })
pushTask({ id: 't_blocked', status: 'blocked' })
pushTask({ id: 't_review', status: 'review' })
pushTask({ id: 't_done', status: 'done' })
pushTask({ id: 't_cancelled', status: 'cancelled' })
check('SSE tasks render 6 column badges', await waitFor(() => badges().length === 6), badges().map(node => node.getAttribute('data-column')).join(','))
check('draft+proposed merge into 待派发 = 2', badgeOf('proposed')?.textContent === '2', badgeOf('proposed')?.textContent ?? 'missing')
check('cancelled never gets a badge', badgeOf('cancelled') === undefined)

pushTask({ id: 't_running', status: 'done' })
check('a column that drops to 0 disappears', await waitFor(() => badgeOf('running') === undefined), badges().map(node => node.getAttribute('data-column')).join(','))
check('done count follows the same SSE update', await waitFor(() => badgeOf('done')?.textContent === '2'), badgeOf('done')?.textContent ?? 'missing')

badgeOf('done')?.click()
check(
  'clicking a number POSTs the column to the Host board route',
  await waitFor(() => requests.some(row => row.method === 'POST' && row.url === '/commander/native/board')),
  requests.filter(row => row.method === 'POST').map(row => row.url).join(','),
)
const post = requests.find(row => row.method === 'POST' && row.url === '/commander/native/board')
check('board request body carries the clicked column', post?.body === JSON.stringify({ column: 'done' }), post?.body ?? 'missing')
check('clicking also brings the DSH window to the front', await waitFor(() => invokes.some(row => row.command === 'focus_dsh')), invokes.map(row => row.command).join(','))
check('quick input closes after opening the board', await waitFor(() => bar() === null), bar()?.className ?? 'null')
check('still exactly one EventSource after the click', FakeEventSource.all.length === 1, String(FakeEventSource.all.length))

window.close()
const failed = results.filter(result => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length === 0 ? 0 : 1)
