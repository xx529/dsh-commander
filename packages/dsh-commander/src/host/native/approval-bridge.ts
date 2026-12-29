// 原生壳审批桥（契约：docs/architecture/native-shell-contract.md；P1 条件接管）。
//
// 规则：
// - 只在壳 running 且窗口可见并聚焦时，用 `{prepend:true}` 抢先应答 `approval/request`；
//   否则 `next()` 交回 DSH 主窗（不改变现有行为）。
// - 壳退出/心跳失败 → 所有未决请求以 `cancelled` 结算（fail closed）。
// - 壳回答走窗口页 HTTP：POST /commander/native/approval/:id。
import { randomUUID } from 'node:crypto'
import type { ShellStatus } from './supervisor.ts'
import type { ResolveSessionContext, SessionContextView } from './session-context.ts'
import { attachDownstreamSignal } from './downstream-signal.ts'

export type ApprovalOutcome = 'allowed-once' | 'rejected' | 'cancelled'

export interface ApprovalRequestLike {
  toolName?: unknown
  reason?: unknown
  displayReason?: unknown
  callId?: unknown
  agent?: { id?: unknown }
  signal?: AbortSignal
}

export interface ApprovalView {
  id: string
  toolName: string
  reason: string
  /** Tool call input/command (full text; bash command or pretty-printed args). */
  toolDetail?: string
  at: number
  /** false = 已交给 DSH 页内应答者（当前实现保持 true，TTL 不再置灰）。 */
  canAnswer: boolean
  /** 保留字段兼容旧视图；TTL 不再把它置 true。 */
  stale: boolean
  /** at + timeout；客户端可据此本地计时，不依赖额外事件。 */
  staleAt: number
  sessionId?: string
  taskId?: string
  workspaceId?: string
  workspaceName?: string
  taskTitle?: string
  sessionTitle?: string
  callId?: string
}

export type NextAnswerer = () => Promise<ApprovalOutcome> | ApprovalOutcome

export interface ApprovalBridge {
  /** supervisor 状态变化时调用；离开 running 会取消所有未决请求。 */
  onShellStatus(status: Pick<ShellStatus, 'phase'>): void
  list(): ApprovalView[]
  /** 窗口页回答；非法 id/outcome/已 stale 返回 false。 */
  resolve(id: string, outcome: 'allowed-once' | 'rejected'): boolean
  /** 窗口页确认一条 stale 灰卡；只撤视图，不结算 DSH 请求。 */
  dismiss(id: string): boolean
  dispose(): void
}

export interface ApprovalBridgeOptions {
  /** 注册 `approval/request` waterfall 监听器，返回注销函数。 */
  onRequest: (listener: (request: ApprovalRequestLike, next: NextAnswerer) => unknown) => () => void
  /** SSE/广播出口（`native.approval` / `native.approval.resolved`）。 */
  emit: (event: string, payload: unknown) => void
  /** 壳此刻是否该接管（running + visible + focused）。 */
  isShellFocused: () => boolean
  /** 可选：sessionId → task/workspace/title 归属（Host 注入）。 */
  resolveContext?: ResolveSessionContext
  /** 可选：sessionId + callId → full tool call input（Host 注入）。 */
  resolveToolDetail?: (
    sessionId: string,
    callId: string,
  ) => Promise<{ toolName?: string; detail?: string } | undefined> | { toolName?: string; detail?: string } | undefined
  log?: (level: 'info' | 'warn' | 'error', message: string) => void
  now?: () => number
  timeoutMs?: number
  setTimeout?: (fn: () => void, ms: number) => unknown
  clearTimeout?: (handle: unknown) => void
}

const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000

function text(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const record = value as Record<string, unknown>
    for (const key of ['zh', 'en', 'ja', 'es', 'fr', 'de', 'ru', 'pt']) {
      if (typeof record[key] === 'string' && (record[key] as string).trim() !== '') return record[key] as string
    }
  }
  return ''
}

/**
 * 创建审批桥。
 * @param options - waterfall 注册器、广播出口、接管判定与可注入时钟（测试）。
 */
export function createApprovalBridge(options: ApprovalBridgeOptions): ApprovalBridge {
  const now = options.now ?? Date.now
  const setTimeoutFn = options.setTimeout ?? ((fn, ms) => setTimeout(fn, ms))
  const clearTimeoutFn = options.clearTimeout ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>))
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const log = options.log ?? (() => {})
  const pending = new Map<string, { view: ApprovalView; resolve: (outcome: ApprovalOutcome) => void; timer: unknown; withdraw: () => void }>()
  let disposed = false

  function settle(id: string, outcome: ApprovalOutcome): boolean {
    const entry = pending.get(id)
    if (entry === undefined || entry.view.canAnswer !== true) return false
    pending.delete(id)
    clearTimeoutFn(entry.timer)
    entry.resolve(outcome)
    // 壳已结算：撤回下游 DSH 页内应答者，否则 gateway 的转发事件与页内审批卡会一直挂着。
    entry.withdraw()
    options.emit('native.approval.resolved', { id })
    return true
  }

  const listener = (request: ApprovalRequestLike, next: NextAnswerer): unknown => {
    if (disposed) return next()
    const id = randomUUID()
    const at = now()
    const sessionId = text(request.agent?.id)
    const context = sessionId === '' ? undefined : options.resolveContext?.(sessionId)
    const isAsyncContext = context !== undefined && typeof (context as Promise<unknown>).then === 'function'
    const downstream = attachDownstreamSignal(request, (error) => {
      log('warn', `approval downstream signal is read-only; in-page card may stay pending: ${String(error)}`)
    })
    const view: ApprovalView = {
      id,
      toolName: text(request.toolName),
      reason: text(request.displayReason) || text(request.reason),
      at,
      canAnswer: true,
      stale: false,
      staleAt: at + timeoutMs,
      ...(sessionId === '' ? {} : { sessionId }),
      ...(text(request.callId) === '' ? {} : { callId: text(request.callId) }),
      ...(context === undefined || isAsyncContext ? {} : context),
    }
    const applyContext = (nextContext: SessionContextView | undefined): void => {
      if (nextContext === undefined) return
      const entry = pending.get(id)
      if (entry === undefined) return
      entry.view = { ...entry.view, ...nextContext }
      options.emit('native.approval', entry.view)
    }
    // 双处操作：同时把请求推给浮窗、并让 DSH 页内应答者继续等待；谁先回答用谁。
    const floatAnswer = new Promise<ApprovalOutcome>((resolve) => {
      // TTL 不再禁用卡片：到点只记日志，保持 canAnswer=true/stale=false。
      // 真正失效由源请求 resolve/abort 决定；用户点击后若源已失效，窗口页显示明确错误。
      const timer = setTimeoutFn(() => {
        if (pending.has(id)) log('info', `approval ${id} exceeded its reminder TTL; card stays actionable`)
      }, timeoutMs)
      pending.set(id, {
        view,
        resolve,
        timer,
        withdraw: () => { downstream.withdraw(new Error('dsh-commander: approval was answered in the native shell')) },
      })
      options.emit('native.approval', view)
    })
    if (isAsyncContext) {
      void Promise.resolve(context).then(applyContext).catch((error: unknown) => {
        log('warn', `approval context lookup failed: ${String(error)}`)
      })
    }
    const callId = text(request.callId)
    if (sessionId !== '' && callId !== '' && options.resolveToolDetail !== undefined) {
      try {
        const detail = options.resolveToolDetail(sessionId, callId)
        void Promise.resolve(detail).then((resolved) => {
          if (resolved === undefined) return
          const entry = pending.get(id)
          if (entry === undefined) return
          entry.view = {
            ...entry.view,
            ...(resolved.toolName === undefined || resolved.toolName === '' ? {} : { toolName: resolved.toolName }),
            ...(resolved.detail === undefined || resolved.detail === '' ? {} : { toolDetail: resolved.detail }),
          }
          options.emit('native.approval', entry.view)
        }).catch((error: unknown) => {
          log('warn', `approval tool detail lookup failed: ${String(error)}`)
        })
      } catch (error) {
        log('warn', `approval tool detail lookup failed: ${String(error)}`)
      }
    }
    let dshAnswer: Promise<ApprovalOutcome>
    try {
      dshAnswer = Promise.resolve(next())
    } catch (error) {
      log('warn', `DSH approval answerer failed: ${String(error)}`)
      dshAnswer = Promise.resolve('unavailable' as ApprovalOutcome)
    }
    const dshSettled = dshAnswer.catch((error: unknown) => {
      log('warn', `DSH approval answerer failed: ${String(error)}`)
      return 'unavailable' as ApprovalOutcome
    })
    downstream.signal.addEventListener('abort', () => {
      const entry = pending.get(id)
      if (entry === undefined) return
      pending.delete(id)
      clearTimeoutFn(entry.timer)
      options.emit('native.approval.resolved', { id })
    }, { once: true })
    return Promise.race([dshSettled, floatAnswer]).finally(() => {
      const entry = pending.get(id)
      if (entry !== undefined) {
        pending.delete(id)
        clearTimeoutFn(entry.timer)
        options.emit('native.approval.resolved', { id })
      }
      downstream.dispose()
    })
  }

  const disposeListener = options.onRequest(listener)

  return {
    onShellStatus(status): void {
      if (status.phase === 'running') return
      // 壳退出只撤掉浮窗视图；请求仍由 DSH 页内应答者继续等待。
      for (const [id, entry] of [...pending]) {
        log('warn', `shell left running; hiding approval ${id} (DSH may still answer)`)
        pending.delete(id)
        clearTimeoutFn(entry.timer)
        options.emit('native.approval.resolved', { id })
      }
    },
    list(): ApprovalView[] {
      return [...pending.values()].map((entry) => entry.view)
    },
    resolve(id: string, outcome: 'allowed-once' | 'rejected'): boolean {
      if (outcome !== 'allowed-once' && outcome !== 'rejected') return false
      return settle(id, outcome)
    },
    dismiss(id: string): boolean {
      const entry = pending.get(id)
      if (entry === undefined || entry.view.stale !== true) return false
      pending.delete(id)
      clearTimeoutFn(entry.timer)
      options.emit('native.approval.resolved', { id })
      return true
    },
    dispose(): void {
      if (disposed) return
      disposed = true
      for (const [id, entry] of [...pending]) {
        pending.delete(id)
        clearTimeoutFn(entry.timer)
        options.emit('native.approval.resolved', { id })
      }
      disposeListener()
    },
  }
}
