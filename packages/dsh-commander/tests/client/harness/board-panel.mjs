#!/usr/bin/env node
/**
 * 壳内任务面板 harness（role=panel，lib/window.js）。
 *
 * 锁本轮「点数字 → 壳内 panel」：气泡页 invoke('open_board') 后由 Rust 广播
 * `commander:board-open`，面板页切到 board 并滚动/高亮对应列；不触发 DSH、不代调 open_board。
 *
 * Requires react/react-dom/jsdom via DSH_COMMANDER_HARNESS_MODULES (see README).
 * Usage: node board-panel.mjs [out-html]
 *   out-html 可选：断言跑完后导出看板 HTML，供无头浏览器截图（不影响断言）。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const windowPath = resolve(here, '../../../lib/window.js')
const outHtml = process.argv[2]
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
  console.error(`[board-panel] missing optional dependency "jsdom": ${error.message}`)
  process.exit(2)
}
const source = readFileSync(windowPath, 'utf8')

const results = []
function check(name, condition, detail) {
  results.push({ name, ok: Boolean(condition) })
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function waitFor(predicate, attempts = 120) {
  for (let i = 0; i < attempts; i += 1) {
    if (predicate()) return true
    await sleep(20)
  }
  return false
}

const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', {
  runScripts: 'dangerously',
  url: 'http://127.0.0.1:55114/',
  pretendToBeVisual: true,
})
const { window } = dom
window.__COMMANDER_SHELL__ = { token: 'harness', locale: 'zh', role: 'panel', panel: true }

const snapshot = {
  ok: true,
  rev: 1,
  binding: { sessionId: 'sess_1', workspaceId: 'ws_1' },
  commanderStatus: 'bound',
  panel: 'absent',
  counts: {},
  workspaces: [
    { id: 'ws_1', name: 'HtDot', path: '/tmp/htdot', allowed: true, summary: '', policy: 'inherit' },
    { id: 'ws_2', name: 'Research', path: '/tmp/research', allowed: true, summary: '', policy: 'inherit' },
  ],
  // 轮次文案回归：t_r/t_v 带真实轮次，t_q 故意不带（旧代码会显示「第 {round} 轮」）。
  // 筛选/工作区 chip/能力 badge 回归：两个工作区、四档优先级、running+review 都带 capability。
  // 会话/需求筛选：t_p+t_r 共享 sess_a（登录问题排查）；t_b 是 sess_b；t_v 独立会话；
  // t_q 未绑定会话且未设需求，用来验证「未绑定会话」「未设需求」分组。
  tasks: [
    { id: 't_p', status: 'draft', title: '待派发任务', workspaceId: 'ws_1', priority: 'normal', updatedAt: 1, createdAt: 1,
      requirement: '登录改造', primarySessionId: 'sess_a', primarySessionTitle: '登录问题排查' },
    { id: 't_q', status: 'queued', title: '待运行任务', workspaceId: 'ws_1', priority: 'normal', updatedAt: 1, createdAt: 2,
      // 降级 + 0 数量：卡片只显示「能力 (—)」，不显示「能力降级：rank_failed」。
      capability: { status: 'fallback', enabledCount: 0, disabledCount: 0, degraded: true, reason: 'rank_failed', errorCode: 'bad-request', attempts: 1 } },
    { id: 't_r', status: 'running', title: '运行中任务', workspaceId: 'ws_1', priority: 'high', updatedAt: 1, createdAt: 3, round: 2,
      requirement: '登录改造', primarySessionId: 'sess_a', primarySessionTitle: '登录问题排查',
      capability: { status: 'applied', enabledCount: 3, disabledCount: 2 } },
    { id: 't_b', status: 'blocked', title: '受阻任务', workspaceId: 'ws_2', priority: 'low', updatedAt: 1, createdAt: 4,
      requirement: '导出接口', primarySessionId: 'sess_b', primarySessionTitle: '导出接口联调',
      // 降级 + 非 0 数量：仍然只显示数量。
      capability: { status: 'fallback', enabledCount: 2, disabledCount: 1, degraded: true, reason: 'rank_failed' } },
    { id: 't_v', status: 'review', title: '待验收任务', workspaceId: 'ws_2', priority: 'urgent', updatedAt: 1, createdAt: 5, round: 3,
      requirement: '登录改造', primarySessionId: 'sess_c', primarySessionTitle: '登录验收会话',
      capability: { status: 'applied', enabledCount: 1, disabledCount: 1 } },
    { id: 't_d', status: 'done', title: '已验收任务', workspaceId: 'ws_1', priority: 'normal', updatedAt: 1, createdAt: 6,
      requirement: '导出接口' },
  ],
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
// 详情抽屉：t_v 有第 2/3 轮派发记录，用于验证轮次时间线。
const detailOf = {
  t_q: {
    ok: true,
    rev: 1,
    task: snapshot.tasks.find(row => row.id === 't_q'),
    dispatches: [],
    timeline: [{ type: 'created', at: 1_000, text: '创建任务' }],
    acceptance: [],
    sessions: [],
    boardEdits: [],
  },
  t_v: {
    ok: true,
    rev: 1,
    task: snapshot.tasks.find(row => row.id === 't_v'),
    dispatches: [
      { id: 'd_2', round: 2, createdAt: 2_000, finalTarget: { mode: 'attach', sessionId: 'sess_2' } },
      { id: 'd_3', round: 3, createdAt: 3_000, finalTarget: { mode: 'attach', sessionId: 'sess_3' } },
    ],
    timeline: [
      { type: 'created', at: 1_000, text: '创建任务' },
      { type: 'report', at: 3_500, round: 3, text: '本轮汇报' },
    ],
    acceptance: [],
    sessions: [],
    boardEdits: [],
  },
}
window.fetch = async (url, init = {}) => {
  requests.push({ url: String(url), method: init.method ?? 'GET', body: init.body ?? null })
  if (String(url).includes('/commander/config')) return { ok: true, status: 200, json: async () => ({ rev: 1, config: {} }) }
  const detail = detailOf[String(url).split('/commander/tasks/')[1]]
  if (detail !== undefined) return { ok: true, status: 200, json: async () => detail }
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
  core: { invoke: async (command, args) => { invokes.push({ command, args }) } },
  window: { getCurrentWindow: () => ({ startDragging: async () => {} }) },
  event: { listen: async (name, callback) => { listeners.set(name, callback); return () => {} } },
}
window.Element.prototype.animate = function animate() {
  return { playState: 'running', finished: Promise.resolve(), cancel() { this.playState = 'cancelled' } }
}
// BoardPage 的列定位会调 scrollIntoView；jsdom 没有，补成 no-op 以便断言 data-focus。
window.Element.prototype.scrollIntoView = function scrollIntoView() {}

window.eval(source)
const doc = window.document
const emitBoardOpen = (column) => {
  const listener = listeners.get('commander:board-open')
  if (listener === undefined) throw new Error('commander:board-open listener missing')
  listener({ payload: column })
}

check('panel page loads', await waitFor(() => doc.querySelector('.dshcn-panel') !== null))
check('panel opens exactly one EventSource', await waitFor(() => FakeEventSource.all.length === 1), String(FakeEventSource.all.length))
check('commander:board-open listener is wired', await waitFor(() => listeners.has('commander:board-open')), String(listeners.size))
check('panel starts in chat mode (no board)', doc.querySelector('.dshc-board') === null)

emitBoardOpen('running')
check('board-open renders the board', await waitFor(() => doc.querySelector('.dshc-board') !== null))
check('board-open focuses the requested column', await waitFor(() => {
  const column = doc.querySelector('.dshc-board-column[data-column="running"]')
  return column?.getAttribute('data-focus') === 'true'
}))
check('focused column is 运行中', await waitFor(() => {
  const title = doc.querySelector('.dshc-board-column[data-column="running"] .dshc-board-column-title')?.textContent ?? ''
  return title.includes('运行中')
}), doc.querySelector('.dshc-board-column[data-column="running"] .dshc-board-column-title')?.textContent ?? 'missing')

// ── 五列口径 + queued 呈现 ─────────────────────────────────────────────
check('board renders exactly five columns', doc.querySelectorAll('.dshc-board-column').length === 5,
  [...doc.querySelectorAll('.dshc-board-column')].map(node => node.dataset.column).join(','))
check('no queued column is rendered', doc.querySelector('.dshc-board-column[data-column="queued"]') === null)
check('queued task renders inside the running column', (() => {
  const card = doc.querySelector('.dshc-board-column[data-column="running"] .dshc-board-card[data-task-id="t_q"]')
  return card !== null && card.getAttribute('data-status') === 'queued'
})(), doc.querySelector('.dshc-board-card[data-task-id="t_q"]')?.parentElement?.parentElement?.getAttribute('data-column') ?? 'missing')
check('queued card carries the 排队中 badge', (() => {
  const badge = doc.querySelector('.dshc-board-card[data-task-id="t_q"] .dshc-board-badge[data-tone="queued"]')
  return badge?.textContent === '排队中'
})(), doc.querySelector('.dshc-board-card[data-task-id="t_q"] .dshc-board-badge[data-tone="queued"]')?.textContent ?? 'missing')
check('running card does not carry the 排队中 badge',
  doc.querySelector('.dshc-board-card[data-task-id="t_r"] .dshc-board-badge[data-tone="queued"]') === null)

// 详情页：queued 必须表达「待运行」，不能误报为已在跑。
doc.querySelector('.dshc-board-card[data-task-id="t_q"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('queued detail shows 待运行 status', await waitFor(() =>
  doc.querySelector('.dshc-d-status')?.textContent === '待运行'),
  doc.querySelector('.dshc-d-status')?.textContent ?? 'missing')
check('queued detail hint says waiting for the turn to start', await waitFor(() =>
  doc.querySelector('.dshc-dm-foot-maintext span')?.textContent === '已派发，等待回合开始'),
  doc.querySelector('.dshc-dm-foot-maintext span')?.textContent ?? 'missing')
check('queued detail progress marks 运行中 as the active stage', (() => {
  const step = doc.querySelector('.dshc-dm-stage[data-stage="running"]')
  return step?.getAttribute('data-state') === 'active'
})(), doc.querySelector('.dshc-dm-stage[data-stage="running"]')?.getAttribute('data-state') ?? 'missing')
doc.querySelector('.dshc-dm-backdrop')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('queued detail closes again', await waitFor(() => doc.querySelector('.dshc-dm') === null))

emitBoardOpen('review')
check('a second board-open re-focuses the new column', await waitFor(() =>
  doc.querySelector('.dshc-board-column[data-column="review"]')?.getAttribute('data-focus') === 'true'))

check('panel page never invokes open_board (Rust owns panel open)', invokes.every(row => row.command !== 'open_board'), invokes.map(row => row.command).join(','))
check('panel page never invokes focus_dsh', invokes.every(row => row.command !== 'focus_dsh'))
check('panel page never POSTs the old native board route', requests.every(row => !(row.method === 'POST' && row.url === '/commander/native/board')))
check('still exactly one EventSource after board-open', FakeEventSource.all.length === 1, String(FakeEventSource.all.length))

// ── 轮次文案回归（曾渲染成「第 {round} 轮」）──────────────────────────────
const cardRound = id => doc.querySelector(`.dshc-board-card[data-task-id="${id}"] .dshc-board-card-identity-status[data-kind="round"]`)?.textContent ?? ''
check('卡片轮次显示真实数字', await waitFor(() => cardRound('t_v') === '第 3 轮'), cardRound('t_v'))
check('另一列的轮次也显示真实数字', await waitFor(() => cardRound('t_r') === '第 2 轮'), cardRound('t_r'))
check('无轮次数据降级为「第 — 轮」而不是占位符', await waitFor(() => cardRound('t_q') === '第 — 轮'), cardRound('t_q'))
check('看板不出现在任何 {round} 字面量', !doc.body.textContent.includes('{round}'))

// ── 待验收未读：首次进入 review 无已读记录 → 角标；打开详情后清除 ──────────
check('待验收卡首次出现时标记未读', await waitFor(() =>
  doc.querySelector('.dshc-board-card[data-task-id="t_v"]')?.getAttribute('data-unread') === 'true'))
check('未读角标文案为「未读」', await waitFor(() =>
  doc.querySelector('.dshc-board-card[data-task-id="t_v"] .dshc-board-badge[data-tone="unread"]')?.textContent === '未读'),
  doc.querySelector('.dshc-board-card[data-task-id="t_v"] .dshc-board-badge[data-tone="unread"]')?.textContent ?? 'missing')
check('非待验收卡不显示未读角标', (() => {
  const card = doc.querySelector('.dshc-board-card[data-task-id="t_r"]')
  return card?.getAttribute('data-unread') === 'false'
    && card?.querySelector('.dshc-board-badge[data-tone="unread"]') === null
})())

// ── 卡片三段结构：轮次进胶囊行，工作区/优先级/轮次同排 ───────────────────
check('卡片轮次不再带 data-current 高亮', await waitFor(() =>
  doc.querySelector('.dshc-board-card[data-task-id="t_v"] .dshc-board-card-identity-status[data-kind="round"]')?.getAttribute('data-current') === null))
const cardWsChip = id => doc.querySelector(`.dshc-board-card[data-task-id="${id}"] .dshc-ws-chip`)
check('运行中卡片也显示能力 (3/5)', await waitFor(() =>
  doc.querySelector('.dshc-board-card[data-task-id="t_r"] [data-field="capability"]')?.textContent === '能力 (3/5)'),
  doc.querySelector('.dshc-board-card[data-task-id="t_r"] [data-field="capability"]')?.textContent ?? 'missing')
check('待验收卡片仍显示能力 (1/2)', await waitFor(() =>
  doc.querySelector('.dshc-board-card[data-task-id="t_v"] [data-field="capability"]')?.textContent === '能力 (1/2)'))
// 降级数据仍在 task.capability 里，但卡片只显示数量。
check('降级卡只显示能力数量（2/3）', await waitFor(() =>
  doc.querySelector('.dshc-board-card[data-task-id="t_b"] [data-field="capability"]')?.textContent === '能力 (2/3)'),
  doc.querySelector('.dshc-board-card[data-task-id="t_b"] [data-field="capability"]')?.textContent ?? 'missing')
check('降级且数量为 0 时用「—」占位，不出现空底行', await waitFor(() =>
  doc.querySelector('.dshc-board-card[data-task-id="t_q"] [data-field="capability"]')?.textContent === '能力 (—)'),
  doc.querySelector('.dshc-board-card[data-task-id="t_q"] [data-field="capability"]')?.textContent ?? 'missing')
check('看板不出现能力降级/原因/错误码文案', (() => {
  const text = doc.querySelector('.dshc-board')?.textContent ?? ''
  return !text.includes('能力降级') && !text.includes('rank_failed') && !text.includes('bad-request')
})())
check('同一工作区的图标使用同一个 tone', cardWsChip('t_p')?.getAttribute('data-tone') === cardWsChip('t_r')?.getAttribute('data-tone')
  && cardWsChip('t_p')?.getAttribute('data-tone') !== null)
check('不同工作区的图标使用不同 tone', cardWsChip('t_r')?.getAttribute('data-tone') !== cardWsChip('t_v')?.getAttribute('data-tone'))
check('工作区行有同色胶囊与文本', (() => {
  const chip = cardWsChip('t_v')
  const text = chip?.querySelector('.dshc-board-card-identity-text')
  return chip?.classList.contains('dshc-ws-chip') === true
    && chip?.getAttribute('data-tone') !== null
    && text?.textContent === 'Research'
})())

// ── 全列统一（v0.5.13）：顶行工作区 chip + 角标；属性网格为需求 → 会话两行 ─────────────
check('卡片顶行=工作区 chip（颜色底+文件夹 icon+文本）；属性网格按需求/会话两行排列', (() => {
  const card = doc.querySelector('.dshc-board-card[data-task-id="t_v"]')
  const top = card?.querySelector('.dshc-board-card-top')
  const chip = top?.querySelector('.dshc-ws-chip')
  const rows = [...(card?.querySelectorAll('.dshc-board-card-identity-row') ?? [])]
  return top !== null && chip !== null && chip.querySelector('.dshc-board-card-identity-icon[data-icon="workspace"]') !== null
    && rows.length === 2
    && rows[0].getAttribute('data-kind') === 'requirement'
    && rows[1].getAttribute('data-kind') === 'session'
    && card?.querySelector('.dshc-board-card-identity-row[data-kind="workspace"]') === null
    && rows[0].querySelector('.dshc-board-card-identity-status[data-kind="priority"]') !== null
    && rows[1].querySelector('.dshc-board-card-identity-status[data-kind="round"]') !== null
    && rows[0].querySelector('.dshc-board-card-identity-icon[data-icon="requirement"]')?.getAttribute('aria-label') === '需求'
    && rows[1].querySelector('.dshc-board-card-identity-icon[data-icon="session"]')?.getAttribute('aria-label') === '会话'
    && rows[0].querySelector('.dshc-board-card-identity-label') === null
    && rows[1].querySelector('.dshc-board-card-identity-label') === null
})())
check('卡片不再渲染旧的 meta 行/状态节点', (() => {
  const card = doc.querySelector('.dshc-board-card[data-task-id="t_v"]')
  return card?.querySelector('.dshc-board-card-meta') === null
    && card?.querySelector('.dshc-board-card-status') === null
})())

// ── 顶部可叠加筛选：优先级 × 工作区，计数与列同步，清空恢复 ──────────────
const setFilterSelect = (index, value) => {
  const select = doc.querySelectorAll('.dshc-board-filters select')[index]
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set
  setter.call(select, value)
  select.dispatchEvent(new window.Event('change', { bubbles: true }))
}
const filterSelectOf = index => doc.querySelectorAll('.dshc-board-filters select')[index]
const workspaceTrigger = () => doc.querySelector('.dshc-board-filter-ws-trigger')
const workspacePopover = () => doc.querySelector('.dshc-board-filter-ws-popover')
const workspaceOption = id => doc.querySelector(`.dshc-board-filter-ws-option[data-workspace-option="${id}"] input`)
const workspaceAll = () => doc.querySelector('.dshc-board-filter-ws-option[data-all="true"] input')
const fire = element => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
const key = (element, value) => element.dispatchEvent(new window.KeyboardEvent('keydown', { key: value, bubbles: true }))
const workspaceText = () => workspaceTrigger()?.textContent ?? ''
const workspaceTitle = () => workspaceTrigger()?.getAttribute('title') ?? ''
const boardCardCount = () => doc.querySelectorAll('.dshc-board-card').length
async function setWorkspaceSelection(ids) {
  if (workspacePopover() === null) fire(workspaceTrigger())
  await waitFor(() => workspacePopover() !== null)
  for (const input of [...doc.querySelectorAll('.dshc-board-filter-ws-option[data-workspace-option] input')]) {
    const wanted = ids.includes(input.dataset.workspaceId)
    if (input.checked !== wanted) fire(input)
  }
  if (workspacePopover() !== null) fire(workspaceTrigger())
}
const filterBar = () => doc.querySelector('.dshc-board-filters')
const filterToggle = () => doc.querySelector('.dshc-board-filter-toggle')
const filterGrid = () => doc.querySelector('.dshc-board-filter-grid')
const filterKeywordLabel = () => doc.querySelector('.dshc-board-filter-keyword')
const activeFilterBadge = () => doc.querySelector('.dshc-board-filter-active')
const activeFilterLabel = () => activeFilterBadge()?.querySelector('.dshc-board-filter-active-label')?.textContent ?? ''
const activeFilterCount = () => activeFilterBadge()?.querySelector('.dshc-board-filter-active-count')?.textContent ?? ''
const keywordInput = () => doc.querySelector('.dshc-board-filter-input')
const setKeyword = value => {
  const input = keywordInput()
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  setter.call(input, value)
  input.dispatchEvent(new window.Event('input', { bubbles: true }))
}
check('筛选区默认折叠：面板隐藏，关键词输入仍常驻', filterToggle()?.getAttribute('aria-expanded') === 'false'
  && filterBar()?.getAttribute('data-open') === 'false'
  && filterGrid()?.hidden === true
  && filterKeywordLabel()?.hidden === false
  && doc.querySelectorAll('.dshc-board-filter-input').length === 1)
check('布局稳定占位：空徽标槽位与清空按钮常驻（不因输入出现而改变结构）', activeFilterBadge()?.getAttribute('data-empty') === 'true'
  && activeFilterLabel() === ''
  && activeFilterCount() === ''
  && doc.querySelector('.dshc-board-filter-clear') !== null
  && doc.querySelector('.dshc-board-filter-clear')?.hidden === false
  && doc.querySelector('.dshc-board-filter-clear')?.disabled === true)
check('折叠入口连到筛选面板，密度仍常驻且计数已移除', (() => {
  const controls = filterToggle()?.getAttribute('aria-controls')
  return controls !== null && controls !== undefined && controls === filterGrid()?.id
    && doc.querySelectorAll('.dshc-board-density-option').length === 2
    && doc.querySelector('.dshc-board-filter-count') === null
})())
filterToggle().dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('点击筛选按钮展开完整筛选区', await waitFor(() => filterToggle()?.getAttribute('aria-expanded') === 'true'
  && filterBar()?.getAttribute('data-open') === 'true'
  && filterGrid()?.hidden === false
  && filterKeywordLabel()?.hidden === false))
check('筛选前看板显示全部 6 张卡', await waitFor(() => boardCardCount() === 6), String(boardCardCount()))
setFilterSelect(0, 'high')
check('按优先级筛选后只剩 high 卡', await waitFor(() => boardCardCount() === 1), String(boardCardCount()))
check('筛选后列计数同步为 1', await waitFor(() =>
  doc.querySelector('.dshc-board-column[data-column="running"] .dshc-board-count')?.textContent === '1'))
check('筛选后待验收列计数同步为 0', await waitFor(() =>
  doc.querySelector('.dshc-board-column[data-column="review"] .dshc-board-count')?.textContent === '0'))
check('筛选后筛选栏不显示 1/6 计数', doc.querySelector('.dshc-board-filter-count') === null)

// ── 工作区多选：checkbox 列表、摘要、并集与 AND 叠加 ───────────────────────
check('工作区筛选是自定义多选下拉（不再占用原生 select）',
  workspaceTrigger()?.getAttribute('aria-haspopup') === 'listbox'
  && filterSelectOf(1)?.getAttribute('aria-label') === '会话',
  filterSelectOf(1)?.getAttribute('aria-label') ?? 'missing')
check('未选工作区时摘要显示「全部工作区」', workspaceText() === '全部工作区', workspaceText())
fire(workspaceTrigger())
check('展开后每个工作区前都有 checkbox', await waitFor(() =>
  doc.querySelectorAll('.dshc-board-filter-ws-option[data-workspace-option] input[type="checkbox"]').length === 2),
  String(doc.querySelectorAll('.dshc-board-filter-ws-option[data-workspace-option] input[type="checkbox"]').length))
check('「全部工作区」是勾选态（= 未筛选）', workspaceAll()?.checked === true)
fire(workspaceOption('ws_1'))
check('勾选 ws_1 与优先级 high 按 AND 叠加 → 1 张卡', await waitFor(() => boardCardCount() === 1), String(boardCardCount()))
check('选 1 个时摘要显示工作区名', workspaceText() === 'HtDot', workspaceText())
fire(workspaceOption('ws_2'))
check('再勾 ws_2 仍是并集 ∩ high → 1 张卡', await waitFor(() => boardCardCount() === 1), String(boardCardCount()))
check('选多个时摘要显示「2 个工作区」', workspaceText() === '2 个工作区', workspaceText())
check('选多个时 hover 名单包含两个工作区', workspaceTitle() === 'HtDot、Research', workspaceTitle())
check('AND 叠加时筛选栏仍不显示计数', doc.querySelector('.dshc-board-filter-count') === null)
fire(workspaceAll())
check('点「全部工作区」= 清空工作区勾选，优先级筛选保留', await waitFor(() =>
  boardCardCount() === 1 && workspaceAll()?.checked === true && workspaceText() === '全部工作区'),
  `${String(boardCardCount())} / ${workspaceText()}`)
fire(workspaceTrigger())
setFilterSelect(0, '')
check('清空优先级后回到全部 6 张卡', await waitFor(() => boardCardCount() === 6), String(boardCardCount()))

// 键盘：打开后焦点在第一项，↑↓ 移动，空格勾选，Esc 关闭并还焦点给触发按钮。
fire(workspaceTrigger())
check('打开下拉后焦点落在「全部工作区」', await waitFor(() => doc.activeElement === workspaceAll()),
  doc.activeElement?.getAttribute('data-workspace-all') ?? doc.activeElement?.className ?? 'missing')
key(workspaceAll(), 'ArrowDown')
check('↓ 移动到第一个工作区', doc.activeElement === workspaceOption('ws_1'),
  doc.activeElement?.getAttribute('data-workspace-id') ?? 'missing')
key(workspaceOption('ws_1'), ' ')
check('空格勾选第一个工作区 → 4 张卡', await waitFor(() => boardCardCount() === 4), String(boardCardCount()))
key(workspaceOption('ws_1'), 'Escape')
check('Esc 关闭下拉', await waitFor(() => workspacePopover() === null))
check('Esc 后焦点回到触发按钮', doc.activeElement === workspaceTrigger())
fire(workspaceTrigger())
await waitFor(() => workspacePopover() !== null)
fire(workspaceAll())
check('清空工作区后恢复 6 张卡', await waitFor(() => boardCardCount() === 6))

// 卡片工作区联动：多选状态下点卡片 = 替换为单个；再点同一个 = 取消。
fire(workspaceOption('ws_1'))
fire(workspaceOption('ws_2'))
check('先选出两个工作区（并集 6 张卡）', await waitFor(() => boardCardCount() === 6))
fire(workspaceTrigger())
fire(doc.querySelector('.dshc-board-card[data-task-id="t_b"] .dshc-ws-chip'))
check('点卡片工作区 = 替换为单个工作区（2 张卡）', await waitFor(() => boardCardCount() === 2), String(boardCardCount()))
check('卡片联动后摘要同步为该工作区名', workspaceText() === 'Research', workspaceText())
fire(workspaceTrigger())
await waitFor(() => workspaceOption('ws_2')?.checked === true)
const onlyWorkspaceSelected = workspaceOption('ws_1')?.checked === false && workspaceAll()?.checked === false
fire(workspaceTrigger())
check('卡片联动后下拉只勾选该工作区', onlyWorkspaceSelected)
fire(doc.querySelector('.dshc-board-card[data-task-id="t_b"] .dshc-ws-chip'))
check('再点同一工作区 = 取消筛选（6 张卡）', await waitFor(() => boardCardCount() === 6), String(boardCardCount()))
check('取消后摘要回到「全部工作区」', workspaceText() === '全部工作区', workspaceText())

// 清空筛选按钮要把工作区选择一并清空，但旁路状态（已隐藏列）不受影响。
setWorkspaceSelection(['ws_1'])
check('清空前工作区筛选生效（4 张卡）', await waitFor(() => boardCardCount() === 4), String(boardCardCount()))
doc.querySelector('.dshc-board-filter-clear').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('清空筛选后工作区选择一并清空', await waitFor(() =>
  boardCardCount() === 6 && workspaceText() === '全部工作区' && workspaceTrigger()?.getAttribute('aria-expanded') === 'false'))
check('清空后按钮回到 disabled', await waitFor(() => doc.querySelector('.dshc-board-filter-clear')?.disabled === true))

// 旁路状态（整列隐藏）不受工作区筛选与「清空筛选」影响。
fire(doc.querySelector('.dshc-board-column[data-column="done"] .dshc-board-column-hide'))
check('隐藏「已验收」列后列头消失', await waitFor(() =>
  doc.querySelector('.dshc-board-column[data-column="done"]') === null))
check('隐藏列同步为展开面板的列可见性条件（done 未勾选）', (() => {
  const toggles = [...doc.querySelectorAll('.dshc-board-filter-column-toggle')]
  return toggles.length === 5
    && toggles.find(row => row.dataset.column === 'done')?.getAttribute('data-visible') === 'false'
    && toggles.find(row => row.dataset.column === 'done')?.querySelector('input')?.checked === false
    && toggles.filter(row => row.getAttribute('data-visible') === 'true').length === 4
})())
check('隐藏列计入已启用筛选数', activeFilterLabel() === '已启用 1 项', activeFilterLabel())
check('旧工具栏恢复提示不再出现', doc.querySelector('.dshc-board-filter-actions .dshc-board-filter-restore') === null
  && doc.querySelector('.dshc-board-filter-actions')?.textContent?.includes('已隐藏') === false)
setKeyword('待验收')
check('隐藏列 + 关键词同时生效时筛选数为 2 项', await waitFor(() => boardCardCount() === 1
  && activeFilterLabel() === '已启用 2 项'), `${String(boardCardCount())} / ${activeFilterLabel()}`)
setKeyword('')
check('清掉关键词后仅剩隐藏列条件（1 项）', await waitFor(() => boardCardCount() === 5
  && activeFilterLabel() === '已启用 1 项'), `${String(boardCardCount())} / ${activeFilterLabel()}`)
setWorkspaceSelection(['ws_1'])
check('隐藏列 + 工作区筛选同时生效（ws_1 只剩 3 张可见卡）', await waitFor(() => boardCardCount() === 3), String(boardCardCount()))
fire(doc.querySelector('.dshc-board-filter-clear'))
check('清空筛选不恢复已隐藏列，隐藏列仍计入筛选数', await waitFor(() => boardCardCount() === 5
  && doc.querySelector('.dshc-board-column[data-column="done"]') === null
  && doc.querySelector('.dshc-board-filter-restore') !== null
  && activeFilterLabel() === '已启用 1 项'), `${String(boardCardCount())} / ${activeFilterLabel()}`)
check('展开面板的恢复按钮显示「全部显示」', doc.querySelector('.dshc-board-filter-restore')?.textContent === '全部显示')
fire(doc.querySelector('.dshc-board-filter-restore'))
check('手动恢复隐藏列后回到 6 张卡并清空筛选数', await waitFor(() => boardCardCount() === 6
  && doc.querySelector('.dshc-board-column[data-column="done"]') !== null
  && activeFilterLabel() === ''), `${String(boardCardCount())} / ${activeFilterLabel()}`)
// 列可见性条件本身可勾选：取消勾选=隐藏，勾回/全部显示=恢复。
fire(doc.querySelector('.dshc-board-filter-column-toggle[data-column="done"] input'))
check('取消勾选「已验收」= 隐藏列并计入筛选数', await waitFor(() =>
  doc.querySelector('.dshc-board-column[data-column="done"]') === null
  && activeFilterLabel() === '已启用 1 项'))
fire(doc.querySelector('.dshc-board-filter-restore'))
check('勾选条件恢复列后筛选数归零', await waitFor(() =>
  doc.querySelector('.dshc-board-column[data-column="done"]') !== null
  && doc.querySelector('.dshc-board-filter-column-toggle[data-column="done"] input')?.checked === true
  && activeFilterLabel() === ''))

// ── 新增会话/需求筛选维度：选项来自快照，可叠加、计数同步 ─────────────────
const fieldOf = (taskId, field) => doc.querySelector(`.dshc-board-card[data-task-id="${taskId}"] [data-filter-field="${field}"]`)
const clickField = element => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('筛选器新增会话/需求两个下拉', filterSelectOf(1)?.getAttribute('aria-label') === '会话'
  && filterSelectOf(2)?.getAttribute('aria-label') === '需求',
  [filterSelectOf(1)?.getAttribute('aria-label'), filterSelectOf(2)?.getAttribute('aria-label')].join(','))
check('会话下拉列出现有会话标题与未绑定会话', (() => {
  const labels = [...(filterSelectOf(1)?.options ?? [])].map(option => option.textContent)
  return labels.includes('登录问题排查') && labels.includes('登录验收会话') && labels.includes('未绑定会话')
})(), [...(filterSelectOf(1)?.options ?? [])].map(option => option.textContent).join(' | '))
check('需求下拉列出现有需求名', (() => {
  const labels = [...(filterSelectOf(2)?.options ?? [])].map(option => option.textContent)
  return labels.includes('登录改造') && labels.includes('导出接口')
})(), [...(filterSelectOf(2)?.options ?? [])].map(option => option.textContent).join(' | '))

setFilterSelect(1, 'sess_a')
check('按会话筛选后只剩该会话的 2 张卡', await waitFor(() => boardCardCount() === 2), String(boardCardCount()))
check('会话筛选后列计数同步', await waitFor(() =>
  doc.querySelector('.dshc-board-column[data-column="proposed"] .dshc-board-count')?.textContent === '1'
  && doc.querySelector('.dshc-board-column[data-column="running"] .dshc-board-count')?.textContent === '1'))
check('用筛选器选会话后卡片字段显示激活态', fieldOf('t_p', 'session')?.getAttribute('data-filter-active') === 'true'
  && fieldOf('t_p', 'session')?.getAttribute('aria-pressed') === 'true')
setFilterSelect(2, '登录改造')
check('用筛选器选需求后卡片需求字段显示激活态', await waitFor(() => boardCardCount() === 2)
  && fieldOf('t_p', 'requirement')?.getAttribute('data-filter-active') === 'true',
  `${String(boardCardCount())} / ${fieldOf('t_p', 'requirement')?.getAttribute('data-filter-active') ?? 'missing'}`)
setFilterSelect(2, '导出接口')
check('会话与需求筛选 AND 叠加后无匹配', await waitFor(() => boardCardCount() === 0), String(boardCardCount()))
check('会话+需求叠加后筛选栏仍不显示计数', doc.querySelector('.dshc-board-filter-count') === null)
doc.querySelector('.dshc-board-filter-clear').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('清空会话/需求筛选后恢复 6 张卡', await waitFor(() => boardCardCount() === 6), String(boardCardCount()))
check('清空后会话/需求下拉归零', filterSelectOf(1)?.value === '' && filterSelectOf(2)?.value === '')

// ── 卡片字段点击即筛选：点=设为该值，再点=取消，且不打开详情 ─────────────
clickField(fieldOf('t_v', 'requirement'))
check('点需求名 = 全板按该需求筛选', await waitFor(() => boardCardCount() === 3), String(boardCardCount()))
check('点需求名后筛选器同步为同一值', filterSelectOf(2)?.value === '登录改造', filterSelectOf(2)?.value)
check('点需求名后需求字段显示激活态', fieldOf('t_v', 'requirement')?.getAttribute('data-filter-active') === 'true'
  && fieldOf('t_v', 'requirement')?.getAttribute('aria-pressed') === 'true'
  && fieldOf('t_p', 'requirement')?.getAttribute('data-filter-active') === 'true')
check('点需求名后列计数为 1/1/0/1/0', await waitFor(() =>
  doc.querySelector('.dshc-board-column[data-column="proposed"] .dshc-board-count')?.textContent === '1'
  && doc.querySelector('.dshc-board-column[data-column="running"] .dshc-board-count')?.textContent === '1'
  && doc.querySelector('.dshc-board-column[data-column="blocked"] .dshc-board-count')?.textContent === '0'
  && doc.querySelector('.dshc-board-column[data-column="review"] .dshc-board-count')?.textContent === '1'
  && doc.querySelector('.dshc-board-column[data-column="done"] .dshc-board-count')?.textContent === '0'))
check('点需求字段不会打开详情', doc.querySelector('.dshc-dm') === null)
clickField(fieldOf('t_v', 'requirement'))
check('再点同一需求 = 取消筛选并恢复 6 张卡', await waitFor(() => boardCardCount() === 6), String(boardCardCount()))
check('取消后筛选器回到全部需求且按钮 disabled', filterSelectOf(2)?.value === ''
  && doc.querySelector('.dshc-board-filter-clear')?.disabled === true)

clickField(fieldOf('t_v', 'session'))
check('点会话名 = 全板按该会话筛选', await waitFor(() => boardCardCount() === 1), String(boardCardCount()))
check('点会话名后筛选器与激活态同步', filterSelectOf(1)?.value === 'sess_c'
  && fieldOf('t_v', 'session')?.getAttribute('data-filter-active') === 'true'
  && doc.querySelector('.dshc-dm') === null)
clickField(fieldOf('t_v', 'session'))
check('再点同一会话 = 取消筛选', await waitFor(() => boardCardCount() === 6), String(boardCardCount()))

clickField(fieldOf('t_b', 'workspace'))
check('点工作区 = 全板按该工作区筛选', await waitFor(() => boardCardCount() === 2), String(boardCardCount()))
check('点工作区后筛选器与激活态同步', workspaceText() === 'Research'
  && fieldOf('t_b', 'workspace')?.getAttribute('data-filter-active') === 'true'
  && doc.querySelector('.dshc-dm') === null)
check('工作区筛选后列计数同步', await waitFor(() =>
  doc.querySelector('.dshc-board-column[data-column="blocked"] .dshc-board-count')?.textContent === '1'
  && doc.querySelector('.dshc-board-column[data-column="review"] .dshc-board-count')?.textContent === '1'))
clickField(fieldOf('t_b', 'workspace'))
check('再点同一工作区 = 取消筛选', await waitFor(() => boardCardCount() === 6), String(boardCardCount()))

clickField(fieldOf('t_q', 'session'))
check('未绑定会话的卡可筛到「未绑定会话」', await waitFor(() => boardCardCount() === 2)
  && filterSelectOf(1)?.selectedOptions?.[0]?.textContent === '未绑定会话',
  `${String(boardCardCount())} / ${filterSelectOf(1)?.selectedOptions?.[0]?.textContent ?? 'missing'}`)
clickField(fieldOf('t_q', 'session'))
check('再点未绑定会话 = 取消筛选', await waitFor(() => boardCardCount() === 6), String(boardCardCount()))

// ── 折叠/展开不丢筛选与密度状态 ───────────────────────────────────────────
setFilterSelect(0, 'high')
check('折叠前：优先级 high 生效', await waitFor(() => boardCardCount() === 1), String(boardCardCount()))
const compactDensityButton = () => doc.querySelector('.dshc-board-density-option[data-density="compact"]')
const detailedDensityButton = () => doc.querySelector('.dshc-board-density-option[data-density="detailed"]')
compactDensityButton()?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('折叠前：切到紧凑密度', await waitFor(() => compactDensityButton()?.getAttribute('aria-pressed') === 'true'))
filterToggle().dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('收起后仍是已筛选结果，并显示生效数量', await waitFor(() => filterToggle()?.getAttribute('aria-expanded') === 'false'
  && filterGrid()?.hidden === true
  && boardCardCount() === 1
  && activeFilterLabel() === '已启用 1 项'
  && activeFilterCount() === '1'), `${activeFilterLabel()} / ${activeFilterCount()}`)
check('收起态密度选择保留', compactDensityButton()?.getAttribute('aria-pressed') === 'true')
filterToggle().dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('再次展开：优先级条件与密度选择仍在', await waitFor(() => filterGrid()?.hidden === false
  && filterSelectOf(0)?.value === 'high'
  && boardCardCount() === 1
  && compactDensityButton()?.getAttribute('aria-pressed') === 'true'))
// 收起态也能一键清空；清空后恢复全部结果并隐藏激活徽标。
filterToggle().dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('再次收起仍保留激活徽标', await waitFor(() => filterGrid()?.hidden === true && activeFilterLabel() === '已启用 1 项'))
doc.querySelector('.dshc-board-filter-clear').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('收起态清空筛选恢复 6 张卡', await waitFor(() => boardCardCount() === 6
  && activeFilterLabel() === ''
  && activeFilterBadge()?.getAttribute('data-empty') === 'true'
  && filterGrid()?.hidden === true), String(boardCardCount()))
filterToggle().dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('清空后再展开：优先级回到全部、密度回到详细', await waitFor(() => filterGrid()?.hidden === false
  && filterSelectOf(0)?.value === ''
  && boardCardCount() === 6))
detailedDensityButton()?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('恢复详细密度', await waitFor(() => detailedDensityButton()?.getAttribute('aria-pressed') === 'true'))

// ── 折叠态常驻关键词：可直接输入、不重复渲染、展开/收起保留值 ─────────────
filterToggle().dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('关键词在折叠态可见可输入', await waitFor(() => filterGrid()?.hidden === true
  && filterKeywordLabel()?.hidden === false
  && keywordInput() !== null
  && doc.querySelectorAll('.dshc-board-filter-input').length === 1))
setKeyword('待验收')
check('折叠态输入关键词即时筛选', await waitFor(() => boardCardCount() === 1
  && keywordInput()?.value === '待验收'
  && activeFilterLabel() === '已启用 1 项'
  && activeFilterCount() === '1'), `${String(boardCardCount())} / ${activeFilterLabel()}`)
filterToggle().dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('展开后关键词值与筛选结果保留，且仍只有一个输入框', await waitFor(() => filterGrid()?.hidden === false
  && keywordInput()?.value === '待验收'
  && boardCardCount() === 1
  && doc.querySelectorAll('.dshc-board-filter-input').length === 1))
filterToggle().dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('再次收起关键词值仍保留', await waitFor(() => filterGrid()?.hidden === true
  && keywordInput()?.value === '待验收'
  && boardCardCount() === 1))
doc.querySelector('.dshc-board-filter-clear').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('折叠态清空关键词筛选恢复 6 张卡', await waitFor(() => boardCardCount() === 6
  && keywordInput()?.value === ''
  && activeFilterLabel() === ''
  && activeFilterBadge()?.getAttribute('data-empty') === 'true'))
filterToggle().dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('空值后展开邻居字段仍可用', await waitFor(() => filterGrid()?.hidden === false
  && filterSelectOf(0)?.value === ''))

if (outHtml !== undefined) {
  // 导出全量看板（6 张卡，含 t_q 的降级 0 数量与 t_b 的降级 2/3），供截图验收。
  doc.head.insertAdjacentHTML('afterbegin', '<meta charset="utf-8">')
  writeFileSync(outHtml, `<!doctype html>\n${doc.documentElement.outerHTML}\n`)
  console.log(`[board-panel] wrote ${outHtml}`)
}

doc.querySelector('.dshc-board-card[data-task-id="t_v"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('点击卡片打开任务明细弹窗', await waitFor(() => doc.querySelector('.dshc-dm') !== null))
check('打开详情后未读角标立即消失', await waitFor(() =>
  doc.querySelector('.dshc-board-card[data-task-id="t_v"] .dshc-board-badge[data-tone="unread"]') === null
  && doc.querySelector('.dshc-board-card[data-task-id="t_v"]')?.getAttribute('data-unread') === 'false'))
check('打开详情写入 lastSeenAt（localStorage 持久化）', (() => {
  try {
    const raw = window.localStorage.getItem('dshc:board-read:v1')
    if (raw === null) return false
    const seen = JSON.parse(raw).t_v
    return typeof seen?.lastSeenAt === 'number' && seen.lastSeenAt > 0
      && seen.reviewRound === 3 && typeof seen.reviewEnteredAt === 'number'
  } catch {
    return false
  }
})())
check('详情面板轮次小字显示真实数字', await waitFor(() => doc.querySelector('.dshc-dm-round-note')?.textContent === '第 3 轮'), doc.querySelector('.dshc-dm-round-note')?.textContent ?? 'missing')
check('详情面板工作区与卡片一致', doc.querySelector('.dshc-dm-submeta')?.textContent?.includes('Research') === true, doc.querySelector('.dshc-dm-submeta')?.textContent ?? 'missing')
check('详情面板工作区与优先级在同一行，轮次也带真实数字', (() => {
  const meta = doc.querySelector('.dshc-dm-submeta')
  if (meta === null) return false
  return meta.querySelector('.dshc-dm-priority') !== null
    && meta.querySelector('.dshc-dm-round-note')?.textContent === '第 3 轮'
})())
const roundChips = [...doc.querySelectorAll('.dshc-dm-filter')].map(chip => chip.textContent ?? '')
check('轮次筛选只渲染有事件的轮次且是真实数字', roundChips.length === 2 && roundChips.some(text => text.includes('第 3 轮')), roundChips.join(' | '))
check('轮次时间线不出现在任何 {round} 字面量', !doc.body.textContent.includes('{round}'))

// ── 响应式筛选区结构：头部（关键词/清空/密度/计数）+ 等宽字段网格 ──────────
check('筛选区拆为 head + grid + actions 三段', (() => {
  const bar = doc.querySelector('.dshc-board-filters')
  const head = bar?.querySelector('.dshc-board-filter-head')
  const grid = bar?.querySelector('.dshc-board-filter-grid')
  const actions = bar?.querySelector('.dshc-board-filter-actions')
  if (bar === null || head === null || grid === null || actions === null) return false
  return head.contains(bar.querySelector('.dshc-board-filter-input'))
    && head.contains(actions)
    && actions.contains(bar.querySelector('.dshc-board-filter-clear'))
    && actions.contains(bar.querySelector('.dshc-board-density'))
    && bar.querySelector('.dshc-board-filter-count') === null
    && [...bar.querySelectorAll('.dshc-board-filter-grid select')].length === 5
    && grid.contains(bar.querySelector('.dshc-board-filter-ws-trigger'))
})())
check('筛选区所有控件仍可访问（关键词/优先级/工作区/会话/需求/时间场/范围/清空/密度）', (() => {
  const bar = doc.querySelector('.dshc-board-filters')
  if (bar === null) return false
  return bar.querySelector('.dshc-board-filter-input') !== null
    && bar.querySelectorAll('.dshc-board-filter-select').length === 5
    && bar.querySelector('.dshc-board-filter-ws-trigger') !== null
    && bar.querySelector('.dshc-board-filter-clear') !== null
    && bar.querySelectorAll('.dshc-board-density-option').length === 2
    && bar.querySelector('.dshc-board-filter-count') === null
})())

window.close()
const failed = results.filter(result => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length === 0 ? 0 : 1)
