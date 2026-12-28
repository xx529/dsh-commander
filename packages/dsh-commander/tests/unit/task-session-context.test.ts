// 主会话上下文占用（sessionContext）：contextPressure 投影 → 百分比；live/冷缓存读取；事件驱动刷新。
import test from 'node:test'
import assert from 'node:assert/strict'
import { contextFromPressureView, contextFromProjectionRead, createSessionContextTracker } from '../../src/host/query/session-context.ts'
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
