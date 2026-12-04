# dsh-commander v0.2.36 发布与 Desktop 安装记录（2026-12-04）

> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`（发布构建在干净 worktree `/tmp/dshc-release-v0.2.36`，从 `release/0.2.35` / `4bba63b` 切出）。
> 版本：**0.2.36**（patch；待验收泳道未读标识与未读优先排序）。
> 安装结果：Desktop profile 已装 **0.2.36**；`plugin_manager` 返回 `restart-required`（`unmanaged-plugin`）；**未自动重启**。
> 约束遵守：只提交本批 7 个文件，未混入 board-card / 权限预设等其它 WIP；未 force push；未改宿主；未动其它插件。

## 1. 发布内容

- 待验收卡在「本次进入 review 后还没有打开过详情」时显示「未读」角标与淡描边。
- 已读口径：打开详情记 `lastSeenAt`；按 `(taskId, round)` 冻结本次进入 review 的锚点，同一轮内 `updatedAt` 变化不把已读翻回未读。
- 续派后 `round +1` 再次回到待验收时重新判定；打开详情后清除。
- 待验收列未读优先，未读/已读组内仍按创建时间升序；其它列排序不变。
- 纯 Client 改动，无 Host 契约/存储/schema 变更。

## 2. 提交与发布物

| 项 | 值 |
|---|---|
| 发布分支 | `release/0.2.36`（从 `release/0.2.35` / `4bba63b` 切出） |
| 功能提交 | `db185c24881323e776905299a3f433a8a5f62c51`（`feat(board): 待验收未读标识与未读优先排序`） |
| 版本提交 | `facf31ee9808990222be2d775f006fb67cc089a9`（`chore: release v0.2.36`） |
| Tag | annotated `v0.2.36`（tag object `81e450102ecc3d604ba23cd013f5251a9317c4f4`，指向 `facf31e`） |
| 代码 head（master / release） | `facf31ee9808990222be2d775f006fb67cc089a9`（快进推送，未 force push；本报告作为其后的 docs 提交） |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.2.36 |

资产：

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.2.36-release.tgz` | 2,749,471 | `5d8e64d9cb1d409dd4466f2e59568444ce10c8a1fbfbdbd629e013e4f4f8e9f6` |
| `dsh-commander-shell-darwin-arm64` | 5,783,248 | `be95798160a18d79ce47aff999b9b921354de4e46203c9bfcaaabd39f0f23ea4` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | 内容同上 |

Tarball 内校验：

- `package.json` version=`0.2.36`，无 `scripts.prepare`；
- `lib/client.js` SHA-256 = `0b1b31df0e2a9cb1a507c59baa762006acb0684d32767985c02f973c25258390`；
- `lib/window.js` SHA-256 = `819e2909446e2ed9d7301ab6dde4b68f7e45125d4ebf86399f64fc692c206523`；
- `lib/host/index.js` SHA-256 = `c6108825e2c0ecbec7c2f127d12072222d7ede5a1902d4290e237dfd77e37185`（与 0.2.35 一致）；
- native shell = `be957981…f23ea4`。

> 说明：native 源码本轮没有变化（`git diff v0.2.35 -- packages/dsh-commander/native` 为空）；shell 在 `pnpm install` 的 `prepare` 中重新构建，因此二进制 SHA 与 0.2.35 的 `bd06dff2…` 不同，属正常重建差异。

## 3. 门禁（干净 worktree，提交后复跑）

| 项 | 结果 |
|---|---|
| typecheck | PASS |
| 全量单测 | **795 / 795 PASS** |
| build（Host + Client + Window） | PASS |
| build:client | PASS |
| verify-bundle | PASS（`ok:true`，`failed:[]`） |
| 全量 client harness | **PASS**：16 个脚本（smoke 53/53、board-card 13/13、interact 245/245、bubble 6/6、quick 10/10、counts 34/34、**board-panel 53/53**、attention 64/64、approval-reject 5/5、peek-actions 12/12、expired-click 4/4、transcript-scroll 6/6、message-images 15/15、dispatch-timeout 1/1、open-session-main 10/10、window-ball 7/7） |

## 4. Desktop profile 安装前后对照

| 项 | 安装前（0.2.35） | 安装后（0.2.36） |
|---|---|---|
| profile 依赖 URL | v0.2.35 release tgz | **v0.2.36 release tgz** |
| `node_modules/dsh-commander` version | 0.2.35 | **0.2.36** |
| `lib/client.js` SHA | `e5bf52cc…600b0` | **`0b1b31df…58390`** |
| `lib/window.js` SHA | `931f13c6…7b09f` | **`819e2909…65323`** |
| `lib/host/index.js` SHA | `c6108825…37185` | `c6108825…37185`（未变） |
| native shell SHA | `bd06dff2…f06196` | **`be957981…f23ea4`** |
| `pnpm-lock.yaml` | v0.2.35 specifier | **v0.2.36 specifier + integrity** |
| `dsh.profile.bundles` | 含 dsh-commander ×1 | 含 dsh-commander ×1 |

一致性核对：

- profile `pnpm-lock.yaml` 的 `integrity`（sha512）与本机 release tarball 的 sha512 完全一致：`muszuA5cJVuzpl8KETQKnYqTYea+xZ1T0z2UUnyQO5qCSAC0EXAKDO1crfZkRYcDEOS4eCxEJrJZ5vYEsFrqIg==`；
- 安装目录 `lib/client.js`、`lib/window.js`、`lib/host/index.js`、native shell 的 SHA-256 均与发布构建（以及 tarball 内文件）逐项一致；
- `plugin_manager list_plugins` 显示 `include:commander` / `dsh-commander` 为 enabled、fiberPhase `active`。

`plugin_manager install_bundle` 返回：`version=0.2.36`、`application=restart-required`、`restartReason=unmanaged-plugin`。

备份：`/tmp/dsh-commander-before-v0.2.36-20261204-183649/`（0.2.35 包 + profile `package.json` + `pnpm-lock.yaml`）。

## 5. 生效方式（实际核验）

**本轮需要重启 DSH，硬刷新不足以加载新 client bundle。** 依据：

1. `plugin_manager` 明确返回 `restart-required`，原因 `unmanaged-plugin`（dsh-commander 是 profile 依赖、且运行在插件列表之外）；
2. 0.2.35 → 0.2.36 的 Host 代码逐字节相同（`lib/host` 递归 diff 为空），但 DSH 的 Client 模块注册表在 Host 启动/loader 变更时计算每个包的 `client.js` revision，并以 `?rev=<hash>` 的 immutable 资源下发：见 `@deepseek-ai/dsh-client-modules/src/index.ts:1099-1113`（`reconcilePackage` / `readClientBundle`）、`:1250-1292`（`cache-control: …immutable` 与已缓存 response）。运行中的 Host 仍持有 0.2.35 的 client entry 与 revision，浏览器刷新只会继续请求旧 revision；
3. 因此安装后需要**手动重启 DSH**；重启后打开任务看板即可看到待验收未读角标，无需额外清 localStorage。

未执行任何重启；未创建定时任务或替用户安排重启窗口。
