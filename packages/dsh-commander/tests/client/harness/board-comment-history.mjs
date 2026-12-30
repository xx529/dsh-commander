#!/usr/bin/env node
/**
 * 任务卡评论区「历史评论」harness（真实 `lib/client.js` + jsdom）。
 *
 * 覆盖（2026-12-30 设计落地 + 用户两处调整）：
 *  - 打开评论区拉 detail.comments；按 parentId 分组；角色 / 轮次 / 状态 / 日期规则 / 通知状态；
 *  - 不再渲染两行小字（只通知指挥官… / 独立保存…）；
 *  - 图标 toggle 收起/再开保留草稿；发送中 pending → 成功后追加、保持展开、清空并聚焦、toast；
 *  - 发送失败保留草稿；长评论测量溢出后展开/收起；
 *  - 10 串 → 只显示最近 8 串，更早的 N 条按次展开；
 *  - 新回复：不在底部只浮 pill（不抢 scrollTop），点击跳到新回复并聚焦；在底部自动滚并高亮；
 *  - 空态 / 错误 + 重试；归档卡复用评论区（走 detail）。
 *
 * 用法：node board-comment-history.mjs [lib/client.js]
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createTranslate } from '../../../src/client/locales.ts'
import { normalizeTaskDetail } from '../../../src/client/state.ts'

const here = dirname(fileURLToPath(import.meta.url))
function depRequire() {
  const modules = process.env.DSH_COMMANDER_HARNESS_MODULES
  if (modules !== undefined && modules !== '') return createRequire(resolve(modules, 'harness-anchor.cjs'))
  return createRequire(fileURLToPath(import.meta.url))
}
const req = depRequire()
function load(name) {
  try { return req(name) } catch (error) {
    console.error(`[board-comment-history] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-comment-history] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
    process.exit(2)
  }
}

const { JSDOM } = load('jsdom')
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost/', pretendToBeVisual: true,
})
const { window } = dom
globalThis.window = window
globalThis.document = window.document
try { globalThis.navigator = window.navigator } catch { /* read-only */ }
for (const key of ['Node', 'Element', 'HTMLElement', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent', 'localStorage']) {
  if (window[key] !== undefined) globalThis[key] = window[key]
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = load('react')
const { createRoot } = load('react-dom/client')
const { act } = React
const jsxRuntime = load('react/jsx-runtime')

let loaded = null
window.__ModuleLoader__ = { load(options) { loaded = options } }
// eslint-disable-next-line no-new-func
new Function('window', readFileSync(clientPath, 'utf8'))(window)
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

const t = createTranslate('zh')
// 真实 bug 夹具（2026-12-30 只读快照）：任务 running 第 2 轮，comments 是第 1 轮 review 的两条真实评论。
const liveFixture = JSON.parse(readFileSync(new URL('../fixtures/task-mya7ajja77b6a9-comments.json', import.meta.url), 'utf8'))
const checks = []
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok) })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === '' ? '' : ` — ${detail}`}`)
}

const baseNow = Date.now()
const midnight = new Date(baseNow); midnight.setHours(0, 0, 0, 0)
const todayAt = midnight.getTime() + 62_000  // 当日 00:01（本地）→ 只显示 HH:mm
const yesterdayNoon = new Date(midnight.getFullYear(), midnight.getMonth(), midnight.getDate() - 1, 12, 0, 0).getTime()
const lastYearNoon = new Date(midnight.getFullYear() - 1, 11, 31, 23, 59, 0).getTime()
const pad2 = (n) => String(n).padStart(2, '0')

const task = {
  id: 'task_comment_history', title: '评论历史测试卡', status: 'review', workspaceId: 'ws_comment', workspaceName: 'Work',
  requirement: '评论历史', priority: 'normal', round: 1,
  primarySessionId: 'sess_comment', primarySessionTitle: '评论历史', primarySessionTitleState: 'ready',
  createdAt: todayAt, statusEnteredAt: todayAt, updatedAt: todayAt, lastActivityAt: todayAt,
  acceptanceCount: 1, evidenceInsufficientCount: 0,
}

let comments = []
let detailCalls = 0
let detailMode = 'ok'
let detailError = 'detail boom'
let detailFailuresBeforeOk = 0
let commentsForDetail = () => comments.map(item => ({ ...item }))
let commentImpl = async (taskId, text) => ({
  ok: true,
  data: { ok: true, taskId, commentId: 'cmt_sent_default', notified: true, duplicate: false },
})
const getTaskDetail = async (taskId) => {
  detailCalls += 1
  // 关键：走真实 client 的 normalizeTaskDetail（而不是 mock 直接返回 { comments } 的假形状）。
  // 真实 GET detail 的 comments 在顶层；normalizeTaskDetail 漏字段时这里就会只剩下 timeline 投影。
  const detailOf = (taskRow) => normalizeTaskDetail({ ok: true, task: taskRow, acceptance: [], timeline: [], comments: commentsForDetail(), sessions: [], rev: 1 })
  if (taskId === 'task_arch') {
    return { ok: true, data: detailOf({ ...archiveTask, status: 'archived' }) }
  }
  if (detailFailuresBeforeOk > 0) {
    detailFailuresBeforeOk -= 1
    return { ok: false, failure: { ok: false, code: 'internal', message: detailError } }
  }
  if (detailMode === 'error') return { ok: false, failure: { ok: false, code: 'internal', message: detailError } }
  return { ok: true, data: detailOf(task) }
}

let view
let archiveTasks = []
let archiveTask = { id: 'task_arch', title: '归档评论测试卡', status: 'archived', workspaceId: 'ws_comment', workspaceName: 'Work', priority: 'normal', round: 2, createdAt: yesterdayNoon, updatedAt: yesterdayNoon, archivedAt: yesterdayNoon, lastActivityAt: yesterdayNoon }
const listeners = new Set()
function baseView(taskRow) {
  return {
    rev: 1, connection: 'live',
    binding: { sessionId: 'sess_comment', workspaceId: 'ws_comment', workspacePath: '/tmp/comment', model: { provider: 'deepseek', model: 'deepseek-flash' } },
    commanderStatus: 'bound', panel: 'present', counts: { review: 1 },
    workspaces: [{ id: 'ws_comment', name: 'Work', path: '/tmp/comment', allowed: true, summary: '', policy: 'inherit' }],
    tasks: [taskRow], workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
    ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
    boardRead: {}, activity: null, lastEventAt: baseNow, rotation: null, formerCommanders: [], dependencyDefaultMode: 'done',
  }
}
const store = {
  getSnapshot: () => view,
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
  start() {}, dispose() {}, refresh: async () => {},
  send: async () => ({ ok: true, messageId: 'req' }), sendInjection: async () => ({ ok: true, messageId: 'req' }),
  loadConfig: async () => {}, listSessions: async () => ({ ok: true, data: { sessions: [], truncated: false } }),
  bind: async () => ({ ok: true, data: {} }), saveConfig: async () => ({ ok: true, data: {} }),
  saveWorkspaces: async () => ({ ok: true, data: [] }), testJev: async () => ({ ok: true, data: { ok: true } }),
  patchBoardTask: async () => ({ ok: true, data: {} }), archiveTask: async () => ({ ok: true, data: {} }),
  cancelTask: async () => ({ ok: true, data: {} }), restoreTask: async () => ({ ok: true, data: {} }),
  acceptTask: async () => ({ ok: true, data: {} }), reworkTask: async () => ({ ok: true, data: {} }),
  repairTaskReply: async () => ({ ok: true, data: {} }),
  getTaskDetail,
  commentTask: async (taskId, text) => commentImpl(taskId, text),
  clearNotice() {}, setEntryPosition() {}, saveEntryPos: async () => {},
  markBoardTaskRead: async () => ({ ok: true, data: { boardRead: {}, rev: 1 } }),
  onEvent: () => () => {},
  loadArchive: async () => ({
    ok: true,
    data: {
      tasks: archiveTasks.map(row => ({ ...row })), nextCursor: null, total: archiveTasks.length,
      summary: { archivedCount: archiveTasks.length, cancelledCount: 0, last30dCount: archiveTasks.length }, months: [], rev: 1,
    },
  }),
  continueTask: async () => ({ ok: true, data: {} }),
  setDependencyUnlock: async () => ({ ok: true, data: {} }),
  setTaskDependencies: async () => ({ ok: true, data: {} }),
  rotateCommander: async () => ({ ok: true, data: {} }),
}

let root
let container
let currentProps
async function mountFresh() {
  if (root !== undefined) {
    await act(async () => { root.unmount() })
    container?.remove()
  }
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  currentProps = { ...board.options.inject(), store, t, closeBoard: () => {}, openSession: () => {}, showConversation: () => {}, previewSession: () => false }
  await act(async () => { root.render(React.createElement(board.component, currentProps)) })
  await flush()
}
async function flush(rounds = 4) {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  }
}
async function wait(ms) {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, ms)) })
  await flush()
}
async function click(el) {
  if (!el) throw new Error('click target missing')
  await act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })) })
  await flush()
}
function typeInto(el, text) {
  if (!el) throw new Error('textarea missing')
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
  setter.call(el, text)
  el.dispatchEvent(new window.Event('input', { bubbles: true }))
}
async function setDraft(text) {
  await act(async () => { typeInto(q('[data-role="comment-input"]'), text) })
  await flush()
}
function q(selector) { return container.querySelector(selector) }
function qa(selector) { return [...container.querySelectorAll(selector)] }
const commentBtn = () => q('[data-action="comment"]')
const tray = () => q('[data-role="comment-composer"]')
async function openTray() {
  await click(commentBtn())
  await wait(10)
}
async function bumpTask(patch = {}) {
  view = { ...view, tasks: view.tasks.map(row => row.id === task.id ? { ...row, ...patch } : row) }
  await act(async () => { for (const listener of [...listeners]) listener() })
  await flush()
}
async function bumpRev() {
  view = { ...view, rev: (view.rev ?? 1) + 1 }
  await act(async () => { for (const listener of [...listeners]) listener() })
  await flush()
}

function makeInitialComments() {
  return [
    {
      id: 'cmt_today_root', author: 'user', text: '今天的评论：请确认历史评论展示。', at: todayAt, round: 1,
      requestId: 'req_today_root', status: 'review', notifiedAt: todayAt + 50,
    },
    {
      id: 'cmt_today_reply', author: 'commander', text: '收到，已经按设计实现了。', at: todayAt + 30_000, round: 1,
      requestId: 'req_today_reply', parentId: 'cmt_today_root', status: 'review',
    },
    {
      id: 'cmt_older_root', author: 'user', text: '昨天的评论：非当天应带日期。', at: yesterdayNoon, round: 1,
      requestId: 'req_older_root', status: 'done',
    },
    {
      id: 'cmt_older_reply', author: 'commander', text: '对，昨天 + 待验收时也保留轮次。', at: yesterdayNoon + 60_000, round: 1,
      requestId: 'req_older_reply', parentId: 'cmt_older_root', status: 'done',
    },
  ]
}

// ============================================================================
// 1) 主流程：打开 → 拉 detail → 分组 / 字段 / 日期 / 两行小字移除
// ============================================================================
comments = makeInitialComments()
view = baseView(task)
await mountFresh()
await openTray()

check('点评论图标展开评论区（仍是旧 data-role=comment-composer 以兼容既有 harness）', tray() !== null && commentBtn()?.getAttribute('aria-expanded') === 'true')
check('打开时调了一次 getTaskDetail（comments 不在快照里）', detailCalls === 1, `calls=${detailCalls}`)
check('detail 加载完：phase=ready，4 条消息 / 2 个讨论串 / 2 个回复组', q('[data-role="comment-composer"]')?.getAttribute('data-comment-phase') === 'ready'
  && qa('.dshc-ct-msg').length === 4 && qa('.dshc-ct-thread').length === 2 && qa('.dshc-ct-replies').length === 2,
  `phase=${q('[data-role="comment-composer"]')?.getAttribute('data-comment-phase')} msgs=${qa('.dshc-ct-msg').length}`)
check('讨论串按 root.at 升序（早的在上）', qa('.dshc-ct-thread').map(el => el.getAttribute('data-root-id')).join(',') === 'cmt_older_root,cmt_today_root')
check('作者一眼可见：你 / 指挥官 / 你 / 指挥官', qa('.dshc-ct-who').map(el => el.textContent).join(',') === '你,指挥官,你,指挥官', qa('.dshc-ct-who').map(el => el.textContent).join(','))
check('回复只有一级：data-author=commander 的 data-reply=true，挂在对应 thread 内', qa('.dshc-ct-msg[data-reply="true"]').length === 2
  && qa('.dshc-ct-replies .dshc-ct-msg').every(el => el.getAttribute('data-author') === 'commander'))
check('每条都带第 1 轮 chip', qa('.dshc-ct-ctx').length === 4 && qa('.dshc-ct-ctx').every(el => el.textContent === '第 1 轮'))
check('评论时状态 chip 只在 status 与当前不同时出现（昨天 done vs 今天 review）', qa('.dshc-ct-was').length === 2
  && qa('.dshc-ct-was').every(el => (el.textContent ?? '').includes('评论时 · 已验收')), qa('.dshc-ct-was').map(el => el.textContent).join(' | '))

const timeEls = qa('.dshc-ct-time')
const shown = timeEls.map(el => el.textContent ?? '')
check('当天评论只显示 HH:mm（不带日期）', /^\d{2}:\d{2}$/u.test(shown[2] ?? '') && /^\d{2}:\d{2}$/u.test(shown[3] ?? ''), `shown=${shown.join(' | ')}`)
const yesterdayDate = new Date(yesterdayNoon)
const yesterdayMd = `${pad2(yesterdayDate.getMonth() + 1)}-${pad2(yesterdayDate.getDate())}`
check('非当天同年显示 MM-DD HH:mm', shown[0] === `${yesterdayMd} 12:00` && shown[1] === `${yesterdayMd} 12:01`, `shown=${shown[0]} | ${shown[1]}`)
check('完整时间仍在 title（到秒）/ aria-label / datetime', timeEls.length === 4 && timeEls.every(el => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/u.test(el.getAttribute('title') ?? '')
  && /^\d{4}-\d{2}-\d{2}T/u.test(el.getAttribute('datetime') ?? '')
  && (el.getAttribute('aria-label') ?? '').startsWith('完整时间 ')))
check('未通知指挥官提示：仅 notifiedAt 缺省的用户评论（1 条 amber）', qa('.dshc-ct-delivery[data-tone="warn"]').length === 1
  && (qa('.dshc-ct-delivery[data-tone="warn"]')[0]?.textContent ?? '') === '未通知指挥官')
check('指挥官回复不显示通知缺失警告', qa('.dshc-ct-msg[data-author="commander"] .dshc-ct-delivery[data-tone="warn"]').length === 0)
check('两行小字已移除（只通知指挥官… / 独立保存…）', !(container.textContent ?? '').includes('评论只通知指挥官')
  && !(container.textContent ?? '').includes('独立保存，不随时间线折叠')
  && !(container.textContent ?? '').includes('不改状态、不自动派发'))
check('输入框 placeholder / 字数 / 发送 / 取消都保留', q('[data-role="comment-input"]')?.getAttribute('placeholder')?.includes('写下评论') === true
  && q('.dshc-board-comment-count')?.textContent === '0/4000'
  && q('[data-action="comment-submit"]')?.textContent === '发送评论'
  && q('[data-action="comment-cancel"]')?.textContent === '取消')
check('头部：评论 + 总数 pill(4) + 收起按钮', q('.dshc-ct-title')?.textContent?.replace(/\s+/gu, '') === '评论4'
  && q('[data-action="comment-collapse"]')?.getAttribute('aria-label') === '收起评论')
check('滚动容器可聚焦、role=group、aria-label=已有评论', q('.dshc-ct-scroll')?.getAttribute('tabindex') === '0'
  && q('.dshc-ct-scroll')?.getAttribute('role') === 'group' && q('.dshc-ct-scroll')?.getAttribute('aria-label') === '已有评论')
check('初始打开滚到最新（scrollTop = scrollHeight；jsdom 下均为 0 也一致）', q('.dshc-ct-scroll')?.scrollTop === q('.dshc-ct-scroll')?.scrollHeight)
check('打开后焦点在 textarea（无 coarse 指针时）', document.activeElement === q('[data-role="comment-input"]'))

// 2) toggle：再点图标收起（保持草稿），再开不重复拉 detail
await setDraft('草稿保留测试')
await click(commentBtn())
check('再点评论图标 = 收起（旧实现是 no-op）；aria-expanded=false；输入区卸载', tray() === null && commentBtn()?.getAttribute('aria-expanded') === 'false')
await click(commentBtn())
await wait(10)
check('重新打开：草稿保留、不重复拉详情（updatedAt 未变）', q('[data-role="comment-input"]')?.value === '草稿保留测试' && detailCalls === 1, `calls=${detailCalls}`)
await setDraft('')

// 3) 发送：pending → 成功追加、保持展开、清空并聚焦
let releaseComment = null
commentImpl = (taskId, text) => new Promise(resolve => { releaseComment = resolve })
const sentAt = Date.now()
await setDraft('正在发送的评论')
await click(q('[data-action="comment-submit"]'))
check('发送中：按钮文案 发送中… 且禁用；textarea 禁用', q('[data-action="comment-submit"]')?.textContent === '发送中…'
  && q('[data-action="comment-submit"]')?.disabled === true && q('[data-role="comment-input"]')?.disabled === true)
check('发送中：底部本地 pending 行（data-pending=true，半透明样式钩子，不计入计数 4）', qa('.dshc-ct-msg[data-pending="true"]').length === 1
  && (q('.dshc-ct-msg[data-pending="true"]')?.textContent ?? '').includes('正在发送的评论')
  && (q('.dshc-ct-msg[data-pending="true"]')?.textContent ?? '').includes('发送中…')
  && q('.dshc-ct-count')?.textContent === '4', `count=${q('.dshc-ct-count')?.textContent}`)
comments = [...comments, { id: 'cmt_sent_1', author: 'user', text: '正在发送的评论', at: sentAt, round: 1, requestId: 'req_sent_1', status: 'review', notifiedAt: sentAt + 50 }]
await act(async () => { releaseComment?.({ ok: true, data: { ok: true, taskId: task.id, commentId: 'cmt_sent_1', notified: true, duplicate: false } }) })
await wait(30)
check('发送成功：评论区保持展开（不关闭）', tray() !== null && commentBtn()?.getAttribute('aria-expanded') === 'true')
check('发送成功：pending 换成权威评论；计数 4→5；新评论追加为最后一条', q('.dshc-ct-msg[data-pending="true"]') === null
  && q('.dshc-ct-count')?.textContent === '5' && qa('.dshc-ct-thread').length === 3
  && qa('.dshc-ct-thread').at(-1)?.getAttribute('data-root-id') === 'cmt_sent_1')
check('发送成功：新评论高亮（data-fresh）并显示 已通知指挥官', q('.dshc-ct-msg[data-comment-id="cmt_sent_1"][data-fresh="true"]') !== null
  && (q('.dshc-ct-msg[data-comment-id="cmt_sent_1"]')?.textContent ?? '').includes('已通知指挥官'))
check('发送成功：textarea 清空、按钮禁用、焦点回到 textarea', q('[data-role="comment-input"]')?.value === ''
  && q('[data-action="comment-submit"]')?.disabled === true && document.activeElement === q('[data-role="comment-input"]'))
check('发送成功：重拉 detail 校准（从 1 次增加到 >=2 次）', detailCalls >= 2, `calls=${detailCalls}`)
check('发送成功：沿用现有 toast 文案（已通知指挥官）', (q('.dshc-gate-toast')?.textContent ?? '').includes('评论已发送，已通知指挥官')
  || (container.textContent ?? '').includes('评论已发送，已通知指挥官'))

// 4) 发送失败：移除 pending、保留草稿与焦点、toast 错误
commentImpl = async () => ({ ok: false, failure: { ok: false, code: 'conflict', message: '发送被打断，请重试' } })
await setDraft('失败保留草稿')
await click(q('[data-action="comment-submit"]'))
await wait(10)
check('发送失败：pending 移除；textarea 保留草稿且恢复可用；评论区仍在', q('.dshc-ct-msg[data-pending="true"]') === null
  && q('[data-role="comment-input"]')?.value === '失败保留草稿' && q('[data-role="comment-input"]')?.disabled === false && tray() !== null)
check('发送失败：toast 显示错误信息', (q('.dshc-gate-toast')?.textContent ?? '').includes('发送被打断，请重试'))

// 5) 长评论：按实际渲染溢出给 展开全文 / 收起
const origScrollGetter = Object.getOwnPropertyDescriptor(window.Element.prototype, 'scrollHeight')
const origClientGetter = Object.getOwnPropertyDescriptor(window.Element.prototype, 'clientHeight')
Object.defineProperty(window.Element.prototype, 'scrollHeight', {
  configurable: true,
  get() { return this.classList?.contains('dshc-ct-text') && (this.textContent ?? '').length > 180 ? 170 : 0 },
})
Object.defineProperty(window.Element.prototype, 'clientHeight', {
  configurable: true,
  get() { return this.classList?.contains('dshc-ct-text') ? 85 : 0 },
})
const longAt = todayAt + 120_000
comments = [...comments, { id: 'cmt_long_root', author: 'user', text: '长评论测试。'.repeat(60), at: longAt, round: 1, requestId: 'req_long', status: 'review', notifiedAt: longAt + 10 }]
await bumpTask({ updatedAt: task.updatedAt + 1000 })
await wait(260)
check('长评论出现 展开全文 按钮（仅溢出的那条）', qa('.dshc-ct-expand').length === 1
  && q('.dshc-ct-expand')?.getAttribute('data-comment-id') === 'cmt_long_root'
  && q('.dshc-ct-expand')?.textContent === '展开全文', `expand=${qa('.dshc-ct-expand').map(el => el.textContent).join(',')}`)
check('未展开的长评论带 data-clamp=true', q('.dshc-ct-msg[data-comment-id="cmt_long_root"] .dshc-ct-text')?.getAttribute('data-clamp') === 'true')
await click(q('.dshc-ct-expand'))
check('展开后：data-clamp 移除、按钮变 收起（aria-expanded=true）', q('.dshc-ct-msg[data-comment-id="cmt_long_root"] .dshc-ct-text')?.getAttribute('data-clamp') === null
  && q('.dshc-ct-expand')?.textContent === '收起' && q('.dshc-ct-expand')?.getAttribute('aria-expanded') === 'true')
await click(q('.dshc-ct-expand'))
check('收起后：恢复 data-clamp，按钮变回 展开全文', q('.dshc-ct-msg[data-comment-id="cmt_long_root"] .dshc-ct-text')?.getAttribute('data-clamp') === 'true'
  && q('.dshc-ct-expand')?.textContent === '展开全文')
if (origScrollGetter) Object.defineProperty(window.Element.prototype, 'scrollHeight', origScrollGetter)
if (origClientGetter) Object.defineProperty(window.Element.prototype, 'clientHeight', origClientGetter)

// ============================================================================
// 6) 分页：10 个讨论串 → 最近 8 串，更早的 2 条 → 点开全量
// ============================================================================
comments = Array.from({ length: 10 }, (_, index) => ({
  id: `cmt_many_${index}`, author: 'user', text: `第 ${index + 1} 条讨论串`, at: todayAt + index * 1000, round: 1,
  requestId: `req_many_${index}`, status: 'review', notifiedAt: todayAt + index * 1000 + 10,
}))
await bumpTask({ updatedAt: task.updatedAt + 2000 })
await wait(260)
check('很多条：只显示最近 8 个讨论串；计数 10', qa('.dshc-ct-thread').length === 8 && q('.dshc-ct-count')?.textContent === '10',
  `threads=${qa('.dshc-ct-thread').length} count=${q('.dshc-ct-count')?.textContent}`)
check('顶部「更早的 2 条」出现；可见最旧 = 第 3 条讨论串', q('[data-action="comment-older"]')?.textContent?.includes('更早的 2 条') === true
  && qa('.dshc-ct-thread')[0]?.getAttribute('data-root-id') === 'cmt_many_2')
await click(q('[data-action="comment-older"]'))
check('点「更早的 2 条」：展开到 10 串，按钮消失', qa('.dshc-ct-thread').length === 10 && q('[data-action="comment-older"]') === null)
check('窗口扩张不改变串顺序（最旧 = 第 1 条）', qa('.dshc-ct-thread')[0]?.getAttribute('data-root-id') === 'cmt_many_0')
// 上一批被当成新消息的讨论串会浮 pill：先点掉它（清 unseen），再单独测「不在底部的新回复」。
const stalePill = q('[data-action="comment-new-replies"]')
if (stalePill) await click(stalePill)

// ============================================================================
// 7) 新回复 pill（不在底部，不抢滚动）；点击 → 跳到新回复并聚焦
// ============================================================================
// 让列表处于「不在底部 + 可滚动」的 jsdom 布局替身
const scroller = q('.dshc-ct-scroll')
Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 600 })
Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 272 })
scroller.scrollTop = 0
await act(async () => { scroller.dispatchEvent(new window.Event('scroll')) })
const replyAt = todayAt + 50_000
comments = [...comments, TaskComment('cmt_new_reply', 'commander', '新回复：这条挂在较早的讨论串下。', replyAt, { parentId: 'cmt_many_0', status: 'review', round: 1 })]
await bumpTask({ updatedAt: task.updatedAt + 3000 })
await wait(280)
check('不在底部 + 新回复（较早讨论串）：不抢滚动位置（scrollTop 仍 0）', scroller.scrollTop === 0)
check('浮出可点击的「1 条新回复」pill', q('[data-action="comment-new-replies"]') !== null
  && (q('[data-action="comment-new-replies"]')?.textContent ?? '').includes('1 条新回复')
  && q('[data-action="comment-new-replies"]')?.getAttribute('aria-label') === '查看 1 条新回复')
check('新回复仍挂在其 parentId 的讨论串下（cmt_many_0），不是另起一层', q('[data-root-id="cmt_many_0"] .dshc-ct-replies [data-comment-id="cmt_new_reply"]') !== null)
await click(q('[data-action="comment-new-replies"]'))
const newReplyEl = q('.dshc-ct-msg[data-comment-id="cmt_new_reply"]')
check('点 pill：滚动意图指向新回复、pill 消失、新回复被聚焦并高亮', q('[data-action="comment-new-replies"]') === null
  && newReplyEl?.getAttribute('data-fresh') === 'true' && document.activeElement === newReplyEl)

// 在底部时，新回复属于最后一串 → 自动滚到可见 + 高亮，不出现 pill
scroller.scrollTop = 328 // 600 - 272 → 在底部
await act(async () => { scroller.dispatchEvent(new window.Event('scroll')) })
const autoAt = todayAt + 80_000
comments = [...comments, TaskComment('cmt_auto_reply', 'commander', '自动滚到可见的新回复。', autoAt, { parentId: 'cmt_many_9', status: 'review', round: 1 })]
await bumpTask({ updatedAt: task.updatedAt + 4000 })
await wait(280)
check('在底部 + 新回复属于最后一串：不出现 pill，滚到最新并高亮', q('[data-action="comment-new-replies"]') === null
  && q('.dshc-ct-msg[data-comment-id="cmt_auto_reply"]')?.getAttribute('data-fresh') === 'true' && scroller.scrollTop === 600,
  `scrollTop=${scroller.scrollTop} pill=${q('[data-action="comment-new-replies"]') !== null}`)

// ============================================================================
// 7.5) 真实 bug 回归：task_mya7ajja77b6a9 的 comments 在 round 1 / status review，
//      任务已 running 第 2 轮；detail.comments 必须经过 normalizeTaskDetail 保留下来。
// ============================================================================
comments = liveFixture.comments.map(item => ({ ...item }))
detailMode = 'ok'
detailCalls = 0
view = baseView({ ...task, id: liveFixture.task.id, title: liveFixture.task.title, status: liveFixture.task.status, round: liveFixture.task.round, version: liveFixture.task.version, updatedAt: liveFixture.task.updatedAt })
await mountFresh()
await openTray()
check('真实回归（task_mya7ajja77b6a9）：round 1 评论在 running 第 2 轮仍显示，不是空态', q('[data-role="comment-composer"]')?.getAttribute('data-comment-phase') === 'ready'
  && qa('.dshc-ct-msg').length === 2 && q('.dshc-ct-empty') === null && q('.dshc-ct-count')?.textContent === '2',
  `phase=${q('[data-role="comment-composer"]')?.getAttribute('data-comment-phase')} msgs=${qa('.dshc-ct-msg').length} empty=${q('.dshc-ct-empty') !== null}`)
check('真实回归：评论正文 + 第 1 轮 chip + 评论时 · 待验收（评论 status=review，当前 running）', (q('.dshc-ct-msg')?.textContent ?? '').includes('同时做两件事')
  && q('.dshc-ct-ctx')?.textContent === '第 1 轮' && (q('.dshc-ct-was')?.textContent ?? '').includes('评论时 · 待验收'))
check('真实回归：只有 1 个讨论串，指挥官回复挂在用户评论下', qa('.dshc-ct-thread').length === 1
  && q('.dshc-ct-msg[data-author="commander"][data-reply="true"]') !== null
  && q('.dshc-ct-replies [data-comment-id="cmt_mya9jlx26c3961"]') !== null)
check('真实回归：CommentTray 确实通过 getTaskDetail → normalizeTaskDetail 取到了 comments', detailCalls === 1)

// ============================================================================
// 8) 空态 / 错误 + 重试（重新挂载，避免上一次的已加载状态）
// ============================================================================
comments = []
detailCalls = 0
view = baseView({ ...task, updatedAt: task.updatedAt + 1 })
await mountFresh()
await openTray()
check('空态：一行「还没有评论，写下第一条吧。」；不显示 count pill；textarea 仍可用', q('[data-role="comment-composer"]')?.getAttribute('data-comment-phase') === 'ready'
  && (q('.dshc-ct-empty')?.textContent ?? '') === '还没有评论，写下第一条吧。' && q('.dshc-ct-count') === null
  && q('[data-role="comment-input"]')?.disabled === false)

detailMode = 'error'
detailError = 'detail boom'
comments = makeInitialComments()
detailCalls = 0
view = baseView({ ...task, updatedAt: task.updatedAt + 2 })
await mountFresh()
await openTray()
check('加载失败：error 态 + 文案 + 重试按钮；textarea 不禁用', q('[data-role="comment-composer"]')?.getAttribute('data-comment-phase') === 'error'
  && (q('.dshc-ct-error')?.textContent ?? '').includes('评论加载失败') && q('[data-action="comment-retry"]') !== null
  && q('[data-role="comment-input"]')?.disabled === false)
detailMode = 'ok'
await click(q('[data-action="comment-retry"]'))
await wait(20)
check('重试成功：phase=ready，评论出现，body 不再有 error', q('[data-role="comment-composer"]')?.getAttribute('data-comment-phase') === 'ready'
  && qa('.dshc-ct-msg').length === 4 && q('.dshc-ct-error') === null)
check('重试确实再次请求了详情', detailCalls >= 2, `calls=${detailCalls}`)

// ============================================================================
// 9) 归档卡复用评论区（走 detail；列表行 comments 不在 loadArchive 响应里）
// ============================================================================
archiveTasks = [archiveTask]
comments = makeInitialComments().map(item => ({ ...item, status: 'review' }))
detailCalls = 0
view = baseView(task)
archiveTask = { ...archiveTask, updatedAt: archiveTask.updatedAt + 1 }
await mountFresh()
const tabs = qa('[role="tab"]')
await click(tabs.find(el => (el.textContent ?? '').includes('回收站')))
await wait(40)
check('回收站视图：归档卡出现', q('.dshc-archive-card') !== null)
await click(q('.dshc-archive-card [data-action="archive-comment"]'))
await wait(20)
check('归档卡评论区复用同一个 tray（.dshc-archive-card .dshc-ct-msg）', q('.dshc-archive-card [data-role="comment-composer"]') !== null
  && qa('.dshc-archive-card .dshc-ct-msg').length === 4 && q('.dshc-archive-card [data-action="archive-comment"]')?.getAttribute('aria-expanded') === 'true')
check('归档卡打开评论区也走 getTaskDetail（列表行没有 comments）', detailCalls === 1, `calls=${detailCalls}`)
check('归档卡：comments.status 与当前 archived 不同 → 评论时状态 chip 出现', qa('.dshc-archive-card .dshc-ct-was').length > 0)
check('归档卡评论区同样没有两行小字', !(q('.dshc-archive-card [data-role="comment-composer"]')?.textContent ?? '').includes('评论只通知指挥官')
  && !(q('.dshc-archive-card [data-role="comment-composer"]')?.textContent ?? '').includes('独立保存'))

function TaskComment(id, author, text, at, extra = {}) {
  return { id, author, text, at, round: 1, requestId: `req_${id}`, ...extra }
}

function finish() {
  const failed = checks.filter(item => !item.ok)
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
  if (failed.length > 0) {
    console.log('FAILED:')
    for (const item of failed) console.log(` - ${item.name}`)
    process.exitCode = 1
  }
}
try {
  await act(async () => { root?.unmount() })
} catch { /* ignore */ }
finish()
process.exit(process.exitCode ?? 0)
