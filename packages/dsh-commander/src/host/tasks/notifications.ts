// 依赖提醒与交接说明（`task-state-machine-final.md` §6.3/§6.4 + accept-handoff 解耦补丁）。
// Host 只提醒 commander，不自动派发、不自动改后继状态；一次只投一条 [task-unblocked]，
// 下一条在 commander_task_dispatch 成功/拒绝后 pump。投递失败不写 dependencyNotifiedAt，留待下次重试。
//
// 交接说明不再绑定 accept：
// - 交接材料 = 上游的 acceptNote（人验收时写，优先）或 reportSummary（报告更早可用时的兜底）；
// - 未终结后继分两类投递：可派发的 draft/proposed → [task-unblocked]（带全部上游交接材料）；
//   已开工的 queued/running/blocked/review → [task-handoff] 补投（不要求派发、不改状态）。
import type { TaskRecord } from '../schema.ts'
import type { StoreSet } from '../store/index.ts'
import type { Deliverer } from '../session/deliver.ts'
import { DeliverError } from '../session/deliver.ts'
import { VersionConflictError } from '../store/base.ts'
import { dependentsOf, isReady } from './dependencies.ts'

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

export interface HandoffNote {
  taskId: string
  title: string
  source: HandoffTrigger
  text: string
  at: number
  round?: number
}

export interface DependencyNotifier {
  /**
   * 上游产生交接材料（验收完成 / 报告整理完）后：
   * 给已开工的未终结后继补投 [task-handoff]，并把 ready 的后继入队（一次一条 [task-unblocked]）。
   * 不传 trigger 视为验收（accept）。
   */
  afterHandoff(taskId: string, trigger?: HandoffTrigger): Promise<void>
  /** cancel/archive(review) 后：对仍在 draft/proposed 的后继注入 [task-dependency-blocked]。 */
  afterDependencyInvalidated(taskId: string): Promise<void>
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
  trigger?: HandoffTrigger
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
    const header = note.source === 'accept'
      ? `- 上游「${note.title}」（taskId=${note.taskId}）验收时留下的交接说明${round}：`
      : `- 上游「${note.title}」（taskId=${note.taskId}）整理的报告结论${round}（报告先到，尚未验收）：`
    lines.push(header, note.text)
  }
  return lines
}

export function buildUnblockedText(task: TaskRecord, lookup: (id: string) => TaskRecord | undefined, trigger?: HandoffTrigger): string {
  const deps = task.dependsOn ?? []
  const reasonLine = trigger === 'report'
    ? '上游报告已整理，依赖已满足（报告档放行）。'
    : trigger === 'accept'
      ? '上游已验收，依赖已满足。'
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
  /** 已补投过的交接材料：同一份说明只补投一次；上游再次验收/报告产生新材料时 key 变化。 */
  const deliveredHandoff = new Set<string>()

  const enqueue = (entries: readonly QueueEntry[]): void => {
    for (const entry of entries) {
      if (queued.has(entry.taskId)) continue
      queued.add(entry.taskId)
      queue.push(entry)
    }
  }

  const readyDependents = (taskId: string, trigger?: HandoffTrigger): QueueEntry[] => {
    const tasks = deps.stores.tasks.list()
    return dependentsOf(tasks, taskId)
      .filter((task) => (task.status === 'draft' || task.status === 'proposed') && (task.dependsOn?.length ?? 0) > 0 && isReady(task, lookup) && task.dependencyNotifiedAt === undefined)
      .sort((left, right) => left.updatedAt - right.updatedAt)
      .map((task) => ({ taskId: task.id, ...(trigger !== undefined ? { trigger } : {}) }))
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
        try {
          await deps.deliverer.deliverContextMessage(buildUnblockedText(task, lookup, entry.trigger), `task-unblocked-${task.id}-${String(at)}`, {
            kind: 'commander-task-unblocked',
            summary: '依赖已满足，可派发',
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

  const handoffKey = (dependentId: string, note: HandoffNote): string => `${dependentId}\u0000${note.taskId}\u0000${String(note.at)}\u0000${note.source}`

  /**
   * 未终结后继的交接说明补投：下游已开工（queued/running/blocked/review）时，
   * acceptNote/reportSummary 无法再随 [task-unblocked] 送达，单独投 [task-handoff]。
   * draft/proposed 未 ready 的不投：它们将来 ready 时的 [task-unblocked] 会动态汇总全部上游交接材料。
   */
  const notifyHandoffSupplements = async (taskId: string): Promise<void> => {
    const tasks = deps.stores.tasks.list()
    const targets = dependentsOf(tasks, taskId)
      .filter((task) => STARTED_STATUSES.has(task.status))
      .sort((left, right) => left.updatedAt - right.updatedAt)
    for (const task of targets) {
      const fresh = collectHandoffNotes(task, lookup).filter((note) => !deliveredHandoff.has(handoffKey(task.id, note)))
      if (fresh.length === 0) continue
      const fingerprint = fresh.map((note) => `${note.taskId}:${note.at}:${note.source}`).join(',')
      try {
        await deps.deliverer.deliverContextMessage(buildHandoffText(task, fresh), `task-handoff-${task.id}-${fingerprint}`, {
          kind: 'commander-task-handoff',
          summary: '上游交接说明可补投',
        })
        for (const note of fresh) deliveredHandoff.add(handoffKey(task.id, note))
      } catch (error) {
        deps.logger?.warn?.(`[commander] task-handoff delivery failed: ${String((error as Error)?.message ?? error)}`)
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
      await notifyBlocked(source)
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
