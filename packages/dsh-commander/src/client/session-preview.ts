/**
 * 任务卡「预览会话」控制器。
 *
 * 预览本身复用 DSH 官方会话渲染（`conversation.content` Factory → Chat），
 * 这里负责：
 *  1. 用 Session Controller 的 `retain` 持有一条只读会话引用（独立 source），
 *     close 时立即释放；
 *  2. 记录当前预览目标（当前轮 `primarySessionId`）；
 *  3. 观察 `reference.ready`：首屏打开很慢/失败时给出 slow / 超时 / 失败状态，
 *     让弹层先展示最近消息并提供重试——不能永远只剩一个 loading；
 *  4. 提供「打开会话」二次动作与「重试」（先释放、再 retain）。
 *
 * 不写入任何任务/会话数据，也不改看板 DOM。
 */
import type {
  ClientContext, Disposer, SessionReferenceLike, SessionsServiceLike,
} from './types'

/** 预览引用来源；不得与 mainView 混用（否则会被当成主会话选中）。 */
export const SESSION_PREVIEW_SOURCE = 'commanderPreview'
/** 未完成首屏历史打开多久后标记 slow（毫秒）。 */
export const SESSION_PREVIEW_SLOW_MS = 800
/** 未完成首屏历史打开多久后标记 timeout（毫秒）；仍可后台继续，界面给重试/打开。 */
export const SESSION_PREVIEW_TIMEOUT_MS = 15_000

/** 一次预览请求：任务卡只传当前轮主会话与展示标题。 */
export interface SessionPreviewTarget {
  sessionId: string
  /** 会话标题（弹层描述用），可为空。 */
  title?: string
  /** 任务标题（弹层描述用），可为空。 */
  subtitle?: string
}

/** 首屏历史打开阶段；`failed` 表示 ready 被拒绝（reference 仍保留供 fallback 取数）。 */
export type SessionPreviewPhase = 'loading' | 'ready' | 'failed'

interface PreviewOpenBase {
  readonly open: true
  readonly sessionId: string
  readonly title: string
  readonly subtitle: string
  readonly attempt: number
  readonly phase: SessionPreviewPhase
  /** 超过 SLOW 阈值仍在 loading。 */
  readonly slow: boolean
  /** 超过 TIMEOUT 阈值仍在 loading；默认后台继续等，界面必须给出重试/打开。 */
  readonly timedOut: boolean
  /** ready 被拒绝时的用户文案（reference 存在）。 */
  readonly failure: string | undefined
}

/** 关闭态，或「有引用」/「有错误」二选一的打开态。 */
export type SessionPreviewState =
  | { readonly open: false }
  | (PreviewOpenBase & { readonly reference: SessionReferenceLike; readonly error?: undefined })
  | (PreviewOpenBase & { readonly reference?: undefined; readonly error: string })

/** 弹层与只读输入链共享的控制器面。 */
export interface SessionPreviewController {
  getSnapshot(): SessionPreviewState
  subscribe(listener: () => void): Disposer
  /**
   * 打开预览。
   * @returns true 表示弹层已打开（成功或已展示错误）；false 表示会话服务缺席，
   * 调用方应退回原来的直接跳转。
   */
  open(target: SessionPreviewTarget): boolean
  /** 关闭弹层并释放引用；幂等。 */
  close(): void
  /** 关闭后真正打开会话（原「打开会话」动作）。 */
  jump(): void
  /** 释放当前引用后重新打开同一预览目标；正常加载时也可手动刷新。 */
  reload(): boolean
  /** `conversation.composer` 链选举：只替换预览目标的输入区。 */
  selectComposer(sessionId: string | undefined): { sessionId: string } | null
  /** 插件卸载兜底：释放引用并清定时器。 */
  dispose(): void
}

/** 构造依赖：服务解析与文案都延迟到实际打开时。 */
export interface CreateSessionPreviewOptions {
  /** 惰性解析 Session Controller；fake ctx/预览不可用时返回 undefined。 */
  resolveSessions?: () => SessionsServiceLike | undefined
  /** uiWorkspace 的打开动作（由 lazy-services 创建，点击时才解析）。 */
  openSession?: (sessionId: string) => void
  /** retain 失败时的用户文案。 */
  failureMessage: () => string
  /** ready 被拒绝时的用户文案（默认同 failureMessage）。 */
  loadFailureMessage?: () => string
  /** 测试可注入的阈值；缺省 SESSION_PREVIEW_SLOW_MS / SESSION_PREVIEW_TIMEOUT_MS。 */
  slowAfterMs?: number
  timeoutAfterMs?: number
}

const CLOSED: SessionPreviewState = { open: false }

/**
 * 创建预览控制器。
 * @param ctx - Client 根上下文（仅用于兜底解析 `sessions`）。
 * @param options - 服务解析、跳转动作、失败文案与阈值。
 * @returns 带稳定快照/订阅的控制器。
 */
export function createSessionPreview(
  ctx: ClientContext,
  options: CreateSessionPreviewOptions,
): SessionPreviewController {
  const listeners = new Set<() => void>()
  let state: SessionPreviewState = CLOSED
  let references = new Set<SessionReferenceLike>()
  let generation = 0
  let slowTimer: ReturnType<typeof setTimeout> | undefined
  let timeoutTimer: ReturnType<typeof setTimeout> | undefined
  let target: SessionPreviewTarget | undefined
  let attempts = 0

  const clearTimers = (): void => {
    if (slowTimer !== undefined) clearTimeout(slowTimer)
    if (timeoutTimer !== undefined) clearTimeout(timeoutTimer)
    slowTimer = undefined
    timeoutTimer = undefined
  }

  const resolveSessions = (): SessionsServiceLike | undefined => {
    if (options.resolveSessions !== undefined) return options.resolveSessions()
    try {
      return ctx.get?.<SessionsServiceLike>('sessions', false)
    } catch {
      return undefined
    }
  }

  const publish = (next: SessionPreviewState): void => {
    state = next
    for (const listener of [...listeners]) listener()
  }

  const release = (reference: SessionReferenceLike | undefined): void => {
    if (reference === undefined) return
    references.delete(reference)
    try {
      reference.release()
    } catch {
      // 释放失败不阻断关闭；Controller 自己会在 generation 结束时清理。
    }
  }

  const releaseAll = (): void => {
    const current = [...references]
    references = new Set()
    for (const reference of current) release(reference)
  }

  const close = (): void => {
    generation++
    clearTimers()
    target = undefined
    if (!state.open) {
      releaseAll()
      return
    }
    releaseAll()
    publish(CLOSED)
  }

  const markReady = (reference: SessionReferenceLike, token: number): void => {
    if (token !== generation || !state.open || state.reference !== reference) return
    clearTimers()
    if (state.phase === 'ready') return
    publish({ ...state, phase: 'ready', slow: false, timedOut: false, failure: undefined })
  }

  const markFailed = (reference: SessionReferenceLike, token: number, message: string): void => {
    if (token !== generation || !state.open || state.reference !== reference) return
    clearTimers()
    publish({ ...state, phase: 'failed', slow: false, failure: message })
  }

  const controller: SessionPreviewController = {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    open(next) {
      const sessionId = next.sessionId.trim()
      if (sessionId === '') return false
      if (state.open && state.sessionId === sessionId && state.reference !== undefined) return true
      close()
      const sessions = resolveSessions()
      if (sessions === undefined) return false
      const title = next.title?.trim() ?? ''
      const subtitle = next.subtitle?.trim() ?? ''
      target = { sessionId, title, subtitle }
      const token = ++generation
      const attempt = ++attempts
      try {
        const reference = sessions.retain(sessionId, { source: SESSION_PREVIEW_SOURCE })
        references.add(reference)
        const ready = reference.ready
        publish({
          open: true, sessionId, title, subtitle, attempt, reference,
          phase: ready === undefined ? 'ready' : 'loading', slow: false, timedOut: false, failure: undefined,
        })
        if (ready !== undefined) {
          slowTimer = setTimeout(() => {
            if (token !== generation || !state.open || state.reference !== reference || state.phase !== 'loading') return
            publish({ ...state, slow: true })
          }, options.slowAfterMs ?? SESSION_PREVIEW_SLOW_MS)
          timeoutTimer = setTimeout(() => {
            if (token !== generation || !state.open || state.reference !== reference || state.phase !== 'loading') return
            publish({ ...state, slow: true, timedOut: true })
          }, options.timeoutAfterMs ?? SESSION_PREVIEW_TIMEOUT_MS)
          void Promise.resolve(ready).then(
            () => { markReady(reference, token) },
            () => { markFailed(reference, token, options.loadFailureMessage?.() ?? options.failureMessage()) },
          )
        }
      } catch {
        publish({
          open: true, sessionId, title, subtitle, attempt,
          phase: 'failed', slow: false, timedOut: false, failure: undefined, error: options.failureMessage(),
        })
      }
      return true
    },
    close,
    jump() {
      if (!state.open) return
      const sessionId = state.sessionId
      close()
      options.openSession?.(sessionId)
    },
    reload() {
      if (target === undefined) return false
      const next = target
      close()
      return controller.open(next)
    },
    selectComposer(sessionId) {
      if (sessionId === undefined || sessionId === '') return null
      if (!state.open || state.sessionId !== sessionId || state.reference === undefined) return null
      return { sessionId }
    },
    dispose() {
      generation++
      clearTimers()
      releaseAll()
      target = undefined
      state = CLOSED
      listeners.clear()
    },
  }
  return controller
}
