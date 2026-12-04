# dsh-commander v0.2.32 发布与 Desktop 安装记录（2026-12-04）

> 任务：发布看板任务卡 A v3 并安装到当前 Desktop profile；**不重启 DSH**。
> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`（发布构建在干净 worktree `/tmp/dshc-release-v0.2.32`）。
> 版本：**0.2.32**（patch）。
> 安装结果：Desktop profile 已装 **0.2.32**，返回 `restart-required`；未自动重启，由用户手动重启。

## 1. 本批改动（只含 A v3）

| 范围 | 内容 |
|---|---|
| 卡片渲染 | 标题行（标题 + 动作徽标）/ 胶囊行（工作区 · 优先级 · 轮次）/ 底行（时长 · 步数 · 时间 \| 能力） |
| 胶囊 | 三项共用 18px / 999px / 0 6px / 10px 规格；工作区沿用 `dshc-ws-chip` 12 色 tone + 5px 色点；优先级语义 tint；轮次中性底 + tabular-nums |
| 状态 | 卡内不再显示状态色条/状态词；`queued` 仅保留「排队中」徽标 |
| 底行 | `formatRunDurationCompact(ms)` → `m:ss`；时长与步数合并，绝对时间跟随；<205px 容器先收绝对时间；hover 操作接管右端、能力计数让位 |
| 文档 | 设计原型 `docs/design/board-card-layout/`、落地报告 `docs/validation/board-card-layout-v3-2026-12-04/` |

**未纳入**：工作区里权限策略 C 方案等未完成改动（host `src/host/**`、`src/client/SettingsSection.tsx`、`state.ts`、`types.ts`、权限文案、相关测试与 research/validation 目录）仍保持未提交，未进入本次提交、构建或安装包。

## 2. 版本选择

选 **patch（0.2.31 → 0.2.32）**：只改 Client 卡片展示与 i18n，无状态机、存储、HTTP 契约变更，行为向后兼容；沿用仓库 0.2.x 逐 patch 发布惯例。

## 3. 提交、分支与 Tag

| 项 | 值 |
|---|---|
| 发布分支 | `release/0.2.32`（从 `release/0.2.31` / `372eda4` 切出） |
| 功能提交 | `5d544ac9f408cb4acf42937411130741912e5b82`（`feat(board): 看板任务卡改为 A v3 三段结构与统一胶囊（task_mx8ds9y6cd7098）`，41 files，+2071/−153） |
| 版本提交 | `b0db86f020511701689d8b65823edc391de3c2eb`（`chore: release v0.2.32`，仅 `packages/dsh-commander/package.json`） |
| Tag | annotated `v0.2.32`（tag object `e4c53c9c3139fa0a1f53cfaaf866c21211c61c9f`，指向 `b0db86f`） |
| 推送 | `release/0.2.32`、`v0.2.32`、fast-forward `master`（`372eda4..b0db86f`）；未 force push |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.2.32 |

远程校验：

```text
refs/heads/master            b0db86f020511701689d8b65823edc391de3c2eb
refs/heads/release/0.2.32    b0db86f020511701689d8b65823edc391de3c2eb
refs/tags/v0.2.32            e4c53c9c3139fa0a1f53cfaaf866c21211c61c9f
refs/tags/v0.2.32^{}         b0db86f020511701689d8b65823edc391de3c2eb
```

## 4. 门禁结果（干净 worktree）

| 项 | 结果 |
|---|---|
| typecheck | PASS（host + client，`tsc --noEmit`） |
| 全量测试 | **766/766 PASS**（首跑命中既有 `session-prewarm` 时序 flaky「schedule is delayed and does not run inline」1 次；单跑该文件 15/15、全量复跑 766/766） |
| build | PASS（host/client/window） |
| build:native | PASS（release，复用本机 cargo target；shell 5,799,664 bytes） |
| verify-bundle.mjs | PASS（loader/init/exports/inject 全绿，584,883 bytes） |
| client harness | PASS（smoke + interact + bubble + quick + counts + board-panel + attention + ...；interact 241/241、board-panel 48/48） |

> 发布构建从提交后的干净 worktree 生成，未使用仍带其它未完成改动的主工作区构建。

## 5. 产物 SHA-256

仓库构建 = Release tarball 内文件 = Desktop 安装副本，逐项一致：

| 产物 | SHA-256 |
|---|---|
| `lib/host/index.js` | `c6108825e2c0ecbec7c2f127d12072222d7ede5a1902d4290e237dfd77e37185`（与 0.2.31 相同，Host 未改） |
| `lib/client.js` | `c893b01ba11f52348311521883e650dea0ce7fa30f313250c8b80f557830df48` |
| `lib/window.js` | `9652e3000db8fd76b8d118f50aa1a604b7e038476a54779490d063bf7448fe41` |
| `native/dist/darwin-arm64/dsh-commander-shell` | `f368fbdb770b6bff6b2ca5be666fdf569aa87928c0211b1b48199dad0d791dfc` |

## 6. 发布包

| 项 | 值 |
|---|---|
| 本地产物 | `/tmp/dsh-commander-pack-0.2.32/dsh-commander-0.2.32-release.tgz` |
| SHA-256 | `a90882d3b9f015faeabce320745759ca2a0c7fb57df8a2321973aa1908f92fd6` |
| 大小/文件数 | 2,746,074 bytes / 85 files |
| tarball `package.json` | `version=0.2.32`，`scripts.prepare` 已移除，无 `client.cjs` |
| Release 资产 | tarball + `dsh-commander-shell-darwin-arm64`（5,799,664 bytes）+ `.sha256`（99 bytes） |
| 下载回验 | GitHub 下载件 tarball / 壳 SHA 与本地一致 |

## 7. Desktop profile 安装

| 项 | 值 |
|---|---|
| Profile | `/Users/lzx/.dsh/profiles/desktop` |
| 安装前 | `dsh-commander 0.2.31`；client `8f805238…`、window `29ab9736…`、shell `1c5c6e67…`；依赖 `file:.../local-packages/dsh-commander-0.2.31-release.tgz` |
| 备份 | `/tmp/dsh-commander-before-0.2.32-20261204-124300/dsh-commander`（0.2.31 完整包） |
| 操作 | `plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.2.32/dsh-commander-0.2.32-release.tgz` |
| 安装后 | `dsh-commander 0.2.32`、enabled=true；`application: restart-required`、`restartReason: unmanaged-plugin` |
| profile 依赖 | `https://github.com/xx529/dsh-commander/releases/download/v0.2.32/dsh-commander-0.2.32-release.tgz` |
| lockfile | `pnpm-lock.yaml` 的 specifier/version/resolution 三段均为 v0.2.32；无 0.2.31 残留 |
| node_modules | `package.json` version=0.2.32、无 `prepare`；四产物 SHA 与仓库/tarball 一致 |
| 重启 | **未自动重启**；未创建 launchd/定时任务，未执行 `osascript quit/open -a`，未杀 DSH 进程 |

安装副本代码抽检：

```text
dshc-board-card-chips
formatRunDurationCompact
board.card.steps
```

## 8. 生效方式与回退

- 安装器返回 `restart-required`：**需要用户手动重启 DSH**，重启后再硬刷新 Web 页面。本次不改其它插件；不会自动重启。
- 回退到 0.2.31：`plugin_manager remove_bundle dsh-commander` → `install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.2.31/dsh-commander-0.2.31-release.tgz`；也可用本机 `/Users/lzx/.dsh/profiles/desktop/local-packages/dsh-commander-0.2.31-release.tgz` 或备份目录 `/tmp/dsh-commander-before-0.2.32-20261204-124300/dsh-commander`。
- 回退后仍需手动重启；不要 force push，不删除已发布 tag。

## 9. 边界

- 未把权限策略 C 方案等未完成任务改动混入提交/构建/安装包；主工作区这些改动保持不动。
- 未改其它插件；未改宿主代码；未 force push；未自动重启。
- 本次发布构建基于干净 worktree，tag 指向的提交只含 A v3。
