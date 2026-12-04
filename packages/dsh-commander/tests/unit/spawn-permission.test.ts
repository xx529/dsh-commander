// C 方案：工作区固定权限模式。只验证 spawn 的开关语义：
// - mode=new 且工作区配置了 permissionPreset → create 后、prompt 前 set 一次
// - 未配置 / attach → 零调用
// - set/resolve/服务缺失 → fail-closed（不投递 prompt）
import test from 'node:test'
import assert from 'node:assert/strict'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { createStores } from '../../src/host/store/index.ts'
import { defaultWorkspaceRecord, type TaskRecord } from '../../src/host/schema.ts'
import { spawnDispatch, type SpawnInput } from '../../src/host/dispatch/spawn.ts'
import type { ConfirmationCandidate } from '../../src/host/dispatch/candidates.ts'
import { createFakeCtx, createFakeSessionController, createFakeStorageDomain } from '../fakes/fakes.ts'

const WORKSPACE = 'ws-perm'
const PRESETS = ['read-only', 'workspace-write', 'danger-full-access'] as const

const taskOf = (): TaskRecord => ({
  v: 1,
  id: 'task_perm',
  title: '权限模式测试',
  goal: '验证工作区固定权限模式',
  status: 'draft',
  workspaceId: WORKSPACE,
  priority: 'normal',
  commandId: '',
  assignments: [],
  acceptance: [],
  timeline: [],
  version: 1,
  createdAt: 1,
  updatedAt: 1,
  lastActivityAt: 1,
})

const targetOf = (mode: 'new' | 'attach', sessionId?: string): ConfirmationCandidate => ({
  workspaceId: WORKSPACE,
  workspaceName: 'WS',
  workspacePath: '/tmp/ws-perm',
  mode,
  ...(sessionId !== undefined ? { sessionId } : {}),
  pWorkspace: 0.9,
  pSession: 0.9,
  score: 0.9,
})

async function storesWith(preset?: (typeof PRESETS)[number]) {
  const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  await stores.workspaces.put({
    ...defaultWorkspaceRecord({ id: WORKSPACE, name: 'WS', path: '/tmp/ws-perm' }),
    ...(preset !== undefined ? { permissionPreset: preset } : {}),
  })
  return stores
}

function permissionFake(options: { failSet?: Error; rejectResolve?: boolean; onSet?: () => void } = {}) {
  const calls: Array<{ preset: string; session: unknown }> = []
  const service = {
    resolve(name: string): unknown {
      if (options.rejectResolve === true || !PRESETS.includes(name as (typeof PRESETS)[number])) throw new Error(`unknown preset ${name}`)
      return { sandbox: name }
    },
    set(session: unknown, preset: string): void {
      if (options.failSet !== undefined) throw options.failSet
      options.onSet?.()
      calls.push({ preset, session })
    },
  }
  return { service, calls }
}

function ctxOf(controller: ReturnType<typeof createFakeSessionController>, permission: unknown | undefined) {
  return createFakeCtx({
    services: {
      sessionController: controller,
      agents: { get: (sessionId: string) => ({ id: sessionId, session: { id: sessionId } }) },
      ...(permission !== undefined ? { permissionPresets: permission } : {}),
    },
  })
}

function inputOf(input: {
  controller: ReturnType<typeof createFakeSessionController>
  ctx: ReturnType<typeof createFakeCtx>
  stores: Awaited<ReturnType<typeof storesWith>>
  target?: ConfirmationCandidate
}): SpawnInput {
  return {
    ctx: input.ctx,
    stores: input.stores,
    task: taskOf(),
    decisionId: 'dec_perm',
    target: input.target ?? targetOf('new'),
    requestId: 'req_perm_1',
    prompt: '工作会话首条消息',
    controllerOverride: input.controller,
  }
}

test('new + workspace preset: set is called once after create and before prompt', async () => {
  const stores = await storesWith('read-only')
  const controller = createFakeSessionController()
  const order: string[] = []
  const permission = permissionFake({ onSet: () => order.push('set') })
  const originalPrompt = controller.prompt
  controller.prompt = async (request, signal) => {
    order.push('prompt')
    return originalPrompt.call(controller, request, signal)
  }
  const ctx = ctxOf(controller, permission.service)
  const result = await spawnDispatch(inputOf({ controller, ctx, stores }))

  assert.equal(result.ok, true)
  assert.equal(controller.created.length, 1)
  assert.equal(permission.calls.length, 1)
  assert.equal(permission.calls[0]?.preset, 'read-only')
  assert.equal(controller.prompts.length, 1)
  // 先 create（由 fake 记录）→ set → prompt：顺序断言 set 在 prompt 之前。
  assert.deepEqual(controller.created[0], { workspaceId: WORKSPACE })
  assert.ok(order.indexOf('set') >= 0 && order.indexOf('set') < order.indexOf('prompt'))
  assert.equal((permission.calls[0]?.session as { id?: string }).id, 'session-fake-1')
})

test('new without workspace preset: no set call, dispatch still succeeds', async () => {
  const stores = await storesWith()
  const controller = createFakeSessionController()
  const permission = permissionFake()
  const ctx = ctxOf(controller, permission.service)
  const result = await spawnDispatch(inputOf({ controller, ctx, stores }))

  assert.equal(result.ok, true)
  assert.equal(permission.calls.length, 0)
  assert.equal(controller.prompts.length, 1)
})

test('attach never creates a session and never sets policy', async () => {
  const stores = await storesWith('danger-full-access')
  const controller = createFakeSessionController()
  const permission = permissionFake()
  const ctx = ctxOf(controller, permission.service)
  const result = await spawnDispatch(inputOf({ controller, ctx, stores, target: targetOf('attach', 'session-existing') }))

  assert.equal(result.ok, true)
  assert.equal(controller.created.length, 0)
  assert.equal(permission.calls.length, 0)
  assert.equal(controller.prompts.length, 1)
})

test('set failure is fail-closed: no prompt, explicit error code', async () => {
  const stores = await storesWith('workspace-write')
  const controller = createFakeSessionController()
  const permission = permissionFake({ failSet: new Error('set exploded') })
  const ctx = ctxOf(controller, permission.service)
  const result = await spawnDispatch(inputOf({ controller, ctx, stores }))

  assert.equal(result.ok, false)
  if (!result.ok) {
    assert.equal(result.code, 'permission_apply_failed')
    assert.equal(result.sessionId, 'session-fake-1')
  }
  assert.equal(controller.prompts.length, 0)
})

test('unknown preset and missing service both fail closed before prompt', async () => {
  const stores = await storesWith('read-only')
  const controller = createFakeSessionController()
  const unknownCtx = ctxOf(controller, permissionFake({ rejectResolve: true }).service)
  const unknown = await spawnDispatch(inputOf({ controller, ctx: unknownCtx, stores }))
  assert.equal(unknown.ok, false)
  if (!unknown.ok) assert.equal(unknown.code, 'permission_preset_unknown')
  assert.equal(controller.prompts.length, 0)

  const controller2 = createFakeSessionController()
  const missing = await spawnDispatch(inputOf({ controller: controller2, ctx: ctxOf(controller2, undefined), stores }))
  assert.equal(missing.ok, false)
  if (!missing.ok) assert.equal(missing.code, 'permission_service_missing')
  assert.equal(controller2.prompts.length, 0)
})

test('explicit SpawnInput.permissionPreset overrides the workspace value (future B hook)', async () => {
  const stores = await storesWith('read-only')
  const controller = createFakeSessionController()
  const permission = permissionFake()
  const ctx = ctxOf(controller, permission.service)
  const result = await spawnDispatch({
    ...inputOf({ controller, ctx, stores }),
    permissionPreset: 'workspace-write',
  })

  assert.equal(result.ok, true)
  assert.equal(permission.calls[0]?.preset, 'workspace-write')
})
