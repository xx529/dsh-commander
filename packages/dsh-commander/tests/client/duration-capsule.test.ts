/**
 * v0.5.43：任务卡计时胶囊自然宽度 + 数字左靠（撤销 v0.5.41 的 scaleX 压缩方案）。
 * 单元层做可复现的格式/源码/样式契约断言；真实几何（无缩放、自适应外宽、
 * 文本起点稳定、相邻胶囊不挤压/无重叠）由 Chrome 生产构建 harness
 * `tests/client/harness/board-duration-width.mjs` 覆盖。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { formatRunDurationCompact } from '../../src/client/board.ts'
import { STYLES } from '../../src/client/styles.ts'

const SOURCE = readFileSync(fileURLToPath(new URL('../../src/client/BoardPage.tsx', import.meta.url)), 'utf8')
const BOARD_SOURCE = readFileSync(fileURLToPath(new URL('../../src/client/board.ts', import.meta.url)), 'utf8')
const V43_START = STYLES.indexOf('v0.5.43 · 计时胶囊自然宽度与数字左靠')
const V43_END = STYLES.indexOf('\n/*', V43_START)
const V43 = V43_START >= 0 ? STYLES.slice(V43_START, V43_END >= 0 ? V43_END : undefined) : ''
const V43_RULES = V43.replace(/\/\*[\s\S]*?\*\//gu, '')

function cssBlock(css: string, selector: string): string {
  const head = `${selector} {`
  const start = css.indexOf(head)
  assert.ok(start >= 0, `missing block ${head}`)
  const open = start + head.length - 1
  const close = css.indexOf('}', open + 1)
  assert.ok(close > open, `unterminated block ${head}`)
  return css.slice(open + 1, close)
}

test('formatRunDurationCompact：1/2、9→10、59:59→1:00:00、1:06:49 与小时进位序列保持不变', () => {
  const cases: Array<[number, string]> = [
    [0, '0:00'],
    [1_000, '0:01'],
    [2_000, '0:02'],
    [9_000, '0:09'],
    [10_000, '0:10'],
    [599_000, '9:59'],
    [600_000, '10:00'],
    [1_831_000, '30:31'],
    [1_832_000, '30:32'],
    [3_599_000, '59:59'],
    [3_600_000, '1:00:00'],
    [4_009_000, '1:06:49'],
    [35_999_000, '9:59:59'],
    [36_000_000, '10:00:00'],
    [359_999_000, '99:59:59'],
    [3_599_999_000, '999:59:59'],
  ]
  for (const [ms, expected] of cases) assert.equal(formatRunDurationCompact(ms), expected)
  // 计时语义/秒级向下取整边界没有改动（不是格式改造）。
  assert.equal(formatRunDurationCompact(999), '0:00')
  assert.equal(formatRunDurationCompact(60_999), '1:00')
  assert.equal(formatRunDurationCompact(Number.NaN), '0:00')
})

test('v0.5.43 已移除 v0.5.41 的固定槽、隐藏占位与 durationTextFitScale/scaleX', () => {
  assert.ok(V43_START >= 0, 'v0.5.43 CSS section missing')
  assert.equal(STYLES.includes('dshc-duration-slot'), false)
  assert.equal(STYLES.includes('dshc-duration-text'), false)
  assert.equal(STYLES.includes('durationTextFitScale'), false)
  assert.equal(BOARD_SOURCE.includes('durationTextFitScale'), false)
  assert.equal(SOURCE.includes('durationTextFitScale'), false)
  assert.equal(SOURCE.includes('dshc-duration-slot'), false)
  assert.equal(SOURCE.includes('scaleX('), false)
  // 规则区（去注释）不能有固定宽度/绝对定位/横向变换/隐藏占位。
  assert.doesNotMatch(V43_RULES, /\btransform\s*:/u)
  assert.doesNotMatch(V43_RULES, /\bposition\s*:\s*absolute/u)
  assert.doesNotMatch(V43_RULES, /::before/u)
  assert.doesNotMatch(V43_RULES, /\bcontent\s*:/u)
  assert.doesNotMatch(V43_RULES, /(?<![-\w])width\s*:/u)
})

test('v0.5.43 计时值回归直接文本：不改原始计时格式、刷新频率、tooltip 与无障碍语义', () => {
  const metrics = SOURCE.slice(SOURCE.indexOf('function BoardCardMetrics'), SOURCE.indexOf('function BoardWorkspaceMultiSelect'))
  assert.match(metrics, /formatRunDurationCompact\(elapsed\)/u)
  assert.match(metrics, /<BoardMetric\s+key="duration"[\s\S]{0,180}kind="duration"[\s\S]{0,120}value=\{durationText\}/u)
  assert.equal(metrics.includes('<span className="dshc-duration-slot">'), false)
  assert.equal(metrics.includes('style={{ transform'), false)
  assert.match(metrics, /valueClassName="dshc-board-card-run"/u)
  assert.match(metrics, /title=\{t\('board\.card\.durationHint', \{ duration: formatRunDuration\(elapsed, t\) \}\)\}/u)
  assert.match(metrics, /dataRunning=\{ticking \? 'true' : 'false'\}/u)
  assert.match(metrics, /setInterval\(\(\) => \{ setNow\(Date\.now\(\)\) \}, 1_000\)/u)
})

test('v0.5.43 胶囊内容自适应且左对齐：不 shrink、不裁剪/省略号，tabular-nums 保持单字等宽', () => {
  const duration = cssBlock(V43_RULES, ".dshc-card-metric[data-metric='duration']")
  assert.match(duration, /flex:\s*0 0 auto;/u)
  const value = cssBlock(V43_RULES, ".dshc-card-metric[data-metric='duration'] .dshc-board-card-run")
  assert.match(value, /flex:\s*none;/u)
  assert.match(value, /min-width:\s*max-content;/u)
  assert.match(value, /overflow:\s*visible;/u)
  assert.match(value, /text-align:\s*left;/u)
  assert.match(value, /text-overflow:\s*clip;/u)
  assert.match(value, /white-space:\s*nowrap;/u)
  assert.match(value, /font-feature-settings:\s*'tnum' 1;/u)
  assert.match(value, /font-variant-numeric:\s*tabular-nums;/u)
  // 基础 v0.5.28 的圆角/内边距/字号/高度/颜色/边框仍保持。
  for (const fragment of [
    '.dshc-card-metric[data-metric=\'duration\'] { --dshc-metric-accent: var(--dsw-alias-label-tertiary); }',
    'height: 20px;',
    'padding: 0 3px;',
    'border-radius: 6px;',
    'gap: 3px;',
    'font-size: 10.5px;',
    'line-height: 16px;',
  ]) assert.ok(STYLES.includes(fragment), `missing existing visual rule: ${fragment}`)
  assert.ok(STYLES.includes(".dshc-card-metric[data-metric='duration'] .dshc-card-metric-value { color: var(--dsw-alias-label-secondary); }"))
})
