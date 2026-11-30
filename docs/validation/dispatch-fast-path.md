# I2/I3 前后实测与行为一致性（2026-11-28）

## 环境与口径

- 代码：`/tmp/dsh-bench/before`（HEAD `e62066c`，只读 worktree）与 `/Users/lzx/Documents/GitHub/dsh-commander`（本轮改动）。
- 环境：隔离 DSH（`DSH_HOME=/tmp/dsh-bench/home`，复制当前 live `~/.dsh/sessions`，841 MB）；探针 `/tmp/dsh-bench/probe.mjs` 暴露真实 `sessionQuery.listSessions/readTitleSnapshots/readSession`，基准脚本通过 HTTP 调用，避免在 live 进程上跑脚本。
- 基准：`/tmp/dsh-bench/bench.ts`；真实 `createDispatchService` + 真实 store，Jev 用确定性 fake（0 ms），sessionController 用 fake（create/prompt ~0 ms）。因此**受控总耗时不含 live Jev/agent 延迟**；另用 live 实测常数换算（T1≈1.0 s、T3=3.392 s、提交=6.164 s）。
- 数据：当前 11 个 allowed 工作区，上下文 252 个非归档会话、247 个有标题；目标工作区 dsh-commander 40 个根会话。
- 样本：改前 2 次、改后 3 次；attach 各 2 次（剔除 1 次因目标会话失效而 needs_confirmation 的样本）。

## 受控实测（真实 sessionQuery；Jev/controller fake）

| 路径 | 指标 | 改前 | 改后 |
|---|---|---:|---:|
| context（非 header） | `collectDispatchContext` | 23.3 / 33.4 s | 24.6 / 28.9 / 36.2 s（旧路径仍在） |
| context（header-only） | `collectDispatchContext({headersOnly:true})` | 不适用（旧代码忽略该选项，仍 23.4/28.5 s） | **0.323 / 0.421 / 0.488 s** |
| 显式 new | 总耗时（受控） | **43.4 / 52.2 s** | **0.282～0.505 s**（6 次，中位 ≈0.39 s） |
| 显式 new | Jev 调用次数/阶段 | 2（workspace+session） | **1（仅 workspace）** |
| 显式 new | T2+提交（总−context） | 18.8～20.1 s | ≈0～0.1 s |
| 显式 attach | 总耗时（受控） | 63.2 / 64.2 s | 58.6 / 61.2 s（同一旧路径，冷热波动） |
| 显式 attach | Jev 调用次数/阶段 | 2 | 2 |
| 显式 attach | T2+提交（总−context） | 29.8～40.9 s | 25.0～29.7 s |

### 换算到 live（加上真实外部阶段）

live 实测：Jev 小请求 0.345/0.349/1.881 s；本次派发 Jev 会话段 3.392 s；提交阶段 6.164 s。

| 路径 | 换算 | 对照 |
|---|---:|---|
| 显式 new 改前 | 43.4 + 4.392 + 6.164 = **54.0 s** | 上次 live 实测 54.5 s，吻合 |
| 显式 new 改后 | 0.28～0.51 + 1.0 + 6.164 = **7.4～7.7 s**（T1 取冷值 1.881 s 则 8.3～8.6 s） | 目标 8.5～9.5 s，基本达到/略低 |
| 显式 attach 改后 | 58.6～61.2 + 4.392 + 6.164 = **69～72 s** | 仍走旧路径；未优化（见下） |

> 受控数字是“真实日志读取 + 真实 dispatch 编排”，但 Jev/agent 启动是 fake；不能把 0.4 s 当成 live 端到端。换算表用 live 实测常数补齐外部阶段。

## 行为一致性

1. **默认（attach/未定）上下文完全一致**：`/tmp/dsh-bench/consistency.ts` 对同一 fake 数据分别加载改前/改后源码，比较：
   - `contextSessionsEqual=true`
   - `contextWorkspacesEqual=true`
   - `allowedEqual=true`
   - `attachQuestionsEqual=true`
   - `sessionJevBodyEqual=true`
2. **显式 attach 仍两段 Jev + 提问提取**：`dispatch.test.ts` 新增用例断言 2 次 Jev、`readSession(['s-1'])`、会话段 criteria 仍带标题。
3. **显式 new 的候选字段**：`m1r-sessions-perf.test.ts` 对固定 Jev answers 比较 full/header 两种 context 的 `buildDispatchCandidates`，workspace/mode/score 等 workspace-level 字段一致；recommendation 仍由 candidate 决定。
4. **回归**：`pnpm typecheck` 通过；`pnpm test` **524/524**；`m1-e2e` **54/54**；`m1r-e2e` **33/33**。

## 已知有损点与未覆盖

- 真实 `SessionHeader` **没有 title/titleUpdatedAt**。header-only 路径 `title=''`、`lastActiveAt=createdAt`、`recentSessionTitles=[]`；仅用于显式 new（target 已定、会话段已跳过）。Jev **工作区段**少了最近标题证据，工作区选择/分数可能与旧路径不同；这是本轮最主要的行为风险，需用评测集对比。
- 显式 attach、未显式 candidate（含 `task.workspaceId`/`primarySessionId` 提示）、confirm 仍走旧全量读；attach 仍然慢。
- 252 会话时 `listSessions` 0.32～0.49 s；会话数到 1 万时该调用线性增长，header 路径的优势会缩小。
- 本轮未做 I1（confirm 复用）、未改宿主；Jev 选中工作区/分项仍未落盘（`workspaceOnly` 仅记录快速路径）。

## Risk-1 评测（2026-11-30）

- 32 条显式 new（从 41 条真实显式 candidate 记录取样）+ 8 条显式 attach 对照；旧路径 top-10 历史标题，新路径 `[]`；judge 为确定性 BM25 fake（无真实 Jev 调用）。
- **实际 dispatch target 命中 100%（结构保证）**：显式 candidate 覆盖 Jev 的 `mapped.workspaceId`；fake Jev 强制选 ws-b、candidate ws-a 时结果仍是 ws-a（`/tmp/dsh-eval/override.ts`）。
- 真正风险在建议分数/auto：显式 new 组 Jev 建议一致率 **84.4%**（5/32 变化，主要是 Research↔agent-workspace），`pWorkspace` 均值 **0.849→0.750**，最大跌幅 0.449，3/32 跌破 0.85；旧真实 auto 20/32，新假 auto 17/32，**11 条 auto→confirm + 8 条 confirm→auto**（校准敏感性 auto→confirm 8–15）。
- 结论：`autoDispatch` 关闭时确认卡可兜底；**autoDispatch 开启时不可直接上线**，需低置信回退/轻量标题/强制确认。真实 Jev 未跑（无自定义 workspace 请求路由、key 在 live env），上线前需用 `/tmp/dsh-eval/real-jev.mjs` 补抽样。
