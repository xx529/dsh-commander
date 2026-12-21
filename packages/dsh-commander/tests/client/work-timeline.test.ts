// 任务卡 C「进度徽章」纯逻辑：状态白名单、整数百分比、叶阶段统计、焦点与嵌套阶段。
import test from 'node:test'
import assert from 'node:assert/strict'
import type { TaskView, WorkTimelineStage, WorkTimelineView } from '../../src/client/types.ts'
import {
  flattenWorkTimelineStages,
  formatWorkTimelineUpdatedAt,
  isWorkTimelineCardStatus,
  isWorkTimelineView,
  workTimelineFocus,
  workTimelineFocusKey,
  workTimelineForCard,
  workTimelinePartPercent,
  workTimelinePercent,
  workTimelineShouldRender,
  workTimelineStats,
} from '../../src/client/work-timeline.ts'

const stage = (overrides: Partial<WorkTimelineStage> = {}): WorkTimelineStage => ({
  id: 's1', title: '阶段', status: 'pending', progress: 0, weight: 1, ...overrides,
})

function view(overrides: Partial<WorkTimelineView> = {}): WorkTimelineView {
  return {
    planTitle: '计划',
    updatedAt: 1797824872662,
    progress: 0.75,
    status: 'active',
    parts: { done: 0.75, active: 0.25, pending: 0, blocked: 0 },
    stages: [
      stage({ id: 'a', title: '完成', status: 'done', progress: 1 }),
      stage({ id: 'b', title: '完成 2', status: 'done', progress: 1 }),
      stage({ id: 'c', title: '完成 3', status: 'done', progress: 1 }),
      stage({ id: 'd', title: '撰写报告', status: 'active', note: '正在写' }),
    ],
    ...overrides,
  }
}

test('状态白名单只有 running / blocked；其余状态一律不显示', () => {
  for (const status of ['running', 'blocked']) assert.equal(isWorkTimelineCardStatus(status), true)
  for (const status of ['draft', 'proposed', 'queued', 'review', 'done', 'cancelled', 'archived', undefined]) {
    assert.equal(isWorkTimelineCardStatus(status), false, String(status))
  }
})

test('整数百分比：四舍五入；未完成封顶 99；整树 done 才 100', () => {
  assert.equal(workTimelinePercent(0), 0)
  assert.equal(workTimelinePercent(0.75), 75)
  assert.equal(workTimelinePercent(0.9999), 99)
  assert.equal(workTimelinePercent(0.996), 99)
  assert.equal(workTimelinePercent(1), 100)
  assert.equal(workTimelinePercent(Number.NaN), 0)
  assert.equal(workTimelinePartPercent(0.75), 75)
  assert.equal(workTimelinePartPercent(0.25), 25)
})

test('未开始（全 pending + 0%）省略；active 0% 保留；空阶段省略', () => {
  const pending = view({ progress: 0, status: 'pending', stages: [stage(), stage({ id: 's2' })], parts: { done: 0, active: 0, pending: 1, blocked: 0 } })
  assert.equal(workTimelineShouldRender(pending), false)
  const activeZero = view({ progress: 0, status: 'active', stages: [stage({ status: 'active', title: '刚开工' })], parts: { done: 0, active: 1, pending: 0, blocked: 0 } })
  assert.equal(workTimelineShouldRender(activeZero), true)
  assert.equal(workTimelineShouldRender(view({ stages: [] })), false)
  assert.equal(workTimelineShouldRender(null), false)
})

test('workTimelineForCard：状态白名单 + 紧凑密度省略 + 脏数据降级', () => {
  const base = { status: 'running', workTimeline: view() } as Pick<TaskView, 'status' | 'workTimeline'>
  assert.ok(workTimelineForCard(base) !== undefined)
  assert.equal(workTimelineForCard({ ...base, status: 'blocked' }) !== undefined, true)
  for (const status of ['draft', 'proposed', 'queued', 'review', 'done', 'cancelled', 'archived']) {
    assert.equal(workTimelineForCard({ ...base, status }), undefined, status)
  }
  assert.equal(workTimelineForCard(base, { compact: true }), undefined)
  assert.equal(workTimelineForCard({ status: 'running', workTimeline: undefined }), undefined)
  assert.equal(workTimelineForCard({ status: 'running', workTimeline: { ...view(), progress: 2 } as never }), undefined)
  assert.equal(isWorkTimelineView(view()), true)
  assert.equal(isWorkTimelineView({ ...view(), planTitle: 2 }), false)
  assert.equal(isWorkTimelineView({ ...view(), parts: { done: 1 } }), false)
})

test('叶阶段统计：扁平 3/4；嵌套不把父组当叶；当前焦点下钻 active 叶', () => {
  const flat = view()
  assert.deepEqual(workTimelineStats(flat), { total: 4, done: 3 })
  const nested = view({
    progress: 0.5, status: 'active',
    stages: [
      stage({
        id: 'g', title: '实现', status: 'active', progress: 0.5,
        children: [
          stage({ id: 'g1', title: '写 Host', status: 'done', progress: 1 }),
          stage({ id: 'g2', title: '写 Client', status: 'active', note: '做徽章' }),
        ],
      }),
      stage({ id: 'o', title: '发布', status: 'pending' }),
    ],
  })
  assert.deepEqual(workTimelineStats(nested), { total: 3, done: 1 })
  const focus = workTimelineFocus(nested)
  assert.equal(focus.kind, 'active')
  assert.equal(focus.title, '写 Client')
  assert.equal(focus.note, '做徽章')
  assert.equal(focus.more, 0)
  const flatFocus = workTimelineFocus(flat)
  assert.equal(flatFocus.kind, 'active')
  assert.equal(flatFocus.title, '撰写报告')
  assert.equal(workTimelineFocusKey(flatFocus), 'board.workTimeline.current')
  const blocked = workTimelineFocus(view({ status: 'blocked', stages: [stage({ status: 'blocked', title: '等审批' })] }))
  assert.equal(blocked.kind, 'blocked')
  assert.equal(workTimelineFocusKey(blocked), 'board.workTimeline.blocked')
  const done = workTimelineFocus(view({ status: 'done', progress: 1, stages: [stage({ status: 'done' })] }))
  assert.equal(done.kind, 'done')
  assert.equal(workTimelineFocusKey(done), 'board.workTimeline.next')
})

test('并行 active 焦点给出 more 计数；深度优先展开带 depth/parentId', () => {
  const nested = view({
    stages: [
      stage({ id: 'g', status: 'active', children: [
        stage({ id: 'a', status: 'active', title: 'A' }),
        stage({ id: 'b', status: 'active', title: 'B' }),
      ] }),
      stage({ id: 'c', status: 'active', title: 'C' }),
    ],
  })
  assert.equal(workTimelineFocus(nested).more, 2)
  const flat = flattenWorkTimelineStages(nested.stages)
  assert.deepEqual(flat.map(item => [item.stage.id, item.depth, item.parentId ?? null]), [
    ['g', 0, null], ['a', 1, 'g'], ['b', 1, 'g'], ['c', 0, null],
  ])
  assert.match(formatWorkTimelineUpdatedAt(1797824872662), /^\d\d-\d\d \d\d:\d\d$/u)
  assert.equal(formatWorkTimelineUpdatedAt(0), '')
})
