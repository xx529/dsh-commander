// 待验收卡每轮摘要 / 轮次锚点的纯函数测试。
import test from 'node:test'
import assert from 'node:assert/strict'
import type { AcceptanceItem, DispatchRecord, TaskRecord, TaskRoundAnchor } from '../../src/host/schema.ts'
import { buildTaskRoundsSummary } from '../../src/host/query/task-rounds.ts'
import { mergeRoundAnchor, roundAnchorFromEvent } from '../../src/host/tasks/round-anchors.ts'

const item = (id: string, state: AcceptanceItem['state']): AcceptanceItem => ({
  id, text: `验收 ${id}`, source: 'commander', state,
})

function baseTask(overrides: Partial<TaskRecord> = {}): TaskRecord {
  return {
    v: 1,
    id: 'task_rounds',
    title: '轮次样例任务',
    goal: '',
    status: 'review',
    workspaceId: 'ws-a',
    priority: 'normal',
    commandId: '',
    assignments: ['sess-1', 'sess-3'],
    primarySessionId: 'sess-3',
    acceptance: [item('cur-1', 'evidence_present')],
    round: 4,
    acceptanceHistory: [
      { round: 1, at: 1300, items: [item('h1', 'evidence_present')], reportSummary: { text: '第一轮报告', at: 1300, conclusionTags: [{ text: '旧词一', tone: 'positive' }] } },
      { round: 2, at: 2300, items: [item('h2', 'insufficient'), item('h3', 'evidence_present')], reportSummary: { text: '第二轮报告', at: 2300, conclusionTags: [{ text: '旧词二', tone: 'warn' }] } },
      { round: 3, at: 3300, items: [] },
    ],
    reportSummary: { text: '第四轮报告', at: 4400, conclusionTags: [{ text: '当前词', tone: 'positive' }] },
    timeline: [
      { at: 1100, type: 'dispatch', text: '第 1 轮派发', round: 1 },
      { at: 2100, type: 'dispatch', text: '第 2 轮派发', round: 2 },
      { at: 3100, type: 'continue', text: '第 3 轮派发', round: 3 },
      { at: 4100, type: 'continue', text: '第 4 轮派发', round: 4 },
    ],
    roundAnchors: [
      { kind: 'report', round: 1, commanderSessionId: 'sess-c', messageId: 'm1', turnId: 10, seq: 20, at: 1350 },
      { kind: 'continue', round: 2, commanderSessionId: 'sess-c', messageId: 'm2', at: 2000 },
      { kind: 'report', round: 2, commanderSessionId: 'sess-c', messageId: 'm3', at: 2400 },
      { kind: 'continue', round: 3, commanderSessionId: 'sess-c', messageId: 'm4', at: 3000 },
    ],
    statusEnteredAt: 4400,
    version: 1,
    createdAt: 1000,
    updatedAt: 4400,
    lastActivityAt: 4400,
    ...overrides,
  }
}

function dispatch(round: number, createdAt: number, sessionId: string, mode: 'new' | 'attach', sessionTitle?: string): DispatchRecord {
  return {
    v: 1,
    id: `dec-${String(round)}`,
    taskId: 'task_rounds',
    createdAt,
    prefilter: { workspaceIds: [], sessionIds: [], scores: {}, truncated: false },
    candidates: [],
    modelSuggestion: '',
    jev: { provider: '', endpoint: '', model: '', requestId: `req-${String(round)}`, latencyMs: 0, ok: true },
    outcome: 'confirmed',
    finalTarget: { workspaceId: 'ws-a', mode, sessionId },
    round,
    kind: round === 1 ? 'initial' : 'continue',
    ...(sessionTitle === undefined ? {} : { sessionTitle }),
  }
}

test('每轮摘要：历史轮关键词/session/时间/verdict 计数来自归档，当前轮来自 task', () => {
  const task = baseTask()
  const dispatches = [
    dispatch(1, 1100, 'sess-1', 'new', '第一轮会话'),
    dispatch(2, 2100, 'sess-1', 'attach'),
    dispatch(3, 3100, 'sess-3', 'new', '第三轮会话'),
    dispatch(4, 4100, 'sess-3', 'attach'),
  ]
  const titles = new Map([['sess-1', '共享会话'], ['sess-3', '第三轮会话']])
  const rounds = buildTaskRoundsSummary(task, dispatches, titles)
  assert.ok(rounds !== undefined)
  assert.equal(rounds.length, 4)
  assert.deepEqual(rounds.map(row => row.round), [1, 2, 3, 4])
  assert.equal(rounds[3]?.isCurrent, true)
  // 第 1 轮：dispatch.finalTarget.sessionId + dispatch.sessionTitle
  assert.equal(rounds[0]?.sessionId, 'sess-1')
  assert.equal(rounds[0]?.sessionTitle, '第一轮会话')
  assert.equal(rounds[0]?.sessionMode, 'new')
  assert.deepEqual(rounds[0]?.conclusionTags, [{ text: '旧词一', tone: 'positive' }])
  assert.equal(rounds[0]?.startedAt, 1100)
  assert.equal(rounds[0]?.endedAt, 1300)
  assert.equal(rounds[0]?.acceptanceTotal, 1)
  assert.equal(rounds[0]?.acceptanceEvidence, 1)
  assert.equal(rounds[0]?.hasReport, true)
  assert.equal(rounds[0]?.anchor?.messageId, 'm1')
  assert.equal(rounds[0]?.fallbackAnchor, undefined)
  // 第 2 轮：同一会话 attach，标题从 sessionTitles 兜底；无 report 时取同轮 continue 锚点。
  assert.equal(rounds[1]?.sessionId, 'sess-1')
  assert.equal(rounds[1]?.sessionTitle, '共享会话')
  assert.equal(rounds[1]?.sessionMode, 'attach')
  assert.deepEqual(rounds[1]?.conclusionTags, [{ text: '旧词二', tone: 'warn' }])
  assert.equal(rounds[1]?.acceptanceTotal, 2)
  assert.equal(rounds[1]?.acceptanceEvidence, 1)
  assert.equal(rounds[1]?.endedAt, 2300)
  assert.equal(rounds[1]?.anchor?.messageId, 'm3')
  assert.equal(rounds[1]?.fallbackAnchor?.messageId, 'm2')
  // 第 3 轮：无报告/无关键词 → 不下发占位关键词；只有同轮续派锚点。
  assert.equal(rounds[2]?.sessionId, 'sess-3')
  assert.equal(rounds[2]?.conclusionTags, undefined)
  assert.equal(rounds[2]?.hasReport, false)
  assert.equal(rounds[2]?.acceptanceTotal, 0)
  assert.equal(rounds[2]?.anchor, undefined)
  assert.equal(rounds[2]?.fallbackAnchor?.messageId, 'm4')
  // 当前轮：关键词/时间取 task；endedAt 来自 deriveStatusEnteredAt。
  assert.equal(rounds[3]?.sessionId, 'sess-3')
  assert.deepEqual(rounds[3]?.conclusionTags, [{ text: '当前词', tone: 'positive' }])
  assert.equal(rounds[3]?.startedAt, 4100)
  assert.equal(rounds[3]?.endedAt, 4400)
  assert.equal(rounds[3]?.hasReport, true)
  assert.equal(rounds[3]?.reportPending, undefined)
})

test('旧记录降级：无 history / 无 dispatch / 无锚点也产出轮次，不报错、不伪造关键词', () => {
  const task = baseTask({
    id: 'task_legacy',
    round: 1,
    acceptanceHistory: undefined,
    reportSummary: undefined,
    timeline: [{ at: 500, type: 'created', text: '创建' }],
    roundAnchors: undefined,
    statusEnteredAt: 900,
    acceptance: [],
  })
  const rounds = buildTaskRoundsSummary(task, [])
  assert.ok(rounds !== undefined)
  assert.equal(rounds.length, 1)
  assert.equal(rounds[0]?.isCurrent, true)
  assert.equal(rounds[0]?.conclusionTags, undefined)
  assert.equal(rounds[0]?.hasReport, false)
  assert.equal(rounds[0]?.acceptanceTotal, 0)
  assert.equal(rounds[0]?.anchor, undefined)
  assert.equal(rounds[0]?.fallbackAnchor, undefined)
})

test('待报当前轮：reportPending=true / hasReport=false；非 review 不投影', () => {
  const pending = baseTask({
    reportSummary: undefined,
    reportPending: { since: 4500, sessionId: 'sess-3' },
    statusEnteredAt: 4500,
  })
  const rounds = buildTaskRoundsSummary(pending, [])
  assert.equal(rounds?.[3]?.reportPending, true)
  assert.equal(rounds?.[3]?.hasReport, false)
  assert.equal(rounds?.[3]?.conclusionTags, undefined)
  assert.equal(buildTaskRoundsSummary(baseTask({ status: 'running' }), []), undefined)
  assert.equal(buildTaskRoundsSummary(baseTask({ status: 'done' }), []), undefined)
})

test('mergeRoundAnchor：同 round+kind 替换为最新、按轮排序、上限 30 条', () => {
  const first: TaskRoundAnchor = { kind: 'report', round: 2, commanderSessionId: 'c', messageId: 'old', at: 10 }
  const second: TaskRoundAnchor = { kind: 'report', round: 2, commanderSessionId: 'c', messageId: 'new', at: 20 }
  let anchors = mergeRoundAnchor(undefined, first)
  anchors = mergeRoundAnchor(anchors, second)
  assert.equal(anchors.length, 1)
  assert.equal(anchors[0]?.messageId, 'new')
  let many: TaskRoundAnchor[] = []
  for (let round = 1; round <= 40; round += 1) {
    many = mergeRoundAnchor(many, { kind: 'report', round, commanderSessionId: 'c', messageId: `m${String(round)}`, at: round })
  }
  assert.equal(many.length, 30)
  assert.equal(many[0]?.round, 11)
  assert.equal(many[29]?.round, 40)
})

test('roundAnchorFromEvent：只认带 anchorKind/taskId/round 的 user/message，提取 messageId/turn/seq', () => {
  const event = {
    type: 'user/message',
    seq: 77,
    time: 5000,
    data: {
      id: 'msg-1',
      turn: 3,
      source: {
        kind: 'commander-session-reply',
        taskId: 'task_rounds',
        round: 2,
        anchorKind: 'report',
        requestId: 'inject-task-1-3-77',
      },
    },
  }
  const extracted = roundAnchorFromEvent('sess-c', event)
  assert.equal(extracted?.taskId, 'task_rounds')
  assert.deepEqual(extracted?.anchor, {
    kind: 'report',
    round: 2,
    commanderSessionId: 'sess-c',
    messageId: 'msg-1',
    turnId: 3,
    seq: 77,
    requestId: 'inject-task-1-3-77',
    at: 5000,
  })
  // 非 user/message、缺 metadata、缺 messageId+turn 都忽略。
  assert.equal(roundAnchorFromEvent('sess-c', { ...event, type: 'assistant/message' }), undefined)
  assert.equal(roundAnchorFromEvent('sess-c', { ...event, data: { id: 'm', source: { kind: 'commander-session-reply' } } }), undefined)
  assert.equal(roundAnchorFromEvent('sess-c', { ...event, data: { source: { ...event.data.source } } }), undefined)
  // continue 锚点也识别（round 为目标轮）。
  const cont = roundAnchorFromEvent('sess-c', {
    type: 'user/message', seq: 9, time: 4000,
    data: { id: 'msg-c', source: { kind: 'commander-task-continue', taskId: 'task_rounds', round: 5, anchorKind: 'continue' } },
  })
  assert.equal(cont?.anchor.kind, 'continue')
  assert.equal(cont?.anchor.round, 5)
})
