# 回合结束自动进待验收 +「待报」标记 · 合同补丁 · 2026-12-09

- 状态：已定稿（下游实现依据）
- 范围：`dsh-commander` 的 Host 状态机/trigger/report/accept + Client 看板卡片徽标
- 上游：`task-state-machine-final.md`（九状态与迁移图）、`accept-handoff-contract.md`（验收权限）
- 不改：九状态枚举、五列泳道定义、验收权限（`done` 仍只能人 accept，或有未终结后继时指挥官 accept）、
  report 仍是整理报告/验收项的唯一入口

## 1. 问题

派发的工作会话 `turn/end` 后，任务仍停在 `running`（运行中泳道），要等指挥官调用
`commander_task_report` 才进 `review`。主对话的唤起依赖 turn/end 注入，中间存在一段
「会话已结束、看板看不出」的空窗。本补丁把**状态推进**与**报告整理**拆开：

- `turn/end` → Host 立即 `running → review`（待验收泳道），并打 `reportPending` 标记（看板显示「待报」）；
- `commander_task_report` 到达 → 清标记，卡片变成正常待验收；报告/验收项仍只由 report 写入。

## 2. 子状态与字段

`TaskRecord.reportPending?: { since: number; sessionId?: string }`

- 仅在 `status === 'review'` 且「回合结束自动进入」时存在；是 review 的子状态，不是第 10 个状态。
- 不改变五列归属（review 仍进「待验收」），不改状态计数口径（仍计 review）。
- 持久化在 `tasks` 表（per-record）；宿主重启后仍在。
- 对模型可见：`commander_task_get` 输出加法字段 `reportPending: boolean`（命令官据此判断「要 report」），
  工具描述与 report 的接收规则同步更新；`reportPending` 不进 `commander_task_list` 行（列表够用）。

## 3. 迁移图增量

| 边 | 新增 actor | 守卫 | 副作用 |
|---|---|---|---|
| `running → review` | `host_turn`（`commander_tool` 保留） | `host_turn` 允许 `acceptance` 为空（报告未整理）；其余 actor 仍要求 ≥1 条验收 | 写 `reportPending`；时间线「工作会话回合结束，自动进入待验收（待报告）」 |
| `review → blocked` | `commander_tool` | **仅当** `reportPending` 存在（自动进 review 后 report 报 blocked）；否则仍拒绝 | 清 `reportPending`；写 block（`code='report_blocked'`） |

所有**离开 review** 的迁移（`done / blocked / queued / cancelled / archived`）统一清 `reportPending`
（新增 effect `clearReportPending`），避免标记残留。

`host_turn → review` 的实际触发：工作会话 `turn/end` 且归属任务为 `running`。

- 归属：优先按 `trigger/attribution`（prompt rpcId → brief → 单活跃任务 → link）解析该回合的任务；
  只有 1 个 running 任务时直接用它（不读事件日志）。共用会话两卡时按 turn 归属，不会把 A 的回合记到 B。
- `turn/end` 时任务已是 `queued/blocked/review` 的不动（queued 等 turn/start 补 running；blocked 保持）；
- 任务终态（done/cancelled/archived）不参与。

## 4. `commander_task_report` 的接收规则

| 当前状态 | delivered / partial | blocked | no_progress |
|---|---|---|---|
| `queued` / `running` / `blocked` | 原行为：→ review（≥1 验收项） | → blocked（summary 为原因） | → running（机械回写） |
| `review` + `reportPending` | **接受**：写验收/摘要/材料，清 `reportPending`，状态保持 review | **接受**：转 blocked 并清标记 | **拒绝**（`invalid_request`）：已自动进待验收，`no_progress` 不适用，请用 delivered/partial/blocked |
| `review` 无标记（已整理过） | 原行为：拒绝 `invalid_status` | 拒绝 | 拒绝 |

- report 的绑定校验（session 必须属于该任务）、seq 窗口、验收项 ≥1、材料构建全部原样。
- report 拒绝时**不落任何状态**，`reportPending` 保留 → 可原样重试（不静默丢标记）。

## 5. 兜底矩阵（不许静默卡死）

| 情况 | 「待报」表现 | 清除方式 |
|---|---|---|
| report 延迟（指挥官稍后才整理） | 卡片停在待验收 + 「待报」；未读标记照常 | 下次成功 report 自动清 |
| report 调用失败（seq 越界 / 验收项缺失 / 会话不匹配等） | 「待报」保留，任务状态不变 | 按错误修正参数后重试 report |
| 会话异常结束但 `turn/end` 已发出 | 同正常结束：待验收 + 「待报」 | report(delivered/partial/blocked)；若 `[session-reply]` 注入失败，卡片「补投回报」可直接重发（`canRepairReply`/`repairTaskReply` 已把待报视为可补投） |
| 会话异常结束且 `turn/end` 未发出（进程崩溃等） | 2026-12-11 起：Host 对账补 `review + reportPending`（原「保持运行中」结论被 `session-stop-reconcile-contract-patch.md` 取代） | 指挥官照旧 `commander_task_report`；对账只是把丢失的 turn/end 补成同一目标态 |
| 回合结束后会话又起新回合 | 仍是待验收 + 「待报」（不来回翻状态） | 下一个成功 report 统一清 |
| 指挥官明确报 blocked | 清除标记并进「受阻」，附原因 | — |
| 人不想等报告、直接验收 | 允许 review→done（验收权限不变），时间线注明「报告未整理即验收」 | accept 时清标记 |
| 人取消/归档/续派 | 离开 review 一律清标记 | — |
| 宿主重启 | `reportPending` 持久化，重启后仍显示「待报」 | report / 验收 / 取消等 |

## 6. 界面

- 待验收卡在标题行徽标区新增「待报」（i18n `board.card.pendingReport`，tooltip
  `board.card.pendingReportHint` = 工作会话已结束，等待指挥官整理报告）。
- 视觉：胶囊徽标（与未读/待确认同形），用评审列色 + 淡底，和正常待验收卡可区分；未读标记保留。
- 不改卡片其余结构、三行栅格、chip 自适应、泳道与筛选。

## 7. 观测与测试

- 单测：trigger（turn/end→review+pending、共用会话归属、queued/blocked 不动）、状态机（新边/守卫/清标记）、
  report（四类 outcome 的接收/拒绝）、accept（带标记验收与清标记）、快照字段。
- 客户端：徽标渲染、i18n 两份字典、样式 tone。
- 证据：真实 client + 无头 Chrome 截图（待报卡与普通待验收卡同屏）。
