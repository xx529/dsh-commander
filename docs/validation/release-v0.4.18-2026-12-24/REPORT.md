# dsh-commander v0.4.18 构建、发布与安装核对（2026-12-24）

> 任务：`task_my1kwpak58cfd5`（`task_my1dgdg20bc47a` 第 2 轮恢复重建）。用户原话：「提交打 tag 并安装到当前desktop profile 吧」。
> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`。基线 `df1bba8`（v0.4.17）。
> 边界：只含工作区摘要 snapshot rev 修复（`206b796` + 验证文档 `9c1a7e0`）+ `CHANGELOG.md` / 版本号提交 `6c4ad80`；**未自动重启 DSH**。

## 1. 提交、tag 与远端

| 项 | 值 |
|---|---|
| 根因修复提交 | `206b796037379216929d8c52b8c9e8399babe2e8` `fix(snapshot): 快照广播 rev 对齐 hub，修复工作区摘要更新后设置页不显示（task_my1dgdg20bc47a）` |
| 验证报告提交 | `9c1a7e0747af152491db996a38541e4fc9880de2` `docs(validation): 补记修复提交 206b796 到工作区摘要延迟报告` |
| 发版提交 | `6c4ad800e8f94debce1d29cdc45753eea8b89a54` `chore: release v0.4.18`（`packages/dsh-commander/package.json` 0.4.17 → 0.4.18；`CHANGELOG.md` 新增 0.4.18 条目） |
| annotated tag | `v0.4.18`，tag object `0180620b98743000d27916030b5a023066d402c6` → `6c4ad800e8f94debce1d29cdc45753eea8b89a54` |
| 远端 master（发布时） | `6c4ad800e8f94debce1d29cdc45753eea8b89a54` |
| GitHub Release | https://github.com/xx529/dsh-commander/releases/tag/v0.4.18 |
| Release 状态 | `isDraft=false`、`isPrerelease=false`；created `2026-12-24T11:09:48Z` / published `2026-12-24T11:11:32Z`（= 19:09 / 19:11 +08） |

`git ls-remote origin refs/heads/master 'refs/tags/v0.4.18*'` 确认 master 与 tag 指向上述提交（`evidence/refs.txt`；首次 ls-remote 遇 GitHub HTTP/2 framing error，重试成功）。

## 2. 版本与发布门禁（在发版提交 `6c4ad80` 上）

- 版本：`0.4.17` → **`0.4.18`**（patch；Host + Client 都改，无 native 源码改动）。
- `pnpm --filter dsh-commander typecheck`：exit 0（`evidence/typecheck.log`）
- `pnpm --filter dsh-commander test`：**1231/1231 pass，0 fail**（`evidence/test.log`）
- `pnpm --filter dsh-commander build`：exit 0（`evidence/build.log`）
- `pnpm --filter dsh-commander build:native`：exit 0；native 产物与 v0.4.17 相同 `ad975b38…`（`evidence/build-native.log`）
- `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander`：PASS（`evidence/verify-bundle.json`，sizeBytes 1126104）
- 上一轮验证（测试/复现/harness）见 `docs/validation/workspace-summary-latency-2026-12-24/REPORT.md`；本轮未改源码，只加 CHANGELOG 与版本号。

## 3. 产物 SHA-256（仓库构建 = tarball 内 = desktop 安装副本，逐项一致）

```text
ec34333c92a5b1228d6436ad5135cb98d1d65b7aa0237284f09ab42c5287e4ea  lib/client.js
c00176dcf4c1567979baa225839dcf9f933aa42ea34dcb5f0e236f486e0af1a7  lib/window.js
365384ebb99b5b9e80763b18e3b802e6c590eb5ea90f3465e2007f65cece225b  lib/host/index.js
056c5eb0620be9460448c3c73793f0cca595a174b8a7c641f08ee4162d69fb23  lib/host/api/routes/handlers.js
131302ef5f514d8a7a1f05f3b1ded2ba46efab090088305c83027ad5d665c48d  lib/host/api/server.js
ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05  native/dist/darwin-arm64/dsh-commander-shell
```

前三项（client/window/host index）与 host API 两文件相对 v0.4.17 有变：client 新增设置页挂载 `store.refresh()`，host 引入 `snapshotAtHubRev` / `broadcastSnapshot`；window 随构建更新。native 未变。记录：`evidence/built-sha256.txt`。

## 4. 发布包与 Release 资产

| 项 | 值 |
|---|---|
| 流程 | `npm pack --ignore-scripts`（raw）→ 解包删 `scripts.prepare` → 重新 `npm pack --ignore-scripts` → 命名 `dsh-commander-0.4.18-release.tgz` |
| Release tarball | `dsh-commander-0.4.18-release.tgz`，**3,124,856 bytes / 110 files**，SHA-256 **`6e1bd0bcb39aabde89ff1fd79883738ba7b94cbec7a497bd56a55ff5a16163f4`** |
| raw tarball（未上传） | `dsh-commander-0.4.18-raw.tgz` 3,124,879 B，SHA-256 `ec71294bd3f355d6cf8e4a299f45f5d668ca11ef6715200ebd0c2502e7a5c66a`；与 release 清单一致（110 files，无差异），仅 `package.json` 去掉 prepare 后变小 |
| tarball 内 `package.json` | `version=0.4.18`，`scripts.prepare` 已移除，无 `lib/client.cjs` |
| 资产 1 | `dsh-commander-0.4.18-release.tgz`（3,124,856 B，digest `sha256:6e1bd0bc…`） |
| 资产 2 | `dsh-commander-shell-darwin-arm64`（5,799,808 B，digest `sha256:ad975b38…`） |
| 资产 3 | `dsh-commander-shell-darwin-arm64.sha256`（99 B，digest `sha256:4b5dd9213d80729df51fe321df5f6cbbf5aff47e4509e6eda0644a698508fdfe`；内容 `ad975b38…  dsh-commander-shell-darwin-arm64`） |
| 回下载核对 | `gh release download v0.4.18 --dir /tmp/dshc-release-v0.4.18-download` 三个文件 SHA 与本地暂存逐一一致；见 `evidence/assets-verify.txt` |

`gh release view v0.4.18 --json …`：三个资产齐全、state=uploaded，非 draft、非 prerelease（`evidence/gh-release-view.json`）。

## 5. desktop profile 安装

| 项 | 值 |
|---|---|
| 安装前 | `dsh-commander 0.4.17`；profile specifier 指向 v0.4.17 tarball；native `ad975b38…`，client `daf77c3e…` / window `386fb2b6…` / host index `5827e93a…` / handlers `670a7048…` / server `d3802ec5…` |
| 旧包备份 | `/tmp/dsh-commander-before-0.4.18-20261224-211814/`（`dsh-commander/` 0.4.17 全包 + `profile-package.json` + `profile-pnpm-lock.yaml`） |
| 操作 | `plugin_manager remove_bundle target=dsh-commander` → `application: applied`，`packageResult.exitCode 0`；再 `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.4.18/dsh-commander-0.4.18-release.tgz` |
| 安装结果 | `stage: enable`、`enabled: true`、`changed: true`、`version: 0.4.18`、`application: restart-required`、`restartReason: unmanaged-plugin`、`packageResult.exitCode 0`、warnings `[]` |
| 安装后 package.json | `dsh-commander 0.4.18`，无 `scripts.prepare` |
| profile specifier | `/Users/lzx/.dsh/profiles/desktop/package.json` 的 `dsh-commander` = `https://github.com/xx529/dsh-commander/releases/download/v0.4.18/dsh-commander-0.4.18-release.tgz` |
| pnpm-lock | `specifier` / `version` 均为 v0.4.18 tarball（lock 行 57-58、1050-1052）；`resolution.integrity` = `sha512-KoU5oW0cY1Nj0EPdnCYLXPR2CtL/KrhN+S3aURmroizdr5p02ri0SS1pJvjR3sspDWjEvdnislvQkl+9hlkWZA==`，与回下载 tarball 实算的 sha512 一致；旧 v0.4.17 引用已无残留 |
| 安装后 SHA | 6 项与 §3 完全一致（client `ec34333c…`、window `c00176dc…`、host index `365384eb…`、handlers `056c5eb0…`、server `131302ef…`、native `ad975b38…`）；安装副本的 handlers.js/server.js 含 `snapshotAtHubRev`；client.js 含 `store.refresh` |
| 重启状态 | **未自动重启 DSH**；未执行 `osascript quit/open -a`、未杀 DSH 进程、未排定时任务 |

证据：`evidence/pre-install.txt`、`evidence/plugin-manager-result.txt`、`evidence/install-verify.txt`、`evidence/pnpm-lock-excerpt.txt`。

**进程观察（只读）**：DSH 主进程仍为 pid 59449（启动 `Thu Dec 24 09:26:01 2026`，与安装前相同，未重启）；安装后壳进程变为 pid 94777（启动 `21:20:57`，路径为新安装包 `.../dsh-commander/native/dist/darwin-arm64/dsh-commander-shell`）。这是 supervisor 自动拉起的新壳进程，不是本会话执行了重启；`plugin_manager` 仍返回 `restart-required`，因此不声称修复已在 live 生效。

## 6. 用户手动重启与验证步骤（必须完全退出并重新打开 DSH）

**硬刷新页面不够**：本次 Host（`lib/host/**`）与 Client（`lib/client.js`）都变，安装是快照式；Host 代码要等 DSH 主进程重新加载，Client 要重新加载 bundle。

1. 手动**完全退出** DeepSeek Harness（DSH Desktop，⌘Q / 菜单退出，不是只关窗口），再重新打开。
2. 确认版本：`/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander/package.json` 的 `version` 仍为 `0.4.18`；重启后再硬刷新一次页面（⌘R 让新 client bundle 生效）。
3. 打开「更多 → 设置 → 指挥官 → 工作区」，展开 `companion-life-ui` 摘要：应显示 485 字「Companion Life（companion-life-ui）：面向机器人的生命与交互闭环工程…」而不是「未填写摘要 0/500」。
4. 复现原故障场景并验证：在指挥官会话里调用 `commander_workspace_update` 改写某工作区摘要（可先写一个测试值，再写回原值）——**不刷新页面**，若另一任务/回合正有 `task.updated` 广播（可以在另一个会话里跑任务），设置页仍应很快显示新摘要；随后**关闭再打开**「更多 → 设置 → 指挥官」，摘要应直接可见（设置页挂载会 `store.refresh()`）。
5. （可选）看 SSE 帧：快照广播帧 `data.rev` 等于该帧 `id - 1`（attach 首帧 `data.rev == id`），证明 rev 已对齐。
6. 若仍显示旧值：先确认版本是 0.4.18 且已完全重启；仍不对请把现象发回。

## 7. 未验证项 / 风险

- **未做 live 重启后的人工验证**：安装返回 `restart-required`，本会话按约定没有重启 DSH；上述 §6 是待用户手动执行的验收步骤，本轮**没有**声称修复在 live 生效。
- 本轮未在 live 走查「摘要写入后设置页即时刷新」；隔离证明见上一轮 `docs/validation/workspace-summary-latency-2026-12-24/REPORT.md`。
- 发布前 `ls-remote` 首次遭遇 HTTP/2 framing 网络错误，重试后成功；`gh release view --json` 首次也网络空输出，之后成功——不影响最终核对结果。
- 风险（修复本身的已知取舍，详见上一轮报告 §9）：rev 不一致时 `snapshotAtHubRev` 最多重读 5 次 `snapshotOf`，高频广播可能拖慢一次广播；5 次仍不一致时按当前 hub.rev 对齐整帧（换取不丢帧）；设置页挂载会多一次 `GET /commander/state`；`workspacesDirty`（未保存编辑时忽略外部 snapshot 更新）是既有设计限制，不在本次修复范围。
- 回退：重新安装 v0.4.17 tarball（`.../v0.4.17/dsh-commander-0.4.17-release.tgz`）或恢复 `/tmp/dsh-commander-before-0.4.18-20261224-211814/` 的 `dsh-commander`、`profile-package.json`、`profile-pnpm-lock.yaml`，再手动重启 DSH。
