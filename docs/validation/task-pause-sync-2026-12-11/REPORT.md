# 人暂停任务的指挥官同步 · 修复与验收 · 2026-12-11（第 2 轮）

- 任务：`task_mxj338po1c345a`「补 会话停止后的指挥官注入」第 2 轮（设计更正）
- 现场：`task_mxj5qkfjc37903`——用户在任务卡点「暂停会话」→ 卡转 `blocked`（reason 用户暂停（看板））→
  指挥官没有收到任何注入（既无 `task-session-stopped`，也无 `task-status` 类同步）
- 用户口径更正：**人暂停任务也要同步给指挥官**，但**不立刻触发对话**，而是在下一轮对话开始时作为
  context 注入（与 `[task-status]` 同机制）
- 边界：只改通知/注入面；不把暂停当取消；不自动恢复/续派；不改状态机；未安装、未重启

## 1. 复现与定位结论（Fact）

**当前没有任何同步路径覆盖「人暂停」。**

调用链（修复前）：

1. 看板「暂停会话」→ `POST /commander/tasks/:id/pause` → `boardService.pauseTask`
   （`packages/dsh-commander/src/host/board/service.ts`）；
2. `pauseTask` 调 `performBlock(actor:'user_block')` → `transitionTask(running/queued → blocked)`，
   写 `block={reason:'用户暂停（看板）', code:'manual'}`；成功即返回；
3. `performBlock` 与 `pauseTask` **都没有调用 `reportStatusChange`**；
4. `[task-status]` 的 pending 只在 `accept` / `archive` / `cancel` 路径入队
   （`actions.ts#performAccept`、`board/service.ts#archiveTask/cancelTask`），因此
   `statusNotices.pending` 始终为空，下一轮 `agent/pre-step` 无内容可注入；
5. `[task-session-stopped]` 只在 `session-reconcile`（running→review 对账）触发，
   人暂停走 manual block，不经过对账——也不会发。

所以不是事件类型、状态过滤或去重键的问题，而是**上报点缺失**：`[task-status]` 的机制本来
就能覆盖它，只是 pause 从未上报。

隔离复现（修复前代码路径）：`tests/e2e/session-stopped-e2e.mjs` 的 T2 在上一轮只断言
「暂停不触发 `task-session-stopped`」；本轮新增「暂停 → 下一轮 `[task-status]`」断言，
旧代码下 pending 为空、计数为 0，会直接失败。

## 2. 修复（Fact）

- `packages/dsh-commander/src/host/board/service.ts#pauseTask`：`performBlock` 成功后上报
  `TaskStatusChange{from: 原状态, to:'blocked', cause:'pause', round, title}`；
  已是 `blocked` 的「只补停会话」不上报（没有状态变化）。
- `packages/dsh-commander/src/host/tasks/status-notices.ts`：
  - `TaskStatusChange` 增加可选 `cause:'pause'` / `round`；
  - 暂停条目文案：`「<标题>」taskId=… 第 N 轮：用户从看板暂停（运行中→受阻）；当前状态=受阻，可恢复运行。Host 不会自动恢复或续派。`
  - 静默头部改为「背景同步，不是新指令；不要因此额外行动」；
  - 单条暂停的预览标题用 `任务暂停 · 第 N 轮 · <任务标题>`；与其它变更合并时仍用 `看板状态` 标题；
  - 合并/恢复兜底：合并时仅在最终态仍是 `blocked` 保留 pause 标记；`reconcileWithTasks` 在任务
    已被恢复（非终态、不等于 from/to）时丢弃过期的「受阻」pending。
- `packages/dsh-commander/src/host/session/preview-title.ts`：新增
  `'task-paused': '任务暂停'` 与 `buildTaskPausedPreviewTitle()`。
- 不新增投递通道、不 followup、不设置定时器：仍走 `agent/pre-step`（下一轮第一个 step）。

## 3. 三条路径对照（Fact）

证据：`tests/artifacts/session-stopped/e2e/`（`06-pause-regression.json`、
`07-pause-next-turn.json`、`04-injection-event.json`、`REPORT.md`）。

| 路径 | 触发 | 注入 | 标题 | 状态语义 | 时机 |
|---|---|---|---|---|---|
| 人暂停（看板 pause / manual block） | `boardService.pauseTask` | `[task-status]`（`cause='pause'`） | `任务暂停 · 第 N 轮 · <标题>` | 受阻（可恢复，不自动恢复/续派） | **下一轮**第一个 `agent/pre-step` |
| 会话层停止/消失（对账补 review） | `session-reconcile` | `[task-session-stopped]` | `工作会话停止 · 第 N 轮 · <标题>` | 待验收 + 待报（是否产出需自行核对） | 对账补 review 成功后（下一次唤醒/下一轮） |
| 普通看板人工状态变更（accept/cancel/archive） | 人专用路由 | `[task-status]` | `看板状态 · <标题> <from→to>` | 终态/验收 | 下一轮；取消 running 例外立即 |

暂停注入实测（`07-pause-next-turn.json`）：

```
source.kind         = commander-task-status
source.previewTitle = 任务暂停 · 第 1 轮 · M1 e2e 任务
正文：
[task-status] 看板人工状态变更（背景同步，不是新指令；不要因此额外行动，按当前请求继续）
- 「M1 e2e 任务」taskId=task_mxj6drubeb5b80 第 1 轮：用户从看板暂停（运行中→受阻）；当前状态=受阻，可恢复运行。Host 不会自动恢复或续派。
---
count=1
```

- 暂停后立即检查：`commanderBusy=false`，durable 注入 **0 条**（不立刻唤醒）；
- 发下一条用户消息后：恰好 **1 条**，带上述标题与正文；
- 再发一轮：仍 **1 条**（去重）；
- 暂停后 `[task-session-stopped]` 计数不变（before=1 / after=1，第 1 轮的停止注入仍在）。

## 4. 改动文件

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/host/board/service.ts` | pause 成功后上报 `cause='pause'` 的状态变更 |
| `packages/dsh-commander/src/host/tasks/status-notices.ts` | pause 文案/标题/cause+round 合并与校正 |
| `packages/dsh-commander/src/host/session/preview-title.ts` | `任务暂停` 标题生成 |
| `packages/dsh-commander/tests/unit/status-notices.test.ts` | +4 条：暂停下一轮/合并/去重/恢复丢弃 |
| `packages/dsh-commander/tests/unit/preview-title.test.ts` | +1 条：任务暂停标题 |
| `packages/dsh-commander/tests/integration/m2-board.test.ts` | +1 条：真实 Host 装配 pause→下一轮注入、不立即唤醒、不重复 |
| `packages/dsh-commander/tests/e2e/session-stopped-e2e.mjs` | T2 增加暂停下一轮注入/标题/文案/去重断言；durable 读取兼容 user/message |
| `docs/architecture/task-status-notice-contract-patch.md` | 来源/格式/接线点 + §8 第 2 轮修订 |
| `docs/architecture/session-stopped-injection-contract-patch.md` | 明确暂停走 `[task-status]`、两条路径互不替代 |
| `docs/architecture/injection-preview-title-patch.md` | 标题表新增「人暂停」 |

## 5. 回归（Fact）

| 项 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `pnpm --filter dsh-commander typecheck` | PASS |
| 全量单测/集成 | `pnpm --filter dsh-commander test` | **1093/1093 PASS** |
| 构建 | `pnpm --filter dsh-commander build` | PASS（host + client + window） |
| 停止+暂停 e2e | `node packages/dsh-commander/tests/e2e/session-stopped-e2e.mjs` | **32/32 PASS** |
| 既有注入回归 | `node packages/dsh-commander/tests/e2e/m23-e2e.mjs` | **32/32 PASS**（2 INFO/UNVERIFIED） |
| 依赖/交接回归 | `node packages/dsh-commander/tests/e2e/handoff-e2e.mjs` | **48/48 PASS** |

## 6. 逐条验收

1. **复现与定位**：人暂停此前没有任何同步路径；根因是 `pauseTask` 未调用 `reportStatusChange`，
   `[task-status]` pending 从未入队（§1）。
2. **暂停发注入**：看板 pause → 任务 `blocked` → 下一轮对话开始收到 1 条 `[task-status]`（e2e T2）。
3. **不立刻触发**：暂停后 `commanderBusy=false`、durable 注入 0 条；只在下一轮 `agent/pre-step` 注入。
4. **文案**：背景同步/不是新指令 + 哪张卡（标题+taskId）+ 第 N 轮 + 由人暂停 + 当前状态=受阻 + 可恢复，
   且明确 Host 不自动恢复/续派。
5. **预览标题**：`任务暂停 · 第 1 轮 · M1 e2e 任务`（durable `source.previewTitle`；单条暂停专属，
   与其它变更合并时回落 `看板状态`）。
6. **不重复**：同一暂停事件只投一次（e2e 两轮后仍 1 条；单测去重；注入后重放不再入队）。
7. **与停止区分**：暂停不发 `[task-session-stopped]`；停止仍发 `[task-session-stopped]`
   （e2e T1 count=1 不受影响）。
8. **普通看板改状态仍发 `[task-status]`**：m23 32/32（accept/cancel/archive 静默注入不变）。
9. **不改状态机/审批/提问**：只加通知上报与文案；`blocked` 仍是 manual block，不自动恢复/续派；
   未触碰审批、提问、steering。

## 7. 残余风险 / 未做

- pending 仍是进程内内存（既有边界）：Host 重启会丢未注入的暂停同步；不新增存储表。
- 暂停后若在下一轮前任务又被恢复（recover），`reconcileWithTasks` 会丢弃这条 pending
  （不报与现状不符的「受阻」），符合现有校正口径。
- 本轮未安装、未重启 live（Desktop 仍 v0.3.31）；需发版/安装后由用户手动重启生效。
