# 回收站恢复取消任务 · 契约补丁（2026-12-14）

> 对应任务：task_mxmyzrd89b7655。权威基线：`task-state-machine-final.md` v1.0；本补丁只扩展人专用恢复入口与下游重算，不改 9 状态枚举、不改依赖数据语义。

## 1. 决策

1. **入口沿用 `POST /commander/tasks/:id/restore`（人专用路由）**，与 archived 恢复共用；`commander_task_update(action=recover)` 保持仅 `blocked`，不新增模型工具 action。恢复是人在回收站里的显式动作，模型工具仍不能写终态/从回收站恢复。
2. **新增可选字段 `TaskRecord.cancelledFrom?: TaskStatus`**：进入 `cancelled` 时写入原状态；离开 `cancelled` 时清除。旧记录缺省（历史误取消任务，如 `task_mxhbl35rb2559a`）按既有契约回 `draft`。
3. **迁移边**：`cancelled → draft/proposed/review`，唯一 actor `user_restore`；目标必须等于 `cancelledRestoreTargetOf(task)`，否则 `precondition`。`cancelled → archived` 仍仅 `user_archive`。
4. **恢复目标映射**：
   - `cancelledFrom = draft` → `draft`
   - `cancelledFrom = proposed` → `proposed`
   - `cancelledFrom = review` → `review`（`user_restore` 不要求当前 acceptance 条数，保留既有验收历史；取消已清 `reportPending`）
   - `cancelledFrom = queued/running/blocked` → `draft`（会话已停止 / block 已清 / 已是可派发状态）
   - 历史记录缺少 `cancelledFrom` → `draft`
   恢复保留 `goal/title/requirement/priority/workspaceId/workspaceIds/dependsOn/unlock/round/acceptance/acceptanceHistory/assignments/primarySessionId` 等原字段；只清 `cancelledFrom`、`pendingInstruction`、`dependencyNotifiedAt`（以及取消时已清的 `block`/`reportPending`）。
5. **权限与幂等**：仅 `archived`/`cancelled` 可恢复；`draft/proposed/queued/running/blocked/review/done` 调用返回 `409 conflict`。成功恢复后再次 restore（任务已是活跃态）同样 409，不写盘、不追加 timeline；同 `requestId` 由既有 HTTP 幂等缓存回放。已归档任务仍可按 `archivedFrom` 恢复（保留现有能力，`archivedFrom='cancelled'` 仍回 draft）。
6. **下游重算（不改依赖数据语义）**：`edgeSatisfied` 仍只在**当前**上游状态为 `cancelled`/`archived` 时把边视为满足。恢复为活跃态后该判定自然变回未满足，`ready=false`、`gatingWaitingFor` 含该上游、看板显示等待。恢复后调用依赖通知器的 `afterUpstreamReopened`：清所有未终结下游的 `dependencyNotifiedAt`（防止再次就绪后不再提醒），对已开工下游（queued/running/blocked/review）补投 `[task-upstream-reopened]`；再调 `afterTasksChanged` 让恢复任务自身（及其仍 ready 的后继）重新评估。`dependsOn`/`unlock` 不改写，下游任务状态不被 Host 自动改动；派发确认路径仍重读 `gatingMet`，未满足时返回 `dependency_unmet` 且不生成确认卡。
7. **UI**：回收站卡片对 `archived` 与 `cancelled` 显示「恢复」按钮；第一次点击展开二次确认（`board.trash.restoreConfirm` + 确认/取消），第二次点击才调用 Host。恢复成功后卡片回活跃列表对应列、计数立即更新（Client 本地乐观修正 + Host `task.updated`/`tasks.changed` SSE 权威覆盖），回收站列表重新拉取。

## 2. 契约/工具影响

- `task-state-machine-final.md` §3/§5.7/§6.4/§8.1/§10.1/§12 同步更新。
- `commander_task_update` schema 与 action 枚举不变（`recover` 仍仅 `blocked`）；无工具新增/删除。
- `GET /commander/state` / 回收站列表字段不变；任务记录新增可选 `cancelledFrom`（旧记录兼容，零迁移）。SQLite 归入 `extra_json`，无需列迁移。

## 3. 测试

- unit：`state-machine.test.ts`（迁移边/actor/目标守卫/字段保留与清理）、`dependencies.test.ts`（恢复后门控重新未满足）、`notifications.test.ts`（清下游 notifiedAt 与已开工下游通知）、`task-cancel-sessions.test.ts`（cancel 写 `cancelledFrom`）。
- integration：`m2-board.test.ts`（误取消→恢复原状态/字段完整/活跃列表与计数/重复与非 cancelled 409/运行中与受阻回 draft/历史取消回 draft）、`task-dependencies.test.ts`（取消视为满足→恢复回等待→派发 `dependency_unmet`）。
- client：`board.test.ts`（`canRestoreTask` 仅 archived/cancelled）、`restore-task.test.ts`（store 乐观恢复卡片与计数、失败不污染状态）、harness `interact.mjs`（回收站 archived/cancelled 恢复按钮与二次确认）。
