# dsh-commander v0.4.13 构建、发布与安装核对（2026-12-23）

> 任务：`task_mxzr6esed1f01a`（看板筛选区响应式排版 + 默认折叠；用户确认发布并安装）。
> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`。
> 边界：本轮只发布前两轮筛选区改动；不改筛选逻辑、排序、任务状态与计数语义；不自动重启 DSH。

## 1. 提交、tag 与远端

| 项 | 值 |
|---|---|
| 第 1 轮功能提交 | `93717c4` `fix(board): 看板筛选区改为响应式头部与等宽字段网格` |
| 第 1 轮文档提交 | `9967b2d` `docs(validation): 记录看板筛选区响应式排版验证` |
| 第 2 轮功能提交 | `55c1995` `feat(board): 筛选区支持默认折叠与展开，保留筛选状态` |
| 第 2 轮文档提交 | `bb11c22` `docs(validation): 记录筛选区折叠/展开验证` |
| 发版提交 | `8b94f1a0bcc98f6b64e828665887ecbfaa3c6809` `chore: release v0.4.13` |
| tag | `v0.4.13`（annotated 对象 `5c95433ad0353254495665a3df94449ccba17684`，指向发版提交） |
| GitHub Release | https://github.com/xx529/dsh-commander/releases/tag/v0.4.13 |
| 远端 master | 已推送到 `8b94f1a0bcc98f6b64e828665887ecbfaa3c6809` |
| Release 状态 | `isDraft=false`、`isPrerelease=false` |

## 2. 版本与门禁

- 版本：`0.4.12` → **`0.4.13`**（patch；仅 Client/Window 改动；Host 与原生壳代码不变）。
- 发版提交上检查：
  - `pnpm --filter dsh-commander typecheck`：PASS
  - `pnpm --filter dsh-commander test`：**1224/1224 pass，0 fail**
  - `pnpm --filter dsh-commander build`：PASS（host/client/window）
  - `pnpm --filter dsh-commander build:native`：PASS（release）
  - `verify-bundle`：`ok:true`，`sizeBytes=1108234`（loader/init/exports/inject 全绿）
  - 全量 client harness：除既有基线失败 `interact.mjs` 的 `current-round session row shows workspace and session title`（273/274，历史多轮已确认与本轮无关）外全部通过；`board-panel` **124/124**（含折叠/展开/状态保留断言）

## 3. 产物 SHA-256

仓库构建 = Release tarball 内文件 = 安装副本，逐项一致：

```text
63689611f5e57da9dab67233502fe647e3c0b5822a678b25bda36bff292cc436  lib/client.js
62f45159340aedd408963e110f0f501535461b2ee1acc4694549b0020c2c4fbc  lib/window.js
3d1a4aecdb088cc55b4cd67b1d4be9c8170946dfdfbf03b18f9b3047445105d5  native/dist/darwin-arm64/dsh-commander-shell
5827e93ad70345b39ef57f1fd5b1784d8207fd06b7bfeeb7470310981f01050f  lib/host/index.js
d3802ec51d9a293da3dd26c765176ebe07639bd3007a7e92e799515cec0d133e  lib/host/api/server.js
```

- Client/Window 产物已包含本轮改动：安装副本 `lib/client.js` 与 `lib/window.js` 中可检出 `已启用`、`展开筛选`、`收起筛选`、`data-open`、`board-filters` 等标记。
- `lib/host/index.js`、`lib/host/api/server.js`、原生壳 SHA 与 v0.4.12 相同（本轮未改 Host/原生壳）。

## 4. 发布包与资产

| 项 | 值 |
|---|---|
| Release tarball | `dsh-commander-0.4.13-release.tgz` |
| SHA-256 | `e4bbaf0df4396964948431146612db082792ec86edd21f82c65d657ec8bdddc6` |
| 大小/文件数 | 3,119,258 bytes / 110 files |
| tarball `package.json` | `version=0.4.13`，`scripts.prepare` 已移除，无 `client.cjs` |
| 资产 | tarball + `dsh-commander-shell-darwin-arm64`（SHA `3d1a4aec…`）+ `dsh-commander-shell-darwin-arm64.sha256` |
| 下载回验 | GitHub 下载件 tarball / shell SHA 与本地逐一一致；资产 3 项齐全 |

## 5. desktop profile 安装

| 项 | 值 |
|---|---|
| 安装前 | `dsh-commander 0.4.12`；profile specifier / `pnpm-lock.yaml` 指向 v0.4.12 tarball |
| 旧包备份 | `/tmp/dsh-commander-before-0.4.13-20261223-152628/dsh-commander`（0.4.12；client `892efbd5…`、window `523a1288…`、shell `3d1a4aec…`） |
| 操作 | `plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.4.13/dsh-commander-0.4.13-release.tgz` |
| 结果 | version **0.4.13**，enabled=true，`application: restart-required`（`restartReason: unmanaged-plugin`） |
| 安装后 | `/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander`：version=0.4.13，无 `prepare`；三产物 / Host 文件 SHA 与仓库和 tarball 一致 |
| profile specifier | `/Users/lzx/.dsh/profiles/desktop/package.json` 的 `dsh-commander` 指向 v0.4.13 release tarball |
| pnpm-lock | `dsh-commander` 的 specifier 与 version 均指向 `https://github.com/xx529/dsh-commander/releases/download/v0.4.13/dsh-commander-0.4.13-release.tgz` |
| 重启 | **未自动重启**；未创建 launchd/定时任务，未执行 `osascript quit/open -a`，未杀 DSH 进程 |

## 6. 生效方式与重启后验证

`plugin_manager` 返回 **`restart-required`**。请**手动重启 Desktop**，重启后**硬刷新页面**。

重启后验证：

1. 打开任务看板，筛选区应**默认折叠**为一行：「筛选 ▾」、清空（有筛选时）、详细/紧凑、`显示 N/N`。
2. 点击「筛选」展开完整面板；再点击收起；展开后关键词/优先级/工作区/会话/需求/时间范围/自定义日期均可操作。
3. 设置一个筛选（如优先级「高」）后收起：卡片结果仍被筛选，折叠入口显示「已启用 1 项」，折叠态可直接清空。
4. 把窗口/侧栏拉窄：展开态字段网格按宽度 6→4→2→1 列等宽排列；折叠态在 420px 仍是一行、无横向溢出。

## 7. 回退

将 `/tmp/dsh-commander-before-0.4.13-20261223-152628/dsh-commander` 恢复到安装路径，并把 profile 依赖与 lock 改回 v0.4.12 tarball 后手动重启。
