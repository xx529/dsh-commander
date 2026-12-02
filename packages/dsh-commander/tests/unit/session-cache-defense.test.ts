import test from 'node:test'
import assert from 'node:assert/strict'
import { createFakeCtx } from '../fakes/fakes.ts'
import {
  beginForegroundRead,
  configureSessionContent,
  foregroundReadActive,
  readSessionContent,
  resetSessionContentMetrics,
  sessionContentMetrics,
} from '../../src/host/session/session-content.ts'
import type { SessionEventLike } from '../../src/host/dsh-types.ts'
import {
  SESSION_CACHE_MAX_USES,
  SESSION_CACHE_PREWARM_TOP_N,
  SESSION_CACHE_TTL_MAX_MS,
  SESSION_CACHE_TTL_MS,
  SESSION_CACHE_TTL_MIN_MS,
  resolveSessionCacheConfig,
} from '../../src/host/config.ts'

const titleEvent = (title: string, time = 1): SessionEventLike => ({ type: 'session/title', time, data: { title } })
const userEvent = (text: string): SessionEventLike => ({ type: 'user/message', time: 1, data: { source: { kind: 'user' }, content: [{ type: 'text', text }] } })

/**
 * TTL 最小合法值是 1 分钟，测试不能真等 60s；用 Date.now 偏移模拟静置时间。
 * 读取和后台刷新的 cachedAt 都走 Date.now，偏移对两者一致。
 */
async function withClockOffset<T>(offsetMs: number, fn: () => Promise<T>): Promise<T> {
  const realNow = Date.now
  Date.now = () => realNow() + offsetMs
  try {
    return await fn()
  } finally {
    Date.now = realNow
  }
}

function harness(options: {
  revision?: string
  /** 按 stat 调用次序返回的 revision（用于制造「stale 命中后 revision 变了」的刷新窗口）。 */
  statSequence?: string[]
  size?: number
  events?: SessionEventLike[]
  delayMs?: number
  fail?: boolean
  failOnCall?: number
} = {}) {
  const counts = { readSession: 0, stat: 0 }
  let revision = options.revision ?? 'dev:1:10:100:100'
  let size = options.size ?? 10
  const query = {
    async readSession() {
      counts.readSession += 1
      if (options.delayMs !== undefined) await new Promise((resolve) => setTimeout(resolve, options.delayMs))
      if (options.fail === true || (options.failOnCall !== undefined && counts.readSession === options.failOnCall)) throw new Error('read failed')
      return { session: { createdAt: 1 }, events: options.events ?? [titleEvent('标题'), userEvent('提问')] }
    },
  }
  const persistence = {
    async stat() {
      const next = options.statSequence?.[counts.stat]
      counts.stat += 1
      if (next !== undefined) return { revision: next, sizeBytes: size }
      return { revision, sizeBytes: size }
    },
  }
  const ctx = createFakeCtx({ services: { sessionQuery: query, sessionPersistence: persistence } })
  return {
    ctx,
    counts,
    change(next: { revision?: string; size?: number }) {
      if (next.revision !== undefined) revision = next.revision
      if (next.size !== undefined) size = next.size
    },
  }
}

test('memory: pending revision is rejected from cache', async () => {
  resetSessionContentMetrics()
  configureSessionContent({ ttlMs: 60_000, maxUses: 100 })
  const { ctx, counts } = harness({ revision: 'memory:jsonl:7' })
  await readSessionContent(ctx, 's1')
  await readSessionContent(ctx, 's1')
  assert.equal(counts.readSession, 2, 'memory revision must not be reused')
  assert.ok(sessionContentMetrics().memoryRejected >= 2)
  assert.equal(sessionContentMetrics().cacheEntries, 0)
})

test('sizeBytes mismatch invalidates a same-revision cache entry', async () => {
  resetSessionContentMetrics()
  configureSessionContent({ ttlMs: 60_000, maxUses: 100 })
  const { ctx, counts, change } = harness({ revision: 'r1', size: 10 })
  await readSessionContent(ctx, 's1')
  change({ size: 20 })
  const second = await readSessionContent(ctx, 's1')
  assert.equal(counts.readSession, 2, 'size change must force a read')
  assert.equal(second?.stale, undefined)
  assert.equal(sessionContentMetrics().sizeMisses, 1)
})

test('TTL expiry returns stale immediately and refreshes in background without re-reading unchanged revision', async () => {
  resetSessionContentMetrics()
  configureSessionContent({ ttlMs: 60_000, maxUses: 100 })
  const { ctx, counts } = harness({ revision: 'r1', size: 10 })
  await readSessionContent(ctx, 's1')
  const stale = await withClockOffset(61_000, () => readSessionContent(ctx, 's1'))
  assert.equal(stale?.stale, true, 'stale value is returned, not blocked')
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(counts.readSession, 1, 'unchanged revision refresh resets TTL without reread')
  assert.ok(sessionContentMetrics().staleHits >= 1)
  assert.ok(sessionContentMetrics().refreshes >= 1)
})

test('maxUses expires a fresh entry and triggers background refresh', async () => {
  resetSessionContentMetrics()
  configureSessionContent({ ttlMs: 60_000, maxUses: 1 })
  const { ctx, counts } = harness({ revision: 'r1', size: 10 })
  await readSessionContent(ctx, 's1')
  const second = await readSessionContent(ctx, 's1')
  assert.equal(second?.stale, true)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(counts.readSession, 1, 'unchanged refresh does not reread')
  assert.ok(sessionContentMetrics().staleHits >= 1)
})

test('slow background refresh does not block the stale request', async () => {
  resetSessionContentMetrics()
  configureSessionContent({ ttlMs: 60_000, maxUses: 100 })
  const { ctx } = harness({ revision: 'r1', size: 10, delayMs: 80 })
  await readSessionContent(ctx, 's1')
  const startedAt = Date.now()
  const stale = await withClockOffset(61_000, () => readSessionContent(ctx, 's1'))
  const elapsed = Date.now() - startedAt
  assert.equal(stale?.stale, true)
  assert.ok(elapsed < 50, `stale return took ${elapsed}ms`)
  await new Promise((resolve) => setTimeout(resolve, 120))
})

test('failed background refresh keeps the old value and records the failure', async () => {
  resetSessionContentMetrics()
  configureSessionContent({ ttlMs: 60_000, maxUses: 100 })
  const { ctx, counts, change } = harness({ revision: 'r1', size: 10, failOnCall: 2 })
  await readSessionContent(ctx, 's1')
  change({ revision: 'r2', size: 20 })
  const stale = await withClockOffset(61_000, () => readSessionContent(ctx, 's1'))
  assert.equal(stale?.stale, true)
  await new Promise((resolve) => setTimeout(resolve, 40))
  assert.ok(counts.readSession >= 2)
  assert.ok(sessionContentMetrics().refreshFailures >= 1)
  // 旧值仍在缓存里；下一次读取会重新尝试并成功
  const again = await readSessionContent(ctx, 's1')
  assert.equal(again?.title, '标题')
})

test('dispatch foreground read defers stale refreshes until it finishes', async () => {
  resetSessionContentMetrics()
  configureSessionContent({ ttlMs: 60_000, maxUses: 100 })
  const { ctx, counts } = harness({ revision: 'r1', size: 10, delayMs: 30 })
  await readSessionContent(ctx, 's1')
  const release = beginForegroundRead()
  assert.equal(foregroundReadActive(), true)
  const stale = await withClockOffset(61_000, () => readSessionContent(ctx, 's1'))
  assert.equal(stale?.stale, true)
  const during = sessionContentMetrics()
  assert.ok(during.refreshQueued >= 1)
  assert.ok(during.refreshSkippedDuringDispatch >= 1, 'stale hit during dispatch is counted')
  assert.ok(during.refreshDeferred >= 1, 'queued job is marked deferred')
  assert.equal(during.refreshActive, 0, 'no refresh starts while foreground read is active')
  assert.equal(counts.readSession, 1, 'no background reread during the foreground read')
  release()
  assert.equal(foregroundReadActive(), false)
  await new Promise((resolve) => setTimeout(resolve, 80))
  assert.ok(sessionContentMetrics().refreshes >= 1, 'refresh resumes after foreground read')
})

test('a refresh already in flight is interrupted when a dispatch foreground read starts', async () => {
  resetSessionContentMetrics()
  configureSessionContent({ ttlMs: 60_000, maxUses: 100 })
  const { ctx, counts } = harness({
    revision: 'r1',
    statSequence: ['r1', 'r1', 'r1', 'r1', 'r2', 'r2', 'r2'],
    size: 10,
    delayMs: 80,
  })
  await readSessionContent(ctx, 's1')
  // stale 命中：刷新任务启动后 stat 看到 r2，进入 80ms 的日志读取窗口。
  await withClockOffset(61_000, () => readSessionContent(ctx, 's1'))
  await new Promise((resolve) => setTimeout(resolve, 10))
  const release = beginForegroundRead()
  await new Promise((resolve) => setTimeout(resolve, 120))
  const metrics = sessionContentMetrics()
  assert.ok(metrics.refreshesInterrupted >= 1, 'in-flight refresh aborted at the next IO boundary')
  assert.equal(metrics.refreshes, 0, 'interrupted refresh did not commit a new entry')
  assert.equal(counts.readSession, 2, 'refresh had already started one reread')
  release()
})

test('session cache defaults and TTL range are 30min / 1min..2h with maxUses 40 and prewarmTopN 60', () => {
  const defaults = resolveSessionCacheConfig(undefined)
  assert.equal(SESSION_CACHE_TTL_MS, 30 * 60_000)
  assert.equal(defaults.ttlMs, 30 * 60_000)
  assert.equal(defaults.maxUses, 40)
  assert.equal(SESSION_CACHE_MAX_USES, 40)
  assert.equal(defaults.prewarmTopN, 60)
  assert.equal(SESSION_CACHE_PREWARM_TOP_N, 60)
  assert.equal(defaults.maxEntries, 1_024)
  assert.equal(defaults.prewarmScope, 'all')
  // 1min..2h：越界静默夹紧（旧配置无需迁移）
  assert.equal(resolveSessionCacheConfig({ ttlMs: 1_000 }).ttlMs, SESSION_CACHE_TTL_MIN_MS)
  assert.equal(resolveSessionCacheConfig({ ttlMs: 24 * 60 * 60_000 }).ttlMs, SESSION_CACHE_TTL_MAX_MS)
  assert.equal(resolveSessionCacheConfig({ ttlMs: 30 * 60_000 }).ttlMs, 30 * 60_000)
  assert.equal(resolveSessionCacheConfig({ prewarmScope: 'topN' }).prewarmScope, 'topN')
  assert.equal(resolveSessionCacheConfig({ prewarmScope: 'bogus' as never }).prewarmScope, 'all')
})
