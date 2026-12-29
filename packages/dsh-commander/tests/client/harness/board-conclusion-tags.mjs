#!/usr/bin/env node
/**
 * 待验收卡「结论标签」（C 方案：右上角结论徽章 + 底部关键词）harness（真实 lib/client.js + jsdom）。
 * 覆盖：review 卡渲染 verdict 角标 + ≤5 个关键词全直列（无 +N/收起/浮层）、6 个输入只渲染前 5、
 * 长词完整显示、旧记录无结论字段不显示关键词、非 review 卡不渲染；
 * 关键词块在卡片主体、DOM 位于 `.dshc-board-card-foot` 发丝分割线之前；hover/focus tooltip、
 * 点关键词 → 详情并高亮该词、点角标 → 详情、无标签详情不显示占位。
 * 用法：DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules node board-conclusion-tags.mjs [lib/client.js]
 */
import { readFileSync } from 'node:fs'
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
    console.error(`[board-conclusion-tags] missing optional dependency "${name}": ${error.message}`)
    console.error('[board-conclusion-tags] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see harness/README.md')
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
for (const key of ['Node', 'Element', 'HTMLElement', 'HTMLTextAreaElement', 'HTMLInputElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'CompositionEvent', 'CustomEvent', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'FocusEvent']) {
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

const now = Date.now()
const t1 = (text, tone = 'neutral') => ({ text, tone })
function task(id, status, extra = {}) {
  return {
    id, title: `任务 ${id}`, status, workspaceId: 'ws-a', workspaceIds: ['ws-a'], priority: 'normal', round: 1,
    pendingContinue: false, primarySessionId: `sess-${id}`, primarySessionTitle: `会话 ${id}`,
    createdAt: now - 600_000, statusEnteredAt: now - 60_000, sessionCount: 1,
    acceptanceCount: 0, evidenceInsufficientCount: 0,
    lastActivityAt: now - 60_000, updatedAt: now - 60_000, capability: null,
    dependsOn: [], waitingFor: [], gatingWaitingFor: [], dependencyEdges: [], blockingDownstream: 0,
    ready: false, hasPendingDependents: false, pendingDispatch: false,
    ...extra,
  }
}
const FIVE_TAGS = [
  t1('v0.4.18 已发布', 'positive'), t1('已装 desktop', 'positive'), t1('待手动重启', 'warn'), t1('三份资产已核对', 'positive'), t1('1231 测试通过', 'positive'),
]
const SIX_TAGS = ['一', '二', '三', '四', '五', '六'].map(text => t1(text, 'positive'))
const LONG_TAGS = [
  t1('v0.4.18 三资产 SHA 全部一致', 'positive'), t1('desktop 安装返回 restart-required', 'warn'), t1('待手动完全退出 DSH 后复验', 'warn'), t1('1231/1231 单测通过', 'positive'), t1('pnpm-lock 残留引用已清理', 'positive'),
]
const baseTasks = () => [
  task('t-five', 'review', { conclusionTags: FIVE_TAGS, acceptanceCount: 5, reportOutcome: 'delivered' }),
  task('t-six', 'review', { conclusionTags: SIX_TAGS, acceptanceCount: 2 }),
  task('t-long', 'review', { conclusionTags: LONG_TAGS, acceptanceCount: 5 }),
  task('t-legacy', 'review', { acceptanceCount: 4, evidenceInsufficientCount: 0 }),
  task('t-pending', 'review', { acceptanceCount: 0, reportPending: { since: now - 1000, sessionId: 'sess-t-pending' } }),
  task('t-gap', 'review', { conclusionTags: [t1('美东未上架', 'risk')], acceptanceCount: 5, evidenceInsufficientCount: 1, reportOutcome: 'partial' }),
  task('t-partial', 'review', { conclusionTags: [t1('空转写气泡已修', 'positive'), t1('仅影响桌面端', 'neutral')], acceptanceCount: 5, reportOutcome: 'partial' }),
  task('t-running', 'running', { conclusionTags: [t1('不应显示的运行中词', 'positive')], acceptanceCount: 3 }),
  task('t-done', 'done', { conclusionTags: [t1('不应显示的已验收词', 'positive')], acceptanceCount: 3, reportOutcome: 'delivered' }),
]
const tasksById = () => Object.fromEntries(baseTasks().map(row => [row.id, row]))
let state = {
  rev: 1, connection: 'live',
  binding: { sessionId: 'sess_commander', workspaceId: 'ws-a', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: {},
  workspaces: [{ id: 'ws-a', name: 'dsh-commander', path: '/tmp/a', allowed: true, summary: '', policy: 'inherit' }],
  tasks: baseTasks(), workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
  boardRead: {},
}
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
const container = document.createElement('div')
document.body.appendChild(container)
const root = createRoot(container)
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }
const render = async () => { await act(async () => { root.render(React.createElement(board.component, { ...board.options.inject(), store, t })) }); await flush() }
const click = async (element) => { await act(async () => { element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })) }); await flush() }
const hover = async (element) => { await act(async () => { element.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true, cancelable: true })) }); await flush() }
const unhover = async (element) => { await act(async () => { element.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true, cancelable: true, relatedTarget: document.body })) }); await flush() }
const keyEscape = async () => { await act(async () => { document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) }); await flush() }
const q = (selector) => container.querySelector(selector)
const qa = (selector) => [...container.querySelectorAll(selector)]
const cardOf = (id) => q(`.dshc-board-card[data-task-id="${id}"]`)
const chipsOf = (id) => [...(cardOf(id)?.querySelectorAll('.dshc-concl-kw-chip') ?? [])]
const verdictOf = (id) => cardOf(id)?.querySelector('.dshc-concl-verdict')
const textOf = (node) => node?.textContent?.replace(/\s+/gu, ' ').trim() ?? ''

function makeDetail(taskId) {
  const row = tasksById()[taskId]
  const acc = Array.from({ length: row.acceptanceCount ?? 0 }, (_, index) => ({
    id: `acc_${index}`, text: `验收项 ${index + 1}`, evidence: index < (row.acceptanceCount - (row.evidenceInsufficientCount ?? 0)) ? `evidence-${index + 1}` : undefined,
    state: index < (row.acceptanceCount - (row.evidenceInsufficientCount ?? 0)) ? 'evidence_present' : 'insufficient',
  }))
  return {
    task: row, acceptance: acc, acceptanceHistory: [], reportMaterials: [], timeline: [], sessions: [],
    dispatches: [], boardEdits: [], capabilities: null, dispatch: null, rev: 1,
    ...(row.conclusionTags === undefined ? {} : {
      reportSummary: { text: '本轮报告摘要原文', at: now, round: 1, conclusionTags: row.conclusionTags },
    }),
  }
}
async function resolveDetail(index) {
  const request = detailRequests[index]
  if (request === undefined) throw new Error(`missing detail request #${index}`)
  await act(async () => { request.resolve({ ok: true, status: 200, data: makeDetail(request.taskId) }) })
  await flush()
}

await render()

// 1) 渲染：review 卡 = 角标 + ≤5 个关键词全部直列；非 review 不渲染
const reviewIds = ['t-five', 't-six', 't-long', 't-legacy', 't-gap', 't-partial']
check('v0.5.30 6 张非待报 review 卡都在 body 指标带渲染证据徽章', reviewIds.every(id => cardOf(id)?.querySelector('.dshc-card-metrics .dshc-concl-verdict') !== null), `badges=${qa('.dshc-concl-verdict').length}`)
check('非 review 卡（running / done）不渲染结论徽章与关键词', qa('.dshc-concl-verdict').length === 6 && cardOf('t-running')?.querySelector('.dshc-concl-kw') == null && cardOf('t-done')?.querySelector('.dshc-concl-kw') == null)
check('待报卡：不再渲染「待整理」角标，只保留既有「待报」徽标（无关键词块）', verdictOf('t-pending') === null && cardOf('t-pending')?.querySelector('.dshc-board-badge[data-tone="report"]') !== null && !textOf(cardOf('t-pending')).includes('待整理') && cardOf('t-pending')?.querySelector('.dshc-concl-kw') === null)
check('5 词卡：5 个关键词全部直列、顺序一致', JSON.stringify(chipsOf('t-five').map(n => textOf(n.querySelector('.dshc-concl-kw-text')))) === JSON.stringify(FIVE_TAGS.map(t => t.text)), JSON.stringify(chipsOf('t-five').map(n => textOf(n.querySelector('.dshc-concl-kw-text')))))
check('5 词卡：每个关键词带 data-tone，与词表一致', chipsOf('t-five').every((node, i) => node.dataset.tone === FIVE_TAGS[i].tone))
// 第 10 轮：圆点 → 按 tone 的 ICON（positive=check / neutral=info / warn=alert / risk=cross）。
const TONE_ICONS = {
  positive: { icon: 'check', needle: 'M2.2 6.4' },
  neutral: { icon: 'info', needle: '<circle' },
  warn: { icon: 'alert', needle: 'M6 1.8' },
  risk: { icon: 'cross', needle: 'M4.3 4.3' },
}
const toneSamples = {
  positive: { chip: chipsOf('t-five')[0], text: 'v0.4.18 已发布' },
  neutral: { chip: chipsOf('t-partial')[1], text: '仅影响桌面端' },
  warn: { chip: chipsOf('t-five')[2], text: '待手动重启' },
  risk: { chip: chipsOf('t-gap')[0], text: '美东未上架' },
}
for (const [tone, expected] of Object.entries(TONE_ICONS)) {
  const sample = toneSamples[tone]
  const chip = sample.chip
  const icon = chip?.querySelector('.dshc-concl-kw-icon')
  check(`tone=${tone}：chip 前是 ${expected.icon} ICON（内联 SVG，data-tone 相符）`, chip?.dataset.tone === tone && icon?.tagName.toLowerCase() === 'svg' && icon?.dataset.tone === tone && icon?.dataset.icon === expected.icon && icon?.getAttribute('viewBox') === '0 0 12 12' && icon?.getAttribute('fill') === 'none' && icon?.getAttribute('stroke') === 'currentColor' && icon?.getAttribute('stroke-width') === '1.4', JSON.stringify({ tone: chip?.dataset.tone, icon: icon?.dataset.icon, viewBox: icon?.getAttribute('viewBox') }))
  check(`tone=${tone}：ICON 形状是 ${expected.icon} 的路径（非通用圆点）`, icon?.innerHTML.includes(expected.needle) === true, icon?.innerHTML)
  check(`tone=${tone}：ICON 装饰性（aria-hidden + focusable=false）并居中/随 tone 着色`, icon?.getAttribute('aria-hidden') === 'true' && icon?.getAttribute('focusable') === 'false' && STYLES.includes(".dshc-concl-kw-icon { flex: none; width: 9px; height: 9px; margin: 2.5px 3px 0 -4px; color: var(--dshc-concl-tone); }"))
  check(`tone=${tone}：chip aria-label 仍含关键词与 tone 文案`, chip?.getAttribute('aria-label') === t('board.conclusion.tagAria', { text: sample.text, tone: t(`board.conclusion.tone.${tone}`) }), chip?.getAttribute('aria-label'))
}
const allChips = qa('.dshc-concl-kw-chip')
check('全部关键词 chip：每个恰有 1 个 tone ICON，无圆点元素残留', allChips.length > 0 && allChips.every(node => node.querySelectorAll('svg.dshc-concl-kw-icon').length === 1 && node.querySelector('.dshc-concl-kw-dot') === null) && q('.dshc-concl-kw-dot') === null)
check('旧 dshc-concl-kw-dot 样式已移除（无圆点残留）', !STYLES.includes('dshc-concl-kw-dot') && !STYLES.includes('border-radius: 50%; background: var(--dshc-concl-tone)'))
check('旧记录无 conclusionTags：无 chip、无 icon、不占位', cardOf('t-legacy')?.querySelector('.dshc-concl-kw-icon') === null && cardOf('t-legacy')?.querySelector('.dshc-concl-kw') === null)
check('关于 chip 换行规则：仍 flex-wrap + 可换行（word-break 规则不退化），icon 随 tone 色且可缩到紧凑窄卡尺寸', STYLES.includes('.dshc-concl-kw { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 4px 5px; min-width: 0; }') && STYLES.includes('white-space: normal; overflow-wrap: anywhere;') && STYLES.includes('  .dshc-concl-kw-icon { width: 8.5px; height: 8.5px; margin: 2px 3px 0 -3.5px; }') && STYLES.includes('  .dshc-concl-kw-icon { width: 8.5px; height: 8.5px; margin: 2px 3px 0 -4px; }'))
check('第 11 轮 + v0.5.18 紧凑：icon gap 3px（窄卡同步），chip padding/字号收紧', STYLES.includes(".dshc-concl-kw-icon { flex: none; width: 9px; height: 9px; margin: 2.5px 3px 0 -4px; color: var(--dshc-concl-tone); }") && STYLES.includes('margin: 0; padding: 1px 4px 1px 7px; border: 0; border-radius: 5px;') && STYLES.includes('  .dshc-concl-kw-chip { font-size: 9.5px; line-height: 13px; padding: 1px 4px 1px 7px; }') && STYLES.includes('  .dshc-concl-kw-chip { font-size: 9.5px; line-height: 13px; padding: 1px 3px 1px 6px; }'))
check('第 11 轮：positive 文字用 tone 绿（34% 轻染）；neutral 仍中性、warn 24%/risk 34% 不变', STYLES.includes(".dshc-concl-kw-chip[data-tone='positive'] .dshc-concl-kw-text { color: color-mix(in srgb, var(--dshc-concl-tone) 34%, var(--dsw-alias-label-primary)); }") && STYLES.includes(".dshc-concl-kw-chip[data-tone='risk'] .dshc-concl-kw-text { color: color-mix(in srgb, var(--dshc-concl-tone) 34%, var(--dsw-alias-label-primary)); }") && STYLES.includes(".dshc-concl-kw-chip[data-tone='warn'] .dshc-concl-kw-text { color: color-mix(in srgb, var(--dshc-concl-tone) 24%, var(--dsw-alias-label-primary)); }") && !STYLES.includes("data-tone='neutral'] .dshc-concl-kw-text") && STYLES.includes('color: var(--dsw-alias-label-secondary);'))
check('6 个输入只渲染前 5 个（客户端 slice 防御）', chipsOf('t-six').length === 5 && !textOf(cardOf('t-six')).includes('六'), `count=${chipsOf('t-six').length}`)
check('长词完整保留（不省略/不丢字）', chipsOf('t-long').length === 5 && textOf(chipsOf('t-long')[1]).includes('desktop 安装返回 restart-required'))
check('结论关键词区域没有任何 +N / 收起 / 展开更多 文本节点', qa('.dshc-board-card *').filter(el => el.children.length === 0 && /^\+\d+$/.test(textOf(el))).length === 0 && qa('.dshc-board-card').every(card => !textOf(card.querySelector('.dshc-concl-kw')).includes('收起') && !textOf(card.querySelector('.dshc-concl-kw')).includes('展开更多')))
check('旧记录没有 conclusionTags → 不渲染关键词块，也不渲染占位文字', cardOf('t-legacy')?.querySelector('.dshc-concl-kw') == null && !textOf(cardOf('t-legacy')).includes('暂无结论标签'))
check('旧记录仍有角标「4/4」，关键词只属于旧记录缺省（不显示）', verdictOf('t-legacy')?.dataset.tone === 'positive' && textOf(verdictOf('t-legacy')) === '4/4', textOf(verdictOf('t-legacy')))

// 2) verdict 语义与色调（按优先级）
check('证据齐 → 正向角标「5/5」', verdictOf('t-five')?.dataset.tone === 'positive' && textOf(verdictOf('t-five')) === '5/5', textOf(verdictOf('t-five')))
check('缺证据优先于 partial → risk 角标「缺 1 项」', verdictOf('t-gap')?.dataset.tone === 'risk' && textOf(verdictOf('t-gap')) === '缺 1 项', textOf(verdictOf('t-gap')))
check('partial（证据齐）→ warn 角标「部分交付」', verdictOf('t-partial')?.dataset.tone === 'warn' && textOf(verdictOf('t-partial')) === '部分交付', textOf(verdictOf('t-partial')))

// 3) 版式：关键词块在卡片主体里、发丝分割线之前（DOM 顺序 + 位置）
const ordered = [['t-five'], ['t-long']]
for (const [id] of ordered) {
  const card = cardOf(id)
  const kw = card?.querySelector('.dshc-concl-kw')
  const foot = card?.querySelector('.dshc-board-card-foot')
  const identity = card?.querySelector('.dshc-board-card-identity')
  const followsIdentity = kw !== null && kw !== undefined && identity !== null && identity !== undefined
    && (identity.compareDocumentPosition(kw) & window.Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    && (kw.compareDocumentPosition(identity) & window.Node.DOCUMENT_POSITION_PRECEDING) !== 0
  const beforeFoot = kw !== null && kw !== undefined && foot !== null && foot !== undefined
    && (kw.compareDocumentPosition(foot) & window.Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    && (foot.compareDocumentPosition(kw) & window.Node.DOCUMENT_POSITION_PRECEDING) !== 0
  check(`关键词 ${id}：在身份区之后`, followsIdentity === true)
  check(`关键词 ${id}：在 .dshc-board-card-foot（发丝分割线）之前`, beforeFoot === true)
  check(`关键词 ${id}：位于 .dshc-review-panel 内（有轮次时同组件）`, kw?.parentElement?.classList.contains('dshc-review-panel') === true && (card?.querySelector('.dshc-round-well') === null || kw?.parentElement?.querySelector('.dshc-round-well') !== null), `parent=${kw?.parentElement?.className ?? 'none'}`)
  check(`关键词 ${id}：不在 footer 内（未被分隔线隔到脚标侧）`, foot?.contains(kw) === false && card?.contains(kw) === true)
}
const footRule = STYLES.slice(STYLES.indexOf('.dshc-board-card-foot {'), STYLES.indexOf('}', STYLES.indexOf('.dshc-board-card-foot {')))
const kwRuleAt = STYLES.indexOf('.dshc-concl-kw {')
const kwRule = STYLES.slice(kwRuleAt, STYLES.indexOf('}', kwRuleAt))
check('CSS：footer 保留 border-top（发丝分割线）；关键词块不画 border-top', footRule.includes('border-top:') && !kwRule.includes('border-top'), `${footRule.includes('border-top:')} / ${kwRule.includes('border-top')}`)

// ------------------------------------------------------------ 第 12 轮：待验收卡关键词区外围框
const boxedKw = qa('.dshc-concl-kw--board')
const panelRuleAt = STYLES.indexOf('.dshc-review-panel {')
const panelRule = panelRuleAt >= 0 ? STYLES.slice(panelRuleAt, STYLES.indexOf('}', panelRuleAt)) : ''
const innerKwRuleAt = STYLES.indexOf('.dshc-review-panel > .dshc-concl-kw--board {')
const innerKwRule = innerKwRuleAt >= 0 ? STYLES.slice(innerKwRuleAt, STYLES.indexOf('}', innerKwRuleAt)) : ''
check('v0.5.28：非空 review 关键词块仍在原 role=group 容器内（共 5 卡）', boxedKw.length === 5 && boxedKw.length === qa('.dshc-concl-kw').length && boxedKw.every(node => node.classList.contains('dshc-concl-kw') && node.getAttribute('role') === 'group' && String(node.getAttribute('aria-label')).includes('结论关键词') && node.querySelectorAll('.dshc-concl-kw-chip').length > 0), `boxes=${boxedKw.length} kws=${qa('.dshc-concl-kw').length}`)
check('v0.5.28：轮次与关键词共用一个 review-panel 外框（8px well / 1px 描边 / 3% 浅底）', panelRule.includes('border-radius: 8px;') && panelRule.includes('border: 1px solid color-mix(in srgb, var(--dsw-alias-label-primary) 10%, var(--dsw-alias-border-l1));') && panelRule.includes('background: color-mix(in srgb, var(--dsw-alias-label-primary) 3%, var(--dsw-alias-bg-layer-1));') && boxedKw.every(node => {
  const panel = node.closest('.dshc-review-panel')
  const round = node.closest('.dshc-board-card')?.querySelector('.dshc-round-well')
  return panel !== null && (round === null || panel.contains(round))
}), panelRule.slice(0, 300))
check('第 12 轮：基础 .dshc-concl-kw 仍是纯 flex-wrap（无 border/background），外框只加在 --board 上', kwRule.includes('display: flex; flex-wrap: wrap;') && !kwRule.includes('border') && !kwRule.includes('background'))
check('第 3 轮：关键词区不再有「结论关键词 / N 个」微标题与 list 包装，chips 直接在外围框内', boxedKw.every(node => {
  const removed = node.querySelector('.dshc-concl-kw-head, .dshc-concl-kw-title, .dshc-concl-kw-count, .dshc-concl-kw-list')
  const direct = node.querySelectorAll(':scope > .dshc-concl-kw-chip').length
  return removed === null && direct === node.querySelectorAll('.dshc-concl-kw-chip').length && direct > 0 && !textOf(node).includes('结论关键词')
}) && !STYLES.includes('dshc-concl-kw-head') && !STYLES.includes('dshc-concl-kw-list'))
const chipRuleAt = STYLES.indexOf('.dshc-concl-kw-chip {')
const chipRule = chipRuleAt >= 0 ? STYLES.slice(chipRuleAt, STYLES.indexOf('}', chipRuleAt)) : ''
check('统一后：chip 无内描边（无 box-shadow），只留 4.5% 淡底 + tone ICON', !chipRule.includes('box-shadow') && chipRule.includes('background: color-mix(in srgb, var(--dsw-alias-label-primary) 4.5%, transparent);'))
check('v0.5.28：关键词区不再自己带边框/底色（外框只由 review-panel 提供）', innerKwRule.includes('border: 0;') && innerKwRule.includes('background: transparent;') && innerKwRule.includes('padding: 0;'), innerKwRule.slice(0, 300))
check('v0.5.28：review-panel 在 footer 之前，且不含能力计数', boxedKw.every(node => {
  const panel = node.closest('.dshc-review-panel')
  const foot = node.closest('.dshc-board-card')?.querySelector('.dshc-board-card-foot')
  return panel !== null && foot !== null && panel.compareDocumentPosition(foot) !== 0 && (panel.compareDocumentPosition(foot) & window.Node.DOCUMENT_POSITION_FOLLOWING) !== 0 && (panel.querySelector('.dshc-board-card-cap') === null)
}), JSON.stringify(boxedKw.map(n => n.closest('.dshc-review-panel')?.className)))
check('第 12 轮：旧记录/待报/非 review 无关键词时不渲染空框（无 --board empty frame）', cardOf('t-legacy')?.querySelector('.dshc-concl-kw, .dshc-concl-kw--board') == null && cardOf('t-pending')?.querySelector('.dshc-concl-kw, .dshc-concl-kw--board') == null && cardOf('t-running')?.querySelector('.dshc-concl-kw--board') == null && qa('.dshc-concl-kw--empty').length === 0)

// 4) 第 6 轮：关键词与角标 verdict 都不再有 hover/focus tooltip（共享 .dshc-concl-tip 已删除）
await hover(chipsOf('t-five')[0])
check('hover 关键词 → 不出现 tooltip（无 .dshc-concl-tip）', q('.dshc-concl-tip') === null)
check('关键词 chip 无 title / data-tip，aria-label 不含 tone 含义或点击提示', chipsOf('t-five').every(node => !node.hasAttribute('title') && !node.hasAttribute('data-tip') && !String(node.getAttribute('aria-label') || '').includes('点击查看') && !String(node.getAttribute('aria-label') || '').includes('事实、范围')))
await unhover(chipsOf('t-five')[0])
await act(async () => { chipsOf('t-five')[0].focus() })
await flush()
check('键盘 focus 关键词 → 不出现 tooltip，且焦点仍在该 chip 上', q('.dshc-concl-tip') === null && document.activeElement === chipsOf('t-five')[0])
await act(async () => { chipsOf('t-five')[0].blur() })
await flush()
check('blur 后无残留 tooltip', q('.dshc-concl-tip') === null)

await hover(verdictOf('t-five'))
check('hover 角标 → 也不出现 tooltip（无 .dshc-concl-tip）', q('.dshc-concl-tip') === null)
check('角标 verdict 无 title / data-tip / aria-describedby（无悬停提示残留）', reviewIds.every(id => { const n = verdictOf(id); return n !== null && !n.hasAttribute('title') && !n.hasAttribute('data-tip') && !n.hasAttribute('aria-describedby') }))
await unhover(verdictOf('t-five'))
await act(async () => { verdictOf('t-five').focus() })
await flush()
check('键盘 focus 角标 → 不出现 tooltip，且焦点仍在角标上', q('.dshc-concl-tip') === null && document.activeElement === verdictOf('t-five'))
check('角标 aria-label 简洁：验收结论：证据 5/5；不含旧 tip 文案', verdictOf('t-five').getAttribute('aria-label') === '验收结论：证据 5/5' && !String(verdictOf('t-five').getAttribute('aria-label')).includes('不等于已验收'))
check('其它 verdict aria-label 简洁：缺 1 项 / 部分交付', verdictOf('t-gap').getAttribute('aria-label') === '验收结论：1 项缺证据' && verdictOf('t-partial').getAttribute('aria-label') === '验收结论：部分交付', `${verdictOf('t-gap').getAttribute('aria-label')} | ${verdictOf('t-partial').getAttribute('aria-label')}`)
await act(async () => { verdictOf('t-five').blur() })
await flush()
check('blur 角标后无残留 tooltip', q('.dshc-concl-tip') === null)
check('CSS 不再包含 .dshc-concl-tip 共享提示样式', !STYLES.includes('.dshc-concl-tip'))
check('页面无旧 tip 文案残留（不等于已验收 / state=evidence_present）', !textOf(document.body).includes('不等于已验收') && !textOf(document.body).includes('state=evidence_present'))
check('关键词仍是原生 button 且保留 :focus-visible 可见样式（Enter/Space 原生触发 click）', chipsOf('t-five').every(node => node.tagName === 'BUTTON' && node.getAttribute('type') === 'button' && !node.disabled) && STYLES.includes('.dshc-concl-kw-chip:focus-visible {'))

// 5) 点关键词 → 详情 + 高亮该词；详情展示 5 个标签
check('关键词是原生 button（可 Tab 聚焦 / 键盘触发）', chipsOf('t-five').every(node => node.tagName === 'BUTTON' && node.getAttribute('type') === 'button'))
await click(chipsOf('t-five')[1])
check('点关键词 → 发起详情请求（不打开别的任务）', detailRequests.length === 1 && detailRequests[0]?.taskId === 't-five')
await resolveDetail(0)
const modal = q('.dshc-dm')
check('详情打开并展示当前轮结论关键词（5 个）', modal !== null && modal.querySelectorAll('.dshc-concl-kw--detail .dshc-concl-kw-chip').length === 5, `count=${modal?.querySelectorAll('.dshc-concl-kw--detail .dshc-concl-kw-chip').length}`)
const modalChips = [...(modal?.querySelectorAll('.dshc-concl-kw--detail .dshc-concl-kw-chip') ?? [])]
check('详情（TaskModal）同一关键词也用 tone ICON、无圆点', modalChips.length === 5 && modalChips.every((node, i) => node.dataset.tone === FIVE_TAGS[i].tone && node.querySelectorAll('svg.dshc-concl-kw-icon').length === 1 && node.querySelector('svg.dshc-concl-kw-icon')?.dataset.tone === FIVE_TAGS[i].tone && node.querySelector('.dshc-concl-kw-dot') === null) && modal.querySelector('.dshc-concl-kw-dot') === null, JSON.stringify(modalChips.map(node => [node.dataset.tone, node.querySelector('svg.dshc-concl-kw-icon')?.dataset.icon])))
check('第 12 轮：TaskModal 详情的结论关键词不加 --board 外框（仅看板卡加框）', modal?.querySelector('.dshc-concl-kw--detail') !== null && modal?.querySelector('.dshc-concl-kw--board') === null)
check('详情 ICON 同样 aria-hidden（详情 chip 的 aria-label 仍可读）', modalChips.every(node => node.querySelector('svg.dshc-concl-kw-icon')?.getAttribute('aria-hidden') === 'true' && String(node.getAttribute('aria-label')).includes('结论关键词')) && modalChips.every(node => node.tagName === 'SPAN' && !node.hasAttribute('tabindex')))
const highlighted = modal?.querySelector('.dshc-concl-kw--detail .dshc-concl-kw-chip[data-highlight="true"]')
check('从关键词进入：详情里该词被高亮', highlighted !== null && textOf(highlighted.querySelector('.dshc-concl-kw-text')) === '已装 desktop', textOf(highlighted))
check('详情结论区标题 / 计数文案存在（无 key 直出）', textOf(modal).includes('结论关键词') && textOf(modal).includes('5 个 · 来自本轮报告') && !textOf(modal).includes('board.conclusion.'))
await keyEscape()
check('Esc 关闭详情', q('.dshc-dm') === null)

// 6) 点角标 → 详情（不高亮）；无标签旧记录详情不显示占位
await click(verdictOf('t-five'))
check('点角标 → 同样打开详情请求', detailRequests.length === 2 && detailRequests[1]?.taskId === 't-five')
await resolveDetail(1)
check('从角标进入：详情标签不高亮', q('.dshc-dm')?.querySelector('.dshc-concl-kw-chip[data-highlight="true"]') === null)
await keyEscape()
await click(cardOf('t-legacy'))
check('点旧记录卡 → 详情请求', detailRequests.length === 3 && detailRequests[2]?.taskId === 't-legacy')
await resolveDetail(2)
check('无结论标签旧记录的详情：不渲染结论关键词区与占位（只有缺省）', q('.dshc-dm')?.querySelector('.dshc-concl-kw') === null && !textOf(q('.dshc-dm')).includes('结论关键词'))
check('旧记录详情同样无 ICON/圆点/占位', q('.dshc-dm')?.querySelector('.dshc-concl-kw-icon') === null && q('.dshc-dm')?.querySelector('.dshc-concl-kw-dot') === null && q('.dshc-dm')?.querySelector('.dshc-concl-kw') === null)
await keyEscape()

// 7) 卡片点击/其他交互不受影响；verdicted 关键词不冒泡成“整卡点击”重复请求
await click(chipsOf('t-five')[0])
check('点关键词只发一次详情请求（stopPropagation 生效）', detailRequests.length === 4)
await resolveDetail(3)
await keyEscape()

// ------------------------------------------------------------ 全列统一：顶行工作区 + 两行属性网格（此 fixture 含 review/running/done）
const allCards = qa('.dshc-board-card')
check('全列统一：每张卡都有顶行（工作区 chip 与角标同行）', allCards.length >= 9 && allCards.every(card => card.querySelector('.dshc-board-card-top .dshc-ws-chip') !== null && card.querySelector('.dshc-board-card-head') !== null))
check('全列统一：每张卡属性网格只有需求 / 会话两行；用 ICON + aria-label，不再有文字标签', allCards.every(card => {
  const rows = [...card.querySelectorAll('.dshc-board-card-identity-row')]
  const reqIcon = rows[0]?.querySelector('.dshc-board-card-identity-icon[data-icon="requirement"]')
  const sessIcon = rows[1]?.querySelector('.dshc-board-card-identity-icon[data-icon="session"]')
  return rows.length === 2 && rows[0].dataset.kind === 'requirement' && rows[1].dataset.kind === 'session'
    && reqIcon?.getAttribute('role') === 'img' && reqIcon?.getAttribute('aria-label') === '需求'
    && sessIcon?.getAttribute('role') === 'img' && sessIcon?.getAttribute('aria-label') === '会话'
    && rows[0].querySelector('.dshc-board-card-identity-label') === null
    && rows[1].querySelector('.dshc-board-card-identity-label') === null
    && card.querySelector('.dshc-board-card-identity-row[data-kind="workspace"]') === null
}))
check('工作区 chip 仍是颜色底 + 文件夹 icon + 文本（不是中性点）', allCards.every(card => {
  const chip = card.querySelector('.dshc-board-card-top .dshc-ws-chip')
  const icon = chip?.querySelector('.dshc-board-card-identity-icon[data-icon="workspace"]')
  return chip !== null && chip.dataset.tone !== undefined && chip.dataset.tone !== 'unknown' && icon !== null && textOf(chip).length > 0
}) && STYLES.includes('background: var(--dshc-ws-bg, var(--dsw-alias-bg-layer-2));') && STYLES.includes('color: var(--dshc-ws-fg, var(--dsw-alias-label-secondary));'))
check('v0.5.30 review verdict 在标题下指标带，不在顶行 flags / head / 评审面板', (() => {
  const card = cardOf('t-five')
  const metrics = card?.querySelector('.dshc-card-metrics')
  const verdict = metrics?.querySelector('.dshc-concl-verdict')
  return verdict !== undefined && verdict !== null
    && card?.querySelector('.dshc-board-card-top .dshc-concl-verdict') === null
    && card?.querySelector('.dshc-board-card-head .dshc-concl-verdict') === null
    && card?.querySelector('.dshc-review-panel .dshc-concl-verdict') === null
})())
check('非 review 不渲染 verdict；既有 running/done 仍保持自己的无角标结构', cardOf('t-running')?.querySelector('.dshc-concl-verdict') === null && cardOf('t-done')?.querySelector('.dshc-concl-verdict') === null)

// summary
const failed = checks.filter(item => !item.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
if (failed.length > 0) console.log('FAILED:', failed.map(item => item.id).join(' | '))
await act(async () => { root.unmount() })
dom.window.close()
process.exit(failed.length === 0 ? 0 : 1)
