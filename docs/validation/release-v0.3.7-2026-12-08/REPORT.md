# dsh-commander v0.3.7 发布与 Desktop 安装记录（2026-12-08）

> 任务：任务卡四点视觉调整（task_mxe13i0e46bd2b），升 patch 0.3.7，commit、annotated tag、push、GitHub Release，并 install_bundle 到当前 Desktop profile。
> 边界：不改 Host / 状态机 / 派发；不 force push；不动其它分支/插件；**未 kill 宿主、未自动重启**。
> 实机截图留给用户重启后的下一轮。

## 1. 提交与发布

| 项 | 值 |
|---|---|
| 功能提交 | `3ef657f` `feat(client): 任务卡标题/工作区胶囊/信息顺序与需求高亮调整`（16 files） |
| 发布提交 | `2ec2c83` `chore: release v0.3.7` |
| master | `2ec2c83`（已推送，`git ls-remote` 一致） |
| Tag | annotated `v0.3.7`，tag object `3e9030d9e229ca0f17701da7b18fa0cd472252c5`，指向 `2ec2c83` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.7 |
| Release 资产 | `dsh-commander-0.3.7-release.tgz` / `dsh-commander-shell-darwin-arm64` / `...sha256`，均 `uploaded` |

功能提交范围：

- 源码：`src/client/BoardPage.tsx`、`styles.ts`、`board-colors.ts`
- 测试：`tests/client/card-layout.test.ts`、`board-styles.test.ts`、`harness/board-panel.mjs`
- 证据：`docs/validation/board-card-a2-v0.3.7-2026-12-08/**`

未提交：`tests/artifacts/`（生成夹具）、`lib/`、`native/dist/`（构建产物）。

## 2. 门禁

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **866/866 PASS** |
| `pnpm --filter dsh-commander build` | PASS |
| `pnpm --filter dsh-commander build:native` | PASS |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok:true`, `failed:[]` |
| `harness/interact.mjs` | **253/253** |
| `harness/board-panel.mjs` | **56/56** |
| `harness/board-card.mjs` | **13/13** |
| `harness/board-motion.mjs` | **28/28** |

## 3. 构建产物 SHA-256

| 产物 | 大小 | SHA-256 |
|---|---:|---|
| `lib/client.js` | 854,206 | `aed3adc95067a8f2facd8b14cb9bbddef803b845441b618f3edc757e7136ca94` |
| `lib/window.js` | 911,823 | `07d06aa395d90dd42a08a03988cba6d0e54ab33a45008a0bc01763760107cb55` |
| `lib/host/index.js` | 28,819 | `c6108825e2c0ecbec7c2f127d12072222d7ede5a1902d4290e237dfd77e37185`（Host 零改动） |
| `native/dist/darwin-arm64/dsh-commander-shell` | 5,799,664 | `1c5c6e67e7ae715537d386ae223568c8b4331c174a581144f17931aa5e52f4c2`（与 v0.3.6 一致） |

## 4. Release 资产

| 资产 | 大小 | SHA-256 |
|---|---:|---|
| `dsh-commander-0.3.7-release.tgz` | 2,943,791 | `82c1e18d59018ae31c9f9f15638ceb89c19f27a7fd12db46e46a4d85149fc5f0` |
| `dsh-commander-shell-darwin-arm64` | 5,799,664 | `1c5c6e67e7ae715537d386ae223568c8b4331c174a581144f17931aa5e52f4c2` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | 内容即上一行 |

从 Release URL 重新下载 tgz / shell 后复核 SHA 与本地资产一致。

## 5. 塔包校验

解包 `/tmp/dshc-unpack-037/package`：**87 files**，`version=0.3.7`，`scripts.prepare` 已移除；不含 `tests`、`prototype`、`artifacts`。塔包内 client/window/host/native 四个产物 SHA 与第 3 节逐项一致。

产物标记：

| 标记 | 出现次数（安装副本） |
|---|---:|
| `dshc-ws-chip` | 11 |
| `data-req-match` | 5 |

## 6. Desktop profile 安装

| 项 | 值 |
|---|---|
| 备份 | `cp -a ~/.dsh/profiles/desktop/node_modules/dsh-commander /tmp/dsh-commander-before-release-037-20261208-101131/dsh-commander`（旧 0.3.6） |
| 安装方式 | `plugin_manager remove_bundle dsh-commander` → `plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.7/dsh-commander-0.3.7-release.tgz` |
| 安装结果 | `application=restart-required`，`restartReason=unmanaged-plugin`；版本 **0.3.7**，`prepare` 不在 `scripts` |
| profile 依赖 | `~/.dsh/profiles/desktop/package.json` → `https://github.com/xx529/dsh-commander/releases/download/v0.3.7/dsh-commander-0.3.7-release.tgz` |
| 安装副本 SHA | client `aed3adc9…`、window `07d06aa3…`、host `c6108825…`、native `1c5c6e67…`，与塔包/仓库构建逐项一致 |

未 kill 宿主进程，未创建定时任务，未自动重启。

## 7. 生效方式（需用户操作）

本轮安装是快照式的，**必须重启 DSH 后才生效**（仅硬刷新仍会加载旧 client，因为 live 进程持旧快照）：

1. GUI 退出重开：菜单栏 DSH → 退出（`Cmd+Q`），再打开 DeepSeek Harness。
2. 或命令行执行 `osascript -e 'quit app "DeepSeek Harness"'`，再手动重开。

重启后确认：

- 标题字号更大（13.5px），两行截断仍生效；
- 工作区行是胶囊，icon 与文本同色；
- 顺序为 标题 → 工作区 → 需求 → 会话；
- 同需求高亮是需求行首琥珀 tick + 文字强调，**卡面无暖色渐变底**；
- 同会话仍是卡顶紫线；叠加时 tick + 顶边同时存在、无第二圈框。

**实机截图留重启后的下一轮**（本卡只到安装完 + 重启方式）。
