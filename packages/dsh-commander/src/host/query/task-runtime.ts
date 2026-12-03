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
}

export interface TaskRuntimeTracker {
  /** 同步读取已水合的统计；无状态返回 undefined。 */
  get(taskId: string): TaskRoundRuntime | undefined
  /** 快照/首次事件时水合，并刷新 live 状态；非 running 任务直接清空。 */
  ensure(task: TaskRecord): Promise<TaskRoundRuntime | undefined>
  /** 处理 session/event；只消费 turn/start、step/start、turn/end。 */
  handleEvent(sessionId: string, event: SessionEventLike): Promise<void>
  subscribe(): () => void
  dispose(): void
}

interface RuntimeState extends TaskRoundRuntime {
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
}

const TURN_TYPES = new Set(['turn/start', 'step/start', 'turn/end'])
const eventTime = (event: SessionEventLike): number => (typeof event.time === 'number' && Number.isFinite(event.time) ? event.time : 0)
const eventSeq = (event: SessionEventLike): number => (typeof event.seq === 'number' && Number.isFinite(event.seq) ? event.seq : 0)

/** 当前轮起点：优先本轮 dispatch，其次任务创建时间。 */
export function roundStartAtOf(stores: StoreSet, task: TaskRecord): number {
  const round = task.round ?? 1
  const matched = stores.dispatches.list()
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
    .filter((event) => TURN_TYPES.has(event.type ?? '') && eventTime(event) >= input.roundStartAt)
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
    } else if (live && state.sessionLive) {
      // 会话重新 live 不等于回合在跑：保持事件推导出的 sessionRunning。
    }
    const at = now()
    return viewOf(state, at)
  }

  const handleEvent = async (sessionId: string, event: SessionEventLike): Promise<void> => {
    const type = event.type ?? ''
    if (!TURN_TYPES.has(type)) return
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
    // 水合时已经把这条事件算进去时跳过，避免 step 重复计数。
    if (seq > 0 && seq <= state.lastSeq) return
    if (seq === 0 && at <= state.lastEventAt) return
    if (seq > 0) state.lastSeq = seq
    state.lastEventAt = Math.max(state.lastEventAt, at)
    if (type === 'turn/start') {
      state.sessionRunning = true
      state.sessionLive = true
      delete state.endedAt
      state.startedAt = state.startedAt > 0 ? Math.min(state.startedAt, at) : at
    } else if (type === 'step/start') {
      if (state.sessionRunning) state.steps += 1
    } else {
      state.sessionRunning = false
      state.endedAt = at
    }
    state.elapsedMs = Math.max(0, (state.endedAt ?? now()) - state.startedAt)
    deps.onRuntime?.(task.id)
  }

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
      states.clear()
      hydrating.clear()
    },
  }
}
