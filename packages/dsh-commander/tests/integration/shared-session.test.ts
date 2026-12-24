// 共会话两卡完成回报归属 + 两卡都进 review +「补投回报」路由（2026-12-03 事故回归）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import type { DispatchRecord, TaskRecord } from '../../src/host/schema.ts'
import {
  createFakeAgents, createFakeCtx, createFakeSessionController, createFakeStorageDomain, createFakeTools, createFakeWebServer, createFakeWorkspaceRegistry,
} from '../fakes/fakes.ts'

const SESSION = 'session-shared'
const WORKSPACE = 'ws-a'
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const taskOf = (id: string, overrides: Partial<TaskRecord> = {}): TaskRecord => ({
  v: 1, id, title: id, goal: 'goal', status: 'running', workspaceId: WORKSPACE, priority: 'normal', commandId: '',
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

const makeEvents = (withTurn1End = true) => [
  { seq: 1, type: 'turn/start', data: { turn: 1 } },
  { seq: 2, type: 'user/message', data: { source: { kind: 'user', rpcId: 'req-a' }, content: [{ type: 'text', text: 'prompt A' }] } },
  { seq: 3, type: 'assistant/message', data: { turn: 1, message: { content: [{ type: 'text', text: 'reply A' }] } } },
  ...(withTurn1End ? [{ seq: 9, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } }] : []),
  { seq: 10, type: 'turn/start', data: { turn: 2 } },
  { seq: 11, type: 'user/message', data: { source: { kind: 'user', rpcId: 'req-b' }, content: [{ type: 'text', text: 'prompt B' }] } },
  { seq: 12, type: 'assistant/message', data: { turn: 2, message: { content: [{ type: 'text', text: 'reply B' }] } } },
  { seq: 19, type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } },
]

async function setup(options: { events?: unknown[] } = {}) {
  const storage = createFakeStorageDomain()
  const webServer = createFakeWebServer()
  const controller = createFakeSessionController()
  const agents = createFakeAgents()
  const toolsService = createFakeTools()
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer,
      sessionController: controller,
      agents,
      tools: toolsService,
      sessions: { get: async (sessionId: string) => (sessionId === SESSION ? { id: sessionId, events: options.events ?? makeEvents() } : undefined) },
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: WORKSPACE, name: 'A', path: '/tmp/a', sessionIds: [SESSION] }]),
    },
  })
  await apply(ctx)
  const stores = createStores(await storage.open(commanderDomainSpec))
  await stores.tasks.put(taskOf('task_a'))
  await stores.tasks.put(taskOf('task_b'))
  await stores.dispatches.put(dispatchOf('dec_a', 'task_a', 'prompt A', 'req-a'))
  await stores.dispatches.put(dispatchOf('dec_b', 'task_b', 'prompt B', 'req-b'))
  // 后派覆盖 link：link 指向 task_b，先派 task_a 没有 link。
  await stores.sessions.upsert({ v: 1, sessionId: SESSION, workspaceId: WORKSPACE, taskId: 'task_b', role: 'work', mode: 'attach', createdAt: 1, status: 'running' })
  const bound = await webServer.invoke('POST', '/commander/binding', { mode: 'new', cwd: '/tmp/commander-ws', requestId: 'req_shared_bind' })
  assert.equal(bound.status, 200)
  const commanderSessionId = controller.nextSessionId
  const agent = agents.add(commanderSessionId)
  return { ctx, webServer, stores, agent, commanderSessionId, toolsService }
}

const waitFor = async (predicate: () => boolean, timeoutMs = 2000): Promise<boolean> => {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return true
    await sleep(10)
  }
  return predicate()
}

const followupTexts = (agent: { followups: Array<{ content: unknown }> }): string[] =>
  agent.followups.map((item) => String((item.content as Array<{ text: string }>)[0]?.text ?? ''))

test('两卡共会话：turn 1/2 分别投给 task_a/task_b，随后两张都能 report 进 review', async () => {
  const { ctx, stores, agent, commanderSessionId, toolsService } = await setup()
  agent.followups.length = 0
  // 走真实 apply 装配的 session/event 订阅（injector 内部按 prompt/turn 归属）。
  ctx.emit('session/event', { id: SESSION }, { seq: 9, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
  ctx.emit('session/event', { id: SESSION }, { seq: 19, type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } })
  assert.equal(await waitFor(() => followupTexts(agent).filter((text) => text.includes('[session-reply]')).length >= 2), true)
  // 回合结束即自动进待验收：turn 1 归 task_a（无 link）、turn 2 归 link 的 task_b，两张都带「待报」。
  assert.equal(stores.tasks.get('task_a')?.status, 'review')
  assert.equal(stores.tasks.get('task_a')?.reportPending !== undefined, true)
  assert.equal(stores.tasks.get('task_b')?.status, 'review')
  assert.equal(stores.tasks.get('task_b')?.reportPending !== undefined, true)
  const replies = followupTexts(agent)
  assert.equal(replies.some((text) => text.includes('reply A') && text.includes('taskId=task_a')), true)
  assert.equal(replies.some((text) => text.includes('reply B') && text.includes('taskId=task_b')), true)

  const report = toolsService.registered
    .map((entry) => entry.definition as { name?: string; execute?: (args: unknown, exec: unknown) => Promise<unknown> })
    .find((definition) => definition.name === 'commander_task_report')
  assert.equal(typeof report?.execute, 'function')
  const exec = { agent: { id: commanderSessionId }, signal: { throwIfAborted: () => undefined } }
  const acceptedA = await report?.execute({
    taskId: 'task_a', sessionId: SESSION, seqFrom: 1, seqTo: 9, outcome: 'delivered',
    acceptance: [{ text: 'A 完成', derivedFromSeq: 3 }], summary: 'A 完成，证据见 reply A',
  }, exec) as { status?: string } | undefined
  const acceptedB = await report?.execute({
    taskId: 'task_b', sessionId: SESSION, seqFrom: 10, seqTo: 19, outcome: 'delivered',
    acceptance: [{ text: 'B 完成', derivedFromSeq: 12 }], summary: 'B 完成，证据见 reply B',
  }, exec) as { status?: string } | undefined
  assert.equal(acceptedA?.status, 'review')
  assert.equal(acceptedB?.status, 'review')
  assert.equal(stores.tasks.get('task_a')?.status, 'review')
  assert.equal(stores.tasks.get('task_b')?.status, 'review')
  // report 到达后「待报」消失，卡片回到正常待验收。
  assert.equal(stores.tasks.get('task_a')?.reportPending, undefined)
  assert.equal(stores.tasks.get('task_b')?.reportPending, undefined)
})

test('补投回报路由：running 且有已结束回合时重投正确 taskId；重复点击幂等', async () => {
  const { webServer, agent } = await setup()
  agent.followups.length = 0
  // 不 emit turn/end：只有手动补投入口。
  const first = await webServer.invoke('POST', '/commander/tasks/task_a/repair-reply', {})
  assert.equal(first.status, 200)
  assert.equal((first.body as { ok?: boolean }).ok, true)
  assert.equal(await waitFor(() => followupTexts(agent).some((text) => text.includes('taskId=task_a') && text.includes('reply A'))), true)
  const count = followupTexts(agent).filter((text) => text.includes('taskId=task_a')).length
  const again = await webServer.invoke('POST', '/commander/tasks/task_a/repair-reply', {})
  assert.equal(again.status, 200)
  assert.equal((again.body as { duplicate?: boolean }).duplicate, true)
  await sleep(80)
  assert.equal(followupTexts(agent).filter((text) => text.includes('taskId=task_a')).length, count)
})

test('补投回报路由：回合未结束 409；非 running 409；未知任务 404', async () => {
  const pending = await setup({ events: makeEvents(false) })
  const running = await pending.webServer.invoke('POST', '/commander/tasks/task_a/repair-reply', {})
  assert.equal(running.status, 409)
  assert.match(String((running.body as { message?: string }).message ?? ''), /回合仍在运行/)

  const review = await setup()
  const task = review.stores.tasks.get('task_a')
  assert.ok(task !== undefined)
  await review.stores.tasks.put({ ...task, status: 'review', version: task.version + 1 })
  const notRunning = await review.webServer.invoke('POST', '/commander/tasks/task_a/repair-reply', {})
  assert.equal(notRunning.status, 409)

  // 待报（回合结束自动进 review）仍可补投回报：把提交给指挥官的 [session-reply] 重发一次。
  const pendingTask = review.stores.tasks.get('task_a')
  assert.ok(pendingTask !== undefined)
  await review.stores.tasks.put({ ...pendingTask, status: 'review', reportPending: { since: 2, sessionId: SESSION }, version: pendingTask.version + 1 })
  const repairPending = await review.webServer.invoke('POST', '/commander/tasks/task_a/repair-reply', {})
  assert.equal(repairPending.status, 200)
  assert.equal((repairPending.body as { ok?: boolean }).ok, true)

  const missing = await review.webServer.invoke('POST', '/commander/tasks/task_missing/repair-reply', {})
  assert.equal(missing.status, 404)
})

test('report 成功后广播整行 task.updated（full:true，清掉 reportPending）', async () => {
  const { stores, webServer, toolsService, commanderSessionId } = await setup()
  const task = stores.tasks.get('task_a')
  assert.ok(task !== undefined)
  // 等价于 turn/end 自动进待验收：review + 待报标记 + 无验收项。
  await stores.tasks.put({ ...task, status: 'review', reportPending: { since: 2, sessionId: SESSION }, version: task.version + 1 })
  const stream = await webServer.invoke('GET', '/commander/state', undefined, { accept: 'text/event-stream' })
  const report = toolsService.registered
    .map((entry) => entry.definition as { name?: string; execute?: (args: unknown, exec: unknown) => Promise<unknown> })
    .find((definition) => definition.name === 'commander_task_report')
  assert.equal(typeof report?.execute, 'function')
  const exec = { agent: { id: commanderSessionId }, signal: { throwIfAborted: () => undefined } }
  const result = await report?.execute({
    taskId: 'task_a', sessionId: SESSION, seqFrom: 1, seqTo: 9, outcome: 'delivered',
    acceptance: [{ text: 'A 完成', derivedFromSeq: 3 }], summary: '报告到达',
  }, exec) as { status?: string } | undefined
  assert.equal(result?.status, 'review')
  await sleep(30)
  const blocks = stream.events.join('').split('\n\n').filter((block) => block.includes('event: task.updated'))
  assert.ok(blocks.length >= 1, 'report 应广播 task.updated')
  const last = JSON.parse((blocks.at(-1) ?? '').split('data: ')[1] ?? '{}') as {
    full?: boolean
    task?: { status?: string; reportPending?: unknown; acceptanceCount?: number }
  }
  assert.equal(last.task?.status, 'review')
  assert.equal(last.task?.reportPending, undefined)
  assert.equal(last.task?.acceptanceCount, 1)
  const changed = stream.events.join('').split('\n\n').filter((block) => block.includes('event: tasks.changed'))
  assert.ok(changed.length >= 1, 'report 后应同步列计数')
})

test('report conclusionTags 与 reportOutcome：进详情 + GET 快照 + SSE task.updated；无标签旧任务不带字段', async () => {
  const { webServer, toolsService, commanderSessionId } = await setup()
  const stream = await webServer.invoke('GET', '/commander/state', undefined, { accept: 'text/event-stream' })
  const report = toolsService.registered
    .map((entry) => entry.definition as { name?: string; execute?: (args: unknown, exec: unknown) => Promise<unknown> })
    .find((definition) => definition.name === 'commander_task_report')
  assert.equal(typeof report?.execute, 'function')
  const exec = { agent: { id: commanderSessionId }, signal: { throwIfAborted: () => undefined } }
  const tags = [{ text: '美东未上架', tone: 'risk' }, { text: '待手动重启', tone: 'warn' }]
  const result = await report?.execute({
    taskId: 'task_a', sessionId: SESSION, seqFrom: 1, seqTo: 9, outcome: 'delivered',
    acceptance: [{ text: 'A 完成', evidence: 'reply A', derivedFromSeq: 3 }], summary: '带结论标签的报告',
    conclusionTags: tags,
  }, exec) as { status?: string } | undefined
  assert.equal(result?.status, 'review')
  await sleep(30)

  const blocks = stream.events.join('').split('\n\n').filter((block) => block.includes('event: task.updated'))
  assert.ok(blocks.length >= 1, 'report 应广播 task.updated')
  const last = JSON.parse((blocks.at(-1) ?? '').split('data: ')[1] ?? '{}') as {
    task?: { id?: string; conclusionTags?: unknown; reportOutcome?: string }
  }
  assert.equal(last.task?.id, 'task_a')
  assert.deepEqual(last.task?.conclusionTags, tags)
  assert.equal(last.task?.reportOutcome, 'delivered')

  const state = await webServer.invoke('GET', '/commander/state')
  const rows = (state.body as { tasks: Array<Record<string, unknown>> }).tasks
  const rowA = rows.find((row) => row.id === 'task_a')
  assert.deepEqual(rowA?.conclusionTags, tags)
  assert.equal(rowA?.reportOutcome, 'delivered')
  // task_b 从未 report：旧任务在快照里不带新字段（客户端据此不显示关键词）。
  const rowB = rows.find((row) => row.id === 'task_b')
  assert.equal('conclusionTags' in (rowB ?? {}), false)
  assert.equal('reportOutcome' in (rowB ?? {}), false)

  const detail = await webServer.invoke('GET', '/commander/tasks/task_a')
  assert.equal(detail.status, 200)
  const summary = (detail.body as { reportSummary?: { text?: string; conclusionTags?: unknown } }).reportSummary
  assert.equal(summary?.text, '带结论标签的报告')
  assert.deepEqual(summary?.conclusionTags, tags)
})
