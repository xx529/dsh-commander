/**
 * 任务卡「预览会话」控制器。
 *
 * 预览本身复用 DSH 官方会话渲染（`conversation.content` Factory → Chat），
 * 这里只负责三件事：
 *  1. 用 Session Controller 的 `retain` 持有一条**只读**会话引用（独立 source，
 *     不冒充 mainView），close 时立即释放；
 *  2. 记录当前预览目标（当前轮 `primarySessionId`），供弹层和只读输入链判断；
 *  3. 提供「打开会话」二次动作：先关预览、释放引用，再交给 uiWorkspace 真正跳转。
 *
 * 不写入任何任务/会话数据，也不改看板 DOM。
 */
import type {
  ClientContext, Disposer, SessionReferenceLike, SessionsServiceLike,
} from './types'

/** 预览引用来源；不得与 mainView 混用（否则会被当成主会话选中）。 */
export const SESSION_PREVIEW_SOURCE = 'commanderPreview'

/** 一次预览请求：任务卡只传当前轮主会话与展示标题。 */
export interface SessionPreviewTarget {
  sessionId: string
  /** 会话标题（弹层描述用），可为空。 */
  title?: string
  /** 任务标题（弹层描述用），可为空。 */
  subtitle?: string
}

interface PreviewOpenBase {
  readonly open: true
  readonly sessionId: string
  readonly title: string
  readonly subtitle: string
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
  /** `conversation.composer` 链选举：只替换预览目标的输入区。 */
  selectComposer(sessionId: string | undefined): { sessionId: string } | null
  /** 插件卸载兜底：释放引用。 */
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
}

const CLOSED: SessionPreviewState = { open: false }

/**
 * 创建预览控制器。
 * @param ctx - Client 根上下文（仅用于兜底解析 `sessions`）。
 * @param options - 服务解析、跳转动作与失败文案。
 * @returns 带稳定快照/订阅的控制器。
 */
export function createSessionPreview(
  ctx: ClientContext,
  options: CreateSessionPreviewOptions,
): SessionPreviewController {
  const listeners = new Set<() => void>()
  let state: SessionPreviewState = CLOSED
  let references = new Set<SessionReferenceLike>()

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
    if (!state.open) {
      releaseAll()
      return
    }
    releaseAll()
    publish(CLOSED)
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    open(target) {
      const sessionId = target.sessionId.trim()
      if (sessionId === '') return false
      if (state.open && state.sessionId === sessionId && state.reference !== undefined) return true
      releaseAll()
      const sessions = resolveSessions()
      if (sessions === undefined) return false
      const title = target.title?.trim() ?? ''
      const subtitle = target.subtitle?.trim() ?? ''
      try {
        const reference = sessions.retain(sessionId, { source: SESSION_PREVIEW_SOURCE })
        references.add(reference)
        publish({ open: true, sessionId, title, subtitle, reference })
      } catch {
        publish({ open: true, sessionId, title, subtitle, error: options.failureMessage() })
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
    selectComposer(sessionId) {
      if (sessionId === undefined || sessionId === '') return null
      if (!state.open || state.sessionId !== sessionId || state.reference === undefined) return null
      return { sessionId }
    },
    dispose() {
      releaseAll()
      state = CLOSED
      listeners.clear()
    },
  }
}
