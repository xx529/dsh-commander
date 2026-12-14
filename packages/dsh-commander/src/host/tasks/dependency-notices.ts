// 看板人工依赖变更（POST /commander/tasks/:id/dependencies）的静默注入。
//
// 边界（docs/architecture/task-dependencies-changed-contract-patch.md）：
// - 变更来源：人用依赖路由非 duplicate 成功后显式上报的 TaskDependencyChange；
// - 静默：只进 Host 内存 pending，不 followup、不唤醒、不调用 deliverContextMessage；
// - 下一轮：指挥官会话下一个 turn 的第一个 `agent/pre-step`（step===1）把 pending 合并成一条
//   [task-dependencies-changed]，插进该 step 的 messages（与 [task-status] 同一静默通道）；
// - 去重/合并：key = taskId + before + after + at；同任务多次变更合并为「最早 before → 最新 after」，
//   绕一圈回到原点（before === after）不注入；
// - 不替代 [task-unblocked]/[task-handoff]/[task-status]：只同步依赖事实，不要求派发、不改任务状态；
// - 注入前用任务现状校正：任务不存在、依赖被其它路径改离 after、或已回到 before 时丢弃 pending。
import { createHash } from 'node:crypto'
import type { AgentLike, CordisContext, DisposableLike } from '../dsh-types.ts'
import type { TaskRecord, TaskStatus } from '../schema.ts'
import { buildContextMessage } from '../session/deliver.ts'
import {
  TASK_STATUS_LABELS,
  buildTaskDependenciesPreviewTitle,
} from '../session/preview-title.ts'
import { gatingWaitingFor, isReady } from './dependencies.ts'

export interface TaskDependencyChange {
  taskId: string
  /** 变更时的任务标题：只用于预览标题/文案，在投递时以任务现状为准。 */
  title?: string
  /** 变更时的任务状态；注入前会按任务现状刷新。 */
  status?: TaskStatus
  /** 变更写入后的 task.updatedAt（与同一次任务写入的 timeline.at 一致）。 */
  at: number
  /** 变更前整组依赖。 */
  before: readonly string[]
  /** 变更后整组依赖。 */
  after: readonly string[]
  /** 人填的原因（若有）。 */
  reason?: string
  /** 任务当前轮次（标题用）；缺省按第 1 轮。 */
  round?: number
}

export interface TaskDependencyNoticesDeps {
  ctx: CordisContext
  /** 动态读取当前指挥官会话（换任/重绑后自动跟随）。 */
  commanderSessionId: () => string
  /** 读任务现状：注入前校正 pending、取标题/状态/轮次与 ready/gatingWaitingFor。 */
  getTask: (taskId: string) => TaskRecord | undefined
  /** 读依赖目标（ready/gatingWaitingFor 用）；缺省复用 getTask。 */
  lookup?: (taskId: string) => TaskRecord | undefined
  logger?: { warn?: (message: string) => void }
  /** pending 任务上限（防内存无限增长）。 */
  maxPending?: number
  /** 已注入去重键上限（FIFO 淘汰）。 */
  maxReported?: number
}

/** `agent/pre-step` payload 的最小面（与 status-notices 一致）。 */
export interface DependencyPreStepPayloadLike {
  agent?: AgentLike
  messages?: readonly unknown[]
  turn?: number
  step?: number
}

export interface TaskDependencyNotices {
  /** 上报一次人工依赖全量替换；静默入 pending，立即 resolve。 */
  record(change: TaskDependencyChange): void
  /** 注册 agent/pre-step 监听（幂等），返回 disposer。 */
  attach(): () => void
  /** pre-step 处理（测试可直接调用；真实路径由 attach 注册）。 */
  handlePreStep(payload: DependencyPreStepPayloadLike, next: () => Promise<unknown>): Promise<unknown>
  pending(): number
  dispose(): void
}

interface PendingEntry {
  taskId: string
  title?: string
  status?: TaskStatus
  at: number
  before: string[]
  after: string[]
  reason?: string
  round?: number
  /** 该 entry 累计的变更去重键（同任务多条变更合并后只报净变化）。 */
  keys: string[]
}

interface EnterDecision {
  kind: 'enter'
  messages: unknown[]
  [key: string]: unknown
}

export interface DependencyNoticeEntry {
  taskId: string
  title?: string
  status: TaskStatus
  at: number
  before: readonly string[]
  after: readonly string[]
  added: readonly string[]
  removed: readonly string[]
  reason?: string
  round?: number
  ready: boolean
  gatingWaitingFor: readonly string[]
}

const sameList = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && left.every((id, index) => id === right[index])

const listKey = (ids: readonly string[]): string => ids.join(',')

const keyOf = (change: Pick<TaskDependencyChange, 'taskId' | 'before' | 'after' | 'at'>): string =>
  `${change.taskId}\u0000${listKey(change.before)}>${listKey(change.after)}@${String(change.at)}`

const requestIdOf = (entries: readonly DependencyNoticeEntry[]): string => {
  const digest = createHash('sha1')
    .update(entries.map((entry) => `${entry.taskId}:${listKey(entry.before)}>${listKey(entry.after)}@${String(entry.at)}`).sort().join('\n'))
    .digest('hex')
  return `task-dependencies-changed-${digest.slice(0, 16)}`
}

const addedOf = (before: readonly string[], after: readonly string[]): string[] =>
  after.filter((id) => !before.includes(id))

const removedOf = (before: readonly string[], after: readonly string[]): string[] =>
  before.filter((id) => !after.includes(id))

const isEnterDecision = (value: unknown): value is EnterDecision => {
  if (typeof value !== 'object' || value === null) return false
  const record = value as { kind?: unknown; messages?: unknown }
  return record.kind === 'enter' && Array.isArray(record.messages)
}

const agentSessionIdOf = (agent: AgentLike | undefined): string | undefined => {
  if (agent === undefined) return undefined
  const session = agent.session
  if (typeof session === 'object' && session !== null) {
    const id = (session as { id?: unknown }).id
    if (typeof id === 'string' && id !== '') return id
  }
  return typeof agent.id === 'string' && agent.id !== '' ? agent.id : undefined
}

const formatIdList = (ids: readonly string[]): string => (ids.length > 0 ? ids.join(',') : '(无)')
const formatIso = (at: number): string => {
  const date = new Date(at)
  return Number.isNaN(date.getTime()) ? String(at) : date.toISOString()
}

/** 静默注入文案：逐条列出人工依赖变更事实（字段与 [task-status] 风格一致，不要求额外行动）。 */
export function buildTaskDependenciesChangedText(entries: readonly DependencyNoticeEntry[]): string {
  const ordered = [...entries].sort((a, b) => a.at - b.at || a.taskId.localeCompare(b.taskId))
  const lines = [
    '[task-dependencies-changed] 看板人工依赖变更（背景同步，不是新指令；不要因此额外行动，按当前请求继续）',
  ]
  for (const entry of ordered) {
    const title = (entry.title ?? '').trim()
    const name = title !== '' ? `「${title}」` : ''
    const round = typeof entry.round === 'number' && Number.isFinite(entry.round) ? Math.max(1, Math.trunc(entry.round)) : 1
    const statusLabel = TASK_STATUS_LABELS[entry.status] ?? entry.status
    lines.push(`- ${name}taskId=${entry.taskId} status=${entry.status}（${statusLabel}） 第 ${round} 轮：用户人工改了依赖（by=user at=${formatIso(entry.at)}）。`)
    lines.push(`  before=${formatIdList(entry.before)}`)
    lines.push(`  after=${formatIdList(entry.after)}`)
    lines.push(`  added=${formatIdList(entry.added)}`)
    lines.push(`  removed=${formatIdList(entry.removed)}`)
    if (entry.reason !== undefined && entry.reason.trim() !== '') lines.push(`  reason=${entry.reason.trim()}`)
    lines.push(`  ready=${String(entry.ready)} gatingWaitingFor=${formatIdList(entry.gatingWaitingFor)}`)
    lines.push('  这只是依赖事实同步：Host 不自动派发、不改任务状态；若同一轮还有依赖解锁/上游交接提醒，按那些提醒处理，不要因本注入重复派发。')
  }
  lines.push('---', `count=${ordered.length}`)
  return lines.join('\n')
}

export function createTaskDependencyNotices(deps: TaskDependencyNoticesDeps): TaskDependencyNotices {
  const maxPending = deps.maxPending ?? 100
  const maxReported = deps.maxReported ?? 2048
  const lookup = deps.lookup ?? deps.getTask
  const pending = new Map<string, PendingEntry>()
  const reported = new Set<string>()
  let disposed = false
  let detach: (() => void) | undefined

  const pendingHasKey = (key: string): boolean => {
    for (const entry of pending.values()) {
      if (entry.keys.includes(key)) return true
    }
    return false
  }

  const trimReported = (): void => {
    while (reported.size > maxReported) {
      const first = reported.values().next()
      if (first.done === true) break
      reported.delete(first.value)
    }
  }

  const markReported = (entries: readonly PendingEntry[]): void => {
    for (const entry of entries) {
      for (const key of entry.keys) reported.add(key)
    }
    trimReported()
  }

  const trimPending = (): void => {
    if (pending.size <= maxPending) return
    const victims = [...pending.values()].sort((a, b) => a.at - b.at).slice(0, pending.size - maxPending)
    for (const victim of victims) pending.delete(victim.taskId)
    deps.logger?.warn?.(`[commander] task-dependencies-changed pending overflow: dropped ${victims.length}`)
  }

  const mergeEntries = (earlier: PendingEntry, later: PendingEntry): PendingEntry => {
    const reason = later.reason !== undefined && later.reason.trim() !== '' ? later.reason : earlier.reason
    const title = later.title ?? earlier.title
    const status = later.status ?? earlier.status
    const round = later.round ?? earlier.round
    return {
      taskId: later.taskId,
      ...(title !== undefined ? { title } : {}),
      ...(status !== undefined ? { status } : {}),
      at: Math.max(earlier.at, later.at),
      before: earlier.before,
      after: later.after,
      ...(reason !== undefined ? { reason } : {}),
      ...(round !== undefined ? { round } : {}),
      keys: [...earlier.keys, ...later.keys],
    }
  }

  const record = (change: TaskDependencyChange): void => {
    if (disposed) return
    const before = [...change.before]
    const after = [...change.after]
    if (sameList(before, after)) return
    const key = keyOf({ ...change, before, after })
    if (reported.has(key) || pendingHasKey(key)) return
    const next: PendingEntry = {
      taskId: change.taskId,
      ...(change.title !== undefined ? { title: change.title } : {}),
      ...(change.status !== undefined ? { status: change.status } : {}),
      at: change.at,
      before,
      after,
      ...(change.reason !== undefined && change.reason.trim() !== '' ? { reason: change.reason } : {}),
      ...(change.round !== undefined ? { round: change.round } : {}),
      keys: [key],
    }
    const current = pending.get(change.taskId)
    const merged = current === undefined ? next : mergeEntries(current, next)
    if (sameList(merged.before, merged.after)) {
      // 同一任务在下一轮前改去又改回：无净变化，不注入。
      pending.delete(change.taskId)
      return
    }
    pending.set(change.taskId, merged)
    trimPending()
  }

  /** 注入前用任务现状校正 pending：任务不存在、依赖被其它路径改走或已回到原点都丢弃。 */
  const reconcileWithTasks = (): void => {
    for (const [taskId, entry] of [...pending.entries()]) {
      const current = deps.getTask(taskId)
      if (current === undefined) {
        pending.delete(taskId)
        continue
      }
      const currentDeps = current.dependsOn ?? []
      if (!sameList(currentDeps, entry.after)) {
        // 已回到 before（无净变化）或被其它入口改离 after（事实已过期）：不报旧事实。
        pending.delete(taskId)
      }
    }
  }

  const buildEntries = (): DependencyNoticeEntry[] => {
    const entries: DependencyNoticeEntry[] = []
    for (const entry of pending.values()) {
      const task = deps.getTask(entry.taskId)
      if (task === undefined) continue
      const before = [...entry.before]
      const after = [...(task.dependsOn ?? [])]
      const reason = entry.reason?.trim()
      entries.push({
        taskId: task.id,
        title: task.title ?? entry.title,
        status: task.status,
        at: entry.at,
        before,
        after,
        added: addedOf(before, after),
        removed: removedOf(before, after),
        ...(reason !== undefined && reason !== '' ? { reason } : {}),
        ...(task.round !== undefined ? { round: task.round } : entry.round !== undefined ? { round: entry.round } : {}),
        ready: isReady(task, lookup),
        gatingWaitingFor: gatingWaitingFor(task, lookup),
      })
    }
    return entries.sort((a, b) => a.at - b.at || a.taskId.localeCompare(b.taskId))
  }

  const handlePreStep = async (payload: DependencyPreStepPayloadLike, next: () => Promise<unknown>): Promise<unknown> => {
    const decision = await next()
    if (disposed || pending.size === 0) return decision
    const commanderSessionId = deps.commanderSessionId()
    if (commanderSessionId === '' || agentSessionIdOf(payload.agent) !== commanderSessionId) return decision
    if (!isEnterDecision(decision)) return decision
    reconcileWithTasks()
    if (pending.size === 0) return decision
    // 只在「下一轮的第一个 step」注入：本轮 turn 已开始后发生的变更留到下一次对话。
    const step = typeof payload.step === 'number' ? payload.step : 1
    if (step !== 1) return decision
    // 无消息的空回合不落 step；pending 留到下一个真正进入的 turn。
    if (decision.messages.length === 0) return decision
    const entries = buildEntries()
    if (entries.length === 0) return decision
    let notice: unknown
    try {
      notice = buildContextMessage(buildTaskDependenciesChangedText(entries), {
        kind: 'commander-task-dependencies-changed',
        summary: '看板任务依赖变更',
        previewTitle: buildTaskDependenciesPreviewTitle(entries),
      }, requestIdOf(entries))
    } catch (error) {
      deps.logger?.warn?.(`[commander] task-dependencies-changed notice build failed: ${String((error as Error)?.message ?? error)}`)
      return decision
    }
    // 与 [task-status] 相同位置：插在 claimed 批次之后、runtime context 之前；没有 claimed 时放末尾。
    const claimed = Array.isArray(payload.messages) ? payload.messages : []
    let lastClaimed = -1
    for (let index = 0; index < decision.messages.length; index += 1) {
      if (claimed.includes(decision.messages[index])) lastClaimed = index
    }
    const at = lastClaimed >= 0 ? lastClaimed + 1 : decision.messages.length
    const entered: EnterDecision = {
      ...decision,
      messages: [...decision.messages.slice(0, at), notice, ...decision.messages.slice(at)],
    }
    for (const entry of pending.values()) markReported([entry])
    pending.clear()
    return entered
  }

  const attach = (): (() => void) => {
    if (disposed) return () => {}
    if (detach !== undefined) return detach
    const disposable: DisposableLike = deps.ctx.on('agent/pre-step', ((...args: unknown[]) => {
      const [payload, next] = args as [DependencyPreStepPayloadLike | undefined, (() => Promise<unknown>) | undefined]
      if (payload === undefined || typeof next !== 'function') return undefined
      return handlePreStep(payload, next)
    }) as (...args: unknown[]) => void)
    detach = () => {
      try {
        disposable?.()
      } catch {
        /* disposer 幂等 */
      }
    }
    return detach
  }

  return {
    record,
    attach,
    handlePreStep,
    pending: () => pending.size,
    dispose(): void {
      disposed = true
      detach?.()
      detach = undefined
      pending.clear()
      reported.clear()
    },
  }
}

export type TaskDependencyNoticesService = ReturnType<typeof createTaskDependencyNotices>
