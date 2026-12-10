// 看板列内排序键「进入当前状态的时间」（`statusEnteredAt`）的旧记录回填。
//
// 新记录由 `transitionTask` 在每次状态迁移时写入；旧记录没有该字段，启动时按下列近似值一次性冻结：
//   - draft / proposed（待派发列按创建时间排序）→ createdAt；
//   - review + reportPending（回合结束自动进待验收）→ reportPending.since（正是进入 review 的时刻）；
//   - 其余状态 → updatedAt（最后写入时间；可能来自报告清标记/标题编辑，但此后不再变化）。
// 回填后该值只随下一次状态迁移更新，reportPending 置位/清除、未读/已读变化都不再影响排序。
import type { TaskRecord } from '../schema.ts'
import type { TaskStore } from '../store/tasks.ts'

export interface StatusEnteredBackfillResult {
  scanned: number
  updated: number
  failed: number
}

/** 旧记录的进入时间近似值：排序只读该值，回填一次后冻结。 */
export function deriveStatusEnteredAt(
  task: Pick<TaskRecord, 'status' | 'createdAt' | 'updatedAt' | 'statusEnteredAt'> & Pick<Partial<TaskRecord>, 'reportPending'>,
): number {
  if (typeof task.statusEnteredAt === 'number' && Number.isFinite(task.statusEnteredAt)) return task.statusEnteredAt
  if (task.status === 'draft' || task.status === 'proposed') return task.createdAt
  if (task.status === 'review' && task.reportPending !== undefined) return task.reportPending.since
  return task.updatedAt
}

/**
 * 一次性回填存量任务的 `statusEnteredAt`（缺字段才写，已有值绝不覆盖）。
 * 并发冲突/写入失败只计数，不阻塞启动（API 投影仍按 deriveStatusEnteredAt 兜底）。
 */
export async function backfillStatusEnteredAt(
  tasks: Pick<TaskStore, 'list' | 'update'>,
): Promise<StatusEnteredBackfillResult> {
  const all = tasks.list()
  let updated = 0
  let failed = 0
  for (const task of all) {
    if (typeof task.statusEnteredAt === 'number') continue
    try {
      await tasks.update(task.id, (current) => (
        typeof current.statusEnteredAt === 'number'
          ? current
          : { ...current, statusEnteredAt: deriveStatusEnteredAt(current) }
      ), task.version)
      updated += 1
    } catch {
      failed += 1
    }
  }
  return { scanned: all.length, updated, failed }
}
