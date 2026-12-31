/**
 * Local client-side type declarations for the DSH Commander Client bundle.
 *
 * The bundle is zero-runtime-dependency: it never imports an `@deepseek-ai/*`
 * package as a value (the browser module table supplies only `react` /
 * `react-dom` / `react/jsx-runtime`). The handful of Cordis/slot/locale shapes
 * the Client half touches are therefore declared here, following the installed
 * DSH contracts (`@deepseek-ai/dsh-client-ui-layout` shell.overlay,
 * `@deepseek-ai/dsh-client-ui-settings` settings.section).
 */
import type { ReactNode } from 'react'

// ---------------------------------------------------------------------------
// Minimal Cordis client context (the subset this bundle uses)
// ---------------------------------------------------------------------------

/** Observable face the slot renderer accepts as an injected hook source. */
export interface HostObservable<T> {
  getSnapshot(): T
  subscribe(listener: () => void): () => void
}

/** Disposer returned by every registration. */
export type Disposer = () => void

/** Options accepted by `ctx.slots.register` for the slots this bundle uses. */
export interface SlotRegistrationOptions {
  /** Slot name, e.g. `shell.overlay` or `settings.section`. */
  name: string
  /** Stable entry id inside the slot. */
  id?: string
  /** Key for `keyed` slots (unused here). */
  key?: string
  /** Ordering inside a list slot. */
  order?: number
  /** Chain election order; lower priority is considered first. */
  priority?: number
  /** Registrant-localized navigation label (`settings.section`). */
  label?: () => string
  /** Locale namespace handed to the component as `t`. */
  locale?: string
  /** Chain-slot routing selector; non-null elects this entry. */
  select?: (owner: Record<string, unknown>) => unknown
  /** Injected face merged into the component props. */
  inject?: () => Record<string, unknown>
  /** Child slot declarations owned by this entry. */
  children?: Record<string, {
    kind: 'single' | 'list' | 'keyed' | 'chain'
    scope: 'root' | 'session' | 'session-maybe'
    inline?: boolean
  }>
}

/** Component rendered into a slot. Props are the owner share plus the inject face. */
export type SlotComponent = (props: Record<string, unknown>) => ReactNode

/** Slot service surface used by the Client bundle. */
export interface SlotsService {
  /**
   * Declare a dependency on a slot and register entries while it exists.
   * The callback's registrations are disposed when the slot collapses.
   */
  inject(name: string, register: () => Disposer | readonly Disposer[] | void): Disposer
  /** Register one component into a slot. */
  register(options: SlotRegistrationOptions, component: SlotComponent): Disposer
}

/** Locale service surface used by the Client bundle. */
export interface ClientLocaleService {
  register(namespace: string, dictionaries: Record<string, Record<string, string>>): Disposer
  bind(namespace: string): (key: string, vars?: Record<string, string | number>) => string
}

/** Layout service surface: switches the main panel (`conversation` is reserved). */
export interface LayoutService {
  selectPanel(panelId: string | null): void
}

/** Workspace navigation surface: opens an existing session in the main panel. */
export interface UiWorkspaceService {
  openSession(sessionId: string): void
}

/**
 * Minimal owned Session reference used by the preview. The real object is
 * `SessionReference` from `@deepseek-ai/dsh-api-session-controller/client`;
 * only the members the preview and the slot `SessionProvider` need are declared
 * here because the bundle cannot import that package as a value.
 */
export interface SessionReferenceLike {
  readonly sessionId: string
  readonly binding: unknown
  /** 首次历史打开完成（含首个快照）后 resolve；失败时 reject。DSH 实际对象必有。 */
  readonly ready?: Promise<unknown>
  release(): void
}

/** Session Controller retain face (soft dependency, resolved on first preview). */
export interface SessionsServiceLike {
  /**
   * Own one exact Client generation for the preview and start its history open.
   * `source` is a free-form consumer id in the installed Controller; the
   * preview uses a dedicated id so it never counts as the main view.
   */
  retain(
    target: string,
    options: { source: string; signal?: AbortSignal },
  ): SessionReferenceLike
}

/**
 * One session projection handed to an input-trigger source. The shell passes
 * stable identity only; sources must not retain the value across calls.
 */
export interface InputTriggerSession {
  readonly sessionId: string
}

/** One row rendered by the shell's shared `@` / `/` candidate menu. */
export interface InputTriggerCandidate {
  /** Row identity and first search key (the display name is repeated here). */
  readonly name: string
  /** Display title; the name itself when absent. */
  readonly label?: string
  readonly description?: string
  /** Reference glyph token, mapped by the shell to its icon set. */
  readonly icon?: 'file' | 'folder' | 'session'
  readonly hint?: string
  /** Optional visual heading shared by adjacent candidates. */
  readonly section?: string
  /** Opaque source-owned pick payload. */
  readonly value?: string
  readonly drill?: boolean
}

/** Pick payload the shell hands back to the owning source. */
export interface InputTriggerPick {
  readonly candidate: InputTriggerCandidate
  readonly session: InputTriggerSession
  readonly action?: 'pick' | 'drill'
}

/**
 * What a source returns for one pick. `text` is spliced over the trigger span
 * as plain text (no chip, no structured payload).
 */
export type InputTriggerOutcome = { readonly text: string; readonly continue?: boolean } | undefined

/**
 * One trigger source. This is the minimal face of the installed
 * `@deepseek-ai/dsh-client-ui-input-trigger` contract used by this bundle:
 * the package is not a browser seed module, so the shape is declared locally
 * and resolved through `ctx.inject(['inputTriggers'], …)` at runtime.
 */
export interface InputTriggerSource {
  readonly trigger: '@'
  readonly name: string
  readonly order?: number
  readonly showGroupTitle?: boolean
  candidates(
    session: InputTriggerSession,
    request: { readonly query: string; readonly signal?: AbortSignal },
  ): Promise<readonly InputTriggerCandidate[]>
  onPick(pick: InputTriggerPick): InputTriggerOutcome
}

/** The `ctx.inputTriggers` service face (source registration only). */
export interface InputTriggerService {
  registerSource(source: InputTriggerSource): Disposer
}

/** The Cordis client root context this bundle is applied to. */
export interface ClientContext {
  slots: SlotsService
  /** Register a resource owned by this plugin's context; the callback returns its cleanup. */
  effect(callback: () => Disposer | void, label?: string): void
  /** Optional service lookup (`strict=false` returns undefined instead of throwing). */
  get?<T = unknown>(name: string, strict?: boolean): T | undefined
  /** Cordis 动态依赖：列出的服务可用后执行回调（返回 disposer）。 */
  inject?(deps: readonly string[], callback: (ctx: ClientContext) => void | Disposer): unknown
  locale?: ClientLocaleService
  /** Layout service (hard dependency: the board page switches main panels). */
  layout?: LayoutService
  /** Workspace navigation service (soft: only the board's "open session" uses it). */
  uiWorkspace?: UiWorkspaceService
  /** Session Controller (soft: the preview retains one read-only reference). */
  sessions?: SessionsServiceLike
  /** Session UI service (soft: old hosts expose `sessionStatus` here; DSH 0.3.x has it as `uiSession.sessionStatus` service). */
  uiSession?: { sessionStatus?: unknown }
  /** Input-trigger service (soft: resolves late, only the commander `@` source uses it). */
  inputTriggers?: InputTriggerService
}

// ---------------------------------------------------------------------------
// /commander/* wire contract (docs/architecture/m0-contract-patch.md)
// ---------------------------------------------------------------------------

/** Message role as carried by the Host message ring. */
export type CommanderMessageRole = 'user' | 'assistant'

/** Message role the panel renders; `system` rows are local-only notices. */
export type ChatRole = 'user' | 'assistant' | 'system'

/** One rendered chat row: a Host message or a local system notice. */
export interface ChatMessage {
  id: string
  role: ChatRole
  text: string
  at: number
  order: number
  truncated?: boolean
  turnId?: number
  seq?: number
  /** True for an optimistic user echo not yet confirmed by the Host. */
  pending?: boolean
}

/** One message in the Host's bounded in-memory ring (snapshot `messages`). */
export interface CommanderMessage {
  messageId: string
  role: CommanderMessageRole
  text: string
  at: number
  order: number
  turnId?: number
  seq?: number
  truncated?: boolean
  fullChars?: number
}

/** Model triple of the commander session. */
export interface CommanderModel {
  provider?: string
  model?: string
  reasoningEffort?: string
}

/** Commander session binding (`snapshot.binding`). */
export interface CommanderBinding {
  workspaceId?: string
  workspacePath?: string
  sessionId?: string
  model?: CommanderModel
  agentPreset?: string
}

/** DSH permission preset 的三个名字（工作区固定权限模式）。 */
export type WorkspacePermissionPreset = 'read-only' | 'workspace-write' | 'danger-full-access'

/** Workspace row as exposed by `GET /commander/state`. */
export interface WorkspaceView {
  id: string
  name?: string
  path?: string
  allowed?: boolean
  summary?: string
  policy?: 'inherit' | 'auto'
  /** '' / 缺省 = 不设置（沿用宿主默认）。这是工作区配置值，不是会话当前真实策略。 */
  permissionPreset?: '' | WorkspacePermissionPreset
  lastSelection?: unknown
}

/** Task row as exposed by `GET /commander/state` (M0: empty). */
/** 能力的类型（Host rank 的 kind；`tool` = 面板里的 Plugin 单元）。 */
export interface CapabilityEnabledItem {
  id: string
  name: string
  kind: 'skill' | 'mcp' | 'tool'
  source?: 'project' | 'global' | 'external'
  origin?: string
  channel?: string
  hostInjected?: boolean
  toolCount?: number
}

/** Capability summary derived by the Host for `tasks[]` (m1-contract-patch §3.2). */
export interface TaskCapabilitySummary {
  status?: string
  enabledCount?: number
  disabledCount?: number
  durationMs?: number
  degraded?: boolean
  reason?: string
  failedStage?: 'rank' | 'apply'
  attempts?: number
  errorCode?: string
  errorSummary?: string
  unclosableCount?: number
  /** 派发时记录的能力名称（旧 Host/旧任务也可能有；Host 新投影优先）。 */
  enabled?: string[]
  /** 新 Host：派发时落库的名称 + 类型 + 来源快照；旧任务缺省 → 只显示名称，不猜标签。 */
  enabledItems?: CapabilityEnabledItem[]
}

/** 当前轮运行统计（Host 加法字段；旧宿主缺省）。 */
export type TaskToolStatus = 'running' | 'done' | 'error'

/** 一条工具调用的卡片视图（Host 已压成单行摘要，Client 不再解析完整参数）。 */
export interface TaskToolActivityView {
  callId: string
  name: string
  detail: string
  /** 摘要来源：description 或工具兜底；旧 Host 缺省。 */
  detailSource?: 'description' | 'fallback'
  startedAt: number
  endedAt?: number
  durationMs?: number
  status: TaskToolStatus
  error?: string
}

export type TaskActivityPhase = 'starting' | 'thinking' | 'waiting' | 'tool' | 'ended'

/** 当前轮实时活动（Host 加法字段；旧 Host 缺省）。 */
export interface TaskRoundActivityView {
  phase: TaskActivityPhase
  current?: TaskToolActivityView
  /** 最新在前，≤5 条。 */
  recent: TaskToolActivityView[]
  lastEventAt?: number
  turnStartedAt?: number
  lastReplyAt?: number
  toolCalls: number
}

export interface TaskRuntimeView {
  round: number
  startedAt: number
  endedAt?: number
  elapsedMs: number
  steps: number
  /** 当前轮累计 provider token（input + cache read/write + output）；旧 Host / 无 usage 时缺省。 */
  roundTokens?: number
  /** 当前轮合计 = 主会话 + 全部 subagent/teammate 后代（旧 Host 缺省 → 回退 roundTokens，不声称合计）。 */
  roundTokensTotal?: number
  /** 合计是否完整；false = 已知下限（有子会话用量缺失 / 清单不可枚举），UI 显示 ≥ 并标注。 */
  roundTokensComplete?: boolean
  /** 后代（子 agent / teammate）当前轮已知用量合计。 */
  roundTokensSubagents?: number
  /** 用量缺失（读不到 / 样本无效）的后代会话数；仅能枚举后代时存在。 */
  roundTokensMissing?: number
  /** 本轮按后代会话拆分的用量（仅后代，不含主会话；旧 Host 缺省 → 只显示聚合，不列假名）。 */
  roundTokensByAgent?: TaskRoundTokenAgent[]
  /** 当前会话上下文占用 0..100；旧 Host / 缺分子或窗口时缺省。 */
  contextPct?: number
  /** 最近一次 provider usage 的 prompt 侧 token（input + cache read/write）。 */
  contextUsedTokens?: number
  /** 最近一条 request/context 的上下文窗口 token 数。 */
  contextWindowTokens?: number
  /** 当前轮最后一个回合是否仍在执行。 */
  sessionRunning: boolean
  /** 主会话是否仍挂在宿主 sessions 服务里。 */
  sessionLive: boolean
  /** 是否从会话事件确认过回合状态；false = 未知，不显示「补投回报」。 */
  turnStateKnown: boolean
  /** 当前轮实时工具活动（可选；旧 Host 不返回时卡片不渲染活动块）。 */
  activity?: TaskRoundActivityView
}

/** 本轮 Token 的后代分项（`sessionId` 与 `TaskSessionAgentView.id` 同源）。 */
export interface TaskRoundTokenAgent {
  sessionId: string
  /** 当前轮该后代会话已知用量；读不到/样本无效时缺省。 */
  tokens?: number
  /** 日志读不到，或本轮有 usage 载体但无有效样本。 */
  missing: boolean
}

export type PrimarySessionTitleState = 'ready' | 'pending' | 'missing'

/** 依赖边视图：一条入边（本任务等谁）的档位/状态。 */
export interface TaskDependencyEdgeView {
  taskId: string
  title?: string
  status?: string
  mode: 'done' | 'report'
  explicit: boolean
  state: 'done' | 'report-ready' | 'waiting-report' | 'waiting-accept' | 'cancelled' | 'missing'
  reportPending?: boolean
  /** 放宽为 report 后能立刻解锁的下游数（Host 计算；仅 done 档有意义）。 */
  unlockableDownstream?: number
}

/** 工作会话 Timeline 的一个阶段（父子树时 `children` 递归）。 */
export interface WorkTimelineStage {
  id: string
  title: string
  status: 'pending' | 'active' | 'paused' | 'blocked' | 'done'
  progress: number
  weight: number
  note?: string
  children?: WorkTimelineStage[]
}

/** DSH Timeline 投影的只读卡片摘要（Host 从 primarySessionId 的工作会话派生）。 */
export interface WorkTimelineView {
  /** 活动计划树的标题（tree.title）。 */
  planTitle: string
  /** 树内最新任务 updatedAt / lastTaskUpdate / createdAt 的最大值。 */
  updatedAt: number
  /** 整树完成度 0..1；未完成封顶 0.9999，整树 done 才为 1。 */
  progress: number
  status: 'pending' | 'active' | 'paused' | 'blocked' | 'done'
  parts: { done: number; active: number; pending: number; blocked: number }
  stages: WorkTimelineStage[]
}

export interface TaskView {
  id: string
  title?: string
  goal?: string
  /** 2026-12-07：单值需求归属名（可选；看板卡片小字/明细编辑/同需求分组）。 */
  requirement?: string
  /** Task creation time (snapshot and detail rows carry it; older hosts may omit). */
  createdAt?: number
  /** 进入当前状态的时间（Host 状态迁移写入；列内排序主键；旧 Host 缺省时客户端兜底）。 */
  statusEnteredAt?: number
  /** Optimistic-concurrency version (detail payload). */
  version?: number
  status?: string
  workspaceId?: string
  /** Host 解析的工作区可读展示名（旧 Host/解析不到时缺省，由 Client 兜底占位）。 */
  workspaceName?: string
  /** M5: workspaces this task has dispatched to (current workspace first / deduped). */
  workspaceIds?: string[]
  priority?: string
  /** M5: current round (1-based); board card shows it instead of acceptance N/N. */
  round?: number
  /** Host 加法：当前轮开始时间（review 与 queued/running/blocked 投影；运行态无 roundEndedAt）。旧 Host 缺省。 */
  roundStartedAt?: number
  /** Host 加法（仅 review 投影）：当前轮结束（进入待验收）时间。旧 Host 缺省。 */
  roundEndedAt?: number
  /** M5: a board continue request is waiting for the commander. */
  pendingContinue?: boolean
  primarySessionId?: string
  /** Host 快照下发的会话标题（`primarySessionId` 对应；缺省=未加载/无标题/已删除）。 */
  primarySessionTitle?: string
  /** 标题派生状态：ready/pending/missing（旧 Host 可能缺省）。 */
  primarySessionTitleState?: PrimarySessionTitleState
  sessionCount?: number
  updatedAt?: number
  lastActivityAt?: number
  /** M2 read-only derived counts for the board card. */
  acceptanceCount?: number
  evidenceInsufficientCount?: number
  archivedAt?: number
  block?: { reason?: string; code?: string; since?: number } | null
  capability?: TaskCapabilitySummary | null
  /** 依赖与派生 ready（task-state-machine-final §6）。 */
  dependsOn?: string[]
  waitingFor?: string[]
  /** 按档位真正拦着派发的依赖 id（Host 加法字段）。 */
  gatingWaitingFor?: string[]
  /** 逐边放行档位；缺省键=done（旧 Host 缺省）。 */
  unlock?: Record<string, 'done' | 'report'>
  /** 入边只读视图（看板第 4 行/chip 浮层；旧 Host 缺省时客户端按 dependsOn 降级）。 */
  dependencyEdges?: TaskDependencyEdgeView[]
  /** 未终结下游里被本卡挡住的边数（标题「阻塞 N」）。 */
  blockingDownstream?: number
  ready?: boolean
  /** 是否仍有未终结的后继任务（验收时是否要求交接说明 / 指挥官能否验收）。 */
  hasPendingDependents?: boolean
  /** 最近一次验收来源：人/指挥官；旧记录缺省视为人。 */
  acceptedBy?: 'user' | 'commander'
  /** 最近一次验收的交接说明（detail 载荷）。 */
  acceptNote?: { text?: string; at?: number; round?: number }
  /** 该任务是否有未决派发确认。 */
  pendingDispatch?: boolean
  /** 回合结束自动进 review、报告未整理时的「待报」标记（review 子态）。 */
  reportPending?: { since?: number; sessionId?: string }
  /** 回合异常结束、等待 auto-continue 同轮续跑的「恢复中」子态（running 子态；旧 Host 缺省）。 */
  awaitingAutoContinue?: { since?: number; sessionId?: string; turn?: number; reason?: string; claimedAt?: number }
  /** 当前轮报告的结论关键词（≤5 个；旧记录/旧 Host 缺省 → 不显示关键词行）。 */
  conclusionTags?: ConclusionTagView[]
  /** 待验收卡每轮摘要（Host 加法；旧 Host 缺省 → Client 回退旧静态轮次显示）。 */
  rounds?: TaskRoundSummaryView[]
  /** 最近一次报告 outcome（旧 Host 缺省）；客户端用于派生「部分交付」角标。 */
  reportOutcome?: 'delivered' | 'partial' | 'blocked' | 'no_progress'
  /** 当前轮运行统计（仅 running；Host 加法字段）。 */
  runtime?: TaskRuntimeView
  /** 当前主会话的上下文占用（任意状态、有 primarySessionId 时；Host 加法字段，旧 Host 缺省）。 */
  sessionContext?: TaskSessionContextView
  /**
   * 主会话当前模型选择（Host 从 DSH `modelSelection` 投影派生；旧 Host 缺省 → 不显示 chip）。
   * 只给当前主会话显示：待验收看历史轮时不把当前会话的模型冒充历史轮。
   */
  sessionModel?: TaskSessionModelView
  /** 主会话的协作成员计数（Host 只读派生；旧 Host 缺省 → 不显示）。 */
  sessionMembers?: TaskSessionMembersView
  /** 主会话协作成员明细（Host 加法投影；旧 Host 缺省 → 智能体浮窗只显示总数/teammate 计数）。 */
  sessionAgents?: TaskSessionAgentView[]
  /** 主会话是否仍挂在宿主 sessions 服务（running/queued/blocked；旧 Host 缺省）。 */
  sessionLive?: boolean
  /** 主会话当前是否仍在执行回合（running/queued/blocked；旧 Host 缺省）。 */
  sessionRunning?: boolean
  /** 工作会话 Timeline 摘要（仅 running/blocked 且 DSH timeline 插件启用且有树时才有）。 */
  workTimeline?: WorkTimelineView
  [key: string]: unknown
}

/** 主会话上下文占用（Host 从 DSH contextPressure 投影派生；与 runtime.contextPct 同口径）。 */
export interface TaskSessionContextView {
  /** 0..100：min(100, round(usedTokens / windowTokens * 100))。 */
  pct: number
  /** 最近一次 provider usage 的 prompt 侧 token（input + cache read/write）。 */
  usedTokens: number
  /** 最近一条 request/context 的上下文窗口 token 数。 */
  windowTokens: number
}

/** 主会话当前模型选择（Host 从 DSH modelSelection 投影派生；旧 Host 缺省）。 */
export interface TaskSessionModelView {
  /** DSH provider route id（modelSelection.provider）。 */
  provider: string
  /** 供应商展示名（ctx.llm.listProviders() 的 name；拿不到时缺省 → 浮窗回退 id）。 */
  providerName?: string
  /** provider 自有 model id（modelSelection.model）。 */
  model: string
  /** 思考强度 id（如 high / low / max）；缺省 = adapter 默认。 */
  reasoningEffort?: string
  /**
   * 思考强度展示名（Host 按 DSH 模型选择器口径解析：catalog efforts[].name /
   * defaultEffort 的 name / 'Default' / 未知原样）；缺省时 Client 按同一命名规则兜底。
   */
  reasoningEffortLabel?: string
}

/** 主会话协作成员计数（Host 从 subagentCatalog 子树 + agentTeam 投影派生）。 */
export interface TaskSessionMembersView {
  /** 根的可达 subagent 后代数（排除根自身；按 Session id 去重）。 */
  subagents: number
  /** Team 开启时可寻址的 continuable teammate 数（不含根 Lead）；Team 关闭时为 0。 */
  teammates: number
}

/** 智能体浮窗里的任务板任务（来自 agentTeam 投影；deleted 已由 Host 过滤）。 */
export interface TaskSessionAgentTaskView {
  id: string
  subject: string
  status: 'pending' | 'in_progress' | 'completed'
  ready?: boolean
}

/** 智能体浮窗的单成员明细（Host 加法投影；旧 Host 缺省 → 只显示总数/teammate 计数）。 */
export interface TaskSessionAgentView {
  id: string
  /** Host 确定性展示名：path ?? name ?? label ?? 短 id。 */
  name: string
  rawName?: string
  label?: string
  path?: string
  mode?: string
  kind?: string
  teammate: boolean
  /** true = agents.status running；false = 非 running；undefined = 未知。 */
  working?: boolean
  tasks?: TaskSessionAgentTaskView[]
  /** 目录不可读/无法解析：短 id + 「目录不可读」，不伪装名字。 */
  diagnostic?: boolean
  reason?: string
}

/** 单任务看板已读记录（Host config.boardRead；旧 Host 缺省时本地降级）。 */
export interface BoardTaskReadRecord {
  lastSeenAt?: number
  reviewRound?: number
  reviewEnteredAt?: number
}

/** taskId → 已读记录。 */
export type BoardReadMap = Readonly<Record<string, BoardTaskReadRecord>>

/** One human board edit row returned by `GET /commander/tasks/:id` (M2). */
export interface BoardEditView {
  editId?: string
  field?: string
  before?: unknown
  after?: unknown
  at?: number
  injectedAt?: number | null
}

/** Task states an archive action accepts (m2m3 patch §2.5). */
export type ArchivableStatus = 'review' | 'done' | 'cancelled'

/** One dispatch candidate as carried by `pendingDispatch.candidates` (≤8). */
export interface DispatchCandidateView {
  workspaceId?: string
  workspaceName?: string
  sessionId?: string
  sessionTitle?: string
  mode?: 'new' | 'attach'
  /** Jev probability for the workspace / session questions. */
  pWorkspace?: number
  pSession?: number
  /** Legacy/generic score fields tolerated for forward compatibility. */
  score?: number
  confidence?: number
  /** Short label prepared by the Host, when present. */
  label?: string
  [key: string]: unknown
}

/** Suggested dispatch target inside a pending decision. */
export interface DispatchTargetView {
  workspaceId?: string
  workspaceName?: string
  mode?: 'new' | 'attach'
  sessionId?: string
  sessionTitle?: string
}

/** Pending dispatch decision rendered by the confirmation card (M1). */
export interface PendingDispatchView {
  decisionId?: string
  taskId?: string
  /** Host-prepared task title (preferred over looking it up in `tasks`). */
  taskTitle?: string
  recommendation?: DispatchTargetView
  candidates?: DispatchCandidateView[]
  scores?: Record<string, unknown>
  pMax?: number
  threshold?: number
  reason?: string
  /** M5: initial dispatch vs continue dispatch. */
  kind?: 'initial' | 'continue'
  /** M5: round after confirmation. */
  round?: number
  createdAt?: number
  /** `createdAt + 30min`; drives the card countdown and grey-out. */
  expiresAt?: number
  [key: string]: unknown
}

/** One work session linked to a task (M3 approval-card source, snapshot `workSessions`). */
export interface WorkSessionView {
  sessionId: string
  taskId: string
  title?: string
}

/** One current-turn action shown in the native bubble (additive field). */
export interface CommanderActivity {
  text: string
  at: number
}

/** `GET /commander/state` snapshot (implementation-plan §8.3 + contract patch §1.6). */
export interface CommanderSnapshot {
  rev: number
  serverTime?: number
  binding?: CommanderBinding | null
  commanderStatus?: string
  panel?: 'present' | 'absent'
  /** v4：`dsh-capability-settings` 是否可解析；旧 Host 缺省时按 present 兼容。 */
  capabilityPanel?: 'present' | 'absent'
  counts?: Record<string, number>
  tasks?: TaskView[]
  workspaces?: WorkspaceView[]
  pendingDispatch?: PendingDispatchView | null
  /** M2: global trash counters (read-only derived). */
  archiveSummary?: { archivedCount?: number; cancelledCount?: number }
  /** M3: task-linked work sessions, source for the approval floating card (≤200). */
  workSessions?: WorkSessionView[]
  metrics?: Record<string, number>
  messages?: CommanderMessage[]
  commanderBusy?: boolean
  /** Additive: current tool description / assistant text for the native bubble. */
  commanderActivity?: CommanderActivity | null
  /** M4: native shell phase (running means the DSH in-page ball is hidden). */
  nativeShell?: 'disabled' | 'starting' | 'running' | 'failed' | 'stopped'
  /** R1: rotation status (read-only; present even when disabled). */
  rotation?: RotationView
  /** R1: retired commanders (≤10, newest retired first). */
  formerCommanders?: FormerCommander[]
  /** New dependencies' default gate (`done` / `report`); old Host omits → done. */
  dependencyDefaultMode?: 'done' | 'report'
  /** 看板待验收已读表（Host 单源；旧 Host 省略时 Client 回退 localStorage）。 */
  boardRead?: BoardReadMap
}

/** R1: command-session rotation status (`state.rotation`). */
export interface RotationView {
  enabled: boolean
  periodDays: number
  includeUserTail: boolean
  generation: number
  startedAt: number
  dueAt: number
  /** 任一轮换条件满足：enabled && (periodDue || contextDue)。 */
  due: boolean
  rotating: boolean
  /** R7：周期条件是否满足（now >= dueAt）。旧 Host 缺省由 `due` 推导。 */
  periodDue?: boolean
  /** R7：上下文条件是否满足。 */
  contextDue?: boolean
  /** R7：上下文阈值条件配置回显。 */
  contextThresholdEnabled?: boolean
  contextThresholdPct?: number
  /** R7：当前任上下文占用百分比（0..100，DSH contextPressure 口径）；未知缺省。 */
  contextPct?: number
  lastError?: { code: string; message: string; at: number }
}

/** R1: scheduled-task follow result (`scheduleMigration` on rotation/binding responses and SSE). */
export interface ScheduleMigrationView {
  status: 'ok' | 'partial' | 'failed' | 'skipped' | 'unavailable' | 'timeout'
  fromSessionId: string
  toSessionId: string
  scanned: number
  matched: number
  migrated: number
  skipped: {
    ended: number
    gone: number
    changed: number
    notCommander: number
    staleBinding: number
    guardError: number
    malformed: number
  }
  failed: Array<{ id: string; code: string }>
  durationMs: number
}

/** R1: `POST /commander/rotation` response. */
export interface RotationResult {
  rotated: boolean
  reason?: 'not_due' | 'no_activity'
  /** R7：实际换任触发来源（仅 rotated=true 时出现）。 */
  trigger?: 'period' | 'context' | 'both' | 'forced'
  generation?: number
  sessionId?: string
  previousSessionId?: string
  startedAt?: number
  brief?: { chars: number; tasks: number; unfinished: number; userLines: number; truncated?: boolean }
  scheduleMigration?: ScheduleMigrationView
  rotation?: RotationView
}

/** R1: one retired commander (`state.formerCommanders[]`). */
export interface FormerCommander {
  sessionId: string
  generation: number
  startedAt: number
  retiredAt: number
}

/** One selectable existing session for an attach target (`GET /commander/sessions`). */
export interface SessionOptionView {
  sessionId: string
  /** Host title; empty when the session has no title yet (render "unnamed"). */
  title: string
  workspaceId?: string
  /** Session creation time, when the Host exposes it. */
  createdAt?: number
  /** 0..100 context-window usage, when the Host exposes it. */
  contextPct?: number
  /** Model name of the session, when the Host exposes it. */
  model?: string
  lastActiveAt?: number
  /** Host capped the list (m2m3 patch: `truncated`). */
  truncated?: boolean
}

/** `GET /commander/sessions?workspaceId=` payload (M1R attach picker). */
export interface SessionListResult {
  sessions: SessionOptionView[]
  /** The Host capped the list (`limit`, default 50). */
  truncated?: boolean
}

/** 结论关键词的色调（由指挥官在 commander_task_report 里落库）。 */
export type ConclusionTone = 'positive' | 'neutral' | 'warn' | 'risk'
/** 待验收卡「结论关键词」：来自 ReportSummary.conclusionTags；旧记录没有。 */
export interface ConclusionTagView {
  text: string
  tone: ConclusionTone
}
/** ReportSummary 投影（summary 原文 + 结论关键词）。 */
export interface ReportSummaryView {
  text?: string
  at?: number
  round?: number
  conclusionTags?: ConclusionTagView[]
}

/** Acceptance row inside `GET /commander/tasks/:id` (M2 detail drawer prework). */
export interface TaskAcceptanceView {
  id?: string
  text?: string
  verify?: string
  evidence?: string
  source?: string
  state?: string
}

/** 方案 A：报告级材料（链接/本地文档/图片）。 */
export type ReportMaterialKind = 'link' | 'file' | 'image'

export interface ReportMaterialView {
  id?: string
  kind?: ReportMaterialKind
  title?: string
  url?: string
  path?: string
  description?: string
  source?: 'commander' | 'presented' | 'session'
  acceptanceIds?: string[]
  derivedFrom?: { sessionId?: string; seq?: number }
  state?: 'ok' | 'missing' | 'too_large' | 'unsupported' | 'unverified'
  meta?: { mime?: string; bytes?: number }
  /** 本地图片的 Host 签名 URL；远程图片仍用 url。 */
  imageUrl?: string
  /** 本地文档的 Host 签名预览 URL；下载复用同一 URL + `download=1`。 */
  previewUrl?: string
  /** HTML 材料的 Host 打开接口路径（相对 POST；不含 file:// 与 token）。 */
  openFileUrl?: string
  /** HTML 材料的打开 token（POST body；HMAC 绑定用途/任务/材料）。 */
  openFileToken?: string
}

/** M5: one archived acceptance round inside `GET /commander/tasks/:id`. */
export interface TaskAcceptanceRoundView {
  round?: number
  at?: number
  items?: TaskAcceptanceView[]
  reportSummary?: ReportSummaryView
  /** 方案 A：该轮报告的材料。 */
  materials?: ReportMaterialView[]
}

/** M5: pending board continue-request note. */
export interface TaskPendingInstructionView {
  text?: string
  at?: number
  source?: string
}

/** Capability detail inside `GET /commander/tasks/:id`. */
export interface TaskCapabilityDetailView {
  policy?: string
  executor?: string
  status?: string
  enabled?: string[]
  disabled?: string[]
  disabledCount?: number
  unclosableCount?: number
  durationMs?: number
  reason?: string
  degraded?: boolean
  failedStage?: 'rank' | 'apply'
  attempts?: number
  errorCode?: string
  errorSummary?: string
  at?: number
}

/** Dispatch detail inside `GET /commander/tasks/:id`. */
export interface TaskDispatchDetailView {
  id?: string
  /** When the confirmation decision was created (dispatch record). */
  createdAt?: number
  candidates?: DispatchCandidateView[]
  modelSuggestion?: string
  jev?: {
    provider?: string
    model?: string
    requestId?: string
    latencyMs?: number
    ok?: boolean
    pMax?: number
    concentration?: number
  }
  outcome?: string
  finalTarget?: { workspaceId?: string; mode?: 'new' | 'attach'; sessionId?: string }
  confirmedBy?: string
  /** M5: round / kind / actual prompt sent to the working session / user's original words. */
  round?: number
  kind?: 'initial' | 'continue'
  /** 新建工作会话时固化的标题（仅 mode=new；旧记录缺省）。 */
  sessionTitle?: string
  /** 工作会话收到的消息原文（= commander_task_dispatch.prompt，Host 原样投递）。 */
  brief?: string
  userRequest?: { text?: string; at?: number; source?: 'chat' | 'board' }
}

/** One structured audit diff carried by a timeline row. */
export interface TaskTimelineChangeView {
  field?: string
  before?: unknown
  after?: unknown
}

/** Timeline row inside `GET /commander/tasks/:id`. */
export interface TaskTimelineView {
  at?: number
  type?: string
  text?: string
  /** 操作者：人 / 指挥官 / Host（旧记录缺省）。 */
  actor?: 'user' | 'commander' | 'host'
  /** 字段级差异；有值时优先于文案渲染 before → after。 */
  changes?: TaskTimelineChangeView[]
  /** set_dependencies 的增删对象。 */
  deps?: { added?: string[]; removed?: string[] }
  /** block/recover 原因。 */
  reason?: string
  sessionId?: string
  seq?: number
  round?: number
  /** Comment projection source id; replyTo points to the top-level comment id. */
  commentId?: string
  replyTo?: string
}

export interface TaskCommentView {
  id: string
  author: 'user' | 'commander'
  text: string
  at: number
  round: number
  requestId: string
  parentId?: string
  commanderSessionId?: string
  notifiedAt?: number
  status?: string
}

export interface TaskCommentResult {
  ok: true
  taskId: string
  commentId: string
  notified: boolean
  duplicate: boolean
  message?: string
}

/** Session link row inside `GET /commander/tasks/:id`. */
export interface TaskSessionLinkView {
  sessionId?: string
  workspaceId?: string
  /** 工作区显示名（Host 从配置副本补全；抽屉展示「工作区 · 会话标题」）。 */
  workspaceName?: string
  /** 会话标题快照（空 = 未命名会话）。 */
  sessionTitle?: string
  role?: string
  mode?: string
  status?: string
  round?: number
}

/** `GET /commander/tasks/:id` payload — stored for the M2 detail drawer/page. */
export interface TaskDetailView {
  task?: TaskView
  acceptance?: TaskAcceptanceView[]
  /** M5: previous rounds' acceptance. */
  acceptanceHistory?: TaskAcceptanceRoundView[]
  /** M5: pending board continue-request. */
  pendingInstruction?: TaskPendingInstructionView
  /** Latest commander_task_report summary (text + at); absent on legacy records. */
  reportSummary?: ReportSummaryView
  /** 方案 A：当前轮报告的材料（本地图片带 imageUrl）。 */
  reportMaterials?: ReportMaterialView[]
  /** 每轮回报锚点（加法字段；旧 Host 缺省）。 */
  roundAnchors?: TaskRoundAnchorView[]
  capabilities?: TaskCapabilityDetailView | null
  dispatch?: TaskDispatchDetailView | null
  /** M5: every dispatch record of this task (one per round). */
  dispatches?: TaskDispatchDetailView[]
  timeline?: TaskTimelineView[]
  comments?: TaskCommentView[]
  sessions?: TaskSessionLinkView[]
  /** M2: recent human board edits (≤20), newest first. */
  boardEdits?: BoardEditView[]
  archivedAt?: number
  /** 依赖派生视图（detail 复用快照行的同名字段）。 */
  dependsOn?: string[]
  waitingFor?: string[]
  ready?: boolean
  pendingDispatch?: boolean
  rev?: number
}

/** 轮次 → 指挥官会话消息锚点（Host TaskRecord.roundAnchors / TaskView.rounds[].anchor）。 */
export interface TaskRoundAnchorView {
  kind: 'report' | 'continue'
  round: number
  commanderSessionId: string
  messageId?: string
  turnId?: number
  seq?: number
  requestId?: string
  at: number
}

/** 待验收卡每轮摘要（Host TaskView.rounds；旧 Host 缺省 → Client 回退旧静态轮次显示）。 */
export interface TaskRoundSummaryView {
  round: number
  isCurrent: boolean
  sessionId?: string
  sessionTitle?: string
  sessionMode?: 'new' | 'attach'
  conclusionTags?: ConclusionTagView[]
  startedAt?: number
  endedAt?: number
  acceptanceTotal?: number
  acceptanceEvidence?: number
  hasReport?: boolean
  reportPending?: boolean
  reportOutcome?: TaskView['reportOutcome']
  anchor?: TaskRoundAnchorView
  fallbackAnchor?: TaskRoundAnchorView
}

/** Body of `PATCH /commander/board/tasks/:id` (m2m3 patch §2.4). */
export interface BoardPatchRequest {
  /** 看板 PATCH 只允许元数据；状态走 accept/archive/restore/cancel 路由或 commander 工具。 */
  field: 'priority' | 'title' | 'requirement'
  value: string
  editId: string
  requestId: string
}

/** Response of `PATCH /commander/board/tasks/:id`. */
export interface BoardPatchResult {
  task?: TaskView
  boardEdit?: { editId?: string; injectedAt?: number | null }
  rev?: number
}

/** Response of `POST /commander/tasks/:id/repair-reply`（补投回报，不改任务状态）。 */
export interface RepairReplyResult {
  taskId: string
  duplicate?: boolean
  sessionId?: string
  turnId?: string
  seq?: number
  truncated?: boolean
}

/** Query of `GET /commander/archive` (m2m3-contract-patch §2.5.1). */
export interface ArchiveQuery {
  limit?: number
  cursor?: string | number
  q?: string
  status?: 'archived' | 'cancelled'
  workspaceId?: string
  /** updatedAt 毫秒，含。 */
  from?: number
  /** updatedAt 毫秒，不含。 */
  to?: number
}

/** 回收站统计（基于当前全部筛选条件）。 */
export interface ArchiveSummary {
  archivedCount: number
  cancelledCount: number
  last30dCount: number
}

/** 回收站月份导航（Host 返回；应用 q/status/workspaceId，忽略 from/to）。 */
export interface ArchiveMonthCount {
  key: string
  count: number
}

/** Response of `GET /commander/archive?limit=&cursor=&q=&status=&workspaceId=&from=&to=` (M2 trash). */
export interface ArchiveListResult {
  tasks: TaskView[]
  nextCursor?: string | number | null
  total?: number
  summary?: ArchiveSummary
  months?: ArchiveMonthCount[]
}

/** Result of `POST /commander/jev/test` (M1 connectivity probe, never carries the key). */
export interface JevTestResult {
  ok?: boolean
  latencyMs?: number
  model?: string
  provider?: string
  message?: string
  error?: { code?: string; message?: string }
}

/** Commander session health as rendered by the header pill. */
export type CommanderStatus = 'unbound' | 'bound' | 'broken' | 'unknown'

/** Transport phase of the snapshot/SSE subscription. */
export type ConnectionPhase = 'idle' | 'connecting' | 'live' | 'reconnecting' | 'polling' | 'offline'

// ---------------------------------------------------------------------------
// Settings write contract (contract patch §2)
// ---------------------------------------------------------------------------

/** `jev` segment of `PUT /commander/config`. */
export interface JevConfig {
  endpoint?: string
  model?: string
  apiKeyEnv?: string
  /** 工作区段概率阈值。 */
  workspaceThreshold?: number
  /** 会话段概率阈值。 */
  sessionThreshold?: number
  /** 旧版单一阈值（只读兼容）。 */
  threshold?: number
  timeoutMs?: number
  /** 超过阈值自动派发；缺省视为关闭。 */
  autoDispatch?: boolean
  /** 派发确认卡超时（分钟，1..1440）；缺省 30。只影响提醒阈值，不自动派发。 */
  confirmTimeoutMinutes?: number
}

/** 浮窗中心点（视口归一化 0..1）。 */
export interface EntryPosition {
  x: number
  y: number
}

/** `ui` segment of `PUT /commander/config`. */
export interface UiConfig {
  theme?: 'follow' | 'light' | 'dark'
  /** 旧版角落入口；无 entryPos 时作为默认角落。 */
  entryPosition?: 'br' | 'bl'
  /** 浮窗是否显示（缺省 = 开启）。 */
  entryEnabled?: boolean
  /** 自由拖动位置；null/缺省 = 默认角落。 */
  entryPos?: EntryPosition | null
  /** 是否启用 macOS 原生壳（缺省 = 开启；改动需重启 DSH）。 */
  nativeShell?: boolean
  /** 浮球执行态动效（缺省 f）。 */
  orbActivity?: 'off' | 'f'
  /** queued 是否计入卫星数（缺省 false）。 */
  orbIncludeQueued?: boolean
}

/** `board` segment of `PUT /commander/config`. */
export interface BoardConfig {
  /** New dependencies' default gate. */
  dependencyDefaultMode?: 'done' | 'report'
}

/** `injection` segment of `PUT /commander/config`. */
export interface InjectionConfig {
  /** [session-reply] 注入整条文本的截断上限（Unicode 码点，含元数据行与截断标记）；缺省 8192。 */
  maxChars?: number
}

/** Partial `PUT /commander/config` request body. */
export interface ConfigPatch {
  requestId?: string
  commander?: { model?: CommanderModel; agentPreset?: string; rotation?: RotationPatch }
  jev?: JevConfig
  board?: BoardConfig
  injection?: InjectionConfig
  ui?: UiConfig
}

/** `PUT /commander/config` response body (display view, no secrets). */
export interface ConfigView {
  commander?: {
    model?: CommanderModel
    agentPreset?: string
    sessionId?: string
    workspaceId?: string
    workspacePath?: string
    rotation?: RotationConfigView
  }
  jev?: JevConfig
  board?: BoardConfig
  injection?: InjectionConfig
  ui?: UiConfig
  updatedAt?: number
}

/** R1: writable rotation fields (`PUT /commander/config`). */
export interface RotationPatch {
  enabled?: boolean
  periodDays?: number
  includeUserTail?: boolean
  /** 换代后给新会话预置 dsh-trace-inspect 工具审计（默认 true）。 */
  toolAudit?: boolean
  /** R7：上下文用量达到阈值时触发轮换（默认 false）。 */
  contextThresholdEnabled?: boolean
  /** R7：上下文用量阈值（1..99 整数百分比，默认 80）。 */
  contextThresholdPct?: number
}

/** R1: read-only rotation config view. */
export interface RotationConfigView {
  enabled?: boolean
  periodDays?: number
  includeUserTail?: boolean
  toolAudit?: boolean
  contextThresholdEnabled?: boolean
  contextThresholdPct?: number
  generation?: number
  generationStartedAt?: number
}

/** One row of `PUT /commander/workspaces`. */
export interface WorkspacePatch {
  id: string
  allowed: boolean
  summary?: string
  policy?: 'inherit' | 'auto'
  /** '' = 不设置（沿用宿主默认）。 */
  permissionPreset?: '' | WorkspacePermissionPreset
}

/** `POST /commander/binding` request body (one of the two modes). */
export type BindingRequest =
  | { mode: 'new'; workspaceId?: string; cwd?: string; agentPreset?: string; requestId?: string }
  | { mode: 'select'; workspaceId?: string; sessionId: string; requestId?: string }

/** Error envelope shared by every `/commander/*` write route. */
export interface ApiFailure {
  ok: false
  code: string
  message: string
  field?: string
  retryable?: boolean
}

/** Parsed HTTP result: either a success payload or a contract failure envelope. */
export type HttpResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; failure: ApiFailure }

/** Outcome of sending one panel message. */
export type SendResult =
  | { ok: true; messageId: string; sessionId?: string; queued?: boolean; busy?: boolean }
  | { ok: false; failure: ApiFailure }

/** Outcome of one settings write. */
export type WriteResult<T> = { ok: true; data: T } | { ok: false; failure: ApiFailure }
