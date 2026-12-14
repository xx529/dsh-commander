// 取消后看板/任务面板/回收站一致性：Host 快照只下发活跃 7 状态，SSE 广播取消与计数，
// 多标签页/轮询/重连拿到同一结果（含 queued 卡片取消）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { defaultWorkspaceRecord, type TaskRecord, type TaskStatus } from '../../src/host/schema.ts'
import { createFakeCtx, createFakeSessionController, createFakeStorageDomain, createFakeWebServer, createFakeWorkspaceRegistry } from '../fakes/fakes.ts'

const ACTIVE_STATUSES: readonly TaskStatus[] = ['draft', 'proposed', 'queued', 'running', 'blocked', 'review', 'done']

function seedTask(stores: ReturnType<typeof createStores>, id: string, status: TaskStatus, overrides: Partial<TaskRecord> = {}): TaskRecord {
  const task: TaskRecord = {
    v: 1,
    id,
    title: `任务 ${id}`,
    goal: '取消后同步',
    status,
    workspaceId: 'ws-a',
    priority: 'normal',
    commandId: '',
    assignments: [],
    acceptance: [],
    timeline: [{ at: 1, type: 'created', text: 'created' }],
    version: 1,
    createdAt: 1,
    updatedAt: 1,
    lastActivityAt: 1,
    ...overrides,
  }
  void stores.tasks.put(task)
  return task
}

function parseFrames(events: readonly string[]): Array<{ event: string; data: Record<string, unknown>; id?: string }> {
  return events.join('').split('\n\n').filter((block) => block.trim() !== '').map((block) => {
    const lines = block.split('\n')
    let event = 'message'
    let id: string | undefined
    const dataLines: string[] = []
    for (const line of lines) {
      if (line.startsWith('event: ')) event = line.slice('event: '.length)
      else if (line.startsWith('id: ')) id = line.slice('id: '.length)
      else if (line.startsWith('data: ')) dataLines.push(line.slice('data: '.length))
    }
    let data: Record<string, unknown> = {}
    try { data = JSON.parse(dataLines.join('\n')) as Record<string, unknown> } catch { /* ignore */ }
    return { event, data, ...(id === undefined ? {} : { id }) }
  })
}

async function setup() {
  const storage = createFakeStorageDomain()
  const webServer = createFakeWebServer()
  const controller = createFakeSessionController()
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer,
      sessionController: controller,
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-a', name: 'A', path: '/tmp/a', sessionIds: [] }]),
    },
  })
  await apply(ctx)
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  await stores.workspaces.replaceAll([{ ...defaultWorkspaceRecord({ id: 'ws-a', name: 'A', path: '/tmp/a' }), allowed: true }])
  return { storage, webServer, controller, stores, ctx }
}

test('state snapshot only carries the 7 active statuses; cancelled/archived stay in archive + counts', async () => {
  const host = await setup()
  try {
    for (const status of [...ACTIVE_STATUSES, 'cancelled', 'archived'] as TaskStatus[]) {
      seedTask(host.stores, `task_${status}`, status, status === 'queued' ? { primarySessionId: 'sess_q' } : {})
    }
    const state = await host.webServer.invoke('GET', '/commander/state')
    assert.equal(state.status, 200)
    const body = state.body as {
      tasks: Array<{ id: string; status: string }>
      counts: Record<string, number>
      archiveSummary: { archivedCount: number; cancelledCount: number }
    }
    assert.deepEqual(body.tasks.map(task => task.status).sort(), [...ACTIVE_STATUSES].sort())
    assert.equal(body.tasks.some(task => task.id === 'task_cancelled' || task.id === 'task_archived'), false)
    assert.deepEqual(body.counts, {
      draft: 1, proposed: 1, queued: 1, running: 1, blocked: 1, review: 1, done: 1, cancelled: 1, archived: 1,
    })
    assert.deepEqual(body.archiveSummary, { archivedCount: 1, cancelledCount: 1 })

    const archive = await host.webServer.invoke('GET', '/commander/archive?limit=10')
    const archiveBody = archive.body as { tasks: Array<{ id: string }>; summary: { archivedCount: number; cancelledCount: number; last30dCount: number } }
    assert.deepEqual(archiveBody.tasks.map(task => task.id).sort(), ['task_archived', 'task_cancelled'])
    assert.equal(archiveBody.summary.archivedCount, 1)
    assert.equal(archiveBody.summary.cancelledCount, 1)
  } finally {
    host.ctx.dispose?.()
  }
})

test('cancelling a queued task removes it from snapshot and updates both SSE tabs, polling snapshot and reconnect snapshot', async () => {
  const host = await setup()
  try {
    seedTask(host.stores, 'task_q', 'queued', {
      primarySessionId: 'sess_q',
      assignments: ['sess_q'],
      statusEnteredAt: 1,
    })
    await host.stores.sessions.upsert({
      v: 1, sessionId: 'sess_q', workspaceId: 'ws-a', taskId: 'task_q', role: 'work', mode: 'new', createdAt: 1, status: 'queued',
    })
    // 两个已连接的标签页（SSE）。
    const tabA = await host.webServer.invoke('GET', '/commander/state?client=main', undefined, { accept: 'text/event-stream' })
    const tabB = await host.webServer.invoke('GET', '/commander/state?client=main', undefined, { accept: 'text/event-stream' })
    const initialA = parseFrames(tabA.events).find((frame) => frame.event === 'snapshot')
    assert.deepEqual((initialA?.data.tasks as Array<{ id: string }>).map(task => task.id), ['task_q'])

    const cancelled = await host.webServer.invoke('POST', '/commander/tasks/task_q/cancel', { requestId: 'req_cancel_q_1' })
    assert.equal(cancelled.status, 200)
    assert.equal((cancelled.body as { task: { status: string } }).task.status, 'cancelled')
    assert.equal(host.stores.tasks.get('task_q')?.status, 'cancelled')
    assert.equal(host.stores.sessions.list().find((link) => link.sessionId === 'sess_q')?.status, 'idle')

    for (const [name, stream] of [['tabA', tabA], ['tabB', tabB]] as const) {
      const frames = parseFrames(stream.events)
      const updated = frames.filter((frame) => frame.event === 'task.updated').at(-1)
      assert.equal((updated?.data.task as { id?: string; status?: string } | undefined)?.id, 'task_q', name)
      assert.equal((updated?.data.task as { status?: string } | undefined)?.status, 'cancelled', name)
      const changed = frames.filter((frame) => frame.event === 'tasks.changed').at(-1)
      const counts = changed?.data.counts as Record<string, number> | undefined
      assert.equal(counts?.queued, 0, name)
      assert.equal(counts?.cancelled, 1, name)
    }

    // 轮询 / 刷新：GET /commander/state 不再返回已取消任务。
    const polling = await host.webServer.invoke('GET', '/commander/state')
    const pollingBody = polling.body as {
      tasks: Array<{ id: string }>
      counts: Record<string, number>
      archiveSummary: { archivedCount: number; cancelledCount: number }
    }
    assert.deepEqual(pollingBody.tasks, [])
    assert.equal(pollingBody.counts.queued, 0)
    assert.equal(pollingBody.counts.cancelled, 1)
    assert.deepEqual(pollingBody.archiveSummary, { archivedCount: 0, cancelledCount: 1 })

    // 回收站能查到已取消任务。
    const archive = await host.webServer.invoke('GET', '/commander/archive?status=cancelled')
    assert.deepEqual((archive.body as { tasks: Array<{ id: string }> }).tasks.map(task => task.id), ['task_q'])

    // 断线重连 / 新标签页：新 SSE 首帧快照也不含已取消任务，且 rev 与快照一致。
    const reconnect = await host.webServer.invoke('GET', '/commander/state?client=main', undefined, { accept: 'text/event-stream' })
    const reconnectSnapshot = parseFrames(reconnect.events).find((frame) => frame.event === 'snapshot')
    assert.deepEqual(reconnectSnapshot?.data.tasks, [])
    assert.equal(reconnectSnapshot?.data.rev, Number(reconnectSnapshot?.id))
  } finally {
    host.ctx.dispose?.()
  }
})
