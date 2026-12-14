// 工作区名称兜底集成：快照/详情下发 workspaceName；缓存 id 无 name 回源 registry.get 并写回；
// 旧 id 保留 timeline 历史名称；未知 id 不裸露 id（客户端占位）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { defaultWorkspaceRecord, type TaskRecord } from '../../src/host/schema.ts'
import {
  createFakeAgents, createFakeCtx, createFakeSessionController, createFakeStorageDomain,
  createFakeTools, createFakeWebServer, createFakeWorkspaceRegistry,
} from '../fakes/fakes.ts'
import { workspaceNameOfTask } from '../../src/host/workspace-names.ts'

async function setup() {
  const storage = createFakeStorageDomain()
  const webServer = createFakeWebServer()
  const controller = createFakeSessionController()
  const agents = createFakeAgents()
  const registry = createFakeWorkspaceRegistry([
    { id: 'ws-a', name: 'Alpha', path: '/tmp/a' },
    { id: 'ws-lazy', name: 'Lazy WS', path: '/tmp/lazy' },
  ])
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer,
      sessionController: controller,
      agents,
      tools: createFakeTools(),
      workspaceRegistry: registry,
    },
  })
  await apply(ctx)
  const stores = createStores(await storage.open(commanderDomainSpec))
  return { ctx, webServer, stores }
}

function seedTask(stores: ReturnType<typeof createStores>, overrides: Partial<TaskRecord> & { id: string }): TaskRecord {
  const task: TaskRecord = {
    v: 1, title: overrides.id, goal: 'G', status: 'draft', workspaceId: 'ws-a', priority: 'normal', commandId: '',
    assignments: [], acceptance: [], timeline: [{ at: 1, type: 'created', text: '任务已创建（draft）' }],
    version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1, ...overrides,
  }
  void stores.tasks.put(task)
  return task
}

test('snapshot/detail resolve workspaceName and preserve historical dispatch name for deleted workspace id', async () => {
  const host = await setup()
  await host.stores.workspaces.put({ ...defaultWorkspaceRecord({ id: 'ws-lazy', name: '', path: '/tmp/lazy' }), allowed: true })
  seedTask(host.stores, { id: 'task_lazy', workspaceId: 'ws-lazy' })
  seedTask(host.stores, {
    id: 'task_old',
    workspaceId: '425e43bd-7080-4781-828f-a4d9cb7350e8',
    timeline: [
      { at: 1, type: 'created', text: '任务已创建（draft）' },
      { at: 2, type: 'dispatch', text: '第 1 轮派发到「dsh-commander」（new）· confirmed' },
    ],
  })
  seedTask(host.stores, { id: 'task_unknown', workspaceId: 'ws_deleted' })

  const state = await host.webServer.invoke('GET', '/commander/state')
  assert.equal(state.status, 200)
  const snapshot = state.body as {
    tasks: Array<{ id: string; workspaceId: string; workspaceName?: string }>
    workspaces: Array<{ id: string; name: string }>
  }
  const lazy = snapshot.tasks.find((task) => task.id === 'task_lazy')
  assert.equal(lazy?.workspaceName, 'Lazy WS', '缓存缺 name 时回源并写回')
  assert.equal(host.stores.workspaces.get('ws-lazy')?.name, 'Lazy WS')
  assert.equal(snapshot.workspaces.find((row) => row.id === 'ws-lazy')?.name, 'Lazy WS')
  assert.equal(snapshot.tasks.find((task) => task.id === 'task_old')?.workspaceName, 'dsh-commander')
  assert.equal('workspaceName' in (snapshot.tasks.find((task) => task.id === 'task_unknown') ?? {}), false)

  const detail = await host.webServer.invoke('GET', '/commander/tasks/task_old')
  assert.equal(detail.status, 200)
  const body = detail.body as { task: { workspaceId: string; workspaceName?: string } }
  assert.equal(body.task.workspaceName, 'dsh-commander')
})

test('workspaceNameOfTask keeps unknown-id tasks from exposing the raw id as name', async () => {
  const host = await setup()
  const task = seedTask(host.stores, { id: 'task_bare', workspaceId: '425e43bd-7080-4781-828f-a4d9cb7350e8' })
  const resolved = workspaceNameOfTask(task, new Map())
  assert.notEqual(resolved, task.workspaceId)
  assert.equal(resolved, undefined)
})
