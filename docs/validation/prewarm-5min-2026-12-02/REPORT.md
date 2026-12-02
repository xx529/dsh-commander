# 预热预算 5 分钟 + 手动触发（v0.2.17）

> 任务：`task_mx60esze44e444` · 日期：2026-12-02 · 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`
> 范围：只改会话读取缓存的**预热预算/指标/手动触发**；不改读取路径与缓存语义、不改派发/能力/Jev、不动 block 状态机、不改看板、不碰 `~/.dsh` 配置。

## 1. 结论先行

- `sessionCache.prewarmBudgetMs` 默认 **45000 → 300000（5 分钟）**；`prewarmDelayMs=5000`、`prewarmTopN=40`、`prewarmConcurrency=3` 保持不变。
- 新增 `POST /commander/cache/prewarm`：无 body、立即返回 `{ok,runId,status,joined,metrics}`；与启动预热共用同一个 `inFlight` 单飞锁，完成写同一份 metrics；鉴权与 `GET /commander/state` 一致（同源 `/commander` 前缀，无额外 token）。
- 截断可观测：`prewarm` metrics 新增 `status/runId/target/attempted/loaded/skippedNoStat/readFailures/budgetMs/truncated`；`truncated=true` 只表示**预算耗尽且仍有未处理会话**，不是整轮失败。
- 5 分钟预算下的 IO 控制：并发仍为 3；每页后 `sleep(10)` + `setImmediate` 主动让路；预热前先做 revision/stat 探测，stat 不可用/失败/live/`memory:` 会话**直接跳过、不读日志**。
- 真实数据：live 45s 版（v0.2.15 进程）`target=107 / loaded=73 / duration=46523ms`，即 46.5s 被截断且只覆盖 73；**live 300s 版（0.2.17 实际运行）`target=226 / loaded=226 / duration=73329ms / truncated=false / cacheEntries=226`**。详见 §5。
- 发布 0.2.17；**未自动重启 DSH**，重启时机由用户决定。

## 2. 改动文件

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/host/config.ts` | 默认预算 300000；新增 `SESSION_CACHE_PREWARM_BUDGET_MAX_MS=900000`；`resolveSessionCacheConfig` 预算上限 60s → 15min |
| `packages/dsh-commander/src/host/session/prewarm.ts` | 指标扩展（status/runId/target/attempted/loaded/skippedNoStat/readFailures/budgetMs/truncated）；截断判定；`trigger()` 手动触发单飞；批次 `setImmediate` 让路 |
| `packages/dsh-commander/src/host/session/session-content.ts` | 新增 `readSessionContentsDetailed`（计数 + `requireStat` 快速跳过 + `budgetHit`）；`readSessionContents` 保持原返回/语义 |
| `packages/dsh-commander/src/host/api/server.ts` | 注册 `POST /commander/cache/prewarm`；允许空 body；`ApiDeps.prewarm` 注入 |
| `packages/dsh-commander/src/host/api/routes/handlers.ts` | `handlePrewarmTrigger`：立即返回 runId/状态 + 当前 metrics |
| `packages/dsh-commander/src/host/index.ts` | 把 `sessionPrewarm` 实例传给 API |
| `packages/dsh-commander/src/host/api/validation.ts` | `prewarmBudgetMs` 校验上限改为 15min |
| `packages/dsh-commander/tests/integration/session-prewarm.test.ts` | 默认值、截断标记、手动触发单飞、缓存增长、stat 失败跳过、HTTP 路由集成 |
| `packages/dsh-commander/tests/unit/validation.test.ts` | 300000 接受、>900000 拒绝 |
| `tools/dev/bench-prewarm-real.mjs` | 真实 `~/.dsh/sessions` 只读基准（不写 live） |
| `docs/architecture/implementation-plan.md` | 路由表 + 预热契约（默认值/指标/截断语义） |

## 3. 配置默认值

`ConfigRecord.sessionCache`（可选，旧配置自动回退）：

| 字段 | 默认 | 说明 |
|---|---:|---|
| `prewarmEnabled` | `true` | 启动预热开关 |
| `prewarmDelayMs` | `5000` | 启动后延迟 5s，避开启动高峰 |
| `prewarmTopN` | `40` | 每工作区最近 40 个根会话 |
| `prewarmConcurrency` | `3` | 低并发，避免和请求路径抢 IO |
| `prewarmBudgetMs` | **`300000`** | **5 分钟**；范围 1s–15min（`PUT /commander/config` 同界） |

保留 40/3/5s 的理由：本轮问题是**总预算太短**，不是单批并发/topN 太小；提高并发会直接与 attach/请求路径争 IO，提高 topN 会扩大单轮读取面。300s 预算 + 原来的并发/topN 已能让覆盖跑完，同时保持低冲击。

## 4. 接口与指标

### 4.1 手动触发

```http
POST /commander/cache/prewarm
Content-Type: application/json   # body 可省略，也可传 {}
```

响应 200（立即返回，不等待预热完成）：

```json
{
  "ok": true,
  "runId": "prewarm-mx60oizi-1",
  "status": "running",        // running | joined | disabled | disposed
  "joined": false,
  "metrics": { "status": "running", "target": 265, "attempted": 0, "budgetMs": 300000, "...": "..." }
}
```

- 并发第二次触发：`status:"joined"`、`joined:true`、`runId` 与首轮相同；只跑一轮。
- `prewarmEnabled=false`：`status:"disabled"`、`runId:""`，不启动。
- 完成后进度看同一份 `GET /commander/state` 的 `metrics.sessionCache.prewarm`（或本次响应的 `metrics` 快照）。
- 鉴权：与 `/commander/state` 完全一致，没有额外 token 层；不新增端口/前缀。
- 不写 domain、不落盘、不改配置。
- **live 实测（2026-12-02，缓存已暖）**：连续两次 `POST` 返回 `status:"running"` / `status:"joined"`，`runId` 相同（`prewarm-mx6110i9-2`），证明单飞；完成后 `target=226 / loaded=226 / durationMs=1620 / truncated=false`，第二轮命中缓存只需 1.6s。

### 4.2 指标字段

`GET /commander/state` → `metrics.sessionCache.prewarm`：

| 字段 | 语义 |
|---|---|
| `enabled` | 当前配置是否启用 |
| `status` | `idle/running/success/failed/skipped/disabled` |
| `runId` | 当前/最近一轮 id；启动预热与手动触发共用 |
| `runs/successes/failures/skipped` | 运行级计数（`skipped` 含未启用/stat 服务不可用/dispose） |
| `sessions` | 兼容字段，等于 `target` |
| `target` | 本轮计划预热的会话数（按工作区 topN 截取后） |
| `attempted` | 已启动内容读取的会话数（含读取失败） |
| `loaded` | 成功读入缓存的会话数 |
| `skippedNoStat` | 读取前 stat/revision 不可用而快速跳过的会话数（0 日志读） |
| `readFailures` | 已启动但未成功写入缓存的读取数 |
| `budgetMs` | 本轮使用的总预算 |
| `truncated` | 预算耗尽且仍有未处理会话时为 `true` |
| `durationMs/lastAt/retries/lastError` | 耗时/最近开始/重试/错误 |

截断语义：`truncated=true` **不代表失败**；`status` 仍可能是 `success`。判断覆盖看 `loaded/target`，判断是否被预算截断看 `truncated`，不要只看 `durationMs`（旧版只有超预算的 duration，无法区分“刚好跑完”和“被截断”）。

## 5. 真实数据实测

### 5.1 live 45s 基线（只读，不改配置）

从运行中的 DSH（v0.2.15）`GET /commander/state` 读取实际启动预热结果：

```json
{
  "runs": 1, "successes": 1, "failures": 0, "skipped": 0,
  "sessions": 107, "attempted": 73, "durationMs": 46523,
  "lastAt": 1796208439026, "retries": 0
}
```

结论：107 个候选只覆盖 73 个；46,523ms 已超过 45,000ms 预算（超 1.5s），旧指标没有截断标记，且 `attempted` 只记成功读入数。

### 5.2 新代码真实数据（live 300s，安装后实际运行）

安装 0.2.17 后，live 运行时已加载新代码并自动跑了一轮启动预热（未执行任何重启命令；见 §8 的说明）。`GET /commander/state` 终态：

```json
{
  "status": "success", "runId": "prewarm-mx60xduh-1",
  "target": 226, "attempted": 226, "loaded": 226,
  "skippedNoStat": 0, "readFailures": 0,
  "budgetMs": 300000, "truncated": false, "durationMs": 73329
}
```

`metrics.sessionCache.cacheEntries=226`、`cacheBytes=276384`（约 270 KB）。

| 轮次 | 目标 | 覆盖 | 耗时 | 截断 | 缓存条目 |
|---|---:|---:|---:|---|---:|
| live 45s（v0.2.15 旧进程） | 107 | 73 | 46,523ms | 是（旧指标无 flag；duration > budget 且 attempted < target） | — |
| **live 300s（v0.2.17）** | **226** | **226** | **73,329ms** | **false** | **226** |
| 离线 300s（同数据、快速读取路径） | 265 | 265 | 6,553ms | false | 265 |

说明：
- 300s live 实耗 **73.3s**，已超过 45s；如果仍是 45s 预算，这一轮会在约 45s 处截断。5 分钟预算留出了约 4 倍余量。
- 45s 与 300s 的 `target` 不同（107 vs 226）：45s 是旧进程当时的 live 会话快照（大量会话仍为 live，被预热跳过）；安装后新运行是冷启动口径，更多会话进入预热范围，因此目标更大。
- 离线基准（`tools/dev/bench-prewarm-real.mjs`）用真实 `~/.dsh/sessions`、`zstd -dc` + 逐行 `JSON.parse`，比 live 宿主读取路径快，6.5s 跑完 265 个 root 会话；它用于验证新代码在同一份真实数据上能完整覆盖、且 `truncated` 判定正确，不作为 live 耗时基线。

复跑：

```bash
node tools/dev/bench-prewarm-real.mjs --budget 45000
node tools/dev/bench-prewarm-real.mjs --budget 300000
```

### 5.3 截断标记（可复现）

`session-prewarm.test.ts` 用 2 工作区 × topN 3、并发 2、每会话 600ms 慢读、预算 1000ms：

```text
target=6 attempted=4 loaded=4 truncated=true budgetMs=1000
```

说明预算在 4 个会话后耗尽，仍有 2 个未处理；`status=success`（运行本身没抛错），截断由独立字段表达。

### 5.4 stat 不可用快速跳过（可复现）

同一测试：2 个工作区各 3 个会话、topN 2；其中 `a1/b1` 的 `stat` 抛错：

```text
target=4 skippedNoStat=2 attempted=2 loaded=2
readSession 未包含 a1/b1；cacheEntries=2
```

即 stat 失败不读日志、不占预算。

## 6. 回归

- `pnpm --filter dsh-commander typecheck`：PASS。
- `pnpm --filter dsh-commander test`：**665/665 PASS**。
- `pnpm --filter dsh-commander build`：PASS（`lib/client.js` 529,729 B / `lib/window.js`）。
- `pnpm --filter dsh-commander build:native`：PASS（darwin-arm64）。
- client harness（`DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules node packages/dsh-commander/tests/client/harness/run-harness.mjs`）：**PASS**（smoke 53/53、interact 218/218、bubble 6/6、quick 10/10、counts 33/33、board-panel 20/20、attention 58/58、approval-reject 5/5、peek-actions 12/12、expired-click 4/4、transcript-scroll 6/6、message-images 15/15、dispatch-timeout、open-session-main 10/10）。
- e2e：`m1-e2e` **54/54 PASS**、`m1r-e2e` **33/33 PASS**、`m23-e2e` **26/26 PASS**、`m4-e2e` **10/10 PASS**（均 0 FAIL）。

## 7. IO 冲击控制

- 并发保持 **3**；批大小 `concurrency × 2 = 6`，每页后 `sleep(10)` + `setImmediate` 让出事件循环。
- 预热仍在延迟 5s 后启动，且 `schedule()` 只排 timer、不 await；启动/首条消息/工具调用不等待预热。
- 每会话读取前先 `revisionInfoOf`：`sessions.get` 有值（live）、`stat` 不可用/抛错、`memory:` revision 都直接跳过，不读日志。
- 单飞锁同时覆盖启动预热、重试和手动触发：不会出现两轮并发预热。
- 读取路径（attach/确认/会话列表）与缓存 TTL/语义未改；`readSessionContents` 的返回与行为保持原样，新逻辑只在预热的 `requireStat` 选项下生效。

## 8. 发布/安装（0.2.17，不重启）

- 版本：**0.2.17**；发布分支 `release/0.2.17`；tag `v0.2.17`（指向 `46709db`）。
- Release：https://github.com/xx529/dsh-commander/releases/tag/v0.2.17
- Release tarball：`dsh-commander-0.2.17-release.tgz`，SHA256 `b2dec20a93174ba91996396b03aa751de603dabef07c1514f37f789796d1ba0a`
- 三产物（构建树）：
  - `lib/window.js`：`da2a075c84306a1021ade345fd6941790e703005fe311a2fcdb04ac91b6d0c25`
  - `lib/client.js`：`46c953591d6dfa63985fb60953f862f9d37b26b78b3524765a19973d6dd0e790`
  - `native/dist/darwin-arm64/dsh-commander-shell`：`35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`
- Release assets：`dsh-commander-0.2.17-release.tgz`、`dsh-commander-shell-darwin-arm64`、`dsh-commander-shell-darwin-arm64.sha256`（GitHub 资产 digest 与上面一致）。
- 安装：`plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.2.17/dsh-commander-0.2.17-release.tgz` → version **0.2.17**，enabled=true，`application="restart-required"`（`restartReason="unmanaged-plugin"`）。
- 安装副本三 SHA 与构建树逐项一致（window `da2a…` / client `46c9…` / native `35d1…`）。
- **未主动重启**：按 AGENTS.md，重启时机由用户决定；本 agent 未创建重启任务、未杀进程、未调用 `osascript`/`open -a`。
- **观察**：安装返回 `restart-required` 后，live 运行时立即出现新指标字段（`runId/target/truncated`）并自动跑了一轮启动预热；说明 Host 插件在安装后被重载（profile/HMR 路径），不是本 agent 发起的重启。若这不是用户操作，建议排查 plugin-manager 的 profile 重载行为。
- 安装前备份：`/tmp/dsh-commander-before-release-20261202-1908/dsh-commander`（0.2.16）。

## 9. 剩余风险与回滚

- **旧配置无迁移**：`sessionCache.prewarmBudgetMs` 缺省/非法自动回退 300000；显式写了 45000 的旧配置仍会按 45000 跑（这是用户显式值，符合“配置优先”）。需要统一 5 分钟时改配置或删掉该字段。
- **`truncated` 不是失败**：`status=success && truncated=true` 是合法组合；监控应同时看 `loaded/target`。
- **真实耗时依 IO 而定**：5 分钟是上限，不是固定耗时；当前真实数据离线 6.5s 跑完，live 慢盘/高负载可能接近上限，届时 `truncated=true` 会直接暴露。
- **stat 失败跳过**：stat 不可用期间该轮不会产生缓存（性能退化，不会写错数据）；attach 仍有原兜底读取路径。
- **回滚**：`git revert` 本轮提交，或从 `~/.dsh/profiles/desktop/node_modules` 的发布前备份目录重装旧包；回滚不需要改 `~/.dsh` 配置。安装后未自动重启，回滚同样由用户决定重启时机。

## 10. 现场证据

- live 45s metrics：`/tmp/live-state.json`（只读拉取，2026-12-02）。
- 离线 300s：`/tmp/bench-prewarm-300s.json` / `/tmp/bench-prewarm-300s.log`。
- 离线 45s：`/tmp/bench-prewarm-45s.json` / `/tmp/bench-prewarm-45s.log`。
- live 手动触发：`/tmp/live-trigger-1.json`、`/tmp/live-trigger-2.json`、`/tmp/live-manual-prewarm.json`。
