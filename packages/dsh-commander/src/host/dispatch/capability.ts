// capabilityPanel auto（软依赖）。
// 契约：implementation-plan §6、m1-contract-patch §4；v0.2.9 起：
//   - new session 一律走 rank/apply（不再看 workspace policy）；
//   - rank 成功但 0 项过阈值 = 合法空集，apply({plan:[]}) 关闭可应用能力，不回退全开；
//   - timeout/network/5xx/apply 写入失败退避重试，总尝试 3 次（含首次）；
//   - 3 次仍失败才回退工作区默认能力（不增不减），写 degraded + reason + errorCode。
import {
  CAPABILITY_NEEDS_ITEM_MAX,
  CAPABILITY_NEEDS_MAX,
  CAPABILITY_RETRY_DELAYS_MS,
  CAPABILITY_RETRY_MAX_ATTEMPTS,
} from '../config.ts'
import { resolvePanel } from '../api/panel.ts'
import type { CordisContext } from '../dsh-types.ts'
import type { CapabilityEnabledItem, CapabilityPlan, TaskRecord } from '../schema.ts'

export type CapabilityFallbackReason =
  | 'panel_unavailable'
  | 'panel_shape_mismatch'
  | 'panel_threw'
  | 'rank_failed'
  | 'apply_failed'
  /** 兼容旧记录：v0.2.9 起 0 项不再走 fallback，而是 applied + no_capability_selected。 */
  | 'empty_plan'
  | 'threshold_defaulted'

export interface RankItemLike {
  id?: unknown
  name?: unknown
  kind?: unknown
  /** DSH capability-settings `JevRankItem`：来源 scope（project/global/external）。 */
  source?: unknown
  origin?: unknown
  channel?: unknown
  hostInjected?: unknown
  toolCount?: unknown
  score?: unknown
  applicable?: unknown
  enabledInSession?: unknown
}

export interface CapabilityRunInput {
  ctx: CordisContext
  sessionId: string
  draft: string
  cwd?: string
  /** 兼容旧调用；v0.2.9 起 plan.policy 恒为 auto。 */
  policy: 'inherit' | 'auto'
  now?: () => number
  /** 测试注入：覆盖 panel 解析。 */
  panelOverride?: unknown
  /** 测试注入：避免真实退避等待。 */
  sleep?: (ms: number) => Promise<void>
  /** 测试/宿主注入：默认用 ctx.logger。 */
  logger?: { warn?: (...args: unknown[]) => void; info?: (...args: unknown[]) => void }
  /** 测试注入：覆盖总尝试次数/退避。 */
  maxAttempts?: number
  retryDelaysMs?: readonly number[]
}

export interface CapabilityRunResult {
  plan: CapabilityPlan
  /** 提交给 apply 的 plan（name 列表，便于测试/审计）。 */
  submitted: string[]
}

interface PanelLike {
  jev: {
    rank: (...args: unknown[]) => unknown
    apply: (...args: unknown[]) => unknown
    getConfig?: () => unknown
  }
}

interface AttemptFailure {
  code: string
  summary: string
}

const asNumber = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)
const asString = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined)
const clampText = (value: unknown, max = 300): string => String((value as Error)?.message ?? value ?? '').slice(0, max)

const CAPABILITY_KINDS: ReadonlySet<string> = new Set(['skill', 'mcp', 'tool'])
const CAPABILITY_SOURCES: ReadonlySet<string> = new Set(['project', 'global', 'external'])

/**
 * 选中项 → enabledItems 快照（字段逐项按 DSH rank 真实取值容错读取，绝不按名字猜）：
 * - id/name 必填非空字符串；
 * - kind 必填且只接受 skill/mcp/tool；缺失/非法时整条不写入快照（enabled 名称仍保留）；
 * - source 仅接受 project/global/external；origin/channel 非空字符串；hostInjected 布尔；
 *   toolCount 非负有限数；可选字段非法/缺失时只省略该字段。
 */
function enabledItemOf(item: RankItemLike): CapabilityEnabledItem | undefined {
  const id = asString(item.id)
  const name = asString(item.name)
  if (id === undefined || name === undefined) return undefined
  if (typeof item.kind !== 'string' || !CAPABILITY_KINDS.has(item.kind)) return undefined
  const out: CapabilityEnabledItem = { id, name, kind: item.kind as CapabilityEnabledItem['kind'] }
  if (typeof item.source === 'string' && CAPABILITY_SOURCES.has(item.source)) {
    out.source = item.source as NonNullable<CapabilityEnabledItem['source']>
  }
  const origin = asString(item.origin)
  if (origin !== undefined) out.origin = origin
  const channel = asString(item.channel)
  if (channel !== undefined) out.channel = channel
  if (typeof item.hostInjected === 'boolean') out.hostInjected = item.hostInjected
  if (typeof item.toolCount === 'number' && Number.isFinite(item.toolCount) && item.toolCount >= 0) out.toolCount = item.toolCount
  return out
}

/** 归一化 capabilityNeeds：非数组 → undefined；空数组 → []（显式清空）；最多 10 条/120 字。 */
export function normalizeCapabilityNeeds(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const text = item.trim().slice(0, CAPABILITY_NEEDS_ITEM_MAX)
    if (text === '') continue
    out.push(text)
    if (out.length >= CAPABILITY_NEEDS_MAX) break
  }
  return out
}

/** 只有 timeout/network/异常/未知错误重试；429/529 由面板自己重试，commander 不叠加。 */
function isRetryableRankCode(code: string): boolean {
  return !['auth', 'bad-request', 'no-config', 'empty-capabilities', 'context-too-long', 'rate-limit', 'overloaded', 'bad-response'].includes(code)
}

/** apply 的写入失败/异常可重试；plan 本身非法不重试。 */
function isRetryableApplyCode(code: string): boolean {
  return !['auth', 'bad-request', 'no-config', 'empty-capabilities', 'context-too-long', 'rate-limit', 'overloaded'].includes(code)
}

function failureOf(value: unknown, fallbackCode: string): AttemptFailure {
  const record = (value ?? {}) as { code?: unknown; errors?: unknown; error?: unknown; message?: unknown }
  const code = asString(record.code) ?? (asString((record.error as { code?: unknown } | undefined)?.code) ?? fallbackCode)
  const errors = Array.isArray(record.errors)
    ? record.errors.map((item) => String(item)).filter((item) => item !== '').join('; ')
    : asString((record.error as { message?: unknown } | undefined)?.message) ?? asString(record.message) ?? ''
  return { code, summary: clampText(errors === '' ? `capability ${fallbackCode} (${code})` : errors, 300) }
}

function logWarn(logger: CapabilityRunInput['logger'], message: string): void {
  try {
    logger?.warn?.(message)
  } catch {
    /* 日志失败不影响派发 */
  }
}

function logInfo(logger: CapabilityRunInput['logger'], message: string): void {
  try {
    logger?.info?.(message)
  } catch {
    /* 日志失败不影响派发 */
  }
}

/** 解析面板 → rank → apply → CapabilityPlan（重试/降级，不阻塞派发）。 */
export async function runAutoCapability(input: CapabilityRunInput): Promise<CapabilityRunResult> {
  const startedAt = Date.now()
  const at = (input.now ?? (() => Date.now()))()
  const logger = input.logger ?? input.ctx.logger
  const sleep = input.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const maxAttempts = Math.max(1, Math.trunc(input.maxAttempts ?? CAPABILITY_RETRY_MAX_ATTEMPTS))
  const retryDelays = input.retryDelaysMs ?? CAPABILITY_RETRY_DELAYS_MS
  const duration = (): number => Math.max(0, Date.now() - startedAt)
  const retryDelay = (attempt: number): number => retryDelays[Math.min(attempt - 1, retryDelays.length - 1)] ?? 0

  const resolution = input.panelOverride !== undefined
    ? (() => {
        const raw = input.panelOverride
        const panel = typeof raw === 'function' ? (raw as () => unknown)() : raw
        if (panel === undefined || panel === null) return { present: false as const, reason: 'panel_unavailable' as const }
        const jev = (panel as { jev?: { rank?: unknown; apply?: unknown } }).jev
        if (jev === undefined || typeof jev.rank !== 'function' || typeof jev.apply !== 'function') return { present: false as const, reason: 'panel_shape_mismatch' as const }
        return { present: true as const, panel: panel as PanelLike }
      })()
    : (() => {
        const base = resolvePanel(input.ctx)
        return base.present ? { present: true as const, panel: base.panel as PanelLike } : { present: false as const, reason: base.reason }
      })()
  if (!resolution.present) {
    logWarn(logger, `[commander] capability degraded: panel ${resolution.reason}; falling back to workspace defaults (no add/remove)`)
    return {
      plan: {
        policy: 'auto',
        executor: 'capability-panel',
        status: 'fallback',
        enabled: [],
        disabled: [],
        reason: resolution.reason,
        degraded: true,
        failedStage: 'rank',
        attempts: 0,
        errorCode: resolution.reason,
        errorSummary: `capabilityPanel ${resolution.reason}`,
        durationMs: duration(),
        at,
      },
      submitted: [],
    }
  }
  const { panel } = resolution

  let threshold = 0.5
  let thresholdDefaulted = false
  try {
    const config = await Promise.resolve(panel.jev.getConfig?.())
    const candidate = (config as { threshold?: unknown; decisionThreshold?: unknown } | undefined)
    const resolved = asNumber(candidate?.threshold) ?? asNumber(candidate?.decisionThreshold)
    if (resolved !== undefined) threshold = resolved
    else thresholdDefaulted = true
  } catch {
    thresholdDefaulted = true
  }

  let items: RankItemLike[] = []
  let rankAttempts = 0
  let rankFailure: AttemptFailure | undefined
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    rankAttempts = attempt
    const attemptStarted = Date.now()
    try {
      const rankResult = await Promise.resolve(panel.jev.rank({ sessionId: input.sessionId, draft: input.draft, ...(input.cwd !== undefined ? { cwd: input.cwd } : {}) }))
      const record = (rankResult ?? {}) as { ok?: unknown; items?: unknown }
      if (record.ok === false) {
        rankFailure = failureOf(record, 'rank_failed')
      } else if (!Array.isArray(record.items)) {
        rankFailure = { code: 'bad-response', summary: 'capability rank returned no items array' }
      } else {
        items = record.items as RankItemLike[]
        rankFailure = undefined
        break
      }
    } catch (error) {
      rankFailure = { code: 'exception', summary: clampText(error, 300) }
    }
    const elapsedMs = Math.max(0, Date.now() - attemptStarted)
    const code = rankFailure?.code ?? 'unknown'
    if (rankFailure !== undefined && attempt < maxAttempts && isRetryableRankCode(code)) {
      const delay = retryDelay(attempt)
      logWarn(logger, `[commander] capability rank attempt ${attempt}/${maxAttempts} failed code=${code} elapsedMs=${elapsedMs}: ${rankFailure.summary}; retry in ${delay}ms`)
      await sleep(delay)
      continue
    }
    break
  }
  if (rankFailure !== undefined) {
    logWarn(logger, `[commander] capability degraded: stage=rank code=${rankFailure.code} attempts=${rankAttempts} elapsedMs=${duration()}: ${rankFailure.summary}; falling back to workspace defaults (no add/remove)`)
    return {
      plan: {
        policy: 'auto',
        executor: 'capability-panel',
        status: 'fallback',
        enabled: [],
        disabled: [],
        reason: 'rank_failed',
        degraded: true,
        failedStage: 'rank',
        attempts: rankAttempts,
        errorCode: rankFailure.code,
        errorSummary: rankFailure.summary,
        durationMs: duration(),
        at,
      },
      submitted: [],
    }
  }

  const unclosableCount = items.filter((item) => item.applicable === false).length
  const selected = items.filter((item) => {
    const score = asNumber(item.score) ?? 0
    if (item.applicable === false) return false
    return score >= threshold && typeof item.id === 'string' && item.id !== '' && typeof item.name === 'string' && item.name !== ''
  })
  const submitted = [...new Set(selected.map((item) => String(item.name)))]
  // 0 项也提交空 plan：面板语义是「目标集合为空 = 关闭全部可应用能力」，不是不写。
  const apiPlan = selected.map((item) => ({ id: String(item.id), name: String(item.name), enabled: true as const }))
  // 选中项的 kind/source 快照；rank 里 kind 缺失/非法的项不写入（不按名字猜），enabled 名称仍保留。
  const enabledItems = selected
    .map((item) => enabledItemOf(item))
    .filter((item): item is CapabilityEnabledItem => item !== undefined)

  let applyAttempts = 0
  let applyFailure: AttemptFailure | undefined
  let appliedRecord: { ok?: unknown; pending?: unknown; elapsedMs?: unknown; failed?: unknown; enabled?: unknown; disabled?: unknown; errors?: unknown; skipped?: unknown } | undefined
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    applyAttempts = attempt
    const attemptStarted = Date.now()
    try {
      const applied = await Promise.resolve(panel.jev.apply({ sessionId: input.sessionId, plan: apiPlan, ...(input.cwd !== undefined ? { cwd: input.cwd } : {}) }))
      const record = (applied ?? {}) as typeof appliedRecord
      if (record?.ok === false) {
        applyFailure = failureOf(record, 'apply_failed')
      } else if (Array.isArray(record?.failed) && record.failed.length > 0) {
        applyFailure = { code: 'write-failed', summary: `capability apply failed for ${record.failed.length} item(s)` }
      } else {
        appliedRecord = record
        applyFailure = undefined
        break
      }
    } catch (error) {
      applyFailure = { code: 'exception', summary: clampText(error, 300) }
    }
    const elapsedMs = Math.max(0, Date.now() - attemptStarted)
    const code = applyFailure?.code ?? 'unknown'
    if (applyFailure !== undefined && attempt < maxAttempts && isRetryableApplyCode(code)) {
      const delay = retryDelay(attempt)
      logWarn(logger, `[commander] capability apply attempt ${attempt}/${maxAttempts} failed code=${code} elapsedMs=${elapsedMs}: ${applyFailure.summary}; retry in ${delay}ms`)
      await sleep(delay)
      continue
    }
    break
  }
  if (applyFailure !== undefined || appliedRecord === undefined) {
    const failure = applyFailure ?? { code: 'unknown', summary: 'capability apply returned no result' }
    logWarn(logger, `[commander] capability degraded: stage=apply code=${failure.code} attempts=${applyAttempts} elapsedMs=${duration()}: ${failure.summary}; falling back to workspace defaults (no add/remove)`)
    return {
      plan: {
        policy: 'auto',
        executor: 'capability-panel',
        status: 'fallback',
        enabled: [],
        disabled: [],
        ...(unclosableCount > 0 ? { unclosableCount } : {}),
        reason: 'apply_failed',
        degraded: true,
        failedStage: 'apply',
        attempts: applyAttempts,
        errorCode: failure.code,
        errorSummary: failure.summary,
        durationMs: duration(),
        at,
      },
      submitted: [],
    }
  }

  const pending = appliedRecord.pending === true
  const disabledCount = asNumber(appliedRecord.disabled)
  const durationMs = asNumber(appliedRecord.elapsedMs) ?? duration()
  logInfo(logger, `[commander] capability applied: selected=${submitted.length} disabled=${disabledCount ?? '?'} unclosable=${unclosableCount} pending=${pending} elapsedMs=${durationMs}`)
  return {
    plan: {
      policy: 'auto',
      executor: 'capability-panel',
      status: 'applied',
      enabled: submitted,
      enabledItems,
      disabled: [],
      ...(disabledCount !== undefined ? { disabledCount } : {}),
      ...(unclosableCount > 0 ? { unclosableCount } : {}),
      durationMs,
      ...(selected.length === 0
        ? { reason: 'no_capability_selected' }
        : pending
          ? { reason: 'pending_replay_on_agent_created' }
          : thresholdDefaulted
            ? { reason: 'threshold_defaulted' }
            : {}),
      at,
    },
    submitted,
  }
}

/** 派生任务摘要里的 capability（m1-contract-patch §3.2）：none/inherit/applied/fallback/pending。 */
export function capabilitySummary(task: Pick<TaskRecord, 'capabilities'>): {
  status: string
  enabledCount: number
  disabledCount: number
  enabled: string[]
  enabledItems?: CapabilityEnabledItem[]
  durationMs?: number
  degraded?: boolean
  reason?: string
  failedStage?: 'rank' | 'apply'
  attempts?: number
  errorCode?: string
  errorSummary?: string
  unclosableCount?: number
} {
  const plan = task.capabilities
  if (plan === undefined) return { status: 'none', enabledCount: 0, disabledCount: 0, enabled: [] }
  const status = plan.reason === 'pending_replay_on_agent_created' ? 'pending' : plan.status === 'inherited' ? 'inherit' : plan.status
  const degraded = plan.degraded === true || plan.status === 'fallback'
  return {
    status,
    enabledCount: plan.enabled.length,
    disabledCount: plan.disabledCount ?? plan.disabled.length,
    enabled: [...plan.enabled],
    ...(plan.enabledItems !== undefined ? { enabledItems: plan.enabledItems.map((item) => ({ ...item })) } : {}),
    ...(plan.durationMs !== undefined ? { durationMs: plan.durationMs } : {}),
    ...(degraded ? { degraded: true } : {}),
    ...(plan.reason !== undefined ? { reason: plan.reason } : {}),
    ...(plan.failedStage !== undefined ? { failedStage: plan.failedStage } : {}),
    ...(plan.attempts !== undefined ? { attempts: plan.attempts } : {}),
    ...(plan.errorCode !== undefined ? { errorCode: plan.errorCode } : {}),
    ...(plan.errorSummary !== undefined ? { errorSummary: plan.errorSummary } : {}),
    ...(plan.unclosableCount !== undefined ? { unclosableCount: plan.unclosableCount } : {}),
  }
}
