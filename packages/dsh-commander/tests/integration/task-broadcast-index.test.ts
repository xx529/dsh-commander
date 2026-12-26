// Host 接线：任务变更广播走内存索引 + 节流合并（leading/trailing），不再全量 tasks.list()，计数与全量 truth 一致。
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { defaultWorkspaceRecord, type TaskRecord } from '../../src/host/schema.ts'
import { countTaskStatuses } from '../../src/host/api/state.ts'
import { createFakeCtx, createFakeSessionController, createFakeStorageDomain, createFakeWebServer, createFakeWorkspaceRegistry } from '../fakes/fakes.ts'

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function makeTask(id: string, patch: Partial<TaskRecord> = {}): TaskRecord {
  return {
    v: 1,
    id,
    title: `任务 ${id}`,
    goal: `目标 ${id}`,
    status: 'draft',
    workspaceId: 'ws-x',
    priority: 'normal',
    commandId: '',
    assignments: [],
    acceptance: [],
    timeline: [{ at: 1, type: 'created', text: 'created' }],
    version: 1,
    createdAt: 1,
    updatedAt: 1,
    lastActivityAt: 1,
    ...patch,
  }
}

interface Frame {
  event?: string
  data?: { task?: Record<string, unknown>; counts?: Record<string, number>; rev?: number }
}

function framesOf(stream: { events: string[] }): Frame[] {
  return stream.events.join('').split('\n\n').filter((block) => block.trim() !== '').map((block) => {
    const event = /^event: (.+)$/mu.exec(block)?.[1]
    const raw = /^data: (.+)$/mu.exec(block)?.[1]
    let data: Frame['data']
    try {
      data = raw === undefined ? undefined : JSON.parse(raw) as Frame['data']
    } catch {
      data = undefined
    }
    return { ...(event !== undefined ? { event } : {}), ...(data !== undefined ? { data } : {}) }
  })
}

async function setupHost(options: { windowMs?: number; tasks: TaskRecord[] }): Promise<{
  ctx: ReturnType<typeof createFakeCtx>
  webServer: ReturnType<typeof createFakeWebServer>
  stores: ReturnType<typeof createStores>
  stream: { events: string[] }
  entriesCalls: () => number
  resetEntries: () => void
  restoreEnv: () => void
}> {
  const previousWindow = process.env.DSH_COMMANDER_TASK_BROADCAST_WINDOW_MS
  if (options.windowMs !== undefined) process.env.DSH_COMMANDER_TASK_BROADCAST_WINDOW_MS = String(options.windowMs)
  const base = createFakeStorageDomain()
  let entries = 0
  const storage = {
    opened: base.opened,
    mediums: base.mediums,
    async open(spec: unknown) {
      const domain = await base.open(spec)
      return {
        name: domain.name,
        close: () => domain.close(),
        table<T>(name: string) {
          const table = domain.table<T>(name)
          if (name !== 'tasks') return table
          return {
            ...table,
            entries() {
              entries += 1
              return table.entries()
            },
          } as typeof table
        },
      }
    },
  }
  const webServer = createFakeWebServer()
  const now = Date.now()
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer,
      sessionController: createFakeSessionController(),
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-x', name: 'X', path: '/tmp/x', sessionIds: ['sess-run', 'sess-rev', 'sess-rev2', 'sess-down'] }]),
      sessions: { get: async (sessionId: string) => (sessionId === 'sess-run' ? { id: sessionId } : undefined) },
      sessionQuery: {
        readSession: async (sessionId: string) => (sessionId === 'sess-run'
          ? { events: [{ seq: 1, type: 'turn/start', time: now - 60_000, data: { turn: 1 } }] }
          : { events: [] }),
      },
    },
  })
  await apply(ctx)
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  for (const task of options.tasks) {
    await stores.tasks.put(task)
    if (task.primarySessionId !== undefined && task.primarySessionId !== '') {
      await stores.sessions.upsert({
        v: 1, sessionId: task.primarySessionId, workspaceId: task.workspaceId, taskId: task.id,
        role: 'work', mode: 'new', createdAt: task.createdAt, round: task.round ?? 1,
        status: task.status === 'running' ? 'running' : 'idle',
      })
    }
  }
  const running = options.tasks.find((task) => task.status === 'running')
  if (running !== undefined) {
    await stores.dispatches.put({
      v: 1,
      id: `dispatch_${running.id}`,
      taskId: running.id,
      createdAt: running.createdAt,
      prefilter: { workspaceIds: [], sessionIds: [], scores: {}, truncated: false },
      candidates: [],
      modelSuggestion: '',
      jev: { provider: 'none', endpoint: '', model: '', requestId: 'req', latencyMs: 0, ok: false },
      outcome: 'auto',
      round: 1,
      kind: 'initial',
    })
  }
  await stores.workspaces.replaceAll([{ ...defaultWorkspaceRecord({ id: 'ws-x', name: 'X', path: '/tmp/x' }), allowed: true }])
  const stream = await webServer.invoke('GET', '/commander/state', undefined, { accept: 'text/event-stream' })
  // 等快照 / runtime 水合完成（running 任务首帧后会带 runtime，后续 title 广播走同步 emit 路径）。
  await sleep(30)
  return {
    ctx,
    webServer,
    stores,
    stream,
    entriesCalls: () => entries,
    resetEntries: () => { entries = 0 },
    restoreEnv: () => {
      if (previousWindow === undefined) delete process.env.DSH_COMMANDER_TASK_BROADCAST_WINDOW_MS
      else process.env.DSH_COMMANDER_TASK_BROADCAST_WINDOW_MS = previousWindow
    },
  }
}

test('广播走内存索引：不再触发 tasks 表 entries()（不全量 list），窗口内 leading + trailing 合并且最后状态不丢', async () => {
  const host = await setupHost({
    windowMs: 80,
    tasks: [
      makeTask('t_rev', { status: 'review', primarySessionId: 'sess-rev', assignments: ['sess-rev'] }),
      makeTask('t_rev2', { status: 'review', primarySessionId: 'sess-rev2', assignments: ['sess-rev2'] }),
    ],
  })
  try {
    const truthCounts = countTaskStatuses(host.stores.tasks.list())
    host.resetEntries()
    const taskFrames = (id: string): Frame[] => framesOf(host.stream).filter((frame) => frame.event === 'task.updated' && frame.data?.task?.id === id)
    const changedFrames = (): Frame[] => framesOf(host.stream).filter((frame) => frame.event === 'tasks.changed')

    // leading：窗口内首个变更立即下发。
    host.ctx.emit('session/event', { id: 'sess-rev' }, { type: 'session/title', time: 1, data: { title: '标题A1' } })
    await sleep(20)
    assert.equal(taskFrames('t_rev').length, 1, 'leading frame expected')
    assert.equal(taskFrames('t_rev')[0]!.data?.task?.primarySessionTitle, '标题A1')
    assert.equal(changedFrames().length, 1, 'leading batch carries one tasks.changed')
    assert.deepEqual(changedFrames()[0]!.data?.counts, truthCounts)
    // setup 里外部 store 直写让索引失效一次 → 首次读取重建 1 次（旧实现是 3 次全量 list：title 处理器 1 + emit 2）。
    assert.ok(host.entriesCalls() <= 1, `leading should at most rebuild the index once, got ${host.entriesCalls()}`)
    host.resetEntries()

    // 窗口内：另一任务 + 同任务再次变更 → 合并，不立即发。
    host.ctx.emit('session/event', { id: 'sess-rev2' }, { type: 'session/title', time: 2, data: { title: '标题B1' } })
    host.ctx.emit('session/event', { id: 'sess-rev' }, { type: 'session/title', time: 3, data: { title: '标题A2' } })
    await sleep(20)
    assert.equal(taskFrames('t_rev').length, 1, 'second change inside the window must be coalesced')
    assert.equal(taskFrames('t_rev2').length, 0, 'other task change inside the window must be coalesced')
    assert.equal(changedFrames().length, 1)

    // 窗口结束：trailing 发每个 taskId 的最新视图，再发一次 counts。
    await sleep(140)
    assert.equal(taskFrames('t_rev').length, 2)
    assert.equal(taskFrames('t_rev')[1]!.data?.task?.primarySessionTitle, '标题A2', 'last state must not be lost')
    assert.equal(taskFrames('t_rev2').length, 1)
    assert.equal(taskFrames('t_rev2')[0]!.data?.task?.primarySessionTitle, '标题B1')
    assert.equal(taskFrames('t_rev').some((frame) => frame.data?.task?.primarySessionTitle === '标题A1'), true)
    assert.equal(taskFrames('t_rev').some((frame) => frame.data?.task?.primarySessionTitle === '标题A2'), true)
    assert.equal(changedFrames().length, 2, 'trailing batch carries one tasks.changed for all merged rows')
    assert.deepEqual(changedFrames()[1]!.data?.counts, truthCounts)
    assert.equal(host.entriesCalls(), 0, 'no full tasks.list() during the throttled burst')
  } finally {
    host.restoreEnv()
  }
})

test('turn/end 状态迁移后 tasks.changed 的 counts 与全量 truth 一致（索引增量更新）', async () => {
  const now = Date.now()
  const host = await setupHost({
    windowMs: 60,
    tasks: [
      makeTask('t_run', { status: 'running', primarySessionId: 'sess-run', assignments: ['sess-run'], createdAt: now - 120_000 }),
      makeTask('t_done', { status: 'done' }),
    ],
  })
  try {
    host.ctx.emit('session/event', { id: 'sess-run' }, { type: 'turn/end', time: now, data: { turn: 1 } })
    await sleep(200)
    const frames = framesOf(host.stream)
    const updated = frames.filter((frame) => frame.event === 'task.updated' && frame.data?.task?.id === 't_run').at(-1)
    assert.equal(updated?.data?.task?.status, 'review', 'turn/end should move the task to review')
    const changed = frames.filter((frame) => frame.event === 'tasks.changed').at(-1)
    const truth = countTaskStatuses(host.stores.tasks.list())
    assert.deepEqual(changed?.data?.counts, truth)
    assert.equal(changed?.data?.counts?.review, 1)
    assert.equal(changed?.data?.counts?.running, 0)
    assert.equal(changed?.data?.counts?.done, 1)
  } finally {
    host.restoreEnv()
  }
})

test('依赖状态变化（外部直写）后 task.updated 的依赖派生字段随索引重建正确', async () => {
  const host = await setupHost({
    windowMs: 0,
    tasks: [
      makeTask('t_up', { status: 'review', reportOutcome: 'delivered', reportSummary: { text: '上游已交付', at: 2 } }),
      makeTask('t_down', { status: 'draft', dependsOn: ['t_up'], primarySessionId: 'sess-down', assignments: ['sess-down'] }),
    ],
  })
  try {
    const lastDown = (): Record<string, unknown> | undefined =>
      framesOf(host.stream).filter((frame) => frame.event === 'task.updated' && frame.data?.task?.id === 't_down').at(-1)?.data?.task

    host.ctx.emit('session/event', { id: 'sess-down' }, { type: 'session/title', time: 1, data: { title: '下游任务' } })
    await sleep(20)
    const before = lastDown()
    assert.deepEqual(before?.waitingFor, ['t_up'])
    assert.equal(before?.ready, false)
    assert.equal((before?.dependencyEdges as Array<{ status?: string }>)[0]?.status, 'review')

    // 外部 store 实例直写（绕过 apply 内 store 的订阅）：revision 跳变 → 索引下次读取时重建。
    await host.stores.tasks.update('t_up', (task) => ({ ...task, status: 'done', version: task.version + 1 }))
    host.ctx.emit('session/event', { id: 'sess-down' }, { type: 'session/title', time: 2, data: { title: '下游任务 v2' } })
    await sleep(20)
    const after = lastDown()
    assert.deepEqual(after?.waitingFor, [])
    assert.deepEqual(after?.gatingWaitingFor, [])
    assert.equal(after?.ready, true)
    assert.equal((after?.dependencyEdges as Array<{ status?: string; state?: string }>)[0]?.status, 'done')
    assert.equal((after?.dependencyEdges as Array<{ state?: string }>)[0]?.state, 'done')

    // 归档上游（外部直写）：edgeState 变 cancelled，waitingFor 仍视为已满足。
    await host.stores.tasks.update('t_up', (task) => ({ ...task, status: 'archived', archivedFrom: 'done', archivedAt: 3, version: task.version + 1 }))
    host.ctx.emit('session/event', { id: 'sess-down' }, { type: 'session/title', time: 3, data: { title: '下游任务 v3' } })
    await sleep(20)
    const archived = lastDown()
    assert.deepEqual(archived?.waitingFor, [])
    assert.equal((archived?.dependencyEdges as Array<{ state?: string }>)[0]?.state, 'cancelled')
  } finally {
    host.restoreEnv()
  }
})
