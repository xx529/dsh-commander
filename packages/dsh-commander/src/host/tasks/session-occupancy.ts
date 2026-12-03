// 同一工作会话的占用判定（dispatch 防呆，2026-12-03）。
// 背景：同一会话可以承载多个任务，但 sessions link 只存最后一个；当会话里已有其它
// queued/running 任务时再 attach，会让后派的 prompt 与先派的回合交错，历史事故表现为
// 先派永远收不到完成回报。这里只做**派发前**的占用检查，不改状态机/link 键。
import type { TaskRecord } from '../schema.ts'
import type { StoreSet } from '../store/index.ts'

const LIVE_STATUSES: ReadonlySet<TaskRecord['status']> = new Set(['queued', 'running'])

/**
 * 目标会话是否正被另一个任务占用（queued/running）。
 * 同任务 review 续派（excludeTaskId 命中）与“占用方已 review”（会话空闲）都不算占用。
 */
export function occupyingTask(stores: StoreSet, sessionId: string, excludeTaskId: string): TaskRecord | undefined {
  if (sessionId === '') return undefined
  const byTask = stores.tasks.list().find((task) =>
    task.id !== excludeTaskId &&
    task.primarySessionId === sessionId &&
    LIVE_STATUSES.has(task.status))
  if (byTask !== undefined) return byTask
  // 旧记录兼容：primarySessionId 缺失但 sessions link 指向同会话的活跃任务。
  const link = stores.sessions.list().find((item) => item.sessionId === sessionId && item.role === 'work' && item.taskId !== excludeTaskId)
  if (link === undefined) return undefined
  const linked = stores.tasks.get(link.taskId)
  if (linked === undefined || linked.id === excludeTaskId || !LIVE_STATUSES.has(linked.status)) return undefined
  return linked
}

/** 统一的拒绝文案：带会话、占用任务 id/状态，便于指挥官直接换目标而不是重试。 */
export function sessionBusyMessage(sessionId: string, occupant: TaskRecord): string {
  const title = occupant.title !== '' ? `「${occupant.title}」` : ''
  return `session '${sessionId}' 正在承载任务 ${occupant.id}${title}（${occupant.status}），不能再 attach；请等该任务结束/验收后再派，或改用新会话/其他会话`
}
