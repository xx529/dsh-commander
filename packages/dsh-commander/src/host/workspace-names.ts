// 工作区展示名解析（Host 侧）：
// - 优先使用 registry/配置缓存中的可读 name/title；
// - 缓存只有 id、name 缺失/为空/等于 id 时，按 workspaceId 向 registry.get 回源查一次，
//   命中后写回配置缓存（若存在对应 WorkspaceRecord）与内存 memo，避免重复回源；
// - 历史卡片的 workspaceId 已不存在时，回退到 timeline 中派发记录保留的工作区名称；
// - 都取不到时返回 undefined，由展示层给本地化占位（不直接裸露 id）。
import type { CordisContext, WorkspaceRegistryService } from './dsh-types.ts'
import type { StoreSet } from './store/index.ts'
import type { TaskRecord } from './schema.ts'

export const UNKNOWN_WORKSPACE_NAME = '未知工作区'

export interface ResolvedWorkspaceInfo {
  id: string
  name: string
  path: string
}

interface WorkspaceNameCache {
  names: Map<string, string>
  probed: Set<string>
  infos: Map<string, ResolvedWorkspaceInfo>
}

const caches = new WeakMap<StoreSet, WorkspaceNameCache>()

function cacheOf(stores: StoreSet): WorkspaceNameCache {
  let cache = caches.get(stores)
  if (cache === undefined) {
    cache = { names: new Map(), probed: new Set(), infos: new Map() }
    caches.set(stores, cache)
  }
  return cache
}

const asNonEmpty = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

/** 可读工作区名：非空且不等于裸 workspaceId（旧占位/缺失名称一律视为不可读）。 */
export function readableWorkspaceName(value: unknown, workspaceId?: string): string | undefined {
  const name = asNonEmpty(value)
  if (name === undefined) return undefined
  const id = asNonEmpty(workspaceId)
  if (id !== undefined && name === id) return undefined
  return name
}

/** 从任务 timeline 里取历史派发时留下的工作区名称（旧 ID 已删除时保留可读信息）。 */
export function historicalWorkspaceNameOf(task: Pick<TaskRecord, 'timeline'>, workspaceId?: string): string | undefined {
  const timeline = Array.isArray(task.timeline) ? task.timeline : []
  for (let index = timeline.length - 1; index >= 0; index -= 1) {
    const text = timeline[index]?.text ?? ''
    if (!text.includes('派发到「')) continue
    const match = /派发到「([^」]+)」/u.exec(text)
    const name = readableWorkspaceName(match?.[1], workspaceId)
    if (name !== undefined) return name
  }
  return undefined
}

export interface WorkspaceNameResolution {
  /** workspaceId → 可读名称（仅含解析到的）。 */
  names: Map<string, string>
  /** 通过 registry.get 回源解析到、需要补进快照 workspaces 的信息。 */
  discovered: ResolvedWorkspaceInfo[]
}

/**
 * 按 workspaceId 解析工作区名称。每个缺失 id 最多向 registry.get 回源查一次；
 * 命中名称会写回内存 memo，并在配置缓存 record 存在且名称缺失时写回 record.name。
 */
export async function resolveWorkspaceNames(input: {
  ctx: CordisContext
  stores: StoreSet
  ids: readonly string[]
}): Promise<WorkspaceNameResolution> {
  const wanted = [...new Set(input.ids.map((id) => asNonEmpty(id)).filter((id): id is string => id !== undefined))]
  const names = new Map<string, string>()
  const discovered = new Map<string, ResolvedWorkspaceInfo>()
  if (wanted.length === 0) return { names, discovered: [] }

  const cache = cacheOf(input.stores)
  const storedById = new Map(input.stores.workspaces.list().map((record) => [record.id, record]))
  const registry = input.ctx.get('workspaceRegistry') as WorkspaceRegistryService | undefined
  let registered: Array<{ id: string; name?: string; title?: string; path: string }> = []
  try {
    const listed = await registry?.list?.()
    if (Array.isArray(listed)) registered = listed as typeof registered
  } catch {
    registered = []
  }
  const registeredById = new Map<string, { id: string; name?: string; title?: string; path: string }>()
  for (const item of registered) {
    if (typeof item === 'object' && item !== null && typeof item.id === 'string' && item.id !== '') registeredById.set(item.id, item)
  }

  const writeBack = async (id: string, name: string): Promise<void> => {
    const record = storedById.get(id)
    if (record === undefined) return
    if (readableWorkspaceName(record.name, id) !== undefined) return
    try {
      const updated = await input.stores.workspaces.patch(id, (current) => {
        if (readableWorkspaceName(current.name, id) !== undefined) return current
        return { ...current, name }
      })
      if (updated !== undefined) storedById.set(id, updated)
    } catch {
      // 写回是展示缓存修复；失败不影响本次解析结果。
    }
  }

  for (const id of wanted) {
    const reg = registeredById.get(id)
    let name = readableWorkspaceName(reg?.name, id) ?? readableWorkspaceName(reg?.title, id)
    if (name === undefined) name = readableWorkspaceName(storedById.get(id)?.name, id)
    if (name === undefined) name = readableWorkspaceName(cache.names.get(id), id)
    if (name !== undefined) {
      names.set(id, name)
      cache.names.set(id, name)
      await writeBack(id, name)
      continue
    }
    if (cache.probed.has(id)) {
      const info = cache.infos.get(id)
      if (info !== undefined) {
        names.set(id, info.name)
        discovered.set(id, info)
      }
      continue
    }
    cache.probed.add(id)
    if (registry?.get === undefined) continue
    let found: { id?: string; name?: string; title?: string; path?: string } | undefined
    try {
      found = (await registry.get(id)) as typeof found
    } catch {
      found = undefined
    }
    const resolved = readableWorkspaceName(found?.name, id) ?? readableWorkspaceName(found?.title, id)
    if (resolved === undefined) continue
    const info: ResolvedWorkspaceInfo = {
      id,
      name: resolved,
      path: typeof found?.path === 'string' ? found.path : '',
    }
    names.set(id, resolved)
    cache.names.set(id, resolved)
    cache.infos.set(id, info)
    discovered.set(id, info)
    await writeBack(id, resolved)
  }
  return { names, discovered: [...discovered.values()] }
}

/** 同步读取已解析名称（SSE 整行 task.updated / 即时摘要用）：store → 内存 memo；缺省 undefined。 */
export function cachedWorkspaceNameOf(stores: StoreSet, workspaceId: string | undefined): string | undefined {
  const id = asNonEmpty(workspaceId)
  if (id === undefined) return undefined
  const direct = readableWorkspaceName(stores.workspaces.get(id)?.name, id)
  if (direct !== undefined) return direct
  return readableWorkspaceName(cacheOf(stores).names.get(id), id)
}

/** 任务的工作区展示名：解析到的名称优先，其次历史 timeline 名称；都无则 undefined。 */
export function workspaceNameOfTask(
  task: Pick<TaskRecord, 'workspaceId' | 'timeline'>,
  names?: ReadonlyMap<string, string>,
): string | undefined {
  const id = asNonEmpty(task.workspaceId)
  if (id === undefined) return undefined
  const resolved = readableWorkspaceName(names?.get(id), id)
  return resolved ?? historicalWorkspaceNameOf(task, id)
}

/** 同步解析（无 registry.get 回源）：给 SSE 整行广播/即时响应补 workspaceName，客户端可再兜底。 */
export function workspaceNameOfTaskSync(
  task: Pick<TaskRecord, 'workspaceId' | 'timeline'>,
  stores: StoreSet,
): string | undefined {
  const id = asNonEmpty(task.workspaceId)
  if (id === undefined) return undefined
  return readableWorkspaceName(stores.workspaces.get(id)?.name, id)
    ?? readableWorkspaceName(cacheOf(stores).names.get(id), id)
    ?? historicalWorkspaceNameOf(task, id)
}
