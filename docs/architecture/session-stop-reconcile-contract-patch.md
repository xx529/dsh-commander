# 会话停止/消失后的任务状态对账 · 合同补丁 · 2026-12-11

- 状态：已定稿（本轮实现依据；由用户拍板选择 review + reportPending）
- 触发：用户报告「手动停止会话后，会话已停、任务板仍显示 running」
- 范围：`dsh-commander` Host 的状态机兜底、`commander_task_update(action=recover)` 守卫
- 上游：`auto-review-contract-patch.md`（running→review + `reportPending`）、`task-state-machine-final.md` §3/§3.1
- 不改：九状态枚举、五列泳道、`done` 只能人 accept、report 仍要求 ≥1 验收项、
  `commander_task_report` 的绑定/seq 窗口/材料规则

## 1. 问题与证据

2026-12-11 的真实链路：

1. 10:44:43 用户在看板点「暂停会话」：`stopTaskSessions` 成功停止工作会话，
   `performBlock` 写 `running→blocked`（`task_mxhdt9lw76d530` 时间线可证）。**暂停入口本身没有坏。**
2. 11:12:38 指挥官对这张 **会话已停止、当前没有打开回合** 的卡执行 `recoverTo=running`。
   旧实现只检查 `primarySessionId` 是否存在，于是卡被写成 `running`，但会话实际 idle/未在跑。
3. 随后 `commander_task_dispatch` 只接受 `draft/proposed/review`，对 `running` 返回
   `task_state — task status 'running' is not dispatchable`。形成「既不能跑、也不能续派」的死角。
4. 另外，原 `workStatusTracker.backfill()` 只修 `queued → running`；会话消失且 `turn/end` 未送达时，
   没有任何路径把 `running` 收敛到终态或受阻。`task-runtime` 虽能显示 `sessionLive=false`，但不写任务状态。

结论：断链不在「看板暂停」的停止回调，而在 **running 可以脱离活跃回合存在**，以及
**没有 turn/end 时的对账兜底**。

## 2. 守卫：recoverTo=running 必须有在跑的回合

`commander_task_update(action=recover, recoverTo=running)` 新增前置检查，**只作用于人工受阻**：

- `task.block.code` 为 `manual` 或缺省（看板暂停 / 人工 block）时：宿主暴露 `agents` 服务则读取
  `agents.get(primarySessionId).status`；只有 `status === 'running'` 才允许恢复，`idle` / agent 不存在 →
  `precondition`，**不写状态**；
- 机器 block（`report_blocked` / spawn 失败等）保留原「只改状态、不唤醒」语义，供下游
  already-started 场景恢复；不在本守卫范围；
- 宿主没有 `agents` 服务（旧宿主/测试夹具）时 fail-open，保持旧行为，并在错误信息中给出可行路径；
- 错误信息提示 `recoverTo=review`（需验收项）/`recoverTo=proposed`（仅第 1 轮）/取消后重新派发。

这是对 `running` 定义（「工作会话已开始回合」）的守卫，不新增状态，也不改变正常回合路径。

## 3. 兜底：running + 会话已不再执行回合 → review + reportPending

新增 `src/host/tasks/session-reconcile.ts`。对 `status === 'running'` 且有 `primarySessionId` 的任务：

| 条件 | 判定 |
|---|---|
| 会话不 live | 视为已停止，补对账 |
| 会话 live、Agent 明确 `idle`、当前轮最后一个 turn 已结束 | 视为已停止，补对账 |
| 会话 live、Agent `running` | 跳过（还在跑） |
| 会话 live、Agent `idle`、但当前轮仍有未结束 turn | 跳过（可能是 turn/end 落库瞬间） |
| 会话 live、事件读不到/无法确认 | 跳过（保守，不误判） |
| 距 `statusEnteredAt` 不足 15s | 跳过（避开 turn/start|turn/end 竞态） |
| `queued` | 不在本兜底范围（没有 turn 可补 review；看板暂停仍是 `queued→blocked`） |

补迁移与 `turn/end` 完全一致：

- `running → review`，actor=`host_turn`，时间线「工作会话已停止（未收到回合结束事件），自动进入待验收（待报告）」；
- 写 `reportPending: {since, sessionId}`（看板「待报」）；会话 link 收敛到 `idle`；
- 广播整行 `task.updated` + `tasks.changed`（走 `transitionTask` 的 `onTaskChanged`）。

触发时机：

1. `session/disposed` / `agent/disposed` 事件后延迟 2s（让正常 turn/end 先落库），只处理绑定该会话的 running 卡；
2. 宿主启动后 10s 对账一次（覆盖 turn/end 未送达的崩溃/重启遗留）；
3. 每 30 分钟低频兜底一次（高频对账会误伤机器 block 后 `recoverTo=running` 的既有「只改状态」语义）；定时器全部 `unref`，插件卸载/测试进程可 dispose。

不做：不自动 cancelled（不自动通知下游依赖失效）、不自动 blocked（blocked 当前不能直接续派）。
原「不向指挥官自动注入消息」已由 `session-stopped-injection-contract-patch.md`（2026-12-11）修订：
对账补 review 成功后投一条 `[task-session-stopped]` 背景同步通知，明确不是新指令。
`review + reportPending` 的可行动路径仍是指挥官 report、人 accept、或看板 continue/cancel。

## 4. 依赖与下游提示

- 兜底到 `review` **不会**解锁下游：`review` 不是终态，report/accept 才产生交接材料；
  下游的等待/`[task-unblocked]`/`[task-handoff]` 行为不变。
- 原有 `cancel` 仍调用 `afterDependencyInvalidated`；`block` 仍不自动改依赖任务状态。
- 人若在「待报」状态直接验收，沿用 `auto-review-contract-patch.md` §5 的「报告未整理即验收」路径。

## 5. 测试

`tests/unit/session-reconcile.test.ts`：

- dead session → review + reportPending + link idle + 时间线；
- live running / live idle + open turn → 不误推进；
- live idle + closed turn → 补 review（recover 死角）；
- live 但事件读不到 → 跳过；
- 宽限窗口内 → 跳过；
- `queued` → 不动；
- 批量对账只推进停止的卡；
- `session/disposed` 事件触发。

`tests/unit/recover-running-guard.test.ts`：

- 人工 block + Agent `idle` / 会话不存在 → `precondition`，状态与版本不变；
- 人工 block + Agent `running` → 允许；
- 机器 block（`report_blocked`）+ Agent `idle` → 仍允许（保留只改状态语义）；
- 没有 `agents` 服务 → fail-open。

回归：`tests/integration/m2-board.test.ts` 的 pause 两条、`tests/unit/auto-review.test.ts` 的 turn/end→review、
`tests/unit/task-cancel-sessions.test.ts` 的 cancel 路径保持原结论。
