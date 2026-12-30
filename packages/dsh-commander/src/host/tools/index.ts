// M1 模型工具定义与作用域安装：在插件 ctx 注册（经 inject 的 tools 属性访问器，保住插件归属），
// 并限定只在当前指挥官会话可见/可调用：
// - DSH 0.3.x（ctx.tools.include + AgentToolRegistry）：工具注册进 AgentToolRegistry，include 进
//   ctx.tools，再按 agent/created、加载时 agents.list()、绑定/换任变更调用 set(agent, names)；
// - DSH 0.2.x（旧宿主）：退回 register(definition, { when: commanderOnly })。
// 两条路径都在 execute 里做 ensureCommanderScope 二次校验。
// 工具 schema 照 ARCHITECTURE §4.1/§4.4；execute 返回结构化对象，失败返回 {ok:false,code,message}。
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import fs from 'node:fs'
import { dirname, join } from 'node:path'
import { CONCLUSION_TAGS_MAX, CONCLUSION_TAG_TEXT_MAX, REPORT_SUMMARY_MAX, REWORK_COMMENT_MAX, WORKSPACE_SUMMARY_MAX, resolveDependencyDefaultMode } from '../config.ts'
import type { AgentsService, CordisContext } from '../dsh-types.ts'
import type { StoreSet } from '../store/index.ts'
import { appendTimeline, createId } from '../store/base.ts'
import { CONCLUSION_TONES, defaultWorkspaceRecord, type AcceptanceItem, type CapabilityPlan, type ConclusionTag, type ConclusionTone, type Priority, type ReportSummary, type TaskRecord, type TaskStatus, type WorkspaceRecord } from '../schema.ts'
import type { DispatchService } from '../dispatch/service.ts'
import { normalizeCapabilityNeeds } from '../dispatch/capability.ts'
import { collectWorkspaceDirectory, resolveWorkspaceReference } from '../dispatch/candidates.ts'
import { buildTaskRow, parseTaskQueryArgs, queryTasks, TASK_BLOCK_REASON_CHARS, TASK_TITLE_CHARS } from '../query/tasks.ts'
import { parseSessionQueryArgs, querySessions } from '../query/sessions.ts'
import { listEnabledWorkspaces } from '../query/workspaces.ts'
import { formatLocalDateTime } from '../query/time-input.ts'
import { clipLine } from '../rotation/brief.ts'
import { readSessionEvents } from '../session/session-records.ts'
import { buildReportMaterials } from '../report-materials.ts'
import { stopTaskSessions } from '../tasks/stop-sessions.ts'
import { transitionTask, isTerminalStatus } from '../tasks/state-machine.ts'
import type { DependencyNotifier } from '../tasks/notifications.ts'
import { isReady, validateDependsOn, waitingFor, gatingWaitingFor, edgeMode, edgeExplicit, edgeState, normalizeUnlock } from '../tasks/dependencies.ts'
import type { TaskLookup } from '../tasks/dependencies.ts'
import { performBlock } from '../tasks/actions.ts'
import { buildDependencyTimeline, buildEditTimeline } from '../tasks/audit.ts'
import { normalizeRequirement } from '../tasks/requirement.ts'
import { createSteeringService } from '../tasks/steering.ts'
import type { TaskCommentService } from '../tasks/comments.ts'

export const COMMANDER_TOOL_NAMES = ['commander_task_create', 'commander_task_get', 'commander_task_update', 'commander_task_dispatch', 'commander_task_list', 'commander_task_report', 'commander_task_steer', 'commander_comment_reply', 'commander_workspace_list', 'commander_workspace_update', 'commander_session_list'] as const
export type CommanderToolName = (typeof COMMANDER_TOOL_NAMES)[number]

/**
 * 宿主模块解析锚点候选：真实 Host 进程 argv[1] 通常是 dsh lib/bin.js；测试/嵌入场景可能是 shim，
 * 因此额外用 process.execPath 反推同版本 node 的 lib/node_modules，并扫描 nvm 已装版本。
 */
export function hostModuleAnchors(execPath = process.execPath, argv1 = process.argv[1]): string[] {
  const anchors: string[] = []
  if (argv1 !== undefined && argv1 !== '') anchors.push(argv1)
  const envEntry = process.env.DSH_CLI_ENTRY
  if (envEntry !== undefined && envEntry !== '') anchors.push(envEntry)
  const candidates: string[] = []
  try {
    const nodeRoot = dirname(dirname(execPath)) // …/versions/node/vX
    candidates.push(join(nodeRoot, 'lib', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'))
    const versionsRoot = dirname(nodeRoot)
    const home = process.env.HOME ?? ''
    candidates.push(join(home, '.nvm', 'versions', 'node'))
    for (const version of fs.readdirSync(join(home, '.nvm', 'versions', 'node'))) {
      candidates.push(join(home, '.nvm', 'versions', 'node', version, 'lib', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'))
    }
    try {
      for (const version of fs.readdirSync(candidates[1] as string)) {
        candidates.push(join(candidates[1] as string, version, 'lib', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'))
      }
    } catch {
      /* 无 nvm */
    }
    void versionsRoot
  } catch {
    /* 解析候选失败：仅用 argv/env */
  }
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) anchors.push(candidate)
    } catch {
      /* ignore */
    }
  }
  return [...new Set(anchors)]
}

/** 延迟解析宿主 defineTool（零静态 @deepseek-ai 依赖）；解析不到时用恒等包装（但 spec 始终带 output.render）。 */
export async function loadDefineTool(anchor?: string): Promise<(spec: unknown) => unknown> {
  const anchors = anchor !== undefined ? [anchor, ...hostModuleAnchors()] : hostModuleAnchors()
  for (const candidate of anchors) {
    try {
      const requireFunction = createRequire(candidate)
      const entry = requireFunction.resolve('@deepseek-ai/dsh-tools')
      const mod = (await import(pathToFileURL(entry).href)) as { defineTool?: (spec: unknown) => unknown }
      if (typeof mod.defineTool === 'function') return mod.defineTool
    } catch {
      continue
    }
  }
  return (spec) => spec
}

/** 延迟解析宿主 `AgentToolRegistry`（DSH 0.3.x 的 @deepseek-ai/dsh-tools/pipeline）；旧宿主或无该导出返回 null。 */
export async function loadAgentToolRegistry(anchor?: string): Promise<AgentToolRegistryCtor | null> {
  const anchors = anchor !== undefined ? [anchor, ...hostModuleAnchors()] : hostModuleAnchors()
  for (const candidate of anchors) {
    try {
      const requireFunction = createRequire(candidate)
      const entry = requireFunction.resolve('@deepseek-ai/dsh-tools/pipeline')
      const mod = (await import(pathToFileURL(entry).href)) as { AgentToolRegistry?: unknown }
      if (typeof mod.AgentToolRegistry === 'function') return mod.AgentToolRegistry as AgentToolRegistryCtor
    } catch {
      continue
    }
  }
  return null
}

export interface ToolAgentLike {
  id?: string
  session?: { id?: string; header?: { id?: string } }
  ctx?: { get?: (name: string) => unknown }
}

/** DSH 0.3.x `AgentToolRegistry` 的最小面（形状照 @deepseek-ai/dsh-tools/pipeline）。 */
export interface AgentToolRegistryLike {
  register(definition: unknown): (() => void) | undefined
  set(agent: unknown, names: readonly string[]): void
}

/** DSH 0.3.x `AgentToolRegistry` 构造器（按需从宿主解析，不静态依赖 @deepseek-ai/*）。 */
export type AgentToolRegistryCtor = new () => AgentToolRegistryLike

export interface ToolExecLike {
  signal?: { throwIfAborted?: () => void }
  agent?: ToolAgentLike
  session?: { id?: string }
  sessionId?: string
}

/** tools 服务最小面：旧宿主用 register(tool,{when})；DSH 0.3.x 用 include(AgentToolRegistry)。 */
export interface ToolServiceLike {
  register?: (definition: unknown, options?: { when?: (context: { agent?: ToolAgentLike }) => boolean }) => (() => void) | undefined
  include?: (registry: AgentToolRegistryLike) => (() => void) | undefined
}

/** 经 `ctx.get('tools')` 探活：只证明服务存在，不产生 cordis 的注册方身份信号。 */
const probeToolsService = (ctx: CordisContext): ToolServiceLike | undefined => {
  try {
    return ctx.get('tools') as ToolServiceLike | undefined
  } catch {
    return undefined
  }
}

/**
 * 经属性访问取 tools（`ctx.tools`）。cordis 只在**属性访问**服务时发 `internal/get`（reader=访问方），
 * 插件面板（dsh-context / capability-settings）靠这个信号认注册方；未 inject 的 ctx 会抛
 * "cannot get property ... without inject"，按 undefined 处理并交给 inject 路径。
 */
const readToolsAccessor = (ctx: CordisContext): ToolServiceLike | undefined => {
  try {
    return (ctx as CordisContext & { tools?: ToolServiceLike }).tools
  } catch {
    return undefined
  }
}

export interface CommanderToolsDeps {
  ctx: CordisContext
  stores: StoreSet
  dispatchService: DispatchService
  commanderSessionId: () => string
  now?: () => number
  /** 测试注入：覆盖 defineTool 解析（默认运行时解析宿主 @deepseek-ai/dsh-tools）。 */
  defineToolLoader?: () => Promise<(spec: unknown) => unknown>
  /** 测试注入：覆盖 AgentToolRegistry 解析（默认运行时解析宿主 @deepseek-ai/dsh-tools/pipeline）。 */
  agentToolRegistryLoader?: () => Promise<AgentToolRegistryCtor | null>
  /** 诊断回调（不静默失败）。 */
  onDiagnostic?: (message: string) => void
  /** 任务写入后通知 UI（否则指挥官改完看板，看板要等重启/重新打开才更新）。 */
  onTaskChanged?: (task: TaskRecord) => void
  /** 该任务是否已有未决派发确认（task_update 的 pending 冲突 / task_get 派生字段）。 */
  hasPendingDispatch?: (taskId: string) => boolean
  /** 依赖提醒服务（set_dependencies/recover 成功后 pump；dispatch 结算后 pump）。 */
  dependencyNotifier?: Partial<Pick<DependencyNotifier, 'afterDependencyInvalidated' | 'afterDispatchSettled' | 'afterTasksChanged' | 'afterHandoff' | 'afterReportBlocked'>>
  /** cancel 成功后清掉该任务的未决确认。 */
  onTaskSettled?: (taskId: string) => void
  /** 工作区摘要写入后通知 UI（广播整帧 snapshot；人类改同一字段时也走同一显示路径）。 */
  onWorkspaceChanged?: (record: WorkspaceRecord) => void | Promise<void>
  /** 任务卡通用评论回复服务（不改变任务状态/轮次/pendingInstruction）。 */
  taskComments?: TaskCommentService
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const asString = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined)
const asStringArray = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [])

/**
 * `commander_task_report.conclusionTags` 入参归一化：去空 / 折空白 / 去重 / 每条截 16 字 / 取前 5 条 /
 * 非法 tone 兜底 neutral。永不抛错、永不因此拒绝整份报告（超限截断即可）。
 */
function normalizeConclusionTags(raw: unknown): ConclusionTag[] {
  if (!Array.isArray(raw)) return []
  const out: ConclusionTag[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (out.length >= CONCLUSION_TAGS_MAX) break
    const record = typeof item === 'string' ? { text: item } : (isRecord(item) ? item : undefined)
    if (record === undefined) continue
    const text = asString(record.text)
    if (text === undefined) continue
    const clipped = Array.from(text.replace(/\s+/gu, ' ')).slice(0, CONCLUSION_TAG_TEXT_MAX).join('').trim()
    if (clipped === '' || seen.has(clipped)) continue
    seen.add(clipped)
    const toneRaw = typeof record.tone === 'string' ? record.tone.trim().toLowerCase() : ''
    const tone: ConclusionTone = (CONCLUSION_TONES as readonly string[]).includes(toneRaw) ? toneRaw as ConclusionTone : 'neutral'
    out.push({ text: clipped, tone })
  }
  return out
}

/** agent/session 身份：真实 root agent 对象上 session 可能为空，只有 agent.id（tester M1 e2e 实测）。 */
export function agentSessionIdOf(agent: { id?: string; session?: { id?: string; header?: { id?: string } } } | undefined): string | undefined {
  return agent?.session?.id ?? agent?.session?.header?.id ?? agent?.id
}

const executorSessionId = (exec: ToolExecLike): string | undefined =>
  agentSessionIdOf(exec.agent) ?? exec.session?.id ?? exec.sessionId

const failure = (code: string, message: string) => ({ ok: false as const, code, message })

/**
 * 读工作会话 Agent 的实时状态（仅用于 running 语义守卫）。
 * available=false 表示宿主没有暴露 agents 服务（旧宿主/测试夹具）：无法核对时放行，避免误伤。
 */
function liveAgentStatusOf(ctx: CordisContext, sessionId: string): { available: boolean; status?: 'idle' | 'running' } {
  try {
    const agents = ctx.get('agents') as AgentsService | undefined
    if (agents?.get === undefined) return { available: false }
    const agent = agents.get(sessionId)
    return { available: true, ...(agent?.status !== undefined ? { status: agent.status } : {}) }
  } catch {
    return { available: false }
  }
}

/** commander_task_get 的验收项投影：只保留指挥官写 prompt 需要的字段（schema 严格）。 */
const acceptanceView = (items: readonly AcceptanceItem[]) => items.map((item) => ({
  id: item.id,
  text: item.text,
  ...(item.verify !== undefined ? { verify: item.verify } : {}),
  ...(item.evidence !== undefined ? { evidence: item.evidence } : {}),
  state: item.state,
}))

const summaryView = (summary: ReportSummary) => ({
  text: summary.text,
  at: summary.at,
  ...(summary.round !== undefined ? { round: summary.round } : {}),
  ...(summary.conclusionTags !== undefined && summary.conclusionTags.length > 0
    ? { conclusionTags: summary.conclusionTags }
    : {}),
})

/** `commander_task_get` 里 reportSummary.conclusionTags 的输出 schema（两处 reportSummary 共用；每次返回新对象）。 */
const conclusionTagsViewSchema = () => ({
  type: 'array',
  items: {
    type: 'object',
    additionalProperties: false,
    properties: {
      text: { type: 'string', required: true },
      tone: { type: 'string', required: true, enum: ['positive', 'neutral', 'warn', 'risk'] },
    },
  },
})

/** commander_task_get 的能力计划投影：degraded/reason/attempts 必须让指挥官读得到。 */
const capabilityPlanView = (plan: CapabilityPlan) => ({
  status: plan.status,
  policy: plan.policy,
  executor: plan.executor,
  enabled: plan.enabled,
  disabled: plan.disabled,
  ...(plan.disabledCount !== undefined ? { disabledCount: plan.disabledCount } : {}),
  ...(plan.unclosableCount !== undefined ? { unclosableCount: plan.unclosableCount } : {}),
  ...(plan.durationMs !== undefined ? { durationMs: plan.durationMs } : {}),
  ...(plan.reason !== undefined ? { reason: plan.reason } : {}),
  ...(plan.degraded === true ? { degraded: true } : {}),
  ...(plan.failedStage !== undefined ? { failedStage: plan.failedStage } : {}),
  ...(plan.attempts !== undefined ? { attempts: plan.attempts } : {}),
  ...(plan.errorCode !== undefined ? { errorCode: plan.errorCode } : {}),
  ...(plan.errorSummary !== undefined ? { errorSummary: plan.errorSummary } : {}),
  at: plan.at,
})

/**
 * create/get 共用的依赖视图投影（`waitingFor` 物理口径、`gatingWaitingFor` 按档位门控）。
 * 两处必须返回同一形状：output.schema 是模型侧契约，任何一边多/少字段都会被运行时以
 * 「must match exactly one oneOf branch (matched 0)」拒绝（v0.3.20 实际事故）。
 */
const dependencyView = (task: Pick<TaskRecord, 'dependsOn' | 'unlock'>, lookup: TaskLookup) => ({
  waitingFor: waitingFor(task, lookup),
  gatingWaitingFor: gatingWaitingFor(task, lookup),
  dependencyEdges: (task.dependsOn ?? []).map((id) => {
    const mode = edgeMode(task, id)
    return { taskId: id, mode, explicit: edgeExplicit(task, id), state: edgeState(lookup(id), mode) }
  }),
})

export function createCommanderTools(deps: CommanderToolsDeps) {
  const now = deps.now ?? (() => Date.now())
  const disposers: Array<() => void> = []
  let defineTool: (spec: unknown) => unknown = (spec) => spec
  let agentToolRegistryCtor: AgentToolRegistryCtor | null = null
  let toolsSpecs: Record<CommanderToolName, unknown> | null = null
  /** DSH 0.3.x 路径：本次 install 持有的 AgentToolRegistry 与已注册工具名。 */
  let agentToolRegistry: AgentToolRegistryLike | null = null
  let agentToolNames: readonly CommanderToolName[] = []
  let removeAgentCreatedListener: (() => void) | undefined

  /** defineTool 的 output.render 返回值：纯文本投影（参考 dsh-better-sidebar 的 textRender）。 */
  const textRender = (fn: (value: unknown) => string) => (_args: unknown, value: unknown) => [{ type: 'text', text: fn(value) }]

  /**
   * 运行中工作会话的补充指令服务（docs/architecture/steering-contract-patch.md）。
   * 只读任务/link/Agent + agent.steer；不写任务记录、不创建会话、不派发。
   */
  const steering = createSteeringService({
    ctx: deps.ctx,
    stores: deps.stores,
    commanderSessionId: deps.commanderSessionId,
    now,
    ...(deps.onDiagnostic !== undefined ? { logger: { warn: deps.onDiagnostic } } : {}),
  })

  /** 工具执行失败返回 {ok:false,code,message}；output schema 必须覆盖它（DSH 运行时会校验返回值）。 */
  const toolErrorSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      ok: { type: 'boolean', enum: [false], required: true },
      code: { type: 'string', required: true },
      message: { type: 'string', required: true },
    },
  }
  const scoreSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      pWorkspace: { type: 'number', required: true },
      pSession: { type: 'number', required: true },
      pMax: { type: 'number', required: true },
      concentration: { type: 'number', required: true },
    },
  }
  const candidateSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      workspaceId: { type: 'string', required: true },
      workspaceName: { type: 'string', required: true },
      workspacePath: { type: 'string', required: true },
      mode: { type: 'string', enum: ['new', 'attach'], required: true },
      sessionId: { type: 'string' },
      sessionTitle: { type: 'string' },
      pWorkspace: { type: 'number', required: true },
      pSession: { type: 'number', required: true },
      score: { type: 'number', required: true },
      reason: { type: 'string' },
    },
  }
  const targetSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      workspaceId: { type: 'string', required: true },
      mode: { type: 'string', enum: ['new', 'attach'], required: true },
      sessionId: { type: 'string' },
    },
  }
  /** commander_task_dispatch 三 variant（与 dispatch/service.ts 的 DispatchTaskResult 完全一致）。 */
  const taskListRowSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      id: { type: 'string', required: true },
      title: { type: 'string', required: true },
      requirement: { type: 'string' },
      status: { type: 'string', required: true },
      column: { type: 'string', required: true },
      priority: { type: 'string', required: true },
      workspaceId: { type: 'string', required: true },
      workspaceName: { type: 'string', required: true },
      version: { type: 'number', required: true },
      round: { type: 'number', required: true },
      dispatchable: { type: 'boolean', required: true },
      waitingFor: { type: 'array', items: { type: 'string' } },
      blockReason: { type: 'string' },
      acceptanceCount: { type: 'number', required: true },
      createdAt: { type: 'number', required: true },
      updatedAt: { type: 'number', required: true },
      ageMinutes: { type: 'number', required: true },
      primarySessionId: { type: 'string' },
      pendingInstruction: { type: 'boolean', required: true },
    },
  }
  const countsSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      draft: { type: 'number' },
      proposed: { type: 'number' },
      queued: { type: 'number' },
      running: { type: 'number' },
      blocked: { type: 'number' },
      review: { type: 'number' },
      done: { type: 'number' },
      cancelled: { type: 'number' },
      archived: { type: 'number' },
    },
  }
  const columnsSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      proposed: { type: 'number' },
      running: { type: 'number' },
      blocked: { type: 'number' },
      review: { type: 'number' },
      done: { type: 'number' },
      trash: { type: 'number' },
    },
  }
  const pendingDispatchSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      taskId: { type: 'string', required: true },
      expiresAt: { type: 'number', required: true },
    },
  }
  const workspaceRowSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      id: { type: 'string', required: true },
      name: { type: 'string', required: true },
      path: { type: 'string', required: true },
      summary: { type: 'string', required: true },
      policy: { type: 'string', enum: ['inherit', 'auto'], required: true },
      sessionCount: { type: 'number', required: true },
    },
  }
  const sessionRowSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      sessionId: { type: 'string', required: true },
      title: { type: 'string', required: true },
      createdAt: { type: 'number', required: true },
      lastActiveAt: { type: 'number', required: true },
      ageMinutes: { type: 'number', required: true },
      archived: { type: 'boolean', required: true },
      model: { type: 'string' },
      agentPreset: { type: 'string' },
      contextUsage: { type: 'number' },
    },
  }
  /** render 用的相对时间标签（ageMinutes → 42m / 3h / 2d）。 */
  const ageLabel = (minutes: number): string => (minutes < 60 ? `${minutes}m` : minutes < 1_440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1_440)}d`)

  const dispatchTaskOutputSchema = {
    oneOf: [
      toolErrorSchema,
      {
        type: 'object',
        additionalProperties: false,
        properties: {
          status: { type: 'string', enum: ['rejected'], required: true },
          code: { type: 'string', required: true },
          message: { type: 'string', required: true },
        },
      },
      {
        type: 'object',
        additionalProperties: false,
        properties: {
          status: { type: 'string', enum: ['needs_confirmation'], required: true },
          taskId: { type: 'string', required: true },
          decisionId: { type: 'string', required: true },
          candidates: { type: 'array', items: candidateSchema, required: true },
          recommendation: { ...targetSchema, required: true },
          scores: { ...scoreSchema, required: true },
          reason: { type: 'string', required: true },
          kind: { type: 'string', enum: ['initial', 'continue'], required: true },
          round: { type: 'number', required: true },
          expiresAt: { type: 'number', required: true },
        },
      },
      {
        type: 'object',
        additionalProperties: false,
        properties: {
          status: { type: 'string', enum: ['dispatched'], required: true },
          taskId: { type: 'string', required: true },
          decisionId: { type: 'string', required: true },
          sessionId: { type: 'string', required: true },
          sessionCreated: { type: 'boolean', required: true },
          target: { ...targetSchema, required: true },
          scores: { ...scoreSchema, required: true },
          capabilities: { type: 'object', additionalProperties: true },
          round: { type: 'number', required: true },
        },
      },
    ],
  }
  const buildSpecs = (): Record<CommanderToolName, unknown> | null => {
    // 真实 @deepseek-ai/dsh-tools 的 defineTool 必须拿到 output.render（否则 TypeError ...reading 'render'）；
    // 单测/隔离环境虽然会回退 identity 包装，但生产 spec 必须始终带 output。
    const wrap = (spec: Record<string, unknown>) => defineTool(spec)
    const ensureCommanderScope = (exec: ToolExecLike) => {
      const callerSessionId = executorSessionId(exec)
      if (callerSessionId === undefined) return failure('forbidden_scope', 'tool caller session is unknown')
      if (callerSessionId !== deps.commanderSessionId()) return failure('forbidden_scope', 'only the commander session may use this tool')
      return null
    }
    const commander_task_create = wrap({
      name: 'commander_task_create',
      description: 'Create a task draft for the commander board. `title` and `requirement` answer different questions: title = the ACTION (verb-first, what this task does; e.g. "改：create_task 带需求字段"), requirement = the OWNERSHIP (a noun phrase naming the requirement/theme it belongs to; e.g. "任务板关联与需求层"). requirement must be stable, reusable, and must NOT contain an action verb or a version number; it is not a substitute for title (bad: requirement="改：create_task 带需求字段"; bad: title="任务板关联与需求层" alone). Optional; omit = no requirement. Optional dependsOn declares up to 20 prerequisite task ids; new edges use the dependency default gate configured in settings (done=after accept, report=after report). Returns {taskId, status:"draft", version, dependsOn, waitingFor, gatingWaitingFor, dependencyEdges, ready}.',
      parameters: {
        title: { type: 'string', required: true, description: 'The action this task performs: verb-first, e.g. "改：create_task 带需求字段" (NOT the requirement name).' },
        goal: { type: 'string', required: true, description: 'Task goal (what the user wants)' },
        requirement: { type: 'string', description: 'Ownership/theme name, a stable noun phrase such as "任务板关联与需求层" (not an action, no version number). Trimmed, whitespace collapsed, max 80 chars, empty = unset. Reuse the same name for tasks of the same requirement.' },
        workspaceId: { type: 'string', description: 'Suggested workspace (optional)' },
        priority: { type: 'string', enum: ['low', 'normal', 'high', 'urgent'], description: 'Priority (default normal)' },
        commandId: { type: 'string', description: 'Related command record id (optional)' },
        dependsOn: { type: 'array', items: { type: 'string' }, description: 'Prerequisite task ids (≤20; no self/duplicates/cycles)' },
        capabilityNeeds: { type: 'array', items: { type: 'string' }, description: 'Draft-stage capability hints (≤10 items/120 chars each); stored only, rank/apply runs at dispatch' },
      },
      output: {
        schema: {
          oneOf: [
            toolErrorSchema,
            {
              type: 'object',
              additionalProperties: false,
              properties: {
                taskId: { type: 'string', required: true },
                status: { type: 'string', required: true },
                version: { type: 'number', required: true },
                dependsOn: { type: 'array', items: { type: 'string' }, required: true },
                waitingFor: { type: 'array', items: { type: 'string' }, required: true },
                gatingWaitingFor: { type: 'array', items: { type: 'string' }, required: true },
                dependencyEdges: {
                  type: 'array',
                  required: true,
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      taskId: { type: 'string', required: true },
                      mode: { type: 'string', required: true, enum: ['done', 'report'] },
                      explicit: { type: 'boolean', required: true },
                      state: { type: 'string', required: true },
                    },
                  },
                },
                ready: { type: 'boolean', required: true },
              },
            },
          ],
        },
        render: textRender((value) => {
          const record = (value ?? {}) as { taskId?: string; status?: string; version?: number; dependsOn?: string[]; waitingFor?: string[]; ready?: boolean }
          void record
          return `Task created: ${record.taskId ?? '?'} (${record.status ?? '?'}, version=${String(record.version ?? '?')}, dependsOn=${JSON.stringify(record.dependsOn ?? [])}, waitingFor=${JSON.stringify(record.waitingFor ?? [])}, ready=${String(record.ready)})`
        }),
      },
      execute: async (args: Record<string, unknown>, exec: ToolExecLike) => {
        exec.signal?.throwIfAborted?.()
        const scoped = ensureCommanderScope(exec)
        if (scoped !== null) return scoped
        const title = asString(args.title)
        const goal = asString(args.goal)
        if (title === undefined || goal === undefined) return failure('invalid_request', 'title and goal are required')
        const priorityRaw = asString(args.priority)
        const priority: Priority = priorityRaw === 'low' || priorityRaw === 'high' || priorityRaw === 'urgent' ? priorityRaw : 'normal'
        const capabilityNeeds = normalizeCapabilityNeeds(args.capabilityNeeds)
        const requirementResult = normalizeRequirement(args.requirement)
        if (!requirementResult.ok) return failure('invalid_request', requirementResult.message)
        const requirement = requirementResult.value
        const timestamp = now()
        const taskId = createId('task', timestamp)
        const lookup = (id: string): TaskRecord | undefined => deps.stores.tasks.get(id)
        if (args.unlock !== undefined) {
          return failure('invalid_request', '依赖档位由人在看板行内切换；指挥官建边只能使用设置页的默认档位')
        }
        const depends = validateDependsOn(taskId, args.dependsOn, lookup, deps.stores.tasks.list())
        if (!depends.ok) return failure(depends.code, depends.message)
        const dependencyDefaultMode = resolveDependencyDefaultMode(deps.stores.config.get().board)
        const task: TaskRecord = {
          v: 1,
          id: taskId,
          title,
          goal,
          ...(requirement !== undefined ? { requirement } : {}),
          status: 'draft',
          workspaceId: asString(args.workspaceId) ?? '',
          priority,
          commandId: asString(args.commandId) ?? '',
          assignments: [],
          acceptance: [],
          ...(depends.dependsOn.length > 0 ? { dependsOn: depends.dependsOn } : {}),
          ...(depends.dependsOn.length > 0 && dependencyDefaultMode === 'report'
            ? { unlock: Object.fromEntries(depends.dependsOn.map(id => [id, 'report' as const])) as Record<string, 'report'> }
            : {}),
          ...(capabilityNeeds !== undefined && capabilityNeeds.length > 0 ? { capabilityNeeds } : {}),
          timeline: [{ at: timestamp, type: 'created' as const, actor: 'commander' as const, text: '任务已创建（draft）' }],
          version: 1,
          createdAt: timestamp,
          updatedAt: timestamp,
          lastActivityAt: timestamp,
          // 新任务从 draft 开始；列内排序用「进入当前状态的时间」，创建即进入 draft。
          statusEnteredAt: timestamp,
        }
        await deps.stores.tasks.put(task)
        deps.onTaskChanged?.(task)
        return {
          taskId: task.id,
          status: 'draft',
          version: task.version,
          dependsOn: task.dependsOn ?? [],
          ...dependencyView(task, lookup),
          ready: isReady(task, lookup),
        }
      },
    })
    const commander_task_get = wrap({
      name: 'commander_task_get',
      description: 'Read one task (goal/acceptance/reportSummary/acceptanceHistory/pendingInstruction + latest version/status/round/dependsOn/waitingFor/gatingWaitingFor/dependencyEdges/ready/block/pendingDispatch/acceptanceCount/reportPending). Read-only; call before composing a dispatch prompt, and before commander_task_update to get expectedRevision. reportPending=true means the work-session turn ended and the task auto-moved to review but commander_task_report has not arrived yet.',
      parameters: {
        taskId: { type: 'string', required: true, description: 'Task id' },
      },
      output: {
        schema: {
          oneOf: [
            toolErrorSchema,
            {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string', required: true },
                version: { type: 'number', required: true },
                title: { type: 'string', required: true },
                goal: { type: 'string', required: true },
                requirement: { type: 'string' },
                status: { type: 'string', required: true },
                round: { type: 'number', required: true },
                workspaceId: { type: 'string', required: true },
                priority: { type: 'string', required: true },
                dependsOn: { type: 'array', items: { type: 'string' }, required: true },
                waitingFor: { type: 'array', items: { type: 'string' }, required: true },
                gatingWaitingFor: { type: 'array', items: { type: 'string' }, required: true },
                dependencyEdges: {
                  type: 'array',
                  required: true,
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      taskId: { type: 'string', required: true },
                      mode: { type: 'string', required: true, enum: ['done', 'report'] },
                      explicit: { type: 'boolean', required: true },
                      state: { type: 'string', required: true },
                    },
                  },
                },
                ready: { type: 'boolean', required: true },
                primarySessionId: { type: 'string' },
                acceptance: {
                  type: 'array',
                  required: true,
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      id: { type: 'string', required: true },
                      text: { type: 'string', required: true },
                      verify: { type: 'string' },
                      evidence: { type: 'string' },
                      state: { type: 'string', required: true },
                    },
                  },
                },
                acceptanceHistory: {
                  type: 'array',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      round: { type: 'number', required: true },
                      at: { type: 'number', required: true },
                      items: {
                        type: 'array',
                        required: true,
                        items: {
                          type: 'object',
                          additionalProperties: false,
                          properties: {
                            id: { type: 'string', required: true },
                            text: { type: 'string', required: true },
                            verify: { type: 'string' },
                            evidence: { type: 'string' },
                            state: { type: 'string', required: true },
                          },
                        },
                      },
                      reportSummary: {
                        type: 'object',
                        additionalProperties: false,
                        properties: {
                          text: { type: 'string', required: true },
                          at: { type: 'number', required: true },
                          round: { type: 'number' },
                          conclusionTags: conclusionTagsViewSchema(),
                        },
                      },
                    },
                  },
                },
                reportSummary: {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    text: { type: 'string', required: true },
                    at: { type: 'number', required: true },
                    round: { type: 'number' },
                    conclusionTags: conclusionTagsViewSchema(),
                  },
                },
                pendingInstruction: {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    text: { type: 'string', required: true },
                    at: { type: 'number', required: true },
                  },
                },
                block: {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    reason: { type: 'string', required: true },
                    code: { type: 'string' },
                    since: { type: 'number', required: true },
                  },
                },
                pendingDispatch: { type: 'boolean', required: true },
                reportPending: { type: 'boolean', required: true },
                acceptanceCount: { type: 'number', required: true },
                evidenceInsufficientCount: { type: 'number', required: true },
                capabilityNeeds: { type: 'array', items: { type: 'string' }, required: true },
                capabilities: {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    status: { type: 'string', required: true },
                    policy: { type: 'string' },
                    executor: { type: 'string' },
                    enabled: { type: 'array', items: { type: 'string' }, required: true },
                    disabled: { type: 'array', items: { type: 'string' }, required: true },
                    disabledCount: { type: 'number' },
                    unclosableCount: { type: 'number' },
                    durationMs: { type: 'number' },
                    reason: { type: 'string' },
                    degraded: { type: 'boolean' },
                    failedStage: { type: 'string', enum: ['rank', 'apply'] },
                    attempts: { type: 'number' },
                    errorCode: { type: 'string' },
                    errorSummary: { type: 'string' },
                    at: { type: 'number', required: true },
                  },
                },
                updatedAt: { type: 'number', required: true },
              },
            },
          ],
        },
        render: textRender((value) => {
          const record = (value ?? {}) as Record<string, unknown>
          if (record.ok === false) return `Rejected: ${String(record.code ?? '?')} — ${String(record.message ?? '')}`
          const view = {
            id: record.id,
            version: record.version,
            title: record.title,
            goal: record.goal,
            ...(record.requirement !== undefined ? { requirement: record.requirement } : {}),
            status: record.status,
            round: record.round,
            workspaceId: record.workspaceId,
            priority: record.priority,
            dependsOn: record.dependsOn ?? [],
            waitingFor: record.waitingFor ?? [],
            gatingWaitingFor: record.gatingWaitingFor ?? [],
            dependencyEdges: record.dependencyEdges ?? [],
            ready: record.ready,
            ...(record.primarySessionId !== undefined ? { primarySessionId: record.primarySessionId } : {}),
            acceptance: record.acceptance ?? [],
            ...(record.acceptanceHistory !== undefined ? { acceptanceHistory: record.acceptanceHistory } : {}),
            ...(record.reportSummary !== undefined ? { reportSummary: record.reportSummary } : {}),
            ...(record.pendingInstruction !== undefined ? { pendingInstruction: record.pendingInstruction } : {}),
            ...(record.block !== undefined ? { block: record.block } : {}),
            pendingDispatch: record.pendingDispatch,
            reportPending: record.reportPending,
            acceptanceCount: record.acceptanceCount,
            evidenceInsufficientCount: record.evidenceInsufficientCount,
            capabilityNeeds: record.capabilityNeeds ?? [],
            ...(record.capabilities !== undefined ? { capabilities: record.capabilities } : {}),
            updatedAt: record.updatedAt,
          }
          return JSON.stringify(view)
        }),
      },
      execute: async (args: Record<string, unknown>, exec: ToolExecLike) => {
        exec.signal?.throwIfAborted?.()
        const scoped = ensureCommanderScope(exec)
        if (scoped !== null) return scoped
        const taskId = asString(args.taskId)
        if (taskId === undefined) return failure('invalid_request', 'taskId is required')
        const task = deps.stores.tasks.get(taskId)
        if (task === undefined) return failure('unknown_task', `task '${taskId}' not found`)
        const lookup = (id: string): TaskRecord | undefined => deps.stores.tasks.get(id)
        return {
          id: task.id,
          version: task.version,
          title: task.title,
          goal: task.goal,
          ...(task.requirement !== undefined ? { requirement: task.requirement } : {}),
          status: task.status,
          round: task.round ?? 1,
          workspaceId: task.workspaceId,
          priority: task.priority,
          dependsOn: task.dependsOn ?? [],
          ...dependencyView(task, lookup),
          ready: isReady(task, lookup),
          ...(task.primarySessionId !== undefined ? { primarySessionId: task.primarySessionId } : {}),
          acceptance: acceptanceView(task.acceptance),
          ...(task.acceptanceHistory !== undefined && task.acceptanceHistory.length > 0
            ? {
                acceptanceHistory: task.acceptanceHistory.map((entry) => ({
                  round: entry.round,
                  at: entry.at,
                  items: acceptanceView(entry.items),
                  ...(entry.reportSummary !== undefined ? { reportSummary: summaryView(entry.reportSummary) } : {}),
                })),
              }
            : {}),
          ...(task.reportSummary !== undefined ? { reportSummary: summaryView(task.reportSummary) } : {}),
          ...(task.pendingInstruction !== undefined
            ? { pendingInstruction: { text: task.pendingInstruction.text, at: task.pendingInstruction.at } }
            : {}),
          ...(task.block !== undefined ? {
            block: {
              reason: task.block.reason,
              ...(task.block.code !== undefined ? { code: task.block.code } : {}),
              since: task.block.since,
            },
          } : {}),
          pendingDispatch: deps.hasPendingDispatch?.(taskId) === true,
          reportPending: task.reportPending !== undefined,
          acceptanceCount: task.acceptance.length,
          evidenceInsufficientCount: task.acceptance.filter((item) => item.state === 'insufficient').length,
          capabilityNeeds: task.capabilityNeeds ?? [],
          ...(task.capabilities !== undefined ? { capabilities: capabilityPlanView(task.capabilities) } : {}),
          updatedAt: task.updatedAt,
        }
      },
    })
    const commander_task_update = wrap({
      name: 'commander_task_update',
      description: 'Update task metadata/dependencies/blocked/cancel/recover via an action enum. action=edit may set `requirement` (ownership noun phrase; title stays the action — they are complementary, never write the action into requirement) or clear it with an empty string; use this only for corrections/renames. block stops running/queued work sessions by default (keepSession=true only marks blocked and leaves the session running); cancel also stops sessions. Requires expectedRevision (from commander_task_get); stale revision is rejected without writing. Never accepts a raw status; done/archived are human routes.',
      parameters: {
        taskId: { type: 'string', required: true },
        expectedRevision: { type: 'number', required: true, description: 'Latest task version from commander_task_get' },
        action: { type: 'string', required: true, enum: ['edit', 'set_dependencies', 'block', 'cancel', 'recover'] },
        title: { type: 'string', description: 'edit only: the action (verb-first), not the requirement name' },
        requirement: { type: 'string', description: 'edit only: set the ownership/theme noun phrase (trimmed, whitespace collapsed, max 80 chars); empty string clears it. Only for corrections/renames; title remains the action.' },
        priority: { type: 'string', enum: ['low', 'normal', 'high', 'urgent'], description: 'edit only' },
        progress: { type: 'object', additionalProperties: true, description: 'edit only: {label, pct?}' },
        capabilityNeeds: { type: 'array', items: { type: 'string' }, description: 'edit only: replace draft capability hints (≤10/120 chars each); [] clears' },
        dependsOn: { type: 'array', items: { type: 'string' }, description: 'set_dependencies only: ≤20 task ids, no cycles' },
        reason: { type: 'string', description: 'block only: non-empty reason' },
        keepSession: { type: 'boolean', description: 'block only: only mark blocked and leave the running/queued work session alive' },
        recoverTo: { type: 'string', enum: ['proposed', 'review', 'running'], description: 'recover only' },
      },
      output: {
        schema: {
          oneOf: [
            toolErrorSchema,
            {
              type: 'object',
              additionalProperties: false,
              properties: {
                taskId: { type: 'string', required: true },
                status: { type: 'string', required: true },
                version: { type: 'number', required: true },
              },
            },
          ],
        },
        render: textRender((value) => {
          const record = (value ?? {}) as { taskId?: string; status?: string; version?: number; ok?: boolean; code?: string; message?: string }
          if (record.ok === false) return `Rejected: ${record.code ?? '?'}${record.message !== undefined ? ` — ${record.message}` : ''}`
          return `Task ${record.taskId ?? '?'} updated: status=${record.status ?? '?'} version=${record.version ?? '?'}`
        }),
      },
      execute: async (args: Record<string, unknown>, exec: ToolExecLike) => {
        exec.signal?.throwIfAborted?.()
        const scoped = ensureCommanderScope(exec)
        if (scoped !== null) return scoped
        const taskId = asString(args.taskId)
        if (taskId === undefined) return failure('invalid_request', 'taskId is required')
        const expectedRevision = args.expectedRevision
        if (typeof expectedRevision !== 'number' || !Number.isInteger(expectedRevision)) {
          return failure('invalid_request', 'expectedRevision is required (get it from commander_task_get)')
        }
        const action = asString(args.action)
        if (action === undefined || !['edit', 'set_dependencies', 'block', 'cancel', 'recover'].includes(action)) {
          return failure('invalid_request', 'action must be edit|set_dependencies|block|cancel|recover')
        }
        const allowedFields: Record<string, readonly string[]> = {
          edit: ['title', 'priority', 'progress', 'capabilityNeeds', 'requirement'],
          set_dependencies: ['dependsOn'],
          block: ['reason', 'keepSession'],
          cancel: [],
          recover: ['recoverTo'],
        }
        for (const key of Object.keys(args)) {
          if (key === 'taskId' || key === 'expectedRevision' || key === 'action') continue
          if (args[key] === undefined) continue
          if (!(allowedFields[action] ?? []).includes(key)) {
            return failure('invalid_request', `field '${key}' is not allowed for action '${action}'`)
          }
        }
        const task = deps.stores.tasks.get(taskId)
        if (task === undefined) return failure('unknown_task', `task '${taskId}' not found`)
        if (task.version !== expectedRevision) {
          return failure('task_stale_revision', `expected revision ${expectedRevision}, current ${task.version}; call commander_task_get again`)
        }
        const pending = deps.hasPendingDispatch?.(taskId) === true
        if (pending && action !== 'cancel') {
          return failure('conflict', 'pending_dispatch: 该任务有待确认派发，请先处理确认卡或取消')
        }
        const timestamp = now()
        const lookup = (id: string): TaskRecord | undefined => deps.stores.tasks.get(id)
        if (action === 'edit') {
          if (isTerminalStatus(task.status)) return failure('invalid_status', `cannot edit task in status ${task.status}`)
          if (args.title !== undefined && typeof args.title !== 'string') return failure('invalid_request', 'title must be a string')
          if (args.priority !== undefined && typeof args.priority !== 'string') return failure('invalid_request', 'priority must be a string')
          if (args.progress !== undefined && !isRecord(args.progress)) return failure('invalid_request', 'progress must be an object')
          if (args.capabilityNeeds !== undefined && !Array.isArray(args.capabilityNeeds)) return failure('invalid_request', 'capabilityNeeds must be an array of strings')
          const capabilityNeeds = args.capabilityNeeds === undefined ? undefined : normalizeCapabilityNeeds(args.capabilityNeeds)
          const requirementProvided = args.requirement !== undefined
          const requirementResult = requirementProvided ? normalizeRequirement(args.requirement) : undefined
          if (requirementResult !== undefined && !requirementResult.ok) return failure('invalid_request', requirementResult.message)
          const requirement = requirementResult?.ok === true ? requirementResult.value : undefined
          const title = asString(args.title)
          const priorityRaw = asString(args.priority)
          if (priorityRaw !== undefined && !['low', 'normal', 'high', 'urgent'].includes(priorityRaw)) {
            return failure('invalid_request', 'priority must be low|normal|high|urgent')
          }
          const progress = isRecord(args.progress) ? args.progress : undefined
          if (progress !== undefined && (typeof progress.label !== 'string' || (progress.pct !== undefined && (typeof progress.pct !== 'number' || progress.pct < 0 || progress.pct > 1)))) {
            return failure('invalid_request', 'progress must be {label: string, pct?: 0..1}')
          }
          try {
            const updated = await deps.stores.tasks.update(taskId, (current) => {
              const { capabilityNeeds: oldNeeds, requirement: oldRequirement, ...rest } = current
              // 只有本次显式传了 requirement 才覆盖/清空；改 title 等不能顺手丢掉归属。
              const nextRequirement = requirementProvided ? requirement : oldRequirement
              const nextProgress = progress !== undefined
                ? { label: progress.label as string, ...(typeof progress.pct === 'number' ? { pct: progress.pct } : {}), at: timestamp }
                : undefined
              const nextNeeds = capabilityNeeds !== undefined && capabilityNeeds.length > 0 ? capabilityNeeds : undefined
              const changes = [
                ...(title !== undefined ? [{ field: 'title', before: current.title, after: title }] : []),
                ...(priorityRaw !== undefined ? [{ field: 'priority', before: current.priority, after: priorityRaw }] : []),
                ...(progress !== undefined ? [{ field: 'progress', before: current.progress, after: nextProgress }] : []),
                ...(capabilityNeeds !== undefined ? [{ field: 'capabilityNeeds', before: oldNeeds ?? [], after: nextNeeds ?? [] }] : []),
                ...(requirementProvided ? [{ field: 'requirement', before: oldRequirement ?? '', after: requirement ?? '' }] : []),
              ]
              return {
                ...rest,
                ...(title !== undefined ? { title } : {}),
                ...(priorityRaw !== undefined ? { priority: priorityRaw as Priority } : {}),
                ...(nextProgress !== undefined ? { progress: nextProgress } : {}),
                ...(nextNeeds !== undefined ? { capabilityNeeds: nextNeeds } : {}),
                ...(nextRequirement !== undefined ? { requirement: nextRequirement } : {}),
                updatedAt: timestamp,
                lastActivityAt: timestamp,
                timeline: appendTimeline(current.timeline, buildEditTimeline({
                  at: timestamp,
                  actor: 'commander',
                  prefix: '指挥官编辑任务',
                  changes,
                })),
              }
            }, expectedRevision)
            deps.onTaskChanged?.(updated)
            return { taskId: updated.id, status: updated.status, version: updated.version }
          } catch {
            return failure('task_stale_revision', 'task version changed; call commander_task_get again')
          }
        }
        if (args.unlock !== undefined) {
          return failure('invalid_request', '依赖档位只能由人在看板修改；指挥官不能设置或放宽依赖边')
        }
        if (action === 'set_dependencies') {
          if (!Array.isArray(args.dependsOn)) return failure('invalid_request', 'dependsOn array is required for action=set_dependencies')
          if (!(task.status === 'draft' || task.status === 'proposed' || (task.status === 'blocked' && (task.round ?? 1) === 1))) {
            return failure('invalid_status', `set_dependencies is only allowed in draft/proposed/blocked(round 1), current ${task.status}`)
          }
          const depends = validateDependsOn(taskId, args.dependsOn, lookup, deps.stores.tasks.list())
          if (!depends.ok) return failure(depends.code, depends.message)
          try {
            const updated = await deps.stores.tasks.update(taskId, (current) => {
              const {
                dependsOn: oldDependsOn,
                dependencyNotifiedAt: _oldNotifiedAt,
                unlock: oldUnlock,
                ...rest
              } = current
              void _oldNotifiedAt
              void oldUnlock
              // 保留仍在依赖里的边档位，被移除的边档位一并丢弃；新增边按设置页默认档位。
              const nextUnlock = normalizeUnlock(depends.dependsOn, current.unlock) ?? {}
              const defaultMode = resolveDependencyDefaultMode(deps.stores.config.get().board)
              if (defaultMode === 'report') {
                for (const id of depends.dependsOn) {
                  if (!(oldDependsOn ?? []).includes(id) && nextUnlock[id] === undefined) nextUnlock[id] = 'report'
                }
              }
              const next: TaskRecord = {
                ...rest,
                ...(depends.dependsOn.length > 0 ? { dependsOn: depends.dependsOn } : {}),
                updatedAt: timestamp,
                timeline: appendTimeline(current.timeline, buildDependencyTimeline({
                  at: timestamp,
                  actor: 'commander',
                  prefix: '指挥官更新依赖',
                  before: oldDependsOn ?? [],
                  after: depends.dependsOn,
                  titleOf: (id) => lookup(id)?.title,
                })),
              }
              if (Object.keys(nextUnlock).length > 0) next.unlock = nextUnlock
              return next
            }, expectedRevision)
            deps.onTaskChanged?.(updated)
            await deps.dependencyNotifier?.afterTasksChanged?.(taskId)
            return { taskId: updated.id, status: updated.status, version: updated.version }
          } catch {
            return failure('task_stale_revision', 'task version changed; call commander_task_get again')
          }
        }
        if (action === 'block') {
          const reason = asString(args.reason)
          if (reason === undefined) return failure('invalid_request', 'reason is required for action=block')
          if (args.keepSession !== undefined && typeof args.keepSession !== 'boolean') {
            return failure('invalid_request', 'keepSession must be a boolean')
          }
          if (!(task.status === 'draft' || task.status === 'proposed' || task.status === 'queued' || task.status === 'running')) {
            return failure('invalid_status', `block is only allowed from draft/proposed/queued/running, current ${task.status}`)
          }
          const blocked = await performBlock(
            {
              ctx: deps.ctx,
              stores: deps.stores,
              now,
              ...(deps.onTaskChanged !== undefined ? { onTaskChanged: deps.onTaskChanged } : {}),
              ...(deps.onDiagnostic !== undefined ? { logger: { warn: deps.onDiagnostic } } : {}),
            },
            taskId,
            {
              reason,
              ...(args.keepSession === true ? { keepSession: true } : {}),
              expectedVersion: expectedRevision,
            },
          )
          if (!blocked.ok) {
            if (blocked.code === 'version_conflict') return failure('task_stale_revision', blocked.message)
            return failure(blocked.code, blocked.message)
          }
          return { taskId, status: blocked.task.status, version: blocked.task.version }
        }
        if (action === 'cancel') {
          if (isTerminalStatus(task.status)) return failure('invalid_status', `cannot cancel task in status ${task.status}`)
          // 取消必须先停掉关联的在跑会话；失败不落状态。
          const stop = await stopTaskSessions(deps.ctx, deps.stores, taskId, deps.onDiagnostic)
          if (stop.failed.length > 0) {
            const detail = stop.failed.map((item) => `${item.sessionId}: ${item.message}`).join('; ').slice(0, 600)
            return failure('delivery_failed', `取消任务前停止工作会话失败：${detail}`)
          }
          const transition = await transitionTask({ stores: deps.stores, now, ...(deps.onTaskChanged !== undefined ? { onTaskChanged: deps.onTaskChanged } : {}) }, {
            taskId,
            to: 'cancelled',
            actor: 'commander_tool',
            expectedVersion: expectedRevision,
            timelineType: 'cancel',
            timelineText: `指挥官取消任务${stop.stopped.length > 0 ? `；已停止 ${stop.stopped.length} 个关联会话` : ''}`,
            timelineExtra: {
              actor: 'commander',
              changes: [{ field: 'status', before: task.status, after: 'cancelled' }],
            },
          })
          if (!transition.ok) {
            if (transition.code === 'version_conflict') return failure('task_stale_revision', 'task version changed; call commander_task_get again')
            return failure(transition.code, transition.message)
          }
          deps.onTaskSettled?.(taskId)
          await deps.dependencyNotifier?.afterDependencyInvalidated?.(taskId)
          return { taskId, status: transition.task.status, version: transition.task.version }
        }
        // recover
        const recoverTo = asString(args.recoverTo) as TaskStatus | undefined
        if (recoverTo !== 'proposed' && recoverTo !== 'review' && recoverTo !== 'running') {
          return failure('invalid_request', 'recoverTo must be proposed|review|running')
        }
        if (task.status !== 'blocked') return failure('invalid_status', `recover is only allowed from blocked, current ${task.status}`)
        // running 的语义是「工作会话已开始回合」。只查 primarySessionId 存在会把「会话已停止/空闲」的卡
        // 恢复成 running，之后 dispatch 又因 running 拒绝（2026-12-11 task_mxhdt9lw76d530 事故）。
        // 只守人工受阻（看板暂停 / commander block）：这类 block 默认已经停掉会话，recoverTo=running
        // 会造出「卡 running 但会话没跑」的死角。机器 block（report_blocked 等）保留原「只改状态」语义，
        // 供下游 already-started 场景恢复；两者都在 running 下不可 dispatch，由 session-reconcile 兜底。
        const manualBlock = task.block?.code === undefined || task.block.code === 'manual'
        if (recoverTo === 'running' && manualBlock) {
          const sessionId = task.primarySessionId
          if (sessionId === undefined || sessionId === '') {
            return failure('precondition', '工作会话不存在，不能恢复到 running；请改用 recoverTo=proposed/review，或取消后重新派发')
          }
          const live = liveAgentStatusOf(deps.ctx, sessionId)
          if (live.available && live.status !== 'running') {
            return failure('precondition', `工作会话 '${sessionId}' 当前没有在跑的回合（Agent 状态 ${live.status ?? 'unknown'}）；running 只表示工作会话已开始回合。请改用 recoverTo=review（需要验收项）或 recoverTo=proposed（仅第 1 轮），或取消后重新派发`)
          }
        }
        const blockReason = task.block?.reason
        const transition = await transitionTask({ stores: deps.stores, now, ...(deps.onTaskChanged !== undefined ? { onTaskChanged: deps.onTaskChanged } : {}) }, {
          taskId,
          to: recoverTo,
          actor: 'commander_tool',
          expectedVersion: expectedRevision,
          timelineType: 'recover',
          timelineText: `从受阻恢复为 ${recoverTo}${blockReason !== undefined && blockReason !== '' ? `（原受阻原因：${blockReason}）` : ''}`,
          timelineExtra: {
            actor: 'commander',
            changes: [{ field: 'status', before: 'blocked', after: recoverTo }],
            ...(blockReason !== undefined && blockReason !== '' ? { reason: blockReason } : {}),
          },
        })
        if (!transition.ok) return failure(transition.code, transition.message)
        await deps.dependencyNotifier?.afterTasksChanged?.(taskId)
        return { taskId, status: transition.task.status, version: transition.task.version }
      },
    })
    const commander_task_dispatch = wrap({
      name: 'commander_task_dispatch',
      description: 'Dispatch a task. First call always returns needs_confirmation with decisionId; confirm by calling again with decisionId + confirmTarget. `prompt` is the working session message you write yourself: the Host sends it verbatim (no template, no prefix, no clipping) — include task title/goal/acceptance hints/constraints/previous-round summary yourself. Required on the first call; on confirm you may omit it to reuse the one stored with the confirmation card. When the target is a NEW session, pass `sessionTitle`: a 10–15-character summary the Host pins as that session\'s title (attach never renames an existing session).',
      parameters: {
        taskId: { type: 'string', required: true },
        candidate: { type: 'object', additionalProperties: true, description: '{workspaceId, mode:"new"|"attach", sessionId?}' },
        decisionId: { type: 'string', description: 'decision id returned by needs_confirmation' },
        confirmTarget: { type: 'object', additionalProperties: true, description: '{workspaceId, mode:"new"|"attach", sessionId?}' },
        prompt: { type: 'string', description: 'Full text of the first message the work session receives (you write it; the Host delivers it verbatim — no template, no truncation). Required on the first call; may be omitted on the confirm call' },
        sessionTitle: { type: 'string', description: 'Title for a new work session (only when mode="new"): summarize this round of work in 10–15 characters, max 40 characters; the Host pins it as the new session\'s title. attach never renames an existing session; omit to keep the default. May be passed on the first or the confirm call (confirm overrides)' },
        capabilityNeeds: { type: 'array', items: { type: 'string' }, description: 'natural language capability hints (≤40 chars/item)' },
        userRequest: { type: 'string', description: 'User\'s original words (display/audit only, not written into prompt; ≤2000 chars)' },
        requestId: { type: 'string', required: true },
      },
      output: {
        schema: dispatchTaskOutputSchema,
        render: textRender((value) => {
          const record = (value ?? {}) as {
            status?: string
            taskId?: string
            decisionId?: string
            sessionId?: string
            reason?: string
            kind?: string
            round?: number
            code?: string
            message?: string
            candidates?: Array<{ workspaceId?: string; workspaceName?: string; mode?: string; sessionId?: string }>
            recommendation?: { workspaceId?: string; mode?: string; sessionId?: string }
            scores?: { pWorkspace?: number; pSession?: number; pMax?: number; concentration?: number }
            target?: { workspaceId?: string; mode?: string; sessionId?: string }
          }
          if (record.status === 'needs_confirmation') {
            const lines = [
              `Needs confirmation (decisionId=${record.decisionId ?? '?'}, reason=${record.reason ?? '?'}, kind=${record.kind ?? '?'}, round=${record.round ?? '?'})`,
              `scores: pWorkspace=${record.scores?.pWorkspace ?? '?'} pSession=${record.scores?.pSession ?? '?'} pMax=${record.scores?.pMax ?? '?'} concentration=${record.scores?.concentration ?? '?'}`,
              `recommendation: workspaceId=${record.recommendation?.workspaceId ?? '?'} mode=${record.recommendation?.mode ?? '?'}${record.recommendation?.sessionId !== undefined ? ` sessionId=${record.recommendation.sessionId}` : ''}`,
              'candidates:',
            ]
            for (const candidate of record.candidates ?? []) {
              lines.push(`- workspaceId=${candidate.workspaceId ?? '?'} name=${candidate.workspaceName ?? '?'} mode=${candidate.mode ?? '?'}${candidate.sessionId !== undefined ? ` sessionId=${candidate.sessionId}` : ''}`)
            }
            lines.push('等待用户答复；用户确认后带 decisionId+confirmTarget 再次调用。')
            return lines.join('\n')
          }
          if (record.status === 'dispatched') {
            const capability = (value as { capabilities?: { status?: string; reason?: string; degraded?: boolean; attempts?: number; errorCode?: string } } | null)?.capabilities
            const capabilityText = capability === undefined
              ? ''
              : capability.degraded === true
                ? ` capabilities=degraded(${capability.reason ?? '?'}${capability.errorCode !== undefined ? `/${capability.errorCode}` : ''}${capability.attempts !== undefined ? `,attempts=${capability.attempts}` : ''})`
                : ` capabilities=${capability.status ?? '?'}${capability.reason !== undefined ? `(${capability.reason})` : ''}`
            return `Dispatched task ${record.taskId ?? '?'} (round ${record.round ?? '?'}) to workspaceId=${record.target?.workspaceId ?? '?'} mode=${record.target?.mode ?? '?'} sessionId=${record.target?.sessionId ?? record.sessionId ?? '?'}${capabilityText}`
          }
          return `Rejected: ${record.code ?? '?'}${record.message !== undefined ? ` — ${record.message}` : ''}`
        }),
      },
      execute: async (args: Record<string, unknown>, exec: ToolExecLike) => {
        exec.signal?.throwIfAborted?.()
        const scoped = ensureCommanderScope(exec)
        if (scoped !== null) return scoped
        const result = await deps.dispatchService.dispatchTask({
          taskId: args.taskId,
          candidate: args.candidate,
          decisionId: args.decisionId,
          confirmTarget: args.confirmTarget,
          prompt: args.prompt,
          sessionTitle: args.sessionTitle,
          capabilityNeeds: args.capabilityNeeds,
          userRequest: args.userRequest,
          requestId: args.requestId,
        })
        // 派完一个再提醒下一个：成功/拒绝后都 pump 一次（有待确认卡时 notifier 自行等待）。
        await deps.dependencyNotifier?.afterDispatchSettled?.()
        return result
      },
    })
    const commander_task_list = wrap({
      name: 'commander_task_list',
      description: 'Query tasks: filter by statuses, time range and title text, then paginate. Returns matched total, per-column counts, the global pending dispatch, and one row per task (version/round/dispatchable/waitingFor/blockReason). Use commander_task_get for details. Read-only.',
      parameters: {
        statuses: { type: 'array', items: { type: 'string' }, description: 'Exact statuses: draft|proposed|queued|running|blocked|review|done|cancelled|archived. Omit = active 7 (cancelled/archived excluded).' },
        includeArchived: { type: 'boolean', description: 'Include cancelled/archived (only when statuses is omitted).' },
        q: { type: 'string', description: 'Case-insensitive substring search; whitespace splits tokens and all must match (<=200 chars, <=8 tokens).' },
        searchIn: { type: 'array', items: { type: 'string' }, description: 'Fields to search: title|goal|reportSummary (default title).' },
        timeField: { type: 'string', description: 'created|updated|activity (default created).' },
        since: { type: 'string', description: 'Lower bound (inclusive). Format "2026-10-12" or "2026-10-12 14:40" (local time; optional Z/+08:00). Not epoch.' },
        until: { type: 'string', description: 'Upper bound (exclusive). Date-only means end of that day. Same format as since.' },
        limit: { type: 'number', description: 'Page size 1..100 (default 20).' },
        offset: { type: 'number', description: 'Page offset 0..10000 (default 0).' },
      },
      output: {
        schema: {
          oneOf: [
            toolErrorSchema,
            {
              type: 'object',
              additionalProperties: false,
              properties: {
                total: { type: 'number', required: true },
                offset: { type: 'number', required: true },
                limit: { type: 'number', required: true },
                returned: { type: 'number', required: true },
                hasMore: { type: 'boolean', required: true },
                nextOffset: { type: 'number' },
                now: { type: 'string', required: true },
                counts: { ...countsSchema, required: true },
                columns: { ...columnsSchema, required: true },
                pendingDispatch: pendingDispatchSchema,
                tasks: { type: 'array', required: true, items: taskListRowSchema },
              },
            },
          ],
        },
        render: textRender((value) => {
          const record = (value ?? {}) as {
            ok?: boolean
            code?: string
            message?: string
            total?: number
            offset?: number
            limit?: number
            returned?: number
            hasMore?: boolean
            nextOffset?: number
            now?: string
            columns?: Record<string, number>
            pendingDispatch?: { taskId?: string; expiresAt?: number }
            tasks?: Array<Record<string, unknown>>
          }
          if (record.ok === false) return `Rejected: ${record.code ?? '?'}${record.message !== undefined ? ` — ${record.message}` : ''}`
          const offset = record.offset ?? 0
          const returned = record.returned ?? 0
          const start = returned === 0 ? 0 : offset + 1
          const lines = [
            `Board: total=${record.total ?? 0}, page=${start}..${offset + returned} (offset=${offset} limit=${record.limit ?? 0} hasMore=${record.hasMore === true} nextOffset=${record.nextOffset === undefined ? 'null' : String(record.nextOffset)}), now=${record.now ?? '?'}`,
            `columns: ${JSON.stringify(record.columns ?? {})}`,
            record.pendingDispatch !== undefined && record.pendingDispatch !== null
              ? `pending: ${JSON.stringify({ taskId: record.pendingDispatch.taskId, expiresAt: record.pendingDispatch.expiresAt })}`
              : 'pending: none',
          ]
          const rows = (record.tasks ?? []).map((task) => ({
            id: task.id,
            title: clipLine(String(task.title ?? ''), TASK_TITLE_CHARS),
            ...(task.requirement !== undefined ? { requirement: task.requirement } : {}),
            status: task.status,
            column: task.column,
            priority: task.priority,
            workspaceId: task.workspaceId,
            workspaceName: task.workspaceName,
            version: task.version,
            round: task.round,
            dispatchable: task.dispatchable,
            ...(task.waitingFor !== undefined ? { waitingFor: task.waitingFor } : {}),
            ...(task.blockReason !== undefined ? { blockReason: clipLine(String(task.blockReason), TASK_BLOCK_REASON_CHARS) } : {}),
            ...(task.acceptanceCount !== 0 ? { acceptanceCount: task.acceptanceCount } : {}),
            age: ageLabel(Number(task.ageMinutes ?? 0)),
            ...(task.pendingInstruction === true ? { pendingInstruction: true } : {}),
          }))
          lines.push(`tasks: ${JSON.stringify(rows)}`)
          if (rows.length === 0) lines.push('（没有命中任务：可放宽条件，或传 includeArchived: true 查回收站）')
          return lines.join('\n')
        }),
      },
      execute: async (args: Record<string, unknown>, exec: ToolExecLike) => {
        exec.signal?.throwIfAborted?.()
        const scoped = ensureCommanderScope(exec)
        if (scoped !== null) return scoped
        const parsed = parseTaskQueryArgs(args)
        if (!parsed.ok) return failure(parsed.code, parsed.message)
        const all = deps.stores.tasks.list()
        const lookup = (id: string): TaskRecord | undefined => deps.stores.tasks.get(id)
        const result = queryTasks({ tasks: all, filter: parsed.filter, lookup })
        const directory = await collectWorkspaceDirectory({ ctx: deps.ctx, stores: deps.stores })
        const workspaceNameById = new Map(directory.map((entry) => [entry.id, entry.name]))
        const timestamp = now()
        const rows = result.tasks.map((task) => buildTaskRow({ task, now: timestamp, lookup, workspaceNameById }))
        const pending = deps.dispatchService.currentPending()
        return {
          total: result.total,
          offset: parsed.filter.offset,
          limit: parsed.filter.limit,
          returned: rows.length,
          hasMore: result.hasMore,
          ...(result.nextOffset !== undefined ? { nextOffset: result.nextOffset } : {}),
          now: formatLocalDateTime(timestamp),
          counts: result.counts,
          columns: result.columns,
          ...(pending !== null ? { pendingDispatch: { taskId: pending.taskId, expiresAt: pending.expiresAt } } : {}),
          tasks: rows,
        }
      },
    })
    const commander_workspace_list = wrap({
      name: 'commander_workspace_list',
      description: 'List workspaces that are ENABLED in settings (id/name/path/summary). These are the only valid candidate.workspaceId values for commander_task_dispatch. Read-only.',
      parameters: {},
      output: {
        schema: {
          oneOf: [
            toolErrorSchema,
            {
              type: 'object',
              additionalProperties: false,
              properties: {
                total: { type: 'number', required: true },
                workspaces: { type: 'array', required: true, items: workspaceRowSchema },
              },
            },
          ],
        },
        render: textRender((value) => {
          const record = (value ?? {}) as { ok?: boolean; code?: string; message?: string; total?: number; workspaces?: Array<Record<string, unknown>> }
          if (record.ok === false) return `Rejected: ${record.code ?? '?'}${record.message !== undefined ? ` — ${record.message}` : ''}`
          const rows = (record.workspaces ?? []).map((workspace) => ({
            id: workspace.id,
            name: workspace.name,
            path: workspace.path,
            policy: workspace.policy,
            summary: clipLine(String(workspace.summary ?? ''), 60),
            sessions: workspace.sessionCount,
          }))
          const lines = [`Workspaces: total=${record.total ?? 0}`, `workspaces: ${JSON.stringify(rows)}`]
          if (rows.length === 0) lines.push('（当前没有启用任何工作区，需先在设置页启用后再派发）')
          return lines.join('\n')
        }),
      },
      execute: async (args: Record<string, unknown>, exec: ToolExecLike) => {
        exec.signal?.throwIfAborted?.()
        const scoped = ensureCommanderScope(exec)
        if (scoped !== null) return scoped
        for (const key of Object.keys(args)) {
          if (args[key] !== undefined) return failure('invalid_request', `unknown parameter '${key}'；commander_workspace_list 不接受参数`)
        }
        const directory = await collectWorkspaceDirectory({ ctx: deps.ctx, stores: deps.stores })
        const workspaces = listEnabledWorkspaces(directory)
        return { total: workspaces.length, workspaces }
      },
    })
    const commander_workspace_update = wrap({
      name: 'commander_workspace_update',
      description: `Update one workspace's summary — the same note humans edit in Settings > Workspaces > Summary (≤${WORKSPACE_SUMMARY_MAX} chars; empty string clears it). Only the summary is writable: allowlist and capability policy stay human-only. Works for any registered workspace (enabled or not); use commander_workspace_list to read current summaries. Keep it a stable description of what the workspace is for, not per-task instructions.`,
      parameters: {
        workspaceId: { type: 'string', required: true, description: 'Workspace id, name, or path (case-insensitive; ambiguous names are rejected).' },
        summary: { type: 'string', required: true, description: `New summary (0..${WORKSPACE_SUMMARY_MAX} chars). Empty string clears it.` },
      },
      output: {
        schema: {
          oneOf: [
            toolErrorSchema,
            {
              type: 'object',
              additionalProperties: false,
              properties: {
                workspaceId: { type: 'string', required: true },
                name: { type: 'string', required: true },
                summary: { type: 'string', required: true },
                summarySource: { type: 'string', enum: ['model'], required: true },
                summaryUpdatedAt: { type: 'number' },
              },
            },
          ],
        },
        render: textRender((value) => {
          const record = (value ?? {}) as { ok?: boolean; code?: string; message?: string; workspaceId?: string; name?: string; summary?: string; summarySource?: string; summaryUpdatedAt?: number }
          if (record.ok === false) return `Rejected: ${record.code ?? '?'}${record.message !== undefined ? ` — ${record.message}` : ''}`
          const summary = String(record.summary ?? '')
          const updated = typeof record.summaryUpdatedAt === 'number' ? `, updatedAt=${record.summaryUpdatedAt}` : ''
          return [
            `Workspace summary saved: ${record.workspaceId ?? '?'} (${record.name ?? '?'})`,
            `summary(${String(summary.length)}/${WORKSPACE_SUMMARY_MAX}): ${JSON.stringify(summary)}`,
            `source=${record.summarySource ?? '?'}${updated}`,
          ].join('\n')
        }),
      },
      execute: async (args: Record<string, unknown>, exec: ToolExecLike) => {
        exec.signal?.throwIfAborted?.()
        const scoped = ensureCommanderScope(exec)
        if (scoped !== null) return scoped
        for (const key of Object.keys(args)) {
          if (args[key] !== undefined && key !== 'workspaceId' && key !== 'summary') {
            return failure('invalid_request', `unknown parameter '${key}'；commander_workspace_update 只接受 workspaceId/summary`)
          }
        }
        const reference = typeof args.workspaceId === 'string' ? args.workspaceId.trim() : ''
        if (reference === '') return failure('invalid_request', 'workspaceId is required（工作区 id/名称/路径）')
        if (typeof args.summary !== 'string') return failure('invalid_request', 'summary is required（0..500 字；空串表示清空）')
        if (args.summary.length > WORKSPACE_SUMMARY_MAX) return failure('invalid_request', `summary exceeds ${WORKSPACE_SUMMARY_MAX} characters`)
        const summary = args.summary.trim()
        const directory = await collectWorkspaceDirectory({ ctx: deps.ctx, stores: deps.stores })
        const resolution = resolveWorkspaceReference(directory, reference)
        if (resolution.status === 'ambiguous') {
          return failure('invalid_request', `workspace "${reference}" 匹配到多个工作区：${resolution.candidates.map((entry) => entry.id).join(', ')}；请用 id 精确指定`)
        }
        if (resolution.status === 'not_found') {
          const known = directory.map((entry) => entry.id).slice(0, 20).join(', ')
          return failure('unknown_workspace', `workspace "${reference}" not found${known !== '' ? `；known: ${known}` : ''}`)
        }
        const entry = resolution.workspace
        const timestamp = now()
        const apply = (current: WorkspaceRecord): WorkspaceRecord => {
          const next: WorkspaceRecord = { ...current, summary, summarySource: 'model' }
          if (summary !== '') next.summaryUpdatedAt = timestamp
          else delete next.summaryUpdatedAt
          return next
        }
        const existing = deps.stores.workspaces.get(entry.id)
        const createRecord = (): WorkspaceRecord => apply(defaultWorkspaceRecord({ id: entry.id, name: entry.name !== '' ? entry.name : entry.id, path: entry.path }))
        let record: WorkspaceRecord
        if (existing === undefined) {
          record = createRecord()
          await deps.stores.workspaces.put(record)
        } else {
          // 原子读改写：人类可能同时改 allowed/policy，不能拿旧快照整条覆盖。
          const patched = await deps.stores.workspaces.patch(entry.id, apply)
          if (patched === undefined) {
            // 读后被人类整表替换删掉：按默认记录重建，确保摘要真的落盘。
            record = createRecord()
            await deps.stores.workspaces.put(record)
          } else {
            record = patched
          }
        }
        await deps.onWorkspaceChanged?.(record)
        return {
          workspaceId: record.id,
          name: record.name,
          summary: record.summary,
          summarySource: record.summarySource,
          ...(record.summaryUpdatedAt !== undefined ? { summaryUpdatedAt: record.summaryUpdatedAt } : {}),
        }
      },
    })
    const commander_session_list = wrap({
      name: 'commander_session_list',
      description: 'List root sessions of one workspace (attach targets for commander_task_dispatch). workspaceId is required and accepts workspace id, name, path or a cwd inside it. Excludes subagent/teammate/commander sessions; archived excluded unless includeArchived. Read-only.',
      parameters: {
        workspaceId: { type: 'string', required: true, description: 'Workspace id, name, path, or a cwd path inside the workspace.' },
        q: { type: 'string', description: 'Case-insensitive title substring (<=200 chars).' },
        includeArchived: { type: 'boolean', description: 'Include archived sessions (default false).' },
        since: { type: 'string', description: 'Filter by lastActiveAt, inclusive. "2026-10-12" or "2026-10-12 14:40".' },
        until: { type: 'string', description: 'Filter by lastActiveAt, exclusive. Date-only means end of that day.' },
        limit: { type: 'number', description: 'Page size 1..100 (default 20).' },
        offset: { type: 'number', description: 'Page offset 0..10000 (default 0).' },
      },
      output: {
        schema: {
          oneOf: [
            toolErrorSchema,
            {
              type: 'object',
              additionalProperties: false,
              properties: {
                total: { type: 'number', required: true },
                offset: { type: 'number', required: true },
                limit: { type: 'number', required: true },
                returned: { type: 'number', required: true },
                hasMore: { type: 'boolean', required: true },
                nextOffset: { type: 'number' },
                now: { type: 'string', required: true },
                workspace: { type: 'object', additionalProperties: false, required: true, properties: { id: { type: 'string', required: true }, name: { type: 'string', required: true } } },
                sessions: { type: 'array', required: true, items: sessionRowSchema },
              },
            },
          ],
        },
        render: textRender((value) => {
          const record = (value ?? {}) as {
            ok?: boolean
            code?: string
            message?: string
            total?: number
            offset?: number
            limit?: number
            returned?: number
            hasMore?: boolean
            nextOffset?: number
            now?: string
            workspace?: { id?: string; name?: string }
            sessions?: Array<Record<string, unknown>>
          }
          if (record.ok === false) return `Rejected: ${record.code ?? '?'}${record.message !== undefined ? ` — ${record.message}` : ''}`
          const offset = record.offset ?? 0
          const returned = record.returned ?? 0
          const start = returned === 0 ? 0 : offset + 1
          const workspace = record.workspace ?? {}
          const rows = (record.sessions ?? []).map((session) => ({
            sessionId: session.sessionId,
            title: clipLine(String(session.title ?? ''), TASK_TITLE_CHARS),
            age: ageLabel(Number(session.ageMinutes ?? 0)),
            archived: session.archived,
          }))
          return [
            `Sessions: total=${record.total ?? 0}, page=${start}..${offset + returned} (hasMore=${record.hasMore === true} nextOffset=${record.nextOffset === undefined ? 'null' : String(record.nextOffset)}), workspace=${workspace.id ?? '?'}(${workspace.name ?? '?'})`,
            `sessions: ${JSON.stringify(rows)}`,
          ].join('\n')
        }),
      },
      execute: async (args: Record<string, unknown>, exec: ToolExecLike) => {
        exec.signal?.throwIfAborted?.()
        const scoped = ensureCommanderScope(exec)
        if (scoped !== null) return scoped
        const parsed = parseSessionQueryArgs(args)
        if (!parsed.ok) return failure(parsed.code, parsed.message)
        const timestamp = now()
        const result = await querySessions({ ctx: deps.ctx, stores: deps.stores, workspaceRef: parsed.workspaceId, filter: parsed.filter, now: timestamp })
        if (!result.ok) return failure(result.code, result.message)
        return {
          total: result.total,
          offset: result.offset,
          limit: result.limit,
          returned: result.returned,
          hasMore: result.hasMore,
          ...(result.nextOffset !== undefined ? { nextOffset: result.nextOffset } : {}),
          now: formatLocalDateTime(timestamp),
          workspace: result.workspace,
          sessions: result.sessions,
        }
      },
    })
    const commander_task_report = wrap({
      name: 'commander_task_report',
      description: 'Organize a work-session report into task acceptance/timeline/status and report-level materials. Only organizes; does not judge acceptance. Item state is decided ONLY by acceptance[].evidence: a non-empty evidence marks the item evidence_present; missing/empty evidence marks it insufficient even when text/verify/derivedFromSeq are filled (verify is the display-only verification method and derivedFromSeq only locates the window event). Write the concrete observed result (tool output, command log, commit, file path, URL) into evidence. Optional conclusionTags add up to 5 short result keywords (each {text, tone}) shown on the review card bottom; they are stored with the report summary and never judge acceptance. Accepted from queued/running/blocked, and also from review when the task auto-moved there at turn end and still has reportPending=true (badge 「待报」); a successful report clears that marker. outcome=no_progress is not valid for an auto-reviewed task (use delivered/partial/blocked).',
      parameters: {
        taskId: { type: 'string', required: true, description: 'Task id' },
        sessionId: { type: 'string', required: true, description: 'Work session id bound to the task' },
        seqFrom: { type: 'number', required: true, description: 'Start seq of the report window (session event log)' },
        seqTo: { type: 'number', required: true, description: 'End seq of the report window' },
        outcome: { type: 'string', required: true, description: 'delivered|partial|blocked|no_progress' },
        acceptance: {
          type: 'array',
          required: true,
          items: { type: 'object', additionalProperties: true },
          description: 'Acceptance items: {text, verify?, evidence?, derivedFromSeq}. text and integer derivedFromSeq are required. evidence is what counts: only a non-empty evidence yields state=evidence_present; without it the item is insufficient regardless of verify (verification method) or derivedFromSeq (window locator).',
        },
        materials: {
          type: 'array',
          description: 'Report-level supporting materials: links, local documents, screenshots. Work-session present files are merged automatically.',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              kind: { type: 'string', required: true, enum: ['link', 'file', 'image'] },
              title: { type: 'string', required: true, description: 'Short user-facing title (≤200 chars)' },
              url: { type: 'string', description: 'http(s) URL for link or remote image' },
              path: { type: 'string', description: 'Local file path (workspace-relative or absolute under workspace/presented files)' },
              description: { type: 'string', description: 'Optional one-line description (≤500 chars)' },
              acceptanceIndex: { type: 'number', description: '0-based index into acceptance[] to associate this material with an item' },
              derivedFromSeq: { type: 'number', description: 'Session event seq this material came from; defaults to seqTo' },
            },
          },
        },
        summary: { type: 'string', required: true, description: 'Commander digest of the work session last reply (≤800 chars; Host stores it verbatim and does not verify the source text)' },
        conclusionTags: {
          type: 'array',
          items: { type: 'object', additionalProperties: true },
          description: 'Optional structured conclusions for the review card: 0–5 short keywords {text, tone}. Each text ≤16 chars (Host trims/dedups/clips and keeps the first 5); tone = positive|neutral|warn|risk — positive (achieved / evidenced), neutral (fact / scope / qualifier), warn (unverified / precondition / follow-up), risk (blocking / negative finding). Distill ONLY from this report window; never add new claims and do not restate evidence counts. Omit or [] when there is no conclusion to show; the same call replaces previous conclusionTags (historical-round tags follow the reportSummary archive).',
        },
      },
      output: {
        schema: {
          oneOf: [
            toolErrorSchema,
            {
              type: 'object',
              additionalProperties: false,
              properties: {
                taskId: { type: 'string', required: true },
                status: { type: 'string', required: true },
                evidenceState: { type: 'string', enum: ['complete', 'insufficient'], required: true },
                insufficient: { type: 'array', items: { type: 'string' } },
                materials: { type: 'number', required: true },
                materialWarnings: { type: 'array', items: { type: 'string' } },
              },
            },
          ],
        },
        render: textRender((value) => {
          const record = (value ?? {}) as { taskId?: string; status?: string; evidenceState?: string; insufficient?: string[]; materials?: number; materialWarnings?: string[]; ok?: boolean; code?: string; message?: string }
          if (record.ok === false) return `Rejected: ${record.code ?? '?'}${record.message !== undefined ? ` — ${record.message}` : ''}`
          const warning = (record.materialWarnings ?? []).length > 0 ? ` materialWarnings=${String((record.materialWarnings ?? []).length)}` : ''
          const gap = (record.insufficient ?? []).length > 0
            ? ` evidenceGap=item(s) without acceptance[].evidence; verify/derivedFromSeq do not count as evidence`
            : ''
          return `Report organized: taskId=${record.taskId ?? '?'} status=${record.status ?? '?'} evidenceState=${record.evidenceState ?? '?'} materials=${String(record.materials ?? 0)}${(record.insufficient ?? []).length > 0 ? ` insufficient=${(record.insufficient ?? []).length}` : ''}${gap}${warning}`
        }),
      },
      execute: async (args: Record<string, unknown>, exec: ToolExecLike) => {
        exec.signal?.throwIfAborted?.()
        const scoped = ensureCommanderScope(exec)
        if (scoped !== null) return scoped
        const taskId = asString(args.taskId)
        const sessionId = asString(args.sessionId)
        const seqFrom = typeof args.seqFrom === 'number' ? args.seqFrom : undefined
        const seqTo = typeof args.seqTo === 'number' ? args.seqTo : undefined
        const outcome = asString(args.outcome)
        const summary = asString(args.summary) ?? ''
        const conclusionTags = normalizeConclusionTags(args.conclusionTags)
        if (taskId === undefined || sessionId === undefined) return { ok: false, code: 'invalid_request', message: 'taskId and sessionId are required' }
        if (seqFrom === undefined || seqTo === undefined || !Number.isInteger(seqFrom) || !Number.isInteger(seqTo) || seqFrom > seqTo) {
          return { ok: false, code: 'invalid_request', message: 'seqFrom/seqTo must be integers with seqFrom <= seqTo' }
        }
        if (outcome === undefined || !['delivered', 'partial', 'blocked', 'no_progress'].includes(outcome)) {
          return { ok: false, code: 'invalid_request', message: 'outcome must be delivered|partial|blocked|no_progress' }
        }
        if (summary.length > REPORT_SUMMARY_MAX) return { ok: false, code: 'invalid_request', message: `summary exceeds ${REPORT_SUMMARY_MAX} characters` }
        // 决策 6：空 summary 的 report 拒绝——依赖边要按报告开闸，报告必须有可交接的结论。
        if (summary === '') return { ok: false, code: 'invalid_request', message: 'summary is required（报告档放行依赖报告结论，空 summary 不接受）' }
        const task = deps.stores.tasks.get(taskId)
        if (task === undefined) return { ok: false, code: 'unknown_task', message: `task '${taskId}' not found` }
        const currentRound = task.round ?? 1
        if (currentRound > 1 && task.primarySessionId !== undefined && task.primarySessionId !== '' && sessionId !== task.primarySessionId) {
          return { ok: false, code: 'conflict', message: `session '${sessionId}' is not the primary session of round ${currentRound}` }
        }
        const bound = task.primarySessionId === sessionId || task.assignments.includes(sessionId)
        if (!bound) return { ok: false, code: 'conflict', message: `session '${sessionId}' is not bound to task '${taskId}'` }
        const rawAcceptance = Array.isArray(args.acceptance) ? (args.acceptance as unknown[]) : []
        const parsedAcceptance: Array<{ text: string; verify?: string; evidence?: string; derivedFromSeq: number }> = []
        for (const item of rawAcceptance.slice(0, 40)) {
          const record = (item ?? {}) as Record<string, unknown>
          const text = asString(record.text)
          if (text === undefined) return { ok: false, code: 'invalid_request', message: 'each acceptance item requires text' }
          // evidence 是唯一的证据字段：非字符串会静默丢失并把条目误判成 insufficient，这里直接拒绝。
          if (record.evidence !== undefined && typeof record.evidence !== 'string') {
            return { ok: false, code: 'invalid_request', message: 'acceptance[].evidence must be a string (put the concrete observed result there; verify is only the method)' }
          }
          const verify = asString(record.verify)
          const evidence = asString(record.evidence)
          const derivedFromSeq = typeof record.derivedFromSeq === 'number' ? record.derivedFromSeq : undefined
          if (derivedFromSeq === undefined || !Number.isInteger(derivedFromSeq)) {
            return { ok: false, code: 'invalid_request', message: 'each acceptance item requires integer derivedFromSeq' }
          }
          parsedAcceptance.push({
            text,
            ...(verify !== undefined ? { verify } : {}),
            ...(evidence !== undefined ? { evidence } : {}),
            derivedFromSeq,
          })
        }
        // seq 区间校验（只读取 session 事件日志；不订阅/不改事件）。
        const events = await readSessionEvents(deps.ctx, sessionId)
        const seqs = events.map((event) => (typeof event.seq === 'number' ? event.seq : -1)).filter((seq) => seq >= 0)
        if (seqs.length > 0) {
          const minSeq = Math.min(...seqs)
          const maxSeq = Math.max(...seqs)
          if (seqFrom < minSeq || seqTo > maxSeq) {
            return { ok: false, code: 'invalid_request', message: `seq window ${seqFrom}..${seqTo} is outside session event range ${minSeq}..${maxSeq}` }
          }
          for (const item of parsedAcceptance) {
            if (item.derivedFromSeq < seqFrom || item.derivedFromSeq > seqTo) {
              return { ok: false, code: 'invalid_request', message: `acceptance derivedFromSeq ${item.derivedFromSeq} is outside report window ${seqFrom}..${seqTo}` }
            }
          }
        }
        // 回合结束自动进 review 的任务带 reportPending：report 仍必须能接收（否则报告永远进不来、标记卡死）。
        const autoReviewed = task.status === 'review' && task.reportPending !== undefined
        if (!(task.status === 'queued' || task.status === 'running' || task.status === 'blocked' || autoReviewed)) {
          return { ok: false, code: 'invalid_status', message: `commander_task_report 只接受 queued/running/blocked（或自动进 review 的待报任务）来源，当前 ${task.status}` }
        }
        const at = (deps.now ?? Date.now)()
        const nextStatus: TaskStatus = outcome === 'delivered' || outcome === 'partial' ? 'review' : outcome === 'blocked' ? 'blocked' : 'running'
        if (autoReviewed && nextStatus === 'running') {
          return { ok: false, code: 'invalid_request', message: '任务已因回合结束自动进入待验收；outcome=no_progress 不适用，请用 delivered/partial/blocked' }
        }
        // ARCHITECTURE §6 不变量 2：review 至少 1 条 acceptance（blocked/no_progress 允许空；契约复核 HIGH）。
        if (nextStatus === 'review' && parsedAcceptance.length === 0) {
          return { ok: false, code: 'invalid_request', message: 'review requires at least 1 acceptance item；如需报告无验收项请用 outcome=blocked 或 no_progress' }
        }
        if (nextStatus === 'blocked' && summary === '') {
          return { ok: false, code: 'invalid_request', message: 'outcome=blocked requires a non-empty summary as the block reason' }
        }
        // report(blocked) 与 commander_task_update(block) 同语义：先停 queued/running 工作会话；失败不落报告、不写 blocked。
        const stop = nextStatus === 'blocked'
          ? await stopTaskSessions(deps.ctx, deps.stores, taskId, deps.onDiagnostic)
          : { attempted: 0, stopped: [] as string[], skipped: [] as string[], failed: [] as Array<{ sessionId: string; message: string }> }
        if (stop.failed.length > 0) {
          const detail = stop.failed.map((item) => `${item.sessionId}: ${item.message}`).join('; ').slice(0, 600)
          return { ok: false, code: 'delivery_failed', message: `报告受阻前停止工作会话失败：${detail}` }
        }
        const stoppedSuffix = stop.stopped.length > 0 ? `；已停止 ${stop.stopped.length} 个关联会话` : ''
        // 证据口径（唯一）：只看 acceptance[].evidence。非空 → evidence_present，缺省/空串 → insufficient。
        // verify 是给人看的「验证方法」、derivedFromSeq 只做窗口定位，二者都不计入证据（不要放宽成它们）。
        const acceptance = parsedAcceptance.map((item) => ({
          id: createId('task').replace(/^task_/, 'acc_'),
          text: item.text,
          ...(item.verify !== undefined ? { verify: item.verify } : {}),
          ...(item.evidence !== undefined ? { evidence: item.evidence } : {}),
          source: 'commander' as const,
          derivedFrom: { sessionId, seq: item.derivedFromSeq },
          state: item.evidence !== undefined && item.evidence !== '' ? ('evidence_present' as const) : ('insufficient' as const),
        }))
        const insufficient = acceptance.filter((item) => item.state === 'insufficient').map((item) => item.text)
        const workspaceRoot = deps.stores.workspaces.get(task.workspaceId)?.path
          ?? (deps.stores.config.get().commander.workspacePath !== '' ? deps.stores.config.get().commander.workspacePath : undefined)
        const materialResult = await buildReportMaterials({
          events,
          seqFrom,
          seqTo,
          sessionId,
          ...(workspaceRoot !== undefined && workspaceRoot !== '' ? { workspaceRoot } : {}),
          rawMaterials: Array.isArray(args.materials) ? args.materials : [],
          acceptance,
        })
        const reportFields = (current: TaskRecord) => ({
          reportOutcome: outcome as NonNullable<TaskRecord['reportOutcome']>,
          acceptance,
          // summary 原文落库（看板抽屉「整理报告」行展示）；空串不写，保留上一次的摘要。
          ...(summary !== '' ? {
            reportSummary: {
              text: summary, at, round: currentRound,
              ...(conclusionTags.length > 0 ? { conclusionTags } : {}),
            },
          } : {}),
          // 材料每次重建（含 present 自动归并）；没有材料也写空数组，避免上一轮/上一次残留。
          reportMaterials: materialResult.materials,
        })
        if (nextStatus === task.status) {
          // 同状态只更新报告数据：running→running（no_progress）、blocked→blocked、以及自动进 review 后的 delivered/partial。
          const updated = await deps.stores.tasks.update(taskId, (current) => {
            const next = {
              ...current,
              ...reportFields(current),
              ...(nextStatus === 'blocked' ? { block: { reason: summary, code: 'report_blocked', since: at } } : {}),
              lastActivityAt: at,
              updatedAt: at,
              timeline: appendTimeline(current.timeline, {
                at,
                type: 'report',
                round: currentRound,
                actor: 'commander',
                ...(nextStatus === 'blocked' ? { reason: summary } : {}),
                text: `整理报告：outcome=${outcome}，验收 ${acceptance.length} 条（证据不足 ${insufficient.length}），材料 ${materialResult.materials.length} 项${stoppedSuffix}`,
              }),
            }
            // 报告到达即清「待报」：卡片回到正常待验收。
            if (next.reportPending !== undefined) delete next.reportPending
            return next
          }, task.version)
          deps.onTaskChanged?.(updated)
          if (nextStatus === 'review') await deps.dependencyNotifier?.afterHandoff?.(taskId, 'report')
          else if (nextStatus === 'blocked') await deps.dependencyNotifier?.afterReportBlocked?.(taskId)
          return {
            taskId,
            status: updated.status,
            evidenceState: insufficient.length === 0 ? 'complete' : 'insufficient',
            ...(insufficient.length > 0 ? { insufficient } : {}),
            materials: materialResult.materials.length,
            ...(materialResult.warnings.length > 0 ? { materialWarnings: materialResult.warnings } : {}),
          }
        }
        const transition = await transitionTask(
          { stores: deps.stores, now: () => at, ...(deps.onTaskChanged !== undefined ? { onTaskChanged: deps.onTaskChanged } : {}) },
          {
            taskId,
            to: nextStatus,
            actor: 'commander_tool',
            round: currentRound,
            timelineType: 'report',
            timelineText: `整理报告：outcome=${outcome}，验收 ${acceptance.length} 条（证据不足 ${insufficient.length}），材料 ${materialResult.materials.length} 项${stoppedSuffix}`,
            timelineExtra: {
              actor: 'commander',
              ...(nextStatus === 'blocked' ? { reason: summary } : {}),
            },
            ...(nextStatus === 'blocked' ? { context: { blockReason: summary } } : { context: { acceptanceCount: acceptance.length } }),
            mutate: (current, reportAt) => ({
              ...reportFields(current),
              ...(nextStatus === 'blocked' ? { block: { reason: summary, code: 'report_blocked', since: reportAt } } : {}),
            }),
          },
        )
        if (!transition.ok) return { ok: false, code: transition.code, message: transition.message }
        const updated = transition.task
        if (nextStatus === 'review') await deps.dependencyNotifier?.afterHandoff?.(taskId, 'report')
        else if (nextStatus === 'blocked') await deps.dependencyNotifier?.afterReportBlocked?.(taskId)
        return {
          taskId,
          status: updated.status,
          evidenceState: insufficient.length === 0 ? 'complete' : 'insufficient',
          ...(insufficient.length > 0 ? { insufficient } : {}),
          materials: materialResult.materials.length,
          ...(materialResult.warnings.length > 0 ? { materialWarnings: materialResult.warnings } : {}),
        }
      },
    })
    const steerAuditSchema = {
      type: 'object',
      additionalProperties: false,
      properties: {
        at: { type: 'number', required: true },
        by: { type: 'string', enum: ['commander'], required: true },
        commanderSessionId: { type: 'string', required: true },
        taskId: { type: 'string', required: true },
        sessionId: { type: 'string', required: true },
        round: { type: 'number', required: true },
        chars: { type: 'number', required: true },
        requestId: { type: 'string', required: true },
        steerKey: { type: 'string', required: true },
        eventSeq: { type: 'number' },
      },
    }
    const commander_task_steer = wrap({
      name: 'commander_task_steer',
      description: 'Append a steering instruction to the CURRENT running work session of a task. It only appends to the Agent next-step inbox: never replaces the dispatch prompt, never cancels the turn, never interrupts the in-flight tool call, and never changes task status. The target must have task.status=running and a live Agent.status=running; otherwise it returns not_running (wait for the [session-reply] turn end, then use commander_task_report or commander_task_dispatch). It is not a report or continuation channel, and it cannot create sessions or bypass dispatch confirmation. Retries with the same requestId are idempotent (action=duplicate); without requestId, the same instruction in the same round is deduped. instruction is limited to 4000 characters; requestId to 64. Use it for mid-turn scope changes, corrections, urgent instructions to stop the current sub-work, or adding another task conclusion. To actually terminate the session use commander_task_update(action=cancel|block), not steering.',
      parameters: {
        taskId: { type: 'string', required: true, description: 'Task id whose current round work session should receive the instruction' },
        instruction: { type: 'string', required: true, description: 'Additional instruction text (1..4000 chars; appended to the running work session as a user-role steering message, does not replace the original task goal)' },
        sessionId: { type: 'string', description: 'Optional; must equal the current round primary work session id (prevents steering an old round/shared session)' },
        requestId: { type: 'string', description: 'Optional idempotency key (<=64 chars). Retries with the same key are deduped; a distinct instruction needs a new key.' },
      },
      output: {
        schema: {
          oneOf: [
            toolErrorSchema,
            {
              type: 'object',
              additionalProperties: false,
              properties: {
                taskId: { type: 'string', required: true },
                sessionId: { type: 'string', required: true },
                round: { type: 'number', required: true },
                action: { type: 'string', enum: ['appended', 'duplicate'], required: true },
                taskStatus: { type: 'string', enum: ['running'], required: true },
                requestId: { type: 'string', required: true },
                steerKey: { type: 'string', required: true },
                audit: { ...steerAuditSchema, required: true },
              },
            },
          ],
        },
        render: textRender((value) => {
          const record = (value ?? {}) as {
            ok?: boolean
            code?: string
            message?: string
            taskId?: string
            sessionId?: string
            round?: number
            action?: string
            requestId?: string
            steerKey?: string
            audit?: { chars?: number; eventSeq?: number; at?: number }
          }
          if (record.ok === false) return `Rejected: ${record.code ?? '?'}${record.message !== undefined ? ` — ${record.message}` : ''}`
          const seq = record.audit?.eventSeq !== undefined ? ` eventSeq=${record.audit.eventSeq}` : ''
          return `${record.action === 'duplicate' ? 'Already steered' : 'Steered'}: taskId=${record.taskId ?? '?'} sessionId=${record.sessionId ?? '?'} round=${record.round ?? '?'} requestId=${record.requestId ?? '?'} chars=${record.audit?.chars ?? '?'}${seq} at=${record.audit?.at ?? '?'}`
        }),
      },
      execute: async (args: Record<string, unknown>, exec: ToolExecLike) => {
        exec.signal?.throwIfAborted?.()
        const scoped = ensureCommanderScope(exec)
        if (scoped !== null) return scoped
        const taskId = asString(args.taskId)
        if (taskId === undefined) return failure('invalid_request', 'taskId is required')
        const sessionId = asString(args.sessionId)
        const requestId = asString(args.requestId)
        const result = await steering.steer({
          taskId,
          instruction: typeof args.instruction === 'string' ? args.instruction : '',
          ...(sessionId !== undefined ? { sessionId } : {}),
          ...(requestId !== undefined ? { requestId } : {}),
        })
        return result
      },
    })
    const commander_comment_reply = wrap({
      name: 'commander_comment_reply',
      description: 'Reply to one top-level user comment identified by reply_to_commentId. The comment id uniquely resolves its owning task. Writes the reply into the independent task comment store and projects it into the task detail timeline; it never changes task status, round, pendingInstruction, dispatch state or a work session. Only the current commander session may call it; the target must be a top-level user comment (not a reply). Retries with the same requestId are idempotent.',
      parameters: {
        reply_to_commentId: { type: 'string', required: true, description: 'Id of the top-level user comment to reply to; it uniquely resolves the owning task' },
        text: { type: 'string', required: true, description: 'Reply text (1..4000 chars)' },
        requestId: { type: 'string', required: true, description: 'Idempotency key (8..64 chars of [A-Za-z0-9_-])' },
      },
      output: {
        schema: {
          oneOf: [
            toolErrorSchema,
            {
              type: 'object',
              additionalProperties: false,
              properties: {
                ok: { type: 'boolean', enum: [true], required: true },
                taskId: { type: 'string', required: true },
                reply_to_commentId: { type: 'string', required: true },
                replyId: { type: 'string', required: true },
                at: { type: 'number', required: true },
                duplicate: { type: 'boolean', required: true },
              },
            },
          ],
        },
        render: textRender((value) => {
          const record = (value ?? {}) as { ok?: boolean; code?: string; message?: string; taskId?: string; reply_to_commentId?: string; replyId?: string; duplicate?: boolean }
          if (record.ok === false) return `Rejected: ${record.code ?? '?'}${record.message !== undefined ? ` — ${record.message}` : ''}`
          return `${record.duplicate === true ? 'Already replied' : 'Replied'}: taskId=${record.taskId ?? '?'} reply_to_commentId=${record.reply_to_commentId ?? '?'} replyId=${record.replyId ?? '?'}`
        }),
      },
      execute: async (args: Record<string, unknown>, exec: ToolExecLike) => {
        exec.signal?.throwIfAborted?.()
        const scoped = ensureCommanderScope(exec)
        if (scoped !== null) return scoped
        if (deps.taskComments === undefined) return failure('internal', 'task comments are unavailable')
        // 旧签名不再兼容：taskId 被移除，commentId 改名为 reply_to_commentId。
        if ('taskId' in args) return failure('invalid_request', 'taskId is no longer accepted; reply_to_commentId uniquely resolves the task')
        if ('commentId' in args) return failure('invalid_request', 'commentId was renamed to reply_to_commentId')
        const replyToCommentId = asString(args.reply_to_commentId)
        const requestId = asString(args.requestId)
        const text = typeof args.text === 'string' ? args.text : ''
        if (replyToCommentId === undefined) return failure('invalid_request', 'reply_to_commentId is required')
        if (requestId === undefined) return failure('invalid_request', 'requestId is required')
        const result = await deps.taskComments.reply({
          replyToCommentId,
          text,
          requestId,
          commanderSessionId: deps.commanderSessionId(),
        })
        if (!result.ok) return failure(result.code, result.message)
        return {
          ok: true as const,
          taskId: result.task.id,
          reply_to_commentId: result.comment.parentId ?? replyToCommentId,
          replyId: result.comment.id,
          at: result.comment.at,
          duplicate: result.duplicate,
        }
      },
    })
    return { commander_task_create, commander_task_get, commander_task_update, commander_task_dispatch, commander_task_list, commander_task_report, commander_task_steer, commander_comment_reply, commander_workspace_list, commander_workspace_update, commander_session_list }
  }
  const safeBuildSpecs = (): Record<CommanderToolName, unknown> | null => {
    try {
      return buildSpecs()
    } catch (error) {
      deps.onDiagnostic?.(`[commander] defineTool failed: ${String((error as Error)?.message ?? error)}`)
      return null
    }
  }

  /** 指挥官会话判定：root agent 只有 `id`，其它形态看 session；每次 step 求值（绑定可后置）。 */
  const commanderOnly = (context: { agent?: ToolAgentLike }): boolean => {
    const sessionId = agentSessionIdOf(context?.agent)
    return sessionId !== undefined && sessionId === deps.commanderSessionId()
  }

  /** DSH 0.3.x：把当前所有 live Agent 的工具可见性同步到当前指挥官会话。 */
  const syncAgentToolAccess = (): void => {
    const registry = agentToolRegistry
    if (registry === null) return
    const agents = (() => {
      try {
        return deps.ctx.get('agents') as AgentsService | undefined
      } catch {
        return undefined
      }
    })()
    let list: unknown[] = []
    try {
      list = typeof agents?.list === 'function' ? (agents.list() as unknown[]) : []
    } catch (error) {
      deps.onDiagnostic?.(`[commander] agents.list failed during tool sync: ${String((error as Error)?.message ?? error)}`)
      return
    }
    for (const agent of list) syncAgentToolAccessOne(agent, registry)
  }
  const syncAgentToolAccessOne = (agent: unknown, registry: AgentToolRegistryLike = agentToolRegistry as AgentToolRegistryLike): void => {
    if (registry === null) return
    const sessionId = agentSessionIdOf(agent as ToolAgentLike)
    const allowed = sessionId !== undefined && sessionId === deps.commanderSessionId()
    try {
      registry.set(agent, allowed ? [...agentToolNames] : [])
    } catch (error) {
      deps.onDiagnostic?.(`[commander] AgentToolRegistry.set failed${sessionId !== undefined ? ` for '${sessionId}'` : ''}: ${String((error as Error)?.message ?? error)}`)
    }
  }

  return {
    /** 延迟加载 defineTool 与 DSH 0.3.x 的 AgentToolRegistry（install 之前调用）。 */
    async prepare(anchor?: string): Promise<void> {
      const [defineToolFn, registryCtor] = await Promise.all([
        (deps.defineToolLoader ?? (() => loadDefineTool(anchor)))(),
        (deps.agentToolRegistryLoader ?? (() => loadAgentToolRegistry(anchor)))(),
      ])
      defineTool = defineToolFn
      agentToolRegistryCtor = registryCtor ?? null
    },
    /**
     * 在插件 apply 里注册一次：11 个工具归属本插件（插件面板才能正确识别来源），并把可见性/可调用性
     * 限定到当前指挥官会话（其它 agent 的 system prompt 看不到）。
     *
     * DSH 0.3.x 使用 `ctx.tools.include(AgentToolRegistry)` 并对每个 Agent 调用
     * `registry.set(agent, names)`；DSH 0.2.x 退回 `ctx.tools.register(definition, { when })`。
     * 注册/引入必须经 `ctx.inject(['tools'], scoped => scoped.tools)` 的属性访问器：cordis 只在
     * **属性访问服务**时发 `internal/get`（reader=访问方），插件面板（dsh-context / capability-settings）
     * 靠这个信号认注册方；`ctx.get('tools')` 拿到的裸实例不发信号，归属就会回退到「最近一次读
     * tools 的 fiber」，而 agent 作用域 fiber 的名字是 `scope`（@deepseek-ai/dsh-scope 的
     * createScope 用一个名为 scope 的空插件挂 fiber）——工具于是被标成 `scope` 而不是本插件。
     * 返回 false 表示 tools 服务缺失或全部注册失败（调用方按诊断日志降级）。
     */
    install(): boolean {
      const service = probeToolsService(deps.ctx)
      if (service?.register === undefined && service?.include === undefined) {
        deps.onDiagnostic?.('[commander] tools service is unavailable; commander tools are not registered')
        return false
      }
      const specs = (toolsSpecs ??= safeBuildSpecs())
      if (specs === null) return false
      const registerLegacy = (tools: ToolServiceLike): boolean => {
        let registeredCount = 0
        for (const name of COMMANDER_TOOL_NAMES) {
          try {
            const dispose = tools.register?.(specs[name], { when: commanderOnly })
            if (typeof dispose === 'function') disposers.push(dispose)
            registeredCount += 1
          } catch (error) {
            deps.onDiagnostic?.(`[commander] tool '${name}' registration failed: ${String((error as Error)?.message ?? error)}`)
          }
        }
        if (registeredCount === 0) {
          deps.onDiagnostic?.('[commander] no commander tool could be registered')
          return false
        }
        return true
      }
      const registerViaAgentRegistry = (tools: ToolServiceLike): boolean => {
        const Ctor = agentToolRegistryCtor
        if (Ctor === null || typeof tools.include !== 'function') return false
        const registry = new Ctor()
        const names: CommanderToolName[] = []
        for (const name of COMMANDER_TOOL_NAMES) {
          try {
            const dispose = registry.register(specs[name])
            if (typeof dispose === 'function') disposers.push(dispose)
            names.push(name)
          } catch (error) {
            deps.onDiagnostic?.(`[commander] tool '${name}' registration failed: ${String((error as Error)?.message ?? error)}`)
          }
        }
        if (names.length === 0) {
          deps.onDiagnostic?.('[commander] no commander tool could be registered')
          return false
        }
        try {
          const disposeInclude = tools.include(registry)
          if (typeof disposeInclude === 'function') disposers.push(disposeInclude)
        } catch (error) {
          deps.onDiagnostic?.(`[commander] AgentToolRegistry include failed: ${String((error as Error)?.message ?? error)}`)
          for (const dispose of disposers.splice(0).reverse()) {
            try { dispose() } catch { /* 幂等 */ }
          }
          return false
        }
        agentToolRegistry = registry
        agentToolNames = names
        syncAgentToolAccess()
        // 晚创建的 Agent（新建/恢复）也要按当前绑定授予或收回工具；旧宿主走 when 不需要。
        try {
          const off = deps.ctx.on?.('agent/created', (...args: unknown[]) => {
            const payload = args[0] as { agent?: unknown } | undefined
            if (payload?.agent !== undefined) syncAgentToolAccessOne(payload.agent, registry)
          })
          if (typeof off === 'function') removeAgentCreatedListener = off
        } catch (error) {
          deps.onDiagnostic?.(`[commander] agent/created listener failed: ${String((error as Error)?.message ?? error)}`)
        }
        return true
      }
      const registerAll = (tools: ToolServiceLike): boolean => {
        // DSH 0.3.x：ToolsService 有 include（旧 0.2.x 没有）。
        if (typeof tools.include === 'function') {
          if (agentToolRegistryCtor === null) {
            deps.onDiagnostic?.('[commander] AgentToolRegistry is unavailable; commander tools are not registered')
            return false
          }
          return registerViaAgentRegistry(tools)
        }
        return registerLegacy(tools)
      }
      // 宿主已把 tools 注入本 ctx（插件声明过 inject）时，属性访问可用，直接走带身份的访问器。
      const accessed = readToolsAccessor(deps.ctx)
      if (accessed?.register !== undefined || accessed?.include !== undefined) return registerAll(accessed)
      const inject = deps.ctx.inject?.bind(deps.ctx)
      if (inject !== undefined) {
        // 等 tools 就绪；已就绪时 cordis 同步回调（宿主现状），注册语义与旧路径一致。
        inject(['tools'], (scoped) => {
          registerAll(readToolsAccessor(scoped) ?? service)
        })
        // tools 已探活存在：即便回调延后，也不该按“服务缺失”告警。
        return true
      }
      // 旧宿主没有 inject：退回裸实例注册（归属信号缺失，但工具仍可用）。
      return registerAll(service)
    },
    /** 绑定/换任后同步 DSH 0.3.x 的按 Agent 工具可见性（旧宿主 no-op）。 */
    sync(): void {
      syncAgentToolAccess()
    },
    specs(): Record<CommanderToolName, unknown> | null {
      toolsSpecs ??= safeBuildSpecs()
      return toolsSpecs
    },
    dispose(): void {
      try { removeAgentCreatedListener?.() } catch { /* 幂等 */ }
      removeAgentCreatedListener = undefined
      // 先移除 include，再注销工具定义（disposers 逆序：先 include 后各工具）。
      for (const dispose of [...disposers].reverse()) {
        try {
          dispose()
        } catch {
          /* 幂等 */
        }
      }
      disposers.length = 0
      agentToolRegistry = null
      agentToolNames = []
    },
  }
}

export type CommanderTools = ReturnType<typeof createCommanderTools>
