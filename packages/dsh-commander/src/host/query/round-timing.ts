// 待验收卡底部「最后一轮起止时间」的只读派生（无新持久化字段、无 DDL）。
//
// 口径（2026-12-25 · 第 7 轮）：
// - 开始 = 当前轮（= 最后一轮）的派发/续派时间：该轮 timeline 里 type='dispatch'|'continue' 的最新 at
//   （「第 N 轮派发到…」写的正是这个时刻）；旧记录缺少这类 event 时回退 createdAt。
// - 结束 = 进入待验收的时刻：复用 deriveStatusEnteredAt（新记录=状态迁移写入的 statusEnteredAt；
//   reportPending 的旧记录回退 reportPending.since；其余旧记录回退 updatedAt）。
// - 只对 status='review' 的卡投影；其它状态不返回，避免与 running 的 runtime.startedAt 混淆。
import type { TaskRecord } from '../schema.ts'
import { deriveStatusEnteredAt } from '../tasks/status-entered.ts'

export interface RoundTimingView {
  startedAt: number
  endedAt: number
}

/** 待验收卡的时间字段；非 review 或无有效值 → undefined（不下发字段）。 */
export function roundTimingOf(task: TaskRecord): RoundTimingView | undefined {
  if (task.status !== 'review') return undefined
  const round = task.round ?? 1
  let startedAt = 0
  for (const item of task.timeline ?? []) {
    if ((item.round ?? 1) !== round) continue
    if (item.type !== 'dispatch' && item.type !== 'continue') continue
    if (typeof item.at === 'number' && Number.isFinite(item.at) && item.at > startedAt) startedAt = item.at
  }
  if (startedAt <= 0 || !Number.isFinite(startedAt)) startedAt = task.createdAt
  const endedAt = deriveStatusEnteredAt(task)
  if (!Number.isFinite(startedAt) || startedAt <= 0 || !Number.isFinite(endedAt) || endedAt <= 0) return undefined
  return { startedAt, endedAt }
}
