import test from 'node:test'
import assert from 'node:assert/strict'
import { buildDispatchTimeoutText, createDispatchTimeoutNotifier } from '../../src/host/dispatch/timeout.ts'
import type { PendingDispatchView } from '../../src/host/dispatch/service.ts'

const pending = (overrides: Partial<PendingDispatchView> = {}): PendingDispatchView => ({
  decisionId: 'dec-1',
  taskId: 'task-1',
  taskTitle: '接入审批气泡',
  candidates: [
    { workspaceId: 'ws-1', workspaceName: 'htdot-project', workspacePath: '/tmp/htdot', mode: 'new', pWorkspace: 0.8, pSession: 0.7, score: 0.8, sessionTitle: '会话标题' },
  ],
  recommendation: { workspaceId: 'ws-1', mode: 'new' },
  scores: { pWorkspace: 0.8, pSession: 0.7, pMax: 0.8, concentration: 0.6 },
  reason: 'user_confirm_required',
  kind: 'initial',
  round: 1,
  createdAt: 1_000,
  expiresAt: 2_000,
  ...overrides,
})

test('dispatch timeout text contains task, target, timeout and no-auto-dispatch instruction', () => {
  const text = buildDispatchTimeoutText(pending(), 2_001)
  assert.match(text, /\[dispatch-timeout\]/)
  assert.match(text, /taskId=task-1/)
  assert.match(text, /taskTitle=接入审批气泡/)
  assert.match(text, /htdot-project/)
  assert.match(text, /expiresAt=/)
  assert.match(text, /未自动派发/)
  assert.match(text, /不得无确认直接派发/)
})

test('dispatch timeout injects once when pending times out, without dispatching', async () => {
  let now = 1_000
  const timers: Array<{ fn: () => void; at: number }> = []
  const delivered: Array<{ text: string; requestId: string; kind: string; previewTitle?: string }> = []
  let dispatched = 0
  const notifier = createDispatchTimeoutNotifier({
    currentPending: () => pending(),
    now: () => now,
    setTimeout: (fn, ms) => { const timer = { fn: () => { const index = timers.indexOf(timer); if (index >= 0) timers.splice(index, 1); fn() }, at: now + ms }; timers.push(timer); return timer },
    clearTimeout: (value) => { const index = timers.indexOf(value as { fn: () => void; at: number }); if (index >= 0) timers.splice(index, 1) },
    deliverer: {
      deliverContextMessage: async (text, requestId, options) => {
        delivered.push({ text, requestId, kind: String(options.kind), ...(options.previewTitle !== undefined ? { previewTitle: options.previewTitle } : {}) })
        return { accepted: true, queued: false, busy: false, sessionId: 's' }
      },
    },
  })
  notifier.onPending(pending())
  assert.equal(timers.length, 1)
  now = 2_000
  timers[0]?.fn()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(delivered.length, 1)
  assert.equal(delivered[0]?.kind, 'commander-dispatch-timeout')
  assert.equal(delivered[0]?.previewTitle, '确认超时 · 接入审批气泡 · 第 1 轮')
  assert.match(delivered[0]?.requestId ?? '', /dispatch-timeout-dec-1-/)
  assert.equal(dispatched, 0)
  notifier.onPending(pending())
  assert.equal(timers.length, 0, 'same decision must not schedule a second reminder')
  notifier.dispose()
})

test('superseded pending cancels the old reminder', async () => {
  let now = 1_000
  const timers: Array<{ fn: () => void; at: number }> = []
  const delivered: string[] = []
  const notifier = createDispatchTimeoutNotifier({
    currentPending: () => pending({ decisionId: 'dec-2', expiresAt: 4_000 }),
    now: () => now,
    setTimeout: (fn, ms) => { const timer = { fn: () => { const index = timers.indexOf(timer); if (index >= 0) timers.splice(index, 1); fn() }, at: now + ms }; timers.push(timer); return timer },
    clearTimeout: (value) => { const index = timers.indexOf(value as { fn: () => void; at: number }); if (index >= 0) timers.splice(index, 1) },
    deliverer: {
      deliverContextMessage: async (text) => { delivered.push(text); return { accepted: true, queued: false, busy: false, sessionId: 's' } },
    },
  })
  notifier.onPending(pending({ expiresAt: 2_000 }))
  notifier.onPending(pending({ decisionId: 'dec-2', expiresAt: 4_000 }))
  assert.equal(timers.length, 1)
  now = 4_000
  timers[0]?.fn()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(delivered.length, 1)
  assert.match(delivered[0] ?? '', /decisionId=dec-2/)
  notifier.dispose()
})

test('dispatch timeout title puts the round at the end after the task title', async () => {
  let now = 1_000
  const timers: Array<() => void> = []
  const delivered: Array<string | undefined> = []
  const notifier = createDispatchTimeoutNotifier({
    currentPending: () => pending({ round: 6 }),
    now: () => now,
    setTimeout: (fn) => { const timer = () => fn(); timers.push(timer); return timer },
    clearTimeout: () => {},
    deliverer: {
      deliverContextMessage: async (_text, _requestId, options) => {
        delivered.push(options.previewTitle as string | undefined)
        return { accepted: true, queued: false, busy: false, sessionId: 's' }
      },
    },
  })
  notifier.onPending(pending({ round: 6 }))
  now = 2_000
  timers[0]?.()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(delivered[0], '确认超时 · 接入审批气泡 · 第 6 轮')
  notifier.dispose()
})
