/**
 * 软依赖客户端服务（uiWorkspace / uiSession）的**惰性解析**。
 *
 * 背景：本插件的 client 只 `inject: ['slots','locale','layout']`，其余是软依赖；它们的
 * provider 插件可能晚于本插件激活（实测 live：apply 时 `ctx.get('uiWorkspace')` 还是
 * undefined）。若在 apply 时把服务实例捕获成 `openSession`/`sessionStatus`，整块功能会永久
 * 缺失（看板卡片没有「打开会话」按钮、审批悬浮卡不出现）。这里改成用到时再解析。
 */
import type { SessionStatusMap, SessionStatusSource } from './approval'
import type { ClientContext, UiWorkspaceService } from './types'

/** 惰性 `sessionStatus` 观察源：服务可用后自动挂上，并唤醒已订阅的 React。 */
export interface LazySessionStatusSource extends SessionStatusSource {
  /** 重新尝试解析底层服务（服务晚到时由 `ctx.inject` 回调触发）。 */
  refresh(): void
}

/** 惰性解析 `uiWorkspace`：provider 可能晚于本插件激活，调用时再看。 */
export function resolveUiWorkspace(ctx: ClientContext): UiWorkspaceService | undefined {
  let service: UiWorkspaceService | undefined
  try {
    service = ctx.get?.<UiWorkspaceService>('uiWorkspace', false)
  } catch {
    service = undefined
  }
  try {
    service ??= ctx.uiWorkspace
  } catch {
    service = undefined
  }
  return service
}

/** `uiWorkspace` 的惰性入口：点击时才解析；服务缺失时只告警一次，不抛断 UI。 */
export function createOpenSession(ctx: ClientContext): (sessionId: string) => void {
  let warned = false
  return (sessionId: string): void => {
    if (sessionId === '') return
    const service = resolveUiWorkspace(ctx)
    if (service?.openSession === undefined) {
      if (!warned) {
        warned = true
        console.warn('[dsh-commander] uiWorkspace is unavailable; cannot open the session from the board')
      }
      return
    }
    service.openSession(sessionId)
  }
}

const isSessionStatusSource = (source: unknown): source is SessionStatusSource => {
  if (source === null || typeof source !== 'object') return false
  const candidate = source as Partial<SessionStatusSource>
  return typeof candidate.getSnapshot === 'function' && typeof candidate.subscribe === 'function'
}

/** 惰性 `uiSession.sessionStatus`：构造时允许服务缺失，首次读取/订阅时解析。 */
export function createLazySessionStatus(ctx: ClientContext): LazySessionStatusSource {
  const EMPTY: SessionStatusMap = new Map()
  const listeners = new Set<() => void>()
  let inner: SessionStatusSource | undefined
  let innerDispose: (() => void) | undefined

  const resolve = (): SessionStatusSource | undefined => {
    if (inner !== undefined) return inner
    let source: unknown
    // DSH 0.3.x：`uiSession.sessionStatus` 是独立 Cordis 服务；用 ctx.get 读取服务存储
    // （不经过属性访问的 strict inject 代理），服务晚到时由 index.tsx 的动态 inject 刷新。
    try {
      source = ctx.get?.<unknown>('uiSession.sessionStatus', false)
    } catch {
      source = undefined
    }
    if (!isSessionStatusSource(source)) {
      // DSH 0.2.x：sessionStatus 是 uiSession 服务上的普通属性。
      let session: { sessionStatus?: unknown } | undefined
      try {
        session = ctx.get?.<{ sessionStatus?: unknown }>('uiSession', false)
      } catch {
        session = undefined
      }
      if (session === undefined) {
        try {
          session = ctx.uiSession as { sessionStatus?: unknown } | undefined
        } catch {
          session = undefined
        }
      }
      try {
        source = session?.sessionStatus
      } catch {
        // 0.3.x 未注入时读取 `ctx.uiSession.sessionStatus` 属性会被 Cordis 拒绝，降级为空源。
        source = undefined
      }
    }
    if (!isSessionStatusSource(source)) return undefined
    inner = source
    innerDispose = inner.subscribe(() => {
      for (const listener of [...listeners]) listener()
    })
    return inner
  }

  const notifyAll = (): void => {
    for (const listener of [...listeners]) listener()
  }

  return {
    refresh(): void {
      resolve()
      notifyAll()
    },
    getSnapshot(): SessionStatusMap {
      return resolve()?.getSnapshot() ?? EMPTY
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      resolve()
      return () => {
        listeners.delete(listener)
        if (listeners.size > 0) return
        innerDispose?.()
        innerDispose = undefined
        inner = undefined
      }
    },
    async mark(sessionId: string, unread: boolean): Promise<void> {
      const source = resolve()
      if (source?.mark === undefined) throw new Error('uiSession.sessionStatus.mark is unavailable')
      await source.mark(sessionId, unread)
    },
  }
}
