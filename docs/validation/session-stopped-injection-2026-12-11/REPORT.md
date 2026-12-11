# 工作会话停止后的指挥官注入 · 修复与验收 · 2026-12-11

- 任务：`task_mxj338po1c345a`「补 会话停止后的指挥官注入」第 1 轮
- 范围：只改**注入与通知面**（Host），不改审批/提问、不改状态机、不把「停止」当「取消」
- 用户实测背景：0.3.30 在任务卡里停止任务会话后，看板已转「待验收 + 待报」，
  指挥官对话没有收到 context 注入，也没人推进整理。
- 契约：`docs/architecture/session-stopped-injection-contract-patch.md`

## 1. 结论（Fact）

新增一种 commander 注入：

| 项 | 值 |
|---|---|
| 正文 marker | `[task-session-stopped]` |
| `source.kind` | `commander-task-session-stopped` |
| 预览标题 | `工作会话停止 · 第 N 轮 · <任务标题>`（`buildSessionStoppedPreviewTitle`） |
| 触发 | `session-reconcile.ts` 在 `running → review + reportPending` **成功之后** |
| 去重 | 状态迁移是唯一闸门 + notifier 按 `taskId+sessionId+round` 进程内去重 |
| 失败 | 只记 `onWarn`，不回滚对账、不重试风暴 |

文案明确以「背景同步 · 工作会话已停止（不是新的用户指令…）」开头，并给出四条可行动路径：
有产出 → `commander_task_report(delivered|partial)`；无产出 → 自动待报任务**不接受**
`outcome=no_progress`，用 `blocked` + 非空 summary 或先向用户报告；续派 →
`commander_task_dispatch`；取消 → 先问用户（不把停止当取消）。并要求指挥官主动问用户
「这张卡停了，要不要续派 / 记无产出 / 取消」。

## 2. 改动文件

Host：

- `packages/dsh-commander/src/host/tasks/session-stopped-notice.ts`（新增）：正文构造、最后可见回复、
  seq 窗口、预览标题、投递去重与失败降级。
- `packages/dsh-commander/src/host/tasks/session-reconcile.ts`：对账成功后调用
  `notifyStopped`（新增可选依赖），失败不影响对账。
- `packages/dsh-commander/src/host/session/preview-title.ts`：登记
  `'task-session-stopped': '工作会话停止'` + `buildSessionStoppedPreviewTitle()`。
- `packages/dsh-commander/src/host/index.ts`：装配 `createSessionStoppedNotifier`，
  经晚绑定 `notifyStopped` 接入 reconciler。

契约/文档：

- `docs/architecture/session-stopped-injection-contract-patch.md`（新增）
- `docs/architecture/session-stop-reconcile-contract-patch.md`（修订原「不注入」结论）
- `docs/architecture/injection-preview-title-patch.md`（标题表新增一行）

测试：

- `packages/dsh-commander/tests/unit/session-stopped-notice.test.ts`（新增，12 条）
- `packages/dsh-commander/tests/unit/session-reconcile.test.ts`（+4 条：通知一次/不重复/暂停不触发/通知失败不回滚）
- `packages/dsh-commander/tests/unit/preview-title.test.ts`（+1 条）
- `packages/dsh-commander/tests/integration/m2-board.test.ts`（+1 条：真实 Host 装配 + disposed → 注入 + 不重复）
- `packages/dsh-commander/tests/e2e/session-stopped-e2e.mjs`（新增，隔离真实 Host 对照 25 项）
- `packages/dsh-commander/tests/e2e/probes/m1-e2e-probe.mjs`（+ `/m1r/archive`、`/m1r/agent`、`/m1r/read` 测试路由）

## 3. 真实对照（隔离真实 Host + stub 模型）

`node packages/dsh-commander/tests/e2e/session-stopped-e2e.mjs` → **25/25 PASS**。
证据：`tests/artifacts/session-stopped/e2e/`（`02-before-stop.json`、
`03-after-stop.json`、`04-injection-event.json`、`05-after-second-boot.json`、
`06-pause-regression.json`、`REPORT.md`）。

场景不是人工塞数据：真实派发 → 真实工作会话回合 → `commander_task_report(blocked)`（机器 block）
→ `commander_task_update(recover, recoverTo=running)`（保留只改状态语义）→ 任务 running、
会话 idle；随后用 `workspaceRegistry.archiveSession(stopActivity=true)` **真实停止/归档工作会话**，
再重启 Host 触发 startup 对账（`reason=startup`，覆盖「会话消失 + 无 turn/end」的断链）。

### 3.1 停止前

`02-before-stop.json`：

- 任务 `status=running`，工作会话 `agent.found=true, status=idle`；
- 指挥官会话里 `[task-session-stopped]` 计数 = **0**。

### 3.2 停止后（durable `user/message`）

`04-injection-event.json`（从 `sessionQuery.readSession` 读取，重启后仍可读）：

```
source.kind        = commander-task-session-stopped
source.form        = notice
source.summary     = 工作会话已停止（背景同步）
source.previewTitle= 工作会话停止 · 第 1 轮 · M1 e2e 任务
source.requestId   = task-session-stopped-<taskId>-<sessionId>-1
```

正文（节选，完整见 artifact）：

```
<system-reminder>
[task-session-stopped] 背景同步 · 工作会话已停止（不是新的用户指令，不要把它当成继续执行的命令）
任务「M1 e2e 任务」（taskId=task_…）第 1 轮的工作会话 session-… 已不再执行回合，Host 没有收到回合结束事件（turn/end）。
Host 已把这轮补成「待验收 + 待报」（review + reportPending）；这是 Host 的对账结果，你不需要再改任务状态。
是否有产出需要你自行核对：Host 只看到「会话停止」，没有判断这一轮成功与否。
本轮最后可见回复（仅供参考，不代表一定有产出）：
HEAD-xxx…（1200 字符截断）
report 事件窗口参考：seqFrom=0 seqTo=19（仅供 commander_task_report 定位…）
下一步（只做其中一件；拿不准就先问用户）：
- 有产出：commander_task_report(… outcome=delivered|partial …)
- 无产出：自动待报任务不接受 outcome=no_progress；…
- 续派：commander_task_dispatch(…)
- 取消：这是人的动作，先问用户；…
请主动告诉用户：「这张卡停了，要不要续派 / 记无产出 / 取消」。
---
taskId=… sessionId=… round=1 reason=startup
</system-reminder>
```

停止后任务：`status=review`、`reportPending={sessionId: 工作会话}`，指挥官恰好收到 **1 条**。

## 4. 回归（Fact）

| 项 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `pnpm --filter dsh-commander typecheck` | PASS |
| 全量单测/集成 | `pnpm --filter dsh-commander test` | **1087/1087 PASS** |
| 构建 | `pnpm --filter dsh-commander build` | PASS（host + client + window） |
| 停止注入对照 | `node packages/dsh-commander/tests/e2e/session-stopped-e2e.mjs` | **25/25 PASS** |
| 既有注入回归 | `node packages/dsh-commander/tests/e2e/m23-e2e.mjs` | **32/32 PASS**（2 INFO/UNVERIFIED） |
| 依赖/交接回归 | `node packages/dsh-commander/tests/e2e/handoff-e2e.mjs` | **48/48 PASS** |

- **不重复注入**：e2e 重启 Host C 后仍为 1 条（`05-after-second-boot.json`）；单测
  「重复 notify 同 key 只投一次」「第二次对账已非 running 直接 skipped」；集成测试再次
  `session/disposed` 不新增。
- **看板暂停不误触发**：e2e T2 从 running + 会话 idle 走 human `POST /commander/tasks/:id/pause`
  → `blocked`，`[task-session-stopped]` 计数 before=1 / after=1（不新增）；
  单测 blocked 任务对账 skipped。
- **既有注入不受影响**：m23 的 `[session-reply]` / `[task-status]` / `[board-edit]` / `[task-continue]`
  全部通过；handoff 48/48；全量 1087 条通过。

## 5. 待确认项（本轮默认口径，已在契约中固化）

1. **注入类型**：新增 `task-session-stopped`，不复用 `[session-reply]` / report 类。
2. **有产出 vs 无产出**：两者同一模板；附最后可见回复 + seq 窗口，明确「是否有产出需自行核对」。
3. **与看板暂停区分**：暂停 = 人工 block（running→blocked），不经过对账，不发本注入。
4. **合并**：一卡一条，不合并；多卡同时停各一条。

## 6. 逐条验收

1. 会话被停止/会话消失且对账补 review → 指挥官收到专用注入（e2e T1：1 条 `[task-session-stopped]`）；
2. 有产出时可按正文去 `commander_task_report`；无产出分支明确说明（单测「无回复」分支）；
3. 正文标明「背景同步」并声明不是新指令（e2e 正文断言 + 单测）；
4. 注入有预览标题且接上 `preview-title.ts`：`工作会话停止 · 第 1 轮 · <任务标题>`
   （e2e durable `source.previewTitle`；不会再显示「收到执行请求」）；
5. 指挥官能主动告诉用户「续派 / 记无产出 / 取消」（正文三选项 + 提问句）；
6. 同一会话只发一次（e2e 重启后仍 1 条；单测/集成去重）；
7. 看板暂停不误触发（e2e T2；单测 blocked）；
8. 既有注入（`[session-reply]` 等）不受影响（m23 32/32、handoff 48/48、全量单测）；
9. 不改审批/提问（本任务未改 `approval*` / `question*`、steering、状态机迁移）；
10. 不把「停止」当「取消」：注入只建议先问用户，不自动取消、不自动 report/续派。

## 7. 残余风险 / 未做

- **投递失败不重试**：注入失败只 warn；任务已是 review + 待报，仍可由人「补投回报」/手动推进。
  没有做跨 Host 重启的「已注入」持久化标记——状态闸门保证对账不会再次进入同一张卡。
- **对账时机**：disposed 后 2s / 启动后 10s / 30 分钟周期；会话在归档后若宿主不重启，
  最迟等 30 分钟周期才会补注入。
- **本轮未安装、未重启 live**：Desktop 仍是 v0.3.30；改动需发版/安装后由用户手动重启生效。
- 工作区有其它并行任务的未提交改动（`task-reply-round` 等）。本任务新增/修改文件见 §2，
  未提交、未回滚他人改动；`preview-title.ts` / `index.ts` 与并行任务同文件，改动已按行隔离。
