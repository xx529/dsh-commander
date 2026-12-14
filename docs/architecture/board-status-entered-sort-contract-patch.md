# 看板列内排序：按「进入当前状态的时间」· 合同补丁 · 2026-12-10

> 2026-12-14 修订：待验收「未读/已读」表已迁到 Host 单源 `config.boardRead`（见 `board-read-state-contract-patch.md`）；本文所述纯 Client `localStorage` 仅作旧 Host 降级保留。

- 状态：已定稿（实现与测试依据）
- 范围：`dsh-commander` Host 任务记录/状态机/API 投影 + Client 看板五列排序
- 上游：`task-state-machine-final.md`（九状态与迁移图）、`auto-review-contract-patch.md`（待报子态）
- 不改：九状态枚举与迁移图、派发门控、验收权限、回收站（`cancelled/archived`）排序、看板其他交互

## 1. 问题

此前五列统一按 `TaskView.createdAt` 升序（最早在上），`m2m3-contract-patch.md` §2.2 定案。
用户现要求：列内「最近发生」的卡在最上面，且待验收列的「待报」置位/清除、未读/已读变化都不能让卡片跳序。
`updatedAt` 不能当排序键：报告到达清「待报」、标题/优先级编辑都会改它。

## 2. 字段与写入口

`TaskRecord.statusEnteredAt?: number`（持久化在 `tasks` 表，per-record）：

- **含义**：任务进入当前状态的时刻（毫秒）。
- **唯一写入点**：`host/tasks/state-machine.ts` 的 `transitionTask`——每次真实状态迁移写 `statusEnteredAt = at`，
  与 `updatedAt/lastActivityAt` 同一次 CAS 落库。任务创建（`draft`）时写 `= createdAt`。
- **不写**：
  - `reportPending` 置位（随 `running → review` 迁移一起发生，时间即迁移时刻）与清除（同状态 report 整理，走普通 update）；
  - 未读/已读标记（纯 Client `localStorage`，从不写任务）；
  - 标题/优先级/需求编辑、依赖修改、续派批注、`lastActivityAt` 刷新等非状态写入。

覆盖的迁移（均在 `transitionTask` 内自动生效）：

| 场景 | 迁移 |
|---|---|
| dispatch | `draft/proposed → queued` |
| 开跑 | `queued → running`（含 `blocked → running` 自动恢复） |
| block | `* → blocked` |
| recover | `blocked → running/proposed/review` |
| report | `queued/running/blocked → review` |
| 人 accept | `review → done` |
| cancel | `* → cancelled` |
| 返工 | `review → queued` |
| 归档/恢复 | `* → archived`、`archived → draft/review/done` |

`TaskRecord.updatedAt` 仍按原语义更新，但**列内排序不再依赖 `updatedAt`**。

## 3. 存量迁移（回填）

旧记录没有 `statusEnteredAt`。Host 启动后异步执行一次 `backfillStatusEnteredAt`（`host/tasks/status-entered.ts`）：

- 只处理缺字段的记录；已有值绝不覆盖；二次启动为 no-op。
- 近似初始化规则：
  - `draft/proposed` → `createdAt`（待派发列本来就按创建时间）；
  - `review` 且带 `reportPending` → `reportPending.since`（正是进入待验收的时刻）；
  - 其余状态 → `updatedAt`（最后写入时间）。
- 回填不阻塞启动；回填完成前 API 投影用同一 `deriveStatusEnteredAt` 兜底，排序不空。
- **受影响的卡**：升级前已存在、且没有该字段的全部任务。待派发卡一次性的键是创建时间；待报卡是 `since`；
  其余卡一次性的键是升级时的 `updatedAt`，可能略晚于真实进入状态时刻（例如之后改过标题/清过待报），
  回填后冻结，不再随后续非状态写入变化，直到下一次真实状态迁移。

## 4. API 投影

`GET /commander/state` 的 `tasks[]` 与 SSE `task.updated` 共用 `buildTaskView`，新增必带字段：

```json
{ "statusEnteredAt": 1765000000000 }
```

值为 `task.statusEnteredAt ?? deriveStatusEnteredAt(task)`。`GET /commander/tasks/:id` 详情与
人专用动作（accept/cancel/archive/restore/pause）的 `task` 响应同样带该字段——Client 的动作响应会
`upsertTask` 整行覆盖，不带就会短暂丢掉排序键。旧 Client 忽略该字段不受影响。

## 5. Client 排序

`src/client/board.ts`：

- **待派发**（`draft + proposed`）：`createdAt` 降序；同值 `id` 升序。
- **运行中**（`queued + running`）/ **受阻** / **待验收** / **已验收**：
  `statusEnteredAt` 降序；同值退到 `createdAt` 降序，再按 `id` 升序。
- 待验收列不再「未读优先」：未读徽标保留，但**不参与排序**；待报徽标同理。
- 旧 Host 缺 `statusEnteredAt` 时：`draft/proposed` 退到 `createdAt`，其余退到 `updatedAt/lastActivityAt`，再按 `id`。
- 回收站页签保持现状：仍按归档时间（`updatedAt`）分月/日，同一天内 `createdAt` 升序。

## 6. 测试

- `tests/unit/status-entered.test.ts`：九条关键迁移逐个断言 `statusEnteredAt` 落成迁移时刻；同状态 no-op 与清「待报」不改它；
  回填规则/幂等；API 投影。
- `tests/unit/report-tool.test.ts`：report 清「待报」后 `updatedAt` 变、`statusEnteredAt` 不变。
- `tests/unit/auto-review.test.ts`：`turn/end` 自动进 review 时写入事件时刻。
- `tests/client/board.test.ts`：待派发按创建时间降序；其余列按进入状态时间降序；待报置位/清除与未读变化排序不变；
  同值兜底（创建时间降序 + id）在两次渲染中顺序一致。
