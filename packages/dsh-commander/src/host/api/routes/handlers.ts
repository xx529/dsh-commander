// /commander/* 各路由 handler（M0：health/state/config/workspaces/binding/message）。
// 只做校验 + 调 store/session 服务 + 组装响应；业务写逻辑在 store/session 模块。
import type { ApiDeps } from '../server.ts'
import { ApiError } from '../errors.ts'
import { validateBindingBody, validateConfigPatch, validateMessageBody, validateRotationBody, validateTaskCommentBody, validateWorkspacesBody } from '../validation.ts'
import { buildSnapshot, buildWorkspaceViews, type CommanderSnapshot } from '../state.ts'
import { historicalWorkspaceNameOf, readableWorkspaceName, resolveWorkspaceNames, workspaceNameOfTask, workspaceNameOfTaskSync } from '../../workspace-names.ts'
import { listRegisteredWorkspaces } from '../../workspace-registry.ts'
import { readSessionEvents } from '../../session/session-records.ts'
import type { SessionEventLike } from '../../dsh-types.ts'
import { BindingError } from '../../session/binding.ts'
import { DeliverError } from '../../session/deliver.ts'
import { buildInjectionPreviewTitle } from '../../session/preview-title.ts'
import { defaultWorkspaceRecord, type ConfigRecord, type WorkspaceRecord } from '../../schema.ts'
import { resolveJevKey, callJev } from '../../jev/client.ts'
import { capabilitySummary } from '../../dispatch/capability.ts'
import { resolveDependencyDefaultMode, resolveDispatchConfirmTimeoutMinutes, resolveInjectionMaxChars, resolveJevThresholds, resolveSessionCacheConfig } from '../../config.ts'
import { resolveRotation, patchRotation } from '../../rotation/config.ts'
import { RotationError } from '../../rotation/service.ts'
import { migrateCommanderSchedules, scheduleMigrationFailure, type ScheduleMigrationResult } from '../../schedule/migration.ts'
import { collectWorkspaceSessions } from '../../dispatch/candidates.ts'
import { isSessionLive, readSessionsByIds } from '../../session/session-records.ts'
import { imageRefOf } from '../session-images.ts'
import { dependenciesMet, hasPendingDependents, isReady, waitingFor, edgeMode, upstreamClosed, dependencyEditable, validateDependsOn, normalizeUnlock } from '../../tasks/dependencies.ts'
import { buildDependencyTimeline } from '../../tasks/audit.ts'
import { appendTimeline } from '../../store/base.ts'
import { deriveStatusEnteredAt } from '../../tasks/status-entered.ts'
import { mergeTaskTimeline } from '../../tasks/comments.ts'
import type { BoardReadMap, BoardTaskReadRecord, TaskRecord } from '../../schema.ts'

export interface JsonResult { status: number; body: unknown }

const nowOf = (deps: ApiDeps): number => (deps.now ?? (() => Date.now()))()

export async function snapshotOf(deps: ApiDeps, options: { allowTitleColdRead?: boolean; suppressTitleWarm?: boolean } = {}): Promise<CommanderSnapshot> {
  const snapshot = await buildSnapshot({
    ctx: deps.ctx,
    stores: deps.stores,
    binding: deps.binding.view(),
    messages: deps.messages.snapshot(),
    commanderBusy: deps.getStatus().busy,
    commanderActivity: deps.getStatus().activity,
    rev: deps.sse.rev,
    ...(deps.getPendingDispatch !== undefined ? { pendingDispatch: deps.getPendingDispatch() } : {}),
    ...(deps.getMetrics !== undefined ? { metrics: deps.getMetrics() } : {}),
    ...(deps.getRotation !== undefined ? { rotation: deps.getRotation() } : {}),
    ...(deps.getFormerCommanders !== undefined ? { formerCommanders: deps.getFormerCommanders() } : {}),
    ...(deps.now !== undefined ? { now: deps.now } : {}),
    ...(deps.taskRuntime !== undefined ? { runtime: deps.taskRuntime } : {}),
    ...(deps.sessionContext !== undefined ? { sessionContext: deps.sessionContext } : {}),
    ...(deps.sessionModel !== undefined ? { sessionModel: deps.sessionModel } : {}),
    ...(deps.sessionMembers !== undefined ? { sessionMembers: deps.sessionMembers } : {}),
    ...(deps.workTimeline !== undefined ? { workTimeline: deps.workTimeline } : {}),
    ...(options.allowTitleColdRead === true ? { allowTitleColdRead: true } : {}),
    ...(options.suppressTitleWarm === true ? { suppressTitleWarm: true } : {}),
    ...(options.allowTitleColdRead === true && options.suppressTitleWarm !== true
      ? {
          onTitlesWarmed: () => {
            void broadcastSnapshot(deps).catch(() => { /* 后台补读通知失败不阻塞 */ })
          },
        }
      : {}),
  })
  // M4 加法字段：原生壳状态（Client 用来隐藏页内球；旧字段不变）。
  return deps.nativeShellStatus === undefined ? snapshot : { ...snapshot, nativeShell: deps.nativeShellStatus() }
}

/** 快照 rev 对齐 hub.rev 的重读上限（SSE attach / 广播共用口径）。 */
const SNAPSHOT_REV_ALIGN_RETRIES = 5

/**
 * 取一帧 rev 已对齐当前 hub.rev 的快照。
 *
 * snapshotOf() 在构建**开始**时就把 deps.sse.rev 写进快照；构建是异步的（任务运行态 / 标题 /
 * 工作区 / 会话状态都要 await）。期间若别的广播（task.updated / commander.status / …）推进了
 * hub.rev，客户端已按 id 应用了更高 rev，等到的 snapshot.data.rev 却还是旧值 →
 * applySnapshot 的 rev 守卫（src/client/state.ts:178）会把整帧当「旧快照」丢弃：
 * 只随 snapshot 下发的字段（如工作区 summary）就停在旧值，直到下一次完整快照。
 *   - rev 不一致就重读（≤5 次，与 SSE attach 原循环同口径）；
 *   - 仍不一致（高频广播）就按当前 hub.rev 对齐整帧（内容就是刚刚读的）。
 */
export async function snapshotAtHubRev(deps: ApiDeps, options: { allowTitleColdRead?: boolean; suppressTitleWarm?: boolean } = {}): Promise<CommanderSnapshot> {
  let snapshot = await snapshotOf(deps, options)
  for (let attempt = 0; attempt < SNAPSHOT_REV_ALIGN_RETRIES && snapshot.rev !== deps.sse.rev; attempt += 1) {
    snapshot = await snapshotOf(deps, options)
  }
  return snapshot.rev === deps.sse.rev ? snapshot : { ...snapshot, rev: deps.sse.rev }
}

/**
 * 广播整帧 snapshot：广播前再次对齐 hub.rev 并同步紧跟 broadcast（中间不再 await，
 * 免得再被新的广播插队导致客户端 rev 守卫把整帧丢弃）。
 */
export async function broadcastSnapshot(deps: ApiDeps): Promise<void> {
  let snapshot = await snapshotAtHubRev(deps)
  if (snapshot.rev !== deps.sse.rev) snapshot = { ...snapshot, rev: deps.sse.rev }
  deps.sse.broadcast('snapshot', snapshot)
}

/** 任务详情里的材料投影：图片补 imageUrl，文档补 previewUrl，HTML 补 file-open 的 POST 路径/token。 */
function materialViewOf(deps: ApiDeps, taskId: string, material: import('../../schema.ts').ReportMaterial): Record<string, unknown> {
  const imageUrl = deps.materialAssets?.url(taskId, material)
  const previewUrl = deps.materialAssets?.previewUrl(taskId, material)
  const openFileUrl = deps.materialAssets?.fileOpenPath(taskId, material)
  const openFileToken = deps.materialAssets?.fileOpenToken(taskId, material)
  return {
    ...material,
    ...(imageUrl !== undefined ? { imageUrl } : {}),
    ...(previewUrl !== undefined ? { previewUrl } : {}),
    ...(openFileUrl !== undefined ? { openFileUrl } : {}),
    ...(openFileToken !== undefined ? { openFileToken } : {}),
  }
}

/** 当前全局未决确认卡的任务 id（快照 pendingDispatch 只允许一张卡）。 */
function pendingDispatchTaskId(deps: ApiDeps): string | undefined {
  const pending = deps.getPendingDispatch?.() as { taskId?: unknown } | null | undefined
  return pending !== null && pending !== undefined && typeof pending.taskId === 'string' ? pending.taskId : undefined
}

/** 任务依赖派生视图（看板/详情共用；Host 只读派生，不自动推进）。 */
function dependencyViewOf(deps: ApiDeps, task: import('../../schema.ts').TaskRecord): {
  dependsOn: string[]
  waitingFor: string[]
  ready: boolean
  hasPendingDependents: boolean
  pendingDispatch: boolean
} {
  const lookup = (id: string): import('../../schema.ts').TaskRecord | undefined => deps.stores.tasks.get(id)
  return {
    dependsOn: task.dependsOn ?? [],
    waitingFor: waitingFor(task, lookup),
    ready: isReady(task, lookup),
    hasPendingDependents: hasPendingDependents(deps.stores.tasks.list(), task.id),
    pendingDispatch: pendingDispatchTaskId(deps) === task.id,
  }
}

/** GET /commander/tasks/:id（M1 只读任务详情，m1-contract-patch §3.3）。 */
export async function handleTaskGet(deps: ApiDeps, taskId: string): Promise<JsonResult> {
  const task = deps.stores.tasks.get(taskId)
  if (task === undefined) throw new ApiError('not_found', `task '${taskId}' not found`)
  const dependencyView = dependencyViewOf(deps, task)
  const dispatch = task.dispatchId !== undefined ? deps.stores.dispatches.get(task.dispatchId) : undefined
  const dispatches = deps.stores.dispatches.listByTask(task.id)
    .sort((left, right) => (left.createdAt ?? 0) - (right.createdAt ?? 0))
  const links = deps.stores.sessions.list().filter((link) => link.taskId === task.id)
  // 抽屉「关联会话」要显示 工作区 · 会话标题（只给 id 人读不出来）：批量读会话标题快照，工作区名取配置/注册表解析。
  const titles = await readSessionsByIds(deps.ctx, links.map((link) => link.sessionId))
  const workspaceResolution = await resolveWorkspaceNames({
    ctx: deps.ctx,
    stores: deps.stores,
    ids: [task.workspaceId, ...(task.workspaceIds ?? []), ...links.map((link) => link.workspaceId)],
  })
  const taskWorkspaceName = workspaceNameOfTask(task, workspaceResolution.names)
  const sessions = await Promise.all(links.map(async (link) => ({
    sessionId: link.sessionId,
    workspaceId: link.workspaceId,
    workspaceName: readableWorkspaceName(workspaceResolution.names.get(link.workspaceId), link.workspaceId)
      ?? (link.workspaceId === task.workspaceId ? historicalWorkspaceNameOf(task, link.workspaceId) : undefined)
      ?? '',
    sessionTitle: titles.get(link.sessionId)?.title ?? '',
    role: link.role,
    mode: link.mode,
    round: link.round ?? 1,
    // 重启/停止后残留的 running：会话已不在内存 → 按 idle 显示（否则"会话已停止仍显示 running"，加载状态只能等重启）
    status: link.status === 'running' && !(await isSessionLive(deps.ctx, link.sessionId)) ? 'idle' : link.status,
  })))
  return {
    status: 200,
    body: {
      ok: true,
      task: {
        id: task.id,
        title: task.title,
        goal: task.goal,
        ...(task.requirement !== undefined ? { requirement: task.requirement } : {}),
        status: task.status,
        workspaceId: task.workspaceId,
        ...(taskWorkspaceName !== undefined ? { workspaceName: taskWorkspaceName } : {}),
        priority: task.priority,
        commandId: task.commandId,
        round: task.round ?? 1,
        workspaceIds: task.workspaceIds ?? (task.workspaceId !== '' ? [task.workspaceId] : []),
        ...(task.primarySessionId !== undefined ? { primarySessionId: task.primarySessionId } : {}),
        assignments: task.assignments,
        createdAt: task.createdAt,
        statusEnteredAt: deriveStatusEnteredAt(task),
        updatedAt: task.updatedAt,
        lastActivityAt: task.lastActivityAt,
        version: task.version,
        ...dependencyView,
        ...(task.acceptNote !== undefined ? { acceptNote: task.acceptNote } : {}),
        ...(task.acceptedBy !== undefined ? { acceptedBy: task.acceptedBy } : {}),
        ...(task.reportPending !== undefined ? { reportPending: task.reportPending } : {}),
        ...(task.awaitingAutoContinue !== undefined ? { awaitingAutoContinue: task.awaitingAutoContinue } : {}),
        ...(task.archivedFrom !== undefined ? { archivedFrom: task.archivedFrom } : {}),
      },
      acceptance: task.acceptance,
      ...(task.acceptanceHistory !== undefined
        ? {
            acceptanceHistory: task.acceptanceHistory.map((round) => ({
              ...round,
              ...(round.materials !== undefined && round.materials.length > 0
                ? { materials: round.materials.map((material) => materialViewOf(deps, task.id, material)) }
                : {}),
            })),
          }
        : {}),
      ...(task.pendingInstruction !== undefined ? { pendingInstruction: task.pendingInstruction } : {}),
      ...(task.reportSummary !== undefined ? { reportSummary: task.reportSummary } : {}),
      ...(task.reportMaterials !== undefined && task.reportMaterials.length > 0
        ? { reportMaterials: task.reportMaterials.map((material) => materialViewOf(deps, task.id, material)) }
        : {}),
      ...(task.roundAnchors !== undefined && task.roundAnchors.length > 0 ? { roundAnchors: task.roundAnchors } : {}),
      ...(task.capabilities !== undefined ? { capabilities: task.capabilities } : { capabilities: null }),
      dispatch: dispatch ?? null,
      dispatches,
      timeline: mergeTaskTimeline(task),
      comments: task.comments ?? [],
      sessions,
      boardEdits: deps.boardService?.detailBoardEdits(task.id) ?? [],
      ...(task.archivedAt !== undefined ? { archivedAt: task.archivedAt } : {}),
      rev: deps.sse.rev,
    },
  }
}

function boardServiceOf(deps: ApiDeps) {
  if (deps.boardService === undefined) throw new ApiError('internal', 'board service is unavailable')
  return deps.boardService
}

function taskSummary(deps: ApiDeps, task: import('../../schema.ts').TaskRecord) {
  const dependencyView = dependencyViewOf(deps, task)
  const workspaceName = workspaceNameOfTaskSync(task, deps.stores)
  return {
    id: task.id,
    title: task.title,
    goal: task.goal,
    ...(task.requirement !== undefined ? { requirement: task.requirement } : {}),
    status: task.status,
    workspaceId: task.workspaceId,
    ...(workspaceName !== undefined ? { workspaceName } : {}),
    priority: task.priority,
    commandId: task.commandId,
    round: task.round ?? 1,
    pendingContinue: task.pendingInstruction !== undefined,
    ...(task.pendingInstruction !== undefined ? { pendingInstruction: task.pendingInstruction } : {}),
    ...(task.primarySessionId !== undefined ? { primarySessionId: task.primarySessionId } : {}),
    assignments: task.assignments,
    acceptance: task.acceptance,
    timeline: mergeTaskTimeline(task),
    comments: task.comments ?? [],
    createdAt: task.createdAt,
    statusEnteredAt: deriveStatusEnteredAt(task),
    updatedAt: task.updatedAt,
    lastActivityAt: task.lastActivityAt,
    version: task.version,
    ...dependencyView,
    ...(task.acceptNote !== undefined ? { acceptNote: task.acceptNote } : {}),
    ...(task.acceptedBy !== undefined ? { acceptedBy: task.acceptedBy } : {}),
    ...(task.reportPending !== undefined ? { reportPending: task.reportPending } : {}),
    ...(task.awaitingAutoContinue !== undefined ? { awaitingAutoContinue: task.awaitingAutoContinue } : {}),
    ...(task.archivedAt !== undefined ? { archivedAt: task.archivedAt } : {}),
  }
}

/** PATCH /commander/board/tasks/:id（M2 人工改板：只允许 priority|title|requirement；异步合并注入 [board-edit]）。 */
export async function handleBoardPatch(deps: ApiDeps, taskId: string, body: unknown): Promise<JsonResult> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new ApiError('invalid_request', 'body must be an object')
  const input = body as Record<string, unknown>
  const result = await boardServiceOf(deps).patchTask(taskId, { field: input.field, value: input.value, editId: input.editId, requestId: input.requestId })
  if (!result.ok) {
    if ('invalid' in result && result.invalid) throw new ApiError('invalid_request', result.message, result.field !== undefined ? { field: result.field } : {})
    throw new ApiError('conflict', result.message)
  }
  return {
    status: 200,
    body: {
      ok: true,
      task: taskSummary(deps, result.task),
      boardEdit: result.boardEdit,
      duplicate: result.duplicate,
      rev: deps.sse.rev,
    },
  }
}

/**
 * POST /commander/board/tasks/:id/read（人查看详情 → 已读；Host 唯一写者）。
 * 写 config.boardRead 并广播 board.read.updated，桌面壳与 DSH 内看板共享同一份。
 * 同一轮已有待验收锚点不覆盖；进入 review 时锚点取 Host 的 statusEnteredAt。
 */
export async function handleBoardTaskRead(deps: ApiDeps, taskId: string): Promise<JsonResult> {
  const task = deps.stores.tasks.get(taskId)
  if (task === undefined) throw new ApiError('not_found', `task '${taskId}' not found`)
  const now = nowOf(deps)
  const round = task.round ?? 1
  let read: BoardTaskReadRecord = { lastSeenAt: now }
  let boardRead: BoardReadMap = {}
  await deps.stores.config.update((current) => {
    const prior = current.boardRead?.[taskId]
    read = { ...(prior ?? {}), lastSeenAt: now }
    if (task.status === 'review') {
      read.reviewRound = round
      read.reviewEnteredAt = prior?.reviewRound === round && prior.reviewEnteredAt !== undefined
        ? prior.reviewEnteredAt
        : deriveStatusEnteredAt(task)
    }
    boardRead = { ...(current.boardRead ?? {}), [taskId]: read }
    return { ...current, boardRead }
  }, now)
  deps.sse.broadcast('board.read.updated', { taskId, boardRead, rev: deps.sse.rev })
  return {
    status: 200,
    body: { ok: true, taskId, read, boardRead, rev: deps.sse.rev },
  }
}

/** POST /commander/tasks/:id/archive|restore（M2 回收站）。 */
export async function handleTaskAction(deps: ApiDeps, taskId: string, action: 'archive' | 'restore'): Promise<JsonResult> {
  const service = boardServiceOf(deps)
  const task = deps.stores.tasks.get(taskId)
  if (task === undefined) throw new ApiError('not_found', `task '${taskId}' not found`)
  const result = action === 'archive' ? await service.archiveTask(taskId) : await service.restoreTask(taskId)
  if (result.ok && action === 'archive') deps.onTaskSettled?.(taskId)
  if (!result.ok) {
    if ('invalid' in result && result.invalid) throw new ApiError('invalid_request', result.message)
    throw new ApiError('conflict', result.message)
  }
  return { status: 200, body: { ok: true, task: taskSummary(deps, result.task), duplicate: result.duplicate, rev: deps.sse.rev } }
}

/**
 * GET /commander/archive?limit=&cursor=&q=&status=&workspaceId=&from=&to=
 * （回收站列表，只读；m2m3-contract-patch §2.5.1）。
 */
export async function handleArchiveList(
  deps: ApiDeps,
  limitRaw?: string,
  cursorRaw?: string,
  qRaw?: string,
  statusRaw?: string,
  workspaceIdRaw?: string,
  fromRaw?: string,
  toRaw?: string,
): Promise<JsonResult> {
  const limit = limitRaw === undefined || limitRaw === '' ? 50 : Number(limitRaw)
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new ApiError('invalid_request', 'limit must be an integer in 1..100', { field: 'limit' })
  const cursor = cursorRaw === undefined || cursorRaw === '' ? NaN : Number(cursorRaw)
  if (cursorRaw !== undefined && cursorRaw !== '' && !Number.isFinite(cursor)) throw new ApiError('invalid_request', 'cursor must be a number', { field: 'cursor' })
  const q = (qRaw ?? '').trim()
  if (q.length > 100) throw new ApiError('invalid_request', 'q must be at most 100 characters', { field: 'q' })
  const status = statusRaw === undefined || statusRaw === '' ? undefined : statusRaw
  if (status !== undefined && status !== 'archived' && status !== 'cancelled') {
    throw new ApiError('invalid_request', 'status must be archived or cancelled', { field: 'status' })
  }
  const workspaceId = (workspaceIdRaw ?? '').trim()
  const parseMs = (raw: string | undefined, field: 'from' | 'to'): number | undefined => {
    if (raw === undefined || raw === '') return undefined
    const value = Number(raw)
    if (!Number.isFinite(value) || value < 0) throw new ApiError('invalid_request', `${field} must be a non-negative epoch ms`, { field })
    return value
  }
  const from = parseMs(fromRaw, 'from')
  const to = parseMs(toRaw, 'to')
  if (from !== undefined && to !== undefined && from >= to) {
    throw new ApiError('invalid_request', 'from must be smaller than to', { field: 'from' })
  }
  const result = boardServiceOf(deps).listArchive({
    limit,
    ...(Number.isFinite(cursor) ? { cursor } : {}),
    ...(q !== '' ? { q } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(workspaceId !== '' ? { workspaceId } : {}),
    ...(from !== undefined ? { from } : {}),
    ...(to !== undefined ? { to } : {}),
  })
  const archiveWorkspaceResolution = await resolveWorkspaceNames({
    ctx: deps.ctx,
    stores: deps.stores,
    ids: result.tasks.map((task: import('../../schema.ts').TaskRecord) => task.workspaceId),
  })
  return {
    status: 200,
    body: {
      ok: true,
      tasks: result.tasks.map((task: import('../../schema.ts').TaskRecord) => {
        const workspaceName = workspaceNameOfTask(task, archiveWorkspaceResolution.names)
        return {
          id: task.id,
          title: task.title,
          status: task.status,
          workspaceId: task.workspaceId,
          ...(workspaceName !== undefined ? { workspaceName } : {}),
          priority: task.priority,
          round: task.round ?? 1,
          sessionCount: task.assignments.length,
          createdAt: task.createdAt,
          updatedAt: task.updatedAt,
          lastActivityAt: task.lastActivityAt,
          ...(task.archivedAt !== undefined ? { archivedAt: task.archivedAt } : {}),
        }
      }),
      nextCursor: result.nextCursor,
      total: result.total,
      summary: result.summary,
      months: result.months,
      rev: deps.sse.rev,
    },
  }
}

/** GET /commander/sessions?workspaceId=…&limit=…（M1R：只读会话列表，供确认卡自定义 attach；不返回正文）。 */
export async function handleSessionsGet(deps: ApiDeps, workspaceId: string, limitRaw?: string): Promise<JsonResult> {
  if (workspaceId.trim() === '') throw new ApiError('invalid_request', 'workspaceId query parameter is required', { field: 'workspaceId' })
  const limit = limitRaw === undefined || limitRaw === '' ? 50 : Number(limitRaw)
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new ApiError('invalid_request', 'limit must be an integer in 1..100', { field: 'limit' })
  }
  // 性能：只按 limit 读取目标工作区会话（避免为整个工作区折叠标题）；truncated 用 registry id 总数近似。
  const result = await collectWorkspaceSessions({ ctx: deps.ctx, stores: deps.stores, workspaceId: workspaceId.trim(), maxSessions: limit })
  if (result.status === 'not_found') throw new ApiError('not_found', `workspace '${workspaceId}' not found`)
  const all = result.sessions.filter((session) => !session.archived)
  const truncated = (result.workspace.sessionIds?.length ?? all.length) > limit || all.length > limit
  const sessions = all.slice(0, limit).map((session) => ({
    sessionId: session.id,
    title: session.title,
    createdAt: session.createdAt,
    lastActiveAt: session.lastActiveAt,
    ...(session.contextUsage !== undefined ? { contextUsage: session.contextUsage } : {}),
    ...(session.model !== undefined ? { model: session.model } : {}),
    ...(session.agentPreset !== undefined ? { agentPreset: session.agentPreset } : {}),
    archived: false,
  }))
  return { status: 200, body: { ok: true, workspaceId: result.workspace.id, workspaceName: result.workspace.name, sessions, truncated, rev: deps.sse.rev } }
}

/** POST /commander/jev/test（M1：Host 侧最小探针；永不回传 Key）。 */
export async function handleJevTest(deps: ApiDeps, body: unknown): Promise<JsonResult> {
  const record = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>
  const config = deps.stores.config.get().jev
  const endpoint = typeof record.endpoint === 'string' && record.endpoint !== '' ? record.endpoint : config.endpoint
  const model = typeof record.model === 'string' && record.model !== '' ? record.model : config.model
  const envVar = typeof record.apiKeyEnv === 'string' && record.apiKeyEnv !== '' ? record.apiKeyEnv : config.envVar
  const timeoutRaw = record.timeoutMs
  const timeoutMs = typeof timeoutRaw === 'number' && Number.isFinite(timeoutRaw) ? Math.min(30_000, Math.max(500, Math.floor(timeoutRaw))) : config.timeoutMs
  const key = resolveJevKey(envVar)
  const requestId = `probe_${Date.now().toString(36)}`
  if (key.key === null) return { status: 200, body: { ok: false, code: 'jev_unavailable', message: `Jev API key env '${key.envVar}' is not set`, latencyMs: 0, requestId, apiKeyEnv: key.envVar, hasApiKey: false } }
  const probeBody = {
    model,
    state: { task: { title: 'probe', goal: 'probe' }, constraints: { allowedWorkspaces: ['probe_a', 'probe_b'] } },
    questions: {
      workspace: {
        type: 'choice',
        instructions: 'probe: which workspace?',
        criteria: { probe_a: { what: 'probe_a' }, probe_b: { what: 'probe_b' } },
      },
    },
  }
  const startedAt = performance.now()
  const result = await callJev({ endpoint, model, envVar, timeoutMs }, probeBody)
  const latencyMs = Math.round(performance.now() - startedAt)
  if (!result.ok) {
    return {
      status: 200,
      body: {
        ok: false,
        code: result.error?.code === 'no_key' ? 'jev_unavailable' : result.error?.code === 'auth' ? 'auth' : result.error?.code === 'timeout' ? 'timeout' : 'jev_unavailable',
        message: result.error?.message ?? 'Jev probe failed',
        latencyMs,
        requestId,
        apiKeyEnv: key.envVar,
        hasApiKey: true,
      },
    }
  }
  return { status: 200, body: { ok: true, latencyMs, model: result.model ?? model, requestId, apiKeyEnv: key.envVar, hasApiKey: true } }
}

export async function handleHealth(deps: ApiDeps): Promise<JsonResult> {
  const status = deps.binding.view().status
  return {
    status: 200,
    body: {
      ok: true,
      version: deps.version,
      panel: deps.panelPresence(),
      binding: status === 'bound' ? 'bound' : status === 'broken' ? 'broken' : 'unbound',
      // M4 加法字段：原生壳进程状态（旧客户端忽略即可）。
      ...(deps.nativeShellStatus === undefined ? {} : { nativeShell: deps.nativeShellStatus() }),
      ...(deps.nativeShellPid === undefined ? {} : { nativeShellPid: deps.nativeShellPid() }),
      // 启动时间线（重启后对照 prewarm.scheduledAt/lastAt/endedAt）：进程起点、apply 起点、ready、首请求、首个 SSE。
      ...(deps.timeline === undefined ? {} : {
        timeline: {
          ...deps.timeline,
          processStartedAt: Date.now() - Math.round(process.uptime() * 1000),
        },
      }),
      // 客户端首屏探针：connection 状态迁移、longtask、慢资源（last 15s/60s 快照）。
      ...(deps.clientTiming === undefined || deps.clientTiming.receivedAt === 0 ? {} : {
        clientTiming: { receivedAt: deps.clientTiming.receivedAt, payload: deps.clientTiming.payload },
      }),
    },
  }
}

export async function handleStateJson(deps: ApiDeps, options: { allowTitleColdRead?: boolean; suppressTitleWarm?: boolean } = {}): Promise<JsonResult> {
  // HTTP 快照（轮询/refresh）同样要过 rev 对齐：构建期间有广播时，旧 rev 的快照会被 Client 守卫丢弃。
  return { status: 200, body: { ok: true, ...(await snapshotAtHubRev(deps, options)) } }
}

/** 可展示 config 视图：不含 Jev Key 明文；绑定字段只读回显。 */
export function configView(config: ConfigRecord): Record<string, unknown> {
  const rotation = resolveRotation(config)
  return {
    commander: {
      workspaceId: config.commander.workspaceId,
      workspacePath: config.commander.workspacePath,
      sessionId: config.commander.sessionId,
      model: config.commander.model,
      ...(config.commander.agentPreset !== undefined ? { agentPreset: config.commander.agentPreset } : {}),
      rotation: {
        enabled: rotation.enabled,
        periodDays: rotation.periodDays,
        includeUserTail: rotation.includeUserTail,
        toolAudit: rotation.toolAudit,
        contextThresholdEnabled: rotation.contextThresholdEnabled,
        contextThresholdPct: rotation.contextThresholdPct,
        generation: rotation.generation,
        generationStartedAt: rotation.generationStartedAt,
      },
    },
    jev: {
      provider: config.jev.provider,
      endpoint: config.jev.endpoint,
      model: config.jev.model,
      apiKeyEnv: config.jev.envVar,
      workspaceThreshold: resolveJevThresholds(config.jev).workspace,
      sessionThreshold: resolveJevThresholds(config.jev).session,
      timeoutMs: config.jev.timeoutMs,
      autoDispatch: config.jev.autoDispatch === true,
      confirmTimeoutMinutes: resolveDispatchConfirmTimeoutMinutes(config.jev),
    },
    board: {
      ...config.board,
      dependencyDefaultMode: resolveDependencyDefaultMode(config.board),
    },
    sessionCache: resolveSessionCacheConfig(config.sessionCache),
    injection: { maxChars: resolveInjectionMaxChars(config.injection) },
    ui: config.ui,
    updatedAt: config.updatedAt,
  }
}

/**
 * GET /commander/config —— 只读展示视图（契约补丁无此路由；Client 设置页打开时会先探测它，
 * 缺失则回退默认值，见 packages/dsh-commander/src/client/store.ts loadConfig）。加法式只读路由，不写盘、不含 Jev Key。
 */
export async function handleConfigGet(deps: ApiDeps): Promise<JsonResult> {
  return { status: 200, body: { ok: true, config: configView(deps.stores.config.get()), rev: deps.sse.rev } }
}

export async function handleConfigPut(deps: ApiDeps, body: unknown): Promise<JsonResult> {
  const patch = validateConfigPatch(body)
  const config = await deps.stores.config.update((current) => {
    const next: ConfigRecord = { ...current, updatedAt: nowOf(deps) }
    if (patch.commander !== undefined) {
      const commanderNext = {
        ...current.commander,
        ...(patch.commander.model !== undefined ? { model: { ...current.commander.model, ...patch.commander.model } } : {}),
        ...(patch.commander.agentPreset !== undefined ? { agentPreset: patch.commander.agentPreset } : {}),
      }
      if (patch.commander.rotation !== undefined) {
        const currentRotation = current.commander.rotation
        const enabling = patch.commander.rotation.enabled === true && currentRotation?.enabled !== true
        const needsStart = enabling && (currentRotation?.generationStartedAt === undefined || currentRotation.generationStartedAt <= 0)
        commanderNext.rotation = patchRotation(currentRotation, {
          ...patch.commander.rotation,
          ...(needsStart ? { generationStartedAt: nowOf(deps) } : {}),
        }, nowOf(deps))
      }
      next.commander = commanderNext
    }
    if (patch.jev !== undefined) {
      next.jev = {
        ...current.jev,
        ...(patch.jev.endpoint !== undefined ? { endpoint: patch.jev.endpoint } : {}),
        ...(patch.jev.model !== undefined ? { model: patch.jev.model } : {}),
        ...(patch.jev.apiKeyEnv !== undefined ? { envVar: patch.jev.apiKeyEnv } : {}),
        ...(patch.jev.workspaceThreshold !== undefined ? { workspaceThreshold: patch.jev.workspaceThreshold } : {}),
        ...(patch.jev.sessionThreshold !== undefined ? { sessionThreshold: patch.jev.sessionThreshold } : {}),
        ...(patch.jev.timeoutMs !== undefined ? { timeoutMs: patch.jev.timeoutMs } : {}),
        ...(patch.jev.autoDispatch !== undefined ? { autoDispatch: patch.jev.autoDispatch } : {}),
        ...(patch.jev.confirmTimeoutMinutes !== undefined ? { confirmTimeoutMinutes: patch.jev.confirmTimeoutMinutes } : {}),
      }
    }
    if (patch.board !== undefined) {
      next.board = { ...current.board, ...patch.board }
    }
    if (patch.ui !== undefined) {
      next.ui = { ...current.ui, ...patch.ui }
    }
    if (patch.sessionCache !== undefined) {
      next.sessionCache = { ...current.sessionCache, ...patch.sessionCache }
    }
    if (patch.injection !== undefined) {
      next.injection = { ...current.injection, ...patch.injection }
    }
    return next
  }, nowOf(deps))
  deps.sse.broadcast('commander.config', configView(config))
  await broadcastSnapshot(deps)
  return { status: 200, body: { ok: true, config: configView(config), rev: deps.sse.rev } }
}

/**
 * POST /commander/cache/prewarm —— 手动触发会话缓存预热（无 body；与启动预热同一实例/单飞锁）。
 * 不等待预热完成（5 分钟预算可能远超 HTTP 超时），立即返回 runId/状态；进度看 metrics。
 * 鉴权与 GET /commander/state 一致（同源 /commander 前缀，无额外 token）。
 */
export async function handlePrewarmTrigger(deps: ApiDeps): Promise<JsonResult> {
  if (deps.prewarm === undefined) throw new ApiError('internal', 'session cache prewarm is unavailable')
  const result = deps.prewarm.trigger()
  return { status: 200, body: { ok: true, ...result, metrics: deps.prewarm.metrics() } }
}

export async function handleWorkspacesPut(deps: ApiDeps, body: unknown): Promise<JsonResult> {
  const parsed = validateWorkspacesBody(body)
  const registered = await listRegisteredWorkspaces(deps.ctx)
  const byId = new Map((registered ?? []).map((item) => [item.id, item]))
  const storedIds = new Set(deps.stores.workspaces.list().map((record) => record.id))
  const records: WorkspaceRecord[] = []
  for (const item of parsed.workspaces) {
    const found = byId.get(item.id)
    if (found === undefined && registered !== undefined) {
      // 设置页已打开的旧草案可能仍带着已删除工作区：忽略并随整体替换清掉残留配置，不报 unknown_workspace。
      if (storedIds.has(item.id)) continue
      throw new ApiError('unknown_workspace', `workspace '${item.id}' not found`, { field: 'workspaces' })
    }
    const record = defaultWorkspaceRecord({
      id: item.id,
      name: found === undefined ? item.id : found.name !== '' ? found.name : found.title !== '' ? found.title : item.id,
      path: found?.path ?? '',
    })
    records.push({
      ...record,
      allowed: item.allowed,
      summary: item.summary,
      summarySource: 'manual',
      ...(item.summary !== '' ? { summaryUpdatedAt: nowOf(deps) } : {}),
      ...(item.permissionPreset !== '' ? { permissionPreset: item.permissionPreset } : {}),
      capabilityPolicy: { ...record.capabilityPolicy, mode: item.policy },
    })
  }
  await deps.stores.workspaces.replaceAll(records)
  await broadcastSnapshot(deps)
  return { status: 200, body: { ok: true, workspaces: await buildWorkspaceViews(deps.ctx, deps.stores), rev: deps.sse.rev } }
}

export async function handleBindingPost(deps: ApiDeps, body: unknown): Promise<JsonResult> {
  const parsed = validateBindingBody(body)
  // 绑定前快照旧 commander：迁移只认「本次被替换掉的那个会话」，不碰其它 commander/工作会话。
  const fromSessionId = deps.binding.getConfig().commander.sessionId
  try {
    const view = parsed.mode === 'new'
      ? await deps.binding.bindNew({ ...(parsed.workspaceId !== undefined ? { workspaceId: parsed.workspaceId } : {}), ...(parsed.cwd !== undefined ? { cwd: parsed.cwd } : {}), ...(parsed.agentPreset !== undefined ? { agentPreset: parsed.agentPreset } : {}) })
      : await deps.binding.bindSelect({ ...(parsed.workspaceId !== undefined ? { workspaceId: parsed.workspaceId } : {}), sessionId: parsed.sessionId })
    let scheduleMigration: ScheduleMigrationResult | undefined
    if (fromSessionId !== '' && fromSessionId !== view.binding.sessionId) {
      // 绑定已成功：迁移是 post-commit 补偿，失败只告警，不回滚绑定。
      try {
        const migrate = deps.migrateSchedules ?? migrateCommanderSchedules
        scheduleMigration = await migrate({
          ctx: deps.ctx,
          fromSessionId,
          toSessionId: view.binding.sessionId,
          isCommanderSession: (candidate) => deps.stores.sessions.list().some((link) => link.sessionId === candidate && link.role === 'commander'),
          isCurrentCommander: (candidate) => deps.binding.getConfig().commander.sessionId === candidate,
          ...(deps.logger !== undefined ? { logger: deps.logger } : {}),
        })
      } catch (error: unknown) {
        scheduleMigration = scheduleMigrationFailure(fromSessionId, view.binding.sessionId, 'migration_threw')
        deps.logger?.warn?.(`[commander] binding schedule migration threw: ${String((error as Error)?.message ?? error)}`)
      }
    }
    deps.sse.broadcast('binding.updated', {
      binding: view.binding,
      commanderStatus: view.status,
      ...(scheduleMigration !== undefined ? { scheduleMigration } : {}),
      rev: deps.sse.rev,
    })
    return {
      status: 200,
      body: {
        ok: true,
        binding: view.binding,
        commanderStatus: view.status,
        ...(scheduleMigration !== undefined ? { scheduleMigration } : {}),
        rev: deps.sse.rev,
      },
    }
  } catch (error) {
    if (error instanceof BindingError) {
      throw new ApiError(error.code as never, error.message)
    }
    throw error
  }
}

/** `[dispatch-confirm]` 协议信封（Host 只用于 source 标记；执行仍由指挥官模型调用工具）。 */
interface DispatchConfirmEnvelope {
  action: string
  decisionId?: string
  taskId?: string
  target?: string
}

/** 解析确认卡文本；不是合法协议时返回 null（调用方转 400，不写任何会话事件）。 */
export function parseDispatchConfirmEnvelope(text: string): DispatchConfirmEnvelope | null {
  if (!text.startsWith('[dispatch-confirm]')) return null
  const lines = text.split(/\r?\n/)
  const rawAction = (lines[0] ?? '').slice('[dispatch-confirm]'.length).trim()
  if (rawAction === '') return null
  const fields: Record<string, string> = {}
  for (const line of lines.slice(1)) {
    // 一行可能携带多个 key=value（idLine 用空格分隔 decisionId/taskId）。
    for (const token of line.trim().split(/\s+/u)) {
      const at = token.indexOf('=')
      if (at <= 0) continue
      fields[token.slice(0, at)] = token.slice(at + 1)
    }
  }
  const action = /采用|adopt/iu.test(rawAction)
    ? 'adopt'
    : /自定义|custom/iu.test(rawAction)
      ? 'custom'
      : /取消|cancel/iu.test(rawAction)
        ? 'cancel'
        : rawAction
  return {
    action,
    ...(fields.decisionId !== undefined && fields.decisionId !== '' ? { decisionId: fields.decisionId } : {}),
    ...(fields.taskId !== undefined && fields.taskId !== '' ? { taskId: fields.taskId } : {}),
    ...(fields.target !== undefined && fields.target !== '' ? { target: fields.target } : {}),
  }
}

const DISPATCH_ACTION_LABEL: Record<string, string> = {
  adopt: '采用建议',
  custom: '自定义',
  cancel: '取消',
}

export async function handleMessagePost(deps: ApiDeps, body: unknown): Promise<JsonResult> {
  const parsed = validateMessageBody(body)
  // R1 兜底：到点且边界安全时先换任，消息落到新会话；失败静默，不影响投递。
  if (deps.rotation !== undefined) {
    try {
      await deps.rotation.beforeDeliver()
    } catch {
      /* 轮换失败不阻塞用户消息 */
    }
  }
  if (parsed.injection === 'dispatch-confirm') {
    const envelope = parseDispatchConfirmEnvelope(parsed.text)
    if (envelope === null) {
      throw new ApiError('invalid_request', "injection='dispatch-confirm' requires text starting with '[dispatch-confirm] <action>'")
    }
    try {
      const task = envelope.taskId === undefined ? undefined : deps.stores.tasks.get(envelope.taskId)
      const round = task?.round ?? 1
      const result = await deps.deliverer.deliverContextMessage(parsed.text, parsed.requestId, {
        kind: 'commander-dispatch-confirm',
        summary: `派发确认 · ${DISPATCH_ACTION_LABEL[envelope.action] ?? envelope.action}`,
        previewTitle: buildInjectionPreviewTitle(
          'dispatch-confirm',
          task === undefined ? { id: envelope.taskId } : { title: task.title, id: task.id },
          '',
          task === undefined ? undefined : round,
        ),
        metadata: {
          protocol: 'dispatch-confirm',
          action: envelope.action,
          ...(envelope.decisionId !== undefined ? { decisionId: envelope.decisionId } : {}),
          ...(envelope.taskId !== undefined ? { taskId: envelope.taskId } : {}),
          ...(envelope.target !== undefined ? { target: envelope.target } : {}),
        },
        // 仅确认卡上下文：指挥官仍在 running 时走 next-step inbox（steer），
        // 当前回合下一个安全 step 就送达；idle/未知/无 steer 回退既有 followup。
        steerWhileRunning: true,
      })
      // 上下文注入不进消息环、不广播 commander.message：主对话渲染成上下文卡，面板也不产生用户气泡。
      return {
        status: 200,
        body: {
          ok: true,
          requestId: parsed.requestId,
          messageId: parsed.requestId,
          sessionId: result.sessionId,
          accepted: result.accepted,
          queued: result.queued,
          busy: deps.getStatus().busy,
          injection: 'dispatch-confirm',
          rev: deps.sse.rev,
        },
      }
    } catch (error) {
      if (error instanceof DeliverError) throw new ApiError(error.code, error.message)
      throw error
    }
  }
  // 先分配 order 写入 user echo（architect M5：避免 assistant 先回造成 order 倒置）；prompt 失败时回滚。
  const userMessage = deps.messages.reserve({ messageId: parsed.requestId, role: 'user', text: parsed.text, at: nowOf(deps) })
  try {
    const result = await deps.deliverer.deliverUserMessage(parsed.text, parsed.requestId)
    if (userMessage !== null) deps.sse.broadcast('commander.message', userMessage)
    return {
      status: 200,
      body: {
        ok: true,
        requestId: parsed.requestId,
        messageId: parsed.requestId,
        sessionId: result.sessionId,
        accepted: result.accepted,
        queued: result.queued,
        busy: deps.getStatus().busy,
        rev: deps.sse.rev,
      },
    }
  } catch (error) {
    deps.messages.remove(parsed.requestId) // 失败不产生幽灵消息（契约 §1.3-6）
    if (error instanceof DeliverError) throw new ApiError(error.code, error.message)
    throw error
  }
}


/** POST /commander/tasks/:id/accept（人专用：仅 review→done；body.note = 可选交接说明）。 */
export async function handleTaskAccept(deps: ApiDeps, taskId: string, body?: unknown): Promise<JsonResult> {
  if (deps.taskActions === undefined) throw new ApiError('internal', 'task actions are unavailable')
  const input = typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {}
  if (input.note !== undefined && typeof input.note !== 'string') throw new ApiError('invalid_request', 'note must be a string')
  const note = typeof input.note === 'string' ? input.note : undefined
  const result = await deps.taskActions.accept(taskId, note !== undefined ? { note } : {})
  if (!result.ok) throw new ApiError(result.kind, result.message)
  return { status: 200, body: { ok: true, task: taskSummary(deps, result.task), duplicate: result.duplicate, rev: deps.sse.rev } }
}

/**
 * POST /commander/tasks/:id/dependencies/:depId/unlock（人专用）：
 * 改一条依赖边的放行档位。body {unlock:'done'|'report', expectedRevision?, reset?}。
 * 放宽（done→report）的二次确认在客户端；Host 只校验 + 落库 + 审计（timeline gate）+ 重新入队。
 */
export async function handleTaskDependencyUnlock(deps: ApiDeps, taskId: string, depId: string, body?: unknown): Promise<JsonResult> {
  const input = typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {}
  const mode = input.unlock
  if (mode !== 'done' && mode !== 'report') throw new ApiError('invalid_request', 'unlock must be "done" | "report"')
  const reset = input.reset === true
  if (input.reset !== undefined && typeof input.reset !== 'boolean') throw new ApiError('invalid_request', 'reset must be a boolean')
  if (input.expectedRevision !== undefined && (!Number.isInteger(input.expectedRevision) || (input.expectedRevision as number) < 1)) {
    throw new ApiError('invalid_request', 'expectedRevision must be a positive integer')
  }
  const task = deps.stores.tasks.get(taskId)
  if (task === undefined) throw new ApiError('not_found', `task '${taskId}' not found`)
  if (!(task.dependsOn ?? []).includes(depId)) throw new ApiError('invalid_request', `'${depId}' is not a dependency of '${taskId}'`)
  const dependency = deps.stores.tasks.get(depId)
  // reset 不再固定回 done：回到设置页当前配置的默认档位（旧配置=done，行为不变）。
  const configuredDefault = resolveDependencyDefaultMode(deps.stores.config.get().board)
  const beforeStored = task.unlock?.[depId]
  const beforeMode = edgeMode(task, depId)
  // 缺省键等价 done；reset 且默认 done 时删除键，其它情况写目标档位。
  const targetStored: 'done' | 'report' | undefined = reset && configuredDefault === 'done' ? undefined : (reset ? configuredDefault : mode)
  if (beforeStored === targetStored) {
    return { status: 200, body: { ok: true, task: taskSummary(deps, task), duplicate: true, rev: deps.sse.rev } }
  }
  const changedAfter: 'done' | 'report' | 'default' = reset ? 'default' : mode
  const at = nowOf(deps)
  let updated: TaskRecord | undefined
  try {
    updated = await deps.stores.tasks.update(taskId, (current) => {
      const nextUnlock = { ...(current.unlock ?? {}) }
      if (targetStored === undefined) delete nextUnlock[depId]
      else nextUnlock[depId] = targetStored
      const closedNote = upstreamClosed(dependency) ? '（上游已取消/归档，该边视为已满足）' : ''
      const defaultLabel = configuredDefault === 'report' ? '报告后' : '验收后'
      const text = changedAfter === 'default'
        ? `依赖档位：恢复默认「${defaultLabel}」· 上游${dependency?.title ?? depId}${closedNote}`
        : `依赖档位：上游${dependency?.title ?? depId} → ${changedAfter === 'report' ? '报告后放行' : '验收后放行'}${closedNote}`
      const { unlock: _oldUnlock, ...rest } = current
      void _oldUnlock
      return {
        ...rest,
        ...(Object.keys(nextUnlock).length > 0 ? { unlock: nextUnlock } : {}),
        updatedAt: at,
        timeline: [...current.timeline, {
          at,
          type: 'gate' as const,
          actor: 'user' as const,
          text,
          changes: [{ field: `unlock.${depId}`, before: beforeStored ?? (configuredDefault === 'done' ? 'default' : beforeMode), after: changedAfter }],
        }].slice(-100),
      }
    }, typeof input.expectedRevision === 'number' ? input.expectedRevision : task.version)
  } catch (error) {
    if ((error as { name?: string }).name === 'VersionConflictError') throw new ApiError('conflict', '任务已变化，请刷新后重试')
    throw error
  }
  deps.onTaskChanged?.(updated)
  await deps.dependencyNotifier?.afterGateChanged?.(taskId)
  return { status: 200, body: { ok: true, task: taskSummary(deps, updated), duplicate: false, rev: deps.sse.rev } }
}

/** 人用依赖全量替换：写事务内复检失败的内部错误（不会重试）。 */
class DependencyWriteError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DependencyWriteError'
  }
}

/**
 * POST /commander/tasks/:id/dependencies（人专用，2026-12-10 方案 A）：
 * 全量替换 dependsOn，允许 draft/proposed/queued/running/review/blocked(任意 round)。
 * 只影响下一次派发（首派/续派/返工），不打断当前会话；终态与 pending dispatch 拒绝。
 * body {dependsOn: string[], expectedRevision?: number, reason?: string}。
 * 复用 validateDependsOn（≤20/无自环/无重复/无环/目标合法），写事务内再校验一次；CAS 冲突 409。
 */
export async function handleTaskDependenciesSet(deps: ApiDeps, taskId: string, body?: unknown): Promise<JsonResult> {
  const input = typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {}
  if (!Array.isArray(input.dependsOn)) throw new ApiError('invalid_request', 'dependsOn must be an array of task ids')
  if (input.expectedRevision !== undefined && (!Number.isInteger(input.expectedRevision) || (input.expectedRevision as number) < 1)) {
    throw new ApiError('invalid_request', 'expectedRevision must be a positive integer')
  }
  if (input.reason !== undefined && typeof input.reason !== 'string') throw new ApiError('invalid_request', 'reason must be a string')
  const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 200) : undefined
  const task = deps.stores.tasks.get(taskId)
  if (task === undefined) throw new ApiError('not_found', `task '${taskId}' not found`)
  if (!dependencyEditable(task)) {
    throw new ApiError('invalid_request', `依赖只能在非终态任务上编辑，当前 ${task.status}（只看人用入口；指挥官工具守卫不变）`)
  }
  const pending = deps.getPendingDispatch?.() as { taskId?: unknown } | null | undefined
  if (pending !== null && pending !== undefined && pending.taskId === taskId) {
    throw new ApiError('conflict', '该任务有待确认派发，请先处理确认卡或取消；补边不能与确认卡竞态')
  }
  const lookup = (id: string): TaskRecord | undefined => deps.stores.tasks.get(id)
  const precheck = validateDependsOn(taskId, input.dependsOn, lookup, deps.stores.tasks.list())
  if (!precheck.ok) throw new ApiError('invalid_request', precheck.message)
  const before = task.dependsOn ?? []
  if (before.length === precheck.dependsOn.length && before.every((id, index) => id === precheck.dependsOn[index])) {
    return { status: 200, body: { ok: true, task: taskSummary(deps, task), duplicate: true, before, rev: deps.sse.rev } }
  }
  const at = nowOf(deps)
  let updated: TaskRecord | undefined
  try {
    updated = await deps.stores.tasks.update(taskId, (current) => {
      // 写事务内复检：单进程下 mutate 同步执行，消除「预检通过、写时成环」的窗口。
      const recheck = validateDependsOn(current.id, input.dependsOn, lookup, deps.stores.tasks.list())
      if (!recheck.ok) throw new DependencyWriteError(recheck.message)
      const nextUnlock = normalizeUnlock(recheck.dependsOn, current.unlock) ?? {}
      // 新增边（含人用补录）按设置页默认档位创建；已有边保留原档位。
      const defaultMode = resolveDependencyDefaultMode(deps.stores.config.get().board)
      if (defaultMode === 'report') {
        for (const id of recheck.dependsOn) {
          if (!(current.dependsOn ?? []).includes(id) && nextUnlock[id] === undefined) nextUnlock[id] = 'report'
        }
      }
      const {
        dependsOn: oldDependsOn,
        dependencyNotifiedAt: _oldNotifiedAt,
        unlock: _oldUnlock,
        ...rest
      } = current
      void _oldNotifiedAt
      void _oldUnlock
      const started = current.status === 'queued' || current.status === 'running' || current.status === 'review' || current.status === 'blocked'
      const prefix = started ? '用户补依赖（任务已开工）' : '用户编辑依赖'
      const next: TaskRecord = {
        ...rest,
        ...(recheck.dependsOn.length > 0 ? { dependsOn: recheck.dependsOn } : {}),
        updatedAt: at,
        lastActivityAt: at,
        timeline: appendTimeline(current.timeline, buildDependencyTimeline({
          at,
          actor: 'user',
          prefix,
          before: oldDependsOn ?? [],
          after: recheck.dependsOn,
          titleOf: (id) => lookup(id)?.title,
          ...(reason !== undefined && reason !== '' ? { reason } : {}),
        })),
      }
      if (Object.keys(nextUnlock).length > 0) next.unlock = nextUnlock
      return next
    }, typeof input.expectedRevision === 'number' ? input.expectedRevision : task.version)
  } catch (error) {
    if (error instanceof DependencyWriteError) throw new ApiError('invalid_request', error.message)
    if ((error as { name?: string }).name === 'VersionConflictError') throw new ApiError('conflict', '任务已变化，请刷新后重试')
    throw error
  }
  deps.onTaskChanged?.(updated)
  // 先记静默依赖变更（下一轮 [task-dependencies-changed]）；再补投可行动提醒（followup），
  // 保证即使 unblocked 触发的回合立刻进入 pre-step，也能看到本次依赖事实。
  deps.onDependenciesChanged?.({
    taskId,
    title: updated.title,
    status: updated.status,
    at: updated.updatedAt,
    before: [...before],
    after: [...(updated.dependsOn ?? [])],
    ...(reason !== undefined && reason !== '' ? { reason } : {}),
    ...(updated.round !== undefined ? { round: updated.round } : {}),
  })
  // 先写边、再补投：注入里的 dependsOn 与 commander_task_get 一致。
  await deps.dependencyNotifier?.afterDependenciesBackfilled?.(taskId)
  return { status: 200, body: { ok: true, task: taskSummary(deps, updated), duplicate: false, before, rev: deps.sse.rev } }
}

/** POST /commander/tasks/:id/cancel（人专用：非终态→cancelled；先停会话，失败不落状态）。 */
export async function handleTaskCancel(deps: ApiDeps, taskId: string): Promise<JsonResult> {
  const result = await boardServiceOf(deps).cancelTask(taskId)
  if (!result.ok) throw new ApiError('conflict', result.message)
  deps.onTaskSettled?.(taskId)
  return { status: 200, body: { ok: true, task: taskSummary(deps, result.task), duplicate: result.duplicate, rev: deps.sse.rev } }
}

/** POST /commander/tasks/:id/pause（人专用：停 running/queued/blocked 会话；running/queued → blocked(manual)）。 */
export async function handleTaskPause(deps: ApiDeps, taskId: string): Promise<JsonResult> {
  const result = await boardServiceOf(deps).pauseTask(taskId)
  if (!result.ok) throw new ApiError('conflict', result.message)
  return { status: 200, body: { ok: true, task: taskSummary(deps, result.task), duplicate: result.duplicate, rev: deps.sse.rev } }
}

/**
 * POST /commander/tasks/:id/repair-reply（人专用「补投回报」）：
 * running 任务且当前轮会话最后一轮已结束 → 重投带正确 taskId 的 [session-reply]；
 * 只重投，不写任务状态（仍由指挥官 commander_task_report 收尾）。
 */
export async function handleTaskRepairReply(deps: ApiDeps, taskId: string): Promise<JsonResult> {
  if (deps.repairTaskReply === undefined) throw new ApiError('internal', 'reply repair is unavailable')
  const result = await deps.repairTaskReply(taskId)
  if (result.status === 'injected') {
    return {
      status: 200,
      body: { ok: true, taskId: result.taskId, sessionId: result.sessionId, turnId: result.turnId, seq: result.seq, truncated: result.truncated, duplicate: false },
    }
  }
  if (result.reason === 'task_missing') throw new ApiError('not_found', `task '${taskId}' not found`)
  if (result.reason === 'delivery_failed') throw new ApiError('delivery_failed', '补投完成回报失败：指挥官会话不可投递，请稍后重试或检查绑定')
  if (result.reason === 'duplicate') {
    return { status: 200, body: { ok: true, taskId, duplicate: true } }
  }
  const messages: Record<'not_running' | 'no_session' | 'no_reply' | 'turn_running', string> = {
    not_running: '只有 running 或「待报」（回合结束自动待验收）的任务可以补投回报；该任务当前不是这两种状态',
    no_session: '任务没有当前轮主会话，无法补投',
    no_reply: '没有找到该任务的派发记录或工作会话回复，无法补投；可改用暂停/受阻流程',
    turn_running: '该任务的回合仍在运行，等结束或停止后再补投',
  }
  throw new ApiError('conflict', messages[result.reason])
}

/** POST /commander/tasks/:id/continue（M5 人专用：只写批注并通知指挥官，不改状态）；/rework 为兼容别名。 */
export async function handleTaskContinue(deps: ApiDeps, taskId: string, body: unknown): Promise<JsonResult> {
  if (deps.taskActions === undefined) throw new ApiError('internal', 'task actions are unavailable')
  const input = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {}
  const result = await deps.taskActions.requestContinue(taskId, input.comment, input.requestId)
  if (!result.ok) throw new ApiError(result.kind, result.message)
  return {
    status: 200,
    body: { ok: true, task: taskSummary(deps, result.task), notified: result.notified, duplicate: result.duplicate, rev: deps.sse.rev },
  }
}

/** POST /commander/tasks/:id/comments（人专用通用评论：独立落库 + [task-comment] context 注入）。 */
export async function handleTaskCommentPost(deps: ApiDeps, taskId: string, body: unknown): Promise<JsonResult> {
  if (deps.taskComments === undefined) throw new ApiError('internal', 'task comments are unavailable')
  const input = validateTaskCommentBody(body)
  const result = await deps.taskComments.comment({ taskId, text: input.text, requestId: input.requestId })
  if (!result.ok) throw new ApiError(result.code === 'unknown_task' ? 'not_found' : result.code, result.message)
  return {
    status: 200,
    body: {
      ok: true,
      taskId: result.task.id,
      commentId: result.comment.id,
      notified: result.notified,
      duplicate: result.duplicate,
      ...(result.notice === undefined ? {} : { message: result.notice }),
      rev: deps.sse.rev,
    },
  }
}


/** 会话转录里的一张附件图：元数据 + Host 签名 URL；没有 sessionImages 服务时只有元数据。 */
export interface TranscriptImage {
  attachmentId: string
  mediaType: string
  bytes: number
  width: number
  height: number
  name?: string
  url?: string
}

/**
 * GET /commander/session-transcript?sessionId=&limit= —— 原生壳的只读会话窗口。
 * 从会话事件里取真实 user/assistant 文本（跳过注入/系统来源）与图片附件，最多 200 条。
 * 图片块不参与 text；纯图片消息也会保留（`text` 为空串）。
 */
export async function handleSessionTranscript(deps: ApiDeps, sessionId: string, limitRaw: string | null): Promise<{ status: number; body: unknown }> {
  if (sessionId.trim() === '') throw new ApiError('invalid_request', 'sessionId is required', { field: 'sessionId' })
  const parsed = Number(limitRaw ?? '80')
  const limit = Number.isFinite(parsed) ? Math.min(200, Math.max(1, Math.floor(parsed))) : 80
  const events: SessionEventLike[] = await readSessionEvents(deps.ctx, sessionId)
  const messages: Array<{ role: 'user' | 'assistant'; text: string; at?: number; images?: TranscriptImage[] }> = []
  for (const event of events) {
    if (event.type !== 'user/message' && event.type !== 'assistant/message') continue
    const data = (event.data ?? {}) as Record<string, unknown>
    const message = (data.message ?? data) as Record<string, unknown>
    const content = message.content
    if (!Array.isArray(content)) continue
    const texts: string[] = []
    const images: TranscriptImage[] = []
    for (const block of content) {
      if (typeof block !== 'object' || block === null) continue
      const record = block as { type?: string; text?: string; attachment?: unknown }
      if (record.type === 'text' && typeof record.text === 'string') texts.push(record.text)
      if (record.type === 'image') {
        const ref = imageRefOf(record.attachment)
        if (ref === undefined) continue
        const url = deps.sessionImages?.attachmentUrl(sessionId, ref)
        images.push({ ...ref, ...(url === undefined ? {} : { url }) })
      }
    }
    const text = texts.join('').trim()
    if (text.length === 0 && images.length === 0) continue
    if (event.type === 'user/message') {
      const source = (data as { source?: { kind?: string } }).source
      if (source?.kind !== undefined && source.kind !== 'user') continue
      messages.push({
        role: 'user',
        text,
        ...(images.length > 0 ? { images } : {}),
        ...(typeof event.time === 'number' ? { at: event.time } : {}),
      })
    } else {
      messages.push({
        role: 'assistant',
        text,
        ...(images.length > 0 ? { images } : {}),
        ...(typeof event.time === 'number' ? { at: event.time } : {}),
      })
    }
  }
  return { status: 200, body: { ok: true, sessionId, messages: messages.slice(-limit) } }
}

/**
 * POST /commander/rotation（R1）——手动/强制换任。
 * `force=true` 跳过周期与活动判定；`enabled=false` 时恒 409 rotation_disabled。
 */
export async function handleRotation(deps: ApiDeps, body: unknown): Promise<JsonResult> {
  if (deps.rotation === undefined) throw new ApiError('rotation_disabled', 'rotation service is unavailable')
  const parsed = validateRotationBody(body)
  try {
    const result = await deps.rotation.rotate({ force: parsed.force, reason: 'manual' })
    return {
      status: 200,
      body: {
        ok: true,
        rotated: result.rotated,
        ...(result.reason !== undefined ? { reason: result.reason } : {}),
        ...(result.trigger !== undefined ? { trigger: result.trigger } : {}),
        generation: result.generation,
        rotation: result.rotation,
        ...(result.sessionId !== '' ? { sessionId: result.sessionId } : {}),
        ...(result.previousSessionId !== undefined ? { previousSessionId: result.previousSessionId } : {}),
        ...(result.startedAt !== undefined ? { startedAt: result.startedAt } : {}),
        ...(result.brief !== undefined ? { brief: result.brief } : {}),
        ...(result.scheduleMigration !== undefined ? { scheduleMigration: result.scheduleMigration } : {}),
        rev: deps.sse.rev,
      },
    }
  } catch (error) {
    if (error instanceof RotationError) {
      throw new ApiError(error.code, error.message, error.code === 'rotation_failed' ? { retryable: true } : {})
    }
    throw error
  }
}
