// 任务主会话的只读运行态（看板暂停按钮可见性用）。
//
// running 优先复用 task-runtime 已水合的 sessionLive/sessionRunning；
// queued/blocked 没有 runtime（runtime 只属于 running），这里按：
//   live    = sessions 服务是否仍持有该会话
//   running = 会话当前是否真的在执行回合（agents.status 优先；
//             无法确认时回退当前轮 turn/start|turn/end 边界，最后回退 work link 状态）
// 派生。只读、不改任务状态、不写存储。
import type { AgentsService, CordisContext, SessionEventLike } from '../dsh-types.ts'
import type { StoreSet } from '../store/index.ts'
import type { TaskRecord } from '../schema.ts'
import { isSessionLive, readSessionEvents } from '../session/session-records.ts'
import { roundStartAtOf, type TaskRoundRuntime } from './task-runtime.ts'

export interface TaskSessionState {
  /** 主会话是否仍挂在宿主 sessions 服务里。 */
  live: boolean
  /** 主会话当前是否仍在执行回合（中断/结束后为 false）。 */
  running: boolean
}

const eventTime = (event: SessionEventLike): number => (typeof event.time === 'number' && Number.isFinite(event.time) ? event.time : 0)

function agentStatusOf(ctx: CordisContext, sessionId: string): 'idle' | 'running' | undefined {
  try {
    const agents = ctx.get('agents') as AgentsService | undefined
    const status = agents?.get?.(sessionId)?.status
    return status === 'running' || status === 'idle' ? status : undefined
  } catch {
    return undefined
  }
}

/** 当前轮是否有打开的回合；known=false 表示事件里没有可判定的 turn 边界。 */
function turnBoundaryOf(events: readonly SessionEventLike[], roundStartAt: number): { known: boolean; open: boolean } {
  let lastStart = 0
  let lastEnd = 0
  let known = false
  for (const event of events) {
    if (eventTime(event) < roundStartAt) continue
    if (event.type === 'turn/start') {
      known = true
      lastStart = Math.max(lastStart, eventTime(event))
    } else if (event.type === 'turn/end') {
      known = true
      lastEnd = Math.max(lastEnd, eventTime(event))
    }
  }
  return { known, open: lastStart > lastEnd }
}

function workLinkStatusOf(stores: StoreSet, taskId: string, sessionId: string): string | undefined {
  try {
    const link = stores.sessions.list().find((item) => item.taskId === taskId && item.sessionId === sessionId && item.role === 'work')
    return link?.status
  } catch {
    return undefined
  }
}

function linkActiveOf(status: string | undefined): boolean {
  return status === 'running' || status === 'queued'
}

/**
 * 派生任务主会话的 live/running 状态；不适用于可暂停状态或无主会话时返回 undefined。
 * 旧 Host 不下发该字段，Client 缺省时按自身兼容规则处理。
 */
export async function resolveTaskSessionState(input: {
  ctx: CordisContext
  stores: StoreSet
  task: TaskRecord
  runtime?: TaskRoundRuntime | undefined
}): Promise<TaskSessionState | undefined> {
  const { task } = input
  if (!(task.status === 'running' || task.status === 'queued' || task.status === 'blocked')) return undefined
  const sessionId = task.primarySessionId ?? ''
  if (sessionId === '') return undefined
  if (task.status === 'running' && input.runtime !== undefined && input.runtime.round === (task.round ?? 1)) {
    return { live: input.runtime.sessionLive, running: input.runtime.sessionRunning }
  }
  let live = false
  try {
    live = await isSessionLive(input.ctx, sessionId)
  } catch {
    live = false
  }
  if (!live) return { live: false, running: false }
  const linkStatus = workLinkStatusOf(input.stores, task.id, sessionId)
  // blocked 默认 block 在停会话后已把 work link 收敛 idle（keepSession 保持 running/queued）；
  // cancel 返回后 agent/turn 状态可能还没收敛，先以 link 已停作为明确停止证据，避免暂停按钮闪现。
  if (task.status === 'blocked' && linkStatus !== undefined && !linkActiveOf(linkStatus)) {
    return { live: true, running: false }
  }
  const agentStatus = agentStatusOf(input.ctx, sessionId)
  if (agentStatus === 'running') return { live: true, running: true }
  if (agentStatus === 'idle') return { live: true, running: false }
  try {
    const events = await readSessionEvents(input.ctx, sessionId)
    const boundary = turnBoundaryOf(events, roundStartAtOf(input.stores, task))
    if (boundary.known) return { live: true, running: boundary.open }
  } catch {
    // 读不到事件：回退 link 状态
  }
  return { live: true, running: linkActiveOf(linkStatus) }
}
