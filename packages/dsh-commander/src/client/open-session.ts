// 壳窗 → Host 的「去主窗口打开会话」请求与降级决策（纯函数，便于单测）。
//
// 协议见 docs/architecture/open-session-cross-window.md §4。

/** Host POST /commander/native/open-session 的结果（壳窗视角）。 */
export interface OpenSessionMainResult {
  ok: boolean
  status: 'switched' | 'timeout' | 'unavailable' | 'failed'
  code?: string
  message?: string
}

export interface OpenSessionMainRequestInput {
  sessionId: string
  workspaceId?: string
  token: string
  fetchFn?: typeof fetch
  /** 整条请求的上限；Host 内部 ack 超时 2.5s + 等主窗口 5s，留足余量。 */
  timeoutMs?: number
  now?: () => number
  requestId?: string
}

export type OpenSessionFallback = 'ok' | 'fallback' | 'not-pending' | 'session-gone' | 'failed'

const DEFAULT_REQUEST_TIMEOUT_MS = 10_000

/** 壳窗侧 requestId：crypto.randomUUID 优先，缺省退到时间 + 随机串（都满足 Host 的 8..64 约束）。 */
function newOpenMainRequestId(): string {
  const cryptoObject = typeof globalThis.crypto === 'object' && globalThis.crypto !== null ? globalThis.crypto : undefined
  if (cryptoObject !== undefined && typeof cryptoObject.randomUUID === 'function') {
    return `req_open_${cryptoObject.randomUUID()}`
  }
  return `req_open_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function failure(status: OpenSessionMainResult['status'], code: string, message?: string): OpenSessionMainResult {
  return { ok: false, status, code, ...(message === undefined ? {} : { message }) }
}

/**
 * 发起请求。网络层失败/超时统一归为 `unavailable`/`timeout`（可降级）；
 * Host 明确拒绝（403 not_pending 等）归为 `failed`（不降级）。
 */
export async function requestOpenInMainWindow(input: OpenSessionMainRequestInput): Promise<OpenSessionMainResult> {
  const sessionId = input.sessionId.trim()
  if (sessionId === '') return failure('failed', 'invalid_request', 'sessionId is required')
  if (input.token === '') return failure('unavailable', 'no_window_token', 'the shell window token is missing')
  const fetchFn = input.fetchFn
    ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined)
  if (fetchFn === undefined) return failure('unavailable', 'no_fetch', 'fetch is unavailable')
  const requestId = input.requestId ?? newOpenMainRequestId()
  const at = (input.now ?? (() => Date.now()))()
  const controller = typeof AbortController === 'function' ? new AbortController() : undefined
  const timeoutMs = input.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
  const timer = controller === undefined ? undefined : setTimeout(() => { controller.abort() }, timeoutMs)
  try {
    const response = await fetchFn('/commander/native/open-session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Commander-Window-Token': input.token,
      },
      body: JSON.stringify({
        requestId,
        sessionId,
        ...(input.workspaceId === undefined || input.workspaceId === '' ? {} : { workspaceId: input.workspaceId }),
        at,
      }),
      ...(controller === undefined ? {} : { signal: controller.signal }),
    })
    let body: unknown = null
    try {
      body = await response.json()
    } catch {
      body = null
    }
    const record = isRecord(body) ? body : {}
    const code = typeof record.code === 'string' ? record.code : undefined
    const message = typeof record.message === 'string' ? record.message : undefined
    if (response.ok && record.ok === true && record.status === 'switched') {
      return { ok: true, status: 'switched' }
    }
    // Host 还没有这条路由（旧 Host + 新壳窗）时按“通道不可用”降级，而不是当业务失败。
    if (!response.ok && (response.status === 404 || response.status === 405)) {
      return failure('unavailable', code ?? 'channel_unavailable', message)
    }
    if (record.ok === false) {
      const status = record.status === 'timeout' || record.status === 'unavailable'
        ? record.status
        : code === 'channel_unavailable'
          ? 'unavailable'
          : code === 'ack_timeout'
            ? 'timeout'
            : 'failed'
      return failure(status, code ?? 'failed', message)
    }
    if (response.status === 503) return failure('unavailable', code ?? 'channel_unavailable', message)
    return failure('failed', code ?? `http_${String(response.status)}`, message)
  } catch (error: unknown) {
    if ((error as { name?: unknown })?.name === 'AbortError') return failure('timeout', 'network_timeout')
    return failure('unavailable', 'network_error', String((error as Error)?.message ?? error).slice(0, 200))
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/**
 * 失败后的产品决策：
 * - 通道不可用/超时/ui 服务缺失 → 自动退回壳内会话窗；
 * - 会话已删/已结束、或通道明确拒绝 → 不打开空壳窗，只给提示。
 */
export function decideOpenSessionFallback(result: OpenSessionMainResult): OpenSessionFallback {
  if (result.ok) return 'ok'
  if (result.status === 'unavailable' || result.status === 'timeout') return 'fallback'
  const code = result.code ?? ''
  if (code === 'ui_unavailable') return 'fallback'
  if (code === 'not_pending') return 'not-pending'
  if (code === 'session_unavailable') return 'session-gone'
  return 'failed'
}
