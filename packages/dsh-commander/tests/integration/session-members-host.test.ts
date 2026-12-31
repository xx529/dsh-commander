// Host 接线：snapshot 给带主会话的活跃任务带 sessionMembers（subagent / teammate）；
// subagent/catalog 与 team/mode 事件后按根刷新并重推整行；缺 subagents 服务时缺省（不猜）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { defaultWorkspaceRecord, type TaskRecord } from '../../src/host/schema.ts'
import { createFakeCtx, createFakeSessionController, createFakeStorageDomain, createFakeWebServer, createFakeWorkspaceRegistry } from '../fakes/fakes.ts'

interface Members { subagents: number; teammates: number }
interface TaskRow {
  id: string
  status: string
  sessionMembers?: Members
  sessionAgents?: Array<{ id: string; name: string; working?: boolean; label?: string }>
}

function task(id: string, status: TaskRecord['status'], primarySessionId?: string): TaskRecord {
  return {
    v: 1, id, title: `任务 ${id}`, goal: '目标', status, workspaceId: 'ws-sm', priority: 'normal',
    commandId: '', assignments: primarySessionId === undefined ? [] : [primarySessionId],
    ...(primarySessionId === undefined ? {} : { primarySessionId }),
    acceptance: [], round: 1, timeline: [], version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1,
  }
}

const child = (id: string, mode: string) => ({
  kind: 'child', id, mode, activity: 'inactive', hasChildren: false, parentId: 'sess-live', depth: 1,
})

function framesOf(stream: { events: string[] }): Array<{ event?: string; data?: unknown }> {
  return stream.events.join('').split('\n\n').filter(Boolean).map(block => {
    const event = /^event: (.+)$/mu.exec(block)?.[1]
    const raw = /^data: (.+)$/mu.exec(block)?.[1]
    let data: unknown
    try { data = raw === undefined ? undefined : JSON.parse(raw) } catch { data = undefined }
    return { ...(event !== undefined ? { event } : {}), ...(data !== undefined ? { data } : {}) }
  })
}

test('Host snapshot + SSE: sessionMembers from listDescendants + agentTeam; refresh on catalog and team/mode', async () => {
  const storage = createFakeStorageDomain()
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  const rowsByRoot: Record<string, unknown[]> = {
    'sess-live': [child('c1', 'continuable'), child('c2', 'one-shot')],
    'sess-cold': [child('c3', 'continuable')],
  }
  const teamEnabled = new Map<string, boolean>([['sess-live', true], ['sess-cold', true]])
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer: createFakeWebServer(),
      sessionController: createFakeSessionController(),
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-sm', name: 'SM WS', path: '/tmp/sm', sessionIds: ['sess-live', 'sess-cold'] }]),
      sessions: { get: (id: string) => (id === 'sess-live' ? { id } : undefined) },
      sessionQuery: {
        readSession: async () => ({ events: [] }),
        listSessions: async () => [{ header: { id: 'sess-cold' } }, { header: { id: 'sess-live' } }],
      },
      subagents: { listDescendants: async (root: string) => rowsByRoot[root] ?? [] },
      sessionProjections: {
        getProjections: (subject: unknown, keys?: readonly string[]) => {
          if (keys?.includes('agentTeam')) {
            const id = (subject as { id?: string }).id ?? ''
            return { values: { agentTeam: { enabled: teamEnabled.get(id) === true, tasks: [] } } }
          }
          return { values: {} }
        },
        getProjectionsFromCache: (header: unknown, keys?: readonly string[]) => {
          if (keys?.includes('agentTeam')) {
            const id = (header as { id?: string }).id ?? ''
            return { values: { agentTeam: { enabled: teamEnabled.get(id) === true, tasks: [] } } }
          }
          return { values: {} }
        },
      },
    },
  })
  await stores.tasks.put(task('task_sm_live', 'review', 'sess-live'))
  await stores.tasks.put(task('task_sm_cold', 'done', 'sess-cold'))
  await stores.tasks.put(task('task_sm_none', 'draft'))
  await stores.workspaces.replaceAll([{ ...defaultWorkspaceRecord({ id: 'ws-sm', name: 'SM WS', path: '/tmp/sm' }), allowed: true }])
  await apply(ctx)
  const webServer = ctx.services.get('webServer') as ReturnType<typeof createFakeWebServer>

  const first = await webServer.invoke('GET', '/commander/state')
  assert.equal(first.status, 200)
  const rows = (first.body as { tasks: TaskRow[] }).tasks
  assert.deepEqual(rows.find(row => row.id === 'task_sm_live')?.sessionMembers, { subagents: 2, teammates: 1 })
  assert.deepEqual(rows.find(row => row.id === 'task_sm_cold')?.sessionMembers, { subagents: 1, teammates: 1 })
  assert.equal(rows.find(row => row.id === 'task_sm_none')?.sessionMembers, undefined, '无主会话不带 sessionMembers')

  // SSE：new subagent under the root → task.updated with subagents 3 / teammates 2。
  const stream = await webServer.invoke('GET', '/commander/state', undefined, { accept: 'text/event-stream' })
  rowsByRoot['sess-live'] = [...rowsByRoot['sess-live']!, child('c4', 'continuable')]
  ctx.emit('session/event', { id: 'sess-live' }, { seq: 30, type: 'subagent/catalog', data: {} })
  await new Promise(resolve => setTimeout(resolve, 80))
  const updated = (latest = true) => framesOf(stream)
    .filter(frame => frame.event === 'task.updated')
    .map(frame => (frame.data as { task: TaskRow }).task)
    .filter(row => row.id === 'task_sm_live')
    .at(latest ? -1 : 0)
  assert.deepEqual(updated()?.sessionMembers, { subagents: 3, teammates: 2 })

  // SSE：team/mode 关闭 → teammates 0，subagents 不变。
  teamEnabled.set('sess-live', false)
  ctx.emit('session/event', { id: 'sess-live' }, { seq: 31, type: 'team/mode', data: { enabled: false } })
  await new Promise(resolve => setTimeout(resolve, 80))
  assert.deepEqual(updated()?.sessionMembers, { subagents: 3, teammates: 0 })
})

test('Host snapshot without the subagents service: no sessionMembers (degrades, does not throw)', async () => {
  const storage = createFakeStorageDomain()
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer: createFakeWebServer(),
      sessionController: createFakeSessionController(),
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-sm', name: 'SM WS', path: '/tmp/sm', sessionIds: ['sess-cold'] }]),
      sessions: { get: () => undefined },
      sessionQuery: { readSession: async () => ({ events: [] }), listSessions: async () => [{ header: { id: 'sess-cold' } }] },
    },
  })
  await stores.tasks.put(task('task_sm_nd', 'review', 'sess-cold'))
  await stores.workspaces.replaceAll([{ ...defaultWorkspaceRecord({ id: 'ws-sm', name: 'SM WS', path: '/tmp/sm' }), allowed: true }])
  await apply(ctx)
  const webServer = ctx.services.get('webServer') as ReturnType<typeof createFakeWebServer>
  const first = await webServer.invoke('GET', '/commander/state')
  assert.equal(first.status, 200)
  const row = (first.body as { tasks: TaskRow[] }).tasks.find(item => item.id === 'task_sm_nd')
  assert.ok(row !== undefined)
  assert.equal(row!.sessionMembers, undefined)
})

test('Host snapshot: sessionAgents.working 由 agents.get 决定；子 agent 已释放（get 返回空）= 空闲，不再状态未知', async () => {
  const storage = createFakeStorageDomain()
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  const rows = [
    child('c-run', 'continuable'),
    child('c-done', 'continuable'),
    child('c-err', 'continuable'),
  ]
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer: createFakeWebServer(),
      sessionController: createFakeSessionController(),
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-sm', name: 'SM WS', path: '/tmp/sm', sessionIds: ['sess-sa'] }]),
      sessions: { get: (id: string) => (id === 'sess-sa' ? { id } : undefined) },
      sessionQuery: { readSession: async () => ({ events: [] }), listSessions: async () => [{ header: { id: 'sess-sa' } }] },
      subagents: { listDescendants: async () => rows },
      sessionProjections: {
        getProjections: () => ({ values: { agentTeam: { enabled: false, tasks: [] } } }),
        getProjectionsFromCache: () => ({ values: { agentTeam: { enabled: false, tasks: [] } } }),
      },
      agents: {
        get: (id: string): unknown => {
          if (id === 'c-run') return { status: 'running' }
          if (id === 'c-done') return undefined // 已结算释放：DSH live 注册表里没有该 agent
          if (id === 'c-err') throw new Error('agents.get read failed')
          return undefined
        },
      },
    },
  })
  await stores.tasks.put(task('task_sa', 'review', 'sess-sa'))
  await stores.workspaces.replaceAll([{ ...defaultWorkspaceRecord({ id: 'ws-sm', name: 'SM WS', path: '/tmp/sm' }), allowed: true }])
  await apply(ctx)
  const webServer = ctx.services.get('webServer') as ReturnType<typeof createFakeWebServer>
  const response = await webServer.invoke('GET', '/commander/state')
  assert.equal(response.status, 200)
  const row = (response.body as { tasks: TaskRow[] }).tasks.find(item => item.id === 'task_sa')
  const byId = new Map((row?.sessionAgents ?? []).map(agent => [agent.id, agent]))
  assert.equal(byId.get('c-run')?.working, true)
  assert.equal(byId.get('c-done')?.working, false, 'agents.get 返回空 → working=false（Client 显示空闲）')
  assert.equal(byId.get('c-err')?.working, undefined, '读取抛错 → working 缺省（未知）')
  assert.equal('working' in (byId.get('c-err') ?? {}), false)
  assert.equal(byId.get('c-done')?.label, undefined, 'label 缺省不伪造')
})
