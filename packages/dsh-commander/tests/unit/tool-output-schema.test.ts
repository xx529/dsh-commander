// 工具 output.schema ↔ 真实返回体的一致性回归（v0.3.20 事故：create/get 返回体被运行时判为
// 「"value" must match exactly one oneOf branch (matched 0)」，写入已发生但调用方拿不到 taskId）。
//
// 为什么单测没挡住：其余用例只断言返回值字段，从不拿 DSH 运行时的校验器校验 output.schema。
// 这里用真实 @deepseek-ai/dsh-tools 的 defineTool 编译 schema（等价 Host 注册时的编译），
// 再用同一份 validateJsonSchemaValue 校验每个工具的真实返回；解析不到真实包时 skip（不掩盖本地开发）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { createCommanderTools, hostModuleAnchors } from '../../src/host/tools/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { transitionTask } from '../../src/host/tasks/state-machine.ts'
import { STEER_TEXT_MAX } from '../../src/host/config.ts'
import {
  createFakeAgent,
  createFakeAgents,
  createFakeCtx,
  createFakeSessionController,
  createFakeStorageDomain,
  createFakeSessionQuery,
  createFakeTools,
  createFakeWorkspaceRegistry,
} from '../fakes/fakes.ts'
import type { TaskRecord } from '../../src/host/schema.ts'

interface RealTools {
  defineTool: (spec: unknown) => unknown
  validateJsonSchemaValue: (schema: unknown, value: unknown, path?: string) => string[]
}

async function loadRealTools(): Promise<RealTools | null> {
  for (const anchor of hostModuleAnchors()) {
    try {
      const requireFunction = createRequire(anchor)
      const entry = requireFunction.resolve('@deepseek-ai/dsh-tools')
      const mod = (await import(pathToFileURL(entry).href)) as { defineTool?: unknown; validateJsonSchemaValue?: unknown }
      if (typeof mod.defineTool === 'function' && typeof mod.validateJsonSchemaValue === 'function') {
        return { defineTool: mod.defineTool as RealTools['defineTool'], validateJsonSchemaValue: mod.validateJsonSchemaValue as RealTools['validateJsonSchemaValue'] }
      }
    } catch {
      continue
    }
  }
  return null
}

const baseTask = (overrides: Partial<TaskRecord>): TaskRecord => ({
  v: 1,
  id: 'task_schema_base',
  title: 'T',
  goal: 'G',
  status: 'draft',
  workspaceId: '',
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
})

async function setup(real: RealTools) {
  const domain = await createFakeStorageDomain().open(commanderDomainSpec)
  const stores = createStores(domain)
  await stores.config.update((current) => ({ ...current, commander: { ...current.commander, sessionId: 'session-commander', workspaceId: 'ws-a' } }), 1)
  let dispatchResult: unknown = { status: 'rejected', code: 'x', message: 'x' }
  const dispatchService = {
    dispatchTask: async () => dispatchResult,
    currentPending: () => null,
    prune: () => 0,
    decisions: {} as never,
  }
  const agents = createFakeAgents()
  agents.add('session-work-1', { status: 'running' })
  const services = {
    tools: createFakeTools(),
    sessions: { get: async (sessionId: string) => ({ id: sessionId, events: [{ seq: 1 }, { seq: 5 }, { seq: 10 }] }) },
    agents,
    sessionController: createFakeSessionController(),
    sessionQuery: createFakeSessionQuery([{ id: 'session-1', title: '会话一', cwd: '/tmp/ws-a', createdAt: 1000, updatedAt: 2000 }]),
    workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-a', name: 'Workspace A', path: '/tmp/ws-a', sessionIds: ['session-1'] }]),
  }
  const tools = createCommanderTools({
    ctx: createFakeCtx({ services }) as never,
    stores,
    dispatchService: dispatchService as never,
    commanderSessionId: () => 'session-commander',
    now: () => 5000,
    defineToolLoader: async () => real.defineTool,
  })
  await tools.prepare()
  const specs = tools.specs()
  assert.notEqual(specs, null)
  const exec = { agent: createFakeAgent({ sessionId: 'session-commander' }), signal: { throwIfAborted: () => undefined } }

  type Spec = { name: string; output: { schema: unknown; render: (args: unknown, value: unknown) => string }; execute: (args: Record<string, unknown>, exec: unknown) => Promise<unknown> }
  /** 执行 + 用真实运行时校验器校验返回体；顺便确认 render 不抛。 */
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> => {
    const spec = specs?.[name] as unknown as Spec
    assert.equal(typeof spec?.output?.schema, 'object', `${name} 缺 output.schema`)
    assert.equal(typeof spec?.output?.render, 'function', `${name} 缺 output.render`)
    const value = (await spec.execute(args, exec)) as Record<string, unknown>
    const violations = real.validateJsonSchemaValue(spec.output.schema, value, 'value')
    assert.deepEqual(violations, [], `${name} 返回体不符合 output.schema：${JSON.stringify(value)}`)
    assert.doesNotThrow(() => spec.output.render(args, value), `${name} render 抛错`)
    return value
  }
  return { stores, tools, call, setDispatchResult: (value: unknown) => { dispatchResult = value } }
}

test('commander_task_create 最小参数：返回体合 schema、含 taskId，且只写 1 张卡', async (t) => {
  const real = await loadRealTools()
  if (real === null) {
    t.skip('real @deepseek-ai/dsh-tools not resolvable; e2e Host round is the contract test')
    return
  }
  const { stores, tools, call } = await setup(real)
  const before = stores.tasks.list().length
  const created = await call('commander_task_create', { title: '测：放行档位-上游样本', goal: '最小参数建卡' })
  assert.equal(typeof created.taskId, 'string')
  assert.equal(created.status, 'draft')
  assert.equal(created.version, 1)
  assert.deepEqual(created.dependsOn, [])
  assert.deepEqual(created.waitingFor, [])
  assert.deepEqual(created.gatingWaitingFor, [])
  assert.deepEqual(created.dependencyEdges, [])
  assert.equal(created.ready, true)
  // 每次调用只落一行：遗留事故是「报错但每次已写入」，所以条数必须精确 +1。
  assert.equal(stores.tasks.list().length, before + 1)
  assert.ok(stores.tasks.get(created.taskId as string) !== undefined)
  tools.dispose()
})

test('commander_task_create 带 dependsOn：依赖视图与 commander_task_get 完全一致', async (t) => {
  const real = await loadRealTools()
  if (real === null) {
    t.skip('real @deepseek-ai/dsh-tools not resolvable; e2e Host round is the contract test')
    return
  }
  const { stores, tools, call } = await setup(real)
  const upstream = await call('commander_task_create', { title: '上游', goal: 'G' })
  const downstream = await call('commander_task_create', { title: '下游', goal: 'G', dependsOn: [upstream.taskId] })
  assert.deepEqual(downstream.waitingFor, [upstream.taskId])
  assert.deepEqual(downstream.gatingWaitingFor, [upstream.taskId])
  assert.deepEqual(downstream.dependencyEdges, [{ taskId: upstream.taskId, mode: 'done', explicit: false, state: 'waiting-accept' }])
  assert.equal(downstream.ready, false)
  const got = await call('commander_task_get', { taskId: downstream.taskId })
  assert.deepEqual(got.dependsOn, downstream.dependsOn)
  assert.deepEqual(got.waitingFor, downstream.waitingFor)
  assert.deepEqual(got.gatingWaitingFor, downstream.gatingWaitingFor)
  assert.deepEqual(got.dependencyEdges, downstream.dependencyEdges)
  // 因果链：上游被人验收后，两条命令的视图都要跟着放行（而不是一边有一边没有）。
  const upstreamRecord = stores.tasks.get(upstream.taskId as string) as TaskRecord
  assert.equal(upstreamRecord.status, 'draft')
  tools.dispose()
})

test('commander_task_get draft 卡（requirement/block/pendingInstruction/acceptance/capabilities）合 schema', async (t) => {
  const real = await loadRealTools()
  if (real === null) {
    t.skip('real @deepseek-ai/dsh-tools not resolvable; e2e Host round is the contract test')
    return
  }
  const { stores, tools, call } = await setup(real)
  await stores.tasks.put(baseTask({
    id: 'task_schema_draft',
    requirement: '任务板关联与需求层',
    status: 'blocked',
    block: { reason: '等上游确认', code: 'manual', since: 1000 },
    pendingInstruction: { text: '下一轮补用例', at: 1100, source: 'rework' },
    dependsOn: ['task_schema_upstream'],
    unlock: { task_schema_upstream: 'report' },
    capabilityNeeds: ['shell'],
    capabilities: { policy: 'auto', executor: 'capability-panel', status: 'fallback', enabled: ['shell'], disabled: [], degraded: true, failedStage: 'rank', attempts: 2, errorCode: 'jev_timeout', errorSummary: 'timeout', at: 1200 },
    acceptance: [{ id: 'acc_1', text: '导出可用', verify: '手动点一次', evidence: 'commit abc', source: 'commander', state: 'evidence_present', derivedFrom: { sessionId: 'session-work-1', seq: 5 } }],
    acceptanceHistory: [{ round: 1, at: 1300, items: [{ id: 'acc_0', text: '上一轮', source: 'commander', state: 'insufficient' }], reportSummary: { text: '上一轮报告', at: 1300, round: 1, conclusionTags: [{ text: '旧结论', tone: 'neutral' }] } }],
    reportPending: { since: 5555, sessionId: 'session-work-1' },
    reportSummary: { text: '本轮报告', at: 1400, round: 2, conclusionTags: [{ text: '美东未上架', tone: 'risk' }, { text: '待手动重启', tone: 'warn' }] },
    round: 2,
  }))
  await stores.tasks.put(baseTask({ id: 'task_schema_upstream', status: 'review', reportSummary: { text: '上游报告', at: 900, round: 1 } }))
  const got = await call('commander_task_get', { taskId: 'task_schema_draft' })
  assert.equal(got.goal, 'G')
  assert.equal(got.requirement, '任务板关联与需求层')
  assert.deepEqual(got.acceptance, [{ id: 'acc_1', text: '导出可用', verify: '手动点一次', evidence: 'commit abc', state: 'evidence_present' }])
  assert.deepEqual(got.reportSummary, { text: '本轮报告', at: 1400, round: 2, conclusionTags: [{ text: '美东未上架', tone: 'risk' }, { text: '待手动重启', tone: 'warn' }] })
  assert.deepEqual((got.acceptanceHistory as Array<{ reportSummary?: unknown }>)[0]?.reportSummary, { text: '上一轮报告', at: 1300, round: 1, conclusionTags: [{ text: '旧结论', tone: 'neutral' }] })
  assert.deepEqual(got.block, { reason: '等上游确认', code: 'manual', since: 1000 })
  assert.deepEqual(got.pendingInstruction, { text: '下一轮补用例', at: 1100 })
  // report 档且上游报告已到 → 门控放行，但物理 waitingFor 仍保留（契约：waitingFor 是画图口径）。
  assert.deepEqual(got.waitingFor, ['task_schema_upstream'])
  assert.deepEqual(got.gatingWaitingFor, [])
  assert.deepEqual(got.dependencyEdges, [{ taskId: 'task_schema_upstream', mode: 'report', explicit: true, state: 'report-ready' }])
  tools.dispose()
})

test('commander_task_get done 卡：goal/acceptance/reportSummary 可读且合 schema', async (t) => {
  const real = await loadRealTools()
  if (real === null) {
    t.skip('real @deepseek-ai/dsh-tools not resolvable; e2e Host round is the contract test')
    return
  }
  const { stores, tools, call } = await setup(real)
  // running → report(delivered) → review → 人验收 → done（真实路径，含 reportSummary 与验收项）。
  await stores.tasks.put(baseTask({ id: 'task_schema_done', status: 'running', primarySessionId: 'session-work-1', assignments: ['session-work-1'] }))
  const reported = await call('commander_task_report', {
    taskId: 'task_schema_done',
    sessionId: 'session-work-1',
    seqFrom: 1,
    seqTo: 10,
    outcome: 'delivered',
    acceptance: [{ text: '导出功能可用', evidence: 'commit abc123', derivedFromSeq: 5 }],
    summary: '本轮完成导出修复，测试通过。',
  })
  assert.equal(reported.status, 'review')
  const accepted = await transitionTask({ stores, now: () => 6000 }, { taskId: 'task_schema_done', to: 'done', actor: 'user_accept' })
  assert.equal(accepted.ok, true)
  const got = await call('commander_task_get', { taskId: 'task_schema_done' })
  assert.equal(got.status, 'done')
  assert.equal(got.goal, 'G')
  assert.equal((got.acceptance as unknown[]).length, 1)
  assert.deepEqual(got.reportSummary, { text: '本轮完成导出修复，测试通过。', at: 5000, round: 1 })
  tools.dispose()
})

test('commander_task_get 未知任务走 toolError 分支且合 schema', async (t) => {
  const real = await loadRealTools()
  if (real === null) {
    t.skip('real @deepseek-ai/dsh-tools not resolvable; e2e Host round is the contract test')
    return
  }
  const { tools, call } = await setup(real)
  const got = await call('commander_task_get', { taskId: 'task_missing' })
  assert.equal(got.ok, false)
  assert.equal(got.code, 'unknown_task')
  tools.dispose()
})

test('commander_task_steer appended/duplicate/error 返回体合 schema', async (t) => {
  const real = await loadRealTools()
  if (real === null) {
    t.skip('real @deepseek-ai/dsh-tools not resolvable; e2e Host round is the contract test')
    return
  }
  const { stores, tools, call } = await setup(real)
  await stores.tasks.put(baseTask({
    id: 'task_schema_steer',
    status: 'running',
    workspaceId: 'ws-a',
    primarySessionId: 'session-work-1',
    assignments: ['session-work-1'],
    round: 1,
  }))
  await stores.sessions.upsert({
    v: 1,
    sessionId: 'session-work-1',
    workspaceId: 'ws-a',
    taskId: 'task_schema_steer',
    role: 'work',
    mode: 'new',
    createdAt: 1,
    status: 'running',
    round: 1,
  })
  const first = await call('commander_task_steer', { taskId: 'task_schema_steer', instruction: '补充：先跑回归', requestId: 'schema-steer-1' })
  assert.equal(first.action, 'appended')
  const duplicate = await call('commander_task_steer', { taskId: 'task_schema_steer', instruction: '补充：先跑回归', requestId: 'schema-steer-1' })
  assert.equal(duplicate.action, 'duplicate')
  const tooLong = await call('commander_task_steer', { taskId: 'task_schema_steer', instruction: 'x'.repeat(STEER_TEXT_MAX + 1) })
  assert.equal(tooLong.ok, false)
  assert.equal(tooLong.code, 'invalid_request')
  tools.dispose()
})

test('其余工具（list/workspace/update/dispatch）返回体同样合 schema', async (t) => {
  const real = await loadRealTools()
  if (real === null) {
    t.skip('real @deepseek-ai/dsh-tools not resolvable; e2e Host round is the contract test')
    return
  }
  const { stores, tools, call, setDispatchResult } = await setup(real)
  const created = await call('commander_task_create', { title: 'T', goal: 'G' })
  await call('commander_task_list', {})
  await call('commander_task_list', { statuses: ['draft'], q: 'T' })
  await call('commander_workspace_list', {})
  await call('commander_workspace_update', { workspaceId: 'ws-a', summary: 'A 的摘要' })
  await call('commander_session_list', { workspaceId: 'ws-a' })
  // 错误分支也走 toolErrorSchema，不能因为「只测成功路径」漏掉反例。
  await call('commander_session_list', { workspaceId: 'ws-missing' })
  await call('commander_task_report', { taskId: 'task_missing', sessionId: 'session-1', seqFrom: 1, seqTo: 2, outcome: 'delivered', acceptance: [], summary: 'x' })
  await call('commander_workspace_update', { workspaceId: 'ws-missing', summary: 'x' })
  const updated = await call('commander_task_update', { taskId: created.taskId, expectedRevision: created.version, action: 'edit', title: 'T2' })
  assert.equal(updated.status, 'draft')
  for (const variant of [
    { ok: false, code: 'forbidden_scope', message: 'only the commander session may use this tool' },
    { status: 'rejected', code: 'decision_expired', message: 'expired' },
    {
      status: 'needs_confirmation',
      taskId: created.taskId,
      decisionId: 'dec_1',
      candidates: [{ workspaceId: 'ws-a', workspaceName: 'Workspace A', workspacePath: '/tmp/ws-a', mode: 'new', pWorkspace: 0.9, pSession: 0.8, score: 0.72 }],
      recommendation: { workspaceId: 'ws-a', mode: 'new' },
      scores: { pWorkspace: 0.9, pSession: 0.8, pMax: 0.8, concentration: 0.7 },
      reason: 'user_confirm_required',
      kind: 'initial',
      round: 1,
      expiresAt: 2000,
    },
    {
      status: 'dispatched',
      taskId: created.taskId,
      decisionId: 'dec_1',
      sessionId: 'session-work-1',
      sessionCreated: true,
      target: { workspaceId: 'ws-a', mode: 'new', sessionId: 'session-work-1' },
      scores: { pWorkspace: 0.9, pSession: 0.8, pMax: 0.8, concentration: 0.7 },
      capabilities: { status: 'fallback', enabled: [], disabled: [] },
      round: 1,
    },
  ]) {
    setDispatchResult(variant)
    await call('commander_task_dispatch', { taskId: created.taskId, requestId: 'req_schema_1' })
  }
  // 记下最终落库状态，避免误以为上面只是渲染层（写入由 dispatch service 负责，fake 不改任务）。
  assert.equal(stores.tasks.get(created.taskId as string)?.title, 'T2')
  tools.dispose()
})
