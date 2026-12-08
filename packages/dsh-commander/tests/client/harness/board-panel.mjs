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
  tasks: [
    { id: 't_p', status: 'draft', title: '待派发任务', workspaceId: 'ws_1', priority: 'normal', updatedAt: 1, createdAt: 1 },
    { id: 't_q', status: 'queued', title: '待运行任务', workspaceId: 'ws_1', priority: 'normal', updatedAt: 1, createdAt: 2,
      // 降级 + 0 数量：卡片只显示「能力 (—)」，不显示「能力降级：rank_failed」。
      capability: { status: 'fallback', enabledCount: 0, disabledCount: 0, degraded: true, reason: 'rank_failed', errorCode: 'bad-request', attempts: 1 } },
    { id: 't_r', status: 'running', title: '运行中任务', workspaceId: 'ws_1', priority: 'high', updatedAt: 1, createdAt: 3, round: 2,
      capability: { status: 'applied', enabledCount: 3, disabledCount: 2 } },
    { id: 't_b', status: 'blocked', title: '受阻任务', workspaceId: 'ws_2', priority: 'low', updatedAt: 1, createdAt: 4,
      // 降级 + 非 0 数量：仍然只显示数量。
      capability: { status: 'fallback', enabledCount: 2, disabledCount: 1, degraded: true, reason: 'rank_failed' } },
    { id: 't_v', status: 'review', title: '待验收任务', workspaceId: 'ws_2', priority: 'urgent', updatedAt: 1, createdAt: 5, round: 3,
      capability: { status: 'applied', enabledCount: 1, disabledCount: 1 } },
    { id: 't_d', status: 'done', title: '已验收任务', workspaceId: 'ws_1', priority: 'normal', updatedAt: 1, createdAt: 6 },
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
const cardWsIcon = id => doc.querySelector(`.dshc-board-card[data-task-id="${id}"] .dshc-board-card-identity-icon[data-icon="workspace"]`)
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
check('同一工作区的图标使用同一个 tone', cardWsIcon('t_p')?.getAttribute('data-tone') === cardWsIcon('t_r')?.getAttribute('data-tone')
  && cardWsIcon('t_p')?.getAttribute('data-tone') !== null)
check('不同工作区的图标使用不同 tone', cardWsIcon('t_r')?.getAttribute('data-tone') !== cardWsIcon('t_v')?.getAttribute('data-tone'))
check('工作区行有彩色 folder 图标与文本', (() => {
  const icon = cardWsIcon('t_v')
  const text = doc.querySelector('.dshc-board-card[data-task-id="t_v"] .dshc-board-card-identity-row[data-kind="workspace"] .dshc-board-card-identity-text')
  return icon?.getAttribute('data-tone') !== null && text?.textContent === 'Research'
})())

// ── 三行身份：需求 → 工作区 → 会话；右侧状态固定 ───────────────────────
check('卡片三行身份按需求/工作区/会话排列', (() => {
  const rows = [...doc.querySelectorAll('.dshc-board-card[data-task-id="t_v"] .dshc-board-card-identity-row')]
  return rows.length === 3
    && rows[0].getAttribute('data-kind') === 'requirement'
    && rows[1].getAttribute('data-kind') === 'workspace'
    && rows[2].getAttribute('data-kind') === 'session'
    && rows[0].querySelector('.dshc-board-card-identity-status[data-kind="priority"]') !== null
    && rows[1].querySelector('.dshc-board-card-identity-status')?.textContent === ''
    && rows[2].querySelector('.dshc-board-card-identity-status[data-kind="round"]') !== null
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
const boardCardCount = () => doc.querySelectorAll('.dshc-board-card').length
check('筛选前看板显示全部 6 张卡', await waitFor(() => boardCardCount() === 6), String(boardCardCount()))
setFilterSelect(0, 'high')
check('按优先级筛选后只剩 high 卡', await waitFor(() => boardCardCount() === 1), String(boardCardCount()))
check('筛选后列计数同步为 1', await waitFor(() =>
  doc.querySelector('.dshc-board-column[data-column="running"] .dshc-board-count')?.textContent === '1'))
check('筛选后待验收列计数同步为 0', await waitFor(() =>
  doc.querySelector('.dshc-board-column[data-column="review"] .dshc-board-count')?.textContent === '0'))
check('筛选结果计数显示 1/6', await waitFor(() =>
  doc.querySelector('.dshc-board-filter-count')?.textContent === '显示 1/6'))
setFilterSelect(1, 'ws_2')
check('叠加工作区后无匹配卡', await waitFor(() => boardCardCount() === 0), String(boardCardCount()))
check('无匹配时列显示筛选空态', await waitFor(() =>
  doc.querySelector('.dshc-board-column-empty')?.textContent === '无匹配任务'))
doc.querySelector('.dshc-board-filter-clear').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
check('清空筛选后恢复 6 张卡', await waitFor(() => boardCardCount() === 6), String(boardCardCount()))
check('清空后按钮回到 disabled', await waitFor(() => doc.querySelector('.dshc-board-filter-clear')?.disabled === true))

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

window.close()
const failed = results.filter(result => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length === 0 ? 0 : 1)
