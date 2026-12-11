// 工作会话停止注入（task_mxj338po1c345a 第 1 轮）：
// 正文骨架「背景同步」、有/无回复分支、no_progress 警告、seq 窗口、预览标题、去重与失败降级。
import test from 'node:test'
import assert from 'node:assert/strict'
import type { TaskRecord } from '../../src/host/schema.ts'
import {
  createSessionStoppedNotifier,
  buildSessionStoppedText,
  lastRoundAssistantText,
  roundSeqWindow,
  sessionStoppedPreviewTitle,
  SESSION_STOPPED_SOURCE_KIND,
  type SessionStoppedView,
} from '../../src/host/tasks/session-stopped-notice.ts'

const taskOf = (overrides: Partial<TaskRecord> = {}): TaskRecord => ({
  v: 1, id: 'task_a', title: '导入修复', goal: 'G', status: 'review', workspaceId: 'ws-a', priority: 'normal', commandId: '',
  primarySessionId: 's-work', assignments: ['s-work'], acceptance: [], round: 2,
  reportPending: { since: 100_000, sessionId: 's-work' },
  timeline: [{ at: 1, type: 'created', text: 'created' }],
  version: 2, createdAt: 1, updatedAt: 100_000, lastActivityAt: 100_000, statusEnteredAt: 100_000,
  ...overrides,
})

const assistant = (seq: number, time: number, text: string) => ({
  seq, type: 'assistant/message', time, data: { turn: 1, message: { role: 'assistant', content: [{ type: 'text', text }] } },
})
const turnStart = { seq: 1, type: 'turn/start', time: 2_000, data: { turn: 1 } }

const viewOf = (overrides: Partial<SessionStoppedView> = {}): SessionStoppedView => ({
  task: taskOf(),
  sessionId: 's-work',
  reason: 'disposed',
  at: 100_000,
  events: [turnStart, assistant(4, 2_500, '已完成导入修复，证据 tests/import.test.ts')],
  roundStartAt: 1_500,
  ...overrides,
})

test('正文以 [task-session-stopped] 开头并明确「背景同步 / 不是新指令」', () => {
  const text = buildSessionStoppedText(viewOf())
  assert.ok(text.startsWith('[task-session-stopped]'), text.slice(0, 80))
  assert.match(text, /背景同步/u)
  assert.match(text, /不是新的用户指令/u)
  assert.match(text, /task_a/u)
  assert.match(text, /第 2 轮/u)
  assert.match(text, /s-work/u)
  assert.match(text, /没有收到回合结束事件/u)
  assert.match(text, /待验收 \+ 待报/u)
  assert.match(text, /自行核对/u)
})

test('有回复：附最后可见回复 + seq 窗口；旧轮事件不混入', () => {
  const text = buildSessionStoppedText(viewOf({
    events: [
      assistant(3, 500, '上一轮的旧回复'),
      turnStart,
      assistant(4, 2_500, '本轮的最终回复'),
      assistant(5, 3_000, ''),
    ],
  }))
  assert.match(text, /本轮最后可见回复/u)
  assert.match(text, /本轮的最终回复/u)
  assert.doesNotMatch(text, /上一轮的旧回复/u)
  assert.match(text, /seqFrom=1 seqTo=5/u)
})

test('无回复：明确「未读到本轮回复文本」，仍给出同样四条行动路径', () => {
  const text = buildSessionStoppedText(viewOf({ events: [] }))
  assert.match(text, /未读到本轮回复文本/u)
  assert.doesNotMatch(text, /report 事件窗口参考/u)
  assert.match(text, /commander_task_report/u)
  assert.match(text, /自动待报任务不接受 outcome=no_progress/u)
  assert.match(text, /commander_task_dispatch/u)
  assert.match(text, /取消：这是人的动作，先问用户/u)
  assert.match(text, /这张卡停了，要不要续派 \/ 记无产出 \/ 取消/u)
})

test('超长回复按 1200 字符截断，不把整段塞进注入', () => {
  const text = buildSessionStoppedText(viewOf({ events: [turnStart, assistant(4, 2_500, 'x'.repeat(2_000))] }))
  assert.match(text, /\[truncated \d+ chars\]/u)
  assert.ok(Array.from(text).length < 3_000)
  assert.equal(text.includes('x'.repeat(1_500)), false)
})

test('最后回复/窗口只取本轮（roundStartAt 之后）的 assistant/message', () => {
  const events = [assistant(2, 100, '旧'), turnStart, assistant(6, 2_100, 'A'), assistant(7, 2_200, 'B')]
  assert.equal(lastRoundAssistantText(events, 1_500), 'B')
  assert.deepEqual(roundSeqWindow(events, 1_500), { from: 1, to: 7 })
  assert.equal(lastRoundAssistantText([], 1_500), '')
  assert.equal(roundSeqWindow([], 1_500), undefined)
})

test('预览标题：工作会话停止 · 第 N 轮 · <任务标题>，缺标题退回短 id', () => {
  assert.equal(sessionStoppedPreviewTitle({ task: taskOf() }), '工作会话停止 · 第 2 轮 · 导入修复')
  assert.equal(sessionStoppedPreviewTitle({ task: taskOf({ round: undefined, title: '' }) }), '工作会话停止 · 第 1 轮 · #task_a')
})

function fakeDeliverer() {
  const calls: Array<{ text: string; requestId: string; options: Record<string, unknown> }> = []
  let accepted = true
  return {
    calls,
    setAccepted(value: boolean): void { accepted = value },
    deliverer: {
      async deliverContextMessage(text: string, requestId: string, options: Record<string, unknown>) {
        calls.push({ text, requestId, options })
        return { accepted, queued: false, busy: false, sessionId: 'commander' }
      },
    },
  }
}

test('投递：source.kind / summary / previewTitle 固化，重复通知同一 task+session+round 只投一次', async () => {
  const sink = fakeDeliverer()
  const notifier = createSessionStoppedNotifier({ deliverer: sink.deliverer as never })
  try {
    assert.equal(await notifier.notify(viewOf()), true)
    assert.equal(await notifier.notify(viewOf()), true)
    assert.equal(sink.calls.length, 1)
    const call = sink.calls[0]
    assert.equal(call?.options['kind'], SESSION_STOPPED_SOURCE_KIND)
    assert.equal(call?.options['previewTitle'], '工作会话停止 · 第 2 轮 · 导入修复')
    assert.equal(call?.options['summary'], '工作会话已停止（背景同步）')
    assert.equal(call?.requestId, 'task-session-stopped-task_a-s-work-2')
    assert.match(call?.text ?? '', /^\[task-session-stopped\]/u)
  } finally {
    notifier.dispose()
  }
})

test('不同轮次是不同的一条（多轮不会互相吞掉）', async () => {
  const sink = fakeDeliverer()
  const notifier = createSessionStoppedNotifier({ deliverer: sink.deliverer as never })
  try {
    await notifier.notify(viewOf())
    await notifier.notify(viewOf({ task: taskOf({ round: 3 }) }))
    assert.equal(sink.calls.length, 2)
    assert.equal(sink.calls[1]?.options['previewTitle'], '工作会话停止 · 第 3 轮 · 导入修复')
  } finally {
    notifier.dispose()
  }
})

test('投递失败/被拒：返回 false、不抛、记 warn；后续仍可重试同一通知', async () => {
  const sink = fakeDeliverer()
  const warnings: string[] = []
  const notifier = createSessionStoppedNotifier({ deliverer: sink.deliverer as never, logger: { warn: (message) => warnings.push(message) } })
  try {
    sink.setAccepted(false)
    assert.equal(await notifier.notify(viewOf()), false)
    assert.equal(warnings.length, 1)
    sink.setAccepted(true)
    assert.equal(await notifier.notify(viewOf()), true)
    assert.equal(sink.calls.length, 2)
  } finally {
    notifier.dispose()
  }
})

test('dispose 后不再投递', async () => {
  const sink = fakeDeliverer()
  const notifier = createSessionStoppedNotifier({ deliverer: sink.deliverer as never })
  notifier.dispose()
  assert.equal(await notifier.notify(viewOf()), false)
  assert.equal(sink.calls.length, 0)
})
