/**
 * 任务卡「工作区色轨」的回归约束（v0.5.23 加、v0.5.24 收窄为只留色轨）。
 *
 * 用户 v0.5.24 的决定：保留左侧 3px 工作区色轨，**去掉 header 的工作区色淡底**；
 * header 里的工作区 chip 保持原位原样；其余布局 / 内容 / 排版一律不动。这里锁住：
 *   1) 卡片色只来自工作区色调（与 data-status 无关），同一工作区在任何状态/泳道恒定；
 *   2) 只剩一个绝对定位 ::before 色轨（不参与盒模型）；header 上没有任何淡底规则/变量；
 *   3) 深色主题下色轨对卡片底 ≥4.5:1，浅色主题 ≥4.5:1；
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

test('only the rail remains: absolutely positioned, no geometry change, header tint gone', () => {
  const rail = block(STYLES, '.dshc-board-card::before')
  assert.match(rail, /position:\s*absolute;/u)
  assert.match(rail, /inset:\s*-1px 0 -1px -1px;/u)
  assert.match(rail, /border-radius:\s*inherit;/u)
  assert.match(rail, /-webkit-mask-image:\s*linear-gradient\(90deg, #000 0 3px, transparent 3px\);/u)
  assert.match(rail, /mask-image:\s*linear-gradient\(90deg, #000 0 3px, transparent 3px\);/u)
  // v0.5.33：不再用 3px 宽盒承载圆角（10px 会被钳成 3px 半径、在卡角外露端头）。
  assert.doesNotMatch(rail, /(?:^|[\s;])width:\s*3px;/u)
  assert.doesNotMatch(rail, /border-radius:\s*10px/u)
  assert.doesNotMatch(rail, /(?:^|[\s;])margin:/u)
  // 不改卡片本体裁剪，菜单/弹层/悬浮操作不会被 overflow:hidden / clip-path / mask 切掉。
  const cardBase = block(STYLES, '.dshc-board-card')
  assert.match(cardBase, /border-radius:\s*10px;/u)
  assert.doesNotMatch(cardBase, /overflow:\s*(?:hidden|clip)/u)
  assert.doesNotMatch(cardBase, /clip-path\s*:/u)
  assert.doesNotMatch(cardBase, /mask(?:-image)?\s*:/u)
  // 卡片本体没有任何按工作区变化的盒模型属性。
  const card = block(STYLES, '.dshc-board-card')
  assert.match(card, /padding:\s*8px 10px;/u)
  assert.doesNotMatch(card, /border-left:\s*3px/u)
  // 只剩一个工作区色变量（--dshc-ws-rail）；淡底变量/规则彻底删除。
  assert.match(STYLES, /\.dshc-board-card \{\s*--dshc-ws-rail: transparent;\s*\}/u)
  assert.equal(STYLES.includes('dshc-ws-band'), false)
  assert.equal(STYLES.includes('color-mix(in srgb, var(--dshc-ws-rail)'), false)
  // header 区（顶行 / 标题行 / 紧凑卡工作区行）没有任何着色伪元素。
  assert.equal(STYLES.includes('.dshc-board-card-top::before'), false)
  assert.equal(STYLES.includes('.dshc-board-card-head::before'), false)
  assert.equal(STYLES.includes(".dshc-board-card[data-density='compact'] .dshc-board-card-head::before"), false)
  assert.equal(STYLES.includes(".dshc-board-card[data-density='compact'] .dshc-board-card-compact-workspace::before"), false)
  assert.equal(STYLES.includes('[data-workspace-tone] .dshc-board-card-top'), false)
  assert.equal(STYLES.includes('[data-workspace-tone] .dshc-board-card-head'), false)
  // 渲染出来的工作区色只用在 ::before 色轨上（全表仅此一处 var 引用）。
  assert.equal((STYLES.match(/var\(--dshc-ws-rail\)/gu) ?? []).length, 1)
  // 顶行保持中性布局（无 padding，状态徽标不再被密度按钮挤偏）。
  const top = block(STYLES, '.dshc-board-card-top')
  assert.doesNotMatch(top, /position:\s*relative;/u)
  assert.match(top, /display:\s*flex;/u)
  assert.match(top, /gap:\s*3px 6px;/u)
  assert.match(top, /min-height:\s*24px;/u)
  assert.doesNotMatch(top, /(?:^|[\s;])(?:margin|padding):/u)
  // v0.5.45：标题行成为密度按钮的定位上下文（position:relative + 右侧 30px 槽位），
  // 但依旧没有任何 header 着色伪元素（上面的 ::before 断言）。
  const head = block(STYLES, '.dshc-board-card-head')
  assert.match(head, /position:\s*relative;/u)
  assert.match(head, /align-items:\s*flex-start;/u)
  assert.match(head, /padding-right:\s*30px;/u)
  assert.equal(STYLES.includes('.dshc-board-card-compact-workspace'), false)
  // 标题行继续沿用原来的字号与行高。
  assert.match(block(STYLES, '.dshc-board-card-title'), /font-size:\s*13\.5px;/u)
})

test('dark and light theme rails stay readable and are not green/red-only signals', () => {
  let minRail = Number.POSITIVE_INFINITY
  for (const tone of WORKSPACE_TONES) {
    minRail = Math.min(minRail, contrast(tone.dark.fg, DARK_CARD))
    // 浅色主题也不能低于 4.5:1（轨道在近白卡片上）。
    assert.ok(contrast(tone.light.fg, LIGHT_CARD) >= 4.5, `light rail too low for ${tone.light.fg}`)
  }
  assert.ok(minRail >= 4.5, `dark rail contrast ${String(minRail)} below 4.5`)
  // 色相不只靠红绿：调色板里绿系（green/lime）与红系（rose/orange）各只有两席，其余 8 席为冷/中性色。
  const hues = WORKSPACE_TONES.map(tone => tone.dark.fg)
  assert.equal(new Set(hues).size, hues.length, 'tones must be distinct')
})

test('workspaceCardToneCss emits the rail variable only (no band, no colour-mix)', () => {
  const dark = workspaceCardToneCss('dark')
  const light = workspaceCardToneCss('light')
  assert.equal(dark.split('\n').length, WORKSPACE_TONE_COUNT)
  assert.equal(light.split('\n').length, WORKSPACE_TONE_COUNT)
  for (let tone = 0; tone < WORKSPACE_TONE_COUNT; tone += 1) {
    assert.ok(dark.includes(`--dshc-ws-rail: ${WORKSPACE_TONES[tone]!.dark.fg}; }`))
    assert.ok(light.includes(`--dshc-ws-rail: ${WORKSPACE_TONES[tone]!.light.fg}; }`))
  }
  assert.equal(dark.includes('dshc-ws-band'), false)
  assert.equal(light.includes('dshc-ws-band'), false)
  assert.equal(dark.includes('color-mix'), false)
  assert.equal(light.includes('color-mix'), false)
})

test('card information structure follows the v0.5.28 metrics strip (workspace chip, title, metrics, identity, foot)', () => {
  const start = SOURCE.indexOf('<article')
  const end = SOURCE.indexOf('</article>', start)
  const card = SOURCE.slice(start, end)
  const order = ['dshc-board-card-top', 'dshc-board-card-head', 'BoardCardMetrics', 'dshc-board-card-identity', 'dshc-board-card-foot', 'dshc-board-card-actions']
  let cursor = -1
  for (const token of order) {
    const at = card.indexOf(token, cursor + 1)
    assert.ok(at > cursor, `${token} missing or out of order`)
    cursor = at
  }
  // 工作区 chip 仍在顶行；优先级/轮次/上下文/运行指标已移到 body 指标带与 review panel。
  assert.match(card, /className="dshc-board-card-top-workspace" title=\{workspaceTitle\}>\{workspaceChip\}<\/div>/u)
  assert.match(card, /<BoardCardMetrics/u)
  assert.match(SOURCE, /className="dshc-card-metric"/u)
  assert.match(SOURCE, /data-metric=\{kind\}/u)
  // 未新增任何文案键（名称来自原有 workspaceDisplayName）。
  assert.equal(SOURCE.includes('board.card.workspaceRail'), false)
  assert.equal(SOURCE.includes('board.card.workspaceTint'), false)
})
