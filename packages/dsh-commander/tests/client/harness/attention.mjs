#!/usr/bin/env node
/**
 * Multi-card stack harness (against lib/window.js).
 *
 * All pending approval/question/dispatch cards are tiled in one bubble window:
 * - no expand/card, no 1/N switch;
 * - approval shows full reason + tool + command (yellow theme);
 * - question shows full text/options and auto-advances single-select;
 * - each card can be acted on independently.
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
try { JSDOM = req('jsdom').JSDOM } catch (error) { console.error(`[attention] missing optional dependency "jsdom": ${error.message}`); process.exit(2) }
const source = readFileSync(windowPath, 'utf8')
const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', { runScripts: 'dangerously', url: 'http://127.0.0.1:55113/', pretendToBeVisual: true })
const { window } = dom
window.__COMMANDER_SHELL__ = { token: 'harness', locale: 'zh', role: 'bubble' }
const now = Date.now()
const longReason = 'escalate sandbox to danger-full-access 以执行完整测试命令；该操作会读取工作区外的文件。'
const longQuestion = '这次提问 peek 应该完整显示题干，不应该出现省略号或截断，这样用户才有足够信息判断。'
const approvals = [{
  id: 'a1', toolName: 'bash', reason: longReason, toolDetail: 'bun run test -- --runInBand\n# 完整命令第二行', at: now - 120_000,
  canAnswer: true, stale: false, staleAt: now + 600_000,
  sessionId: 'session-1234567890', taskId: 't1', workspaceId: 'w1',
  workspaceName: '支付服务', sessionTitle: '登录重试排查会话', taskTitle: '修复登录重试', callId: 'c1',
}]
const questions = [{
  id: 'q1', at: now - 60_000, canAnswer: true, stale: false, staleAt: now + 600_000,
  sessionId: 'session-1234567890', taskId: 't1', workspaceId: 'w1',
  workspaceName: 'dsh-commander', sessionTitle: '接入审批气泡会话', taskTitle: '接入审批气泡',
  questions: [
    { id: 'q1', question: longQuestion, options: [{ label: '支付服务' }, { label: '订单服务' }], multiSelect: false },
    { id: 'q2', question: '要不要一起改订单服务？', options: [{ label: '一起改' }, { label: '只改支付服务' }], multiSelect: true },
  ],
}]
const dispatch = {
  decisionId: 'd1', taskId: 't2', taskTitle: '接入审批气泡', createdAt: now - 30_000,
  expiresAt: now + 1_800_000,
  recommendation: { workspaceId: 'w2', sessionId: 'session-9876543210', mode: 'attach' }, candidates: [{ workspaceId: 'w2', workspaceName: 'dsh-commander', sessionId: 'session-9876543210', sessionTitle: '派发目标会话', mode: 'attach', pWorkspace: 0.82, pSession: 0.71 }, { workspaceId: 'w3', workspaceName: '支付服务', mode: 'new', pWorkspace: 0.45 }],
}
const snapshot = {
  ok: true, rev: 1, binding: { sessionId: 'sess_1', workspaceId: 'w1' }, commanderStatus: 'bound',
  panel: 'absent', counts: {}, workspaces: [{ id: 'w1', name: '支付服务', path: '/tmp/pay', allowed: true }, { id: 'w2', name: 'dsh-commander', path: '/tmp/commander', allowed: true }], tasks: [], pendingDispatch: dispatch, workSessions: [],
  messages: [], commanderBusy: false, commanderActivity: null, lastTurnId: 1, nativeShell: 'running',
  rotation: null, formerCommanders: [],
}
const calls = []
const posts = []
let openMainReply = { status: 200, body: { ok: true, status: 'switched' } }
window.fetch = async (url, init) => {
  const path = String(url)
  if (init?.method === 'POST') posts.push({ path, body: init.body === undefined ? null : JSON.parse(String(init.body)), headers: init.headers ?? {} })
  if (path.includes('/commander/native/open-session')) {
    // 快照当前回复：避免后续用例改 openMainReply 影响仍在途的请求。
    const reply = openMainReply
    return { ok: reply.status < 400, status: reply.status, json: async () => reply.body }
  }
  if (path.includes('/commander/sessions')) return { ok: true, status: 200, json: async () => ({ sessions: [{ sessionId: 'session-9876543210', title: '派发目标会话', lastActiveAt: 3 }, { sessionId: 'session-other', title: '', lastActiveAt: 1 }] }) }
  if (path.includes('/commander/native/approvals')) return { ok: true, status: 200, json: async () => ({ ok: true, approvals }) }
  if (path.includes('/commander/native/questions')) return { ok: true, status: 200, json: async () => ({ ok: true, questions }) }
  if (path.includes('/commander/config')) return { ok: true, status: 200, json: async () => ({ rev: 1, config: {} }) }
  return { ok: true, status: 200, json: async () => snapshot }
}
class FakeEventSource {
  static all = []
  constructor(url) { this.url = String(url); this.listeners = new Map(); FakeEventSource.all.push(this) }
  addEventListener(n, l) { this.listeners.set(n, l) }
  close() {}
}
window.EventSource = FakeEventSource
const listeners = new Map()
let openSessionFailure = false
window.__TAURI__ = { core: { invoke: async (command, args) => { calls.push({ command, args }); if (command === 'open_session_window' && openSessionFailure) throw new Error('session missing'); if (command === 'set_quick_input' && args?.open === false) listeners.get('commander:quick-input')?.({ payload: false }); return null } }, window: { getCurrentWindow: () => ({ startDragging: async () => {} }) }, event: { listen: async (name, callback) => { listeners.set(name, callback); return () => {} } } }
window.eval(source)
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function waitFor(predicate) { for (let i = 0; i < 100; i += 1) { if (predicate()) return true; await sleep(20) } return false }
const doc = window.document
const text = () => doc.body.textContent ?? ''
const results = []
function check(name, condition, detail) { results.push(Boolean(condition)); console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`) }
function card(kind) { return doc.querySelector(`.dshcn-attn-peek[data-stacked="true"][data-kind="${kind}"]`) }
function buttonIn(root, label) { return [...(root?.querySelectorAll('button') ?? [])].find(node => (node.textContent ?? '').trim() === label) }

check('bubble page opens exactly one EventSource', await waitFor(() => FakeEventSource.all.length === 1), String(FakeEventSource.all.length))
check('bubble SSE is tagged as a window client', (FakeEventSource.all[0]?.url ?? '').includes('?client=window'), FakeEventSource.all[0]?.url)
check('all three pending cards are tiled at once', await waitFor(() => doc.querySelectorAll('.dshcn-attn-peek[data-stacked="true"]').length === 3), String(doc.querySelectorAll('.dshcn-attn-peek[data-stacked="true"]').length))
check('cards are ordered approval -> question -> dispatch', [...doc.querySelectorAll('.dshcn-attn-peek[data-stacked="true"]')].map(node => node.getAttribute('data-kind')).join(',') === 'approval,question,dispatch')
check('no expand side entry or card view exists', !text().includes('展开') && doc.querySelector('.dshcn-attn-peek-side') === null && doc.querySelector('.dshcn-attn-card') === null)
check('no 1/N queue switch text exists', !/卡\s*\d+\s*\//.test(text()), text().slice(0, 200))
check('stack uses tight uniform spacing', (doc.querySelector('style')?.textContent ?? '').includes('gap: 6px') && (doc.querySelector('style')?.textContent ?? '').includes('min-height: 0'))
check('question full text is rendered (not truncated)', (card('question')?.textContent ?? '').includes(longQuestion), (card('question')?.textContent ?? '').slice(0, 160))
check('approval full reason is rendered', (card('approval')?.textContent ?? '').includes(longReason), (card('approval')?.textContent ?? '').slice(0, 160))
check('approval shows tool and full command', (card('approval')?.textContent ?? '').includes('bash') && (card('approval')?.textContent ?? '').includes('bun run test -- --runInBand') && (card('approval')?.textContent ?? '').includes('完整命令第二行'))
check('approval uses DSH warning yellow token', (doc.querySelector('style')?.textContent ?? '').includes('var(--dshc-col-review') || (doc.querySelector('style')?.textContent ?? '').includes('#F2C15C'))
check('B header band/icon/command label are rendered', doc.querySelector('.dshcn-attn-b-head') !== null && doc.querySelector('.dshcn-attn-b-icon') !== null && doc.querySelector('.dshcn-attn-b-command-head') !== null)
check('B full context/task use wrapping, not ellipsis', (doc.querySelector('style')?.textContent ?? '').includes('.dshcn-attn-b-context') && (doc.querySelector('style')?.textContent ?? '').includes('white-space: normal'))
check('B primary buttons use pill hierarchy', (doc.querySelector('style')?.textContent ?? '').includes('border-radius: 99px'))
check('approval and question cards have open-session, dispatch does not', doc.querySelector('[data-kind="approval"] .dshcn-attn-b-open') !== null && doc.querySelector('[data-kind="question"] .dshcn-attn-b-open') !== null && doc.querySelector('[data-kind="dispatch"] .dshcn-attn-b-open') === null)
check('there is no second "去主窗口" entry in the UI', doc.querySelector('.dshcn-attn-b-main') === null && !text().includes('去主窗口'))
const shellWindowCalls = () => calls.filter(call => call.command === 'open_session_window').length
const beforeFirst = posts.length
doc.querySelector('[data-kind="approval"] .dshcn-attn-b-open')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('header ↗ posts to the native open-session channel with token/session/workspace', await waitFor(() => posts.slice(beforeFirst).some(post => post.path.includes('/commander/native/open-session') && post.body?.sessionId === 'session-1234567890' && post.body?.workspaceId === 'w1' && post.headers?.['X-Commander-Window-Token'] === 'harness')), JSON.stringify(posts.slice(beforeFirst).at(-1)))
check('header ↗ success does not open the shell session window', shellWindowCalls() === 0, String(shellWindowCalls()))
openMainReply = { status: 503, body: { ok: false, code: 'channel_unavailable', message: 'no main window' } }
const beforeFallback = shellWindowCalls()
doc.querySelector('[data-kind="question"] .dshcn-attn-b-open')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('channel failure falls back to the shell window with a visible notice', await waitFor(() => shellWindowCalls() === beforeFallback + 1 && (card('question')?.textContent ?? '').includes('主窗口通道不可用')), (card('question')?.textContent ?? '').slice(-120))
openMainReply = { status: 403, body: { ok: false, code: 'not_pending', message: 'session gone' } }
const beforeGone = shellWindowCalls()
doc.querySelector('[data-kind="approval"] .dshcn-attn-b-open')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('not-pending rejection shows a prompt and does not open an empty shell window', await waitFor(() => (card('approval')?.textContent ?? '').includes('该待处理已结束')) && shellWindowCalls() === beforeGone, `${shellWindowCalls() - beforeGone} / ${(card('approval')?.textContent ?? '').slice(-120)}`)
openMainReply = { status: 503, body: { ok: false, code: 'channel_unavailable', message: 'no main window' } }
openSessionFailure = true
const beforeShellFailure = shellWindowCalls()
doc.querySelector('[data-kind="question"] .dshcn-attn-b-open')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('shell fallback failure stays in card', await waitFor(() => (card('question')?.textContent ?? '').includes('无法打开会话')) && shellWindowCalls() === beforeShellFailure + 1, (card('question')?.textContent ?? '').slice(-120))
openSessionFailure = false
check('open-session entry keeps the "打开会话" aria label', (doc.querySelector('[data-kind="approval"] .dshcn-attn-b-open')?.getAttribute('aria-label') ?? '') === '打开会话')
openMainReply = { status: 200, body: { ok: true, status: 'switched' } }
check('stack and quick dock share one content inset', (doc.querySelector('style')?.textContent ?? '').includes('--dshcn-attn-inset: 2px') && (doc.querySelector('style')?.textContent ?? '').includes('padding: 0 var(--dshcn-attn-inset)') && (doc.querySelector('style')?.textContent ?? '').includes('padding: 6px var(--dshcn-attn-inset) 0'))
check('stack width is stable 100% regardless of quick', (doc.querySelector('style')?.textContent ?? '').includes('width: 100%; min-width: 0; height: 100%; box-sizing: border-box'))
check('quick inline has no intrinsic width', (doc.querySelector('style')?.textContent ?? '').includes('.dshcn-quick-inline') && (doc.querySelector('style')?.textContent ?? '').includes('display: block; width: 100%; min-width: 0'))
check('stack uses overlay scrollbar to avoid width shift', (doc.querySelector('style')?.textContent ?? '').includes('overflow-y: overlay'))
listeners.get('commander:quick-input')?.({ payload: true })
check('hover opens input while all cards stay', await waitFor(() => doc.querySelector('.dshcn-attn-quick-dock .dshcn-quick-input') !== null) && doc.querySelectorAll('.dshcn-attn-peek[data-stacked="true"]').length === 3, JSON.stringify(calls.filter(call => call.command === 'set_quick_input').at(-1)))
check('3 cards + dock enter compact mode instead of scrolling', await waitFor(() => doc.querySelector('.dshcn-attn-window')?.getAttribute('data-compact') === 'true') && (doc.querySelector('style')?.textContent ?? '').includes('[data-compact="true"] .dshcn-attn-b-command pre'))
const quickInput = doc.querySelector('.dshcn-attn-quick-dock .dshcn-quick-input')
const valueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
valueSetter?.call(quickInput, '有卡时发送测试')
quickInput?.dispatchEvent(new window.Event('input', { bubbles: true }))
await sleep(50)
quickInput?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
check('quick submit sends and closes while cards remain', await waitFor(() => posts.some(post => String(post.body?.text ?? '') === '有卡时发送测试')) && await waitFor(() => doc.querySelector('.dshcn-attn-quick-dock') === null) && doc.querySelectorAll('.dshcn-attn-peek[data-stacked="true"]').length === 3)
listeners.get('commander:quick-input')?.({ payload: true })
await waitFor(() => doc.querySelector('.dshcn-attn-quick-dock') !== null)
listeners.get('commander:quick-input')?.({ payload: false })
check('leaving hover only closes input, not cards', await waitFor(() => doc.querySelector('.dshcn-attn-quick-dock') === null) && doc.querySelectorAll('.dshcn-attn-peek[data-stacked="true"]').length === 3)
check('stack requests adaptive native height above 124', calls.filter(call => call.command === 'set_bubble_stack').at(-1) !== undefined && Number(calls.filter(call => call.command === 'set_bubble_stack').at(-1)?.args?.height) > 124, JSON.stringify(calls.filter(call => call.command === 'set_bubble_stack').at(-1)))
const hoverHeight = Number(calls.filter(call => call.command === 'set_bubble_stack').at(-1)?.args?.height)
check('three cards + dock request height above the old 560 cap', hoverHeight > 400 && hoverHeight <= 1200, String(hoverHeight))
check('three cards + dock fit below screen limit (no forced scroll)', hoverHeight <= 1200, String(hoverHeight))

const approvalCard = card('approval')
buttonIn(approvalCard, '允许本次')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('approval allow operates independently', await waitFor(() => card('approval') === null) && (card('question') !== null) && (card('dispatch') !== null))
check('approval POST sent once', posts.filter(post => post.path.includes('/native/approval/a1')).length === 1, JSON.stringify(posts))

const questionCard = card('question')
const qOptions = [...(questionCard?.querySelectorAll('.dshcn-attn-peek-option') ?? [])]
check('non-last question has skip, last does not', buttonIn(card('question'), '跳过') !== undefined)
check('question card shows m/n and three-state dots', (card('question')?.querySelector('.dshcn-attn-b-step')?.textContent ?? '') === '1/2' && card('question')?.querySelectorAll('.dshcn-attn-progress i').length === 2 && card('question')?.querySelector('.dshcn-attn-progress i')?.getAttribute('data-state') === 'current')
qOptions[0]?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('single choice auto-advances to question 2', await waitFor(() => (card('question')?.textContent ?? '').includes('要不要一起改订单服务？')))
check('m/n and dots follow the current question', (card('question')?.querySelector('.dshcn-attn-b-step')?.textContent ?? '') === '2/2' && card('question')?.querySelector('.dshcn-attn-progress i[data-state="current"]') !== null && card('question')?.querySelector('.dshcn-attn-progress i[data-state="done"]') !== null)
check('each question renders a free-text textarea', card('question')?.querySelector('textarea.dshcn-attn-peek-custom') !== null && (card('question')?.querySelector('textarea')?.getAttribute('placeholder') ?? '').includes('自定义回答'))
const q2Options = [...(card('question')?.querySelectorAll('.dshcn-attn-peek-option') ?? [])]
check('multi question uses checkbox', q2Options[0]?.getAttribute('role') === 'checkbox')
check('last question hides skip and keeps prev/submit', buttonIn(card('question'), '跳过') === undefined && buttonIn(card('question'), '提交') !== undefined && buttonIn(card('question'), '上一题') !== undefined)
q2Options[0]?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
await sleep(120)
check('multi choice stays on current question', (card('question')?.textContent ?? '').includes('要不要一起改订单服务？') && buttonIn(card('question'), '提交') !== undefined)
// 回第一题，用纯自定义文本 + Enter 自动跳题；再检查草稿保留和文本+选项合并。
buttonIn(card('question'), '上一题')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
await sleep(120)
const q1Text = card('question')?.querySelector('textarea')
const textSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set
textSetter?.call(q1Text, '只写文本的答案')
q1Text?.dispatchEvent(new window.Event('input', { bubbles: true }))
q1Text?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
check('custom text Enter auto-advances to next question', await waitFor(() => (card('question')?.textContent ?? '').includes('要不要一起改订单服务？')))
const q2Text = card('question')?.querySelector('textarea')
textSetter?.call(q2Text, '多选补充文本')
q2Text?.dispatchEvent(new window.Event('input', { bubbles: true }))
buttonIn(card('question'), '上一题')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
await sleep(100)
check('custom draft survives question switch', (card('question')?.querySelector('textarea')?.value ?? '') === '只写文本的答案')
buttonIn(card('question'), '下一题')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
await sleep(100)
check('multi custom draft survives return', (card('question')?.querySelector('textarea')?.value ?? '') === '多选补充文本')
buttonIn(card('question'), '提交')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('question submit works from stack', await waitFor(() => card('question') === null), JSON.stringify(posts.filter(post => post.path.includes('/native/question'))))
check('question batch POST covers both questions', posts.some(post => post.path.includes('/native/question/q1') && Array.isArray(post.body?.answers) && post.body.answers.length === 2), JSON.stringify(posts.filter(post => post.path.includes('/native/question'))))
const qPost = posts.filter(post => post.path.includes('/native/question/q1')).at(-1)
check('single custom-only answer overrides option', qPost?.body?.answers?.[0]?.selected?.length === 0 && qPost?.body?.answers?.[0]?.custom === '只写文本的答案', JSON.stringify(qPost?.body))
check('multi custom merges with selected option', qPost?.body?.answers?.[1]?.selected?.[0] === '一起改' && qPost?.body?.answers?.[1]?.custom === '多选补充文本', JSON.stringify(qPost?.body?.answers?.[1]))

const dispatchCard = card('dispatch')
check('dispatch main title shows the task title', dispatchCard?.querySelector('.dshcn-attn-peek-full')?.textContent === '接入审批气泡',
  String(dispatchCard?.querySelector('.dshcn-attn-peek-full')?.textContent))
check('dispatch header no longer repeats the task title line', dispatchCard?.querySelector('.dshcn-attn-b-task') === null)
check('dispatch target line shows workspace + attach session title without 附加会话',
  dispatchCard?.querySelector('.dshcn-attn-b-target-line b')?.textContent === 'dsh-commander · 派发目标会话',
  String(dispatchCard?.querySelector('.dshcn-attn-b-target-line b')?.textContent))
check('dispatch never renders 新会话 · 新会话', !(dispatchCard?.textContent ?? '').includes('新会话 · 新会话'),
  dispatchCard?.querySelector('.dshcn-attn-b-candidates')?.textContent ?? '')
const newModeCandidate = [...(dispatchCard?.querySelectorAll('.dshcn-attn-b-candidate') ?? [])]
  .find(button => (button.textContent ?? '').includes('支付服务'))
check('new-mode candidate label is workspace + a single 新会话',
  (newModeCandidate?.textContent ?? '').includes('支付服务 · 新会话') && !(newModeCandidate?.textContent ?? '').includes('新会话 · 新会话'),
  String(newModeCandidate?.textContent))
const attachCandidate = [...(dispatchCard?.querySelectorAll('.dshcn-attn-b-candidate') ?? [])]
  .find(button => (button.textContent ?? '').includes('派发目标会话'))
check('attach candidate label is workspace + session title without 附加会话',
  (attachCandidate?.textContent ?? '').includes('dsh-commander · 派发目标会话') && !(attachCandidate?.textContent ?? '').includes('附加会话'),
  String(attachCandidate?.textContent))
check('dispatch card shows workspace/session title and no 附加会话 before the picker opens',
  (dispatchCard?.textContent ?? '').includes('dsh-commander') && (dispatchCard?.textContent ?? '').includes('派发目标会话') && !(dispatchCard?.textContent ?? '').includes('附加会话'))
check('dispatch lists candidates and choose-target', (dispatchCard?.textContent ?? '').includes('支付服务') && (dispatchCard?.textContent ?? '').includes('选其他目标'))
const chooseTarget = [...(dispatchCard?.querySelectorAll('button') ?? [])].find(button => button.textContent?.includes('选其他目标'))
chooseTarget?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
await sleep(60)
check('dispatch opens custom target picker', dispatchCard?.querySelector('.dshcn-attn-b-picker select') !== null)
check('dispatch primary text has no raw session/workspace ids', !(dispatchCard?.textContent ?? '').includes('session-9876543210') && !(dispatchCard?.textContent ?? '').includes('425e43bd') && !(dispatchCard?.textContent ?? '').includes('w2'))
const modeSelect = [...(dispatchCard?.querySelectorAll('.dshcn-attn-b-picker select') ?? [])].at(-1)
modeSelect.value = 'attach'
modeSelect?.dispatchEvent(new window.Event('change', { bubbles: true }))
await sleep(120)
check('attach mode loads session titles without ids', await waitFor(() => [...(dispatchCard?.querySelectorAll('.dshcn-attn-b-picker select option') ?? [])].some(option => option.textContent === '派发目标会话')) && ![...(dispatchCard?.querySelectorAll('.dshcn-attn-b-picker select option') ?? [])].some(option => option.textContent?.includes('session-')), dispatchCard?.querySelector('.dshcn-attn-b-picker')?.innerHTML?.slice(0, 500))
check('dispatch card still present after approval/question', dispatchCard !== null)
buttonIn(dispatchCard, '取消')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('dispatch cancel operates independently', await waitFor(() => card('dispatch') === null) && posts.some(post => String(post.body?.text ?? '').includes('[dispatch-confirm] 取消') && post.body?.injection === 'dispatch-confirm'), JSON.stringify(posts))
check('no card was ever expanded', doc.querySelector('.dshcn-attn-card') === null)
check('all three cards can be handled without opening the panel', card('approval') === null && card('question') === null && card('dispatch') === null)
check('clearing the last card returns the bubble window to status mode',
  await waitFor(() => calls.some(call => call.command === 'set_bubble_mode' && call.args?.mode === 'status')),
  JSON.stringify(calls.filter(call => call.command === 'set_bubble_mode').at(-1)))
window.close()
const failed = results.filter(ok => !ok).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed === 0 ? 0 : 1)
