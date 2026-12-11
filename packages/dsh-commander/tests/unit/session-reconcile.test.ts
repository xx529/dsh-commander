// 会话停止/消失后的 running 兜底（review + reportPending）。
// 覆盖：dead session、live idle、live running、宽限窗口、queued 不动、disposed 事件触发。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { createFakeCtx, createFakeStorageDomain } from '../fakes/fakes.ts'
import type { SessionLinkRecord, TaskRecord } from '../../src/host/schema.ts'
import type { SessionStoppedView } from '../../src/host/tasks/session-stopped-notice.ts'
import {
  createSessionReconciler,
  reconcileRunningTask,
  reconcileRunningTasks,
  type SessionReconcileDeps,
} from '../../src/host/tasks/session-reconcile.ts'

const SESSION = 's-work'
const WS = 'ws-a'

const taskOf = (overrides: Partial<TaskRecord> = {}): TaskRecord => ({
  v: 1, id: 'task_a', title: 'T', goal: 'G', status: 'running', workspaceId: WS, priority: 'normal', commandId: '',
  primarySessionId: SESSION, assignments: [SESSION], acceptance: [], timeline: [{ at: 1, type: 'created', text: 'created' }],
  version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1, statusEnteredAt: 1, ...overrides,
})

const linkOf = (taskId: string): SessionLinkRecord => ({
  v: 1, sessionId: SESSION, workspaceId: WS, taskId, role: 'work', mode: 'new', createdAt: 1, status: 'running',
})

const turnStart = { seq: 1, type: 'turn/start', time: 2_000, data: { turn: 1 } }
const turnEnd = { seq: 2, type: 'turn/end', time: 3_000, data: { turn: 1, reason: { kind: 'aborted', reason: { kind: 'user' } } } }

async function setup(task: TaskRecord) {
  const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  await stores.tasks.put(task)
  await stores.sessions.upsert(linkOf(task.id))
  const ctx = createFakeCtx()
  const changed: TaskRecord[] = []
  const deps = (overrides: Partial<SessionReconcileDeps> = {}): SessionReconcileDeps => ({
    ctx: ctx as never,
    stores,
    now: () => 100_000,
    isSessionLive: async () => false,
    readEvents: async () => [turnStart, turnEnd],
    agentStatus: () => ({ available: true, status: 'idle' }),
    onTaskChanged: (row) => changed.push(row),
    ...overrides,
  })
  return { stores, ctx, changed, deps }
}

test('会话不 live：running → review + reportPending，link idle，时间线注明未收到 turn/end', async () => {
  const { stores, changed, deps } = await setup(taskOf())
  const result = await reconcileRunningTask(deps(), 'task_a', 'periodic')
  assert.equal(result.outcome, 'reviewed')
  const task = stores.tasks.get('task_a')
  assert.equal(task?.status, 'review')
  assert.equal(task?.reportPending?.sessionId, SESSION)
  assert.equal(task?.statusEnteredAt, 100_000)
  assert.match(task?.timeline.at(-1)?.text ?? '', /工作会话已停止（未收到回合结束事件）/u)
  assert.equal(task?.timeline.at(-1)?.type, 'report')
  assert.equal(stores.sessions.list().find((item) => item.sessionId === SESSION)?.status, 'idle')
  assert.equal(changed.at(-1)?.status, 'review')
})

test('会话 live 且 Agent 正在跑 / turn 未结束：不误推进', async () => {
  const { stores, deps } = await setup(taskOf())
  const liveRunning = await reconcileRunningTask(deps({
    isSessionLive: async () => true,
    readEvents: async () => [turnStart],
    agentStatus: () => ({ available: true, status: 'running' }),
  }), 'task_a', 'manual')
  assert.equal(liveRunning.outcome, 'skipped')
  assert.equal(stores.tasks.get('task_a')?.status, 'running')

  const liveIdleOpenTurn = await reconcileRunningTask(deps({
    isSessionLive: async () => true,
    readEvents: async () => [turnStart],
    agentStatus: () => ({ available: true, status: 'idle' }),
  }), 'task_a', 'manual')
  assert.equal(liveIdleOpenTurn.outcome, 'skipped')
  assert.equal(stores.tasks.get('task_a')?.status, 'running')
})

test('会话 live 但 Agent 已 idle 且本轮 turn 已结束：补 review（recover 到 running 的死角）', async () => {
  const { stores, deps } = await setup(taskOf())
  const result = await reconcileRunningTask(deps({
    isSessionLive: async () => true,
    readEvents: async () => [turnStart, turnEnd],
    agentStatus: () => ({ available: true, status: 'idle' }),
  }), 'task_a', 'manual')
  assert.equal(result.outcome, 'reviewed')
  assert.equal(stores.tasks.get('task_a')?.status, 'review')
  assert.equal(stores.tasks.get('task_a')?.reportPending?.sessionId, SESSION)
})

test('live 但事件读不到：保守跳过', async () => {
  const { stores, deps } = await setup(taskOf())
  const result = await reconcileRunningTask(deps({
    isSessionLive: async () => true,
    readEvents: async () => { throw new Error('read failed') },
    agentStatus: () => ({ available: false }),
  }), 'task_a', 'manual')
  assert.equal(result.outcome, 'skipped')
  assert.equal(stores.tasks.get('task_a')?.status, 'running')
})

test('宽限窗口内不推进（避免与 turn/start|turn/end 竞态）', async () => {
  const { stores, deps } = await setup(taskOf({ statusEnteredAt: 99_000 }))
  const result = await reconcileRunningTask(deps({ graceMs: 15_000 }), 'task_a', 'periodic')
  assert.equal(result.outcome, 'skipped')
  assert.equal(stores.tasks.get('task_a')?.status, 'running')
})

test('queued 不在本兜底范围（没有 turn 可补 review）', async () => {
  const { stores, deps } = await setup(taskOf({ status: 'queued' }))
  const unbound = await reconcileRunningTask(deps(), 'task_a', 'periodic')
  assert.equal(unbound.outcome, 'skipped')
  assert.equal(stores.tasks.get('task_a')?.status, 'queued')
})

test('批量对账只推进已停止的卡，健康的卡保持 running', async () => {
  const { stores, deps } = await setup(taskOf())
  await stores.tasks.put(taskOf({ id: 'task_b', primarySessionId: 's-other', assignments: ['s-other'] }))
  const summary = await reconcileRunningTasks(deps({
    isSessionLive: async (_ctx, sessionId) => sessionId === 's-other',
    readEvents: async () => [turnStart],
    agentStatus: (sessionId) => sessionId === 's-other' ? { available: true, status: 'running' } : { available: true, status: 'idle' },
  }), 'periodic')
  assert.deepEqual(summary.reviewed, ['task_a'])
  assert.equal(stores.tasks.get('task_a')?.status, 'review')
  assert.equal(stores.tasks.get('task_b')?.status, 'running')
})

test('session/disposed 事件触发对账（延迟一拍）', async () => {
  const { stores, ctx, deps } = await setup(taskOf())
  const reconciler = createSessionReconciler({ ...deps(), eventDelayMs: 0, startupDelayMs: -1, intervalMs: 0 })
  const dispose = reconciler.attach()
  try {
    ctx.emit('session/disposed', { id: SESSION })
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.equal(stores.tasks.get('task_a')?.status, 'review')
  } finally {
    dispose()
    reconciler.dispose()
  }
})

test('补 review 后恰好通知一次：带迁移后的 review 记录、reason 与本轮事件', async () => {
  const { stores, deps } = await setup(taskOf())
  const notices: SessionStoppedView[] = []
  const result = await reconcileRunningTask(deps({
    notifyStopped: (view) => { notices.push(view) },
  }), 'task_a', 'disposed')
  assert.equal(result.outcome, 'reviewed')
  assert.equal(notices.length, 1)
  const view = notices[0] as SessionStoppedView
  assert.equal(view.task.status, 'review')
  assert.equal(view.task.reportPending?.sessionId, SESSION)
  assert.equal(view.sessionId, SESSION)
  assert.equal(view.reason, 'disposed')
  assert.equal(view.events.length, 2)
  assert.equal(view.roundStartAt, 1)
  assert.equal(stores.tasks.get('task_a')?.version, view.task.version)
})

test('重复对账不重复通知：第二次已不是 running，直接跳过', async () => {
  const { deps } = await setup(taskOf())
  const notices: SessionStoppedView[] = []
  await reconcileRunningTask(deps({ notifyStopped: (view) => { notices.push(view) } }), 'task_a', 'disposed')
  const again = await reconcileRunningTask(deps({ notifyStopped: (view) => { notices.push(view) } }), 'task_a', 'periodic')
  assert.equal(again.outcome, 'skipped')
  assert.equal(notices.length, 1)
})

test('看板暂停（blocked）不触发停止通知', async () => {
  const { deps } = await setup(taskOf({ status: 'blocked' }))
  const notices: SessionStoppedView[] = []
  const result = await reconcileRunningTask(deps({ notifyStopped: (view) => { notices.push(view) } }), 'task_a', 'periodic')
  assert.equal(result.outcome, 'skipped')
  assert.equal(notices.length, 0)
})

test('通知抛错不回滚对账，只记 warn', async () => {
  const { stores, deps } = await setup(taskOf())
  const warnings: string[] = []
  const result = await reconcileRunningTask(deps({
    onWarn: (message) => warnings.push(message),
    notifyStopped: () => { throw new Error('delivery exploded') },
  }), 'task_a', 'disposed')
  assert.equal(result.outcome, 'reviewed')
  assert.equal(stores.tasks.get('task_a')?.status, 'review')
  assert.equal(warnings.length, 1)
  assert.match(warnings[0] ?? '', /session reconcile notice failed/u)
})
