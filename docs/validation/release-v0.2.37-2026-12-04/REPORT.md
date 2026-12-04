# dsh-commander v0.2.37 发布与 Desktop 安装记录（2026-12-04）

> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`（从 `release/0.2.36` / `e33a85c` 切出 `release/0.2.37`）。
> 版本：**0.2.37**（patch；待验收卡「未读」角标与标题首行垂直居中对齐）。
> 安装结果：本任务发布 **0.2.37** 并完成 Desktop 安装（`plugin_manager` 返回 `restart-required`，`unmanaged-plugin`，未自动重启）；随后并发的 **v0.2.38** 在其之上发布并安装，profile 当前为 **0.2.38**（包含本修复，见 §6）。
> 约束遵守：只提交 2 个源码/测试文件 + 版本号 + 本报告；未改未读判定与交互；未触碰宿主；未 force push。

## 1. 发布内容

- 问题：待验收卡右上角的「未读」角标与标题首行不居中（旧实现 `margin-top: 2px` 估算）。
- 修复：`--dshc-board-title-line: 17.5px`（12.5px × 1.4）由标题与徽标容器共用；
  `.dshc-board-card-flags` 高度 = 标题首行行高，badge 在容器内 `align-items: center`，删除 `margin-top`。
- 标题单行/两行时角标都钉在卡片右上角首行；头部仍 `align-items: flex-start`，卡片 padding `10px 12px` 不变。
- 纯 Client 样式改动：未读判定（`isReviewTaskUnread`）、已读口径、未读优先排序、点击/抽屉交互均未改动。

实测（Playwright，`260px` 卡片宽，真实 `STYLES` 注入）：

| 版本 | 标题 | badge 中心 − 首行中心 | flags 右边界距卡片右边界 |
|---|---|---|---|
| 旧（`margin-top:2px`） | 单行 | **+1.75px** | 13px（12 内容 padding + 1 border） |
| 旧 | 两行 | **+1.75px** | 13px |
| 新 | 单行 | **0.00px** | 13px |
| 新 | 两行 | **0.00px** | 13px |

## 2. 提交与发布物

| 项 | 值 |
|---|---|
| 发布分支 | `release/0.2.37`（从 `release/0.2.36` / `e33a85c` 切出） |
| 功能提交 | `92aba03`（`fix(board): 未读角标与标题首行垂直居中`） |
| 版本提交 | `0051603`（`chore: release v0.2.37`） |
| Tag | annotated `v0.2.37`（tag object `1cd63c5256e1a9d5d654f91c5b9f383a3feee413`，指向 `0051603`） |
| 代码 head（发布时 master / release） | `00516037da2ddf0b1c44a59b97ac2393838ac7e4`（快进推送，未 force push；随后 v0.2.38 在其上继续，见 §6） |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.2.37 |

资产：

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.2.37-release.tgz` | 2,849,435 | `3e29093e9ac39cce5309bf38afd3c26d29cd2477296821aa8ec7cce240550e86` |
| `dsh-commander-shell-darwin-arm64` | 5,799,664 | `1c5c6e67e7ae715537d386ae223568c8b4331c174a581144f17931aa5e52f4c2` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | 内容同上 |

Tarball 内校验（解包后与仓库构建逐项一致）：

- `package.json` version=`0.2.37`，无 `scripts.prepare`；
- `lib/client.js` = `d3412882473bb40f0d25a7d78c5e0ddab644d4531f12640ebcfb83dd5a8c811b`；
- `lib/window.js` = `fa0cd688d79d2b222717d13d146abedea5b0ec7ab0c09b11fb92d7a04d09a9f7`；
- `lib/host/index.js` = `c6108825e2c0ecbec7c2f127d12072222d7ede5a1902d4290e237dfd77e37185`（与 0.2.36 一致）；
- native shell = `1c5c6e67…f4c2`；
- 文件清单与 0.2.36 release tarball 完全一致（除目录项打包格式差异外，86 个文件逐一相同）；
  与 0.2.36 相比仅 `lib/client.js`、`lib/window.js`、native shell、`package.json` 不同，Host 产物逐字节相同。

## 3. 门禁（版本提交 `0051603` 上复跑）

| 项 | 结果 |
|---|---|
| typecheck | PASS |
| 全量单测 | **796 / 796 PASS** |
| build（Host + Client + Window） | PASS |
| build:native | PASS（cargo release + ad-hoc 重签） |
| verify-bundle | PASS（`ok:true`，`failed:[]`，`sizeBytes:600164`） |
| 定向样式测试 | `board-styles.test.ts` **17 / 17 PASS** |
| 全量 client harness | **PASS**：16 个脚本（smoke 53/53、board-card 13/13、interact 245/245、bubble 6/6、quick 10/10、counts 34/34、board-panel 53/53、attention 64/64、approval-reject 5/5、peek-actions 12/12、expired-click 4/4、transcript-scroll 6/6、message-images 15/15、dispatch-timeout 1/1、open-session-main 10/10、window-ball 7/7） |

## 4. Desktop profile 安装前后对照

| 项 | 安装前（0.2.36） | 安装后（0.2.37） |
|---|---|---|
| profile 依赖 URL | v0.2.36 release tgz | **v0.2.37 release tgz** |
| `node_modules/dsh-commander` version | 0.2.36 | **0.2.37** |
| `lib/client.js` SHA | `0b1b31df…58390` | **`d3412882…c811b`** |
| `lib/window.js` SHA | `819e2909…65323` | **`fa0cd688…a9f7`** |
| `lib/host/index.js` SHA | `c6108825…37185` | `c6108825…37185`（未变） |
| native shell SHA | `be957981…f23ea4` | **`1c5c6e67…f4c2`** |
| `pnpm-lock.yaml` | v0.2.36 specifier | **v0.2.37 specifier + integrity** |
| `dsh.profile.bundles` | 含 dsh-commander ×1 | 含 dsh-commander ×1 |

一致性核对：

- profile `pnpm-lock.yaml` 的 `integrity`（sha512）与 release tarball 实测 sha512 完全一致：
  `8xfgAGEjCT4w2RSyq9h0+AvbMnDkTHzJRPQYRIo7plADlw9edmOs28BqKBaNyMnbJVRS2MRK5jt9oHfeMX5brw==`；
- 安装目录 `lib/client.js`、`lib/window.js`、`lib/host/index.js`、native shell 的 SHA-256 与发布构建 / tarball 内文件逐项一致；
- 安装包 `package.json` 无 `scripts.prepare`，安装过程不会重新构建。

`plugin_manager install_bundle` 返回：`version=0.2.37`、`application=restart-required`、`restartReason=unmanaged-plugin`。

备份：`/tmp/dsh-commander-before-v0.2.37-20261204-221726/`（0.2.36 包 + profile `package.json` + `pnpm-lock.yaml`）。

> 上述 “安装后 0.2.37” 是本次安装完成时的快照；随后并发的 v0.2.38 安装覆盖了 profile，最终状态见 §6。

## 5. 生效方式

**本轮需要手动重启 DSH，硬刷新不足以加载新 client bundle。** 依据与 v0.2.36 相同：DSH 的 Client 模块注册表在 Host 启动时计算 `client.js` revision 并以 `?rev=<hash>` 的 immutable 资源下发，运行中的 Host 仍持有安装前的 0.2.36 client entry。

未执行任何重启；未创建定时任务、未替用户安排重启窗口。重启后打开任务看板，待验收卡「未读」角标应与标题首行垂直居中（可用浏览器 DevTools 量：badge 中心 = 标题首行中心）。

## 6. 并发发布与最终状态（v0.2.38）

本任务执行期间，另一条工作流在 `v0.2.37`（`0051603`）之上提交了 `b927f31`（`fix(board): 任务卡 hover/focus 时浮出左侧状态色条`），并发布 `v0.2.38`（`5644955`）。因此本报告的 docs 提交在推送时被拒绝了非快进；按约定未 force push，而是 rebase 到 `origin/master` 后推送。

Desktop profile 最终状态（只读核对）：

| 项 | 值 |
|---|---|
| 当前安装版本 | **0.2.38** |
| profile 依赖 URL | v0.2.38 release tgz |
| `lib/client.js` SHA-256 | `0aa8059a6536bd18fc9318f9997fa1bf35514f020e73299ee0eee01feb5cf40b` |
| `lib/window.js` SHA-256 | `f4911e9e644b1d0f6548c34c70d4a9e59344d722940f4c493675f2d9915b7212` |
| `lib/host/index.js` SHA-256 | `c6108825e2c0ecbec7c2f127d12072222d7ede5a1902d4290e237dfd77e37185` |
| native shell SHA-256 | `ae37eb796e27bc6314118d27940bea8e5ede9c67f756085554b6ac7a0e056d46` |

- 上述 SHA 与 GitHub Release `v0.2.38` 的 `dsh-commander-0.2.38-release.tgz` 解包结果逐项一致；
- 安装目录 `lib/client.js` / `lib/window.js` 中均包含本修复的 `--dshc-board-title-line`（各 3 处匹配），说明最终安装版本已含未读角标对齐修复；
- `v0.2.37` 仍是有效 tag / Release（本修复的首次发布），`v0.2.38` 只是在其上叠加 hover 状态条；
- 未降级、未重装 v0.2.37；未自动重启。重启后应加载 0.2.38 的 client bundle，同时获得未读角标对齐与 hover 状态条。
