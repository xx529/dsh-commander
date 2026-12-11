// R6：换任后旧会话提问的接管。
//
// 口径（用户 2026-12-08 决策 + docs/architecture/rotation-contract-patch.md §3.5）：
// - 换任前：一切照旧（本模块只在「会话已 retired 且 config 已指向更新一代」时介入）。
// - 换任后 + 旧会话提问 + 新一任尚无真实用户消息：把这条问题经现有面板投递通道
//   （deliverUserMessage → sessionController.prompt）转投给新会话，作为它的开场；
//   旧会话拿到一条「已转到新会话」的 context，让模型只回一句提醒。
// - 换任后 + 旧会话提问 + 新一任已有对话：不转投，只给旧会话注入「已换任」context。
//
// 实现落点：Cordis `agent/pre-step` waterfall。它在 claimed 消息真正写进会话日志、
// 调用模型之前被 await，因此可以安全地（1）补一条 context 到本 step，
// （2）在返回 decision 之前把用户原话投到另一个会话。旧会话工具可用性仍由
// tools 注册处的 `when` 按当前 config 判定，本模块不放开 commander_*。
import { randomUUID } from 'node:crypto'
import type { CordisContext, SessionEventLike } from '../dsh-types.ts'
import type { ConfigRecord, SessionLinkRecord } from '../schema.ts'
import { buildContextMessage, type ContextMessageLike } from '../session/deliver.ts'
import { buildInjectionPreviewTitle } from '../session/preview-title.ts'
import { readSessionEvents, readSessionTitles } from '../session/session-records.ts'
import { formatLocalDateTime } from '../query/time-input.ts'
import { rotationTitle } from './title.ts'

/** 已转投：旧会话只回一句「已转到新会话」。 */
export const ROTATION_REDIRECT_KIND = 'commander-rotation-redirect'
/** 未转投（新会话已有对话 / 新会话归档 / 转投失败）：旧会话只提醒换任。 */
export const ROTATION_NOTICE_KIND = 'commander-rotation-notice'

interface MessageContentBlockLike {
  type?: unknown
  text?: unknown
}

interface UserMessageLike {
  id?: unknown
  source?: { kind?: unknown } | unknown
  content?: unknown
}

export interface PreStepPayloadLike {
  agent?: { id?: unknown; session?: { id?: unknown; header?: { id?: unknown } } } | unknown
  messages?: readonly unknown[]
}

export interface PreStepDecisionLike {
  kind?: string
  messages?: readonly unknown[]
  [key: string]: unknown
}

export type PreStepNext = () => Promise<PreStepDecisionLike>

export interface RotationRedirectLogger {
  warn?: (...args: unknown[]) => void
}

export interface RotationRedirectDeps {
  ctx: CordisContext
  getConfig: () => ConfigRecord
  listSessionLinks: () => readonly SessionLinkRecord[]
  /** 与面板消息共用同一条投递通道；失败由调用方转成「未转投」提醒。 */
  deliverUserMessage: (text: string, requestId: string) => Promise<{ accepted: boolean }>
  /** 读会话事件（缺省走 readSessionEvents；测试可注入）。 */
  getSessionEvents?: (sessionId: string) => Promise<SessionEventLike[]>
  /** 读新会话标题（缺省用 rotationTitle 兜底）。 */
  readTitles?: (sessionIds: readonly string[]) => Promise<Map<string, { title: string }>>
  /** 新会话是否已归档（workspaceRegistry.archivedSessionIds；缺省 false）。 */
  isArchived?: (sessionId: string) => boolean
  /** 新会话是否已有排队中、尚未落盘的真实用户输入（缺省 false；覆盖首条事件未落盘的竞态）。 */
  hasPendingUserInput?: (sessionId: string) => boolean
  logger?: RotationRedirectLogger
}

export interface RedirectOutcome {
  kind: typeof ROTATION_REDIRECT_KIND | typeof ROTATION_NOTICE_KIND
  /** 一句话摘要：DSH 上下文卡的折叠行。 */
  summary: string
  /** 模型看到的完整提醒。 */
  text: string
  forwarded: boolean
}

interface FormerSession {
  link: SessionLinkRecord
  generation: number
  currentSessionId: string
  currentGeneration: number
  startedAt: number
}

/** 用户消息的 model-facing 文本（只取 text block）。 */
function messageText(message: UserMessageLike): string {
  const content = message.content
  if (!Array.isArray(content)) return ''
  return content
    .filter((block): block is MessageContentBlockLike => typeof block === 'object' && block !== null)
    .filter((block) => block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text as string)
    .join('')
    .trim()
}

/** 真实用户输入：`source.kind === 'user'`（注入/上下文卡不算）。 */
function isUserInput(message: unknown): message is UserMessageLike & { id?: unknown } {
  if (typeof message !== 'object' || message === null) return false
  const source = (message as UserMessageLike).source as { kind?: unknown } | undefined
  return typeof source === 'object' && source !== null && source.kind === 'user'
}

function userInputs(messages: readonly unknown[]): Array<{ id?: string; text: string }> {
  const rows: Array<{ id?: string; text: string }> = []
  for (const message of messages) {
    if (!isUserInput(message)) continue
    const text = messageText(message)
    if (text === '') continue
    const id = typeof message.id === 'string' && message.id !== '' ? message.id : undefined
    rows.push({ ...(id !== undefined ? { id } : {}), text })
  }
  return rows
}

/** 新会话是否已有「真实用户消息」（交接简报 source.kind=commander-handoff 不算）。 */
export function hasUserConversation(events: readonly SessionEventLike[]): boolean {
  for (const event of events) {
    if (event.type !== 'user/message') continue
    const data = (event.data ?? {}) as Record<string, unknown>
    const source = data.source as { kind?: unknown } | undefined
    if (typeof source === 'object' && source !== null && typeof source.kind === 'string' && source.kind !== 'user') continue
    const message = (data.message ?? data) as UserMessageLike
    if (messageText(message) !== '') return true
  }
  return false
}

function sessionIdOfAgent(agent: unknown): string | undefined {
  if (typeof agent !== 'object' || agent === null) return undefined
  const record = agent as { id?: unknown; session?: { id?: unknown; header?: { id?: unknown } } }
  for (const candidate of [record.id, record.session?.id, record.session?.header?.id]) {
    if (typeof candidate === 'string' && candidate !== '') return candidate
  }
  return undefined
}

function truncate(value: string, max: number): string {
  const chars = Array.from(value)
  return chars.length <= max ? value : `${chars.slice(0, Math.max(0, max - 1)).join('')}…`
}

function requestIdFor(row: { id?: string; text: string }): string {
  const raw = row.id ?? randomUUID()
  const safe = raw.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48)
  return `req_rot_${safe === '' ? Date.now().toString(36) : safe}`
}

function currentGenerationOf(config: ConfigRecord): number {
  return config.commander.rotation?.generation ?? 1
}

/** 当前（新一任）会话的展示行：第 N 任 · 时间（ID，标题）。 */
function currentSessionLine(former: FormerSession, title: string, startedAt: number): string {
  const label = title !== '' ? title : rotationTitle(former.currentGeneration, startedAt)
  return `第 ${former.currentGeneration} 任 · ${formatLocalDateTime(startedAt)}（ID：${former.currentSessionId}，标题：${label}）`
}

function buildRedirectOutcome(former: FormerSession, title: string, startedAt: number): RedirectOutcome {
  const line = currentSessionLine(former, title, startedAt)
  return {
    kind: ROTATION_REDIRECT_KIND,
    summary: `已换任 · 这条消息已转到新会话（第 ${former.currentGeneration} 任）`,
    forwarded: true,
    text: [
      '[commander-rotation] 已换任：这条消息已转到新会话',
      `你正在第 ${former.generation} 任指挥官会话（旧会话，已退役）里提问。这条消息已作为当前会话的开场转投过去：`,
      `- 当前会话：${line}`,
      `请只回复一句：「已转到新会话（第 ${former.currentGeneration} 任，ID：${former.currentSessionId}），请在新会话继续。」不要回答用户问题本身，也不要调用 commander_* 工具。`,
    ].join('\n'),
  }
}

function buildNoticeOutcome(former: FormerSession, title: string, startedAt: number, reason?: 'archived' | 'failed', detail = ''): RedirectOutcome {
  const line = currentSessionLine(former, title, startedAt)
  const reasonText = reason === 'archived'
    ? '当前会话已被归档，无法接收这条消息。'
    : reason === 'failed'
      ? `系统尝试把这条消息转投到当前会话，但失败了${detail !== '' ? `（${truncate(detail, 120)}）` : ''}。`
      : '当前会话已经有对话，这条消息没有转投。'
  const advice = reason === 'archived'
    ? '请提醒用户：先在侧栏恢复该会话，或重新绑定/新建一个指挥官会话，再继续。'
    : reason === 'failed'
      ? '请提醒用户：换任已生效，但当前会话暂时无法接收消息；请打开/恢复新会话后重试。'
      : '请提醒用户：换任已生效，请打开上面的新会话继续。'
  return {
    kind: ROTATION_NOTICE_KIND,
    summary: reason === 'archived' ? '已换任 · 新会话已归档' : reason === 'failed' ? '已换任 · 转投失败' : '已换任 · 请到新会话继续',
    forwarded: false,
    text: [
      '[commander-rotation] 已换任：请到新会话继续',
      `你正在第 ${former.generation} 任指挥官会话（旧会话，已退役）里提问；当前已是第 ${former.currentGeneration} 任指挥官会话：`,
      `- 当前会话：${line}`,
      reasonText,
      `${advice}不要在本会话执行任务，也不要调用 commander_* 工具。`,
    ].join('\n'),
  }
}

/**
 * 建立换任接管器。`handlePreStep` 可单独测试；`attach` 把监听挂到 Host 的
 * `agent/pre-step`（未打 scope 标签的 Host context 能收到所有 agent 的 step）。
 */
export function createRotationRedirector(deps: RotationRedirectDeps) {
  const readEvents = deps.getSessionEvents ?? ((sessionId: string) => readSessionEvents(deps.ctx, sessionId))
  const readTitles = deps.readTitles ?? ((sessionIds: readonly string[]) => readSessionTitles(deps.ctx, [...sessionIds]))
  /** 串行化「检查新会话是否为空 → 转投」，避免两个旧会话同时把各自消息当成开场。 */
  let queue: Promise<unknown> = Promise.resolve()
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = queue.then(fn, fn)
    queue = run.catch(() => undefined)
    return run
  }
  /** 进程内已确认「新会话已有开场」的代际；重启后回退到读会话日志。 */
  let openingClaim: { sessionId: string; generation: number } | undefined

  const formerOf = (sessionId: string): FormerSession | undefined => {
    const config = deps.getConfig()
    const currentSessionId = config.commander.sessionId
    if (currentSessionId === '' || currentSessionId === sessionId) return undefined
    const currentGeneration = currentGenerationOf(config)
    const link = deps.listSessionLinks().find((item) => item.role === 'commander' && item.sessionId === sessionId)
    if (link === undefined || link.status !== 'retired') return undefined
    const generation = link.generation ?? 1
    // 只处理「被更新一代取代」的旧任；绑回旧任 / 同代异常状态一律照旧。
    if (generation >= currentGeneration) return undefined
    const startedAt = config.commander.rotation?.generationStartedAt ?? link.createdAt
    return { link, generation, currentSessionId, currentGeneration, startedAt }
  }

  const alreadyStarted = async (sessionId: string): Promise<boolean> => {
    try {
      if (deps.hasPendingUserInput?.(sessionId) === true) return true
    } catch {
      /* 输入队列不可读时继续看会话日志 */
    }
    try {
      return hasUserConversation(await readEvents(sessionId))
    } catch (error: unknown) {
      deps.logger?.warn?.(`[commander] rotation redirect: 读取新会话事件失败：${String((error as Error)?.message ?? error)}`)
      // 读不到就按「无法确认空会话」处理：宁可不转投，也不把消息丢进一个可能已有对话的会话。
      return true
    }
  }

  const decide = async (former: FormerSession, rows: ReadonlyArray<{ id?: string; text: string }>): Promise<RedirectOutcome> => {
    const title = (await readTitles([former.currentSessionId]).catch(() => new Map())).get(former.currentSessionId)?.title ?? ''
    if (deps.isArchived?.(former.currentSessionId) === true) {
      return buildNoticeOutcome(former, title, former.startedAt, 'archived')
    }
    if (openingClaim !== undefined && openingClaim.sessionId === former.currentSessionId && openingClaim.generation === former.currentGeneration) {
      return buildNoticeOutcome(former, title, former.startedAt)
    }
    if (await alreadyStarted(former.currentSessionId)) {
      openingClaim = { sessionId: former.currentSessionId, generation: former.currentGeneration }
      return buildNoticeOutcome(former, title, former.startedAt)
    }
    // 多条用户消息合并成一次开场，顺序保持用户输入顺序。
    const text = rows.map((row) => row.text).join('\n\n')
    const first = rows[0] ?? { text }
    try {
      const result = await deps.deliverUserMessage(text, requestIdFor(first))
      if (result.accepted !== true) return buildNoticeOutcome(former, title, former.startedAt, 'failed', 'prompt was not accepted')
      openingClaim = { sessionId: former.currentSessionId, generation: former.currentGeneration }
      return buildRedirectOutcome(former, title, former.startedAt)
    } catch (error: unknown) {
      const message = String((error as Error)?.message ?? error)
      deps.logger?.warn?.(`[commander] rotation redirect: 转投新会话失败：${message}`)
      return buildNoticeOutcome(former, title, former.startedAt, 'failed', message)
    }
  }

  /** `agent/pre-step` waterfall：先让内层（含归档门控）给出 decision，再按需补 context。 */
  const handlePreStep = async (payload: PreStepPayloadLike, next: PreStepNext): Promise<PreStepDecisionLike> => {
    const decision = await next()
    if (decision.kind !== undefined && decision.kind !== 'enter') return decision
    try {
      const sessionId = sessionIdOfAgent(payload.agent)
      if (sessionId === undefined) return decision
      const former = formerOf(sessionId)
      if (former === undefined) return decision
      const messages = Array.isArray(decision.messages) ? decision.messages : Array.isArray(payload.messages) ? payload.messages : []
      const rows = userInputs(messages)
      if (rows.length === 0) return decision
      const outcome = await serial(() => decide(former, rows))
      const context: ContextMessageLike = buildContextMessage(
        outcome.text,
        {
          kind: outcome.kind,
          summary: outcome.summary,
          previewTitle: buildInjectionPreviewTitle(
            outcome.kind === ROTATION_REDIRECT_KIND ? 'rotation-redirect' : 'rotation-notice',
            { title: `第${former.currentGeneration}任` },
          ),
          generation: former.generation,
          metadata: { newSessionId: former.currentSessionId, newGeneration: former.currentGeneration },
        },
      )
      return { ...decision, messages: [...messages, context] }
    } catch (error: unknown) {
      // 接管失败绝不阻断旧会话本轮（用户至少还能看到模型自己的回复）。
      deps.logger?.warn?.(`[commander] rotation redirect failed: ${String((error as Error)?.message ?? error)}`)
      return decision
    }
  }

  const attach = (): (() => void) => {
    const listener = (payload: unknown, next: unknown): unknown =>
      handlePreStep(payload as PreStepPayloadLike, next as PreStepNext)
    const dispose = deps.ctx.on('agent/pre-step', listener)
    return () => {
      try {
        dispose?.()
      } catch {
        /* disposer 幂等 */
      }
    }
  }

  return { attach, handlePreStep }
}

export type RotationRedirector = ReturnType<typeof createRotationRedirector>
