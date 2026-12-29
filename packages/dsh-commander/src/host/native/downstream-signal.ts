// 壳回答后让 DSH 页内待操作卡退出。
//
// DSH 的 `ctx.waterfall` 只有「返回答案」和 `next()` 两种动作，没有向其它
// 应答者广播结算的 API。dsh-commander 桥为了双处显示会调用 `next()`，让
// api-remotes 把同一个请求转发给页内 Client（PendingApproval / PendingQuestion）。
// 壳先答时整体 race 已结算，但这份转发事件仍留在 gateway 的 pendingRemoteEvents，
// 客户端卡片永远等不到结果。gateway 只在 request.signal abort 时向 Client 发
// cancel 帧（api-gateway `cancelRemoteEvent` / `finishRemoteEvent`），因此这里在
// 调用 next() 前把 request.signal 换成桥可控的 signal：壳结算后 abort 它，
// 让页内卡片被撤回；原 signal 的取消仍照常透传，不改变调用方的中止语义。

/** 壳桥持有的下游撤回句柄。 */
export interface DownstreamSignal {
  /** 下游监听器在 request.signal 上看到的 signal（若 attached 为 true）。 */
  readonly signal: AbortSignal
  /** request.signal 是否可写；false 表示对象只读，已降级为旧行为。 */
  readonly attached: boolean
  /** 壳已结算：撤回下游转发，让页内待操作卡退出。幂等。 */
  withdraw(reason?: unknown): void
  /** 请求 race 已结束：移除上游监听，不再持有调用方的 signal。 */
  dispose(): void
}

/**
 * 给一个 waterfall request 挂上桥可控的下游 signal。
 * @param request - 传给监听器的请求对象；Cordis waterfall 的 next() 不能再传参，只能原地改其 signal。
 * @param onAttachError - request 只读等无法挂接时的告警出口（不影响主流程）。
 * @returns 下游 signal 句柄；`withdraw()` 必须在壳结算时调用。
 */
export function attachDownstreamSignal(
  request: { signal?: AbortSignal },
  onAttachError?: (error: unknown) => void,
): DownstreamSignal {
  const bridge = new AbortController()
  const upstream = request.signal
  let onUpstreamAbort: (() => void) | undefined
  if (upstream !== undefined) {
    if (upstream.aborted) {
      bridge.abort(upstream.reason)
    } else {
      onUpstreamAbort = () => { bridge.abort(upstream.reason) }
      upstream.addEventListener('abort', onUpstreamAbort, { once: true })
    }
  }
  let attached = false
  let restore: (() => void) | undefined
  try {
    const hadOwnSignal = Object.prototype.hasOwnProperty.call(request, 'signal')
    const previous = request.signal
    request.signal = bridge.signal
    attached = true
    restore = () => {
      try {
        if (hadOwnSignal && previous !== undefined) request.signal = previous
        else delete request.signal
      } catch {
        // 恢复失败不影响已结算的结果；最坏只是留下桥的 signal。
      }
    }
  } catch (error) {
    onAttachError?.(error)
  }
  return {
    signal: bridge.signal,
    attached,
    withdraw(reason?: unknown): void {
      if (bridge.signal.aborted) return
      bridge.abort(reason ?? new Error('dsh-commander: request was settled in the native shell'))
    },
    dispose(): void {
      if (upstream !== undefined && onUpstreamAbort !== undefined) {
        upstream.removeEventListener('abort', onUpstreamAbort)
      }
      onUpstreamAbort = undefined
      restore?.()
      restore = undefined
    },
  }
}
