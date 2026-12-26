## v0.5.20 — 任务变更广播不再阻塞 Host 主线程（task_my4l0ifs8f5b8c 第 1 轮）

基于 v0.5.19（含并行会话 `task_my4jz1lj77ecc8` 的 Client「运行中卡计时/步数移至右上角」改动）发布。

### 根因

`emitTaskChange` 每收到一批运行中会话 runtime 事件，就同步执行两次全量 `stores.tasks.list()`（一次直接、一次 `countTaskStatuses`），读 695 任务 + 5130 条时间线并 JSON.parse，再广播 `task.updated` / `tasks.changed`。线上单次 0.4–0.8s；隔离副本实测 emit 同步路径 p50 **134.69ms**。review 任务的轮次摘要还每次全表读 `dispatches.list()`（96–117ms）。

### 改动（仅 dsh-commander Host 侧）

- **轻量内存索引**（`query/task-index.ts`）：`TaskStore.listDependencyFacts()`（SQLite 只取依赖派生字段 + `json_extract`，不读时间线、不解析整份 extra_json）、`revision()`、`subscribe()`；维护轻量依赖事实、**增量 counts**、会话→任务；`buildTaskView`/依赖派生改用轻量事实，`emitTaskChange`、`session/title`、`plugin:timeline/*` 不再全量 `tasks.list()`。绕过订阅的写入按 revision 检测并整份重建（启动构建一次约 14ms）。
- **广播节流合并**（`query/task-broadcast-scheduler.ts`）：leading + trailing，默认窗口 **300ms**（`DSH_COMMANDER_TASK_BROADCAST_WINDOW_MS` 可覆盖；`node --test` 下默认 0）；同一 taskId 只保留最新视图，窗口结束统一发；每批末尾用索引 counts 发一次 `tasks.changed`；pending 只在发出后清空，不丢最后状态。
- **dispatch 按任务查**：新增 `dispatches.listByTask(taskId)`（走 `idx_dispatches_task_created`），替换 `emitTaskChange`、`roundStartAtOf`、快照 review 摘要、任务详情的 `dispatches.list()` 全表读（~1ms vs 96–117ms）。
- 未改 DSH 宿主核心、Client UI、状态机/权限/路由/DDL、`session-controller.list`、foreign-sessions。

### 前后对照（同一 live 库副本 695 任务 / 5130 时间线，隔离进程，同一组探针）

| 指标 | 旧实现（v0.5.19 Host） | 新实现（300ms 窗口） |
|---|---:|---:|
| emit 同步路径 p50 / p90 | 134.69 / 148.38 ms | **0.13 / 0.21 ms** |
| 每 emit `tasks.list()` 调用 | 2 | **0** |
| 20 次 runtime 事件 `tasks.list()` 调用 | 40 | **0** |
| 事件循环 lag p99（中位） | 140.39ms | **3.78ms** |
| >100ms stall（每 20 事件） | 20 | **0** |
| HTTP 探针 p99（中位） | 142.77ms | **4.08ms** |
| `task.updated` 帧数（20 事件） | 20 | **4**（合并，含最后状态） |
| review 标题广播（8 次）lag p99（中位） | 326.5ms | **2.21ms** |

### 验证

- typecheck PASS；全量 **1299/1299**（新增 13 条：索引增量 counts / 轻量事实与全量 truth + `buildTaskView` 逐字段一致、外部直写 revision 重建、节流合并/最后状态/计数每批一次、Host 集成广播不触发 tasks 表 entries()、turn/end 计数一致、依赖/归档派生字段正确、`dispatches.listByTask`）。
- build / build:native / verify-bundle PASS。
- 详见 `docs/validation/task-broadcast-index-2026-12-26/REPORT.md`。

### 生效方式

本次是 **Host 侧插件代码**：安装 v0.5.20 后需 **⌘Q 完全退出 DSH 并重新打开** 才会加载新 Host 代码（仅 ⌘R 硬刷新不会换 Host 代码）。未自动重启，由用户选择时机。安装后当前进程内仍是旧代码，重启后可用 Inspector/探针复测；若仍明显 stall，优先看 `session-controller.list` 冷投影（宿主核心，未改）与环境 CPU 争抢。
