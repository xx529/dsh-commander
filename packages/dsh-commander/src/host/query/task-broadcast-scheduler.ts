// 任务变更广播的节流合并调度器。
//
// 语义（leading + trailing）：
// - 窗口关闭时首个变更立即下发（leading，交互反馈不延迟）；
// - 窗口内同一 taskId 的后续变更只保留最新视图（Map 覆盖），窗口结束时统一下发（trailing）；
// - 每批（leading 单条 / trailing 多条）末尾调用一次 onCounts，让 tasks.changed 与 task.updated 同步；
// - 最后状态不丢：pending 只在 trailing 发出后才清空；发出后窗口关闭，下一个变更重新 leading；
// - windowMs <= 0 时退化为逐条立即下发（测试 / 显式关闭合并）。
export const DEFAULT_TASK_BROADCAST_WINDOW_MS = 300

/** 解析广播合并窗口（毫秒）。环境变量优先；node --test 下默认 0 以保持既有集成用例时序。 */
export function resolveTaskBroadcastWindowMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.DSH_COMMANDER_TASK_BROADCAST_WINDOW_MS
  if (raw !== undefined && raw.trim() !== '') {
    const parsed = Number(raw)
    if (Number.isFinite(parsed) && parsed >= 0) return Math.floor(parsed)
  }
  return env.NODE_TEST_CONTEXT !== undefined ? 0 : DEFAULT_TASK_BROADCAST_WINDOW_MS
}

export interface TaskBroadcastScheduler<T> {
  /** 入队某任务的最新视图（同一 taskId 在窗口内覆盖）。 */
  push(taskId: string, view: T): void
  /** 立即发出所有待发视图（不清窗口外状态；用于测试/关闭前冲刷）。 */
  flush(): void
  pendingCount(): number
  dispose(): void
}

export interface TaskBroadcastSchedulerOptions<T> {
  windowMs: number
  /** 下发一条 task.updated（视图）。 */
  onTask: (taskId: string, view: T) => void
  /** 每批末尾下发 tasks.changed（调用方在回调里读取当前计数）。 */
  onCounts: () => void
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

export function createTaskBroadcastScheduler<T>(options: TaskBroadcastSchedulerOptions<T>): TaskBroadcastScheduler<T> {
  const setTimer = options.setTimer ?? ((fn: () => void, ms: number): unknown => setTimeout(fn, ms))
  const clearTimer = options.clearTimer ?? ((handle: unknown): void => {
    clearTimeout(handle as ReturnType<typeof setTimeout>)
  })
  const pending = new Map<string, T>()
  let timer: unknown
  let windowOpen = false
  let disposed = false

  const emitPending = (): void => {
    if (pending.size === 0) return
    const batch = [...pending.entries()]
    pending.clear()
    for (const [taskId, view] of batch) options.onTask(taskId, view)
    options.onCounts()
  }
  const closeWindow = (): void => {
    timer = undefined
    windowOpen = false
    emitPending()
  }

  return {
    push(taskId, view) {
      if (disposed) return
      if (options.windowMs <= 0) {
        options.onTask(taskId, view)
        options.onCounts()
        return
      }
      if (!windowOpen) {
        // leading：窗口内首个变更立即下发。
        windowOpen = true
        options.onTask(taskId, view)
        options.onCounts()
        timer = setTimer(closeWindow, options.windowMs)
        return
      }
      // trailing：同一 taskId 只留最新视图。
      pending.set(taskId, view)
    },
    flush() {
      if (timer !== undefined) {
        clearTimer(timer)
        timer = undefined
      }
      windowOpen = false
      emitPending()
    },
    pendingCount() {
      return pending.size
    },
    dispose() {
      disposed = true
      if (timer !== undefined) {
        clearTimer(timer)
        timer = undefined
      }
      pending.clear()
      windowOpen = false
    },
  }
}
