// tasks 表仓储（key=taskId；权威任务记录 + 有界 timeline；应用层 version 重试）。
import type { DomainHandle, DomainTable } from '../dsh-types.ts'
import { appendTimeline, updateWithVersion } from './base.ts'
import type { TaskDependencyFact, TaskRecord, TaskTimelineItem } from '../schema.ts'

export interface TaskStore {
  get(taskId: string): TaskRecord | undefined
  list(): TaskRecord[]
  put(record: TaskRecord): Promise<void>
  appendTimeline(taskId: string, item: TaskTimelineItem, expectedVersion?: number | null): Promise<TaskRecord>
  update(taskId: string, mutate: (current: TaskRecord) => TaskRecord, expectedVersion?: number | null): Promise<TaskRecord>
  /** 轻量依赖事实（不含 timeline 与大型 JSON 字段）：变更广播索引的初始构建 / 失效重建用。 */
  listDependencyFacts(): TaskDependencyFact[]
  /** 任务写入版本（单调递增）：索引据此检测绕过 subscribe 的写入（另一 store 实例 / 测试直写）。 */
  revision(): number
  /** 本 store 实例写入成功后的同步回调；返回取消订阅函数。 */
  subscribe(listener: (task: TaskRecord) => void): () => void
}

/** TaskRecord → 广播 / 依赖计算用轻量事实（保留字段存在性：reportPending 等用 `!== undefined` 判定）。 */
export function taskDependencyFactOf(task: TaskRecord): TaskDependencyFact {
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    ...(task.dependsOn !== undefined ? { dependsOn: task.dependsOn } : {}),
    ...(task.unlock !== undefined ? { unlock: task.unlock } : {}),
    ...(task.archivedFrom !== undefined ? { archivedFrom: task.archivedFrom } : {}),
    ...(task.reportPending !== undefined ? { reportPending: task.reportPending } : {}),
    ...(task.reportOutcome !== undefined ? { reportOutcome: task.reportOutcome } : {}),
    ...(task.reportSummary !== undefined ? { reportSummary: task.reportSummary } : {}),
    ...(task.primarySessionId !== undefined ? { primarySessionId: task.primarySessionId } : {}),
  }
}

/**
 * legacy JSON 域没有共享写版本：用模块级单调计数（legacy 仅测试使用；不同 domain 的写入只会让索引
 * 多重建一次，不会读到陈旧数据）。fake storage 每次 open 都返回新的 domain/table 对象，无法按对象共享。
 */
let legacyWriteEpoch = 0

export function createTaskStore(domain: DomainHandle): TaskStore {
  const table = domain.table<TaskRecord>('tasks') as DomainTable<TaskRecord>
  const listeners = new Set<(task: TaskRecord) => void>()
  const notify = (task: TaskRecord): void => {
    legacyWriteEpoch += 1
    for (const listener of [...listeners]) {
      try {
        listener(task)
      } catch {
        // 监听器失败不影响写入结果。
      }
    }
  }
  return {
    get(taskId) {
      return table.get(taskId)
    },
    list() {
      return [...table.entries()].map(([, value]) => value)
    },
    async put(record) {
      await table.put(record.id, record)
      notify(record)
    },
    async appendTimeline(taskId, item, expectedVersion = null) {
      const next = await updateWithVersion(table, taskId, expectedVersion, (current) => ({
        ...current,
        timeline: appendTimeline(current.timeline, item),
        version: current.version + 1,
        updatedAt: item.at,
        lastActivityAt: item.at,
      }))
      notify(next)
      return next
    },
    async update(taskId, mutate, expectedVersion = null) {
      const next = await updateWithVersion(table, taskId, expectedVersion, (current) => ({ ...mutate(current), version: current.version + 1 }))
      notify(next)
      return next
    },
    listDependencyFacts() {
      return [...table.entries()].map(([, value]) => taskDependencyFactOf(value))
    },
    revision() {
      return legacyWriteEpoch
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
