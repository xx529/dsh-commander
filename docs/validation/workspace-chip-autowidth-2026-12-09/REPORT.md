# 工作区 chip：宽度随文本自适应 + 全板统一上限（2026-12-09）

任务：`task_mxeww0322c3b36`。修正上一轮（`task_mxeuube42673d3`）把 chip 做成「全板等宽 196px」的偏差：
用户要求**文本有多长胶囊就多长**，只有超过全板统一上限才截断到同一宽度。只改 Client 样式与测试；
未动筛选/轨道/悬停逻辑、Host、状态机与派发。

## 1. 改法

| 项 | 0.3.10（偏差） | 本轮 |
|---|---|---|
| 宽度 | `width: min(196px, 100% - 30px)`：所有卡固定同宽，短名留大片空白 | `width: max-content`：宽度 = icon 16 + gap 6 + 文本 + 右内边距，短名就是实际内容宽 |
| 上限 | 同一条 `min()` 充当固定宽度 | `max-width: min(196px, 100% - 30px)`：**全板统一 196px**，列窄时退到「行宽 − 30px」；超过才单行省略 |
| 未读徽标位 | 只有未读卡再叠一条 `max-width: 100% - 30px` | 30px 预留写进通用上限，所有卡一致，未读卡自然停在徽标左缘；删除未读专属覆盖 |
| 不变 | — | 三行 icon 栅格 16px / gap 6px、文本起点 22px、胶囊左内边距 0 + inset 边框 + `text-align:left`、行高 16px、右列 52/46/42px 右对齐 |

CSS 关键片段（`packages/dsh-commander/src/client/styles.ts`）：

```css
.dshc-board-card {
  --dshc-board-ws-chip-max: 196px;      /* 全板统一上限 */
  --dshc-board-ws-chip-reserve: 30px;   /* 未读徽标位 */
}
.dshc-ws-chip {
  flex: 0 1 auto; min-width: 0;
  width: max-content;
  max-width: min(var(--dshc-board-ws-chip-max), calc(100% - var(--dshc-board-ws-chip-reserve)));
  /* 其余几何与 0.3.10 相同：icon 16、gap 6、padding 0 6px 0 0、inset 边框 */
}
```

- 文本仍是 `overflow:hidden; text-overflow:ellipsis; white-space:nowrap`，只有 `scrollWidth > clientWidth`
  时才真正出现省略号；完整名称继续挂在整行 `title` 上。
- 上限变量由 `--dshc-board-ws-chip-width` 更名为 `--dshc-board-ws-chip-max`，避免再被读成「固定宽度」。

## 2. 三档实测（无头 Chrome + 真实 `lib/client.js`）

夹具同屏包含短名 `dsh-commander`、`Research`，中长名 `Ubuntu-server-dsh-agent-workspace`，
超长名 `Ubuntu-server-football-adversarial-optimization-playground`；原始数据 `metrics-{1440,1100,570}.json`。

| 宽度 | 名称 | chip 实测宽 | 文本可显宽 | 文本内容宽 | 省略号 | 行溢出 |
|---:|---|---:|---:|---:|---|---|
| 1440 | `Research` | **72.66** | 45 | 45 | 否 | 无 |
| 1440 | `dsh-commander` | **107.44** | 79 | 79 | 否 | 无 |
| 1440 | `Ubuntu-server-dsh-agent-workspace` | **196**（上限） | 168 | 181 | 是 | 无 |
| 1440 | `Ubuntu-server-football-adversarial-optimization-playground` | **196**（上限） | 168 | 292 | 是 | 无 |
| 1100 | `Research` | **69.67** | 43 | 43 | 否 | 无 |
| 1100 | `dsh-commander` | **102.88** | 76 | 76 | 否 | 无 |
| 1100 | 中长名 / 超长名 | **128.39 / 128.41**（上限） | 101 | 173 / 279 | 是 | 无 |
| 570 | `Research` | **69.67** | 43 | 43 | 否 | 无 |
| 570 | `dsh-commander` | **102.88** | 76 | 76 | 否 | 无 |
| 570 | 中长名 / 超长名 | **106**（上限） | 79 | 173 / 279 | 是 | 无 |

- **随文本自适应**：同一档里 `Research` 72.66 < `dsh-commander` 107.44 < 上限 196，宽度不再被拉平；
  短名的胶囊宽 = icon 16 + gap 6 + 文本 45 + 右内边距 6 ≈ 73。
- **超限同宽**：1440 两个超限名都是 196；1100 为 128.39/128.41（列宽小数尾差，同一列内一致）；570 都是 106。
- **截断才省略**：`ellipsis` 只在 `scroll > client` 的四张超限卡上为 true；短名两个都 false。
- **无溢出**：30 行（10 卡 × 3 行）`row.scrollWidth <= row.clientWidth + 1`；页面 `scrollWidth` 等于视口宽。

### 未回归项

| 项 | 1440 | 1100 | 570 |
|---|---|---|---|
| 三行 icon 左缘（相对卡片） | 全部一致 `+13px` | 一致 `+13px` | 一致 `+13px` |
| 三行文本起点 | 全部 `x=64` | 全部 `x=64` | 全部 `x=56`（`+35px`） |
| 状态列右缘 = 行右缘 | 全部相等 | 全部相等 | 全部相等 |
| 未读 chip 右缘 / 徽标左缘 | 1085.19 / 1085.59（0.4px 取整差） | 813.59 / 813.59 | 716 / 716 |
| 三行是否折叠 | 否（每卡 3 行 × 16px） | 否 | 否 |

## 3. 截图

| 证据 | 内容 |
|---|---|
| [01-rest-1440](shots/01-rest-1440.png) | 1440 静止态：短/中/长/超长同屏 |
| [04-short-vs-long-1440](shots/04-short-vs-long-1440.png) | 同列四卡：`Research` 窄胶囊 → 两个 196 上限 + 省略号 → `dsh-commander` 中等宽 |
| [02-align-short-1440](shots/02-align-short-1440.png) | 三行对齐参考线（短名卡）：蓝=icon 左缘、红=文本起点、紫=chip 右缘、绿=状态列右缘 |
| [03-align-long-1440](shots/03-align-long-1440.png) | 超长名卡：胶囊截到 196，文本起点仍在红线 |
| [05-unread-1440](shots/05-unread-1440.png) | 未读卡 chip 右缘停在「未读」徽标左缘 |
| [06-rest-1100](shots/06-rest-1100.png) / [07-align-zoom-1100](shots/07-align-zoom-1100.png) | 1100 档自适应 + 对齐 |
| [08-rest-570](shots/08-rest-570.png) / [09-align-zoom-570](shots/09-align-zoom-570.png) | 570 窄宽不折叠 + 对齐 |
| [10-focus-requirement-1440](shots/10-focus-requirement-1440.png) / [11-focus-session-1440](shots/11-focus-session-1440.png) | 需求/会话轨道与暗淡未回归 |
| [12-filter-workspace-1440](shots/12-filter-workspace-1440.png) | 点工作区 chip 筛选正常 |

复跑：`bash docs/validation/workspace-chip-autowidth-2026-12-09/smoke.sh`。

## 4. 检查结果（2026-12-09，发布提交上复跑）

| 检查 | 命令 | 结果 |
|---|---|---|
| typecheck | `pnpm --filter dsh-commander typecheck` | exit 0 |
| 单测/集成 | `pnpm --filter dsh-commander test` | **891/891 PASS** |
| build | `pnpm --filter dsh-commander build` | exit 0 |
| build:native | `pnpm --filter dsh-commander build:native` | exit 0 |
| verify-bundle | `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`，867,174 B |
| interact | `node .../harness/interact.mjs` | **257/257** |
| board-panel | `node .../harness/board-panel.mjs` | **83/83** |
| board-card | `node .../harness/board-card.mjs` | **13/13** |
| board-motion | `node .../harness/board-motion.mjs` | **28 checks ALL PASS** |
| board-hover | `node .../harness/board-hover.mjs` | **7/7**，`crossings:10, flicker:0` |

## 5. 改动文件

- `packages/dsh-commander/src/client/styles.ts`：chip `width:max-content` + 统一 `max-width` 上限；删除未读专属 max-width；变量更名。
- `packages/dsh-commander/tests/client/board-styles.test.ts`：断言自适应宽度、单行省略、统一上限与未读规则。
- `packages/dsh-commander/tests/client/card-layout.test.ts`：注释同步。
- `packages/dsh-commander/tests/client/harness/board-chip-shot.mjs`：夹具新增 `dsh-commander` 极短名卡与工作区。
- `tools/dev/board-align-shot.mjs`：几何测量新增 `textClient` / `ellipsis`。
- `docs/validation/workspace-chip-autowidth-2026-12-09/**`：本报告、三档 metrics、12 张截图、harness 日志。

## 6. 边界确认

- 未改 `BoardPage.tsx` / `board.ts`：筛选判定、点击取消、列计数、轨道/悬停迟滞原样。
- 未改 Host、任务状态机、派发、存储、`inject`/boot；未新增运行时依赖。
- 未 force push、未改历史、未 kill 宿主；`tests/artifacts/**` 未提交。
