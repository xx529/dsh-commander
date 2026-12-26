// 当前轮运行统计（看板卡片「已运行 X · N 步」与「补投回报」可见性）。
//
// 口径与数据来源：
// - 轮次 = task.round（派发写入）；轮起点优先取该轮 dispatch.createdAt，缺省 task.createdAt。
// - 步数 = 当前轮内 `step/start` 事件条数（跨该轮的全部 turn；与 trace 的「turn · step」不是同一口径）。
// - 会话是否仍在跑 = 当前轮最后一次 `turn/start` 晚于最后一次 `turn/end`，并用 sessions 服务是否仍持有
//   live Session 交叉校验（重启/被停掉的会话不能只凭任务状态猜）。
// - 时长由 Client 从 startedAt 自增；endedAt 存在时冻结。Host 只负责给出可信起点/终点与步数。
import type { CordisContext, SessionEventLike } from '../dsh-types.ts'
import type { StoreSet } from '../store/index.ts'
import type { TaskRecord } from '../schema.ts'
import { isSessionLive, readSessionEvents } from '../session/session-records.ts'
import { findWorkLink } from '../trigger/status.ts'
import {
  ACTIVITY_ERROR_SESSION_STOPPED,
  ACTIVITY_ERROR_TURN_ENDED,
  ACTIVITY_RECENT_LIMIT,
  applyToolResult,
  closeRunningTools,
  emptyActivity,
  foldRoundActivity,
  refreshActivityPhase,
  toolActivityFromCall,
  type TaskRoundActivity,
} from './tool-activity.ts'

/** 卡片可消费的当前轮运行视图（字段均为加法；旧 Client 忽略）。 */
export interface TaskRoundRuntime {
  /** 快照里的任务轮次，用于丢弃跨轮旧数据。 */
  round: number
  /** 轮起点（该轮首个 turn/start；没有回合事件时退化为 dispatch/createdAt）。 */
  startedAt: number
  /** 回合结束/会话不再存活时的冻结时间；仍在跑时缺省。 */
  endedAt?: number
  /** Host 侧计算的已运行毫秒（Client 仍以 startedAt/endedAt 自增）。 */
  elapsedMs: number
  /** 当前轮累计 `step/start` 条数。 */
  steps: number
  /** 当前轮最后一个回合是否仍在执行（无事件时以 turnStateKnown=false 表示未知）。 */
  sessionRunning: boolean
  /** 主会话当前是否仍挂在宿主的 sessions 服务里（重启/停止后为 false）。 */
  sessionLive: boolean
  /** 是否从事件确认过回合状态；false 时 Client 不显示「补投回报」。 */
  turnStateKnown: boolean
  /** 当前轮实时活动（工具调用 / 思考中）；可选，旧 Client 忽略。 */
  activity?: TaskRoundActivity
}

export interface TaskRuntimeTracker {
  /** 同步读取已水合的统计；无状态返回 undefined。 */
  get(taskId: string): TaskRoundRuntime | undefined
  /** 快照/首次事件时水合，并刷新 live 状态；非 running 任务直接清空。 */
  ensure(task: TaskRecord): Promise<TaskRoundRuntime | undefined>
  /** 处理 session/event；消费回合、工具与助手事件。 */
  handleEvent(sessionId: string, event: SessionEventLike): Promise<void>
  subscribe(): () => void
  dispose(): void
}

interface RuntimeState extends TaskRoundRuntime {
  /** 运行中任务始终持有活动对象（空活动也可读）。 */
  activity: TaskRoundActivity
  roundStartAt: number
  /** 已水合事件的最后 seq / time，避免同一事件在水合后再计一次 step。 */
  lastSeq: number
  lastEventAt: number
}

interface RuntimeDeps {
  ctx: CordisContext
  stores: StoreSet
  now?: () => number
  /** 统计变化后通知看板（Host 广播 task.updated 的轻量子集）。 */
  onRuntime?: (taskId: string) => void
  /** 测试注入：默认 isSessionLive/readSessionEvents。 */
  sessionLive?: (ctx: CordisContext, sessionId: string) => Promise<boolean>
  readEvents?: (ctx: CordisContext, sessionId: string) => Promise<SessionEventLike[]>
  /** 测试注入：工具事件合并推送的定时器（默认全局 setTimeout）。 */
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

/** 工具事件合并窗口：同一任务在一个窗口内最多推一次整行。 */
export const RUNTIME_NOTIFY_WINDOW_MS = 150

/** 活动折叠需要的事件集合（步骤事件也推进 lastEventAt，用于「多久没动静」判断）。 */
const RUNTIME_EVENT_TYPES = new Set(['turn/start', 'step/start', 'turn/end', 'tool/call', 'tool/result', 'assistant/message'])

const eventTime = (event: SessionEventLike): number => (typeof event.time === 'number' && Number.isFinite(event.time) ? event.time : 0)
const eventSeq = (event: SessionEventLike): number => (typeof event.seq === 'number' && Number.isFinite(event.seq) ? event.seq : 0)

/** 当前轮起点：优先本轮 dispatch，其次任务创建时间。 */
export function roundStartAtOf(stores: StoreSet, task: TaskRecord): number {
  const round = task.round ?? 1
  const matched = stores.dispatches.listByTask(task.id)
    .filter((dispatch) => dispatch.taskId === task.id && (dispatch.round ?? 1) === round)
    .sort((left, right) => (right.createdAt ?? 0) - (left.createdAt ?? 0))
  const current = matched[0]
  if (current !== undefined && typeof current.createdAt === 'number' && Number.isFinite(current.createdAt) && current.createdAt > 0) {
    return current.createdAt
  }
  return task.createdAt
}

interface ComputedRuntime {
  startedAt: number
  endedAt?: number
  steps: number
  sessionRunning: boolean
  sessionLive: boolean
  turnStateKnown: boolean
  lastSeq: number
  lastEventAt: number
  activity: TaskRoundActivity
}

/** 从完整事件日志折出当前轮统计（纯函数，便于单测）。 */
export function computeRoundRuntime(input: {
  events: readonly SessionEventLike[]
  roundStartAt: number
  sessionLive: boolean
  now: number
  lastActivityAt?: number
}): ComputedRuntime {
  const relevant = input.events
    .filter((event) => RUNTIME_EVENT_TYPES.has(event.type ?? '') && eventTime(event) >= input.roundStartAt)
    .sort((left, right) => eventTime(left) - eventTime(right) || eventSeq(left) - eventSeq(right))
  let startedAt = 0
  let lastStartAt = 0
  let lastEndAt = 0
  let steps = 0
  let turnStateKnown = false
  let lastSeq = 0
  let lastEventAt = 0
  for (const event of relevant) {
    const at = eventTime(event)
    lastSeq = Math.max(lastSeq, eventSeq(event))
    lastEventAt = Math.max(lastEventAt, at)
    if (event.type === 'turn/start') {
      turnStateKnown = true
      lastStartAt = Math.max(lastStartAt, at)
      if (startedAt === 0) startedAt = at
    } else if (event.type === 'turn/end') {
      turnStateKnown = true
      lastEndAt = Math.max(lastEndAt, at)
    } else if (event.type === 'step/start') {
      steps += 1
    }
  }
  const runningFromEvents = lastStartAt > lastEndAt
  const sessionRunning = input.sessionLive && runningFromEvents
  let endedAt: number | undefined
  if (!sessionRunning) {
    if (lastEndAt > 0) endedAt = lastEndAt
    else if (!input.sessionLive) endedAt = Math.max(input.lastActivityAt ?? 0, startedAt || input.roundStartAt, input.roundStartAt)
    else endedAt = input.now
  }
  return {
    startedAt: startedAt > 0 ? startedAt : input.roundStartAt,
    ...(endedAt !== undefined ? { endedAt } : {}),
    steps,
    sessionRunning,
    sessionLive: input.sessionLive,
    turnStateKnown,
    lastSeq,
    lastEventAt,
    activity: foldRoundActivity({
      events: input.events,
      roundStartAt: input.roundStartAt,
      sessionRunning,
      sessionLive: input.sessionLive,
      turnStateKnown,
    }),
  }
}

function viewOf(state: RuntimeState, now: number): TaskRoundRuntime {
  const elapsedMs = Math.max(0, (state.endedAt ?? now) - state.startedAt)
  return {
    round: state.round,
    startedAt: state.startedAt,
    ...(state.endedAt !== undefined ? { endedAt: state.endedAt } : {}),
    elapsedMs,
    steps: state.steps,
    sessionRunning: state.sessionRunning,
    sessionLive: state.sessionLive,
    turnStateKnown: state.turnStateKnown,
    activity: state.activity,
  }
}

/**
 * 会话事件驱动的运行时跟踪器。
 *
 * 每个 running 任务首次被快照/事件触及时读一次完整日志水合；之后按 turn/step 事件增量更新并广播。
 * 进程重启后由下一次快照的 ensure() 重新水合（不依赖内存里是否见过 turn/start）。
 */
export function createTaskRuntimeTracker(deps: RuntimeDeps): TaskRuntimeTracker {
  const now = deps.now ?? (() => Date.now())
  const sessionLive = deps.sessionLive ?? isSessionLive
  const readEvents = deps.readEvents ?? readSessionEvents
  const states = new Map<string, RuntimeState>()
  const hydrating = new Map<string, Promise<RuntimeState | undefined>>()

  const hydrate = async (task: TaskRecord): Promise<RuntimeState | undefined> => {
    if (task.status !== 'running' || (task.primarySessionId ?? '') === '') {
      states.delete(task.id)
      return undefined
    }
    const round = task.round ?? 1
    const roundStartAt = roundStartAtOf(deps.stores, task)
    const sessionId = task.primarySessionId ?? ''
    const at = now()
    let events: SessionEventLike[] = []
    let live = false
    try {
      [events, live] = await Promise.all([readEvents(deps.ctx, sessionId), sessionLive(deps.ctx, sessionId)])
    } catch {
      // 读日志/会话服务失败：本轮按未知处理，不显示补投；卡片仍可显示 0 步。
      events = []
      live = false
    }
    const computed = computeRoundRuntime({
      events,
      roundStartAt,
      sessionLive: live,
      now: at,
      ...(task.lastActivityAt !== undefined ? { lastActivityAt: task.lastActivityAt } : {}),
    })
    const state: RuntimeState = {
      round,
      startedAt: computed.startedAt,
      ...(computed.endedAt !== undefined ? { endedAt: computed.endedAt } : {}),
      elapsedMs: Math.max(0, (computed.endedAt ?? at) - computed.startedAt),
      steps: computed.steps,
      sessionRunning: computed.sessionRunning,
      sessionLive: live,
      turnStateKnown: computed.turnStateKnown,
      roundStartAt,
      lastSeq: computed.lastSeq,
      lastEventAt: computed.lastEventAt,
      activity: computed.activity,
    }
    states.set(task.id, state)
    return state
  }

  const ensure = async (task: TaskRecord): Promise<TaskRoundRuntime | undefined> => {
    if (task.status !== 'running' || (task.primarySessionId ?? '') === '') {
      states.delete(task.id)
      return undefined
    }
    const round = task.round ?? 1
    let state = states.get(task.id)
    if (state === undefined || state.round !== round) {
      const key = `${task.id}:${String(round)}`
      let pending = hydrating.get(key)
      if (pending === undefined) {
        pending = hydrate(task).finally(() => { hydrating.delete(key) })
        hydrating.set(key, pending)
      }
      state = await pending
      if (state === undefined) return undefined
    }
    // 每次快照都复核 live：宿主重启/会话被停掉时内存事件不会重放。
    let live = false
    try {
      live = await sessionLive(deps.ctx, task.primarySessionId ?? '')
    } catch {
      live = false
    }
    state.sessionLive = live
    if (!live && state.sessionRunning) {
      state.sessionRunning = false
      state.endedAt = Math.max(state.startedAt, task.lastActivityAt ?? now())
    }
    // 会话停止时把仍在 running 的工具标失败；重新 live 不会把失败的调用翻回成功。
    if (!live) closeRunningTools(state.activity, ACTIVITY_ERROR_SESSION_STOPPED)
    refreshActivityPhase(state.activity, {
      sessionRunning: state.sessionRunning,
      sessionLive: live,
      turnStateKnown: state.turnStateKnown,
    })
    const at = now()
    return viewOf(state, at)
  }

  // 工具事件合并推送：turn/step/assistant 保持即时，tool/call|tool/result 走 150ms 尾随窗口，
  // 避免并行工具批次把看板整页重渲染很多次。
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number): unknown => setTimeout(fn, ms))
  const clearTimer = deps.clearTimer ?? ((handle: unknown): void => { clearTimeout(handle as ReturnType<typeof setTimeout>) })
  const pendingNotify = new Set<string>()
  let notifyTimer: unknown
  let notifyTimerActive = false
  let disposed = false
  const flushNotify = (): void => {
    if (notifyTimerActive) {
      notifyTimerActive = false
      notifyTimer = undefined
    }
    if (pendingNotify.size === 0) return
    const ids = [...pendingNotify]
    pendingNotify.clear()
    for (const taskId of ids) deps.onRuntime?.(taskId)
  }
  const scheduleNotify = (taskId: string): void => {
    if (disposed) return
    pendingNotify.add(taskId)
    if (notifyTimerActive) return
    notifyTimerActive = true
    notifyTimer = setTimer(flushNotify, RUNTIME_NOTIFY_WINDOW_MS)
  }

  // 同一会话的事件串行处理：tool/call 与 tool/result 的匹配不能被 ensure 的异步读状态打乱。
  const queues = new Map<string, Promise<void>>()
  const enqueue = (sessionId: string, event: SessionEventLike): Promise<void> => {
    const previous = queues.get(sessionId) ?? Promise.resolve()
    const next = previous.then(
      () => handleEventNow(sessionId, event),
      () => handleEventNow(sessionId, event),
    )
    const tracked = next.catch(() => undefined)
    queues.set(sessionId, tracked)
    void tracked.finally(() => {
      if (queues.get(sessionId) === tracked) queues.delete(sessionId)
    })
    return next
  }

  const handleEventNow = async (sessionId: string, event: SessionEventLike): Promise<void> => {
    const type = event.type ?? ''
    if (!RUNTIME_EVENT_TYPES.has(type)) return
    const found = findWorkLink(deps.stores, sessionId)
    if (found === undefined) return
    const task = deps.stores.tasks.get(found.taskId)
    if (task === undefined) return
    const ensured = await ensure(task)
    if (ensured === undefined) return
    const state = states.get(task.id)
    if (state === undefined) return
    const seq = eventSeq(event)
    const at = eventTime(event) || now()
    // 水合时已经把这条事件算进去时跳过，避免 step / tool 重复计数。
    if (seq > 0 && seq <= state.lastSeq) return
    if (seq === 0 && at <= state.lastEventAt) return
    if (seq > 0) state.lastSeq = seq
    state.lastEventAt = Math.max(state.lastEventAt, at)
    const activity = state.activity
    if (type === 'turn/start') {
      state.sessionRunning = true
      state.sessionLive = true
      delete state.endedAt
      state.startedAt = state.startedAt > 0 ? Math.min(state.startedAt, at) : at
      activity.turnStartedAt = Math.max(activity.turnStartedAt ?? 0, at)
    } else if (type === 'step/start') {
      if (state.sessionRunning) state.steps += 1
    } else if (type === 'turn/end') {
      state.sessionRunning = false
      state.endedAt = at
      if (activity.phase !== 'ended') closeRunningTools(activity, ACTIVITY_ERROR_TURN_ENDED)
    } else if (type === 'tool/call') {
      const entry = toolActivityFromCall(event)
      activity.toolCalls += 1
      activity.recent.unshift(entry)
      if (activity.recent.length > ACTIVITY_RECENT_LIMIT) activity.recent.length = ACTIVITY_RECENT_LIMIT
    } else if (type === 'tool/result') {
      applyToolResult(activity, event)
    } else if (type === 'assistant/message') {
      activity.lastReplyAt = at
    }
    activity.lastEventAt = Math.max(activity.lastEventAt ?? 0, at)
    refreshActivityPhase(activity, {
      sessionRunning: state.sessionRunning,
      sessionLive: state.sessionLive,
      turnStateKnown: state.turnStateKnown,
    })
    state.elapsedMs = Math.max(0, (state.endedAt ?? now()) - state.startedAt)
    if (type === 'tool/call' || type === 'tool/result') {
      scheduleNotify(task.id)
    } else {
      // 回合事件立即推：若同一任务还有待合并的工具通知，直接并入这次整行，避免重复广播。
      pendingNotify.delete(task.id)
      deps.onRuntime?.(task.id)
    }
  }

  const handleEvent = (sessionId: string, event: SessionEventLike): Promise<void> => enqueue(sessionId, event)

  return {
    get(taskId) {
      const state = states.get(taskId)
      return state === undefined ? undefined : viewOf(state, now())
    },
    ensure,
    handleEvent,
    subscribe() {
      const handler = (...args: unknown[]): void => {
        const [sessionArg, eventArg] = args as [Record<string, unknown> | undefined, SessionEventLike | undefined]
        const sessionId = typeof sessionArg?.id === 'string' ? sessionArg.id : undefined
        if (sessionId === undefined || eventArg === undefined) return
        void handleEvent(sessionId, eventArg).catch(() => undefined)
      }
      const disposable = deps.ctx.on('session/event', handler)
      return () => {
        try {
          disposable?.()
        } catch {
          /* disposer 幂等 */
        }
      }
    },
    dispose() {
      disposed = true
      if (notifyTimerActive) {
        notifyTimerActive = false
        clearTimer(notifyTimer)
        notifyTimer = undefined
      }
      pendingNotify.clear()
      queues.clear()
      states.clear()
      hydrating.clear()
    },
  }
}
