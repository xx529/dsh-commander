import test from 'node:test'
import assert from 'node:assert/strict'
import { createFakeCtx } from '../fakes/fakes.ts'
import {
  extractUserQuestions,
  readSessionContent,
  readSessionContents,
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
