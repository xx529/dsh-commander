// 跨窗口「打开会话」通道（Host 侧）。
//
// 壳窗（Tauri WebView，/commander/window）只能请求 Host；Host 负责：
//   1) 校验窗口 token / 新鲜度 / 重放 / 「该 session 仍在 live 待处理卡上」；
//   2) 唤起 DSH 主窗口（dsh://open）；
//   3) 经既有 /commander/state SSE 把请求转交主窗口 Client；
//   4) 等主窗口 ack（uiWorkspace.openSession 的结果）并回给壳窗。
//
// 协议与信任边界见 docs/architecture/open-session-cross-window.md。
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { spawn } from 'node:child_process'

/** 原生审批/提问视图里本通道需要的字段（结构兼容 ApprovalView / QuestionBatchView）。 */
export interface OpenSessionPendingCard {
  sessionId?: string
  workspaceId?: string
}

export type OpenSessionChannelReply =
  | { ok: true; status: 'switched' }
  | { ok: false; status: 'failed' | 'timeout' | 'unavailable'; code: string; message?: string }

export interface OpenSessionRequestInput {
  /** `X-Commander-Window-Token` 头；缺省/不匹配直接 403。 */
  token: string | undefined
  /** 已解析的 JSON body。 */
  body: unknown
}

export interface OpenSessionAckInput {
  body: unknown
}

export interface OpenSessionChannelResult {
  status: number
  body: unknown
}

export interface OpenSessionChannel {
  handleRequest(input: OpenSessionRequestInput): Promise<OpenSessionChannelResult>
  handleAck(input: OpenSessionAckInput): OpenSessionChannelResult
  dispose(): void
}

export interface OpenSessionChannelOptions {
  /** `/commander/window` 页面的 token（与 windowPage.token 一致）。 */
  windowToken: () => string
  /** 当前连在 /commander/state 上的主窗口 Client 数（`?client=main`）。 */
  mainClientCount: () => number
  /** 当前 live 的原生审批/提问卡（用于业务级来源校验）。 */
  pendingCards: () => readonly OpenSessionPendingCard[]
  /** SSE 广播出口。 */
  broadcast: (event: string, data: unknown) => void
  /** 唤起/聚焦主窗口；默认 `focusDshMainWindow`。 */
  focusMainWindow?: () => void
  now?: () => number
  /** 主窗口 ack 等待上限。 */
  requestTimeoutMs?: number
  /** 主窗口 Client 未连上时的等待上限（先唤起再等）。 */
  mainClientWaitMs?: number
  /** 请求时间戳允许的偏差。 */
  freshnessMs?: number
  /** requestId 去重窗口。 */
  replayTtlMs?: number
  /** 同时挂起的请求上限。 */
  maxPending?: number
  randomToken?: () => string
  sleep?: (ms: number) => Promise<void>
  setTimeout?: (fn: () => void, ms: number) => unknown
  clearTimeout?: (handle: unknown) => void
}

interface PendingEntry {
  requestId: string
  ackToken: string
  sessionId: string
  timer: unknown
  settled: boolean
  resolve: (reply: OpenSessionChannelReply) => void
}

const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/
const DEFAULT_REQUEST_TIMEOUT_MS = 2_500
const DEFAULT_MAIN_CLIENT_WAIT_MS = 5_000
const DEFAULT_FRESHNESS_MS = 15_000
const DEFAULT_REPLAY_TTL_MS = 30_000
const DEFAULT_MAX_PENDING = 8
const REPLAY_MAX_ENTRIES = 128

function failure(status: number, code: string, message: string): OpenSessionChannelResult {
  return { status, body: { ok: false, code, message } }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringField(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (trimmed === '' || trimmed.length > max) return undefined
  // 控制字符不进 URL/SSE 帧。
  if (/[\u0000-\u001f\u007f]/u.test(trimmed)) return undefined
  return trimmed
}

/** 长度不等直接 false；等长走 timingSafeEqual，避免 token 猜测的时序侧信道。 */
export function safeTokenEqual(a: string, b: string): boolean {
  if (a === '' || b === '') return false
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

/** 当前平台的「唤起 DSH 主窗口」命令；单独导出便于单测。 */
export function focusMainWindowCommand(platform: NodeJS.Platform = process.platform): { command: string; args: string[] } {
  if (platform === 'darwin') return { command: 'open', args: ['dsh://open'] }
  if (platform === 'win32') return { command: 'cmd', args: ['/c', 'start', '', 'dsh://open'] }
  return { command: 'xdg-open', args: ['dsh://open'] }
}

/** best-effort：spawn 失败只记录，不影响后续 SSE 转交。 */
export function focusDshMainWindow(log?: (message: string) => void): void {
  const { command, args } = focusMainWindowCommand()
  try {
    const child = spawn(command, args, { detached: true, stdio: 'ignore' })
    child.on('error', (error: unknown) => {
      log?.(`[commander] focus main window failed: ${String((error as Error)?.message ?? error)}`)
    })
    child.unref()
  } catch (error: unknown) {
    log?.(`[commander] focus main window failed: ${String((error as Error)?.message ?? error)}`)
  }
}

/**
 * 创建通道。所有副作用（setTimeout、focus、broadcast）都可注入，便于单测。
 */
export function createOpenSessionChannel(options: OpenSessionChannelOptions): OpenSessionChannel {
  const now = options.now ?? (() => Date.now())
  const requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
  const mainClientWaitMs = options.mainClientWaitMs ?? DEFAULT_MAIN_CLIENT_WAIT_MS
  const freshnessMs = options.freshnessMs ?? DEFAULT_FRESHNESS_MS
  const replayTtlMs = options.replayTtlMs ?? DEFAULT_REPLAY_TTL_MS
  const maxPending = options.maxPending ?? DEFAULT_MAX_PENDING
  const randomToken = options.randomToken ?? (() => randomBytes(16).toString('hex'))
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const setTimer = options.setTimeout ?? ((fn: () => void, ms: number) => setTimeout(fn, ms))
  const clearTimer = options.clearTimeout ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>))
  const focus = options.focusMainWindow ?? (() => { focusDshMainWindow() })
  const pending = new Map<string, PendingEntry>()
  const replay = new Map<string, number>()
  let disposed = false

  const pruneReplay = (timestamp: number): void => {
    for (const [key, expiresAt] of replay) {
      if (expiresAt <= timestamp) replay.delete(key)
    }
    while (replay.size >= REPLAY_MAX_ENTRIES) {
      const oldest = replay.keys().next().value as string | undefined
      if (oldest === undefined) break
      replay.delete(oldest)
    }
  }

  const settle = (entry: PendingEntry, reply: OpenSessionChannelReply): void => {
    if (entry.settled) return
    entry.settled = true
    clearTimer(entry.timer)
    pending.delete(entry.requestId)
    entry.resolve(reply)
  }

  const waitForMainClient = async (): Promise<boolean> => {
    if (options.mainClientCount() > 0) return true
    const deadline = now() + mainClientWaitMs
    while (now() < deadline) {
      await sleep(Math.min(100, Math.max(1, deadline - now())))
      if (options.mainClientCount() > 0) return true
    }
    return options.mainClientCount() > 0
  }

  return {
    async handleRequest(input: OpenSessionRequestInput): Promise<OpenSessionChannelResult> {
      if (disposed) return failure(503, 'channel_unavailable', 'the commander host is shutting down')
      if (!safeTokenEqual(typeof input.token === 'string' ? input.token : '', options.windowToken())) {
        return failure(403, 'forbidden', 'window token is invalid or missing')
      }
      const body = input.body
      if (!isRecord(body)) return failure(400, 'invalid_request', 'body must be a JSON object')
      const requestId = stringField(body.requestId, 64)
      if (requestId === undefined || !REQUEST_ID.test(requestId)) {
        return failure(400, 'invalid_request', 'requestId must be 8..64 characters of [A-Za-z0-9_-]')
      }
      const sessionId = stringField(body.sessionId, 200)
      if (sessionId === undefined) return failure(400, 'invalid_request', 'sessionId is required')
      const workspaceId = body.workspaceId === undefined ? undefined : stringField(body.workspaceId, 200)
      if (body.workspaceId !== undefined && workspaceId === undefined) {
        return failure(400, 'invalid_request', 'workspaceId must be a non-empty string of at most 200 characters')
      }
      const at = typeof body.at === 'number' && Number.isFinite(body.at) ? body.at : undefined
      if (at === undefined) return failure(400, 'invalid_request', 'at (unix ms) is required')
      const timestamp = now()
      if (Math.abs(timestamp - at) > freshnessMs) {
        return failure(408, 'stale_request', 'the request timestamp is outside the accepted window')
      }
      pruneReplay(timestamp)
      if (replay.has(requestId)) return failure(409, 'replayed', 'this requestId was already used')
      if (pending.size >= maxPending) return failure(429, 'busy', 'too many pending open-session requests')

      // 业务级来源校验：只允许打开当前仍在待处理卡上的会话。
      const card = options.pendingCards().find((entry) => entry.sessionId === sessionId)
      if (card === undefined) {
        return failure(403, 'not_pending', 'the session is not waiting on a native approval or question card')
      }
      if (workspaceId !== undefined && card.workspaceId !== undefined && card.workspaceId !== workspaceId) {
        return failure(403, 'not_pending', 'the workspace does not match the pending card')
      }

      // 从这里开始有 await：先占住 requestId，避免并发双发都通过去重检查。
      replay.set(requestId, timestamp + replayTtlMs)
      focus()
      const connected = await waitForMainClient()
      if (!connected) {
        return failure(503, 'channel_unavailable', 'the DSH main window is not connected')
      }
      if (disposed) return failure(503, 'channel_unavailable', 'the commander host is shutting down')

      const ackToken = randomToken()
      const reply = new Promise<OpenSessionChannelReply>((resolve) => {
        const entry: PendingEntry = {
          requestId,
          ackToken,
          sessionId,
          timer: undefined,
          settled: false,
          resolve,
        }
        entry.timer = setTimer(() => {
          settle(entry, { ok: false, status: 'timeout', code: 'ack_timeout' })
        }, requestTimeoutMs)
        pending.set(requestId, entry)
      })
      options.broadcast('native.open-session', {
        requestId,
        ackToken,
        sessionId,
        ...(workspaceId === undefined ? {} : { workspaceId }),
        at: timestamp,
      })
      const result = await reply
      return { status: 200, body: result }
    },

    handleAck(input: OpenSessionAckInput): OpenSessionChannelResult {
      const body = input.body
      if (!isRecord(body)) return failure(400, 'invalid_request', 'body must be a JSON object')
      const requestId = stringField(body.requestId, 64)
      const ackToken = typeof body.ackToken === 'string' ? body.ackToken : ''
      if (requestId === undefined || ackToken === '') {
        return failure(400, 'invalid_request', 'requestId and ackToken are required')
      }
      const entry = pending.get(requestId)
      if (entry === undefined) return failure(404, 'not_pending', 'no pending open-session request with this id')
      if (!safeTokenEqual(ackToken, entry.ackToken)) return failure(403, 'forbidden', 'ack token is invalid')
      if (body.status === 'switched') {
        settle(entry, { ok: true, status: 'switched' })
        return { status: 200, body: { ok: true } }
      }
      if (body.status === 'failed') {
        const code = stringField(body.code, 64) ?? 'failed'
        const message = typeof body.message === 'string' ? body.message.slice(0, 300) : undefined
        settle(entry, {
          ok: false,
          status: 'failed',
          code,
          ...(message === undefined || message === '' ? {} : { message }),
        })
        return { status: 200, body: { ok: true } }
      }
      return failure(400, 'invalid_request', 'status must be switched or failed')
    },

    dispose(): void {
      if (disposed) return
      disposed = true
      for (const entry of [...pending.values()]) {
        settle(entry, { ok: false, status: 'unavailable', code: 'disposed', message: 'the commander host is shutting down' })
      }
      pending.clear()
      replay.clear()
    },
  }
}
