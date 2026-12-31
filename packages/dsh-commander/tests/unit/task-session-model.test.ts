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

test('effortLabelFromReasoning: mirrors DSH ModelSelect (efforts[].name / defaultEffort / Default / raw id)', async () => {
  const { effortLabelFromReasoning, reasoningFromModelInfo } = await import('../../src/host/query/session-model.ts')
  const deepseek = reasoningFromModelInfo({
    reasoning: {
      efforts: [
        { id: 'off', name: 'Off' },
        { id: 'low', name: 'Low' },
        { id: 'high', name: 'High' },
        { id: 'max', name: 'Max' },
      ],
      defaultEffort: 'high',
    },
  })
  assert.ok(deepseek)
  assert.equal(effortLabelFromReasoning({ reasoningEffort: 'high' }, deepseek), 'High')
  assert.equal(effortLabelFromReasoning({ reasoningEffort: 'low' }, deepseek), 'Low')
  assert.equal(effortLabelFromReasoning({ reasoningEffort: 'max' }, deepseek), 'Max')
  // 选择未带 effort → DSH effectiveEffort 取 reasoning.defaultEffort 的 name
  assert.equal(effortLabelFromReasoning({}, deepseek), 'High')
  // 未知 id → find(...)?.name ?? effectiveEffort（原样）
  assert.equal(effortLabelFromReasoning({ reasoningEffort: 'ultra' }, deepseek), 'ultra')

  // 有 reasoning 但没有 defaultEffort、也没选 effort → 选择器用 effort.providerDefault = 'Default'
  const noDefault = reasoningFromModelInfo({ reasoning: { efforts: [{ id: 'medium', name: 'Medium' }] } })
  assert.equal(effortLabelFromReasoning({}, noDefault), 'Default')
  assert.equal(effortLabelFromReasoning({ reasoningEffort: 'medium' }, noDefault), 'Medium')

  // 无 reasoning 元数据 / 非法输入 → undefined（Client 兜底）
  assert.equal(reasoningFromModelInfo({}), undefined)
  assert.equal(reasoningFromModelInfo(null), undefined)
  assert.equal(reasoningFromModelInfo({ reasoning: null }), undefined)
  assert.equal(effortLabelFromReasoning({ reasoningEffort: 'high' }, undefined), undefined)
  const partial = reasoningFromModelInfo({
    reasoning: { efforts: [{ id: 'high', name: '' }, { id: 'low', name: 'Low' }, null, 'x'], defaultEffort: '  ' },
  })
  assert.deepEqual([...(partial?.efforts ?? [])], [['low', 'Low']])
  assert.equal(partial?.defaultEffort, undefined)
})

test('tracker: Host resolves reasoningEffortLabel from ctx.llm.resolveModelInfo (catalog name / defaultEffort); cached per route', async () => {
  let selection: { provider: string; model: string; reasoningEffort?: string } = {
    provider: 'tokfans', model: 'deepseek-flash', reasoningEffort: 'high',
  }
  const calls: string[] = []
  const ctx = createFakeCtx({
    services: {
      sessions: { get: () => ({ id: 's1' }) },
      sessionProjections: {
        getProjections: () => ({ values: { modelSelection: { lastUsed: selection, next: selection } } }),
      },
      llm: {
        listProviders: () => [{ id: 'tokfans', name: 'tokfans-deepseek' }],
        resolveModelInfo: async (provider: string, model: string) => {
          calls.push(`${provider}/${model}`)
          return {
            provider, id: model, name: model,
            reasoning: {
              efforts: [
                { id: 'off', name: 'Off' }, { id: 'low', name: 'Low' },
                { id: 'high', name: 'High' }, { id: 'max', name: 'Max' },
              ],
              defaultEffort: 'high',
            },
          }
        },
      },
    },
  })
  const tracker = createSessionModelTracker({ ctx })
  const first = await tracker.refresh(['s1'])
  assert.deepEqual(first.get('s1'), {
    provider: 'tokfans', providerName: 'tokfans-deepseek', model: 'deepseek-flash',
    reasoningEffort: 'high', reasoningEffortLabel: 'High',
  })
  // 缓存：同一 route 再次 refresh 不重复调用 resolveModelInfo
  await tracker.refresh(['s1'])
  assert.equal(calls.length, 1, 'resolveModelInfo cached per provider/model route')

  // 选择未带 reasoningEffort → label = defaultEffort 的 name（'High'），不是 'Default'
  selection = { provider: 'tokfans', model: 'deepseek-flash' }
  const second = await tracker.refresh(['s1'])
  assert.equal(second.get('s1')?.reasoningEffort, undefined)
  assert.equal(second.get('s1')?.reasoningEffortLabel, 'High')

  // 未知 id → 原样 id（同选择器 find(...)?.name ?? effectiveEffort）
  selection = { provider: 'tokfans', model: 'deepseek-flash', reasoningEffort: 'ultra' }
  const third = await tracker.refresh(['s1'])
  assert.equal(third.get('s1')?.reasoningEffortLabel, 'ultra')
})

test('tracker: resolveModelInfo failure/no reasoning metadata → no label field (Client fallback, no fake)', async () => {
  const selection = { provider: 'p', model: 'm', reasoningEffort: 'high' }
  const mk = (resolveModelInfo: (p: string, m: string) => Promise<unknown>) => createSessionModelTracker({
    ctx: createFakeCtx({
      services: {
        sessions: { get: () => ({ id: 's1' }) },
        sessionProjections: { getProjections: () => ({ values: { modelSelection: { lastUsed: selection, next: selection } } }) },
        llm: { listProviders: () => [], resolveModelInfo },
      },
    }),
  })
  const thrower = mk(async () => { throw new Error('adapter down') })
  assert.deepEqual((await thrower.refresh(['s1'])).get('s1'), { provider: 'p', model: 'm', reasoningEffort: 'high' })

  const bare = mk(async () => ({ reasoning: { efforts: [], defaultEffort: 'high' } }))
  // reasoning 存在但 defaultEffort 无对应 name、显式 high 也不在 efforts → 选择器同口径回落 id（'high'）
  assert.equal((await bare.refresh(['s1'])).get('s1')?.reasoningEffortLabel, 'high')

  const noReasoning = mk(async () => ({ id: 'm' }))
  assert.equal((await noReasoning.refresh(['s1'])).get('s1')?.reasoningEffortLabel, undefined)
})
