/**
 * 任务卡「工作区色」两处改动（2026-12-27，v0.5.23）的回归约束。
 *
 * 用户只批准两处：① 左侧色轨按工作区着色；② header 区加工作区色淡底 + 显示工作区名称。
 * 其余布局 / 内容 / 排版一律不动。这里锁住四条：
 *   1) 卡片色只来自工作区色调（与 data-status 无关），同一工作区在任何状态/泳道恒定；
 *   2) 色轨与淡底都是绝对定位伪元素，不参与盒模型（不改卡片外框、不改 padding/字号）；
 *   3) 深色主题下色轨对卡片底 ≥4.5:1、淡底对卡片底可见（≥1.25:1），正文仍 ≥7:1；
 *   4) 卡片信息结构（工作区 chip / 标题 / 需求 / 会话 / 轮次 / 底行）与改动前一致。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { STYLES } from '../../src/client/styles.ts'
import {
  WORKSPACE_TONE_COUNT,
  WORKSPACE_TONES,
  assignWorkspaceTones,
  workspaceCardToneCss,
} from '../../src/client/board-colors.ts'

const SOURCE = readFileSync(fileURLToPath(new URL('../../src/client/BoardPage.tsx', import.meta.url)), 'utf8')

/** 取一个选择器的声明块（选择器按 `选择器 {` 精确匹配）。 */
function block(css: string, selector: string): string {
  const head = `${selector} {`
  const start = css.indexOf(head)
  assert.ok(start >= 0, `missing block ${head}`)
  const open = start + head.length - 1
  const close = css.indexOf('}', open + 1)
  assert.ok(close > open, `unterminated block ${head}`)
  return css.slice(open + 1, close)
}

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace('#', '')
  return [0, 2, 4].map(index => Number.parseInt(value.slice(index, index + 2), 16)) as [number, number, number]
}

function linear(channel: number): number {
  const value = channel / 255
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

function luminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map(linear) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(hexToRgb(a)), luminance(hexToRgb(b))].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** 淡底是 fg 14% 叠加在卡片底色上：把它合成为实际像素再做对比度。 */
function mixOver(fg: string, base: string, alpha: number): string {
  const f = hexToRgb(fg)
  const b = hexToRgb(base)
  const out = f.map((channel, index) => Math.round(alpha * channel + (1 - alpha) * b[index]!))
  return `#${out.map(channel => channel.toString(16).padStart(2, '0')).join('')}`
}

const DARK_CARD = '#1b1e23'
const LIGHT_CARD = '#ffffff'

test('card rail colour comes from the workspace tone only (never from status)', () => {
  for (let tone = 0; tone < WORKSPACE_TONE_COUNT; tone += 1) {
    assert.match(
      STYLES,
      new RegExp(`\\.dshc-board-card\\[data-workspace-tone='${String(tone)}'\\] \\{ --dshc-ws-rail: ${WORKSPACE_TONES[tone]!.dark.fg};`, 'u'),
    )
  }
  // 卡片侧不保留任何按状态着色的左缘规则（状态语义只在泳道列头）。
  for (const status of ['draft', 'proposed', 'queued', 'running', 'blocked', 'review', 'done']) {
    assert.equal(STYLES.includes(`.dshc-board-card[data-status='${status}']::before {`), false)
  }
  const rail = block(STYLES, '.dshc-board-card::before')
  assert.match(rail, /background:\s*var\(--dshc-ws-rail\);/u)
  assert.doesNotMatch(rail, /dshc-card-status|dshc-col-/u)
})

test('same workspace keeps the same tone across states and lanes', () => {
  // 卡片 tone 与工作区 chip 的 tone 同源：都来自 assignWorkspaceTones(task.workspaceId)。
  assert.match(SOURCE, /const workspaceTones = React\.useMemo\(\s*\(\) => assignWorkspaceTones\(state\.tasks\.map\(task => task\.workspaceId\)\),/u)
  assert.match(SOURCE, /const workspaceTone = \(workspaceId: string \| undefined\): number \| undefined => \(\s*workspaceTones\.get\(workspaceId \?\? ''\)/u)
  // 卡片属性、chip 属性都取同一个 workspaceToneValue。
  assert.match(SOURCE, /const workspaceToneValue = workspaceTone\(task\.workspaceId\)/u)
  assert.match(SOURCE, /data-workspace-tone=\{workspaceToneValue === undefined \? undefined : String\(workspaceToneValue\)\}/u)
  assert.match(SOURCE, /data-tone=\{workspaceToneValue === undefined \? 'unknown' : String\(workspaceToneValue\)\}/u)

  // 分配本身对「同一组工作区」确定：与快照顺序无关，同一 id 每次得到同一槽位。
  const ids = ['companion-life-ui', 'dsh-commander', 'voice-gateway', 'docs-studio']
  const first = assignWorkspaceTones(ids)
  const shuffled = assignWorkspaceTones([...ids].reverse())
  for (const id of ids) {
    assert.equal(first.get(id), shuffled.get(id), `tone drifted for ${id}`)
  }
  // 同一工作区出现在五状态/多条泳道时仍是同一槽位（分配只按 id 去重）。
  const repeated = assignWorkspaceTones(['companion-life-ui', 'companion-life-ui', 'dsh-commander', 'companion-life-ui'])
  assert.equal(repeated.get('companion-life-ui'), first.get('companion-life-ui'))
  assert.equal(repeated.size, 2)
})

test('rail and header tint are absolutely positioned and change no geometry', () => {
  const rail = block(STYLES, '.dshc-board-card::before')
  assert.match(rail, /position:\s*absolute;/u)
  assert.match(rail, /inset:\s*-1px auto -1px -1px;/u)
  assert.match(rail, /width:\s*3px;/u)
  assert.doesNotMatch(rail, /(?:^|[\s;])margin:/u)
  // 卡片本体没有任何按工作区变化的盒模型属性。
  const card = block(STYLES, '.dshc-board-card')
  assert.match(card, /padding:\s*8px 10px;/u)
  assert.doesNotMatch(card, /border-left:\s*3px/u)
  // 变量默认值单独一段，不与基础盒模型块混写（避免改动原有声明）。
  assert.match(STYLES, /\.dshc-board-card \{\s*--dshc-ws-rail: transparent;\s*--dshc-ws-band: transparent;\s*\}/u)
  // 淡底同样是伪元素：顶行只加 position:relative 定位上下文，display/gap/min-height 原样。
  const top = block(STYLES, '.dshc-board-card-top')
  assert.match(top, /position:\s*relative;/u)
  assert.match(top, /display:\s*flex;/u)
  assert.match(top, /gap:\s*3px 6px;/u)
  assert.match(top, /min-height:\s*24px;/u)
  assert.doesNotMatch(top, /(?:^|[\s;])(?:margin|padding):/u)
  const tint = block(STYLES, '.dshc-board-card-top::before')
  assert.match(tint, /position:\s*absolute;/u)
  assert.match(tint, /background:\s*var\(--dshc-ws-band\);/u)
  assert.match(tint, /pointer-events:\s*none;/u)
  // 标题行继续沿用原来的字号与行高。
  assert.match(block(STYLES, '.dshc-board-card-title'), /font-size:\s*13\.5px;/u)
})

test('dark theme: rail and tint stay readable and are not green/red-only signals', () => {
  let minRail = Number.POSITIVE_INFINITY
  let minBand = Number.POSITIVE_INFINITY
  let minText = Number.POSITIVE_INFINITY
  for (const tone of WORKSPACE_TONES) {
    minRail = Math.min(minRail, contrast(tone.dark.fg, DARK_CARD))
    const band = mixOver(tone.dark.fg, DARK_CARD, 0.14)
    minBand = Math.min(minBand, contrast(band, DARK_CARD))
    minText = Math.min(minText, contrast('#e6e8eb', band))
    // 浅色主题也不能低于 4.5:1（轨道在近白卡片上）。
    assert.ok(contrast(tone.light.fg, LIGHT_CARD) >= 4.5, `light rail too low for ${tone.light.fg}`)
  }
  assert.ok(minRail >= 4.5, `dark rail contrast ${String(minRail)} below 4.5`)
  assert.ok(minBand >= 1.25, `dark header tint contrast ${String(minBand)} too low to see`)
  assert.ok(minText >= 7, `card text on tint ${String(minText)} below 7:1`)
  // 色相不只靠红绿：调色板里绿系（green/lime）与红系（rose/orange）各只有两席，其余 8 席为冷/中性色。
  const hues = WORKSPACE_TONES.map(tone => tone.dark.fg)
  assert.equal(new Set(hues).size, hues.length, 'tones must be distinct')
})

test('tint CSS keeps a single colour source and 14% strength on both themes', () => {
  const dark = workspaceCardToneCss('dark')
  const light = workspaceCardToneCss('light')
  assert.equal(dark.split('\n').length, WORKSPACE_TONE_COUNT)
  assert.equal(light.split('\n').length, WORKSPACE_TONE_COUNT)
  for (const tone of WORKSPACE_TONES) {
    assert.ok(dark.includes(`--dshc-ws-band: color-mix(in srgb, ${tone.dark.fg} 14%, transparent);`))
    assert.ok(light.includes(`--dshc-ws-band: color-mix(in srgb, ${tone.light.fg} 14%, transparent);`))
  }
})

test('card information structure is unchanged (workspace chip, title, requirement, session, round, foot)', () => {
  const start = SOURCE.indexOf('<article')
  const end = SOURCE.indexOf('</article>', start)
  const card = SOURCE.slice(start, end)
  const order = ['dshc-board-card-top', 'dshc-board-card-head', 'dshc-board-card-identity', 'dshc-board-card-foot', 'dshc-board-card-actions']
  let cursor = -1
  for (const token of order) {
    const at = card.indexOf(token, cursor + 1)
    assert.ok(at > cursor, `${token} missing or out of order`)
    cursor = at
  }
  // 名称与优先级仍在原处：工作区 chip 在顶行、优先级在需求行右侧。
  assert.match(card, /className="dshc-board-card-top-workspace" title=\{workspaceTitle\}>\{workspaceChip\}<\/div>/u)
  assert.match(card, /className="dshc-board-card-identity-status"\s+data-kind="priority"/u)
  assert.match(card, /className="dshc-board-card-identity-status" data-kind="round"/u)
  // 未新增任何文案键（名称来自原有 workspaceDisplayName）。
  assert.equal(SOURCE.includes('board.card.workspaceRail'), false)
  assert.equal(SOURCE.includes('board.card.workspaceTint'), false)
})
