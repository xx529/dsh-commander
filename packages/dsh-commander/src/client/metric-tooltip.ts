/**
 * 任务卡元信息 chip 悬停浮窗（8 类：duration / steps / tokens / context / agents / capability / priority / model）
 * 的纯内容模型。设计依据：docs/design/task-card-metric-tooltips-2026-12-30.md §2/§3。
 *
 * 本模块不依赖 React / DOM，只负责把「卡片上这一枚 chip 的真实数据」构建成浮窗内容：
 * 标题、kicker、hero、摘要行、列表项与降级提示。`MetricTooltip.tsx` 只做只读渲染与定位/悬停交互。
 */
import type { TaskRuntimeView, TaskSessionAgentTaskView, TaskSessionAgentView, TaskSessionMembersView, TaskSessionModelView } from './types.ts'
import type { BoardCapabilityBadge } from './board.ts'
import {
  boardCapabilityCountText, formatBoardTime, formatExactTokenCount, formatRoundTokens, formatRunDuration, priorityLabelKey,
} from './board.ts'

export type MetricTooltipTranslate = (key: string, vars?: Record<string, string | number>) => string

/** 可悬停的 8 类 chip；verdict 不在此列（不做悬停）。 */
export type MetricTooltipKind = 'duration' | 'steps' | 'tokens' | 'context' | 'agents' | 'capability' | 'priority' | 'model'

export const METRIC_TOOLTIP_KINDS: readonly MetricTooltipKind[] = [
  'duration', 'steps', 'tokens', 'context', 'agents', 'capability', 'priority', 'model',
]

export function isMetricTooltipKind(value: unknown): value is MetricTooltipKind {
  return typeof value === 'string' && (METRIC_TOOLTIP_KINDS as readonly string[]).includes(value)
}

/** 与 BoardPage 的 ContextUsageView 同形（上下文占用 pct / 已用 / 窗口）。 */
export interface MetricTooltipContextUsage {
  pct?: number | undefined
  usedTokens?: number | undefined
  windowTokens?: number | undefined
}

/**
 * 一枚 chip 的浮窗原始数据源。由 BoardCardMetrics 在渲染每枚 chip 时登记，
 * 浮窗内容实时从这份数据重新构建（SSE 更新 / running 计时都会原地刷新）。
 */
export interface MetricTooltipSource {
  kind: MetricTooltipKind
  runtime?: TaskRuntimeView | undefined
  contextUsage?: MetricTooltipContextUsage | undefined
  members?: TaskSessionMembersView | undefined
  sessionAgents?: readonly TaskSessionAgentView[] | undefined
  capability?: BoardCapabilityBadge | null | undefined
  priority?: string | undefined
  priorityText?: string | undefined
  sessionModel?: TaskSessionModelView | undefined
}

export interface MetricTooltipRow {
  label: string
  value: string
  /** 行的读屏完整值（精确 token 原值等）；有值时作为 aria-label。 */
  ariaLabel?: string
}

export interface MetricTooltipTokenItem {
  name: string
  value: string
  ariaLabel: string
}

export type MetricTooltipAgentTone = 'working' | 'idle' | 'unknown'
export type MetricTooltipAgentTaskTone = 'running' | 'pending' | 'done' | 'claimed' | 'none'

export interface MetricTooltipAgentItem {
  id: string
  name: string
  tone: MetricTooltipAgentTone
  statusLabel: string
  teammateBadge?: string
  /** 任务行文本（单行省略；完整值在 taskAriaLabel）。diagnostic 行没有任务行。 */
  taskText?: string
  taskTone?: MetricTooltipAgentTaskTone
  taskAriaLabel?: string
  /** 无任务板任务时的「委托：{label}」。 */
  subText?: string
}

export type CapabilityTypeKey = 'MCP' | 'SKILL' | 'Plugin' | 'unknown'
export type CapabilityScopeKey = 'global' | 'project' | 'external' | 'unknown'

/** 类型顺序：MCP → SKILL → Plugin → 未知（设计 §3.6）。 */
export const CAPABILITY_TYPE_ORDER: readonly CapabilityTypeKey[] = ['MCP', 'SKILL', 'Plugin', 'unknown']

export interface MetricTooltipCapabilityItem {
  name: string
  /** null = 只有名称的旧数据降级：不渲染类型图标；'unknown' = 单个 kind 缺失，用 unknown 图标。 */
  type: CapabilityTypeKey | null
  /** null = 只有名称的旧数据降级：不渲染来源胶囊；'unknown' = 单个 source 缺失，用「未知」胶囊。 */
  scope: CapabilityScopeKey | null
}

export interface MetricTooltipTypeCount {
  type: CapabilityTypeKey
  count: number
}

export interface MetricTooltipContent {
  kind: MetricTooltipKind
  title: string
  /** 头部右侧文案；capability 的图标计数用 typeCounts 表达。 */
  kicker?: string
  hero: string
  rows: MetricTooltipRow[]
  notes: string[]
  tokens?: MetricTooltipTokenItem[]
  agents?: MetricTooltipAgentItem[]
  typeCounts?: MetricTooltipTypeCount[]
  capabilities?: MetricTooltipCapabilityItem[]
}

export function capabilityTypeLabel(type: CapabilityTypeKey, t: MetricTooltipTranslate): string {
  if (type === 'MCP') return t('board.metricTip.capability.type.mcp')
  if (type === 'SKILL') return t('board.metricTip.capability.type.skill')
  if (type === 'Plugin') return t('board.metricTip.capability.type.plugin')
  return t('board.metricTip.capability.type.unknown')
}

export function capabilityScopeLabel(scope: CapabilityScopeKey, t: MetricTooltipTranslate): string {
  if (scope === 'global') return t('board.metricTip.capability.scope.global')
  if (scope === 'project') return t('board.metricTip.capability.scope.project')
  if (scope === 'external') return t('board.metricTip.capability.scope.external')
  return t('board.metricTip.capability.scope.unknown')
}

export function capabilityTypeAriaLabel(type: CapabilityTypeKey, t: MetricTooltipTranslate): string {
  return t('board.metricTip.capability.typeAria', { type: capabilityTypeLabel(type, t) })
}

/** 与 chip 同口径：sessionRunning && endedAt === undefined → 计时中（每秒刷新）。 */
export function metricTooltipTicking(runtime: TaskRuntimeView): boolean {
  return runtime.sessionRunning === true && runtime.endedAt === undefined
}

/** 与 chip 同口径的 elapsed：冻结时用 elapsedMs；计时中用 now - startedAt。非法按 0。 */
export function metricTooltipElapsed(runtime: TaskRuntimeView, now: number): number {
  const ticking = metricTooltipTicking(runtime)
  const end = runtime.endedAt ?? (ticking ? now : undefined)
  if (end === undefined) return runtime.elapsedMs
  return Math.max(0, end - runtime.startedAt)
}

function roundKicker(runtime: TaskRuntimeView, t: MetricTooltipTranslate): string | undefined {
  if (typeof runtime.round !== 'number' || !Number.isFinite(runtime.round)) return undefined
  return t('board.metricTip.round', { round: String(runtime.round) })
}

function validTokenNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function shortSessionId(id: string): string {
  return id.length > 8 ? id.slice(0, 8) : id
}

function agentDisplayName(agent: TaskSessionAgentView): string {
  if (agent.diagnostic === true) return shortSessionId(String(agent.id))
  for (const candidate of [agent.name, agent.rawName, agent.label]) {
    if (typeof candidate === 'string' && candidate.trim() !== '') return candidate.trim()
  }
  return shortSessionId(String(agent.id))
}

/* --------------------------------------------------------------------------
 * §3.1 运行时长
 * ------------------------------------------------------------------------ */
function buildDuration(source: MetricTooltipSource, t: MetricTooltipTranslate, now: number): MetricTooltipContent | null {
  const runtime = source.runtime
  if (runtime === undefined) return null
  const ticking = metricTooltipTicking(runtime)
  const elapsed = metricTooltipElapsed(runtime, now)
  const rows: MetricTooltipRow[] = []
  const todayLabel = t('board.time.today')
  const started = formatBoardTime(runtime.startedAt, { todayLabel, now })
  if (started !== '') rows.push({ label: t('board.metricTip.duration.started'), value: started })
  if (runtime.endedAt !== undefined) {
    const ended = formatBoardTime(runtime.endedAt, { todayLabel, now })
    if (ended !== '') rows.push({ label: t('board.metricTip.duration.ended'), value: ended })
  }
  rows.push({
    label: t('board.metricTip.status'),
    value: ticking ? t('board.metricTip.statusRunning') : t('board.metricTip.statusFrozen'),
  })
  const kicker = roundKicker(runtime, t)
  return {
    kind: 'duration',
    title: t('board.metricTip.duration.title'),
    ...(kicker === undefined ? {} : { kicker }),
    hero: formatRunDuration(elapsed, t),
    rows,
    notes: [],
  }
}

/* --------------------------------------------------------------------------
 * §3.2 步数
 * ------------------------------------------------------------------------ */
function buildSteps(source: MetricTooltipSource, t: MetricTooltipTranslate): MetricTooltipContent | null {
  const runtime = source.runtime
  if (runtime === undefined) return null
  const ticking = metricTooltipTicking(runtime)
  const steps = runtime.steps
  const hero = typeof steps === 'number' && Number.isFinite(steps) && steps >= 0
    ? t('board.metricTip.steps.value', { steps: String(Math.trunc(steps)) })
    : '—'
  const kicker = roundKicker(runtime, t)
  return {
    kind: 'steps',
    title: t('board.metricTip.steps.title'),
    ...(kicker === undefined ? {} : { kicker }),
    hero,
    rows: [
      { label: t('board.metricTip.steps.scope'), value: t('board.metricTip.steps.scopeValue') },
      {
        label: t('board.metricTip.status'),
        value: ticking ? t('board.metricTip.statusRunning') : t('board.metricTip.statusFrozen'),
      },
    ],
    notes: [],
  }
}

/* --------------------------------------------------------------------------
 * §3.3 本轮 Token
 * ------------------------------------------------------------------------ */
function buildTokens(source: MetricTooltipSource, t: MetricTooltipTranslate): MetricTooltipContent | null {
  const runtime = source.runtime
  if (runtime === undefined) return null
  const main = runtime.roundTokens
  const total = runtime.roundTokensTotal ?? main
  if (total === undefined) return null
  const hasTotal = runtime.roundTokensTotal !== undefined
  const partial = runtime.roundTokensComplete === false
  const byAgent: readonly unknown[] | undefined = Array.isArray(runtime.roundTokensByAgent)
    ? runtime.roundTokensByAgent
    : undefined
  const agentsDirectory: readonly TaskSessionAgentView[] = Array.isArray(source.sessionAgents) ? source.sessionAgents : []

  // 子合计：优先 Host 聚合；缺失但存在分项数组时，只对「已知 tokens」求和，不把缺失当 0。
  let subtotal: number | undefined = runtime.roundTokensSubagents
  if (subtotal === undefined && byAgent !== undefined) {
    let sum = 0
    let any = false
    for (const raw of byAgent) {
      const entry = raw as { tokens?: unknown } | null
      if (entry !== null && typeof entry === 'object' && validTokenNumber(entry.tokens)) {
        sum += entry.tokens
        any = true
      }
    }
    if (any) subtotal = sum
  }

  const rows: MetricTooltipRow[] = []
  const mainName = t('board.metricTip.tokens.mainSession')
  const mainExact = formatExactTokenCount(main)
  rows.push({
    label: mainName,
    value: formatRoundTokens(main),
    ...(validTokenNumber(main)
      ? { ariaLabel: t('board.metricTip.tokens.rowAria', { name: mainName, tokens: mainExact }) }
      : {}),
  })

  const hasChildDetail = byAgent !== undefined && byAgent.length > 0
  if (subtotal !== undefined && (byAgent === undefined || hasChildDetail || subtotal > 0)) {
    const count = byAgent !== undefined ? byAgent.length : undefined
    const label = count === undefined
      ? t('board.metricTip.tokens.subagentsPlain')
      : t('board.metricTip.tokens.subagents', { n: String(count) })
    rows.push({
      label,
      value: `${partial ? '≥' : ''}${formatRoundTokens(subtotal)}`,
      ...(validTokenNumber(subtotal)
        ? { ariaLabel: t('board.metricTip.tokens.rowAria', { name: label, tokens: formatExactTokenCount(subtotal) }) }
        : {}),
    })
  }

  const notes: string[] = []
  if (partial) {
    notes.push(runtime.roundTokensMissing !== undefined
      ? t('board.metricTip.tokens.missing', { n: String(runtime.roundTokensMissing) })
      : t('board.metricTip.tokens.listIncomplete'))
  }

  let tokens: MetricTooltipTokenItem[] | undefined
  if (byAgent !== undefined) {
    const entries: { sessionId: string; tokens?: number | undefined; missing?: boolean | undefined }[] = []
    for (const raw of byAgent) {
      if (raw === null || typeof raw !== 'object') continue
      const entry = raw as { sessionId?: unknown; tokens?: unknown; missing?: unknown }
      if (typeof entry.sessionId !== 'string' || entry.sessionId === '') continue
      entries.push({
        sessionId: entry.sessionId,
        tokens: validTokenNumber(entry.tokens) ? entry.tokens : undefined,
        missing: entry.missing === true,
      })
    }
    const bySession = new Map<string, { sessionId: string; tokens?: number | undefined; missing?: boolean | undefined }>()
    for (const entry of entries) if (!bySession.has(entry.sessionId)) bySession.set(entry.sessionId, entry)

    const ordered: { name: string; entry: { sessionId: string; tokens?: number | undefined; missing?: boolean | undefined } }[] = []
    const seen = new Set<string>()
    for (const agent of agentsDirectory) {
      const id = typeof agent.id === 'string' ? agent.id : ''
      if (id === '' || seen.has(id)) continue
      const entry = bySession.get(id)
      if (entry === undefined) continue
      seen.add(id)
      ordered.push({ name: agentDisplayName(agent), entry })
    }
    for (const entry of entries) {
      if (seen.has(entry.sessionId)) continue
      seen.add(entry.sessionId)
      const agent = agentsDirectory.find(item => item.id === entry.sessionId)
      ordered.push({ name: agent === undefined ? shortSessionId(entry.sessionId) : agentDisplayName(agent), entry })
    }
    tokens = ordered.map(({ name, entry }) => {
      const hasTokens = !entry.missing && validTokenNumber(entry.tokens)
      return {
        name,
        value: hasTokens ? formatRoundTokens(entry.tokens) : '—',
        ariaLabel: hasTokens
          ? t('board.metricTip.tokens.rowAria', { name, tokens: formatExactTokenCount(entry.tokens) })
          : t('board.metricTip.tokens.rowAriaMissing', { name }),
      }
    })
  } else if (hasTotal && subtotal !== undefined) {
    notes.push(t('board.metricTip.tokens.breakdownUnavailable'))
  }

  const kicker = roundKicker(runtime, t)
  return {
    kind: 'tokens',
    title: t('board.metricTip.tokens.title'),
    ...(kicker === undefined ? {} : { kicker }),
    hero: t('board.metricTip.tokens.hero', { value: `${partial ? '≥' : ''}${formatRoundTokens(total)}` }),
    rows,
    notes,
    ...(tokens === undefined ? {} : { tokens }),
  }
}

/* --------------------------------------------------------------------------
 * §3.4 上下文
 * ------------------------------------------------------------------------ */
function buildContext(source: MetricTooltipSource, t: MetricTooltipTranslate): MetricTooltipContent | null {
  const usage = source.contextUsage
  if (usage === undefined || typeof usage.pct !== 'number' || !Number.isFinite(usage.pct)) return null
  const used = validTokenNumber(usage.usedTokens)
    ? t('board.metricTip.context.tokens', { tokens: formatExactTokenCount(usage.usedTokens) })
    : '—'
  const window = validTokenNumber(usage.windowTokens)
    ? t('board.metricTip.context.tokens', { tokens: formatExactTokenCount(usage.windowTokens) })
    : '—'
  return {
    kind: 'context',
    title: t('board.metricTip.context.title'),
    kicker: t('board.metricTip.context.kicker'),
    hero: `${String(usage.pct)}%`,
    rows: [
      { label: t('board.metricTip.context.used'), value: used },
      { label: t('board.metricTip.context.window'), value: window },
    ],
    notes: [],
  }
}

/* --------------------------------------------------------------------------
 * §3.5 智能体
 * ------------------------------------------------------------------------ */
function agentTaskList(agent: TaskSessionAgentView): TaskSessionAgentTaskView[] {
  if (!Array.isArray(agent.tasks)) return []
  return agent.tasks.filter((task): task is TaskSessionAgentTaskView =>
    typeof task === 'object' && task !== null
    && typeof task.subject === 'string'
    && (task.status === 'in_progress' || task.status === 'pending' || task.status === 'completed'))
}

function pickAgentTask(tasks: readonly TaskSessionAgentTaskView[]): { task: TaskSessionAgentTaskView; sameCount: number } | undefined {
  for (const status of ['in_progress', 'pending', 'completed'] as const) {
    const same = tasks.filter(task => task.status === status)
    if (same.length > 0) return { task: same[0] as TaskSessionAgentTaskView, sameCount: same.length }
  }
  return undefined
}

function agentToneOf(agent: TaskSessionAgentView): MetricTooltipAgentTone {
  if (agent.diagnostic === true) return 'unknown'
  if (agent.working === true) return 'working'
  if (agent.working === false) return 'idle'
  return 'unknown'
}

function buildAgents(source: MetricTooltipSource, t: MetricTooltipTranslate): MetricTooltipContent | null {
  const members = source.members
  if (members === undefined) return null
  const agentCount = typeof members.subagents === 'number' && Number.isFinite(members.subagents)
    ? Math.max(0, Math.trunc(members.subagents))
    : 0
  if (agentCount <= 0) return null
  const teammateCount = typeof members.teammates === 'number' && Number.isFinite(members.teammates)
    ? Math.max(0, Math.trunc(members.teammates))
    : 0
  const directory: TaskSessionAgentView[] = Array.isArray(source.sessionAgents)
    ? source.sessionAgents.filter(agent => typeof agent === 'object' && agent !== null && typeof agent.id === 'string' && agent.id !== '')
    : []
  const hasDirectory = directory.length > 0
  const allTeammates = hasDirectory
    ? directory.every(agent => agent.teammate === true)
    : (teammateCount > 0 && teammateCount >= agentCount)
  const title = t('board.metricTip.agents.title')
  const kicker = allTeammates ? t('board.metricTip.agents.kickerTeam') : t('board.metricTip.agents.kickerMain')

  if (!hasDirectory) {
    return {
      kind: 'agents',
      title,
      kicker,
      hero: String(agentCount),
      rows: [{ label: t('board.metricTip.agents.teammates'), value: String(teammateCount) }],
      notes: [t('board.metricTip.agents.unavailable')],
    }
  }

  let working = 0
  let idle = 0
  let unknown = 0
  let inProgress = 0
  let pending = 0
  let completed = 0
  const tones: MetricTooltipAgentTone[] = directory.map(agentToneOf)
  for (const tone of tones) {
    if (tone === 'working') working += 1
    else if (tone === 'idle') idle += 1
    else unknown += 1
  }
  for (const agent of directory) {
    for (const task of agentTaskList(agent)) {
      if (task.status === 'in_progress') inProgress += 1
      else if (task.status === 'pending') pending += 1
      else if (task.status === 'completed') completed += 1
    }
  }

  const rows: MetricTooltipRow[] = [{
    label: t('board.metricTip.agents.status'),
    value: unknown > 0
      ? t('board.metricTip.agents.statusLineUnknown', { working: String(working), idle: String(idle), unknown: String(unknown) })
      : t('board.metricTip.agents.statusLine', { working: String(working), idle: String(idle) }),
  }]
  if (inProgress + pending + completed > 0) {
    rows.push({
      label: t('board.metricTip.agents.tasks'),
      value: t('board.metricTip.agents.tasksLine', {
        inProgress: String(inProgress), pending: String(pending), completed: String(completed),
      }),
    })
  }

  const toneRank: Record<MetricTooltipAgentTone, number> = { working: 0, idle: 1, unknown: 2 }
  const order = directory.map((agent, index) => ({ agent, index, tone: tones[index] as MetricTooltipAgentTone }))
  order.sort((a, b) => toneRank[a.tone] - toneRank[b.tone] || a.index - b.index)

  const items: MetricTooltipAgentItem[] = []
  for (const { agent, tone } of order) {
    if (agent.diagnostic === true) {
      items.push({
        id: agent.id,
        name: shortSessionId(agent.id),
        tone: 'unknown',
        statusLabel: t('board.metricTip.agents.diagnostic'),
      })
      continue
    }
    const name = agentDisplayName(agent)
    const statusLabel = tone === 'working'
      ? t('board.metricTip.agents.working')
      : tone === 'idle'
        ? t('board.metricTip.agents.idle')
        : t('board.metricTip.agents.unknown')
    const item: MetricTooltipAgentItem = {
      id: agent.id,
      name,
      tone,
      statusLabel,
    }
    if (!allTeammates && agent.teammate === true) item.teammateBadge = t('board.metricTip.agents.teammateBadge')
    const tasks = agentTaskList(agent)
    const picked = pickAgentTask(tasks)
    if (picked === undefined) {
      const noTask = t('board.metricTip.agents.noTask')
      item.taskText = noTask
      item.taskTone = 'none'
      item.taskAriaLabel = noTask
      if (typeof agent.label === 'string' && agent.label.trim() !== '') {
        item.subText = t('board.metricTip.agents.brief', { label: agent.label.trim() })
      }
    } else {
      const status = picked.task.status
      let prefix: string
      let taskTone: MetricTooltipAgentTaskTone
      if (status === 'in_progress') {
        if (agent.working === false) {
          prefix = t('board.metricTip.agents.taskClaimed')
          taskTone = 'claimed'
        } else {
          prefix = t('board.metricTip.agents.taskInProgress')
          taskTone = 'running'
        }
      } else if (status === 'pending') {
        prefix = t('board.metricTip.agents.taskPending')
        taskTone = 'pending'
      } else {
        prefix = t('board.metricTip.agents.taskCompleted')
        taskTone = 'done'
      }
      const subject = picked.task.subject.trim()
      const base = subject === '' ? prefix : t('board.metricTip.agents.taskLine', { status: prefix, subject })
      const line = picked.sameCount > 1
        ? t('board.metricTip.agents.taskMore', { text: base, n: String(picked.sameCount - 1) })
        : base
      item.taskText = line
      item.taskTone = taskTone
      item.taskAriaLabel = line
    }
    items.push(item)
  }

  return {
    kind: 'agents',
    title,
    kicker,
    hero: String(agentCount),
    rows,
    notes: [],
    agents: items,
  }
}

/* --------------------------------------------------------------------------
 * §3.6 能力
 * ------------------------------------------------------------------------ */
function capabilityTypeOf(kind: unknown): CapabilityTypeKey {
  if (kind === 'mcp') return 'MCP'
  if (kind === 'skill') return 'SKILL'
  if (kind === 'tool') return 'Plugin'
  return 'unknown'
}

function capabilityScopeOf(source: unknown): CapabilityScopeKey {
  if (source === 'global' || source === 'project' || source === 'external') return source
  return 'unknown'
}

function compareCapabilityName(a: string, b: string): number {
  const left = a.toLowerCase()
  const right = b.toLowerCase()
  if (left < right) return -1
  if (left > right) return 1
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

function buildCapability(source: MetricTooltipSource, t: MetricTooltipTranslate): MetricTooltipContent | null {
  const badge = source.capability
  if (badge === undefined || badge === null) return null
  const title = t('board.metricTip.capability.title')
  const countText = boardCapabilityCountText(badge)
  const hero = countText === '—' ? '—' : t('board.metricTip.capability.hero', { n: countText })
  const rawItems = Array.isArray(badge.enabledItems)
    ? badge.enabledItems.filter(item => typeof item === 'object' && item !== null && typeof item.name === 'string' && item.name !== '')
    : []
  const names = Array.isArray(badge.enabledNames) ? badge.enabledNames.filter(name => typeof name === 'string' && name !== '') : []
  const hasAnyTag = rawItems.some(item => item.kind !== undefined || item.source !== undefined)
  // `enabled` 名称是派发时选中的权威列表（与 hero 的 enabledCount 同源）。快照 enabledItems 只是
  // 附加了 kind/source 的子集：单个 kind 缺失/非法时 Host 会把它从 enabledItems 里丢掉，但名称仍在
  // enabled → 该行必须继续出现，用 unknown 图标/未知来源胶囊，不能整行消失（设计 §3.6）。
  const itemByName = new Map<string, (typeof rawItems)[number]>()
  for (const item of rawItems) if (!itemByName.has(item.name)) itemByName.set(item.name, item)
  const displayNames: string[] = []
  const seenNames = new Set<string>()
  // 有 enabled 名称时它就是权威列表（enabledItems 多出来的名字不显示，避免行数与 hero 不一致）；
  // 旧 Host 只有 enabledItems 时用它的名称。
  for (const name of (names.length > 0 ? names : rawItems.map(item => item.name))) {
    if (seenNames.has(name)) continue
    seenNames.add(name)
    displayNames.push(name)
  }

  if (displayNames.length > 0 && hasAnyTag) {
    const capabilities: MetricTooltipCapabilityItem[] = displayNames.map(name => {
      const item = itemByName.get(name)
      return {
        name,
        type: item === undefined ? 'unknown' : capabilityTypeOf(item.kind),
        scope: item === undefined ? 'unknown' : capabilityScopeOf(item.source),
      }
    })
    const typeRank: Record<CapabilityTypeKey, number> = { MCP: 0, SKILL: 1, Plugin: 2, unknown: 3 }
    capabilities.sort((a, b) => {
      const aType = a.type ?? 'unknown'
      const bType = b.type ?? 'unknown'
      return typeRank[aType] - typeRank[bType] || compareCapabilityName(a.name, b.name)
    })
    const counts = new Map<CapabilityTypeKey, number>()
    for (const item of capabilities) {
      const type = item.type ?? 'unknown'
      counts.set(type, (counts.get(type) ?? 0) + 1)
    }
    const typeCounts: MetricTooltipTypeCount[] = []
    for (const type of CAPABILITY_TYPE_ORDER) {
      const count = counts.get(type)
      if (count !== undefined && count > 0) typeCounts.push({ type, count })
    }
    return {
      kind: 'capability',
      title,
      hero,
      rows: [],
      notes: [],
      typeCounts,
      capabilities,
    }
  }

  const fallbackNames = displayNames
  if (fallbackNames.length > 0) {
    return {
      kind: 'capability',
      title,
      hero,
      rows: [],
      notes: [t('board.metricTip.capability.typesUnavailable')],
      capabilities: fallbackNames.map(name => ({ name, type: null, scope: null })),
    }
  }

  // 空态：沿用既有 task.capability* 文案，不显示假名称/假标签。
  const notes: string[] = []
  if (badge.noSelection) {
    notes.push(t('task.capabilityNoSelection'), t('task.capabilityNoSelectionHint'))
  } else if (badge.degraded) {
    notes.push(t('task.capabilityDegraded'), t('task.capabilityDegradedHint'))
  } else {
    notes.push(t('task.capabilityHint'))
  }
  if (badge.unclosableCount !== undefined && badge.unclosableCount > 0) {
    notes.push(t('task.capabilitySkipped', { count: String(badge.unclosableCount) }))
  }
  return {
    kind: 'capability',
    title,
    hero,
    rows: [],
    notes,
  }
}

/* --------------------------------------------------------------------------
 * §3.7 优先级
 * ------------------------------------------------------------------------ */
type PriorityLevel = 'urgent' | 'high' | 'normal' | 'low'

const PRIORITY_MEANING_KEYS: Record<PriorityLevel, string> = {
  urgent: 'board.metricTip.priority.meaningUrgent',
  high: 'board.metricTip.priority.meaningHigh',
  normal: 'board.metricTip.priority.meaningNormal',
  low: 'board.metricTip.priority.meaningLow',
}

function priorityLevelOf(priority: string | undefined): PriorityLevel | undefined {
  return priority === 'urgent' || priority === 'high' || priority === 'normal' || priority === 'low'
    ? priority
    : undefined
}

function buildPriority(source: MetricTooltipSource, t: MetricTooltipTranslate): MetricTooltipContent | null {
  const known = priorityLevelOf(source.priority)
  const level: PriorityLevel = known ?? 'normal'
  const priorityText = source.priorityText !== undefined && source.priorityText !== ''
    ? source.priorityText
    : t(priorityLabelKey(known))
  const rows: MetricTooltipRow[] = [
    { label: t('board.metricTip.priority.meaning'), value: t(PRIORITY_MEANING_KEYS[level]) },
    { label: t('board.metricTip.priority.scale'), value: t('board.metricTip.priority.scaleValue') },
  ]
  if (known === undefined) {
    rows.push({ label: t('board.metricTip.priority.source'), value: t('board.metricTip.priority.unset') })
  }
  return {
    kind: 'priority',
    title: t('board.metricTip.priority.title'),
    kicker: priorityText,
    hero: priorityText,
    rows,
    notes: [],
  }
}

/* --------------------------------------------------------------------------
 * §3.8 会话模型（model + reasoning effort；悬停显示 provider）
 * ------------------------------------------------------------------------ */
/**
 * 思考强度展示文案的统一口径 = DSH 输入框模型选择器（dsh-client-ui-model-selection
 * ModelSelect.tsx:155-163）：
 *   effectiveEffort = selection.reasoningEffort ?? reasoning.defaultEffort
 *   label = reasoning.efforts.find(id)?.name ?? effectiveEffort
 *   effectiveEffort 空 → DSH 选择器的 providerDefault 文案（zh/en 都是 'Default'，不随语言变化）
 * 名称是 provider-authored（DeepSeek: Off/Low/High/Max；pi-ai: Off/Minimal/Low/Medium/High/Xhigh/Max），
 * 不本地化。Host 已从 ctx.llm.resolveModelInfo 解析出 reasoningEffortLabel 时优先使用；
 * Host 未解析（旧 Host / 元数据不可用）时按同一命名规则兜底：常见 id → 英文名，未知 id 原样。
 */
export function reasoningEffortLabel(model: Pick<TaskSessionModelView, 'reasoningEffort' | 'reasoningEffortLabel'>): string {
  const hostLabel = typeof model.reasoningEffortLabel === 'string' ? model.reasoningEffortLabel.trim() : ''
  if (hostLabel !== '') return hostLabel
  const raw = typeof model.reasoningEffort === 'string' ? model.reasoningEffort.trim() : ''
  if (raw === '') return 'Default'
  return EFFORT_FALLBACK_NAMES[raw.toLowerCase()] ?? raw
}

/** DSH 各 adapter 的 effort.name 字面量（不本地化）：DeepSeek model-info.ts 与 pi-ai adapter.ts。 */
const EFFORT_FALLBACK_NAMES: Record<string, string> = {
  off: 'Off',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Xhigh',
  max: 'Max',
}

/** chip 可见值：模型 + 思考强度两段（模型可截断，强度不截断）。空模型 → null（不渲染 chip）。 */
export function modelChipValue(model: TaskSessionModelView | undefined): { model: string; effort: string } | null {
  if (model === undefined || model === null) return null
  const name = typeof model.model === 'string' ? model.model.trim() : ''
  if (name === '') return null
  return { model: name, effort: reasoningEffortLabel(model) }
}

/** 供应商展示名：优先 Host 解析的 llm provider name，缺省回退 provider route id。 */
export function modelProviderLabel(model: TaskSessionModelView): string {
  const name = typeof model.providerName === 'string' ? model.providerName.trim() : ''
  if (name !== '') return name
  return typeof model.provider === 'string' ? model.provider.trim() : ''
}

function buildModel(source: MetricTooltipSource, t: MetricTooltipTranslate): MetricTooltipContent | null {
  const model = source.sessionModel
  const parts = modelChipValue(model)
  if (model === undefined || parts === null) return null
  const provider = modelProviderLabel(model)
  const rows: MetricTooltipRow[] = []
  if (provider !== '') rows.push({ label: t('board.metricTip.model.provider'), value: provider })
  rows.push({ label: t('board.metricTip.model.model'), value: parts.model })
  rows.push({ label: t('board.metricTip.model.effort'), value: parts.effort })
  return {
    kind: 'model',
    title: t('board.metricTip.model.title'),
    kicker: t('board.metricTip.model.kicker'),
    hero: parts.model,
    rows,
    notes: [],
  }
}

/**
 * 单一入口：按 chip 类型构建浮窗内容；该 chip 当前不应存在（缺字段/非法）时返回 null。
 * `now` 仅影响计时中时长与「今日」时间判断，可注入以稳定测试/预览。
 */
export function buildMetricTooltipContent(
  source: MetricTooltipSource,
  t: MetricTooltipTranslate,
  now: number = Date.now(),
): MetricTooltipContent | null {
  switch (source.kind) {
    case 'duration': return buildDuration(source, t, now)
    case 'steps': return buildSteps(source, t)
    case 'tokens': return buildTokens(source, t)
    case 'context': return buildContext(source, t)
    case 'agents': return buildAgents(source, t)
    case 'capability': return buildCapability(source, t)
    case 'priority': return buildPriority(source, t)
    case 'model': return buildModel(source, t)
  }
}
