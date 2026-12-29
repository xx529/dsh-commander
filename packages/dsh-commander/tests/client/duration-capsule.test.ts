/**
 * v0.5.41：任务卡计时胶囊固定数字位宽。
 * 单元层只做可复现的源码/样式契约断言；真实几何（外宽、相邻胶囊位置、裁剪/折行）
 * 由 Chrome 生产构建 harness `tests/client/harness/board-duration-width.mjs` 覆盖。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { durationTextFitScale, formatRunDurationCompact } from '../../src/client/board.ts'
import { STYLES } from '../../src/client/styles.ts'

const CLIENT_DIR = fileURLToPath(new URL('../../src/client/', import.meta.url))
const SOURCE = readFileSync(fileURLToPath(new URL('../../src/client/BoardPage.tsx', import.meta.url)), 'utf8')
const V41_START = STYLES.indexOf('v0.5.41 · 计时胶囊固定数字位宽')
const V41 = V41_START >= 0 ? STYLES.slice(V41_START) : ''

function cssBlock(css: string, selector: string): string {
  const head = `${selector} {`
  const start = css.indexOf(head)
  assert.ok(start >= 0, `missing block ${head}`)
  const open = start + head.length - 1
  const close = css.indexOf('}', open + 1)
  assert.ok(close > open, `unterminated block ${head}`)
  return css.slice(open + 1, close)
}

test('formatRunDurationCompact：同一计时生命周期内的 1/2、9→10 与 59:59→1:00:00 序列', () => {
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
    [35_999_000, '9:59:59'],
    [36_000_000, '10:00:00'],
    [359_999_000, '99:59:59'],
    [3_599_999_000, '999:59:59'],
  ]
  for (const [ms, expected] of cases) assert.equal(formatRunDurationCompact(ms), expected)
  // 计时语义/秒级向下取整边界保持不变（非格式改造）。
  assert.equal(formatRunDurationCompact(999), '0:00')
  assert.equal(formatRunDurationCompact(60_999), '1:00')
  assert.equal(formatRunDurationCompact(Number.NaN), '0:00')
})

test('durationTextFitScale：≤5 字符不缩放，多出的小时位按比例压回 4.5 数字位槽', () => {
  assert.equal(durationTextFitScale('0:01'), 1)
  assert.equal(durationTextFitScale('30:31'), 1)
  assert.equal(durationTextFitScale('0:00'), 1)
  const cases = ['1:00:00', '9:59:59', '10:00:00', '99:59:59', '999:59:59', '1000:00:00', '99999:59:59']
  const scales = cases.map((text) => durationTextFitScale(text))
  for (let i = 0; i < cases.length; i += 1) {
    const text = cases[i]!
    const scale = scales[i]!
    const digits = [...text].filter((char) => char >= '0' && char <= '9').length
    const colons = text.length - digits
    assert.ok(scale > 0 && scale < 1, `${text} should scale`)
    assert.ok((digits + colons * 0.51) * scale <= 4.5 + 1e-9, `${text} fits in the fixed slot`)
  }
  assert.ok(scales.every((value, index) => index === 0 || value <= scales[index - 1]!), 'more hour digits only get narrower')
  assert.ok(Math.abs(scales[0]! - 0.7467607973421927) < 1e-12)
  assert.ok(Math.abs(durationTextFitScale('1000:00:00') - 0.49839246119733926) < 1e-12)
})

test('v0.5.41 写入了固定计时槽位且不改原始计时格式、刷新频率、tooltip 语义', () => {
  assert.ok(V41_START >= 0, 'v0.5.41 CSS section missing')
  const metrics = SOURCE.slice(SOURCE.indexOf('function BoardCardMetrics'), SOURCE.indexOf('function BoardWorkspaceMultiSelect'))
  assert.match(metrics, /formatRunDurationCompact\(elapsed\)/u)
  assert.match(metrics, /<span className="dshc-duration-slot">[\s\S]{0,240}className="dshc-duration-text"[\s\S]{0,180}\{durationText\}<\/span>[\s\S]{0,20}<\/span>/u)
  assert.match(metrics, /durationTextFitScale\(durationText\)/u)
  assert.match(metrics, /style=\{\{ transform: `scaleX\(\$\{String\(durationTextFitScale\(durationText\)\)\}\)` \}\}/u)
  assert.match(metrics, /valueClassName="dshc-board-card-run"/u)
  assert.match(metrics, /title=\{t\('board\.card\.durationHint', \{ duration: formatRunDuration\(elapsed, t\) \}\)\}/u)
  assert.match(metrics, /dataRunning=\{ticking \? 'true' : 'false'\}/u)
  assert.match(metrics, /setInterval\(\(\) => \{ setNow\(Date\.now\(\)\) \}, 1_000\)/u)
  // 占位符只来自 CSS ::before，不是 JSX 文本节点，duration 的 textContent 仍是纯时间。
  assert.equal(metrics.includes('00:00'), false)
  assert.equal(SOURCE.includes('dshc-duration-ghost'), false)
})

test('v0.5.41 计时槽位由隐藏 00:00 占位固定为 5 字符宽，长时数字右对齐缩放回槽位', () => {
  const slot = cssBlock(V41, ".dshc-card-metric[data-metric='duration'] .dshc-duration-slot")
  assert.match(slot, /position:\s*relative;/u)
  assert.match(slot, /display:\s*inline-block;/u)
  assert.match(slot, /flex:\s*none;/u)
  assert.match(slot, /line-height:\s*16px;/u)
  assert.match(slot, /white-space:\s*nowrap;/u)
  const before = cssBlock(V41, ".dshc-card-metric[data-metric='duration'] .dshc-duration-slot::before")
  assert.match(before, /content:\s*'00:00';/u)
  assert.match(before, /display:\s*block;/u)
  assert.match(before, /visibility:\s*hidden;/u)
  assert.match(before, /pointer-events:\s*none;/u)
  const text = cssBlock(V41, ".dshc-card-metric[data-metric='duration'] .dshc-duration-text")
  assert.match(text, /position:\s*absolute;/u)
  assert.match(text, /top:\s*0;/u)
  assert.match(text, /right:\s*0;/u)
  assert.match(text, /display:\s*inline-block;/u)
  assert.match(text, /width:\s*max-content;/u)
  assert.match(text, /text-align:\s*right;/u)
  assert.match(text, /white-space:\s*nowrap;/u)
  assert.match(text, /overflow:\s*visible;/u)
  assert.match(text, /text-overflow:\s*clip;/u)
  assert.match(text, /transform-origin:\s*right center;/u)
})

test('v0.5.41 使用 tabular-nums + tnum，且无收缩/ellipsis 裁剪；原胶囊视觉参数不变', () => {
  assert.match(V41, /\.dshc-board-card-run \{\s*font-variant-numeric:\s*tabular-nums;\s*font-feature-settings:\s*'tnum' 1;\s*\}/u)
  assert.match(V41, /\.dshc-card-metric\[data-metric='duration'\] \{ flex: 0 0 auto; \}/u)
  assert.match(V41, /\.dshc-card-metric\[data-metric='duration'\] \.dshc-board-card-run \{ flex: none; \}/u)
  const clipOverride = V41.slice(V41.indexOf('旧的运行角标规则用了可收缩 + ellipsis'))
  assert.match(clipOverride, /min-width:\s*0;/u)
  assert.match(clipOverride, /overflow:\s*visible;/u)
  assert.match(clipOverride, /text-overflow:\s*clip;/u)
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
  // 原 v0.5.28 的「duration 值颜色」仍存在。
  assert.ok(STYLES.includes(".dshc-card-metric[data-metric='duration'] .dshc-card-metric-value { color: var(--dsw-alias-label-secondary); }"))
})
