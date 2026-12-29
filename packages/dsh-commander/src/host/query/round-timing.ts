// 卡片底部「当前轮次时间」的只读派生（无新持久化字段、无 DDL）。
//
// 口径（2026-12-25 · 第 7 轮；2026-12-29 v0.5.36 推广到运行态）：
// - 开始 = 当前轮（= 最后一轮）的派发/续派时间：该轮 timeline 里 type='dispatch'|'continue' 的最新 at
//   （「第 N 轮派发到…」写的正是这个时刻）；旧记录缺少这类 event 时回退 createdAt。
// - 结束 = 进入待验收的时刻：复用 deriveStatusEnteredAt（新记录=状态迁移写入的 statusEnteredAt；
//   reportPending 的旧记录回退 reportPending.since；其余旧记录回退 updatedAt）。
// - review：投影 startedAt + endedAt（「最后一轮起止 + 时长」既有语义不变）。
// - queued/running/blocked（运行态）：只投影 startedAt（当前轮开始；轮次切换/重新派发时随 task.updated 更新）。
// - 其它状态（draft/proposed/done/cancelled/archived）仍不投影，脚注继续沿用 createdAt 旧语义。
// - runtime.startedAt 是「本轮首个 turn/start」，不是轮次起点；两者不能混用。
import type { TaskRecord } from '../schema.ts'
import { deriveStatusEnteredAt } from '../tasks/status-entered.ts'

export interface RoundTimingView {
  startedAt: number
  endedAt: number
}

/** 运行态（仍属于当前这一轮）的状态：底部时间显示当前轮开始时间。 */
export const ACTIVE_ROUND_STATUSES = ['queued', 'running', 'blocked'] as const

export function isActiveRoundStatus(status: string | undefined): boolean {
  return status === 'queued' || status === 'running' || status === 'blocked'
}

/**
 * 当前轮起点：本轮 timeline 最新 dispatch/continue 的 at；无这类事件时回退 createdAt。
 * 任意状态可读（旧记录兼容）；无有效时间 → undefined。
 */
export function roundStartOf(task: TaskRecord): number | undefined {
  const round = task.round ?? 1
  let startedAt = 0
  for (const item of task.timeline ?? []) {
    if ((item.round ?? 1) !== round) continue
    if (item.type !== 'dispatch' && item.type !== 'continue') continue
    if (typeof item.at === 'number' && Number.isFinite(item.at) && item.at > startedAt) startedAt = item.at
  }
  if (startedAt <= 0 || !Number.isFinite(startedAt)) startedAt = task.createdAt
  if (typeof startedAt !== 'number' || !Number.isFinite(startedAt) || startedAt <= 0) return undefined
  return startedAt
}

/** 运行态卡只投影当前轮开始时间（不投影 endedAt，避免把状态进入时间误读成轮次结束）。 */
export function activeRoundStartOf(task: TaskRecord): number | undefined {
  if (!isActiveRoundStatus(task.status)) return undefined
  return roundStartOf(task)
}

/** 待验收卡的时间字段；非 review 或无有效值 → undefined（不下发字段）。 */
export function roundTimingOf(task: TaskRecord): RoundTimingView | undefined {
  if (task.status !== 'review') return undefined
  const startedAt = roundStartOf(task)
  const endedAt = deriveStatusEnteredAt(task)
  if (startedAt === undefined || !Number.isFinite(endedAt) || endedAt <= 0) return undefined
  return { startedAt, endedAt }
}
