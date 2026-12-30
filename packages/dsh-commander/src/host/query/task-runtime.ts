// 当前轮运行统计（看板卡片「已运行 X · N 步 · 本轮 token」、上下文占用与「补投回报」可见性）。
//
// 口径与数据来源：
// - 轮次 = task.round（派发写入）；轮起点优先取该轮 dispatch.createdAt，缺省 task.createdAt。
// - 步数 = 当前轮内 `step/start` 事件条数（跨该轮的全部 turn；与 trace 的「turn · step」不是同一口径）。
// - token 用量：当前轮内 `assistant/message` / `assistant/attempt` 的 provider usage 之和
//   （input + cache read/write + output；同 turn+step 替换、retry 后重新累加，与 DSH token-meter 同语义）。
//   `roundTokens` 仍是主会话本轮（既有字段）；`roundTokensTotal` 是用户口径的合计 =
//   主会话 + 其全部 subagent/teammate 后代（嵌套、按会话 id 去重；同一轮时间窗；
//   fork 继承前缀 seq < inheritedEventCount 不计；读不到/样本残缺 → roundTokensComplete=false，
//   只报已知下限，不把缺失当 0）。`roundTokensComplete` 缺省（旧 Host / 无合计）时 Client 不声称合计。
//   `roundTokensByAgent` 是后代（仅 subagent/teammate，不含主会话）的逐会话分项：仅在成功枚举后代
//   （descendantsKnown=true）时给出，顺序 = listDescendants 目录顺序（= state.descendants Map 插入顺序）；
//   每项 tokens 仅当该后代本轮有有效 usage 样本时给出；missing = 日志读不到，或本轮见过 usage 载体
//   但样本无效（与 roundTokensMissing 同口径，缺失不得当 0）。聚合口径不变：
//   Σ 后代已知 tokens + 主会话 roundTokens = roundTokensTotal；主会话用量仍读 roundTokens，不在数组里。
// - 上下文占用：最近一次 provider usage 的 prompt 侧 token（input + cache read/write）
//   / 最近一条 `request/context.contextWindow`，与 DSH contextOccupancy 同一百分比算法。
// - 会话是否仍在跑 = 当前轮最后一次 `turn/start` 晚于最后一次 `turn/end`，并用 sessions 服务是否仍持有
//   live Session 交叉校验（重启/被停掉的会话不能只凭任务状态猜）。
// - 时长由 Client 从 startedAt 自增；endedAt 存在时冻结。Host 只负责给出可信起点/终点与步数。
import type { CordisContext, SessionEventLike } from '../dsh-types.ts'
import type { StoreSet } from '../store/index.ts'
import type { TaskRecord } from '../schema.ts'
import { isSessionLive, readSessionLog, type SessionLogRead } from '../session/session-records.ts'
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
export interface TaskRoundTokenAgent {
  /** 后代会话 id（与 sessionAgents[].id 同一键；不含主会话）。 */
  sessionId: string
  /** 该后代当前轮已知 token 用量；日志读不到/样本无效/本轮无 usage 时缺省（不伪造 0）。 */
  tokens?: number
  /** 日志读不到，或本轮有 usage 载体但无有效样本。 */
  missing: boolean
}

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
  /**
   * 当前轮合计 = 主会话 + 全部 subagent/teammate 后代（嵌套、去重、同一轮时间窗）的 token 用量。
   * 无有效 usage 样本时缺省；旧 Host 不返回该字段时 Client 回退 roundTokens（只标「本轮已用」）。
   */
  roundTokensTotal?: number
  /** roundTokensTotal 是否完整：true=已枚举全部后代且每个会话用量已读到；false=已知下限（有缺失）。 */
  roundTokensComplete?: boolean
  /** 后代（子 agent / teammate）当前轮已知用量合计；无可计后代 usage 时缺省。 */
  roundTokensSubagents?: number
  /** 后代中用量样本缺失（日志读不到 / usage 字段无效）的会话数；仅在能枚举后代时给出。 */
  roundTokensMissing?: number
  /**
   * 后代会话当前轮 token 分项（仅后代、不含主会话；按 listDescendants 目录顺序）。
   * 仅当后代清单可枚举（descendantsKnown=true）时输出；不可枚举/旧 Host 缺省（Client 不编造分项）。
   */
  roundTokensByAgent?: TaskRoundTokenAgent[]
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
  /** 当前轮后代会话用量；键集合 = 已枚举到的全部后代（不含主会话）。 */
  descendants: Map<string, DescendantUsage>
  /** 是否成功枚举过后代清单（false/缺省 = 不可知：旧宿主无 subagents 服务 / 列举失败）。 */
  descendantsKnown: boolean
  /** 主会话日志读失败或本轮 usage 事件存在但样本无效 → 主会话用量未知。 */
  mainMissing: boolean
  /** 正在进行的后代刷新（同一任务并发去重）。 */
  refreshingDescendants?: Promise<unknown>
}

interface RuntimeDeps {
  ctx: CordisContext
  stores: StoreSet
  now?: () => number
  /** 统计变化后通知看板（Host 广播 task.updated 的轻量子集）。 */
  onRuntime?: (taskId: string) => void
  /** 测试注入：默认 isSessionLive/readSessionLog。 */
  sessionLive?: (ctx: CordisContext, sessionId: string) => Promise<boolean>
  readEvents?: (ctx: CordisContext, sessionId: string) => Promise<SessionEventLike[]>
  /** 测试注入：读取会话日志 + false 继承前缀（默认 readSessionLog）；undefined=读不到。 */
  readLog?: (ctx: CordisContext, sessionId: string) => Promise<SessionLogRead | undefined>
  /** 测试注入：枚举根会话的全部 subagent/teammate 后代 id（含嵌套、去重；undefined=不可枚举）。 */
  listDescendants?: (ctx: CordisContext, rootSessionId: string) => Promise<readonly string[] | undefined>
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
  'subagent/catalog',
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

/** 一个后代会话（subagent/teammate）的当前轮用量状态。 */
interface DescendantUsage extends RoundUsageCarrier {
  lastSeq: number
  lastEventAt: number
  /** fork 继承前缀长度（seq < inheritedEventCount 的事件属于父会话，不计）。 */
  inheritedEventCount: number
  /** 本轮出现过 assistant/message|assistant/attempt（即使样本无效）。 */
  sawUsageEvent: boolean
  /** 日志读不到：用量未知（缺失，不得当 0）。 */
  missing: boolean
}

export interface SessionRoundTokenFold {
  /** 当前轮合计（无有效 usage 样本时缺省）。 */
  tokens?: number
  lastUsage?: RoundUsageRef
  /** 当前轮内出现过 usage 载体事件；true 而 tokens 缺省 = 样本缺失。 */
  sawUsageEvent: boolean
}

/**
 * 单个会话的当前轮 token fold（与主会话既有口径完全相同：input + cacheRead + cacheWrite + output，
 * 同 turn+step 替换，retry-started 清替换槽；不读历史累计）。
 * `inheritedEventCount` = fork 继承前缀长度：seq 落在前缀里的事件属于父会话，排除以免重复计数。
 */
export function foldSessionRoundTokens(
  events: readonly SessionEventLike[],
  roundStartAt: number,
  inheritedEventCount = 0,
): SessionRoundTokenFold {
  const carrier: RoundUsageCarrier = {}
  let sawUsageEvent = false
  const relevant = events
    .filter((event) => {
      const type = event.type ?? ''
      return type === 'assistant/message' || type === 'assistant/attempt' || type === 'llm/retry-started'
    })
    .filter((event) => {
      if (!(inheritedEventCount > 0)) return true
      // seq 缺失的旧 fake 事件无法判定归属，保留；真实日志恒有 seq（从 0 开始，0 是合法 seq）。
      return typeof event.seq !== 'number' || !Number.isFinite(event.seq) || event.seq >= inheritedEventCount
    })
    .sort((left, right) => eventTime(left) - eventTime(right) || eventSeq(left) - eventSeq(right))
  for (const event of relevant) {
    if (eventTime(event) < roundStartAt) continue
    if (event.type === 'llm/retry-started') {
      clearRoundUsageOnRetry(carrier, event)
      continue
    }
    sawUsageEvent = true
    const sample = usageSampleOf(event)
    if (sample !== undefined) applyRoundUsage(carrier, event, sample)
  }
  return {
    ...(carrier.roundTokens !== undefined ? { tokens: carrier.roundTokens } : {}),
    ...(carrier.lastUsage !== undefined ? { lastUsage: carrier.lastUsage } : {}),
    sawUsageEvent,
  }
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
  roundSawUsageEvent: boolean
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
  /** fork 继承前缀长度（只影响 token fold，不改 step/turn/context 口径）。 */
  inheritedEventCount?: number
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
    }
  }
  const tokenFold = foldSessionRoundTokens(input.events, input.roundStartAt, input.inheritedEventCount ?? 0)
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
    ...(tokenFold.tokens !== undefined ? { roundTokens: tokenFold.tokens } : {}),
    roundSawUsageEvent: tokenFold.sawUsageEvent,
    ...(contextUsage.contextPct !== undefined ? { contextPct: contextUsage.contextPct } : {}),
    ...(contextUsage.contextUsedTokens !== undefined ? { contextUsedTokens: contextUsage.contextUsedTokens } : {}),
    ...(contextUsage.contextWindowTokens !== undefined ? { contextWindowTokens: contextUsage.contextWindowTokens } : {}),
    ...(tokenFold.lastUsage !== undefined ? { lastUsage: tokenFold.lastUsage } : {}),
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
    ...(state.roundTokensTotal !== undefined ? { roundTokensTotal: state.roundTokensTotal } : {}),
    ...(state.roundTokensComplete !== undefined ? { roundTokensComplete: state.roundTokensComplete } : {}),
    ...(state.roundTokensSubagents !== undefined ? { roundTokensSubagents: state.roundTokensSubagents } : {}),
    ...(state.roundTokensMissing !== undefined ? { roundTokensMissing: state.roundTokensMissing } : {}),
    // 仅后代清单可枚举时输出分项（descendantsKnown=false 不编造）；顺序 = descendants Map 插入顺序
    // = listDescendants 目录顺序；tokens 仅在有有效样本时给出；missing 与 roundTokensMissing 同口径。
    ...(state.descendantsKnown === true
      ? {
          roundTokensByAgent: [...state.descendants].map(([sessionId, usage]): TaskRoundTokenAgent => ({
            sessionId,
            ...(usage.roundTokens !== undefined ? { tokens: usage.roundTokens } : {}),
            missing: usage.missing || (usage.roundTokens === undefined && usage.sawUsageEvent),
          })),
        }
      : {}),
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
/**
 * 默认后代枚举：ctx.subagents.listDescendants(root) → 去重 id（含嵌套、diagnostic 行也保留，
 * 它们本身是父 catalog 记录的 child id；读不到日志时按缺失降级）。
 * 旧宿主没有 subagents 服务 / 调用失败 → undefined（不可枚举，不猜）。
 */
async function defaultListDescendants(ctx: CordisContext, rootSessionId: string): Promise<readonly string[] | undefined> {
  let service: { listDescendants?: (rootSessionId: string) => Promise<unknown> } | undefined
  try {
    service = ctx.get('subagents') as { listDescendants?: (rootSessionId: string) => Promise<unknown> } | undefined
  } catch {
    service = undefined
  }
  if (service?.listDescendants === undefined) return undefined
  try {
    const rows = await service.listDescendants(rootSessionId)
    if (!Array.isArray(rows)) return undefined
    const ids = new Set<string>()
    for (const row of rows) {
      if (!isRecord(row) || typeof row.id !== 'string' || row.id === '' || row.id === rootSessionId) continue
      ids.add(row.id)
    }
    return [...ids]
  } catch {
    return undefined
  }
}

export function createTaskRuntimeTracker(deps: RuntimeDeps): TaskRuntimeTracker {
  const now = deps.now ?? (() => Date.now())
  const sessionLive = deps.sessionLive ?? isSessionLive
  const readLog: (ctx: CordisContext, sessionId: string) => Promise<SessionLogRead | undefined> = deps.readLog
    ?? (deps.readEvents !== undefined
      ? async (ctx, sessionId) => ({ events: await deps.readEvents!(ctx, sessionId), inheritedEventCount: 0 })
      : readSessionLog)
  const listDescendants = deps.listDescendants ?? defaultListDescendants
  const states = new Map<string, RuntimeState>()
  const hydrating = new Map<string, Promise<RuntimeState | undefined>>()

  const safeReadLog = async (sessionId: string): Promise<SessionLogRead | undefined> => {
    try {
      return await readLog(deps.ctx, sessionId)
    } catch {
      return undefined
    }
  }

  /** 后代 state 由完整日志折出（含 lastSeq 水位，水合已含的事件不重复累计）。 */
  const usageFromLog = (log: SessionLogRead, roundStartAt: number): DescendantUsage => {
    const fold = foldSessionRoundTokens(log.events, roundStartAt, log.inheritedEventCount)
    let lastSeq = 0
    let lastEventAt = 0
    for (const event of log.events) {
      lastSeq = Math.max(lastSeq, eventSeq(event))
      lastEventAt = Math.max(lastEventAt, eventTime(event))
    }
    return {
      ...(fold.tokens !== undefined ? { roundTokens: fold.tokens } : {}),
      ...(fold.lastUsage !== undefined ? { lastUsage: fold.lastUsage } : {}),
      lastSeq,
      lastEventAt,
      inheritedEventCount: log.inheritedEventCount,
      sawUsageEvent: fold.sawUsageEvent,
      missing: false,
    }
  }

  /** 主会话 + 全部可计后代重新算合计；读不到/样本无效的会话只计缺失，不伪造 0。 */
  const recomputeTokenAggregate = (state: RuntimeState): void => {
    let descendantsSum = 0
    let descendantsHaveUsage = false
    let missing = 0
    for (const usage of state.descendants.values()) {
      if (usage.missing || (usage.roundTokens === undefined && usage.sawUsageEvent)) {
        missing += 1
        continue
      }
      if (usage.roundTokens !== undefined) {
        descendantsSum += usage.roundTokens
        descendantsHaveUsage = true
      }
    }
    if (state.descendantsKnown) state.roundTokensMissing = missing
    else delete state.roundTokensMissing
    if (descendantsHaveUsage) state.roundTokensSubagents = descendantsSum
    else delete state.roundTokensSubagents
    const mainHasUsage = state.roundTokens !== undefined
    if (!mainHasUsage && !descendantsHaveUsage) {
      delete state.roundTokensTotal
      delete state.roundTokensComplete
      return
    }
    state.roundTokensTotal = (mainHasUsage ? state.roundTokens ?? 0 : 0) + descendantsSum
    state.roundTokensComplete = state.descendantsKnown && !state.mainMissing && missing === 0
  }

  /** 枚举后代并读取新发现后代的完整日志；已有后代保留水位状态（增量不丢）。 */
  const loadDescendants = async (state: RuntimeState, rootSessionId: string): Promise<void> => {
    let ids: readonly string[] | undefined
    try {
      ids = await listDescendants(deps.ctx, rootSessionId)
    } catch {
      ids = undefined
    }
    if (ids === undefined) {
      state.descendantsKnown = false
      recomputeTokenAggregate(state)
      return
    }
    const next = new Map<string, DescendantUsage>()
    const fresh: string[] = []
    const seen = new Set<string>()
    for (const raw of ids) {
      if (typeof raw !== 'string' || raw === '' || raw === rootSessionId || seen.has(raw)) continue
      seen.add(raw)
      const existing = state.descendants.get(raw)
      if (existing !== undefined) {
        next.set(raw, existing)
      } else {
        // 先放占位（缺失）：并发到达的新事件会触发单会话重读；读取成功后替换。
        next.set(raw, {
          lastSeq: 0, lastEventAt: 0, inheritedEventCount: 0, sawUsageEvent: false, missing: true,
        })
        fresh.push(raw)
      }
    }
    state.descendantsKnown = true
    state.descendants = next
    const loaded = await Promise.all(fresh.map(async (id) => ({ id, log: await safeReadLog(id) })))
    for (const { id, log } of loaded) {
      if (log === undefined) continue // 保持 missing 占位（缺失）
      state.descendants.set(id, usageFromLog(log, state.roundStartAt))
    }
    recomputeTokenAggregate(state)
  }

  const refreshDescendants = async (state: RuntimeState, rootSessionId: string): Promise<void> => {
    if (state.refreshingDescendants !== undefined) {
      await state.refreshingDescendants
      return
    }
    const pending = loadDescendants(state, rootSessionId)
      .catch(() => undefined)
      .finally(() => {
        if (state.refreshingDescendants === pending) delete state.refreshingDescendants
      })
    state.refreshingDescendants = pending
    await pending
  }

  const hydrate = async (task: TaskRecord): Promise<RuntimeState | undefined> => {
    if (task.status !== 'running' || (task.primarySessionId ?? '') === '') {
      states.delete(task.id)
      return undefined
    }
    const round = task.round ?? 1
    const roundStartAt = roundStartAtOf(deps.stores, task)
    const sessionId = task.primarySessionId ?? ''
    const at = now()
    let live = false
    let log: SessionLogRead | undefined
    if (deps.readEvents !== undefined && deps.readLog === undefined) {
      // 旧测试注入的 readEvents 只返回事件：保持原 Promise.all 语义（读失败 → 空日志）。
      try {
        const [events, liveResult] = await Promise.all([deps.readEvents(deps.ctx, sessionId), sessionLive(deps.ctx, sessionId)])
        log = { events, inheritedEventCount: 0 }
        live = liveResult
      } catch {
        log = undefined
        live = false
      }
    } else {
      try {
        const [logResult, liveResult] = await Promise.allSettled([safeReadLog(sessionId), sessionLive(deps.ctx, sessionId)])
        log = logResult.status === 'fulfilled' ? logResult.value : undefined
        live = liveResult.status === 'fulfilled' ? liveResult.value : false
      } catch {
        log = undefined
        live = false
      }
    }
    const events: SessionEventLike[] = log?.events ?? []
    const computed = computeRoundRuntime({
      events,
      roundStartAt,
      sessionLive: live,
      now: at,
      ...(task.lastActivityAt !== undefined ? { lastActivityAt: task.lastActivityAt } : {}),
      ...(log !== undefined ? { inheritedEventCount: log.inheritedEventCount } : {}),
    })
    const mainMissing = log === undefined || (computed.roundTokens === undefined && computed.roundSawUsageEvent)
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
      descendants: new Map(),
      descendantsKnown: false,
      mainMissing,
    }
    recomputeTokenAggregate(state)
    states.set(task.id, state)
    await loadDescendants(state, sessionId)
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
    // 上次枚举失败（服务尚未就绪/瞬时错）时在下次快照重试；成功后靠 catalog 事件刷新。
    if (state.descendantsKnown !== true) {
      await refreshDescendants(state, task.primarySessionId ?? '')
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
    let taskId = found?.taskId
    if (taskId === undefined) {
      // 子会话事件：没有 work link，但可能挂在某个 running 任务的 descendants 里。
      for (const [candidateId, candidateState] of states) {
        if (candidateState.descendants.has(sessionId)) {
          taskId = candidateId
          break
        }
      }
    }
    if (taskId === undefined) return
    const task = deps.stores.tasks.get(taskId)
    if (task === undefined) return
    const ensured = await ensure(task)
    if (ensured === undefined) return
    const state = states.get(task.id)
    if (state === undefined) return
    const seq = eventSeq(event)
    const at = eventTime(event) || now()

    // 子会话（subagent/teammate）事件只累计 token 用量：不得改主会话 steps / context / activity。
    if (sessionId !== (task.primarySessionId ?? '')) {
      let usage = state.descendants.get(sessionId)
      if (usage === undefined) return
      if (usage.missing) {
        // 之前日志读不到：新事件说明会话可读了，重读完整日志恢复（不当缺失 0）。
        const log = await safeReadLog(sessionId)
        if (log === undefined) return
        usage = usageFromLog(log, state.roundStartAt)
        state.descendants.set(sessionId, usage)
        recomputeTokenAggregate(state)
      }
      if (seq > 0 && seq <= usage.lastSeq) return
      if (seq === 0 && at <= usage.lastEventAt) return
      if (seq > 0) usage.lastSeq = seq
      usage.lastEventAt = Math.max(usage.lastEventAt, at)
      if (type === 'subagent/catalog') {
        // 嵌套：子会话又发现了孙级 → 整棵树重新枚举（已有后代保留水位）。
        await refreshDescendants(state, task.primarySessionId ?? '')
        deps.onRuntime?.(task.id)
        return
      }
      if (type !== 'assistant/message' && type !== 'assistant/attempt' && type !== 'llm/retry-started') return
      const inheritedPrefix = typeof event.seq === 'number' && Number.isFinite(event.seq)
        && usage.inheritedEventCount > 0 && event.seq < usage.inheritedEventCount
      if (!inheritedPrefix && at >= state.roundStartAt) {
        if (type === 'llm/retry-started') {
          clearRoundUsageOnRetry(usage, event)
        } else {
          usage.sawUsageEvent = true
          const sample = usageSampleOf(event)
          if (sample !== undefined) applyRoundUsage(usage, event, sample)
        }
      }
      recomputeTokenAggregate(state)
      deps.onRuntime?.(task.id)
      return
    }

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
    if (type === 'subagent/catalog') {
      // 主会话 catalog 增员 / 孙级目录变化：刷新整棵后代树并读新后代的完整日志。
      await refreshDescendants(state, task.primarySessionId ?? '')
    }
    recomputeTokenAggregate(state)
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
