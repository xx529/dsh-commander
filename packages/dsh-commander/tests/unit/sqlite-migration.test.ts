// JSON → SQLite 迁移：全量校验、幂等、force、pending、失败回滚、损坏恢复。
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFakeStorageDomain } from '../fakes/fakes.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { createSqliteStores } from '../../src/host/store/index.ts'
import { CommanderDatabase, DatabaseCorruptError } from '../../src/host/store/sqlite/db.ts'
import {
  ensureJsonMigration,
  jsonSourceFingerprint,
  readJsonSource,
  repairCommanderDatabase,
} from '../../src/host/store/sqlite/migrate.ts'
import type { BoardEditRecord, DispatchRecord, SessionLinkRecord, TaskRecord, WorkspaceRecord } from '../../src/host/schema.ts'

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'dshc-sqlite-migration-'))
}

function writeRecord(dir: string, table: string, key: string, record: unknown): void {
  const tableDir = join(dir, table)
  mkdirSync(tableDir, { recursive: true })
  writeFileSync(join(tableDir, `${key}.json`), `${JSON.stringify({ version: 1, record }, null, 2)}\n`)
}

function task(id: string, patch: Partial<TaskRecord> = {}): TaskRecord {
  return {
    v: 1,
    id,
    title: `title-${id}`,
    goal: `goal-${id}`,
    status: 'draft',
    workspaceId: 'ws-1',
    priority: 'normal',
    commandId: '',
    assignments: [],
    acceptance: [],
    timeline: [{ at: 100, type: 'created', text: 'created' }],
    version: 1,
    createdAt: 100,
    updatedAt: 100,
    lastActivityAt: 100,
    ...patch,
  }
}

function seed(dir: string): void {
  writeRecord(dir, 'workspaces', 'ws-1', {
    v: 1, id: 'ws-1', name: 'WS', path: '/tmp/ws', allowed: true, summary: '', summarySource: 'manual',
    capabilityPolicy: { mode: 'inherit' },
  } satisfies WorkspaceRecord)
  writeRecord(dir, 'tasks', 'task_a', task('task_a'))
  writeRecord(dir, 'tasks', 'task_b', task('task_b'))
  writeRecord(dir, 'tasks', 'task_c', task('task_c', {
    dependsOn: ['task_a', 'task_b'],
    unlock: { task_b: 'report' },
    acceptance: [{ id: 'acc_1', text: 'e', source: 'commander', state: 'evidence_present' }],
    timeline: [
      { at: 100, type: 'created', text: 'created', actor: 'commander' },
      { at: 200, type: 'status', text: 'moved', actor: 'host', changes: [{ field: 'status', before: 'draft', after: 'queued' }] },
    ],
  }))
  writeRecord(dir, 'dispatches', 'dec_1', {
    v: 1, id: 'dec_1', taskId: 'task_c', createdAt: 100, prefilter: {
      workspaceIds: ['ws-1'], sessionIds: [], scores: { 'ws-1': 1 }, truncated: false,
    }, candidates: [{ workspaceId: 'ws-1', mode: 'new', score: 1 }], modelSuggestion: 'ws-1/new',
    jev: { provider: 'typesafe', endpoint: 'http://x', model: 'm', requestId: 'req-1', latencyMs: 1, ok: true },
    outcome: 'confirmed', finalTarget: { workspaceId: 'ws-1', mode: 'new', sessionId: 'session-1' },
    confirmedBy: 'user', round: 1, kind: 'initial', brief: 'hello', requestId: 'req-1',
  } satisfies DispatchRecord)
  writeRecord(dir, 'sessions', 'ws-1__session-1', {
    v: 1, sessionId: 'session-1', workspaceId: 'ws-1', taskId: 'task_c', role: 'work', mode: 'new',
    createdAt: 100, status: 'idle', round: 1, lastInjected: { turnId: '1', seq: 2, at: 300 },
  } satisfies SessionLinkRecord)
  writeRecord(dir, 'board_edits', 'edit_1', {
    v: 1, id: 'edit_1', taskId: 'task_c', field: 'priority', before: 'normal', after: 'high',
    actor: 'user', at: 100, injectedAt: 200, injectionKey: 'k',
  } satisfies BoardEditRecord)
}

async function open(dir: string) {
  const db = CommanderDatabase.open({ path: join(dir, 'commander.sqlite3'), lock: false })
  const domain = await createFakeStorageDomain().open(commanderDomainSpec)
  return { db, stores: createSqliteStores(domain, db) }
}

test('migration imports all business tables, verifies every record, and backs up JSON', async () => {
  const dir = tempDir()
  try {
    const jsonDir = join(dir, 'commander')
    seed(jsonDir)
    const { db, stores } = await open(dir)
    const result = await ensureJsonMigration({ db, jsonDir, backupRoot: join(dir, 'backups') })
    assert.equal(result.skipped, false)
    assert.deepEqual(result.counts, { tasks: 3, dispatches: 1, sessions: 1, workspaces: 1, board_edits: 1 })
    assert.equal(result.backupDir !== undefined && existsSync(result.backupDir), true)
    assert.equal(db.meta('json_migration_state'), 'active')
    assert.deepEqual(stores.tasks.get('task_c')?.dependsOn, ['task_a', 'task_b'])
    assert.deepEqual(stores.tasks.get('task_c')?.unlock, { task_b: 'report' })
    assert.equal(stores.tasks.list().length, 3)
    assert.equal(stores.sessions.list().length, 1)
    assert.equal(stores.boardEdits.list().length, 1)
    db.close()

    const source = readJsonSource(jsonDir)
    assert.deepEqual(source.counts, result.counts)
    assert.equal(jsonSourceFingerprint(jsonDir), result.fingerprint)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('migration is idempotent: active skips, force re-imports, keepPending stays pending', async () => {
  const dir = tempDir()
  try {
    const jsonDir = join(dir, 'commander')
    seed(jsonDir)
    const { db, stores } = await open(dir)
    const first = await ensureJsonMigration({ db, jsonDir, backupRoot: join(dir, 'backups') })
    assert.equal(first.state, 'active')

    const second = await ensureJsonMigration({ db, jsonDir, backupRoot: join(dir, 'backups') })
    assert.equal(second.skipped, true)

    writeRecord(jsonDir, 'tasks', 'task_d', task('task_d'))
    const third = await ensureJsonMigration({ db, jsonDir, backupRoot: join(dir, 'backups') })
    assert.equal(third.skipped, true, 'active DB is authoritative even if JSON changes')
    assert.equal(stores.tasks.get('task_d'), undefined)

    const forced = await ensureJsonMigration({ db, jsonDir, backupRoot: join(dir, 'backups'), force: true })
    assert.equal(forced.skipped, false)
    assert.notEqual(stores.tasks.get('task_d'), undefined)

    const pending = await ensureJsonMigration({ db, jsonDir, backupRoot: join(dir, 'backups'), force: true, keepPending: true })
    assert.equal(pending.state, 'pending')
    assert.equal(db.meta('json_migration_state'), 'pending')
    const activated = await ensureJsonMigration({ db, jsonDir, backupRoot: join(dir, 'backups') })
    assert.equal(activated.skipped, false)
    assert.equal(db.meta('json_migration_state'), 'active')
    db.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('migration failure leaves DB and source JSON untouched', async () => {
  const dir = tempDir()
  try {
    const jsonDir = join(dir, 'commander')
    seed(jsonDir)
    const { db, stores } = await open(dir)
    await ensureJsonMigration({ db, jsonDir, backupRoot: join(dir, 'backups') })
    const before = stores.tasks.get('task_a')
    writeRecord(jsonDir, 'tasks', 'task_bad', {
      ...task('task_bad'),
      status: 'not-a-status',
    })
    await assert.rejects(
      ensureJsonMigration({ db, jsonDir, backupRoot: join(dir, 'backups'), force: true }),
      /invalid record|migration failed/,
    )
    assert.deepEqual(stores.tasks.get('task_a'), before)
    assert.equal(stores.tasks.get('task_bad'), undefined)
    assert.equal(existsSync(join(jsonDir, 'tasks', 'task_bad.json')), true, '旧 JSON 不被删除/改写')
    db.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('corrupt SQLite is detected and repair rebuilds from JSON without losing the corrupt copy', async () => {
  const dir = tempDir()
  try {
    const jsonDir = join(dir, 'commander')
    seed(jsonDir)
    const dbPath = join(dir, 'commander.sqlite3')
    const { db } = await open(dir)
    await ensureJsonMigration({ db, jsonDir, backupRoot: join(dir, 'backups') })
    db.close()
    rmSync(`${dbPath}-wal`, { force: true })
    rmSync(`${dbPath}-shm`, { force: true })
    writeFileSync(dbPath, 'not a sqlite database')
    assert.throws(() => CommanderDatabase.open({ path: dbPath, lock: false }), (error: unknown) => error instanceof DatabaseCorruptError)

    const repaired = await repairCommanderDatabase({ dbPath, jsonDir, backupRoot: join(dir, 'backups') })
    assert.equal(existsSync(repaired.corruptBackup), true)
    const reopened = CommanderDatabase.open({ path: dbPath, lock: false })
    const domain = await createFakeStorageDomain().open(commanderDomainSpec)
    const stores = createSqliteStores(domain, reopened)
    assert.equal(stores.tasks.list().length, 3)
    reopened.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('migration source has no commands table and ignores deprecated commands dir', async () => {
  const dir = tempDir()
  try {
    const jsonDir = join(dir, 'commander')
    seed(jsonDir)
    mkdirSync(join(jsonDir, 'commands'), { recursive: true })
    writeFileSync(join(jsonDir, 'commands', 'cmd_old.json'), JSON.stringify({ version: 1, record: { v: 1, id: 'cmd_old' } }))
    const source = readJsonSource(jsonDir)
    assert.equal('commands' in source, false)
    const before = readFileSync(join(jsonDir, 'commands', 'cmd_old.json'), 'utf8')
    const { db } = await open(dir)
    const result = await ensureJsonMigration({ db, jsonDir, backupRoot: join(dir, 'backups') })
    assert.equal(result.counts.tasks, 3)
    assert.equal(readFileSync(join(jsonDir, 'commands', 'cmd_old.json'), 'utf8'), before)
    db.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
