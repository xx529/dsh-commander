// 任务主会话当前使用的模型 / 思考强度 / 供应商（任务卡元信息 chip 数据源）。
//
// 口径（DSH 0.3.0-rc.5 实测）：
// - 数据源：`sessionProjections` 的 `modelSelection` 投影视图（@deepseek-ai/dsh-agent 的
//   modelSelectionProjectionDefinition，stateVersion 3）→ `{ lastUsed, next }`，每个是
//   `{ provider, model, reasoningEffort? } | null`。
//   `next = pending ?? lastUsed`（DSH 模型选择器 UI 的「当前选择」同源同口径）。
//   `reasoningEffort` 缺省 = adapter 默认值（DSH 语义：omission follows adapter defaults）。
// - provider 是 DSH 的 provider route id（如 `tokfans`）；展示名可从 `ctx.llm.listProviders()`
//   的 `{ id, name }` 映射（同步、内存元数据，不做网络/模型目录请求）；拿不到就只给 id。
// - 思考强度「展示文案」与 DSH 输入框模型选择器同口径（dsh-client-ui-model-selection
//   ModelSelect.tsx:155-163）：`effectiveEffort = selection.reasoningEffort ?? reasoning.defaultEffort`；
//   名称 = `reasoning.efforts.find(id)?.name ?? effectiveEffort`；`effectiveEffort` 为空时用
//   `effort.providerDefault`（词典 zh/en 都是 'Default'，不随语言变化）。
//   `reasoning` 来自 `ctx.llm.resolveModelInfo(provider, model)`（与选择器 catalog 同一份
//   adapter 元数据）；取不到时 Client 按同一命名规则兜底（仅常见 id 的英文名，未知原样）。
// - live Session 用 getProjections；冷会话用 listSessions 的 header 走 getProjectionsFromCache。
// - 旧宿主 / 投影未注册 / 无值 / 无主会话 → undefined（Client 不显示 chip，不造假）。
import type { CordisContext, SessionProjectionsService, SessionsQueryService } from '../dsh-types.ts'

/** 主会话当前模型（Host 加法投影；旧 Host 缺省）。 */
export interface TaskSessionModel {
  /** DSH provider route id（modelSelection.provider）。 */
  provider: string
  /** 供应商展示名（ctx.llm.listProviders() 的 name；拿不到时缺省）。 */
  providerName?: string
  /** provider 自有 model id（modelSelection.model）。 */
  model: string
  /** 思考强度 id（如 high / low / max）；缺省 = adapter 默认。 */
  reasoningEffort?: string
  /**
   * 思考强度展示名（与 DSH 模型选择器同口径：catalog `efforts[].name`；
   * 选择未带强度时取 `defaultEffort` 的 name；无 defaultEffort → 'Default'；未知 id → id）。
   * Host 解析不到模型元数据时缺省 → Client 按同一命名规则兜底。
   */
  reasoningEffortLabel?: string
}

export interface SessionModelTracker {
  /** 刷新给定会话的模型选择并写缓存；返回缓存里最新的 sessionId → 值。 */
  refresh(sessionIds: readonly string[]): Promise<Map<string, TaskSessionModel>>
  /** 同步读取上次 refresh / 事件刷新后的结果。 */
  get(sessionId: string): TaskSessionModel | undefined
  /** 订阅 session/event：model/selection 与 request/header 后刷新并通知变化。 */
  subscribe(): () => void
  dispose(): void
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

/**
 * `sessionProjections` 的 `modelSelection` 视图 → TaskSessionModel。
 * 取 `next`（= pending ?? lastUsed）；`next` 缺省时回退 `lastUsed`（视图契约下的等价兜底）。
 * 缺 provider/model 或非字符串 → undefined。
 */
export function sessionModelFromProjectionRead(read: unknown): TaskSessionModel | undefined {
  if (!isRecord(read)) return undefined
  const values = isRecord(read.values) ? read.values : undefined
  if (values === undefined) return undefined
  const view = values.modelSelection
  if (!isRecord(view)) return undefined
  const selection = isRecord(view.next) ? view.next : isRecord(view.lastUsed) ? view.lastUsed : undefined
  if (selection === undefined) return undefined
  const provider = nonEmptyString(selection.provider)
  const model = nonEmptyString(selection.model)
  if (provider === undefined || model === undefined) return undefined
  const reasoningEffort = nonEmptyString(selection.reasoningEffort)
  return { provider, model, ...(reasoningEffort === undefined ? {} : { reasoningEffort }) }
}

interface LlmServiceLike {
  listProviders?: () => unknown
  resolveModelInfo?: (provider: string, model: string) => Promise<unknown>
}

type LlmService = LlmServiceLike

/** ctx.llm 同步取用；缺失/异常 → undefined。 */
function readLlm(ctx: CordisContext): LlmService | undefined {
  try { return ctx.get('llm') as LlmService | undefined } catch { return undefined }
}

/** ctx.llm.listProviders() 的 {id,name} → Map；缺失/异常/非法项跳过（不猜名称）。 */
function readProviderNames(ctx: CordisContext): Map<string, string> {
  const names = new Map<string, string>()
  const service = readLlm(ctx)
  if (service?.listProviders === undefined) return names
  try {
    const list = service.listProviders()
    if (!Array.isArray(list)) return names
    for (const item of list) {
      if (!isRecord(item)) continue
      const id = nonEmptyString(item.id)
      const name = nonEmptyString(item.name)
      if (id !== undefined && name !== undefined) names.set(id, name)
    }
  } catch {
    // 服务异常：只丢展示名，id 仍可用于浮窗
  }
  return names
}

/** DSH `LlmModelReasoningInfo` 的最小读取面（与选择器 catalog 的 reasoning 同形）。 */
export interface LlmReasoningInfo {
  /** effort id → provider-authored 展示名（如 high → 'High'）。 */
  efforts: ReadonlyMap<string, string>
  defaultEffort?: string
}

/** `ctx.llm.resolveModelInfo()` 返回的模型元数据 → reasoning（缺失/非法 → undefined）。 */
export function reasoningFromModelInfo(info: unknown): LlmReasoningInfo | undefined {
  if (!isRecord(info)) return undefined
  const reasoning = isRecord(info.reasoning) ? info.reasoning : undefined
  if (reasoning === undefined) return undefined
  const efforts = new Map<string, string>()
  if (Array.isArray(reasoning.efforts)) {
    for (const item of reasoning.efforts) {
      if (!isRecord(item)) continue
      const id = nonEmptyString(item.id)
      const name = nonEmptyString(item.name)
      if (id !== undefined && name !== undefined) efforts.set(id, name)
    }
  }
  const defaultEffort = nonEmptyString(reasoning.defaultEffort)
  return { efforts, ...(defaultEffort === undefined ? {} : { defaultEffort }) }
}

/**
 * 与 DSH ModelSelect.tsx:155-163 同口径的强度展示名：
 * - 显式 `reasoningEffort` → efforts.find(id)?.name ?? id；
 * - 缺省 → `defaultEffort` 的 name（选择器 effectiveEffort 回退），无 defaultEffort → 'Default'
 *   （选择器的 `effort.providerDefault`，zh/en 字典同为 'Default'）；
 * - 模型无 reasoning 元数据（info undefined）→ undefined（Client 按命名规则兜底）。
 */
export function effortLabelFromReasoning(
  selection: { reasoningEffort?: string | undefined },
  info: LlmReasoningInfo | undefined,
): string | undefined {
  if (info === undefined) return undefined
  const explicit = nonEmptyString(selection.reasoningEffort)
  if (explicit !== undefined) return info.efforts.get(explicit) ?? explicit
  const fallback = nonEmptyString(info.defaultEffort)
  if (fallback !== undefined) return info.efforts.get(fallback) ?? fallback
  return 'Default'
}

const sameModel = (left: TaskSessionModel | undefined, right: TaskSessionModel | undefined): boolean =>
  left === right
  || (left !== undefined && right !== undefined
    && left.provider === right.provider
    && left.providerName === right.providerName
    && left.model === right.model
    && left.reasoningEffort === right.reasoningEffort
    && left.reasoningEffortLabel === right.reasoningEffortLabel)

/** 会改变 modelSelection 投影视图的事件类型（选择落库 / 请求头确认）。 */
const MODEL_EVENT_TYPES = new Set(['model/selection', 'request/header'])

/** 模型元数据缓存：只在内存里，避免每次快照都对每个会话重复 resolveModelInfo。 */
const REASONING_CACHE_TTL_MS = 30_000
const REASONING_RESOLVE_TIMEOUT_MS = 1_000

export function createSessionModelTracker(deps: {
  ctx: CordisContext
  /** 事件驱动刷新后值有变化时回调（参数：sessionId）。 */
  onModelChange?: (sessionId: string) => void
}): SessionModelTracker {
  const cache = new Map<string, TaskSessionModel>()
  const headers = new Map<string, unknown>()
  const reasoningCache = new Map<string, { at: number; info: LlmReasoningInfo | undefined }>()
  const reasoningInflight = new Map<string, Promise<LlmReasoningInfo | undefined>>()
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

  /** 读一个 provider/model 的 reasoning 元数据（缓存 + in-flight 去重 + 1s 超时兜底；与前端 catalog 同源）。 */
  const resolveReasoning = (llm: LlmService | undefined, provider: string, model: string): Promise<LlmReasoningInfo | undefined> => {
    if (llm?.resolveModelInfo === undefined) return Promise.resolve(undefined)
    const key = `${provider}\u0000${model}`
    const hit = reasoningCache.get(key)
    if (hit !== undefined && Date.now() - hit.at < REASONING_CACHE_TTL_MS) return Promise.resolve(hit.info)
    const pending = reasoningInflight.get(key)
    if (pending !== undefined) return pending
    const request = (async (): Promise<LlmReasoningInfo | undefined> => {
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        const timeout = new Promise<undefined>((resolve) => {
          timer = setTimeout(() => { resolve(undefined) }, REASONING_RESOLVE_TIMEOUT_MS)
        })
        const info = await Promise.race([
          Promise.resolve().then(() => llm.resolveModelInfo!(provider, model)),
          timeout,
        ])
        const parsed = reasoningFromModelInfo(info)
        reasoningCache.set(key, { at: Date.now(), info: parsed })
        return parsed
      } catch {
        reasoningCache.set(key, { at: Date.now(), info: undefined })
        return undefined
      } finally {
        if (timer !== undefined) clearTimeout(timer)
        reasoningInflight.delete(key)
      }
    })()
    reasoningInflight.set(key, request)
    return request
  }

  const readOne = async (
    sessionId: string,
    coldHeadersLoaded: boolean,
    providerNames: Map<string, string>,
  ): Promise<{ live: boolean; model?: TaskSessionModel }> => {
    const sessions = service<SessionsQueryService>('sessions')
    const projections = service<SessionProjectionsService>('sessionProjections')
    if (projections === undefined) return { live: false }
    const withName = (model: TaskSessionModel | undefined): TaskSessionModel | undefined => {
      if (model === undefined) return undefined
      const providerName = providerNames.get(model.provider)
      return providerName === undefined ? model : { ...model, providerName }
    }
    if (sessions?.get !== undefined) {
      try {
        const live = await sessions.get(sessionId)
        if (live !== undefined && live !== null) {
          const read = projections.getProjections !== undefined
            ? projections.getProjections(live, ['modelSelection'])
            : projections.snapshot?.(live, ['modelSelection'])
          const model = withName(sessionModelFromProjectionRead(read))
          return { live: true, ...(model === undefined ? {} : { model }) }
        }
      } catch {
        // live 读取失败：回退冷缓存
      }
    }
    if (!coldHeadersLoaded) return { live: false }
    const header = headers.get(sessionId)
    if (header === undefined || projections.getProjectionsFromCache === undefined) return { live: false }
    try {
      const read = projections.getProjectionsFromCache(header, ['modelSelection'])
      const model = withName(sessionModelFromProjectionRead(read))
      return { live: false, ...(model === undefined ? {} : { model }) }
    } catch {
      return { live: false }
    }
  }

  const refresh = async (sessionIds: readonly string[]): Promise<Map<string, TaskSessionModel>> => {
    const ids = [...new Set(sessionIds.filter((id) => id !== ''))]
    const result = new Map<string, TaskSessionModel>()
    if (ids.length === 0) return result
    const providerNames = readProviderNames(deps.ctx)
    // 第一遍：live 会话。记下非 live 的，只有它们才需要 listSessions。
    const liveIds = new Set<string>()
    const models = new Map<string, TaskSessionModel | undefined>()
    for (const id of ids) {
      const read = await readOne(id, false, providerNames)
      if (read.live) {
        liveIds.add(id)
        models.set(id, read.model)
      }
    }
    const coldIds = ids.filter((id) => !liveIds.has(id))
    if (coldIds.length > 0) {
      await loadHeaders()
      for (const id of coldIds) {
        const read = await readOne(id, true, providerNames)
        models.set(id, read.model)
      }
    }
    // 思考强度展示名：按 DSH 选择器口径，从 llm.resolveModelInfo 的 reasoning 元数据取。
    // 一次 refresh 内相同 provider/model 只解析一次；失败/超时 → 不带 label（Client 兜底，不猜）。
    const llm = readLlm(deps.ctx)
    const routes = new Map<string, { provider: string; model: string }>()
    for (const model of models.values()) {
      if (model === undefined) continue
      const key = `${model.provider}\u0000${model.model}`
      if (!routes.has(key)) routes.set(key, { provider: model.provider, model: model.model })
    }
    const infos = new Map<string, LlmReasoningInfo | undefined>()
    if (routes.size > 0 && llm?.resolveModelInfo !== undefined) {
      await Promise.allSettled([...routes].map(async ([key, route]) => {
        infos.set(key, await resolveReasoning(llm, route.provider, route.model))
      }))
    }
    for (const id of ids) {
      const raw = models.get(id)
      const model = raw === undefined
        ? undefined
        : ((): TaskSessionModel => {
            const label = effortLabelFromReasoning(raw, infos.get(`${raw.provider}\u0000${raw.model}`))
            return label === undefined ? raw : { ...raw, reasoningEffortLabel: label }
          })()
      if (model === undefined) cache.delete(id)
      else {
        cache.set(id, model)
        result.set(id, model)
      }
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
    if (!sameModel(previous, next)) deps.onModelChange?.(sessionId)
  }

  let unsubscribe: (() => void) | undefined
  const handler = (...args: unknown[]): void => {
    const [sessionArg, eventArg] = args as [{ id?: unknown } | undefined, { type?: unknown } | undefined]
    const type = eventArg?.type
    if (typeof type !== 'string' || !MODEL_EVENT_TYPES.has(type)) return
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
