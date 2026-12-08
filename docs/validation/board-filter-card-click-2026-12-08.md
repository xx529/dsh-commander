# 看板筛选：会话/需求维度 + 卡片字段点击即筛选（2026-12-08）

任务卡：`task_mxer0nx42a4fcd`。只改 Client 看板筛选与卡片交互；未改派发、任务状态机、
高亮/轨道渲染。

## 新增筛选维度与数据来源

| 维度 | 取值 | 数据来源 |
|---|---|---|
| 会话 | `sessionId`；`__dshc_filter_unset__` = 未绑定会话 | `TaskView.primarySessionId`；展示名取 `TaskView.primarySessionTitle`，为空时回退快照 `workSessions[].title`（`buildBoardSessionIndex` 的 `titles`），仍为空用 `#<尾号>` —— 与卡片会话行同一套口径 |
| 需求 | `boardRequirementKey` 归一化后的需求名；`__dshc_filter_unset__` = 未设需求 | `TaskView.requirement`（trim + 连续空白压一，与 Host 写入一致） |

- 两个维度与优先级/工作区/时间 **AND 叠加**；`matchesBoardFilter` 统一判定，列计数与
  “显示 N/M”都基于同一份筛选结果。
- 选项始终从“全集可见卡”生成，不随筛选结果收缩；当前选中的值即使已无对应卡也保留一个
  选项，避免受控 select 变空。
- “未绑定会话 / 未设需求”用保留值 `BOARD_FILTER_UNSET` 表示；需求名最多 80 字、会话 id
  形如 `sess_<32hex>`，不会与真实值撞车。

## 卡片字段点击

- 工作区胶囊、需求行、会话行改为真实的 `<button>`（`data-filter-field`）；空工作区禁用。
- 点击 `stopPropagation`，不会触发卡片 `onClick` 打开详情；键盘 Enter/Space 走按钮原生行为。
- 同值再点 = 取消该维度（`toggleBoardFilterValue`），其它维度保持不变；点击其它值 = 替换该维度。
- 激活态：`data-filter-active="true"` + `aria-pressed`，需求用琥珀色底、会话用紫色底、
  工作区胶囊描边高亮；hover 有底色/描边与 `cursor: pointer`。
- 双向一致：字段点击写的是 `BoardFilter` 同一份状态，筛选器选值后对应卡片字段同样显示激活态。

## 改动文件

- `packages/dsh-commander/src/client/board.ts`：`BoardFilter` 新增 `sessionId` / `requirement`，
  筛选判定、选项生成、toggle 纯函数。
- `packages/dsh-commander/src/client/BoardPage.tsx`：筛选条两个新下拉；卡片三处字段按钮化与激活态。
- `packages/dsh-commander/src/client/styles.ts`：字段 hover / 激活态样式。
- `packages/dsh-commander/src/client/locales.ts`：中英新增会话/需求筛选文案。
- 测试：`tests/client/board.test.ts`、`tests/client/card-layout.test.ts`、`tests/client/harness/board-panel.mjs`。
- 截图夹具：`tests/client/harness/board-filter-shot.mjs`（生成 `tests/artifacts/board-filter/*.html`）。

## 验证命令与结果（2026-12-08）

| 检查 | 命令 | 结果 |
|---|---|---|
| typecheck | `pnpm --filter dsh-commander typecheck` | exit 0 |
| 单测/集成 | `pnpm --filter dsh-commander test` | 888/888 pass，0 fail |
| build | `pnpm --filter dsh-commander build` | exit 0（host + client + window） |
| verify-bundle | `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok: true`，failed `[]` |
| client harness | `DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules node packages/dsh-commander/tests/client/harness/run-harness.mjs` | 全量 PASS（18 个脚本） |
| board-card | 同上 | 13/13 |
| board-panel | 同上 | 83/83（含新增会话/需求筛选、字段点击/再点取消、双向激活态、列计数、防误触详情） |
| interact | 同上 | 256/256 |
| board-motion | 同上 | 28 checks ALL PASS |

新增 harness 断言覆盖：

- 筛选条出现会话/需求两个下拉，选项含现有会话标题、需求名与“未绑定会话”；
- 会话/需求筛选与已有维度 AND 叠加，列计数和 `显示 0/6` 同步；
- 点需求名/会话名/工作区 → 全板筛选、筛选器同步、字段激活、列计数正确、不打开详情；
- 用筛选器选会话/需求 → 对应卡片字段显示激活态（双向一致）；
- 再点同一字段 → 取消筛选、恢复 6 张卡、筛选器归零；
- 未绑定会话的卡可筛到“未绑定会话”。

## 截图

静止态与三种激活/恢复状态（真实 `lib/client.js` + 真实 CSS，无头 Chrome 1440×900）：

| 状态 | 截图 |
|---|---|
| 点需求名筛选（3/5，需求行激活） | ![需求筛选](board-filter-card-click-2026-12-08/01-filter-requirement.png) |
| 点会话名筛选（2/5，会话行激活） | ![会话筛选](board-filter-card-click-2026-12-08/02-filter-session.png) |
| 再点取消后恢复（5/5，无激活态） | ![取消恢复](board-filter-card-click-2026-12-08/03-filter-cleared.png) |
| 点工作区筛选（2/5，工作区胶囊描边） | ![工作区筛选](board-filter-card-click-2026-12-08/04-filter-workspace.png) |

## 边界确认

- 未改派发流程、任务状态机、列映射/排序、高亮/依赖轨道渲染。
- 未 force push；改动留在工作区。
