// 看板人工依赖变更静默注入单测：合并、去重、下一轮边界、现状校正、文案字段。
import test from 'node:test'
import assert from 'node:assert/strict'
import type { AgentLike } from '../../src/host/dsh-types.ts'
import type { TaskRecord } from '../../src/host/schema.ts'
import {
  buildTaskDependenciesChangedText,
  createTaskDependencyNotices,
  type DependencyNoticeEntry,
  type TaskDependencyNotices,
} from '../../src/host/tasks/dependency-notices.ts'
import { createFakeCtx } from '../fakes/fakes.ts'

const COMMANDER = 'session-commander'

const commanderAgent = (): AgentLike => ({ id: COMMANDER, session: { id: COMMANDER } })

function task(id: string, overrides: Partial<TaskRecord> = {}): TaskRecord {
  return {
    v: 1, id, title: `标题-${id}`, goal: id, status: 'draft', workspaceId: 'ws', priority: 'normal', commandId: '',
    assignments: [], acceptance: [], timeline: [{ at: 1, type: 'created', text: 'created' }],
    version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1, ...overrides,
  }
}

function setup(tasks: TaskRecord[] = []): { ctx: ReturnType<typeof createFakeCtx>; notices: TaskDependencyNotices; tasks: Map<string, TaskRecord> } {
  const ctx = createFakeCtx()
  const map = new Map(tasks.map((item) => [item.id, item]))
  const notices = createTaskDependencyNotices({
    ctx,
    commanderSessionId: () => COMMANDER,
    getTask: (taskId) => map.get(taskId),
  })
  return { ctx, notices, tasks: map }
}

function claimedMessage(id = 'user-1'): Record<string, unknown> {
  return { id, role: 'user', content: [{ type: 'text', text: '用户本轮消息' }], source: { kind: 'user' } }
}

interface StepOptions {
  step?: number
  messages?: unknown[]
  agent?: AgentLike
  reject?: boolean
}

async function runStep(notices: TaskDependencyNotices, options: StepOptions = {}): Promise<Record<string, unknown>> {
  const messages = options.messages ?? [claimedMessage()]
  const payload = { agent: options.agent ?? commanderAgent(), messages, turn: 1, step: options.step ?? 1 }
  const decision = await notices.handlePreStep(payload, async () => (options.reject === true
    ? { kind: 'reject' }
    : { kind: 'enter', messages }))
  return decision as Record<string, unknown>
}

function noticeMessages(decision: Record<string, unknown>): Array<{ content?: Array<{ text?: string }>; source?: Record<string, unknown> }> {
  const messages = decision.messages as Array<{ content?: Array<{ text?: string }>; source?: Record<string, unknown> }> | undefined
  assert.ok(Array.isArray(messages))
  return messages.filter((message) => String(message.content?.[0]?.text ?? '').includes('[task-dependencies-changed]'))
}

test('buildTaskDependenciesChangedText: 逐条列出 before/after/added/removed/reason/ready/gatingWaitingFor，按时间排序', () => {
  const entries: DependencyNoticeEntry[] = [
    {
      taskId: 'task_b', title: '下游 B', status: 'running', at: 200,
      before: ['task_x'], after: ['task_y', 'task_z'], added: ['task_y', 'task_z'], removed: ['task_x'],
      reason: '换了上游', ready: false, gatingWaitingFor: ['task_y'], round: 2,
    },
    {
      taskId: 'task_a', title: '下游 A', status: 'draft', at: 100,
      before: [], after: [], added: [], removed: [], ready: true, gatingWaitingFor: [],
    },
  ]
  const text = buildTaskDependenciesChangedText(entries)
  assert.match(text, /^\[task-dependencies-changed\] 看板人工依赖变更（背景同步，不是新指令；不要因此额外行动，按当前请求继续）/u)
  assert.ok(text.indexOf('task_a') < text.indexOf('task_b'), '按 at 升序')
  assert.match(text, /「下游 B」taskId=task_b status=running（运行中） 第 2 轮：用户人工改了依赖（by=user at=1970-01-01T00:00:00\.200Z）/u)
  assert.match(text, /before=task_x/u)
  assert.match(text, /after=task_y,task_z/u)
  assert.match(text, /added=task_y,task_z/u)
  assert.match(text, /removed=task_x/u)
  assert.match(text, /reason=换了上游/u)
  assert.match(text, /ready=false gatingWaitingFor=task_y/u)
  assert.match(text, /before=\(无\)/u)
  assert.match(text, /after=\(无\)/u)
  assert.match(text, /gatingWaitingFor=\(无\)/u)
  assert.match(text, /Host 不自动派发、不改任务状态/u)
  assert.match(text, /依赖解锁\/上游交接提醒/u)
  assert.match(text, /count=2/u)
})

test('新增/删除/替换：静默进 pending，下一轮 pre-step 注入一条，后续轮不重复', async () => {
  const { notices, tasks } = setup([
    task('task_up_a', { title: '上游 A', status: 'running' }),
    task('task_up_b', { title: '上游 B', status: 'running' }),
    task('task_down', { title: '下游', status: 'running', round: 2, dependsOn: ['task_up_a'] }),
  ])
  // 替换（去掉一条又加一条）= 一条记录、含 added/removed。
  notices.record({
    taskId: 'task_down', title: '下游', status: 'running', at: 100,
    before: ['task_up_a'], after: ['task_up_b'], reason: '换了上游', round: 2,
  })
  tasks.set('task_down', { ...tasks.get('task_down') as TaskRecord, dependsOn: ['task_up_b'], updatedAt: 100 })
  assert.equal(notices.pending(), 1)

  const decision = await runStep(notices)
  assert.equal(decision.kind, 'enter')
  const messages = decision.messages as unknown[]
  assert.equal(messages.length, 2, 'claimed 批次 + 一条通知')
  const noticesInDecision = noticeMessages(decision)
  assert.equal(noticesInDecision.length, 1)
  const message = noticesInDecision[0] as { content: Array<{ text: string }>; source: Record<string, unknown> }
  const text = message.content[0]?.text ?? ''
  assert.match(text, /「下游」taskId=task_down status=running（运行中） 第 2 轮/u)
  assert.match(text, /before=task_up_a/u)
  assert.match(text, /after=task_up_b/u)
  assert.match(text, /added=task_up_b/u)
  assert.match(text, /removed=task_up_a/u)
  assert.match(text, /reason=换了上游/u)
  assert.match(text, /ready=false gatingWaitingFor=task_up_b/u)
  assert.match(text, /count=1/u)
  assert.equal(message.source.kind, 'commander-task-dependencies-changed')
  assert.equal(message.source.form, 'notice')
  assert.equal(message.source.summary, '看板任务依赖变更')
  assert.equal(message.source.previewTitle, '依赖变更 · 下游 · 第 2 轮')
  assert.match(String(message.source.requestId ?? ''), /^task-dependencies-changed-[0-9a-f]{16}$/u)
  assert.equal(notices.pending(), 0)

  // 同一轮后续 step / 后续轮不再出现。
  const step2 = await runStep(notices, { step: 2 })
  assert.equal(noticeMessages(step2).length, 0)
  const nextTurn = await runStep(notices)
  assert.equal(noticeMessages(nextTurn).length, 0)
})

test('同任务多次编辑合并成一条净变化；改去又改回不注入；重复键忽略', async () => {
  const { notices, tasks } = setup([
    task('task_up_a', { title: '上游 A', status: 'running' }),
    task('task_up_b', { title: '上游 B', status: 'running' }),
    task('task_down', { title: '下游', status: 'draft' }),
  ])
  notices.record({ taskId: 'task_down', title: '下游', status: 'draft', at: 100, before: [], after: ['task_up_a'] })
  // 同一个 key 重复上报不叠加。
  notices.record({ taskId: 'task_down', title: '下游', status: 'draft', at: 100, before: [], after: ['task_up_a'] })
  notices.record({ taskId: 'task_down', title: '下游', status: 'draft', at: 200, before: ['task_up_a'], after: ['task_up_a', 'task_up_b'], reason: '补一条' })
  tasks.set('task_down', { ...tasks.get('task_down') as TaskRecord, dependsOn: ['task_up_a', 'task_up_b'] })

  const decision = await runStep(notices)
  const noticesInDecision = noticeMessages(decision)
  assert.equal(noticesInDecision.length, 1)
  const text = String(noticesInDecision[0]?.content?.[0]?.text ?? '')
  assert.match(text, /before=\(无\)/u)
  assert.match(text, /after=task_up_a,task_up_b/u)
  assert.match(text, /added=task_up_a,task_up_b/u)
  assert.match(text, /removed=\(无\)/u)
  assert.match(text, /reason=补一条/u)
  assert.match(text, /count=1/u)
  assert.equal(notices.pending(), 0)

  // 改去又改回：净变化为零，不注入。
  const second = setup([task('task_roundtrip', { title: '往返', status: 'draft' })])
  second.notices.record({ taskId: 'task_roundtrip', title: '往返', status: 'draft', at: 100, before: [], after: ['task_up_a'] })
  second.notices.record({ taskId: 'task_roundtrip', title: '往返', status: 'draft', at: 200, before: ['task_up_a'], after: [] })
  assert.equal(second.notices.pending(), 0)
  const none = await runStep(second.notices)
  assert.equal(noticeMessages(none).length, 0)
})

test('下一轮边界：非指挥官 / step 2 / 拒绝 / 空回合都保留 pending；attach 幂等可 dispose', async () => {
  const { ctx, notices } = setup([task('task_down', { title: '下游', status: 'draft', dependsOn: ['task_up_a'] })])
  notices.record({ taskId: 'task_down', title: '下游', status: 'draft', at: 100, before: [], after: ['task_up_a'] })
  assert.equal((await runStep(notices, { agent: { id: 'other', session: { id: 'other' } } })).messages.length, 1)
  assert.equal(notices.pending(), 1)
  assert.equal((await runStep(notices, { step: 2 })).messages.length, 1)
  assert.equal(notices.pending(), 1)
  assert.equal((await runStep(notices, { reject: true })).kind, 'reject')
  assert.equal(notices.pending(), 1)
  const empty = await notices.handlePreStep(
    { agent: commanderAgent(), messages: [], turn: 1, step: 1 },
    async () => ({ kind: 'enter', messages: [] }),
  ) as { messages: unknown[] }
  assert.equal(empty.messages.length, 0)
  assert.equal(notices.pending(), 1)

  const detach = notices.attach()
  assert.equal((ctx.listeners.get('agent/pre-step') ?? []).length, 1)
  detach()
  assert.equal((ctx.listeners.get('agent/pre-step') ?? []).length, 0)
  assert.equal(notices.attach(), notices.attach(), '重复 attach 幂等')
  notices.dispose()
  assert.equal(notices.pending(), 0)
  assert.equal((ctx.listeners.get('agent/pre-step') ?? []).length, 0)
})

test('注入前按任务现状校正：任务不存在 / 依赖被其它路径改离 after / 回到 before 都丢弃', async () => {
  const missing = setup([task('task_gone', { title: '稍后删除', status: 'draft' })])
  missing.notices.record({ taskId: 'task_gone', title: '稍后删除', status: 'draft', at: 100, before: [], after: ['task_up_a'] })
  missing.tasks.delete('task_gone')
  assert.equal(noticeMessages(await runStep(missing.notices)).length, 0)
  assert.equal(missing.notices.pending(), 0)

  const superseded = setup([task('task_down', { title: '下游', status: 'draft', dependsOn: ['task_up_other'] })])
  superseded.notices.record({ taskId: 'task_down', title: '下游', status: 'draft', at: 100, before: [], after: ['task_up_a'] })
  assert.equal(noticeMessages(await runStep(superseded.notices)).length, 0)
  assert.equal(superseded.notices.pending(), 0)

  const reverted = setup([task('task_back', { title: '来回', status: 'draft' })])
  reverted.notices.record({ taskId: 'task_back', title: '来回', status: 'draft', at: 100, before: [], after: ['task_up_a'] })
  assert.equal(noticeMessages(await runStep(reverted.notices)).length, 0)
  assert.equal(reverted.notices.pending(), 0)
})

test('多任务合并为一条通知，标题取最早一条并标注等N项', async () => {
  const { notices, tasks } = setup([
    task('task_a', { title: '任务 A', status: 'draft' }),
    task('task_b', { title: '任务 B', status: 'proposed' }),
  ])
  notices.record({ taskId: 'task_b', title: '任务 B', status: 'proposed', at: 200, before: [], after: ['task_up_x'], round: 1 })
  notices.record({ taskId: 'task_a', title: '任务 A', status: 'draft', at: 100, before: ['task_up_y'], after: [], round: 3 })
  tasks.set('task_a', { ...tasks.get('task_a') as TaskRecord, dependsOn: undefined })
  tasks.set('task_b', { ...tasks.get('task_b') as TaskRecord, dependsOn: ['task_up_x'] })

  const decision = await runStep(notices)
  const noticesInDecision = noticeMessages(decision)
  assert.equal(noticesInDecision.length, 1)
  const text = String(noticesInDecision[0]?.content?.[0]?.text ?? '')
  assert.match(text, /count=2/u)
  assert.ok(text.indexOf('task_a') < text.indexOf('task_b'))
  assert.equal(noticesInDecision[0]?.source?.previewTitle, '依赖变更 · 任务 A 等2项 · 第 3 轮')
})
