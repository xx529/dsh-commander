// 任务主会话的协作成员计数与逐成员投影：子 agent（subagent）与 Agent Teams teammate。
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
// - sessionAgents（逐成员投影，加法字段）：每个可达后代一行，顺序保持 listDescendants 目录顺序
//   （working 排序由 Client 做）。name 是确定性展示名 = path ?? name ?? label ?? 短 id；
//   rawName 保留 catalog 原始 name；working 只读 ctx.agents.get(id)?.status === 'running'
//   （找到但非 running → false；agents 服务可用但 get 返回空 = 该成员未加载/已释放，
//   当前没有执行中的回合 → false，与 DSH list_agents 的 inactive 同口径；无 agents 服务 /
//   查询抛错 / 状态非法 → undefined）；tasks 只取根 agentTeam 投影
//   tasks[] 中 ownerId === 该成员 id 的非 deleted 任务（仅 pending/in_progress/completed，按投影顺序）；
//   ownerId 缺失时仅当 ownerName 在该 root 成员 rawName/path 中唯一匹配才归属（歧义/无匹配不归属，
//   不按名字猜）。diagnostic 行（kind='diagnostic'）name 用短 id，带 diagnostic:true 与 reason，
//   不伪造 label/path。
// - 缺失 subagents 服务 / 投影 / 读取失败 → undefined（Client 不显示）；空目录 → {0,0}（Client 也不显示）。
import type { AgentsService, CordisContext, SessionsQueryService, SessionProjectionsService } from '../dsh-types.ts'

export interface TaskSessionMembers {
  /** 根会话可达的 subagent 后代数（排除根自身；按 Session id 去重）。 */
  subagents: number
  /** Agent Teams 开启时，可寻址的 continuable teammate 数（排除 Lead 根自身）；关闭时 0。 */
  teammates: number
}

/** 成员名下的一条任务板任务（仅未删除；投影顺序）。 */
export interface TaskSessionAgentTaskView {
  id: string
  subject: string
  status: 'pending' | 'in_progress' | 'completed'
  ready?: boolean
}

/** 主会话的一个协作成员（sessionAgents 行；加法投影）。 */
export interface TaskSessionAgentView {
  /** 后代会话 id（与 roundTokensByAgent[].sessionId 同一键）。 */
  id: string
  /** 确定性展示名：path ?? name ?? label ?? 短 id（diagnostic 行恒为短 id）。 */
  name: string
  /** catalog 原始 name（rank/ownerName 匹配用；不伪造）。 */
  rawName?: string
  /** catalog 创建说明（不是实时任务）。 */
  label?: string
  /** 根到成员的斜杠路径（catalog 有 name 时）。 */
  path?: string
  mode?: string
  kind?: string
  /** teamEnabled && kind === 'child' && mode === 'continuable'（与 teammates 计数同口径）。 */
  teammate: boolean
  /**
   * true = agents.get(id)?.status === 'running'；false = 已加载但非 running，或 agents 服务可用
   * 但 get 返回空（未加载/已释放 ⇒ 当前无执行中回合，DSH list_agents 的 inactive 口径）；
   * undefined = 无 agents 服务 / 查询抛错 / 状态非法（未知）。
   */
  working?: boolean
  /** 仅 ownerId 归属该成员的未删除任务，按 agentTeam 投影顺序；投影不可读时缺省。 */
  tasks?: TaskSessionAgentTaskView[]
  /** true = 该行是 catalog 诊断行（目录不可读/不支持）。 */
  diagnostic?: boolean
  /** 诊断原因（corrupt/unavailable/unsupported）。 */
  reason?: string
}

export interface SessionMembersTracker {
  /** 刷新给定会话的成员计数并写缓存；返回缓存里最新的 sessionId → 值。 */
  refresh(sessionIds: readonly string[]): Promise<Map<string, TaskSessionMembers>>
  /** 同步读取上次 refresh / 事件刷新后的结果（emitTaskChange 用）。 */
  get(sessionId: string): TaskSessionMembers | undefined
  /** 同步读取上次 refresh / 事件刷新后的逐成员投影（emitTaskChange 用）；无缓存 → undefined。 */
  getAgents(sessionId: string): TaskSessionAgentView[] | undefined
  /** 订阅 session/event 与 agent/status：catalog/Team/任务/工作态变化后刷新并通知变化。 */
  subscribe(): () => void
  dispose(): void
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const nonEmptyString = (value: unknown): string | undefined =>
  (typeof value === 'string' && value !== '' ? value : undefined)

/** 短 id 规则：前 8 个字符（短于 8 则原样）。仅用于无 name/path/label 或 diagnostic 行的确定性展示名。 */
const SHORT_ID_LENGTH = 8
const shortIdOf = (id: string): string => (id.length > SHORT_ID_LENGTH ? id.slice(0, SHORT_ID_LENGTH) : id)

interface DescendantRow {
  id: string
  kind?: string
  mode?: string
  name?: string
  label?: string
  path?: string
  parentId?: string
  depth?: number
  reason?: string
}

/** 解析 listDescendants 的行；不是数组 → undefined；非法行跳过（保留 name/label/path/mode/kind/parentId/depth/reason）。 */
export function parseDescendantRows(rows: unknown): DescendantRow[] | undefined {
  if (!Array.isArray(rows)) return undefined
  const parsed: DescendantRow[] = []
  for (const row of rows) {
    if (!isRecord(row) || typeof row.id !== 'string' || row.id === '') continue
    const name = nonEmptyString(row.name)
    const label = nonEmptyString(row.label)
    const path = nonEmptyString(row.path)
    const parentId = nonEmptyString(row.parentId)
    const reason = nonEmptyString(row.reason)
    parsed.push({
      id: row.id,
      ...(typeof row.kind === 'string' ? { kind: row.kind } : {}),
      ...(typeof row.mode === 'string' ? { mode: row.mode } : {}),
      ...(name !== undefined ? { name } : {}),
      ...(label !== undefined ? { label } : {}),
      ...(path !== undefined ? { path } : {}),
      ...(parentId !== undefined ? { parentId } : {}),
      ...(typeof row.depth === 'number' && Number.isFinite(row.depth) ? { depth: row.depth } : {}),
      ...(reason !== undefined ? { reason } : {}),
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

/** agentTeam 投影里的任务板原始行（只保留视图需要的字段；已过滤 deleted）。 */
export interface TeamTaskLike {
  id: string
  subject: string
  status: 'pending' | 'in_progress' | 'completed'
  ownerId?: string
  ownerName?: string
  ready?: boolean
}

const TEAM_TASK_STATUSES: ReadonlySet<string> = new Set(['pending', 'in_progress', 'completed'])

/**
 * `agentTeam` 投影视图 → 未删除任务板（只保留 pending/in_progress/completed 且 subject 为字符串、
 * id 非空的行；ownerId/ownerName 非空字符串才保留；ready 仅布尔）。不可读 → undefined。
 * 不按 enabled 过滤 tasks（DSH 投影自身在 Team 关闭时任务板为空）。
 */
export function teamTasksFromProjectionRead(read: unknown): TeamTaskLike[] | undefined {
  if (!isRecord(read)) return undefined
  const values = isRecord(read.values) ? read.values : undefined
  if (values === undefined) return undefined
  const team = values.agentTeam
  if (!isRecord(team) || !Array.isArray(team.tasks)) return undefined
  const out: TeamTaskLike[] = []
  for (const raw of team.tasks) {
    if (!isRecord(raw)) continue
    const id = nonEmptyString(raw.id)
    if (id === undefined) continue
    if (typeof raw.subject !== 'string') continue
    const status = typeof raw.status === 'string' && TEAM_TASK_STATUSES.has(raw.status)
      ? raw.status as TeamTaskLike['status']
      : undefined
    if (status === undefined) continue
    const ownerId = nonEmptyString(raw.ownerId)
    const ownerName = nonEmptyString(raw.ownerName)
    out.push({
      id,
      subject: raw.subject,
      status,
      ...(ownerId !== undefined ? { ownerId } : {}),
      ...(ownerName !== undefined ? { ownerName } : {}),
      ...(typeof raw.ready === 'boolean' ? { ready: raw.ready } : {}),
    })
  }
  return out
}

/**
 * 行 → 逐成员投影（与 membersFromDescendantRows 同源、按 Session id 去重、保持目录顺序）。
 * - 名称：diagnostic → 短 id；否则 path ?? name ?? label ?? 短 id。
 * - teammate：teamEnabled && kind === 'child' && mode === 'continuable'。
 * - working：由 workingOf 提供（false 含未加载/已释放；无 agents 服务/读取异常 → undefined）。
 * - tasks：仅当 tasks 可读（agentTeam 投影 tasks 为数组）时输出数组；ownerId === id 权威，
 *   ownerId 缺失时仅当 ownerName 在成员 rawName/path 中唯一匹配才归属（多成员同名 → 不归属）。
 */
export function agentsFromDescendantRows(
  rows: readonly DescendantRow[],
  options: {
    teamEnabled: boolean
    tasks?: readonly TeamTaskLike[]
    workingOf?: (sessionId: string) => boolean | undefined
  },
): TaskSessionAgentView[] {
  const seen = new Set<string>()
  const members: DescendantRow[] = []
  for (const row of rows) {
    if (seen.has(row.id)) continue
    seen.add(row.id)
    members.push(row)
  }
  // ownerName 兜底：只在成员 rawName / path 中唯一匹配（同一值映射多个成员 → null 歧义）。
  const byOwnerName = new Map<string, string | null>()
  for (const row of members) {
    if (row.kind === 'diagnostic') continue
    const names = new Set<string>()
    if (row.name !== undefined) names.add(row.name)
    if (row.path !== undefined) names.add(row.path)
    for (const value of names) {
      const existing = byOwnerName.get(value)
      if (existing === undefined) byOwnerName.set(value, row.id)
      else if (existing !== row.id) byOwnerName.set(value, null)
    }
  }
  const tasksByAgent = new Map<string, TaskSessionAgentTaskView[]>()
  if (options.tasks !== undefined) {
    for (const task of options.tasks) {
      let owner: string | undefined
      if (task.ownerId !== undefined) {
        owner = task.ownerId
      } else if (task.ownerName !== undefined) {
        const matched = byOwnerName.get(task.ownerName)
        if (typeof matched === 'string') owner = matched
      }
      if (owner === undefined || !seen.has(owner)) continue
      const list = tasksByAgent.get(owner) ?? []
      list.push({
        id: task.id,
        subject: task.subject,
        status: task.status,
        ...(task.ready !== undefined ? { ready: task.ready } : {}),
      })
      tasksByAgent.set(owner, list)
    }
  }
  return members.map((row) => {
    const diagnostic = row.kind === 'diagnostic'
    const name = diagnostic
      ? shortIdOf(row.id)
      : (row.path ?? row.name ?? row.label ?? shortIdOf(row.id))
    // 诊断行（目录不可读/不支持）没有可信的工作态，不把 get 返回空误标成空闲。
    const working = diagnostic ? undefined : options.workingOf?.(row.id)
    const tasks = options.tasks !== undefined ? (tasksByAgent.get(row.id) ?? []) : undefined
    return {
      id: row.id,
      name,
      teammate: options.teamEnabled && !diagnostic && row.kind === 'child' && row.mode === 'continuable',
      ...(row.name !== undefined ? { rawName: row.name } : {}),
      ...(row.label !== undefined ? { label: row.label } : {}),
      ...(row.path !== undefined ? { path: row.path } : {}),
      ...(row.mode !== undefined ? { mode: row.mode } : {}),
      ...(row.kind !== undefined ? { kind: row.kind } : {}),
      ...(working !== undefined ? { working } : {}),
      ...(tasks !== undefined ? { tasks } : {}),
      ...(diagnostic ? { diagnostic: true } : {}),
      ...(diagnostic && row.reason !== undefined ? { reason: row.reason } : {}),
    }
  })
}

const sameMembers = (left: TaskSessionMembers | undefined, right: TaskSessionMembers | undefined): boolean =>
  left === right
  || (left !== undefined && right !== undefined
    && left.subagents === right.subagents && left.teammates === right.teammates)

/** 逐成员投影比较（含 working 状态）：字段构造顺序固定，序列化比较即可。 */
const sameAgents = (left: readonly TaskSessionAgentView[] | undefined, right: readonly TaskSessionAgentView[] | undefined): boolean =>
  left === right
  || (left !== undefined && right !== undefined && JSON.stringify(left) === JSON.stringify(right))

/** 会改变成员计数/投影的事件：父 catalog 增员 / Team 开关 / Team task（历史 Team 无 team/mode，
 *  首个 team/task 会让投影 enabled 变 true）。 */
const MEMBERS_EVENT_TYPES = new Set(['subagent/catalog', 'team/mode', 'team/task'])

export function createSessionMembersTracker(deps: {
  ctx: CordisContext
  /** 事件驱动刷新后值有变化时回调（参数：root sessionId）。 */
  onMembersChange?: (sessionId: string) => void
}): SessionMembersTracker {
  const cache = new Map<string, TaskSessionMembers>()
  const agentsCache = new Map<string, TaskSessionAgentView[]>()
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

  interface TeamProjectionInfo {
    live: boolean
    enabled: boolean
    tasks?: TeamTaskLike[]
  }

  /**
   * 读根的 Team 投影（enabled + tasks）：live 用 getProjections，冷会话用 listSessions header +
   * getProjectionsFromCache。live 一样返回 live（即使没有投影视图），这样不会错误回退冷缓存。
   */
  const readTeamProjection = async (sessionId: string, coldHeadersLoaded: boolean): Promise<TeamProjectionInfo> => {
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
          const tasks = teamTasksFromProjectionRead(read)
          return {
            live: true,
            enabled: teamEnabledFromProjectionRead(read),
            ...(tasks !== undefined ? { tasks } : {}),
          }
        }
      } catch {
        // live 读取失败：回退冷缓存
      }
    }
    if (!coldHeadersLoaded) return { live: false, enabled: false }
    const header = headers.get(sessionId)
    if (header === undefined || projections.getProjectionsFromCache === undefined) return { live: false, enabled: false }
    try {
      const read = projections.getProjectionsFromCache(header, ['agentTeam'])
      const tasks = teamTasksFromProjectionRead(read)
      return {
        live: false,
        enabled: teamEnabledFromProjectionRead(read),
        ...(tasks !== undefined ? { tasks } : {}),
      }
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
   * 同时填 members（计数）与 agents（逐成员投影）两个缓存；每次 refresh 都重新读 agents.get 状态兜底。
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
        cache.delete(id)
        agentsCache.delete(id)
        descendantsByRoot.delete(id)
      }
      return result
    }

    const rowsByRoot = new Map<string, DescendantRow[] | undefined>()
    const teamByRoot = new Map<string, TeamProjectionInfo>()
    for (const id of ids) {
      let rows: unknown
      try {
        rows = await subagents.listDescendants(id)
      } catch {
        rows = undefined
      }
      rowsByRoot.set(id, parseDescendantRows(rows))
      teamByRoot.set(id, await readTeamProjection(id, false))
    }
    const coldIds = ids.filter((id) => teamByRoot.get(id)?.live !== true)
    if (coldIds.length > 0) {
      await loadHeaders()
      for (const id of coldIds) teamByRoot.set(id, await readTeamProjection(id, true))
    }

    // live Agent 工作态（agents.get(id)?.status === 'running'）：
    // - 无 agents 服务 / get 不是函数 → undefined（旧宿主无该能力，不猜）。
    // - 服务可用但 get 返回空 → false：DSH 的 live Agent 注册表只存活 Agent（dsh-agent
    //   AgentRegistry.get 的「no live agent」），子 agent 结算后会被 dispose 并移出注册表。
    //   DSH 官方 list_agents 同样把「get 不到」归为 inactive（无执行中回合，不表示完成/失败）。
    // - 拿到对象：status === 'running' → true；status === 'idle' → false；其他/缺失 → undefined。
    // - 读取抛错 → undefined（不把一次异常读当成空闲）。
    const agentsService = service<AgentsService>('agents')
    const workingOf = (sessionId: string): boolean | undefined => {
      const get = agentsService?.get
      if (typeof get !== 'function') return undefined
      try {
        const agent = get.call(agentsService, sessionId)
        if (agent === undefined || agent === null) return false
        if (typeof agent !== 'object') return undefined
        const status = (agent as { status?: unknown }).status
        if (status === 'running') return true
        if (status === 'idle') return false
        return undefined
      } catch {
        return undefined
      }
    }

    for (const id of ids) {
      const previous = cache.get(id)
      const previousAgents = agentsCache.get(id)
      const rows = rowsByRoot.get(id)
      if (rows === undefined) {
        cache.delete(id)
        agentsCache.delete(id)
        descendantsByRoot.delete(id)
        continue
      }
      const team = teamByRoot.get(id)
      const teamEnabled = team?.enabled === true
      const members = membersFromDescendantRows(rows, teamEnabled)
      if (members === undefined) {
        cache.delete(id)
        agentsCache.delete(id)
        descendantsByRoot.delete(id)
        continue
      }
      const agents = agentsFromDescendantRows(rows, {
        teamEnabled,
        ...(team?.tasks !== undefined ? { tasks: team.tasks } : {}),
        workingOf,
      })
      cache.set(id, members)
      agentsCache.set(id, agents)
      result.set(id, members)
      descendantsByRoot.set(id, new Set(rows.map((row) => row.id)))
      if (options.notify && (!sameMembers(previous, members) || !sameAgents(previousAgents, agents))) {
        deps.onMembersChange?.(id)
      }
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
  const schedule = (roots: Iterable<string>): void => {
    let affected = false
    for (const root of roots) {
      if (!trackedRoots.has(root)) continue
      pendingRoots.add(root)
      affected = true
    }
    if (!affected || scheduled || disposed) return
    scheduled = true
    // 等 projection 的 listener 先 fold（同 session-context）。
    void Promise.resolve().then(flush).catch(() => undefined)
  }
  const rootsFor = (sessionId: string): string[] => {
    const roots: string[] = []
    for (const root of trackedRoots) {
      if (root === sessionId || descendantsByRoot.get(root)?.has(sessionId) === true) roots.push(root)
    }
    return roots
  }
  const handler = (...args: unknown[]): void => {
    const [sessionArg, eventArg] = args as [{ id?: unknown } | undefined, { type?: unknown } | undefined]
    const type = eventArg?.type
    if (typeof type !== 'string' || !MEMBERS_EVENT_TYPES.has(type)) return
    const sessionId = typeof sessionArg?.id === 'string' ? sessionArg.id : undefined
    if (sessionId === undefined || sessionId === '') return
    schedule(rootsFor(sessionId))
  }
  // Cordis `agent/status` 事件：payload `{ agent, status }`（兼容直接传 Agent 的旧/测试形状）。
  // 只认 payload.agent.id / args[0].id；属于 tracked root（root 本身或后代）则异步刷新。
  const statusHandler = (...args: unknown[]): void => {
    const first = args[0]
    const payload = isRecord(first) ? first : undefined
    const agent = payload !== undefined && isRecord(payload.agent) ? payload.agent : payload
    const agentId = nonEmptyString(agent?.id)
    if (agentId === undefined) return
    schedule(rootsFor(agentId))
  }

  return {
    refresh(sessionIds: readonly string[]) {
      return refreshRoots(sessionIds, { track: true, notify: false })
    },
    get(sessionId: string) {
      return cache.get(sessionId)
    },
    getAgents(sessionId: string) {
      return agentsCache.get(sessionId)
    },
    subscribe() {
      if (unsubscribe !== undefined) return unsubscribe
      const disposables: Array<(() => void) | undefined> = []
      disposables.push(deps.ctx.on('session/event', handler))
      try {
        // 旧宿主/不支持该事件名时忽略；工作态变化仍由快照 refresh 重新读 agents.get 兜底。
        disposables.push(deps.ctx.on('agent/status', statusHandler))
      } catch {
        /* 不支持 agent/status：不破坏 subscribe */
      }
      const off = (): void => {
        for (const dispose of disposables) {
          try { dispose?.() } catch { /* disposer 幂等 */ }
        }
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
