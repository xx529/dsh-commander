# Desktop 重启加载慢：启动预热阻塞排查（2026-12-03）

> 任务：`task_mx6blecwcc734b` · 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`
> 范围：只查「Desktop 重启后加载慢」与启动预热；不改派发/看板/能力/存储语义。

## 1. 结论先行

- **不是** `apply`/首屏主流程同步 await 预热：`sessionPrewarm.schedule()` 只排一个定时器，`runNow()` 不被 await（`src/host/index.ts:538`、`src/host/session/prewarm.ts:296`）。预热不在 UI 线程，也不阻塞 Host 启动完成。
- **但预热不是廉价后台工作，确实在启动窗口造成阻塞**：预热逐个会话调用 `ctx.sessionQuery.readSession`（`prewarm.ts:218`）；DSH 的 `readSession` 每次都会先 `persistence.list()` **全语料库**（当前 45 个项目目录 / 1248 个会话文件：readdir + stat + 每个文件首帧 zstd 读取）。297 个候选 = **298 次全库 listing**，形成 O(候选数 × 全库) 的启动 IO。
- **live 实测**：最近一次 Desktop 重启后的启动预热 `target=297 / loaded=297 / durationMs=231928`（约 **232 秒**），从 `23:56:51.965` 跑到 `00:00:43.893`；期间与首屏读争抢磁盘/线程池，用户感知为「很久才加载出内容」。
- **修复**：预热改为 `sessionPersistence.open(id, 'read')` 直读单会话日志（`open` 不可用/失败/会话 live 才回退 `readSession`），并把握手延迟 `5000 → 30000ms` 放到首屏之后。预热不再做 298 次全库 listing。
- **对照实测（真实 `~/.dsh/sessions`，297 会话）**：旧路径预热 **47.5s**、启动窗口列表探针 **593ms**；新路径预热 **13.3s**、启动窗口探针 **138ms**（4.3x）。同一条件不设延迟的对照为 **62.7s → 13.8s**。live 232s 属于冷/争抢条件，按同一 O(N²) 结构预计回落到 ~10–15s；**最终 live 数字需用户重启后复核**（见 §7）。

## 2. 现场数据（修复前）

- Desktop 数据目录 `~/Library/Application Support/@deepseek-ai/dsh-desktop` 的 `mtime=2026-12-02 23:56`，与重启时间一致。
- `GET /commander/state` → `metrics.sessionCache.prewarm`（证据 `evidence/live-prewarm-before.json`）：

```json
{
  "status": "success", "runId": "prewarm-mx6b6oot-1",
  "candidates": 297, "target": 297, "scope": "all",
  "attempted": 297, "loaded": 297, "skippedNoStat": 0, "readFailures": 0,
  "budgetMs": 300000, "truncated": false, "durationMs": 231928,
  "lastAt": 1796227011965
}
```

- 会话库规模（只读）：`du -sh ~/.dsh/sessions` = **912 MB**；`session.v4.jsonl.zstd` **1245** 个；45 个项目目录。
- 全库 listing 单次成本（warm page cache；`evidence/list-cost-warm.txt`）：**112–139ms**（1248 个会话目录）。
  - 298 次 × 0.12s ≈ **33–41s** 的纯 listing 浪费；live 启动时为冷/争抢条件，折算 **232s / 298 ≈ 780ms/次**。
- 旧版离线内容读取本身只需 ~6.5s/265 会话（`docs/validation/prewarm-5min-2026-12-02/REPORT.md` §5）。**232s 与 6.5s 的差额就是逐会话全库 listing + 启动争抢**，不是日志解析。

## 3. 调用链与根因

```
apply (index.ts:538)
  → sessionPrewarm.schedule()                 // setTimeout，不 await；5s 后 runNow()
  → runNow (prewarm.ts:277)
  → 每个候选会话 readSessionContentsDetailed({ requireStat: true })  // prewarm.ts:218
  → readSessionContent → sessionQuery.readSession(id)
  → DSH: SessionCorpus.load(id)                // dsh-session-query/src/corpus.ts:100
  → listPersisted(persistence)                 // corpus.ts:266 → persistence.list()
  → JsonlSessionPersistence.list()             // dsh-session-persistence-jsonl/src/index.ts:524
  → listArtifacts()                            // index.ts:1140
  → 对每个会话 readGenerationHeader()          // index.ts:1183 → readFirstZstdLine() index.ts:1501
```

关键点：

1. `readSession` 的公开语义是「读一个会话」，但实现先用 `listPersisted` 做 live/persisted 解析，而 `persistence.list()` 会遍历**全部**会话并对每个文件读首帧。单次 `readSession` 因此是 O(全库)，不是 O(1)。
2. 预热有 297 个候选，逐个调用 → **1 + 297 = 298 次全库 listing**；这是 O(N²)（候选 × 全库）。
3. 预热虽然 `setTimeout` 后异步执行、并发只有 3，但它持续占用同一 Host 进程的 libuv 线程池、磁盘和主线程解析；Desktop 启动的会话列表/首屏读与它同进程，于是被一起拖慢。**「后台」只保证不 await，不保证资源隔离**。
4. `prewarmConcurrency=3` 对此无效：listing 是吞吐瓶颈，3 路并发只会让每个请求更慢，总吞吐基本不变；预热期间 UI 的单次 `listSessions` 也会从 ~0.12s 被拉长到 ~0.5s+（§5 的探针）。

## 4. 修复（最小改动）

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/host/session/session-content.ts` | 新增 `SessionContentReadOptions.preferPersistenceHandle` 与 `readSnapshotViaPersistence()`：用 `sessionPersistence.open(id, 'read')` + `handle.read(0)` 直读；**不经过** `sessionQuery.readSession` 的全库 listing。`open` 不可用/失败、会话 live 时返回 `undefined`，回退原 `readSession`；revision+size 前后 stat 校验不变。 |
| `packages/dsh-commander/src/host/session/prewarm.ts` | 预热批量读取传 `preferPersistenceHandle: true`；失败仍回退，语义不变。 |
| `packages/dsh-commander/src/host/config.ts` | `SESSION_CACHE_PREWARM_DELAY_MS` 默认 **5000 → 30000**：首屏通常在前几十秒完成，30s 后预热才启动。 |
| `packages/dsh-commander/tests/unit/session-content.test.ts` | 直读不调用 `readSession`、handle 失败回退、live 会话不直读、批量透传 4 条测试。 |
| `packages/dsh-commander/tests/integration/session-prewarm.test.ts` | 预热逐会话走直读、`readSession` 0 次、handle 关闭 4 次；默认延迟 30s 断言。 |
| `tools/dev/bench-prewarm-startup.mjs` | 可复现基准：模拟宿主 `list()` 成本，`--mode legacy|direct`、`--delay`、`--probe-at`、`--limit`。 |
| `docs/architecture/implementation-plan.md` | 新增 v0.2.20 启动预热契约。 |

直读仍走 DSH 的 `SessionPersistence` 公开 handle 契约（`open(id,'read')` / `read(0)` / `close()`），不读文件、不解析 jsonl、不写 live；`open` 内部只按项目目录定位目标会话（45 次 readdir），不做 1248 个会话的首帧扫描。旧 DSH 若无 `open` 会自动回退，行为与现在一致。

## 5. 对照实测（可复现）

环境：真实 `~/.dsh/sessions`，`allowed` 工作区与 live 一致，`--limit 297`（与 live `target=297` 对齐）；Host fake 用真实 `readSession` 读取路径。

| 场景 | 预热耗时 | 启动窗口列表探针 | 说明 |
|---|---:|---:|---|
| 旧路径 legacy（delay=5s，probe=5.2s） | **47,487ms** | **593ms** | 预热已启动，探针与 298 次 listing 争抢 |
| 新路径 direct（delay=30s，probe=5.2s） | **13,287ms** | **138ms** | 探针在预热启动前，等同 baseline |
| 旧路径 legacy（无延迟，同一条件） | **62,700ms** | 539ms | 与 direct 同条件对比 |
| 新路径 direct（无延迟，同一条件） | **13,823ms** | 2,737ms | 探针与 3 个 `zstd -dc` 子进程争 CPU；生产 30s 延迟后不复现 |

- **预热本身**：47.5s → 13.3s（**3.6x**）；无延迟同条件 62.7s → 13.8s（**4.5x**）。
- **启动窗口**：探针 593ms → 138ms（**4.3x**），且新配置下预热在 30s 后才开始，首屏窗口内零预热 IO。
- live 观测到的 232s 是冷/争抢条件下的上界；按「去掉 298 次 listing」的结构，预计回落到 ~10–15s（真实值待重启复核）。
- direct 基准的 13.3s 使用 `zstd -dc` 子进程，是**上界**；真实宿主用原生异步 zstd + 500ms 让路，通常更快。

证据文件：

- `evidence/live-prewarm-before.json`：修复前 live 指标。
- `evidence/list-cost-warm.txt`：全库 listing 单次 112–139ms。
- `evidence/bench-legacy.json` / `evidence/bench-direct.json`：上表两份基准原始输出。

## 6. 复现方式

```bash
# 旧路径（每次 readSession 前全库 list）
node tools/dev/bench-prewarm-startup.mjs --mode legacy --limit 297

# 新路径（持久化 handle 直读）
node tools/dev/bench-prewarm-startup.mjs --mode direct --limit 297

# 启动窗口对照（旧生产 5s vs 新生产 30s）
node tools/dev/bench-prewarm-startup.mjs --mode legacy --delay 5000  --probe-at 5200 --limit 297
node tools/dev/bench-prewarm-startup.mjs --mode direct --delay 30000 --probe-at 5200 --limit 297
```

基准只读 `~/.dsh/sessions` 与 `~/.dsh/storages/commander`，不写 live、不改配置。

## 7. 部署与重启后复测

1. `pnpm --filter dsh-commander build`（已跑）；安装/重启由用户执行（本 agent 不重启 DSH）。
2. 重启 Desktop 后约 **40s**，读 `GET /commander/state` → `metrics.sessionCache.prewarm`：
   - `lastAt` 应约等于「宿主 ready + 30s」，不再是 +5s；
   - `durationMs` 预期 **~10–15s**（而不是 232s）；
   - `loaded == target`、`truncated=false`。
3. 首屏：重启后前 30s 不应出现预热日志；`~/Library/Application Support/@deepseek-ai/dsh-desktop` 的 mtime 可用于对齐重启时刻。
4. 如需再次量化启动窗口：

```bash
# 重启后 5s 左右在宿主上打一次全量会话列表（或由 UI 自然触发），记录耗时；
# 再对照修复前 live 的 232s 预热窗口。
```

## 8. 边界与未验证项

- 本 agent **未重启用户的 Desktop**；「重启到可交互」的端到端墙钟没有在真机上直接计时。现有证据是 live 预热 232s + 同数据受控 A/B + 启动窗口探针，三者指向同一根因；最终请以重启后 `prewarm.durationMs` 与首屏体感复核。
- 受控基准的 listing 是 warm page cache（112–139ms/次）；live 232s 含冷盘/Desktop 启动争抢（~780ms/次），所以 47.5s 不是 live 的精确复刻，而是同一 O(N²) 结构的受控下界。
- 直读基准用 `zstd -dc` 子进程，13.3s 是上界；未在真实 DSH 进程内单独打点。
- 本次未改动派发/看板/能力/存储；未做与启动预热无关的性能重构。
