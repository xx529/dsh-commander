/**
 * v0.5.28 看板视觉优化：body 指标带、优先级、tokens 新图标与 review panel。
 * 样式断言只取追加的 v0.5.28 段，避免被同文件上方旧规则的 first-match 误导。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { STYLES } from '../../src/client/styles.ts'

const CLIENT_DIR = fileURLToPath(new URL('../../src/client/', import.meta.url))
const SOURCE = readFileSync(fileURLToPath(new URL('../../src/client/BoardPage.tsx', import.meta.url)), 'utf8')
const V28_START = STYLES.indexOf('/* v0.5.28 看板视觉优化')
const V28 = V28_START >= 0 ? STYLES.slice(V28_START) : ''

function block(css: string, selector: string): string {
  const head = `${selector} {`
  const start = css.indexOf(head)
  assert.ok(start >= 0, `missing block ${head}`)
  const open = start + head.length - 1
  const close = css.indexOf('}', open + 1)
  assert.ok(close > open, `unterminated block ${head}`)
  return css.slice(open + 1, close)
}

test('v0.5.28 overrides title/identity/card spacing with the new type scale', () => {
  assert.ok(V28_START >= 0, 'v0.5.28 CSS section missing')
  const title = block(V28, '.dshc-board-card-title')
  assert.match(title, /font-size:\s*15px;/u)
  assert.match(title, /line-height:\s*20px;/u)
  assert.match(title, /font-weight:\s*600;/u)
  // 标题必须自然换行：不能再用 balance/pretty 强制配平两行（v0.5.52 修复）。
  assert.doesNotMatch(title, /text-wrap:\s*(?:balance|pretty)/u)
  const css = STYLES.replace(/\/\*[\s\S]*?\*\//g, '')
  assert.equal(/text-wrap\s*:\s*(?:balance|pretty)/u.test(css), false, 'no title/card rule may force balanced wrapping')
  const card = block(V28, '.dshc-board-card')
  assert.match(card, /padding:\s*12px;/u)
  assert.match(card, /gap:\s*6px;/u)
  const identity = block(V28, '.dshc-board-card-identity-text')
  assert.match(identity, /font-size:\s*12px;/u)
  assert.match(identity, /line-height:\s*18px;/u)
  assert.match(identity, /font-weight:\s*500;/u)
})

test('v0.5.28 metric chips use the compact tint capsule spec', () => {
  const strip = block(V28, '.dshc-card-metrics')
  assert.match(strip, /display:\s*flex;/u)
  assert.match(strip, /flex-wrap:\s*wrap;/u)
  assert.match(strip, /gap:\s*3px;/u)
  assert.match(strip, /font-size:\s*10\.5px;/u)
  assert.match(strip, /font-weight:\s*500;/u)
  assert.match(strip, /font-variant-numeric:\s*tabular-nums;/u)
  const chip = block(V28, '.dshc-card-metric')
  assert.match(chip, /height:\s*20px;/u)
  assert.match(chip, /padding:\s*0 3px;/u)
  assert.match(chip, /border-radius:\s*6px;/u)
  assert.match(chip, /gap:\s*3px;/u)
  assert.match(chip, /align-items:\s*center;/u)
  assert.match(chip, /border:\s*1px solid color-mix\(in srgb, var\(--dshc-metric-accent\) 16%, var\(--dsw-alias-border-l1\)\);/u)
  assert.match(chip, /background:\s*color-mix\(in srgb, var\(--dshc-metric-accent\) 7%, transparent\);/u)
  const value = block(V28, '.dshc-card-metric-value')
  assert.match(value, /color:\s*color-mix\(in srgb, var\(--dshc-metric-accent\) 62%, var\(--dsw-alias-label-primary\)\);/u)
  assert.match(value, /font-weight:\s*500;/u)
})

test('v0.5.29 metric icon wrapper is a centered flex box; SVG is block (no inline baseline offset)', () => {
  const icon = block(V28, '.dshc-card-metric-icon')
  assert.match(icon, /flex:\s*none;/u)
  assert.match(icon, /display:\s*inline-flex;/u)
  assert.match(icon, /align-items:\s*center;/u)
  assert.match(icon, /justify-content:\s*center;/u)
  assert.match(icon, /width:\s*10px;/u)
  assert.match(icon, /height:\s*10px;/u)
  assert.match(icon, /line-height:\s*0;/u)
  const svg = block(V28, '.dshc-card-metric svg')
  assert.match(svg, /display:\s*block;/u)
  assert.match(svg, /width:\s*10px;/u)
  assert.match(svg, /height:\s*10px;/u)
})

test('v0.5.30 review verdict moves into BoardCardMetrics and keeps metric capsule semantics', () => {
  const metrics = SOURCE.slice(SOURCE.indexOf('function BoardCardMetrics'), SOURCE.indexOf('function BoardWorkspaceMultiSelect'))
  assert.match(metrics, /verdict\?: ConclusionVerdictView/u)
  assert.match(metrics, /className="dshc-card-metric dshc-concl-verdict"/u)
  assert.match(metrics, /data-metric="verdict"/u)
  assert.match(metrics, /<span className="dshc-card-metric-icon" aria-hidden><ConclusionIcon name=\{verdict\.icon\} \/><\/span>/u)
  assert.match(metrics, /<span className="dshc-concl-verdict-text">\{t\(verdict\.shortKey, verdict\.vars\)\}<\/span>/u)
  assert.match(SOURCE, /verdict=\{conclusion\}/u)
  assert.match(SOURCE, /onVerdictClick=\{\(\) => \{ openDrawer\(task\.id\) \}\}/u)
  assert.equal(SOURCE.includes('key="conclusion"'), false)
  const verdict = block(V28, '.dshc-card-metric.dshc-concl-verdict')
  assert.match(verdict, /--dshc-metric-accent:\s*var\(--dshc-concl-tone\);/u)
  assert.match(verdict, /gap:\s*3px;/u)
  assert.match(verdict, /cursor:\s*pointer;/u)
  assert.match(verdict, /font-size:\s*10\.5px;/u)
  assert.match(verdict, /line-height:\s*16px;/u)
  assert.match(verdict, /font-weight:\s*500;/u)
  assert.match(block(V28, '.dshc-card-metric.dshc-concl-verdict .dshc-concl-verdict-text'), /color:\s*color-mix\(in srgb, var\(--dshc-concl-tone\) 62%, var\(--dsw-alias-label-primary\)\);/u)
})

test('v0.5.28 metric accents keep semantics: neutral time, blue steps, amber tokens, context traffic light, priority four levels', () => {
  assert.match(V28, /\.dshc-card-metric\[data-metric='duration'\] \{ --dshc-metric-accent: var\(--dsw-alias-label-tertiary\); \}/u)
  assert.match(V28, /\.dshc-card-metric\[data-metric='steps'\] \{ --dshc-metric-accent: var\(--dshc-board-accent\); \}/u)
  assert.match(V28, /\.dshc-card-metric\[data-metric='tokens'\] \{ --dshc-metric-accent: var\(--dsw-alias-state-warn-primary\); \}/u)
  assert.match(V28, /\.dshc-card-metric\[data-metric='context'\]\[data-level='low'\] \{ --dshc-metric-accent: var\(--dsw-alias-state-success-primary\); \}/u)
  assert.match(V28, /\.dshc-card-metric\[data-metric='context'\]\[data-level='mid'\] \{ --dshc-metric-accent: var\(--dsw-alias-state-warn-primary\); \}/u)
  assert.match(V28, /\.dshc-card-metric\[data-metric='context'\]\[data-level='high'\] \{ --dshc-metric-accent: var\(--dsw-alias-state-error-primary\); \}/u)
  assert.match(V28, /\.dshc-card-metric\[data-metric='priority'\]\[data-level='low'\] \{ --dshc-metric-accent: var\(--dsw-alias-label-tertiary\); \}/u)
  assert.match(V28, /\.dshc-card-metric\[data-metric='priority'\]\[data-level='normal'\] \{ --dshc-metric-accent: var\(--dsw-alias-label-secondary\); \}/u)
  assert.match(V28, /\.dshc-card-metric\[data-metric='priority'\]\[data-level='high'\] \{ --dshc-metric-accent: var\(--dsw-alias-state-warn-primary\); \}/u)
  assert.match(V28, /\.dshc-card-metric\[data-metric='priority'\]\[data-level='urgent'\] \{ --dshc-metric-accent: var\(--dsw-alias-state-error-primary\); \}/u)
})

test('v0.5.28 review panel merges round well and keywords under one surface', () => {
  const panel = block(V28, '.dshc-review-panel')
  assert.match(panel, /border-radius:\s*8px;/u)
  assert.match(panel, /padding:\s*6px 8px;/u)
  assert.match(panel, /border:\s*1px solid color-mix\(in srgb, var\(--dsw-alias-label-primary\) 10%, var\(--dsw-alias-border-l1\)\);/u)
  assert.match(panel, /background:\s*color-mix\(in srgb, var\(--dsw-alias-label-primary\) 3%, var\(--dsw-alias-bg-layer-1\)\);/u)
  assert.match(V28, /\.dshc-review-panel > \.dshc-round-well \{[\s\S]*border-bottom: 1px solid color-mix\(in srgb, var\(--dsw-alias-label-primary\) 8%, var\(--dsw-alias-border-l1\)\);/u)
  assert.match(V28, /\.dshc-review-panel > \.dshc-concl-kw--board \{[\s\S]*border: 0;[\s\S]*background: transparent;/u)
})

test('v0.5.28 narrow container query steps down metric size', () => {
  const at = V28.indexOf('@container card (max-width: 208px)')
  assert.ok(at >= 0, 'narrow container query missing')
  const narrow = V28.slice(at)
  assert.match(narrow, /\.dshc-card-metrics \{ gap: 3px; font-size: 10\.5px; \}/u)
  assert.match(narrow, /\.dshc-card-metric \{ height: 19px; padding: 0 3px; gap: 3px; border-radius: 5px; \}/u)
})

test('v0.5.28 component reads runtime data directly and omits missing metrics', () => {
  assert.match(SOURCE, /runtime\.roundTokensTotal \?\? runtime\.roundTokens/u)
  assert.match(SOURCE, /runtime\.contextWindowTokens/u)
  assert.match(SOURCE, /formatRoundTokens\(roundTokenValue\)/u)
  assert.match(SOURCE, /showsRun && runtime !== undefined/u)
  assert.match(SOURCE, /contextUsage !== undefined && contextPct !== undefined/u)
  assert.match(SOURCE, /metrics\.length === 0\) return null/u)
  assert.match(SOURCE, /kind="tokens"/u)
  assert.match(SOURCE, /kind="priority"/u)
  assert.match(SOURCE, /BoardMetricIcon kind="tokens"/u)
  assert.equal(SOURCE.includes('BoardMetricIcon kind="priority"'), false)
  assert.match(SOURCE, /board\.card\.unsetWorkspace/u)
  assert.equal(SOURCE.includes('BoardRunStat'), false)
  assert.equal(SOURCE.includes('BoardContextUsage'), false)
})

test('v0.5.31 priority is P0–P3 text only: no flag icon / no icon wrapper on the priority metric', () => {
  const metrics = SOURCE.slice(SOURCE.indexOf('function BoardCardMetrics'), SOURCE.indexOf('function BoardWorkspaceMultiSelect'))
  const priorityBlock = metrics.slice(metrics.indexOf('kind="priority"'), metrics.indexOf('if (verdict !== undefined)'))
  assert.ok(priorityBlock.length > 0, 'priority metric block missing')
  assert.equal(priorityBlock.includes('icon='), false, 'priority metric must not render an icon')
  assert.match(SOURCE, /icon\?: ReactNode/u)
  assert.match(SOURCE, /icon === undefined \? null : <span className="dshc-card-metric-icon" aria-hidden>\{icon\}<\/span>/u)
  assert.equal(SOURCE.includes('M3.6 2.5v11'), false, 'old flag icon path must be gone')
})
