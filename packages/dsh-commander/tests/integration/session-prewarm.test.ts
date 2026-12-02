import test from 'node:test'
import assert from 'node:assert/strict'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { defaultWorkspaceRecord } from '../../src/host/schema.ts'
import { createSessionPrewarm } from '../../src/host/session/prewarm.ts'
import { collectDispatchContext } from '../../src/host/dispatch/candidates.ts'
import { resetSessionContentMetrics, sessionContentMetrics } from '../../src/host/session/session-content.ts'
import { createFakeCtx, createFakeSessionQuery, createFakeStorageDomain, createFakeWorkspaceRegistry } from '../fakes/fakes.ts'

const ids = {
  'ws-a': ['a1', 'a2', 'a3'],
  'ws-b': ['b1', 'b2', 'b3'],
}

async function setup(options: { persistence?: boolean; delay?: number } = {}) {
  const rows = Object.entries(ids).flatMap(([workspaceId, sessionIds]) => sessionIds.map((id, index) => ({
    id, workspaceId, title: `标题 ${id}`, updatedAt: 100 - index,
  })))
  const base = createFakeSessionQuery(rows, { titles: Object.fromEntries(rows.map((row) => [row.id, row.title])) })
  const counts = { readSession: [] as string[], stat: 0 }
  const query = {
    ...base,
    async readSession(sessionId: string) {
      counts.readSession.push(sessionId)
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
    async stat(_id: string) {
      counts.stat += 1
      return { revision: `rev:${_id}`, sizeBytes: 100 }
    },
  }
  const storage = createFakeStorageDomain()
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  await stores.workspaces.replaceAll(Object.keys(ids).map((id) => ({
    ...defaultWorkspaceRecord({ id, name: id, path: `/tmp/${id}` }), allowed: true,
  })))
  const ctx = createFakeCtx({
    services: {
      workspaceRegistry: createFakeWorkspaceRegistry(Object.keys(ids).map((id) => ({ id, name: id, path: `/tmp/${id}`, sessionIds: ids[id as keyof typeof ids] }))),
      sessionQuery: query,
      ...(persistence !== undefined ? { sessionPersistence: persistence } : {}),
    },
  })
  return { stores, ctx, counts, query }
}

const config = {
  enabled: true,
  prewarmEnabled: true,
  prewarmTopN: 2,
  prewarmConcurrency: 2,
  prewarmBudgetMs: 1_000,
  prewarmDelayMs: 0,
  ttlMs: 60_000,
  maxUses: 100,
}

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
  await new Promise((resolve) => setTimeout(resolve, 40))
  assert.equal(prewarm.metrics().runs, 1)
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
