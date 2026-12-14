# SQLite 持久化（v0.4，2026-12-12）

> 本文是 v0.4 起的存储契约；`implementation-plan.md` §3/§4.4 与 `HANDOVER.md` §4.2 中“7 张 per-record JSON 表”的旧描述只适用于 ≤ v0.3.33。

## 1. 可行性结论

| 项 | 结论 |
|---|---|
| DSH live 运行时 | Electron `44.7.0` / Node `24.21.0` / SQLite `3.53.4` |
| SQLite API | `node:sqlite` 的 `DatabaseSync` 可用（ESM/CJS 均可，`node:sqlite` 是内置模块） |
| 第三方原生模块 | **不需要**；不引入 `better-sqlite3`，Host 仍零第三方运行时依赖 |
| 插件打包 | 无 `.node` 原生产物；`lib/host` 的 `import 'node:sqlite'` 随 DSH Node 运行时解析 |
| 旧宿主兼容 | `node:sqlite` 要求 Node ≥ 22.5；当前 DSH profile 满足。若未来宿主 Node 过旧，插件启动会按缺模块失败，不会静默退化 |

`node:sqlite` 在 Node 22/24 仍标记 experimental；本项目只使用稳定面（`DatabaseSync`、`prepare/run/get/all/exec/close`），并在 `db.ts` 内封装，便于未来替换实现。

## 2. 存储位置与布局

```
<DSH_HOME>/storages/commander/
├── config/singleton.json          # 唯一保留的 JSON（配置）
├── commander.sqlite3              # 业务库
├── commander.sqlite3-wal
├── commander.sqlite3-shm
└── commander.sqlite3.lock         # 单实例锁（启动时创建，关闭时删除）
<DSH_HOME>/storages/commander-backups/
├── json-<timestamp>/              # 每次迁移前复制整棵 JSON 数据树
└── commander-<timestamp>.sqlite3  # 已激活 DB 重导前的 VACUUM INTO 快照
```

- `config` 仍由 `storageDomain` 的 per-record JSON 承载，路径与旧版一致。
- 旧 `tasks/ dispatches/ sessions/ workspaces/ board_edits/` JSON 目录**不删不改**，作为回滚源保留。
- `commands/` 若存在也不会读取；v0.4 已删除该表。

## 3. Schema v1

| 表 | 主键 | 关键列 | 外键/索引 |
|---|---|---|---|
| `meta` | `key` | `value`；`schema_version`、`json_migration_*` | — |
| `tasks` | `id` | `status, workspace_id, priority, version, created_at, updated_at, last_activity_at, status_entered_at, extra_json` | `idx_tasks_status_entered(status,status_entered_at)`、`idx_tasks_workspace`、`idx_tasks_primary_session`、`idx_tasks_updated` |
| `task_timeline` | `(task_id, ordinal)` | `at,type,text,actor,changes_json,deps_json,reason,session_id,seq,round` | `task_id → tasks(id) ON DELETE CASCADE`；`idx_task_timeline_task_at` |
| `task_dependencies` | `(task_id, depends_on)` | `unlock_mode, ordinal` | 两端 `→ tasks(id) ON DELETE CASCADE`；`idx_task_dependencies_dep` |
| `dispatches` | `id` | `task_id, created_at, outcome, model_suggestion, request_id, extra_json` | `task_id → tasks(id) ON DELETE CASCADE`；`idx_dispatches_task_created`、`idx_dispatches_created`、`idx_dispatches_outcome` |
| `sessions` | `(workspace_id, session_id)` | `task_id, role, mode, status, round, last_injected_*, generation, retired_at` | `task_id → tasks(id) ON DELETE SET NULL`；`idx_sessions_session`、`idx_sessions_task`、`idx_sessions_status` |
| `workspaces` | `id` | `allowed, summary, summary_source, permission_preset, capability_policy_json` | `idx_workspaces_allowed` |
| `board_edits` | `id` | `task_id, field, before_json, after_json, actor, at, injected_at, injection_key` | `task_id → tasks(id) ON DELETE CASCADE`；`idx_board_edits_task_at`、`idx_board_edits_injected` |

### 3.1 与现有 JSON 字段的映射

- `tasks` 的查询/排序字段全部落列；`acceptance`、`acceptanceHistory`、`capabilities`、`report*`、`block`、`progress`、`workspaceIds`、`handoffSeen` 等嵌套字段进 `extra_json`（JSON1）。
- `timeline` 落 `task_timeline` 子表；`dependsOn` 落 `task_dependencies` 子表；`unlock` 保留在 `extra_json` 以保持“只记录显式边”的语义（未列出的边默认 `done`）。
- `dispatches` 的 `prefilter/candidates/jev/finalTarget/brief/userRequest` 进 `extra_json`；`task_id/outcome/round/requestId/sessionTitle` 落列。
- `sessions.lastInjected` 拆成 `last_injected_turn_id/seq/at`；`taskId:''` 存 `NULL`，读出恢复 `''`。
- `board_edits.before/after` 可能是任意 JSON 值，存 `before_json/after_json`。
- 记录内部的 `v:1` 与任务 `version` 语义不变：`v` 是记录 schema，`version` 是 CAS 版本，每次 update 统一 +1。

### 3.2 版本字段

| 字段 | 含义 |
|---|---|
| `meta.schema_version` / `PRAGMA user_version` | SQLite schema 版本；当前 `1`，只允许向前迁移 |
| `record v` | 记录 schema 版本 |
| `TaskRecord.version` | 任务 CAS 版本 |
| `decisionId` | 仍为 `dec_ + sha256(taskId + '\0' + requestId).slice(0,24)`，语义不变 |
| `SessionLink` 复合键 | 仍为 `(workspaceId, sessionId)`；不再做文件名 `sanitizeKey` |

## 4. 读写、事务与并发

- 读：`DatabaseSync` 同步查询；业务层 `taskStore.get/list` 等接口形状不变。
- 写：单个 `INSERT ... ON CONFLICT DO UPDATE`；跨记录写走 `BEGIN IMMEDIATE` 事务。
- 事务入口：`StoreSet.transaction(fn)`；嵌套用 `SAVEPOINT`，写队列用 `AsyncLocalStorage` 区分事务内/外，避免自锁。
- 已事务化的跨表写：
  - 派发：`dispatches` + `tasks` + `sessions` 同一事务；提交后才广播 SSE、标记确认卡已用。
  - 看板人工改动：`tasks` + `board_edits` 同一事务。
  - 看板注入标记：多条 `board_edits` 同一事务。
  - 看板工作区替换：`workspaces` 多行同一事务。
  - 任务 timeline/dependencies：单任务整行 + 子表同一事务。
- 单实例：启动先抢 `<db>.lock`（`O_EXCL`，写 pid）；同一 DB 第二个进程直接失败；崩溃遗留锁按 pid 存活检测清理。
- WAL：`journal_mode=WAL`、`synchronous=NORMAL`、`busy_timeout=5000`、`foreign_keys=ON`。
- 读隔离：事务写期间外部同步读可能看到未提交数据（同一连接）；事务回调应只做 DB 写/纯计算，不 await 外部 I/O。

## 5. 迁移

一次性迁移由 `ensureJsonMigration` 执行，Host 首次启动自动调用；也可用 CLI 预迁移/修复。

```bash
# 只读校验（不写 DB）
node scripts/migrate-json-to-sqlite.mjs --dry-run

# 预迁移：写 DB 但保持 pending；下次 Host 启动按最新 JSON 重跑并激活
node scripts/migrate-json-to-sqlite.mjs --keep-pending

# 直接激活（或 pending 后再次运行）
node scripts/migrate-json-to-sqlite.mjs

# 已激活后强制重导 / 损坏库重建
node scripts/migrate-json-to-sqlite.mjs --force
node scripts/migrate-json-to-sqlite.mjs --repair-corrupt
```

流程：

1. 读取并校验旧 JSON（`{version:1, record}`；逐表 `isXxxRecord`）。
2. 复制整棵 JSON 数据树到 `commander-backups/json-<ts>/`。
3. 若 DB 已有数据，`VACUUM INTO` 备份。
4. 单事务：清空业务表 → 按 FK 顺序插入 → **全量逐条 deepStrictEqual** 校验 → 写 `meta` 状态。
5. 任一步失败：事务回滚，旧 JSON 原样保留；`--repair-corrupt` 失败还会恢复被移动的损坏 DB。
6. 幂等：`active` 状态默认跳过；`pending` 每次重跑；`--force` 显式重导。

### 回滚

1. 停 DSH（用户手动）。
2. 把 `commander.sqlite3*` 移到备份目录（或保留，旧插件会忽略该文件）。
3. 重装 ≤ v0.3.33 的 dsh-commander，重启。旧插件仍读 `tasks/` 等 JSON 目录，数据未被修改。
4. 新插件回滚：删 DB 后重启会重新迁移 JSON；如需保留迁移后新增数据，先用 `commander-backups/commander-*.sqlite3` 恢复。

## 6. 边界与残留风险

- `config` 与 SQLite 不是同一事务；绑定/轮换跨 JSON config + SQLite sessions，极端崩溃可能出现 config 指向新会话但 session link 未写。派发主链路已事务化。
- `node:sqlite` 仍是 experimental；升级 DSH/Node 时需回归。
- 损坏 DB 默认 fail loud，不静默重建；恢复走 `--repair-corrupt`，会保留 `.corrupt-<ts>` 副本。
- 事务期间外部同步读可能看到未提交数据；当前所有业务读都在事务外且无长时间 await。
- 历史 `commands` 表已删除；任务 `commandId` 字段保留但不再产生新命令记录。
