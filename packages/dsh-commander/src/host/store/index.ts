// store 组合：config 走 storageDomain JSON，其余 5 张业务表走 SQLite。
import type { DomainHandle } from '../dsh-types.ts'
import { createConfigStore, type ConfigStore } from './config.ts'
import { createWorkspaceStore, type WorkspaceStore } from './workspaces.ts'
import { createTaskStore, type TaskStore } from './tasks.ts'
import { createDispatchStore, type DispatchStore } from './dispatches.ts'
import { createBoardEditStore, type BoardEditStore } from './boardEdits.ts'
import { createSessionStore, type SessionStore } from './sessions.ts'
import type { CommanderDatabase } from './sqlite/db.ts'
import { createSqliteTaskStore } from './sqlite/tasks.ts'
import { createSqliteWorkspaceStore } from './sqlite/workspaces.ts'
import { createSqliteDispatchStore } from './sqlite/dispatches.ts'
import { createSqliteBoardEditStore } from './sqlite/boardEdits.ts'
import { createSqliteSessionStore } from './sqlite/sessions.ts'

export interface StoreSet {
  config: ConfigStore
  workspaces: WorkspaceStore
  tasks: TaskStore
  dispatches: DispatchStore
  boardEdits: BoardEditStore
  sessions: SessionStore
  /**
   * 跨表写事务。生产 SQLite 实现为 BEGIN IMMEDIATE + 写队列；
   * legacy JSON 实现没有真实事务（测试/迁移期用），直接执行。
   */
  transaction<T>(fn: () => T | Promise<T>): Promise<T>
}

/** 生产组合：config 来自 storageDomain（JSON），业务表来自 SQLite。 */
export function createSqliteStores(domain: DomainHandle, db: CommanderDatabase): StoreSet {
  return {
    config: createConfigStore(domain),
    workspaces: createSqliteWorkspaceStore(db),
    tasks: createSqliteTaskStore(db),
    dispatches: createSqliteDispatchStore(db),
    boardEdits: createSqliteBoardEditStore(db),
    sessions: createSqliteSessionStore(db),
    transaction: (fn) => db.transaction(fn),
  }
}

/**
 * Legacy JSON 组合：只给旧单测/迁移夹具使用。
 * 生产入口 index.ts 不再调用它；新代码不要在这里加业务。
 */
export function createStores(domain: DomainHandle): StoreSet {
  return {
    config: createConfigStore(domain),
    workspaces: createWorkspaceStore(domain),
    tasks: createTaskStore(domain),
    dispatches: createDispatchStore(domain),
    boardEdits: createBoardEditStore(domain),
    sessions: createSessionStore(domain),
    transaction: async (fn) => fn(),
  }
}
