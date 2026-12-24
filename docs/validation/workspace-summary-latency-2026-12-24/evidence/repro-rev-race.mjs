// 复现：commander_workspace_update 构建 snapshot 期间有别的 SSE 广播推进 rev，
// 导致 snapshot 的 data.rev 落后于客户端已应用的 state.rev，被 applySnapshot 丢弃。
// 隔离（NODE_TEST_CONTEXT 下 legacy JSON fake 存储），不触碰 live。
import assert from 'node:assert/strict'
import { apply } from '/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/src/host/index.ts'
import { applyEvent, createInitialState } from '/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/src/client/state.ts'
import {
  createFakeCtx, createFakeSessionController, createFakeStorageDomain,
  createFakeTools, createFakeWebServer, createFakeWorkspaceRegistry, disposeAll,
} from '/Users/lzx/Documents/GitHub/dsh-commander/packages/dsh-commander/tests/fakes/fakes.ts'

const WORKSPACES = [
  { id: 'ws-a', name: 'Alpha', path: '/tmp/a' },
  { id: 'ws-b', name: 'Beta', path: '/tmp/b' },
]

const storage = createFakeStorageDomain()
const webServer = createFakeWebServer()
const controller = createFakeSessionController()
const toolsService = createFakeTools()

// 可门控的 workspaceRegistry：在第 N 次 list() 时暂停，便于在 buildSnapshot 中途插入广播。
let listCalls = 0
let gateAfter = -1
let gatePromise
let release
const makeGate = () => { gatePromise = new Promise((resolve) => { release = resolve }) }
const rawRegistry = createFakeWorkspaceRegistry(WORKSPACES)
const registry = {
  ...rawRegistry,
  async list() {
    listCalls += 1
    const rows = await rawRegistry.list()
    if (listCalls === gateAfter) await gatePromise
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
const invoke = (method, path, body, headers) => webServer.invoke(method, path, body, headers)

// 绑定 → 拿到指挥官会话
const bound = await invoke('POST', '/commander/binding', { mode: 'new', workspaceId: 'ws-a', requestId: 'req_repro_bind' })
assert.equal(bound.status, 200)
const commanderSessionId = controller.nextSessionId

const definition = toolsService.registered
  .map((item) => item.definition)
  .find((item) => item.name === 'commander_workspace_update')
assert.notEqual(definition, undefined)
const exec = { agent: { id: commanderSessionId, session: { id: commanderSessionId } }, signal: { throwIfAborted: () => undefined } }

// 1) 客户端建立 SSE：首帧 snapshot
const sse = await invoke('GET', '/commander/state', undefined, { accept: 'text/event-stream' })
assert.equal(sse.status, 200)
assert.match(sse.events[0] ?? '', /event: snapshot/)

// 2) 在 workspace_update 内 buildSnapshot 的 buildWorkspaceViews → registry.list() 处设门
//    先探明 list 的调用序号：bind 不调；SSE attach 调 1 次；workspace_update 的 collectWorkspaceDirectory 调 1 次；
//    onWorkspaceChanged → snapshot → buildWorkspaceViews 再调 1 次。用动态门控：在工具 execute 前把 gateAfter 设为 listCalls+3。
gateAfter = listCalls + 2
makeGate()

const t0 = performance.now()
const pending = definition.execute({ workspaceId: 'ws-a', summary: '复现摘要-应显示在设置页' }, exec)

// 3) 等 buildSnapshot 停在门内
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let spins = 0
while (listCalls < gateAfter && spins < 200) { await sleep(1); spins += 1 }
const atGate = listCalls === gateAfter
if (!atGate) {
  release?.()
  await pending
  throw new Error(`did not reach gate: listCalls=${listCalls} gateAfter=${gateAfter}`)
}

// 4) 模拟构建期间另一条广播：用 commander 工具的 list 前先发一条 board read 广播（任意广播都会 rev+=1）
//    这里用 GET /commander/state? 不行（不广播）；用 POST /commander/board/tasks/:id/read 需任务——走内部事件不容易。
//    用 commander.status 的广播路径：往指挥官会话发 session/event（run 之前绑定绑定成功；emit 会同步广播）。
ctx.emit('session/event', { id: commanderSessionId }, { type: 'assistant/message', time: Date.now(), data: { message: { content: [{ type: 'text', text: '...' }] } } })

// 5) 放行门控
release()
const result = await pending
const t1 = performance.now()
console.log('tool result summary:', result.summary, 'elapsed ms:', (t1 - t0).toFixed(1))

// 6) 解析所有 SSE 帧并回放客户端状态机
const raw = sse.events.join('')
const frames = raw.split('\n\n').filter(Boolean).map((block) => {
  const ev = /^event: (.+)$/m.exec(block)?.[1]
  const id = /^id: (.+)$/m.exec(block)?.[1]
  const data = /^data: (.+)$/m.exec(block)?.[1]
  return { ev, id, data }
})
for (const f of frames) console.log('FRAME', f.ev, 'id=' + f.id, (f.data ?? '').slice(0, 90).replace(/\n/g, ' '))
let state = createInitialState()
for (const f of frames) state = applyEvent(state, { event: f.ev, id: f.id, data: f.data })
const row = state.workspaces.find((w) => w.id === 'ws-a')
console.log('CLIENT state.rev=', state.rev, 'ws-a summary=', JSON.stringify(row?.summary))
disposeAll(ctx)
