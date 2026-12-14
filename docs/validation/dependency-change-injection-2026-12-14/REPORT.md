# 人工改任务依赖是否注入 context · 检查结论

- 日期：2026-12-14（Asia/Shanghai）
- 任务：`task_mxn11d5v8325c3`
- 范围：只做代码走读、隔离探测与结论；未改看板/通知实现。
- 结论：**部分（无专门的依赖变更注入）**。人工新增/删除 `dependsOn` 不会像验收/归档/取消那样稳定地收到一条“依赖变了”的 context 注入；只在少数间接条件下触发既有的 `[task-unblocked]` / `[task-handoff]`，大量变更场景指挥官完全收不到通知。

## 1. 入口与链路

人工新增/删除依赖（全量替换 `dependsOn`）走独立人用路由：

- `POST /commander/tasks/:id/dependencies`
  - `packages/dsh-commander/src/host/api/routes/handlers.ts:821` `handleTaskDependenciesSet()`
  - 全量替换 `dependsOn`，允许 `draft/proposed/queued/running/review/blocked(任意 round)`；终态与 pending dispatch 拒绝。
  - 写入任务 `dependsOn`（空数组时移除字段）、`unlock` 归一化、清空 `dependencyNotifiedAt`，并在 `timeline` 追加一条 `type='set_dependencies'` 审计（`actor='user'`、`changes:[{field:'dependsOn',before,after}]`、`deps:{added,removed}`、可选 `reason`、`at`）。审计构造见 `packages/dsh-commander/src/host/tasks/audit.ts:75` `buildDependencyTimeline()`。
  - 成功后只做两件事：`deps.onTaskChanged?.(updated)`（SSE 刷新看板）与 `deps.dependencyNotifier?.afterDependenciesBackfilled?.(taskId)`（`handlers.ts:895`）。
- `afterDependenciesBackfilled()` 在 `packages/dsh-commander/src/host/tasks/notifications.ts:485`：
  - `draft/proposed`：仅当 `dependsOn.length > 0 && isReady(task) && dependencyNotifiedAt === undefined` 时入队并 `pump()`，投 `[task-unblocked]`；否则什么都不投。注意路由在写入时已清掉 `dependencyNotifiedAt`。
  - `queued/running/blocked/review`：只调用 `deliverHandoffFor(task)`（`notifications.ts:319`）。只有当前依赖中存在**未补投过**的上游交接材料（`acceptNote` 或 `reportSummary`）时，才投一条 `[task-handoff]`；没有材料则完全不投。
- 路由没有写 `board_edits`，没有调用 `onStatusChange`/`[task-status]`，也没有调用 `deliverContextMessage` 发送通用的依赖变更消息。

相关但独立的入口：改单边放行档位 `POST /commander/tasks/:id/dependencies/:depId/unlock`（`handlers.ts:747`）只调 `afterGateChanged()`（`notifications.ts:463`），同样是“仅当 `draft/proposed` 且 ready 时补 `[task-unblocked]`”，没有通用的档位/依赖变更注入。

## 2. 隔离实测

用隔离 fake Host（`NODE_TEST_CONTEXT=1`，临时 `DSH_HOME=/tmp/dep-probe-home`，仅用 fake storage/fake agent，未碰 live）依次调用人用依赖路由并捕获所有 `deliverContextMessage` 注入：

| # | 场景 | 结果 |
|---|---|---|
| A | `draft` 任务依赖 `[待运行上游, 已验收上游]`，人删掉前者，剩 `[已验收上游]`（变成 ready） | **1 条** `commander-task-unblocked`（`依赖解锁 · 已验收上游`），正文含 `[task-unblocked] taskId=down status=draft`、`dependsOn=up_done`；无 `before`/操作人/时间/原因 |
| B | `draft` 任务依赖 `[待运行上游]`，人删掉最后一条依赖（`dependsOn=[]`，变成 ready） | **0 条**（因 `dependsOn.length > 0` 不成立，连 `[task-unblocked]` 都不发） |
| C | `draft` 任务无依赖，人新增一条未满足依赖（被新门挡住） | **0 条** |
| D | `running` 任务无依赖，人新增一条已有 `acceptNote` 的上游 | **1 条** `commander-task-handoff`（`上游交接 · up_note`），含上游交接原文与 `dependsOn=up_note`；正文语义是“交接材料已更新”，不是“依赖被改成什么” |
| E | `running` 任务原依赖 `[待运行上游]`，人删掉依赖 | **0 条** |
| F | 同一数组重复提交（route 返回 `duplicate=true`）以及把未满足依赖替换为另一个未满足依赖 | **0 条**（前者幂等早退，后者无 ready/无材料） |

既有集成测试 `packages/dsh-commander/tests/integration/task-dependencies-set.test.ts` 也体现同一设计：只覆盖 timeline 审计、已开工下游的 `[task-handoff]` 补投、删边清 `dependencyNotifiedAt`；没有断言“人工改依赖后指挥官收到一条依赖变更通知”。

## 3. 与现有注入的对照

| 人工操作 | 入口 / 通道 | 指挥官收到的注入 | 说明 |
|---|---|---|---|
| 验收 accept | `POST /commander/tasks/:id/accept` → `performAccept()`（`tasks/actions.ts:62`） | `[task-status]`（`review→done`，静默进下一轮） + `afterHandoff(taskId,'accept')` 衍生的 `[task-unblocked]` / `[task-handoff]` | 状态通道 `statusNotices.record()`（`index.ts:526`）+ 依赖交接提醒 |
| 归档 archive | `POST /commander/tasks/:id/archive` → `boardService.archiveTask()`（`board/service.ts:433`） | `[task-status]`（`→archived`）+ `afterDependencyInvalidated()` 衍生的依赖提醒 | `reportStatusChange` → `onStatusChange` → `statusNotices.record()` |
| 取消 cancel | `POST /commander/tasks/:id/cancel` → `boardService.cancelTask()`（`board/service.ts:341`） | `[task-status]`（`→cancelled`）+ `afterDependencyInvalidated()` 衍生的依赖提醒 | 同上；running 任务的取消会立即触发 followup |
| 看板改标题/优先级/需求 | `PATCH /commander/board/tasks/:id` → `boardService.patchTask()`（`board/service.ts:231`） | `[board-edit]`（`commander-board-edit`，30s 合并，只同步最终态） | 写 `board_edits`；白名单只有 `priority/title/requirement`，不含 `dependsOn` |
| 人暂停 pause | `POST /commander/tasks/:id/pause` → `boardService.pauseTask()` | `[task-status]`（单条用 `任务暂停 · 标题 · 第 N 轮`） | 走 `statusNotices` |
| **人工新增/删除依赖** | `POST /commander/tasks/:id/dependencies` → `handleTaskDependenciesSet()` | **无专用注入**；仅条件性触发既有 `[task-unblocked]` 或 `[task-handoff]` | 与 `[task-status]`/`[board-edit]` 都不是同一机制；审计只在任务 `timeline` |

即：验收/归档/取消有统一的状态变更注入通道，board-edit 有合并的元数据变更注入通道；**人工改依赖没有对应的“依赖变更”注入通道**。仓库已有设计文档也明确记录了这一取舍：`docs/architecture/dependency-backfill-contract-patch.md` §5/§8 与 `docs/architecture/dependency-backfill-entry-evaluation-2026-12-10.md` §5.3/§8.4 Q8 把 `[task-dependencies-changed]` 列为“v1 可不做；v2 再看”。

## 4. 无注入时的实际影响

1. **指挥官上下文会停留在旧依赖，直到它主动重新查询或撞到派发守卫**：
   - `commander_task_get` 每次实时读 store 并重新计算 `dependsOn/waitingFor/gatingWaitingFor/dependencyEdges/ready`（`tools/index.ts:222`、`:757`；`dependencies.ts` 的 `waitingFor`/`gatingWaitingFor`/`isReady`）；`commander_task_list` 也实时重算 `dispatchable` 与 `waitingFor`（`query/tasks.ts:248-272`）。
   - 但任务列表/详情都不返回 `timeline`，指挥官工具看不到 `set_dependencies` 的 `actor/before/after/added/removed/reason` 审计；只有在看板详情 UI / `GET /commander/tasks/:id` 才有 timeline。
2. **加依赖（被新门挡住）**：若下游是 `draft/proposed`，没有注入；指挥官仍以为是可派发任务，下次调用 `commander_task_dispatch` 时首次校验（`dispatch/service.ts:681`）和确认路径（`dispatch/service.ts:1046`）都会实时读最新 `dependsOn` 并调 `gatingMet(task, lookup)`，返回 `dependency_unmet`（带缺失任务和档位，不生成确认卡）。所以**不会错派**，但会到派发时才被发现，且影响“提前规划/一次派一条”。
3. **减依赖（放宽门控）**：
   - `draft/proposed` 删边后若 `dependsOn` 仍非空且 ready → 会收到 `[task-unblocked]`（场景 A），可推动指挥官派发；但删掉最后一条依赖（`dependsOn=[]`，场景 B）不会收到任何提示，任务已可派发却可能一直没被派。
   - `review` 任务原本因未满足依赖无法续派/返工，人删边后没有通知；指挥官可能继续按旧信息认为它被挡住，除非人再说一句或指挥官主动 `commander_task_get`/尝试派发。
4. **改依赖对已在跑任务**：路由不调用 `stopTaskSessions`、不改状态、不打断当前轮（`handlers.ts:821` 起；`dependency-backfill-contract-patch.md` §4）；新依赖只在下一次派发/续派时由 `gatingMet` 生效。所以 `running/queued` 任务删边不会让当前轮产生任何变化，也没有额外注入。
5. **加依赖时上游资料补投**：若上游已有 `acceptNote`/`reportSummary`，`deliverHandoffFor` 会补投 `[task-handoff]`（场景 D，且 `handoffSeen` 持久去重）；没有材料时什么都不投，等上游后续验收/报告再由 `afterHandoff` 经 `dependentsOf` 扫到新边。

## 5. 边界情况

- **下游 `running/queued/blocked/review`**：属于 `STARTED_STATUSES`（`notifications.ts:80` 附近）。加依赖有材料 → 一条 `[task-handoff]`；无材料 → 无注入；删依赖 → 无注入。没有任何“当前轮不会被停、只影响下一轮”的专门提示给指挥官。
- **删除依赖**：
  - 删边清 `dependencyNotifiedAt`、归一化 `unlock`（删掉的边档位丢弃），审计记 `removed`；
  - 没有 `afterTasksChanged` / 通用变更注入来通知“这一条边没了”；若删的是最后一条依赖，连现成的 `[task-unblocked]` 也不会发（该条件要求 `dependsOn.length > 0`）。
- **依赖任务本身被取消/归档**：走另一条上游状态变更链路（`afterDependencyInvalidated`），不是人改依赖路由；当前实现在 `upstreamClosed()` 下把取消/归档边视为满足，会给因此 ready 的 `draft/proposed` 下游投 `[task-unblocked]` 并注明上游已取消/归档；对已开工下游仍无额外注入。
- **改档位 unlock**：同属依赖关系调整，人用路由也只触发 `afterGateChanged` 的条件性 `[task-unblocked]`，无通用变更注入；若后续做依赖变更注入，建议一并考虑，但本轮不实现。

## 6. 幂等与合并

- **完全相同的 `dependsOn` 重复提交**：`handleTaskDependenciesSet` 在写前直接返回 `duplicate:true`（`handlers.ts:842-844`），不写版本/timeline，也不调 `afterDependenciesBackfilled` → 不会重复注入。
- **同一次全量替换多条依赖**：只产生一条 `set_dependencies` 审计（含完整 `before`/`after` 与 `added`/`removed`）；副作用最多一条 `[task-unblocked]` 入队，或一条 `[task-handoff]`（`deliverHandoffFor` 把全部未送达上游材料合并进一条）。
- **不同次编辑/客户端 5 秒撤销**：每次都是独立请求，各自写审计并各自触发副作用；没有 `[board-edit]` 那样的 30s 合并窗口。若连续两次编辑都满足条件，可能产生两次 `[task-unblocked]`/`[task-handoff]`（`dependencyNotifiedAt` 每次编辑都被清空，存在“即使仍 ready 也会重新入队”的情况）。
- **投递队列**：`afterDependenciesBackfilled` 在 `afterGateChanged` 同样受 `hasPendingDispatch` 门控；有未决确认卡时队列会等待，后续 dispatch 结算/其他 pump 再投。

## 7. 现有注入字段是否足够

- 触发的 `[task-unblocked]` / `[task-handoff]` 正文尾部都有**当前完整 `dependsOn` 列表**（`buildUnblockedText()`/`buildHandoffText()`），加上 `taskId`、`status`；`[task-handoff]` 还有上游交接材料。
- 但不足以判断“依赖变更”本身：
  - 没有 `before` 列表、`added`/`removed`、操作人 `by=user`、变更时间、可选 `reason`；
  - 没有明确“人工编辑了依赖”的类型/标题，现有注入语义分别是“依赖已满足、可派发”和“上游交接材料已更新”，可能来自上游验收/报告而非人工改依赖；
  - 不会为“加依赖变阻塞”“删边后仍未 ready”“删掉最后一条依赖”“已开工任务删依赖”等场景发送；
  - 任务 `timeline` 中审计字段完整（`actor/before/after/deps/reason/at`），但 `commander_task_get/list` 不返回 timeline，指挥官工具侧读不到（只能调 `GET /commander/tasks/:id`，或事后 `get` 重算当前 `dependencyEdges`）。

## 8. 最小修复建议（只给方案，不改实现）

建议新增一个专用的依赖变更注入类型，而不是扩展现有 `[task-unblocked]` / `[task-handoff]`（后者只覆盖“ready/有材料”子场景，无法补齐加边、删最后一条边、running 删边等）。

1. **新注入类型**
   - `source.kind`: `commander-task-dependencies-changed`
   - body marker: `[task-dependencies-changed]`
   - 预览标题：在 `preview-title.ts` 的 `INJECTION_PREVIEW_LABELS` 登记 `'task-dependencies-changed': '依赖变更'`，标题按统一模板 `依赖变更 · <任务标题> · 第 N 轮`（沿用 609e616 的轮次末尾模板；若本轮不打算带轮次则先登记标签即可，但按仓库约定新增 kind 必须登记）。
2. **触发点**
   - 在 `handleTaskDependenciesSet()` 成功写入（非 duplicate）并 `onTaskChanged` 之后，调用新增的 notifier 方法（例如 `afterDependenciesChanged(taskId, before, reason, at)`）；
   - 仅在真实变更时触发；相同数组早退不触发；一次全量替换只发一条（天然含多个 added/removed）；
   - 建议在同一处对 `handleTaskDependencyUnlock()`（档位变化）复用或另发，避免同一类依赖关系调整再留一个静默缺口（可列为后续小项）。
3. **注入内容（字段建议）**
   ```text
   [task-dependencies-changed] taskId=<id> status=<status> by=user at=<ISO时间>
   before=<完整旧 dependsOn，空写（无）>
   after=<完整新 dependsOn，空写（无）>
   added=<新增 id 列表，空写（无）>
   removed=<移除 id 列表，空写（无）>
   ready=<true|false> gatingWaitingFor=<...>        ← 便于指挥官立即决定是否派发
   reason=<人填的原因，若有>
   这是人工在看板调整依赖，不是新的用户指令；Host 不自动派发/不改任务状态。
   ---
   requestId 或去重键可用 taskId+version（或本次编辑版本）防止重试重复注入。
   ```
   - 注入字段直接复用 `handleTaskDependenciesSet` 已算出的 `before`、`recheck.dependsOn`、`buildDependencyTimeline` 的 `added/removed/reason`，以及 `gatingWaitingFor()/isReady()`；无需改任务 schema/状态机。
   - 展示上仍走既有 `deliverer.deliverContextMessage` 上下文通道（与 `[task-unblocked]`/`[task-handoff]`/`[task-status]` 一致；不改为用户气泡，也不唤醒/不自动派发）。若担心同一编辑同时触发 `[task-unblocked]`/`[task-handoff]` 产生两条，可保留现有行动提醒并在正文/标题上区分“事实变更 vs 可行动提醒”，或在新注入稳定后再评估合并策略。
4. **幂等/去重**
   - 依赖写路由本身对相同数组已幂等；新注入按 `taskId + task.version`（或 `at`/`updatedAt`）生成稳定 requestId，利用 `deliverer.deliverContextMessage` 的 requestId 去重窗口；跨重启可在 source 里保留 `dependenciesChangedAt`/`version` 供审计（不改任务表即可先靠 `task.timeline` 的 `set_dependencies` 判断）。
5. **不改变现有语义**
   - 保留 `afterDependenciesBackfilled()` 的 `[task-unblocked]` / `[task-handoff]` 逻辑（其触发自动派发准备和交接材料语义仍被 system prompt 4h 依赖）；
   - 不动 `commander_task_dispatch` 的 `gatingMet` 实时守卫、不自动派发、不改任务状态、不改看板 UI 逻辑。

## 9. 代码位置索引（当前工作树）

| 事实 | 位置 |
|---|---|
| 人用依赖全量替换路由与写后调用 | `packages/dsh-commander/src/host/api/routes/handlers.ts:821-896`（`handleTaskDependenciesSet`，`afterDependenciesBackfilled` 在 895） |
| 依赖变更审计（before/added/removed/reason） | `packages/dsh-commander/src/host/tasks/audit.ts:75-101`（`buildDependencyTimeline`） |
| 写后通知分流（ready→`[task-unblocked]`；started→`[task-handoff]`；否则静默） | `packages/dsh-commander/src/host/tasks/notifications.ts:485-500`（`afterDependenciesBackfilled`） |
| 已开工下游交接补投 | `packages/dsh-commander/src/host/tasks/notifications.ts:319-378`（`deliverHandoffFor`） |
| `[task-unblocked]` / `[task-handoff]` 正文与 dependsOn 尾行 | `packages/dsh-commander/src/host/tasks/notifications.ts:137-166` |
| 验收的状态注入与交接通知 | `packages/dsh-commander/src/host/tasks/actions.ts:96-110` |
| 取消/归档/暂停的状态注入 | `packages/dsh-commander/src/host/board/service.ts:341-452`（`reportStatusChange` 调用在 366/421/449） |
| board-edit 通道（仅 priority/title/requirement） | `packages/dsh-commander/src/host/board/service.ts:186-230`、`231-340` |
| 派发首派/确认路径实时门控守卫 | `packages/dsh-commander/src/host/dispatch/service.ts:681-685`、`1046-1050` |
| commander_task_get 实时依赖投影 | `packages/dsh-commander/src/host/tools/index.ts:222-231`、`757-770` |
| commander_task_list 实时 dispatchable/waitingFor | `packages/dsh-commander/src/host/query/tasks.ts:248-272` |
| 门控谓词与即将可派发派生 | `packages/dsh-commander/src/host/tasks/dependencies.ts:53-104` |
| 已有设计取舍（Q8 暂不做 `[task-dependencies-changed]`） | `docs/architecture/dependency-backfill-entry-evaluation-2026-12-10.md` §5.3/§8.4；`docs/architecture/dependency-backfill-contract-patch.md` §5/§8 |

未改任何实现代码；未触碰 live。
