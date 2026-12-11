// 看板人工状态变更（accept/archive/cancel/pause）的静默注入。
//
// 边界（docs/architecture/task-status-notice-contract-patch.md）：
// - 变更来源：人专用路由成功后显式上报的 TaskStatusChange（不按快照做差，避免混入机器迁移）；
//   2026-12-11 第 2 轮起看板「暂停会话」（running/queued → blocked manual）也上报，cause='pause'；
// - 静默：非 running 的取消 / 验收 / 归档 / 暂停只进内存 pending，不 followup、不唤醒；
// - 下一轮：指挥官会话下一个 turn 的第一个 `agent/pre-step`（step===1）把 pending 合并成一条 [task-status]，
//   插进该 step 的 messages；agent loop 会把它落成 durable user/message（source.kind 非 user）；
// - 立即：取消 running 任务走既有 deliverContextMessage（followup）触发一轮，并从 pending 取出，避免下一轮重复；
// - 去重：taskId + to + at；pending 按 taskId 合并（最早 from、最终 to、最新 at）。
import { createHash } from 'node:crypto'
import type { AgentLike, CordisContext, DisposableLike } from '../dsh-types.ts'
import type { TaskStatus } from '../schema.ts'
import { buildContextMessage, type Deliverer } from '../session/deliver.ts'
import { TASK_STATUS_LABELS, buildTaskPausedPreviewTitle, buildTaskStatusPreviewTitle } from '../session/preview-title.ts'

export interface TaskStatusChange {
  taskId: string
  /** 变更时的任务标题：只用于预览标题/暂停文案，在投递时固化，不参与任务数据。 */
  title?: string
  from: TaskStatus
  to: TaskStatus
  /** transition 后的 task.updatedAt（与同一次任务写入的 timeline.at 一致）。 */
  at: number
  /** 人暂停（看板 pause → manual block）：文案写清「由人暂停/受阻/可恢复」，单条时用「任务暂停」标题。 */
  cause?: 'pause'
  /** 任务当前轮次（暂停文案用）；缺省按第 1 轮。 */
  round?: number
}

export interface TaskStatusNoticesDeps {
  ctx: CordisContext
  deliverer: Pick<Deliverer, 'deliverContextMessage'>
  /** 动态读取当前指挥官会话（换任/重绑后自动跟随）。 */
  commanderSessionId: () => string
  /**
   * 读任务当前状态：注入前校正 pending。
   * 期间若发生 restore/pause/rework 等本功能不跟踪的迁移，不能让旧 pending 报出与现状不符的
   * 「最终状态」：终结态（done/cancelled/archived）改成当前态；非终结态（任务被恢复/重开）直接丢弃。
   */
  getTaskStatus?: (taskId: string) => TaskStatus | undefined
  logger?: { info?: (message: string) => void; warn?: (message: string) => void }
  /** pending 任务上限（防内存无限增长；正常看板规模远低于此值）。 */
  maxPending?: number
  /** 已注入去重键上限（FIFO 淘汰）。 */
  maxReported?: number
}

/** `agent/pre-step` payload 的最小面（真实 DSH 事件见 dsh-agent runtime-types）。 */
export interface PreStepPayloadLike {
  agent?: AgentLike
  messages?: readonly unknown[]
  turn?: number
  step?: number
}

export interface TaskStatusNotices {
  /** 上报一次人工状态变更；silent 变更立即 resolve，running 取消会 await 立即投递。 */
  record(change: TaskStatusChange): Promise<void>
  /** 注册 agent/pre-step 监听（幂等），返回 disposer。 */
  attach(): () => void
  /** pre-step 处理（测试可直接调用；真实路径由 attach 注册）。 */
  handlePreStep(payload: PreStepPayloadLike, next: () => Promise<unknown>): Promise<unknown>
  pending(): number
  dispose(): void
}

interface PendingEntry extends TaskStatusChange {
  /** 该 entry 累计的变更去重键（同任务多条变更合并后只报最终态）。 */
  keys: string[]
  /** 是否包含 running→cancelled：即使随后又被 archive 覆盖，也要立即触发一次。 */
  urgent: boolean
}

interface EnterDecision {
  kind: 'enter'
  messages: unknown[]
  [key: string]: unknown
}

/** 人操作可终止的三个终态：注入前校正 pending 时只接受这三个作为最终态。 */
const TERMINAL_STATUSES: ReadonlySet<TaskStatus> = new Set(['done', 'cancelled', 'archived'])

const isUrgentChange = (change: TaskStatusChange): boolean => change.from === 'running' && change.to === 'cancelled'

const keyOf = (change: TaskStatusChange): string => `${change.taskId}\u0000${change.to}\u0000${change.at}`

const requestIdOf = (entries: readonly TaskStatusChange[]): string => {
  const digest = createHash('sha1')
    .update(entries.map((entry) => `${entry.taskId}:${entry.from}>${entry.to}@${entry.at}`).sort().join('\n'))
    .digest('hex')
  return `task-status-${digest.slice(0, 16)}`
}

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

/** 静默/立即两种文案：都只带 taskId + from→to；暂停条目额外写清「人暂停/受阻/可恢复」。 */
export function buildTaskStatusNoticeText(entries: readonly TaskStatusChange[], immediate: boolean): string {
  const ordered = [...entries].sort((a, b) => a.at - b.at || a.taskId.localeCompare(b.taskId))
  const lines = [
    immediate
      ? '[task-status] 人从看板取消了正在运行的任务；以下状态变更仅作同步，不要重新派发已取消的任务'
      : '[task-status] 看板人工状态变更（背景同步，不是新指令；不要因此额外行动，按当前请求继续）',
  ]
  for (const entry of ordered) {
    if (entry.cause === 'pause' && entry.to === 'blocked') {
      const title = (entry.title ?? '').trim()
      const name = title !== '' ? `「${title}」` : ''
      const round = typeof entry.round === 'number' && Number.isFinite(entry.round) ? Math.max(1, Math.trunc(entry.round)) : 1
      const from = TASK_STATUS_LABELS[entry.from] ?? entry.from
      const to = TASK_STATUS_LABELS[entry.to] ?? entry.to
      lines.push(`- ${name}taskId=${entry.taskId} 第 ${round} 轮：用户从看板暂停（${from}→${to}）；当前状态=${to}，可恢复运行。Host 不会自动恢复或续派。`)
      continue
    }
    lines.push(`- ${entry.taskId}: ${entry.from} → ${entry.to}`)
  }
  lines.push('---', `count=${ordered.length}`)
  return lines.join('\n')
}

/** 单条暂停用「任务暂停 · 第 N 轮 · 标题」；与其它变更合并时保持「看板状态」标题。 */
function previewTitleOf(entries: readonly TaskStatusChange[]): string {
  const first = entries[0]
  if (entries.length === 1 && first !== undefined && first.cause === 'pause') {
    return buildTaskPausedPreviewTitle({ title: first.title, id: first.taskId }, first.round)
  }
  return buildTaskStatusPreviewTitle(entries)
}

export function createTaskStatusNotices(deps: TaskStatusNoticesDeps): TaskStatusNotices {
  const maxPending = deps.maxPending ?? 100
  const maxReported = deps.maxReported ?? 2048
  const pending = new Map<string, PendingEntry>()
  const reported = new Set<string>()
  let disposed = false
  let detach: (() => void) | undefined
  /** running 取消的立即投递按顺序串行，避免同一时刻两次取消互相覆盖。 */
  let immediateChain: Promise<void> = Promise.resolve()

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
    deps.logger?.warn?.(`[commander] task-status pending overflow: dropped ${victims.length}`)
  }

  /** 同任务合并：from 取最早、to 取最新、at 取最新、keys 累积、urgent 保留；暂停标记只在最终态仍是受阻时保留。 */
  const mergeEntries = (earlier: PendingEntry, later: PendingEntry): PendingEntry => {
    const paused = later.to === 'blocked' && (earlier.cause === 'pause' || later.cause === 'pause')
    const title = later.title ?? earlier.title
    const round = later.round ?? earlier.round
    return {
      taskId: later.taskId,
      ...(title !== undefined ? { title } : {}),
      from: earlier.from,
      to: later.to,
      at: Math.max(earlier.at, later.at),
      keys: [...earlier.keys, ...later.keys],
      urgent: earlier.urgent || later.urgent,
      ...(paused ? { cause: 'pause' as const } : {}),
      ...(round !== undefined ? { round } : {}),
    }
  }

  const restorePending = (entries: readonly PendingEntry[]): void => {
    for (const entry of entries) {
      const current = pending.get(entry.taskId)
      pending.set(entry.taskId, current === undefined ? entry : mergeEntries(entry, current))
    }
    trimPending()
  }

  /** 注入前用任务当前状态校正 pending（restore/pause/rework 等未跟踪迁移不报旧终态）。 */
  const reconcileWithTasks = (): void => {
    if (deps.getTaskStatus === undefined) return
    for (const [taskId, entry] of [...pending.entries()]) {
      const current = deps.getTaskStatus(taskId)
      if (current === undefined) {
        pending.delete(taskId)
        continue
      }
      if (current === entry.to) continue
      // 任务绕一圈回到本轮起点（如 done→archived→restore done）：没有净变化，不报。
      if (current === entry.from) {
        pending.delete(taskId)
        continue
      }
      // 终结态仍有可同步的「最终状态」：把 to 校正到当前态，from/urgent 保留。
      if (TERMINAL_STATUSES.has(current)) {
        pending.set(taskId, { ...entry, to: current })
        continue
      }
      // 任务被恢复/重开：人操作已被后续动作抵消，不再报这条。
      pending.delete(taskId)
    }
  }

  const flushImmediate = async (): Promise<void> => {
    if (disposed || pending.size === 0) return
    reconcileWithTasks()
    if (pending.size === 0) return
    const entries = [...pending.values()]
    // 只有 running→cancelled（或被其覆盖的同任务变更）才立即唤醒；其余静默等待下一轮。
    if (!entries.some((entry) => entry.urgent)) return
    // 先取出再投递：followup 启动的新 turn 可能在 await 期间进入 pre-step，
    // 若 pending 还在，会被静默列表重复注入。
    for (const entry of entries) pending.delete(entry.taskId)
    const text = buildTaskStatusNoticeText(entries, true)
    try {
      const result = await deps.deliverer.deliverContextMessage(text, requestIdOf(entries), {
        kind: 'commander-task-status',
        summary: '看板任务状态变更（取消运行中任务）',
        previewTitle: previewTitleOf(entries),
      })
      if (result?.accepted === false) throw new Error('context delivery was not accepted')
      if (disposed) return
      markReported(entries)
    } catch (error) {
      if (disposed) return
      // 投递失败不重试风暴：放回 pending，下一轮按静默列表补一次。
      restorePending(entries)
      deps.logger?.warn?.(`[commander] task-status immediate delivery failed: ${String((error as Error)?.message ?? error)}`)
    }
  }

  const scheduleImmediate = (): Promise<void> => {
    const next = immediateChain.then(() => flushImmediate())
    immediateChain = next.catch(() => undefined)
    return next
  }

  const record = async (change: TaskStatusChange): Promise<void> => {
    if (disposed) return
    const key = keyOf(change)
    if (reported.has(key) || pendingHasKey(key)) return
    const urgent = isUrgentChange(change)
    const current = pending.get(change.taskId)
    if (current === undefined) {
      pending.set(change.taskId, { ...change, keys: [key], urgent })
    } else {
      // 同一任务在下一轮前发生多次变更：只保留最终状态，但把每次的 key 都记下来。
      const paused = change.to === 'blocked' && (current.cause === 'pause' || change.cause === 'pause')
      const round = change.round ?? current.round
      pending.set(change.taskId, {
        taskId: change.taskId,
        ...((change.title ?? current.title) !== undefined ? { title: change.title ?? current.title } : {}),
        from: current.from,
        to: change.to,
        at: Math.max(current.at, change.at),
        keys: [...current.keys, key],
        urgent: current.urgent || urgent,
        ...(paused ? { cause: 'pause' as const } : {}),
        ...(round !== undefined ? { round } : {}),
      })
    }
    trimPending()
    if (urgent) {
      await scheduleImmediate()
    }
  }

  const handlePreStep = async (payload: PreStepPayloadLike, next: () => Promise<unknown>): Promise<unknown> => {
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
    // 无消息的空回合（例如唤醒消息被移除）不落 step；pending 留到下一个真正进入的 turn。
    if (decision.messages.length === 0) return decision
    const entries = [...pending.values()]
    let notice: unknown
    try {
      notice = buildContextMessage(buildTaskStatusNoticeText(entries, false), {
        kind: 'commander-task-status',
        summary: '看板任务状态变更',
        previewTitle: previewTitleOf(entries),
      })
    } catch (error) {
      deps.logger?.warn?.(`[commander] task-status notice build failed: ${String((error as Error)?.message ?? error)}`)
      return decision
    }
    // 插在 claimed 批次之后、runtime context 之前；没有 claimed 时放末尾。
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
    for (const entry of entries) pending.delete(entry.taskId)
    markReported(entries)
    return entered
  }

  const attach = (): (() => void) => {
    if (disposed) return () => {}
    if (detach !== undefined) return detach
    const disposable: DisposableLike = deps.ctx.on('agent/pre-step', ((...args: unknown[]) => {
      const [payload, next] = args as [PreStepPayloadLike | undefined, (() => Promise<unknown>) | undefined]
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

export type TaskStatusNoticesService = ReturnType<typeof createTaskStatusNotices>
