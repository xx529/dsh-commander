// 启动后台预热：首次启动后延迟若干秒，按工作区取最近 N 个根会话，低并发批量读 title+questions。
// 严格后台：不 await 到 apply/首条消息/工具调用；失败/stat 不可用/超时静默降级，只记指标。
import { SESSION_CACHE_PREWARM_RETRY_MS, resolveSessionCacheConfig, type SessionCacheConfig } from '../config.ts'
import type { CordisContext } from '../dsh-types.ts'
import type { StoreSet } from '../store/index.ts'
import { collectDispatchContext } from '../dispatch/candidates.ts'
import { configureSessionContent, readSessionContents, sessionContentMetrics } from './session-content.ts'

export interface SessionPrewarmMetrics {
  enabled: boolean
  runs: number
  successes: number
  failures: number
  skipped: number
  sessions: number
  attempted: number
  durationMs: number
  lastAt: number
  retries: number
  lastError?: string
}

export interface SessionPrewarm {
  /** 立即跑一次（测试/手动）；生产由 schedule() 延迟触发。 */
  runNow(): Promise<void>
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
}

const sleepDefault = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** 创建预热器：全局单飞 + 延迟启动 + 失败退避重试一次。 */
export function createSessionPrewarm(deps: SessionPrewarmDeps): SessionPrewarm {
  let inFlight: Promise<void> | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let disposed = false
  let retries = 0
  const metrics: SessionPrewarmMetrics = {
    enabled: true,
    runs: 0,
    successes: 0,
    failures: 0,
    skipped: 0,
    sessions: 0,
    attempted: 0,
    durationMs: 0,
    lastAt: 0,
    retries: 0,
  }
  const sleep = deps.sleep ?? sleepDefault
  const configOf = (): SessionCacheConfig | undefined => (deps.config ?? (() => deps.stores.config.get().sessionCache))()
  const logger = deps.logger ?? deps.ctx.logger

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

  const run = async (): Promise<void> => {
    const config = resolveSessionCacheConfig(configOf())
    metrics.enabled = config.prewarmEnabled
    if (disposed || !config.prewarmEnabled) {
      metrics.skipped += 1
      return
    }
    const persistence = deps.ctx.get('sessionPersistence') as { stat?: unknown } | undefined
    if (typeof persistence?.stat !== 'function') {
      // stat 不可用：预热不会产生可复用缓存；静默跳过。
      metrics.skipped += 1
      return
    }
    configureSessionContent(configOf())
    metrics.runs += 1
    metrics.lastAt = Date.now()
    const startedAt = Date.now()
    metrics.durationMs = 0
    metrics.sessions = 0
    metrics.attempted = 0
    try {
      const commanderSessionId = deps.stores.config.get().commander.sessionId
      // 只读 header：不读正文；真正内容读取由 readSessionContents 按 topN 做。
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
      const pageSize = Math.max(1, config.prewarmConcurrency * 2)
      for (const [workspaceId, sessions] of byWorkspace) {
        if (disposed || Date.now() - startedAt >= config.prewarmBudgetMs) break
        const ids = sessions
          .sort((a, b) => b.lastActiveAt - a.lastActiveAt)
          .slice(0, config.prewarmTopN)
          .map((session) => session.id)
        metrics.sessions += ids.length
        for (let offset = 0; offset < ids.length; offset += pageSize) {
          if (disposed || Date.now() - startedAt >= config.prewarmBudgetMs) break
          const page = ids.slice(offset, offset + pageSize)
          const remaining = Math.max(0, config.prewarmBudgetMs - (Date.now() - startedAt))
          const result = await readSessionContents(deps.ctx, page, {
            budgetMs: remaining,
            concurrency: config.prewarmConcurrency,
            topN: page.length,
          })
          metrics.attempted += result.size
          // 给同进程其它 IO 让路：每页后微错峰；不阻塞调用方（本函数在后台）。
          await sleep(10)
        }
        logger?.info?.(
          `[commander] session-cache prewarm workspace=${workspaceId} topN=${ids.length} attempted=${metrics.attempted} `
          + `elapsedMs=${Date.now() - startedAt} budgetMs=${config.prewarmBudgetMs}`,
        )
      }
      metrics.successes += 1
    } catch (error) {
      metrics.failures += 1
      metrics.lastError = String((error as Error)?.message ?? error).slice(0, 300)
      logger?.warn?.(`[commander] session-cache prewarm failed: ${metrics.lastError}`)
      scheduleRetry()
    } finally {
      metrics.durationMs = Date.now() - startedAt
      const cache = sessionContentMetrics()
      logger?.info?.(
        `[commander] session-cache prewarm done sessions=${metrics.sessions} attempted=${metrics.attempted} `
        + `durationMs=${metrics.durationMs} failures=${metrics.failures} cacheEntries=${cache.cacheEntries} cacheBytes=${cache.cacheBytes}`,
      )
    }
  }

  const runNow = (): Promise<void> => {
    if (inFlight !== undefined) return inFlight
    inFlight = run().finally(() => { inFlight = undefined })
    return inFlight
  }

  const schedule = (): void => {
    if (disposed) return
    const config = resolveSessionCacheConfig(configOf())
    metrics.enabled = config.prewarmEnabled
    if (!config.prewarmEnabled) return
    const delay = deps.delayMs ?? config.prewarmDelayMs
    timer = setTimeout(() => {
      timer = undefined
      void runNow()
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

  return { runNow, schedule, dispose, metrics: () => ({ ...metrics }) }
}
