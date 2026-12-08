# 任务卡身份行：工作区 chip 等宽 + 三行 icon/文本栅格对齐（2026-12-08）

任务：`task_mxeuube42673d3`。只改 Client 卡片行内布局与样式；未改筛选逻辑、悬停语义、依赖连线、
Host、状态机与派发。改动留在工作区，等合集发版一起装；未 force push、未安装、未重启。

## 1. 问题与改法

| # | 验收问题 | 改法 |
|---|---|---|
| 1 | 同一看板工作区 chip 长度随名称长短变化（`Research` 很短、长名很长） | chip 改为**统一宽度**：`width: min(196px, 100% - 30px)`。短名也铺满同一宽度；只有超出统一宽度的长名才在胶囊内省略，整行 `title` 提供完整名称 tooltip |
| 2 | 工作区是胶囊内嵌 icon，需求/会话是裸露 icon，三行 icon 与文本起点错位 | 三行共用 `16px` icon 栅格 + `6px` icon→文本间距；胶囊去掉边框占位（改 `inset box-shadow`）、左内边距归零，使胶囊内 icon 左缘与裸 icon 行重合，文本起点统一为 `x = 16 + 6 = 22px`；胶囊文本显式 `text-align: left`（抵消 button 默认居中） |
| 3 | 右侧状态列右界不一致 | 需求/会话状态列仍固定 `52/46/42px` 且 `justify-content: flex-end`，右缘钉在卡片内容右缘；工作区行不渲染状态（`工作区 = 空`），chip 右界按 30px 未读徽标位收口 |

### chip 宽度策略：选固定上限，不取「当前看板最长」

| 方案 | 结论 | 理由 |
|---|---|---|
| **固定上限（采用）** | `--dshc-board-ws-chip-width: 196px`，同时与 `100% - 30px` 取小 | 不依赖字体测量与 DOM 量算；筛选、切 tab、卡片跨列动画时宽度不跳动；同一列所有卡严格等长。`196px` 在 1440 宽（卡片内容宽 226.4px）下约等于「未读徽标左缘」，也约等于 10px 字号下 30 个半角字符 |
| 取当前看板最长 | 不采用 | 需要按渲染文本测量；筛选/翻页改变可见卡后上限会变、chip 宽度跟着抖；一个超长工作区会把整板 chip 拉宽。且列宽可手动调整，board 级单一宽度仍要再按列 clamp，收益不稳定 |

- 30px 预留恒留：窄列（1100 下 chip 128.4px、570 下 106px）由 `100% - 30px` 生效，宽列由 196px
  上限生效；两种情况下同一列内所有卡（含未读/已读）chip 宽度一致。
- 未读卡原来的「名称最长到未读徽标左缘」规则保留：未读选择器仍是
  `max-width: calc(100% - 30px)`；1440 下实测 chip 右缘 `1085.19`，未读徽标左缘 `1085.59`
  （0.4px 为 196px 上限与小数行宽的取整差）。
- 代价：1440 下 32 字符的 `Ubuntu-server-dsh-agent-workspace`（完整文本 181px）比 chip 文本区
  168px 长，会省略 2–3 个字符；完整名称在整行 tooltip 中。这是「统一上限 + 未读徽标 30px 预留」
  的必然取舍；再放宽就必须同时缩小 30px 预留，等于改动未读徽标左缘规则。

### 三行栅格尺寸（CSS 变量，均在卡片内）

| 项 | 值 | 说明 |
|---|---|---|
| 行高 | `16px` | 三行同高，不折叠 |
| icon 列宽 | `16px` | 裸 icon 与胶囊内 icon 共用；SVG 13px（窄列 12px）在格内居中 |
| icon→文本 gap | `6px` | 三行统一；窄列也不改，保证文本起点不漂移 |
| 文本起点 x | `22px`（相对卡片内容左缘） | `16 + 6`；实测三行均为 `64px`（1440/1100）、`56px`（570） |
| 右列宽 | `52px` / `46px`（≤208px 卡）/ `42px`（≤185px 卡） | 需求=优先级、会话=第 N 轮；右对齐到卡片内容右缘 |
| chip 统一宽度 | `min(196px, 100% - 30px)` | 30px = 未读徽标列 |
| chip 圆角/高度 | `999px` / `16px` | 胶囊形态不变 |

## 2. 几何实测（无头 Chrome，真实 `lib/client.js` + 真实 CSS）

1440/1100/570 三档，目标卡 `chip_short`（同一列另有中/长名卡），数据见
`metrics-1440.json` / `metrics-1100.json` / `metrics-570.json`。

| 宽度 | icon 左缘 | 文本起点 | 状态列右缘 | 行右缘 | chip 宽 | chip 右缘 | 行溢出 |
|---:|---:|---:|---:|---:|---:|---:|---|
| 1440 | 42 | 64 | 268.39 | 268.39 | 196 | 238 | 无 |
| 1100 | 42 | 64 | 200.39 | 200.39 | 128.39 | 170.39 | 无 |
| 570（停靠窄宽） | 34 | 56 | 170 | 170 | 106 | 140 | 无 |

- 三行 icon 左缘相对卡片内容左缘均为 `+13px`（卡片 padding 12 + border 1）；文本起点均为 `+35px`
  （13 + 16 + 6）；状态右缘均为卡片右缘 `-13px`——三档宽度下都成立。
- 同一看板 chip 宽度集合：1440 `[196]`；1100 `[128.39, 128.41]`（列宽小数尾差）；570 `[106]`。
- 未读卡 chip 右缘 vs 未读徽标左缘：1440 `1085.19 / 1085.59`、1100 `813.59 / 813.59`、
  570 `716 / 716`。
- 27 行（9 卡 × 3 行）`row.scrollWidth <= clientWidth + 1`，无横向撑破。

## 3. 截图

### 1440 静止态（长/中/短名同屏）

![1440 静止态](shots/01-rest-1440.png)

### 长/中/短名同列对比（同一列 chip 等长）

![长短名同列](shots/03-short-long-1440.png)

### 三行对齐参考线（2x 放大，1440）

蓝 = icon 左缘 42；红 = 文本起点 64；紫 = chip 右缘 238；绿 = 状态列右缘 268.39。
工作区 `Research`、需求、会话三行文本起点都落在红线。

![三行对齐 1440](shots/02-align-zoom-1440.png)

### 未读卡：chip 右缘停在未读徽标左缘

![未读 chip](shots/04-unread-1440.png)

### 1100 宽

![1100 静止态](shots/05-rest-1100.png)

![1100 对齐](shots/06-align-zoom-1100.png)

### 570 宽（停靠面板窄宽，横向滚动保持，三行不折叠）

![570 静止态](shots/07-rest-570.png)

![570 对齐](shots/08-align-zoom-570.png)

### 既有行为回归：需求琥珀轨 / 会话紫轨 / 无关联暗淡

![同需求轨道](shots/09-focus-requirement-1440.png)

![同会话轨道](shots/10-focus-session-1440.png)

### 既有行为回归：点工作区字段筛选、再点取消（胶囊激活描边）

![工作区筛选](shots/11-filter-workspace-1440.png)

## 4. 检查结果（2026-12-08）

| 检查 | 命令 | 结果 |
|---|---|---|
| typecheck | `pnpm --filter dsh-commander typecheck` | exit 0 |
| 单测/集成 | `pnpm --filter dsh-commander test` | **891/891 PASS**，0 fail |
| build | `pnpm --filter dsh-commander build` | exit 0（host + client + window） |
| verify-bundle | `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`，`failed:[]`，`sizeBytes:867049`；SHA-256 `c2b8c84fa0f88e94845038c18fae6b1507ecb6d800b71c25ba3845e7d60ce108` |
| interact | `node .../harness/interact.mjs` | **257/257** |
| board-panel | `node .../harness/board-panel.mjs` | **83/83**（含字段点击/再点取消/双向激活态） |
| board-card | `node .../harness/board-card.mjs` | **13/13** |
| board-motion | `node .../harness/board-motion.mjs` | **28 checks ALL PASS** |
| board-hover | `node .../harness/board-hover.mjs` | **7/7**，`flicker:0` |
| 全量 harness | `node .../harness/run-harness.mjs` | **PASS（19 个脚本）** |
| 几何测量 | `node tools/dev/board-align-shot.mjs ... --json ...` | 1440/1100/570 三档，见 §2 |

单测新增/更新（`tests/client/board-styles.test.ts`）：

- 三行共用 `--dshc-board-identity-icon:16px` / `--dshc-board-identity-x-gap:6px`，行 gap 走同一变量；
- 胶囊左内边距 0、边框 inset box-shadow、`text-align:left`、icon 列宽走同一变量；
- chip 宽度固定上限 196px + 30px 未读预留；
- 未读 `max-width` 继续用 `100% - 30px` 规则；窄列不得把 icon 栅格改回 12px。

## 5. 改动文件

- `packages/dsh-commander/src/client/styles.ts`：三行 icon 栅格变量、胶囊几何/宽度/边框/文本对齐、窄列只缩 SVG 不缩栅格。
- `packages/dsh-commander/tests/client/board-styles.test.ts`：固定宽度策略、栅格、inset 边框、左对齐断言。
- `packages/dsh-commander/tests/client/card-layout.test.ts`：注释同步。
- `packages/dsh-commander/tests/client/harness/board-chip-shot.mjs`（新增）：长/中/短名 + 未读卡截图夹具。
- `tools/dev/board-align-shot.mjs`（新增）：无头 Chrome 几何测量 + 对齐参考线截图。
- `docs/validation/board-card-identity-grid-2026-12-08/**`：本报告、三档 metrics JSON、11 张截图。

## 6. 边界确认

- 未改 `BoardPage.tsx` / `board.ts`：筛选判定、`toggleCardFilter`、点击后再点取消、列计数全部原样。
- 未改悬停/轨道/依赖连线逻辑与选择器；琥珀轨、紫轨、暗淡、120ms 迟滞仍由原代码与样式驱动。
- 未改 Host、任务状态机、派发、存储、`inject`/boot；未新增运行时依赖。
- 未 force push；未安装、未重启、未写 `~/.dsh`；改动与证据留在工作区，等合集发版。
- 生效方式（合集安装后）：本次只动已有 Client 文件，无需重装 Host；用户硬刷新页面即可。
