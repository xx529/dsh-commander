#!/usr/bin/env node
/**
 * 看板列内滚动 + 多维筛选下的依赖连线同步 harness（真实 `lib/client.js` + jsdom）。
 *
 * 复现用户截图场景（2026-12-14 第 2 轮）：
 *  - 待派发 2 张卡（同工作区 football-lab）跨列扇出依赖到待验收列；
 *  - 待验收列 10 张（工作区筛选后 6 张）/ 已验收列 15 张（筛选后 6 张），列内可滚动；
 *  - 被滚出列滚动区的卡片仍在 DOM，`getBoundingClientRect` 仍有坐标，但连线端点必须隐藏；
 *  - 滚动到底部 / 中间 / 恢复顶部、工作区/需求/优先级/时间筛选、隐藏列、
 *    列宽/容器高度变化、卡片动效结束后都按实际可见卡片重算，无悬空线。
 *
 * 用法：node board-filter-scroll.mjs [lib/client.js]
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fallbackTranslate } from '../../../src/client/locales.ts'
import { STYLES } from '../../../src/client/styles.ts'
import { WINDOW_STYLES } from '../../../src/client/window-styles.ts'
import { dependencyEdgePath } from '../../../src/client/board.ts'

const here = dirname(fileURLToPath(import.meta.url))
function depRequire() {
  const modules = process.env.DSH_COMMANDER_HARNESS_MODULES
  if (modules !== undefined && modules !== '') return createRequire(resolve(modules, 'harness-anchor.cjs'))
  return createRequire(fileURLToPath(import.meta.url))
}
const req = depRequire()
function load(name) {
  try { return req(name) } catch (error) {
    console.error(`[board-filter-scroll] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-filter-scroll] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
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
for (const key of ['Node', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLSelectElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'CustomEvent', 'MutationObserver', 'getComputedStyle']) {
  if (window[key] !== undefined) globalThis[key] = window[key]
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 })
Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 900 })
window.matchMedia = query => ({
  matches: String(query).includes('max-width') && window.innerWidth <= 640,
  media: String(query), onchange: null,
  addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false },
})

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
const t = (key, vars) => fallbackTranslate(key, vars)

const checks = []
const check = (id, ok, detail = '') => { checks.push({ id, ok: Boolean(ok), detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail === '' ? '' : ` — ${detail}`}`) }
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve() })
const wait = (ms = 30) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)) })

const now = Date.now()
const FOOTBALL = 'ws_football'
const OTHER = 'ws_other'
const FOOTBALL_REQ = '足球实验调优平台'
const OLD = now - 10 * 24 * 60 * 60 * 1000
const base = { priority: 'normal', round: 1, createdAt: now - 120_000, updatedAt: now - 60_000, waitingFor: [], gatingWaitingFor: [] }
const withEdges = (task, depIds) => ({
  ...task,
  dependsOn: depIds,
  dependencyEdges: depIds.map(taskId => ({
    taskId, title: taskId, status: 'review', mode: 'done', explicit: false, state: 'waiting-accept',
  })),
})
const make = (id, status, workspaceId, extra = {}) => ({
  ...base, id, title: id, status, workspaceId, requirement: workspaceId === FOOTBALL ? FOOTBALL_REQ : '其它需求', ...extra,
})
const review = (id, workspaceId, extra = {}) => {
  const index = Number(id.slice(2))
  const at = now - 60_000 - index * 1000
  return make(id, 'review', workspaceId, { createdAt: at, updatedAt: at, statusEnteredAt: at, ...extra })
}
const done = (id, workspaceId) => make(id, 'done', workspaceId)
const tasks = [
  withEdges(make('p_1', 'proposed', FOOTBALL, { title: '实现足球实验调优平台P0', priority: 'high' }), ['r_1', 'r_2', 'r_3', 'r_4', 'r_5', 'r_6']),
  withEdges(make('p_2', 'proposed', FOOTBALL, { title: '做：按阶段实现足球实验调优平台' }), ['r_4', 'r_5', 'r_6']),
  review('r_1', FOOTBALL),
  review('r_2', FOOTBALL),
  review('r_3', FOOTBALL),
  review('r_4', FOOTBALL),
  review('r_5', FOOTBALL),
  review('r_6', FOOTBALL, { title: '旧卡（10 天前）', createdAt: OLD, updatedAt: OLD }),
  review('r_7', OTHER),
  review('r_8', OTHER),
  review('r_9', OTHER),
  review('r_10', OTHER),
  ...Array.from({ length: 6 }, (_, index) => done(`d_${String(index + 1)}`, FOOTBALL)),
  ...Array.from({ length: 9 }, (_, index) => done(`d_${String(index + 7)}`, OTHER)),
]
const detailOf = row => ({ task: { ...row }, acceptance: [], timeline: [], sessions: [], reportMaterials: [] })
const view = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_commander', workspaceId: FOOTBALL, workspacePath: '/tmp/football', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: {},
  workspaces: [
    { id: FOOTBALL, name: 'football-lab', path: '/tmp/football', allowed: true, summary: '', policy: 'inherit' },
    { id: OTHER, name: 'other-lab', path: '/tmp/other', allowed: true, summary: '', policy: 'inherit' },
  ],
  tasks, workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
}
const listeners = new Set()
let state = view
const store = {
  getSnapshot: () => state,
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
  notify(next) { state = { ...state, ...next }; for (const listener of [...listeners]) listener() },
  start() {}, dispose() {}, refresh: async () => {},
  send: async () => ({ ok: true }), sendInjection: async () => ({ ok: true }),
  loadConfig: async () => {}, listSessions: async () => ({ ok: true, data: { sessions: [], truncated: false } }),
  bind: async () => ({ ok: true, data: {} }), saveConfig: async () => ({ ok: true, data: {} }),
  saveWorkspaces: async () => ({ ok: true, data: [] }), testJev: async () => ({ ok: true, data: { ok: true } }),
  patchBoardTask: async () => ({ ok: true, data: {} }), archiveTask: async () => ({ ok: true, data: {} }),
  cancelTask: async () => ({ ok: true, data: {} }), restoreTask: async () => ({ ok: true, data: {} }),
  acceptTask: async () => ({ ok: true, data: {} }), reworkTask: async () => ({ ok: true, data: {} }),
  repairTaskReply: async () => ({ ok: true, data: {} }), setDependencyUnlock: async () => ({ ok: true, data: {} }),
  setTaskDependencies: async () => ({ ok: true, data: {} }),
  getTaskDetail: async taskId => ({ ok: true, data: detailOf((state.tasks ?? []).find(row => row.id === taskId) ?? { id: taskId }) }),
  clearNotice() {}, setEntryPosition() {}, saveEntryPos: async () => {},
}
const TOKENS = `${WINDOW_STYLES}\n${STYLES}\nhtml, body { margin: 0; height: 100%; }\nbody { background: var(--dsw-alias-bg-base); }\n#root { height: 100vh; }\n`
const style = document.createElement('style')
style.textContent = TOKENS
document.head.appendChild(style)
const container = document.createElement('div')
document.body.appendChild(container)
const root = createRoot(container)
await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) })
await flush()

const q = selector => container.querySelector(selector)
const qa = selector => [...container.querySelectorAll(selector)]
const cardEl = id => q(`.dshc-board-card[data-task-id="${id}"]`)
const cardIds = () => qa('.dshc-board-card[data-task-id]').map(el => el.dataset.taskId).sort()
const summary = () => q('.dshc-board-filter-count')?.textContent ?? ''
const boardWrap = q('.dshc-board-columns-wrap')
const columnsEl = q('.dshc-board-columns')

// ---- 固定几何：五列 + 列内滚动视口 + 卡片矩形 -----------------------------
const GEOMETRY = {
  wrapWidth: 1200,
  wrapHeight: 640,
  leftPad: 20,
  columnWidth: 220,
  gap: 12,
  top: 60,
  cardHeight: 88,
  cardGap: 10,
  cardInset: 12,
}
const scrollTops = new Map()
const cardRects = new Map()
const rectOf = (left, top, width, height) => ({
  left, top, width, height, right: left + width, bottom: top + height, x: left, y: top,
  toJSON() { return this },
})
const stubRect = (element, left, top, width, height) => {
  if (element === null || element === undefined) return
  element.getBoundingClientRect = () => rectOf(left, top, width, height)
}
Object.defineProperty(boardWrap, 'clientWidth', { configurable: true, value: GEOMETRY.wrapWidth })
Object.defineProperty(boardWrap, 'clientHeight', { configurable: true, get: () => GEOMETRY.wrapHeight })
function layout() {
  stubRect(boardWrap, 0, 0, GEOMETRY.wrapWidth, GEOMETRY.wrapHeight)
  stubRect(columnsEl, 0, 0, GEOMETRY.wrapWidth, GEOMETRY.wrapHeight)
  cardRects.clear()
  const sections = [...container.querySelectorAll('.dshc-board-column')]
  sections.forEach((section, columnIndex) => {
    const body = section.querySelector('.dshc-board-column-body')
    const left = GEOMETRY.leftPad + columnIndex * (GEOMETRY.columnWidth + GEOMETRY.gap)
    const top = GEOMETRY.top
    const bottom = GEOMETRY.wrapHeight - 20
    const height = bottom - top
    stubRect(body, left, top, GEOMETRY.columnWidth, height)
    const cards = [...body.querySelectorAll('.dshc-board-card[data-task-id]')]
    const columnId = section.dataset.column
    const contentHeight = 16 + cards.length * GEOMETRY.cardHeight + Math.max(0, cards.length - 1) * GEOMETRY.cardGap
    const maxScroll = Math.max(0, contentHeight - height)
    const scroll = Math.min(Math.max(0, scrollTops.get(columnId) ?? 0), maxScroll)
    scrollTops.set(columnId, scroll)
    body.scrollTop = scroll
    cards.forEach((card, index) => {
      const cardLeft = left + GEOMETRY.cardInset
      const cardWidth = GEOMETRY.columnWidth - GEOMETRY.cardInset * 2
      const cardTop = top + 8 - scroll + index * (GEOMETRY.cardHeight + GEOMETRY.cardGap)
      stubRect(card, cardLeft, cardTop, cardWidth, GEOMETRY.cardHeight)
      cardRects.set(card.dataset.taskId, {
        left: cardLeft, right: cardLeft + cardWidth,
        top: cardTop, bottom: cardTop + GEOMETRY.cardHeight,
      })
    })
  })
}
// 独立于实现计算「实际完整可见」的卡片：渲染 + 未被列 body / 横向滚动容器裁剪。
const fullyVisibleIds = () => {
  const selected = new Set()
  for (const card of qa('.dshc-board-card[data-task-id]')) {
    const id = card.dataset.taskId
    const rect = card.getBoundingClientRect()
    const body = card.closest('.dshc-board-column-body')?.getBoundingClientRect()
    if (body === undefined) continue
    const inColumns = rect.left >= 0 && rect.right <= GEOMETRY.wrapWidth
      && rect.top >= 0 && rect.bottom <= GEOMETRY.wrapHeight
    const inBody = rect.left >= body.left && rect.right <= body.right
      && rect.top >= body.top && rect.bottom <= body.bottom
    if (inColumns && inBody) selected.add(id)
  }
  return selected
}
const layoutAndWait = async () => {
  layout()
  await flush()
  await wait(30)
}
const reviewBody = () => q('.dshc-board-column[data-column="review"] .dshc-board-column-body')
const scrollReviewTo = async top => {
  scrollTops.set('review', top)
  layout()
  await act(async () => { reviewBody()?.dispatchEvent(new window.Event('scroll')) })
  await wait(30)
}
layout()
await flush()
await wait(30)

const focusCard = async id => {
  await act(async () => { cardEl(id)?.blur() })
  await flush()
  await act(async () => { cardEl(id)?.focus() })
  await flush()
  await wait(30)
}
const click = async element => {
  await act(async () => { element?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
  await flush()
  await wait(30)
}
const setSelect = async (select, value) => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set
  await act(async () => {
    setter.call(select, value)
    select.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  await flush()
}
const edgeKeys = () => qa('.dshc-dep-edge').map(el => el.getAttribute('data-edge-key')).sort()
const edgePath = key => q(`.dshc-dep-edge[data-edge-key="${key}"]`)?.getAttribute('d') ?? null
const expectedPath = (depId, taskId) => dependencyEdgePath(cardRects.get(depId), cardRects.get(taskId))
const edgeKeysExpected = (pairs) => pairs.map(([depId, taskId]) => `${depId}->${taskId}`).sort()
const assertEdgesMatchVisible = label => {
  const visible = fullyVisibleIds()
  const keys = edgeKeys()
  const endpointsVisible = keys.every(key => {
    const [depId, taskId] = key.split('->')
    return visible.has(depId) && visible.has(taskId)
  })
  const pathsAligned = keys.every(key => {
    const [depId, taskId] = key.split('->')
    return edgePath(key) === expectedPath(depId, taskId)
  })
  check(`${label}：每条连线两端都是实际可见卡片（无悬空线）`, endpointsVisible, keys.join(','))
  check(`${label}：连线坐标对齐当前卡片矩形`, pathsAligned)
}
const clearFilters = async () => {
  await click(q('.dshc-board-filter-clear'))
  scrollTops.clear()
  await layoutAndWait()
}

// ---- 1) 初始：待派发 2 张 → 待验收 10 张（列内滚动，r_6 部分被裁） ----------
check('初始卡片数：待派发 2 / 待验收 10 / 已验收 15',
  cardIds().filter(id => id.startsWith('p_')).length === 2
  && cardIds().filter(id => id.startsWith('r_')).length === 10
  && cardIds().filter(id => id.startsWith('d_')).length === 15,
  `${cardIds().filter(id => id.startsWith('p_')).length}/${cardIds().filter(id => id.startsWith('r_')).length}/${cardIds().filter(id => id.startsWith('d_')).length}`)
await focusCard('p_1')
const initialExpected = [
  ['r_1', 'p_1'], ['r_2', 'p_1'], ['r_3', 'p_1'], ['r_4', 'p_1'], ['r_5', 'p_1'],
  ['r_4', 'p_2'], ['r_5', 'p_2'],
]
check('初始 hover p_1：跨列扇出只画完全可见的待验收依赖（r_6 被列底裁掉）',
  edgeKeys().join(',') === edgeKeysExpected(initialExpected).join(','), edgeKeys().join(','))
check('被列滚动裁掉的 r_6 仍在 DOM 且矩形存在（上一轮仅看 [data-task-id] 会误画）',
  cardEl('r_6') !== null && cardRects.has('r_6') && !fullyVisibleIds().has('r_6'))
assertEdgesMatchVisible('初始态')

// ---- 2) 列内滚动到底部：顶部依赖被裁掉、底部依赖接上 -------------------------
await scrollReviewTo(9999)
check('滚动到底部后只有仍完全可见的 r_6 连到 p_1/p_2',
  edgeKeys().join(',') === edgeKeysExpected([['r_6', 'p_1'], ['r_6', 'p_2']]).join(','), edgeKeys().join(','))
assertEdgesMatchVisible('滚动到底部')

// ---- 3) 列内滚到中间：只有中间窗口内的卡片端点保留 ---------------------------
await scrollReviewTo(200)
const middleExpected = [
  ['r_3', 'p_1'], ['r_4', 'p_1'], ['r_5', 'p_1'], ['r_6', 'p_1'],
  ['r_4', 'p_2'], ['r_5', 'p_2'], ['r_6', 'p_2'],
]
check('滚动到中间：r_1/r_2/r_7+ 被裁掉的边都不残留',
  edgeKeys().join(',') === edgeKeysExpected(middleExpected).join(','), edgeKeys().join(','))
assertEdgesMatchVisible('滚动到中间')

// ---- 4) 工作区筛选（待验收 6 / 已验收 6，与用户截图一致） --------------------
scrollTops.set('review', 0)
await click(cardEl('p_1')?.querySelector('[data-filter-field="workspace"]'))
layout()
await flush()
await focusCard('p_1')
check('工作区筛选后：待派发 2 / 待验收 6 / 已验收 6（r_7+、d_7+ 移出 DOM）',
  cardIds().filter(id => id.startsWith('p_')).length === 2
  && cardIds().filter(id => id.startsWith('r_')).length === 6
  && cardIds().filter(id => id.startsWith('d_')).length === 6
  && cardEl('r_7') === null && cardEl('d_7') === null,
  `${cardIds().filter(id => id.startsWith('p_')).length}/${cardIds().filter(id => id.startsWith('r_')).length}/${cardIds().filter(id => id.startsWith('d_')).length}`)
check('工作区筛选摘要显示 14/27（待派发 2 + 待验收 6 + 已验收 6）', summary() === t('board.filter.summary', { shown: 14, total: 27 }), summary())
check('工作区筛选后：r_6 仍因列底裁剪不画线',
  edgeKeys().join(',') === edgeKeysExpected(initialExpected).join(','), edgeKeys().join(','))
assertEdgesMatchVisible('工作区筛选')
await scrollReviewTo(34)
const filteredBottomExpected = [
  ['r_2', 'p_1'], ['r_3', 'p_1'], ['r_4', 'p_1'], ['r_5', 'p_1'], ['r_6', 'p_1'],
  ['r_4', 'p_2'], ['r_5', 'p_2'], ['r_6', 'p_2'],
]
check('工作区筛选 + 滚到底：r_6 进入可视区并接上，顶部 r_1 被裁后隐藏',
  edgeKeys().join(',') === edgeKeysExpected(filteredBottomExpected).join(','), edgeKeys().join(','))
assertEdgesMatchVisible('工作区筛选 + 滚到底')

// ---- 5) 恢复筛选：连线完整回到顶部窗口 -------------------------------------
await clearFilters()
await focusCard('p_1')
check('清空筛选恢复全量：待验收 10 张、连线回到初始可见集合',
  cardIds().filter(id => id.startsWith('r_')).length === 10
  && edgeKeys().join(',') === edgeKeysExpected(initialExpected).join(','),
  edgeKeys().join(','))
assertEdgesMatchVisible('恢复筛选')

// ---- 6) 需求筛选 / 优先级筛选 / 时间筛选 ------------------------------------
const reqSelect = q(`select[aria-label="${t('board.filter.requirement')}"]`)
await setSelect(reqSelect, FOOTBALL_REQ)
layout()
await flush()
await focusCard('p_1')
check('需求筛选：只剩 football 需求 2/6/6，连线只连当前可见卡片',
  cardIds().filter(id => id.startsWith('r_')).length === 6
  && cardIds().filter(id => id.startsWith('d_')).length === 6
  && edgeKeys().join(',') === edgeKeysExpected(initialExpected).join(','),
  edgeKeys().join(','))
assertEdgesMatchVisible('需求筛选')
await clearFilters()

const prioritySelect = q(`select[aria-label="${t('board.filter.priority')}"]`)
await setSelect(prioritySelect, 'high')
layout()
await flush()
await focusCard('p_1')
check('优先级筛选只剩 p_1：依赖卡片全部隐藏后 0 条悬空线',
  cardIds().join(',') === 'p_1' && edgeKeys().length === 0, `${cardIds().join(',')} / ${edgeKeys().length}`)
await clearFilters()

const rangeSelect = q(`select[aria-label="${t('board.filter.range')}"]`)
await setSelect(rangeSelect, '7d')
layout()
await flush()
await focusCard('p_1')
check('时间筛选 7d 隐藏 10 天前的 r_6：r_6->p_2 不再出现（DOM 中已无 r_6）',
  cardEl('r_6') === null && !edgeKeys().includes('r_6->p_2')
  && edgeKeys().join(',') === edgeKeysExpected(initialExpected).join(','),
  edgeKeys().join(','))
assertEdgesMatchVisible('时间筛选')
await clearFilters()

// ---- 7) 隐藏/恢复列：相关端点随列显隐同步 --------------------------------
await focusCard('p_1')
await click(q('.dshc-board-column[data-column="review"] .dshc-board-column-hide'))
layout()
await flush()
await focusCard('p_1')
check('隐藏待验收列后：依赖端点全部消失，0 条线', edgeKeys().length === 0, String(edgeKeys().length))
await click(q('.dshc-board-filter-restore'))
scrollTops.clear()
await layoutAndWait()
await focusCard('p_1')
check('恢复待验收列后：连线回到当前可见卡片集合',
  edgeKeys().join(',') === edgeKeysExpected(initialExpected).join(','), edgeKeys().join(','))
assertEdgesMatchVisible('隐藏列恢复')

// ---- 8) 容器高度变化（筛选栏展开/列宽变化）：按新裁剪区重算 ----------------
GEOMETRY.wrapHeight = 400
layout()
await act(async () => { window.dispatchEvent(new window.Event('resize')) })
await wait(30)
check('容器高度变化后：列可视区缩小，只保留仍完全可见的 r_1/r_2/r_3 依赖',
  edgeKeys().join(',') === edgeKeysExpected([['r_1', 'p_1'], ['r_2', 'p_1'], ['r_3', 'p_1']]).join(','),
  edgeKeys().join(','))
assertEdgesMatchVisible('容器高度变化')
GEOMETRY.wrapHeight = 640
layout()
await act(async () => { window.dispatchEvent(new window.Event('resize')) })
await wait(30)
check('容器高度恢复后：连线回到初始可见集合',
  edgeKeys().join(',') === edgeKeysExpected(initialExpected).join(','), edgeKeys().join(','))

// 列宽 / 列位置变化：更新所有卡片矩形后触发 resize，连线按新坐标重画。
GEOMETRY.columnWidth = 200
layout()
await act(async () => { window.dispatchEvent(new window.Event('resize')) })
await wait(30)
check('列宽变化后：连线坐标随新列宽重算', edgeKeys().every(key => {
  const [depId, taskId] = key.split('->')
  return edgePath(key) === expectedPath(depId, taskId)
}))
assertEdgesMatchVisible('列宽变化')
GEOMETRY.columnWidth = 220
layout()
await flush()
await wait(30)

// ---- 9) 卡片动效结束（data-motion-active 由 true→false）后按最终矩形重算 ----
const boardRoot = q('.dshc-board')
check('找到看板根节点（动效状态容器）', boardRoot !== null)
if (boardRoot !== null) {
  // 模拟入场动画期间卡片位置與落位後不同：先改矩形（不触发滚动/resize），再结束动效。
  const moved = cardRects.get('r_1')
  stubRect(cardEl('r_1'), moved.left, moved.top + 12, moved.right - moved.left, moved.bottom - moved.top)
  cardRects.set('r_1', { ...moved, top: moved.top + 12, bottom: moved.bottom + 12 })
  await act(async () => { boardRoot.dataset.motionActive = 'true' })
  await flush()
  await act(async () => { boardRoot.dataset.motionActive = 'false' })
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)) })
  check('动效结束后连线按最终卡片矩形重算',
    edgePath('r_1->p_1') === expectedPath('r_1', 'p_1'),
    `${String(edgePath('r_1->p_1'))} vs ${String(expectedPath('r_1', 'p_1'))}`)
}

const failed = checks.filter(entry => !entry.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
await act(async () => { root.unmount() })
container.remove()
process.exit(failed.length === 0 ? 0 : 1)
