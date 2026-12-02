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
import { BOARD_COLUMN_COLORS } from '../../src/client/board-colors.ts'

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
 * 卡片 meta 行（2026-11-28 用户反馈截图：优先级「普通」被拆成两行）。
 *
 * `.dshc-board-card-meta` 是 `flex-wrap: nowrap`，但 CJK 文本的最小内容宽度只有一个字宽，
 * 徽章没有 `white-space: nowrap` 时会被 flex 压缩到一字一行；同时要 `flex: none`
 * 避免被 workspace 的长名字挤压。列被拖窄时应当由 workspace 省略号让位，不是徽章换行。
 */
test('board card meta badges never wrap their label', () => {
  const priority = block(STYLES, '.dshc-board-priority')
  assert.match(priority, /white-space:\s*nowrap;/u)
  assert.match(priority, /flex:\s*none;/u)

  const round = block(STYLES, '.dshc-board-round')
  assert.match(round, /white-space:\s*nowrap;/u)

  const downstream = block(STYLES, '.dshc-board-downstream')
  assert.match(downstream, /white-space:\s*nowrap;/u)

  // meta 行本身必须能收缩：workspace 靠省略号让位，否则徽章会被挤出卡片。
  const meta = block(STYLES, '.dshc-board-card-meta')
  assert.match(meta, /min-width:\s*0;/u)
  const workspace = block(STYLES, '.dshc-board-card-workspace')
  assert.match(workspace, /text-overflow:\s*ellipsis;/u)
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


test('six board columns share the capsule color tokens', () => {
  // 同一套 token 同时供气泡胶囊、列头、卡片、状态胶囊使用。
  for (const [id, pair] of Object.entries(BOARD_COLUMN_COLORS)) {
    assert.ok(STYLES.includes(`--dshc-col-${id}: ${pair.light};`), `missing light token ${id}`)
    assert.ok(STYLES.includes(`--dshc-col-${id}: ${pair.dark};`), `missing dark token ${id}`)
  }
  assert.match(block(STYLES, '.dshc-board-column-title::before'), /var\(--dshc-col,/)
  assert.match(block(STYLES, '.dshc-board-count'), /var\(--dshc-col,/)
  assert.match(block(STYLES, ".dshc-board-card[data-status='running']"), /var\(--dshc-col-running\)/)
  assert.match(block(STYLES, ".dshc-board-card[data-status='queued']"), /var\(--dshc-col-queued\)/)
  assert.match(block(STYLES, ".dshc-board-card[data-status='done']"), /var\(--dshc-col-done\)/)
  assert.match(block(STYLES, ".dshc-chip[data-status='review']"), /var\(--dshc-col-review\)/)
  assert.match(block(STYLES, ".dshc-dep-dot[data-status='blocked']"), /var\(--dshc-col-blocked\)/)
  // 列头/卡片不再回退到旧的 brand/state 语义色。
  assert.doesNotMatch(block(STYLES, ".dshc-board-card[data-status='running']"), /dsw-alias-state-success/u)
})
