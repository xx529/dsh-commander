// M2 看板 Host 集成：PATCH/boardEdits/30s 合并注入、archive/restore/archive list、详情。
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { defaultWorkspaceRecord, type TaskRecord } from '../../src/host/schema.ts'
import { createFakeCtx, createFakeSessionController, createFakeSessionQuery, createFakeStorageDomain, createFakeWebServer, createFakeWorkspaceRegistry } from '../fakes/fakes.ts'
import { resetSessionContentMetrics, sessionContentMetrics } from '../../src/host/session/session-content.ts'

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

async function setup(options: { mergeMs?: number; services?: Record<string, unknown> } = {}) {
  const previous = process.env.COMMANDER_BOARD_MERGE_MS
  if (options.mergeMs !== undefined) process.env.COMMANDER_BOARD_MERGE_MS = String(options.mergeMs)
  const storage = createFakeStorageDomain()
  const webServer = createFakeWebServer()
  const controller = createFakeSessionController()
  // 可注入的 live 指挥官 agent（上下文注入路径）；缺省时投递回退 sessionController.prompt。
  let liveAgent: { followup(message: unknown): void } | undefined
  const agents = { get: () => liveAgent, list: () => [] }
  const setLiveAgent = (agent: { followup(message: unknown): void } | undefined): void => {
    liveAgent = agent
  }
  const ctx = createFakeCtx({
    services: {
      ...(options.services ?? {}),
      storageDomain: storage,
      webServer,
      sessionController: controller,
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-a', name: 'A', path: '/tmp/a', sessionIds: [] }]),
      agents,
    },
  })
  await apply(ctx)
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  await stores.workspaces.replaceAll([{ ...defaultWorkspaceRecord({ id: 'ws-a', name: 'A', path: '/tmp/a' }), allowed: true }])
  // 绑定指挥官（注入投递需要有效绑定；fake create 返回 session-fake-1）
  const bound = await webServer.invoke('POST', '/commander/binding', { mode: 'new', cwd: '/tmp/commander-ws', requestId: 'req_m2_bind' })
  assert.equal(bound.status, 200)
  const restoreEnv = (): void => {
    if (previous === undefined) delete process.env.COMMANDER_BOARD_MERGE_MS
    else process.env.COMMANDER_BOARD_MERGE_MS = previous
  }
  return { storage, domain, webServer, controller, stores, ctx, restoreEnv, setLiveAgent }
}

function seedTask(stores: ReturnType<typeof createStores>, overrides: Partial<TaskRecord> = {}): TaskRecord {
  const task: TaskRecord = {
    v: 1,
    id: 'task_m2_1',
    title: 'M2 任务',
    goal: '看板验证',
    status: 'proposed',
    workspaceId: 'ws-a',
    priority: 'normal',
    commandId: '',
    assignments: [],
    acceptance: [],
    timeline: [{ at: 1, type: 'created', text: 'created' }],
    version: 1,
    createdAt: 1,
    updatedAt: 1,
    lastActivityAt: 1,
    ...overrides,
  }
  void stores.tasks.put(task)
  return task
}

test('PATCH board: status is rejected (no drag); priority/title still write task + board_edits', async () => {
  const host = await setup({ mergeMs: 20 })
  try {
    seedTask(host.stores)
    const statusPatch = await host.webServer.invoke('PATCH', '/commander/board/tasks/task_m2_1', {
      field: 'status', value: 'running', editId: 'edit_00000000000000000000000000000001', requestId: 'req_m2_patch_1',
    })
    assert.equal(statusPatch.status, 400)
    assert.equal((statusPatch.body as { code: string }).code, 'invalid_request')
    assert.equal(host.stores.tasks.get('task_m2_1')?.status, 'proposed')
    assert.equal(host.stores.boardEdits.list().length, 0)
    const response = await host.webServer.invoke('PATCH', '/commander/board/tasks/task_m2_1', {
      field: 'priority', value: 'high', editId: 'edit_00000000000000000000000000000002', requestId: 'req_m2_patch_2',
    })
    assert.equal(response.status, 200)
    const body = response.body as { ok: boolean; task: { priority: string } & Record<string, unknown>; boardEdit: { editId: string; injectedAt: number | null }; rev: number }
    assert.equal(body.ok, true)
    assert.equal(body.task.priority, 'high')
    assert.equal('stale' in body.task, false) // 2026-11-24：看板不再下发 stale
    assert.equal(body.boardEdit.injectedAt, null)
    assert.equal(typeof body.rev, 'number')
    assert.equal(host.stores.tasks.get('task_m2_1')?.priority, 'high')
    const edits = host.stores.boardEdits.list().filter((edit) => edit.taskId === 'task_m2_1')
    assert.equal(edits.length, 1)
    assert.equal(edits[0]?.field, 'priority')
    assert.equal(edits[0]?.before, 'normal')
    assert.equal(edits[0]?.after, 'high')
    assert.equal(edits[0]?.actor, 'user')
  } finally {
    host.restoreEnv()
  }
})

test('PATCH board: any status target is 400 invalid_request; illegal field 400; unknown task 409', async () => {
  const host = await setup({ mergeMs: 20 })
  try {
    seedTask(host.stores)
    for (const [index, value] of ['done', 'archived', 'review', 'queued', 'cancelled'].entries()) {
      const response = await host.webServer.invoke('PATCH', '/commander/board/tasks/task_m2_1', { field: 'status', value, editId: `edit_status_${String(index)}` })
      assert.equal(response.status, 400, JSON.stringify(response.body))
      assert.equal((response.body as { code: string }).code, 'invalid_request')
    }
    const invalid = await host.webServer.invoke('PATCH', '/commander/board/tasks/task_m2_1', { field: 'nope', value: 1, editId: 'edit_nope' })
    assert.equal(invalid.status, 400)
    assert.equal((invalid.body as { code: string }).code, 'invalid_request')
    const missing = await host.webServer.invoke('PATCH', '/commander/board/tasks/task_missing', { field: 'priority', value: 'high', editId: 'edit_missing' })
    assert.equal(missing.status, 409)
  } finally {
    host.restoreEnv()
  }
})

test('PATCH board: same editId is idempotent (no duplicate edit/injection)', async () => {
  const host = await setup({ mergeMs: 20 })
  try {
    seedTask(host.stores)
    const body = { field: 'priority', value: 'high', editId: 'edit_idem_1', requestId: 'req_m2_idem_1' }
    const first = await host.webServer.invoke('PATCH', '/commander/board/tasks/task_m2_1', body)
    // 同 requestId → 服务端 5min LRU 直接回放首次响应（不重复写）
    const replayed = await host.webServer.invoke('PATCH', '/commander/board/tasks/task_m2_1', body)
    // 同 editId + 新 requestId → 服务层幂等（duplicate:true，不重复写/不重复注入）
    const second = await host.webServer.invoke('PATCH', '/commander/board/tasks/task_m2_1', { ...body, requestId: 'req_m2_idem_2' })
    assert.equal(first.status, 200)
    assert.equal(replayed.status, 200)
    assert.deepEqual(replayed.body, first.body)
    assert.equal(second.status, 200)
    assert.equal((second.body as { duplicate: boolean }).duplicate, true)
    assert.equal(host.stores.boardEdits.list().filter((edit) => edit.id === 'edit_idem_1').length, 1)
    await sleep(60)
    const prompts = host.controller.prompts.filter((prompt) => String((prompt.content as Array<{ text: string }>)[0]?.text ?? '').includes('[board-edit]'))
    assert.equal(prompts.length, 1) // 合并窗口只注入一次
  } finally {
    host.restoreEnv()
  }
})

test('PATCH board: 30s 合并窗口内多条 edit 合并为一条 [board-edit] 注入（最终态）', async () => {
  const host = await setup({ mergeMs: 30 })
  try {
    seedTask(host.stores)
    await host.webServer.invoke('PATCH', '/commander/board/tasks/task_m2_1', { field: 'title', value: '新标题', editId: 'edit_merge_1', requestId: 'req_m2_merge_1' })
    await host.webServer.invoke('PATCH', '/commander/board/tasks/task_m2_1', { field: 'priority', value: 'urgent', editId: 'edit_merge_2', requestId: 'req_m2_merge_2' })
    await host.webServer.invoke('PATCH', '/commander/board/tasks/task_m2_1', { field: 'requirement', value: '任务板关联与需求层', editId: 'edit_merge_3', requestId: 'req_m2_merge_3' })
    await sleep(120)
    const prompts = host.controller.prompts.filter((prompt) => String((prompt.content as Array<{ text: string }>)[0]?.text ?? '').includes('[board-edit]'))
    assert.equal(prompts.length, 1, 'merged into one injection')
    const text = String((prompts[0]?.content as Array<{ text: string }>)[0]?.text)
    assert.match(text, /editIds=edit_merge_1,edit_merge_2,edit_merge_3/)
    assert.match(text, /injectionKey=/)
    assert.match(text, /title: M2 任务 → 新标题/)
    assert.match(text, /priority: normal → urgent/)
    assert.match(text, /requirement:  → 任务板关联与需求层/)
    assert.match(text, /不要回滚用户改动/)
    const edits = host.stores.boardEdits.list().filter((edit) => edit.taskId === 'task_m2_1')
    assert.ok(edits.every((edit) => edit.injectedAt !== undefined), 'injectedAt written after delivery')
    assert.ok(edits.some((edit) => edit.injectionKey !== undefined))
  } finally {
    host.restoreEnv()
  }
})

test('task detail adds boardEdits/archivedAt; state excludes archived + archiveSummary; no stale field', async () => {
  const host = await setup({ mergeMs: 20 })
  try {
    // 长静默任务（running 且 21min 无活动）：历史 stale 判定会置 true，移除后不得出现该字段。
    seedTask(host.stores, { status: 'running', lastActivityAt: Date.now() - 21 * 60 * 1000 })
    await host.webServer.invoke('PATCH', '/commander/board/tasks/task_m2_1', { field: 'priority', value: 'high', editId: 'edit_detail_1', requestId: 'req_m2_detail_1' })
    const detail = await host.webServer.invoke('GET', '/commander/tasks/task_m2_1')
    assert.equal(detail.status, 200)
    const detailBody = detail.body as { boardEdits: Array<{ editId: string; field: string; injectedAt: number | null }> } & Record<string, unknown>
    assert.equal('stale' in detailBody, false)
    assert.equal(detailBody.boardEdits[0]?.editId, 'edit_detail_1')
    assert.equal(detailBody.boardEdits[0]?.field, 'priority')
    const state = await host.webServer.invoke('GET', '/commander/state')
    const stateBody = state.body as { tasks: Array<{ id: string; createdAt?: number; acceptanceCount: number; evidenceInsufficientCount: number } & Record<string, unknown>>; archiveSummary: { archivedCount: number; cancelledCount: number }; counts: Record<string, number> }
    const view = stateBody.tasks.find((task) => task.id === 'task_m2_1')
    assert.equal(view !== undefined && 'stale' in view, false)
    // 看板按创建时间排序所需的字段必须出现在快照里（旧实现只给 updatedAt）。
    assert.equal(view?.createdAt, 1)
    assert.equal(view?.acceptanceCount, 0)
    assert.deepEqual(stateBody.archiveSummary, { archivedCount: 0, cancelledCount: 0 })
  } finally {
    host.restoreEnv()
  }
})

test('state snapshot carries readable session titles so hover needs no session read', async () => {
  resetSessionContentMetrics()
  const host = await setup({
    mergeMs: 20,
    services: {
      sessionQuery: createFakeSessionQuery([], {
        titles: {
          'sess_6f18e03a1b2c': 'block 任务未停止会话复现与定位',
          'sess_other_round': '上一轮：导出改造',
        },
        titleRejectIds: ['sess_deleted'],
      }),
    },
  })
  try {
    seedTask(host.stores, { id: 'task_titled', primarySessionId: 'sess_6f18e03a1b2c' })
    seedTask(host.stores, { id: 'task_deleted', primarySessionId: 'sess_deleted' })
    seedTask(host.stores, { id: 'task_no_session' })
    await host.stores.sessions.upsert({
      v: 1, sessionId: 'sess_other_round', workspaceId: 'ws-a', taskId: 'task_titled',
      role: 'work', mode: 'new', createdAt: 1, status: 'idle', round: 1,
    })
    // 启动快照默认只读缓存：不冷读标题，避免重启时批量读整包日志。
    const startup = await host.webServer.invoke('GET', '/commander/state')
    assert.equal(startup.status, 200)
    const startupBody = startup.body as { tasks: Array<{ id: string; primarySessionTitle?: string; primarySessionTitleState?: string }> }
    assert.equal(startupBody.tasks.find((task) => task.id === 'task_titled')?.primarySessionTitle, undefined)
    // 首次启动读不到标题时只能判定 pending；不能把会话误报成 missing。
    assert.equal(startupBody.tasks.find((task) => task.id === 'task_titled')?.primarySessionTitleState, 'pending')
    assert.equal('primarySessionTitleState' in (startupBody.tasks.find((task) => task.id === 'task_no_session') ?? {}), false)

    // 看板首次打开（surface=board）才允许冷读 ≤24 个标题。
    const state = await host.webServer.invoke('GET', '/commander/state?surface=board')
    assert.equal(state.status, 200)
    const body = state.body as {
      tasks: Array<{ id: string; primarySessionId?: string; primarySessionTitle?: string; primarySessionTitleState?: string }>
      workSessions: Array<{ sessionId: string; taskId: string; title?: string }>
    }
    const titled = body.tasks.find((task) => task.id === 'task_titled')
    assert.equal(titled?.primarySessionId, 'sess_6f18e03a1b2c')
    assert.equal(titled?.primarySessionTitle, 'block 任务未停止会话复现与定位')
    assert.equal(titled?.primarySessionTitleState, 'ready')
    // 已删除且冷读失败：state=missing，不下发标题字段；Client 才可安全回退短 ID。
    const gone = body.tasks.find((task) => task.id === 'task_deleted')
    assert.equal(gone?.primarySessionId, 'sess_deleted')
    assert.equal('primarySessionTitle' in (gone ?? {}), false)
    assert.equal(gone?.primarySessionTitleState, 'missing')
    assert.equal('primarySessionTitleState' in (body.tasks.find((task) => task.id === 'task_no_session') ?? {}), false)
    // workSessions 复用同一批标题：未来一张卡关联多个会话时能直接列标题。
    assert.equal(body.workSessions.find((row) => row.sessionId === 'sess_other_round')?.title, '上一轮：导出改造')
  } finally {
    host.restoreEnv()
  }
})

test('surface=board cold read over 24 marks overflow pending and schedules retry', async () => {
  resetSessionContentMetrics()
  const sessionIds = Array.from({ length: 25 }, (_, index) => `sess_limit_${String(index)}`)
  const sessions = sessionIds.map((id) => ({ header: { id, createdAt: 1 } }))
  const titles = Object.fromEntries(sessionIds.slice(0, 24).map((id) => [id, `标题 ${id}`]))
  const host = await setup({
    mergeMs: 20,
    services: { sessionQuery: createFakeSessionQuery(sessions, { titles }) },
  })
  try {
    sessionIds.forEach((sessionId, index) => {
      seedTask(host.stores, {
        id: `task_limit_${String(index)}`,
        primarySessionId: sessionId,
        updatedAt: 25 - index,
        lastActivityAt: 25 - index,
      })
    })
    const response = await host.webServer.invoke('GET', '/commander/state?surface=board')
    assert.equal(response.status, 200)
    const body = response.body as { tasks: Array<{ id: string; primarySessionTitle?: string; primarySessionTitleState?: string }> }
    const first = body.tasks.find((task) => task.id === 'task_limit_0')
    const overflow = body.tasks.find((task) => task.id === 'task_limit_24')
    assert.equal(first?.primarySessionTitle, '标题 sess_limit_0')
    assert.equal(first?.primarySessionTitleState, 'ready')
    assert.equal('primarySessionTitle' in (overflow ?? {}), false)
    assert.equal(overflow?.primarySessionTitleState, 'pending')
    assert.ok(sessionContentMetrics().titleSkipped >= 1, JSON.stringify(sessionContentMetrics()))
  } finally {
    host.restoreEnv()
  }
})

test('archive/restore: review→archived、回收站列表、restore→draft；非法源状态 conflict', async () => {
  const host = await setup({ mergeMs: 20 })
  try {
    seedTask(host.stores, { status: 'review', acceptance: [{ id: 'acc_1', text: 'A', source: 'commander', state: 'insufficient' }] })
    const archived = await host.webServer.invoke('POST', '/commander/tasks/task_m2_1/archive', { requestId: 'req_m2_arch_1' })
    assert.equal(archived.status, 200)
    assert.equal((archived.body as { task: { status: string } }).task.status, 'archived')
    assert.equal(host.stores.tasks.get('task_m2_1')?.archivedAt !== undefined, true)
    const state = await host.webServer.invoke('GET', '/commander/state')
    const stateBody = state.body as { tasks: Array<{ id: string }>; archiveSummary: { archivedCount: number }; counts: Record<string, number> }
    assert.equal(stateBody.tasks.some((task) => task.id === 'task_m2_1'), false)
    assert.equal(stateBody.archiveSummary.archivedCount, 1)
    assert.equal(stateBody.counts.archived, 1)
    const list = await host.webServer.invoke('GET', '/commander/archive?limit=10')
    assert.equal(list.status, 200)
    const listBody = list.body as { tasks: Array<{ id: string; status: string; createdAt?: number }>; nextCursor: number | null }
    assert.deepEqual(listBody.tasks.map((task) => task.id), ['task_m2_1'])
    assert.equal(listBody.tasks[0]?.createdAt, 1)
    assert.equal(listBody.nextCursor, null)
    assert.equal(host.stores.tasks.get('task_m2_1')?.archivedFrom, 'review')
    const restored = await host.webServer.invoke('POST', '/commander/tasks/task_m2_1/restore', {})
    assert.equal(restored.status, 200)
    // 按 archivedFrom 回退：review 来源恢复为 review（不再一律 draft）
    assert.equal((restored.body as { task: { status: string } }).task.status, 'review')
    assert.equal(host.stores.tasks.get('task_m2_1')?.archivedAt, undefined)
    const illegalRestore = await host.webServer.invoke('POST', '/commander/tasks/task_m2_1/restore', {})
    assert.equal(illegalRestore.status, 409)
    const archiveAgain = await host.webServer.invoke('POST', '/commander/tasks/task_m2_1/archive', {})
    assert.equal(archiveAgain.status, 200)
    assert.equal(host.stores.tasks.get('task_m2_1')?.archivedFrom, 'review')

  } finally {
    host.restoreEnv()
  }
})


test('restore cancelled: returns to pre-cancel active state with fields intact; active list/counts refresh; repeat is conflict', async () => {
  const host = await setup({ mergeMs: 20 })
  try {
    const acceptanceItem = { id: 'acc_1', text: 'A', source: 'commander' as const, state: 'evidence_present' as const }
    const acceptanceHistory = [{ round: 1, at: 1, items: [acceptanceItem] }]
    seedTask(host.stores, { id: 'task_dep', status: 'review', acceptance: [acceptanceItem] })
    seedTask(host.stores, {
      id: 'task_cr', status: 'proposed', title: '误取消任务', goal: '保留原目标', requirement: '订单导出',
      priority: 'high', dependsOn: ['task_dep'], unlock: { task_dep: 'report' }, round: 2,
      acceptance: [acceptanceItem], acceptanceHistory, workspaceIds: ['ws-a'], dependencyNotifiedAt: 5,
    })
    const cancelled = await host.webServer.invoke('POST', '/commander/tasks/task_cr/cancel', { requestId: 'req_cr_cancel' })
    assert.equal(cancelled.status, 200)
    assert.equal(host.stores.tasks.get('task_cr')?.status, 'cancelled')
    assert.equal(host.stores.tasks.get('task_cr')?.cancelledFrom, 'proposed')
    const archivedList = await host.webServer.invoke('GET', '/commander/archive?status=cancelled&limit=10')
    assert.deepEqual((archivedList.body as { tasks: Array<{ id: string; status: string }> }).tasks.map((task) => [task.id, task.status]), [['task_cr', 'cancelled']])
    const before = host.webServer.invoke('GET', '/commander/state')
    const beforeBody = (await before).body as { tasks: Array<{ id: string }>; counts: Record<string, number> }
    assert.equal(beforeBody.tasks.some((task) => task.id === 'task_cr'), false)
    assert.equal(beforeBody.counts.cancelled, 1)
    assert.equal(beforeBody.counts.proposed, 0)

    const restored = await host.webServer.invoke('POST', '/commander/tasks/task_cr/restore', { requestId: 'req_cr_restore' })
    assert.equal(restored.status, 200)
    const restoredBody = restored.body as { task: { id: string; status: string }; duplicate: boolean }
    assert.equal(restoredBody.task.status, 'proposed')
    assert.equal(restoredBody.duplicate, false)
    const task = host.stores.tasks.get('task_cr')
    assert.equal(task?.status, 'proposed')
    assert.equal(task?.cancelledFrom, undefined)
    assert.equal(task?.goal, '保留原目标')
    assert.equal(task?.requirement, '订单导出')
    assert.equal(task?.priority, 'high')
    assert.deepEqual(task?.dependsOn, ['task_dep'])
    assert.deepEqual(task?.unlock, { task_dep: 'report' })
    assert.equal(task?.round, 2)
    assert.deepEqual(task?.acceptance, [acceptanceItem])
    assert.deepEqual(task?.acceptanceHistory, acceptanceHistory)
    assert.deepEqual(task?.workspaceIds, ['ws-a'])
    assert.equal(task?.dependencyNotifiedAt, undefined)
    assert.match(task?.timeline.at(-1)?.text ?? '', /从回收站恢复为 proposed（取消前状态：proposed）/)
    const afterBody = (await host.webServer.invoke('GET', '/commander/state')).body as {
      tasks: Array<{ id: string; status: string; waitingFor: string[]; ready: boolean }>
      counts: Record<string, number>
      archiveSummary: { archivedCount: number; cancelledCount: number }
    }
    assert.equal(afterBody.tasks.find((row) => row.id === 'task_cr')?.status, 'proposed')
    assert.equal(afterBody.counts.cancelled, 0)
    assert.equal(afterBody.counts.proposed, 1)
    assert.deepEqual(afterBody.archiveSummary, { archivedCount: 0, cancelledCount: 0 })
    const archiveAfter = await host.webServer.invoke('GET', '/commander/archive?status=cancelled&limit=10')
    assert.equal((archiveAfter.body as { total: number }).total, 0)

    // 重复恢复：任务已不是 cancelled，409 conflict 且不落盘（版本与 timeline 不变）。
    const versionAfterRestore = task?.version
    const timelineLength = task?.timeline.length
    const repeated = await host.webServer.invoke('POST', '/commander/tasks/task_cr/restore', {})
    assert.equal(repeated.status, 409)
    assert.equal(host.stores.tasks.get('task_cr')?.status, 'proposed')
    assert.equal(host.stores.tasks.get('task_cr')?.version, versionAfterRestore)
    assert.equal(host.stores.tasks.get('task_cr')?.timeline.length, timelineLength)

    // 非 cancelled/archived 不可恢复。
    seedTask(host.stores, { id: 'task_active', status: 'draft' })
    const activeRestore = await host.webServer.invoke('POST', '/commander/tasks/task_active/restore', {})
    assert.equal(activeRestore.status, 409)
    assert.equal(host.stores.tasks.get('task_active')?.status, 'draft')
  } finally {
    host.restoreEnv()
  }
})

test('restore cancelled: running/queued/blocked collapse to draft; legacy cancelled without cancelledFrom falls back to draft', async () => {
  const host = await setup({ mergeMs: 20 })
  try {
    const acceptanceItem = { id: 'acc_1', text: 'A', source: 'commander' as const, state: 'evidence_present' as const }
    seedTask(host.stores, { id: 'task_run', status: 'running', primarySessionId: 'sess_run', assignments: ['sess_run'] })
    await host.webServer.invoke('POST', '/commander/tasks/task_run/cancel', { requestId: 'req_run_cancel' })
    assert.equal(host.stores.tasks.get('task_run')?.cancelledFrom, 'running')
    const restoredRun = await host.webServer.invoke('POST', '/commander/tasks/task_run/restore', {})
    assert.equal(restoredRun.status, 200)
    assert.equal((restoredRun.body as { task: { status: string } }).task.status, 'draft')
    assert.equal(host.stores.tasks.get('task_run')?.cancelledFrom, undefined)
    assert.equal(host.stores.tasks.get('task_run')?.primarySessionId, 'sess_run')
    assert.deepEqual(host.stores.tasks.get('task_run')?.assignments, ['sess_run'])

    seedTask(host.stores, {
      id: 'task_blocked', status: 'blocked', block: { reason: '等审批', code: 'manual', since: 1 },
    })
    await host.webServer.invoke('POST', '/commander/tasks/task_blocked/cancel', { requestId: 'req_blocked_cancel' })
    assert.equal(host.stores.tasks.get('task_blocked')?.block, undefined)
    assert.equal(host.stores.tasks.get('task_blocked')?.cancelledFrom, 'blocked')
    const restoredBlocked = await host.webServer.invoke('POST', '/commander/tasks/task_blocked/restore', {})
    assert.equal(restoredBlocked.status, 200)
    assert.equal((restoredBlocked.body as { task: { status: string } }).task.status, 'draft')

    // 历史取消记录（无 cancelledFrom）：按既有契约回 draft，字段保留。
    seedTask(host.stores, {
      id: 'task_legacy_cancelled', status: 'cancelled', goal: '历史取消目标', dependsOn: ['task_legacy_cancelled_dep'],
      round: 3, acceptanceHistory: [{ round: 2, at: 1, items: [acceptanceItem] }],
    })
    const restoredLegacy = await host.webServer.invoke('POST', '/commander/tasks/task_legacy_cancelled/restore', {})
    assert.equal(restoredLegacy.status, 200)
    assert.equal((restoredLegacy.body as { task: { status: string } }).task.status, 'draft')
    const legacy = host.stores.tasks.get('task_legacy_cancelled')
    assert.equal(legacy?.goal, '历史取消目标')
    assert.deepEqual(legacy?.dependsOn, ['task_legacy_cancelled_dep'])
    assert.equal(legacy?.round, 3)
    assert.equal(legacy?.acceptanceHistory?.length, 1)
    assert.match(legacy?.timeline.at(-1)?.text ?? '', /历史取消记录/)
  } finally {
    host.restoreEnv()
  }
})

test('注入以 DSH 上下文消息投递到 live 指挥官（system-reminder + 非 user source，不再发用户消息）', async () => {
  const { webServer, stores, ctx, controller, setLiveAgent } = await setup({ mergeMs: 20 })
  const captured: Array<{ id: string; role: string; content: Array<{ type: string; text: string }>; source: Record<string, unknown> }> = []
  setLiveAgent({ followup: (message) => { captured.push(message as typeof captured[number]) } })
  seedTask(stores, { id: 'task_ctx_1', status: 'draft' })
  const patched = await webServer.invoke('PATCH', '/commander/board/tasks/task_ctx_1', { field: 'priority', value: 'high', editId: 'edit_0123456789abcdef0123456789abcdef', requestId: 'req_ctx_board_1' })
  assert.equal(patched.status, 200)
  await sleep(60)
  assert.equal(captured.length >= 1, true, '看板改动应作为上下文消息投递')
  const boardMessage = captured[0] as (typeof captured)[number]
  assert.equal(boardMessage.role, 'user')
  assert.equal(boardMessage.source.kind, 'commander-board-edit')
  assert.notEqual(boardMessage.source.kind, 'user')
  assert.match(boardMessage.content[0]?.text ?? '', /^<system-reminder>/)
  assert.match(boardMessage.content[0]?.text ?? '', /\[board-edit\]/)
  // 上下文注入不走 sessionController.prompt（不再产生用户消息）
  assert.equal(controller.prompts.length, 0)

  await stores.tasks.put({
    v: 1, id: 'task_ctx_2', title: 'ctx', goal: '', status: 'running', workspaceId: 'ws-a', priority: 'normal', commandId: '',
    assignments: ['session-ctx-work'], primarySessionId: 'session-ctx-work', acceptance: [], timeline: [{ at: 1, type: 'created', text: 'created' }],
    version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1,
  })
  await stores.sessions.upsert({ v: 1, sessionId: 'session-ctx-work', workspaceId: 'ws-a', taskId: 'task_ctx_2', role: 'work', mode: 'new', createdAt: 1, status: 'running' })
  ctx.emit('session/event', { id: 'session-ctx-work' }, { seq: 9, type: 'turn/end', time: 2_000, data: { turn: 1, reason: { kind: 'completed' } } })
  await sleep(80)
  const reply = captured.find((message) => message.source.kind === 'commander-session-reply') as (typeof captured)[number] | undefined
  assert.notEqual(reply, undefined, '工作会话 turn/end 应作为上下文消息注入')
  assert.equal(reply?.source.senderSessionId, 'session-ctx-work')
  assert.equal(reply?.source.form, 'relay')
  // 回报标题带当前轮次；标题在投递时固化，历史消息不会因任务改名/轮次变化被回溯。
  assert.equal(reply?.source.previewTitle, '任务回报 · ctx · 第 1 轮')
  assert.match(reply?.content[0]?.text ?? '', /^<system-reminder>[\s\S]*\[session-reply\][\s\S]*<\/system-reminder>$/)
  assert.equal(controller.prompts.length, 0)
})

test('工作会话 turn/end 推整行 task.updated、链接置 idle 并自动进待验收（待报）', async () => {
  const { webServer, stores, ctx } = await setup()
  await stores.tasks.put({
    v: 1, id: 'task_live_1', title: 'live', goal: '', status: 'running', workspaceId: 'ws-a', priority: 'normal', commandId: '',
    assignments: ['session-work-live'], primarySessionId: 'session-work-live', acceptance: [], timeline: [{ at: 1, type: 'created', text: 'created' }],
    version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1,
  })
  await stores.sessions.upsert({ v: 1, sessionId: 'session-work-live', workspaceId: 'ws-a', taskId: 'task_live_1', role: 'work', mode: 'new', createdAt: 1, status: 'running' })
  const sse = await webServer.invoke('GET', '/commander/state', undefined, { accept: 'text/event-stream' })
  ctx.emit('session/event', { id: 'session-work-live' }, { seq: 9, type: 'turn/end', time: 2_000, data: { turn: 1, reason: { kind: 'completed' } } })
  await sleep(30)
  const blocks = sse.events.join('').split('\n\n').filter((block) => block.includes('event: task.updated'))
  assert.ok(blocks.length >= 1, sse.events.join('').slice(0, 300))
  const data = JSON.parse((blocks.at(-1) ?? '').split('data: ')[1] ?? '{}') as { task?: { id?: string; lastActivityAt?: number; status?: string; reportPending?: { since?: number } } }
  assert.equal(data.task?.id, 'task_live_1')
  assert.equal(data.task?.lastActivityAt, 2_000)
  // 回合结束即自动进待验收并带「待报」，不再等 commander_task_report。
  assert.equal(data.task?.status, 'review')
  assert.equal(data.task?.reportPending !== undefined, true)
  // 面板头部计数同源：任务变化必须同时推 tasks.changed（否则 chip 停留在旧状态）
  const changedBlocks = sse.events.join('').split('\n\n').filter((block) => block.includes('event: tasks.changed'))
  assert.ok(changedBlocks.length >= 1, 'tasks.changed 应随 task.updated 一起推送')
  const changed = JSON.parse((changedBlocks.at(-1) ?? '').split('data: ')[1] ?? '{}') as { counts?: Record<string, number> }
  assert.equal(changed.counts?.review, 1)
  assert.equal(changed.counts?.running, 0)
  assert.equal(changed.counts?.draft, 0)
  const link = stores.sessions.list().find((item) => item.sessionId === 'session-work-live')
  // 注入链路并发写 lastInjected，不能把 turn/end 写的 idle 覆盖回 running
  assert.equal(link?.status, 'idle')
  assert.equal(link?.lastInjected?.seq, 9)
})

test('详情关联会话补 工作区名 + 会话标题（抽屉不再只显示裸 sessionId）', async () => {
  const sessionQuery = createFakeSessionQuery([{ id: 'session-named', workspaceId: 'ws-a', title: '订单导出改造', updatedAt: 5 }])
  const { webServer, stores } = await setup({ services: { sessionQuery } })
  await stores.tasks.put({
    v: 1, id: 'task_named_1', title: 'named', goal: '', status: 'running', workspaceId: 'ws-a', priority: 'normal', commandId: '',
    assignments: ['session-named'], primarySessionId: 'session-named', acceptance: [], timeline: [{ at: 1, type: 'created', text: 'created' }],
    version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1,
  })
  await stores.sessions.upsert({ v: 1, sessionId: 'session-named', workspaceId: 'ws-a', taskId: 'task_named_1', role: 'work', mode: 'attach', createdAt: 1, status: 'running' })
  const detail = await webServer.invoke('GET', '/commander/tasks/task_named_1')
  assert.equal(detail.status, 200)
  const body = detail.body as { sessions: Array<{ sessionId: string; workspaceName?: string; sessionTitle?: string }> }
  assert.deepEqual(
    body.sessions.map((row) => [row.sessionId, row.workspaceName, row.sessionTitle]),
    [['session-named', 'A', '订单导出改造']],
  )
})

test('详情里会话已不在内存 → running 派生为 idle（历史残留记录）', async () => {
  const { webServer, stores } = await setup()
  await stores.tasks.put({
    v: 1, id: 'task_gone_1', title: 'gone', goal: '', status: 'running', workspaceId: 'ws-a', priority: 'normal', commandId: '',
    assignments: ['session-gone'], primarySessionId: 'session-gone', acceptance: [], timeline: [{ at: 1, type: 'created', text: 'created' }],
    version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1,
  })
  await stores.sessions.upsert({ v: 1, sessionId: 'session-gone', workspaceId: 'ws-a', taskId: 'task_gone_1', role: 'work', mode: 'new', createdAt: 1, status: 'running' })
  const detail = await webServer.invoke('GET', '/commander/tasks/task_gone_1')
  assert.equal(detail.status, 200)
  const body = detail.body as { sessions: Array<{ sessionId: string; status: string }> }
  assert.deepEqual(body.sessions.map((row) => [row.sessionId, row.status]), [['session-gone', 'idle']])
})

test('archive list: q/status/workspace/range filters, total/summary/months, cursor, row fields, invalid params', async () => {
  const host = await setup({ mergeMs: 20 })
  try {
    const day = 86_400_000
    const base = Date.now()
    const seed = (id: string, title: string, status: TaskRecord['status'], workspaceId: string, updatedAt: number, round = 1): void => {
      seedTask(host.stores, { id, title, status, workspaceId, updatedAt, round })
    }
    seed('arc_a1', '调研 SSE 断线', 'archived', 'ws-a', base - 2 * day, 2)
    seed('arc_a2', '回收站 分页', 'archived', 'ws-a', base - 40 * day)
    seed('arc_a3', '取消的 SSE 实验', 'cancelled', 'ws-b', base - 10 * day)
    seed('arc_a4', '别的任务', 'archived', 'ws-b', base - 70 * day)

    const monthKey = (ms: number): string => {
      const date = new Date(ms)
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
    }

    const all = await host.webServer.invoke('GET', '/commander/archive?limit=10')
    assert.equal(all.status, 200)
    const allBody = all.body as {
      tasks: Array<{ id: string; round: number; sessionCount: number }>
      total: number
      summary: { archivedCount: number; cancelledCount: number; last30dCount: number }
      months: Array<{ key: string; count: number }>
      nextCursor: number | null
    }
    assert.equal(allBody.total, 4)
    assert.equal(allBody.tasks.length, 4)
    assert.equal(allBody.summary.archivedCount, 3)
    assert.equal(allBody.summary.cancelledCount, 1)
    assert.equal(allBody.summary.last30dCount, 2) // a1(2d) + a3(10d)
    assert.equal(allBody.tasks.find((task) => task.id === 'arc_a1')?.round, 2)
    assert.equal(allBody.tasks.find((task) => task.id === 'arc_a1')?.sessionCount, 0)
    assert.deepEqual(allBody.months.map((row) => row.key).includes(monthKey(base - 2 * day)), true)
    assert.deepEqual(allBody.months.map((row) => row.key).includes(monthKey(base - 70 * day)), true)
    assert.deepEqual([...allBody.months].map((row) => row.key), [...allBody.months].map((row) => row.key).sort((a, b) => b.localeCompare(a)))

    const q = await host.webServer.invoke('GET', '/commander/archive?q=SSE')
    const qBody = q.body as { tasks: Array<{ id: string }>; total: number }
    assert.equal(qBody.total, 2)
    assert.deepEqual(qBody.tasks.map((task) => task.id).sort(), ['arc_a1', 'arc_a3'])

    const cancelled = await host.webServer.invoke('GET', '/commander/archive?status=cancelled')
    assert.equal((cancelled.body as { total: number }).total, 1)
    const wsA = await host.webServer.invoke('GET', '/commander/archive?workspaceId=ws-a')
    assert.equal((wsA.body as { total: number }).total, 2)

    const from = base - 15 * day
    const to = base + day
    const ranged = await host.webServer.invoke('GET', `/commander/archive?from=${String(from)}&to=${String(to)}`)
    const rangedBody = ranged.body as { total: number; months: Array<{ key: string; count: number }> }
    assert.equal(rangedBody.total, 2)
    // 月份导航忽略 from/to：仍列出全部月份（a1/a2/a4 的 3 个月份）。
    assert.equal(rangedBody.months.length >= 3, true)
    assert.equal(rangedBody.months.reduce((sum, row) => sum + row.count, 0), 4)

    // 筛选后的月份只统计 status=archived（忽略区间），a3 不计入。
    const archivedRanged = await host.webServer.invoke('GET', `/commander/archive?status=archived&from=${String(from)}&to=${String(to)}`)
    const archivedBody = archivedRanged.body as { total: number; months: Array<{ count: number }> }
    assert.equal(archivedBody.total, 1)
    assert.equal(archivedBody.months.reduce((sum, row) => sum + row.count, 0), 3)

    const first = await host.webServer.invoke('GET', '/commander/archive?limit=2')
    const firstBody = first.body as { tasks: Array<{ id: string }>; nextCursor: number | null; total: number }
    assert.equal(firstBody.tasks.length, 2)
    assert.equal(firstBody.total, 4)
    assert.equal(typeof firstBody.nextCursor, 'number')
    const second = await host.webServer.invoke('GET', `/commander/archive?limit=2&cursor=${String(firstBody.nextCursor)}`)
    const secondBody = second.body as { tasks: Array<{ id: string }>; total: number }
    assert.equal(secondBody.tasks.length, 2)
    assert.equal(secondBody.total, 4)
    assert.deepEqual(secondBody.tasks.map((task) => task.id), ['arc_a2', 'arc_a4'])

    for (const path of [
      '/commander/archive?status=nope',
      '/commander/archive?from=10&to=10',
      '/commander/archive?limit=101',
      `/commander/archive?q=${'x'.repeat(101)}`,
    ]) {
      const invalid = await host.webServer.invoke('GET', path)
      assert.equal(invalid.status, 400, path)
      assert.equal((invalid.body as { code: string }).code, 'invalid_request')
    }
  } finally {
    host.restoreEnv()
  }
})

test('POST pause: running task stops session, writes blocked(manual), link idle', async () => {
  const host = await setup({ mergeMs: 20 })
  try {
    seedTask(host.stores, { status: 'running', primarySessionId: 's-work', assignments: ['s-work'] })
    await host.stores.sessions.upsert({ v: 1, sessionId: 's-work', workspaceId: 'ws-a', taskId: 'task_m2_1', role: 'work', mode: 'new', createdAt: 1, status: 'running' })
    const calls: string[] = []
    host.controller.cancel = async (request: { sessionId: string }) => {
      calls.push(request.sessionId)
      return { accepted: true } as never
    }
    const response = await host.webServer.invoke('POST', '/commander/tasks/task_m2_1/pause', {})
    assert.equal(response.status, 200, JSON.stringify(response.body))
    assert.deepEqual(calls, ['s-work'])
    const task = host.stores.tasks.get('task_m2_1')
    assert.equal(task?.status, 'blocked')
    assert.equal(task?.block?.code, 'manual')
    assert.match(task?.timeline.at(-1)?.text ?? '', /用户暂停任务：用户暂停（看板）；已停止 1 个关联会话/)
    assert.equal(host.stores.sessions.list().find((item) => item.sessionId === 's-work')?.status, 'idle')
  } finally {
    host.restoreEnv()
  }
})

test('POST pause: blocked task only re-stops leftover session, keeps blocked status', async () => {
  const host = await setup({ mergeMs: 20 })
  try {
    seedTask(host.stores, {
      status: 'blocked', primarySessionId: 's-work', assignments: ['s-work'],
      block: { reason: '保留会话', code: 'manual', since: 1 },
    })
    await host.stores.sessions.upsert({ v: 1, sessionId: 's-work', workspaceId: 'ws-a', taskId: 'task_m2_1', role: 'work', mode: 'new', createdAt: 1, status: 'running' })
    const calls: string[] = []
    host.controller.cancel = async (request: { sessionId: string }) => {
      calls.push(request.sessionId)
      return { accepted: true } as never
    }
    const response = await host.webServer.invoke('POST', '/commander/tasks/task_m2_1/pause', {})
    assert.equal(response.status, 200, JSON.stringify(response.body))
    assert.deepEqual(calls, ['s-work'])
    const task = host.stores.tasks.get('task_m2_1')
    assert.equal(task?.status, 'blocked')
    assert.match(task?.timeline.at(-1)?.text ?? '', /用户暂停会话；已停止 1 个关联会话/)
    assert.equal(host.stores.sessions.list().find((item) => item.sessionId === 's-work')?.status, 'idle')
  } finally {
    host.restoreEnv()
  }
})


test('PATCH board: requirement is normalized, can be cleared, and rejects illegal values', async () => {
  const host = await setup({ mergeMs: 20 })
  try {
    seedTask(host.stores)
    const set = await host.webServer.invoke('PATCH', '/commander/board/tasks/task_m2_1', {
      field: 'requirement', value: '  任务板关联 \n 与需求层  ', editId: 'edit_req_1', requestId: 'req_m2_req_1',
    })
    assert.equal(set.status, 200)
    const setBody = set.body as { task: Record<string, unknown>; boardEdit: { editId: string } }
    assert.equal(setBody.task.requirement, '任务板关联 与需求层')
    assert.equal(setBody.task.title, 'M2 任务', 'requirement edit must not touch title')
    const edit = host.stores.boardEdits.get('edit_req_1')
    assert.equal(edit?.field, 'requirement')
    assert.equal(edit?.before, '')
    assert.equal(edit?.after, '任务板关联 与需求层')
    assert.equal(edit?.actor, 'user')
    const stored = host.stores.tasks.get('task_m2_1')
    assert.equal(stored?.requirement, '任务板关联 与需求层')
    assert.equal(stored?.timeline.at(-1)?.changes?.[0]?.field, 'requirement')

    const cleared = await host.webServer.invoke('PATCH', '/commander/board/tasks/task_m2_1', {
      field: 'requirement', value: '   ', editId: 'edit_req_2', requestId: 'req_m2_req_2',
    })
    assert.equal(cleared.status, 200)
    assert.equal('requirement' in (host.stores.tasks.get('task_m2_1') ?? {}), false, 'empty string clears ownership')

    const nonString = await host.webServer.invoke('PATCH', '/commander/board/tasks/task_m2_1', {
      field: 'requirement', value: 42, editId: 'edit_req_3', requestId: 'req_m2_req_3',
    })
    assert.equal(nonString.status, 400)
    assert.equal((nonString.body as { code: string }).code, 'invalid_request')
    const tooLong = await host.webServer.invoke('PATCH', '/commander/board/tasks/task_m2_1', {
      field: 'requirement', value: '需'.repeat(81), editId: 'edit_req_4', requestId: 'req_m2_req_4',
    })
    assert.equal(tooLong.status, 400)
    assert.equal('requirement' in (host.stores.tasks.get('task_m2_1') ?? {}), false)
  } finally {
    host.restoreEnv()
  }
})

test('session/title 事件推送带标题的整行 task.updated（新会话标题/改名都无需刷新）', async () => {
  const { webServer, stores, ctx, restoreEnv } = await setup()
  try {
    const task = seedTask(stores, {
      id: 'task_title_1',
      title: '标题实时更新',
      status: 'running',
      primarySessionId: 'session-title-1',
      assignments: ['session-title-1'],
    })
    await stores.tasks.put(task)
    await stores.sessions.upsert({
      v: 1, sessionId: 'session-title-1', workspaceId: 'ws-a', taskId: task.id,
      role: 'work', mode: 'new', createdAt: 1, status: 'running',
    })
    const stream = await webServer.invoke('GET', '/commander/state', undefined, { accept: 'text/event-stream' })
    const taskFrames = () => stream.events.join('').split('\n\n')
      .filter((block) => block.includes('event: task.updated'))
      .map((block) => JSON.parse((block.split('data: ')[1] ?? '{}')) as { task?: { id?: string; primarySessionTitle?: string; primarySessionTitleState?: string; status?: string } })
      .filter((frame) => frame.task?.id === task.id)

    // 1) 新会话拿到标题（自动标题 / 派发 pin）
    ctx.emit('session/event', { id: 'session-title-1' }, { type: 'session/title', time: 1, data: { title: '导出改造' } })
    await sleep(30)
    const first = taskFrames().at(-1)
    assert.equal(first?.task?.primarySessionTitle, '导出改造')
    assert.equal(first?.task?.primarySessionTitleState, 'ready')

    // 2) 会话改名 → 立刻再推一行
    ctx.emit('session/event', { id: 'session-title-1' }, { type: 'session/title', time: 2, data: { title: '导出改造 v2' } })
    await sleep(30)
    assert.equal(taskFrames().at(-1)?.task?.primarySessionTitle, '导出改造 v2')

    // 3) 之后普通任务变更（turn/end 自动待验收）也带标题，不会把标题冲成 pending
    ctx.emit('session/event', { id: 'session-title-1' }, { type: 'turn/end', time: 3, data: { turn: 1, reason: { kind: 'completed' } } })
    await sleep(30)
    const afterTurn = taskFrames().at(-1)
    assert.equal(afterTurn?.task?.primarySessionTitle, '导出改造 v2')
    assert.equal(afterTurn?.task?.primarySessionTitleState, 'ready')
    assert.equal(afterTurn?.task?.status, 'review')
  } finally {
    restoreEnv()
  }
})

test('session/disposed: running task whose session stopped reconciles to review + reportPending', async () => {
  const host = await setup({ mergeMs: 20 })
  try {
    seedTask(host.stores, { status: 'running', primarySessionId: 's-work', assignments: ['s-work'], statusEnteredAt: 1 })
    await host.stores.sessions.upsert({ v: 1, sessionId: 's-work', workspaceId: 'ws-a', taskId: 'task_m2_1', role: 'work', mode: 'new', createdAt: 1, status: 'running' })
    host.ctx.emit('session/disposed', { id: 's-work' })
    await sleep(50)
    const task = host.stores.tasks.get('task_m2_1')
    assert.equal(task?.status, 'review')
    assert.equal(task?.reportPending?.sessionId, 's-work')
    assert.match(task?.timeline.at(-1)?.text ?? '', /工作会话已停止（未收到回合结束事件）/u)
    assert.equal(host.stores.sessions.list().find((item) => item.sessionId === 's-work')?.status, 'idle')
    const snapshot = await host.webServer.invoke('GET', '/commander/state')
    const body = snapshot.body as { tasks: Array<{ id: string; status: string }> }
    assert.equal(body.tasks.find((item) => item.id === 'task_m2_1')?.status, 'review')
  } finally {
    host.restoreEnv()
  }
})

test('session/disposed: 对账补 review 时给指挥官投一条 [task-session-stopped]（带预览标题，且不重复）', async () => {
  const host = await setup({ mergeMs: 20 })
  try {
    seedTask(host.stores, { status: 'running', primarySessionId: 's-work', assignments: ['s-work'], statusEnteredAt: 1 })
    await host.stores.sessions.upsert({ v: 1, sessionId: 's-work', workspaceId: 'ws-a', taskId: 'task_m2_1', role: 'work', mode: 'new', createdAt: 1, status: 'running' })
    const messages: Array<{ source?: Record<string, unknown>; content?: Array<{ text?: string }> }> = []
    host.setLiveAgent({ followup: (message: unknown) => { messages.push(message as { source?: Record<string, unknown>; content?: Array<{ text?: string }> }) } })
    host.ctx.emit('session/disposed', { id: 's-work' })
    await sleep(80)
    const injected = messages.filter((message) => message.source?.['kind'] === 'commander-task-session-stopped')
    assert.equal(injected.length, 1)
    assert.equal(injected[0]?.source?.['previewTitle'], '工作会话停止 · M2 任务 · 第 1 轮')
    assert.equal(injected[0]?.source?.['summary'], '工作会话已停止（背景同步）')
    const text = injected[0]?.content?.[0]?.text ?? ''
    assert.match(text, /^<system-reminder>\n\[task-session-stopped\]/u)
    assert.match(text, /背景同步/u)
    assert.match(text, /不是新的用户指令/u)
    // 同一会话再次 disposed：任务已是 review，对账跳过，不重复注入。
    host.ctx.emit('session/disposed', { id: 's-work' })
    await sleep(80)
    assert.equal(messages.filter((message) => message.source?.['kind'] === 'commander-task-session-stopped').length, 1)
  } finally {
    host.restoreEnv()
  }
})

test('POST pause: 人暂停在下一轮 [task-status] 同步给指挥官（不立即唤醒），带「任务暂停」预览标题且不重复', async () => {
  const host = await setup({ mergeMs: 20 })
  try {
    seedTask(host.stores, { status: 'running', primarySessionId: 's-work', assignments: ['s-work'], round: 2, statusEnteredAt: 1 })
    await host.stores.sessions.upsert({ v: 1, sessionId: 's-work', workspaceId: 'ws-a', taskId: 'task_m2_1', role: 'work', mode: 'new', createdAt: 1, status: 'running' })
    const followups: unknown[] = []
    host.setLiveAgent({ followup: (message: unknown) => { followups.push(message) } })
    host.controller.cancel = async () => ({ accepted: true }) as never
    const response = await host.webServer.invoke('POST', '/commander/tasks/task_m2_1/pause', {})
    assert.equal(response.status, 200, JSON.stringify(response.body))
    assert.equal(host.stores.tasks.get('task_m2_1')?.status, 'blocked')
    // 不立刻触发指挥官对话：暂停只进 pending，不 followup。
    assert.equal(followups.length, 0)

    const commanderSid = host.stores.config.get().commander.sessionId
    const listeners = host.ctx.listeners.get('agent/pre-step') ?? []
    assert.ok(listeners.length >= 1)
    const claimed = { id: 'u-next', role: 'user', content: [{ type: 'text', text: '下一轮用户消息' }], source: { kind: 'user' } }
    const payload = { agent: { id: commanderSid, session: { id: commanderSid } }, messages: [claimed], turn: 2, step: 1 }
    type PreStepDecision = { messages?: Array<{ content?: Array<{ text?: string }>; source?: Record<string, unknown> }> }
    let pausedListener: ((payload: unknown, next: () => Promise<unknown>) => Promise<unknown>) | undefined
    let injectedText = ''
    let injectedSource: Record<string, unknown> | undefined
    for (const candidate of listeners) {
      const call = candidate as (payload: unknown, next: () => Promise<unknown>) => Promise<unknown>
      const result = await call(payload, async () => ({ kind: 'enter', messages: [claimed] })) as PreStepDecision
      const hit = (result?.messages ?? []).find((message) => String(message.content?.[0]?.text ?? '').includes('[task-status]'))
      if (hit === undefined) continue
      pausedListener = call
      injectedText = String(hit.content?.[0]?.text ?? '')
      injectedSource = hit.source
      break
    }
    assert.ok(injectedText !== '', '暂停后下一轮 pre-step 应有 [task-status] 注入')
    assert.match(injectedText, /背景同步，不是新指令/u)
    assert.match(injectedText, /第 2 轮/u)
    assert.match(injectedText, /用户从看板暂停（运行中→受阻）/u)
    assert.match(injectedText, /当前状态=受阻，可恢复运行/u)
    assert.equal(injectedSource?.['previewTitle'], '任务暂停 · M2 任务 · 第 2 轮')
    assert.equal(injectedSource?.['kind'], 'commander-task-status')

    // 同一暂停事件只投一次：下一轮不再出现。
    assert.ok(pausedListener !== undefined)
    const again = await pausedListener({ ...payload, turn: 3 }, async () => ({ kind: 'enter', messages: [claimed] })) as PreStepDecision
    assert.equal((again.messages ?? []).filter((message) => String(message.content?.[0]?.text ?? '').includes('[task-status]')).length, 0)
    assert.equal(followups.length, 0)
  } finally {
    host.restoreEnv()
  }
})
