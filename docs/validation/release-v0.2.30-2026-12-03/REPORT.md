# dsh-commander v0.2.30 构建、发布与安装核对（2026-12-03）

> 任务：`task_mx7cgoe70e8e85`（发布并部署 0.2.30，工作区 chip 配色修复）。
> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`。
> 边界：只改工作区颜色分配与相关样式/测试；不改状态机、计数语义与筛选逻辑；不替用户重启 Desktop。

## 1. 纳入改动

- 分支：`release/0.2.30`（从 `release/0.2.29` / `6a02486` 切出）。
- 功能提交：`df35265`（`fix(board): 工作区 chip 改为 12 色稳定分配，消除哈希同色（task_mx79mro2ff2a89）`）。
- 版本提交：`87f6eaf`（`chore: release v0.2.30`，仅 `package.json`）。
- Tag：`v0.2.30`（annotated；tag object `e5a8d901b446240260582cef6178a2ce5d839125`，指向 `87f6eaf4e1962752a18b86bc607e1cc2c6cba500`）。
- Release：https://github.com/xx529/dsh-commander/releases/tag/v0.2.30

修复内容：

1. 根因：`dsh-commander` / `dsh-quick-action` / `Research` 三个 workspaceId 的 FNV-1a 哈希 `% 8` 都等于 `5`，旧 8 色板直接取模导致同色。
2. 色板扩到 **12 色**；新增 `assignWorkspaceTones`：按 workspaceId 稳定排序，哈希首选 + 冲突顺延到下一个未用槽位。
3. `BoardPage` 统一计算一次 tone 映射，卡片与详情抽屉共用；筛选只影响显示，不改变配色。
4. 浅色/深色主题各一套前后景与描边；深色主题可读。

## 2. 门禁结果

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **733/733 PASS** |
| `pnpm --filter dsh-commander build` | PASS（host/client/window） |
| `pnpm --filter dsh-commander build:native` | PASS（release；shell 未变） |
| `verify-bundle.mjs` | PASS（564,551 bytes；loader/init/exports/inject 全绿） |
| client harness | PASS（全量脚本；board-panel 通过） |

> 首次 `typecheck` 因 pnpm 要交互确认清理 modules 目录而中止；设置 `CI=true` 后安装/构建通过，未改依赖版本或 lockfile。

## 3. 三产物 SHA-256

仓库构建 = Release tarball 内文件 = 安装副本，逐项一致：

| 产物 | SHA-256 |
|---|---|
| `lib/client.js` | `46458107b51ab1a3eacc43827be0b8e2cfc13b940e2147a54f2805dca76e6b8d` |
| `lib/window.js` | `cbc84f939604128d2765891fcc21eebf18644ac22a73e255e7147746874192f8` |
| `native/dist/darwin-arm64/dsh-commander-shell` | `35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`（未变） |

## 4. 发布包

| 项 | 值 |
|---|---|
| Release tarball | `dsh-commander-0.2.30-release.tgz` |
| SHA-256 | `e34209d4100a215a291ddda864aa6029f75cde06b34d0336d68689c77f1c7a59` |
| 大小/文件数 | 2,830,465 bytes / 83 files |
| tarball `package.json` | `version=0.2.30`，`scripts.prepare` 已移除，无 `client.cjs` |
| 资产 | tarball + `dsh-commander-shell-darwin-arm64`（SHA `35d1ef9f…`）+ `.sha256` |
| 下载回验 | GitHub 下载件 SHA 与本地 tarball / 壳一致 |

## 5. 安装结果

| 项 | 值 |
|---|---|
| 操作 | `plugin_manager remove_bundle` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.2.30/dsh-commander-0.2.30-release.tgz` |
| 结果 | version **0.2.30**，enabled=true，`application: restart-required`（`restartReason: unmanaged-plugin`） |
| 安装路径 | `/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander` |
| Desktop 依赖 | `https://github.com/xx529/dsh-commander/releases/download/v0.2.30/dsh-commander-0.2.30-release.tgz` |
| 旧包备份 | `/tmp/dsh-commander-before-0.2.30-20261203-172638/dsh-commander`（0.2.29；client `1b057abf…`、window `ea7aed86…`、shell `35d1ef9f…`） |
| 安装副本 | `package.json` version=0.2.30、无 `prepare`；三产物 SHA 与仓库/tarball 一致 |
| 重启 | **未自动重启**；未创建 launchd/定时任务，未执行 `osascript quit/open -a`，未杀 DSH 进程 |

## 6. 生效方式

- 安装器返回 `restart-required`。需要**手动重启 Desktop**，重启后再**硬刷新页面**一次。
- 本轮 Client/Window 产物变化，Host/原生壳业务代码未改；按快照式安装规则，重装 + 重启后才算 live 生效。

## 7. 验证清单（重启后）

1. **三个工作区颜色互不相同**：`dsh-commander`（amber）、`dsh-quick-action`（teal）、`Research`（green）。
2. **暗色主题可读**：chip 前后景/描边切到深色主题色，文字与圆点清晰。
3. **详情抽屉同色**：打开任务详情，工作区 chip 与卡片上同一工作区颜色一致。
4. **筛选不改变配色**：切换优先级/工作区/时间筛选后，剩余卡片的 chip 颜色不因筛选而漂移。
5. **稳定性**：刷新/重开同一组工作区，颜色分配结果不变。

截图与逐项证据见 `docs/validation/board-ui-2026-12-03/REPORT.md` 第 3 轮。

## 8. 回退

将 `/tmp/dsh-commander-before-0.2.30-20261203-172638/dsh-commander` 恢复到安装路径，再把 profile 依赖改回 v0.2.29 tarball，手动重启 Desktop。
