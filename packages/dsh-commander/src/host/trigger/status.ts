// M1 trigger（收敛版）：turn/start|turn/end 的机械状态更新 + 2026-12-29 自动继续冲突治理（方案 B）。
// 契约：implementation-plan §9.4、m1-contract-patch §5、
//      auto-continue-recovery-contract-patch.md（恢复中子态 / 派发门禁 / 单飞）。
//
// 关键口径：
// - 可恢复 turn/end（error/max-tokens/no-visible-output/completed-silent）不 running→review、不注入；
//   进入 running 子态 awaitingAutoContinue（同一轮），由 auto-continue 续跑，成功后 completed 才 review。
// - queued→running 只认本轮 dispatch 的 prompt（session 事件里的 user/message source.rpcId），
//   不再被任意 turn/start（如 auto-continue 的 turn）翻转。
// - watchdog 在 auto-continue 未接管/连续失败后补 review+reportPending 并通知（不自动重派）。
import type { AgentsService, CordisContext, SessionEventLike } from '../dsh-types.ts'
import type { StoreSet } from '../store/index.ts'
import type { AwaitingAutoContinue, TaskRecord, TaskStatus } from '../schema.ts'
import { readSessionEvents } from '../session/session-records.ts'
import { transitionTask } from '../tasks/state-machine.ts'
import { candidateTasksForSession, promptRequestIdOf, resolveTurnTask, turnPromptOf } from './attribution.ts'
import { classifyTurnEnd, turnEndReasonKind } from './turn-end.ts'

export interface WorkStatusDeps {
  ctx: CordisContext
  stores: StoreSet
  now?: () => number
  /** 任务行变化后通知 UI（turn/end 也要发：否则看板/详情页只能等重启或重新打开）。 */
  onTaskChanged?: (task: TaskRecord) => void
  /** 进入「恢复中」子态后（tracker 用它安排 watchdog）。 */
  onAwaitingAutoContinue?: (task: TaskRecord) => void
  /** 观察到 auto-continue 的 inbox source 认领（tracker 用它重排 watchdog）。 */
  onAutoContinueClaimed?: (task: TaskRecord) => void
  /** 离开「恢复中」子态（tracker 清 watchdog 定时器）。 */
  onAwaitingCleared?: (taskId: string) => void
  /** 自动继续开始接管/进入恢复中：上层用来作废待确认派发卡。 */
  onAutoContinueTakeover?: (taskId: string) => void
  /** watchdog 把「恢复中」补成 review+reportPending 后通知指挥官（不自动重派）。 */
  notifyRecoveryExhausted?: (task: TaskRecord, info: { sessionId: string; reason: string; at: number }) => void | Promise<void>
  /** 测试/部署覆盖；缺省 AWAITING_AUTO_CONTINUE_WATCHDOG_MS。 */
  watchdogMs?: number
}

export interface WorkStatusResult {
  taskId: string
  status: 'running' | 'queued' | 'review'
  sessionStatus: 'running' | 'idle'
}

/** dsh-client-auto-continue 0.24.1 的默认 source.kind（usePluginSource=true）。 */
export const AUTO_CONTINUE_SOURCE_KIND = 'plugin:dsh-client-auto-continue'
/**
 * watchdog 默认等待：auto-continue 默认 grace 3000ms + 连续失败退避（20s 起 ×2，连续上限 3：最坏
 * turn/end 后 ~83s 才发下一次）。120s 留出余量；每次新 turn/end / source 认领会重排。
 * 注意：auto-continue 的定时器是私有的，host 无法精确知道它是否还有 pending；这是保守窗口。
 */
export const AWAITING_AUTO_CONTINUE_WATCHDOG_MS = 120_000
/** 派发门禁：最近一次可恢复 turn/end 的稳定窗（auto-continue 默认 grace 3s + 余量）。 */
export const DISPATCH_RECENT_RECOVERY_WINDOW_MS = 5_000

const turnOf = (event: SessionEventLike): number | null => {
  const turn = (event?.data as Record<string, unknown> | undefined)?.turn
  return typeof turn === 'number' && Number.isInteger(turn) ? turn : null
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const eventTime = (deps: WorkStatusDeps, event: SessionEventLike): number =>
  typeof event.time === 'number' && Number.isFinite(event.time) ? event.time : (deps.now ?? (() => Date.now()))()

/** 已结束的任务状态：历史 link 不再接收该会话的回合事件（会话可被重新 attach，link 会被覆盖）。 */
const CLOSED_TASK_STATUSES: ReadonlySet<TaskStatus> = new Set<TaskStatus>(['done', 'cancelled', 'archived'])

/**
 * 找到会话绑定（role=work）与其**仍活跃**的任务。
 *
 * sessions link 以 (workspaceId, sessionId) 为键、只存一个 taskId：同一会话被重新 attach 时会覆盖旧
 * link。prompt 在 link 写入之前发出，因此新派发的 `turn/start` 可能先到、且此时 link 仍指向旧任务。
 * 旧任务已终态（done/cancelled/archived）时必须当作"无 link"（交给孤儿补偿），否则回合事件会被
 * 记到已归档任务上，新任务永远停在 queued。
 */
export function findWorkLink(stores: StoreSet, sessionId: string): { link: ReturnType<StoreSet['sessions']['list']>[number]; taskId: string } | undefined {
  for (const link of stores.sessions.list()) {
    if (link.sessionId !== sessionId || link.role !== 'work') continue
    const task = stores.tasks.get(link.taskId)
    if (task === undefined || CLOSED_TASK_STATUSES.has(task.status)) continue
    // 旧轮次 link 不再参与状态跟踪（M5）：同一任务多会话/多工作区时只认当前轮。
    if ((link.round ?? 1) < (task.round ?? 1)) continue
    return { link, taskId: link.taskId }
  }
  return undefined
}

/**
 * 回合结束要自动进 review 的 running 任务。
 * 只有一个 running 任务时直接用（不读事件日志）；共用会话按 prompt/turn 归属解析，
 * 避免把 A 的回合记到 B 的任务上。
 */
async function runningTaskOfEndedTurn(deps: WorkStatusDeps, sessionId: string, event: SessionEventLike): Promise<TaskRecord | null> {
  const candidates = candidateTasksForSession(deps.stores, sessionId).filter((task) => task.status === 'running')
  if (candidates.length === 0) return null
  if (candidates.length === 1) return candidates[0] ?? null
  let events: SessionEventLike[] = []
  try {
    events = await readSessionEvents(deps.ctx, sessionId)
  } catch {
    events = []
  }
  const turn = turnOf(event)
  const resolution = resolveTurnTask({
    stores: deps.stores,
    sessionId,
    events,
    turnId: turn === null ? '' : String(turn),
  })
  return resolution !== undefined && resolution.task.status === 'running' ? resolution.task : null
}

/**
 * 工作会话回合结束（正常/人工停止/blocked）：running → review，并打 reportPending（看板「待报」）。
 * 统一走状态机；迁移失败返回 null，调用方保持原状态（report 仍可从 running 接收，不静默卡死）。
 */
async function reviewAtTurnEnd(deps: WorkStatusDeps, sessionId: string, event: SessionEventLike, at: number): Promise<TaskRecord | null> {
  const target = await runningTaskOfEndedTurn(deps, sessionId, event)
  if (target === null) return null
  const hadAwaiting = target.awaitingAutoContinue !== undefined
  const transition = await transitionTask(
    { stores: deps.stores, now: () => at, ...(deps.onTaskChanged !== undefined ? { onTaskChanged: deps.onTaskChanged } : {}) },
    {
      taskId: target.id,
      to: 'review',
      actor: 'host_turn',
      timelineText: '工作会话回合结束，自动进入待验收（待报告）',
      timelineExtra: { actor: 'host', changes: [{ field: 'status', before: 'running', after: 'review' }] },
      mutate: (_current, changedAt) => ({
        reportPending: { since: changedAt, ...(sessionId !== '' ? { sessionId } : {}) },
      }),
    },
  )
  if (transition.ok) {
    if (hadAwaiting) deps.onAwaitingCleared?.(target.id)
    return transition.task
  }
  return null
}

async function patchLinkStatus(stores: StoreSet, sessionId: string, status: 'running' | 'idle'): Promise<void> {
  const link = stores.sessions.list().find((item) => item.sessionId === sessionId && item.role === 'work')
  if (link === undefined) return
  if (link.status === status) return
  await stores.sessions.patch(link.workspaceId, link.sessionId, (current) => ({ ...current, status }))
}

/**
 * 当前轮 dispatch 的 prompt 归属：
 * - owned  = 本轮 dispatch 的 requestId（或旧记录的 brief 原文）匹配到了该 turn 的 prompt；
 * - foreign = 有 session 事件、有 dispatch owner，但不是本轮 dispatch 的 prompt（例如 auto-continue 的 turn）；
 * - unknown = 读不到 session 事件 / 没有 dispatch owner（旧数据/单测夹具）→ 调用方按旧 turn/start 兜底。
 */
export async function turnOwnership(
  deps: Pick<WorkStatusDeps, 'ctx' | 'stores'>,
  task: TaskRecord,
  sessionId: string,
  turnId: number | string | undefined,
  eventsArg?: readonly SessionEventLike[],
): Promise<'owned' | 'foreign' | 'unknown'> {
  let events: readonly SessionEventLike[]
  if (eventsArg !== undefined) events = eventsArg
  else {
    try {
      events = await readSessionEvents(deps.ctx, sessionId)
    } catch {
      events = []
    }
  }
  if (events.length === 0) return 'unknown'
  if (task.dispatchId === undefined || task.dispatchId === '') return 'unknown'
  const dispatch = deps.stores.dispatches.get(task.dispatchId)
  if (dispatch === undefined || dispatch.taskId !== task.id) return 'unknown'
  if ((dispatch.round ?? 1) !== (task.round ?? 1)) return 'foreign'
  if (turnId === undefined) return 'foreign'
  const prompt = turnPromptOf(events, String(turnId))
  if (prompt === undefined) return 'foreign'
  if (dispatch.requestId !== undefined) return prompt.rpcId === dispatch.requestId ? 'owned' : 'foreign'
  const brief = (dispatch.brief ?? '').trim()
  return brief !== '' && prompt.text.trim() === brief ? 'owned' : 'foreign'
}

/** 本会话事件里最后一个未闭合 turn（最后一个 turn/start 晚于最后 turn/end）的 turn 号。 */
export function openTurnIdOf(events: readonly SessionEventLike[]): string | undefined {
  let lastStart = -Infinity
  let lastEnd = -Infinity
  let turnId: string | undefined
  events.forEach((event, index) => {
    const order = typeof event.seq === 'number' && Number.isFinite(event.seq) ? event.seq : index
    if (event.type === 'turn/start') {
      if (order >= lastStart) {
        lastStart = order
        const turn = turnOf(event)
        turnId = turn === null ? undefined : String(turn)
      }
    } else if (event.type === 'turn/end') {
      if (order > lastEnd) lastEnd = order
    }
  })
  return lastStart > lastEnd ? turnId : undefined
}

async function applyQueuedToRunning(deps: WorkStatusDeps, taskId: string, sessionId: string, at: number): Promise<WorkStatusResult | null> {
  const transition = await transitionTask(
    { stores: deps.stores, now: () => at, ...(deps.onTaskChanged !== undefined ? { onTaskChanged: deps.onTaskChanged } : {}) },
    {
      taskId,
      to: 'running',
      actor: 'host_turn',
      timelineText: '工作会话回合开始',
      timelineExtra: { actor: 'host' },
    },
  )
  if (!transition.ok) return null
  await patchLinkStatus(deps.stores, sessionId, 'running')
  return { taskId, status: 'running', sessionStatus: 'running' }
}

/** running 任务进入「恢复中」子态（不迁移状态、不写 review）。 */
async function markAwaitingAutoContinue(
  deps: WorkStatusDeps,
  taskId: string,
  sessionId: string,
  event: SessionEventLike,
  reason: NonNullable<AwaitingAutoContinue['reason']>,
  at: number,
): Promise<WorkStatusResult | null> {
  const current = deps.stores.tasks.get(taskId)
  if (current === undefined || current.status !== 'running') return null
  const turn = turnOf(event)
  const entry: AwaitingAutoContinue = {
    since: at,
    sessionId,
    ...(turn !== null ? { turn } : {}),
    reason,
  }
  const updated = await deps.stores.tasks.update(taskId, (task) => {
    if (task.status !== 'running') return task
    return {
      ...task,
      awaitingAutoContinue: entry,
      updatedAt: at,
      lastActivityAt: at,
      timeline: [...task.timeline, {
        at,
        type: 'status' as const,
        round: task.round ?? 1,
        actor: 'host' as const,
        text: `工作会话回合异常结束（${reason}），等待自动继续（同一轮）`,
        ...(sessionId !== '' ? { sessionId } : {}),
      }].slice(-100),
    }
  })
  if (updated.status === 'running' && updated.awaitingAutoContinue !== undefined) {
    deps.onTaskChanged?.(updated)
    deps.onAwaitingAutoContinue?.(updated)
    deps.onAutoContinueTakeover?.(taskId)
  }
  return { taskId, status: 'running', sessionStatus: 'idle' }
}

/** 新一轮开始或自动继续已接管：清除恢复中子态（同一 round，不新建轮次）。 */
async function clearAwaitingAutoContinue(deps: WorkStatusDeps, task: TaskRecord, sessionId: string, at: number): Promise<TaskRecord> {
  const updated = await deps.stores.tasks.update(task.id, (current) => {
    if (current.awaitingAutoContinue === undefined) {
      return { ...current, updatedAt: at, lastActivityAt: at }
    }
    const { awaitingAutoContinue: _drop, ...rest } = current
    return {
      ...rest,
      updatedAt: at,
      lastActivityAt: at,
      timeline: [...current.timeline, {
        at,
        type: 'status' as const,
        round: current.round ?? 1,
        actor: 'host' as const,
        text: '自动继续已接管，同轮继续运行',
        ...(sessionId !== '' ? { sessionId } : {}),
      }].slice(-100),
    }
  })
  if (updated.awaitingAutoContinue === undefined) deps.onAwaitingCleared?.(task.id)
  deps.onAutoContinueTakeover?.(task.id)
  return updated
}

/** 处理 turn/start：queued 必须先证明是本轮 dispatch 的 prompt；其余状态沿用原机械更新 + 清恢复中。 */
async function handleTurnStart(
  deps: WorkStatusDeps,
  found: { link: ReturnType<StoreSet['sessions']['list']>[number]; taskId: string },
  task: TaskRecord,
  sessionId: string,
  event: SessionEventLike,
  at: number,
): Promise<WorkStatusResult | null> {
  if (task.status === 'queued') {
    const ownership = await turnOwnership(deps, task, sessionId, turnOf(event) ?? undefined)
    if (ownership === 'foreign') {
      // 不是本轮 dispatch 的 turn（典型：auto-continue 的「继续」或迟到 turn）→ 不翻状态、不动 link。
      return { taskId: task.id, status: 'queued', sessionStatus: 'idle' }
    }
    const applied = await applyQueuedToRunning(deps, task.id, sessionId, at)
    if (applied !== null) return applied
    return { taskId: task.id, status: 'queued', sessionStatus: 'idle' }
  }
  if (task.status === 'blocked') {
    await patchLinkStatus(deps.stores, found.link.sessionId, 'running')
    const transition = await transitionTask(
      { stores: deps.stores, now: () => at, ...(deps.onTaskChanged !== undefined ? { onTaskChanged: deps.onTaskChanged } : {}) },
      {
        taskId: task.id,
        to: 'running',
        actor: 'host_turn',
        timelineText: '工作会话回合开始',
        timelineExtra: { actor: 'host', changes: [{ field: 'status', before: task.status, after: 'running' }] },
      },
    )
    if (transition.ok) {
      return { taskId: task.id, status: 'running', sessionStatus: 'running' }
    }
    return { taskId: task.id, status: 'queued', sessionStatus: 'running' }
  }
  await patchLinkStatus(deps.stores, sessionId, 'running')
  if (task.status === 'running') {
    if (task.awaitingAutoContinue !== undefined) {
      const updated = await clearAwaitingAutoContinue(deps, task, sessionId, at)
      deps.onTaskChanged?.(updated)
    } else {
      const updated = await deps.stores.tasks.update(task.id, (current) => ({
        ...current,
        lastActivityAt: at,
        updatedAt: at,
      }), task.version)
      deps.onTaskChanged?.(updated)
    }
    return { taskId: task.id, status: 'running', sessionStatus: 'running' }
  }
  // review 等状态收到 turn/start：保持原语义（状态不变，只刷新 activity；link 仍置 running）。
  const updated = await deps.stores.tasks.update(task.id, (current) => ({
    ...current,
    lastActivityAt: at,
    updatedAt: at,
  }), task.version)
  deps.onTaskChanged?.(updated)
  return { taskId: task.id, status: 'review', sessionStatus: 'running' }
}

async function handleTurnEnd(
  deps: WorkStatusDeps,
  found: { link: ReturnType<StoreSet['sessions']['list']>[number]; taskId: string },
  task: TaskRecord,
  sessionId: string,
  event: SessionEventLike,
  at: number,
): Promise<WorkStatusResult | null> {
  // link 先置 idle（原有的 sessions link 状态维护）。
  await patchLinkStatus(deps.stores, sessionId, 'idle')
  let events: SessionEventLike[] = []
  try {
    events = await readSessionEvents(deps.ctx, sessionId)
  } catch {
    events = []
  }
  const classification = classifyTurnEnd(event, events)
  if (classification.recovery !== undefined && task.status === 'running') {
    const marked = await markAwaitingAutoContinue(deps, task.id, sessionId, event, classification.recovery, at)
    if (marked !== null) return marked
  }
  if (classification.recovery !== undefined) {
    // 可恢复原因但任务不是 running（queued/blocked/review）：沿用旧语义，不迁移、不注入。
    return { taskId: task.id, status: task.status === 'review' ? 'review' : 'queued', sessionStatus: 'idle' }
  }
  const reviewed = await reviewAtTurnEnd(deps, sessionId, event, at)
  if (reviewed !== null) return { taskId: reviewed.id, status: 'review', sessionStatus: 'idle' }
  const updated = await deps.stores.tasks.update(task.id, (current) => ({
    ...current,
    lastActivityAt: at,
    updatedAt: at,
  }), task.version)
  deps.onTaskChanged?.(updated)
  return { taskId: task.id, status: task.status === 'review' ? 'review' : task.status === 'queued' ? 'queued' : 'running', sessionStatus: 'idle' }
}

async function handleUserMessage(deps: WorkStatusDeps, sessionId: string, event: SessionEventLike): Promise<WorkStatusResult | null> {
  const found = findWorkLink(deps.stores, sessionId)
  if (found === undefined) return null
  const task = deps.stores.tasks.get(found.taskId)
  if (task === undefined) return null
  const data = isRecord(event.data) ? event.data : {}
  const source = isRecord(data.source) ? data.source : {}
  const sourceKind = typeof source.kind === 'string' ? source.kind : ''
  const at = eventTime(deps, event)
  if (sourceKind === AUTO_CONTINUE_SOURCE_KIND) {
    // user/message 是 inbox/spliced 之后的补充认领信号（正常先由 spliced 记 claimedAt）。
    return noteAutoContinueClaim(deps, task, sessionId, at)
  }
  if (task.status !== 'queued') return null
  const rpcId = promptRequestIdOf(event)
  if (rpcId === undefined) return null
  const dispatch = task.dispatchId !== undefined ? deps.stores.dispatches.get(task.dispatchId) : undefined
  if (dispatch === undefined) return null
  if (dispatch.taskId !== task.id || (dispatch.round ?? 1) !== (task.round ?? 1)) return null
  if (dispatch.requestId !== rpcId) return null
  const applied = await applyQueuedToRunning(deps, task.id, sessionId, at)
  return applied
}

function hasAutoContinueInsert(event: SessionEventLike): boolean {
  const data = isRecord(event.data) ? event.data : undefined
  const inserted = data?.inserted
  if (!Array.isArray(inserted)) return false
  return inserted.some((item) => {
    const source = isRecord(item) && isRecord(item.source) ? item.source : undefined
    return source?.kind === AUTO_CONTINUE_SOURCE_KIND
  })
}

async function noteAutoContinueClaim(
  deps: WorkStatusDeps,
  task: TaskRecord,
  sessionId: string,
  at: number,
): Promise<WorkStatusResult | null> {
  // 观察到 auto-continue 的实际接管（inbox source）：无论当时是什么任务态，都作废待确认派发卡。
  deps.onAutoContinueTakeover?.(task.id)
  if (task.status !== 'running' || task.awaitingAutoContinue === undefined) return null
  if (task.awaitingAutoContinue.claimedAt !== undefined) {
    deps.onAutoContinueClaimed?.(task)
    return { taskId: task.id, status: 'running', sessionStatus: 'running' }
  }
  const updated = await deps.stores.tasks.update(task.id, (current) => {
    if (current.status !== 'running' || current.awaitingAutoContinue === undefined) return current
    return {
      ...current,
      awaitingAutoContinue: { ...current.awaitingAutoContinue, claimedAt: at },
      updatedAt: at,
      lastActivityAt: at,
    }
  })
  if (updated.awaitingAutoContinue?.claimedAt !== undefined) {
    deps.onTaskChanged?.(updated)
    deps.onAutoContinueClaimed?.(updated)
    deps.onAutoContinueTakeover?.(task.id)
    return { taskId: task.id, status: 'running', sessionStatus: 'running' }
  }
  return null
}

/** 处理一个 session/event（M1 + 2026-12-29 恢复子态）。 */
export async function handleWorkSessionEvent(deps: WorkStatusDeps, sessionId: string, event: SessionEventLike): Promise<WorkStatusResult | null> {
  const type = event?.type
  if (type === 'user/message') return handleUserMessage(deps, sessionId, event)
  if (type === 'agent/inbox/spliced') {
    if (!hasAutoContinueInsert(event)) return null
    const found = findWorkLink(deps.stores, sessionId)
    if (found === undefined) return null
    const task = deps.stores.tasks.get(found.taskId)
    if (task === undefined) return null
    return noteAutoContinueClaim(deps, task, sessionId, eventTime(deps, event))
  }
  if (type !== 'turn/start' && type !== 'turn/end') return null
  const found = findWorkLink(deps.stores, sessionId)
  if (found === undefined) return null
  const task = deps.stores.tasks.get(found.taskId)
  if (task === undefined) return null
  const at = eventTime(deps, event)
  if (type === 'turn/start') return handleTurnStart(deps, found, task, sessionId, event, at)
  return handleTurnEnd(deps, found, task, sessionId, event, at)
}

/** 注册 session/event 监听（M1 只做状态更新；不注入、不取最后回复）。 */
export function subscribeWorkSessionStatus(deps: WorkStatusDeps): () => void {
  const handler = (...args: unknown[]): void => {
    const [sessionArg, eventArg] = args as [Record<string, unknown> | undefined, SessionEventLike | undefined]
    const sessionId = typeof sessionArg?.id === 'string' ? sessionArg.id : undefined
    if (sessionId === undefined || eventArg === undefined) return
    void handleWorkSessionEvent(deps, sessionId, eventArg).catch(() => undefined)
  }
  const disposable = deps.ctx.on('session/event', handler)
  return () => {
    try {
      disposable?.()
    } catch {
      /* disposer 幂等 */
    }
  }
}

/** 孤儿 turn/start 保留窗口（link 写入前的竞态事件）。 */
export const WORK_STATUS_ORPHAN_TTL_MS = 15_000
/** 启动回填：turn/start 允许早于 link.createdAt 的容差（prompt 先于 link 写入）。 */
const BACKFILL_TURN_START_SLACK_MS = 5_000

export interface WorkStatusTracker {
  subscribe(): () => void
  /** spawn 写 task queued + sessions link 之后调用：若此前已有孤儿 turn/start，补一次 queued→running。 */
  reconcile(taskId: string, sessionId: string): Promise<WorkStatusResult | null>
  /**
   * 启动回填：进程内错过的 turn/start（宿主重启、re-attach 竞态）不会重放；对仍是 queued 的任务读会话事件，
   * 若会话最后一个回合对应当前轮 dispatch prompt 且仍在进行，补一次 queued→running。返回修正条数。
   */
  backfill(): Promise<number>
  handleEvent(sessionId: string, event: SessionEventLike): Promise<WorkStatusResult | null>
  dispose(): void
  orphanCount(): number
}

/**
 * M1 trigger（状态机部分）：处理 turn/start|turn/end 的机械状态更新 + 恢复子态/watchdog。
 * H4：prompt 先启动回合、service 后写 task/link → turn/start 可能先到且找不到 task：这里暂存孤儿事件，
 * spawn 写完后 reconcile 补一次 queued→running（仍需本轮 dispatch prompt 归属）。
 */
export function createWorkStatusTracker(rawDeps: WorkStatusDeps): WorkStatusTracker {
  const now = rawDeps.now ?? (() => Date.now())
  const orphans = new Map<string, { at: number; running: boolean }>()
  /** 会话最近一次 turn/start 的时间：即使事件被旧 link 吃掉，reconcile 也能补 running。 */
  const lastTurnStart = new Map<string, number>()
  const watchdogMs = rawDeps.watchdogMs ?? AWAITING_AUTO_CONTINUE_WATCHDOG_MS
  const watchdogTimers = new Map<string, ReturnType<typeof setTimeout>>()
  const watchdogSeq = new Map<string, number>()
  let disposed = false

  const unref = (timer: ReturnType<typeof setTimeout>): void => {
    ;(timer as unknown as { unref?: () => void }).unref?.()
  }
  const clearWatchdog = (taskId: string): void => {
    const timer = watchdogTimers.get(taskId)
    if (timer !== undefined) clearTimeout(timer)
    watchdogTimers.delete(taskId)
    watchdogSeq.set(taskId, (watchdogSeq.get(taskId) ?? 0) + 1)
  }
  const armWatchdog = (taskId: string): void => {
    if (disposed) return
    clearWatchdog(taskId)
    const seq = (watchdogSeq.get(taskId) ?? 0) + 1
    watchdogSeq.set(taskId, seq)
    const timer = setTimeout(() => {
      if (watchdogSeq.get(taskId) !== seq) return
      watchdogTimers.delete(taskId)
      void runWatchdog(taskId)
    }, Math.max(1, watchdogMs))
    unref(timer)
    watchdogTimers.set(taskId, timer)
  }
  const agentFor = (sessionId: string) => {
    try {
      const agents = rawDeps.ctx.get('agents') as AgentsService | undefined
      return agents?.get?.(sessionId)
    } catch {
      return undefined
    }
  }
  const runWatchdog = async (taskId: string): Promise<void> => {
    if (disposed) return
    const task = rawDeps.stores.tasks.get(taskId)
    if (task === undefined || task.status !== 'running' || task.awaitingAutoContinue === undefined) return
    const sessionId = task.awaitingAutoContinue.sessionId || task.primarySessionId || ''
    const agent = sessionId === '' ? undefined : agentFor(sessionId)
    if (agent?.status === 'running') {
      armWatchdog(taskId)
      return
    }
    const pendingInputs = (agent?.inbox?.nextTurn?.length ?? 0) + (agent?.inbox?.nextStep?.length ?? 0)
    if (pendingInputs > 0) {
      armWatchdog(taskId)
      return
    }
    const reason = task.awaitingAutoContinue.reason ?? 'unknown'
    const at = now()
    const transition = await transitionTask(
      { stores: rawDeps.stores, now: () => at, ...(rawDeps.onTaskChanged !== undefined ? { onTaskChanged: rawDeps.onTaskChanged } : {}) },
      {
        taskId,
        to: 'review',
        actor: 'host_turn',
        timelineText: '自动继续未接管，自动进入待验收（待报告）',
        timelineExtra: { actor: 'host', changes: [{ field: 'status', before: 'running', after: 'review' }], reason: 'auto-continue-not-taken-over' },
        mutate: (_current, changedAt) => ({
          reportPending: { since: changedAt, ...(sessionId !== '' ? { sessionId } : {}) },
        }),
      },
    )
    if (!transition.ok) {
      // 版本冲突/瞬时失败：稍后重试（仍处于 running+awaiting 时）。
      if (!disposed) armWatchdog(taskId)
      return
    }
    if (transition.changed) {
      rawDeps.onAwaitingCleared?.(taskId)
      try {
        await rawDeps.notifyRecoveryExhausted?.(transition.task, { sessionId, reason, at })
      } catch {
        /* 通知失败不影响已落库的 review 状态 */
      }
    }
  }

  const effectiveDeps: WorkStatusDeps = {
    ...rawDeps,
    onAwaitingAutoContinue: (task) => {
      rawDeps.onAwaitingAutoContinue?.(task)
      armWatchdog(task.id)
    },
    onAutoContinueClaimed: (task) => {
      rawDeps.onAutoContinueClaimed?.(task)
      armWatchdog(task.id)
    },
    onAwaitingCleared: (taskId) => {
      rawDeps.onAwaitingCleared?.(taskId)
      clearWatchdog(taskId)
    },
  }

  const prune = (): void => {
    const at = now()
    for (const [sessionId, entry] of orphans) if (at - entry.at > WORK_STATUS_ORPHAN_TTL_MS) orphans.delete(sessionId)
    for (const [sessionId, at2] of lastTurnStart) if (at - at2 > WORK_STATUS_ORPHAN_TTL_MS) lastTurnStart.delete(sessionId)
  }
  const applyRunning = async (taskId: string, sessionId: string, at: number): Promise<WorkStatusResult | null> => {
    const task = rawDeps.stores.tasks.get(taskId)
    if (task === undefined) return null
    if (task.status !== 'queued' && task.status !== 'blocked') {
      return { taskId, status: 'running', sessionStatus: 'running' }
    }
    const result = await applyQueuedToRunning(effectiveDeps, taskId, sessionId, at)
    if (result === null) return null
    return result
  }
  const tracker: WorkStatusTracker = {
    async handleEvent(sessionId, event) {
      const type = event?.type
      if (type !== 'turn/start' && type !== 'turn/end' && type !== 'user/message' && type !== 'agent/inbox/spliced') return null
      if (type === 'turn/start') lastTurnStart.set(sessionId, now())
      const found = findWorkLink(rawDeps.stores, sessionId)
      if (found === undefined) {
        if (type === 'turn/start') orphans.set(sessionId, { at: now(), running: true })
        return null
      }
      return handleWorkSessionEvent(effectiveDeps, sessionId, event)
    },
    async reconcile(taskId, sessionId) {
      prune()
      const orphan = orphans.get(sessionId)
      const recentStart = lastTurnStart.get(sessionId)
      if (orphan === undefined && recentStart === undefined) return null
      orphans.delete(sessionId)
      lastTurnStart.delete(sessionId)
      const task = rawDeps.stores.tasks.get(taskId)
      if (task === undefined) return null
      // 有 session 事件时，必须能对上是本轮 dispatch 的 prompt；auto-continue/迟到 turn 不补 running。
      let events: SessionEventLike[] = []
      try {
        events = await readSessionEvents(rawDeps.ctx, sessionId)
      } catch {
        events = []
      }
      if (events.length > 0) {
        const turnId = openTurnIdOf(events)
        const ownership = await turnOwnership(effectiveDeps, task, sessionId, turnId, events)
        if (ownership === 'foreign') return null
      }
      return applyRunning(taskId, sessionId, now())
    },
    async backfill() {
      let repaired = 0
      for (const link of rawDeps.stores.sessions.list()) {
        if (link.role !== 'work') continue
        const task = rawDeps.stores.tasks.get(link.taskId)
        if (task === undefined || task.status !== 'queued') continue
        if ((link.round ?? 1) < (task.round ?? 1)) continue
        const events = await readSessionEvents(rawDeps.ctx, link.sessionId)
        // 只认「本任务 link 写入前后 ±5s 内开始、且之后再无 turn/end」的回合：排队在别人回合后面的 brief
        // 不算 running；重启后遗留的未结束回合（会话已 abort）也不会被误判。
        const since = link.createdAt - BACKFILL_TURN_START_SLACK_MS
        let lastStartAt = -Infinity
        let lastEndAt = -Infinity
        for (const event of events) {
          const at = typeof event.time === 'number' ? event.time : undefined
          if (at === undefined) continue
          if (event.type === 'turn/start' && at >= since) lastStartAt = Math.max(lastStartAt, at)
          if (event.type === 'turn/end') lastEndAt = Math.max(lastEndAt, at)
        }
        if (lastStartAt === -Infinity || lastEndAt > lastStartAt) continue
        const turnId = openTurnIdOf(events)
        if (turnId !== undefined) {
          const ownership = await turnOwnership(effectiveDeps, task, link.sessionId, turnId, events)
          if (ownership === 'foreign') continue
        }
        const repairedResult = await applyRunning(task.id, link.sessionId, now())
        if (repairedResult !== null) repaired += 1
      }
      return repaired
    },
    subscribe() {
      const handler = (...args: unknown[]): void => {
        const [sessionArg, eventArg] = args as [Record<string, unknown> | undefined, SessionEventLike | undefined]
        const sessionId = typeof sessionArg?.id === 'string' ? sessionArg.id : undefined
        if (sessionId === undefined || eventArg === undefined) return
        void tracker.handleEvent(sessionId, eventArg).catch(() => undefined)
      }
      const disposable = rawDeps.ctx.on('session/event', handler)
      return () => {
        try {
          disposable?.()
        } catch {
          /* 幂等 */
        }
      }
    },
    dispose() {
      disposed = true
      orphans.clear()
      lastTurnStart.clear()
      for (const timer of watchdogTimers.values()) clearTimeout(timer)
      watchdogTimers.clear()
      watchdogSeq.clear()
    },
    orphanCount() {
      prune()
      return orphans.size
    },
  }
  return tracker
}
