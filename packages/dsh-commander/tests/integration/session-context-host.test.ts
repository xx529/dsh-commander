// Host 接线：snapshot 给所有带主会话的活跃任务带 sessionContext（任意状态）；
// session/event 后按 contextPressure 投影刷新并重推整行；无主会话 / 无投影时缺省。
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { defaultWorkspaceRecord, type SessionLinkRecord, type TaskRecord } from '../../src/host/schema.ts'
import { createFakeCtx, createFakeSessionController, createFakeStorageDomain, createFakeWebServer, createFakeWorkspaceRegistry } from '../fakes/fakes.ts'

interface TaskRow {
  id: string
  status: string
  runtime?: unknown
  sessionContext?: { pct: number; usedTokens: number; windowTokens: number }
}

function task(id: string, status: TaskRecord['status'], primarySessionId: string | null = 'sess-cold'): TaskRecord {
  const sid = primarySessionId === null ? undefined : primarySessionId
  return {
    v: 1, id, title: `任务 ${id}`, goal: '目标', status, workspaceId: 'ws-sc', priority: 'normal',
    commandId: '', assignments: sid === undefined ? [] : [sid], ...(sid === undefined ? {} : { primarySessionId: sid }),
    acceptance: [], round: 1, timeline: [], version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1,
    ...(status === 'blocked' ? { block: { reason: '等待人工处理', code: 'manual', since: 1 } } : {}),
  }
}

test('Host snapshot: sessionContext for every active status with a primary session (draft/queued/running/blocked/review/done)', async () => {
  const storage = createFakeStorageDomain()
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  const liveSession = { id: 'sess-live' }
  let pressureLive = { pressureTokens: 64_000, contextWindow: 128_000, projectedTokens: 127_000 }
  let pressureCold = { pressureTokens: 60_000, contextWindow: 128_000, projectedTokens: 126_000 }
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer: createFakeWebServer(),
      sessionController: createFakeSessionController(),
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-sc', name: 'SC WS', path: '/tmp/sc', sessionIds: ['sess-cold', 'sess-live'] }]),
      sessions: { get: (id: string) => (id === 'sess-live' ? liveSession : undefined) },
      sessionQuery: {
        readSession: async () => ({ events: [] }),
        listSessions: async () => [{ header: { id: 'sess-cold' } }, { header: { id: 'sess-live' } }],
      },
      sessionProjections: {
        getProjections: (subject: unknown, keys?: readonly string[]) => {
          if (keys?.includes('timeline')) return { values: {} }
          assert.equal(subject, liveSession)
          assert.deepEqual(keys, ['contextPressure'])
          return { values: { contextPressure: pressureLive } }
        },
        getProjectionsFromCache: (header: unknown, keys?: readonly string[]) => {
          assert.deepEqual(keys, ['contextPressure'])
          const id = (header as { id?: string }).id
          if (id === 'sess-cold') return { values: { contextPressure: pressureCold } }
          return { values: {} }
        },
      },
    },
  })
  const statuses: Array<[string, TaskRecord['status'], string | null]> = [
    ['d', 'draft', 'sess-cold'], ['q', 'queued', 'sess-cold'], ['r', 'running', 'sess-live'],
    ['b', 'blocked', 'sess-cold'], ['v', 'review', 'sess-cold'], ['o', 'done', 'sess-cold'], ['n', 'draft', null],
  ]
  for (const [suffix, status, sid] of statuses) await stores.tasks.put(task(`task_sc_${suffix}`, status, sid))
  await stores.sessions.upsert({
    v: 1, sessionId: 'sess-live', workspaceId: 'ws-sc', taskId: 'task_sc_r', role: 'work', mode: 'new',
    createdAt: 1, round: 1, status: 'running',
  } satisfies SessionLinkRecord)
  await stores.workspaces.replaceAll([{ ...defaultWorkspaceRecord({ id: 'ws-sc', name: 'SC WS', path: '/tmp/sc' }), allowed: true }])
  await apply(ctx)
  const webServer = ctx.services.get('webServer') as ReturnType<typeof createFakeWebServer>

  const first = await webServer.invoke('GET', '/commander/state')
  assert.equal(first.status, 200)
  const rows = (first.body as { tasks: TaskRow[] }).tasks
  for (const [suffix, status, sid] of statuses) {
    const row = rows.find(item => item.id === `task_sc_${suffix}`)
    assert.ok(row !== undefined, `missing task ${suffix}`)
    assert.equal(row!.status, status)
    if (sid === null) {
      assert.equal(row!.sessionContext, undefined, 'task without primarySessionId must not carry sessionContext')
    } else if (sid === 'sess-live') {
      assert.deepEqual(row!.sessionContext, { pct: 50, usedTokens: 64_000, windowTokens: 128_000 }, 'live projection → pressureTokens / contextWindow')
    } else {
      assert.deepEqual(row!.sessionContext, { pct: 47, usedTokens: 60_000, windowTokens: 128_000 }, 'cold projection cache → same shape')
    }
  }
  assert.equal(rows.find(item => item.id === 'task_sc_r')?.runtime !== undefined, true, 'running still carries runtime')
  assert.equal(rows.find(item => item.id === 'task_sc_v')?.runtime, undefined, 'runtime stays running-only')

  // SSE：冷会话的 contextPressure 变化 + session/event → 非运行中卡（review）整行重推新百分比。
  const stream = await webServer.invoke('GET', '/commander/state', undefined, { accept: 'text/event-stream' })
  pressureCold = { pressureTokens: 96_000, contextWindow: 128_000, projectedTokens: 127_000 }
  ctx.emit('session/event', { id: 'sess-cold' }, { seq: 21, type: 'assistant/message', data: { turn: 1, step: 1 } })
  await new Promise(resolve => setTimeout(resolve, 60))
  const parse = (block: string): { event?: string; data?: unknown } => {
    const event = /^event: (.+)$/mu.exec(block)?.[1]
    const raw = /^data: (.+)$/mu.exec(block)?.[1]
    let data: unknown
    try { data = raw === undefined ? undefined : JSON.parse(raw) } catch { data = undefined }
    return { ...(event !== undefined ? { event } : {}), ...(data !== undefined ? { data } : {}) }
  }
  const frames = stream.events.join('').split('\n\n').filter(Boolean).map(parse)
  const updated = frames
    .filter(frame => frame.event === 'task.updated')
    .map(frame => (frame.data as { task: TaskRow }).task)
    .filter(row => row.id === 'task_sc_v')
  const last = updated.at(-1)
  assert.ok(last !== undefined, 'expected task.updated for the review task after contextPressure change')
  assert.deepEqual(last!.sessionContext, { pct: 75, usedTokens: 96_000, windowTokens: 128_000 })
})

test('Host snapshot without sessionProjections: no sessionContext (degrades, does not throw)', async () => {
  const storage = createFakeStorageDomain()
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer: createFakeWebServer(),
      sessionController: createFakeSessionController(),
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-sc', name: 'SC WS', path: '/tmp/sc', sessionIds: ['sess-cold'] }]),
      sessions: { get: () => undefined },
      sessionQuery: { readSession: async () => ({ events: [] }), listSessions: async () => [{ header: { id: 'sess-cold' } }] },
    },
  })
  await stores.tasks.put(task('task_sc_nd', 'review', 'sess-cold'))
  await stores.workspaces.replaceAll([{ ...defaultWorkspaceRecord({ id: 'ws-sc', name: 'SC WS', path: '/tmp/sc' }), allowed: true }])
  await apply(ctx)
  const webServer = ctx.services.get('webServer') as ReturnType<typeof createFakeWebServer>
  const first = await webServer.invoke('GET', '/commander/state')
  assert.equal(first.status, 200)
  const row = (first.body as { tasks: TaskRow[] }).tasks.find(item => item.id === 'task_sc_nd')
  assert.ok(row !== undefined)
  assert.equal(row!.sessionContext, undefined)
})
