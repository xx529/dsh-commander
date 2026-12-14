# 看板人工状态变更静默注入契约补丁

> 版本：v1.0　日期：**2026-12-11（Asia/Shanghai）**　状态：**已实现，自动化通过（待人工验收）**
> 任务：`task_mxhrntwa53d693`（dsh-commander 工作区）
> 边界：**不改看板人工操作入口**、**不动任务数据**、不改状态机迁移图。

---

## 0. 一页摘要

| # | 主题 | 唯一口径 |
|---|---|---|
| 1 | 变更来源 | 人专用路由成功后**显式上报**：`accept`（review→done）、`archive`（review/done/cancelled→archived）、`cancel`（非终态→cancelled）、`pause`（running/queued→blocked manual，`cause='pause'`）。不按快照做差，避免把机器迁移（running→review、queued→running 等）误报成人操作。 |
| 2 | 静默边界 | 非运行任务取消、验收、归档只进 Host 内存 pending，**不唤醒、不 followup**。在指挥官会话的下一个 `agent/pre-step`（下一轮首个模型请求之前）合并成**一条** `[task-status]` 上下文消息，随该 step 落 `user/message`（`source.kind='commander-task-status'`）。 |
| 3 | 立即触发 | 取消 `running` 任务成功后，立即走既有 `deliverer.deliverContextMessage`（`agent.followup`）触发一轮；同一变更从 pending 中取出，下一轮不重复。 |
| 4 | 合并 | 同一任务多条变更按 taskId 合并：保留最早 `from`、最终 `to`、最新 `at`；跨任务按 `at` 升序输出。 |
| 5 | 去重 | 去重键 = `taskId + to + at`（用户口径 `taskId + 变更时间戳`；加 `to` 是为了同一毫秒内先 done 后 archived 时仍保留最终态）。pending 内相同键不再合并；已注入键进入有界 reported 集合，后续轮次不再出现。注入前用任务当前状态校正 pending：restore/pause/rework 等未跟踪迁移不会报出与现状不符的旧终态。 |
| 6 | 注入格式 | 一般变更只带 `taskId: from → to`；人暂停（`cause='pause'`）额外写清「标题 + 第 N 轮 + 用户从看板暂停 + 当前状态=受阻 + 可恢复运行」，单条暂停的预览标题为 `任务暂停 · <标题> · 第 N 轮`。不要求模型立即行动。 |
| 7 | 与既有注入 | `[board-edit]` 只同步 priority/title/requirement；`[task-continue]` 是人工继续派发指令；依赖通知是可行动提醒。三者与 `[task-status]` 互不替代、不重复。 |
| 8 | 空闲堆积 | pending 无限期保留（进程内、有界 100 个任务），不设定时器、不投递、不唤醒；没人说话就一直堆着。插件重启会丢未注入 pending（已知限制，不落任务数据）。 |
| 9 | 轮换/重绑 | `commanderSessionId()` 动态读取；pending 跟随当前任，在新会话下一次 `pre-step` 注入。 |

---

## 1. 变更从哪里拿

候选方案对比：

| 方案 | 结论 | 原因 |
|---|---|---|
| 任务状态事件（订阅 store/`onTaskChanged`） | ❌ 不单独采用 | `onTaskChanged` 收到的是新任务行，没有 before/actor；按终态过滤会把 commander 工具取消、机器自动进 review 等一并报给人操作。 |
| 轮次开始时与快照做差 | ❌ 不采用 | 首次基线难界定；重启后基线丢失；会把 turn/start 的 queued→running、host_turn 的 running→review 等机器迁移混进来。 |
| 看板/人工路由显式上报 | ✅ 采用 | `accept`、`archive`、`cancel` 本来就是人专用路由，actor 与 from/to 在调用点都是确定的；不读任务额外数据、不改任务记录。 |

接线点：

- `src/host/tasks/actions.ts#performAccept`：`review → done`，成功且 `changed` 时上报。
- `src/host/board/service.ts#archiveTask`：`source → archived`，成功且 `changed` 时上报。
- `src/host/board/service.ts#cancelTask`：`task.status → cancelled`，成功且 `changed` 时上报。`from === 'running'` 走立即触发，其余走静默 pending。
- `src/host/board/service.ts#pauseTask`：`running/queued → blocked` 成功后上报（`cause='pause'`, `round`），走静默 pending；已是 blocked 的「只补停会话」不上报。

上报对象：

```ts
interface TaskStatusChange {
  taskId: string
  from: TaskStatus
  to: TaskStatus
  at: number          // 取 transition 后的 task.updatedAt（与 timeline 同一次写入）
  cause?: 'pause'     // 人暂停：差异化文案 + 单条时用「任务暂停」标题
  round?: number      // 任务当前轮次（暂停文案用；缺省第 1 轮）
  title?: string      // 暂停文案/标题用；投递时固化
}
```

重复请求（accept 已 done / archive 已 archived / cancel 已 cancelled）返回 `duplicate: true`、`changed: false`，**不上报**。

---

## 2. 「下一轮对话」的边界

采用 DSH 既有的 **`agent/pre-step` waterflow**：

1. 该事件在每次模型请求前触发，payload 带 `agent`（可判定是否当前指挥官会话）、`messages`（已 claim 的 inbox 批次）、`step`。
2. 只在 **`step === 1`（下一轮的第一个模型请求）** 注入：本轮已经开始后发生的变更留到下一次对话，避免把「下一轮」的语义漂移成「当前 turn 的下一个 step」。
3. 先 `await next()`，让 claimed 批次与其它 pre-step 插件定型；若还有 pending，构造一条 `buildContextMessage(...)`，插在 claimed 批次之后、runtime context 之前。
4. 返回的 `decision.messages` 会被 agent loop 逐条落成 durable `user/message`，因此下一轮的会话日志与模型请求都能看到；它**不是** `followup`，不会唤醒驱动器。
5. 注入成功后清空对应 pending 并写 reported；同一轮后续 step / 下一轮不会重复。

不选 `turn/start`：`session.append` 在事件派发期间禁止重入（`Session.append` → "cannot reenter"），此时 `agent.inject()` 会抛错；延到 microtask 又已错过首个 `preStep` 的 claim（可能整轮看不到）。

不选「变更时立刻 `agent.inject`」：指挥官忙时 `inject` 落在当前 turn 的下一个 step，不是下一轮；且多条变更需要额外操作 inbox 才能合并。

边界细节：

- `step === 1 && decision.messages.length === 0`（无消息的空回合）时 **保留 pending**，等下一个真正进入的 turn。
- `decision.kind === 'reject'` 时保留 pending。
- 非指挥官 agent（工作会话）直接放行，不注入。
- commander 未绑定时保留 pending，绑定后下一轮再注入。
- 轮换后 `commanderSessionId()` 变化，pending 跟到新会话。

空闲堆积：

- pending 只存在 Host 内存（`Map<taskId, PendingEntry>`），**不设定时器、不投递、不唤醒**；没人说话就一直保留。
- 有界 100 个任务，超出按 `at` 丢最旧并 warn；正常看板规模不会触发。
- 进程重启会丢未注入 pending；本轮不新增存储表、不写任务数据，作为已知限制记录。

---

## 3. 去重与合并

- 去重键：`key = taskId + '\0' + to + '\0' + at`。
- pending 按 `taskId` 合并：
  - `from` 保留最早一次变更的 from；
  - `to` 取最后一次变更的 to；
  - `at` 取最后一次变更的 at；
  - `keys` 累积每次变更的去重键。
- 上报前：若 key 已在 reported，或 pending 已有同 key，直接忽略。
- 上报成功后：该 entry 的所有 keys 进入 reported（有界 2048，FIFO 淘汰）；entry 从 pending 删除。
- 同一任务离开又回到同一最终状态：如果 `at` 不同，视为新变更；如果 at 相同（重复请求），被 key 去重。
- 运行中任务取消的立即投递失败：把 entry 放回 pending，下一轮按静默列表补一次，不重试风暴。
- 注入前校正（读任务当前 status，不改任务数据）：
  - 当前等于 pending.to → 正常报；
  - 当前等于 pending.from（绕一圈回到起点，如 `done→archived→restore done`）→ 丢弃，无净变化不报；
  - 当前是 `done`/`cancelled`/`archived` 但与 from/to 都不同（例如先归档又 restore 到 done）→ 把 `to` 校正为当前终态，`from` 保留，报最终态；
  - 当前是非终态（任务被 restore/rework 回 draft/queued/running）→ 丢弃 pending，不报已被后续动作抵消的操作；
  - 任务已不存在 → 丢弃。

---

## 4. 注入格式

静默（非运行取消 / 验收 / 归档）：

```text
[task-status] 看板人工状态变更（背景同步，不是新指令；不要因此额外行动，按当前请求继续）
- task_mx...: review → done
- task_my...: queued → cancelled
---
count=2

人暂停（单条时 source.previewTitle = `任务暂停 · <任务标题> · 第 N 轮`）：

[task-status] 看板人工状态变更（背景同步，不是新指令；不要因此额外行动，按当前请求继续）
- 「导入修复」taskId=task_mx... 第 2 轮：用户从看板暂停（运行中→受阻）；当前状态=受阻，可恢复运行。Host 不会自动恢复或续派。
---
count=1
```

立即（取消 running 任务）：

```text
[task-status] 人从看板取消了正在运行的任务；以下状态变更仅作同步，不要重新派发已取消的任务
- task_mz...: running → cancelled
---
count=1
```

共同约束：

- 只有 `taskId: from → to`，不展开 title/goal/acceptance/timeline。
- 不写「请立即处理」「请派发」；静默版明确「不要因此额外行动」。
- `source.kind='commander-task-status'`，`form='notice'`，`summary` 供上下文卡折叠行使用。
- 外层仍由 `buildContextMessage` 包 `<system-reminder>`，与现有注入一致。

---

## 5. 与现有注入的关系

| 既有注入 | 语义 | 与 `[task-status]` 的关系 |
|---|---|---|
| `[board-edit]` | 人改 priority/title/requirement，30s 合并后 followup | 字段不同，不重叠；同一轮可同时出现，互不改写。 |
| `[task-continue]` | 人要求继续派发/返工，followup 触发确认 | 不改状态（仍 review）；`[task-status]` 只报状态事实，不要求派发。 |
| `[task-unblocked]` / `[task-handoff]` / `[task-dependency-blocked]` | 依赖/交接的可行动提醒 | 可能因 accept/archive 同时产生；`[task-status]` 是背景事实，不替代、不重复其正文。 |
| `[session-reply]` | 工作会话最后回复 | 互补：一个带回复正文，一个带人对任务的动作。 |
| `[dispatch-confirm]` | 派发确认动作 | 无关，不改其通道。 |

实现上不新增投递通道：静默走 `agent/pre-step`，立即走既有 `deliverContextMessage` → `agent.followup`。

---

## 6. 触发矩阵

| 人操作 | 操作前状态 | 立即触发 | 下一轮静默列表 |
|---|---|---|---|
| accept | review | 否 | `review → done` |
| archive | review / done / cancelled | 否 | `<from> → archived` |
| cancel | **running** | **是** | 不重复（已从 pending 取出） |
| cancel | draft / proposed / queued / blocked / review | 否 | `<from> → cancelled` |

> 依赖通知可能因 accept/archive 另触发一轮，这是既有行为；`[task-status]` 不额外触发。

---

## 7. 实现落点

| 文件 | 改动 |
|---|---|
| `src/host/tasks/status-notices.ts` | 新增：pending/reported、合并与去重、`agent/pre-step` 监听、立即 followup、文本构造。 |
| `src/host/board/service.ts` | `BoardServiceDeps.onStatusChange`；archive/cancel 成功后上报。 |
| `src/host/tasks/actions.ts` | `TaskActionDeps.onStatusChange`；`performAccept` 成功后上报。 |
| `src/host/index.ts` | 创建 `statusNotices`、`ctx.effect(attach)`，注入 board/taskActions。 |
| `tests/unit/status-notices.test.ts` | 合并、去重、格式、空回合、非指挥官过滤、立即触发、restore 校正。 |
| `tests/integration/task-status-notices.test.ts` | 走真实路由的 accept/archive/cancel；两条触发路径；下一轮不重复；与 `[task-continue]` 同轮共存。 |
| `tests/e2e/m23-e2e.mjs` | 真实 Host 检查：取消 review 任务后不立即开启回合；下一条面板消息的 turn 出现 `[task-status]`。 |

---

## 8. 验收标准

1. 人验收/归档/取消非运行任务后：无 `followup`、无 `prompt`；下一次 `pre-step` 的一条 context 消息含合并后的状态列表。
2. 同一变更在后续 `pre-step` 不再出现。
3. 人取消 running 任务：当次请求内产生一条 `followup`（`[task-status]`，`running → cancelled`），且下一轮静默列表不重复。
4. 多条变更（含同任务多次）只报最终状态一次。
5. `pnpm --filter dsh-commander typecheck`、`test`、`build` 全绿。
6. 真实 Host e2e（`m23-e2e.mjs`）：取消非 running 任务后不立即开启回合；下一条面板消息的 turn 出现 `[task-status] ... review → cancelled`。

## 8. 2026-12-11 第 2 轮修订：人暂停（pause）纳入静默同步

用户口径更正：**人暂停任务也要同步给指挥官**，否则「我跟你」信息不对齐。原 v1.0 只覆盖
accept/archive/cancel，看板「暂停会话」走 `board/service.ts#pauseTask → performBlock`，
没有调用 `reportStatusChange`，因此 `[task-status]` pending 从未入队——这就是现场
`task_mxj5qkfjc37903` 暂停后指挥官没有任何注入的根因。

修订：

- `pauseTask` 在 `performBlock` 成功后上报 `TaskStatusChange{from: 原状态, to:'blocked', cause:'pause', round, title}`；
- 仍然**只进 pending、不立刻唤醒**：在指挥官下一个 turn 的第一个 `agent/pre-step` 注入，
  与 accept/cancel/archive 完全同一机制；
- 单条暂停的预览标题为 `任务暂停 · <任务标题> · 第 N 轮`（`buildTaskPausedPreviewTitle`；2026-12-14 轮次位置统一见 `injection-preview-title-patch.md` §10）；
  与其它人工变更合并时保持 `看板状态` 标题，暂停条目仍按上文差异化描述；
- 去重键不变（`taskId+to+at`），同一暂停事件只投一次；若暂停后任务被恢复，
  `reconcileWithTasks` 会丢弃过期的「受阻」pending；
- 与 `[task-session-stopped]` 区分：暂停是人主动停、状态=受阻、可恢复；停止是会话层消失/对账，
  状态=待验收+待报。两条路径互不替代。

验收：`docs/validation/task-pause-sync-2026-12-11/REPORT.md`。
