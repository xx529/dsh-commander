// 指挥官投递：
// - 用户消息（面板输入）→ sessionController.prompt(mode:'queue')，懒 resume 由 prompt 自身完成；
// - 上下文注入（工作会话回复 / 看板改动）→ live Agent 的 followup + 自定义 source（DSH 上下文卡 + <system-reminder> 提示词框架），
//   冷会话回退 prompt（保证仍能触发一轮）。
// - 例外：派发确认上下文（dispatch-confirm，opt-in `steerWhileRunning`）在指挥官 Agent 仍 running 时
//   用 `agent.steer()` 进 next-step inbox（当前回合下一个安全 step claim）；idle/状态未知/无 steer 仍 followup。
// 失败标 broken，不自动新建（implementation-plan §5.3/§5.5 + m0-contract-patch §1.3）。
import { randomUUID } from 'node:crypto'
import { PROMPT_TEXT_MAX } from '../config.ts'
import type { AgentLike, AgentsService, CordisContext, SessionControllerService } from '../dsh-types.ts'
import type { BindingService } from './binding.ts'

export type DeliverErrorCode = 'binding_required' | 'binding_broken' | 'prompt_failed' | 'invalid_request'

export class DeliverError extends Error {
  readonly code: DeliverErrorCode
  constructor(code: DeliverErrorCode, message: string) {
    super(message)
    this.name = 'DeliverError'
    this.code = code
  }
}

export interface DeliverResult {
  accepted: boolean
  queued: boolean
  busy: boolean
  sessionId: string
}

/** 注入上下文卡片的来源声明（写进 durable `user/message`.source）。 */
export interface ContextDeliveryOptions {
  /** 来源 kind：DSH 聊天按它显示「上下文」行的生产者标签。 */
  kind: string
  /** 发送方会话（工作会话）；给了就按 relay 卡片渲染「来自会话 X 的消息」。 */
  senderSessionId?: string
  /** 折叠态一行摘要（无 sender 时的 notice 卡片用）。 */
  summary?: string
  /**
   * 会话 turn-trigger 卡片折叠行的预览标题（投递时固化，之后不随任务改名）。
   * 由 `preview-title.ts` 生成；Client 只负责把 DOM 标题替换成它。
   */
  previewTitle?: string
  /** R1：交接简报来源的旧任序号（只在 `kind='commander-handoff'` 时使用）。 */
  generation?: number
  /**
   * 附加到 durable source 的结构化字段（协议、taskId、decisionId 等）。
   * 只允许标量；kind/form/senderSessionId/summary/generation 由构造器持有，不被覆盖。
   */
  metadata?: Readonly<Record<string, string | number | boolean>>
  /**
   * 仅 `[dispatch-confirm]` 确认上下文使用（dispatch-confirm-next-step-contract-patch）：
   * 指挥官 Agent 仍处于 `running` 且宿主提供 `steer()` 时，改用 `agent.steer()` 把同一条上下文消息
   * 投进 next-step inbox，由当前回合的下一个安全 step claim；`idle`、状态未知、旧宿主无 steer 时
   * 仍走 `agent.followup()`（开启新回合）。未设置时行为与改动前完全一致。
   */
  steerWhileRunning?: boolean
}

const RESERVED_SOURCE_KEYS = new Set(['kind', 'form', 'senderSessionId', 'summary', 'previewTitle', 'generation', 'requestId'])

/** 构造上下文 source：保留字段优先，metadata 只补业务字段。 */
function contextSource(options: ContextDeliveryOptions, requestId: string): Record<string, unknown> {
  const source: Record<string, unknown> = { kind: options.kind }
  if (options.senderSessionId !== undefined && options.senderSessionId !== '') {
    source['form'] = 'relay'
    source['senderSessionId'] = options.senderSessionId
  } else {
    source['form'] = 'notice'
    if (options.summary !== undefined && options.summary !== '') source['summary'] = options.summary
  }
  if (options.generation !== undefined) source['generation'] = options.generation
  if (options.previewTitle !== undefined && options.previewTitle.trim() !== '') {
    source['previewTitle'] = options.previewTitle
  }
  for (const [key, value] of Object.entries(options.metadata ?? {})) {
    if (RESERVED_SOURCE_KEYS.has(key)) continue
    source[key] = value
  }
  // 投递幂等键落盘到 source：日志/导出可按它关联一次注入请求（DSH 的 rpcId 只属于 user 来源）。
  if (requestId !== '') source['requestId'] = requestId
  return source
}

export interface ContextMessageLike {
  id: string
  role: 'user'
  content: Array<{ type: 'text'; text: string }>
  source: Record<string, unknown>
}

/**
 * 构造一条 DSH 上下文注入消息：user 角色 + **非 user** 的 source（聊天渲染成上下文卡而不是用户气泡），
 * 内容用 `<system-reminder>` 包住，模型侧看到的是上下文提醒而不是用户指令。
 * @param text - 注入正文（例如 `[session-reply] …\n---\ntaskId=…`）。
 * @param options - 来源 kind / 发送方会话 / 折叠摘要。
 * @returns 可直接交给 `agent.followup()` 的消息。
 */
export function buildContextMessage(text: string, options: ContextDeliveryOptions, requestId = ''): ContextMessageLike {
  const inner = String(text ?? '').trim().replace(/<\/system-reminder\s*>/gi, tag => `<\\${tag.slice(1)}`)
  return {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text: `<system-reminder>\n${inner}\n</system-reminder>` }],
    source: contextSource(options, requestId),
  }
}

/**
 * 只有“会话不可恢复”类错误才 markBroken（implementation-plan §5.3：writer-held / 会话不存在）。
 * 参数错误、provider 凭据缺失、模型不可用等 prompt_failed 保留 bound（可重试/改配置，不应把绑定打死）。
 */
export function isSessionBrokenError(message: string): boolean {
  return /writer-held|writer held|session[^a-z]{0,20}not[^a-z]{0,20}(found|exist)|no such session|session[^a-z]{0,20}missing|resume[^a-z]{0,20}failed|session\/deleted|disposed/i.test(
    String(message ?? ''),
  )
}

export interface DeliverDeps {
  ctx: CordisContext
  binding: BindingService
  isBusy: () => boolean
  logger?: { warn?: (message: string) => void }
  /**
   * 读取「截断最大字符数」（ConfigRecord.injection.maxChars，缺省 8192）。
   * 只用于放宽**上下文注入**的投递准入上限：max(PROMPT_TEXT_MAX, 该值)；
   * 指挥官聊天手动消息（deliverUserMessage）始终卡 PROMPT_TEXT_MAX=8192，不随该配置变。
   */
  getInjectionMaxChars?: () => number
}

export function createDeliverer(deps: DeliverDeps) {
  const controller = (): SessionControllerService | undefined => deps.ctx.get('sessionController') as SessionControllerService | undefined
  const agents = (): AgentsService | undefined => {
    try {
      return deps.ctx.get('agents') as AgentsService | undefined
    } catch {
      return undefined
    }
  }

  /**
   * 上下文注入的 requestId 去重窗口：DSH 的 prompt 路径会按 requestId 幂等，
   * 而 agent.followup 不会。重试/重复点击携带同一 requestId 时只投一次。
   */
  const CONTEXT_DEDUPE_MAX = 512
  const CONTEXT_DEDUPE_TTL_MS = 10 * 60_000
  const deliveredContext = new Map<string, number>()
  const pruneDelivered = (at: number): void => {
    for (const [key, value] of deliveredContext) {
      if (at - value <= CONTEXT_DEDUPE_TTL_MS) break
      deliveredContext.delete(key)
    }
    while (deliveredContext.size > CONTEXT_DEDUPE_MAX) {
      const first = deliveredContext.keys().next()
      if (first.done === true) break
      deliveredContext.delete(first.value)
    }
  }
  const alreadyDelivered = (requestId: string): boolean => {
    const at = Date.now()
    pruneDelivered(at)
    return deliveredContext.has(requestId)
  }
  const markDelivered = (requestId: string): void => {
    deliveredContext.set(requestId, Date.now())
    pruneDelivered(Date.now())
  }

  /**
   * 取会话 Agent：先看 live registry；未 live 时用 sessionController.resolveAgent 恢复
   * （不唤醒回合）。恢复出错按 prompt_failed 返回；只有宿主没有可恢复结果时才走旧 prompt 兜底。
   */
  const resolveContextAgent = async (sessionId: string): Promise<AgentLike | undefined> => {
    const live = agents()?.get?.(sessionId)
    if (live?.followup !== undefined) return live
    const controllerRef = controller()
    if (controllerRef?.resolveAgent === undefined) return undefined
    const found = await controllerRef.resolveAgent(sessionId)
    if (found === undefined || found === null) return undefined
    const failure = (found as { error?: unknown }).error
    if (failure !== undefined && failure !== null) {
      const record = failure as { message?: unknown; code?: unknown }
      const message = typeof record.message === 'string' ? record.message : typeof record.code === 'string' ? record.code : 'context agent is unavailable'
      throw new DeliverError('prompt_failed', message.slice(0, 200))
    }
    return (found as { agent?: AgentLike }).agent
  }

  /** 绑定/长度校验（两条投递路径共用；limit 由调用方决定）。 */
  const admit = (text: string, limit = PROMPT_TEXT_MAX): { trimmed: string; sessionId: string } => {
    const trimmed = String(text ?? '').trim()
    if (trimmed.length === 0) throw new DeliverError('invalid_request', 'text must not be empty')
    if (Array.from(trimmed).length > limit) throw new DeliverError('invalid_request', `text exceeds ${limit} characters`)
    const view = deps.binding.view()
    if (view.status === 'unbound' || view.binding.sessionId === '') throw new DeliverError('binding_required', 'commander is not bound')
    if (view.status === 'broken') throw new DeliverError('binding_broken', view.brokenReason ?? 'commander session is missing')
    if (deps.binding.getStatus() === 'broken') throw new DeliverError('binding_broken', 'commander session is missing')
    return { trimmed, sessionId: view.binding.sessionId }
  }

  /**
   * 上下文注入的投递准入上限：底限 PROMPT_TEXT_MAX（8192），配置调大时同步放宽到该值。
   * 这样 [session-reply] 按新上限截断后的整条文本不会被投递校验拒绝；调小配置不会收紧其它注入。
   */
  const contextTextLimit = (): number => Math.max(PROMPT_TEXT_MAX, deps.getInjectionMaxChars?.() ?? PROMPT_TEXT_MAX)

  /**
   * 投递一条用户消息。校验顺序（m0-contract-patch §1.3 固定）：
   * 绑定存在 → 未 broken → prompt(accepted===true) → 成功返回；失败 markBroken。
   */
  async function deliverUserMessage(text: string, requestId: string): Promise<DeliverResult> {
    const { trimmed, sessionId } = admit(text)
    // 保留 receiver：真实 sessionController.prompt 内部使用 this.ctx，解构后调用会丢 this
    // （tester M0-2 e2e：`Cannot read properties of undefined (reading 'ctx')`）。
    const controllerRef = controller()
    if (controllerRef?.prompt === undefined) throw new DeliverError('prompt_failed', 'sessionController.prompt is unavailable')
    const busyBefore = deps.isBusy()
    try {
      // 真实签名：sessionController.prompt(request, signal)；signal 是必填第二参
      // （dsh-api-session-controller 第一行 signal.throwIfAborted()，M0 不做取消，只提供未中止 signal）。
      const result = await controllerRef.prompt(
        {
          requestId,
          sessionId,
          mode: 'queue',
          content: [{ type: 'text', text: trimmed }],
        },
        new AbortController().signal,
      )
      if (result?.accepted !== true) {
        const reason = result?.error?.message ?? result?.error?.code ?? 'prompt was not accepted'
        if (isSessionBrokenError(reason)) deps.binding.markBroken(`prompt_failed: ${reason}`)
        throw new DeliverError('prompt_failed', reason)
      }
    } catch (error) {
      if (error instanceof DeliverError) throw error
      const message = String((error as Error)?.message ?? error)
      if (isSessionBrokenError(message)) deps.binding.markBroken(`prompt_failed: ${message}`)
      throw new DeliverError('prompt_failed', message.slice(0, 200))
    }
    return { accepted: true, queued: busyBefore, busy: deps.isBusy(), sessionId }
  }

  /**
   * 投递一条上下文注入：`agent.followup(上下文消息)` 写入自定义 source（DSH 上下文卡，不产生用户气泡）；
   * 仅当调用方设了 `options.steerWhileRunning` 且 Agent 正在 running 时改走 `agent.steer()`（next-step inbox，
   * 当前回合下一个安全 step claim，不打断工具、不清空 inbox）；idle/未知状态/无 steer 仍 followup。
   * live registry 没有 Agent 时用 `sessionController.resolveAgent` 恢复后同样 followup；
   * 只有宿主没有可恢复 Agent（旧版本/测试桩）才回退 prompt，并在日志里标明 source 会退化为 user。
   */
  async function deliverContextMessage(text: string, requestId: string, options: ContextDeliveryOptions): Promise<DeliverResult> {
    const { trimmed, sessionId } = admit(text, contextTextLimit())
    if (requestId !== '' && alreadyDelivered(requestId)) {
      return { accepted: true, queued: false, busy: deps.isBusy(), sessionId }
    }
    const busyBefore = deps.isBusy()
    const agent = await resolveContextAgent(sessionId)
    const canFollowup = agent?.followup !== undefined
    const canSteer = options.steerWhileRunning === true && agent?.status === 'running' && typeof agent.steer === 'function'
    if (agent !== undefined && (canFollowup || canSteer)) {
      const message = buildContextMessage(trimmed, options, requestId)
      let steerFailure: string | undefined
      if (canSteer) {
        try {
          agent.steer?.(message)
          if (requestId !== '') markDelivered(requestId)
          return { accepted: true, queued: busyBefore, busy: deps.isBusy(), sessionId }
        } catch (error) {
          steerFailure = String((error as Error)?.message ?? error).slice(0, 200)
          if (inboxHasMessage(agent, message.id)) {
            // 消息已写进 next-step inbox 之后才报错（例如唤醒失败）：它仍会被 claim，不能再 followup 一次。
            deps.logger?.warn?.(`[commander] context injection via agent.steer queued but reported an error: ${steerFailure}`)
            if (requestId !== '') markDelivered(requestId)
            return { accepted: true, queued: busyBefore, busy: deps.isBusy(), sessionId }
          }
          deps.logger?.warn?.(`[commander] context injection via agent.steer failed; falling back to agent.followup: ${steerFailure}`)
        }
      }
      if (!canFollowup) {
        // 只有 steer 可用且已失败：不静默，交给调用方重试。
        throw new DeliverError('prompt_failed', steerFailure ?? 'agent.followup is unavailable')
      }
      try {
        agent.followup?.(message)
        if (requestId !== '') markDelivered(requestId)
        return { accepted: true, queued: busyBefore, busy: deps.isBusy(), sessionId }
      } catch (error) {
        deps.logger?.warn?.(`[commander] context injection via agent.followup failed: ${String((error as Error)?.message ?? error)}`)
        throw new DeliverError('prompt_failed', String((error as Error)?.message ?? error).slice(0, 200))
      }
    }
    // 兼容旧宿主/测试：既没有 live Agent，也没有可用的 resolveAgent 结果时退回 prompt 保证仍能触发一轮。
    // 当前 DSH 的 resolveAgent 对不可恢复会话返回 error（上面已抛 prompt_failed），不会走到这里。
    deps.logger?.warn?.('[commander] context injection has no resumable agent; falling back to prompt (source.kind will be user)')
    return deliverUserMessage(text, requestId)
  }

  return { deliverUserMessage, deliverContextMessage }
}

export type Deliverer = ReturnType<typeof createDeliverer>

/** 该消息 id 是否已在 Agent 的 pending inbox（next-step / next-turn）中。 */
function inboxHasMessage(agent: AgentLike, messageId: string): boolean {
  const inbox = agent.inbox
  if (inbox === undefined) return false
  const queueHas = (queue: readonly unknown[] | undefined): boolean =>
    Array.isArray(queue) && queue.some((item) => typeof item === 'object' && item !== null && (item as { id?: unknown }).id === messageId)
  return queueHas(inbox.nextStep) || queueHas(inbox.nextTurn)
}
