/**
 * 运行中列的「非 commander 会话卡」数据源（方案 A：纯 Client）。
 *
 * 数据全部来自 DSH Client 已有服务，不新增 Host 字段 / 路由：
 *   - `ctx.sessions.list`        —— Host 已按 remoteAccess 过滤的会话目录（含 running / updatedAt / cwd）
 *   - `ctx.uiSession.sessionStatus` —— running + completionUnread（Host 阅读记录）
 *   - `ctx.get('workspaces').list` —— archivedSessionIds
 *
 * commander 归属由 commander 快照构造（binding / formerCommanders / tasks /
 * workSessions）；点击跳转复用既有的 `uiWorkspace.openSession`。
 *
 * 已知限制（与可行性评估一致）：
 *   - 阅读记录只在 Host 内存，Host 重启后未读清空；
 *   - 原生壳窗（独立 WebView，无 DSH Client 服务）不显示会话卡；
 *   - dismissed 只在当前页面的内存里（不跨窗口、不持久化）。
 */
import type { SessionStatusSource } from './approval.ts'
import { boardFilterTimeBounds, normalizeBoardKeyword } from './board.ts'
import type { BoardFilter } from './board.ts'

/* ---------------------------------------------------------------------------
 * DSH Client 服务的鸭子类型面（零运行时依赖，不 import DSH 包）
 * ------------------------------------------------------------------------- */

/** `ctx.sessions.list` 行（SessionSummary 的子集）。 */
export interface ForeignSessionRow {
  readonly id: string
  readonly title?: string
  readonly displayTitle?: string
  readonly cwd?: string
  readonly parentId?: string
  readonly origin?: string
  readonly running?: boolean
  readonly blank?: boolean
  readonly updatedAt?: number
}

/** `ctx.sessions.list` 快照（SessionListState 的子集）。 */
export interface ForeignSessionListState {
  readonly ids: readonly string[]
  readonly byId: Readonly<Record<string, ForeignSessionRow>>
}

export interface ForeignSessionListSource {
  getSnapshot(): ForeignSessionListState
  subscribe(listener: () => void): () => void
}

/** `ctx.get('workspaces').list` 里与归档有关的子集。 */
export interface ForeignWorkspacesState {
  readonly archivedSessionIds?: readonly string[]
}

export interface ForeignWorkspacesSource {
  getSnapshot(): ForeignWorkspacesState
  subscribe(listener: () => void): () => void
}

/* ---------------------------------------------------------------------------
 * 视图模型
 * ------------------------------------------------------------------------- */

/** 一张非 commander 会话卡（只读视图模型）。 */
export interface ForeignSessionCard {
  readonly sessionId: string
  readonly title: string
  readonly cwd?: string
  /** 最近一次用户提示词时间；也是「本轮已 dismissed」的版本。 */
  readonly updatedAt: number
  readonly running: boolean
  readonly unread: boolean
  /** 未读且最近完成的回合以执行错误结束。 */
  readonly failed: boolean
}

/** BoardPage 订阅的快照。 */
export interface ForeignSessionsSnapshot {
  /** 会话目录服务是否可用（缺服务时不渲染开关 / 卡片）。 */
  readonly available: boolean
  /** 当前页面是否是 owner peer（非 owner 不展示任何会话标题 / 路径）。 */
  readonly owner: boolean
  readonly cards: readonly ForeignSessionCard[]
}

export const EMPTY_FOREIGN_SESSIONS_SNAPSHOT: ForeignSessionsSnapshot = Object.freeze({
  available: false,
  owner: false,
  cards: Object.freeze([]) as readonly ForeignSessionCard[],
})

/* ---------------------------------------------------------------------------
 * 纯函数：owner / commander 归属 / 候选选择 / 既有筛选兼容
 * ------------------------------------------------------------------------- */

/**
 * 页面是否 owner peer。
 *
 * DSH 在 Web 页面注入 `__DSH_REMOTE_ACCESS__` 首帧：owner 为
 * `{ type: 'baseline', owner: true }`，LiveShare 等非 owner 为 `owner: false`。
 * 明确非 owner → 不展示任何会话标题 / 路径。没有该全局（测试 / 非 DSH 页面）
 * 时按 owner 处理；数据源本身仍由 Host 按 remoteAccess 过滤。
 */
export function isOwnerPeer(raw?: unknown): boolean {
  const value = raw === undefined
    ? (globalThis as { __DSH_REMOTE_ACCESS__?: unknown }).__DSH_REMOTE_ACCESS__
    : raw
  if (typeof value !== 'object' || value === null) return true
  const baseline = value as { type?: unknown; owner?: unknown }
  return !(baseline.type === 'baseline' && baseline.owner === false)
}

/** 从 commander 快照构造「属于 commander」的会话集合。 */
export function commanderSessionIds(
  snapshot: CommanderOwnershipSnapshot | undefined,
): Set<string> {
  const ids = new Set<string>()
  const add = (value: unknown): void => {
    if (typeof value === 'string' && value !== '') ids.add(value)
  }
  add(snapshot?.binding?.sessionId)
  for (const commander of snapshot?.formerCommanders ?? []) add(commander.sessionId)
  for (const task of snapshot?.tasks ?? []) {
    add(task.primarySessionId)
    for (const round of task.rounds ?? []) add(round.sessionId)
  }
  for (const work of snapshot?.workSessions ?? []) add(work.sessionId)
  return ids
}

/** commander 快照里与归属有关的子集（CommanderState / CommanderSnapshot 都满足）。 */
export interface CommanderOwnershipSnapshot {
  readonly binding?: { readonly sessionId?: string } | null
  readonly formerCommanders?: readonly { readonly sessionId?: string }[]
  readonly tasks?: readonly {
    readonly primarySessionId?: string
    readonly rounds?: readonly { readonly sessionId?: string }[]
  }[]
  readonly workSessions?: readonly { readonly sessionId?: string }[]
}

function sessionTitleOf(row: ForeignSessionRow): string {
  const title = typeof row.title === 'string' ? row.title.trim() : ''
  if (title !== '') return title
  const display = typeof row.displayTitle === 'string' ? row.displayTitle.trim() : ''
  if (display !== '') return display
  return `#${row.id.slice(-4)}`
}

export interface SelectForeignSessionsInput {
  readonly list: ForeignSessionListState | undefined
  readonly statuses: ReadonlyMap<string, {
    readonly running?: boolean
    readonly completionUnread?: boolean
    readonly completionFailed?: boolean
  }> | undefined
  readonly archivedIds: readonly string[] | undefined
  readonly commanderIds: ReadonlySet<string>
  /** sessionId → 点击时的 updatedAt（本地 dismissed 版本）。 */
  readonly dismissed: ReadonlyMap<string, number>
  readonly owner: boolean
}

/**
 * 选出运行中列应展示的非 commander 会话卡：
 *   running || completionUnread，且不在 commander 集合 / 非 blank / 非 archived /
 *   非 subagent / 非 side。
 * dismissed 只隐藏「仍在 running 且 updatedAt 未前进」的卡；新未读或新活动会再出现。
 */
export function selectForeignSessions(input: SelectForeignSessionsInput): ForeignSessionCard[] {
  if (!input.owner || input.list === undefined) return []
  const archived = new Set(input.archivedIds ?? [])
  const cards: ForeignSessionCard[] = []
  for (const id of input.list.ids) {
    const row = input.list.byId[id]
    if (row === undefined) continue
    if (row.blank === true) continue
    if (row.origin === 'subagent' || row.origin === 'side') continue
    if (archived.has(id)) continue
    if (input.commanderIds.has(id)) continue
    const status = input.statuses?.get(id)
    const running = status?.running ?? row.running === true
    const unread = status?.completionUnread === true
    if (!running && !unread) continue
    const updatedAt = typeof row.updatedAt === 'number' && Number.isFinite(row.updatedAt) ? row.updatedAt : 0
    if (running && !unread) {
      const dismissedAt = input.dismissed.get(id)
      if (dismissedAt !== undefined && updatedAt <= dismissedAt) continue
    }
    cards.push({
      sessionId: id,
      title: sessionTitleOf(row),
      ...(typeof row.cwd === 'string' && row.cwd !== '' ? { cwd: row.cwd } : {}),
      updatedAt,
      running,
      unread,
      failed: unread && status?.completionFailed === true,
    })
  }
  cards.sort((left, right) => {
    if (left.running !== right.running) return left.running ? -1 : 1
    if (left.updatedAt !== right.updatedAt) return right.updatedAt - left.updatedAt
    return left.sessionId.localeCompare(right.sessionId)
  })
  return cards
}

/** 把 cwd 映射到 commander 快照里的工作区（先精确、再最长前缀）。 */
export function workspaceIdForCwd(
  cwd: string | undefined,
  workspaces: readonly { id: string; path?: string }[],
): string | undefined {
  if (cwd === undefined || cwd === '') return undefined
  const target = cwd.replace(/[\\/]+$/u, '') || cwd
  let best: { id: string; length: number } | undefined
  for (const workspace of workspaces) {
    const rawPath = workspace.path?.trim()
    if (rawPath === undefined || rawPath === '') continue
    const root = rawPath.replace(/[\\/]+$/u, '') || rawPath
    const matched = target === root
      || (root === '/' ? target.startsWith('/') : target.startsWith(`${root}/`) || target.startsWith(`${root}\\`))
    if (!matched) continue
    if (best === undefined || root.length > best.length) best = { id: workspace.id, length: root.length }
  }
  return best?.id
}

export interface ForeignSessionFilterContext {
  readonly filter: BoardFilter
  readonly workspaces: readonly { id: string; path?: string }[]
  readonly now?: number
}

/**
 * 把看板既有筛选套到会话卡上：
 *   - 「显示全部对话」= 否 → 不显示任何会话卡；
 *   - priority / sessionId / requirement 是任务维度 → 会话卡不适用（隐藏）；
 *   - workspaceIds：按 cwd → 工作区（含子目录前缀）匹配；
 *   - keyword：匹配标题或 cwd；
 *   - time：按 updatedAt 判定；timeField=created 时会话卡没有 createdAt → 隐藏。
 */
export function filterForeignSessionCards(
  cards: readonly ForeignSessionCard[],
  context: ForeignSessionFilterContext,
): ForeignSessionCard[] {
  const { filter } = context
  if (!filter.showAllSessions || cards.length === 0) return []
  if (filter.priority !== '' || filter.sessionId !== '' || filter.requirement !== '') return []
  const keyword = normalizeBoardKeyword(filter.keyword).toLowerCase()
  const bounds = boardFilterTimeBounds(filter, context.now)
  const hasTime = bounds.from !== undefined || bounds.to !== undefined
  if (hasTime && filter.timeField === 'created') return []
  const selectedWorkspaces = filter.workspaceIds.length > 0 ? new Set(filter.workspaceIds) : undefined
  return cards.filter(card => {
    if (keyword !== '' && !`${card.title}\n${card.cwd ?? ''}`.toLowerCase().includes(keyword)) return false
    if (selectedWorkspaces !== undefined) {
      const workspaceId = workspaceIdForCwd(card.cwd, context.workspaces)
      if (workspaceId === undefined || !selectedWorkspaces.has(workspaceId)) return false
    }
    if (hasTime) {
      if (bounds.from !== undefined && card.updatedAt < bounds.from) return false
      if (bounds.to !== undefined && card.updatedAt >= bounds.to) return false
    }
    return true
  })
}

/* ---------------------------------------------------------------------------
 * 可订阅数据源（BoardPage 用 useSyncExternalStore 订阅）
 * ------------------------------------------------------------------------- */

export interface ForeignSessionsSource {
  getSnapshot(): ForeignSessionsSnapshot
  subscribe(listener: () => void): () => void
  /** 点击「进行中」会话卡：按 updatedAt 版本隐藏，直到新活动 / 新未读。 */
  dismiss(sessionId: string, updatedAt: number): void
  /** 点击「完成未读」会话卡：请求 Host 置读（官方自动 ack 仍会兜底）。 */
  markRead(sessionId: string): Promise<void>
  /** 重新解析晚到的 sessions / workspaces 服务并重算。 */
  refresh(): void
  dispose(): void
}

export interface ForeignSessionsSourceOptions {
  /** 读取 `ctx.get('sessions')`（服务缺席 / 形状不符时返回 undefined 即可）。 */
  getSessions: () => unknown
  /** 读取 `ctx.get('workspaces')`。 */
  getWorkspaces: () => unknown
  /** `uiSession.sessionStatus` 的惰性观察源（含 mark）。 */
  statusSource: SessionStatusSource
  /** commander store（只读快照 + 订阅）。 */
  commander: {
    getSnapshot(): CommanderOwnershipSnapshot
    subscribe(listener: () => void): () => void
  }
  /** owner 判定；缺省读页面注入的 remoteAccess baseline。 */
  isOwner?: () => boolean
  /** mark 失败等可恢复错误（默认 console.warn）。 */
  onError?: (message: string, error: unknown) => void
}

function isObservable(value: unknown): value is { getSnapshot(): unknown; subscribe(listener: () => void): () => void } {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as { getSnapshot?: unknown; subscribe?: unknown }
  return typeof candidate.getSnapshot === 'function' && typeof candidate.subscribe === 'function'
}

/**
 * DSH 0.3.x 的真实服务形状：`ctx.sessions` 是 ClientSessions（没有顶层
 * getSnapshot/subscribe），可订阅的快照在 `.list`（SnapshotStore<SessionListState>）；
 * `ctx.workspaces` 是 WorkspaceController，快照同样在 `.list`（WorkspaceSource）。
 * 旧 fake / 旧宿主可能直接传 ObservableSnapshot 本身 —— 两种都接受。
 */
function listCandidates(value: unknown): unknown[] {
  if (typeof value !== 'object' || value === null) return []
  let nested: unknown
  try {
    nested = (value as { list?: unknown }).list
  } catch {
    return [value]
  }
  return nested === undefined || nested === null ? [value] : [nested, value]
}

export function asForeignSessionListSource(value: unknown): ForeignSessionListSource | undefined {
  for (const candidate of listCandidates(value)) {
    if (!isObservable(candidate)) continue
    try {
      const snapshot = candidate.getSnapshot()
      if (typeof snapshot !== 'object' || snapshot === null) continue
      const record = snapshot as { ids?: unknown; byId?: unknown }
      if (!Array.isArray(record.ids)) continue
      if (typeof record.byId !== 'object' || record.byId === null) continue
      return candidate as unknown as ForeignSessionListSource
    } catch {
      // 继续尝试下一个候选（服务本身 / .list）
    }
  }
  return undefined
}

export function asForeignWorkspacesSource(value: unknown): ForeignWorkspacesSource | undefined {
  for (const candidate of listCandidates(value)) {
    if (!isObservable(candidate)) continue
    try {
      const snapshot = candidate.getSnapshot()
      if (typeof snapshot !== 'object' || snapshot === null) continue
      const archived = (snapshot as { archivedSessionIds?: unknown }).archivedSessionIds
      if (archived !== undefined && !Array.isArray(archived)) continue
      return candidate as unknown as ForeignWorkspacesSource
    } catch {
      // 继续尝试下一个候选（服务本身 / .list）
    }
  }
  return undefined
}

function sameCards(left: readonly ForeignSessionCard[], right: readonly ForeignSessionCard[]): boolean {
  if (left.length !== right.length) return false
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index]
    const b = right[index]
    if (a === undefined || b === undefined) return false
    if (a.sessionId !== b.sessionId || a.title !== b.title || a.cwd !== b.cwd || a.updatedAt !== b.updatedAt
      || a.running !== b.running || a.unread !== b.unread || a.failed !== b.failed) return false
  }
  return true
}

export function createForeignSessionsSource(options: ForeignSessionsSourceOptions): ForeignSessionsSource {
  const listeners = new Set<() => void>()
  const dismissed = new Map<string, number>()
  let sessions: ForeignSessionListSource | undefined
  let workspaces: ForeignWorkspacesSource | undefined
  let offSessions: (() => void) | undefined
  let offWorkspaces: (() => void) | undefined
  let disposed = false
  let snapshot: ForeignSessionsSnapshot = {
    available: false,
    owner: options.isOwner?.() ?? isOwnerPeer(),
    cards: [],
  }

  const notify = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener()
      } catch (error) {
        options.onError?.('listener', error)
      }
    }
  }

  function resolveServices(): void {
    if (disposed) return
    const nextSessions = asForeignSessionListSource(options.getSessions())
    if (nextSessions !== sessions) {
      offSessions?.()
      sessions = nextSessions
      offSessions = nextSessions?.subscribe(recompute)
    }
    const nextWorkspaces = asForeignWorkspacesSource(options.getWorkspaces())
    if (nextWorkspaces !== workspaces) {
      offWorkspaces?.()
      workspaces = nextWorkspaces
      offWorkspaces = nextWorkspaces?.subscribe(recompute)
    }
  }

  function recompute(): void {
    if (disposed) return
    const list = sessions?.getSnapshot()
    const listIds = new Set(list?.ids ?? [])
    // 只清理已不在目录里的 dismissed；会话短暂状态抖动不丢版本。
    for (const id of [...dismissed.keys()]) if (!listIds.has(id)) dismissed.delete(id)
    const owner = options.isOwner?.() ?? isOwnerPeer()
    const cards = selectForeignSessions({
      list,
      statuses: options.statusSource.getSnapshot(),
      archivedIds: workspaces?.getSnapshot().archivedSessionIds,
      commanderIds: commanderSessionIds(options.commander.getSnapshot()),
      dismissed,
      owner,
    })
    const next: ForeignSessionsSnapshot = { available: sessions !== undefined, owner, cards }
    if (snapshot.available === next.available && snapshot.owner === next.owner && sameCards(snapshot.cards, next.cards)) return
    snapshot = next
    notify()
  }

  const offStatus = options.statusSource.subscribe(recompute)
  const offCommander = options.commander.subscribe(recompute)
  resolveServices()
  recompute()

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    dismiss(sessionId, updatedAt) {
      if (disposed || sessionId === '' || !Number.isFinite(updatedAt)) return
      dismissed.set(sessionId, updatedAt)
      recompute()
    },
    async markRead(sessionId) {
      const mark = options.statusSource.mark
      if (typeof mark !== 'function') return
      try {
        await mark.call(options.statusSource, sessionId, false)
      } catch (error) {
        options.onError?.('markRead', error)
      }
    },
    refresh() {
      if (disposed) return
      resolveServices()
      recompute()
    },
    dispose() {
      if (disposed) return
      disposed = true
      offSessions?.()
      offWorkspaces?.()
      offStatus()
      offCommander()
      listeners.clear()
    },
  }
}
