# 看板卡片运行统计 · 契约补丁（2026-12-03）

> 范围：仅给看板卡片增加「当前轮已运行时长 / 已执行步数 / 会话是否仍在跑」的只读投影。不改任务状态机、派发、存储字段、五列映射与计数口径。

## 1. 加法字段

`GET /commander/state` 的 `tasks[]`、SSE `task.updated` 的 `task` 新增可选字段：

```ts
runtime?: {
  round: number          // 任务当前轮次；Client 必须与 task.round 对齐后才使用
  startedAt: number      // 当前轮首个 turn/start；无回合事件时退化为 dispatch.createdAt / task.createdAt
  endedAt?: number       // 回合结束或会话不再存活时的冻结时间；仍在跑时缺省
  elapsedMs: number      // Host 计算的已运行毫秒（Client 仍按 startedAt/endedAt 本地自增）
  steps: number          // 当前轮 step/start 事件累计条数
  sessionRunning: boolean // 最后一个 turn 是否仍在执行
  sessionLive: boolean   // 主会话是否仍挂在宿主 sessions 服务（重启/停止后为 false）
  turnStateKnown: boolean // 是否从会话事件确认过回合状态；false 时 Client 不显示「补投回报」
}
```

兼容性：字段可选。旧 Client 忽略；旧 Host 不返回时 Client 不显示运行统计与「补投回报」，其余卡片行为不变。

## 2. 数据来源与口径

| 数据 | 来源 | 规则 |
|---|---|---|
| 当前轮起点 | `dispatches[].createdAt`（`taskId` + `round` 匹配） | 找不到本轮派发时退化为 `task.createdAt` |
| 步数 | 主会话事件 `step/start` | 只统计 `time >= 本轮起点` 的事件；跨该轮全部 turn 累计 |
| 是否仍在跑 | `turn/start` / `turn/end` 时间序 + `sessions` 服务 live 状态 | 最后一次 `turn/start` 晚于最后一次 `turn/end`，且会话仍 live |
| 结束时间 | 最后 `turn/end`；无结束事件但会话已不 live 时取 `max(startedAt, lastActivityAt)` | 结束/暂停后 Client 停止自增 |
| 事件刷新 | `session/event` 订阅 | `turn/start` → 开始；`step/start` → +1；`turn/end` → 冻结 |

- 会话是否已停**不**用 `task.status`、`lastActivityAt` 猜测；`sessions` 服务是否仍持有 live Session 是第二道校验。
- 快照构建时对 `running` 任务做一次懒水合（读主会话事件）；之后由事件增量更新。读失败按未知处理，不误报补投。
- SSE：统计变化走既有 `task.updated`（整行 TaskView，含 `runtime`）；不新增事件名。Client 的 `task.updated` 合并逻辑无需改动即可获得新字段。

## 3. 「补投回报」可见性

Client 只在以下全部成立时显示按钮（Host 仍会在 `POST /commander/tasks/:id/repair-reply` 校验）：

1. `task.status === 'running'`；
2. `task.primarySessionId` 非空；
3. `runtime.round === task.round`；
4. `runtime.turnStateKnown === true` 且 `runtime.sessionRunning === false`。

正常回合在跑（`sessionRunning=true`）不显示；旧 Host / 读不到事件（`turnStateKnown=false`）不显示。

## 3.1 会话运行态与暂停按钮可见性（2026-12-17 修订）

`GET /commander/state` 的 `tasks[]`、SSE `task.updated` 的 `task` 新增两个可选加法字段（`running` / `queued` / `blocked` 且有 `primarySessionId` 时下发）：

```ts
sessionLive?: boolean     // 主会话是否仍挂在宿主 sessions 服务
sessionRunning?: boolean  // 主会话当前是否仍在执行回合（已停/回合结束/agent idle 为 false）
```

数据来源：

- `running`：复用 `runtime.sessionLive` / `runtime.sessionRunning`（事件回合边界 + sessions live 交叉校验）。
- `queued` / `blocked`：`sessions` live 状态；`running` 优先读 `agents.get(sessionId).status`，无法确认时回退当前轮 `turn/start|turn/end` 边界，最后回退 work link 状态。不写任务状态、不新增路由/存储字段。
- 快照与 SSE `task.updated` 都携带这两个字段，Client 整行覆盖后不会丢失。

Client 暂停按钮（`canPauseTask`，卡片与详情菜单共用）：

1. 仅 `running` / `queued` / `blocked` 且有 `primarySessionId`；
2. `running` 要求 `sessionLive !== false` 且 `sessionRunning === true`（回合已结束或会话已停不再显示暂停）；
3. `queued` 只要求会话仍 live（`sessionLive !== false`），明确已停隐藏；
4. `blocked` 仅在 `sessionRunning === true` 且 `sessionLive !== false` 时显示（`keepSession:true` 残留会话仍可补停）；默认 stop 后的 blocked 卡（session 已停）不显示；
5. 旧 Host 缺字段时 `running` 保留旧行为，`blocked` 保守隐藏。

## 4. 步数与 trace「轮次 · 步」的差异

- trace（dsh-trace-inspect）展示的是**当前 turn 内的 step 序号**（turn N / step M）；
- 本卡片的「N 步」是**当前任务轮内所有 turn 的 `step/start` 总数**（含审批/续跑产生的后续 turn）。
- 两者都不改状态机；卡片口径用于「这一轮已经做了多少步」，trace 口径用于「本回合第几步」。

## 5. 当前轮 token 用量与上下文占用（2026-12-28 加法）

`GET /commander/state` 的 `tasks[]`、SSE `task.updated` 的 `task.runtime` 增加以下可选只读字段（不新增路由、SSE 事件或存储字段）：

```ts
runtime?: {
  // …既有字段不变…
  roundTokens?: number          // 当前任务轮累计 token；无有效 usage 样本时缺省
  contextPct?: number           // 当前会话上下文占用 0..100；缺分子/窗口时缺省
  contextUsedTokens?: number    // 最近一次 provider usage 的 prompt 侧 token（input + cacheRead + cacheWrite）
  contextWindowTokens?: number  // 最近一次 request/context 的 contextWindow
}
```

### 5.1 当前轮 token 用量

- **数据源**：主会话事件的 `assistant/message.data.usage`（或同一事件内嵌 `stream` 的最后一个 `usage` chunk），以及 `assistant/attempt` 内嵌 stream 的最后一个 `usage` chunk。字段为 DSH `TokenUsage`：`inputTokens`、`outputTokens`、可选 `cacheReadTokens` / `cacheWriteTokens`。
- **口径**：`roundTokens = uncachedInputTokens + cacheReadTokens + cacheWriteTokens + outputTokens`（`reasoningTokens` 已含在 output 内，不重复加）。只累计当前任务轮事件，即 `event.time >= roundStartAt`（优先本轮 `dispatch.createdAt`，缺省 `task.createdAt`；与步数同源）。跨该轮全部 turn 累加，不取全会话 `tokenUsage` 投影的累计值。
- **替换/重试**：同一 `turn + step` 的后续样本替换前一样本；收到 `llm/retry-started` 后清空替换槽，重试 attempt 的用量再次累加。与 DSH `@deepseek-ai/dsh-token-meter` 的 `tokenUsage` 投影 fold 同语义。
- **实时刷新**：既有 `session/event` 订阅新增消费 `assistant/attempt`、`llm/retry-started`（以及既有 `assistant/message`）；结算事件到达即更新并走既有 `task.updated` 整行推送。步数在 `step/start` 立即 +1；token 在模型调用结算（`assistant/message` / `assistant/attempt`）时立即刷新。无有效样本（旧 Host / 无 usage / 流式未结算）时为 `undefined`，Client 显示 `—`。

### 5.2 会话上下文占用百分比

- **分子**：最近一次有效 provider usage 样本的 prompt 侧 token：`inputTokens + cacheReadTokens + cacheWriteTokens`（不含 output；与 DSH `contextPressure.pressureTokens` 同义），跨整个会话取最后一条，不按任务轮裁剪。
- **分母**：最近一条 `request/context.data.contextWindow`（正整数；路由没有提供时清除，与 DSH `contextPressure.contextWindow` 的 last-wins 一致）。
- **百分比**：`Math.min(100, Math.round(contextUsedTokens / contextWindowTokens * 100))`，即 DSH `contextOccupancy()` 的百分比算法。取最近一次已请求的上下文用量；不使用 `contextPressure.projectedTokens` 的下一请求预估值。
- **缺失降级**：分子或分母任一缺失 → `contextPct` 缺省，Client 不渲染上下文指标（不显示 `—` 占位，也不影响卡片其余内容或状态）。

### 5.3 Client 展示（详细卡）

- v0.5.28 起，标题下方、需求/会话行上方为统一的 body 指标带（淡色 tint 胶囊）：运行时长（时钟）、步数（列表，只显示数字）、本轮 tokens（三层堆叠令牌图标 + `414k` 这类紧凑数量，不用闪电、不显示百分比）、上下文（圆环 + `%`，按占用绿/琥珀/红，50/80 为界）、优先级（旗帜 + 低/普通/高/紧急）。运行时长/步数/本轮 tokens 仅 running 当前轮渲染；上下文对所有有主会话且当前轮可用的状态渲染；优先级所有详细卡渲染。完整数值（本轮 12,345 tokens、上下文窗口 128,000 tokens、会话上下文已用 47% 等）放在 `title`/`aria-label`。
- 运行中卡优先用同事件更新的 `runtime.contextPct/contextUsedTokens/contextWindowTokens`（缺失时回退 `sessionContext`）；其它状态用 Host 的 `sessionContext`。旧 Host / 缺字段时对应指标不渲染（不再显示 `—` 占位），其余指标与状态不受影响；紧凑卡不渲染 body 指标带；待验收看历史轮（`roundView.sessionId !== primarySessionId`）时不把当前会话占比冒充历史轮。
- 优先级从需求行右侧移到指标带（不重复）；第 1 轮与普通优先级默认隐藏。待验收的轮次切换与结论关键词合并到同一个 `dshc-review-panel`（浅底描边 + hairline 分隔）；正常能力计数不再常驻底栏，只保留“未选中能力”计数。

### 5.4 全状态 `sessionContext`（v0.5.27 加法）

`GET /commander/state` 的 `tasks[]` 与 SSE `task.updated.task` 增加可选只读字段（旧 Host 缺省）：

```ts
sessionContext?: {
  pct: number          // 0..100：min(100, round(usedTokens / windowTokens * 100))
  usedTokens: number   // 最近一次 provider usage 的 prompt 侧 token（input + cacheRead + cacheWrite）
  windowTokens: number // 最近一条 request/context 的 contextWindow
}
```

- **范围**：任意活跃状态（待派发/运行中/受阻/待验收/已验收），只要任务有 `primarySessionId`；没有主会话的任务不带该字段。`runtime` 仍只属于 running。
- **数据源**：DSH `sessionProjections` 的 `contextPressure` 视图。live Session 用 `getProjections(session, ['contextPressure'])`（旧 API 回退 `snapshot`）；无 live Session 时用 `sessionQuery.listSessions()` 的 SessionHeader 走 `getProjectionsFromCache(header, ['contextPressure'])`（零日志 I/O）。取 `pressureTokens`（prompt 侧）与 `contextWindow`；**不使用** `projectedTokens`。口径与 §5.2 / `runtime.contextPct` 一致。
- **snapshot**：对全部带 `primarySessionId` 的活跃任务批量 refresh 一次；读不到/未注册该投影/服务缺失 → 字段缺省，快照不报错。
- **实时**：监听 `assistant/message`、`assistant/attempt`、`request/context`（等本次事件派发结束的微任务后再读投影，避免 fold 未完成），值变化时重推该会话绑定任务的整行 `task.updated`；`emitTaskChange` 同步附上 tracker 的最近缓存值。不新增路由、事件名或存储字段。

### 5.5 主会话协作成员计数 `sessionMembers`（v0.5.34 加法；v0.5.35 Client 合并为单枚「智能体 N」）

`GET /commander/state` 的 `tasks[]` 与 SSE `task.updated.task` 增加可选只读字段（旧 Host 缺省）：

```ts
sessionMembers?: {
  subagents: number  // 根 session 的 subagentCatalog 子树内可达后代数（排除根自身）
  teammates: number  // 根 Team 开启时，上述后代中的 continuable teammate 数（排除根 Lead）；关闭时 0
}
```

- **数据源（DSH 0.3.0-rc.5 实读）**：`ctx.subagents.listDescendants(rootSessionId)`（`dsh-subagent` 的只读
  catalog 遍历：live/cached `subagentCatalog` 投影、不加载 Agent、不启动 turn）；Team 开关读
  `sessionProjections` 的 `agentTeam` 视图（live `getProjections` / 冷 `listSessions` header +
  `getProjectionsFromCache(header, ['agentTeam'])`；`enabled === true`）。
- **subagents 口径**：根 session 的 `subagentCatalog` 子树中所有可达后代（任意 depth，含孙级；
  `continuable` / `one-shot` / `external` / `unknown`）；按 Session id 去重；历史累计（不区分
  active/inactive、不要求 live）。**排除根自身**；`listDescendants` 返回的 diagnostic（unknown
  mode / 子目录不可读）也对应父 catalog 已记录的 child id，计入。
- **teammates 口径**：DSH 0.3.0-rc.5 的 Agent Teams 没有独立 teammate 实体或成员 API
  （旧 `team/member` 只是历史名册、不再授权，也不参与 `agentTeam` 投影）。Team 的成员 = 根的
  subagent 树；`list_agents` 与 Team task 的 member 校验都只认 **continuable 后代**。因此
  teammate = `agentTeam.enabled === true` 时、`kind:'child' && mode:'continuable'` 的后代去重数：
  排除根（Lead）；**teammate ⊆ subagent**（两者会重叠，不是互斥两类）。Team 关闭（或投影缺失）
  → teammates=0（Client 默认 0 不显示）。
- **缺失降级**：无 `subagents` 服务 / `listDescendants` 抛错 / 空目录以外读不到 → 字段缺省，不猜 0；
  空目录返回 `{0,0}`，Client 不渲染。无 `primarySessionId` 的任务不带该字段。
- **snapshot**：对全部带 `primarySessionId` 的活跃任务批量 refresh 一次（与 `sessionContext` 同批）。
- **实时**：监听 `subagent/catalog`（父目录增员，含后代会话的目录变化）、`team/mode`、`team/task`
  事件，微任务后按受影响根刷新；值变化时重推该根 session 绑定任务的整行 `task.updated`。
  `emitTaskChange` 同步附上 tracker 最近缓存值。不新增路由、事件名或存储字段。
- **Client（v0.5.35 合并）**：按用户反馈「只有 6 个智能体，为什么显示 2 个 6」，**不再渲染两枚胶囊**
  （无 `data-metric='subagents'` / `data-metric='teammates'`，也无 `users-outline` 图标），而是在
  context 后、priority 前**只渲染一枚** `data-metric="agents"` 的同规范 tint 胶囊：DSH primitives
  `agents-outline` 机器人线性图标 + **N = `sessionMembers.subagents`**（全部可达后代总数）。
  `title`/`aria-label` 写明明细：「智能体 {n}：子 agent {n}，其中 teammate {teammates}」；英文
  `Agents {n}: {n} subagents, including {teammates} teammates`（teammates=0 时如实写 0）。
  `subagents=0`（含旧 teammate-only 合成态 `{0,2}`）、无数据、旧 Host 缺字段 → 不显示。
  **不改 Host 字段、统计口径与刷新机制**；teammates 只作 tooltip 明细，不再单独渲染；仅主会话
  （非待验收历史轮）显示；紧凑卡不渲染；不新增布局规则，沿用既有 flex-wrap 与
  `@container card (max-width:208px)`。
