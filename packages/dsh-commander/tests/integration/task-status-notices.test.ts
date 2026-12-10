// 人操作状态变更（accept/archive/cancel）的端到端注入：
// - 非 running 取消/验收/归档：不触发 followup/prompt，下一轮 pre-step 合并成一条 [task-status]；
// - running 取消：立即 followup 触发一轮，下一轮不重复；
// - 同一变更不重复，多次变更只报最终状态。
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import type { TaskRecord } from '../../src/host/schema.ts'
import {
  createFakeAgents,
  createFakeCtx,
  createFakeSessionController,
  createFakeStorageDomain,
  createFakeWebServer,
  createFakeWorkspaceRegistry,
  type FakeAgentRecord,
} from '../fakes/fakes.ts'

interface Host {
  webServer: ReturnType<typeof createFakeWebServer>
  controller: ReturnType<typeof createFakeSessionController>
  agents: ReturnType<typeof createFakeAgents>
  stores: ReturnType<typeof createStores>
  ctx: ReturnType<typeof createFakeCtx>
  commanderSessionId: string
  agent: FakeAgentRecord
}

async function setup(): Promise<Host> {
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
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-a', name: 'A', path: '/tmp/a', sessionIds: [] }]),
    },
  })
  await apply(ctx)
  const stores = createStores(await storage.open(commanderDomainSpec))
  const bound = await webServer.invoke('POST', '/commander/binding', { mode: 'new', cwd: '/tmp/commander-ws', requestId: 'req_status_bind' })
  assert.equal(bound.status, 200)
  const commanderSessionId = controller.nextSessionId
  const agent = agents.add(commanderSessionId)
  return { webServer, controller, agents, stores, ctx, commanderSessionId, agent }
}

function seedTask(stores: ReturnType<typeof createStores>, overrides: Partial<TaskRecord> = {}): TaskRecord {
  const task: TaskRecord = {
    v: 1,
    id: 'task_status_1',
    title: '状态通知任务',
    goal: '验证静默注入',
    status: 'review',
    workspaceId: 'ws-a',
    priority: 'normal',
    commandId: '',
    assignments: [],
    acceptance: [{ id: 'acc_1', text: 'A', source: 'commander', state: 'evidence_present' }],
    timeline: [{ at: 1, type: 'created', text: 'created' }],
    version: 1,
    createdAt: 1,
    updatedAt: 1,
    lastActivityAt: 1,
    ...overrides,
  }
  void stores.tasks.put(task)
  return task
}

interface NoticeMessage {
  id?: string
  content: Array<{ type: string; text: string }>
  source: Record<string, unknown>
}

interface Decision {
  kind: string
  messages: NoticeMessage[]
}

async function runPreStep(host: Host, options: { step?: number; messages?: unknown[] } = {}): Promise<Decision> {
  const listener = host.ctx.listeners.get('agent/pre-step')?.[0] as unknown as
    | ((payload: unknown, next: () => Promise<unknown>) => Promise<unknown>)
    | undefined
  assert.notEqual(listener, undefined, 'apply 应注册 agent/pre-step 监听')
  const claimed = options.messages ?? [{ id: 'user-1', role: 'user', content: [{ type: 'text', text: '用户本轮消息' }], source: { kind: 'user' } }]
  const decision = await listener?.(
    { agent: host.agent, messages: claimed, turn: 1, step: options.step ?? 1 },
    async () => ({ kind: 'enter', messages: claimed }),
  )
  return decision as Decision
}

function noticeTexts(decision: Decision): string[] {
  return decision.messages
    .map((message) => String(message.content?.[0]?.text ?? ''))
    .filter((text) => text.includes('[task-status]'))
}

test('accept + archive + 非运行 cancel：不发 followup/prompt，下一轮 pre-step 合并成一条', async () => {
  const host = await setup()
  seedTask(host.stores, { id: 'task_accept', status: 'review' })
  seedTask(host.stores, { id: 'task_archive', status: 'review' })
  seedTask(host.stores, { id: 'task_cancel', status: 'proposed' })

  assert.equal((await host.webServer.invoke('POST', '/commander/tasks/task_accept/accept', {})).status, 200)
  assert.equal((await host.webServer.invoke('POST', '/commander/tasks/task_archive/archive', {})).status, 200)
  assert.equal((await host.webServer.invoke('POST', '/commander/tasks/task_cancel/cancel', {})).status, 200)

  assert.equal(host.agent.followups.length, 0, '静默路径不得触发 followup')
  assert.equal(host.controller.prompts.length, 0, '静默路径不得触发用户 prompt')

  const decision = await runPreStep(host)
  const notices = noticeTexts(decision)
  assert.equal(notices.length, 1, '多条变更合并为一条通知')
  const text = notices[0] ?? ''
  assert.match(text, /^<system-reminder>/u)
  assert.match(text, /task_accept: review → done/u)
  assert.match(text, /task_archive: review → archived/u)
  assert.match(text, /task_cancel: proposed → cancelled/u)
  assert.match(text, /count=3/u)
  assert.match(text, /不要因此额外行动/u)
  assert.equal(text.includes('状态通知任务'), false, '不展开 title')
  const source = decision.messages.find((message) => String(message.content?.[0]?.text ?? '').includes('[task-status]'))?.source
  assert.equal(source?.kind, 'commander-task-status')
  assert.equal(source?.form, 'notice')
  assert.equal(host.agent.followups.length, 0)
  assert.equal(host.controller.prompts.length, 0)

  // 同一轮 step 2 / 下一轮不再出现。
  const step2 = await runPreStep(host, { step: 2 })
  assert.equal(noticeTexts(step2).length, 0)
  const nextTurn = await runPreStep(host)
  assert.equal(noticeTexts(nextTurn).length, 0)
})

test('同一任务多次变更只报最终状态一次；重复 accept 不重复', async () => {
  const host = await setup()
  seedTask(host.stores, { id: 'task_final', status: 'review' })

  assert.equal((await host.webServer.invoke('POST', '/commander/tasks/task_final/accept', {})).status, 200)
  // 已 done → 重复 accept 幂等，不产生新变更。
  assert.equal((await host.webServer.invoke('POST', '/commander/tasks/task_final/accept', {})).status, 200)
  assert.equal((await host.webServer.invoke('POST', '/commander/tasks/task_final/archive', {})).status, 200)

  const decision = await runPreStep(host)
  const notices = noticeTexts(decision)
  assert.equal(notices.length, 1)
  const text = notices[0] ?? ''
  assert.match(text, /task_final: review → archived/u)
  assert.equal(text.includes('review → done'), false)
  assert.match(text, /count=1/u)
  assert.equal(host.agent.followups.length, 0)

  // 已注入的同一变更不会在后续轮次再次出现。
  const nextTurn = await runPreStep(host)
  assert.equal(noticeTexts(nextTurn).length, 0)
})

test('取消 running 任务：立即 followup 触发一轮；同一变更下一轮不重复', async () => {
  const host = await setup()
  seedTask(host.stores, {
    id: 'task_running',
    status: 'running',
    primarySessionId: 'session-work-1',
    assignments: ['session-work-1'],
  })

  const response = await host.webServer.invoke('POST', '/commander/tasks/task_running/cancel', {})
  assert.equal(response.status, 200)

  assert.equal(host.agent.followups.length, 1, 'running 取消必须立即触发一轮')
  assert.equal(host.controller.prompts.length, 0)
  const followup = host.agent.followups[0] as { content: Array<{ text: string }>; source: Record<string, unknown> }
  const text = String(followup.content?.[0]?.text ?? '')
  assert.match(text, /人从看板取消了正在运行的任务/u)
  assert.match(text, /task_running: running → cancelled/u)
  assert.equal(followup.source.kind, 'commander-task-status')
  assert.equal(followup.source.form, 'notice')

  // 已从 pending 取出：下一轮静默列表不再重复。
  const decision = await runPreStep(host)
  assert.equal(noticeTexts(decision).length, 0)
  assert.equal(host.agent.followups.length, 1)
})

test('context 注入触发的一轮：静默状态通知与既有 [task-continue] 同轮共存', async () => {
  const host = await setup()
  seedTask(host.stores, { id: 'task_ctx', status: 'review' })
  assert.equal((await host.webServer.invoke('POST', '/commander/tasks/task_ctx/accept', {})).status, 200)

  const continueMessage = {
    id: 'ctx-continue-1',
    role: 'user',
    content: [{ type: 'text', text: '<system-reminder>\n[task-continue] taskId=task_ctx\n</system-reminder>' }],
    source: { kind: 'commander-task-continue', form: 'notice' },
  }
  const decision = await runPreStep(host, { messages: [continueMessage] })
  const texts = decision.messages.map((message) => String(message.content?.[0]?.text ?? ''))
  assert.equal(texts.length, 2)
  assert.match(texts[0] ?? '', /\[task-continue\]/u)
  assert.match(texts[1] ?? '', /\[task-status\]/u)
  assert.match(texts[1] ?? '', /task_ctx: review → done/u)
  assert.equal(host.agent.followups.length, 0)
})

test('取消非 running（queued/draft/blocked）保持静默，等下一轮', async () => {
  const host = await setup()
  seedTask(host.stores, { id: 'task_queued', status: 'queued', primarySessionId: 'session-work-2', assignments: ['session-work-2'] })
  seedTask(host.stores, { id: 'task_blocked', status: 'blocked', block: { reason: '等待人确认', code: 'manual', since: 1 } })

  assert.equal((await host.webServer.invoke('POST', '/commander/tasks/task_queued/cancel', {})).status, 200)
  assert.equal((await host.webServer.invoke('POST', '/commander/tasks/task_blocked/cancel', {})).status, 200)

  assert.equal(host.agent.followups.length, 0, '非 running 取消不得立即触发')
  const decision = await runPreStep(host)
  const text = noticeTexts(decision)[0] ?? ''
  assert.match(text, /task_queued: queued → cancelled/u)
  assert.match(text, /task_blocked: blocked → cancelled/u)
  assert.match(text, /count=2/u)
})
