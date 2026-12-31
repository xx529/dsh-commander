// 主会话当前模型（sessionModel）：DSH modelSelection 投影视图 → provider/model/reasoningEffort；
// provider 展示名来自 ctx.llm.listProviders()；live / 冷缓存读取；model/selection 与 request/header 事件刷新。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSessionModelTracker, sessionModelFromProjectionRead } from '../../src/host/query/session-model.ts'
import { createFakeCtx } from '../fakes/fakes.ts'

test('sessionModelFromProjectionRead: uses view.next (pending ?? lastUsed), falls back to lastUsed, rejects invalid', () => {
  assert.deepEqual(
    sessionModelFromProjectionRead({
      values: {
        modelSelection: {
          lastUsed: { provider: 'old', model: 'old-model', reasoningEffort: 'low' },
          next: { provider: 'tokfans', model: 'deepseek-flash', reasoningEffort: 'high' },
        },
      },
    }),
    { provider: 'tokfans', model: 'deepseek-flash', reasoningEffort: 'high' },
  )
  // next null → lastUsed（视图契约下 next = pending ?? lastUsed；防御性兜底）
  assert.deepEqual(
    sessionModelFromProjectionRead({
      values: { modelSelection: { lastUsed: { provider: 'p', model: 'm' }, next: null } },
    }),
    { provider: 'p', model: 'm' },
  )
  // effort 缺省不补默认值（adapter 默认由 Client 文案表达）
  const noEffort = sessionModelFromProjectionRead({
    values: { modelSelection: { lastUsed: null, next: { provider: 'p', model: 'm' } } },
  })
  assert.deepEqual(noEffort, { provider: 'p', model: 'm' })
  assert.equal('reasoningEffort' in noEffort!, false)
  // 无效/空/未注册
  assert.equal(sessionModelFromProjectionRead({ values: { modelSelection: { lastUsed: null, next: null } } }), undefined)
  assert.equal(sessionModelFromProjectionRead({ values: {} }), undefined)
  assert.equal(sessionModelFromProjectionRead({ values: { modelSelection: { next: { provider: '', model: 'm' } } } }), undefined)
  assert.equal(sessionModelFromProjectionRead({ values: { modelSelection: { next: { provider: 'p', model: '  ' } } } }), undefined)
  assert.equal(sessionModelFromProjectionRead({ values: { modelSelection: { next: { provider: 1, model: 'm' } } } }), undefined)
  assert.equal(sessionModelFromProjectionRead({ values: { modelSelection: null } }), undefined)
  assert.equal(sessionModelFromProjectionRead(undefined), undefined)
  assert.equal(sessionModelFromProjectionRead(null), undefined)
})

test('tracker: live session reads modelSelection via getProjections; cold session falls back to header cache; provider name from llm', async () => {
  const liveSession = { id: 's-live' }
  const headerCold = { id: 's-cold' }
  let listCalls = 0
  const projectionKeys: (readonly string[] | undefined)[] = []
  const ctx = createFakeCtx({
    services: {
      sessions: { get: (id: string) => (id === 's-live' ? liveSession : undefined) },
      sessionQuery: {
        listSessions: async () => {
          listCalls += 1
          return [{ header: headerCold }]
        },
      },
      sessionProjections: {
        getProjections: (subject: unknown, keys?: readonly string[]) => {
          assert.equal(subject, liveSession)
          projectionKeys.push(keys)
          return {
            values: {
              modelSelection: {
                lastUsed: { provider: 'tokfans', model: 'deepseek-flash', reasoningEffort: 'high' },
                next: { provider: 'tokfans', model: 'deepseek-flash', reasoningEffort: 'high' },
              },
            },
          }
        },
        getProjectionsFromCache: (header: unknown, keys?: readonly string[]) => {
          assert.equal(header, headerCold)
          projectionKeys.push(keys)
          return {
            values: {
              modelSelection: {
                lastUsed: { provider: 'deepseek-official', model: 'deepseek-v4.1-flash-1214' },
                next: { provider: 'deepseek-official', model: 'deepseek-v4.1-flash-1214' },
              },
            },
          }
        },
      },
      llm: {
        listProviders: () => [
          { id: 'tokfans', name: 'tokfans-deepseek' },
          { id: 'deepseek-official', name: 'DeepSeek 官方' },
          { id: '', name: 'bad' },
          null,
        ],
      },
    },
  })
  const tracker = createSessionModelTracker({ ctx })
  const result = await tracker.refresh(['s-live', 's-cold', 's-live', ''])
  assert.deepEqual(result.get('s-live'), {
    provider: 'tokfans', providerName: 'tokfans-deepseek', model: 'deepseek-flash', reasoningEffort: 'high',
  })
  assert.deepEqual(result.get('s-cold'), {
    provider: 'deepseek-official', providerName: 'DeepSeek 官方', model: 'deepseek-v4.1-flash-1214',
  })
  assert.deepEqual(tracker.get('s-live')?.model, 'deepseek-flash')
  assert.deepEqual(tracker.get('s-cold')?.provider, 'deepseek-official')
  assert.equal(listCalls, 1, 'cold headers listed once per refresh batch')
  assert.ok(projectionKeys.every(keys => keys !== undefined && keys.length === 1 && keys[0] === 'modelSelection'))
  tracker.dispose()
})

test('tracker: live session without modelSelection does not fall back to cold cache; missing service / provider name degrades', async () => {
  let listCalls = 0
  const ctx = createFakeCtx({
    services: {
      sessions: { get: () => ({ id: 's-live' }) },
      sessionQuery: {
        listSessions: async () => {
          listCalls += 1
          return [{ header: { id: 's-live' } }]
        },
      },
      sessionProjections: { getProjections: () => ({ values: {} }) },
      llm: { listProviders: () => { throw new Error('llm down') } },
    },
  })
  const tracker = createSessionModelTracker({ ctx })
  assert.deepEqual(await tracker.refresh(['s-live']), new Map())
  assert.equal(listCalls, 0)
  assert.equal(tracker.get('s-live'), undefined)

  // provider id 存在但 llm 不可用 → 仍返回 id 信息，不带 providerName
  const ctx2 = createFakeCtx({
    services: {
      sessions: { get: () => ({ id: 's-live' }) },
      sessionProjections: {
        getProjections: () => ({ values: { modelSelection: { next: { provider: 'p', model: 'm' }, lastUsed: null } } }),
      },
    },
  })
  const tracker2 = createSessionModelTracker({ ctx: ctx2 })
  assert.deepEqual((await tracker2.refresh(['s-live'])).get('s-live'), { provider: 'p', model: 'm' })

  // 无 sessionProjections 服务 → 空结果、不抛
  const bare = createSessionModelTracker({ ctx: createFakeCtx({ services: {} }) })
  assert.equal((await bare.refresh(['x'])).size, 0)
  assert.equal(bare.get('x'), undefined)
})

test('tracker: session/event (model/selection, request/header) refreshes and notifies only on change', async () => {
  let selection: { provider: string; model: string; reasoningEffort?: string } | null = null
  let providerName = 'prov-a'
  const ctx = createFakeCtx({
    services: {
      sessions: { get: () => ({ id: 's1' }) },
      sessionProjections: {
        getProjections: (_subject: unknown, keys?: readonly string[]) => {
          assert.deepEqual(keys, ['modelSelection'])
          return { values: { modelSelection: { lastUsed: selection, next: selection } } }
        },
      },
      llm: { listProviders: () => [{ id: 'p1', name: providerName }] },
    },
  })
  const changed: string[] = []
  const tracker = createSessionModelTracker({ ctx, onModelChange: (sessionId) => { changed.push(sessionId) } })
  tracker.subscribe()
  await tracker.refresh(['s1'])
  assert.equal(tracker.get('s1'), undefined)

  // 无变化事件 → 不回调
  ctx.emit('session/event', { id: 's1' }, { seq: 1, type: 'assistant/message', data: {} })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.deepEqual(changed, [])

  // model/selection 选模型 → 刷新后回调
  selection = { provider: 'p1', model: 'm1', reasoningEffort: 'high' }
  ctx.emit('session/event', { id: 's1' }, { seq: 2, type: 'model/selection', data: selection })
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.deepEqual(changed, ['s1'])
  assert.deepEqual(tracker.get('s1'), { provider: 'p1', providerName: 'prov-a', model: 'm1', reasoningEffort: 'high' })

  // 同值 request/header → 不重复回调
  ctx.emit('session/event', { id: 's1' }, { seq: 3, type: 'request/header', data: {} })
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.deepEqual(changed, ['s1'])

  // effort 变化（同模型）→ 回调并更新
  selection = { provider: 'p1', model: 'm1', reasoningEffort: 'low' }
  ctx.emit('session/event', { id: 's1' }, { seq: 4, type: 'model/selection', data: selection })
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.deepEqual(changed, ['s1', 's1'])
  assert.equal(tracker.get('s1')?.reasoningEffort, 'low')

  // provider 展示名变化（llm 目录晚注册）→ 值变化也回调
  providerName = 'prov-renamed'
  ctx.emit('session/event', { id: 's1' }, { seq: 5, type: 'request/header', data: {} })
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(tracker.get('s1')?.providerName, 'prov-renamed')
  assert.equal(changed.length, 3)

  // dispose 后不再刷新/回调
  tracker.dispose()
  selection = { provider: 'p1', model: 'm2' }
  ctx.emit('session/event', { id: 's1' }, { seq: 6, type: 'model/selection', data: selection })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(tracker.get('s1')?.model, 'm1')
  assert.equal(changed.length, 3)
})
