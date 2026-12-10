# 人操作任务状态变更静默注入 · 实现与验收

日期：**2026-12-11（Asia/Shanghai）**
任务：`task_mxhrntwa53d693`
基线：`efefedf`（v0.3.27）
契约：`docs/architecture/task-status-notice-contract-patch.md`

结论：**已实现并通过自动化与真实 Host e2e。** 人验收/归档/取消非运行任务后不触发回复，下一轮首个模型请求前合并成一条 `[task-status]` 上下文；取消 running 任务立即触发一轮；同一变更不重复。

---

## 1. 方案摘要

| 问题 | 结论 |
|---|---|
| 变更从哪里拿 | 人专用路由成功后**显式上报**：`performAccept`、`archiveTask`、`cancelTask`。不按快照做差，避免混入机器迁移。 |
| 「下一轮」边界 | 指挥官会话 `agent/pre-step` 且 **`step === 1`**（下一轮第一个模型请求）。变更在本轮开始后发生时，留到下一次 turn。 |
| 空闲堆积 | pending 在 Host 内存（有界 100 任务），不设定时器、不投递、不唤醒；没人说话就一直保留。 |
| 去重依据 | `taskId + to + at`；pending 按 taskId 合并，保留最早 from、最终 to、最新 at；注入后清空并记 reported（有界 2048）。 |
| 注入格式 | 仅 `taskId: from → to`；静默版明确「背景同步；不要因此额外行动」；不展开 title/goal/acceptance。 |
| 运行中取消 | `running → cancelled` 立即走既有 `deliverContextMessage`（followup）触发一轮；同一变更从 pending 取出，下一轮不重复。 |
| 与既有注入 | `[board-edit]` 只同步元数据；`[task-continue]` 是派发指令；`[task-status]` 是状态事实。同一轮可共存，不互相覆盖。 |

---

## 2. 改动文件

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/host/tasks/status-notices.ts` | 新增：pending/reported、合并去重、注入前按任务当前状态校正、`agent/pre-step` 监听、running 取消立即 followup、文案构造。 |
| `packages/dsh-commander/src/host/board/service.ts` | `onStatusChange`；archive/cancel 成功后上报（duplicate/changed=false 不上报）。 |
| `packages/dsh-commander/src/host/tasks/actions.ts` | `onStatusChange`；`performAccept` 成功后上报。 |
| `packages/dsh-commander/src/host/index.ts` | 创建 `statusNotices`、注册 `agent/pre-step`、注入 board/taskActions。 |
| `packages/dsh-commander/tests/unit/status-notices.test.ts` | 新增 16 个单测：合并、最终态、去重、step 边界、立即触发/失败回退、非指挥官过滤、restore 校正、绕圈丢弃。 |
| `packages/dsh-commander/tests/integration/task-status-notices.test.ts` | 新增 5 个集成测试：accept/archive/非运行 cancel 静默合并、同任务最终态、running cancel 立即触发、与 `[task-continue]` 同轮共存、非 running cancel 静默。 |
| `packages/dsh-commander/tests/integration/rotation-redirect.test.ts` | 适配：Host 现在有第二个 `agent/pre-step` 监听（rotation 是后注册的那个）。 |
| `packages/dsh-commander/tests/e2e/m23-e2e.mjs` | 新增真实 Host 检查：取消 review 任务后不立即开启回合；下一条面板消息的 turn 出现 `[task-status] ... review → cancelled`。 |

**未改**：看板人工操作入口、任务数据结构/存储表、状态机迁移图、既有注入通道。

---

## 3. 测试结果（最终构建）

| 项目 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | **PASS** |
| `pnpm --filter dsh-commander test` | **1019/1019 PASS，0 FAIL** |
| `pnpm --filter dsh-commander build` | **PASS** |
| `node packages/dsh-commander/tests/e2e/m23-e2e.mjs` | **32/32 PASS，0 FAIL，2 INFO**（新增 2 条本功能检查） |
| `node packages/dsh-commander/tests/e2e/r6-e2e.mjs` | **25/25 PASS，0 FAIL**（两个 `agent/pre-step` 监听共存） |

真实 Host 证据：

- `tests/artifacts/m2/e2e/25-task-status-injection.json`：`seq=176` 的 `user/message`，`source.kind='commander-task-status'`，正文：

```text
<system-reminder>
[task-status] 看板人工状态变更（背景同步；不要因此额外行动，按当前请求继续）
- task_mxhuc7r70413e9: review → cancelled
---
count=1
</system-reminder>
```

- `tests/artifacts/m2/e2e/24-cancel-nonrunning.json`：取消请求 200，任务 `cancelled`，但取消后 `commanderBusy=false`（没有立即开启回合）。

---

## 4. 人工验证步骤（重启后）

> Host 改动 + 新增 `lib/host/tasks/status-notices.js`：**必须重装包 + 重启 DSH**。本仓库约定不自动重启，由用户决定时机。

1. **验收（静默）**
   - 看板把一张 `待验收` 任务点「验收」。
   - 预期：看板立刻变 `已验收`；指挥官**没有**新回复。
   - 再在指挥官面板发一句话（或等任意 context 注入触发下一轮）。
   - 预期：下一轮上下文出现一张 `[task-status]` 卡，含 `task_xxx: review → done`；该轮不因这张卡额外多回复一次。
2. **归档（静默）**
   - 把一张 `review/done/cancelled` 任务归档。
   - 预期：不立即回复；下一轮 `[task-status]` 含 `task_xxx: <from> → archived`。
3. **取消非运行任务（静默）**
   - 取消 `draft/proposed/queued/blocked/review` 任务。
   - 预期：不立即回复；下一轮 `[task-status]` 含 `task_xxx: <from> → cancelled`。
4. **取消运行中任务（立即）**
   - 在任务 `running` 时点「取消」。
   - 预期：指挥官**当轮**被触发（一条 followup），上下文含 `[task-status] ... task_xxx: running → cancelled`；工作会话已停止；下一轮不再重复这条。
5. **合并 + 去重**
   - 在下一轮前连续验收 A、归档 B、取消 C（或同一任务先验收再归档）。
   - 预期：下一轮只有**一张** `[task-status]` 卡；同一任务只出现最终态（如 `review → archived`）；之后轮次不再出现。
6. **对照既有注入**
   - 同时触发 `[board-edit]` 或 `[task-continue]`：两张卡允许同轮出现，正文不重复、不互相覆盖。

---

## 5. 已知限制 / 边界

- pending 只在 Host 进程内存：**重启会丢未注入的静默变更**。本轮不新增存储表、不写任务数据（按任务边界要求）。
- 只上报人对 `accept/archive/cancel` 的操作；指挥官通过工具 `cancel` 的任务已经知道自己做了，不重复上报。
- 若 pending 期间任务被 `restore/rework/pause` 等未跟踪动作改变：注入前读当前状态校正——终结态改为当前终态；绕一圈回到起点则丢弃；被恢复为非终态则丢弃。不会报出与现状不符的旧终态。
- accept/archive 若同时触发既有的依赖提醒（`[task-unblocked]` / `[task-handoff]`），那一轮本来就会回复；`[task-status]` 只是同轮背景信息，不是额外触发。
- 取消 running 任务时若同时有依赖提醒，可能出现两条 followup（本功能一条 + 既有依赖通知一条）；本轮未合并这两条，保持既有依赖通道语义。
