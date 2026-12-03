# dsh-commander v0.2.25 构建、发布与安装核对（2026-12-03）

> 任务：`task_mx70kefg5d382d`（多任务共会话修复打包 0.2.25 并安装到当前 Desktop profile）。
> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`。
> 边界：只纳入本修复相关文件；**不重启用户 Desktop**；不改本修复以外逻辑。

## 1. 纳入改动与提交

- 分支：`release/0.2.25`（从 `2a828b3` 切出）
- 修复提交：`a5aec66`（28 files，1182 insertions；仅本修复 Host/Client/测试/文档）
- 版本提交：`666eedc`（`chore: release v0.2.25`，仅 `packages/dsh-commander/package.json`）
- Tag：`v0.2.25`（annotated，tag object `85a3775…`，指向 `666eedc`）
- Release：https://github.com/xx529/dsh-commander/releases/tag/v0.2.25
- 未纳入无关 WIP：`WindowApp.tsx`、`approval.ts`、`tests/client/approval.test.ts`、`docs/validation/orb-activity-2026-12-03/` 仍保持未提交。
- `lib/` 产物不入库。

## 2. 门禁结果

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **711/711 PASS** |
| `pnpm --filter dsh-commander build` | PASS（host/client/window） |
| `pnpm --filter dsh-commander build:native` | PASS（release；shell 未变） |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok: true` |
| m1r e2e | **34/34 PASS** |
| m23 e2e | **26/26 PASS** |
| client harness | 全 PASS（interact **227/227**） |

## 3. 三产物 SHA-256

仓库构建 = Release tarball 内文件 = 安装副本，逐项一致：

| 产物 | SHA-256 |
|---|---|
| `lib/client.js` | `45b7e6c41b7b0ecc30783bf67c2e016162ef87c434b2d1efbed6cb2c23d9fe29` |
| `lib/window.js` | `fd052f245e13407edba64fd03f888e40239b95f8a07589e9b59a7f5be1c5caaa` |
| `native/dist/darwin-arm64/dsh-commander-shell` | `35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`（未变） |

新增 Host 产物：

- `lib/host/trigger/attribution.js`
- `lib/host/tasks/session-occupancy.js`

## 4. 发布包

| 项 | 值 |
|---|---|
| Release tarball | `dsh-commander-0.2.25-release.tgz` |
| SHA-256 | `6213415a4c4160c0c7a123b57db1a49d091f4619eae7baadff1646a0a805ce98` |
| 大小/文件数 | 2.7MB / 83 files |
| tarball `package.json` | `version=0.2.25`，`scripts.prepare` 已移除，无 `client.cjs` |
| 资产 | tarball + `dsh-commander-shell-darwin-arm64`（SHA `35d1ef9f…`）+ `.sha256` |
| 下载回验 | GitHub 下载件 SHA 与本地 tarball 一致（`6213415a…`） |

## 5. 安装结果

| 项 | 值 |
|---|---|
| 操作 | `plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.2.25/dsh-commander-0.2.25-release.tgz` |
| 结果 | version **0.2.25**，enabled=true，`application: restart-required`（`restartReason: unmanaged-plugin`） |
| 安装路径 | `/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander` |
| Desktop 依赖 | `https://github.com/xx529/dsh-commander/releases/download/v0.2.25/dsh-commander-0.2.25-release.tgz` |
| 旧包备份 | `/tmp/dsh-commander-before-0.2.25-20261203-115042/dsh-commander`（0.2.24；client `3b613dbd…`、window `945cb81f…`、shell `35d1ef9f…`） |
| 安装副本 | `package.json` version=0.2.25、无 `prepare`；三产物 SHA 与仓库/tarball 一致；两个新增 Host 文件存在 |
| 重启 | **未自动重启**；未创建 launchd/定时任务，未执行 `osascript quit/open -a`，未杀 DSH 进程 |

## 6. 生效方式：需手动重启 Desktop

- 本次改动包含 **Host + 新增 `lib/host/*` 文件**，安装是快照式的：**必须重装插件 + 手动重启 Desktop**，只重启不重装不生效。
- Client 按钮（running 卡「补投回报」）需在重装后**硬刷新页面**。
- 安装器已返回 `restart-required`，由用户选择时机手动重启；本 agent 未重启。

## 7. 重启后验证方式

端口以浏览器地址为准。

1. **attach 防呆**：对一个已承载 `running/queued` 任务的会话再 attach，应被拒绝，错误含占用任务 id/状态：
   ```bash
   curl -s -X POST "http://127.0.0.1:<PORT>/commander/tasks/<taskId>/repair-reply" -H 'content-type: application/json' -d '{}'
   ```
   （attach 本身由 `commander_task_dispatch` 触发；期望 `Rejected: invalid_target — session '…' 正在承载任务 <occupantId>（running）…`。同任务续派、占用方 review、new 不受影响。）
2. **两卡共会话**：两任务共用同一会话时，两轮 turn/end 应分别带正确 `taskId` 的 `[session-reply]`，指挥官各自 `commander_task_report` 后两张都能进 review；`metrics.injections` 按两条累计，不互相覆盖。
3. **补投回报**：running 卡 hover 出现「补投回报」；点击后成功提示「已补投完成回报，等待指挥官整理验收」；重复点击提示已投递过（10 分钟幂等）；回合未结束返回 409。
4. 通用健康检查：
   ```bash
   curl -s "http://127.0.0.1:<PORT>/commander/health" | python3 -m json.tool
   ```

## 8. 边界

- 未重启 Desktop；重启后验收由用户执行。
- 未改本修复以外逻辑；无关 WIP 未提交、未打包。
- 备份保留在 `/tmp/dsh-commander-before-0.2.25-20261203-115042/dsh-commander`，如需回退可恢复该目录后手动重启。
