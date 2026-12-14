// 注入预览标题的端到端断言：确认卡标题把轮次固定放在任务名末尾。
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import {
  createFakeAgents,
  createFakeCtx,
  createFakeSessions,
  createFakeSessionController,
  createFakeStorageDomain,
  createFakeWebServer,
  createFakeWorkspaceRegistry,
  disposeAll,
} from '../fakes/fakes.ts'

async function setup() {
  const storage = createFakeStorageDomain()
  const webServer = createFakeWebServer()
  const controller = createFakeSessionController()
  const agents = createFakeAgents()
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer,
      sessionController: controller,
      agents,
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-a', name: 'A', path: '/tmp/a' }]),
      sessions: createFakeSessions([]),
    },
  })
  await apply(ctx)
  const stores = createStores(await storage.open(commanderDomainSpec))
  return { ctx, webServer, controller, agents, stores, sessionId: controller.nextSessionId }
}

test('dispatch-confirm previewTitle puts the round at the end after the task title', async () => {
  const host = await setup()
  await host.stores.tasks.put({
    v: 1,
    id: 'task_confirm_1',
    title: '析：足球实验调优平台产品需求（第一版）',
    goal: '验证确认卡标题',
    status: 'proposed',
    workspaceId: 'ws-a',
    priority: 'normal',
    commandId: '',
    assignments: [],
    acceptance: [],
    round: 6,
    timeline: [],
    version: 1,
    createdAt: 1,
    updatedAt: 1,
    lastActivityAt: 1,
  })
  await host.webServer.invoke('POST', '/commander/binding', { mode: 'new', workspaceId: 'ws-a', requestId: 'req_bind_confirm_title' })
  const agent = host.agents.add(host.sessionId)
  const sent = await host.webServer.invoke('POST', '/commander/message', {
    text: '[dispatch-confirm] 自定义\ndecisionId=dec_title taskId=task_confirm_1\ntarget=workspaceId:ws-a;mode:new',
    requestId: 'req_confirm_title_1',
    injection: 'dispatch-confirm',
  })
  assert.equal(sent.status, 200)
  assert.equal(agent.followups.length, 1)
  const message = agent.followups[0] as { source: Record<string, unknown> }
  assert.equal(message.source.previewTitle, '确认卡 · 析：足球实验调优平台产品需求（第一版） · 第 6 轮')
  disposeAll(host.ctx)
})
