// recoverTo=running 必须真的有在跑的回合：只查 primarySessionId 存在会把「会话已停止/空闲」的卡
// 恢复成 running，之后 dispatch 又因 running 拒绝（2026-12-11 user 报告的同形态事故）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createCommanderTools } from '../../src/host/tools/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { createFakeAgent, createFakeCtx, createFakeStorageDomain, createFakeTools } from '../fakes/fakes.ts'
import type { AgentsService } from '../../src/host/dsh-types.ts'
import type { TaskRecord } from '../../src/host/schema.ts'

const blockedTask = (code: string | undefined = 'manual'): TaskRecord => ({
  v: 1, id: 'task_blocked', title: '被暂停的设计卡', goal: 'G', status: 'blocked', workspaceId: 'ws-a',
  priority: 'normal', commandId: '', primarySessionId: 's-work', assignments: ['s-work'], acceptance: [],
  block: { reason: '用户暂停（看板）', ...(code !== undefined ? { code } : {}), since: 1 },
  timeline: [{ at: 1, type: 'created', text: 'created' }],
  version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1,
})

async function setup(agents: AgentsService | undefined, code: string | undefined = 'manual') {
  const domain = await createFakeStorageDomain().open(commanderDomainSpec)
  const stores = createStores(domain)
  await stores.config.update((current) => ({ ...current, commander: { ...current.commander, sessionId: 'session-commander', workspaceId: 'ws' } }), 1)
  const toolsService = createFakeTools()
  const ctx = createFakeCtx({
    services: {
      tools: toolsService,
      ...(agents !== undefined ? { agents } : {}),
    },
  })
  const tools = createCommanderTools({
    ctx: ctx as never,
    stores,
    dispatchService: { dispatchTask: async () => ({ status: 'rejected' as const, code: 'x', message: 'x' }), currentPending: () => null, prune: () => 0, decisions: {} as never },
    commanderSessionId: () => 'session-commander',
    now: () => 2_000,
  })
  await tools.prepare()
  await stores.tasks.put(blockedTask(code))
  await stores.sessions.upsert({ v: 1, sessionId: 's-work', workspaceId: 'ws-a', taskId: 'task_blocked', role: 'work', mode: 'new', createdAt: 1, status: 'idle' })
  const exec = { agent: createFakeAgent({ sessionId: 'session-commander' }), signal: { throwIfAborted: () => undefined } }
  const spec = tools.specs()?.commander_task_update as { execute: (args: unknown, exec: unknown) => Promise<unknown> }
  return { stores, tools, spec, exec }
}

test('recoverTo=running 在 Agent 空闲时拒绝，任务保持 blocked', async () => {
  const { stores, tools, spec, exec } = await setup({ get: (sessionId: string) => (sessionId === 's-work' ? { id: sessionId, status: 'idle' } : undefined) })
  const result = (await spec.execute({ taskId: 'task_blocked', expectedRevision: 1, action: 'recover', recoverTo: 'running' }, exec)) as { ok: boolean; code: string; message: string }
  assert.equal(result.ok, false)
  assert.equal(result.code, 'precondition')
  assert.match(result.message, /没有在跑的回合/u)
  assert.equal(stores.tasks.get('task_blocked')?.status, 'blocked')
  assert.equal(stores.tasks.get('task_blocked')?.version, 1)
  tools.dispose()
})

test('recoverTo=running 在 Agent 正在跑时允许', async () => {
  const { stores, tools, spec, exec } = await setup({ get: (sessionId: string) => (sessionId === 's-work' ? { id: sessionId, status: 'running' } : undefined) })
  const result = (await spec.execute({ taskId: 'task_blocked', expectedRevision: 1, action: 'recover', recoverTo: 'running' }, exec)) as { taskId: string; status: string; version: number }
  assert.equal(result.status, 'running')
  assert.equal(stores.tasks.get('task_blocked')?.status, 'running')
  assert.equal(stores.tasks.get('task_blocked')?.block, undefined)
  tools.dispose()
})

test('recoverTo=running 在会话已不存在时拒绝', async () => {
  const { stores, tools, spec, exec } = await setup({ get: () => undefined })
  const result = (await spec.execute({ taskId: 'task_blocked', expectedRevision: 1, action: 'recover', recoverTo: 'running' }, exec)) as { ok: boolean; code: string; message: string }
  assert.equal(result.ok, false)
  assert.equal(result.code, 'precondition')
  assert.equal(stores.tasks.get('task_blocked')?.status, 'blocked')
  tools.dispose()
})

test('机器 block（report_blocked）保留只改状态语义：Agent idle 也允许恢复到 running', async () => {
  const { stores, tools, spec, exec } = await setup({ get: (sessionId: string) => (sessionId === 's-work' ? { id: sessionId, status: 'idle' } : undefined) }, 'report_blocked')
  const result = (await spec.execute({ taskId: 'task_blocked', expectedRevision: 1, action: 'recover', recoverTo: 'running' }, exec)) as { status: string }
  assert.equal(result.status, 'running')
  assert.equal(stores.tasks.get('task_blocked')?.status, 'running')
  tools.dispose()
})

test('宿主没有 agents 服务时放行（旧宿主/测试夹具，无法核对）', async () => {
  const { stores, tools, spec, exec } = await setup(undefined)
  const result = (await spec.execute({ taskId: 'task_blocked', expectedRevision: 1, action: 'recover', recoverTo: 'running' }, exec)) as { status: string }
  assert.equal(result.status, 'running')
  assert.equal(stores.tasks.get('task_blocked')?.status, 'running')
  tools.dispose()
})
