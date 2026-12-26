// dispatches 表仓储（key=decisionId；终态记录即幂等回放源）。
import type { DomainHandle, DomainTable } from '../dsh-types.ts'
import type { DispatchRecord } from '../schema.ts'
import { sanitizeKey } from './base.ts'

export interface DispatchStore {
  get(decisionId: string): DispatchRecord | undefined
  put(record: DispatchRecord): Promise<void>
  list(): DispatchRecord[]
  /** 某任务的派发记录（按 created_at, id 升序）；广播/快照只读这一份，不再全表扫 1000+ 条。 */
  listByTask(taskId: string): DispatchRecord[]
}

export function createDispatchStore(domain: DomainHandle): DispatchStore {
  const table = domain.table<DispatchRecord>('dispatches') as DomainTable<DispatchRecord>
  return {
    get(decisionId) {
      return table.get(sanitizeKey(decisionId))
    },
    async put(record) {
      await table.put(sanitizeKey(record.id), record)
    },
    list() {
      return [...table.entries()].map(([, value]) => value)
    },
    listByTask(taskId) {
      return [...table.entries()].map(([, value]) => value)
        .filter((record) => record.taskId === taskId)
        .sort((left, right) => (left.createdAt ?? 0) - (right.createdAt ?? 0) || String(left.id).localeCompare(String(right.id)))
    },
  }
}
