// 运行中卡片活动投影：参数摘要、工具折叠、失败/停止降级与合并推送。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ACTIVITY_ERROR_SESSION_STOPPED,
  ACTIVITY_ERROR_TURN_ENDED,
  ACTIVITY_RECENT_LIMIT,
  findToolDescription,
  foldRoundActivity,
  summarizeToolArguments,
  summarizeToolCall,
  toolActivityFromCall,
} from '../../src/host/query/tool-activity.ts'
import { computeRoundRuntime, createTaskRuntimeTracker } from '../../src/host/query/task-runtime.ts'
import type { SessionEventLike } from '../../src/host/dsh-types.ts'
import type { DispatchRecord, SessionLinkRecord, TaskRecord } from '../../src/host/schema.ts'
import type { StoreSet } from '../../src/host/store/index.ts'

const ev = (seq: number, type: string, time: number, data: Record<string, unknown> = {}): SessionEventLike => ({
  seq, type, time, data: { turn: 1, ...data },
})

const call = (seq: number, time: number, name: string, args: unknown, callId: string): SessionEventLike =>
  ev(seq, 'tool/call', time, { name, arguments: typeof args === 'string' ? args : JSON.stringify(args), callId })

const result = (seq: number, time: number, callId: string, extra: Record<string, unknown> = {}): SessionEventLike =>
  ev(seq, 'tool/result', time, { callId, ...extra })

test('summarizeToolArguments mirrors trace-inspect: bash first line, file path, pattern, MCP, unknown', () => {
  assert.equal(summarizeToolArguments('bash', '{"command":"npm run build\\n--watch"}'), 'npm run build')
  assert.equal(summarizeToolArguments('bash', '{"description":"构建产物"}'), '构建产物')
  assert.equal(summarizeToolArguments('read', '{"file_path":"/repo/packages/dsh-commander/src/host/index.ts"}'), '/repo/packages/dsh-commander/src/host/index.ts')
  assert.equal(summarizeToolArguments('grep', '{"pattern":"onProgress"}'), 'onProgress')
  assert.equal(summarizeToolArguments('web_search', '{"query":"dsh commander"}'), 'dsh commander')
  assert.equal(summarizeToolArguments('todo_write', '{"todos":[{"a":1},{"a":2}]}'), '2 项')
  assert.equal(summarizeToolArguments('skill', '{"name":"dsh-doc"}'), 'dsh-doc')
  assert.equal(summarizeToolArguments('mcp__figma__create_frame', '{"nodeId":"12:3"}'), 'nodeId 12:3')
  assert.equal(summarizeToolArguments('mystery', '{"foo":"bar","n":3}'), 'foo bar')
  // 非 JSON：退化成首行纯文本；空参数：空串（不显示假的 JSON）。
  assert.equal(summarizeToolArguments('bash', 'not-json'), 'not-json')
  assert.equal(summarizeToolArguments('bash', undefined), '')
  assert.equal(summarizeToolArguments('bash', {}), '')
})

test('description wins over the tool-specific fallback and reports its source', () => {
  const withDescription = summarizeToolCall('bash', { command: 'npm run build --watch', description: '监听构建并增量重新打包' })
  assert.deepEqual(withDescription, { text: '监听构建并增量重新打包', source: 'description' })
  // 即使命令首行更短，也优先 description。
  assert.equal(summarizeToolArguments('bash', { command: 'ls', description: '查看目录' }), '查看目录')
  const withoutDescription = summarizeToolCall('bash', { command: 'npm run build --watch' })
  assert.deepEqual(withoutDescription, { text: 'npm run build --watch', source: 'fallback' })
  // description 优先同样覆盖路径/pattern 类工具。
  assert.deepEqual(
    summarizeToolCall('read', { file_path: 'src/a.ts', description: '读取入口文件' }),
    { text: '读取入口文件', source: 'description' },
  )
  assert.deepEqual(
    summarizeToolCall('grep', { pattern: 'onProgress', description: '找进度回调' }),
    { text: '找进度回调', source: 'description' },
  )
})

test('description is ignored when empty, whitespace-only or not a string, then falls back', () => {
  const cases: unknown[] = ['', '   ', '\n\t', 42, true, null, { text: 'x' }, ['x']]
  for (const description of cases) {
    assert.deepEqual(
      summarizeToolCall('bash', { command: 'npm test', description }),
      { text: 'npm test', source: 'fallback' },
      `description=${JSON.stringify(description)}`,
    )
  }
  // description 缺失/无效时不应出现 undefined/null/{} 之类字面量。
  assert.equal(summarizeToolArguments('bash', { description: undefined }), '')
  assert.equal(summarizeToolArguments('bash', {}), '')
  assert.equal(summarizeToolArguments('bash', '{}'), '')
  assert.equal(summarizeToolArguments('mystery', { flag: true }), 'flag true')
})

test('description is searched through nested objects and arrays, shallowest first', () => {
  assert.equal(findToolDescription({ input: { description: '嵌套一层' } }), '嵌套一层')
  assert.equal(findToolDescription({ params: { options: { description: '嵌套两层' } } }), '嵌套两层')
  assert.equal(findToolDescription({ steps: [{ description: '数组内' }] }), '数组内')
  assert.equal(findToolDescription({ input: { description: '   ' }, nested: { description: '有效' } }), '有效')
  // 非字符串 description 视为没有，即使它内部还藏着 description 字符串。
  assert.equal(findToolDescription({ description: { description: '不应使用' } }), undefined)
  assert.equal(findToolDescription({ input: {} }), undefined)
  assert.equal(
    summarizeToolArguments('mcp__figma__create_frame', { input: { description: '创建画框', nodeId: '12:3' } }),
    '创建画框',
  )
})

test('description clipping is unified: single line and at most 120 chars', () => {
  const long = `第一行\n${'x'.repeat(300)}`
  const summary = summarizeToolCall('bash', { command: 'irrelevant', description: long })
  assert.equal(summary.source, 'description')
  assert.equal(summary.text.length, 120)
  assert.ok(summary.text.endsWith('…'))
  assert.equal(summary.text.includes('\n'), false)
})

test('toolActivityFromCall carries the summary source', () => {
  const described = toolActivityFromCall({
    seq: 1, type: 'tool/call', time: 1_000,
    data: { name: 'bash', callId: 'c1', arguments: JSON.stringify({ command: 'ls', description: '列目录' }) },
  })
  assert.equal(described.detail, '列目录')
  assert.equal(described.detailSource, 'description')

  const fallback = toolActivityFromCall({
    seq: 2, type: 'tool/call', time: 1_100,
    data: { name: 'read', callId: 'c2', arguments: JSON.stringify({ file_path: 'src/a.ts' }) },
  })
  assert.equal(fallback.detail, 'src/a.ts')
  assert.equal(fallback.detailSource, 'fallback')
})

test('summarizeToolArguments collapses whitespace and clips to 120 chars', () => {
  const long = 'x'.repeat(300)
  const detail = summarizeToolArguments('read', JSON.stringify({ file_path: `/tmp/${long}` }))
  assert.equal(detail.length, 120)
  assert.ok(detail.endsWith('…'))
  assert.equal(summarizeToolArguments('bash', '{"command":"  echo   a   b  \\nsecond"}'), 'echo a b')
})

test('foldRoundActivity pairs call/result, computes duration, keeps newest first and picks the running tool', () => {
  const activity = foldRoundActivity({
    events: [
      ev(1, 'turn/start', 1_000),
      call(2, 1_100, 'read', { file_path: 'src/a.ts' }, 'c1'),
      result(3, 1_400, 'c1', { content: [{ type: 'text', text: 'ok' }] }),
      call(4, 1_500, 'bash', { command: 'npm run build' }, 'c2'),
      ev(5, 'assistant/message', 1_550, { message: { content: [{ type: 'text', text: '继续' }] } }),
    ],
    roundStartAt: 1_000,
    sessionRunning: true,
    sessionLive: true,
    turnStateKnown: true,
  })
  assert.equal(activity.toolCalls, 2)
  assert.equal(activity.phase, 'tool')
  assert.equal(activity.current?.name, 'bash')
  assert.equal(activity.current?.detail, 'npm run build')
  assert.equal(activity.current?.status, 'running')
  assert.deepEqual(activity.recent.map((entry) => entry.name), ['bash', 'read'])
  assert.equal(activity.recent[1]?.durationMs, 300)
  assert.equal(activity.recent[1]?.status, 'done')
  assert.equal(activity.lastReplyAt, 1_550)
  assert.equal(activity.lastEventAt, 1_550)
})

test('foldRoundActivity reads error{} / isError / message.isError as failures and derives thinking after tools', () => {
  const failed = foldRoundActivity({
    events: [
      ev(1, 'turn/start', 1_000),
      call(2, 1_100, 'bash', '{"command":"false"}', 'c1'),
      result(3, 1_300, 'c1', { error: { name: 'BashError', code: 'E1' } }),
      call(4, 1_400, 'read', '{"file_path":"x"}', 'c2'),
      result(5, 1_500, 'c2', { isError: true }),
    ],
    roundStartAt: 1_000,
    sessionRunning: true,
    sessionLive: true,
    turnStateKnown: true,
  })
  assert.equal(failed.recent[0]?.status, 'error')
  assert.equal(failed.recent[0]?.error, 'error')
  assert.equal(failed.recent[1]?.error, 'BashError')
  assert.equal(failed.recent[1]?.durationMs, 200)
  assert.equal(failed.phase, 'thinking')

  const messageFlag = foldRoundActivity({
    events: [
      ev(1, 'turn/start', 1_000),
      call(2, 1_100, 'read', '{"file_path":"x"}', 'c1'),
      result(3, 1_200, 'c1', { message: { isError: true } }),
    ],
    roundStartAt: 1_000,
    sessionRunning: true,
    sessionLive: true,
    turnStateKnown: true,
  })
  assert.equal(messageFlag.recent[0]?.status, 'error')
})

test('tool/result without a usable callId pairs only when exactly one tool is running', () => {
  const single = foldRoundActivity({
    events: [
      ev(1, 'turn/start', 1_000),
      call(2, 1_100, 'read', { file_path: 'a.ts' }, 'c1'),
      result(3, 1_350, ''),
    ],
    roundStartAt: 1_000,
    sessionRunning: true,
    sessionLive: true,
    turnStateKnown: true,
  })
  assert.equal(single.recent[0]?.status, 'done')
  assert.equal(single.recent[0]?.durationMs, 250)
  assert.equal(single.phase, 'thinking')

  const parallel = foldRoundActivity({
    events: [
      ev(1, 'turn/start', 1_000),
      call(2, 1_100, 'read', { file_path: 'a.ts' }, 'c1'),
      call(3, 1_110, 'grep', { pattern: 'x' }, 'c2'),
      result(4, 1_350, ''),
    ],
    roundStartAt: 1_000,
    sessionRunning: true,
    sessionLive: true,
    turnStateKnown: true,
  })
  assert.equal(parallel.recent[0]?.status, 'running')
  assert.equal(parallel.recent[1]?.status, 'running')
})

test('tool/result pairs by message.toolCallId in parallel batches (real DSH shape)', () => {
  // DSH 真实事件把 callId 放在 data.message.toolCallId / data.message.source.callId；
  // 顶层没有 data.callId。并行两条都在跑时，旧实现会因为「不敢猜」而把结果全部丢掉。
  const realResult = (seq: number, time: number, callId: string, extra: Record<string, unknown> = {}): SessionEventLike =>
    ev(seq, 'tool/result', time, {
      message: { role: 'tool', toolCallId: callId, source: { kind: 'tool', callId }, ...extra },
    })
  const activity = foldRoundActivity({
    events: [
      ev(1, 'turn/start', 1_000),
      call(2, 1_100, 'read', { file_path: 'a.ts' }, 'c1'),
      call(3, 1_120, 'bash', { command: 'ls' }, 'c2'),
      realResult(4, 1_400, 'c2'),
      realResult(5, 1_600, 'c1'),
    ],
    roundStartAt: 1_000,
    sessionRunning: true,
    sessionLive: true,
    turnStateKnown: true,
  })
  assert.equal(activity.recent[0]?.status, 'done')
  assert.equal(activity.recent[0]?.callId, 'c2')
  assert.equal(activity.recent[0]?.durationMs, 280)
  assert.equal(activity.recent[1]?.status, 'done')
  assert.equal(activity.recent[1]?.callId, 'c1')
  assert.equal(activity.recent[1]?.durationMs, 500)
  assert.equal(activity.phase, 'thinking')

  // 只有 message.source.callId、没有 message.toolCallId 时同样按 id 配对（不靠「唯一 running」兜底）。
  const sourceOnly = foldRoundActivity({
    events: [
      ev(1, 'turn/start', 1_000),
      call(2, 1_100, 'read', { file_path: 'a.ts' }, 'c1'),
      call(3, 1_110, 'read', { file_path: 'b.ts' }, 'c2'),
      ev(4, 'tool/result', 1_300, { message: { role: 'tool', source: { kind: 'tool', callId: 'c2' } } }),
    ],
    roundStartAt: 1_000,
    sessionRunning: true,
    sessionLive: true,
    turnStateKnown: true,
  })
  assert.equal(sourceOnly.recent[0]?.status, 'done')
  assert.equal(sourceOnly.recent[0]?.callId, 'c2')
  assert.equal(sourceOnly.recent[1]?.status, 'running')

  // 旧形态顶层 data.callId 仍然有效。
  const legacy = foldRoundActivity({
    events: [
      ev(1, 'turn/start', 1_000),
      call(2, 1_100, 'grep', { pattern: 'x' }, 'c1'),
      call(3, 1_110, 'grep', { pattern: 'y' }, 'c2'),
      result(4, 1_300, 'c1'),
    ],
    roundStartAt: 1_000,
    sessionRunning: true,
    sessionLive: true,
    turnStateKnown: true,
  })
  assert.equal(legacy.recent[1]?.status, 'done')
  assert.equal(legacy.recent[1]?.callId, 'c1')
  assert.equal(legacy.recent[0]?.status, 'running')

  // 有 id 但对不上（调用已滚出 recent）时不回落到「唯一 running」，避免把结果安给错误工具。
  const unknownId = foldRoundActivity({
    events: [
      ev(1, 'turn/start', 1_000),
      call(2, 1_100, 'read', { file_path: 'a.ts' }, 'c1'),
      realResult(3, 1_300, 'c_gone'),
    ],
    roundStartAt: 1_000,
    sessionRunning: true,
    sessionLive: true,
    turnStateKnown: true,
  })
  assert.equal(unknownId.recent[0]?.status, 'running')
})

test('tracker flips both parallel tools to done when only the nested callId is present', async () => {
  const { task, tracker } = trackerFixture([ev(1, 'turn/start', 1_000), ev(2, 'step/start', 1_010)])
  await tracker.ensure(task)
  await tracker.handleEvent('sess-1', call(3, 1_100, 'read', { file_path: 'a.ts' }, 'c1'))
  await tracker.handleEvent('sess-1', call(4, 1_110, 'bash', { command: 'ls' }, 'c2'))
  const realResult = (seq: number, time: number, callId: string): SessionEventLike =>
    ev(seq, 'tool/result', time, { message: { role: 'tool', toolCallId: callId, source: { kind: 'tool', callId } } })
  await tracker.handleEvent('sess-1', realResult(5, 1_300, 'c1'))
  await tracker.handleEvent('sess-1', realResult(6, 1_350, 'c2'))
  const recent = tracker.get(task.id)?.activity?.recent ?? []
  assert.deepEqual(recent.map((entry) => `${entry.callId}:${entry.status}`), ['c2:done', 'c1:done'])
  assert.equal(recent[0]?.durationMs, 240)
  assert.equal(recent[1]?.durationMs, 200)
  tracker.dispose()
})

test('foldRoundActivity switches to waiting once the assistant replies after the last tool', () => {
  const activity = foldRoundActivity({
    events: [
      ev(1, 'turn/start', 1_000),
      call(2, 1_100, 'read', { file_path: 'a.ts' }, 'c1'),
      result(3, 1_200, 'c1', { content: [{ type: 'text', text: 'ok' }] }),
      ev(4, 'assistant/message', 1_300, { message: { content: [{ type: 'text', text: '看完了' }] } }),
    ],
    roundStartAt: 1_000,
    sessionRunning: true,
    sessionLive: true,
    turnStateKnown: true,
  })
  assert.equal(activity.phase, 'waiting')
  assert.equal(activity.lastReplyAt, 1_300)
})

test('foldRoundActivity ignores events before the round and marks a dead session’s running tool as failed', () => {
  const activity = foldRoundActivity({
    events: [
      call(1, 900, 'read', { file_path: 'old' }, 'old'),
      ev(2, 'turn/start', 1_000),
      call(3, 1_100, 'bash', { command: 'sleep 30' }, 'c1'),
    ],
    roundStartAt: 1_000,
    sessionRunning: false,
    sessionLive: false,
    turnStateKnown: true,
  })
  assert.equal(activity.toolCalls, 1)
  assert.equal(activity.recent[0]?.status, 'error')
  assert.equal(activity.recent[0]?.error, ACTIVITY_ERROR_SESSION_STOPPED)
  assert.equal(activity.phase, 'ended')
})

test('turn/end closes a still-running tool and a late result cannot flip it to success', () => {
  const activity = foldRoundActivity({
    events: [
      ev(1, 'turn/start', 1_000),
      call(2, 1_100, 'bash', { command: 'sleep 30' }, 'c1'),
      ev(3, 'turn/end', 1_200),
      result(4, 1_300, 'c1', { content: [{ type: 'text', text: 'late ok' }] }),
    ],
    roundStartAt: 1_000,
    sessionRunning: false,
    sessionLive: true,
    turnStateKnown: true,
  })
  assert.equal(activity.recent[0]?.status, 'error')
  assert.equal(activity.recent[0]?.error, ACTIVITY_ERROR_TURN_ENDED)
  assert.equal(activity.recent[0]?.durationMs, 100)
})

test('recent is capped at ACTIVITY_RECENT_LIMIT while toolCalls keeps the full round total', () => {
  const events: SessionEventLike[] = [ev(1, 'turn/start', 1_000)]
  for (let i = 0; i < ACTIVITY_RECENT_LIMIT + 3; i += 1) {
    events.push(call(2 + i, 1_100 + i * 10, 'read', { file_path: `f${String(i)}` }, `c${String(i)}`))
  }
  const activity = foldRoundActivity({
    events,
    roundStartAt: 1_000,
    sessionRunning: true,
    sessionLive: true,
    turnStateKnown: true,
  })
  assert.equal(activity.recent.length, ACTIVITY_RECENT_LIMIT)
  assert.equal(activity.toolCalls, ACTIVITY_RECENT_LIMIT + 3)
  assert.equal(activity.recent[0]?.detail, `f${String(ACTIVITY_RECENT_LIMIT + 2)}`)
})

test('computeRoundRuntime carries the activity projection', () => {
  const runtime = computeRoundRuntime({
    events: [
      ev(1, 'turn/start', 1_000),
      call(2, 1_100, 'read', { file_path: 'a.ts' }, 'c1'),
    ],
    roundStartAt: 1_000,
    sessionLive: true,
    now: 1_500,
  })
  assert.equal(runtime.activity.phase, 'tool')
  assert.equal(runtime.activity.current?.name, 'read')
})

function baseTask(overrides: Partial<TaskRecord> = {}): TaskRecord {
  return {
    v: 1, id: 'task_activity', title: '活动', goal: '目标', status: 'running',
    workspaceId: 'ws-a', priority: 'normal', commandId: '', assignments: [],
    primarySessionId: 'sess-1', acceptance: [], round: 2, timeline: [], version: 1,
    createdAt: 100, updatedAt: 100, lastActivityAt: 1_300,
    ...overrides,
  }
}

function fakeStores(task: TaskRecord, dispatches: DispatchRecord[] = [], links: SessionLinkRecord[] = []): StoreSet {
  return {
    tasks: { get: (id: string) => (id === task.id ? task : undefined), list: () => [task] },
    dispatches: { list: () => dispatches, listByTask: (taskId: string) => dispatches.filter((dispatch) => dispatch.taskId === taskId) },
    sessions: { list: () => links },
  } as unknown as StoreSet
}

function trackerFixture(initialEvents: SessionEventLike[]) {
  const task = baseTask()
  const link: SessionLinkRecord = {
    v: 1, sessionId: 'sess-1', workspaceId: 'ws-a', taskId: task.id, role: 'work', mode: 'new', createdAt: 900, round: 2, status: 'running',
  }
  const stores = fakeStores(task, [{ v: 1, id: 'd2', taskId: task.id, round: 2, createdAt: 1_000 } as DispatchRecord], [link])
  const emitted: string[] = []
  let scheduled: (() => void) | undefined
  const tracker = createTaskRuntimeTracker({
    ctx: { get: () => undefined, on: () => () => undefined, effect: () => () => undefined } as never,
    stores,
    now: () => 2_000,
    onRuntime: (taskId) => { emitted.push(taskId) },
    sessionLive: async () => true,
    readEvents: async () => initialEvents,
    setTimer: (fn) => { scheduled = fn; return 1 },
    clearTimer: () => { scheduled = undefined },
  })
  return {
    task, tracker, emitted,
    flush: () => { const fn = scheduled; scheduled = undefined; fn?.() },
    pending: () => scheduled !== undefined,
  }
}

test('tracker updates activity incrementally and coalesces tool notifications', async () => {
  const { task, tracker, emitted, flush, pending } = trackerFixture([
    ev(1, 'turn/start', 1_000),
    ev(2, 'step/start', 1_010),
  ])
  const hydrated = await tracker.ensure(task)
  assert.equal(hydrated?.activity?.phase, 'thinking')
  assert.equal(emitted.length, 0)

  await tracker.handleEvent('sess-1', call(3, 1_100, 'read', { file_path: 'a.ts' }, 'c1'))
  assert.equal(tracker.get(task.id)?.activity?.current?.name, 'read')
  assert.equal(tracker.get(task.id)?.activity?.current?.status, 'running')
  // 工具事件不立即推送，先进 150ms 合并窗口。
  assert.equal(emitted.length, 0)
  assert.equal(pending(), true)

  await tracker.handleEvent('sess-1', result(4, 1_250, 'c1', { content: [{ type: 'text', text: 'ok' }] }))
  assert.equal(tracker.get(task.id)?.activity?.current?.status, 'done')
  assert.equal(tracker.get(task.id)?.activity?.current?.durationMs, 150)
  flush()
  assert.deepEqual(emitted, [task.id])

  await tracker.handleEvent('sess-1', ev(5, 'turn/end', 1_400))
  assert.equal(tracker.get(task.id)?.activity?.phase, 'ended')
  // 回合事件保持立即推送。
  assert.equal(emitted.length, 2)
  tracker.dispose()
})

test('tracker marks runaway tools failed when the session dies and recomputes the phase', async () => {
  let live = true
  const task = baseTask()
  const link: SessionLinkRecord = {
    v: 1, sessionId: 'sess-1', workspaceId: 'ws-a', taskId: task.id, role: 'work', mode: 'new', createdAt: 900, round: 2, status: 'running',
  }
  const stores = fakeStores(task, [{ v: 1, id: 'd2', taskId: task.id, round: 2, createdAt: 1_000 } as DispatchRecord], [link])
  const tracker = createTaskRuntimeTracker({
    ctx: { get: () => undefined, on: () => () => undefined, effect: () => () => undefined } as never,
    stores,
    now: () => 2_000,
    sessionLive: async () => live,
    readEvents: async () => [ev(1, 'turn/start', 1_000), call(2, 1_100, 'bash', { command: 'sleep 30' }, 'c1')],
  })
  const first = await tracker.ensure(task)
  assert.equal(first?.activity?.current?.status, 'running')
  live = false
  const second = await tracker.ensure(task)
  assert.equal(second?.activity?.current?.status, 'error')
  assert.equal(second?.activity?.current?.error, ACTIVITY_ERROR_SESSION_STOPPED)
  assert.equal(second?.activity?.phase, 'ended')
  tracker.dispose()
})
