# 看板「运行中」卡片 · 实时工作状态契约补丁（2026-12-10）

> 范围：只给看板运行中卡片的 `runtime` 投影增加「当前动作 + 最近工具调用」的只读字段，并新增卡片内的只读展示。不改任务状态机、派发、存储字段、五列映射与计数口径，不新增后端服务。

## 0. 参考：dsh-trace-inspect 怎么展示 tool

参考仓库 `/Users/lzx/Documents/GitHub/dsh-trace-inspect`（侧边栏轮次轨迹页）的做法：

| 需要的信息 | trace-inspect 的来源 |
|---|---|
| 工具名 | `tool/call.data.name` |
| 参数 | `tool/call.data.arguments`（JSON 字符串，wire 上按 `ARGS_CAP` 截断） |
| 调用/结果配对 | `tool/call.data.callId` ↔ `tool/result.data.message.toolCallId`（兜底 `data.message.source.callId`；兼容旧形态 `data.callId`） |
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
  detailSource?: 'description' | 'fallback'  // 摘要取自 description 还是工具兜底；无摘要时缺省
  startedAt: number
  endedAt?: number
  durationMs?: number
  status: 'running' | 'done' | 'error'
  error?: string          // 工具错误名，或 'session-stopped' / 'turn-ended'
}
```

兼容性：字段可选。旧 Client 忽略；旧 Host 不返回时卡片不渲染活动块，其余行为不变。`runtime.round / task.round` 对齐规则沿用既有契约。

### 2.1 摘要取值优先级（第 3 轮）

每条工具摘要按以下顺序取值，命中即停止：

1. **`description`**：在工具参数里逐层（BFS，浅层优先）查找键名 `description`，只接受 trim 后非空的字符串；顶层没有就找嵌套对象/数组，最多 6 层 / 500 个节点。
2. **工具特定兜底**：
   - `bash/shell/exec` → `command` 首行；
   - `read/read_image/write/edit/append` → `file_path` 或 `path`；
   - `glob/grep/search` → `pattern` 或 `query`；
   - `web_search` → `query`；`web_fetch` → `url`；
   - `todo_write/todo_read` → `N 项`；`skill` → 技能名；
   - MCP / 未知工具 → 首个可读参数（`key value` / `N 项` / `N 个参数`）。
3. **原始字符串兜底**：只有 `arguments` 不是合法 JSON 对象时才用原始字符串首行；合法对象缺字段时返回空串，绝不把 `{}`、`undefined`、`null` 当摘要。

健壮性：`description` 为空串/纯空白/对象/数组/数字/布尔/`null` 时视为没有，继续回退；所有结果统一单行化并截断到 120 字（119 字 + `…`）。`detailSource='description'` 时卡片在工具名后显示 `·` 再接摘要；兜底不显示该点号。

展开列表里的每一条使用同一 `detail` / `detailSource`，混排（一条带 description、一条不带）时各自展示。

### 2.1 phase 口径

| phase | 判定 |
|---|---|
| `starting` | 本轮还没有任何 turn/工具/助手事件（刚派发） |
| `thinking` | 回合在跑，没有 running 工具，且最近一条 assistant 文本早于最近工具（含步骤/回合起点） |
| `tool` | 回合在跑，且 `recent` 里存在 `status === 'running'` |
| `waiting` | 回合在跑，没有 running 工具，最近一条 assistant 文本晚于最近工具 |
| `ended` | `turn/end` 已到，或会话不再 live |

`sessionLive=false` 时：仍在 running 的工具统一标成 `error`（`error='session-stopped'`），phase 归 `ended`；`turn/end` 到达时仍在跑的工具标 `error='turn-ended'`。不猜测「成功」。

## 3. 信息层级（2026-12-10 第 4 轮修订）

### 3.1 详细卡：默认一行，点击展开

```
折叠（默认，只占一行；◌ = 进行中转圈，✓ = 完成，✕ = 失败）：
┌───────────────────────────────────────────────┐
│ ◌ bash · 监听构建并增量重新打包          5s ⌄ │
└───────────────────────────────────────────────┘

点击后（高度 200ms 过渡，每行不再有「执行中/完成」文字）：
┌───────────────────────────────────────────────┐
│ ◌ 本轮工具轨迹                    12 次工具调用 ⌃ │
│   ◌ bash · 监听构建并增量重新打包        5s     │
│   ✓ write  docs/...md                 340ms   │  ← 无 description：路径兜底
│   ✓ edit   src/client/BoardPage…       1.2s    │
│   ✓ read   src/client/styles.ts        80ms    │
│   ✓ grep   dshc-board-card-…           16ms    │
└───────────────────────────────────────────────┘
```

- 状态只由 icon 表达：进行中转圈、完成打勾、失败叉；折叠行与展开行都不渲染「执行中/完成/失败」文字。失败工具的原始错误名仍在行 `title` 与 icon `aria-label` 里。
- 环境级降级（`会话已停止` / `事件流已断开`）保留文字：这两种状态无法只靠一个图标区分，文字是必要的失败说明。
- 2026-12-17 修订：运行中卡片移除「较久无新事件」提示及其判定/样式（用户反馈）；Host 仍保留 `lastEventAt` 数据字段，Client 不再据「长时间无事件」做降级显示。
- icon → 工具名间距为 **6px**，直接复用 `.dshc-board-card-identity-row` 的 `--dshc-board-identity-x-gap`（卡片身份行：工作区/需求/轮次）；展开行 `column-gap` 同源。
- 没有工具时仍显示脉冲点 +「思考中 / 等待回复 / 刚派发…」。
- 点击折叠行展开最近 `ACTIVITY_EXPANDED_LIMIT = 5` 条；再次点击 / 点外部 / `Esc` 收起。hover 只提亮，不作为展开触发。时间仍按第 2 轮口径：进行中自增、完成固定、缺 endTime 不显示时间。
- 展开容器 `height: 0 ↔ n × 24px`，CSS `transition: height 200ms`。
- 新工具到达：新行 `data-fresh` 滑入/淡入（220ms），旧行用 FLIP `transform` 从旧位置过渡到新位置；连续多条在同一帧合并动画，不逐条排队。
- `prefers-reduced-motion: reduce`：`data-motion="instant"`，高度与行入场直接跳变。
- 浮层/换行不再使用；展开列表在活动块内部占位，卡片高度随展开过渡，不再弹浮层。

### 3.2 紧凑卡

保持第 1 轮形态：工作区行右侧 `● 工具名`（单行、省略、不换行），**不新增行、不撑高卡片**；无工具时 `● 等待 / 思考中 / 等待回复 / 已结束`，失败态 `● 会话已停止 / ● 事件流断开`。

### 3.3 工具时间口径（第 2 轮修复）

| 状态 | 显示 | 刷新 |
|---|---|---|
| 进行中 | `formatToolDuration(now - startedAt)`，如 `3s` / `3.9s` | 只有该行 `LiveTime` 每秒自增 |
| 已结束（有 `durationMs` 或 `endedAt`） | **固定** `formatToolDuration(durationMs 或 endedAt-startedAt)` | 不再随时间变化，不挂 interval |
| 已结束但 `durationMs` 与 `endedAt` 都缺失 | 状态显示「已完成」，**不显示时间** | 不递增 |
| `startedAt` 缺失的进行中工具 | 状态显示「执行中」，不显示假时间 | — |

`callId` 配对优先用 id：`tool/result` 的真实 id 在 `data.message.toolCallId` / `data.message.source.callId`（顶层 `data.callId` 是旧形态兼容）。取不到 id 时，Host 只在「恰好一条工具仍在执行」时兜底配对；并行多条不猜，避免把结果安给错误工具。若 id 取错导致并行批次的结果全部配不上，工具会一直停在「执行中」直到回合结束被标失败——这正是 2026-12-11 修复的回归（图标化后表现为所有已完成工具仍在转圈）。

### 3.4 状态

| 状态 | 卡片表现 |
|---|---|
| 空态（刚派发） | 灰点 +「刚派发，等待会话响应」，不显示假时间 |
| 会话停止 | 红点 +「会话已停止」；running 工具显示失败（`session-stopped`） |
| 事件断流 | SSE `connection !== 'live'` 且卡片仍在跑：琥珀色 +「事件流已断开」 |
| 回合结束 | 灰点 +「本轮已结束」，保留最近工具供展开回看 |

## 4. 刷新与性能

- **只对 running 卡生效**：活动块只在 `task.status === 'running' && runtime.round === task.round` 时挂载；其它卡片零额外开销。
- **Host 合并推送**：`turn/start`、`step/start`、`turn/end` 保持既有立即 `task.updated`；高频的 `tool/call` / `tool/result` 走 150ms 尾随合并（同一任务一个窗口最多推一次整行）。SSE 事件名与客户端合并逻辑不变。
- **Client 时间刷新**：进行中工具由 `LiveTime` 小组件每秒 tick，只有这一行重渲染；已完成行 `React.memo` + 固定耗时；父级活动更新不会重渲染它们，无 running 工具时也不再有额外的 1s tick。
- **不新增轮询**：冷启动/重连沿用快照水合；断流由 `connection` 状态和 `lastEventAt` 判定。
- **展开不发请求**：列表数据全部来自已经下发的 `recent`。

## 5. 明确不做

- 不改任务数据模型（`TaskRecord` / 7 张表 / 状态机）。
- 不引入新后端服务、新 SSE 事件、新 HTTP 路由。
- 不下发完整工具参数/结果（只下发 120 字摘要），避免看板快照膨胀与敏感内容外泄。
- 不在卡片上做工具参数编辑或重跑。
