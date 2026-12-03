# dsh-commander v0.2.29 构建、发布与安装核对（2026-12-03）

> 任务：`task_mx7b1rmhdcb4a2`（推送并发布部署 0.2.29，看板改版）。
> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`。
> 边界：不改任务状态机/计数语义；不夹带无关 WIP；不替用户重启 Desktop。

## 1. 纳入改动

- 分支：`release/0.2.29`（从 `release/0.2.28` / `78d2362` 切出）。
- 功能提交：`1cd5627`（`feat(board): 可叠加筛选、工作区彩色 chip 与元信息排版（task_mx79mro2ff2a89）`）。
- 版本提交：`19d33d3`（`chore: release v0.2.29`，仅 `package.json`）。
- Tag：`v0.2.29`（annotated；tag object `d2fd50c6972059b846aaf2b39fbf14a889c8d5a1`，指向 `19d33d39da92bc386ed1a9651f9b18edc706c0f6`）。
- Release：https://github.com/xx529/dsh-commander/releases/tag/v0.2.29

纳入文件（仅本任务）：

- `src/client/BoardPage.tsx`、`board.ts`、`board-colors.ts`、`styles.ts`、`locales.ts`
- `tests/client/board.test.ts`、`board-styles.test.ts`、`tests/client/harness/board-panel.mjs`
- `docs/validation/board-ui-2026-12-03/`（看板验收报告与 4 张截图）

## 2. 门禁结果

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **732/732 PASS** |
| `pnpm --filter dsh-commander build` | PASS（host/client/window） |
| `pnpm --filter dsh-commander build:native` | PASS（release；shell 未变） |
| `verify-bundle.mjs` | PASS（562,808 bytes；loader/init/exports/inject 全绿） |
| client harness | PASS（board-panel **39/39**，全量脚本全 PASS） |

## 3. 三产物 SHA-256

仓库构建 = Release tarball 内文件 = 安装副本，逐项一致：

| 产物 | SHA-256 |
|---|---|
| `lib/client.js` | `1b057abf621c33a1da8e06ba8969c48c5e1e15b462507341f9cf5fdba1fc0844` |
| `lib/window.js` | `ea7aed861acef464380260e279067917ffb1c5ddff816fc15c26d76d9fa5d272` |
| `native/dist/darwin-arm64/dsh-commander-shell` | `35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`（未变） |

## 4. 发布包

| 项 | 值 |
|---|---|
| Release tarball | `dsh-commander-0.2.29-release.tgz` |
| SHA-256 | `90f5a2a420491c5faadb3b194d34f5719910429bf56a090408ef363a3e532eff` |
| 大小/文件数 | 2,829,365 bytes / 83 files |
| tarball `package.json` | `version=0.2.29`，`scripts.prepare` 已移除，无 `client.cjs` |
| 资产 | tarball + `dsh-commander-shell-darwin-arm64`（SHA `35d1ef9f…`）+ `.sha256` |
| 下载回验 | GitHub 下载件 SHA 与本地 tarball / 壳一致 |

## 5. 安装结果

| 项 | 值 |
|---|---|
| 操作 | `plugin_manager remove_bundle` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.2.29/dsh-commander-0.2.29-release.tgz` |
| 结果 | version **0.2.29**，enabled=true，`application: restart-required`（`restartReason: unmanaged-plugin`） |
| 安装路径 | `/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander` |
| Desktop 依赖 | `https://github.com/xx529/dsh-commander/releases/download/v0.2.29/dsh-commander-0.2.29-release.tgz` |
| 旧包备份 | `/tmp/dsh-commander-before-0.2.29-20261203-164723/dsh-commander`（0.2.28；client `95564cdb…`、window `d5260b2d…`、shell `35d1ef9f…`） |
| 安装副本 | `package.json` version=0.2.29、无 `prepare`；三产物 SHA 与仓库/tarball 一致 |
| 重启 | **未自动重启**；未创建 launchd/定时任务，未执行 `osascript quit/open -a`，未杀 DSH 进程 |

## 6. 生效方式

- 安装器返回 `restart-required`。需要**手动重启 Desktop**（让 Host/Client 快照与原生窗口页加载新版本），重启后再**硬刷新页面**一次。
- 本轮 Client/Window 产物都有变化；Host 目录产物虽重建但业务代码未改。按快照式安装规则，重装 + 重启后才算 live 生效。

## 7. 验证清单（重启后）

1. **可叠加筛选**：顶部选择优先级 + 工作区 + 时间（创建/更新时间；今天/近 7/30 天/自定义），三条件 AND；列卡片、列计数、看板 tab 计数同步；「清空筛选」恢复。
2. **工作区同色 chip**：卡片与详情抽屉中，同一工作区颜色一致、不同工作区不同色；深色主题可读，长名称省略号。
3. **第 n 轮位置**：卡片中工作区/优先级 chip 相邻成组；「第 n 轮」在行尾灰色小字，不再插在两个 chip 中间。
4. **running 能力**：运行中卡片显示「能力 (m/n)」，与待验收卡同源；缺失时隐藏。
5. **窄列不散**：拖窄列后 chip 组整体保留，轮次/下游整组换行，工作区名省略。

截图与逐项证据见 `docs/validation/board-ui-2026-12-03/REPORT.md`。

## 8. 回退

将 `/tmp/dsh-commander-before-0.2.29-20261203-164723/dsh-commander` 恢复到安装路径，再把 profile 依赖改回 v0.2.28 tarball，手动重启 Desktop。
