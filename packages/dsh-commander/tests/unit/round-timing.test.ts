// 待验收卡「最后一轮起止 + 时长」的 Host 派生（无 DDL，只投影 TaskView）。
import test from 'node:test'
import assert from 'node:assert/strict'
import type { TaskRecord } from '../../src/host/schema.ts'
import { roundTimingOf } from '../../src/host/query/round-timing.ts'
import { buildTaskView } from '../../src/host/api/state.ts'

function task(overrides: Partial<TaskRecord> = {}): TaskRecord {
  return {
    v: 1,
    id: 'task_round_time',
    title: 'T',
    goal: 'G',
    status: 'review',
    workspaceId: 'ws',
    priority: 'normal',
    commandId: '',
    assignments: [],
    acceptance: [],
    timeline: [],
    version: 1,
    createdAt: 1000,
    updatedAt: 9000,
    lastActivityAt: 9000,
    ...overrides,
  }
}

test('roundTimingOf：开始取当前轮 dispatch/continue 的最新时刻，结束取进入 review 的 statusEnteredAt（不用 createdAt）', () => {
  const row = task({
    round: 3,
    statusEnteredAt: 10_000,
    timeline: [
      { at: 1000, type: 'created', text: 'created', round: 1 },
      { at: 2000, type: 'dispatch', text: '第 1 轮派发', round: 1 },
      { at: 3000, type: 'report', text: 'round 1 report', round: 1 },
      { at: 4000, type: 'continue', text: '第 2 轮派发', round: 2 },
      { at: 5000, type: 'status', text: '工作会话回合开始', round: 2 },
      { at: 6000, type: 'report', text: 'round 2 report', round: 2 },
      { at: 7000, type: 'continue', text: '第 3 轮派发', round: 3 },
      { at: 8000, type: 'status', text: '工作会话回合开始', round: 3 },
      { at: 9000, type: 'report', text: '回合结束自动进入待验收', round: 3 },
    ],
  })
  assert.deepEqual(roundTimingOf(row), { startedAt: 7000, endedAt: 10_000 })
})

test('roundTimingOf：同轮有多条 dispatch/continue 时取最新；不匹配 round 的条目忽略', () => {
  const row = task({
    round: 2,
    statusEnteredAt: 999,
    timeline: [
      { at: 500, type: 'continue', text: '旧轮', round: 1 },
      { at: 600, type: 'dispatch', text: '本轮首次派发', round: 2 },
      { at: 650, type: 'continue', text: '本轮后续派发', round: 2 },
      { at: 700, type: 'status', text: 'turn start', round: 2 },
    ],
  })
  assert.deepEqual(roundTimingOf(row), { startedAt: 650, endedAt: 999 })
})

test('roundTimingOf：旧记录没有当前轮派发 timeline → 回退 createdAt；缺 statusEnteredAt → reportPending.since / updatedAt', () => {
  assert.deepEqual(roundTimingOf(task({ round: 2, statusEnteredAt: 888, timeline: [] })), { startedAt: 1000, endedAt: 888 })
  assert.deepEqual(roundTimingOf(task({ round: 2, reportPending: { since: 777 } })), { startedAt: 1000, endedAt: 777 })
  assert.deepEqual(roundTimingOf(task({ round: 1 })), { startedAt: 1000, endedAt: 9000 })
})

test('roundTimingOf：只对 review 投影；其它状态返回 undefined（不碰 runtime.startedAt）', () => {
  const timeline: TaskRecord['timeline'] = [{ at: 7000, type: 'continue', text: '本轮派发', round: 1 }]
  for (const status of ['draft', 'proposed', 'queued', 'running', 'blocked', 'done', 'cancelled', 'archived'] as const) {
    assert.equal(roundTimingOf(task({ status, timeline, statusEnteredAt: 10_000 })), undefined, status)
  }
  assert.ok(roundTimingOf(task({ status: 'review', timeline, statusEnteredAt: 10_000 })) !== undefined)
})

test('buildTaskView：review 卡带 roundStartedAt/roundEndedAt；非 review 不带（旧 Host 字段缺省兼容）', () => {
  const base = {
    round: 2,
    statusEnteredAt: 10_000,
    timeline: [
      { at: 4000, type: 'continue', text: '第 2 轮派发', round: 2 },
      { at: 9000, type: 'report', text: '结束', round: 2 },
    ] as TaskRecord['timeline'],
  }
  const review = buildTaskView(task({ status: 'review', ...base }))
  assert.equal(review.roundStartedAt, 4000)
  assert.equal(review.roundEndedAt, 10_000)
  const running = buildTaskView(task({ status: 'running', ...base }))
  assert.equal('roundStartedAt' in running, false)
  assert.equal('roundEndedAt' in running, false)
  const legacy = buildTaskView(task({ status: 'review', statusEnteredAt: 10_000 }))
  assert.equal(legacy.roundStartedAt, 1000)
  assert.equal(legacy.roundEndedAt, 10_000)
})
