// Host 接线：snapshot 只给 running/blocked 带 workTimeline；timeline 投影变化推 task.updated；
// 状态离开白名单后整行不再带 workTimeline（Client 整行覆盖，徽章不残留）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { defaultWorkspaceRecord, type SessionLinkRecord, type TaskRecord } from '../../src/host/schema.ts'
import { createFakeCtx, createFakeSessionController, createFakeStorageDomain, createFakeWebServer, createFakeWorkspaceRegistry } from '../fakes/fakes.ts'

interface TaskRow {
  id: string
  status: string
  workTimeline?: {
    planTitle: string
    updatedAt: number
    progress: number
    status: string
    parts: { done: number; active: number; pending: number; blocked: number }
    stages: Array<{ id: string; title: string; status: string; note?: string; children?: unknown[] }>
  }
}

function rawView(progressDone: number, status: 'active' | 'done' | 'pending') {
  const done = status === 'done'
  return {
    trees: [{
      id: 'tree-tl', title: '真实工作会话计划', createdAt: 100, lastTaskUpdate: 500,
      tasks: [
        { id: 'a', parent: null, title: '基线', status: done ? 'done' : 'done', done: [1, 1], timeShare: 1, note: '', updatedAt: 100 },
        { id: 'b', parent: null, title: '当前工作', status: status === 'pending' ? 'pending' : done ? 'done' : 'active', done: done ? [1, 1] : [progressDone, 1], timeShare: 1, note: '正在做 B', updatedAt: 500 },
      ],
    }],
    activeTreeId: 'tree-tl', error: null,
  }
}

function task(id: string, status: TaskRecord['status'], primarySessionId: string | null = 'sess-tl'): TaskRecord {
  const sid = primarySessionId === null ? undefined : primarySessionId
  return {
    v: 1, id, title: `任务 ${id}`, goal: '目标', status, workspaceId: 'ws-tl', priority: 'normal',
    commandId: '', assignments: sid === undefined ? [] : [sid], ...(sid === undefined ? {} : { primarySessionId: sid }),
    acceptance: [], round: 1, timeline: [], version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1,
    ...(status === 'blocked' ? { block: { reason: '等待人工处理', code: 'manual', since: 1 } } : {}),
  }
}

test('Host snapshot / SSE: running + blocked only, timeline projection read from primarySessionId, status change drops field', async () => {
  const storage = createFakeStorageDomain()
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  const session = { id: 'sess-tl' }
  let currentView = rawView(0.5, 'active')
  let projectionReads = 0
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer: createFakeWebServer(),
      sessionController: createFakeSessionController(),
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-tl', name: 'Timeline WS', path: '/tmp/tl', sessionIds: ['sess-tl'] }]),
      sessions: { get: (id: string) => (id === 'sess-tl' ? session : undefined) },
      sessionQuery: { readSession: async () => ({ events: [] }) },
      sessionProjections: {
        getProjections: (subject: unknown, keys?: readonly string[]) => {
          assert.equal(subject, session)
          assert.deepEqual(keys, ['timeline'])
          projectionReads += 1
          return { asOfSeq: 12, values: { timeline: currentView }, meta: { timeline: { error: false } } }
        },
      },
    },
  })
  const statuses: Array<[string, TaskRecord['status'], boolean]> = [
    ['r', 'running', true], ['b', 'blocked', true], ['q', 'queued', false], ['v', 'review', false],
    ['d', 'done', false], ['f', 'draft', false], ['p', 'proposed', false],
  ]
  for (const [suffix, status] of statuses) await stores.tasks.put(task(`task_tl_${suffix}`, status))
  await stores.tasks.put(task('task_tl_nosession', 'running', null))
  await stores.sessions.upsert({
    v: 1, sessionId: 'sess-tl', workspaceId: 'ws-tl', taskId: 'task_tl_r', role: 'work', mode: 'new',
    createdAt: 1, round: 1, status: 'running',
  } satisfies SessionLinkRecord)
  await stores.workspaces.replaceAll([{ ...defaultWorkspaceRecord({ id: 'ws-tl', name: 'Timeline WS', path: '/tmp/tl' }), allowed: true }])
  await apply(ctx)
  const webServer = ctx.services.get('webServer') as ReturnType<typeof createFakeWebServer>

  const first = await webServer.invoke('GET', '/commander/state')
  assert.equal(first.status, 200)
  const rows = (first.body as { tasks: TaskRow[] }).tasks
  for (const [suffix, status, expect] of statuses) {
    const row = rows.find(item => item.id === `task_tl_${suffix}`)
    assert.ok(row !== undefined, `missing task ${suffix}`)
    assert.equal(row!.status, status)
    assert.equal(row!.workTimeline !== undefined, expect, `workTimeline presence for ${status}`)
    if (expect) {
      assert.equal(row!.workTimeline!.planTitle, '真实工作会话计划')
      assert.equal(row!.workTimeline!.updatedAt, 500)
      assert.ok(Math.abs(row!.workTimeline!.progress - 0.75) < 1e-9)
      assert.deepEqual(row!.workTimeline!.stages.map(stage => stage.status), ['done', 'active'])
      assert.equal(row!.workTimeline!.stages[1]!.note, '正在做 B')
    }
  }
  const noSession = rows.find(item => item.id === 'task_tl_nosession')
  assert.equal(noSession?.workTimeline, undefined)
  assert.ok(projectionReads > 0)

  // 打开 SSE，改 timeline 投影并触发 plugin:timeline/tree：running 卡收到新进度。
  const stream = await webServer.invoke('GET', '/commander/state', undefined, { accept: 'text/event-stream' })
  currentView = rawView(1, 'done')
  ctx.emit('session/event', session, { seq: 13, type: 'plugin:timeline/tree', data: {} })
  await new Promise(resolve => setTimeout(resolve, 50))
  const frames = stream.events.join('').split('\n\n').filter(Boolean)
  const parse = (block: string): { event?: string; data?: unknown } => {
    const event = /^event: (.+)$/mu.exec(block)?.[1]
    const raw = /^data: (.+)$/mu.exec(block)?.[1]
    let data: unknown
    try { data = raw === undefined ? undefined : JSON.parse(raw) } catch { data = undefined }
    return { ...(event !== undefined ? { event } : {}), ...(data !== undefined ? { data } : {}) }
  }
  const timelineUpdated = frames.map(parse).filter(frame => frame.event === 'task.updated').map(frame => frame.data as { task: TaskRow }).find(data => data.task.id === 'task_tl_r')
  assert.ok(timelineUpdated !== undefined, 'expected task.updated for running task after timeline projection change')
  assert.equal(timelineUpdated!.task.workTimeline?.progress, 1)

  // 把 running 任务改成 review，再触发一次 session/title（会让该会话任务整行重推）：新行必须不带 workTimeline。
  const before = stores.tasks.get('task_tl_r')!
  await stores.tasks.put({ ...before, status: 'review', version: before.version + 1, updatedAt: before.updatedAt + 1 })
  ctx.emit('session/event', session, { seq: 14, type: 'session/title', data: { title: '新标题' } })
  await new Promise(resolve => setTimeout(resolve, 50))
  const afterFrames = stream.events.join('').split('\n\n').filter(Boolean)
  const reviewRows = afterFrames.map(parse).filter(frame => frame.event === 'task.updated').map(frame => frame.data as { task: TaskRow }).filter(data => data.task.id === 'task_tl_r')
  const last = reviewRows.at(-1)
  assert.equal(last?.task.status, 'review')
  assert.equal('workTimeline' in (last?.task ?? {}), false, 'review row must omit workTimeline')
})

test('Host reader never reads for queued/review/done or missing primarySessionId; no projection service degrades', async () => {
  const session = { id: 'sess-tl' }
  let reads = 0
  const ctx = createFakeCtx({ services: {
    sessions: { get: (id: string) => id === 'sess-tl' ? session : undefined },
    sessionProjections: { getProjections: () => { reads += 1; return { values: { timeline: rawView(0.5, 'active') } } } },
  } })
  // 直接 import 延迟加载，避免顶层 import 与其它测试混淆。
  const { createWorkTimelineReader } = await import('../../src/host/work-timeline.ts')
  const reader = createWorkTimelineReader({ ctx: ctx as never })
  for (const status of ['draft', 'proposed', 'queued', 'review', 'done', 'cancelled', 'archived'] as const) {
    assert.equal(await reader.read(task(`x_${status}`, status)), undefined)
  }
  assert.equal(await reader.read(task('x_nosess', 'running', null)), undefined)
  assert.equal(reads, 0)
  assert.ok(await reader.read(task('x_running', 'running')) !== undefined)
  assert.ok(reads > 0)
})
