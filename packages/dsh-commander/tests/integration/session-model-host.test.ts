// Host 接线：snapshot 给所有带主会话的活跃任务带 sessionModel（任意状态）；
// session/event（model/selection、request/header）后按 modelSelection 投影刷新并重推整行；
// 无主会话 / 无投影 / 旧宿主时缺省（Client 不显示 chip）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { defaultWorkspaceRecord, type SessionLinkRecord, type TaskRecord } from '../../src/host/schema.ts'
import { createFakeCtx, createFakeSessionController, createFakeStorageDomain, createFakeWebServer, createFakeWorkspaceRegistry } from '../fakes/fakes.ts'

interface ModelRow {
  provider: string
  providerName?: string
  model: string
  reasoningEffort?: string
}

interface TaskRow {
  id: string
  status: string
  sessionModel?: ModelRow
}

function task(id: string, status: TaskRecord['status'], primarySessionId: string | null = 'sess-cold'): TaskRecord {
  const sid = primarySessionId === null ? undefined : primarySessionId
  return {
    v: 1, id, title: `任务 ${id}`, goal: '目标', status, workspaceId: 'ws-sm', priority: 'normal',
    commandId: '', assignments: sid === undefined ? [] : [sid], ...(sid === undefined ? {} : { primarySessionId: sid }),
    acceptance: [], round: 1, timeline: [], version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1,
    ...(status === 'blocked' ? { block: { reason: '等待人工处理', code: 'manual', since: 1 } } : {}),
  }
}

test('Host snapshot: sessionModel for every active status with a primary session; SSE model/selection pushes updated row', async () => {
  const storage = createFakeStorageDomain()
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  const liveSession = { id: 'sess-live' }
  let liveModel = { provider: 'tokfans', model: 'deepseek-flash', reasoningEffort: 'high' }
  const coldModel = { provider: 'deepseek-official', model: 'deepseek-v4.1-flash-1214' }
  const makeValues = (keys: readonly string[] | undefined, model: unknown): Record<string, unknown> => {
    const values: Record<string, unknown> = {}
    if (keys === undefined || keys.includes('contextPressure')) {
      values.contextPressure = { pressureTokens: 64_000, contextWindow: 128_000 }
    }
    if (keys === undefined || keys.includes('modelSelection')) {
      values.modelSelection = model === null ? { lastUsed: null, next: null } : { lastUsed: model, next: model }
    }
    return values
  }
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer: createFakeWebServer(),
      sessionController: createFakeSessionController(),
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-sm', name: 'SM WS', path: '/tmp/sm', sessionIds: ['sess-cold', 'sess-live'] }]),
      sessions: { get: (id: string) => (id === 'sess-live' ? liveSession : undefined) },
      sessionQuery: {
        readSession: async () => ({ events: [] }),
        listSessions: async () => [{ header: { id: 'sess-cold' } }, { header: { id: 'sess-live' } }],
      },
      sessionProjections: {
        getProjections: (subject: unknown, keys?: readonly string[]) => {
          if (keys !== undefined && keys.includes('timeline')) return { values: {} }
          assert.equal(subject, liveSession)
          return { values: makeValues(keys, liveModel) }
        },
        getProjectionsFromCache: (header: unknown, keys?: readonly string[]) => {
          const id = (header as { id?: string }).id
          if (id === 'sess-cold') return { values: makeValues(keys, coldModel) }
          return { values: {} }
        },
      },
      llm: {
        listProviders: () => [
          { id: 'tokfans', name: 'tokfans-deepseek' },
          { id: 'deepseek-official', name: 'DeepSeek 官方' },
        ],
      },
    },
  })
  const statuses: Array<[string, TaskRecord['status'], string | null]> = [
    ['d', 'draft', 'sess-cold'], ['q', 'queued', 'sess-cold'], ['r', 'running', 'sess-live'],
    ['b', 'blocked', 'sess-cold'], ['v', 'review', 'sess-cold'], ['o', 'done', 'sess-cold'], ['n', 'draft', null],
  ]
  for (const [suffix, status, sid] of statuses) await stores.tasks.put(task(`task_sm_${suffix}`, status, sid))
  await stores.sessions.upsert({
    v: 1, sessionId: 'sess-live', workspaceId: 'ws-sm', taskId: 'task_sm_r', role: 'work', mode: 'new',
    createdAt: 1, round: 1, status: 'running',
  } satisfies SessionLinkRecord)
  await stores.workspaces.replaceAll([{ ...defaultWorkspaceRecord({ id: 'ws-sm', name: 'SM WS', path: '/tmp/sm' }), allowed: true }])
  await apply(ctx)
  const webServer = ctx.services.get('webServer') as ReturnType<typeof createFakeWebServer>

  const first = await webServer.invoke('GET', '/commander/state')
  assert.equal(first.status, 200)
  const rows = (first.body as { tasks: TaskRow[] }).tasks
  for (const [suffix, status, sid] of statuses) {
    const row = rows.find(item => item.id === `task_sm_${suffix}`)
    assert.ok(row !== undefined, `missing task ${suffix}`)
    assert.equal(row!.status, status)
    if (sid === null) {
      assert.equal(row!.sessionModel, undefined, 'task without primarySessionId must not carry sessionModel')
    } else if (sid === 'sess-live') {
      assert.deepEqual(row!.sessionModel, { provider: 'tokfans', providerName: 'tokfans-deepseek', model: 'deepseek-flash', reasoningEffort: 'high' })
    } else {
      assert.deepEqual(row!.sessionModel, { provider: 'deepseek-official', providerName: 'DeepSeek 官方', model: 'deepseek-v4.1-flash-1214' })
    }
  }

  // SSE：live 会话 model/selection 变化 → running 卡整行重推新模型/强度。
  const stream = await webServer.invoke('GET', '/commander/state', undefined, { accept: 'text/event-stream' })
  liveModel = { provider: 'tokfans', model: 'deepseek-pro', reasoningEffort: 'max' }
  ctx.emit('session/event', { id: 'sess-live' }, { seq: 31, type: 'model/selection', data: liveModel })
  await new Promise(resolve => setTimeout(resolve, 80))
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
    .filter(row => row.id === 'task_sm_r')
  const last = updated.at(-1)
  assert.ok(last !== undefined, 'expected task.updated for the running task after model/selection change')
  assert.deepEqual(last!.sessionModel, { provider: 'tokfans', providerName: 'tokfans-deepseek', model: 'deepseek-pro', reasoningEffort: 'max' })
})

test('Host snapshot without sessionProjections: no sessionModel (degrades, does not throw)', async () => {
  const storage = createFakeStorageDomain()
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer: createFakeWebServer(),
      sessionController: createFakeSessionController(),
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-sm', name: 'SM WS', path: '/tmp/sm', sessionIds: ['sess-cold'] }]),
      sessions: { get: () => undefined },
      sessionQuery: { readSession: async () => ({ events: [] }), listSessions: async () => [{ header: { id: 'sess-cold' } }] },
    },
  })
  await stores.tasks.put(task('task_sm_nd', 'review', 'sess-cold'))
  await stores.workspaces.replaceAll([{ ...defaultWorkspaceRecord({ id: 'ws-sm', name: 'SM WS', path: '/tmp/sm' }), allowed: true }])
  await apply(ctx)
  const webServer = ctx.services.get('webServer') as ReturnType<typeof createFakeWebServer>
  const first = await webServer.invoke('GET', '/commander/state')
  assert.equal(first.status, 200)
  const row = (first.body as { tasks: TaskRow[] }).tasks.find(item => item.id === 'task_sm_nd')
  assert.ok(row !== undefined)
  assert.equal(row!.sessionModel, undefined)
})

test('Host snapshot: projection present but modelSelection null (no model chosen yet) → no sessionModel', async () => {
  const storage = createFakeStorageDomain()
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer: createFakeWebServer(),
      sessionController: createFakeSessionController(),
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-sm', name: 'SM WS', path: '/tmp/sm', sessionIds: ['sess-cold'] }]),
      sessions: { get: () => undefined },
      sessionQuery: { readSession: async () => ({ events: [] }), listSessions: async () => [{ header: { id: 'sess-cold' } }] },
      sessionProjections: {
        getProjections: () => ({ values: {} }),
        getProjectionsFromCache: () => ({ values: { modelSelection: { lastUsed: null, next: null } } }),
      },
      llm: { listProviders: () => [] },
    },
  })
  await stores.tasks.put(task('task_sm_null', 'done', 'sess-cold'))
  await stores.workspaces.replaceAll([{ ...defaultWorkspaceRecord({ id: 'ws-sm', name: 'SM WS', path: '/tmp/sm' }), allowed: true }])
  await apply(ctx)
  const webServer = ctx.services.get('webServer') as ReturnType<typeof createFakeWebServer>
  const first = await webServer.invoke('GET', '/commander/state')
  assert.equal(first.status, 200)
  const row = (first.body as { tasks: TaskRow[] }).tasks.find(item => item.id === 'task_sm_null')
  assert.ok(row !== undefined)
  assert.equal(row!.sessionModel, undefined)
})

test('Host snapshot: reasoningEffortLabel follows DSH selector catalog reasoning (efforts[].name / defaultEffort)', async () => {
  const storage = createFakeStorageDomain()
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  const models: Record<string, { provider: string; model: string; reasoningEffort?: string }> = {
    'sess-high': { provider: 'tokfans', model: 'deepseek-flash', reasoningEffort: 'high' },
    'sess-default': { provider: 'tokfans', model: 'deepseek-flash' },
    'sess-low': { provider: 'tokfans', model: 'deepseek-flash', reasoningEffort: 'low' },
  }
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer: createFakeWebServer(),
      sessionController: createFakeSessionController(),
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-sm', name: 'SM WS', path: '/tmp/sm', sessionIds: Object.keys(models) }]),
      sessions: { get: () => undefined },
      sessionQuery: { readSession: async () => ({ events: [] }), listSessions: async () => Object.keys(models).map(id => ({ header: { id } })) },
      sessionProjections: {
        getProjections: () => ({ values: {} }),
        getProjectionsFromCache: (header: unknown) => {
          const id = (header as { id?: string }).id ?? ''
          const m = models[id]
          return { values: m === undefined ? {} : { modelSelection: { lastUsed: m, next: m } } }
        },
      },
      llm: {
        listProviders: () => [{ id: 'tokfans', name: 'tokfans-deepseek' }],
        resolveModelInfo: async (provider: string, model: string) => ({
          provider, id: model, name: model,
          reasoning: {
            efforts: [{ id: 'off', name: 'Off' }, { id: 'low', name: 'Low' }, { id: 'high', name: 'High' }],
            defaultEffort: 'high',
          },
        }),
      },
    },
  })
  for (const id of Object.keys(models)) await stores.tasks.put(task(`task_${id}`, 'done', id))
  await stores.workspaces.replaceAll([{ ...defaultWorkspaceRecord({ id: 'ws-sm', name: 'SM WS', path: '/tmp/sm' }), allowed: true }])
  await apply(ctx)
  const webServer = ctx.services.get('webServer') as ReturnType<typeof createFakeWebServer>
  const first = await webServer.invoke('GET', '/commander/state')
  assert.equal(first.status, 200)
  const rows = (first.body as { tasks: TaskRow[] }).tasks
  const get = (id: string) => rows.find(item => item.id === id)?.sessionModel as (ModelRow & { reasoningEffortLabel?: string }) | undefined
  assert.equal(get('task_sess-high')?.reasoningEffortLabel, 'High')
  assert.equal(get('task_sess-high')?.reasoningEffort, 'high')
  // 选择未带 effort → 选择器 effectiveEffort 回退 defaultEffort 的 name（High），不是本地化/Default
  assert.equal(get('task_sess-default')?.reasoningEffort, undefined)
  assert.equal(get('task_sess-default')?.reasoningEffortLabel, 'High')
  assert.equal(get('task_sess-low')?.reasoningEffortLabel, 'Low')
})
