// 任务依赖纯函数与 DAG 校验（task-state-machine-final §6.1）。
import test from 'node:test'
import assert from 'node:assert/strict'
import type { TaskRecord } from '../../src/host/schema.ts'
import {
  DEPENDS_ON_MAX, dependenciesMet, dependencyMet, dependentsOf, hasPendingDependents, isReady, readyDependentsOf, unnotifiedReadyTasks, validateDependsOn, waitingFor,
  edgeSatisfied, edgeMode, edgeExplicit, edgeState, unlockableDownstreamCount, normalizeUnlock, gatingMet, gatingWaitingFor, blockingDownstreamCount,
} from '../../src/host/tasks/dependencies.ts'
import { DEPENDS_ON_MAX as CLIENT_DEPENDS_ON_MAX } from '../../src/client/board.ts'

function task(id: string, overrides: Partial<TaskRecord> = {}): TaskRecord {
  return {
    v: 1,
    id,
    title: id,
    goal: id,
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

const byId = (tasks: TaskRecord[]) => (id: string): TaskRecord | undefined => tasks.find((row) => row.id === id)

test('dependencyMet accepts done and done→archived only', () => {
  assert.equal(dependencyMet(task('a', { status: 'done' })), true)
  assert.equal(dependencyMet(task('a', { status: 'archived', archivedFrom: 'done' })), true)
  assert.equal(dependencyMet(task('a', { status: 'archived', archivedFrom: 'review' })), false)
  assert.equal(dependencyMet(task('a', { status: 'archived' })), false)
  assert.equal(dependencyMet(task('a', { status: 'review' })), false)
  assert.equal(dependencyMet(undefined), false)
})

test('ready/waitingFor derive only for draft/proposed', () => {
  const done = task('a', { status: 'done' })
  const pending = task('b', { status: 'review' })
  const lookup = byId([done, pending])
  assert.equal(dependenciesMet({ dependsOn: ['a'] }, lookup), true)
  assert.equal(dependenciesMet({ dependsOn: ['a', 'b'] }, lookup), false)
  assert.deepEqual(waitingFor({ dependsOn: ['a', 'b', 'missing'] }, lookup), ['b', 'missing'])
  assert.equal(isReady({ status: 'draft', dependsOn: ['a'] }, lookup), true)
  assert.equal(isReady({ status: 'proposed', dependsOn: ['a'] }, lookup), true)
  assert.equal(isReady({ status: 'draft', dependsOn: ['b'] }, lookup), false)
  assert.equal(isReady({ status: 'review', dependsOn: ['a'] }, lookup), false)
  assert.equal(isReady({ status: 'draft', dependsOn: [] }, lookup), true)
})

test('dependents and ready queue helpers', () => {
  const rows = [
    task('a', { status: 'done', updatedAt: 1 }),
    task('b', { dependsOn: ['a'], updatedAt: 20 }),
    task('c', { dependsOn: ['a'], status: 'proposed', updatedAt: 10 }),
    task('d', { dependsOn: ['b', 'c'] }),
    task('e'),
  ]
  const lookup = byId(rows)
  assert.deepEqual(dependentsOf(rows, 'a').map((row) => row.id), ['b', 'c'])
  assert.deepEqual(readyDependentsOf(rows, 'a', lookup).map((row) => row.id), ['c', 'b'])
  assert.deepEqual(unnotifiedReadyTasks(rows, lookup).map((row) => row.id).sort(), ['b', 'c'])
  const notified = rows.map((row) => row.id === 'b' ? { ...row, dependencyNotifiedAt: 5 } : row)
  assert.deepEqual(unnotifiedReadyTasks(notified, byId(notified)).map((row) => row.id), ['c'])
})

test('validateDependsOn enforces max/self/duplicate/missing/terminal/cycle', () => {
  const rows = [
    task('a'),
    task('b', { dependsOn: ['a'] }),
    task('c', { status: 'cancelled' }),
    task('d', { status: 'archived', archivedFrom: 'review' }),
  ]
  const lookup = byId(rows)
  assert.deepEqual(validateDependsOn('x', ['a', 'b'], lookup, rows), { ok: true, dependsOn: ['a', 'b'] })
  assert.equal(validateDependsOn('x', ['x'], lookup, rows).ok, false)
  assert.equal(validateDependsOn('x', ['a', 'a'], lookup, rows).ok, false)
  assert.equal(validateDependsOn('x', ['missing'], lookup, rows).ok, false)
  assert.equal(validateDependsOn('x', ['c'], lookup, rows).ok, false)
  assert.equal(validateDependsOn('x', ['d'], lookup, rows).ok, false)
  // a→b 已有；给 a 加 b 会成环
  assert.equal(validateDependsOn('a', ['b'], lookup, rows).ok, false)
  // 允许依赖尚未 done 的任务（排期）
  assert.deepEqual(validateDependsOn('x', ['a'], lookup, rows), { ok: true, dependsOn: ['a'] })

  // 上限 20：20 条合法，第 21 条被拒且提示明确上限。
  const many = Array.from({ length: DEPENDS_ON_MAX + 1 }, (_, index) => task(`dep_${index + 1}`))
  const manyLookup = byId(many)
  const twenty = many.slice(0, DEPENDS_ON_MAX).map((row) => row.id)
  assert.deepEqual(validateDependsOn('x', twenty, manyLookup, many), { ok: true, dependsOn: twenty })
  const over = validateDependsOn('x', [...twenty, many[DEPENDS_ON_MAX]?.id as string], manyLookup, many)
  assert.equal(over.ok, false)
  if (!over.ok) {
    assert.equal(over.code, 'invalid_request')
    assert.match(over.message, new RegExp(`at most ${DEPENDS_ON_MAX}`))
  }
})

test('dependency limit is 20 and host/client constants stay in sync', () => {
  assert.equal(DEPENDS_ON_MAX, 20)
  assert.equal(CLIENT_DEPENDS_ON_MAX, DEPENDS_ON_MAX)
})

test('hasPendingDependents: any unfinished dependent counts; done/cancelled/archived do not', () => {
  const base = task('a', { status: 'review' })
  const draft = task('b', { status: 'draft', dependsOn: ['a'] })
  const running = task('c', { status: 'running', dependsOn: ['a'] })
  const done = task('d', { status: 'done', dependsOn: ['a'] })
  const cancelled = task('e', { status: 'cancelled', dependsOn: ['a'] })
  const archived = task('f', { status: 'archived', archivedFrom: 'done', dependsOn: ['a'] })
  assert.equal(hasPendingDependents([base, draft], 'a'), true)
  assert.equal(hasPendingDependents([base, running], 'a'), true)
  assert.equal(hasPendingDependents([base, done], 'a'), false)
  assert.equal(hasPendingDependents([base, cancelled], 'a'), false)
  assert.equal(hasPendingDependents([base, archived], 'a'), false)
  assert.equal(hasPendingDependents([base], 'a'), false)
})

// 两档门控（done/report）：缺省 done、旧数据零迁移；report 只认 delivered。
test('edgeSatisfied: done 满足两档；report 只认 delivered；cancelled/archived 视为满足', () => {
  const review = task('up', { status: 'review', reportSummary: { text: '结论', at: 1 } })
  assert.equal(edgeSatisfied(review, 'done'), false)
  assert.equal(edgeSatisfied(review, 'report'), true) // 旧数据兼容：review + summary = delivered
  assert.equal(edgeSatisfied({ ...review, reportOutcome: 'delivered' }, 'report'), true)
  assert.equal(edgeSatisfied({ ...review, reportOutcome: 'partial' }, 'report'), false)
  assert.equal(edgeSatisfied({ ...review, reportOutcome: 'blocked' }, 'report'), false)
  assert.equal(edgeSatisfied({ ...review, reportOutcome: 'no_progress' }, 'report'), false)
  assert.equal(edgeSatisfied({ ...review, reportOutcome: 'delivered', reportPending: { since: 2 } }, 'report'), false)
  assert.equal(edgeSatisfied(task('done', { status: 'done' }), 'report'), true)
  assert.equal(edgeSatisfied(task('done', { status: 'done' }), 'done'), true)
  assert.equal(edgeSatisfied(task('c', { status: 'cancelled' }), 'done'), true)
  assert.equal(edgeSatisfied(task('a', { status: 'archived', archivedFrom: 'review' }), 'report'), true)
  assert.equal(edgeSatisfied(undefined, 'done'), false)
})

test('edgeMode/edgeExplicit/edgeState 与 unlockableDownstreamCount', () => {
  const up = task('up', { status: 'review', reportOutcome: 'delivered', reportSummary: { text: 's', at: 1 } })
  const down = task('down', { dependsOn: ['up'], unlock: { up: 'report' } })
  assert.equal(edgeMode(down, 'up'), 'report')
  assert.equal(edgeMode(task('x'), 'up'), 'done')
  assert.equal(edgeExplicit(down, 'up'), true)
  assert.equal(edgeExplicit(task('x'), 'up'), false)
  assert.equal(edgeState(up, 'report'), 'report-ready')
  assert.equal(edgeState(up, 'done'), 'waiting-accept')
  assert.equal(edgeState(task('p', { status: 'review', reportPending: { since: 1 } }), 'report'), 'waiting-report')
  assert.equal(edgeState(task('d', { status: 'done' }), 'report'), 'done')
  assert.equal(edgeState(task('c', { status: 'cancelled' }), 'done'), 'cancelled')

  const doneDown = task('down', { dependsOn: ['up'] })
  const lookup = byId([up, down, doneDown])
  assert.equal(unlockableDownstreamCount([up, doneDown], 'up', lookup), 1)
  // 已是 report 的边不再计入；非 draft/proposed 也不计。
  assert.equal(unlockableDownstreamCount([up, down], 'up', lookup), 0)
  assert.equal(unlockableDownstreamCount([up, { ...doneDown, status: 'running' }], 'up', lookup), 0)
  assert.equal(unlockableDownstreamCount([up, doneDown], 'up', byId([{ ...up, status: 'running' }, doneDown])), 0)

  assert.deepEqual(normalizeUnlock(['a', 'b'], { a: 'report', b: 'done', c: 'report' }), { a: 'report', b: 'done' })
  assert.equal(normalizeUnlock(['a'], {}), undefined)
})

test('gatingMet/gatingWaitingFor 与 blockingDownstreamCount', () => {
  const up = task('up', { status: 'review', reportOutcome: 'delivered' })
  const down = task('down', { dependsOn: ['up'], unlock: { up: 'report' } })
  const lookup = byId([up, down])
  assert.equal(gatingMet(down, lookup), true)
  assert.deepEqual(gatingWaitingFor(down, lookup), [])
  assert.equal(isReady(down, lookup), true)
  // 收紧回 done 后不再 ready。
  const strict = { ...down, unlock: {} }
  assert.equal(gatingMet(strict, lookup), false)
  assert.deepEqual(gatingWaitingFor(strict, lookup), ['up'])
  // 上游 done 时对两档都满足 → 出边阻塞 0；上游 review 下 report 档已放行也是 0。
  assert.equal(blockingDownstreamCount([down], up, lookup), 0)
  const upReview = task('up', { status: 'review', reportOutcome: 'delivered' })
  assert.equal(blockingDownstreamCount([down], upReview, byId([upReview, down])), 0)
  // done 档的边在上游 review 时阻塞 1。
  const strictDown = task('down', { dependsOn: ['up'] })
  assert.equal(blockingDownstreamCount([strictDown], upReview, byId([upReview, strictDown])), 1)
})


test('restoring a cancelled upstream makes the edge unmet again by existing gating (no dependency data change)', () => {
  const down = task('down', { status: 'draft', dependsOn: ['up'] })
  const cancelledUp = task('up', { status: 'cancelled' })
  const restoredUp = task('up', { status: 'proposed' })
  const lookupOf = (up: ReturnType<typeof task>) => (id: string): ReturnType<typeof task> | undefined => (id === 'up' ? up : undefined)
  assert.equal(edgeSatisfied(cancelledUp, 'done'), true)
  assert.equal(isReady(down, lookupOf(cancelledUp)), true)
  assert.equal(edgeSatisfied(restoredUp, 'done'), false)
  assert.equal(edgeState(restoredUp, 'done'), 'waiting-accept')
  assert.equal(isReady(down, lookupOf(restoredUp)), false)
  assert.deepEqual(gatingWaitingFor(down, lookupOf(restoredUp)), ['up'])
  // 依赖数据本身不变：dependsOn / unlock 保持原样
  assert.deepEqual(down.dependsOn, ['up'])
})
