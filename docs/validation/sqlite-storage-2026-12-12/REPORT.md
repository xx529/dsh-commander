# SQLite 存储迁移验证（2026-12-12）

任务板：`task_mxkjq1o6fa58ca` 第 2 轮。范围：仅插件 Host 存储层，不改宿主代码、不改前端交互、不重启 DSH、不发布。

## 1. 运行时可行性

| 项 | 实测 |
|---|---|
| DSH 桌面运行时 | Electron `44.7.0` |
| Node | `24.21.0` |
| SQLite | `3.53.4`（`node:sqlite` 内置） |
| `node:sqlite` | `DatabaseSync` 可用；ESM/CJS 均可 |
| 第三方原生模块 | 不需要；未引入 `better-sqlite3` |

结论：**可行**，使用 `node:sqlite`，Host 仍零第三方运行时依赖。

## 2. Schema 与实现

- 业务表：`tasks`、`task_timeline`、`task_dependencies`、`dispatches`、`sessions`、`workspaces`、`board_edits`、`meta`。
- `config` 仍为 `storageDomain` 的 `config/singleton.json`。
- `commands` 死表删除（无写入方；任务 `commandId` 字段保留但不再产生命令记录）。
- WAL、`foreign_keys=ON`、`busy_timeout=5000`、`schema_version=1`（`meta` + `PRAGMA user_version`）。
- 单实例锁：`commander.sqlite3.lock`（`O_EXCL` + pid 存活检测）。
- 事务：派发 `dispatches → tasks → sessions`；看板 `tasks → board_edits`；workspaces 批量替换；任务 timeline/dependencies。
- 详细契约：`docs/architecture/sqlite-storage.md`。

## 3. live 安装与迁移激活（已完成）

### 3.1 安装

| 项 | 值 |
|---|---|
| 当前运行 profile | `/Users/lzx/.dsh/profiles/desktop`（DSH 主进程 argv 实测） |
| 安装版本 | `dsh-commander@0.4.0` |
| 安装源 | `file:/Users/lzx/.dsh/profiles/desktop/local-packages/dsh-commander-0.4.0-sqlite.tgz` |
| tarball SHA-256 | `e009dc6a1922d212df6d2162769ec5e5bfb79f775ab87529450e286ae98a8791` |
| 安装方式 | `plugin_manager install_bundle`（未 remove，避免中断当前进程） |
| 应用结果 | `application: applied`；plugin_manager 热应用，**未重启 DSH 进程** |
| 旧版备份 | `/Users/lzx/.dsh/backups/dsh-commander-0.3.33-pre-sqlite-20261213-003843/` |

安装后 profile 内 `lib/host/index.js` / `lib/host/store/sqlite/db.js` / `lib/host/store/sqlite/migrate.js` 的 SHA 与仓库构建完全一致。

### 3.2 迁移激活

plugin_manager 热应用后，新 Host 在同一 DSH 进程内启动并自动执行 pending 迁移；**迁移已激活**，不是等待下次重启。

| 项 | 值 |
|---|---|
| DB | `/Users/lzx/.dsh/storages/commander/commander.sqlite3` |
| DB 大小 | 16 MB |
| 状态 | `json_migration_state = active` |
| 激活时间 | `1797093602150`（2026-12-13 00:40:02） |
| 记录数 | tasks 446 / dispatches 600 / sessions 371 / workspaces 35 / board_edits 7 |
| JSON 备份 | `/Users/lzx/.dsh/storages/commander-backups/json-20261213-004002`（21 MB） |
| 激活前 DB 备份 | `/Users/lzx/.dsh/storages/commander-backups/commander-20261213-004002.sqlite3`（16 MB，状态 pending） |
| DB SHA-256 | `1ee6eb4cdb91ce70ea9e4300f3d5fd0a401024bdee564c8b67e97a3c0535c089` |

旧 JSON 目录未删除/未改写；`config/singleton.json` 未动。当前任务 `task_mxkjq1o6fa58ca` 在 DB 中为 `running`、version 15，与 JSON 源一致。

## 4. 测试

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | **1109/1109 PASS** |
| `pnpm --filter dsh-commander build` | PASS（host/client/window） |
| `m23-e2e.mjs`（隔离真实 Host，SQLite 路径） | **32/32 PASS，0 FAIL，2 INFO**（INFO 为审批/看板 live 走查，非本轮回归） |

新增 SQLite 覆盖：

- `tests/unit/sqlite-store.test.ts`：CRUD、timeline/dependsOn/unlock 往返、CAS、事务回滚、并发写、单实例锁、WAL、schema 版本拒绝。
- `tests/unit/sqlite-migration.test.ts`：全量迁移 + 全量逐条 deepStrictEqual、幂等/force/pending、失败回滚、损坏检测与 `--repair-corrupt` 重建、commands 忽略。
- `tests/integration/sqlite-runtime.test.ts`：`DSH_COMMANDER_STORE=sqlite` 下 Host `state/detail/config` 行为、JSON→SQLite 自动迁移、重启持久化、config 不进 SQLite、commands 表不存在。

构建产物 SHA：

```
62663a5a1dd857415d67697e2aca419278558633cd0a617159cb5fa52fc5c051  lib/host/index.js
3cc80e633b59c607e0595851bc8a2227711a89b5fdd5b3b5d2feda681f4038be  lib/client.js
d08b19119d6ca193046a72190b9091104563598c013c980e26c097df84968c12  lib/window.js
```

## 5. 迁移/回滚操作

```bash
# 已激活后的日常只读校验
node scripts/migrate-json-to-sqlite.mjs --dry-run

# 如需重新预迁移（写 DB，保持 pending；本次 live 未使用）
node scripts/migrate-json-to-sqlite.mjs --keep-pending

# 损坏恢复（Host 停止时）
node scripts/migrate-json-to-sqlite.mjs --repair-corrupt
```

回滚（旧版）：

1. 用户手动停 DSH。
2. 重装 ≤ v0.3.33（Release `dsh-commander-0.3.33-release.tgz`，或从持久备份恢复）：
   `/Users/lzx/.dsh/backups/dsh-commander-0.3.33-pre-sqlite-20261213-003843/`
   内含旧 `dsh-commander/`、`profile-package.json`、`profile-pnpm-lock.yaml`。
3. 旧 JSON 目录仍完整；如需回到激活点，可把 `commander-backups/json-20261213-004002/` 覆盖回 `storages/commander/`。
4. 重启。旧插件忽略 `commander.sqlite3`。

回滚（新插件到激活前）：

1. 停 DSH。
2. 用 `commander-backups/commander-20261213-004002.sqlite3` 覆盖 `storages/commander/commander.sqlite3`（该备份状态为 pending）。
3. 重启；新插件会按 JSON 重新迁移并激活。

## 6. 未做/残留风险

- **已安装到 live profile（desktop）并热应用；未重启 DSH 进程、未发布。** 下次 DSH 启动直接加载 active SQLite；不会再次 pending 迁移。
- 热应用后任何新的任务/看板写入已进 SQLite；回滚旧版前如需保留这些写入，必须先导出 SQLite 或接受 JSON 停在激活点。
- `config` 与 SQLite 不在同一事务；绑定/轮换跨 JSON config + SQLite sessions 极端崩溃仍非原子。
- `node:sqlite` 仍标记 experimental；升级 DSH/Node 需回归。
- 事务期间外部同步读可能看到未提交数据；当前业务读均在事务外。
- 迁移会再生成一份 JSON 备份和一份 DB `VACUUM INTO` 备份（预计再占 ~21 MB + ~16 MB）。
