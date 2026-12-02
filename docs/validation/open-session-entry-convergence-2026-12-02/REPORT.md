# 打开会话入口收敛（第 3 轮，v0.2.11）

> 任务：`task_mx4gjf5y514e3b` · 日期：2026-12-02 · 基线：`401621b`（v0.2.10）
> 用户实测：0.2.10 的「去主窗口」能切 DSH，但旧「打开会话」/卡头 `↗` 仍开壳内窗，界面出现两个并列入口。
> 本轮目标：**所有审批/提问卡的「打开会话」入口统一为切 DSH 主窗口，移除「去主窗口」按钮**；通道失败仍回退壳内窗。

## 1. 入口行为对照

| 入口 | v0.2.10 行为 | v0.2.11 行为 |
|---|---|---|
| 气泡卡卡头 `↗` | 打开壳内只读会话窗 | **切 DSH 主窗口**；通道失败回退壳内窗并提示 |
| 展开卡 footer「打开会话」 | 打开壳内只读会话窗 | **切 DSH 主窗口**；同上 |
| 独立「去主窗口」按钮 | 切 DSH 主窗口 | **移除**（界面不再出现） |
| 面板「待处理」sheet 的「打开会话 / 去会话作答」 | no-op（既有问题） | **切 DSH 主窗口**；通道失败回退并提示 |
| 看板/任务抽屉的「打开会话」 | 打开壳内只读会话窗 | **未改**（看板其它交互不在本轮范围） |
| 页内壳（DSH overlay）审批/提问卡 | 已走 `uiWorkspace.openSession` | 未改（本来就是主窗口） |

- 回退语义沿用：通道不可用/超时/主窗口未连上 → 自动 `open_session_window` + 卡内提示「主窗口通道不可用/未响应，已在壳内打开」；会话不存在/待处理已结束/明确拒绝 → 只提示，不打开空壳窗。
- 不新增「在壳内打开」次级按钮：回退时已自动打开并提示；再放按钮会重新引入并列入口。

## 2. 改动文件

- `packages/dsh-commander/src/client/open-session.ts`：新增 `openSessionWithFallback()`（所有入口共用：主窗口 → 回退壳内窗 → 提示）。
- `packages/dsh-commander/src/client/BubbleApp.tsx`：`openSession(item)` 改为统一入口；删除 `openSessionInMain` 与 `onOpenMain` 传递。
- `packages/dsh-commander/src/client/BubbleAttention.tsx`：删除「去主窗口」按钮、`onOpenMain` props、`copy.openMain`；保留 `↗` 与 footer「打开会话」。
- `packages/dsh-commander/src/client/WindowApp.tsx`：面板待处理卡接入同一入口（审批/提问视图补 `sessionId/workspaceId`，卡内错误提示）。
- `packages/dsh-commander/tests/client/open-session.test.ts`：新增 4 条 `openSessionWithFallback` 测试。
- `packages/dsh-commander/tests/client/harness/attention.mjs`：断言 `↗` 走 native 通道、无「去主窗口」、失败回退/not-pending 提示。
- `docs/architecture/open-session-cross-window.md`：入口收敛与回退语义。
- 未改：跨窗口 Host 通道/鉴权、send/ack、图片渲染、派发卡、能力筛选、看板其它交互、原生壳 Rust。

## 3. 测试

```text
pnpm --filter dsh-commander typecheck   exit 0
pnpm --filter dsh-commander test        616/616 PASS
pnpm --filter dsh-commander build       exit 0
pnpm --filter dsh-commander build:native exit 0（cached，5 个既有 warning）
client harness                          PASS
  attention.mjs                         58/58
  open-session-main.mjs                 10/10
  message-images.mjs                    15/15（图片渲染未回归）
```

harness 关键断言：

- 卡头 `↗` 点击 → `POST /commander/native/open-session`，带 sessionId/workspaceId/窗口 token，且**不**调用 `open_session_window`。
- 界面无 `.dshcn-attn-b-main`、无「去主窗口」文案。
- 503 → 自动 `open_session_window` + 提示「主窗口通道不可用，已在壳内打开」。
- 403 not_pending → 提示「该待处理已结束或已处理」，不打开壳内窗。
- 回退壳内窗本身失败 → 卡内「无法打开会话」提示。
- 旧 `↗` 的 aria-label 仍为「打开会话」。

## 4. 版本 / Release / 安装

- 实现 commit：`25551bb feat: 打开会话入口收敛，统一切 DSH 主窗口`
- 版本 commit：`19e15b3 chore: release v0.2.11`
- tag：`v0.2.11`（annotated `5c345ba`，deref `19e15b3`）
- GitHub Release：<https://github.com/xx529/dsh-commander/releases/tag/v0.2.11>
  - `dsh-commander-0.2.11-release.tgz` SHA256 `c395d8bd40e5b4512040f54552e3542aff595f10ad29d7f124b3a38c936bb839`
  - `dsh-commander-shell-darwin-arm64` SHA256 `35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`
- 安装：`plugin_manager` remove → install v0.2.11 Release URL；版本 `0.2.11`，`application: restart-required`。
- 安装副本 SHA 与仓库构建一致：
  - `lib/window.js` `12e94ee6cae816d2d7a6f2fe29ad77d65c05ee8f8ce18fd5fe0a5a6988b8cf36`
  - `lib/client.js` `768c4202f5a8282fdcee106e3da504868a0a99a8f313baff980b509297a4f299`
  - native shell `35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`
- 旧包备份：`/tmp/dsh-commander-before-v0.2.11-20261202-095538/dsh-commander`（v0.2.10）。

## 5. 重启前 live 探测（窗口页已提供 v0.2.11）

- live Host 仍为 0.2.10 进程，但 `/commander/window` 从安装副本读取 `lib/window.js`，已返回新 bundle：
  - HTML 677,426 B；
  - 含 `native.open-session`；
  - **不含「去主窗口」**；
  - 含「打开会话」。
- Host 路由（0.2.10 已具备）继续可用：无 token 403、错 token 403、过期 408、非待处理 403、畸形 400、ack 404；本轮重启后脚本会再次探测。

## 6. 重启与自动检查

- 重启脚本：`docs/validation/open-session-entry-convergence-2026-12-02/restart-and-smoke.sh`；延迟 300s；日志 `restart-smoke.log`。
- 重启后自动检查并回填本报告 §7：健康、版本 0.2.11、三产物 SHA、窗口页（含新 bundle 标记、无「去主窗口」）、403/408/not_pending/400/404。
- 窗口会短暂关闭（约 5–15s），随后自动重开。

## 7. 重启后自动验证（脚本回填）

### 11.1 重启后自动检查（2026-12-02 10:06:34 +0800）

| 项 | 结果 | 证据 |
|---|---|---|
| health 200 | PASS | 200 |
| health nativeShell running | PASS | running |
| installed version 0.2.11 | PASS | 0.2.11 |
| installed SHA lib/window.js | PASS | 12e94ee6cae816d2d7a6f2fe29ad77d65c05ee8f8ce18fd5fe0a5a6988b8cf36 |
| installed SHA lib/client.js | PASS | 768c4202f5a8282fdcee106e3da504868a0a99a8f313baff980b509297a4f299 |
| installed SHA native/dist/darwin-arm64/dsh-commander-shell | PASS | 35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88 |
| shell process present | PASS | 10522 |
| route no token 403 | PASS | 403 |
| route bad token 403 | PASS | 403 |
| route valid token stale 408 | PASS | 408 |
| route valid token not_pending 403 | PASS | 403 |
| route valid token malformed 400 | PASS | 400 |
| route ack no-pending 404 | PASS | 404 |
| window page 200 with boot + converged entry markers | PASS | status=200 len=677426 no-second-entry=True |
| window page without token 404 | PASS | 404 |

### 11.2 重启后 live 路由探测（token 已脱敏）

```text
no-token	403	{"ok":false,"code":"forbidden","message":"window token is invalid or missing"}
bad-token	403	{"ok":false,"code":"forbidden","message":"window token is invalid or missing"}
stale-token	408	{"ok":false,"code":"stale_request","message":"the request timestamp is outside the accepted window"}
not-pending	403	{"ok":false,"code":"not_pending","message":"the session is not waiting on a native approval or question card"}
malformed	400	{"ok":false,"code":"invalid_request","message":"body must be a JSON object"}
ack-no-pending	404	{"ok":false,"code":"not_pending","message":"no pending open-session request with this id"}
window-no-token	404	{"ok":false,"code":"not_found","message":"window page token is invalid or missing"}
```

- 端口：`54735`；壳 PID：`10522`；窗口页 HTML：677426 B；token 探测：已执行。
- 安装版本：`0.2.11`；三产物 SHA 与仓库构建一致：PASS。
- 窗口错误日志尾部：`（空）`。

**自动检查结论：PASS**（失败项见上表；未构造 live pending 卡的 409/503/timeout/成功切换仍以 §8 手动验证为准）。

