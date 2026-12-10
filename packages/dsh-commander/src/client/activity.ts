/**
 * 运行中卡片的实时活动视图模型（纯函数，可单测）。
 *
 * Host 已经把会话事件折成 `runtime.activity`：工具名、单行摘要、开始/结束时间与成败。
 * 这里只负责「现在该显示什么」：当前动作、状态文案、最近 5 条轨迹，以及空态/会话停止/
 * 事件断流/长时间无事件的降级。工具耗时由渲染层区分：
 *   - 进行中：每秒自增（只有这一行起 interval）；
 *   - 已结束：固定为 call/result 的差值（缺 endTime 时显示「已完成」、不显示递增时间）。
 * 不读 DOM、不发请求。
 */
import type {
  ConnectionPhase,
  TaskActivityPhase,
  TaskRoundActivityView,
  TaskRuntimeView,
  TaskToolActivityView,
} from './types'

/** 回合在跑但超过该时长没有任何事件 → 标「可能无响应」（本回合不在工具执行中时）。 */
export const ACTIVITY_STALL_MS = 120_000

/** 点击展开时最多展示的最近工具数。 */
export const ACTIVITY_EXPANDED_LIMIT = 5

/** 展开列表单行固定高度（px）；高度过渡用它计算目标高度，避免读 DOM。 */
export const ACTIVITY_ROW_HEIGHT = 24

/** 动效模式：prefers-reduced-motion 下直接跳变。 */
export type ActivityMotion = 'animated' | 'instant'

/** 根据系统 reduced-motion 偏好选择动效模式（纯函数，便于单测分支）。 */
export function activityMotionOf(reducedMotion: boolean): ActivityMotion {
  return reducedMotion ? 'instant' : 'animated'
}

type Translate = (key: string, vars?: Record<string, string | number>) => string

export type ActivityTone = 'live' | 'success' | 'warn' | 'error' | 'idle'

export interface ActivityView {
  tone: ActivityTone
  phase: TaskActivityPhase
  /** 当前/最近一次工具调用；无工具时缺省。 */
  tool?: TaskToolActivityView
  /** 折叠态主文案：工具名，或无工具时的阶段文案。 */
  headline: string
  /** 紧凑卡的单行文案（短标签）。 */
  compactText: string
  /** 工具参数摘要（无工具时为空串）。 */
  detail: string
  /** 状态文案：执行中 / 完成 / 已完成 / 失败 / 思考中 / 会话已停止… */
  status: string
  stopped: boolean
  connectionLost: boolean
  stalled: boolean
  running: boolean
  /** 最近工具（最新在前，≤5 条）；展开列表用。 */
  all: readonly TaskToolActivityView[]
  /** 本轮工具调用总数（含已滚出 `all` 的）。 */
  toolCalls: number
  /** 完整 tooltip（工具名 + 摘要 + 状态）。 */
  title: string
}

/** `5s` / `2m` / `3h` / `4d`（最小 1s）。 */
export function formatActivityAge(ms: number): string {
  const seconds = Math.max(1, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000))
  if (seconds < 60) return `${String(seconds)}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${String(minutes)}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${String(hours)}h`
  return `${String(Math.floor(hours / 24))}d`
}

/** 工具耗时的紧凑写法：`12ms` / `1.4s` / `3.9s` / `2m 5s`。 */
export function formatToolDuration(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms)) return ''
  const value = Math.max(0, ms)
  if (value < 1000) return `${String(Math.round(value))}ms`
  if (value < 60_000) return `${(value / 1000).toFixed(1)}s`
  const total = Math.round(value / 1000)
  return `${String(Math.floor(total / 60))}m ${String(total % 60)}s`
}

/**
 * 已结束工具的实际耗时；缺 `durationMs` 时用 `endedAt - startedAt` 兜底。
 * 两者都缺失/不合法 → undefined（UI 显示「已完成」，不显示会递增的时间）。
 */
export function finishedDurationOf(entry: TaskToolActivityView): number | undefined {
  if (typeof entry.durationMs === 'number' && Number.isFinite(entry.durationMs) && entry.durationMs >= 0) {
    return entry.durationMs
  }
  if (typeof entry.endedAt === 'number' && Number.isFinite(entry.endedAt) && entry.endedAt >= entry.startedAt) {
    return entry.endedAt - entry.startedAt
  }
  return undefined
}

/** 一条工具的显示时间：进行中实时递增，已结束固定耗时；缺失时 text 为空。 */
export interface ToolTime {
  text: string
  /** true = 需要每秒自增；false = 固定值，不再重渲染。 */
  live: boolean
  /** true = 已结束但没有可信 endTime。 */
  unknown: boolean
}

export function toolTimeOf(entry: TaskToolActivityView, now: number): ToolTime {
  if (entry.status === 'running') {
    if (!(entry.startedAt > 0) || !Number.isFinite(now)) return { text: '', live: true, unknown: true }
    return {
      text: formatToolDuration(Math.max(0, now - entry.startedAt)),
      live: true,
      unknown: false,
    }
  }
  const duration = finishedDurationOf(entry)
  if (duration === undefined) return { text: '', live: false, unknown: true }
  return { text: formatToolDuration(duration), live: false, unknown: false }
}

/** 工具状态文案；已完成但缺 endTime 时显示「已完成」，不显示会增长的耗时。 */
export function toolStatusText(entry: TaskToolActivityView, t: Translate): string {
  if (entry.status === 'running') return t('board.activity.running')
  if (entry.status === 'done') {
    return finishedDurationOf(entry) === undefined ? t('board.activity.finished') : t('board.activity.done')
  }
  if (entry.error === 'session-stopped') return t('board.activity.stopped')
  if (entry.error === 'turn-ended') return t('board.activity.aborted')
  return t('board.activity.failed')
}

/** 工具错误明细：把内部生命周期码隐去，其它错误名原样显示。 */
export function toolErrorDetail(entry: TaskToolActivityView): string {
  if (entry.error === undefined || entry.error === 'error') return ''
  if (entry.error === 'session-stopped' || entry.error === 'turn-ended') return ''
  return entry.error
}

function phaseText(phase: TaskActivityPhase, t: Translate): string {
  switch (phase) {
    case 'starting': return t('board.activity.starting')
    case 'thinking': return t('board.activity.thinking')
    case 'waiting': return t('board.activity.waiting')
    case 'tool': return t('board.activity.running')
    default: return t('board.activity.ended')
  }
}

function connectionLostOf(connection: ConnectionPhase): boolean {
  return connection === 'reconnecting' || connection === 'offline'
}

/**
 * 把 Host 的 activity + runtime 状态折成卡片可直接渲染的视图。
 *
 * 降级优先级：会话停止 > 事件断流 > 长时间无事件 > 工具自身状态 > phase。
 * 这样失败态永远比「还在思考」更显眼。
 *
 * @param now - 仅用于判断「长时间无事件」；工具时间的自增由渲染层的 LiveTime 负责。
 */
export function deriveActivityView(input: {
  activity: TaskRoundActivityView | undefined
  runtime: Pick<TaskRuntimeView, 'sessionRunning' | 'sessionLive' | 'startedAt'>
  connection: ConnectionPhase
  now: number
  t: Translate
}): ActivityView {
  const { runtime, connection, now, t } = input
  const activity = input.activity ?? { phase: 'starting', recent: [], toolCalls: 0 }
  const current = activity.current
    ?? activity.recent.find((entry) => entry.status === 'running')
    ?? activity.recent[0]
  const running = runtime.sessionRunning === true && runtime.sessionLive !== false
  const stopped = runtime.sessionLive === false
  const connectionLost = running && connectionLostOf(connection)
  const lastAt = activity.lastEventAt ?? runtime.startedAt
  const stalled = running
    && current?.status !== 'running'
    && now - lastAt > ACTIVITY_STALL_MS

  const degraded = stopped
    ? t('board.activity.stopped')
    : connectionLost
      ? t('board.activity.disconnected')
      : stalled
        ? t('board.activity.stalled')
        : undefined
  let status: string
  let tone: ActivityTone
  if (degraded !== undefined) {
    status = degraded
    tone = stopped ? 'error' : 'warn'
  } else if (current !== undefined) {
    status = toolStatusText(current, t)
    tone = current.status === 'running' ? 'live' : current.status === 'done' ? 'success' : 'error'
  } else {
    status = ''
    tone = activity.phase === 'ended' || activity.phase === 'starting' ? 'idle' : 'live'
  }

  const headline = current !== undefined
    ? current.name
    : degraded ?? phaseText(activity.phase, t)
  const compactText = stopped
    ? t('board.activity.stopped')
    : connectionLost
      ? t('board.activity.disconnectedShort')
      : current !== undefined
        ? current.name
        : t(`board.activity.short.${activity.phase}`)
  const detail = current?.detail ?? ''
  const titleParts = [headline, detail, status].filter((part) => part !== '')
  return {
    tone,
    phase: activity.phase,
    ...(current !== undefined ? { tool: current } : {}),
    headline,
    compactText,
    detail,
    status,
    stopped,
    connectionLost,
    stalled,
    running,
    all: activity.recent.slice(0, ACTIVITY_EXPANDED_LIMIT),
    toolCalls: activity.toolCalls,
    title: titleParts.join(' · '),
  }
}
