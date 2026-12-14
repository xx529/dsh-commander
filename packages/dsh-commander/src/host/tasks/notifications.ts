// 依赖提醒与交接说明（`task-state-machine-final.md` §6.3/§6.4 + accept-handoff 解耦补丁）。
// Host 只提醒 commander，不自动派发、不自动改后继状态；一次只投一条 [task-unblocked]，
// 下一条在 commander_task_dispatch 成功/拒绝后 pump。投递失败不写 dependencyNotifiedAt，留待下次重试。
//
// 交接说明不再绑定 accept：
// - 交接材料 = 上游的 acceptNote（人验收时写，优先）或 reportSummary（报告更早可用时的兜底）；
// - 未终结后继分两类投递：可派发的 draft/proposed → [task-unblocked]（带全部上游交接材料）；
//   已开工的 queued/running/blocked/review → [task-handoff] 补投（不要求派发、不改状态）。
import type { TaskRecord, TaskTimelineItem } from '../schema.ts'
import type { StoreSet } from '../store/index.ts'
import type { Deliverer } from '../session/deliver.ts'
import { DeliverError } from '../session/deliver.ts'
import { buildInjectionPreviewTitle } from '../session/preview-title.ts'
import { VersionConflictError } from '../store/base.ts'
import { dependentsOf, isReady, edgeSatisfied, edgeMode, gatingWaitingFor } from './dependencies.ts'

export interface DependencyNotifierDeps {
  stores: StoreSet
  deliverer: Pick<Deliverer, 'deliverContextMessage'>
  now?: () => number
  logger?: { warn?: (message: string) => void }
  /** 有全局未决确认卡时不投新提醒，避免把旧卡顶掉。 */
  hasPendingDispatch?: () => boolean
}

/** 交接材料的来源：人验收 / 报告整理（后者更早可用，作为 acceptNote 的兜底）。 */
export type HandoffTrigger = 'accept' | 'report'
/** [task-unblocked] 的放行原因：验收 / 报告 / 上游取消或归档（边视为满足）。 */
export type UnblockTrigger = HandoffTrigger | 'cancelled'

export interface HandoffNote {
  taskId: string
  title: string
  source: HandoffTrigger
  text: string
  at: number
  round?: number
  /** 上游当前状态：用于区分「报告先到、尚未验收」与「人验收未留说明、沿用报告结论」。 */
  upstreamStatus: TaskRecord['status']
}

export interface DependencyNotifier {
  /**
   * 上游产生交接材料（验收完成 / 报告整理完）后：
   * 给已开工的未终结后继补投 [task-handoff]，并把 ready 的后继入队（一次一条 [task-unblocked]）。
   * 不传 trigger 视为验收（accept）。
   */
  afterHandoff(taskId: string, trigger?: HandoffTrigger): Promise<void>
  /** cancel/archive(review) 后：对仍在 draft/proposed 的后继注入 [task-dependency-blocked]。 */
  /** cancel/archive 后：上游边视为满足，把因此 ready 的后继入队（文案注明上游已取消）。 */
  afterDependencyInvalidated(taskId: string): Promise<void>
  /** report(blocked) 后：不开闸，给未终结后继补一条受阻通知。 */
  afterReportBlocked(taskId: string): Promise<void>
  /** 上游返工（review/done → queued 等）：已开工下游收 [task-upstream-reopened]，并清下游 notifiedAt。 */
  afterUpstreamReopened(taskId: string): Promise<void>
  /** 人改依赖档位后：清本任务 notifiedAt，门控已放行则入队。 */
  afterGateChanged(taskId: string): Promise<void>
  /** 人补/删依赖后：draft/proposed 走 ready 入队；已开工下游若有新材料立即补投 [task-handoff]。 */
  afterDependenciesBackfilled(taskId: string): Promise<void>
  /** set_dependencies/recover/restore 后：把 ready 的后继入队并投一条。 */
  afterTasksChanged(taskId?: string): Promise<void>
  /** dispatch 成功/拒绝后：投下一条（若有）。 */
  afterDispatchSettled(): Promise<void>
  /** Host 启动补一次：ready 且 dependencyNotifiedAt 缺省的任务。 */
  backfill(): Promise<void>
  pump(): Promise<void>
  pending(): number
  dispose(): void
}

interface QueueEntry {
  taskId: string
  /** 触发本次就绪的交接来源，用于提醒文案；backfill/改依赖时缺省。 */
  trigger?: UnblockTrigger
  /** 触发本次就绪的上游任务（用于「依赖解锁 · <上游标题>」）；backfill/改依赖时缺省。 */
  sourceTaskId?: string
}

/** 已开工（尚未终结）的后继：这类任务不会再走 [task-unblocked]，只补投交接说明。 */
const STARTED_STATUSES: ReadonlySet<TaskRecord['status']> = new Set(['queued', 'running', 'blocked', 'review'])

/**
 * 收集任务所有上游的交接材料（按 dependsOn 顺序）。
 * acceptNote 优先；同一上游没有验收说明时退回 reportSummary（报告比 acceptNote 更早可用）。
 */
export function collectHandoffNotes(task: Pick<TaskRecord, 'dependsOn'>, lookup: (id: string) => TaskRecord | undefined): HandoffNote[] {
  const notes: HandoffNote[] = []
  for (const dependencyId of task.dependsOn ?? []) {
    const dependency = lookup(dependencyId)
    if (dependency === undefined) continue
    const acceptNote = dependency.acceptNote
    if (acceptNote !== undefined && acceptNote.text.trim() !== '') {
      notes.push({
        taskId: dependency.id,
        title: dependency.title,
        source: 'accept',
        text: acceptNote.text,
        at: acceptNote.at,
        upstreamStatus: dependency.status,
        ...(acceptNote.round !== undefined ? { round: acceptNote.round } : {}),
      })
      continue
    }
    const reportSummary = dependency.reportSummary
    if (reportSummary !== undefined && reportSummary.text.trim() !== '') {
      notes.push({
        taskId: dependency.id,
        title: dependency.title,
        source: 'report',
        text: reportSummary.text,
        at: reportSummary.at,
        upstreamStatus: dependency.status,
        ...(reportSummary.round !== undefined ? { round: reportSummary.round } : {}),
      })
    }
  }
  return notes
}

function handoffLines(notes: readonly HandoffNote[]): string[] {
  if (notes.length === 0) return []
  const lines = ['交接说明（请原文写进下游任务下一次的 prompt）：']
  for (const note of notes) {
    const round = note.round === undefined ? '' : `，第 ${note.round} 轮`
    // F1：报告兜底只有在上游还没验收时才说「尚未验收」；已 done 时明确「人验收未留说明」。
    const reportSuffix = note.upstreamStatus === 'done'
      ? '（人验收未留说明，沿用报告结论）'
      : '（报告先到，尚未验收）'
    const header = note.source === 'accept'
      ? `- 上游「${note.title}」（taskId=${note.taskId}）验收时留下的交接说明${round}：`
      : `- 上游「${note.title}」（taskId=${note.taskId}）整理的报告结论${round}${reportSuffix}：`
    lines.push(header, note.text)
  }
  return lines
}

export function buildUnblockedText(task: TaskRecord, lookup: (id: string) => TaskRecord | undefined, trigger?: UnblockTrigger): string {
  const deps = task.dependsOn ?? []
  const reasonLine = trigger === 'report'
    ? '上游报告已整理（delivered），报告档依赖已满足。'
    : trigger === 'accept'
      ? '上游已验收，依赖已满足（验收后档位；done 也满足报告档）。'
      : trigger === 'cancelled'
        ? '上游已取消或归档，该依赖边视为已满足。'
        : '依赖已全部满足。'
  const lines = [`[task-unblocked] taskId=${task.id} status=${task.status}`, `${reasonLine}本任务可以派发。`]
  lines.push(...handoffLines(collectHandoffNotes(task, lookup)))
  lines.push(`请调用 commander_task_dispatch(taskId=${task.id}, requestId=<新ID>, prompt=<你写给工作会话的全文>) 派发。`)
  lines.push('首次仍走确认（或按 autoDispatch 配置自动派发）。本次只提醒，不改任务状态。')
  lines.push('---', `dependsOn=${deps.join(',')}`)
  return lines.join('\n')
}

/** 已开工下游的交接说明补投文案：不要求派发、不改状态，只要求下次写 prompt 时带上。 */
export function buildHandoffText(task: TaskRecord, notes: readonly HandoffNote[]): string {
  return [
    `[task-handoff] taskId=${task.id} status=${task.status}`,
    '上游交接材料已更新；该下游已经开始，不要重复派发，也不要自行改它的状态。',
    ...handoffLines(notes),
    '请在下一次给该任务写 prompt（新的首派或续派）时把交接说明原文写进去；已开始的工作会话不会被撤回。',
    '---',
    `dependsOn=${(task.dependsOn ?? []).join(',')}`,
  ].join('\n')
}

/** 补投审计：写在下游任务 timeline（Host 重启后 handoffSeen 仍在，不会重复补投）。 */
function appendHandoffTimeline(task: TaskRecord, at: number, notes: readonly HandoffNote[]): TaskTimelineItem[] {
  return [...task.timeline, {
    at,
    type: 'status' as const,
    actor: 'host' as const,
    text: `补投上游交接说明 ${notes.length} 条（${notes.map((note) => note.title).join('、')}）`,
  }].slice(-100)
}

/** 上游 report(blocked)：不开闸，给未终结后继补一条受阻通知。 */
export function buildUpstreamBlockedText(task: TaskRecord, source: TaskRecord): string {
  const reason = (source.block?.reason ?? source.reportSummary?.text ?? '').trim()
  return [
    `[task-dependency-blocked] taskId=${task.id}`,
    `上游「${source.title}」（taskId=${source.id}）本轮报告结果为 blocked，依赖不会因这次报告放行。`,
    ...(reason !== '' ? [`受阻原因（上游）：${reason.slice(0, 300)}`] : []),
    '请决定：等待上游处理、请人调整依赖档位，或取消本任务；Host 未改动本任务状态。',
    '---',
    `dependsOn=${(task.dependsOn ?? []).join(',')}`,
  ].join('\n')
}

/** 上游返工（review/done 回到 queued 等）：已开工下游的放行结论可能过期。 */
export function buildUpstreamReopenedText(task: TaskRecord, source: TaskRecord): string {
  return [
    `[task-upstream-reopened] taskId=${task.id}`,
    `上游「${source.title}」（taskId=${source.id}）已回到 ${source.status}（返工/续派或回收站恢复），此前的放行结论可能过期。`,
    'Host 不会自动停止下游；请在需要时复核下游结论，或暂停/取消它。',
    '---',
    `dependsOn=${(task.dependsOn ?? []).join(',')}`,
  ].join('\n')
}

export function buildDependencyBlockedText(task: TaskRecord, invalidated: TaskRecord): string {
  const deps = task.dependsOn ?? []
  return [
    `[task-dependency-blocked] taskId=${task.id}`,
    `依赖任务 ${invalidated.title}（taskId=${invalidated.id}）已取消/归档（未验收），${task.id} 的依赖不会自动满足。`,
    `请决定：取消 ${task.id}、修改依赖，或新建替代任务；Host 未改动 ${task.id} 的状态。`,
    '---',
    `dependsOn=${deps.join(',')}`,
  ].join('\n')
}

export function createDependencyNotifier(deps: DependencyNotifierDeps): DependencyNotifier {
  const now = deps.now ?? (() => Date.now())
  const queue: QueueEntry[] = []
  const queued = new Set<string>()
  let pumping = false
  let disposed = false
  const lookup = (id: string): TaskRecord | undefined => deps.stores.tasks.get(id)
  /** 进程内加速；真正的去重以任务行 `handoffSeen` 为准（Host 重启不重复补投，F4）。 */
  const deliveredHandoff = new Set<string>()

  const enqueue = (entries: readonly QueueEntry[]): void => {
    for (const entry of entries) {
      if (queued.has(entry.taskId)) continue
      queued.add(entry.taskId)
      queue.push(entry)
    }
  }

  const readyDependents = (taskId: string, trigger?: UnblockTrigger): QueueEntry[] => {
    const tasks = deps.stores.tasks.list()
    return dependentsOf(tasks, taskId)
      .filter((task) => (task.status === 'draft' || task.status === 'proposed') && (task.dependsOn?.length ?? 0) > 0 && isReady(task, lookup) && task.dependencyNotifiedAt === undefined)
      .sort((left, right) => left.updatedAt - right.updatedAt)
      .map((task) => ({ taskId: task.id, sourceTaskId: taskId, ...(trigger !== undefined ? { trigger } : {}) }))
  }

  const markNotified = async (taskId: string, at: number): Promise<void> => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const current = deps.stores.tasks.get(taskId)
      if (current === undefined) return
      if (current.dependencyNotifiedAt !== undefined) return
      try {
        await deps.stores.tasks.update(taskId, (task) => ({ ...task, dependencyNotifiedAt: at }), current.version)
        return
      } catch (error) {
        if (!(error instanceof VersionConflictError)) throw error
      }
    }
  }

  const pump = async (): Promise<void> => {
    if (pumping || disposed) return
    if (deps.hasPendingDispatch?.() === true) return
    pumping = true
    try {
      while (!disposed && queue.length > 0) {
        const entry = queue[0] as QueueEntry
        queue.shift()
        queued.delete(entry.taskId)
        const task = deps.stores.tasks.get(entry.taskId)
        if (task === undefined || (task.status !== 'draft' && task.status !== 'proposed') || task.dependencyNotifiedAt !== undefined) continue
        if (!isReady(task, lookup)) continue
        const at = now()
        // 对象优先「刚完成、使这条边放行」的上游；backfill/改依赖没有单一上游时取第一条依赖，
        // 都没有才退回本任务标题。
        const unlockedBy = entry.sourceTaskId !== undefined
          ? lookup(entry.sourceTaskId)
          : (task.dependsOn?.[0] === undefined ? undefined : lookup(task.dependsOn[0]))
        try {
          await deps.deliverer.deliverContextMessage(buildUnblockedText(task, lookup, entry.trigger), `task-unblocked-${task.id}-${entry.trigger ?? 'auto'}-${String(at)}`, {
            kind: 'commander-task-unblocked',
            summary: '依赖已满足，可派发',
            previewTitle: buildInjectionPreviewTitle(
              'task-unblocked',
              unlockedBy === undefined
                ? { title: task.title, id: task.id }
                : { title: unlockedBy.title, id: unlockedBy.id },
            ),
          })
          await markNotified(task.id, at)
          return // 一次只投一条；下一条等 dispatch 结算后再 pump
        } catch (error) {
          // 失败留在队首，下一次交接/启动重试；不写 dependencyNotifiedAt。
          queue.unshift(entry)
          queued.add(entry.taskId)
          const message = error instanceof DeliverError ? error.message : String((error as Error)?.message ?? error)
          deps.logger?.warn?.(`[commander] task-unblocked delivery failed: ${message}`)
          return
        }
      }
    } finally {
      pumping = false
    }
  }

  /** 交接材料键（不包含下游 id；落库在下游任务的 handoffSeen 里）。 */
  const handoffKey = (note: HandoffNote): string => `${note.taskId}:${String(note.at)}:${note.source}`
  const memoryKey = (dependentId: string, note: HandoffNote): string => `${dependentId}|${handoffKey(note)}`
  /** 已补投键最多保留 50 个（每份材料一个），防止任务行无限增长。 */
  const HANDOFF_SEEN_MAX = 50

  const persistHandoffSeen = async (taskId: string, keys: readonly string[]): Promise<void> => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const current = deps.stores.tasks.get(taskId)
      if (current === undefined) return
      const seen = new Set(current.handoffSeen ?? [])
      for (const key of keys) seen.add(key)
      const next = [...seen].slice(-HANDOFF_SEEN_MAX)
      try {
        await deps.stores.tasks.update(taskId, (task) => ({ ...task, handoffSeen: next }), current.version)
        return
      } catch (error) {
        if (!(error instanceof VersionConflictError)) throw error
      }
    }
  }

  /** 给单个已开工下游补投未送达的交接材料（一条消息内含全部新材料）。 */
  const deliverHandoffFor = async (task: TaskRecord): Promise<void> => {
    if (!STARTED_STATUSES.has(task.status)) return
    const seen = new Set(task.handoffSeen ?? [])
    const fresh = collectHandoffNotes(task, lookup)
      .filter((note) => !seen.has(handoffKey(note)) && !deliveredHandoff.has(memoryKey(task.id, note)))
    if (fresh.length === 0) return
    const fingerprint = fresh.map((note) => handoffKey(note)).join(',')
    try {
      const firstNote = fresh[0]
      await deps.deliverer.deliverContextMessage(buildHandoffText(task, fresh), `task-handoff-${task.id}-${fingerprint}`, {
        kind: 'commander-task-handoff',
        summary: '上游交接说明可补投',
        previewTitle: buildInjectionPreviewTitle(
          'task-handoff',
          firstNote === undefined
            ? { title: task.title, id: task.id }
            : { title: firstNote.title, id: firstNote.taskId },
          fresh.length > 1 ? ` 等${fresh.length}条` : '',
        ),
      })
      const keys = fresh.map((note) => handoffKey(note))
      for (const note of fresh) deliveredHandoff.add(memoryKey(task.id, note))
      await persistHandoffSeen(task.id, keys)
      // 审计：补投记录进下游任务 timeline（不写 dependencyNotifiedAt）。
      const at = now()
      const current = deps.stores.tasks.get(task.id)
      if (current !== undefined) {
        await deps.stores.tasks.update(task.id, (row) => ({
          ...row,
          updatedAt: row.updatedAt,
          timeline: appendHandoffTimeline(row, at, fresh),
        }), current.version).catch(() => undefined)
      }
    } catch (error) {
      deps.logger?.warn?.(`[commander] task-handoff delivery failed: ${String((error as Error)?.message ?? error)}`)
    }
  }

  /**
   * 未终结后继的交接说明补投：下游已开工（queued/running/blocked/review）时，
   * acceptNote/reportSummary 无法再随 [task-unblocked] 送达，单独投 [task-handoff]。
   * 去重持久化在下游任务行的 `handoffSeen`（F4：Host 重启不重复补投），并写一条 timeline 审计。
   */
  const notifyHandoffSupplements = async (taskId: string): Promise<void> => {
    const tasks = deps.stores.tasks.list()
    const targets = dependentsOf(tasks, taskId).sort((left, right) => left.updatedAt - right.updatedAt)
    for (const task of targets) await deliverHandoffFor(task)
  }

  const notifyReportBlocked = async (source: TaskRecord): Promise<void> => {
    const tasks = deps.stores.tasks.list()
    const dependents = dependentsOf(tasks, source.id)
      .filter((task) => task.status !== 'done' && task.status !== 'cancelled' && task.status !== 'archived')
      .sort((left, right) => left.updatedAt - right.updatedAt)
    for (const task of dependents) {
      try {
        await deps.deliverer.deliverContextMessage(buildUpstreamBlockedText(task, source), `task-dependency-blocked-report-${task.id}-${String(now())}`, {
          kind: 'commander-task-dependency-blocked',
          summary: '上游报告受阻，依赖未放行',
          previewTitle: buildInjectionPreviewTitle('task-upstream-blocked', { title: task.title, id: task.id }),
        })
      } catch (error) {
        deps.logger?.warn?.(`[commander] task-dependency-blocked delivery failed: ${String((error as Error)?.message ?? error)}`)
      }
    }
  }

  const notifyBlocked = async (source: TaskRecord): Promise<void> => {
    const tasks = deps.stores.tasks.list()
    const dependents = dependentsOf(tasks, source.id)
      .filter((task) => task.status === 'draft' || task.status === 'proposed')
      .sort((left, right) => left.updatedAt - right.updatedAt)
    for (const task of dependents) {
      try {
        await deps.deliverer.deliverContextMessage(buildDependencyBlockedText(task, source), `task-dependency-blocked-${task.id}-${String(now())}`, {
          kind: 'commander-task-dependency-blocked',
          summary: '依赖任务已取消/归档',
          previewTitle: buildInjectionPreviewTitle('task-dependency-blocked', { title: task.title, id: task.id }),
        })
      } catch (error) {
        deps.logger?.warn?.(`[commander] task-dependency-blocked delivery failed: ${String((error as Error)?.message ?? error)}`)
      }
    }
  }

  return {
    async afterHandoff(taskId, trigger) {
      // 先补投给已开工的后继（信息型，不受单确认卡门控）；再把可派发的后继入队。
      await notifyHandoffSupplements(taskId)
      enqueue(readyDependents(taskId, trigger))
      await pump()
    },
    async afterDependencyInvalidated(taskId) {
      const source = deps.stores.tasks.get(taskId)
      if (source === undefined) return
      // 用户决策 7：上游取消/归档 → 该边视为已满足；把因此 ready 的后继入队（文案注明上游已取消）。
      if (source.status === 'cancelled' || source.status === 'archived') {
        enqueue(readyDependents(taskId, 'cancelled'))
        await pump()
        return
      }
      await notifyBlocked(source)
    },
    async afterReportBlocked(taskId) {
      const source = deps.stores.tasks.get(taskId)
      if (source === undefined) return
      await notifyReportBlocked(source)
    },
    async afterUpstreamReopened(taskId) {
      const source = deps.stores.tasks.get(taskId)
      if (source === undefined) return
      const tasks = deps.stores.tasks.list()
      const dependents = dependentsOf(tasks, taskId)
        .filter((task) => task.status !== 'done' && task.status !== 'cancelled' && task.status !== 'archived')
        .sort((left, right) => left.updatedAt - right.updatedAt)
      const at = now()
      for (const task of dependents) {
        // 清下游 notifiedAt：上游再次完成时需要重新提醒。
        for (let attempt = 0; attempt < 3; attempt += 1) {
          const current = deps.stores.tasks.get(task.id)
          if (current === undefined || current.dependencyNotifiedAt === undefined) break
          try {
            await deps.stores.tasks.update(task.id, (row) => {
              const { dependencyNotifiedAt: _drop, ...rest } = row
              void _drop
              return rest
            }, current.version)
            break
          } catch (error) {
            if (!(error instanceof VersionConflictError)) throw error
          }
        }
        if (!STARTED_STATUSES.has(task.status)) continue
        try {
          await deps.deliverer.deliverContextMessage(buildUpstreamReopenedText(task, source), `task-upstream-reopened-${task.id}-${String(at)}`, {
            kind: 'commander-task-upstream-reopened',
            summary: '上游返工，放行结论可能过期',
            previewTitle: buildInjectionPreviewTitle('task-upstream-reopened', { title: task.title, id: task.id }),
          })
        } catch (error) {
          deps.logger?.warn?.(`[commander] task-upstream-reopened delivery failed: ${String((error as Error)?.message ?? error)}`)
        }
      }
    },
    async afterGateChanged(taskId) {
      // 改档位后清本任务 notifiedAt；门控已放行则重新入队（放宽立即解锁，收紧只是不再提醒）。
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const current = deps.stores.tasks.get(taskId)
        if (current === undefined || current.dependencyNotifiedAt === undefined) break
        try {
          await deps.stores.tasks.update(taskId, (row) => {
            const { dependencyNotifiedAt: _drop, ...rest } = row
            void _drop
            return rest
          }, current.version)
          break
        } catch (error) {
          if (!(error instanceof VersionConflictError)) throw error
        }
      }
      const latest = deps.stores.tasks.get(taskId)
      if (latest !== undefined && (latest.status === 'draft' || latest.status === 'proposed') && (latest.dependsOn?.length ?? 0) > 0 && isReady(latest, lookup) && latest.dependencyNotifiedAt === undefined) {
        enqueue([{ taskId, trigger: 'report' }])
      }
      await pump()
    },
    async afterDependenciesBackfilled(taskId) {
      // 人补/删依赖：只对下一次派发生效，不打断当前会话。
      const task = deps.stores.tasks.get(taskId)
      if (task === undefined) return
      if (task.status === 'draft' || task.status === 'proposed') {
        if ((task.dependsOn?.length ?? 0) > 0 && isReady(task, lookup) && task.dependencyNotifiedAt === undefined) {
          enqueue([{ taskId }])
        }
        await pump()
        return
      }
      // 已开工（queued/running/blocked/review）：新上游若已有 acceptNote/reportSummary，立即补投一条
      // [task-handoff]；没有材料就等上游下次 accept/report（afterHandoff 会经 dependentsOf 找到新边）。
      await deliverHandoffFor(task)
    },
    async afterTasksChanged(taskId) {
      if (taskId !== undefined) {
        // 任务本身也可能刚变成 ready（例如被恢复/改依赖），以及它的依赖刚变化。
        const task = deps.stores.tasks.get(taskId)
        if (task !== undefined && (task.status === 'draft' || task.status === 'proposed') && (task.dependsOn?.length ?? 0) > 0 && isReady(task, lookup) && task.dependencyNotifiedAt === undefined) {
          enqueue([{ taskId }])
        }
        enqueue(readyDependents(taskId))
      } else {
        enqueue(deps.stores.tasks.list()
          .filter((task) => (task.status === 'draft' || task.status === 'proposed') && (task.dependsOn?.length ?? 0) > 0 && isReady(task, lookup) && task.dependencyNotifiedAt === undefined)
          .map((task) => ({ taskId: task.id })))
      }
      await pump()
    },
    async afterDispatchSettled() {
      await pump()
    },
    async backfill() {
      enqueue(deps.stores.tasks.list()
        .filter((task) => (task.status === 'draft' || task.status === 'proposed') && (task.dependsOn?.length ?? 0) > 0 && isReady(task, lookup) && task.dependencyNotifiedAt === undefined)
        .sort((left, right) => left.updatedAt - right.updatedAt)
        .map((task) => ({ taskId: task.id })))
      await pump()
    },
    pump,
    pending: () => queue.length,
    dispose() {
      disposed = true
      queue.length = 0
      queued.clear()
      deliveredHandoff.clear()
    },
  }
}
