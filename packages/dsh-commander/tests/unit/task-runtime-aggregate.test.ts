// 任务卡本轮 token 合计：主会话 + 子 agent/teammate，嵌套、去重、跨轮、缺失降级、实时刷新。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  computeRoundRuntime,
  createTaskRuntimeTracker,
  foldSessionRoundTokens,
  type TaskRuntimeTracker,
} from '../../src/host/query/task-runtime.ts'
import type { SessionEventLike } from '../../src/host/dsh-types.ts'
import type { DispatchRecord, SessionLinkRecord, TaskRecord } from '../../src/host/schema.ts'
import type { StoreSet } from '../../src/host/store/index.ts'
import type { SessionLogRead } from '../../src/host/session/session-records.ts'

const ROUND_START = 1_000

const ev = (seq: number, type: string, time: number, data: Record<string, unknown> = {}): SessionEventLike => ({
  seq, type, time, data,
})

const usageEvent = (
  seq: number,
  time: number,
  turn: number,
  step: number,
  usage: Record<string, unknown>,
): SessionEventLike => ({
  seq,
  type: 'assistant/message',
  time,
  data: { turn, step, usage },
})

const attemptEvent = (
  seq: number,
  time: number,
  turn: number,
  step: number,
  usage: Record<string, unknown>,
): SessionEventLike => ({
  seq,
  type: 'assistant/attempt',
  time,
  data: { turn, step, stream: [{ type: 'chunk', time, chunk: { type: 'usage', usage } }] },
})

function baseTask(overrides: Partial<TaskRecord> = {}): TaskRecord {
  return {
    v: 1,
    id: 'task_runtime_agg',
    title: '本轮 token 合计',
    goal: '目标',
    status: 'running',
    workspaceId: 'ws-a',
    priority: 'normal',
    commandId: '',
    assignments: ['sess-main'],
    primarySessionId: 'sess-main',
    acceptance: [],
    round: 1,
    timeline: [],
    version: 1,
    createdAt: 100,
    updatedAt: 100,
    lastActivityAt: 1_900,
    ...overrides,
  }
}

function fakeStores(task: TaskRecord): StoreSet {
  const dispatch = { v: 1, id: 'd1', taskId: task.id, round: task.round ?? 1, createdAt: ROUND_START } as DispatchRecord
  const link: SessionLinkRecord = {
    v: 1, sessionId: task.primarySessionId ?? 'sess-main', workspaceId: task.workspaceId, taskId: task.id,
    role: 'work', mode: 'new', createdAt: ROUND_START, round: task.round ?? 1, status: 'running',
  }
  return {
    tasks: {
      get: (id: string) => (id === task.id ? task : undefined),
      list: () => [task],
    },
    dispatches: {
      list: () => [dispatch],
      listByTask: (taskId: string) => (taskId === task.id ? [dispatch] : []),
    },
    sessions: { list: () => [link] },
  } as unknown as StoreSet
}

interface Harness {
  tracker: TaskRuntimeTracker
  task: TaskRecord
  logs: Record<string, SessionLogRead | undefined>
  descendants: (string[] | undefined)[]
  emitted: string[]
  live: Set<string>
}

/** listDescendants 依次返回 descendants 队列（用完后重复最后一个）；日志按 sessionId 查 logs。 */
function makeHarness(input: {
  task?: TaskRecord
  logs: Record<string, SessionLogRead | undefined>
  descendants?: (string[] | undefined)[]
}): Harness {
  const task = input.task ?? baseTask()
  const logs = input.logs
  const descendants = input.descendants ?? [[]]
  let descIndex = 0
  const emitted: string[] = []
  const live = new Set<string>(Object.keys(logs))
  const tracker = createTaskRuntimeTracker({
    ctx: { get: () => undefined, on: () => () => undefined, effect: () => () => undefined } as never,
    stores: fakeStores(task),
    now: () => 2_000,
    onRuntime: (taskId) => { emitted.push(taskId) },
    sessionLive: async (_ctx, sessionId) => live.has(sessionId),
    readLog: async (_ctx, sessionId) => logs[sessionId],
    listDescendants: async () => {
      const current = descendants[Math.min(descIndex, descendants.length - 1)]
      descIndex += 1
      return current
    },
  })
  return { tracker, task, logs, descendants, emitted, live }
}

const mainLog = (events: SessionEventLike[], inheritedEventCount = 0): SessionLogRead => ({ events, inheritedEventCount })

test('foldSessionRoundTokens excludes inherited fork prefix but keeps own current-round events', () => {
  const events: SessionEventLike[] = [
    usageEvent(0, 1_050, 1, 1, { inputTokens: 9_000, outputTokens: 999 }), // inherited（seq < 2）
    usageEvent(1, 1_100, 1, 2, { inputTokens: 9_000, outputTokens: 999 }), // inherited（seq < 2）
    usageEvent(2, 1_200, 2, 1, { inputTokens: 10, outputTokens: 5 }),
    usageEvent(3, 900, 1, 0, { inputTokens: 777, outputTokens: 7 }), // 上一轮时间
    { seq: 4, type: 'step/start', time: 1_250, data: {} },
  ]
  const fold = foldSessionRoundTokens(events, ROUND_START, 2)
  assert.equal(fold.tokens, 15)
  assert.equal(fold.sawUsageEvent, true)
  // 无继承前缀时沿用既有主会话口径（所有当前轮样本）。
  assert.equal(foldSessionRoundTokens(events, ROUND_START, 0).tokens, 20_013)
})

test('tracker total = main + subagent + teammate + nested grandchild, duplicate ids counted once', async () => {
  const h = makeHarness({
    logs: {
      'sess-main': mainLog([
        ev(1, 'turn/start', 1_000),
        ev(2, 'step/start', 1_100),
        usageEvent(3, 1_200, 1, 1, { inputTokens: 100, outputTokens: 50, cacheReadTokens: 1_000, cacheWriteTokens: 25 }),
      ]),
      'sess-sub': mainLog([
        ev(1, 'turn/start', 1_250),
        usageEvent(2, 1_300, 1, 1, { inputTokens: 10, outputTokens: 5 }),
      ]),
      'sess-team': mainLog([
        ev(1, 'turn/start', 1_350),
        usageEvent(2, 1_400, 1, 1, { inputTokens: 20, outputTokens: 10 }),
      ]),
      'sess-grand': mainLog([
        ev(1, 'turn/start', 1_450),
        usageEvent(2, 1_500, 1, 1, { inputTokens: 5, outputTokens: 5 }),
      ]),
    },
    descendants: [['sess-sub', 'sess-team', 'sess-grand', 'sess-grand', 'sess-sub']],
  })
  const runtime = await h.tracker.ensure(h.task)
  assert.equal(runtime?.roundTokens, 1_175)
  assert.equal(runtime?.roundTokensSubagents, 55)
  assert.equal(runtime?.roundTokensTotal, 1_230)
  assert.equal(runtime?.roundTokensComplete, true)
  assert.equal(runtime?.roundTokensMissing, 0)
  // 子会话的 step/start 不得混进主会话 steps（主会话 1 步）。
  assert.equal(runtime?.steps, 1)
  h.tracker.dispose()
})

test('cross-round and inherited-prefix usage never enters the total', async () => {
  const h = makeHarness({
    logs: {
      'sess-main': mainLog([
        ev(1, 'turn/start', 900),
        usageEvent(2, 950, 1, 1, { inputTokens: 500, outputTokens: 500 }), // 上一轮
        ev(3, 'turn/start', 1_000),
        usageEvent(4, 1_100, 2, 1, { inputTokens: 40, outputTokens: 10 }),
      ]),
      'sess-fork': mainLog([
        // 继承前缀：时间在轮内但属于父会话，必须排除。
        usageEvent(10, 1_050, 2, 1, { inputTokens: 8_000, outputTokens: 8 }),
        usageEvent(11, 1_150, 2, 2, { inputTokens: 8_000, outputTokens: 8 }),
        // 自己的本轮事件。
        usageEvent(12, 1_300, 3, 1, { inputTokens: 7, outputTokens: 3 }),
      ], 12),
      'sess-old': mainLog([
        // 该子会话本轮无用量（上一轮时间）→ 合法 0，不算缺失。
        usageEvent(1, 900, 1, 1, { inputTokens: 999, outputTokens: 1 }),
      ]),
    },
    descendants: [['sess-fork', 'sess-old']],
  })
  const runtime = await h.tracker.ensure(h.task)
  assert.equal(runtime?.roundTokens, 50)
  assert.equal(runtime?.roundTokensSubagents, 10)
  assert.equal(runtime?.roundTokensTotal, 60)
  assert.equal(runtime?.roundTokensComplete, true)
  assert.equal(runtime?.roundTokensMissing, 0)
  h.tracker.dispose()
})

test('computeRoundRuntime applies inheritedEventCount to token fold only', () => {
  const events: SessionEventLike[] = [
    ev(1, 'turn/start', 1_000),
    usageEvent(2, 1_100, 1, 1, { inputTokens: 100, outputTokens: 0 }),
    usageEvent(3, 1_200, 1, 2, { inputTokens: 10, outputTokens: 0 }),
    ev(4, 'step/start', 1_250),
  ]
  const full = computeRoundRuntime({ events, roundStartAt: ROUND_START, sessionLive: true, now: 2_000 })
  assert.equal(full.roundTokens, 110)
  const cut = computeRoundRuntime({ events, roundStartAt: ROUND_START, sessionLive: true, now: 2_000, inheritedEventCount: 3 })
  assert.equal(cut.roundTokens, 10)
  // step 口径不因继承前缀而改变（本卡不改 step/context）。
  assert.equal(cut.steps, 1)
  assert.equal(full.steps, 1)
})

test('partial missing degrades to a marked lower bound and never treats missing as zero', async () => {
  const h = makeHarness({
    logs: {
      'sess-main': mainLog([usageEvent(1, 1_100, 1, 1, { inputTokens: 100, outputTokens: 0 })]),
      'sess-ok': mainLog([usageEvent(1, 1_200, 1, 1, { inputTokens: 30, outputTokens: 0 })]),
      'sess-lost': undefined,
    },
    descendants: [['sess-ok', 'sess-lost']],
  })
  const runtime = await h.tracker.ensure(h.task)
  assert.equal(runtime?.roundTokensTotal, 130)
  assert.equal(runtime?.roundTokensSubagents, 30)
  assert.equal(runtime?.roundTokensComplete, false)
  assert.equal(runtime?.roundTokensMissing, 1)
  h.tracker.dispose()
})

test('unavailable descendant enumeration → incomplete total (main lower bound), not claimed as complete', async () => {
  const h = makeHarness({
    logs: { 'sess-main': mainLog([usageEvent(1, 1_100, 1, 1, { inputTokens: 100, outputTokens: 0 })]) },
    descendants: [undefined],
  })
  const runtime = await h.tracker.ensure(h.task)
  assert.equal(runtime?.roundTokensTotal, 100)
  assert.equal(runtime?.roundTokensComplete, false)
  assert.equal(runtime?.roundTokensMissing, undefined)
  h.tracker.dispose()
})

test('no valid usage anywhere keeps totals undefined (no fake 0)', async () => {
  const h = makeHarness({
    logs: {
      'sess-main': mainLog([ev(1, 'turn/start', 1_000), ev(2, 'step/start', 1_100)]),
      'sess-child': mainLog([ev(1, 'turn/start', 1_200)]),
    },
    descendants: [['sess-child']],
  })
  const runtime = await h.tracker.ensure(h.task)
  assert.equal(runtime?.roundTokens, undefined)
  assert.equal(runtime?.roundTokensTotal, undefined)
  assert.equal(runtime?.roundTokensComplete, undefined)
  h.tracker.dispose()
})

test('real-time: catalog adds a child, child events add/replace/retry/dedupe without touching main metrics', async () => {
  const h = makeHarness({
    logs: {
      'sess-main': mainLog([
        ev(1, 'turn/start', 1_000),
        ev(2, 'step/start', 1_100),
        usageEvent(3, 1_200, 1, 1, { inputTokens: 100, outputTokens: 0 }),
        ev(4, 'request/context', 1_250, { contextWindow: 10_000 }),
      ]),
      'sess-child': mainLog([ev(1, 'turn/start', 1_300)]),
    },
    descendants: [[], ['sess-child'], ['sess-child', 'sess-grand'], ['sess-child', 'sess-grand']],
  })
  h.live.add('sess-child')
  const seeded = await h.tracker.ensure(h.task)
  assert.equal(seeded?.roundTokensTotal, 100)
  assert.equal(seeded?.roundTokensComplete, true)

  // 新子会话：catalog 事件 → 重枚举 + 读取新子会话日志。
  h.logs['sess-child'] = mainLog([
    ev(1, 'turn/start', 1_300),
    usageEvent(2, 1_400, 1, 1, { inputTokens: 50, outputTokens: 10 }),
  ])
  await h.tracker.handleEvent('sess-main', ev(5, 'subagent/catalog', 1_450))
  assert.equal(h.tracker.get(h.task.id)?.roundTokensTotal, 160)
  assert.equal(h.tracker.get(h.task.id)?.roundTokensSubagents, 60)
  assert.equal(h.tracker.get(h.task.id)?.roundTokensComplete, true)

  // 子会话增量 usage → 合计实时增加。
  await h.tracker.handleEvent('sess-child', usageEvent(3, 1_500, 1, 2, { inputTokens: 20, outputTokens: 5 }))
  assert.equal(h.tracker.get(h.task.id)?.roundTokensTotal, 185)
  // 同一条事件重放（同 seq）→ 不重复计。
  const emittedBefore = h.emitted.length
  await h.tracker.handleEvent('sess-child', usageEvent(3, 1_500, 1, 2, { inputTokens: 20, outputTokens: 5 }))
  assert.equal(h.tracker.get(h.task.id)?.roundTokensTotal, 185)
  assert.equal(h.emitted.length, emittedBefore)

  // 同 turn+step 的 attempt → message 替换，不重复；retry 后新 attempt 累加。
  await h.tracker.handleEvent('sess-child', attemptEvent(4, 1_520, 1, 3, { inputTokens: 30, outputTokens: 0 }))
  assert.equal(h.tracker.get(h.task.id)?.roundTokensTotal, 215)
  await h.tracker.handleEvent('sess-child', usageEvent(5, 1_530, 1, 3, { inputTokens: 30, outputTokens: 0 }))
  assert.equal(h.tracker.get(h.task.id)?.roundTokensTotal, 215)
  await h.tracker.handleEvent('sess-child', ev(6, 'llm/retry-started', 1_540, { turn: 1, step: 3 }))
  await h.tracker.handleEvent('sess-child', attemptEvent(7, 1_550, 1, 3, { inputTokens: 30, outputTokens: 0 }))
  assert.equal(h.tracker.get(h.task.id)?.roundTokensTotal, 245)

  // 子会话 step/context 事件不得影响主会话 steps / contextPct。
  const before = h.tracker.get(h.task.id)
  await h.tracker.handleEvent('sess-child', ev(8, 'step/start', 1_560))
  await h.tracker.handleEvent('sess-child', ev(9, 'request/context', 1_570, { contextWindow: 1_000 }))
  const after = h.tracker.get(h.task.id)
  assert.equal(after?.steps, before?.steps)
  assert.equal(after?.contextWindowTokens, before?.contextWindowTokens)
  assert.equal(after?.contextPct, before?.contextPct)

  // 嵌套：子会话 catalog 发现孙级 → 整棵树重枚举，孙级历史日志一并计入。
  h.logs['sess-grand'] = mainLog([usageEvent(1, 1_600, 1, 1, { inputTokens: 40, outputTokens: 0 })])
  h.live.add('sess-grand')
  await h.tracker.handleEvent('sess-child', ev(10, 'subagent/catalog', 1_580))
  assert.equal(h.tracker.get(h.task.id)?.roundTokensSubagents, 145 + 40)
  assert.equal(h.tracker.get(h.task.id)?.roundTokensTotal, 100 + 185)
  h.tracker.dispose()
})

test('a missing child sample recovers when its log becomes readable (no fake zero)', async () => {
  const h = makeHarness({
    logs: {
      'sess-main': mainLog([usageEvent(1, 1_100, 1, 1, { inputTokens: 100, outputTokens: 0 })]),
      'sess-child': undefined,
    },
    descendants: [['sess-child']],
  })
  const first = await h.tracker.ensure(h.task)
  assert.equal(first?.roundTokensTotal, 100)
  assert.equal(first?.roundTokensComplete, false)
  assert.equal(first?.roundTokensMissing, 1)

  // 子会话日志变得可读，且有本轮 usage；重新水合（下一轮 ensure 之前缓存仍是旧状态）用新 tracker 验证。
  h.logs['sess-child'] = mainLog([usageEvent(1, 1_200, 1, 1, { inputTokens: 60, outputTokens: 0 })])
  h.tracker.dispose()
  const h2 = makeHarness({
    logs: h.logs,
    descendants: [['sess-child']],
  })
  const second = await h2.tracker.ensure(h2.task)
  assert.equal(second?.roundTokensTotal, 160)
  assert.equal(second?.roundTokensComplete, true)
  assert.equal(second?.roundTokensMissing, 0)
  h2.tracker.dispose()
})

test('a child event recovers a missing child log incrementally and marks complete', async () => {
  const h = makeHarness({
    logs: {
      'sess-main': mainLog([usageEvent(1, 1_100, 1, 1, { inputTokens: 100, outputTokens: 0 })]),
      'sess-child': undefined,
    },
    descendants: [['sess-child']],
  })
  const first = await h.tracker.ensure(h.task)
  assert.equal(first?.roundTokensComplete, false)
  h.live.add('sess-child')
  h.logs['sess-child'] = mainLog([
    usageEvent(1, 1_200, 1, 1, { inputTokens: 60, outputTokens: 0 }),
    usageEvent(2, 1_300, 1, 2, { inputTokens: 5, outputTokens: 0 }),
  ])
  await h.tracker.handleEvent('sess-child', usageEvent(2, 1_300, 1, 2, { inputTokens: 5, outputTokens: 0 }))
  const second = h.tracker.get(h.task.id)
  assert.equal(second?.roundTokensTotal, 165)
  assert.equal(second?.roundTokensComplete, true)
  assert.equal(second?.roundTokensMissing, 0)
  h.tracker.dispose()
})

test('roundTokensByAgent: two descendants in catalog order — one with tokens, one missing', async () => {
  const h = makeHarness({
    logs: {
      'sess-main': mainLog([usageEvent(1, 1_100, 1, 1, { inputTokens: 100, outputTokens: 0 })]),
      'sess-ok': mainLog([
        ev(1, 'turn/start', 1_150),
        usageEvent(2, 1_200, 1, 1, { inputTokens: 20, outputTokens: 5 }),
        usageEvent(3, 1_300, 1, 2, { inputTokens: 4, outputTokens: 1 }),
      ]),
      'sess-lost': undefined,
    },
    descendants: [['sess-ok', 'sess-lost']],
  })
  const runtime = await h.tracker.ensure(h.task)
  assert.deepEqual(runtime?.roundTokensByAgent, [
    { sessionId: 'sess-ok', tokens: 30, missing: false },
    { sessionId: 'sess-lost', missing: true },
  ])
  // 聚合口径不变：主会话 + 已知后代 = 合计；缺失不计 0、不进合计。
  assert.equal(runtime?.roundTokens, 100)
  assert.equal(runtime?.roundTokensSubagents, 30)
  assert.equal(runtime?.roundTokensTotal, 130)
  assert.equal(runtime?.roundTokensMissing, 1)
  assert.equal(runtime?.roundTokensComplete, false)
  h.tracker.dispose()
})

test('roundTokensByAgent: readable child without usage this round is not missing; invalid sample is missing', async () => {
  const h = makeHarness({
    logs: {
      'sess-main': mainLog([usageEvent(1, 1_100, 1, 1, { inputTokens: 100, outputTokens: 0 })]),
      'sess-idle': mainLog([ev(1, 'turn/start', 1_150)]),
      'sess-bad-sample': mainLog([
        ev(1, 'turn/start', 1_150),
        usageEvent(2, 1_200, 1, 1, { inputTokens: -1, outputTokens: 0 }),
      ]),
    },
    descendants: [['sess-idle', 'sess-bad-sample']],
  })
  const runtime = await h.tracker.ensure(h.task)
  assert.deepEqual(runtime?.roundTokensByAgent, [
    { sessionId: 'sess-idle', missing: false },
    { sessionId: 'sess-bad-sample', missing: true },
  ])
  assert.equal(runtime?.roundTokensMissing, 1)
  assert.equal(runtime?.roundTokensComplete, false)
  h.tracker.dispose()
})

test('roundTokensByAgent: omitted when descendants cannot be enumerated (descendantsKnown=false)', async () => {
  const h = makeHarness({
    logs: { 'sess-main': mainLog([usageEvent(1, 1_100, 1, 1, { inputTokens: 100, outputTokens: 0 })]) },
    descendants: [undefined],
  })
  const runtime = await h.tracker.ensure(h.task)
  assert.ok(runtime !== undefined)
  assert.equal('roundTokensByAgent' in runtime, false)
  assert.equal(runtime.roundTokensByAgent, undefined)
  // 其余聚合降级口径不变。
  assert.equal(runtime.roundTokensTotal, 100)
  assert.equal(runtime.roundTokensComplete, false)
  assert.equal(runtime.roundTokensMissing, undefined)
  h.tracker.dispose()
})

test('roundTokensByAgent: follows catalog order, updates on catalog add and child usage events', async () => {
  const h = makeHarness({
    logs: {
      'sess-main': mainLog([usageEvent(1, 1_100, 1, 1, { inputTokens: 100, outputTokens: 0 })]),
      'sess-b': mainLog([usageEvent(1, 1_200, 1, 1, { inputTokens: 7, outputTokens: 0 })]),
      'sess-a': mainLog([usageEvent(1, 1_250, 1, 1, { inputTokens: 11, outputTokens: 0 })]),
    },
    descendants: [['sess-b', 'sess-a'], ['sess-b', 'sess-a', 'sess-c']],
  })
  const first = await h.tracker.ensure(h.task)
  // 顺序 = listDescendants 目录顺序（不是按 token 大小/名字排序）；不含主会话。
  assert.deepEqual(first?.roundTokensByAgent, [
    { sessionId: 'sess-b', tokens: 7, missing: false },
    { sessionId: 'sess-a', tokens: 11, missing: false },
  ])

  // catalog 增员 → 重新枚举（已有后代保留水位）；新后代日志可读后带分项。
  h.logs['sess-c'] = mainLog([usageEvent(1, 1_300, 1, 1, { inputTokens: 13, outputTokens: 0 })])
  await h.tracker.handleEvent('sess-main', ev(5, 'subagent/catalog', 1_450))
  assert.deepEqual(h.tracker.get(h.task.id)?.roundTokensByAgent, [
    { sessionId: 'sess-b', tokens: 7, missing: false },
    { sessionId: 'sess-a', tokens: 11, missing: false },
    { sessionId: 'sess-c', tokens: 13, missing: false },
  ])

  // 子会话增量 usage → 该分项实时更新。
  await h.tracker.handleEvent('sess-a', usageEvent(2, 1_500, 1, 2, { inputTokens: 5, outputTokens: 0 }))
  assert.deepEqual(h.tracker.get(h.task.id)?.roundTokensByAgent, [
    { sessionId: 'sess-b', tokens: 7, missing: false },
    { sessionId: 'sess-a', tokens: 16, missing: false },
    { sessionId: 'sess-c', tokens: 13, missing: false },
  ])
  h.tracker.dispose()
})
