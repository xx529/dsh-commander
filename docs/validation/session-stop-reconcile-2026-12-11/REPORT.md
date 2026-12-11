# 手动停止会话后任务板仍 running · 修复与验收 · 2026-12-11

- 任务：`task_mxif7e402f2cff`（第 1 轮）
- 范围：`packages/dsh-commander` Host（状态机兜底 + recover 守卫）；未改 Client / 看板布局 / 任务数据
- 用户拍板：running 任务的工作会话已停止/消失且没有 `turn/end` 时，落到 **review + reportPending（待验收 + 待报）**

## 1. 结论（Fact）

**看板「暂停会话」本身没有坏。** 2026-12-11 的 `task_mxhdt9lw76d530` 时间线：

- `10:44:43` `block user`：「用户暂停任务：用户暂停（看板）；已停止 1 个关联会话」→ 任务确实写成了 `blocked`；
- 同一会话 `session-b3c9378f-f93b-4afa-86ef-71d1f410657a` 的事件日志：turn 2 `10:44:10` 开始，`10:44:43` `turn/end {kind:'aborted',reason:{kind:'user'}}`；
- `11:12:38` 指挥官对这张卡执行 `recoverTo=running`；**11:12:38 时会话没有打开的回合**（turn 3 到 `11:13:39` 才开始）；
- `11:12:45` `commander_task_dispatch` 返回 `task_state — task status 'running' is not dispatchable`；
- `11:13:02` 指挥官再次 `block`，`11:14:30` 用户 `cancel`。

断链有两处：

1. **recoverTo=running 只查 `primarySessionId` 存在，不查会话是否真的在跑回合**。
   `src/host/tools/index.ts` 的 recover 分支（约 1041 行）→ `transitionTask(blocked→running)`；
   `src/host/tasks/state-machine.ts#checkTransition` 只要求 `hasPrimarySession`。
   于是卡进入 `running`，但会话 idle/已停；`src/host/dispatch/service.ts`（约 661/1026 行）又拒绝
   `running` 派发，形成「既不能跑、也不能续派」的死角。
2. **没有 turn/end 时的兜底**：`src/host/trigger/status.ts` 只处理 `turn/start|turn/end`；
   `workStatusTracker.backfill()` 只修 `queued → running`。会话消失（宿主重启/崩溃/归档）且
   turn/end 未送达时，没有任何路径把 `running` 收敛。`src/host/query/task-runtime.ts#ensure()`
   虽然能算出 `sessionLive=false`，但只用于展示，不写任务状态。

## 2. 修复（Fact）

### 2.1 recover 守卫（只作用于人工受阻）

`src/host/tools/index.ts`：

- 新增 `liveAgentStatusOf(ctx, sessionId)`：读 `ctx.agents.get(sessionId).status`；
- `recoverTo=running` 且 `block.code` 为 `manual`/缺省时：
  - Agent `status !== 'running'`（idle / 不存在）→ `precondition`，不写状态；
  - Agent `running` → 允许（`keepSession=true` 的人工受阻仍可恢复）；
  - 宿主没有 `agents` 服务 → fail-open（旧宿主/测试夹具）；
- 机器 block（`report_blocked` 等）保留原「只改状态、不唤醒」语义，避免破坏
  `handoff-e2e` 的「下游 already-started」路径。

### 2.2 会话停止/消失对账（review + reportPending）

新增 `src/host/tasks/session-reconcile.ts`：

| 情况 | 行为 |
|---|---|
| `running` + 会话不 live | 补 `running→review` + `reportPending` + link idle |
| `running` + 会话 live、Agent idle、本轮 turn 已结束 | 同上（覆盖 recover 死角） |
| 会话 live、Agent `running` | 跳过 |
| 会话 live、Agent idle、本轮 turn 未结束 | 跳过（可能是 turn/end 落库瞬间） |
| 会话 live、事件读不到 | 跳过（保守） |
| 距 `statusEnteredAt` 不足 15s | 跳过（竞态窗口） |
| `queued` | 不处理（没有 turn 可补 review；看板暂停仍走 `queued→blocked`） |

- 目标态与 `turn/end` 完全一致：`host_turn` actor、`review`、`reportPending:{since,sessionId}`、
  时间线「工作会话已停止（未收到回合结束事件），自动进入待验收（待报告）」；
- 触发：`session/disposed` / `agent/disposed` 后 2s、宿主启动后 10s、30 分钟低频兜底；
  定时器全部 `unref`，可 dispose；测试进程关闭启动/周期定时器，只保留 disposed（事件延迟 0）。
- 不自动 cancelled（不自动通知下游依赖失效）、不自动 blocked、不自动注入指挥官消息。

契约：`docs/architecture/session-stop-reconcile-contract-patch.md`；
并更新 `auto-review-contract-patch.md` §5 的原「turn/end 未发出→保持 running」结论。

## 3. 验证（Fact）

| 项 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `pnpm --filter dsh-commander typecheck` | PASS |
| 全量单测/集成 | `pnpm --filter dsh-commander test` | **1070/1070 PASS** |
| 构建 | `pnpm --filter dsh-commander build` | PASS（host + client + window） |
| M2/M3 e2e | `node packages/dsh-commander/tests/e2e/m23-e2e.mjs` | **32/32 PASS**（含 turn/end→review、pause、cancel、accept） |
| 依赖/恢复 e2e | `node packages/dsh-commander/tests/e2e/handoff-e2e.mjs` | **48/48 PASS**（含机器 block recover→running、恢复只改状态、依赖提醒） |

新增测试：

- `tests/unit/session-reconcile.test.ts` 8 条：dead session、live running、live idle+closed、live idle+open、
  事件读不到、15s 宽限、queued 不动、disposed 事件触发；
- `tests/unit/recover-running-guard.test.ts` 5 条：人工 block + idle/会话不存在拒绝、running 允许、
  机器 block + idle 仍允许、无 agents 服务 fail-open；
- `tests/integration/m2-board.test.ts` 1 条：Host 装配层 `session/disposed` → 看板快照 review + 待报 + link idle。

## 4. 逐条验收

1. `session/disposed`（会话停止/归档）→ 卡从 running 移到 review + 待报，link idle，`GET /commander/state` 同步；
2. 会话仍在跑（Agent running）→ 卡保持 running，不误判；
3. live 但 idle 且 turn 已结束（recover 死角）→ 补 review；
4. live 但事件读不到 → 保守跳过，不误判；
5. 刚进入 running 的 15s 内 → 不对账；
6. `queued` → 不误改（仍由 pause→blocked 或 dispatch/turn 处理）；
7. 人工受阻 `recoverTo=running` + 会话 idle/不存在 → `precondition`，状态/版本不变；
8. 人工受阻 + Agent running → 允许恢复；
9. 机器 block + idle → 仍允许 `recoverTo=running`（只改状态，e2e 回归）；
10. 正常 `turn/end` → review + 待报（m23 e2e）；
11. 看板 pause → blocked + 停会话（m2 集成）；
12. cancel → cancelled + 通知下游（既有单测/集成）；
13. 对账到 review **不解锁下游**；下游等待/`[task-unblocked]`/`[task-handoff]` 语义不变（handoff 48/48）。

## 5. 残余风险 / 未做

- `queued` 会话在 turn/start 前消失：本轮不兜底（没有 turn 可补 review）。仍可用看板暂停→blocked 或取消。
- 机器 block 的 `recoverTo=running` 仍可造出「running 但会话 idle」的卡（保留 e2e 语义）；
  若运行时没有 disposed 事件，最迟要等宿主重启/30 分钟兜底才会转 review。
- 对账到 review 不自动唤醒指挥官；看板显示「待报」，指挥官下一轮需 `commander_task_report`
  或人直接验收/取消。没有 `[session-reply]` 是预期的（会话没有回复）。
- 本轮**未安装、未重启** live；Desktop 仍是 v0.3.29。改动需与其他三个并行任务一起发版/安装后，
  由用户手动重启生效。
- 工作区有其它并行任务的未提交改动（`injection-titles` 等）；本任务新增/修改的文件见 §2 与测试列表，
  未提交、未回滚他人改动。
