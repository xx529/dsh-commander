// commander 域 7 张表的记录类型 + 手写校验（零运行时依赖；不引入 zod）。
// 字段逐字照 docs/ARCHITECTURE.md §3.3；任何字段增删必须先改 ARCHITECTURE 并由 lead 批准。
import {
  DEFAULT_JEV,
  DEFAULT_UI,
  DEPENDS_ON_MAX,
  DISPATCH_CONFIRM_TIMEOUT_MINUTES_DEFAULT,
  DISPATCH_CONFIRM_TIMEOUT_MINUTES_MAX,
  DISPATCH_CONFIRM_TIMEOUT_MINUTES_MIN,
  JEVA_THRESHOLD_MAX,
  JEVA_THRESHOLD_MIN,
  JEV_TIMEOUT_MAX,
  JEV_TIMEOUT_MIN,
  INJECTION_TEXT_MAX,
  INJECTION_TEXT_MAX_LIMIT,
  INJECTION_TEXT_MAX_MIN,
  CONCLUSION_TAGS_MAX,
  CONCLUSION_TAG_TEXT_MAX,
  REPORT_MATERIAL_DESCRIPTION_MAX,
  REPORT_MATERIAL_PATH_MAX,
  REPORT_MATERIAL_TITLE_MAX,
  REPORT_MATERIAL_URL_MAX,
  REPORT_SUMMARY_MAX,
  REQUIREMENT_MAX,
  REWORK_COMMENT_MAX,
  TASK_COMMENT_MAX,
  ROTATION_CONTEXT_THRESHOLD_DEFAULT_PCT,
  ROTATION_CONTEXT_THRESHOLD_MAX_PCT,
  ROTATION_CONTEXT_THRESHOLD_MIN_PCT,
  ROTATION_PERIOD_MAX_DAYS,
  ROTATION_PERIOD_MIN_DAYS,
  resolveSessionCacheConfig,
  type InjectionConfig,
  type SessionCacheConfig,
} from './config.ts'

export type TaskStatus = 'draft' | 'proposed' | 'queued' | 'running' | 'blocked' | 'review' | 'done' | 'cancelled' | 'archived'
export const TASK_STATUSES: readonly TaskStatus[] = [
  'draft',
  'proposed',
  'queued',
  'running',
  'blocked',
  'review',
  'done',
  'cancelled',
  'archived',
]
export type Priority = 'low' | 'normal' | 'high' | 'urgent'
export const PRIORITIES_LIST: readonly Priority[] = ['low', 'normal', 'high', 'urgent']

/**
 * 任务状态机允许迁移（`docs/architecture/task-state-machine-final.md` §3）。
 * 这是「边的全集」，actor 权限/守卫/副作用在 `host/tasks/state-machine.ts`；未列出的边一律禁止。
 */
export const TASK_TRANSITIONS: Readonly<Record<TaskStatus, readonly TaskStatus[]>> = {
  draft: ['proposed', 'queued', 'blocked', 'cancelled'],
  proposed: ['queued', 'blocked', 'cancelled'],
  queued: ['running', 'blocked', 'review', 'cancelled'],
  running: ['running', 'blocked', 'review', 'cancelled'],
  blocked: ['running', 'review', 'proposed', 'cancelled'],
  review: ['queued', 'blocked', 'done', 'cancelled', 'archived'],
  done: ['archived'],
  cancelled: ['archived', 'draft', 'proposed', 'review'],
  archived: ['draft', 'review', 'done'],
}
export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return (TASK_TRANSITIONS[from] ?? []).includes(to)
}
export const PRIORITIES: readonly Priority[] = ['low', 'normal', 'high', 'urgent']

export interface ModelRef {
  provider: string
  model: string
  reasoningEffort?: string
}

/** R1：指挥官会话轮换配置（加法式；缺省 = 关闭，行为同历史版本）。 */
export interface RotationConfig {
  /** 默认 false；关闭时唯一路径是手动「绑定到新会话」，且不生成交接简报。 */
  enabled: boolean
  /** 1..7，默认 1（纯时间差，无定时器）。 */
  periodDays: number
  /** 简报是否包含用户最近原话，默认 true。 */
  includeUserTail: boolean
  /**
   * 换代后是否给新会话预置 dsh-trace-inspect 的「工具审计」，默认 true。
   * 插件未安装/未启用（路由 404）时自动跳过，不报错。
   */
  toolAudit?: boolean
  /**
   * R7：当前任会话的上下文用量达到阈值时是否轮换，默认 false（旧配置行为不变）。
   * 仍受 `enabled` 总开关与既有安全边界/失败退避约束。
   */
  contextThresholdEnabled?: boolean
  /** R7：上下文用量阈值（上下文窗口百分比，1–99 的整数），默认 80；pct >= 该值触发。 */
  contextThresholdPct?: number
  /** 当前第几任，默认 1；绑定/轮换时由 Host 管理。 */
  generation?: number
  /** 本任开始时间（ms）；绑定成功时写入，换任时重置。 */
  generationStartedAt?: number
}

export interface CommanderConfig {
  workspaceId: string
  workspacePath: string
  sessionId: string
  model: ModelRef
  agentPreset?: string
  rotation?: RotationConfig
}

export interface JevConfig {
  provider: 'typesafe' | 'custom'
  endpoint: string
  model: string
  keySource: 'env' | 'credential'
  envVar: string
  /** 工作区段概率阈值（旧配置缺省时回退到 `threshold`）。 */
  workspaceThreshold?: number
  /** 会话段概率阈值（旧配置缺省时回退到 `threshold`）。 */
  sessionThreshold?: number
  /** 旧版单一阈值（只读兼容；新写入使用上面两个字段）。 */
  threshold?: number
  timeoutMs: number
  onTimeout: 'pause_and_ask' | 'use_model'
  /** 超过阈值自动派发；缺省视为关闭（旧配置没有该字段）。 */
  autoDispatch?: boolean
  /** 派发确认卡超时（分钟，1..1440）；缺省 30。只影响提醒阈值，不自动派发。 */
  confirmTimeoutMinutes?: number
}

/** 依赖边默认档位：done=验收后（保守，旧行为）；report=报告整理完即放行。 */
export type DependencyDefaultMode = 'done' | 'report'

/**
 * 看板待验收已读状态（Host 唯一写者，存 config.boardRead；见
 * docs/architecture/board-read-state-contract-patch.md）。桌面壳与 DSH 内看板读同一份。
 */
export interface BoardTaskReadRecord {
  /** 最后一次打开详情的时间（Host 毫秒）；缺省 = 从未打开。 */
  lastSeenAt?: number
  /** 最近一次在 review 状态下锚定的轮次。 */
  reviewRound?: number
  /** 本轮进入待验收的锚点（= 进入 review 的 statusEnteredAt）。 */
  reviewEnteredAt?: number
}

/** taskId → 已读记录。 */
export type BoardReadMap = Readonly<Record<string, BoardTaskReadRecord>>

export interface ConfigRecord {
  v: 1
  commander: CommanderConfig
  jev: JevConfig
  board: {
    archiveAfterDays: number
    syncUserEdits: boolean
    /** 新建依赖（指挥官建卡 / 补边）使用的默认放行档位；缺省 done（旧配置兼容）。 */
    dependencyDefaultMode?: DependencyDefaultMode
  }
  /** v0.2.15：会话读取缓存/预热配置；缺省走 resolveSessionCacheConfig(undefined)。 */
  sessionCache?: SessionCacheConfig
  /** 回复注入截断预算；缺省 = 8192（旧配置兼容）。 */
  injection?: InjectionConfig
  /** 看板待验收已读表；缺省 = 空表（旧配置兼容）。 */
  boardRead?: BoardReadMap
  ui: {
    theme: 'follow' | 'light' | 'dark'
    /** 旧版角落入口位置（自由拖动出现前）；无 entryPos 时作为默认角落。 */
    entryPosition: 'br' | 'bl'
    /** 浮窗是否显示；缺省视为开启（旧配置没有该字段）。 */
    entryEnabled?: boolean
    /** 浮窗中心点（视口归一化 0..1）；缺省/null = 按 entryPosition 落在默认角落。 */
    entryPos?: { x: number; y: number } | null
    /** 是否启用 macOS 原生壳（缺省视为开启；旧配置没有该字段）。 */
    nativeShell?: boolean
    /** 浮球执行态动效（缺省 f；旧配置没有该字段）。 */
    orbActivity?: 'off' | 'f'
    /** queued 是否计入卫星数（缺省 false）。 */
    orbIncludeQueued?: boolean
    hotkey: string
  }
  updatedAt: number
}

/** 工作区固定权限模式：DSH permission preset 的三个名字；字段缺省 = 不设置（沿用宿主默认）。 */
export const WORKSPACE_PERMISSION_PRESETS = ['read-only', 'workspace-write', 'danger-full-access'] as const
export type WorkspacePermissionPreset = (typeof WORKSPACE_PERMISSION_PRESETS)[number]

export interface WorkspaceRecord {
  v: 1
  id: string
  name: string
  path: string
  allowed: boolean
  summary: string
  summarySource: 'manual' | 'model'
  summaryUpdatedAt?: number
  /** 仅 mode=new 派发时写入新会话的权限预设；缺省 = 不调用 set，沿用宿主默认。 */
  permissionPreset?: WorkspacePermissionPreset
  capabilityPolicy: {
    mode: 'inherit' | 'auto'
    lastSelection?: {
      status: 'applied' | 'fallback' | 'failed'
      enabled: string[]
      disabled: string[]
      durationMs?: number
      reason?: string
      at: number
    }
  }
}

export interface AcceptanceItem {
  id: string
  text: string
  verify?: string
  evidence?: string
  source: 'commander'
  derivedFrom?: { sessionId: string; seq: number }
  state: 'evidence_present' | 'insufficient'
}

export type ReportMaterialKind = 'link' | 'file' | 'image'
export type ReportMaterialSource = 'commander' | 'presented' | 'session'
export type ReportMaterialState = 'ok' | 'missing' | 'too_large' | 'unsupported' | 'unverified'

/** 报告级「依据与材料」：只存元数据/路径/URL，不存文件内容。 */
export interface ReportMaterial {
  id: string
  kind: ReportMaterialKind
  title: string
  /** link / 远程图片：http(s)。 */
  url?: string
  /** file / 本地图片：Host 校验后的绝对路径。 */
  path?: string
  description?: string
  source: ReportMaterialSource
  /** 可选：关联的验收项 id（方案 A 只用于 chips/筛选，不做逐项材料表）。 */
  acceptanceIds?: string[]
  derivedFrom?: { sessionId: string; seq: number }
  state: ReportMaterialState
  meta?: { mime?: string; bytes?: number }
}

export interface AcceptanceRound {
  round: number
  at: number
  items: AcceptanceItem[]
  reportSummary?: ReportSummary
  /** 本轮报告的材料；续派归档时随报告一起进历史。 */
  materials?: ReportMaterial[]
}

export interface PendingInstruction {
  text: string
  at: number
  source: 'rework'
}

/** 验收交接说明：人/指挥官验收时写下的结论，供下游派发时的 prompt 引用。 */
export interface AcceptNote {
  text: string
  at: number
  /** 验收发生的轮次；旧记录缺省。 */
  round?: number
}

/**
 * 派发时选中的能力项快照（DSH capability-settings `jev.rank` 的 kind/source 等字段）。
 * 加法字段：旧记录没有该数组，Client 只按 `enabled` 名称列表降级（不按名字猜类型/来源）。
 */
export interface CapabilityEnabledItem {
  /** rank item.id（`cap_…`）。 */
  id: string
  /** rank item.name（MCP 为净化后的 serverName）。 */
  name: string
  /** 能力种类；`tool` = Plugin（DSH 的 Tools 插件单元，展示层映射）。 */
  kind: 'skill' | 'mcp' | 'tool'
  source?: 'project' | 'global' | 'external'
  origin?: string
  channel?: string
  hostInjected?: boolean
  toolCount?: number
}

export interface CapabilityPlan {
  policy: 'inherit' | 'auto'
  executor: 'capability-panel'
  status: 'inherited' | 'applied' | 'fallback' | 'failed'
  enabled: string[]
  disabled: string[]
  /** 选中项的 kind/source 快照（仅成功 applied 时写入；旧记录缺省）。 */
  enabledItems?: CapabilityEnabledItem[]
  /** apply 实际关闭的可应用能力数量（apply 只回计数，不回名称）。 */
  disabledCount?: number
  /** rank 里 applicable=false 的数量（基础/安全/宿主注入，不可关闭）。 */
  unclosableCount?: number
  durationMs?: number
  reason?: string
  /** true = 判定/应用失败后回退工作区默认能力（不增不减），看板/工具必须可见。 */
  degraded?: boolean
  /** 失败发生在哪一跳；仅 degraded 时有意义。 */
  failedStage?: 'rank' | 'apply'
  /** 失败那一跳的总尝试次数（含首次；最多 3）。 */
  attempts?: number
  errorCode?: string
  /** 脱敏/截断后的错误摘要（≤300 字）。 */
  errorSummary?: string
  at: number
}

/** 审计事件的操作者；旧记录缺省，客户端按文案回退推断。 */
export type TaskTimelineActor = 'user' | 'commander' | 'host'

/** 任务卡通用评论 / 指挥官回复（独立持久化，不进有界 timeline）。 */
export type TaskCommentAuthor = 'user' | 'commander'
export interface TaskComment {
  id: string
  author: TaskCommentAuthor
  text: string
  at: number
  round: number
  requestId: string
  /** 回复目标：必须指向本任务的一条顶层用户评论。 */
  parentId?: string
  commanderSessionId?: string
  /** 评论写入后成功注入指挥官的时间；缺省表示已落库但尚未唤醒。 */
  notifiedAt?: number
  /** 评论当时的任务状态（仅上下文/审计展示，不参与状态机）。 */
  status?: TaskStatus
}

/** 一次改动的字段差异（before/after 原样落库；客户端负责本地化展示）。 */
export interface TaskTimelineChange {
  field: string
  before?: unknown
  after?: unknown
}

export interface TaskTimelineItem {
  at: number
  type: 'created' | 'dispatch' | 'session_stop' | 'report' | 'status' | 'user_edit' | 'accept' | 'rework' | 'continue' | 'continue_request'
    | 'edit' | 'set_dependencies' | 'block' | 'recover' | 'cancel' | 'gate' | 'comment' | 'comment_reply'
  text: string
  /** 操作者：人 / 指挥官 / Host。审计展示用，不参与状态机。 */
  actor?: TaskTimelineActor
  /** 结构化差异；有值时客户端优先按字段渲染 before → after。 */
  changes?: TaskTimelineChange[]
  /** set_dependencies 的增删对象（taskId；文案里另带标题）。 */
  deps?: { added?: string[]; removed?: string[] }
  /** block/recover 的原因。 */
  reason?: string
  sessionId?: string
  seq?: number
  /** 所属轮次；旧记录缺省按 1 或由客户端按上下文推断。 */
  round?: number
  /** 评论投影的来源 id；replyTo 指向顶层评论 id。 */
  commentId?: string
  replyTo?: string
}

/**
 * 待验收卡「结论关键词」：由指挥官在 commander_task_report 里连同报告一起产出并落库。
 * tone 四档由指挥官决定（用户 2026-12-24 拍板 A）：positive / neutral / warn / risk。
 */
export type ConclusionTone = 'positive' | 'neutral' | 'warn' | 'risk'
export const CONCLUSION_TONES: readonly ConclusionTone[] = ['positive', 'neutral', 'warn', 'risk']
export interface ConclusionTag {
  text: string
  tone: ConclusionTone
}

/** commander_task_report 的 summary 原件（ARCHITECTURE §4.2）：原文 + 本次整理时间 + 结论关键词。 */
export interface ReportSummary {
  text: string
  at: number
  round?: number
  /**
   * 本轮报告的结论关键词（≤5 个、每条 ≤16 字）；旧记录缺省 → 看板不显示关键词。
   * 挂在 reportSummary 上：下一轮 dispatch 随摘要归档进 acceptanceHistory、当前轮清空（既有生命周期）。
   */
  conclusionTags?: ConclusionTag[]
}

/** 本轮 report 的 outcome；只有 delivered 开 report 档闸门。 */
export type ReportOutcome = 'delivered' | 'partial' | 'blocked' | 'no_progress'

/** 2026-12-09：回合结束自动进 review 后、commander_task_report 尚未到达时的「待报」标记（review 子态）。 */
export interface ReportPending {
  since: number
  /** 结束回合的工作会话；用于展示/tooltip，不作为清除条件。 */
  sessionId?: string
}

/** 2026-12-29：可恢复异常回合结束后的「恢复中」子态（running 子态，不是第 10 个状态）。
 *  auto-continue 负责异常续跑；只有它接管并正常收尾、或 watchdog 判定未接管后才离开 running。 */
export interface AwaitingAutoContinue {
  /** 本轮可恢复 turn/end 的时间（每次新异常结束刷新）。 */
  since: number
  /** 工作会话 id。 */
  sessionId: string
  /** 异常结束的 turn 编号（有则带）。 */
  turn?: number
  /** 归类原因（用于展示/通知；不是 DSH 原始 reason 的逐字复制）。 */
  reason?: 'error' | 'max-tokens' | 'no-visible-output' | 'silent'
  /** 观察到 auto-continue 的 inbox source 插入/认领的时间（同轮恢复，不增 round）。 */
  claimedAt?: number
}

/** 每轮回报锚点：轮次 → 指挥官会话里那条注入消息（messageId / turn / seq）。 */
export type TaskRoundAnchorKind = 'report' | 'continue'

export interface TaskRoundAnchor {
  /** report = 任务回报注入；continue = 同轮续派请求注入（无回报时的降级定位目标）。 */
  kind: TaskRoundAnchorKind
  round: number
  commanderSessionId: string
  /** DSH user/message 的 data.id；Client 用它拼 data-chat-node-key 定位。 */
  messageId?: string
  turnId?: number
  seq?: number
  requestId?: string
  at: number
}

/** 每任务最多保留的轮次锚点数（加法字段，旧记录缺省）。 */
export const ROUND_ANCHOR_MAX = 30

export interface TaskRecord {
  v: 1
  id: string
  title: string
  goal: string
  /** 2026-12-07：单值「需求/主题」归属名；缺省=未设置，旧任务不回填。 */
  requirement?: string
  status: TaskStatus
  workspaceId: string
  priority: Priority
  commandId: string
  dispatchId?: string
  assignments: string[]
  primarySessionId?: string
  acceptance: AcceptanceItem[]
  /** 当前轮次；缺省 1。只是序号，不承载任务状态。 */
  round?: number
  /** 最近一次验收的交接说明/结论（人验收或指挥官验收时写入；仅在有下游时可能非空）。 */
  acceptNote?: AcceptNote
  /** 最近一次验收由谁完成：人（看板）或指挥官（工具）；旧记录缺省视为人。 */
  acceptedBy?: 'user' | 'commander'
  /** 历史轮次的验收（最近 5 轮）；当前轮验收始终在 `acceptance`。 */
  acceptanceHistory?: AcceptanceRound[]
  /**
   * 2026-12-25：轮次 → 指挥官会话消息锚点（加法字段；旧记录缺省）。
   * 回报注入成功后由 Host 从指挥官会话 user/message 事件记录；不参与状态机，不改验收/审批。
   */
  roundAnchors?: TaskRoundAnchor[]
  /** 看板「继续派发」批注；下一次 commander_task_dispatch 成功后删除。 */
  pendingInstruction?: PendingInstruction
  /** 任务卡通用评论 / 指挥官回复（独立数组，不受 timeline 100 条折叠影响）。 */
  comments?: TaskComment[]
  /** 本任务派发过的全部工作区（去重，按首次出现顺序）。 */
  workspaceIds?: string[]
  /** 最近一次 commander_task_report 的 summary 原文（来自工作会话最后回复；看板抽屉展示）。 */
  reportSummary?: ReportSummary
  /** 当前轮最近一次 commander_task_report 的材料（方案 A：报告级统一材料区）。 */
  reportMaterials?: ReportMaterial[]
  /** 工作会话回合结束自动进 review、报告未整理时的「待报」标记；report/离开 review 时清除。 */
  reportPending?: ReportPending
  /** 回合异常结束、等待 auto-continue 同轮续跑时的「恢复中」子态（仅 running 有效；离开 running 清除）。 */
  awaitingAutoContinue?: AwaitingAutoContinue
  /** 指挥官在 draft/派发前落库的能力需求建议；spawn 一律以最新值为准。 */
  capabilityNeeds?: string[]
  capabilities?: CapabilityPlan
  progress?: { label: string; pct?: number; at: number }
  block?: { reason: string; code?: string; since: number }
  /** 依赖的任务 id；按 unlock 档位门控。≤20，禁止自依赖/重复/环。 */
  dependsOn?: string[]
  /**
   * 逐边放行档位（键必须是 dependsOn 子集；缺省键 = 'done'）：
   * done = 上游人验收后放行；report = 上游报告整理完（delivered）即放行。只人可改。
   */
  unlock?: Record<string, 'done' | 'report'>
  /** 本轮最近一次 report 的 outcome（delivered 才开 report 档；旧数据缺省见 gating 兼容）。 */
  reportOutcome?: ReportOutcome
  /** 已补投过的 [task-handoff] 交接材料键；持久化去重，Host 重启不重复补投。 */
  handoffSeen?: string[]
  /** 最近一次成功投递 [task-unblocked] 的时间；仅提醒去重，不是就绪真相。已开工下游的 [task-handoff] 不写此字段。 */
  dependencyNotifiedAt?: number
  /**
   * 进入当前状态的时间（每次状态迁移写入；看板列内排序键）。
   * reportPending/未读等 review 子态变化、标题/优先级编辑都不写它；旧记录由启动回填写入。
   */
  statusEnteredAt?: number
  /** archive 时的原状态；restore 按它回退（缺省回 draft）。 */
  archivedFrom?: TaskStatus
  /** cancel 时的原状态；restore 按它回退（queued/running/blocked 与历史缺省回 draft）。 */
  cancelledFrom?: TaskStatus
  timeline: TaskTimelineItem[]
  version: number
  createdAt: number
  updatedAt: number
  lastActivityAt: number
  archivedAt?: number
}

/**
 * 任务依赖 / 变更广播的轻量事实（不含 timeline 与 acceptance/reportMaterials 等大字段）。
 * 与 TaskRecord 兼容（TaskRecord 可直接当事实用）；只用于只读派生，不写回存储。
 */
export type TaskDependencyFact = Pick<
  TaskRecord,
  'id' | 'title' | 'status' | 'dependsOn' | 'unlock' | 'archivedFrom' | 'reportPending' | 'reportOutcome' | 'reportSummary' | 'primarySessionId'
>

export interface DispatchCandidate {
  workspaceId?: string
  sessionId?: string
  mode?: 'new' | 'attach'
  score?: number
  [key: string]: unknown
}

export interface DispatchRecord {
  v: 1
  id: string
  taskId: string
  createdAt: number
  prefilter: { workspaceIds: string[]; sessionIds: string[]; scores: Record<string, number>; truncated: boolean }
  candidates: DispatchCandidate[]
  modelSuggestion: string
  jev: {
    provider: string
    endpoint: string
    model: string
    requestId: string
    latencyMs: number
    ok: boolean
    /** I3：显式 new 只跑了工作区段（旧记录缺省 false）。 */
    workspaceOnly?: boolean
    error?: { code: string; message: string }
    answers?: {
      workspace?: { choice: string; probabilities: Record<string, number>; confidence: number }
      session?: { choice: string; probabilities: Record<string, number>; confidence: number }
    }
    pMax?: number
    concentration?: number
    usage?: { input_tokens: number; output_tokens: number }
  }
  outcome: 'auto' | 'confirmed' | 'overridden' | 'cancelled' | 'jev_unavailable' | 'rejected'
  finalTarget?: { workspaceId: string; mode: 'new' | 'attach'; sessionId?: string }
  confirmedBy?: 'user'
  reason?: string
  /** 本任务第几轮；旧记录缺省 1。 */
  round?: number
  kind?: 'initial' | 'continue'
  /** 实际发给工作会话的消息原文（= commander_task_dispatch.prompt，Host 原样投递、零拼接零截断）。 */
  brief?: string
  /**
   * 本轮投递给 sessionController.prompt 的 requestId；旧记录缺省。
   * 工作会话的 `user/message.source.rpcId` 会原样带上它，用于同一会话多任务时按 turn 精确归属。
   */
  requestId?: string
  /** 新建工作会话的标题（仅 mode=new 且指挥官传了 sessionTitle 时存在；attach 永不写）。 */
  sessionTitle?: string
  /** 触发本轮派发的用户原话。 */
  userRequest?: { text: string; at: number; source: 'chat' | 'board' }
}

export type SessionLinkStatus = 'queued' | 'running' | 'idle' | 'missing' | 'retired'

export interface SessionLinkRecord {
  v: 1
  sessionId: string
  workspaceId: string
  taskId: string
  role: 'work' | 'commander'
  mode: 'new' | 'attach'
  createdAt: number
  lastInjected?: { turnId: string; seq: number; at: number }
  /** 本 link 对应的任务轮次；缺省 1。旧轮 link 不再参与状态跟踪/注入。 */
  round?: number
  /** R1：retired = 被轮换退役（会话保留、可绑回）；missing = 会话不可恢复。 */
  status: SessionLinkStatus
  /** R1：仅 role='commander'；第几任。 */
  generation?: number
  /** R1：仅 retired 记录。 */
  retiredAt?: number
}

export interface BoardEditRecord {
  v: 1
  id: string
  taskId: string
  field: string
  before: unknown
  after: unknown
  actor: 'user'
  at: number
  injectedAt?: number
  injectionKey?: string
}

// ---------------------------------------------------------------- 校验工具
export type Validator<T> = (value: unknown) => boolean

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isString = (value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): value is string =>
  typeof value === 'string' && value.length >= min && value.length <= max
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value)
const isBool = (value: unknown): value is boolean => typeof value === 'boolean'
const isEnum = <T extends string>(values: readonly T[]) => (value: unknown): value is T => typeof value === 'string' && (values as readonly string[]).includes(value)
const isArrayOf = <T>(validator: Validator<T>) => (value: unknown): value is T[] => Array.isArray(value) && value.every((item) => validator(item))
const isOptional = <T>(validator: Validator<T>) => (value: unknown): boolean => value === undefined || validator(value)

/** 手写校验器 → storageDomain 需要的 valueSchema 形状（只用 parse；见 storage-domain DomainTableSpec）。 */
export interface ValueSchemaLike<T> {
  parse(value: unknown): T
  safeParse(value: unknown): { success: true; data: T } | { success: false; error: { message: string } }
}

export function createValueSchema<T>(validator: Validator<T>, tableName: string): ValueSchemaLike<T> {
  const parse = (value: unknown): T => {
    if (!validator(value)) throw new Error(`invalid-record: table '${tableName}' record failed validation`)
    return value as T
  }
  return {
    parse,
    safeParse(value: unknown) {
      try {
        return { success: true as const, data: parse(value) }
      } catch (error) {
        return { success: false as const, error: { message: String((error as Error)?.message ?? error) } }
      }
    },
  }
}

// ---------------------------------------------------------------- 记录校验
export const isModelRef: Validator<ModelRef> = (value) =>
  // 未绑定/首次启动时 model 允许空串（config.singleton 默认记录）；非空上限仍校验。
  isObject(value) && isString(value.provider, 0, 64) && isString(value.model, 0, 128) && isOptional(isString)(value.reasoningEffort)

export const isRotationConfig: Validator<RotationConfig> = (value) =>
  isObject(value) &&
  isBool(value.enabled) &&
  isInt(value.periodDays) && value.periodDays >= ROTATION_PERIOD_MIN_DAYS && value.periodDays <= ROTATION_PERIOD_MAX_DAYS &&
  isBool(value.includeUserTail) &&
  (value.contextThresholdEnabled === undefined || isBool(value.contextThresholdEnabled)) &&
  (value.contextThresholdPct === undefined
    || (isInt(value.contextThresholdPct)
      && value.contextThresholdPct >= ROTATION_CONTEXT_THRESHOLD_MIN_PCT
      && value.contextThresholdPct <= ROTATION_CONTEXT_THRESHOLD_MAX_PCT)) &&
  (value.generation === undefined || (isInt(value.generation) && value.generation >= 1)) &&
  (value.generationStartedAt === undefined || (isNumber(value.generationStartedAt) && value.generationStartedAt >= 0))

export const isCommanderConfig: Validator<CommanderConfig> = (value) =>
  isObject(value) &&
  isString(value.workspaceId) &&
  isString(value.workspacePath) &&
  isString(value.sessionId) &&
  isModelRef(value.model) &&
  isOptional(isString)(value.agentPreset) &&
  (value.rotation === undefined || isRotationConfig(value.rotation))

export const isJevConfig: Validator<JevConfig> = (value) =>
  isObject(value) &&
  isEnum(['typesafe', 'custom'] as const)(value.provider) &&
  isString(value.endpoint, 1, 512) &&
  isString(value.model, 1, 64) &&
  isEnum(['env', 'credential'] as const)(value.keySource) &&
  isString(value.envVar) &&
  (value.workspaceThreshold === undefined || (isNumber(value.workspaceThreshold) && value.workspaceThreshold >= JEVA_THRESHOLD_MIN && value.workspaceThreshold <= JEVA_THRESHOLD_MAX)) &&
  (value.sessionThreshold === undefined || (isNumber(value.sessionThreshold) && value.sessionThreshold >= JEVA_THRESHOLD_MIN && value.sessionThreshold <= JEVA_THRESHOLD_MAX)) &&
  (value.threshold === undefined || (isNumber(value.threshold) && value.threshold >= JEVA_THRESHOLD_MIN && value.threshold <= JEVA_THRESHOLD_MAX)) &&
  isInt(value.timeoutMs) &&
  value.timeoutMs >= JEV_TIMEOUT_MIN &&
  value.timeoutMs <= JEV_TIMEOUT_MAX &&
  isEnum(['pause_and_ask', 'use_model'] as const)(value.onTimeout) &&
  (value.autoDispatch === undefined || isBool(value.autoDispatch)) &&
  (value.confirmTimeoutMinutes === undefined ||
    (isInt(value.confirmTimeoutMinutes) &&
      value.confirmTimeoutMinutes >= DISPATCH_CONFIRM_TIMEOUT_MINUTES_MIN &&
      value.confirmTimeoutMinutes <= DISPATCH_CONFIRM_TIMEOUT_MINUTES_MAX))

export const isSessionCacheConfig: Validator<SessionCacheConfig> = (value) =>
  isObject(value) &&
  (value.enabled === undefined || isBool(value.enabled)) &&
  (value.ttlMs === undefined || isInt(value.ttlMs)) &&
  (value.maxUses === undefined || isInt(value.maxUses)) &&
  (value.maxEntries === undefined || isInt(value.maxEntries)) &&
  (value.maxBytes === undefined || isInt(value.maxBytes)) &&
  (value.prewarmEnabled === undefined || isBool(value.prewarmEnabled)) &&
  (value.prewarmDelayMs === undefined || isInt(value.prewarmDelayMs)) &&
  (value.prewarmTopN === undefined || isInt(value.prewarmTopN)) &&
  (value.prewarmScope === undefined || value.prewarmScope === 'topN' || value.prewarmScope === 'all') &&
  (value.prewarmConcurrency === undefined || isInt(value.prewarmConcurrency)) &&
  (value.prewarmBudgetMs === undefined || isInt(value.prewarmBudgetMs))

export const isInjectionConfig: Validator<InjectionConfig> = (value) =>
  isObject(value) &&
  (value.maxChars === undefined ||
    (isInt(value.maxChars) &&
      value.maxChars >= INJECTION_TEXT_MAX_MIN &&
      value.maxChars <= INJECTION_TEXT_MAX_LIMIT))

export const isBoardTaskReadRecord: Validator<BoardTaskReadRecord> = (value) =>
  isObject(value) &&
  (value.lastSeenAt === undefined || isNumber(value.lastSeenAt)) &&
  (value.reviewRound === undefined || isInt(value.reviewRound)) &&
  (value.reviewEnteredAt === undefined || isNumber(value.reviewEnteredAt))

export const isBoardReadMap: Validator<BoardReadMap> = (value) =>
  isObject(value) &&
  Object.entries(value).every(([taskId, row]) => taskId !== '' && isBoardTaskReadRecord(row))

export const isConfigRecord: Validator<ConfigRecord> = (value) =>
  isObject(value) &&
  value.v === 1 &&
  isCommanderConfig(value.commander) &&
  isJevConfig(value.jev) &&
  (value.sessionCache === undefined || isSessionCacheConfig(value.sessionCache)) &&
  (value.injection === undefined || isInjectionConfig(value.injection)) &&
  (value.boardRead === undefined || isBoardReadMap(value.boardRead)) &&
  isObject(value.board) &&
  isInt(value.board.archiveAfterDays) &&
  isBool(value.board.syncUserEdits) &&
  (value.board.dependencyDefaultMode === undefined || isEnum(['done', 'report'] as const)(value.board.dependencyDefaultMode)) &&
  isObject(value.ui) &&
  isEnum(['follow', 'light', 'dark'] as const)(value.ui.theme) &&
  isEnum(['br', 'bl'] as const)(value.ui.entryPosition) &&
  (value.ui.entryEnabled === undefined || isBool(value.ui.entryEnabled)) &&
  (value.ui.nativeShell === undefined || isBool(value.ui.nativeShell)) &&
  (value.ui.orbActivity === undefined || isEnum(['off', 'f'] as const)(value.ui.orbActivity)) &&
  (value.ui.orbIncludeQueued === undefined || isBool(value.ui.orbIncludeQueued)) &&
  (value.ui.entryPos === undefined || value.ui.entryPos === null || (
    isObject(value.ui.entryPos) &&
    isNumber(value.ui.entryPos.x) && value.ui.entryPos.x >= 0 && value.ui.entryPos.x <= 1 &&
    isNumber(value.ui.entryPos.y) && value.ui.entryPos.y >= 0 && value.ui.entryPos.y <= 1
  )) &&
  isString(value.ui.hotkey) &&
  isNumber(value.updatedAt)

export const isWorkspaceRecord: Validator<WorkspaceRecord> = (value) =>
  isObject(value) &&
  value.v === 1 &&
  isString(value.id, 1, 128) &&
  isString(value.name) &&
  isString(value.path) &&
  isBool(value.allowed) &&
  isString(value.summary, 0, 500) &&
  isEnum(['manual', 'model'] as const)(value.summarySource) &&
  isOptional(isNumber)(value.summaryUpdatedAt) &&
  isOptional(isEnum(WORKSPACE_PERMISSION_PRESETS))(value.permissionPreset) &&
  isObject(value.capabilityPolicy) &&
  isEnum(['inherit', 'auto'] as const)(value.capabilityPolicy.mode) &&
  isOptional(isObject)(value.capabilityPolicy.lastSelection)

export const isAcceptanceItem: Validator<AcceptanceItem> = (value) =>
  isObject(value) &&
  isString(value.id) &&
  isString(value.text) &&
  isOptional(isString)(value.verify) &&
  isOptional(isString)(value.evidence) &&
  value.source === 'commander' &&
  isOptional(isObject)(value.derivedFrom) &&
  isEnum(['evidence_present', 'insufficient'] as const)(value.state)

export const isTimelineChange: Validator<TaskTimelineChange> = (value) =>
  isObject(value) && isString(value.field, 1, 64)

export const isTimelineItem: Validator<TaskTimelineItem> = (value) =>
  isObject(value) &&
  isNumber(value.at) &&
  isEnum([
    'created', 'dispatch', 'session_stop', 'report', 'status', 'user_edit', 'accept', 'rework', 'continue', 'continue_request',
    'edit', 'set_dependencies', 'block', 'recover', 'cancel', 'gate', 'comment', 'comment_reply',
  ] as const)(value.type) &&
  isString(value.text) &&
  isOptional(isEnum(['user', 'commander', 'host'] as const))(value.actor) &&
  isOptional(isArrayOf(isTimelineChange))(value.changes) &&
  isOptional((v) => isObject(v)
    && isOptional(isArrayOf(isString))(v.added)
    && isOptional(isArrayOf(isString))(v.removed))(value.deps) &&
  isOptional(isString)(value.reason) &&
  isOptional(isString)(value.sessionId) &&
  isOptional(isNumber)(value.seq) &&
  (value.round === undefined || (isInt(value.round) && value.round >= 1)) &&
  isOptional(isString)(value.commentId) &&
  isOptional(isString)(value.replyTo)

export const isTaskComment: Validator<TaskComment> = (value) =>
  isObject(value) &&
  isString(value.id, 1, 80) &&
  (value.author === 'user' || value.author === 'commander') &&
  isString(value.text, 1, TASK_COMMENT_MAX) &&
  isNumber(value.at) &&
  isInt(value.round) && value.round >= 1 &&
  isString(value.requestId, 1, 64) &&
  isOptional(isString)(value.parentId) &&
  isOptional(isString)(value.commanderSessionId) &&
  isOptional(isNumber)(value.notifiedAt) &&
  isOptional(isEnum(TASK_STATUSES))(value.status)

export const isCapabilityEnabledItem: Validator<CapabilityEnabledItem> = (value) =>
  isObject(value) &&
  isString(value.id, 1) &&
  isString(value.name, 1) &&
  isEnum(['skill', 'mcp', 'tool'] as const)(value.kind) &&
  isOptional(isEnum(['project', 'global', 'external'] as const))(value.source) &&
  isOptional(isString)(value.origin) &&
  isOptional(isString)(value.channel) &&
  isOptional(isBool)(value.hostInjected) &&
  isOptional((toolCount: unknown) => isNumber(toolCount) && toolCount >= 0)(value.toolCount)

export const isCapabilityPlan: Validator<CapabilityPlan> = (value) =>
  isObject(value) &&
  isEnum(['inherit', 'auto'] as const)(value.policy) &&
  value.executor === 'capability-panel' &&
  isEnum(['inherited', 'applied', 'fallback', 'failed'] as const)(value.status) &&
  isArrayOf(isString)(value.enabled) &&
  isArrayOf(isString)(value.disabled) &&
  isOptional(isArrayOf(isCapabilityEnabledItem))(value.enabledItems) &&
  isOptional(isInt)(value.disabledCount) &&
  isOptional(isInt)(value.unclosableCount) &&
  isOptional(isNumber)(value.durationMs) &&
  isOptional(isString)(value.reason) &&
  isOptional(isBool)(value.degraded) &&
  isOptional(isEnum(['rank', 'apply'] as const))(value.failedStage) &&
  isOptional(isInt)(value.attempts) &&
  isOptional(isString)(value.errorCode) &&
  isOptional(isString)(value.errorSummary) &&
  isNumber(value.at)

export const isConclusionTag: Validator<ConclusionTag> = (value) =>
  isObject(value) &&
  isString(value.text, 1, CONCLUSION_TAG_TEXT_MAX) &&
  isEnum(CONCLUSION_TONES)(value.tone)

export const isReportSummary: Validator<ReportSummary> = (value) =>
  isObject(value) &&
  isString(value.text, 0, REPORT_SUMMARY_MAX) &&
  isNumber(value.at) &&
  (value.round === undefined || (isInt(value.round) && value.round >= 1)) &&
  (value.conclusionTags === undefined ||
    (isArrayOf(isConclusionTag)(value.conclusionTags) && value.conclusionTags.length <= CONCLUSION_TAGS_MAX))

const isHttpUrl = (value: unknown): value is string =>
  typeof value === 'string' && /^https?:\/\//i.test(value) && !/[\u0000-\u001f]/.test(value)

const isMaterialMeta = (value: unknown): boolean =>
  isObject(value) &&
  isOptional((mime: unknown) => typeof mime === 'string' && mime.length <= 128)(value.mime) &&
  isOptional(isNumber)(value.bytes)

export const isReportMaterial: Validator<ReportMaterial> = (value) => {
  if (!isObject(value)) return false
  const kind = value.kind
  if (kind !== 'link' && kind !== 'file' && kind !== 'image') return false
  const hasUrl = value.url !== undefined
  const hasPath = value.path !== undefined
  const kindShape = kind === 'link'
    ? hasUrl && !hasPath && isHttpUrl(value.url)
    : kind === 'file'
      ? hasPath && !hasUrl
      : (hasUrl && !hasPath && isHttpUrl(value.url)) || (!hasUrl && hasPath)
  return kindShape &&
    isString(value.id) &&
    isString(value.title, 1, REPORT_MATERIAL_TITLE_MAX) &&
    isOptional((url: unknown) => isString(url, 1, REPORT_MATERIAL_URL_MAX) && isHttpUrl(url))(value.url) &&
    isOptional((path: unknown) => isString(path, 1, REPORT_MATERIAL_PATH_MAX))(value.path) &&
    isOptional((description: unknown) => isString(description, 0, REPORT_MATERIAL_DESCRIPTION_MAX))(value.description) &&
    isEnum(['commander', 'presented', 'session'] as const)(value.source) &&
    isOptional(isArrayOf(isString))(value.acceptanceIds) &&
    isOptional(isObject)(value.derivedFrom) &&
    isEnum(['ok', 'missing', 'too_large', 'unsupported', 'unverified'] as const)(value.state) &&
    isOptional(isMaterialMeta)(value.meta)
}

export const isUnlockMap: Validator<Record<string, 'done' | 'report'>> = (value) => {
  if (!isObject(value)) return false
  const entries = Object.entries(value)
  if (entries.length > 5) return false
  return entries.every(([key, mode]) =>
    key.trim() !== '' && key.length <= 200 && (mode === 'done' || mode === 'report'))
}

export const isReportPending: Validator<ReportPending> = (value) =>
  isObject(value) &&
  isNumber(value.since) &&
  isOptional(isString)(value.sessionId)

export const isAwaitingAutoContinue: Validator<AwaitingAutoContinue> = (value) =>
  isObject(value) &&
  isNumber(value.since) &&
  isString(value.sessionId) &&
  (value.turn === undefined || isNumber(value.turn)) &&
  (value.reason === undefined || isEnum(['error', 'max-tokens', 'no-visible-output', 'silent'] as const)(value.reason)) &&
  (value.claimedAt === undefined || isNumber(value.claimedAt))

export const isTaskRoundAnchor: Validator<TaskRoundAnchor> = (value) =>
  isObject(value) &&
  (value.kind === 'report' || value.kind === 'continue') &&
  isInt(value.round) &&
  value.round >= 1 &&
  isString(value.commanderSessionId, 1, 200) &&
  isOptional(isString)(value.messageId) &&
  isOptional((item: unknown) => isInt(item) && item >= 0)(value.turnId) &&
  isOptional((item: unknown) => isInt(item) && item >= 0)(value.seq) &&
  isOptional(isString)(value.requestId) &&
  isNumber(value.at)

export const isAcceptanceRound: Validator<AcceptanceRound> = (value) =>
  isObject(value) &&
  isInt(value.round) &&
  value.round >= 1 &&
  isNumber(value.at) &&
  isArrayOf(isAcceptanceItem)(value.items) &&
  isOptional(isReportSummary)(value.reportSummary) &&
  isOptional(isArrayOf(isReportMaterial))(value.materials)

export const isPendingInstruction: Validator<PendingInstruction> = (value) =>
  isObject(value) &&
  isString(value.text, 0, REWORK_COMMENT_MAX) &&
  isNumber(value.at) &&
  value.source === 'rework'

export const isAcceptNote: Validator<AcceptNote> = (value) =>
  isObject(value) &&
  isString(value.text, 1, REWORK_COMMENT_MAX) &&
  isNumber(value.at) &&
  (value.round === undefined || (isInt(value.round) && value.round >= 1))

/** dependsOn：≤20 个非空 id、无重复、无自依赖（环由 Host 的依赖校验器检测）。 */
export function isDependsOn(value: unknown, selfId?: string): value is string[] {
  if (!Array.isArray(value) || value.length > DEPENDS_ON_MAX) return false
  const seen = new Set<string>()
  for (const item of value) {
    if (typeof item !== 'string' || item.trim() === '') return false
    if (seen.has(item)) return false
    if (item === selfId) return false
    seen.add(item)
  }
  return true
}

export const isTaskRecord: Validator<TaskRecord> = (value) =>
  isObject(value) &&
  value.v === 1 &&
  isString(value.id) &&
  isString(value.title) &&
  isString(value.goal) &&
  (value.requirement === undefined || isString(value.requirement, 1, REQUIREMENT_MAX)) &&
  isEnum(TASK_STATUSES)(value.status) &&
  isString(value.workspaceId) &&
  isEnum(PRIORITIES)(value.priority) &&
  isString(value.commandId) &&
  isOptional(isString)(value.dispatchId) &&
  isArrayOf(isString)(value.assignments) &&
  isOptional(isString)(value.primarySessionId) &&
  isArrayOf(isAcceptanceItem)(value.acceptance) &&
  (value.round === undefined || (isInt(value.round) && value.round >= 1)) &&
  isOptional(isAcceptNote)(value.acceptNote) &&
  (value.acceptedBy === undefined || value.acceptedBy === 'user' || value.acceptedBy === 'commander') &&
  isOptional(isArrayOf(isAcceptanceRound))(value.acceptanceHistory) &&
  isOptional((item: unknown) => isArrayOf(isTaskRoundAnchor)(item) && (item as unknown[]).length <= ROUND_ANCHOR_MAX)(value.roundAnchors) &&
  isOptional(isPendingInstruction)(value.pendingInstruction) &&
  isOptional(isArrayOf(isTaskComment))(value.comments) &&
  isOptional(isArrayOf(isString))(value.workspaceIds) &&
  isOptional(isReportSummary)(value.reportSummary) &&
  isOptional(isArrayOf(isReportMaterial))(value.reportMaterials) &&
  isOptional(isReportPending)(value.reportPending) &&
  isOptional(isAwaitingAutoContinue)(value.awaitingAutoContinue) &&
  (value.capabilityNeeds === undefined || (isArrayOf(isString)(value.capabilityNeeds) && value.capabilityNeeds.length <= 10)) &&
  isOptional(isCapabilityPlan)(value.capabilities) &&
  isOptional(isObject)(value.progress) &&
  isOptional(isObject)(value.block) &&
  (value.dependsOn === undefined || isDependsOn(value.dependsOn, value.id as string)) &&
  isOptional(isUnlockMap)(value.unlock) &&
  (value.reportOutcome === undefined || isEnum(['delivered', 'partial', 'blocked', 'no_progress'] as const)(value.reportOutcome)) &&
  (value.handoffSeen === undefined || (isArrayOf(isString)(value.handoffSeen) && value.handoffSeen.length <= 50)) &&
  (value.dependencyNotifiedAt === undefined || isNumber(value.dependencyNotifiedAt)) &&
  (value.statusEnteredAt === undefined || isNumber(value.statusEnteredAt)) &&
  (value.archivedFrom === undefined || isEnum(TASK_STATUSES)(value.archivedFrom)) &&
  (value.cancelledFrom === undefined || isEnum(TASK_STATUSES)(value.cancelledFrom)) &&
  isArrayOf(isTimelineItem)(value.timeline) &&
  isInt(value.version) &&
  isNumber(value.createdAt) &&
  isNumber(value.updatedAt) &&
  isNumber(value.lastActivityAt) &&
  isOptional(isNumber)(value.archivedAt)

export const isDispatchCandidate: Validator<DispatchCandidate> = (value) => isObject(value)

export const isDispatchRecord: Validator<DispatchRecord> = (value) =>
  isObject(value) &&
  value.v === 1 &&
  isString(value.id) &&
  isString(value.taskId) &&
  isNumber(value.createdAt) &&
  isObject(value.prefilter) &&
  isObject(value.jev) &&
  isEnum(['auto', 'confirmed', 'overridden', 'cancelled', 'jev_unavailable', 'rejected'] as const)(value.outcome) &&
  (value.round === undefined || (isInt(value.round) && value.round >= 1)) &&
  (value.kind === undefined || isEnum(['initial', 'continue'] as const)(value.kind)) &&
  isOptional(isString)(value.brief) &&
  isOptional(isString)(value.requestId) &&
  isOptional(isObject)(value.userRequest)

export const isSessionLinkRecord: Validator<SessionLinkRecord> = (value) =>
  isObject(value) &&
  value.v === 1 &&
  isString(value.sessionId) &&
  isString(value.workspaceId) &&
  isString(value.taskId) &&
  isEnum(['work', 'commander'] as const)(value.role) &&
  isEnum(['new', 'attach'] as const)(value.mode) &&
  isNumber(value.createdAt) &&
  isOptional(isObject)(value.lastInjected) &&
  (value.round === undefined || (isInt(value.round) && value.round >= 1)) &&
  isEnum(['queued', 'running', 'idle', 'missing', 'retired'] as const)(value.status) &&
  (value.generation === undefined || (isInt(value.generation) && value.generation >= 1)) &&
  (value.retiredAt === undefined || isNumber(value.retiredAt))

export const isBoardEditRecord: Validator<BoardEditRecord> = (value) =>
  isObject(value) &&
  value.v === 1 &&
  isString(value.id) &&
  isString(value.taskId) &&
  isString(value.field) &&
  value.actor === 'user' &&
  isNumber(value.at) &&
  isOptional(isNumber)(value.injectedAt) &&
  isOptional(isString)(value.injectionKey)

// ---------------------------------------------------------------- 默认记录
export function defaultConfigRecord(now = Date.now()): ConfigRecord {
  return {
    v: 1,
    commander: {
      workspaceId: '',
      workspacePath: '',
      sessionId: '',
      model: { provider: '', model: '' },
      rotation: { enabled: false, periodDays: 1, includeUserTail: true, toolAudit: true, contextThresholdEnabled: false, contextThresholdPct: ROTATION_CONTEXT_THRESHOLD_DEFAULT_PCT, generation: 1, generationStartedAt: now },
    },
    jev: { ...DEFAULT_JEV, keySource: 'env', envVar: DEFAULT_JEV.apiKeyEnv, confirmTimeoutMinutes: DISPATCH_CONFIRM_TIMEOUT_MINUTES_DEFAULT },
    board: { archiveAfterDays: 30, syncUserEdits: true, dependencyDefaultMode: 'done' },
    sessionCache: resolveSessionCacheConfig(undefined),
    injection: { maxChars: INJECTION_TEXT_MAX },
    ui: { ...DEFAULT_UI, hotkey: '' },
    updatedAt: now,
  }
}

export function defaultWorkspaceRecord(input: { id: string; name: string; path: string }): WorkspaceRecord {
  return {
    v: 1,
    id: input.id,
    name: input.name,
    path: input.path,
    allowed: false,
    summary: '',
    summarySource: 'manual',
    capabilityPolicy: { mode: 'inherit' },
  }
}
