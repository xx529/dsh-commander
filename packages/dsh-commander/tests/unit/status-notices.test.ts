// 看板人工状态变更通知服务单测：合并、去重、下一轮边界、立即触发/失败回退。
import test from 'node:test'
import assert from 'node:assert/strict'
import type { AgentLike } from '../../src/host/dsh-types.ts'
import type { TaskStatus } from '../../src/host/schema.ts'
import type { DeliverResult } from '../../src/host/session/deliver.ts'
import {
  buildTaskStatusNoticeText,
  createTaskStatusNotices,
  type TaskStatusNotices,
} from '../../src/host/tasks/status-notices.ts'
import { createFakeCtx } from '../fakes/fakes.ts'

const COMMANDER = 'session-commander'

const commanderAgent = (): AgentLike => ({ id: COMMANDER, session: { id: COMMANDER } })

interface SentFollowup {
  text: string
  requestId: string
  options: Record<string, unknown>
}

function setup(options: { failDelivery?: boolean; getTaskStatus?: (taskId: string) => TaskStatus | undefined } = {}): { ctx: ReturnType<typeof createFakeCtx>; notices: TaskStatusNotices; followups: SentFollowup[] } {
  const ctx = createFakeCtx()
  const followups: SentFollowup[] = []
  const deliverer = {
    async deliverContextMessage(text: string, requestId: string, opts: Record<string, unknown>): Promise<DeliverResult> {
      if (options.failDelivery === true) throw new Error('delivery failed')
      followups.push({ text, requestId, options: opts })
      return { accepted: true, queued: false, busy: false, sessionId: COMMANDER }
    },
  }
  const notices = createTaskStatusNotices({
    ctx,
    deliverer,
    commanderSessionId: () => COMMANDER,
    ...(options.getTaskStatus !== undefined ? { getTaskStatus: options.getTaskStatus } : {}),
  })
  return { ctx, notices, followups }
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

async function runStep(notices: TaskStatusNotices, options: StepOptions = {}): Promise<Record<string, unknown>> {
  const messages = options.messages ?? [claimedMessage()]
  const payload = {
    agent: options.agent ?? commanderAgent(),
    messages,
    turn: 1,
    step: options.step ?? 1,
  }
  const decision = await notices.handlePreStep(payload, async () => (options.reject === true
    ? { kind: 'reject' }
    : { kind: 'enter', messages }))
  return decision as Record<string, unknown>
}

function textOfFirstNotice(decision: Record<string, unknown>): string {
  const messages = decision.messages as Array<{ content?: Array<{ text?: string }> }> | undefined
  assert.ok(Array.isArray(messages))
  const notice = messages.find((message) => String(message.content?.[0]?.text ?? '').includes('[task-status]'))
  assert.notEqual(notice, undefined)
  return String(notice?.content?.[0]?.text ?? '')
}

test('buildTaskStatusNoticeText: 只带 taskId + from→to，按时间排序', () => {
  const text = buildTaskStatusNoticeText([
    { taskId: 'task_b', from: 'queued', to: 'cancelled', at: 200 },
    { taskId: 'task_a', from: 'review', to: 'done', at: 100 },
  ], false)
  assert.match(text, /^\[task-status\]/u)
  assert.match(text, /task_a: review → done/u)
  assert.match(text, /task_b: queued → cancelled/u)
  assert.ok(text.indexOf('task_a') < text.indexOf('task_b'))
  assert.match(text, /count=2/u)
  assert.equal(text.includes('title'), false)
})

test('非运行取消/验收/归档：不 followup；下一轮 pre-step 合并成一条注入；后续轮不重复', async () => {
  const { notices, followups } = setup()
  await notices.record({ taskId: 'task_a', title: '权限配置', from: 'review', to: 'done', at: 100 })
  await notices.record({ taskId: 'task_b', title: '任务二', from: 'queued', to: 'cancelled', at: 200 })
  assert.equal(notices.pending(), 2)
  assert.equal(followups.length, 0, '静默路径不得触发 followup')

  const first = await runStep(notices)
  const messages = first.messages as unknown[]
  assert.equal(messages.length, 2, 'claimed 批次 + 一条合并通知')
  const text = textOfFirstNotice(first)
  assert.match(text, /task_a: review → done/u)
  assert.match(text, /task_b: queued → cancelled/u)
  assert.match(text, /count=2/u)
  assert.match(text, /不要因此额外行动/u)
  const notice = (first.messages as Array<{ content?: Array<{ text?: string }>; source?: Record<string, unknown> }>)
    .find((message) => String(message.content?.[0]?.text ?? '').includes('[task-status]'))
  assert.equal(notice?.source?.['previewTitle'], '看板状态 · 权限配置 待验收→已验收 等2项')
  assert.equal(notices.pending(), 0)
  assert.equal(followups.length, 0)

  // 同一轮 step 2 / 下一轮：pending 已清空，不再出现。
  const second = await runStep(notices, { step: 2 })
  assert.equal((second.messages as unknown[]).length, 1)
  const nextTurn = await runStep(notices)
  assert.equal((nextTurn.messages as unknown[]).length, 1)
})

test('同一任务多条变更只报最终状态一次（review→done→archived 报 review→archived）', async () => {
  const { notices } = setup()
  await notices.record({ taskId: 'task_a', from: 'review', to: 'done', at: 100 })
  await notices.record({ taskId: 'task_a', from: 'done', to: 'archived', at: 200 })
  assert.equal(notices.pending(), 1)
  const decision = await runStep(notices)
  const text = textOfFirstNotice(decision)
  assert.match(text, /task_a: review → archived/u)
  assert.equal(text.includes('review → done'), false)
  assert.match(text, /count=1/u)
})

test('去重：同 taskId+to+at 在注入前后都不会重复', async () => {
  const { notices, followups } = setup()
  const change = { taskId: 'task_a', from: 'review', to: 'done', at: 100 } as const
  await notices.record(change)
  await notices.record(change)
  assert.equal(notices.pending(), 1)
  await runStep(notices)
  assert.equal(notices.pending(), 0)

  // 已注入过的同一变更再次上报（例如路由重放）→ 忽略，不再进下一轮。
  await notices.record(change)
  assert.equal(notices.pending(), 0)
  const decision = await runStep(notices)
  assert.equal((decision.messages as unknown[]).length, 1)
  assert.equal(followups.length, 0)
})

test('取消 running 任务：立即 followup 触发，且下一轮静默列表不重复', async () => {
  const { notices, followups } = setup()
  await notices.record({ taskId: 'task_r', title: '运行中的任务', from: 'running', to: 'cancelled', at: 300 })
  assert.equal(followups.length, 1)
  assert.match(followups[0]?.text ?? '', /人从看板取消了正在运行的任务/u)
  assert.match(followups[0]?.text ?? '', /task_r: running → cancelled/u)
  assert.equal(followups[0]?.options['previewTitle'], '看板状态 · 运行中的任务 运行中→已取消')
  assert.equal(notices.pending(), 0)

  const decision = await runStep(notices)
  assert.equal((decision.messages as unknown[]).length, 1)
  assert.equal(followups.length, 1)
})

test('running 取消后、立即投递前又被归档：仍立即触发一次，报最终态', async () => {
  const { notices, followups } = setup()
  await Promise.all([
    notices.record({ taskId: 'task_ua', from: 'running', to: 'cancelled', at: 300 }),
    notices.record({ taskId: 'task_ua', from: 'cancelled', to: 'archived', at: 301 }),
  ])
  assert.equal(followups.length, 1)
  assert.match(followups[0]?.text ?? '', /task_ua: running → archived/u)
  assert.equal(notices.pending(), 0)
})

test('running 取消立即投递失败：回到 pending，下一轮按静默列表补一次', async () => {
  const { notices, followups } = setup({ failDelivery: true })
  await notices.record({ taskId: 'task_r', title: '运行中的任务', from: 'running', to: 'cancelled', at: 300 })
  assert.equal(followups.length, 0)
  assert.equal(notices.pending(), 1)
  const decision = await runStep(notices)
  const text = textOfFirstNotice(decision)
  assert.match(text, /task_r: running → cancelled/u)
  assert.match(text, /背景同步/u)
  assert.equal(notices.pending(), 0)
})

test('同一时刻取消两个 running 任务：串行处理，不丢变更', async () => {
  const { notices, followups } = setup()
  await Promise.all([
    notices.record({ taskId: 'task_r1', from: 'running', to: 'cancelled', at: 301 }),
    notices.record({ taskId: 'task_r2', from: 'running', to: 'cancelled', at: 302 }),
  ])
  assert.ok(followups.length >= 1)
  const all = followups.map((item) => item.text).join('\n')
  assert.match(all, /task_r1: running → cancelled/u)
  assert.match(all, /task_r2: running → cancelled/u)
  assert.equal(notices.pending(), 0)
})

test('非指挥官 agent 不注入，pending 保留到当前任下一轮', async () => {
  const { notices } = setup()
  await notices.record({ taskId: 'task_a', from: 'review', to: 'done', at: 100 })
  const workAgent: AgentLike = { id: 'session-work', session: { id: 'session-work' } }
  const decision = await runStep(notices, { agent: workAgent })
  assert.equal((decision.messages as unknown[]).length, 1)
  assert.equal(notices.pending(), 1)

  const commander = await runStep(notices)
  assert.match(textOfFirstNotice(commander), /task_a: review → done/u)
  assert.equal(notices.pending(), 0)
})

test('空回合（step 1 + 无消息）与 reject 都保留 pending，等真正进入的 turn', async () => {
  const { notices } = setup()
  await notices.record({ taskId: 'task_a', from: 'review', to: 'done', at: 100 })
  const empty = await runStep(notices, { step: 1, messages: [] })
  assert.equal((empty.messages as unknown[]).length, 0)
  assert.equal(notices.pending(), 1)

  const rejected = await runStep(notices, { reject: true })
  assert.equal(rejected.kind, 'reject')
  assert.equal(notices.pending(), 1)

  const entered = await runStep(notices)
  assert.match(textOfFirstNotice(entered), /task_a: review → done/u)
  assert.equal(notices.pending(), 0)
})

test('注入前按任务当前状态校正：restore 到终态报当前终态', async () => {
  const { notices } = setup({ getTaskStatus: () => 'done' })
  await notices.record({ taskId: 'task_restore_done', from: 'review', to: 'archived', at: 100 })
  const decision = await runStep(notices)
  const text = textOfFirstNotice(decision)
  assert.match(text, /task_restore_done: review → done/u)
  assert.equal(text.includes('archived'), false)
  assert.equal(notices.pending(), 0)
})

test('注入前任务被恢复为非终态：丢弃 pending，不报旧取消', async () => {
  const { notices } = setup({ getTaskStatus: () => 'draft' })
  await notices.record({ taskId: 'task_restored', from: 'queued', to: 'cancelled', at: 200 })
  const decision = await runStep(notices)
  assert.equal((decision.messages as unknown[]).length, 1)
  assert.equal(notices.pending(), 0)
})

test('注入前任务绕一圈回到本轮起点：无净变化，不注入', async () => {
  const { notices } = setup({ getTaskStatus: () => 'done' })
  await notices.record({ taskId: 'task_roundtrip', from: 'done', to: 'archived', at: 100 })
  const decision = await runStep(notices)
  assert.equal((decision.messages as unknown[]).length, 1)
  assert.equal(notices.pending(), 0)
})

test('任务在注入前消失：丢弃 pending，不注入', async () => {
  const { notices } = setup({ getTaskStatus: () => undefined })
  await notices.record({ taskId: 'task_deleted', from: 'review', to: 'done', at: 100 })
  assert.equal(notices.pending(), 1)
  const decision = await runStep(notices)
  assert.equal((decision.messages as unknown[]).length, 1)
  assert.equal(notices.pending(), 0)
})

test('本轮已开始（step > 1）不注入，留到下一轮 step 1', async () => {
  const { notices } = setup()
  await notices.record({ taskId: 'task_mid', from: 'review', to: 'done', at: 100 })
  const mid = await runStep(notices, { step: 2 })
  assert.equal((mid.messages as unknown[]).length, 1)
  assert.equal(notices.pending(), 1)
  const next = await runStep(notices, { step: 1 })
  assert.match(textOfFirstNotice(next), /task_mid: review → done/u)
  assert.equal(notices.pending(), 0)
})

test('attach 在 fake ctx 上注册 agent/pre-step 监听并可幂等 dispose', () => {
  const { ctx, notices } = setup()
  const detach = notices.attach()
  assert.equal((ctx.listeners.get('agent/pre-step') ?? []).length, 1)
  detach()
  assert.equal((ctx.listeners.get('agent/pre-step') ?? []).length, 0)
  detach()
  assert.equal((ctx.listeners.get('agent/pre-step') ?? []).length, 0)
  notices.dispose()
})

test('人暂停（cause=pause）：下一轮静默注入，写清第N轮/人暂停/受阻/可恢复，单条用「任务暂停」标题', async () => {
  const { notices, followups } = setup()
  await notices.record({ taskId: 'task_p', title: '权限配置', from: 'running', to: 'blocked', at: 300, cause: 'pause', round: 2 })
  assert.equal(followups.length, 0, '暂停不得立即 followup（不立刻触发指挥官对话）')
  assert.equal(notices.pending(), 1)

  const decision = await runStep(notices)
  const text = textOfFirstNotice(decision)
  assert.match(text, /\[task-status\]/u)
  assert.match(text, /背景同步，不是新指令/u)
  assert.match(text, /「权限配置」taskId=task_p 第 2 轮：用户从看板暂停（运行中→受阻）/u)
  assert.match(text, /当前状态=受阻，可恢复运行/u)
  assert.match(text, /Host 不会自动恢复或续派/u)
  const notice = (decision.messages as Array<{ content?: Array<{ text?: string }>; source?: Record<string, unknown> }>)
    .find((message) => String(message.content?.[0]?.text ?? '').includes('[task-status]'))
  assert.equal(notice?.source?.['previewTitle'], '任务暂停 · 第 2 轮 · 权限配置')
  assert.equal(notices.pending(), 0)

  // 下一轮不重复：pending 已清空，再进入 pre-step 不会多出消息。
  const nextTurn = await runStep(notices)
  assert.equal((nextTurn.messages as unknown[]).length, 1)
  assert.equal(followups.length, 0)
})

test('暂停与其它人工变更合并：保持看板状态标题，暂停语义不丢', async () => {
  const { notices } = setup()
  await notices.record({ taskId: 'task_p', title: '权限配置', from: 'queued', to: 'blocked', at: 100, cause: 'pause', round: 1 })
  await notices.record({ taskId: 'task_a', title: '任务二', from: 'review', to: 'done', at: 200 })
  assert.equal(notices.pending(), 2)
  const decision = await runStep(notices)
  const text = textOfFirstNotice(decision)
  assert.match(text, /「权限配置」taskId=task_p 第 1 轮：用户从看板暂停（待运行→受阻）/u)
  assert.match(text, /task_a: review → done/u)
  assert.match(text, /count=2/u)
  const notice = (decision.messages as Array<{ content?: Array<{ text?: string }>; source?: Record<string, unknown> }>)
    .find((message) => String(message.content?.[0]?.text ?? '').includes('[task-status]'))
  assert.match(String(notice?.source?.['previewTitle'] ?? ''), /^看板状态 · /u)
})

test('同一暂停事件只记一次（同 taskId+to+at 去重）', async () => {
  const { notices, followups } = setup()
  const pause = { taskId: 'task_p', title: '权限配置', from: 'running', to: 'blocked', at: 300, cause: 'pause', round: 1 } as const
  await notices.record(pause)
  await notices.record(pause)
  assert.equal(notices.pending(), 1)
  assert.equal(followups.length, 0)
  await runStep(notices)
  await notices.record(pause)
  assert.equal(notices.pending(), 0, '注入后的同事件重放不得再次入队')
})

test('暂停后任务已被恢复：下一轮不报过期的「受阻」状态', async () => {
  const { notices } = setup({ getTaskStatus: () => 'running' })
  await notices.record({ taskId: 'task_p', title: '权限配置', from: 'running', to: 'blocked', at: 300, cause: 'pause', round: 1 })
  const decision = await runStep(notices)
  assert.equal((decision.messages as unknown[]).length, 1, 'pending 被校正丢弃，不应注入')
  assert.equal(notices.pending(), 0)
})
