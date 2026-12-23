# dsh-commander v0.4.17 构建、发布与安装核对（2026-12-24）

> 任务：`task_my0c3ty4c28e5c` 第 2 轮（用户确认「安装吧」：推送、打 tag、发版并重装 desktop profile）。
> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`。
> 边界：只发布外壳快捷输入框键盘焦点修复（`9f865a4`）；**未自动重启 DSH**。

## 1. 提交、tag 与远端

| 项 | 值 |
|---|---|
| 修复提交 | `9f865a4c6b001cff8aa4c47081b36c821a46e43a` `fix(shell): 恢复外壳快捷输入框的键盘焦点（task_my0c3ty4c28e5c）` |
| 发版提交 | `3224ae9f71c0225ca359bf28643ee265bcc0251a` `chore: release v0.4.17`（仅 `packages/dsh-commander/package.json` 0.4.16 → 0.4.17） |
| annotated tag | `v0.4.17`（tag object `6cb1ba4d5c350c679c9dde663e15fd2a532729fe` → `3224ae9`） |
| 远端 master（发布时） | `3224ae9f71c0225ca359bf28643ee265bcc0251a`（已先推送 `9f865a4`，随发版提交一起推送到 master） |
| GitHub Release | https://github.com/xx529/dsh-commander/releases/tag/v0.4.17 |
| Release 状态 | `isDraft=false`、`isPrerelease=false`，publishedAt `2026-12-23T17:18:33Z`（= 2026-12-24 01:18:33 +08） |

`git ls-remote origin refs/heads/master 'refs/tags/v0.4.17*'` 已确认 master 与 tag 指向上述提交（`evidence/refs.txt`）。

## 2. 版本与发版门禁

- 版本：`0.4.16` → **`0.4.17`**（patch；仅原生壳二进制变化，Host / Client 未改）。
- 发版提交 `3224ae9` 上检查：
  - `pnpm --filter dsh-commander typecheck`：exit 0
  - `pnpm --filter dsh-commander test`：**1229/1229 pass，0 fail**
  - `pnpm --filter dsh-commander build`：exit 0
  - `pnpm --filter dsh-commander build:native`：exit 0
  - `verify-bundle`：`ok: true`，`sizeBytes=1126046`
- 上一轮修复与根因证据见 `docs/validation/shell-quick-input-key-window-2026-12-24/REPORT.md`。
  （根因：v0.4.12 `8155fe5` 的 NSPanel 重分类丢了 tao 的 `canBecomeKeyWindow=true` 覆写；修复：仅气泡窗使用 `DSHCommanderKeyPanel` 覆写恢复。）

## 3. 产物 SHA-256

仓库构建 = Release tarball 内文件 = desktop 安装副本，逐项一致：

```text
ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05  native/dist/darwin-arm64/dsh-commander-shell（旧 v0.4.16 为 3d1a4aec…）
daf77c3ebad460b2374a37de7c7453954ac4885f78b46c220201b927e8d2d485  lib/client.js（与 v0.4.16 相同）
386fb2b6f84782cf51f626b87e38795abeedd05bcdce196fa9e1659c4e90e97b  lib/window.js（与 v0.4.16 相同）
5827e93ad70345b39ef57f1fd5b1784d8207fd06b7bfeeb7470310981f01050f  lib/host/index.js（与 v0.4.16 相同）
d3802ec51d9a293da3dd26c765176ebe07639bd3007a7e92e799515cec0d133e  lib/host/api/server.js（与 v0.4.16 相同）
```

- 原生壳大小 5,799,808 bytes。

## 4. 发布包与资产

| 项 | 值 |
|---|---|
| Release tarball | `dsh-commander-0.4.17-release.tgz` |
| tarball SHA-256 | `710cdd000fdbb6172a7864db561a105c7e51b91885669a321d4ddd9366aa3655` |
| 大小 / 文件数 | 3,123,936 bytes / 110 files |
| tarball `package.json` | `version=0.4.17`，`scripts.prepare` 已移除，无 `lib/client.cjs` |
| 打包流程 | `npm pack --ignore-scripts` → 解包删除 `scripts.prepare` → 重新 `npm pack --ignore-scripts` → 命名 `dsh-commander-0.4.17-release.tgz` |
| 资产 1 | `dsh-commander-0.4.17-release.tgz`（3,123,936 B，SHA `710cdd00…`） |
| 资产 2 | `dsh-commander-shell-darwin-arm64`（5,799,808 B，SHA `ad975b38…`） |
| 资产 3 | `dsh-commander-shell-darwin-arm64.sha256`（99 B，SHA `4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`，内容为 `ad975b38…  dsh-commander-shell-darwin-arm64`） |
| 下载回验 | `gh release download v0.4.17` 回下载的三个资产 SHA 与本地暂存逐一一致；Release 三个资产齐全、非 draft / 非 prerelease |

证据：`evidence/assets-verify.txt`、`evidence/gh-release-view.json`。

## 5. desktop profile 安装

| 项 | 值 |
|---|---|
| 安装前 | `dsh-commander 0.4.16`；profile specifier 指向 v0.4.16 release tarball；原生壳 `3d1a4aec…` |
| 旧包备份 | `/tmp/dsh-commander-before-0.4.17-20261224-011856/dsh-commander`（0.4.16）；同目录另有 `profile-package.json`、`profile-pnpm-lock.yaml` |
| 操作 | `plugin_manager remove_bundle dsh-commander` → `applied`；再 `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.4.17/dsh-commander-0.4.17-release.tgz` |
| 安装结果 | `version: 0.4.17`、`enabled: true`、`application: restart-required`、`restartReason: unmanaged-plugin`、`packageResult.exitCode=0` |
| 安装后版本 | `/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander/package.json`: `version=0.4.17`，无 `scripts.prepare` |
| profile specifier | `/Users/lzx/.dsh/profiles/desktop/package.json` 的 `dsh-commander` = `https://github.com/xx529/dsh-commander/releases/download/v0.4.17/dsh-commander-0.4.17-release.tgz` |
| pnpm-lock | `dsh-commander` specifier / version / resolution tarball 全部指向 v0.4.17 release tarball（integrity `sha512-TLgZAywL…`） |
| 安装后原生壳 SHA | **`ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`**（与上轮记录的新值一致） |
| 安装后 window/client/host SHA | `386fb2b6…` / `daf77c3e…` / `5827e93a…` / `d3802ec5…`，与构建一致 |
| 重启状态 | **未自动重启 DSH**；未执行 `osascript quit/open -a`，未杀 DSH 进程 |

**进程观察（只读）**：安装完成后原生壳进程已变为 pid `49940`（`Lstart` Dec 24 01:19:24，路径为新安装包
`/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander/native/dist/darwin-arm64/dsh-commander-shell`，
`lsof` txt 指向该文件）；DSH 主进程仍为 pid `86168`（`Lstart` Dec 23 22:22:51），未重启。
这是安装后 supervisor 自行拉起的新壳进程，不是本会话执行了重启。`plugin_manager` 仍返回 `restart-required`，
因此仍请用户手动重启 DSH 完成干净加载与人工验收；**本报告不声称已完成 live 输入框的人工验证**。

证据：`evidence/pre-install.txt`、`evidence/install-verify.txt`、`evidence/plugin-manager-result.txt`、`evidence/pnpm-lock-excerpt.txt`。

## 6. 用户手动重启与验收步骤

1. 手动完全退出并重新打开 DeepSeek Harness（DSH Desktop）——**不要只硬刷新页面**（原生壳是独立二进制）。
2. 确认插件版本显示/安装为 `0.4.17`（也可看 `/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander/package.json`）。
3. 悬停右下角浮球唤出外壳快捷输入条，**点击输入框并键入文字**（可测中文/粘贴），确认能正常出现与退格删除。
4. 按 Enter 或点向上箭头发送；确认发送成功（对话收到消息、输入条收起），无报错。
5. 若仍无法输入：先确认上述版本与 shell SHA；再重启一次 DSH；仍失败请把 DSH 重启后的现象发回。

注：安装后新壳进程已启动，重启前界面可能已经可用；但 `plugin_manager` 标记 `restart-required`，仍建议按要求手动重启后再验收。

## 7. 回退

重新安装 v0.4.16 release tarball（`https://github.com/xx529/dsh-commander/releases/download/v0.4.16/dsh-commander-0.4.16-release.tgz`），
或恢复 `/tmp/dsh-commander-before-0.4.17-20261224-011856/dsh-commander` 到安装路径，并按备份的 `profile-package.json` /
`profile-pnpm-lock.yaml` 恢复 profile 清单，然后手动重启 DSH。
