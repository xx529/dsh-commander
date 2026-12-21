// 工作会话 Timeline 只读派生：与 dsh-timeline measureAll 同口径（权重 / 组 / 状态聚合 / 分段）。
import test from 'node:test'
import assert from 'node:assert/strict'
import type { TaskRecord } from '../../src/host/schema.ts'
import {
  WORK_TIMELINE_STATUSES, showsWorkTimeline, measureWorkTimeline, workTimelineFromView,
  workTimelineShouldRender, createWorkTimelineReader, readWorkTimelineOfSession,
} from '../../src/host/work-timeline.ts'
import { buildTaskView } from '../../src/host/api/state.ts'
import { createFakeCtx } from '../fakes/fakes.ts'

interface TaskInput {
  id: string
  parent?: string | null
  title?: string
  status?: string
  done?: [number, number]
  timeShare?: number
  note?: string
  updatedAt?: number
}
const rawTask = (input: TaskInput) => ({
  id: input.id, parent: input.parent ?? null, title: input.title ?? input.id,
  status: input.status ?? 'pending', done: input.done ?? [0, 1],
  timeShare: input.timeShare ?? 1, note: input.note ?? '', updatedAt: input.updatedAt ?? 1,
})
const flatTree = (tasks: TaskInput[]) => ({ trees: [{ id: 'tree-1', title: '计划', tasks: tasks.map(rawTask) }], activeTreeId: 'tree-1', error: null })

function record(overrides: Partial<TaskRecord> = {}): TaskRecord {
  return {
    v: 1, id: 'task_tl', title: '任务', goal: '目标', status: 'running', workspaceId: 'ws', priority: 'normal',
    commandId: '', assignments: [], acceptance: [], timeline: [], version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1,
    primarySessionId: 'sess-work', ...overrides,
  }
}

test('flat 4 stages / equal weights: 75%, 3 done, active 25%', () => {
  const view = measureWorkTimeline(flatTree([
    { id: 'a', status: 'done', done: [1, 1] },
    { id: 'b', status: 'done', done: [1, 1] },
    { id: 'c', status: 'done', done: [1, 1] },
    { id: 'd', status: 'active', title: '撰写报告', note: '正在写' },
  ]).trees[0]!.tasks)
  assert.ok(view !== undefined)
  assert.equal(view.status, 'active')
  assert.ok(Math.abs(view.progress - 0.75) < 1e-9)
  assert.deepEqual(view.stages.map(s => s.status), ['done', 'done', 'done', 'active'])
  assert.equal(view.stages[3]!.note, '正在写')
  assert.ok(Math.abs(view.parts.done - 0.75) < 1e-9)
  assert.ok(Math.abs(view.parts.active - 0.25) < 1e-9)
  assert.equal(view.parts.pending, 0)
  assert.equal(view.parts.blocked, 0)
  assert.ok(workTimelineShouldRender(view))
})

test('weighted siblings (3:1) and weighted group children follow measureAll', () => {
  const weighted = measureWorkTimeline(flatTree([
    { id: 'big', status: 'done', done: [1, 1], timeShare: 3 },
    { id: 'small', status: 'pending', timeShare: 1 },
  ]).trees[0]!.tasks)
  assert.ok(weighted !== undefined)
  assert.ok(Math.abs(weighted.progress - 0.75) < 1e-9)
  assert.ok(Math.abs(weighted.parts.pending - 0.25) < 1e-9)

  const nested = measureWorkTimeline(flatTree([
    { id: 'g', status: 'pending', timeShare: 2, title: '实现' },
    { id: 'g-a', parent: 'g', status: 'done', done: [1, 1] },
    { id: 'g-b', parent: 'g', status: 'active' },
    { id: 'other', status: 'pending', timeShare: 1, title: '发布' },
  ]).trees[0]!.tasks)
  assert.ok(nested !== undefined)
  // group g: progress 0.5, status active; root weights g=2, other=1 → (1*0.5 + 0.5*0) / 1.5 = 1/3
  assert.equal(nested.status, 'active')
  assert.ok(Math.abs(nested.progress - 1 / 3) < 1e-9)
  assert.deepEqual(nested.stages.map(s => [s.id, s.status, s.progress]), [['g', 'active', 0.5], ['other', 'pending', 0]])
  assert.ok(Math.abs(nested.parts.done - 1 / 3) < 1e-9)
  assert.ok(Math.abs(nested.parts.active - 1 / 3) < 1e-9)
  assert.ok(Math.abs(nested.parts.pending - 1 / 3) < 1e-9)
})

test('retired tasks are ignored; done caps at 100; unfinished caps at 0.9999', () => {
  const view = measureWorkTimeline(flatTree([
    { id: 'done', status: 'done', done: [1, 1], timeShare: 1 },
    { id: 'retired', status: 'retired', done: [0, 1], timeShare: 99 },
  ]).trees[0]!.tasks)
  assert.ok(view !== undefined)
  assert.equal(view.status, 'done')
  assert.equal(view.progress, 1)
  assert.equal(view.parts.done, 1)
  assert.deepEqual(view.stages.map(s => s.id), ['done'])
  // active 但未完成：不显示 100
  const active = measureWorkTimeline(flatTree([{ id: 'a', status: 'active', done: [999, 1000] }]).trees[0]!.tasks)
  assert.ok(active !== undefined)
  assert.ok(active.progress <= 0.9999)
  assert.equal(active.status, 'active')
  assert.equal(measureWorkTimeline([{ id: 'x', status: 'retired' }]), undefined)
})

test('blocked / paused states and their part mapping', () => {
  const view = measureWorkTimeline(flatTree([
    { id: 'a', status: 'blocked', done: [1, 2] },
    { id: 'b', status: 'paused' },
  ]).trees[0]!.tasks)
  assert.ok(view !== undefined)
  assert.equal(view.status, 'blocked')
  assert.ok(Math.abs(view.parts.done - 0.25) < 1e-9)
  assert.ok(Math.abs(view.parts.blocked - 0.25) < 1e-9)
  assert.ok(Math.abs(view.parts.pending - 0.5) < 1e-9)
  assert.equal(view.stages[0]!.status, 'blocked')
  assert.equal(view.stages[1]!.status, 'paused')
})

test('active tree selection: error / missing activeTreeId / invalid shape all degrade', () => {
  const ok = workTimelineFromView(flatTree([{ id: 'a', status: 'active' }]))
  assert.ok(ok !== undefined)
  assert.equal(workTimelineFromView({ ...flatTree([{ id: 'a' }]), activeTreeId: 'missing' }), undefined)
  assert.equal(workTimelineFromView({ ...flatTree([{ id: 'a' }]), activeTreeId: null }), undefined)
  assert.equal(workTimelineFromView({ ...flatTree([{ id: 'a' }]), error: 'broken' }), undefined)
  assert.equal(workTimelineFromView({ trees: [], activeTreeId: 'tree-1' }), undefined)
  assert.equal(workTimelineFromView(null), undefined)
  assert.equal(measureWorkTimeline([{ id: 'bad', status: 'nope' }]), undefined)
  assert.equal(measureWorkTimeline([{ id: 'bad', status: 'pending', timeShare: 0 }]), undefined)
})

test('unstarted (all pending 0%) is omitted by renderer; active 0% is shown', () => {
  const pending = workTimelineFromView(flatTree([{ id: 'a' }, { id: 'b' }]))
  assert.ok(pending !== undefined)
  assert.equal(pending.status, 'pending')
  assert.equal(pending.progress, 0)
  assert.equal(workTimelineShouldRender(pending), false)

  const activeZero = workTimelineFromView(flatTree([{ id: 'a', status: 'active' }, { id: 'b' }]))
  assert.ok(activeZero !== undefined)
  assert.equal(activeZero.status, 'active')
  assert.equal(activeZero.progress, 0)
  assert.equal(workTimelineShouldRender(activeZero), true)
})

test('status whitelist is exactly running + blocked', () => {
  assert.deepEqual([...WORK_TIMELINE_STATUSES], ['running', 'blocked'])
  for (const status of ['running', 'blocked']) assert.equal(showsWorkTimeline(status), true)
  for (const status of ['draft', 'proposed', 'queued', 'review', 'done', 'cancelled', 'archived', 'unknown']) {
    assert.equal(showsWorkTimeline(status), false, status)
  }
})

test('buildTaskView only carries workTimeline on whitelisted status and renderable data', () => {
  const view = measureWorkTimeline(flatTree([{ id: 'a', status: 'active', title: '写报告' }]).trees[0]!.tasks)!
  assert.ok(view !== undefined)
  assert.ok(buildTaskView(record({ status: 'running' }), { workTimeline: view }).workTimeline !== undefined)
  assert.ok(buildTaskView(record({ status: 'blocked' }), { workTimeline: view }).workTimeline !== undefined)
  for (const status of ['draft', 'proposed', 'queued', 'review', 'done', 'cancelled', 'archived'] as const) {
    assert.equal('workTimeline' in buildTaskView(record({ status }), { workTimeline: view }), false, status)
  }
  const unstarted = measureWorkTimeline(flatTree([{ id: 'p' }]).trees[0]!.tasks)!
  assert.equal('workTimeline' in buildTaskView(record({ status: 'running' }), { workTimeline: unstarted }), false)
})

test('projection reader: uses sessionProjections.getProjections(liveSession, [timeline]); missing plugin/error degrades', async () => {
  const view = flatTree([{ id: 'a', status: 'active', title: '当前阶段' }])
  let received: unknown[] | undefined
  const session = { id: 'sess-work' }
  const ctx = createFakeCtx({ services: {
    sessions: { get: (id: string) => id === 'sess-work' ? session : undefined },
    sessionProjections: { getProjections: (subject: unknown, keys: unknown) => {
      received = keys as unknown[]
      assert.equal(subject, session)
      return { asOfSeq: 7, values: { timeline: view }, meta: { timeline: { error: false } } }
    } },
  } })
  const reader = createWorkTimelineReader({ ctx: ctx as never })
  const got = await reader.read(record({ status: 'running' }))
  assert.ok(got !== undefined)
  assert.equal(got!.progress, 0)
  assert.equal(got!.stages[0]!.title, '当前阶段')
  assert.deepEqual(received, ['timeline'])
  assert.ok(reader.readSync(record({ status: 'blocked' })) !== undefined)

  // 非白名单 / 无 primarySessionId：不读投影
  let calls = 0
  const counting = createFakeCtx({ services: {
    sessions: { get: () => { calls += 1; return session } },
    sessionProjections: { getProjections: () => { calls += 1; return { values: {} } } },
  } })
  const reader2 = createWorkTimelineReader({ ctx: counting as never })
  for (const status of ['draft', 'proposed', 'queued', 'review', 'done'] as const) await reader2.read(record({ status }))
  await reader2.read(record({ status: 'running', primarySessionId: undefined }))
  assert.equal(calls, 0)

  // 插件未注册（values 无 timeline）/ error / 服务缺失
  const missingPlugin = createFakeCtx({ services: {
    sessions: { get: () => session },
    sessionProjections: { getProjections: () => ({ asOfSeq: 1, values: {}, meta: {} }) },
  } })
  assert.equal(await createWorkTimelineReader({ ctx: missingPlugin as never }).read(record()), undefined)
  const errored = createFakeCtx({ services: {
    sessions: { get: () => session },
    sessionProjections: { getProjections: () => ({ values: { timeline: view }, error: new Error('bad') }) },
  } })
  assert.equal(readWorkTimelineOfSession(errored, session as never), undefined)
  const noService = createFakeCtx({ services: { sessions: { get: () => session } } })
  assert.equal(await createWorkTimelineReader({ ctx: noService as never }).read(record()), undefined)
})

test('projection reader: 非 live 的 blocked 任务回退 getProjectionsFromCache(header, [timeline])；无缓存/无插件仍省略', async () => {
  const view = flatTree([{ id: 'a', status: 'active', title: '恢复后仍在做' }])
  const header = { id: 'sess-work', createdAt: 1, cwd: '/tmp', version: 4, isSeeded: false }
  let gotHeader: unknown
  const ctx = createFakeCtx({ services: {
    sessions: { get: () => undefined },
    sessionQuery: { listSessions: async () => [{ header, live: false, persisted: true }] },
    sessionProjections: {
      getProjections: () => { throw new Error('no live session should not call getProjections') },
      getProjectionsFromCache: (candidate: unknown, keys: unknown) => {
        gotHeader = candidate
        assert.deepEqual(keys, ['timeline'])
        return { asOfSeq: 3, values: { timeline: view } }
      },
    },
  } })
  const reader = createWorkTimelineReader({ ctx: ctx as never })
  const got = await reader.read(record({ status: 'blocked' }))
  assert.ok(got !== undefined)
  assert.equal(got!.stages[0]!.title, '恢复后仍在做')
  assert.equal(gotHeader, header)
  // 同步路径只读 live；不阻塞在 listSessions 上
  assert.equal(reader.readSync(record({ status: 'blocked' })), undefined)
  // 非白名单不会读缓存
  const noRead = createFakeCtx({ services: {
    sessions: { get: () => undefined },
    sessionQuery: { listSessions: async () => [{ header }] },
    sessionProjections: { getProjectionsFromCache: () => { throw new Error('must not read for review') } },
  } })
  assert.equal(await createWorkTimelineReader({ ctx: noRead as never }).read(record({ status: 'review' })), undefined)
  // 缓存行不存在 / 插件未注册 → undefined
  const emptyCache = createFakeCtx({ services: {
    sessions: { get: () => undefined },
    sessionQuery: { listSessions: async () => [{ header }] },
    sessionProjections: { getProjectionsFromCache: () => undefined },
  } })
  assert.equal(await createWorkTimelineReader({ ctx: emptyCache as never }).read(record({ status: 'blocked' })), undefined)
})
