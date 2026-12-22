# P0-1/P0-2 attach 派发读取优化验证（2026-12-22）

> 任务：`task_mxyvzodk4b1a34`；依据：`task_mxyv6j6scf1c56` 只读分析
> 基线：`3346e45`（v0.4.10）；实现提交：`ee0138c`
> 范围：只改 `dsh-commander` 仓。未改 profile、未安装、未重启 DSH、未写 `~/.dsh`。

## 1. 改动

| 文件 | 内容 |
|---|---|
| `packages/dsh-commander/src/host/session/session-records.ts` | 新增 projection cache 读取：对 `listSessions()` 的 header 调 `sessionProjections.getProjectionsFromCache(header, ['title','sessionListMetadata'])`，取 `title` 与 `lastPromptAt`；新增 `NormalizedSession.lastPromptAt/titleCached`；`readSessionHeadersWithCachedTitles` 供 attach 使用；`readSessionsByIds`/`listNormalizedSessions` 只对缓存缺失/旧格式/空标题 id 回退 `readTitleSnapshots`；`readSessionHeaders` 的 headersOnly 契约保持空标题。 |
| `packages/dsh-commander/src/host/dispatch/candidates.ts` | attach content 路径改用 `readSessionHeadersWithCachedTitles`，仅对无缓存标题 id 调 `readSessionTitlesCached`；`lastActiveAt` 在有 `lastPromptAt` 时用 `max(createdAt, lastPromptAt)`，否则保持 `max(createdAt, titleUpdatedAt)`；候选/工作区会话排序随之使用同一口径；日志增加 `titleCached` 计数。 |
| `packages/dsh-commander/src/host/session/session-content.ts` | 内容读取默认（`preferPersistenceHandle !== false`）走 `readSnapshotViaPersistence` 直读单会话句柄，不再每次 `sessionQuery.readSession()`（内部 `persistence.list()` 全库）；live/句柄缺失/open 或 read 失败回退 `readSession`；批量选项不再把未传值强制成 `false`。 |
| `packages/dsh-commander/tests/integration/dispatch-projection-cache.test.ts` | 新增 4 个集成测试：attach 缓存标题/lastPromptAt 与 topN 直读；默认分支 `readSessionsByIds` 缓存路径；cache 抛错回退；headersOnly 契约不变。 |
| `packages/dsh-commander/tests/unit/session-content.test.ts` | 新增 3 个单测：默认内容读取走直读句柄；默认 open 失败回退 readSession；默认 live 仍走 readSession。 |
| `tools/dev/bench-attach-read.mjs` | 可复现的隔离基准脚本（603 会话 / 20 工作区 / attach topN=40），输出耗时与确定性调用次数。 |

## 2. 语义与取舍

- **P0-1 缓存**：`getProjectionsFromCache` 是同步、零日志 I/O；不传 `acceptLowerFormatVersion`。缓存缺失、格式版本不匹配、`getProjectionsFromCache` 抛错、或 `title` 为空/缺失时，回退现有 `readTitleSnapshots`（空标题 9/603 仍会各付一次冷读并进入现有内容缓存）。
- **watermark 滞后**：缓存按宿主检查点水位提供，刚发生的标题变更/提问可能要等下一次检查点才可见；这是宿主 projection cache 的 as-of 语义，保留该行为。
- **排序调整（明确说明）**：旧实现 `lastActiveAt = max(createdAt, titleUpdatedAt)`；新实现当 `sessionListMetadata.lastPromptAt` 可用时改为 `max(createdAt, lastPromptAt)`（与 DSH 官方 session list 的 `updatedAt = max(createdAt, lastPromptAt)` 一致），否则回退旧公式。影响显示器候选顺序、最近会话标题证据顺序与工作区会话列表顺序。attach 的 topN 内容选择仍按 `createdAt` 排序（属于 P1-1，本轮未改）。
- **P0-2**：直读句柄不执行 `sessionQuery.readSession` 的 replay validate；仅对冷会话使用，live/失败均回退 `readSession`。标题与提问提取函数未变，输出与旧路径一致。

## 3. 验证结果（2026-12-22，本机）

```text
pnpm --filter dsh-commander typecheck   # 通过
pnpm --filter dsh-commander test        # 1221/1221 pass，0 fail（duration_ms 13530）
pnpm --filter dsh-commander build       # host + client.js + window.js 构建通过
```

## 4. 可复现隔离基准

```bash
node tools/dev/bench-attach-read.mjs
# 优化前：在基线 worktree 中放同一脚本后运行
git worktree add --detach /tmp/dsh-commander-before HEAD   # HEAD=3346e45
node /tmp/dsh-commander-before/tools/dev/bench-attach-read.mjs
```

默认参数：`sessions=603, workspaces=20, topN=40, title-ms=3, list-ms=2, read-ms=2, runs=3`。
假 DSH 服务按每次会话冷日志/全库 list/单会话读的延迟 `sleep` 建模；**耗时为隔离 harness 墙钟实测，但 IO 延迟是模型值，不是 live DSH 实测**；调用次数来自真实代码路径，是确定性计数。

| 指标 | 优化前（3346e45） | 优化后（ee0138c） |
|---|---:|---:|
| 3 次中位耗时（ms） | **480.2** | **38.9** |
| 冷标题 `readTitleSnapshots` 覆盖的 id 数 | 563 | **9** |
| `readTitleSnapshots` 调用次数（分块） | 4 | 3 |
| `query.readSession`（每次 list 全库）次数 | 40 | **0** |
| `sessionPersistence.open` 直读次数 | 0 | **40** |
| `getProjectionsFromCache` 调用次数 | 0 | 603 |
| `listSessions` 调用次数 | 1 | 1 |

优化后 9 个 title 缺失 id 仍回退冷读；40 个 topN 内容读全部走直读句柄。基线 worktree 未改仓库、未安装、未触及 live。

**结论边界**：以上是隔离 harness 的可复现已测数据；live 的 31.49s p50 基线来自 `task_mxyv6j6scf1c56` 的日志分析，本轮没有安装/重启，因此没有 live 新一轮 wall time 样本。安装到 live 并重启需等用户验收后执行（本轮不做）。

## 5. 复现命令补充

- 新增测试单跑：`cd packages/dsh-commander && node --test tests/integration/dispatch-projection-cache.test.ts tests/unit/session-content.test.ts`
- 基准原始 JSON 可通过 `node tools/dev/bench-attach-read.mjs` 直接打印。
