// 人用依赖编辑器（2026-12-10 方案 A）：draft/proposed/queued/running/review/blocked(任意 round) 可补/删边；
// 终态与 pending dispatch 拒绝；只影响下一次派发、不打断会话；补边后给已开工下游补投 [task-handoff]；
// 审计落 timeline（actor=user、before/after、deps、reason）。指挥官 set_dependencies 守卫不变（另测）。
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
  const captured: Array<{ content?: Array<{ text?: string }>; source?: Record<string, unknown> }> = []
  const liveAgent = { followup: (message: unknown) => { captured.push(message as typeof captured[number]) } }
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
  const bound = await webServer.invoke('POST', '/commander/binding', { mode: 'new', cwd: '/tmp/commander-ws', requestId: 'req_depset_bind' })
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
  return { stores, webServer, controller, specOf, exec, texts }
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

/** 人用依赖路由：成功后返回任务 summary（不含 timeline）；这里返回原始 JSON。 */
async function setDeps(
  webServer: ReturnType<typeof createFakeWebServer>,
  taskId: string,
  dependsOn: string[],
  body: Record<string, unknown> = {},
) {
  return webServer.invoke('POST', `/commander/tasks/${taskId}/dependencies`, { dependsOn, requestId: `req_depset_${taskId}_${String(Math.random()).slice(2)}`, ...body })
}

test('review 可补：写 dependsOn + timeline 审计（actor/before-after/deps/reason），并补投一条 [task-handoff]', async () => {
  const host = await setup()
  seed(host.stores, {
    id: 'task_up_a', title: '上游 A', status: 'review',
    acceptNote: { text: '沿用 v2 接口，别重跑迁移', at: 100, round: 1 },
  })
  seed(host.stores, {
    id: 'task_down_b', title: '下游 B', status: 'review', round: 2,
    dependsOn: ['task_old_x'], unlock: { task_old_x: 'report' },
    primarySessionId: 's-b', assignments: ['s-b'],
  })
  seed(host.stores, { id: 'task_old_x', title: '旧上游 X', status: 'review' })
  const before = host.stores.tasks.get('task_down_b')
  const result = await setDeps(host.webServer, 'task_down_b', ['task_up_a'], { expectedRevision: before?.version, reason: '漏记的依赖' })
  assert.equal(result.status, 200, JSON.stringify(result.body))
  const body = result.body as { ok: boolean; duplicate: boolean; task: { status: string; dependsOn: string[]; version: number }; before: string[] }
  assert.equal(body.ok, true)
  assert.equal(body.duplicate, false)
  assert.deepEqual(body.before, ['task_old_x'])
  assert.equal(body.task.status, 'review')
  assert.deepEqual(body.task.dependsOn, ['task_up_a'])

  const updated = host.stores.tasks.get('task_down_b')
  assert.equal(updated?.status, 'review', '补边不打断/不改状态')
  assert.deepEqual(updated?.dependsOn, ['task_up_a'])
  assert.equal(updated?.unlock, undefined, '被移除边的档位一并丢弃')
  // 审计：谁在何时补的、补前补后、原因。
  const audit = updated?.timeline.filter((item) => item.type === 'set_dependencies').at(-1)
  assert.equal(audit?.actor, 'user')
  assert.equal(audit?.reason, '漏记的依赖')
  assert.deepEqual(audit?.changes, [{ field: 'dependsOn', before: ['task_old_x'], after: ['task_up_a'] }])
  assert.deepEqual(audit?.deps, { added: ['task_up_a'], removed: ['task_old_x'] })
  assert.match(audit?.text ?? '', /用户补依赖（任务已开工）/)
  assert.match(audit?.text ?? '', /新增 上游 A/)
  assert.match(audit?.text ?? '', /移除 旧上游 X/)
  assert.equal(typeof audit?.at, 'number')

  // 补投：新上游已有 acceptNote → 立即一条 [task-handoff]，带原文与 dependsOn。
  const handoff = host.texts().filter((text) => text.includes('[task-handoff]'))
  assert.equal(handoff.length, 1)
  assert.match(handoff[0] ?? '', /taskId=task_down_b/)
  assert.match(handoff[0] ?? '', /沿用 v2 接口，别重跑迁移/)
  assert.match(handoff[0] ?? '', /dependsOn=task_up_a/)
  assert.equal(updated?.dependencyNotifiedAt, undefined, '已开工下游不写 dependencyNotifiedAt')
  assert.equal((updated?.handoffSeen ?? []).length, 1)
  // 重复提交同样数组 = 幂等，不再补投/不再写 timeline。
  const duplicate = await setDeps(host.webServer, 'task_down_b', ['task_up_a'])
  assert.equal(duplicate.status, 200)
  assert.equal((duplicate.body as { duplicate: boolean }).duplicate, true)
  assert.equal(host.stores.tasks.get('task_down_b')?.version, updated?.version)
  assert.equal(host.texts().filter((text) => text.includes('[task-handoff]')).length, 1)
})

test('blocked round≥2 可补；新上游只有 reportSummary 时补投也标「报告先到，尚未验收」', async () => {
  const host = await setup()
  seed(host.stores, {
    id: 'task_up_rep', title: '上游报告', status: 'review',
    reportOutcome: 'delivered', reportSummary: { text: '报告结论：接口已冻结', at: 200 },
  })
  seed(host.stores, { id: 'task_down_blocked', title: '返工后被挡', status: 'blocked', round: 3, primarySessionId: 's-c', assignments: ['s-c'] })
  const result = await setDeps(host.webServer, 'task_down_blocked', ['task_up_rep'])
  assert.equal(result.status, 200, JSON.stringify(result.body))
  const updated = host.stores.tasks.get('task_down_blocked')
  assert.equal(updated?.status, 'blocked')
  assert.deepEqual(updated?.dependsOn, ['task_up_rep'])
  const audit = updated?.timeline.filter((item) => item.type === 'set_dependencies').at(-1)
  assert.equal(audit?.actor, 'user')
  assert.match(audit?.text ?? '', /用户补依赖（任务已开工）/)
  const handoff = host.texts().filter((text) => text.includes('[task-handoff]'))
  assert.equal(handoff.length, 1)
  assert.match(handoff[0] ?? '', /报告结论：接口已冻结/)
  assert.match(handoff[0] ?? '', /报告先到，尚未验收/)
})

test('终态拒绝（done/cancelled/archived），draft/proposed/queued/running 允许', async () => {
  const host = await setup()
  seed(host.stores, { id: 'task_up_ok', status: 'running' })
  seed(host.stores, { id: 'task_terminal_done', status: 'done' })
  seed(host.stores, { id: 'task_terminal_cancel', status: 'cancelled' })
  seed(host.stores, { id: 'task_terminal_arch', status: 'archived', archivedFrom: 'review' })
  for (const taskId of ['task_terminal_done', 'task_terminal_cancel', 'task_terminal_arch']) {
    const rejected = await setDeps(host.webServer, taskId, ['task_up_ok'])
    assert.equal(rejected.status, 400, `${taskId}: ${JSON.stringify(rejected.body)}`)
    assert.equal((rejected.body as { code: string }).code, 'invalid_request')
    assert.equal(host.stores.tasks.get(taskId)?.dependsOn, undefined)
  }
  for (const [index, status] of ['draft', 'proposed', 'queued', 'running'].entries()) {
    const id = `task_open_${String(index)}`
    seed(host.stores, { id, status: status as TaskRecord['status'], primarySessionId: `s-${id}`, assignments: [`s-${id}`] })
    const ok = await setDeps(host.webServer, id, ['task_up_ok'])
    assert.equal(ok.status, 200, `${status}: ${JSON.stringify(ok.body)}`)
    assert.deepEqual(host.stores.tasks.get(id)?.dependsOn, ['task_up_ok'])
  }
})

test('有 pending dispatch 时 409，且不写依赖', async () => {
  const host = await setup()
  seed(host.stores, { id: 'task_up_pending', status: 'running' })
  seed(host.stores, { id: 'task_pending', status: 'draft' })
  const dispatch = (await host.specOf('commander_task_dispatch').execute({ taskId: 'task_pending', requestId: 'req_pending_1', prompt: '首派' }, host.exec)) as { status: string }
  assert.equal(dispatch.status, 'needs_confirmation')
  const rejected = await setDeps(host.webServer, 'task_pending', ['task_up_pending'])
  assert.equal(rejected.status, 409)
  assert.equal((rejected.body as { code: string }).code, 'conflict')
  assert.equal(host.stores.tasks.get('task_pending')?.dependsOn, undefined)
})

test('校验：上限 20（20 可保存、21 被拒且有明确提示）、无自环、无重复、目标合法、无环；CAS 冲突 409；未知任务 404', async () => {
  const host = await setup()
  for (const id of ['task_val_a', 'task_val_b', 'task_val_c', 'task_val_d', 'task_val_e', 'task_val_f']) seed(host.stores, { id })
  seed(host.stores, { id: 'task_val_cancelled', status: 'cancelled' })
  seed(host.stores, { id: 'task_val_target', status: 'running' })
  const manyIds = Array.from({ length: 21 }, (_, index) => `task_val_many_${String(index + 1).padStart(2, '0')}`)
  for (const id of manyIds) seed(host.stores, { id })
  const tooMany = await setDeps(host.webServer, 'task_val_target', manyIds)
  assert.equal(tooMany.status, 400)
  assert.match((tooMany.body as { message: string }).message, /at most 20/)
  assert.equal(host.stores.tasks.get('task_val_target')?.dependsOn, undefined)
  const twenty = await setDeps(host.webServer, 'task_val_target', manyIds.slice(0, 20))
  assert.equal(twenty.status, 200, JSON.stringify(twenty.body))
  assert.deepEqual(host.stores.tasks.get('task_val_target')?.dependsOn, manyIds.slice(0, 20))
  const self = await setDeps(host.webServer, 'task_val_target', ['task_val_target'])
  assert.equal(self.status, 400)
  const dup = await setDeps(host.webServer, 'task_val_target', ['task_val_a', 'task_val_a'])
  assert.equal(dup.status, 400)
  const cancelled = await setDeps(host.webServer, 'task_val_target', ['task_val_cancelled'])
  assert.equal(cancelled.status, 400)
  const unknown = await setDeps(host.webServer, 'task_val_target', ['task_missing'])
  assert.equal(unknown.status, 400)
  // A→target 已存在；再给 A 加 target = 成环。
  seed(host.stores, { id: 'task_val_a', dependsOn: ['task_val_target'] })
  const cycle = await setDeps(host.webServer, 'task_val_target', ['task_val_a'])
  assert.equal(cycle.status, 400, JSON.stringify(cycle.body))
  assert.match((cycle.body as { message: string }).message, /cycle/)
  const missingTask = await setDeps(host.webServer, 'task_missing_owner', ['task_val_target'])
  assert.equal(missingTask.status, 404)
  const stale = await setDeps(host.webServer, 'task_val_target', ['task_val_b'], { expectedRevision: 999 })
  assert.equal(stale.status, 409)
  assert.deepEqual(host.stores.tasks.get('task_val_target')?.dependsOn, manyIds.slice(0, 20), 'CAS 冲突不覆盖已保存的 20 条依赖')
})

test('删边（放宽门控）也可人做：draft 下游删边后清 notifiedAt，审计记移除', async () => {
  const host = await setup()
  seed(host.stores, { id: 'task_rm_up', status: 'running' })
  seed(host.stores, { id: 'task_rm_down', status: 'draft', dependsOn: ['task_rm_up'], dependencyNotifiedAt: 5 })
  const result = await setDeps(host.webServer, 'task_rm_down', [])
  assert.equal(result.status, 200, JSON.stringify(result.body))
  const updated = host.stores.tasks.get('task_rm_down')
  assert.equal(updated?.dependsOn, undefined)
  assert.equal(updated?.dependencyNotifiedAt, undefined)
  const audit = updated?.timeline.filter((item) => item.type === 'set_dependencies').at(-1)
  assert.deepEqual(audit?.deps, { added: [], removed: ['task_rm_up'] })
})
