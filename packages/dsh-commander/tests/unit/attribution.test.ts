// 同一工作会话多任务归属：按 prompt/turn 从 requestId → brief → 唯一活跃任务 → link 解析。
import test from 'node:test'
import assert from 'node:assert/strict'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { createStores } from '../../src/host/store/index.ts'
import type { DispatchRecord, TaskRecord } from '../../src/host/schema.ts'
import { findTaskTurn, resolveTurnTask, turnPromptOf } from '../../src/host/trigger/attribution.ts'
import { createFakeStorageDomain } from '../fakes/fakes.ts'

const SESSION = 'session-shared'
const WORKSPACE = 'ws-a'

const taskOf = (id: string, overrides: Partial<TaskRecord> = {}): TaskRecord => ({
  v: 1,
  id,
  title: id,
  goal: '',
  status: 'running',
  workspaceId: WORKSPACE,
  priority: 'normal',
  commandId: '',
  assignments: [SESSION],
  primarySessionId: SESSION,
  acceptance: [],
  timeline: [],
  version: 1,
  createdAt: 1,
  updatedAt: 1,
  lastActivityAt: 1,
  ...overrides,
})

const dispatchOf = (id: string, taskId: string, brief: string, requestId?: string, round = 1): DispatchRecord => ({
  v: 1,
  id,
  taskId,
  createdAt: 10,
  prefilter: { workspaceIds: [WORKSPACE], sessionIds: [SESSION], scores: {}, truncated: false },
  candidates: [],
  modelSuggestion: `${WORKSPACE}/attach`,
  jev: { provider: 'test', endpoint: '', model: '', requestId: requestId ?? '', latencyMs: 0, ok: false },
  outcome: 'confirmed',
  finalTarget: { workspaceId: WORKSPACE, mode: 'attach', sessionId: SESSION },
  round,
  kind: 'initial',
  brief,
  ...(requestId !== undefined ? { requestId } : {}),
})

const events = [
  { seq: 1, type: 'turn/start', data: { turn: 1 } },
  {
    seq: 2,
    type: 'user/message',
    data: {
      source: { kind: 'agent-instructions', form: 'instructions' },
      content: [{ type: 'text', text: '<system-reminder>workspace instructions</system-reminder>' }],
    },
  },
  { seq: 3, type: 'user/message', data: { source: { kind: 'user', rpcId: 'req-a' }, content: [{ type: 'text', text: 'prompt A' }] } },
  { seq: 4, type: 'assistant/message', data: { turn: 1, message: { content: [{ type: 'text', text: 'reply A' }] } } },
  { seq: 5, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
  { seq: 6, type: 'turn/start', data: { turn: 2 } },
  { seq: 7, type: 'user/message', data: { source: { kind: 'user', rpcId: 'req-b' }, content: [{ type: 'text', text: 'prompt B' }] } },
  { seq: 8, type: 'assistant/message', data: { turn: 2, message: { content: [{ type: 'text', text: 'reply B' }] } } },
  { seq: 9, type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } },
]

async function setup(options: { withRequestIds?: boolean } = {}) {
  const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  await stores.tasks.put(taskOf('task_a'))
  await stores.tasks.put(taskOf('task_b'))
  const withRequestIds = options.withRequestIds !== false
  await stores.dispatches.put(dispatchOf('dec_a', 'task_a', 'prompt A', withRequestIds ? 'req-a' : undefined))
  await stores.dispatches.put(dispatchOf('dec_b', 'task_b', 'prompt B', withRequestIds ? 'req-b' : undefined))
  return stores
}

test('turnPromptOf 取 turn/start 之后、下个 turn/start 之前的真实用户 prompt，忽略注入上下文', () => {
  const first = turnPromptOf(events, '1')
  assert.deepEqual(first, { text: 'prompt A', rpcId: 'req-a', seq: 3, turnId: '1' })
  const second = turnPromptOf(events, '2')
  assert.deepEqual(second, { text: 'prompt B', rpcId: 'req-b', seq: 7, turnId: '2' })
})

test('requestId 精确归属：同一会话两个任务各回各的', async () => {
  const stores = await setup()
  // link 被后派覆盖（只存 task_b）
  await stores.sessions.upsert({ v: 1, sessionId: SESSION, workspaceId: WORKSPACE, taskId: 'task_b', role: 'work', mode: 'attach', createdAt: 1, status: 'running' })
  const first = resolveTurnTask({ stores, sessionId: SESSION, events, turnId: '1', linkTaskId: 'task_b' })
  assert.equal(first?.task.id, 'task_a')
  assert.equal(first?.via, 'rpcId')
  const second = resolveTurnTask({ stores, sessionId: SESSION, events, turnId: '2', linkTaskId: 'task_b' })
  assert.equal(second?.task.id, 'task_b')
  assert.equal(second?.via, 'rpcId')
})

test('旧记录无 requestId：退回 brief 原文匹配', async () => {
  const stores = await setup({ withRequestIds: false })
  const first = resolveTurnTask({ stores, sessionId: SESSION, events, turnId: '1', linkTaskId: 'task_b' })
  assert.equal(first?.task.id, 'task_a')
  assert.equal(first?.via, 'brief')
})

test('无 prompt 可匹配且只有一个活跃任务时归给它；多活跃才回退 link', async () => {
  const stores = await setup()
  await stores.tasks.put(taskOf('task_b', { status: 'queued' }))
  const single = resolveTurnTask({ stores, sessionId: SESSION, events: [], turnId: '1', linkTaskId: 'task_b' })
  assert.equal(single?.task.id, 'task_a')
  assert.equal(single?.via, 'single')
  await stores.tasks.put(taskOf('task_b', { status: 'running' }))
  const fallback = resolveTurnTask({ stores, sessionId: SESSION, events: [], turnId: '1', linkTaskId: 'task_b' })
  assert.equal(fallback?.task.id, 'task_b')
  assert.equal(fallback?.via, 'link')
})

test('旧轮次/终态任务不参与归属', async () => {
  const stores = await setup()
  await stores.tasks.put(taskOf('task_a', { status: 'done' }))
  const first = resolveTurnTask({ stores, sessionId: SESSION, events, turnId: '1', linkTaskId: 'task_b' })
  // task_a 已终态，turn 1 的 requestId 命中了也不注入
  assert.equal(first?.task.id, 'task_b')
})

test('findTaskTurn 找回指定任务的最后一轮 prompt/回复/turn；未结束标记 ended=false', async () => {
  const stores = await setup()
  const found = findTaskTurn({ stores, taskId: 'task_a', events })
  assert.equal(found?.turnId, '1')
  assert.equal(found?.seq, 4)
  assert.equal(found?.text, 'reply A')
  assert.equal(found?.ended, true)
  const running = findTaskTurn({ stores, taskId: 'task_a', events: events.filter((event) => event.seq !== 5) })
  assert.equal(running?.ended, false)
  const missing = findTaskTurn({ stores, taskId: 'task_missing', events })
  assert.equal(missing, undefined)
})


test('steer 用户消息不计入 turn prompt，不破坏同一会话多任务归属', async () => {
  const stores = await setup()
  const withSteer = [
    ...events.slice(0, 3),
    {
      seq: 4,
      type: 'user/message',
      data: {
        source: { kind: 'user', commanderSteer: true, actor: 'commander', steerKey: 'steer-key-1', requestId: 'steer-req-1' },
        content: [{ type: 'text', text: '中途补充指令' }],
      },
    },
    ...events.slice(3).map((event) => ({ ...event, seq: (event.seq ?? 0) + 1 })),
  ]
  assert.deepEqual(turnPromptOf(withSteer, '1'), { text: 'prompt A', rpcId: 'req-a', seq: 3, turnId: '1' })
  const resolved = resolveTurnTask({ stores, sessionId: SESSION, events: withSteer, turnId: '1', linkTaskId: 'task_b' })
  assert.equal(resolved?.task.id, 'task_a')
  assert.equal(resolved?.via, 'rpcId')
  assert.equal(findTaskTurn({ stores, taskId: 'task_a', events: withSteer })?.seq, 5)
})
