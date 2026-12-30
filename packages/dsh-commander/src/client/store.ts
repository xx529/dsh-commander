/**
 * Commander client store: one observable view over the Host snapshot + SSE
 * stream, plus the write actions the overlay and the settings page share.
 *
 * Transport contract: docs/architecture/m0-contract-patch.md §1
 * (POST /commander/message + SSE commander.message/commander.status, snapshot
 * first frame, 3s polling degradation) and §2 (settings write routes).
 */
import type { HostObservable } from './types'
import type {
  ApiFailure, ArchiveListResult, ArchiveQuery, BindingRequest, BoardPatchRequest, BoardPatchResult, BoardReadMap, ChatMessage, ConfigPatch, ConfigView,
  ConnectionPhase, EntryPosition, JevTestResult, RepairReplyResult, RotationResult, ScheduleMigrationView, SendResult, SessionListResult, TaskCommentResult, TaskDetailView, TaskView, UiConfig, WorkspacePatch,
  WorkspaceView, WriteResult,
} from './types'
import {
  MESSAGE_MAX_CHARS, POLL_INTERVAL_MS, apiUrl, applyEvent, applySnapshot, commanderStreamUrl, createInitialState, fetchSnapshot, parseFrameData,
  acceptTask as requestAcceptTask, archiveTask as requestArchiveTask, cancelTask as requestCancelTask, pauseTask as requestPauseTask, fetchArchive, fetchSessions, fetchTaskDetail,
  repairTaskReply as requestRepairTaskReply,
  mergeMessages, mergeUiConfig,
  newRequestId, normalizeFailure, patchBoardTask as requestBoardPatch, postBinding, postJevTest, postMessage, postRotation, putConfig,
  markBoardTaskRead as requestMarkBoardTaskRead,
  postTaskComment as requestTaskComment, putWorkspaces, requestJson, restoreTask as requestRestoreTask, reworkTask as requestReworkTask, setDependencyUnlock as requestSetDependencyUnlock, setTaskDependencies as requestSetTaskDependencies, upsertTask,
} from './state.ts'
import type { CommanderState, JevTestOptions, MessageInjection, SSEFrame } from './state.ts'
import { markBoardTaskSeen } from './board.ts'

/** How long an EventSource may stay silent before we degrade to polling. */
const SSE_OPEN_TIMEOUT_MS = 8_000

/**
 * 半开连接的看门狗：Host 每 15s 发一次 heartbeat，连续 45s 收不到任何帧就判定流已死，
 * 主动降级为轮询并从 Host 重新对齐状态（否则卡片/消息会永远停在旧状态，2026-11-18 用户反馈）。
 */
const SSE_IDLE_TIMEOUT_MS = 45_000
const SSE_IDLE_CHECK_MS = 5_000

/** Consecutive polling failures tolerated before the header reads `offline`. */
const POLL_FAILURES_BEFORE_OFFLINE = 3

/** Minimum time between two SSE re-attempts from the polling loop. */
const SSE_RETRY_INTERVAL_MS = 30_000
/** `/commander/message` must not leave the shell/panel in `sending` forever. */
const SEND_TIMEOUT_MS = 15_000

/** Read a `scheduleMigration.failed` count from an SSE frame without trusting shape. */
function scheduleMigrationFailureCount(raw: string): number {
  try {
    const payload = JSON.parse(raw) as { scheduleMigration?: { failed?: unknown } }
    const failed = payload.scheduleMigration?.failed
    return Array.isArray(failed) ? failed.length : 0
  } catch {
    return 0
  }
}

function scheduleMigrationWarning(count: number): string {
  return `有 ${count} 条定时任务未能跟随新会话，请到「自动化任务」页处理`
}

/** Local notice the overlay/settings render (errors and save confirmations). */
export interface CommanderNotice {
  kind: 'ok' | 'warn' | 'error'
  text: string
  code?: string
  /** Set when the notice is a settings-write failure worth surfacing inline. */
  field?: string
}

/** The single React-visible snapshot of the commander store. */
export interface CommanderView extends CommanderState {
  /** A `POST /commander/message` request is in flight (send button disabled). */
  sending: boolean
  /** Last result worth showing to the user. */
  notice: CommanderNotice | null
  /** Last config view read back from the Host (best effort; M0 may be absent). */
  config: ConfigView | null
  configLoaded: boolean
}

/** Store construction options: the transport is injected so tests can fake it. */
export interface CommanderStoreOptions {
  /** Same-origin prefix; empty means the document origin. */
  baseUrl?: string
  /**
   * 这条 SSE 属于哪个窗口：主窗口 DSH Client（main）还是原生壳窗口页（window）。
   * Host 用 `?client=main` 统计主窗口是否在线，跨窗口「打开会话」据此快速失败/等待。
   * 缺省按 main（只有 DSH Client 半会省略）。
   */
  clientRole?: 'main' | 'window'
}

/** Public face the Client bundle injects into both slot entries. */
export interface CommanderStore extends HostObservable<CommanderView> {
  start(): void
  dispose(): void
  /**
   * 订阅原始 SSE 事件（含 native.approval / native.question 等窗口页专用事件）。
   * 每个窗口只应复用 store 的**唯一** EventSource，避免 3 个原生窗口各开 2 条 SSE
   * 打满 WKWebView 的 per-origin 连接数，导致 POST 永远排队（2026-12-01 实机事故）。
   */
  onEvent(listener: (event: string, data: Record<string, unknown>) => void): () => void
  /** 重新拉取快照；`surface='board'` 表示看板首次打开，Host 允许冷读 ≤24 个标题。 */
  refresh(surface?: 'board'): Promise<void>
  send(text: string): Promise<SendResult>
  /**
   * 指令类注入（如派发确认卡）：走同一个 `POST /commander/message`，
   * 但不产生乐观用户气泡、不进本地消息列表；Host 以自定义 source 上下文投递。
   */
  sendInjection(injection: MessageInjection, text: string): Promise<SendResult>
  saveConfig(patch: ConfigPatch): Promise<WriteResult<ConfigView>>
  saveWorkspaces(rows: readonly WorkspacePatch[]): Promise<WriteResult<WorkspaceView[]>>
  bind(request: BindingRequest): Promise<WriteResult<{ binding?: unknown; commanderStatus?: string; scheduleMigration?: ScheduleMigrationView }>>
  loadConfig(): Promise<void>
  /** `POST /commander/jev/test` — server-side probe; never carries the key. */
  testJev(options?: JevTestOptions): Promise<WriteResult<JevTestResult>>
  /** Existing sessions of one workspace for the custom attach picker. */
  listSessions(workspaceId: string, signal?: AbortSignal): Promise<WriteResult<SessionListResult>>
  /** `GET /commander/tasks/:id` — M2 board card detail drawer. */
  getTaskDetail(taskId: string): Promise<WriteResult<TaskDetailView>>
  /** `PATCH /commander/board/tasks/:id` — optimistic, rolls back on failure. */
  patchBoardTask(taskId: string, patch: BoardPatchRequest): Promise<WriteResult<BoardPatchResult>>
  /** `POST /commander/board/tasks/:id/read` — Host 单源已读（桌面壳与 DSH 内看板同步）。 */
  markBoardTaskRead(taskId: string): Promise<WriteResult<{ boardRead: BoardReadMap; rev?: number }>>
  /** `POST /commander/tasks/:id/archive`. */
  archiveTask(taskId: string): Promise<WriteResult<TaskView>>
  /** `POST /commander/tasks/:id/restore` (archived/cancelled → original active state; legacy cancelled → draft). */
  restoreTask(taskId: string, from?: 'archived' | 'cancelled'): Promise<WriteResult<TaskView>>
  /** `POST /commander/tasks/:id/accept` — human-only review→done; optional handoff note. */
  acceptTask(taskId: string, note?: string): Promise<WriteResult<TaskView>>
  /** `POST /commander/tasks/:id/cancel` — human-only non-terminal → cancelled. */
  cancelTask(taskId: string): Promise<WriteResult<TaskView>>
  /** `POST /commander/tasks/:id/pause` — human-only stop current work session; running/queued → blocked. */
  pauseTask(taskId: string): Promise<WriteResult<TaskView>>
  /** `POST /commander/tasks/:id/repair-reply` — re-inject the last reply for a stuck running task (no status change). */
  repairTaskReply(taskId: string): Promise<WriteResult<RepairReplyResult>>
  /** `POST /commander/tasks/:id/rework` — human-only review→running with a comment. */
  reworkTask(taskId: string, comment?: string): Promise<WriteResult<TaskView>>
  /** `POST /commander/tasks/:id/comments` — 通用评论：独立落库并通知指挥官，不改状态/轮次/pendingInstruction。 */
  commentTask(taskId: string, text: string): Promise<WriteResult<TaskCommentResult>>
  /**
   * `POST /commander/tasks/:id/continue` — 看板卡片快捷继续派发：只写批注并通知指挥官，不改状态/轮次。
   * 响应是 taskSummary（缺关键词/时间等投影字段），这里只合并 pendingContinue 并补一次快照，不整行覆盖。
   */
  continueTask(taskId: string, comment?: string): Promise<WriteResult<TaskView>>
  /** `POST /commander/tasks/:id/dependencies/:depId/unlock` — human-only 逐边改档（reset=恢复默认）。 */
  setDependencyUnlock(taskId: string, dependencyId: string, unlock: 'done' | 'report', options?: { reset?: boolean }): Promise<WriteResult<TaskView>>
  /** `POST /commander/tasks/:id/dependencies` — human-only 全量替换依赖（补/删边；开工后也可用，只影响下一次派发）。 */
  setTaskDependencies(taskId: string, dependsOn: readonly string[], options?: { reason?: string }): Promise<WriteResult<TaskView>>
  /** `GET /commander/archive?limit=&cursor=&q=&status=&workspaceId=&from=&to=` — trash list. */
  loadArchive(query?: ArchiveQuery): Promise<WriteResult<ArchiveListResult>>
  /** R1：`POST /commander/rotation` — 手动/立即换任（force=true 跳过周期与活动判定）。 */
  rotateCommander(force?: boolean): Promise<WriteResult<RotationResult>>
  clearNotice(): void
  /** 浮窗拖动结束后保存归一化位置（null = 回到默认角落）；本地先动，Host 失败只提示不阻塞。 */
  saveEntryPos(position: EntryPosition | null): Promise<void>
}

/** The mutable parts of the view that do not come from a snapshot. */
type Extra = Pick<CommanderView, 'sending' | 'notice' | 'config' | 'configLoaded'>

/** Create the commander store; call `start()` inside the plugin effect. */
export function createCommanderStore(options: CommanderStoreOptions = {}): CommanderStore {
  const baseUrl = options.baseUrl ?? ''
  const clientRole = options.clientRole ?? 'main'
  const listeners = new Set<() => void>()
  const eventListeners = new Set<(event: string, data: Record<string, unknown>) => void>()
  let state = createInitialState()
  let extra: Extra = { sending: false, notice: null, config: null, configLoaded: false }
  let view: CommanderView = { ...state, ...extra }
  let disposed = false
  let started = false
  let eventSource: EventSource | null = null
  let openTimer: ReturnType<typeof setTimeout> | undefined
  let pollTimer: ReturnType<typeof setInterval> | undefined
  let pollBusy = false
  let pollFailures = 0
  let refreshController: AbortController | undefined
  let lastStreamAttemptAt = 0
  let idleTimer: ReturnType<typeof setInterval> | undefined

  function notify(): void {
    view = { ...state, ...extra }
    for (const listener of listeners) listener()
  }

  function publish(nextState: CommanderState, nextExtra?: Partial<Extra>): void {
    state = nextState
    if (nextExtra !== undefined) extra = { ...extra, ...nextExtra }
    notify()
  }

  function patchState(patch: Partial<CommanderState>): void {
    publish({ ...state, ...patch })
  }

  function notice(kind: CommanderNotice['kind'], text: string, failure?: ApiFailure): void {
    extra = {
      ...extra,
      notice: {
        kind,
        text,
        ...(failure?.code === undefined ? {} : { code: failure.code }),
        ...(failure?.field === undefined ? {} : { field: failure.field }),
      },
    }
    notify()
  }

  /**
   * Apply a snapshot but keep optimistic rows still waiting for their Host echo.
   * A snapshot can race a `POST /commander/message`; dropping the pending row
   * would make the just-sent text flicker out of the transcript.
   */
  function applySnapshotKeepingPending(next: CommanderState, snapshot: Parameters<typeof applySnapshot>[1]): CommanderState {
    const base = applySnapshot(next, snapshot)
    const echoed = new Set((snapshot.messages ?? []).map(message => message.messageId))
    const pending = next.messages.filter(message => message.pending === true && !echoed.has(message.id))
    if (pending.length === 0) return base
    return { ...base, messages: mergeMessages(base.messages, pending) }
  }

  // -- snapshot refresh -----------------------------------------------------

  async function refresh(surface?: 'board'): Promise<void> {
    if (disposed) return
    refreshController?.abort()
    const controller = new AbortController()
    refreshController = controller
    const result = await fetchSnapshot(baseUrl, controller.signal, surface)
    if (disposed || result.ok === false) return
    publish(applySnapshotKeepingPending(state, result.data))
  }

  // -- SSE ------------------------------------------------------------------

  function hasSSE(): boolean {
    return typeof EventSource !== 'undefined'
  }

  function startStream(): void {
    if (disposed) return
    if (!hasSSE()) {
      startPolling()
      return
    }
    stopStream()
    lastStreamAttemptAt = Date.now()
    patchState({ connection: 'connecting' })
    let source: EventSource
    try {
      source = new EventSource(commanderStreamUrl(baseUrl, clientRole))
    } catch {
      startPolling()
      return
    }
    eventSource = source
    let sawFrame = false
    const names = [
      'snapshot', 'commander.message', 'commander.status', 'heartbeat', 'binding.updated',
      'task.updated', 'tasks.changed', 'dispatch.updated', 'capability.applied', 'rotation.updated', 'commander.config', 'board.read.updated', 'bye',
      // 窗口页专用：复用这一条 SSE，避免每个 bubble/ball/panel 再开一条。
      'native.approval', 'native.approval.resolved', 'native.question', 'native.question.resolved',
      // 跨窗口「打开会话」：主窗口 Client 收到后调用 uiWorkspace.openSession。
      'native.open-session',
    ]
    const onFrame = (name: string) => (event: Event): void => {
      if (disposed || eventSource !== source) return
      sawFrame = true
      clearOpenTimer()
      pollFailures = 0
      stopPolling()
      const messageEvent = event as MessageEvent<string>
      const frame: SSEFrame = {
        event: name,
        data: typeof messageEvent.data === 'string' ? messageEvent.data : '',
        ...(typeof messageEvent.lastEventId === 'string' && messageEvent.lastEventId !== ''
          ? { id: messageEvent.lastEventId }
          : {}),
      }
      const previousGeneration = state.rotation?.generation
      const next = applyEvent(state, frame)
      if (eventListeners.size > 0) {
        const payload = parseFrameData(frame.data)
        if (payload !== undefined) {
          for (const listener of [...eventListeners]) {
            try { listener(name, payload) } catch { /* 一个订阅者异常不阻断状态机 */ }
          }
        }
      }
      // R1：交接完成时给面板一条系统提示（不重复渲染简报）。
      if (
        name === 'rotation.updated' &&
        next.rotation !== null &&
        next.rotation.rotating === false &&
        typeof previousGeneration === 'number' &&
        next.rotation.generation > previousGeneration
      ) {
        notice('ok', `已换任到第 ${next.rotation.generation} 任`)
      }
      // R1 扩展：定时任务跟随失败时，换代/绑定提示后追加一条 warn（不新增表/看板列）。
      if (name === 'rotation.updated' || name === 'binding.updated') {
        const failed = scheduleMigrationFailureCount(frame.data)
        if (failed > 0) {
          notice('warn', scheduleMigrationWarning(failed))
        }
      }
      if (name === 'bye') {
        stopStream()
        publish({ ...next, connection: 'reconnecting' })
        startPolling()
        return
      }
      publish({ ...next, connection: 'live' })
    }
    for (const name of names) source.addEventListener(name, onFrame(name))
    source.addEventListener('error', () => {
      if (disposed || eventSource !== source) return
      const readyState: number = source.readyState
      if (readyState === 2 /* EventSource.CLOSED */) {
        stopStream()
        startPolling()
        return
      }
      // The browser retries by itself; refresh the snapshot now so a reconnect
      // does not depend on Last-Event-ID replay (implementation-plan §8.4).
      patchState({ connection: 'reconnecting' })
      void refresh()
    })
    openTimer = setTimeout(() => {
      if (disposed || sawFrame || eventSource !== source) return
      stopStream()
      startPolling()
    }, SSE_OPEN_TIMEOUT_MS)
  }

  function checkStreamIdle(): void {
    if (disposed || eventSource === null) return
    if (Date.now() - state.lastEventAt <= SSE_IDLE_TIMEOUT_MS) return
    // 浏览器对半开连接不报错也不重连：关掉流、切轮询（轮询的 snapshot 会带回最新 pending/messages）。
    stopStream()
    startPolling()
  }

  function stopStream(): void {
    clearOpenTimer()
    if (eventSource !== null) {
      try {
        eventSource.close()
      } catch {
        // Closing an already-failed EventSource is harmless.
      }
      eventSource = null
    }
  }

  function clearOpenTimer(): void {
    if (openTimer !== undefined) {
      clearTimeout(openTimer)
      openTimer = undefined
    }
  }

  // -- polling degradation --------------------------------------------------

  function startPolling(): void {
    if (disposed || pollTimer !== undefined) return
    patchState({ connection: 'polling' })
    pollTimer = setInterval(() => { void pollOnce() }, POLL_INTERVAL_MS)
    void pollOnce()
  }

  function stopPolling(): void {
    if (pollTimer === undefined) return
    clearInterval(pollTimer)
    pollTimer = undefined
  }

  async function pollOnce(): Promise<void> {
    if (disposed || pollBusy) return
    pollBusy = true
    try {
      const result = await fetchSnapshot(baseUrl)
      if (disposed) return
      if (result.ok === false) {
        pollFailures += 1
        if (pollFailures >= POLL_FAILURES_BEFORE_OFFLINE) patchState({ connection: 'offline' })
        return
      }
      pollFailures = 0
      publish({ ...applySnapshotKeepingPending(state, result.data), connection: 'polling' })
      // A healthy HTTP read is a good moment to retry the stream.
      if (hasSSE() && eventSource === null && Date.now() - lastStreamAttemptAt >= SSE_RETRY_INTERVAL_MS) startStream()
    } finally {
      pollBusy = false
    }
  }

  // -- actions --------------------------------------------------------------

  async function send(text: string): Promise<SendResult> {
    const trimmed = text.trim()
    if (trimmed === '') {
      return { ok: false, failure: { ok: false, code: 'invalid_request', message: '消息不能为空', field: 'text' } }
    }
    if (trimmed.length > MESSAGE_MAX_CHARS) {
      return {
        ok: false,
        failure: { ok: false, code: 'invalid_request', message: `消息超过 ${MESSAGE_MAX_CHARS} 字符上限`, field: 'text' },
      }
    }
    const requestId = newRequestId('msg')
    const optimistic: ChatMessage = {
      id: requestId,
      role: 'user',
      text: trimmed,
      at: Date.now(),
      order: nextLocalOrder(),
      pending: true,
    }
    publish(
      { ...state, messages: mergeMessages(state.messages, [optimistic]) },
      { sending: true, notice: null },
    )

    const controller = new AbortController()
    const timer = setTimeout(() => { controller.abort() }, SEND_TIMEOUT_MS)
    let result: Awaited<ReturnType<typeof postMessage>>
    try {
      result = await postMessage(baseUrl, trimmed, requestId, controller.signal)
    } finally {
      clearTimeout(timer)
    }
    if (disposed) return { ok: false, failure: { ok: false, code: 'internal', message: '面板已关闭' } }
    if (result.ok) {
      // The Host echoed it (SSE) or already holds it (snapshot); the optimistic
      // row keeps its id (= requestId) and simply stops reading as pending.
      publish({
        ...state,
        messages: state.messages.map(message => (message.id === requestId ? { ...message, pending: false } : message)),
      }, { sending: false })
      return {
        ok: true,
        messageId: typeof result.data.messageId === 'string' ? result.data.messageId : requestId,
        ...(typeof result.data.sessionId === 'string' ? { sessionId: result.data.sessionId } : {}),
        ...(result.data.queued === true ? { queued: true } : {}),
        ...(result.data.busy === true ? { busy: true } : {}),
      }
    }

    // The Host route is the only send channel (M0 contract patch §1.3). A 404/405
    // means the installed Host half predates the route: there is no Client-side
    // direct-prompt fallback (Lead ruling H3) — surface an upgrade error instead.
    if (result.status === 404 || result.status === 405) {
      const mismatch: ApiFailure = {
        ok: false,
        code: 'route_missing',
        message: 'Host/插件版本不匹配，请升级 dsh-commander 后重启 DSH',
      }
      removeMessage(requestId)
      publish(state, { sending: false })
      notice('error', mismatch.message, mismatch)
      return { ok: false, failure: mismatch }
    }

    removeMessage(requestId)
    publish(state, { sending: false })
    notice('error', result.failure.message, result.failure)
    return { ok: false, failure: result.failure }
  }

  async function sendInjection(injection: MessageInjection, text: string): Promise<SendResult> {
    const trimmed = text.trim()
    if (trimmed === '') {
      return { ok: false, failure: { ok: false, code: 'invalid_request', message: '消息不能为空', field: 'text' } }
    }
    if (trimmed.length > MESSAGE_MAX_CHARS) {
      return {
        ok: false,
        failure: { ok: false, code: 'invalid_request', message: `消息超过 ${MESSAGE_MAX_CHARS} 字符上限`, field: 'text' },
      }
    }
    // 不写乐观消息：注入在 DSH 主对话里是上下文卡，面板也不应出现用户气泡。
    const requestId = newRequestId('inj')
    const controller = new AbortController()
    const timer = setTimeout(() => { controller.abort() }, SEND_TIMEOUT_MS)
    let result: Awaited<ReturnType<typeof postMessage>>
    try {
      result = await postMessage(baseUrl, trimmed, requestId, controller.signal, injection)
    } finally {
      clearTimeout(timer)
    }
    if (disposed) return { ok: false, failure: { ok: false, code: 'internal', message: '面板已关闭' } }
    if (result.ok) {
      return {
        ok: true,
        messageId: typeof result.data.messageId === 'string' ? result.data.messageId : requestId,
        ...(typeof result.data.sessionId === 'string' ? { sessionId: result.data.sessionId } : {}),
        ...(result.data.queued === true ? { queued: true } : {}),
        ...(result.data.busy === true ? { busy: true } : {}),
      }
    }
    if (result.status === 404 || result.status === 405) {
      const mismatch: ApiFailure = {
        ok: false,
        code: 'route_missing',
        message: 'Host/插件版本不匹配，请升级 dsh-commander 后重启 DSH',
      }
      notice('error', mismatch.message, mismatch)
      return { ok: false, failure: mismatch }
    }
    notice('error', result.failure.message, result.failure)
    return { ok: false, failure: result.failure }
  }

  function nextLocalOrder(): number {
    const orders = state.messages.map(message => message.order)
    return orders.length === 0 ? 1 : Math.max(...orders) + 1
  }

  function removeMessage(id: string): void {
    const remaining = state.messages.filter(message => message.id !== id)
    if (remaining.length !== state.messages.length) publish({ ...state, messages: remaining })
  }

  async function saveConfig(patch: ConfigPatch): Promise<WriteResult<ConfigView>> {
    const result = await putConfig(baseUrl, patch)
    if (result.ok === false) {
      notice('error', result.failure.message, result.failure)
      return result
    }
    extra = { ...extra, config: { ...(extra.config ?? {}), ...result.data } }
    publish({ ...state, ui: mergeUiConfig(state.ui, result.data) })
    notice('ok', '设置已保存')
    return result
  }

  async function saveWorkspaces(rows: readonly WorkspacePatch[]): Promise<WriteResult<WorkspaceView[]>> {
    const result = await putWorkspaces(baseUrl, rows)
    if (result.ok === false) {
      notice('error', result.failure.message, result.failure)
      return result
    }
    if (result.data.length > 0) publish({ ...state, workspaces: result.data })
    notice('ok', '工作区配置已保存')
    return result
  }

  async function bind(request: BindingRequest): Promise<WriteResult<{ binding?: unknown; commanderStatus?: string; scheduleMigration?: ScheduleMigrationView }>> {
    const result = await postBinding(baseUrl, request)
    if (result.ok === false) {
      notice('error', result.failure.message, result.failure)
      return result
    }
    await refresh()
    const failed = result.data.scheduleMigration?.failed.length ?? 0
    if (failed > 0) notice('warn', `指挥官会话已绑定；${scheduleMigrationWarning(failed)}`)
    else notice('ok', '指挥官会话已绑定')
    return result
  }

  async function loadConfig(): Promise<void> {
    const result = await requestJson<Record<string, unknown>>(apiUrl(baseUrl, '/commander/config'))
    if (disposed) return
    if (result.ok === false) {
      // M0 contract patch has no GET route yet; treat it as "unknown, keep the
      // form defaults" instead of an error the user must see.
      extra = { ...extra, configLoaded: true }
      notify()
      return
    }
    const payload = result.data
    const config = (payload.config ?? payload) as ConfigView
    extra = { ...extra, config, configLoaded: true }
    publish({ ...state, ui: mergeUiConfig(state.ui, config) })
  }

  async function testJev(options: JevTestOptions = {}): Promise<WriteResult<JevTestResult>> {
    const result = await postJevTest(baseUrl, options)
    if (result.ok === false) {
      notice('error', result.failure.message, result.failure)
      return result
    }
    notice('ok', 'Jev 连接测试完成')
    return result
  }

  async function listSessions(workspaceId: string, signal?: AbortSignal): Promise<WriteResult<SessionListResult>> {
    return fetchSessions(baseUrl, workspaceId, signal)
  }

  async function getTaskDetail(taskId: string): Promise<WriteResult<TaskDetailView>> {
    return fetchTaskDetail(baseUrl, taskId)
  }

  /** Apply the optimistic board field locally; returns the previous snapshot row. */
  function applyBoardFieldLocally(taskId: string, patch: BoardPatchRequest): TaskView | undefined {
    const before = state.tasks.find(task => task.id === taskId)
    if (before === undefined) return undefined
    const updated: TaskView = {
      ...before,
      ...(patch.field === 'priority' ? { priority: patch.value } : {}),
      ...(patch.field === 'title' ? { title: patch.value } : {}),
      updatedAt: Date.now(),
    }
    if (patch.field === 'requirement') {
      // 空串 = 清空归属：删掉字段，与「未设置」同义。
      if (patch.value.trim() === '') delete updated.requirement
      else updated.requirement = patch.value
    }
    publish({ ...state, tasks: upsertTask(state.tasks, updated) })
    return before
  }

  function rollbackBoardField(before: TaskView | undefined): void {
    if (before === undefined) return
    publish({ ...state, tasks: upsertTask(state.tasks, before) })
  }

  async function patchBoardTask(taskId: string, patch: BoardPatchRequest): Promise<WriteResult<BoardPatchResult>> {
    // Optimistic update first; the Host is the authority and may still reject it.
    const before = applyBoardFieldLocally(taskId, patch)
    const result = await requestBoardPatch(baseUrl, taskId, patch)
    if (result.ok === false) {
      rollbackBoardField(before)
      const failure = result.status === 404 || result.status === 405
        ? { ok: false as const, code: 'route_missing', message: '看板接口不可用（请升级 dsh-commander Host 后重试）' }
        : result.failure
      notice('error', failure.message, failure)
      return { ok: false, failure }
    }
    if (result.data.task !== undefined) {
      publish({ ...state, tasks: upsertTask(state.tasks, result.data.task) })
    }
    return { ok: true, data: result.data }
  }

  async function markBoardTaskRead(taskId: string): Promise<WriteResult<{ boardRead: BoardReadMap; rev?: number }>> {
    const before = state.boardRead
    if (before === undefined) return { ok: true, data: { boardRead: {} } }
    const task = state.tasks.find(row => row.id === taskId)
    const optimistic = task === undefined ? before : markBoardTaskSeen(before, task, Date.now())
    if (optimistic !== before) publish({ ...state, boardRead: optimistic })
    const result = await requestMarkBoardTaskRead(baseUrl, taskId)
    if (result.ok === false) {
      // 失败回滚：仅当期间没有收到更新的 Host 已读表（SSE）时才回滚。
      if (optimistic !== before && state.boardRead === optimistic) publish({ ...state, boardRead: before })
      return result
    }
    // 响应可能晚于同内容的 SSE 广播：用 rev 防止旧响应覆盖更新的状态。
    if (result.data.rev === undefined || result.data.rev >= state.rev) {
      publish({ ...state, boardRead: result.data.boardRead })
    }
    return { ok: true, data: result.data }
  }

  async function archiveTask(taskId: string): Promise<WriteResult<TaskView>> {
    const result = await requestArchiveTask(baseUrl, taskId)
    if (result.ok === false) {
      const failure = result.status === 404 || result.status === 405
        ? { ok: false as const, code: 'route_missing', message: '归档接口不可用（请升级 dsh-commander Host 后重试）' }
        : result.failure
      notice('error', failure.message, failure)
      return { ok: false, failure }
    }
    publish({ ...state, tasks: state.tasks.filter(task => task.id !== taskId) })
    notice('ok', '任务已归档')
    return { ok: true, data: result.data }
  }

  async function restoreTask(taskId: string, from?: 'archived' | 'cancelled'): Promise<WriteResult<TaskView>> {
    const result = await requestRestoreTask(baseUrl, taskId)
    if (result.ok === false) {
      const failure = result.status === 404 || result.status === 405
        ? { ok: false as const, code: 'route_missing', message: '恢复接口不可用（请升级 dsh-commander Host 后重试）' }
        : result.failure
      notice('error', failure.message, failure)
      return { ok: false, failure }
    }
    // 恢复 = 离开回收站回到活跃看板：本地立即同步计数与卡片，随后 Host 的 tasks.changed 用权威计数覆盖。
    let counts = state.counts
    const restoredStatus = result.data.status
    if (from !== undefined && restoredStatus !== undefined) {
      const listed = counts[from]
      if (typeof listed === 'number') {
        counts = {
          ...counts,
          [from]: Math.max(0, listed - 1),
          [restoredStatus]: (counts[restoredStatus] ?? 0) + 1,
        }
      }
    }
    publish({ ...state, counts, tasks: upsertTask(state.tasks, result.data) })
    notice('ok', `任务已从回收站恢复为 ${restoredStatus ?? 'draft'}`)
    return { ok: true, data: result.data }
  }

  async function loadArchive(query: ArchiveQuery = {}): Promise<WriteResult<ArchiveListResult>> {
    return fetchArchive(baseUrl, query)
  }

  async function acceptTask(taskId: string, note?: string): Promise<WriteResult<TaskView>> {
    const result = await requestAcceptTask(baseUrl, taskId, note)
    if (result.ok === false) {
      const failure = result.status === 404 || result.status === 405
        ? { ok: false as const, code: 'route_missing', message: '验收接口不可用（请升级 dsh-commander Host 后重试）' }
        : result.failure
      notice('error', failure.message, failure)
      return { ok: false, failure }
    }
    publish({ ...state, tasks: upsertTask(state.tasks, result.data) })
    notice('ok', '验收通过，任务已置为 done')
    return { ok: true, data: result.data }
  }

  async function cancelTask(taskId: string): Promise<WriteResult<TaskView>> {
    const result = await requestCancelTask(baseUrl, taskId)
    if (result.ok === false) {
      notice('error', result.failure.message, result.failure)
      return result
    }
    // 取消 = 进入回收站：立即从活跃任务列表移除（不依赖 SSE 回推）；队列/状态计数同步扣减，
    // 随后 Host 的 tasks.changed 会用全域权威计数覆盖，避免等待轮询才消失。
    const previous = state.tasks.find(task => task.id === taskId)
    let counts = state.counts
    const previousStatus = previous?.status
    if (previousStatus !== undefined && previousStatus !== 'cancelled' && previousStatus !== 'archived') {
      const listed = counts[previousStatus]
      if (typeof listed === 'number') {
        counts = {
          ...counts,
          [previousStatus]: Math.max(0, listed - 1),
          cancelled: (counts.cancelled ?? 0) + 1,
        }
      }
    }
    publish({ ...state, counts, tasks: state.tasks.filter(task => task.id !== taskId) })
    notice('ok', '任务已取消')
    return { ok: true, data: result.data }
  }

  async function pauseTask(taskId: string): Promise<WriteResult<TaskView>> {
    const result = await requestPauseTask(baseUrl, taskId)
    if (result.ok === false) {
      notice('error', result.failure.message, result.failure)
      return result
    }
    publish({ ...state, tasks: upsertTask(state.tasks, result.data) })
    notice('ok', '任务已暂停，工作会话已停止')
    return { ok: true, data: result.data }
  }

  /** 补投回报：只重投最后一轮 [session-reply]，任务状态仍由指挥官 report 收尾。 */
  async function repairTaskReply(taskId: string): Promise<WriteResult<RepairReplyResult>> {
    const result = await requestRepairTaskReply(baseUrl, taskId)
    if (result.ok === false) {
      const failure = result.status === 404 || result.status === 405
        ? { ok: false as const, code: 'route_missing', message: '补投接口不可用（请升级 dsh-commander Host 后重试）' }
        : result.failure
      notice('error', failure.message, failure)
      return { ok: false, failure }
    }
    if (result.data.duplicate === true) notice('ok', '该轮完成回报已投递过，无需重复补投')
    else notice('ok', '已补投完成回报，等待指挥官整理验收')
    return { ok: true, data: result.data }
  }

  async function rotateCommander(force = false): Promise<WriteResult<RotationResult>> {
    const result = await postRotation(baseUrl, force)
    if (result.ok === false) {
      notice('error', result.failure.message, result.failure)
      return result
    }
    await refresh()
    if (result.data.rotated) {
      const failed = result.data.scheduleMigration?.failed.length ?? 0
      if (failed > 0) notice('warn', `已换任到第 ${result.data.generation ?? ''} 任；${scheduleMigrationWarning(failed)}`)
      else notice('ok', `已换任到第 ${result.data.generation ?? ''} 任`)
    }
    else if (result.data.reason === 'no_activity') notice('ok', '本任没有活动，未换任')
    else notice('ok', '还没到轮换时间')
    return { ok: true, data: result.data as RotationResult }
  }

  async function setDependencyUnlock(
    taskId: string,
    dependencyId: string,
    unlock: 'done' | 'report',
    options: { reset?: boolean } = {},
  ): Promise<WriteResult<TaskView>> {
    const current = state.tasks.find(task => task.id === taskId)
    const result = await requestSetDependencyUnlock(baseUrl, taskId, dependencyId, unlock, {
      ...(typeof current?.version === 'number' ? { expectedRevision: current.version } : {}),
      ...(options.reset === true ? { reset: true } : {}),
    })
    if (result.ok === false) {
      const failure = result.status === 404 || result.status === 405
        ? { ok: false as const, code: 'route_missing', message: '依赖档位接口不可用（请升级 dsh-commander Host 后重试）' }
        : result.failure
      notice('error', failure.message, failure)
      return { ok: false, failure }
    }
    // 不在客户端拼整行：响应是 taskSummary，SSE 的 task.updated 会带 dependencyEdges 更新卡片。
    return { ok: true, data: result.data }
  }

  async function setTaskDependencies(
    taskId: string,
    dependsOn: readonly string[],
    options: { reason?: string } = {},
  ): Promise<WriteResult<TaskView>> {
    const current = state.tasks.find(task => task.id === taskId)
    const result = await requestSetTaskDependencies(baseUrl, taskId, dependsOn, {
      ...(typeof current?.version === 'number' ? { expectedRevision: current.version } : {}),
      ...(options.reason !== undefined ? { reason: options.reason } : {}),
    })
    if (result.ok === false) {
      const failure = result.status === 404 || result.status === 405
        ? { ok: false as const, code: 'route_missing', message: '依赖编辑接口不可用（请升级 dsh-commander Host 后重试）' }
        : result.failure
      notice('error', failure.message, failure)
      return { ok: false, failure }
    }
    // 不在客户端拼整行：响应是 taskSummary，SSE 的 task.updated 会带 dependencyEdges 更新卡片。
    return { ok: true, data: result.data }
  }

  async function reworkTask(taskId: string, comment?: string): Promise<WriteResult<TaskView>> {
    const result = await requestReworkTask(baseUrl, taskId, comment)
    if (result.ok === false) {
      notice('error', result.failure.message, result.failure)
      return result
    }
    publish({ ...state, tasks: upsertTask(state.tasks, result.data) })
    notice('ok', '已通知指挥官继续派发')
    return { ok: true, data: result.data }
  }

  async function continueTask(taskId: string, comment?: string): Promise<WriteResult<TaskView>> {
    const result = await requestReworkTask(baseUrl, taskId, comment)
    if (result.ok === false) {
      notice('error', result.failure.message, result.failure)
      return result
    }
    const previous = state.tasks.find(task => task.id === taskId)
    const merged: TaskView = previous === undefined
      ? { ...result.data, pendingContinue: true }
      : {
          ...previous,
          pendingContinue: true,
          ...(result.data.updatedAt === undefined ? {} : { updatedAt: result.data.updatedAt }),
        }
    publish({ ...state, tasks: upsertTask(state.tasks, merged) })
    notice('ok', '已通知指挥官继续派发')
    // taskSummary 响应不含 rounds/conclusionTags 等投影；用一次快照对齐（SSE task.updated 也会到）。
    void refresh()
    return { ok: true, data: merged }
  }

  async function commentTask(taskId: string, text: string): Promise<WriteResult<TaskCommentResult>> {
    const result = await requestTaskComment(baseUrl, taskId, text)
    if (result.ok === false) {
      notice('error', result.failure.message, result.failure)
      return result
    }
    // 评论写 TaskRecord.comments 并推进 updatedAt；快照 SSE 与详情重拉都会看到。
    void refresh()
    return result
  }

  function clearNotice(): void {
    if (extra.notice === null) return
    extra = { ...extra, notice: null }
    notify()
  }

  async function saveEntryPos(position: EntryPosition | null): Promise<void> {
    // 乐观：先让浮窗停在松手的位置，再写 Host；失败时保留本地位置并提示一次。
    publish({ ...state, ui: { ...state.ui, entryPos: position } })
    const result = await putConfig(baseUrl, { ui: { entryPos: position } })
    if (disposed) return
    if (result.ok === false) {
      notice('error', result.failure.message, result.failure)
      return
    }
    extra = { ...extra, config: { ...(extra.config ?? {}), ...result.data } }
    publish({ ...state, ui: mergeUiConfig(state.ui, result.data) })
  }

  // -- lifecycle ------------------------------------------------------------

  function start(): void {
    if (started || disposed) return
    started = true
    patchState({ connection: 'connecting' })
    void refresh()
    startStream()
    idleTimer = setInterval(checkStreamIdle, SSE_IDLE_CHECK_MS)
    // 首屏就要知道浮窗是否启用/上次拖到哪（配置 GET 是只读加法路由，失败按默认值继续）。
    void loadConfig()
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    stopStream()
    stopPolling()
    if (idleTimer !== undefined) clearInterval(idleTimer)
    idleTimer = undefined
    refreshController?.abort()
    refreshController = undefined
    listeners.clear()
    eventListeners.clear()
  }

  return {
    getSnapshot: () => view,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    onEvent: (listener) => {
      eventListeners.add(listener)
      return () => { eventListeners.delete(listener) }
    },
    start,
    dispose,
    refresh,
    send,
    sendInjection,
    saveConfig,
    saveWorkspaces,
    bind,
    loadConfig,
    testJev,
    listSessions,
    getTaskDetail,
    patchBoardTask,
    markBoardTaskRead,
    archiveTask,
    restoreTask,
    loadArchive,
    acceptTask,
    cancelTask,
    pauseTask,
    repairTaskReply,
    reworkTask,
    commentTask,
    continueTask,
    setDependencyUnlock,
    setTaskDependencies,
    rotateCommander,
    clearNotice,
    saveEntryPos,
  }
}

/** Human-readable connection label for the panel footer. */
export function connectionLabel(phase: ConnectionPhase): string {
  switch (phase) {
    case 'live':
      return '实时同步'
    case 'polling':
      return '轮询同步'
    case 'reconnecting':
      return '重连中'
    case 'offline':
      return '离线'
    case 'connecting':
      return '连接中'
    default:
      return '未连接'
  }
}

/** Map a failed write's error code onto the guidance copy the panel shows. */
export function failureGuidance(code: string | undefined): string {
  switch (code) {
    case 'binding_required':
      return '尚未绑定指挥官，请到「设置 → 指挥官」完成绑定'
    case 'binding_broken':
      return '绑定会话已失效，请重新绑定'
    case 'prompt_failed':
      return '指挥官暂时无法接收消息，请重试'
    case 'route_missing':
      return 'Host/插件版本不匹配，请升级 dsh-commander 后重启 DSH'
    case 'network_error':
      return '无法连接指挥官服务，请检查 DSH 是否在运行'
    default:
      return ''
  }
}

export { normalizeFailure }
