#!/usr/bin/env node
/**
 * Approval single-click reject regression (against lib/window.js).
 *
 * One click on "拒绝" must POST rejected exactly once, without a confirmation
 * UI, and remove the card. The allow path is covered by attention.mjs.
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
try { JSDOM = req('jsdom').JSDOM } catch (error) {
  console.error(`[approval-reject] missing optional dependency "jsdom": ${error.message}`)
  process.exit(2)
}
const source = readFileSync(windowPath, 'utf8')
const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', {
  runScripts: 'dangerously', url: 'http://127.0.0.1:55114/', pretendToBeVisual: true,
})
const { window } = dom
window.__COMMANDER_SHELL__ = { token: 'harness', locale: 'zh', role: 'bubble' }
const now = Date.now()
const approvals = [{
  id: 'reject-1', toolName: 'bash', reason: '拒绝单次测试', at: now - 1000,
  canAnswer: true, stale: false, staleAt: now + 600_000,
  sessionId: 'session-reject', workspaceName: 'htdot-project', sessionTitle: '拒绝测试会话',
}]
const snapshot = {
  ok: true, rev: 1, binding: { sessionId: 'sess_1', workspaceId: 'w1' }, commanderStatus: 'bound',
  panel: 'absent', counts: {}, workspaces: [], tasks: [], pendingDispatch: null, workSessions: [],
  messages: [], commanderBusy: false, commanderActivity: null, lastTurnId: 1, nativeShell: 'running',
  rotation: null, formerCommander: [], formerCommanders: [],
}
const posts = []
window.fetch = async (url, init) => {
  const path = String(url)
  if (init?.method === 'POST') posts.push({ path, body: init.body === undefined ? null : JSON.parse(String(init.body)) })
  if (path.includes('/commander/native/approvals')) return { ok: true, status: 200, json: async () => ({ ok: true, approvals }) }
  if (path.includes('/commander/native/questions')) return { ok: true, status: 200, json: async () => ({ ok: true, questions: [] }) }
  if (path.includes('/commander/config')) return { ok: true, status: 200, json: async () => ({ rev: 1, config: {} }) }
  return { ok: true, status: 200, json: async () => snapshot }
}
class FakeEventSource { constructor() { this.listeners = new Map() } addEventListener(n, l) { this.listeners.set(n, l) } close() {} }
window.EventSource = FakeEventSource
window.__TAURI__ = {
  core: { invoke: async () => null },
  window: { getCurrentWindow: () => ({ startDragging: async () => {} }) },
  event: { listen: async () => () => {} },
}
window.eval(source)
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function waitFor(predicate) {
  for (let i = 0; i < 80; i += 1) { if (predicate()) return true; await sleep(20) }
  return false
}
const doc = window.document
const button = label => [...doc.querySelectorAll('button')].find(node => (node.textContent ?? '').trim() === label)
const results = []
function check(name, condition, detail) {
  results.push(Boolean(condition))
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}
check('approval peek appears', await waitFor(() => doc.querySelector('.dshcn-attn-peek') !== null))
doc.querySelector('.dshcn-attn-peek')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('approval stack card appears without expand', await waitFor(() => doc.querySelector('.dshcn-attn-peek[data-stacked="true"]') !== null) && doc.querySelector('.dshcn-attn-card') === null)
check('reject has no confirmation UI', button('确认拒绝') === undefined && button('确认允许') === undefined)
button('拒绝')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('reject POST is sent once on the first click', await waitFor(() => posts.filter(post => post.path.includes('/native/approval/reject-1') && post.body?.outcome === 'rejected').length === 1), JSON.stringify(posts))
check('stack closes after reject', await waitFor(() => doc.querySelector('.dshcn-attn-peek') === null && doc.querySelector('.dshcn-attn-card') === null))
window.close()
const failed = results.filter(ok => !ok).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed === 0 ? 0 : 1)
