// M3 turn/end 最后回复注入（m2m3-contract-patch §3.1）。
// 触发：work 会话 + 有任务绑定 + reason 允许集 + 无未配对 approval/asked + userQuestions.active 为空。
// 归属：同一会话可承载多个任务（sessions link 只存最后一个），按 prompt/turn 解析到正确 task
//（source.rpcId → DispatchRecord.requestId；旧记录兜底 brief 原文；再兜底唯一活跃任务/link）。
// 去重按 taskId（link 正好指向该任务时仍写 lastInjected）；头 6KB + 剩余预算给尾的截断（上限可配置）；忙时同 session 按 turn 排队；
// 不写任务记录、不轮询、不注入审批内容。
import { INJECTION_HEAD_MAX, INJECTION_REASONS, INJECTION_RETRY_MAX, INJECTION_TEXT_MAX } from '../config.ts'
import type { SessionLinkRecord } from '../schema.ts'
import type { StoreSet } from '../store/index.ts'
import { findTaskTurn, resolveTurnTask } from './attribution.ts'
import { classifyTurnEnd } from './turn-end.ts'

export interface InjectionEventLike {
  seq?: number
  type?: string
  time?: number
  data?: Record<string, unknown>
}

export interface InjectionMetrics {
  injections: number
  deduped: number
  pendingSkipped: number
  injectFailures: number
  /** M3 观测：sessionProjections 不可用导致 userQuestions 无法判定（fail-open，仍注入；只计数）。 */
  projectionUnavailable: number
}

export interface InjectionDelivery {
  accepted?: boolean
  queued?: boolean
}

/** 本次注入的来源（工作会话）：投递侧据此生成上下文卡片的 sender。 */
export interface InjectionContext {
  sessionId: string
  taskId: string
}

export interface TurnReplyInjectorDeps {
  stores: StoreSet
  deliver: (text: string, requestId: string, context: InjectionContext) => Promise<InjectionDelivery>
  getSessionEvents?: (sessionId: string) => Promise<unknown[]> | unknown[]
  getProjection?: (session: unknown) => unknown
  commanderSessionId: () => string
  isBusy?: () => boolean
  now?: () => number
  logger?: { warn?: (message: string) => void }
  /** 合并窗口（忙时同 session 连续停止合并；测试可缩短/置 0）。 */
  mergeWindowMs?: number
  /** 读取当前 [session-reply] 截断上限（每次注入时读，配置热更新对下一轮生效；缺省 8192）。 */
  getInjectionTextMax?: () => number
}

export type InjectionOutcome =
  | { status: 'injected'; sessionId: string; taskId: string; turnId: string; seq: number; truncated: boolean }
  | { status: 'deduped'; sessionId: string }
  | { status: 'skipped'; sessionId: string; reason: 'not_work_session' | 'reason_not_allowed' | 'pending_interaction' | 'no_turn' | 'commander_session' | 'no_text' | 'task_inactive' | 'awaiting_auto_continue' }

/** 「补投回报」结果：只重投回复，不改任务状态（仍由指挥官 commander_task_report 收尾）。 */
export type RepairOutcome =
  | { status: 'injected'; taskId: string; sessionId: string; turnId: string; seq: number; truncated: boolean }
  | { status: 'skipped'; taskId: string; reason: 'task_missing' | 'not_running' | 'no_session' | 'no_reply' | 'turn_running' | 'duplicate' | 'delivery_failed' }

export const EMPTY_REPLY_TEXT = '[session-reply] 本轮无文本回复'

/** 同一会话排队上限：防止指挥官长时间忙时内存无限增长（超出丢最旧）。 */
const PENDING_MAX_PER_SESSION = 20
/** 进程内按 taskId 去重表上限。 */
const INJECTED_TASK_MAX = 256

/** 截断标记最长约 28 字符（`\n…[truncated N chars]…\n`），预留 32 保证整段不超预算。 */
const TRUNCATION_MARKER_RESERVE = 32

/**
 * 头尾截断到 `max` 字符（含截断标记），默认 INJECTION_TEXT_MAX（8192）。
 * 预算：head = min(6144, max - 32)，tail = max - head - 32；标记预留 32 保证整段不超 `max`。
 * 默认 8192 时与旧实现完全一致（max 足够大：head 6144，tail = max - 6144 - 32）。
 * 整段注入（正文 + 元数据行）由 buildInjectionText 按同一上限扣减，保证 ≤ max。
 */
export function truncateInjectionText(text: string, max = INJECTION_TEXT_MAX): { text: string; truncated: boolean } {
  const chars = Array.from(text)
  if (chars.length <= max) return { text, truncated: false }
  // 旧实现 head = min(6144, max - 1)：当 max 小于 6144+32 时 head 会挤掉标记预算导致输出超过 max。
  // 现在 head 同样给截断标记让出 32；max 足够大时仍是 6144，默认行为不变。
  const headLen = Math.min(INJECTION_HEAD_MAX, Math.max(0, max - TRUNCATION_MARKER_RESERVE))
  const tailLen = Math.max(0, max - headLen - TRUNCATION_MARKER_RESERVE)
  const head = chars.slice(0, headLen).join('')
  const tail = tailLen === 0 ? '' : chars.slice(chars.length - tailLen).join('')
  const marker = `\n…[truncated ${chars.length - headLen - tailLen} chars]…`
  return { text: tail === '' ? `${head}${marker}` : `${head}${marker}\n${tail}`, truncated: true }
}

export function buildInjectionText(input: { text: string; taskId: string; sessionId: string; turnId: string; seq: number; maxChars?: number }): { text: string; truncated: boolean } {
  const stripped = String(input.text ?? '').trim()
  const body = stripped === '' ? EMPTY_REPLY_TEXT : `[session-reply] ${stripped}`
  const trailer = (truncated: boolean): string =>
    `\n---\ntaskId=${input.taskId} sessionId=${input.sessionId} turnId=${input.turnId} seq=${input.seq} truncated=${truncated}`
  // 元数据行占掉的字符要从正文预算里扣，保证整条注入 ≤ maxChars（上下文投递上限 = max(8192, maxChars)）。
  const maxChars = input.maxChars ?? INJECTION_TEXT_MAX
  const bodyMax = Math.max(1, maxChars - Array.from(trailer(true)).length)
  const truncated = truncateInjectionText(body, bodyMax)
  return { text: `${truncated.text}${trailer(truncated.truncated)}`, truncated: truncated.truncated }
}

const asString = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined)

function eventTypeOf(event: InjectionEventLike): string {
  return asString(event.type) ?? ''
}

export function reasonKindOf(event: InjectionEventLike): string | undefined {
  const data = event.data ?? {}
  const reason = data.reason
  if (typeof reason === 'string') return reason
  if (typeof reason === 'object' && reason !== null) {
    const record = reason as Record<string, unknown>
    return asString(record.kind) ?? asString(record.type)
  }
  return asString(data.stopReason) ?? asString(data.reasonKind)
}

function textOfAssistantEvent(event: InjectionEventLike): string {
  const data = event.data ?? {}
  const message = (data.message ?? {}) as { content?: unknown }
  const content = Array.isArray(message.content) ? message.content : Array.isArray(data.content) ? (data.content as unknown[]) : []
  const parts: string[] = []
  for (const block of content) {
    const record = block as { type?: unknown; text?: unknown }
    if (record.type === 'text' && typeof record.text === 'string') parts.push(record.text)
  }
  return parts.join('\n').trim()
}

function isPendingApproval(events: InjectionEventLike[]): boolean {
  const approvalEvents = events.filter((event) => {
    const type = eventTypeOf(event)
    return /^(approval|approval\/asked|approval\/request|approval\/decided|approval\/response)/.test(type)
  })
  let lastAsked: number | undefined
  let lastDecided: number | undefined
  for (const event of approvalEvents) {
    const type = eventTypeOf(event)
    const seq = event.seq ?? 0
    if (type.startsWith('approval/asked') || type === 'approval/request') lastAsked = Math.max(lastAsked ?? -1, seq)
    if (type.startsWith('approval/decided') || type === 'approval/response') lastDecided = Math.max(lastDecided ?? -1, seq)
  }
  return lastAsked !== undefined && (lastDecided === undefined || lastAsked > lastDecided)
}

export function createTurnReplyInjector(deps: TurnReplyInjectorDeps) {
  const now = deps.now ?? (() => Date.now())
  const mergeWindowMs = deps.mergeWindowMs ?? 0
  const metrics: InjectionMetrics = { injections: 0, deduped: 0, pendingSkipped: 0, injectFailures: 0, projectionUnavailable: 0 }
  const inflight = new Set<string>()
  /** 同一会话可能在一轮里产生多条 turn/end（共会话多任务）：按 turn 排队，不能只留最后一条。 */
  const pending = new Map<string, Array<{ session: unknown; event: InjectionEventLike }>>()
  /** 进程内按 taskId 去重：link 被别的任务覆盖后，不能被 link.lastInjected 认错。 */
  const lastInjectedByTask = new Map<string, { turnId: string; seq: number }>()
  const timers = new Set<ReturnType<typeof setTimeout>>()
  let disposed = false

  const workLinkOf = (sessionId: string): SessionLinkRecord | undefined =>
    deps.stores.sessions.list().find((link) => link.sessionId === sessionId && link.role === 'work')

  const rememberInjected = (taskId: string, turnId: string, seq: number): void => {
    lastInjectedByTask.set(taskId, { turnId, seq })
    while (lastInjectedByTask.size > INJECTED_TASK_MAX) {
      const first = lastInjectedByTask.keys().next()
      if (first.done === true) break
      lastInjectedByTask.delete(first.value)
    }
  }

  const alreadyInjected = (taskId: string, turnId: string, seq: number, link: SessionLinkRecord | undefined): boolean => {
    const memory = lastInjectedByTask.get(taskId)
    if (memory !== undefined && memory.turnId === turnId && memory.seq >= seq) return true
    if (link !== undefined && link.taskId === taskId && link.lastInjected !== undefined) {
      return link.lastInjected.turnId === turnId && (link.lastInjected.seq ?? -1) >= seq
    }
    return false
  }

  const markInjected = async (taskId: string, link: SessionLinkRecord | undefined, turnId: string, seq: number, at: number): Promise<void> => {
    rememberInjected(taskId, turnId, seq)
    // 只原子改 lastInjected：turn/end 的状态跟踪会并发把 status 写回 idle，整条 upsert 会用旧 running 覆盖它。
    // link 已被别的任务覆盖时不再写，避免把 A 的 turn 当成 B 的已注入记录。
    if (link === undefined || link.taskId !== taskId) return
    await deps.stores.sessions.patch(link.workspaceId, link.sessionId, (current) => (
      current.taskId === taskId ? { ...current, lastInjected: { turnId, seq, at } } : current
    ))
  }

  const sessionEvents = async (sessionId: string): Promise<InjectionEventLike[]> => {
    if (deps.getSessionEvents === undefined) return []
    try {
      const value = await deps.getSessionEvents(sessionId)
      return Array.isArray(value) ? (value as InjectionEventLike[]) : []
    } catch {
      return []
    }
  }

  const userQuestionsActive = (session: unknown): boolean => {
    // fail-open（Lead 裁决 2026-11-18）：投影不可用时不静默丢最后回复，仍注入；只计数便于观测。
    if (deps.getProjection === undefined) {
      metrics.projectionUnavailable += 1
      return false
    }
    try {
      const snapshot = deps.getProjection(session) as { userQuestions?: { active?: unknown } } | undefined
      if (snapshot === undefined || snapshot === null) {
        metrics.projectionUnavailable += 1
        return false
      }
      return Array.isArray(snapshot?.userQuestions?.active) && (snapshot?.userQuestions?.active as unknown[]).length > 0
    } catch {
      metrics.projectionUnavailable += 1
      return false
    }
  }

  const attemptDelivery = async (text: string, requestId: string, context: InjectionContext): Promise<boolean> => {
    for (let attempt = 0; attempt <= INJECTION_RETRY_MAX; attempt += 1) {
      try {
        const result = await deps.deliver(text, requestId, context)
        if (result?.accepted !== false) return true
      } catch (error) {
        deps.logger?.warn?.(`[commander] injection delivery failed (attempt ${attempt + 1}): ${String((error as Error)?.message ?? error)}`)
      }
    }
    return false
  }

  const deliverNow = async (session: unknown, event: InjectionEventLike): Promise<InjectionOutcome> => {
    const sessionId = asString((session as { id?: unknown } | undefined)?.id) ?? ''
    if (sessionId === '' || sessionId === deps.commanderSessionId()) return { status: 'skipped', sessionId, reason: 'commander_session' }
    if (disposed) return { status: 'skipped', sessionId, reason: 'no_turn' }
    const link = workLinkOf(sessionId)
    const events = await sessionEvents(sessionId)
    const turnId = String(event.data?.turn ?? event.seq ?? now())
    const resolution = resolveTurnTask({
      stores: deps.stores,
      sessionId,
      events,
      turnId,
      ...(link !== undefined ? { linkTaskId: link.taskId } : {}),
    })
    if (resolution === undefined) {
      // 保持旧语义：有 link 但任务已终态/未派发时是 task_inactive；否则不是工作会话。
      if (link !== undefined) {
        const linkedTask = deps.stores.tasks.get(link.taskId)
        if (linkedTask !== undefined) return { status: 'skipped', sessionId, reason: 'task_inactive' }
      }
      return { status: 'skipped', sessionId, reason: 'not_work_session' }
    }
    const task = resolution.task
    if (resolution.via === 'link') {
      deps.logger?.warn?.(`[commander] injection attribution fell back to session link: session=${sessionId} task=${task.id} turn=${turnId}`)
    }
    // 只监控「进行中 / 待验收」的任务：验收完成、归档、取消，或尚未派发（draft/proposed/queued/blocked）的
    // 工作会话都不再打扰指挥官（用户 2026-11-18 口径）。
    if (task.status !== 'running' && task.status !== 'review') {
      return { status: 'skipped', sessionId, reason: 'task_inactive' }
    }
    // 2026-12-29 方案 B：可恢复异常结束 / 无可见输出 / error / max-tokens / silent 由 auto-continue 同轮续跑，
    // 不注入「本轮无文本回复」去诱发指挥官自动续派（契约：auto-continue-recovery-contract-patch.md §3）。
    const classification = classifyTurnEnd(event, events)
    if (classification.recovery !== undefined) {
      return { status: 'skipped', sessionId, reason: 'awaiting_auto_continue' }
    }
    if (isPendingApproval(events)) {
      metrics.pendingSkipped += 1
      return { status: 'skipped', sessionId, reason: 'pending_interaction' }
    }
    if (userQuestionsActive(session)) {
      metrics.pendingSkipped += 1
      return { status: 'skipped', sessionId, reason: 'pending_interaction' }
    }
    const assistantEvents = events
      .filter((item) => eventTypeOf(item) === 'assistant/message')
      .filter((item) => String(item.data?.turn ?? '') === turnId || event.data?.turn === undefined)
      .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))
    const lastAssistant = assistantEvents.length > 0 ? assistantEvents[assistantEvents.length - 1] : undefined
    const lastSeq = lastAssistant?.seq ?? event.seq ?? 0
    if (alreadyInjected(task.id, turnId, lastSeq, link)) {
      metrics.deduped += 1
      return { status: 'deduped', sessionId }
    }
    const text = lastAssistant !== undefined ? textOfAssistantEvent(lastAssistant) : ''
    const built = buildInjectionText({
      text, taskId: task.id, sessionId, turnId, seq: lastSeq,
      maxChars: deps.getInjectionTextMax?.() ?? INJECTION_TEXT_MAX,
    })
    const requestId = `inject-${task.id}-${turnId}-${lastSeq}`
    const delivered = await attemptDelivery(built.text, requestId, { sessionId, taskId: task.id })
    const at = now()
    if (delivered) {
      metrics.injections += 1
      await markInjected(task.id, link, turnId, lastSeq, at)
      return { status: 'injected', sessionId, taskId: task.id, turnId, seq: lastSeq, truncated: built.truncated }
    }
    metrics.injectFailures += 1
    // 补一次后无论成败写去重，避免风暴。
    await markInjected(task.id, link, turnId, lastSeq, at)
    return { status: 'skipped', sessionId, reason: 'no_turn' }
  }

  const enqueue = (sessionId: string, session: unknown, event: InjectionEventLike): void => {
    const list = pending.get(sessionId) ?? []
    const turnKey = String(event.data?.turn ?? event.seq ?? '')
    const existing = list.findIndex((item) => String(item.event.data?.turn ?? item.event.seq ?? '') === turnKey)
    if (existing >= 0) list[existing] = { session, event }
    else list.push({ session, event })
    if (list.length > PENDING_MAX_PER_SESSION) list.splice(0, list.length - PENDING_MAX_PER_SESSION)
    pending.set(sessionId, list)
  }

  let flushingPromise: Promise<void> | null = null
  const flushPending = async (): Promise<void> => {
    // 单飞：已有 flush 在跑时复用同一个 promise，显式 flush()/并发 handle 不会拿到“空完成”。
    if (flushingPromise !== null) return flushingPromise
    flushingPromise = (async () => {
      // 循环直到没有可处理的会话：处理期间新入队的同会话事件也要接上，不能留到下一次触发。
      let progressed = true
      while (progressed && !disposed) {
        progressed = false
        for (const sessionId of [...pending.keys()]) {
          if (inflight.has(sessionId)) continue
          const list = pending.get(sessionId)
          if (list === undefined || list.length === 0) {
            pending.delete(sessionId)
            continue
          }
          inflight.add(sessionId)
          try {
            while (list.length > 0 && !disposed) {
              const item = list.shift()
              if (item === undefined) break
              progressed = true
              await deliverNow(item.session, item.event)
            }
          } finally {
            inflight.delete(sessionId)
            if (list.length === 0) pending.delete(sessionId)
          }
        }
      }
    })()
    try {
      await flushingPromise
    } finally {
      flushingPromise = null
    }
  }

  const scheduleFlush = (): void => {
    if (mergeWindowMs <= 0) {
      // 忙时也尽快 flush：投递侧（agent followup / prompt queue）自己会排队；这里若等到下一次
      // turn/end 才 flush，指挥官空闲后可能永久滞留 pending。
      void flushPending()
      return
    }
    const timer = setTimeout(() => {
      timers.delete(timer)
      void flushPending()
    }, mergeWindowMs)
    timer.unref?.()
    timers.add(timer)
  }

  return {
    metrics,
    async handle(session: unknown, event: InjectionEventLike): Promise<InjectionOutcome> {
      if (eventTypeOf(event) !== 'turn/end') return { status: 'skipped', sessionId: '', reason: 'no_turn' }
      const sessionId = asString((session as { id?: unknown } | undefined)?.id) ?? ''
      const reason = reasonKindOf(event)
      if (reason !== undefined && !(INJECTION_REASONS as readonly string[]).includes(reason)) {
        return { status: 'skipped', sessionId, reason: 'reason_not_allowed' }
      }
      if (inflight.has(sessionId) || (deps.isBusy?.() === true)) {
        enqueue(sessionId, session, event) // 忙/在途：同 session 按 turn 排队，避免多任务丢回复
        scheduleFlush()
        return { status: 'skipped', sessionId, reason: 'no_turn' }
      }
      inflight.add(sessionId)
      let outcome: InjectionOutcome
      try {
        outcome = await deliverNow(session, event)
      } finally {
        inflight.delete(sessionId)
        if (pending.size > 0) scheduleFlush()
      }
      return outcome
    },
    /** 测试/关闭用：把 pending 全部投递。 */
    async flush(): Promise<void> {
      await flushPending()
    },
    /**
     * 人手动「补投回报」：任务 running 且当前轮主会话最后一轮已结束，重投带正确 taskId 的
     * [session-reply] 给指挥官。只读会话事件 + 投递，不写任务状态。
     */
    async repair(taskId: string): Promise<RepairOutcome> {
      const task = deps.stores.tasks.get(taskId)
      if (task === undefined) return { status: 'skipped', taskId, reason: 'task_missing' }
      // 自动进待验收（待报）的任务也允许补投：回合已结束，只是指挥官还没收到/还没整理。
      const reportPending = task.status === 'review' && task.reportPending !== undefined
      if (task.status !== 'running' && !reportPending) return { status: 'skipped', taskId, reason: 'not_running' }
      const sessionId = task.primarySessionId ?? ''
      if (sessionId === '') return { status: 'skipped', taskId, reason: 'no_session' }
      const events = await sessionEvents(sessionId)
      const found = findTaskTurn({ stores: deps.stores, taskId, events })
      if (found === undefined) return { status: 'skipped', taskId, reason: 'no_reply' }
      if (!found.ended) return { status: 'skipped', taskId, reason: 'turn_running' }
      const link = workLinkOf(sessionId)
      if (alreadyInjected(taskId, found.turnId, found.seq, link)) return { status: 'skipped', taskId, reason: 'duplicate' }
      const built = buildInjectionText({
        text: found.text, taskId, sessionId, turnId: found.turnId, seq: found.seq,
        maxChars: deps.getInjectionTextMax?.() ?? INJECTION_TEXT_MAX,
      })
      // 确定性 requestId：deliverer 对上下文注入按 requestId 10 分钟内幂等，重复点击不会刷屏。
      const requestId = `repair-${taskId}-${found.turnId}-${found.seq}`
      const delivered = await attemptDelivery(built.text, requestId, { sessionId, taskId })
      if (!delivered) return { status: 'skipped', taskId, reason: 'delivery_failed' }
      metrics.injections += 1
      await markInjected(taskId, link, found.turnId, found.seq, now())
      return { status: 'injected', taskId, sessionId, turnId: found.turnId, seq: found.seq, truncated: built.truncated }
    },
    dispose(): void {
      disposed = true
      for (const timer of timers) clearTimeout(timer)
      timers.clear()
      pending.clear()
      lastInjectedByTask.clear()
    },
  }
}

export type TurnReplyInjector = ReturnType<typeof createTurnReplyInjector>
