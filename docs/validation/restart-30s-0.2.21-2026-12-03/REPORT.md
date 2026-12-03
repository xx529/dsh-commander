# 0.2.21 重启后约 30s 才出工作区/对话：Host 快、客户端连接/baseline 慢（2026-12-03）

> 任务：`task_mx6v8om044456c` 第 2 轮 · 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`
> 边界：不重启用户 Desktop；证据以 0.2.21 live 为主；未改 attach 卡片。
> 结论状态：**已排除预热/Host ready**；剩余 30–45s 锁定在「commander 首个 SSE 之后、主窗口最后会话恢复之前」的客户端连接/baseline 或 application 插件 boot。本轮新增客户端探针做最后定位。

## 1. 结论先行

- **预热不是原因**：0.2.21 `prewarm.scheduledAt=readyAt`（09:47:41.586），`lastAt=09:50:41.595`（+180009ms），`durationMs=33143`；用户看到卡顿的 09:47:42–09:48:28 期间预热尚未启动。
- **Host 不慢**：
  - `processStartedAt=09:47:37.302`，`applyStartedAt=09:47:39.406`，`readyAt=09:47:41.586`（apply 2.18s，process→ready 4.28s）。
  - 首个 `/commander` 请求 `09:47:42.220`（ready+634ms），首个 `/commander` SSE `09:47:42.443`（ready+857ms）。
- **慢在第一个 SSE 之后**：最后一次会话 `applyRecord resume` 直到 **09:48:28**（ready+46s）才发生；这 45s 内：
  - 09:47:49 之后约 38s 无 App 数据写入；
  - 没有会话日志/投影缓存的批量读取迹象（atime 无 09:47–48 批量更新）；
  - 18MB 客户端 JS 仅编译约 124ms（`vm.Script` 实测），不是“下载/编译”本身。
- 因此剩余卡点**不在 dsh-commander 预热、也不在 Host ready**，而在 **DSH 主客户端的 connection baseline 或 application 批插件 boot**；dsh-commander 只负责装一个探针，不再盲改。

## 2. live 指标

`GET /commander/health`（证据 `evidence/health.json`）：

```json
"timeline": {
  "processStartedAt": 1796262457302,  // 09:47:37.302
  "applyStartedAt":   1796262459406,  // 09:47:39.406
  "readyAt":          1796262461586,  // 09:47:41.586
  "firstRequestAt":   1796262462220,  // 09:47:42.220
  "firstSseAt":       1796262462443   // 09:47:42.443
}
```

`prewarm`（证据 `evidence/state-prewarm.json`）：

```json
{
  "target": 303, "loaded": 303, "truncated": false,
  "scheduledAt": 1796262461586, "delayMs": 180000,
  "lastAt": 1796262641595, "endedAt": 1796262674738,
  "durationMs": 33143,
  "handleReads": 275, "handleFallbacks": 0
}
```

- `lastAt - scheduledAt = 180009ms`：180s 延迟确实生效。
- `handleReads=275 / handleFallbacks=0`：直读生效，没有回退 `readSession`。
- 预热窗口 09:50:41–09:51:14，与用户卡顿窗口 09:47:42–09:48:28 **不重叠**。

## 3. 45s 空窗的证据

完整时间线见 `evidence/timeline.txt`。关键点：

| 时刻 | 事件 | 来源 |
|---|---|---|
| 09:47:37.302 | Host 进程启动 | health.processStartedAt |
| 09:47:39.406 | commander apply 开始 | health.applyStartedAt |
| **09:47:41.586** | **Host ready** | health.readyAt |
| **09:47:42.220 / .443** | **首个 /commander 请求 / SSE** | health.timeline |
| 09:47:42–45 | Chromium Code Cache 写入 | Code Cache mtime |
| 09:47:47 | 主窗口几何保存 | Preferences mtime |
| 09:47:49 | Session Storage 写入 | 文件 mtime |
| **09:48:27** | 目标会话 `session.lock` / `.jsonl.zstd` mtime | 文件 mtime |
| **09:48:28** | 目标会话 `applyRecord resume` | capability-diag |
| 09:50:41.595 | prewarm 开始（+180s） | prewarm metrics |

判读：

1. **Host ready 与 commander bootstrap 都在 1s 量级**，不是 Host 启动慢。
2. `firstSseAt` 只覆盖 **commander 自己的** SSE；主 UI 的 `/api` connection 不受它覆盖。
3. 空窗内无批量会话/投影文件读取；Host 基本空闲（中间 09:48:12 有一次网络活动）。
4. 45s 后先出现会话锁/写入，再 `resume`，说明“内容 gate”在 **主 UI 的 connection/list** 之后才打开。

## 4. 两个剩余候选

### 4.1 主 UI connection baseline（优先）

DSH 主客户端通过 `connection` 服务建立 `/api` 流；`dsh-client-connection` 的状态机在 `connecting`→`connected` 之间会做 **baseline snapshot**。若 baseline 需要序列化全部会话/投影，客户端会保持 `connecting`，页面显示加载态，直到 baseline 到达。

旁证：

- `~/.dsh/storages/session_projcache` 有 **1350 个 JSON / 121.9MB**（投影缓存）；主列表若把每个会话的 projections 全量下发，baseline 体积可达百 MB 量级。
- 该目录文件在 09:47–48 没有批量 atime 更新（可能走内存表/单索引），无法仅凭 atime 排除“Host 组装 baseline 慢”。
- Host 在 09:48:12 有一次网络活动，时间上接近空窗后半段。

如果探针显示 `connectionTransitions` 在 ~45s 才出现 `connected`，即坐实 baseline/connection 是 gate；这是 **DSH 层**问题（列表应只带 `sessionListMetadata` 等必要 projection key，而不是全量），不是 dsh-commander 能直接修的。

### 4.2 application 批插件 boot

bootstrap 批仅 9 个 / 1.8MB，commander 在 +0.86s 已连 SSE；application 批 18 个 / 15.7MB，包含最可能做启动网络/WS 的插件：

- `dsh-better-sidebar` 1.8MB：3 个 `new WebSocket`、10 处 `await fetch`；
- `dsh-remote` 570KB：relay/SSH；
- `@xmanrui/dsh-im` 1.8MB：IM/WebSocket 文案与连接；
- `dsh-mermaid-smooth` 3.4MB、`dsh-diff-approval` 4.0MB：重 UI 依赖。

若探针显示 `connected` 在 <1s 但 `longTasks` 总和 ~45s，或 `slowResources` 指向某个插件 bundle/网络请求，则按插件 bisect。

## 5. 本轮改动：客户端 boot 计时探针

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/boot-timing.ts` | 新增：记录 `applyStart/applyEnd`、navigation timing、`connection` 状态迁移、`longtask`（PerformanceObserver）、>300ms 慢资源；15s/60s 各 POST 一次 `/commander/client-timing`。 |
| `packages/dsh-commander/src/client/index.tsx` | `applyClient` 开头启动探针（try/catch，失败不影响产品）。 |
| `packages/dsh-commander/src/host/api/server.ts` | 新增 `POST /commander/client-timing`（内存保存，32KB 上限）。 |
| `packages/dsh-commander/src/host/api/routes/handlers.ts` | `GET /commander/health` 回显 `clientTiming`。 |
| `packages/dsh-commander/src/host/index.ts` | 装配 `clientTiming` 内存槽。 |
| `packages/dsh-commander/tests/integration/host.test.ts` | 新增探针写入/health 回显断言。 |

未改 attach 卡片、未改预热直读实现、未改 Host 启动流程。

## 6. 最小采集步骤（不需要重启 Desktop）

1. 安装本轮构建（发布/重装由用户执行）。
2. **只刷新页面**（Cmd+R）即可复现客户端 boot；若必须验证重启，再重启 Desktop。
3. 等 **60s**，执行：

```bash
curl -s http://127.0.0.1:<port>/commander/health | python3 -m json.tool
```

4. 看 `clientTiming.payload`：

| 观测 | 结论 |
|---|---|
| `connectionTransitions` 里 `connected` 在 ~45s | 主 UI connection/baseline 是 gate；看 `slowResources` 是否有 `/api` 慢请求，转 DSH 层修 baseline/投影裁剪。 |
| `connected` <1s，但 `longTasks` 总时长 ~45s / 最大任务很大 | 客户端插件 CPU 长任务；按 `longTasks[].start` 对齐 boot 阶段，bisect application 插件。 |
| `slowResources` 指向某插件 bundle 或外网请求 | 该插件/网络是 gate；禁用该插件复测。 |
| `connectionAtApply` 为 `disconnected` 且多次重试 | 主连接鉴权/握手问题；DevTools Console 查 `[connection] connection lost, retry #`。 |

5. 若探针不可用/未安装，最快人工 bisect：在插件设置里逐个禁用 `dsh-better-sidebar`、`dsh-remote`、`@xmanrui/dsh-im`，每次 **只 Cmd+R**，看 30s 是否消失。

## 7. 预期与边界

- 预期探针结果二选一：connection `connected` ≈ +45s（baseline），或 connected <1s 但 longtask/慢资源集中在 application 插件。
- 本 agent **未重启 Desktop、未安装新构建**；本轮结论是“排除预热，锁定客户端连接/baseline 或 application boot”，最终 30s 的单点根因需用户按 §6 采集一次。
- 若是 baseline/投影全量下发，修复在 DSH（`session-controller`/`api-gateway` 列表只带必要 projection key）；dsh-commander 侧不建议再改预热或 attach。
