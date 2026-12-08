# 0.3.12「待报」流程真实走查（2026-12-09）

任务：`task_mxez0n3sdfa75e`（走查样本卡，绑定当前会话 `session-85c175fe-0ad3-46f3-b040-f2f5ac55c087`）。
边界：只做只读核对与记录；未改功能代码/测试、未发版、未重装插件、未 kill 宿主。

## 0. 结论（先说答案）

| 问题 | 结论 |
|---|---|
| desktop profile 装的是否 0.3.12 | **是**：`version=0.3.12`，`scripts.prepare` 已移除，profile 依赖指向 v0.3.12 Release |
| Host 半是否跑新版 | **是**：安装文件 `lib/host/trigger/status.js` SHA = `a8bb8e0a…`（与 0.3.12 构建一致）；宿主进程 01:23:34 启动，晚于安装（01:20:04），且 live 上已有一张卡在 01:21:42 被自动推进到待验收——该时间线文案只存在于 0.3.12 代码 |
| Client 是否跑新版 | **是**：live graph `dsh-commander` rev = `7e7b39860be7`；按该 rev 取回的 bundle 868,633 B，含 `pendingReport`/`isReportPendingTask`/`reportPending` |
| 「回合结束自动进待验收 + 待报」当前是否成立 | **成立（已在 live 上真实发生过一次）**：0.3.12 功能卡（`task_mxex61w19b1782`）时间线为 回合开始 → **01:21:42 自动进入待验收（待报告）** → 01:21:52 commander report → 现为 review、6 条验收、`reportPending` 已清 |
| 本卡（样本）当前状态 | `status=running`、`reportPending` 无、`acceptance=[]` —— 符合「回合尚未结束」；本轮 `turn/end` 后应由 Host 自动转 review + `reportPending`，看板「待报」由用户刷新后观察 |

**需要重启宿主吗：不需要。** 宿主已在新版上（见上），本卡回合结束时即生效。

## 1. 装机核对（命令输出见 `checks.log`）

| 项 | 实测 |
|---|---|
| 包版本 | `dsh-commander 0.3.12`，`prepare=False` |
| profile 依赖 | `~/.dsh/profiles/desktop/package.json` → `https://github.com/xx529/dsh-commander/releases/download/v0.3.12/dsh-commander-0.3.12-release.tgz` |
| Host 产物 | `lib/host/trigger/status.js` SHA-256 `a8bb8e0a7f2347a034af90b678d17aff338a8b4e6ece726da541a16982925e12`（与仓库 0.3.12 构建一致） |
| Client 产物 | `lib/client.js` SHA-256 `0ef7d8b19a7b896be2bdb259a368129c86e7c8989494058ccd0817981edc1499` |
| 文件落地时间 | `status.js` mtime `2026-12-09 01:20:04` |
| 宿主进程 | PID `31318`，启动于 `2026-12-09 01:23:34`（**晚于**安装 3.5 分钟 → 激活时读到的是新版 Host 文件） |

## 2. Client 半 live 取证

```
GET /plugins/events（当前宿主 49286）
→ graphRev=e795618c858d  commanderRev=7e7b39860be7
  url=plugins/??dsh-commander/client.js&rev=7e7b39860be7

GET /plugins/??dsh-commander/client.js&rev=7e7b39860be7
→ http=200 bytes=868633
  pendingReport=6  isReportPendingTask=3  reportPending=5
```

## 3. Host 半（新代码）已在 live 上跑过的实证

`task_mxex61w19b1782`（上一张 0.3.12 功能卡）的真实时间线：

```
00:49:57  dispatch  host      第 1 轮派发到「dsh-commander」（attach）· confirmed
00:49:57  status    host      工作会话回合开始
01:21:42  report    host      工作会话回合结束，自动进入待验收（待报告）   ← 0.3.12 新逻辑
01:21:52  report    commander  整理报告：outcome=delivered，验收 6 条（证据不足 0），材料 4 项
current   status=review  reportPending=无  acceptance=6
```

- 自动推进的文案与 `actor=host` 只存在于 0.3.12：对旧版 0.3.11 备份的 `status.js` 检索该文案 = **0 次**，
  对已安装 0.3.12 的 `status.js` 检索 = **1 次**。
- 该卡的自动待验收发生在 01:21:42（安装后、当前宿主启动前的那次宿主重启后），说明 Host 半确实加载了新版；
  随后 10s 内 commander 调 report，`reportPending` 被清除、卡片回到正常待验收——正是本需求的目标行为。

## 4. 本卡（`task_mxez0n3sdfa75e`）观察点

当前（本轮进行中）：

```
id=task_mxez0n3sdfa75e status=running reportPending=None acceptance=0 round=1
primarySessionId=session-85c175fe-0ad3-46f3-b040-f2f5ac55c087（= 本会话）
timelineLast={"type":"status","text":"工作会话回合开始","actor":"host","changes":[{"field":"status","before":"queued","after":"running"}]}
```

本轮 `turn/end` 后的预期（Host 自动执行，无需 commander 调 report）：

1. `status` 由 `running` → `review`，卡片进「待验收」列；
2. `reportPending = { since, sessionId: 'session-85c175fe-…' }`；
3. `acceptance` 仍为空（报告未整理）；
4. 看板卡片标题行出现「待报」徽标（未读徽标可能同时出现）；
5. commander 调 `commander_task_report` 后：`reportPending` 消失、`acceptance` 写入、卡片变为正常待验收。

用户查看方式：**Cmd+Shift+R 硬刷新**页面（Client 已热更新，无需重启）。

## 5. 若发现「卡停在运行中 / 没有待报」

按本卡取证，Host 已是新版，理论上不会出现。若出现，说明该宿主进程不是 01:23:34 这次（例如被旧进程接管/未真正重启）：

1. 用 `ps -axo pid,lstart,command | grep "DeepSeek Harness --expose-internals"` 确认宿主启动时间晚于 `status.js` 的 mtime（01:20:04）；
2. 不满足则重启 DSH：菜单栏 → 退出（`osascript -e 'quit app "DeepSeek Harness"'`），重新打开；
3. 重启后重新派发一张卡跑完一轮 → 看板待验收列应出现该卡 + 「待报」；
4. 若重启后仍复现，再把 `~/.dsh/storages/commander/tasks/<taskId>.json` 的 `status/reportPending/timeline` 与本文对照排查（不改代码/断言）。

## 6. 复跑取证

`checks.log` 记录了本文所有命令与输出（版本、SHA、mtime、宿主启动时间、graph rev、bundle 字符串计数、本卡与上一卡存储记录）。
只读命令：`shasum`、`stat`、`ps`、`curl /plugins/events`、读取 `~/.dsh/storages/commander/tasks/*.json`。
