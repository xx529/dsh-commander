// commander SQLite schema（v1）。
//
// 设计口径：
// - config 仍是 storageDomain 的 per-record JSON（用户明确要求配置保持 JSON）；
// - 业务表使用 SQLite 标准表 + 主键/索引/外键；
// - 查询/排序字段落列，嵌套审计数据落 JSON1 TEXT（SQLite 官方支持），
//   timeline 与 dependsOn 例外：它们是长期增长/关系数据，单独子表。
//
// 版本迁移只允许向前：SCHEMA_VERSION 增加时在 MIGRATIONS 追加一项，绝不改写 v1。
import type { DatabaseSync } from 'node:sqlite'

export const SCHEMA_VERSION = 1

/** schema v1 的 DDL；所有语句幂等，重复执行只做 CREATE IF NOT EXISTS。 */
const V1: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) STRICT`,

  `CREATE TABLE IF NOT EXISTS tasks (
    id                    TEXT PRIMARY KEY,
    v                     INTEGER NOT NULL CHECK (v = 1),
    title                 TEXT NOT NULL,
    goal                  TEXT NOT NULL,
    requirement           TEXT,
    status                TEXT NOT NULL,
    workspace_id          TEXT NOT NULL,
    priority              TEXT NOT NULL,
    command_id            TEXT NOT NULL DEFAULT '',
    dispatch_id           TEXT,
    primary_session_id    TEXT,
    round                 INTEGER,
    accepted_by           TEXT,
    status_entered_at     INTEGER,
    archived_at           INTEGER,
    archived_from         TEXT,
    report_outcome        TEXT,
    dependency_notified_at INTEGER,
    version               INTEGER NOT NULL,
    created_at            INTEGER NOT NULL,
    updated_at            INTEGER NOT NULL,
    last_activity_at      INTEGER NOT NULL,
    has_depends_on        INTEGER NOT NULL DEFAULT 0 CHECK (has_depends_on IN (0, 1)),
    extra_json            TEXT NOT NULL DEFAULT '{}'
  ) STRICT`,

  `CREATE TABLE IF NOT EXISTS task_timeline (
    task_id     TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    ordinal     INTEGER NOT NULL,
    at          INTEGER NOT NULL,
    type        TEXT NOT NULL,
    text        TEXT NOT NULL,
    actor       TEXT,
    changes_json TEXT,
    deps_json   TEXT,
    reason      TEXT,
    session_id  TEXT,
    seq         INTEGER,
    round       INTEGER,
    PRIMARY KEY (task_id, ordinal)
  ) STRICT`,
  `CREATE INDEX IF NOT EXISTS idx_task_timeline_task_at ON task_timeline(task_id, at)`,

  `CREATE TABLE IF NOT EXISTS task_dependencies (
    task_id     TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    depends_on  TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    unlock_mode TEXT NOT NULL DEFAULT 'done' CHECK (unlock_mode IN ('done', 'report')),
    ordinal     INTEGER NOT NULL,
    PRIMARY KEY (task_id, depends_on),
    CHECK (task_id <> depends_on)
  ) STRICT`,
  `CREATE INDEX IF NOT EXISTS idx_task_dependencies_dep ON task_dependencies(depends_on)`,

  `CREATE TABLE IF NOT EXISTS dispatches (
    id               TEXT PRIMARY KEY,
    v                INTEGER NOT NULL CHECK (v = 1),
    task_id          TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    created_at       INTEGER NOT NULL,
    model_suggestion TEXT NOT NULL DEFAULT '',
    outcome          TEXT NOT NULL,
    confirmed_by     TEXT,
    round            INTEGER,
    kind             TEXT,
    request_id       TEXT,
    session_title    TEXT,
    extra_json       TEXT NOT NULL DEFAULT '{}'
  ) STRICT`,
  `CREATE INDEX IF NOT EXISTS idx_dispatches_task_created ON dispatches(task_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_dispatches_created ON dispatches(created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_dispatches_outcome ON dispatches(outcome)`,

  `CREATE TABLE IF NOT EXISTS sessions (
    workspace_id          TEXT NOT NULL,
    session_id            TEXT NOT NULL,
    v                     INTEGER NOT NULL CHECK (v = 1),
    task_id               TEXT REFERENCES tasks(id) ON DELETE SET NULL,
    role                  TEXT NOT NULL,
    mode                  TEXT NOT NULL,
    created_at            INTEGER NOT NULL,
    last_injected_turn_id TEXT,
    last_injected_seq     INTEGER,
    last_injected_at      INTEGER,
    round                 INTEGER,
    status                TEXT NOT NULL,
    generation            INTEGER,
    retired_at            INTEGER,
    PRIMARY KEY (workspace_id, session_id)
  ) STRICT`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_session ON sessions(session_id)`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_task ON sessions(task_id)`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status)`,

  `CREATE TABLE IF NOT EXISTS workspaces (
    id                  TEXT PRIMARY KEY,
    v                   INTEGER NOT NULL CHECK (v = 1),
    name                TEXT NOT NULL,
    path                TEXT NOT NULL,
    allowed             INTEGER NOT NULL CHECK (allowed IN (0, 1)),
    summary             TEXT NOT NULL,
    summary_source      TEXT NOT NULL,
    summary_updated_at  INTEGER,
    permission_preset   TEXT,
    capability_policy_json TEXT NOT NULL
  ) STRICT`,
  `CREATE INDEX IF NOT EXISTS idx_workspaces_allowed ON workspaces(allowed)`,

  `CREATE TABLE IF NOT EXISTS board_edits (
    id           TEXT PRIMARY KEY,
    v            INTEGER NOT NULL CHECK (v = 1),
    task_id      TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    field        TEXT NOT NULL,
    before_json  TEXT,
    after_json   TEXT,
    actor        TEXT NOT NULL,
    at           INTEGER NOT NULL,
    injected_at  INTEGER,
    injection_key TEXT
  ) STRICT`,
  `CREATE INDEX IF NOT EXISTS idx_board_edits_task_at ON board_edits(task_id, at)`,
  `CREATE INDEX IF NOT EXISTS idx_board_edits_injected ON board_edits(injected_at)`,

  `CREATE INDEX IF NOT EXISTS idx_tasks_status_entered ON tasks(status, status_entered_at)`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_workspace ON tasks(workspace_id)`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_primary_session ON tasks(primary_session_id)`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_updated ON tasks(updated_at)`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_created ON tasks(created_at)`,
]

export interface SchemaMigration {
  readonly version: number
  readonly up: (db: DatabaseSync) => void
}

/** 迁移表；每一项必须在事务里执行，且只追加不修改。 */
export const MIGRATIONS: readonly SchemaMigration[] = [
  {
    version: 1,
    up(db) {
      for (const statement of V1) db.exec(statement)
    },
  },
]
