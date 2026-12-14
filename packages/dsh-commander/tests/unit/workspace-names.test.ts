import test from 'node:test'
import assert from 'node:assert/strict'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { defaultWorkspaceRecord, type TaskRecord } from '../../src/host/schema.ts'
import { buildTaskView } from '../../src/host/api/state.ts'
import { createFakeCtx, createFakeStorageDomain } from '../fakes/fakes.ts'
import {
  historicalWorkspaceNameOf, readableWorkspaceName, resolveWorkspaceNames, workspaceNameOfTask, workspaceNameOfTaskSync,
} from '../../src/host/workspace-names.ts'

test('readableWorkspaceName rejects empty values and raw-id placeholders', () => {
  assert.equal(readableWorkspaceName(' Alpha ', 'ws_a'), 'Alpha')
  assert.equal(readableWorkspaceName('', 'ws_a'), undefined)
  assert.equal(readableWorkspaceName('   ', 'ws_a'), undefined)
  assert.equal(readableWorkspaceName('ws_a', 'ws_a'), undefined)
  assert.equal(readableWorkspaceName(undefined, 'ws_a'), undefined)
})

test('resolveWorkspaceNames backfills a cached id with missing name via registry.get once and writes back', async () => {
  const domain = await createFakeStorageDomain().open(commanderDomainSpec)
  const stores = createStores(domain)
  await stores.workspaces.put({
    ...defaultWorkspaceRecord({ id: 'ws_a', name: '', path: '/tmp/a' }),
    allowed: true,
  })
  let getCalls = 0
  const ctx = createFakeCtx({
    services: {
      workspaceRegistry: {
        async list() { return [{ id: 'ws_a', path: '/tmp/a' }] },
        async get(id: string) {
          getCalls += 1
          return id === 'ws_a' ? { id, name: 'Alpha', path: '/tmp/a' } : undefined
        },
      },
    },
  })
  const first = await resolveWorkspaceNames({ ctx, stores, ids: ['ws_a'] })
  assert.equal(first.names.get('ws_a'), 'Alpha')
  assert.equal(getCalls, 1)
  assert.equal(stores.workspaces.get('ws_a')?.name, 'Alpha', '名称写回配置缓存')
  // 第二次直接命中 memo/store，不再回源。
  const second = await resolveWorkspaceNames({ ctx, stores, ids: ['ws_a'] })
  assert.equal(second.names.get('ws_a'), 'Alpha')
  assert.equal(getCalls, 1)
})

test('resolveWorkspaceNames uses readable cache names without registry lookup; unknown id stays unresolved', async () => {
  const domain = await createFakeStorageDomain().open(commanderDomainSpec)
  const stores = createStores(domain)
  await stores.workspaces.put({ ...defaultWorkspaceRecord({ id: 'ws_b', name: 'Beta', path: '/tmp/b' }), allowed: true })
  let getCalls = 0
  const ctx = createFakeCtx({
    services: {
      workspaceRegistry: {
        async list() { return [] },
        async get() { getCalls += 1; return undefined },
      },
    },
  })
  const resolved = await resolveWorkspaceNames({ ctx, stores, ids: ['ws_b', 'ws_deleted'] })
  assert.equal(resolved.names.get('ws_b'), 'Beta')
  assert.equal(resolved.names.has('ws_deleted'), false)
  assert.equal(getCalls, 1, '只对缺失 id 回源一次')
})

test('historicalWorkspaceNameOf preserves readable creation-time dispatch names for deleted workspace ids', async () => {
  const task = {
    workspaceId: '425e43bd-7080-4781-828f-a4d9cb7350e8',
    timeline: [
      { at: 1, type: 'created' as const, text: '任务已创建（draft）' },
      { at: 2, type: 'dispatch' as const, text: '第 1 轮派发到「dsh-commander」（new）· confirmed' },
    ],
  } as unknown as Pick<TaskRecord, 'workspaceId' | 'timeline'>
  assert.equal(historicalWorkspaceNameOf(task, task.workspaceId), 'dsh-commander')
  assert.equal(workspaceNameOfTask(task, new Map()), 'dsh-commander')
  const storeSet = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  assert.equal(workspaceNameOfTaskSync(task, storeSet), 'dsh-commander')
})

test('buildTaskView uses resolved workspaceName and omits it when truly unknown', () => {
  const base = {
    v: 1, id: 'task_1', title: 'T', goal: 'G', status: 'draft', workspaceId: 'ws_a', priority: 'normal', commandId: '',
    assignments: [], acceptance: [], timeline: [{ at: 1, type: 'created' as const, text: 'created' }],
    version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1,
  } as unknown as TaskRecord
  assert.equal(buildTaskView(base, { workspaceNames: new Map([['ws_a', 'Alpha']]) }).workspaceName, 'Alpha')
  const unknown = { ...base, workspaceId: 'ws_deleted', timeline: [{ at: 1, type: 'created' as const, text: 'created' }] } as TaskRecord
  assert.equal('workspaceName' in buildTaskView(unknown, { workspaceNames: new Map() }), false)
})
