// 统一任务状态机（task-state-machine-final §3/§7）：迁移矩阵、actor 权限、守卫与副作用。
import test from 'node:test'
import assert from 'node:assert/strict'
import type { TaskRecord } from '../../src/host/schema.ts'
import { cancelledRestoreTargetOf, checkTransition, effectsSummary, restoreTargetOf, transitionTask } from '../../src/host/tasks/state-machine.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { createFakeStorageDomain } from '../fakes/fakes.ts'

function task(overrides: Partial<TaskRecord> = {}): TaskRecord {
  return {
    v: 1,
    id: 'task_sm',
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

test('allowed edges are actor-scoped; unlisted edges are rejected', () => {
  assert.equal(checkTransition(task({ status: 'draft' }), 'proposed', { actor: 'host_dispatch' }).ok, true)
  assert.equal(checkTransition(task({ status: 'draft' }), 'proposed', { actor: 'commander_tool' }).ok, false)
  assert.equal(checkTransition(task({ status: 'review', acceptance }), 'queued', { actor: 'host_dispatch', hasPrimarySession: true }).ok, true)
  assert.equal(checkTransition(task({ status: 'review', acceptance }), 'queued', { actor: 'commander_tool', hasPrimarySession: true }).ok, false)
  assert.equal(checkTransition(task({ status: 'running' }), 'done', { actor: 'commander_tool' }).ok, false)
  assert.equal(checkTransition(task({ status: 'running' }), 'archived', { actor: 'commander_tool' }).ok, false)
  assert.equal(checkTransition(task({ status: 'blocked', block: { reason: 'x', since: 1 } }), 'proposed', { actor: 'commander_tool', round: 1 }).ok, true)
  assert.equal(checkTransition(task({ status: 'archived', archivedFrom: 'done' }), 'done', { actor: 'user_restore' }).ok, true)
  assert.equal(checkTransition(task({ status: 'archived', archivedFrom: 'done' }), 'draft', { actor: 'host_turn' }).ok, false)
})

test('guards: review acceptance, queued session, blocked reason, blocked→proposed round 1', () => {
  assert.equal(checkTransition(task({ status: 'running' }), 'review', { actor: 'commander_tool' }).ok, false)
  assert.equal(checkTransition(task({ status: 'running' }), 'review', { actor: 'commander_tool', acceptanceCount: 1 }).ok, true)
  assert.equal(checkTransition(task({ status: 'proposed' }), 'queued', { actor: 'host_dispatch' }).ok, false)
  assert.equal(checkTransition(task({ status: 'proposed' }), 'queued', { actor: 'host_dispatch', hasPrimarySession: true }).ok, true)
  assert.equal(checkTransition(task({ status: 'draft' }), 'blocked', { actor: 'commander_tool' }).ok, false)
  assert.equal(checkTransition(task({ status: 'draft' }), 'blocked', { actor: 'commander_tool', blockReason: 'waiting' }).ok, true)
  const round2 = task({ status: 'blocked', block: { reason: 'x', since: 1 }, round: 2 })
  assert.equal(checkTransition(round2, 'proposed', { actor: 'commander_tool' }).ok, false)
  const withHistory = task({ status: 'blocked', block: { reason: 'x', since: 1 }, round: 1, acceptanceHistory: [{ round: 1, at: 1, items: acceptance }] })
  assert.equal(checkTransition(withHistory, 'proposed', { actor: 'commander_tool' }).ok, false)
  assert.equal(checkTransition(task({ status: 'blocked', block: { reason: 'x', since: 1 } }), 'running', { actor: 'commander_tool' }).ok, false)
  assert.equal(checkTransition(task({ status: 'blocked', block: { reason: 'x', since: 1 }, primarySessionId: 's' }), 'running', { actor: 'commander_tool' }).ok, true)
  // 人恢复 archived→review 不要求当前 acceptance 条数（历史记录可能已清空）
  assert.equal(checkTransition(task({ status: 'archived', archivedFrom: 'review' }), 'review', { actor: 'user_restore' }).ok, true)
})

test('effects: clear block/pending, stamp archivedFrom, restore target, summary', () => {
  const leavingBlocked = checkTransition(task({ status: 'blocked', block: { reason: 'x', since: 1, code: 'report_blocked' } }), 'running', { actor: 'host_turn', hasPrimarySession: true })
  assert.equal(leavingBlocked.ok, true)
  // 人工 block（code=manual 或无 code）不允许 turn/start 自动恢复，只能 recover。
  assert.equal(checkTransition(task({ status: 'blocked', block: { reason: 'x', since: 1, code: 'manual' } }), 'running', { actor: 'host_turn', hasPrimarySession: true }).ok, false)
  assert.equal(checkTransition(task({ status: 'blocked', block: { reason: 'x', since: 1 } }), 'running', { actor: 'host_turn', hasPrimarySession: true }).ok, false)
  if (leavingBlocked.ok) {
    assert.equal(leavingBlocked.effects.clearBlock, true)
    assert.equal(leavingBlocked.effects.timelineType, 'status')
  }
  const archive = checkTransition(task({ status: 'review', acceptance }), 'archived', { actor: 'user_archive' })
  assert.equal(archive.ok, true)
  if (archive.ok) {
    assert.equal(archive.effects.stampArchivedFrom, true)
    assert.equal(archive.effects.clearPendingInstruction, true)
    assert.match(effectsSummary(archive.effects), /archive-from/)
  }
  assert.equal(restoreTargetOf({ archivedFrom: 'review' }), 'review')
  assert.equal(restoreTargetOf({ archivedFrom: 'done' }), 'done')
  assert.equal(restoreTargetOf({ archivedFrom: 'cancelled' }), 'draft')
  assert.equal(restoreTargetOf({}), 'draft')
})

test('transitionTask applies effects/domain mutate and rejects stale expectedRevision without writing', async () => {
  const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  await stores.tasks.put(task({ status: 'blocked', block: { reason: 'waiting', since: 1 }, primarySessionId: 's1', pendingInstruction: { text: 'again', at: 1, source: 'rework' } }))
  const stale = await transitionTask({ stores, now: () => 100 }, { taskId: 'task_sm', to: 'running', actor: 'commander_tool', expectedVersion: 99 })
  assert.equal(stale.ok, false)
  if (!stale.ok) assert.equal(stale.code, 'version_conflict')
  assert.equal(stores.tasks.get('task_sm')?.status, 'blocked')
  const ok = await transitionTask({ stores, now: () => 100 }, { taskId: 'task_sm', to: 'running', actor: 'commander_tool', expectedVersion: 1, timelineText: '恢复' })
  assert.equal(ok.ok, true)
  if (!ok.ok) return
  assert.equal(ok.changed, true)
  assert.equal(ok.task.status, 'running')
  assert.equal(ok.task.block, undefined)
  assert.equal(ok.task.timeline.at(-1)?.text, '恢复')
})

test('review→done only accepts user_accept; commander/tool actors stay rejected', () => {
  const review = task({ status: 'review', acceptance })
  assert.equal(checkTransition(review, 'done', { actor: 'user_accept' }).ok, true)
  assert.equal(checkTransition(review, 'done', { actor: 'commander_tool' }).ok, false)
  assert.equal(checkTransition(review, 'done', { actor: 'host_turn' }).ok, false)
  assert.equal(checkTransition(review, 'done', { actor: 'host_dispatch' }).ok, false)
})

// ---------------------------------------------------------------- 回合结束自动进待验收（待报子态）
test('host_turn 的 running→review 允许无验收（自动进待验收），其他 actor 仍要求验收项', () => {
  const running = task({ status: 'running' })
  const auto = checkTransition(running, 'review', { actor: 'host_turn' })
  assert.equal(auto.ok, true)
  assert.equal(checkTransition(running, 'review', { actor: 'commander_tool' }).ok, false)
  assert.equal(checkTransition(running, 'review', { actor: 'commander_tool', acceptanceCount: 1 }).ok, true)
  // 只有 running 来源可自动进；queued/blocked 仍按原守卫。
  assert.equal(checkTransition(task({ status: 'queued', primarySessionId: 's' }), 'review', { actor: 'host_turn' }).ok, false)
})

test('review→blocked 的 commander_tool 只在有待报标记时允许', () => {
  const pending = task({ status: 'review', reportPending: { since: 5, sessionId: 's' } })
  assert.equal(checkTransition(pending, 'blocked', { actor: 'commander_tool', blockReason: '异常结束' }).ok, true)
  assert.equal(checkTransition(task({ status: 'review', acceptance }), 'blocked', { actor: 'commander_tool', blockReason: 'x' }).ok, false)
  assert.equal(checkTransition(task({ status: 'review', acceptance }), 'blocked', { actor: 'host_dispatch', blockReason: 'x' }).ok, true)
})

test('离开 review 的迁移清 reportPending；accept 也清', async () => {
  const reviewPending = task({ status: 'review', reportPending: { since: 5, sessionId: 's' } })
  const done = checkTransition(reviewPending, 'done', { actor: 'user_accept' })
  assert.equal(done.ok, true)
  if (done.ok) {
    assert.equal(done.effects.clearReportPending, true)
    assert.match(effectsSummary(done.effects), /clear-report-pending/)
  }
  assert.equal(checkTransition(reviewPending, 'queued', { actor: 'host_dispatch', hasPrimarySession: true }).ok, true)
  const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  await stores.tasks.put(reviewPending)
  const accepted = await transitionTask({ stores, now: () => 200 }, { taskId: 'task_sm', to: 'done', actor: 'user_accept' })
  assert.equal(accepted.ok, true)
  assert.equal(stores.tasks.get('task_sm')?.reportPending, undefined)
})


test('cancelled restore: only user_restore, target matches cancelledFrom mapping; cancel stamps and restore clears', async () => {
  assert.equal(cancelledRestoreTargetOf({ cancelledFrom: 'draft' }), 'draft')
  assert.equal(cancelledRestoreTargetOf({ cancelledFrom: 'proposed' }), 'proposed')
  assert.equal(cancelledRestoreTargetOf({ cancelledFrom: 'review' }), 'review')
  for (const from of ['queued', 'running', 'blocked'] as const) {
    assert.equal(cancelledRestoreTargetOf({ cancelledFrom: from }), 'draft')
  }
  assert.equal(cancelledRestoreTargetOf({ cancelledFrom: 'archived' }), 'draft')
  assert.equal(cancelledRestoreTargetOf({}), 'draft')

  const proposed = task({ status: 'cancelled', cancelledFrom: 'proposed' })
  assert.equal(checkTransition(proposed, 'proposed', { actor: 'user_restore' }).ok, true)
  assert.equal(checkTransition(proposed, 'proposed', { actor: 'commander_tool' }).ok, false)
  assert.equal(checkTransition(proposed, 'proposed', { actor: 'host_dispatch' }).ok, false)
  // 只能回到 cancelledFrom 映射出的目标状态
  assert.equal(checkTransition(proposed, 'draft', { actor: 'user_restore' }).ok, false)
  assert.equal(checkTransition(task({ status: 'cancelled' }), 'proposed', { actor: 'user_restore' }).ok, false)
  assert.equal(checkTransition(task({ status: 'cancelled', cancelledFrom: 'review' }), 'review', { actor: 'user_restore' }).ok, true)

  const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  const history = [{ round: 1, at: 1, items: acceptance }]
  await stores.tasks.put(task({
    id: 'task_sm', status: 'proposed', goal: '保留 goal', dependsOn: ['dep_a'], unlock: { dep_a: 'report' },
    round: 2, acceptanceHistory: history, acceptance, workspaceIds: ['ws', 'ws2'], requirement: '订单导出',
  }))
  const cancelled = await transitionTask({ stores, now: () => 50 }, { taskId: 'task_sm', to: 'cancelled', actor: 'user_cancel' })
  assert.equal(cancelled.ok, true)
  if (!cancelled.ok) return
  assert.equal(cancelled.task.status, 'cancelled')
  assert.equal(cancelled.task.cancelledFrom, 'proposed')
  assert.equal(stores.tasks.get('task_sm')?.cancelledFrom, 'proposed')

  const restored = await transitionTask({ stores, now: () => 60 }, {
    taskId: 'task_sm', to: 'proposed', actor: 'user_restore', timelineText: '从回收站恢复为 proposed',
  })
  assert.equal(restored.ok, true)
  if (!restored.ok) return
  assert.equal(restored.task.status, 'proposed')
  assert.equal(restored.task.cancelledFrom, undefined)
  assert.equal(restored.task.goal, '保留 goal')
  assert.deepEqual(restored.task.dependsOn, ['dep_a'])
  assert.deepEqual(restored.task.unlock, { dep_a: 'report' })
  assert.equal(restored.task.round, 2)
  assert.deepEqual(restored.task.acceptanceHistory, history)
  assert.deepEqual(restored.task.acceptance, acceptance)
  assert.deepEqual(restored.task.workspaceIds, ['ws', 'ws2'])
  assert.equal(restored.task.requirement, '订单导出')
  assert.match(restored.task.timeline.at(-1)?.text ?? '', /恢复为 proposed/)
})
