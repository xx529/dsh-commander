// sessions 表的 SQLite 仓储（复合主键 workspace_id + session_id）。
import type { SessionLinkRecord } from '../../schema.ts'
import type { SessionStore } from '../sessions.ts'
import type { CommanderDatabase, SqlRow } from './db.ts'
import { rowToSession, sessionToRow } from './mappers.ts'

const SESSION_COLUMNS = [
  'workspace_id', 'session_id', 'v', 'task_id', 'role', 'mode', 'created_at',
  'last_injected_turn_id', 'last_injected_seq', 'last_injected_at', 'round', 'status',
  'generation', 'retired_at',
] as const

const SESSION_UPSERT = `INSERT INTO sessions (${SESSION_COLUMNS.join(', ')}) VALUES (${SESSION_COLUMNS.map(() => '?').join(', ')})
ON CONFLICT(workspace_id, session_id) DO UPDATE SET ${SESSION_COLUMNS.filter((column) => column !== 'workspace_id' && column !== 'session_id').map((column) => `${column} = excluded.${column}`).join(', ')}`

function writeSession(db: CommanderDatabase, record: SessionLinkRecord): void {
  const row = sessionToRow(record)
  db.stmt(SESSION_UPSERT).run(...SESSION_COLUMNS.map((column) => row[column] ?? null))
}

export function createSqliteSessionStore(db: CommanderDatabase): SessionStore {
  const read = (workspaceId: string, sessionId: string): SessionLinkRecord | undefined => {
    const row = db.stmt('SELECT * FROM sessions WHERE workspace_id = ? AND session_id = ?').get(workspaceId, sessionId) as SqlRow | undefined
    return row === undefined ? undefined : rowToSession(row)
  }

  return {
    get(workspaceId, sessionId) {
      return read(workspaceId, sessionId)
    },
    list() {
      return (db.stmt('SELECT * FROM sessions ORDER BY created_at, workspace_id, session_id').all() as SqlRow[]).map(rowToSession)
    },
    async upsert(record) {
      await db.write(() => writeSession(db, record))
    },
    async patch(workspaceId, sessionId, mutate) {
      return db.transaction(() => {
        const current = read(workspaceId, sessionId)
        if (current === undefined) return undefined
        const next = mutate(current)
        writeSession(db, next)
        return next
      })
    },
    async markMissing(workspaceId, sessionId) {
      return db.transaction(() => {
        const current = read(workspaceId, sessionId)
        if (current === undefined) return undefined
        if (current.status === 'missing') return current
        const next: SessionLinkRecord = { ...current, status: 'missing' }
        writeSession(db, next)
        return next
      })
    },
  }
}
