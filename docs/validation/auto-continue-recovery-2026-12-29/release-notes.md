# dsh-commander v0.5.37 — 自动继续冲突治理（方案 B）

按用户决策实施自动继续 vs commander 重复派发冲突治理（A 止血 + B 恢复态等）。

## 修复

- 新增 `running` 子态 **`awaitingAutoContinue`（恢复中）**：`error` / `max-tokens` / `no-visible-output` / 只有推理无可见文本的 `completed` 不再自动 `running→review`，也不注入 `[session-reply] 本轮无文本回复` 触发指挥官续派；等 auto-continue 同轮续跑（`agent/inbox/spliced` 来源 `plugin:dsh-client-auto-continue` 认领），成功后 `completed` 才 review；round 不变。
- **派发前权威门禁**：attach 目标 `agent.status==='running'` → `session_busy`；`agent.inbox.nextTurn/nextStep` 非空 → `session_queued`。不再只信 `task.status`。
- **queued→running 归属**：只认本轮 dispatch prompt（`user/message` source.rpcId == `DispatchRecord.requestId`）；auto-continue 的 turn / 迟到 turn 不再把 task 误翻成 running。
- **watchdog**：恢复中 120s 无接管 → `review(reportPending)` + `[task-auto-continue-exhausted]` 通知（背景同步、先问用户、**不自动重派**）；agent 仍在 running / inbox 非空时重排；`session-reconcile` 跳过恢复中任务。
- **单飞 owner**：同一 task/round 的并发确认/派发只有一进 `finishDispatch`，败者 `dispatch_in_flight`；累计 `requestId` 幂等不变。
- **确认卡失效**：进入恢复中 / 观察到 auto-continue inbox source 时 `dispatchService.invalidateTask(taskId)`，旧确认被清并广播。
- **UX**：看板 running 卡新「恢复中」徽标（中英）；`TaskView`/detail 新增 `awaitingAutoContinue`。九状态/五列/人验收权限不变。
- 提示词 4b-1：恢复中不重派；收到 `[task-auto-continue-exhausted]` 先问用户。

## 验证

- typecheck PASS；全量 **1398/1398**（+20）；build / verify-bundle PASS（client 1,319,443 B / window 1,199,080 B）；client harness **38 脚本 / 1454 checks / 0 FAIL**；e2e m1 **56/56**、m23 **32/32**、session-stopped **32/32**。
- 详细：`docs/validation/auto-continue-recovery-2026-12-29/REPORT.md`。

## 部署

Host + Client 均改，并新增 host 文件 → 安装后用**完全退出并重开 DSH** 生效（不自动重启）。安装的是 Release 预构建 tarball。
