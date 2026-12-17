// 快照/会话事件 → 看板卡片 runtime 字段：running + 回合在跑/已停，步数与时长来源。
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { defaultWorkspaceRecord, type SessionLinkRecord, type TaskRecord } from '../../src/host/schema.ts'
import { createFakeCtx, createFakeSessionController, createFakeStorageDomain, createFakeWebServer, createFakeWorkspaceRegistry } from '../fakes/fakes.ts'

interface RuntimeTaskRow {
  id: string
  status: string
  runtime?: {
    round: number
    startedAt: number
    endedAt?: number
    elapsedMs: number
    steps: number
    sessionRunning: boolean
    sessionLive: boolean
    turnStateKnown: boolean
  }
  sessionLive?: boolean
  sessionRunning?: boolean
}

async function createRuntimeHost() {
  const storage = createFakeStorageDomain()
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  const now = Date.now()
  const task: TaskRecord = {
    v: 1,
    id: `task_runtime_${String(now)}`,
    title: '运行统计任务',
    goal: '目标',
    status: 'running',
    workspaceId: 'ws-runtime',
    priority: 'normal',
    commandId: '',
    dispatchId: 'dec_runtime',
    assignments: [],
    primarySessionId: 'sess-runtime',
    acceptance: [],
    round: 1,
    timeline: [],
    version: 1,
    createdAt: now - 120_000,
    updatedAt: now - 120_000,
    lastActivityAt: now - 120_000,
  }
  const link: SessionLinkRecord = {
    v: 1,
    sessionId: 'sess-runtime',
    workspaceId: 'ws-runtime',
    taskId: task.id,
    role: 'work',
    mode: 'new',
    createdAt: now - 120_000,
    round: 1,
    status: 'running',
  }
  await stores.tasks.put(task)
  await stores.sessions.upsert(link)
  await stores.dispatches.put({
    v: 1,
    id: 'dec_runtime',
    taskId: task.id,
    createdAt: now - 120_000,
    prefilter: { workspaceIds: [], sessionIds: [], scores: {}, truncated: false },
    candidates: [],
    modelSuggestion: '',
    jev: { provider: 'none', endpoint: '', model: '', requestId: 'req', latencyMs: 0, ok: false },
    outcome: 'auto',
    round: 1,
    kind: 'initial',
  })
  await stores.workspaces.replaceAll([{ ...defaultWorkspaceRecord({ id: 'ws-runtime', name: 'R', path: '/tmp/runtime' }), allowed: true }])
  const events = [
    { seq: 1, type: 'turn/start', time: now - 60_000, data: { turn: 1 } },
    { seq: 2, type: 'step/start', time: now - 55_000, data: { turn: 1 } },
    { seq: 3, type: 'step/start', time: now - 50_000, data: { turn: 1 } },
  ]
  let live = true
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer: createFakeWebServer(),
      sessionController: createFakeSessionController(),
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-runtime', name: 'R', path: '/tmp/runtime', sessionIds: ['sess-runtime'] }]),
      sessions: { get: async (sessionId: string) => (live && sessionId === 'sess-runtime' ? { id: sessionId } : undefined) },
      sessionQuery: { readSession: async (sessionId: string) => (sessionId === 'sess-runtime' ? { events: [...events] } : { events: [] }) },
    },
  })
  await apply(ctx)
  return { ctx, stores, task, events, setLive: (next: boolean) => { live = next } }
}

test('snapshot exposes running runtime with current-round steps and turn state', async () => {
  const host = await createRuntimeHost()
  const response = await host.ctx.services.get('webServer') as ReturnType<typeof createFakeWebServer>
  const state = await response.invoke('GET', '/commander/state')
  assert.equal(state.status, 200)
  const row = (state.body as { tasks: RuntimeTaskRow[] }).tasks.find(task => task.id === host.task.id)
  assert.ok(row?.runtime !== undefined)
  assert.equal(row.runtime.round, 1)
  assert.equal(row.runtime.steps, 2)
  assert.equal(row.runtime.sessionRunning, true)
  assert.equal(row.runtime.sessionLive, true)
  assert.equal(row.runtime.turnStateKnown, true)
  assert.ok(row.runtime.startedAt >= host.events[0]!.time)
  assert.ok(row.runtime.elapsedMs >= 55_000)
  assert.equal(row.sessionLive, true)
  assert.equal(row.sessionRunning, true)
})

test('turn/end 让任务自动进待验收（待报），运行统计随之收起', async () => {
  const host = await createRuntimeHost()
  const at = Date.now()
  host.events.push({ seq: 4, type: 'turn/end', time: at, data: { turn: 1 } })
  host.ctx.emit('session/event', { id: 'sess-runtime' }, { seq: 4, type: 'turn/end', time: at, data: { turn: 1 } })
  await new Promise(resolve => setTimeout(resolve, 20))
  const webServer = host.ctx.services.get('webServer') as ReturnType<typeof createFakeWebServer>
  const state = await webServer.invoke('GET', '/commander/state')
  const row = (state.body as { tasks: RuntimeTaskRow[] }).tasks.find(task => task.id === host.task.id) as
    | (RuntimeTaskRow & { reportPending?: { since?: number } })
    | undefined
  assert.equal(row?.status, 'review')
  assert.equal(row?.reportPending !== undefined, true)
  // runtime 只属于 running 任务：进入待验收后底行改显示验收信息，不再挂本轮运行统计。
  assert.equal(row?.runtime, undefined)
})

test('a running task whose session is gone is reported stopped even without turn/end', async () => {
  const host = await createRuntimeHost()
  host.setLive(false)
  const webServer = host.ctx.services.get('webServer') as ReturnType<typeof createFakeWebServer>
  const state = await webServer.invoke('GET', '/commander/state')
  const row = (state.body as { tasks: RuntimeTaskRow[] }).tasks.find(task => task.id === host.task.id)
  assert.equal(row?.runtime?.sessionLive, false)
  assert.equal(row?.runtime?.sessionRunning, false)
  assert.equal(row?.sessionLive, false)
  assert.equal(row?.sessionRunning, false)
  assert.equal(row?.status, 'running')
})

test('step/start pushes a task.updated SSE frame carrying the new runtime', async () => {
  const host = await createRuntimeHost()
  const webServer = host.ctx.services.get('webServer') as ReturnType<typeof createFakeWebServer>
  const stream = await webServer.invoke('GET', '/commander/state', undefined, { accept: 'text/event-stream' })
  assert.match(stream.events.join(''), /event: snapshot/u)
  host.ctx.emit('session/event', { id: 'sess-runtime' }, { seq: 5, type: 'step/start', time: Date.now(), data: { turn: 1 } })
  await new Promise(resolve => setTimeout(resolve, 30))
  const frames = stream.events.join('').split('\n\n')
  const taskUpdated = frames.find(frame => frame.includes('event: task.updated'))
  assert.ok(taskUpdated !== undefined, frames.slice(-3).join('\n---\n'))
  assert.match(taskUpdated, /"steps":3/u)
  assert.match(taskUpdated, /"sessionRunning":true/u)
})
