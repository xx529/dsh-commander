#!/usr/bin/env node
/**
 * 任务卡计时胶囊真实宽度 harness（Chrome CDP；jsdom 只负责搭真实 lib/client.js 的页面）。
 *
 * 覆盖：1/2 等字形差异、0:09→0:10、9:59→10:00、59:59→1:00:00、小时位数进位
 * （9:59:59→10:00:00 / 99:59:59→999:59:59）、截图原值 30:31→30:32；
 * 明暗主题 × 1440/1024 自然宽 + 252/220/196/164 强制窄卡 × detailed/compact 密度。
 * 断言：计时胶囊外宽恒定、右对齐末位稳定、相邻胶囊位置不位移、不重叠/裁剪/溢出、
 * 行签名不随计时值改变、文本/无障碍标题与指标顺序保持。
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
  { id: 'd-095959', text: '9:59:59', ms: 35_999_000 },
  { id: 'd-100000', text: '10:00:00', ms: 36_000_000 },
  { id: 'd-995959', text: '99:59:59', ms: 359_999_000 },
  { id: 'd-9995959', text: '999:59:59', ms: 3_599_999_000 },
]
const EXPECTED_BY_ID = new Map(DURATIONS.map((entry) => [entry.id, entry.text]))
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
const fixtureHash = createHash('sha256').update(readFileSync(clientPath)).digest('hex')
const report = {
  at: new Date().toISOString(),
  clientPath,
  clientSha256: fixtureHash,
  html: htmlPath,
  htmlCompact: htmlCompactPath,
  expected: Object.fromEntries(DURATIONS.map((entry) => [entry.id, entry.text])),
  scenarios: {},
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
    const yRows = [...new Set(items.map((item) => item.relY))].sort((a, b) => a - b);
    const duration = metrics.find((el) => el.dataset.metric === 'duration') ?? null;
    let durationInfo = null;
    if (duration !== null) {
      const value = duration.querySelector(':scope > .dshc-card-metric-value');
      const slot = value?.querySelector('.dshc-duration-slot') ?? null;
      const text = value?.querySelector('.dshc-duration-text') ?? null;
      const valueRect = value ? rectOf(value) : null;
      const slotRect = slot ? rectOf(slot) : null;
      const textRect = text ? rectOf(text) : null;
      const valueStyle = value ? getComputedStyle(value) : null;
      const textStyle = text ? getComputedStyle(text) : null;
      const slotStyle = slot ? getComputedStyle(slot) : null;
      const beforeStyle = slot ? getComputedStyle(slot, '::before') : null;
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
      const last = chars[chars.length - 1] ?? null;
      durationInfo = {
        rect: rectOf(duration),
        relX: round(duration.getBoundingClientRect().x - cardRect.x),
        relY: round(duration.getBoundingClientRect().y - cardRect.y),
        valueText: value?.textContent ?? '',
        valueRect,
        slotRect,
        textRect,
        textAlign: textStyle?.textAlign ?? '',
        whiteSpace: textStyle?.whiteSpace ?? '',
        overflow: textStyle?.overflow ?? '',
        textOverflow: textStyle?.textOverflow ?? '',
        transform: textStyle?.transform ?? '',
        transformOrigin: textStyle?.transformOrigin ?? '',
        slotDisplay: slotStyle?.display ?? '',
        ghostContent: beforeStyle?.content ?? '',
        ghostVisibility: beforeStyle?.visibility ?? '',
        ghostPointerEvents: beforeStyle?.pointerEvents ?? '',
        fontVariantNumeric: valueStyle?.fontVariantNumeric ?? '',
        fontFeatureSettings: valueStyle?.fontFeatureSettings ?? '',
        durationOverflow: duration.scrollWidth > duration.clientWidth + 1,
        valueOverflow: value ? value.scrollWidth > value.clientWidth + 1 : true,
        slotOverflow: slot ? slot.scrollWidth > slot.clientWidth + 1 : true,
        textOverflowPx: text ? text.scrollWidth > text.clientWidth + 1 : true,
        chars,
        lastChar: last,
        afterText: duration.textContent ?? '',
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
      scrollWidth: card.scrollWidth,
      clientWidth: card.clientWidth,
      overflowX: card.scrollWidth > card.clientWidth + 1,
      metrics: items,
      kinds,
      overlap: round(overlap),
      rowCount: yRows.length,
      rows: yRows,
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
let baselineDurationWidth = null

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

        if (density === 'detailed') {
          const durations = cards.map((card) => card.duration).filter(Boolean)
          const widths = durations.map((d) => d.rect.w)
          const widthsSpread = spread(widths)
          const heights = cards.map((card) => card.rect.h)
          const cardWidthSpread = spread(cards.map((card) => card.width))
          check(`${id} 渲染 ${DURATIONS.length} 张 detailed 卡且主题/宽度正确`,
            cards.length === DURATIONS.length && cards.every((card) => card.density === 'detailed') && measured.dark === (theme === 'dark'),
            `cards=${cards.length} density=${measured.boardDensity} dark=${measured.dark} width=${cards[0]?.width}`)
          check(`${id} 页面/卡片/胶囊无横向溢出`, measured.viewport.scrollWidth <= measured.viewport.width + 1 && cards.every((card) => !card.overflowX && card.metrics.every((m) => !m.itemOverflow)),
            `doc=${measured.viewport.scrollWidth}/${measured.viewport.width} cardOverflow=${cards.filter((card) => card.overflowX).length} itemOverflow=${cards.flatMap((card) => card.metrics.filter((m) => m.itemOverflow)).length}`)
          check(`${id} 计时文本逐项等于期望格式`, durations.every((d, i) => d.valueText === EXPECTED_BY_ID.get(cards[i].id) && d.afterText === d.valueText),
            durations.map((d, i) => `${cards[i].id}:${d.valueText}`).join(' '))
          check(`${id} 计时胶囊外宽跨全部值恒定`, widthsSpread <= 0.05,
            `min=${Math.min(...widths).toFixed(3)} max=${Math.max(...widths).toFixed(3)} spread=${widthsSpread.toFixed(3)}`)
          if (baselineDurationWidth === null) baselineDurationWidth = widths[0]
          check(`${id} 计时胶囊外宽与全场景基准一致`, widths.every((w) => Math.abs(w - baselineDurationWidth) <= 0.05), `base=${baselineDurationWidth} actual=${widths[0]}`)
          check(`${id} 相邻胶囊跨全部计时值不位移`, cards.every((card) => {
            return ['steps', 'tokens', 'context', 'priority'].every((kind) => {
              const xs = cards.map((c) => c.metrics.find((m) => m.kind === kind)).filter(Boolean).map((m) => m.relX)
              const ys = cards.map((c) => c.metrics.find((m) => m.kind === kind)).filter(Boolean).map((m) => m.relY)
              return xs.length === cards.length && spread(xs) <= 0.05 && spread(ys) <= 0.05
            })
          }), `stepsX=${spread(cards.map((c) => c.metrics.find((m) => m.kind === 'steps')?.relX ?? 0)).toFixed(3)} tokensX=${spread(cards.map((c) => c.metrics.find((m) => m.kind === 'tokens')?.relX ?? 0)).toFixed(3)}`)
          check(`${id} 行签名与行数跨全部计时值恒定（无动态折行）`, new Set(cards.map((card) => card.layoutSignature)).size === 1 && spread(cards.map((card) => card.rowCount)) === 0,
            `signatures=${new Set(cards.map((card) => card.layoutSignature)).size} rows=${[...new Set(cards.map((card) => card.rowCount))].join(',')}`)
          check(`${id} 计时胶囊内文字右对齐、不裁剪、不溢出`, durations.every((d) => d.textAlign === 'right' && d.whiteSpace === 'nowrap' && d.overflow === 'visible' && d.textOverflow === 'clip' && !d.durationOverflow && !d.valueOverflow && !d.slotOverflow && !d.textOverflowPx && d.lastChar !== null && d.textRect !== null && d.lastChar.right <= d.textRect.right + 0.3 && d.lastChar.x >= d.textRect.x - 0.3),
            `align=${durations[0]?.textAlign} ws=${durations[0]?.whiteSpace} overflow=${durations[0]?.overflow} textOverflow=${durations[0]?.textOverflow} flags=${durations.filter((d) => d.durationOverflow || d.valueOverflow || d.slotOverflow || d.textOverflowPx).length}`)
          check(`${id} 等宽数字特性已生效且占位符为隐藏 5 字符槽`, durations.every((d) => d.fontVariantNumeric.includes('tabular-nums') && d.fontFeatureSettings.includes('tnum') && d.ghostContent.includes('00:00') && d.ghostVisibility === 'hidden' && d.ghostPointerEvents === 'none' && (d.slotDisplay === 'inline-block' || d.slotDisplay === 'block')),
            `fvn=${durations[0]?.fontVariantNumeric} features=${durations[0]?.fontFeatureSettings} ghost=${durations[0]?.ghostContent}/${durations[0]?.ghostVisibility} slotDisplay=${durations[0]?.slotDisplay}`)
          check(`${id} 长时数字以右端为原点缩放回固定槽（≤5 字符不压缩）`, durations.every((d) => {
            const long = d.valueText.length > 5
            const scaleText = d.transform === '' || d.transform === 'none' ? 1 : Number((d.transform.match(/^matrix\(([-0-9.e]+),/u) ?? ['', '1'])[1])
            return d.slotRect !== null && d.textRect !== null && d.textRect.right <= d.slotRect.right + 0.35 && d.textRect.x >= d.slotRect.x - 0.35 && (long ? scaleText < 1 : scaleText === 1)
          }), `len7=${durations.find((d) => d.valueText === '1:00:00')?.transform} len5=${durations.find((d) => d.valueText === '30:31')?.transform}`)
          const rights = durations.map((d) => d.lastChar?.right ?? 0)
          const lastWidth1 = durations.find((d, i) => cards[i].id === 'd-0001')?.lastChar?.width ?? 0
          const lastWidth2 = durations.find((d, i) => cards[i].id === 'd-0002')?.lastChar?.width ?? 0
          check(`${id} 末位数字右缘稳定，1/2 字形等宽`, durations.every((d) => d.lastChar !== null) && spread(rights) <= 0.05 && Math.abs(lastWidth1 - lastWidth2) <= 0.05 && lastWidth1 > 0,
            `rightSpread=${spread(rights).toFixed(3)} width1=${lastWidth1} width2=${lastWidth2}`)
          check(`${id} 无胶囊重叠、指标顺序不变、图标/文字垂直居中`, cards.every((card) => card.overlap === 0 && card.kinds.join(',') === 'duration,steps,tokens,context,priority' && (() => { const iconCy = card.metrics[0]?.iconCy; const textRect = card.duration?.textRect ?? null; const textMid = textRect ? (textRect.y + textRect.h / 2) : null; return iconCy !== null && iconCy !== undefined && textMid !== null && Math.abs((card.rect.y + iconCy) - textMid) <= 0.75 })()),
            `overlap=${Math.max(...cards.map((c) => c.overlap))} kinds=${cards[0]?.kinds.join(',')}`)
          check(`${id} tooltip/aria 与既有语义保持`, durations.every((d, i) => { const metric = cards[i].metrics.find((m) => m.kind === 'duration'); return metric !== undefined && metric.title === metric.aria && metric.title.startsWith('运行时长 ') }) && cards.every((card) => card.metrics.every((m) => m.title !== '' && m.title === m.aria)),
            cards[0]?.metrics.find((m) => m.kind === 'duration')?.title ?? '')
          check(`${id} 卡片高度不随计时值变化`, spread(heights) <= 0.05 && cardWidthSpread <= 0.05, `height=${heights[0]} spread=${spread(heights).toFixed(3)} cardWspread=${cardWidthSpread.toFixed(3)}`)
        } else {
          check(`${id} 渲染 ${DURATIONS.length} 张 compact 卡`, cards.length === DURATIONS.length && cards.every((card) => card.density === 'compact'), `cards=${cards.length} density=${measured.boardDensity}`)
          check(`${id} compact 既有结构不渲染指标带且无溢出`, cards.every((card) => card.metrics.length === 0 && !card.overflowX) && measured.viewport.scrollWidth <= measured.viewport.width + 1,
            `metrics=${[...new Set(cards.map((c) => c.metrics.length))].join(',')} doc=${measured.viewport.scrollWidth}/${measured.viewport.width}`)
        }

        if (takeShots && SHOT_IDS.has(id)) {
          // 页面视口高度固定得足够大以容纳全部 14 张卡；截图裁到卡片实际底部，避免证据图下方大段空白。
          const lastBottom = Math.max(...cards.map((card) => card.rect.bottom))
          const shotHeight = Math.max(1, Math.min(measured.viewport.height, Math.ceil(lastBottom + 24)))
          const png = await chrome.screenshot({ clip: { x: 0, y: 0, width: widthCase.viewport, height: shotHeight, scale: 1 } })
          writeFileSync(resolve(outDir, 'shots', `${id}.png`), png)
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
            kinds: card.kinds,
            rowCount: card.rowCount,
            overlap: card.overlap,
            durationWidth: card.duration?.rect.w ?? null,
            durationHeight: card.duration?.rect.h ?? null,
            durationText: card.duration?.valueText ?? null,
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
