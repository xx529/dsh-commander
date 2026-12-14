// tasks / task_timeline / task_dependencies 的 SQLite 仓储。
import type { TaskRecord, TaskTimelineItem } from '../../schema.ts'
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
    },
    async appendTimeline(taskId, item, expectedVersion = null) {
      return db.transaction(() => {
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
    },
    async update(taskId, mutate, expectedVersion = null) {
      return db.transaction(() => {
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
    },
  }
}
