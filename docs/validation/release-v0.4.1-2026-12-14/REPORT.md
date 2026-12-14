# v0.4.1 发版与 Desktop 安装校验 · 2026-12-14

- 任务：`task_mxn8akrqec36f4`（第 3 轮）
- 范围：盘点工作区 → 全量验证 → 版本号/CHANGELOG → 构建 Release tarball → push master / tag `v0.4.1` / GitHub Release → 安装到 desktop profile → 版本与 SQLite 数据校验
- 结论：**发布与安装完成**；安装返回 `application=applied`（热应用，未自动重启 DSH）；SQLite 数据原地保留且只读查询正常；`prototype/project-dimension/` 未提交。

## 1. 版本与提交

| 项 | 值 |
|---|---|
| 版本 | `0.4.0` → **`0.4.1`**（patch：两处修复） |
| 修复提交 1 | `1f3ccc7` feat(dependency): 人工依赖变更静默 context 注入 `[task-dependencies-changed]` |
| 修复提交 2 | `0340cde` fix(board): 列内滚动/裁剪后依赖连线按实际可见卡片重算 |
| 发版提交 | `2b485fe` chore: release v0.4.1（`package.json` version + `CHANGELOG.md`） |
| tag | `v0.4.1`（annotated，对象 `4ec66efcb70348ec15e1cb9fc4bfc33ae856fe94`，指向 `2b485fe`） |
| master（push 时） | `2b485fe`（已推送；`3429c47..2b485fe`，未 force push） |
| GitHub Release | https://github.com/xx529/dsh-commander/releases/tag/v0.4.1 （非 draft / 非 prerelease） |

## 2. 工作区核对

- 发版前 `git status` 只有未跟踪的 `prototype/project-dimension/`（与本批无关，保持原样未提交）。
- 两个修复提交已包含在 `2b485fe` 的源码与构建产物中：Host 产物含 `task-dependencies-changed` / `dependency-notices.js`，Client 产物含 `visibleCard` 等列内裁剪重算逻辑。
- SQLite 数据文件继续由 `.gitignore` 忽略（`*.sqlite3` / `-wal` / `-shm` / `-journal` / `.lock`）；`git ls-files | grep -Ei '\.sqlite3'` 为空；`git show --stat` 确认提交未包含数据文件。

## 3. 质量门禁

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（host + client） |
| `pnpm --filter dsh-commander test` | **1158/1158 PASS**，0 fail |
| `pnpm --filter dsh-commander build` | PASS（host / client / window） |
| `pnpm --filter dsh-commander build:native` | PASS（release，0.74s，原生源码未改） |
| Client harness `board-filter-scroll.mjs` | **42/42 PASS** |
| 真实无头 Chrome 探针 `tools/dev/board-filter-scroll-probe.mjs` | **15/15 PASS** |
| Client harness 全量 | 除 2 个 HEAD 基线既有失败外全部 PASS |
| `node packages/dsh-commander/tests/e2e/m23-e2e.mjs` | **32/32 PASS，0 FAIL，2 INFO** |

两个既有基线失败（`interact.mjs` 269/270 夹具缺 workspaceId；`counts.mjs` jsdom 无 `backdropFilter`）见 `docs/validation/board-read-sync-2026-12-14/REPORT.md`，与本批无关。

## 4. 构建产物 SHA（安装校验基准）

```text
8aece1fcd58d84c7ead68f90be2738970bd61d83d4dc94a8c8507af567c7e61a  lib/host/index.js
e039a17ec475fe6c0ae9ac235c443d791b4c772d97d8d3e8c4b6e90999dc83ff  lib/client.js
2b58581ff86fafcc84dfa5d5d925d87ccd790850994316674c42e968289c966c  lib/window.js
07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0  native/dist/darwin-arm64/dsh-commander-shell
```

- 与 v0.4.0 相比 host / client / window 均变化；原生壳 SHA 不变（Rust 源码未改）。

## 5. Release 资产（上传后回查 digest）

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.4.1-release.tgz` | 3,089,872 | `f14fa66cef3d71bd0f056a2f23297c1aa0055b46041650eb7f008d973a31d361` |
| `dsh-commander-shell-darwin-arm64` | 5,799,664 | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | `36404b578d2d9e7c3bba9b0c6333cda1cb6e5f439d3e5f070f343a625348da4f` |

tarball：`npm pack --ignore-scripts` → 解包删除 `scripts.prepare` → 重新打包；共 **107 个文件**，`package.json` 版本 `0.4.1`、无 `scripts.prepare`；解包复核四份产物 SHA 与仓库构建逐项一致；包内无 `*.sqlite3*` 数据文件。

## 6. 安装到当前 desktop profile

- 备份：`/tmp/dsh-commander-before-release-041-20261215-000119/`（旧 `dsh-commander/`、`profile-package.json`、`profile-pnpm-lock.yaml`、`sha256.txt`；旧包 0.4.0）
- 安装：`plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.4.1/dsh-commander-0.4.1-release.tgz`
  - 结果：`application=applied`、`changed=true`、`version=0.4.1`、`enabled=true`；未返回 `restart-required`
  - pnpm：`dsh-commander 0.4.0 → 0.4.1`
- 安装位置：`/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander`
- profile 依赖：`"dsh-commander": "https://github.com/xx529/dsh-commander/releases/download/v0.4.1/dsh-commander-0.4.1-release.tgz"`

校验 1｜版本与产物：

```text
dsh-commander 0.4.1

MATCH  lib/host/index.js                          8aece1fc…
MATCH  lib/client.js                              e039a17e…
MATCH  lib/window.js                              2b58581f…
MATCH  native/dist/darwin-arm64/dsh-commander-shell 07ac6104…
```

校验 2｜热应用与 GUI：

- `GET http://127.0.0.1:64027/commander/health` → 200，`panel=present`，`binding=bound`
- `timeline.applyStartedAt = 1797264098506`（安装时刻重新 apply），`processStartedAt` 未变（DSH 进程未重启）
- 安装后收到新的客户端 `clientTiming` 上报（`receivedAt = 1797264111010`）
- 本轮以 Client 改动为主：**需硬刷新页面（`Cmd+R`）生效**；本 Agent 未自动重启 DSH

## 7. SQLite 数据保留验证

- DB 路径不变：`/Users/lzx/.dsh/storages/commander/commander.sqlite3`（inode 保持 `209384613`）
- 安装前 size `18,759,680` / WAL `3,510,272`；安装后 size `18,964,480` / WAL 已 checkpoint 为 `0`
- 只读打开校验（`node:sqlite`）：
  - 计数：tasks **479**、dispatches **665**、sessions **392**、workspaces **35**、board_edits **7**
  - meta：`schema_version=1`、`json_migration_state=active`
- 旧 JSON 备份仍在 `/Users/lzx/.dsh/storages/commander-backups/`。

## 8. 用户自测要点

1. **筛选 + 列内滚动依赖连线**：打开看板（含长列可滚动），按工作区/关键词筛选，再上下滚动列；依赖连线只连接两端**完整可见**的卡片，被滚出或被裁剪的卡片不画线、无悬空线；滚回/清空筛选后连线恢复完整且端点对齐。
2. **人工依赖变更静默注入**：在任务详情人工增删依赖（或触发 `[task-dependencies-changed]`）后，下一次对话中能看到静默 context 注入（内容含 before/after/added/removed 等变更摘要），且**不触发模型回复**、不打断当前回合。

## 9. 遗留与回滚

- 两个 Client harness 既有基线失败未改代码（非本批引入）。
- `prototype/project-dimension/` 未跟踪、未提交、未打包。
- `node:sqlite` 仍属 Node experimental。
- 回滚：重新安装 v0.4.0 Release（`https://github.com/xx529/dsh-commander/releases/download/v0.4.0/dsh-commander-0.4.0-release.tgz`）或恢复本地备份 `/tmp/dsh-commander-before-release-041-20261215-000119/dsh-commander`；SQLite 数据无需回滚（两版共用同一 schema）。
- 未自动重启 DSH、未创建定时任务。
