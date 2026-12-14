// 一次性 JSON → SQLite 迁移。
//
// 安全约束：
// - 只读旧 JSON，绝不修改/删除；
// - 迁移前先复制整棵 JSON 数据树到备份目录；已有 DB 先 VACUUM INTO 备份；
// - 所有写在一个 SQLite 事务里；任何校验失败回滚，旧 JSON 保持原样；
// - 幂等：pending 状态每次重跑；active 状态默认跳过（force 可强制）；
// - 校验：表记录数 + 全量逐条 deepStrictEqual（不只抽样），失败即回滚。
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import {
  isBoardEditRecord,
  isDispatchRecord,
  isSessionLinkRecord,
  isTaskRecord,
  isWorkspaceRecord,
  type BoardEditRecord,
  type DispatchRecord,
  type SessionLinkRecord,
  type TaskRecord,
  type WorkspaceRecord,
} from '../../schema.ts'
import { sessionLinkKey } from '../base.ts'
import { CommanderDatabase } from './db.ts'
import { createSqliteBoardEditStore } from './boardEdits.ts'
import { createSqliteDispatchStore } from './dispatches.ts'
import { createSqliteSessionStore } from './sessions.ts'
import { createSqliteTaskStore } from './tasks.ts'
import { createSqliteWorkspaceStore } from './workspaces.ts'

export const JSON_BUSINESS_TABLES = ['tasks', 'dispatches', 'sessions', 'workspaces', 'board_edits'] as const
export type JsonBusinessTable = (typeof JSON_BUSINESS_TABLES)[number]

export type JsonBusinessCounts = Record<JsonBusinessTable, number>

export interface JsonSourceRecord<T> {
  readonly key: string
  readonly file: string
  readonly record: T
}

export class JsonMigrationError extends Error {
  readonly code = 'json_migration_failed'
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'JsonMigrationError'
  }
}

export interface JsonMigrationOptions {
  readonly db: CommanderDatabase
  /** 旧 JSON 单元目录：.../storages/commander */
  readonly jsonDir: string
  /** 备份根：.../storages/commander-backups */
  readonly backupRoot: string
  /** 是否强制重跑（active 也可重跑）。 */
  readonly force?: boolean
  /** pending 预迁移：成功后仍保留 pending，下一次 Host 启动会再以最新 JSON 重跑并激活。 */
  readonly keepPending?: boolean
  readonly now?: () => number
  readonly logger?: {
    info?: (message: string) => void
    warn?: (message: string) => void
    error?: (message: string) => void
  }
}

export interface JsonMigrationResult {
  readonly skipped: boolean
  readonly state: 'pending' | 'active'
  readonly counts: JsonBusinessCounts
  readonly fingerprint: string
  readonly backupDir?: string
  readonly dbBackup?: string
  readonly durationMs: number
}

function validateTable<T>(
  table: JsonBusinessTable,
  validator: (value: unknown) => boolean,
): (value: unknown) => T {
  return (value: unknown): T => {
    if (!validator(value)) throw new JsonMigrationError(`json source table '${table}' contains an invalid record`)
    return value as T
  }
}

function readTable<T>(
  jsonDir: string,
  table: JsonBusinessTable,
  validate: (value: unknown) => T,
  keyOf: (record: T) => string,
): JsonSourceRecord<T>[] {
  const dir = join(jsonDir, table)
  if (!existsSync(dir)) return []
  const out: JsonSourceRecord<T>[] = []
  const files = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => entry.name)
    .sort()
  for (const file of files) {
    const path = join(dir, file)
    let document: unknown
    try {
      document = JSON.parse(readFileSync(path, 'utf8'))
    } catch (error) {
      throw new JsonMigrationError(`json source file '${path}' is not valid JSON`, { cause: error })
    }
    if (typeof document !== 'object' || document === null) {
      throw new JsonMigrationError(`json source file '${path}' is not a JSON object`)
    }
    const envelope = document as { version?: unknown; record?: unknown }
    if (envelope.version !== 1) {
      throw new JsonMigrationError(`json source file '${path}' has unsupported envelope version '${String(envelope.version)}'`)
    }
    const record = validate(envelope.record)
    const expectedKey = keyOf(record)
    const fileKey = file.slice(0, -'.json'.length)
    if (fileKey !== expectedKey) {
      throw new JsonMigrationError(`json source file '${path}' key '${fileKey}' != record key '${expectedKey}'`)
    }
    out.push({ key: fileKey, file: path, record })
  }
  return out
}

export function readJsonSource(jsonDir: string): {
  tasks: JsonSourceRecord<TaskRecord>[]
  dispatches: JsonSourceRecord<DispatchRecord>[]
  sessions: JsonSourceRecord<SessionLinkRecord>[]
  workspaces: JsonSourceRecord<WorkspaceRecord>[]
  board_edits: JsonSourceRecord<BoardEditRecord>[]
  counts: JsonBusinessCounts
} {
  const tasks = readTable(jsonDir, 'tasks', validateTable<TaskRecord>('tasks', isTaskRecord), (record) => record.id)
  const dispatches = readTable(jsonDir, 'dispatches', validateTable<DispatchRecord>('dispatches', isDispatchRecord), (record) => record.id)
  const sessions = readTable(
    jsonDir,
    'sessions',
    validateTable<SessionLinkRecord>('sessions', isSessionLinkRecord),
    (record) => sessionLinkKey(record.workspaceId, record.sessionId),
  )
  const workspaces = readTable(jsonDir, 'workspaces', validateTable<WorkspaceRecord>('workspaces', isWorkspaceRecord), (record) => record.id)
  const board_edits = readTable(jsonDir, 'board_edits', validateTable<BoardEditRecord>('board_edits', isBoardEditRecord), (record) => record.id)
  return {
    tasks,
    dispatches,
    sessions,
    workspaces,
    board_edits,
    counts: {
      tasks: tasks.length,
      dispatches: dispatches.length,
      sessions: sessions.length,
      workspaces: workspaces.length,
      board_edits: board_edits.length,
    },
  }
}

/** 迁移源指纹：每表 count、bytes、maxMtime；不读文件内容，成本低。 */
export function jsonSourceFingerprint(jsonDir: string): string {
  const tables: Record<string, { count: number; bytes: number; maxMtimeMs: number }> = {}
  for (const table of JSON_BUSINESS_TABLES) {
    const dir = join(jsonDir, table)
    const entry = { count: 0, bytes: 0, maxMtimeMs: 0 }
    if (existsSync(dir)) {
      for (const file of readdirSync(dir, { withFileTypes: true })) {
        if (!file.isFile() || !file.name.endsWith('.json')) continue
        const stat = statSync(join(dir, file.name))
        entry.count += 1
        entry.bytes += stat.size
        entry.maxMtimeMs = Math.max(entry.maxMtimeMs, stat.mtimeMs)
      }
    }
    tables[table] = entry
  }
  return JSON.stringify(tables)
}

function stamp(now: number): string {
  const date = new Date(now)
  const pad = (value: number, width = 2): string => String(value).padStart(width, '0')
  return `${String(date.getFullYear())}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

function uniquePath(base: string): string {
  let candidate = base
  let index = 1
  while (existsSync(candidate)) {
    candidate = `${base}-${String(index)}`
    index += 1
  }
  return candidate
}

/** 备份整棵 JSON 数据树（含 config；不含 sqlite/db 文件）。 */
export function backupJsonTree(jsonDir: string, backupRoot: string, now = Date.now()): string | undefined {
  if (!existsSync(jsonDir)) return undefined
  const dir = uniquePath(join(backupRoot, `json-${stamp(now)}`))
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  for (const entry of readdirSync(jsonDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    if (entry.name.startsWith('backup')) continue
    cpSync(join(jsonDir, entry.name), join(dir, entry.name), { recursive: true, preserveTimestamps: true })
  }
  const legacy = join(jsonDir, '..', 'commander.json')
  if (existsSync(legacy)) copyFileSync(legacy, join(dir, 'legacy-commander.json'))
  return dir
}

function backupDatabase(db: CommanderDatabase, backupRoot: string, now: number): string | undefined {
  const counts = db.stmt('SELECT COUNT(*) AS c FROM tasks').get() as { c?: number } | undefined
  if ((counts?.c ?? 0) === 0) return undefined
  mkdirSync(backupRoot, { recursive: true, mode: 0o700 })
  const dest = uniquePath(join(backupRoot, `commander-${stamp(now)}.sqlite3`))
  db.backupTo(dest)
  return dest
}

function clearBusinessTables(db: CommanderDatabase): void {
  db.stmt('DELETE FROM task_timeline').run()
  db.stmt('DELETE FROM task_dependencies').run()
  db.stmt('DELETE FROM board_edits').run()
  db.stmt('DELETE FROM sessions').run()
  db.stmt('DELETE FROM dispatches').run()
  db.stmt('DELETE FROM tasks').run()
  db.stmt('DELETE FROM workspaces').run()
}

function verifyAll(
  source: ReturnType<typeof readJsonSource>,
  stores: {
    tasks: ReturnType<typeof createSqliteTaskStore>
    dispatches: ReturnType<typeof createSqliteDispatchStore>
    sessions: ReturnType<typeof createSqliteSessionStore>
    workspaces: ReturnType<typeof createSqliteWorkspaceStore>
    boardEdits: ReturnType<typeof createSqliteBoardEditStore>
  },
): void {
  const compare = <T>(table: string, expected: readonly T[], actual: readonly T[], keyOf: (value: T) => string): void => {
    if (expected.length !== actual.length) {
      throw new JsonMigrationError(`migration verify failed: table '${table}' count ${actual.length} != ${expected.length}`)
    }
    const actualByKey = new Map(actual.map((record) => [keyOf(record), record]))
    for (const record of expected) {
      const found = actualByKey.get(keyOf(record))
      if (found === undefined || !isDeepStrictEqual(found, record)) {
        throw new JsonMigrationError(`migration verify failed: table '${table}' key '${keyOf(record)}' differs from source`)
      }
    }
  }
  compare('tasks', source.tasks.map((item) => item.record), stores.tasks.list(), (record) => record.id)
  compare('dispatches', source.dispatches.map((item) => item.record), stores.dispatches.list(), (record) => record.id)
  compare('sessions', source.sessions.map((item) => item.record), stores.sessions.list(), (record) => sessionLinkKey(record.workspaceId, record.sessionId))
  compare('workspaces', source.workspaces.map((item) => item.record), stores.workspaces.list(), (record) => record.id)
  compare('board_edits', source.board_edits.map((item) => item.record), stores.boardEdits.list(), (record) => record.id)
}

/**
 * 确保 SQLite 与 JSON 源一致。
 * - 无 `json_migration_state` 或状态为 pending：迁移并激活（keepPending=true 时保持 pending）；
 * - active 且指纹一致：跳过；
 * - active 且指纹变化：默认不覆盖 SQLite（DB 已是权威），只 warn；force 才重跑。
 */
export async function ensureJsonMigration(options: JsonMigrationOptions): Promise<JsonMigrationResult> {
  const started = Date.now()
  const now = options.now ?? Date.now
  const at = now()
  const state = options.db.meta('json_migration_state')
  const fingerprint = jsonSourceFingerprint(options.jsonDir)
  const previousFingerprint = options.db.meta('json_source_fingerprint')
  const force = options.force === true
  const shouldMigrate = state !== 'active' || force || (state === 'active' && previousFingerprint !== fingerprint && options.keepPending === true)
  if (!shouldMigrate) {
    if (state === 'active' && previousFingerprint !== undefined && previousFingerprint !== fingerprint) {
      options.logger?.warn?.(
        '[commander] JSON source changed after SQLite activation; SQLite remains authoritative. Use the migration CLI --force to re-import explicitly.',
      )
    }
    const countsRaw = options.db.meta('json_migration_counts')
    const counts = countsRaw === undefined
      ? { tasks: 0, dispatches: 0, sessions: 0, workspaces: 0, board_edits: 0 }
      : JSON.parse(countsRaw) as JsonBusinessCounts
    return {
      skipped: true,
      state: 'active',
      counts,
      fingerprint,
      durationMs: Date.now() - started,
    }
  }

  const source = readJsonSource(options.jsonDir)
  const backupDir = backupJsonTree(options.jsonDir, options.backupRoot, at)
  const dbBackup = backupDatabase(options.db, options.backupRoot, at)
  options.logger?.info?.(
    `[commander] migrating JSON -> SQLite: ${JSON.stringify(source.counts)} backup=${backupDir ?? '-'} dbBackup=${dbBackup ?? '-'}`,
  )

  const taskStore = createSqliteTaskStore(options.db)
  const dispatchStore = createSqliteDispatchStore(options.db)
  const sessionStore = createSqliteSessionStore(options.db)
  const workspaceStore = createSqliteWorkspaceStore(options.db)
  const boardEditStore = createSqliteBoardEditStore(options.db)

  try {
    await options.db.transaction(async () => {
      // 任务间依赖边可能先于被依赖任务插入；把外键检查推迟到 COMMIT。
      options.db.raw.exec('PRAGMA defer_foreign_keys = ON')
      clearBusinessTables(options.db)
      for (const item of source.workspaces) await workspaceStore.put(item.record)
      for (const item of source.tasks) await taskStore.put(item.record)
      for (const item of source.dispatches) await dispatchStore.put(item.record)
      for (const item of source.sessions) await sessionStore.upsert(item.record)
      for (const item of source.board_edits) await boardEditStore.put(item.record)
      verifyAll(source, {
        tasks: taskStore,
        dispatches: dispatchStore,
        sessions: sessionStore,
        workspaces: workspaceStore,
        boardEdits: boardEditStore,
      })
      options.db.setMeta('json_migration_state', options.keepPending === true ? 'pending' : 'active')
      options.db.setMeta('json_migration_at', String(at))
      options.db.setMeta('json_source_dir', options.jsonDir)
      options.db.setMeta('json_source_fingerprint', fingerprint)
      options.db.setMeta('json_migration_counts', JSON.stringify(source.counts))
      if (backupDir !== undefined) options.db.setMeta('json_migration_backup', backupDir)
      if (dbBackup !== undefined) options.db.setMeta('json_migration_db_backup', dbBackup)
    })
  } catch (error) {
    throw new JsonMigrationError(`JSON -> SQLite migration failed; old JSON left untouched: ${String((error as Error)?.message ?? error)}`, { cause: error })
  }

  return {
    skipped: false,
    state: options.keepPending === true ? 'pending' : 'active',
    counts: source.counts,
    fingerprint,
    ...(backupDir !== undefined ? { backupDir } : {}),
    ...(dbBackup !== undefined ? { dbBackup } : {}),
    durationMs: Date.now() - started,
  }
}

export interface RepairResult {
  readonly corruptBackup: string
  readonly migration: JsonMigrationResult
}

/**
 * 损坏恢复：把损坏 DB 改名保留，按 JSON 源重建；重建失败则恢复损坏文件。
 * 只在 Host 未持有 DB 时调用（CLI 或 startup 显式 opt-in）。
 */
export async function repairCommanderDatabase(options: {
  dbPath: string
  jsonDir: string
  backupRoot: string
  now?: () => number
  logger?: JsonMigrationOptions['logger']
}): Promise<RepairResult> {
  const at = (options.now ?? Date.now)()
  const corruptBackup = `${options.dbPath}.corrupt-${stamp(at)}`
  const moved: string[] = []
  for (const suffix of ['', '-wal', '-shm', '.lock']) {
    const from = `${options.dbPath}${suffix}`
    if (!existsSync(from)) continue
    const to = `${corruptBackup}${suffix}`
    renameSync(from, to)
    moved.push(to)
  }
  const db = CommanderDatabase.open({ path: options.dbPath })
  try {
    const migration = await ensureJsonMigration({
      db,
      jsonDir: options.jsonDir,
      backupRoot: options.backupRoot,
      force: true,
      ...(options.logger !== undefined ? { logger: options.logger } : {}),
    })
    db.close()
    return { corruptBackup, migration }
  } catch (error) {
    db.close()
    rmSync(options.dbPath, { force: true })
    rmSync(`${options.dbPath}-wal`, { force: true })
    rmSync(`${options.dbPath}-shm`, { force: true })
    for (const path of moved) {
      const suffix = path.slice(corruptBackup.length)
      try {
        renameSync(path, `${options.dbPath}${suffix}`)
      } catch {
        // 恢复尽力而为；原始错误更重要。
      }
    }
    throw error
  }
}
