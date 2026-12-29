// 任务主会话的协作成员计数：子 agent（subagent）与 Agent Teams teammate。
//
// 口径（DSH 0.3.0-rc.5 实测）：
// - subagents：根 session 的 subagentCatalog 子树中可达的后代（排除根自身），含任意 depth、
//   任意 mode（continuable / one-shot / external / unknown）、按 Session id 去重、历史累计
//   （不区分 running）。数据源：ctx.subagents.listDescendants(rootId)（只读 live/cached catalog，
//   不加载 Agent、不启动 turn）。
// - teammates：根 session 的 Agent Teams 开启（agentTeam 投影 enabled === true）时，上述后代里
//   可寻址的 continuable 成员（list_agents / Team task-board 的 member 都只认 continuable 后代；
//   根是 Lead，不算 teammate）。Team 未开启 → 0。teammate 是 subagent 的子集：
//   14 个 subagent 中 14 个 continuable 且 Team 开启 → subagents=14, teammates=14。
// - 缺失 subagents 服务 / 投影 / 读取失败 → undefined（Client 不显示）；空目录 → {0,0}（Client 也不显示）。
import type { CordisContext, SessionsQueryService, SessionProjectionsService } from '../dsh-types.ts'

export interface TaskSessionMembers {
  /** 根会话可达的 subagent 后代数（排除根自身；按 Session id 去重）。 */
  subagents: number
  /** Agent Teams 开启时，可寻址的 continuable teammate 数（排除 Lead 根自身）；关闭时 0。 */
  teammates: number
}

export interface SessionMembersTracker {
  /** 刷新给定会话的成员计数并写缓存；返回缓存里最新的 sessionId → 值。 */
  refresh(sessionIds: readonly string[]): Promise<Map<string, TaskSessionMembers>>
  /** 同步读取上次 refresh / 事件刷新后的结果（emitTaskChange 用）。 */
  get(sessionId: string): TaskSessionMembers | undefined
  /** 订阅 session/event：catalog 增员、Team 开关变化后刷新并通知变化。 */
  subscribe(): () => void
  dispose(): void
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

interface DescendantRow {
  id: string
  kind?: string
  mode?: string
}

/** 解析 listDescendants 的行；不是数组 → undefined；非法行跳过。 */
export function parseDescendantRows(rows: unknown): DescendantRow[] | undefined {
  if (!Array.isArray(rows)) return undefined
  const parsed: DescendantRow[] = []
  for (const row of rows) {
    if (!isRecord(row) || typeof row.id !== 'string' || row.id === '') continue
    parsed.push({
      id: row.id,
      ...(typeof row.kind === 'string' ? { kind: row.kind } : {}),
      ...(typeof row.mode === 'string' ? { mode: row.mode } : {}),
    })
  }
  return parsed
}

/**
 * 行 → 成员计数。subagents 计所有可达后代行（含 unknown / 子目录不可读的 diagnostic 行：
 * 它们本身是父 catalog 已记录的 child id）；teammates 仅在 Team 开启时计 kind=child 且
 * mode=continuable 的行。按 Session id 去重（listDescendants 自身已 visited 去重，这里再做一层防御）。
 */
export function membersFromDescendantRows(rows: unknown, teamEnabled: boolean): TaskSessionMembers | undefined {
  const parsed = parseDescendantRows(rows)
  if (parsed === undefined) return undefined
  const seen = new Set<string>()
  const teammates = new Set<string>()
  for (const row of parsed) {
    seen.add(row.id)
    if (teamEnabled && row.kind === 'child' && row.mode === 'continuable') teammates.add(row.id)
  }
  return { subagents: seen.size, teammates: teammates.size }
}

/** `agentTeam` 投影视图 → Team 是否开启；缺失 / 非法一律视作未开启（teammate 不显示）。 */
export function teamEnabledFromProjectionRead(read: unknown): boolean {
  if (!isRecord(read)) return false
  const values = isRecord(read.values) ? read.values : undefined
  if (values === undefined) return false
  const team = values.agentTeam
  return isRecord(team) && team.enabled === true
}

const sameMembers = (left: TaskSessionMembers | undefined, right: TaskSessionMembers | undefined): boolean =>
  left === right
  || (left !== undefined && right !== undefined
    && left.subagents === right.subagents && left.teammates === right.teammates)

/** 会改变成员计数的事件：父 catalog 增员 / Team 开关 / Team task（历史 Team 无 team/mode，
 *  首个 team/task 会让投影 enabled 变 true）。 */
const MEMBERS_EVENT_TYPES = new Set(['subagent/catalog', 'team/mode', 'team/task'])

export function createSessionMembersTracker(deps: {
  ctx: CordisContext
  /** 事件驱动刷新后值有变化时回调（参数：root sessionId）。 */
  onMembersChange?: (sessionId: string) => void
}): SessionMembersTracker {
  const cache = new Map<string, TaskSessionMembers>()
  /** 根 → 上次遍历得到的可达后代 id 集（用于把子会话的 catalog 事件归因回根）。 */
  const descendantsByRoot = new Map<string, Set<string>>()
  let trackedRoots = new Set<string>()
  let headers = new Map<string, unknown>()
  let disposed = false

  const service = <T>(name: string): T | undefined => {
    try { return deps.ctx.get(name) as T | undefined } catch { return undefined }
  }

  const loadHeaders = async (): Promise<void> => {
    const query = service<SessionsQueryService>('sessionQuery')
    if (query?.listSessions === undefined) return
    try {
      const rows = await query.listSessions()
      if (!Array.isArray(rows)) return
      const next = new Map<string, unknown>()
      for (const item of rows) {
        if (!isRecord(item)) continue
        const header = isRecord(item.header) ? item.header : undefined
        const id = typeof header?.id === 'string'
          ? header.id
          : typeof item.id === 'string'
            ? item.id
            : typeof item.sessionId === 'string' ? item.sessionId : undefined
        if (id !== undefined) next.set(id, header ?? item)
      }
      headers = next
    } catch {
      // 列表失败：本次冷会话无法解析，保留旧 header 缓存。
    }
  }

  /**
   * 读根的 Team 开关：live 用 getProjections，冷会话用 listSessions header + getProjectionsFromCache。
   * live 一样返回 live（即使没有投影视图），这样不会错误回退冷缓存。
   */
  const readTeamMode = async (sessionId: string, coldHeadersLoaded: boolean): Promise<{ live: boolean; enabled: boolean }> => {
    const projections = service<SessionProjectionsService>('sessionProjections')
    if (projections === undefined) return { live: false, enabled: false }
    const sessions = service<SessionsQueryService>('sessions')
    if (sessions?.get !== undefined) {
      try {
        const live = await sessions.get(sessionId)
        if (live !== undefined && live !== null) {
          const read = projections.getProjections !== undefined
            ? projections.getProjections(live, ['agentTeam'])
            : projections.snapshot?.(live, ['agentTeam'])
          return { live: true, enabled: teamEnabledFromProjectionRead(read) }
        }
      } catch {
        // live 读取失败：回退冷缓存
      }
    }
    if (!coldHeadersLoaded) return { live: false, enabled: false }
    const header = headers.get(sessionId)
    if (header === undefined || projections.getProjectionsFromCache === undefined) return { live: false, enabled: false }
    try {
      return { live: false, enabled: teamEnabledFromProjectionRead(projections.getProjectionsFromCache(header, ['agentTeam'])) }
    } catch {
      return { live: false, enabled: false }
    }
  }

  interface RefreshedRoot {
    members?: TaskSessionMembers | undefined
    descendants?: readonly string[]
  }

  /**
   * 刷新一批根。track=true 时同步 trackedRoots（快照路径）；notify=true 时只对值变化回调（事件路径）。
   */
  const refreshRoots = async (roots: readonly string[], options: { track: boolean; notify: boolean }): Promise<Map<string, TaskSessionMembers>> => {
    const ids = [...new Set(roots.filter((id) => id !== ''))]
    if (options.track) {
      trackedRoots = new Set(ids)
      for (const root of [...descendantsByRoot.keys()]) {
        if (!trackedRoots.has(root)) descendantsByRoot.delete(root)
      }
    }
    const result = new Map<string, TaskSessionMembers>()
    if (ids.length === 0) return result

    const subagents = service<{ listDescendants?: (rootSessionId: string, signal?: AbortSignal) => Promise<unknown> }>('subagents')
    if (subagents?.listDescendants === undefined) {
      // 旧宿主没有 subagents 服务：不猜，全部缺省（Client 不显示）。
      for (const id of ids) {
        if (cache.delete(id)) {
          // 仅 cache 清理；没有可展示的数据。
        }
        descendantsByRoot.delete(id)
      }
      return result
    }

    const rowsByRoot = new Map<string, DescendantRow[] | undefined>()
    const liveMode = new Map<string, { live: boolean; enabled: boolean }>()
    for (const id of ids) {
      let rows: unknown
      try {
        rows = await subagents.listDescendants(id)
      } catch {
        rows = undefined
      }
      rowsByRoot.set(id, parseDescendantRows(rows))
      liveMode.set(id, await readTeamMode(id, false))
    }
    const coldIds = ids.filter((id) => liveMode.get(id)?.live !== true)
    if (coldIds.length > 0) {
      await loadHeaders()
      for (const id of coldIds) liveMode.set(id, await readTeamMode(id, true))
    }

    for (const id of ids) {
      const previous = cache.get(id)
      const rows = rowsByRoot.get(id)
      if (rows === undefined) {
        cache.delete(id)
        descendantsByRoot.delete(id)
        continue
      }
      const members = membersFromDescendantRows(rows, liveMode.get(id)?.enabled === true)
      if (members === undefined) {
        cache.delete(id)
        descendantsByRoot.delete(id)
        continue
      }
      cache.set(id, members)
      result.set(id, members)
      descendantsByRoot.set(id, new Set(rows.map((row) => row.id)))
      if (options.notify && !sameMembers(previous, members)) deps.onMembersChange?.(id)
    }
    return result
  }

  let unsubscribe: (() => void) | undefined
  let scheduled = false
  const pendingRoots = new Set<string>()
  const flush = (): void => {
    scheduled = false
    const roots = [...pendingRoots]
    pendingRoots.clear()
    if (disposed || roots.length === 0) return
    void refreshRoots(roots, { track: false, notify: true }).catch(() => undefined)
  }
  const handler = (...args: unknown[]): void => {
    const [sessionArg, eventArg] = args as [{ id?: unknown } | undefined, { type?: unknown } | undefined]
    const type = eventArg?.type
    if (typeof type !== 'string' || !MEMBERS_EVENT_TYPES.has(type)) return
    const sessionId = typeof sessionArg?.id === 'string' ? sessionArg.id : undefined
    if (sessionId === undefined || sessionId === '') return
    let affected = false
    for (const root of trackedRoots) {
      if (root === sessionId || descendantsByRoot.get(root)?.has(sessionId) === true) {
        pendingRoots.add(root)
        affected = true
      }
    }
    if (!affected || scheduled) return
    scheduled = true
    // 等 projection 的 listener 先 fold（同 session-context）。
    void Promise.resolve().then(flush).catch(() => undefined)
  }

  return {
    refresh(sessionIds: readonly string[]) {
      return refreshRoots(sessionIds, { track: true, notify: false })
    },
    get(sessionId: string) {
      return cache.get(sessionId)
    },
    subscribe() {
      if (unsubscribe !== undefined) return unsubscribe
      const disposable = deps.ctx.on('session/event', handler)
      const off = (): void => {
        try { disposable?.() } catch { /* disposer 幂等 */ }
        unsubscribe = undefined
      }
      unsubscribe = off
      return off
    },
    dispose() {
      disposed = true
      unsubscribe?.()
    },
  }
}
