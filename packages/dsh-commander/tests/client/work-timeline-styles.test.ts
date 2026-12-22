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

test('进度条弹性铺满、百分比固定右对齐；窄卡只收起前缀/品牌字，绝不隐藏进度条', () => {
  const top = /\.dshc-wtl-top\s*\{([^}]*)\}/u.exec(CSS)?.[1] ?? ''
  const bar = /\.dshc-wtl-bar\s*\{([^}]*)\}/u.exec(CSS)?.[1] ?? ''
  assert.match(top, /width:\s*100%;/u)
  assert.match(top, /gap:\s*6px;/u)
  assert.match(bar, /flex:\s*1 1 0;/u)
  assert.match(bar, /min-width:\s*24px;/u)
  assert.doesNotMatch(CSS, /\.dshc-wtl-top \.dshc-wtl-bar\s*\{[^}]*max-width:/su)
  assert.match(CSS, /\.dshc-wtl-pct\s*\{[^}]*justify-content:\s*flex-end;[^}]*min-width:\s*32px;/su)
  assert.match(CSS, /\.dshc-wtl-pct strong\s*\{[^}]*width:\s*3ch;[^}]*text-align:\s*right;/su)
  const narrow200 = /@container card \(max-width: 200px\) \{([\s\S]*?)\n\}/u.exec(CSS)?.[1] ?? ''
  const narrow166 = /@container card \(max-width: 166px\) \{([\s\S]*?)\n\}/u.exec(CSS)?.[1] ?? ''
  assert.match(narrow200, /\.dshc-wtl-focus-prefix\s*\{\s*display:\s*none;/u)
  assert.match(narrow200, /\.dshc-wtl-brand-word\s*\{\s*display:\s*none;/u)
  assert.match(narrow200, /\.dshc-wtl-top\s*\{\s*gap:\s*5px;/u)
  assert.match(narrow166, /\.dshc-wtl-top\s*\{\s*gap:\s*4px;/u)
  assert.match(narrow166, /\.dshc-wtl-pct\s*\{[^}]*min-width:\s*30px;[^}]*font-size:\s*12px;/su)
  assert.doesNotMatch(narrow166, /\.dshc-wtl-bar[^}]*display:\s*none;/su)
  assert.match(CSS, /\.dshc-wtl-stage\s*\{[^}]*padding:\s*3px 0 3px calc\(var\(--dshc-wtl-depth\) \* 12px\);/su)
})

test('reduced-motion 关闭浮层入场动画与徽章过渡', () => {
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.dshc-wtl-pop\[data-ready='true'\]\s*\{\s*animation:\s*none;/u)
})

test('进行中段改用与绿色区分的品牌蓝，并带流光动效；已完成仍是绿色', () => {
  const tokens = /\.dshc-wtl-badge, \.dshc-wtl-pop\s*\{([^}]*)\}/u.exec(CSS)?.[1] ?? ''
  assert.match(tokens, /--dshc-wtl-done:\s*var\(--dsw-alias-state-success-primary\);/u)
  assert.match(tokens, /--dshc-wtl-active:\s*var\(--dsw-alias-brand-primary\);/u)
  assert.doesNotMatch(tokens, /--dshc-wtl-active:[^;]*state-business-primary/u)
  assert.match(CSS, /\.dshc-wtl-seg\[data-part='done'\]\s*\{\s*background:\s*var\(--dshc-wtl-done\);/u)
  const active = /\.dshc-wtl-seg\[data-part='active'\]\s*\{([^}]*)\}/u.exec(CSS)?.[1] ?? ''
  assert.match(active, /background:\s*var\(--dshc-wtl-active\);/u)
  assert.match(active, /box-shadow:\s*inset 1px 0 0 var\(--dshc-wtl-track\);/u)
  assert.match(CSS, /\.dshc-wtl-seg\[data-part='active'\]::after\s*\{[^}]*animation:\s*dshc-wtl-active-flow\s+1\.6s\s+ease-in-out\s+infinite;/su)
  assert.match(CSS, /@keyframes dshc-wtl-active-flow\s*\{\s*from\s*\{\s*transform:\s*translateX\(-100%\);\s*\}\s*to\s*\{\s*transform:\s*translateX\(100%\);\s*\}\s*\}/u)
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.dshc-wtl-seg\[data-part='active'\]::after\s*\{\s*animation:\s*none;/u)
})
