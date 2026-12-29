// 2026-12-29 方案 B：自动继续冲突治理（恢复中子态 / 归属 / watchdog / 注入跳过）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { handleWorkSessionEvent, createWorkStatusTracker, AUTO_CONTINUE_SOURCE_KIND } from '../../src/host/trigger/status.ts'
import { classifyTurnEnd, turnEndReasonKind } from '../../src/host/trigger/turn-end.ts'
import { createTurnReplyInjector } from '../../src/host/trigger/injection.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { transitionTask } from '../../src/host/tasks/state-machine.ts'
import { checkDispatchSessionGate } from '../../src/host/dispatch/session-gate.ts'
import { buildRecoveryExhaustedText, RECOVERY_EXHAUSTED_MARKER } from '../../src/host/tasks/recovery-exhausted-notice.ts'
import { createFakeCtx, createFakeStorageDomain } from '../fakes/fakes.ts'
import type { DispatchRecord, SessionLinkRecord, TaskRecord } from '../../src/host/schema.ts'
import type { SessionEventLike } from '../../src/host/dsh-types.ts'

const WS = 'ws-a'
const SESSION = 'session-work'
const OTHER = 'session-other'

const taskOf = (id: string, overrides: Partial<TaskRecord> = {}): TaskRecord => ({
  v: 1, id, title: id, goal: 'goal', status: 'running', workspaceId: WS, priority: 'normal', commandId: '',
  assignments: [SESSION], primarySessionId: SESSION, acceptance: [], timeline: [{ at: 1, type: 'created', text: 'created' }],
  version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1, ...overrides,
})

const linkOf = (taskId: string, overrides: Partial<SessionLinkRecord> = {}): SessionLinkRecord => ({
  v: 1, sessionId: SESSION, workspaceId: WS, taskId, role: 'work', mode: 'attach', createdAt: 1, round: 1, status: 'running', ...overrides,
})

const dispatchOf = (id: string, taskId: string, requestId: string, round = 1): DispatchRecord => ({
  v: 1, id, taskId, createdAt: 10,
  prefilter: { workspaceIds: [WS], sessionIds: [SESSION], scores: {}, truncated: false },
  candidates: [], modelSuggestion: `${WS}/attach`,
  jev: { provider: 'test', endpoint: '', model: '', requestId, latencyMs: 0, ok: false },
  outcome: 'confirmed', finalTarget: { workspaceId: WS, mode: 'attach', sessionId: SESSION },
  round, kind: round === 1 ? 'initial' : 'continue', brief: `prompt ${taskId} r${round}`, requestId,
})

const turnStart = (seq: number, turn: number): SessionEventLike => ({ seq, type: 'turn/start', time: 1000 + seq, data: { turn } })
const turnEnd = (seq: number, turn: number, kind: string, extra: Record<string, unknown> = {}): SessionEventLike => ({
  seq, type: 'turn/end', time: 2000, data: { turn, reason: { kind, ...extra } },
})
const assistant = (seq: number, turn: number, blocks: unknown[]): SessionEventLike => ({
  seq, type: 'assistant/message', time: 1500 + seq, data: { turn, message: { content: blocks } },
})
const userMessage = (seq: number, text: string, source: Record<string, unknown>): SessionEventLike => ({
  seq, type: 'user/message', time: 1100 + seq, data: { source, content: [{ type: 'text', text }] },
})
const autoContinueMessage = (seq: number, text = '继续'): SessionEventLike =>
  userMessage(seq, text, { kind: AUTO_CONTINUE_SOURCE_KIND })
const autoContinueSplice = (seq: number): SessionEventLike => ({
  seq, type: 'agent/inbox/spliced', time: 3000,
  data: { target: 'next-turn', start: 0, inserted: [{ id: 'm1', role: 'user', source: { kind: AUTO_CONTINUE_SOURCE_KIND }, content: [{ type: 'text', text: '继续' }] }] },
})

async function setup(options: {
  task: TaskRecord
  events?: SessionEventLike[]
  dispatch?: DispatchRecord
  linkStatus?: SessionLinkRecord['status']
  now?: number
  agent?: unknown
} ) {
  const storage = createFakeStorageDomain()
  const stores = createStores(await storage.open(commanderDomainSpec))
  await stores.tasks.put(options.task)
  await stores.sessions.upsert(linkOf(options.task.id, {
    round: options.task.round ?? 1,
    status: options.linkStatus ?? (options.task.status === 'queued' ? 'queued' : 'running'),
  }))
  if (options.dispatch !== undefined) await stores.dispatches.put(options.dispatch)
  const events = options.events ?? []
  const ctx = createFakeCtx({
    services: {
      sessions: { get: async (sessionId: string) => (sessionId === SESSION ? { id: sessionId, events } : undefined) },
      ...(options.agent !== undefined ? { agents: { get: () => options.agent } } : {}),
    },
  })
  const changed: TaskRecord[] = []
  return {
    stores, ctx, events, changed,
    deps: { ctx: ctx as never, stores, now: () => options.now ?? 9000, onTaskChanged: (task: TaskRecord) => changed.push(task) },
  }
}

test('classifyTurnEnd: error / max-tokens / no-visible-output / silent completed are recoverable; visible completed is not', () => {
  assert.equal(classifyTurnEnd(turnEnd(1, 1, 'error'), []).recovery, 'error')
  assert.equal(classifyTurnEnd(turnEnd(1, 1, 'max-tokens'), []).recovery, 'max-tokens')
  assert.equal(classifyTurnEnd(turnEnd(1, 1, 'no-visible-output'), []).recovery, 'no-visible-output')
  const reasoningOnly = [assistant(3, 1, [{ type: 'reasoning', text: 'thinking' }])]
  assert.equal(classifyTurnEnd(turnEnd(4, 1, 'completed'), reasoningOnly).recovery, 'silent')
  const visible = [assistant(3, 1, [{ type: 'text', text: '最终答复' }])]
  assert.equal(classifyTurnEnd(turnEnd(4, 1, 'completed'), visible).recovery, undefined)
  assert.equal(classifyTurnEnd(turnEnd(4, 1, 'aborted'), visible).recovery, undefined)
  assert.equal(turnEndReasonKind(turnEnd(4, 1, 'completed')), 'completed')
})

test('recoverable turn/end keeps running + awaitingAutoContinue (no review, no reportPending, round unchanged)', async () => {
  for (const reason of ['error', 'max-tokens', 'no-visible-output'] as const) {
    const { stores, deps } = await setup({ task: taskOf('task_a', { round: 2 }) })
    const result = await handleWorkSessionEvent(deps, SESSION, turnEnd(81, 2, reason))
    assert.equal(result?.status, 'running', reason)
    const task = stores.tasks.get('task_a')
    assert.equal(task?.status, 'running', reason)
    assert.equal(task?.reportPending, undefined, reason)
    assert.equal(task?.round, 2, reason)
    assert.equal(task?.awaitingAutoContinue?.reason, reason)
    assert.equal(task?.awaitingAutoContinue?.since, 2000)
    assert.equal(task?.awaitingAutoContinue?.sessionId, SESSION)
    assert.equal(task?.awaitingAutoContinue?.turn, 2)
    assert.match(task?.timeline.at(-1)?.text ?? '', /等待自动继续/u)
    assert.equal(stores.sessions.list().find((link) => link.sessionId === SESSION)?.status, 'idle')
  }
})

test('completed with reasoning-only activity is silent recovery; visible completed still goes to review', async () => {
  const silent = await setup({
    task: taskOf('task_s'),
    events: [assistant(3, 1, [{ type: 'reasoning', text: 'thinking' }])],
  })
  await handleWorkSessionEvent(silent.deps, SESSION, turnEnd(4, 1, 'completed'))
  assert.equal(silent.stores.tasks.get('task_s')?.status, 'running')
  assert.equal(silent.stores.tasks.get('task_s')?.awaitingAutoContinue?.reason, 'silent')

  const visible = await setup({
    task: taskOf('task_v'),
    events: [assistant(3, 1, [{ type: 'text', text: '完成了' }])],
  })
  await handleWorkSessionEvent(visible.deps, SESSION, turnEnd(4, 1, 'completed'))
  assert.equal(visible.stores.tasks.get('task_v')?.status, 'review')
  assert.equal(visible.stores.tasks.get('task_v')?.reportPending?.since, 2000)
  assert.equal(visible.stores.tasks.get('task_v')?.awaitingAutoContinue, undefined)
})

test('recoverable turn/end is NOT injected to commander (avoids 本轮无文本回复 → 续派)', async () => {
  const { stores, events } = await setup({
    task: taskOf('task_a'),
    events: [turnStart(1, 1), assistant(2, 1, [{ type: 'reasoning', text: 'thinking' }]), turnEnd(3, 1, 'error')],
  })
  const delivered: string[] = []
  const injector = createTurnReplyInjector({
    stores,
    deliver: async (text) => { delivered.push(text); return { accepted: true } },
    getSessionEvents: () => events,
    getProjection: () => ({ userQuestions: { active: [] } }),
    commanderSessionId: () => 'session-commander',
    now: () => 1000,
  })
  const skipped = await injector.handle({ id: SESSION }, turnEnd(3, 1, 'error'))
  assert.equal(skipped.status, 'skipped')
  if (skipped.status === 'skipped') assert.equal(skipped.reason, 'awaiting_auto_continue')
  assert.equal(delivered.length, 0)

  // 正常带可见文本的 completed 仍照旧注入（没有一刀切封锁）。
  const normal = await setup({
    task: taskOf('task_a'),
    events: [turnStart(1, 1), assistant(2, 1, [{ type: 'text', text: '有产出的回复' }]), turnEnd(3, 1, 'completed')],
  })
  const normalDelivered: string[] = []
  const injector2 = createTurnReplyInjector({
    stores: normal.stores,
    deliver: async (text) => { normalDelivered.push(text); return { accepted: true } },
    getSessionEvents: () => normal.events,
    getProjection: () => ({ userQuestions: { active: [] } }),
    commanderSessionId: () => 'session-commander',
    now: () => 1000,
  })
  const injected = await injector2.handle({ id: SESSION }, turnEnd(3, 1, 'completed'))
  assert.equal(injected.status, 'injected')
  assert.equal(normalDelivered.length, 1)
})

test('queued→running only for the current dispatch prompt (rpcId match), not an auto-continue or foreign turn', async () => {
  const dispatch = dispatchOf('dec_1', 'task_q', 'req-1')
  const queued = taskOf('task_q', { status: 'queued', round: 1, dispatchId: 'dec_1', awaitingAutoContinue: undefined })

  // 1) 匹配本轮 dispatch.requestId 的 prompt → running（round 不变）
  const ownedEvents = [turnStart(5, 1), userMessage(6, '本轮派发 prompt', { kind: 'user', rpcId: 'req-1' })]
  const owned = await setup({ task: queued, events: ownedEvents, dispatch, linkStatus: 'queued' })
  const ownedResult = await handleWorkSessionEvent(owned.deps, SESSION, turnStart(5, 1))
  assert.equal(ownedResult?.status, 'running')
  assert.equal(owned.stores.tasks.get('task_q')?.status, 'running')
  assert.equal(owned.stores.tasks.get('task_q')?.round, 1)
  assert.equal(owned.stores.sessions.list().find((link) => link.sessionId === SESSION)?.status, 'running')

  // 2) auto-continue 的 turn（source.kind=plugin:…，无 rpcId）→ 不翻状态
  const autoEvents = [turnStart(5, 2), autoContinueMessage(6, '继续')]
  const auto = await setup({ task: taskOf('task_q', { status: 'queued', round: 1, dispatchId: 'dec_1' }), events: autoEvents, dispatch, linkStatus: 'queued' })
  const autoResult = await handleWorkSessionEvent(auto.deps, SESSION, turnStart(5, 2))
  assert.equal(autoResult?.status, 'queued')
  assert.equal(auto.stores.tasks.get('task_q')?.status, 'queued')
  assert.equal(auto.stores.sessions.list().find((link) => link.sessionId === SESSION)?.status, 'queued')

  // 3) 迟到的另一 requestId prompt → 不翻状态
  const foreign = await setup({
    task: taskOf('task_q', { status: 'queued', round: 1, dispatchId: 'dec_1' }),
    events: [turnStart(5, 1), userMessage(6, '别的请求', { kind: 'user', rpcId: 'req-other' })],
    dispatch, linkStatus: 'queued',
  })
  assert.equal((await handleWorkSessionEvent(foreign.deps, SESSION, turnStart(5, 1)))?.status, 'queued')

  // 4) 真实顺序：turn/start 时事件里还没 prompt（但已有 turn/start）→ 保持 queued；user/message 到达后 → running
  const events: SessionEventLike[] = [turnStart(5, 1)]
  const deferred = await setup({ task: taskOf('task_q', { status: 'queued', round: 1, dispatchId: 'dec_1' }), events, dispatch, linkStatus: 'queued' })
  assert.equal((await handleWorkSessionEvent(deferred.deps, SESSION, events[0] as SessionEventLike))?.status, 'queued')
  assert.equal(deferred.stores.tasks.get('task_q')?.status, 'queued')
  events.push(userMessage(6, '本轮派发 prompt', { kind: 'user', rpcId: 'req-1' }))
  const applied = await handleWorkSessionEvent(deferred.deps, SESSION, events[1] as SessionEventLike)
  assert.equal(applied?.status, 'running')
  assert.equal(deferred.stores.tasks.get('task_q')?.status, 'running')
})

test('inbox source claims same-round recovery; turn/start clears awaiting; completed moves to review with same round', async () => {
  const events: SessionEventLike[] = []
  const { stores, deps } = await setup({ task: taskOf('task_a', { round: 3 }), events })
  const takeover: string[] = []
  const depsWithSpy = { ...deps, onAutoContinueTakeover: (taskId: string) => takeover.push(taskId) }
  await handleWorkSessionEvent(depsWithSpy, SESSION, turnEnd(81, 1, 'error'))
  assert.deepEqual(takeover, ['task_a'])
  assert.equal(stores.tasks.get('task_a')?.awaitingAutoContinue?.claimedAt, undefined)
  const claimed = await handleWorkSessionEvent(depsWithSpy, SESSION, autoContinueSplice(82))
  assert.equal(claimed?.status, 'running')
  assert.equal(stores.tasks.get('task_a')?.round, 3)
  assert.equal(stores.tasks.get('task_a')?.status, 'running')
  assert.equal(stores.tasks.get('task_a')?.awaitingAutoContinue?.claimedAt, 3000)

  events.push(turnStart(83, 1), assistant(84, 1, [{ type: 'text', text: '完成' }]))
  await handleWorkSessionEvent(depsWithSpy, SESSION, events[0] as SessionEventLike)
  assert.equal(stores.tasks.get('task_a')?.awaitingAutoContinue, undefined)
  assert.equal(stores.tasks.get('task_a')?.round, 3)
  await handleWorkSessionEvent(depsWithSpy, SESSION, turnEnd(85, 1, 'completed'))
  assert.equal(stores.tasks.get('task_a')?.status, 'review')
  assert.equal(stores.tasks.get('task_a')?.round, 3)
  assert.equal(stores.tasks.get('task_a')?.reportPending?.since, 2000)
})

test('watchdog turns awaiting into review+reportPending and notifies (does not auto re-dispatch)', async () => {
  const agentState: { status: 'idle' | 'running'; inbox: { nextTurn: unknown[]; nextStep: unknown[] } } = {
    status: 'running', inbox: { nextTurn: [], nextStep: [] },
  }
  const { stores, ctx } = await setup({ task: taskOf('task_w'), agent: agentState })
  const notable: Array<{ taskId: string; reason: string }> = []
  const tracker = createWorkStatusTracker({
    ctx: ctx as never,
    stores,
    now: () => 5000,
    watchdogMs: 20,
    notifyRecoveryExhausted: async (task, info) => { notable.push({ taskId: task.id, reason: info.reason }) },
  })
  await tracker.handleEvent(SESSION, turnEnd(1, 1, 'error'))
  assert.equal(stores.tasks.get('task_w')?.awaitingAutoContinue?.reason, 'error')
  await new Promise((resolve) => setTimeout(resolve, 45))
  // agent 还在 running → watchdog 不补 review，重排
  assert.equal(stores.tasks.get('task_w')?.status, 'running')
  assert.equal(stores.tasks.get('task_w')?.awaitingAutoContinue?.reason, 'error')
  assert.equal(notable.length, 0)
  agentState.status = 'idle'
  await new Promise((resolve) => setTimeout(resolve, 45))
  assert.equal(stores.tasks.get('task_w')?.status, 'review')
  assert.equal(stores.tasks.get('task_w')?.awaitingAutoContinue, undefined)
  assert.equal(stores.tasks.get('task_w')?.reportPending?.since, 5000)
  assert.deepEqual(notable, [{ taskId: 'task_w', reason: 'error' }])
  tracker.dispose()
})

test('watchdog defers while inbox has pending nextTurn input', async () => {
  const agentState = { status: 'idle' as const, inbox: { nextTurn: [{}], nextStep: [] as unknown[] } }
  const { stores, ctx } = await setup({ task: taskOf('task_w2'), agent: agentState })
  const tracker = createWorkStatusTracker({ ctx: ctx as never, stores, now: () => 5000, watchdogMs: 15 })
  await tracker.handleEvent(SESSION, turnEnd(1, 1, 'error'))
  await new Promise((resolve) => setTimeout(resolve, 35))
  assert.equal(stores.tasks.get('task_w2')?.status, 'running')
  agentState.inbox.nextTurn.length = 0
  await new Promise((resolve) => setTimeout(resolve, 35))
  assert.equal(stores.tasks.get('task_w2')?.status, 'review')
  tracker.dispose()
})

test('leaving running clears awaitingAutoContinue (sub-state cannot survive status transitions)', async () => {
  const { stores } = await setup({ task: taskOf('task_a') })
  await handleWorkSessionEvent({
    ctx: createFakeCtx({
      services: { sessions: { get: async () => ({ id: SESSION, events: [] }) } },
    }) as never,
    stores,
    now: () => 9000,
  }, SESSION, turnEnd(1, 1, 'error'))
  assert.equal(stores.tasks.get('task_a')?.awaitingAutoContinue !== undefined, true)
  const result = await transitionTask(
    { stores, now: () => 9001 },
    { taskId: 'task_a', to: 'blocked', actor: 'commander_tool', context: { blockReason: '人手暂停' }, mutate: () => ({ block: { reason: '人手暂停', code: 'manual', since: 9001 } }) },
  )
  assert.equal(result.ok, true)
  assert.equal(stores.tasks.get('task_a')?.status, 'blocked')
  assert.equal(stores.tasks.get('task_a')?.awaitingAutoContinue, undefined)
})

test('dispatch session gate: running agent / pending inbox block; idle+empty allows', async () => {
  const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  let agent: unknown = { status: 'running', inbox: { nextTurn: [], nextStep: [] } }
  const ctx = createFakeCtx({ services: { agents: { get: () => agent } } })
  const blocked = await checkDispatchSessionGate({ ctx: ctx as never, stores, sessionId: SESSION })
  assert.equal(blocked?.code, 'session_busy')
  agent = { status: 'idle', inbox: { nextTurn: [{}], nextStep: [] } }
  assert.equal((await checkDispatchSessionGate({ ctx: ctx as never, stores, sessionId: SESSION }))?.code, 'session_queued')
  agent = { status: 'idle', inbox: { nextTurn: [], nextStep: [{}] } }
  assert.equal((await checkDispatchSessionGate({ ctx: ctx as never, stores, sessionId: SESSION }))?.code, 'session_queued')
  agent = { status: 'idle', inbox: { nextTurn: [], nextStep: [] } }
  assert.equal(await checkDispatchSessionGate({ ctx: ctx as never, stores, sessionId: SESSION }), undefined)
  // 没有 agents 服务（旧宿主）→ 不阻断
  assert.equal(await checkDispatchSessionGate({ ctx: createFakeCtx() as never, stores, sessionId: SESSION }), undefined)
})

test('round-trip user/message on another session does not affect this task', async () => {
  const dispatch = dispatchOf('dec_1', 'task_q', 'req-1')
  const { stores, deps } = await setup({
    task: taskOf('task_q', { status: 'queued', round: 1, dispatchId: 'dec_1' }),
    events: [userMessage(1, 'x', { kind: 'user', rpcId: 'req-1' })],
    dispatch, linkStatus: 'queued',
  })
  const res = await handleWorkSessionEvent(deps, OTHER, userMessage(1, 'x', { kind: 'user', rpcId: 'req-1' }))
  assert.equal(res, null)
  assert.equal(stores.tasks.get('task_q')?.status, 'queued')
})

test('recovery-exhausted notice: background sync, do not auto re-dispatch, ask user first', () => {
  const text = buildRecoveryExhaustedText({ task: taskOf('task_x', { round: 2 }), sessionId: SESSION, reason: 'error', at: 5000 })
  assert.ok(text.startsWith(RECOVERY_EXHAUSTED_MARKER))
  assert.match(text, /不要自动续派/u)
  assert.match(text, /先问用户/u)
  assert.match(text, /reportPending/u)
  assert.match(text, /taskId=task_x sessionId=session-work round=2/u)
})

test('replay (trimmed real seq81–121 shape): error → auto-continue splice → turn/start → error → splice → turn/start → completed', async () => {
  const events: SessionEventLike[] = []
  const { stores, deps } = await setup({ task: taskOf('task_replay', { round: 1 }), events })
  const feed = async (event: SessionEventLike) => {
    events.push(event)
    await handleWorkSessionEvent(deps, SESSION, event)
  }
  const splice = (seq: number): SessionEventLike => ({
    seq, type: 'agent/inbox/spliced',
    data: { target: 'next-turn', start: 0, inserted: [{ id: `m${seq}`, source: { kind: AUTO_CONTINUE_SOURCE_KIND } }] },
  })
  await feed(turnEnd(81, 1, 'error', { error: { message: 'Concurrency limit exceeded for account, please retry later', code: 'PI_AI_ERROR' } }))
  assert.equal(stores.tasks.get('task_replay')?.awaitingAutoContinue?.reason, 'error')
  await feed(splice(82))
  assert.equal(typeof stores.tasks.get('task_replay')?.awaitingAutoContinue?.claimedAt, 'number')
  await feed(turnStart(83, 2))
  assert.equal(stores.tasks.get('task_replay')?.awaitingAutoContinue, undefined)
  await feed(turnEnd(114, 2, 'error'))
  assert.equal(stores.tasks.get('task_replay')?.awaitingAutoContinue?.reason, 'error')
  await feed(splice(115))
  await feed(turnStart(118, 3))
  assert.equal(stores.tasks.get('task_replay')?.awaitingAutoContinue, undefined)
  await feed(userMessage(121, '继续', { kind: AUTO_CONTINUE_SOURCE_KIND }))
  await feed(assistant(122, 3, [{ type: 'text', text: '最终答复' }]))
  await feed(turnEnd(123, 3, 'completed'))
  const task = stores.tasks.get('task_replay')
  assert.equal(task?.status, 'review')
  assert.equal(task?.round, 1)
  assert.equal(task?.reportPending?.sessionId, SESSION)
})
