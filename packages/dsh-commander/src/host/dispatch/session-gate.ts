// 派发前权威门禁（2026-12-29 方案 B）：不只看 task.status，还看 live Agent 与 next-turn inbox。
// 背景：review/queued 只代表任务态；session 可能仍在跑、或 auto-continue 的「继续」已在队列里。
// 此时重派会抢同一会话（auto-continue 还会 prepend 到队首）。
//
// 「已排程但尚未入队」的 auto-continue 定时器只在插件私有内存，Host 读不到；本方案用状态面兜底：
// 可恢复 turn/end 后任务保持 running + awaitingAutoContinue（不可派发），并在 auto-continue 入队后
// 由 inbox 检查继续拦住。这里不再为 recent turn/end 额外读整份会话事件（避免派发热路径的读放大）。
import type { AgentsService, CordisContext } from '../dsh-types.ts'
import type { StoreSet } from '../store/index.ts'

export interface DispatchSessionGateBlock {
  code: 'session_busy' | 'session_queued'
  message: string
}

export interface DispatchSessionGateInput {
  ctx: CordisContext
  stores: StoreSet
  sessionId: string
  now?: number
}

/**
 * 返回 undefined = 允许派发；否则给出拒绝 code/message。
 * 只检查 attach 目标会话（new 没有已存在会话可查）。
 */
export async function checkDispatchSessionGate(input: DispatchSessionGateInput): Promise<DispatchSessionGateBlock | undefined> {
  // stores 暂未用于本门禁（保留在输入形状里，便于以后加 task 级检查）。
  void input.stores
  const sessionId = input.sessionId
  if (sessionId === '') return undefined
  let agent: ReturnType<NonNullable<AgentsService['get']>> | undefined
  try {
    agent = (input.ctx.get('agents') as AgentsService | undefined)?.get?.(sessionId)
  } catch {
    agent = undefined
  }
  if (agent?.status === 'running') {
    return {
      code: 'session_busy',
      message: `会话 '${sessionId}' 仍有活跃回合（agent.status=running），不能重派；请等本轮结束，或用 commander_task_steer 补充指令`,
    }
  }
  const pending = (agent?.inbox?.nextTurn?.length ?? 0) + (agent?.inbox?.nextStep?.length ?? 0)
  if (pending > 0) {
    return {
      code: 'session_queued',
      message: `会话 '${sessionId}' 的 inbox 仍有 ${pending} 条排队输入（nextTurn/nextStep，含可能的自动继续），不能重派；请等队列清空后再试`,
    }
  }
  return undefined
}
