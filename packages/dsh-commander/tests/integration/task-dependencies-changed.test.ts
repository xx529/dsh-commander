// 人操作依赖变更（POST /commander/tasks/:id/dependencies）的静默 context 注入：
// - 新增/删除/替换：不触发 followup/prompt，下一轮 pre-step 合并成一条 [task-dependencies-changed]；
// - 重复提交同一数组不注入；一次替换（去一条加一条）与下一轮前多次编辑各合并成一条；
// - [task-unblocked] 保持原有 followup 触发；与静默依赖变更同轮并存且不重复语义；
// - 与 [task-status] 同轮并存（各自独立事实，互不替代）。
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
  const bound = await webServer.invoke('POST', '/commander/binding', { mode: 'new', cwd: '/tmp/commander-ws', requestId: 'req_depchg_bind' })
  assert.equal(bound.status, 200)
  const commanderSessionId = controller.nextSessionId
  const agent = agents.add(commanderSessionId)
  return { webServer, controller, agents, stores, ctx, commanderSessionId, agent }
}

function seedTask(stores: ReturnType<typeof createStores>, overrides: Partial<TaskRecord> = {}): TaskRecord {
  const task: TaskRecord = {
    v: 1,
    id: 'task_dep_1',
    title: '依赖变更任务',
    goal: '验证依赖变更静默注入',
    status: 'draft',
    workspaceId: 'ws-a',
    priority: 'normal',
    commandId: '',
    assignments: [],
    acceptance: [],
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

async function setDeps(
  webServer: ReturnType<typeof createFakeWebServer>,
  taskId: string,
  dependsOn: string[],
  body: Record<string, unknown> = {},
): Promise<{ status: number; body: unknown }> {
  return webServer.invoke('POST', `/commander/tasks/${taskId}/dependencies`, {
    dependsOn,
    requestId: `req_depchg_${taskId}_${String(Math.random()).slice(2)}`,
    ...body,
  })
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

type PreStepListener = (payload: unknown, next: () => Promise<unknown>) => Promise<unknown>

/**
 * 走完 apply 注册的全部 agent/pre-step 监听（真实运行时是 waterfall 链）。
 * 不传 messages 时按「用户本轮消息」作为 claimed 批次。
 */
async function runPreStep(host: Host, options: { step?: number; messages?: unknown[] } = {}): Promise<Decision> {
  const listeners = (host.ctx.listeners.get('agent/pre-step') ?? []) as unknown as PreStepListener[]
  assert.ok(listeners.length >= 1, 'apply 应注册 agent/pre-step 监听')
  const claimed = options.messages ?? [{ id: 'user-1', role: 'user', content: [{ type: 'text', text: '用户本轮消息' }], source: { kind: 'user' } }]
  const payload = { agent: host.agent, messages: claimed, turn: 1, step: options.step ?? 1 }
  let index = 0
  const invoke = async (): Promise<unknown> => {
    if (index >= listeners.length) return { kind: 'enter', messages: claimed }
    const listener = listeners[index++] as PreStepListener
    return listener(payload, invoke)
  }
  return await invoke() as Decision
}

function noticeTexts(decision: Decision, marker = '[task-dependencies-changed]'): string[] {
  return decision.messages
    .map((message) => String(message.content?.[0]?.text ?? ''))
    .filter((text) => text.includes(marker))
}

test('新增依赖（被新门挡住）：静默注入下一轮可见，字段完整，后续轮不重复', async () => {
  const host = await setup()
  seedTask(host.stores, { id: 'task_up', title: '上游', status: 'running' })
  seedTask(host.stores, { id: 'task_down', title: '依赖注入任务', status: 'draft', round: 2 })

  const result = await setDeps(host.webServer, 'task_down', ['task_up'], { reason: '补充上游' })
  assert.equal(result.status, 200, JSON.stringify(result.body))
  assert.equal((result.body as { duplicate: boolean }).duplicate, false)
  assert.equal(host.agent.followups.length, 0, '静默路径不得触发 followup')
  assert.equal(host.controller.prompts.length, 0, '静默路径不得触发用户 prompt')

  const decision = await runPreStep(host)
  const texts = noticeTexts(decision)
  assert.equal(texts.length, 1, '合并为一条 [task-dependencies-changed]')
  const text = texts[0] ?? ''
  assert.match(text, /^<system-reminder>/u)
  assert.match(text, /看板人工依赖变更（背景同步，不是新指令；不要因此额外行动，按当前请求继续）/u)
  assert.match(text, /「依赖注入任务」taskId=task_down status=draft（草案） 第 2 轮：用户人工改了依赖（by=user at=\d{4}-\d{2}-\d{2}T/u)
  assert.match(text, /before=\(无\)/u)
  assert.match(text, /after=task_up/u)
  assert.match(text, /added=task_up/u)
  assert.match(text, /removed=\(无\)/u)
  assert.match(text, /reason=补充上游/u)
  assert.match(text, /ready=false gatingWaitingFor=task_up/u)
  assert.match(text, /Host 不自动派发、不改任务状态/u)
  assert.match(text, /count=1/u)
  const message = decision.messages.find((item) => String(item.content?.[0]?.text ?? '').includes('[task-dependencies-changed]'))
  assert.equal(message?.source.kind, 'commander-task-dependencies-changed')
  assert.equal(message?.source.form, 'notice')
  assert.equal(message?.source.summary, '看板任务依赖变更')
  assert.equal(message?.source.previewTitle, '依赖变更 · 依赖注入任务 · 第 2 轮')
  assert.match(String(message?.source.requestId ?? ''), /^task-dependencies-changed-[0-9a-f]{16}$/u)

  // 同一轮 step 2 / 下一轮不再出现。
  assert.equal(noticeTexts(await runPreStep(host, { step: 2 })).length, 0)
  assert.equal(noticeTexts(await runPreStep(host)).length, 0)
})

test('删除依赖（含删掉最后一条）：静默注入 before/after 与 ready，不新增 followup', async () => {
  const host = await setup()
  seedTask(host.stores, { id: 'task_up', title: '上游', status: 'running' })
  seedTask(host.stores, { id: 'task_down', title: '删边任务', status: 'draft', dependsOn: ['task_up'], dependencyNotifiedAt: 5 })

  const result = await setDeps(host.webServer, 'task_down', [])
  assert.equal(result.status, 200, JSON.stringify(result.body))
  assert.equal(host.stores.tasks.get('task_down')?.dependsOn, undefined)
  assert.equal(host.agent.followups.length, 0, '删边后 dependsOn 为空，不触发 [task-unblocked]')
  assert.equal(host.controller.prompts.length, 0)

  const decision = await runPreStep(host)
  const texts = noticeTexts(decision)
  assert.equal(texts.length, 1)
  const text = texts[0] ?? ''
  assert.match(text, /taskId=task_down status=draft（草案） 第 1 轮/u)
  assert.match(text, /before=task_up/u)
  assert.match(text, /after=\(无\)/u)
  assert.match(text, /added=\(无\)/u)
  assert.match(text, /removed=task_up/u)
  assert.match(text, /ready=true gatingWaitingFor=\(无\)/u)
  assert.equal(text.includes('reason='), false)
})

test('替换依赖（去一条加一条）合并成一条；重复提交同一数组不注入', async () => {
  const host = await setup()
  seedTask(host.stores, { id: 'task_up_a', title: '上游 A', status: 'running' })
  seedTask(host.stores, { id: 'task_up_b', title: '上游 B', status: 'running' })
  seedTask(host.stores, {
    id: 'task_down', title: '替换任务', status: 'running', dependsOn: ['task_up_a'],
    primarySessionId: 's-work', assignments: ['s-work'],
  })

  const replaced = await setDeps(host.webServer, 'task_down', ['task_up_b'], { reason: '换成 B' })
  assert.equal(replaced.status, 200, JSON.stringify(replaced.body))
  assert.equal((replaced.body as { duplicate: boolean }).duplicate, false)
  const duplicate = await setDeps(host.webServer, 'task_down', ['task_up_b'])
  assert.equal(duplicate.status, 200)
  assert.equal((duplicate.body as { duplicate: boolean }).duplicate, true)
  assert.equal(host.agent.followups.length, 0, '无交接材料时不触发 [task-handoff]')

  const decision = await runPreStep(host)
  const texts = noticeTexts(decision)
  assert.equal(texts.length, 1, '一次替换（删一条加一条）只注入一条')
  const text = texts[0] ?? ''
  assert.match(text, /taskId=task_down status=running（运行中）/u)
  assert.match(text, /before=task_up_a/u)
  assert.match(text, /after=task_up_b/u)
  assert.match(text, /added=task_up_b/u)
  assert.match(text, /removed=task_up_a/u)
  assert.match(text, /reason=换成 B/u)
  assert.match(text, /count=1/u)

  // 已注入后再次提交同一数组（仍是 duplicate）不产生新的注入。
  const again = await setDeps(host.webServer, 'task_down', ['task_up_b'])
  assert.equal((again.body as { duplicate: boolean }).duplicate, true)
  assert.equal(noticeTexts(await runPreStep(host)).length, 0)
})

test('同一任务下一轮前多次编辑合并为一条净变化；改去又改回不注入', async () => {
  const host = await setup()
  seedTask(host.stores, { id: 'task_up_a', title: '上游 A', status: 'running' })
  seedTask(host.stores, { id: 'task_up_b', title: '上游 B', status: 'running' })
  seedTask(host.stores, { id: 'task_merge', title: '合并任务', status: 'draft' })
  seedTask(host.stores, { id: 'task_roundtrip', title: '往返任务', status: 'draft' })

  assert.equal((await setDeps(host.webServer, 'task_merge', ['task_up_a'])).status, 200)
  assert.equal((await setDeps(host.webServer, 'task_merge', ['task_up_a', 'task_up_b'], { reason: '再补一条' })).status, 200)
  assert.equal((await setDeps(host.webServer, 'task_roundtrip', ['task_up_a'])).status, 200)
  assert.equal((await setDeps(host.webServer, 'task_roundtrip', [])).status, 200)

  const decision = await runPreStep(host)
  const texts = noticeTexts(decision)
  assert.equal(texts.length, 1, '只报有净变化的那个任务')
  const text = texts[0] ?? ''
  assert.match(text, /taskId=task_merge/u)
  assert.match(text, /before=\(无\)/u)
  assert.match(text, /after=task_up_a,task_up_b/u)
  assert.match(text, /added=task_up_a,task_up_b/u)
  assert.match(text, /removed=\(无\)/u)
  assert.match(text, /reason=再补一条/u)
  assert.match(text, /count=1/u)
  assert.equal(text.includes('task_roundtrip'), false)
})

test('依赖解锁仍触发 [task-unblocked] followup，并与静默依赖变更同轮并存', async () => {
  const host = await setup()
  seedTask(host.stores, { id: 'task_up_pending', title: '待运行上游', status: 'running' })
  seedTask(host.stores, { id: 'task_up_done', title: '已验收上游', status: 'done' })
  seedTask(host.stores, { id: 'task_down', title: '解锁任务', status: 'draft', dependsOn: ['task_up_pending'] })

  const result = await setDeps(host.webServer, 'task_down', ['task_up_done'])
  assert.equal(result.status, 200, JSON.stringify(result.body))
  assert.equal(host.agent.followups.length, 1, 'ready 后仍按原逻辑立即投 [task-unblocked]')
  const followup = host.agent.followups[0] as { content: Array<{ text: string }>; source: Record<string, unknown> }
  assert.match(String(followup.content?.[0]?.text ?? ''), /\[task-unblocked\] taskId=task_down status=draft/u)
  assert.equal(followup.source.kind, 'commander-task-unblocked')
  assert.equal(host.controller.prompts.length, 0)

  // 下一次对话（unblocked 触发的一轮）同时看到可行动提醒与静默依赖事实。
  const decision = await runPreStep(host, { messages: [followup] })
  const unblockedTexts = noticeTexts(decision, '[task-unblocked] taskId=')
  assert.equal(unblockedTexts.length, 1)
  const texts = noticeTexts(decision, '[task-dependencies-changed]')
  assert.equal(texts.length, 1)
  const text = texts[0] ?? ''
  assert.match(text, /before=task_up_pending/u)
  assert.match(text, /after=task_up_done/u)
  assert.match(text, /added=task_up_done/u)
  assert.match(text, /removed=task_up_pending/u)
  assert.match(text, /ready=true gatingWaitingFor=\(无\)/u)
  assert.match(text, /若同一轮还有依赖解锁\/上游交接提醒，按那些提醒处理，不要因本注入重复派发/u)
  assert.equal(host.agent.followups.length, 1, '依赖变更本身不额外触发 followup')
})

test('与 [task-status] 同轮并存：状态事实与依赖事实各自注入、互不替代', async () => {
  const host = await setup()
  seedTask(host.stores, { id: 'task_up', title: '上游', status: 'running' })
  seedTask(host.stores, {
    id: 'task_review', title: '验收任务', status: 'review', dependsOn: ['task_up'],
    acceptance: [{ id: 'acc_1', text: 'A', source: 'commander', state: 'evidence_present' }],
  })

  assert.equal((await setDeps(host.webServer, 'task_review', [])).status, 200)
  const accepted = await host.webServer.invoke('POST', '/commander/tasks/task_review/accept', {})
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body))
  assert.equal(host.agent.followups.length, 0, '两条都属于静默通道')

  const decision = await runPreStep(host)
  assert.equal(decision.messages.length, 3, 'claimed 消息 + [task-status] + [task-dependencies-changed]')
  const statusTexts = noticeTexts(decision, '[task-status]')
  const dependencyTexts = noticeTexts(decision, '[task-dependencies-changed]')
  assert.equal(statusTexts.length, 1)
  assert.equal(dependencyTexts.length, 1)
  assert.match(statusTexts[0] ?? '', /task_review: review → done/u)
  assert.match(dependencyTexts[0] ?? '', /taskId=task_review status=done（已验收）/u)
  assert.match(dependencyTexts[0] ?? '', /before=task_up/u)
  assert.match(dependencyTexts[0] ?? '', /after=\(无\)/u)
})
