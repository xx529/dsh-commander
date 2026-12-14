// 依赖编排集成（task-state-machine-final §6）：dispatch 守卫、单确认卡、accept 解锁提醒、
// 已开工下游的交接说明补投、cancel/archive 受阻提醒；Host 不自动派发、不自动改后继状态。
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { defaultWorkspaceRecord, type TaskRecord } from '../../src/host/schema.ts'
import {
  createFakeAgent, createFakeCtx, createFakeSessionController, createFakeStorageDomain, createFakeTools,
  createFakeWebServer, createFakeWorkspaceRegistry,
} from '../fakes/fakes.ts'

type ToolSpec = { execute: (args: unknown, exec: unknown) => Promise<unknown> }

async function setup() {
  const storage = createFakeStorageDomain()
  const webServer = createFakeWebServer()
  const controller = createFakeSessionController()
  const toolsService = createFakeTools()
  let liveAgent: { followup(message: unknown): void } | undefined
  const captured: Array<{ content?: Array<{ text?: string }>; source?: Record<string, unknown> }> = []
  liveAgent = { followup: (message) => { captured.push(message as typeof captured[number]) } }
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer,
      sessionController: controller,
      tools: toolsService,
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-a', name: 'A', path: '/tmp/a', sessionIds: [] }]),
      agents: { get: () => liveAgent, list: () => [] },
    },
  })
  await apply(ctx)
  const stores = createStores(await storage.open(commanderDomainSpec))
  await stores.workspaces.replaceAll([{ ...defaultWorkspaceRecord({ id: 'ws-a', name: 'A', path: '/tmp/a' }), allowed: true }])
  const bound = await webServer.invoke('POST', '/commander/binding', { mode: 'new', cwd: '/tmp/commander-ws', requestId: 'req_dep_bind' })
  assert.equal(bound.status, 200)
  const commanderSid = (bound.body as { binding: { sessionId: string } }).binding.sessionId
  const specOf = (name: string): ToolSpec => {
    const entry = toolsService.registered.find((item) => (item.definition as { name?: string }).name === name)
    assert.ok(entry !== undefined, `tool ${name} is registered`)
    return entry.definition as ToolSpec
  }
  const exec = { agent: createFakeAgent({ sessionId: commanderSid }), signal: { throwIfAborted: () => undefined } }
  const texts = (): string[] => captured
    .map((message) => (message.content ?? []).map((block) => block.text ?? '').join(''))
    .filter((text) => text.includes('[task-unblocked]') || text.includes('[task-dependency-blocked]') || text.includes('[task-handoff]'))
  return { stores, webServer, specOf, exec, texts, captured }
}

function seed(stores: ReturnType<typeof createStores>, overrides: Partial<TaskRecord> & { id: string }): TaskRecord {
  const task: TaskRecord = {
    v: 1,
    title: overrides.id,
    goal: 'G',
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

const acceptance = [{ id: 'acc_1', text: 'A', source: 'commander' as const, state: 'evidence_present' as const }]

test('dispatch: unmet dependency is rejected without creating a confirmation card', async () => {
  const host = await setup()
  seed(host.stores, { id: 'task_dep', status: 'review' })
  seed(host.stores, { id: 'task_next', status: 'draft', dependsOn: ['task_dep'] })
  const result = (await host.specOf('commander_task_dispatch').execute({ taskId: 'task_next', requestId: 'req_dep_1' }, host.exec)) as { status: string; code: string; message: string }
  assert.equal(result.status, 'rejected')
  assert.equal(result.code, 'dependency_unmet')
  assert.match(result.message, /task_dep/)
  const state = await host.webServer.invoke('GET', '/commander/state')
  assert.equal((state.body as { pendingDispatch: unknown }).pendingDispatch, null)
  assert.equal(host.stores.tasks.get('task_next')?.status, 'draft')
})

test('dispatch: another task with a pending card returns pending_dispatch_exists; same-task retry still allowed', async () => {
  const host = await setup()
  seed(host.stores, { id: 'task_a', status: 'draft' })
  seed(host.stores, { id: 'task_b', status: 'draft' })
  const first = (await host.specOf('commander_task_dispatch').execute({ taskId: 'task_a', requestId: 'req_card_a', prompt: '首派原文' }, host.exec)) as { status: string }
  assert.equal(first.status, 'needs_confirmation')
  const other = (await host.specOf('commander_task_dispatch').execute({ taskId: 'task_b', requestId: 'req_card_b' }, host.exec)) as { status: string; code: string }
  assert.equal(other.status, 'rejected')
  assert.equal(other.code, 'pending_dispatch_exists')
  const retry = (await host.specOf('commander_task_dispatch').execute({ taskId: 'task_a', requestId: 'req_card_a2', prompt: '首派原文' }, host.exec)) as { status: string }
  assert.equal(retry.status, 'needs_confirmation')
})

test('accept first success injects one [task-unblocked] and marks dependencyNotifiedAt; duplicate accept does not repeat', async () => {
  const host = await setup()
  seed(host.stores, { id: 'task_done_a', status: 'review', acceptance })
  seed(host.stores, { id: 'task_next_b', status: 'draft', dependsOn: ['task_done_a'] })
  seed(host.stores, { id: 'task_next_c', status: 'draft', dependsOn: ['task_done_a'] })
  const accepted = await host.webServer.invoke('POST', '/commander/tasks/task_done_a/accept', { requestId: 'req_accept_1' })
  assert.equal(accepted.status, 200)
  // 一次只投一条：两个 ready 后继，先投 updatedAt 较早的那条。
  assert.equal(host.texts().length, 1)
  assert.match(host.texts()[0] ?? '', /\[task-unblocked\] taskId=task_next_b/)
  assert.match(host.texts()[0] ?? '', /task_done_a/)
  const unblocked = host.captured.find((message) => (message.source?.kind as string | undefined) === 'commander-task-unblocked')
  assert.notEqual(unblocked, undefined)
  assert.equal(unblocked?.source?.form, 'notice')
  assert.equal(typeof unblocked?.source?.requestId, 'string')
  assert.equal(host.stores.tasks.get('task_next_b')?.dependencyNotifiedAt !== undefined, true)
  assert.equal(host.stores.tasks.get('task_next_c')?.dependencyNotifiedAt, undefined)
  // 幂等重复 accept 不再提醒
  await host.webServer.invoke('POST', '/commander/tasks/task_done_a/accept', {})
  assert.equal(host.texts().length, 1)
  // Host 只提醒，不改后继状态
  assert.equal(host.stores.tasks.get('task_next_b')?.status, 'draft')
  assert.equal(host.stores.tasks.get('task_next_c')?.status, 'draft')
})

test('accept with note reaches a dependent that already started through [task-handoff]; status and dispatch cadence stay unchanged', async () => {
  const host = await setup()
  seed(host.stores, { id: 'task_run_a', status: 'review', acceptance })
  seed(host.stores, { id: 'task_run_b', status: 'running', dependsOn: ['task_run_a'], primarySessionId: 's-work', assignments: ['s-work'] })
  const accepted = await host.webServer.invoke('POST', '/commander/tasks/task_run_a/accept', { note: '下游已开工：沿用 v2 接口，别重跑迁移', requestId: 'req_accept_running' })
  assert.equal(accepted.status, 200)
  const handoff = host.texts().filter((text) => text.includes('[task-handoff]'))
  assert.equal(handoff.length, 1)
  assert.match(handoff[0] ?? '', /taskId=task_run_b/)
  assert.match(handoff[0] ?? '', /沿用 v2 接口，别重跑迁移/)
  // 已开工的下游不收 [task-unblocked]，也不写 dependencyNotifiedAt、不改状态。
  assert.equal(host.texts().filter((text) => text.includes('[task-unblocked]')).length, 0)
  assert.equal(host.stores.tasks.get('task_run_b')?.dependencyNotifiedAt, undefined)
  assert.equal(host.stores.tasks.get('task_run_b')?.status, 'running')
  // 幂等重复 accept 不重复补投。
  await host.webServer.invoke('POST', '/commander/tasks/task_run_a/accept', {})
  assert.equal(host.texts().filter((text) => text.includes('[task-handoff]')).length, 1)
})

test('confirmed dispatch clears the card and pumps the next ready task only', async () => {
  const host = await setup()
  seed(host.stores, { id: 'task_done_a', status: 'review', acceptance })
  seed(host.stores, { id: 'task_next_b', status: 'draft', dependsOn: ['task_done_a'] })
  seed(host.stores, { id: 'task_next_c', status: 'draft', dependsOn: ['task_done_a'] })
  await host.webServer.invoke('POST', '/commander/tasks/task_done_a/accept', {})
  assert.equal(host.texts().length, 1)
  // 首轮生成确认卡：有未决卡时不 pump（避免顶掉单确认卡）。
  const first = (await host.specOf('commander_task_dispatch').execute({ taskId: 'task_next_b', requestId: 'req_pump_b', prompt: '首派原文' }, host.exec)) as { status: string; decisionId: string; recommendation: unknown }
  assert.equal(first.status, 'needs_confirmation')
  assert.equal(host.texts().length, 1)
  // 确认派发成功（卡被消费）后 pump 下一条 C。
  const confirmed = (await host.specOf('commander_task_dispatch').execute({
    taskId: 'task_next_b', decisionId: first.decisionId, confirmTarget: first.recommendation, requestId: 'req_pump_b2',
  }, host.exec)) as { status: string }
  assert.equal(confirmed.status, 'dispatched')
  assert.equal(host.texts().length, 2)
  assert.match(host.texts()[1] ?? '', /\[task-unblocked\] taskId=task_next_c/)
  assert.equal(host.stores.tasks.get('task_next_c')?.dependencyNotifiedAt !== undefined, true)
})

test('cancel 视为该边已满足：下游收 [task-unblocked] 并注明上游已取消', async () => {
  const host = await setup()
  seed(host.stores, { id: 'task_cancel_a', status: 'running', primarySessionId: 's-work', assignments: ['s-work'] })
  seed(host.stores, { id: 'task_next_b', status: 'draft', dependsOn: ['task_cancel_a'] })
  const cancelled = await host.webServer.invoke('POST', '/commander/tasks/task_cancel_a/cancel', { requestId: 'req_cancel_1' })
  assert.equal(cancelled.status, 200)
  assert.equal((cancelled.body as { task: { status: string } }).task.status, 'cancelled')
  const unblocked = host.texts().filter((text) => text.includes('[task-unblocked]'))
  assert.equal(unblocked.length, 1)
  assert.match(unblocked[0] ?? '', /taskId=task_next_b/)
  assert.match(unblocked[0] ?? '', /上游已取消或归档/)
  assert.equal(host.stores.tasks.get('task_next_b')?.status, 'draft')
})

test('archive from review 视为该边已满足；restore 回到 archivedFrom', async () => {
  const host = await setup()
  seed(host.stores, { id: 'task_arch_a', status: 'review', acceptance })
  seed(host.stores, { id: 'task_next_d', status: 'proposed', dependsOn: ['task_arch_a'] })
  const archived = await host.webServer.invoke('POST', '/commander/tasks/task_arch_a/archive', { requestId: 'req_arch_1' })
  assert.equal(archived.status, 200)
  assert.equal(host.stores.tasks.get('task_arch_a')?.archivedFrom, 'review')
  const unblocked = host.texts().filter((text) => text.includes('[task-unblocked]'))
  assert.equal(unblocked.length, 1)
  assert.match(unblocked[0] ?? '', /task_next_d/)
  assert.match(unblocked[0] ?? '', /上游已取消或归档/)
  const restored = await host.webServer.invoke('POST', '/commander/tasks/task_arch_a/restore', {})
  assert.equal(restored.status, 200)
  assert.equal((restored.body as { task: { status: string } }).task.status, 'review')
})

test('restore cancelled upstream: downstream goes back to waiting, stale notifiedAt cleared, dispatch rejected', async () => {
  const host = await setup()
  seed(host.stores, { id: 'task_cancel_up', status: 'proposed' })
  seed(host.stores, { id: 'task_cancel_down', status: 'draft', dependsOn: ['task_cancel_up'], updatedAt: 2 })
  const cancelled = await host.webServer.invoke('POST', '/commander/tasks/task_cancel_up/cancel', { requestId: 'req_cancel_up_1' })
  assert.equal(cancelled.status, 200)
  assert.equal(host.stores.tasks.get('task_cancel_up')?.status, 'cancelled')
  assert.equal(host.stores.tasks.get('task_cancel_up')?.cancelledFrom, 'proposed')
  // 取消时该边视为满足：下游 ready 并收到 [task-unblocked] + dependencyNotifiedAt。
  assert.match(host.texts().join('\n'), /\[task-unblocked\] taskId=task_cancel_down/)
  const notified = host.stores.tasks.get('task_cancel_down')?.dependencyNotifiedAt
  assert.notEqual(notified, undefined)
  const beforeGet = (await host.specOf('commander_task_get').execute({ taskId: 'task_cancel_down' }, host.exec)) as { ready: boolean; gatingWaitingFor: string[] }
  assert.equal(beforeGet.ready, true)
  assert.deepEqual(beforeGet.gatingWaitingFor, [])

  const restored = await host.webServer.invoke('POST', '/commander/tasks/task_cancel_up/restore', { requestId: 'req_restore_up_1' })
  assert.equal(restored.status, 200)
  assert.equal((restored.body as { task: { status: string } }).task.status, 'proposed')
  // 恢复后按现有依赖判定重新变为未满足：下游回等待、提醒去重清空、依赖数据不变。
  const down = host.stores.tasks.get('task_cancel_down')
  assert.equal(down?.status, 'draft')
  assert.equal(down?.dependencyNotifiedAt, undefined)
  assert.deepEqual(down?.dependsOn, ['task_cancel_up'])
  const afterGet = (await host.specOf('commander_task_get').execute({ taskId: 'task_cancel_down' }, host.exec)) as {
    ready: boolean
    gatingWaitingFor: string[]
    waitingFor: string[]
    dependencyEdges: Array<{ state: string }>
  }
  assert.equal(afterGet.ready, false)
  assert.deepEqual(afterGet.gatingWaitingFor, ['task_cancel_up'])
  assert.deepEqual(afterGet.waitingFor, ['task_cancel_up'])
  assert.equal(afterGet.dependencyEdges.some((edge) => edge.state === 'cancelled'), false)
  assert.equal(afterGet.dependencyEdges.some((edge) => edge.state === 'waiting-accept'), true)

  // 恢复后下游不能派发：守卫重算门控 → dependency_unmet，不生成确认卡。
  const dispatch = (await host.specOf('commander_task_dispatch').execute({ taskId: 'task_cancel_down', requestId: 'req_cancel_down_dispatch', prompt: '不该派发' }, host.exec)) as { status: string; code: string }
  assert.equal(dispatch.status, 'rejected')
  assert.equal(dispatch.code, 'dependency_unmet')
  const state = await host.webServer.invoke('GET', '/commander/state')
  assert.equal((state.body as { pendingDispatch: unknown }).pendingDispatch, null)
})

// ── 两档门控（done/report）─────────────────────────────────────────────

test('人改档位路由：放宽写 unlock + gate 审计并解锁下游；reset 恢复默认', async () => {
  const host = await setup()
  seed(host.stores, { id: 'task_gate_up', status: 'review', reportOutcome: 'delivered', reportSummary: { text: '结论', at: 1 } })
  seed(host.stores, { id: 'task_gate_down', status: 'draft', dependsOn: ['task_gate_up'], version: 1 })
  const widened = await host.webServer.invoke('POST', '/commander/tasks/task_gate_down/dependencies/task_gate_up/unlock', { unlock: 'report', expectedRevision: 1 })
  assert.equal(widened.status, 200)
  const down = host.stores.tasks.get('task_gate_down')
  assert.equal(down?.unlock?.task_gate_up, 'report')
  const gate = down?.timeline.filter((item) => item.type === 'gate').at(-1)
  assert.equal(gate?.actor, 'user')
  assert.deepEqual(gate?.changes, [{ field: 'unlock.task_gate_up', before: 'default', after: 'report' }])
  assert.match(host.texts().join('\n'), /\[task-unblocked\] taskId=task_gate_down/)
  // reset 恢复默认（删除显式键）
  const reset = await host.webServer.invoke('POST', '/commander/tasks/task_gate_down/dependencies/task_gate_up/unlock', { unlock: 'done', reset: true, expectedRevision: host.stores.tasks.get('task_gate_down')?.version })
  assert.equal(reset.status, 200)
  assert.equal(host.stores.tasks.get('task_gate_down')?.unlock, undefined)
  // 非法参数
  const badMode = await host.webServer.invoke('POST', '/commander/tasks/task_gate_down/dependencies/task_gate_up/unlock', { unlock: 'none' })
  assert.equal(badMode.status, 400)
  const badDep = await host.webServer.invoke('POST', '/commander/tasks/task_gate_down/dependencies/task_other/unlock', { unlock: 'report' })
  assert.equal(badDep.status, 400)
  const stale = await host.webServer.invoke('POST', '/commander/tasks/task_gate_down/dependencies/task_gate_up/unlock', { unlock: 'report', expectedRevision: 999 })
  assert.equal(stale.status, 409)
})

test('默认档位配置：PUT 可读回、人用补边走默认、reset 回到配置默认', async () => {
  const host = await setup()
  seed(host.stores, { id: 'task_default_up', status: 'review', reportOutcome: 'delivered', reportSummary: { text: '结论', at: 1 } })
  seed(host.stores, { id: 'task_default_down', status: 'draft', dependsOn: [] })
  const saved = await host.webServer.invoke('PUT', '/commander/config', { board: { dependencyDefaultMode: 'report' }, requestId: 'req_dep_default_cfg' })
  assert.equal(saved.status, 200)
  assert.equal((saved.body as { config: { board: { dependencyDefaultMode: string } } }).config.board.dependencyDefaultMode, 'report')
  const read = await host.webServer.invoke('GET', '/commander/config')
  assert.equal((read.body as { config: { board: { dependencyDefaultMode: string } } }).config.board.dependencyDefaultMode, 'report')
  const snap = await host.webServer.invoke('GET', '/commander/state')
  assert.equal((snap.body as { dependencyDefaultMode: string }).dependencyDefaultMode, 'report')

  // 人用补边：新边直接落 default(report)。
  const set = await host.webServer.invoke('POST', '/commander/tasks/task_default_down/dependencies', {
    dependsOn: ['task_default_up'],
    expectedRevision: host.stores.tasks.get('task_default_down')?.version,
  })
  assert.equal(set.status, 200)
  assert.equal(host.stores.tasks.get('task_default_down')?.unlock?.task_default_up, 'report')

  // 收紧到 done 后 reset：回到配置默认 report（不是旧硬编码 done）。
  const tighten = await host.webServer.invoke('POST', '/commander/tasks/task_default_down/dependencies/task_default_up/unlock', {
    unlock: 'done', expectedRevision: host.stores.tasks.get('task_default_down')?.version,
  })
  assert.equal(tighten.status, 200)
  assert.equal(host.stores.tasks.get('task_default_down')?.unlock?.task_default_up, 'done')
  const reset = await host.webServer.invoke('POST', '/commander/tasks/task_default_down/dependencies/task_default_up/unlock', {
    unlock: 'done', reset: true, expectedRevision: host.stores.tasks.get('task_default_down')?.version,
  })
  assert.equal(reset.status, 200)
  assert.equal(host.stores.tasks.get('task_default_down')?.unlock?.task_default_up, 'report')
})

test('report delivered 解锁 report 档下游；done 档不因 report 解锁', async () => {
  const host = await setup()
  seed(host.stores, { id: 'task_rep_up', status: 'running', primarySessionId: 's-up', assignments: ['s-up'] })
  seed(host.stores, { id: 'task_rep_report', status: 'draft', dependsOn: ['task_rep_up'], unlock: { task_rep_up: 'report' } })
  seed(host.stores, { id: 'task_rep_done', status: 'draft', dependsOn: ['task_rep_up'] })
  const result = (await host.specOf('commander_task_report').execute({
    taskId: 'task_rep_up', sessionId: 's-up', seqFrom: 1, seqTo: 1, outcome: 'delivered', summary: '交付结论',
    acceptance: [{ text: 'A', evidence: 'e', derivedFromSeq: 1 }],
  }, host.exec)) as { status?: string; ok?: boolean; code?: string }
  assert.equal(result.status, 'review')
  assert.equal(host.stores.tasks.get('task_rep_up')?.reportOutcome, 'delivered')
  const unblocked = host.texts().filter((text) => text.includes('[task-unblocked]'))
  assert.equal(unblocked.length, 1)
  assert.match(unblocked[0] ?? '', /taskId=task_rep_report/)
  assert.match(unblocked[0] ?? '', /报告档/)
})

test('report partial 不开 report 闸门；blocked 补受阻通知且不开闸', async () => {
  const host = await setup()
  seed(host.stores, { id: 'task_part_up', status: 'running', primarySessionId: 's-part', assignments: ['s-part'] })
  seed(host.stores, { id: 'task_part_down', status: 'draft', dependsOn: ['task_part_up'], unlock: { task_part_up: 'report' } })
  const partial = (await host.specOf('commander_task_report').execute({
    taskId: 'task_part_up', sessionId: 's-part', seqFrom: 1, seqTo: 1, outcome: 'partial', summary: '部分完成',
    acceptance: [{ text: 'A', evidence: 'e', derivedFromSeq: 1 }],
  }, host.exec)) as { status?: string }
  assert.equal(partial.status, 'review')
  assert.equal(host.texts().filter((text) => text.includes('[task-unblocked]')).length, 0)
  assert.equal(host.stores.tasks.get('task_part_down')?.dependencyNotifiedAt, undefined)

  // blocked：同一上游从 review 回到 blocked？report 只接受 queued/running/blocked（自动待报），
  // 这里直接用另一个 running 上游。
  seed(host.stores, { id: 'task_block_up', status: 'running', primarySessionId: 's-block', assignments: ['s-block'] })
  seed(host.stores, { id: 'task_block_down', status: 'draft', dependsOn: ['task_block_up'], unlock: { task_block_up: 'report' } })
  const blocked = (await host.specOf('commander_task_report').execute({
    taskId: 'task_block_up', sessionId: 's-block', seqFrom: 1, seqTo: 1, outcome: 'blocked', summary: '外部接口不可用', acceptance: [],
  }, host.exec)) as { status?: string }
  assert.equal(blocked.status, 'blocked')
  const blockedText = host.texts().filter((text) => text.includes('[task-dependency-blocked]') && text.includes('task_block_down'))
  assert.equal(blockedText.length, 1)
  assert.match(blockedText[0] ?? '', /报告结果为 blocked/)
  assert.equal(host.stores.tasks.get('task_block_down')?.dependencyNotifiedAt, undefined)
})

test('done 档：report 不解锁，人验收后解锁；指挥官不能改档位/建边默认 done', async () => {
  const host = await setup()
  seed(host.stores, { id: 'task_acc_up', status: 'running', primarySessionId: 's-acc', assignments: ['s-acc'] })
  seed(host.stores, { id: 'task_acc_down', status: 'draft', dependsOn: ['task_acc_up'] })
  await host.specOf('commander_task_report').execute({
    taskId: 'task_acc_up', sessionId: 's-acc', seqFrom: 1, seqTo: 1, outcome: 'delivered', summary: '结论',
    acceptance: [{ text: 'A', evidence: 'e', derivedFromSeq: 1 }],
  }, host.exec)
  assert.equal(host.texts().filter((text) => text.includes('[task-unblocked]')).length, 0)
  const accepted = await host.webServer.invoke('POST', '/commander/tasks/task_acc_up/accept', {})
  assert.equal(accepted.status, 200)
  const unblocked = host.texts().filter((text) => text.includes('[task-unblocked]'))
  assert.equal(unblocked.length, 1)
  assert.match(unblocked[0] ?? '', /taskId=task_acc_down/)

  const createWithUnlock = (await host.specOf('commander_task_create').execute({
    title: 'T', goal: 'G', unlock: { x: 'report' },
  }, host.exec)) as { ok?: boolean; code?: string }
  assert.equal(createWithUnlock.ok, false)
  assert.equal(createWithUnlock.code, 'invalid_request')
  const updateWithUnlock = (await host.specOf('commander_task_update').execute({
    taskId: 'task_acc_down', action: 'set_dependencies', dependsOn: [], expectedRevision: host.stores.tasks.get('task_acc_down')?.version, unlock: { x: 'report' },
  }, host.exec)) as { ok?: boolean; code?: string }
  assert.equal(updateWithUnlock.ok, false)
  assert.equal(updateWithUnlock.code, 'invalid_request')
})

test('set_dependencies 保留仍在依赖里的档位，移除的边档位丢弃', async () => {
  const host = await setup()
  seed(host.stores, { id: 'task_sd_a', status: 'review', reportOutcome: 'delivered' })
  seed(host.stores, { id: 'task_sd_b', status: 'review' })
  seed(host.stores, { id: 'task_sd_down', status: 'draft', dependsOn: ['task_sd_a', 'task_sd_b'], unlock: { task_sd_a: 'report', task_sd_b: 'report' } })
  const down = host.stores.tasks.get('task_sd_down')
  const result = (await host.specOf('commander_task_update').execute({
    taskId: 'task_sd_down', action: 'set_dependencies', dependsOn: ['task_sd_a'], expectedRevision: down?.version,
  }, host.exec)) as { ok?: boolean; taskId?: string; code?: string; message?: string }
  assert.equal(result.code, undefined)
  assert.equal(result.taskId, 'task_sd_down')
  assert.deepEqual(host.stores.tasks.get('task_sd_down')?.unlock, { task_sd_a: 'report' })
})
