#!/usr/bin/env node
/**
 * 任务卡 C「进度徽章」harness（真实 lib/client.js + jsdom）：
 *  - 状态白名单：仅 running/blocked 渲染；queued/review/done/draft/proposed 一律不渲染（即使快照带了旧 workTimeline）。
 *  - 闭合徽章 → 点开浮层（plan 标题 / 75% / 图例 / 4 个阶段 / 当前 note），不在列滚动容器里，点击不打开详情。
 *  - Esc 关闭并归还焦点；点外关闭；关闭按钮归还焦点；再次点击触发器可收起。
 *  - task.updated 状态变化：running→review 后徽章与浮层立刻消失，不残留。
 *  - 全 pending 0% 省略；active 0% 显示 0%；紧凑密度省略，回详细卡恢复。
 * 用法：DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules node board-work-timeline.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fallbackTranslate } from '../../../src/client/locales.ts'
import { STYLES } from '../../../src/client/styles.ts'
import { WINDOW_STYLES } from '../../../src/client/window-styles.ts'

const here = dirname(fileURLToPath(import.meta.url))
function depRequire() {
  const modules = process.env.DSH_COMMANDER_HARNESS_MODULES
  if (modules !== undefined && modules !== '') return createRequire(resolve(modules, 'harness-anchor.cjs'))
  return createRequire(fileURLToPath(import.meta.url))
}
const req = depRequire()
function load(name) {
  try { return req(name) } catch (error) {
    console.error(`[board-work-timeline] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-work-timeline] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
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
for (const key of ['Node', 'Element', 'HTMLElement', 'HTMLTextAreaElement', 'HTMLInputElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'CompositionEvent', 'CustomEvent', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame']) {
  if (window[key] !== undefined) globalThis[key] = window[key]
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
window.localStorage.clear()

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
  throw new Error(`unexpected runtime require: ${id}`)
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
const t = (key, vars) => fallbackTranslate(key, vars)

const checks = []
const check = (id, ok, detail = '') => {
  checks.push({ id, ok: Boolean(ok), detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail === '' ? '' : ` — ${detail}`}`)
}

const STAGE = (id, title, status, note, children) => ({ id, title, status, progress: status === 'done' ? 1 : 0, weight: 1, ...(note === undefined ? {} : { note }), ...(children === undefined ? {} : { children }) })
const TIMELINE = {
  planTitle: 'DSH 官方 IM 入站通道复核',
  updatedAt: new Date('2026-12-21T15:07:50+08:00').getTime(),
  progress: 0.75,
  status: 'active',
  parts: { done: 0.75, active: 0.25, pending: 0, blocked: 0 },
  stages: [
    STAGE('s1', '读取 2026-12-04 基线与本机版本', 'done'),
    STAGE('s2', '核查安装包与官方插件目录', 'done'),
    STAGE('s3', '核查 npm 上相关官方包最新状态', 'done'),
    STAGE('s4', '撰写更新版报告与来源清单', 'active', '开始撰写原主题目录更新版：覆盖本轮结论、版本/dist-tags 变化、webhook seam。'),
  ],
}
// 布局回归用：0 / 20 / 75 / 100% 四档（百分比宽度 1/2/2/3 位）都渲染同一套徽章 DOM。
function layoutTimeline(percent) {
  const progress = percent / 100
  const done = percent === 100
  const zero = percent === 0
  const statuses = done
    ? ['done', 'done', 'done', 'done']
    : zero
      ? ['active', 'pending', 'pending', 'pending']
      : ['done', 'active', 'pending', 'pending']
  const titles = ['确认窄/宽泳道问题', '修复徽章响应式布局', '补齐 harness 与截图验证', '发布 v0.4.9 并检查 live']
  return {
    planTitle: `响应式布局验证 · ${percent}%`,
    updatedAt: now,
    progress,
    status: done ? 'done' : 'active',
    parts: done
      ? { done: 1, active: 0, pending: 0, blocked: 0 }
      : zero
        ? { done: 0, active: 0.25, pending: 0.75, blocked: 0 }
        : { done: progress, active: 0.25, pending: Math.max(0, 0.75 - progress), blocked: 0 },
    stages: titles.map((title, index) => STAGE(`layout-${percent}-${String(index)}`, title, statuses[index], index === 1 && !done && !zero ? '调整进度条与百分比右对齐' : undefined)),
  }
}
const now = Date.now()
function task(id, status, extra = {}) {
  return {
    id, title: `任务 ${id}`, status, workspaceId: 'ws-a', workspaceIds: ['ws-a'], priority: 'normal', round: 1,
    pendingContinue: false, primarySessionId: `sess-${id}`, primarySessionTitle: `会话 ${id}`,
    createdAt: now - 600_000, statusEnteredAt: now - 60_000, sessionCount: 1, acceptanceCount: 0,
    evidenceInsufficientCount: 0, lastActivityAt: now - 60_000, updatedAt: now - 60_000,
    capability: { status: 'applied', enabledCount: 1, disabledCount: 0 },
    dependsOn: [], waitingFor: [], gatingWaitingFor: [], ready: false, hasPendingDependents: false, pendingDispatch: false,
    ...extra,
  }
}
let state = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_commander', workspaceId: 'ws-a', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: {},
  workspaces: [{ id: 'ws-a', name: 'dsh-commander', path: '/tmp/a', allowed: true, summary: '', policy: 'inherit' }],
  tasks: [],
  workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
}
const baseTasks = () => [
  task('t-running', 'running', { workTimeline: TIMELINE }),
  task('t-blocked', 'blocked', { workTimeline: TIMELINE, block: { reason: '等待确认', code: 'manual', since: now - 60_000 } }),
  task('t-queued', 'queued', { workTimeline: TIMELINE }),
  task('t-review', 'review', { workTimeline: TIMELINE }),
  task('t-done', 'done', { workTimeline: TIMELINE }),
  task('t-draft', 'draft', { workTimeline: TIMELINE }),
  task('t-proposed', 'proposed', { workTimeline: TIMELINE }),
]
state.tasks = baseTasks()
const listeners = new Set()
const detailRequests = []
const store = {
  getSnapshot: () => state,
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
  start() {}, dispose() {}, refresh: async () => {},
  send: async () => ({ ok: true }), sendInjection: async () => ({ ok: true }),
  loadConfig: async () => {}, listSessions: async () => ({ ok: true, data: { sessions: [], truncated: false } }),
  bind: async () => ({ ok: true, data: {} }), saveConfig: async () => ({ ok: true, data: {} }),
  saveWorkspaces: async () => ({ ok: true, data: [] }), testJev: async () => ({ ok: true, data: { ok: true } }),
  patchBoardTask: async () => ({ ok: true, data: {} }), archiveTask: async () => ({ ok: true, data: {} }),
  cancelTask: async () => ({ ok: true, data: {} }), restoreTask: async () => ({ ok: true, data: {} }),
  acceptTask: async () => ({ ok: true, data: {} }), reworkTask: async () => ({ ok: true, data: {} }),
  repairTaskReply: async () => ({ ok: true, data: {} }),
  markBoardTaskRead: async () => ({ ok: true, data: { boardRead: {} } }),
  getTaskDetail: (taskId) => new Promise(resolve => { detailRequests.push({ taskId, resolve }) }),
  clearNotice() {}, setEntryPosition() {}, saveEntryPos: async () => {},
}
const style = document.createElement('style')
style.textContent = `${WINDOW_STYLES}\n${STYLES}\nhtml, body { margin: 0; height: 100%; }\n#root { height: 100vh; }\n`
document.head.appendChild(style)
const outDir = resolve(here, '../../artifacts/board-work-timeline')
mkdirSync(outDir, { recursive: true })
const container = document.createElement('div')
document.body.appendChild(container)
const root = createRoot(container)
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }
const render = async () => { await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) }); await flush() }
const click = async (element) => { await act(async () => { element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })) }); await flush() }
const keyEscape = async () => { await act(async () => { document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) }); await flush() }
const pointerDown = async (target) => { await act(async () => { target.dispatchEvent(new window.Event('pointerdown', { bubbles: true })) }); await flush() }
const setTasks = async (tasks) => {
  await act(async () => {
    state = { ...state, tasks }
    for (const listener of [...listeners]) listener()
    await Promise.resolve()
  })
  await flush()
}

await render()
const q = (selector) => container.querySelector(selector)
const qa = (selector) => [...container.querySelectorAll(selector)]
const badgeOf = (id) => q(`.dshc-wtl-badge[data-task-id="${id}"]`)
const pop = () => q('.dshc-wtl-pop')
const triggerText = (node) => node?.textContent?.replace(/\s+/gu, ' ').trim() ?? ''

// 1) 状态白名单
check('只有 running / blocked 卡渲染 Timeline 徽章', qa('.dshc-wtl-badge').length === 2 && badgeOf('t-running') !== null && badgeOf('t-blocked') !== null, `count=${qa('.dshc-wtl-badge').length}`)
for (const status of ['queued', 'review', 'done', 'draft', 'proposed']) {
  check(`${status} 卡不渲染 Timeline 徽章（即使带了旧 workTimeline）`, badgeOf(`t-${status}`) === null)
}
const running = badgeOf('t-running')
check('闭合徽章含 75% / 已完成 3/4 与当前阶段', triggerText(running).includes('75%') && running.getAttribute('aria-label')?.includes('3/4') === true && running.getAttribute('aria-label')?.includes('撰写更新版报告与来源清单') === true, triggerText(running))
check('徽章初始 aria-expanded=false', running.getAttribute('aria-expanded') === 'false')

// 2) 点开浮层
await click(running)
const popup = pop()
writeFileSync(resolve(outDir, 'open.html'), `<!doctype html><meta charset="utf-8"><style>${WINDOW_STYLES}\n${STYLES}\nhtml, body { margin: 0; height: 100%; }\n#root { height: 100vh; }</style><div id="root">${container.innerHTML}</div><script>window.addEventListener('load', () => { const a = document.querySelector('.dshc-wtl-badge[data-task-id="t-running"]'); const p = document.querySelector('.dshc-wtl-pop'); if (a && p) { const r = a.getBoundingClientRect(); p.style.left = r.left + 'px'; p.style.top = (r.bottom + 8) + 'px'; p.style.setProperty('--dshc-wtl-arrow-x', Math.round(Math.min(42, r.width / 2)) + 'px'); } });</script>`)
check('点击徽章打开 Timeline 浮层', popup !== null && running.getAttribute('aria-expanded') === 'true')
check('点徽章不打开任务详情', q('.dshc-dm') === null && detailRequests.length === 0, `detailRequests=${detailRequests.length}`)
check('浮层挂载在列滚动容器之外（BoardPage 根层）', popup !== null && popup.closest('.dshc-board-column-body') === null && popup.closest('.dshc-board') !== null)
check('浮层含计划标题 / 大号 75% / 3/4 概览', popup?.textContent?.includes('DSH 官方 IM 入站通道复核') === true && popup?.querySelector('.dshc-wtl-score')?.textContent === '75%' && popup?.textContent?.includes('3 / 4 阶段已完成') === true)
check('浮层含 4 个阶段、当前状态与当前 note', popup?.querySelectorAll('.dshc-wtl-stage').length === 4 && popup?.textContent?.includes('撰写更新版报告与来源清单') === true && popup?.textContent?.includes('进行中') === true && popup?.textContent?.includes('开始撰写原主题目录更新版') === true)
check('浮层含四色图例（已完成 75% / 进行中 25% / 待处理 0% / 阻塞 0%）', [...(popup?.querySelectorAll('.dshc-wtl-legend-item') ?? [])].map(node => node.textContent?.replace(/\s+/gu, ' ').trim()).join('|') === '已完成75%|进行中25%|待处理0%|阻塞0%', [...(popup?.querySelectorAll('.dshc-wtl-legend-item') ?? [])].map(node => node.textContent?.replace(/\s+/gu, ' ').trim()).join('|'))
check('打开后焦点落在关闭按钮', document.activeElement === popup?.querySelector('.dshc-wtl-pop-close'))
check('浮层有 role=dialog 与可访问名称', popup?.getAttribute('role') === 'dialog' && popup?.getAttribute('aria-labelledby') !== null)

// 3) Esc 关闭 + 焦点归还
await keyEscape()
check('Esc 关闭浮层', pop() === null && badgeOf('t-running')?.getAttribute('aria-expanded') === 'false')
check('Esc 后焦点归还到触发器', document.activeElement === badgeOf('t-running'))

// 4) 点外关闭
await click(badgeOf('t-running'))
check('再次打开浮层', pop() !== null)
await pointerDown(document.body)
check('点浮层外关闭', pop() === null)
check('点外关闭不强制把焦点抢回触发器', document.activeElement !== badgeOf('t-running'))

// 5) 关闭按钮 + 焦点归还
await click(badgeOf('t-running'))
await click(pop()?.querySelector('.dshc-wtl-pop-close'))
check('关闭按钮关闭浮层并把焦点还给触发器', pop() === null && document.activeElement === badgeOf('t-running'))

// 6) task.updated：running → review 立刻消失，不残留
await click(badgeOf('t-running'))
check('状态变化前浮层已打开', pop() !== null)
const staleReview = task('t-running', 'review', { workTimeline: TIMELINE })
await setTasks([staleReview, ...baseTasks().filter(item => item.id !== 't-running')])
check('running → review 后徽章立刻消失（即使旧 workTimeline 仍在）', badgeOf('t-running') === null)
check('状态变化后已打开的浮层立即卸载', pop() === null)
check('review 卡存在且没有任何 Timeline 徽章', q('.dshc-board-card[data-task-id="t-running"]') !== null && qa('.dshc-wtl-badge').length === 1)

// 7) 未开始省略 / active 0% 显示
const pendingTimeline = {
  planTitle: '刚建好的计划', updatedAt: now, progress: 0, status: 'pending',
  parts: { done: 0, active: 0, pending: 1, blocked: 0 },
  stages: [STAGE('p1', '等待开始 A', 'pending'), STAGE('p2', '等待开始 B', 'pending')],
}
await setTasks([task('t-running', 'running', { workTimeline: pendingTimeline }), ...baseTasks().filter(item => item.id !== 't-running')])
check('全 pending 且 0%：整块省略，不占位', badgeOf('t-running') === null)
const zeroTimeline = { ...pendingTimeline, progress: 0, status: 'active', parts: { done: 0, active: 1, pending: 0, blocked: 0 }, stages: [{ ...STAGE('p1', '刚开始的第一步', 'active', '刚开工'), progress: 0 }, STAGE('p2', '等待开始 B', 'pending')] }
await setTasks([task('t-running', 'running', { workTimeline: zeroTimeline }), ...baseTasks().filter(item => item.id !== 't-running')])
check('active 但 0%：仍显示 0% + 当前阶段', badgeOf('t-running') !== null && triggerText(badgeOf('t-running')).includes('0%') && triggerText(badgeOf('t-running')).includes('刚开始的第一步'), triggerText(badgeOf('t-running')))

// 8) 紧凑密度隐藏；回详细卡恢复
await setTasks(baseTasks())
check('恢复详细卡后徽章数回到 2', qa('.dshc-wtl-badge').length === 2)
await click(q('.dshc-board-density-option[data-density="compact"]'))
check('紧凑密度不显示 Timeline 徽章', qa('.dshc-wtl-badge').length === 0)
await click(q('.dshc-board-density-option[data-density="detailed"]'))
check('切回详细密度后徽章恢复', qa('.dshc-wtl-badge').length === 2)

// 9) 宽窄样式（jsdom 不跑容器查询，检查真实 CSS 规则存在）
const wtlCss = STYLES.slice(STYLES.indexOf('/* ------------------------------------------------- C 进度徽章'), STYLES.indexOf('.dshc-board-card-run', STYLES.indexOf('/* ------------------------------------------------- C 进度徽章')))
check('CSS 进度条 flex 弹性 + 百分比固定右对齐，窄卡不再隐藏进度条',
  wtlCss.includes('flex: 1 1 0;') && wtlCss.includes('width: 3ch;') && wtlCss.includes('text-align: right;')
    && wtlCss.includes('@container card (max-width: 200px)') && wtlCss.includes('@container card (max-width: 166px)')
    && !/\.dshc-wtl-top \.dshc-wtl-bar\s*\{[^}]*display:\s*none;/su.test(wtlCss)
    && !/\.dshc-wtl-top \.dshc-wtl-bar\s*\{[^}]*max-width:/su.test(wtlCss))
check('CSS 全部走 DSH 语义令牌（无硬编码主题 hex）', !/#[0-9a-fA-F]{3,8}/u.test(wtlCss.replace(/rgba\([^)]*\)/gu, '')), 'has hex')

const failed = checks.filter(item => !item.ok)
writeFileSync(resolve(outDir, 'result.json'), JSON.stringify({ checks, failed: failed.length, rendered: { badges: qa('.dshc-wtl-badge').length } }, null, 2))
// DOM 快照（闭合态；仅供审计）
await setTasks(baseTasks())
writeFileSync(resolve(outDir, 'board.html'), `<!doctype html><meta charset="utf-8"><style>${WINDOW_STYLES}\n${STYLES}</style>${container.innerHTML}`)
// 响应式布局测量页：同一列四张不同百分比 + 一张 blocked 20%，供 Chrome CDP 实际量 rect。
await setTasks([
  task('layout-0', 'running', { title: '布局 0% · 刚开始', workTimeline: layoutTimeline(0) }),
  task('layout-20', 'running', { title: '布局 20% · 窄/宽对照', workTimeline: layoutTimeline(20) }),
  task('layout-75', 'running', { title: '布局 75% · 三阶段完成', workTimeline: layoutTimeline(75) }),
  task('layout-100', 'running', { title: '布局 100% · 全部阶段完成', workTimeline: layoutTimeline(100) }),
  task('layout-blocked-20', 'blocked', { title: '布局 blocked 20%', workTimeline: layoutTimeline(20), block: { reason: '等待确认', code: 'manual', since: now - 60_000 } }),
])
writeFileSync(resolve(outDir, 'responsive.html'), `<!doctype html><meta charset="utf-8"><style>${WINDOW_STYLES}\n${STYLES}</style>${container.innerHTML}`)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
await act(async () => { root.unmount() })
dom.window.close()
process.exit(failed.length === 0 ? 0 : 1)
