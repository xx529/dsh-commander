// tasks / task_timeline / task_dependencies 的 SQLite 仓储。
import type { ReportPending, TaskDependencyFact, TaskRecord, TaskTimelineItem } from '../../schema.ts'
import type { TaskStore } from '../tasks.ts'
import { appendTimeline } from '../base.ts'
import { MissingKeyError, VersionConflictError } from '../base.ts'
import type { CommanderDatabase, SqlRow, SqlValue } from './db.ts'
import { rowToTask, rowToTimeline, taskToWrite, timelineToRow } from './mappers.ts'

const TASK_COLUMNS = [
  'id', 'v', 'title', 'goal', 'requirement', 'status', 'workspace_id', 'priority', 'command_id',
  'dispatch_id', 'primary_session_id', 'round', 'accepted_by', 'status_entered_at', 'archived_at',
  'archived_from', 'report_outcome', 'dependency_notified_at', 'version', 'created_at', 'updated_at',
  'last_activity_at', 'has_depends_on', 'extra_json',
] as const

const TASK_UPSERT = `INSERT INTO tasks (${TASK_COLUMNS.join(', ')}) VALUES (${TASK_COLUMNS.map(() => '?').join(', ')})
ON CONFLICT(id) DO UPDATE SET ${TASK_COLUMNS.filter((column) => column !== 'id').map((column) => `${column} = excluded.${column}`).join(', ')}`

interface DependencyRow {
  depends_on: string
  unlock_mode: string
}

function timelineOf(db: CommanderDatabase, taskId: string): TaskTimelineItem[] {
  return (db.stmt('SELECT * FROM task_timeline WHERE task_id = ? ORDER BY ordinal').all(taskId) as SqlRow[]).map(rowToTimeline)
}

function dependenciesOf(db: CommanderDatabase, taskId: string): DependencyRow[] {
  return db.stmt('SELECT depends_on, unlock_mode FROM task_dependencies WHERE task_id = ? ORDER BY ordinal').all(taskId) as unknown as DependencyRow[]
}

function allTimelines(db: CommanderDatabase): Map<string, TaskTimelineItem[]> {
  const grouped = new Map<string, TaskTimelineItem[]>()
  const rows = db.stmt('SELECT * FROM task_timeline ORDER BY task_id, ordinal').all() as SqlRow[]
  for (const row of rows) {
    const taskId = String(row.task_id)
    const list = grouped.get(taskId) ?? []
    list.push(rowToTimeline(row))
    grouped.set(taskId, list)
  }
  return grouped
}

function allDependencies(db: CommanderDatabase): Map<string, DependencyRow[]> {
  const grouped = new Map<string, DependencyRow[]>()
  const rows = db.stmt('SELECT task_id, depends_on, unlock_mode FROM task_dependencies ORDER BY task_id, ordinal').all() as SqlRow[]
  for (const row of rows) {
    const taskId = String(row.task_id)
    const list = grouped.get(taskId) ?? []
    list.push({ depends_on: String(row.depends_on), unlock_mode: String(row.unlock_mode) })
    grouped.set(taskId, list)
  }
  return grouped
}

function decodeTask(row: SqlRow, timeline: TaskTimelineItem[], deps: DependencyRow[]): TaskRecord {
  return rowToTask(
    row,
    timeline,
    deps.map((dep) => ({ dependsOn: dep.depends_on, unlockMode: dep.unlock_mode })),
    Number(row.has_depends_on) === 1,
  )
}

/** `json_extract` 返回的 JSON 文本 → 值；非字符串 / 空 / 非法 JSON → undefined。 */
function parseJsonValue(value: unknown): unknown {
  if (typeof value !== 'string' || value === '') return undefined
  try {
    return JSON.parse(value) as unknown
  } catch {
    return undefined
  }
}

/**
 * 轻量事实：只从 tasks 行 + task_dependencies 读取依赖派生需要的字段。
 * 不读 task_timeline、不把整份 extra_json（acceptance/reportMaterials 等）解析到 JS。
 */
function dependencyFactFromRow(row: SqlRow, dependencies: readonly DependencyRow[]): TaskDependencyFact {
  const dependsOn = dependencies.map((dep) => dep.depends_on)
  const parsedUnlock = parseJsonValue(row.unlock_json)
  let unlock: Record<string, 'done' | 'report'> | undefined
  if (parsedUnlock !== null && typeof parsedUnlock === 'object' && !Array.isArray(parsedUnlock)) {
    unlock = parsedUnlock as Record<string, 'done' | 'report'>
  } else {
    const reconstructed: Record<string, 'done' | 'report'> = {}
    for (const dep of dependencies) {
      if (dep.unlock_mode === 'report') reconstructed[dep.depends_on] = 'report'
    }
    if (Object.keys(reconstructed).length > 0) unlock = reconstructed
  }
  let reportPending: ReportPending | undefined
  if (row.report_pending !== null && row.report_pending !== undefined) {
    const parsedPending = parseJsonValue(row.report_pending)
    reportPending = parsedPending !== null && typeof parsedPending === 'object'
      ? parsedPending as ReportPending
      : { since: 0 }
  }
  const summaryText = typeof row.report_summary_text === 'string' ? row.report_summary_text : undefined
  return {
    id: String(row.id),
    title: String(row.title),
    status: String(row.status) as TaskRecord['status'],
    ...(dependsOn.length > 0 ? { dependsOn } : {}),
    ...(unlock !== undefined ? { unlock } : {}),
    ...(row.archived_from !== null && row.archived_from !== undefined
      ? { archivedFrom: String(row.archived_from) as TaskRecord['status'] }
      : {}),
    ...(reportPending !== undefined ? { reportPending } : {}),
    ...(row.report_outcome !== null && row.report_outcome !== undefined
      ? { reportOutcome: String(row.report_outcome) as NonNullable<TaskRecord['reportOutcome']> }
      : {}),
    ...(summaryText !== undefined ? { reportSummary: { text: summaryText, at: 0 } } : {}),
    ...(row.primary_session_id !== null && row.primary_session_id !== undefined
      ? { primarySessionId: String(row.primary_session_id) }
      : {}),
  }
}

/** 同一 db 上的多个 task store 实例共享写版本（测试里可能另建 store 直写）。 */
const sqliteTaskRevisions = new WeakMap<object, { epoch: number }>()
function revisionStateOf(db: CommanderDatabase): { epoch: number } {
  const key = db as unknown as object
  let state = sqliteTaskRevisions.get(key)
  if (state === undefined) {
    state = { epoch: 0 }
    sqliteTaskRevisions.set(key, state)
  }
  return state
}

/** 调用方必须已在事务内。 */
function writeRecord(db: CommanderDatabase, record: TaskRecord): void {
  const write = taskToWrite(record)
  const values: SqlValue[] = TASK_COLUMNS.map((column) => {
    const value = write.row[column]
    return value === undefined ? null : value
  })
  db.stmt(TASK_UPSERT).run(...values)
  db.stmt('DELETE FROM task_timeline WHERE task_id = ?').run(record.id)
  db.stmt('DELETE FROM task_dependencies WHERE task_id = ?').run(record.id)
  const insertTimeline = db.stmt(
    'INSERT INTO task_timeline (task_id, ordinal, at, type, text, actor, changes_json, deps_json, reason, session_id, seq, round) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
  for (const [ordinal, item] of write.timeline.entries()) {
    const row = timelineToRow(record.id, item, ordinal)
    const value = (key: string): SqlValue => {
      const found = row[key]
      return found === undefined ? null : found
    }
    insertTimeline.run(
      value('task_id'), value('ordinal'), value('at'), value('type'), value('text'), value('actor'),
      value('changes_json'), value('deps_json'), value('reason'), value('session_id'), value('seq'), value('round'),
    )
  }
  const insertDependency = db.stmt(
    'INSERT INTO task_dependencies (task_id, depends_on, unlock_mode, ordinal) VALUES (?, ?, ?, ?)',
  )
  for (const dependency of write.dependencies) {
    insertDependency.run(record.id, dependency.dependsOn, dependency.unlockMode, dependency.ordinal)
  }
}

export function createSqliteTaskStore(db: CommanderDatabase): TaskStore {
  const revisionState = revisionStateOf(db)
  const listeners = new Set<(task: TaskRecord) => void>()
  const notify = (task: TaskRecord): void => {
    revisionState.epoch += 1
    for (const listener of [...listeners]) {
      try {
        listener(task)
      } catch {
        // 监听器失败不影响写入结果。
      }
    }
  }
  const read = (taskId: string): TaskRecord | undefined => {
    const row = db.stmt('SELECT * FROM tasks WHERE id = ?').get(taskId) as SqlRow | undefined
    if (row === undefined) return undefined
    return decodeTask(row, timelineOf(db, taskId), dependenciesOf(db, taskId))
  }

  return {
    get(taskId) {
      return read(taskId)
    },
    list() {
      const timelines = allTimelines(db)
      const dependencies = allDependencies(db)
      return (db.stmt('SELECT * FROM tasks ORDER BY created_at, id').all() as SqlRow[])
        .map((row) => decodeTask(row, timelines.get(String(row.id)) ?? [], dependencies.get(String(row.id)) ?? []))
    },
    async put(record) {
      await db.transaction(() => writeRecord(db, record))
      notify(record)
    },
    async appendTimeline(taskId, item, expectedVersion = null) {
      const next = await db.transaction(() => {
        const current = read(taskId)
        if (current === undefined) throw new MissingKeyError(taskId)
        if (expectedVersion !== null && current.version !== expectedVersion) {
          throw new VersionConflictError(`expected version ${expectedVersion}, got ${current.version}`)
        }
        const next: TaskRecord = {
          ...current,
          timeline: appendTimeline(current.timeline, item),
          version: current.version + 1,
          updatedAt: item.at,
          lastActivityAt: item.at,
        }
        writeRecord(db, next)
        return next
      })
      notify(next)
      return next
    },
    async update(taskId, mutate, expectedVersion = null) {
      const next = await db.transaction(() => {
        const current = read(taskId)
        if (current === undefined) throw new MissingKeyError(taskId)
        if (expectedVersion !== null && current.version !== expectedVersion) {
          throw new VersionConflictError(`expected version ${expectedVersion}, got ${current.version}`)
        }
        // 与 legacy updateWithVersion 一致：调用方负责改字段，version 统一 +1。
        const next = { ...mutate(current), version: current.version + 1 }
        writeRecord(db, next)
        return next
      })
      notify(next)
      return next
    },
    listDependencyFacts() {
      const rows = db.stmt(`SELECT id, title, status, archived_from, report_outcome, primary_session_id,
        json_extract(extra_json, '$.reportPending') AS report_pending,
        json_extract(extra_json, '$.reportSummary.text') AS report_summary_text,
        json_extract(extra_json, '$.unlock') AS unlock_json
        FROM tasks ORDER BY created_at, id`).all() as SqlRow[]
      const dependencies = allDependencies(db)
      return rows.map((row) => dependencyFactFromRow(row, dependencies.get(String(row.id)) ?? []))
    },
    revision() {
      return revisionState.epoch
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
