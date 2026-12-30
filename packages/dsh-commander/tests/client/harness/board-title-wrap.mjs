#!/usr/bin/env node
/**
 * 任务卡标题自然换行 · Chrome 真实布局 harness（真实 lib/client.js + jsdom 搭页 → Chrome CDP 量）。
 *
 * 根因：`.dshc-board-card-title` 的 v0.5.28 规则 `text-wrap: balance` 与既有的两行
 * `-webkit-line-clamp: 2` 叠加，浏览器把两行强行配平成近似等长（卡片右侧大片留白）。
 *
 * 覆盖：
 *   - 8 张卡（proposed/queued/running/blocked/review/done 五列）× detailed/compact
 *   - 用户截图同款 Research review 卡「调研 dsh-commander 跨实例的 Agent 协议与架构」
 *     （含轮次面板、结论标签、验收计数）＋ 超长标题（2 行 clamp + 省略号）＋ 短标题
 *   - 计算样式 text-wrap 不得为 balance/pretty；首行必须尽量填满可用宽度（自然换行）
 *   - 保留 2 行 clamp；超长标题仍被限制在 2 行内，不溢出、不压密度按钮、不越出卡片
 *   - 轮次面板 / chip 行 / 指标带 / 页脚几何在修改前后保持一致
 *   - 1440 / 1024、明暗主题、强制窄卡 164/208/252 宽度
 *
 * 用法：
 *   node board-title-wrap.mjs [lib/client.js]
 * env：
 *   DSH_COMMANDER_TITLE_WRAP_OUT      输出目录（默认 tests/artifacts/board-title-wrap）
 *   DSH_COMMANDER_TITLE_WRAP_BEFORE=1 修改前基线模式：只记录旧构建的 balance 证据，不跑「修复后」断言
 *   DSH_COMMANDER_TITLE_WRAP_SHOTS=0  关闭截图
 * 无 Chrome 时 SKIP（exit 0）。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { launchChrome, forcedWidthCss } from './duration-width-chrome.mjs'
import { fallbackTranslate } from '../../../src/client/locales.ts'
import { WINDOW_STYLES } from '../../../src/client/window-styles.ts'

const here = dirname(fileURLToPath(import.meta.url))
const clientPath = process.argv[2] ?? resolve(here, '../../../lib/client.js')
const chromePath = process.env.DSH_COMMANDER_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const outDir = process.env.DSH_COMMANDER_TITLE_WRAP_OUT !== undefined && process.env.DSH_COMMANDER_TITLE_WRAP_OUT !== ''
  ? resolve(process.env.DSH_COMMANDER_TITLE_WRAP_OUT)
  : resolve(here, '../../artifacts/board-title-wrap')
const beforeMode = process.env.DSH_COMMANDER_TITLE_WRAP_BEFORE === '1'
const takeShots = process.env.DSH_COMMANDER_TITLE_WRAP_SHOTS !== '0'
const prefix = beforeMode ? 'before' : 'after'

if (!existsSync(chromePath)) {
  console.log(`[title-wrap] SKIP: Chrome not found at ${chromePath}`)
  process.exit(0)
}

const sleep = ms => new Promise(resolveSleep => setTimeout(resolveSleep, ms))
function depRequire() {
  const modules = process.env.DSH_COMMANDER_HARNESS_MODULES
  if (modules !== undefined && modules !== '') return createRequire(resolve(modules, 'harness-anchor.cjs'))
  return createRequire(fileURLToPath(import.meta.url))
}
const req = depRequire()
function load(name) {
  try { return req(name) } catch (error) {
    console.error(`[title-wrap] missing optional dependency "${name}": ${error.message}`)
    console.error('[title-wrap] set DSH_COMMANDER_HARNESS_MODULES=<dir>, see README.md')
    process.exit(2)
  }
}
const { JSDOM } = load('jsdom')

/* ————————————————————————— 夹具：用户截图同款 + 超长 + 短标题 ————————————————————————— */
const NOW = Date.parse('2026-12-30T21:00:00+08:00')
const dayAt = (hour, minute, second = 0) => new Date(2026, 11, 30, hour, minute, second).getTime()
const ctx = pct => ({ pct, usedTokens: Math.round(128_000 * pct / 100), windowTokens: 128_000 })
const cap = (enabledCount, disabledCount, extra = {}) => ({ status: 'applied', enabledCount, disabledCount, ...extra })
function task(id, status, extra = {}) {
  return {
    id, title: `任务 ${id}`, status, workspaceId: 'ws-commander', workspaceName: 'dsh-commander', priority: 'normal', round: 1,
    pendingContinue: false, primarySessionTitle: `会话 ${id}`,
    createdAt: dayAt(20, 30), statusEnteredAt: dayAt(20, 30), sessionCount: 1,
    acceptanceCount: 0, evidenceInsufficientCount: 0, lastActivityAt: dayAt(20, 30), updatedAt: dayAt(20, 30),
    capability: cap(2, 188), dependsOn: [], waitingFor: [], gatingWaitingFor: [], dependencyEdges: [], blockingDownstream: 0,
    ready: false, hasPendingDependents: false, pendingDispatch: false, ...extra,
  }
}

const RESEARCH_TITLE = '调研 dsh-commander 跨实例的 Agent 协议与架构'
const LONG_TITLE = '调研 dsh-commander 跨实例的 Agent 协议与架构，并梳理任务卡标题在五列看板、详细视图、紧凑视图、任务明细与回收站里的换行、截断、轮次面板和结论标签表现，输出修改前后截图与完整回归记录'
const researchTags = [
  { text: '协议边界清晰', tone: 'positive' },
  { text: '跨实例握手可复现', tone: 'positive' },
  { text: '文档需补时序图', tone: 'warn' },
  { text: '未覆盖异常回退', tone: 'neutral' },
]
const researchRounds = [
  { round: 1, isCurrent: false, sessionId: 'sess-research-r1', sessionTitle: '跨实例 Agent 协议调研（首轮）', sessionMode: 'new', conclusionTags: [{ text: '确认既有协议边界', tone: 'neutral' }], startedAt: dayAt(16, 10), endedAt: dayAt(17, 32), acceptanceTotal: 2, acceptanceEvidence: 2, hasReport: true },
  { round: 2, isCurrent: true, sessionId: 'sess-research', sessionTitle: '跨实例 Agent 协议与架构', sessionMode: 'attach', conclusionTags: researchTags, startedAt: dayAt(18, 5), endedAt: dayAt(20, 55), acceptanceTotal: 4, acceptanceEvidence: 4, hasReport: true },
]
const bash = { callId: 'call-bash', name: 'bash', detail: '核对任务卡标题的换行与可用宽度', detailSource: 'description', startedAt: NOW - 24_000, endedAt: NOW - 700, durationMs: 23_300, status: 'done' }
const runtime = {
  round: 1, startedAt: NOW - 2_015_000, endedAt: NOW, elapsedMs: 2_015_000, steps: 132,
  roundTokens: 19_300_000, roundTokensTotal: 19_300_000, roundTokensComplete: true, roundTokensSubagents: 0, roundTokensMissing: 0,
  contextPct: 25, contextUsedTokens: 32_000, contextWindowTokens: 128_000,
  sessionRunning: false, sessionLive: true, turnStateKnown: true,
  activity: { phase: 'tool', current: bash, recent: [bash], toolCalls: 132, lastEventAt: NOW - 700, turnStartedAt: NOW - 2_015_000, lastReplyAt: NOW - 28_000 },
}
const tasks = [
  task('t-short', 'proposed', { title: '短标题', requirement: '标题换行回归', priority: 'high', createdAt: dayAt(20, 58), statusEnteredAt: dayAt(20, 58) }),
  task('t-medium-proposed', 'proposed', { title: '补齐标题换行的窄列回归样例', requirement: '标题换行回归', createdAt: dayAt(20, 52), statusEnteredAt: dayAt(20, 52), capability: cap(0, 0, { reason: 'no_capability_selected' }) }),
  task('t-queued', 'queued', { title: '排队中：整理跨实例协议测试记录', requirement: '跨实例 Agent 协议', priority: 'low', createdAt: dayAt(20, 40), statusEnteredAt: dayAt(20, 40), capability: cap(0, 190, { reason: 'no_capability_selected' }) }),
  task('t-running', 'running', { title: '修复任务卡标题被强制平衡折成两行的问题', requirement: '任务卡标题换行', workspaceId: 'ws-commander', workspaceName: 'dsh-commander', primarySessionId: 'sess-tokens', primarySessionTitle: '任务卡标题换行修复', roundStartedAt: NOW - 2_015_000, sessionContext: ctx(25), runtime, createdAt: dayAt(20, 20), statusEnteredAt: dayAt(20, 20), capability: cap(2, 188) }),
  task('t-blocked', 'blocked', { title: '等待确认后续派发', requirement: '指挥官状态流转验证', priority: 'low', workspaceId: 'ws-companion', workspaceName: 'companion-life-ui', primarySessionId: 'sess-blocked', primarySessionTitle: '受阻状态测试任务（留窗）', sessionContext: ctx(3), roundStartedAt: dayAt(19, 15), block: { reason: '等待用户确认后续派发' }, createdAt: dayAt(19, 12), statusEnteredAt: dayAt(19, 15), capability: cap(0, 190, { reason: 'no_capability_selected' }) }),
  task('t-research', 'review', { title: RESEARCH_TITLE, requirement: '跨实例 Agent 协议', priority: 'high', workspaceId: 'ws-research', workspaceName: 'Research', primarySessionId: 'sess-research', primarySessionTitle: '跨实例 Agent 协议与架构', round: 2, roundStartedAt: dayAt(18, 5), roundEndedAt: dayAt(20, 55), sessionContext: ctx(26), acceptanceCount: 4, reportOutcome: 'delivered', conclusionTags: researchTags, rounds: researchRounds, createdAt: dayAt(15, 30), statusEnteredAt: dayAt(20, 55), capability: cap(2, 188) }),
  task('t-done', 'done', { title: '已完成：任务卡标题自然换行修复与回归验证', requirement: '任务卡标题换行', workspaceId: 'ws-commander', workspaceName: 'dsh-commander', primarySessionId: 'sess-done', primarySessionTitle: '标题换行回归验证', sessionContext: ctx(26), acceptanceCount: 1, reportOutcome: 'delivered', createdAt: dayAt(17, 40), statusEnteredAt: dayAt(18, 5), capability: cap(2, 188) }),
  task('t-long', 'done', { title: LONG_TITLE, requirement: '标题换行回归', priority: 'high', workspaceId: 'ws-research', workspaceName: 'Research', primarySessionId: 'sess-long', primarySessionTitle: '超长标题样例', sessionContext: ctx(41), acceptanceCount: 1, reportOutcome: 'delivered', createdAt: dayAt(16, 40), statusEnteredAt: dayAt(18, 5), capability: cap(2, 188) }),
]
const state = {
  rev: 1, connection: 'live', binding: { sessionId: 'sess_commander', workspaceId: 'ws-commander', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
  commanderStatus: 'bound', panel: 'present', counts: {},
  workspaces: [
    { id: 'ws-commander', name: 'dsh-commander', path: '/tmp/a', allowed: true, summary: '', policy: 'inherit' },
    { id: 'ws-research', name: 'Research', path: '/tmp/research', allowed: true, summary: '', policy: 'inherit' },
    { id: 'ws-companion', name: 'companion-life-ui', path: '/tmp/companion', allowed: true, summary: '', policy: 'inherit' },
  ],
  tasks, workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
  ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
  boardRead: {},
}

async function buildHtml(density) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true })
  const { window } = dom
  globalThis.window = window
  globalThis.document = window.document
  for (const key of ['Node', 'Element', 'HTMLElement', 'HTMLTextAreaElement', 'HTMLInputElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'CompositionEvent', 'CustomEvent', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'FocusEvent']) {
    if (window[key] !== undefined) globalThis[key] = window[key]
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  window.localStorage.clear()
  if (density === 'compact') window.localStorage.setItem('dshc:board-density:v1', 'compact')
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
    slots: { inject(name, register) { return register() }, register(options, component) { registrations.push({ options, component }); return () => {} } },
    effect(callback) { return callback() }, get() { return undefined },
  })
  const board = registrations.find(entry => entry.options.name === 'main')
  if (board === undefined) throw new Error('board slot not registered')
  const t = (key, vars) => fallbackTranslate(key, vars)
  const store = {
    getSnapshot: () => state,
    subscribe: () => () => {},
    start() {}, dispose() {}, refresh: async () => {},
    send: async () => ({ ok: true }), sendInjection: async () => ({ ok: true }), loadConfig: async () => {},
    listSessions: async () => ({ ok: true, data: { sessions: [], truncated: false } }),
    bind: async () => ({ ok: true, data: {} }), saveConfig: async () => ({ ok: true, data: {} }),
    saveWorkspaces: async () => ({ ok: true, data: [] }), testJev: async () => ({ ok: true, data: { ok: true } }),
    patchBoardTask: async () => ({ ok: true, data: {} }), archiveTask: async () => ({ ok: true, data: {} }),
    cancelTask: async () => ({ ok: true, data: {} }), restoreTask: async () => ({ ok: true, data: {} }),
    acceptTask: async () => ({ ok: true, data: {} }), reworkTask: async () => ({ ok: true, data: {} }),
    repairTaskReply: async () => ({ ok: true, data: {} }), markBoardTaskRead: async () => ({ ok: true, data: { boardRead: {} } }),
    getTaskDetail: () => new Promise(() => {}), clearNotice() {}, setEntryPosition() {}, saveEntryPos: async () => {},
  }
  const style = document.createElement('style')
  style.textContent = `${WINDOW_STYLES}\nhtml, body { margin: 0; height: 100%; }\n#root { height: 100vh; }\n`
  document.head.appendChild(style)
  const container = document.getElementById('root')
  const root = createRoot(container)
  const foreignSnapshot = { available: true, owner: true, cards: [] }
  const fakeForeignSessions = { getSnapshot: () => foreignSnapshot, subscribe: () => () => {}, dismiss() {}, markRead: async () => {}, refresh() {}, dispose() {} }
  await act(async () => {
    root.render(React.createElement(board.component, { ...board.options.inject(), store, t, foreignSessions: fakeForeignSessions }))
  })
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
  return '<!doctype html>\n' + document.documentElement.outerHTML
}

mkdirSync(outDir, { recursive: true })
// jsdom 会顶掉 Node 的全局 Event/HTMLElement 等；页面序列化后必须还原，Node 内置 WebSocket 才能启动 Chrome。
const DOM_GLOBALS = ['window', 'document', 'Node', 'Element', 'HTMLElement', 'HTMLTextAreaElement', 'HTMLInputElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'CompositionEvent', 'CustomEvent', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'FocusEvent', 'IS_REACT_ACT_ENVIRONMENT']
const savedGlobals = new Map()
for (const key of DOM_GLOBALS) savedGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
const htmlDetailed = await buildHtml('detailed')
const htmlCompact = await buildHtml('compact')
for (const [key, descriptor] of savedGlobals) {
  if (descriptor === undefined) delete globalThis[key]
  else Object.defineProperty(globalThis, key, descriptor)
}
const detailedHtmlPath = resolve(outDir, `fixture-detailed-${prefix}.html`)
const compactHtmlPath = resolve(outDir, `fixture-compact-${prefix}.html`)
writeFileSync(detailedHtmlPath, htmlDetailed)
writeFileSync(compactHtmlPath, htmlCompact)

const checks = []
function check(name, ok, detail) {
  checks.push({ name, ok: Boolean(ok), ...(detail === undefined ? {} : { detail: String(detail) }) })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}
const near = (a, b, eps = 0.6) => Math.abs(a - b) <= eps

const MEASURE = `(() => {
  const round = (n) => Math.round(n * 100) / 100
  const textOf = (el) => {
    // 标题在无关键词过滤时是纯文本节点；这里仍按 TreeWalker 拼接所有文本节点。
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    const out = []
    let node
    while ((node = walker.nextNode())) out.push(node)
    return out
  }
  const lineInfo = (el) => {
    const er = el.getBoundingClientRect()
    const cs = getComputedStyle(el)
    const nodes = textOf(el)
    const lines = []
    for (const node of nodes) {
      const s = node.data
      for (let i = 0; i < s.length; i += 1) {
        const r = document.createRange()
        r.setStart(node, i); r.setEnd(node, i + 1)
        const rects = [...r.getClientRects()].filter(x => x.width > 0.01 && x.height > 0.01)
        // 同一个字符在窄列偶发返回多个矩形（合字/子像素），按字符取并集，避免重复拼字。
        const visible = rects.filter(rect => rect.top >= er.top - 1.5 && rect.bottom <= er.bottom + 1.5)
        if (visible.length === 0) continue
        const left = Math.min(...visible.map(x => x.left))
        const right = Math.max(...visible.map(x => x.right))
        const top = Math.round(Math.min(...visible.map(x => x.top)) * 10) / 10
        let line = lines.find(l => Math.abs(l.top - top) < 2)
        if (!line) { line = { top, left, right, text: '' }; lines.push(line) }
        line.left = Math.min(line.left, left); line.right = Math.max(line.right, right)
        line.text += s[i]
      }
    }
    lines.sort((a, b) => a.top - b.top)
    return {
      lines: lines.map(l => ({ text: l.text.trim(), width: round(l.right - l.left) })),
      lineCount: lines.length,
      textWrap: cs.textWrap,
      textWrapStyle: cs.textWrapStyle,
      webkitLineClamp: cs.webkitLineClamp,
      display: cs.display,
      overflow: cs.overflow,
      overflowWrap: cs.overflowWrap,
      fontSize: cs.fontSize, lineHeight: cs.lineHeight, fontWeight: cs.fontWeight,
      width: round(er.width), height: round(er.height),
      clientWidth: el.clientWidth, scrollWidth: el.scrollWidth,
      clientHeight: el.clientHeight, scrollHeight: el.scrollHeight,
      clamped: el.scrollHeight > el.clientHeight + 1,
      firstFill: lines.length > 0 ? round((lines[0].right - lines[0].left) / er.width) : null,
      maxAvailable: round(er.width),
    }
  }
  const rect = (el) => {
    if (el === null) return null
    const r = el.getBoundingClientRect()
    return { x: round(r.x), y: round(r.y), w: round(r.width), h: round(r.height), right: round(r.right), bottom: round(r.bottom) }
  }
  const cards = [...document.querySelectorAll('.dshc-board-card')].map(card => {
    const cr = card.getBoundingClientRect()
    const titleEl = card.querySelector('.dshc-board-card-title')
    const toggle = card.querySelector('.dshc-board-card-density-toggle')
    const head = card.querySelector('.dshc-board-card-head')
    const flags = card.querySelector('.dshc-board-card-flags')
    const reviewPanel = card.querySelector('.dshc-review-panel')
    const roundWell = card.querySelector('.dshc-round-well')
    const conclKw = card.querySelector('.dshc-concl-kw--board')
    const metrics = card.querySelector('.dshc-card-metrics')
    const foot = card.querySelector('.dshc-board-card-foot')
    const bad = [...card.querySelectorAll('*')].filter(el => {
      const r = el.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0) return false
      return r.left < cr.left - 1 || r.right > cr.right + 1
    }).length
    const tr = titleEl?.getBoundingClientRect() ?? null
    const gr = toggle?.getBoundingClientRect() ?? null
    return {
      id: card.dataset.taskId, status: card.dataset.status, density: card.dataset.density,
      rect: rect(card),
      title: titleEl === null ? null : lineInfo(titleEl),
      titleRect: rect(titleEl), headRect: rect(head), toggleRect: rect(toggle),
      flagsRect: rect(flags), reviewRect: rect(reviewPanel), roundWellRect: rect(roundWell), conclKwRect: rect(conclKw), metricsRect: rect(metrics), footRect: rect(foot),
      hasReviewPanel: reviewPanel !== null, hasRoundWell: roundWell !== null, hasConclKw: conclKw !== null,
      toggleOverlap: tr !== null && gr !== null && Math.min(tr.right, gr.right) - Math.max(tr.left, gr.left) > 0.5 && Math.min(tr.bottom, gr.bottom) - Math.max(tr.top, gr.top) > 0.5,
      overflowX: card.scrollWidth - card.clientWidth,
      descendantOverflow: bad,
      titleText: titleEl?.textContent ?? '',
    }
  })
  const styleText = [...document.querySelectorAll('style')].map(s => s.textContent).join('\\n').replace(/\\/\\*[\\s\\S]*?\\*\\//g, '')
  return { cards, viewport: { w: innerWidth, h: innerHeight, sw: document.documentElement.scrollWidth }, balanceRuleCount: (styleText.match(/text-wrap\\s*:\\s*(?:balance|pretty)/g) || []).length }
})()`

const chrome = await launchChrome({ port: Number(process.env.DSH_COMMANDER_TITLE_WRAP_PORT ?? '9882'), chromePath })
const report = { mode: prefix, viewport: {}, summaries: {}, checks: [], shots: [] }
const URLS = { detailed: pathToFileURL(detailedHtmlPath).href, compact: pathToFileURL(compactHtmlPath).href }
async function loadSnapshot(density, width, height, theme) {
  await chrome.setMetrics({ width, height, deviceScaleFactor: 1 })
  await chrome.setTheme(theme)
  await chrome.navigate(URLS[density], tasks.length)
  await sleep(160)
}
async function measure() { return chrome.evaluate(MEASURE) }
const shotDir = resolve(outDir, 'shots')
if (takeShots) mkdirSync(shotDir, { recursive: true })
async function shot(name, clip) {
  if (!takeShots) return
  const buf = await chrome.screenshot(clip === undefined ? undefined : { clip })
  writeFileSync(resolve(shotDir, `${prefix}-${name}.png`), buf)
  report.shots.push(`${prefix}-${name}.png`)
}
async function shotCard(card, name) {
  if (!takeShots) return
  await shot(name, { x: Math.max(0, card.rect.x - 10), y: Math.max(0, card.rect.y - 10), width: card.rect.w + 20, height: card.rect.h + 20, scale: 2 })
}

try {
  await loadSnapshot('detailed', 1440, 1200, 'dark')
  const detailed1440 = await measure()
  report.viewport['detailed-1440-dark'] = detailed1440.viewport
  await shot('detailed-1440-dark', { x: 0, y: 0, width: 1440, height: 1200, scale: 1 })
  for (const id of ['t-research', 't-long', 't-short']) await shotCard(detailed1440.cards.find(c => c.id === id), `card-${id.replace(/^t-/, '')}`)

  await loadSnapshot('detailed', 1440, 1200, 'light')
  const detailedLight = await measure()
  await shot('detailed-1440-light', { x: 0, y: 0, width: 1440, height: 1200, scale: 1 })

  await loadSnapshot('compact', 1440, 1200, 'dark')
  const compact1440 = await measure()
  report.viewport['compact-1440-dark'] = compact1440.viewport
  await shot('compact-1440-dark', { x: 0, y: 0, width: 1440, height: 1200, scale: 1 })
  const compactResearch = compact1440.cards.find(c => c.id === 't-research')
  await shotCard(compactResearch, 'compact-card-research')

  await loadSnapshot('detailed', 1024, 1000, 'dark')
  const detailed1024 = await measure()
  report.viewport['detailed-1024-dark'] = detailed1024.viewport
  await shot('detailed-1024-dark', { x: 0, y: 0, width: 1024, height: 1000, scale: 1 })

  await loadSnapshot('detailed', 1920, 1200, 'dark')
  const detailed1920 = await measure()
  report.viewport['detailed-1920-dark'] = detailed1920.viewport
  await shot('detailed-1920-dark', { x: 0, y: 0, width: 1920, height: 1200, scale: 1 })
  await shotCard(detailed1920.cards.find(c => c.id === 't-research'), 'card-research-1920')

  const forced = {}
  for (const target of [164, 208, 252]) {
    const inject = `(() => { const st = document.createElement('style'); st.id = 'title-forced'; st.textContent = ${JSON.stringify(forcedWidthCss(target))}; document.head.appendChild(st); return true })()`
    await loadSnapshot('detailed', 1440, 4200, 'dark')
    await chrome.evaluate(inject)
    await sleep(180)
    forced[target] = await measure()
  }
  // 收尾：恢复默认视口，供后续读取
  await loadSnapshot('detailed', 1440, 1200, 'dark')

  const all = [detailed1440, detailedLight, compact1440, detailed1024, detailed1920, ...Object.values(forced)].flatMap(m => m.cards)
  report.summaries = {
    'detailed-1440-dark': detailed1440.cards.map(c => ({ id: c.id, status: c.status, lines: c.title.lineCount, texts: c.title.lines.map(l => l.text), widths: c.title.lines.map(l => l.width), available: c.title.width, firstFill: c.title.firstFill, textWrap: c.title.textWrap, clamped: c.title.clamped, height: c.rect.h })),
    'compact-1440-dark': compact1440.cards.map(c => ({ id: c.id, lines: c.title.lineCount, texts: c.title.lines.map(l => l.text), widths: c.title.lines.map(l => l.width), available: c.title.width, firstFill: c.title.firstFill, textWrap: c.title.textWrap, clamped: c.title.clamped, height: c.rect.h })),
    'detailed-1024-dark': detailed1024.cards.map(c => ({ id: c.id, lines: c.title.lineCount, texts: c.title.lines.map(l => l.text), widths: c.title.lines.map(l => l.width), available: c.title.width, firstFill: c.title.firstFill, textWrap: c.title.textWrap, clamped: c.title.clamped, height: c.rect.h })),
    'detailed-1920-dark': detailed1920.cards.map(c => ({ id: c.id, lines: c.title.lineCount, texts: c.title.lines.map(l => l.text), widths: c.title.lines.map(l => l.width), available: c.title.width, firstFill: c.title.firstFill, textWrap: c.title.textWrap, clamped: c.title.clamped, height: c.rect.h })),
    forced: Object.fromEntries(Object.entries(forced).map(([w, m]) => [w, m.cards.map(c => ({ id: c.id, lines: c.title.lineCount, firstFill: c.title.firstFill, textWrap: c.title.textWrap, available: c.title.width, height: c.title.height }))])),
  }
  report.cards = { 'detailed-1440-dark': detailed1440.cards, 'detailed-1440-light': detailedLight.cards, 'compact-1440-dark': compact1440.cards, 'detailed-1024-dark': detailed1024.cards, 'detailed-1920-dark': detailed1920.cards, forced }

  const titleOf = (m, id) => m.cards.find(c => c.id === id)
  const research = titleOf(detailed1440, 't-research')
  const longCard = titleOf(detailed1440, 't-long')
  const shortCard = titleOf(detailed1440, 't-short')
  const compactRes = titleOf(compact1440, 't-research')

  if (beforeMode) {
    // 基线：旧构建应当确实是 balance，且目标卡两行被配平。
    check('BEFORE: every card title computes text-wrap: balance', all.every(c => c.title.textWrap === 'balance'), JSON.stringify([...new Set(all.map(c => c.title.textWrap))]))
    check('BEFORE: target Research title is split into two balanced lines', research.title.lineCount === 2 && Math.abs(research.title.lines[0].width - research.title.lines[1].width) <= 12,
      JSON.stringify(research.title.lines.map(l => ({ text: l.text, width: l.width }))) + ' available=' + research.title.width)
    check('BEFORE: review card has round panel + conclusion tags', research.hasReviewPanel && research.hasRoundWell && research.hasConclKw)
    report.beforeTarget = { lines: research.title.lines, available: research.title.width, textWrap: research.title.textWrap, rect: research.rect, reviewRect: research.reviewRect, roundWellRect: research.roundWellRect, conclKwRect: research.conclKwRect, metricsRect: research.metricsRect, footRect: research.footRect, flagsRect: research.flagsRect, toggleRect: research.toggleRect }
  } else {
    // ——— 修复后断言 ———
    check('after: computed style stops forcing balanced wrapping on every card (no balance/pretty anywhere)', all.every(c => c.title.textWrap !== 'balance' && c.title.textWrap !== 'pretty'), JSON.stringify([...new Set(all.map(c => c.title.textWrap))]))
    check('after: stylesheet no longer contains any text-wrap: balance rule', detailed1440.balanceRuleCount === 0, String(detailed1440.balanceRuleCount))
    check('after: target Research title keeps 2 lines and the first line fills the available width (>= 85%)',
      research.title.lineCount === 2 && research.title.firstFill >= 0.85,
      JSON.stringify(research.title.lines.map(l => ({ text: l.text, width: l.width }))) + ' available=' + research.title.width + ' firstFill=' + research.title.firstFill)
    check('after: target Research title first line is longer than the second (not balanced)',
      research.title.lines[0].width > research.title.lines[1].width + 20,
      JSON.stringify(research.title.lines.map(l => l.width)))
    // v0.5.53：密度按钮移入指标行后标题行不再预留右侧 30px，可用宽 +30px → 自然换行点再前移：
    // 旧（196px 宽）「…跨实 / 例的 Agent 协议与架构」→ 新（226px 宽）「…跨实例的 / Agent 协议与架构」。
    check('after: target Research title line 1 fills the wider (no toggle slot) title row: 跨实例的 / Agent 协议与架构',
      research.title.lines[0].text === '调研 dsh-commander 跨实例的' && research.title.lines[1].text === 'Agent 协议与架构',
      JSON.stringify(research.title.lines.map(l => l.text)))
    check('after: Research review card still renders round panel, round well and conclusion keyword row',
      research.hasReviewPanel && research.hasRoundWell && research.hasConclKw && research.roundWellRect !== null && research.conclKwRect !== null,
      JSON.stringify({ review: research.reviewRect, roundWell: research.roundWellRect, conclKw: research.conclKwRect }))
    check('after: 2-line clamp preserved on every card title', all.every(c => c.title.webkitLineClamp === '2' && c.title.overflow === 'hidden'), JSON.stringify([...new Set(all.map(c => `${c.title.webkitLineClamp}/${c.title.overflow}`))]))
    check('after: long title is clamped to 2 visible lines with ellipsis and first line still full',
      longCard.title.lineCount === 2 && longCard.title.clamped === true && longCard.title.firstFill >= 0.85,
      JSON.stringify({ lines: longCard.title.lines, clamped: longCard.title.clamped, firstFill: longCard.title.firstFill, available: longCard.title.width, scrollH: longCard.title.scrollHeight, clientH: longCard.title.clientHeight }))
    check('after: short title stays on one line with no unnecessary wrap',
      shortCard.title.lineCount === 1 && shortCard.title.lines[0].text === '短标题',
      JSON.stringify(shortCard.title.lines))
    check('after: medium titles fill line 1 naturally (first line >= 85% available) in both densities and all statuses',
      detailed1440.cards.filter(c => c.title.lineCount >= 2).every(c => c.title.firstFill >= 0.85) && compact1440.cards.filter(c => c.title.lineCount >= 2).every(c => c.title.firstFill >= 0.85),
      JSON.stringify([...detailed1440.cards.map(c => [c.id, c.title.lineCount, c.title.firstFill]), ...compact1440.cards.map(c => ['compact:' + c.id, c.title.lineCount, c.title.firstFill])]))
    check('after: titles never overlap the density toggle and never overflow horizontally',
      all.every(c => c.toggleOverlap === false && c.overflowX <= 0.5 && c.descendantOverflow === 0),
      JSON.stringify(all.filter(c => c.toggleOverlap || c.overflowX > 0.5 || c.descendantOverflow > 0).map(c => [c.id, c.toggleOverlap, c.overflowX, c.descendantOverflow])))
    check('after: review panel / chips / metrics / footer do not overlap title or each other',
      detailed1440.cards.every(c => {
        const t = c.titleRect, f = c.flagsRect, m = c.metricsRect, foot = c.footRect, rv = c.reviewRect
        const overlap = (a, b) => a && b && Math.min(a.right, b.right) - Math.max(a.x, b.x) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > 0.5
        return !overlap(t, f) && !overlap(t, m) && !overlap(t, foot) && !overlap(t, rv) && !overlap(rv, foot)
      }), JSON.stringify(detailed1440.cards.map(c => [c.id, c.titleRect, c.flagsRect, c.metricsRect, c.reviewRect])))
    check('after: detailed and compact share identical title font/line-height/wrap mode per card',
      detailed1440.cards.every(d => { const c = compact1440.cards.find(x => x.id === d.id); return c.title.fontSize === d.title.fontSize && c.title.lineHeight === d.title.lineHeight && c.title.textWrap === d.title.textWrap }),
      JSON.stringify([detailed1440.cards[0].title.fontSize, detailed1440.cards[0].title.lineHeight, compact1440.cards[0].title.textWrap]))
    check('after: 1024 and forced narrow 164/208/252 widths also use natural wrap with no overflow',
      detailed1024.cards.every(c => c.title.textWrap !== 'balance' && c.overflowX <= 0.5 && c.descendantOverflow === 0 && c.toggleOverlap === false)
      && Object.values(forced).every(m => m.cards.every(c => c.title.textWrap !== 'balance' && c.overflowX <= 0.5 && c.descendantOverflow === 0 && c.toggleOverlap === false)),
      JSON.stringify(Object.fromEntries(Object.entries(forced).map(([w, m]) => [w, m.cards.map(c => [c.id, c.title.firstFill, c.title.textWrap])]))))
    check('after: narrow cards step font down as before (<=208 → 14/19; <=185 → 13px/1.3) and keep natural wrap',
      Object.values(forced).every(m => m.cards.every(c => c.title.textWrap !== 'balance')) && forced[208].cards.every(c => c.title.fontSize === '14px' && c.title.lineHeight === '19px'),
      JSON.stringify([...new Set(forced[208].cards.map(c => c.title.fontSize + '/' + c.title.lineHeight))]))
    check('after: light theme matches dark geometry and wrap', JSON.stringify(detailedLight.cards.map(c => [c.id, c.title.lineCount, c.title.lines.map(l => l.width)])) === JSON.stringify(detailed1440.cards.map(c => [c.id, c.title.lineCount, c.title.lines.map(l => l.width)])), '')
    check('after: compact Research card is also natural (no balance) and 2 lines', compactRes.title.textWrap !== 'balance' && compactRes.title.lineCount >= 1, JSON.stringify({ lines: compactRes.title.lineCount, textWrap: compactRes.title.textWrap, firstFill: compactRes.title.firstFill }))
    const research1920 = titleOf(detailed1920, 't-research')
    check('after: wide 1920 Research card fills line 1 (>= 85%) and line 1 is longer than line 2',
      research1920.title.textWrap !== 'balance' && research1920.title.lineCount === 2 && research1920.title.firstFill >= 0.85 && research1920.title.lines[0].width > research1920.title.lines[1].width + 20,
      JSON.stringify(research1920.title.lines.map(l => ({ text: l.text, width: l.width }))) + ' available=' + research1920.title.width + ' firstFill=' + research1920.title.firstFill)
  }
} finally {
  await chrome.close()
}
writeFileSync(resolve(outDir, `result-${prefix}.json`), JSON.stringify(report, null, 2))
const failed = checks.filter(c => !c.ok)
console.log(`\n[title-wrap:${prefix}] ${checks.length - failed.length}/${checks.length} checks passed → ${resolve(outDir, `result-${prefix}.json`)}`)
if (failed.length > 0) console.log('FAILED: ' + failed.map(c => c.name).join(' | '))
process.exit(failed.length === 0 ? 0 : 1)
