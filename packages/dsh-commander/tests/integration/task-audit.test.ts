// 任务详情审计 timeline：人改板 / 指挥官编辑 / 依赖增删 / block→recover 均落 tasks.timeline，
// 且重开存储域（模拟刷新/重启重读）后仍在。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createCommanderTools } from '../../src/host/tools/index.ts'
import { createBoardService } from '../../src/host/board/service.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { createFakeAgent, createFakeCtx, createFakeStorageDomain } from '../fakes/fakes.ts'
import type { TaskRecord } from '../../src/host/schema.ts'

function baseTask(overrides: Partial<TaskRecord> = {}): TaskRecord {
  return {
    v: 1,
    id: 'task_audit',
    title: '旧标题',
    goal: '把任务详情补全：展示 goal 与每次修改的审计记录',
    status: 'draft',
    workspaceId: 'ws',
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
}

async function setup() {
  const storage = createFakeStorageDomain()
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  await stores.tasks.put(baseTask())
  await stores.tasks.put(baseTask({ id: 'dep_a', title: '旧前置', status: 'done' }))
  await stores.tasks.put(baseTask({ id: 'dep_b', title: '新前置', status: 'done' }))

  const ctx = createFakeCtx()
  const board = createBoardService({
    ctx,
    stores,
    deliverer: { deliverContextMessage: async () => undefined },
    now: () => 1_000,
    mergeWindowMs: 60_000,
  })
  const tools = createCommanderTools({
    ctx,
    stores,
    dispatchService: {
      dispatchTask: async () => ({ status: 'rejected' as const, code: 'x', message: 'x' }),
      currentPending: () => null,
      prune: () => 0,
      decisions: {} as never,
    },
    commanderSessionId: () => 'session-commander',
    now: () => 2_000,
    hasPendingDispatch: () => false,
  })
  await tools.prepare()
  const specs = tools.specs() as Record<string, { execute: (args: unknown, exec: unknown) => Promise<unknown> }>
  const exec = { agent: createFakeAgent({ sessionId: 'session-commander' }), signal: { throwIfAborted: () => undefined } }
  return { storage, stores, board, specs, exec }
}

test('detail audit timeline records human title edit, commander edit, deps and block→recover; survives reopen', async () => {
  const { storage, stores, board, specs, exec } = await setup()

  // ① 人改标题：before → after + actor=user
  const patched = await board.patchTask('task_audit', { field: 'title', value: '新标题', editId: 'edit_audit_1', requestId: 'req_audit_1' })
  assert.equal(patched.ok, true)
  let task = stores.tasks.get('task_audit')
  assert.equal(task?.title, '新标题')
  const titleEvent = task?.timeline.at(-1)
  assert.equal(titleEvent?.type, 'edit')
  assert.equal(titleEvent?.actor, 'user')
  assert.deepEqual(titleEvent?.changes, [{ field: 'title', before: '旧标题', after: '新标题' }])
  assert.match(titleEvent?.text ?? '', /旧标题.*新标题/)
  // timeline 与 boardEdits 同一时刻，客户端按 at 去重而不是两份历史
  assert.equal(stores.boardEdits.list().filter(edit => edit.taskId === 'task_audit')[0]?.at, titleEvent?.at)

  // ② 指挥官编辑：标题/优先级/进度/能力项都带差异
  const edited = await specs.commander_task_update?.execute({
    taskId: 'task_audit',
    expectedRevision: task?.version,
    action: 'edit',
    title: '指挥官改的标题',
    priority: 'high',
    progress: { label: '半程', pct: 0.5 },
    capabilityNeeds: ['browser'],
  }, exec) as { version: number }
  assert.equal(edited.version, 3)
  task = stores.tasks.get('task_audit')
  const editEvent = task?.timeline.at(-1)
  assert.equal(editEvent?.type, 'edit')
  assert.equal(editEvent?.actor, 'commander')
  assert.deepEqual(editEvent?.changes?.map(change => change.field), ['title', 'priority', 'progress', 'capabilityNeeds'])
  assert.match(editEvent?.text ?? '', /标题「新标题」→「指挥官改的标题」/)

  // ③ 依赖：dep_a → dep_b，增删对象都可读
  const deps = await specs.commander_task_update?.execute({
    taskId: 'task_audit',
    expectedRevision: task?.version,
    action: 'set_dependencies',
    dependsOn: ['dep_b'],
  }, exec) as { version: number }
  assert.equal(deps.version, 4)
  task = stores.tasks.get('task_audit')
  const depEvent = task?.timeline.at(-1)
  assert.equal(depEvent?.type, 'set_dependencies')
  assert.deepEqual(depEvent?.deps, { added: ['dep_b'], removed: [] })
  assert.match(depEvent?.text ?? '', /新增 新前置/)
  const depsBack = await specs.commander_task_update?.execute({
    taskId: 'task_audit',
    expectedRevision: task?.version,
    action: 'set_dependencies',
    dependsOn: ['dep_a'],
  }, exec) as { version: number }
  assert.equal(depsBack.version, 5)
  task = stores.tasks.get('task_audit')
  const depSwap = task?.timeline.at(-1)
  assert.deepEqual(depSwap?.deps, { added: ['dep_a'], removed: ['dep_b'] })
  assert.match(depSwap?.text ?? '', /移除 新前置/)

  // ④ block → recover：两条记录 + 原因
  const blocked = await specs.commander_task_update?.execute({
    taskId: 'task_audit',
    expectedRevision: task?.version,
    action: 'block',
    reason: '外部依赖未就绪',
  }, exec) as { version: number }
  assert.equal(blocked.version, 6)
  task = stores.tasks.get('task_audit')
  const blockEvent = task?.timeline.at(-1)
  assert.equal(blockEvent?.type, 'block')
  assert.equal(blockEvent?.actor, 'commander')
  assert.equal(blockEvent?.reason, '外部依赖未就绪')
  assert.match(blockEvent?.text ?? '', /外部依赖未就绪/)

  const recovered = await specs.commander_task_update?.execute({
    taskId: 'task_audit',
    expectedRevision: task?.version,
    action: 'recover',
    recoverTo: 'proposed',
  }, exec) as { version: number }
  assert.equal(recovered.version, 7)
  task = stores.tasks.get('task_audit')
  const recoverEvent = task?.timeline.at(-1)
  assert.equal(recoverEvent?.type, 'recover')
  assert.equal(recoverEvent?.reason, '外部依赖未就绪')
  assert.match(recoverEvent?.text ?? '', /原受阻原因：外部依赖未就绪/)

  // ⑤ 刷新/重读存储：重开 domain 后同一批审计事件仍在（不是前端推断）
  const reopened = createStores(await storage.open(commanderDomainSpec))
  const persisted = reopened.tasks.get('task_audit')
  assert.equal(persisted?.version, 7)
  const types = persisted?.timeline.map(item => item.type)
  assert.deepEqual(types, ['created', 'edit', 'edit', 'set_dependencies', 'set_dependencies', 'block', 'recover'])
  assert.deepEqual(persisted?.timeline[1]?.changes, [{ field: 'title', before: '旧标题', after: '新标题' }])
  assert.deepEqual(persisted?.timeline[4]?.deps, { added: ['dep_a'], removed: ['dep_b'] })
  assert.equal(reopened.boardEdits.list().filter(edit => edit.taskId === 'task_audit').length, 1)
  board.dispose()
})

test('archive keeps the audit timeline instead of collapsing it', async () => {
  const { stores, board } = await setup()
  await stores.tasks.put(baseTask({
    id: 'task_archive_audit',
    status: 'review',
    version: 3,
    acceptance: [{ id: 'acc_1', text: '验收', source: 'commander', state: 'evidence_present' }],
    timeline: [
      { at: 1, type: 'created', text: 'created' },
      { at: 2, type: 'edit', actor: 'user', text: '用户改板', changes: [{ field: 'title', before: 'A', after: 'B' }] },
      { at: 3, type: 'report', text: '整理报告' },
    ],
  }))
  const archived = await board.archiveTask('task_archive_audit')
  assert.equal(archived.ok, true)
  const task = stores.tasks.get('task_archive_audit')
  assert.deepEqual(task?.timeline.map(item => item.type), ['created', 'edit', 'report', 'status'])
  assert.match(task?.timeline.at(-1)?.text ?? '', /已归档/)
  board.dispose()
})
