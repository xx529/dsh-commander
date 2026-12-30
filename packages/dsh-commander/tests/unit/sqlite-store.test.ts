// SQLite 仓储：CRUD、timeline/dependsOn 往返、CAS、跨表事务回滚、单实例锁、WAL。
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFakeStorageDomain } from '../fakes/fakes.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { createSqliteStores } from '../../src/host/store/index.ts'
import { CommanderDatabase, DatabaseLockedError } from '../../src/host/store/sqlite/db.ts'
import { VersionConflictError } from '../../src/host/store/base.ts'
import type { BoardEditRecord, DispatchRecord, SessionLinkRecord, TaskRecord, WorkspaceRecord } from '../../src/host/schema.ts'

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'dshc-sqlite-store-'))
}

async function openStores(dir: string, dbName = 'commander.sqlite3') {
  const db = CommanderDatabase.open({ path: join(dir, dbName), lock: false })
  const domain = await createFakeStorageDomain().open(commanderDomainSpec)
  return { db, domain, stores: createSqliteStores(domain, db) }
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

test('sqlite task store round-trips timeline/dependsOn/unlock and CAS version', async () => {
  const dir = tempDir()
  try {
    const { db, stores } = await openStores(dir)
    await stores.tasks.put(task('task_a'))
    await stores.tasks.put(task('task_b'))
    const dependent = task('task_c', {
      dependsOn: ['task_a', 'task_b'],
      unlock: { task_b: 'report' },
      acceptance: [{
        id: 'acc_1', text: 'evidence', source: 'commander', state: 'evidence_present',
        derivedFrom: { sessionId: 'session-1', seq: 7 },
      }],
      timeline: [
        { at: 100, type: 'created', text: 'created', actor: 'commander' },
        {
          at: 200, type: 'gate', text: 'gate', actor: 'user',
          changes: [{ field: 'unlock.task_b', before: 'default', after: 'report' }],
          sessionId: 'session-1', seq: 9, round: 1,
        },
      ],
      comments: [{ id: 'cmt_sqlite_1', author: 'user', text: 'SQLite 评论', at: 250, round: 1, requestId: 'req_sqlite_cmt_1', status: 'draft' }],
    })
    await stores.tasks.put(dependent)

    const loaded = stores.tasks.get('task_c')
    assert.deepEqual(loaded, dependent)
    assert.deepEqual(loaded?.dependsOn, ['task_a', 'task_b'])
    assert.deepEqual(loaded?.unlock, { task_b: 'report' })
    assert.equal(loaded?.timeline.length, 2)
    assert.deepEqual(loaded?.comments, dependent.comments)
    assert.deepEqual(loaded?.timeline[1]?.changes, [{ field: 'unlock.task_b', before: 'default', after: 'report' }])

    const updated = await stores.tasks.update('task_c', (current) => ({ ...current, title: 'renamed' }), loaded?.version)
    assert.equal(updated.version, (loaded?.version ?? 0) + 1)
    assert.equal(updated.title, 'renamed')
    await assert.rejects(
      stores.tasks.update('task_c', (current) => current, loaded?.version),
      (error: unknown) => error instanceof VersionConflictError,
    )

    const withTimeline = await stores.tasks.appendTimeline('task_c', { at: 300, type: 'status', text: 'moved' }, updated.version)
    assert.equal(withTimeline.timeline.length, 3)
    assert.equal(withTimeline.version, updated.version + 1)

    assert.equal(stores.tasks.list().length, 3)
    db.close()

    const reopened = CommanderDatabase.open({ path: join(dir, 'commander.sqlite3'), lock: false })
    const domain = await createFakeStorageDomain().open(commanderDomainSpec)
    const stores2 = createSqliteStores(domain, reopened)
    assert.deepEqual(stores2.tasks.get('task_c'), withTimeline)
    reopened.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('sqlite sessions/workspaces/dispatches/board_edits CRUD', async () => {
  const dir = tempDir()
  try {
    const { db, stores } = await openStores(dir)
    const workspace: WorkspaceRecord = {
      v: 1, id: 'ws-1', name: 'WS', path: '/tmp/ws', allowed: true, summary: 's', summarySource: 'manual',
      capabilityPolicy: { mode: 'inherit' },
    }
    await stores.workspaces.put(workspace)
    await stores.workspaces.put({ ...workspace, id: 'ws-2' })
    await stores.workspaces.replaceAll([{ ...workspace, id: 'ws-1' }])
    assert.deepEqual(stores.workspaces.list().map((item) => item.id), ['ws-1'])
    const patched = await stores.workspaces.patch('ws-1', (current) => ({ ...current, summary: 'new' }))
    assert.equal(patched?.summary, 'new')

    await stores.tasks.put(task('task_d'))
    const session: SessionLinkRecord = {
      v: 1, sessionId: 'session-1', workspaceId: 'ws-1', taskId: 'task_d', role: 'work', mode: 'new',
      createdAt: 100, status: 'queued', round: 1,
    }
    await stores.sessions.upsert(session)
    assert.deepEqual(stores.sessions.get('ws-1', 'session-1'), session)
    const injected = await stores.sessions.patch('ws-1', 'session-1', (current) => ({
      ...current,
      status: 'running',
      lastInjected: { turnId: 'turn-1', seq: 3, at: 200 },
    }))
    assert.equal(injected?.status, 'running')
    assert.deepEqual(injected?.lastInjected, { turnId: 'turn-1', seq: 3, at: 200 })
    const missing = await stores.sessions.markMissing('ws-1', 'session-1')
    assert.equal(missing?.status, 'missing')
    assert.equal(stores.sessions.list().length, 1)

    const dispatch: DispatchRecord = {
      v: 1, id: 'dec_1', taskId: 'task_d', createdAt: 100, prefilter: {
        workspaceIds: ['ws-1'], sessionIds: [], scores: { 'ws-1': 1 }, truncated: false,
      },
      candidates: [{ workspaceId: 'ws-1', mode: 'new', score: 1 }],
      modelSuggestion: 'ws-1/new', jev: {
        provider: 'typesafe', endpoint: 'http://x', model: 'm', requestId: 'req-1', latencyMs: 1, ok: true,
      },
      outcome: 'confirmed', finalTarget: { workspaceId: 'ws-1', mode: 'new', sessionId: 'session-1' },
      confirmedBy: 'user', round: 1, kind: 'initial', brief: 'hello', requestId: 'req-1',
    }
    await stores.dispatches.put(dispatch)
    assert.deepEqual(stores.dispatches.get('dec_1'), dispatch)
    assert.deepEqual(stores.dispatches.list(), [dispatch])

    const edit: BoardEditRecord = {
      v: 1, id: 'edit_1', taskId: 'task_d', field: 'priority', before: 'normal', after: 'high',
      actor: 'user', at: 100, injectedAt: 200, injectionKey: 'key',
    }
    await stores.boardEdits.put(edit)
    assert.deepEqual(stores.boardEdits.get('edit_1'), edit)
    assert.deepEqual(stores.boardEdits.list(), [edit])
    db.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('sqlite cross-table transaction rolls back all writes', async () => {
  const dir = tempDir()
  try {
    const { db, stores } = await openStores(dir)
    await assert.rejects(
      stores.transaction(async () => {
        await stores.tasks.put(task('task_rollback'))
        await stores.sessions.upsert({
          v: 1, sessionId: 'session-r', workspaceId: 'ws-1', taskId: 'task_rollback', role: 'work',
          mode: 'new', createdAt: 1, status: 'queued',
        })
        throw new Error('boom')
      }),
      /boom/,
    )
    assert.equal(stores.tasks.get('task_rollback'), undefined)
    assert.equal(stores.sessions.get('ws-1', 'session-r'), undefined)

    // 写队列：并发 put 不应丢记录。
    await Promise.all(Array.from({ length: 20 }, (_, index) => stores.tasks.put(task(`task_q_${String(index)}`))))
    assert.equal(stores.tasks.list().length, 20)
    db.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('sqlite single-instance lock and WAL mode', async () => {
  const dir = tempDir()
  try {
    const path = join(dir, 'commander.sqlite3')
    const first = CommanderDatabase.open({ path, lock: true })
    assert.equal(String((first.raw.prepare('PRAGMA journal_mode').get() as { journal_mode: string }).journal_mode), 'wal')
    assert.throws(() => CommanderDatabase.open({ path, lock: true }), (error: unknown) => error instanceof DatabaseLockedError)
    first.close()
    const second = CommanderDatabase.open({ path, lock: true })
    second.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('sqlite schema version newer than plugin is rejected', async () => {
  const dir = tempDir()
  try {
    const path = join(dir, 'commander.sqlite3')
    const db = CommanderDatabase.open({ path, lock: false })
    db.setMeta('schema_version', '99')
    db.close()
    assert.throws(() => CommanderDatabase.open({ path, lock: false }), /newer than plugin schema/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
