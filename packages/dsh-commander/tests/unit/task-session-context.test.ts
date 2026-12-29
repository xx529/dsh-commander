// 主会话上下文占用（sessionContext）：contextPressure 投影 → 百分比；live/冷缓存读取；事件驱动刷新。
import test from 'node:test'
import assert from 'node:assert/strict'
import { contextFromPressureView, contextFromProjectionRead, createSessionContextTracker, occupancyFromPressureView, occupancyFromProjectionRead } from '../../src/host/query/session-context.ts'
import { createFakeCtx } from '../fakes/fakes.ts'

test('contextFromPressureView: pressureTokens / contextWindow, rounding + cap, ignores projectedTokens', () => {
  assert.deepEqual(
    contextFromPressureView({ pressureTokens: 60_000, contextWindow: 128_000, projectedTokens: 127_000 }),
    { pct: 47, usedTokens: 60_000, windowTokens: 128_000 },
  )
  assert.equal(contextFromPressureView({ pressureTokens: 1, contextWindow: 3 })?.pct, 33)
  assert.equal(contextFromPressureView({ pressureTokens: 200, contextWindow: 100 })?.pct, 100)
  assert.equal(contextFromPressureView({ pressureTokens: 0, contextWindow: 100 })?.pct, 0)
  assert.equal(contextFromPressureView({ pressureTokens: 60_000 }), undefined)
  assert.equal(contextFromPressureView({ contextWindow: 128_000 }), undefined)
  assert.equal(contextFromPressureView({ pressureTokens: 10, contextWindow: 0 }), undefined)
  assert.equal(contextFromPressureView({ pressureTokens: -1, contextWindow: 100 }), undefined)
  assert.equal(contextFromPressureView(null), undefined)
})

test('contextFromProjectionRead: values.contextPressure only', () => {
  assert.deepEqual(
    contextFromProjectionRead({ values: { contextPressure: { pressureTokens: 64_000, contextWindow: 128_000 } } }),
    { pct: 50, usedTokens: 64_000, windowTokens: 128_000 },
  )
  assert.equal(contextFromProjectionRead({ values: {} }), undefined)
  assert.equal(contextFromProjectionRead(undefined), undefined)
})

test('tracker: live session reads contextPressure via getProjections; cold session falls back to header cache', async () => {
  const liveSession = { id: 's-live' }
  const headerCold = { id: 's-cold' }
  let listCalls = 0
  const ctx = createFakeCtx({
    services: {
      sessions: { get: (id: string) => (id === 's-live' ? liveSession : undefined) },
      sessionQuery: { listSessions: async () => { listCalls += 1; return [{ header: headerCold }] } },
      sessionProjections: {
        getProjections: (subject: unknown, keys?: readonly string[]) => {
          assert.equal(subject, liveSession)
          assert.deepEqual(keys, ['contextPressure'])
          return { values: { contextPressure: { pressureTokens: 60_000, contextWindow: 128_000 } } }
        },
        getProjectionsFromCache: (header: unknown, keys?: readonly string[]) => {
          assert.equal(header, headerCold)
          assert.deepEqual(keys, ['contextPressure'])
          return { values: { contextPressure: { pressureTokens: 32_000, contextWindow: 64_000 } } }
        },
      },
    },
  })
  const tracker = createSessionContextTracker({ ctx })
  const result = await tracker.refresh(['s-live', 's-cold', 's-live', ''])
  assert.equal(result.get('s-live')?.pct, 47)
  assert.equal(result.get('s-cold')?.pct, 50)
  assert.equal(tracker.get('s-live')?.pct, 47)
  assert.equal(tracker.get('s-cold')?.pct, 50)
  assert.equal(listCalls, 1, 'cold headers listed once per refresh batch')
  tracker.dispose()
})

test('tracker: live session without projection data does not fall back to cold cache; missing service degrades', async () => {
  let listCalls = 0
  const ctx = createFakeCtx({
    services: {
      sessions: { get: () => ({ id: 's-live' }) },
      sessionQuery: { listSessions: async () => { listCalls += 1; return [] } },
      sessionProjections: { getProjections: () => ({ values: {} }) },
    },
  })
  const tracker = createSessionContextTracker({ ctx })
  assert.deepEqual(await tracker.refresh(['s-live']), new Map())
  assert.equal(listCalls, 0)
  assert.equal(tracker.get('s-live'), undefined)

  const bare = createSessionContextTracker({ ctx: createFakeCtx({ services: {} }) })
  assert.equal((await bare.refresh(['x'])).size, 0)
})

test('tracker.subscribe: usage settlement / request/context refresh live projection and notify only on change', async () => {
  const liveSession = { id: 's-ev' }
  let view = { pressureTokens: 10_000, contextWindow: 100_000 }
  const ctx = createFakeCtx({
    services: {
      sessions: { get: (id: string) => (id === 's-ev' ? liveSession : undefined) },
      sessionProjections: { getProjections: () => ({ values: { contextPressure: view } }) },
    },
  })
  const changes: string[] = []
  const tracker = createSessionContextTracker({ ctx, onContextChange: (id) => { changes.push(id) } })
  const off = tracker.subscribe()
  await tracker.refresh(['s-ev'])
  assert.equal(tracker.get('s-ev')?.pct, 10)

  view = { pressureTokens: 50_000, contextWindow: 100_000 }
  ctx.emit('session/event', liveSession, { seq: 1, type: 'assistant/message', data: {} })
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.deepEqual(changes, ['s-ev'])
  assert.equal(tracker.get('s-ev')?.pct, 50)

  ctx.emit('session/event', liveSession, { seq: 2, type: 'request/context', data: {} })
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.deepEqual(changes, ['s-ev'], 'unchanged value must not notify again')

  view = { pressureTokens: 60_000, contextWindow: 100_000 }
  ctx.emit('session/event', liveSession, { seq: 3, type: 'step/start', data: {} })
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.deepEqual(changes, ['s-ev'], 'non-context events are ignored')

  view = { pressureTokens: 80_000, contextWindow: 100_000 }
  ctx.emit('session/event', liveSession, { seq: 4, type: 'assistant/attempt', data: {} })
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.deepEqual(changes, ['s-ev', 's-ev'])
  assert.equal(tracker.get('s-ev')?.pct, 80)

  off()
  view = { pressureTokens: 90_000, contextWindow: 100_000 }
  ctx.emit('session/event', liveSession, { seq: 5, type: 'assistant/message', data: {} })
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.deepEqual(changes, ['s-ev', 's-ev'], 'unsubscribe stops event handling')
  tracker.dispose()
})


// ---------------------------------------------------------------- R7：DSH contextOccupancy 口径（轮换阈值用）
test('occupancyFromPressureView: projectedTokens 优先于 pressureTokens（压缩后立即下降），缺省回退 pressureTokens', () => {
  // 采样后发生压缩：pressureTokens 仍高，projectedTokens 已下降 → 用 projected
  assert.deepEqual(
    occupancyFromPressureView({ pressureTokens: 90_000, projectedTokens: 50_000, contextWindow: 100_000 }),
    { pct: 50, usedTokens: 50_000, windowTokens: 100_000 },
  )
  // projectedTokens 缺省 → 回退 pressureTokens
  assert.deepEqual(
    occupancyFromPressureView({ pressureTokens: 64_000, contextWindow: 128_000 }),
    { pct: 50, usedTokens: 64_000, windowTokens: 128_000 },
  )
  // projectedTokens 为 0 也是有效值（不是缺席）
  assert.deepEqual(
    occupancyFromPressureView({ pressureTokens: 90_000, projectedTokens: 0, contextWindow: 100_000 }),
    { pct: 0, usedTokens: 0, windowTokens: 100_000 },
  )
  // 四舍五入 + 封顶 100
  assert.equal(occupancyFromPressureView({ pressureTokens: 1, contextWindow: 3 })?.pct, 33)
  assert.equal(occupancyFromPressureView({ pressureTokens: 200, contextWindow: 100 })?.pct, 100)
  // 无法评估
  assert.equal(occupancyFromPressureView({ projectedTokens: 50_000 }), undefined)
  assert.equal(occupancyFromPressureView({ contextWindow: 100_000 }), undefined)
  assert.equal(occupancyFromPressureView({ pressureTokens: 1, contextWindow: 0 }), undefined)
  assert.equal(occupancyFromPressureView({ pressureTokens: -1, contextWindow: 100 }), undefined)
  assert.equal(occupancyFromPressureView(null), undefined)
})

test('occupancyFromProjectionRead: 仅读取 values.contextPressure，projected 优先', () => {
  assert.deepEqual(
    occupancyFromProjectionRead({ values: { contextPressure: { pressureTokens: 70_000, projectedTokens: 30_000, contextWindow: 100_000 } } }),
    { pct: 30, usedTokens: 30_000, windowTokens: 100_000 },
  )
  assert.equal(occupancyFromProjectionRead({ values: {} }), undefined)
  assert.equal(occupancyFromProjectionRead(undefined), undefined)
})

test('tracker.getOccupancy: 与任务卡 pct 口径并存（卡片=pressureTokens，occupancy=projectedTokens 优先）', async () => {
  const liveSession = { id: 's-live' }
  const ctx = createFakeCtx({
    services: {
      sessions: { get: (id: string) => (id === 's-live' ? liveSession : undefined) },
      sessionProjections: {
        getProjections: () => ({
          values: { contextPressure: { pressureTokens: 60_000, projectedTokens: 30_000, contextWindow: 100_000 } },
        }),
      },
    },
  })
  const tracker = createSessionContextTracker({ ctx })
  await tracker.refresh(['s-live'])
  // 既有任务卡展示口径保持不变
  assert.equal(tracker.get('s-live')?.pct, 60)
  // R7 轮换阈值口径（DSH contextOccupancy）
  assert.deepEqual(tracker.getOccupancy('s-live'), { pct: 30, usedTokens: 30_000, windowTokens: 100_000 })
  // 未刷新过的会话缺省
  assert.equal(tracker.getOccupancy('s-unknown'), undefined)
  tracker.dispose()
})
