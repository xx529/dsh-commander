# dsh-commander v0.4.16 构建、发布与安装核对（2026-12-23）

> 任务：`task_mxzx2fbw860560` 第 2 轮（用户确认推送、打 tag、发版并安装）。
> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`。
> 边界：只发布会话预览慢加载修复（44ceba8）；不发版其它改动；**不自动重启 DSH**。

## 1. 提交、tag 与远端

| 项 | 值 |
|---|---|
| 功能提交 | `44ceba8f4ca24bde1959defb998881c019cc21e2` `fix(board): 会话预览首屏迟到时先显示最近消息并支持超时重试` |
| 发版提交 | `ea83740eb7bbd89109ebab76085c5a7be8b37272` `chore: release v0.4.16`（仅 package.json 0.4.15 → 0.4.16） |
| annotated tag | `v0.4.16`（tag object `ccde4cc9127b9d6b0020710a02e38d0a10ef23ab` → `ea83740`） |
| 远端 master | `ea83740eb7bbd89109ebab76085c5a7be8b37272`（已先推 `44ceba8`，再推发版提交） |
| GitHub Release | https://github.com/xx529/dsh-commander/releases/tag/v0.4.16 |
| Release 状态 | `isDraft=false`、`isPrerelease=false`，publishedAt `2026-12-23T10:17:24Z` |

## 2. 版本与发版门禁

- 版本：`0.4.15` → **`0.4.16`**（patch；仅 Client 预览改动，Host / 原生壳未改）。
- 发版提交上检查：
  - `pnpm --filter dsh-commander typecheck`：PASS
  - `pnpm --filter dsh-commander test`：**1229/1229 pass，0 fail**
  - `pnpm --filter dsh-commander build`：PASS（host/client/window）
  - `pnpm --filter dsh-commander build:native`：PASS（release）
  - `verify-bundle`：`ok: true`，`sizeBytes=1126046`
  - `interact.mjs`：**277/277**；`smoke.mjs`：**58/58**
- 上一轮会话预览修复/复现证据见 `docs/validation/session-preview-slow-2026-12-23/REPORT.md`。

## 3. 产物 SHA-256

仓库构建 = Release tarball 内文件 = desktop 安装副本，逐项一致：

```text
daf77c3ebad460b2374a37de7c7453954ac4885f78b46c220201b927e8d2d485  lib/client.js      (1,126,046 B; 0.4.15 为 5b0b95f0…)
386fb2b6f84782cf51f626b87e38795abeedd05bcdce196fa9e1659c4e90e97b  lib/window.js      (1,069,850 B; 0.4.15 为 0897d55a…)
3d1a4aecdb088cc55b4cd67b1d4be9c8170946dfdfbf03b18f9b3047445105d5  native/dist/darwin-arm64/dsh-commander-shell (与 0.4.15 相同)
5827e93ad70345b39ef57f1fd5b1784d8207fd06b7bfeeb7470310981f01050f  lib/host/index.js  (与 0.4.15 相同)
d3802ec51d9a293da3dd26c765176ebe07639bd3007a7e92e799515cec0d133e  lib/host/api/server.js (与 0.4.15 相同)
```

- 安装副本与 tarball / 仓库的 `lib/client.js`、`lib/window.js`、shell 及 Host 文件 SHA 全部一致；
- 安装副本 `lib/client.js` 可检出 `dshc-preview-fallback`（29 处）、`board.preview.fallbackTitle`（3）、`/commander/session-transcript`（2）、`board.preview.timeout`（3）、`board.preview.retry`（4）、`preview-retry`（1）；`lib/window.js` 同样含预览 fallback/timeout 文案（16/2/1/2/2）。

## 4. 发布包与资产

| 项 | 值 |
|---|---|
| Release tarball | `dsh-commander-0.4.16-release.tgz` |
| SHA-256 | `a513cf8e686401b1db7ae7f68b215957c56bef5788d60d20cfa93203ab5824c0` |
| 大小/文件数 | 3,123,632 bytes / 110 files |
| tarball `package.json` | `version=0.4.16`，`scripts.prepare` 已移除，无 `lib/client.cjs` |
| 资产 | tarball + `dsh-commander-shell-darwin-arm64`（SHA `3d1a4aec…`，5,799,744 B）+ `dsh-commander-shell-darwin-arm64.sha256`（99 B，内容 `3d1a4aec…  dsh-commander-shell-darwin-arm64`，自身 SHA `39c40ed4…`） |
| 下载回验 | GitHub 下载件 tarball / shell / sha256 文件 SHA 与本地逐一一致；3 个资产齐全 |

## 5. desktop profile 安装

| 项 | 值 |
|---|---|
| 安装前 | `dsh-commander 0.4.15`；profile specifier 指向 v0.4.15 release tarball；client `5b0b95f0…`、window `0897d55a…`、shell `3d1a4aec…` |
| 旧包备份 | `/tmp/dsh-commander-before-0.4.16-20261223-181806/dsh-commander`（0.4.15；同目录另有安装前 `package.json` 与 `pnpm-lock.yaml`） |
| 操作 | `plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.4.16/dsh-commander-0.4.16-release.tgz` |
| 安装结果 | `version: 0.4.16`，`enabled: true`，`application: restart-required`，`restartReason: unmanaged-plugin` |
| 安装后版本 | `/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander/package.json`: `version=0.4.16`，无 `scripts.prepare` |
| profile specifier | `/Users/lzx/.dsh/profiles/desktop/package.json` 的 `dsh-commander` = `https://github.com/xx529/dsh-commander/releases/download/v0.4.16/dsh-commander-0.4.16-release.tgz` |
| pnpm-lock | specifier / version / resolution tarball 全部指向 v0.4.16 release tarball（integrity `sha512-rwDwobJ…`），无 v0.4.15 tarball 残留 |
| 重启 | **未自动重启**；未创建 launchd/定时任务，未执行 `osascript quit/open -a`，未杀 DSH 进程 |

## 6. 生效方式与重启后验证

`plugin_manager` 返回 **`restart-required`**（`restartReason: unmanaged-plugin`）。请**手动重启 Desktop**，重启后**硬刷新页面**。

重启后验证：

1. 打开任务看板，点一个**正在运行**的任务卡的「预览会话」：应在约 0.6 s 后先看到「最近消息 / 完整会话视图仍在加载」的最近 user/assistant 消息，而不是大块空白 + 只有「深度求索中」。
2. 等官方首屏返回（正常应很快）：完整 ChatView 会接管，fallback 消失，消息气泡、工具调用卡、折叠态、图片/文件卡与正常会话一致。
3. 若首屏超过约 0.8 s：出现「会话历史加载较慢，可重试或直接打开会话」提示；超过 15 s 显示超时提示；底部「重试」会释放旧引用重新加载。
4. 点「打开会话」才真正跳转到实际会话；Esc / 点遮罩 / 右上角关闭不改变任务卡状态与看板滚动位置。
5. 可加验证：在任务卡预览加载阶段观察 `/commander/session-transcript?sessionId=…&limit=40` 请求（fallback 数据源）与官方 ChatView 接管；如首屏异常可在控制台看 `session.follow` 相关错误，弹层不再停留在空白 loading。

## 7. 回退

将 `/tmp/dsh-commander-before-0.4.16-20261223-181806/dsh-commander` 恢复到安装路径，并把备份的 `package.json` / `pnpm-lock.yaml` 覆盖回 `~/.dsh/profiles/desktop/`（或重新安装 v0.4.15 release tarball）后手动重启。
