/**
 * dsh-commander Host 组合根（M0）。
 *
 * 职责边界（implementation-plan.md §3）：只装配 domain/store/binding/api/sse/订阅，不含业务逻辑；
 * 启动期**不建会话、不 resume、不 prompt**（绑定与首条消息由用户动作触发）；
 * capabilityPanel 是软依赖（ctx.get，缺失不阻塞启动）。
 *
 * 装配顺序（implementation-plan §3.1 固定）：
 *   storageDomain.open → store → config 默认 → binding → api/SSE → session/event 订阅
 */
import { resolveCommanderConfigSpec, resolveCommanderDomainSpec } from './domain.ts'
import { resolveInjectionMaxChars } from './config.ts'
import { fileURLToPath } from 'node:url'
import { mkdtempSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createSqliteStores, createStores } from './store/index.ts'
import { CommanderDatabase } from './store/sqlite/db.ts'
import { ensureJsonMigration } from './store/sqlite/migrate.ts'
import { createBindingService } from './session/binding.ts'
import { createDeliverer } from './session/deliver.ts'
import { buildInjectionPreviewTitle, buildTaskReplyPreviewTitle } from './session/preview-title.ts'
import { createBoardService } from './board/service.ts'
import { createTurnReplyInjector } from './trigger/injection.ts'
import { createTaskActions } from './tasks/actions.ts'
import { createTaskCommentService } from './tasks/comments.ts'
import { createTaskStatusNotices } from './tasks/status-notices.ts'
import { createTaskDependencyNotices } from './tasks/dependency-notices.ts'
import { createDependencyNotifier } from './tasks/notifications.ts'
import { createMessageRing } from './session/messages.ts'
import { backfillCommanderMessages, subscribeCommanderEvents, type CommanderStatusState } from './session/commander-events.ts'
import { readSessionEvents, readSessionHeaders, readSessionTitles, readSessionsByIds } from './session/session-records.ts'
import { createSseHub } from './api/sse.ts'
import { buildTaskView, type TaskView } from './api/state.ts'
import { workspaceNameOfTaskSync } from './workspace-names.ts'
import { resolvePanel } from './api/panel.ts'
import { createCommanderApi, registerCommanderApi } from './api/server.ts'
import { createMaterialAssets } from './api/material-assets.ts'
import { createSessionImages } from './api/session-images.ts'
import { createDispatchService } from './dispatch/service.ts'
import { createSessionPrewarm } from './session/prewarm.ts'
import { readSessionTitlesCached, sessionContentMetrics } from './session/session-content.ts'
import { createDispatchTimeoutNotifier, type DispatchTimeoutNotifier } from './dispatch/timeout.ts'
import type { DependencyNotifier } from './tasks/notifications.ts'
import { agentSessionIdOf, createCommanderTools } from './tools/index.ts'
import { createWorkStatusTracker } from './trigger/status.ts'
import { createTaskRuntimeTracker, type TaskRuntimeTracker } from './query/task-runtime.ts'
import { createSessionContextTracker } from './query/session-context.ts'
import { createSessionModelTracker } from './query/session-model.ts'
import { createSessionMembersTracker } from './query/session-members.ts'
import { createTaskIndex } from './query/task-index.ts'
import { createTaskBroadcastScheduler, resolveTaskBroadcastWindowMs } from './query/task-broadcast-scheduler.ts'
import { resolveTaskSessionState, type TaskSessionState } from './query/session-state.ts'
import { createWorkTimelineReader, showsWorkTimeline } from './work-timeline.ts'
import type { WorkTimelineView } from './work-timeline.ts'
import { backfillStatusEnteredAt } from './tasks/status-entered.ts'
import { buildTaskRoundsSummary } from './query/task-rounds.ts'
import { createRoundAnchorRecorder } from './tasks/round-anchors.ts'
import { createSessionReconciler } from './tasks/session-reconcile.ts'
import { createSessionStoppedNotifier, type SessionStoppedNotifier } from './tasks/session-stopped-notice.ts'
import { createRecoveryExhaustedNotifier, type RecoveryExhaustedNotifier } from './tasks/recovery-exhausted-notice.ts'
import { createRotationService } from './rotation/service.ts'
import { createRotationRedirector } from './rotation/redirect.ts'
import { setSessionToolAudit } from './rotation/tool-audit.ts'
import { migrateCommanderSchedules } from './schedule/migration.ts'
import { registerCommanderPromptSection } from './session/prompt.ts'
import { createShellSupervisor, resolveShellBinary } from './native/supervisor.ts'
import { createApprovalBridge, type ApprovalBridge } from './native/approval-bridge.ts'
import { resolveWorkspaceContext, type WorkspaceCandidate } from './native/session-context.ts'
import { createQuestionBridge, type QuestionBridge } from './native/question-bridge.ts'
import { createWindowPage } from './native/window-page.ts'
import { createOpenSessionChannel, focusDshMainWindow } from './native/open-session-channel.ts'
import type { AgentsService, CordisContext, DomainHandle, StorageDomainService, WebServerService, WorkspaceRegistryService } from './dsh-types.ts'
import type { TaskRecord } from './schema.ts'

export const name = 'commander'

/** M0 真正必需的服务：storageDomain（域 open）+ webServer（/commander/* 路由）。
 *  sessionController / sessions / workspaceRegistry / capabilityPanel 全部惰性软解析（缺失时对应功能降级，不阻塞启动）。 */
export const inject = ['storageDomain', 'webServer']

export const VERSION = '0.1.0'

export type CommanderPluginConfig = Record<string, never>

const loggerOf = (ctx: CordisContext) => ctx.logger ?? {}

/** Node test 进程按 storageDomain 实例隔离 SQLite；生产走 DSH_HOME。 */
const testSqlitePaths = new WeakMap<object, string>()
let testSqliteSeq = 0
function resolveSqlitePath(storageDomain: StorageDomainService, dshHome: string): string {
  const explicit = process.env.DSH_COMMANDER_SQLITE_PATH
  if (explicit !== undefined && explicit !== '') return explicit
  if (process.env.NODE_TEST_CONTEXT === undefined) return join(dshHome, 'storages', 'commander', 'commander.sqlite3')
  const key = storageDomain as unknown as object
  const existing = testSqlitePaths.get(key)
  if (existing !== undefined) return existing
  const dir = mkdtempSync(join(tmpdir(), `dsh-commander-sqlite-${process.pid}-${String(++testSqliteSeq)}-`))
  const path = join(dir, 'commander.sqlite3')
  testSqlitePaths.set(key, path)
  return path
}

/**
 * 插件入口。失败即抛清晰错误（不静默降级到内存）：
 * - 缺 storageDomain → 明确提示 profile 未配置 storageDomain 路由；
 * - domain open 失败 → 原样抛出（含 domain 名）。
 */
export async function apply(ctx: CordisContext, _config: CommanderPluginConfig = {}): Promise<void> {
  /** 启动时间线（health 只读回显；便于重启后区分「客户端 boot 慢」与「预热争抢」）。 */
  const bootTimeline = { applyStartedAt: Date.now(), readyAt: 0, firstRequestAt: 0, firstSseAt: 0 }
  /** 客户端首屏计时探针（内存；health 回显）。 */
  const clientTiming = { receivedAt: 0, payload: undefined as unknown }
  const logger = loggerOf(ctx)
  const storageDomain = ctx.get('storageDomain') as StorageDomainService | undefined
  if (storageDomain === undefined || typeof storageDomain.open !== 'function') {
    throw new Error('[commander] storageDomain service is unavailable: profile must route storageDomain (e.g. json backend). Refusing to fall back to in-memory storage.')
  }
  const webServer = ctx.get('webServer') as WebServerService | undefined
  if (webServer === undefined || typeof webServer.register !== 'function') {
    throw new Error('[commander] webServer service is unavailable: /commander/* routes cannot be registered.')
  }
  // 本机 origin：原生壳窗口 token 与跨插件本机路由（dsh-trace-inspect 工具审计）共用。
  const webOrigin = (process.env.DSH_WEB_URL
    ?? (webServer.getOrigin?.() ?? `http://127.0.0.1:${String(webServer.port ?? 3080)}`)).replace(/\/+$/, '')

  const testMode = process.env.NODE_TEST_CONTEXT !== undefined
  const dshHome = process.env.DSH_HOME ?? join(homedir(), '.dsh')
  const storageRoot = join(dshHome, 'storages')
  const sqlitePath = resolveSqlitePath(storageDomain, dshHome)
  // 测试模式不读 live JSON；每个 storageDomain 实例用自己的空 JSON 目录。
  const jsonDir = process.env.DSH_COMMANDER_JSON_DIR
    ?? (testMode ? join(dirname(sqlitePath), 'json') : join(storageRoot, 'commander'))
  const backupRoot = process.env.DSH_COMMANDER_BACKUP_ROOT
    ?? (testMode ? join(dirname(sqlitePath), 'backups') : join(storageRoot, 'commander-backups'))
  // 既有单测/集成用例仍用 fake storage 的 6 表 JSON 介质；只有显式 DSH_COMMANDER_STORE=sqlite
  // 才在测试里走 SQLite。生产没有这个开关，始终 SQLite。
  const useLegacyJson = testMode && process.env.DSH_COMMANDER_STORE !== 'sqlite'

  let domain: DomainHandle
  let stores: ReturnType<typeof createStores>
  let via = 'local'
  if (useLegacyJson) {
    const resolved = await resolveCommanderDomainSpec()
    const { spec } = resolved
    via = resolved.via
    domain = await storageDomain.open(spec)
    stores = createStores(domain)
    ctx.effect(() => () => {
      void domain.close()
    })
  } else {
    // 1) config 仍走 storageDomain 的 per-record JSON；业务表由 SQLite 承载。
    const resolved = await resolveCommanderConfigSpec()
    const { spec } = resolved
    via = resolved.via
    domain = await storageDomain.open(spec)
    let database: CommanderDatabase
    try {
      database = CommanderDatabase.open({
        path: sqlitePath,
        lock: process.env.DSH_COMMANDER_SQLITE_LOCK !== '0',
      })
    } catch (error) {
      void domain.close()
      throw error
    }
    try {
      // 1.1) 首次启动把旧 JSON 迁到 SQLite；pending 预迁移会在本次启动按最新 JSON 重跑并激活。
      const migration = await ensureJsonMigration({ db: database, jsonDir, backupRoot, logger })
      if (!migration.skipped) {
        logger.info?.(`[commander] SQLite migration ${JSON.stringify({
          counts: migration.counts,
          state: migration.state,
          backup: migration.backupDir ?? null,
          dbBackup: migration.dbBackup ?? null,
          durationMs: migration.durationMs,
        })}`)
      }
    } catch (error) {
      database.close()
      void domain.close()
      throw error
    }
    ctx.effect(() => () => {
      database.close()
      void domain.close()
    })
    stores = createSqliteStores(domain, database)
  }

  // 1.9) 任务变更广播内存索引（轻量依赖事实 + 增量 counts）：初始构建一次（不读时间线），之后随写入增量更新。
  const taskIndex = createTaskIndex(stores.tasks)
  taskIndex.sync()
  ctx.effect(() => () => taskIndex.dispose())

  // 2) store + config 默认（不建会话）
  const { initialized } = await stores.config.ensureInitialized()
  // 2.1) 存量任务回填列内排序键 statusEnteredAt（缺字段才写；不阻塞启动，投影侧另有近似兜底）。
  void backfillStatusEnteredAt(stores.tasks)
    .then((result) => {
      if (result.updated > 0 || result.failed > 0) {
        logger.info?.(`[commander] statusEnteredAt backfill ${JSON.stringify(result)}`)
      }
    })
    .catch((error: unknown) => {
      logger.warn?.(`[commander] statusEnteredAt backfill failed: ${String((error as Error)?.message ?? error)}`)
    })

  // 3) M1：dispatch 服务（全确认/内存决策）——先于 binding 创建，供 tools/onBound 使用
  /** 当前轮运行统计（SSE 步骤增量也要带 runtime；快照构建前会先水合）。 */
  let taskRuntime: TaskRuntimeTracker | undefined
  /**
   * 会话标题内存快照（sessionId → title）：`session/title` 事件（新会话自动标题、派发 pin、用户改名）
   * 与标题缓存命中时更新。整行 `task.updated` 必须带上它——否则 0.3.15 的整行覆盖会把快照里的标题
   * “省略”成 pending，看板只能等刷新/重连才拿到真实标题。
   */
  const sessionTitleMemo = new Map<string, string>()
  /** 只为未知会话尝试一次 cacheOnly 标题读取，避免每条 task.updated 都 stat 会话。 */
  const titleLookupAttempted = new Set<string>()

  /**
   * 任务变更下发（sse hub 创建后接线，见下方 createTaskBroadcastScheduler）：
   * 节流窗口内同一 taskId 只保留最新视图，窗口结束统一发；计数在每批末尾用索引 counts 发一次。
   */
  let scheduleTaskBroadcast: (taskId: string, view: TaskView) => void = () => {}

  const emitTaskChange = (task: TaskRecord, sessionState?: TaskSessionState, workTimelineOverride?: WorkTimelineView | null): void => {
    const runtime = task.status === 'running' ? taskRuntime?.get(task.id) : undefined
    const currentRuntime = runtime !== undefined && runtime.round === (task.round ?? 1) ? runtime : undefined
    const sessionId = task.primarySessionId
    const sessionContext = sessionId === undefined ? undefined : sessionContextTracker.get(sessionId)
    const sessionModel = sessionId === undefined ? undefined : sessionModelTracker.get(sessionId)
    const sessionMembers = sessionId === undefined ? undefined : sessionMembersTracker.get(sessionId)
    const sessionAgents = sessionId === undefined ? undefined : sessionMembersTracker.getAgents(sessionId)
    const title = sessionId === undefined ? undefined : sessionTitleMemo.get(sessionId)
    const workspaceName = workspaceNameOfTaskSync(task, stores)
    const workTimeline = workTimelineOverride === undefined
      ? workTimelineReader.readSync(task)
      : (workTimelineOverride ?? undefined)
    const rounds = task.status === 'review'
      ? buildTaskRoundsSummary(task, stores.dispatches.listByTask(task.id), sessionTitleMemo)
      : undefined
    // 轻量内存索引：不再为每条广播同步读全量 tasks.list()（含全部 timeline）两次。
    const view = buildTaskView(task, {
      lookup: (id) => taskIndex.lookup(id),
      tasks: taskIndex.all(),
      ...(workspaceName !== undefined ? { workspaceNames: new Map([[task.workspaceId, workspaceName]]) } : {}),
      ...(dispatchService.currentPending()?.taskId !== undefined ? { pendingDispatchTaskId: dispatchService.currentPending()?.taskId as string } : {}),
      ...(currentRuntime !== undefined ? { runtime: currentRuntime } : {}),
      ...(sessionContext !== undefined ? { sessionContext } : {}),
      ...(sessionModel !== undefined ? { sessionModel } : {}),
      ...(sessionMembers !== undefined ? { sessionMembers } : {}),
      ...(sessionAgents !== undefined ? { sessionAgents } : {}),
      ...(sessionState !== undefined ? { sessionState } : {}),
      ...(workTimeline !== undefined ? { workTimeline } : {}),
      ...(rounds !== undefined ? { rounds } : {}),
      ...(sessionId !== undefined && title !== undefined
        ? { sessionTitles: new Map([[sessionId, title]]), sessionTitleStates: new Map([[sessionId, 'ready' as const]]) }
        : {}),
    })
    scheduleTaskBroadcast(task.id, view)
    // 未知会话：异步试探一次标题缓存（不阻塞广播、不冷读），命中后补推一行。
    if (sessionId !== undefined && title === undefined && !titleLookupAttempted.has(sessionId)) {
      titleLookupAttempted.add(sessionId)
      void readSessionTitlesCached(ctx, [sessionId], { cacheOnly: true }).then((found) => {
        const foundTitle = found.get(sessionId)?.title.trim()
        if (foundTitle === undefined || foundTitle === '') return
        sessionTitleMemo.set(sessionId, foundTitle)
        const latest = stores.tasks.get(task.id)
        if (latest !== undefined) broadcastTaskChange(latest)
      }).catch(() => undefined)
    }
  }

  /** 任务变化统一推送：整行 `task.updated`（含当前标题、会话运行态）+ 当前 `tasks.changed` 计数。 */
  const broadcastTaskChange = (task: TaskRecord): void => {
    const relevant = task.status === 'running' || task.status === 'queued' || task.status === 'blocked'
    const sessionId = task.primarySessionId ?? ''
    if (!relevant || sessionId === '') {
      emitTaskChange(task)
      return
    }
    const runtime = task.status === 'running' ? taskRuntime?.get(task.id) : undefined
    const currentRuntime = runtime !== undefined && runtime.round === (task.round ?? 1) ? runtime : undefined
    if (task.status === 'running' && currentRuntime !== undefined) {
      emitTaskChange(task, { live: currentRuntime.sessionLive, running: currentRuntime.sessionRunning })
      return
    }
    // queued/blocked 没有 runtime（runtime 只属于 running）：异步查会话真实状态后再推整行。
    void resolveTaskSessionState({
      ctx,
      stores,
      task,
      ...(currentRuntime !== undefined ? { runtime: currentRuntime } : {}),
    }).then(async (state) => {
      const latest = stores.tasks.get(task.id) ?? task
      if (latest.status !== task.status || (latest.primarySessionId ?? '') !== sessionId || (latest.round ?? 1) !== (task.round ?? 1)) {
        broadcastTaskChange(latest)
        return
      }
      const workTimeline = await workTimelineReader.read(latest)
      emitTaskChange(latest, state, workTimeline ?? null)
    }).catch(async () => {
      const latest = stores.tasks.get(task.id) ?? task
      const workTimeline = await workTimelineReader.read(latest)
      emitTaskChange(latest, undefined, workTimeline ?? null)
    })
  }
  // 自动继续接管时作废待确认派发卡（dispatchService 在下方创建，晚绑定）。
  let invalidatePendingForAutoContinue: ((taskId: string) => void) | undefined
  // watchdog 通知投递器在 deliverer 创建后赋值（晚绑定，回调都只会在 apply 完成后触发）。
  let recoveryExhaustedNotice: RecoveryExhaustedNotifier | undefined
  const workStatusTracker = createWorkStatusTracker({
    ctx,
    stores,
    now: () => Date.now(),
    onTaskChanged: (task) => broadcastTaskChange(task),
    onAutoContinueTakeover: (taskId) => { invalidatePendingForAutoContinue?.(taskId) },
    notifyRecoveryExhausted: async (task, info) => {
      await recoveryExhaustedNotice?.notify({
        task,
        sessionId: info.sessionId,
        reason: info.reason,
        at: info.at,
      })
    },
  })
  /** 只推 {taskId,status} 时看板/详情页要等重启才更新（用户 2026-11-18 反馈）：统一推整行。 */
  const broadcastTaskRow = (taskId: string): void => {
    const task = stores.tasks.get(taskId)
    if (task !== undefined) broadcastTaskChange(task)
  }

  /**
   * 会话标题变更（新会话自动标题 / 派发 pin / 用户改名）→ 立刻重推该会话的任务行。
   * DSH 的每个 committed event 都会发到 `session/event`（含 `session/title`），无需轮询。
   */
  ctx.effect(() => {
    const handler = (...args: unknown[]): void => {
      const [sessionArg, eventArg] = args as [
        { id?: unknown } | undefined,
        { type?: unknown; data?: Record<string, unknown> } | undefined,
      ]
      if (eventArg?.type !== 'session/title') return
      const sessionId = typeof sessionArg?.id === 'string' ? sessionArg.id : undefined
      const rawTitle = typeof eventArg.data?.title === 'string' ? eventArg.data.title : ''
      const title = rawTitle.trim().replace(/\s+/gu, ' ')
      if (sessionId === undefined || title === '') return
      sessionTitleMemo.set(sessionId, title)
      // 同步标题缓存：后续快照/断线重连直接命中（只读这一个会话，标题事件很稀疏）。
      void readSessionTitlesCached(ctx, [sessionId]).catch(() => undefined)
      // 内存索引按主会话查任务，不再全量 tasks.list()。
      for (const taskId of taskIndex.idsByPrimarySession(sessionId)) {
        const task = stores.tasks.get(taskId)
        if (task !== undefined) broadcastTaskChange(task)
      }
    }
    const disposable = ctx.on('session/event', handler)
    return () => {
      try { disposable?.() } catch { /* disposer 幂等 */ }
    }
  })
  /**
   * 工作会话 Timeline 变更（plugin:timeline/tree|select|remove|…）→ 重推该主会话的
   * running/blocked 任务行，卡片 C 徽章随之刷新。等当前事件派发结束（微任务）再读投影，
   * 避免在 projection 的 session/event listener 尚未 fold 时读到上一帧。
   */
  ctx.effect(() => {
    let scheduled = false
    let pendingSessions: Set<string> | undefined
    const flush = (): void => {
      scheduled = false
      const ids = pendingSessions
      pendingSessions = undefined
      if (ids === undefined || ids.size === 0) return
      for (const sessionId of ids) {
        for (const taskId of taskIndex.idsByPrimarySession(sessionId)) {
          const task = stores.tasks.get(taskId)
          if (task !== undefined && showsWorkTimeline(task.status)) {
            broadcastTaskChange(task)
          }
        }
      }
    }
    const handler = (...args: unknown[]): void => {
      const [sessionArg, eventArg] = args as [
        { id?: unknown } | undefined,
        { type?: unknown } | undefined,
      ]
      const type = eventArg?.type
      if (typeof type !== 'string' || !type.startsWith('plugin:timeline/')) return
      const sessionId = typeof sessionArg?.id === 'string' ? sessionArg.id : undefined
      if (sessionId === undefined || sessionId === '') return
      if (pendingSessions === undefined) pendingSessions = new Set<string>()
      pendingSessions.add(sessionId)
      if (scheduled) return
      scheduled = true
      queueMicrotask(flush)
    }
    const disposable = ctx.on('session/event', handler)
    return () => {
      try { disposable?.() } catch { /* disposer 幂等 */ }
    }
  })
  let dispatchTimeoutNotifier: DispatchTimeoutNotifier | undefined
  let dependencyNotifierRef: DependencyNotifier | undefined
  const dispatchService = createDispatchService({
    ctx,
    stores,
    onPendingDispatch: (pending) => {
      sse.broadcast('dispatch.updated', { pendingDispatch: pending, rev: sse.rev, at: Date.now() })
      dispatchTimeoutNotifier?.onPending(pending)
    },
    onTaskUpdated: (taskId) => broadcastTaskRow(taskId),
    onUpstreamReopened: (taskId) => dependencyNotifierRef?.afterUpstreamReopened(taskId),
    // H4：spawn 写 task/link 后补偿先到的 turn/start（queued→running）
    reconcileSessionStatus: async (taskId, sessionId) => {
      await workStatusTracker.reconcile(taskId, sessionId)
    },
  })
  invalidatePendingForAutoContinue = (taskId) => { dispatchService.invalidateTask(taskId) }
  // 3.5) 会话读取缓存预热：严格后台、延迟、单飞；失败只记指标，不阻塞启动。
  const sessionPrewarm = createSessionPrewarm({ ctx, stores, logger })
  // 4) binding（启动不 resume；未绑定 → unbound）
  // 工具审计闭包由 binding（手动绑定到新会话）与 rotation（换代）共用，保证两条路径同一传输口径。
  const setToolAuditFor = (sessionId: string, enabled: boolean) =>
    setSessionToolAudit({ origin: webOrigin, sessionId, enabled })
  // 绑定/换任写入完成后同步 DSH 0.3.x 的按 Agent 工具可见性（commanderTools 在下方创建，晚绑定位）。
  let syncCommanderToolAccess: (() => void) | undefined
  const binding = createBindingService({
    ctx,
    config: stores.config,
    sessions: stores.sessions,
    workspaces: stores.workspaces,
    setToolAudit: setToolAuditFor,
    onBound: () => { syncCommanderToolAccess?.() },
    logger,
  })

  // 4) 消息环 / busy 状态 / SSE hub（重启后从已 live 的指挥官会话事件 best-effort 回填 ≤200 条）
  const messages = createMessageRing()
  try {
    const bound = stores.config.get().commander
    if (bound.sessionId !== '') {
      backfillCommanderMessages({ events: (await readSessionEvents(ctx, bound.sessionId)) as never, messages })
    }
  } catch {
    // best-effort：回填失败不阻塞启动（M0 契约允许）
  }
  const status: CommanderStatusState = { busy: false, lastTurnId: null, activity: null }
  const sse = createSseHub()
  // 任务变更广播合并：窗口内首个变更立即发（leading），后续同 taskId 只留最新视图、窗口结束统一发（trailing）；
  // 每批末尾用内存索引的 counts 发一次 tasks.changed。窗口默认 300ms（DSH_COMMANDER_TASK_BROADCAST_WINDOW_MS 可覆盖）。
  const taskBroadcastScheduler = createTaskBroadcastScheduler<TaskView>({
    windowMs: resolveTaskBroadcastWindowMs(),
    onTask: (_taskId, view) => {
      sse.broadcast('task.updated', { task: view, rev: sse.rev })
    },
    onCounts: () => {
      sse.broadcast('tasks.changed', { counts: taskIndex.counts(), rev: sse.rev })
    },
  })
  scheduleTaskBroadcast = (taskId, view) => {
    taskBroadcastScheduler.push(taskId, view)
  }
  ctx.effect(() => () => taskBroadcastScheduler.dispose())
  // 工作会话 Timeline 摘要（C 进度徽章）：只有 running/blocked 才读取，读的是 live Session 的
  // sessionProjections `timeline` 视图；插件未开启/无树 → undefined，看板卡整块省略。
  const workTimelineReader = createWorkTimelineReader({ ctx })
  // 当前轮运行统计：turn/start|step/start|turn/end 增量更新，变化后推轻量 task.updated。
  taskRuntime = createTaskRuntimeTracker({
    ctx,
    stores,
    now: () => Date.now(),
    onRuntime: (taskId) => {
      const task = stores.tasks.get(taskId)
      if (task !== undefined) broadcastTaskChange(task)
    },
  })
  ctx.effect(() => taskRuntime?.subscribe() ?? (() => {}))
  ctx.effect(() => () => taskRuntime?.dispose())
  // 主会话上下文占用（看板「会话标题后 NN%」）：所有绑定主会话的活跃任务都读 contextPressure 投影，
  // 不受 running 限制；usage 结算 / request/context 后刷新并重推受影响任务（含非运行中卡）。
  const sessionContextTracker = createSessionContextTracker({
    ctx,
    onContextChange: (sessionId) => {
      for (const taskId of taskIndex.idsByPrimarySession(sessionId)) {
        const task = stores.tasks.get(taskId)
        if (task !== undefined) broadcastTaskChange(task)
      }
    },
  })
  ctx.effect(() => sessionContextTracker.subscribe())
  ctx.effect(() => () => sessionContextTracker.dispose())
  // 主会话当前模型选择（provider / model / reasoningEffort）：只读 DSH modelSelection 投影；
  // model/selection 与 request/header 后刷新并重推受影响任务（含非运行中卡）。
  const sessionModelTracker = createSessionModelTracker({
    ctx,
    onModelChange: (sessionId) => {
      for (const taskId of taskIndex.idsByPrimarySession(sessionId)) {
        const task = stores.tasks.get(taskId)
        if (task !== undefined) broadcastTaskChange(task)
      }
    },
  })
  ctx.effect(() => sessionModelTracker.subscribe())
  ctx.effect(() => () => sessionModelTracker.dispose())
  // 主会话协作成员计数（subagent / teammate）：只读 subagentCatalog 子树 + agentTeam 投影；
  // 新子 agent（subagent/catalog）或 Team 开关变化后刷新并重推受影响任务（含非运行中卡）。
  const sessionMembersTracker = createSessionMembersTracker({
    ctx,
    onMembersChange: (sessionId) => {
      for (const taskId of taskIndex.idsByPrimarySession(sessionId)) {
        const task = stores.tasks.get(taskId)
        if (task !== undefined) broadcastTaskChange(task)
      }
    },
  })
  ctx.effect(() => sessionMembersTracker.subscribe())
  ctx.effect(() => () => sessionMembersTracker.dispose())

  // 会话停止/消失兜底：running 任务的工作会话已不再执行回合（无 turn/end 送达）时补 review + reportPending。
  // 用户 2026-12-11 报告：手动停止会话后看板仍 running；根因之一是 recoverTo=running 只查会话 id 存在。
  // 测试进程关闭启动/周期定时器，避免长测试被后台写状态；disposed 事件仍生效（测试可直接调用 reconcileNow）。
  // 晚绑定：reconciler 在 deliverer 之前创建，但 notifyStopped 只会在 attach 之后的事件/定时器里执行，
  // 那时 deliverer 与 notifier 已就绪（apply 同步完成装配）。
  let sessionStoppedNotice: SessionStoppedNotifier | undefined
  const backgroundReconcile = process.env.NODE_TEST_CONTEXT === undefined
  const sessionReconciler = createSessionReconciler({
    ctx,
    stores,
    now: () => Date.now(),
    onTaskChanged: (task) => broadcastTaskRow(task.id),
    onWarn: (message) => logger.warn?.(message),
    notifyStopped: async (view) => {
      await sessionStoppedNotice?.notify(view)
    },
    ...(backgroundReconcile ? {} : { startupDelayMs: -1, intervalMs: 0, eventDelayMs: 0 }),
  })
  ctx.effect(() => sessionReconciler.attach())
  ctx.effect(() => () => sessionReconciler.dispose())

  // 5) 投递器（懒 resume 由 sessionController.prompt 完成；失败 markBroken）
  const getInjectionMaxChars = (): number => resolveInjectionMaxChars(stores.config.get().injection)
  const deliverer = createDeliverer({ ctx, binding, isBusy: () => status.busy, logger, getInjectionMaxChars })
  // 5a-0) 任务卡通用评论：独立落库 + [task-comment] context 注入；评论本身不派发/不改状态。
  const taskComments = createTaskCommentService({
    stores,
    deliverer,
    logger,
    onTaskChanged: (task) => broadcastTaskChange(task),
  })
  // 5a-1) 工作会话停止/消失（对账补 review）的指挥官专用注入：背景同步，不复用 [session-reply]。
  sessionStoppedNotice = createSessionStoppedNotifier({ deliverer, logger })
  const stoppedNotice = sessionStoppedNotice
  ctx.effect(() => () => stoppedNotice.dispose())
  // 5a-1b) watchdog「自动继续未接管」通知：独立 source kind；只提示，不自动重派。
  recoveryExhaustedNotice = createRecoveryExhaustedNotifier({ deliverer, logger })
  const recoveryNotice = recoveryExhaustedNotice
  ctx.effect(() => () => recoveryNotice.dispose())
  // 5a00) 人操作任务状态变更：非 running 取消/验收/归档静默攒到下一轮 pre-step；
  // running 取消立即走 deliverContextMessage 触发一轮（不新增投递通道）。
  const statusNotices = createTaskStatusNotices({
    ctx,
    deliverer,
    commanderSessionId: () => stores.config.get().commander.sessionId,
    getTaskStatus: (taskId) => stores.tasks.get(taskId)?.status,
    logger,
  })
  ctx.effect(() => statusNotices.attach())
  ctx.effect(() => () => statusNotices.dispose())
  // 5a01) 人操作依赖变更（新增/删除/替换）：与 [task-status] 同一静默通道，下一轮 pre-step 注入
  // [task-dependencies-changed]；不替代 [task-unblocked]/[task-handoff]，不唤醒、不改任务数据。
  const dependencyNotices = createTaskDependencyNotices({
    ctx,
    commanderSessionId: () => stores.config.get().commander.sessionId,
    getTask: (taskId) => stores.tasks.get(taskId),
    logger,
  })
  ctx.effect(() => dependencyNotices.attach())
  ctx.effect(() => () => dependencyNotices.dispose())
  // 5a0) 派发确认超时提醒：只注入 commander 上下文，不自动派发/不改任务状态。
  dispatchTimeoutNotifier = createDispatchTimeoutNotifier({
    currentPending: () => dispatchService.currentPending(),
    deliverer,
    logger,
  })
  dispatchTimeoutNotifier.onPending(dispatchService.currentPending())
  ctx.effect(() => () => dispatchTimeoutNotifier?.dispose())
  // 5a) 依赖提醒/交接说明服务（只提醒 commander，不自动派发）：验收或报告产生交接材料后投递，dispatch 结算后 pump 下一条。
  const dependencyNotifier = createDependencyNotifier({
    stores,
    deliverer,
    logger,
    hasPendingDispatch: () => dispatchService.currentPending() !== null,
  })
  dependencyNotifierRef = dependencyNotifier
  ctx.effect(() => () => dependencyNotifier.dispose())
  // 启动补提醒：ready 且 dependencyNotifiedAt 缺省的任务投一次（失败留待下次交接/启动）。
  void dependencyNotifier.backfill()
  // 5a2) 模型工具：指挥官会话内可见（需在 deliverer/notifier 之后创建，以便 cancel/依赖提醒）。
  /** 工作区摘要写入后整帧快照广播（api 在步骤 9 创建，先留晚绑定位）。 */
  let broadcastWorkspaceSnapshot: (() => Promise<void>) | undefined
  const commanderTools = createCommanderTools({
    ctx,
    stores,
    dispatchService,
    commanderSessionId: () => stores.config.get().commander.sessionId,
    now: () => Date.now(),
    onDiagnostic: (message) => logger.warn?.(message),
    onTaskChanged: (task) => broadcastTaskChange(task),
    hasPendingDispatch: (taskId) => dispatchService.currentPending()?.taskId === taskId,
    dependencyNotifier,
    onTaskSettled: (taskId) => dispatchService.invalidateTask(taskId),
    onWorkspaceChanged: async () => { await broadcastWorkspaceSnapshot?.() },
    taskComments,
  })
  await commanderTools.prepare()
  ctx.effect(() => () => commanderTools.dispose())
  syncCommanderToolAccess = () => { commanderTools.sync() }
  // 全局注册 + 按指挥官会话放行（rc3: AgentToolRegistry + include；旧宿主: when）：
  // 工具归属=本插件（插件面板可按包识别），其它 agent 的 system prompt 看不到。
  if (!commanderTools.install()) {
    logger.warn?.('[commander] commander tools were not registered (tools service unavailable?)')
  }

  // 5b) M2 看板服务：PATCH/boardEdits + 30s 合并注入 + archive/restore。
  // 合并窗口可用 COMMANDER_BOARD_MERGE_MS 覆盖（仅用于隔离测试缩短等待；生产默认 30s）。
  const boardMergeOverride = Number(process.env.COMMANDER_BOARD_MERGE_MS)
  const boardService = createBoardService({
    ctx,
    stores,
    deliverer,
    ...(Number.isFinite(boardMergeOverride) && boardMergeOverride > 0 ? { mergeWindowMs: boardMergeOverride } : {}),
    notifyChanged: (taskId) => broadcastTaskRow(taskId),
    dependencyNotifier,
    onStatusChange: (change) => statusNotices.record(change),
    logger,
  })
  ctx.effect(() => () => boardService.dispose())
  // 启动补注入一次（board_edits 中 injectedAt 为空的历史改动；失败不风暴，等下次编辑/下次启动）
  void boardService.backfill()

  // 5b-R1) 会话轮换（默认关；turn/end 一级触发 + 投递前兜底）
  const rotation = createRotationService({
    ctx,
    config: stores.config,
    sessions: stores.sessions,
    workspaces: stores.workspaces,
    binding,
    tasks: () => stores.tasks.list(),
    getStatus: () => status,
    getPendingDispatch: () => dispatchService.currentPending(),
    hasPendingBoardInjection: () => boardService.pendingMerges() > 0,
    setToolAudit: setToolAuditFor,
    migrateSchedules: migrateCommanderSchedules,
    // R7：上下文阈值条件读取当前任会话的 DSH contextPressure 占用（projectedTokens 优先，兼容压缩）。
    getContextPct: async (sessionId) => {
      await sessionContextTracker.refresh([sessionId])
      return sessionContextTracker.getOccupancy(sessionId)?.pct
    },
    peekContextPct: (sessionId) => sessionContextTracker.getOccupancy(sessionId)?.pct,
    emit: (event, payload) => sse.broadcast(event, { ...payload, rev: sse.rev }),
    logger,
  })
  ctx.effect(() => rotation.attach())

  // 5b-R6) 换任后旧会话提问：转投新会话 / 注入「已换任」提醒。
  // 旧会话工具可用性仍由 tools 注册的 when 判定；这里只补 context，不放开 commander_*。
  const rotationRedirect = createRotationRedirector({
    ctx,
    getConfig: () => stores.config.get(),
    listSessionLinks: () => stores.sessions.list(),
    deliverUserMessage: (text, requestId) => deliverer.deliverUserMessage(text, requestId),
    getSessionEvents: (sessionId) => readSessionEvents(ctx, sessionId),
    readTitles: (sessionIds) => readSessionTitles(ctx, [...sessionIds]),
    isArchived: (sessionId) => {
      try {
        const registry = ctx.get('workspaceRegistry') as WorkspaceRegistryService | undefined
        return registry?.archivedSessionIds?.includes(sessionId) === true
      } catch {
        return false
      }
    },
    hasPendingUserInput: (sessionId) => {
      try {
        const agent = (ctx.get('agents') as AgentsService | undefined)?.get?.(sessionId)
        // 只算 nextTurn（真实用户 prompt）；nextStep 里可能有交接简报等注入，不能算「已开始对话」。
        return (agent?.inbox?.nextTurn?.length ?? 0) > 0
      } catch {
        return false
      }
    },
    logger,
  })
  ctx.effect(() => rotationRedirect.attach())

  // 5c) M3 turn/end 最后回复注入 + 人专用 accept/rework 动作。
  const injector = createTurnReplyInjector({
    stores,
    deliver: async (text, requestId, context) => {
      const task = stores.tasks.get(context.taskId)
      const result = await deliverer.deliverContextMessage(text, requestId, {
        kind: 'commander-session-reply',
        senderSessionId: context.sessionId,
        metadata: {
          taskId: context.taskId,
          round: task?.round ?? 1,
          anchorKind: 'report',
        },
        previewTitle: buildTaskReplyPreviewTitle(
          task === undefined ? { id: context.taskId } : { title: task.title, id: task.id },
          task?.round ?? 1,
        ),
      })
      return { accepted: result.accepted, queued: result.queued }
    },
    getSessionEvents: async (sessionId) => readSessionEvents(ctx, sessionId),
    getProjection: (session) => {
      try {
        const projections = ctx.get('sessionProjections') as { snapshot?: (session: unknown) => unknown } | undefined
        return projections?.snapshot?.(session)
      } catch {
        return undefined
      }
    },
    commanderSessionId: () => stores.config.get().commander.sessionId,
    isBusy: () => status.busy,
    logger,
    getInjectionTextMax: getInjectionMaxChars,
  })
  ctx.effect(() => {
    const disposable = ctx.on('session/event', (...args: unknown[]) => {
      const [sessionArg, eventArg] = args as [unknown, { type?: unknown } | undefined]
      if (eventArg?.type !== 'turn/end') return
      void injector.handle(sessionArg, eventArg as never).catch((error: unknown) => logger.warn?.(`[commander] injection error: ${String((error as Error)?.message ?? error)}`))
    })
    return () => {
      injector.dispose()
      disposable?.()
    }
  })
  const invalidatePendingForTask = (taskId: string): void => {
    dispatchService.invalidateTask(taskId)
  }
  const taskActions = createTaskActions({
    ctx,
    stores,
    logger,
    onTaskChanged: (task) => broadcastTaskChange(task),
    deliverer,
    hasPendingDispatch: (taskId) => dispatchService.currentPending()?.taskId === taskId,
    onTaskSettled: invalidatePendingForTask,
    dependencyNotifier,
    onStatusChange: (change) => statusNotices.record(change),
  })

  // 6) 会话事件订阅（assistant 文本 → 消息环 + SSE；turn/start|end → busy + commander.status）
  ctx.effect(() =>
    subscribeCommanderEvents({
      ctx,
      binding,
      messages,
      getStatus: () => status,
      emitMessage: (message) => sse.broadcast('commander.message', message),
      emitStatus: (next) => sse.broadcast('commander.status', { ...next, rev: sse.rev }),
    }),
  )
  // 6b) 轮次回报锚点：指挥官会话收到带 metadata 的上下文注入（user/message）后，
  // 把 messageId/turn/seq 记到任务 roundAnchors（不改 version/状态机；只供 Client 点击轮次文本定位）。
  ctx.effect(() => {
    const recorder = createRoundAnchorRecorder({
      ctx,
      stores,
      commanderSessionId: () => binding.view().binding.sessionId,
      onChanged: (taskId) => broadcastTaskRow(taskId),
      logger,
    })
    return recorder.attach()
  })

  // 7) M1：trigger 机械状态 + system prompt（tools 已在 apply 时全局注册）
  ctx.effect(() => workStatusTracker.subscribe())
  ctx.effect(() => () => workStatusTracker.dispose())
  // 启动回填：重启/竞态会丢 turn/start，queued 任务按会话最后回合事件补 running（否则工作会话在跑、看板一直排队）。
  void workStatusTracker.backfill().catch((error) => logger.warn?.('[commander] queued status backfill failed', error))
  const registerPrompt = (scoped: CordisContext): void => {
    try {
      registerCommanderPromptSection({
        ctx: scoped as never,
        isCommanderSession: (sessionId) => sessionId !== undefined && sessionId !== '' && sessionId === stores.config.get().commander.sessionId,
      })
    } catch {
      /* systemPrompt 缺失时降级（工具仍可用） */
    }
  }
  if (typeof ctx.inject === 'function') {
    // systemPrompt 可能在 apply 时尚未就绪：用 cordis inject 等它出现（避免 "without inject" 报错）
    ctx.inject(['systemPrompt'], (scoped) => registerPrompt(scoped))
  } else {
    registerPrompt(ctx)
  }

  // 8) M4 原生壳：窗口页 token + 进程 supervisor（非 darwin/产物缺失/显式关闭时自动降级为页内浮窗）
  const packageRoot = fileURLToPath(new URL('../../', import.meta.url))
  const materialAssets = createMaterialAssets({ stores, origin: () => webOrigin })
  const sessionImages = createSessionImages({ ctx })
  const nativeLocale: 'zh' | 'en' = (process.env.DSH_LOCALE ?? '').toLowerCase().startsWith('en') ? 'en' : 'zh'
  const windowPage = createWindowPage({ locale: nativeLocale })
  const nativeConfig = stores.config.get()
  const nativeStateDir = join(dshHome, 'commander', 'native')
  // 测试进程（node --test）默认不起 GUI；隔离 e2e 用 DSH_COMMANDER_NATIVE_SHELL=1/0 显式控制。
  const nativeShellDisabled = process.env.DSH_COMMANDER_NATIVE_SHELL === '0'
    || nativeConfig.ui.nativeShell === false
    || process.env.NODE_TEST_CONTEXT !== undefined
  let approvalBridge: ApprovalBridge | undefined
  let questionBridge: QuestionBridge | undefined
  const shellSupervisor = createShellSupervisor({
    binaryPath: nativeShellDisabled ? null : resolveShellBinary(packageRoot),
    origin: webOrigin,
    windowToken: windowPage.token,
    stateDir: nativeStateDir,
    theme: nativeConfig.ui.theme,
    locale: nativeLocale,
    entryPos: nativeConfig.ui.entryPos ?? null,
    hotkey: nativeConfig.ui.hotkey === '' ? 'Alt+Space' : nativeConfig.ui.hotkey,
    parentPid: process.pid,
    log: (level, message) => {
      if (level === 'error') logger.error?.(message)
      else if (level === 'warn') logger.warn?.(message)
      else logger.info?.(message)
    },
    onStatusChange: (status) => {
      sse.broadcast('native-shell.status', { ...status, rev: sse.rev, at: Date.now() })
      approvalBridge?.onShellStatus(status)
      questionBridge?.onShellStatus(status)
    },
  })
  // 原生 attention 卡的归属：waterfall 请求只带 agent.id/callId，Host 用 store
  // 把它映射成 task/workspace，避免窗口页自己猜（见 docs/design/shell-attention/b）。
  const resolveSessionContext = async (sessionId: string): Promise<{
    sessionId: string
    taskId?: string
    workspaceId?: string
    workspaceName?: string
    taskTitle?: string
    sessionTitle?: string
  }> => {
    const commander = stores.config.get().commander
    const link = stores.sessions.list().find((item) => item.sessionId === sessionId)
    const taskId = link?.taskId ?? ''
    const task = taskId === '' ? undefined : stores.tasks.get(taskId)
    const preferredId = link?.workspaceId
      ?? task?.workspaceId
      ?? (sessionId === commander.sessionId ? commander.workspaceId : '')
    const stored = stores.workspaces.list()
    const preferredName = (preferredId === '' ? undefined : stored.find(item => item.id === preferredId)?.name)
    let cwd: string | undefined
    let sessionTitle = ''
    try {
      const sessions = await readSessionsByIds(ctx, [sessionId])
      const session = sessions.get(sessionId)
      cwd = session?.cwd
      sessionTitle = session?.title ?? ''
      if (cwd === undefined) {
        const headers = await readSessionHeaders(ctx, [sessionId])
        cwd = headers.get(sessionId)?.cwd
      }
      if (sessionTitle === '') {
        const titles = await readSessionTitles(ctx, [sessionId])
        sessionTitle = titles.get(sessionId)?.title ?? ''
      }
    } catch {
      // 标题/工作区读取失败只降级，不阻塞审批/提问。
    }
    let registered: WorkspaceCandidate[] = []
    try {
      const registry = ctx.get('workspaceRegistry') as WorkspaceRegistryService | undefined
      const list = await Promise.resolve(registry?.list?.() ?? [])
      registered = list.map(item => ({
        id: item.id,
        ...(item.name === undefined ? {} : { name: item.name }),
        path: item.path,
        ...(item.sessionIds === undefined ? {} : { sessionIds: item.sessionIds }),
      }))
    } catch {
      // registry 不可用：stored workspaces 仍可兜底。
    }
    const workspace = resolveWorkspaceContext({
      sessionId,
      ...(cwd === undefined ? {} : { cwd }),
      ...(preferredId === '' ? {} : { preferredId }),
      ...(preferredName === undefined ? {} : { preferredName }),
      registered,
      stored: stored.map(item => ({ id: item.id, name: item.name, path: item.path })),
    })
    return {
      sessionId,
      ...(taskId === '' ? {} : { taskId }),
      ...(task === undefined ? {} : { taskTitle: task.title }),
      ...(workspace.workspaceId === undefined ? {} : { workspaceId: workspace.workspaceId }),
      ...(workspace.workspaceName === '' ? {} : { workspaceName: workspace.workspaceName }),
      ...(sessionTitle === '' ? {} : { sessionTitle }),
    }
  }
  const resolveApprovalToolDetail = async (sessionId: string, callId: string): Promise<{ toolName?: string; detail?: string } | undefined> => {
    try {
      const events = await readSessionEvents(ctx, sessionId)
      const event = [...events].reverse().find((entry) => entry.type === 'tool/call' && (entry.data as { callId?: unknown } | undefined)?.callId === callId)
      if (event === undefined) return undefined
      const data = event.data as { name?: unknown; arguments?: unknown } | undefined
      const name = typeof data?.name === 'string' ? data.name : undefined
      let parsed: unknown = data?.arguments
      if (typeof parsed === 'string') {
        try { parsed = JSON.parse(parsed) } catch { /* keep raw string */ }
      }
      let detail = ''
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        const command = (parsed as { command?: unknown }).command
        if (typeof command === 'string' && command !== '') detail = command
        else detail = JSON.stringify(parsed, null, 2)
      } else if (typeof parsed === 'string') {
        detail = parsed
      }
      return {
        ...(name === undefined ? {} : { toolName: name }),
        ...(detail === '' ? {} : { detail }),
      }
    } catch {
      return undefined
    }
  }
  approvalBridge = createApprovalBridge({
    onRequest: (listener) => ctx.on('approval/request', listener as never, { prepend: true }) as unknown as () => void,
    emit: (event, payload) => sse.broadcast(event, payload),
    resolveContext: resolveSessionContext,
    resolveToolDetail: resolveApprovalToolDetail,
    isShellFocused: () => {
      const status = shellSupervisor.status()
      return status.phase === 'running' && status.visible && status.focused
    },
    log: (level, message) => {
      if (level === 'error') logger.error?.(message)
      else if (level === 'warn') logger.warn?.(message)
      else logger.info?.(message)
    },
  })
  ctx.effect(() => () => approvalBridge?.dispose())

  questionBridge = createQuestionBridge({
    onRequest: (listener) => ctx.on('user-questions/request', listener as never, { prepend: true }) as unknown as () => void,
    emit: (event, payload) => sse.broadcast(event, payload),
    resolveContext: resolveSessionContext,
    isShellFocused: () => {
      const status = shellSupervisor.status()
      return status.phase === 'running' && status.visible && status.focused
    },
    log: (level, message) => {
      if (level === 'error') logger.error?.(message)
      else if (level === 'warn') logger.warn?.(message)
      else logger.info?.(message)
    },
  })
  ctx.effect(() => () => questionBridge?.dispose())
  // 8.5) 跨窗口「打开会话」：壳窗 → Host → 主窗口 Client（uiWorkspace.openSession）。
  const openSessionChannel = createOpenSessionChannel({
    windowToken: () => windowPage.token,
    mainClientCount: () => sse.mainClientCount(),
    pendingCards: () => [...(approvalBridge?.list() ?? []), ...(questionBridge?.list() ?? [])],
    broadcast: (event, payload) => sse.broadcast(event, payload),
    focusMainWindow: () => { focusDshMainWindow((message) => logger.warn?.(message)) },
  })
  ctx.effect(() => () => openSessionChannel.dispose())
  // 9) /commander/* 路由 + SSE
  const api = createCommanderApi({
    ctx,
    stores,
    binding,
    deliverer,
    messages,
    sse,
    getStatus: () => status,
    panelPresence: () => (resolvePanel(ctx).present ? 'present' : 'absent'),
    version: VERSION,
    logger,
    getPendingDispatch: () => dispatchService.currentPending(),
    boardService,
    taskActions,
    taskComments,
    ...(taskRuntime !== undefined ? { taskRuntime } : {}),
    sessionContext: sessionContextTracker,
    sessionModel: sessionModelTracker,
    sessionMembers: sessionMembersTracker,
    workTimeline: (task) => workTimelineReader.read(task),
    repairTaskReply: (taskId) => injector.repair(taskId),
    materialAssets,
    sessionImages,
    onTaskSettled: invalidatePendingForTask,
    onTaskChanged: (task) => broadcastTaskChange(task),
    onDependenciesChanged: (change) => dependencyNotices.record(change),
    dependencyNotifier,
    rotation,
    getRotation: () => rotation.view(),
    getFormerCommanders: () => rotation.formerCommanders(),
    migrateSchedules: migrateCommanderSchedules,
    getMetrics: () => ({
      ...injector.metrics,
      sessionCache: { ...sessionContentMetrics(), prewarm: sessionPrewarm.metrics() },
    }),
    prewarm: sessionPrewarm,
    timeline: bootTimeline,
    clientTiming,
    windowPage,
    nativeShellStatus: () => shellSupervisor.status().phase,
    nativeShellPid: () => shellSupervisor.status().pid,
    ...(approvalBridge === undefined ? {} : { nativeApprovals: approvalBridge }),
    ...(questionBridge === undefined ? {} : { nativeQuestions: questionBridge }),
    nativeOpenSession: openSessionChannel,
  })
  broadcastWorkspaceSnapshot = async () => {
    try {
      await api.broadcastSnapshot()
    } catch (error) {
      logger.warn?.(`[commander] workspace snapshot broadcast failed: ${String((error as Error)?.message ?? error)}`)
    }
  }
  ctx.effect(() => {
    const disposeRegistration = registerCommanderApi(webServer, api, { windowToken: windowPage.token })
    // 路由先就位再拉起壳，避免首个 /commander/window 请求 404。
    shellSupervisor.start()
    return () => {
      disposeRegistration()
      shellSupervisor.stop()
      sse.dispose()
    }
  })

  // 预热只排定时器，不 await；延迟/预算/开关来自 ConfigRecord.sessionCache。
  ctx.effect(() => {
    sessionPrewarm.schedule()
    return () => sessionPrewarm.dispose()
  })
  bootTimeline.readyAt = Date.now()

  // boot 关键证据以 /commander/health 为准（implementation-plan §8.2）；web 组合下 logger.info 可能不落 stdout，
  // 需要肉眼可见时设 COMMANDER_BOOT_LOG=warn（devops smoke 用），默认 info 不产生噪音。
  const bootLine = `[commander] host ready (version=${VERSION}, domainVia=${via}, configInitialized=${initialized}, panel=${resolvePanel(ctx).present ? 'present' : 'absent'})`
  if (process.env.COMMANDER_BOOT_LOG === 'warn') {
    // web 组合下 logger.warn 可能随 boot 层日志被吸走；env 显式开启时同时写 console.error 保证 boot 证据可见。
    logger.warn?.(bootLine)
    console.error(bootLine)
  } else logger.info?.(bootLine)
}

// 与已装插件（dsh-capability-settings 等）一致：只导出 name/inject/apply，不额外导出 default（避免 loader 解析歧义）。
