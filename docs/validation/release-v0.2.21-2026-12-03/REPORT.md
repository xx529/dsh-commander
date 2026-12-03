# dsh-commander v0.2.21 构建、发布与安装核对（2026-12-03）

> 任务：`task_mx6vocza2924a1`（把 0.2.21 构建并安装到当前 Desktop profile，供用户重启复测）。
> 边界：只纳入 `33e972a`、`f061a58` 两项改动；不发布无关 WIP；不改其他工作区；**不替用户重启 Desktop**。
> 基线：`v0.2.20`（`86a937d`，已发布并安装）。开工时工作区干净，`v0.2.20..HEAD` 只有这两项代码提交及其文档。

## 1. 纳入改动

| 项 | 提交 | 代码文件 | 说明 |
|---|---|---|---|
| attach 目标行/候选行去掉「附加会话」 | `33e972a` | `src/client/attention.ts`、`src/client/BubbleAttention.tsx` | attach 显示「工作区 · 会话标题」，标题缺失回退「未命名会话」；new 仍「工作区 · 新会话」 |
| 启动卡顿复查 | `f061a58` | `src/host/config.ts`、`src/host/session/prewarm.ts`、`src/host/session/session-content.ts`、`src/host/index.ts`、`src/host/api/server.ts`、`src/host/api/routes/handlers.ts` | `prewarmDelayMs` 30s→180s；prewarm metrics 增 `scheduledAt`/`delayMs`/`endedAt`；`SessionContentMetrics` 增 `handleReads`/`handleFallbacks`/`lastHandleError`；`/commander/health` 增 `timeline` |

- 0.2.21 从 `release/0.2.21` 分支构建；本地 `release/0.2.20` 已回退到 `origin/release/0.2.20`（`df82103`），两项改动不再挂在 0.2.20 分支上。
- 未带入其他工作区/未提交 WIP；`lib/` 产物不入库。

## 2. 发布结果

| 项 | 值 |
|---|---|
| 版本 | `0.2.21` |
| 发布提交 | `f4f8bd1`（`chore: release v0.2.21`，父提交 `f061a58`） |
| 分支 | `release/0.2.21`（`f4f8bd1`） |
| Tag | `v0.2.21`（annotated，tag object `36377d49…`，指向 `f4f8bd1`） |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.2.21 |
| Release tarball | `dsh-commander-0.2.21-release.tgz`，SHA256 `a98367dd29a15d168b8f67fa0db524b00cc3ea37973a023f02c1ad8e92c98465`（2710550 bytes） |
| 原生壳资产 | `dsh-commander-shell-darwin-arm64`（SHA `35d1ef9f…`）+ `.sha256` |
| tarball 内 `package.json` | `version=0.2.21`，`scripts.prepare` 已移除 |
| GitHub 下载回验 | 下载件 SHA 与本地构建 tarball 一致（`a98367dd…`） |

## 3. 门禁结果

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **691/691 PASS** |
| `pnpm --filter dsh-commander build` | PASS（host/client/window） |
| `pnpm --filter dsh-commander build:native` | PASS（cargo release，0.61s，5 个既有 warning） |
| client harness 全量 | **PASS**（含 attention **64/64**，attach 目标行/候选行断言「无附加会话」通过） |
| `m1r-e2e.mjs` | **33/33 PASS**（attach 派发/确认/同会话第二任务等） |

## 4. 三产物 SHA

| 产物 | SHA-256（仓库构建 = Release 资产 = 安装副本） |
|---|---|
| `lib/client.js` | `93b91275d70aebc5d39b825643d572ba305bd38a1ce21cb2737d4f59a91e5101`（与 0.2.20 相同：本次 client.js 无改动） |
| `lib/window.js` | `98768dc9310ec442b3930b89af8777bc69c72582bc97eb957a5c48ed61a1ee13`（attach 标签改动在此，0.2.20 为 `e1253b47…`） |
| `native/dist/darwin-arm64/dsh-commander-shell` | `35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`（Rust 未改，与 0.2.19/0.2.20 一致） |

## 5. 安装结果

| 项 | 值 |
|---|---|
| 操作 | `plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.2.21/dsh-commander-0.2.21-release.tgz` |
| 结果 | version **0.2.21**，enabled=true，**`application: restart-required`**（`restartReason: unmanaged-plugin`） |
| 安装路径 | `/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander` |
| 安装副本 | `package.json` version=0.2.21、无 `prepare`；三产物 SHA 与仓库构建一致 |
| 旧包备份 | `/tmp/dsh-commander-before-0.2.21-20261203-0937/dsh-commander`（0.2.20；window `e1253b47…`） |
| 重启 | **未自动重启**；未创建 launchd/定时任务，未执行 `osascript quit/open -a` |

安装后观察到运行中的 Host 已重新 apply（`/commander/health` 出现 `timeline`：`applyStartedAt=readyAt=09:42:08`，`processStartedAt=09:07:45`；`state.metrics.sessionCache.prewarm.delayMs=180000`），但原生壳/Client 仍以重启后加载为准，交付口径仍是**用户手动重启生效**。

### 5.1 安装后 live 旁证（未重启，Host 已重新 apply）

2026-12-03 09:45:24 读取当前 live（`http://127.0.0.1:58040`）：

```json
{"status":"success","scheduledAt":1796262128614,"lastAt":1796262308607,
 "endedAt":1796262323505,"delayMs":180000,"target":299,"loaded":299,
 "attempted":299,"durationMs":14898,"truncated":false,"readFailures":0,
 "handleReads":299,"handleFallbacks":0,"lastHandleError":null}
```

- `lastAt - scheduledAt = 179993ms`（≈180s）；
- `target = loaded = attempted = 299`，`durationMs = 14898ms`，无回退；
- `handleReads = 299 = target`，`handleFallbacks = 0`；
- `/commander/health.timeline` 已出现：`applyStartedAt/readyAt=09:42:08`、`firstRequestAt=09:42:09`、`firstSseAt=09:42:09`、`processStartedAt=09:07:45`。

> 这是 Host 半已加载 0.2.21 后的旁证；用户重启后应复跑 §6 的同一读取，数值会随新一轮启动重置。

## 6. 重启后逐项复测

设重启后 Web 端口为 `PORT`（以浏览器地址为准，重启后端口可能变化）。

1. **版本/时间线**：

   ```bash
   curl -s "http://127.0.0.1:$PORT/commander/health" | python3 -m json.tool
   ```

   预期：`timeline.applyStartedAt ≥ processStartedAt`，`readyAt - applyStartedAt` 为进程内 apply 耗时（秒级以内）；`firstRequestAt` 为本次首个 `/commander/*` 请求时刻，`firstSseAt` 为首次 `/commander/state` SSE 连接时刻（未连接前为 0）。

2. **预热延迟与直读指标**（重启后等待约 180s + 10–20s）：

   ```bash
   curl -s "http://127.0.0.1:$PORT/commander/state" | python3 - <<'PY'
   import json, sys
   d = json.load(sys.stdin)["metrics"]["sessionCache"]
   p = d["prewarm"]
   print({k: p.get(k) for k in
          ("status", "scheduledAt", "lastAt", "endedAt", "delayMs",
           "target", "loaded", "attempted", "durationMs", "truncated")})
   print("lastAt-scheduledAt =", p["lastAt"] - p["scheduledAt"])
   print("handleReads =", d.get("handleReads"),
         "handleFallbacks =", d.get("handleFallbacks"),
         "lastHandleError =", d.get("lastHandleError"))
   PY
   ```

   预期：
   - `prewarm.delayMs == 180000`；
   - `prewarm.lastAt - prewarm.scheduledAt ≈ 180000`（±1–2s 定时器/事件循环误差）；
   - `prewarm.endedAt > prewarm.lastAt`，`durationMs = endedAt - lastAt` 为实际预热耗时；
   - `prewarm.status == "success"`，`target > 0`、`loaded` 接近 `target`、`truncated == false`；
   - `handleReads ≈ target`（预热直读成功次数）；`handleFallbacks` 为回退次数（live 会话也会计入），`lastHandleError` 给出最近原因（常见 `live session`；若为 `open failed: …` 则需排查持久化 handle）。

   > 不要用 `POST /commander/cache/prewarm` 验证 180s：手动触发会把 `scheduledAt` 记为触发时刻且 `delayMs=0`。

3. **attach 标签**：让指挥官发起一次 `commander_task_dispatch`（`mode:"attach"`，带真实 `sessionId`）→ 确认卡目标行与候选行应显示「工作区 · 会话标题」，**不再出现「附加会话」**；标题缺失显示「未命名会话」；`mode:"new"` 仍为「工作区 · 新会话」。

## 7. 产物位置

- Release tarball / 回验下载 / 资产：`/tmp/dshc-release-0221/`
- 旧包备份：`/tmp/dsh-commander-before-0.2.21-20261203-0937/dsh-commander`
