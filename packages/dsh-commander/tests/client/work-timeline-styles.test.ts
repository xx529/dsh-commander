// C 进度徽章样式约束：明暗主题走 DSH 语义令牌、浮层脱离列容器、窄卡容器查询、动效降级。
import test from 'node:test'
import assert from 'node:assert/strict'
import { STYLES } from '../../src/client/styles.ts'

const start = STYLES.indexOf('/* ------------------------------------------------- C 进度徽章')
const end = STYLES.indexOf('.dshc-board-card-run', start)
const CSS = STYLES.slice(start, end)

test('C badge CSS block exists and uses DSH semantic tokens (no hard-coded hex colors)', () => {
  assert.ok(start >= 0 && end > start)
  assert.match(CSS, /\.dshc-wtl-badge\b/u)
  assert.match(CSS, /\.dshc-wtl-pop\b/u)
  assert.match(CSS, /var\(--dsw-alias-bg-overlay/u)
  assert.match(CSS, /var\(--dsw-alias-state-success-primary\)/u)
  assert.match(CSS, /var\(--dsw-alias-state-warn-primary\)/u)
  // 只允许 rgba() 阴影/透明阴影；颜色值全部来自主题令牌（含 color-mix）。
  assert.doesNotMatch(CSS.replace(/rgba\([^)]*\)/gu, ''), /#[0-9a-fA-F]{3,8}/u)
})

test('浮层是 fixed 364px，且窄视口有 max-width 夹取', () => {
  assert.match(CSS, /\.dshc-wtl-pop\s*\{[^}]*position:\s*fixed;/su)
  assert.match(CSS, /\.dshc-wtl-pop\s*\{[^}]*width:\s*364px;/su)
  assert.match(CSS, /\.dshc-wtl-pop\s*\{[^}]*max-width:\s*calc\(100vw - 24px\);/su)
  assert.match(CSS, /\.dshc-wtl-pop\[data-ready='true'\]\s*\{[^}]*visibility:\s*visible;/su)
  assert.match(CSS, /\.dshc-wtl-pop\[data-placement='top'\]::before/u)
})

test('窄卡（200px / 166px 内容宽容器）依次收起前缀、品牌字与微进度条，保留百分比和当前阶段', () => {
  const narrow200 = /@container card \(max-width: 200px\) \{([\s\S]*?)\n\}/u.exec(CSS)?.[1] ?? ''
  const narrow166 = /@container card \(max-width: 166px\) \{([\s\S]*?)\n\}/u.exec(CSS)?.[1] ?? ''
  assert.match(narrow200, /\.dshc-wtl-focus-prefix\s*\{\s*display:\s*none;/u)
  assert.match(narrow200, /\.dshc-wtl-top \.dshc-wtl-bar\s*\{\s*max-width:\s*64px;/u)
  assert.match(narrow166, /\.dshc-wtl-brand-word\s*\{\s*display:\s*none;/u)
  assert.match(narrow166, /\.dshc-wtl-top \.dshc-wtl-bar\s*\{\s*display:\s*none;/u)
  assert.match(CSS, /\.dshc-wtl-stage\s*\{[^}]*padding:\s*3px 0 3px calc\(var\(--dshc-wtl-depth\) \* 12px\);/su)
})

test('reduced-motion 关闭浮层入场动画与徽章过渡', () => {
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.dshc-wtl-pop\[data-ready='true'\]\s*\{\s*animation:\s*none;/u)
})
