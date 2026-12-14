// M2 看板 Host 半（m2m3-contract-patch §2.3–§2.7；task-state-machine-final §5.7/§8）：
// 人工 PATCH 只允许 priority/title → tasks + board_edits → 30s 一次性合并注入 [board-edit]；
// archive/restore 走统一迁移入口；任务详情 boardEdits 摘要。
// 状态推进不走看板 PATCH：accept/archive/restore/cancel 是人专用路由，其余由 commander 工具/宿主事件完成。
import { createHash } from 'node:crypto'
import { ARCHIVE_LIST_MAX, BOARD_EDIT_MERGE_MS, BOARD_EDITS_DETAIL_MAX, BOARD_TITLE_MAX } from '../config.ts'
import type { BoardEditRecord, Priority, TaskRecord, TaskStatus } from '../schema.ts'
import type { StoreSet } from '../store/index.ts'
import type { CordisContext } from '../dsh-types.ts'
import type { Deliverer } from '../session/deliver.ts'
import { DeliverError } from '../session/deliver.ts'
import { buildInjectionPreviewTitle } from '../session/preview-title.ts'
import { appendTimeline, VersionConflictError } from '../store/base.ts'
import { transitionTask, restoreTargetOf, cancelledRestoreTargetOf } from '../tasks/state-machine.ts'
import type { DependencyNotifier } from '../tasks/notifications.ts'
import { stopTaskSessions } from '../tasks/stop-sessions.ts'
import { performBlock } from '../tasks/actions.ts'
import { buildEditTimeline } from '../tasks/audit.ts'
import { normalizeRequirement } from '../tasks/requirement.ts'
import type { TaskStatusChange } from '../tasks/status-notices.ts'

export type BoardField = 'priority' | 'title' | 'requirement'

export const BOARD_PRIORITIES: Priority[] = ['low', 'normal', 'high', 'urgent']
const ARCHIVE_SOURCES: TaskStatus[] = ['review', 'done', 'cancelled']

/** 看板事务内的 version 冲突：抛出以回滚，外层映射成 409。 */
class BoardTaskConflict extends Error {
  constructor() {
    super('task version conflict')
    this.name = 'BoardTaskConflict'
  }
}

export interface BoardServiceDeps {
  ctx: CordisContext
  stores: StoreSet
  deliverer: Pick<Deliverer, 'deliverContextMessage'>
  now?: () => number
  /** 合并窗口（测试可缩短；默认 30s）。 */
  mergeWindowMs?: number
  /** 通知 UI（SSE task.updated 等）。 */
  notifyChanged?: (taskId: string, status: TaskStatus) => void
  logger?: { warn?: (message: string) => void }
  /** 依赖提醒：archive(review) 后通知后继；restore 后检查 ready。 */
  dependencyNotifier?: Pick<DependencyNotifier, 'afterDependencyInvalidated' | 'afterTasksChanged' | 'afterUpstreamReopened'>
  /**
   * 人专用状态变更成功后的上报（accept/archive/cancel 之外不调用）。
   * 由 Host 组合根接到 task-status 通知服务：非 running 取消/归档静默进下一轮，running 取消立即触发。
   */
  onStatusChange?: (change: TaskStatusChange) => void | Promise<void>
}

export interface BoardEditView {
  editId: string
  field: string
  before: unknown
  after: unknown
  at: number
  injectedAt: number | null
}

interface MergeRecord {
  taskId: string
  editIds: string[]
  before: Partial<Record<BoardField, unknown>>
  after: Partial<Record<BoardField, unknown>>
  timer: ReturnType<typeof setTimeout> | undefined
}

export function boardEditInjectionKey(taskId: string, editIds: string[]): string {
  return createHash('sha1').update(`${taskId}\0${[...editIds].sort().join(',')}`).digest('hex')
}

/** [board-edit] 注入文本（逐字段 before→after；只同步最终态，不回滚用户改动）。 */
export function buildBoardEditText(task: TaskRecord, merged: MergeRecord): string {
  const lines = [`[board-edit] taskId=${task.id} by=user`]
  for (const field of ['title', 'priority', 'requirement'] as BoardField[]) {
    if (!(field in merged.after)) continue
    lines.push(`${field}: ${String(merged.before[field])} → ${String(merged.after[field])}`)
  }
  lines.push('请同步任务元数据与后续跟进，不要回滚用户改动。')
  const key = boardEditInjectionKey(task.id, merged.editIds)
  lines.push('---', `editIds=${merged.editIds.join(',')} injectionKey=${key}`)
  return lines.join('\n')
}

export interface PatchBoardInput {
  field: unknown
  value: unknown
  editId: unknown
  requestId?: unknown
}

export type PatchBoardResult =
  | { ok: true; task: TaskRecord; boardEdit: { editId: string; injectedAt: number | null }; duplicate: boolean }
  | { ok: false; conflict: true; message: string }
  | { ok: false; invalid: true; message: string; field?: string }

export type BoardTaskActionResult =
  | { ok: true; task: TaskRecord; duplicate: boolean }
  | { ok: false; conflict: true; message: string }
  | { ok: false; invalid: true; message: string }

export interface ArchiveListOptions {
  limit?: number
  cursor?: number
  /** 标题或 id 的大小写不敏感子串（已 trim，≤100）。 */
  q?: string
  status?: 'archived' | 'cancelled'
  workspaceId?: string
  /** updatedAt 毫秒，含。 */
  from?: number
  /** updatedAt 毫秒，不含。 */
  to?: number
}

export interface ArchiveListPage {
  tasks: TaskRecord[]
  nextCursor: number | null
  total: number
  summary: { archivedCount: number; cancelledCount: number; last30dCount: number }
  /** 月份导航：应用 q/status/workspaceId，忽略 from/to；key 为 Host 本地 YYYY-MM，倒序。 */
  months: Array<{ key: string; count: number }>
}

export interface BoardService {
  patchTask(taskId: string, input: PatchBoardInput): Promise<PatchBoardResult>
  archiveTask(taskId: string): Promise<BoardTaskActionResult>
  restoreTask(taskId: string): Promise<BoardTaskActionResult>
  /** 人专用取消：先停 running/queued 会话，失败不落状态；清 pending/block。 */
  cancelTask(taskId: string): Promise<BoardTaskActionResult>
  /** 人专用暂停：停 running/queued/blocked 关联会话，running/queued → blocked(manual)。 */
  pauseTask(taskId: string): Promise<BoardTaskActionResult>
  listArchive(options: ArchiveListOptions): ArchiveListPage
  detailBoardEdits(taskId: string): BoardEditView[]
  /** 启动补注入一次（injectedAt 为空且 at<now 的 edit；失败不风暴）。 */
  backfill(): Promise<void>
  dispose(): void
  pendingMerges(): number
}

const asString = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined)

/** 归档月份 key（Host 本地时区）；与 Client 展示一致。 */
function monthKeyOf(ms: number): string {
  const date = new Date(ms)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

export function createBoardService(deps: BoardServiceDeps): BoardService {
  const now = deps.now ?? (() => Date.now())
  const mergeWindowMs = deps.mergeWindowMs ?? BOARD_EDIT_MERGE_MS
  const merges = new Map<string, MergeRecord>()
  const disposers = new Set<ReturnType<typeof setTimeout>>()
  let disposed = false

  /** 上报失败不阻断人操作：状态已落库，通知服务内部也会把 pending 留给下一轮。 */
  const reportStatusChange = async (change: TaskStatusChange): Promise<void> => {
    try {
      await deps.onStatusChange?.(change)
    } catch (error) {
      deps.logger?.warn?.(`[commander] task-status notify failed: ${String((error as Error)?.message ?? error)}`)
    }
  }

  const clearMergeTimer = (record: MergeRecord): void => {
    if (record.timer !== undefined) {
      clearTimeout(record.timer)
      disposers.delete(record.timer)
      record.timer = undefined
    }
  }

  const markInjected = async (record: MergeRecord, injectedAt: number): Promise<void> => {
    const key = boardEditInjectionKey(record.taskId, record.editIds)
    await deps.stores.transaction(async () => {
      for (let index = 0; index < record.editIds.length; index += 1) {
        const edit = deps.stores.boardEdits.get(record.editIds[index] as string)
        if (edit === undefined) continue
        await deps.stores.boardEdits.put({ ...edit, injectedAt, ...(index === 0 ? { injectionKey: key } : {}) })
      }
    })
  }

  const flush = async (record: MergeRecord): Promise<void> => {
    if (disposed) return
    clearMergeTimer(record)
    merges.delete(record.taskId)
    const task = deps.stores.tasks.get(record.taskId)
    if (task === undefined) return
    const text = buildBoardEditText(task, record)
    const at = now()
    try {
      await deps.deliverer.deliverContextMessage(text, `board-edit-${boardEditInjectionKey(record.taskId, record.editIds).slice(0, 16)}`, {
        kind: 'commander-board-edit',
        summary: '看板人工改动',
        previewTitle: buildInjectionPreviewTitle('board-edit', { title: task.title, id: task.id }),
      })
      await markInjected(record, at)
    } catch (error) {
      // 投递失败不重试风暴：保留 injectedAt 空，等下次编辑/下次启动补一次。
      deps.logger?.warn?.(`[commander] board-edit injection failed: ${String((error as Error)?.message ?? error)}`)
    }
  }

  const scheduleFlush = (record: MergeRecord): void => {
    clearMergeTimer(record)
    const timer = setTimeout(() => {
      void flush(record)
    }, mergeWindowMs)
    timer.unref?.()
    record.timer = timer
    disposers.add(timer)
  }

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

  const service: BoardService = {
    async patchTask(taskId, input) {
      const field = asString(input.field)
      if (field === 'status') {
        return { ok: false, invalid: true, message: 'status 不能通过看板 PATCH 修改：请用 accept/archive/restore/cancel 路由或 commander 工具', field: 'field' }
      }
      if (field === undefined || !['priority', 'title', 'requirement'].includes(field)) {
        return { ok: false, invalid: true, message: 'field must be one of priority|title|requirement', field: 'field' }
      }
      const editId = asString(input.editId)
      if (editId === undefined) return { ok: false, invalid: true, message: 'editId is required', field: 'editId' }
      const task = deps.stores.tasks.get(taskId)
      if (task === undefined) return { ok: false, conflict: true, message: `task '${taskId}' not found` }
      // 幂等：同 editId 重复提交返回首次结果（不重复写/不重复注入）。
      const existing = deps.stores.boardEdits.get(editId)
      if (existing !== undefined) {
        const boardEdit: BoardEditView = {
          editId: existing.id,
          field: existing.field,
          before: existing.before,
          after: existing.after,
          at: existing.at,
          injectedAt: existing.injectedAt ?? null,
        }
        return { ok: true, task, boardEdit, duplicate: true }
      }
      const at = now()
      let before: unknown
      let after: unknown
      let next: TaskRecord
      if (field === 'priority') {
        const value = asString(input.value) as Priority | undefined
        if (value === undefined || !BOARD_PRIORITIES.includes(value)) {
          return { ok: false, invalid: true, message: `priority must be one of ${BOARD_PRIORITIES.join('|')}`, field: 'value' }
        }
        before = task.priority
        after = value
        next = {
          ...task,
          priority: value,
          updatedAt: at,
          timeline: appendTimeline(task.timeline, buildEditTimeline({
            at,
            actor: 'user',
            prefix: '用户改板',
            changes: [{ field: 'priority', before: task.priority, after: value }],
          })),
        }
      } else if (field === 'requirement') {
        // 需求名：人工纠错/改名兜底；空串 = 取消归属（字段移除，与「未设置」同义）。
        const normalized = normalizeRequirement(input.value)
        if (!normalized.ok) return { ok: false, invalid: true, message: normalized.message, field: 'value' }
        const value = normalized.value
        const { requirement: currentRequirement, ...rest } = task
        before = currentRequirement ?? ''
        after = value ?? ''
        next = {
          ...rest,
          ...(value !== undefined ? { requirement: value } : {}),
          updatedAt: at,
          timeline: appendTimeline(task.timeline, buildEditTimeline({
            at,
            actor: 'user',
            prefix: '用户改板',
            changes: [{ field: 'requirement', before: currentRequirement ?? '', after: value ?? '' }],
          })),
        }
      } else {
        const value = typeof input.value === 'string' ? input.value : ''
        if (value.length < 1 || value.length > BOARD_TITLE_MAX) {
          return { ok: false, invalid: true, message: `title length must be 1..${BOARD_TITLE_MAX}`, field: 'value' }
        }
        before = task.title
        after = value
        next = {
          ...task,
          title: value,
          updatedAt: at,
          timeline: appendTimeline(task.timeline, buildEditTimeline({
            at,
            actor: 'user',
            prefix: '用户改板',
            changes: [{ field: 'title', before: task.title, after: value }],
          })),
        }
      }
      const edit: BoardEditRecord = { v: 1, id: editId, taskId, field, before, after, actor: 'user', at }
      let updated: TaskRecord
      try {
        // task 字段 + 审计 edit 必须同事务；否则会出现“任务改了但审计/注入缺失”。
        updated = await deps.stores.transaction(async () => {
          const nextRecord = await writeTask(taskId, () => next)
          if (nextRecord === null) throw new BoardTaskConflict()
          await deps.stores.boardEdits.put(edit)
          return nextRecord
        })
      } catch (error) {
        if (error instanceof BoardTaskConflict) return { ok: false, conflict: true, message: 'task version conflict' }
        throw error
      }
      // 30s 合并：同任务多条 edit 合并为一条注入，只保留最终态。
      const merge = merges.get(taskId) ?? { taskId, editIds: [], before: {}, after: {}, timer: undefined }
      merge.editIds.push(editId)
      merge.before[field as BoardField] = merge.before[field as BoardField] ?? before
      merge.after[field as BoardField] = after
      merges.set(taskId, merge)
      scheduleFlush(merge)
      deps.notifyChanged?.(taskId, updated.status)
      return { ok: true, task: updated, boardEdit: { editId, injectedAt: null }, duplicate: false }
    },

    async cancelTask(taskId) {
      const task = deps.stores.tasks.get(taskId)
      if (task === undefined) return { ok: false, conflict: true, message: `task '${taskId}' not found` }
      if (task.status === 'cancelled') return { ok: true, task, duplicate: true }
      if (task.status === 'done' || task.status === 'archived') {
        return { ok: false, conflict: true, message: `已结束的任务不能取消（当前 ${task.status}）` }
      }
      const stop = await stopTaskSessions(deps.ctx, deps.stores, taskId, deps.logger?.warn)
      if (stop.failed.length > 0) {
        const detail = stop.failed.map((item) => `${item.sessionId}: ${item.message}`).join('; ').slice(0, 600)
        return { ok: false, conflict: true, message: `取消任务前停止工作会话失败：${detail}` }
      }
      const transition = await transitionTask({ stores: deps.stores, now, ...(deps.notifyChanged !== undefined ? { onTaskChanged: (row) => deps.notifyChanged?.(row.id, row.status) } : {}) }, {
        taskId,
        to: 'cancelled',
        actor: 'user_cancel',
        timelineType: 'cancel',
        timelineText: `用户取消任务${stop.stopped.length > 0 ? `；已停止 ${stop.stopped.length} 个关联会话` : ''}`,
        timelineExtra: {
          actor: 'user',
          changes: [{ field: 'status', before: task.status, after: 'cancelled' }],
        },
      })
      if (!transition.ok) return { ok: false, conflict: true, message: transition.message }
      if (transition.changed) {
        await reportStatusChange({ taskId, title: transition.task.title, from: task.status, to: 'cancelled', at: transition.task.updatedAt })
      }
      // 取消成功：依赖它的仍可派发的后继会收到 [task-dependency-blocked]（Host 不改后继状态）。
      await deps.dependencyNotifier?.afterDependencyInvalidated(taskId)
      return { ok: true, task: transition.task, duplicate: !transition.changed }
    },

    async pauseTask(taskId) {
      const task = deps.stores.tasks.get(taskId)
      if (task === undefined) return { ok: false, conflict: true, message: `task '${taskId}' not found` }
      if (!(task.status === 'running' || task.status === 'queued' || task.status === 'blocked')) {
        return { ok: false, conflict: true, message: `只能暂停 running/queued/blocked 任务，当前 ${task.status}` }
      }
      // 已经是 blocked：只补一次停会话（keepSession 留下的会话、历史残留会话）。
      if (task.status === 'blocked') {
        const stop = await stopTaskSessions(deps.ctx, deps.stores, taskId, deps.logger?.warn)
        if (stop.failed.length > 0) {
          const detail = stop.failed.map((item) => `${item.sessionId}: ${item.message}`).join('; ').slice(0, 600)
          return { ok: false, conflict: true, message: `暂停会话失败：${detail}` }
        }
        if (stop.stopped.length === 0) return { ok: true, task, duplicate: true }
        const at = (deps.now ?? (() => Date.now()))()
        try {
          const updated = await deps.stores.tasks.update(taskId, (current) => ({
            ...current,
            updatedAt: at,
            lastActivityAt: at,
            timeline: appendTimeline(current.timeline, {
              at,
              type: 'status',
              actor: 'user',
              text: `用户暂停会话${stop.stopped.length > 0 ? `；已停止 ${stop.stopped.length} 个关联会话` : ''}`,
            }),
          }), task.version)
          deps.notifyChanged?.(updated.id, updated.status)
          return { ok: true, task: updated, duplicate: false }
        } catch (error) {
          if (error instanceof VersionConflictError) return { ok: false, conflict: true, message: 'task version conflict' }
          throw error
        }
      }
      const blocked = await performBlock(
        {
          ctx: deps.ctx,
          stores: deps.stores,
          ...(deps.now !== undefined ? { now: deps.now } : {}),
          ...(deps.notifyChanged !== undefined ? { onTaskChanged: (updated: TaskRecord) => deps.notifyChanged?.(updated.id, updated.status) } : {}),
          ...(deps.logger !== undefined ? { logger: deps.logger } : {}),
        },
        taskId,
        { reason: '用户暂停（看板）', actor: 'user_block' },
      )
      if (!blocked.ok) return { ok: false, conflict: true, message: blocked.message }
      // 人暂停 → 同步给指挥官：与 accept/cancel/archive 同一静默通道（[task-status]），
      // 只在下一个 turn 的第一个 pre-step 注入，不立刻唤醒对话（2026-12-11 第 2 轮口径更正）。
      await reportStatusChange({
        taskId,
        title: blocked.task.title,
        from: task.status,
        to: 'blocked',
        at: blocked.task.updatedAt,
        cause: 'pause',
        round: blocked.task.round ?? 1,
      })
      return { ok: true, task: blocked.task, duplicate: false }
    },

    async archiveTask(taskId) {
      const task = deps.stores.tasks.get(taskId)
      if (task === undefined) return { ok: false, conflict: true, message: `task '${taskId}' not found` }
      if (task.status === 'archived') return { ok: true, task, duplicate: true }
      if (!ARCHIVE_SOURCES.includes(task.status)) return { ok: false, conflict: true, message: `只能从 review|done|cancelled 归档，当前 ${task.status}` }
      const source = task.status
      const transition = await transitionTask({ stores: deps.stores, now, ...(deps.notifyChanged !== undefined ? { onTaskChanged: (row) => deps.notifyChanged?.(row.id, row.status) } : {}) }, {
        taskId,
        to: 'archived',
        actor: 'user_archive',
        timelineText: `已归档（原状态 ${source}）`,
        timelineExtra: { actor: 'user' },
        mutate: (_current, at) => ({ archivedAt: at }),
      })
      if (!transition.ok) return { ok: false, conflict: true, message: transition.message }
      if (!transition.changed) return { ok: true, task: transition.task, duplicate: true }
      await reportStatusChange({ taskId, title: transition.task.title, from: source, to: 'archived', at: transition.task.updatedAt })
      // review 来源归档 = 依赖不会自动满足；cancelled 来源在取消时已通知，不重复。
      if (source === 'review') await deps.dependencyNotifier?.afterDependencyInvalidated(taskId)
      return { ok: true, task: transition.task, duplicate: false }
    },

    async restoreTask(taskId) {
      const task = deps.stores.tasks.get(taskId)
      if (task === undefined) return { ok: false, conflict: true, message: `task '${taskId}' not found` }
      if (task.status !== 'archived' && task.status !== 'cancelled') {
        return { ok: false, conflict: true, message: `只有 archived 或 cancelled 可恢复，当前 ${task.status}` }
      }
      const source = task.status
      const cancelledFrom = task.cancelledFrom
      const target = source === 'archived' ? restoreTargetOf(task) : cancelledRestoreTargetOf(task)
      const transition = await transitionTask({ stores: deps.stores, now, ...(deps.notifyChanged !== undefined ? { onTaskChanged: (row) => deps.notifyChanged?.(row.id, row.status) } : {}) }, {
        taskId,
        to: target,
        actor: 'user_restore',
        timelineType: 'status',
        timelineText: source === 'cancelled'
          ? `从回收站恢复为 ${target}${cancelledFrom !== undefined ? `（取消前状态：${cancelledFrom}）` : '（历史取消记录）'}`
          : `从回收站恢复为 ${target}`,
        timelineExtra: { actor: 'user' },
      })
      if (!transition.ok) return { ok: false, conflict: true, message: transition.message }
      if (source === 'cancelled') {
        // 取消时该上游被视作「已满足/放行」；恢复为活跃态后按现有依赖判定重新变为未满足。
        // 清下游提醒去重并提醒已开工下游复核（Host 不改下游状态，也不改依赖数据语义）。
        await deps.dependencyNotifier?.afterUpstreamReopened?.(taskId)
      }
      // 恢复为 draft/proposed/review 可能让任务自己重新 ready（依赖已满足）。
      await deps.dependencyNotifier?.afterTasksChanged(taskId)
      return { ok: true, task: transition.task, duplicate: !transition.changed }
    },

    listArchive(options) {
      const limit = Math.min(Math.max(Number.isInteger(options.limit) ? (options.limit as number) : 50, 1), ARCHIVE_LIST_MAX)
      const cursor = typeof options.cursor === 'number' && Number.isFinite(options.cursor) ? options.cursor : undefined
      const q = (options.q ?? '').trim().toLowerCase()
      const base = deps.stores.tasks
        .list()
        .filter((task) => task.status === 'archived' || task.status === 'cancelled')
      // 月份导航只看 q/status/workspaceId，不看 from/to，避免选完一个月导航只剩一个月。
      const metaMatched = base.filter((task) => (
        (options.status === undefined || task.status === options.status)
        && (options.workspaceId === undefined || task.workspaceId === options.workspaceId)
        && (q === '' || task.title.toLowerCase().includes(q) || task.id.toLowerCase().includes(q))
      ))
      const inRange = (task: TaskRecord): boolean => (
        (options.from === undefined || task.updatedAt >= options.from)
        && (options.to === undefined || task.updatedAt < options.to)
      )
      const filtered = metaMatched.filter(inRange)
      const sorted = [...filtered].sort((a, b) => b.updatedAt - a.updatedAt)
      const afterCursor = cursor === undefined ? sorted : sorted.filter((task) => task.updatedAt < cursor)
      const page = afterCursor.slice(0, limit)
      const nextCursor = afterCursor.length > limit ? (page[page.length - 1]?.updatedAt ?? null) : null
      const monthCounts = new Map<string, number>()
      for (const task of metaMatched) {
        const key = monthKeyOf(task.updatedAt)
        monthCounts.set(key, (monthCounts.get(key) ?? 0) + 1)
      }
      const months = [...monthCounts.entries()]
        .map(([key, count]) => ({ key, count }))
        .sort((a, b) => b.key.localeCompare(a.key))
      const recentFrom = now() - 30 * 86_400_000
      return {
        tasks: page,
        nextCursor,
        total: filtered.length,
        summary: {
          archivedCount: filtered.filter((task) => task.status === 'archived').length,
          cancelledCount: filtered.filter((task) => task.status === 'cancelled').length,
          last30dCount: filtered.filter((task) => task.updatedAt >= recentFrom).length,
        },
        months,
      }
    },

    detailBoardEdits(taskId) {
      return deps.stores.boardEdits
        .list()
        .filter((edit) => edit.taskId === taskId)
        .sort((a, b) => b.at - a.at)
        .slice(0, BOARD_EDITS_DETAIL_MAX)
        .map((edit) => ({ editId: edit.id, field: edit.field, before: edit.before, after: edit.after, at: edit.at, injectedAt: edit.injectedAt ?? null }))
    },

    async backfill() {
      if (disposed) return
      const stale = deps.stores.boardEdits
        .list()
        .filter((edit) => edit.injectedAt === undefined && edit.at < now())
        .sort((a, b) => a.at - b.at)
      const byTask = new Map<string, BoardEditRecord[]>()
      for (const edit of stale) {
        const list = byTask.get(edit.taskId) ?? []
        list.push(edit)
        byTask.set(edit.taskId, list)
      }
      for (const [taskId, edits] of byTask) {
        const task = deps.stores.tasks.get(taskId)
        if (task === undefined) continue
        const record: MergeRecord = {
          taskId,
          editIds: edits.map((edit) => edit.id),
          before: {},
          after: {},
          timer: undefined,
        }
        for (const edit of edits) {
          record.before[edit.field as BoardField] = record.before[edit.field as BoardField] ?? edit.before
          record.after[edit.field as BoardField] = edit.after
        }
        try {
          await deps.deliverer.deliverContextMessage(buildBoardEditText(task, record), `board-edit-backfill-${boardEditInjectionKey(taskId, record.editIds).slice(0, 16)}`, {
            kind: 'commander-board-edit',
            summary: '看板人工改动',
            previewTitle: buildInjectionPreviewTitle('board-edit', { title: task.title, id: task.id }),
          })
          await markInjected(record, now())
        } catch (error) {
          deps.logger?.warn?.(`[commander] board-edit backfill failed: ${String((error as Error)?.message ?? error)}`)
        }
      }
    },

    dispose() {
      disposed = true
      for (const record of merges.values()) clearMergeTimer(record)
      merges.clear()
      for (const timer of disposers) clearTimeout(timer)
      disposers.clear()
    },

    pendingMerges() {
      return merges.size
    },
  }
  return service
}

export type { DeliverError }
