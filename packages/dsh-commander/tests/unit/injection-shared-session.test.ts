// 同一工作会话多任务：注入归属/排队/去重 + 补投回报（2026-12-03 修复回归）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { createStores } from '../../src/host/store/index.ts'
import type { DispatchRecord, TaskRecord } from '../../src/host/schema.ts'
import { createTurnReplyInjector } from '../../src/host/trigger/injection.ts'
import { createFakeStorageDomain } from '../fakes/fakes.ts'

const SESSION = 'session-shared'
const WORKSPACE = 'ws-a'
const TURN1 = { seq: 9, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } }
const TURN2 = { seq: 19, type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } }

const taskOf = (id: string, overrides: Partial<TaskRecord> = {}): TaskRecord => ({
  v: 1, id, title: id, goal: '', status: 'running', workspaceId: WORKSPACE, priority: 'normal', commandId: '',
  assignments: [SESSION], primarySessionId: SESSION, acceptance: [], timeline: [], version: 1,
  createdAt: 1, updatedAt: 1, lastActivityAt: 1, ...overrides,
})

const dispatchOf = (id: string, taskId: string, brief: string, requestId: string): DispatchRecord => ({
  v: 1, id, taskId, createdAt: 10,
  prefilter: { workspaceIds: [WORKSPACE], sessionIds: [SESSION], scores: {}, truncated: false },
  candidates: [], modelSuggestion: `${WORKSPACE}/attach`,
  jev: { provider: 'test', endpoint: '', model: '', requestId, latencyMs: 0, ok: false },
  outcome: 'confirmed', finalTarget: { workspaceId: WORKSPACE, mode: 'attach', sessionId: SESSION },
  round: 1, kind: 'initial', brief, requestId,
})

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

async function setup(options: { events?: unknown[]; busy?: () => boolean; deliver?: (text: string) => Promise<{ accepted?: boolean }> } = {}) {
  const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  await stores.tasks.put(taskOf('task_a'))
  await stores.tasks.put(taskOf('task_b'))
  await stores.dispatches.put(dispatchOf('dec_a', 'task_a', 'prompt A', 'req-a'))
  await stores.dispatches.put(dispatchOf('dec_b', 'task_b', 'prompt B', 'req-b'))
  // 后派覆盖 link：link 指向 task_b，先派 task_a 不再有 link。
  await stores.sessions.upsert({ v: 1, sessionId: SESSION, workspaceId: WORKSPACE, taskId: 'task_b', role: 'work', mode: 'attach', createdAt: 1, status: 'running' })
  const delivered: Array<{ text: string; taskId: string }> = []
  const injector = createTurnReplyInjector({
    stores,
    deliver: async (text, _requestId, context) => {
      if (options.deliver !== undefined) return options.deliver(text)
      delivered.push({ text, taskId: context.taskId })
      return { accepted: true }
    },
    getSessionEvents: () => options.events ?? events,
    getProjection: () => undefined,
    commanderSessionId: () => 'session-commander',
    ...(options.busy !== undefined ? { isBusy: options.busy } : {}),
    now: () => 1000,
  })
  return { stores, injector, delivered }
}

test('共会话两卡：turn 1 归先派 task_a，turn 2 归后派 task_b（link 只指向 task_b）', async () => {
  const { injector, delivered, stores } = await setup()
  assert.equal((await injector.handle({ id: SESSION }, TURN1)).status, 'injected')
  assert.equal((await injector.handle({ id: SESSION }, TURN2)).status, 'injected')
  assert.deepEqual(delivered.map((item) => item.taskId), ['task_a', 'task_b'])
  assert.match(delivered[0]?.text ?? '', /\[session-reply\] reply A[\s\S]*taskId=task_a sessionId=session-shared turnId=1 seq=3/)
  assert.match(delivered[1]?.text ?? '', /\[session-reply\] reply B[\s\S]*taskId=task_b sessionId=session-shared turnId=2 seq=12/)
  // link 指向 task_b：A 的注入不能写成 B 的 lastInjected
  assert.equal(stores.sessions.list().find((link) => link.sessionId === SESSION)?.lastInjected?.turnId, '2')
})

test('同一任务同 turn 重复事件按 taskId 去重；另一个任务的 turn 不受影响', async () => {
  const { injector, delivered } = await setup()
  assert.equal((await injector.handle({ id: SESSION }, TURN1)).status, 'injected')
  assert.equal((await injector.handle({ id: SESSION }, TURN1)).status, 'deduped')
  assert.equal((await injector.handle({ id: SESSION }, TURN2)).status, 'injected')
  assert.deepEqual(delivered.map((item) => item.taskId), ['task_a', 'task_b'])
  assert.equal(injector.metrics.deduped, 1)
})

test('指挥官忙时同会话两条 turn/end 按 turn 排队，flush 后两条都投递（不合并丢一条）', async () => {
  let busy = true
  const { injector, delivered } = await setup({ busy: () => busy })
  assert.equal((await injector.handle({ id: SESSION }, TURN1)).status, 'skipped')
  assert.equal((await injector.handle({ id: SESSION }, TURN2)).status, 'skipped')
  busy = false
  await injector.flush()
  assert.deepEqual(delivered.map((item) => item.taskId), ['task_a', 'task_b'])
})

test('补投回报：按 taskId 找回最后一轮并重投；重复点击幂等；回合未结束/非 running 拒绝', async () => {
  const { injector, delivered } = await setup()
  const repaired = await injector.repair('task_a')
  assert.equal(repaired.status, 'injected')
  if (repaired.status === 'injected') {
    assert.equal(repaired.turnId, '1')
    assert.equal(repaired.seq, 3)
  }
  assert.match(delivered[0]?.text ?? '', /taskId=task_a/)
  assert.equal((await injector.repair('task_a')).status, 'skipped')
  assert.equal((await injector.repair('task_a').then((result) => result.status === 'skipped' ? result.reason : '')), 'duplicate')

  const running = await setup({ events: events.filter((event) => event.seq !== 9) })
  const pending = await running.injector.repair('task_a')
  assert.equal(pending.status, 'skipped')
  if (pending.status === 'skipped') assert.equal(pending.reason, 'turn_running')

  const review = await setup()
  const task = review.stores.tasks.get('task_a')
  assert.ok(task !== undefined)
  await review.stores.tasks.put({ ...task, status: 'review', version: task.version + 1 })
  const notRunning = await review.injector.repair('task_a')
  assert.equal(notRunning.status, 'skipped')
  if (notRunning.status === 'skipped') assert.equal(notRunning.reason, 'not_running')
})

test('补投回报投递失败返回 delivery_failed，且不写去重（允许重试）', async () => {
  const { injector } = await setup({
    deliver: async () => {
      throw new Error('commander offline')
    },
  })
  const result = await injector.repair('task_a')
  assert.equal(result.status, 'skipped')
  if (result.status === 'skipped') assert.equal(result.reason, 'delivery_failed')
  // 恢复后仍可补投（未把失败当成功去重）
  const { injector: retry, delivered } = await setup()
  assert.equal((await retry.repair('task_a')).status, 'injected')
  assert.equal(delivered.length, 1)
})
