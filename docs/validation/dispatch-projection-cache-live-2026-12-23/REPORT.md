# P0-1/P0-2 重启后 live 生效核验（2026-12-23）

> 任务：`task_mxyvzodk4b1a34`；安装版本：`dsh-commander v0.4.11`（tag `v0.4.11` → `a2940953`）
> 核验时间：2026-12-23 00:49–00:56（Asia/Shanghai），用户于约 00:47 手动重启 DSH 后
> 范围：只核验，不改代码、不发新版本；未重启/终止 DSH。

## 1. 运行中的 DSH 与 v0.4.11 加载证据

- 当前桌面进程：`DeepSeek Harness` 主进程 PID `14449`、宿主进程 PID `14479`（监听 `127.0.0.1:60165`），两者启动时间均为 **2026-12-23 00:47:43**；安装完成时间是 00:12（v0.4.11），即当前进程晚于安装约 35 分钟启动。
- 通过原生壳进程环境中的窗口 URL 取到 commander 窗口 token（不在报告中输出），调用 live `GET /commander/health`，响应：
  - `ok: true`、`binding: "bound"`、`nativeShell: "running"`、`nativeShellPid: 14656`
  - `timeline.processStartedAt = 1797958064089` → **00:47:44.089**
  - `timeline.applyStartedAt = 1797958067758` → **00:47:47.758**
  - `timeline.readyAt = 1797958075473` → **00:47:55.473**（插件 apply→ready 约 7.7s）
  - `timeline.firstRequestAt = 1797958076483`、`timeline.firstSseAt = 1797958077008`
  - 注意：health 的 `version: "0.1.0"` 是插件协议常量（`VERSION`），不是包版本；包版本以桌面 profile 安装的 `package.json = 0.4.11` 为准。
- 磁盘安装包（`~/.dsh/profiles/desktop/node_modules/dsh-commander/package.json`）为 `0.4.11`；安装副本的 Host 文件含 `getProjectionsFromCache` / `preferPersistenceHandle`。
- **运行中确为新代码的直接证据**：live `/commander/state`（00:53:07 快照）的 `sessionCache` 指标中 `handleReads=80`、`handleFallbacks=1`。v0.4.10 只有预热路径（本轮 `prewarm.enabled=false`、`runs=0`）会走持久化句柄，普通 attach 不会增加 `handleReads`；因此 80 次直读只能来自 v0.4.11 的 P0-2 默认路径。
- 启动后未见新的崩溃日志（`~/Library/Logs/DeepSeek Harness` 最新仍为 2026-12-20）；health timeline 正常到达 ready，`binding=bound`、`projectionUnavailable=0`。

## 2. 重启后 live 显式 attach 派发记录（真实 tool/call→tool/result）

来源：宿主会话 `~/.dsh/sessions/--Users-lzx-Documents-deepseek-harness-commander--/session-22d2f5ce-970d-46b4-81f9-d2720dc12d15/session.v4.jsonl.zstd` 中 `commander_task_dispatch` 的 call/result 事件，以及 commander SQLite `dispatches` 的 `created_at` / `extra_json.jev.latencyMs`、`prefilter.sessionIds.length`。

| 调用开始（本地时间） | task / round | 目标会话 | tool wall | call→decision | Jev latency | prefilter sessions |
|---|---|---:|---:|---:|---:|---:|
| 00:48:53.003 | `task_mxyv3kbv534a7c` r3 | `session-599c4775-…` | **11.938s** | 11.179s | 3229ms | 604 |
| 00:49:11.310 | `task_mxyvzodk4b1a34` r3 | `session-d8668c21-…` | **10.845s** | 10.057s | 3110ms | 604 |
| 00:52:10.198 | `task_mxyv3kbv534a7c` r4 | `session-599c4775-…` | **8.151s** | 7.640s | 2633ms | 604 |

- 3 次 attach 的 tool wall：中位数 **10.845s**、均值 10.311s；对比优化前分析报告（`task_mxyv6j6scf1c56`）的 first-attach **p50 31.49s / p90 52.44s（n=29）**，中位下降约 **65.6%**（n=3，样本小，仅作观测）。
- 同任务配对（同为 first-attach、同为 604 prefilter）：`task_mxyvzodk4b1a34` 重启前 r2（00:07:27）tool wall **54.07s**、call→decision **53.63s**、记录 Jev 1594ms；重启后 r3（00:49:11）tool wall **10.845s**、call→decision **10.057s**、记录 Jev 3110ms。即使 Jev 本轮更慢，wall 仍下降约 **80%**，说明下降来自 Jev 之前的冷读取。
- 三次均成功返回 `Dispatched task … mode=attach`，attach 目标正确；decision 的 `finalTarget` 与调用参数一致。

## 3. P0-1 / P0-2 运行时指标与 titleCached 复算

live `/commander/state` 在 00:53:07（`serverTime=1797958387655`）返回的 `sessionCache`（重启后累计）：

```json
{
  "titleBatches": 27,
  "titleReads": 239,
  "titleSkipped": 378,
  "titleHits": 234,
  "contentReads": 81,
  "handleReads": 80,
  "handleFallbacks": 1,
  "lastHandleError": "live session",
  "contentHits": 39,
  "freshHits": 273,
  "staleHits": 0,
  "cacheEntries": 290,
  "prewarm": { "enabled": false, "runs": 0, "loaded": 0, "durationMs": 0 }
}
```

- **P0-2 已在新代码路径上运行**：前两次 attach 各 40 个 topN 内容读 → 正好 `handleReads=80`；第三次 attach 的目标工作区 top40 与上一次相同，`contentHits=39`、并因目标会话 `session-599c4775-…` 当时为 live，走了一次 `readSession` 回退（`handleFallbacks=1`、`lastHandleError="live session"`），`contentReads=81`。这与新代码 live/命中/回退分支完全吻合。
- `titleReads=239` 是重启后累计值，包含 `/commander/state` 任务标题/工作区标题预热等非派发读取，不能直接等同单次 attach 的冷标题数。

### titleCached / titleMissing 的复算（非 stdout 日志原文）

**限制**：宿主进程 stdout/stderr 通过 unix socket 交给 Electron 主进程，Electron 主进程 stdout/stderr 均为 `/dev/null`；在最近写入文件中搜索 `session-read scoped` / `titleCached` 无命中，系统统一日志与 crash 日志也无该行。因此本轮**没有直接截获 `[commander] session-read scoped ... titleCached=... titleMissing=...` 的日志原文**。我改用两次 attach 的 `prefilter.sessionIds`（604 个）+ 磁盘 `session_projcache/sessions/*.json` 按与代码相同的规则复算（`titleIds = 全部候选 - top40 内容读 - 归档`；非空 `title` 记 `titleCached`，空/缺失记 `titleMissing`）：

| task / round | 目标工作区候选 | top40 内容 id | titleIds | 复算 titleCached | 复算 titleMissing |
|---|---:|---:|---:|---:|---:|
| `task_mxyv3kbv534a7c` r3 | 47 | 40 | 564 | 556 | 8 |
| `task_mxyvzodk4b1a34` r3 | 189 | 40 | 564 | **555** | **9** |
| `task_mxyv3kbv534a7c` r4 | 47 | 40 | 564 | 556 | 8 |

- 604/604 候选都有 formatVersion=4 的 projection cache 记录，604/604 有 `sessionListMetadata`，595/604 有非空 `title`；此前分析为 603/603 v4、594/603 有标题（本轮新增会话后为 604）。
- 9 个无缓存 `title` 的会话，我逐个解压了对应日志：9/9 都没有任何 `session/title` 事件，属于本来就没有标题的会话，空标题不是缓存误伤；它们走 `readTitleSnapshots` 回退后仍为空标题，行为正确。
- 作为对照：优化前该 attach 路径对 564 个 titleIds 全部走冷 `readTitleSnapshots`（全量日志读）；新代码复算只冷读 9 个（其余 555 个来自 projection cache），即缓存覆盖使冷标题读取从 **564 → 9**。
- 说明：`titleCached`/`titleMissing` 数值是“按同一批 prefilter id 与同刻磁盘缓存复算”，不是从运行时 stdout 日志摘录；派发耗时、tool pair、decision 时间、health/sessionCache 指标是 live 实测。

## 4. 候选标题、排序、证据行为核对

- **标题**：live `GET /commander/sessions?workspaceId=425e43bd-…&limit=8` 返回的 8 条都有非空标题，首条为 `session-d8668c21-…` → `task_dispatch性能优化P0-1P0-2`；9 个无标题候选的回退结果为空标题（原因见上），未出现标题错配/错乱。
- **排序**：`extra_json.prefilter.sessionIds` 的 604 个候选中，排除两个在派发之后又有新用户输入的活跃会话后，顺序与 `max(createdAt, sessionListMetadata.lastPromptAt)` 降序一致；`task_mxyvzodk4b1a34` r3 当前复算 604/604 无倒置。live `/commander/sessions` 返回的 `lastActiveAt` 与排序一致（首条 `lastActiveAt=1797958162489` = 00:49:22，对应该会话 `lastPromptAt`）。
- **证据**：三次派发的 `extra_json` 含 `prefilter`（20 工作区、604 sessionIds、scores=8、truncated=false）、`jev`（ok=true、pMax 0.99/0.87/0.98、latencyMs 2633–3229）和 `finalTarget`（attach + 正确目标），Jev 返回正常、无 `jev_unavailable`，`metrics.projectionUnavailable=0`。
- 三次派发均成功 `Dispatched task … (round …) mode=attach`，任务 timeline 进入 running/continue，attach 会话绑定正常（SQLite `sessions` 行 workspace/task/round 正确）。

## 5. 结论与遗留

- **结论**：当前运行中的 DSH 已加载 v0.4.11 的 Host 代码；重启后 live 3 次显式 attach 均成功，耗时中位 10.845s（对比此前 first-attach p50 31.49s），同任务前/后 54.07s → 10.845s；运行指标 `handleReads=80`/`handleFallbacks=1` 证明 P0-2 直读路径生效，`title` 缓存覆盖 595/604 且仅 9 个本来无标题的会话回退冷读。未发现标题错乱、排序异常、Jev 失败或回退问题，**无需回退**。
- **限制/遗留**：宿主 stdout 日志未持久化，未直接拿到含 `titleCached`/`titleMissing` 的 `[commander] session-read scoped` 原文；已用 live metrics + 同数据复算补齐。重启后 attach 样本仅 3 条（且都发生在前 5 分钟内），此后长期稳定性/更多工作区样本可在后续自然派发中继续观察。
