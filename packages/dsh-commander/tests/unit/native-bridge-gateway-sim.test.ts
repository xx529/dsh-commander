// 仿真 DSH gateway 的转发事件语义（api-remotes → api-gateway → 页内 PendingApproval/PendingQuestion）：
// - gateway 为每个 waterfall 请求建一个 pendingRemoteEvent，并把它转发给页内 Client；
// - 页内 Client 的卡片只在「本端作答」或「收到请求 signal abort 的 cancel」时消失；
// - gateway 只在 projectRemoteEventRequest(request).signal abort 时发 cancel。
// 这个仿真锁住 dsh-commander 桥修复所依赖的契约，不需要起完整 DSH Host。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createApprovalBridge } from '../../src/host/native/approval-bridge.ts'
import { createQuestionBridge } from '../../src/host/native/question-bridge.ts'

interface CardState { closed: boolean; cancelled: boolean }

function createGatewaySim() {
  let nextId = 0
  const pending = new Map<number, { reject: (reason: unknown) => void }>()
  const cards: CardState[] = []

  /** 模拟 api-remotes 的转发监听器 + gateway 的 pendingRemoteEvent + 页内卡片。 */
  function forward(request: { signal?: AbortSignal }): Promise<unknown> {
    const id = ++nextId
    return new Promise((resolve, reject) => {
      const card: CardState = { closed: false, cancelled: false }
      cards.push(card)
      const entry = { reject }
      pending.set(id, entry)
      const signal = request.signal
      const close = (): void => { card.closed = true; card.cancelled = true }
      const onAbort = (): void => {
        pending.delete(id)
        close()
        reject(signal?.reason ?? new Error('cancelled'))
      }
      if (signal?.aborted) onAbort()
      else signal?.addEventListener('abort', onAbort, { once: true })
      // 真实 gateway 由页内 Client 的 result 才 resolve；本仿真只走壳作答路径。
      void resolve
    })
  }

  return { forward, pending, cards }
}

test('gateway 仿真：壳审批后页内 PendingApproval 的转发事件被撤回、卡片关闭', async () => {
  let listener: ((request: unknown, next: () => unknown) => unknown) | null = null
  const events: string[] = []
  const bridge = createApprovalBridge({
    onRequest: (l) => { listener = l as never; return () => {} },
    emit: (event) => { events.push(event) },
    isShellFocused: () => true,
  })
  const gateway = createGatewaySim()
  const request: { toolName: string; signal?: AbortSignal } = { toolName: 'bash' }
  const pending = listener!(request, () => gateway.forward(request))
  const view = bridge.list()[0]
  assert.ok(view, '壳视图已广播')
  assert.equal(gateway.pending.size, 1, 'gateway 里有一个转发的 pending remote event')
  assert.equal(gateway.cards.length, 1)
  assert.equal(gateway.cards[0]?.closed, false)

  assert.equal(bridge.resolve(view.id, 'allowed-once'), true)
  assert.equal(await pending, 'allowed-once', '调用方拿到壳的审批结果')
  assert.equal(gateway.pending.size, 0, 'gateway 的 pending remote event 必须随壳结算消失')
  assert.equal(gateway.cards[0]?.closed, true, '页内审批卡必须关闭')
  assert.equal(gateway.cards[0]?.cancelled, true)
  assert.ok(events.includes('native.approval.resolved'))
})

test('gateway 仿真：壳问答后页内 PendingQuestion 的转发事件被撤回、卡片关闭', async () => {
  let listener: ((request: unknown, next: () => unknown) => unknown) | null = null
  const bridge = createQuestionBridge({
    onRequest: (l) => { listener = l as never; return () => {} },
    emit: () => {},
    isShellFocused: () => true,
    resolveContext: () => ({ sessionId: 'session-1' }),
  })
  const gateway = createGatewaySim()
  const request: Record<string, unknown> = {
    questions: [{ id: 'q1', question: 'P 级映射？', options: [{ label: '紧急 P0' }, { label: '普通 P2' }] }],
    agent: { id: 'session-1' },
  }
  const pending = listener!(request, () => gateway.forward(request))
  const view = bridge.list()[0] as { id: string } | undefined
  assert.ok(view)
  assert.equal(gateway.pending.size, 1)
  assert.equal(gateway.cards[0]?.closed, false)

  const answer = { answers: [{ id: 'q1', selected: ['紧急 P0'] }] }
  assert.deepEqual(bridge.resolve(view.id, answer), answer)
  assert.deepEqual(await pending, answer)
  assert.equal(gateway.pending.size, 0, 'gateway 的 pending remote event 必须随壳结算消失')
  assert.equal(gateway.cards[0]?.closed, true, '页内问题卡必须关闭')
})

test('gateway 仿真：页内先答时不会误撤回转发的请求，也不影响壳队列清空', async () => {
  let listener: ((request: unknown, next: () => unknown) => unknown) | null = null
  const bridge = createApprovalBridge({
    onRequest: (l) => { listener = l as never; return () => {} },
    emit: () => {},
    isShellFocused: () => true,
  })
  const gateway = createGatewaySim()
  let answered = false
  const request: { toolName: string; signal?: AbortSignal } = { toolName: 'bash' }
  const pending = listener!(request, () => {
    const answeredLater = new Promise<unknown>((resolve) => { setTimeout(() => { answered = true; resolve('rejected') }, 0) })
    return Promise.race([gateway.forward(request), answeredLater])
  })
  const view = bridge.list()[0]
  assert.equal(await pending, 'rejected')
  assert.equal(answered, true)
  assert.equal(view !== undefined, true)
  assert.equal(bridge.list().length, 0)
  assert.equal(gateway.cards[0]?.cancelled, false, '页内先答不应收到壳的撤回')
})
