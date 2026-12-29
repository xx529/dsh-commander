// 修复前后对照（可复跑）：
//   BEFORE = 旧桥：next() 拿到 DSH 转发 promise 后只做 Promise.race，壳先答时从不 abort 下游 signal。
//   AFTER  = 新桥：createQuestionBridge/createApprovalBridge，壳结算时撤回下游 signal。
// 仿真的是 DSH api-remotes → api-gateway 的 pendingRemoteEvent：只在 request.signal abort 时 cancel 并关闭页内卡片。
// 运行：node --experimental-strip-types docs/validation/shell-resolve-ghost-card-2026-12-29/evidence/before-after-gateway-sim.mjs
import { createQuestionBridge } from '../../../../packages/dsh-commander/src/host/native/question-bridge.ts'
import { createApprovalBridge } from '../../../../packages/dsh-commander/src/host/native/approval-bridge.ts'

function gatewaySim() {
  let seq = 0
  const pending = new Map()
  const cards = []
  function forward(request) {
    const id = ++seq
    return new Promise((resolve, reject) => {
      const card = { closed: false }
      cards.push(card)
      pending.set(id, { reject })
      const signal = request.signal
      const onAbort = () => {
        pending.delete(id)
        card.closed = true
        reject(signal?.reason ?? new Error('cancelled'))
      }
      if (signal?.aborted) onAbort()
      else signal?.addEventListener('abort', onAbort, { once: true })
    })
  }
  return { forward, pending, cards }
}

const out = {}

// ---- BEFORE: 旧问答桥（只 race，不撤回）
{
  const gw = gatewaySim()
  const request = { questions: [{ id: 'q1', question: 'P 级映射？', options: [{ label: '紧急 P0' }] }], agent: { id: 's1' } }
  let resolveFloat
  const float = new Promise((r) => { resolveFloat = r })
  const dsh = gw.forward(request)
  const raced = Promise.race([dsh, float]).catch(() => null)
  resolveFloat({ answers: [{ id: 'q1', selected: ['紧急 P0'] }] })
  await raced
  await new Promise((r) => setTimeout(r, 0))
  out.beforeQuestion = { gatewayPending: gw.pending.size, cardClosed: gw.cards[0]?.closed ?? null }
}

// ---- AFTER: 新问答桥（通过真实 bridge）
{
  let listener = null
  const bridge = createQuestionBridge({ onRequest: (l) => { listener = l; return () => {} }, emit: () => {}, isShellFocused: () => true, resolveContext: () => ({ sessionId: 's1' }) })
  const gw = gatewaySim()
  const request = { questions: [{ id: 'q1', question: 'P 级映射？', options: [{ label: '紧急 P0' }] }], agent: { id: 's1' } }
  const raced = listener(request, () => gw.forward(request))
  const view = bridge.list()[0]
  bridge.resolve(view.id, { answers: [{ id: 'q1', selected: ['紧急 P0'] }] })
  await raced
  out.afterQuestion = { gatewayPending: gw.pending.size, cardClosed: gw.cards[0]?.closed ?? null }
  bridge.dispose()
}

// ---- BEFORE: 旧审批桥
{
  const gw = gatewaySim()
  const request = { toolName: 'bash', reason: 'rm -rf /' }
  let resolveFloat
  const float = new Promise((r) => { resolveFloat = r })
  const dsh = gw.forward(request)
  const raced = Promise.race([dsh, float]).catch(() => null)
  resolveFloat('allowed-once')
  await raced
  await new Promise((r) => setTimeout(r, 0))
  out.beforeApproval = { gatewayPending: gw.pending.size, cardClosed: gw.cards[0]?.closed ?? null }
}

// ---- AFTER: 新审批桥
{
  let listener = null
  const bridge = createApprovalBridge({ onRequest: (l) => { listener = l; return () => {} }, emit: () => {}, isShellFocused: () => true })
  const gw = gatewaySim()
  const request = { toolName: 'bash', reason: 'rm -rf /' }
  const raced = listener(request, () => gw.forward(request))
  const view = bridge.list()[0]
  bridge.resolve(view.id, 'allowed-once')
  await raced
  out.afterApproval = { gatewayPending: gw.pending.size, cardClosed: gw.cards[0]?.closed ?? null }
  bridge.dispose()
}

console.log(JSON.stringify(out, null, 2))
const pass = out.beforeQuestion.gatewayPending === 1 && out.beforeQuestion.cardClosed === false
  && out.afterQuestion.gatewayPending === 0 && out.afterQuestion.cardClosed === true
  && out.beforeApproval.gatewayPending === 1 && out.beforeApproval.cardClosed === false
  && out.afterApproval.gatewayPending === 0 && out.afterApproval.cardClosed === true
console.log(pass ? 'BEFORE/AFTER PASS' : 'BEFORE/AFTER FAIL')
process.exit(pass ? 0 : 1)
