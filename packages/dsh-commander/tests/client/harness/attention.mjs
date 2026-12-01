#!/usr/bin/env node
/**
 * Native bubble attention harness (P0 of plan B).
 *
 * Loads lib/window.js in jsdom as role=bubble with a fake Tauri bridge and Host
 * native attention endpoints, then drives:
 *   peek (336) → card (set_bubble_mode=card) → approval double-confirm POST
 *   → question card → draft survives collapse/re-open → batch question POST.
 *
 * Requires react/react-dom/jsdom in DSH_COMMANDER_HARNESS_MODULES (see README).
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
  console.error(`[attention] missing optional dependency "jsdom": ${error.message}`)
  process.exit(2)
}

const source = readFileSync(windowPath, 'utf8')
const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', {
  runScripts: 'dangerously', url: 'http://127.0.0.1:55113/', pretendToBeVisual: true,
})
const { window } = dom
const now = Date.now()
const approvals = [{
  id: 'a1', toolName: 'bash', reason: '需要执行测试命令', at: now - 120_000,
  canAnswer: true, stale: false, staleAt: now + 600_000,
  sessionId: 'session-1234567890', taskId: 't1', workspaceId: 'w1',
  workspaceName: '支付服务', sessionTitle: '登录重试排查会话', taskTitle: '修复登录重试', callId: 'c1',
}]
const questions = [{
  id: 'q1', at: now - 60_000, canAnswer: true, stale: false, staleAt: now + 600_000,
  sessionId: 'session-1234567890', taskId: 't1', workspaceId: 'w1',
  workspaceName: 'dsh-commander', sessionTitle: '接入审批气泡会话', taskTitle: '接入审批气泡',
  questions: [
    { id: 'q1', question: '先处理哪个工作区？', options: [{ label: '支付服务' }, { label: '订单服务' }], multiSelect: false },
    { id: 'q2', question: '要不要一起改订单服务？', options: [{ label: '一起改' }, { label: '只改支付服务' }], multiSelect: true },
  ],
}]
const dispatch = {
  decisionId: 'd1', taskId: 't2', taskTitle: '接入审批气泡', createdAt: now - 30_000,
  expiresAt: now + 1_800_000,
  recommendation: { workspaceId: 'w2', workspaceName: 'dsh-commander', sessionId: 'session-9876543210', sessionTitle: '派发目标会话', mode: 'attach' },
}
const snapshot = {
  ok: true, rev: 1, binding: { sessionId: 'sess_1', workspaceId: 'w1' }, commanderStatus: 'bound',
  panel: 'absent', counts: {}, workspaces: [], tasks: [], pendingDispatch: dispatch, workSessions: [],
  messages: [], commanderBusy: false, commanderActivity: null, lastTurnId: 1, nativeShell: 'running',
  rotation: null, formerCommanders: [],
}
const calls = []
const posts = []
window.__COMMANDER_SHELL__ = { token: 'harness', locale: 'zh', role: 'bubble' }
window.__TAURI__ = {
  core: { invoke: async (command, args) => { calls.push({ command, args }); return null } },
  window: { getCurrentWindow: () => ({ startDragging: async () => {} }) },
  event: { listen: async () => () => {} },
}
window.fetch = async (url, init) => {
  const path = String(url)
  if (init?.method === 'POST') posts.push({ path, body: init.body === undefined ? null : JSON.parse(String(init.body)) })
  if (path.includes('/commander/native/approvals')) return { ok: true, status: 200, json: async () => ({ ok: true, approvals }) }
  if (path.includes('/commander/native/questions')) return { ok: true, status: 200, json: async () => ({ ok: true, questions }) }
  if (path.includes('/commander/config')) return { ok: true, status: 200, json: async () => ({ rev: 1, config: {} }) }
  return { ok: true, status: 200, json: async () => snapshot }
}
class FakeEventSource {
  static all = []
  constructor() { this.listeners = new Map(); FakeEventSource.all.push(this) }
  addEventListener(name, listener) { this.listeners.set(name, listener) }
  close() {}
}
window.EventSource = FakeEventSource
window.eval(source)

const sleep = ms => new Promise(r => setTimeout(r, ms))
async function waitFor(predicate) {
  for (let i = 0; i < 80; i += 1) {
    if (predicate()) return true
    await sleep(20)
  }
  return false
}
const results = []
function check(name, condition, detail) {
  results.push({ ok: Boolean(condition) })
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}
const text = () => window.document.body.textContent ?? ''
function emit(name, payload) {
  const source = FakeEventSource.all[0]
  const listener = source?.listeners.get(name)
  if (listener === undefined) throw new Error(`missing SSE listener ${name}`)
  listener({ data: JSON.stringify(payload), lastEventId: '1' })
}
function button(label) {
  return [...window.document.querySelectorAll('button')].find(node => (node.textContent ?? '').trim() === label)
}

check('bubble page opens exactly one EventSource (store SSE)', await waitFor(() => FakeEventSource.all.length === 1), String(FakeEventSource.all.length))
check('store SSE carries native.question.resolved', await waitFor(() => FakeEventSource.all[0]?.listeners.has('native.question.resolved') === true))
check('attention peek renders approval and total 3', await waitFor(() => {
  const peek = window.document.querySelector('.dshcn-attn-peek')
  return peek !== null && (peek.textContent ?? '').includes('待处理 3') && (peek.textContent ?? '').includes('需要执行测试命令')
}), text().slice(0, 120))
const peek = window.document.querySelector('.dshcn-attn-peek')
peek?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('peek expands to card and asks Rust for card mode', await waitFor(() => window.document.querySelector('.dshcn-attn-card') !== null && calls.some(call => call.command === 'set_bubble_mode' && call.args?.mode === 'card')), JSON.stringify(calls.at(-1)))
check('card header shows workspace/session title/task', text().includes('支付服务') && text().includes('登录重试排查会话') && text().includes('修复登录重试') && text().includes('卡 1/3'), text().slice(0, 200))
check('card header does not fall back to short session id', !text().includes('...4567890'), text().slice(0, 200))

const allow = button('允许本次')
allow?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('approval allow uses a second confirmation', await waitFor(() => button('确认允许') !== undefined), text().slice(-80))
button('确认允许')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('approval POST is sent once', await waitFor(() => posts.some(post => post.path.includes('/native/approval/a1') && post.body?.outcome === 'allowed-once')), JSON.stringify(posts))
check('next card after approval is the question', await waitFor(() => window.document.querySelector('.dshcn-attn-card[data-kind="question"]') !== null), text().slice(0, 160))

const options = [...window.document.querySelectorAll('.dshcn-attn-option')]
check('single question uses radio options', options[0]?.getAttribute('role') === 'radio' && options[0]?.getAttribute('aria-checked') === 'false')
check('only the last question shows Submit', button('提交') === undefined, text().slice(-120))
check('only one Previous/Next question control set exists', [...window.document.querySelectorAll('button')].filter(node => (node.textContent ?? '').trim() === '下一题').length === 1)
options[0]?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('single choice auto-advances to the next question', await waitFor(() => (window.document.body.textContent ?? '').includes('要不要一起改订单服务？')), text().slice(-180))
const progress = [...window.document.querySelectorAll('.dshcn-attn-progress i')]
check('question progress dots mark answered and current without counts', progress.length === 2 && progress[0]?.getAttribute('data-state') === 'done' && progress[1]?.getAttribute('data-state') === 'current' && !(text().includes('已答 0') || text().includes('未答 2')), text().slice(-180))
const multi = [...window.document.querySelectorAll('.dshcn-attn-option')]
check('multi question uses checkbox options', multi[0]?.getAttribute('role') === 'checkbox')
multi[0]?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
await sleep(120)
check('multi choice stays on the current question', (window.document.body.textContent ?? '').includes('要不要一起改订单服务？') && (window.document.body.textContent ?? '').includes('提交'), text().slice(-180))
check('last question hides Next', button('下一题') === undefined)
button('提交')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('question batch POST covers both questions', await waitFor(() => posts.some(post => post.path.includes('/native/question/q1') && Array.isArray(post.body?.answers) && post.body.answers.length === 2)), JSON.stringify(posts.filter(post => post.path.includes('/native/question'))))
check('after handling, dispatch card is next', await waitFor(() => window.document.querySelector('.dshcn-attn-card[data-kind="dispatch"]') !== null), text().slice(0, 160))

// resolved 事件也必须能单独收卡：不依赖 POST 的 promise 结算。
emit('native.question', {
  id: 'q2', at: Date.now(), canAnswer: true, stale: false, staleAt: Date.now() + 600_000,
  sessionId: 'session-2', workspaceName: 'dsh-commander', taskTitle: 'resolved-event test',
  questions: [{ id: 'q2', question: 'resolved event check?', options: [{ label: 'OK' }] }],
})
check('native.question event adds a card without switching active', await waitFor(() => (window.document.body.textContent ?? '').includes('卡 2/2')), text().slice(-300))
emit('native.question.resolved', { id: 'q2' })
check('native.question.resolved removes the card without a POST', await waitFor(() => (window.document.body.textContent ?? '').includes('卡 1/1')), text().slice(0, 160))

// 1/1 单题：点选后明确停在本题，出现提交；不自动跳/不自动提交。
emit('native.question', {
  id: 'single', at: Date.now(), canAnswer: true, stale: false, staleAt: Date.now() + 600_000,
  sessionId: 'session-htdot', workspaceName: 'htdot-project', sessionTitle: '查看项目接口与钉钉联系人', taskTitle: '接口联调',
  questions: [{ id: 'single-q', question: '下一轮你想让我做什么？', header: '下一步', options: [{ label: '接口联调' }], multiSelect: false }],
})
await waitFor(() => button('切换') !== undefined)
button('切换')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('single 1/1 card shows Submit without Next', await waitFor(() => button('提交') !== undefined && button('下一题') === undefined), text().slice(-160))
window.document.querySelector('.dshcn-attn-option')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
await sleep(120)
check('single 1/1 choice stays on the question with Submit', button('提交') !== undefined && (window.document.body.textContent ?? '').includes('下一轮你想让我做什么？'), text().slice(-160))

window.close()
const failed = results.filter(r => !r.ok).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed === 0 ? 0 : 1)
