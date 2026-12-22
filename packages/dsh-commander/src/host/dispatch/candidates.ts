// 候选构造：allowed 工作区 + 全部非归档会话（不按时间/Top-K 召回）；确认卡候选 ≤8（recommendation 第一）。
// 契约：ARCHITECTURE §5.2/§5.5、m1-contract-patch §1.3。
import { DISPATCH_CANDIDATES_MAX, SESSION_CONTENT_TOP_N, SESSION_CONTENT_TOP_N_MAX } from '../config.ts'
import { panelPresence } from '../api/panel.ts'
import type { CordisContext, SessionsQueryService, WorkspaceRegistryService } from '../dsh-types.ts'
import { cwdBelongsToWorkspace, isRootSession, listNormalizedSessions, matchSessionWorkspaces, readSessionHeaders, readSessionHeadersWithCachedTitles, readSessionTitles, readSessionsByIds, type NormalizedSession } from '../session/session-records.ts'
import { beginForegroundRead, configureSessionContent, readSessionContents, readSessionTitlesCached, sessionContentMetrics } from '../session/session-content.ts'
import type { StoreSet } from '../store/index.ts'
import type { JevAnswers, JevScores } from '../jev/parse.ts'
import { computeJevScores } from '../jev/parse.ts'
import type { JevAnswers as AnswersType } from '../jev/parse.ts'
import type { BuiltJevRequest, DispatchSessionInput, DispatchWorkspaceInput, MappedAnswers } from '../jev/request.ts'
import { mapJevAnswers } from '../jev/request.ts'
import { readableWorkspaceName, resolveWorkspaceNames } from '../workspace-names.ts'
import { listRegisteredWorkspaces } from '../workspace-registry.ts'

export interface DispatchContext {
  workspaces: DispatchWorkspaceInput[]
  sessions: DispatchSessionInput[]
  /** 全部 allowed 工作区 id（白名单校验用）。 */
  allowedWorkspaceIds: string[]
  /** 工作区 id → 展示信息（path/name）。 */
  workspaceById: Map<string, DispatchWorkspaceInput>
  policyById: Map<string, 'inherit' | 'auto'>
}

const asArray = async (value: unknown): Promise<unknown[]> => {
  if (value === undefined || value === null) return []
  const resolved = await value
  return Array.isArray(resolved) ? resolved : []
}

const asString = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined)
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** 工作区视角：registry.list()（同步/异步）∩ 已配置白名单（未配置 → allowed=false 不进入候选）。 */
async function collectWorkspaces(ctx: CordisContext, stores: StoreSet): Promise<{ workspaces: DispatchWorkspaceInput[]; policyById: Map<string, 'inherit' | 'auto'> }> {
  const registered = await listRegisteredWorkspaces(ctx)
  const stored = new Map(stores.workspaces.list().map((record) => [record.id, record]))
  const raw: Array<{ id: string; name: string; path: string }> = []
  for (const item of registered ?? []) {
    raw.push({ id: item.id, name: item.name !== '' ? item.name : item.title !== '' ? item.title : item.id, path: item.path })
  }
  // 注册表不可用（旧宿主/瞬时故障）才回退存储；注册表可用但为空 = 没有有效工作区。
  if (registered === undefined) {
    for (const record of stored.values()) raw.push({ id: record.id, name: record.name || record.id, path: record.path })
  }
  const workspaces: DispatchWorkspaceInput[] = []
  const policyById = new Map<string, 'inherit' | 'auto'>()
  for (const item of raw) {
    const record = stored.get(item.id)
    if (record === undefined || record.allowed !== true) continue
    workspaces.push({
      id: item.id,
      name: item.name,
      path: item.path || record.path,
      summary: record.summary,
      recentSessionTitles: [],
    })
    policyById.set(item.id, record.capabilityPolicy.mode)
  }
  return { workspaces, policyById }
}

interface RegistryWorkspaceLike { id: string; path: string; sessionIds?: string[]; archivedSessionIds?: string[] }

/**
 * registry 的归档会话集合：SessionRecord 不携带归档状态，只有 workspaceRegistry 知道。
 * 真实服务把它挂在**服务级 getter** `archivedSessionIds`（全局集合），旧 fake/兼容形状也可能挂在
 * workspace 条目上，两者合并。
 */
async function archivedSessionIdsOf(ctx: CordisContext, registry: readonly RegistryWorkspaceLike[]): Promise<Set<string>> {
  const archived = new Set<string>()
  for (const workspace of registry) for (const id of workspace.archivedSessionIds ?? []) archived.add(id)
  try {
    const service = ctx.get('workspaceRegistry') as WorkspaceRegistryService | undefined
    for (const id of await asArray(service?.archivedSessionIds)) {
      if (typeof id === 'string' && id !== '') archived.add(id)
    }
  } catch {
    // 服务不可用：退回条目级集合（测试/旧宿主）
  }
  return archived
}

/** registry 工作区列表（含 sessionIds，用于无 cwd 时归属推断）。 */
async function registryWorkspacesOf(ctx: CordisContext): Promise<RegistryWorkspaceLike[]> {
  const registry = ctx.get('workspaceRegistry') as WorkspaceRegistryService | undefined
  const registered = await asArray(registry?.list?.())
  return registered.map((item) => {
    const record = item as { id?: unknown; path?: unknown; sessionIds?: unknown; archivedSessionIds?: unknown }
    return {
      id: asString(record.id) ?? '',
      path: asString(record.path) ?? '',
      sessionIds: Array.isArray(record.sessionIds) ? record.sessionIds.filter((id): id is string => typeof id === 'string') : [],
      archivedSessionIds: Array.isArray(record.archivedSessionIds) ? record.archivedSessionIds.filter((id): id is string => typeof id === 'string') : [],
    }
  }).filter((workspace) => workspace.id !== '')
}

/** 归一后的会话 → 所属工作区 id（registry sessionIds 优先，其次 cwd 前缀）。 */
function workspaceIdOfSession(session: NormalizedSession, workspaces: RegistryWorkspaceLike[], allowedIds?: Set<string>): string | undefined {
  const matches = matchSessionWorkspaces(session, workspaces).filter((workspace) => allowedIds === undefined || allowedIds.has(workspace.id))
  if (matches.length === 0) return undefined
  // 多个候选时取 cwd 最长匹配（嵌套工作区）
  if (matches.length === 1) return (matches[0] as { id: string }).id
  const byPath = matches.filter((workspace) => cwdBelongsToWorkspace(session.cwd, workspace.path))
  const best = (byPath.length > 0 ? byPath : matches)
    .map((workspace) => workspaces.find((item) => item.id === workspace.id))
    .filter((workspace): workspace is RegistryWorkspaceLike => workspace !== undefined)
    .sort((a, b) => b.path.length - a.path.length)[0]
  return best?.id
}

/**
 * 会话视角（两档）：
 * - 默认（headersOnly=false）：registry.sessionIds → listSessions header + projection cache 的
 *   title/lastPromptAt（零日志 I/O）；缓存缺失/旧格式/空标题才回退 readTitleSnapshots(ids)。
 *   lastActiveAt 在有 lastPromptAt 时用它（官方 session list 的 updatedAt 语义），否则保持
 *   max(createdAt, titleUpdatedAt)。
 * - I2 快速路径（headersOnly=true）：只读 listSessions() 的 header，不读任何会话日志；
 *   title 恒为 ''、lastActiveAt 退化为 createdAt。只允许在「显式 mode=new、且已跳过 Jev 会话段」
 *   的调用里使用，因为该路径的最终 target/卡片不依赖会话标题。真实 SessionHeader 不含 title，
 *   所以这不是无损降级，调用方必须显式传 headersOnly。
 */
async function collectSessions(
  ctx: CordisContext,
  allowedWorkspaces: DispatchWorkspaceInput[],
  commanderSessionId: string,
  options: {
    headersOnly?: boolean;
    /** 显式 attach 目标：只对目标工作区 top-N 做合并读取，其余只读标题。 */
    content?: { workspaceId: string; topN?: number; budgetMs?: number };
  } = {},
): Promise<DispatchSessionInput[]> {
  const workspaceIds = new Set(allowedWorkspaces.map((workspace) => workspace.id))
  const registry = await registryWorkspacesOf(ctx)
  const archivedIds = await archivedSessionIdsOf(ctx, registry)
  const idsByWorkspace = new Map<string, string[]>()
  const allIds: string[] = []
  for (const workspace of registry) {
    if (!workspaceIds.has(workspace.id)) continue
    const ids = (workspace.sessionIds ?? []).filter((id) => id !== commanderSessionId && !archivedIds.has(id))
    idsByWorkspace.set(workspace.id, ids)
    for (const id of ids) allIds.push(id)
  }
  const sessions = new Map<string, NormalizedSession>()
  const questionsById = new Map<string, string[]>()
  const questionsLoaded = new Set<string>()
  const headersOnly = options.headersOnly === true
  if (allIds.length > 0) {
    if (headersOnly) {
      const headers = await readSessionHeaders(ctx, allIds.slice(0, 800))
      if (headers.size > 0) {
        for (const [id, session] of headers) sessions.set(id, session)
      } else {
        // 列表不可用/为空：仍用 registry ids 生成 bare 会话（title=''、createdAt=0，不阻塞派发）
        for (const [workspaceId, ids] of idsByWorkspace) {
          for (const id of ids) sessions.set(id, { id, createdAt: 0, isChild: false, live: false, persisted: false, archived: false, title: '', titleUpdatedAt: 0 })
        }
      }
    } else if (options.content !== undefined) {
      // v0.2.14 显式 attach 快速路径：headers 一次拿齐；目标工作区 top-N 合并读 title+questions；
      // P0-1：其余标题优先来自 projection cache（listSessions header 零 I/O），只有缓存
      // 缺失/旧格式/空标题的 id 才走 readSessionTitlesCached 冷读回退。
      const headers = await readSessionHeadersWithCachedTitles(ctx, allIds.slice(0, 800))
      const headerById = new Map(headers)
      const targetIds = idsByWorkspace.get(options.content.workspaceId) ?? []
      const topN = Math.min(Math.max(0, Math.trunc(options.content.topN ?? SESSION_CONTENT_TOP_N)), SESSION_CONTENT_TOP_N_MAX)
      // headers-only 校验：header 存在、未归档、属于目标工作区。缺失的 id 不使用缓存/不读。
      const validTarget = (id: string): boolean => headerById.has(id) && !archivedIds.has(id)
      const orderedTarget = [...targetIds]
        .filter(validTarget)
        .sort((a, b) => (headerById.get(b)?.createdAt ?? 0) - (headerById.get(a)?.createdAt ?? 0))
      const contentIds = orderedTarget.slice(0, topN)
      const beforeRead = sessionContentMetrics()
      const contents = await readSessionContents(ctx, contentIds, { ...(options.content.budgetMs !== undefined ? { budgetMs: options.content.budgetMs } : {}) })
      const titleIds = allIds.filter((id) => headerById.has(id) && !archivedIds.has(id) && !contents.has(id))
      const fallbackTitleIds = titleIds.filter((id) => headerById.get(id)?.titleCached !== true)
      const titles = await readSessionTitlesCached(ctx, fallbackTitleIds)
      const afterRead = sessionContentMetrics()
      try {
        ctx.logger?.info?.(
          `[commander] session-read scoped workspace=${options.content.workspaceId} merged=${contents.size}/${contentIds.length} `
          + `titleMissing=${fallbackTitleIds.length} titleCached=${titleIds.length - fallbackTitleIds.length} contentReads=${afterRead.contentReads - beforeRead.contentReads} `
          + `titleReads=${afterRead.titleReads - beforeRead.titleReads} contentHits=${afterRead.contentHits - beforeRead.contentHits} `
          + `titleHits=${afterRead.titleHits - beforeRead.titleHits} unstable=${afterRead.unstableReads - beforeRead.unstableReads} `
          + `cacheEntries=${afterRead.cacheEntries} cacheBytes=${afterRead.cacheBytes}`,
        )
      } catch { /* 日志失败不影响派发 */ }
      for (const id of allIds) {
        const base = headerById.get(id) ?? {
          id,
          createdAt: 0,
          isChild: false,
          live: false,
          persisted: false,
          archived: false,
          title: '',
          titleUpdatedAt: 0,
        }
        const content = contents.get(id)
        const title = content?.title
          ?? (base.titleCached === true ? base.title : titles.get(id)?.title)
          ?? ''
        const titleUpdatedAt = content?.titleUpdatedAt ?? titles.get(id)?.updatedAt ?? 0
        sessions.set(id, { ...base, title, titleUpdatedAt })
      }
      // 批量失败降级：仍用 registry ids 生成 bare 会话（title=''，不阻塞派发）
      if (sessions.size === 0) {
        for (const [workspaceId, ids] of idsByWorkspace) {
          for (const id of ids) sessions.set(id, { id, createdAt: 0, isChild: false, live: false, persisted: false, archived: false, title: '', titleUpdatedAt: 0 })
        }
      }
      // top-N 成功读到 -> 已处理；预算内没尝试的 -> 空数组（不再兜底读）；读失败的 -> 不标记，
      // 让 attachSessionQuestions 的兜底路径还能补读（正确性优先于预算）。
      const attempted = new Set(contentIds)
      for (const id of targetIds) {
        if (!validTarget(id)) continue
        const content = contents.get(id)
        if (content !== undefined) {
          questionsById.set(id, content.questions)
          questionsLoaded.add(id)
        } else if (!attempted.has(id)) {
          questionsById.set(id, [])
          questionsLoaded.add(id)
        }
      }
    } else {
      for (const [id, session] of await readSessionsByIds(ctx, allIds.slice(0, 800))) sessions.set(id, session)
      // 批量失败降级：仍用 registry ids 生成 bare 会话（title=''，不阻塞派发）
      if (sessions.size === 0) {
        for (const [workspaceId, ids] of idsByWorkspace) {
          for (const id of ids) sessions.set(id, { id, createdAt: 0, isChild: false, live: false, persisted: false, archived: false, title: '', titleUpdatedAt: 0 })
        }
      }
    }
  } else {
    // 无 registry ids（旧宿主/隔离）：metadata 列表 + 仅 cwd 匹配后取标题（仍避免全量标题读取）。
    const listed = await listNormalizedSessions(ctx)
    const matched: NormalizedSession[] = []
    for (const session of listed.sessions) {
      if (session.id === commanderSessionId || session.isChild || session.archived || archivedIds.has(session.id)) continue
      const workspaceId = workspaceIdOfSession(session, registry, workspaceIds)
      if (workspaceId === undefined) continue
      matched.push(session)
      sessions.set(session.id, session)
    }
    if (headersOnly) {
      // header-only 契约：标题/标题时间不可用，显式置空（不要从旧 flat 形状里“捡”到标题）。
      for (const session of matched) {
        session.title = ''
        session.titleUpdatedAt = 0
      }
    } else {
      const fallbackIds = matched.slice(0, 800).filter((session) => session.titleCached !== true).map((session) => session.id)
      const titles = await readSessionTitles(ctx, fallbackIds)
      for (const session of matched) {
        const found = titles.get(session.id)
        if (found !== undefined) {
          session.title = found.title
          session.titleUpdatedAt = found.updatedAt
        }
      }
    }
  }
  const result: DispatchSessionInput[] = []
  const seen = new Set<string>()
  for (const [id, session] of sessions) {
    if (id === commanderSessionId || seen.has(id) || session.isChild || session.archived || archivedIds.has(id)) continue
    const workspaceId = [...idsByWorkspace.entries()].find(([, ids]) => ids.includes(id))?.[0] ?? workspaceIdOfSession(session, registry, workspaceIds)
    if (workspaceId === undefined) continue
    seen.add(id)
    result.push({
      id,
      workspaceId,
      title: session.title,
      lastActiveAt: headersOnly
        ? session.createdAt
        : Math.max(session.createdAt, session.lastPromptAt ?? session.titleUpdatedAt),
      ...(session.contextUsage !== undefined ? { contextUsage: session.contextUsage } : {}),
      ...(session.model !== undefined ? { model: session.model } : {}),
      ...(session.agentPreset !== undefined ? { agentPreset: session.agentPreset } : {}),
      ...(questionsLoaded.has(id) ? { userQuestions: questionsById.get(id) ?? [] } : {}),
    })
    if (result.length >= 800) break
  }
  result.sort((a, b) => b.lastActiveAt - a.lastActiveAt)
  return result
}

export interface WorkspaceSessionView {
  id: string
  title: string
  createdAt: number
  lastActiveAt: number
  contextUsage?: number
  model?: string
  agentPreset?: string
  archived: boolean
}

export type WorkspaceSessionsResult =
  | { status: 'ok'; workspace: WorkspaceDirectoryEntry; sessions: WorkspaceSessionView[] }
  | { status: 'not_found' }

/**
 * 某工作区的会话列表（性能：优先 registry.sessionIds → readTitleSnapshots(ids)，O(会话数)，
 * 不再全量 listSessions；仅当 registry 无 ids 时回退 metadata listSessions 且标题只取匹配 ids）。
 */
export async function collectWorkspaceSessions(input: { ctx: CordisContext; stores: StoreSet; workspaceId: string; includeArchived?: boolean; maxSessions?: number; headersOnly?: boolean }): Promise<WorkspaceSessionsResult> {
  const directory = await collectWorkspaceDirectory({ ctx: input.ctx, stores: input.stores })
  const workspace = directory.find((entry) => entry.id === input.workspaceId)
  if (workspace === undefined) return { status: 'not_found' }
  const commanderSessionId = input.stores.config.get().commander.sessionId
  const registry = await registryWorkspacesOf(input.ctx)
  const registryWorkspace = registry.find((item) => item.id === input.workspaceId)
  const byId = new Map<string, WorkspaceSessionView>()
  const toView = (session: NormalizedSession): WorkspaceSessionView => ({
    id: session.id,
    title: session.title,
    createdAt: session.createdAt,
    lastActiveAt: input.headersOnly === true
      ? session.createdAt
      : Math.max(session.createdAt, session.lastPromptAt ?? session.titleUpdatedAt),
    ...(session.contextUsage !== undefined ? { contextUsage: session.contextUsage } : {}),
    ...(session.model !== undefined ? { model: session.model } : {}),
    ...(session.agentPreset !== undefined ? { agentPreset: session.agentPreset } : {}),
    archived: session.archived,
  })
  const archivedIds = await archivedSessionIdsOf(input.ctx, registry)
  const maxSessions = Math.min(Math.max(input.maxSessions ?? 200, 1), 1_000)
  // 先剔除归档再取 limit：否则大量归档会话会占满名额，真正的活跃会话读不到。
  // includeArchived=true 时保留归档 id（否则它们先被剔除、末尾的 includeArchived 过滤永远看不到）：
  // attach 校验依赖这一点给出「已归档，不能 attach」而不是「不存在」。
  const registryIds = (registryWorkspace?.sessionIds ?? (workspace.sessionIds ?? []))
    .filter((id) => id !== commanderSessionId && (input.includeArchived === true || !archivedIds.has(id)))
    .slice(0, maxSessions)
  if (registryIds.length > 0) {
    // v0.2.14：确认 attach 校验只需要存在/归档/归属，不需要标题；headersOnly 避免整包读日志。
    const fetched = input.headersOnly === true
      ? await readSessionHeaders(input.ctx, registryIds)
      : await readSessionsByIds(input.ctx, registryIds)
    for (const id of registryIds) {
      const session = fetched.get(id)
      if (session === undefined) {
        // 批量读取失败/单条缺失：bare 降级（title=''、createdAt 0），不阻塞路由与绑定。
        byId.set(id, { id, title: '', createdAt: 0, lastActiveAt: 0, archived: false })
        continue
      }
      // D9：工具与面板共用根会话判据（排除子代理/teammate/指挥官）
      if (!isRootSession(session, commanderSessionId)) continue
      byId.set(id, toView(session))
    }
  } else {
    const listed = await listNormalizedSessions(input.ctx)
    const matched: NormalizedSession[] = []
    for (const session of listed.sessions) {
      if (!isRootSession(session, commanderSessionId)) continue
      if ((session.archived || archivedIds.has(session.id)) && input.includeArchived !== true) continue
      if (workspaceIdOfSession(session, registry) !== input.workspaceId) continue
      matched.push(session)
    }
    const fallbackIds = matched.slice(0, maxSessions)
      .filter((session) => session.titleCached !== true)
      .map((session) => session.id)
    const titles = input.headersOnly === true
      ? new Map<string, { title: string; updatedAt: number }>()
      : await readSessionTitles(input.ctx, fallbackIds)
    for (const session of matched) {
      const found = titles.get(session.id)
      if (found !== undefined) {
        session.title = found.title
        session.titleUpdatedAt = found.updatedAt
      }
      byId.set(session.id, toView(session))
    }
  }
  const sessions = [...byId.values()]
    // 归档状态以 registry 为准（SessionRecord/SessionHeader 不带 archived）：默认不返回归档会话。
    .map((session) => ({ ...session, archived: session.archived || archivedIds.has(session.id) }))
    .filter((session) => input.includeArchived === true || !session.archived)
    .sort((a, b) => b.lastActiveAt - a.lastActiveAt)
  return { status: 'ok', workspace, sessions }
}

/** 工作区段的会话标题证据：每个工作区最近活动的 10 条（已排除指挥官自身/子会话/归档）。 */
const RECENT_SESSION_TITLES_MAX = 10

function attachRecentSessionTitles(workspaces: DispatchWorkspaceInput[], sessions: DispatchSessionInput[]): void {
  const byWorkspace = new Map<string, string[]>()
  for (const session of sessions) {
    if (session.title === '') continue
    const titles = byWorkspace.get(session.workspaceId) ?? []
    titles.push(session.title)
    byWorkspace.set(session.workspaceId, titles)
  }
  for (const workspace of workspaces) {
    workspace.recentSessionTitles = (byWorkspace.get(workspace.id) ?? []).slice(0, RECENT_SESSION_TITLES_MAX)
  }
}

/** 收集派发候选上下文（allowed workspaces + 非归档会话，排除指挥官会话）。 */
export async function collectDispatchContext(input: {
  ctx: CordisContext
  stores: StoreSet
  commanderSessionId: string
  /** I2：true = 只读 header，不解码日志取标题；仅显式 mode=new 快速路径可传。 */
  headersOnly?: boolean
  /** v0.2.14：显式 attach 目标工作区的 top-N 合并读取；只在 headersOnly=false 时生效。 */
  content?: { workspaceId: string; topN?: number; budgetMs?: number }
}): Promise<DispatchContext> {
  configureSessionContent(input.stores.config.get().sessionCache)
  // dispatch/attach 的完整上下文构建是前台读：期间暂停后台 stale 刷新，避免抢 IO。
  // 预热走 headersOnly=true，不触发让路（它本身就是后台任务）。
  const releaseForeground = input.headersOnly === true ? undefined : beginForegroundRead()
  try {
    const { workspaces, policyById } = await collectWorkspaces(input.ctx, input.stores)
    const sessions = await collectSessions(input.ctx, workspaces, input.commanderSessionId, {
      headersOnly: input.headersOnly === true,
      ...(input.content !== undefined ? { content: input.content } : {}),
    })
    attachRecentSessionTitles(workspaces, sessions)
    return {
      workspaces,
      sessions,
      allowedWorkspaceIds: workspaces.map((workspace) => workspace.id),
      workspaceById: new Map(workspaces.map((workspace) => [workspace.id, workspace])),
      policyById,
    }
  } finally {
    releaseForeground?.()
  }
}

export interface ConfirmationCandidate {
  workspaceId: string
  workspaceName: string
  workspacePath: string
  mode: 'new' | 'attach'
  sessionId?: string
  sessionTitle?: string
  pWorkspace: number
  pSession: number
  score: number
  reason?: string
}

export interface DispatchComputation {
  scores: JevScores
  recommendation: ConfirmationCandidate
  candidates: ConfirmationCandidate[]
  mapped: MappedAnswers
}

/** 推荐/候选：recommendation 排第一；其余候选按 Jev 概率排序，总数 ≤8。 */
export function buildDispatchCandidates(input: {
  context: DispatchContext
  answers: AnswersType | undefined
  mapped: MappedAnswers
  max?: number
}): DispatchComputation {
  const max = input.max ?? DISPATCH_CANDIDATES_MAX
  const scores = computeJevScores(input.answers ?? {})
  const mapped = input.mapped
  const workspaceId = mapped.workspaceId ?? input.context.workspaces[0]?.id ?? ''
  const workspace = input.context.workspaceById.get(workspaceId)
  const mode = mapped.mode ?? 'new'
  const sessionId = mode === 'attach' ? mapped.sessionId ?? undefined : undefined
  const session = sessionId !== undefined ? input.context.sessions.find((item) => item.id === sessionId) : undefined
  const recommendation: ConfirmationCandidate = {
    workspaceId,
    workspaceName: workspace?.name ?? workspaceId,
    workspacePath: workspace?.path ?? '',
    mode,
    ...(sessionId !== undefined ? { sessionId } : {}),
    ...(session?.title !== undefined && session.title !== '' ? { sessionTitle: session.title } : {}),
    pWorkspace: scores.pWorkspace,
    pSession: scores.pSession,
    score: Number((scores.pWorkspace * Math.max(scores.pSession, mode === 'new' ? 1 : 0.5)).toFixed(4)),
    reason: 'recommendation',
  }
  const candidates: ConfirmationCandidate[] = [recommendation]
  // 其它工作区（new）作为备选；按 pWorkspace 概率降序（概率键为 synthetic id，无法回映射时按白名单顺序）。
  const wProbabilities = input.answers?.workspace?.probabilities ?? {}
  const probabilityByRealId = new Map<string, number>()
  if (input.answers?.workspace !== undefined) {
    for (const [synthetic, probability] of Object.entries(wProbabilities)) {
      // synthetic 形如 w_N，与上下文顺序对应
      const match = /^w_(\d+)$/.exec(synthetic)
      if (match !== null) {
        const workspaceAt = input.context.workspaces[Number(match[1])]
        if (workspaceAt !== undefined) probabilityByRealId.set(workspaceAt.id, probability)
      }
    }
  }
  const alternatives = input.context.workspaces
    .filter((item) => item.id !== recommendation.workspaceId)
    .map((item) => ({ item, probability: probabilityByRealId.get(item.id) ?? 0 }))
    .sort((a, b) => b.probability - a.probability)
  for (const alternative of alternatives) {
    if (candidates.length >= max) break
    candidates.push({
      workspaceId: alternative.item.id,
      workspaceName: alternative.item.name,
      workspacePath: alternative.item.path,
      mode: 'new',
      pWorkspace: alternative.probability,
      pSession: 0,
      score: Number(alternative.probability.toFixed(4)),
      reason: 'alternative_workspace',
    })
  }
  return { scores, recommendation, candidates, mapped }
}

/** 一致性校验：mode=attach 的会话必须属于所选工作区（否则 conflict）。 */
export function findTargetConflict(context: DispatchContext, mapped: MappedAnswers): { message: string } | null {
  if (mapped.mode !== 'attach' || mapped.sessionId === null) return null
  const session = context.sessions.find((item) => item.id === mapped.sessionId)
  if (session === undefined) return { message: `session '${mapped.sessionId}' is not an attachable non-archived session` }
  if (session.workspaceId !== mapped.workspaceId) return { message: `session '${mapped.sessionId}' belongs to '${session.workspaceId}', not '${mapped.workspaceId}'` }
  return null
}

export { panelPresence }


export interface WorkspaceDirectoryEntry {
  id: string
  name: string
  path: string
  allowed: boolean
  summary: string
  policy: 'inherit' | 'auto'
  /** registry 提供的会话 id 列表（性能：按 id 读取会话，避免全量 listSessions）。 */
  sessionIds?: string[]
}

/**
 * 全部工作区目录（注册表中仍存在的工作区；含未 allowed）：commander_task_list 与 candidate 名称/路径解析共用。
 * 注册表可用时，已删除工作区的存储记录不再进入目录；仅 registry 不可用/list() 失败时回退存储。
 */
export async function collectWorkspaceDirectory(input: { ctx: CordisContext; stores: StoreSet }): Promise<WorkspaceDirectoryEntry[]> {
  const registered = await listRegisteredWorkspaces(input.ctx)
  const stored = new Map(input.stores.workspaces.list().map((record) => [record.id, record]))
  const byId = new Map<string, WorkspaceDirectoryEntry>()
  for (const item of registered ?? []) {
    const storedRecord = stored.get(item.id)
    byId.set(item.id, {
      id: item.id,
      name: item.name !== '' ? item.name : item.title !== '' ? item.title : storedRecord?.name ?? item.id,
      path: item.path !== '' ? item.path : storedRecord?.path ?? '',
      allowed: storedRecord?.allowed ?? false,
      summary: storedRecord?.summary ?? '',
      policy: storedRecord?.capabilityPolicy.mode ?? 'inherit',
      ...(item.sessionIds.length > 0 ? { sessionIds: item.sessionIds } : {}),
    })
  }
  if (registered === undefined) {
    for (const record of stored.values()) {
      if (byId.has(record.id)) continue
      byId.set(record.id, { id: record.id, name: record.name.trim(), path: record.path, allowed: record.allowed, summary: record.summary, policy: record.capabilityPolicy.mode })
    }
  }
  const missingNames = [...byId.values()].filter((entry) => readableWorkspaceName(entry.name, entry.id) === undefined).map((entry) => entry.id)
  if (missingNames.length > 0) {
    const resolution = await resolveWorkspaceNames({ ctx: input.ctx, stores: input.stores, ids: missingNames })
    for (const entry of byId.values()) {
      if (readableWorkspaceName(entry.name, entry.id) !== undefined) continue
      const resolved = resolution.names.get(entry.id)
      if (resolved !== undefined) entry.name = resolved
    }
    for (const info of resolution.discovered) {
      if (byId.has(info.id)) continue
      const record = stored.get(info.id)
      byId.set(info.id, {
        id: info.id,
        name: info.name,
        path: info.path,
        allowed: record?.allowed ?? false,
        summary: record?.summary ?? '',
        policy: record?.capabilityPolicy.mode ?? 'inherit',
      })
    }
  }
  for (const entry of byId.values()) {
    if (readableWorkspaceName(entry.name, entry.id) === undefined) entry.name = entry.id
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export type WorkspaceReferenceResolution =
  | { status: 'resolved'; workspace: WorkspaceDirectoryEntry }
  | { status: 'ambiguous'; candidates: WorkspaceDirectoryEntry[] }
  | { status: 'not_found'; allowedHint: string }

const normalizeRef = (value: string): string => value.trim().toLowerCase().replace(/\s+/g, ' ')

/**
 * candidate.workspaceId 允许传 id / name / path（大小写、首尾空格归一；path 比较同时接受 basename）。
 * 解析不唯一 → ambiguous（调用方返回 needs_confirmation，不直接 no_workspace）。
 */
export function resolveWorkspaceReference(directory: WorkspaceDirectoryEntry[], reference: string): WorkspaceReferenceResolution {
  const raw = String(reference ?? '').trim()
  if (raw === '') return { status: 'not_found', allowedHint: '' }
  const normalized = normalizeRef(raw)
  const matches = directory.filter((entry) => {
    if (normalizeRef(entry.id) === normalized) return true
    if (normalizeRef(entry.name) === normalized) return true
    if (entry.path !== '') {
      if (normalizeRef(entry.path) === normalized) return true
      const base = entry.path.replace(/\/+$/, '').split('/').filter(Boolean).pop()
      if (base !== undefined && normalizeRef(base) === normalized) return true
    }
    return false
  })
  if (matches.length === 1) return { status: 'resolved', workspace: matches[0] as WorkspaceDirectoryEntry }
  if (matches.length > 1) return { status: 'ambiguous', candidates: matches }
  const allowed = directory.filter((entry) => entry.allowed).map((entry) => entry.id)
  return { status: 'not_found', allowedHint: allowed.length > 0 ? allowed.join(', ') : '（当前没有 allowed 工作区）' }
}
