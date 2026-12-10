# 看板「运行中」卡片 · 实时工作状态契约补丁（2026-12-10）

> 范围：只给看板运行中卡片的 `runtime` 投影增加「当前动作 + 最近工具调用」的只读字段，并新增卡片内的只读展示。不改任务状态机、派发、存储字段、五列映射与计数口径，不新增后端服务。

## 0. 参考：dsh-trace-inspect 怎么展示 tool

参考仓库 `/Users/lzx/Documents/GitHub/dsh-trace-inspect`（侧边栏轮次轨迹页）的做法：

| 需要的信息 | trace-inspect 的来源 |
|---|---|
| 工具名 | `tool/call.data.name` |
| 参数 | `tool/call.data.arguments`（JSON 字符串，wire 上按 `ARGS_CAP` 截断） |
| 调用/结果配对 | `tool/call.data.callId` ↔ `tool/result.data.callId` |
| 成功/失败 | `tool/result.data.error`（`{name,code}`）或 `data.isError === true` / `data.message.isError === true` |
| 耗时 | 端上以 `tool/call.time` / `tool/result.time` 求差（`trail-model.ts` 的 `startedAt` / `endedAt`） |
| 参数摘要 | `src/client/tool-summary.ts` 的 `summarizeToolCall()`：`bash` 取命令首行（无则 `description`），`read/write/edit` 取文件名，`glob/grep` 取 pattern，MCP 拆 `mcp__server__tool`，未知工具取首个可读参数 |
| 展示 | 折叠行「工具名 + 一行摘要」；展开看完整参数/结果；失败行带 error |

本插件不能直接复用其 UI（依赖 better-sidebar 与对方设计 token），但**数据口径与摘要算法同源**：在 Host 侧实现同一套 `tool/call` / `tool/result` 折叠与参数摘要，卡片只消费已经压缩成一行、最大 120 字的 `detail`。

## 1. 数据来源：复用现有实时事件通道，不新增接口

| 层 | 现有能力 | 本功能用法 |
|---|---|---|
| Host 事件 | `ctx.on('session/event')`；`src/host/query/task-runtime.ts` 已按 `findWorkLink(sessionId)` 把工作会话映射到任务 | 在同一 tracker 里增量消费 `tool/call`、`tool/result`、`assistant/message` |
| 冷启动/重启 | 快照构建时对 running 任务 `ensure()` → `readSessionEvents(ctx, sessionId)` 读完整日志 | 水合时按 `roundStartAt` 过滤后一次性折出最近 5 条工具 |
| 推送 | 既有 SSE `task.updated`（整行 `TaskView`，含 `runtime`） | 活动数据挂在 `runtime.activity`，**不新增事件名、不新增路由** |
| Client | `store` 的 `task.updated` 整行覆盖 + `useSyncExternalStore` | 运行中卡片读取 `task.runtime.activity` |

结论：插件侧**拿得到实时流**（与现有运行时长/步数完全同一条通道），无需轮询、无需新服务。唯一限制是事件来源仍是宿主 `session/event`；会话被宿主停掉后只有 `sessions` 服务的 live 校验能发现，因此事件断流/会话停止按第 5 节显示为失败态。

## 2. 加法字段

`GET /commander/state` 的 `tasks[]`、SSE `task.updated` 的 `task.runtime` 新增可选 `activity`：

```ts
runtime?: {
  // …既有字段不变…
  activity?: {
    phase: 'starting' | 'thinking' | 'waiting' | 'tool' | 'ended'
    current?: TaskToolActivity        // 最近一条工具；有并行时优先仍在执行的
    recent: TaskToolActivity[]        // 最新在前，≤5 条
    lastEventAt?: number              // 本轮回合/步骤/工具/助手消息的最后事件时间
    turnStartedAt?: number            // 本回合 turn/start
    lastReplyAt?: number              // 最近 assistant/message（区分「思考中/等待回复」）
    toolCalls: number                 // 本轮工具调用总数
  }
}

interface TaskToolActivity {
  callId: string
  name: string
  detail: string          // 参数摘要，单行、已截断（≤120 字），不下发完整参数
  startedAt: number
  endedAt?: number
  durationMs?: number
  status: 'running' | 'done' | 'error'
  error?: string          // 工具错误名，或 'session-stopped' / 'turn-ended'
}
```

兼容性：字段可选。旧 Client 忽略；旧 Host 不返回时卡片不渲染活动块，其余行为不变。`runtime.round / task.round` 对齐规则沿用既有契约。

### 2.1 phase 口径

| phase | 判定 |
|---|---|
| `starting` | 本轮还没有任何 turn/工具/助手事件（刚派发） |
| `thinking` | 回合在跑，没有 running 工具，且最近一条 assistant 文本早于最近工具（含步骤/回合起点） |
| `tool` | 回合在跑，且 `recent` 里存在 `status === 'running'` |
| `waiting` | 回合在跑，没有 running 工具，最近一条 assistant 文本晚于最近工具 |
| `ended` | `turn/end` 已到，或会话不再 live |

`sessionLive=false` 时：仍在 running 的工具统一标成 `error`（`error='session-stopped'`），phase 归 `ended`；`turn/end` 到达时仍在跑的工具标 `error='turn-ended'`。不猜测「成功」。

## 3. 信息层级

### 3.1 详细卡（默认密度）

在「三行身份 → 依赖条/阻因」之后、底行之前插入活动块，固定 3 行迷你时间线，避免工具到达时卡片跳高：

```
┌────────────────────────────────────────┐
│ ● bash  npm run build --watch          │  ← 第一行：脉冲点（live）/状态点 + 工具名 + 参数摘要
│   执行中 · 5s 前                        │  ← 第二行：动作状态 + 距现在多久
│   ✓ read   src/host/index.ts    120ms  │  ← 迷你时间线 3 行，最新在前
│   ✓ edit   src/host/api/sse.ts   34ms  │
│   ● bash   npm run build --watch        │  （无工具时显示 3 个占位槽，保持高度）
└────────────────────────────────────────┘
```

- 第一行：`current` 存在时显示工具名 + `detail`（CSS 单行省略，tooltip 给全摘要）；无工具时显示 phase 文案（思考中 / 等待回复 / 刚派发…），失败态优先显示「会话已停止 / 事件流已断开 / 较久无新事件」。
- 第二行：`状态 · Ns/m/h 前`；`running` 的耗时由 Client 每秒自增，`done/error` 用 `endedAt`；无工具时只显示距现在多久，避免与第一行重复。
- 迷你时间线：最新 3 条，圆形状态点 + 工具名 + 摘要 + 耗时/失败标记。
- hover / 键盘聚焦：在卡片内绝对定位展开「本轮工具轨迹」浮层（≤5 条，含成功/失败、耗时、完整摘要、更新时间和连接状态），浮层 `pointer-events: none`，不占文档流，**不改变卡片高度、不推开相邻卡片**。

### 3.2 紧凑卡

只在已有的「工作区」这一行右侧追加 `● 工具名`（单行、省略、不换行），**不新增行、不撑高卡片**；无工具时 `● 等待` / `● 思考中` / `● 等待回复` / `● 已结束`（短标签），失败态显示 `● 会话已停止` / `● 事件流断开`。`title` 提供摘要。

### 3.3 状态

| 状态 | 卡片表现 |
|---|---|
| 空态（刚派发） | 灰点 +「刚派发，等待会话响应」；3 个虚占位时间线，不显示 0ms 之类假数据 |
| 会话停止 | 红点 +「会话已停止 · 2m 前」；running 工具显示失败（`session-stopped`） |
| 事件断流 | SSE `connection !== 'live'` 且卡片仍在跑：琥珀色 +「事件流已断开 · 2m 前」 |
| 长时间无事件 | 回合在跑、无 running 工具、`>2min` 无事件：琥珀色 +「2m 无新事件」 |
| 回合结束 | 灰点 +「本轮已结束」，保留最近工具供回看 |

## 4. 刷新与性能

- **只对 running 卡生效**：活动块只在 `task.status === 'running' && runtime.round === task.round` 时挂载；其它卡片零额外开销。
- **Host 合并推送**：`turn/start`、`step/start`、`turn/end` 保持既有立即 `task.updated`；高频的 `tool/call` / `tool/result` 走 150ms 尾随合并（同一任务一个窗口最多推一次整行）。SSE 事件名与客户端合并逻辑不变。
- **Client 不做全量重算**：活动视图由纯函数 `deriveActivityView()` 生成；活动块只挂在 running 卡上，仅该块每秒 tick 相对时间（其它卡无 interval），工具列表不随秒数重算。
- **不新增轮询**：冷启动/重连沿用快照水合；断流由 `connection` 状态和 `lastEventAt` 判定。
- **hover 不触发网络请求**：浮层数据全部来自已经下发的 `recent`。

## 5. 明确不做

- 不改任务数据模型（`TaskRecord` / 7 张表 / 状态机）。
- 不引入新后端服务、新 SSE 事件、新 HTTP 路由。
- 不下发完整工具参数/结果（只下发 120 字摘要），避免看板快照膨胀与敏感内容外泄。
- 不在卡片上做工具参数编辑或重跑。
