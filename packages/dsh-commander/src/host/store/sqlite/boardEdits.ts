// board_edits 表的 SQLite 仓储。
import type { BoardEditRecord } from '../../schema.ts'
import type { BoardEditStore } from '../boardEdits.ts'
import type { CommanderDatabase, SqlRow } from './db.ts'
import { boardEditToRow, rowToBoardEdit } from './mappers.ts'

const BOARD_EDIT_COLUMNS = [
  'id', 'v', 'task_id', 'field', 'before_json', 'after_json', 'actor', 'at', 'injected_at',
  'injection_key',
] as const

const BOARD_EDIT_UPSERT = `INSERT INTO board_edits (${BOARD_EDIT_COLUMNS.join(', ')}) VALUES (${BOARD_EDIT_COLUMNS.map(() => '?').join(', ')})
ON CONFLICT(id) DO UPDATE SET ${BOARD_EDIT_COLUMNS.filter((column) => column !== 'id').map((column) => `${column} = excluded.${column}`).join(', ')}`

export function createSqliteBoardEditStore(db: CommanderDatabase): BoardEditStore {
  const read = (editId: string): BoardEditRecord | undefined => {
    const row = db.stmt('SELECT * FROM board_edits WHERE id = ?').get(editId) as SqlRow | undefined
    return row === undefined ? undefined : rowToBoardEdit(row)
  }

  return {
    get(editId) {
      return read(editId)
    },
    async put(record) {
      const row = boardEditToRow(record)
      await db.write(() => {
        db.stmt(BOARD_EDIT_UPSERT).run(...BOARD_EDIT_COLUMNS.map((column) => row[column] ?? null))
      })
    },
    list() {
      return (db.stmt('SELECT * FROM board_edits ORDER BY at, id').all() as SqlRow[]).map(rowToBoardEdit)
    },
  }
}
