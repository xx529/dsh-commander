// 启动后台预热：首次启动后延迟若干秒，按工作区取最近 N 个根会话，低并发批量读 title+questions。
// 严格后台：不 await 到 apply/首条消息/工具调用；失败/stat 不可用/超时静默降级，只记指标。
// 5 分钟默认预算下重点保证「覆盖完整 + 可观测截断」：并发 3、每页后短 sleep + setImmediate 让路。
import {
  SESSION_CACHE_PREWARM_BUDGET_MS,
  SESSION_CACHE_PREWARM_RETRY_MS,
  SESSION_CACHE_PREWARM_SCOPE,
  resolveSessionCacheConfig,
  type SessionCacheConfig,
} from '../config.ts'
import type { CordisContext } from '../dsh-types.ts'
import type { StoreSet } from '../store/index.ts'
import { collectDispatchContext } from '../dispatch/candidates.ts'
import { configureSessionContent, readSessionContentsDetailed, sessionContentMetrics } from './session-content.ts'

/** 预热运行状态；`running` 期间 `runId` 指向当前/最近一次运行。 */
export type SessionPrewarmStatus = 'idle' | 'running' | 'success' | 'failed' | 'skipped' | 'disabled'

export interface SessionPrewarmMetrics {
  enabled: boolean
  status: SessionPrewarmStatus
  /** 当前/最近一次运行的 id；手动触发与启动预热共用。 */
  runId: string
  runs: number
  successes: number
  failures: number
  /** 运行级跳过（未启用 / stat 服务不可用 / dispose）。 */
  skipped: number
  /** 本轮可选的非 live 候选会话数（按工作区 topN 截取前）；target/candidates 的差距即覆盖缺口。 */
  candidates: number
  /** 计划预热的会话数（按工作区 topN 截取后）；与 target 同值，保留旧字段兼容。 */
  sessions: number
  /** 计划预热的会话数（= sessions）。 */
  target: number
  /** 本轮预热范围：topN（每工作区截取）或 all（对齐候选集）。 */
  scope: 'topN' | 'all'
  /** 已启动内容读取的会话数（含读取失败）。 */
  attempted: number
  /** 成功读入缓存的会话数。 */
  loaded: number
  /** 读取前 stat/revision 不可用而快速跳过的会话数（不产生日志读）。 */
  skippedNoStat: number
  /** 已启动但未成功写入缓存的读取数（读失败/不稳定/live 竞争等）。 */
  readFailures: number
  /** 本次运行使用的总预算。 */
  budgetMs: number
  /** 定时器排定时刻（手动触发的 runNow 为 0）；用于回推宿主 ready 与启动时间线。 */
  scheduledAt: number
  /** 本轮实际延迟（schedule 时的 delayMs；手动触发为 0）。 */
  delayMs: number
  /** 本轮结束时刻（含失败/跳过）。 */
  endedAt: number
  /** 预算耗尽且仍有未处理会话时为 true。 */
  truncated: boolean
  durationMs: number
  lastAt: number
  retries: number
  lastError?: string
}

export interface SessionPrewarmTriggerResult {
  /** 新运行 id；被单飞合并时返回当前运行 id，未启用/已释放时为空串。 */
  runId: string
  /** running=已启动；joined=并入正在跑的一轮；disabled/disposed=未启动。 */
  status: 'running' | 'joined' | 'disabled' | 'disposed'
  joined: boolean
}

export interface SessionPrewarm {
  /** 立即跑一次（测试/手动）；生产启动由 schedule() 延迟触发。 */
  runNow(): Promise<void>
  /** 手动触发（HTTP 入口）；不等待完成，返回 runId/状态；与启动预热共享单飞锁。 */
  trigger(): SessionPrewarmTriggerResult
  schedule(): void
  dispose(): void
  metrics(): SessionPrewarmMetrics
}

export interface SessionPrewarmDeps {
  ctx: CordisContext
  stores: StoreSet
  logger?: { info?: (...args: unknown[]) => void; warn?: (...args: unknown[]) => void }
  /** 测试覆盖配置；生产读 ConfigRecord.sessionCache。 */
  config?: () => SessionCacheConfig | undefined
  /** 测试覆盖延迟/预算，避免真等。 */
  delayMs?: number
  sleep?: (ms: number) => Promise<void>
  /** 批次之间让路（默认 setImmediate）；测试可注入。 */
  yieldToIo?: () => Promise<void>
}

const sleepDefault = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const yieldDefault = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

/** 创建预热器：全局单飞 + 延迟启动 + 失败退避重试一次 + 手动触发。 */
export function createSessionPrewarm(deps: SessionPrewarmDeps): SessionPrewarm {
  let inFlight: Promise<void> | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let disposed = false
  let retries = 0
  let runSeq = 0
  const metrics: SessionPrewarmMetrics = {
    enabled: true,
    status: 'idle',
    runId: '',
    runs: 0,
    successes: 0,
    failures: 0,
    skipped: 0,
    candidates: 0,
    sessions: 0,
    target: 0,
    scope: SESSION_CACHE_PREWARM_SCOPE,
    attempted: 0,
    loaded: 0,
    skippedNoStat: 0,
    readFailures: 0,
    budgetMs: SESSION_CACHE_PREWARM_BUDGET_MS,
    scheduledAt: 0,
    delayMs: 0,
    endedAt: 0,
    truncated: false,
    durationMs: 0,
    lastAt: 0,
    retries: 0,
  }
  const sleep = deps.sleep ?? sleepDefault
  const yieldToIo = deps.yieldToIo ?? yieldDefault
  const configOf = (): SessionCacheConfig | undefined => (deps.config ?? (() => deps.stores.config.get().sessionCache))()
  const logger = deps.logger ?? deps.ctx.logger
  const newRunId = (): string => `prewarm-${Date.now().toString(36)}-${(runSeq += 1).toString(36)}`

  const unref = (handle: ReturnType<typeof setTimeout> | undefined): void => {
    ;(handle as { unref?: () => void } | undefined)?.unref?.()
  }

  const scheduleRetry = (): void => {
    if (disposed || retries >= 1) return
    retries += 1
    metrics.retries = retries
    retryTimer = setTimeout(() => {
      retryTimer = undefined
      void runNow()
    }, SESSION_CACHE_PREWARM_RETRY_MS)
    unref(retryTimer)
  }

  const run = async (runId: string, manual = false): Promise<void> => {
    const config = resolveSessionCacheConfig(configOf())
    metrics.enabled = config.prewarmEnabled
    metrics.runId = runId
    metrics.status = 'running'
    metrics.endedAt = 0
    // 启动预热受 prewarmEnabled 控制；手动触发不受开关影响（开关默认关，手动入口仍可用）。
    if (disposed || (!manual && !config.prewarmEnabled)) {
      metrics.status = disposed ? 'skipped' : 'disabled'
      metrics.skipped += 1
      return
    }
    const persistence = deps.ctx.get('sessionPersistence') as { stat?: unknown } | undefined
    if (typeof persistence?.stat !== 'function') {
      // stat 不可用：预热不会产生可复用缓存；静默跳过（不读任何日志）。
      metrics.status = 'skipped'
      metrics.skipped += 1
      return
    }
    configureSessionContent(configOf())
    metrics.runs += 1
    metrics.lastAt = Date.now()
    const startedAt = Date.now()
    metrics.durationMs = 0
    metrics.candidates = 0
    metrics.sessions = 0
    metrics.target = 0
    metrics.scope = config.prewarmScope
    metrics.attempted = 0
    metrics.loaded = 0
    metrics.skippedNoStat = 0
    metrics.readFailures = 0
    metrics.budgetMs = config.prewarmBudgetMs
    metrics.truncated = false
    let budgetExceeded = false
    try {
      const commanderSessionId = deps.stores.config.get().commander.sessionId
      // 只读 header：不读正文；真正内容读取由 readSessionContentsDetailed 按 topN 做。
      const context = await collectDispatchContext({ ctx: deps.ctx, stores: deps.stores, commanderSessionId, headersOnly: true })
      const byWorkspace = new Map<string, Array<{ id: string; lastActiveAt: number }>>()
      const sessionsService = deps.ctx.get('sessions') as { get?: (id: string) => unknown } | undefined
      for (const session of context.sessions) {
        // 不预热 live 会话：内存内容继续变化，stat revision 不能代表当前值，且预热不应扰动活跃会话。
        let live: unknown
        try {
          live = await Promise.resolve(sessionsService?.get?.(session.id))
        } catch {
          live = undefined
        }
        if (live !== undefined && live !== null) continue
        const list = byWorkspace.get(session.workspaceId) ?? []
        list.push({ id: session.id, lastActiveAt: session.lastActiveAt })
        byWorkspace.set(session.workspaceId, list)
      }
      const planned: Array<{ workspaceId: string; ids: string[] }> = []
      for (const [workspaceId, sessions] of byWorkspace) {
        const ordered = sessions.sort((a, b) => b.lastActiveAt - a.lastActiveAt)
        metrics.candidates += ordered.length
        // scope=all：target 直接对齐当前候选集（不再按工作区截断）；topN：每工作区最近 N 个。
        const chosen = config.prewarmScope === 'all' ? ordered : ordered.slice(0, config.prewarmTopN)
        const ids = chosen.map((session) => session.id)
        if (ids.length > 0) planned.push({ workspaceId, ids })
        metrics.sessions += ids.length
      }
      metrics.target = metrics.sessions
      const pageSize = Math.max(1, config.prewarmConcurrency * 2)
      for (const { workspaceId, ids } of planned) {
        if (disposed) break
        if (Date.now() - startedAt >= config.prewarmBudgetMs) {
          budgetExceeded = true
          break
        }
        for (let offset = 0; offset < ids.length; offset += pageSize) {
          if (disposed) break
          if (Date.now() - startedAt >= config.prewarmBudgetMs) {
            budgetExceeded = true
            break
          }
          const page = ids.slice(offset, offset + pageSize)
          const remaining = Math.max(0, config.prewarmBudgetMs - (Date.now() - startedAt))
          const result = await readSessionContentsDetailed(deps.ctx, page, {
            budgetMs: remaining,
            concurrency: config.prewarmConcurrency,
            topN: page.length,
            // 预热只为写缓存：stat/revision 不可用的会话直接跳过，不付日志读取成本。
            requireStat: true,
            // sessionQuery.readSession 每次都会 list() 全语料库；预热逐会话读会放大成
            // O(会话数 × 全库) 的启动 IO（2026-12-03 实测 297 会话 232s）。走持久化直读。
            preferPersistenceHandle: true,
          })
          metrics.attempted += result.attempted
          metrics.loaded += result.loaded
          metrics.skippedNoStat += result.skippedNoStat
          metrics.readFailures += result.failed
          if (result.budgetHit) {
            budgetExceeded = true
            break
          }
          // 给同进程其它 IO 让路：短 sleep 错峰 + setImmediate 让出事件循环。
          await sleep(10)
          await yieldToIo()
        }
        if (budgetExceeded) break
        logger?.info?.(
          `[commander] session-cache prewarm workspace=${workspaceId} topN=${ids.length} attempted=${metrics.attempted} `
          + `loaded=${metrics.loaded} skippedNoStat=${metrics.skippedNoStat} elapsedMs=${Date.now() - startedAt} budgetMs=${config.prewarmBudgetMs}`,
        )
      }
      metrics.truncated = budgetExceeded && metrics.attempted + metrics.skippedNoStat < metrics.target
      if (disposed) {
        metrics.status = 'skipped'
        metrics.skipped += 1
      } else {
        metrics.status = 'success'
        metrics.successes += 1
      }
    } catch (error) {
      metrics.failures += 1
      metrics.status = 'failed'
      metrics.lastError = String((error as Error)?.message ?? error).slice(0, 300)
      logger?.warn?.(`[commander] session-cache prewarm failed: ${metrics.lastError}`)
      scheduleRetry()
    } finally {
      metrics.durationMs = Date.now() - startedAt
      metrics.endedAt = Date.now()
      const cache = sessionContentMetrics()
      logger?.info?.(
        `[commander] session-cache prewarm done runId=${runId} scope=${metrics.scope} candidates=${metrics.candidates} target=${metrics.target} attempted=${metrics.attempted} `
        + `loaded=${metrics.loaded} skippedNoStat=${metrics.skippedNoStat} readFailures=${metrics.readFailures} `
        + `truncated=${metrics.truncated} durationMs=${metrics.durationMs} budgetMs=${metrics.budgetMs} `
        + `failures=${metrics.failures} cacheEntries=${cache.cacheEntries} cacheBytes=${cache.cacheBytes}`,
      )
    }
  }

  const startRun = (runId: string, manual = false): Promise<void> => {
    if (inFlight !== undefined) return inFlight
    metrics.runId = runId
    metrics.status = 'running'
    inFlight = run(runId, manual).finally(() => { inFlight = undefined })
    return inFlight
  }

  /** 手动/测试立即跑一轮；启动定时器走 startRun(..., false)。 */
  const runNow = (): Promise<void> => startRun(newRunId(), true)

  const trigger = (): SessionPrewarmTriggerResult => {
    if (disposed) return { runId: '', status: 'disposed', joined: false }
    if (inFlight !== undefined) return { runId: metrics.runId, status: 'joined', joined: true }
    const config = resolveSessionCacheConfig(configOf())
    metrics.enabled = config.prewarmEnabled
    // 手动触发不受启动开关影响：默认关也能一次性预热。
    const runId = newRunId()
    metrics.scheduledAt = Date.now()
    metrics.delayMs = 0
    void startRun(runId, true)
    return { runId, status: 'running', joined: false }
  }

  const schedule = (): void => {
    if (disposed) return
    const config = resolveSessionCacheConfig(configOf())
    metrics.enabled = config.prewarmEnabled
    if (!config.prewarmEnabled) {
      metrics.status = 'disabled'
      return
    }
    const delay = deps.delayMs ?? config.prewarmDelayMs
    metrics.scheduledAt = Date.now()
    metrics.delayMs = delay
    timer = setTimeout(() => {
      timer = undefined
      void startRun(newRunId(), false)
    }, Math.max(0, delay))
    unref(timer)
  }

  const dispose = (): void => {
    disposed = true
    if (timer !== undefined) clearTimeout(timer)
    if (retryTimer !== undefined) clearTimeout(retryTimer)
    timer = undefined
    retryTimer = undefined
  }

  return { runNow, trigger, schedule, dispose, metrics: () => ({ ...metrics }) }
}
