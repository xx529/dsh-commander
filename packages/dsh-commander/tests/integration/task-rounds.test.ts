// 待验收卡每轮摘要 + 轮次锚点的 Host 集成测试（真实 apply + fake 服务）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import type { DispatchRecord, TaskRecord } from '../../src/host/schema.ts'
import {
  createFakeAgents, createFakeCtx, createFakeSessions, createFakeSessionController, createFakeStorageDomain,
  createFakeWebServer, createFakeWorkspaceRegistry, disposeAll,
} from '../fakes/fakes.ts'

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
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-a', name: 'A', path: '/tmp/a' }]),
      sessions: createFakeSessions([]),
    },
  })
  await apply(ctx)
  const stores = createStores(await storage.open(commanderDomainSpec))
  return { ctx, webServer, controller, agents, stores }
}

const waitFor = async (predicate: () => boolean, timeoutMs = 1500): Promise<void> => {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('waitFor timeout')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

function dispatch(round: number, createdAt: number, sessionId: string, mode: 'new' | 'attach', sessionTitle?: string): DispatchRecord {
  return {
    v: 1, id: `dec-rounds-${String(round)}`, taskId: 'task_rounds_int', createdAt,
    prefilter: { workspaceIds: [], sessionIds: [], scores: {}, truncated: false }, candidates: [],
    modelSuggestion: '',
    jev: { provider: '', endpoint: '', model: '', requestId: `req-${String(round)}`, latencyMs: 0, ok: true },
    outcome: 'confirmed',
    finalTarget: { workspaceId: 'ws-a', mode, sessionId },
    round,
    kind: round === 1 ? 'initial' : 'continue',
    ...(sessionTitle === undefined ? {} : { sessionTitle }),
  }
}

function reviewTask(): TaskRecord {
  return {
    v: 1,
    id: 'task_rounds_int',
    title: '集成：轮次摘要',
    goal: '',
    status: 'review',
    workspaceId: 'ws-a',
    priority: 'normal',
    commandId: '',
    assignments: ['sess-1'],
    primarySessionId: 'sess-1',
    acceptance: [{ id: 'cur', text: '当前验收', source: 'commander', state: 'evidence_present' }],
    round: 2,
    acceptanceHistory: [{
      round: 1, at: 1300,
      items: [{ id: 'h1', text: '旧验收', source: 'commander', state: 'evidence_present' }],
      reportSummary: { text: '旧报告', at: 1300, conclusionTags: [{ text: '旧关键词', tone: 'positive' }] },
    }],
    reportSummary: { text: '当前报告', at: 2400, conclusionTags: [{ text: '新关键词', tone: 'warn' }] },
    timeline: [
      { at: 1100, type: 'dispatch', text: '第 1 轮派发', round: 1 },
      { at: 2100, type: 'continue', text: '第 2 轮派发', round: 2 },
    ],
    statusEnteredAt: 2400,
    version: 3,
    createdAt: 1000,
    updatedAt: 2400,
    lastActivityAt: 2400,
  }
}

test('快照：review 卡带每轮摘要；历史轮关键词/session 来自归档，非 review 不带 rounds', async () => {
  const host = await setup()
  host.controller.nextSessionId = 'session-commander-rounds'
  await host.stores.tasks.put(reviewTask())
  await host.stores.tasks.put({ ...reviewTask(), id: 'task_running_int', status: 'running', acceptanceHistory: undefined })
  await host.stores.dispatches.put(dispatch(1, 1100, 'sess-1', 'new', '第一轮会话'))
  await host.stores.dispatches.put(dispatch(2, 2100, 'sess-1', 'attach'))
  const bound = await host.webServer.invoke('POST', '/commander/binding', { mode: 'new', workspaceId: 'ws-a', requestId: 'req_bind_rounds' })
  assert.equal(bound.status, 200)
  const state = await host.webServer.invoke('GET', '/commander/state')
  const tasks = (state.body as { tasks: Array<Record<string, unknown>> }).tasks
  const row = tasks.find(task => task.id === 'task_rounds_int') as {
    round: number
    rounds: Array<{ round: number; isCurrent: boolean; sessionId?: string; sessionTitle?: string; conclusionTags?: unknown[]; acceptanceTotal: number; acceptanceEvidence: number; hasReport: boolean }>
  }
  assert.ok(Array.isArray(row.rounds))
  assert.equal(row.rounds.length, 2)
  assert.equal(row.rounds[0]?.sessionId, 'sess-1')
  assert.equal(row.rounds[0]?.sessionTitle, '第一轮会话')
  assert.deepEqual(row.rounds[0]?.conclusionTags, [{ text: '旧关键词', tone: 'positive' }])
  assert.equal(row.rounds[0]?.isCurrent, false)
  assert.equal(row.rounds[0]?.hasReport, true)
  assert.equal(row.rounds[0]?.acceptanceTotal, 1)
  assert.equal(row.rounds[0]?.acceptanceEvidence, 1)
  assert.equal(row.rounds[1]?.isCurrent, true)
  assert.deepEqual(row.rounds[1]?.conclusionTags, [{ text: '新关键词', tone: 'warn' }])
  const running = tasks.find(task => task.id === 'task_running_int')
  assert.equal(running?.rounds, undefined)
  disposeAll(host.ctx)
})

test('锚点：指挥官会话 user/message 带 metadata → 写 roundAnchors（不改 version/updatedAt）→ 快照 rounds 带 anchor', async () => {
  const host = await setup()
  host.controller.nextSessionId = 'session-commander-rounds'
  await host.stores.tasks.put(reviewTask())
  await host.stores.dispatches.put(dispatch(1, 1100, 'sess-1', 'new', '第一轮会话'))
  await host.stores.dispatches.put(dispatch(2, 2100, 'sess-1', 'attach'))
  const bound = await host.webServer.invoke('POST', '/commander/binding', { mode: 'new', workspaceId: 'ws-a', requestId: 'req_bind_anchor' })
  assert.equal(bound.status, 200)
  host.ctx.emit('session/event', { id: 'session-commander-rounds' }, {
    type: 'user/message', seq: 77, time: 5000,
    data: {
      id: 'msg-round-1', turn: 3,
      source: { kind: 'commander-session-reply', taskId: 'task_rounds_int', round: 1, anchorKind: 'report', requestId: 'inject-task-rounds_int-3-77' },
    },
  })
  await waitFor(() => (host.stores.tasks.get('task_rounds_int')?.roundAnchors?.length ?? 0) === 1)
  const stored = host.stores.tasks.get('task_rounds_int')
  assert.equal(stored?.version, 3, '锚点写入不得推进 expectedRevision')
  assert.equal(stored?.updatedAt, 2400, '锚点写入不得改 updatedAt')
  assert.equal(stored?.roundAnchors?.[0]?.messageId, 'msg-round-1')
  assert.equal(stored?.roundAnchors?.[0]?.turnId, 3)
  assert.equal(stored?.roundAnchors?.[0]?.seq, 77)
  const state = await host.webServer.invoke('GET', '/commander/state')
  const row = (state.body as { tasks: Array<{ id: string; rounds?: Array<{ round: number; anchor?: { messageId?: string }; fallbackAnchor?: { messageId?: string } }> }> }).tasks.find(task => task.id === 'task_rounds_int')
  assert.equal(row?.rounds?.[0]?.anchor?.messageId, 'msg-round-1')
  const detail = await host.webServer.invoke('GET', '/commander/tasks/task_rounds_int')
  assert.equal((detail.body as { roundAnchors?: Array<{ messageId?: string }> }).roundAnchors?.[0]?.messageId, 'msg-round-1')
  disposeAll(host.ctx)
})

test('续派请求注入：metadata round=当前+1 / anchorKind=continue → 成为下一轮 fallbackAnchor', async () => {
  const host = await setup()
  host.controller.nextSessionId = 'session-commander-rounds'
  await host.stores.tasks.put(reviewTask())
  await host.stores.dispatches.put(dispatch(1, 1100, 'sess-1', 'new', '第一轮会话'))
  await host.stores.dispatches.put(dispatch(2, 2100, 'sess-1', 'attach'))
  const bound = await host.webServer.invoke('POST', '/commander/binding', { mode: 'new', workspaceId: 'ws-a', requestId: 'req_bind_continue' })
  assert.equal(bound.status, 200)
  const agent = host.agents.add('session-commander-rounds')
  const sent = await host.webServer.invoke('POST', '/commander/tasks/task_rounds_int/continue', { comment: '下一轮再测一次', requestId: 'req_continue_rounds' })
  assert.equal(sent.status, 200)
  const message = agent.followups.find(item => String((item.content as Array<{ text: string }>)[0]?.text ?? '').includes('[task-continue]')) as
    { id: string; source: Record<string, unknown> } | undefined
  assert.ok(message !== undefined)
  assert.equal(message.source.anchorKind, 'continue')
  assert.equal(message.source.taskId, 'task_rounds_int')
  assert.equal(message.source.round, 3, '续派请求是给下一轮（当前 2 + 1）的降级锚点')
  host.ctx.emit('session/event', { id: 'session-commander-rounds' }, {
    type: 'user/message', seq: 88, time: 6000,
    data: { id: 'msg-continue-3', turn: 4, source: { ...message.source, requestId: 'continue-task_rounds_int-3' } },
  })
  await waitFor(() => (host.stores.tasks.get('task_rounds_int')?.roundAnchors?.length ?? 0) === 1)
  const stored = host.stores.tasks.get('task_rounds_int')
  assert.equal(stored?.roundAnchors?.[0]?.kind, 'continue')
  assert.equal(stored?.roundAnchors?.[0]?.round, 3)
  // 指挥官确认派发 → 第 3 轮真正存在（dispatch + timeline.continue），fallbackAnchor 才能被投影。
  assert.ok(stored !== undefined)
  await host.stores.tasks.put({ ...stored, round: 3, updatedAt: 6100, lastActivityAt: 6100 })
  await host.stores.dispatches.put(dispatch(3, 6100, 'sess-1', 'attach'))
  const state = await host.webServer.invoke('GET', '/commander/state')
  const row = (state.body as { tasks: Array<{ id: string; rounds?: Array<{ round: number; fallbackAnchor?: { messageId?: string } }> }> }).tasks.find(task => task.id === 'task_rounds_int')
  assert.equal(row?.rounds?.[2]?.fallbackAnchor?.messageId, 'msg-continue-3')
  disposeAll(host.ctx)
})
