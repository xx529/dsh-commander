import test from 'node:test'
import assert from 'node:assert/strict'
import { createCommanderTools, hostModuleAnchors } from '../../src/host/tools/index.ts'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { execSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { createStores } from '../../src/host/store/index.ts'
import { createFakeAgent, createFakeCtx, createFakeStorageDomain, createFakeTools, createFakeWorkspaceRegistry } from '../fakes/fakes.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'

async function setup() {
  const domain = await createFakeStorageDomain().open(commanderDomainSpec)
  const stores = createStores(domain)
  await stores.config.update((current) => ({ ...current, commander: { ...current.commander, sessionId: 'session-commander', workspaceId: 'ws' } }), 1)
  const dispatchService = { dispatchTask: async () => ({ status: 'needs_confirmation' as const, taskId: 't', decisionId: 'd', candidates: [], recommendation: { workspaceId: 'ws', mode: 'new' as const }, scores: { pWorkspace: 0, pSession: 0, pMax: 0, concentration: 0 }, reason: 'user_confirm_required' as const, expiresAt: 1 }), currentPending: () => null, prune: () => 0, decisions: {} as never }
  const toolsService = createFakeTools()
  const ctx = { get: (name: string) => (name === 'tools' ? toolsService : undefined) }
  const tools = createCommanderTools({ ctx: ctx as never, stores, dispatchService, commanderSessionId: () => 'session-commander', now: () => 1000 })
  await tools.prepare()
  return { stores, tools, toolsService }
}

type WhenFn = (context: { agent?: unknown }) => boolean

test('install registers eleven global tools (no commander_task_accept); when() admits only the commander session', async () => {
  const { tools, toolsService } = await setup()
  assert.equal(tools.install(), true)
  assert.deepEqual(toolsService.registered.map((item) => (item.definition as { name: string }).name).sort(), ['commander_comment_reply', 'commander_session_list', 'commander_task_create', 'commander_task_dispatch', 'commander_task_get', 'commander_task_list', 'commander_task_report', 'commander_task_steer', 'commander_task_update', 'commander_workspace_list', 'commander_workspace_update'])
  const when = toolsService.registered[0]?.options?.when as WhenFn | undefined
  assert.equal(typeof when, 'function')
  // 全局注册（归属=插件），但只有当前指挥官会话的 step 能看到/调用
  assert.equal(when?.({ agent: { id: 'session-commander' } }), true) // root agent 只有 id
  assert.equal(when?.({ agent: { session: { id: 'session-commander' } } }), true)
  assert.equal(when?.({ agent: { id: 'session-worker' } }), false)
  assert.equal(when?.({ agent: undefined }), false)
  tools.dispose()
  assert.equal(toolsService.registered.length, 0, 'dispose 应注销全部注册')
})

test('draft create/edit stores capabilityNeeds without calling the capability panel', async () => {
  const domain = await createFakeStorageDomain().open(commanderDomainSpec)
  const stores = createStores(domain)
  await stores.config.update((current) => ({ ...current, commander: { ...current.commander, sessionId: 'session-commander', workspaceId: 'ws' } }), 1)
  const calls = { rank: 0, apply: 0 }
  const panel = {
    jev: {
      rank: () => { calls.rank += 1; return { ok: true, items: [] } },
      apply: () => { calls.apply += 1; return { ok: true } },
    },
  }
  const dispatchService = { dispatchTask: async () => ({ status: 'needs_confirmation' as const, taskId: 't', decisionId: 'd', candidates: [], recommendation: { workspaceId: 'ws', mode: 'new' as const }, scores: { pWorkspace: 0, pSession: 0, pMax: 0, concentration: 0 }, reason: 'user_confirm_required' as const, expiresAt: 1 }), currentPending: () => null, prune: () => 0, decisions: {} as never }
  const toolsService = createFakeTools()
  const ctx = { get: (name: string) => (name === 'tools' ? toolsService : name === 'capabilityPanel' ? panel : undefined) }
  const tools = createCommanderTools({ ctx: ctx as never, stores, dispatchService, commanderSessionId: () => 'session-commander', now: () => 1000 })
  await tools.prepare()
  const specs = tools.specs()
  const exec = { agent: createFakeAgent({ sessionId: 'session-commander' }), signal: { throwIfAborted: () => undefined } }
  const created = (await (specs.commander_task_create as { execute: (args: unknown, exec: unknown) => Promise<unknown> }).execute({ title: 'T', goal: 'G', capabilityNeeds: ['shell'] }, exec)) as { taskId: string; version: number }
  assert.deepEqual(stores.tasks.get(created.taskId)?.capabilityNeeds, ['shell'])
  const got = (await (specs.commander_task_get as { execute: (args: unknown, exec: unknown) => Promise<unknown> }).execute({ taskId: created.taskId }, exec)) as { capabilityNeeds: string[]; version: number }
  assert.deepEqual(got.capabilityNeeds, ['shell'])
  const updated = (await (specs.commander_task_update as { execute: (args: unknown, exec: unknown) => Promise<unknown> }).execute({ taskId: created.taskId, expectedRevision: got.version, action: 'edit', capabilityNeeds: ['browser'] }, exec)) as { version: number }
  assert.deepEqual(stores.tasks.get(created.taskId)?.capabilityNeeds, ['browser'])
  await (specs.commander_task_update as { execute: (args: unknown, exec: unknown) => Promise<unknown> }).execute({ taskId: created.taskId, expectedRevision: updated.version, action: 'edit', capabilityNeeds: [] }, exec)
  assert.equal(stores.tasks.get(created.taskId)?.capabilityNeeds, undefined)
  assert.deepEqual(calls, { rank: 0, apply: 0 })
  tools.dispose()
})

test('commander_task_dispatch 参数面：prompt/sessionTitle 存在、instruction 已移除', async () => {
  const { tools } = await setup()
  const parameters = (tools.specs()?.commander_task_dispatch as { parameters?: Record<string, unknown> }).parameters ?? {}
  // 真实 defineTool 会把 parameters 转成 JSON Schema（properties/required），identity 环境则是插件形状。
  const shape = (parameters.properties as Record<string, unknown> | undefined) ?? parameters
  assert.equal('instruction' in shape, false)
  assert.equal(typeof shape.prompt, 'object')
  assert.equal(typeof shape.sessionTitle, 'object')
  tools.dispose()
})

test('tools execute enforces commander scope and creates task drafts', async () => {
  const { stores, tools } = await setup()
  const specs = tools.specs()
  const commanderExec = { agent: createFakeAgent({ sessionId: 'session-commander' }), signal: { throwIfAborted: () => undefined } }
  const created = (await (specs.commander_task_create as { execute: (args: unknown, exec: unknown) => Promise<unknown> }).execute({ title: 'T', goal: 'G', workspaceId: 'ws-a' }, commanderExec)) as { taskId: string; status: string }
  assert.equal(created.status, 'draft')
  assert.equal(stores.tasks.get(created.taskId)?.title, 'T')
  assert.equal(stores.tasks.get(created.taskId)?.workspaceId, 'ws-a')
  const workerExec = { agent: createFakeAgent({ sessionId: 'session-worker' }), signal: { throwIfAborted: () => undefined } }
  const denied = (await (specs.commander_task_create as { execute: (args: unknown, exec: unknown) => Promise<unknown> }).execute({ title: 'T', goal: 'G' }, workerExec)) as { ok: boolean; code: string }
  assert.equal(denied.ok, false)
  assert.equal(denied.code, 'forbidden_scope')
  const missing = (await (specs.commander_task_update as { execute: (args: unknown, exec: unknown) => Promise<unknown> }).execute({ taskId: 'nope', expectedRevision: 1, action: 'edit' }, commanderExec)) as { ok: boolean; code: string }
  assert.equal(missing.code, 'unknown_task')
  tools.dispose()
})


/** 真实宿主 defineTool 契约测试：解析 CLI 安装里的 @deepseek-ai/dsh-tools（解析不到则 skip，不掩盖本地开发）。 */
interface RealToolsModule {
  defineTool: (spec: unknown) => unknown
  validateJsonSchemaValue: (schema: unknown, value: unknown, path?: string) => unknown
}

async function tryLoadRealTools(): Promise<RealToolsModule | null> {
  const anchors: string[] = hostModuleAnchors()
  try {
    const which = execSync('which dsh', { encoding: 'utf8' }).trim()
    if (which !== '') anchors.push(realpathSync(which))
  } catch {
    /* no dsh on PATH */
  }
  for (const anchor of anchors) {
    try {
      const requireFunction = createRequire(anchor)
      const entry = requireFunction.resolve('@deepseek-ai/dsh-tools')
      const mod = (await import(pathToFileURL(entry).href)) as { defineTool?: unknown; validateJsonSchemaValue?: unknown }
      if (typeof mod.defineTool === 'function' && typeof mod.validateJsonSchemaValue === 'function') {
        return { defineTool: mod.defineTool as RealToolsModule['defineTool'], validateJsonSchemaValue: mod.validateJsonSchemaValue as RealToolsModule['validateJsonSchemaValue'] }
      }
    } catch {
      continue
    }
  }
  return null
}

test('commander_task_update rejects raw status and requires action + expectedRevision', async () => {
  const { stores, tools } = await setup()
  const specs = tools.specs()
  const exec = { agent: createFakeAgent({ sessionId: 'session-commander' }), signal: { throwIfAborted: () => undefined } }
  const base = {
    v: 1 as const, id: 'task_review_gate', title: 'T', goal: 'G', status: 'running' as const, workspaceId: 'ws-a', priority: 'normal' as const,
    commandId: '', assignments: [], acceptance: [], timeline: [{ at: 1, type: 'created' as const, text: 'created' }], version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1,
  }
  await stores.tasks.put(base)
  const rawStatus = (await (specs.commander_task_update as { execute: (args: unknown, exec: unknown) => Promise<unknown> }).execute({ taskId: base.id, expectedRevision: 1, action: 'edit', status: 'review' }, exec)) as { code: string; message: string }
  assert.equal(rawStatus.code, 'invalid_request')
  assert.match(rawStatus.message, /status/)
  const stale = (await (specs.commander_task_update as { execute: (args: unknown, exec: unknown) => Promise<unknown> }).execute({ taskId: base.id, expectedRevision: 99, action: 'edit', title: 'x' }, exec)) as { code: string }
  assert.equal(stale.code, 'task_stale_revision')
  assert.equal(stores.tasks.get(base.id)?.title, 'T')
  assert.equal(stores.tasks.get(base.id)?.status, 'running')
  tools.dispose()
})

test('commander_task_update recover is blocked-only (review/running are domain actions)', async () => {
  const { stores, tools } = await setup()
  const specs = tools.specs()
  const exec = { agent: createFakeAgent({ sessionId: 'session-commander' }), signal: { throwIfAborted: () => undefined } }
  const base = {
    v: 1 as const, id: 'task_review_to_running', title: 'T', goal: 'G', status: 'review' as const, workspaceId: 'ws-a', priority: 'normal' as const,
    commandId: '', assignments: [], acceptance: [{ id: 'acc_1', text: 'A', source: 'commander' as const, state: 'evidence_present' as const }],
    timeline: [{ at: 1, type: 'created' as const, text: 'created' }], version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1,
  }
  await stores.tasks.put(base)
  const rejected = (await (specs.commander_task_update as { execute: (args: unknown, exec: unknown) => Promise<unknown> }).execute({ taskId: base.id, expectedRevision: 1, action: 'recover', recoverTo: 'running' }, exec)) as { code: string }
  assert.equal(rejected.code, 'invalid_status')
  assert.equal(stores.tasks.get(base.id)?.status, 'review')
  tools.dispose()
})

test('real @deepseek-ai/dsh-tools defineTool accepts the key specs (output.render contract)', async (t) => {
  const realTools = await tryLoadRealTools()
  if (realTools === null) {
    t.skip('real @deepseek-ai/dsh-tools not resolvable in this environment; integration Host test covers registration')
    return
  }
  const { stores } = await setup()
  const toolsService = createFakeTools()
  const tools = createCommanderTools({
    ctx: { get: (name: string) => (name === 'tools' ? toolsService : undefined) } as never,
    stores,
    dispatchService: { dispatchTask: async () => ({ status: 'rejected', code: 'x', message: 'x' }), currentPending: () => null, prune: () => 0, decisions: {} as never },
    commanderSessionId: () => 'session-commander',
    now: () => 1000,
    defineToolLoader: async () => realTools.defineTool,
  })
  await tools.prepare()
  const specs = tools.specs()
  assert.notEqual(specs, null)
  for (const name of ['commander_task_create', 'commander_task_update', 'commander_task_dispatch', 'commander_task_list', 'commander_task_report', 'commander_task_steer', 'commander_workspace_update'] as const) {
    const spec = specs?.[name] as { name: string; output?: { schema?: unknown; render?: unknown } }
    assert.equal(spec.name, name)
    assert.equal(typeof spec.output?.render, 'function', `${name} must expose output.render for real defineTool`)
    assert.equal(typeof spec.output?.schema, 'object')
  }
  // 真实 defineTool 对这些 spec 都不抛（这一步就是本机真实契约验证）
  assert.equal(tools.install(), true)
  tools.dispose()
})


test('root-style agent (only agent.id, no agent.session) is recognized as commander (tester M1 e2e root cause)', async () => {
  const { tools, toolsService } = await setup()
  assert.equal(tools.install(), true)
  const when = toolsService.registered[0]?.options?.when as WhenFn | undefined
  assert.equal(when?.({ agent: { id: 'session-commander' } }), true)
  tools.dispose()
})

test('all tool registrations failing returns false and emits diagnostic (no silent success)', async () => {
  const domain = await createFakeStorageDomain().open(commanderDomainSpec)
  const stores = createStores(domain)
  const diagnostics: string[] = []
  const brokenTools = {
    register: () => {
      throw new Error('tools service not ready')
    },
  }
  const tools = createCommanderTools({
    ctx: { get: (name: string) => (name === 'tools' ? brokenTools : undefined) } as never,
    stores,
    dispatchService: { dispatchTask: async () => ({ status: 'rejected', code: 'x', message: 'x' }), currentPending: () => null, prune: () => 0, decisions: {} as never },
    commanderSessionId: () => 'session-commander',
    now: () => 1000,
    onDiagnostic: (message) => diagnostics.push(message),
  })
  await tools.prepare()
  assert.equal(tools.install(), false)
  assert.ok(diagnostics.some((message) => message.includes('registration failed')))
  assert.ok(diagnostics.some((message) => message.includes('no commander tool could be registered')))
  tools.dispose()
})

test('install without a tools service degrades with a diagnostic (plugin still loads)', async () => {
  const domain = await createFakeStorageDomain().open(commanderDomainSpec)
  const stores = createStores(domain)
  const diagnostics: string[] = []
  const tools = createCommanderTools({
    ctx: { get: () => undefined } as never,
    stores,
    dispatchService: { dispatchTask: async () => ({ status: 'rejected', code: 'x', message: 'x' }), currentPending: () => null, prune: () => 0, decisions: {} as never },
    commanderSessionId: () => 'session-commander',
    now: () => 1000,
    onDiagnostic: (message) => diagnostics.push(message),
  })
  await tools.prepare()
  assert.equal(tools.install(), false)
  assert.ok(diagnostics.some((message) => message.includes('tools service is unavailable')))
  tools.dispose()
})


test('commander_task_dispatch output schema accepts every DispatchTaskResult variant (real DSH validator)', async (t) => {
  const realTools = await tryLoadRealTools()
  if (realTools === null) {
    t.skip('real @deepseek-ai/dsh-tools not resolvable; e2e Host round is the contract test')
    return
  }
  const { stores } = await setup()
  let nextResult: unknown = { status: 'needs_confirmation' }
  const dispatchArgs: Array<Record<string, unknown>> = []
  const dispatchService = {
    dispatchTask: async (args: Record<string, unknown>) => { dispatchArgs.push(args); return nextResult },
    currentPending: () => null,
    prune: () => 0,
    decisions: {} as never,
  }
  const tools = createCommanderTools({
    ctx: { get: () => undefined } as never,
    stores,
    dispatchService: dispatchService as never,
    commanderSessionId: () => 'session-commander',
    now: () => 1000,
    defineToolLoader: async () => realTools.defineTool,
  })
  await tools.prepare()
  const specs = tools.specs()
  assert.notEqual(specs, null)
  const dispatchSpec = specs?.commander_task_dispatch as { output: { schema: unknown }; execute: (args: unknown, exec: unknown) => Promise<unknown> }
  const commanderExec = { agent: createFakeAgent({ sessionId: 'session-commander' }), signal: { throwIfAborted: () => undefined } }
  const candidate = { workspaceId: 'ws-a', workspaceName: 'A', workspacePath: '/tmp/a', mode: 'new', pWorkspace: 0.9, pSession: 0.8, score: 0.72 }
  const variants: unknown[] = [
    { status: 'rejected', code: 'decision_expired', message: 'expired' },
    {
      status: 'needs_confirmation',
      taskId: 'task_1',
      decisionId: 'dec_1',
      candidates: [candidate],
      recommendation: { workspaceId: 'ws-a', mode: 'new' },
      scores: { pWorkspace: 0.9, pSession: 0.8, pMax: 0.8, concentration: 0.7 },
      reason: 'user_confirm_required',
      expiresAt: 2000,
    },
    {
      status: 'dispatched',
      taskId: 'task_1',
      decisionId: 'dec_1',
      sessionId: 'session-work-1',
      sessionCreated: true,
      target: { workspaceId: 'ws-a', mode: 'new', sessionId: 'session-work-1' },
      scores: { pWorkspace: 0.9, pSession: 0.8, pMax: 0.8, concentration: 0.7 },
      capabilities: { status: 'fallback', enabled: [], disabled: [] },
    },
    { ok: false, code: 'forbidden_scope', message: 'only the commander session may use this tool' },
  ]
  // 工具层把 sessionTitle 原样转给 dispatchService（校验/落库在 service）。
  await dispatchSpec.execute({ taskId: 'task_1', requestId: 'req_schema_title', sessionTitle: '转发给 Service 的会话标题' }, commanderExec)
  assert.equal(dispatchArgs.at(-1)?.sessionTitle, '转发给 Service 的会话标题')
  for (const variant of variants) {
    // 工具 execute 原样返回 service 结果 → 用真实 validator 校验（等价 DSH 运行时工具输出校验）
    nextResult = variant
    const returned = await dispatchSpec.execute({ taskId: 'task_1', requestId: 'req_schema_1' }, commanderExec)
    realTools.validateJsonSchemaValue(dispatchSpec.output.schema, returned, 'value')
  }
  // 说明：DSH validator 对 property-level required 的缺失字段校验较宽松；此处契约重点是「三种真实返回都不被拒」。
  tools.dispose()
})

test('new dependencies follow the configured default gate (done/report)', async () => {
  const { stores, tools } = await setup()
  const specs = tools.specs()
  const exec = { agent: createFakeAgent({ sessionId: 'session-commander' }), signal: { throwIfAborted: () => undefined } }
  const create = specs.commander_task_create as { execute: (args: unknown, exec: unknown) => Promise<unknown> }
  const update = specs.commander_task_update as { execute: (args: unknown, exec: unknown) => Promise<unknown> }
  const upstream = (await create.execute({ title: '上游任务', goal: 'G' }, exec)) as { taskId: string }

  // 缺省 done：不写 unlock，旧行为不变。
  const doneDefault = (await create.execute({ title: '默认验收后', goal: 'G', dependsOn: [upstream.taskId] }, exec)) as { taskId: string }
  assert.equal(stores.tasks.get(doneDefault.taskId)?.unlock, undefined)
  assert.equal(stores.tasks.get(doneDefault.taskId)?.dependsOn?.[0], upstream.taskId)

  // 设置页改为 report：之后新建的依赖写 report。
  await stores.config.update((current) => ({ ...current, board: { ...current.board, dependencyDefaultMode: 'report' } }))
  const reportDefault = (await create.execute({ title: '默认报告后', goal: 'G', dependsOn: [upstream.taskId] }, exec)) as { taskId: string }
  assert.deepEqual(stores.tasks.get(reportDefault.taskId)?.unlock, { [upstream.taskId]: 'report' })

  // set_dependencies 只给新增边套默认档位，已有边保留。
  const secondUpstream = (await create.execute({ title: '第二个上游', goal: 'G' }, exec)) as { taskId: string }
  const draft = (await create.execute({ title: '补边任务', goal: 'G', dependsOn: [upstream.taskId] }, exec)) as { taskId: string }
  const before = stores.tasks.get(draft.taskId)
  assert.deepEqual(before?.unlock, { [upstream.taskId]: 'report' })
  await update.execute({ taskId: draft.taskId, expectedRevision: before?.version, action: 'set_dependencies', dependsOn: [upstream.taskId, secondUpstream.taskId] }, exec)
  const after = stores.tasks.get(draft.taskId)
  assert.deepEqual(after?.unlock, { [upstream.taskId]: 'report', [secondUpstream.taskId]: 'report' })

  // 指挥官仍不能显式传 unlock。
  const explicit = (await create.execute({ title: '显式档位', goal: 'G', dependsOn: [upstream.taskId], unlock: { [upstream.taskId]: 'done' } }, exec)) as { ok: boolean; code: string }
  assert.equal(explicit.ok, false)
  assert.equal(explicit.code, 'invalid_request')
  tools.dispose()
})

test('create/edit requirement: normalized single value, title and requirement stay separate', async () => {
  const { stores, tools } = await setup()
  const specs = tools.specs()
  const exec = { agent: createFakeAgent({ sessionId: 'session-commander' }), signal: { throwIfAborted: () => undefined } }
  const create = specs.commander_task_create as { execute: (args: unknown, exec: unknown) => Promise<unknown> }
  const update = specs.commander_task_update as { execute: (args: unknown, exec: unknown) => Promise<unknown> }
  const get = specs.commander_task_get as { execute: (args: unknown, exec: unknown) => Promise<unknown> }
  const list = specs.commander_task_list as { execute: (args: unknown, exec: unknown) => Promise<unknown> }

  // title = 动作；requirement = 归属。一个落库、一个落库，互不替代。
  const created = (await create.execute({
    title: '改：create_task 带需求字段',
    goal: '让同一需求的任务自动成组',
    requirement: '  任务板关联\n与需求层  ',
  }, exec)) as { taskId: string }
  const record = stores.tasks.get(created.taskId)
  assert.equal(record?.title, '改：create_task 带需求字段')
  assert.equal(record?.requirement, '任务板关联 与需求层')
  assert.notEqual(record?.title, record?.requirement)

  // 不传 requirement = 旧行为：字段不存在，不自动从 title 提取。
  const plain = (await create.execute({ title: '改：无归属任务', goal: 'G' }, exec)) as { taskId: string }
  assert.equal('requirement' in (stores.tasks.get(plain.taskId) ?? {}), false)
  // 纯空白等同未设置，不落字段。
  const blank = (await create.execute({ title: '改：空白归属', goal: 'G', requirement: '   ' }, exec)) as { taskId: string }
  assert.equal('requirement' in (stores.tasks.get(blank.taskId) ?? {}), false)

  // 详情与列表都带 requirement，供复用同一个需求名。
  const got = (await get.execute({ taskId: created.taskId }, exec)) as { title: string; requirement?: string; version: number }
  assert.equal(got.title, '改：create_task 带需求字段')
  assert.equal(got.requirement, '任务板关联 与需求层')
  const listed = (await list.execute({}, exec)) as { tasks: Array<{ id: string; requirement?: string }> }
  assert.equal(listed.tasks.find(row => row.id === created.taskId)?.requirement, '任务板关联 与需求层')

  // edit 只改归属：title 不动；改名兜底走同一个归一化。
  const edited = (await update.execute({
    taskId: created.taskId, expectedRevision: got.version, action: 'edit', requirement: '  任务板关联与需求层  ',
  }, exec)) as { version: number }
  assert.equal(stores.tasks.get(created.taskId)?.requirement, '任务板关联与需求层')
  assert.equal(stores.tasks.get(created.taskId)?.title, '改：create_task 带需求字段')

  // edit title 只改动作：requirement 不动。
  const retitled = (await update.execute({
    taskId: created.taskId, expectedRevision: edited.version, action: 'edit', title: '改：create_task 需求参数',
  }, exec)) as { version: number }
  assert.equal(stores.tasks.get(created.taskId)?.title, '改：create_task 需求参数')
  assert.equal(stores.tasks.get(created.taskId)?.requirement, '任务板关联与需求层')

  // 空串 = 清空归属（字段移除）；之后仍可重新设置。
  const cleared = (await update.execute({
    taskId: created.taskId, expectedRevision: retitled.version, action: 'edit', requirement: '',
  }, exec)) as { version: number }
  assert.equal(stores.tasks.get(created.taskId)?.requirement, undefined)
  assert.equal(stores.tasks.get(created.taskId)?.title, '改：create_task 需求参数')
  await update.execute({ taskId: created.taskId, expectedRevision: cleared.version, action: 'edit', requirement: '任务板关联与需求层' }, exec)
  assert.equal(stores.tasks.get(created.taskId)?.requirement, '任务板关联与需求层')
  tools.dispose()
})

test('requirement rejects non-strings and over-limit values, and is not accepted by other actions', async () => {
  const { stores, tools } = await setup()
  const specs = tools.specs()
  const exec = { agent: createFakeAgent({ sessionId: 'session-commander' }), signal: { throwIfAborted: () => undefined } }
  const create = specs.commander_task_create as { execute: (args: unknown, exec: unknown) => Promise<unknown> }
  const update = specs.commander_task_update as { execute: (args: unknown, exec: unknown) => Promise<unknown> }
  const before = stores.tasks.list().length

  for (const requirement of [123, { name: '需求' }, true, ['需求']]) {
    // 真实 DSH 运行时的入参 schema 会先拒绝非字符串（抛 ToolArgsError）；回退 identity 包装时由 execute 拒绝。
    try {
      const rejected = (await create.execute({ title: '改：非法需求', goal: 'G', requirement }, exec)) as { ok: boolean; code: string }
      assert.equal(rejected.ok, false, JSON.stringify(requirement))
      assert.equal(rejected.code, 'invalid_request')
    } catch (error) {
      assert.match(String(error), /must be a string/u, JSON.stringify(requirement))
    }
  }
  const tooLong = (await create.execute({ title: '改：超长需求', goal: 'G', requirement: '需'.repeat(81) }, exec)) as { ok: boolean; code: string }
  assert.equal(tooLong.ok, false)
  assert.equal(tooLong.code, 'invalid_request')
  assert.equal(stores.tasks.list().length, before, 'rejected creates must not write')
  // 边界：80 字（归一化后）允许。
  const max = (await create.execute({ title: '改：边界需求', goal: 'G', requirement: '需'.repeat(80) }, exec)) as { taskId: string }
  assert.equal(stores.tasks.get(max.taskId)?.requirement?.length, 80)

  const base = stores.tasks.get(max.taskId)
  try {
    const badEdit = (await update.execute({ taskId: max.taskId, expectedRevision: base?.version, action: 'edit', requirement: 42 }, exec)) as { ok: boolean; code: string }
    assert.equal(badEdit.ok, false)
    assert.equal(badEdit.code, 'invalid_request')
  } catch (error) {
    assert.match(String(error), /must be a string/u)
  }
  // 其他 action 仍按字段白名单拒绝 requirement。
  const wrongAction = (await update.execute({
    taskId: max.taskId, expectedRevision: base?.version, action: 'set_dependencies', dependsOn: [], requirement: '需求',
  }, exec)) as { ok: boolean; code: string; message: string }
  assert.equal(wrongAction.ok, false)
  assert.equal(wrongAction.code, 'invalid_request')
  assert.match(wrongAction.message, /not allowed for action/)
  tools.dispose()
})

interface FakeAgentToolRegistryInstance {
  registered: Array<{ name?: string }>
  sets: Array<{ agent: unknown; names: string[] }>
}
type FakeAgentAgent = { id: string; session: { id: string; header: { id: string } } }

function createFakeAgentToolRegistryCtor() {
  const instances: FakeAgentToolRegistryInstance[] = []
  class FakeAgentToolRegistry {
    readonly registered: Array<{ name?: string }> = []
    readonly sets: Array<{ agent: unknown; names: string[] }> = []
    constructor() { instances.push(this) }
    register(definition: unknown) {
      const entry = definition as { name?: string }
      this.registered.push(entry)
      return () => {
        const index = this.registered.indexOf(entry)
        if (index >= 0) this.registered.splice(index, 1)
      }
    }
    set(agent: unknown, names: readonly string[]) {
      this.sets.push({ agent, names: [...names] })
    }
  }
  return { Ctor: FakeAgentToolRegistry as never, instances }
}

function createFakeAgentRegistryTools() {
  const included: unknown[] = []
  const legacyRegistered: unknown[] = []
  const service = {
    include(registry: unknown) {
      included.push(registry)
      return () => {
        const index = included.indexOf(registry)
        if (index >= 0) included.splice(index, 1)
      }
    },
    register(definition: unknown, options?: unknown) {
      legacyRegistered.push({ definition, options })
      return () => undefined
    },
  }
  return { service, included, legacyRegistered }
}

test('DSH 0.3.x install：注册到 AgentToolRegistry、include 进 tools，并按 Agent 精确放行', async () => {
  const domain = await createFakeStorageDomain().open(commanderDomainSpec)
  const stores = createStores(domain)
  await stores.config.update((current) => ({ ...current, commander: { ...current.commander, sessionId: 'session-commander', workspaceId: 'ws' } }), 1)
  const { Ctor, instances } = createFakeAgentToolRegistryCtor()
  const { service, included, legacyRegistered } = createFakeAgentRegistryTools()
  let currentCommander = 'session-commander'
  const commanderAgent: FakeAgentAgent = { id: 'session-commander', session: { id: 'session-commander', header: { id: 'session-commander' } } }
  const workerAgent: FakeAgentAgent = { id: 'session-worker', session: { id: 'session-worker', header: { id: 'session-worker' } } }
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
  const lostListeners = new Set<(...args: unknown[]) => void>()
  const ctx = {
    get(name: string) {
      if (name === 'tools') return service
      if (name === 'agents') return { list: () => [commanderAgent, workerAgent] }
      return undefined
    },
    tools: service,
    on(event: string, listener: (...args: unknown[]) => void) {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return () => {
        lostListeners.add(listener)
        listeners.set(event, (listeners.get(event) ?? []).filter((item) => item !== listener))
      }
    },
  }
  const dispatchService = { dispatchTask: async () => ({ status: 'needs_confirmation' as const, taskId: 't', decisionId: 'd', candidates: [], recommendation: { workspaceId: 'ws', mode: 'new' as const }, scores: { pWorkspace: 0, pSession: 0, pMax: 0, concentration: 0 }, reason: 'user_confirm_required' as const, expiresAt: 1 }), currentPending: () => null, prune: () => 0, decisions: {} as never }
  const tools = createCommanderTools({
    ctx: ctx as never,
    stores,
    dispatchService,
    commanderSessionId: () => currentCommander,
    now: () => 1000,
    agentToolRegistryLoader: async () => Ctor,
  })
  await tools.prepare()
  assert.equal(tools.install(), true)
  assert.equal(legacyRegistered.length, 0, 'rc3 使用 include(AgentToolRegistry)，不再调用 register(tool,{when})')
  assert.equal(instances.length, 1)
  const registry = instances[0] as FakeAgentToolRegistryInstance
  assert.deepEqual(registry.registered.map((item) => item.name).sort(), ['commander_comment_reply', 'commander_session_list', 'commander_task_create', 'commander_task_dispatch', 'commander_task_get', 'commander_task_list', 'commander_task_report', 'commander_task_steer', 'commander_task_update', 'commander_workspace_list', 'commander_workspace_update'])
  assert.deepEqual(included, [registry])
  const lastSet = (agent: unknown): string[] | undefined => [...registry.sets].reverse().find((item) => item.agent === agent)?.names
  assert.equal(lastSet(commanderAgent)?.length, 11)
  assert.deepEqual(lastSet(workerAgent), [])

  // 绑定/换任：sync() 收回旧指挥官、授予新指挥官
  currentCommander = 'session-worker'
  tools.sync()
  assert.deepEqual(lastSet(commanderAgent), [])
  assert.equal(lastSet(workerAgent)?.length, 11)

  // 晚创建的 agent/created：直接按当前绑定授予
  const lateCommander: FakeAgentAgent = { id: 'session-new', session: { id: 'session-new', header: { id: 'session-new' } } }
  currentCommander = 'session-new'
  for (const listener of [...(listeners.get('agent/created') ?? [])]) listener({ agent: lateCommander })
  assert.equal(lastSet(lateCommander)?.length, 11)

  tools.dispose()
  assert.equal(included.length, 0, 'dispose 应移除 include')
  assert.equal(registry.registered.length, 0, 'dispose 应注销 AgentToolRegistry 里的工具')
  assert.equal(lostListeners.size, 1, 'dispose 应移除 agent/created 监听')
})

test('DSH 0.3.x include 经 inject 的 scoped tools 访问器（保住插件归属）', async () => {
  const domain = await createFakeStorageDomain().open(commanderDomainSpec)
  const stores = createStores(domain)
  const { Ctor } = createFakeAgentToolRegistryCtor()
  const raw = createFakeAgentRegistryTools()
  const traced = createFakeAgentRegistryTools()
  const injectCalls: string[][] = []
  const ctx = {
    get(name: string) { return name === 'tools' ? raw.service : undefined },
    inject(names: string[], callback: (scoped: unknown) => void) {
      injectCalls.push([...names])
      if (names.includes('tools')) {
        const scoped = {
          get(name: string) { return name === 'tools' ? traced.service : undefined },
          tools: traced.service,
        }
        callback(scoped)
      }
      return () => undefined
    },
  }
  const dispatchService = { dispatchTask: async () => ({ status: 'rejected' as const, code: 'x', message: 'x' }), currentPending: () => null, prune: () => 0, decisions: {} as never }
  const tools = createCommanderTools({
    ctx: ctx as never,
    stores,
    dispatchService,
    commanderSessionId: () => 'session-commander',
    now: () => 1000,
    agentToolRegistryLoader: async () => Ctor,
  })
  await tools.prepare()
  assert.equal(tools.install(), true)
  assert.ok(injectCalls.some((names) => names.includes('tools')))
  assert.deepEqual(traced.legacyRegistered, [])
  assert.equal(traced.included.length, 1, '必须通过带身份的 scoped tools 访问器 include')
  assert.equal(raw.included.length, 0, '不得在 ctx.get 裸实例上 include')
  tools.dispose()
})

test('DSH 0.3.x 找不到 AgentToolRegistry 时降级不注册（不静默放开全局可见）', async () => {
  const domain = await createFakeStorageDomain().open(commanderDomainSpec)
  const stores = createStores(domain)
  const { service, included, legacyRegistered } = createFakeAgentRegistryTools()
  const diagnostics: string[] = []
  const ctx = { get: (name: string) => (name === 'tools' ? service : undefined), tools: service }
  const dispatchService = { dispatchTask: async () => ({ status: 'rejected' as const, code: 'x', message: 'x' }), currentPending: () => null, prune: () => 0, decisions: {} as never }
  const tools = createCommanderTools({
    ctx: ctx as never,
    stores,
    dispatchService,
    commanderSessionId: () => 'session-commander',
    now: () => 1000,
    agentToolRegistryLoader: async () => null,
    onDiagnostic: (message) => diagnostics.push(message),
  })
  await tools.prepare()
  assert.equal(tools.install(), false)
  assert.equal(included.length, 0)
  assert.equal(legacyRegistered.length, 0)
  assert.ok(diagnostics.some((message) => message.includes('AgentToolRegistry is unavailable')))
  tools.dispose()
})
