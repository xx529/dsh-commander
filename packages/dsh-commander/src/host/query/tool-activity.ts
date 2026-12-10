/**
 * 运行中卡片的活动投影：把主会话事件折成「当前工具 + 最近 5 条工具调用」。
 *
 * 口径参考 dsh-trace-inspect（`trail-model.ts` / `tool-summary.ts`），但只保留卡片需要
 * 的最小面：工具名、120 字以内的参数摘要、开始/结束时间、成功/失败。完整参数与工具结果
 * 不下发，避免看板快照膨胀。纯函数，便于单测。
 */
import type { SessionEventLike } from '../dsh-types.ts'

/** `recent` 的最大长度（详细卡横向最多展示 5 条，迷你时间线用前 3 条）。 */
export const ACTIVITY_RECENT_LIMIT = 5

/** 参数摘要的字符上限（单行展示，超出由 Client 再省略）。 */
export const ACTIVITY_DETAIL_MAX = 120

/** 会话已停止时给仍在 running 的工具打的失败码。 */
export const ACTIVITY_ERROR_SESSION_STOPPED = 'session-stopped'

/** 回合结束时仍无结果的工具（被取消）打的失败码。 */
export const ACTIVITY_ERROR_TURN_ENDED = 'turn-ended'

export type ToolActivityStatus = 'running' | 'done' | 'error'

/** 一条工具调用在卡片上的只读投影。 */
export interface TaskToolActivity {
  callId: string
  name: string
  /** 单行参数摘要（文件路径 / 命令首行 / pattern…），已截断。 */
  detail: string
  startedAt: number
  endedAt?: number
  durationMs?: number
  status: ToolActivityStatus
  /** 工具错误名，或 `session-stopped` / `turn-ended`。 */
  error?: string
}

export type TaskActivityPhase = 'starting' | 'thinking' | 'waiting' | 'tool' | 'ended'

/** 任务当前轮的实时活动视图（`runtime.activity`）。 */
export interface TaskRoundActivity {
  phase: TaskActivityPhase
  /** 最近一条工具；并行时优先仍在执行的那条。 */
  current?: TaskToolActivity
  /** 最新在前，≤ `ACTIVITY_RECENT_LIMIT` 条。 */
  recent: TaskToolActivity[]
  /** 本轮回合/工具/助手消息的最后事件时间。 */
  lastEventAt?: number
  /** 本回合起点（最近一次 `turn/start`）。 */
  turnStartedAt?: number
  /** 最近一次 `assistant/message`（区分「思考中 / 等待回复」）。 */
  lastReplyAt?: number
  /** 本轮工具调用总数（含已滚出 recent 的）。 */
  toolCalls: number
}

/** 活动投影会消费的事件类型（其余事件不改变活动，但仍可推进回合状态）。 */
export const ACTIVITY_EVENT_TYPES: ReadonlySet<string> = new Set([
  'turn/start',
  'step/start',
  'turn/end',
  'tool/call',
  'tool/result',
  'assistant/message',
])

export function isActivityEvent(type: string | undefined): boolean {
  return type !== undefined && ACTIVITY_EVENT_TYPES.has(type)
}

const eventTime = (event: SessionEventLike): number =>
  typeof event.time === 'number' && Number.isFinite(event.time) ? event.time : 0

const eventSeq = (event: SessionEventLike): number =>
  typeof event.seq === 'number' && Number.isFinite(event.seq) ? event.seq : 0

const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined

/** 解析 tool/call 的 arguments；兼容 JSON 字符串与已解析对象。 */
export function parseToolArguments(raw: unknown): Record<string, unknown> | null {
  if (typeof raw === 'string') {
    if (raw.trim() === '') return null
    try {
      return record(JSON.parse(raw)) ?? null
    } catch {
      return null
    }
  }
  return record(raw) ?? null
}

function str(args: Record<string, unknown> | null, key: string): string | undefined {
  if (args === null) return undefined
  const value = args[key]
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

/** 首个非空行（去首尾空白）。 */
function firstLine(text: string): string {
  for (const line of text.split('\n')) {
    const value = line.trim()
    if (value !== '') return value
  }
  return ''
}

/** 单行化 + 去首尾空白 + 上限截断。 */
function clip(text: string, max: number = ACTIVITY_DETAIL_MAX): string {
  const flat = text.replace(/\s+/gu, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

/** 以「键 值」形式压一个可读摘要；用于未知工具与 MCP。 */
function oneLinePair(args: Record<string, unknown>): string {
  for (const key of ['description', 'command', 'file_path', 'path', 'pattern', 'query', 'url', 'prompt', 'name']) {
    const value = str(args, key)
    if (value !== undefined) return clip(key === 'file_path' || key === 'path' ? value : firstLine(value))
  }
  for (const [key, value] of Object.entries(args)) {
    if (typeof value === 'string' && value.trim() !== '') return clip(`${key} ${firstLine(value)}`)
    if (typeof value === 'number' || typeof value === 'boolean') return clip(`${key} ${String(value)}`)
    if (Array.isArray(value)) return clip(`${key} · ${String(value.length)} 项`)
  }
  const count = Object.keys(args).length
  return count > 0 ? `${String(count)} 个参数` : ''
}

/** `mcp__playwright__browser_click` → 首个可读参数（工具名本身已带 server）。 */
function mcpDetail(args: Record<string, unknown> | null, fallback: string): string {
  if (args === null) return clip(firstLine(fallback))
  return oneLinePair(args) || clip(firstLine(fallback))
}

/**
 * 把一次工具调用压成一行人类可读的参数摘要。
 *
 * 规则与 trace-inspect 的 `summarizeToolCall` 同源：
 * - `bash/shell`：命令首行优先，其次 `description`（用户明确要「命令首行」）；
 * - `read/write/edit/append`：文件路径；
 * - `glob/grep/search`：pattern / query；
 * - `web_search`：query；`web_fetch`：url；
 * - `todo_write`：N 项；`skill`：技能名；
 * - MCP 与未知工具：首个可读参数，绝不直接倾倒原始 JSON。
 *
 * @param name - 事件里的工具名。
 * @param rawArgs - `tool/call.data.arguments`（字符串或对象）。
 * @returns 单行摘要；无法解析时返回空串。
 */
export function summarizeToolArguments(name: string, rawArgs: unknown): string {
  const args = parseToolArguments(rawArgs)
  const fallback = typeof rawArgs === 'string' ? rawArgs : ''
  const lower = name.toLowerCase()
  if (args === null) return clip(firstLine(fallback))

  if (lower === 'bash' || lower === 'shell' || lower === 'exec') {
    const command = str(args, 'command')
    if (command !== undefined) return clip(firstLine(command))
    const description = str(args, 'description')
    return description !== undefined ? clip(description) : clip(firstLine(fallback))
  }
  if (lower === 'read' || lower === 'read_image' || lower === 'write' || lower === 'edit' || lower === 'append' || lower === 'str_replace_editor') {
    const file = str(args, 'file_path') ?? str(args, 'path')
    return file !== undefined ? clip(file) : clip(firstLine(fallback))
  }
  if (lower === 'glob' || lower === 'grep' || lower === 'search') {
    const pattern = str(args, 'pattern') ?? str(args, 'query')
    return pattern !== undefined ? clip(pattern) : clip(firstLine(fallback))
  }
  if (lower === 'web_search') {
    const query = str(args, 'query')
    return query !== undefined ? clip(query) : clip(firstLine(fallback))
  }
  if (lower === 'web_fetch') {
    const url = str(args, 'url')
    return url !== undefined ? clip(url) : clip(firstLine(fallback))
  }
  if (lower === 'todo_write' || lower === 'todo_read') {
    const todos = args.todos
    return Array.isArray(todos) ? `${String(todos.length)} 项` : clip(firstLine(fallback))
  }
  if (lower === 'skill') {
    const skill = str(args, 'name') ?? str(args, 'skill')
    return skill !== undefined ? clip(skill) : clip(firstLine(fallback))
  }
  if (lower.startsWith('mcp__') || lower.startsWith('mcp_')) {
    return mcpDetail(args, fallback)
  }
  return oneLinePair(args)
}

/** 从 tool/result 判定失败：`error{}`、`isError`、`message.isError` 三种真实形状。 */
export function toolFailureOf(event: SessionEventLike): string | undefined {
  const data = event.data ?? {}
  const error = record(data.error)
  if (error !== undefined) {
    const name = typeof error.name === 'string' && error.name !== '' ? error.name : undefined
    const code = typeof error.code === 'string' && error.code !== '' ? error.code : undefined
    return name ?? code ?? 'error'
  }
  if (data.isError === true) return 'error'
  const message = record(data.message)
  if (message?.isError === true) return 'error'
  return undefined
}

/** 从 `tool/call` 建一条活动记录；缺 callId 时用 seq 兜底（仅用于展示 key）。 */
export function toolActivityFromCall(event: SessionEventLike): TaskToolActivity {
  const data = event.data ?? {}
  const rawName = data.name
  const name = typeof rawName === 'string' && rawName !== '' ? rawName : 'tool'
  const rawCallId = data.callId
  const callId = typeof rawCallId === 'string' && rawCallId !== '' ? rawCallId : `seq_${String(event.seq ?? 0)}`
  return {
    callId,
    name,
    detail: summarizeToolArguments(name, data.arguments),
    startedAt: eventTime(event),
    status: 'running',
  }
}

/** 结果已因会话停止/回合结束被标失败时，迟到的 tool/result 不再翻成成功。 */
function isClosedByLifecycle(entry: TaskToolActivity): boolean {
  return entry.status === 'error'
    && (entry.error === ACTIVITY_ERROR_SESSION_STOPPED || entry.error === ACTIVITY_ERROR_TURN_ENDED)
}

/** 把一条 `tool/result` 合并进还在 running 的同 callId 记录。 */
export function applyToolResult(activity: TaskRoundActivity, event: SessionEventLike): boolean {
  const data = event.data ?? {}
  const callId = typeof data.callId === 'string' ? data.callId : ''
  if (callId === '') return false
  const entry = activity.recent.find((item) => item.callId === callId)
  if (entry === undefined || entry.status !== 'running' || isClosedByLifecycle(entry)) return false
  const at = eventTime(event)
  entry.endedAt = at
  entry.durationMs = Math.max(0, at - entry.startedAt)
  const failure = toolFailureOf(event)
  if (failure !== undefined) {
    entry.status = 'error'
    entry.error = failure
  } else {
    entry.status = 'done'
  }
  return true
}

/** 把所有仍在 running 的工具标成失败（会话停止 / 回合结束）。 */
export function closeRunningTools(activity: TaskRoundActivity, error: string): void {
  for (const entry of activity.recent) {
    if (entry.status !== 'running') continue
    entry.status = 'error'
    entry.error = error
    if (entry.endedAt === undefined && activity.lastEventAt !== undefined) entry.endedAt = activity.lastEventAt
    if (entry.durationMs === undefined && entry.endedAt !== undefined) {
      entry.durationMs = Math.max(0, entry.endedAt - entry.startedAt)
    }
  }
}

/** 最新一条工具；有并行时优先仍在执行的那条。 */
export function currentToolOf(activity: TaskRoundActivity): TaskToolActivity | undefined {
  return activity.recent.find((entry) => entry.status === 'running') ?? activity.recent[0]
}

/** 最近一次工具动作时间（开始或结束，取较大者）。 */
function lastToolAt(activity: TaskRoundActivity): number {
  let at = 0
  for (const entry of activity.recent) at = Math.max(at, entry.endedAt ?? entry.startedAt)
  return at
}

/** 按回合/会话状态推导 phase（不读时钟）。 */
export function activityPhaseOf(activity: TaskRoundActivity, input: {
  sessionRunning: boolean
  sessionLive: boolean
  turnStateKnown: boolean
}): TaskActivityPhase {
  if (!input.sessionLive) return 'ended'
  if (input.sessionRunning) {
    if (activity.recent.some((entry) => entry.status === 'running')) return 'tool'
    if (activity.lastReplyAt !== undefined && activity.lastReplyAt >= lastToolAt(activity)) return 'waiting'
    return 'thinking'
  }
  return input.turnStateKnown ? 'ended' : 'starting'
}

/** 重算 phase 并刷新 current（就地修改，供增量路径使用）。 */
export function refreshActivityPhase(activity: TaskRoundActivity, input: {
  sessionRunning: boolean
  sessionLive: boolean
  turnStateKnown: boolean
}): void {
  const current = currentToolOf(activity)
  if (current === undefined) delete activity.current
  else activity.current = current
  activity.phase = activityPhaseOf(activity, input)
}

/** 空活动（刚派发 / 水合失败）。 */
export function emptyActivity(): TaskRoundActivity {
  return { phase: 'starting', recent: [], toolCalls: 0 }
}

/**
 * 从完整事件日志折出当前轮活动（冷启动 / 快照水合用）。
 *
 * 只消费 `time >= roundStartAt` 的事件；`turn/end` 会关闭仍未完成的工具，
 * 之后迟到的 `tool/result` 不会把它翻成成功。读不到事件时返回空活动。
 */
export function foldRoundActivity(input: {
  events: readonly SessionEventLike[]
  roundStartAt: number
  sessionRunning: boolean
  sessionLive: boolean
  turnStateKnown: boolean
}): TaskRoundActivity {
  const activity = emptyActivity()
  const relevant = input.events
    .filter((event) => isActivityEvent(event.type) && eventTime(event) >= input.roundStartAt)
    .sort((left, right) => eventTime(left) - eventTime(right) || eventSeq(left) - eventSeq(right))
  for (const event of relevant) {
    const at = eventTime(event)
    activity.lastEventAt = Math.max(activity.lastEventAt ?? 0, at)
    switch (event.type) {
      case 'turn/start':
        activity.turnStartedAt = Math.max(activity.turnStartedAt ?? 0, at)
        break
      case 'turn/end':
        closeRunningTools(activity, ACTIVITY_ERROR_TURN_ENDED)
        break
      case 'assistant/message':
        activity.lastReplyAt = at
        break
      case 'tool/call': {
        const entry = toolActivityFromCall(event)
        activity.toolCalls += 1
        activity.recent.unshift(entry)
        if (activity.recent.length > ACTIVITY_RECENT_LIMIT) activity.recent.length = ACTIVITY_RECENT_LIMIT
        break
      }
      case 'tool/result':
        applyToolResult(activity, event)
        break
      default:
        break
    }
  }
  if (!input.sessionLive) closeRunningTools(activity, ACTIVITY_ERROR_SESSION_STOPPED)
  refreshActivityPhase(activity, input)
  return activity
}
