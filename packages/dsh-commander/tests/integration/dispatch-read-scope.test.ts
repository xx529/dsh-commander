import test from 'node:test'
import assert from 'node:assert/strict'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { defaultWorkspaceRecord } from '../../src/host/schema.ts'
import { collectDispatchContext, collectWorkspaceSessions } from '../../src/host/dispatch/candidates.ts'
import { SESSION_CONTENT_TOP_N } from '../../src/host/config.ts'
import { createFakeCtx, createFakeSessionQuery, createFakeStorageDomain, createFakeWorkspaceRegistry } from '../fakes/fakes.ts'

test('v0.2.14: explicit attach reads only target-workspace top-N as merged content', async () => {
  const ids = Array.from({ length: 30 }, (_, index) => `s-${index}`)
  const rows = ids.map((id, index) => ({ id, workspaceId: 'ws-a', title: `标题 ${id}`, updatedAt: 1_000 - index }))
  const base = createFakeSessionQuery(rows, { titles: Object.fromEntries(rows.map((row) => [row.id, row.title])) })
  const counts = { readSession: [] as string[], titleCalls: [] as string[][] }
  const query = {
    ...base,
    async readSession(sessionId: string) {
      counts.readSession.push(sessionId)
      return {
        session: { id: sessionId, createdAt: 1 },
        events: [
          { type: 'session/title', time: 1_000, data: { title: `标题 ${sessionId}` } },
          { type: 'user/message', time: 1_001, data: { source: { kind: 'user' }, content: [{ type: 'text', text: `提问 ${sessionId}` }] } },
        ],
      }
    },
    async readTitleSnapshots(idsToRead: readonly string[], ...args: unknown[]) {
      counts.titleCalls.push([...idsToRead])
      return (base.readTitleSnapshots as (inner: readonly string[], ...rest: unknown[]) => Promise<unknown[]>)(idsToRead, ...args)
    },
  }
  const storage = createFakeStorageDomain()
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  await stores.workspaces.replaceAll([
    { ...defaultWorkspaceRecord({ id: 'ws-a', name: 'A', path: '/tmp/a' }), allowed: true },
  ])
  const ctx = createFakeCtx({
    services: {
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-a', name: 'A', path: '/tmp/a', sessionIds: ids }]),
      sessionQuery: query,
    },
  })
  const context = await collectDispatchContext({
    ctx,
    stores,
    commanderSessionId: '',
    content: { workspaceId: 'ws-a' },
  })
  assert.equal(context.sessions.length, 30)
  const expectedContent = Math.min(30, SESSION_CONTENT_TOP_N)
  assert.equal(counts.readSession.length, expectedContent, 'only top-N sessions use merged readSession')
  assert.equal(counts.titleCalls.reduce((sum, item) => sum + item.length, 0), 30 - expectedContent, 'the rest only read titles')
  assert.ok(context.sessions.every((session) => session.userQuestions !== undefined), 'all target-workspace sessions are marked questions handled')
  const withQuestions = context.sessions.filter((session) => (session.userQuestions?.length ?? 0) > 0)
  assert.equal(withQuestions.length, expectedContent)
})

test('v0.2.14: confirm attach validation can use headers-only workspace sessions', async () => {
  const ids = ['s-1', 's-2']
  const rows = ids.map((id) => ({ id, workspaceId: 'ws-a', title: `标题 ${id}`, updatedAt: 1 }))
  const base = createFakeSessionQuery(rows, { titles: { 's-1': '标题 s-1', 's-2': '标题 s-2' } })
  const counts = { readSession: [] as string[], titleCalls: [] as string[][] }
  const query = {
    ...base,
    async readSession(sessionId: string) {
      counts.readSession.push(sessionId)
      return { session: { id: sessionId, createdAt: 1 }, events: [] }
    },
    async readTitleSnapshots(idsToRead: readonly string[], ...args: unknown[]) {
      counts.titleCalls.push([...idsToRead])
      return (base.readTitleSnapshots as (inner: readonly string[], ...rest: unknown[]) => Promise<unknown[]>)(idsToRead, ...args)
    },
  }
  const storage = createFakeStorageDomain()
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  await stores.workspaces.replaceAll([
    { ...defaultWorkspaceRecord({ id: 'ws-a', name: 'A', path: '/tmp/a' }), allowed: true },
  ])
  const ctx = createFakeCtx({
    services: {
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-a', name: 'A', path: '/tmp/a', sessionIds: ids }]),
      sessionQuery: query,
    },
  })
  const result = await collectWorkspaceSessions({ ctx, stores, workspaceId: 'ws-a', includeArchived: true, headersOnly: true })
  assert.equal(result.status, 'ok')
  assert.deepEqual(result.sessions.map((session) => session.id).sort(), ['s-1', 's-2'])
  assert.equal(counts.readSession.length, 0, 'headers-only does not read content')
  assert.equal(counts.titleCalls.length, 0, 'headers-only does not fold titles')
})

test('v0.2.15: attach cache hit is gated by headers-only existence/archived checks', async () => {
  const base = createFakeSessionQuery([{ id: 's-1', workspaceId: 'ws-a', title: '标题 s-1', updatedAt: 1 }], { titles: { 's-1': '标题 s-1' } })
  const counts = { readSession: [] as string[] }
  const query = {
    ...base,
    async readSession(sessionId: string) {
      counts.readSession.push(sessionId)
      return { session: { id: sessionId, createdAt: 1 }, events: [{ type: 'session/title', time: 1, data: { title: '标题 s-1' } }] }
    },
  }
  const storage = createFakeStorageDomain()
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  await stores.workspaces.replaceAll([
    { ...defaultWorkspaceRecord({ id: 'ws-a', name: 'A', path: '/tmp/a' }), allowed: true },
  ])
  const ctx = createFakeCtx({
    services: {
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-a', name: 'A', path: '/tmp/a', sessionIds: ['s-1'] }]),
      sessionQuery: query,
      sessionPersistence: { async stat() { return { revision: 'rev-s1', sizeBytes: 100 } } },
    },
  })
  // 先填充缓存
  const contentModule = await import('../../src/host/session/session-content.ts')
  contentModule.resetSessionContentMetrics()
  contentModule.configureSessionContent({ ttlMs: 60_000, maxUses: 100 })
  assert.ok(await contentModule.readSessionContent(ctx, 's-1'))
  const before = counts.readSession.length
  // 模拟 headers-only 看不到该会话（已删除/未列出）：缓存不得命中
  query.listSessions = async () => []
  const context = await collectDispatchContext({ ctx, stores, commanderSessionId: '', content: { workspaceId: 'ws-a' } })
  assert.equal(counts.readSession.length, before, 'missing header must bypass cache')
  assert.equal(context.sessions[0]?.title, '')
  contentModule.resetSessionContentMetrics()
})
