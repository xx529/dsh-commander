// 任务变更广播的内存索引。
//
// 背景（2026-12-26 诊断）：emitTaskChange 每次广播都同步 stores.tasks.list() 两次，
// 一次直接、一次 countTaskStatuses；list() 会读全部任务 + 全部 timeline 并 JSON.parse，
// 695 任务 / 5130 时间线行在 Host 主线程上约 70–90ms（线上争抢后 0.4–0.8s）。
//
// 这里维护一份轻量依赖事实（TaskDependencyFact：无 timeline / 无 acceptance 等大字段）：
// - 初始/失效重建：store.listDependencyFacts()（SQLite 只取必要列 + json_extract 小字段，不读时间线）；
// - 正常增量：store.subscribe 写入成功后 O(1) 更新事实、状态计数、会话 → 任务、反向依赖；
// - 失效策略：store.revision() 单调递增，若发现绕过订阅的写入（版本跳跃）则下次读取时整份重建，
//   因此「外部直写 / 另一 store 实例 / 漏通知」也不会读到陈旧计数。
import type { TaskDependencyFact, TaskRecord } from '../schema.ts'
import type { TaskStore } from '../store/tasks.ts'
import { taskDependencyFactOf } from '../store/tasks.ts'
import { TASK_STATUS_KEYS, countTaskStatuses } from '../api/state.ts'

export interface TaskIndex {
  /** 确保索引与 store 一致（版本一致时 O(1)，不一致时重建）。 */
  sync(): void
  /** 轻量依赖事实查询（替代 buildTaskView 的 stores.tasks.get(id) 依赖读取）。 */
  lookup(taskId: string): TaskDependencyFact | undefined
  /** 全部轻量事实（替代 buildTaskView 的 tasks: stores.tasks.list()）。 */
  all(): readonly TaskDependencyFact[]
  /** 当前状态计数（与 countTaskStatuses(stores.tasks.list()) 同口径：9 个状态键 + 未知状态）。 */
  counts(): Record<string, number>
  /** 主会话 → 任务 id（session/title、plugin:timeline 事件处理不再全量扫任务）。 */
  idsByPrimarySession(sessionId: string): string[]
  size(): number
  dispose(): void
}

function zeroCounts(): Record<string, number> {
  return Object.fromEntries(TASK_STATUS_KEYS.map((key) => [key, 0])) as Record<string, number>
}

export function createTaskIndex(store: TaskStore): TaskIndex {
  const facts = new Map<string, TaskDependencyFact>()
  const bySession = new Map<string, Set<string>>()
  let counts: Record<string, number> = zeroCounts()
  let allCache: readonly TaskDependencyFact[] | undefined
  let built = false
  let revision = -1
  let disposed = false

  const addSession = (fact: TaskDependencyFact): void => {
    const sessionId = fact.primarySessionId
    if (sessionId === undefined || sessionId === '') return
    let ids = bySession.get(sessionId)
    if (ids === undefined) {
      ids = new Set<string>()
      bySession.set(sessionId, ids)
    }
    ids.add(fact.id)
  }
  const removeSession = (fact: TaskDependencyFact): void => {
    const sessionId = fact.primarySessionId
    if (sessionId === undefined || sessionId === '') return
    const ids = bySession.get(sessionId)
    if (ids === undefined) return
    ids.delete(fact.id)
    if (ids.size === 0) bySession.delete(sessionId)
  }
  const apply = (fact: TaskDependencyFact): void => {
    const previous = facts.get(fact.id)
    if (previous !== undefined) {
      counts[previous.status] = (counts[previous.status] ?? 1) - 1
      if (previous.primarySessionId !== fact.primarySessionId) removeSession(previous)
    }
    facts.set(fact.id, fact)
    counts[fact.status] = (counts[fact.status] ?? 0) + 1
    addSession(fact)
    allCache = undefined
  }
  const rebuild = (): void => {
    facts.clear()
    bySession.clear()
    for (const fact of store.listDependencyFacts()) facts.set(fact.id, fact)
    counts = countTaskStatuses([...facts.values()])
    for (const fact of facts.values()) addSession(fact)
    allCache = undefined
    revision = store.revision()
    built = true
  }
  const sync = (): void => {
    if (disposed) return
    if (!built) {
      rebuild()
      return
    }
    if (store.revision() !== revision) rebuild()
  }
  const onWrite = (task: TaskRecord): void => {
    if (disposed || !built) return
    const nextRevision = store.revision()
    if (nextRevision === revision + 1) {
      apply(taskDependencyFactOf(task))
      revision = nextRevision
      return
    }
    // 版本跳跃 = 有绕过本实例订阅的写入（另建 store 实例 / 测试直写）：下次读取整份重建。
    revision = -1
  }
  const unsubscribe = store.subscribe(onWrite)

  return {
    sync,
    lookup(taskId) {
      sync()
      return facts.get(taskId)
    },
    all() {
      sync()
      if (allCache === undefined) allCache = [...facts.values()]
      return allCache
    },
    counts() {
      sync()
      return { ...counts }
    },
    idsByPrimarySession(sessionId) {
      sync()
      return [...(bySession.get(sessionId) ?? [])]
    },
    size() {
      sync()
      return facts.size
    },
    dispose() {
      if (disposed) return
      disposed = true
      try {
        unsubscribe()
      } catch {
        // 取消订阅失败不影响清理。
      }
      facts.clear()
      bySession.clear()
      allCache = undefined
    },
  }
}
