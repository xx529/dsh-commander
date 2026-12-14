# 运行中工作会话 · steering（补充指令）契约补丁

> 版本：v1.0　日期：**2026-12-11（Asia/Shanghai）**　状态：**已实现，自动化验证通过（待人工走查）**
> 任务：`task_mxfo1e9ja34f91`（dsh-commander 工作区）
> 边界：**不改任务数据模型**（不新增表/字段/状态；审计落在工作会话既有 durable `user/message` 事件里）、**不改既有 dispatch/report 语义**、**不绕过分派确认**。

---

## 0. 一页摘要

| # | 主题 | 唯一口径 |
|---|---|---|
| 1 | 工具 | `commander_task_steer`；仅当前指挥官会话可调用（与现有 `commander_task_*` 同一 `when` 作用域）。 |
| 2 | 入参 | `taskId`（必填）、`instruction`（必填，1..4000 字）、`sessionId?`（可选，必须等于当前轮主会话）、`requestId?`（可选幂等键，≤64）。 |
| 3 | 目标 | `task.primarySessionId` 对应的**工作会话**。任务状态必须是 `running`，工作会话 link 必须是 `work`，且 live Agent 的 `status === 'running'`；任一不满足返回 `not_running` 并说明原因。 |
| 4 | 投递安全点 | `agent.steer(message)`：提交到 Agent 的 **next-step inbox**，由 DSH agent loop 在**当前工具调用完成、下一个 step 被接纳之前** claim；不调用 `cancel`、不替换 inbox、不打断当前工具。 |
| 5 | 限长 | `instruction` 去首尾空白后 ≤ **4000 个字符（Unicode code point）**；`requestId` ≤ 64。 |
| 6 | 审计 | durable 工作会话事件：`user/message`，正文只含 `instruction`，以普通用户消息气泡呈现；`source.kind='user'` + `commanderSteer:true` 审计标记，带 `actor/taskId/targetSessionId/round/commanderSessionId/requestId/steerKey/at/chars`；旧事件 `source.kind='commander-steer'` 兼容读取不回溯。工具返回同形 `audit`。不写 `TaskRecord`。 |
| 7 | 幂等 | 去重键 `steerKey`：有 `requestId` 时按 `taskId+sessionId+round+requestId`，否则按 `taskId+sessionId+round+instruction` 的 SHA-256 前 32 位；内存 TTL 10 分钟 + 事件日志持久扫描。重复调用返回 `action:'duplicate'`，不重复 `steer`。 |
| 8 | 不替代 | 不改变任务状态/验收/`pendingInstruction`/timeline；不是 report 入口，也不是续派入口；不能创建会话或派发。 |
| 9 | 失败语义 | 目标非 running、会话不匹配、Agent 无 `steer()`、长度超限、投递异常都返回 `{ok:false, code, message}`；不静默成功。 |

---

## 1. 为什么需要

现有指挥官到工作会话只有两条路：

1. **dispatch prompt**：一次性，发出去就不再改；
2. **report / 续派**：工作会话回合结束之后。

缺少「回合进行中」的双向通道，导致中途改范围、紧急叫停、发现方向错误、补充另一张卡的结论，都只能等工作会话结束再续派，白跑一轮。本补丁只补这一条通道，不改变上面两条路。

---

## 2. 接口形态

### 2.1 工具名与作用域

```ts
commander_task_steer({
  taskId: string,
  instruction: string,       // 1..4000 code points
  sessionId?: string,        // 可选；必须等于 task.primarySessionId
  requestId?: string,        // 可选幂等键；≤64
})
```

- 工具在插件 `apply` 里全局注册一次，`when` 仍只放行当前指挥官会话；`execute` 内再校验调用方 session（与现有工具一致）。
- 不是 HTTP 路由，不是面板消息通道，不新增人专用入口。
- 不创建会话、不调用 `sessionController.prompt`、不调用 `commander_task_dispatch`；因此**不能绕过分派确认**。

### 2.2 成功返回

```ts
{
  taskId: string,
  sessionId: string,
  round: number,
  action: 'appended' | 'duplicate',
  taskStatus: 'running',
  requestId: string,
  steerKey: string,
  audit: {
    at: number,
    by: 'commander',
    commanderSessionId: string,
    taskId: string,
    sessionId: string,
    round: number,
    chars: number,
    requestId: string,
    steerKey: string,
    eventSeq?: number,        // duplicate 从事件日志命中时带
  },
}
```

### 2.3 失败返回

```ts
{ ok: false, code: string, message: string }
```

| code | 触发 |
|---|---|
| `forbidden_scope` | 调用方不是当前指挥官会话 |
| `invalid_request` | 空 instruction / 超长 / `requestId` 超长 / 参数类型不对 |
| `unknown_task` | `taskId` 不存在 |
| `session_mismatch` | 显式 `sessionId` ≠ 当前轮 `primarySessionId` |
| `not_running` | 任务非 running / 无主会话 / 无 work link / link missing / live Agent 不存在或非 running |
| `steer_unavailable` | live Agent 没有 `steer()`（宿主版本不支持） |
| `delivery_failed` | `agent.steer()` 抛错（已停止/已释放等竞态） |
| `binding_required` | 指挥官未绑定（防御性兜底） |

`not_running` 的 message 必须同时给出 `task.status`、`link.status`、`agent.status`（可得时），并明确提示「等回合结束走 report/续派」，不能只返回一个布尔。

---

## 3. 目标 running 工作会话怎么选

1. `stores.tasks.get(taskId)`；不存在 → `unknown_task`。
2. 目标会话 = `task.primarySessionId`（当前轮主会话，而不是 `assignments` 里的历史会话）。
   - 为空 → `not_running`（任务没有当前轮主会话）。
   - 显式传了 `sessionId` 且不等于它 → `session_mismatch`（避免 steer 到旧轮/别的任务共用会话）。
   - 等于当前指挥官会话 → `not_running`（不是工作会话）。
3. `stores.sessions.get(task.workspaceId, sessionId)` 必须是 `role === 'work'` 且 `link.taskId === taskId`；不存在、指向其它任务或 `status === 'missing'` → `not_running`（同一会话可能已被后续任务占用，拒绝投错任务）。
4. `task.status === 'running'`；`queued/blocked/review/done/...` 一律拒绝。
5. `ctx.get('agents').get(sessionId)` 必须是 live Agent，且 `agent.status === 'running'`。
   - 没有 live Agent：通常是回合已结束或 Host 重启后未 resume → `not_running`。
   - `idle`：回合已停稳 → `not_running`；steering 不应唤醒空闲会话。
6. `typeof agent.steer === 'function'`；否则 `steer_unavailable`。

> 判定以 **live Agent 状态**为准，`sessions.status` 只用于诊断/说明；两者不一致时不静默放行。

---

## 4. Host 在哪个安全点投递

调用 DSH 的 `agent.steer(message)`：

- `steer` 把消息放进 Agent 的 **next-step** inbox（不是 next-turn），并 wake 驱动器；
- agent loop 在**当前步骤/工具执行完成后**、下一个 step preparation 时 claim 这条消息；
- 不调用 `cancel()`，不清空 inbox，不替换已有消息；
- 已开始的工具调用不会被中断；模型在**下一次看到消息时**才会按新指令调整。

这与 `followup()`（next-turn，回合结束后）和 `inject()`（不唤醒的上下文）不同。本补丁只用 `steer()`。

消息体由 Host 构造为**普通用户消息**（2026-12-14 修订，见 §10）：

```text
<instruction>
```

- 消息 `role='user'`、`source.kind='user'`，DSH 会话里渲染为普通用户气泡；
- 不再使用 `<system-reminder>` 包裹，正文不出现 `[commander-steer]` 前缀或任何 `taskId/sessionId/round/requestId` 元信息行；
- 审计元信息只放进 durable `source`：`commanderSteer:true`、`actor:'commander'`、`taskId`、`targetSessionId`、`round`、`commanderSessionId`、`requestId`、`steerKey`、`at`、`chars`；
- `trigger/attribution` 通过 `isSteerSource()` 排除带 steer 标记的用户消息，避免被当成 turn 的初始 prompt；
- 旧会话里已有的 `source.kind='commander-steer'` 系统提醒形式事件不回溯改写，仍可被审计/幂等扫描读取。

---

## 5. 限长

- `instruction`：`Array.from(trimmed).length`，上限 **4000**（`STEER_TEXT_MAX`）。超长直接拒绝，不截断（截断会悄悄改变指令含义）。
- `requestId`：复用 `REQUEST_ID_MAX = 64`。
- 消息体额外带固定元数据行，整体远低于 `PROMPT_TEXT_MAX=8192`，不会触发投递上限。

---

## 6. 审计

审计记录 = **工作会话自己的 durable 事件日志**，不新增任务表/字段：

- 每次成功 `steer` 后，agent loop 落一条 `user/message`；
- `event.data.source` 至少包含：
  - `kind: 'commander-steer'`
  - `actor: 'commander'`
  - `taskId`
  - `targetSessionId`
  - `round`
  - `commanderSessionId`（谁）
  - `requestId` / `steerKey`
  - `at`（何时）
  - `chars`
- 消息正文就是插入的 `instruction`（什么）。
- 工具返回同形 `audit` 对象，指挥官当轮即可读到。
- 幂等命中时返回的 `audit.eventSeq` 指向已有 durable 事件，可据此在工作会话日志中定位。

**为什么不写 TaskRecord.timeline**：本轮明确不改任务数据模型；timeline 的 `type` 枚举属于任务记录契约，追加枚举值也算模型变更。审计放在 DSH 原生会话事件里，既 durable 又不碰任务模型。若后续需要在看板 timeline 里展示，应另开契约补丁。

---

## 7. 幂等（重复投递去重）

### 7.1 去重键

```text
requestId 存在：
  steerKey = sha256("req\n" + taskId + "\n" + sessionId + "\n" + round + "\n" + requestId)[0..32]
requestId 缺省：
  steerKey = sha256("txt\n" + taskId + "\n" + sessionId + "\n" + round + "\n" + instruction)[0..32]
```

- 带 `requestId` 时，同一 `requestId` 的重试无论文本是否重复都视为同一次投递（标准幂等键语义）；不同指令必须换新 `requestId`。
- 不带 `requestId` 时，同一轮内完全相同的 instruction 视为重试；要重复发送同一句话，请换一句文本或显式给新 `requestId`。
- `round` 进入键：下一轮可以再次发送同一句补充指令。

### 7.2 两层检查

1. **内存**：`Map<steerKey,{at,taskId,sessionId,round}>`，TTL 10 分钟，最多 512 条；命中直接 `duplicate`。
2. **durable**：`readSessionEvents(sessionId)` 扫描 `user/message` 事件，找 `isSteerSource(source) && source.steerKey===steerKey`（新事件 `source.kind='user'` + `commanderSteer:true`；旧事件 `source.kind='commander-steer'` 兼容）；命中返回 `duplicate` + `eventSeq`。用于 Host 重启/内存淘汰后的重试。
3. 两层都未命中才调用 `agent.steer()`；成功后写内存。
4. `agent.steer()` 抛错不写内存，允许调用方用同一 `requestId` 重试。

---

## 8. 明确不做

| 不做 | 原因 |
|---|---|
| 新增任务表/字段/状态/迁移边 | 用户边界；steering 不推进状态机 |
| 写 `TaskRecord.timeline` | 同上；审计在会话事件 |
| 修改 dispatch/report 语义 | 用户边界；steering 不是派发、不是报告 |
| 自动创建会话 / 自动派发 | 会绕过分派确认 |
| 空闲会话唤醒 | 目标必须 running；idle 直接拒绝 |
| 打断当前工具 / 取消回合 | 用 `commander_task_update(action=cancel/block)`，steering 只追加 |
| 截断超长指令 | 拒绝而不是悄悄改含义 |
| 新增 HTTP 路由 / 客户端 UI | 最小可用版本；工具 + 会话日志足够 |

---

## 9. 测试

| 用例 | 断言 |
|---|---|
| 投递成功 | `agent.steer` 被调用一次；消息 `role='user'`、`source.kind='user'`，正文只有 instruction（无 system-reminder/无元信息）；审计字段在 source；任务状态/timeline/version 不变；未调用 cancel |
| 目标非 running | task=review / agent=idle / 无 live Agent → `not_running`，message 含状态，不投递 |
| 超长 | 4001 字符 → `invalid_request`，不投递 |
| 重复投递幂等 | 同 `requestId` 两次 → 第二次 `duplicate`，`steer` 只一次；无 `requestId` 同文本同样去重 |
| 审计可读 | 返回 `audit` 与消息 source 字段完整；durable 事件二次扫描命中 `eventSeq` |
| 作用域 | 非指挥官会话 → `forbidden_scope` |
| 会话不匹配 | 显式旧 sessionId → `session_mismatch` |

自动化结果见 `docs/validation/steering-2026-12-11.md`。


## 10. 2026-12-14 修订：steer 改为用户侧消息呈现

任务 `task_mxn1catv75167d` 第 1 轮：steer 原先以 `<system-reminder>` 包裹的 commander-steer 上下文卡出现，用户要求改为「用户发起」的普通用户消息气泡。

改动：

- **消息构造**：`buildSteerUserMessage()` 生成 `{ role:'user', content:[{type:'text', text: instruction}], source:{ kind:'user', commanderSteer:true, actor:'commander', taskId, targetSessionId, round, commanderSessionId, steerKey, at, chars, requestId } }`。
- **呈现**：气泡正文只呈现 `instruction`；不再有 `<system-reminder>` 包裹、`[commander-steer]` 前缀、`---` 分隔线和 `taskId/sessionId/round/requestId/insertedAt` 行。
- **审计**：所有元信息仍留在 durable `user/message.source`（字段与原审计一致）；`listSteerAudits()` / `findSteerEvent()` 同时识别新 `source.kind='user'` + `commanderSteer:true` 与旧 `source.kind='commander-steer'`。
- **语义不变**：仍调用 `agent.steer()` 追加到 next-step inbox，不打断当前工具、不取消回合、不覆盖原目标、不改任务状态；`requestId`/`steerKey` 幂等与两层去重不变。
- **turn 归属**：`trigger/attribution.ts` 用 `isSteerSource()` 排除 steer 用户消息，避免它被当成 turn 初始 prompt（与旧 `source.kind` 非 user 时语义一致）。
- **其它注入不动**：task-continue / task-status / dispatch-confirm / handoff 等保持原有上下文消息形式。
- **旧会话不回溯**：已有系统提醒形式 steer 事件不改写；仍可审计与持久去重。

改动前后气泡文本对照：

```text
改前（用户气泡位置显示上下文注入卡）：
[commander-steer] 指挥官补充指令（追加到当前任务，不替换原目标；当前步骤完成后生效）
把范围收窄到只修登录，其余不要动
---
taskId=task_steer sessionId=session-work round=1 requestId=steer-req-1 insertedAt=2026-12-14T12:00:00.000Z
（外层 <system-reminder> 包裹，source.kind='commander-steer'）

改后（普通用户消息气泡）：
把范围收窄到只修登录，其余不要动
（source.kind='user' + commanderSteer:true；元信息仅在事件 source 审计，不显示）
```
