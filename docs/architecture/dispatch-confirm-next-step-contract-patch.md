# 派发确认上下文 next-step 注入契约补丁

> 版本：v1.0　日期：**2026-12-30（Asia/Shanghai）**　状态：**已实现，验证见 `docs/validation/dispatch-confirm-next-step-2026-12-30/`**
> 边界：**只优化 `[dispatch-confirm]` 在指挥官运行中的注入时机**。不改确认卡协议/路由、不改 `commander_task_dispatch` 的 decision 校验与幂等、不改任务状态机、不改评论/续派/交接/状态提醒等其它注入的触发与时机。

---

## 0. 一页摘要

| # | 主题 | 唯一口径 |
|---|---|---|
| 1 | 现状根因 | `deliverContextMessage` 对全部上下文注入调用 `agent.followup()`；DSH 的 `followup` 进入 **next-turn** inbox。指挥官 `Agent.status === 'running'` 时确认卡仍要等当前回合结束、下一轮才被 claim。 |
| 2 | 触发条件 | 仅 `POST /commander/message` 且 `injection:'dispatch-confirm'` 的上下文注入：`options.steerWhileRunning = true`。其他上下文注入不设置该开关，行为完全不变。 |
| 3 | running 路径 | live Agent `status === 'running'` 且 `typeof agent.steer === 'function'` → 用 **`agent.steer(同一个上下文消息)`**。消息仍由 `buildContextMessage()` 生成（`role:'user'`、`<system-reminder>` 包裹、`source.kind='commander-dispatch-confirm'`、`protocol/action/decisionId/taskId/target/previewTitle/requestId` 全同）。 |
| 4 | idle 路径 | `status !== 'running'`（含 `idle`）、`status` 未知（旧宿主）、`steer` 不存在、冷会话经 `resolveContextAgent` 恢复 → 仍走 `agent.followup()`（开启新回合），与现状一致。 |
| 5 | 竞态回退 | `steer` 抛错：若该消息 id 已在 Agent 的 `inbox.nextStep`/`inbox.nextTurn` 中（已入队后才报错）→ 视为已送达，不再 `followup`（不重复）；否则回退 `agent.followup()`（不丢）。`followup` 也失败或宿主只有 `steer` 而无 `followup` → `DeliverError('prompt_failed')`，不 `markDelivered`，同 `requestId` 可重试。 |
| 6 | 为什么不选 `inject()` | `inject()` 只进 next-step、**不唤醒**；若 `status` 读取后恰好切到 idle，消息会留在 inbox 且没有驱动器来 claim → 悬挂到下一次用户输入。`steer()` 是 next-step + 唤醒：running 时由当前 driver 在下一个 pre-step claim；竞态到 idle 时 `wakeDriver` 开新 turn 并在首步 claim（DSH 语义），不丢不挂。 |
| 7 | 已入队检查 | Agent 投影的 `inbox.nextStep`/`inbox.nextTurn` 中按消息 `id` 查重；不可读取（旧宿主无 `inbox` 投影）时退化为直接 `followup`，与现状一致。 |
| 8 | 幂等/安全 | `requestId` 去重（`deliveredContext` 内存窗口）不变：成功送达（含已入队判定）才 `markDelivered(requestId)`；失败不标记。decision 的 `decisionId`/`confirmTarget` 校验、过期、取消、used 重放仍只在 `commander_task_dispatch` 工具中；注入本身不消费 decision，模型仍必须带确认后的 `decisionId` 调 dispatch 才真正派发。 |
| 9 | 队列语义 | `steer` 只追加 next-step inbox，不 `cancel`、不清空/替换既有消息。未读的 next-turn 消息（如运行中到达的 `[session-reply]`/`[task-comment]` 等 followup）与 `[task-status]`/`[task-dependencies-changed]` 的 `agent/pre-step` 注入都按各自既有机制在各自时机送达，不互相覆盖。 |
| 10 | 返回体 | `POST /commander/message` 返回字段/含义不变：`queued` 仍表示「提交时指挥官已有进行中的 turn」（`busyBefore`），`busy` 为提交后 Host 视角，`accepted:true`。 |

---

## 1. 链路（核实于当前源码）

```text
看板/浮窗确认卡按钮（Client）
  ├─ buildAdoptMessage / buildCustomMessage / buildCancelMessage → `[dispatch-confirm] …`
  └─ store.sendInjection('dispatch-confirm', text)
       └─ POST /commander/message { text, requestId, clientTs, injection:'dispatch-confirm' }
            └─ validateMessageBody（injection 白名单；文本必须 trim 非空 ≤ PROMPT_TEXT_MAX）
            └─ handleMessagePost（handlers.ts）
                 ├─ parseDispatchConfirmEnvelope(text)（仅用于 400 校验与 source 元数据）
                 ├─ 查 task（previewTitle / round 用）
                 └─ deliverer.deliverContextMessage(text, requestId, {
                      kind:'commander-dispatch-confirm', summary, previewTitle,
                      metadata:{protocol,action,decisionId?,taskId?,target?},
                      steerWhileRunning:true,           // 本次新增的唯一分叉
                    })
                      ├─ admit()：绑定/长度（上下文上限 max(8192, injection.maxChars)）
                      ├─ alreadyDelivered(requestId)? → 幂等返回
                      ├─ busyBefore = isBusy()
                      ├─ resolveContextAgent(sessionId)：live registry 的 agent，否则 resolveAgent
                      ├─ buildContextMessage(...)
                      ├─ paths（见 §2）
                      └─ 无可用 agent → 旧 prompt 兜底（保持现状）
```

确认决策本身仍不经由该路由：模型收到上下文后必须调 `commander_task_dispatch({taskId, decisionId, confirmTarget, requestId:新ID})`；`decisions.getUsable(decisionId, taskId)`、`used` 重放（`replayDispatch`）、`decision_expired`、`task_state`、`expectedRound` 校验与 `markUsed` 全在 `dispatch/service.ts`，本补丁未改。

---

## 2. 投递分叉（`deliver.ts`）

`ContextDeliveryOptions` 新增可选字段：

```ts
steerWhileRunning?: boolean
```

`deliverContextMessage()` 中：

```text
canFollowup = agent?.followup !== undefined
canSteer    = options.steerWhileRunning === true
              && agent?.status === 'running'
              && typeof agent?.steer === 'function'

if (agent && (canFollowup || canSteer)) {
  message = buildContextMessage(trimmed, options, requestId)   // 只构造一次，两条路径同一形状
  if (canSteer) {
    try { agent.steer(message); markDelivered(requestId); return accepted/queued:busyBefore/busy/sessionId }
    catch (e) {
      if (inboxHasMessage(agent, message.id)) { markDelivered(requestId); return accepted }  // 已入队不重复
      warn; steerFailure = e.message; // 继续回退
    }
  }
  if (canFollowup) {
    try { agent.followup(message); markDelivered(requestId); return accepted }
    catch (e) { throw new DeliverError('prompt_failed', e.message) }
  }
  throw new DeliverError('prompt_failed', steerFailure ?? 'agent.followup is unavailable')
}
warn（保留旧日志）; return deliverUserMessage(trimmed, requestId)  // 旧宿主/测试桩的 prompt 兜底
```

- `canSteer` 只由 `options.steerWhileRunning` 打开；`deliverContextMessage` 的其它调用方不传该字段 → 与改前逐分支一致。
- `agent.status` 取 live Agent 的实时状态（DSH `ReactLoopAgent.status`：idle/maintenance → `'idle'`，其余 phase → `'running'`），不用 `status.busy` 等派生值。
- `inboxHasMessage()` 只读 `agent.inbox.nextStep` / `agent.inbox.nextTurn`，逐项比较 `id`（`buildContextMessage` 用 `randomUUID()` 生成，单次投递内稳定）。
- `queued` 字段仍沿用 `busyBefore`（提交时指挥官是否已有进行中的 turn），不因走 next-step 改变含义。

---

## 3. DSH 宿主语义依据（0.3.0-rc.5，`app.asar` 内 `@deepseek-ai/dsh-agent-loop`）

- `ReactLoopAgent.steer(input)`：`send(input, 'next-step', true)` → 写入 `next-step` inbox 并 `wakeDriver()`。
- `followup(input)`：`send(input, 'next-turn', true)` → 写入 `next-turn` inbox 并唤醒。
- `inject(input)`：`send(input, 'next-step', false)` → 不唤醒。
- `inbox.claim(target, turn)`：每次 `pre-step` 先 claim **全部** `next-step`，`target === 'next-turn'` 时再 claim 一条 `next-turn`。
- turn 循环：step 结束后 `turnEnds && inbox.nextStep.length === 0` 才走 `agent/turn-stopping` 并 break；`nextStep` 非空则 `target = 'next-step'` 继续当前 turn → 下一个安全 step 携带确认上下文。
- `send()` 在 `wakeup && phase.kind !== 'idle' && abort.signal.aborted` 时把目标改为 `next-turn`（已中止的回合不会吞掉唤醒输入）。
- `cancel()` 默认清空 inbox（既有语义）；本补丁不调用 `cancel`。

### 3.1 竞态路径逐一核对

| 竞态 | 结果 |
|---|---|
| 读 `status=running` 后、调用 `steer` 前 turn 结束并转 idle | `send('next-step', true)` → `wakeDriver()` 从 idle 开新 turn → 首个 pre-step claim 全部 next-step（含本条）→ 送达（不丢、不挂；等价于新回合送达，正文/source 不变） |
| `steer` 在 turn 已决定 break 但 phase 仍 running 的同步尾部插入 | 若 driver 已退出，`turn()` 返回后 `inbox.hasPending` 为真 → `kick()` 继续下一个 turn → 首步 claim next-step；若仍在本回合循环内 → 下一步 claim |
| `status=running` 但 `steer` 抛错（agent 释放/取消等） | 未入队 → 回退 `agent.followup(message)`；`busyBefore` 语义不变 |
| `steer` 已把消息写入 inbox 后才抛错 | `inboxHasMessage(agent, message.id)` 为真 → 视同已送达，不再 `followup`（避免同 id 二次入队/重复注入） |
| `status=running` 但旧宿主没有 `steer` / 没有 `status` | `canSteer=false` → `followup`（与现状一致，能力降级） |
| 指挥官 idle 或冷会话 | `canSteer=false` → `followup`（开启新回合；`queued`/`busy` 同现状） |
| `steer` 与 `followup` 都失败 | `prompt_failed`（HTTP 502）；不 `markDelivered`，同 `requestId` 可重试 |

---

## 4. 明确不变

| 不变 | 说明 |
|---|---|
| 确认卡协议/路线 | 仍 `POST /commander/message` + `injection:'dispatch-confirm'`；文本模板、`parseDispatchConfirmEnvelope`、source 字段、previewTitle 均未改 |
| decision 校验/消费 | `decisionId`/`confirmTarget` 校验、过期、取消、`used`、重放幂等只在 dispatch 工具侧；注入不消费 decision |
| 人工确认门禁 | 仍需人点确认卡；模型必须用确认后的 `decisionId` 调 `commander_task_dispatch` 才创建/attach 会话 |
| 其它上下文注入 | `[session-reply]`/`[task-comment]`/`[task-status]`/`[task-dependencies-changed]`/`[task-handoff]`/`[task-unblocked]`/`[task-continue]` 等调用不传 `steerWhileRunning` → 仍 `followup`（或各自既有 pre-step 通道） |
| 任务状态机/验收/评论/续派 | 未改 |
| 重复确认幂等 | 重复 POST 同 `requestId` 仍被 `deliveredContext` 去重；重复 `decisionId` 调用仍由 `decisions.used` + `replayDispatch` 返回同一结果 |
| HTTP 响应形状 | `{ok,requestId,messageId,sessionId,accepted,queued,busy,injection,rev}` 不变 |

---

## 5. 测试

| 用例 | 断言 |
|---|---|
| running 确认 | 人确认（HTTP injection）→ fake Agent `status='running'`：`steer` 调用 1 次、`followup` 0 次；消息 `role='user'`、`<system-reminder>` 包裹、`source.kind='commander-dispatch-confirm'` + protocol/action/decisionId/taskId/target/requestId 完整；未 `cancel` |
| idle 确认 | 同一请求 `status='idle'` → `followup` 1 次、`steer` 0 次（现状） |
| 冷会话 | resolveAgent 返回 idle agent → `followup` 保持自定义 source |
| 能力降级 | `status` 缺失 / `steer` 缺失 → `followup` |
| 竞态抛错回退 | `steer` 抛错且未入队 → `followup` 1 次；响应 accepted；无重复 |
| 已入队后报错 | `steer` 把消息放进 `inbox.nextStep` 后抛错 → 不再 `followup`、不再二次入队；accepted；同 `requestId` 重试不再投 |
| 双失败可重试 | steer 与 followup 都抛错 → `DeliverError('prompt_failed')`，未标记；同 requestId 重试成功时只投一次 |
| 其它注入不受影响 | 不带 `steerWhileRunning` 的上下文注入在 running agent 上仍 `followup` |
| 重复确认幂等（requestId） | 同 requestId 二次 → 无新增 steer/followup |
| 端到端 | 既有 `m1-e2e.mjs` 全链路（needs_confirmation → decisionId+confirmTarget → 派发）回归通过 |
