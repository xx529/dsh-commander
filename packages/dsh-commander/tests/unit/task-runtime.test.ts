// 当前轮运行统计：事件口径、跨轮过滤、增量 step、live 交叉校验。
import test from 'node:test'
import assert from 'node:assert/strict'
import { computeRoundRuntime, createTaskRuntimeTracker, roundStartAtOf } from '../../src/host/query/task-runtime.ts'
import type { SessionEventLike } from '../../src/host/dsh-types.ts'
import type { DispatchRecord, SessionLinkRecord, TaskRecord } from '../../src/host/schema.ts'
import type { StoreSet } from '../../src/host/store/index.ts'

const event = (seq: number, type: string, time: number, turn = 1): SessionEventLike => ({ seq, type, time, data: { turn } })

function baseTask(overrides: Partial<TaskRecord> = {}): TaskRecord {
  return {
    v: 1,
    id: 'task_runtime',
    title: '运行统计',
    goal: '目标',
    status: 'running',
    workspaceId: 'ws-a',
    priority: 'normal',
    commandId: '',
    assignments: [],
    primarySessionId: 'sess-1',
    acceptance: [],
    round: 2,
    timeline: [],
    version: 1,
    createdAt: 100,
    updatedAt: 100,
    lastActivityAt: 1_300,
    ...overrides,
  }
}

function fakeStores(task: TaskRecord, dispatches: DispatchRecord[] = [], links: SessionLinkRecord[] = []): StoreSet {
  return {
    tasks: {
      get: (id: string) => (id === task.id ? task : undefined),
      list: () => [task],
    },
    dispatches: { list: () => dispatches, listByTask: (taskId: string) => dispatches.filter((dispatch) => dispatch.taskId === taskId) },
    sessions: { list: () => links },
  } as unknown as StoreSet
}

test('computeRoundRuntime counts step/start in the current round and detects a running turn', () => {
  const runtime = computeRoundRuntime({
    events: [
      event(1, 'turn/start', 900), // 上一轮，必须忽略
      event(2, 'step/start', 950),
      event(3, 'turn/start', 1_000),
      event(4, 'step/start', 1_100),
      event(5, 'step/start', 1_200),
    ],
    roundStartAt: 1_000,
    sessionLive: true,
    now: 1_500,
  })
  assert.equal(runtime.startedAt, 1_000)
  assert.equal(runtime.steps, 2)
  assert.equal(runtime.sessionRunning, true)
  assert.equal(runtime.turnStateKnown, true)
  assert.equal(runtime.endedAt, undefined)
})

test('computeRoundRuntime freezes at turn/end and keeps the step total', () => {
  const runtime = computeRoundRuntime({
    events: [
      event(1, 'turn/start', 1_000),
      event(2, 'step/start', 1_100),
      event(3, 'turn/end', 1_300),
    ],
    roundStartAt: 1_000,
    sessionLive: true,
    now: 9_999,
  })
  assert.equal(runtime.steps, 1)
  assert.equal(runtime.sessionRunning, false)
  assert.equal(runtime.endedAt, 1_300)
  assert.equal(runtime.turnStateKnown, true)
})

test('computeRoundRuntime treats a dead session as stopped even without turn/end', () => {
  const runtime = computeRoundRuntime({
    events: [event(1, 'turn/start', 1_000), event(2, 'step/start', 1_100)],
    roundStartAt: 1_000,
    sessionLive: false,
    now: 9_999,
    lastActivityAt: 1_250,
  })
  assert.equal(runtime.sessionRunning, false)
  assert.equal(runtime.sessionLive, false)
  assert.equal(runtime.endedAt, 1_250)
})

test('computeRoundRuntime marks turn state unknown when the session has no turn events', () => {
  const runtime = computeRoundRuntime({
    events: [],
    roundStartAt: 1_000,
    sessionLive: true,
    now: 1_500,
  })
  assert.equal(runtime.turnStateKnown, false)
  assert.equal(runtime.sessionRunning, false)
  assert.equal(runtime.steps, 0)
})

test('roundStartAtOf prefers the current round dispatch createdAt', () => {
  const task = baseTask({ createdAt: 100, round: 2 })
  const dispatches = [
    { v: 1, id: 'd1', taskId: task.id, round: 1, createdAt: 500 },
    { v: 1, id: 'd2', taskId: task.id, round: 2, createdAt: 900 },
  ] as DispatchRecord[]
  assert.equal(roundStartAtOf(fakeStores(task, dispatches), task), 900)
  assert.equal(roundStartAtOf(fakeStores(task), task), 100)
})

test('tracker hydrates once, increments steps from events, and emits on changes', async () => {
  let now = 1_500
  const task = baseTask()
  const link: SessionLinkRecord = {
    v: 1, sessionId: 'sess-1', workspaceId: 'ws-a', taskId: task.id, role: 'work', mode: 'new', createdAt: 900, round: 2, status: 'running',
  }
  const stores = fakeStores(task, [{ v: 1, id: 'd2', taskId: task.id, round: 2, createdAt: 1_000 } as DispatchRecord], [link])
  const reads: string[] = []
  const emitted: string[] = []
  const tracker = createTaskRuntimeTracker({
    ctx: { get: () => undefined, on: () => () => undefined, effect: () => () => undefined } as never,
    stores,
    now: () => now,
    onRuntime: (taskId) => { emitted.push(taskId) },
    sessionLive: async () => true,
    readEvents: async (_ctx, sessionId) => { reads.push(sessionId); return [event(1, 'turn/start', 1_000), event(2, 'step/start', 1_100)] },
  })
  const hydrated = await tracker.ensure(task)
  assert.equal(reads.length, 1)
  assert.equal(hydrated?.steps, 1)
  assert.equal(hydrated?.sessionRunning, true)

  // 水合已经包含的事件不重复计数。
  await tracker.handleEvent('sess-1', event(2, 'step/start', 1_100))
  assert.equal(tracker.get(task.id)?.steps, 1)

  now = 1_600
  await tracker.handleEvent('sess-1', event(3, 'step/start', 1_500))
  assert.equal(tracker.get(task.id)?.steps, 2)
  assert.equal(tracker.get(task.id)?.sessionRunning, true)
  assert.deepEqual(emitted, [task.id])

  now = 1_700
  await tracker.handleEvent('sess-1', event(4, 'turn/end', 1_650))
  assert.equal(tracker.get(task.id)?.sessionRunning, false)
  assert.equal(tracker.get(task.id)?.endedAt, 1_650)
  assert.equal(emitted.length, 2)
  tracker.dispose()
})

test('tracker freezes a stale running task when the session is no longer live', async () => {
  let live = true
  const task = baseTask()
  const link: SessionLinkRecord = {
    v: 1, sessionId: 'sess-1', workspaceId: 'ws-a', taskId: task.id, role: 'work', mode: 'new', createdAt: 900, round: 2, status: 'running',
  }
  const stores = fakeStores(task, [{ v: 1, id: 'd2', taskId: task.id, round: 2, createdAt: 1_000 } as DispatchRecord], [link])
  const tracker = createTaskRuntimeTracker({
    ctx: { get: () => undefined, on: () => () => undefined, effect: () => () => undefined } as never,
    stores,
    now: () => 2_000,
    sessionLive: async () => live,
    readEvents: async () => [event(1, 'turn/start', 1_000), event(2, 'step/start', 1_100)],
  })
  const first = await tracker.ensure(task)
  assert.equal(first?.sessionRunning, true)
  live = false
  const second = await tracker.ensure(task)
  assert.equal(second?.sessionRunning, false)
  assert.equal(second?.sessionLive, false)
  assert.equal(second?.endedAt, 1_300) // task.lastActivityAt
  tracker.dispose()
})
