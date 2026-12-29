# 任务状态机 · 定案方案（v1.0）

> 日期：2026-11-22
> 状态：**定案（已实施，2026-11-22）**。本文取代 `task-state-machine-contract-patch.md` 中的讨论口径；两者冲突时以本文为准。
> **2026-11-27 补丁**：`accept-handoff-contract.md` 扩展了 `review→done` 的 actor（新增 `commander_accept`，仅限有未终结后继的任务）、新增 `acceptNote/acceptedBy` 字段与 `commander_task_accept` 工具；与本文冲突处以补丁文档为准。
> **2026-12-14 补丁（依赖变更注入）**：`task-dependencies-changed-contract-patch.md` 新增看板人工依赖全量替换成功后的静默 context 注入 `[task-dependencies-changed]`（与 `[task-status]` 同一 `agent/pre-step` 静默通道，不改状态机/派发门控，保留 `[task-unblocked]`/`[task-handoff]` 原触发）；与本文冲突处以该补丁为准。
> **2026-12-14 补丁**：`cancelled-restore-contract-patch.md` 扩展人专用 `POST /restore` 支持回收站里的 `cancelled` 任务（按 `cancelledFrom` 回到取消前活跃态；历史取消记录回 `draft`），并修复恢复后下游依赖重算/等待状态；`commander_task_update(action=recover)` 仍仅支持 `blocked`。与本文冲突处以该补丁为准。
> **2026-12-11 补丁**：`session-stop-reconcile-contract-patch.md` 增加「running 任务的工作会话已停止/消失、且未收到 `turn/end` 时补 `review + reportPending`」的 Host 对账兜底，并收紧人工受阻的 `commander_task_update(action=recover, recoverTo=running)`：必须有 Agent 正在跑的回合（机器 block 保留原「只改状态」语义）；与本文冲突处以该补丁为准。
> **2026-12-09 补丁**：`auto-review-contract-patch.md` 新增「工作会话 `turn/end` 自动 `running→review` + `reportPending`（看板「待报」）」子态，扩展 `running→review` 的 `host_turn` actor 与「自动进 review 后 report 仍可接收」的规则；`accept-handoff-decoupling-contract-patch.md` 删除指挥官验收工具与设置项（`review→done` 只接受 `user_accept`），并把 `[task-unblocked]` 从「accept 后」解耦为未终结后继通用通知（交接说明汇总 `acceptNote`/`reportSummary`，已开工下游用 `[task-handoff]` 补投）；与本文冲突处以补丁文档为准。
> 范围：**单任务状态机、工具语义、依赖编排、看板与验证**。
> 不在范围：Task Group / 子任务 / 单任务并行多工作区（仅保留讨论稿，见旧文档 §13）；无人值守全自动；多确认卡。
> 吸收来源：DSH **0.2.2-rc.3** 的 Agent Team 任务模型（`@deepseek-ai/dsh-agent-team` / `@deepseek-ai/dsh-tool-agent-team`）中可复用的纪律：action enum、`expectedRevision` CAS、`commander_task_get`、派生 `ready`、任务记录单一通用 mutator、不自动启动。

---

## 0. 一页结论

1. **状态枚举不变**：继续用 9 个状态 `draft / proposed / queued / running / blocked / review / done / cancelled / archived`。用户口径的「待派发」「待运行」「运行中」「待验收」「已验收」全部有对应状态，问题只在看板合并显示和写入口失守。
2. **看板五列**（2026-12-03 调整）：待派发 / 运行中（含 queued，卡片标「排队中」）/ 受阻 / 待验收 / 已验收；取消/归档放回收站。状态枚举与迁移不变。**不再提供通用状态拖拽**。
3. **状态推进由 commander 工具 + Host 事件完成**：
   - `commander_task_dispatch`：派发、续派、spawn 失败；
   - `turn/start`：机械进入 `running`；
   - `commander_task_report`：进入 `review`；
   - `commander_task_update(action=...)`：元数据、受阻、取消、恢复；
   - 人专用路由：`accept / archive / restore / cancel`。
4. **`commander_task_update` 彻底收窄**：不再接受裸 `status`，改为 action enum；**正常路径**不再写 `proposed/queued`，也不从非 `blocked` 状态写 `review/running`；`recover` 仅从 `blocked` 写 `proposed/review/running`。`commander_task_dispatch` 是进入「待派发/待运行」的唯一入口，`commander_task_report` 是进入「待验收」的唯一正常入口。
5. **吸收 DSH**：`commander_task_update` 必带 `expectedRevision`；新增只读 `commander_task_get`；依赖用 `dependsOn` + 派生 `ready`；Host 只校验和提醒，**不自动派发、不自动改依赖任务状态**。
6. **依赖编排（阶段 B）**：`dependsOn` DAG；`commander_task_dispatch` 拒绝未满足依赖；可派发的后继由 `[task-unblocked]` 提醒（2026-12-09 起不再只由 accept 触发；验收/报告的交接材料可用即触发），就绪队列一次提醒一个，避免单确认卡被顶掉；已开工的未终结后继用 `[task-handoff]` 补投交接说明。
7. **不做 Task Group**：单任务跨工作区只支持**顺序多轮**；并行多工作区/子任务留给后续讨论稿，不进入本期实现。

---

## 1. 范围与非目标

### 1.1 本期范围

- 单任务状态机与迁移校验。
- 看板五列、文案、详情抽屉、取消/归档/恢复/验收入口。
- 工具语义收口：`commander_task_create` / `commander_task_get` / `commander_task_list` / `commander_task_update` / `commander_task_dispatch` / `commander_task_report`。
- 任务间依赖：`dependsOn`、`ready`、派发守卫、验收后提醒、就绪队列。
- 现有 7 张表不变；只给 `TaskRecord` 加可选字段。

### 1.2 明确不做

- **Task Group / 子任务 / 父子容器**（仅讨论，不实现）。
- 单任务**并行**派发到多个工作区（顺序跨工作区仍可用多轮派发）。
- 无人值守全自动执行、scheduler、自动派发依赖任务。
- 多确认卡/批量确认。
- owner/claim、write scope、worktree 隔离（这些属于 DSH Team 的模型，不搬进 commander）。
- 审批/提问进任务状态。
- 新增表、事件表、投影、回放。

---

## 2. 状态定义

| 内部状态 | 用户名称 | 语义 | 看板列 |
|---|---|---|---|
| `draft` | 建任务／草案 | 已建卡，尚未发起派发 | 待派发 |
| `proposed` | 待派发 | 已发起派发，等待确认或派发落地 | 待派发 |
| `queued` | 待运行 | 派发已落地（会话 + link + brief），等待 `turn/start` | 运行中（「排队中」标记） |
| `running` | 运行中 | 工作会话已开始回合；包含回合之间 | 运行中 |
| `blocked` | 受阻 | 异常：spawn/投递失败、无进展、人工受阻 | 受阻 |
| `review` | 待验收 | 报告已整理，等待人验收 | 待验收 |
| `done` | 已验收 | 人验收通过 | 已验收 |
| `cancelled` | 已取消 | 人/指挥官取消 | 回收站 |
| `archived` | 已归档 | 封存 | 回收站 |

**不变量**

1. `done` 只能从 `review` 进入，且只能由人通过 `POST /accept` 触发。
2. `review` 至少 1 条 acceptance。
3. `queued` 必须有 `primarySessionId`，且由 `commander_task_dispatch` 写入。
4. `blocked` 必须有 `block.reason`。
5. 终态 `done/cancelled/archived` 只能走专用出口（archive/restore）；工具不能写。
6. 一个任务同一时刻只有一个当前轮主会话；同一会话可被多个任务顺序 attach（占用方已 review/空闲）。若会话已有其它 `queued/running` 任务，dispatch 必须拒绝 attach（`invalid_target`），不得依赖 prompt queue 硬塞；`sessions` link 只存最后一个任务，完成回报按 prompt/turn 归属（2026-12-03）。
7. 状态迁移只更新任务记录一条，追加 timeline；不写事件表/投影。
8. 任何任务状态变化都必须经统一迁移入口；新增写入口必须先改本文。

---

## 3. 迁移矩阵与唯一写入者

`H` = Host 事件副作用，`C` = commander 工具，`U` = 人专用路由。表里只列**允许**的边；未列出的边一律禁止。

| From → To | 唯一入口 | 守卫/副作用 |
|---|---|---|
| `draft → proposed` | `commander_task_dispatch`（首次确认） | 无 pending decision；写 pending decision + timeline |
| `draft → queued` | `commander_task_dispatch`（autoDispatch） | spawn 成功；写 session/link/round |
| `proposed → queued` | `commander_task_dispatch`（确认/自动） | spawn 成功 |
| `review → queued` | `commander_task_dispatch`（续派） | round+1；上轮验收进历史；当前验收/报告/材料清空 |
| `queued → running` | `turn/start` | link 轮次匹配；清 block；状态真变化时写 timeline |
| `blocked → running` | `turn/start`（仅机器 block：`report_blocked`/spawn 失败）；`commander_task_update(action=recover, to=running)` | 人工 block（`code='manual'`）只能 recover；必须有 `primarySessionId` |
| `queued → review` | `commander_task_report(delivered/partial)` | 报告先于 turn/start 的竞态兜底；acceptance≥1 |
| `running → review` | `commander_task_report(delivered/partial)` | 当前轮；acceptance≥1 |
| `blocked → review` | `commander_task_report`；`commander_task_update(action=recover, to=review)` | recover 需 acceptance at least 1 |
| `draft/proposed → blocked` | `commander_task_dispatch`（spawn 失败）；`commander_task_update(action=block)`；`POST /pause`（人） | 必须带 reason；手动 block 写 `code='manual'` |
| `queued/running → blocked` | `commander_task_report(blocked)`；`commander_task_update(action=block)`；`POST /pause`（人） | 必须带 reason；先停 queued/running 会话，失败不落状态；手动 block 写 `code='manual'` |
| `review → blocked` | `commander_task_dispatch`（续派 spawn 失败） | 必须带 reason；round 不变 |
| `blocked → proposed` | `commander_task_update(action=recover, to=proposed)` | 仅 `round===1` 且无 acceptanceHistory |
| `review → done` | `POST /accept`（人） | 只能人；幂等 |
| `draft/proposed/queued/running/blocked/review → cancelled` | `commander_task_update(action=cancel)`；`POST /cancel`（人） | 先停 queued/running 会话；失败不落状态；清 pending/block；通知依赖它的任务 |
| `review/done/cancelled → archived` | `POST /archive`（人） | 写 `archivedFrom`；清 pending；`review` 来源通知依赖它的任务（`cancelled` 来源已在取消时通知，不重复） |
| `archived → draft/review/done` | `POST /restore`（人） | 按 `archivedFrom`；cancelled 来源回 draft；清 `archivedAt` |
| `cancelled → draft/proposed/review` | `POST /restore`（人） | 按 `cancelledFrom` 回 `draft/proposed/review`；`queued/running/blocked` 与历史缺省回 `draft`；清 `cancelledFrom`/`pendingInstruction`/`dependencyNotifiedAt`；恢复后按现有依赖判定重算下游（取消时视为满足的边重新变为未满足/等待，Host 不改下游状态） |

### 3.1 `commander_task_update` 允许的 action（不直接写 status）

| action | 允许来源 | 字段 | 副作用 |
|---|---|---|---|
| `edit` | `draft/proposed/queued/running/blocked/review` | `title?/priority?/progress?/requirement?` | 只改元数据；追加 timeline（`requirement` 见 `task-requirement-contract-patch.md`） |
| `set_dependencies` | `draft/proposed/blocked(round=1)` | `dependsOn[]` | 校验 DAG/终态（同 commander_task_create）；清 `dependencyNotifiedAt`；不放行 queued/running/review |
| `block` | `draft/proposed/queued/running` | `reason`；`keepSession?` | 默认先停 queued/running 会话，失败不落状态；写 `block{reason,code:'manual',since}`；timeline 记「已停止 N 个关联会话」；`keepSession=true` 只标注不停会话 |
| `cancel` | 任何非终态 | — | 先停会话（成功后 link.status=idle）；清 pending/block；追加 timeline |
| `recover` | 仅 `blocked` | `to: proposed/review/running` | 清 block；to=proposed 仅 round1；to=review 需验收≥1；to=running 只改状态，不唤醒/不投递会话 |

**`commander_task_update` 不允许**：写 `draft/queued/done/archived`；从非 `blocked` 状态写 `proposed/review/running`；无 `expectedRevision` 的写入。

> 2026-12-14：`recover` 仍仅支持 `blocked`；回收站 `cancelled` 的恢复走人专用 `POST /restore`，不扩展 `commander_task_update` action（恢复活跃态属于人操作，模型工具不写终态恢复）。

---

## 4. 状态转移图

> 实线 = 正常推进；虚线 = 异常/恢复/人专用。边标签是唯一入口。看板没有通用状态拖拽；人只有 accept/archive/restore/cancel。

### 4.1 主链路 + 续派 + 验收

```mermaid
flowchart LR
  START([开始]) -->|commander_task_create| D[draft]
  D -->|commander_task_dispatch<br/>首次确认| P[proposed]
  D -->|commander_task_dispatch<br/>autoDispatch| Q[queued]
  P -->|commander_task_dispatch<br/>确认/自动| Q
  Q -->|turn/start| R[running]
  Q -->|commander_task_report<br/>no_progress| R
  R -->|commander_task_report<br/>delivered/partial| V[review]
  Q -->|commander_task_report<br/>报告先到| V
  V -->|commander_task_dispatch<br/>续派| Q
  V -->|accept 人| DONE[done]
```

### 4.2 受阻与恢复

```mermaid
flowchart LR
  D[draft] -.->|commander_task_dispatch spawn 失败<br/>commander_task_update block| B[blocked]
  P[proposed] -.->|commander_task_dispatch spawn 失败<br/>commander_task_update block| B
  Q[queued] -.->|commander_task_report blocked<br/>commander_task_update block| B
  R[running] -.->|commander_task_report blocked<br/>commander_task_update block| B
  V[review] -.->|commander_task_dispatch 续派失败| B

  B -.->|turn/start / commander_task_report no_progress<br/>commander_task_update recover to running| R
  B -.->|commander_task_update recover to proposed<br/>仅 round 1| P
  B -.->|commander_task_report / commander_task_update recover to review<br/>需 acceptance at least 1| V
```

### 4.3 取消 / 归档 / 恢复

```mermaid
flowchart LR
  D[draft] -.->|commander_task_update cancel / 人工取消| C[cancelled]
  P[proposed] -.->|commander_task_update cancel / 人工取消| C
  Q[queued] -.->|commander_task_update cancel / 人工取消| C
  R[running] -.->|commander_task_update cancel / 人工取消| C
  B[blocked] -.->|commander_task_update cancel / 人工取消| C
  V[review] -.->|commander_task_update cancel / 人工取消| C

  V -.->|archive 人| A[archived]
  DONE[done] -.->|archive 人| A
  C -.->|archive 人| A

  A -.->|restore 人<br/>legacy / cancelled 来源| D
  A -.->|restore 人<br/>原状态 review| V
  A -.->|restore 人<br/>原状态 done| DONE

  C -.->|restore 人<br/>cancelledFrom=draft / queued·running·blocked / 历史缺省| D
  C -.->|restore 人<br/>cancelledFrom=proposed| P[proposed]
  C -.->|restore 人<br/>cancelledFrom=review| V
```

---

## 5. 工具契约

### 5.1 工具面

| 工具 | 类型 | 职责 |
|---|---|---|
| `commander_task_create` | 写 | 建 `draft`；可带 `dependsOn` |
| `commander_task_get` | 读 | 取单条最新任务（version/status/ready/waitingFor/block） |
| `commander_task_list` | 读 | 任务查询：状态/时间/标题过滤 + 分页 + 计数（见 §5.8） |
| `commander_workspace_list` | 读 | 已启用工作区目录（只读；派发目标） |
| `commander_workspace_update` | 写（摘要） | 工作区摘要（与设置页同一字段）；不动白名单/能力策略（见 §5.9） |
| `commander_session_list` | 读 | 指定工作区的根会话列表（只读；attach 目标） |
| `commander_task_update` | 写（action） | 元数据、依赖、受阻、取消、恢复；**任务记录唯一通用编辑入口** |
| `commander_task_dispatch` | 写（领域动作） | 派发/续派；写 `proposed/queued/blocked(spawn失败)` |
| `commander_task_report` | 写（领域动作） | 整理报告/验收；写 `review/blocked/running(no_progress)` |
| `commander_task_steer` | 会话（不写任务） | 向 running 工作会话追加补充指令（`agent.steer` next-step 安全点）；不推进状态、不替代 report/续派；见 `steering-contract-patch.md` |
| 人路由 | 写（人） | `accept/archive/restore/cancel`；不接受模型调用 |

原则：任务记录写入分两类——**通用编辑**（`commander_task_create`/`commander_task_update`）与**领域动作**（`commander_task_dispatch`/`commander_task_report`，各自只写自己拥有的状态）；所有写入都经统一迁移服务，不存在第三个通用 status 写入口。`commander_task_steer` 不属于任务写入，不改变 §3 迁移图。

### 5.2 `commander_task_create`

参数：`title`（必填，动作：动词开头）、`goal`（必填）、`requirement?`（归属：单值名词短语，≤80，见 `task-requirement-contract-patch.md`）、`workspaceId?`、`priority?`、`commandId?`、`dependsOn?: string[]`（≤20）。

- 校验 `dependsOn`：任务存在、非自身、无重复、无环；不要求依赖已完成（允许排期），但**不得指向 `cancelled` 或非 done 的 `archived`**（永远无法满足）。`done` 或 `archivedFrom='done'` 视为已满足。
- 输出：`{ taskId, status:'draft', version, dependsOn, waitingFor, gatingWaitingFor, dependencyEdges, ready }`。
  `waitingFor` 是物理口径（画图/兼容），`gatingWaitingFor` 是按边档位门控后真正拦派发的依赖；
  `dependencyEdges[]` 为逐边 `{taskId, mode:'done'|'report', explicit, state}`。与 `commander_task_get` 同形。

### 5.3 `commander_task_get`

参数：`taskId`。

输出（紧凑 JSON）：`id, version, title, goal, requirement?, status, round, workspaceId, priority, dependsOn, waitingFor, gatingWaitingFor, dependencyEdges, ready, primarySessionId?, acceptance, acceptanceHistory?, reportSummary?, pendingInstruction?, block?, pendingDispatch, reportPending, acceptanceCount, evidenceInsufficientCount, capabilityNeeds, capabilities?, updatedAt`。

`reportSummary` 内含可选 `conclusionTags: Array<{text, tone}>`（≤5、每条 ≤16 字；2026-12-25 加法，见 `conclusion-tags-contract-patch.md`）；快照 `TaskView`（`GET /commander/state` + SSE `task.updated`）另暴露 `conclusionTags?` 与 `reportOutcome?`。
review 卡另投影可选 `roundStartedAt` / `roundEndedAt`（最后一轮开始/结束，2026-12-25 加法，无 DDL；见 `round-time-contract-patch.md`）；旧 Host 缺省时 Client 回退旧单时间。
v0.5.36 起，运行态（`queued`/`running`/`blocked`）只投影 `roundStartedAt`（当前轮开始；不投影 `roundEndedAt`），口径同 review 的 `roundStartOf`；draft/proposed/done/cancelled/archived 仍不投影。
`output.schema` 与返回体必须逐字段一致（`additionalProperties:false`）：DSH 运行时在 execute 之后校验，
多一个未声明字段或少一个必填字段都会把整次调用判成「must match exactly one oneOf branch (matched 0)」，
此时写入已发生但调用方拿不到结果（v0.3.20 事故，见 `docs/validation/tool-output-schema-hotfix-2026-12-10/`）。

用途：**任何 `commander_task_update` 前先取最新 `version`**，作为 CAS 前置。

### 5.4 `commander_task_update`

参数：

```json
{
  "taskId": "task_…",
  "expectedRevision": 12,
  "action": "edit|set_dependencies|block|cancel|recover",
  "title": "…",
  "priority": "low|normal|high|urgent",
  "progress": { "label": "…", "pct": 0.5 },
  "reason": "…",
  "keepSession": false,
  "dependsOn": ["task_a", "task_b"],
  "recoverTo": "proposed|review|running"
}
```

规则：

- `expectedRevision` **必填**；不等于当前 `version` → `task_stale_revision`，不落盘。
- 动作字段按 action 严格校验；无关字段拒绝。
- 有 pending decision 的任务，`edit/set_dependencies/block/recover` → `conflict('pending_dispatch')`；只有 `cancel` 会使 pending 失效。
- `block` 默认先停 queued/running 工作会话，失败返回 `delivery_failed` 且不落状态；`keepSession=true` 只标注；`block.code='manual'` 只能 recover。
- `recoverTo=running` 要求 `primarySessionId` 存在，否则 `precondition`；`recoverTo=review` 要求 `acceptance≥1`；`recoverTo=proposed` 仅 round1；to=running 只改状态，不唤醒/不投递会话。
- 输出：`{ taskId, status, version }`；Host 广播 `task.updated` + `tasks.changed`。
- **不再接受裸 `status`**。

### 5.5 `commander_task_dispatch`

保留现有语义：首次恒 `needs_confirmation`（除非 `autoDispatch` 门控通过）；确认带 `decisionId + confirmTarget + requestId`。

派发消息（2026-11-26 起，见 `dispatch-prompt-passthrough.md`）：工作会话首条消息 = `prompt` 参数原文，由指挥官自己写；首次调用必填，确认调用可省略（复用确认卡里保存的同一份，传了则以新传入为准）。Host **零拼接、零 trim、零截断**，模板（标题/目标/验收提示/约束/上轮结论）全部删除；`instruction` 参数移除。`userRequest` 仍只做展示/审计。

在创建 decision 之前新增守卫：

1. 任务状态 ∈ `{draft, proposed, review}`；否则 `task_state`。
2. `dependsOn` 未全部满足 → `rejected(code='dependency_unmet', message=缺失 id)`，**不生成确认卡**。
3. 另一个任务已有未决确认 → `rejected(code='pending_dispatch_exists')`；同一任务重试仍允许覆盖旧决策。
4. 任务有 pending decision 时，只允许同任务重试；其它任务拒绝。
5. `prompt` 为空/缺省（首次调用；确认调用回退确认卡里的那份）→ `rejected(code='invalid_prompt')`，不建卡、不派发。

确认路径在写循环内重读 `status/round/dependsOn`，避免与 accept/cancel/编辑竞态；spawn 失败写 `blocked` 时带 reason 并重试 version。

### 5.6 `commander_task_report`

- 来源仅 `queued/running/blocked`；其它状态 → `invalid_status`。
- 当前轮主会话校验保持现状；`acceptance` 为空时不能进 `review`。
- 目标：`review`（delivered/partial）、`blocked`（blocked）、`running`（no_progress）；从 `blocked` 离开到 `review/running` 时清 `block`。
- 写入后重算该任务的 `ready`？done 档下游仍等验收；**report 档边在 delivered 时开闸**（见
  `dependency-gate-contract-patch.md`；2026-12-09 决策取代本行旧口径），由通知服务重推下游。
- 不写 `proposed/queued/done/archived`。
- 可选 `conclusionTags:[{text,tone}]`（≤5、每条 ≤16 字，tone=positive|neutral|warn|risk）：归一化后随 `reportSummary` 落库（挂在同一对象内 → 下一轮 dispatch 随摘要归档进 `acceptanceHistory`、当前清空）；超限截断，不拒绝报告。详见 `conclusion-tags-contract-patch.md`。

### 5.7 人专用路由

| 路由 | 迁移 | 守卫 |
|---|---|---|
| `POST /commander/tasks/:id/accept` | `review→done` | status=review；幂等；写 timeline；使该任务未决确认失效 |
| `POST /commander/tasks/:id/archive` | `review/done/cancelled→archived` | 先停该任务 queued/running 会话；失败不归档 |
| `POST /commander/tasks/:id/restore` | `archived→archivedFrom`；`cancelled→cancelledFrom` 映射目标（draft/proposed/review；queued/running/blocked/历史缺省回 draft） | 仅 `archived`/`cancelled` 可恢复，其他状态 409；清 archivedAt/cancelledFrom/pending/dependencyNotifiedAt；保留 goal/dependsOn/round/acceptance/acceptanceHistory；`cancelled` 恢复后清下游 dependencyNotifiedAt 并提醒已开工下游（不改下游状态）；重复恢复/非回收站恢复 conflict |
| `POST /commander/tasks/:id/cancel` | 非终态→cancelled | 先停会话；失败不取消；清 pending/block；成功后 link.status=idle |
| `POST /commander/tasks/:id/pause` | `running/queued→blocked`；`blocked` 仅补停会话 | 先停会话；失败不落状态；写 `block.code='manual'`；timeline 记停止数 |

看板 `PATCH /board/tasks/:id` **只保留 priority/title/requirement**；`status` 字段一律 400/409，不再接受拖拽改状态。

### 5.8 只读查询工具（2026-11-23 增补）

三个只读工具，同指挥官会话作用域，全部不写盘：

| 工具 | 入参（要点） | 出参（要点） |
|---|---|---|
| `commander_task_list` | `statuses?`、`includeArchived?`、`q?`、`searchIn?`、`timeField?`、`since?`、`until?`、`limit?`、`offset?` | `{total, offset, limit, returned, hasMore, nextOffset, now, counts, columns, pendingDispatch, tasks[]}`；行含 `version/round/dispatchable/waitingFor/blockReason/acceptanceCount` |
| `commander_workspace_list` | 无 | `{total, workspaces:[{id,name,path,summary,policy,sessionCount}]}`；**只出配置中已启用（allowed）的** |
| `commander_session_list` | `workspaceId`（**必填**，id/名称/路径或 cwd 子目录）、`q?`、`includeArchived?`、`since?/until?`、`limit?/offset?` | `{total, offset, limit, returned, hasMore, nextOffset, now, workspace, sessions[]}`；**只出根会话** |

约定：

1. **领域分离**：任务工具只出任务；派发所需的 `workspaceId` 来自 `commander_workspace_list`，attach 所需的 `sessionId` 来自 `commander_session_list`。任务行仅保留去规范化的 `workspaceName` 展示字段。
2. **时间参数是人类格式字符串**（`2026-10-12`、`2026-10-12 14:40`），不是 epoch；`since` 闭、`until` 开；`until` 只写日期 = 次日零点（含当天全天）；无时区按 Host 本机时区。
3. **默认隐藏回收站**：`statuses` 省略时为活跃 7 状态；`includeArchived: true` 才含 `cancelled/archived`，`total`/`counts`/`columns` 同步包含。
4. **固定排序**：任务 `createdAt` 倒序、会话 `lastActiveAt` 倒序，tie-break `id` 升序；不提供 `sort` 参数。
5. **根会话判据**：`isRootSession` = 非 `isChild`、无 `parentSession` 指针、非指挥官会话；工具与 `GET /commander/sessions` 共用同一谓词。
6. 每个工具的 `output.schema` 必须与真实返回逐字段一致（`additionalProperties: false`），`output.render` 是模型唯一可见内容。

完整设计（参数语义、渲染格式、字段清单、测试清单、待核实项）见 `task-query-design.md`。

### 5.9 工作区摘要写工具（2026-11-24 增补）

`commander_workspace_update`：指挥官维护工作区摘要，与设置页「工作区」里的「摘要」是**同一个字段**（`WorkspaceRecord.summary`），谁最后写谁生效。

| 项 | 规则 |
|---|---|
| 入参 | `workspaceId`（必填；id/名称/路径）+ `summary`（必填，0–500 字；首尾空白 trim；仅空白=清空） |
| 解析 | 在 registry ∪ stores 的工作区目录内解析；歧义 → `invalid_request`（列出候选 id）；不存在 → `unknown_workspace` |
| 写盘 | 只写 `summary` / `summarySource='model'` / `summaryUpdatedAt`（非空时）；`allowed`、`capabilityPolicy`、`name`、`path` 原样保留；已有记录用字段级原子读改写（不覆盖人类并发写入），无记录时按默认记录创建（`allowed=false`） |
| 出参 | `{workspaceId, name, summary, summarySource:'model', summaryUpdatedAt?}`；失败 `{ok:false, code, message}` |
| UI | 写入后 Host 广播整帧 `snapshot`（与 `PUT /commander/workspaces` 一致），设置页打开时同步显示 |
| 人改 | `PUT /commander/workspaces` 仍可改同一字段，`summarySource='manual'`；最后一次写入生效 |

- 不开放改 `allowed` / `policy`：白名单与能力策略仍是人专用设置。
- 摘要供 Jev 判定、`commander_workspace_list` 与设置页展示；工具只负责保存，不校验内容真伪。

---

## 6. 依赖与就绪提醒

### 6.1 数据

`TaskRecord` 新增：

```ts
/** 依赖的任务 id；全部 done（或 done→archived）才允许派发。≤20，禁止环。 */
dependsOn?: string[]
/** 最近一次成功投递 [task-unblocked] 的时间；仅提醒去重，不是就绪真相。已开工下游的 [task-handoff] 不写此字段。 */
dependencyNotifiedAt?: number
```

`ready(task) = task.status ∈ {draft, proposed} && dependsOn.every(dependencyMet)`。

```ts
function dependencyMet(dep: TaskRecord): boolean {
  return dep.status === 'done' || (dep.status === 'archived' && dep.archivedFrom === 'done')
}
```

`waitingFor(task) = dependsOn.filter(id => !dependencyMet(taskById(id)))`。

### 6.2 派发守卫

`commander_task_dispatch` 在创建 decision 前检查 `gatingMet(task)`（逐边档位：done 等验收；report 等
delivered 报告），**不是 `ready`**——续派时任务在 `review`，`ready` 为 false 但依赖可能已满足。
未满足 → `dependency_unmet`（文案带档位），不产生确认卡。任务保持原状态（`draft/proposed`），看板显示
逐边「等待验收/等待报告」chip。

### 6.3 交接材料就绪后的提醒

> **2026-12-09 解耦 + 两档门控**：触发来源不再只有 accept。`accept` 首次成功、或报告整理完
> （delivered/partial）都会产生交接材料；先给已开工的未终结后继补投 `[task-handoff]`，再把可派发的
> 后继入队。两档边（done/report）的放行判定见 `dependency-gate-contract-patch.md`；partial 不开闸。

`accept` **首次成功**（`duplicate=false`）后：

1. 找 `dependsOn` 包含该任务、且 `ready`、且状态为 `draft/proposed` 的后继任务；
2. 入就绪队列，按 `updatedAt` 排序；
3. **一次只投一条** `[task-unblocked]` 给 commander（避免全局单确认卡被顶掉）；
4. `commander_task_dispatch` 成功（或拒绝）后 pump 下一条；
5. 投递成功写 `dependencyNotifiedAt`；投递失败留在队列，下一次 accept/启动重试；
6. Host 重启时对 `ready && dependencyNotifiedAt===undefined` 的任务补一次。

`[task-unblocked]` 文本（2026-12-09 起按触发来源分句，并汇总**全部上游**的交接材料：`acceptNote` 优先、`reportSummary` 兜底）：

```text
[task-unblocked] taskId=<B> status=draft
上游已验收，依赖已满足。本任务可以派发。
交接说明（请原文写进下游任务下一次的 prompt）：
- 上游「A」（taskId=<A>）验收时留下的交接说明，第 1 轮：
<acceptNote.text>
请调用 commander_task_dispatch(taskId=<B>, requestId=<新ID>, prompt=<你写给工作会话的全文>) 派发。
首次仍走确认（或按 autoDispatch 配置自动派发）。本次只提醒，不改任务状态。
---
dependsOn=<A>
```

已开工的未终结后继（`queued/running/blocked/review`）不投 `[task-unblocked]`，改投 `[task-handoff]`（信息型、不要求派发、不写 `dependencyNotifiedAt`）：

```text
[task-handoff] taskId=<B> status=running
上游交接材料已更新；该下游已经开始，不要重复派发，也不要自行改它的状态。
交接说明（请原文写进下游任务下一次的 prompt）：
- 上游「A」（taskId=<A>）验收时留下的交接说明，第 1 轮：
<acceptNote.text>
请在下一次给该任务写 prompt（新的首派或续派）时把交接说明原文写进去；已开始的工作会话不会被撤回。
---
dependsOn=<A>
```

### 6.4 触发时机与依赖取消

就绪队列的 pump 时机：

- `accept` 成功（任务变成 `done`）——交接材料可用；
- 报告整理完（`reportSummary` 写入；下一张卡接入 `report` 档触发）；
- 已开工下游的补投独立于 pump（不占单确认卡）；
- `commander_task_update(set_dependencies)` 成功（可能把依赖改成全部满足）；
- `commander_task_update recover to proposed` 成功；
- `restore` 恢复为 `draft`；
- `commander_task_dispatch` 成功/失败后（派完一个，提醒下一个）。

**依赖被取消/归档（未验收）**：2026-12-09 决策 7 起，该边**视为已满足**：`cancel`/`archive` 后把因此
ready 的后继入队，`[task-unblocked]` 文案注明「上游已取消或归档，该依赖边视为已满足」；Host 仍不改后继状态。

**取消任务恢复（2026-12-14）**：`POST /restore` 把 `cancelled` 上游恢复为活跃态后，依赖判定仍按现有逻辑实时计算
（只有当前状态为 `cancelled`/`archived` 才视为满足），因此该边重新变为未满足；Host 清下游 `dependencyNotifiedAt`
（避免再次就绪后不再提醒），对已开工下游补投 `[task-upstream-reopened]`，并把恢复任务自身可能重新 ready 的情况
交 `afterTasksChanged` 重算。依赖数据（`dependsOn`/`unlock`）语义不变；下游状态不改；派发确认路径仍重读门控并拒绝
`dependency_unmet`。
report(blocked) 的受阻通知改用 [task-dependency-blocked]（见 `dependency-gate-contract-patch.md`），
上游返工时已开工下游收 `[task-upstream-reopened]`。

```text
[task-dependency-blocked] taskId=<B>
依赖任务 A（taskId=<A>）已取消/归档（未验收），B 的依赖不会自动满足。
请决定：取消 B、修改依赖，或新建替代任务；Host 未改动 B 的状态。
---
dependsOn=<A>
```

### 6.5 单确认卡

全局仍只允许一条未决 `pendingDispatch`：

- 另一个任务已有未决确认 → `pending_dispatch_exists`，不覆盖旧卡；
- 同一任务重试允许覆盖；
- fan-out 场景按「确认 B → 再派 C」顺序推进；不要求同一刻启动。

### 6.6 不做自动启动

- `ready` 只用于判定可派发/可提醒；
- Host **不自动** `commander_task_dispatch`、不自动改后继状态；
- commander 收到提醒后自己调 tool；
- 将来要做无人值守，复用 `readyTasks()` 纯函数 + `dispatchTask()` 服务，加 opt-in 策略/触发源即可，不改 `dependsOn`、不改状态机。

---

## 7. Host 统一迁移服务

新增 `src/host/tasks/state-machine.ts`（零依赖纯函数 + 一个写入口）：

```ts
export type TransitionActor =
  | 'host_dispatch' | 'host_turn'
  | 'commander_tool' | 'user_accept'
  | 'user_archive' | 'user_restore' | 'user_cancel'

export interface TransitionContext {
  actor: TransitionActor
  acceptanceCount?: number
  hasPrimarySession?: boolean
  blockReason?: string
  round?: number
  hasAcceptanceHistory?: boolean
}

export function checkTransition(task: TaskRecord, to: TaskStatus, ctx: TransitionContext):
  | { ok: true }
  | { ok: false; code: 'task_state' | 'invalid_status' | 'precondition'; message: string }
```

职责：

1. 查迁移图 + actor 权限；
2. 执行守卫：review 验收≥1、queued 有 session、blocked 有 reason、blocked→proposed 仅 round1、done/archived 只走专用 actor；
3. 输出效果：`clearBlock`、`clearPendingInstruction`、`stampArchivedFrom`、`archiveAcceptanceHistory`、`timelineType`；
4. 所有写入口调用它，不再各自 `if`。

改造点：

| 文件 | 改动 |
|---|---|
| `src/host/schema.ts` | `dependsOn`/`dependencyNotifiedAt`/`archivedFrom`；迁移表；校验器 |
| `src/host/tasks/state-machine.ts` | 迁移检查、守卫、效果 |
| `src/host/tasks/actions.ts` | `accept` 走迁移 + 触发解锁提醒 |
| `src/host/board/service.ts` | 状态 PATCH 移除；archive/restore 走迁移；写 `archivedFrom`；清 archivedAt |
| `src/host/tools/index.ts` | `commander_task_get`；`commander_task_update` action/CAS；`commander_task_dispatch` 守卫；`commander_task_report` 来源守卫 |
| `src/host/dispatch/service.ts` | 依赖/单卡守卫；确认写循环重读 status/round/deps；spawn 失败重试 |
| `src/host/trigger/status.ts` | queued/blocked→running 走迁移；清 block；状态变化写 timeline |
| `src/host/api/routes/handlers.ts` | 新增 `/cancel`；accept/archive/restore 校验；board PATCH 只留 priority/title/requirement |
| `src/client/board.ts` / `BoardPage.tsx` / `locales.ts` / `styles.ts` | 五列、无拖拽、取消按钮、依赖 badge、抽屉五段、中英文案 |

---

## 8. 看板与文案

### 8.1 五列

> 2026-12-03 用户决策：queued 并入「运行中」列展示（卡片加「排队中」标记），状态机、dispatch 与存储结构不变。详情页仍按「待运行」表达，避免误报为已在跑。

| 列 | 状态 | 卡片要点 | 操作 |
|---|---|---|---|
| 待派发 | `draft`、`proposed` | 草案 chip；待确认高亮；无卡提示「需重新发起派发」；依赖 badge「等待 A 验收」 | 取消；详情 |
| 运行中 | `running`、`queued` | queued 卡片带「排队中」徽标（仅 queued）；其余按运行中卡片呈现 | 取消；打开会话 |
| 受阻 | `blocked` | `block.reason` | 取消；详情 |
| 待验收 | `review` | 验收条数/证据不足；继续派发 badge | 验收通过/继续派发/归档/取消 |
| 已验收 | `done` | 验收时间；只读 | 归档 |
| 回收站 | `cancelled`、`archived` | 状态/归档时间 | archived/cancelled 可恢复（二次确认；cancelled 回取消前活跃态，历史回 draft） |

- **不做状态拖拽**；状态推进通过 commander 工具或人专用按钮。
- **列内排序（2026-12-10）**：待派发按 `createdAt` 降序；运行中/受阻/待验收/已验收按 `statusEnteredAt`（进入当前状态的时间）降序，
  同值退到 `createdAt` 降序再按 `id`。待报/未读变化不参与排序；回收站保持原状。见
  `board-status-entered-sort-contract-patch.md`。
- **活跃 7 状态口径（2026-12-14）**：`GET /commander/state`（含 SSE 首帧/轮询/重连）与 Client `state.tasks` 只包含
  `draft/proposed/queued/running/blocked/review/done`；`cancelled/archived` 只在回收站接口（`GET /commander/archive`）
  与 `counts`/`archiveSummary` 中。取消/归档成功（HTTP 响应或 `task.updated` 事件）立即从活跃列表移除；
  旧快照（`rev` 落后）不得覆盖本地更新状态。
- `board PATCH` 仅 priority/title/requirement；状态字段拒绝。
- 验收通过、归档、恢复、取消是看板按钮，不是拖拽。

### 8.2 文案

| key | 目标 |
|---|---|
| `task.status.draft` | 草案 |
| `task.status.proposed` | 待派发 |
| `task.status.queued` | 待运行 |
| `task.status.running` | 运行中 |
| `task.status.blocked` | 受阻 |
| `task.status.review` | 待验收 |
| `task.status.done` | 已验收 |
| `task.status.cancelled` | 已取消 |
| `task.status.archived` | 已归档 |
| `board.column.proposed` | 待派发 |
| `board.column.running` | 运行中 |
| `board.column.blocked` | 受阻 |
| `board.column.review` | 待验收 |
| `board.column.done` | 已验收 |
| `board.card.queued` | 排队中 |

英文同步：状态文案保留 `Draft / Pending dispatch / Waiting to run / Running / Blocked / Ready for review / Accepted / Cancelled / Archived`；看板列英文为 `Pending dispatch / Running / Blocked / Ready for review / Accepted`，queued 卡徽标为 `Queued`。

### 8.3 抽屉

进度五段：**待派发 → 待运行 → 运行中 → 待验收 → 已验收**；`blocked` 在「运行中」叠加受阻标记；`cancelled/archived` 显示终止标记。

抽屉增加：`dependsOn`/`waitingFor`/`ready`、`pendingDispatch`、`block.reason`、`version`（调试/审计用，可折叠）。

---

## 9. 与 DSH Agent Team 的取舍

| DSH 做法 | 是否吸收 | 在 commander 的落法 |
|---|---|---|
| 只有 create/update 写任务记录 | **部分吸收** | 吸收其**单一通用 mutator + action** 纪律：`commander_task_update` 是唯一通用编辑入口；`commander_task_dispatch`/`commander_task_report` 是受状态机约束的领域动作，不能当通用 status 写入口 |
| action enum 而非裸 status | **吸收** | `edit/set_dependencies/block/cancel/recover` |
| `expectedRevision` CAS | **吸收** | `commander_task_update` 必填；stale 明确报错 |
| `team_task_get` 单条读 | **吸收** | 新增 `commander_task_get` |
| `blockedBy` + 派生 `ready` | **吸收** | `dependsOn` + `ready`/`waitingFor`；语义等价 |
| readiness 不自动启动 | **吸收** | 只提醒，不自动 dispatch |
| 4 个任务状态 | **不吸收** | commander 需要执行生命周期，保留 9 状态 |
| owner/claim | **不吸收** | commander 的“执行者”是工作会话，不是 agent 树成员 |
| owner 自己 complete | **不吸收** | `done` 仅人 accept |
| 无 dispatch/会话 | **不吸收** | `commander_task_dispatch` 是 commander 的核心价值 |
| 单进程/共享 cwd/write scope | **不吸收** | commander 跨工作区/会话，隔离模型不同 |

---

## 10. 数据、兼容与迁移

### 10.1 `TaskRecord` 新增可选字段

```ts
dependsOn?: string[]          // ≤20，无环
dependencyNotifiedAt?: number // 仅提醒去重
archivedFrom?: TaskStatus     // archive 时记录，restore 用
cancelledFrom?: TaskStatus    // cancel 时记录，restore 用（2026-12-14）
```

`TaskStatus` 不变；不新增表；`TaskView` 增加 `version/dependsOn/waitingFor/ready/pendingDispatch`。旧记录缺省：

- `dependsOn = []` → `draft/proposed` 时 ready；
- `archivedFrom` 缺省 → restore 回 `draft`；
- `cancelledFrom` 缺省（历史取消记录）→ restore 回 `draft`；
- `dependencyNotifiedAt` 缺省 → 启动时补提醒。

### 10.2 破坏性变更

- `commander_task_update`：`status` 参数删除 → `action` + `expectedRevision`；prompt/工具 schema 必须同步。
- 新增 `commander_task_get`；`COMMANDER_TOOL_NAMES` 更新。
- `commander_task_dispatch` 新增 `dependency_unmet` / `pending_dispatch_exists` 错误。
- 看板 `PATCH status` 移除；新增 `POST /cancel`；client 改为按钮。
- 无数据迁移；旧任务可继续读写。

### 10.3 部署

- Host 改动 + 新增 `lib/` 文件：`pnpm --filter dsh-commander build`，用户重装 + 重启 DSH；
- Client 改动：build 后硬刷新；
- 不写 `~/.dsh`、不在 live 跑脚本；验证用一次性 `DSH_HOME`。

---

## 11. 实施顺序与测试

| 阶段 | 内容 | 预估 |
|---|---|---|
| A | 迁移表 + state-machine + schema 字段 + 纯函数测试 | 1d |
| B | commander_task_get + commander_task_update action/CAS + dispatch/commander_task_report 守卫 + 依赖/就绪队列 + accept 提醒 | 2–2.5d |
| C | 五列看板、无拖拽、取消/验收/归档按钮、依赖 badge、文案、抽屉 | 1d |
| D | 集成/e2e、文档、build | 1d |
| **合计** | | **5–5.5d** |

测试清单：

| 层 | 用例 |
|---|---|
| unit | 全迁移矩阵；actor 权限；review 验收、queued session、blocked reason、blocked→proposed round1；action 字段严格性；CAS stale |
| unit | `dependsOn` 自依赖/重复/环/不存在；`ready`/`waitingFor` 派生；dependencyMet 含 done→archived |
| integration | `commander_task_update` 不能从非 blocked 状态写 queued/proposed/review/running；`expectedRevision` 过期拒绝；pending 冲突 |
| integration | 看板 PATCH status 400/409；`/cancel` 先停会话，失败不落状态；accept/archive/restore 目标状态与 archivedAt |
| integration | dispatch：deps 未满足拒绝且无确认卡；另一任务 pending 拒绝；确认/accept 竞态不覆盖终态 |
| integration | accept A → `[task-unblocked]` B；多依赖最后一个 accept 才提醒且汇总全部上游交接材料；就绪队列一次一条；重复 accept 不重复提醒；下游已 running → `[task-handoff]` 补投；A 取消/非 done 归档 → `[task-dependency-blocked]`；改依赖后 ready 补提醒 |
| client | 五列分组/排序（queued 并入运行中）；无拖拽；依赖/待确认/排队中/继续派发 badge；取消按钮只对非终态；抽屉五段；locale 两份 |
| e2e | A→B→C；A→(B∥C)→D；顺序跨工作区多轮；`proposed→queued→running→review→done` 全链路 |
| 手动 | live：五列、依赖提醒、单确认卡、取消停会话、归档/恢复（含 cancelled 恢复二次确认） |

验收标准：

1. 五列可见，标签与用户口径一致；queued 在运行中列内标「排队中」；不能通过看板拖拽改状态。
2. 任何写入口无法产生 §3 之外的迁移；非法操作返回明确错误。
3. `commander_task_update` 只能 action，且 `expectedRevision` 过期不落盘。
4. `commander_task_dispatch` 是 `proposed/queued` 唯一入口；未满足依赖不生成确认卡。
5. `commander_task_report` 不能从 done/review/archived 回写。
6. `done` 仅人 accept；取消先停会话；block/archivedAt/pending 离开状态时清理。
7. 交接材料（验收/报告）就绪后只提醒 commander，不自动派发、不自动改后继任务状态；就绪队列不漏派；已开工下游只补投交接说明。
8. typecheck/test/build/client harness/对应 e2e 全绿。

---

## 12. 已定决策

| # | 决策 |
|---|---|
| 1 | 保留 9 状态，不新增状态；Task Group/子任务本期不做 |
| 2 | 看板五列（queued 并入运行中）；取消/归档进回收站 |
| 3 | 取消通用状态拖拽；人只保留 accept/archive/restore/cancel |
| 4 | `commander_task_update` 改 action enum + `expectedRevision`，不再接受 `status` |
| 5 | 新增只读 `commander_task_get`；`commander_task_list` 返回 version/ready |
| 6 | `commander_task_dispatch` 是 `proposed/queued` 唯一入口；`commander_task_report` 是 `review` 唯一正常入口 |
| 7 | 依赖用 `dependsOn`（等价 DSH `blockedBy`），派生 `ready`；不新增「等待依赖」状态 |
| 8 | 依赖任务不自动派发；交接材料就绪后提醒 commander（可派发 → `[task-unblocked]`，已开工 → `[task-handoff]`）；就绪队列一次一条 |
| 9 | 全局单 pending 确认卡；不同任务重复首派返回 `pending_dispatch_exists` |
| 10 | `dependsOn` 最多 20 个；深度/环路校验；不做跨任务组 |
| 11 | `done` 仅人；`archived` 仅人；工具不可写 |
| 12 | 不做无人值守全自动；保留 `readyTasks()` + `dispatchTask()` 扩展点 |
| 13 | 任务查询工具查询化：筛选/分页/计数，明细留给 `commander_task_get`；时间用人类格式；固定 `createdAt` 倒序；默认隐藏回收站（`includeArchived` 放开） |
| 14 | 工作区/会话查询从任务工具拆出：`commander_workspace_list` / `commander_session_list`；工作区只出已启用的 |
| 15 | `commander_session_list` 必须指定工作区（id/名称/路径/cwd），只出根会话（排除 subagent/teammate/指挥官） |
| 16 | `commander_task_list` 不再返回工作区目录；`pendingContinue` 在工具行里改名为 `pendingInstruction`（API `TaskView` 字段名暂不动） |
| 17 | 工作区摘要开放给指挥官写：与设置页同一字段，写 `summarySource='model'`；`allowed`/`policy` 仍人专用 |
| 18 | 回收站 `cancelled` 恢复走人专用 `POST /restore`（与 archived 共用）；记录可选 `cancelledFrom`；`commander_task_update` 不新增恢复 action（`recover` 仍仅 blocked）；恢复后按现有依赖判定重算下游、清 stale 提醒并保留原字段 |

---

## 13. 后续讨论（不进入本期）

- **Task Group / 子任务**：见 `task-state-machine-contract-patch.md` §13 的讨论稿；本期不实现。
- **单任务并行多工作区**：需要 Task Group 或 workstream 模型；本期只支持顺序跨工作区多轮。
- **无人值守自动执行**：未来可在 `readyTasks()` + `dispatchTask()` 上加 opt-in 策略和 scheduler，不改 `dependsOn`/状态机。
- **多确认卡/批量确认**：本期不做；单卡 + 顺序确认满足“可先后启动、能并行运行”。
