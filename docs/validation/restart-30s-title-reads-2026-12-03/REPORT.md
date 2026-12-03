# 重启后 30–45s 首屏卡顿：快照期冷读会话标题（2026-12-03，第 3 轮）

> 任务：`task_mx6v8om044456c` 第 3 轮 · 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`
> 边界：不重启用户 Desktop；证据以 0.2.21 live（53888）为主；未改 attach 卡片。
> 用户线索：**大概率是 dsh-commander；在「预热/越热」功能之前没出现**——本轮确认线索方向正确，但具体不是预热定时器，而是同一批改动里的「共享会话标题」快照冷读。

## 1. 结论

- **预热定时器不是原因**：live `prewarm` 仍是 idle，`scheduledAt=readyAt`、`delayMs=180000`，卡顿窗口（10:15:21–10:16:2x）内预热尚未启动。
- **客户端 boot/连接也不是原因**：clientTiming 显示 `applyStart=+7.99s`、`applyEnd=+8.30s`、`connection connected=+8.80s`；longtask 最大 513ms，**没有 30–45s 长任务**；`slowResources=[]`。
- **根因是 Host 侧的「快照标题冷读」**：
  - `buildSnapshot()` 每次为**最多 200 个任务 + 200 个工作会话**解析标题（`state.ts` → `resolveSessionTitles` → `readSessionTitlesCached`）。
  - `readSessionTitlesCached` 对未命中的 id 调 `readSessionTitles` → DSH `readTitleSnapshots`，**每个冷会话读整包日志**（`session-records.ts:177`）。
  - 本次 boot live 指标：**`titleReads=1774 / titleBatches=13 / titleHits=612`**；冷读约 1162 个会话标题，每个几十 ms → **30–45s**，与用户体感完全吻合。
- 这条路径来自 0.2.19 的「共享会话标题」改动（`docs/validation/board-session-title-2026-12-02/REPORT.md` §风险 1 已预警“首次快照延迟”）。用户把它感知为「预热/越热」引入，因为标题缓存/预热是同一批工作；**预热本身没跑，但标题冷读跑了**。
- Host 是单线程：标题冷读占住事件循环，主 UI 的 workspace session 列表/对话记录请求排队，表现为约 30s 才出内容。

## 2. 证据

### 2.1 clientTiming（排除客户端）

`GET /commander/health.clientTiming`（证据 `evidence/client-timing.txt`）：

```
timeOrigin      = 10:15:15.996
applyStart      = +7991ms   // commander client apply 开始
applyEnd        = +8302ms   // apply 311ms
connection      = connected at +8799ms
longTasks       = 513ms @+7396, 211ms @+47610, 186ms @+8111, 185ms @+7920, ...
slowResources   = []        // 无 >300ms 资源
```

结论：主连接 8.8s 已 connected，客户端没有 30–45s 长任务；卡点在 Host 数据侧，不是客户端渲染。

### 2.2 Host timeline

```
10:15:16.269  processStartedAt
10:15:18.419  applyStartedAt
10:15:20.717  readyAt（apply 2.30s）
10:15:21.410  firstRequestAt（ready+634ms）
10:15:21.663  firstSseAt（ready+857ms）
10:18:20.7    prewarm 计划开始（ready+180s）——卡顿窗口内未启动
```

### 2.3 sessionCache（根因指标）

`GET /commander/state`（证据 `evidence/state.json`）：

```json
{
  "titleBatches": 13,
  "titleReads": 1774,
  "titleHits": 612,
  "contentReads": 40,
  "prewarm": { "status": "idle", "scheduledAt": 1796264120717, "delayMs": 180000, "lastAt": 0 }
}
```

- `titleReads=1774`：冷标题读次数（cache miss）。
- `titleBatches=13`：13 次批量冷读（多次 snapshot/上下文构建叠加）。
- 每个冷标题 = 一次 `readTitleSnapshots`，读整包会话日志；1162 个冷读 × 20–30ms ≈ **23–35s**，冷盘/争抢下到 30–45s。

### 2.4 受控基准（真实会话，只读）

`tools/dev/bench-snapshot-titles.mjs`（证据 `evidence/bench-titles.json`）：

```json
[
  { "mode": "full",        "ids": 300, "titles": 300, "ms": 7600, "titleReads": 300 },
  { "mode": "coldLimit24", "ids": 300, "titles": 24,  "ms": 381,  "titleReads": 24 },
  { "mode": "cacheOnly",   "ids": 300, "titles": 0,   "ms": 2,    "titleReads": 0 }
]
```

- 全量 300 个冷标题：**7.6s**（离线、并发 4、warm page cache）。
- 限 24 个：**0.381s**；只读缓存：**2ms**。
- live 的 400 上限 + 冷盘/启动争抢放大到 30–45s，方向一致。

## 3. 根因定位（具体文件/阶段）

| 阶段 | 代码 | 行为 |
|---|---|---|
| 客户端 boot | `src/client/index.tsx` | apply 8.3s 内完成，连接 8.8s，非瓶颈。 |
| 首屏快照 | `src/host/api/state.ts#buildSnapshot` | 每个 snapshot 都调用 `resolveSessionTitles(tasks.primarySessionId ∪ workSessions.sessionId)`，上限 200+200。 |
| 标题解析 | `src/host/api/state.ts#resolveSessionTitles` | 原先直接 `readSessionTitlesCached(ctx, unique)`。 |
| 冷读 | `src/host/session/session-content.ts#readSessionTitlesCached` | 未命中即 `readSessionTitles` → DSH `readTitleSnapshots`，每个冷会话读整包日志；读后 stat 校验写缓存。 |
| 放大 | `buildSnapshot` 被 `/commander/state`、SSE snapshot、看板刷新等多次调用 | `titleBatches=13`、`titleReads=1774`；Host 单线程被占住。 |

**引入改动**：0.2.19「看板共享会话提示显示完整标题」——为了让 hover 不读会话，把标题解析放到快照期；风险 1 明确写了“冷会话未命中预热缓存时首次加载可能变慢”。预热 180s 后才会填缓存，**首屏时缓存是冷的**，于是每次重启首屏都吃这批冷读。

## 4. 修复（已实现）

### 4.1 快照标题有界冷读

`readSessionTitlesCached` 新增选项：

- `cacheOnly?: boolean`：只返回缓存命中，不冷读；
- `coldLimit?: number`：未命中最多冷读 N 个；
- `onColdSkipped?: (ids) => void`：把跳过的 id 交给后台补读。

`buildSnapshot` 的 `resolveSessionTitles` 改为：

- 主会话在前、工作会话在后合并 id；
- **本次快照最多冷读 24 个标题**（`SNAPSHOT_TITLE_COLD_LIMIT=24`）；
- 其余 id 通过 `onColdSkipped` **60s 后**开始后台补读：8 个/批、批间 200ms，只允许一个补读任务；
- 缓存命中（预热/历史）仍全部返回；缺失时 Client 已有「未命名会话」兜底。

效果：首屏快照冷读从最多 400 个降到 24 个（受控 0.38s vs 7.6s），Host 不再被 30s 冷读占住；主会话标题仍可用，工作会话标题在 60s 后分批补齐/180s 预热兜底。

### 4.2 可观测

`SessionContentMetrics` 新增 `titleSkipped`：记录被 `coldLimit` 跳过、留待后台补读的标题数。下次重启可直接验证：

- 预期 `titleReads` 约 24（不再是 1774）；
- `titleSkipped` 约 300+；
- `titleHits` 随后台补读/后续快照上升。

## 5. 验证

- `typecheck` PASS；全量 **694/694**；`build` PASS。
- 新增单测：
  - `title cacheOnly 不冷读日志`；
  - `title coldLimit 限制单次冷读数量`；
  - 既有 `state snapshot carries readable session titles` 仍通过（小数据量下 24 个上限足够）。
- 受控基准见 §2.4。

## 6. 复测步骤（需要用户重启一次）

标题修复在 Host 侧，**只刷新页面不生效**；需要安装本轮构建并重启 Desktop（本 agent 未重启）。

重启后约 30s：

```bash
curl -s http://127.0.0.1:<port>/commander/state \
  | python3 -c "import json,sys;d=json.load(sys.stdin);print(json.dumps(d['metrics']['sessionCache'],indent=2))"
```

预期：

- `titleReads` 从 1774 降到 **~24**；
- `titleSkipped` 出现 **~300+**（被延后的工作会话标题）；
- 首屏 session 列表/对话记录出现时间从 ~30–45s 降到 **~2–5s**（Host 不再被冷读占住）；
- `prewarm.lastAt - scheduledAt` 仍≈180s（预热策略未变）；
- 若仍慢，读 `/commander/health.clientTiming`：connected 应 <10s、无 30s longtask；此时再看 `slowResources`/`longTasks` 是否指向第三方 application 插件。

## 7. 边界

- 未重启 Desktop、未安装新构建；修复需用户重启后复核。
- 没有改 attach 卡片、没有改预热 180s 策略、没有改直读实现。
- 标题在首屏后 60s 内可能对部分工作会话显示「未命名会话」，随后由后台补读/预热补齐；这是为启动让路的明确取舍，主会话标题仍优先。
