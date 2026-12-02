# 缓存 TTL 30min / 预热对齐候选集 / 刷新让路（v0.2.18）

> 任务：`task_mx68r8hb29fcb2` · 日期：2026-12-02 · 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`
> 范围：只改会话读取缓存（title/questions）的 TTL、复用上限、预热范围、后台刷新调度与指标；不改读取路径语义、不改派发/能力/Jev、不动 block 状态机与看板、不写 `~/.dsh` 配置。

## 1. 结论先行

- **TTL 5min → 30min**（默认 `1800000ms`，可配 `1min–2h`）；**maxUses 20 → 40**，避免 30min TTL 下「次数」先于「时间」失效。
- **预热范围默认 `all`**：target 直接对齐当前非 live 候选集，不再固定每工作区 topN。`prewarmTopN` 默认 40 → **60**，作为 `prewarmScope='topN'` 的有界模式参数保留。
- **后台 stale 刷新在 dispatch/attach 期间整体让路**：前台读（`collectDispatchContext` 非 headersOnly）期间不启动刷新；已启动的刷新在 IO 边界中断；前台读结束后按并发 2 恢复。预热（headersOnly）不触发让路。
- **指标补齐**：`refreshQueued/refreshDeferred/refreshSkippedDuringDispatch/refreshesInterrupted/refreshQueueDepth/refreshActive/freshHits`；预热新增 `candidates/scope`。
- 真实数据（离线、只读 `~/.dsh/sessions`，根会话 581）：`topN40=302/581`、`topN60=394/581`、`all=581/581`（gap 0）；`all` 预热 22.1s（stat 2ms 模拟），未截断。
- **10/20/30min 静置 attach**（等价时钟 + 真实会话数据 + 注入 IO 延迟）：stale 数 `0/0/512`；30min 时 512 次刷新全部延后，attach 期间启动 0 次刷新；对照「无让路」路径 attach 期间已启动 22 次刷新。
- 发布 **0.2.18**；**未自动重启 DSH**，重启时机由用户决定。

## 2. 改动文件

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/host/config.ts` | TTL 默认 30min + 1min–2h 常量；maxUses 40；prewarmTopN 60；`prewarmScope` 默认 `all`；缓存条目上限 512→1024 |
| `packages/dsh-commander/src/host/session/session-content.ts` | 前台读让路（暂停/排队/可中断）；新增指标与 gauge；fresh 命中计数 |
| `packages/dsh-commander/src/host/session/prewarm.ts` | scope=all/topN 规划；`candidates/scope` 指标与日志 |
| `packages/dsh-commander/src/host/dispatch/candidates.ts` | `collectDispatchContext`（非 headersOnly）包裹前台读 guard，结束时恢复刷新 |
| `packages/dsh-commander/src/host/api/validation.ts` | ttlMs 范围 1min–2h；`prewarmScope` 校验 |
| `packages/dsh-commander/src/host/schema.ts` | `prewarmScope` 类型校验 |
| `packages/dsh-commander/tests/unit/session-cache-defense.test.ts` | TTL 用时钟偏移；让路/可中断/指标/默认值测试 |
| `packages/dsh-commander/tests/integration/session-prewarm.test.ts` | scope=all、candidates/target gap、attach 让路集成测试 |
| `packages/dsh-commander/tests/unit/validation.test.ts` | TTL 边界、maxUses、prewarmScope 校验 |
| `docs/architecture/implementation-plan.md` | v0.2.18 缓存/预热契约 |
| `tools/dev/bench-cache-ttl.mjs` | 真实数据覆盖 + 10/20/30min attach + 让路对照基准 |

## 3. 配置默认值

`ConfigRecord.sessionCache`（可选，旧配置自动回退）：

| 字段 | 默认 | 说明 |
|---|---:|---|
| `ttlMs` | **`1800000`（30min）** | 范围 `60000–7200000`（1min–2h）；越界静默夹紧 |
| `maxUses` | **`40`** | 单条缓存最大复用次数，达到后 stale + 后台刷新 |
| `maxEntries` | **`1024`** | 覆盖 scope=all 的候选规模；16MB 字节上限不变 |
| `prewarmTopN` | **`60`** | 仅 `prewarmScope='topN'` 时生效（每工作区最近 N 个） |
| `prewarmScope` | **`'all'`** | `all`=全部非 live 候选；`topN`=有界模式 |
| `prewarmBudgetMs` | `300000` | 5 分钟；范围 1s–15min（不变） |
| `prewarmDelayMs` | `5000` | 不变 |
| `prewarmConcurrency` | `3` | 不变 |
| `enabled` / `prewarmEnabled` | `true` | 不变 |

## 4. 指标字段

`GET /commander/state` → `metrics.sessionCache`：

| 字段 | 语义 |
|---|---|
| `freshHits` | 未过期 title/content 命中总数；与 `staleHits` 构成命中分布 |
| `staleHits` | TTL/maxUses 到期、读失败或 dispatch 期间延后的命中数 |
| `refreshQueued` | 累计入队刷新 job 数 |
| `refreshDeferred` | 因 dispatch/attach 让路被延迟启动的 job 数（每 job 一次） |
| `refreshSkippedDuringDispatch` | dispatch/attach 期间命中 stale、未立即刷新的次数 |
| `refreshesInterrupted` | 已启动、在前台读插入后于 IO 边界中断的刷新数 |
| `refreshQueueDepth` / `refreshActive` | 当前排队 / 执行中的刷新 job 数（gauge） |

`metrics.sessionCache.prewarm` 新增：

| 字段 | 语义 |
|---|---|
| `candidates` | 本轮可选的非 live 候选会话数（按 topN 截取前） |
| `scope` | `topN` / `all` |

`target` 仍为实际计划预热数；`candidates - target` 即覆盖缺口。

## 5. 实测：预热覆盖（真实数据）

方法：`node tools/dev/bench-cache-ttl.mjs --coverage --stat-ms 2`。只读 `~/.dsh/sessions` 与 commander 白名单；`zstd -dc` 解码真实日志，stat 用真实文件派生 revision；根会话 581（扫描到的会话文件 887，子 agent/非根剔除后 581）。预热预算 300s。

| 模式 | candidates | target | loaded | gap | 缓存条目 | 耗时 |
|---|---:|---:|---:|---:|---:|---:|
| `topN40` | 581 | 302 | 302 | 279 | 302 | 10,741ms |
| `topN60` | 581 | 394 | 394 | 187 | 394 | 15,121ms |
| **`all`（新默认）** | 581 | **581** | **581** | **0** | **581** | 22,131ms |

- `topN60` 相对 `topN40` 只多覆盖 92 个；仍有 187 个候选要 attach 时整包读标题。真实数据里存在 >60 个根会话的工作区，固定 topN 无法靠调大一个数稳定对齐。
- `all` 的额外成本约为 `topN60` 的 **+46%** 墙钟（22.1s vs 15.1s；多读 187 个会话），仍在 300s 预算内且 `truncated=false`。收益是 attach 标题零缺口（在缓存容量内）。
- 容量：`all` 581 条时把 `maxEntries` 从 512 提到 1024，避免 LRU 在预热过程中淘汰早期条目（512 版实测 `cacheEntries=512`，有 69 条被提前淘汰）。

live 基线（改动前 0.2.17 进程，`GET /commander/state`）：`prewarm target=226/loaded=226`，`cacheEntries=293`；即 293 个候选里有 **67 个未覆盖**。新代码的 live 数据需安装 0.2.18 后由用户重启/进程重载再复测；离线同口径已把 gap 降到 0。

## 6. 实测：静置 10/20/30min 后 attach

方法：`node tools/dev/bench-cache-ttl.mjs --stat-ms 6 --io 4`。

- 数据：真实 `~/.dsh/sessions`，根会话 581；预热 scope=all、预算 300s。
- 时间：不真等 30min。脚本在 attach 前把 `Date.now` 临时偏移 +10/+20/+30 分钟，等价于「缓存写好后静置 N 分钟」；后台刷新/日志读取仍真实执行。
- IO：stat/readSession 共享容量 4 的 limiter，每次 stat 注入 6ms 延迟，模拟宿主 worker 并发与慢盘；attach 目标工作区 `Research`（191 个会话），content topN 40。
- 同一轮 attach 读取全部候选：content 40 + title 541（共 581 次命中尝试）。

| 场景 | attach 耗时 | fresh 命中 | stale 命中 | 期间启动刷新 | 延后刷新 | attach 后 drain |
|---|---:|---:|---:|---:|---:|---:|
| 让路 + 10min | 1,118ms | 512 | 0 | 0 | 0 | 0ms |
| 让路 + 20min | 1,119ms | 512 | 0 | 0 | 0 | 0ms |
| **让路 + 30min** | **1,110ms** | 0 | **512** | **0** | **512** | 1,768ms |
| 无让路 + 30min（等价旧行为） | 1,137ms | 0 | 512 | **22** | 0 | 1,665ms |

结论：

- 30min 时 512 条缓存全部 stale，但 attach 耗时与 fresh 基本一致（1.11s vs 1.12s）；512 个刷新 job 全部 `refreshDeferred`，attach 期间 `refreshActive=0`，结束后 1.77s 内跑完。
- 无让路对照在 attach 期间已启动 **22** 个刷新（`refreshes` delta=22），与前台读争同一条 IO 通道；让路路径为 **0**。这是「dispatch 期间刷新让路生效」的直接证据。
- 真实 live 上轮基线（0.2.17，5min TTL）：fresh attach 3.702s / 30min 等价 stale attach 12.975s（226 条 stale、226 次刷新）。本轮在离线等价环境没有复现出同量级的 3.5x 差距（合成 IO 的队列顺序与宿主 worker 调度不同），但让路的机制证据（0 vs 22、512 次全延后）成立；live 重启后应按 `metrics.sessionCache` 的 `refreshDeferred/refreshSkippedDuringDispatch` 复核。

### 6.1 可复现测试（不依赖 30min 真等待）

`packages/dsh-commander/tests/unit/session-cache-defense.test.ts`：

- `dispatch foreground read defers stale refreshes until it finishes`：`refreshQueued≥1`、`refreshDeferred≥1`、`refreshSkippedDuringDispatch≥1`、`refreshActive=0`；release 后 `refreshes≥1`。
- `a refresh already in flight is interrupted when a dispatch foreground read starts`：`refreshesInterrupted≥1`、`refreshes=0`（不提交半成品）。
- `attach context yields background refreshes while it builds`（集成）：attach 期间 stale 命中被计数且刷新延后，attach 完成后恢复。

## 7. 回归

（待填：typecheck / test / build / build:native / harness / e2e 全量结果）

## 8. 发布/安装（0.2.18，不重启）

（待填：tag / Release / tarball SHA / 三产物 SHA / 安装结果）

## 9. 风险与回滚

- **旧配置无迁移**：`ttlMs/maxUses/prewarmTopN/prewarmScope/prewarmBudgetMs` 缺省/非法自动回退新默认；显式写了旧值（如 `ttlMs=300000`、`prewarmTopN=40`）仍按用户显式值执行，符合「配置优先」。需要统一新默认时改配置或删字段。
- **scope=all 的成本**：预热读取面从 topN 覆盖变为全部候选；真实数据 581 个根会话时约 22s（离线 stat 2ms），live 慢盘可能更长，但 300s 预算 + `truncated` 指标可观测。候选极多/IO 紧张时改 `prewarmScope='topN'` 并用 `prewarmTopN` 定界。
- **缓存容量**：`maxEntries=1024` 是内存上限（16MB）内的容量兜底；若候选超过 1024，预热会 LRU 淘汰早期条目，`cacheEntries` 会小于 `target`，需要继续调大或改回 topN。
- **让路只覆盖 dispatch/attach 上下文构建**：预热本身与普通单会话读取不暂停刷新；若未来出现新的前台重 IO 路径，需要在入口同样包 `beginForegroundRead()`。
- **指标口径**：`refreshDeferred` 是 job 级（每 job 一次），`refreshSkippedDuringDispatch` 是 stale 命中次数，两者不应直接相等比较。
- **回滚**：`git revert` 本轮提交，或从发布前备份目录重装 0.2.17；回滚不需要改 `~/.dsh` 配置。安装后未自动重启，回滚同样由用户决定重启时机。

## 10. 现场证据

- 改动前 live 快照：`/tmp/live-state-before-0.2.18.json`（`target=226`、`cacheEntries=293`、`staleHits=226`）。
- 覆盖基准：`/tmp/bench-coverage3.json`。
- 静置/让路基准：`/tmp/bench-timings2.json`。
- 基准脚本：`tools/dev/bench-cache-ttl.mjs`。
