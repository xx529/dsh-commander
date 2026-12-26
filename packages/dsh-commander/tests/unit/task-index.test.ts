// 任务变更广播内存索引：轻量事实 / 增量 counts 与全量 truth 一致、依赖派生一致、绕过订阅的写入会失效重建。
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFakeStorageDomain } from '../fakes/fakes.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { createStores, createSqliteStores } from '../../src/host/store/index.ts'
import { CommanderDatabase } from '../../src/host/store/sqlite/db.ts'
import { createTaskIndex, type TaskIndex } from '../../src/host/query/task-index.ts'
import { buildTaskView, countTaskStatuses } from '../../src/host/api/state.ts'
import type { DispatchRecord, TaskRecord } from '../../src/host/schema.ts'

function makeTask(id: string, patch: Partial<TaskRecord> = {}): TaskRecord {
  return {
    v: 1,
    id,
    title: `任务 ${id}`,
    goal: `目标 ${id}`,
    status: 'draft',
    workspaceId: 'ws-1',
    priority: 'normal',
    commandId: '',
    assignments: [],
    acceptance: [],
    timeline: [{ at: 1, type: 'created', text: 'created' }],
    version: 1,
    createdAt: 1,
    updatedAt: 1,
    lastActivityAt: 1,
    ...patch,
  }
}

/** 索引 vs 全量 truth：counts、每条轻量事实、buildTaskView 依赖派生字段逐项一致。 */
function assertIndexMatchesTruth(index: TaskIndex, stores: { tasks: { list(): TaskRecord[] } }): void {
  const truth = stores.tasks.list()
  const truthById = new Map(truth.map((task) => [task.id, task]))
  assert.deepEqual(index.counts(), countTaskStatuses(truth), 'counts must match full truth')
  assert.equal(index.size(), truth.length, 'fact count must match full truth')
  for (const task of truth) {
    const fact = index.lookup(task.id)
    assert.ok(fact !== undefined, `missing fact for ${task.id}`)
    assert.equal(fact.id, task.id)
    assert.equal(fact.title, task.title)
    assert.equal(fact.status, task.status)
    assert.deepEqual(fact.dependsOn ?? [], task.dependsOn ?? [])
    assert.deepEqual(fact.unlock ?? undefined, task.unlock ?? undefined)
    assert.equal(fact.archivedFrom, task.archivedFrom)
    assert.equal(fact.reportOutcome, task.reportOutcome)
    assert.equal(fact.reportPending !== undefined, task.reportPending !== undefined)
    assert.equal(fact.reportSummary?.text ?? '', task.reportSummary?.text ?? '')
    assert.equal(fact.primarySessionId, task.primarySessionId)
    // 用轻量事实构建的 TaskView 必须与用完整记录构建的完全一致（依赖/门控/阻塞/待办后继等派生字段）。
    const fromIndex = buildTaskView(task, { lookup: (id) => index.lookup(id), tasks: index.all() })
    const fromTruth = buildTaskView(task, { lookup: (id) => truthById.get(id), tasks: truth })
    assert.deepEqual(fromIndex, fromTruth, `view mismatch for ${task.id}`)
  }
}

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'dshc-task-index-'))
}

test('SQLite：增量 counts / 轻量事实随写入更新，始终与全量 truth 一致（依赖/归档/取消/报告）', async () => {
  const dir = tempDir()
  const db = CommanderDatabase.open({ path: join(dir, 'commander.sqlite3'), lock: false })
  try {
    const domain = await createFakeStorageDomain().open(commanderDomainSpec)
    const stores = createSqliteStores(domain, db)
    await stores.tasks.put(makeTask('a', { status: 'draft' }))
    await stores.tasks.put(makeTask('b', { status: 'proposed', dependsOn: ['a'], unlock: { a: 'report' } }))
    await stores.tasks.put(makeTask('c', { status: 'done' }))
    await stores.tasks.put(makeTask('d', { status: 'running', primarySessionId: 'sess-1', assignments: ['sess-1'] }))
    await stores.tasks.put(makeTask('e', { status: 'archived', archivedFrom: 'done', archivedAt: 5 }))
    await stores.tasks.put(makeTask('f', { status: 'cancelled' }))

    const index = createTaskIndex(stores.tasks)
    index.sync()
    assertIndexMatchesTruth(index, stores)
    assert.deepEqual(index.idsByPrimarySession('sess-1'), ['d'])
    assert.equal(index.counts().draft, 1)
    assert.equal(index.counts().proposed, 1)
    assert.equal(index.counts().archived, 1)

    // 状态迁移：draft → done（计数增减）
    await stores.tasks.update('a', (task) => ({ ...task, status: 'done', updatedAt: 2 }))
    assertIndexMatchesTruth(index, stores)
    assert.equal(index.counts().draft, 0)
    assert.equal(index.counts().done, 2)

    // 依赖上游报告可开闸（report 档）：b 的 gatingWaitingFor 随之变化
    await stores.tasks.update('a', (task) => ({
      ...task,
      status: 'review',
      reportOutcome: 'delivered',
      reportSummary: { text: '上游已交付', at: 3 },
    }))
    assertIndexMatchesTruth(index, stores)
    assert.deepEqual(index.lookup('b')?.dependsOn, ['a'])
    assert.equal(index.lookup('a')?.reportOutcome, 'delivered')

    // 待报标记出现又清除（reportPending 存在性必须被索引保留）
    await stores.tasks.update('b', (task) => ({ ...task, status: 'review', reportPending: { since: 4 } }))
    assertIndexMatchesTruth(index, stores)
    assert.equal(index.lookup('b')?.reportPending !== undefined, true)
    await stores.tasks.update('b', (task) => {
      const { reportPending: _pending, ...rest } = task
      return { ...rest, reportOutcome: 'delivered', reportSummary: { text: '完成', at: 6 } }
    })
    assertIndexMatchesTruth(index, stores)
    assert.equal(index.lookup('b')?.reportPending, undefined)

    // 归档 / 恢复取消 / 新增任务 / appendTimeline（只改 timeline，不改计数）
    await stores.tasks.update('c', (task) => ({ ...task, status: 'archived', archivedFrom: 'done', archivedAt: 7 }))
    await stores.tasks.update('f', (task) => ({ ...task, status: 'draft' }))
    await stores.tasks.put(makeTask('g', { status: 'queued' }))
    await stores.tasks.appendTimeline('d', { at: 8, type: 'progress', text: '运行中' })
    assertIndexMatchesTruth(index, stores)
    assert.equal(index.counts().archived, 2)
    assert.equal(index.counts().cancelled, 0)
    assert.equal(index.counts().queued, 1)
    assert.equal(index.lookup('d')?.status, 'running')

    // 删除依赖边（dependsOn 清空）后事实同步
    await stores.tasks.update('b', (task) => {
      const { dependsOn: _d, unlock: _u, ...rest } = task
      return rest
    })
    assertIndexMatchesTruth(index, stores)
    assert.deepEqual(index.lookup('b')?.dependsOn ?? [], [])

    index.dispose()
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('SQLite：绕过本实例订阅的写入（另建 store 实例）按 revision 检测并重建', async () => {
  const dir = tempDir()
  const db = CommanderDatabase.open({ path: join(dir, 'commander.sqlite3'), lock: false })
  try {
    const domain = await createFakeStorageDomain().open(commanderDomainSpec)
    const stores = createSqliteStores(domain, db)
    await stores.tasks.put(makeTask('t1', { status: 'running', primarySessionId: 'sess-a' }))
    const index = createTaskIndex(stores.tasks)
    index.sync()
    assert.equal(index.counts().running, 1)

    // 另一个 store 实例（共享同一 db）写入：本实例的 subscribe 不会触发，revision 会跳变。
    const otherDomain = await createFakeStorageDomain().open(commanderDomainSpec)
    const other = createSqliteStores(otherDomain, db)
    await other.tasks.put(makeTask('t2', { status: 'review' }))
    await other.tasks.update('t1', (task) => ({ ...task, status: 'done' }))

    assert.deepEqual(index.counts(), countTaskStatuses(stores.tasks.list()))
    assert.equal(index.counts().running, 0)
    assert.equal(index.counts().review, 1)
    assert.equal(index.counts().done, 1)
    assert.equal(index.lookup('t2')?.status, 'review')
    // primarySessionId 没变：会话 → 任务索引仍应保留 t1（与 status 无关）。
    assert.deepEqual(index.idsByPrimarySession('sess-a'), ['t1'])
    assertIndexMatchesTruth(index, stores)
    index.dispose()
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('legacy JSON：同 domain 的另一个 store 实例直写后，索引在下次读取时重建', async () => {
  const storage = createFakeStorageDomain()
  const domainA = await storage.open(commanderDomainSpec)
  const storesA = createStores(domainA)
  await storesA.tasks.put(makeTask('l1', { status: 'draft' }))
  const index = createTaskIndex(storesA.tasks)
  index.sync()
  assert.equal(index.counts().draft, 1)

  // 同 medium 的第二个 domain/store 实例（测试里常见：apply 后另建 stores 直写）。
  const domainB = await storage.open(commanderDomainSpec)
  const storesB = createStores(domainB)
  await storesB.tasks.put(makeTask('l2', { status: 'blocked' }))
  await storesB.tasks.update('l1', (task) => ({ ...task, status: 'done' }))

  assert.equal(index.counts().draft, 0)
  assert.equal(index.counts().done, 1)
  assert.equal(index.counts().blocked, 1)
  assert.equal(index.lookup('l2')?.status, 'blocked')
  assertIndexMatchesTruth(index, storesA)
  index.dispose()
})

function makeDispatch(id: string, taskId: string, createdAt: number): DispatchRecord {
  return {
    v: 1,
    id,
    taskId,
    createdAt,
    prefilter: { workspaceIds: [], sessionIds: [], scores: {}, truncated: false },
    candidates: [],
    modelSuggestion: '',
    jev: { provider: 'none', endpoint: '', model: '', requestId: 'req', latencyMs: 0, ok: false },
    outcome: 'auto',
    round: 1,
    kind: 'initial',
  }
}

test('dispatches.listByTask：SQLite 与 legacy 都只返回该任务且按 created_at, id 排序（广播不再全表扫 dispatch）', async () => {
  const dir = tempDir()
  const db = CommanderDatabase.open({ path: join(dir, 'commander.sqlite3'), lock: false })
  try {
    const sqlite = createSqliteStores(await createFakeStorageDomain().open(commanderDomainSpec), db)
    await sqlite.tasks.put(makeTask('t1'))
    await sqlite.tasks.put(makeTask('t2'))
    for (const [id, taskId, at] of [['d3', 't2', 5], ['d2', 't1', 20], ['d1', 't1', 10]] as const) {
      await sqlite.dispatches.put(makeDispatch(id, taskId, at))
    }
    assert.deepEqual(sqlite.dispatches.listByTask('t1').map((row) => row.id), ['d1', 'd2'])
    assert.deepEqual(sqlite.dispatches.listByTask('t1'), sqlite.dispatches.list().filter((row) => row.taskId === 't1'))
    assert.deepEqual(sqlite.dispatches.listByTask('missing'), [])

    const legacy = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
    for (const [id, taskId, at] of [['d3', 't2', 5], ['d2', 't1', 20], ['d1', 't1', 10]] as const) {
      await legacy.dispatches.put(makeDispatch(id, taskId, at))
    }
    assert.deepEqual(legacy.dispatches.listByTask('t1').map((row) => row.id), ['d1', 'd2'])
    assert.deepEqual(
      legacy.dispatches.listByTask('t1').map((row) => row.id).sort(),
      legacy.dispatches.list().filter((row) => row.taskId === 't1').map((row) => row.id).sort(),
    )
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
