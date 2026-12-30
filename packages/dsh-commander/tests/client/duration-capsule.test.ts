/**
 * v0.5.44：任务卡计时胶囊按「当前文本占位长度」预设固定宽度 + 数字左靠。
 * 单元层做格式/占位 helper/源码/CSS 契约；Chrome 真实几何（同档 width/right 恒定、
 * 左起点恒定、跨档阶梯、无缩放/裁剪，含比例字体回退）由
 * `tests/client/harness/board-duration-width.mjs` 覆盖。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { durationWidthPlaceholder, formatRunDurationCompact } from '../../src/client/board.ts'
import { STYLES } from '../../src/client/styles.ts'

const SOURCE = readFileSync(fileURLToPath(new URL('../../src/client/BoardPage.tsx', import.meta.url)), 'utf8')
const BOARD_SOURCE = readFileSync(fileURLToPath(new URL('../../src/client/board.ts', import.meta.url)), 'utf8')
const V44_START = STYLES.indexOf('v0.5.44 · 计时胶囊按文本占位长度预设固定宽')
const V44_END = STYLES.indexOf('\n/*', V44_START)
const V44 = V44_START >= 0 ? STYLES.slice(V44_START, V44_END >= 0 ? V44_END : undefined) : ''
const V44_RULES = V44.replace(/\/\*[\s\S]*?\*\//gu, '')

function cssBlock(css: string, selector: string): string {
  const head = `${selector} {`
  const start = css.indexOf(head)
  assert.ok(start >= 0, `missing block ${head}`)
  const open = start + head.length - 1
  const close = css.indexOf('}', open + 1)
  assert.ok(close > open, `unterminated block ${head}`)
  return css.slice(open + 1, close)
}

test('formatRunDurationCompact：1/2、9→10、59:59→1:00:00、小时/100h 进位与 1:06:49 输出不变', () => {
  const cases: Array<[number, string]> = [
    [1_000, '0:01'],
    [2_000, '0:02'],
    [9_000, '0:09'],
    [10_000, '0:10'],
    [599_000, '9:59'],
    [600_000, '10:00'],
    [3_599_000, '59:59'],
    [3_600_000, '1:00:00'],
    [4_009_000, '1:06:49'],
    [4_271_000, '1:11:11'],
    [31_728_000, '8:48:48'],
    [35_999_000, '9:59:59'],
    [36_000_000, '10:00:00'],
    [40_271_000, '11:11:11'],
    [319_728_000, '88:48:48'],
    [359_999_000, '99:59:59'],
    [360_000_000, '100:00:00'],
    [3_599_999_000, '999:59:59'],
    [3_600_000_000, '1000:00:00'],
  ]
  for (const [ms, expected] of cases) assert.equal(formatRunDurationCompact(ms), expected)
  assert.equal(formatRunDurationCompact(999), '0:00')
  assert.equal(formatRunDurationCompact(60_999), '1:00')
  assert.equal(formatRunDurationCompact(Number.NaN), '0:00')
})

test('durationWidthPlaceholder：数字→最宽占位 4、保留冒号，同占位长度恒等长，跨档再增长', () => {
  const cases: Array<[string, string]> = [
    ['0:01', '4:44'],
    ['9:59', '4:44'],
    ['10:00', '44:44'],
    ['59:59', '44:44'],
    ['1:06:49', '4:44:44'],
    ['9:59:59', '4:44:44'],
    ['10:00:00', '44:44:44'],
    ['99:59:59', '44:44:44'],
    ['100:00:00', '444:44:44'],
    ['999:59:59', '444:44:44'],
    ['1000:00:00', '4444:44:44'],
  ]
  for (const [input, expected] of cases) {
    assert.equal(durationWidthPlaceholder(input), expected)
    assert.equal(input.length, expected.length)
    assert.equal((expected.match(/:/gu) ?? []).length, (input.match(/:/gu) ?? []).length)
  }
  assert.equal(durationWidthPlaceholder(durationWidthPlaceholder('1:06:49')), '4:44:44')
  assert.equal(BOARD_SOURCE.includes('durationWidthPlaceholder'), true)
})

test('v0.5.44 源码：不压字/不缩放；隐藏占位只作 data 属性，数字回归左对齐内层文本', () => {
  assert.ok(V44_START >= 0, 'v0.5.44 CSS section missing')
  assert.equal(STYLES.includes('dshc-duration-slot'), false)
  assert.equal(STYLES.includes('dshc-duration-text'), false)
  assert.equal(STYLES.includes('durationTextFitScale'), false)
  assert.equal(BOARD_SOURCE.includes('durationTextFitScale'), false)
  assert.equal(SOURCE.includes('durationTextFitScale'), false)
  assert.equal(SOURCE.includes('scaleX('), false)
  const metrics = SOURCE.slice(SOURCE.indexOf('function BoardCardMetrics'), SOURCE.indexOf('function BoardWorkspaceMultiSelect'))
  assert.match(metrics, /formatRunDurationCompact\(elapsed\)/u)
  assert.match(metrics, /value=\{<span className="dshc-duration-value">\{durationText\}<\/span>\}/u)
  assert.match(metrics, /valuePlaceholder=\{durationWidthPlaceholder\(durationText\)\}/u)
  assert.match(SOURCE, /data-duration-placeholder=\{valuePlaceholder\}/u)
  assert.match(SOURCE, /value:\s*ReactNode/u)
  assert.match(SOURCE, /valuePlaceholder\?:\s*string/u)
  assert.match(metrics, /valueClassName="dshc-board-card-run"/u)
  assert.match(metrics, /ariaLabel=\{t\('board\.card\.durationHint', \{ duration: formatRunDuration\(elapsed, t\) \}\)\}/u)
  assert.match(metrics, /dataRunning=\{ticking \? 'true' : 'false'\}/u)
  assert.match(metrics, /setInterval\(\(\) => \{ setNow\(Date\.now\(\)\) \}, 1_000\)/u)
})

test('v0.5.44 CSS：同格隐藏占位固定档宽、真实数字左对齐不压缩，无固定 px 宽/transform/裁剪', () => {
  assert.doesNotMatch(V44_RULES, /\btransform\s*:/u)
  assert.doesNotMatch(V44_RULES, /(?<![-\w])width\s*:/u)
  assert.doesNotMatch(V44_RULES, /content:\s*['"]/u)
  const value = cssBlock(V44_RULES, ".dshc-card-metric[data-metric='duration'] .dshc-board-card-run")
  assert.match(value, /display:\s*inline-grid;/u)
  assert.match(value, /align-items:\s*center;/u)
  assert.match(value, /justify-items:\s*start;/u)
  assert.match(value, /flex:\s*none;/u)
  assert.match(value, /gap:\s*0;/u)
  assert.match(value, /min-width:\s*max-content;/u)
  assert.match(value, /overflow:\s*visible;/u)
  assert.match(value, /font-variant-numeric:\s*tabular-nums;/u)
  assert.match(value, /font-feature-settings:\s*'tnum' 1;/u)
  assert.match(value, /text-align:\s*left;/u)
  assert.match(value, /white-space:\s*nowrap;/u)
  const before = cssBlock(V44_RULES, ".dshc-card-metric[data-metric='duration'] .dshc-board-card-run::before")
  assert.match(before, /content:\s*attr\(data-duration-placeholder\);/u)
  assert.match(before, /grid-area:\s*1 \/ 1;/u)
  assert.match(before, /visibility:\s*hidden;/u)
  assert.match(before, /pointer-events:\s*none;/u)
  assert.match(before, /white-space:\s*nowrap;/u)
  const text = cssBlock(V44_RULES, ".dshc-card-metric[data-metric='duration'] .dshc-duration-value")
  assert.match(text, /grid-area:\s*1 \/ 1;/u)
  assert.match(text, /justify-self:\s*start;/u)
  assert.match(text, /min-width:\s*0;/u)
  assert.match(text, /overflow:\s*visible;/u)
  assert.match(text, /text-align:\s*left;/u)
  assert.match(text, /text-overflow:\s*clip;/u)
  assert.match(text, /white-space:\s*nowrap;/u)
  // 基础视觉规则（圆角/内边距/字号/颜色/边框/高）保持。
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
