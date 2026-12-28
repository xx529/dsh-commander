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

const usageEvent = (
  seq: number,
  type: 'assistant/message' | 'assistant/attempt',
  time: number,
  turn: number,
  step: number,
  usage: Record<string, unknown>,
): SessionEventLike => ({
  seq,
  type,
  time,
  data: type === 'assistant/message'
    ? { turn, step, usage }
    : { turn, step, stream: [{ type: 'chunk', time, chunk: { type: 'usage', usage } }] },
})

test('computeRoundRuntime sums current-round token buckets and ignores prior-round usage', () => {
  const runtime = computeRoundRuntime({
    events: [
      usageEvent(1, 'assistant/message', 900, 1, 1, { inputTokens: 900, outputTokens: 100, cacheReadTokens: 999, cacheWriteTokens: 1 }),
      event(2, 'turn/start', 1_000),
      event(3, 'step/start', 1_100),
      usageEvent(4, 'assistant/message', 1_200, 1, 1, {
        inputTokens: 100, outputTokens: 50, cacheReadTokens: 1_000, cacheWriteTokens: 25, reasoningTokens: 30,
      }),
      event(5, 'step/start', 1_300),
      usageEvent(6, 'assistant/message', 1_400, 1, 2, { inputTokens: 10, outputTokens: 20, cacheReadTokens: 30, cacheWriteTokens: 5 }),
    ],
    roundStartAt: 1_000,
    sessionLive: true,
    now: 1_500,
  })
  assert.equal(runtime.steps, 2)
  assert.equal(runtime.roundTokens, 1_240)
  // 上下文分子取最近一次 provider usage 的 prompt 侧（10 + 30 + 5）；本轮 total 另加 output 20。
  assert.equal(runtime.contextUsedTokens, 45)
  assert.equal(runtime.contextWindowTokens, undefined)
  assert.equal(runtime.contextPct, undefined)
})

test('computeRoundRuntime computes context pct from latest provider prompt and latest window', () => {
  const runtime = computeRoundRuntime({
    events: [
      { seq: 1, type: 'request/context', time: 500, data: { provider: 'p', model: 'm', contextWindow: 128_000 } },
      usageEvent(2, 'assistant/message', 900, 1, 1, {
        inputTokens: 10_000, outputTokens: 500, cacheReadTokens: 20_000, cacheWriteTokens: 0,
      }),
      event(3, 'turn/start', 1_000),
      event(4, 'step/start', 1_100),
      usageEvent(5, 'assistant/message', 1_200, 1, 1, {
        inputTokens: 16_000, outputTokens: 5_000, cacheReadTokens: 44_000, cacheWriteTokens: 0,
      }),
    ],
    roundStartAt: 1_000,
    sessionLive: true,
    now: 1_500,
  })
  assert.equal(runtime.roundTokens, 65_000)
  assert.equal(runtime.contextUsedTokens, 60_000)
  assert.equal(runtime.contextWindowTokens, 128_000)
  assert.equal(runtime.contextPct, 47)
})

test('context pct updates last-wins window, caps at 100, and becomes unavailable when window is removed', () => {
  const events: SessionEventLike[] = [
    { seq: 1, type: 'request/context', time: 1_000, data: { contextWindow: 128_000 } },
    usageEvent(2, 'assistant/message', 1_100, 1, 1, { inputTokens: 64_000, outputTokens: 100 }),
    { seq: 3, type: 'request/context', time: 1_200, data: { contextWindow: 32_000 } },
    usageEvent(4, 'assistant/message', 1_300, 1, 2, { inputTokens: 80_000, outputTokens: 100 }),
    { seq: 5, type: 'request/context', time: 1_400, data: { provider: 'p', model: 'm' } },
  ]
  const capped = computeRoundRuntime({ events: events.slice(0, 4), roundStartAt: 1_000, sessionLive: true, now: 1_500 })
  assert.equal(capped.contextPct, 100)
  assert.equal(capped.contextWindowTokens, 32_000)
  const missingWindow = computeRoundRuntime({ events, roundStartAt: 1_000, sessionLive: true, now: 1_500 })
  assert.equal(missingWindow.contextUsedTokens, 80_000)
  assert.equal(missingWindow.contextWindowTokens, undefined)
  assert.equal(missingWindow.contextPct, undefined)
})

test('token fold reads assistant/attempt stream usage, replaces same step, and adds after retry reset', () => {
  const runtime = computeRoundRuntime({
    events: [
      event(1, 'turn/start', 1_000),
      event(2, 'step/start', 1_100),
      usageEvent(3, 'assistant/attempt', 1_150, 1, 1, { inputTokens: 100, outputTokens: 20 }),
      { seq: 4, type: 'llm/retry-started', time: 1_160, data: { turn: 1, step: 1 } },
      usageEvent(5, 'assistant/attempt', 1_200, 1, 1, { inputTokens: 150, outputTokens: 30 }),
      usageEvent(6, 'assistant/message', 1_250, 1, 1, { inputTokens: 150, outputTokens: 30 }),
      event(7, 'step/start', 1_300),
      usageEvent(8, 'assistant/message', 1_350, 1, 2, { inputTokens: 20, outputTokens: 10 }),
      usageEvent(9, 'assistant/message', 1_400, 2, 3, { inputTokens: -1, outputTokens: 10 }),
    ],
    roundStartAt: 1_000,
    sessionLive: true,
    now: 1_500,
  })
  // 120（首次 attempt） + 180（重试 attempt 新累加；随后同 turn+step message 180 替换） + 30 = 330。
  assert.equal(runtime.roundTokens, 330)
  assert.equal(runtime.steps, 2)
})

test('tracker hydrates and incrementally updates token usage and context pct without a snapshot refresh', async () => {
  let now = 1_500
  const task = baseTask()
  const link: SessionLinkRecord = {
    v: 1, sessionId: 'sess-1', workspaceId: 'ws-a', taskId: task.id, role: 'work', mode: 'new', createdAt: 900, round: 2, status: 'running',
  }
  const stores = fakeStores(task, [{ v: 1, id: 'd2', taskId: task.id, round: 2, createdAt: 1_000 } as DispatchRecord], [link])
  const emitted: string[] = []
  const tracker = createTaskRuntimeTracker({
    ctx: { get: () => undefined, on: () => () => undefined, effect: () => () => undefined } as never,
    stores,
    now: () => now,
    onRuntime: (taskId) => { emitted.push(taskId) },
    sessionLive: async () => true,
    readEvents: async () => [
      event(1, 'turn/start', 1_000),
      event(2, 'step/start', 1_100),
      usageEvent(3, 'assistant/message', 1_200, 1, 1, { inputTokens: 1_000, outputTokens: 200, cacheReadTokens: 3_000 }),
      { seq: 4, type: 'request/context', time: 1_250, data: { contextWindow: 10_000 } },
    ],
  })
  const hydrated = await tracker.ensure(task)
  assert.equal(hydrated?.steps, 1)
  assert.equal(hydrated?.roundTokens, 4_200)
  assert.equal(hydrated?.contextPct, 40)

  now = 1_600
  await tracker.handleEvent('sess-1', event(5, 'step/start', 1_500))
  assert.equal(tracker.get(task.id)?.steps, 2)
  assert.equal(tracker.get(task.id)?.roundTokens, 4_200)

  await tracker.handleEvent('sess-1', usageEvent(6, 'assistant/message', 1_550, 1, 2, { inputTokens: 2_000, outputTokens: 500, cacheReadTokens: 5_000 }))
  assert.equal(tracker.get(task.id)?.roundTokens, 11_700)
  assert.equal(tracker.get(task.id)?.contextUsedTokens, 7_000)
  assert.equal(tracker.get(task.id)?.contextPct, 70)
  assert.equal(emitted.length, 2)

  // 水合已包含 / 已处理的 seq 不重复累计，也不重复广播。
  await tracker.handleEvent('sess-1', usageEvent(6, 'assistant/message', 1_550, 1, 2, { inputTokens: 2_000, outputTokens: 500, cacheReadTokens: 5_000 }))
  assert.equal(tracker.get(task.id)?.roundTokens, 11_700)
  assert.equal(emitted.length, 2)

  // 新请求窗口与 retry 结算事件：不刷新快照也即时生效。
  await tracker.handleEvent('sess-1', { seq: 7, type: 'request/context', time: 1_560, data: { contextWindow: 20_000 } })
  assert.equal(tracker.get(task.id)?.contextPct, 35)
  await tracker.handleEvent('sess-1', usageEvent(8, 'assistant/attempt', 1_580, 1, 3, { inputTokens: 100, outputTokens: 50 }))
  assert.equal(tracker.get(task.id)?.roundTokens, 11_850)
  await tracker.handleEvent('sess-1', { seq: 9, type: 'llm/retry-started', time: 1_590, data: { turn: 1, step: 3 } })
  await tracker.handleEvent('sess-1', usageEvent(10, 'assistant/message', 1_600, 1, 3, { inputTokens: 200, outputTokens: 25 }))
  assert.equal(tracker.get(task.id)?.roundTokens, 12_075)
  tracker.dispose()
})

test('missing usage and window stay undefined (client shows placeholders, never throws)', () => {
  const runtime = computeRoundRuntime({
    events: [event(1, 'turn/start', 1_000), event(2, 'step/start', 1_100)],
    roundStartAt: 1_000,
    sessionLive: true,
    now: 1_500,
  })
  assert.equal(runtime.roundTokens, undefined)
  assert.equal(runtime.contextPct, undefined)
  assert.equal(runtime.contextUsedTokens, undefined)
  assert.equal(runtime.contextWindowTokens, undefined)
})
