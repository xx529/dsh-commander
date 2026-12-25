// M3/M5 人专用动作：accept（review→done）与 requestContinue（看板继续派发请求）。
// 只由界面路由触发；不注册为模型工具（m2m3-contract-patch §3.4、m5-continue-dispatch §8）。
import { REWORK_COMMENT_MAX } from '../config.ts'
import type { CordisContext, SessionControllerService } from '../dsh-types.ts'
import type { TaskRecord } from '../schema.ts'
import type { StoreSet } from '../store/index.ts'
import { appendTimeline } from '../store/base.ts'
import type { Deliverer } from '../session/deliver.ts'
import { DeliverError } from '../session/deliver.ts'
import { buildInjectionPreviewTitle } from '../session/preview-title.ts'
import { transitionTask, type TransitionFailureCode } from './state-machine.ts'
import type { DependencyNotifier } from './notifications.ts'
import { stopTaskSessions } from './stop-sessions.ts'
import type { TaskStatusChange } from './status-notices.ts'

export type TaskActionResult =
  | { ok: true; task: TaskRecord; duplicate: boolean }
  | { ok: false; kind: 'not_found' | 'conflict' | 'invalid_request' | 'delivery_failed'; message: string }

export interface ContinueActionResult {
  ok: true
  task: TaskRecord
  notified: boolean
  duplicate: boolean
}
export type ContinueRequestResult = ContinueActionResult | { ok: false; kind: 'not_found' | 'conflict' | 'invalid_request' | 'delivery_failed'; message: string }

export interface TaskActionDeps {
  ctx: CordisContext
  stores: StoreSet
  now?: () => number
  logger?: { warn?: (message: string) => void }
  /** 写成功后通知 UI（整行 task.updated + tasks.changed 计数）。 */
  onTaskChanged?: (task: TaskRecord) => void
  /** 继续派发请求投递到指挥官；缺省时返回 delivery_failed（测试可注入）。 */
  deliverer?: Pick<Deliverer, 'deliverContextMessage'>
  /** 该任务是否已有待确认派发；有则拒绝继续派发请求，避免与确认卡竞态。 */
  hasPendingDispatch?: (taskId: string) => boolean
  /** accept 成功后清理该任务的未决确认。 */
  onTaskSettled?: (taskId: string) => void
  /** 依赖提醒：交接材料（验收/报告）可用后提醒未终结后继（不自动派发）。 */
  dependencyNotifier?: Pick<DependencyNotifier, 'afterHandoff'>
  /** 人验收成功后的状态变更上报（由 Host 组合根接到 task-status 通知服务）。 */
  onStatusChange?: (change: TaskStatusChange) => void | Promise<void>
}

export interface AcceptOptions {
  /** 验收交接说明（≤1000 字）；空白视为无。 */
  note?: string
}

export type AcceptDeps = Pick<TaskActionDeps, 'stores' | 'now' | 'onTaskChanged' | 'onTaskSettled' | 'onStatusChange' | 'logger'> & {
  dependencyNotifier?: Partial<Pick<DependencyNotifier, 'afterHandoff'>>
}

/**
 * accept（review→done）的唯一实现，只由人专用的 `POST /commander/tasks/:id/accept` 调用；
 * 指挥官没有验收工具（2026-12-09 起 review→done 只接受 user_accept）。
 * 交接说明 acceptNote 与 acceptedBy 在同一次 CAS 写入里落库；
 * 幂等（已 done）时不覆盖已有 acceptNote，也不重复投递交接说明。
 */
export async function performAccept(deps: AcceptDeps, taskId: string, options: AcceptOptions = {}): Promise<TaskActionResult> {
  const now = deps.now ?? (() => Date.now())
  const noteText = typeof options.note === 'string' ? options.note.trim() : ''
  if (noteText.length > REWORK_COMMENT_MAX) {
    return { ok: false, kind: 'invalid_request', message: `note exceeds ${REWORK_COMMENT_MAX} characters` }
  }
  const task = deps.stores.tasks.get(taskId)
  if (task === undefined) return { ok: false, kind: 'not_found', message: `task '${taskId}' not found` }
  if (task.status === 'done') return { ok: true, task, duplicate: true }
  if (task.status !== 'review') return { ok: false, kind: 'conflict', message: `只能 review→done，当前 ${task.status}` }
  // 人已确认验收：acceptance 为空可能来自历史脏数据（旧版 commander_task_update 允许 `status=review` 无验收项），
  // 也可能是「回合结束自动进 review、报告还没整理」时人直接验收（待报兜底）。都不 409 卡住人，
  // 改为在 timeline 明确标注；离开 review 的迁移会顺带清 reportPending。
  const emptyAcceptance = task.acceptance.length < 1
  const reportPending = task.reportPending !== undefined
  const round = task.round ?? 1
  const digest = noteText !== '' ? `，交接说明：${noteText.slice(0, 200)}` : ''
  const timelineText = reportPending
    ? `第 ${round} 轮验收通过（报告未整理即验收）${digest}`
    : emptyAcceptance
      ? `第 ${round} 轮验收通过（无验收项：历史数据）${digest}`
      : `第 ${round} 轮验收通过${digest}`
  const transition = await transitionTask({ stores: deps.stores, now, ...(deps.onTaskChanged !== undefined ? { onTaskChanged: deps.onTaskChanged } : {}) }, {
    taskId,
    to: 'done',
    actor: 'user_accept',
    timelineType: 'accept',
    round,
    timelineText,
    timelineExtra: {
      actor: 'user',
      changes: [{ field: 'status', before: 'review', after: 'done' }],
    },
    mutate: (_current, at) => ({
      acceptedBy: 'user' as const,
      ...(noteText !== '' ? { acceptNote: { text: noteText, at, round } } : {}),
    }),
  })
  if (!transition.ok) return { ok: false, kind: 'conflict', message: transition.code === 'not_found' ? `task '${taskId}' not found` : transition.message }
  if (transition.changed) {
    try {
      await deps.onStatusChange?.({ taskId, title: transition.task.title, from: 'review', to: 'done', at: transition.task.updatedAt })
    } catch (error) {
      deps.logger?.warn?.(`[commander] task-status notify failed: ${String((error as Error)?.message ?? error)}`)
    }
  }
  deps.onTaskSettled?.(taskId)
  // 首次成功才投递交接材料（[task-unblocked] / 已开工下游的 [task-handoff]）；幂等重复 accept 不重复投。
  if (transition.changed) await deps.dependencyNotifier?.afterHandoff?.(taskId, 'accept')
  return { ok: true, task: transition.task, duplicate: !transition.changed }
}

export interface BlockOptions {
  /** 受阻原因；必填非空。 */
  reason: string
  /** 只标注、不停止 running/queued 工作会话；默认 false（先停会话再落 blocked）。 */
  keepSession?: boolean
  /** CAS：与当前 version 不一致时返回 version_conflict。 */
  expectedVersion?: number
  /** commander_tool：指挥官工具；user_block：看板「暂停会话」人专用入口。 */
  actor?: 'commander_tool' | 'user_block'
}

export type BlockActionFailureCode =
  | TransitionFailureCode
  | 'not_found'
  | 'version_conflict'
  | 'delivery_failed'

export type BlockActionResult =
  | { ok: true; task: TaskRecord; stopped: string[]; skipped: string[]; duplicate: boolean }
  | { ok: false; code: BlockActionFailureCode; message: string; stopped?: string[] }

export type BlockDeps = Pick<TaskActionDeps, 'ctx' | 'stores' | 'now' | 'onTaskChanged' | 'logger'>

/**
 * block 的唯一实现（commander_task_update action=block 与看板暂停共用）。
 * 默认先停止 queued/running 工作会话，再写 blocked；stop 失败返回 delivery_failed 且不写状态（对齐 cancel）。
 * keepSession=true 只标注；block.code='manual'，人工受阻只能 recover 才能回 running。
 */
export async function performBlock(deps: BlockDeps, taskId: string, options: BlockOptions): Promise<BlockActionResult> {
  const now = deps.now ?? (() => Date.now())
  const reason = options.reason.trim()
  const task = deps.stores.tasks.get(taskId)
  if (task === undefined) return { ok: false, code: 'not_found', message: `task '${taskId}' not found` }
  if (!(task.status === 'draft' || task.status === 'proposed' || task.status === 'queued' || task.status === 'running')) {
    return { ok: false, code: 'invalid_status', message: `block is only allowed from draft/proposed/queued/running, current ${task.status}` }
  }
  if (reason === '') return { ok: false, code: 'precondition', message: 'blocked requires a non-empty block reason' }
  if (options.expectedVersion !== undefined && task.version !== options.expectedVersion) {
    return { ok: false, code: 'version_conflict', message: `expected revision ${options.expectedVersion}, current ${task.version}` }
  }
  const active = task.status === 'queued' || task.status === 'running'
  const stop = active && options.keepSession !== true
    ? await stopTaskSessions(deps.ctx, deps.stores, taskId, deps.logger?.warn)
    : { attempted: 0, stopped: [] as string[], skipped: [] as string[], failed: [] as Array<{ sessionId: string; message: string }> }
  if (stop.failed.length > 0) {
    const detail = stop.failed.map((item) => `${item.sessionId}: ${item.message}`).join('; ').slice(0, 600)
    return { ok: false, code: 'delivery_failed', message: `标记受阻前停止工作会话失败：${detail}`, stopped: stop.stopped }
  }
  const stoppedSuffix = stop.stopped.length > 0 ? `；已停止 ${stop.stopped.length} 个关联会话` : ''
  const keptSuffix = active && options.keepSession === true ? '（保留会话）' : ''
  const prefix = options.actor === 'user_block' ? '用户暂停任务' : '指挥官标记受阻'
  const transition = await transitionTask(
    { stores: deps.stores, now, ...(deps.onTaskChanged !== undefined ? { onTaskChanged: deps.onTaskChanged } : {}) },
    {
      taskId,
      to: 'blocked',
      actor: options.actor ?? 'commander_tool',
      context: { blockReason: reason },
      ...(options.expectedVersion !== undefined ? { expectedVersion: options.expectedVersion } : {}),
      timelineType: 'block',
      timelineText: `${prefix}：${reason}${stoppedSuffix}${keptSuffix}`,
      timelineExtra: {
        actor: options.actor === 'user_block' ? 'user' : 'commander',
        changes: [{ field: 'status', before: task.status, after: 'blocked' }],
        reason,
      },
      mutate: (_current, at) => ({ block: { reason, code: 'manual', since: at } }),
    },
  )
  if (!transition.ok) {
    return {
      ok: false,
      code: transition.code,
      message: transition.code === 'version_conflict' && stop.stopped.length > 0
        ? `工作会话已停止，但任务版本在写入前变化；请重新 commander_task_get 后重试（${transition.message}）`
        : transition.message,
      stopped: stop.stopped,
    }
  }
  return { ok: true, task: transition.task, stopped: stop.stopped, skipped: stop.skipped, duplicate: false }
}

const CONTINUE_REQUEST_TTL_MS = 5 * 60 * 1000

export function buildContinueRequestText(task: TaskRecord, comment: string): string {
  const round = task.round ?? 1
  return [
    `[task-continue] taskId=${task.id} round=${round} status=review`,
    `用户在任务看板对「${task.title}」请求继续派发/返工：`,
    comment,
    `请调用 commander_task_dispatch(taskId, prompt=<你写给工作会话的全文，必须包含上面批注原文>, requestId=<新ID>) 继续派发；默认推荐原会话，也可以改选新工作区/新会话。确认后任务进入第 ${round + 1} 轮。`,
    '---',
    `requestId=continue-${task.id}-${round + 1}`,
  ].join('\n')
}

export function createTaskActions(deps: TaskActionDeps) {
  const now = deps.now ?? (() => Date.now())
  const controller = (): SessionControllerService | undefined => deps.ctx.get('sessionController') as SessionControllerService | undefined
  const continueRequests = new Map<string, number>()

  const pruneContinueRequests = (at: number): void => {
    for (const [key, seenAt] of continueRequests) {
      if (at - seenAt > CONTINUE_REQUEST_TTL_MS) continueRequests.delete(key)
    }
  }

  const writeTask = async (taskId: string, mutate: (current: TaskRecord) => TaskRecord): Promise<TaskRecord | null> => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const current = deps.stores.tasks.get(taskId)
      if (current === undefined) return null
      try {
        return await deps.stores.tasks.update(taskId, mutate, current.version)
      } catch (error) {
        if (!(error instanceof Error) || (error as { name?: string }).name !== 'VersionConflictError') throw error
      }
    }
    return null
  }

  return {
    async accept(taskId: string, options: AcceptOptions = {}): Promise<TaskActionResult> {
      return performAccept(deps, taskId, options)
    },

    /**
     * 看板「继续派发」：只写 pendingInstruction + timeline 并通知指挥官；
     * 不直接 prompt 工作会话、不改任务状态。真正的派发由 commander_task_dispatch 确认路径完成。
     */
    async requestContinue(taskId: string, commentRaw?: unknown, requestIdRaw?: unknown): Promise<ContinueRequestResult> {
      const comment = typeof commentRaw === 'string' ? commentRaw.trim() : commentRaw === undefined ? '' : String(commentRaw).trim()
      if (comment.length > REWORK_COMMENT_MAX) {
        return { ok: false, kind: 'invalid_request', message: `comment exceeds ${REWORK_COMMENT_MAX} characters` }
      }
      const task = deps.stores.tasks.get(taskId)
      if (task === undefined) return { ok: false, kind: 'not_found', message: `task '${taskId}' not found` }
      if (task.status !== 'review') return { ok: false, kind: 'conflict', message: `只能对 review 任务继续派发，当前 ${task.status}` }
      if (deps.hasPendingDispatch?.(taskId) === true) {
        return { ok: false, kind: 'conflict', message: '该任务正在等待派发确认，请先处理确认卡或取消确认' }
      }
      const requestId = typeof requestIdRaw === 'string' && requestIdRaw !== '' ? requestIdRaw : undefined
      const at = now()
      if (requestId !== undefined) {
        pruneContinueRequests(at)
        const seen = continueRequests.get(requestId)
        if (seen !== undefined) return { ok: true, task, notified: false, duplicate: true }
      }
      const text = comment !== '' ? comment : '用户请求继续派发（无批注）'
      const updated = await writeTask(taskId, (current) => ({
        ...current,
        pendingInstruction: { text, at, source: 'rework' },
        updatedAt: at,
        lastActivityAt: at,
        timeline: appendTimeline(current.timeline, {
          at,
          type: 'continue_request',
          round: (current.round ?? 1) + 1,
          actor: 'user',
          text: `用户请求继续派发：${text.slice(0, 200)}`,
        }),
      }))
      if (updated === null) return { ok: false, kind: 'conflict', message: 'task version conflict' }
      deps.onTaskChanged?.(updated)

      const deliverer = deps.deliverer
      if (deliverer === undefined) return { ok: false, kind: 'delivery_failed', message: 'commander deliverer is unavailable' }
      const injectionText = buildContinueRequestText(updated, text)
      try {
        await deliverer.deliverContextMessage(injectionText, requestId ?? `continue-${taskId}-${at}`, {
          kind: 'commander-task-continue',
          summary: '任务继续派发请求',
          previewTitle: buildInjectionPreviewTitle('task-continue', { title: updated.title, id: updated.id }),
          metadata: {
            taskId: updated.id,
            round: (updated.round ?? 1) + 1,
            anchorKind: 'continue',
          },
        })
      } catch (error) {
        deps.logger?.warn?.(`[commander] continue request delivery failed: ${String((error as Error)?.message ?? error)}`)
        const message = error instanceof DeliverError ? error.message : String((error as Error)?.message ?? error).slice(0, 200)
        return { ok: false, kind: 'delivery_failed', message }
      }
      if (requestId !== undefined) continueRequests.set(requestId, at)
      return { ok: true, task: updated, notified: true, duplicate: false }
    },
  }
}

export type TaskActions = ReturnType<typeof createTaskActions>
