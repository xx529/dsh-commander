# dsh-commander v0.4.14 构建、发布与安装核对（2026-12-23）

> 任务：`task_mxzr6esed1f01a`（第 4 轮关键词常驻 + 移除显示计数，用户确认发布并安装）。
> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`。
> 边界：本轮只发布第 4 轮筛选栏改动；不改筛选逻辑、排序、任务状态与计数语义；不自动重启 DSH。

## 1. 提交、tag 与远端

| 项 | 值 |
|---|---|
| 第 4 轮功能提交 | `dc30b934e4049ca3d40484b4566a46c424bc21d3` `feat(board): 关键词筛选常驻折叠工具栏，移除显示计数` |
| 第 4 轮文档提交 | `e697db5` `docs(validation): 记录关键词常驻与移除显示计数验证` |
| 发版提交 | `781d1ca5b57f259cb648ee94e5d58284ef96f9ec` `chore: release v0.4.14` |
| tag | `v0.4.14`（annotated 对象 `3004d6e70f6b394ec09d433efc8121fcacad96d5`，指向发版提交） |
| GitHub Release | https://github.com/xx529/dsh-commander/releases/tag/v0.4.14 |
| 远端 master | 已推送到 `781d1ca5b57f259cb648ee94e5d58284ef96f9ec`（发版前已先推 `e697db5`） |
| Release 状态 | `isDraft=false`、`isPrerelease=false` |

## 2. 版本与门禁

- 版本：`0.4.13` → **`0.4.14`**（patch；仅 Client 改动，Host 与原生壳不变）。
- 发版提交上检查：
  - `pnpm --filter dsh-commander typecheck`：PASS
  - `pnpm --filter dsh-commander test`：**1224/1224 pass，0 fail**
  - `pnpm --filter dsh-commander build`：PASS（host/client/window）
  - `pnpm --filter dsh-commander build:native`：PASS（release）
  - `verify-bundle`：`ok:true`，`sizeBytes=1107782`
  - 全量 client harness：除既有基线失败 `interact.mjs` 的 `current-round session row shows workspace and session title`（273/274，与本轮无关）外全部通过；`board-panel` **130/130**（含折叠态关键词输入/唯一输入框/无显示计数断言）

## 3. 产物 SHA-256

仓库构建 = Release tarball 内文件 = 安装副本，逐项一致：

```text
d81abb85635661eec515aaeefbbadd0ae76aea0af5bd7c757e8543935c5aeecc  lib/client.js
905ed8f649ecf2f47e8307e2d08b56225b9938a8d69045ffeaf472089ac0292b  lib/window.js
3d1a4aecdb088cc55b4cd67b1d4be9c8170946dfdfbf03b18f9b3047445105d5  native/dist/darwin-arm64/dsh-commander-shell
5827e93ad70345b39ef57f1fd5b1784d8207fd06b7bfeeb7470310981f01050f  lib/host/index.js
d3802ec51d9a293da3dd26c765176ebe07639bd3007a7e92e799515cec0d133e  lib/host/api/server.js
```

- 安装副本 `lib/client.js` / `lib/window.js` 中可检出 `dshc-board-filter-keyword`、`已启用`、`data-open`、`展开筛选`、`收起筛选`；
- 安装副本中 `board.filter.summary` 与 `dshc-board-filter-count` 均为 0 处，确认「显示 N/N」已从 Client/Window 产物移除；
- Host 文件与原生壳 SHA 与 v0.4.13 相同（本轮未改）。

## 4. 发布包与资产

| 项 | 值 |
|---|---|
| Release tarball | `dsh-commander-0.4.14-release.tgz` |
| SHA-256 | `0fa7647c6c20f325f782d452a09095164def79074b7370d0386971491eca79c8` |
| 大小/文件数 | 3,119,187 bytes / 110 files |
| tarball `package.json` | `version=0.4.14`，`scripts.prepare` 已移除，无 `client.cjs` |
| 资产 | tarball + `dsh-commander-shell-darwin-arm64`（SHA `3d1a4aec…`）+ `dsh-commander-shell-darwin-arm64.sha256` |
| 下载回验 | GitHub 下载件 tarball / shell SHA 与本地逐一一致；3 个资产齐全、非 draft / 非 prerelease |

## 5. desktop profile 安装

| 项 | 值 |
|---|---|
| 安装前 | `dsh-commander 0.4.13`；profile specifier 指向 v0.4.13 tarball |
| 旧包备份 | `/tmp/dsh-commander-before-0.4.14-20261223-155149/dsh-commander`（0.4.13；client `63689611…`、window `62f45159…`、shell `3d1a4aec…`） |
| 操作 | `plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.4.14/dsh-commander-0.4.14-release.tgz` |
| 结果 | version **0.4.14**，enabled=true，`application: restart-required`（`restartReason: unmanaged-plugin`） |
| 安装后 | `/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander`：version=0.4.14，无 `prepare`；三产物 / Host 文件 SHA 与仓库和 tarball 一致 |
| profile specifier | `/Users/lzx/.dsh/profiles/desktop/package.json` 的 `dsh-commander` 指向 v0.4.14 release tarball |
| pnpm-lock | `dsh-commander` specifier 与 version 均指向 `https://github.com/xx529/dsh-commander/releases/download/v0.4.14/dsh-commander-0.4.14-release.tgz` |
| 重启 | **未自动重启**；未创建 launchd/定时任务，未执行 `osascript quit/open -a`，未杀 DSH 进程 |

## 6. 生效方式与重启后验证

`plugin_manager` 返回 **`restart-required`**。请**手动重启 Desktop**，重启后**硬刷新页面**。

重启后验证：

1. 看板筛选区默认折叠：左侧「筛选 ▾」，右侧关键词输入框，旁边为详细/紧凑切换；**没有「显示 N/N」**。
2. 折叠态直接在关键词框输入（如 `待验收`）即可即时筛选；「已启用 1 项」徽标出现；无需展开。
3. 点击「筛选」展开完整面板，再点收起：关键词内容保持、筛选结果保持；全页仍只有一个关键词输入。
4. 折叠态清空筛选恢复全部结果；展开后可继续用优先级/工作区/会话/需求/时间范围。
5. 拉窄窗口：1680/760/420px 折叠态单行、关键词可见；320px 操作组换行但「筛选 ▾ + 关键词」仍可见，无横向溢出。

## 7. 回退

将 `/tmp/dsh-commander-before-0.4.14-20261223-155149/dsh-commander` 恢复到安装路径，并把 profile 依赖与 lock 改回 v0.4.13 tarball 后手动重启。
