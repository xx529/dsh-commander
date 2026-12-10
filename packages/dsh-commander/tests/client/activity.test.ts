// 运行中卡片活动视图：相对时间、耗时、状态降级与时间线截断。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ACTIVITY_STALL_MS,
  deriveActivityView,
  formatActivityAge,
  formatToolDuration,
  toolElapsedMs,
  toolErrorDetail,
  toolStatusText,
} from '../../src/client/activity.ts'
import { fallbackTranslate } from '../../src/client/locales.ts'
import type { TaskRoundActivityView, TaskRuntimeView, TaskToolActivityView } from '../../src/client/types.ts'

const t = (key: string, vars?: Record<string, string | number>): string => fallbackTranslate(key, vars)

const runtime = (overrides: Partial<TaskRuntimeView> = {}): TaskRuntimeView => ({
  round: 1, startedAt: 1_000, elapsedMs: 5_000, steps: 3,
  sessionRunning: true, sessionLive: true, turnStateKnown: true, ...overrides,
})

const tool = (overrides: Partial<TaskToolActivityView> = {}): TaskToolActivityView => ({
  callId: 'c1', name: 'read', detail: 'src/a.ts', startedAt: 1_000,
  endedAt: 1_200, durationMs: 200, status: 'done', ...overrides,
})

const activity = (overrides: Partial<TaskRoundActivityView> = {}): TaskRoundActivityView => ({
  phase: 'tool', recent: [tool()], toolCalls: 1, lastEventAt: 1_200, ...overrides,
})

test('formatActivityAge uses compact s/m/h/d units and never reports 0s', () => {
  assert.equal(formatActivityAge(0), '1s')
  assert.equal(formatActivityAge(5_400), '5s')
  assert.equal(formatActivityAge(60_000), '1m')
  assert.equal(formatActivityAge(3_600_000), '1h')
  assert.equal(formatActivityAge(86_400_000), '1d')
})

test('formatToolDuration keeps sub-second calls visible', () => {
  assert.equal(formatToolDuration(0), '0ms')
  assert.equal(formatToolDuration(12), '12ms')
  assert.equal(formatToolDuration(1_400), '1.4s')
  assert.equal(formatToolDuration(125_000), '2m 5s')
  assert.equal(formatToolDuration(undefined), '')
})

test('toolElapsedMs ticks for running calls and freezes when done', () => {
  const running = tool({ status: 'running', endedAt: undefined, durationMs: undefined })
  assert.equal(toolElapsedMs(running, 3_000), 2_000)
  assert.equal(toolElapsedMs(tool(), 9_999), 200)
  assert.equal(toolStatusText(tool(), t), '完成')
  assert.equal(toolStatusText(tool({ status: 'error', error: 'turn-ended' }), t), '已中止')
  assert.equal(toolErrorDetail(tool({ status: 'error', error: 'turn-ended' })), '')
  assert.equal(toolErrorDetail(tool({ status: 'error', error: 'BashError' })), 'BashError')
})

test('running tool drives the live headline, age and mini timeline', () => {
  const running = tool({ status: 'running', endedAt: undefined, durationMs: undefined, startedAt: 9_000 })
  const view = deriveActivityView({
    activity: activity({ recent: [running, tool({ callId: 'c0', name: 'grep', detail: 'onProgress', endedAt: 8_000, startedAt: 7_900 })], toolCalls: 2, lastEventAt: 9_000 }),
    runtime: runtime(),
    connection: 'live',
    now: 10_000,
    t,
  })
  assert.equal(view.tone, 'live')
  assert.equal(view.headline, 'read')
  assert.equal(view.detail, 'src/a.ts')
  assert.equal(view.status, '执行中')
  assert.equal(view.ageText, '1s 前')
  assert.equal(view.timeline.length, 2)
  assert.equal(view.all.length, 2)
  assert.equal(view.toolCalls, 2)
  assert.equal(view.updatedText, '更新于 1s 前')
})

test('finished tool keeps its own age and shows success; empty activity shows the dispatch wait state', () => {
  const done = deriveActivityView({ activity: activity(), runtime: runtime(), connection: 'live', now: 5_000, t })
  assert.equal(done.tone, 'success')
  assert.equal(done.status, '完成')
  assert.equal(done.ageText, '3s 前') // endedAt 1_200 → 3.8s

  const empty = deriveActivityView({
    activity: { phase: 'starting', recent: [], toolCalls: 0 },
    runtime: runtime({ sessionRunning: false, turnStateKnown: false }),
    connection: 'live',
    now: 5_000,
    t,
  })
  assert.equal(empty.tone, 'idle')
  assert.equal(empty.headline, '刚派发，等待会话响应')
  assert.equal(empty.timeline.length, 0)
  assert.equal(empty.ageText, '')
})

test('waiting phase shows its own headline without a duplicated status line', () => {
  const waiting = deriveActivityView({
    activity: activity({ phase: 'waiting', recent: [tool()], lastEventAt: 1_300, lastReplyAt: 1_300 }),
    runtime: runtime(),
    connection: 'live',
    now: 4_000,
    t,
  })
  assert.equal(waiting.tone, 'success')
  assert.equal(waiting.headline, 'read')
  assert.equal(waiting.status, '完成')

  const noTool = deriveActivityView({
    activity: { phase: 'waiting', recent: [], toolCalls: 0, lastEventAt: 1_300, lastReplyAt: 1_300 },
    runtime: runtime(),
    connection: 'live',
    now: 4_000,
    t,
  })
  assert.equal(noTool.headline, '等待回复')
  assert.equal(noTool.status, '')
  assert.equal(noTool.ageText, '2s 前')
})

test('stopped session and broken event stream downgrade before tool status', () => {
  const stopped = deriveActivityView({
    activity: activity({ recent: [tool({ status: 'error', error: 'session-stopped' })] }),
    runtime: runtime({ sessionLive: false, sessionRunning: false }),
    connection: 'live',
    now: 5_000,
    t,
  })
  assert.equal(stopped.tone, 'error')
  assert.equal(stopped.status, '会话已停止')
  assert.equal(stopped.stopped, true)

  const lost = deriveActivityView({
    activity: activity({ recent: [tool({ status: 'running' })] }),
    runtime: runtime(),
    connection: 'reconnecting',
    now: 5_000,
    t,
  })
  assert.equal(lost.tone, 'warn')
  assert.equal(lost.status, '事件流已断开')
  assert.equal(lost.connectionLost, true)

  const stalled = deriveActivityView({
    activity: activity({ phase: 'thinking', recent: [], toolCalls: 0, lastEventAt: 1_000 }),
    runtime: runtime(),
    connection: 'live',
    now: 1_000 + ACTIVITY_STALL_MS + 1,
    t,
  })
  assert.equal(stalled.tone, 'warn')
  assert.equal(stalled.status, '较久无新事件')
  assert.equal(stalled.stalled, true)
})

test('timeline shows 3 rows while the hover panel keeps 5', () => {
  const recent = Array.from({ length: 5 }, (_, index) => tool({
    callId: `c${String(index)}`, name: `tool${String(index)}`, startedAt: 1_000 + index, endedAt: 1_100 + index,
  }))
  const view = deriveActivityView({
    activity: activity({ recent, toolCalls: 9 }),
    runtime: runtime(),
    connection: 'live',
    now: 2_000,
    t,
  })
  assert.equal(view.timeline.length, 3)
  assert.equal(view.all.length, 5)
  assert.equal(view.toolCalls, 9)
})
