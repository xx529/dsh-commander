# dsh-commander v0.3.6 发布与 Desktop 安装记录（2026-12-08）

> 任务：把已验收的「任务卡三行身份 + 需求/会话高亮」（A2，前序卡 task_mxdb5dl31268f7）发版 0.3.6，推送 master/tag、产出 GitHub Release 资产，并安装到当前 Desktop profile。
> 边界：不改功能代码；不提交 `packages/dsh-commander/tests/artifacts/` 生成物；未重启 DSH；未改动其它插件与 profile 其他依赖。
> 用户决策：工作区里混有的 prototype 改动单独成一个提交（不纳入发版）；仓库无 CHANGELOG，按既有口径不新建，发布说明只在 GitHub Release 与本报。

## 1. 提交与发布

| 项 | 值 |
|---|---|
| 基线 | `b308734`（v0.3.5） |
| 功能提交 | `6ed2c54` `feat(client): 任务卡三行身份与需求/会话高亮改版（A2）`（21 files） |
| 原型归档提交 | `770005e` `docs(prototype): 归档看板身份/关系/设置原型与任务详情改版`（143 files，不纳入发版） |
| 发布提交 | `f203d77` `chore: release v0.3.6` |
| master | `f203d77`（已推送，`git ls-remote` 一致） |
| Tag | annotated `v0.3.6`，tag object `dbce81d6556c54eae76dcb4bb1b785e9fcb20f33`，指向 `f203d77` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.6 |

功能提交只包含本需求相关源码/测试/工具/验证文档：

- 源码：`src/client/BoardPage.tsx`、`board.ts`、`styles.ts`、`locales.ts`、`board-colors.ts`
- 测试：`tests/client/card-layout.test.ts`、`board-styles.test.ts`、`board.test.ts`、`harness/interact.mjs`、`harness/board-panel.mjs`
- 工具：`tests/client/harness/board-a2-shot.mjs`、`tools/dev/board-a2-prod-shot.mjs`（新增）
- 证据：`docs/validation/board-card-a2-2026-12-08/**`

未提交：`packages/dsh-commander/tests/artifacts/`（生成证据）、`lib/`、`native/dist/`（构建产物）。

版本号取 **patch 0.3.6**：本轮只有 Client 半的展示层改版，无 Host / 路由 / 存储 / 原生壳 / bundle 契约变化；仓库 0.x 阶段一直用 patch 承载客户端功能（v0.3.5 两项功能即 patch），不构成破坏性变更。

## 2. 门禁

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（host + client 两个 tsc 无输出） |
| `pnpm --filter dsh-commander test` | **865/865 pass**，0 fail |
| `pnpm --filter dsh-commander build` | PASS（`lib/client.js` 852,436 B；`lib/window.js` 910,110 B） |
| `node tools/dev/verify-bundle.mjs lib/client.js dsh-commander` | `ok:true`，`failed:[]` |
| `harness/interact.mjs` | **253/253 checks passed** |
| `harness/board-panel.mjs` | **56/56 checks passed** |
| `harness/board-card.mjs` | **13/13 checks passed** |
| `harness/board-motion.mjs` | **28/28 checks passed** |

## 3. 构建产物 SHA-256（发布源）

| 产物 | 大小 | SHA-256 |
|---|---|---|
| `lib/client.js` | 852,436 | `8391f24ca974794b08b208a01983cfd3cc55d5db262163da03f88bee4e25d0c3` |
| `lib/window.js` | 910,110 | `848b9d4d74497e1af5c6971e7d979b4a4c0d3cf1924914f152ffce54e0ec880f` |
| `lib/host/index.js` | — | `c6108825e2c0ecbec7c2f127d12072222d7ede5a1902d4290e237dfd77e37185`（与 v0.3.5 相同，Host 零改动） |
| `native/dist/darwin-arm64/dsh-commander-shell` | 5,799,664 | `1c5c6e67e7ae715537d386ae223568c8b4331c174a581144f17931aa5e52f4c2`（与 v0.3.5 Release 资产逐字节一致，native 源码未变） |

## 4. Release 资产

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.3.6-release.tgz` | 2,943,176 | `14115b68068b122d8f791dfc3c1583a7dff8d3118e2ab34315ae746d4411dfbd` |
| `dsh-commander-shell-darwin-arm64` | 5,799,664 | `1c5c6e67e7ae715537d386ae223568c8b4331c174a581144f17931aa5e52f4c2` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | 内容即上一行；文件 SHA-256 `e762b659a6969181a9d399240cb50c3688596177ee527c1056c6d4e69ce260d5` |

三个资产 `state=uploaded`；从 Release URL 重新下载后 tgz / native shell 的 SHA-256 与本地构建件一致，`shasum -a 256 -c` 通过。

## 5. 塔包校验

解包目录 `/tmp/dshc-unpack-036/package`：**87 files**，`version=0.3.6`，`scripts.prepare` 已移除；不含 `tests`、`prototype` 或 `artifacts`。塔包内四个产物 SHA 与第 3 节发布源逐项一致。

新增代码在 `lib/client.js` 中可检索（安装产物同样命中）：

| 标记 | 出现次数 |
|---|---|
| `dshc-board-card-identity` | 40 |
| `boardHighlightGroups` | 2 |
| `data-req-match` | 4 |
| `data-session-match` | 5 |

旧关系轨标记 `dshc-rel-rail` / `data-rel-match` 检索为 **0**。

## 6. Desktop profile 安装

| 项 | 值 |
|---|---|
| 备份 | `cp -a ~/.dsh/profiles/desktop/node_modules/dsh-commander /tmp/dsh-commander-before-release-036/`（旧 0.3.5） |
| 安装方式 | `plugin_manager remove_bundle dsh-commander` → `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.6/dsh-commander-0.3.6-release.tgz` |
| 安装结果 | `application=restart-required`，`restartReason=unmanaged-plugin`；版本 **0.3.6**，`prepare` 不在 `scripts` |
| profile 依赖 | `~/.dsh/profiles/desktop/package.json` → `https://github.com/xx529/dsh-commander/releases/download/v0.3.6/dsh-commander-0.3.6-release.tgz`；`pnpm-lock.yaml` 同步该 tarball |
| 安装副本 SHA | client `8391f24c…`、window `848b9d4d…`、host `c6108825…`、native shell `1c5c6e67…`，与塔包/仓库构建逐项一致 |
| 产物检索 | `dshc-board-card-identity` 40、`boardHighlightGroups` 2、`data-req-match` 4 |

未 kill 宿主进程，未创建定时任务，未自动重启。

## 7. 生效方式（需用户手动操作）

本轮只有 Client 半变化，但安装是快照式的，**必须重启 DSH 后才生效**（仅硬刷新仍会加载旧 client，因为 live 进程持旧快照）：

1. GUI 退出重开：菜单栏 DSH → 退出（`Cmd+Q`），再打开 DeepSeek Harness。
2. 或命令行 `osascript -e 'quit app "DeepSeek Harness"'` 后手动重开。

重启后确认：看板卡片为三行身份（需求 / 工作区 / 会话），右缘不再有分段关系轨；同需求卡面暖色场、同会话卡顶紫线；依赖只剩卡间连线。

**实机截图留重启后下一轮**（本卡不做重启后验证）。

## 8. 与原型偏差（沿用前序卡结论）

5 条偏差已在前序验收卡说明：卡高 120 vs 122.5px（+1.5px，保留 10/12 padding）、tooltip 用原生 `title`、保留未读蓝框与 header 共享会话提示、静态不出依赖线。本轮发版未改动实现。
