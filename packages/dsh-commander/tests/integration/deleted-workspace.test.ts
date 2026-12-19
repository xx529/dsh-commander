// 已删除工作区回归：删除工作区后配置页不再展示残留条目；保存旧草案（含已删除工作区）不再报 unknown_workspace；
// 正常注册工作区的开关/摘要/权限配置照常保存；真正从未注册的 id 仍按契约拒绝。
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { defaultWorkspaceRecord } from '../../src/host/schema.ts'
import { buildWorkspaceViews } from '../../src/host/api/state.ts'
import { collectWorkspaceDirectory } from '../../src/host/dispatch/candidates.ts'
import {
  createFakeCtx,
  createFakeSessionController,
  createFakeStorageDomain,
  createFakeTools,
  createFakeWebServer,
  createFakeWorkspaceRegistry,
  disposeAll,
} from '../fakes/fakes.ts'

const REGISTERED = [
  { id: 'ws-a', name: 'Alpha', path: '/tmp/a' },
  { id: 'ws-b', name: 'Beta', path: '/tmp/b' },
]
const DELETED_ID = '65637753-c089-40dd-ba41-5a07deleted0'

async function setup() {
  const storage = createFakeStorageDomain()
  const webServer = createFakeWebServer()
  const controller = createFakeSessionController()
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer,
      sessionController: controller,
      tools: createFakeTools(),
      workspaceRegistry: createFakeWorkspaceRegistry(REGISTERED),
    },
  })
  await apply(ctx)
  const stores = createStores(await storage.open(commanderDomainSpec))
  // 模拟工作区被删除后遗留的旧配置记录（仍 allowed=true + 摘要）。
  await stores.workspaces.put({
    ...defaultWorkspaceRecord({ id: DELETED_ID, name: 'Research', path: '/tmp/research' }),
    allowed: true,
    summary: '已删除工作区的旧摘要',
    capabilityPolicy: { mode: 'auto' },
  })
  const invoke = (method: string, path: string, body?: unknown, headers?: Record<string, string>) => webServer.invoke(method, path, body, headers)
  return { ctx, stores, invoke }
}

test('已删除工作区不再出现在指挥官配置列表与工作区目录中', async () => {
  const { ctx, stores, invoke } = await setup()
  const state = await invoke('GET', '/commander/state')
  assert.equal(state.status, 200)
  const ids = (state.body as { workspaces: Array<{ id: string }> }).workspaces.map((row) => row.id)
  assert.deepEqual(ids, ['ws-a', 'ws-b'])
  assert.equal(ids.includes(DELETED_ID), false)

  const directory = await collectWorkspaceDirectory({ ctx, stores })
  assert.deepEqual(directory.map((entry) => entry.id).sort(), ['ws-a', 'ws-b'])
  disposeAll(ctx)
})

test('保存已删除工作区的开关/摘要不报 unknown_workspace，并清掉残留记录；正常 workspace 正常保存', async () => {
  const { ctx, stores, invoke } = await setup()
  const saved = await invoke('PUT', '/commander/workspaces', {
    workspaces: [
      { id: DELETED_ID, allowed: false, summary: '残留工作区改摘要', policy: 'inherit' },
      { id: 'ws-a', allowed: true, summary: 'Alpha 正常摘要', policy: 'auto', permissionPreset: 'workspace-write' },
    ],
    requestId: 'req_ws_deleted_1',
  })
  assert.equal(saved.status, 200)
  const body = saved.body as { ok: boolean; workspaces: Array<{ id: string; allowed: boolean; summary: string; policy: string; permissionPreset: string }> }
  assert.equal(body.ok, true)
  assert.deepEqual(body.workspaces.map((row) => row.id), ['ws-a', 'ws-b'])
  assert.equal(stores.workspaces.get(DELETED_ID), undefined, '残留记录随整体替换被清理')

  const alpha = stores.workspaces.get('ws-a')
  assert.equal(alpha?.allowed, true)
  assert.equal(alpha?.summary, 'Alpha 正常摘要')
  assert.equal(alpha?.capabilityPolicy.mode, 'auto')
  assert.equal(alpha?.permissionPreset, 'workspace-write')

  const state = await invoke('GET', '/commander/state')
  const rows = (state.body as { workspaces: Array<{ id: string; allowed: boolean; summary: string; policy: string; permissionPreset: string }> }).workspaces
  assert.equal(rows.some((row) => row.id === DELETED_ID), false)
  const alphaView = rows.find((row) => row.id === 'ws-a')
  assert.equal(alphaView?.allowed, true)
  assert.equal(alphaView?.summary, 'Alpha 正常摘要')
  assert.equal(alphaView?.policy, 'auto')
  assert.equal(alphaView?.permissionPreset, 'workspace-write')
  disposeAll(ctx)
})

test('仅提交已删除工作区也可保存成功（返回空/无该工作区），不报 unknown_workspace', async () => {
  const { ctx, stores, invoke } = await setup()
  const saved = await invoke('PUT', '/commander/workspaces', {
    workspaces: [{ id: DELETED_ID, allowed: true, summary: '只改残留' }],
    requestId: 'req_ws_deleted_2',
  })
  assert.equal(saved.status, 200)
  assert.equal(stores.workspaces.get(DELETED_ID), undefined)
  const body = saved.body as { workspaces: Array<{ id: string }> }
  assert.equal(body.workspaces.some((row) => row.id === DELETED_ID), false)
  disposeAll(ctx)
})

test('真正未知的 workspace id 仍按契约返回 unknown_workspace', async () => {
  const { ctx, invoke } = await setup()
  const unknown = await invoke('PUT', '/commander/workspaces', {
    workspaces: [{ id: 'nope', allowed: true }],
    requestId: 'req_ws_unknown_1',
  })
  assert.equal(unknown.status, 400)
  assert.equal((unknown.body as { code: string }).code, 'unknown_workspace')
  disposeAll(ctx)
})

test('registry 不可用时回退到存储记录（兼容旧宿主）', async () => {
  const domain = await createFakeStorageDomain().open(commanderDomainSpec)
  const stores = createStores(domain)
  await stores.workspaces.put({
    ...defaultWorkspaceRecord({ id: 'ws-legacy', name: 'Legacy', path: '/tmp/legacy' }),
    allowed: true,
  })
  const ctx = createFakeCtx()
  const views = await buildWorkspaceViews(ctx, stores)
  assert.equal(views.length, 1)
  assert.equal(views[0]?.id, 'ws-legacy')
  assert.equal(views[0]?.allowed, true)
  const directory = await collectWorkspaceDirectory({ ctx, stores })
  assert.equal(directory.length, 1)
  assert.equal(directory[0]?.id, 'ws-legacy')
})
