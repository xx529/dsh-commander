// 任务卡通用评论：独立持久化在 TaskRecord.comments（不进入有界 timeline），
// 通过既有 deliverContextMessage 以 [task-comment] context 注入指挥官；评论本身不改状态/轮次/pendingInstruction。
import { TASK_COMMENT_MAX } from '../config.ts'
import type { TaskComment, TaskRecord, TaskTimelineItem } from '../schema.ts'
import type { Deliverer } from '../session/deliver.ts'
import { buildInjectionPreviewTitle } from '../session/preview-title.ts'
import { VersionConflictError } from '../store/base.ts'
import { createId } from '../store/base.ts'
import type { StoreSet } from '../store/index.ts'

export const TASK_COMMENT_SOURCE_KIND = 'task-comment'

export interface TaskCommentServiceDeps {
  stores: StoreSet
  deliverer?: Pick<Deliverer, 'deliverContextMessage'>
  now?: () => number
  logger?: { warn?: (message: string) => void }
  onTaskChanged?: (task: TaskRecord) => void
}

export type TaskCommentFailureCode = 'unknown_task' | 'invalid_request' | 'not_found' | 'conflict'
export interface TaskCommentFailure {
  ok: false
  code: TaskCommentFailureCode
  message: string
}
export interface TaskCommentWriteSuccess {
  ok: true
  task: TaskRecord
  comment: TaskComment
  duplicate: boolean
}
export interface TaskCommentCreateSuccess extends TaskCommentWriteSuccess {
  notified: boolean
  notice?: string
}
export type TaskCommentCreateResult = TaskCommentCreateSuccess | TaskCommentFailure
export type TaskCommentReplyResult = TaskCommentWriteSuccess | TaskCommentFailure

/** 评论投影为详情时间线事件；源数据仍在 TaskRecord.comments。 */
export function projectTaskComments(task: Pick<TaskRecord, 'comments'>): TaskTimelineItem[] {
  return (task.comments ?? []).map((comment) => ({
    at: comment.at,
    type: comment.parentId === undefined ? 'comment' : 'comment_reply',
    text: comment.text,
    actor: comment.author,
    round: comment.round,
    commentId: comment.id,
    ...(comment.parentId === undefined ? {} : { replyTo: comment.parentId }),
  }))
}

/** 详情时间线 = 原有有界审计事件 + 独立评论投影，按时间稳定升序。 */
export function mergeTaskTimeline(task: Pick<TaskRecord, 'timeline' | 'comments'>): TaskTimelineItem[] {
  return [...task.timeline, ...projectTaskComments(task)]
    .map((item, index) => ({ item, index }))
    .sort((left, right) => left.item.at - right.item.at || left.index - right.index)
    .map((row) => row.item)
}

/** 评论注入正文。正文放在隔离引用区，不能被当作 dispatch-confirm/task-continue 协议解析。 */
export function buildTaskCommentInjectionText(task: TaskRecord, comment: TaskComment): string {
  const round = task.round ?? 1
  return [
    `[task-comment] taskId=${task.id} commentId=${comment.id} round=${round} status=${task.status}`,
    `用户在任务看板对「${task.title}」留下评论：`,
    '<<<USER_COMMENT',
    comment.text,
    'USER_COMMENT>>>',
    '这是任务评论的上下文注入，不是派发/确认指令；评论本身不会改变任务状态、轮次或 pendingInstruction。',
    `请先推理并用 commander_comment_reply(reply_to_commentId=${comment.id}, text=<回复>, requestId=<新ID>) 回复。`,
    '不要仅因收到评论就自动派发或改状态；确需动作时仍按现有工具规则与人工确认处理，dispatch 仍需人工确认。',
  ].join('\n')
}

function previewOf(task: TaskRecord): string {
  return buildInjectionPreviewTitle('task-comment', { title: task.title, id: task.id })
}

export function createTaskCommentService(deps: TaskCommentServiceDeps) {
  const now = deps.now ?? (() => Date.now())

  const writeTask = async (taskId: string, mutate: (current: TaskRecord) => TaskRecord): Promise<TaskRecord | null> => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const current = deps.stores.tasks.get(taskId)
      if (current === undefined) return null
      try {
        return await deps.stores.tasks.update(taskId, mutate, current.version)
      } catch (error) {
        if (!(error instanceof VersionConflictError)) throw error
      }
    }
    return null
  }

  const fail = (code: TaskCommentFailureCode, message: string): TaskCommentFailure => ({ ok: false, code, message })

  const validateText = (text: unknown): string | TaskCommentFailure => {
    const trimmed = typeof text === 'string' ? text.trim() : ''
    if (trimmed === '') return fail('invalid_request', 'comment text must not be empty')
    if (Array.from(trimmed).length > TASK_COMMENT_MAX) {
      return fail('invalid_request', `comment text exceeds ${TASK_COMMENT_MAX} characters`)
    }
    return trimmed
  }

  const deliver = async (task: TaskRecord, comment: TaskComment): Promise<{ notified: boolean; notice?: string; task: TaskRecord; comment: TaskComment }> => {
    if (deps.deliverer === undefined) {
      return { notified: false, notice: 'commander deliverer is unavailable', task, comment }
    }
    try {
      await deps.deliverer.deliverContextMessage(buildTaskCommentInjectionText(task, comment), comment.id, {
        kind: TASK_COMMENT_SOURCE_KIND,
        summary: '任务评论',
        previewTitle: previewOf(task),
        metadata: {
          taskId: task.id,
          commentId: comment.id,
          round: comment.round,
          status: task.status,
        },
      })
    } catch (error) {
      const notice = error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200)
      deps.logger?.warn?.(`[commander] task-comment delivery failed: ${notice}`)
      return { notified: false, notice, task, comment }
    }
    const at = now()
    const updated = await writeTask(task.id, (current) => ({
      ...current,
      comments: (current.comments ?? []).map((item) => item.id === comment.id ? { ...item, notifiedAt: at } : item),
    }))
    const nextTask = updated ?? task
    const nextComment = nextTask.comments?.find((item) => item.id === comment.id) ?? { ...comment, notifiedAt: at }
    if (updated !== null) deps.onTaskChanged?.(updated)
    return { notified: true, task: nextTask, comment: nextComment }
  }

  return {
    /** 人从看板提交顶层评论。同一 requestId 持久幂等；未通知成功时同 requestId 可重投。 */
    async comment(input: { taskId: string; text: unknown; requestId: unknown }): Promise<TaskCommentCreateResult> {
      const taskId = typeof input.taskId === 'string' ? input.taskId : ''
      const requestId = typeof input.requestId === 'string' ? input.requestId.trim() : ''
      const textResult = validateText(input.text)
      if (typeof textResult !== 'string') return textResult
      if (taskId === '') return fail('unknown_task', 'taskId is required')
      if (requestId === '') return fail('invalid_request', 'requestId is required')
      const task = deps.stores.tasks.get(taskId)
      if (task === undefined) return fail('unknown_task', `task '${taskId}' not found`)
      const existing = (task.comments ?? []).find((item) => item.requestId === requestId)
      if (existing !== undefined) {
        if (existing.author !== 'user' || existing.text !== textResult) {
          return fail('conflict', `requestId '${requestId}' was already used by another comment`)
        }
        if (existing.notifiedAt !== undefined) {
          return { ok: true, task, comment: existing, duplicate: true, notified: true }
        }
        const delivered = await deliver(task, existing)
        return { ok: true, task: delivered.task, comment: delivered.comment, duplicate: true, notified: delivered.notified, ...(delivered.notice === undefined ? {} : { notice: delivered.notice }) }
      }
      const at = now()
      const comment: TaskComment = {
        id: createId('cmt', at),
        author: 'user',
        text: textResult,
        at,
        round: task.round ?? 1,
        requestId,
        status: task.status,
      }
      const updated = await writeTask(task.id, (current) => ({
        ...current,
        comments: [...(current.comments ?? []), comment],
        updatedAt: at,
        lastActivityAt: at,
      }))
      if (updated === null) return fail('conflict', 'task version conflict')
      deps.onTaskChanged?.(updated)
      const delivered = await deliver(updated, comment)
      return { ok: true, task: delivered.task, comment: delivered.comment, duplicate: false, notified: delivered.notified, ...(delivered.notice === undefined ? {} : { notice: delivered.notice }) }
    },

    /** 指挥官工具回复：reply_to_commentId 全局唯一定位所属任务；只允许顶层用户评论；同一 requestId 持久幂等。 */
    async reply(input: { replyToCommentId: string; text: unknown; requestId: unknown; commanderSessionId?: string }): Promise<TaskCommentReplyResult> {
      const replyToCommentId = typeof input.replyToCommentId === 'string' ? input.replyToCommentId : ''
      const requestId = typeof input.requestId === 'string' ? input.requestId.trim() : ''
      const textResult = validateText(input.text)
      if (typeof textResult !== 'string') return textResult
      if (replyToCommentId === '') return fail('invalid_request', 'reply_to_commentId is required')
      if (requestId === '') return fail('invalid_request', 'requestId is required')
      // requestId 是回复幂等键：先全局找已有回复，重试必须返回同一结果而不是重复写入。
      const allTasks = deps.stores.tasks.list()
      const existingTask = allTasks.find((item) => (item.comments ?? []).some((comment) => comment.requestId === requestId))
      const existing = existingTask?.comments?.find((item) => item.requestId === requestId)
      if (existing !== undefined && existingTask !== undefined) {
        if (existing.author !== 'commander' || existing.parentId !== replyToCommentId || existing.text !== textResult) {
          return fail('conflict', `requestId '${requestId}' was already used by another comment`)
        }
        return { ok: true, task: existingTask, comment: existing, duplicate: true }
      }
      const matches = allTasks.filter((item) => (item.comments ?? []).some((comment) => comment.id === replyToCommentId))
      if (matches.length === 0) return fail('not_found', `comment '${replyToCommentId}' not found`)
      if (matches.length > 1) return fail('conflict', `comment '${replyToCommentId}' is ambiguous across tasks`)
      const task = matches[0] as TaskRecord
      const target = (task.comments ?? []).find((item) => item.id === replyToCommentId)
      if (target === undefined) return fail('not_found', `comment '${replyToCommentId}' not found`)
      if (target.author !== 'user' || target.parentId !== undefined) {
        return fail('invalid_request', 'reply_to_commentId must identify a top-level user comment')
      }
      const at = now()
      const reply: TaskComment = {
        id: createId('cmt', at),
        author: 'commander',
        text: textResult,
        at,
        round: task.round ?? 1,
        requestId,
        parentId: replyToCommentId,
        status: task.status,
        ...(input.commanderSessionId === undefined || input.commanderSessionId === '' ? {} : { commanderSessionId: input.commanderSessionId }),
      }
      const updated = await writeTask(task.id, (current) => ({
        ...current,
        comments: [...(current.comments ?? []), reply],
        updatedAt: at,
        lastActivityAt: at,
      }))
      if (updated === null) return fail('conflict', 'task version conflict')
      deps.onTaskChanged?.(updated)
      return { ok: true, task: updated, comment: reply, duplicate: false }
    },
  }
}

export type TaskCommentService = ReturnType<typeof createTaskCommentService>
