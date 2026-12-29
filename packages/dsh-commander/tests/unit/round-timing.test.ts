// 待验收卡「最后一轮起止 + 时长」的 Host 派生（无 DDL，只投影 TaskView）。
import test from 'node:test'
import assert from 'node:assert/strict'
import type { TaskRecord } from '../../src/host/schema.ts'
import { activeRoundStartOf, isActiveRoundStatus, roundStartOf, roundTimingOf } from '../../src/host/query/round-timing.ts'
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

test('buildTaskView：review 带起止；queued/running/blocked 只带当前轮 roundStartedAt；其它状态不带', () => {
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
  for (const status of ['queued', 'running', 'blocked'] as const) {
    const view = buildTaskView(task({ status, ...base }))
    assert.equal(view.roundStartedAt, 4000, status)
    assert.equal('roundEndedAt' in view, false, status)
  }
  for (const status of ['draft', 'proposed', 'done', 'cancelled', 'archived'] as const) {
    const view = buildTaskView(task({ status, ...base }))
    assert.equal('roundStartedAt' in view, false, status)
    assert.equal('roundEndedAt' in view, false, status)
  }
  const legacy = buildTaskView(task({ status: 'review', statusEnteredAt: 10_000 }))
  assert.equal(legacy.roundStartedAt, 1000)
  assert.equal(legacy.roundEndedAt, 10_000)
})

test('activeRoundStartOf：只对 queued/running/blocked 返回当前轮起点（同一 roundStartOf 口径）', () => {
  const timeline: TaskRecord['timeline'] = [
    { at: 2000, type: 'dispatch', text: '第 1 轮派发', round: 1 },
    { at: 5000, type: 'continue', text: '第 2 轮派发', round: 2 },
    { at: 6000, type: 'status', text: 'turn start', round: 2 },
    { at: 7000, type: 'report', text: 'report', round: 2 },
  ]
  for (const status of ['queued', 'running', 'blocked'] as const) {
    assert.equal(isActiveRoundStatus(status), true)
    assert.equal(activeRoundStartOf(task({ status, round: 2, timeline })), 5000, status)
    assert.equal(roundStartOf(task({ status, round: 2, timeline })), 5000, status)
  }
  for (const status of ['draft', 'proposed', 'review', 'done', 'cancelled', 'archived'] as const) {
    assert.equal(isActiveRoundStatus(status), false)
    assert.equal(activeRoundStartOf(task({ status, round: 2, timeline })), undefined, status)
  }
  // 默认 round=1：取第 1 轮 dispatch；旧记录没有 dispatch/continue 时回退 createdAt。
  assert.equal(activeRoundStartOf(task({ status: 'running', timeline })), 2000)
  assert.equal(activeRoundStartOf(task({ status: 'running', round: 2, timeline: [] })), 1000)
})

test('当前轮起点随轮次切换/重新派发更新；进入运行态不沿用上一轮时间', () => {
  const round1: TaskRecord['timeline'] = [
    { at: 1000, type: 'created', text: 'created', round: 1 },
    { at: 2500, type: 'dispatch', text: '第 1 轮派发', round: 1 },
  ]
  const running1 = buildTaskView(task({ status: 'running', round: 1, timeline: round1 }))
  assert.equal(running1.roundStartedAt, 2500)
  // 进入 review 仍是第 1 轮窗口。
  const review1 = buildTaskView(task({ status: 'review', round: 1, timeline: round1, statusEnteredAt: 4000 }))
  assert.deepEqual({ s: review1.roundStartedAt, e: review1.roundEndedAt }, { s: 2500, e: 4000 })
  // 继续派发：round 变 2 + timeline 写入 continue → 立即投影新起点。
  const round2: TaskRecord['timeline'] = [
    ...round1,
    { at: 5000, type: 'continue', text: '第 2 轮派发', round: 2 },
  ]
  const queued2 = buildTaskView(task({ status: 'queued', round: 2, timeline: round2 }))
  assert.equal(queued2.roundStartedAt, 5000)
  const running2 = buildTaskView(task({ status: 'running', round: 2, timeline: round2 }))
  assert.equal(running2.roundStartedAt, 5000)
  assert.equal('roundEndedAt' in running2, false)
  // blocked → running 重新进入运行态：仍是当前轮起点；同轮后续 dispatch/continue 取最新。
  const blocked2 = buildTaskView(task({ status: 'blocked', round: 2, timeline: round2 }))
  assert.equal(blocked2.roundStartedAt, 5000)
  const retry = buildTaskView(task({ status: 'running', round: 2, timeline: [...round2, { at: 6500, type: 'dispatch', text: '同轮重派', round: 2 }] }))
  assert.equal(retry.roundStartedAt, 6500)
})
