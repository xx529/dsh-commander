#!/usr/bin/env node
/**
 * Peek direct-action regression: approval / question / dispatch all complete on
 * the 336x124 peek without ever expanding to the card.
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
  console.error(`[peek-actions] missing optional dependency "jsdom": ${error.message}`)
  process.exit(2)
}
const source = readFileSync(windowPath, 'utf8')
const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', {
  runScripts: 'dangerously', url: 'http://127.0.0.1:55115/', pretendToBeVisual: true,
})
const { window } = dom
window.__COMMANDER_SHELL__ = { token: 'harness', locale: 'zh', role: 'bubble' }
const now = Date.now()
const approvals = [{
  id: 'a1', toolName: 'bash', reason: 'peek 审批测试', at: now - 1000,
  canAnswer: true, stale: false, staleAt: now + 600_000,
  sessionId: 'session-1', workspaceName: 'htdot-project', sessionTitle: '接口联调会话', taskTitle: '接口联调',
}]
const questions = [{
  id: 'q1', at: now - 1000, canAnswer: true, stale: false, staleAt: now + 600_000,
  sessionId: 'session-1', workspaceName: 'htdot-project', sessionTitle: '接口联调会话', taskTitle: '接口联调',
  questions: [{ id: 'q1', question: 'peek 上直接选择？', options: [{ label: '选项 A' }, { label: '选项 B' }], multiSelect: false }],
}]
const dispatch = {
  decisionId: 'd1', taskId: 't2', taskTitle: '接口联调', createdAt: now - 1000, expiresAt: now + 1_800_000,
  recommendation: { workspaceId: 'w2', workspaceName: 'htdot-project', mode: 'new' },
}
const snapshot = {
  ok: true, rev: 1, binding: { sessionId: 'sess_1', workspaceId: 'w1' }, commanderStatus: 'bound',
  panel: 'absent', counts: {}, workspaces: [], tasks: [], pendingDispatch: dispatch, workSessions: [],
  messages: [], commanderBusy: false, commanderActivity: null, lastTurnId: 1, nativeShell: 'running',
  rotation: null, formerCommanders: [],
}
const posts = []
const calls = []
window.fetch = async (url, init) => {
  const path = String(url)
  if (init?.method === 'POST') posts.push({ path, body: init.body === undefined ? null : JSON.parse(String(init.body)) })
  if (path.includes('/commander/native/approvals')) return { ok: true, status: 200, json: async () => ({ ok: true, approvals }) }
  if (path.includes('/commander/native/questions')) return { ok: true, status: 200, json: async () => ({ ok: true, questions }) }
  if (path.includes('/commander/config')) return { ok: true, status: 200, json: async () => ({ rev: 1, config: {} }) }
  return { ok: true, status: 200, json: async () => snapshot }
}
class FakeEventSource { constructor() { this.listeners = new Map() } addEventListener(n, l) { this.listeners.set(n, l) } close() {} }
window.EventSource = FakeEventSource
window.__TAURI__ = { core: { invoke: async (command, args) => { calls.push({ command, args }); return null } }, window: { getCurrentWindow: () => ({ startDragging: async () => {} }) }, event: { listen: async () => () => {} } }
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
// Approvals arrive through their own fetch after the dispatch snapshot; wait
// for the approval peek itself, otherwise the first paint can still be the
// dispatch row (fetch/jsdom timing — not a product-state assertion).
check('approval peek appears', await waitFor(() => doc.querySelector('.dshcn-attn-peek[data-kind="approval"]') !== null))
check('approval peek has direct allow/reject', button('允许本次') !== undefined && button('拒绝') !== undefined && doc.querySelector('.dshcn-attn-card') === null)
button('允许本次')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('approval allow works on peek without expand', await waitFor(() => posts.some(post => post.path.includes('/native/approval/a1') && post.body?.outcome === 'allowed-once')) && doc.querySelector('.dshcn-attn-card') === null)
check('question peek appears directly', await waitFor(() => doc.querySelector('.dshcn-attn-peek[data-kind="question"]') !== null))
check('question peek shows options without expand', doc.querySelectorAll('.dshcn-attn-peek-option').length === 2 && doc.querySelector('.dshcn-attn-card') === null)
check('multi-card stack enters native stack sizing', calls.some(call => call.command === 'set_bubble_stack'), JSON.stringify(calls.find(call => call.command === 'set_bubble_stack')))
doc.querySelector('.dshcn-attn-peek-option')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
await sleep(100)
check('question peek stays on 1/1 with submit', button('提交') !== undefined && doc.querySelector('.dshcn-attn-card') === null)
button('提交')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('question submit works on peek', await waitFor(() => posts.some(post => post.path.includes('/native/question/q1'))))
check('dispatch peek appears directly', await waitFor(() => doc.querySelector('.dshcn-attn-peek[data-kind="dispatch"]') !== null))
check('dispatch peek has direct adopt/cancel', button('采用建议') !== undefined && button('取消') !== undefined && doc.querySelector('.dshcn-attn-card') === null)
button('采用建议')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('dispatch adopt works on peek without expand', await waitFor(() => posts.some(post => post.path.includes('/commander/message') && String(post.body?.text ?? '').includes('[dispatch-confirm] 采用建议') && post.body?.injection === 'dispatch-confirm')))
check('no card was ever expanded', doc.querySelector('.dshcn-attn-card') === null)
window.close()
const failed = results.filter(ok => !ok).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed === 0 ? 0 : 1)
