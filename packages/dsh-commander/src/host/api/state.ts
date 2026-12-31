// GET /commander/state 快照构造（implementation-plan §8.3 + m0-contract-patch §1.6）。
import { SNAPSHOT_TASKS_MAX, resolveDependencyDefaultMode } from '../config.ts'
import type { CommanderMessage } from '../session/messages.ts'
import type { CommanderActivity } from '../session/commander-events.ts'
import type { BindingView, CommanderStatus } from '../session/binding.ts'
import type { StoreSet } from '../store/index.ts'
import type { CordisContext, SessionsQueryService } from '../dsh-types.ts'
import type { AwaitingAutoContinue, BoardReadMap, ConclusionTag, ReportOutcome, TaskDependencyFact, TaskRecord, WorkspacePermissionPreset, WorkspaceRecord } from '../schema.ts'
import { WORK_SESSIONS_MAX } from '../config.ts'
import { panelPresence } from './panel.ts'
import { capabilitySummary } from '../dispatch/capability.ts'
import type { FormerCommander, RotationView } from '../rotation/service.ts'
import { isReady, waitingFor, hasPendingDependents, gatingWaitingFor, edgeMode, edgeExplicit, edgeState, blockingDownstreamCount, dependentsOf, unlockableDownstreamCount, type TaskDependencyLookup } from '../tasks/dependencies.ts'
import { readSessionTitlesCached } from '../session/session-content.ts'
import type { TaskRoundRuntime } from '../query/task-runtime.ts'
import { resolveTaskSessionState, type TaskSessionState } from '../query/session-state.ts'
import { deriveStatusEnteredAt } from '../tasks/status-entered.ts'
import { activeRoundStartOf, roundTimingOf } from '../query/round-timing.ts'
import { readableWorkspaceName, resolveWorkspaceNames, workspaceNameOfTask } from '../workspace-names.ts'
import { listRegisteredWorkspaces } from '../workspace-registry.ts'
import { ACTIVE_TASK_STATUSES } from '../query/tasks.ts'
import type { WorkTimelineView } from '../work-timeline.ts'
import { showsWorkTimeline, workTimelineShouldRender } from '../work-timeline.ts'
import { buildTaskRoundsSummary, type TaskRoundSummaryView } from '../query/task-rounds.ts'
import type { TaskSessionContext } from '../query/session-context.ts'
import type { TaskSessionAgentView, TaskSessionMembers } from '../query/session-members.ts'
import type { TaskSessionModel } from '../query/session-model.ts'

export interface WorkspaceView {
  id: string
  name: string
  path: string
  allowed: boolean
  summary: string
  policy: 'inherit' | 'auto'
  /** '' = 不设置（沿用宿主默认）。这是工作区配置值，不是会话当前真实策略。 */
  permissionPreset: '' | WorkspacePermissionPreset
  lastSelection: null
}

export type PrimarySessionTitleState = 'ready' | 'pending' | 'missing'

/** 一条入边（本任务等谁）的只读视图：看板依赖条/浮层/抽屉共用。 */
export interface DependencyEdgeView {
  taskId: string
  title?: string
  status?: string
  mode: 'done' | 'report'
  /** 人是否显式设过档位（否则为缺省 done）。 */
  explicit: boolean
  state: 'done' | 'report-ready' | 'waiting-report' | 'waiting-accept' | 'cancelled' | 'missing'
  /** 上游仍挂「待报」。 */
  reportPending?: boolean
  /** 放宽为 report 后能立刻解锁的下游数（仅 done 档）。 */
  unlockableDownstream?: number
}

export interface TaskView {
  id: string
  title: string
  /** 2026-12-07：单值需求归属名（缺省=未设置）。 */
  requirement?: string
  status: string
  workspaceId: string
  /** 工作区可读展示名（Host 解析；无法解析时不带该字段，由 Client 兜底占位）。 */
  workspaceName?: string
  workspaceIds: string[]
  priority: string
  round: number
  /** 当前轮（= 最后一轮）开始：本轮 dispatch/continue timeline 时间（review 与 queued/running/blocked 投影；旧 Host 缺省）。 */
  roundStartedAt?: number
  /** 当前轮结束：进入待验收的时刻（仅 review 投影；运行态不投影；旧 Host 缺省）。 */
  roundEndedAt?: number
  pendingContinue: boolean
  primarySessionId?: string
  /** 主会话标题（只读派生；读不到/未加载/已删除时不带该字段）。 */
  primarySessionTitle?: string
  /** 标题派生状态：ready=有标题；pending=会话存在/未读到；missing=会话不存在/已删除。 */
  primarySessionTitleState?: PrimarySessionTitleState
  /** 任务创建时间；待派发列按此降序，其余列的同值兜底键。 */
  createdAt: number
  /** 进入当前状态的时间（列内排序主键；旧记录由启动回填写入，投影时仍有近似兜底）。 */
  statusEnteredAt: number
  sessionCount: number
  acceptanceCount: number
  evidenceInsufficientCount: number
  archivedAt?: number
  lastActivityAt: number
  /** 能力摘要（capabilitySummary 全量透传：计数 + enabled 名称 + enabledItems 快照；旧 Host 无 enabled/enabledItems）。 */
  capability?: ReturnType<typeof capabilitySummary>
  updatedAt: number
  /** task-state-machine-final §6：依赖与派生 ready（Host 只读派生）。 */
  dependsOn: string[]
  /** 物理未满足（画图/兼容；不等于派发门控）。 */
  waitingFor: string[]
  /** 真正拦着派发的依赖 id（按档位）。 */
  gatingWaitingFor: string[]
  /** 逐边放行档位（缺省键=done）。 */
  unlock?: Record<string, 'done' | 'report'>
  /** 入边只读视图（看板第 4 行/chip 浮层）。 */
  dependencyEdges: DependencyEdgeView[]
  /** 未终结下游里被本卡挡住的边数（标题「阻塞 N」）。 */
  blockingDownstream: number
  ready: boolean
  /** 是否仍有未终结的后继任务（决定验收时是否提示人填写交接说明）。 */
  hasPendingDependents: boolean
  /** 最近一次验收来源；旧记录可能是历史数据里的 commander（展示用，不再产生新值）。 */
  acceptedBy?: 'user' | 'commander'
  /** 全局单确认卡：该任务是否有未决确认。 */
  pendingDispatch: boolean
  /** 回合结束自动进 review、报告未整理时的「待报」标记（review 子态）。 */
  reportPending?: { since: number; sessionId?: string }
  /** 回合异常结束、等待 auto-continue 同轮续跑的「恢复中」子态（running 子态；旧 Host 缺省）。 */
  awaitingAutoContinue?: AwaitingAutoContinue
  /** 当前轮报告的结论关键词（≤5 个；由 commander_task_report 落库，旧记录/旧 Host 缺省 → 不显示关键词）。 */
  conclusionTags?: ConclusionTag[]
  /** 最近一次报告的 outcome；旧 Host 缺省。客户端据它显示「部分交付」角标（与证据计数一起派生 verdict）。 */
  reportOutcome?: ReportOutcome
  /** 当前轮运行统计（running 任务才有；加法字段）。 */
  runtime?: TaskRoundRuntime
  /**
   * 当前主会话的上下文占用（任意状态，有 primarySessionId 时；加法字段，旧 Host 缺省）。
   * 与 runtime.contextPct 同口径；供待派发/受阻/待验收/已验收等非运行中卡显示会话上下文占比。
   */
  sessionContext?: TaskSessionContext
  /**
   * 主会话的协作成员计数（任意状态、有 primarySessionId 时；加法字段，旧 Host 缺省）。
   * subagents = 根的可达 subagent 后代（排除根）；teammates = Team 开启时的 continuable teammate。
   */
  sessionMembers?: TaskSessionMembers
  /**
   * 主会话逐成员投影（名称/工作态/任务/teammate；加法字段，旧 Host 缺省）。
   * 顺序 = listDescendants 目录顺序；与 sessionMembers 同源同去重。
   */
  sessionAgents?: TaskSessionAgentView[]
  /**
   * 主会话当前模型选择（provider / model / reasoningEffort；加法字段，旧 Host 缺省 → 不显示 chip）。
   * 来自 DSH `modelSelection` 投影的 next（= pending ?? lastUsed）。
   */
  sessionModel?: TaskSessionModel
  /** 主会话是否仍挂在宿主 sessions 服务（running/queued/blocked；旧 Host 缺省）。 */
  sessionLive?: boolean
  /** 主会话当前是否仍在执行回合（running/queued/blocked；旧 Host 缺省）。 */
  sessionRunning?: boolean
  /** 工作会话 Timeline 的只读摘要（仅 running/blocked 且 DSH timeline 插件启用且有树时才有）。 */
  workTimeline?: WorkTimelineView
  /**
   * 待验收卡每轮摘要（仅 status='review'；加法字段，旧 Host 缺省）。
   * 切换只读这一份：历史轮关键词/session/时间/verdict/回报锚点；不改任务当前态。
   */
  rounds?: TaskRoundSummaryView[]
}

export interface CommanderSnapshot {
  rev: number
  serverTime: number
  binding: BindingView['binding']
  commanderStatus: CommanderStatus
  panel: 'present' | 'absent'
  /** v4 设置页：`dsh-capability-settings` 是否可解析（唯一入口 panelPresence）。 */
  capabilityPanel: 'present' | 'absent'
  counts: Record<string, number>
  tasks: TaskView[]
  archiveSummary: { archivedCount: number; cancelledCount: number }
  workSessions: Array<{ sessionId: string; taskId: string; title?: string }>
  workspaces: WorkspaceView[]
  pendingDispatch: unknown
  metrics: { injections: number; deduped: number; pendingSkipped: number; injectFailures: number; projectionUnavailable: number }
  commanderBusy: boolean
  /** 当前回合可展示动作（加法字段；工具 description 或 assistant 文本）。 */
  commanderActivity: CommanderActivity | null
  messages: CommanderMessage[]
  /** M4 加法字段：原生壳进程状态。 */
  nativeShell?: 'disabled' | 'starting' | 'running' | 'failed' | 'stopped'
  /** R1 加法字段：轮换状态（只读；关闭时仍返回）。 */
  rotation?: RotationView
  /** R1 加法字段：退役指挥官（≤10，retiredAt 倒序）。 */
  formerCommanders?: FormerCommander[]
  /** 新建依赖的默认放行档位（设置页配置；缺省 done）。 */
  dependencyDefaultMode?: 'done' | 'report'
  /** 看板待验收已读表（Host 单源；桌面壳与 DSH 内看板共享）。 */
  boardRead?: BoardReadMap
}

export interface SnapshotDeps {
  ctx: CordisContext
  stores: StoreSet
  binding: BindingView
  messages: CommanderMessage[]
  commanderBusy: boolean
  commanderActivity?: CommanderActivity | null
  rev: number
  now?: () => number
  pendingDispatch?: unknown
  /** M3：注入/去重/跳过/失败/投影不可用计数（来自 injector，内存）。 */
  metrics?: { injections: number; deduped: number; pendingSkipped: number; injectFailures: number; projectionUnavailable: number }
  /** R1：轮换视图与退役指挥官。 */
  rotation?: RotationView
  formerCommanders?: FormerCommander[]
  /** 只有看板首次打开（surface=board）才允许快照冷读标题；启动/SSE 快照只读缓存。 */
  allowTitleColdRead?: boolean
  /** 冷读/后台补读完成后通知上层广播新快照；避免 pending 永远等下一次手动打开。 */
  onTitlesWarmed?: () => void
  /** 通知快照自身不再安排补读（防止广播回调递归调度）。 */
  suppressTitleWarm?: boolean
  /** 当前轮运行统计（可选；缺省时 TaskView 不带 runtime 字段，旧宿主兼容）。 */
  runtime?: {
    ensure(task: TaskRecord): Promise<TaskRoundRuntime | undefined>
    get(taskId: string): TaskRoundRuntime | undefined
  }
  /** 主会话上下文占用（可选；所有绑定主会话的活跃任务都读，缺省不输出该字段）。 */
  sessionContext?: {
    refresh(sessionIds: readonly string[]): Promise<Map<string, TaskSessionContext>>
    get(sessionId: string): TaskSessionContext | undefined
  }
  /** 主会话模型选择（可选；缺省不输出该字段，旧宿主兼容）。 */
  sessionModel?: {
    refresh(sessionIds: readonly string[]): Promise<Map<string, TaskSessionModel>>
    get(sessionId: string): TaskSessionModel | undefined
  }
  /** 主会话协作成员计数（可选；缺省不输出该字段，旧宿主兼容）。 */
  sessionMembers?: {
    refresh(sessionIds: readonly string[]): Promise<Map<string, TaskSessionMembers>>
    get(sessionId: string): TaskSessionMembers | undefined
    getAgents?(sessionId: string): TaskSessionAgentView[] | undefined
  }
  /** 可选：读工作会话 timeline 投影给 running/blocked 卡（缺省不输出该字段）。 */
  workTimeline?: (task: TaskRecord) => Promise<WorkTimelineView | undefined>
}

export const TASK_STATUS_KEYS = ['draft', 'proposed', 'queued', 'running', 'blocked', 'review', 'done', 'cancelled', 'archived'] as const

/**
 * 快照 workspaces = 注册表全部工作区 × 已存配置（未存 → 默认：allowed=false/summary=''/policy=inherit），按 name 升序。
 * 注册表可用时以注册表为准：已删除工作区即使 commander 存储里还有旧配置记录也不再展示；
 * 仅当注册表服务不可用/list() 失败时才回退到存储记录（兼容旧宿主）。
 */
export async function buildWorkspaceViews(ctx: CordisContext, stores: StoreSet): Promise<WorkspaceView[]> {
  const stored = new Map(stores.workspaces.list().map((record: WorkspaceRecord) => [record.id, record]))
  const registered = await listRegisteredWorkspaces(ctx)
  const rows: WorkspaceView[] = []
  const seen = new Set<string>()
  for (const item of registered ?? []) {
    seen.add(item.id)
    const record = stored.get(item.id)
    rows.push({
      id: item.id,
      name: item.name !== '' ? item.name : item.title,
      path: item.path,
      allowed: record?.allowed ?? false,
      summary: record?.summary ?? '',
      policy: record?.capabilityPolicy.mode ?? 'inherit',
      permissionPreset: record?.permissionPreset ?? '',
      lastSelection: null,
    })
  }
  if (registered === undefined) {
    for (const record of stored.values()) {
      if (seen.has(record.id)) continue
      rows.push({
        id: record.id,
        name: record.name.trim(),
        path: record.path,
        allowed: record.allowed,
        summary: record.summary,
        policy: record.capabilityPolicy.mode,
        permissionPreset: record.permissionPreset ?? '',
        lastSelection: null,
      })
    }
  }
  // 缓存里只有 id 没有可读名称（或缺失）时，按 workspaceId 回源查一次并写回。
  const missingIds = rows.filter((row) => readableWorkspaceName(row.name, row.id) === undefined).map((row) => row.id)
  if (missingIds.length > 0) {
    const resolution = await resolveWorkspaceNames({ ctx, stores, ids: missingIds })
    for (const row of rows) {
      if (readableWorkspaceName(row.name, row.id) !== undefined) continue
      const resolved = resolution.names.get(row.id)
      if (resolved !== undefined) row.name = resolved
    }
    for (const info of resolution.discovered) {
      if (rows.some((row) => row.id === info.id)) continue
      const record = stored.get(info.id)
      rows.push({
        id: info.id,
        name: info.name,
        path: info.path,
        allowed: record?.allowed ?? false,
        summary: record?.summary ?? '',
        policy: record?.capabilityPolicy.mode ?? 'inherit',
        permissionPreset: record?.permissionPreset ?? '',
        lastSelection: null,
      })
    }
  }
  for (const row of rows) {
    if (readableWorkspaceName(row.name, row.id) === undefined) row.name = row.id
  }
  rows.sort((a, b) => a.name.localeCompare(b.name))
  return rows
}

/** 任务记录 → 看板行（snapshot 与 SSE `task.updated` 共用，保证两端字段一致）。 */
export function buildTaskView(task: TaskRecord, dependencies?: { lookup?: TaskDependencyLookup; pendingDispatchTaskId?: string; tasks?: readonly TaskDependencyFact[]; sessionTitles?: ReadonlyMap<string, string>; sessionTitleStates?: ReadonlyMap<string, PrimarySessionTitleState>; workspaceNames?: ReadonlyMap<string, string>; runtime?: TaskRoundRuntime; sessionContext?: TaskSessionContext; sessionModel?: TaskSessionModel; sessionMembers?: TaskSessionMembers; sessionAgents?: TaskSessionAgentView[]; sessionState?: TaskSessionState; workTimeline?: WorkTimelineView; rounds?: TaskRoundSummaryView[] }): TaskView {
  const lookup = dependencies?.lookup ?? (() => undefined)
  const waiting = waitingFor(task, lookup)
  const gatedWaiting = gatingWaitingFor(task, lookup)
  const dependencyEdges = (task.dependsOn ?? []).map((id) => {
    const dependency = lookup(id)
    const mode = edgeMode(task, id)
    return {
      taskId: id,
      ...(dependency?.title !== undefined ? { title: dependency.title } : {}),
      ...(dependency?.status !== undefined ? { status: dependency.status } : {}),
      mode,
      explicit: edgeExplicit(task, id),
      state: edgeState(dependency, mode),
      ...(dependency?.reportPending !== undefined ? { reportPending: true } : {}),
      ...(mode === 'done' ? { unlockableDownstream: unlockableDownstreamCount(dependencies?.tasks ?? [], id, lookup) } : {}),
    }
  })
  const blockingDownstream = blockingDownstreamCount(dependentsOf(dependencies?.tasks ?? [], task.id), task, lookup)
  const workspaceName = workspaceNameOfTask(task, dependencies?.workspaceNames)
  const primarySessionTitle = task.primarySessionId === undefined
    ? undefined
    : dependencies?.sessionTitles?.get(task.primarySessionId)?.trim()
  const primarySessionTitleState = task.primarySessionId === undefined
    ? undefined
    : primarySessionTitle !== undefined && primarySessionTitle !== ''
      ? 'ready' as const
      : dependencies?.sessionTitleStates?.get(task.primarySessionId) ?? (dependencies?.sessionTitleStates === undefined ? undefined : 'pending' as const)
  const roundTiming = roundTimingOf(task)
  const activeRoundStart = roundTiming === undefined ? activeRoundStartOf(task) : undefined
  return {
    id: task.id,
    title: task.title,
    ...(task.requirement !== undefined ? { requirement: task.requirement } : {}),
    status: task.status,
    workspaceId: task.workspaceId,
    ...(workspaceName !== undefined ? { workspaceName } : {}),
    workspaceIds: task.workspaceIds ?? (task.workspaceId !== '' ? [task.workspaceId] : []),
    priority: task.priority,
    round: task.round ?? 1,
    ...(roundTiming !== undefined
      ? { roundStartedAt: roundTiming.startedAt, roundEndedAt: roundTiming.endedAt }
      : activeRoundStart !== undefined
        ? { roundStartedAt: activeRoundStart }
        : {}),
    pendingContinue: task.pendingInstruction !== undefined,
    ...(task.primarySessionId !== undefined ? { primarySessionId: task.primarySessionId } : {}),
    ...(primarySessionTitle !== undefined && primarySessionTitle !== '' ? { primarySessionTitle } : {}),
    ...(primarySessionTitleState !== undefined ? { primarySessionTitleState } : {}),
    createdAt: task.createdAt,
    statusEnteredAt: deriveStatusEnteredAt(task),
    sessionCount: task.assignments.length,
    acceptanceCount: task.acceptance.length,
    evidenceInsufficientCount: task.acceptance.filter((item) => item.state === 'insufficient').length,
    ...(task.archivedAt !== undefined ? { archivedAt: task.archivedAt } : {}),
    lastActivityAt: task.lastActivityAt,
    capability: capabilitySummary(task),
    updatedAt: task.updatedAt,
    dependsOn: task.dependsOn ?? [],
    waitingFor: waiting,
    gatingWaitingFor: gatedWaiting,
    ...(task.unlock !== undefined ? { unlock: task.unlock } : {}),
    dependencyEdges,
    blockingDownstream,
    ready: isReady(task, lookup),
    hasPendingDependents: hasPendingDependents(dependencies?.tasks ?? [], task.id),
    ...(task.acceptedBy !== undefined ? { acceptedBy: task.acceptedBy } : {}),
    pendingDispatch: dependencies?.pendingDispatchTaskId === task.id,
    ...(task.reportPending !== undefined ? { reportPending: task.reportPending } : {}),
    ...(task.awaitingAutoContinue !== undefined ? { awaitingAutoContinue: task.awaitingAutoContinue } : {}),
    ...(task.reportSummary?.conclusionTags !== undefined && task.reportSummary.conclusionTags.length > 0
      ? { conclusionTags: task.reportSummary.conclusionTags }
      : {}),
    ...(task.reportOutcome !== undefined ? { reportOutcome: task.reportOutcome } : {}),
    ...(dependencies?.runtime !== undefined ? { runtime: dependencies.runtime } : {}),
    ...(dependencies?.sessionContext !== undefined ? { sessionContext: dependencies.sessionContext } : {}),
    ...(dependencies?.sessionModel !== undefined ? { sessionModel: dependencies.sessionModel } : {}),
    ...(dependencies?.sessionMembers !== undefined ? { sessionMembers: dependencies.sessionMembers } : {}),
    ...(dependencies?.sessionAgents !== undefined ? { sessionAgents: dependencies.sessionAgents } : {}),
    ...(dependencies?.sessionState !== undefined
      ? { sessionLive: dependencies.sessionState.live, sessionRunning: dependencies.sessionState.running }
      : {}),
    ...(dependencies?.workTimeline !== undefined
      && showsWorkTimeline(task.status)
      && workTimelineShouldRender(dependencies.workTimeline)
      ? { workTimeline: dependencies.workTimeline }
      : {}),
    ...(dependencies?.rounds !== undefined && dependencies.rounds.length > 0 ? { rounds: dependencies.rounds } : {}),
  }
}

/** 任务状态计数（快照与 SSE `tasks.changed` 共用；含 archived，口径一致）。 */
export function countTaskStatuses(tasks: readonly Pick<TaskRecord, 'status'>[]): Record<string, number> {
  const counts: Record<string, number> = Object.fromEntries(TASK_STATUS_KEYS.map((key) => [key, 0]))
  for (const task of tasks) counts[task.status] = (counts[task.status] ?? 0) + 1
  return counts
}

/**
 * 快照标题解析：主会话标题有界冷读，工作会话标题只读缓存。
 *
 * 0.2.19 的「共享会话标题」让快照期批量读 ≤400 个标题；冷缓存时
 * `readSessionTitlesCached` 会为每个未命中读整包会话日志，首次快照可阻塞
 * Host 30s+（0.2.21 live: titleReads=1774）。这里把启动期成本限死在
 * `SNAPSHOT_PRIMARY_TITLE_COLD_LIMIT` 个主会话：任务卡标题/悬停优先，
 * 其余工作会话只用预热/已有缓存，缺失时 Client 已有「未命名会话」兜底。
 */
const SNAPSHOT_TITLE_COLD_LIMIT = 24
/** 启动期只允许一个后台标题补齐任务，避免多次快照叠加。 */
let titleWarmInFlight: Promise<void> | undefined

const sleepMs = (ms: number): Promise<void> => new Promise((resolve) => {
  const timer = setTimeout(resolve, ms)
  timer.unref?.()
})

/**
 * 首屏之后分批补读被 coldLimit 跳过的标题：60s 后开始、8 个/批、批间 200ms，且只允许一个任务。
 * 不 await、不阻塞快照；缓存写入后，后续快照/预热直接命中。
 */
export function scheduleSkippedTitleWarm(ctx: CordisContext, ids: readonly string[], onWarmed?: () => void, delayMs = 60_000): void {
  if (ids.length === 0 || titleWarmInFlight !== undefined) return
  titleWarmInFlight = (async () => {
    await sleepMs(delayMs)
    for (let index = 0; index < ids.length; index += 8) {
      try {
        await readSessionTitlesCached(ctx, ids.slice(index, index + 8))
      } catch {
        // 单个批次失败不影响后续；标题缺失由 Client 兜底。
      }
      if (index + 8 < ids.length) await sleepMs(200)
    }
  })().catch(() => {}).finally(() => {
    titleWarmInFlight = undefined
    try { onWarmed?.() } catch { /* 广播失败不影响缓存 */ }
  })
}

interface ResolvedSessionTitles {
  titles: Map<string, string>
  states: Map<string, PrimarySessionTitleState>
  retryIds: string[]
}

/** listSessions 只用来区分「会话不存在」与「存在但标题没读到」；拿不到列表时按 pending 处理。 */
async function existingSessionIds(ctx: CordisContext, ids: readonly string[]): Promise<Set<string>> {
  const wanted = new Set(ids)
  const existing = new Set<string>()
  const query = ctx.get('sessionQuery') as SessionsQueryService | undefined
  if (query?.listSessions === undefined) return new Set(ids)
  try {
    const rows = await query.listSessions()
    for (const item of Array.isArray(rows) ? rows : []) {
      if (typeof item !== 'object' || item === null) continue
      const record = item as { header?: { id?: unknown }; id?: unknown; sessionId?: unknown }
      const id = typeof record.header?.id === 'string'
        ? record.header.id
        : typeof record.id === 'string'
          ? record.id
          : typeof record.sessionId === 'string' ? record.sessionId : undefined
      if (id !== undefined && wanted.has(id)) existing.add(id)
    }
  } catch {
    return new Set(ids)
  }
  return existing
}

async function resolveSessionTitles(
  ctx: CordisContext,
  primaryIds: readonly string[],
  workIds: readonly string[],
  allowColdRead: boolean,
  onTitlesWarmed?: () => void,
  suppressTitleWarm = false,
): Promise<ResolvedSessionTitles> {
  const titles = new Map<string, string>()
  const seen = new Set<string>()
  const skipped = new Set<string>()
  const add = (found: Map<string, { title: string; updatedAt: number }>): void => {
    for (const [id, value] of found) {
      seen.add(id)
      if (titles.has(id)) continue
      const title = value.title.trim()
      if (title !== '') titles.set(id, title)
    }
  }
  const unique = [...new Set([...primaryIds, ...workIds].filter((id) => id !== ''))]
  const states = new Map<string, PrimarySessionTitleState>()
  if (unique.length === 0) return { titles, states, retryIds: [] }
  try {
    // 启动/SSE 快照：只读缓存，绝不冷读整包日志（这是 30–45s 卡顿的来源）。
    // 只有看板首次打开（surface=board）才允许冷读最多 24 个标题；其余后台补齐。
    add(await readSessionTitlesCached(ctx, unique, allowColdRead
      ? {
          coldLimit: SNAPSHOT_TITLE_COLD_LIMIT,
          onColdSkipped: (ids) => { for (const id of ids) skipped.add(id) },
        }
      : { cacheOnly: true }))
  } catch {
    /* 标题只影响提示文案，读失败不阻塞快照 */
  }
  const unresolved = unique.filter((id) => !titles.has(id))
  // cacheOnly 快照无法证明会话不存在，统一 pending；看板冷读后才做一次存在性判断。
  const attemptedMissing = unresolved.filter((id) => !skipped.has(id))
  const existing = allowColdRead && attemptedMissing.length > 0 ? await existingSessionIds(ctx, attemptedMissing) : new Set<string>()
  const retryIds: string[] = []
  for (const id of unique) {
    if (titles.has(id)) {
      states.set(id, 'ready')
      continue
    }
    if (!allowColdRead || skipped.has(id) || seen.has(id) || existing.has(id)) {
      states.set(id, 'pending')
      retryIds.push(id)
    } else {
      states.set(id, 'missing')
    }
  }
  if (!suppressTitleWarm && allowColdRead && retryIds.length > 0) {
    scheduleSkippedTitleWarm(ctx, retryIds, onTitlesWarmed)
  }
  return { titles, states, retryIds }
}

export async function buildSnapshot(deps: SnapshotDeps): Promise<CommanderSnapshot> {
  const now = deps.now ?? (() => Date.now())
  const allTasks = deps.stores.tasks.list()
  // 契约 §2.3 / 看板口径：tasks 只下发活跃 7 状态（不含 cancelled/archived；≤200，updatedAt 倒序）。
  // 回收站（cancelled/archived）走 GET /commander/archive；counts/archiveSummary 仍按全量统计。
  const activeStatuses = new Set(ACTIVE_TASK_STATUSES)
  const tasks = allTasks
    .filter((task) => activeStatuses.has(task.status))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, SNAPSHOT_TASKS_MAX)
  // 当前轮运行统计：只对 running 任务读一次会话事件水合；失败不影响快照（runtime 缺省）。
  if (deps.runtime !== undefined) {
    await Promise.allSettled(
      tasks.filter((task) => task.status === 'running' && (task.primarySessionId ?? '') !== '')
        .map((task) => deps.runtime?.ensure(task)),
    )
  }
  // 主会话上下文占用：所有带主会话的活跃任务（待派发/运行中/受阻/待验收/已验收）都读一次
  // contextPressure 投影；失败/无投影不影响快照（sessionContext 缺省）。
  let sessionContexts: Map<string, TaskSessionContext> | undefined
  if (deps.sessionContext !== undefined) {
    try {
      sessionContexts = await deps.sessionContext.refresh(tasks.map((task) => task.primarySessionId ?? '').filter((id) => id !== ''))
    } catch {
      sessionContexts = undefined
    }
  }
  // 主会话当前模型选择（modelSelection 投影）：所有带主会话的活跃任务都读；
  // 失败/无投影不影响快照（sessionModel 缺省 → Client 不显示 chip）。
  let sessionModels: Map<string, TaskSessionModel> | undefined
  if (deps.sessionModel !== undefined) {
    try {
      sessionModels = await deps.sessionModel.refresh(tasks.map((task) => task.primarySessionId ?? '').filter((id) => id !== ''))
    } catch {
      sessionModels = undefined
    }
  }
  // 主会话协作成员计数（subagent / teammate）：与 sessionContext 同批主会话，只读 catalog 投影；
  // 失败/无服务不影响快照（sessionMembers 缺省 → Client 不显示）。
  let sessionMembers: Map<string, TaskSessionMembers> | undefined
  // 逐成员投影（sessionAgents）：与 sessionMembers 同一次 refresh 后同步读缓存；无值不输出该字段。
  let sessionAgents: Map<string, TaskSessionAgentView[]> | undefined
  if (deps.sessionMembers !== undefined) {
    try {
      sessionMembers = await deps.sessionMembers.refresh(tasks.map((task) => task.primarySessionId ?? '').filter((id) => id !== ''))
      if (deps.sessionMembers.getAgents !== undefined) {
        const agentsBySession = new Map<string, TaskSessionAgentView[]>()
        for (const task of tasks) {
          const sessionId = task.primarySessionId ?? ''
          if (sessionId === '' || agentsBySession.has(sessionId)) continue
          const agents = deps.sessionMembers.getAgents(sessionId)
          if (agents !== undefined) agentsBySession.set(sessionId, agents)
        }
        sessionAgents = agentsBySession
      }
    } catch {
      sessionMembers = undefined
      sessionAgents = undefined
    }
  }
  // 会话运行态：暂停按钮按 session 实际状态显示（blocked keepSession / 默认已停、queued 等）。
  const sessionStates = new Map<string, TaskSessionState>()
  await Promise.allSettled(tasks.map(async (task) => {
    if (!(task.status === 'running' || task.status === 'queued' || task.status === 'blocked')) return
    if ((task.primarySessionId ?? '') === '') return
    const runtime = task.status === 'running' ? deps.runtime?.get(task.id) : undefined
    const state = await resolveTaskSessionState({
      ctx: deps.ctx,
      stores: deps.stores,
      task,
      ...(runtime !== undefined ? { runtime } : {}),
    })
    if (state !== undefined) sessionStates.set(task.id, state)
  }))
  // 工作会话 Timeline：只在 running/blocked 且绑定了当前轮主会话的任务上读，不修改任务记录。
  const workTimelines = new Map<string, WorkTimelineView>()
  if (deps.workTimeline !== undefined) {
    await Promise.allSettled(tasks.map(async (task) => {
      if (!(task.status === 'running' || task.status === 'blocked')) return
      if ((task.primarySessionId ?? '') === '') return
      const view = await deps.workTimeline?.(task)
      if (view !== undefined) workTimelines.set(task.id, view)
    }))
  }
  const counts = countTaskStatuses(allTasks)
  const lookup = (id: string): TaskRecord | undefined => allTasks.find((task) => task.id === id)
  const pendingDispatchTaskId = (deps.pendingDispatch as { taskId?: unknown } | null | undefined)?.taskId
  const pendingTaskId = typeof pendingDispatchTaskId === 'string' ? pendingDispatchTaskId : undefined
  const archiveSummary = {
    archivedCount: allTasks.filter((task) => task.status === 'archived').length,
    cancelledCount: allTasks.filter((task) => task.status === 'cancelled').length,
  }
  const workLinks = deps.stores.sessions
    .list()
    .filter((link) => link.role === 'work' && link.taskId !== '')
    .slice(0, WORK_SESSIONS_MAX)
  // 待验收卡每轮摘要：只对活跃的 review 任务按 task_id 查派发（不再全表扫 1000+ 条 dispatch）；
  // 每轮 session 以 dispatch.finalTarget.sessionId 为准（sessions 表同一会话多轮只留最新 round）。
  const reviewDispatches = new Map<string, import('../schema.ts').DispatchRecord[]>()
  const reviewDispatchSessionIds = new Set<string>()
  for (const task of tasks) {
    if (task.status !== 'review') continue
    const list = deps.stores.dispatches.listByTask(task.id)
    if (list.length === 0) continue
    reviewDispatches.set(task.id, list)
    for (const dispatch of list) {
      const sessionId = dispatch.finalTarget?.sessionId
      if (sessionId !== undefined && sessionId !== '') reviewDispatchSessionIds.add(sessionId)
    }
  }
  // 看板悬停提示要「人读得懂」的会话标题：快照期一次批量解析（命中预热/内容缓存则不读日志），
  // Client 悬停只查快照字段，不按 hover 发请求。读不到时字段缺省，Client 兜底「未命名会话」。
  const resolvedTitles = await resolveSessionTitles(
    deps.ctx,
    tasks.map((task) => task.primarySessionId ?? ''),
    [...workLinks.map((link) => link.sessionId), ...reviewDispatchSessionIds],
    deps.allowTitleColdRead === true,
    deps.onTitlesWarmed,
    deps.suppressTitleWarm === true,
  )
  const sessionTitles = resolvedTitles.titles
  // v4：一次解析同时服务旧 `panel` 字段与新 `capabilityPanel`，避免两次 ctx.get。
  const capabilityPanel = panelPresence(deps.ctx)
  const dependencyDefaultMode = resolveDependencyDefaultMode(deps.stores.config.get().board)
  const boardRead = deps.stores.config.get().boardRead ?? {}
  const workspaces = await buildWorkspaceViews(deps.ctx, deps.stores)
  const taskWorkspaceIds = allTasks.flatMap((task) => [task.workspaceId, ...(task.workspaceIds ?? [])])
  const workspaceResolution = await resolveWorkspaceNames({ ctx: deps.ctx, stores: deps.stores, ids: taskWorkspaceIds })
  const workspaceViewIds = new Set(workspaces.map((workspace) => workspace.id))
  for (const info of workspaceResolution.discovered) {
    if (workspaceViewIds.has(info.id)) continue
    workspaceViewIds.add(info.id)
    const record = deps.stores.workspaces.get(info.id)
    workspaces.push({
      id: info.id,
      name: info.name,
      path: info.path,
      allowed: record?.allowed ?? false,
      summary: record?.summary ?? '',
      policy: record?.capabilityPolicy.mode ?? 'inherit',
      permissionPreset: record?.permissionPreset ?? '',
      lastSelection: null,
    })
  }
  workspaces.sort((a, b) => a.name.localeCompare(b.name))
  return {
    rev: deps.rev,
    serverTime: now(),
    binding: deps.binding.binding,
    commanderStatus: deps.binding.status,
    panel: capabilityPanel,
    capabilityPanel,
    counts,
    tasks: tasks.map((task) => buildTaskView(task, {
      lookup,
      tasks: allTasks,
      sessionTitles,
      sessionTitleStates: resolvedTitles.states,
      workspaceNames: workspaceResolution.names,
      ...(pendingTaskId !== undefined ? { pendingDispatchTaskId: pendingTaskId } : {}),
      ...(task.status === 'running' && deps.runtime?.get(task.id) !== undefined && deps.runtime.get(task.id)?.round === (task.round ?? 1) ? { runtime: deps.runtime.get(task.id) as TaskRoundRuntime } : {}),
      ...(sessionContexts !== undefined && task.primarySessionId !== undefined && sessionContexts.get(task.primarySessionId) !== undefined
        ? { sessionContext: sessionContexts.get(task.primarySessionId) as TaskSessionContext }
        : {}),
      ...(sessionModels !== undefined && task.primarySessionId !== undefined && sessionModels.get(task.primarySessionId) !== undefined
        ? { sessionModel: sessionModels.get(task.primarySessionId) as TaskSessionModel }
        : {}),
      ...(sessionMembers !== undefined && task.primarySessionId !== undefined && sessionMembers.get(task.primarySessionId) !== undefined
        ? { sessionMembers: sessionMembers.get(task.primarySessionId) as TaskSessionMembers }
        : {}),
      ...(sessionAgents !== undefined && task.primarySessionId !== undefined && sessionAgents.get(task.primarySessionId) !== undefined
        ? { sessionAgents: sessionAgents.get(task.primarySessionId) as TaskSessionAgentView[] }
        : {}),
      ...(sessionStates.get(task.id) !== undefined ? { sessionState: sessionStates.get(task.id) as TaskSessionState } : {}),
      ...(workTimelines.get(task.id) !== undefined ? { workTimeline: workTimelines.get(task.id) as WorkTimelineView } : {}),
      ...(task.status === 'review'
        ? { rounds: buildTaskRoundsSummary(task, reviewDispatches.get(task.id) ?? [], sessionTitles) ?? [] }
        : {}),
    })),
    archiveSummary,
    workSessions: workLinks.map((link) => {
      const title = sessionTitles.get(link.sessionId)
      return { sessionId: link.sessionId, taskId: link.taskId, ...(title !== undefined ? { title } : {}) }
    }),
    workspaces,
    pendingDispatch: deps.pendingDispatch ?? null,
    metrics: deps.metrics ?? { injections: 0, deduped: 0, pendingSkipped: 0, injectFailures: 0, projectionUnavailable: 0 },
    commanderBusy: deps.commanderBusy,
    commanderActivity: deps.commanderActivity ?? null,
    messages: deps.messages,
    ...(deps.rotation !== undefined ? { rotation: deps.rotation } : {}),
    ...(deps.formerCommanders !== undefined ? { formerCommanders: deps.formerCommanders } : {}),
    dependencyDefaultMode,
    boardRead,
  }
}
