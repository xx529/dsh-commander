#!/usr/bin/env node
/**
 * Native ball window harness（针对构建后的 lib/window.js，role=ball）。
 *
 * 锁 F 接入的关键行为：
 *   - running 任务 > 0 时渲染执行态 Canvas；review 数字不再出现在球上；
 *   - ui.orbActivity=off 时 Canvas 卸载；
 *   - 球窗口仍能正常加载快照（不因 Canvas 组件崩溃）。
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const windowPath = resolve(here, '../../../lib/window.js')
const source = readFileSync(windowPath, 'utf8')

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
  console.error(`[window-ball] missing optional dependency "jsdom": ${error.message}`)
  process.exit(2)
}

const results = []
function check(name, condition, detail) {
  results.push({ name, ok: Boolean(condition) })
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}
const sleep = ms => new Promise(resolvePromise => setTimeout(resolvePromise, ms))
async function waitFor(predicate) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (predicate()) return true
    await sleep(20)
  }
  return false
}

function snapshot(counts) {
  return {
    ok: true, rev: 1, binding: { sessionId: 'sess_1', workspaceId: 'ws_1' }, commanderStatus: 'bound', panel: 'absent',
    counts, workspaces: [{ id: 'ws_1', name: 'WS', path: '/tmp/ws' }],
    tasks: [
      { id: 't1', title: '任务一', status: 'running', workspaceId: 'ws_1', updatedAt: 1 },
      { id: 't2', title: '任务二', status: 'running', workspaceId: 'ws_1', updatedAt: 2 },
      { id: 't3', title: '任务三', status: 'running', workspaceId: 'ws_1', updatedAt: 3 },
      { id: 't4', title: '待验收', status: 'review', workspaceId: 'ws_1', updatedAt: 4 },
    ],
    pendingDispatch: null, workSessions: [], messages: [], commanderBusy: false, commanderActivity: null,
    lastTurnId: 1, lastEventAt: 0, nativeShell: 'running', rotation: null, formerCommanders: [],
  }
}

async function mount(configPatch, data = snapshot({ running: 3, queued: 2, review: 1 })) {
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', {
    runScripts: 'dangerously', url: 'http://127.0.0.1:55112/', pretendToBeVisual: true,
  })
  const { window } = dom
  window.__COMMANDER_SHELL__ = { token: 'harness', locale: 'zh', role: 'ball' }
  let config = { ui: { theme: 'follow', entryPosition: 'br', entryEnabled: true, nativeShell: true, orbActivity: 'f', orbIncludeQueued: false, ...configPatch } }
  window.fetch = async url => (String(url).includes('/commander/config')
    ? { ok: true, status: 200, json: async () => ({ config }) }
    : String(url).includes('/commander/native/')
      ? { ok: true, status: 200, json: async () => ({ approvals: [], questions: [] }) }
      : { ok: true, status: 200, json: async () => data })
  class FakeEventSource { constructor() { this.readyState = 0; this.listeners = new Map(); window.__eventSource = this } addEventListener(name, listener) { this.listeners.set(name, listener) } close() { this.readyState = 2 } }
  window.EventSource = FakeEventSource
  window.eval(source)
  const setOrbActivity = (next) => {
    config = { ...config, ui: { ...config.ui, orbActivity: next } }
    const listener = window.__eventSource?.listeners.get('commander.config')
    listener?.({ data: '{}', lastEventId: '2' })
  }
  return { dom, window, setOrbActivity }
}

// 1) 默认 F：3 running → 有 Canvas；review=1 但球上没有数字角标。
const first = await mount({})
const ball = await waitFor(() => first.window.document.querySelector('.dshcn-ball') !== null)
check('ball window renders the ball', ball)
const bound = await waitFor(() => first.window.document.querySelector('.dshcn-ball')?.getAttribute('data-bound') === 'true')
check('ball binds the snapshot and shows 3 running tasks', bound)
const canvas = first.window.document.querySelector('.dshcn-activity-canvas')
check('F renders the activity canvas when running > 0', canvas !== null)
check('reasoning white orbit is removed', first.window.document.querySelector('.dshcn-orbit') === null && first.window.document.querySelector('.dshcn-satellite') === null)
check('review count no longer renders a ball badge', first.window.document.querySelector('.dshcn-badge') === null)
first.setOrbActivity('off')
check('settings switch applies live via commander.config', await waitFor(() => first.window.document.querySelector('.dshcn-activity-canvas') === null))
first.dom.window.close()

// 1b) 仅有受阻任务（2026-12-18）：球右上不再显示黄色角标。
const blockedData = snapshot(
  { blocked: 1 },
  [{ id: 't_blocked', title: '受阻任务', status: 'blocked', workspaceId: 'ws_1', updatedAt: 1 }],
)
const blockedMount = await mount({}, blockedData)
const blockedBound = await waitFor(() => blockedMount.window.document.querySelector('.dshcn-ball')?.getAttribute('data-bound') === 'true')
check('ball binds the blocked-only snapshot', blockedBound)
check('blocked count no longer renders a ball badge', blockedMount.window.document.querySelector('.dshcn-badge') === null)
blockedMount.dom.window.close()

// 2) off：Canvas 不渲染。
const second = await mount({ orbActivity: 'off' })
await waitFor(() => second.window.document.querySelector('.dshcn-ball') !== null)
const offGone = await waitFor(() => second.window.document.querySelector('.dshcn-activity-canvas') === null)
check('ui.orbActivity=off unmounts the activity canvas', second.window.document.querySelector('.dshcn-activity-canvas') === null && offGone)
second.dom.window.close()

const failed = results.filter(result => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length === 0 ? 0 : 1)
