// 会话内容读取层（v0.2.14）：一次 readSession 同时产出 title + user questions；
// 用 sessionPersistence.stat 的 revision 做有界 LRU；确认路径复用 decision snapshot。
// 约束：不读文件、不解析 jsonl；只调用 ctx.sessionQuery / ctx.sessionPersistence 的宿主 API。
import {
  JEV_SESSION_QUESTION_MAX_CHARS,
  SESSION_CONTENT_BUDGET_MS,
  SESSION_CONTENT_CACHE_MAX_BYTES,
  SESSION_CONTENT_CACHE_MAX_ENTRIES,
  SESSION_CONTENT_CONCURRENCY,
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
}

export interface SessionContentMetrics {
  titleBatches: number
  titleReads: number
  contentReads: number
  titleHits: number
  contentHits: number
  unstableReads: number
  evictions: number
  cacheEntries: number
  cacheBytes: number
}

interface CacheEntry {
  id: string
  revision: string
  title: string
  titleUpdatedAt: number
  createdAt: number
  questions?: string[]
  questionsLoaded: boolean
  bytes: number
}

const cache = new Map<string, CacheEntry>()
let cacheBytes = 0
const metrics: SessionContentMetrics = {
  titleBatches: 0,
  titleReads: 0,
  contentReads: 0,
  titleHits: 0,
  contentHits: 0,
  unstableReads: 0,
  evictions: 0,
  cacheEntries: 0,
  cacheBytes: 0,
}

const keyOf = (id: string, revision: string): string => `${id}\u0000${revision}`

function entryBytes(entry: Omit<CacheEntry, 'bytes'>): number {
  const questions = entry.questions?.join('\n') ?? ''
  return (entry.id.length + entry.revision.length + entry.title.length + questions.length) * 2 + 64
}

function evict(): void {
  while (cache.size > SESSION_CONTENT_CACHE_MAX_ENTRIES || cacheBytes > SESSION_CONTENT_CACHE_MAX_BYTES) {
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

function cacheGet(id: string, revision: string, needQuestions: boolean): CacheEntry | undefined {
  const key = keyOf(id, revision)
  const entry = cache.get(key)
  if (entry === undefined) return undefined
  if (needQuestions && !entry.questionsLoaded) return undefined
  // LRU touch
  cache.delete(key)
  cache.set(key, entry)
  return entry
}

function cacheSet(entry: Omit<CacheEntry, 'bytes'>): void {
  const key = keyOf(entry.id, entry.revision)
  const previous = cache.get(key)
  if (previous !== undefined) cacheBytes -= previous.bytes
  const next: CacheEntry = { ...entry, bytes: entryBytes(entry) }
  cache.set(key, next)
  cacheBytes += next.bytes
  evict()
}

export function resetSessionContentMetrics(): void {
  for (const key of Object.keys(metrics) as Array<keyof SessionContentMetrics>) {
    if (key === 'cacheEntries' || key === 'cacheBytes') continue
    metrics[key] = 0
  }
  cache.clear()
  cacheBytes = 0
  metrics.cacheEntries = 0
  metrics.cacheBytes = 0
}

export function sessionContentMetrics(): SessionContentMetrics {
  return { ...metrics, cacheEntries: cache.size, cacheBytes }
}

/** 缓存 revision：宿主 sessionPersistence.stat 是轻量 metadata 读；缺失/失败时返回 undefined。 */
async function revisionOf(ctx: CordisContext, sessionId: string): Promise<string | undefined> {
  try {
    // live 会话内容会继续追加，stat revision 不能代表内存当前值；跳过缓存，避免返回旧提问/标题。
    const sessions = ctx.get('sessions') as { get?: (id: string) => unknown } | undefined
    const live = await Promise.resolve(sessions?.get?.(sessionId)).catch(() => undefined)
    if (live !== undefined && live !== null) return undefined
    const persistence = ctx.get('sessionPersistence') as SessionPersistenceService | undefined
    const snapshot = await persistence?.stat?.(sessionId)
    const revision = snapshot?.revision
    return revision === undefined || revision === null ? undefined : String(revision)
  } catch {
    return undefined
  }
}

/**
 * 一次 readSession 同时产出 title + questions（合并读取）。
 * 读前/读后各 stat 一次：revision 未变才写缓存；变了记 unstable，不缓存。
 * 宿主没有 readSession 或读取失败时返回 undefined，由调用方兜底。
 */
export async function readSessionContent(
  ctx: CordisContext,
  sessionId: string,
): Promise<SessionContentSnapshot | undefined> {
  const query = ctx.get('sessionQuery') as {
    readSession?: (id: string) => Promise<{ session?: { createdAt?: number }; events?: SessionEventLike[] }> | { session?: { createdAt?: number }; events?: SessionEventLike[] }
  } | undefined
  if (query?.readSession === undefined) return undefined

  const before = await revisionOf(ctx, sessionId)
  if (before !== undefined) {
    const hit = cacheGet(sessionId, before, true)
    if (hit !== undefined) {
      metrics.contentHits += 1
      return {
        id: sessionId,
        title: hit.title,
        titleUpdatedAt: hit.titleUpdatedAt,
        createdAt: hit.createdAt,
        questions: [...(hit.questions ?? [])],
        questionsLoaded: true,
        cached: true,
      }
    }
  }

  let snapshot: { session?: { createdAt?: number }; events?: SessionEventLike[] } | undefined
  try {
    snapshot = await query.readSession(sessionId)
  } catch {
    return undefined
  }
  metrics.contentReads += 1
  const events = Array.isArray(snapshot?.events) ? snapshot.events : []
  const title = titleOfEvents(events)
  const createdAt = typeof snapshot?.session?.createdAt === 'number' ? snapshot.session.createdAt : 0
  const questions = extractUserQuestions(events)
  const after = await revisionOf(ctx, sessionId)
  if (before !== undefined && after === before) {
    cacheSet({
      id: sessionId,
      revision: before,
      title: title.title,
      titleUpdatedAt: title.updatedAt,
      createdAt,
      questions,
      questionsLoaded: true,
    })
  } else if (before !== undefined && after !== undefined) {
    metrics.unstableReads += 1
  }
  return {
    id: sessionId,
    title: title.title,
    titleUpdatedAt: title.updatedAt,
    createdAt,
    questions,
    questionsLoaded: true,
    cached: false,
  }
}

/**
 * 有界并发 + 预算的批量合并读取：超时后不再启动新会话；已启动的读继续完成。
 * 返回成功读到的 map；失败/跳过的 id 不在 map 中。
 */
export async function readSessionContents(
  ctx: CordisContext,
  sessionIds: readonly string[],
  options: { budgetMs?: number; concurrency?: number } = {},
): Promise<Map<string, SessionContentSnapshot>> {
  const ids = [...new Set(sessionIds.filter((id) => typeof id === 'string' && id !== ''))]
  const result = new Map<string, SessionContentSnapshot>()
  if (ids.length === 0) return result
  const startedAt = Date.now()
  const budgetMs = Math.max(0, options.budgetMs ?? SESSION_CONTENT_BUDGET_MS)
  const concurrency = Math.max(1, Math.trunc(options.concurrency ?? SESSION_CONTENT_CONCURRENCY))
  let cursor = 0
  const worker = async (): Promise<void> => {
    for (;;) {
      if (Date.now() - startedAt >= budgetMs) return
      const index = cursor
      if (index >= ids.length) return
      cursor += 1
      const id = ids[index] as string
      const snapshot = await readSessionContent(ctx, id)
      if (snapshot !== undefined) result.set(id, snapshot)
    }
  }
  await Promise.allSettled(Array.from({ length: Math.min(concurrency, ids.length) }, () => worker()))
  return result
}

/**
 * 标题批量读取 + revision 缓存：命中不读；未命中一次 readTitleSnapshots（宿主批量），
 * 读后 stat 校验，稳定才写缓存。返回 id → {title, updatedAt}。
 */
export async function readSessionTitlesCached(
  ctx: CordisContext,
  sessionIds: readonly string[],
): Promise<Map<string, { title: string; updatedAt: number }>> {
  const ids = [...new Set(sessionIds.filter((id) => typeof id === 'string' && id !== ''))]
  const result = new Map<string, { title: string; updatedAt: number }>()
  if (ids.length === 0) return result

  const revisions = await Promise.all(ids.map((id) => revisionOf(ctx, id)))
  const misses: string[] = []
  for (let index = 0; index < ids.length; index += 1) {
    const id = ids[index] as string
    const revision = revisions[index]
    if (revision !== undefined) {
      const hit = cacheGet(id, revision, false)
      if (hit !== undefined) {
        metrics.titleHits += 1
        result.set(id, { title: hit.title, updatedAt: hit.titleUpdatedAt })
        continue
      }
    }
    misses.push(id)
  }
  if (misses.length === 0) return result

  metrics.titleBatches += 1
  metrics.titleReads += misses.length
  const titles = await readSessionTitles(ctx, misses)
  const after = await Promise.all(misses.map((id) => revisionOf(ctx, id)))
  const revisionById = new Map(ids.map((id, index) => [id, revisions[index] as string | undefined]))
  for (let index = 0; index < misses.length; index += 1) {
    const id = misses[index] as string
    const found = titles.get(id)
    if (found === undefined) continue
    result.set(id, found)
    const beforeRevision = revisionById.get(id)
    const afterRevision = after[index]
    if (beforeRevision !== undefined && afterRevision === beforeRevision) {
      cacheSet({
        id,
        revision: beforeRevision,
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
