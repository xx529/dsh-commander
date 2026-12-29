// 会话停止/消失后的任务状态兜底（2026-12-11 用户报告：手动停止会话后看板仍显示 running）。
//
// 正常路径：工作会话 turn/end → trigger/status 自动 running→review + reportPending。
// 断链：宿主重启、进程崩溃、会话被归档/停止但 turn/end 未送达时，Host 没有任何兜底，任务会
// 永久停在 running；而 running 又不可 dispatch（dispatch 只接受 draft/proposed/review），
// 形成「既不能跑也不能续派」的死角。
//
// 本模块只在**有证据会话已不再执行回合**时补一次与 turn/end 相同的迁移：
//   - 会话不 live；或
//   - 会话 live 但 Agent 明确 idle，且当前轮没有未结束的 turn。
// 目标固定为 review + reportPending（待验收 + 待报），与用户按停止/Esc 产生 turn/end 的现有语义一致。
// 补成功后投一条**专用通知**给指挥官（`session-stopped-notice.ts`，kind=`commander-task-session-stopped`）：
// 0.3.30 起对账刻意不发 `[session-reply]`（这一回合没有回复），但看板变「待报」而指挥官不知情是缺口。
// 通知面与状态面解耦：注入失败只记 onWarn，不影响已经完成的对账。
// 不做：自动取消（终态、通知下游依赖失效）、自动 blocked（blocked 当前无法直接续派）。
import type { AgentsService, CordisContext, SessionEventLike } from '../dsh-types.ts'
import type { StoreSet } from '../store/index.ts'
import type { TaskRecord } from '../schema.ts'
import type { SessionStoppedView } from './session-stopped-notice.ts'
import { isSessionLive, readSessionEvents } from '../session/session-records.ts'
import { roundStartAtOf } from '../query/task-runtime.ts'
import { transitionTask } from './state-machine.ts'

/** 刚进入 running 的卡先观察一个窗口，避免与 turn/start|turn/end 事件处理竞态。 */
export const SESSION_RECONCILE_GRACE_MS = 15_000
/** 会话 disposed 后等一拍再对账：让 turn/end 的正常处理先落库。 */
export const SESSION_RECONCILE_EVENT_DELAY_MS = 2_000
/** 宿主启动后等会话 resume/live 判定稳定，再对账一次。 */
export const SESSION_RECONCILE_STARTUP_DELAY_MS = 10_000
/** 周期兜底：只做低频兜底（错过 disposed 事件）；高频对账会误伤「机器 block 后 recoverTo=running」的既有语义。 */
export const SESSION_RECONCILE_INTERVAL_MS = 30 * 60_000

export type SessionReconcileReason = 'disposed' | 'startup' | 'periodic' | 'manual'

export interface SessionReconcileSummary {
  reviewed: string[]
  skipped: string[]
  failed: Array<{ taskId: string; message: string }>
}

interface AgentStatusView {
  available: boolean
  status?: 'idle' | 'running'
}

export interface SessionReconcileDeps {
  ctx: CordisContext
  stores: StoreSet
  now?: () => number
  /** 测试注入；默认 isSessionLive。 */
  isSessionLive?: (ctx: CordisContext, sessionId: string) => Promise<boolean>
  /** 测试注入；默认 readSessionEvents。 */
  readEvents?: (ctx: CordisContext, sessionId: string) => Promise<SessionEventLike[]>
  /** 测试注入；默认读 ctx.agents。 */
  agentStatus?: (sessionId: string) => AgentStatusView
  graceMs?: number
  onTaskChanged?: (task: TaskRecord) => void
  onWarn?: (message: string) => void
  /**
   * 对账成功（真发生 running→review + reportPending）后给指挥官投一条专用通知。
   * 每张卡每次停止只调用一次；缺省不注入（纯状态对账）。抛错只记 onWarn，不回滚对账。
   */
  notifyStopped?: (view: SessionStoppedView) => Promise<void> | void
}

const eventTime = (event: SessionEventLike): number => (typeof event.time === 'number' && Number.isFinite(event.time) ? event.time : 0)

function defaultAgentStatusOf(ctx: CordisContext, sessionId: string): AgentStatusView {
  try {
    const agents = ctx.get('agents') as AgentsService | undefined
    if (agents?.get === undefined) return { available: false }
    const agent = agents.get(sessionId)
    return { available: true, ...(agent?.status !== undefined ? { status: agent.status } : {}) }
  } catch {
    return { available: false }
  }
}

/** 当前轮最后一个 turn 边界：open = 有 turn/start 但之后没有 turn/end。 */
function turnBoundaryOf(events: readonly SessionEventLike[], roundStartAt: number): { known: boolean; open: boolean } {
  let lastStart = 0
  let lastEnd = 0
  let known = false
  for (const event of events) {
    const at = eventTime(event)
    if (at < roundStartAt) continue
    if (event.type === 'turn/start') {
      known = true
      lastStart = Math.max(lastStart, at)
    } else if (event.type === 'turn/end') {
      known = true
      lastEnd = Math.max(lastEnd, at)
    }
  }
  return { known, open: lastStart > lastEnd }
}

/**
 * 判断一张 running 卡是否还真的在跑；只有确认「会话已停止/空闲」才返回 true。
 * 读不到事件且会话 live 时保守跳过（宁可晚一点，也不误把正在跑的卡推到待验收）。
 */
async function sessionLooksStopped(deps: SessionReconcileDeps, task: TaskRecord, sessionId: string): Promise<boolean> {
  const isLive = deps.isSessionLive ?? isSessionLive
  const readEvents = deps.readEvents ?? readSessionEvents
  let live = false
  try {
    live = await isLive(deps.ctx, sessionId)
  } catch {
    // 读不到 live 状态时不能断定会话已停止：保守跳过，等下一次对账。
    return false
  }
  const agent = (deps.agentStatus ?? ((id: string) => defaultAgentStatusOf(deps.ctx, id)))(sessionId)
  if (agent.status === 'running') return false
  // 会话不 live：它不可能再产生 turn/end，无需读完整事件日志。
  if (!live) return true
  let events: SessionEventLike[] = []
  let eventsReadable = true
  try {
    events = await readEvents(deps.ctx, sessionId)
  } catch {
    events = []
    eventsReadable = false
  }
  const boundary = turnBoundaryOf(events, roundStartAtOf(deps.stores, task))
  if (live) {
    // live + 明确 idle：只有「当前轮没有打开的 turn」才算停止。打开着 turn 但 Agent 已 idle
    // 可能是 turn/end 正在落库的瞬间，等下一个对账窗口再判断。
    if (!eventsReadable) return false
    if (!boundary.known) return false
    if (boundary.open) return false
    return true
  }
  // 会话已经不在 live：不管 turn 是否打开，它都不可能再产生事件。
  return true
}

/**
 * 对一张 running 卡做一次对账；已不是 running/未过宽限窗口时跳过。
 * 成功 = 已补成 review + reportPending（或发现已经是 review 的幂等结果）。
 */
export async function reconcileRunningTask(
  deps: SessionReconcileDeps,
  taskId: string,
  reason: SessionReconcileReason = 'manual',
): Promise<{ outcome: 'reviewed' | 'skipped' | 'failed'; message?: string }> {
  const task = deps.stores.tasks.get(taskId)
  if (task === undefined || task.status !== 'running') return { outcome: 'skipped' }
  // 恢复中子态由 auto-continue watchdog 负责；这里不要抢先补 review（否则 watchdog/通知丢失）。
  if (task.awaitingAutoContinue !== undefined) return { outcome: 'skipped' }
  const sessionId = task.primarySessionId ?? ''
  if (sessionId === '') return { outcome: 'skipped' }
  const now = deps.now ?? (() => Date.now())
  const at = now()
  const since = task.statusEnteredAt ?? task.updatedAt ?? task.lastActivityAt ?? 0
  const grace = deps.graceMs ?? SESSION_RECONCILE_GRACE_MS
  if (at - since < grace) return { outcome: 'skipped' }
  let stopped = false
  try {
    stopped = await sessionLooksStopped(deps, task, sessionId)
  } catch (error) {
    return { outcome: 'failed', message: String((error as Error)?.message ?? error).slice(0, 300) }
  }
  if (!stopped) return { outcome: 'skipped' }

  const transition = await transitionTask(
    { stores: deps.stores, now: () => at, ...(deps.onTaskChanged !== undefined ? { onTaskChanged: deps.onTaskChanged } : {}) },
    {
      taskId,
      to: 'review',
      actor: 'host_turn',
      timelineText: '工作会话已停止（未收到回合结束事件），自动进入待验收（待报告）',
      timelineExtra: { actor: 'host', changes: [{ field: 'status', before: 'running', after: 'review' }] },
      mutate: (_current, changedAt) => ({ reportPending: { since: changedAt, ...(sessionId !== '' ? { sessionId } : {}) } }),
    },
  )
  if (!transition.ok) {
    return { outcome: 'failed', message: `${transition.code}: ${transition.message}` }
  }
  // link 收敛到 idle：与 turn/end 路径一致，避免看板/详情继续把会话显示成 running。
  const link = deps.stores.sessions.list().find((item) => item.taskId === taskId && item.sessionId === sessionId && item.role === 'work')
  if (link !== undefined && link.status !== 'idle') {
    try {
      await deps.stores.sessions.patch(link.workspaceId, link.sessionId, (current) => ({ ...current, status: 'idle' }))
    } catch (error) {
      deps.onWarn?.(`[commander] session link idle patch failed for ${sessionId}: ${String((error as Error)?.message ?? error)}`)
    }
  }
  // 通知面：只在真正补成 review 之后投一次（状态迁移是唯一闸门；进程内 notifier 再做一层去重）。
  if (deps.notifyStopped !== undefined) {
    const latest = deps.stores.tasks.get(taskId) ?? task
    let events: SessionEventLike[] = []
    try {
      events = await (deps.readEvents ?? readSessionEvents)(deps.ctx, sessionId)
    } catch {
      events = []
    }
    try {
      await deps.notifyStopped({
        task: latest,
        sessionId,
        reason,
        at,
        events,
        roundStartAt: roundStartAtOf(deps.stores, latest),
      })
    } catch (error) {
      deps.onWarn?.(`[commander] session reconcile notice failed for ${taskId}: ${String((error as Error)?.message ?? error)}`)
    }
  }
  return { outcome: 'reviewed' }
}

/** 对所有 running 卡对账一次（启动/周期/显式调用）。单张失败不影响其它卡。 */
export async function reconcileRunningTasks(
  deps: SessionReconcileDeps,
  reason: SessionReconcileReason = 'manual',
  taskIds?: readonly string[],
): Promise<SessionReconcileSummary> {
  const summary: SessionReconcileSummary = { reviewed: [], skipped: [], failed: [] }
  const tasks = taskIds !== undefined
    ? taskIds.map((id) => deps.stores.tasks.get(id)).filter((task): task is TaskRecord => task !== undefined)
    : deps.stores.tasks.list().filter((task) => task.status === 'running')
  for (const task of tasks) {
    if (task.status !== 'running') {
      summary.skipped.push(task.id)
      continue
    }
    try {
      const result = await reconcileRunningTask(deps, task.id, reason)
      if (result.outcome === 'reviewed') summary.reviewed.push(task.id)
      else if (result.outcome === 'failed') {
        const message = result.message ?? 'unknown'
        summary.failed.push({ taskId: task.id, message })
        deps.onWarn?.(`[commander] session reconcile failed for ${task.id}: ${message}`)
      } else summary.skipped.push(task.id)
    } catch (error) {
      const message = String((error as Error)?.message ?? error).slice(0, 300)
      summary.failed.push({ taskId: task.id, message })
      deps.onWarn?.(`[commander] session reconcile failed for ${task.id}: ${message}`)
    }
  }
  return summary
}

export interface SessionReconcilerOptions extends SessionReconcileDeps {
  eventDelayMs?: number
  startupDelayMs?: number
  intervalMs?: number
}

export interface SessionReconciler {
  /** 订阅 session/agent disposed + 启动/周期对账；返回 disposer。 */
  attach(): () => void
  /** 立即对账全部 running 卡。 */
  reconcileNow(reason?: SessionReconcileReason): Promise<SessionReconcileSummary>
  /** 对账某一会话关联的 running 卡（disposed 事件用）。 */
  reconcileSession(sessionId: string, reason?: SessionReconcileReason): Promise<SessionReconcileSummary>
  dispose(): void
}

function sessionIdOfEvent(value: unknown): string | undefined {
  if (typeof value === 'string') return value !== '' ? value : undefined
  if (typeof value !== 'object' || value === null) return undefined
  const record = value as { id?: unknown; session?: { id?: unknown; header?: { id?: unknown } } }
  if (typeof record.session?.id === 'string' && record.session.id !== '') return record.session.id
  if (typeof record.session?.header?.id === 'string' && record.session.header.id !== '') return record.session.header.id
  if (typeof record.id === 'string' && record.id !== '') return record.id
  return undefined
}

/** 创建对账器：disposed 事件即时补、启动补一次、周期兜底；定时器全部 unref，测试/卸载可 dispose。 */
export function createSessionReconciler(options: SessionReconcilerOptions): SessionReconciler {
  const deps: SessionReconcileDeps = options
  const eventDelayMs = options.eventDelayMs ?? SESSION_RECONCILE_EVENT_DELAY_MS
  const startupDelayMs = options.startupDelayMs ?? SESSION_RECONCILE_STARTUP_DELAY_MS
  const intervalMs = options.intervalMs ?? SESSION_RECONCILE_INTERVAL_MS
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const inFlight = new Set<string>()
  let attached = false
  let disposed = false
  let disposers: Array<() => void> = []
  let interval: ReturnType<typeof setInterval> | undefined
  let startup: ReturnType<typeof setTimeout> | undefined

  const unref = (timer: ReturnType<typeof setTimeout> | ReturnType<typeof setInterval> | undefined): void => {
    ;(timer as unknown as { unref?: () => void } | undefined)?.unref?.()
  }

  const runFor = async (taskIds: readonly string[], reason: SessionReconcileReason): Promise<SessionReconcileSummary> => {
    if (disposed) return { reviewed: [], skipped: [], failed: [] }
    // 空数组 = 对账全部 running 卡（reconcileNow/startup/periodic）；调用方要限定范围就传非空 id。
    const targetIds = taskIds.length > 0
      ? taskIds
      : deps.stores.tasks.list().filter((task) => task.status === 'running').map((task) => task.id)
    const pending = targetIds.filter((id) => !inFlight.has(id))
    if (pending.length === 0) return { reviewed: [], skipped: targetIds.slice(), failed: [] }
    for (const id of pending) inFlight.add(id)
    try {
      return await reconcileRunningTasks(deps, reason, pending)
    } finally {
      for (const id of pending) inFlight.delete(id)
    }
  }

  const scheduleSession = (sessionId: string): void => {
    if (disposed) return
    // 没有 running 任务绑定该会话就不排 timer，避免为每个普通会话 disposed 都建定时器。
    const bound = deps.stores.tasks.list().some((task) => task.status === 'running' && task.primarySessionId === sessionId)
    if (!bound) return
    const existing = timers.get(sessionId)
    if (existing !== undefined) clearTimeout(existing)
    const timer = setTimeout(() => {
      timers.delete(sessionId)
      if (disposed) return
      const ids = deps.stores.tasks.list()
        .filter((task) => task.status === 'running' && task.primarySessionId === sessionId)
        .map((task) => task.id)
      if (ids.length === 0) return
      void runFor(ids, 'disposed')
        .catch((error: unknown) => deps.onWarn?.(`[commander] session reconcile failed: ${String((error as Error)?.message ?? error)}`))
    }, eventDelayMs)
    unref(timer)
    timers.set(sessionId, timer)
  }

  return {
    attach() {
      if (attached || disposed) return () => undefined
      attached = true
      const onDisposed = (...args: unknown[]): void => {
        const sessionId = sessionIdOfEvent(args[0])
        if (sessionId !== undefined) scheduleSession(sessionId)
      }
      disposers = [
        deps.ctx.on('session/disposed', onDisposed),
        deps.ctx.on('agent/disposed', onDisposed),
      ].filter((disposer): disposer is () => void => typeof disposer === 'function')
      if (startupDelayMs >= 0) {
        startup = setTimeout(() => {
          startup = undefined
          void runFor([], 'startup').catch((error: unknown) => deps.onWarn?.(`[commander] session startup reconcile failed: ${String((error as Error)?.message ?? error)}`))
        }, startupDelayMs)
        unref(startup)
      }
      if (intervalMs > 0) {
        interval = setInterval(() => {
          void runFor([], 'periodic').catch((error: unknown) => deps.onWarn?.(`[commander] session periodic reconcile failed: ${String((error as Error)?.message ?? error)}`))
        }, intervalMs)
        unref(interval)
      }
      return () => { this.dispose() }
    },
    async reconcileNow(reason: SessionReconcileReason = 'manual') {
      return runFor([], reason)
    },
    async reconcileSession(sessionId: string, reason: SessionReconcileReason = 'manual') {
      const ids = deps.stores.tasks.list()
        .filter((task) => task.status === 'running' && task.primarySessionId === sessionId)
        .map((task) => task.id)
      if (ids.length === 0) return { reviewed: [], skipped: [], failed: [] }
      return runFor(ids, reason)
    },
    dispose() {
      disposed = true
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
      if (startup !== undefined) clearTimeout(startup)
      startup = undefined
      if (interval !== undefined) clearInterval(interval)
      interval = undefined
      for (const disposer of disposers) {
        try { disposer() } catch { /* disposer 幂等 */ }
      }
      disposers = []
      inFlight.clear()
    },
  }
}
