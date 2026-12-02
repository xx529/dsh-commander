// 跨窗口「打开会话」的主窗口侧（DSH Client 半）。
//
// 壳窗点击「打开会话」/↗ → Host 鉴权/唤起 → SSE `native.open-session`。
// 这里收到事件后用 uiWorkspace.openSession 真正切会话，并把结果 ack 回 Host。
// 协议与信任边界见 docs/architecture/open-session-cross-window.md。
import { resolveUiWorkspace } from './lazy-services.ts'
import { apiUrl } from './state.ts'
import type { ClientContext } from './types'

/** 单个打开请求的 ack 载荷（Host 用 ackToken 认主窗口）。 */
export interface OpenSessionAck {
  requestId: string
  ackToken: string
  status: 'switched' | 'failed'
  code?: string
  message?: string
}

export interface OpenSessionChannelDeps {
  /** 测试注入；缺省 globalThis.fetch。 */
  fetchFn?: typeof fetch
  /** 与 store 一致的 Host 前缀（缺省同源）。 */
  baseUrl?: string
  /** ack 请求超时；Host 的请求超时更短，这里只是兜底。 */
  ackTimeoutMs?: number
  /** 切会话成功后聚焦主窗口；缺省 window.focus()。 */
  focusWindow?: () => void
  /** 测试注入的告警出口。 */
  warn?: (message: string, error?: unknown) => void
}

export type OpenSessionInMainResult =
  | { ok: true }
  | { ok: false; code: 'ui_unavailable' | 'session_unavailable'; message: string }

const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/
const DEFAULT_ACK_TIMEOUT_MS = 1_500

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 只接受 Host 形状正确的最小字段；脏帧直接忽略。 */
export function parseOpenSessionEvent(data: Record<string, unknown>): {
  requestId: string
  ackToken: string
  sessionId: string
} | undefined {
  const requestId = typeof data.requestId === 'string' ? data.requestId : ''
  const ackToken = typeof data.ackToken === 'string' ? data.ackToken : ''
  const sessionId = typeof data.sessionId === 'string' ? data.sessionId.trim() : ''
  if (!REQUEST_ID.test(requestId) || ackToken.length < 8 || ackToken.length > 128) return undefined
  if (sessionId === '' || sessionId.length > 200) return undefined
  return { requestId, ackToken, sessionId }
}

/** 主窗口执行打开动作；`openSession` 是同步 throw 的接口，这里转成结构化结果。 */
export function openSessionInMainWindow(
  ctx: ClientContext,
  sessionId: string,
  deps: OpenSessionChannelDeps = {},
): OpenSessionInMainResult {
  const service = resolveUiWorkspace(ctx)
  if (service?.openSession === undefined) {
    return { ok: false, code: 'ui_unavailable', message: 'uiWorkspace is unavailable in the DSH main window' }
  }
  try {
    service.openSession(sessionId)
  } catch (error) {
    return {
      ok: false,
      code: 'session_unavailable',
      message: String((error as Error)?.message ?? error).slice(0, 300),
    }
  }
  try {
    if (deps.focusWindow !== undefined) deps.focusWindow()
    else if (typeof window !== 'undefined' && typeof window.focus === 'function') window.focus()
  } catch {
    // 焦点是 best-effort：Host 已经用 dsh://open 唤起过。
  }
  return { ok: true }
}

/** 把结果回给 Host；网络失败只告警（Host 会走超时回退）。 */
export async function ackOpenSession(
  ack: OpenSessionAck,
  deps: OpenSessionChannelDeps = {},
): Promise<boolean> {
  const fetchFn = deps.fetchFn
    ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined)
  if (fetchFn === undefined) {
    deps.warn?.('[dsh-commander] fetch is unavailable; cannot ack the open-session request')
    return false
  }
  const controller = typeof AbortController === 'function' ? new AbortController() : undefined
  const timeoutMs = deps.ackTimeoutMs ?? DEFAULT_ACK_TIMEOUT_MS
  const timer = controller === undefined ? undefined : setTimeout(() => { controller.abort() }, timeoutMs)
  try {
    const response = await fetchFn(apiUrl(deps.baseUrl ?? '', '/commander/native/open-session/ack'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(ack),
      ...(controller === undefined ? {} : { signal: controller.signal }),
    })
    if (!response.ok) {
      deps.warn?.(`[dsh-commander] open-session ack rejected with HTTP ${String(response.status)}`)
      return false
    }
    return true
  } catch (error: unknown) {
    deps.warn?.('[dsh-commander] open-session ack failed', error)
    return false
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/**
 * 订阅主窗口 SSE 的 `native.open-session`。
 * 返回值是 store.onEvent 的退订函数；安装失败由调用方的 ctx.effect 兜底。
 */
export function installOpenSessionChannel(
  store: { onEvent(listener: (event: string, data: Record<string, unknown>) => void): () => void },
  ctx: ClientContext,
  deps: OpenSessionChannelDeps = {},
): () => void {
  // 同一 requestId 只处理一次：EventSource 不会回放历史帧，这里防的是实现层的重复投递。
  const seen = new Set<string>()
  return store.onEvent((event, data) => {
    if (event !== 'native.open-session' || !isRecord(data)) return
    const parsed = parseOpenSessionEvent(data)
    if (parsed === undefined) {
      deps.warn?.('[dsh-commander] ignored a malformed native.open-session event')
      return
    }
    if (seen.has(parsed.requestId)) return
    seen.add(parsed.requestId)
    if (seen.size > 64) {
      const oldest = seen.values().next().value as string | undefined
      if (oldest !== undefined) seen.delete(oldest)
    }
    const result = openSessionInMainWindow(ctx, parsed.sessionId, deps)
    const ack: OpenSessionAck = result.ok
      ? { requestId: parsed.requestId, ackToken: parsed.ackToken, status: 'switched' }
      : {
          requestId: parsed.requestId,
          ackToken: parsed.ackToken,
          status: 'failed',
          code: result.code,
          message: result.message,
        }
    void ackOpenSession(ack, deps)
  })
}
