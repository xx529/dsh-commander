// 运行中工作会话的补充指令（steering）。
//
// 边界（docs/architecture/steering-contract-patch.md）：
// - 只追加：agent.steer() 把消息放进 next-step inbox，由 DSH loop 在当前工具执行完成后的
//   安全点 claim；不 cancel、不替换 inbox、不打断当前工具。
// - 只适用于 running 工作会话：任务 running + work link + live Agent.status==='running'。
// - 不改任务数据模型：不写 TaskRecord/timeline/pendingInstruction；审计落在工作会话自己的
//   durable user/message（source.kind='user' + commanderSteer 审计标记；旧事件 source.kind='commander-steer' 兼容读取）。
// - 幂等：内存 TTL + 会话事件日志按 steerKey 持久去重。
import { createHash, randomUUID } from 'node:crypto'
import { REQUEST_ID_MAX, STEER_TEXT_MAX } from '../config.ts'
import type { AgentLike, AgentsService, CordisContext, SessionEventLike } from '../dsh-types.ts'
import type { SessionLinkRecord } from '../schema.ts'
import { readSessionEvents } from '../session/session-records.ts'
import type { StoreSet } from '../store/index.ts'

/** 新 steer 消息的 source.kind：DSH 按普通用户消息气泡渲染。 */
export const STEER_SOURCE_KIND = 'user'
/** 旧版系统提醒形式 steer 的 source.kind；只用于兼容读取旧事件，不回溯改写。 */
export const LEGACY_STEER_SOURCE_KIND = 'commander-steer'
/** 用户消息 source 上的审计标记，用于把 commander steer 与真实用户输入区分开。 */
export const STEER_SOURCE_MARKER = 'commanderSteer'
export const STEER_DEDUPE_TTL_MS = 10 * 60_000
export const STEER_DEDUPE_MAX = 512

export type SteerErrorCode =
  | 'invalid_request'
  | 'binding_required'
  | 'unknown_task'
  | 'session_mismatch'
  | 'not_running'
  | 'steer_unavailable'
  | 'delivery_failed'

export interface SteerFailure {
  ok: false
  code: SteerErrorCode
  message: string
}

export interface SteerAudit {
  at: number
  by: 'commander'
  commanderSessionId: string
  taskId: string
  sessionId: string
  round: number
  chars: number
  requestId: string
  steerKey: string
  eventSeq?: number
}

export interface SteerSuccess {
  taskId: string
  sessionId: string
  round: number
  action: 'appended' | 'duplicate'
  taskStatus: 'running'
  requestId: string
  steerKey: string
  audit: SteerAudit
}

export type SteerOutcome = SteerSuccess | SteerFailure

export interface SteerDeps {
  ctx: CordisContext
  stores: StoreSet
  commanderSessionId: () => string
  now?: () => number
  logger?: { warn?: (message: string) => void }
}

export interface SteerInput {
  taskId: string
  instruction: string
  sessionId?: string
  requestId?: string
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** 判断一条 user/message source 是否来自 commander steering（兼容旧版系统提醒 kind）。 */
export function isSteerSource(source: unknown): source is Record<string, unknown> {
  if (!isRecord(source)) return false
  if (source.kind === LEGACY_STEER_SOURCE_KIND) return true
  if (source.kind !== STEER_SOURCE_KIND) return false
  return source[STEER_SOURCE_MARKER] === true || (typeof source.steerKey === 'string' && source.steerKey !== '')
}

const trimToUndefined = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

/** 指令去首尾空白（保留内部换行）；空串返回 undefined。 */
export function normalizeSteerInstruction(value: unknown): string | undefined {
  return trimToUndefined(value)
}

/** 计算去重键：有 requestId 按 requestId，否则按文本；均带 task/session/round。 */
export function computeSteerKey(input: {
  taskId: string
  sessionId: string
  round: number
  instruction: string
  requestId?: string
}): string {
  const basis = input.requestId !== undefined
    ? `req\n${input.taskId}\n${input.sessionId}\n${input.round}\n${input.requestId}`
    : `txt\n${input.taskId}\n${input.sessionId}\n${input.round}\n${input.instruction}`
  return createHash('sha256').update(basis).digest('hex').slice(0, 32)
}

interface SteerEventHit {
  seq?: number
  at?: number
}

/** 在会话事件日志里找同 steerKey 的 durable steering（持久幂等/审计定位）。 */
export function findSteerEvent(events: readonly SessionEventLike[], steerKey: string): SteerEventHit | undefined {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event?.type !== 'user/message') continue
    const source = isRecord(event.data) ? event.data.source : undefined
    if (!isSteerSource(source) || source.steerKey !== steerKey) continue
    return {
      ...(typeof event.seq === 'number' ? { seq: event.seq } : {}),
      ...(typeof event.time === 'number' ? { at: event.time } : {}),
    }
  }
  return undefined
}

function liveAgentOf(ctx: CordisContext, sessionId: string): AgentLike | undefined {
  try {
    const agents = ctx.get('agents') as AgentsService | undefined
    return agents?.get?.(sessionId)
  } catch {
    return undefined
  }
}

const notRunning = (message: string): SteerFailure => ({ ok: false, code: 'not_running', message })

export interface SteerMessageInput {
  instruction: string
  taskId: string
  targetSessionId: string
  round: number
  commanderSessionId: string
  steerKey: string
  at: number
  chars: number
  requestId: string
}

/**
 * 构造 steer 的用户侧消息：role='user'、source.kind='user'，正文只含 instruction。
 * 审计元信息（actor/taskId/targetSessionId/round/commanderSessionId/steerKey/at/chars/requestId）
 * 只放在 durable source 里，不进气泡正文、不用 `<system-reminder>` 包裹。
 */
export function buildSteerUserMessage(input: SteerMessageInput): {
  id: string
  role: 'user'
  content: Array<{ type: 'text'; text: string }>
  source: Record<string, unknown>
} {
  return {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text: input.instruction }],
    source: {
      kind: STEER_SOURCE_KIND,
      [STEER_SOURCE_MARKER]: true,
      actor: 'commander',
      taskId: input.taskId,
      targetSessionId: input.targetSessionId,
      round: input.round,
      commanderSessionId: input.commanderSessionId,
      steerKey: input.steerKey,
      at: input.at,
      chars: input.chars,
      requestId: input.requestId,
    },
  }
}

export function createSteeringService(deps: SteerDeps) {
  const now = deps.now ?? (() => Date.now())
  /** 内存去重窗口：DSH 的 steer 没有 requestId 幂等；同一进程内的快速重试靠它挡住。 */
  const delivered = new Map<string, { at: number; taskId: string; sessionId: string; round: number }>()

  const pruneDelivered = (at: number): void => {
    for (const [key, entry] of delivered) {
      if (at - entry.at > STEER_DEDUPE_TTL_MS) delivered.delete(key)
    }
    while (delivered.size > STEER_DEDUPE_MAX) {
      const first = delivered.keys().next()
      if (first.done === true) break
      delivered.delete(first.value)
    }
  }

  const remember = (key: string, entry: { at: number; taskId: string; sessionId: string; round: number }): void => {
    delivered.set(key, entry)
    pruneDelivered(entry.at)
  }

  const duplicate = (input: {
    taskId: string
    sessionId: string
    round: number
    requestId: string
    steerKey: string
    commanderSessionId: string
    chars: number
    at: number
    eventSeq?: number
  }): SteerSuccess => ({
    taskId: input.taskId,
    sessionId: input.sessionId,
    round: input.round,
    action: 'duplicate',
    taskStatus: 'running',
    requestId: input.requestId,
    steerKey: input.steerKey,
    audit: {
      at: input.at,
      by: 'commander',
      commanderSessionId: input.commanderSessionId,
      taskId: input.taskId,
      sessionId: input.sessionId,
      round: input.round,
      chars: input.chars,
      requestId: input.requestId,
      steerKey: input.steerKey,
      ...(input.eventSeq !== undefined ? { eventSeq: input.eventSeq } : {}),
    },
  })

  /**
   * 追加一条补充指令。
   * 校验顺序：绑定 → 任务 → 当前轮主会话 → work link → task.status → live Agent.status →
   * steer 能力 → 幂等 → 投递。任何一步失败都不改任务、不投递。
   */
  async function steer(input: SteerInput): Promise<SteerOutcome> {
    const commanderSessionId = trimToUndefined(deps.commanderSessionId()) ?? ''
    if (commanderSessionId === '') return { ok: false, code: 'binding_required', message: 'commander is not bound' }

    const taskId = trimToUndefined(input.taskId)
    if (taskId === undefined) return { ok: false, code: 'invalid_request', message: 'taskId is required' }
    const instruction = normalizeSteerInstruction(input.instruction)
    if (instruction === undefined) return { ok: false, code: 'invalid_request', message: 'instruction must not be empty' }
    const chars = Array.from(instruction).length
    if (chars > STEER_TEXT_MAX) {
      return { ok: false, code: 'invalid_request', message: `instruction exceeds ${STEER_TEXT_MAX} characters (got ${chars}); steering rejects instead of truncating` }
    }
    const rawRequestId = trimToUndefined(input.requestId)
    if (rawRequestId !== undefined && Array.from(rawRequestId).length > REQUEST_ID_MAX) {
      return { ok: false, code: 'invalid_request', message: `requestId exceeds ${REQUEST_ID_MAX} characters` }
    }

    const task = deps.stores.tasks.get(taskId)
    if (task === undefined) return { ok: false, code: 'unknown_task', message: `task '${taskId}' not found` }

    const targetSessionId = trimToUndefined(task.primarySessionId) ?? ''
    const requestedSessionId = trimToUndefined(input.sessionId)
    if (requestedSessionId !== undefined && requestedSessionId !== targetSessionId) {
      return {
        ok: false,
        code: 'session_mismatch',
        message: `sessionId '${requestedSessionId}' is not the current round primary session '${targetSessionId}' of task '${taskId}'; steering only appends to the current work session`,
      }
    }
    if (targetSessionId === '') {
      return notRunning(`任务 '${taskId}' 没有当前轮主会话（primarySessionId 为空），不能 steering；请先派发或走续派。`)
    }
    if (targetSessionId === commanderSessionId) {
      return notRunning(`会话 '${targetSessionId}' 是指挥官会话，不是工作会话；steering 只针对 running 工作会话。`)
    }

    const link: SessionLinkRecord | undefined = deps.stores.sessions.get(task.workspaceId, targetSessionId)
    if (link === undefined) {
      return notRunning(`找不到任务 '${taskId}' 与会话 '${targetSessionId}' 的工作会话链接（可能已取消或尚未派发），不能 steering。`)
    }
    if (link.role !== 'work') {
      return notRunning(`会话 '${targetSessionId}' 的 link role=${link.role}，不是工作会话；steering 只针对 running 工作会话。`)
    }
    if (link.taskId !== taskId) {
      return notRunning(`会话 '${targetSessionId}' 的 work link 已指向任务 '${link.taskId}'，不是 '${taskId}'（同一会话可能已被后续任务占用）；拒绝把补充指令投给错误任务。`)
    }
    if (link.status === 'missing') {
      return notRunning(`工作会话 '${targetSessionId}' 已标记 missing（不可恢复），不能 steering。`)
    }

    const agent = liveAgentOf(deps.ctx, targetSessionId)
    const agentStatus = agent?.status
    const detail = `task.status=${task.status}, link.status=${link.status}, agent.status=${agentStatus ?? 'unknown'}`
    if (task.status !== 'running') {
      return notRunning(`任务 '${taskId}' 当前不是 running（${detail}）。steering 只追加给正在运行的工作会话；请等回合结束（[session-reply]）后用 commander_task_report / commander_task_dispatch 续派。`)
    }
    if (agent === undefined) {
      return notRunning(`工作会话 '${targetSessionId}' 没有 live Agent（可能回合已结束或 Host 重启后尚未 resume；${detail}）。steering 不会唤醒空闲/冷会话；请走续派。`)
    }
    if (agentStatus !== 'running') {
      return notRunning(`工作会话 '${targetSessionId}' 当前不在 running（${detail}）。steering 不会唤醒空闲会话；请等下一轮或走续派。`)
    }
    if (typeof agent.steer !== 'function') {
      return { ok: false, code: 'steer_unavailable', message: `live Agent '${targetSessionId}' 没有 steer() 能力（宿主版本不支持）；请升级 DSH 或改用续派。` }
    }

    const round = task.round ?? 1
    const steerKey = computeSteerKey({ taskId, sessionId: targetSessionId, round, instruction, ...(rawRequestId !== undefined ? { requestId: rawRequestId } : {}) })
    const requestId = rawRequestId ?? `steer_${steerKey.slice(0, 16)}`
    const at = now()

    const memoryHit = delivered.get(steerKey)
    if (memoryHit !== undefined) {
      return duplicate({
        taskId, sessionId: targetSessionId, round, requestId, steerKey, commanderSessionId, chars,
        at: memoryHit.at,
      })
    }

    // durable 扫描：进程重启/内存淘汰后，同一 requestId 的重试仍要幂等。
    const events = await readSessionEvents(deps.ctx, targetSessionId).catch(() => [] as SessionEventLike[])
    const eventHit = findSteerEvent(events, steerKey)
    if (eventHit !== undefined) {
      const eventAt = eventHit.at ?? at
      remember(steerKey, { at: eventAt, taskId, sessionId: targetSessionId, round })
      return duplicate({
        taskId, sessionId: targetSessionId, round, requestId, steerKey, commanderSessionId, chars,
        at: eventAt,
        ...(eventHit.seq !== undefined ? { eventSeq: eventHit.seq } : {}),
      })
    }

    const message = buildSteerUserMessage({
      instruction,
      taskId,
      targetSessionId,
      round,
      commanderSessionId,
      steerKey,
      at,
      chars,
      requestId,
    })
    try {
      agent.steer(message)
    } catch (error) {
      const messageText = String((error as Error)?.message ?? error).slice(0, 300)
      deps.logger?.warn?.(`[commander] steer delivery failed for session ${targetSessionId}: ${messageText}`)
      return { ok: false, code: 'delivery_failed', message: `agent.steer failed: ${messageText}` }
    }
    remember(steerKey, { at, taskId, sessionId: targetSessionId, round })
    return {
      taskId,
      sessionId: targetSessionId,
      round,
      action: 'appended',
      taskStatus: 'running',
      requestId,
      steerKey,
      audit: {
        at,
        by: 'commander',
        commanderSessionId,
        taskId,
        sessionId: targetSessionId,
        round,
        chars,
        requestId,
        steerKey,
      },
    }
  }

  return { steer }
}

export type SteeringService = ReturnType<typeof createSteeringService>

/** 供测试/诊断：从事件日志读出 steering 审计（只读，不投递）。 */
export function listSteerAudits(events: readonly SessionEventLike[]): Array<{ taskId?: string; sessionId?: string; steerKey?: string; requestId?: string; at?: number; seq?: number }> {
  const rows: Array<{ taskId?: string; sessionId?: string; steerKey?: string; requestId?: string; at?: number; seq?: number }> = []
  for (const event of events) {
    if (event?.type !== 'user/message') continue
    const source = isRecord(event.data) ? event.data.source : undefined
    if (!isSteerSource(source)) continue
    rows.push({
      ...(typeof source.taskId === 'string' ? { taskId: source.taskId } : {}),
      ...(typeof source.targetSessionId === 'string' ? { sessionId: source.targetSessionId } : {}),
      ...(typeof source.steerKey === 'string' ? { steerKey: source.steerKey } : {}),
      ...(typeof source.requestId === 'string' ? { requestId: source.requestId } : {}),
      ...(typeof source.at === 'number' ? { at: source.at } : {}),
      ...(typeof event.seq === 'number' ? { seq: event.seq } : {}),
    })
  }
  return rows
}
