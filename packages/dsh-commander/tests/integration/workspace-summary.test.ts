// 工作区摘要双写集成：设置页（PUT /commander/workspaces）与指挥官工具写同一个 WorkspaceRecord.summary。
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { defaultWorkspaceRecord } from '../../src/host/schema.ts'
import {
  createFakeCtx,
  createFakeSessionController,
  createFakeStorageDomain,
  createFakeTools,
  createFakeWebServer,
  createFakeWorkspaceRegistry,
  disposeAll,
} from '../fakes/fakes.ts'
import { applyEvent, applySnapshot, createInitialState } from '../../src/client/state.ts'

const WORKSPACES = [
  { id: 'ws-a', name: 'Alpha', path: '/tmp/a' },
  { id: 'ws-b', name: 'Beta', path: '/tmp/b' },
]

type WorkspaceRecordLike = { summary?: string; summarySource?: string; allowed?: boolean; permissionPreset?: string; capabilityPolicy?: { mode?: string } }

const recordsOf = (storage: ReturnType<typeof createFakeStorageDomain>): Map<string, WorkspaceRecordLike> => {
  const medium = storage.mediums.get('commander')
  if (medium === undefined) throw new Error('domain not opened')
  const map = medium.get('workspaces')
  if (map === undefined) throw new Error('table workspaces missing')
  return map as Map<string, WorkspaceRecordLike>
}

async function setup() {
  const storage = createFakeStorageDomain()
  const webServer = createFakeWebServer()
  const controller = createFakeSessionController()
  const toolsService = createFakeTools()
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer,
      sessionController: controller,
      tools: toolsService,
      workspaceRegistry: createFakeWorkspaceRegistry(WORKSPACES),
    },
  })
  await apply(ctx)
  const invoke = (method: string, path: string, body?: unknown, headers?: Record<string, string>) => webServer.invoke(method, path, body, headers)
  const bound = await invoke('POST', '/commander/binding', { mode: 'new', workspaceId: 'ws-a', requestId: 'req_ws_summary_bind' })
  assert.equal(bound.status, 200)
  const commanderSessionId = controller.nextSessionId
  const definition = toolsService.registered
    .map((item) => item.definition as { name: string; execute: (args: Record<string, unknown>, exec: unknown) => Promise<unknown> })
    .find((item) => item.name === 'commander_workspace_update')
  assert.notEqual(definition, undefined)
  const exec = { agent: { id: commanderSessionId, session: { id: commanderSessionId } }, signal: { throwIfAborted: () => undefined } }
  return { ctx, storage, invoke, definition: definition as NonNullable<typeof definition>, exec, commanderSessionId }
}

const summaryOf = async (invoke: (method: string, path: string) => Promise<{ body: unknown }>, workspaceId: string): Promise<string | undefined> => {
  const state = await invoke('GET', '/commander/state')
  const workspaces = (state.body as { workspaces: Array<{ id: string; summary: string }> }).workspaces
  return workspaces.find((item) => item.id === workspaceId)?.summary
}

test('指挥官工具与设置页写同一个工作区摘要字段，最后一次写入生效', async () => {
  const { ctx, storage, invoke, definition, exec } = await setup()
  // 人类先保存一次：allowed=true + 初始摘要（源=manual）。
  const human = await invoke('PUT', '/commander/workspaces', {
    workspaces: [{ id: 'ws-a', allowed: true, summary: '人工初始摘要', policy: 'auto' }],
    requestId: 'req_ws_summary_human_1',
  })
  assert.equal(human.status, 200)
  assert.equal(await summaryOf(invoke, 'ws-a'), '人工初始摘要')
  assert.equal(recordsOf(storage).get('ws-a')?.summarySource, 'manual')

  // 指挥官工具改同一字段：内容一致、源=model、白名单/策略保留。
  const first = await definition.execute({ workspaceId: 'ws-a', summary: '指挥官维护：订单与结算' }, exec) as { summary: string; summarySource: string }
  assert.equal(first.summary, '指挥官维护：订单与结算')
  assert.equal(first.summarySource, 'model')
  assert.equal(await summaryOf(invoke, 'ws-a'), '指挥官维护：订单与结算')
  const afterTool = recordsOf(storage).get('ws-a')
  assert.equal(afterTool?.summarySource, 'model')
  assert.equal(afterTool?.allowed, true)
  assert.equal(afterTool?.capabilityPolicy?.mode, 'auto')

  // 人类再改：同一字段覆盖，源回到 manual。
  const humanAgain = await invoke('PUT', '/commander/workspaces', {
    workspaces: [{ id: 'ws-a', allowed: true, summary: '人工再改：电商后台', policy: 'auto' }],
    requestId: 'req_ws_summary_human_2',
  })
  assert.equal(humanAgain.status, 200)
  assert.equal(await summaryOf(invoke, 'ws-a'), '人工再改：电商后台')
  assert.equal(recordsOf(storage).get('ws-a')?.summarySource, 'manual')

  // 指挥官再改回：仍然可用。
  const second = await definition.execute({ workspaceId: 'Alpha', summary: '指挥官再改：订单系统' }, exec) as { summary: string }
  assert.equal(second.summary, '指挥官再改：订单系统')
  assert.equal(await summaryOf(invoke, 'ws-a'), '指挥官再改：订单系统')
  assert.equal(recordsOf(storage).get('ws-a')?.summarySource, 'model')
  disposeAll(ctx)
})

test('指挥官工具写摘要后向已连接的设置页广播整帧 snapshot', async () => {
  const { ctx, invoke, definition, exec } = await setup()
  const sse = await invoke('GET', '/commander/state', undefined, { accept: 'text/event-stream' })
  assert.match(sse.events[0] ?? '', /event: snapshot/)
  assert.doesNotMatch(sse.events[0] ?? '', /指挥官广播摘要/)
  await definition.execute({ workspaceId: 'ws-a', summary: '指挥官广播摘要' }, exec)
  const frames = sse.events.join('')
  assert.match(frames, /event: snapshot/)
  assert.match(frames, /"summary":"指挥官广播摘要"/)
  disposeAll(ctx)
})

test('PUT /commander/workspaces persists the workspace permission preset and clears it when unset', async () => {
  const { ctx, storage, invoke } = await setup()
  const saved = await invoke('PUT', '/commander/workspaces', {
    workspaces: [{ id: 'ws-a', allowed: true, permissionPreset: 'read-only' }],
    requestId: 'req_ws_permission_1',
  })
  assert.equal(saved.status, 200)
  assert.equal(recordsOf(storage).get('ws-a')?.permissionPreset, 'read-only')
  const state = await invoke('GET', '/commander/state')
  const row = (state.body as { workspaces: Array<{ id: string; permissionPreset: string }> }).workspaces.find((item) => item.id === 'ws-a')
  assert.equal(row?.permissionPreset, 'read-only')

  // 不设置 = 字段缺省（沿用宿主默认）；整体替换会清掉旧值。
  const cleared = await invoke('PUT', '/commander/workspaces', {
    workspaces: [{ id: 'ws-a', allowed: true }],
    requestId: 'req_ws_permission_2',
  })
  assert.equal(cleared.status, 200)
  assert.equal(recordsOf(storage).get('ws-a')?.permissionPreset, undefined)
  const stateAfter = await invoke('GET', '/commander/state')
  const rowAfter = (stateAfter.body as { workspaces: Array<{ id: string; permissionPreset: string }> }).workspaces.find((item) => item.id === 'ws-a')
  assert.equal(rowAfter?.permissionPreset, '')
  disposeAll(ctx)
})

/** SSE 帧 → {event,id,data}（与 tests/client/state.test.ts 的 SSEFrame 同形）。 */
function parseSseFrames(events: readonly string[]): Array<{ event: string; id?: string; data: string }> {
  return events.join('').split('\n\n').filter((block) => block.trim() !== '').map((block) => {
    let event = 'message'
    let id: string | undefined
    const dataLines: string[] = []
    for (const line of block.split('\n')) {
      if (line.startsWith('event: ')) event = line.slice('event: '.length)
      else if (line.startsWith('id: ')) id = line.slice('id: '.length)
      else if (line.startsWith('data: ')) dataLines.push(line.slice('data: '.length))
    }
    return { event, ...(id === undefined ? {} : { id }), data: dataLines.join('\n') }
  })
}

const toClientFrame = (frame: { event: string; id?: string; data: string }) => ({
  event: frame.event,
  data: frame.data,
  ...(frame.id === undefined ? {} : { id: frame.id }),
})

test('快照构建期间插入了别的广播（rev 前进）时，工作区摘要的 snapshot 仍不会被 rev 守卫丢弃', async () => {
  const storage = createFakeStorageDomain()
  const webServer = createFakeWebServer()
  const controller = createFakeSessionController()
  const toolsService = createFakeTools()
  // 可门控的 workspaceRegistry：在 workspace_update 的 buildSnapshot → buildWorkspaceViews → list()
  // 处停住，模拟「快照构建是异步的，期间有别的 SSE 广播推进 hub.rev」。
  let listCalls = 0
  let gateAfter = -1
  let gate: Promise<void> | undefined
  let releaseGate: (() => void) | undefined
  const baseRegistry = createFakeWorkspaceRegistry(WORKSPACES)
  const registry = {
    ...baseRegistry,
    async list() {
      listCalls += 1
      const rows = await baseRegistry.list()
      if (listCalls === gateAfter) await gate
      return rows
    },
  }
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer,
      sessionController: controller,
      tools: toolsService,
      workspaceRegistry: registry,
    },
  })
  await apply(ctx)
  const invoke = (method: string, path: string, body?: unknown, headers?: Record<string, string>) => webServer.invoke(method, path, body, headers)
  try {
    const bound = await invoke('POST', '/commander/binding', { mode: 'new', workspaceId: 'ws-a', requestId: 'req_ws_race_bind' })
    assert.equal(bound.status, 200)
    const commanderSessionId = controller.nextSessionId
    const definition = toolsService.registered
      .map((item) => item.definition as { name: string; execute: (args: Record<string, unknown>, exec: unknown) => Promise<unknown> })
      .find((item) => item.name === 'commander_workspace_update')
    assert.notEqual(definition, undefined)
    const exec = { agent: { id: commanderSessionId, session: { id: commanderSessionId } }, signal: { throwIfAborted: () => undefined } }

    const sse = await invoke('GET', '/commander/state', undefined, { accept: 'text/event-stream' })
    assert.equal(sse.status, 200)
    let clientState = createInitialState()
    for (const frame of parseSseFrames(sse.events)) clientState = applyEvent(clientState, toClientFrame(frame))
    assert.equal(clientState.workspaces.find((row) => row.id === 'ws-a')?.summary, '')

    gateAfter = listCalls + 2 // collectWorkspaceDirectory 一次 + buildWorkspaceViews 一次
    gate = new Promise<void>((resolve) => { releaseGate = resolve })
    const pending = definition.execute({ workspaceId: 'ws-a', summary: '构建期间插播后的摘要' }, exec)

    let spins = 0
    while (listCalls < gateAfter && spins < 500) { await new Promise((resolve) => setTimeout(resolve, 1)); spins += 1 }
    assert.equal(listCalls, gateAfter, 'should be blocked inside buildSnapshot → buildWorkspaceViews')
    assert.equal(clientState.workspaces.find((row) => row.id === 'ws-a')?.summary, '', 'snapshot not broadcast yet')

    // 构建快照的 await 期间，别的路径（assistant/message → commander.message + commander.status）广播推进 rev。
    ctx.emit('session/event', { id: commanderSessionId }, {
      type: 'assistant/message',
      time: Date.now(),
      data: { turn: 1, seq: 1, message: { content: [{ type: 'text', text: '构建期间插播' }] } },
    })
    releaseGate?.()
    const result = await pending as { summary?: string }
    assert.equal(result.summary, '构建期间插播后的摘要')

    const frames = parseSseFrames(sse.events)
    for (const frame of frames) clientState = applyEvent(clientState, toClientFrame(frame))
    const finalFrame = frames.filter((frame) => frame.event === 'snapshot').at(-1)
    assert.ok(finalFrame?.id !== undefined)
    assert.equal(Number(finalFrame.id) - 1, (JSON.parse(finalFrame.data) as { rev?: number }).rev, 'broadcast snapshot 的 rev 必须紧跟当前 hub.rev（id 的前一位）')
    assert.equal(clientState.workspaces.find((row) => row.id === 'ws-a')?.summary, '构建期间插播后的摘要')
  } finally {
    disposeAll(ctx)
  }
})

test('GET /commander/state（refresh/轮询）的快照同样对齐 rev：构建中有广播也不会被守卫丢弃', async () => {
  const { ctx, storage, invoke, commanderSessionId } = await setup()
  try {
    const sse = await invoke('GET', '/commander/state', undefined, { accept: 'text/event-stream' })
    let clientState = createInitialState()
    for (const frame of parseSseFrames(sse.events)) clientState = applyEvent(clientState, toClientFrame(frame))
    assert.equal(clientState.workspaces.find((row) => row.id === 'ws-a')?.summary, '')

    // 直接改存储（模拟另一个写者已落盘但客户端还没见到；不要走会广播的 PUT/workspace_update）。
    const domain = await storage.open(commanderDomainSpec)
    const stores = createStores(domain)
    if (stores.workspaces.get('ws-a') === undefined) {
      await stores.workspaces.put(defaultWorkspaceRecord({ id: 'ws-a', name: 'Alpha', path: '/tmp/a' }))
    }
    await stores.workspaces.patch('ws-a', (current) => ({ ...current, summary: 'HTTP 刷新应带到的新摘要' }))

    const pending = invoke('GET', '/commander/state')
    // invoke 已同步进入 handleStateJson → snapshotOf：snapshot.rev 在 buildSnapshot 的第一个 await 前已取定。
    // 此刻插一条广播，hub.rev 前进 → 旧实现里 response.rev 落后，applySnapshot 会整帧丢弃。
    ctx.emit('session/event', { id: commanderSessionId }, {
      type: 'assistant/message',
      time: Date.now(),
      data: { turn: 1, seq: 2, message: { content: [{ type: 'text', text: 'HTTP 快照构建期间插播' }] } },
    })
    for (const frame of parseSseFrames(sse.events)) clientState = applyEvent(clientState, toClientFrame(frame))

    const response = await pending
    assert.equal(response.status, 200)
    const body = response.body as { rev: number; workspaces: Array<{ id: string; summary: string }> }
    assert.equal(body.workspaces.find((row) => row.id === 'ws-a')?.summary, 'HTTP 刷新应带到的新摘要')
    clientState = applySnapshot(clientState, body as never)
    assert.equal(clientState.workspaces.find((row) => row.id === 'ws-a')?.summary, 'HTTP 刷新应带到的新摘要')
  } finally {
    disposeAll(ctx)
  }
})
