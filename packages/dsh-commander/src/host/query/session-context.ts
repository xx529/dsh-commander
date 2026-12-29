// 任务主会话的上下文占用（看板卡片会话标题后的 NN%）。
//
// 口径与 task-runtime 的 contextPct 一致：最近一次 provider usage 的 prompt 侧 token
// （input + cacheRead + cacheWrite；不含 output）÷ 最近一条 request/context 的 contextWindow，
// `min(100, round(used / window * 100))`；**不使用**下一请求预估 projectedTokens。
// 数据源：DSH `sessionProjections` 的 `contextPressure` 视图 —— live Session 用 getProjections，
// 冷会话用 listSessions 的 SessionHeader 走 getProjectionsFromCache（零日志 I/O）。
// 旧宿主 / 未注册该投影 / 缺字段时返回 undefined，Client 缺省不显示（不猜）。
//
// 与 runtime 的区别：runtime 只属于 running 任务；这里对所有绑定 primarySessionId 的活跃任务
// （待派发/运行中/受阻/待验收/已验收）都提供「当前会话」的上下文占用。
import type { CordisContext, SessionProjectionsService, SessionsQueryService } from '../dsh-types.ts'

export interface TaskSessionContext {
  /** 0..100：min(100, round(usedTokens / windowTokens * 100))。 */
  pct: number
  /** 最近一次 provider usage 的 prompt 侧 token（input + cache read + cache write）。 */
  usedTokens: number
  /** 最近一条 `request/context` 的上下文窗口 token 数。 */
  windowTokens: number
}

export interface SessionContextTracker {
  /** 刷新给定会话的上下文占用并写缓存；返回缓存里最新的 sessionId → 值。 */
  refresh(sessionIds: readonly string[]): Promise<Map<string, TaskSessionContext>>
  /** 同步读取上次 refresh / 事件刷新后的结果（emitTaskChange 用）。 */
  get(sessionId: string): TaskSessionContext | undefined
  /**
   * R7：同步读取上次 refresh / 事件刷新后的「DSH 会话 UI 口径」占用：
   * `projectedTokens ?? pressureTokens` ÷ contextWindow（压缩后立即反映），供轮换阈值判定。
   */
  getOccupancy(sessionId: string): TaskSessionContext | undefined
  /** 订阅 session/event：usage 结算 / request/context 后刷新并通知变化。 */
  subscribe(): () => void
  dispose(): void
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const nonNegativeNumber = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined)
const positiveNumber = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined)

/** `contextPressure` 投影视图（pressureTokens / contextWindow）→ 百分比；缺字段/非法返回 undefined。 */
export function contextFromPressureView(view: unknown): TaskSessionContext | undefined {
  if (!isRecord(view)) return undefined
  const used = nonNegativeNumber(view.pressureTokens)
  const window = positiveNumber(view.contextWindow)
  if (used === undefined || window === undefined) return undefined
  return { pct: Math.max(0, Math.min(100, Math.round(used / window * 100))), usedTokens: used, windowTokens: window }
}

/**
 * R7：与 DSH 会话 UI 的 `contextOccupancy` 一致 —— 优先 projectedTokens
 * （pressureTokens + 采样后表面增删/压缩的启发式重估值），缺省回退 pressureTokens。
 * 任务卡既有 `contextFromPressureView` 口径保持不变。
 */
export function occupancyFromPressureView(view: unknown): TaskSessionContext | undefined {
  if (!isRecord(view)) return undefined
  const used = nonNegativeNumber(view.projectedTokens) ?? nonNegativeNumber(view.pressureTokens)
  const window = positiveNumber(view.contextWindow)
  if (used === undefined || window === undefined) return undefined
  return { pct: Math.max(0, Math.min(100, Math.round(used / window * 100))), usedTokens: used, windowTokens: window }
}

/** getProjections / getProjectionsFromCache 的返回值 → contextPressure → 上下文占用。 */
export function contextFromProjectionRead(read: unknown): TaskSessionContext | undefined {
  if (!isRecord(read)) return undefined
  const values = isRecord(read.values) ? read.values : undefined
  return values === undefined ? undefined : contextFromPressureView(values.contextPressure)
}

/** R7：投影读取 → DSH contextOccupancy 口径的占用。 */
export function occupancyFromProjectionRead(read: unknown): TaskSessionContext | undefined {
  if (!isRecord(read)) return undefined
  const values = isRecord(read.values) ? read.values : undefined
  return values === undefined ? undefined : occupancyFromPressureView(values.contextPressure)
}

const sameContext = (left: TaskSessionContext | undefined, right: TaskSessionContext | undefined): boolean =>
  left === right
  || (left !== undefined && right !== undefined
    && left.pct === right.pct && left.usedTokens === right.usedTokens && left.windowTokens === right.windowTokens)

/** 会改变 contextPressure 投影的事件类型（usage 结算与窗口声明）。 */
const CONTEXT_EVENT_TYPES = new Set(['assistant/message', 'assistant/attempt', 'request/context'])

export function createSessionContextTracker(deps: {
  ctx: CordisContext
  /** 事件驱动刷新后值有变化时回调（参数：sessionId）。 */
  onContextChange?: (sessionId: string) => void
}): SessionContextTracker {
  const cache = new Map<string, TaskSessionContext>()
  /** R7：同一批投影读取的 DSH occupancy 口径（projectedTokens 优先）。 */
  const occupancyCache = new Map<string, TaskSessionContext>()
  const headers = new Map<string, unknown>()
  let disposed = false

  const service = <T>(name: string): T | undefined => {
    try { return deps.ctx.get(name) as T | undefined } catch { return undefined }
  }

  const loadHeaders = async (): Promise<void> => {
    const query = service<SessionsQueryService>('sessionQuery')
    if (query?.listSessions === undefined) return
    try {
      const rows = await query.listSessions()
      if (!Array.isArray(rows)) return
      headers.clear()
      for (const item of rows) {
        if (!isRecord(item)) continue
        const header = isRecord(item.header) ? item.header : undefined
        const id = typeof header?.id === 'string'
          ? header.id
          : typeof item.id === 'string'
            ? item.id
            : typeof item.sessionId === 'string' ? item.sessionId : undefined
        if (id !== undefined) headers.set(id, header ?? item)
      }
    } catch {
      // 列表失败：本次冷会话无法解析，保留旧 header 缓存；下次 refresh 再试。
    }
  }

  /**
   * 读一个会话：live 优先（getProjections 同步读 live Session 的投影视图）；
   * 无 live Session 时走 listSessions 的 header + getProjectionsFromCache。
   * 返回 `live` 表示宿主里存在该 live Session（即使投影没有数据，也不再回退冷缓存）。
   */
  const readOne = async (
    sessionId: string,
    coldHeadersLoaded: boolean,
  ): Promise<{ live: boolean; context?: TaskSessionContext; occupancy?: TaskSessionContext }> => {
    const sessions = service<SessionsQueryService>('sessions')
    const projections = service<SessionProjectionsService>('sessionProjections')
    if (projections === undefined) return { live: false }
    if (sessions?.get !== undefined) {
      try {
        const live = await sessions.get(sessionId)
        if (live !== undefined && live !== null) {
          const read = projections.getProjections !== undefined
            ? projections.getProjections(live, ['contextPressure'])
            : projections.snapshot?.(live, ['contextPressure'])
          const context = contextFromProjectionRead(read)
          const occupancy = occupancyFromProjectionRead(read)
          return {
            live: true,
            ...(context !== undefined ? { context } : {}),
            ...(occupancy !== undefined ? { occupancy } : {}),
          }
        }
      } catch {
        // live 读取失败：回退冷缓存
      }
    }
    if (!coldHeadersLoaded) return { live: false }
    const header = headers.get(sessionId)
    if (header === undefined || projections.getProjectionsFromCache === undefined) return { live: false }
    try {
      const read = projections.getProjectionsFromCache(header, ['contextPressure'])
      const context = contextFromProjectionRead(read)
      const occupancy = occupancyFromProjectionRead(read)
      return {
        live: false,
        ...(context !== undefined ? { context } : {}),
        ...(occupancy !== undefined ? { occupancy } : {}),
      }
    } catch {
      return { live: false }
    }
  }

  const refresh = async (sessionIds: readonly string[]): Promise<Map<string, TaskSessionContext>> => {
    const ids = [...new Set(sessionIds.filter((id) => id !== ''))]
    const result = new Map<string, TaskSessionContext>()
    if (ids.length === 0) return result
    // 第一遍：live 会话。记下非 live 的，只有它们才需要 listSessions。
    const liveIds = new Set<string>()
    const contexts = new Map<string, TaskSessionContext | undefined>()
    const occupancies = new Map<string, TaskSessionContext | undefined>()
    for (const id of ids) {
      const read = await readOne(id, false)
      if (read.live) {
        liveIds.add(id)
        contexts.set(id, read.context)
        occupancies.set(id, read.occupancy)
      }
    }
    const coldIds = ids.filter((id) => !liveIds.has(id))
    if (coldIds.length > 0) {
      await loadHeaders()
      for (const id of coldIds) {
        const read = await readOne(id, true)
        contexts.set(id, read.context)
        occupancies.set(id, read.occupancy)
      }
    }
    for (const id of ids) {
      const context = contexts.get(id)
      if (context === undefined) cache.delete(id)
      else {
        cache.set(id, context)
        result.set(id, context)
      }
      const occupancy = occupancies.get(id)
      if (occupancy === undefined) occupancyCache.delete(id)
      else occupancyCache.set(id, occupancy)
    }
    return result
  }

  /** 单会话事件驱动刷新：只在值变化时回调。 */
  const refreshOnEvent = async (sessionId: string): Promise<void> => {
    if (disposed) return
    const previous = cache.get(sessionId)
    await refresh([sessionId])
    if (disposed) return
    const next = cache.get(sessionId)
    if (!sameContext(previous, next)) deps.onContextChange?.(sessionId)
  }

  let unsubscribe: (() => void) | undefined
  const handler = (...args: unknown[]): void => {
    const [sessionArg, eventArg] = args as [{ id?: unknown } | undefined, { type?: unknown } | undefined]
    const type = eventArg?.type
    if (typeof type !== 'string' || !CONTEXT_EVENT_TYPES.has(type)) return
    const sessionId = typeof sessionArg?.id === 'string' ? sessionArg.id : undefined
    if (sessionId === undefined || sessionId === '') return
    // 让 projection 的 session/event listener 先 fold（等本次事件派发结束后的微任务再读）。
    void Promise.resolve().then(() => refreshOnEvent(sessionId)).catch(() => undefined)
  }

  return {
    refresh,
    get(sessionId: string) {
      return cache.get(sessionId)
    },
    getOccupancy(sessionId: string) {
      return occupancyCache.get(sessionId)
    },
    subscribe() {
      if (unsubscribe !== undefined) return unsubscribe
      const disposable = deps.ctx.on('session/event', handler)
      const off = (): void => {
        try { disposable?.() } catch { /* disposer 幂等 */ }
        unsubscribe = undefined
      }
      unsubscribe = off
      return off
    },
    dispose() {
      disposed = true
      unsubscribe?.()
    },
  }
}
