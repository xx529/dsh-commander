# dsh-commander v0.4.15 构建、发布与安装核对（2026-12-23）

> 任务：`task_mxzr6esed1f01a`（第 6 轮筛选栏稳定性 + 隐藏列条件；用户确认发布并安装）。
> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`。
> 边界：只发布第 6 轮筛选栏改动；不改筛选逻辑、排序、任务状态与计数语义；不自动重启 DSH。

## 1. 提交、tag 与远端

| 项 | 值 |
|---|---|
| 第 6 轮功能提交 | `05f2f2c2ce2a2baf0e5ff936c99f94346b1491d0` `fix(board): 稳定筛选栏控件宽度并把隐藏列纳入筛选条件` |
| 第 6 轮文档提交 | `85f8907` `docs(validation): 记录筛选栏稳定性与隐藏列条件验证` |
| 发版提交 | `f33ef831c3e38b292d8d8bbdfb18a8af42bcc971` `chore: release v0.4.15` |
| tag | `v0.4.15`（annotated 对象 `111f9b3c317d23135cd2c59e45318bdc03aff342`，指向发版提交） |
| GitHub Release | https://github.com/xx529/dsh-commander/releases/tag/v0.4.15 |
| 远端 master | 已推送到 `f33ef831c3e38b292d8d8bbdfb18a8af42bcc971`（发版前已先推 `85f8907`） |
| Release 状态 | `isDraft=false`、`isPrerelease=false` |

## 2. 版本与门禁

- 版本：`0.4.14` → **`0.4.15`**（patch；仅 Client 改动，Host 与原生壳不变）。
- 发版提交上检查：
  - `pnpm --filter dsh-commander typecheck`：PASS
  - `pnpm --filter dsh-commander test`：**1226/1226 pass，0 fail**
  - `pnpm --filter dsh-commander build`：PASS（host/client/window）
  - `pnpm --filter dsh-commander build:native`：PASS（release）
  - `verify-bundle`：`ok:true`，`sizeBytes=1112061`
  - 全量 client harness：除既有基线失败 `interact.mjs` 的 `current-round session row shows workspace and session title`（273/274，与本轮无关）外全部通过；`board-panel` **139/139**（含布局稳定/隐藏列条件断言）

## 3. 产物 SHA-256

仓库构建 = Release tarball 内文件 = 安装副本，逐项一致：

```text
5b0b95f0645812598980020c06ed74ba42c4ac05f8be26695799194a5092a1af  lib/client.js
0897d55a9f1502d388831cbdbf00a3abd73608ab6f00134f4431e68f1010c2e1  lib/window.js
3d1a4aecdb088cc55b4cd67b1d4be9c8170946dfdfbf03b18f9b3047445105d5  native/dist/darwin-arm64/dsh-commander-shell
5827e93ad70345b39ef57f1fd5b1784d8207fd06b7bfeeb7470310981f01050f  lib/host/index.js
d3802ec51d9a293da3dd26c765176ebe07639bd3007a7e92e799515cec0d133e  lib/host/api/server.js
```

- 安装副本 `lib/client.js` / `lib/window.js` 中可检出 `显示列`、`全部显示`、`dshc-board-filter-column-toggle`、`data-empty`、`dshc-board-filter-active-label`、`已启用`；
- 旧隐藏提示文案（`已隐藏 {n} 列（{names}）· 恢复`）在安装 Client 中为 0 处；`dshc-board-filter-count` 也为 0 处（延续上轮移除显示计数）；
- Host 文件与原生壳 SHA 与 v0.4.14 相同（本轮未改）。

## 4. 发布包与资产

| 项 | 值 |
|---|---|
| Release tarball | `dsh-commander-0.4.15-release.tgz` |
| SHA-256 | `a90c800c9d124029a16494a96b30f7b8a62b599fb3f50a811f713ad50f0e5974` |
| 大小/文件数 | 3,120,260 bytes / 110 files |
| tarball `package.json` | `version=0.4.15`，`scripts.prepare` 已移除，无 `client.cjs` |
| 资产 | tarball + `dsh-commander-shell-darwin-arm64`（SHA `3d1a4aec…`）+ `dsh-commander-shell-darwin-arm64.sha256` |
| 下载回验 | GitHub 下载件 tarball / shell SHA 与本地逐一一致；3 个资产齐全、非 draft / 非 prerelease |

## 5. desktop profile 安装

| 项 | 值 |
|---|---|
| 安装前 | `dsh-commander 0.4.14`；profile specifier 指向 v0.4.14 tarball |
| 旧包备份 | `/tmp/dsh-commander-before-0.4.15-20261223-170352/dsh-commander`（0.4.14；client `d81abb85…`、window `905ed8f6…`、shell `3d1a4aec…`） |
| 操作 | `plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.4.15/dsh-commander-0.4.15-release.tgz` |
| 结果 | version **0.4.15**，enabled=true，`application: restart-required`（`restartReason: unmanaged-plugin`） |
| 安装后 | `/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander`：version=0.4.15，无 `prepare`；三产物 / Host 文件 SHA 与仓库和 tarball 一致 |
| profile specifier | `/Users/lzx/.dsh/profiles/desktop/package.json` 的 `dsh-commander` 指向 v0.4.15 release tarball |
| pnpm-lock | `dsh-commander` specifier 与 version 均指向 `https://github.com/xx529/dsh-commander/releases/download/v0.4.15/dsh-commander-0.4.15-release.tgz` |
| 重启 | **未自动重启**；未创建 launchd/定时任务，未执行 `osascript quit/open -a`，未杀 DSH 进程 |

## 6. 生效方式与重启后验证

`plugin_manager` 返回 **`restart-required`**。请**手动重启 Desktop**，重启后**硬刷新页面**。

重启后验证：

1. 看板筛选区默认折叠：左侧「筛选 ▾」+ 关键词输入框 + 清空筛选（无筛选时禁用/保留占位）+ 详细/紧凑；一行高度约 41px。
2. 在关键词框输入（如 `优化`）：出现「已启用 N 项」徽标，但筛选栏高度、关键词框宽度与空关键词时一致，操作组不换行。
3. 点击「筛选」展开：顶部仍是单行（筛选按钮/关键词/清空/密度同高）；下方是优先级/工作区/会话/需求/时间等字段 + 「显示列」5 个 checkbox。
4. 取消勾选某列 → 该列隐藏，隐藏列作为 1 项计入「已启用 N 项」；「全部显示」或重新勾选可恢复。
5. 拉窄窗口：760/420px 折叠态仍一行、无横向溢出；320px 操作组换行但关键词仍在首行可用。

## 7. 回退

将 `/tmp/dsh-commander-before-0.4.15-20261223-170352/dsh-commander` 恢复到安装路径，并把 profile 依赖与 lock 改回 v0.4.14 tarball 后手动重启。
