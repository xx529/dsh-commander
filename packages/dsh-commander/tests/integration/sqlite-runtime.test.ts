// 生产 SQLite 路径的 Host 集成烟测：JSON 迁移 → HTTP/state/detail 行为不变。
// 这个文件显式设置 DSH_COMMANDER_STORE=sqlite；其余旧集成用例仍走 legacy JSON fake。
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { apply } from '../../src/host/index.ts'
import {
  createFakeAgents,
  createFakeCtx,
  createFakeSessions,
  createFakeSessionController,
  createFakeStorageDomain,
  createFakeWebServer,
  createFakeWorkspaceRegistry,
  disposeAll,
} from '../fakes/fakes.ts'
import type { DispatchRecord, SessionLinkRecord, TaskRecord, WorkspaceRecord } from '../../src/host/schema.ts'

const WORKSPACES = [
  { id: 'ws-1', name: 'WS', path: '/tmp/ws' },
  { id: 'ws-2', name: 'WS2', path: '/tmp/ws2' },
]

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'dshc-sqlite-runtime-'))
}

function writeRecord(dir: string, table: string, key: string, record: unknown): void {
  const tableDir = join(dir, table)
  mkdirSync(tableDir, { recursive: true })
  writeFileSync(join(tableDir, `${key}.json`), `${JSON.stringify({ version: 1, record }, null, 2)}\n`)
}

function seed(dir: string): void {
  const workspace: WorkspaceRecord = {
    v: 1, id: 'ws-1', name: 'WS', path: '/tmp/ws', allowed: true, summary: 'summary', summarySource: 'manual',
    capabilityPolicy: { mode: 'inherit' },
  }
  const task: TaskRecord = {
    v: 1, id: 'task_sqlite_1', title: 'SQLite task', goal: 'goal', status: 'review', workspaceId: 'ws-1',
    priority: 'high', commandId: '', assignments: ['session-1'], primarySessionId: 'session-1',
    acceptance: [{ id: 'acc_1', text: 'delivered', source: 'commander', state: 'evidence_present' }],
    dependsOn: [], timeline: [{ at: 100, type: 'created', text: 'created', actor: 'commander' }],
    version: 2, createdAt: 100, updatedAt: 200, lastActivityAt: 200, statusEnteredAt: 200,
  }
  const session: SessionLinkRecord = {
    v: 1, sessionId: 'session-1', workspaceId: 'ws-1', taskId: 'task_sqlite_1', role: 'work', mode: 'new',
    createdAt: 100, status: 'idle', round: 1, lastInjected: { turnId: '1', seq: 5, at: 200 },
  }
  const dispatch: DispatchRecord = {
    v: 1, id: 'dec_sqlite_1', taskId: 'task_sqlite_1', createdAt: 100, prefilter: {
      workspaceIds: ['ws-1'], sessionIds: [], scores: { 'ws-1': 1 }, truncated: false,
    }, candidates: [{ workspaceId: 'ws-1', mode: 'new', score: 1 }], modelSuggestion: 'ws-1/new',
    jev: { provider: 'typesafe', endpoint: 'http://x', model: 'm', requestId: 'req-1', latencyMs: 1, ok: true },
    outcome: 'confirmed', finalTarget: { workspaceId: 'ws-1', mode: 'new', sessionId: 'session-1' },
    confirmedBy: 'user', round: 1, kind: 'initial', brief: 'brief', requestId: 'req-1',
  }
  writeRecord(dir, 'workspaces', workspace.id, workspace)
  writeRecord(dir, 'tasks', task.id, task)
  writeRecord(dir, 'sessions', 'ws-1__session-1', session)
  writeRecord(dir, 'dispatches', dispatch.id, dispatch)
  writeRecord(dir, 'board_edits', 'edit_sqlite_1', {
    v: 1, id: 'edit_sqlite_1', taskId: 'task_sqlite_1', field: 'priority', before: 'normal', after: 'high',
    actor: 'user', at: 150, injectedAt: 250, injectionKey: 'key',
  })
}

async function createHost(storage: ReturnType<typeof createFakeStorageDomain>) {
  const webServer = createFakeWebServer()
  const controller = createFakeSessionController()
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer,
      sessionController: controller,
      agents: createFakeAgents(),
      workspaceRegistry: createFakeWorkspaceRegistry(WORKSPACES),
      sessions: createFakeSessions([{ id: 'session-existing', cwd: '/tmp/ws', workspaceId: 'ws-1' }]),
    },
  })
  await apply(ctx)
  return { ctx, webServer, controller }
}

test('runtime SQLite: migrate JSON, serve state/detail, persist across restart, keep config JSON', async () => {
  const root = tempDir()
  const jsonDir = join(root, 'commander')
  const dbPath = join(root, 'commander.sqlite3')
  const previous = {
    store: process.env.DSH_COMMANDER_STORE,
    sqlite: process.env.DSH_COMMANDER_SQLITE_PATH,
    json: process.env.DSH_COMMANDER_JSON_DIR,
    backup: process.env.DSH_COMMANDER_BACKUP_ROOT,
  }
  process.env.DSH_COMMANDER_STORE = 'sqlite'
  process.env.DSH_COMMANDER_SQLITE_PATH = dbPath
  process.env.DSH_COMMANDER_JSON_DIR = jsonDir
  process.env.DSH_COMMANDER_BACKUP_ROOT = join(root, 'backups')
  try {
    seed(jsonDir)
    const storage = createFakeStorageDomain()
    const first = await createHost(storage)
    const state = await first.webServer.invoke('GET', '/commander/state')
    assert.equal(state.status, 200)
    const body = state.body as { tasks: Array<{ id: string; status: string; title: string }>; counts: Record<string, number> }
    assert.equal(body.tasks.length, 1)
    assert.equal(body.tasks[0]?.id, 'task_sqlite_1')
    assert.equal(body.tasks[0]?.title, 'SQLite task')
    assert.equal(body.tasks[0]?.status, 'review')
    assert.equal(body.counts.review, 1)

    const detail = await first.webServer.invoke('GET', '/commander/tasks/task_sqlite_1')
    assert.equal(detail.status, 200)
    const detailBody = detail.body as { task: { id: string }; acceptance: unknown[]; timeline: unknown[]; dispatches: unknown[] }
    assert.equal(detailBody.task.id, 'task_sqlite_1')
    assert.equal(detailBody.timeline.length, 1)
    assert.equal(detailBody.acceptance.length, 1)
    assert.equal(detailBody.dispatches.length, 1)

    const config = await first.webServer.invoke('GET', '/commander/config')
    assert.equal(config.status, 200)
    assert.equal(existsSync(dbPath), true)
    const legacyTasks = storage.mediums.get('commander')?.get('tasks')
    assert.equal(legacyTasks?.size ?? 0, 0, '业务表不再写 legacy JSON domain')

    const db = new DatabaseSync(dbPath, { readOnly: true })
    assert.equal((db.prepare('SELECT COUNT(*) AS c FROM tasks').get() as { c: number }).c, 1)
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as Array<{ name: string }>
    assert.equal(tables.some((table) => table.name === 'config'), false, 'config 不进 SQLite')
    assert.equal(tables.some((table) => table.name === 'commands'), false, 'commands 死表已删除')
    db.close()
    disposeAll(first.ctx)

    // Host 重启：同一 fake storage（config JSON 介质）+ 同一 SQLite 路径。
    const second = await createHost(storage)
    const state2 = await second.webServer.invoke('GET', '/commander/state')
    const body2 = state2.body as { tasks: Array<{ id: string }> }
    assert.equal(body2.tasks.length, 1)
    assert.equal(body2.tasks[0]?.id, 'task_sqlite_1')
    disposeAll(second.ctx)
  } finally {
    for (const [key, value] of Object.entries({
      DSH_COMMANDER_STORE: previous.store,
      DSH_COMMANDER_SQLITE_PATH: previous.sqlite,
      DSH_COMMANDER_JSON_DIR: previous.json,
      DSH_COMMANDER_BACKUP_ROOT: previous.backup,
    })) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    rmSync(root, { recursive: true, force: true })
  }
})
