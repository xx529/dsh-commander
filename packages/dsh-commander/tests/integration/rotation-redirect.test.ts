// R6：换任后旧会话提问的 Host 装配测试。
// 覆盖：apply 后在 `agent/pre-step` 上注册；转投走真实 deliverer → sessionController.prompt；
// 新会话已有用户消息时只注入 notice；旧会话工具可用性不被本模块改动。
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import type { SessionLinkRecord } from '../../src/host/schema.ts'
import {
  createFakeAgents,
  createFakeCtx,
  createFakeSessionController,
  createFakeStorageDomain,
  createFakeWebServer,
  createFakeWorkspaceRegistry,
} from '../fakes/fakes.ts'

const NOW = Date.now()
const OLD = 'session-old'
const NEW = 'session-new'

interface SetupOptions {
  /** 新会话日志事件（判断是否已有用户消息）。 */
  newEvents?: Array<Record<string, unknown>>
  archived?: string[]
}

async function setup(options: SetupOptions = {}) {
  const storage = createFakeStorageDomain()
  const webServer = createFakeWebServer()
  const controller = createFakeSessionController()
  controller.nextSessionId = NEW
  const agents = createFakeAgents()
  agents.add(OLD)
  agents.add(NEW)
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer,
      sessionController: controller,
      agents,
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-a', name: 'A', path: '/tmp/a' }], { archivedSessionIds: options.archived ?? [] }),
      sessions: {
        async get(sessionId: string) {
          return { id: sessionId, events: [] }
        },
      },
      sessionQuery: {
        async readSession(sessionId: string) {
          return { session: { id: sessionId }, events: sessionId === NEW ? (options.newEvents ?? []) : [] }
        },
        async readTitleSnapshots(ids: readonly string[]) {
          return ids.map((sessionId) => ({
            sessionId,
            status: 'fulfilled',
            value: { title: { title: sessionId === NEW ? '第 3 任 · 2026-12-09' : '第 2 任 · 2026-12-08' } },
          }))
        },
      },
    },
  })
  await apply(ctx)
  const stores = createStores(await storage.open(commanderDomainSpec))
  await stores.config.update((current) => ({
    ...current,
    commander: {
      workspaceId: 'ws-a',
      workspacePath: '/tmp/a',
      sessionId: NEW,
      model: { provider: 'deepseek', model: 'deepseek-chat' },
      rotation: { enabled: true, periodDays: 1, includeUserTail: true, toolAudit: false, generation: 3, generationStartedAt: NOW },
    },
  }))
  const retired: SessionLinkRecord = {
    v: 1,
    sessionId: OLD,
    workspaceId: 'ws-a',
    taskId: '',
    role: 'commander',
    mode: 'new',
    createdAt: NOW - 86_400_000,
    generation: 2,
    status: 'retired',
    retiredAt: NOW - 1000,
  }
  const current: SessionLinkRecord = {
    v: 1,
    sessionId: NEW,
    workspaceId: 'ws-a',
    taskId: '',
    role: 'commander',
    mode: 'new',
    createdAt: NOW,
    generation: 3,
    status: 'idle',
  }
  await stores.sessions.upsert(retired)
  await stores.sessions.upsert(current)
  return { ctx, controller, stores, agents }
}

function userMessage(text: string): Record<string, unknown> {
  return { id: `msg-${text}`, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] }
}

type Listener = (payload: unknown, next: () => Promise<{ kind: string; messages?: unknown[] }>) => Promise<{ kind: string; messages?: unknown[] }>

function preStepListener(ctx: ReturnType<typeof createFakeCtx>): Listener {
  const listeners = (ctx.listeners.get('agent/pre-step') ?? []) as unknown as Listener[]
  // 2026-12-11：Host 现在还会注册 task-status 静默注入监听；rotation 接管器是后注册的那个。
  assert.ok(listeners.length >= 1, 'Host 应注册 agent/pre-step 监听')
  return listeners[listeners.length - 1]!
}

async function drive(listener: Listener, agentId: string, text: string) {
  const message = userMessage(text)
  return await listener(
    { agent: { id: agentId }, messages: [message] },
    async () => ({ kind: 'enter', messages: [message] }),
  )
}

test('redirect(host): 新会话空 → 旧会话问题投到当前绑定会话（真实 prompt 通道）', async () => {
  const host = await setup()
  const listener = preStepListener(host.ctx)
  const decision = await drive(listener, OLD, 'R6 场景二：旧会话提问')

  assert.equal(host.controller.prompts.length, 1)
  const prompt = host.controller.prompts[0]!
  assert.equal(prompt.sessionId, NEW)
  assert.equal(prompt.mode, 'queue')
  assert.deepEqual(prompt.content, [{ type: 'text', text: 'R6 场景二：旧会话提问' }])
  assert.match(String(prompt.requestId), /^req_rot_/)

  const context = (decision.messages as Array<{ source: Record<string, unknown>; content: Array<{ text: string }> }>)[1]!
  assert.equal(context.source.kind, 'commander-rotation-redirect')
  assert.match(context.content[0]!.text, /已转到新会话/)
  assert.match(context.content[0]!.text, /ID：session-new/)
  assert.match(context.content[0]!.text, /第 3 任 · 2026-12-09/)
})

test('redirect(host): 新会话已有用户消息 → 不调用 prompt，只注入换任提醒', async () => {
  const host = await setup({
    newEvents: [
      {
        type: 'user/message',
        data: { source: { kind: 'user' }, message: { content: [{ type: 'text', text: '新会话里的第一问' }] } },
      },
    ],
  })
  const listener = preStepListener(host.ctx)
  const decision = await drive(listener, OLD, 'R6 场景三：旧会话又问')

  assert.equal(host.controller.prompts.length, 0)
  const context = (decision.messages as Array<{ source: Record<string, unknown>; content: Array<{ text: string }> }>)[1]!
  assert.equal(context.source.kind, 'commander-rotation-notice')
  assert.match(context.content[0]!.text, /当前会话已经有对话，这条消息没有转投/)
  assert.match(context.content[0]!.text, /请打开上面的新会话继续/)
})

test('redirect(host): 新会话已归档 → 不调用 prompt，提醒恢复', async () => {
  const host = await setup({ archived: [NEW] })
  const listener = preStepListener(host.ctx)
  const decision = await drive(listener, OLD, 'R6 边界：新会话归档')

  assert.equal(host.controller.prompts.length, 0)
  const context = (decision.messages as Array<{ source: Record<string, unknown>; content: Array<{ text: string }> }>)[1]!
  assert.equal(context.source.kind, 'commander-rotation-notice')
  assert.match(context.content[0]!.text, /当前会话已被归档/)
})

test('redirect(host): 新会话已有排队中的 nextTurn 输入 → 不转投', async () => {
  const host = await setup()
  const agent = host.agents.get(NEW) as unknown as { inbox?: { nextTurn?: unknown[]; nextStep?: unknown[] } }
  agent.inbox = { nextTurn: [{ id: 'pending-user' }], nextStep: [{ id: 'handoff' }] }
  const listener = preStepListener(host.ctx)
  const decision = await drive(listener, OLD, 'R6 边界：新会话已排队用户输入')
  assert.equal(host.controller.prompts.length, 0)
  const context = (decision.messages as Array<{ source: Record<string, unknown> }>)[1]!
  assert.equal(context.source.kind, 'commander-rotation-notice')
})

test('redirect(host): 当前会话提问不触发接管（换任后新会话照旧）', async () => {
  const host = await setup()
  const listener = preStepListener(host.ctx)
  const decision = await drive(listener, NEW, '新会话正常提问')
  assert.equal(host.controller.prompts.length, 0)
  assert.equal((decision.messages as unknown[]).length, 1)
})
