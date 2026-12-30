/**
 * 任务明细弹窗 timeline 映射（2026-12-06 第 2 轮定稿）：
 * 角色、风险、轮次分组/筛选必须和原型 README 的规则一致。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  TASK_LEVEL_ROUND, currentRoundSessions, currentRoundWorkspaceId, filterTimeline, groupTimeline,
  parseReportText, sortTimeline, timelineActorOf, timelineRiskOf, timelineRoundCounts, visibleTimelineGroups,
} from '../../src/client/task-timeline.ts'
import type { TaskTimelineView } from '../../src/client/types.ts'

const at = (hhmm: string): number => Date.parse(`2026-12-05T${hhmm}:00+08:00`)

function event(overrides: TaskTimelineView & { at?: number }): TaskTimelineView {
  return { at: at('10:00'), type: 'status', text: '', ...overrides }
}

test('actor icon follows role, not action', () => {
  assert.equal(timelineActorOf(event({ type: 'session_stop', actor: 'host' })), 'session')
  assert.equal(timelineActorOf(event({ type: 'created', actor: 'commander' })), 'commander')
  assert.equal(timelineActorOf(event({ type: 'continue_request', actor: 'user' })), 'user')
  assert.equal(timelineActorOf(event({ type: 'comment', actor: 'user' })), 'user')
  assert.equal(timelineActorOf(event({ type: 'comment_reply', actor: 'commander' })), 'commander')
  assert.equal(timelineActorOf(event({ type: 'dispatch', actor: 'host' })), 'host')
  // 旧记录没有 actor：只从明确前缀推断，猜不出按系统处理。
  assert.equal(timelineActorOf(event({ type: 'edit', text: '用户改板' })), 'user')
  assert.equal(timelineActorOf(event({ type: 'report', text: '整理报告：outcome=delivered' })), 'commander')
  assert.equal(timelineActorOf(event({ type: 'status', text: '状态变更' })), 'host')
})

test('risk colors only mark real danger or attention', () => {
  assert.equal(timelineRiskOf(event({ type: 'block' })), 'danger')
  assert.equal(timelineRiskOf(event({ type: 'cancel' })), 'danger')
  assert.equal(timelineRiskOf(event({ type: 'report', text: '整理报告：outcome=blocked' })), 'danger')
  assert.equal(timelineRiskOf(event({ type: 'report', text: '整理报告：outcome=partial，验收 2 条（证据不足 1）' })), 'warning')
  assert.equal(timelineRiskOf(event({ type: 'rework' })), 'warning')
  assert.equal(timelineRiskOf(event({ type: 'status', text: '状态 running → blocked' })), 'danger')
  assert.equal(timelineRiskOf(event({ type: 'report', text: '整理报告：outcome=delivered，验收 3 条（证据不足 0）' })), null)
  assert.equal(timelineRiskOf(event({ type: 'continue_request' })), null)
  assert.equal(timelineRiskOf(event({ type: 'comment' })), null)
  assert.equal(timelineRiskOf(event({ type: 'comment_reply' })), null)
})

test('report text parsing never invents missing fields', () => {
  assert.deepEqual(parseReportText('整理报告：outcome=partial，验收 2 条（证据不足 1），材料 3 项'), {
    outcome: 'partial', acceptanceCount: 2, materialCount: 3, evidenceGap: 1,
  })
  assert.deepEqual(parseReportText('没有结构化字段'), { evidenceGap: 0 })
  assert.deepEqual(parseReportText(undefined), { evidenceGap: 0 })
})

test('timeline groups by round with task-level events first', () => {
  const groups = groupTimeline([
    event({ type: 'continue', round: 2, at: at('18:40') }),
    event({ type: 'created', at: at('17:58') }),
    event({ type: 'dispatch', round: 1, at: at('18:12') }),
    event({ type: 'report', round: 1, at: at('18:31') }),
  ])
  assert.deepEqual(groups.map(group => group.key), ['task', 'r1', 'r2'])
  assert.deepEqual(groups[0]?.events.map(item => item.type), ['created'])
  assert.deepEqual(groups[1]?.events.map(item => item.type), ['dispatch', 'report'])
  assert.equal(groups[0]?.round, null)
  assert.equal(TASK_LEVEL_ROUND, 0)
})

test('timeline sort keeps missing timestamps last and stable', () => {
  const sorted = sortTimeline([
    event({ type: 'report', at: at('12:00') }),
    event({ type: 'created', at: undefined }),
    event({ type: 'dispatch', at: at('09:00') }),
  ])
  assert.deepEqual(sorted.map(item => item.type), ['dispatch', 'report', 'created'])
})

test('round filter and chip counts use only real rounds', () => {
  const events = [
    event({ type: 'created', round: undefined }),
    event({ type: 'dispatch', round: 1 }),
    event({ type: 'report', round: 1 }),
    event({ type: 'continue', round: 3 }),
  ]
  assert.deepEqual(timelineRoundCounts(events), [{ round: 1, count: 2 }, { round: 3, count: 1 }])
  assert.equal(filterTimeline(events, 'all').length, 4)
  assert.deepEqual(filterTimeline(events, 1).map(item => item.type), ['dispatch', 'report'])
  assert.deepEqual(filterTimeline(events, 2), [])
})

test('left column only shows the current round sessions and workspace', () => {
  const sessions = [
    { sessionId: 's1', round: 1, workspaceId: 'w1' },
    { sessionId: 's2', round: 3, workspaceId: 'w3' },
    { sessionId: 's3', round: 3, workspaceId: 'w3' },
  ]
  assert.deepEqual(currentRoundSessions(sessions, 3).map(row => row.sessionId), ['s2', 's3'])
  assert.deepEqual(currentRoundSessions(sessions, 2), [])
  assert.deepEqual(currentRoundSessions(undefined, 3), [])
  assert.deepEqual(currentRoundSessions(sessions, undefined), [])

  const dispatch = { round: 3, finalTarget: { workspaceId: 'target-w', mode: 'attach' as const } }
  assert.deepEqual(currentRoundWorkspaceId({ workspaceId: 'fallback' }, dispatch, sessions, 3), {
    workspaceId: 'target-w', suggested: false,
  })
  assert.deepEqual(currentRoundWorkspaceId({ workspaceId: 'fallback' }, undefined, sessions, 3), {
    workspaceId: 'w3', suggested: false,
  })
  assert.deepEqual(currentRoundWorkspaceId({ workspaceId: 'fallback' }, undefined, [], 3), {
    workspaceId: 'fallback', suggested: true,
  })
})

test('timeline window keeps task-level events and shows the latest N round groups', () => {
  const events = [
    event({ type: 'created', round: undefined }),
    ...Array.from({ length: 6 }, (_, index) => event({ type: 'report', round: index + 1 })),
  ]
  const groups = groupTimeline(events)
  const window = visibleTimelineGroups(groups, 'all', 4)
  assert.deepEqual(window.map(group => group.key), ['task', 'r3', 'r4', 'r5', 'r6'])
  const filtered = visibleTimelineGroups(groups, 2, 4)
  assert.deepEqual(filtered.map(group => group.key), ['r2'])
})
