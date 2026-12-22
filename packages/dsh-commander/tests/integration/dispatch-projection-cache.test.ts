// P0-1：dispatch/attach 标题与最近活动时间优先走 listSessions header + projection cache，
// 只对缓存缺失/旧格式/空标题回退 readTitleSnapshots；P0-2：内容读取默认走持久化句柄直读。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { defaultWorkspaceRecord } from '../../src/host/schema.ts'
import { collectDispatchContext } from '../../src/host/dispatch/candidates.ts'
import { createFakeCtx, createFakeStorageDomain, createFakeWorkspaceRegistry } from '../fakes/fakes.ts'
import { resetSessionContentMetrics } from '../../src/host/session/session-content.ts'

const titleEvent = (title: string, time: number) => ({ type: 'session/title', time, data: { title } })
const userEvent = (text: string) => ({
  type: 'user/message',
  time: 1,
  data: { source: { kind: 'user' }, content: [{ type: 'text', text }] },
})

async function makeStores() {
  const storage = createFakeStorageDomain()
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  await stores.workspaces.replaceAll([
    { ...defaultWorkspaceRecord({ id: 'ws-a', name: 'A', path: '/tmp/a' }), allowed: true },
  ])
  return stores
}

interface CacheEntry {
  title?: string
  lastPromptAt?: number
  missing?: boolean
}

function makeQuery(records: Array<Record<string, unknown>>, counts: { list: number; titleCalls: string[][]; readSession: string[] }) {
  return {
    async listSessions() {
      counts.list += 1
      return records.map((record) => ({ ...record }))
    },
    async readTitleSnapshots(ids: readonly string[]) {
      counts.titleCalls.push([...ids])
      return ids.map((id) => ({
        sessionId: id,
        status: 'fulfilled',
        value: {
          session: { id, cwd: '/tmp/a', createdAt: 1 },
          title: { title: `冷读-${id}`, source: 'user', eventSeq: 1, updatedAt: 500 },
        },
      }))
    },
    async readSession(sessionId: string) {
      counts.readSession.push(sessionId)
      return { session: { id: sessionId, createdAt: 1 }, events: [] }
    },
  }
}

function makeProjections(
  entries: Record<string, CacheEntry>,
  calls: Array<{ id: string; keys: readonly string[] }>,
) {
  return {
    getProjectionsFromCache(header: unknown, keys?: readonly string[], options?: unknown) {
      const id = (header as { id?: string }).id ?? ''
      calls.push({ id, keys: [...(keys ?? [])] })
      void options
      const entry = entries[id]
      if (entry === undefined || entry.missing === true) return undefined
      const values: Record<string, unknown> = {}
      if (entry.title !== undefined) values.title = entry.title
      if (entry.lastPromptAt !== undefined) {
        values.sessionListMetadata = { blank: false, lastPromptAt: entry.lastPromptAt }
      }
      return { asOfSeq: 1, values, meta: {} }
    },
  }
}

function makePersistence(counts: { open: string[]; readSession: string[] }, failOpen = false) {
  return {
    async stat(sessionId: string) {
      return { revision: `rev-${sessionId}`, sizeBytes: 100 }
    },
    async open(sessionId: string) {
      counts.open.push(sessionId)
      if (failOpen) throw new Error('open unavailable')
      return {
        header: { createdAt: 7 },
        async read() {
          return { events: [titleEvent(`直读-${sessionId}`, 9), userEvent(`提问-${sessionId}`)] }
        },
        async close() {},
      }
    },
  }
}

test('P0-1/P0-2 attach：缓存标题/lastPromptAt 零冷读，只对缺失/旧格式/空标题回退，内容读走直读句柄', async () => {
  resetSessionContentMetrics()
  const ids = Array.from({ length: 10 }, (_, index) => `s-${index}`)
  // createdAt 降序：top-N=2 命中 s-0 / s-1。
  const records = ids.map((id, index) => ({
    header: { id, cwd: '/tmp/a', createdAt: 1_000 - index * 10 },
    live: false,
    persisted: true,
  }))
  const cache: Record<string, CacheEntry> = {}
  for (let index = 0; index <= 6; index += 1) {
    cache[`s-${index}`] = {
      title: `缓存-s-${index}`,
      lastPromptAt: index === 3 ? 100_000 : 200 + index,
    }
  }
  cache['s-7'] = { lastPromptAt: 5_000 } // 有 metadata、无 title → 标题回退
  cache['s-8'] = { missing: true } // 旧格式/缓存缺失 → 标题回退
  cache['s-9'] = { title: '缓存-s-9' } // 有 title、无 metadata → 不冷读，按 createdAt 排

  const counts = { list: 0, titleCalls: [] as string[][], readSession: [] as string[], open: [] as string[] }
  const projectionCalls: Array<{ id: string; keys: readonly string[] }> = []
  const ctx = createFakeCtx({
    services: {
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-a', name: 'A', path: '/tmp/a', sessionIds: ids }]),
      sessionQuery: makeQuery(records, counts),
      sessionProjections: makeProjections(cache, projectionCalls),
      sessionPersistence: makePersistence(counts),
    },
  })
  const stores = await makeStores()
  const context = await collectDispatchContext({
    ctx,
    stores,
    commanderSessionId: '',
    content: { workspaceId: 'ws-a', topN: 2 },
  })

  assert.equal(counts.list, 1, '只 listSessions 一次拿到 headers')
  assert.equal(projectionCalls.length, 10, '每个候选 header 都查 projection cache')
  assert.ok(projectionCalls.every((call) => call.keys.join(',') === 'title,sessionListMetadata'))
  assert.equal(counts.readSession.length, 0, 'attach 内容读不再走 readSession（每次 list 全库）')
  assert.deepEqual(counts.open.sort(), ['s-0', 's-1'], 'top-N 内容读走 persistence 直读句柄')
  assert.deepEqual(
    counts.titleCalls.flat().sort(),
    ['s-7', 's-8'],
    '只对空标题/缺失/旧格式回退 readTitleSnapshots',
  )

  const byId = new Map(context.sessions.map((session) => [session.id, session]))
  assert.equal(byId.get('s-0')?.title, '直读-s-0', '内容读标题优先')
  assert.deepEqual(byId.get('s-0')?.userQuestions, ['提问-s-0'])
  assert.equal(byId.get('s-2')?.title, '缓存-s-2')
  assert.equal(byId.get('s-7')?.title, '冷读-s-7')
  assert.equal(byId.get('s-8')?.title, '冷读-s-8')
  assert.equal(byId.get('s-9')?.title, '缓存-s-9')

  // lastPromptAt 调整后的排序：s-3 的 lastPromptAt 最大 → 第一；其次 s-7（metadata 5000 + 回退标题）。
  assert.equal(context.sessions[0]?.id, 's-3')
  assert.equal(context.sessions[0]?.lastActiveAt, 100_000)
  assert.equal(context.sessions[1]?.id, 's-7')
  assert.equal(context.sessions[1]?.lastActiveAt, 5_000)
  // 无 metadata 的缓存标题会话保持 max(createdAt, titleUpdatedAt)=createdAt。
  assert.equal(byId.get('s-9')?.lastActiveAt, 910)
  // 旧格式回退会话保持 max(createdAt, readTitleSnapshots.updatedAt)。
  assert.equal(byId.get('s-8')?.lastActiveAt, Math.max(920, 500))
})

test('P0-1 默认分支（无 content）：readSessionsByIds 用 listSessions header + projection cache，只回退缺失 id', async () => {
  const ids = ['d-1', 'd-2', 'd-3', 'd-4']
  const records = [
    { header: { id: 'd-1', cwd: '/tmp/a', createdAt: 10 }, live: false, persisted: true },
    { header: { id: 'd-2', cwd: '/tmp/a', createdAt: 20 }, live: false, persisted: true },
    { header: { id: 'd-3', cwd: '/tmp/a', createdAt: 30 }, live: false, persisted: true },
    { header: { id: 'd-4', cwd: '/tmp/a', createdAt: 40 }, live: false, persisted: true },
  ]
  const cache: Record<string, CacheEntry> = {
    'd-1': { title: '缓存-d-1', lastPromptAt: 10_000 },
    'd-2': { title: '缓存-d-2', lastPromptAt: 20 },
    'd-4': { lastPromptAt: 30 }, // 无标题 → 回退；lastPromptAt 仍生效
    // d-3 缺失 → 回退
  }
  const counts = { list: 0, titleCalls: [] as string[][], readSession: [] as string[] }
  const projectionCalls: Array<{ id: string; keys: readonly string[] }> = []
  const ctx = createFakeCtx({
    services: {
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-a', name: 'A', path: '/tmp/a', sessionIds: ids }]),
      sessionQuery: makeQuery(records, counts),
      sessionProjections: makeProjections(cache, projectionCalls),
    },
  })
  const stores = await makeStores()
  const context = await collectDispatchContext({ ctx, stores, commanderSessionId: '' })

  assert.equal(counts.list, 1)
  assert.equal(counts.readSession.length, 0)
  assert.deepEqual(counts.titleCalls.flat().sort(), ['d-3', 'd-4'])
  const byId = new Map(context.sessions.map((session) => [session.id, session]))
  assert.equal(byId.get('d-1')?.title, '缓存-d-1')
  assert.equal(byId.get('d-3')?.title, '冷读-d-3')
  assert.equal(byId.get('d-4')?.title, '冷读-d-4')
  // 排序：d-1(10000), d-3(createdAt 30 vs updatedAt 500 → 500), d-4(max(40, 30, 500)=500), d-2(20)
  // d-3/d-4 同分按输入顺序（records 顺序）保持稳定；d-1 必在首位。
  assert.equal(context.sessions[0]?.id, 'd-1')
  assert.equal(context.sessions[0]?.lastActiveAt, 10_000)
  assert.equal(byId.get('d-2')?.lastActiveAt, 20)
})

test('P0-1 projection cache 抛错/缺失时整体回退 readTitleSnapshots，排序仍为 max(createdAt, titleUpdatedAt)', async () => {
  const records = [
    { header: { id: 'e-1', cwd: '/tmp/a', createdAt: 10 }, live: false, persisted: true },
    { header: { id: 'e-2', cwd: '/tmp/a', createdAt: 20 }, live: false, persisted: true },
  ]
  const counts = { list: 0, titleCalls: [] as string[][], readSession: [] as string[] }
  const ctx = createFakeCtx({
    services: {
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-a', name: 'A', path: '/tmp/a', sessionIds: ['e-1', 'e-2'] }]),
      sessionQuery: makeQuery(records, counts),
      sessionProjections: {
        getProjectionsFromCache() {
          throw new Error('projection cache unavailable')
        },
      },
    },
  })
  const stores = await makeStores()
  const context = await collectDispatchContext({ ctx, stores, commanderSessionId: '' })
  assert.deepEqual(counts.titleCalls.flat().sort(), ['e-1', 'e-2'])
  assert.equal(context.sessions.find((session) => session.id === 'e-1')?.title, '冷读-e-1')
  assert.equal(context.sessions.every((session) => session.lastActiveAt === 500), true)
})

test('P0-1 headersOnly 契约不变：即使有 projection cache 也返回空标题并按 createdAt 排序', async () => {
  const records = [
    { header: { id: 'h-1', cwd: '/tmp/a', createdAt: 300 }, live: false, persisted: true },
  ]
  const counts = { list: 0, titleCalls: [] as string[][], readSession: [] as string[] }
  const projectionCalls: Array<{ id: string; keys: readonly string[] }> = []
  const ctx = createFakeCtx({
    services: {
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-a', name: 'A', path: '/tmp/a', sessionIds: ['h-1'] }]),
      sessionQuery: makeQuery(records, counts),
      sessionProjections: makeProjections({ 'h-1': { title: '缓存标题', lastPromptAt: 999 } }, projectionCalls),
    },
  })
  const stores = await makeStores()
  const context = await collectDispatchContext({ ctx, stores, commanderSessionId: '', headersOnly: true })
  assert.equal(context.sessions[0]?.title, '')
  assert.equal(context.sessions[0]?.lastActiveAt, 300)
  assert.equal(counts.titleCalls.length, 0)
})
