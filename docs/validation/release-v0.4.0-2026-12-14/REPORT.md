# v0.4.0 发版、SQLite 迁移与 Desktop 安装校验 · 2026-12-14

- 任务：`task_mxn8akrqec36f4`（第 2 轮）
- 用户决定：方案 A —— 发版 0.4.0，包含 SQLite 迁移代码 + 本批 9 项修复；SQLite 数据文件不提交并加入 `.gitignore`；推送远程、打 tag、创建 GitHub Release；覆盖安装当前 desktop profile，保留现有 SQLite 数据。
- 范围：盘点工作区 → `.gitignore` → 提交 SQLite 迁移 + 发版提交 → 全量验证 → 构建 Release tarball → push master / tag `v0.4.0` / GitHub Release → 安装到 desktop profile → 版本与数据校验
- 结论：**发布与安装完成**。安装返回 `application=applied`（热应用，未自动重启 DSH）；SQLite 库原地保留且只读查询正常；未跟踪的 `prototype/project-dimension/` 未提交。

## 1. 版本与提交

| 项 | 值 |
|---|---|
| 版本 | `0.3.33` → **`0.4.0`**（minor：含存储层 SQLite 迁移 + 9 项修复） |
| 发版前 HEAD | `5805e92`（9 项修复已提交） |
| SQLite 迁移提交 | `ccc1b92` feat(store): 业务表迁移 SQLite，config 保留 per-record JSON |
| 发版提交 | `dbb6271` chore: release v0.4.0（`package.json` version + `CHANGELOG.md`） |
| tag | `v0.4.0`（annotated，对象 `aa057535062384bcecb2e25a96c33fea1bd37f1c`，指向 `dbb6271`） |
| master（push 时） | `dbb6271`（已推送；`a61fd93..dbb6271`，未 force push） |
| GitHub Release | https://github.com/xx529/dsh-commander/releases/tag/v0.4.0 （非 draft / 非 prerelease） |

本批 9 项修复（均在 `v0.3.33..5805e92`）：

- `609e616` 注入标题轮次位置统一为「类型 · 任务名 · 第 N 轮」
- `80626c8` steer 注入改为普通用户消息呈现并保留审计元信息
- `cc86d0f` 人工改动依赖是否注入 context 的检查结论（只查不改）
- `0c3ce0e` 任务依赖上限 5 → 20
- `c5115aa` 看板筛选后依赖连线按当前可见卡片重算
- `e557690` 看板工作区名称缺失时回源解析并兜底展示
- `f10abe4` 看板取消后卡片立即移出活跃列表并保持多端一致
- `7b9bd39` 回收站支持恢复已取消任务并重算下游
- `5805e92` 桌面壳与 DSH 内看板未读状态统一由 Host 单源同步

### 工作区与 .gitignore 核对

- 提交前 `git status`：已跟踪修改 + 新增文件均属 SQLite 迁移（代码/测试/契约与验证文档），已全部纳入 `ccc1b92`；`package.json` 的 version 在发版提交 `dbb6271` 中为 `0.4.0`。
- `.gitignore` 新增：`*.sqlite3`、`*.sqlite3-wal`、`*.sqlite3-shm`、`*.sqlite3-journal`、`*.sqlite3.lock`；另加 `/packages/dsh-commander/tests/artifacts/`（测试生成物）。
- `git check-ignore` 验证规则命中上述数据文件；迁移代码 `src/host/store/sqlite/**`、测试夹具不受影响。
- `git ls-files | grep -Ei '\.sqlite3|commander\.sqlite'` 为空；`git show --stat` 确认提交未包含任何 SQLite 数据文件。
- 未提交：`prototype/project-dimension/`（与本批无关，保持未跟踪原样）。

## 2. 质量门禁（提交后工作树，与 `dbb6271` 源码一致）

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（host + client） |
| `pnpm --filter dsh-commander test` | **1144/1144 PASS**，0 fail |
| `pnpm --filter dsh-commander build` | PASS（host / client / window） |
| `pnpm --filter dsh-commander build:native` | PASS（release，0.78s，原生源码未改） |
| Client harness 全量 | 除 2 个 HEAD 基线既有失败外全部 PASS（见下） |
| `node packages/dsh-commander/tests/e2e/m23-e2e.mjs` | **32/32 PASS，0 FAIL，2 INFO**（隔离 profile + SQLite 路径） |

Client harness 两个既有基线失败（`docs/validation/board-read-sync-2026-12-14/REPORT.md` 已记录，与本批无关）：

- `interact.mjs` 269/270：`current-round session row shows workspace and session title`（夹具会话行缺 `workspaceId`）
- `counts.mjs`：jsdom 未实现 `style.backdropFilter`，脚本在 `.includes` 处抛错

其余 harness 脚本全 PASS，含 `board-filter-edges.mjs` 15/15、`injection-titles.mjs` 16/16、`board-panel.mjs` 110/110、`smoke.mjs` 58/58。

## 3. 构建产物 SHA（安装校验基准）

```text
8f8c68f289ca652594630c0db3577694e0d4a7113092612cff45212d06bbcac6  lib/host/index.js
d666e5f6c15163961f1a472c1a8ef371ca9b787f33bfef9de495fe960da6473a  lib/client.js
15ca614272221dc1ddd25c27e4845b4441a5f6b5f56ce332e5f56ca6b14dfe2f  lib/window.js
07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0  native/dist/darwin-arm64/dsh-commander-shell
```

- `lib/host/index.js` 内含 SQLite 存储入口（`lib/host/store/sqlite/*.js` 9 个文件），client 含本批修复标识（`boardRead` / `commanderSteer` / `unknownWorkspace` / 筛选连线等）。
- 原生壳 SHA 与 v0.3.33 相同（Rust 源码未改）。

## 4. Release 资产（上传后回查 digest）

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.4.0-release.tgz` | 3,084,297 | `75e2b5915ce5a706819271ce2b03616eea8aa1369e3051d233db4e387e121ba3` |
| `dsh-commander-shell-darwin-arm64` | 5,799,664 | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | `36404b578d2d9e7c3bba9b0c6333cda1cb6e5f439d3e5f070f343a625348da4f` |

tarball 构建：`npm pack --ignore-scripts` → 解包删除 `scripts.prepare` → 重新打包；共 **106 个文件**，`package.json` 版本 `0.4.0`、无 `scripts.prepare`；解包复核四份产物 SHA 与仓库构建逐项一致；包内无 `*.sqlite3*` 数据文件。

## 5. 安装到当前 desktop profile

- 备份：`/tmp/dsh-commander-before-release-040-20261214-222533/`（旧 `dsh-commander/`、`profile-package.json`、`profile-pnpm-lock.yaml`、`sha256.txt`；旧包 0.4.0-sqlite）
- 安装：`plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.4.0/dsh-commander-0.4.0-release.tgz`
  - 结果：`application=applied`、`changed=true`、`version=0.4.0`、`enabled=true`；未返回 `restart-required`
- 安装位置：`/Users/lzx/.dsh/profiles/desktop/node_modules/dsh-commander`
- profile 依赖：`"dsh-commander": "https://github.com/xx529/dsh-commander/releases/download/v0.4.0/dsh-commander-0.4.0-release.tgz"`（替换原 `file:.../local-packages/dsh-commander-0.4.0-sqlite.tgz`）

校验 1｜版本与产物：

```text
$ python3 -c "import json; d=json.load(open('$HOME/.dsh/profiles/desktop/node_modules/dsh-commander/package.json')); print(d['name'], d['version'])"
dsh-commander 0.4.0

MATCH  lib/host/index.js                          8f8c68f2…
MATCH  lib/client.js                              d666e5f6…
MATCH  lib/window.js                              15ca6142…
MATCH  native/dist/darwin-arm64/dsh-commander-shell 07ac6104…
```

校验 2｜热应用与 GUI：

- `GET http://127.0.0.1:51923/commander/health` → 200，`panel=present`，`binding=bound`。
- `timeline.applyStartedAt = 1797258360514`（安装时刻重新 apply），`processStartedAt` 未变（DSH 进程未重启）。
- `/commander/health.clientTiming` 在安装后收到新的客户端 `applyStart`（`1797258360` 附近）与 `phase=15s` 上报，说明 Web 客户端已重新加载新 bundle。
- 未自动重启 DSH；如用户界面缓存未更新，建议硬刷新页面（`Cmd+R`）或手动重启 DSH。

## 6. SQLite 数据保留验证

- DB 路径不变：`/Users/lzx/.dsh/storages/commander/commander.sqlite3`
- 安装前：inode `209384613`，size `18,300,928`，WAL `3,876,952` bytes；安装后：inode `209384613`，size `18,681,856`，WAL 已 checkpoint 为 `0`。
- 只读打开校验（`node:sqlite` `DatabaseSync(..., { readOnly: true })`）：
  - 表：`board_edits, dispatches, meta, sessions, task_dependencies, task_timeline, tasks, workspaces`
  - 计数：tasks **475**、dispatches **657**、sessions **386**、workspaces **35**、board_edits **7**（迁移基线为 tasks 446 / dispatches 600 / sessions 371）
  - meta：`schema_version=1`、`json_migration_state=active`
- 旧 JSON 数据与备份仍在：`/Users/lzx/.dsh/storages/commander-backups/`。

## 7. 用户自测清单

1. **看板筛选后依赖连线**：打开看板，按工作区/关键词筛选，确认依赖连线只保留当前可见卡片之间且无悬空线；清空筛选恢复完整连线。
2. **回收站恢复已取消任务**：看板 → 回收站 → 选一条已取消任务点恢复 → 二次确认；任务回到活跃列，下游依赖/解锁状态按新状态重算。
3. **steer 气泡**：对运行中任务发补充指令（steer），工作会话中显示为普通用户消息气泡（仅 instruction 正文，不是 `<system-reminder>` / `[commander-steer]` 注入卡）；审计信息保留在消息 source。
4. **未读状态同步**：同时打开桌面壳看板与 DSH 主窗口看板，待验收任务在一端打开详情后，另一端未读标记实时清零；重连/重启后保持一致；续派新一轮重新未读。
5. **看板取消卡片**：取消任务后卡片立即从活跃列表消失，另一端即时同步；回收站可恢复。
6. **工作区显示名**：旧任务/缺失工作区名不再裸露 workspaceId，显示可读名或「未知工作区」。
7. **依赖上限 20**：任务明细中可为任务添加超过 5 条、最多 20 条依赖。
8. **注入标题**：注入卡标题显示为「类型 · 任务名 · 第 N 轮」。
9. **SQLite 历史数据**：原任务/看板/派发历史仍可读；刷新或重启后数据一致。

## 8. 遗留与回滚

- Client harness 两个既有基线失败（非本批引入）：`interact.mjs` 269/270（夹具缺 workspaceId）、`counts.mjs`（jsdom 无 backdropFilter）。
- `prototype/project-dimension/` 未跟踪、未提交、未打包。
- `node:sqlite` 仍属 Node experimental，升级运行时会重跑回归。
- 回滚：优先重新安装上一版 Release（注意 v0.3.33 不读 SQLite，会回到旧 JSON 视图；若需保留 12-13 后写入 SQLite 的数据，请先备份/导出 `commander.sqlite3`）。本地旧包备份见 §5；迁移前 DB 备份：`/Users/lzx/.dsh/storages/commander-backups/commander-20261213-004002.sqlite3`（按需使用 `docs/validation/sqlite-storage-2026-12-12/REPORT.md` §5）。
- 未自动重启 DSH、未创建定时任务。
