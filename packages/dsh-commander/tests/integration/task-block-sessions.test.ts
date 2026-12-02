// block 必须同步停止工作会话（2026-12-02 用户拍板：block 默认停；keepSession 只标注；manual block 只能 recover）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createCommanderTools } from '../../src/host/tools/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { createFakeAgent, createFakeCtx, createFakeSessionController, createFakeStorageDomain } from '../fakes/fakes.ts'
import { handleWorkSessionEvent } from '../../src/host/trigger/status.ts'
import type { SessionLinkRecord, TaskRecord } from '../../src/host/schema.ts'

const baseTask = (overrides: Partial<TaskRecord> = {}): TaskRecord => ({
  v: 1,
  id: 'task_block',
  title: 'T',
  goal: 'G',
  status: 'running',
  workspaceId: 'ws',
  priority: 'normal',
  commandId: '',
  assignments: ['s1'],
  primarySessionId: 's1',
  acceptance: [],
  timeline: [{ at: 1, type: 'created', text: 'created' }],
  version: 1,
  createdAt: 1,
  updatedAt: 1,
  lastActivityAt: 1,
  ...overrides,
})

async function setup(options: {
  task?: Partial<TaskRecord>
  linkStatus?: SessionLinkRecord['status']
  cancel?: (sessionId: string) => Promise<unknown>
} = {}) {
  const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  const task = baseTask(options.task)
  await stores.tasks.put(task)
  const linkStatus = options.linkStatus ?? (task.status === 'queued' ? 'queued' : 'running')
  await stores.sessions.upsert({
    v: 1, sessionId: task.primarySessionId ?? 's1', workspaceId: task.workspaceId, taskId: task.id,
    role: 'work', mode: 'new', createdAt: 1, status: linkStatus,
  })
  const controller = createFakeSessionController()
  const cancelCalls: string[] = []
  controller.cancel = async (request: { sessionId: string }) => {
    cancelCalls.push(request.sessionId)
    return options.cancel === undefined ? ({ accepted: true } as never) : options.cancel(request.sessionId) as never
  }
  const ctx = createFakeCtx({
    services: {
      sessionController: controller,
      sessions: { get: async (sessionId: string) => ({ id: sessionId, events: [{ seq: 1, type: 'turn/end', time: 1, data: { turn: 1 } }] }) },
      workspaceRegistry: { list: async () => [], get: async () => undefined },
    },
  })
  const tools = createCommanderTools({
    ctx: ctx as never,
    stores,
    dispatchService: {
      dispatchTask: async () => ({ status: 'rejected' as const, code: 'x', message: 'x' }),
      currentPending: () => null,
      prune: () => 0,
      decisions: {} as never,
    },
    commanderSessionId: () => 'session-commander',
    now: () => 500,
  })
  await tools.prepare()
  const specs = tools.specs() as Record<string, { execute: (args: unknown, exec: unknown) => Promise<unknown> }>
  const exec = { agent: createFakeAgent({ sessionId: 'session-commander' }), signal: { throwIfAborted: () => undefined } }
  return { stores, tools, specs, exec, controller, cancelCalls, ctx }
}

test('block × running：先 cancel 会话，再写 blocked(manual)，timeline 记录停止数，link 收敛 idle', async () => {
  const { stores, tools, specs, exec, cancelCalls } = await setup()
  const result = (await specs.commander_task_update.execute({ taskId: 'task_block', expectedRevision: 1, action: 'block', reason: '给同仓库任务让路' }, exec)) as { status: string; version: number }
  assert.equal(result.status, 'blocked')
  assert.deepEqual(cancelCalls, ['s1'])
  const task = stores.tasks.get('task_block')
  assert.equal(task?.status, 'blocked')
  assert.equal(task?.block?.code, 'manual')
  assert.equal(task?.block?.reason, '给同仓库任务让路')
  assert.equal(task?.version, 2)
  assert.equal(stores.sessions.list().find((item) => item.sessionId === 's1')?.status, 'idle')
  assert.match(task?.timeline.at(-1)?.text ?? '', /指挥官标记受阻：给同仓库任务让路；已停止 1 个关联会话/)
  tools.dispose()
})

test('block × queued：同样先 cancel，再写 blocked', async () => {
  const { stores, tools, specs, exec, cancelCalls } = await setup({ task: { status: 'queued' }, linkStatus: 'queued' })
  const result = (await specs.commander_task_update.execute({ taskId: 'task_block', expectedRevision: 1, action: 'block', reason: '排队任务让路' }, exec)) as { status: string }
  assert.equal(result.status, 'blocked')
  assert.deepEqual(cancelCalls, ['s1'])
  assert.equal(stores.tasks.get('task_block')?.status, 'blocked')
  assert.equal(stores.sessions.list().find((item) => item.sessionId === 's1')?.status, 'idle')
  tools.dispose()
})

test('block stop 失败：返回 delivery_failed，任务状态/版本/block/link 都不变', async () => {
  const { stores, tools, specs, exec } = await setup({ cancel: async () => { throw new Error('permission denied') } })
  const result = (await specs.commander_task_update.execute({ taskId: 'task_block', expectedRevision: 1, action: 'block', reason: '让路' }, exec)) as { ok: boolean; code: string; message: string }
  assert.equal(result.ok, false)
  assert.equal(result.code, 'delivery_failed')
  assert.match(result.message, /s1/)
  const task = stores.tasks.get('task_block')
  assert.equal(task?.status, 'running')
  assert.equal(task?.version, 1)
  assert.equal(task?.block, undefined)
  assert.equal(stores.sessions.list().find((item) => item.sessionId === 's1')?.status, 'running')
  tools.dispose()
})

test('block keepSession：只标注，不 cancel，link 保持 running', async () => {
  const { stores, tools, specs, exec, cancelCalls } = await setup()
  const result = (await specs.commander_task_update.execute({ taskId: 'task_block', expectedRevision: 1, action: 'block', reason: '等审批', keepSession: true }, exec)) as { status: string }
  assert.equal(result.status, 'blocked')
  assert.deepEqual(cancelCalls, [])
  const task = stores.tasks.get('task_block')
  assert.equal(task?.block?.code, 'manual')
  assert.match(task?.timeline.at(-1)?.text ?? '', /（保留会话）/)
  assert.equal(stores.sessions.list().find((item) => item.sessionId === 's1')?.status, 'running')
  tools.dispose()
})

test('manual block 不被 turn/start 复活；机器 block(report_blocked) 仍自动恢复', async () => {
  const manual = await setup()
  await manual.specs.commander_task_update.execute({ taskId: 'task_block', expectedRevision: 1, action: 'block', reason: '让路' }, manual.exec)
  const handled = await handleWorkSessionEvent({ ctx: manual.ctx as never, stores: manual.stores }, 's1', { type: 'turn/start', time: 900 })
  assert.equal(manual.stores.tasks.get('task_block')?.status, 'blocked')
  assert.equal(manual.stores.tasks.get('task_block')?.block?.code, 'manual')
  assert.equal(handled?.status, 'queued') // 不谎报 running
  manual.tools.dispose()

  const machine = await setup({ task: { status: 'blocked', block: { reason: '等审批', code: 'report_blocked', since: 1 } } })
  await handleWorkSessionEvent({ ctx: machine.ctx as never, stores: machine.stores }, 's1', { type: 'turn/start', time: 901 })
  const revived = machine.stores.tasks.get('task_block')
  assert.equal(revived?.status, 'running')
  assert.equal(revived?.block, undefined)
  machine.tools.dispose()
})

test('recover→running 只改状态：清 block，不取消/不投递会话', async () => {
  const { stores, tools, specs, exec, controller, cancelCalls } = await setup()
  await specs.commander_task_update.execute({ taskId: 'task_block', expectedRevision: 1, action: 'block', reason: '让路' }, exec)
  const recovered = (await specs.commander_task_update.execute({ taskId: 'task_block', expectedRevision: 2, action: 'recover', recoverTo: 'running' }, exec)) as { status: string; version: number }
  assert.equal(recovered.status, 'running')
  assert.equal(recovered.version, 3)
  assert.equal(stores.tasks.get('task_block')?.block, undefined)
  assert.deepEqual(cancelCalls, ['s1']) // 只有 block 那一次 stop，recover 不再动会话
  assert.equal(controller.prompts.length, 0)
  tools.dispose()
})

test('report(blocked) 同样先停会话，再写 blocked(report_blocked)', async () => {
  const { stores, tools, specs, exec, cancelCalls } = await setup()
  const result = (await specs.commander_task_report.execute({
    taskId: 'task_block', sessionId: 's1', seqFrom: 1, seqTo: 1, outcome: 'blocked', acceptance: [], summary: '等外部依赖',
  }, exec)) as { status: string }
  assert.equal(result.status, 'blocked')
  assert.deepEqual(cancelCalls, ['s1'])
  const task = stores.tasks.get('task_block')
  assert.equal(task?.block?.code, 'report_blocked')
  assert.equal(stores.sessions.list().find((item) => item.sessionId === 's1')?.status, 'idle')
  assert.match(task?.timeline.at(-1)?.text ?? '', /已停止 1 个关联会话/)
  tools.dispose()
})

test('report(blocked) stop 失败：返回 delivery_failed，不写 blocked/report', async () => {
  const { stores, tools, specs, exec } = await setup({ cancel: async () => { throw new Error('cancel unavailable') } })
  const result = (await specs.commander_task_report.execute({
    taskId: 'task_block', sessionId: 's1', seqFrom: 1, seqTo: 1, outcome: 'blocked', acceptance: [], summary: '等外部依赖',
  }, exec)) as { ok: boolean; code: string }
  assert.equal(result.ok, false)
  assert.equal(result.code, 'delivery_failed')
  const task = stores.tasks.get('task_block')
  assert.equal(task?.status, 'running')
  assert.equal(task?.block, undefined)
  assert.equal(task?.reportSummary, undefined)
  tools.dispose()
})
