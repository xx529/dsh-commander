# dsh-commander 任务变更广播优化（v0.5.20 · 2026-12-26）

> 任务 `task_my4l0ifs8f5b8c` 第 1 轮。
> 承接 `task_my4k9lee215da6`「排查 DSH 页面切换与按钮点击响应迟钝的原因」已证实结论（`/Users/lzx/Documents/agent-workspace/dsh-sluggish-diagnosis-20261226/REPORT.md`）。
> 范围：**仅 dsh-commander Host 侧**（`packages/dsh-commander/src/host/**`）+ 测试/基准/文档；未改 DSH 宿主核心、未改 Client UI、未改状态机/权限/路由契约、未改 DDL。
> 并发：基于 `origin/master` **1069e28**（v0.5.19，已含并行任务 `task_my4jz1lj77ecc8` 的 Client「运行中卡计时/步数移至右上角」改动）rebase 后开发/发布；发布前再次 fetch 对齐；版本号取最新 **0.5.19 → 0.5.20**。另一会话在独立 worktree `running-time-topright` 操作，未互相覆盖。

## 0. 一句话结论

`emitTaskChange` 原来每收到一批 runtime 事件就同步执行两次全量 `stores.tasks.list()`（读 695 个任务 + 5130 条时间线并 JSON.parse），隔离副本实测单次同步路径 **p50 134.69ms**；改为**内存轻量依赖事实索引 + 增量 counts + 300ms leading/trailing 广播合并**后，同一路径 **p50 0.13ms（≈1000× 更快）**、20 次运行中事件期间 `tasks.list()` 调用 **40 → 0**、事件循环 lag p99 **140.39ms → 3.78ms**、HTTP 探针 p99 **142.77ms → 4.08ms**、>100ms stall **20 → 0**；全量测试 **1299/1299**。

## 1. 根因回顾（诊断已证实，本轮源码复核）

- 链路：`session/event` → `task-runtime`（150ms 工具事件合并）→ `onRuntime(taskId)` → `broadcastTaskChange(task)` → `emitTaskChange`。
- `emitTaskChange`（旧 `host/index.ts:209`）：
  - `buildTaskView(task, { lookup: id => stores.tasks.get(id), tasks: stores.tasks.list(), ... })` —— **全量 list 第 1 次**；
  - `sse.broadcast('tasks.changed', { counts: countTaskStatuses(stores.tasks.list()), ... })` —— **全量 list 第 2 次**。
- `stores.tasks.list()` 读 `task_timeline` 全表 5130 行逐行 `rowToTimeline` + `JSON.parse(changes_json/deps_json)`，再读 695 行 `tasks` 并解析整份 `extra_json`（acceptance/reportMaterials 等，共 3.6MB）；隔离副本单次 **66–80ms**，线上争抢后 0.4–0.8s。Inspector 12 份抓包：`emitTaskChange` 21.71% / `broadcastTaskChange` 21.02% / `tasks.list` 20.59%；短 stall 68–89% 来自这条链。
- 同一路径另一处全表读：`emitTaskChange` 为 `status='review'` 任务构建轮次摘要时 `stores.dispatches.list()`（1006 条，**96–117ms**）；`session/title` 处理器还先全量 `stores.tasks.list()` 扫一遍，再走 `emitTaskChange`（每次 title 事件 3 次全量 list + 1 次 dispatches 全表）。
- 本轮未改的次要/放大因素：`session-controller.list` 冷投影（1831 文件/165MB，DSH 宿主核心）、环境 CPU 争抢、Client 重渲染（未证实）。

## 2. 改了什么（机制）

### 2.1 轻量依赖事实索引（`src/host/query/task-index.ts` 新增）

- `TaskStore` 新增三个能力（`store/tasks.ts` + `store/sqlite/tasks.ts`）：
  - `listDependencyFacts()`：SQLite 只取 `id/title/status/archived_from/report_outcome/primary_session_id` 列 + `json_extract(extra_json, '$.reportPending' | '$.reportSummary.text' | '$.unlock')` 小字段 + `task_dependencies` 行；**不读 `task_timeline`、不把整份 extra_json 解析到 JS**。隔离副本一次全量事实读取 **~14ms**（对比 tasks.list 66–80ms + 时间线 JSON.parse）。
  - `revision()`：任务写入版本单调递增（SQLite 按 db 对象共享；legacy JSON 用模块级计数，仅测试用）。
  - `subscribe(listener)`：本 store 实例每次 `put/update/appendTimeline` 成功后同步回调。
- 索引内容：`TaskDependencyFact`（`schema.ts` 新增：`id/title/status/dependsOn/unlock/archivedFrom/reportPending/reportOutcome/reportSummary/primarySessionId`）、**增量状态计数**（与 `countTaskStatuses` 同口径：9 个状态键 + 未知状态）、`primarySessionId → taskIds`、全部轻量事实数组。
- `buildTaskView` 与 `tasks/dependencies.ts` 的依赖派生函数参数改为 `TaskDependencyFact` / `TaskDependencyLookup`（`TaskRecord` 结构兼容，现有调用方不变）；`emitTaskChange` 的 `lookup` 用 `taskIndex.lookup`、`tasks` 用 `taskIndex.all()`。
- `session/title` 与 `plugin:timeline/*` 处理器：`stores.tasks.list()` 全量扫描改为 `taskIndex.idsByPrimarySession(sessionId)` → 只 `stores.tasks.get(id)` 对应任务。

### 2.2 失效 / 重建与竞态

- **正常增量**：写入成功 → `subscribe` 回调 → 索引 O(1) 更新事实、counts、bySession；同时 `revision` 对齐。
- **失效重建**：`sync()` 比较 `store.revision()` 与索引记录的版本；不一致（绕过订阅的写入：另建 store 实例 / 测试直写 / 漏通知）→ 下次读取前 `listDependencyFacts()` 整份重建。`onWrite` 发现版本不是 +1（版本跳跃）时标记失效，下次 `sync` 重建，不会把外部写入吞掉。
- **启动**：`apply` 中 `createTaskIndex` 后立即 `sync()` 构建一次（隔离副本 13.9–14.62ms，695 条事实），之后全部走增量。
- **外部写入后读取**：索引的 `lookup/all/counts/idsByPrimarySession` 入口都会先 `sync()`，所以读到的 counts 与 `countTaskStatuses(stores.tasks.list())` 一致。
- **广播竞态**：`emitTaskChange` 仍按既有逻辑（`broadcastTaskChange` 对 queued/blocked 异步解析会话状态后校验 `status/sessionId/round` 未变才 emit）计算视图；调度器 pending 用 `Map<taskId, TaskView>` 覆盖式保留最新视图，窗口结束时统一发；**pending 只在 trailing 实际发出后才清空**，因此连续变更不丢最后一次；窗口结束后下一个变更重新 leading。

### 2.3 广播节流合并（`src/host/query/task-broadcast-scheduler.ts` 新增）

- **leading + trailing**：窗口关闭时首个变更立即发（交互反馈不延迟）；窗口内同一 `taskId` 后续变更只保留最新视图，窗口结束统一发；每批末尾用 `taskIndex.counts()` 发**一次** `tasks.changed`。
- 默认窗口 **300ms**（`DEFAULT_TASK_BROADCAST_WINDOW_MS`）；`DSH_COMMANDER_TASK_BROADCAST_WINDOW_MS` 可覆盖；`node --test` 下默认 0（保持既有集成用例时序，节流语义由专门用例覆盖）。
- `dispose` 清定时器与 pending；`sse` 的 `rev` 语义不变（每次 broadcast 自增；`task.updated`/`tasks.changed` 仍带 `rev`）。

### 2.4 同路径的 dispatch 全表读消除

- `DispatchStore` 新增 `listByTask(taskId)`（SQLite 走既有 `idx_dispatches_task_created` 索引：`WHERE task_id = ? ORDER BY created_at, id`；legacy 过滤+排序）。
- 替换：`emitTaskChange` 的 review 轮次摘要、`roundStartAtOf`（runtime 水合）、`buildSnapshot` 的 review 派发摘要（只对活跃 review 任务按任务查）、`GET /commander/tasks/:id` 详情。
- 实测：`dispatches.list()` **96–117ms** → `listByTask` **~1.0ms**。

## 3. 正确性 / 回归验证

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck（host + client） | PASS | `evidence/typecheck.log` |
| 全量测试（unit + integration + client） | **1299/1299 PASS** | `evidence/test.log` |
| build（host + client + window） | PASS | `evidence/build.log` |
| build:native（源码未改，缓存重建） | PASS | `evidence/build-native.log` |
| verify-bundle | `ok=true, failed=[]` | `evidence/verify-bundle.json` |
| 产物 SHA | 见 `evidence/built-sha256.txt` | `evidence/built-sha256.txt` |

新增 13 条测试（都能在旧实现上失败）：

- `tests/unit/task-index.test.ts`（4）：SQLite 索引增量 counts / 轻量事实与全量 truth 一致（依赖/归档/取消/报告字段、appendTimeline）；逐任务 `buildTaskView` 结果与全量记录逐字段一致；另建 store 实例直写后 revision 重建；legacy JSON 外部直写重建；`dispatches.listByTask` 与全量 filter 等价且按 created_at,id 排序。
- `tests/unit/task-broadcast-scheduler.test.ts`（6）：leading 立即发 / 窗口内覆盖 / trailing 发最新状态 / counts 每批一次；无 pending 不重复发；不丢最后变更；windowMs≤0 逐条立即发；flush/dispose；环境变量与默认窗口。
- `tests/integration/task-broadcast-index.test.ts`（3）：
  - 广播路径**不触发 tasks 表 `entries()`**（旧实现为 3 次全量 list：title 处理器 1 + emit 2）；节流窗口内多任务合并为 leading+trailing，最后状态不丢；`tasks.changed` counts 与全量 truth 一致。
  - `turn/end` 状态迁移（running→review）后 `tasks.changed` counts 与 `countTaskStatuses(stores.tasks.list())` 一致。
  - 依赖状态变化（外部直写）后 `task.updated` 的 `waitingFor/gatingWaitingFor/ready/dependencyEdges/state` 随索引重建正确（review→done→archived）。

既有 1286 条用例全部保持通过；新增后 1299/1299。

## 4. 性能修复前后对照（同一组探针 / 同一 live 库副本）

**环境**：隔离 Node 进程；`DSH_HOME`/`DSH_COMMANDER_SQLITE_PATH` 指向 live 库只读副本（**695 任务 / 5130 时间线**，`task_timeline` 最大 59 行/任务）；`NODE_TEST_CONTEXT=bench` 关闭后台定时器；旧实现 = **v0.5.19 安装产物 `lib/host`（Host 代码与 v0.5.18 逐字节相同，`git diff 21111f8 1069e28 -- src/host` 为空）**，新实现 = 本轮构建 `lib/host`。
**探针**：`tests/perf/task-broadcast-bench.mjs`（事件循环 lag 每 5ms 自调度 setTimeout；HTTP 每 15ms `GET /commander/health`；`CommanderDatabase.stmt` 计数全量 list / 全量时间线 SQL；SSE 帧数）与 `tests/perf/task-emit-microbench.mjs`（emit 同步路径耗时）。
**数据**：3 轮（runtime）/2 轮（review-title）顺序运行的中位数（范围见 `evidence/bench-summary.json`）。

### 4.1 运行中任务 runtime 事件（20 次 step/start，间隔 30ms；新实现窗口 300ms）

| 指标 | 旧实现（v0.5.19 Host） | 新实现（v0.5.20，300ms） | 变化 |
|---|---:|---:|---:|
| `emitTaskChange` 同步路径 p50 / p90（microbench，3 轮） | **134.69 / 148.38 ms** | **0.13 / 0.21 ms** | ≈**1036×** / ≈706× |
| 每 emit 的 `tasks.list()` 调用（microbench） | 2 | 0 | −100% |
| `tasks.list()` 调用（20 事件，含时间线全扫） | **40** | **0** | −100% |
| 全量时间线扫描次数 | 40 | 0 | −100% |
| 事件循环 lag p90（中位） | 132.15ms | 1.00ms | −99.2% |
| 事件循环 lag p99（中位） | **140.39ms** | **3.78ms** | **−97.3%** |
| 事件循环 lag max（中位） | 141.87ms | 4.57ms | −96.8% |
| >100ms stall 次数（每 20 事件） | **20 / 20** | **0 / 20** | −100% |
| HTTP 探针 p99（中位） | **142.77ms** | **4.08ms** | **−97.1%** |
| `task.updated` 帧数（20 事件） | 20 | **4** | 合并（含最后状态） |
| `tasks.changed` 帧数 | 20 | **4** | 每批一次 |
| 20 事件总耗时 | 3338ms | 1159ms | −65% |

新实现不节流（窗口 0）对照：lag p99 4.86–5.04ms、max 5.23–5.66ms、0 个 >100ms stall、`tasks.list()` 0、`task.updated` 20 帧——说明**主要收益来自索引（每事件成本），节流合并是额外收益**。
（单次旧实现 emit 同步耗时 134.69ms 是隔离副本冷/热混合值；诊断报告线上为 0.4–0.8s，是同一路径在争抢/GC 下的放大。）

### 4.2 review 任务标题事件（8 次 session/title，间隔 30ms；旧路径 = title 全量 list + emit 2 次 list + dispatches 全表）

| 指标 | 旧实现 | 新实现（300ms） | 变化 |
|---|---:|---:|---:|
| `tasks.list()` 调用（8 事件） | **24** | **0** | −100% |
| 事件循环 lag p99（中位） | **326.5ms** | **2.21ms** | −99.3% |
| 事件循环 lag max（中位） | 346.47ms | 3.45ms | −99.0% |
| HTTP 探针 p99（中位） | 337.9ms | 3.73ms | −98.9% |
| `task.updated` 帧数 | 8 | 2 | 合并 |

### 4.3 其余读取（同一副本，独立测量）

- `tasks.list()`（695 任务 + 5130 时间线）：66–80ms。
- 轻量事实全量构建 `listDependencyFacts()`（仅初始/失效重建，非每次广播）：约 **14ms**（microbench `initialBuildMs` 13.9–14.62ms）。
- `dispatches.list()`：96–117ms → `dispatches.listByTask(review task)`：**~1.0ms**。

## 5. 发布与安装

- **版本**：`0.5.19 → 0.5.20`（发布前 fetch 对齐 `origin/master` = 1069e28 v0.5.19，已含并行任务 `task_my4jz1lj77ecc8` 的 Client 改动；未覆盖）。实现提交 `59f9a5a5f6871b34e00c0f638eaf08ac11e75bde`；annotated tag `v0.5.20`（tag object `47dd656d49229116127a462038ba83a131a86d53` → `59f9a5a…`）；GitHub Release：`https://github.com/xx529/dsh-commander/releases/tag/v0.5.20`。
- **Release 资产**（`gh release view v0.5.20` 读回；下载回读 SHA 与本地一致）：
  - `dsh-commander-0.5.20-release.tgz` — SHA256 `4d35c818d1085030d0856a506c3ae2b5223150e744af1abe3dc88895a09d5c4a`（3,280,178 B）；
  - `dsh-commander-shell-darwin-arm64` — SHA256 `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（5,799,808 B）；
  - `dsh-commander-shell-darwin-arm64.sha256` — SHA256 `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`（99 B）。
- **tarball 校验**：解包后 `package.json` version=0.5.20、**无 `scripts.prepare`**、`engines.dsh` 保持 `>=0.2.0-rc.2 <0.4.0 || >=0.3.0-rc.5 <0.4.0`；tarball 内 `lib/window.js` `b5d556b6…` / `lib/client.js` `5ef5628e…` / native shell `ad975b38…`，与仓库构建（`built-sha256.txt`）一致。
- **安装**：先备份旧包（desktop profile 0.5.19）到 `/tmp/dshc-broadcast-before-install-v0.5.20/dsh-commander` → `plugin_manager remove_bundle dsh-commander`（applied, `restart-required`）→ `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.5.20/dsh-commander-0.5.20-release.tgz` → **成功，version 0.5.20，application `restart-required`，warnings []**（未自动重启）。安装后 desktop `dsh-commander@0.5.20`、prepare 缺失、三产物 SHA 与仓库构建/Release 一致、profile 依赖指向 v0.5.20 release tarball（`evidence/install-verify.txt`）。
- **生效方式**：本轮是 **Host 侧插件代码**（新增 `lib/host/query/task-index.js`、`task-broadcast-scheduler.js` 等），安装是快照式：需用户 **⌘Q 完全退出 DSH 并重开** 才会加载 v0.5.20 Host；仅 ⌘R 硬刷新不换 Host 代码。本轮未调用 osascript、未杀 DSH 进程、未自动重启。
- **安装后 live 复测边界**：安装完成后确认 51013 端口仍由 **同一 Host 进程 PID 3548**（启动于 22:53:46，与诊断基线相同）监听，说明当前 live 进程内存里仍是旧 0.5.19 Host 代码（`restart-required`）；因此**无法在未重启的 live 进程上验证新代码的 stall 改善**。上面的 before/after 对照来自同一 live 库副本的隔离进程基准；用户 ⌘Q 重开后建议复测（Inspector `emitTaskChange` 占比、事件循环 lag、HTTP p99）并回填。
- **安装后 live 探针（未重启，旧代码仍在内存）**：`GET http://127.0.0.1:51013/` 每 300ms × 45 次 → p50 4.3ms、p90 6.3ms、p95 11.6ms、p99 **198.2ms**、max 198.2ms、>100ms 1/45（`evidence/post-install-live-probe.txt`）。这是未重启旧代码的预期结果（仍会偶发广播 stall）；**不是**新代码的效果。需用户 ⌘Q 重开后再复测。

## 6. 残留风险 / 下一步建议

- **live 新代码生效需要重启 Host**：本轮只安装不重启（遵守规则）；安装后当前 Host 进程内存里仍是旧代码，需用户 **⌘Q 完全退出并重开 DSH** 后才会加载 v0.5.20 Host。重启后建议用 Inspector 抓包/探针复测 `emitTaskChange`、事件循环 lag、HTTP p99；若仍明显 stall，优先看 `session-controller.list` 冷投影（宿主核心，未改，诊断已证实 0.94–2.47s 独立成本）与环境 CPU 争抢。
- **`buildSnapshot` 仍按设计全量读一次 `tasks.list()`**（打开看板 / 重连 SSE / `GET /commander/state` 轮询时；本诊断中不是每条 runtime 事件的触发源）。本轮只把其中 review 派发摘要改为按任务查；如需进一步优化，可让快照只用索引取活跃任务再按 id 读单个任务（下一步候选，未做）。
- **索引重建代价**：绕过订阅的写入（生产不会出现；测试/未来新增写路径）会触发 ~14ms 全量事实重建；生产所有写都走 `stores.tasks`（Host 唯一写者）→ 增量路径。
- **窗口内延迟**：窗口内后续变更最多延迟 300ms（trailing）；首个变更立即（leading）。对看板交互可接受，且 300ms 可通过环境变量调整。
- **`countTaskStatuses` 口径**：索引 counts 与全量 truth 的 9 个状态键 + 未知状态一致（测试逐轮对比）；`countTaskStatuses` 签名放宽为 `Pick<TaskRecord,'status'>[]`，旧调用方兼容。
- **未改**：DSH 宿主核心、Client UI、状态机/审批/权限/DDL、`session-controller.list`、foreign-sessions。

## 7. 改动文件

- 新增：`packages/dsh-commander/src/host/query/task-index.ts`、`packages/dsh-commander/src/host/query/task-broadcast-scheduler.ts`
- 修改（Host）：`src/host/index.ts`、`src/host/schema.ts`、`src/host/api/state.ts`、`src/host/api/routes/handlers.ts`、`src/host/tasks/dependencies.ts`、`src/host/query/task-runtime.ts`、`src/host/store/tasks.ts`、`src/host/store/sqlite/tasks.ts`、`src/host/store/dispatches.ts`、`src/host/store/sqlite/dispatches.ts`
- 测试/基准：`tests/unit/task-index.test.ts`、`tests/unit/task-broadcast-scheduler.test.ts`、`tests/unit/task-runtime.test.ts`、`tests/unit/task-activity.test.ts`、`tests/integration/task-broadcast-index.test.ts`、`tests/perf/task-broadcast-bench.mjs`、`tests/perf/task-emit-microbench.mjs`
- 版本/文档：`packages/dsh-commander/package.json`（0.5.19 → **0.5.20**）、`CHANGELOG.md`、`docs/validation/task-broadcast-index-2026-12-26/{REPORT.md,release-notes.md,evidence/**}`

## 8. 证据索引（`evidence/`）

- `bench-summary.json`：三轮基准聚合（runtime / review-title / microbench）
- `runtime-old-{1..3}.json`、`runtime-new-w300-{1..3}.json`、`runtime-new-w0-{1..2}.json`：runtime 事件探针原始结果
- `review-title-old-{1..2}.json`、`review-title-new-{1..2}.json`：review 任务标题广播探针
- `microbench-{1..3}.json`：emit 同步路径微基准（旧/新）
- `baseline-read.log`、`dispatches-listbytask.log`：单次读取成本对照
- `typecheck.log`、`test.log`、`build.log`、`build-native.log`、`verify-bundle.json`、`built-sha256.txt`
- 发布/安装：`pre-install.txt`、`pre-install-backup.txt`、`install-verify.txt`、`assets-sha256.txt`、`assets-download-sha256.txt`、`gh-release-view.json`、`refs.txt`（发布后写入）
