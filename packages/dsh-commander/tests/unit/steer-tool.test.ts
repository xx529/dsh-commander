// commander_task_steer：运行中工作会话的追加指令（安全点、限长、幂等、审计、非 running 拒绝）。
// 契约：docs/architecture/steering-contract-patch.md。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createCommanderTools } from '../../src/host/tools/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { STEER_TEXT_MAX } from '../../src/host/config.ts'
import type { SessionEventLike } from '../../src/host/dsh-types.ts'
import type { TaskRecord, TaskStatus } from '../../src/host/schema.ts'
import { computeSteerKey, listSteerAudits } from '../../src/host/tasks/steering.ts'
import {
  createFakeAgent,
  createFakeAgents,
  createFakeCtx,
  createFakeSessionQuery,
  createFakeStorageDomain,
  createFakeTools,
} from '../fakes/fakes.ts'

interface SteerResult {
  ok?: false
  code?: string
  message?: string
  taskId?: string
  sessionId?: string
  round?: number
  action?: 'appended' | 'duplicate'
  taskStatus?: string
  requestId?: string
  steerKey?: string
  audit?: { at?: number; by?: string; commanderSessionId?: string; taskId?: string; sessionId?: string; round?: number; chars?: number; requestId?: string; steerKey?: string; eventSeq?: number }
}

interface SetupOptions {
  taskStatus?: TaskStatus
  agentStatus?: 'idle' | 'running'
  withAgent?: boolean
  withLink?: boolean
  events?: SessionEventLike[]
}

async function setup(options: SetupOptions = {}) {
  const domain = await createFakeStorageDomain().open(commanderDomainSpec)
  const stores = createStores(domain)
  await stores.config.update((current) => ({
    ...current,
    commander: { ...current.commander, sessionId: 'session-commander', workspaceId: 'ws-a' },
  }), 1)

  const agents = createFakeAgents()
  const workAgent = options.withAgent === false ? undefined : agents.add('session-work', { status: options.agentStatus ?? 'running' })
  const events = options.events ?? []
  const sessionQuery = createFakeSessionQuery(
    [{ id: 'session-work', cwd: '/tmp/ws-a', createdAt: 1 }],
    { events: { 'session-work': events } },
  )
  const toolsService = createFakeTools()
  const ctx = createFakeCtx({ services: { tools: toolsService, agents, sessionQuery } })
  const dispatchService = {
    dispatchTask: async () => ({ status: 'rejected' as const, code: 'not_used', message: 'not used' }),
    currentPending: () => null,
    prune: () => 0,
    decisions: {} as never,
  }

  const makeTools = async () => {
    const tools = createCommanderTools({
      ctx: ctx as never,
      stores,
      dispatchService: dispatchService as never,
      commanderSessionId: () => 'session-commander',
      now: () => 1_234,
      defineToolLoader: async () => (spec: unknown) => spec,
    })
    await tools.prepare()
    return tools
  }

  const taskStatus = options.taskStatus ?? 'running'
  const task: TaskRecord = {
    v: 1,
    id: 'task_steer',
    title: '运行中工作会话',
    goal: 'G',
    status: taskStatus,
    workspaceId: 'ws-a',
    priority: 'normal',
    commandId: '',
    assignments: ['session-work'],
    primarySessionId: 'session-work',
    acceptance: [],
    round: 1,
    timeline: [{ at: 1, type: 'created', text: 'created' }],
    version: 5,
    createdAt: 1,
    updatedAt: 1,
    lastActivityAt: 1,
  }
  await stores.tasks.put(task)
  if (options.withLink !== false) {
    await stores.sessions.upsert({
      v: 1,
      sessionId: 'session-work',
      workspaceId: 'ws-a',
      taskId: 'task_steer',
      role: 'work',
      mode: 'new',
      createdAt: 1,
      status: 'running',
      round: 1,
    })
  }

  const tools = await makeTools()
  const specs = tools.specs()
  assert.notEqual(specs, null)
  const spec = specs?.commander_task_steer as { execute: (args: Record<string, unknown>, exec: unknown) => Promise<unknown> }
  const exec = { agent: createFakeAgent({ sessionId: 'session-commander' }), signal: { throwIfAborted: () => undefined } }
  const call = async (args: Record<string, unknown>, runner = exec): Promise<SteerResult> => (await spec.execute(args, runner)) as SteerResult

  return { stores, agents, workAgent, events, tools, makeTools, call, exec }
}

test('steering appends one instruction as an ordinary user message at next-step, without changing the task', async () => {
  const { stores, workAgent, tools, call } = await setup()
  const instruction = '把范围收窄到只修登录，其余不要动'
  const result = await call({ taskId: 'task_steer', instruction, requestId: 'steer-req-1' })
  assert.equal(result.ok, undefined)
  assert.equal(result.action, 'appended')
  assert.equal(result.taskId, 'task_steer')
  assert.equal(result.sessionId, 'session-work')
  assert.equal(result.round, 1)
  assert.equal(result.taskStatus, 'running')
  assert.equal(result.audit?.by, 'commander')
  assert.equal(result.audit?.commanderSessionId, 'session-commander')
  assert.equal(result.audit?.chars, Array.from(instruction).length)
  assert.equal(result.audit?.taskId, 'task_steer')
  assert.equal(result.audit?.sessionId, 'session-work')

  assert.equal(workAgent?.steered.length, 1)
  assert.equal(workAgent?.followups.length, 0, 'steering must not use next-turn followup')
  assert.equal(workAgent?.injected.length, 0, 'steering must not use non-waking inject')
  assert.equal(workAgent?.cancels.length, 0, 'steering must not cancel/interrupt the turn')
  const message = workAgent?.steered[0] as { id?: string; role?: string; content?: Array<{ type?: string; text?: string }>; source?: Record<string, unknown> }
  assert.equal(typeof message.id, 'string')
  assert.equal(message.role, 'user')
  assert.equal(message.content?.length, 1)
  assert.equal(message.content?.[0]?.type, 'text')
  // 气泡正文只呈现 instruction：不包裹 system-reminder，也不带类型前缀/元信息。
  assert.equal(message.content?.[0]?.text, instruction)
  assert.equal(message.content?.[0]?.text?.includes('<system-reminder>'), false)
  assert.equal(message.content?.[0]?.text?.includes('[commander-steer]'), false)
  for (const meta of ['taskId=', 'sessionId=', 'round=', 'requestId=', 'insertedAt=']) {
    assert.equal(message.content?.[0]?.text?.includes(meta), false, `bubble must not expose ${meta}`)
  }
  // 呈现为用户消息，但审计元信息保留在 durable source 里。
  assert.equal(message.source?.kind, 'user')
  assert.equal(message.source?.commanderSteer, true)
  assert.equal(message.source?.actor, 'commander')
  assert.equal(message.source?.taskId, 'task_steer')
  assert.equal(message.source?.targetSessionId, 'session-work')
  assert.equal(message.source?.round, 1)
  assert.equal(message.source?.commanderSessionId, 'session-commander')
  assert.equal(message.source?.requestId, 'steer-req-1')
  assert.equal(message.source?.steerKey, result.steerKey)

  // 模型仍能读到 instruction（正文就是指令本身），且不改任务数据模型：状态/version/timeline 都不动。
  assert.equal(message.content?.[0]?.text, instruction)
  const stored = stores.tasks.get('task_steer')
  assert.equal(stored?.status, 'running')
  assert.equal(stored?.version, 5)
  assert.equal(stored?.timeline.length, 1)
  tools.dispose()
})

test('steering rejects a target that is not running and explains task/link/agent status', async () => {
  const review = await setup({ taskStatus: 'review' })
  const rejectedByTask = await review.call({ taskId: 'task_steer', instruction: '继续' })
  assert.equal(rejectedByTask.ok, false)
  assert.equal(rejectedByTask.code, 'not_running')
  assert.match(rejectedByTask.message ?? '', /task\.status=review/)
  assert.match(rejectedByTask.message ?? '', /commander_task_report|续派/)
  assert.equal(review.workAgent?.steered.length, 0)
  review.tools.dispose()

  const idle = await setup({ agentStatus: 'idle' })
  const rejectedByIdle = await idle.call({ taskId: 'task_steer', instruction: '继续' })
  assert.equal(rejectedByIdle.ok, false)
  assert.equal(rejectedByIdle.code, 'not_running')
  assert.match(rejectedByIdle.message ?? '', /agent\.status=idle/)
  assert.match(rejectedByIdle.message ?? '', /不会唤醒/)
  assert.equal(idle.workAgent?.steered.length, 0)
  idle.tools.dispose()

  const noAgent = await setup({ withAgent: false })
  const rejectedNoAgent = await noAgent.call({ taskId: 'task_steer', instruction: '继续' })
  assert.equal(rejectedNoAgent.ok, false)
  assert.equal(rejectedNoAgent.code, 'not_running')
  assert.match(rejectedNoAgent.message ?? '', /没有 live Agent/)
  noAgent.tools.dispose()

  const stolenLink = await setup()
  await stolenLink.stores.sessions.upsert({
    v: 1,
    sessionId: 'session-work',
    workspaceId: 'ws-a',
    taskId: 'task_other',
    role: 'work',
    mode: 'attach',
    createdAt: 2,
    status: 'running',
    round: 1,
  })
  const rejectedStolen = await stolenLink.call({ taskId: 'task_steer', instruction: '继续' })
  assert.equal(rejectedStolen.ok, false)
  assert.equal(rejectedStolen.code, 'not_running')
  assert.match(rejectedStolen.message ?? '', /已指向任务 'task_other'/)
  assert.equal(stolenLink.workAgent?.steered.length, 0)
  stolenLink.tools.dispose()
})

test('steering rejects overlength instructions instead of truncating', async () => {
  const { workAgent, tools, call } = await setup()
  const tooLong = 'x'.repeat(STEER_TEXT_MAX + 1)
  const result = await call({ taskId: 'task_steer', instruction: tooLong })
  assert.equal(result.ok, false)
  assert.equal(result.code, 'invalid_request')
  assert.match(result.message ?? '', new RegExp(String(STEER_TEXT_MAX)))
  assert.equal(workAgent?.steered.length, 0)

  const empty = await call({ taskId: 'task_steer', instruction: '   ' })
  assert.equal(empty.ok, false)
  assert.equal(empty.code, 'invalid_request')
  assert.equal(workAgent?.steered.length, 0)
  tools.dispose()
})

test('steering is idempotent for the same requestId (and for identical text without one)', async () => {
  const { workAgent, tools, call } = await setup()
  const first = await call({ taskId: 'task_steer', instruction: '先跑单测再改实现', requestId: 'retry-key' })
  const second = await call({ taskId: 'task_steer', instruction: '先跑单测再改实现', requestId: 'retry-key' })
  assert.equal(first.action, 'appended')
  assert.equal(second.action, 'duplicate')
  assert.equal(second.steerKey, first.steerKey)
  assert.equal(workAgent?.steered.length, 1, 'duplicate requestId must not deliver twice')

  // 同一轮内没有 requestId 的相同文本也按内容去重。
  const textFirst = await call({ taskId: 'task_steer', instruction: '补充：不要改公开 API' })
  const textSecond = await call({ taskId: 'task_steer', instruction: '补充：不要改公开 API' })
  assert.equal(textFirst.action, 'appended')
  assert.equal(textSecond.action, 'duplicate')
  assert.equal(workAgent?.steered.length, 2)

  // 新 requestId 是新的投递（允许重复发送同一句话）。
  const explicitAgain = await call({ taskId: 'task_steer', instruction: '先跑单测再改实现', requestId: 'retry-key-2' })
  assert.equal(explicitAgain.action, 'appended')
  assert.equal(workAgent?.steered.length, 3)
  tools.dispose()
})

test('steering audit is readable from the durable user/message source and dedupes across instances', async () => {
  const { agents, workAgent, events, tools, makeTools, call } = await setup()
  const first = await call({ taskId: 'task_steer', instruction: '改用方案 B，保留原验收', requestId: 'audit-req' })
  assert.equal(first.action, 'appended')

  // 模拟 DSH 把 steer 落成 durable user/message：正文是用户消息，source 保留完整审计字段。
  const steered = workAgent?.steered[0] as { content?: unknown; source?: Record<string, unknown> } | undefined
  assert.ok(steered)
  assert.equal(steered.source?.kind, 'user')
  events.push({
    seq: 11,
    time: 1_234,
    type: 'user/message',
    data: {
      message: { content: steered.content },
      source: steered.source,
    },
  })
  const audits = listSteerAudits(events)
  assert.deepEqual(audits, [{
    taskId: 'task_steer',
    sessionId: 'session-work',
    steerKey: first.steerKey,
    requestId: 'audit-req',
    at: 1_234,
    seq: 11,
  }])

  tools.dispose()
  // 新实例 = 内存去重已丢失；靠 durable 事件仍应识别重复，不再调用 steer。
  const secondTools = await makeTools()
  const secondSpecs = secondTools.specs()
  const secondSpec = secondSpecs?.commander_task_steer as { execute: (args: Record<string, unknown>, exec: unknown) => Promise<unknown> }
  const duplicate = (await secondSpec.execute(
    { taskId: 'task_steer', instruction: '改用方案 B，保留原验收', requestId: 'audit-req' },
    { agent: createFakeAgent({ sessionId: 'session-commander' }) },
  )) as SteerResult
  assert.equal(duplicate.action, 'duplicate')
  assert.equal(duplicate.audit?.eventSeq, 11)
  assert.equal(workAgent?.steered.length, 1, 'durable dedupe must not deliver twice across instances')
  secondTools.dispose()
  agents.list()
})

test('steering rejects non-commander callers and a sessionId that is not the current primary', async () => {
  const { workAgent, tools, call, exec } = await setup()
  const worker = { agent: createFakeAgent({ sessionId: 'session-worker' }), signal: { throwIfAborted: () => undefined } }
  const forbidden = await call({ taskId: 'task_steer', instruction: 'x' }, worker)
  assert.equal(forbidden.ok, false)
  assert.equal(forbidden.code, 'forbidden_scope')
  assert.equal(workAgent?.steered.length, 0)

  const mismatch = await call({ taskId: 'task_steer', instruction: 'x', sessionId: 'session-old' })
  assert.equal(mismatch.ok, false)
  assert.equal(mismatch.code, 'session_mismatch')
  assert.equal(workAgent?.steered.length, 0)

  // 正确定位仍然可投递，证明显式 sessionId 不是全面拒绝。
  const ok = await call({ taskId: 'task_steer', instruction: 'x', sessionId: 'session-work' })
  assert.equal(ok.action, 'appended')
  assert.equal(workAgent?.steered.length, 1)
  void exec
  tools.dispose()
})


test('legacy system-reminder steer events stay readable and keep durable dedupe', async () => {
  const { events, workAgent, tools, call } = await setup()
  const instruction = '旧会话里的补充指令'
  const requestId = 'legacy-req-1'
  const steerKey = computeSteerKey({ taskId: 'task_steer', sessionId: 'session-work', round: 1, instruction, requestId })
  events.push({
    seq: 7,
    time: 999,
    type: 'user/message',
    data: {
      message: { content: [{ type: 'text', text: `<system-reminder>\n[commander-steer] 指挥官补充指令\n${instruction}\n</system-reminder>` }] },
      source: {
        kind: 'commander-steer',
        actor: 'commander',
        taskId: 'task_steer',
        targetSessionId: 'session-work',
        round: 1,
        commanderSessionId: 'session-commander',
        requestId,
        steerKey,
        at: 999,
        chars: Array.from(instruction).length,
      },
    },
  })
  assert.deepEqual(listSteerAudits(events), [{
    taskId: 'task_steer',
    sessionId: 'session-work',
    steerKey,
    requestId,
    at: 999,
    seq: 7,
  }])
  const duplicate = await call({ taskId: 'task_steer', instruction, requestId })
  assert.equal(duplicate.action, 'duplicate')
  assert.equal(duplicate.audit?.eventSeq, 7)
  assert.equal(workAgent?.steered.length, 0, 'legacy durable event must still dedupe without redelivery')
  tools.dispose()
})
