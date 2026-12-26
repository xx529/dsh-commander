// dispatches 表的 SQLite 仓储（终态记录，一次写入不更新）。
import type { DispatchRecord } from '../../schema.ts'
import type { DispatchStore } from '../dispatches.ts'
import type { CommanderDatabase, SqlRow } from './db.ts'
import { dispatchToRow, rowToDispatch } from './mappers.ts'

const DISPATCH_COLUMNS = [
  'id', 'v', 'task_id', 'created_at', 'model_suggestion', 'outcome', 'confirmed_by', 'round',
  'kind', 'request_id', 'session_title', 'extra_json',
] as const

const DISPATCH_UPSERT = `INSERT INTO dispatches (${DISPATCH_COLUMNS.join(', ')}) VALUES (${DISPATCH_COLUMNS.map(() => '?').join(', ')})
ON CONFLICT(id) DO UPDATE SET ${DISPATCH_COLUMNS.filter((column) => column !== 'id').map((column) => `${column} = excluded.${column}`).join(', ')}`

export function createSqliteDispatchStore(db: CommanderDatabase): DispatchStore {
  const read = (decisionId: string): DispatchRecord | undefined => {
    const row = db.stmt('SELECT * FROM dispatches WHERE id = ?').get(decisionId) as SqlRow | undefined
    return row === undefined ? undefined : rowToDispatch(row)
  }

  return {
    get(decisionId) {
      return read(decisionId)
    },
    async put(record) {
      const row = dispatchToRow(record)
      await db.write(() => {
        db.stmt(DISPATCH_UPSERT).run(...DISPATCH_COLUMNS.map((column) => row[column] ?? null))
      })
    },
    list() {
      return (db.stmt('SELECT * FROM dispatches ORDER BY created_at, id').all() as SqlRow[]).map(rowToDispatch)
    },
    listByTask(taskId) {
      return (db.stmt('SELECT * FROM dispatches WHERE task_id = ? ORDER BY created_at, id').all(taskId) as SqlRow[]).map(rowToDispatch)
    },
  }
}
