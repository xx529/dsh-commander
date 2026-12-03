# 0.2.20 重启仍卡：预热窗口与首屏内容窗口重叠（2026-12-03）

> 任务：`task_mx6v8om044456c` · 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`
> 边界：不重启用户 Desktop；证据以 0.2.20 live 为主；不重复上一轮已做的直读改动。

## 1. 结论先行

- **0.2.20 的两项修复确实生效**：安装产物 `SESSION_CACHE_PREWARM_DELAY_MS=180_000`（本轮再调）前为 `30_000`；直读代码（`preferPersistenceHandle` / `readSnapshotViaPersistence`）在 `lib/host/session/{prewarm,session-content}.js` 中。live `prewarm.lastAt=09:08:20.505`，宿主 ready≈09:07:50.5，正好 **+30s**，说明延迟生效。
- **但 30s 仍落在真实内容窗口内**：本轮重启时间线为
  - 09:07:44.5 主进程启动；09:07:45 profile 组合；**09:07:50.5 Host ready**；
  - 09:07:50.9 是 `dsh-commander-shell`（球窗）的 WebKit `loadRequest`，**不是主窗口**；主窗口是 Electron/Chromium，unified log 没有页面加载事件；
  - 09:07:51–54 Chromium `Code Cache/js` 写入（页面/壳页 JS 编译缓存，不能单独归因主窗口）；09:07:55 主窗口几何 `Preferences` 保存（窗口已创建/显示）；
  - **09:08:35–40 最后一次会话 `applyRecord resume`（34 units，约 4.7s）**——这是主窗口内容开始恢复的强证据；
  - **09:09:33 工作区/会话图标才经 CDN 拉取**。
  - 预热 **09:08:20.505 → 09:09:13.827（53.3s）**，正好压在「会话恢复 09:08:35」到「内容图标 09:09:33」之间。
- 因此 **剩余卡点不是「预热同步阻塞 Host ready」**（Host ready 很早、页面壳 09:07:55 已出），而是：**页面内容/最后会话恢复窗口长达 40–100s，30s 的预热仍然与它争抢**。预热 53.3s / 301 会话 = **177ms/会话**，仍是很重的启动 IO。
- 直读是否 100% 生效，0.2.20 指标**无法区分**（没有 direct/fallback 计数）。53.3s 比上一轮受控直读（13.3s/297）慢约 4 倍，可能是真实宿主解析 + 启动争抢，也可能是部分回退；本轮已补 `handleReads/handleFallbacks/lastHandleError` 计数器，下次重启即可判定。

## 2. live 指标与时间线

`GET /commander/state` → `metrics.sessionCache.prewarm`（证据 `evidence/live-prewarm-0.2.20.json`）：

```json
{
  "status": "success", "runId": "prewarm-mx6uvvyx-1",
  "candidates": 301, "target": 301, "scope": "all",
  "attempted": 301, "loaded": 301, "skippedNoStat": 0, "readFailures": 0,
  "budgetMs": 300000, "truncated": false,
  "durationMs": 53322, "lastAt": 1796260100505
}
```

换算：

- `lastAt` = **09:08:20.505**
- 结束 = lastAt + duration = **09:09:13.827**
- 宿主 ready ≈ lastAt − 30s = **09:07:50.5**（与 unified log 的 `WebPageProxy::loadRequest 09:07:50.923`、native shell 09:07:50.6 对齐）

时间线证据见 `evidence/startup-timeline.txt`，来源：

- macOS unified log（主进程 64801 / renderer 64811 / native shell 64892）；
- `~/.dsh/profiles/desktop/cordis.yml`（09:07:45）、`~/.dsh/commander/native/startup.json`（09:07:56）；
- Chromium `Code Cache/js` 写入 09:07:51–54、`index-dir/the-real-index` 09:08:14；
- `~/.dsh/logs/dsh-capability-diag.jsonl` 的 `applyRecord resume` 09:08:35–40；
- Chromium `Cache_Data` 的 `cdn.simpleicons.org/zilliz` 09:09:33。

**判读**：Host ready 在 +5s 左右，主窗口在 +10s 已创建/显示（Preferences 09:07:55）；但**主窗口的内容恢复在 +45s 才发生**，内容图标到 +100s。真正长的是 **最后一次会话恢复 + 内容渲染**（+45s 到 +100s），而不是 Host boot。0.2.20 的 30s 预热恰好从 +30s 开始，覆盖了这段。

## 3. 为什么 30s 延迟没有解决问题

上一轮把延迟从 5s 调到 30s，假设「首屏通常在前几十秒完成」。0.2.20 实测推翻了这个假设：

1. 页面壳确实 ~10s 内出来，但 **内容（最后会话恢复）在 +45s 才发生**；
2. 预热在 +30s 启动、跑 53.3s，期间做 301 次完整日志读取（直读）或部分回退；无论哪种，都在与会话恢复/内容渲染争磁盘、线程池和主线程解析；
3. 预热结束后 20s（09:09:33）才看到会话/工作区图标请求，时间上吻合「内容窗口被预热拉长」。

所以这不是「预热在主流程同步执行」，而是 **延迟没有超过真实内容窗口**。本轮把默认延迟再推到 **180s**。

## 4. 本轮改动

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/host/config.ts` | `SESSION_CACHE_PREWARM_DELAY_MS` **30_000 → 180_000**；注释记录 0.2.20 时间线。 |
| `packages/dsh-commander/src/host/session/prewarm.ts` | `metrics` 新增 `scheduledAt/delayMs/endedAt`：可直接核对「实际延迟」与「预热起止」。 |
| `packages/dsh-commander/src/host/session/session-content.ts` | `SessionContentMetrics` 新增 `handleReads/handleFallbacks/lastHandleError`：确认直读是否生效、回退原因。 |
| `packages/dsh-commander/src/host/api/server.ts` + `routes/handlers.ts` | `GET /commander/health` 新增 `timeline`：`processStartedAt/applyStartedAt/readyAt/firstRequestAt/firstSseAt`；首个 `/commander/*` 请求与首个 SSE 连接打点。 |
| `packages/dsh-commander/src/host/index.ts` | 装配 `bootTimeline` 传入 API；apply 结束写 `readyAt`。 |
| `packages/dsh-commander/tests/**` | 默认延迟、health timeline、直读/回退计数、预热时间线断言。 |

**没有再次改直读实现**；本轮先用计数器判定 0.2.20 直读是否真的生效（避免盲改）。

## 5. 重启后复测（需要用户重启）

安装新构建并手动重启 Desktop 后：

```bash
# 1) 启动时间线
curl -s http://127.0.0.1:<port>/commander/health | python3 -m json.tool

# 2) 预热指标
curl -s http://127.0.0.1:<port>/commander/state \
  | python3 -c "import json,sys;d=json.load(sys.stdin);print(json.dumps(d['metrics']['sessionCache'],indent=2))"
```

预期：

- `health.timeline`：
  - `processStartedAt < applyStartedAt <= readyAt <= firstRequestAt`；
  - `firstSseAt` 应接近页面内容开始连接面板的时刻（若它明显晚于 readyAt，说明客户端 boot/会话恢复慢）。
- `prewarm`：
  - `scheduledAt ≈ applyStartedAt`（几 ms 内）；
  - `lastAt - scheduledAt ≈ 180000ms`（确认 180s 延迟真的生效）；
  - `durationMs` 预期与 0.2.20 的 53s 同量级或更低；
  - `target=loaded`、`truncated=false`。
- `sessionCache.handleReads`：
  - 若 `handleReads ≈ target`、`handleFallbacks=0` → **直读 100% 生效**，53s 是真实解析/IO 成本；下一步应做「启动只预热 topN / 分页限速」，而不是再改直读。
  - 若 `handleFallbacks > 0` → 看 `lastHandleError`（`open unavailable` / `open failed: ...` / `read failed: ...` / `live session`），据此修直读回退。
- 首屏体感：
  - 预热现在在 +180s 之后，**重启后的内容窗口内不应再有预热日志/IO**；
  - 若页面仍然卡 40–100s，则预热已排除，剩余在客户端 boot/最后会话恢复；用 `firstRequestAt/firstSseAt` 与 `applyRecord resume` 时间对齐继续查。

## 6. 未验证项与边界

- 本 agent **未重启 Desktop**；以上预期指标需用户重启后复核。
- 0.2.20 的 53.3s 中直读/回退占比未知，本轮已加计数，但需下一次重启才能读到。
- 180s 是「等首屏内容窗口结束」的参数，不是根因消除：如果用户希望更早预热，可改为 `prewarmScope='topN'` / 增加启动 topN 上限 / 分页限速；本轮不做无关重构。
- 证据采集只读：unified log、`~/.dsh` 文件 mtime、`/commander/health` 与 `/commander/state`；未修改 live 配置。
