// 轮次回报锚点记录：指挥官会话收到注入的 user/message 时，把 messageId/turn/seq 写到任务记录
// 的 `roundAnchors`（加法字段，无新表/无 DDL）。Client 点击「第 N 轮」文本时用它定位并高亮回报。
//
// 写入不改 task.version / updatedAt：锚点是内部导航元数据，不能让 commander_task_report 等
// expectedRevision 写入因它而冲突。用 Host 唯一写者 + store.transaction + tasks.put（保留 version）。
import type { CordisContext } from '../dsh-types.ts'
import type { StoreSet } from '../store/index.ts'
import type { TaskRoundAnchor } from '../schema.ts'
import { ROUND_ANCHOR_MAX } from '../schema.ts'

export interface RoundAnchorEventLike {
  type?: unknown
  seq?: unknown
  time?: unknown
  data?: Record<string, unknown>
}

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined

const asNonEmptyString = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined

const asNonNegativeInt = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined

/**
 * 从指挥官会话的 session/event 提取轮次锚点。
 * 只认带 metadata 的上下文注入：source.anchorKind='report'|'continue' + source.taskId + source.round。
 * @param sessionId - 事件所属会话 id（应等于当前指挥官会话）。
 * @param event - session/event 的 event 参数。
 */
export function roundAnchorFromEvent(
  sessionId: string,
  event: RoundAnchorEventLike | undefined,
): { taskId: string; anchor: TaskRoundAnchor } | undefined {
  if (event === undefined || event.type !== 'user/message') return undefined
  const data = asRecord(event.data)
  if (data === undefined) return undefined
  const source = asRecord(data.source)
  if (source === undefined) return undefined
  const kind = source.anchorKind === 'report' || source.anchorKind === 'continue' ? source.anchorKind : undefined
  if (kind === undefined) return undefined
  const taskId = asNonEmptyString(source.taskId)
  if (taskId === undefined) return undefined
  const round = typeof source.round === 'number' && Number.isInteger(source.round) && source.round >= 1
    ? source.round
    : undefined
  if (round === undefined) return undefined
  const messageId = asNonEmptyString(data.id)
  const message = asRecord(data.message)
  const turnId = asNonNegativeInt(data.turn) ?? asNonNegativeInt(message?.turn)
  if (messageId === undefined && turnId === undefined) return undefined
  const seq = asNonNegativeInt(event.seq)
  const requestId = asNonEmptyString(source.requestId)
  const at = typeof event.time === 'number' && Number.isFinite(event.time) && event.time > 0 ? event.time : Date.now()
  return {
    taskId,
    anchor: {
      kind,
      round,
      commanderSessionId: sessionId,
      ...(messageId !== undefined ? { messageId } : {}),
      ...(turnId !== undefined ? { turnId } : {}),
      ...(seq !== undefined ? { seq } : {}),
      ...(requestId !== undefined ? { requestId } : {}),
      at,
    },
  }
}

/** 同 round+kind 只保留最新一条；按 round/at 排序后保留最后 ROUND_ANCHOR_MAX 条。 */
export function mergeRoundAnchor(
  existing: readonly TaskRoundAnchor[] | undefined,
  anchor: TaskRoundAnchor,
): TaskRoundAnchor[] {
  const kept = (existing ?? []).filter((item) => !(item.round === anchor.round && item.kind === anchor.kind))
  kept.push(anchor)
  kept.sort((left, right) => left.round - right.round || left.at - right.at || left.kind.localeCompare(right.kind))
  return kept.slice(-ROUND_ANCHOR_MAX)
}

function sameAnchor(left: TaskRoundAnchor | undefined, right: TaskRoundAnchor): boolean {
  return left !== undefined
    && left.round === right.round
    && left.kind === right.kind
    && left.commanderSessionId === right.commanderSessionId
    && left.messageId === right.messageId
    && left.turnId === right.turnId
    && left.seq === right.seq
    && left.requestId === right.requestId
}

export interface RoundAnchorRecorderDeps {
  ctx: CordisContext
  stores: StoreSet
  /** 当前绑定指挥官会话 id（轮换后跟随新会话）。 */
  commanderSessionId: () => string
  /** 锚点落库后通知上层广播 task.updated（让快照里的 rounds 立刻带上锚点）。 */
  onChanged?: (taskId: string) => void
  logger?: { warn?: (message: string) => void }
}

export function createRoundAnchorRecorder(deps: RoundAnchorRecorderDeps) {
  let disposed = false

  const record = async (taskId: string, anchor: TaskRoundAnchor): Promise<void> => {
    if (disposed) return
    let changed = false
    try {
      await deps.stores.transaction(async () => {
        const current = deps.stores.tasks.get(taskId)
        if (current === undefined) return
        const previous = (current.roundAnchors ?? []).find((item) => item.round === anchor.round && item.kind === anchor.kind)
        if (sameAnchor(previous, anchor)) return
        const next = mergeRoundAnchor(current.roundAnchors, anchor)
        // put 保留 version：锚点不是状态机写入，不能推进 expectedRevision / updatedAt。
        await deps.stores.tasks.put({ ...current, roundAnchors: next })
        changed = true
      })
    } catch (error) {
      deps.logger?.warn?.(`[commander] round anchor record failed: ${String((error as Error)?.message ?? error)}`)
      return
    }
    if (changed) deps.onChanged?.(taskId)
  }

  const handler = (...args: unknown[]): void => {
    const [sessionArg, eventArg] = args as [{ id?: unknown } | undefined, RoundAnchorEventLike | undefined]
    const sessionId = typeof sessionArg?.id === 'string' ? sessionArg.id : undefined
    if (sessionId === undefined || sessionId !== deps.commanderSessionId()) return
    const extracted = roundAnchorFromEvent(sessionId, eventArg)
    if (extracted === undefined) return
    void record(extracted.taskId, extracted.anchor)
  }

  return {
    /** 注册监听并返回 disposer。 */
    attach(): () => void {
      const disposable = deps.ctx.on('session/event', handler)
      return () => {
        disposed = true
        try {
          disposable?.()
        } catch {
          /* disposer 幂等 */
        }
      }
    },
    /** 测试入口：直接记录一个锚点。 */
    record,
  }
}
