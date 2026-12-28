// 当前轮运行统计（看板卡片「已运行 X · N 步 · 本轮 token」、上下文占用与「补投回报」可见性）。
//
// 口径与数据来源：
// - 轮次 = task.round（派发写入）；轮起点优先取该轮 dispatch.createdAt，缺省 task.createdAt。
// - 步数 = 当前轮内 `step/start` 事件条数（跨该轮的全部 turn；与 trace 的「turn · step」不是同一口径）。
// - token 用量：当前轮内 `assistant/message` / `assistant/attempt` 的 provider usage 之和
//   （input + cache read/write + output；同 turn+step 替换、retry 后重新累加，与 DSH token-meter 同语义）。
// - 上下文占用：最近一次 provider usage 的 prompt 侧 token（input + cache read/write）
//   / 最近一条 `request/context.contextWindow`，与 DSH contextOccupancy 同一百分比算法。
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
  /** 当前轮累计 provider token 用量（input + cache read/write + output）；无有效 usage 样本时缺省。 */
  roundTokens?: number
  /** 当前会话上下文占用 0..100（最近请求 prompt / 最近 window）；缺分子或窗口时缺省。 */
  contextPct?: number
  /** 最近一次 provider usage 的 prompt 侧 token（input + cache read + cache write）。 */
  contextUsedTokens?: number
  /** 最近一条 `request/context` 的上下文窗口 token 数。 */
  contextWindowTokens?: number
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
  /** 当前轮内上一次计入的 usage（用于同 turn+step 替换 / retry 重置）。 */
  lastUsage?: RoundUsageRef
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

/** 活动折叠、token 累计与上下文占用需要的事件集合（步骤事件也推进 lastEventAt，用于「多久没动静」判断）。 */
const RUNTIME_EVENT_TYPES = new Set([
  'turn/start', 'step/start', 'turn/end', 'tool/call', 'tool/result',
  'assistant/message', 'assistant/attempt', 'llm/retry-started', 'request/context',
])

const eventTime = (event: SessionEventLike): number => (typeof event.time === 'number' && Number.isFinite(event.time) ? event.time : 0)
const eventSeq = (event: SessionEventLike): number => (typeof event.seq === 'number' && Number.isFinite(event.seq) ? event.seq : 0)
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const nonNegativeNumber = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined)
const positiveNumber = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined)

interface TokenUsageSample {
  /** 计入本轮 token 用量：uncached input + cache read/write + output。 */
  total: number
  /** 上下文 prompt 侧用量：uncached input + cache read/write（不含 output）。 */
  prompt: number
}

interface RoundUsageRef {
  turn?: number
  step?: number
  total: number
}

interface RoundUsageCarrier {
  roundTokens?: number
  lastUsage?: RoundUsageRef
}

interface ContextUsageCarrier {
  contextPct?: number
  contextUsedTokens?: number
  contextWindowTokens?: number
}

/** 把 DSH `TokenUsage` 归一到两个口径；字段缺失/损坏返回 undefined（不报错、不伪造 0）。 */
function tokenUsageSampleOf(raw: unknown): TokenUsageSample | undefined {
  if (!isRecord(raw)) return undefined
  const input = nonNegativeNumber(raw.inputTokens)
  const output = nonNegativeNumber(raw.outputTokens)
  if (input === undefined || output === undefined) return undefined
  const cacheRead = raw.cacheReadTokens === undefined ? 0 : nonNegativeNumber(raw.cacheReadTokens)
  const cacheWrite = raw.cacheWriteTokens === undefined ? 0 : nonNegativeNumber(raw.cacheWriteTokens)
  if (cacheRead === undefined || cacheWrite === undefined) return undefined
  const prompt = input + cacheRead + cacheWrite
  const total = prompt + output
  return Number.isFinite(prompt) && Number.isFinite(total) ? { total, prompt } : undefined
}

/** `assistant/attempt` 与旧事件的 usage 在 compact stream 的最后一个 usage chunk 里。 */
function streamUsageSampleOf(data: Record<string, unknown> | undefined): TokenUsageSample | undefined {
  if (data === undefined || !Array.isArray(data.stream)) return undefined
  for (let index = data.stream.length - 1; index >= 0; index -= 1) {
    const record = data.stream[index]
    if (!isRecord(record) || record.type !== 'chunk') continue
    const chunk = record.chunk
    if (!isRecord(chunk) || chunk.type !== 'usage') continue
    const sample = tokenUsageSampleOf(chunk.usage)
    if (sample !== undefined) return sample
  }
  return undefined
}

function usageSampleOf(event: SessionEventLike): TokenUsageSample | undefined {
  if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') return undefined
  const data = isRecord(event.data) ? event.data : undefined
  if (data === undefined) return undefined
  if (event.type === 'assistant/message') {
    const direct = tokenUsageSampleOf(data.usage)
    if (direct !== undefined) return direct
  }
  return streamUsageSampleOf(data)
}

function usageRefOf(event: SessionEventLike, total: number): RoundUsageRef | undefined {
  const data = isRecord(event.data) ? event.data : undefined
  if (data === undefined) return undefined
  const turn = typeof data.turn === 'number' && Number.isFinite(data.turn) ? data.turn : undefined
  const step = typeof data.step === 'number' && Number.isFinite(data.step) ? data.step : undefined
  if (turn === undefined || step === undefined) return undefined
  return { turn, step, total }
}

/** 同 turn+step 的后续样本替换前一次；返回的 lastUsage 仅用于当前轮。 */
function applyRoundUsage(target: RoundUsageCarrier, event: SessionEventLike, sample: TokenUsageSample): void {
  const previous = target.lastUsage
  const ref = usageRefOf(event, sample.total)
  const replaced = ref !== undefined && previous !== undefined && previous.turn === ref.turn && previous.step === ref.step
    ? previous.total
    : 0
  const base = target.roundTokens ?? 0
  const next = base - replaced + sample.total
  target.roundTokens = Number.isFinite(next) && next >= 0 ? next : base + sample.total
  if (ref !== undefined) target.lastUsage = ref
  else delete target.lastUsage
}

/** retry 结束替换槽：重试 attempt 的 usage 作为新样本累加，而不是替换首个失败 attempt。 */
function clearRoundUsageOnRetry(target: RoundUsageCarrier, event: SessionEventLike): void {
  const previous = target.lastUsage
  const data = isRecord(event.data) ? event.data : undefined
  if (previous === undefined || data === undefined) return
  if (previous.turn === data.turn && previous.step === data.step) delete target.lastUsage
}

/** 上下文占用：最近一条 provider usage（session 级）与最近一条 request/context（last-wins）。 */
function applyContextUsage(target: ContextUsageCarrier, event: SessionEventLike, sample: TokenUsageSample | undefined): void {
  if (event.type === 'request/context') {
    const data = isRecord(event.data) ? event.data : undefined
    const window = positiveNumber(data?.contextWindow)
    if (window !== undefined) target.contextWindowTokens = window
    else delete target.contextWindowTokens
  }
  if (sample !== undefined) target.contextUsedTokens = sample.prompt
  if (target.contextUsedTokens !== undefined && target.contextWindowTokens !== undefined && target.contextWindowTokens > 0) {
    const pct = Math.max(0, Math.min(100, Math.round(target.contextUsedTokens / target.contextWindowTokens * 100)))
    target.contextPct = pct
  } else {
    delete target.contextPct
  }
}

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
  roundTokens?: number
  contextPct?: number
  contextUsedTokens?: number
  contextWindowTokens?: number
  lastUsage?: RoundUsageRef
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
    .filter((event) => RUNTIME_EVENT_TYPES.has(event.type ?? ''))
    .sort((left, right) => eventTime(left) - eventTime(right) || eventSeq(left) - eventSeq(right))
  let startedAt = 0
  let lastStartAt = 0
  let lastEndAt = 0
  let steps = 0
  let turnStateKnown = false
  let lastSeq = 0
  let lastEventAt = 0
  const roundUsage: RoundUsageCarrier = {}
  const contextUsage: ContextUsageCarrier = {}
  for (const event of relevant) {
    const at = eventTime(event)
    lastSeq = Math.max(lastSeq, eventSeq(event))
    const sample = usageSampleOf(event)
    // 上下文占用是 session 级的：即使本轮派发前的事件也要参与最近 usage/window 的最后值。
    applyContextUsage(contextUsage, event, sample)
    if (at < input.roundStartAt) continue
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
    } else if (event.type === 'llm/retry-started') {
      clearRoundUsageOnRetry(roundUsage, event)
    } else if (sample !== undefined) {
      applyRoundUsage(roundUsage, event, sample)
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
    ...(roundUsage.roundTokens !== undefined ? { roundTokens: roundUsage.roundTokens } : {}),
    ...(contextUsage.contextPct !== undefined ? { contextPct: contextUsage.contextPct } : {}),
    ...(contextUsage.contextUsedTokens !== undefined ? { contextUsedTokens: contextUsage.contextUsedTokens } : {}),
    ...(contextUsage.contextWindowTokens !== undefined ? { contextWindowTokens: contextUsage.contextWindowTokens } : {}),
    ...(roundUsage.lastUsage !== undefined ? { lastUsage: roundUsage.lastUsage } : {}),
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
    ...(state.roundTokens !== undefined ? { roundTokens: state.roundTokens } : {}),
    ...(state.contextPct !== undefined ? { contextPct: state.contextPct } : {}),
    ...(state.contextUsedTokens !== undefined ? { contextUsedTokens: state.contextUsedTokens } : {}),
    ...(state.contextWindowTokens !== undefined ? { contextWindowTokens: state.contextWindowTokens } : {}),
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
      ...(computed.roundTokens !== undefined ? { roundTokens: computed.roundTokens } : {}),
      ...(computed.contextPct !== undefined ? { contextPct: computed.contextPct } : {}),
      ...(computed.contextUsedTokens !== undefined ? { contextUsedTokens: computed.contextUsedTokens } : {}),
      ...(computed.contextWindowTokens !== undefined ? { contextWindowTokens: computed.contextWindowTokens } : {}),
      ...(computed.lastUsage !== undefined ? { lastUsage: computed.lastUsage } : {}),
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
    const sample = usageSampleOf(event)
    applyContextUsage(state, event, sample)
    if (at >= state.roundStartAt) {
      if (type === 'llm/retry-started') clearRoundUsageOnRetry(state, event)
      else if (sample !== undefined) applyRoundUsage(state, event, sample)
    }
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
