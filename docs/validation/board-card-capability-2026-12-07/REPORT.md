# 任务卡隐藏能力降级、只显示能力数量 · 验证记录

- 日期：2026-12-07
- 范围：`dsh-commander` Client 看板卡片展示层（`BoardPage` / `board.ts` 卡片投影 / 单测 / client harness）
- 来源：`task_mxdaiofwa61b0c`（`@ 工作区选择器`）验收交接的下游任务
- 结论：全绿。看板卡片不再渲染「能力降级 / rank_failed / 原因 / errorCode / attempts」，只显示 `能力 (enabled/total)`；降级且数量为 0 时显示 `能力 (—)` 占位；降级数据仍完整保留在任务 state 与 Host 投影里。

## 1. 改动

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/BoardPage.tsx` | 删除卡片能力区的 `capability.degraded` 分支与 `data-degraded` 标记；统一渲染 `能力 (enabled/total)`。降级且 `total === 0` 时用 `—` 占位，避免底行空白/布局跳动。 |
| `packages/dsh-commander/src/client/board.ts` | `BoardCapabilityBadge` 只保留卡片展示所需字段（`enabled` / `total` / `noSelection` / `degraded` / `unclosableCount`），移除卡片专用的 `reason` / `errorCode` / `attempts`。0/0 仅在「显式未选中」或降级时保留徽标。 |
| `packages/dsh-commander/tests/client/board.test.ts` | 降级投影断言改为 `deepEqual`，锁死不再带 `reason` / `errorCode` / `attempts`；补充降级且数量非 0（2/3）的投影用例。 |
| `packages/dsh-commander/tests/client/card-layout.test.ts` | 新增源码结构断言：卡片 body 不含 `capabilityDegraded` / `rank_failed` / `data-degraded`，且保留数量渲染与 0 数量占位分支。 |
| `packages/dsh-commander/tests/client/harness/board-panel.mjs` | 夹具新增两张降级任务：`t_q`（0/0，`rank_failed` + `bad-request`）、`t_b`（2/3）；新增 3 条断言锁「只显示数量」「0 用 — 占位」「看板无降级/原因/错误码文案」。可选 `out-html` 参数用于导出截图夹具。 |

### 未删除的样式/文案 key（有意保留）

- `task.capabilityDegraded` / `task.capabilityDegradedHint`：仍被 `DispatchCard.tsx`（指挥官会话里的任务摘要行）使用，不是卡片专用。
- `.dshc-cap-degraded`：同样仍被 `DispatchCard` 使用。
- `.dshc-d-capability[data-degraded='true']`：属于任务明细样式，不在本次卡片范围。

卡片专用的降级展示分支与 `data-degraded` 标记已移除；没有发现其它仅服务于卡片降级的样式或文案 key。

## 2. 数据未丢

- `TaskView.capability`（`src/client/types.ts`）仍保留 `degraded` / `reason` / `failedStage` / `attempts` / `errorCode` / `errorSummary`。
- Host 的 `commander_task_get` 投影（`src/host/tools/index.ts` 的 `capabilityPlanView`）继续输出上述字段；`src/host/dispatch/capability.ts` 的降级判定未改动。
- 本次只缩小了「看板卡片的展示投影」，没有改 Host 能力逻辑、状态写入或存储字段。

## 3. 验收点

| 验收点 | 结果 | 证据 |
|---|---|---|
| 降级卡不出现「能力降级 / rank_failed / 原因」 | PASS | `board.png` / `degraded-cards.png`；`board-panel.mjs` 断言看板文本不含 `能力降级` / `rank_failed` / `bad-request` |
| 能力区只显示数量（沿用旧展示方式） | PASS | `t_b` 降级 2/3 显示 `能力 (2/3)`；`t_r` 正常 3/5 显示 `能力 (3/5)` |
| 降级且数量为 0 不留空白 | PASS | `t_q` 显示 `能力 (—)`，底行高度与其它卡一致 |
| 降级数据仍保留在 state / 明细 | PASS | 单测锁 `task.capability` 输入仍含 reason/errorCode/attempts；卡片投影只取数量字段；Host 投影未改 |
| 旧代码会失败 | PASS | 旧版 `board.test` 投影含 reason 会挂 `deepEqual`；旧版卡片 body 含 `capabilityDegraded` 会挂结构断言；旧版 harness 的 `t_q`/`t_b` 会渲染降级文案而非数量 |

## 4. 验证数字

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（host + client 两个 tsc 无输出） |
| `pnpm --filter dsh-commander test` | **869/869 pass**，0 fail |
| `pnpm --filter dsh-commander build` | PASS（`lib/client.js` 852,889 bytes；`lib/window.js` 909.63 kB） |
| `node tests/client/harness/run-harness.mjs` | **PASS，19 个脚本合计 642 checks**（原 639 + 新增 3） |
| `board-panel.mjs` | **56/56**（原 53） |

首轮全量 harness 中 `message-images.mjs` 出现 2 条偶发失败（13/15）；单独重跑 15/15，随后全量复跑全绿（642/642），与本次改动文件无关。

## 5. 截图

- 全看板：`docs/validation/board-card-capability-2026-12-07/board.png`
- 降级卡局部：`docs/validation/board-card-capability-2026-12-07/degraded-cards.png`
- 截图夹具 HTML：`docs/validation/board-card-capability-2026-12-07/board.html`

局部图中：`待运行任务`（降级 0/0）显示 `能力 (—)`，`受阻任务`（降级 2/3）显示 `能力 (2/3)`，`运行中任务`（正常 3/5）显示 `能力 (3/5)`；三张卡均无降级原因/错误码文字。

## 6. 边界

- 只改 Client 展示层；Host 能力筛选、降级判定、任务 state、存储与 SSE 契约均未改动。
- 未改 `workspace-mention.ts` 与输入框相关逻辑；未安装、未重启 DSH。
- `DispatchCard` 的任务摘要行仍沿用原有降级文案（交接范围只点名 `BoardPage`）；若也要隐藏，需要另开任务并同步清理对应 locale key 与样式。
- 客户端改动需要重新安装/重启后才在 live Desktop 生效，按约定由用户安排时机。
