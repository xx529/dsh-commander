// 回合结束自动进待验收 +「待报」子态（docs/architecture/auto-review-contract-patch.md）。
// 覆盖：turn/end 触发 running→review+reportPending、共用会话按 turn 归属、queued/blocked/review 不动、
// accept 清标记；report 的接收规则在 report-tool.test.ts。
import test from 'node:test'
import assert from 'node:assert/strict'
import { handleWorkSessionEvent } from '../../src/host/trigger/status.ts'
import { performAccept } from '../../src/host/tasks/actions.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { createFakeCtx, createFakeStorageDomain } from '../fakes/fakes.ts'
import type { DispatchRecord, SessionLinkRecord, TaskRecord } from '../../src/host/schema.ts'

const WS = 'ws-a'
const SESSION = 'session-work'

const taskOf = (id: string, overrides: Partial<TaskRecord> = {}): TaskRecord => ({
  v: 1, id, title: id, goal: 'goal', status: 'running', workspaceId: WS, priority: 'normal', commandId: '',
  assignments: [SESSION], primarySessionId: SESSION, acceptance: [], timeline: [{ at: 1, type: 'created', text: 'created' }],
  version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1, ...overrides,
})

const linkOf = (taskId: string, overrides: Partial<SessionLinkRecord> = {}): SessionLinkRecord => ({
  v: 1, sessionId: SESSION, workspaceId: WS, taskId, role: 'work', mode: 'attach', createdAt: 1, round: 1, status: 'running', ...overrides,
})

const dispatchOf = (id: string, taskId: string, requestId: string): DispatchRecord => ({
  v: 1, id, taskId, createdAt: 10,
  prefilter: { workspaceIds: [WS], sessionIds: [SESSION], scores: {}, truncated: false },
  candidates: [], modelSuggestion: `${WS}/attach`,
  jev: { provider: 'test', endpoint: '', model: '', requestId, latencyMs: 0, ok: false },
  outcome: 'confirmed', finalTarget: { workspaceId: WS, mode: 'attach', sessionId: SESSION },
  round: 1, kind: 'initial', brief: `prompt ${taskId}`, requestId,
})

async function setup(tasks: TaskRecord[], options: { events?: unknown[]; linkTaskId?: string } = {}) {
  const storage = createFakeStorageDomain()
  const stores = createStores(await storage.open(commanderDomainSpec))
  for (const task of tasks) await stores.tasks.put(task)
  const linkTaskId = options.linkTaskId ?? (tasks[tasks.length - 1]?.id ?? '')
  if (linkTaskId !== '') await stores.sessions.upsert(linkOf(linkTaskId))
  const events = options.events ?? []
  const ctx = createFakeCtx({
    services: {
      sessions: { get: async (sessionId: string) => (sessionId === SESSION ? { id: sessionId, events } : undefined) },
    },
  })
  const changed: TaskRecord[] = []
  return { stores, ctx, changed, deps: { ctx: ctx as never, stores, now: () => 9_000, onTaskChanged: (task: TaskRecord) => changed.push(task) } }
}

const turnEnd = (seq: number, turn: number) => ({ seq, type: 'turn/end', time: 2_000, data: { turn, reason: { kind: 'completed' } } })

test('turn/end 让 running 任务自动进待验收并打「待报」，链接置 idle', async () => {
  const { stores, deps, changed } = await setup([taskOf('task_a')])
  const result = await handleWorkSessionEvent(deps, SESSION, turnEnd(9, 1))
  assert.equal(result?.status, 'review')
  const task = stores.tasks.get('task_a')
  assert.equal(task?.status, 'review')
  assert.equal(task?.statusEnteredAt, 2_000) // 迁移时刻 = turn/end 事件时间
  assert.equal(task?.reportPending?.since, 2_000) // turn/end 事件时间
  assert.equal(task?.reportPending?.sessionId, SESSION)
  assert.match(task?.timeline.at(-1)?.text ?? '', /回合结束，自动进入待验收/u)
  assert.equal(task?.timeline.at(-1)?.type, 'report')
  assert.equal(stores.sessions.list().find((link) => link.sessionId === SESSION)?.status, 'idle')
  assert.equal(changed.at(-1)?.status, 'review')
})

test('queued / blocked 任务收到 turn/end 不自动进待验收', async () => {
  const queued = await setup([taskOf('task_q', { status: 'queued' })])
  await handleWorkSessionEvent(queued.deps, SESSION, turnEnd(9, 1))
  assert.equal(queued.stores.tasks.get('task_q')?.status, 'queued')
  assert.equal(queued.stores.tasks.get('task_q')?.reportPending, undefined)

  const blocked = await setup([taskOf('task_b', { status: 'blocked', block: { reason: '等待外部', code: 'manual', since: 2 } })])
  await handleWorkSessionEvent(blocked.deps, SESSION, turnEnd(9, 1))
  assert.equal(blocked.stores.tasks.get('task_b')?.status, 'blocked')
  assert.equal(blocked.stores.tasks.get('task_b')?.reportPending, undefined)
})

test('已在待验收的任务收到 turn/end 不重复迁移、不补待报标记', async () => {
  const acceptance = [{ id: 'acc_1', text: 'A', source: 'commander' as const, state: 'evidence_present' as const }]
  const { stores, deps } = await setup([taskOf('task_r', { status: 'review', acceptance })])
  const result = await handleWorkSessionEvent(deps, SESSION, turnEnd(9, 1))
  assert.equal(result?.status, 'review')
  assert.equal(stores.tasks.get('task_r')?.reportPending, undefined)
  assert.equal(stores.tasks.get('task_r')?.acceptance.length, 1)
})

test('共用会话按 turn 归属：turn 1 归 task_a、turn 2 归 task_b，不把 A 的回合记到 link 上', async () => {
  const events = [
    { seq: 1, type: 'turn/start', data: { turn: 1 } },
    { seq: 2, type: 'user/message', data: { source: { kind: 'user', rpcId: 'req-a' }, content: [{ type: 'text', text: 'prompt A' }] } },
    { seq: 3, type: 'assistant/message', data: { turn: 1, message: { content: [{ type: 'text', text: 'reply A' }] } } },
    { seq: 9, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
    { seq: 10, type: 'turn/start', data: { turn: 2 } },
    { seq: 11, type: 'user/message', data: { source: { kind: 'user', rpcId: 'req-b' }, content: [{ type: 'text', text: 'prompt B' }] } },
    { seq: 12, type: 'assistant/message', data: { turn: 2, message: { content: [{ type: 'text', text: 'reply B' }] } } },
    { seq: 19, type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } },
  ]
  const taskA = taskOf('task_a', { assignments: [SESSION] })
  const taskB = taskOf('task_b', { assignments: [SESSION] })
  const { stores, deps } = await setup([taskA, taskB], { events, linkTaskId: 'task_b' })
  await stores.dispatches.put(dispatchOf('dec_a', 'task_a', 'req-a'))
  await stores.dispatches.put(dispatchOf('dec_b', 'task_b', 'req-b'))

  await handleWorkSessionEvent(deps, SESSION, turnEnd(9, 1))
  assert.equal(stores.tasks.get('task_a')?.status, 'review')
  assert.equal(stores.tasks.get('task_a')?.reportPending?.sessionId, SESSION)
  assert.equal(stores.tasks.get('task_b')?.status, 'running')

  await handleWorkSessionEvent(deps, SESSION, turnEnd(19, 2))
  assert.equal(stores.tasks.get('task_b')?.status, 'review')
  assert.equal(stores.tasks.get('task_b')?.reportPending !== undefined, true)
})

test('待报任务被人直接验收：review→done 清标记，时间线注明报告未整理', async () => {
  const { stores } = await setup([taskOf('task_a', { status: 'review', reportPending: { since: 5, sessionId: SESSION } })])
  const result = await performAccept({ stores, now: () => 12_000 }, 'task_a', { note: '先手工验收' })
  assert.equal(result.ok, true)
  const task = stores.tasks.get('task_a')
  assert.equal(task?.status, 'done')
  assert.equal(task?.reportPending, undefined)
  assert.match(task?.timeline.at(-1)?.text ?? '', /报告未整理即验收/u)
  assert.equal(task?.acceptNote?.text, '先手工验收')
})
