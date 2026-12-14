# 工作会话停止后的指挥官注入 · 合同补丁 · 2026-12-11

- 状态：已定稿（第 1 轮实现依据；待确认项按默认口径）
- 任务：`task_mxj338po1c345a`「补 会话停止后的指挥官注入」第 1 轮
- 触发：用户 0.3.30 实测——在任务卡里停止任务会话后，看板已转「待验收 + 待报」，
  但指挥官对话没有收到任何 context 注入，不知道停了一批、也没人推进整理。
- 范围：只改**注入与通知面**（Host）；不改审批/提问、不改状态迁移、不把「停止」当「取消」。
- 上游：`session-stop-reconcile-contract-patch.md`（对账补 review）、
  `auto-review-contract-patch.md`（running→review + `reportPending`）、`injection-preview-title-patch.md`

## 1. 问题

`session-stop-reconcile-contract-patch.md` §3 原结论是「不向指挥官自动注入消息」。这在
「会话停止且没有 `turn/end`」的路径上意味着：

1. 看板从 running 变成 `review + reportPending`（待验收 + 待报）；
2. 指挥官**收不到** `[session-reply]`（这一回合没有回复内容，刻意不复用）；
3. 于是没有人知道发生了什么，报告也不会被整理——对使用者是可见缺口。

结论：对账仍保持 review 语义，但补一条**专用通知**，明确标成「背景同步」。

## 2. 注入类型与触发

新增一种 commander 注入：

| 项 | 值 |
|---|---|
| 正文 marker | `[task-session-stopped]` |
| durable `source.kind` | `commander-task-session-stopped` |
| 预览标题 | `工作会话停止 · <任务标题> · 第 N 轮`（`preview-title.ts` 的 `buildSessionStoppedPreviewTitle`；2026-12-14 轮次位置统一见 `injection-preview-title-patch.md` §10） |
| 投递通道 | 既有 `deliverer.deliverContextMessage`（`agent.followup` + 自定义 source，不新增通道） |
| 触发点 | `session-reconcile.ts#reconcileRunningTask` 在 running→review + reportPending **成功之后** |
| 每条卡一次 | 状态迁移是唯一闸门；notifier 再按 `taskId+sessionId+round` 做进程内去重 |
| 投递失败 | 只记 `onWarn`，不回滚对账，不重试风暴（卡已经是 review，可由人补投/继续） |

触发时机沿用对账：`session/disposed` / `agent/disposed` 后 2s、宿主启动后 10s、30 分钟低频兜底、
显式 `reconcileNow/reconcileSession`。

### 2.1 待确认项（本轮默认口径）

1. **注入类型**：新增 `task-session-stopped`，不复用 `session-reply` / report 类。
2. **有产出 vs 无产出**：两者都发**同一条**；正文附本轮最后可见回复（best-effort，≤1200 字符）
   与 seq 窗口参考，并明确「是否有产出需自行核对」。
3. **与看板「暂停」区分**：看板暂停 = 人工 block（running→blocked），**不**经过对账、不发这条注入；
   只有会话层停止/消失导致对账补 review 时才发。人暂停另有 `[task-status]` 静默同步
   （2026-12-11 第 2 轮口径更正，见 `task-status-notice-contract-patch.md` §8），两者互不替代。
4. **合并**：一卡一条，不合并；多卡同时停也各一条（标题各自带任务与轮次）。

## 3. 正文契约

固定骨架（顺序与行首供测试断言）：

```text
[task-session-stopped] 背景同步 · 工作会话已停止（不是新的用户指令，不要把它当成继续执行的命令）
任务「<title>」（taskId=<id>）第 N 轮的工作会话 <sessionId> 已不再执行回合，Host 没有收到回合结束事件（turn/end）。
Host 已把这轮补成「待验收 + 待报」（review + reportPending）；这是 Host 的对账结果，你不需要再改任务状态。
是否有产出需要你自行核对：Host 只看到「会话停止」，没有判断这一轮成功与否。
本轮最后可见回复（仅供参考，不代表一定有产出）：   ← 有文本时；无文本改一行「未读到本轮回复文本…」
<reply ≤1200 字符>
report 事件窗口参考：seqFrom=<n> seqTo=<n>（…）          ← 能读到 seq 时
下一步（只做其中一件；拿不准就先问用户）：
- 有产出：commander_task_report(... outcome=delivered|partial ...)
- 无产出：自动待报任务不接受 outcome=no_progress；用 blocked + 非空 summary，或先向用户报告
- 续派：commander_task_dispatch(taskId, requestId, prompt)
- 取消：人的动作，先问用户；不要因为会话停了就自行取消
请主动告诉用户：「这张卡停了，要不要续派 / 记无产出 / 取消」。
---
taskId=<id> sessionId=<sessionId> round=<N> reason=<disposed|startup|periodic|manual>
```

- 强制标「背景同步」并声明不是新指令（第 4 条验收）；
- 明确 `no_progress` 不适用于自动待报（与 `commander_task_report` 的既有校验一致）；
- 「取消」只给建议，不自动执行（不把停止当取消）；
- 整条注入 ≤ 7000 字符（投递校验 `PROMPT_TEXT_MAX=8192`）。

## 4. 预览标题

`preview-title.ts` 新增：`'task-session-stopped': '工作会话停止'` 与
`buildSessionStoppedPreviewTitle(subject, round)` → `工作会话停止 · <任务标题> · 第 N 轮`。

- 与 0.3.30 的标题固化口径一致：投递时写进 durable `user/message.source.previewTitle`，之后不改；
- Client 只改写 `source.kind` 以 `commander-` 开头的卡片（`injection-titles.ts`），
  因此这条不会显示成「收到执行请求」；
- 对象仍按 40 码点截断，取不到标题退回 `#<末 6 位>`。

## 5. 边界 / 非目标

- 不改审批/提问/steering；不复用 `[session-reply]`；不新增投递通道；
- 不改对账的目标态（仍是 review + reportPending），不自动 report/续派/取消；
- 不改看板暂停（manual block）语义；暂停成功后任务不是 running，对账不会碰它；
- 不合并多卡；不做跨 Host 重启的「已注入」持久化标记（状态已是 review，对账不会再次进入）。

## 6. 测试

- `tests/unit/session-stopped-notice.test.ts`：正文骨架/背景同步/无回复分支/no_progress 警告/
  最后可见回复与 seq 窗口、标题、source kind、去重、失败不抛。
- `tests/unit/session-reconcile.test.ts`：补 review 后恰好通知一次；同一任务再次对账不重复；
  投递失败不影响 outcome；`blocked`（看板暂停）不通知；`notifyStopped` 缺省保持旧行为。
- `tests/unit/preview-title.test.ts`：新 kind 标题格式与轮次缺省。
- 回归：全量 `pnpm --filter dsh-commander test`；e2e `m23-e2e.mjs`（`[session-reply]` 不受影响）、
  `handoff-e2e.mjs`；隔离真实 Host 的停止对照见 `docs/validation/session-stopped-injection-2026-12-11/REPORT.md`。
