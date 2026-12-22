// 会话内容读取层（v0.2.15）：一次 readSession 同时产出 title + user questions；
// 用 sessionPersistence.stat 的 revision + sizeBytes 做有界 LRU；TTL/maxUses 到期 stale-while-revalidate。
// 约束：不读文件、不解析 jsonl；只调用 ctx.sessionQuery / ctx.sessionPersistence 的宿主 API。
import {
  JEV_SESSION_QUESTION_MAX_CHARS,
  SESSION_CACHE_REFRESH_CONCURRENCY,
  SESSION_CONTENT_BUDGET_MS,
  SESSION_CONTENT_CONCURRENCY,
  SESSION_CONTENT_TOP_N,
  SESSION_CONTENT_TOP_N_MAX,
  resolveSessionCacheConfig,
  type ResolvedSessionCacheConfig,
  type SessionCacheConfig,
} from '../config.ts'
import type { CordisContext, SessionEventLike, SessionPersistenceService } from '../dsh-types.ts'
import { readSessionTitles } from './session-records.ts'

const MAX_QUESTIONS_PER_SESSION = 20

/** 注入类“假用户消息”的前缀（与 session-questions 的过滤规则保持一致）。 */
const INJECTED_PREFIXES = [
  '<system-reminder>',
  '<available_skills>',
  'Current runtime context',
  'The approval policy changed',
  'Time sampled',
  'Browser time zone',
]

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** 从一条 user/message 事件取真实用户文本；注入消息/非文本返回 null。 */
export function userTextOf(event: SessionEventLike): string | null {
  if (event.type !== 'user/message') return null
  const data = event.data
  if (!isRecord(data)) return null
  if (isRecord(data.source)) {
    const kind = typeof data.source.kind === 'string' ? data.source.kind : ''
    if (kind !== '' && kind !== 'user') return null
  }
  const content = data.content
  if (!Array.isArray(content)) return null
  const text = content
    .filter(isRecord)
    .filter((part) => part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text as string)
    .join('\n')
    .trim()
  if (text === '') return null
  if (INJECTED_PREFIXES.some((prefix) => text.startsWith(prefix))) return null
  return text.slice(0, JEV_SESSION_QUESTION_MAX_CHARS)
}

/**
 * 从完整事件日志提取用户提问（按时间序；最多 20 条，首条/末条必留）。
 * 与 session-questions.readSessionUserQuestions 的筛选/裁剪语义一致。
 */
export function extractUserQuestions(events: readonly SessionEventLike[]): string[] {
  const all: string[] = []
  for (const event of events) {
    const text = userTextOf(event)
    if (text !== null) all.push(text)
  }
  if (all.length <= MAX_QUESTIONS_PER_SESSION) return all
  const middle = all.slice(1, -1)
  const middleLimit = MAX_QUESTIONS_PER_SESSION - 2
  const picked = middle
    .map((text, index) => ({ text, index }))
    .sort((a, b) => b.text.length - a.text.length || a.index - b.index)
    .slice(0, middleLimit)
  const pickedIndexes = new Set(picked.map((item) => item.index))
  return [all[0] as string, ...middle.filter((_text, index) => pickedIndexes.has(index)), all[all.length - 1] as string]
}

/** 最新 `session/title` 事件（latest-wins；与宿主 foldSessionTitle 一致）。 */
export function titleOfEvents(events: readonly SessionEventLike[]): { title: string; updatedAt: number } {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event?.type !== 'session/title') continue
    const data = event.data
    const title = isRecord(data) && typeof data.title === 'string' ? data.title : ''
    return { title, updatedAt: typeof event.time === 'number' ? event.time : 0 }
  }
  return { title: '', updatedAt: 0 }
}

export interface SessionContentSnapshot {
  id: string
  title: string
  titleUpdatedAt: number
  createdAt: number
  questions: string[]
  /** 命中缓存 / 完成一次合并读取后为 true；仅标题读取的条目为 false。 */
  questionsLoaded: boolean
  cached: boolean
  /** TTL/maxUses 到期时返回旧值并已排后台刷新；调用方可据此展示“可能稍旧”。 */
  stale?: boolean
}

export interface SessionContentMetrics {
  titleBatches: number
  titleReads: number
  /** 快照期因 coldLimit 跳过、留待后台补读的标题数（0.2.22 起可观测）。 */
  titleSkipped: number
  contentReads: number
  /** 预热直读持久化 handle 成功次数（0.2.20 起可观测；用于确认直读是否真的生效）。 */
  handleReads: number
  /** 预热直读不可用/失败而回退 readSession 的次数。 */
  handleFallbacks: number
  /** 最近一次回退原因（截断，便于下次重启定位）。 */
  lastHandleError?: string
  /** 未过期的 title/content 命中总数（fresh 命中；与 staleHits 构成命中分布）。 */
  freshHits: number
  titleHits: number
  contentHits: number
  /** TTL/maxUses 到期、读失败或 dispatch 期间延后刷新的命中数。 */
  staleHits: number
  refreshes: number
  refreshFailures: number
  /** 进入后台刷新队列的 job 数（去重前的累计入队次数）。 */
  refreshQueued: number
  /** 因 dispatch/attach 前台读让路而被延迟启动的 job 数（每个 job 只计一次）。 */
  refreshDeferred: number
  /** dispatch/attach 期间命中 stale、未立即刷新的次数（刷新被延迟到派发结束）。 */
  refreshSkippedDuringDispatch: number
  /** 刷新 job 已开始、因前台读插入而在 IO 步骤之间主动中断的次数。 */
  refreshesInterrupted: number
  sizeMisses: number
  memoryRejected: number
  unstableReads: number
  evictions: number
  cacheEntries: number
  cacheBytes: number
  /** 观测 gauge：当前排队等待启动的刷新 job 数。 */
  refreshQueueDepth: number
  /** 观测 gauge：当前正在执行的刷新 job 数。 */
  refreshActive: number
}

interface CacheEntry {
  id: string
  revision: string
  sizeBytes: number
  title: string
  titleUpdatedAt: number
  createdAt: number
  questions?: string[]
  questionsLoaded: boolean
  cachedAt: number
  uses: number
  bytes: number
}

interface RevisionInfo {
  revision: string
  sizeBytes: number
}

let policy: ResolvedSessionCacheConfig = resolveSessionCacheConfig(undefined)
const cache = new Map<string, CacheEntry>()
let cacheBytes = 0
const metrics: SessionContentMetrics = {
  titleBatches: 0,
  titleReads: 0,
  titleSkipped: 0,
  contentReads: 0,
  handleReads: 0,
  handleFallbacks: 0,
  freshHits: 0,
  titleHits: 0,
  contentHits: 0,
  staleHits: 0,
  refreshes: 0,
  refreshFailures: 0,
  refreshQueued: 0,
  refreshDeferred: 0,
  refreshSkippedDuringDispatch: 0,
  refreshesInterrupted: 0,
  sizeMisses: 0,
  memoryRejected: 0,
  unstableReads: 0,
  evictions: 0,
  cacheEntries: 0,
  cacheBytes: 0,
  refreshQueueDepth: 0,
  refreshActive: 0,
}

/** 设置缓存策略（TTL/maxUses/上限）；非法值由 resolveSessionCacheConfig 归一化。 */
export function configureSessionContent(config: SessionCacheConfig | undefined): void {
  policy = resolveSessionCacheConfig(config)
  evict()
}

export function sessionCachePolicy(): ResolvedSessionCacheConfig {
  return { ...policy }
}

const keyOf = (id: string, revision: string): string => `${id}\u0000${revision}`

function entryBytes(entry: Omit<CacheEntry, 'bytes'>): number {
  const questions = entry.questions?.join('\n') ?? ''
  return (entry.id.length + entry.revision.length + entry.title.length + questions.length) * 2 + 96
}

function evict(): void {
  while (cache.size > policy.maxEntries || cacheBytes > policy.maxBytes) {
    const oldest = cache.keys().next().value as string | undefined
    if (oldest === undefined) break
    const entry = cache.get(oldest)
    if (entry !== undefined) cacheBytes -= entry.bytes
    cache.delete(oldest)
    metrics.evictions += 1
  }
  metrics.cacheEntries = cache.size
  metrics.cacheBytes = cacheBytes
}

function cacheGet(
  id: string,
  info: RevisionInfo,
  needQuestions: boolean,
  now: number,
): { entry: CacheEntry; stale: boolean } | undefined {
  const key = keyOf(id, info.revision)
  const entry = cache.get(key)
  if (entry === undefined) return undefined
  // 命中时比对 sizeBytes：revision 可能因实现变化而少包含 size；对不上按 miss 处理（同步重读）。
  if (entry.sizeBytes !== info.sizeBytes) {
    metrics.sizeMisses += 1
    return undefined
  }
  if (needQuestions && !entry.questionsLoaded) return undefined
  entry.uses += 1
  const stale = now - entry.cachedAt >= policy.ttlMs || entry.uses >= policy.maxUses
  // LRU touch
  cache.delete(key)
  cache.set(key, entry)
  return { entry, stale }
}

/** 找该 session 最近一次缓存（不要求 revision 相同）；用于读失败时保留旧值。 */
function latestEntryFor(id: string, needQuestions: boolean): CacheEntry | undefined {
  let latest: CacheEntry | undefined
  for (const entry of cache.values()) {
    if (entry.id !== id) continue
    if (needQuestions && !entry.questionsLoaded) continue
    if (latest === undefined || entry.cachedAt > latest.cachedAt) latest = entry
  }
  return latest
}

function cacheSet(entry: Omit<CacheEntry, 'bytes' | 'cachedAt' | 'uses'> & { cachedAt?: number; uses?: number }): void {
  const key = keyOf(entry.id, entry.revision)
  const previous = cache.get(key)
  if (previous !== undefined) cacheBytes -= previous.bytes
  const next: CacheEntry = {
    ...entry,
    cachedAt: entry.cachedAt ?? Date.now(),
    uses: entry.uses ?? 0,
    bytes: entryBytes({ ...entry, cachedAt: 0, uses: 0 }),
  }
  cache.set(key, next)
  cacheBytes += next.bytes
  evict()
}

export function resetSessionContentMetrics(): void {
  for (const key of Object.keys(metrics) as Array<keyof SessionContentMetrics>) {
    if (key === 'cacheEntries' || key === 'cacheBytes' || key === 'refreshQueueDepth' || key === 'refreshActive') continue
    if (key === 'lastHandleError') {
      delete metrics.lastHandleError
      continue
    }
    metrics[key] = 0
  }
  cache.clear()
  cacheBytes = 0
  metrics.cacheEntries = 0
  metrics.cacheBytes = 0
}

export function sessionContentMetrics(): SessionContentMetrics {
  return { ...metrics, cacheEntries: cache.size, cacheBytes, refreshQueueDepth: refreshQueue.length, refreshActive }
}

/** 缓存 revision + sizeBytes；live / memory: pending revision 一律不走缓存。 */
async function revisionInfoOf(ctx: CordisContext, sessionId: string): Promise<RevisionInfo | undefined> {
  try {
    const sessions = ctx.get('sessions') as { get?: (id: string) => unknown } | undefined
    const live = await Promise.resolve(sessions?.get?.(sessionId)).catch(() => undefined)
    if (live !== undefined && live !== null) return undefined
    const persistence = ctx.get('sessionPersistence') as SessionPersistenceService | undefined
    const snapshot = await persistence?.stat?.(sessionId)
    const revision = snapshot?.revision
    if (revision === undefined || revision === null) return undefined
    const text = String(revision)
    // pending 会话的 revision 是 memory:counter，不随 append 推进；拒绝入缓存。
    if (text.startsWith('memory:')) {
      metrics.memoryRejected += 1
      return undefined
    }
    return {
      revision: text,
      sizeBytes: typeof snapshot?.sizeBytes === 'number' ? snapshot.sizeBytes : -1,
    }
  } catch {
    return undefined
  }
}

interface ContentFetch {
  info: RevisionInfo | undefined
  after: RevisionInfo | undefined
  snapshot: SessionContentSnapshot | undefined
}

/** 内容读取选项；预热只读 title/questions，不需要 sessionQuery 的整库 listing。 */
export interface SessionContentReadOptions {
  /**
   * 默认（未显式传 false）优先用 sessionPersistence.open 直读单个日志。
   * sessionQuery.readSession 每次都会先 list() 全语料库（当前 ~1248 个会话的目录/stat/首帧读取），
   * 普通 attach 的 topN 与预热逐会话调用都会放大成 O(会话数 × 全库) 的 IO；直读只定位目标会话。
   * 服务不可用/失败时回退到 sessionQuery.readSession，语义不变。
   * 显式传 false 可强制走 readSession（测试/诊断用）。
   */
  preferPersistenceHandle?: boolean
}

interface SessionPersistenceReadHandle {
  header?: { createdAt?: number } | undefined
  read?: (offset?: number, length?: number) => Promise<{ events?: unknown } | undefined> | { events?: unknown } | undefined
  close?: () => Promise<void> | void
}

interface SessionPersistenceReadService extends SessionPersistenceService {
  open?: (sessionId: string, access: 'read') => Promise<SessionPersistenceReadHandle | undefined> | SessionPersistenceReadHandle | undefined
}

/** 直接读单个持久化日志（不经过 sessionQuery 的全库 listing）；失败/不可用时返回 undefined。 */
async function readSnapshotViaPersistence(
  ctx: CordisContext,
  sessionId: string,
): Promise<{ session?: { createdAt?: number }; events?: SessionEventLike[] } | undefined> {
  const persistence = ctx.get('sessionPersistence') as SessionPersistenceReadService | undefined
  if (typeof persistence?.open !== 'function') {
    metrics.handleFallbacks += 1
    metrics.lastHandleError = 'sessionPersistence.open unavailable'
    return undefined
  }
  // live 会话不读持久化：内存内容可能领先已落盘内容。
  const sessions = ctx.get('sessions') as { get?: (id: string) => unknown } | undefined
  try {
    const live = await Promise.resolve(sessions?.get?.(sessionId))
    if (live !== undefined && live !== null) {
      metrics.handleFallbacks += 1
      metrics.lastHandleError = 'live session'
      return undefined
    }
  } catch {
    // 服务不可用：按非 live 处理，直读失败会回退。
  }
  let handle: SessionPersistenceReadHandle | undefined
  try {
    handle = await persistence.open(sessionId, 'read')
  } catch (error) {
    metrics.handleFallbacks += 1
    metrics.lastHandleError = `open failed: ${String((error as Error)?.message ?? error).slice(0, 160)}`
    return undefined
  }
  if (handle === undefined || typeof handle.read !== 'function') {
    metrics.handleFallbacks += 1
    metrics.lastHandleError = 'handle.read unavailable'
    try {
      await handle?.close?.()
    } catch {
      // 关闭失败不影响回退。
    }
    return undefined
  }
  try {
    const result = await handle.read(0)
    const events = Array.isArray(result?.events) ? result.events as SessionEventLike[] : []
    const createdAt = handle.header?.createdAt
    metrics.handleReads += 1
    return { session: { createdAt: typeof createdAt === 'number' ? createdAt : 0 }, events }
  } catch (error) {
    metrics.handleFallbacks += 1
    metrics.lastHandleError = `read failed: ${String((error as Error)?.message ?? error).slice(0, 160)}`
    return undefined
  } finally {
    try {
      await handle.close?.()
    } catch {
      // 已拿到事件时关闭失败不影响结果。
    }
  }
}

async function fetchSessionContent(
  ctx: CordisContext,
  sessionId: string,
  options: SessionContentReadOptions = {},
): Promise<ContentFetch> {
  const query = ctx.get('sessionQuery') as {
    readSession?: (id: string) => Promise<{ session?: { createdAt?: number }; events?: SessionEventLike[] }> | { session?: { createdAt?: number }; events?: SessionEventLike[] }
  } | undefined
  const info = await revisionInfoOf(ctx, sessionId)
  let snapshot: { session?: { createdAt?: number }; events?: SessionEventLike[] } | undefined
  // P0-2：默认直读单会话句柄（不 list() 全库）；live/句柄不可用/读取失败时回退 readSession。
  if (options.preferPersistenceHandle !== false) {
    snapshot = await readSnapshotViaPersistence(ctx, sessionId)
  }
  if (snapshot === undefined) {
    if (query?.readSession === undefined) return { info, after: undefined, snapshot: undefined }
    try {
      snapshot = await query.readSession(sessionId)
    } catch {
      return { info, after: undefined, snapshot: undefined }
    }
  }
  metrics.contentReads += 1
  const events = Array.isArray(snapshot?.events) ? snapshot.events : []
  const title = titleOfEvents(events)
  const createdAt = typeof snapshot?.session?.createdAt === 'number' ? snapshot.session.createdAt : 0
  const questions = extractUserQuestions(events)
  const after = await revisionInfoOf(ctx, sessionId)
  return {
    info,
    after,
    snapshot: {
      id: sessionId,
      title: title.title,
      titleUpdatedAt: title.updatedAt,
      createdAt,
      questions,
      questionsLoaded: true,
      cached: false,
    },
  }
}

function isStable(info: RevisionInfo | undefined, after: RevisionInfo | undefined): info is RevisionInfo {
  return info !== undefined && after !== undefined && after.revision === info.revision && after.sizeBytes === info.sizeBytes
}

// ---------------------------------------------------------------- 前台读让路（dispatch/attach）

/**
 * 前台读的嵌套计数。>0 时后台 stale 刷新整体暂停：不再启动新 job；已启动的 job 在下一个
 * IO 步骤之间主动中断（可中断）。前台读结束（计数归零）后再 drain 队列。
 * 只由 collectDispatchContext（非 headersOnly）包裹，预热/普通读取不触发。
 */
let foregroundReadDepth = 0

/** 标记 dispatch/attach 前台读开始；返回幂等释放函数，释放到 0 时恢复刷新队列。 */
export function beginForegroundRead(): () => void {
  foregroundReadDepth += 1
  // 已在队列里的刷新 job 也标记为延后（它们会在前台读结束后再启动）。
  if (foregroundReadDepth === 1) drainRefresh()
  let released = false
  return () => {
    if (released) return
    released = true
    foregroundReadDepth = Math.max(0, foregroundReadDepth - 1)
    if (foregroundReadDepth === 0) drainRefresh()
  }
}

/** 是否存在进行中的 dispatch/attach 前台读（测试/指标用）。 */
export function foregroundReadActive(): boolean {
  return foregroundReadDepth > 0
}

// ---------------------------------------------------------------- 后台 stale refresh（低并发、single-flight、dispatch 期间让路）

interface RefreshJob {
  run: () => Promise<void>
  /** 是否已因前台读让路被延迟过；每个 job 只计一次 refreshDeferred。 */
  deferred: boolean
}

const refreshQueue: RefreshJob[] = []
const refreshQueued = new Set<string>()
let refreshActive = 0

function enqueueRefresh(id: string, entry: CacheEntry): void {
  const key = keyOf(id, entry.revision)
  if (refreshQueued.has(key)) return
  refreshQueued.add(key)
  metrics.refreshQueued += 1
  const job: RefreshJob = {
    deferred: false,
    async run() {
      try {
        await refreshEntry(id, entry)
      } finally {
        refreshQueued.delete(key)
      }
    },
  }
  refreshQueue.push(job)
  drainRefresh()
}

function drainRefresh(): void {
  if (foregroundReadDepth > 0) {
    // 前台读期间不启动任何刷新 job；把已在队列里的 job 标记为「已延后」（每 job 一次）。
    for (const job of refreshQueue) {
      if (job.deferred) continue
      job.deferred = true
      metrics.refreshDeferred += 1
    }
    return
  }
  while (refreshActive < SESSION_CACHE_REFRESH_CONCURRENCY && refreshQueue.length > 0) {
    const job = refreshQueue.shift()
    if (job === undefined) break
    refreshActive += 1
    void job.run().finally(() => {
      refreshActive -= 1
      drainRefresh()
    })
  }
}

/** 后台按 revision + sizeBytes 校验：未变只重置 TTL/uses，不重读；变了才读并替换。 */
async function refreshEntry(id: string, entry: CacheEntry): Promise<void> {
  const ctx = refreshContext
  if (ctx === undefined) return
  // 可中断：前台读开始后，不再推进新的 IO 步骤；保留 stale 缓存，等下次命中再刷新。
  if (foregroundReadDepth > 0) {
    metrics.refreshesInterrupted += 1
    return
  }
  const info = await revisionInfoOf(ctx, id)
  if (foregroundReadDepth > 0) {
    metrics.refreshesInterrupted += 1
    return
  }
  if (info === undefined) {
    metrics.refreshFailures += 1
    return
  }
  if (info.revision === entry.revision && info.sizeBytes === entry.sizeBytes) {
    cacheSet({ ...entry, cachedAt: Date.now(), uses: 0 })
    metrics.refreshes += 1
    return
  }
  const fetched = await fetchSessionContent(ctx, id)
  if (foregroundReadDepth > 0) {
    metrics.refreshesInterrupted += 1
    return
  }
  if (fetched.snapshot === undefined || !isStable(fetched.info, fetched.after)) {
    metrics.refreshFailures += 1
    return
  }
  cacheSet({
    id,
    revision: fetched.info.revision,
    sizeBytes: fetched.info.sizeBytes,
    title: fetched.snapshot.title,
    titleUpdatedAt: fetched.snapshot.titleUpdatedAt,
    createdAt: fetched.snapshot.createdAt,
    questions: fetched.snapshot.questions,
    questionsLoaded: true,
  })
  metrics.refreshes += 1
}

/** 最近一次读请求的 ctx，供后台 refresher 使用；不持有请求生命周期之外的资源。 */
let refreshContext: CordisContext | undefined

function scheduleRefresh(ctx: CordisContext, id: string, entry: CacheEntry): void {
  refreshContext = ctx
  // dispatch/attach 期间命中 stale：不立即刷新（enqueue 后 drain 会让路），单独计数便于验证。
  if (foregroundReadDepth > 0) metrics.refreshSkippedDuringDispatch += 1
  enqueueRefresh(id, entry)
}

/**
 * 一次 readSession 同时产出 title + questions（合并读取）。
 * 读前/读后各 stat 一次：revision+size 未变才写缓存；TTL/maxUses 到期返回旧值并排后台刷新。
 */
export async function readSessionContent(
  ctx: CordisContext,
  sessionId: string,
  options: SessionContentReadOptions = {},
): Promise<SessionContentSnapshot | undefined> {
  const now = Date.now()
  const info = await revisionInfoOf(ctx, sessionId)
  if (info !== undefined) {
    const hit = cacheGet(sessionId, info, true, now)
    if (hit !== undefined) {
      if (hit.stale) {
        metrics.staleHits += 1
        scheduleRefresh(ctx, sessionId, hit.entry)
      } else {
        metrics.contentHits += 1
        metrics.freshHits += 1
      }
      return {
        id: sessionId,
        title: hit.entry.title,
        titleUpdatedAt: hit.entry.titleUpdatedAt,
        createdAt: hit.entry.createdAt,
        questions: [...(hit.entry.questions ?? [])],
        questionsLoaded: true,
        cached: true,
        ...(hit.stale ? { stale: true } : {}),
      }
    }
  }

  const previous = latestEntryFor(sessionId, true)
  const fetched = await fetchSessionContent(ctx, sessionId, options)
  if (fetched.snapshot === undefined) {
    // 读失败：保留旧值（stale），不把缓存清空；后台刷新失败同样走这里。
    if (previous === undefined) return undefined
    metrics.refreshFailures += 1
    metrics.staleHits += 1
    scheduleRefresh(ctx, sessionId, previous)
    return {
      id: sessionId,
      title: previous.title,
      titleUpdatedAt: previous.titleUpdatedAt,
      createdAt: previous.createdAt,
      questions: [...(previous.questions ?? [])],
      questionsLoaded: true,
      cached: true,
      stale: true,
    }
  }
  if (isStable(fetched.info, fetched.after)) {
    cacheSet({
      id: sessionId,
      revision: fetched.info.revision,
      sizeBytes: fetched.info.sizeBytes,
      title: fetched.snapshot.title,
      titleUpdatedAt: fetched.snapshot.titleUpdatedAt,
      createdAt: fetched.snapshot.createdAt,
      questions: fetched.snapshot.questions,
      questionsLoaded: true,
    })
  } else if (fetched.info !== undefined && fetched.after !== undefined) {
    metrics.unstableReads += 1
  }
  return fetched.snapshot
}

export interface SessionContentBatchResult {
  contents: Map<string, SessionContentSnapshot>
  /** 已启动内容读取的会话数（含读取失败）。 */
  attempted: number
  /** 成功返回快照（通常已写入缓存）的会话数。 */
  loaded: number
  /** requireStat=true 时，读取前 stat/revision 不可用而跳过的会话数。 */
  skippedNoStat: number
  /** 已启动但未返回快照的读取数。 */
  failed: number
  /** 预算耗尽且仍有未启动的会话时为 true。 */
  budgetHit: boolean
}

/**
 * 有界并发 + 预算的批量合并读取（带计数）：超时后不再启动新会话；已启动的读继续完成。
 * `requireStat` 仅预热使用：先做一次 revision 探测，stat 不可用/失败/live/memory 会话直接跳过，
 * 避免为「读进来也进不了缓存」的会话付日志读取成本；普通读取路径不开启，语义不变。
 */
export async function readSessionContentsDetailed(
  ctx: CordisContext,
  sessionIds: readonly string[],
  options: { budgetMs?: number; concurrency?: number; topN?: number; requireStat?: boolean; preferPersistenceHandle?: boolean } = {},
): Promise<SessionContentBatchResult> {
  const ids = [...new Set(sessionIds.filter((id) => typeof id === 'string' && id !== ''))].slice(
    0,
    Math.max(0, Math.trunc(options.topN ?? SESSION_CONTENT_TOP_N)),
  )
  const contents = new Map<string, SessionContentSnapshot>()
  const result: SessionContentBatchResult = {
    contents,
    attempted: 0,
    loaded: 0,
    skippedNoStat: 0,
    failed: 0,
    budgetHit: false,
  }
  if (ids.length === 0) return result
  const startedAt = Date.now()
  const budgetMs = Math.max(0, options.budgetMs ?? SESSION_CONTENT_BUDGET_MS)
  const concurrency = Math.max(1, Math.trunc(options.concurrency ?? SESSION_CONTENT_CONCURRENCY))
  const requireStat = options.requireStat === true
  let cursor = 0
  const worker = async (): Promise<void> => {
    for (;;) {
      if (Date.now() - startedAt >= budgetMs) {
        if (cursor < ids.length) result.budgetHit = true
        return
      }
      const index = cursor
      if (index >= ids.length) return
      cursor += 1
      const id = ids[index] as string
      if (requireStat) {
        const info = await revisionInfoOf(ctx, id)
        if (info === undefined) {
          result.skippedNoStat += 1
          continue
        }
      }
      result.attempted += 1
      const snapshot = await readSessionContent(ctx, id, {
        ...(options.preferPersistenceHandle !== undefined ? { preferPersistenceHandle: options.preferPersistenceHandle } : {}),
      })
      if (snapshot !== undefined) {
        contents.set(id, snapshot)
        result.loaded += 1
      } else {
        result.failed += 1
      }
    }
  }
  await Promise.allSettled(Array.from({ length: Math.min(concurrency, ids.length) }, () => worker()))
  return result
}

/** 兼容包装：返回成功读到的 map；失败/跳过的 id 不在 map 中（与旧实现一致）。 */
export async function readSessionContents(
  ctx: CordisContext,
  sessionIds: readonly string[],
  options: { budgetMs?: number; concurrency?: number; topN?: number } = {},
): Promise<Map<string, SessionContentSnapshot>> {
  return (await readSessionContentsDetailed(ctx, sessionIds, options)).contents
}

/**
 * 标题批量读取 + revision 缓存：命中不读；未命中一次 readTitleSnapshots（宿主批量），
 * 读后 stat 校验，稳定才写缓存；TTL/maxUses 到期返回旧值并排后台刷新。
 */
export interface SessionTitleReadOptions {
  /** true = 只返回缓存命中，未命中直接跳过（快照首屏用，避免冷读整包日志）。 */
  cacheOnly?: boolean
  /** 未命中时最多冷读多少个会话标题；其余留待后续快照/预热。 */
  coldLimit?: number
  /** 被 coldLimit 跳过的 id（供调用方延后、分批补读，避免启动期一次性冷读）。 */
  onColdSkipped?: (ids: readonly string[]) => void
}

export async function readSessionTitlesCached(
  ctx: CordisContext,
  sessionIds: readonly string[],
  options: SessionTitleReadOptions = {},
): Promise<Map<string, { title: string; updatedAt: number }>> {
  const ids = [...new Set(sessionIds.filter((id) => typeof id === 'string' && id !== ''))]
  const result = new Map<string, { title: string; updatedAt: number }>()
  if (ids.length === 0) return result
  const now = Date.now()

  const revisions = await Promise.all(ids.map((id) => revisionInfoOf(ctx, id)))
  const misses: string[] = []
  const missInfo = new Map<string, RevisionInfo | undefined>()
  for (let index = 0; index < ids.length; index += 1) {
    const id = ids[index] as string
    const info = revisions[index]
    if (info !== undefined) {
      const hit = cacheGet(id, info, false, now)
      if (hit !== undefined) {
        if (hit.stale) {
          metrics.staleHits += 1
          scheduleRefresh(ctx, id, hit.entry)
        } else {
          metrics.titleHits += 1
          metrics.freshHits += 1
        }
        result.set(id, { title: hit.entry.title, updatedAt: hit.entry.titleUpdatedAt })
        continue
      }
    }
    misses.push(id)
    missInfo.set(id, info)
  }
  if (misses.length === 0 || options.cacheOnly === true) return result
  const coldLimit = options.coldLimit === undefined
    ? misses.length
    : Math.min(misses.length, Math.max(0, Math.trunc(options.coldLimit)))
  if (coldLimit === 0) return result
  const cold = coldLimit >= misses.length ? misses : misses.slice(0, coldLimit)
  if (cold.length < misses.length) {
    metrics.titleSkipped += misses.length - cold.length
    options.onColdSkipped?.(misses.slice(cold.length))
  }

  metrics.titleBatches += 1
  metrics.titleReads += cold.length
  const titles = await readSessionTitles(ctx, cold)
  const after = await Promise.all(cold.map((id) => revisionInfoOf(ctx, id)))
  for (let index = 0; index < cold.length; index += 1) {
    const id = cold[index] as string
    const found = titles.get(id)
    if (found === undefined) continue
    result.set(id, found)
    const beforeRevision = missInfo.get(id)
    const afterRevision = after[index]
    if (isStable(beforeRevision, afterRevision)) {
      cacheSet({
        id,
        revision: beforeRevision.revision,
        sizeBytes: beforeRevision.sizeBytes,
        title: found.title,
        titleUpdatedAt: found.updatedAt,
        createdAt: 0,
        questionsLoaded: false,
      })
    } else if (beforeRevision !== undefined && afterRevision !== undefined) {
      metrics.unstableReads += 1
    }
  }
  return result
}
