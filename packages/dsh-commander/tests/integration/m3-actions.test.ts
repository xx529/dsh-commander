// M3 人专用路由：accept（review→done）/ rework（先 prompt 成功才 review→running；失败 502 不改状态）；
// 快照 workSessions + metrics 字段。
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
import { commanderDomainSpec } from '../../src/host/domain.ts'
import type { TaskRecord } from '../../src/host/schema.ts'
import { createFakeAgents, createFakeCtx, createFakeSessionController, createFakeStorageDomain, createFakeWebServer, createFakeWorkspaceRegistry } from '../fakes/fakes.ts'

async function setup() {
  const storage = createFakeStorageDomain()
  const webServer = createFakeWebServer()
  const controller = createFakeSessionController()
  const agents = createFakeAgents()
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer,
      sessionController: controller,
      agents,
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-a', name: 'A', path: '/tmp/a', sessionIds: ['session-work-1'] }]),
      sessions: { get: async (sessionId: string) => ({ id: sessionId, events: [
        { seq: 1 },
        { seq: 5, type: 'assistant/message', data: { turn: 3, message: { content: [{ type: 'text', text: '工作完成，证据见 commit。' }] } } },
        { seq: 10 },
      ] }) },
    },
  })
  await apply(ctx)
  const stores = createStores(await storage.open(commanderDomainSpec))
  return { webServer, controller, agents, stores, ctx }
}

function seedReview(stores: ReturnType<typeof createStores>, overrides: Partial<TaskRecord> = {}): void {
  void stores.tasks.put({
    v: 1, id: 'task_m3_1', title: 'M3 任务', goal: '闭环验证', status: 'review', workspaceId: 'ws-a', priority: 'normal',
    commandId: '', primarySessionId: 'session-work-1', assignments: ['session-work-1'], acceptance: [{ id: 'acc_1', text: 'A', source: 'commander', state: 'evidence_present' }],
    timeline: [{ at: 1, type: 'created', text: 'created' }], version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1, ...overrides,
  })
}

test('POST accept: review→done（timeline accept），重复幂等；非 review 409', async () => {
  const host = await setup()
  seedReview(host.stores)
  const accepted = await host.webServer.invoke('POST', '/commander/tasks/task_m3_1/accept', {})
  assert.equal(accepted.status, 200)
  const body = accepted.body as { ok: boolean; task: { status: string; statusEnteredAt?: number; timeline: Array<{ type: string }> }; duplicate: boolean }
  assert.equal(body.task.status, 'done')
  // 人专用动作的响应也带上列内排序键（Client upsertTask 整行覆盖时不会丢字段）。
  assert.equal(typeof body.task.statusEnteredAt, 'number')
  assert.ok(body.task.timeline.some((item) => item.type === 'accept'))
  const again = await host.webServer.invoke('POST', '/commander/tasks/task_m3_1/accept', {})
  assert.equal(again.status, 200)
  assert.equal((again.body as { duplicate: boolean }).duplicate, true)
  await host.stores.tasks.put({ ...(host.stores.tasks.get('task_m3_1') as TaskRecord), status: 'running', version: (host.stores.tasks.get('task_m3_1') as TaskRecord).version + 1 })
  const conflict = await host.webServer.invoke('POST', '/commander/tasks/task_m3_1/accept', {})
  assert.equal(conflict.status, 409)
  assert.equal((conflict.body as { code: string }).code, 'conflict')
})

test('POST accept: review 无 acceptance（历史脏数据）→ 仍可验收，timeline 注明无验收项', async () => {
  const host = await setup()
  seedReview(host.stores, { acceptance: [] })
  const response = await host.webServer.invoke('POST', '/commander/tasks/task_m3_1/accept', {})
  assert.equal(response.status, 200)
  const body = response.body as { task: { status: string; timeline: Array<{ type: string; text: string }> } }
  assert.equal(body.task.status, 'done')
  assert.ok(body.task.timeline.some((item) => item.type === 'accept' && item.text.includes('无验收项')))
})

test('POST continue: 写批注+timeline，状态保持 review，通知指挥官（不直接 prompt 工作会话）', async () => {
  const host = await setup()
  // 绑定指挥官后 requestContinue 才能投递上下文消息
  const bound = await host.webServer.invoke('POST', '/commander/binding', { mode: 'new', cwd: '/tmp/commander-ws', requestId: 'req_m3_bind_continue' })
  assert.equal(bound.status, 200)
  const agent = host.agents.add(host.controller.nextSessionId)
  seedReview(host.stores)
  const response = await host.webServer.invoke('POST', '/commander/tasks/task_m3_1/continue', { comment: '边界用例没覆盖', requestId: 'req_m3_continue_1' })
  assert.equal(response.status, 200)
  const body = response.body as { task: { status: string; pendingInstruction?: { text: string }; timeline: Array<{ type: string }> }; notified: boolean; duplicate: boolean }
  assert.equal(body.task.status, 'review')
  assert.equal(body.task.pendingInstruction?.text, '边界用例没覆盖')
  assert.ok(body.task.timeline.some((item) => item.type === 'continue_request'))
  assert.equal(body.notified, true)
  assert.equal(body.duplicate, false)
  // 只给指挥官发上下文消息（自定义 source），不再直接 prompt 原工作会话或写用户消息
  const injected = agent.followups.find((item) => String((item.content as Array<{ text: string }>)[0]?.text ?? '').includes('[task-continue]')) as
    | { content: Array<{ text: string }>; source: Record<string, unknown> }
    | undefined
  assert.notEqual(injected, undefined)
  assert.equal(injected?.source.kind, 'commander-task-continue')
  assert.equal(injected?.source.form, 'notice')
  assert.equal(injected?.source.previewTitle, '任务续派 · M3 任务')
  // 轮次锚点 metadata：续派请求是给下一轮的降级定位目标。
  assert.equal(injected?.source.anchorKind, 'continue')
  assert.equal(injected?.source.taskId, 'task_m3_1')
  assert.equal(injected?.source.round, 2)
  const text = String(injected?.content[0]?.text ?? '')
  assert.match(text, /边界用例没覆盖/)
  assert.match(text, /task_m3_1/)
  assert.match(text, /^<system-reminder>/)
  assert.equal(host.controller.prompts.length, 0)
  assert.equal(agent.followups.some((item) => String((item.content as Array<{ text: string }>)[0]?.text ?? '').includes('上一轮验收未通过')), false)
})

test('POST continue: 指挥官不可投递 → 502 delivery_failed，状态保持 review 且批注保留', async () => {
  const host = await setup()
  seedReview(host.stores)
  const response = await host.webServer.invoke('POST', '/commander/tasks/task_m3_1/rework', { comment: 'x' })
  assert.equal(response.status, 502)
  assert.equal((response.body as { code: string }).code, 'delivery_failed')
  const task = host.stores.tasks.get('task_m3_1')
  assert.equal(task?.status, 'review')
  assert.equal(task?.pendingInstruction?.text, 'x')
})

test('state: workSessions + metrics 字段存在（M3 快照增补）', async () => {
  const host = await setup()
  seedReview(host.stores)
  await host.stores.sessions.upsert({ v: 1, sessionId: 'session-work-1', workspaceId: 'ws-a', taskId: 'task_m3_1', role: 'work', mode: 'new', createdAt: 1, status: 'running' })
  const state = await host.webServer.invoke('GET', '/commander/state')
  assert.equal(state.status, 200)
  const body = state.body as { workSessions: Array<{ sessionId: string; taskId: string }>; metrics: Record<string, unknown> }
  assert.deepEqual(body.workSessions, [{ sessionId: 'session-work-1', taskId: 'task_m3_1' }])
  for (const key of ['injections', 'deduped', 'pendingSkipped', 'injectFailures', 'projectionUnavailable'] as const) assert.equal(body.metrics[key], 0)
  assert.equal(typeof body.metrics.sessionCache, 'object')
})


test('session/event turn/end 经 apply 装配的 injector 注入 [session-reply] 给指挥官（去重一次）', async () => {
  const host = await setup()
  // 绑定指挥官（fake create → session-fake-1）
  const bound = await host.webServer.invoke('POST', '/commander/binding', { mode: 'new', cwd: '/tmp/commander-ws', requestId: 'req_m3_bind' })
  assert.equal(bound.status, 200)
  const agent = host.agents.add(host.controller.nextSessionId)
  seedReview(host.stores, { status: 'running' })
  await host.stores.sessions.upsert({ v: 1, sessionId: 'session-work-1', workspaceId: 'ws-a', taskId: 'task_m3_1', role: 'work', mode: 'new', createdAt: 1, status: 'running' })
  const turnEnd = { seq: 12, type: 'turn/end', data: { turn: 3, reason: { kind: 'completed' } } }
  host.ctx.emit('session/event', { id: 'session-work-1' }, turnEnd)
  const waitFor = async (predicate: () => boolean, timeoutMs = 2000): Promise<boolean> => {
    const startedAt = Date.now()
    while (Date.now() - startedAt < timeoutMs) {
      if (predicate()) return true
      await sleep(10)
    }
    return predicate()
  }
  const injected = await waitFor(() => agent.followups.some((message) => String((message.content as Array<{ text: string }>)[0]?.text ?? '').includes('[session-reply]')))
  assert.equal(injected, true)
  const message = agent.followups.find((item) => String((item.content as Array<{ text: string }>)[0]?.text ?? '').includes('[session-reply]')) as
    | { content: Array<{ text: string }>; source: Record<string, unknown> }
    | undefined
  assert.equal(message?.source.kind, 'commander-session-reply')
  assert.equal(message?.source.form, 'relay')
  assert.equal(message?.source.senderSessionId, 'session-work-1')
  // 轮次锚点 metadata：Client 据此记录回报锚点（messageId/turn/seq 由会话事件补全）。
  assert.equal(message?.source.anchorKind, 'report')
  assert.equal(message?.source.taskId, 'task_m3_1')
  assert.equal(message?.source.round, 1)
  const text = String(message?.content[0]?.text ?? '')
  assert.match(text, /\[session-reply\] 工作完成，证据见 commit。/)
  assert.match(text, /taskId=task_m3_1 sessionId=session-work-1 turnId=3 seq=5/)
  assert.equal(host.controller.prompts.length, 0)
  // 同 turn/seq 再次事件 → 去重，不再投递
  host.ctx.emit('session/event', { id: 'session-work-1' }, turnEnd)
  await sleep(80)
  assert.equal(agent.followups.filter((item) => String((item.content as Array<{ text: string }>)[0]?.text ?? '').includes('[session-reply]')).length, 1)
})

test('POST accept with note: writes acceptNote/acceptedBy=user and keeps the note on duplicate accept', async () => {
  const host = await setup()
  seedReview(host.stores)
  const accepted = await host.webServer.invoke('POST', '/commander/tasks/task_m3_1/accept', { note: '结论：接口沿用 v2，交给下一任务时注意兼容' })
  assert.equal(accepted.status, 200)
  const body = accepted.body as { task: { status: string; acceptNote?: { text?: string }; acceptedBy?: string; timeline: Array<{ type: string; text: string }> } }
  assert.equal(body.task.status, 'done')
  assert.equal(body.task.acceptedBy, 'user')
  assert.equal(body.task.acceptNote?.text, '结论：接口沿用 v2，交给下一任务时注意兼容')
  assert.ok(body.task.timeline.some((item) => item.type === 'accept' && item.text.includes('交接说明')))

  const again = await host.webServer.invoke('POST', '/commander/tasks/task_m3_1/accept', { note: '不应覆盖' })
  assert.equal(again.status, 200)
  assert.equal((again.body as { duplicate: boolean }).duplicate, true)
  assert.equal(host.stores.tasks.get('task_m3_1')?.acceptNote?.text, '结论：接口沿用 v2，交给下一任务时注意兼容')
})

test('POST accept note validation: non-string 400, over-long 400', async () => {
  const host = await setup()
  seedReview(host.stores)
  const badType = await host.webServer.invoke('POST', '/commander/tasks/task_m3_1/accept', { note: 42 })
  assert.equal(badType.status, 400)
  const tooLong = await host.webServer.invoke('POST', '/commander/tasks/task_m3_1/accept', { note: 'x'.repeat(1001) })
  assert.equal(tooLong.status, 400)
  assert.equal(host.stores.tasks.get('task_m3_1')?.status, 'review')
})

test('GET task detail exposes acceptNote/acceptedBy/hasPendingDependents', async () => {
  const host = await setup()
  seedReview(host.stores)
  void host.stores.tasks.put({
    v: 1, id: 'task_m3_next', title: 'B', goal: 'B', status: 'draft', workspaceId: 'ws-a', priority: 'normal',
    commandId: '', assignments: [], acceptance: [], dependsOn: ['task_m3_1'],
    timeline: [{ at: 1, type: 'created', text: 'created' }], version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1,
  })
  await host.webServer.invoke('POST', '/commander/tasks/task_m3_1/accept', { note: '交接：B 要用新接口' })
  const detail = await host.webServer.invoke('GET', '/commander/tasks/task_m3_1', undefined)
  assert.equal(detail.status, 200)
  const body = detail.body as { task: { acceptNote?: { text?: string }; acceptedBy?: string; hasPendingDependents?: boolean } }
  assert.equal(body.task.acceptNote?.text, '交接：B 要用新接口')
  assert.equal(body.task.acceptedBy, 'user')
  assert.equal(body.task.hasPendingDependents, true)
})
