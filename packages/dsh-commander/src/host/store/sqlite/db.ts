// SQLite 连接、单实例锁、schema 版本、事务与写串行。
//
// 只用 node:sqlite（DSH live: Electron 44.7.0 / Node 24.21.0 / SQLite 3.53.4），
// 不引入 better-sqlite3 等原生模块，保持 Host 零第三方运行时依赖。
import { AsyncLocalStorage } from 'node:async_hooks'
import {
  chmodSync,
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { MIGRATIONS, SCHEMA_VERSION } from './schema.ts'

export type SqlValue = string | number | null
export type SqlRow = Record<string, unknown>

export class DatabaseLockedError extends Error {
  readonly code = 'database_locked'
  readonly lockPath: string
  constructor(lockPath: string, message: string) {
    super(message)
    this.name = 'DatabaseLockedError'
    this.lockPath = lockPath
  }
}

export class DatabaseCorruptError extends Error {
  readonly code = 'database_corrupt'
  readonly databasePath: string
  constructor(databasePath: string, message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'DatabaseCorruptError'
    this.databasePath = databasePath
  }
}

export class SchemaVersionError extends Error {
  readonly code = 'schema_version'
  constructor(message: string) {
    super(message)
    this.name = 'SchemaVersionError'
  }
}

export interface OpenDatabaseOptions {
  /** `:memory:` 或绝对路径。 */
  readonly path: string
  /** 文件库默认加单实例锁；内存库/测试可关。 */
  readonly lock?: boolean
}

export interface DatabaseBackupResult {
  readonly path: string
  readonly bytes: number
}

function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

function acquireLock(lockPath: string): () => void {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = openSync(lockPath, 'wx', 0o600)
      try {
        writeFileSync(fd, String(process.pid))
      } finally {
        closeSync(fd)
      }
      let released = false
      return () => {
        if (released) return
        released = true
        try {
          if (readFileSync(lockPath, 'utf8').trim() === String(process.pid)) unlinkSync(lockPath)
        } catch {
          // 锁已被外部清理：无需再删。
        }
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      let owner = 0
      try {
        owner = Number(readFileSync(lockPath, 'utf8').trim())
      } catch {
        owner = 0
      }
      if (pidAlive(owner)) {
        throw new DatabaseLockedError(
          lockPath,
          `commander SQLite is already open by pid ${owner}; single-instance constraint violated (${lockPath})`,
        )
      }
      // 崩溃遗留的锁：清掉后重试一次。
      try {
        unlinkSync(lockPath)
      } catch {
        // 另一个进程可能刚清掉；下一轮会重新判断。
      }
    }
  }
  throw new DatabaseLockedError(lockPath, `failed to acquire commander SQLite lock (${lockPath})`)
}

function ensureDirFor(path: string): void {
  if (path === ':memory:') return
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
}

function readMeta(db: DatabaseSync, key: string): string | undefined {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value?: unknown } | undefined
  return typeof row?.value === 'string' ? row.value : undefined
}

function writeMeta(db: DatabaseSync, key: string, value: string): void {
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value)
}

function ensureSchema(db: DatabaseSync): void {
  db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT')
  const raw = readMeta(db, 'schema_version')
  const current = raw === undefined ? 0 : Number(raw)
  if (!Number.isInteger(current) || current < 0) throw new SchemaVersionError(`invalid meta.schema_version '${String(raw)}'`)
  if (current > SCHEMA_VERSION) {
    throw new SchemaVersionError(`database schema ${current} is newer than plugin schema ${SCHEMA_VERSION}; refusing to open`)
  }
  for (const migration of MIGRATIONS) {
    if (migration.version <= current) continue
    db.exec('BEGIN IMMEDIATE')
    try {
      migration.up(db)
      writeMeta(db, 'schema_version', String(migration.version))
      db.exec(`PRAGMA user_version = ${migration.version}`)
      db.exec('COMMIT')
    } catch (error) {
      try {
        db.exec('ROLLBACK')
      } catch {
        // 回滚失败时保留原始错误；连接仍会被 close。
      }
      throw error
    }
  }
}

export class CommanderDatabase {
  private readonly statements = new Map<string, StatementSync>()
  private readonly txContext = new AsyncLocalStorage<{ nested: boolean }>()
  private writeTail: Promise<void> = Promise.resolve()
  private savepointSeq = 0
  private closed = false
  private readonly releaseLock: (() => void) | undefined

  readonly path: string
  readonly raw: DatabaseSync

  private constructor(path: string, raw: DatabaseSync, releaseLock: (() => void) | undefined) {
    this.path = path
    this.raw = raw
    this.releaseLock = releaseLock
  }

  static open(options: OpenDatabaseOptions): CommanderDatabase {
    const fileBacked = options.path !== ':memory:'
    ensureDirFor(options.path)
    const lockPath = fileBacked && options.lock !== false ? `${options.path}.lock` : undefined
    // 先抢锁再 open/schema：否则两个进程会在 schema 迁移阶段同时写。
    const releaseLock = lockPath === undefined ? undefined : acquireLock(lockPath)
    let raw: DatabaseSync
    try {
      raw = new DatabaseSync(options.path)
      if (fileBacked) {
        // SQLite 默认按 umask 创建（常见 0644）；域数据是用户原话/工作区路径，收紧到 0600。
        chmodSync(options.path, 0o600)
        for (const suffix of ['-wal', '-shm']) {
          try {
            chmodSync(`${options.path}${suffix}`, 0o600)
          } catch {
            // WAL/SHM 可能尚未创建。
          }
        }
      }
    } catch (error) {
      releaseLock?.()
      throw new DatabaseCorruptError(options.path, `failed to open commander SQLite at ${options.path}`, { cause: error })
    }
    try {
      // 文件库用 WAL；:memory: 会返回 memory，不报错。
      raw.exec('PRAGMA journal_mode = WAL')
      raw.exec('PRAGMA synchronous = NORMAL')
      raw.exec('PRAGMA foreign_keys = ON')
      raw.exec('PRAGMA busy_timeout = 5000')
      const check = raw.prepare('PRAGMA quick_check').get() as Record<string, unknown> | undefined
      const verdict = check === undefined ? 'ok' : String(Object.values(check)[0] ?? 'ok')
      if (verdict !== 'ok') {
        throw new DatabaseCorruptError(options.path, `commander SQLite quick_check failed at ${options.path}: ${verdict}`)
      }
      ensureSchema(raw)
      return new CommanderDatabase(options.path, raw, releaseLock)
    } catch (error) {
      try {
        raw.close()
      } catch {
        // 已关闭/无法关闭都不再掩盖原始错误。
      }
      releaseLock?.()
      if (error instanceof DatabaseCorruptError || error instanceof SchemaVersionError) throw error
      throw new DatabaseCorruptError(options.path, `commander SQLite initialization failed at ${options.path}`, { cause: error })
    }
  }

  /** 预编译缓存；同一 SQL 只 prepare 一次。 */
  stmt(sql: string): StatementSync {
    if (this.closed) throw new Error('commander SQLite is closed')
    const found = this.statements.get(sql)
    if (found !== undefined) return found
    const prepared = this.raw.prepare(sql)
    this.statements.set(sql, prepared)
    return prepared
  }

  meta(key: string): string | undefined {
    return readMeta(this.raw, key)
  }

  setMeta(key: string, value: string): void {
    writeMeta(this.raw, key, value)
  }

  /** 串行写队列；事务上下文内的写直接执行（避免自己等自己）。 */
  write<T>(job: () => T | Promise<T>): Promise<T> {
    if (this.txContext.getStore() !== undefined) return Promise.resolve().then(job)
    const next = this.writeTail.then(job, job)
    this.writeTail = next.then(() => undefined, () => undefined)
    return next
  }

  /**
   * 事务：外层 BEGIN IMMEDIATE，嵌套用 SAVEPOINT。
   * 事务回调应只做数据库写与纯计算；不要 await 外部 I/O（会延长写锁窗口）。
   */
  async transaction<T>(fn: () => T | Promise<T>): Promise<T> {
    return this.write(async () => {
      const nested = this.txContext.getStore() !== undefined
      if (nested) {
        const name = `sp_${String(++this.savepointSeq)}`
        this.raw.exec(`SAVEPOINT ${name}`)
        try {
          const result = await this.txContext.run({ nested: true }, fn)
          this.raw.exec(`RELEASE ${name}`)
          return result
        } catch (error) {
          try {
            this.raw.exec(`ROLLBACK TO ${name}`)
            this.raw.exec(`RELEASE ${name}`)
          } catch {
            // 保留原始错误。
          }
          throw error
        }
      }
      this.raw.exec('BEGIN IMMEDIATE')
      try {
        const result = await this.txContext.run({ nested: false }, fn)
        this.raw.exec('COMMIT')
        return result
      } catch (error) {
        try {
          this.raw.exec('ROLLBACK')
        } catch {
          // 保留原始错误。
        }
        throw error
      }
    })
  }

  inTransaction(): boolean {
    return this.txContext.getStore() !== undefined
  }

  /** 一致性快照备份；目标文件必须不存在。 */
  backupTo(destination: string): DatabaseBackupResult {
    if (this.inTransaction()) throw new Error('cannot backup inside a transaction')
    const escaped = destination.replaceAll("'", "''")
    this.raw.exec(`VACUUM INTO '${escaped}'`)
    return { path: destination, bytes: statSync(destination).size }
  }

  checkpoint(): void {
    if (this.closed) return
    try {
      this.raw.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    } catch {
      // 备份/关闭尽力而为；真正失败会在 close 暴露。
    }
  }

  close(): void {
    if (this.closed) return
    this.checkpoint()
    this.closed = true
    try {
      this.raw.close()
    } finally {
      this.releaseLock?.()
    }
  }
}
