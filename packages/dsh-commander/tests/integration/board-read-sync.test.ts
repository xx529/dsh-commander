// 看板已读一致性：Host 单源 boardRead，桌面壳窗口与 DSH 主窗口读同一份；
// 已读写入/SSE 广播/轮询/重连/重启后两端一致（docs/architecture/board-read-state-contract-patch.md）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { defaultWorkspaceRecord, type TaskRecord } from '../../src/host/schema.ts'
import { createFakeCtx, createFakeSessionController, createFakeStorageDomain, createFakeWebServer, createFakeWorkspaceRegistry, disposeAll } from '../fakes/fakes.ts'
import { applyEvent, applySnapshot, createInitialState } from '../../src/client/state.ts'
import { isReviewTaskUnread } from '../../src/client/board.ts'
import type { CommanderState } from '../../src/client/state.ts'

function parseFrames(events: readonly string[]): Array<{ event: string; data: Record<string, unknown>; id?: string }> {
  return events.join('').split('\n\n').filter((block) => block.trim() !== '').map((block) => {
    const lines = block.split('\n')
    let event = 'message'
    let id: string | undefined
    const dataLines: string[] = []
    for (const line of lines) {
      if (line.startsWith('event: ')) event = line.slice('event: '.length)
      else if (line.startsWith('id: ')) id = line.slice('id: '.length)
      else if (line.startsWith('data: ')) dataLines.push(line.slice('data: '.length))
    }
    let data: Record<string, unknown> = {}
    try { data = JSON.parse(dataLines.join('\n')) as Record<string, unknown> } catch { /* ignore */ }
    return { event, data, ...(id === undefined ? {} : { id }) }
  })
}

async function setup(storage = createFakeStorageDomain()) {
  const webServer = createFakeWebServer()
  const controller = createFakeSessionController()
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer,
      sessionController: controller,
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-a', name: 'A', path: '/tmp/a', sessionIds: [] }]),
    },
  })
  await apply(ctx)
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  await stores.workspaces.replaceAll([{ ...defaultWorkspaceRecord({ id: 'ws-a', name: 'A', path: '/tmp/a' }), allowed: true }])
  return { storage, webServer, ctx, stores }
}

function reviewTask(overrides: Partial<TaskRecord> = {}): TaskRecord {
  const now = Date.now()
  return {
    v: 1,
    id: 'task_review',
    title: '待验收任务',
    goal: '未读一致性验证',
    status: 'review',
    round: 2,
    workspaceId: 'ws-a',
    priority: 'normal',
    commandId: '',
    assignments: [],
    acceptance: [],
    timeline: [{ at: 1, type: 'created', text: 'created' }],
    version: 1,
    createdAt: now - 20_000,
    statusEnteredAt: now - 10_000,
    updatedAt: now - 5_000,
    lastActivityAt: now - 5_000,
    ...overrides,
  }
}

function unreadIn(state: CommanderState, taskId: string): boolean {
  const task = state.tasks.find(row => row.id === taskId)
  assert.ok(task, `task ${taskId} missing in client state`)
  return isReviewTaskUnread(task, state.boardRead?.[taskId])
}

test('shell and DSH clients see the same unread state; reading clears both via SSE and survives polling/reconnect/restart', async () => {
  const host = await setup()
  try {
    const task = reviewTask()
    await host.stores.tasks.put(task)

    // 两端已连接（桌面壳面板窗口 + DSH 主窗口）。
    const shellStream = await host.webServer.invoke('GET', '/commander/state?client=window', undefined, { accept: 'text/event-stream' })
    const mainStream = await host.webServer.invoke('GET', '/commander/state?client=main', undefined, { accept: 'text/event-stream' })
    const shellSnapshot = parseFrames(shellStream.events).find(frame => frame.event === 'snapshot')
    const mainSnapshot = parseFrames(mainStream.events).find(frame => frame.event === 'snapshot')
    assert.ok(shellSnapshot && mainSnapshot)
    assert.deepEqual(shellSnapshot.data.boardRead, {})
    assert.deepEqual(mainSnapshot.data.boardRead, {})

    let shellState = applySnapshot(createInitialState(), shellSnapshot.data as never)
    let mainState = applySnapshot(createInitialState(), mainSnapshot.data as never)
    assert.equal(unreadIn(shellState, task.id), true)
    assert.equal(unreadIn(mainState, task.id), true)

    // 任一端打开详情：POST read 写入 Host。
    const read = await host.webServer.invoke('POST', `/commander/board/tasks/${task.id}/read`, { requestId: 'req_board_read_1' })
    assert.equal(read.status, 200, JSON.stringify(read.body))
    const body = read.body as {
      ok: boolean
      taskId: string
      read: { lastSeenAt?: number; reviewRound?: number; reviewEnteredAt?: number }
      boardRead: Record<string, { lastSeenAt?: number; reviewRound?: number; reviewEnteredAt?: number }>
    }
    assert.equal(body.ok, true)
    assert.equal(body.taskId, task.id)
    assert.equal(typeof body.read.lastSeenAt, 'number')
    assert.equal(body.read.reviewRound, 2)
    assert.equal(body.read.reviewEnteredAt, task.statusEnteredAt)
    assert.deepEqual(body.boardRead, { [task.id]: body.read })
    assert.deepEqual(host.stores.config.get().boardRead, body.boardRead)

    // 两个窗口收到同一份 board.read.updated（同一 rev/id），本地状态都清掉未读。
    const shellFrames = parseFrames(shellStream.events)
    const mainFrames = parseFrames(mainStream.events)
    const shellEvent = shellFrames.filter(frame => frame.event === 'board.read.updated').at(-1)
    const mainEvent = mainFrames.filter(frame => frame.event === 'board.read.updated').at(-1)
    assert.ok(shellEvent && mainEvent)
    assert.equal(shellEvent.id, mainEvent.id)
    assert.equal(shellEvent.data.taskId, task.id)
    assert.deepEqual(shellEvent.data.boardRead, body.boardRead)
    assert.deepEqual(mainEvent.data.boardRead, body.boardRead)
    shellState = applyEvent(shellState, { event: shellEvent.event, data: JSON.stringify(shellEvent.data), ...(shellEvent.id === undefined ? {} : { id: shellEvent.id }) })
    mainState = applyEvent(mainState, { event: mainEvent.event, data: JSON.stringify(mainEvent.data), ...(mainEvent.id === undefined ? {} : { id: mainEvent.id }) })
    assert.equal(unreadIn(shellState, task.id), false)
    assert.equal(unreadIn(mainState, task.id), false)

    // 轮询/刷新快照：同一份 boardRead。
    const polling = await host.webServer.invoke('GET', '/commander/state')
    assert.equal(polling.status, 200)
    const pollingState = applySnapshot(createInitialState(), polling.body as never)
    assert.deepEqual(pollingState.boardRead, body.boardRead)
    assert.equal(unreadIn(pollingState, task.id), false)

    // 重叠请求幂等：同 requestId 回放，不改变已读状态。
    const replay = await host.webServer.invoke('POST', `/commander/board/tasks/${task.id}/read`, { requestId: 'req_board_read_1' })
    assert.equal(replay.status, 200)
    assert.deepEqual(replay.body, read.body)

    // 新轮进入待验收 → 两端重新未读（round/statusEnteredAt 变化）。
    await host.stores.tasks.update(task.id, current => ({
      ...current,
      round: 3,
      status: 'review',
      statusEnteredAt: Date.now(),
      updatedAt: Date.now(),
    }), task.version)
    const nextRound = await host.webServer.invoke('GET', '/commander/state')
    const nextRoundState = applySnapshot(shellState, nextRound.body as never)
    assert.equal(unreadIn(nextRoundState, task.id), true)

    // 断线重连：新 SSE 首帧快照带同一份 boardRead（此时上一轮已读，但新轮已重新未读）。
    const reconnect = await host.webServer.invoke('GET', '/commander/state?client=window', undefined, { accept: 'text/event-stream' })
    const reconnectSnapshot = parseFrames(reconnect.events).find(frame => frame.event === 'snapshot')
    assert.deepEqual(reconnectSnapshot?.data.boardRead, body.boardRead)

    // 重启 Host：同一存储介质重建实例，config.boardRead 恢复，两端快照一致。
    disposeAll(host.ctx)
    const restarted = await setup(host.storage)
    try {
      const stateAfterRestart = await restarted.webServer.invoke('GET', '/commander/state')
      assert.equal(stateAfterRestart.status, 200)
      assert.deepEqual((stateAfterRestart.body as { boardRead?: unknown }).boardRead, body.boardRead)
      const restartedState = applySnapshot(createInitialState(), stateAfterRestart.body as never)
      assert.deepEqual(restartedState.boardRead, body.boardRead)
    } finally {
      disposeAll(restarted.ctx)
    }
  } finally {
    disposeAll(host.ctx)
  }
})

test('board read route validates task existence and preserves other entries / existing review anchor', async () => {
  const host = await setup()
  try {
    const task = reviewTask()
    await host.stores.tasks.put(task)
    const missing = await host.webServer.invoke('POST', '/commander/board/tasks/task_missing/read', { requestId: 'req_board_read_missing' })
    assert.equal(missing.status, 404)
    assert.equal((missing.body as { code: string }).code, 'not_found')

    // 先读一次：锚点冻结。
    const first = await host.webServer.invoke('POST', `/commander/board/tasks/${task.id}/read`, { requestId: 'req_board_read_a' })
    assert.equal(first.status, 200)
    const anchor = (first.body as { read: { reviewEnteredAt?: number } }).read.reviewEnteredAt
    // 同轮 updatedAt 变化不刷新锚点，也不影响已读。
    await host.stores.tasks.update(task.id, current => ({ ...current, updatedAt: Date.now() + 1_000, title: '改标题' }), task.version)
    const second = await host.webServer.invoke('POST', `/commander/board/tasks/${task.id}/read`, { requestId: 'req_board_read_b' })
    assert.equal(second.status, 200)
    const secondBody = second.body as { read: { reviewEnteredAt?: number; lastSeenAt?: number }; boardRead: Record<string, unknown> }
    assert.equal(secondBody.read.reviewEnteredAt, anchor)
    assert.ok(typeof secondBody.read.lastSeenAt === 'number')
    assert.deepEqual(secondBody.boardRead, { [task.id]: secondBody.read })

    // 快照中 statusEnteredAt 与 boardRead 一起下发，Client 可判已读。
    const state = await host.webServer.invoke('GET', '/commander/state')
    const client = applySnapshot(createInitialState(), state.body as never)
    assert.equal(isReviewTaskUnread(client.tasks.find(row => row.id === task.id) as never, client.boardRead?.[task.id]), false)
  } finally {
    disposeAll(host.ctx)
  }
})
