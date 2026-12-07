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
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { STYLES } from '../../src/client/styles.ts'
import { BOARD_COLUMN_COLORS, WORKSPACE_TONE_COUNT } from '../../src/client/board-colors.ts'

const CLIENT_DIR = fileURLToPath(new URL('../../src/client/', import.meta.url))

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
 * 卡片三段结构（2026-12-04 A v3）：
 * 标题行 → 胶囊行（工作区 / 优先级 / 轮次）→ 底行。
 * 三项共用同一套 18px chip shell；胶囊行不换行，工作区可收缩省略。
 */
test('board card chips share one 18px shell in a single non-wrapping row', () => {
  const row = block(STYLES, '.dshc-board-card-chips')
  assert.match(row, /display:\s*flex;/u)
  assert.match(row, /align-items:\s*center;/u)
  assert.match(row, /gap:\s*4px;/u)
  assert.match(row, /min-width:\s*0;/u)
  assert.match(row, /overflow:\s*hidden;/u)
  assert.match(row, /white-space:\s*nowrap;/u)

  // 三枚胶囊必须来自同一个 shell，而不是各自一套尺寸。
  const shell = block(STYLES, ':is(.dshc-ws-chip, .dshc-board-priority, .dshc-board-round)')
  for (const decl of [
    /display:\s*inline-flex;/u,
    /align-items:\s*center;/u,
    /height:\s*18px;/u,
    /padding:\s*0 6px;/u,
    /border-radius:\s*999px;/u,
    /border:\s*1px solid;/u,
    /font-size:\s*10px;/u,
    /line-height:\s*16px;/u,
  ]) {
    assert.match(shell, decl, String(decl))
  }

  // 工作区可收缩并省略；优先级/轮次固定不换行。
  const workspace = block(STYLES, '.dshc-board-card-workspace')
  assert.match(workspace, /flex:\s*0 1 auto;/u)
  assert.match(workspace, /min-width:\s*0;/u)
  assert.match(block(STYLES, '.dshc-ws-chip-name'), /text-overflow:\s*ellipsis;/u)
  assert.match(block(STYLES, '.dshc-board-priority'), /flex:\s*none;/u)
  assert.match(block(STYLES, '.dshc-board-round'), /flex:\s*none;/u)
  assert.match(block(STYLES, '.dshc-board-round'), /font-variant-numeric:\s*tabular-nums;/u)

  // 旧的两行 meta 组已退役，避免结构回退。
  assert.equal(STYLES.includes('.dshc-board-card-meta {'), false)
  assert.equal(STYLES.includes('.dshc-board-card-meta-tail'), false)
  assert.equal(STYLES.includes('.dshc-board-card-chip-group'), false)
})

test('card priority chips use semantic tints and round stays neutral', () => {
  assert.match(block(STYLES, ".dshc-board-priority[data-priority='high']"), /state-warn-primary/u)
  assert.match(block(STYLES, ".dshc-board-priority[data-priority='urgent']"), /state-error-primary/u)
  assert.match(block(STYLES, ".dshc-board-priority[data-priority='low']"), /label-quaternary/u)
  const normal = block(STYLES, '.dshc-board-priority')
  assert.match(normal, /background:\s*var\(--dsw-alias-bg-layer-2\);/u)
  const round = block(STYLES, '.dshc-board-round')
  assert.match(round, /background:\s*var\(--dsw-alias-bg-layer-2\);/u)
  assert.doesNotMatch(round, /brand-primary/u)
})

test('task modal keeps the title in the fixed header and meta chips below it', () => {
  const modal = block(STYLES, '.dshc-dm')
  assert.match(modal, /grid-template-rows:\s*auto minmax\(0, 1fr\) auto;/u)
  const title = block(STYLES, '.dshc-dm-title')
  assert.match(title, /white-space:\s*nowrap;/u)
  assert.match(title, /text-overflow:\s*ellipsis;/u)
  const meta = block(STYLES, '.dshc-dm-submeta')
  assert.match(meta, /display:\s*flex;/u)
  assert.match(meta, /flex-wrap:\s*wrap;/u)
  const dot = block(STYLES, '.dshc-dm-submeta .dshc-dm-dot')
  assert.match(dot, /border-radius:\s*50%;/u)
  // 左列不再重复标题 / 能力 / 独立操作模块（原型第 2 轮第 1–3 条）。
  const source = readFileSync(join(CLIENT_DIR, 'TaskModal.tsx'), 'utf8')
  assert.equal(source.includes('board.modal.capabilities'), false)
  assert.equal(source.includes('dshc-dm-actions'), false)
  // 头部不再重复状态徽标；状态只保留在左列概览与底栏。
  assert.equal(STYLES.includes('.dshc-dm-title-row .dshc-d-status'), false)
  const headerStart = source.indexOf('<header className="dshc-dm-head">')
  const headerEnd = source.indexOf('</header>', headerStart)
  assert.ok(headerStart >= 0 && headerEnd > headerStart, 'missing task modal header')
  assert.equal(source.slice(headerStart, headerEnd).includes('dshc-d-status'), false)
  assert.match(source, /className="dshc-dm-meta"[\s\S]*className="dshc-d-status"/u)
})

test('waiting dependency edges keep the amber dashed + casing treatment', () => {
  const waiting = block(STYLES, ".dshc-dep-edge[data-state='waiting']")
  assert.match(waiting, /stroke:\s*var\(--dsw-alias-state-warn-primary\);/u)
  assert.match(waiting, /stroke-dasharray:\s*4 3;/u)
  const casing = block(STYLES, '.dshc-dep-edge-casing')
  assert.match(casing, /stroke-width:\s*6;/u)
})

/**
 * 关联整组高亮（2026-12-07 方案 A「关系轨」）：关系不再用虚线外框表达。
 * 静止态没有轨；悬停/聚焦出整组后，组内卡在右缘淡入 4px 分段竖轨，
 * 段数=关系种类、段色来自可注册关系边的 CSS 变量；组外卡淡出。
 */
test('relation rails replace dashed rings and only light up inside the highlight group', () => {
  assert.match(block(STYLES, '.dshc-board'), /--dshc-session-accent: #[0-9a-f]{6};/u)
  assert.match(block(STYLES, '.dshc-board'), /--dshc-board-accent:/u)
  // 旧的两圈虚线（outline + ::after）与 secondary 外框全部退役。
  assert.equal(STYLES.includes('--dshc-rel-ring'), false)
  assert.equal(STYLES.includes('data-rel-secondary'), false)
  const rail = block(STYLES, '.dshc-rel-rail')
  assert.match(rail, /position:\s*absolute;/u)
  assert.match(rail, /right:\s*-5px;/u)
  assert.match(rail, /width:\s*4px;/u)
  assert.match(rail, /opacity:\s*0;/u)
  assert.match(rail, /transition:[^;]*opacity \.16s ease/u)
  const seg = block(STYLES, '.dshc-rel-seg')
  assert.match(seg, /background:\s*var\(--dshc-rel-seg,\s*var\(--dshc-board-accent\)\);/u)
  const lit = block(STYLES, ".dshc-board-card[data-rel-chain='true'] .dshc-rel-rail")
  assert.match(lit, /opacity:\s*1;/u)
  assert.match(lit, /drop-shadow/u)
  const anchor = block(STYLES, ".dshc-board-card[data-rel-active='true']")
  assert.match(anchor, /border-color:\s*color-mix/u)
  // 关系不再借用 outline；outline 只留给 :focus-visible。
  assert.doesNotMatch(anchor, /outline:/u)
  assert.match(block(STYLES, ".dshc-board-card[data-rel-dim='true']"), /opacity:\s*\.3;/u)
  const hint = block(STYLES, '.dshc-board-hover-hint')
  assert.match(hint, /position:\s*absolute;/u)
  assert.match(hint, /color:\s*var\(--dshc-session-accent\);/u)
  // 标题是主文本：过长只省略号截断，不换行撑高头部。
  const hintTitle = block(STYLES, '.dshc-board-hover-hint .dshc-board-hover-title')
  assert.match(hintTitle, /min-width:\s*0;/u)
  assert.match(hintTitle, /text-overflow:\s*ellipsis;/u)
})

/**
 * 2026-12-07 用户反馈：悬停整组高亮时，右缘 4px 关系轨压在卡片右下角操作行上，
 * 「×（取消任务）」被轨遮住、不好点。修复约束：轨必须整体退到卡片边框外，
 * 操作行保持 right:7px 不动；列 body 的 8px padding 提供留白，轨不占文档流，
 * 所以静止态与悬停态卡片布局一致、按钮不移位。
 */
test('relation rail sits outside the card border and cannot cover card action buttons', () => {
  const rail = block(STYLES, '.dshc-rel-rail')
  const railRight = Number(/right:\s*(-?[\d.]+)px;/u.exec(rail)?.[1])
  const railWidth = Number(/width:\s*([\d.]+)px;/u.exec(rail)?.[1])
  assert.ok(Number.isFinite(railRight) && railRight < 0, `rail right must be negative (outside card), got ${String(railRight)}`)
  assert.ok(Number.isFinite(railWidth) && railWidth > 0, `rail width missing, got ${String(railWidth)}`)
  // 外边距坐标系：0 = 卡片 padding 右沿，正数向列内。轨必须从 padding 外沿起算。
  const railOuter = -railRight
  const railInner = railOuter - railWidth
  assert.ok(railInner >= 0, `rail inner edge ${String(railInner)}px still intrudes into card content`)

  const actions = block(STYLES, '.dshc-board-card-actions')
  const actionsRight = Number(/right:\s*([\d.]+)px;/u.exec(actions)?.[1])
  assert.ok(Number.isFinite(actionsRight) && actionsRight > 0, `action right must stay inside card, got ${String(actionsRight)}`)
  // 轨左沿在外、操作行右沿在内，中间至少留 1px，保证 22px 按钮的右沿不在轨下。
  assert.ok(railInner + actionsRight >= 1, `rail/action clearance ${String(railInner + actionsRight)}px is too small`)

  const body = block(STYLES, '.dshc-board-column-body')
  const gutter = Number(/padding:\s*([\d.]+)px;/u.exec(body)?.[1])
  assert.ok(Number.isFinite(gutter) && gutter >= railOuter + 2, `column gutter ${String(gutter)}px cannot hold ${String(railOuter)}px rail outside the card`)
  // 轨不能改回占流布局，否则静止/悬停会出现卡片跳动。
  assert.match(rail, /position:\s*absolute;/u)
  assert.doesNotMatch(rail, /(?:^|;)\s*(?:margin|transform|translate)/u)
})

/**
 * timeline 只保留轮次 chip（2026-12-06 第 2 轮第 7 条）：
 * 轮数没有上限，chip 必须 `flex: none` + `nowrap` 并横向滚动，不能平分宽度。
 */
test('timeline round chips scroll horizontally and never squeeze', () => {
  const row = block(STYLES, '.dshc-dm-filter-row')
  assert.match(row, /display:\s*flex;/u)
  assert.match(row, /overflow-x:\s*auto;/u)
  const chip = block(STYLES, '.dshc-dm-filter')
  assert.match(chip, /flex:\s*none;/u)
  assert.match(chip, /white-space:\s*nowrap;/u)
  assert.doesNotMatch(chip, /flex:\s*1(?:;|\s)/u)
  const active = block(STYLES, ".dshc-dm-filter[data-active='true']")
  assert.match(active, /background:\s*var\(--dsw-alias-bg-layer-2\);/u)
  // 类型 / 角色筛选已退役；只剩轮次 chip。
  assert.equal(STYLES.includes('.dshc-dm-type-filter'), false)
})

test('centered task modal uses the prototype dimensions and responsive breakpoints', () => {
  const modal = block(STYLES, '.dshc-dm')
  assert.match(modal, /position:\s*fixed;/u)
  assert.match(modal, /left:\s*50%; top:\s*50%; transform:\s*translate\(-50%, -50%\);/u)
  assert.match(modal, /width:\s*min\(1180px, calc\(100vw - 72px\)\);/u)
  assert.match(modal, /height:\s*min\(820px, calc\(100vh - 96px\)\);/u)
  const body = block(STYLES, '.dshc-dm-body')
  assert.match(body, /grid-template-columns:\s*390px minmax\(0, 1fr\);/u)
  assert.match(block(STYLES, '.dshc-dm-meta'), /overflow-y:\s*auto;/u)
  assert.match(block(STYLES, '.dshc-dm-timeline-scroll'), /overflow-y:\s*auto;/u)

  const medium = STYLES.slice(STYLES.indexOf('@media (max-width: 960px)'), STYLES.indexOf('@media (max-width: 640px)'))
  assert.match(medium, /\.dshc-dm-body \{ display: block; overflow-y: auto; \}/u)
  assert.match(medium, /\.dshc-dm-timeline-scroll \{ overflow: visible;/u)
  const narrow = STYLES.slice(STYLES.indexOf('@media (max-width: 640px)'), STYLES.indexOf('@media (prefers-reduced-motion: reduce)'))
  assert.match(narrow, /width:\s*100vw; height:\s*100dvh;/u)
})

test('timeline cards carry role icons, risk tints and a full-card click target', () => {
  assert.match(block(STYLES, '.dshc-dm-event-body'), /cursor:\s*pointer;/u)
  assert.match(block(STYLES, '.dshc-dm-dot'), /border-radius:\s*50%;/u)
  assert.match(block(STYLES, ".dshc-dm-dot[data-actor='commander']"), /brand-primary/u)
  assert.match(block(STYLES, ".dshc-dm-dot[data-actor='session']"), /state-success-primary/u)
  assert.match(block(STYLES, ".dshc-dm-dot[data-actor='user']"), /--dshc-dm-user/u)
  assert.match(block(STYLES, ".dshc-dm-event[data-risk='danger'] .dshc-dm-event-body"), /state-error-primary/u)
  assert.match(block(STYLES, ".dshc-dm-event[data-risk='warning'] .dshc-dm-event-body"), /state-warn-primary/u)
  assert.match(block(STYLES, ".dshc-dm-event[data-expanded='true'] .dshc-dm-chevron svg"), /rotate\(180deg\)/u)
})


test('five board columns share the capsule color tokens', () => {
  // 同一套 token 同时供气泡胶囊、列头、卡片、状态胶囊使用。
  for (const [id, pair] of Object.entries(BOARD_COLUMN_COLORS)) {
    assert.ok(STYLES.includes(`--dshc-col-${id}: ${pair.light};`), `missing light token ${id}`)
    assert.ok(STYLES.includes(`--dshc-col-${id}: ${pair.dark};`), `missing dark token ${id}`)
  }
  assert.match(block(STYLES, '.dshc-board-column-title::before'), /var\(--dshc-col,/)
  assert.match(block(STYLES, '.dshc-board-count'), /var\(--dshc-col,/)
  // A v3：状态常驻只由泳道列头表达，卡内静态无状态色条。
  const card = block(STYLES, '.dshc-board-card')
  assert.match(card, /border:\s*1px solid var\(--dsw-alias-border-l1\);/u)
  assert.doesNotMatch(card, /border-left:\s*3px/u)
  // 卡片的悬停色条也复用同一套泳道 token（不是另造颜色）。
  assert.match(block(STYLES, ".dshc-board-card[data-status='running']"), /--dshc-card-status:\s*var\(--dshc-col-running\);/u)
  // queued 不是独立列：并入运行中列，只保留「排队中」徽标。
  assert.match(block(STYLES, ".dshc-board-badge[data-tone='queued']"), /var\(--dshc-col-running\)/)
  assert.match(block(STYLES, ".dshc-chip[data-status='review']"), /var\(--dshc-col-review\)/)
  assert.match(block(STYLES, ".dshc-dep-dot[data-status='blocked']"), /var\(--dshc-col-blocked\)/)
  // 旧六列的 queued 色 token 已退役，避免「列里没有、颜色里还有」。
  assert.equal(STYLES.includes('--dshc-col-queued'), false)
})

/**
 * 看板视觉降噪（2026-12-03 用户反馈）：
 * 1. 卡片「第 n 轮」不是核心关注点，不再用品牌色高亮（A v3 改为中性胶囊）；
 * 2. 工作区改为彩色 chip，同 id 同色、深浅主题都有可读的前后景；
 * 3. 顶部筛选条可换行且计数靠右。
 */
test('card round chip stays neutral and never brand-highlighted', () => {
  const round = block(STYLES, '.dshc-board-round')
  assert.match(round, /background:\s*var\(--dsw-alias-bg-layer-2\);/u)
  assert.match(round, /color:\s*var\(--dsw-alias-label-tertiary\);/u)
  assert.doesNotMatch(round, /brand-primary/u)
  assert.equal(STYLES.includes(".dshc-board-round[data-current='true']"), false)
})

test('workspace chips have theme-aware tones and ellipsize long names', () => {
  const chip = block(STYLES, '.dshc-ws-chip')
  assert.match(chip, /color:\s*var\(--dshc-ws-fg/u)
  assert.match(chip, /background:\s*var\(--dshc-ws-bg/u)
  assert.match(chip, /border-color:\s*var\(--dshc-ws-bd/u)
  // 1px 边框本体来自三项共用的 chip shell。
  assert.match(block(STYLES, ':is(.dshc-ws-chip, .dshc-board-priority, .dshc-board-round)'), /border:\s*1px solid;/u)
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
 * 键盘 focus-visible 用 2px 强调环；左缘状态色条交给 ::before 单独浮出，
 * hover 规则本身不得 background / 整体 border-color 覆盖它。
 */
test('card hover lifts and brightens borders without recoloring the card or left status bar', () => {
  const hover = block(STYLES, '.dshc-board-card:hover')
  assert.doesNotMatch(hover, /background/u)
  assert.doesNotMatch(hover, /(^|[^-])border-color:/u)
  assert.doesNotMatch(hover, /border-left/u)
  assert.match(hover, /transform:\s*translateY\(-1px\);/u)
  assert.match(hover, /border-top-color:\s*var\(--dsw-alias-border-l3\);/u)
  assert.match(hover, /border-right-color:\s*var\(--dsw-alias-border-l3\);/u)
  assert.match(hover, /border-bottom-color:\s*var\(--dsw-alias-border-l3\);/u)

  const focus = block(STYLES, '.dshc-board-card:focus-visible')
  assert.match(focus, /outline:\s*2px solid var\(--dsw-alias-border-selected\);/u)
  assert.match(focus, /outline-offset:\s*2px;/u)

  // 关系高亮只用右缘轨：不整卡换底色、不覆盖左侧状态条，也不画外框。
  const chainRail = block(STYLES, ".dshc-board-card[data-rel-chain='true'] .dshc-rel-rail")
  assert.doesNotMatch(chainRail, /background:/u)
  const relActive = block(STYLES, ".dshc-board-card[data-rel-active='true']")
  assert.doesNotMatch(relActive, /background:/u)
  assert.doesNotMatch(relActive, /outline:/u)
  assert.doesNotMatch(relActive, /box-shadow:/u)
  assert.doesNotMatch(relActive, /border-left-color:/u)
})

/**
 * 2026-12-04 用户反馈「任务卡 hover/focus 时少了左侧色块」：
 * 那块色其实是 v0.2.31 及更早的 `border-left: 3px` 状态色条（A v3 为不重复状态删掉）。
 * 恢复方式：静态隐藏，hover / 键盘聚焦时由 ::before 在左缘浮出 3px 状态色条。
 *
 * 2026-12-04 二次反馈「色条跟边框没衔接」：色条必须是一整层覆盖边框盒、圆角继承卡片，
 * 再用渐变只留左侧 3px；不能是 3px 宽 + 10px 圆角的小盒子（CSS 会把圆角压成 3px，
 * 上下端跑出卡片圆角、左边框亮线露出）。
 */
test('card reveals the 3px status bar only on hover or keyboard focus', () => {
  const bar = block(STYLES, '.dshc-board-card::before')
  assert.match(bar, /position:\s*absolute;/u)
  // 上下左右各外扩 1px：伪元素盒 = 卡片边框盒，能压住左侧 1px 边框。
  assert.match(bar, /inset:\s*-1px;/u)
  // 圆角继承卡片：色条外沿与左边框是同一条 10px 曲线（不能写死 10px 0 0 10px 的小盒子几何）。
  assert.match(bar, /border-radius:\s*inherit;/u)
  // 只保留左侧 3px：整层渐变硬切，而不是 width:3px 的窄盒。
  assert.match(bar, /linear-gradient\(90deg,\s*var\(--dshc-card-status,\s*transparent\) 0 3px,\s*transparent 3px\)/u)
  assert.doesNotMatch(bar, /width:\s*3px/u)
  // 卡片本体仍是 10px 圆角，色条靠 inherit 跟随。
  assert.match(block(STYLES, '.dshc-board-card'), /border-radius:\s*10px;/u)
  // 静态态必须看不见：状态常驻只由泳道列头表达（A v3）。
  assert.match(bar, /opacity:\s*0;/u)
  assert.match(bar, /pointer-events:\s*none;/u)

  const reveal = block(STYLES, '.dshc-board-card:hover::before,\n.dshc-board-card:focus-visible::before,\n.dshc-board-card:focus-within::before')
  assert.match(reveal, /opacity:\s*1;/u)

  // 卡片状态色条复用泳道 token；queued 并入运行中列，不另造颜色。
  const expected: Array<[string, string]> = [
    ['draft', 'proposed'],
    ['proposed', 'proposed'],
    ['queued', 'running'],
    ['running', 'running'],
    ['blocked', 'blocked'],
    ['review', 'review'],
    ['done', 'done'],
  ]
  for (const [status, token] of expected) {
    const rule = block(STYLES, `.dshc-board-card[data-status='${status}']`)
    assert.match(rule, new RegExp(`--dshc-card-status:\\s*var\\(--dshc-col-${token}\\);`, 'u'), status)
  }
  // 色条只在伪元素里，静态卡片本体仍不得有 border-left。
  assert.doesNotMatch(block(STYLES, '.dshc-board-card'), /border-left/u)
})


test('card actions overlay the foot right side without reserving height', () => {
  const actions = block(STYLES, '.dshc-board-card-actions')
  assert.match(actions, /position:\s*absolute;/u)
  assert.match(actions, /right:\s*7px;/u)
  assert.match(actions, /bottom:\s*5px;/u)
  assert.match(actions, /opacity:\s*0;/u)
  assert.match(actions, /pointer-events:\s*none;/u)
  // A v3：操作不再占一行 20px 空位，hover 才接管底行右端。
  assert.doesNotMatch(actions, /min-height/u)

  const reveal = block(STYLES, '.dshc-board-card:hover .dshc-board-card-actions,\n.dshc-board-card:focus-visible .dshc-board-card-actions,\n.dshc-board-card:focus-within .dshc-board-card-actions')
  assert.match(reveal, /opacity:\s*1;/u)
  assert.match(reveal, /pointer-events:\s*auto;/u)

  const cap = block(STYLES, '.dshc-board-card-cap')
  assert.match(cap, /margin-left:\s*auto;/u)
  const capFade = block(STYLES, '.dshc-board-card:hover .dshc-board-card-cap,\n.dshc-board-card:focus-visible .dshc-board-card-cap,\n.dshc-board-card:focus-within .dshc-board-card-cap')
  assert.match(capFade, /opacity:\s*0;/u)

  const icon = block(STYLES, '.dshc-board-card-icon')
  assert.match(icon, /width:\s*22px;/u)
  assert.match(icon, /height:\s*20px;/u)
  assert.match(block(STYLES, '.dshc-board-card-icon:focus-visible'), /outline:\s*2px solid/u)
  assert.match(block(STYLES, '.dshc-board-card-run'), /font-variant-numeric:\s*tabular-nums;/u)
})

test('card foot merges run duration and steps, hiding only absolute time in narrow containers', () => {
  const foot = block(STYLES, '.dshc-board-card-foot')
  assert.match(foot, /display:\s*flex;/u)
  assert.match(foot, /min-height:\s*14px;/u)
  assert.match(foot, /border-top:\s*1px solid var\(--dsw-alias-border-l1\);/u)
  assert.match(block(STYLES, '.dshc-board-card-run-group'), /flex:\s*none;/u)
  assert.match(block(STYLES, '.dshc-board-card-when'), /font-variant-numeric:\s*tabular-nums;/u)

  const card = block(STYLES, '.dshc-board-card')
  assert.match(card, /container-type:\s*inline-size;/u)
  assert.match(card, /container-name:\s*card;/u)

  const at = STYLES.indexOf('@container card (max-width: 205px)')
  assert.ok(at >= 0, 'missing narrow container query')
  const narrow = STYLES.slice(at, at + 260)
  assert.match(narrow, /\.dshc-board-card-when/u)
  assert.match(narrow, /data-when-sep='true'/u)
  // 只收绝对时间；时长/步数必须留着。
  assert.doesNotMatch(narrow, /\.dshc-board-card-run\b/u)
  assert.doesNotMatch(narrow, /\.dshc-board-card-steps\b/u)
})

test('card renders no static status text or left status bar', () => {
  // 状态词与常驻色条已删除；色条只在 hover/focus 的 ::before 里出现（见上一条用例）。
  assert.equal(STYLES.includes('.dshc-board-card-status'), false)
  assert.equal(STYLES.includes('.dshc-board-card-badges'), false)
  assert.doesNotMatch(block(STYLES, '.dshc-board-card'), /border-left/u)
})

test('unread review marker is a small badge plus a subtle card outline', () => {
  // 角标沿用 9px 徽标 shell；用品牌色而不是状态色，避免与阻塞/优先级抢语义。
  const badge = block(STYLES, ".dshc-board-badge[data-tone='unread']")
  assert.match(badge, /color:\s*var\(--dsw-alias-brand-primary\);/u)
  assert.match(badge, /border-color:\s*var\(--dsw-alias-brand-primary\);/u)
  // 卡片只加一圈淡描边；不做左侧状态条（状态仍由泳道承担）。
  const card = block(STYLES, ".dshc-board-card[data-unread='true']")
  assert.match(card, /border-color:\s*color-mix\(/u)
  assert.doesNotMatch(card, /border-left/u)
})

test('unread badge centers on the title first line for one- and two-line titles', () => {
  // 标题与徽标容器共用同一个行高变量：容器高度 = 标题首行行高，badge 在容器内居中。
  // 旧实现用 margin-top: 2px 估算，字号/行高一旦变化角标就会偏上/偏下。
  const card = block(STYLES, '.dshc-board-card')
  assert.match(card, /--dshc-board-title-line:\s*17\.5px;/u)

  const title = block(STYLES, '.dshc-board-card-title')
  assert.match(title, /font-size:\s*12\.5px;/u)
  assert.match(title, /line-height:\s*var\(--dshc-board-title-line\);/u)

  const flags = block(STYLES, '.dshc-board-card-flags')
  assert.match(flags, /display:\s*inline-flex;/u)
  assert.match(flags, /align-items:\s*center;/u)
  assert.match(flags, /height:\s*var\(--dshc-board-title-line\);/u)
  assert.doesNotMatch(flags, /margin-top/u)
  assert.doesNotMatch(flags, /align-self/u)

  // 标题换到第二行时徽标仍贴首行右上（head 顶部对齐），不会被拉到两行中线。
  assert.match(block(STYLES, '.dshc-board-card-head'), /align-items:\s*flex-start;/u)
  // 未读仍是 15px 小胶囊，由容器负责居中，而不是自己撑高。
  assert.match(block(STYLES, '.dshc-board-badge'), /height:\s*15px;/u)
})

/**
 * 卡片移动动效（2026-12-06）：
 * 飞层在列滚动容器外、看板自己的 stacking context 内；目标槽用虚线占位；
 * 排序卡 z-index 6；列 body 关闭 overflow-anchor，避免增删卡时浏览器自己补滚动。
 */
test('board motion styles keep the flight layer, target slot and sort lift', () => {
  const board = block(STYLES, '.dshc-board')
  assert.match(board, /isolation:\s*isolate;/u)
  const layer = block(STYLES, '.dshc-board-flight-layer')
  assert.match(layer, /position:\s*fixed;/u)
  assert.match(layer, /z-index:\s*30;/u)
  assert.match(layer, /pointer-events:\s*none;/u)
  const target = block(STYLES, ".dshc-board-card[data-motion-target='true']")
  assert.match(target, /border-style:\s*dashed;/u)
  assert.match(target, /pointer-events:\s*none;/u)
  const sort = block(STYLES, ".dshc-board-card[data-motion-sort='true']")
  assert.match(sort, /z-index:\s*6;/u)
  const body = block(STYLES, '.dshc-board-column-body')
  assert.match(body, /overflow-anchor:\s*none;/u)
  const deps = block(STYLES, ".dshc-board[data-motion-active='true'] .dshc-deps-layer")
  assert.match(deps, /opacity:\s*0;/u)
  // hover 抬升必须在动画期间被压制，否则与 FLIP transform 叠加。
  assert.match(block(STYLES, ".dshc-board-card[data-motion='true']:hover"), /transform:\s*none;/u)
})

test('requirement is a third rail color and renders as small card print, never a static rail', () => {
  const board = block(STYLES, '.dshc-board')
  assert.match(board, /--dshc-requirement-accent:\s*#d99a2b;/u)
  assert.match(STYLES, /@media \(prefers-color-scheme: dark\) \{[\s\S]*?--dshc-requirement-accent:\s*#f0b44c;/u)
  // 卡片需求是任务属性：10px 小字、单行省略。
  const req = block(STYLES, '.dshc-board-card-req')
  assert.match(req, /font-size:\s*10px;/u)
  assert.match(req, /line-height:\s*14px;/u)
  assert.match(block(STYLES, '.dshc-board-card-req-name'), /text-overflow:\s*ellipsis;/u)
  assert.doesNotMatch(block(STYLES, '.dshc-board-card-req'), /background:|border-radius:/u)
  // 轨仍只在组内淡入：默认透明，data-rel-chain=true 才 1。
  assert.match(block(STYLES, '.dshc-rel-rail'), /opacity:\s*0;/u)
  assert.match(block(STYLES, ".dshc-board-card[data-rel-chain='true'] .dshc-rel-rail"), /opacity:\s*1;/u)
  // 旧的双层虚线外框方案不得回退。
  assert.equal(STYLES.includes('--dshc-rel-ring'), false)
  assert.equal(STYLES.includes('data-rel-secondary'), false)
})
