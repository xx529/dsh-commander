// 看板暂停按钮可见性：Host 快照/SSE 下发 sessionLive/sessionRunning（受阻且会话已停不显示暂停）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { defaultWorkspaceRecord, type SessionLinkRecord, type TaskRecord } from '../../src/host/schema.ts'
import { createFakeCtx, createFakeSessionController, createFakeStorageDomain, createFakeWebServer, createFakeWorkspaceRegistry } from '../fakes/fakes.ts'

interface PauseTaskRow {
  id: string
  status: string
  sessionLive?: boolean
  sessionRunning?: boolean
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function baseTask(id: string, status: TaskRecord['status'], overrides: Partial<TaskRecord> = {}): TaskRecord {
  return {
    v: 1,
    id,
    title: id,
    goal: '目标',
    status,
    workspaceId: 'ws-pause',
    priority: 'normal',
    commandId: '',
    assignments: ['sess-pause'],
    primarySessionId: 'sess-pause',
    acceptance: [],
    round: 1,
    timeline: [{ at: 1, type: 'created', text: 'created' }],
    version: 1,
    createdAt: 1,
    updatedAt: 1,
    lastActivityAt: 1,
    ...overrides,
  }
}

function baseLink(taskId: string, status: SessionLinkRecord['status'] = 'running'): SessionLinkRecord {
  return {
    v: 1,
    sessionId: 'sess-pause',
    workspaceId: 'ws-pause',
    taskId,
    role: 'work',
    mode: 'new',
    createdAt: 1,
    round: 1,
    status,
  }
}

async function setup(options: {
  task: TaskRecord
  linkStatus?: SessionLinkRecord['status']
  live?: boolean
  agentStatus?: 'idle' | 'running'
  events?: Array<{ seq?: number; type?: string; time?: number; data?: Record<string, unknown> }>
}) {
  const storage = createFakeStorageDomain()
  const webServer = createFakeWebServer()
  const controller = createFakeSessionController()
  const stores = createStores(await storage.open(commanderDomainSpec))
  let live = options.live ?? true
  let agentStatus = options.agentStatus
  await stores.tasks.put(options.task)
  await stores.sessions.upsert(baseLink(options.task.id, options.linkStatus ?? (options.task.status === 'queued' ? 'queued' : 'running')))
  await stores.workspaces.replaceAll([{ ...defaultWorkspaceRecord({ id: 'ws-pause', name: 'P', path: '/tmp/pause' }), allowed: true }])
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer,
      sessionController: controller,
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-pause', name: 'P', path: '/tmp/pause', sessionIds: ['sess-pause'] }]),
      sessions: { get: async (sessionId: string) => (live && sessionId === 'sess-pause' ? { id: sessionId } : undefined) },
      agents: { get: (sessionId: string) => (sessionId === 'sess-pause' && agentStatus !== undefined ? { id: sessionId, status: agentStatus } : undefined) },
      sessionQuery: { readSession: async (sessionId: string) => (sessionId === 'sess-pause' ? { events: [...(options.events ?? [])] } : { events: [] }) },
    },
  })
  await apply(ctx)
  return {
    ctx,
    stores,
    webServer,
    controller,
    setLive: (next: boolean) => { live = next },
    setAgentStatus: (next: 'idle' | 'running' | undefined) => { agentStatus = next },
  }
}

async function snapshotRow(webServer: ReturnType<typeof createFakeWebServer>, taskId: string): Promise<PauseTaskRow | undefined> {
  const state = await webServer.invoke('GET', '/commander/state')
  assert.equal(state.status, 200)
  return (state.body as { tasks: PauseTaskRow[] }).tasks.find((task) => task.id === taskId)
}

test('blocked 默认已停会话：快照 sessionRunning=false（即使 sessions 仍 live 但 agent idle）', async () => {
  const host = await setup({
    task: baseTask('task_blocked_stopped', 'blocked', { block: { reason: '用户暂停', code: 'manual', since: 1 } }),
    linkStatus: 'idle',
    live: true,
    agentStatus: 'idle',
  })
  try {
    const row = await snapshotRow(host.webServer, 'task_blocked_stopped')
    assert.equal(row?.status, 'blocked')
    assert.equal(row?.sessionLive, true)
    assert.equal(row?.sessionRunning, false)
  } finally {
    host.ctx.dispose?.()
  }
})

test('blocked 会话已不 live：sessionLive=false / sessionRunning=false', async () => {
  const host = await setup({
    task: baseTask('task_blocked_gone', 'blocked', { block: { reason: '用户暂停', code: 'manual', since: 1 } }),
    linkStatus: 'idle',
    live: false,
    agentStatus: undefined,
  })
  try {
    const row = await snapshotRow(host.webServer, 'task_blocked_gone')
    assert.equal(row?.sessionLive, false)
    assert.equal(row?.sessionRunning, false)
  } finally {
    host.ctx.dispose?.()
  }
})

test('blocked keepSession：会话仍在跑时下发表明可补停（live=true / running=true）', async () => {
  const host = await setup({
    task: baseTask('task_blocked_keep', 'blocked', { block: { reason: '等审批', code: 'manual', since: 1 } }),
    linkStatus: 'running',
    live: true,
    agentStatus: 'running',
  })
  try {
    const row = await snapshotRow(host.webServer, 'task_blocked_keep')
    assert.equal(row?.sessionLive, true)
    assert.equal(row?.sessionRunning, true)
  } finally {
    host.ctx.dispose?.()
  }
})

test('blocked 无 agents 服务时按当前轮 turn 边界判断：turn 已结束 → running=false', async () => {
  const host = await setup({
    task: baseTask('task_blocked_events', 'blocked', { block: { reason: '外部依赖', code: 'report_blocked', since: 1 } }),
    linkStatus: 'running',
    live: true,
    agentStatus: undefined,
    events: [
      { seq: 1, type: 'turn/start', time: 10 },
      { seq: 2, type: 'turn/end', time: 20 },
    ],
  })
  try {
    const row = await snapshotRow(host.webServer, 'task_blocked_events')
    assert.equal(row?.sessionLive, true)
    assert.equal(row?.sessionRunning, false)
  } finally {
    host.ctx.dispose?.()
  }
})

test('queued 等待运行会话 live：sessionLive=true / sessionRunning=false（Client 仍可暂停排队任务）', async () => {
  const host = await setup({
    task: baseTask('task_queued_live', 'queued'),
    linkStatus: 'queued',
    live: true,
    agentStatus: 'idle',
  })
  try {
    const row = await snapshotRow(host.webServer, 'task_queued_live')
    assert.equal(row?.sessionLive, true)
    assert.equal(row?.sessionRunning, false)
  } finally {
    host.ctx.dispose?.()
  }
})

test('POST pause 后 SSE task.updated 携带 blocked 且 sessionRunning=false（暂停按钮随之隐藏）', async () => {
  const host = await setup({
    task: baseTask('task_pause_live', 'running'),
    linkStatus: 'running',
    live: true,
    agentStatus: 'running',
  })
  try {
    // 真实 cancel 返回后 agent/turn 状态可能还没收敛：这里故意保持 agent=running、session=live，
    // 但 stopTaskSessions 已把 link 收敛 idle，Host 仍应判定会话已停（避免暂停按钮闪现）。
    host.controller.cancel = async () => ({ accepted: true } as never)
    const stream = await host.webServer.invoke('GET', '/commander/state', undefined, { accept: 'text/event-stream' })
    const paused = await host.webServer.invoke('POST', '/commander/tasks/task_pause_live/pause', {})
    assert.equal(paused.status, 200, JSON.stringify(paused.body))
    await sleep(30)
    const blocks = stream.events.join('').split('\n\n').filter((block) => block.includes('event: task.updated'))
    assert.ok(blocks.length >= 1, stream.events.join('').slice(0, 400))
    const last = JSON.parse((blocks.at(-1) ?? '').split('data: ')[1] ?? '{}') as {
      task?: { id?: string; status?: string; sessionLive?: boolean; sessionRunning?: boolean }
    }
    assert.equal(last.task?.id, 'task_pause_live')
    assert.equal(last.task?.status, 'blocked')
    assert.equal(last.task?.sessionLive, true)
    assert.equal(last.task?.sessionRunning, false)
    assert.equal(host.stores.sessions.list().find((link) => link.sessionId === 'sess-pause')?.status, 'idle')
    const row = await snapshotRow(host.webServer, 'task_pause_live')
    assert.equal(row?.sessionRunning, false)
  } finally {
    host.ctx.dispose?.()
  }
})
