# 看板六列 → 五列（queued 并入运行中）· 验收报告

> 日期：2026-12-03（Asia/Shanghai）
> 任务：看板改五列——queued 并入「运行中」列并以「排队中」标记呈现；Host 状态机与记录结构完全不动。
> 结论：**PASS**。未改状态机、dispatch 行为、存储结构/字段；未发版、未安装、未动回收站。

## 1. 五列映射

| 列 | TaskStatus | 呈现 |
|---|---|---|
| 待派发 | `draft`、`proposed` | 原样 |
| 运行中 | `queued`、`running` | queued 卡沿用运行中列色，仅加「排队中」徽标 |
| 受阻 | `blocked` | 原样 |
| 待验收 | `review` | 原样 |
| 已验收 | `done` | 原样 |
| 回收站 | `cancelled`、`archived` | 原样（页签，不是列） |

- 状态枚举仍 9 个；`queued` 仍由 dispatch 写入、`turn/start` 转 `running`。
- 详情页：状态胶囊与五段进度仍显示「待运行」，now 提示改为「已派发，等待回合开始」；不会误报为「工作会话进行中」。
- 列内排序：queued 与 running 一起按既有 `createdAt` 升序，不做 queued 特殊排序。

## 2. 改动位置（五列口径落点）

Host：
- `packages/dsh-commander/src/host/query/board-columns.ts`：`HOST_BOARD_COLUMNS` / `HOST_COLUMN_IDS` / `hostBoardColumnOf` 五列。
- `packages/dsh-commander/src/host/query/tasks.ts`：`columns` 计数直接由 `HOST_BOARD_COLUMNS` 派生；queued 计入 running。
- `packages/dsh-commander/src/host/tools/index.ts`：`commander_task_list` 的 `columns` schema 去掉 `queued`（状态 `counts.queued` 仍保留）。
- `packages/dsh-commander/src/host/api/state.ts`：注释口径改为五列（快照字段不变）。

Client：
- `packages/dsh-commander/src/client/board.ts`：`BoardColumnId` / `BOARD_COLUMNS` / `boardColumnCounts` / `groupBoardTasks` / 列宽常量（5 列、4 个拖拽分隔条）。
- `packages/dsh-commander/src/client/BoardPage.tsx`：卡片「排队中」徽标（仅 queued）；详情 queued 文案。
- `packages/dsh-commander/src/client/board-colors.ts` / `styles.ts` / `window-styles.ts`：五色 token；queued 卡片/状态色改用运行中色；删除 `--dshc-col-queued` 与 queued 列/胶囊颜色选择器。
- `packages/dsh-commander/src/client/BoardCounts.tsx` / `bubble.ts` / `BubbleApp.tsx`：浮球计数按五列，queued 计入 running；5 列 3 位数时 150 高。
- `packages/dsh-commander/src/client/board-nav.ts` / `shell-bridge.ts`：列定位类型/校验只接受五列。
- `packages/dsh-commander/src/client/locales.ts`：删除 `board.column.queued`；新增 `board.card.queued`（排队中 / Queued）与 `board.drawer.waitingToRun`。
- `packages/dsh-commander/src/client/orb-activity.ts`：卫星计数兜底恢复按状态直接统计，避免借用看板合并口径（queued 仍只在 `orbIncludeQueued` 开启时计入）。

Rust 原生壳：
- `packages/dsh-commander/native/tauri/src/main.rs`：`BOARD_COLUMNS: [&str; 5]`，`open_board` 拒绝 `queued`；新增单测。

Harness / 测试：
- `tests/unit/board-columns-drift.test.ts`、`task-query.test.ts`、`query-tools.test.ts`：五列一致性与 queued→running。
- `tests/client/board.test.ts`、`board-styles.test.ts`、`bubble.test.ts`、`window-styles.test.ts`、`locales.test.ts`。
- `tests/client/harness/counts.mjs`：queued 2 + running 3 → 运行中胶囊 5；四/五枚胶囊、150 高。
- `tests/client/harness/board-panel.mjs`：queued 任务在运行中列、带「排队中」、详情「待运行」/等待回合开始。
- `tests/client/harness/interact.mjs`：五列、4 个分隔条、queued 卡在运行中列带徽标。

## 3. 验证证据（2026-12-03）

| 项 | 命令 | 结果 |
|---|---|---|
| typecheck | `tsc -p tsconfig.host.json --noEmit && tsc -p tsconfig.client.json --noEmit` | PASS |
| test | `node --test tests/unit/*.test.ts tests/integration/*.test.ts tests/client/*.test.ts` | **735/735 pass** |
| build | `tsc -p tsconfig.host.json` + `tsdown` + `wrap-client` + `tsdown --config tsdown.window.config.ts` | PASS（产物已生成） |
| cargo check | `CARGO_HOME=… cargo check --offline` | PASS（仅既有 5 条 warning） |
| Rust 单测 | `cargo test --offline board_columns_are_five_and_queued_is_not_locatable` | **1 passed** |
| harness | `DSH_COMMANDER_HARNESS_MODULES=… node tests/client/harness/run-harness.mjs` | **PASS**：smoke 53/53、interact 228/228、bubble 6/6、quick 10/10、counts 34/34、board-panel 48/48、attention 64/64、approval-reject 5/5、peek-actions 12/12、expired-click 4/4、transcript-scroll 6/6、message-images 15/15、dispatch-timeout PASS、open-session-main 10/10、window-ball 7/7 |

环境备注：`pnpm --filter dsh-commander …` 在本机因 pnpm 11 试图 purge `node_modules` 且无 TTY 而中止；改用包内 `node_modules/.bin/tsc` / `tsdown` 与 `node --test` 跑等价命令，产物与测试均为上述结果。

queued 验证（harness）：
- `board-panel.mjs` 构造 `t_q`（status=queued）：落在 `.dshc-board-column[data-column="running"]`，卡片带 `.dshc-board-badge[data-tone="queued"]` 文本「排队中」；同列 running 卡不带该徽标。
- 详情抽屉：`t_q` 状态胶囊「待运行」、进度 queued 段 active、now 文案「已派发，等待回合开始」。
- `counts.mjs`：queued 2 + running 3 显示为单个运行中胶囊 `5`，无 queued 胶囊；点击运行中数字 `invoke('open_board', {column:'running'})`。
- Rust：`BOARD_COLUMNS` 五列，`queued` 不是可定位列（单测断言）。

## 4. 「6 列」残留审计

主工作区**运行时代码无 6 列残留**：无 queued 列 id、无 `board.column.queued` 文案、无 `--dshc-col-queued` CSS token、无 `[&str; 6]` 校验、无 6 列列宽常量；`columns` 工具输出不再含 queued。

仍保留的「六列」字样均为**历史记录/设计原型**，不代表当前实现：
- `docs/design/**`、`docs/research/**`、`docs/validation/**`（2026-12-01/02 的旧验收与设计稿）。
- `docs/architecture/task-state-machine-contract-patch.md`（§4.1 已加历史说明）、`docs/architecture/m2m3-contract-patch.md`（已加历史说明）、`docs/architecture/schedule-module-design.md`（已加列数口径更新说明）、`docs/HANDOVER.md` §17（v0.2.19 历史变更记录）。
- `tests/client/board-styles.test.ts` 一条注释「旧六列的 queued 色 token 已退役」，属于退役断言说明，不是列定义。

## 5. 边界

- 未改 `src/host/tasks/state-machine.ts`、dispatch、schema/存储字段。
- 未改回收站。
- 未改版本号、未发布、未安装到 Desktop profile。
