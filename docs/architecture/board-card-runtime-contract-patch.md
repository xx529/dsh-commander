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
