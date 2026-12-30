// 派发确认上下文 next-step 注入（dispatch-confirm-next-step-contract-patch）：
// 仅 dispatch-confirm opt-in；running → agent.steer（next-step inbox）；idle/未知/无 steer → agent.followup；
// steer 抛错且未入队 → 回退 followup；已入队后报错 → 不重复注入；双失败 → prompt_failed 可重试。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDeliverer, DeliverError, type ContextDeliveryOptions } from '../../src/host/session/deliver.ts'
import { createFakeAgents, createFakeCtx } from '../fakes/fakes.ts'

const CONFIRM_TEXT =
  '[dispatch-confirm] 采用建议\ndecisionId=dec_1 taskId=task_1\ntarget=workspaceId:ws-a;mode:new'

function confirmOptions(overrides: Partial<ContextDeliveryOptions> = {}): ContextDeliveryOptions {
  return {
    kind: 'commander-dispatch-confirm',
    summary: '派发确认 · 采用建议',
    previewTitle: '确认卡 · 登录修复 · 第 1 轮',
    metadata: {
      protocol: 'dispatch-confirm',
      action: 'adopt',
      decisionId: 'dec_1',
      taskId: 'task_1',
      target: 'workspaceId:ws-a;mode:new',
    },
    steerWhileRunning: true,
    ...overrides,
  }
}

function setup(options: { status?: 'idle' | 'running'; withoutStatus?: boolean; withoutSteer?: boolean } = {}) {
  const agents = createFakeAgents()
  const agent = agents.add('cmd-1', { status: options.status ?? 'running' })
  if (options.withoutStatus === true) delete (agent as { status?: unknown }).status
  if (options.withoutSteer === true) delete (agent as { steer?: unknown }).steer
  const ctx = createFakeCtx({ services: { agents } })
  const binding = {
    view: () => ({ status: 'bound' as const, binding: { sessionId: 'cmd-1' } }),
    getStatus: () => 'bound' as const,
    markBroken: () => {},
  }
  const deliverer = createDeliverer({
    ctx: ctx as never,
    binding: binding as never,
    isBusy: () => agent.status === 'running',
  })
  return { deliverer, agent, agents }
}

const asRecord = (value: unknown): Record<string, unknown> => value as Record<string, unknown>

test('running 指挥官：dispatch-confirm 走 agent.steer（next-step），不 followup、不 cancel', async () => {
  const { deliverer, agent } = setup({ status: 'running' })
  const result = await deliverer.deliverContextMessage(CONFIRM_TEXT, 'req_inj_run_1', confirmOptions())
  assert.equal(result.accepted, true)
  assert.equal(result.sessionId, 'cmd-1')
  assert.equal(result.queued, true, '提交时处于 running（既有 queued 语义不变）')
  assert.equal(result.busy, true)
  assert.equal(agent.steered.length, 1)
  assert.equal(agent.followups.length, 0, 'running 时不能退回 next-turn followup')
  assert.equal(agent.cancels.length, 0)

  const message = asRecord(agent.steered[0])
  assert.equal(message.role, 'user')
  const content = message.content as Array<{ type: string; text: string }>
  assert.match(content[0]?.text ?? '', /^<system-reminder>\n\[dispatch-confirm\] 采用建议/)
  assert.match(content[0]?.text ?? '', /<\/system-reminder>$/)
  const source = asRecord(message.source)
  assert.equal(source.kind, 'commander-dispatch-confirm')
  assert.equal(source.form, 'notice')
  assert.equal(source.protocol, 'dispatch-confirm')
  assert.equal(source.action, 'adopt')
  assert.equal(source.decisionId, 'dec_1')
  assert.equal(source.taskId, 'task_1')
  assert.equal(source.target, 'workspaceId:ws-a;mode:new')
  assert.equal(source.requestId, 'req_inj_run_1')
  assert.equal(source.previewTitle, '确认卡 · 登录修复 · 第 1 轮')

  // 同一 requestId 重复确认：幂等，不再 steer/followup
  const repeated = await deliverer.deliverContextMessage(CONFIRM_TEXT, 'req_inj_run_1', confirmOptions())
  assert.equal(repeated.accepted, true)
  assert.equal(agent.steered.length, 1)
  assert.equal(agent.followups.length, 0)
})

test('idle 指挥官：dispatch-confirm 保持 followup（开启新回合）', async () => {
  const { deliverer, agent } = setup({ status: 'idle' })
  const result = await deliverer.deliverContextMessage(CONFIRM_TEXT, 'req_inj_idle_1', confirmOptions())
  assert.equal(result.accepted, true)
  assert.equal(result.queued, false)
  assert.equal(agent.followups.length, 1)
  assert.equal(agent.steered.length, 0)
  const message = asRecord(agent.followups[0])
  const source = asRecord(message.source)
  assert.equal(source.kind, 'commander-dispatch-confirm')
  assert.equal(source.requestId, 'req_inj_idle_1')
})

test('能力降级：status 缺失或 agent 无 steer 时仍 followup', async () => {
  const noStatus = setup({ withoutStatus: true })
  await noStatus.deliverer.deliverContextMessage(CONFIRM_TEXT, 'req_inj_nostatus_1', confirmOptions())
  assert.equal(noStatus.agent.followups.length, 1)
  assert.equal(noStatus.agent.steered.length, 0)

  const noSteer = setup({ status: 'running', withoutSteer: true })
  await noSteer.deliverer.deliverContextMessage(CONFIRM_TEXT, 'req_inj_nosteer_1', confirmOptions())
  assert.equal(noSteer.agent.followups.length, 1)
  assert.equal(noSteer.agent.steered.length, 0)
})

test('竞态回退：steer 抛错且未入队 → 用同一条消息 followup 一次', async () => {
  const { deliverer, agent } = setup({ status: 'running' })
  let steerAttempts = 0
  agent.steer = () => {
    steerAttempts += 1
    throw new Error('agent was released')
  }
  const result = await deliverer.deliverContextMessage(CONFIRM_TEXT, 'req_inj_race_1', confirmOptions())
  assert.equal(result.accepted, true)
  assert.equal(steerAttempts, 1)
  assert.equal(agent.followups.length, 1, '未入队时回退现有 followup 路径')
  const source = asRecord(asRecord(agent.followups[0]).source)
  assert.equal(source.kind, 'commander-dispatch-confirm')
  assert.equal(source.requestId, 'req_inj_race_1')
  // 重试同 requestId 不再投
  await deliverer.deliverContextMessage(CONFIRM_TEXT, 'req_inj_race_1', confirmOptions())
  assert.equal(steerAttempts, 1)
  assert.equal(agent.followups.length, 1)
})

test('竞态不重复：消息已进 next-step inbox 后 steer 才抛错 → 视为已送达，不再 followup', async () => {
  const { deliverer, agent } = setup({ status: 'running' })
  const inbox = { nextStep: [] as unknown[], nextTurn: [] as unknown[] }
  ;(agent as unknown as { inbox: typeof inbox }).inbox = inbox
  let steerCalls = 0
  agent.steer = (message: unknown) => {
    steerCalls += 1
    inbox.nextStep.push(message)
    throw new Error('wake failed after queue')
  }
  const result = await deliverer.deliverContextMessage(CONFIRM_TEXT, 'req_inj_queued_1', confirmOptions())
  assert.equal(result.accepted, true)
  assert.equal(steerCalls, 1)
  assert.equal(inbox.nextStep.length, 1)
  assert.equal(agent.followups.length, 0, '已入队后不能再 followup 造成重复')
  // 重复 requestId 直接幂等，不再 steer
  await deliverer.deliverContextMessage(CONFIRM_TEXT, 'req_inj_queued_1', confirmOptions())
  assert.equal(steerCalls, 1)
  assert.equal(inbox.nextStep.length, 1)
})

test('steer 与 followup 都失败 → prompt_failed 且不标记送达，同 requestId 可重试', async () => {
  const { deliverer, agent } = setup({ status: 'running' })
  const originalFollowup = agent.followup
  agent.steer = () => {
    throw new Error('steer boom')
  }
  agent.followup = () => {
    throw new Error('followup boom')
  }
  await assert.rejects(
    deliverer.deliverContextMessage(CONFIRM_TEXT, 'req_inj_fail_1', confirmOptions()),
    (error: unknown) => error instanceof DeliverError && error.code === 'prompt_failed' && /followup boom/u.test(error.message),
  )
  // 恢复 followup 后，同一 requestId 可以重新投递（失败未记入 delivered 幂等窗）
  agent.followup = originalFollowup
  const retried = await deliverer.deliverContextMessage(CONFIRM_TEXT, 'req_inj_fail_1', confirmOptions())
  assert.equal(retried.accepted, true)
  assert.equal(agent.followups.length, 1)
})

test('其他上下文注入不传 steerWhileRunning：running 指挥官仍走 followup（不改其它链路）', async () => {
  const { deliverer, agent } = setup({ status: 'running' })
  const options: ContextDeliveryOptions = {
    kind: 'commander-task-comment',
    summary: '任务评论',
    metadata: { taskId: 'task_1' },
  }
  await deliverer.deliverContextMessage('[task-comment] 评论正文', 'req_comment_1', options)
  assert.equal(agent.followups.length, 1)
  assert.equal(agent.steered.length, 0)
})
