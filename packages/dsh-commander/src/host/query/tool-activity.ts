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

/** 摘要来源：工具参数里的 description，或工具特定兜底（命令首行/路径/pattern…）。 */
export type ToolDetailSource = 'description' | 'fallback'

/** 一条工具调用在卡片上的只读投影。 */
export interface TaskToolActivity {
  callId: string
  name: string
  /** 单行参数摘要（description / 文件路径 / 命令首行 / pattern…），已截断。 */
  detail: string
  /** 摘要取自 description 还是兜底；无摘要时缺省。 */
  detailSource?: ToolDetailSource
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

/** description 嵌套搜索的深度/节点上限，避免异常参数把折叠拖慢。 */
const DESCRIPTION_MAX_DEPTH = 6
const DESCRIPTION_MAX_NODES = 500

/**
 * 在工具参数里逐层找 `description`（BFS，浅层优先）。
 *
 * 只接受「trim 后非空字符串」；空串/纯空白/对象/数组/数字/布尔一律视为没有，
 * 继续向嵌套对象/数组里找。找不到返回 undefined，由调用方回退到工具特定摘要。
 */
export function findToolDescription(args: Record<string, unknown> | null): string | undefined {
  if (args === null) return undefined
  let level: unknown[] = [args]
  const seen = new WeakSet<object>()
  let nodes = 0
  for (let depth = 0; depth <= DESCRIPTION_MAX_DEPTH && level.length > 0; depth += 1) {
    const next: unknown[] = []
    for (const value of level) {
      if (nodes >= DESCRIPTION_MAX_NODES) return undefined
      nodes += 1
      if (Array.isArray(value)) {
        for (const item of value) {
          if (item !== null && typeof item === 'object') next.push(item)
        }
        continue
      }
      const obj = record(value)
      if (obj === undefined || seen.has(obj)) continue
      seen.add(obj)
      const candidate = obj.description
      if (typeof candidate === 'string' && candidate.trim() !== '') return candidate
      for (const [key, child] of Object.entries(obj)) {
        // 非字符串的 description 视为「没有」：不往这个值里钻，避免把对象内部字段误当 description。
        if (key === 'description') continue
        if (child !== null && typeof child === 'object') next.push(child)
      }
    }
    level = next
  }
  return undefined
}

/** 摘要 + 来源；text 为空时不带 source。 */
export interface ToolDetailSummary {
  text: string
  source?: ToolDetailSource
}

function summaryOf(text: string, source: ToolDetailSource): ToolDetailSummary {
  const clipped = clip(text)
  return clipped === '' ? { text: '' } : { text: clipped, source }
}

/** 以「键 值」形式压一个可读摘要；用于未知工具与 MCP。 */
function oneLinePair(args: Record<string, unknown>): string {
  for (const key of ['command', 'file_path', 'path', 'pattern', 'query', 'url', 'prompt', 'name']) {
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
 * 把一次工具调用压成一行人类可读的摘要（含来源）。
 *
 * 取值优先级：
 * 1. 参数里的 `description`（顶层或任意嵌套层，trim 后非空字符串）；
 * 2. 工具特定兜底：bash 命令首行、read/write/edit 文件路径、glob/grep pattern、
 *    web_search query、web_fetch url、todo N 项、skill 技能名；
 * 3. MCP / 未知工具的首个可读参数；
 * 4. 参数不是合法 JSON 对象时，用原始字符串首行（不会再倾倒 `{}` 之类对象字面量）。
 *
 * 所有结果统一单行化并截断到 `ACTIVITY_DETAIL_MAX`，空摘要返回空串。
 *
 * @param name - 事件里的工具名。
 * @param rawArgs - `tool/call.data.arguments`（字符串或对象）。
 */
export function summarizeToolCall(name: string, rawArgs: unknown): ToolDetailSummary {
  const args = parseToolArguments(rawArgs)
  // 只有解析失败时才允许拿原始字符串兜底；合法对象缺字段时绝不回显 JSON 字面量。
  const rawFallback = args === null && typeof rawArgs === 'string' ? rawArgs : ''
  if (args === null) return summaryOf(rawFallback, 'fallback')

  const description = findToolDescription(args)
  if (description !== undefined) return summaryOf(description, 'description')

  const lower = name.toLowerCase()
  if (lower === 'bash' || lower === 'shell' || lower === 'exec') {
    const command = str(args, 'command')
    return summaryOf(command !== undefined ? firstLine(command) : '', 'fallback')
  }
  if (lower === 'read' || lower === 'read_image' || lower === 'write' || lower === 'edit' || lower === 'append' || lower === 'str_replace_editor') {
    const file = str(args, 'file_path') ?? str(args, 'path')
    return summaryOf(file ?? '', 'fallback')
  }
  if (lower === 'glob' || lower === 'grep' || lower === 'search') {
    const pattern = str(args, 'pattern') ?? str(args, 'query')
    return summaryOf(pattern !== undefined ? firstLine(pattern) : '', 'fallback')
  }
  if (lower === 'web_search') {
    const query = str(args, 'query')
    return summaryOf(query !== undefined ? firstLine(query) : '', 'fallback')
  }
  if (lower === 'web_fetch') {
    const url = str(args, 'url')
    return summaryOf(url !== undefined ? firstLine(url) : '', 'fallback')
  }
  if (lower === 'todo_write' || lower === 'todo_read') {
    const todos = args.todos
    return summaryOf(Array.isArray(todos) ? `${String(todos.length)} 项` : '', 'fallback')
  }
  if (lower === 'skill') {
    const skill = str(args, 'name') ?? str(args, 'skill')
    return summaryOf(skill !== undefined ? firstLine(skill) : '', 'fallback')
  }
  if (lower.startsWith('mcp__') || lower.startsWith('mcp_')) {
    return summaryOf(mcpDetail(args, rawFallback), 'fallback')
  }
  return summaryOf(oneLinePair(args), 'fallback')
}

/** 只要摘要文本的兼容入口。 */
export function summarizeToolArguments(name: string, rawArgs: unknown): string {
  return summarizeToolCall(name, rawArgs).text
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
  const summary = summarizeToolCall(name, data.arguments)
  return {
    callId,
    name,
    detail: summary.text,
    ...(summary.source !== undefined ? { detailSource: summary.source } : {}),
    startedAt: eventTime(event),
    status: 'running',
  }
}

/** 结果已因会话停止/回合结束被标失败时，迟到的 tool/result 不再翻成成功。 */
function isClosedByLifecycle(entry: TaskToolActivity): boolean {
  return entry.status === 'error'
    && (entry.error === ACTIVITY_ERROR_SESSION_STOPPED || entry.error === ACTIVITY_ERROR_TURN_ENDED)
}

/** 从 `tool/result` 取 callId：DSH 实际把它放在 `message.toolCallId` / `message.source.callId`，
 *  顶层 `data.callId` 只是旧形态兼容。取不到时返回空串，由调用方走「仅一条 running」兜底。 */
export function toolResultCallId(event: SessionEventLike): string {
  const data = event.data ?? {}
  const direct = data.callId
  if (typeof direct === 'string' && direct !== '') return direct
  const toolCallId = data.toolCallId
  if (typeof toolCallId === 'string' && toolCallId !== '') return toolCallId
  const message = record(data.message)
  const messageCallId = message?.toolCallId
  if (typeof messageCallId === 'string' && messageCallId !== '') return messageCallId
  const source = record(message?.source)
  const sourceCallId = source?.callId
  if (typeof sourceCallId === 'string' && sourceCallId !== '') return sourceCallId
  return ''
}

/** 把一条 `tool/result` 合并进还在 running 的同 callId 记录。 */
export function applyToolResult(activity: TaskRoundActivity, event: SessionEventLike): boolean {
  const callId = toolResultCallId(event)
  let entry = callId === '' ? undefined : activity.recent.find((item) => item.callId === callId)
  if (callId === '') {
    // 只有拿不到 id 时才兜底：恰好一条仍在执行才配对；并行多条不猜。
    // 有 id 但对不上（例如该调用已滚出 recent）也不猜，避免把结果安给错误工具。
    const running = activity.recent.filter((item) => item.status === 'running')
    if (running.length !== 1) return false
    entry = running[0]
  }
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
