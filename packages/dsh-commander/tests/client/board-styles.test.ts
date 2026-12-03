/**
 * 看板依赖连线的可见性约束（2026-11-26 用户反馈「完成的虚线太不明显」后固化）。
 *
 * `ready` = 前置已验收的连线。旧值是 `1 4` 的 1.2px 点线 + `opacity: .4`：
 * 深色列底上实测描边像素只有 (87,101,105)，底色 (66,76,94)，几乎看不见。
 * 这里锁住“仍然弱于等待中的琥珀虚线、但必须看得见”的下限，避免以后又被调回点线。
 *
 * 背景：`waiting` = 前置未完成，琥珀虚线 + 6px 底色描边 + 箭头；
 * `ready` 不画箭头（方向已由“前置完成”表达），只保留一条看得清的绿色虚线。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { STYLES } from '../../src/client/styles.ts'
import { BOARD_COLUMN_COLORS, WORKSPACE_TONE_COUNT } from '../../src/client/board-colors.ts'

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

test('ready dependency edges stay visible on the board background', () => {
  const ready = block(STYLES, ".dshc-dep-edge[data-state='ready']")
  assert.match(ready, /stroke:\s*var\(--dsw-alias-state-success-primary\);/u)
  const opacity = /opacity:\s*([\d.]+);/u.exec(ready)?.[1]
  assert.ok(opacity !== undefined, 'opacity missing')
  assert.ok(Number(opacity) >= 0.7, `opacity ${opacity} is too low to see`)
  const width = /stroke-width:\s*([\d.]+)(?:px)?;/u.exec(ready)?.[1]
  assert.ok(width !== undefined, 'stroke-width missing')
  assert.ok(Number(width) >= 1.5, `stroke-width ${width} is too thin`)
  // 旧的点线（1 4）在深色列底上等于不可见，不要再回退。
  assert.doesNotMatch(ready, /stroke-dasharray:\s*1 4;/u)
  assert.match(ready, /stroke-dasharray:\s*\d+(\.\d+)? \d+(\.\d+)?;/u)
})

/**
 * 卡片 meta 行（2026-11-28：徽章被拆成两行；2026-12-03 第 2 轮：工作区/优先级成组，
 * 轮次退到组外行尾）。
 *
 * 徽章本身仍要 `white-space: nowrap` + `flex: none`，不能压成一字一行；
 * 工作区 + 优先级用一个 nowrap 组包住，窄列整体换行；轮次/下游放在行尾组，
 * 由 `margin-left: auto` 贴右，不再插在两个 chip 中间。
 */
test('board card meta chips stay grouped and badges never wrap their label', () => {
  const priority = block(STYLES, '.dshc-board-priority')
  assert.match(priority, /white-space:\s*nowrap;/u)
  assert.match(priority, /flex:\s*none;/u)

  const round = block(STYLES, '.dshc-board-round')
  assert.match(round, /white-space:\s*nowrap;/u)

  const downstream = block(STYLES, '.dshc-board-downstream')
  assert.match(downstream, /white-space:\s*nowrap;/u)

  // meta 行本身必须能收缩：workspace 靠省略号让位，否则徽章会被挤出卡片。
  const meta = block(STYLES, '.dshc-board-card-meta')
  assert.match(meta, /flex-wrap:\s*wrap;/u)
  assert.match(meta, /min-width:\s*0;/u)
  const workspace = block(STYLES, '.dshc-board-card-workspace')
  assert.match(workspace, /text-overflow:\s*ellipsis;/u)

  // 工作区/优先级是一个不可拆分的组；轮次/下游是独立行尾组。
  const group = block(STYLES, '.dshc-board-card-chip-group')
  assert.match(group, /display:\s*inline-flex;/u)
  assert.match(group, /flex-wrap:\s*nowrap;/u)
  assert.match(group, /min-width:\s*0;/u)
  const tail = block(STYLES, '.dshc-board-card-meta-tail')
  assert.match(tail, /margin-left:\s*auto;/u)
  assert.match(tail, /white-space:\s*nowrap;/u)

  // 两个 chip 统一高度/内边距/字号/基线，不能再出现 18px 与裸文本混排。
  for (const selector of ['.dshc-ws-chip', '.dshc-board-priority']) {
    const chip = block(STYLES, selector)
    assert.match(chip, /display:\s*inline-flex;/u, selector)
    assert.match(chip, /align-items:\s*center;/u, selector)
    assert.match(chip, /height:\s*18px;/u, selector)
    assert.match(chip, /padding:\s*0 6px;/u, selector)
    assert.match(chip, /font-size:\s*10px;/u, selector)
    assert.match(chip, /line-height:\s*16px;/u, selector)
  }
})

test('drawer meta keeps the same chip group + de-emphasized round note', () => {
  assert.match(block(STYLES, '.dshc-d-meta'), /flex-wrap:\s*wrap;/u)
  const group = block(STYLES, '.dshc-d-chip-group')
  assert.match(group, /display:\s*inline-flex;/u)
  assert.match(group, /flex-wrap:\s*nowrap;/u)
  const note = block(STYLES, '.dshc-d-round-note')
  assert.match(note, /color:\s*var\(--dsw-alias-label-quaternary\);/u)
  assert.doesNotMatch(note, /background:/u)
  assert.equal(STYLES.includes('.dshc-d-round-chip {'), false)
})

test('waiting dependency edges keep the amber dashed + casing treatment', () => {
  const waiting = block(STYLES, ".dshc-dep-edge[data-state='waiting']")
  assert.match(waiting, /stroke:\s*var\(--dsw-alias-state-warn-primary\);/u)
  assert.match(waiting, /stroke-dasharray:\s*4 3;/u)
  const casing = block(STYLES, '.dshc-dep-edge-casing')
  assert.match(casing, /stroke-width:\s*6;/u)
})

/**
 * 共享会话高亮（2026-12-02）：与依赖高亮并存但必须可区分。
 * 依赖用 border/glow（蓝），会话用 outline（紫）+ 会话号胶囊；会话样式不能改写 border，
 * 否则两种关系叠加时会互相覆盖、看不出高亮原因。
 */
test('shared-session highlighting stays distinct from dependency highlighting', () => {
  assert.match(block(STYLES, '.dshc-board'), /--dshc-session-accent: #[0-9a-f]{6};/u)
  const chain = block(STYLES, ".dshc-board-card[data-session-chain='true']")
  assert.match(chain, /outline:\s*1px dashed/u)
  assert.match(chain, /outline-color|var\(--dshc-session-accent\)/u)
  const active = block(STYLES, ".dshc-board-card[data-session-active='true']")
  assert.match(active, /outline:\s*1\.5px solid var\(--dshc-session-accent\);/u)
  assert.doesNotMatch(active, /border-color:/u)
  const dim = block(STYLES, ".dshc-board-card[data-dep-dim='true'], .dshc-board-card[data-session-dim='true']")
  assert.match(dim, /opacity:\s*\.3;/u)
  const hint = block(STYLES, '.dshc-board-hover-hint')
  assert.match(hint, /position:\s*absolute;/u)
  assert.match(hint, /color:\s*var\(--dshc-session-accent\);/u)
  // 标题是主文本：过长只省略号截断，不换行撑高头部。
  const hintTitle = block(STYLES, '.dshc-board-hover-hint .dshc-board-hover-title')
  assert.match(hintTitle, /min-width:\s*0;/u)
  assert.match(hintTitle, /text-overflow:\s*ellipsis;/u)
})

/**
 * 轮次导航（2026-11-30 用户截图：9 轮时每个 tab 被压成「第 1 / 轮 / ds…」三行）。
 *
 * 轮数没有上限，导航改成「编号胶囊 + 横向滚动」：胶囊 `flex: none` + `nowrap`，
 * 且不再渲染目标副标题（那是轮次 section 头的信息）。旧实现用 `flex: 1` 平分宽度，
 * 轮数一多必然把「第 N 轮」和「当前」压成多行，所以这里锁住不会再回到平分。
 */
test('round navigator never squeezes round chips', () => {
  const tab = block(STYLES, '.dshc-d-round-tab')
  assert.match(tab, /flex:\s*none;/u)
  assert.match(tab, /white-space:\s*nowrap;/u)
  assert.doesNotMatch(tab, /flex:\s*1(?:;|\s)/u)

  // 轨道负责吸收多余宽度并横向滚动；两侧渐隐只在有溢出时由 data-overflow 打开。
  const track = block(STYLES, '.dshc-d-rounds-track')
  assert.match(track, /overflow-x:\s*auto;/u)
  assert.match(track, /min-width:\s*0;/u)
  const both = block(STYLES, ".dshc-d-rounds-track[data-overflow='both']")
  assert.match(both, /mask-image:\s*linear-gradient/u)

  const rounds = block(STYLES, '.dshc-d-rounds')
  assert.match(rounds, /min-width:\s*0;/u)

  // 副标题随旧卡片一起退役，避免又被加回来挤压高度。
  assert.equal(STYLES.includes('.dshc-d-round-tab-sub'), false)
})


test('five board columns share the capsule color tokens', () => {
  // 同一套 token 同时供气泡胶囊、列头、卡片、状态胶囊使用。
  for (const [id, pair] of Object.entries(BOARD_COLUMN_COLORS)) {
    assert.ok(STYLES.includes(`--dshc-col-${id}: ${pair.light};`), `missing light token ${id}`)
    assert.ok(STYLES.includes(`--dshc-col-${id}: ${pair.dark};`), `missing dark token ${id}`)
  }
  assert.match(block(STYLES, '.dshc-board-column-title::before'), /var\(--dshc-col,/)
  assert.match(block(STYLES, '.dshc-board-count'), /var\(--dshc-col,/)
  assert.match(block(STYLES, ".dshc-board-card[data-status='running']"), /var\(--dshc-col-running\)/)
  // queued 不是独立列：卡片沿用运行中列色，只用「排队中」徽标区分。
  assert.match(block(STYLES, ".dshc-board-card[data-status='queued']"), /var\(--dshc-col-running\)/)
  assert.match(block(STYLES, ".dshc-board-badge[data-tone='queued']"), /var\(--dshc-col-running\)/)
  assert.match(block(STYLES, ".dshc-board-card[data-status='done']"), /var\(--dshc-col-done\)/)
  assert.match(block(STYLES, ".dshc-chip[data-status='review']"), /var\(--dshc-col-review\)/)
  assert.match(block(STYLES, ".dshc-dep-dot[data-status='blocked']"), /var\(--dshc-col-blocked\)/)
  // 旧六列的 queued 色 token 已退役，避免「列里没有、颜色里还有」。
  assert.equal(STYLES.includes('--dshc-col-queued'), false)
  // 列头/卡片不再回退到旧的 brand/state 语义色。
  assert.doesNotMatch(block(STYLES, ".dshc-board-card[data-status='running']"), /dsw-alias-state-success/u)
})

/**
 * 看板视觉降噪（2026-12-03 用户反馈）：
 * 1. 卡片「第 n 轮」不是核心关注点，不再用品牌色高亮；
 * 2. 工作区改为彩色 chip，同 id 同色、深浅主题都有可读的前后景；
 * 3. 顶部筛选条可换行且计数靠右。
 */
test('card round badge is de-emphasized and never brand-highlighted', () => {
  const round = block(STYLES, '.dshc-board-round')
  assert.match(round, /background:\s*none;/u)
  assert.match(round, /color:\s*var\(--dsw-alias-label-quaternary\);/u)
  assert.doesNotMatch(round, /brand-primary/u)
  assert.equal(STYLES.includes(".dshc-board-round[data-current='true']"), false)
})

test('workspace chips have theme-aware tones and ellipsize long names', () => {
  const chip = block(STYLES, '.dshc-ws-chip')
  assert.match(chip, /color:\s*var\(--dshc-ws-fg/u)
  assert.match(chip, /background:\s*var\(--dshc-ws-bg/u)
  assert.match(chip, /border:/u)
  for (let tone = 0; tone < WORKSPACE_TONE_COUNT; tone += 1) {
    assert.match(STYLES, new RegExp(`\\.dshc-ws-chip\\[data-tone='${String(tone)}'\\] \\{ --dshc-ws-fg: #[0-9a-f]{6};`, 'u'))
  }
  assert.ok(WORKSPACE_TONE_COUNT >= 12, 'palette must be at least 12 tones')
  // 深色主题必须重新给一套颜色，不能复用浅色值。
  const dark = STYLES.slice(STYLES.indexOf('@media (prefers-color-scheme: dark)'))
  assert.match(dark, /\.dshc-ws-chip\[data-tone='0'\] \{ --dshc-ws-fg: #[0-9a-f]{6};/u)
  assert.match(dark, new RegExp(`\\.dshc-ws-chip\\[data-tone='${String(WORKSPACE_TONE_COUNT - 1)}'\\] \\{ --dshc-ws-fg: #[0-9a-f]{6};`, 'u'))
  const name = block(STYLES, '.dshc-ws-chip-name')
  assert.match(name, /text-overflow:\s*ellipsis;/u)
  assert.match(name, /white-space:\s*nowrap;/u)
})

test('board filter bar wraps without squeezing columns and right-aligns the result count', () => {
  const bar = block(STYLES, '.dshc-board-filters')
  assert.match(bar, /display:\s*flex;/u)
  assert.match(bar, /flex-wrap:\s*wrap;/u)
  const count = block(STYLES, '.dshc-board-filter-count')
  assert.match(count, /margin-left:\s*auto;/u)
  assert.match(count, /font-variant-numeric:\s*tabular-nums;/u)
})

/**
 * 2026-12-03 卡片 hover/focus 返工：hover 只轻微抬升 + 边框提亮，不改底色色相；
 * 左侧状态色条不能被 hover/依赖高亮覆盖；键盘 focus-visible 用 2px 强调环。
 */
test('card hover lifts and brightens borders without recoloring the card or left status bar', () => {
  const hover = block(STYLES, '.dshc-board-card:hover')
  assert.doesNotMatch(hover, /background/u)
  assert.doesNotMatch(hover, /(^|[^-])border-color:/u)
  assert.match(hover, /transform:\s*translateY\(-1px\);/u)
  assert.match(hover, /border-top-color:\s*var\(--dsw-alias-border-l3\);/u)
  assert.match(hover, /border-right-color:\s*var\(--dsw-alias-border-l3\);/u)
  assert.match(hover, /border-bottom-color:\s*var\(--dsw-alias-border-l3\);/u)

  const focus = block(STYLES, '.dshc-board-card:focus-visible')
  assert.match(focus, /outline:\s*2px solid var\(--dsw-alias-border-selected\);/u)
  assert.match(focus, /outline-offset:\s*2px;/u)

  // 依赖高亮只染三边，不再整卡换底色/覆盖左侧状态条。
  for (const selector of [".dshc-board-card[data-dep-chain='true']", ".dshc-board-card[data-dep-active='true']"]) {
    const dep = block(STYLES, selector)
    assert.doesNotMatch(dep, /background:/u, selector)
    assert.doesNotMatch(dep, /(^|[^-])border-color:/u, selector)
    assert.doesNotMatch(dep, /border-left-color:/u, selector)
  }
})

test('card actions reserve height, hide by default, and expose icon buttons on hover/focus', () => {
  const actions = block(STYLES, '.dshc-board-card-actions')
  assert.match(actions, /min-height:\s*20px;/u)
  assert.match(actions, /opacity:\s*0;/u)
  assert.match(actions, /pointer-events:\s*none;/u)

  const reveal = block(STYLES, '.dshc-board-card:hover .dshc-board-card-actions,\n.dshc-board-card:focus-visible .dshc-board-card-actions,\n.dshc-board-card:focus-within .dshc-board-card-actions')
  assert.match(reveal, /opacity:\s*1;/u)
  assert.match(reveal, /pointer-events:\s*auto;/u)

  const icon = block(STYLES, '.dshc-board-card-icon')
  assert.match(icon, /width:\s*22px;/u)
  assert.match(icon, /height:\s*20px;/u)
  assert.match(block(STYLES, '.dshc-board-card-icon:focus-visible'), /outline:\s*2px solid/u)
  assert.match(block(STYLES, '.dshc-board-card-run'), /font-variant-numeric:\s*tabular-nums;/u)
})
