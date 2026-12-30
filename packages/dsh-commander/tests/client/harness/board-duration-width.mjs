#!/usr/bin/env node
/**
 * 任务卡计时胶囊真实宽度 harness（Chrome CDP；jsdom 只负责搭真实 lib/client.js 的页面）。
 *
 * 覆盖：1/2 等字形差异、0:09→0:10、9:59→10:00、59:59→1:00:00、小时位数进位
 * （9:59:59→10:00:00 / 99:59:59→999:59:59）、截图原值 30:31→30:32；
 * 明暗主题 × 1440/1024 自然宽 + 252/220/196/164 强制窄卡 × detailed/compact 密度。
 * v0.5.44 返工断言：数字字形无 transform/无压缩、字号正常；胶囊宽按当前文本的
 * 等长隐藏占位（数字→4）预设固定（同档 width/right 恒定，跨档阶梯增长）；数字
 * 固定左起点；同一档内不推动相邻胶囊/不换行；无压缩/裁剪/溢出/省略号。
 * 额外关闭 tnum 模拟比例字体，验证同档右缘仍恒定（v0.5.43 会随数字宽度抖动）。
 *
 * 用法：
 *   node board-duration-width.mjs [lib/client.js]
 * 可选 env：
 *   DSH_COMMANDER_DURATION_OUT      输出目录（默认 tests/artifacts/board-duration-width）
 *   DSH_COMMANDER_DURATION_SHOTS    1/0，是否截图（默认 1）
 *   DSH_COMMANDER_DURATION_PORT     CDP 端口（默认 9879）
 *   DSH_COMMANDER_CHROME            Chrome 路径
 *
 * 无 Chrome 时 SKIP（exit 0），与 board-work-timeline-responsive.mjs 同口径。
 */
import { createHash } from 'node:crypto'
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
const outDir = process.env.DSH_COMMANDER_DURATION_OUT !== undefined && process.env.DSH_COMMANDER_DURATION_OUT !== ''
  ? resolve(process.env.DSH_COMMANDER_DURATION_OUT)
  : resolve(here, '../../artifacts/board-duration-width')
const takeShots = process.env.DSH_COMMANDER_DURATION_SHOTS !== '0'
const port = Number(process.env.DSH_COMMANDER_DURATION_PORT ?? '9879')

if (!existsSync(chromePath)) {
  console.log(`[duration-width] SKIP: Chrome not found at ${chromePath}`)
  process.exit(0)
}

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))
function depRequire() {
  const modules = process.env.DSH_COMMANDER_HARNESS_MODULES
  if (modules !== undefined && modules !== '') return createRequire(resolve(modules, 'harness-anchor.cjs'))
  return createRequire(fileURLToPath(import.meta.url))
}
const req = depRequire()
function load(name) {
  try { return req(name) } catch (error) {
    console.error(`[duration-width] missing optional dependency "${name}": ${error.message}`)
    process.exit(2)
  }
}
const { JSDOM } = load('jsdom')

// ---------------------------------------------------------------------------
// 1) 用真实生产 bundle + jsdom 生成可被 Chrome 静态加载的同一张看板
// ---------------------------------------------------------------------------
const DURATIONS = [
  { id: 'd-0001', text: '0:01', ms: 1_000 },
  { id: 'd-0002', text: '0:02', ms: 2_000 },
  { id: 'd-0009', text: '0:09', ms: 9_000 },
  { id: 'd-0010', text: '0:10', ms: 10_000 },
  { id: 'd-0959', text: '9:59', ms: 599_000 },
  { id: 'd-1000', text: '10:00', ms: 600_000 },
  { id: 'd-3031', text: '30:31', ms: 1_831_000 },
  { id: 'd-3032', text: '30:32', ms: 1_832_000 },
  { id: 'd-5959', text: '59:59', ms: 3_599_000 },
  { id: 'd-010000', text: '1:00:00', ms: 3_600_000 },
  { id: 'd-010649', text: '1:06:49', ms: 4_009_000 },
  { id: 'd-011111', text: '1:11:11', ms: 4_271_000 },
  { id: 'd-084848', text: '8:48:48', ms: 31_728_000 },
  { id: 'd-095959', text: '9:59:59', ms: 35_999_000 },
  { id: 'd-100000', text: '10:00:00', ms: 36_000_000 },
  { id: 'd-111111', text: '11:11:11', ms: 40_271_000 },
  { id: 'd-884848', text: '88:48:48', ms: 319_728_000 },
  { id: 'd-995959', text: '99:59:59', ms: 359_999_000 },
  { id: 'd-1000000', text: '100:00:00', ms: 360_000_000 },
  { id: 'd-9995959', text: '999:59:59', ms: 3_599_999_000 },
]
const EXPECTED_BY_ID = new Map(DURATIONS.map((entry) => [entry.id, entry.text]))
// 本机 Chrome 生产构建在 10.5px/-apple-system 下的自然宽度（v0.5.40 实测同值，与 1/2 无关）。
const NATURAL_WIDTH_BY_LEN = { 4: 44.95, 5: 51.8, 7: 62.03, 8: 68.89, 9: 75.73 }
const DOM_GLOBALS = ['Node', 'Element', 'HTMLElement', 'HTMLTextAreaElement', 'HTMLInputElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'CompositionEvent', 'CustomEvent', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'FocusEvent']

function buildBoardHtml() {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true })
  const { window } = dom
  globalThis.window = window
  globalThis.document = window.document
  for (const key of DOM_GLOBALS) {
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
  const moduleExports = loaded.factory((id) => {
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
  const board = registrations.find((entry) => entry.options.name === 'main')
  if (board === undefined) throw new Error('board slot not registered')
  const t = (key, vars) => fallbackTranslate(key, vars)

  const fixedNow = Date.parse('2026-12-29T16:45:00+08:00')
  const now = fixedNow
  Date.now = () => now
  const ctx = (pct) => ({ pct, usedTokens: Math.round(128_000 * pct / 100), windowTokens: 128_000 })
  const cap = (enabledCount, disabledCount) => ({ status: 'applied', enabledCount, disabledCount })
  function task(id, status, extra = {}) {
    return {
      id, title: `计时宽度占位`, status, workspaceId: 'dsh-commander', workspaceName: 'dsh-commander', priority: 'normal', round: 1,
      pendingContinue: false, primarySessionId: `sess-${id}`, primarySessionTitle: `会话 ${id}`,
      createdAt: now - 600_000, statusEnteredAt: now - 300_000, sessionCount: 1,
      acceptanceCount: 0, evidenceInsufficientCount: 0, lastActivityAt: now - 60_000, updatedAt: now - 60_000,
      capability: cap(2, 188),
      dependsOn: [], waitingFor: [], gatingWaitingFor: [], dependencyEdges: [], blockingDownstream: 0,
      ready: false, hasPendingDependents: false, pendingDispatch: false,
      ...extra,
    }
  }
  const runtimeBase = {
    round: 1, startedAt: now - 30_000, elapsedMs: 30_000, steps: 123,
    contextPct: 47, contextUsedTokens: 60_000, contextWindowTokens: 128_000,
    sessionRunning: false, sessionLive: false, turnStateKnown: true,
  }
  const tasks = DURATIONS.map((entry) => task(entry.id, 'running', {
    // 所有样本使用同一标题，避免窄卡里标题长度差异导致卡片高度各不相同、干扰计时胶囊比较。
    title: '计时宽度样本',
    runtime: {
      ...runtimeBase,
      elapsedMs: entry.ms,
      roundTokens: 17_300_000,
      roundTokensTotal: 17_300_000,
      roundTokensComplete: true,
      roundTokensSubagents: 0,
      roundTokensMissing: 0,
    },
    sessionContext: ctx(25),
  }))
  const state = {
    rev: 1, connection: 'live',
    binding: { sessionId: 'sess_commander', workspaceId: 'ws-a', workspacePath: '/tmp/a', model: { provider: 'deepseek', model: 'deepseek-flash' } },
    commanderStatus: 'bound', panel: 'present', counts: {},
    workspaces: [{ id: 'dsh-commander', name: 'commander-workspace', path: '/tmp/a', allowed: true, summary: '', policy: 'inherit' }],
    tasks, workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
    ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
    boardRead: {},
  }
  const listeners = new Set()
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
    getTaskDetail: () => new Promise(() => {}),
    clearNotice() {}, setEntryPosition() {}, saveEntryPos: async () => {},
  }
  const style = document.createElement('style')
  style.textContent = `${WINDOW_STYLES}\nhtml, body { margin: 0; height: 100%; }\n#root { height: 100vh; }\n`
  document.head.appendChild(style)
  const container = document.getElementById('root')
  return {
    React, act, createRoot, window, board, store, t, container,
    finish() {
      const cards = [...container.querySelectorAll('.dshc-board-card')]
      if (cards.length !== DURATIONS.length) throw new Error(`expected ${DURATIONS.length} cards, got ${cards.length}`)
      return '<!doctype html>\n' + document.documentElement.outerHTML
    },
  }
}

mkdirSync(resolve(outDir, 'shots'), { recursive: true })
const savedGlobals = new Map()
for (const key of ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT', ...DOM_GLOBALS]) {
  savedGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
}
const savedDateNow = Date.now
const fixture = buildBoardHtml()
let root = fixture.createRoot(fixture.container)
await fixture.act(async () => { root.render(fixture.React.createElement(fixture.board.component, { ...fixture.board.options.inject(), store: fixture.store, t: fixture.t })) })
await fixture.act(async () => { await Promise.resolve(); await Promise.resolve() })
const htmlPath = resolve(outDir, 'board.html')
const detailedHtml = fixture.finish()
writeFileSync(htmlPath, detailedHtml)
// 密度是初始 useState(localStorage)；静态快照没有事件监听，不能模拟点击。
// 用同一真实 bundle 再以 compact 初始偏好挂载一次，得到真正 compact 形态的页面。
await fixture.act(async () => { root.unmount() })
fixture.window.localStorage.setItem('dshc:board-density:v1', 'compact')
fixture.window.localStorage.setItem('dshc:board-density-overrides:v1', '{}')
root = fixture.createRoot(fixture.container)
await fixture.act(async () => { root.render(fixture.React.createElement(fixture.board.component, { ...fixture.board.options.inject(), store: fixture.store, t: fixture.t })) })
await fixture.act(async () => { await Promise.resolve(); await Promise.resolve() })
const htmlCompactPath = resolve(outDir, 'board-compact.html')
writeFileSync(htmlCompactPath, fixture.finish())
// jsdom 的 Event/HTMLElement 会覆盖 Node 的全局 Event；不还原会让 Node 内置 WebSocket 报
// ERR_INVALID_ARG_TYPE。页面已序列化，后续 Chrome CDP 只需要 Node 原生全局。
for (const [key, descriptor] of savedGlobals) {
  if (descriptor === undefined) delete globalThis[key]
  else Object.defineProperty(globalThis, key, descriptor)
}
Date.now = savedDateNow
console.log(`[duration-width] wrote ${htmlPath} (${DURATIONS.length} cards, client=${clientPath})`)
console.log(`[duration-width] wrote ${htmlCompactPath} (compact, ${DURATIONS.length} cards)`)

// ---------------------------------------------------------------------------
// 2) Chrome 真实布局：所有场景使用同一份生产页面
// ---------------------------------------------------------------------------
const checks = []
function check(id, ok, detail = '') {
  checks.push({ id, ok: Boolean(ok), detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail === '' ? '' : ` — ${detail}`}`)
}
const spread = (values) => Math.max(...values) - Math.min(...values)
const rangeText = (values) => `${Math.min(...values).toFixed(2)}..${Math.max(...values).toFixed(2)}`
const fixtureHash = createHash('sha256').update(readFileSync(clientPath)).digest('hex')
const report = {
  at: new Date().toISOString(),
  clientPath,
  clientSha256: fixtureHash,
  html: htmlPath,
  htmlCompact: htmlCompactPath,
  expected: Object.fromEntries(DURATIONS.map((entry) => [entry.id, entry.text])),
  scenarios: {},
  noTnum: {},
  checks: { pass: 0, fail: 0 },
  failures: [],
}

const chrome = await launchChrome({ port, chromePath })
const chromeVersion = chrome.version
console.log(`[duration-width] Chrome: ${chromeVersion}`)

const measureExpression = `(() => {
  const round = (n) => Math.round(n * 100) / 100;
  const rectOf = (element) => {
    const r = element.getBoundingClientRect();
    return { x: round(r.x), y: round(r.y), right: round(r.right), bottom: round(r.bottom), w: round(r.width), h: round(r.height) };
  };
  const overlapArea = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y));
  const cards = [...document.querySelectorAll('.dshc-board-card')].map((card) => {
    const cardRect = rectOf(card);
    const metricsEl = card.querySelector(':scope > .dshc-card-metrics');
    const metricsWidth = metricsEl ? round(metricsEl.getBoundingClientRect().width) : 0;
    const metricsGap = metricsEl ? (parseFloat(getComputedStyle(metricsEl).columnGap || '0') || 0) : 0;
    const metrics = [...card.querySelectorAll('.dshc-card-metrics > .dshc-card-metric')];
    const items = metrics.map((el) => {
      const r = rectOf(el);
      const value = el.querySelector(':scope > .dshc-card-metric-value');
      const icon = el.querySelector(':scope > .dshc-card-metric-icon');
      return {
        kind: el.dataset.metric ?? '',
        level: el.dataset.level ?? null,
        text: (value?.textContent ?? el.textContent ?? '').replace(/\\s+/g, ' ').trim(),
        title: el.getAttribute('title') ?? '',
        aria: el.getAttribute('aria-label') ?? '',
        rect: r,
        relX: round(r.x - cardRect.x),
        relY: round(r.y - cardRect.y),
        relRight: round(r.right - cardRect.x),
        width: r.w,
        height: r.h,
        itemOverflow: el.scrollWidth > el.clientWidth + 1,
        iconX: icon ? round(icon.getBoundingClientRect().x - cardRect.x) : null,
        iconY: icon ? round(icon.getBoundingClientRect().y - cardRect.y) : null,
        iconCx: icon ? round(icon.getBoundingClientRect().x + icon.getBoundingClientRect().width / 2 - cardRect.x) : null,
        iconCy: icon ? round(icon.getBoundingClientRect().y + icon.getBoundingClientRect().height / 2 - cardRect.y) : null,
      };
    });
    let overlap = 0;
    for (let i = 0; i < items.length; i += 1) for (let j = i + 1; j < items.length; j += 1) overlap += overlapArea(items[i].rect, items[j].rect);
    // v0.5.53：密度按钮在指标行末；它可能随 chip 行换行到下一行（同排时以中心线判同排，
    // 因为 26px 按钮比 20px chip 高、顶边相差 3px）。行数统计必须把它所在行也算上，
    // 否则「同 chip 行数但按钮多占一行」的卡会被误判为高度不一致。
    const toggleEl = card.querySelector(':scope > .dshc-card-metrics > .dshc-board-card-density-toggle');
    const toggleRect = toggleEl ? rectOf(toggleEl) : null;
    const toggleCy = toggleRect ? round(toggleRect.y + toggleRect.h / 2 - cardRect.y) : null;
    const yRows = [...new Set([
      ...items.map((item) => round(item.relY + item.height / 2)),
      ...(toggleCy !== null ? [toggleCy] : []),
    ])].sort((a, b) => a - b);
    const duration = metrics.find((el) => el.dataset.metric === 'duration') ?? null;
    let durationInfo = null;
    if (duration !== null) {
      const value = duration.querySelector(':scope > .dshc-card-metric-value');
      const nestedText = value?.querySelector('.dshc-duration-value') ?? null;
      const text = nestedText ?? value;
      const valueRect = value ? rectOf(value) : null;
      const textRect = text ? rectOf(text) : null;
      const valueStyle = value ? getComputedStyle(value) : null;
      const textStyle = text ? getComputedStyle(text) : null;
      const beforeStyle = value ? getComputedStyle(value, '::before') : null;
      const durationRect = rectOf(duration);
      const chars = [];
      const node = text?.firstChild ?? null;
      if (node !== null && node.nodeType === 3) {
        for (let i = 0; i < node.length; i += 1) {
          const range = document.createRange();
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const r = range.getBoundingClientRect();
          chars.push({ char: node.data[i], width: round(r.width), x: round(r.x), right: round(r.right) });
        }
      }
      let rangeRect = null;
      if (text !== null) {
        const range = document.createRange();
        range.selectNodeContents(text);
        rangeRect = rectOf(range);
      }
      const first = chars[0] ?? null;
      const last = chars[chars.length - 1] ?? null;
      durationInfo = {
        rect: durationRect,
        relX: round(durationRect.x - cardRect.x),
        relY: round(durationRect.y - cardRect.y),
        valueText: value?.textContent ?? '',
        placeholder: value?.getAttribute('data-duration-placeholder') ?? '',
        valueRect,
        textRect,
        rangeRect,
        textElIsValue: text === value,
        textAlign: textStyle?.textAlign ?? '',
        whiteSpace: textStyle?.whiteSpace ?? '',
        overflow: textStyle?.overflow ?? '',
        textOverflow: textStyle?.textOverflow ?? '',
        transform: textStyle?.transform ?? '',
        transformOrigin: textStyle?.transformOrigin ?? '',
        valueTransform: valueStyle?.transform ?? '',
        fontSize: textStyle?.fontSize ?? '',
        fontWeight: textStyle?.fontWeight ?? '',
        fontFamily: textStyle?.fontFamily ?? '',
        letterSpacing: textStyle?.letterSpacing ?? '',
        fontStretch: textStyle?.fontStretch ?? '',
        valueDisplay: valueStyle?.display ?? '',
        ghostContent: beforeStyle?.content ?? '',
        ghostVisibility: beforeStyle?.visibility ?? '',
        ghostPointerEvents: beforeStyle?.pointerEvents ?? '',
        fontVariantNumeric: textStyle?.fontVariantNumeric ?? '',
        fontFeatureSettings: textStyle?.fontFeatureSettings ?? '',
        durationOverflow: duration.scrollWidth > duration.clientWidth + 1,
        valueOverflow: value ? value.scrollWidth > value.clientWidth + 1 : true,
        textOverflowPx: text ? text.scrollWidth > text.clientWidth + 1 : true,
        chars,
        firstChar: first,
        lastChar: last,
        firstCharInset: first !== null ? round(first.x - durationRect.x) : null,
        lastCharInset: last !== null ? round(durationRect.right - last.right) : null,
        afterText: duration.textContent ?? '',
        durationChildCount: duration.children.length,
      };
    }
    const kinds = items.map((item) => item.kind);
    return {
      id: card.dataset.taskId ?? '',
      density: card.dataset.density ?? '',
      status: card.dataset.status ?? '',
      rect: cardRect,
      width: cardRect.w,
      height: cardRect.h,
      metricsWidth,
      metricsGap,
      scrollWidth: card.scrollWidth,
      clientWidth: card.clientWidth,
      overflowX: card.scrollWidth > card.clientWidth + 1,
      metrics: items,
      kinds,
      overlap: round(overlap),
      rowCount: yRows.length,
      rows: yRows,
      toggle: toggleRect ? { relX: round(toggleRect.x - cardRect.x), relY: round(toggleRect.y - cardRect.y), relCy: toggleCy } : null,
      layoutSignature: items.map((item) => item.kind + '@' + item.relX + ',' + item.relY + ',' + item.width).join('|'),
      duration: durationInfo,
    };
  });
  return {
    viewport: { width: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight },
    dark: matchMedia('(prefers-color-scheme: dark)').matches,
    boardDensity: document.querySelector('.dshc-board')?.dataset.density ?? '',
    cards,
  };
})()`

async function readMeasurement() {
  return chrome.evaluate(measureExpression)
}

const WIDTHS = [
  { name: 'natural', viewport: 1440 },
  { name: 'natural', viewport: 1024 },
  { name: '252', viewport: 1440, forced: 252 },
  { name: '220', viewport: 1440, forced: 220 },
  { name: '196', viewport: 1440, forced: 196 },
  { name: '164', viewport: 1440, forced: 164 },
]
const SHOT_IDS = new Set([
  'detailed-light-1440-natural', 'detailed-dark-1440-natural',
  'detailed-light-1024-natural', 'detailed-dark-1024-natural',
  'detailed-light-1440-252', 'detailed-dark-1440-252',
  'detailed-light-1440-220', 'detailed-dark-1440-220',
  'detailed-light-1440-196', 'detailed-dark-1440-196',
  'detailed-light-1440-164', 'detailed-dark-1440-164',
  'compact-light-1440-natural', 'compact-dark-1024-natural',
])

// 用真实测量的胶囊宽度 / 容器宽度模拟浏览器 flex-wrap 的最小必要换行。
function expectedRowKinds(card) {
  const rows = []
  let row = []
  let used = 0
  for (const item of card.metrics) {
    const needed = row.length === 0 ? item.width : used + card.metricsGap + item.width
    if (row.length > 0 && needed > card.metricsWidth + 0.05) {
      rows.push(row)
      row = []
      used = 0
    }
    row.push(item.kind)
    used = row.length === 1 ? item.width : used + card.metricsGap + item.width
  }
  if (row.length > 0) rows.push(row)
  return rows
}

function actualRowKinds(card) {
  const rows = []
  let currentY = null
  for (const item of card.metrics) {
    if (currentY === null || Math.abs(item.relY - currentY) > 0.1) {
      rows.push([])
      currentY = item.relY
    }
    rows[rows.length - 1].push(item.kind)
  }
  return rows
}

try {
  for (const density of ['detailed', 'compact']) {
    for (const theme of ['light', 'dark']) {
      for (const widthCase of WIDTHS) {
        const id = `${density}-${theme}-${widthCase.viewport}-${widthCase.name}`
        await chrome.setMetrics({ width: widthCase.viewport, height: 5200, deviceScaleFactor: 1 })
        await chrome.setTheme(theme)
        await chrome.navigate(pathToFileURL(density === 'detailed' ? htmlPath : htmlCompactPath).href, DURATIONS.length)
        if (widthCase.forced !== undefined) {
          await chrome.evaluate(`(() => { const st = document.createElement('style'); st.id = 'duration-width-forced'; st.textContent = ${JSON.stringify(forcedWidthCss(widthCase.forced))}; document.head.appendChild(st); return true })()`)
        }
        await sleep(150)
        const measured = await readMeasurement()
        const cards = measured.cards

        const hasMetricRow = cards.length === DURATIONS.length && cards.every((card) => card.metrics.length === 6 && card.duration !== null)
        if (hasMetricRow) {
          const durations = cards.map((card) => card.duration).filter(Boolean)
          const cardWidthSpread = spread(cards.map((card) => card.width))
          check(`${id} 渲染 ${DURATIONS.length} 张 ${density} 卡且主题/宽度正确`,
            cards.length === DURATIONS.length && cards.every((card) => card.density === density) && measured.dark === (theme === 'dark'),
            `cards=${cards.length} density=${measured.boardDensity} dark=${measured.dark} width=${cards[0]?.width}`)
          check(`${id} 页面/卡片/胶囊无横向溢出`, measured.viewport.scrollWidth <= measured.viewport.width + 1 && cards.every((card) => !card.overflowX && card.metrics.every((m) => !m.itemOverflow)),
            `doc=${measured.viewport.scrollWidth}/${measured.viewport.width} cardOverflow=${cards.filter((card) => card.overflowX).length} itemOverflow=${cards.flatMap((card) => card.metrics.filter((m) => m.itemOverflow)).length}`)
          check(`${id} 计时文本逐项等于期望格式`, durations.every((d, i) => d.valueText === EXPECTED_BY_ID.get(cards[i].id) && d.afterText === d.valueText),
            durations.map((d, i) => `${cards[i].id}:${d.valueText}`).join(' '))
          check(`${id} 计时数字无横向压缩：transform=none、字号/字重/字距/字形拉伸正常`,
            durations.every((d) => d.transform === 'none' && d.valueTransform === 'none' && d.fontSize === '10.5px' && d.fontWeight === '500' && d.letterSpacing === 'normal' && d.fontStretch === '100%'),
            `transform=${[...new Set(durations.map((d) => d.transform))].join(',')} valueTransform=${[...new Set(durations.map((d) => d.valueTransform))].join(',')} size=${[...new Set(durations.map((d) => d.fontSize))].join(',')} weight=${[...new Set(durations.map((d) => d.fontWeight))].join(',')} letterSpacing=${[...new Set(durations.map((d) => d.letterSpacing))].join(',')} stretch=${[...new Set(durations.map((d) => d.fontStretch))].join(',')}`)
          check(`${id} 隐藏占位与当前文本等长（数字→4、保留冒号），内层值为左靠文本`,
            durations.every((d) => d.textElIsValue === false && d.placeholder !== '' && d.placeholder === d.valueText.replace(/[0-9]/g, '4') && d.placeholder.length === d.valueText.length && d.ghostContent.includes(d.placeholder) && d.ghostVisibility === 'hidden' && d.ghostPointerEvents === 'none' && d.valueDisplay.includes('grid') && d.textRect !== null),
            `inner=${durations.filter((d) => d.textElIsValue === false).length}/${durations.length} placeholders=${[...new Set(durations.map((d) => d.placeholder))].join(',')} ghost=${durations[0]?.ghostContent} display=${durations[0]?.valueDisplay}`)
          const byLength = new Map()
          for (const d of durations) {
            const len = d.valueText.length
            if (!byLength.has(len)) byLength.set(len, { widths: [], rights: [] })
            byLength.get(len).widths.push(d.rect.w)
            byLength.get(len).rights.push(d.rect.right)
          }
          const byLengthSorted = [...byLength.entries()].sort((a, b) => a[0] - b[0])
          const groupedWidthsOk = byLengthSorted.length === Object.keys(NATURAL_WIDTH_BY_LEN).length &&
            byLengthSorted.every(([len, group]) => spread(group.widths) <= 0.05 && spread(group.rights) <= 0.05 && Math.abs(group.widths[0] - NATURAL_WIDTH_BY_LEN[len]) <= 0.3) &&
            byLengthSorted.every(([, group], index) => index === 0 || Math.min(...group.widths) > Math.max(...byLengthSorted[index - 1][1].widths) + 3)
          check(`${id} 同一占位档 width/right 恒定（右缘不抖），跨档宽度按预设阶梯增长`, groupedWidthsOk,
            byLengthSorted.map(([len, group]) => `${len}chars=${Math.min(...group.widths).toFixed(2)}..${Math.max(...group.widths).toFixed(2)}/R${Math.min(...group.rights).toFixed(2)}..${Math.max(...group.rights).toFixed(2)}`).join(' '))
          check(`${id} 胶囊外宽 = 占位档宽 + 固定图标/内边距/边框，实际文本不超出（无缩放）`,
            durations.every((d) => d.valueRect !== null && d.textRect !== null && d.rangeRect !== null && d.textRect.w <= d.valueRect.w + 0.3 && Math.abs(d.textRect.w - d.rangeRect.w) <= 0.3 && Math.abs((d.rect.w - d.valueRect.w) - 21) <= 0.15),
            durations.map((d) => `${d.valueText}:${(d.rect.w - d.valueRect.w).toFixed(2)}`).join(' '))
          const starts = durations.map((d) => d.firstCharInset)
          const startSpread = starts.every((n) => n !== null) ? spread(starts) : Number.POSITIVE_INFINITY
          check(`${id} 数字左起点固定在图标右侧（不随 1/2 或进位左右跳）`, starts.every((n) => n !== null) && startSpread <= 0.05 && Math.abs(starts[0] - 17) <= 0.5,
            `min=${Math.min(...starts.map((n) => n ?? NaN)).toFixed(3)} max=${Math.max(...starts.map((n) => n ?? NaN)).toFixed(3)} spread=${startSpread.toFixed(3)} insets=${[...new Set(starts.map((n) => n === null ? 'null' : n.toFixed(2)))].join(',')}`)
          check(`${id} 计时数字左对齐、不裁剪、不溢出、无省略号`, durations.every((d) => d.textAlign === 'left' && d.whiteSpace === 'nowrap' && d.overflow === 'visible' && d.textOverflow === 'clip' && !d.durationOverflow && !d.valueOverflow && !d.textOverflowPx && d.firstChar !== null && d.lastChar !== null && d.rect !== null && d.textRect !== null && d.firstChar.x >= d.rect.x && d.lastChar.right <= d.rect.right + 0.3 && d.lastChar.right <= d.textRect.right + 0.3),
            `align=${durations[0]?.textAlign} ws=${durations[0]?.whiteSpace} overflow=${durations[0]?.overflow} textOverflow=${durations[0]?.textOverflow} flags=${durations.filter((d) => d.durationOverflow || d.valueOverflow || d.slotOverflow || d.textOverflowPx).length}`)
          const width1 = durations.find((d) => d.valueText === '0:01')?.lastChar?.width ?? 0
          const width2 = durations.find((d) => d.valueText === '0:02')?.lastChar?.width ?? 0
          check(`${id} 1/2 等单字等宽（tabular-nums + tnum 生效）`, durations.every((d) => d.fontVariantNumeric.includes('tabular-nums') && d.fontFeatureSettings.includes('tnum')) && Math.abs(width1 - width2) <= 0.05 && width1 > 0,
            `width1=${width1} width2=${width2} fvn=${durations[0]?.fontVariantNumeric} features=${durations[0]?.fontFeatureSettings}`)
          check(`${id} 相邻胶囊不被挤压变形（宽度各自稳定），紧随计时右侧自然让位`, cards.every((card) => {
            return ['steps', 'tokens', 'context', 'capability', 'priority'].every((kind) => {
              const widthsOfKind = cards.map((c) => c.metrics.find((m) => m.kind === kind)).filter(Boolean).map((m) => m.width)
              return widthsOfKind.length === cards.length && spread(widthsOfKind) <= 0.05
            })
          }) && cards.every((card) => {
            const dur = card.metrics.find((m) => m.kind === 'duration')
            const steps = card.metrics.find((m) => m.kind === 'steps')
            return dur !== undefined && steps !== undefined && Math.abs(steps.relX - (dur.relX + dur.width + card.metricsGap)) <= 0.25
          }), `step widths=${[...new Set(cards.map((c) => c.metrics.find((m) => m.kind === 'steps')?.width))].join(',')} stepsX=${[...new Set(cards.map((c) => c.metrics.find((m) => m.kind === 'steps')?.relX))].join(',')}`)
          check(`${id} 行布局符合自然最小必要换行（flex-wrap 预期）`, cards.every((card) => JSON.stringify(actualRowKinds(card)) === JSON.stringify(expectedRowKinds(card))),
            `actualRows=${[...new Set(cards.map((card) => JSON.stringify(actualRowKinds(card))))].join(' | ')}`)
          check(`${id} 无胶囊重叠、指标顺序不变、图标/文字垂直居中`, cards.every((card) => card.overlap === 0 && card.kinds.join(',') === 'duration,steps,tokens,context,capability,priority' && (() => { const iconCy = card.metrics[0]?.iconCy; const textRect = card.duration?.textRect ?? null; const textMid = textRect ? (textRect.y + textRect.h / 2) : null; return iconCy !== null && iconCy !== undefined && textMid !== null && Math.abs((card.rect.y + iconCy) - textMid) <= 0.75 })()),
            `overlap=${Math.max(...cards.map((c) => c.overlap))} kinds=${cards[0]?.kinds.join(',')}`)
          check(`${id} tooltip/aria 与既有语义保持`, durations.every((d, i) => { const metric = cards[i].metrics.find((m) => m.kind === 'duration'); return metric !== undefined && metric.title === metric.aria && metric.title.startsWith('运行时长 ') }) && cards.every((card) => card.metrics.every((m) => m.title !== '' && m.title === m.aria)),
            cards[0]?.metrics.find((m) => m.kind === 'duration')?.title ?? '')
          const heightGroups = new Map()
          for (const card of cards) {
            if (!heightGroups.has(card.rowCount)) heightGroups.set(card.rowCount, [])
            heightGroups.get(card.rowCount).push(card.rect.h)
          }
          check(`${id} 卡片宽度稳定、高度只随必要换行成组变化`, cardWidthSpread <= 0.05 && [...heightGroups.values()].every((group) => spread(group) <= 0.05),
            `widthSpread=${cardWidthSpread.toFixed(3)} heightsByRows=${[...heightGroups.entries()].map(([rows, group]) => `${rows}row:${group[0]}`).join(',')}`)
        } else {
          check(`${id} 元信息行 6 项指标齐全且无溢出（v0.5.45 紧凑保留 + v0.5.46 capability）`, false,
            `cards=${cards.length} metrics=${[...new Set(cards.map((c) => c.metrics.length))].join(',')} doc=${measured.viewport.scrollWidth}/${measured.viewport.width}`)
        }

        if (takeShots && SHOT_IDS.has(id)) {
          // 页面视口高度固定得足够大以容纳全部 14 张卡；截图裁到卡片实际底部，避免证据图下方大段空白。
          const lastBottom = Math.max(...cards.map((card) => card.rect.bottom))
          const shotHeight = Math.max(1, Math.min(measured.viewport.height, Math.ceil(lastBottom + 24)))
          const png = await chrome.screenshot({ clip: { x: 0, y: 0, width: widthCase.viewport, height: shotHeight, scale: 1 } })
          writeFileSync(resolve(outDir, 'shots', `${id}.png`), png)
        }

        // 比例字体回退（模拟宿主/用户字体不含 tnum）：v0.5.43 的自然宽度会随实际
        // 数字宽度变化（右侧抖动）；v0.5.44 的同长 8 占位仍固定档宽。
        if (hasMetricRow) {
          await chrome.evaluate(`(() => {
            const st = document.createElement('style');
            st.id = 'duration-no-tnum-probe';
            st.textContent = '.dshc-card-metric[data-metric="duration"] .dshc-board-card-run, .dshc-card-metric[data-metric="duration"] .dshc-board-card-run::before, .dshc-card-metric[data-metric="duration"] .dshc-duration-value { font-variant-numeric: normal !important; font-feature-settings: normal !important; }';
            document.head.appendChild(st);
            return true;
          })()`)
          await sleep(40)
          const noTnum = await readMeasurement()
          const nCards = noTnum.cards
          if (takeShots && SHOT_IDS.has(id)) {
            const ntBottom = Math.max(...nCards.map((card) => card.rect.bottom))
            const ntHeight = Math.max(1, Math.min(noTnum.viewport.height, Math.ceil(ntBottom + 24)))
            const png = await chrome.screenshot({ clip: { x: 0, y: 0, width: widthCase.viewport, height: ntHeight, scale: 1 } })
            writeFileSync(resolve(outDir, 'shots', `${id}-no-tnum.png`), png)
          }
          const nDurations = nCards.map((card) => card.duration).filter(Boolean)
          const ntByLength = new Map()
          for (const d of nDurations) {
            const len = d.valueText.length
            if (!ntByLength.has(len)) ntByLength.set(len, { widths: [], rights: [], starts: [] })
            ntByLength.get(len).widths.push(d.rect.w)
            ntByLength.get(len).rights.push(d.rect.right)
            ntByLength.get(len).starts.push(d.firstCharInset)
          }
          const ntSorted = [...ntByLength.entries()].sort((a, b) => a[0] - b[0])
          const ntStable = ntSorted.length === Object.keys(NATURAL_WIDTH_BY_LEN).length &&
            ntSorted.every(([, group]) => spread(group.widths) <= 0.05 && spread(group.rights) <= 0.05)
          const hasWidthPlaceholder = nDurations.length === cards.length && nDurations.every((d) => d.placeholder !== '')
          report.noTnum[id] = {
            cardWidth: nCards[0]?.width ?? null,
            groups: ntSorted.map(([len, group]) => ({ len, widths: rangeText(group.widths), rights: rangeText(group.rights), starts: rangeText(group.starts) })),
            cards: nCards.map((card) => ({
              id: card.id,
              cardX: card.rect.x,
              cardY: card.rect.y,
              cardWidth: card.width,
              cardHeight: card.height,
              text: card.duration?.valueText ?? null,
              placeholder: card.duration?.placeholder ?? '',
              width: card.duration?.rect.w ?? null,
              right: card.duration?.rect.right ?? null,
              valueWidth: card.duration?.valueRect?.w ?? null,
              textWidth: card.duration?.textRect?.w ?? null,
              firstCharInset: card.duration?.firstCharInset ?? null,
              transform: card.duration?.transform ?? null,
              fontSize: card.duration?.fontSize ?? null,
            })),
          }
          if (hasWidthPlaceholder) {
            check(`${id} [无tnum比例字体回退] 同一占位档 width/right 恒定（右侧不抖）`, ntStable,
              ntSorted.map(([len, group]) => `${len}chars:W${Math.min(...group.widths).toFixed(2)}..${Math.max(...group.widths).toFixed(2)}/R${Math.min(...group.rights).toFixed(2)}..${Math.max(...group.rights).toFixed(2)}`).join(' '))
            const ntStarts = nDurations.map((d) => d.firstCharInset)
            check(`${id} [无tnum比例字体回退] 数字左起点恒定、不压缩、实际文本不超出占位`, ntStarts.every((n) => n !== null) && spread(ntStarts) <= 0.05 && nDurations.every((d) => d.transform === 'none' && d.valueTransform === 'none' && d.textRect !== null && d.valueRect !== null && d.textRect.w <= d.valueRect.w + 0.3 && !d.durationOverflow && !d.textOverflowPx),
              `inset=${Math.min(...ntStarts.map((n) => n ?? NaN)).toFixed(2)}..${Math.max(...ntStarts.map((n) => n ?? NaN)).toFixed(2)} transform=${[...new Set(nDurations.map((d) => d.transform))].join(',')} overflow=${nDurations.filter((d) => d.durationOverflow || d.textOverflowPx).length}`)
          }
        }

        report.scenarios[id] = {
          viewport: measured.viewport,
          dark: measured.dark,
          boardDensity: measured.boardDensity,
          widthCase: widthCase.name,
          cards: cards.map((card) => ({
            id: card.id,
            density: card.density,
            status: card.status,
            x: card.rect.x,
            y: card.rect.y,
            width: card.width,
            height: card.height,
            metricsWidth: card.metricsWidth,
            metricsGap: card.metricsGap,
            kinds: card.kinds,
            rowCount: card.rowCount,
            overlap: card.overlap,
            durationWidth: card.duration?.rect.w ?? null,
            durationRight: card.duration?.rect.right ?? null,
            durationHeight: card.duration?.rect.h ?? null,
            durationText: card.duration?.valueText ?? null,
            durationValueWidth: card.duration?.valueRect?.w ?? null,
            durationTextWidth: card.duration?.textRect?.w ?? null,
            durationRangeWidth: card.duration?.rangeRect?.w ?? null,
            placeholder: card.duration?.placeholder ?? '',
            valueDisplay: card.duration?.valueDisplay ?? '',
            ghostContent: card.duration?.ghostContent ?? '',
            ghostVisibility: card.duration?.ghostVisibility ?? '',
            textElIsValue: card.duration?.textElIsValue ?? null,
            firstCharX: card.duration?.firstChar?.x ?? null,
            firstCharInset: card.duration?.firstCharInset ?? null,
            lastCharRight: card.duration?.lastChar?.right ?? null,
            textAlign: card.duration?.textAlign ?? null,
            transform: card.duration?.transform ?? null,
            valueTransform: card.duration?.valueTransform ?? null,
            fontSize: card.duration?.fontSize ?? null,
            fontWeight: card.duration?.fontWeight ?? null,
            letterSpacing: card.duration?.letterSpacing ?? null,
            fontStretch: card.duration?.fontStretch ?? null,
            layoutSignature: card.layoutSignature,
            metrics: card.metrics.map((m) => ({ kind: m.kind, text: m.text, title: m.title, relX: m.relX, relY: m.relY, relRight: m.relRight, width: m.width, height: m.height })),
          })),
        }
        console.log(`[duration-width] ${id}: cards=${cards.length} rows=${[...new Set(cards.map((c) => c.rowCount))].join(',')} durW=${[...new Set(cards.map((c) => c.duration?.rect.w).filter(Boolean))].join(',')}`)
      }
    }
  }
} finally {
  await chrome.close()
}

report.checks.pass = checks.filter((c) => c.ok).length
report.checks.fail = checks.filter((c) => !c.ok).length
report.failures = checks.filter((c) => !c.ok)
report.chrome = chromeVersion
report.shots = takeShots ? [...SHOT_IDS].filter((id) => report.scenarios[id] !== undefined).map((id) => `shots/${id}.png`) : []
writeFileSync(resolve(outDir, 'result.json'), JSON.stringify(report, null, 2) + '\n')
const total = report.checks.pass + report.checks.fail
console.log(`[duration-width] ${report.checks.pass}/${total} checks passed → ${resolve(outDir, 'result.json')}`)
if (report.checks.fail > 0) {
  console.log('FAILURES:')
  for (const failure of report.failures.slice(0, 30)) console.log(' -', JSON.stringify(failure))
}
process.exit(report.checks.fail > 0 ? 1 : 0)
