// workspaces 表的 SQLite 仓储。
import type { WorkspaceRecord } from '../../schema.ts'
import type { WorkspaceStore } from '../workspaces.ts'
import type { CommanderDatabase, SqlRow } from './db.ts'
import { rowToWorkspace, workspaceToRow } from './mappers.ts'

const WORKSPACE_COLUMNS = [
  'id', 'v', 'name', 'path', 'allowed', 'summary', 'summary_source', 'summary_updated_at',
  'permission_preset', 'capability_policy_json',
] as const

const WORKSPACE_UPSERT = `INSERT INTO workspaces (${WORKSPACE_COLUMNS.join(', ')}) VALUES (${WORKSPACE_COLUMNS.map(() => '?').join(', ')})
ON CONFLICT(id) DO UPDATE SET ${WORKSPACE_COLUMNS.filter((column) => column !== 'id').map((column) => `${column} = excluded.${column}`).join(', ')}`

function writeWorkspace(db: CommanderDatabase, record: WorkspaceRecord): void {
  const row = workspaceToRow(record)
  db.stmt(WORKSPACE_UPSERT).run(...WORKSPACE_COLUMNS.map((column) => row[column] ?? null))
}

export function createSqliteWorkspaceStore(db: CommanderDatabase): WorkspaceStore {
  const read = (workspaceId: string): WorkspaceRecord | undefined => {
    const row = db.stmt('SELECT * FROM workspaces WHERE id = ?').get(workspaceId) as SqlRow | undefined
    return row === undefined ? undefined : rowToWorkspace(row)
  }

  return {
    get(workspaceId) {
      return read(workspaceId)
    },
    list() {
      return (db.stmt('SELECT * FROM workspaces ORDER BY name, id').all() as SqlRow[]).map(rowToWorkspace)
    },
    async put(record) {
      await db.write(() => writeWorkspace(db, record))
    },
    async patch(workspaceId, mutate) {
      return db.transaction(() => {
        const current = read(workspaceId)
        if (current === undefined) return undefined
        const next = mutate(current)
        writeWorkspace(db, next)
        return next
      })
    },
    async replaceAll(records) {
      return db.transaction(() => {
        const ids = records.map((record) => record.id)
        if (ids.length === 0) {
          db.stmt('DELETE FROM workspaces').run()
        } else {
          const placeholders = ids.map(() => '?').join(', ')
          db.stmt(`DELETE FROM workspaces WHERE id NOT IN (${placeholders})`).run(...ids)
        }
        for (const record of records) writeWorkspace(db, record)
        return records
      })
    },
  }
}
