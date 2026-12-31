// /commander/* 前缀路由：method+path 分发、JSON 解析/限长、错误 envelope、写操作 requestId 幂等 LRU、SSE 升级。
// 口径：implementation-plan §8.1/§8.5 + m0-contract-patch §1.7/§2.1。
import {
  IDEMPOTENCY_MAX_ENTRIES,
  IDEMPOTENCY_TTL_MS,
} from '../config.ts'
import type { CordisContext, HttpRequestLike, HttpResponseLike, WebServerService } from '../dsh-types.ts'
import type { StoreSet } from '../store/index.ts'
import type { MaterialAssets } from './material-assets.ts'
import type { SessionImageAsset, SessionImages } from './session-images.ts'
import type { BindingService } from '../session/binding.ts'
import type { Deliverer } from '../session/deliver.ts'
import type { MessageRing } from '../session/messages.ts'
import type { SessionPrewarm } from '../session/prewarm.ts'
import type { CommanderStatusState } from '../session/commander-events.ts'
import type { SseHub } from './sse.ts'
import { ApiError, API_ERROR_HTTP, errorBody, toApiError } from './errors.ts'
import { appendFileSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { safeTokenEqual } from '../native/open-session-channel.ts'
import {
  broadcastSnapshot,
  snapshotAtHubRev,
  handleBindingPost,
  handleConfigGet,
  handleConfigPut,
  handleHealth,
  handleJevTest,
  handleArchiveList,
  handleBoardPatch,
  handleBoardTaskRead,
  handleTaskAccept,
  handleTaskDependencyUnlock,
  handleTaskDependenciesSet,
  handleTaskCancel,
  handleTaskPause,
  handleTaskContinue,
  handleTaskCommentPost,
  handleTaskRepairReply,
  handleMessagePost,
  handlePrewarmTrigger,
  handleRotation,
  handleSessionTranscript,
  handleSessionsGet,
  handleTaskAction,
  handleStateJson,
  handleTaskGet,
  handleWorkspacesPut,
  snapshotOf,
} from './routes/handlers.ts'

export const API_PREFIX = '/commander'

import type { BoardService } from '../board/service.ts'
import type { TaskActions } from '../tasks/actions.ts'
import type { TaskRecord } from '../schema.ts'
import type { TaskCommentService } from '../tasks/comments.ts'
import type { DependencyNotifier } from '../tasks/notifications.ts'
import type { FormerCommander, RotationService, RotationView } from '../rotation/service.ts'
import type { ScheduleMigrationInput, ScheduleMigrationResult } from '../schedule/migration.ts'
import type { WebAuthPolicy, WebAuthRequest } from '../dsh-types.ts'

export interface ApiDeps {
  ctx: CordisContext
  stores: StoreSet
  binding: BindingService
  deliverer: Deliverer
  messages: MessageRing
  sse: SseHub
  getStatus: () => CommanderStatusState
  panelPresence: () => 'present' | 'absent'
  version: string
  now?: () => number
  logger?: {
    info?: (...args: unknown[]) => void
    warn?: (...args: unknown[]) => void
    debug?: (...args: unknown[]) => void
  }
  /** M1：当前 pendingDispatch（快照/dispatch.updated 共用；无则 null）。 */
  getPendingDispatch?: () => unknown
  /** M2：看板人工改动/归档/回收站服务。 */
  boardService?: BoardService
  /** M3：人专用 accept/rework 动作。 */
  taskActions?: TaskActions
  /** 任务卡通用评论（独立持久化 + [task-comment] context 注入）。 */
  taskComments?: TaskCommentService
  /** M3：人专用「补投回报」（running 卡卡住时重投最后一轮 [session-reply]，不改任务状态）。 */
  repairTaskReply?: (taskId: string) => Promise<import('../trigger/injection.ts').RepairOutcome>
  /** M5：任务结算（accept/archive）后清理未决派发确认。 */
  onTaskSettled?: (taskId: string) => void
  /** 人改依赖档位后：广播任务行并让通知服务清 notifiedAt/重新入队。 */
  onTaskChanged?: (task: TaskRecord) => void
  /** 人改依赖成功后：静默通知服务记录一条依赖变更（下一轮 context 注入）。 */
  onDependenciesChanged?: (change: import('../tasks/dependency-notices.ts').TaskDependencyChange) => void
  dependencyNotifier?: Partial<Pick<DependencyNotifier, 'afterGateChanged' | 'afterDependenciesBackfilled'>>
  /** M3：注入 metrics（快照）。 */
  getMetrics?: () => { injections: number; deduped: number; pendingSkipped: number; injectFailures: number; projectionUnavailable: number; sessionCache?: Record<string, unknown> }
  /** 会话读取缓存预热器（手动触发 POST /commander/cache/prewarm；与启动预热同一实例/单飞锁）。 */
  prewarm?: Pick<SessionPrewarm, 'trigger' | 'metrics'>
  /** 启动时间线：宿主 apply 起点/ready/first request/SSE；health 只读回显，便于重启后定位首屏卡点。 */
  timeline?: { applyStartedAt: number; readyAt: number; firstRequestAt: number; firstSseAt: number }
  /** 客户端首屏探针（POST /commander/client-timing）；health 只读回显最近一次快照。 */
  clientTiming?: { receivedAt: number; payload: unknown }
  /** M4：原生壳窗口页（token 校验后返回内联 HTML）。 */
  windowPage?: { token: string; html(requestUrl: string): string | null }
  /** M4：原生壳进程状态（health 加法字段）。 */
  nativeShellStatus?: () => 'disabled' | 'starting' | 'running' | 'failed' | 'stopped'
  /** M4：原生壳 pid（health 加法字段；无进程时为 null）。 */
  nativeShellPid?: () => number | null
  /** M4：壳条件接管的审批（列表 + 回答）。 */
  nativeApprovals?: {
    list(): unknown[]
    resolve(id: string, outcome: 'allowed-once' | 'rejected'): boolean
    dismiss?(id: string): boolean
  }
  /** M4：壳条件接管的问答（列表 + 回答）。 */
  nativeQuestions?: {
    list(): unknown[]
    resolve(id: string, answers: unknown): unknown | null
    dismiss?(id: string): boolean
  }
  /** 跨窗口「打开会话」：壳窗请求 → 唤起主窗口 → SSE 转交 → ack。 */
  nativeOpenSession?: {
    handleRequest(input: { token: string | undefined; body: unknown }): Promise<{ status: number; body: unknown }>
    handleAck(input: { body: unknown }): { status: number; body: unknown }
  }
  /** 方案 A：报告材料本地图片签名 URL / 只读读取。 */
  materialAssets?: MaterialAssets
  /** 壳内消息图片：本地路径 + DSH 附件的签名 URL / 只读读取。 */
  sessionImages?: SessionImages
  /** R1：轮换服务（手动/强制换任）+ 快照只读视图。 */
  rotation?: RotationService
  getRotation?: () => RotationView
  getFormerCommanders?: () => FormerCommander[]
  /** 换代/绑定后把旧 commander 名下的 schedule 迁到新会话（与 RotationService 共用同一实现）。 */
  migrateSchedules?: (input: ScheduleMigrationInput) => Promise<ScheduleMigrationResult>
  /** 当前轮运行统计（看板卡片时长/步数 + 补投回报可见性；加法字段）。 */
  taskRuntime?: {
    ensure(task: import('../schema.ts').TaskRecord): Promise<import('../query/task-runtime.ts').TaskRoundRuntime | undefined>
    get(taskId: string): import('../query/task-runtime.ts').TaskRoundRuntime | undefined
  }
  /** 主会话上下文占用读取器（任意状态、有 primarySessionId 的任务；加法字段）。 */
  sessionContext?: {
    refresh(sessionIds: readonly string[]): Promise<Map<string, import('../query/session-context.ts').TaskSessionContext>>
    get(sessionId: string): import('../query/session-context.ts').TaskSessionContext | undefined
  }
  /** 主会话模型选择读取器（任意状态、有 primarySessionId 的任务；加法字段）。 */
  sessionModel?: {
    refresh(sessionIds: readonly string[]): Promise<Map<string, import('../query/session-model.ts').TaskSessionModel>>
    get(sessionId: string): import('../query/session-model.ts').TaskSessionModel | undefined
  }
  /** 主会话协作成员计数读取器（subagent / teammate；加法字段）。 */
  sessionMembers?: {
    refresh(sessionIds: readonly string[]): Promise<Map<string, import('../query/session-members.ts').TaskSessionMembers>>
    get(sessionId: string): import('../query/session-members.ts').TaskSessionMembers | undefined
    /** 逐成员投影（名称/工作态/任务/teammate；加法字段；旧注入可缺省）。 */
    getAgents?(sessionId: string): import('../query/session-members.ts').TaskSessionAgentView[] | undefined
  }
  /** 工作会话 Timeline 摘要读取器（可选；软依赖，缺省不输出字段）。 */
  workTimeline?: (task: import('../schema.ts').TaskRecord) => Promise<import('../work-timeline.ts').WorkTimelineView | undefined>
}

export interface IdempotencyEntry {
  at: number
  status: number
  body: unknown
}

export function createIdempotencyCache(options: { ttlMs?: number; maxEntries?: number; now?: () => number } = {}) {
  const ttlMs = options.ttlMs ?? IDEMPOTENCY_TTL_MS
  const maxEntries = options.maxEntries ?? IDEMPOTENCY_MAX_ENTRIES
  const now = options.now ?? (() => Date.now())
  const store = new Map<string, IdempotencyEntry>()
  const prune = (timestamp: number): void => {
    for (const [key, entry] of store) {
      if (timestamp - entry.at > ttlMs) store.delete(key)
    }
    while (store.size > maxEntries) {
      const oldest = store.keys().next().value as string | undefined
      if (oldest === undefined) break
      store.delete(oldest)
    }
  }
  return {
    get(key: string): IdempotencyEntry | undefined {
      prune(now())
      return store.get(key)
    },
    set(key: string, status: number, body: unknown): void {
      const timestamp = now()
      store.set(key, { at: timestamp, status, body })
      prune(timestamp)
    },
    size(): number {
      return store.size
    },
    clear(): void {
      store.clear()
    },
  }
}

const MAX_BODY_BYTES = 1_048_576

async function readOptionalJson(req: HttpRequestLike): Promise<unknown> {
  const raw = await readBody(req)
  if (raw.length === 0) return {}
  try {
    return JSON.parse(raw.toString('utf8'))
  } catch {
    throw new ApiError('invalid_request', 'body must be valid JSON')
  }
}

function readBody(req: HttpRequestLike): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: unknown) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
      size += buffer.length
      if (size > MAX_BODY_BYTES) {
        reject(new ApiError('invalid_request', 'request body too large'))
        return
      }
      chunks.push(buffer)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', (error: unknown) => reject(error instanceof Error ? error : new Error(String(error))))
  })
}

function sendJson(res: HttpResponseLike, status: number, body: unknown): void {
  const text = JSON.stringify(body)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(text)
}

/** 只读图片响应：禁止嗅探/脚本执行，短缓存；与材料资产路由同一安全口径。 */
function sendImage(res: HttpResponseLike, asset: SessionImageAsset): void {
  res.statusCode = 200
  res.setHeader('Content-Type', asset.mime)
  res.setHeader('Content-Length', String(asset.bytes.byteLength))
  res.setHeader('Cache-Control', 'private, max-age=300')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'")
  res.setHeader('Content-Disposition', `inline; filename="${asset.filename.replace(/[^\x20-\x7e]/g, '_')}"`)
  res.end(asset.bytes)
}

function methodOf(req: HttpRequestLike): string {
  return String(req.method ?? 'GET').toUpperCase()
}

function pathOf(req: HttpRequestLike): string {
  const url = String(req.url ?? '/')
  const query = url.indexOf('?')
  return query >= 0 ? url.slice(0, query) : url
}

function headerOf(req: HttpRequestLike, name: string): string | undefined {
  const raw = req.headers[name] ?? req.headers[name.toLowerCase()]
  if (Array.isArray(raw)) return raw[0]
  return raw
}

function requestIdOf(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null
  const candidate = (body as Record<string, unknown>).requestId
  return typeof candidate === 'string' && candidate.length >= 8 && candidate.length <= 64 ? candidate : null
}

/**
 * 创建 /commander/* 处理器。返回 { handler, dispose }；handler 交给 webServer.register 的 prefix 路由。
 * SSE：`GET /commander/state` 且 Accept 含 text/event-stream 时升级（首帧 snapshot）。
 */
export function createCommanderApi(deps: ApiDeps) {
  const idempotency = createIdempotencyCache(deps.now !== undefined ? { now: deps.now } : {})
  let disposed = false
  const routes = new Map<string, (body: unknown) => Promise<{ status: number; body: unknown } | 'sse'>>()
  routes.set('GET /commander/health', async () => handleHealth(deps))
  routes.set('GET /commander/state', async () => handleStateJson(deps))
  routes.set('GET /commander/config', async () => handleConfigGet(deps))
  routes.set('PUT /commander/config', async (body) => handleConfigPut(deps, body))
  routes.set('POST /commander/jev/test', async (body) => handleJevTest(deps, body))
  routes.set('PUT /commander/workspaces', async (body) => handleWorkspacesPut(deps, body))
  routes.set('POST /commander/binding', async (body) => handleBindingPost(deps, body))
  routes.set('POST /commander/message', async (body) => handleMessagePost(deps, body))
  routes.set('POST /commander/rotation', async (body) => handleRotation(deps, body))
  // 手动触发预热：无需 body；与启动预热共享单飞锁，立即返回 runId/状态。
  routes.set('POST /commander/cache/prewarm', async () => handlePrewarmTrigger(deps))

  const handleSse = async (req: HttpRequestLike, res: HttpResponseLike): Promise<void> => {
    // 快照构建里有异步读（标题/工作区）；期间若广播了任务事件，连接尚未 attach 会漏掉它们。
    // snapshotAtHubRev 会重读到 rev 与 hub 一致（≤5 次）并兜底对齐，保证新标签页/断线重连拿到最新状态。
    const snapshot = await snapshotAtHubRev(deps)
    const raw = String(req.url ?? '')
    const index = raw.indexOf('?')
    const query = index >= 0 ? new URLSearchParams(raw.slice(index + 1)) : new URLSearchParams()
    // 只有主窗口 Client 带 `?client=main`；壳窗/球窗默认按 window 计。
    deps.sse.attach(res, snapshot, { role: query.get('client') === 'main' ? 'main' : 'window' })
  }

  const handler = async (req: HttpRequestLike, res: HttpResponseLike): Promise<void> => {
    if (disposed) {
      sendJson(res, 503, errorBody(new ApiError('internal', 'api disposed')))
      return
    }
    const method = methodOf(req)
    const path = pathOf(req)
    const key = `${method} ${path}`
    if (deps.timeline !== undefined) {
      if (deps.timeline.firstRequestAt === 0) deps.timeline.firstRequestAt = Date.now()
      if (deps.timeline.firstSseAt === 0 && path === '/commander/state'
        && String(req.headers.accept ?? '').includes('text/event-stream')) {
        deps.timeline.firstSseAt = Date.now()
      }
    }
    // 客户端首屏计时探针（诊断）：只保存在内存，health 回显最近一次。
    if (method === 'POST' && path === '/commander/client-timing') {
      try {
        const body = await readOptionalJson(req)
        const encoded = JSON.stringify(body ?? null)
        if (encoded.length > 32_768) {
          sendJson(res, 413, errorBody(new ApiError('invalid_request', 'client timing payload too large')))
          return
        }
        if (deps.clientTiming !== undefined) {
          deps.clientTiming.receivedAt = Date.now()
          deps.clientTiming.payload = body
        }
        sendJson(res, 200, { ok: true })
      } catch (error) {
        const apiError = toApiError(error)
        sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
      }
      return
    }
    // M4 原生壳会话窗口：只读会话 transcript。
    if (method === 'GET' && path === '/commander/session-transcript') {
      try {
        const raw = String(req.url ?? '')
        const index = raw.indexOf('?')
        const query = index >= 0 ? new URLSearchParams(raw.slice(index + 1)) : new URLSearchParams()
        const result = await handleSessionTranscript(deps, query.get('sessionId') ?? '', query.get('limit'))
        sendJson(res, result.status, result.body)
      } catch (error) {
        const apiError = toApiError(error)
        sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
      }
      return
    }
    // M4 诊断：窗口页 JS 错误上报（写 ~/.dsh/commander/native/window-errors.log）。
    if (method === 'GET' && path === '/commander/window-error') {
      const raw = String(req.url ?? '')
      const index = raw.indexOf('?')
      const query = index >= 0 ? new URLSearchParams(raw.slice(index + 1)) : new URLSearchParams()
      const message = (query.get('message') ?? '').slice(0, 2000)
      deps.logger?.warn?.(`[commander] window page error: ${message}`)
      try {
        const dir = join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'commander', 'native')
        mkdirSync(dir, { recursive: true })
        appendFileSync(join(dir, 'window-errors.log'), `${new Date().toISOString()} ${message}\n`)
      } catch {
        // best-effort
      }
      res.statusCode = 204
      res.end()
      return
    }
    // M4 原生壳问答：窗口页读取待答批次 / 回答 / 确认 stale 灰卡。
    const nativeQuestionDismiss = method === 'POST' ? /^\/commander\/native\/question\/([^/]+)\/dismiss$/.exec(path) : null
    if (nativeQuestionDismiss !== null) {
      const id = decodeURIComponent(nativeQuestionDismiss[1] as string)
      const dismissed = deps.nativeQuestions?.dismiss?.(id) ?? false
      sendJson(res, dismissed ? 200 : 404, dismissed ? { ok: true } : errorBody(new ApiError('not_found', 'question batch is not pending or not stale')))
      return
    }
    if (method === 'GET' && path === '/commander/native/questions') {
      sendJson(res, 200, { ok: true, questions: deps.nativeQuestions?.list() ?? [] })
      return
    }
    const nativeQuestionMatch = method === 'POST' ? /^\/commander\/native\/question\/([^/]+)$/.exec(path) : null
    if (nativeQuestionMatch !== null) {
      try {
        const body = await readOptionalJson(req)
        const id = decodeURIComponent(nativeQuestionMatch[1] as string)
        const answer = deps.nativeQuestions?.resolve(id, body)
        if (answer === null || answer === undefined) {
          sendJson(res, 404, errorBody(new ApiError('not_found', 'question batch is not pending or the answers are invalid')))
          return
        }
        sendJson(res, 200, { ok: true })
      } catch (error) {
        const apiError = toApiError(error)
        sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
      }
      return
    }
    // M4 原生壳审批：窗口页读取待决列表 / 回答 / 确认 stale 灰卡。
    const nativeApprovalDismiss = method === 'POST' ? /^\/commander\/native\/approval\/([^/]+)\/dismiss$/.exec(path) : null
    if (nativeApprovalDismiss !== null) {
      const id = decodeURIComponent(nativeApprovalDismiss[1] as string)
      const dismissed = deps.nativeApprovals?.dismiss?.(id) ?? false
      sendJson(res, dismissed ? 200 : 404, dismissed ? { ok: true } : errorBody(new ApiError('not_found', 'approval is not pending or not stale')))
      return
    }
    if (method === 'GET' && path === '/commander/native/approvals') {
      sendJson(res, 200, { ok: true, approvals: deps.nativeApprovals?.list() ?? [] })
      return
    }
    const nativeApprovalMatch = method === 'POST' ? /^\/commander\/native\/approval\/([^/]+)$/.exec(path) : null
    if (nativeApprovalMatch !== null) {
      try {
        const body = await readOptionalJson(req)
        const outcome = (body as { outcome?: unknown }).outcome
        if (outcome !== 'allowed-once' && outcome !== 'rejected') {
          throw new ApiError('invalid_request', 'outcome must be allowed-once or rejected', { field: 'outcome' })
        }
        const id = decodeURIComponent(nativeApprovalMatch[1] as string)
        const resolved = deps.nativeApprovals?.resolve(id, outcome) ?? false
        if (!resolved) {
          sendJson(res, 404, errorBody(new ApiError('not_found', 'approval is not pending')))
          return
        }
        sendJson(res, 200, { ok: true })
      } catch (error) {
        const apiError = toApiError(error)
        sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
      }
      return
    }
    // 跨窗口「打开会话」：壳窗 → Host 鉴权/唤起/SSE 转交；主窗口 → ack。
    if (method === 'POST' && path === '/commander/native/open-session') {
      if (deps.nativeOpenSession === undefined) {
        sendJson(res, 503, errorBody(new ApiError('panel_unavailable', 'open-session channel is unavailable')))
        return
      }
      try {
        const body = await readOptionalJson(req)
        const result = await deps.nativeOpenSession.handleRequest({
          token: headerOf(req, 'x-commander-window-token'),
          body,
        })
        sendJson(res, result.status, result.body)
      } catch (error) {
        const apiError = toApiError(error)
        sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
      }
      return
    }
    if (method === 'POST' && path === '/commander/native/open-session/ack') {
      if (deps.nativeOpenSession === undefined) {
        sendJson(res, 503, errorBody(new ApiError('panel_unavailable', 'open-session channel is unavailable')))
        return
      }
      try {
        const body = await readOptionalJson(req)
        const result = deps.nativeOpenSession.handleAck({ body })
        sendJson(res, result.status, result.body)
      } catch (error) {
        const apiError = toApiError(error)
        sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
      }
      return
    }
    // M4 原生壳窗口页：一次性 token 校验后返回内联窗口 bundle。
    if (method === 'GET' && path === '/commander/window') {
      const html = deps.windowPage?.html(String(req.url ?? '')) ?? null
      if (html === null) {
        sendJson(res, 404, errorBody(new ApiError('not_found', 'window page token is invalid or missing')))
        return
      }
      res.statusCode = 200
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('Set-Cookie', `commander_window=${deps.windowPage?.token ?? ''}; Path=/commander; HttpOnly; SameSite=Strict`)
      res.end(html)
      return
    }
    // HTML 材料：用系统默认程序打开本地文件（POST token；不把 file:// 放进 GET URL）。
    const materialFileOpenMatch = method === 'POST' ? /^\/commander\/tasks\/([^/]+)\/materials\/([^/]+)\/open-file$/.exec(path) : null
    if (materialFileOpenMatch !== null && deps.materialAssets !== undefined) {
      try {
        const body = await readOptionalJson(req)
        const record = body !== null && typeof body === 'object' ? body as Record<string, unknown> : {}
        const token = typeof record.token === 'string' ? record.token : ''
        const taskId = decodeURIComponent(materialFileOpenMatch[1] as string)
        const materialId = decodeURIComponent(materialFileOpenMatch[2] as string)
        const result = await deps.materialAssets.openFile(taskId, materialId, token)
        if (result === undefined) {
          sendJson(res, 404, errorBody(new ApiError('not_found', 'material is missing or the token is invalid')))
          return
        }
        if (!result.ok) {
          sendJson(res, 502, errorBody(new ApiError('delivery_failed', 'failed to open the file with the system handler')))
          return
        }
        sendJson(res, 200, { ok: true })
      } catch (error) {
        const apiError = toApiError(error)
        sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
      }
      return
    }
    // 方案 A：报告材料本地文档预览（签名 URL；默认返回截断文本 JSON，download=1 返回附件）。
    const materialPreviewMatch = method === 'GET' ? /^\/commander\/tasks\/([^/]+)\/materials\/([^/]+)\/preview$/.exec(path) : null
    if (materialPreviewMatch !== null && deps.materialAssets !== undefined) {
      try {
        const raw = String(req.url ?? '')
        const queryIndex = raw.indexOf('?')
        const query = queryIndex >= 0 ? new URLSearchParams(raw.slice(queryIndex + 1)) : new URLSearchParams()
        const taskId = decodeURIComponent(materialPreviewMatch[1] as string)
        const materialId = decodeURIComponent(materialPreviewMatch[2] as string)
        const signature = query.get('sig') ?? ''
        if (query.get('download') === '1') {
          const download = await deps.materialAssets.download(taskId, materialId, signature)
          if (download === undefined) {
            sendJson(res, 404, errorBody(new ApiError('not_found', 'material is missing or the signature is invalid')))
            return
          }
          if ('tooLarge' in download) {
            sendJson(res, 413, errorBody(new ApiError('invalid_request', `file is too large to download (${String(download.bytes)} bytes); open it by path instead`)))
            return
          }
          res.statusCode = 200
          res.setHeader('Content-Type', download.mime)
          res.setHeader('Content-Length', String(download.bytes.byteLength))
          res.setHeader('Cache-Control', 'private, max-age=60')
          res.setHeader('X-Content-Type-Options', 'nosniff')
          res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'")
          res.setHeader('Content-Disposition', `attachment; filename="${download.filename.replace(/[^\x20-\x7e]/g, '_')}"`)
          res.end(download.bytes)
          return
        }
        const preview = await deps.materialAssets.preview(taskId, materialId, signature)
        if (preview === undefined) {
          sendJson(res, 404, errorBody(new ApiError('not_found', 'material is missing or the signature is invalid')))
          return
        }
        sendJson(res, 200, { ok: true, ...preview })
      } catch (error) {
        const apiError = toApiError(error)
        sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
      }
      return
    }
    // 方案 A：报告材料本地图片（签名 URL；只读、只服务 image 材料）。
    const materialMatch = method === 'GET' ? /^\/commander\/tasks\/([^/]+)\/materials\/([^/]+)$/.exec(path) : null
    if (materialMatch !== null && deps.materialAssets !== undefined) {
      try {
        const raw = String(req.url ?? '')
        const queryIndex = raw.indexOf('?')
        const query = queryIndex >= 0 ? new URLSearchParams(raw.slice(queryIndex + 1)) : new URLSearchParams()
        const taskId = decodeURIComponent(materialMatch[1] as string)
        const materialId = decodeURIComponent(materialMatch[2] as string)
        const asset = await deps.materialAssets.read(taskId, materialId, query.get('sig') ?? '')
        if (asset === undefined) {
          sendJson(res, 404, errorBody(new ApiError('not_found', 'material is missing or the signature is invalid')))
          return
        }
        res.statusCode = 200
        res.setHeader('Content-Type', asset.mime)
        res.setHeader('Content-Length', String(asset.bytes.byteLength))
        res.setHeader('Cache-Control', 'private, max-age=3600')
        res.setHeader('X-Content-Type-Options', 'nosniff')
        res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'")
        res.setHeader('Content-Disposition', `inline; filename="${asset.filename.replace(/[^\x20-\x7e]/g, '_')}"`)
        res.end(asset.bytes)
      } catch (error) {
        const apiError = toApiError(error)
        sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
      }
      return
    }
    // 壳内消息图片：本地路径先换签名 URL（POST），再由下面两个只读路由出字节。
    if (method === 'POST' && path === '/commander/image-url') {
      if (deps.sessionImages === undefined) {
        sendJson(res, 404, errorBody(new ApiError('not_found', 'session images are unavailable')))
        return
      }
      try {
        const body = await readOptionalJson(req)
        const input = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {}
        if (typeof input.sessionId !== 'string' || input.sessionId.trim() === '') {
          throw new ApiError('invalid_request', 'sessionId is required', { field: 'sessionId' })
        }
        if (typeof input.path !== 'string' || input.path.trim() === '') {
          throw new ApiError('invalid_request', 'path is required', { field: 'path' })
        }
        const info = await deps.sessionImages.pathUrl(input.sessionId, input.path)
        if (info === undefined) {
          sendJson(res, 404, errorBody(new ApiError('not_found', 'image is missing, not an image, or outside the session workspace')))
          return
        }
        sendJson(res, 200, { ok: true, ...info })
      } catch (error) {
        const apiError = error instanceof ApiError ? error : toApiError(error)
        sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
      }
      return
    }
    const sessionImageMatch = method === 'GET' ? path === '/commander/session-image' : false
    if (sessionImageMatch) {
      if (deps.sessionImages === undefined) {
        sendJson(res, 404, errorBody(new ApiError('not_found', 'session images are unavailable')))
        return
      }
      const raw = String(req.url ?? '')
      const index = raw.indexOf('?')
      const query = index >= 0 ? new URLSearchParams(raw.slice(index + 1)) : new URLSearchParams()
      const asset = await deps.sessionImages.readPath(query.get('session') ?? '', query.get('path') ?? '', query.get('sig') ?? '')
      if (asset === undefined) {
        sendJson(res, 404, errorBody(new ApiError('not_found', 'image is missing or the signature is invalid')))
        return
      }
      sendImage(res, asset)
      return
    }
    if (method === 'GET' && path === '/commander/session-attachment') {
      if (deps.sessionImages === undefined) {
        sendJson(res, 404, errorBody(new ApiError('not_found', 'session images are unavailable')))
        return
      }
      const raw = String(req.url ?? '')
      const index = raw.indexOf('?')
      const query = index >= 0 ? new URLSearchParams(raw.slice(index + 1)) : new URLSearchParams()
      const asset = await deps.sessionImages.readAttachment(query.get('session') ?? '', query.get('id') ?? '', query.get('sig') ?? '')
      if (asset === undefined) {
        sendJson(res, 404, errorBody(new ApiError('not_found', 'attachment is missing or the signature is invalid')))
        return
      }
      sendImage(res, asset)
      return
    }
    if (path === '/commander/state' && method === 'GET') {
      const accept = String(req.headers.accept ?? '')
      if (accept.includes('text/event-stream')) {
        try {
          await handleSse(req, res)
        } catch (error) {
          const apiError = toApiError(error)
          sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
        }
        return
      }
      try {
        // 启动/SSE 快照默认只读标题缓存；只有看板首次打开（surface=board）才允许冷读 ≤24 个。
        const raw = String(req.url ?? '')
        const index = raw.indexOf('?')
        const query = index >= 0 ? new URLSearchParams(raw.slice(index + 1)) : new URLSearchParams()
        const result = await handleStateJson(deps, { allowTitleColdRead: query.get('surface') === 'board' })
        sendJson(res, result.status, result.body)
      } catch (error) {
        const apiError = toApiError(error)
        sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
      }
      return
    }
    // M1R 动态路由：GET /commander/sessions?workspaceId=…（只读会话列表）
    if (method === 'GET' && path === '/commander/sessions') {
      try {
        const query = (() => {
          const raw = String(req.url ?? '')
          const index = raw.indexOf('?')
          return index >= 0 ? new URLSearchParams(raw.slice(index + 1)) : new URLSearchParams()
        })()
        const result = await handleSessionsGet(deps, query.get('workspaceId') ?? '', query.get('limit') ?? undefined)
        sendJson(res, result.status, result.body)
      } catch (error) {
        const apiError = toApiError(error)
        sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
      }
      return
    }
    // M2 动态路由：PATCH /commander/board/tasks/:id（人工改板）
    const boardMatch = method === 'PATCH' ? /^\/commander\/board\/tasks\/([^/]+)$/.exec(path) : null
    if (boardMatch !== null) {
      try {
        const body = await readOptionalJson(req)
        const taskId = decodeURIComponent(boardMatch[1] as string)
        const requestId = requestIdOf(body)
        const cacheKey = `PATCH ${path}`
        if (requestId !== null) {
          const cached = idempotency.get(`${cacheKey} ${requestId}`)
          if (cached !== undefined) {
            sendJson(res, cached.status, cached.body)
            return
          }
        }
        const result = await handleBoardPatch(deps, taskId, body)
        if (requestId !== null && result.status === 200) idempotency.set(`${cacheKey} ${requestId}`, result.status, result.body)
        sendJson(res, result.status, result.body)
      } catch (error) {
        const apiError = toApiError(error)
        deps.logger?.warn?.(`[commander] board patch error ${apiError.code}: ${apiError.message}`)
        sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
      }
      return
    }
    // 看板已读（人查看详情）：POST /commander/board/tasks/:id/read（Host 单源 + SSE 广播）
    const boardReadMatch = method === 'POST' ? /^\/commander\/board\/tasks\/([^/]+)\/read$/.exec(path) : null
    if (boardReadMatch !== null) {
      try {
        const body = await readOptionalJson(req)
        const taskId = decodeURIComponent(boardReadMatch[1] as string)
        const requestId = requestIdOf(body)
        const cacheKey = `POST ${path}`
        if (requestId !== null) {
          const cached = idempotency.get(`${cacheKey} ${requestId}`)
          if (cached !== undefined) {
            sendJson(res, cached.status, cached.body)
            return
          }
        }
        const result = await handleBoardTaskRead(deps, taskId)
        if (requestId !== null && result.status === 200) idempotency.set(`${cacheKey} ${requestId}`, result.status, result.body)
        sendJson(res, result.status, result.body)
      } catch (error) {
        const apiError = toApiError(error)
        deps.logger?.warn?.(`[commander] board read error ${apiError.code}: ${apiError.message}`)
        sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
      }
      return
    }
    // M2 动态路由：GET /commander/archive（回收站列表）
    if (method === 'GET' && path === '/commander/archive') {
      try {
        const raw = String(req.url ?? '')
        const index = raw.indexOf('?')
        const query = index >= 0 ? new URLSearchParams(raw.slice(index + 1)) : new URLSearchParams()
        const result = await handleArchiveList(
          deps,
          query.get('limit') ?? undefined,
          query.get('cursor') ?? undefined,
          query.get('q') ?? undefined,
          query.get('status') ?? undefined,
          query.get('workspaceId') ?? undefined,
          query.get('from') ?? undefined,
          query.get('to') ?? undefined,
        )
        sendJson(res, result.status, result.body)
      } catch (error) {
        const apiError = toApiError(error)
        sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
      }
      return
    }
    // 人用依赖编辑器（2026-12-10 方案 A）：POST /commander/tasks/:id/dependencies（全量替换 + CAS）
    const dependenciesMatch = method === 'POST' ? /^\/commander\/tasks\/([^/]+)\/dependencies$/.exec(path) : null
    if (dependenciesMatch !== null) {
      try {
        const body = await readOptionalJson(req)
        const result = await handleTaskDependenciesSet(deps, decodeURIComponent(dependenciesMatch[1] as string), body)
        sendJson(res, result.status, result.body)
      } catch (error) {
        const apiError = toApiError(error)
        deps.logger?.warn?.(`[commander] task dependencies set error ${apiError.code}: ${apiError.message}`)
        sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
      }
      return
    }
    // 依赖档位（人专用）：POST /commander/tasks/:id/dependencies/:depId/unlock
    const unlockMatch = method === 'POST' ? /^\/commander\/tasks\/([^/]+)\/dependencies\/([^/]+)\/unlock$/.exec(path) : null
    if (unlockMatch !== null) {
      try {
        const body = await readOptionalJson(req)
        const result = await handleTaskDependencyUnlock(
          deps,
          decodeURIComponent(unlockMatch[1] as string),
          decodeURIComponent(unlockMatch[2] as string),
          body,
        )
        sendJson(res, result.status, result.body)
      } catch (error) {
        const apiError = toApiError(error)
        deps.logger?.warn?.(`[commander] task dependency unlock error ${apiError.code}: ${apiError.message}`)
        sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
      }
      return
    }
    // M2/M3/M5 动态路由：POST /commander/tasks/:id/(archive|restore|accept|cancel|pause|continue|rework|repair-reply)
    const commentMatch = method === 'POST' ? /^\/commander\/tasks\/([^/]+)\/comments$/.exec(path) : null
    if (commentMatch !== null) {
      try {
        const body = await readOptionalJson(req)
        const result = await handleTaskCommentPost(deps, decodeURIComponent(commentMatch[1] as string), body)
        sendJson(res, result.status, result.body)
      } catch (error) {
        const apiError = toApiError(error)
        deps.logger?.warn?.(`[commander] task comment error ${apiError.code}: ${apiError.message}`)
        sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
      }
      return
    }
    const actionMatch = method === 'POST' ? /^\/commander\/tasks\/([^/]+)\/(archive|restore|accept|cancel|pause|continue|rework|repair-reply)$/.exec(path) : null
    if (actionMatch !== null) {
      try {
        const body = await readOptionalJson(req) // body 可选（{} 或无 body）
        const taskId = decodeURIComponent(actionMatch[1] as string)
        const action = actionMatch[2] as 'archive' | 'restore' | 'accept' | 'cancel' | 'pause' | 'continue' | 'rework' | 'repair-reply'
        const result = action === 'archive' || action === 'restore'
          ? await handleTaskAction(deps, taskId, action)
          : action === 'accept'
            ? await handleTaskAccept(deps, taskId, body)
            : action === 'cancel'
              ? await handleTaskCancel(deps, taskId)
              : action === 'pause'
                ? await handleTaskPause(deps, taskId)
                : action === 'repair-reply'
                  ? await handleTaskRepairReply(deps, taskId)
                  : await handleTaskContinue(deps, taskId, body)
        sendJson(res, result.status, result.body)
      } catch (error) {
        const apiError = toApiError(error)
        deps.logger?.warn?.(`[commander] task action error ${apiError.code}: ${apiError.message}`)
        sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
      }
      return
    }
    // M1 动态路由：GET /commander/tasks/:id（只读任务详情）
    const taskMatch = method === 'GET' ? /^\/commander\/tasks\/([^/]+)$/.exec(path) : null
    if (taskMatch !== null) {
      try {
        const result = await handleTaskGet(deps, decodeURIComponent(taskMatch[1] as string))
        sendJson(res, result.status, result.body)
      } catch (error) {
        const apiError = toApiError(error)
        sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
      }
      return
    }
    const route = routes.get(key)
    if (route === undefined) {
      const knownPath = [...routes.keys()].some((routeKey) => routeKey.endsWith(` ${path}`))
      sendJson(res, knownPath ? 405 : 404, errorBody(new ApiError('not_found', knownPath ? `method ${method} not allowed` : `unknown route '${path}'`)))
      return
    }
    const isWrite = method === 'POST' || method === 'PUT'
    // 手动预热是无参数 POST：允许空 body（curl -X POST 直接可触发），其余写路由仍要求 JSON body。
    const bodyOptional = key === 'POST /commander/cache/prewarm'
    let body: unknown = null
    try {
      if (isWrite) {
        const raw = await readBody(req)
        if (raw.length === 0) {
          if (!bodyOptional) throw new ApiError('invalid_request', 'request body is required')
          body = {}
        } else {
          try {
            body = JSON.parse(raw.toString('utf8'))
          } catch {
            throw new ApiError('invalid_request', 'body must be valid JSON')
          }
        }
        const requestId = requestIdOf(body)
        if (requestId !== null) {
          const cached = idempotency.get(`${key} ${requestId}`)
          if (cached !== undefined) {
            sendJson(res, cached.status, cached.body)
            return
          }
        }
      }
      const result = await route(typeof body === 'object' && body !== null ? body : null)
      if (result === 'sse') return
      if (isWrite) {
        const requestId = requestIdOf(body)
        if (requestId !== null && result.status === 200) idempotency.set(`${key} ${requestId}`, result.status, result.body)
      }
      sendJson(res, result.status, result.body)
    } catch (error) {
      const apiError = error instanceof ApiError ? error : error instanceof TypeError ? new ApiError('invalid_request', String(error.message)) : toApiError(error)
      deps.logger?.warn?.(`[commander] api error ${apiError.code}: ${apiError.message}`)
      sendJson(res, API_ERROR_HTTP[apiError.code] ?? 500, errorBody(apiError))
    }
  }

  return {
    handler,
    /** 只读整帧快照（与 HTTP `GET /commander/state` 同源）。 */
    snapshot: () => snapshotOf(deps),
    /** 构建整帧快照并在广播前对齐 hub.rev（防 rev 守卫整帧丢弃；见 broadcastSnapshot）。 */
    broadcastSnapshot: () => broadcastSnapshot(deps),
    dispose() {
      disposed = true
      idempotency.clear()
    },
    idempotency,
  }
}

export interface CommanderApi {
  handler: (req: HttpRequestLike, res: HttpResponseLike) => Promise<void>
  /** 只读整帧快照（不推 SSE；调用方决定是否 broadcast）。 */
  snapshot: () => Promise<import('./state.ts').CommanderSnapshot>
  /** 整帧 snapshot 广播（rev 已对齐当前 hub.rev）。 */
  broadcastSnapshot: () => Promise<void>
  dispose: () => void
  idempotency: ReturnType<typeof createIdempotencyCache>
}

function webAuthHeader(headers: WebAuthRequest['headers'], name: string): string | undefined {
  if (typeof (headers as { get?: unknown }).get === 'function') {
    const value = (headers as { get(header: string): string | null }).get(name)
    return typeof value === 'string' ? value : undefined
  }
  const record = headers as Readonly<Record<string, string | readonly string[] | undefined>>
  const raw = record[name] ?? record[name.toLowerCase()]
  return typeof raw === 'string' ? raw : undefined
}

function commanderWindowCookieToken(headers: WebAuthRequest['headers']): string | undefined {
  const cookie = webAuthHeader(headers, 'cookie')
  if (cookie === undefined) return undefined
  let token: string | undefined
  for (const part of cookie.split(';')) {
    const equals = part.indexOf('=')
    if (equals < 0 || part.slice(0, equals).trim() !== 'commander_window') continue
    // 重复同名 cookie 视为歧义，不放行。
    if (token !== undefined) return undefined
    token = part.slice(equals + 1).trim()
  }
  return token
}

/**
 * DSH 0.3.x WebServer 路由鉴权选择器：只让持有 commander 壳窗 token 的请求按
 * anonymous 通过路由层；其余请求继续走 DSH 自己的 required 鉴权（主界面/Web UI）。
 * 窗口页 query 仅在 /commander/window 上有效；cookie 与请求头可覆盖壳窗后续 API/SSE。
 */
export function commanderWindowRouteAuth(windowToken: string): (request: WebAuthRequest) => WebAuthPolicy {
  return (request) => {
    const headerToken = webAuthHeader(request.headers, 'x-commander-window-token')
    if (headerToken !== undefined && safeTokenEqual(headerToken, windowToken)) return 'anonymous'
    const cookieToken = commanderWindowCookieToken(request.headers)
    if (cookieToken !== undefined && safeTokenEqual(cookieToken, windowToken)) return 'anonymous'
    if (request.url.pathname === `${API_PREFIX}/window`) {
      const queryToken = request.url.searchParams.get('token') ?? ''
      if (safeTokenEqual(queryToken, windowToken)) return 'anonymous'
    }
    return 'required'
  }
}

export interface RegisterCommanderApiOptions {
  /** /commander/window 页面与壳窗 cookie/header 使用的同一个 token。 */
  windowToken: string
}

/** 注册前缀路由（调用方负责 ctx.effect 收尾）。 */
export function registerCommanderApi(webServer: WebServerService, api: CommanderApi, options: RegisterCommanderApiOptions): () => void {
  const disposeRegistration = webServer.register({
    kind: 'prefix',
    path: API_PREFIX,
    auth: commanderWindowRouteAuth(options.windowToken),
    handler: (req, res) => api.handler(req, res),
  })
  return () => {
    api.dispose()
    disposeRegistration?.()
  }
}
