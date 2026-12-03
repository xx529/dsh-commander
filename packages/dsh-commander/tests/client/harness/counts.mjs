#!/usr/bin/env node
/**
 * 悬停气泡五列计数 harness（方案 A 玉衡胶囊 + 壳内任务面板）。
 *
 * 锁本轮验收：
 *   - 五枚胶囊（3px 色脊 + 数字），0 的列不渲染；左侧标题默认「任务 N」、悬停切列名；
 *   - queued 并入运行中：running 胶囊数字 = queued + running；
 *   - 气泡高度：空 76 / 常规 124 / 五列 3 位数 150；
 *   - 点胶囊 → invoke('open_board', {column})，不 POST /commander/native/board、不 invoke('focus_dsh')；
 *   - SSE `task.updated` 实时更新计数、0 列消失；
 *   - 全程每窗 1 条 EventSource。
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
const source = readFileSync(windowPath, 'utf8')

const results = []
function check(name, condition, detail) {
  results.push({ name, ok: Boolean(condition) })
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function waitFor(predicate, attempts = 100) {
  for (let i = 0; i < attempts; i += 1) {
    if (predicate()) return true
    await sleep(20)
  }
  return false
}

const BASE_TASKS = [
  { id: 't_prop', status: 'draft' },
  { id: 't_q1', status: 'queued' },
  { id: 't_q2', status: 'queued' },
  { id: 't_r1', status: 'running' },
  { id: 't_r2', status: 'running' },
  { id: 't_r3', status: 'running' },
  { id: 't_v1', status: 'review' },
  { id: 't_d1', status: 'done' },
  { id: 't_d2', status: 'done' },
]

function snapshotWith(tasks) {
  return {
    ok: true,
    rev: 1,
    binding: { sessionId: 'sess_1', workspaceId: 'ws_1' },
    commanderStatus: 'bound',
    panel: 'absent',
    counts: {},
    workspaces: [],
    tasks,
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
}

function createWorld(tasks) {
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', {
    runScripts: 'dangerously',
    url: 'http://127.0.0.1:55113/',
    pretendToBeVisual: true,
  })
  const { window } = dom
  window.__COMMANDER_SHELL__ = { token: 'harness', locale: 'zh', role: 'bubble' }
  const snapshot = snapshotWith(tasks)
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
    return { playState: 'running', finished: Promise.resolve(), cancel() { this.playState = 'cancelled' } }
  }

  window.eval(source)
  const doc = window.document
  const emitQuick = (open) => {
    const listener = listeners.get('commander:quick-input')
    if (listener === undefined) throw new Error('commander:quick-input listener missing')
    listener({ payload: open })
  }
  let rev = 1
  const pushTask = (task) => {
    rev += 1
    const listener = window.__eventSource?.listeners.get('task.updated')
    if (listener === undefined) throw new Error('task.updated listener missing')
    listener({ data: JSON.stringify({ task, rev }), lastEventId: String(rev) })
  }
  const heights = () => invokes.filter(row => row.command === 'set_bubble_height').map(row => row.args?.height)
  return { window, doc, requests, invokes, listeners, FakeEventSource, emitQuick, pushTask, heights }
}

// ---- 常规数据 --------------------------------------------------------------
{
  const world = createWorld(BASE_TASKS)
  const { window, doc, requests, invokes, FakeEventSource, emitQuick, pushTask, heights } = world
  const caps = () => [...doc.querySelectorAll('.dshcn-cap')]
  const head = () => doc.querySelector('.dshcn-count-head')?.textContent ?? ''

  check('bubble page opens exactly one EventSource', await waitFor(() => FakeEventSource.all.length === 1), String(FakeEventSource.all.length))
  check('quick-input listener is wired', await waitFor(() => world.listeners.has('commander:quick-input')), String(world.listeners.size))

  emitQuick(true)
  check('hover opens the quick input', await waitFor(() => doc.querySelector('.dshcn-quick-bar') !== null))
  check('four non-zero columns render as capsules', await waitFor(() => caps().length === 4), caps().map(node => node.dataset.column).join(','))
  check('queued is merged into the running capsule (2 queued + 3 running = 5)', (() => {
    const running = doc.querySelector('.dshcn-cap[data-column="running"]')
    return running?.textContent === '5' && doc.querySelector('.dshcn-cap[data-column="queued"]') === null
  })(), doc.querySelector('.dshcn-cap[data-column="running"]')?.textContent ?? 'missing')
  check('zero column (blocked) is not rendered', doc.querySelector('.dshcn-cap[data-column="blocked"]') === null)
  check('head defaults to 任务 9', await waitFor(() => head() === '任务9'), head())
  const group = doc.querySelector('.dshcn-counts')
  check('count group is a direct child of the 312 stack',
    group !== null && group.parentElement?.classList.contains('dshcn-quick-stack') === true)
  check('label is inside the group (not floated to the far left)',
    group?.querySelector('.dshcn-count-head') !== null && group?.firstElementChild?.classList.contains('dshcn-count-head') === true)
  const groupStyle = group === null ? null : window.getComputedStyle(group)
  check('group right-aligns against the input (align-self: flex-end)',
    groupStyle?.alignSelf === 'flex-end', groupStyle?.alignSelf ?? 'missing')
  check('group carries its own contrast background (not transparent)',
    groupStyle !== null && groupStyle.background !== '' && groupStyle.background !== 'transparent'
      && (groupStyle.background.includes('rgba') || groupStyle.background.includes('rgb')),
    groupStyle?.background ?? 'missing')
  check('group has a border + blur for bright wallpapers',
    groupStyle !== null && groupStyle.borderTopWidth === '1px' && groupStyle.backdropFilter.includes('blur'),
    `${groupStyle?.borderTopWidth ?? 'missing'} / ${groupStyle?.backdropFilter ?? 'missing'}`)
  check('empty-height helper sends 124 for non-empty counts', await waitFor(() => heights().includes(124)), heights().join(','))

  const running = doc.querySelector('.dshcn-cap[data-column="running"]')
  running?.focus()
  check('hover/focus switches the head to the column label only', await waitFor(() => head() === '运行中'), head())
  check('column label is outside the capsule (no label node inside the hovered cap)',
    running?.querySelectorAll('span').length === 0 && running?.textContent === '5',
    running?.innerHTML ?? 'missing')
  check('head is a sibling of the capsule row, not inside it',
    doc.querySelector('.dshcn-caps .dshcn-count-head') === null
      && doc.querySelector('.dshcn-count-head + .dshcn-caps') !== null)
  check('hovered head no longer repeats the count as a second line',
    doc.querySelector('.dshcn-count-head b') === null)
  check('capsule keeps the three-digit design anatomy', running?.querySelector('b')?.textContent === '5')

  // SSE 更新：新增受阻 → 出现第 5 枚；再 archived → 消失（0 不占位）。
  pushTask({ id: 't_blocked', status: 'blocked' })
  check('SSE task.updated adds the blocked capsule', await waitFor(() => caps().length === 5), caps().map(node => node.dataset.column).join(','))
  pushTask({ id: 't_blocked', status: 'archived' })
  check('SSE archive removes it again (0 hidden)', await waitFor(() => caps().length === 4), caps().map(node => node.dataset.column).join(','))

  running?.click()
  check('click shows the loading spinner before opening', await waitFor(() => doc.querySelector('.dshcn-cap.is-loading') !== null))
  check('click invokes open_board with {column}', await waitFor(() => invokes.some(row => row.command === 'open_board')), invokes.map(row => row.command).join(','))
  const open = invokes.find(row => row.command === 'open_board')
  check('open_board carries the clicked column', open?.args?.column === 'running', JSON.stringify(open?.args))
  check('old focus_dsh is never invoked', invokes.every(row => row.command !== 'focus_dsh'))
  check('old Host POST /commander/native/board is never used', requests.every(row => !(row.method === 'POST' && row.url === '/commander/native/board')))
  check('quick input closes after opening the shell panel', await waitFor(() => doc.querySelector('.dshcn-quick-bar') === null), doc.querySelector('.dshcn-quick-bar')?.className ?? 'null')
  check('still exactly one EventSource', FakeEventSource.all.length === 1, String(FakeEventSource.all.length))
  window.close()
}

// ---- 空态 ------------------------------------------------------------------
{
  const world = createWorld([])
  const { window, doc, FakeEventSource, emitQuick, heights } = world
  check('empty: still one EventSource', await waitFor(() => FakeEventSource.all.length === 1))
  emitQuick(true)
  check('empty: quick input still opens', await waitFor(() => doc.querySelector('.dshcn-quick-bar') !== null))
  check('empty: no empty count capsules', doc.querySelectorAll('.dshcn-cap').length === 0)
  check('empty: bubble height request is 76', await waitFor(() => heights().includes(76)), heights().join(','))
  window.close()
}

// ---- 五列都是 3 位数：换行加高到 150 ---------------------------------------
{
  const tasks = []
  for (const status of ['draft', 'queued', 'running', 'blocked', 'review', 'done']) {
    for (let i = 0; i < 100; i += 1) tasks.push({ id: `${status}-${i}`, status })
  }
  const world = createWorld(tasks)
  const { window, doc, FakeEventSource, emitQuick, heights } = world
  check('many: one EventSource', await waitFor(() => FakeEventSource.all.length === 1))
  emitQuick(true)
  check('many: five capsules render', await waitFor(() => doc.querySelectorAll('.dshcn-cap').length === 5), String(doc.querySelectorAll('.dshcn-cap').length))
  check('many: bubble height request is 150 (wrap, no truncation)', await waitFor(() => heights().includes(150)), heights().join(','))
  window.close()
}

const failed = results.filter(result => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length === 0 ? 0 : 1)
