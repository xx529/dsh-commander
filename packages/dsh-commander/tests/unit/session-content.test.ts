import test from 'node:test'
import assert from 'node:assert/strict'
import { createFakeCtx } from '../fakes/fakes.ts'
import {
  extractUserQuestions,
  readSessionContent,
  readSessionContents,
  readSessionContentsDetailed,
  readSessionTitlesCached,
  resetSessionContentMetrics,
  sessionContentMetrics,
  titleOfEvents,
} from '../../src/host/session/session-content.ts'
import type { SessionEventLike } from '../../src/host/dsh-types.ts'

const titleEvent = (title: string, time: number): SessionEventLike => ({ type: 'session/title', time, data: { title } })
const userEvent = (text: string, kind = 'user'): SessionEventLike => ({
  type: 'user/message',
  time: 1,
  data: { source: { kind }, content: [{ type: 'text', text }] },
})

function harness(eventsById: Record<string, SessionEventLike[]>, revisions: Record<string, string> = {}) {
  const counts = { readSession: 0, titleBatches: 0, titleCalls: [] as string[][] }
  const query = {
    async readSession(sessionId: string) {
      counts.readSession += 1
      return { session: { id: sessionId, createdAt: 1 }, events: eventsById[sessionId] ?? [] }
    },
    async readTitleSnapshots(ids: readonly string[]) {
      counts.titleBatches += 1
      counts.titleCalls.push([...ids])
      return ids.map((id) => {
        const title = titleOfEvents(eventsById[id] ?? [])
        return {
          sessionId: id,
          status: 'fulfilled',
          value: {
            session: { id, createdAt: 1 },
            ...(title.title !== '' ? { title: { title: title.title, updatedAt: title.updatedAt } } : {}),
          },
        }
      })
    },
  }
  const persistence = {
    async stat(sessionId: string) {
      const revision = revisions[sessionId] ?? 'r1'
      return { revision }
    },
  }
  const ctx = createFakeCtx({ services: { sessionQuery: query, sessionPersistence: persistence } })
  return { ctx, counts }
}

test('merged read produces the same title and questions as the host title snapshot', async () => {
  resetSessionContentMetrics()
  const events = [
    titleEvent('旧标题', 10),
    userEvent('第一条真提问'),
    userEvent('注入提醒', 'system'),
    { type: 'assistant/message', time: 20, data: { content: [] } },
    userEvent('最后一条真提问'),
    titleEvent('新标题', 30),
  ]
  const { ctx, counts } = harness({ s1: events })
  const content = await readSessionContent(ctx, 's1')
  assert.ok(content)
  assert.equal(content?.title, '新标题')
  assert.equal(content?.titleUpdatedAt, 30)
  assert.deepEqual(content?.questions, ['第一条真提问', '最后一条真提问'])
  assert.equal(counts.readSession, 1)
  const title = titleOfEvents(events)
  assert.equal(title.title, content?.title)
  assert.deepEqual(extractUserQuestions(events), content?.questions)
})

test('content cache hits by revision and misses after revision changes', async () => {
  resetSessionContentMetrics()
  const { ctx, counts } = harness({ s1: [titleEvent('标题', 1), userEvent('提问')] }, { s1: 'rev-1' })
  await readSessionContent(ctx, 's1')
  await readSessionContent(ctx, 's1')
  assert.equal(counts.readSession, 1, 'second read hits the cache')
  assert.equal(sessionContentMetrics().contentHits, 1)
  // revision 变化后必须重读，不能返回旧内容
  const changed = harness({ s1: [titleEvent('新标题', 2), userEvent('新提问')] }, { s1: 'rev-2' })
  resetSessionContentMetrics()
  const first = await readSessionContent(ctx, 's1')
  assert.equal(first?.title, '标题')
  const second = await readSessionContent(changed.ctx, 's1')
  assert.equal(second?.title, '新标题')
  assert.deepEqual(second?.questions, ['新提问'])
})

test('title cache batches misses once and hits by revision', async () => {
  resetSessionContentMetrics()
  const { ctx, counts } = harness({
    s1: [titleEvent('A', 1)],
    s2: [titleEvent('B', 2)],
  }, { s1: 'r1', s2: 'r2' })
  const first = await readSessionTitlesCached(ctx, ['s1', 's2'])
  const second = await readSessionTitlesCached(ctx, ['s1', 's2'])
  assert.deepEqual([...first.keys()].sort(), ['s1', 's2'])
  assert.equal(second.get('s1')?.title, 'A')
  assert.equal(counts.titleBatches, 1, 'second call is fully served by cache')
  assert.equal(sessionContentMetrics().titleHits, 2)
})

test('title cacheOnly 不冷读日志（快照首屏保护）', async () => {
  resetSessionContentMetrics()
  const { ctx, counts } = harness({ s1: [titleEvent('A', 1)], s2: [titleEvent('B', 2)] })
  const titles = await readSessionTitlesCached(ctx, ['s1', 's2'], { cacheOnly: true })
  assert.equal(titles.size, 0)
  assert.equal(counts.titleBatches, 0, 'cacheOnly must not start a cold batch')
  assert.equal(sessionContentMetrics().titleReads, 0)
})

test('title coldLimit 限制单次冷读数量', async () => {
  resetSessionContentMetrics()
  const { ctx, counts } = harness({
    s1: [titleEvent('A', 1)],
    s2: [titleEvent('B', 2)],
    s3: [titleEvent('C', 3)],
  })
  const titles = await readSessionTitlesCached(ctx, ['s1', 's2', 's3'], { coldLimit: 2 })
  assert.equal(titles.size, 2)
  assert.equal(counts.titleBatches, 1)
  assert.equal(counts.titleCalls[0]?.length, 2)
  assert.equal(sessionContentMetrics().titleReads, 2)
})

test('readSessionContents respects the time budget with bounded concurrency', async () => {
  resetSessionContentMetrics()
  const { ctx, counts } = harness({
    a: [titleEvent('A', 1)],
    b: [titleEvent('B', 1)],
    c: [titleEvent('C', 1)],
  })
  // 让每次 readSession 至少 20ms，预算 5ms + 并发 1 = 最多启动 1 个
  const slowCtx = createFakeCtx({
    services: {
      sessionQuery: {
        async readSession(sessionId: string) {
          counts.readSession += 1
          await new Promise((resolve) => setTimeout(resolve, 20))
          return { session: { id: sessionId, createdAt: 1 }, events: [titleEvent(sessionId, 1)] }
        },
      },
      sessionPersistence: { async stat() { return { revision: 'r1' } } },
    },
  })
  const result = await readSessionContents(slowCtx, ['a', 'b', 'c'], { budgetMs: 5, concurrency: 1 })
  assert.ok(result.size <= 1, 'budget stops launching new sessions')
  assert.equal(counts.readSession, 1)
})

test('prewarm 读取优先走持久化 handle，跳过 readSession 的全库 listing', async () => {
  resetSessionContentMetrics()
  const counts = { readSession: 0, open: 0, read: 0, close: 0 }
  const events = [titleEvent('直读标题', 9), userEvent('直读提问')]
  const persistence = {
    async stat() { return { revision: 'r-direct', sizeBytes: 10 } },
    async open() {
      counts.open += 1
      return {
        header: { createdAt: 5 },
        async read() {
          counts.read += 1
          return { events }
        },
        async close() { counts.close += 1 },
      }
    },
  }
  const query = {
    async readSession() {
      counts.readSession += 1
      return { session: { createdAt: 1 }, events: [] }
    },
  }
  const ctx = createFakeCtx({ services: { sessionQuery: query, sessionPersistence: persistence } })
  const content = await readSessionContent(ctx, 's1', { preferPersistenceHandle: true })
  assert.equal(content?.title, '直读标题')
  assert.deepEqual(content?.questions, ['直读提问'])
  assert.equal(content?.createdAt, 5)
  assert.deepEqual(counts, { readSession: 0, open: 1, read: 1, close: 1 })
  assert.equal(sessionContentMetrics().handleReads, 1)
  assert.equal(sessionContentMetrics().handleFallbacks, 0)
})

test('readSessionContentsDetailed 把 preferPersistenceHandle 透传到单会话读取', async () => {
  resetSessionContentMetrics()
  let readSessionCalls = 0
  const ctx = createFakeCtx({
    services: {
      sessionQuery: {
        async readSession() {
          readSessionCalls += 1
          return { session: { createdAt: 1 }, events: [] }
        },
      },
      sessionPersistence: {
        async stat() { return { revision: 'r-batch' } },
        async open() {
          return {
            header: { createdAt: 2 },
            async read() { return { events: [titleEvent('批量直读', 2)] } },
            async close() {},
          }
        },
      },
    },
  })
  const contents = await readSessionContentsDetailed(ctx, ['s1'], { preferPersistenceHandle: true })
  assert.equal(contents.loaded, 1)
  assert.equal(contents.contents.get('s1')?.title, '批量直读')
  assert.equal(readSessionCalls, 0)
})

test('持久化 handle 不可用时回退 readSession（语义不变）', async () => {
  resetSessionContentMetrics()
  const counts = { readSession: 0, open: 0 }
  const persistence = {
    async stat() { return { revision: 'r-fallback' } },
    async open() {
      counts.open += 1
      throw new Error('persistence unavailable')
    },
  }
  const query = {
    async readSession() {
      counts.readSession += 1
      return { session: { createdAt: 1 }, events: [titleEvent('回退标题', 1)] }
    },
  }
  const ctx = createFakeCtx({ services: { sessionQuery: query, sessionPersistence: persistence } })
  const content = await readSessionContent(ctx, 's1', { preferPersistenceHandle: true })
  assert.equal(content?.title, '回退标题')
  assert.deepEqual(counts, { readSession: 1, open: 1 })
  assert.equal(sessionContentMetrics().handleReads, 0)
  assert.ok(sessionContentMetrics().handleFallbacks >= 1)
  assert.match(sessionContentMetrics().lastHandleError ?? '', /open failed/)
})

test('live 会话不直读持久化，仍走 readSession 的内存快照', async () => {
  resetSessionContentMetrics()
  const counts = { readSession: 0, open: 0 }
  const persistence = {
    async stat() { return { revision: 'r-live' } },
    async open() {
      counts.open += 1
      return { header: { createdAt: 1 }, async read() { return { events: [] } }, async close() {} }
    },
  }
  const query = {
    async readSession() {
      counts.readSession += 1
      return { session: { createdAt: 1 }, events: [titleEvent('live 标题', 1)] }
    },
  }
  const ctx = createFakeCtx({
    services: {
      sessionQuery: query,
      sessionPersistence: persistence,
      sessions: { get: () => ({ id: 's1' }) },
    },
  })
  const content = await readSessionContent(ctx, 's1', { preferPersistenceHandle: true })
  assert.equal(content?.title, 'live 标题')
  assert.deepEqual(counts, { readSession: 1, open: 0 })
})

test('P0-2 普通内容读取默认走持久化直读句柄，不再逐会话 list 全库（不传 preferPersistenceHandle）', async () => {
  resetSessionContentMetrics()
  const counts = { readSession: [] as string[], open: [] as string[], read: 0, close: 0 }
  const persistence = {
    async stat(id: string) { return { revision: `rev:${id}`, sizeBytes: 10 } },
    async open(id: string) {
      counts.open.push(id)
      return {
        header: { createdAt: 5 },
        async read() {
          counts.read += 1
          return { events: [titleEvent(`直读标题-${id}`, 9), userEvent(`直读提问-${id}`)] }
        },
        async close() { counts.close += 1 },
      }
    },
  }
  const query = {
    async readSession(sessionId: string) {
      counts.readSession.push(sessionId)
      return { session: { createdAt: 1 }, events: [] }
    },
  }
  const ctx = createFakeCtx({ services: { sessionQuery: query, sessionPersistence: persistence } })
  const result = await readSessionContentsDetailed(ctx, ['s1', 's2'])
  assert.equal(result.loaded, 2)
  assert.deepEqual(counts.readSession, [], '默认不得调用会先 list() 全库的 readSession')
  assert.deepEqual(counts.open.sort(), ['s1', 's2'])
  assert.equal(counts.read, 2)
  assert.equal(counts.close, 2)
  assert.equal(result.contents.get('s1')?.title, '直读标题-s1')
  assert.deepEqual(result.contents.get('s1')?.questions, ['直读提问-s1'])
})

test('P0-2 默认句柄打开失败时回退 readSession（语义不变）', async () => {
  resetSessionContentMetrics()
  const counts = { readSession: 0, open: 0 }
  const persistence = {
    async stat() { return { revision: 'r-fallback-default' } },
    async open() {
      counts.open += 1
      throw new Error('persistence unavailable')
    },
  }
  const query = {
    async readSession() {
      counts.readSession += 1
      return { session: { createdAt: 1 }, events: [titleEvent('回退标题', 1)] }
    },
  }
  const ctx = createFakeCtx({ services: { sessionQuery: query, sessionPersistence: persistence } })
  const content = await readSessionContent(ctx, 's1')
  assert.equal(content?.title, '回退标题')
  assert.deepEqual(counts, { readSession: 1, open: 1 })
  assert.match(sessionContentMetrics().lastHandleError ?? '', /open failed/)
})

test('P0-2 默认路径对 live 会话仍不直读持久化', async () => {
  resetSessionContentMetrics()
  const counts = { readSession: 0, open: 0 }
  const persistence = {
    async stat() { return { revision: 'r-live-default' } },
    async open() {
      counts.open += 1
      return { header: { createdAt: 1 }, async read() { return { events: [] } }, async close() {} }
    },
  }
  const query = {
    async readSession() {
      counts.readSession += 1
      return { session: { createdAt: 1 }, events: [titleEvent('live 默认标题', 1)] }
    },
  }
  const ctx = createFakeCtx({
    services: {
      sessionQuery: query,
      sessionPersistence: persistence,
      sessions: { get: () => ({ id: 's1' }) },
    },
  })
  const content = await readSessionContent(ctx, 's1')
  assert.equal(content?.title, 'live 默认标题')
  assert.deepEqual(counts, { readSession: 1, open: 0 })
})
