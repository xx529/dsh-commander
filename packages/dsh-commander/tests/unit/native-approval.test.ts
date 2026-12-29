import test from 'node:test'
import assert from 'node:assert/strict'
import { createApprovalBridge } from '../../src/host/native/approval-bridge.ts'

type Outcome = 'allowed-once' | 'rejected' | 'cancelled'

function setup(options: { timeoutMs?: number; resolveContext?: () => Promise<{ sessionId: string; sessionTitle: string }>; resolveToolDetail?: (sessionId: string, callId: string) => Promise<{ toolName?: string; detail?: string }> } = {}) {
  let listener: ((request: unknown, next: () => unknown) => unknown) | null = null
  let disposed = false
  const events: Array<{ event: string; payload: unknown }> = []
  const timers = new Map<number, { fn: () => void; at: number }>()
  let seq = 0
  let now = 0
  const bridge = createApprovalBridge({
    onRequest: (next) => {
      listener = next as unknown as (request: unknown, next: () => unknown) => unknown
      return () => { disposed = true }
    },
    emit: (event, payload) => events.push({ event, payload }),
    resolveContext: options.resolveContext ?? (() => ({ sessionId: 'session-1', taskId: 'task-1', workspaceId: 'ws-1', workspaceName: 'Workspace', taskTitle: 'Task' })),
    ...(options.resolveToolDetail === undefined ? {} : { resolveToolDetail: options.resolveToolDetail }),
    isShellFocused: () => true,
    now: () => now,
    timeoutMs: options.timeoutMs ?? 10_000,
    setTimeout: (fn, ms) => {
      const id = ++seq
      timers.set(id, { fn, at: now + ms })
      return id
    },
    clearTimeout: (id) => { timers.delete(id as number) },
  })
  function tick(ms: number): void {
    now += ms
    for (const [id, timer] of [...timers]) {
      if (timer.at <= now) {
        timers.delete(id)
        timer.fn()
      }
    }
  }
  return {
    bridge, events, tick,
    request: (request: Record<string, unknown>, next: () => unknown) => (listener as (r: unknown, n: () => unknown) => unknown)(request, next),
    isDisposed: () => disposed,
  }
}

function dshDeferred() {
  let resolve!: (value: Outcome) => void
  const promise = new Promise<Outcome>((res) => { resolve = res })
  return { promise, resolve }
}

test('approval bridge shows the request in the float and lets either side answer (float first)', async () => {
  const harness = setup()
  const dsh = dshDeferred()
  const pending = harness.request({ toolName: 'bash', reason: 'rm -rf /' }, () => dsh.promise)
  const view = harness.events.find((entry) => entry.event === 'native.approval')?.payload as { id: string; canAnswer?: boolean; reason: string }
  assert.equal(view.canAnswer, true)
  assert.equal(view.reason, 'rm -rf /')
  assert.equal(harness.bridge.resolve(view.id, 'allowed-once'), true)
  assert.equal(await pending, 'allowed-once')
  assert.equal(harness.bridge.list().length, 0)
  // DSH 侧仍挂起（由 signal/结算清理），不影响浮窗答案。
  dsh.resolve('rejected')
})

test('approval bridge lets the DSH side win the race and hides the float card', async () => {
  const harness = setup()
  const dsh = dshDeferred()
  let delegated = 0
  const pending = harness.request({ toolName: 'bash' }, () => { delegated += 1; return dsh.promise })
  assert.equal(delegated, 1, 'DSH answerer must still be invoked')
  dsh.resolve('rejected')
  assert.equal(await pending, 'rejected')
  assert.equal(harness.bridge.list().length, 0)
  assert.ok(harness.events.some((entry) => entry.event === 'native.approval.resolved'))
})

test('approval bridge hides the float when the shell stops but keeps waiting for DSH', async () => {
  const harness = setup()
  const dsh = dshDeferred()
  const pending = harness.request({ toolName: 'bash' }, () => dsh.promise)
  harness.bridge.onShellStatus({ phase: 'failed' })
  assert.equal(harness.bridge.list().length, 0)
  dsh.resolve('rejected')
  assert.equal(await pending, 'rejected')
})

test('approval bridge keeps the view actionable after the reminder TTL', async () => {
  const harness = setup({ timeoutMs: 1_000 })
  const dsh = dshDeferred()
  const pending = harness.request({ toolName: 'bash' }, () => dsh.promise)
  harness.tick(1_001)
  const [view] = harness.bridge.list() as Array<{ id: string; stale: boolean; canAnswer: boolean }>
  assert.equal(view?.stale, false)
  assert.equal(view?.canAnswer, true)
  assert.equal(harness.bridge.resolve(view.id, 'allowed-once'), true)
  assert.equal(harness.bridge.list().length, 0)
  assert.ok(harness.events.some((entry) => entry.event === 'native.approval.resolved'))
  assert.equal(await pending, 'allowed-once')
  dsh.resolve('rejected')
})

test('approval bridge carries session/task/workspace/callId attribution', async () => {
  const harness = setup()
  const dsh = dshDeferred()
  const pending = harness.request(
    { toolName: 'bash', agent: { id: 'session-1' }, callId: 'call-1' },
    () => dsh.promise,
  )
  const view = harness.events.find((entry) => entry.event === 'native.approval')?.payload as Record<string, unknown>
  assert.equal(view.sessionId, 'session-1')
  assert.equal(view.taskId, 'task-1')
  assert.equal(view.workspaceId, 'ws-1')
  assert.equal(view.workspaceName, 'Workspace')
  assert.equal(view.taskTitle, 'Task')
  assert.equal(view.callId, 'call-1')
  dsh.resolve('rejected')
  await pending
})

test('approval bridge rejects unknown outcomes and disposes cleanly', async () => {
  const harness = setup()
  const dsh = dshDeferred()
  const pending = harness.request({ toolName: 'bash' }, () => dsh.promise)
  assert.equal(harness.bridge.resolve('missing', 'rejected'), false)
  harness.bridge.dispose()
  assert.equal(harness.isDisposed(), true)
  dsh.resolve('rejected')
  assert.equal(await pending, 'rejected')
})

test('approval bridge enriches an async context with sessionTitle without blocking the first event', async () => {
  const harness = setup({ resolveContext: async () => ({ sessionId: 'session-1', sessionTitle: '会话标题' }) })
  const dsh = dshDeferred()
  const pending = harness.request({ toolName: 'bash', agent: { id: 'session-1' } }, () => dsh.promise)
  await new Promise(resolve => setTimeout(resolve, 0))
  const latest = harness.events.filter(entry => entry.event === 'native.approval').at(-1)?.payload as Record<string, unknown>
  assert.equal(latest.sessionTitle, '会话标题')
  dsh.resolve('rejected')
  await pending
})

test('approval bridge resolves localized reason and full tool command', async () => {
  const harness = setup({ resolveToolDetail: async () => ({ toolName: 'bash', detail: 'echo hello\nls -la' }) })
  const dsh = dshDeferred()
  const pending = harness.request({
    toolName: 'bash', agent: { id: 'session-1' }, callId: 'call-1',
    displayReason: { en: 'English reason', zh: '中文原因' },
  }, () => dsh.promise)
  await new Promise(resolve => setTimeout(resolve, 0))
  const latest = harness.events.filter(entry => entry.event === 'native.approval').at(-1)?.payload as Record<string, unknown>
  assert.equal(latest.reason, '中文原因')
  assert.equal(latest.toolName, 'bash')
  assert.equal(latest.toolDetail, 'echo hello\nls -la')
  harness.bridge.resolve(String(latest.id), 'allowed-once')
  dsh.resolve('rejected')
  await pending
})

test('approval bridge withdraws the forwarded DSH request when the float answers first', async () => {
  const harness = setup()
  const caller = new AbortController()
  const request: Record<string, unknown> = { toolName: 'bash', reason: 'rm -rf /', signal: caller.signal }
  let downstreamAborted = false
  let downstreamSignal: AbortSignal | undefined
  const pending = harness.request(request, () => {
    downstreamSignal = request.signal as AbortSignal
    return new Promise((_resolve, reject) => {
      downstreamSignal?.addEventListener('abort', () => {
        downstreamAborted = true
        reject(new Error('the in-page approval was withdrawn'))
      }, { once: true })
    })
  })
  assert.notEqual(downstreamSignal, caller.signal, '下游看到的是桥可控的 signal')
  const view = harness.events.find((entry) => entry.event === 'native.approval')?.payload as { id: string }
  assert.equal(harness.bridge.resolve(view.id, 'allowed-once'), true)
  assert.equal(downstreamSignal?.aborted, true, '壳审批后下游（gateway 转发/页内审批卡）必须收到撤回')
  assert.equal(downstreamAborted, true)
  assert.equal(caller.signal.aborted, false, '不能把调用方自己的取消 signal 一并 abort')
  assert.equal(await pending, 'allowed-once')
  assert.equal(harness.bridge.list().length, 0)
  assert.equal(harness.bridge.resolve(view.id, 'rejected'), false, '结算后重复提交必须被拒绝')
})

test('approval bridge leaves the downstream signal untouched when the DSH side answers first', async () => {
  const harness = setup()
  const caller = new AbortController()
  const request: Record<string, unknown> = { toolName: 'bash', signal: caller.signal }
  const dsh = dshDeferred()
  let downstreamSignal: AbortSignal | undefined
  const pending = harness.request(request, () => {
    downstreamSignal = request.signal as AbortSignal
    return dsh.promise
  })
  dsh.resolve('rejected')
  assert.equal(await pending, 'rejected')
  assert.equal(downstreamSignal?.aborted, false, '页内先答时不能再撤回它')
  assert.equal(caller.signal.aborted, false)
  assert.equal(harness.bridge.list().length, 0)
})

test('approval bridge: both sides answer, the float outcome wins once and no duplicate event fires', async () => {
  const harness = setup()
  const dsh = dshDeferred()
  const pending = harness.request({ toolName: 'bash' }, () => dsh.promise)
  const view = harness.events.find((entry) => entry.event === 'native.approval')?.payload as { id: string }
  assert.equal(harness.bridge.resolve(view.id, 'rejected'), true)
  assert.equal(harness.bridge.resolve(view.id, 'allowed-once'), false, '重复提交被拒绝')
  dsh.resolve('allowed-once')
  assert.equal(await pending, 'rejected', '后到的页内答案不得覆盖已结算的壳答案')
  assert.equal(harness.events.filter((entry) => entry.event === 'native.approval.resolved').length, 1)
  assert.equal(harness.bridge.list().length, 0)
})

test('approval bridge forwards the caller abort to the downstream signal', async () => {
  const harness = setup()
  const caller = new AbortController()
  const request: Record<string, unknown> = { toolName: 'bash', signal: caller.signal }
  let downstreamAborted = false
  const pending = harness.request(request, () => new Promise((_resolve, reject) => {
    request.signal?.addEventListener('abort', () => {
      downstreamAborted = true
      reject(new Error('caller aborted'))
    }, { once: true })
  }))
  caller.abort(new Error('turn stopped'))
  assert.equal(downstreamAborted, true, '原 signal 的取消仍要透传到下游')
  assert.equal(harness.bridge.list().length, 0)
  assert.equal(await pending, 'unavailable')
})
