/**
 * 第 10 轮：结论关键词 chip 的 5px 圆点 → 按 tone 的内联 SVG ICON。
 * 这组源码级测试锁住四件事：四种 tone 各有不同 icon；BoardPage 与 TaskModal 共用同一组件；
 * 旧 `.dshc-concl-kw-dot` 不再出现；图标使用 currentColor 并由 chip 的 tone token 着色。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const read = (rel: string): string => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const ICON = read('../../src/client/ConclusionToneIcon.tsx')
const BOARD = read('../../src/client/BoardPage.tsx')
const MODAL = read('../../src/client/TaskModal.tsx')
const STYLES = read('../../src/client/styles.ts')

test('四个 tone 各有语义不同、带 data-icon 的内联 SVG icon', () => {
  const expected: readonly [string, string][] = [['positive', 'check'], ['neutral', 'info'], ['warn', 'alert'], ['risk', 'cross']]
  for (const [tone, name] of expected) {
    assert.match(ICON, new RegExp(`\\b${tone}: \\{\\s*name: '${name}'`, 'u'), `${tone} → ${name}`)
  }
  assert.equal((ICON.match(/name: '(check|info|alert|cross)'/gu) ?? []).length, 4, 'four distinct icon definitions')
  assert.match(ICON, /viewBox="0 0 12 12"/u)
  assert.match(ICON, /stroke="currentColor"/u)
  assert.match(ICON, /fill="none"/u)
  assert.match(ICON, /aria-hidden="true"/u)
  assert.match(ICON, /focusable="false"/u)
})

test('BoardPage 与 TaskModal 共用 ConclusionToneIcon，且无圆点残留', () => {
  for (const [label, source] of [['BoardPage', BOARD], ['TaskModal', MODAL]] as const) {
    assert.match(source, /import \{ ConclusionToneIcon \} from '\.\/ConclusionToneIcon'/u, `${label} imports the shared icon`)
    assert.match(source, /<ConclusionToneIcon tone=\{tag\.tone\} \/>/u, `${label} renders the icon for tag.tone`)
    assert.equal(source.includes('dshc-concl-kw-dot'), false, `${label} has no dot class`)
  }
})

test('样式用 tone 色渲染 icon，旧圆点规则移除；窄卡仍收小尺寸', () => {
  assert.equal(STYLES.includes('dshc-concl-kw-dot'), false)
  assert.match(STYLES, /\.dshc-concl-kw-icon \{ flex: none; width: 10px; height: 10px; margin: 2\.5px 4px 0 -4px; color: var\(--dshc-concl-tone\); \}/u)
  assert.match(STYLES, /\.dshc-concl-kw-chip\[data-tone='positive'\] \{ --dshc-concl-tone: var\(--dsw-alias-state-success-primary\); \}/u)
  assert.match(STYLES, /\.dshc-concl-kw-chip\[data-tone='neutral'\] \{ --dshc-concl-tone: var\(--dsw-alias-label-tertiary\); \}/u)
  assert.match(STYLES, /\.dshc-concl-kw-chip\[data-tone='warn'\] \{ --dshc-concl-tone: var\(--dsw-alias-state-warn-primary\); \}/u)
  assert.match(STYLES, /\.dshc-concl-kw-chip\[data-tone='risk'\] \{ --dshc-concl-tone: var\(--dsw-alias-state-error-primary\); \}/u)
  assert.match(STYLES, /  \.dshc-concl-kw-icon \{ width: 9px; height: 9px; margin: 2\.5px 3px 0 -3\.5px; \}/u)
  assert.match(STYLES, /  \.dshc-concl-kw-icon \{ width: 8\.5px; height: 8\.5px; margin: 2\.5px 3px 0 -4px; \}/u)
})

test('第 11 轮：icon→text 间距 +2 且总宽不变；positive 文字用 tone 绿，neutral/warn/risk 规则不变', () => {
  assert.ok(STYLES.includes(".dshc-concl-kw-icon { flex: none; width: 10px; height: 10px; margin: 2.5px 4px 0 -4px; color: var(--dshc-concl-tone); }"), 'icon gap 4px (old 2px)')
  assert.ok(!STYLES.includes('margin: 2.5px 2px 0 -2px'), 'old 2px gap removed')
  assert.ok(STYLES.includes('margin: 0; padding: 2px 5px 2px 8px; border: 0; border-radius: 5px;'), 'chip default padding re-balanced')
  assert.ok(STYLES.includes('  .dshc-concl-kw-chip { font-size: 10px; line-height: 14px; padding: 2px 4px 2px 7px; }'), '208 padding re-balanced')
  assert.ok(STYLES.includes('  .dshc-concl-kw-chip { font-size: 9.5px; line-height: 14px; padding: 2px 3px 2px 6px; }'), '185 padding re-balanced')
  // 默认：old outer 10 / text start 16；new icon outer -4+10+4=10 / text start 8-4+10+4=18；gap 2→4。总外宽 8+10+5=23 = old 6+10+7=23。
  assert.match(STYLES, /\.dshc-concl-kw-chip\[data-tone='positive'\] \.dshc-concl-kw-text \{ color: color-mix\(in srgb, var\(--dshc-concl-tone\) 34%, var\(--dsw-alias-label-primary\)\); \}/u)
  assert.match(STYLES, /\.dshc-concl-kw-chip\[data-tone='risk'\] \.dshc-concl-kw-text \{ color: color-mix\(in srgb, var\(--dshc-concl-tone\) 34%, var\(--dsw-alias-label-primary\)\); \}/u)
  assert.match(STYLES, /\.dshc-concl-kw-chip\[data-tone='warn'\] \.dshc-concl-kw-text \{ color: color-mix\(in srgb, var\(--dshc-concl-tone\) 24%, var\(--dsw-alias-label-primary\)\); \}/u)
  assert.equal(STYLES.includes("data-tone='neutral'] .dshc-concl-kw-text"), false, 'neutral keeps inherited neutral text color')
  assert.ok(STYLES.includes('color: var(--dsw-alias-label-secondary);'), 'chip base color stays neutral')
})

test('第 12 轮：待验收卡关键词区外框（--board）与运行中工具框同规格，仅 board 加框', () => {
  assert.ok(BOARD.includes('className="dshc-concl-kw dshc-concl-kw--board"'), 'BoardPage adds the --board modifier to the keyword group')
  assert.equal(MODAL.includes('dshc-concl-kw--board'), false, 'TaskModal keeps the unboxed shared chips')
  assert.match(STYLES, /\.dshc-concl-kw--board \{\n  flex-direction: column; align-items: stretch; flex-wrap: nowrap; gap: 6px;\n  padding: 7px 9px 8px; border-radius: 8px;\n  border: 1px solid color-mix\(in srgb, var\(--dsw-alias-label-primary\) 10%, var\(--dsw-alias-border-l1\)\);\n  background: color-mix\(in srgb, var\(--dsw-alias-label-primary\) 3%, var\(--dsw-alias-bg-layer-1\)\);\n\}/u)
  // 基础规则仍是纯 flex-wrap（TaskModal 详情无框）；边框/浅底只在 --board 上。
  assert.match(STYLES, /\.dshc-concl-kw \{ display: flex; flex-wrap: wrap; align-items: flex-start; gap: 4px 5px; min-width: 0; \}/u)
  // 看板关键词区：微标题 + 数量 + 内层 chips list；旧记录/空记录仍不渲染空框。
  assert.match(STYLES, /\.dshc-concl-kw-list \{ display: flex; flex-wrap: wrap; align-items: flex-start; gap: 4px 5px; min-width: 0; \}/u)
  assert.match(BOARD, /className="dshc-concl-kw-head"/u)
  assert.match(BOARD, /className="dshc-concl-kw-list"/u)
  assert.match(BOARD, /board\.conclusion\.detail\.title/u)
  assert.match(BOARD, /board\.conclusion\.countShort/u)
  assert.match(BOARD, /conclusionTags\.length === 0 \? null :/u)
  // chip 无内描边：外框只画在 well 上。
  assert.equal(STYLES.includes('box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--dsw-alias-label-primary) 8.5%, transparent)'), false)
})
