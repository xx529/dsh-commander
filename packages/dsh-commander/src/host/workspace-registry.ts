// 当前仍在 DSH 工作区注册表中的工作区（权威列表）。
// 返回 undefined 表示 registry 服务不可用或 list() 失败：调用方回退到 commander 存储记录（兼容旧宿主/瞬时故障）；
// 返回数组（可为空）表示权威列表——已删除的工作区不在其中，展示/保存/派发都不得再把它当作有效工作区。
import type { CordisContext, WorkspaceRegistryService } from './dsh-types.ts'

export interface RegisteredWorkspace {
  id: string
  name: string
  title: string
  path: string
  sessionIds: string[]
}

export async function listRegisteredWorkspaces(ctx: CordisContext): Promise<RegisteredWorkspace[] | undefined> {
  const registry = ctx.get('workspaceRegistry') as WorkspaceRegistryService | undefined
  if (registry?.list === undefined) return undefined
  try {
    const listed = await registry.list()
    if (!Array.isArray(listed)) return undefined
    const rows: RegisteredWorkspace[] = []
    for (const item of listed) {
      const record = item as { id?: unknown; name?: unknown; title?: unknown; path?: unknown; sessionIds?: unknown }
      if (typeof record?.id !== 'string' || record.id === '') continue
      rows.push({
        id: record.id,
        name: typeof record.name === 'string' ? record.name.trim() : '',
        title: typeof record.title === 'string' ? record.title.trim() : '',
        path: typeof record.path === 'string' ? record.path : '',
        sessionIds: Array.isArray(record.sessionIds) ? record.sessionIds.filter((value): value is string => typeof value === 'string') : [],
      })
    }
    return rows
  } catch {
    return undefined
  }
}
