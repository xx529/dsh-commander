// 同一工作会话承载多个任务时，按 prompt/turn 把回合归给正确任务（2026-12-03 修复）。
//
// 背景：sessions 表以 (workspaceId, sessionId) 为键只存一个 taskId，后派 attach 会覆盖先派
// link；旧注入器只读这条 link，导致先派任务的 turn/end 落到后派任务上（或后派 queued 时被
// task_inactive 丢弃）。这里不改 link 键，而是从会话事件里还原每个 turn 的 prompt：
//   1. `user/message.data.source.rpcId` == DispatchRecord.requestId（新记录，精确）；
//   2. prompt 原文 == DispatchRecord.brief（旧记录/事故数据兜底）；
//   3. 该会话只有唯一活跃任务时用它；
//   4. 最后才回退 sessions link。
import type { SessionEventLike } from '../dsh-types.ts'
import type { DispatchRecord, TaskRecord } from '../schema.ts'
import type { StoreSet } from '../store/index.ts'
import { isSteerSource } from '../tasks/steering.ts'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined

const TERMINAL = new Set(['done', 'cancelled', 'archived'])

/** 事件文本（user/assistant 共用）；非文本块忽略。 */
export function eventTextOf(event: SessionEventLike): string {
  const data = event.data
  if (!isRecord(data)) return ''
  const message = isRecord(data.message) ? data.message : undefined
  const content = Array.isArray(data.content) ? data.content : Array.isArray(message?.content) ? (message?.content as unknown[]) : []
  if (!Array.isArray(content)) return ''
  return content
    .filter(isRecord)
    .filter((part) => part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text as string)
    .join('\n')
    .trim()
}

/** prompt 的 requestId：DSH 把 sessionController.prompt 的 requestId 写进 user/message source.rpcId。 */
export function promptRequestIdOf(event: SessionEventLike): string | undefined {
  const source = isRecord(event.data) ? event.data.source : undefined
  if (!isRecord(source)) return undefined
  return asString(source.rpcId) ?? asString(source.requestId)
}

const sourceKindOf = (event: SessionEventLike): string => {
  const source = isRecord(event.data) ? event.data.source : undefined
  return isRecord(source) && typeof source.kind === 'string' ? source.kind : ''
}

const isInjectedUserText = (text: string): boolean =>
  text.startsWith('<system-reminder>') ||
  text.startsWith('Time sampled') ||
  text.startsWith('Current working directory') ||
  text.startsWith('Browser time zone')

/** 真正由人/派发 prompt 写入的用户消息；上下文注入（runtime-context/instructions 等）不算。 */
function isUserPromptEvent(event: SessionEventLike): boolean {
  if (event.type !== 'user/message') return false
  if (isSteerSource(isRecord(event.data) ? event.data.source : undefined)) return false
  const kind = sourceKindOf(event)
  if (kind !== '' && kind !== 'user') return false
  const text = eventTextOf(event)
  return text !== '' && !isInjectedUserText(text)
}

const seqOf = (event: SessionEventLike): number | undefined =>
  typeof event.seq === 'number' && Number.isFinite(event.seq) ? event.seq : undefined

const turnOf = (event: SessionEventLike): string | undefined => {
  const data = isRecord(event.data) ? event.data : undefined
  const turn = data?.turn
  return typeof turn === 'number' && Number.isFinite(turn) ? String(turn) : typeof turn === 'string' && turn !== '' ? turn : undefined
}

function sortedBySeq(events: readonly SessionEventLike[]): SessionEventLike[] {
  return [...events].sort((left, right) => (seqOf(left) ?? 0) - (seqOf(right) ?? 0))
}

export interface TurnPrompt {
  text: string
  rpcId?: string
  seq: number
  turnId: string
}

/**
 * 取 turn 的 prompt。DSH 的实际顺序是 turn/start → user/message；因此用
 * [本 turn/start, 下一个 turn/start) 的 seq 区间取用户消息，而不是依赖 user/message.turn（恒为空）。
 */
export function turnPromptOf(events: readonly SessionEventLike[], turnId: string): TurnPrompt | undefined {
  const sorted = sortedBySeq(events)
  let startIndex = -1
  for (let index = 0; index < sorted.length; index += 1) {
    const event = sorted[index] as SessionEventLike
    if (event.type === 'turn/start' && turnOf(event) === turnId) startIndex = index
  }
  let endIndex = sorted.length
  if (startIndex >= 0) {
    for (let index = startIndex + 1; index < sorted.length; index += 1) {
      if (sorted[index]?.type === 'turn/start') {
        endIndex = index
        break
      }
    }
  } else {
    // 没有 turn/start（旧事件/测试夹具）：截到本 turn 的 turn/end 或第一段 assistant 之前。
    const end = sorted.findIndex((event) => event.type === 'turn/end' && turnOf(event) === turnId)
    if (end >= 0) endIndex = end
  }
  const range = sorted.slice(Math.max(0, startIndex), endIndex)
  const prompts = range.filter(isUserPromptEvent)
  if (prompts.length === 0) return undefined
  const withRpc = prompts.filter((event) => promptRequestIdOf(event) !== undefined)
  const picked = withRpc.length > 0 ? (withRpc[0] as SessionEventLike) : (prompts[prompts.length - 1] as SessionEventLike)
  const rpcId = promptRequestIdOf(picked)
  return {
    text: eventTextOf(picked),
    ...(rpcId !== undefined ? { rpcId } : {}),
    seq: seqOf(picked) ?? 0,
    turnId,
  }
}

/** 当前仍绑定该会话的候选任务：当前轮 primarySessionId 命中，或历史 assignments 命中（旧记录兼容）。 */
export function candidateTasksForSession(stores: StoreSet, sessionId: string): TaskRecord[] {
  if (sessionId === '') return []
  return stores.tasks.list().filter((task) => {
    if (TERMINAL.has(task.status)) return false
    if (task.primarySessionId === sessionId) return true
    // 旧记录/测试夹具没有 primarySessionId 时才用 assignments 兜底；有当前轮主会话但指向
    // 别的会话的任务不能拿旧会话的 turn 来归属。
    if ((task.primarySessionId ?? '') !== '') return false
    return (task.assignments ?? []).includes(sessionId)
  })
}

function dispatchTargetsSession(dispatch: DispatchRecord, sessionId: string): boolean {
  return dispatch.finalTarget?.sessionId === sessionId
}

function dispatchMatchesTaskRound(dispatch: DispatchRecord, task: TaskRecord): boolean {
  return dispatch.taskId === task.id && (dispatch.round ?? 1) === (task.round ?? 1)
}

export type AttributionVia = 'rpcId' | 'brief' | 'single' | 'link'

export interface TurnTaskResolution {
  task: TaskRecord
  via: AttributionVia
  dispatch?: DispatchRecord
}

/**
 * 把 turn 归给任务：requestId → brief → 唯一活跃任务 → link。
 * 返回 undefined 表示没有可归的任务（非工作会话/任务缺失）。
 */
export function resolveTurnTask(input: {
  stores: StoreSet
  sessionId: string
  events: readonly SessionEventLike[]
  turnId: string
  linkTaskId?: string
}): TurnTaskResolution | undefined {
  const candidates = candidateTasksForSession(input.stores, input.sessionId)
  if (candidates.length === 0) return undefined
  const byId = new Map(candidates.map((task) => [task.id, task]))
  const dispatches = input.stores.dispatches.list()
  const prompt = turnPromptOf(input.events, input.turnId)

  if (prompt?.rpcId !== undefined) {
    const dispatch = dispatches.find((item) => item.requestId === prompt.rpcId)
    if (dispatch !== undefined) {
      const task = byId.get(dispatch.taskId)
      if (task !== undefined && dispatchTargetsSession(dispatch, input.sessionId) && dispatchMatchesTaskRound(dispatch, task)) {
        return { task, via: 'rpcId', dispatch }
      }
    }
  }

  if (prompt !== undefined && prompt.text !== '') {
    const text = prompt.text.trim()
    const matches = dispatches
      .filter((dispatch) => {
        const task = byId.get(dispatch.taskId)
        if (task === undefined || !dispatchTargetsSession(dispatch, input.sessionId) || !dispatchMatchesTaskRound(dispatch, task)) return false
        const brief = (dispatch.brief ?? '').trim()
        if (brief === '') return false
        return text === brief || text.includes(brief) || brief.includes(text)
      })
      .sort((left, right) => right.createdAt - left.createdAt)
    const exact = matches.find((dispatch) => (dispatch.brief ?? '').trim() === text)
    const chosen = exact ?? matches[0]
    if (chosen !== undefined) {
      const task = byId.get(chosen.taskId)
      if (task !== undefined) return { task, via: 'brief', dispatch: chosen }
    }
  }

  const active = candidates.filter((task) => task.status === 'running' || task.status === 'review')
  if (active.length === 1) return { task: active[0] as TaskRecord, via: 'single' }
  if (input.linkTaskId !== undefined) {
    const linked = byId.get(input.linkTaskId)
    if (linked !== undefined) return { task: linked, via: 'link' }
  }
  return undefined
}

export interface TaskTurnReply {
  turnId: string
  /** 本轮 prompt 的 seq（找 turn 边界用）。 */
  promptSeq: number
  /** 最后一条 assistant 文本的 seq；无文本时回退 promptSeq。 */
  seq: number
  text: string
  ended: boolean
}

/**
 * 找某任务在当前轮主会话里最近一次派发对应的 turn 与最后回复。
 * 供「补投回报」恢复入口使用：即使 sessions link 已被别的任务覆盖，也能靠 requestId/brief 找回。
 */
export function findTaskTurn(input: {
  stores: StoreSet
  taskId: string
  events: readonly SessionEventLike[]
}): TaskTurnReply | undefined {
  const task = input.stores.tasks.get(input.taskId)
  if (task === undefined) return undefined
  const sessionId = task.primarySessionId ?? ''
  if (sessionId === '') return undefined
  const taskRound = task.round ?? 1
  const dispatches = input.stores.dispatches.list()
    .filter((dispatch) => dispatch.taskId === task.id && (dispatch.round ?? 1) === taskRound && dispatchTargetsSession(dispatch, sessionId))
    .sort((left, right) => right.createdAt - left.createdAt)
  if (dispatches.length === 0) return undefined
  const sorted = sortedBySeq(input.events)
  const prompts = sorted.filter(isUserPromptEvent)

  for (const dispatch of dispatches) {
    const requestId = dispatch.requestId
    const brief = (dispatch.brief ?? '').trim()
    const prompt = prompts.find((event) => {
      if (requestId !== undefined && promptRequestIdOf(event) === requestId) return true
      if (brief === '') return false
      return eventTextOf(event).trim() === brief
    })
    if (prompt === undefined) continue
    const promptSeq = seqOf(prompt) ?? 0
    // prompt 之后第一条带 turn 的 assistant 事件就是本轮回复；不依赖 turn/start 一定在
    // user/message 之前（不同 DSH 版本顺序有差异）。
    let turnId: string | undefined
    for (const event of sorted) {
      if (event.type !== 'assistant/message' || (seqOf(event) ?? 0) <= promptSeq) continue
      turnId = turnOf(event)
      if (turnId !== undefined) break
    }
    if (turnId === undefined) {
      for (const event of sorted) {
        if (event.type === 'turn/start' && (seqOf(event) ?? 0) <= promptSeq) turnId = turnOf(event)
      }
    }
    if (turnId === undefined) continue
    const turnEnd = sorted.find((event) => event.type === 'turn/end' && turnOf(event) === turnId && (seqOf(event) ?? 0) > promptSeq)
    const assistants = sorted.filter((event) =>
      event.type === 'assistant/message' &&
      turnOf(event) === turnId &&
      (seqOf(event) ?? 0) > promptSeq &&
      (turnEnd === undefined || (seqOf(event) ?? 0) < (seqOf(turnEnd) ?? 0)))
    const last = assistants[assistants.length - 1]
    return {
      turnId,
      promptSeq,
      seq: last === undefined ? promptSeq : (seqOf(last) ?? promptSeq),
      text: last === undefined ? '' : eventTextOf(last),
      ended: turnEnd !== undefined,
    }
  }
  return undefined
}
