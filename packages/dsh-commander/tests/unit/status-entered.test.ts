// 看板列内排序键 statusEnteredAt：状态迁移写入、旧记录回填、API 投影。
// 契约：docs/architecture/board-status-entered-sort-contract-patch.md
import test from 'node:test'
import assert from 'node:assert/strict'
import type { TaskRecord } from '../../src/host/schema.ts'
import { transitionTask, type TransitionActor, type TransitionContext } from '../../src/host/tasks/state-machine.ts'
import { backfillStatusEnteredAt, deriveStatusEnteredAt } from '../../src/host/tasks/status-entered.ts'
import { buildTaskView } from '../../src/host/api/state.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { createFakeStorageDomain } from '../fakes/fakes.ts'

function task(overrides: Partial<TaskRecord> = {}): TaskRecord {
  return {
    v: 1,
    id: 'task_status_entered',
    title: 'T',
    goal: 'G',
    status: 'draft',
    workspaceId: 'ws',
    priority: 'normal',
    commandId: '',
    assignments: [],
    acceptance: [],
    timeline: [{ at: 1, type: 'created', text: 'created' }],
    version: 1,
    createdAt: 1,
    updatedAt: 1,
    lastActivityAt: 1,
    ...overrides,
  }
}

const acceptance = [{ id: 'acc_1', text: 'A', source: 'commander' as const, state: 'evidence_present' as const }]

interface EdgeCase {
  name: string
  from: TaskRecord['status']
  to: TaskRecord['status']
  actor: TransitionActor
  overrides?: Partial<TaskRecord>
  context?: Omit<TransitionContext, 'actor'>
}

const EDGE_CASES: readonly EdgeCase[] = [
  { name: 'dispatch draft→queued', from: 'draft', to: 'queued', actor: 'host_dispatch', overrides: { primarySessionId: 's1' } },
  { name: '开跑 queued→running', from: 'queued', to: 'running', actor: 'host_turn', overrides: { primarySessionId: 's1' } },
  { name: 'block running→blocked', from: 'running', to: 'blocked', actor: 'commander_tool', context: { blockReason: '等审批' } },
  {
    name: 'recover blocked→running',
    from: 'blocked',
    to: 'running',
    actor: 'commander_tool',
    overrides: { primarySessionId: 's1', block: { reason: '等审批', code: 'manual', since: 1 } },
  },
  { name: 'report running→review', from: 'running', to: 'review', actor: 'commander_tool', overrides: { acceptance } },
  { name: 'accept review→done', from: 'review', to: 'done', actor: 'user_accept', overrides: { acceptance } },
  { name: 'cancel running→cancelled', from: 'running', to: 'cancelled', actor: 'user_cancel' },
  {
    name: '返工 review→queued',
    from: 'review',
    to: 'queued',
    actor: 'host_dispatch',
    overrides: { acceptance, primarySessionId: 's1' },
  },
  { name: 'archive done→archived', from: 'done', to: 'archived', actor: 'user_archive' },
]

test('每种状态迁移都把 statusEnteredAt 写成迁移时刻', async () => {
  for (const item of EDGE_CASES) {
    const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
    await stores.tasks.put(task({ status: item.from, statusEnteredAt: 1, ...(item.overrides ?? {}) }))
    const result = await transitionTask({ stores, now: () => 500 }, {
      taskId: 'task_status_entered',
      to: item.to,
      actor: item.actor,
      ...(item.context !== undefined ? { context: item.context } : {}),
    })
    assert.equal(result.ok, true, item.name)
    const stored = stores.tasks.get('task_status_entered')
    assert.equal(stored?.status, item.to, item.name)
    assert.equal(stored?.statusEnteredAt, 500, item.name)
    assert.equal(stored?.updatedAt, 500, item.name)
  }
})

test('同一状态 no-op 与同状态报告更新都不改 statusEnteredAt', async () => {
  const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  await stores.tasks.put(task({
    status: 'review',
    statusEnteredAt: 300,
    acceptance,
    reportPending: { since: 300, sessionId: 's1' },
  }))
  // 同一状态 transitionTask（report 整理时 nextStatus===current.status 的入口）返回 no-op，不写盘。
  const same = await transitionTask({ stores, now: () => 900 }, { taskId: 'task_status_entered', to: 'review', actor: 'commander_tool' })
  assert.equal(same.ok, true)
  if (same.ok) assert.equal(same.changed, false)
  assert.equal(stores.tasks.get('task_status_entered')?.statusEnteredAt, 300)

  // 报告到达清「待报」走的是同状态普通 update：updatedAt 会变，排序键必须保持进入 review 的时刻。
  const cleared = await stores.tasks.update('task_status_entered', (current) => {
    const next = { ...current, updatedAt: 900, reportSummary: { text: '报告', at: 900 } }
    delete next.reportPending
    return next
  })
  assert.equal(cleared.reportPending, undefined)
  assert.equal(cleared.updatedAt, 900)
  assert.equal(cleared.statusEnteredAt, 300)
})

test('旧记录回填：待派发用创建时间，待报用 reportPending.since，其余用 updatedAt；已有值不覆盖', async () => {
  const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  await stores.tasks.put(task({ id: 'task_draft', status: 'draft', createdAt: 10, updatedAt: 99 }))
  await stores.tasks.put(task({ id: 'task_proposed', status: 'proposed', createdAt: 20, updatedAt: 98 }))
  await stores.tasks.put(task({ id: 'task_review_pending', status: 'review', createdAt: 30, updatedAt: 120, reportPending: { since: 80 } }))
  await stores.tasks.put(task({ id: 'task_running', status: 'running', createdAt: 40, updatedAt: 130 }))
  await stores.tasks.put(task({ id: 'task_keep', status: 'blocked', createdAt: 50, updatedAt: 140, statusEnteredAt: 55 }))

  const result = await backfillStatusEnteredAt(stores.tasks)
  assert.deepEqual(result, { scanned: 5, updated: 4, failed: 0 })
  assert.equal(stores.tasks.get('task_draft')?.statusEnteredAt, 10)
  assert.equal(stores.tasks.get('task_proposed')?.statusEnteredAt, 20)
  assert.equal(stores.tasks.get('task_review_pending')?.statusEnteredAt, 80)
  assert.equal(stores.tasks.get('task_running')?.statusEnteredAt, 130)
  assert.equal(stores.tasks.get('task_keep')?.statusEnteredAt, 55)

  // 二次启动幂等：不再改写任何记录。
  assert.deepEqual(await backfillStatusEnteredAt(stores.tasks), { scanned: 5, updated: 0, failed: 0 })
})

test('deriveStatusEnteredAt 纯函数兜底与 API 投影', () => {
  assert.equal(deriveStatusEnteredAt({ status: 'draft', createdAt: 10, updatedAt: 99 }), 10)
  assert.equal(deriveStatusEnteredAt({ status: 'proposed', createdAt: 10, updatedAt: 99 }), 10)
  assert.equal(deriveStatusEnteredAt({ status: 'review', createdAt: 10, updatedAt: 99, reportPending: { since: 70 } }), 70)
  assert.equal(deriveStatusEnteredAt({ status: 'running', createdAt: 10, updatedAt: 99 }), 99)
  assert.equal(deriveStatusEnteredAt({ status: 'running', createdAt: 10, updatedAt: 99, statusEnteredAt: 42 }), 42)

  const legacy = task({ status: 'running', createdAt: 10, updatedAt: 99 })
  assert.equal(buildTaskView(legacy).statusEnteredAt, 99)
  const explicit = task({ status: 'review', createdAt: 10, updatedAt: 99, statusEnteredAt: 50, reportPending: { since: 50 } })
  assert.equal(buildTaskView(explicit).statusEnteredAt, 50)
})
