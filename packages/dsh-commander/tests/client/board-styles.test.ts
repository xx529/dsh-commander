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

test('agents metric chip reuses the existing metric band accent (no new layout/width rules)', () => {
  assert.match(STYLES, /\.dshc-card-metric\[data-metric='agents'\] \{ --dshc-metric-accent: var\(--dsw-alias-label-secondary\); \}/u)
  assert.match(STYLES, /\.dshc-card-metric\[data-metric='capability'\] \{ --dshc-metric-accent: var\(--dsw-alias-label-secondary\); \}/u)
  assert.equal(STYLES.includes("data-metric='subagents'"), false, 'old subagents chip accent removed')
  assert.equal(STYLES.includes("data-metric='teammates'"), false, 'old teammates chip accent removed')
  // 沿用同一条指标带：可换行 + 原有容器查询，不新增 fixed width / nowrap 整带规则。
  assert.match(STYLES, /\.dshc-card-metrics \{[^}]*flex-wrap: wrap;/u)
  assert.match(STYLES, /@container card \(max-width: 208px\)/u)
  assert.equal(/data-metric='agents'[^}]*width:/u.test(STYLES), false)
})

/**
 * 卡片三段结构（2026-12-04 A v3）：
 * 标题行 → 胶囊行（工作区 / 优先级 / 轮次）→ 底行。
 * 三项共用同一套 18px chip shell；胶囊行不换行，工作区可收缩省略。
 */
test('card title is 13.5px/600 with 18px line and the two-line clamp preserved', () => {
  const title = block(STYLES, '.dshc-board-card-title')
  assert.match(title, /font-size:\s*13\.5px;/u)
  assert.match(title, /font-weight:\s*600;/u)
  assert.match(title, /line-height:\s*var\(--dshc-board-title-line\);/u)
  assert.match(title, /-webkit-line-clamp:\s*2;/u)
  assert.match(block(STYLES, '.dshc-board-card'), /--dshc-board-title-line:\s*18px;/u)
  // v0.5.18 紧凑密度：卡 padding 8 10 / gap 3（v0.5.17: 12 / 10）。
  assert.match(block(STYLES, '.dshc-board-card'), /gap:\s*3px; padding:\s*8px 10px;/u)
})

/**
 * v0.5.52 标题自然换行：v0.5.28 的 `text-wrap: balance` 与两行 clamp 叠加会把标题强制配平
 * （用户截图「调研 dsh-commander 跨 / 实例的 Agent 协议与架构」）。标题应先用满可用宽度再折行。
 */
test('task card titles wrap naturally: no text-wrap balance/pretty; all card forms share the fixed rule', () => {
  // 全表不得再有任何 balance/pretty 强制配平（独立单测会从 styles.ts 整段读）。
  const css = STYLES.replace(/\/\*[\s\S]*?\*\//g, '')
  assert.equal(/text-wrap\s*:\s*(?:balance|pretty)/u.test(css), false, 'forced balanced wrapping must stay removed')
  const title = block(STYLES, '.dshc-board-card-title')
  assert.match(title, /-webkit-line-clamp:\s*2;/u, 'two-line clamp stays')
  assert.match(title, /overflow-wrap:\s*anywhere;/u, 'long token wrapping stays')
  // 五列看板（详细/紧凑共用同一卡片节点）与运行中列的外来会话卡共用 .dshc-board-card-title。
  const boardSource = readFileSync(join(CLIENT_DIR, 'BoardPage.tsx'), 'utf8')
  const foreignSource = readFileSync(join(CLIENT_DIR, 'ForeignSessionCard.tsx'), 'utf8')
  assert.match(boardSource, /className="dshc-board-card-title"/u)
  assert.match(foreignSource, /className="dshc-board-card-title dshc-foreign-card-title"/u)
  // TaskModal（.dshc-dm-title，桌面 nowrap+ellipsis / ≤640 自然折行）与 ArchivePane（h4，两行 clamp）
  // 本来就从未使用 balance，保持原样、不受本轮影响。
  assert.doesNotMatch(block(STYLES, '.dshc-dm-title'), /text-wrap/u)
  assert.doesNotMatch(block(STYLES, '.dshc-archive-card h4'), /text-wrap/u)
})

/**
 * v0.5.45 密度统一：紧凑不再有自己的字号 / 内边距 / 列间距，直接复用详细卡的容器规则；
 * 紧凑只保留 顶行 + 标题 + 指标胶囊行，其余正文在 JSX 不渲染。
 */
test('compact density has no compact-only type, padding or column-gap rules (reuses detailed card)', () => {
  assert.equal(STYLES.includes(".dshc-board-card[data-density='compact']"), false)
  assert.equal(STYLES.includes('.dshc-board-card-compact-workspace'), false)
  assert.equal(STYLES.includes(".dshc-board[data-density='compact'] .dshc-board-column-body"), false)
  // 指标胶囊行没有紧凑版覆盖：沿用 .dshc-card-metrics 的同一套样式。
  assert.equal(STYLES.includes(".dshc-board-card[data-density='compact'] .dshc-card-metrics"), false)
})

test('density toggle is hover-only, last flex item of the metrics strip after the last chip (26×26, radius 6)', () => {
  const toggle = block(STYLES, '.dshc-board-card-density-toggle')
  // v0.5.53：按钮移出标题行（不再绝对定位），进入指标行随 chip 一起 flex-wrap。
  assert.doesNotMatch(toggle, /position:\s*absolute;/u)
  assert.doesNotMatch(toggle, /top:\s*-3px;/u)
  assert.doesNotMatch(toggle, /right:\s*0;/u)
  assert.match(toggle, /display:\s*inline-flex;/u)
  assert.match(toggle, /flex:\s*none;/u)
  assert.match(toggle, /width:\s*26px;/u)
  assert.match(toggle, /height:\s*26px;/u)
  // 26px 按钮比 20px chip 高：±3px 负外边距保持指标行高不变（20px），垂直居中。
  assert.match(toggle, /margin:\s*-3px 0;/u)
  assert.match(toggle, /border-radius:\s*6px;/u)
  assert.match(toggle, /opacity:\s*0;/u)
  assert.match(toggle, /pointer-events:\s*none;/u)

  const reveal = block(STYLES, '.dshc-board-card:hover .dshc-board-card-density-toggle,\n.dshc-board-card:focus-visible .dshc-board-card-density-toggle,\n.dshc-board-card:focus-within .dshc-board-card-density-toggle')
  assert.match(reveal, /opacity:\s*1;/u)
  assert.match(reveal, /pointer-events:\s*auto;/u)
  assert.match(STYLES, /@media \(hover: none\) \{\n  \.dshc-board-card-density-toggle \{ opacity: 1; pointer-events: auto; \}/u)

  // 标题行不再为按钮预留 30px 槽位，也不再是定位上下文；顶行继续不让位。
  const head = block(STYLES, '.dshc-board-card-head')
  assert.doesNotMatch(head, /padding-right:/u)
  assert.doesNotMatch(head, /position:\s*relative;/u)
  const top = block(STYLES, '.dshc-board-card-top')
  assert.doesNotMatch(top, /padding-right:/u)
  // 指标行是 flex-wrap 容器，按钮作为最后一项参与换行（源文件见 card-layout 的结构断言）。
  const metrics = block(STYLES, '.dshc-card-metrics')
  assert.match(metrics, /display:\s*flex;/u)
  assert.match(metrics, /flex-wrap:\s*wrap;/u)
  assert.match(metrics, /align-items:\s*center;/u)
})

test('card property grid has two 16px rows with an icon column and auto right status', () => {
  const card = block(STYLES, '.dshc-board-card')
  assert.match(card, /--dshc-board-identity-line:\s*16px;/u)
  assert.match(card, /--dshc-board-identity-gap:\s*2px;/u)
  assert.match(card, /--dshc-board-identity-icon:\s*16px;/u)
  assert.match(card, /--dshc-board-identity-x-gap:\s*6px;/u)
  assert.doesNotMatch(card, /--dshc-board-identity-label-width/u)
  assert.doesNotMatch(card, /--dshc-board-status-width/u)

  const rows = block(STYLES, '.dshc-board-card-identity')
  assert.match(rows, /display:\s*flex;/u)
  assert.match(rows, /flex-direction:\s*column;/u)
  assert.match(rows, /gap:\s*var\(--dshc-board-identity-gap\);/u)

  const row = block(STYLES, '.dshc-board-card-identity-row')
  assert.match(row, /display:\s*flex;/u)
  assert.match(row, /align-items:\s*center;/u)
  assert.match(row, /gap:\s*var\(--dshc-board-identity-x-gap\);/u)
  assert.match(row, /height:\s*var\(--dshc-board-identity-line\);/u)
  assert.match(row, /min-width:\s*0;/u)

  const icon = block(STYLES, '.dshc-board-card-identity-icon')
  assert.match(icon, /flex:\s*none;/u)
  assert.match(icon, /width:\s*var\(--dshc-board-identity-icon\);/u)
  assert.match(icon, /height:\s*var\(--dshc-board-identity-icon\);/u)

  const text = block(STYLES, '.dshc-board-card-identity-text')
  assert.match(text, /flex:\s*1;/u)
  assert.match(text, /min-width:\s*0;/u)
  assert.match(text, /text-overflow:\s*ellipsis;/u)
  assert.match(text, /white-space:\s*nowrap;/u)
  assert.match(text, /font-size:\s*11px;/u)

  const status = block(STYLES, '.dshc-board-card-identity-status')
  assert.match(status, /flex:\s*none;/u)
  assert.match(status, /margin-left:\s*auto;/u)
  assert.match(status, /justify-content:\s*flex-end;/u)
  assert.match(status, /white-space:\s*nowrap;/u)
  assert.doesNotMatch(status, /width:\s*var\(--dshc-board-status-width\)/u)
  const priority = block(STYLES, ".dshc-board-card-identity-status[data-kind='priority']")
  assert.match(priority, /border-radius:\s*4px;/u)
  assert.match(priority, /background:\s*color-mix/u)

  // 旧的 chips / 18px 胶囊 shell 已退役。
  assert.equal(STYLES.includes('.dshc-board-card-chips'), false)
  assert.equal(STYLES.includes('.dshc-board-priority'), false)
  assert.equal(STYLES.includes('.dshc-board-round'), false)
})

test('requirement/session field hit area shrinks to icon + text like the workspace chip', () => {
  const field = block(STYLES, '.dshc-board-card-field')
  // 与工作区胶囊同一套内容宽度：不再 flex:1 拉满整行，行尾空白不命中。
  assert.match(field, /flex:\s*0 1 auto;/u)
  assert.match(field, /^\s*width:\s*max-content;/mu)
  assert.doesNotMatch(field, /^\s*flex:\s*1;/mu)
  assert.match(field, /min-width:\s*0;/u)
  assert.match(field, /margin:\s*0;/u)
  assert.match(field, /padding:\s*0;/u)
  // 文本 auto 基准参与 max-content 计算；超长时按钮收缩、文本单行省略。
  assert.match(block(STYLES, '.dshc-board-card-field .dshc-board-card-identity-text'), /flex:\s*1 1 auto;/u)
  // 状态列仍钉在行右缘，不跟着字段一起收窄。
  assert.match(block(STYLES, '.dshc-board-card-identity-status'), /margin-left:\s*auto;/u)
  // hover / 选中底色只属于字段按钮；身份行本身没有整条底色。
  assert.match(block(STYLES, '.dshc-board-card-field:hover'), /background:/u)
  assert.doesNotMatch(block(STYLES, '.dshc-board-card-identity-row'), /background:/u)
})

test('workspace chip shares the bare rows icon grid and text start', () => {
  const chip = block(STYLES, '.dshc-ws-chip')
  // 胶囊不再用边框占位：边框画成 inset box-shadow，左内边距 0，icon 左缘与裸 icon 行重合。
  assert.match(chip, /padding:\s*0 6px 0 0;/u)
  assert.match(chip, /gap:\s*var\(--dshc-board-identity-x-gap\);/u)
  assert.match(chip, /box-shadow:\s*inset 0 0 0 1px var\(--dshc-ws-bd/u)
  assert.doesNotMatch(chip, /\bborder:\s*1px/u)
  // button 默认 text-align:center 会把拉满的文本居中；必须显式左对齐，文本起点才在栅格上。
  assert.match(chip, /text-align:\s*left;/u)
  const chipIcon = block(STYLES, '.dshc-ws-chip .dshc-board-card-identity-icon')
  assert.match(chipIcon, /width:\s*var\(--dshc-board-identity-icon\);/u)
  assert.match(chipIcon, /height:\s*var\(--dshc-board-identity-icon\);/u)
  const chipText = block(STYLES, '.dshc-ws-chip .dshc-board-card-identity-text')
  assert.match(chipText, /flex:\s*1 1 auto;/u)
})

test('identity status uses plain priority text and neutral round text', () => {
  assert.match(block(STYLES, ".dshc-board-card-identity-status[data-kind='priority'][data-priority='high']"), /state-warn-primary/u)
  assert.match(block(STYLES, ".dshc-board-card-identity-status[data-kind='priority'][data-priority='urgent']"), /state-error-primary/u)
  assert.match(block(STYLES, ".dshc-board-card-identity-status[data-kind='priority'][data-priority='low']"), /label-quaternary/u)
  const status = block(STYLES, '.dshc-board-card-identity-status')
  assert.match(status, /color:\s*var\(--dsw-alias-label-tertiary\);/u)
  assert.doesNotMatch(status, /background:|border-radius:|border:\s*1px/u)
  const round = block(STYLES, ".dshc-board-card-identity-status[data-kind='round']")
  assert.match(round, /color:\s*var\(--dsw-alias-label-tertiary\);/u)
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
 * A2 高亮（2026-12-08 第 3 轮）：同需求 / 同会话都用「身份行首 2px 竖轨」，
 * 琥珀 vs 紫只差颜色；卡顶边的旧会话方案下线，也不再回到右缘分段轨。
 */
test('A2 highlight uses one shared identity-row rail for requirement and session', () => {
  assert.match(block(STYLES, '.dshc-board'), /--dshc-session-accent: #[0-9a-f]{6};/u)
  assert.match(block(STYLES, '.dshc-board'), /--dshc-requirement-accent:/u)
  // 需求不再改卡面底色；改为需求行首 2px amber tick + 文字/icon 强调。
  assert.equal(STYLES.includes(".dshc-board-card[data-req-match='true'] {"), false)
  assert.equal(STYLES.includes('background-image: linear-gradient(\n    180deg,\n    color-mix(in srgb, var(--dshc-requirement-accent)'), false)
  const tick = block(STYLES, ".dshc-board-card[data-req-match='true'] .dshc-board-card-identity-row[data-kind='requirement']::before")
  assert.match(tick, /position:\s*absolute;/u)
  assert.match(tick, /left:\s*-7px;/u)
  assert.match(tick, /width:\s*2px;/u)
  assert.match(tick, /background:\s*var\(--dshc-requirement-accent\);/u)
  assert.match(block(STYLES, ".dshc-board-card[data-req-match='true'] .dshc-board-card-identity-row[data-kind='requirement']"), /position:\s*relative;/u)

  // 同会话使用同一套轨道形态（行首、2px、-7px），只换颜色；不再有卡顶边。
  const session = block(STYLES, ".dshc-board-card[data-session-match='true'] .dshc-board-card-identity-row[data-kind='session']::before")
  assert.match(session, /position:\s*absolute;/u)
  assert.match(session, /left:\s*-7px;/u)
  assert.match(session, /top:\s*2px;/u)
  assert.match(session, /bottom:\s*2px;/u)
  assert.match(session, /width:\s*2px;/u)
  assert.match(session, /background:\s*var\(--dshc-session-accent\);/u)
  assert.match(session, /pointer-events:\s*none;/u)
  assert.match(block(STYLES, ".dshc-board-card[data-session-match='true'] .dshc-board-card-identity-row[data-kind='session']"), /position:\s*relative;/u)
  assert.equal(STYLES.includes(".dshc-board-card[data-session-match='true']::after"), false)
  assert.equal(STYLES.includes('dshc-board-hover-hint'), false)

  const dim = block(STYLES, ".dshc-board-card[data-card-dim='true']")
  assert.match(dim, /background-color:\s*color-mix/u)
  assert.match(dim, /border-color:\s*color-mix/u)
  assert.match(dim, /box-shadow:\s*none;/u)
  // v0.5.36：actions 移入 footer 后，dim 改为逐个子项（排除了 footer 内的 actions 本身）。
  assert.match(block(STYLES, ".dshc-board-card[data-card-dim='true'] > *:not(.dshc-board-card-foot)"), /opacity:\s*\.27;/u)
  assert.match(block(STYLES, ".dshc-board-card[data-card-dim='true'] .dshc-board-card-foot > *:not(.dshc-board-card-actions)"), /opacity:\s*\.27;/u)

  const anchor = block(STYLES, ".dshc-board-card[data-anchor='true']")
  assert.match(anchor, /border-color:\s*color-mix/u)
  assert.match(anchor, /box-shadow:/u)
  assert.doesNotMatch(anchor, /outline:/u)

  // 分段轨 / 旧 data-rel-* 整体下线。
  assert.equal(STYLES.includes('.dshc-rel-rail'), false)
  assert.equal(STYLES.includes('.dshc-rel-seg'), false)
  assert.equal(STYLES.includes('data-rel-'), false)
  assert.equal(STYLES.includes('data-dep-chain'), false)
  assert.equal(STYLES.includes('data-session-chain'), false)
})

test('narrow containers shrink type and controls without hiding any time info', () => {
  const narrow = STYLES.slice(STYLES.indexOf('@container card (max-width: 208px)'), STYLES.indexOf('@container card (max-width: 185px)'))
  assert.match(narrow, /\.dshc-board-card-title \{ font-size: 13\.5px; \}/u)
  assert.match(narrow, /\.dshc-board-card-identity-text \{ font-size: 10\.5px; \}/u)
  assert.match(narrow, /\.dshc-concl-kw-chip \{ font-size: 9\.5px; line-height: 13px; padding: 1px 4px 1px 7px; \}/u)
  assert.doesNotMatch(narrow, /dshc-board-card-when/u)
  const tight = STYLES.slice(STYLES.indexOf('@container card (max-width: 185px)'), STYLES.indexOf('@container card (max-width: 185px)') + 3000)
  assert.match(tight, /\.dshc-board-card-title \{ font-size: 13px; line-height: 1\.3; \}/u)
  assert.match(tight, /\.dshc-round-step \{ width: 20px; height: 20px; \}/u)
  assert.match(tight, /\.dshc-round-label \{ height: 20px; padding: 0 4px; font-size: 10\.5px; \}/u)
  assert.match(tight, /\.dshc-board-card-icon \{ width: 20px; height: 20px; \}/u)
  assert.doesNotMatch(tight, /dshc-board-card-when[^}]*display:\s*none/u)
  // v0.5.14：chip 放大 + icon 留边距；角标缩到 22/10→9.5，4 个角标用 2×2 网格避免孤立掉行。
  assert.match(narrow, /\.dshc-board-card-top \.dshc-ws-chip \{ height: 22px; padding: 0 8px 0 7px; gap: 5px; font-size: 10px; \}/u)
  assert.match(narrow, /\.dshc-board-card-top \.dshc-board-card-flags > \* \{ height: 20px; padding: 0 6px; gap: 3px; font-size: 9\.5px; \}/u)
  assert.match(tight, /\.dshc-board-card-top \.dshc-ws-chip \{ height: 22px; padding: 0 7px 0 6px; gap: 4px; font-size: 10px; \}/u)
  assert.match(tight, /\.dshc-board-card-top \.dshc-board-card-flags\[data-flag-count='4'\] \{ display: grid; grid-template-columns: repeat\(2, auto\); justify-content: end; \}/u)
  assert.match(tight, /\.dshc-board-card-top \.dshc-board-card-flags\[data-flag-count='3'\] \{ display: grid; grid-template-columns: repeat\(3, auto\); gap: 2px; justify-content: end; \}/u)
  assert.match(tight, /\.dshc-concl-kw--board \{ padding: 3px 5px; \}/u)
  assert.equal(STYLES.includes('dshc-concl-kw-list'), false)
  assert.equal(STYLES.includes('dshc-concl-kw-head'), false)
})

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
  // 前面还有活动区的 reduced-motion 块；从 640 之后找下一个，避免切到空串。
  const narrowStart = STYLES.indexOf('@media (max-width: 640px)')
  const narrow = STYLES.slice(narrowStart, STYLES.indexOf('@media (prefers-reduced-motion: reduce)', narrowStart))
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
test('identity round status stays neutral and never brand-highlighted', () => {
  const round = block(STYLES, ".dshc-board-card-identity-status[data-kind='round']")
  assert.match(round, /color:\s*var\(--dsw-alias-label-tertiary\);/u)
  assert.doesNotMatch(round, /brand-primary/u)
  assert.equal(STYLES.includes(".dshc-board-round[data-current='true']"), false)
})

test('workspace chip restores tone colors and same-color icon/text', () => {
  const icon = block(STYLES, ".dshc-board-card-identity-icon[data-icon='workspace']")
  assert.match(icon, /color:\s*var\(--dshc-ws-fg/u)
  const chip = block(STYLES, '.dshc-ws-chip')
  assert.match(chip, /box-shadow:\s*inset 0 0 0 1px var\(--dshc-ws-bd/u)
  assert.match(chip, /background:\s*var\(--dshc-ws-bg/u)
  assert.match(chip, /color:\s*var\(--dshc-ws-fg/u)
  assert.match(chip, /height:\s*var\(--dshc-board-identity-line\);/u)
  assert.match(chip, /border-radius:\s*999px;/u)
  assert.match(block(STYLES, '.dshc-ws-chip .dshc-board-card-identity-icon'), /color:\s*currentColor;/u)
  assert.match(block(STYLES, '.dshc-ws-chip .dshc-board-card-identity-text'), /color:\s*inherit;/u)
  for (let tone = 0; tone < WORKSPACE_TONE_COUNT; tone += 1) {
    assert.match(STYLES, new RegExp(`\\.dshc-ws-chip\\[data-tone='${String(tone)}'\\] \\{ --dshc-ws-fg: #[0-9a-f]{6};`, 'u'))
  }
  assert.ok(WORKSPACE_TONE_COUNT >= 12, 'palette must be at least 12 tones')
  const dark = STYLES.slice(STYLES.indexOf('@media (prefers-color-scheme: dark)'))
  assert.match(dark, /\.dshc-ws-chip\[data-tone='0'\] \{ --dshc-ws-fg: #[0-9a-f]{6};/u)
  const name = block(STYLES, '.dshc-board-card-identity-text')
  assert.match(name, /text-overflow:\s*ellipsis;/u)
  assert.match(name, /white-space:\s*nowrap;/u)
})

test('board filter bar is a responsive head + equal-width field grid, with actions right-aligned', () => {
  const bar = block(STYLES, '.dshc-board-filters')
  assert.match(bar, /display:\s*flex;/u)
  assert.match(bar, /flex-direction:\s*column;/u)
  assert.match(bar, /container-type:\s*inline-size;/u)
  assert.match(bar, /container-name:\s*board-filters;/u)

  const head = block(STYLES, '.dshc-board-filter-head')
  assert.match(head, /display:\s*flex;/u)
  assert.match(head, /flex-wrap:\s*wrap;/u)

  const grid = block(STYLES, '.dshc-board-filter-grid')
  assert.match(grid, /display:\s*grid;/u)
  assert.match(grid, /grid-template-columns:\s*repeat\(auto-fit, minmax\(140px, 1fr\)\);/u)
  assert.match(grid, /gap:\s*6px 10px;/u)

  // 统一「标签在上、控件占满列宽」的表单网格，各项同高。
  const item = block(STYLES, '.dshc-board-filter-item')
  assert.match(item, /flex-direction:\s*column;/u)
  assert.match(item, /align-items:\s*stretch;/u)
  const controls = STYLES.slice(
    STYLES.indexOf('.dshc-board-filter-select,\n.dshc-board-filter-date,\n.dshc-board-filter-input {'),
  )
  const controlBlock = controls.slice(0, controls.indexOf('}'))
  assert.match(controlBlock, /width:\s*100%;/u)
  assert.match(controlBlock, /height:\s*24px;/u)
  assert.match(controlBlock, /max-width:\s*none;/u)
  assert.match(block(STYLES, '.dshc-board-filter-input'), /width:\s*100%;/u)
  assert.match(block(STYLES, '.dshc-board-filter-ws-trigger'), /width:\s*100%;/u)

  const actions = block(STYLES, '.dshc-board-filter-actions')
  assert.match(actions, /display:\s*flex;/u)
  assert.match(actions, /flex-wrap:\s*wrap;/u)
  assert.match(actions, /margin-left:\s*auto;/u)

  const density = block(STYLES, '.dshc-board-density')
  assert.match(density, /height:\s*24px;/u)
  // 顶部按全局基准高亮；没有混合态包装层或 pill 预留。
  assert.match(density, /margin-left:\s*0;/u)
  assert.equal(STYLES.includes('.dshc-board-density-wrap'), false)
  assert.equal(STYLES.includes('.dshc-board-density-mixed'), false)
  assert.equal(STYLES.includes('.dshc-board-filter-count'), false)
})

test('board filter bar container queries collapse fields to 2 columns then 1 column', () => {
  assert.match(STYLES, /@container board-filters \(max-width: 600px\) \{[\s\S]*?\.dshc-board-filters\[data-open='true'\] \.dshc-board-filter-actions \{ width: 100%; margin-left: 0; \}/u)
  const narrow = STYLES.slice(STYLES.indexOf('@container board-filters (max-width: 420px)'))
  assert.match(narrow, /\.dshc-board-filter-grid \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/u)
  // 折叠入口不能被任何容器查询隐藏。
  assert.equal(narrow.includes('.dshc-board-filter-toggle { display: none'), false)
  const tiny = STYLES.slice(STYLES.indexOf('@container board-filters (max-width: 240px)'))
  assert.match(tiny, /\.dshc-board-filter-grid \{ grid-template-columns: minmax\(0, 1fr\); \}/u)
})

test('board filter section has a compact collapsed toggle and hidden full panel', () => {
  const toggle = block(STYLES, '.dshc-board-filter-toggle')
  assert.match(toggle, /height:\s*24px;/u)
  assert.match(toggle, /cursor:\s*pointer;/u)
  assert.match(STYLES, /\.dshc-board-filter-toggle\[aria-expanded='true'\] \{/u)
  assert.match(STYLES, /\.dshc-board-filter-toggle\[aria-expanded='true'\] \.dshc-board-filter-chevron \{ transform: rotate\(180deg\); \}/u)
  const active = block(STYLES, '.dshc-board-filter-active')
  assert.match(active, /white-space:\s*nowrap;/u)
  assert.match(active, /border-radius:\s*999px;/u)
  // 布局稳定：徽标固定最小宽度、空态保留槽位；清空按钮常驻（不再 [hidden]）。
  assert.match(active, /width:\s*60px;/u)
  assert.match(active, /flex:\s*none;/u)
  assert.match(STYLES, /\.dshc-board-filter-active\[data-empty='true'\] \{ visibility: hidden; \}/u)
  assert.match(STYLES, /\.dshc-board-filter-active-count \{ display: none; \}/u)
  assert.equal(STYLES.includes('.dshc-board-filter-clear[hidden]'), false)
  const clear = block(STYLES, '.dshc-board-filter-clear')
  assert.match(clear, /display:\s*inline-flex;/u)
  assert.match(clear, /min-width:\s*64px;/u)
  assert.match(STYLES, /\.dshc-board-filter-clear-icon \{ display: none;/u)
  assert.match(STYLES, /\.dshc-board-filter-clear > span \{ display: none; \}/u)
  const compact = STYLES.slice(STYLES.indexOf('@container board-filters (max-width: 700px)'))
  assert.match(compact, /\.dshc-board-filter-active \{ width: 18px; padding: 0 3px; \}/u)
  assert.match(compact, /\.dshc-board-filter-active-count \{ display: inline; \}/u)
  assert.match(compact, /\.dshc-board-filter-clear \{ min-width: 24px; width: 24px; padding: 0; gap: 0; \}/u)
  assert.match(compact, /\.dshc-board-filter-clear-icon \{ display: block; \}/u)
  const hidden = STYLES.slice(STYLES.indexOf('.dshc-board-filter-grid[hidden] {'))
  assert.match(hidden, /^\.dshc-board-filter-grid\[hidden\] \{ display: none; \}/u)
  // 关键词常驻：不能有 [hidden] 隐藏规则。
  assert.equal(STYLES.includes('.dshc-board-filter-keyword[hidden]'), false)
  assert.match(block(STYLES, '.dshc-board-filter-keyword'), /min-width:\s*70px;/u)
})

test('keyword input and lane hide/restore controls keep the column geometry', () => {
  // 关键词输入与下拉同高，占满自身网格列；窄屏由网格/容器查询统一收列，不挤压列。
  const input = block(STYLES, '.dshc-board-filter-input')
  assert.match(input, /height:\s*24px;/u)
  assert.match(input, /width:\s*100%;/u)
  assert.match(STYLES, /\.dshc-board-filter-input:focus-visible/u)

  // 列头右侧：计数 + 20px 隐藏按钮同一组；整列隐藏由 JS 换 grid 轨道，CSS 不占列宽。
  const headEnd = block(STYLES, '.dshc-board-column-head-end')
  assert.match(headEnd, /display:\s*inline-flex;/u)
  assert.match(headEnd, /align-items:\s*center;/u)
  const hide = block(STYLES, '.dshc-board-column-hide')
  assert.match(hide, /width:\s*20px;/u)
  assert.match(hide, /height:\s*20px;/u)
  assert.match(hide, /cursor:\s*pointer;/u)
  assert.match(block(STYLES, '.dshc-board-column-hide:focus-visible'), /outline:\s*2px solid/u)
  // 不再有「只收起正文」的 data-collapsed 规则。
  assert.equal(STYLES.includes(".dshc-board-column[data-collapsed"), false)
  assert.equal(STYLES.includes('.dshc-board-column-collapse'), false)

  // 恢复入口改到展开面板的「显示列」条件里（只在有隐藏列时渲染）：单行、强调色、可聚焦。
  const restore = block(STYLES, '.dshc-board-filter-restore')
  assert.match(restore, /white-space:\s*nowrap;/u)
  assert.match(restore, /color:\s*var\(--dshc-board-accent\);/u)
  assert.match(block(STYLES, '.dshc-board-filter-restore:hover'), /border-color:\s*var\(--dshc-board-accent\);/u)
  assert.match(block(STYLES, '.dshc-board-filter-restore:focus-visible'), /outline:\s*2px solid/u)

  // 命中高亮只加底色、零内边距：不改变标题两行截断与 chip 的 max-content 宽度。
  const hit = block(STYLES, '.dshc-board-keyword-hit')
  assert.match(hit, /padding:\s*0;/u)
  assert.match(hit, /background:\s*color-mix\(/u)
  assert.doesNotMatch(hit, /font-size:|font-weight:|display:/u)
})

/**
 * 2026-12-03 卡片 hover/focus 返工：hover 只轻微抬升 + 边框提亮，不改底色色相；
 * 键盘 focus-visible 用 2px 强调环；左缘状态色条交给 ::before 单独浮出，
 * hover 规则本身不得 background / 整体 border-color 覆盖它。
 */
test('card hover lifts without recoloring; anchor and focus ring stay separate', () => {
  const hover = block(STYLES, '.dshc-board-card:hover')
  assert.doesNotMatch(hover, /background/u)
  assert.doesNotMatch(hover, /(^|[^-])border-color:/u)
  assert.doesNotMatch(hover, /border-left/u)
  assert.match(hover, /transform:\s*translateY\(-1px\);/u)
  assert.match(hover, /border-top-color:\s*var\(--dsw-alias-border-l3\);/u)

  const focus = block(STYLES, '.dshc-board-card:focus-visible')
  assert.match(focus, /outline:\s*2px solid var\(--dsw-alias-border-selected\);/u)
  assert.match(focus, /outline-offset:\s*2px;/u)

  // 需求/会话都只改各自行首轨道与文字，不画卡面 outline、不叠第二圈框。
  assert.equal(STYLES.includes(".dshc-board-card[data-req-match='true'] {"), false)
  assert.doesNotMatch(block(STYLES, ".dshc-board-card[data-req-match='true'] .dshc-board-card-identity-row[data-kind='requirement']::before"), /outline:/u)
  assert.doesNotMatch(block(STYLES, ".dshc-board-card[data-session-match='true'] .dshc-board-card-identity-row[data-kind='session']::before"), /\boutline:|\bborder-(?:color|width|style):/u)
  assert.equal(STYLES.includes(".dshc-board-card[data-session-match='true']::after"), false)
})

test('left rail is a static workspace-coloured accent; status stays in the column header', () => {
  // v0.5.23：左缘 ::before 从 hover 状态色条改为常驻的 3px 工作区色轨（绝对定位、不占布局）。
  // 状态语义仍由泳道列头承担：轨道颜色只读工作区变量，与 data-status / 列色无关。
  const rail = block(STYLES, '.dshc-board-card::before')
  assert.match(rail, /position:\s*absolute;/u)
  // v0.5.33：色轨盒铺满卡片、继承圆角（不再被钳成 3px 半径），mask 只留左缘 3px。
  assert.match(rail, /inset:\s*-1px 0 -1px -1px;/u)
  assert.match(rail, /border-radius:\s*inherit;/u)
  assert.match(rail, /mask-image:\s*linear-gradient\(90deg, #000 0 3px, transparent 3px\);/u)
  assert.doesNotMatch(rail, /(?:^|[\s;])width:\s*3px;/u)
  assert.match(rail, /background:\s*var\(--dshc-ws-rail\);/u)
  assert.doesNotMatch(rail, /opacity:\s*0;/u)
  assert.doesNotMatch(rail, /var\(--dshc-card-status/u)
  assert.doesNotMatch(rail, /var\(--dshc-col-/u)
  assert.equal(STYLES.includes('linear-gradient(90deg, var(--dshc-card-status'), false)
  // 卡片本体仍是 1px 边框，色轨不参与盒模型（不改卡片外框尺寸）。
  const card = block(STYLES, '.dshc-board-card')
  assert.match(card, /border:\s*1px solid var\(--dsw-alias-border-l1\);/u)
  assert.doesNotMatch(card, /border-left:\s*3px/u)
  // 键盘焦点环仍保留。
  assert.match(block(STYLES, '.dshc-board-card:focus-visible'), /outline:\s*2px solid/u)
})

test('card actions overlay the foot right side without reserving height', () => {
  const actions = block(STYLES, '.dshc-board-card-actions')
  assert.match(actions, /position:\s*absolute;/u)
  // v0.5.36：以 footer 内容盒为锚点（right:0 = 内容右缘；top 50%+4 + translateY = 文字行中线），
  // 不再使用旧 right:7px / bottom:4px（卡片 padding-box 锚点留下的偏移）。
  assert.match(actions, /right:\s*0;/u)
  assert.match(actions, /top:\s*calc\(50% \+ 4px\);/u)
  assert.match(actions, /transform:\s*translateY\(-50%\);/u)
  assert.equal(/\bright:\s*(?:7|12)px;/u.test(actions), false)
  assert.equal(/\bbottom:\s*(?:4|10|11)px;/u.test(actions), false)
  assert.match(actions, /opacity:\s*0;/u)
  assert.match(actions, /pointer-events:\s*none;/u)
  // A v3：操作不再占一行 20px 空位，hover 才接管底行右端。
  assert.doesNotMatch(actions, /min-height/u)

  const reveal = block(STYLES, ".dshc-board-card:hover .dshc-board-card-actions,\n.dshc-board-card:focus-visible .dshc-board-card-actions,\n.dshc-board-card:focus-within .dshc-board-card-actions,\n.dshc-board-card[data-continue-open='true'] .dshc-board-card-actions")
  assert.match(reveal, /opacity:\s*1;/u)
  assert.match(reveal, /pointer-events:\s*auto;/u)
  // 始终绝对定位（不占位）：hover 不改变 footer 高度；只切换可交互/可见。
  assert.doesNotMatch(reveal, /position:\s*(?:static|relative)/u)
  assert.equal(STYLES.includes('.dshc-board-card-foot { position: relative; }'), true)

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

test('v0.5.36 footer actions: anchored to footer content box, takeover + responsive no-overlap rules exist', () => {
  // actions 是 footer 的子项（DOM 断言在 card-layout.test.ts），reveal 时接管右侧元数据。
  for (const selector of ['dshc-round-metric', 'dshc-board-card-cap']) {
    for (const state of [':hover', ':focus-visible', ':focus-within', "[data-continue-open='true']"]) {
      assert.ok(STYLES.includes(`.dshc-board-card${state} .dshc-board-card-foot > .${selector}`), `${state} ${selector} takeover missing`)
    }
  }
  // 窄容器用 opacity:0 淡出时间（保留占位/高度，不撑高不跳动）：
  // ≤340 review；≤200 全部；不 display:none（那会改变 footer 高度）。
  assert.match(STYLES, /@container card \(max-width: 340px\) \{[\s\S]*?data-status='review'[\s\S]*?\.dshc-board-card-run-group \{ opacity: 0; \}/u)
  assert.match(STYLES, /@container card \(max-width: 200px\) \{[\s\S]*?\.dshc-board-card-run-group \{ opacity: 0; \}/u)
  assert.equal(STYLES.includes('.dshc-board-card-run-group { display: none; }'), false)
  // ≤165 shrink 7 buttons to fit（164 卡内容 138：7*18+3=129）。
  assert.match(STYLES, /@container card \(max-width: 165px\) \{[\s\S]*?\.dshc-board-card-actions \{ gap: 0; padding-left: 0; \}/u)
  assert.match(STYLES, /@container card \(max-width: 165px\) \{[\s\S]*?\.dshc-board-card-actions \.dshc-board-card-icon \{ width: 18px; height: 18px; \}/u)
  // 旧的 right:7px / bottom:4px 不能再出现（冻结回归）。
  assert.equal(STYLES.includes('right: 7px; bottom: 4px;'), false)
})

test('foot keeps time + capability; runtime badge (time+duration+steps) stays visible at every width', () => {
  const foot = block(STYLES, '.dshc-board-card-foot')
  assert.match(foot, /display:\s*flex;/u)
  assert.match(foot, /flex-wrap:\s*wrap;/u)
  assert.match(foot, /padding-top:\s*5px;/u)
  assert.match(foot, /min-height:\s*14px;/u)
  assert.match(foot, /border-top:\s*1px solid var\(--dsw-alias-border-l1\);/u)
  const run = block(STYLES, '.dshc-board-card-run-group')
  assert.match(run, /flex:\s*1 1 auto;/u)
  assert.match(run, /flex-wrap:\s*wrap;/u)
  assert.match(block(STYLES, '.dshc-board-card-when'), /font-variant-numeric:\s*tabular-nums;/u)

  const card = block(STYLES, '.dshc-board-card')
  assert.match(card, /container-type:\s*inline-size;/u)
  assert.match(card, /container-name:\s*card;/u)

  const at = STYLES.indexOf('@container card (max-width: 208px)')
  assert.ok(at >= 0, 'missing narrow container query')
  const narrow = STYLES.slice(at, STYLES.indexOf('@container card (max-width: 185px)'))
  assert.doesNotMatch(narrow, /\.dshc-board-card-when/u)
  assert.doesNotMatch(narrow, /data-when-sep/u)
  // v0.5.19：运行时长/步数在顶行 flags 里，窄卡不隐藏，只在 208 容器内收 runtime 内部 padding/gap/icon。
  assert.match(narrow, /\.dshc-board-card-top \.dshc-board-card-flags > \.dshc-board-card-run-badge \{ padding: 0 3px; gap: 2px; \}/u)
  assert.match(narrow, /\.dshc-board-card-top \.dshc-board-card-flags > \.dshc-board-card-run-badge svg \{ width: 9px; height: 9px; \}/u)
  assert.doesNotMatch(narrow, /\.dshc-board-card-run-badge[^{]*\{[^}]*display:\s*none/u)
  assert.doesNotMatch(narrow, /\.dshc-board-card-steps[^{]*\{[^}]*display:\s*none/u)
  // 顶行统一壳直接作用于 runtime 角标（不再另立一套 height/padding/font）。
  assert.match(block(STYLES, '.dshc-board-card-top .dshc-board-card-flags > *'), /height:\s*22px; padding: 0 7px; border-radius: 6px;/u)
  assert.ok(STYLES.includes('.dshc-board-card-run-badge { color: var(--dsw-alias-label-secondary); }'))
  assert.match(block(STYLES, '.dshc-board-card-run-badge .dshc-board-card-steps'), /color:\s*inherit;/u)
  assert.equal(STYLES.includes('.dshc-board-card-sep'), false)
})

test('card renders no static status text; the only left accent is the workspace rail', () => {
  // 卡内仍不写状态词；左缘唯一的常驻色是工作区色轨（见上一条用例），不是状态色条。
  assert.equal(STYLES.includes('.dshc-board-card-status'), false)
  assert.equal(STYLES.includes('.dshc-board-card-badges'), false)
  assert.doesNotMatch(block(STYLES, '.dshc-board-card'), /border-left/u)
  // 工作区色轨规则只出现在 base ::before，且不是按状态选择器着色。
  assert.equal(STYLES.includes(".dshc-board-card[data-status='blocked']::before"), false)
  assert.equal(STYLES.includes(".dshc-board-card[data-status='review']::before"), false)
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

test('top row (v0.5.18 compact): 24px chip + 22px flag shell; whole flag group wraps', () => {
  const card = block(STYLES, '.dshc-board-card')
  assert.match(card, /--dshc-board-title-line:\s*18px;/u)

  const title = block(STYLES, '.dshc-board-card-title')
  assert.match(title, /font-size:\s*13\.5px;/u)
  assert.match(title, /line-height:\s*var\(--dshc-board-title-line\);/u)

  const top = block(STYLES, '.dshc-board-card-top')
  assert.match(top, /display:\s*flex;/u)
  assert.match(top, /flex-wrap:\s*wrap;/u)
  assert.match(top, /align-items:\s*center;/u)
  assert.match(top, /justify-content:\s*space-between;/u)
  assert.match(top, /gap:\s*3px 6px;/u)
  assert.match(top, /min-height:\s*24px;/u)
  assert.match(top, /--dshc-board-ws-chip-reserve:\s*0px;/u)

  const topWs = block(STYLES, '.dshc-board-card-top .dshc-ws-chip')
  assert.match(topWs, /height:\s*24px;/u)
  assert.match(topWs, /padding:\s*0 9px 0 7px;/u)
  assert.match(topWs, /gap:\s*5px;/u)
  assert.match(topWs, /font-size:\s*10\.5px;/u)
  assert.match(block(STYLES, '.dshc-board-card-top .dshc-ws-chip .dshc-board-card-identity-text'), /font-size:\s*10\.5px; line-height: 22px;/u)
  assert.match(block(STYLES, '.dshc-board-card-top .dshc-ws-chip .dshc-board-card-identity-icon'), /width:\s*16px; height: 16px;/u)
  assert.match(block(STYLES, '.dshc-board-card-top .dshc-ws-chip .dshc-board-card-identity-icon-svg'), /width:\s*13px; height: 13px;/u)

  const topFlags = block(STYLES, '.dshc-board-card-top .dshc-board-card-flags')
  assert.match(topFlags, /margin-left:\s*auto;/u)
  assert.match(topFlags, /min-height:\s*22px;/u)
  assert.match(topFlags, /flex-wrap:\s*wrap;/u)
  assert.match(topFlags, /justify-content:\s*flex-end;/u)

  const flagShell = block(STYLES, '.dshc-board-card-top .dshc-board-card-flags > *')
  assert.match(flagShell, /height:\s*22px;/u)
  assert.match(flagShell, /padding:\s*0 7px;/u)
  assert.match(flagShell, /border-radius:\s*6px;/u)
  assert.match(flagShell, /gap:\s*3px;/u)
  assert.match(flagShell, /font-size:\s*10px;/u)
  assert.match(flagShell, /font-weight:\s*650;/u)
  assert.match(flagShell, /border:\s*1px solid color-mix\(in srgb, currentColor 34%, transparent\);/u)
  assert.match(flagShell, /background:\s*color-mix\(in srgb, currentColor 13%, transparent\);/u)
  assert.match(block(STYLES, '.dshc-board-card-top .dshc-board-card-flags svg'), /width:\s*10px; height: 10px;/u)

  assert.match(STYLES, /\.dshc-board-card-top \.dshc-board-card-flags\[data-flag-count='5'\] \{ display: grid; grid-template-columns: repeat\(3, auto\); justify-content: end; \}/u)
  assert.match(STYLES, /\.dshc-board-card-top \.dshc-board-card-flags\[data-flag-count='4'\] \{ display: grid; grid-template-columns: repeat\(2, auto\); justify-content: end; \}/u)

  const verdict = block(STYLES, '.dshc-card-metric.dshc-concl-verdict')
  assert.match(verdict, /font-size:\s*10\.5px;/u)
  assert.match(verdict, /line-height:\s*16px;/u)
  assert.match(verdict, /font-weight:\s*500;/u)

  assert.match(block(STYLES, '.dshc-board-card-head'), /align-items:\s*flex-start;/u)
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

test('requirement highlight is a row tick + emphasis, not a card surface fill', () => {
  const board = block(STYLES, '.dshc-board')
  assert.match(board, /--dshc-requirement-accent:\s*#d99a2b;/u)
  assert.match(STYLES, /@media \(prefers-color-scheme: dark\) \{[\s\S]*?--dshc-requirement-accent:\s*#f0b44c;/u)
  assert.equal(STYLES.includes(".dshc-board-card[data-req-match='true'] {"), false)
  const tick = block(STYLES, ".dshc-board-card[data-req-match='true'] .dshc-board-card-identity-row[data-kind='requirement']::before")
  assert.match(tick, /background:\s*var\(--dshc-requirement-accent\);/u)
  assert.match(tick, /width:\s*2px;/u)
  const text = block(STYLES, ".dshc-board-card[data-req-match='true'] .dshc-board-card-identity-row[data-kind='requirement'] .dshc-board-card-identity-text")
  assert.match(text, /color:\s*color-mix/u)
  // rail / 旧双层虚线外框不得回退。
  assert.equal(STYLES.includes('.dshc-rel-rail'), false)
  assert.equal(STYLES.includes('--dshc-rel-ring'), false)
  assert.equal(STYLES.includes('data-rel-secondary'), false)
})

test('workspace chip width follows its text and caps at one board-wide maximum', () => {
  const card = block(STYLES, '.dshc-board-card')
  // 全板统一上限：不按「当前看板最长」动态量、也不给每张卡算宽度；超限一律截到同一宽度。
  assert.match(card, /--dshc-board-ws-chip-max:\s*196px;/u)
  assert.match(card, /--dshc-board-ws-chip-reserve:\s*30px;/u)
  const chip = block(STYLES, '.dshc-ws-chip')
  // 随文本自适应：不是固定宽度，也不是 100%（短名不能留大片空白）。
  assert.match(chip, /^\s*width:\s*max-content;/mu)
  assert.doesNotMatch(chip, /^\s*width:\s*(?:min|100%)/mu)
  assert.match(chip, /max-width:\s*min\(var\(--dshc-board-ws-chip-max\), calc\(100% - var\(--dshc-board-ws-chip-reserve\)\)\);/u)
  // 单行省略：胶囊与文本都必须能收窄到上限内。
  assert.match(chip, /min-width:\s*0;/u)
  assert.match(chip, /white-space:\s*nowrap;/u)
  const identityText = block(STYLES, '.dshc-board-card-identity-text')
  assert.match(identityText, /overflow:\s*hidden;/u)
  assert.match(identityText, /text-overflow:\s*ellipsis;/u)
  assert.match(identityText, /white-space:\s*nowrap;/u)
  const chipText = block(STYLES, '.dshc-ws-chip .dshc-board-card-identity-text')
  assert.match(chipText, /flex:\s*1 1 auto;/u)
  // 未读徽标位：上限对每张卡都预留 30px，不再保留未读专属 max-width（避免两条上限漂移）。
  assert.equal(STYLES.includes(".dshc-board-card[data-unread='true'] .dshc-ws-chip"), false)
  // 不再为右侧空状态列预留 52px；名称最长可用到「未读」徽标左缘（30px 预留）。
  assert.doesNotMatch(chip, /--dshc-board-status-width/u)
  // 窄列容器查询只收字号/内边距，不能把状态列宽度重新加回上限，也不能改 16px icon 栅格。
  const narrow = STYLES.slice(STYLES.indexOf('@container card (max-width: 208px)'))
  assert.doesNotMatch(narrow, /\.dshc-ws-chip \{ (?:max-)?width:/u)
  assert.doesNotMatch(narrow, /\.dshc-board-card-identity-icon \{ width: 12px/u)
  assert.doesNotMatch(narrow, /\.dshc-ws-chip \.dshc-board-card-identity-icon \{ width: 12px/u)
})

test('pending-report badge uses the review lane tone with a soft fill', () => {
  const badge = block(STYLES, ".dshc-board-badge[data-tone='report']")
  assert.match(badge, /color:\s*var\(--dshc-col-review\);/u)
  assert.match(badge, /border-color:\s*color-mix\(in srgb, var\(--dshc-col-review\) 62%, transparent\);/u)
  assert.match(badge, /background:\s*color-mix\(in srgb, var\(--dshc-col-review\) 14%, transparent\);/u)
})

test('frame top clearance stays on the main panel and is dropped in the sidebar tab', () => {
  // DSH 根元素恒定发布 --dsh-frame-top-clearance（macOS 48px），供主面板入口页让位；
  // 右侧栏页签已在标题栏下方，继承它会在看板顶部多出一条空带（2026-12-10 用户反馈）。
  assert.match(block(STYLES, '.dshc-board'), /padding-top:\s*var\(--dsh-frame-top-clearance, 0px\);/u)
  assert.match(block(STYLES, '[data-commander-board-sidebar] .dshc-board'), /padding-top:\s*0;/u)
  // 覆盖规则必须比 `.dshc-board` 更具体（属性选择器 + 类名），不能靠先后顺序碰巧生效。
  const boardAt = STYLES.indexOf('.dshc-board {')
  const sidebarAt = STYLES.indexOf('[data-commander-board-sidebar] .dshc-board {')
  assert.ok(boardAt >= 0 && sidebarAt > boardAt, 'sidebar override must follow the base rule')
})

/**
 * 证据口径（2026-12-11）：验收项「尚未提供证据」只表示报告里 acceptance[].evidence 为空，
 * verify（验证方法）不计入证据。抽屉在存在缺口时必须给出这句解释，避免把「验证方法」误读成证据。
 */
test('acceptance gap note explains verify is not evidence', () => {
  const source = readFileSync(join(CLIENT_DIR, 'TaskModal.tsx'), 'utf8')
  assert.match(source, /acceptance\.insufficient > 0[\s\S]{0,120}board\.modal\.evidenceGapNote/u)
  assert.match(readFileSync(join(CLIENT_DIR, 'locales.ts'), 'utf8'), /'board\.modal\.evidenceGapNote':\s*'[^']*acceptance\[\]\.evidence/u)
  assert.match(block(STYLES, '.dshc-dm-acc-note'), /color:\s*var\(--dsw-alias-label-quaternary\);/u)
})


test('top filter controls share one compact box size spec', () => {
  const toggle = block(STYLES, '.dshc-board-filter-toggle')
  const clear = block(STYLES, '.dshc-board-filter-clear')
  const density = block(STYLES, '.dshc-board-density')
  for (const [name, text] of [['toggle', toggle], ['clear', clear], ['density', density]]) {
    assert.match(text, /height:\s*24px;/u, `${name} height`)
    assert.match(text, /border-radius:\s*6px;/u, `${name} radius`)
    assert.match(text, /box-sizing:\s*border-box;/u, `${name} box-sizing`)
  }
  const option = block(STYLES, '.dshc-board-density-option')
  assert.match(option, /font-size:\s*11px;/u)
  assert.match(option, /height:\s*20px;/u)
  const controls = STYLES.slice(
    STYLES.indexOf('.dshc-board-filter-select,\n.dshc-board-filter-date,\n.dshc-board-filter-input {'),
  )
  const controlBlock = controls.slice(0, controls.indexOf('}'))
  assert.match(controlBlock, /height:\s*24px;/u)
  assert.match(controlBlock, /border-radius:\s*6px;/u)
  assert.match(controlBlock, /font-size:\s*11px;/u)
  // 展开态不再为关键词增加独立标签行。
  assert.equal(STYLES.includes(".dshc-board-filters[data-open='false'] .dshc-board-filter-keyword > span"), false)
})

test('hidden columns become a full-width condition inside the expanded filter panel', () => {
  const columns = block(STYLES, '.dshc-board-filter-columns')
  assert.match(columns, /grid-column:\s*1 \/ -1;/u)
  const head = block(STYLES, '.dshc-board-filter-columns-head')
  assert.match(head, /display:\s*flex;/u)
  const list = block(STYLES, '.dshc-board-filter-columns-list')
  assert.match(list, /flex-wrap:\s*wrap;/u)
  const toggle = block(STYLES, '.dshc-board-filter-column-toggle')
  assert.match(toggle, /min-height:\s*24px;/u)
  assert.match(toggle, /border-radius:\s*6px;/u)
  const hidden = block(STYLES, ".dshc-board-filter-column-toggle[data-visible='false']")
  assert.match(hidden, /color:\s*var\(--dsw-alias-label-quaternary\);/u)
})
