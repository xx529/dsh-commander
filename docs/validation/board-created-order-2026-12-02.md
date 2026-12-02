# 看板六列按创建时间升序（2026-12-02）

## 结论

六列（待派发/待运行/运行中/受阻/待验收/已验收）现在统一按任务 `createdAt` **升序**排列，最早创建的在最上；同一毫秒按 `id` 升序，状态刷新不会跳序。回收站同一归档日内同样按 `createdAt` 升序。

## 现状与改动

- **改前现状**：快照 `TaskView`（`buildTaskView`）没有 `createdAt`，只有 `updatedAt`；看板各列分别按 `updatedAt` 倒序、`lastActivityAt` 倒序、`block.since` 倒序，待派发列还把 `pendingDispatch` 任务置顶。
- **排序字段**：`createdAt`。Host 在 `buildTaskView`（快照 + SSE `task.updated` 共用）和 `GET /commander/archive` 行里补下发该字段；Client 旧快照缺字段时回退 `updatedAt`，最后按 `id` 兜底。
- **稳定次级排序**：同一时间戳按 `id.localeCompare` 升序，纯函数排序，不依赖插入顺序。
- **卡片时间显示**：卡片底部原来显示 `lastActivityAt ?? updatedAt`，现改为 `createdAt ?? lastActivityAt ?? updatedAt`，让可见时间与排序键一致；否则按创建时间排完，卡片上仍是活动时间，看起来像没排序。
- **待派发置顶**：按“六列统一”要求移除了 `pendingDispatch` 置顶；待确认徽标和高亮仍保留（`hasPendingDispatch` 未改）。
- **回收站**：保留“归档月/日”分组和 `updatedAt` 分页游标；同一天内的卡片按 `createdAt` 升序。跨天仍按归档时间倒序，不改变“归档月份”筛选语义。
- **交互未动**：依赖高亮、同会话高亮、搜索/筛选、列内滚动、抽屉、命令路由均未改；只是列内顺序来源变化。

## 验证

- `pnpm --filter dsh-commander typecheck`：通过。
- `pnpm --filter dsh-commander test`：672/672 通过。
- `pnpm --filter dsh-commander build`：Host + Client + Window 构建通过。
- Client harness（`DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules node packages/dsh-commander/tests/client/harness/run-harness.mjs`）：连续 4 轮通过，451/451 checks；首轮曾出现 2 个脚本瞬时失败、未保留日志，随后复跑全绿。
- 截图（同一份假数据，`createdAt` 与 `updatedAt` 故意相反）：
  - 改前：`docs/validation/board-created-order-2026-12-02-artifacts/before.png`
  - 改后：`docs/validation/board-created-order-2026-12-02-artifacts/after.png`
  - 改前待验收列 22:48 → 19:13 → 18:50 → 17:54 → 17:03；改后 17:03 → 17:54 → 18:50 → 19:13 → 22:48，其余五列同样升序。
- 截图用窗口 bundle SHA：改前 `da2a075c…`，改后 `e44d4f72…`（改前 bundle 已留在 artifacts 目录供复现）。

## 发布状态

- `v0.2.18` 尚未打 tag、尚未安装；本包版本仍为 `0.2.17`，live 安装版本 `0.2.17`。
- 同工作区存在缓存 TTL 调优的未提交改动（`config.ts` / `prewarm.ts` / `session-content.ts` 等）。为避免把该 WIP 一起打包成 0.2.18，本轮**未 bump 版本、未发布、未重装、未重启 DSH**，等发布窗口。

## 发布补记（2026-12-02）

- `v0.2.18` 已打 tag（`28d00af`）并发布，**不包含本改动**（本改动在 tag 之后的未提交工作区里完成）。
- 本改动随 `0.2.19` 发布（`release/0.2.19` 分支，提交信息注明来源任务）；Release/安装/SHA 核对见 `docs/validation/release-v0.2.19-2026-12-02/REPORT.md`。
- 按发布要求**未自动重启 DSH**，重启后验收由用户执行。

## 剩余风险 / 取舍

1. 快照仍只保留最近更新的 200 条非归档任务（`updatedAt` 倒序截断）。任务总数超过 200 时，极老且长期无更新的卡片可能不进快照，这不因本次排序改变。
2. 旧任务记录若缺 `createdAt`，回退到 `updatedAt`，其“创建时间”只是近似。
3. 回收站分页仍按 `updatedAt` 游标；同日排序只作用于已加载批次，滚动加载更多时该日卡片会按 `createdAt` 重新插入，可能出现一次位置调整。
4. 待派发列不再把待确认卡置顶；确认卡仍靠徽标高亮，若后续要求“置顶 + 升序”需另定组合规则。
5. 卡片底部时间语义从“最近活动”改为“创建时间”；若需要保留活动时间，后续可加第二行或 tooltip。
