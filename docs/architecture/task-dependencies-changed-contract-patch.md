# 看板人工依赖变更静默注入契约补丁

> 版本：v1.0　日期：**2026-12-14（Asia/Shanghai）**　状态：**已实现并验证（待人工验收）**
> 任务：`task_mxn11d5v8325c3`（dsh-commander 工作区）
> 依据：用户批注「任务依赖变更需要通过 context 注入，除了 unblock 这种需要触发模型回复，其他的增加删除或者改动，都是静默下在一次对话中 context 注入，如任务状态变更的那样」；第 1 轮检查结论 `docs/validation/dependency-change-injection-2026-12-14/REPORT.md` §8。
> 边界：**不改依赖数据本身、不改任务状态机、不改派发守卫/自动派发语义、不改 `[task-unblocked]` / `[task-handoff]` 的触发条件**。

---

## 0. 一页摘要

| # | 主题 | 唯一口径 |
|---|---|---|
| 1 | 注入类型 | 新增 `[task-dependencies-changed]`；`source.kind='commander-task-dependencies-changed'`，`form='notice'`，`summary='看板任务依赖变更'`。 |
| 2 | 触发点 | 人用依赖全量替换路由 `POST /commander/tasks/:id/dependencies`（`handleTaskDependenciesSet`）**非 duplicate 写入成功后**显式上报；在 `onTaskChanged` 之后、`afterDependenciesBackfilled` 之前记录 pending。 |
| 3 | 静默边界 | 与 `[task-status]` 同一静默机制：只进 Host 内存 pending，**不 followup、不唤醒、不调用 `deliverContextMessage`**；在指挥官会话下一个 turn 的第一个 `agent/pre-step`（`step===1`）合并成一条 context 消息插入该 step。 |
| 4 | 字段 | `taskId`、任务标题/状态、`by=user`、`at`（ISO）、`before`/`after`（整组依赖）、`added`/`removed`、`reason`（若有）、`ready`、`gatingWaitingFor`。 |
| 5 | 去重/合并 | 路由对完全相同数组早退 `duplicate=true` 不上报；新增 `key = taskId + before + after + at` 的 pending/reported 去重；同任务下一轮前多次编辑合并为「最早 before → 最新 after」，净变化为零不注入；context 消息 `source.requestId` 写稳定摘要 `task-dependencies-changed-<16hex>`。 |
| 6 | 与既有注入 | `[task-unblocked]` / `[task-handoff]` 保持原触发条件与 followup 行为；新注入只同步依赖事实，不要求派发，同轮并存不替代、不重复其语义。与 `[task-status]` 各自独立注入。 |
| 7 | 预览标题 | 在 `INJECTION_PREVIEW_LABELS` 登记 `'task-dependencies-changed': '依赖变更'`；单条 `依赖变更 · <任务标题> · 第 N 轮`，多条 `依赖变更 · <第一条任务标题> 等N项 · 第 N 轮`。 |
| 8 | 持久化 | 不新增表/字段；pending 只在 Host 内存（有界 100 个任务），插件重启会丢未注入 pending（与 `[task-status]` 同一已知限制）。 |

---

## 1. 触发与接线

```text
POST /commander/tasks/:id/dependencies (body {dependsOn, expectedRevision?, reason?})
  └─ handleTaskDependenciesSet()
       ├─ 校验/precheck；与当前数组完全一致 → duplicate=true 直接返回（不上报）
       ├─ store.tasks.update(...) 写 dependsOn/unlock/timeline（原逻辑不变）
       ├─ deps.onTaskChanged?.(updated)                 // SSE 刷新看板
       ├─ deps.onDependenciesChanged?.({ taskId, title, status, at, before, after, reason?, round? })
       └─ await deps.dependencyNotifier?.afterDependenciesBackfilled?.(taskId)
```

- 先记 pending 再走既有 `afterDependenciesBackfilled`：若它立即投出 `[task-unblocked]` followup 并开启新 turn，该 turn 的第一个 `pre-step` 也能看到本次依赖事实。
- 上报对象：

```ts
interface TaskDependencyChange {
  taskId: string
  title?: string
  status?: TaskStatus
  at: number            // updated.updatedAt（与同次写入的 timeline.at 一致）
  before: string[]      // 旧整组 dependsOn
  after: string[]       // 新整组 dependsOn
  reason?: string       // 人填原因（已 trim/≤200，空串省略）
  round?: number        // task.round（缺省按第 1 轮）
}
```

- 触发范围只含人用依赖全量替换路由（新增/删除/替换/顺序改动）。指挥官 `set_dependencies` 工具、依赖档位路由 `POST …/dependencies/:depId/unlock` 不在本补丁范围内（档位变更仍走既有 `afterGateChanged` 条件性 `[task-unblocked]`）。

## 2. 静默机制（复用 `[task-status]` 通道）

实现落点：`packages/dsh-commander/src/host/tasks/dependency-notices.ts#createTaskDependencyNotices`。

1. `record(change)` 只写内存 `Map<taskId, PendingEntry>`，不投递、不唤醒。
2. 注册 `agent/pre-step` waterfall：先 `await next()` 让 claimed 批次定型；仅当：
   - `payload.agent` 是当前指挥官会话（`commanderSessionId()` 动态读取，换任/重绑后跟随）；
   - `decision.kind === 'enter'`；
   - `payload.step === 1`（下一轮第一个模型请求）；
   - `decision.messages.length > 0`（空回合保留 pending）；
   才构造一条 `buildContextMessage(...)`，插在 claimed 批次之后、runtime context 之前（与 `[task-status]` 相同位置）。
3. 注入成功后清空 pending 并把本次 keys 记入有界 `reported`（2048，FIFO），同一轮后续 step / 后续轮不重复。
4. 非指挥官会话、`step !== 1`、`reject`、空回合、未绑定会话均保留 pending。

与 `[task-status]` 的关系：两个服务各维护自己的 pending，各自监听 `agent/pre-step`；同一轮可同时注入。无共享状态、无相互覆盖。

## 3. 去重、合并与现状校正

- **重复提交同一数组**：路由写前比较数组完全一致即返回 `duplicate=true`，不写版本/timeline，也不调用 `onDependenciesChanged`，天然不注入。
- **去重键**：`taskId + '\0' + before.join(',') + '>' + after.join(',') + '@' + at`。key 已在 `reported` 或 pending 中即忽略；同一 key 重复上报不叠加。
- **一次替换（去一条加一条）**：一次请求对应一条 `TaskDependencyChange`（`before`/`after` 完整，`added`/`removed` 各自列出），只产生一条注入，不拆成两条。
- **下一轮前多次编辑**：按 `taskId` 合并：`before` 取最早、`after` 取最新、`at` 取最新、`keys` 累积、`reason` 取最新非空；若合并后 `before` 与 `after` 完全相同（改了又改回），从 pending 移除，不注入。
- **跨任务**：多条 pending 按 `at` 升序合并进同一条 `[task-dependencies-changed]`（`count=N`），标题取最早一条并带 `等N项`。
- **注入前校正**（读任务当前 `dependsOn`，不改任务数据）：
  - 任务不存在 → 丢弃；
  - 当前依赖与 entry 的 `after` 不一致（已被其它入口改成另一组，或已回到 `before`）→ 丢弃，不复述过期事实；
  - 当前一致 → 用任务实时标题/状态/轮次与 `isReady`/`gatingWaitingFor` 构造注入。
- **消息 requestId**：由当前注入条目的 `taskId:before>after@at` 排序摘要生成 `task-dependencies-changed-<sha1 前16位>`，写入 `source.requestId` 便于日志/导出关联与排查。

## 4. 注入正文

```text
[task-dependencies-changed] 看板人工依赖变更（背景同步，不是新指令；不要因此额外行动，按当前请求继续）
- 「下游 B」taskId=task_down status=running（运行中） 第 2 轮：用户人工改了依赖（by=user at=2026-12-14T08:00:00.000Z）。
  before=task_up_a
  after=task_up_b
  added=task_up_b
  removed=task_up_a
  reason=换了上游
  ready=false gatingWaitingFor=task_up_b
  这只是依赖事实同步：Host 不自动派发、不改任务状态；若同一轮还有依赖解锁/上游交接提醒，按那些提醒处理，不要因本注入重复派发。
---
count=1
```

约束：

- 空列表写 `(无)`；`reason` 缺省不输出该行；`ready` 为实时 `isReady(task, lookup)`，`gatingWaitingFor` 为实时 `gatingWaitingFor(task, lookup)`。
- 标题/状态/轮次/`ready` 均在注入时按任务现状生成；`by=user` 固定（只来自人用路由）。
- 不展开 `goal`/`acceptance`/`timeline`；不写「请立即派发」「请处理」等行动指令。
- 外层仍由 `buildContextMessage` 包 `<system-reminder>`；`source.kind='commander-task-dependencies-changed'`、`form='notice'`、`summary='看板任务依赖变更'`、`previewTitle` 见 §0。
- 不在正文出现 `[task-unblocked]` / `[task-handoff]` 方括号标记，避免被现有按 marker 检索注入的测试/工具误判为另一类通知；文案用「依赖解锁/上游交接提醒」表述。

## 5. 与既有注入的优先级/共存

| 注入 | 触发条件 | 投递方式 | 与 `[task-dependencies-changed]` 的关系 |
|---|---|---|---|
| `[task-unblocked]` | 改依赖后 `draft/proposed` 且 ready 且依赖非空，`afterDependenciesBackfilled` 入队；或上游验收/报告/取消 | `deliverContextMessage` → `agent.followup`（触发模型回复/下一轮） | **保持原样**；新注入只同步事实，不新增/取消 `[task-unblocked]`。同一轮若 followup 触发新 turn，新注入随该 turn 的 `pre-step` 一同送达；文案明确不重复派发。 |
| `[task-handoff]` | 已开工下游在改依赖后已有未补投的上游交接材料 | `deliverContextMessage` → `agent.followup` | **保持原样**；新注入不替代交接材料正文。 |
| `[task-status]` | 人 accept/archive/cancel/pause | 静默 pending → `agent/pre-step` | 各自独立 pending；同一任务同一轮可同时出现两条（一条状态事实、一条依赖事实），互不覆盖、不合并。 |
| `[board-edit]` | 人改 priority/title/requirement | 30s 合并 → followup | 字段白名单不含 `dependsOn`，不重叠。 |

派发守卫（`gatingMet`）、自动派发语义、任务状态机迁移图均不变；`commander_task_dispatch` 仍实时读最新依赖。

## 6. 实现落点

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/host/tasks/dependency-notices.ts` | 新增：静默 pending/reported、合并/去重/现状校正、`agent/pre-step` 监听、正文与 requestId 构造。 |
| `packages/dsh-commander/src/host/session/preview-title.ts` | 登记 `'task-dependencies-changed': '依赖变更'`；新增 `buildTaskDependenciesPreviewTitle()`。 |
| `packages/dsh-commander/src/host/api/routes/handlers.ts` | `handleTaskDependenciesSet` 非 duplicate 成功后上报 `onDependenciesChanged`（在 `afterDependenciesBackfilled` 之前）。 |
| `packages/dsh-commander/src/host/api/server.ts` | `ApiDeps.onDependenciesChanged`。 |
| `packages/dsh-commander/src/host/index.ts` | 创建 `dependencyNotices`、`ctx.effect` 管理 attach/dispose，并接入 API deps。 |
| `packages/dsh-commander/src/host/session/prompt.ts` | system prompt 4h 增加 `[task-dependencies-changed]` 背景同步说明。 |
| `packages/dsh-commander/tests/unit/dependency-notices.test.ts` | 新增：文案/合并/去重/现状校正/pre-step 边界/多任务标题。 |
| `packages/dsh-commander/tests/integration/task-dependencies-changed.test.ts` | 新增：走真实导入路由的新增/删除/替换/重复/多次合并/下次对话可见/unblocked 仍触发且同轮并存/与 task-status 同轮并存。 |
| `packages/dsh-commander/tests/unit/preview-title.test.ts` | 登记新类型标签与标题规则。 |

## 7. 验收标准

1. 新增/删除/替换依赖成功后无 `followup`/`prompt`；下一次 `pre-step` 可见一条 `[task-dependencies-changed]`，含完整字段；后续轮不重复。
2. 重复提交相同数组（`duplicate=true`）不注入；一次替换合并为一条；下一轮前多次编辑合并为净变化；改去又改回不注入。
3. ready 后 `[task-unblocked]` 仍按原逻辑 followup 触发，并与静默依赖变更同轮共存；`[task-handoff]` 行为不变。
4. 与 `[task-status]` 同轮并存、互不替代。
5. 任务数据、状态机、派发守卫、自动派发语义未改。
6. `pnpm --filter dsh-commander typecheck`、`test`、`build` 全绿；`node packages/dsh-commander/tests/e2e/m23-e2e.mjs` 回归通过。

验证证据：`docs/validation/task-dependencies-changed-injection-2026-12-14/REPORT.md`。
