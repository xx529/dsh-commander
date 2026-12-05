import test from 'node:test'
import assert from 'node:assert/strict'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { defaultWorkspaceRecord } from '../../src/host/schema.ts'
import { createSessionPrewarm } from '../../src/host/session/prewarm.ts'
import { collectDispatchContext } from '../../src/host/dispatch/candidates.ts'
import { resetSessionContentMetrics, sessionContentMetrics } from '../../src/host/session/session-content.ts'
import {
  SESSION_CACHE_PREWARM_BUDGET_MAX_MS,
  SESSION_CACHE_PREWARM_BUDGET_MS,
  resolveSessionCacheConfig,
} from '../../src/host/config.ts'
import { apply } from '../../src/host/index.ts'
import { createFakeCtx, createFakeSessionQuery, createFakeStorageDomain, createFakeWebServer, createFakeWorkspaceRegistry, disposeAll } from '../fakes/fakes.ts'

const ids = {
  'ws-a': ['a1', 'a2', 'a3'],
  'ws-b': ['b1', 'b2', 'b3'],
}
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

async function setup(options: { persistence?: boolean; persistenceOpen?: boolean; delay?: number; failStatIds?: string[]; readDelayMs?: number } = {}) {
  const rows = Object.entries(ids).flatMap(([workspaceId, sessionIds]) => sessionIds.map((id, index) => ({
    id, workspaceId, title: `标题 ${id}`, updatedAt: 100 - index,
  })))
  const base = createFakeSessionQuery(rows, { titles: Object.fromEntries(rows.map((row) => [row.id, row.title])) })
  const counts = { readSession: [] as string[], stat: 0, open: [] as string[], close: 0 }
  const failStatIds = new Set(options.failStatIds ?? [])
  const query = {
    ...base,
    async readSession(sessionId: string) {
      counts.readSession.push(sessionId)
      if (options.readDelayMs !== undefined) await new Promise((resolve) => setTimeout(resolve, options.readDelayMs))
      return {
        session: { id: sessionId, createdAt: 1 },
        events: [
          { type: 'session/title', time: 1, data: { title: `标题 ${sessionId}` } },
          { type: 'user/message', time: 2, data: { source: { kind: 'user' }, content: [{ type: 'text', text: `提问 ${sessionId}` }] } },
        ],
      }
    },
  }
  const persistence = options.persistence === false ? undefined : {
    async stat(id: string) {
      counts.stat += 1
      if (failStatIds.has(id)) throw new Error(`stat unavailable: ${id}`)
      return { revision: `rev:${id}`, sizeBytes: 100 }
    },
    ...(options.persistenceOpen === true ? {
      async open(id: string) {
        counts.open.push(id)
        return {
          header: { createdAt: 1 },
          async read() {
            return {
              events: [
                { type: 'session/title', time: 1, data: { title: `直读 ${id}` } },
                { type: 'user/message', time: 2, data: { source: { kind: 'user' }, content: [{ type: 'text', text: `直读提问 ${id}` }] } },
              ],
            }
          },
          async close() { counts.close += 1 },
        }
      },
    } : {}),
  }
  const storage = createFakeStorageDomain()
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  await stores.workspaces.replaceAll(Object.keys(ids).map((id) => ({
    ...defaultWorkspaceRecord({ id, name: id, path: `/tmp/${id}` }), allowed: true,
  })))
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      workspaceRegistry: createFakeWorkspaceRegistry(Object.keys(ids).map((id) => ({ id, name: id, path: `/tmp/${id}`, sessionIds: ids[id as keyof typeof ids] }))),
      sessionQuery: query,
      ...(persistence !== undefined ? { sessionPersistence: persistence } : {}),
    },
  })
  return { stores, ctx, counts, query, storage }
}

const config = {
  enabled: true,
  prewarmEnabled: true,
  prewarmTopN: 2,
  prewarmScope: 'topN' as const,
  prewarmConcurrency: 2,
  prewarmBudgetMs: 1_000,
  prewarmDelayMs: 0,
  ttlMs: 60_000,
  maxUses: 100,
}

test('prewarm budget defaults to 5 minutes and allows long manual runs', () => {
  assert.equal(SESSION_CACHE_PREWARM_BUDGET_MS, 300_000)
  assert.equal(resolveSessionCacheConfig(undefined).prewarmBudgetMs, 300_000)
  assert.equal(resolveSessionCacheConfig({ prewarmBudgetMs: 300_000 }).prewarmBudgetMs, 300_000)
  assert.equal(resolveSessionCacheConfig({ prewarmBudgetMs: 999_999_999 }).prewarmBudgetMs, SESSION_CACHE_PREWARM_BUDGET_MAX_MS)
})

test('prewarmTopN defaults to 60 and reports the candidate/target gap', async () => {
  resetSessionContentMetrics()
  const { stores, ctx } = await setup()
  const prewarm = createSessionPrewarm({ ctx, stores, config: () => config })
  await prewarm.runNow()
  const metrics = prewarm.metrics()
  assert.equal(metrics.scope, 'topN')
  assert.equal(metrics.candidates, 6)
  assert.equal(metrics.target, 4, '2 workspaces × topN 2 (fixture config)')
  assert.equal(metrics.candidates - metrics.target, 2, 'gap is observable')
  assert.equal(resolveSessionCacheConfig(undefined).prewarmScope, 'all', 'default aligns with candidates')
  assert.equal(resolveSessionCacheConfig(undefined).prewarmTopN, 60)
  assert.equal(resolveSessionCacheConfig(undefined).prewarmEnabled, false, 'startup prewarm is off by default')
  assert.equal(resolveSessionCacheConfig({ prewarmEnabled: true }).prewarmEnabled, true, 'explicit enable still works')
  assert.equal(resolveSessionCacheConfig(undefined).prewarmDelayMs, 180_000, 'starts after the desktop first screen and last-session restore')
  assert.equal(resolveSessionCacheConfig({ prewarmDelayMs: 0 }).prewarmDelayMs, 0, 'explicit override still wins')
  prewarm.dispose()
})

test('prewarmScope=all aligns target with the current candidate set', async () => {
  resetSessionContentMetrics()
  const { stores, ctx, counts } = await setup()
  const allConfig = { ...config, prewarmScope: 'all' as const }
  const prewarm = createSessionPrewarm({ ctx, stores, config: () => allConfig })
  await prewarm.runNow()
  const metrics = prewarm.metrics()
  assert.equal(metrics.scope, 'all')
  assert.equal(metrics.candidates, 6)
  assert.equal(metrics.target, 6, 'all candidates per workspace, no topN truncation')
  assert.equal(metrics.loaded, 6)
  assert.equal(counts.readSession.length, 6)
  prewarm.dispose()
})

test('prewarm reads only top-N per workspace into cache, in background', async () => {
  resetSessionContentMetrics()
  const { stores, ctx, counts } = await setup()
  const prewarm = createSessionPrewarm({ ctx, stores, config: () => config })
  await prewarm.runNow()
  const metrics = prewarm.metrics()
  assert.equal(metrics.runs, 1)
  assert.equal(metrics.successes, 1)
  assert.equal(metrics.sessions, 4, 'topN per workspace')

  assert.equal(metrics.attempted, 4, '2 workspaces × topN 2')
  assert.equal(counts.readSession.length, 4)
  assert.equal(sessionContentMetrics().cacheEntries, 4)
})

test('prewarm marks budget truncation with target/attempted/budgetMs', async () => {
  resetSessionContentMetrics()
  const { stores, ctx } = await setup({ readDelayMs: 600 })
  const slowConfig = { ...config, prewarmTopN: 3, prewarmConcurrency: 2, prewarmBudgetMs: 1_000 }
  const prewarm = createSessionPrewarm({ ctx, stores, config: () => slowConfig })
  await prewarm.runNow()
  const metrics = prewarm.metrics()
  assert.equal(metrics.target, 6, '2 workspaces × topN 3')
  assert.equal(metrics.budgetMs, 1_000)
  assert.equal(metrics.truncated, true)
  assert.ok(metrics.attempted < metrics.target, `attempted=${metrics.attempted} should be below target`)
  assert.equal(metrics.loaded, metrics.attempted)
  prewarm.dispose()
})

test('prewarm skips sessions whose stat fails without reading their logs', async () => {
  resetSessionContentMetrics()
  const { stores, ctx, counts } = await setup({ failStatIds: ['a1', 'b1'] })
  const prewarm = createSessionPrewarm({ ctx, stores, config: () => config })
  await prewarm.runNow()
  const metrics = prewarm.metrics()
  assert.equal(metrics.target, 4)
  assert.equal(metrics.skippedNoStat, 2)
  assert.equal(metrics.attempted, 2)
  assert.equal(counts.readSession.includes('a1'), false)
  assert.equal(counts.readSession.includes('b1'), false)
  assert.equal(sessionContentMetrics().cacheEntries, 2)
  prewarm.dispose()
})

test('manual trigger shares the single-flight lock and grows cache entries', async () => {
  resetSessionContentMetrics()
  const { stores, ctx, counts } = await setup()
  const prewarm = createSessionPrewarm({ ctx, stores, config: () => config })
  const first = prewarm.trigger()
  const second = prewarm.trigger()
  assert.equal(first.status, 'running')
  assert.equal(second.status, 'joined')
  assert.equal(second.runId, first.runId)
  assert.equal(second.joined, true)
  await prewarm.runNow()
  const metrics = prewarm.metrics()
  assert.equal(metrics.runId, first.runId)
  assert.equal(metrics.status, 'success')
  assert.equal(metrics.runs, 1)
  assert.equal(metrics.loaded, 4)
  assert.equal(counts.readSession.length, 4, 'two triggers must not start two flights')
  assert.equal(sessionContentMetrics().cacheEntries, 4)
  prewarm.dispose()
})

test('startup schedule is disabled by default but manual trigger still works', async () => {
  resetSessionContentMetrics()
  const { stores, ctx, counts } = await setup()
  const prewarm = createSessionPrewarm({ ctx, stores, config: () => ({ ...config, prewarmEnabled: false }) })
  prewarm.schedule()
  await sleep(20)
  assert.equal(prewarm.metrics().runs, 0, 'disabled startup must not schedule a run')
  assert.equal(prewarm.metrics().status, 'disabled')
  const result = prewarm.trigger()
  assert.equal(result.status, 'running')
  assert.ok(result.runId.length > 0)
  for (let index = 0; index < 100; index += 1) {
    if (prewarm.metrics().status === 'success') break
    await sleep(5)
  }
  assert.equal(prewarm.metrics().status, 'success')
  assert.equal(prewarm.metrics().runs, 1)
  assert.equal(prewarm.metrics().enabled, false)
  assert.equal(counts.readSession.length, 4)
  prewarm.dispose()
})

test('prewarm is a no-op when sessionPersistence.stat is unavailable', async () => {
  resetSessionContentMetrics()
  const { stores, ctx, counts } = await setup({ persistence: false })
  const prewarm = createSessionPrewarm({ ctx, stores, config: () => config })
  await prewarm.runNow()
  assert.equal(prewarm.metrics().skipped, 1)
  assert.equal(counts.readSession.length, 0)
  assert.equal(sessionContentMetrics().cacheEntries, 0)
})

test('schedule is delayed and does not run inline', async () => {
  resetSessionContentMetrics()
  const { stores, ctx } = await setup()
  const prewarm = createSessionPrewarm({ ctx, stores, config: () => config, delayMs: 10 })
  const startedAt = performance.now()
  prewarm.schedule()
  const scheduleMs = performance.now() - startedAt
  assert.ok(scheduleMs < 50, `schedule blocked ${scheduleMs}ms`)
  assert.equal(prewarm.metrics().runs, 0, 'schedule must not block or run inline')
  assert.equal(prewarm.metrics().delayMs, 10)
  assert.ok(prewarm.metrics().scheduledAt > 0)
  // 全量 node --test 并行时，10ms 定时器触发后的 4 个会话读取可能超过固定 40ms；
  // 等「本次 run 结束」这一可观察事实，而不是把机器负载写进断言。
  const deadline = Date.now() + 2_000
  while (prewarm.metrics().endedAt === 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.equal(prewarm.metrics().runs, 1)
  assert.ok(prewarm.metrics().endedAt >= prewarm.metrics().lastAt, 'endedAt records the end of the run')
  prewarm.dispose()
})

test('runNow is global single-flight', async () => {
  resetSessionContentMetrics()
  const { stores, ctx, counts } = await setup()
  const prewarm = createSessionPrewarm({ ctx, stores, config: () => config })
  await Promise.all([prewarm.runNow(), prewarm.runNow()])
  assert.equal(counts.readSession.length, 4, 'concurrent runNow calls share one flight')
  assert.equal(prewarm.metrics().runs, 1)
  prewarm.dispose()
})

test('POST /commander/cache/prewarm returns runId and joins the same flight; cache grows', async () => {
  resetSessionContentMetrics()
  const { ctx } = await setup()
  const webServer = createFakeWebServer()
  ctx.setService('webServer', webServer)
  await apply(ctx)
  try {
    const first = await webServer.invoke('POST', '/commander/cache/prewarm')
    assert.equal(first.status, 200)
    const firstBody = first.body as { ok: boolean; runId: string; status: string; joined: boolean }
    assert.equal(firstBody.ok, true)
    assert.equal(firstBody.status, 'running')
    assert.ok(firstBody.runId.length > 0)
    const second = await webServer.invoke('POST', '/commander/cache/prewarm', {})
    const secondBody = second.body as { runId: string; status: string; joined: boolean }
    assert.equal(secondBody.status, 'joined')
    assert.equal(secondBody.joined, true)
    assert.equal(secondBody.runId, firstBody.runId)

    let prewarm: { status?: string; target?: number; attempted?: number; loaded?: number; truncated?: boolean; budgetMs?: number } | undefined
    for (let index = 0; index < 100; index += 1) {
      const state = await webServer.invoke('GET', '/commander/state')
      const body = state.body as { metrics?: { sessionCache?: { prewarm?: typeof prewarm } } }
      prewarm = body.metrics?.sessionCache?.prewarm
      if (prewarm?.status === 'success' || prewarm?.status === 'failed' || prewarm?.status === 'skipped') break
      await sleep(10)
    }
    assert.equal(prewarm?.status, 'success')
    assert.equal(prewarm?.target, 6, 'default topN=40 covers all 6 fixture sessions')
    assert.equal(prewarm?.loaded, 6)
    assert.equal(prewarm?.truncated, false)
    assert.equal(prewarm?.budgetMs, 300_000)
    assert.equal(sessionContentMetrics().cacheEntries, 6)
  } finally {
    disposeAll(ctx)
  }
})

test('after prewarm, an attach context reads zero logs for the prewarmed workspaces', async () => {
  resetSessionContentMetrics()
  const { stores, ctx, counts } = await setup()
  const allConfig = { ...config, prewarmTopN: 3 }
  const prewarm = createSessionPrewarm({ ctx, stores, config: () => allConfig })
  await prewarm.runNow()
  const before = counts.readSession.length
  const context = await collectDispatchContext({ ctx, stores, commanderSessionId: '', content: { workspaceId: 'ws-a', topN: 3 } })
  assert.equal(counts.readSession.length, before, 'prewarmed content is served from cache')
  assert.equal(context.sessions.filter((session) => session.workspaceId === 'ws-a').length, 3)
  assert.ok(context.sessions.filter((session) => session.workspaceId === 'ws-a').every((session) => (session.userQuestions?.length ?? 0) === 1))
  prewarm.dispose()
})

test('attach context yields background refreshes while it builds', async () => {
  resetSessionContentMetrics()
  const { stores, ctx } = await setup({ readDelayMs: 20 })
  const yieldConfig = { ...config, prewarmTopN: 3 }
  const prewarm = createSessionPrewarm({ ctx, stores, config: () => yieldConfig })
  await prewarm.runNow()
  // collectDispatchContext 会按 store 配置重设 policy（默认 TTL 30min）；用 Date.now 偏移模拟 31min 静置。
  const realNow = Date.now
  let context
  try {
    Date.now = () => realNow() + 31 * 60_000
    context = await collectDispatchContext({ ctx, stores, commanderSessionId: '', content: { workspaceId: 'ws-a', topN: 3 } })
  } finally {
    Date.now = realNow
  }
  const metrics = sessionContentMetrics()
  assert.equal(context.sessions.filter((session) => session.workspaceId === 'ws-a').length, 3)
  assert.ok(metrics.staleHits >= 1, 'attach hit stale entries')
  assert.ok(metrics.refreshSkippedDuringDispatch >= 1, 'stale refresh was not started during dispatch')
  assert.ok(metrics.refreshDeferred >= 1, 'refresh jobs were deferred')
  await sleep(80)
  assert.ok(sessionContentMetrics().refreshes >= 1, 'deferred refresh resumes after attach')
  prewarm.dispose()
})

test('prewarm 逐会话走持久化直读，不再触发全库 listing 的 readSession', async () => {
  resetSessionContentMetrics()
  const { stores, ctx, counts } = await setup({ persistenceOpen: true })
  const prewarm = createSessionPrewarm({ ctx, stores, config: () => config })
  await prewarm.runNow()
  const metrics = prewarm.metrics()
  assert.equal(metrics.status, 'success')
  assert.equal(metrics.loaded, 4, 'topN 2 × 2 workspaces')
  assert.deepEqual(counts.readSession, [], '直读成功时不应再调用 readSession')
  assert.equal(counts.open.length, 4)
  assert.equal(counts.close, 4)
  prewarm.dispose()
})
