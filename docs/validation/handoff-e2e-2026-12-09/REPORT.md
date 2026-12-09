# 验证：下游已开工时的交接说明补投（`[task-handoff]`）

- 任务：`task_mxg7vdgl8f9be7`
- 日期：2026-12-09
- 被测版本：**v0.3.19**（master `02a1ad8`；本轮**未改功能代码**、未发版、未安装）
- 范围：只验证 P2 的 `DependencyNotifier.afterHandoff` / `[task-handoff]` 链路；`dependsOn` 门控、看板 UI、下一卡的 report 档位不在本轮改动
- 证据：`evidence/`（e2e 原始 JSON、注入原文、Host 日志、单测日志）；e2e 脚本 `packages/dsh-commander/tests/e2e/handoff-e2e.mjs`
- 隔离：一次性 `DSH_HOME` + stub 模型（probe-stub）+ fake Jev + 临时工作区；**未触碰 live Desktop、未做真实看板操作**

## 0. 结论

| 问题 | 结论 |
|---|---|
| 现有 API 能否给**已开工**任务补依赖 | **不能直接补**：`set_dependencies` 对 `queued/running/review` 返回 `invalid_status`；只允许 `draft/proposed/blocked(round1)` |
| 「下游先跑、再验收上游」能否真实构造 | **能，但要绕道**：先 dispatch 跑过一轮 → `report(blocked)` 回 blocked（round 1）→ 补依赖 → `recoverTo running/review` → 人验收上游。正常 happy path（未加锁/报告档）下不可达，因为 dispatch 仍要求上游 `done` |
| 下游 running 时验收上游 | **PASS**：恰好一条 `[task-handoff]`，含 acceptNote，`source.kind=commander-task-handoff`；下游状态不变、不重新派发 |
| 下游 review 时验收上游 | **PASS**：同样收到一条 `[task-handoff]` |
| 同材料再次触发 | **PASS（e2e 用重复 accept 走公开 API，不产生第二条）**；直接重复调用 `afterHandoff` 的去重由单测覆盖（本次复跑 14/14） |
| acceptNote 优先 / reportSummary 兜底 | **PASS**：两者都有时只送 acceptNote；没有 note 时送 reportSummary |
| 可派发后继仍收 `[task-unblocked]` / accept 幂等 | **PASS**：C 只收一条 `[task-unblocked]`；重复 accept `duplicate=true` 且注入数不变 |
| 是否发现新问题 | **1 条文案事实错误（INFO，见 §5 F1）**：accept 无 note 时，reportSummary 兜底文案仍写「尚未验收」，而上游此时已 `done` |

e2e 汇总：**36/36 PASS，0 FAIL，1 INFO（F1）**（`evidence/summary.json`、`evidence/e2e-run.log`）。

## 1. 真实链路可达性（Q1）

### 1.1 `set_dependencies` 的状态守卫（代码事实）

`packages/dsh-commander/src/host/tools/index.ts`（`commander_task_update` 的 `set_dependencies` 分支）：

```ts
if (!(task.status === 'draft' || task.status === 'proposed' || (task.status === 'blocked' && (task.round ?? 1) === 1))) {
  return failure('invalid_status', `set_dependencies is only allowed in draft/proposed/blocked(round 1), current ${task.status}`)
}
```

即：`queued/running/review` 一律拒绝；`blocked` 只允许 round 1；round ≥2 的 blocked 也不能补依赖。

### 1.2 隔离真实 Host 实测（原始返回在 `evidence/12-set-dependencies-running.json`、`evidence/16-set-dependencies-review.json`）

| 下游状态 | 调用 | 结果 |
|---|---|---|
| `running`（已 dispatch、有 primarySessionId） | `set_dependencies(B, [])` | **拒绝**：`Rejected: invalid_status — set_dependencies is only allowed in draft/proposed/blocked(round 1), current running` |
| `review`（report 后有 acceptance） | `set_dependencies(D, [A])` | **拒绝**：同一错误码，`current review` |
| `blocked`（round 1，已跑过一轮） | `set_dependencies(B, [A])` | **成功**：`dependsOn=[A]`，version +1 |
| `blocked` → `recoverTo running` | `commander_task_update` | **成功**：`status=running`，保留原 `primarySessionId` |
| `blocked` → `recoverTo review` | `commander_task_update` | **成功**：`status=review`，要求已有 acceptance（D 先 `report(blocked)` 写了 1 条） |

两次拒绝均**没有**改动 `dependsOn` 或 version（实测 `dependsOn` 仍为 `[A]`，version 不变），不是“先写后报错”。

### 1.3 结论：场景怎么出现

- **正常路径不可达**：`commander_task_dispatch` 在创建确认卡前要求 `dependenciesMet(task)`（`dependsOn` 全部 `done`），所以下游不可能在上游 `review` 时被正常派发并保持 running。当前门控下，P2 的补投主要是为下一张卡的 `report` 档准备。
- **可构造路径（本轮 e2e 用的就是它）**：
  1. 下游先真实 dispatch 跑过一轮（有 `primarySessionId`）；
  2. `commander_task_report(outcome=blocked)` 把下游置 `blocked`（round 1，会话被停止）；
  3. 在 blocked 状态补依赖（唯一允许的补依赖入口）；
  4. `recoverTo running` / `recoverTo review` 回到已开工状态（**recover 不会唤醒会话**，但任务状态与 primarySessionId 保留）；
  5. 人验收上游 → 触发 `[task-handoff]`。
- **其他来源**：历史数据（v1.0 门控前的记录/手工改库）或下一张卡的 report 档。当前产品没有“不打断任务、直接给运行中任务补依赖”的入口。

## 2. e2e 场景与断言

脚本：`node packages/dsh-commander/tests/e2e/handoff-e2e.mjs`（隔离真实 Host，profile `handoffe2e`，证据写入 `tests/artifacts/handoff/e2e/`，本轮副本归档到 `evidence/`）。

### S1 下游 running 时验收上游（带 acceptNote）

构造：A（review，已有 reportSummary）→ B 真实 dispatch 跑过一轮 → `report(blocked)` → `set_dependencies(B,[A])` → `recoverTo running` → `POST /accept(A, note=HANDOFF-NOTE-A)`。

- 恰好一条 `[task-handoff] taskId=<B> status=running`，`source.kind='commander-task-handoff'`，含 `HANDOFF-NOTE-A`；
- B 仍 `running`，`primarySessionId` 不变，`dispatches` 计数仍为 1（没有重新派发），无未决确认卡；
- 未写入 `dependencyNotifiedAt`（该字段不随任务详情接口暴露，本轮以“没有 `[task-unblocked]`、状态不变、无新 dispatch”交叉验证）。

### S2 下游 review 时验收上游

构造：D 真实 dispatch → `report(blocked, 带 1 条 acceptance)` → `set_dependencies(D,[A])` → `recoverTo review` → accept A。

- 恰好一条 `[task-handoff] taskId=<D> status=review`，含 `HANDOFF-NOTE-A`；
- D 仍 `review`，不退回、不推进。

### S3 acceptNote 优先 / reportSummary 兜底

- **优先**：A 同时有 `reportSummary=HANDOFF-REPORT-A` 和 `acceptNote=HANDOFF-NOTE-A`，B/D 的 `[task-handoff]` 只出现 `HANDOFF-NOTE-A`，**没有** `HANDOFF-REPORT-A`。
- **兜底**：A2 只有 `reportSummary=HANDOFF-REPORT-A2`，人 accept 时**不写 note**；B2（running）收到的 `[task-handoff]` 含 `HANDOFF-REPORT-A2` 与「报告先到，尚未验收」。

### S4 回归

- 可派发后继 C（`dependsOn=[A]`，draft）：accept A 后收到**恰好一条** `[task-unblocked] taskId=<C> status=draft`，含 acceptNote；
- 重复 `POST /accept`：`duplicate=true`，`[task-handoff]` 2→2、`[task-unblocked]` 1→1，没有第二条；
- 兜底场景重复 accept：`duplicate=true`，B2 的 handoff 仍只有 1 条。

### 2.1 关于“同材料再次触发”的取证口径

- e2e 能走的公开再触发路径只有**重复 accept**（`performAccept` 在 `status==='done'` 时直接返回 duplicate，不再进入 notifier）；实测不产生第二条。
- “同一份材料直接调用 `afterHandoff` 两次”属于 notifier 内部路径，e2e 无公开入口；由现有单测 `afterHandoff supplement is idempotent; a later upstream accept adds only the new note` 覆盖，本次复跑 `tests/unit/notifications.test.ts` + `tests/integration/task-dependencies.test.ts` **14/14 PASS**（`evidence/unit-integration.log`）。
- 首轮脚本曾把一次注入按两条会话事件计数（`agent/inbox/spliced` + `user/message`，同一个 message id），已改为只数 `user/message`；这是取证口径修正，不是放宽产品断言。

## 3. 关键日志（发了哪个注入）

完整原文：`evidence/21-injections-raw.json`、`evidence/30-report-summary-fallback.json`、`evidence/20-accept-A-response.json`。

**S1 running 下游**（`[task-handoff]`，含 `source.kind=commander-task-handoff`）：

```text
[task-handoff] taskId=task_mxg8gb1f19f167 status=running
上游交接材料已更新；该下游已经开始，不要重复派发，也不要自行改它的状态。
交接说明（请原文写进下游任务下一次的 prompt）：
- 上游「HANDOFF-A」（taskId=task_mxg8g6qt38fb8d）验收时留下的交接说明，第 1 轮：
HANDOFF-NOTE-A
请在下一次给该任务写 prompt（新的首派或续派）时把交接说明原文写进去；已开始的工作会话不会被撤回。
---
dependsOn=task_mxg8g6qt38fb8d
```

**S2 review 下游**：同一文案，header 为 `[task-handoff] taskId=task_mxg8gi435537f7 status=review`。

**S4 可派发后继**（`[task-unblocked]`，含 `source.kind=commander-task-unblocked`）：

```text
[task-unblocked] taskId=task_mxg8gp6i3d61d8 status=draft
上游已验收，依赖已满足。本任务可以派发。
交接说明（请原文写进下游任务下一次的 prompt）：
- 上游「HANDOFF-A」（taskId=task_mxg8g6qt38fb8d）验收时留下的交接说明，第 1 轮：
HANDOFF-NOTE-A
请调用 commander_task_dispatch(taskId=task_mxg8gp6i3d61d8, requestId=<新ID>, prompt=<你写给工作会话的全文>) 派发。
...
```

**S3 兜底**（A2 已 done、无 acceptNote）：

```text
[task-handoff] taskId=task_mxg8gwem200a5b status=running
...
- 上游「HANDOFF-A2」（taskId=task_mxg8gs7of91cab）整理的报告结论，第 1 轮（报告先到，尚未验收）：
HANDOFF-REPORT-A2
...
```

**人验收返回**（`evidence/20-accept-A-response.json`）：`http=200`、`task.status=done`、`acceptNote={text:'HANDOFF-NOTE-A', round:1}`、`duplicate=false`。

**补依赖拒绝原文**（`evidence/12`、`evidence/16`）：

```text
Rejected: invalid_status — set_dependencies is only allowed in draft/proposed/blocked(round 1), current running
Rejected: invalid_status — set_dependencies is only allowed in draft/proposed/blocked(round 1), current review
```

## 4. 复跑方式

```bash
pnpm --filter dsh-commander build:host
node packages/dsh-commander/tests/e2e/handoff-e2e.mjs
node --test packages/dsh-commander/tests/unit/notifications.test.ts \
          packages/dsh-commander/tests/integration/task-dependencies.test.ts
```

本轮只改验证资产（未改产品代码）：

- 新增 `packages/dsh-commander/tests/e2e/handoff-e2e.mjs`；
- `packages/dsh-commander/tests/e2e/probes/m1-e2e-probe.mjs` 增加 `M1E2E_TOOL:<base64>` 通用工具驱动分支（仅 e2e，供 stub 模型真实调用 `commander_task_create/update/report`）；现有 `M1E2E_*` 分支未改。
- 共享 probe 回归：`node packages/dsh-commander/tests/e2e/m23-e2e.mjs` **29/29 PASS，0 FAIL**（`evidence/m23-regression.log`）。

## 5. 发现与建议（本轮不改代码）

### F1（已复现，文案事实错误）reportSummary 兜底在 accept 后仍写「尚未验收」

- 现象：A2 在 accept 后已是 `done`，B2 收到的 `[task-handoff]` 仍写「整理的报告结论……（报告先到，尚未验收）」。
- 原因：`collectHandoffNotes` 只根据「有没有 acceptNote」区分来源，没有把上游当前状态带进文案；reportSummary 的文案固定为「尚未验收」。
- 影响：只是文案，交接内容与投递行为正确；但对指挥官/用户是事实误导（上游其实已验收）。
- 建议：`HandoffNote` 增加上游 `status`（或 `reportArrivedButNotAccepted` 布尔），文案分两种：
  - 上游 `review` → 「报告先到，尚未验收」；
  - 上游 `done`（人验收未留说明）→ 「人验收未留交接说明，沿用报告结论」。
- 证据：`evidence/30-report-summary-fallback.json`、`evidence/31-accept-A2.json`；e2e 中以 `kind=info` 记录，不计入 PASS/FAIL。

### F2（可达性缺口）没有“不打断任务、直接给已开工任务补依赖”的入口

- `set_dependencies` 对 `queued/running/review` 一律 `invalid_status`；唯一入口是 `blocked(round1)`，且 round ≥2 的 blocked 也不行。
- 影响：本轮只能通过「blocked → set_dependencies → recover」构造场景；正常门控下该场景本来就不可达（dispatch 要求上游 done），所以对当前用户路径无直接损失，但下一张卡把 `report` 档接进门控后，若需要“下游已跑起来后再新增上游依赖”，会缺少自然的编辑入口。
- 建议：下一张卡设计人专用“补依赖/改依赖”入口时一并考虑；或在文档里明确“改依赖必须先把任务 block（round 1）”；同时评估是否放宽 blocked round ≥2 的限制。

### F3（下一卡接缝）`afterHandoff('report')` 尚未接线

- 当前 `reportSummary` 只在 accept 时被收集；`commander_task_report` 成功后没有调用 `afterHandoff(taskId,'report')`，因此“报告先到、下游先拿结论”的场景要等下一张卡。
- 这是既定拆分，不是本轮缺陷；提醒下一卡在 report 的两条成功路径（同状态/迁移）都接线，并同步修 F1 的文案。

### F4（健壮性）补投去重只在内存

- `deliveredHandoff` 为进程内 `Set`，按 `dependent+upstream+at+source` 去重；Host 重启后清空。当前只有 accept 首次成功会触发，所以不会重复；下一卡加入 report/gate 触发后，重启叠加新触发可能把旧材料再带一遍。
- 建议：如需跨重启去重/审计，新增持久字段（如 `handoffNotifiedAt` 或按 note 的投递记录）或复用 `dependencyNotifiedAt` 的写法；不要只依赖 deliverer 的 10 分钟内存去重。

### F5（低优先级文案）`[task-handoff]` 对 blocked/review 的“已经开始/不要重复派发”

- 目标集合包含 `blocked`（可能从未开工）与 `review`（下一步通常是续派）。当前文案对“running”最准确；对 blocked/review 可改为“该下游曾开始/当前在 X，若需要续派请把说明带上”，减少误导。

## 6. 边界

- 只验证，未改产品代码、未改 `dependsOn`/门控/看板、未发版、未安装、未重启 DSH。
- 未提交 `docs/architecture/dependency-gate-*` / `docs/design/dependency-gate-ui-*` 未跟踪文档。
- 未做真实看板点击或 live 操作；本轮以隔离真实 Host 的 HTTP 行为为准。
