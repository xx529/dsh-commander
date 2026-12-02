import test from 'node:test'
import assert from 'node:assert/strict'
import { createFakeCtx } from '../fakes/fakes.ts'
import {
  configureSessionContent,
  readSessionContent,
  resetSessionContentMetrics,
  sessionContentMetrics,
} from '../../src/host/session/session-content.ts'
import type { SessionEventLike } from '../../src/host/dsh-types.ts'

const titleEvent = (title: string, time = 1): SessionEventLike => ({ type: 'session/title', time, data: { title } })
const userEvent = (text: string): SessionEventLike => ({ type: 'user/message', time: 1, data: { source: { kind: 'user' }, content: [{ type: 'text', text }] } })

function harness(options: {
  revision?: string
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
      counts.stat += 1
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
  configureSessionContent({ ttlMs: 1_000, maxUses: 100 })
  const { ctx, counts } = harness({ revision: 'r1', size: 10 })
  await readSessionContent(ctx, 's1')
  await new Promise((resolve) => setTimeout(resolve, 1_050))
  const stale = await readSessionContent(ctx, 's1')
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
  configureSessionContent({ ttlMs: 1_000, maxUses: 100 })
  const { ctx } = harness({ revision: 'r1', size: 10, delayMs: 80 })
  await readSessionContent(ctx, 's1')
  await new Promise((resolve) => setTimeout(resolve, 1_050))
  const startedAt = Date.now()
  const stale = await readSessionContent(ctx, 's1')
  const elapsed = Date.now() - startedAt
  assert.equal(stale?.stale, true)
  assert.ok(elapsed < 50, `stale return took ${elapsed}ms`)
  await new Promise((resolve) => setTimeout(resolve, 120))
})

test('failed background refresh keeps the old value and records the failure', async () => {
  resetSessionContentMetrics()
  configureSessionContent({ ttlMs: 1_000, maxUses: 100 })
  const { ctx, counts, change } = harness({ revision: 'r1', size: 10, failOnCall: 2 })
  await readSessionContent(ctx, 's1')
  await new Promise((resolve) => setTimeout(resolve, 1_050))
  change({ revision: 'r2', size: 20 })
  const stale = await readSessionContent(ctx, 's1')
  assert.equal(stale?.stale, true)
  await new Promise((resolve) => setTimeout(resolve, 40))
  assert.ok(counts.readSession >= 2)
  assert.ok(sessionContentMetrics().refreshFailures >= 1)
  // 旧值仍在缓存里；下一次读取会重新尝试并成功
  const again = await readSessionContent(ctx, 's1')
  assert.equal(again?.title, '标题')
})
