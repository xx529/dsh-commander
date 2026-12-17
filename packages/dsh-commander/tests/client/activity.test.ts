// 运行中卡片活动视图：折叠摘要、完成态时间冻结、进行态递增、缺失 endTime 兜底与 reduced-motion。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ACTIVITY_EXPANDED_LIMIT,
  activityMotionOf,
  deriveActivityView,
  finishedDurationOf,
  formatActivityAge,
  formatToolDuration,
  toolErrorDetail,
  toolStatusText,
  toolTimeOf,
} from '../../src/client/activity.ts'
import { DICTIONARIES, fallbackTranslate } from '../../src/client/locales.ts'
import { STYLES } from '../../src/client/styles.ts'
import type { TaskRoundActivityView, TaskRuntimeView, TaskToolActivityView } from '../../src/client/types.ts'

const t = (key: string, vars?: Record<string, string | number>): string => fallbackTranslate(key, vars)

const runtime = (overrides: Partial<TaskRuntimeView> = {}): TaskRuntimeView => ({
  round: 1, startedAt: 1_000, elapsedMs: 5_000, steps: 3,
  sessionRunning: true, sessionLive: true, turnStateKnown: true, ...overrides,
})

const tool = (overrides: Partial<TaskToolActivityView> = {}): TaskToolActivityView => ({
  callId: 'c1', name: 'read', detail: 'src/a.ts', startedAt: 1_000,
  endedAt: 4_900, durationMs: 3_900, status: 'done', ...overrides,
})

const activity = (overrides: Partial<TaskRoundActivityView> = {}): TaskRoundActivityView => ({
  phase: 'tool', recent: [tool()], toolCalls: 1, lastEventAt: 4_900, ...overrides,
})

test('formatToolDuration keeps sub-second and long calls readable', () => {
  assert.equal(formatToolDuration(0), '0ms')
  assert.equal(formatToolDuration(12), '12ms')
  assert.equal(formatToolDuration(1_400), '1.4s')
  assert.equal(formatToolDuration(3_900), '3.9s')
  assert.equal(formatToolDuration(125_000), '2m 5s')
  assert.equal(formatToolDuration(undefined), '')
  assert.equal(formatActivityAge(60_000), '1m')
})

test('finishedDurationOf prefers durationMs, falls back to endedAt-startedAt, and returns undefined when both missing', () => {
  assert.equal(finishedDurationOf(tool()), 3_900)
  assert.equal(finishedDurationOf(tool({ durationMs: undefined })), 3_900)
  assert.equal(finishedDurationOf(tool({ durationMs: undefined, endedAt: 1_400 })), 400)
  assert.equal(finishedDurationOf(tool({ durationMs: undefined, endedAt: undefined })), undefined)
  assert.equal(finishedDurationOf(tool({ durationMs: undefined, endedAt: 900 })), undefined)
})

test('toolTimeOf: running ticks, finished is frozen at its duration, missing end shows no time', () => {
  const running = tool({ status: 'running', startedAt: 1_000, endedAt: undefined, durationMs: undefined })
  const first = toolTimeOf(running, 3_500)
  assert.deepEqual(first, { text: '2.5s', live: true, unknown: false })
  const later = toolTimeOf(running, 9_000)
  assert.equal(later.text, '8.0s')
  assert.equal(later.live, true)

  const done = toolTimeOf(tool(), 20_000)
  assert.deepEqual(done, { text: '3.9s', live: false, unknown: false })
  // 同一已完成工具在更晚的 now 上仍是 3.9s（不再递增）。
  assert.equal(toolTimeOf(tool(), 200_000).text, '3.9s')

  const endedOnly = toolTimeOf(tool({ durationMs: undefined, endedAt: 4_900 }), 200_000)
  assert.deepEqual(endedOnly, { text: '3.9s', live: false, unknown: false })

  const missing = toolTimeOf(tool({ durationMs: undefined, endedAt: undefined }), 200_000)
  assert.deepEqual(missing, { text: '', live: false, unknown: true })

  const noStart = toolTimeOf(tool({ status: 'running', startedAt: 0, endedAt: undefined, durationMs: undefined }), 200_000)
  assert.equal(noStart.text, '')
  assert.equal(noStart.live, true)
})

test('toolStatusText uses 已完成 when a finished tool has no end time', () => {
  assert.equal(toolStatusText(tool({ status: 'running', endedAt: undefined, durationMs: undefined }), t), '执行中')
  assert.equal(toolStatusText(tool(), t), '完成')
  assert.equal(toolStatusText(tool({ durationMs: undefined, endedAt: undefined }), t), '已完成')
  assert.equal(toolStatusText(tool({ status: 'error', error: 'turn-ended' }), t), '已中止')
  assert.equal(toolStatusText(tool({ status: 'error', error: 'session-stopped' }), t), '会话已停止')
  assert.equal(toolStatusText(tool({ status: 'error', error: 'BashError' }), t), '失败')
  assert.equal(toolErrorDetail(tool({ status: 'error', error: 'BashError' })), 'BashError')
  assert.equal(toolErrorDetail(tool({ status: 'error', error: 'turn-ended' })), '')
})

test('deriveActivityView returns one headline summary with status and at most 5 rows', () => {
  const recent = Array.from({ length: 7 }, (_, index) => tool({
    callId: `c${String(index)}`, name: `tool${String(index)}`, startedAt: 1_000 + index, endedAt: 1_100 + index, durationMs: 100,
  }))
  const view = deriveActivityView({
    activity: activity({ recent, toolCalls: 9 }),
    runtime: runtime(),
    connection: 'live',
    t,
  })
  assert.equal(view.headline, 'tool0')
  assert.equal(view.detail, 'src/a.ts')
  assert.equal(view.status, '完成')
  assert.equal(view.all.length, ACTIVITY_EXPANDED_LIMIT)
  assert.equal(view.toolCalls, 9)
  assert.equal(view.tone, 'success')
})

test('running tool, stopped session and broken stream keep the degraded status priority', () => {
  const running = deriveActivityView({
    activity: activity({ recent: [tool({ status: 'running', endedAt: undefined, durationMs: undefined })] }),
    runtime: runtime(),
    connection: 'live',
    t,
  })
  assert.equal(running.tone, 'live')
  assert.equal(running.status, '执行中')
  assert.equal(running.tool?.status, 'running')

  const stopped = deriveActivityView({
    activity: activity({ recent: [tool({ status: 'error', error: 'session-stopped' })] }),
    runtime: runtime({ sessionLive: false, sessionRunning: false }),
    connection: 'live',
    t,
  })
  assert.equal(stopped.tone, 'error')
  assert.equal(stopped.status, '会话已停止')

  const lost = deriveActivityView({
    activity: activity({ recent: [tool({ status: 'running' })] }),
    runtime: runtime(),
    connection: 'reconnecting',
    t,
  })
  assert.equal(lost.tone, 'warn')
  assert.equal(lost.status, '事件流已断开')
})

test('long silence without new events no longer renders a stall warning', () => {
  const idle = deriveActivityView({
    activity: activity({ phase: 'thinking', recent: [], toolCalls: 0, lastEventAt: 1_000 }),
    runtime: runtime(),
    connection: 'live',
    t,
  })
  assert.equal(idle.tone, 'live')
  assert.equal(idle.status, '')
  assert.equal(idle.headline, '思考中')
  assert.equal(idle.title, '思考中')
  assert.equal('stalled' in idle, false)
  assert.equal(DICTIONARIES.zh['board.activity.stalled'], undefined)
  assert.equal(DICTIONARIES.en['board.activity.stalled'], undefined)
  assert.equal(STYLES.includes("data-state='stalled'"), false)
})

test('waiting phase has its own headline and no duplicate status line', () => {
  const waiting = deriveActivityView({
    activity: { phase: 'waiting', recent: [], toolCalls: 0, lastEventAt: 1_300, lastReplyAt: 1_300 },
    runtime: runtime(),
    connection: 'live',
    t,
  })
  assert.equal(waiting.headline, '等待回复')
  assert.equal(waiting.status, '')
  assert.equal(waiting.tone, 'live')
})

test('activityMotionOf turns animations off under prefers-reduced-motion', () => {
  assert.equal(activityMotionOf(false), 'animated')
  assert.equal(activityMotionOf(true), 'instant')
})

function cssRule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const match = STYLES.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'u'))
  assert.ok(match, `missing CSS rule ${selector}`)
  return match[1] ?? ''
}

test('activity icon→text gap reuses the 6px identity-row variable', () => {
  const card = cssRule('.dshc-board-card')
  assert.match(card, /--dshc-board-identity-x-gap:\s*6px;/u)
  const identityRow = cssRule('.dshc-board-card-identity-row')
  assert.match(identityRow, /gap:\s*var\(--dshc-board-identity-x-gap\);/u)
  const line = cssRule('.dshc-activity-line')
  assert.match(line, /gap:\s*var\(--dshc-board-identity-x-gap, 6px\);/u)
  const row = cssRule('.dshc-activity-row')
  assert.match(row, /column-gap:\s*var\(--dshc-board-identity-x-gap, 6px\);/u)
  // 状态文案列已删除：展开行只剩 icon + 名称 + 摘要 + 耗时。
  assert.equal(STYLES.includes('.dshc-activity-row-status'), false)
})
