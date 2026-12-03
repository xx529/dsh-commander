# 停用启动预热 + 会话缓存首次使用构建（2026-12-03）

> 任务：`task_mx6xxm2w327e30` · 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`
> 用户要求：重启仍卡在「连接中」/空白；**干脆不做启动预热**，不行再恢复首次使用构建缓存。
> 边界：不删除能力、开关默认关、保留手动触发；不动任务/派发/验收。

## 1. 停用前 live 对照（0.2.23，57724）

- 客户端不是卡点：`clientTiming` `applyStart=+8423ms`、`applyEnd=+8731ms`、`connected=+9123ms`，最大 longtask **528ms**，`slowResources=[]`。
- 预热没跑：`prewarm.status=idle`、`scheduledAt=readyAt`、`delayMs=180000`、`lastAt=0`。
- 标题冷读仍是 Host 卡点：`titleBatches=40 / titleReads=890 / titleSkipped=2375 / titleHits=4355`。
  - 0.2.23 的「每快照 24 个冷读」被 **40 次快照叠加**成 890 次冷读；每次仍读整包会话日志。限额只削峰，没有消除启动期冷读。

## 2. 本轮改动

### 2.1 默认停用启动预热

- `SESSION_CACHE_PREWARM_ENABLED = false`；`resolveSessionCacheConfig` 默认取该常量（显式 `sessionCache.prewarmEnabled=true` 仍可开启）。
- `prewarm.schedule()` 在关闭时直接返回，`status='disabled'`，**不再排定时器、不扫描全量会话**。
- **手动触发保留**：`POST /commander/cache/prewarm` 不受 `prewarmEnabled` 影响，默认关也能一次性预热；开关只控制启动 schedule。
- 预热参数（180s/5 分钟/并发 3/topN 60）保留，开启后行为不变。

### 2.2 启动快照不再批量冷读标题

- `GET /commander/state`（启动、SSE、轮询）默认 **只读标题缓存**（`cacheOnly`），不冷读任何会话日志。
- 只有看板首次打开时，Client 发 `GET /commander/state?surface=board`，Host 才允许 **每个快照最多 24 个冷读**，其余 60s 后后台分批补（8 个/批、200ms）。
- `BoardPage` 挂载时调用 `store.refresh('board')`，即「首次使用才构建」。
- 缓存命中/未命中语义不变：看板打开、attach、手动预热仍会按需构建；`titleReads/titleSkipped` 可观测。

## 3. 默认行为 / 配置 / 手动触发

| 项 | 默认 | 说明 |
|---|---|---|
| 启动预热 | **关闭** | Host ready 后不扫描会话；`prewarm.status=disabled` |
| 快照标题冷读 | **关闭** | 启动/SSE/轮询快照只读缓存；不阻塞首屏 |
| 看板首次打开 | 按需 | `?surface=board`，单快照 ≤24 个冷读，其余后台补 |
| 手动预热 | 可用 | `POST /commander/cache/prewarm`，不受启动开关影响 |
| 恢复启动预热 | 可选 | `PUT /commander/config` 写 `sessionCache.prewarmEnabled=true`，重启后生效（或手动触发一次） |

手动触发示例：

```bash
curl -s -X POST http://127.0.0.1:<port>/commander/cache/prewarm
```

## 4. 验证

- `typecheck` PASS；全量 **694/694**；`build` PASS。
- 新增/更新测试：
  - 默认 `prewarmEnabled=false`；`schedule()` 不跑、`status=disabled`；
  - 关闭时手动 `trigger()` 仍 running→success（4 个 fixture 会话缓存写入）；
  - 启动 `GET /commander/state` 不下发标题（cacheOnly）；`?surface=board` 才冷读并下发。
- 离线标题基准（上一轮 `tools/dev/bench-snapshot-titles.mjs`）：full 300 = 7600ms，coldLimit24 = 381ms，cacheOnly = 2ms；启动快照现在走 cacheOnly。

## 5. 重启后复测（需要用户重启一次）

Host 侧改动，需安装本轮构建并重启 Desktop（不能只刷页面）。

1. 重启后立即：

```bash
curl -s http://127.0.0.1:<port>/commander/state \
  | python3 -c "import json,sys;d=json.load(sys.stdin);print(json.dumps(d['metrics']['sessionCache'],indent=2))"
```

预期：

- `prewarm.status` = **disabled**（或 idle），`scheduledAt=0`、`lastAt=0`、`runs=0`；
- 启动窗口内 `titleReads` = **0**、`titleSkipped=0`（没有快照冷读）；
- 首屏工作区 session 列表/对话记录不再被 Host 冷读占住；
- `health.clientTiming` connected 仍应 <10s、无 30s longtask。

2. 打开看板（首次使用）：

- `titleReads` 增加约 **≤24**（`titleSkipped` 可能增加，随后台补读）；
- 任务卡/悬停标题逐步出现；工作会话缺失时 Client 仍兜底「未命名会话」。

3. 手动预热（可选）：

```bash
curl -s -X POST http://127.0.0.1:<port>/commander/cache/prewarm
```

预期返回 `status=running`，metrics 从 idle→success，`loaded≈target`；不依赖 `prewarmEnabled`。

## 6. 边界与下一步

- 本 agent 未重启 Desktop、未安装新构建。
- 若停用后首屏仍卡：客户端 `clientTiming` 已显示 connected≈9s，下一轮直接查主列表 baseline/客户端 application 插件；预热与标题冷读已从启动路径移除。
- 标题 hover 在启动后短时间内可能缺工作会话标题，打开看板或手动预热后补齐；没有删除能力。
