// Host 接线：任务卡 runtime 合计字段 = 主会话 + subagent/teammate 本轮 token；
// snapshot/SSE 实时更新；旧宿主无 subagents 服务时给主会话下限并标 incomplete。
import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { defaultWorkspaceRecord, type TaskRecord } from '../../src/host/schema.ts'
import { createFakeCtx, createFakeSessionController, createFakeStorageDomain, createFakeWebServer, createFakeWorkspaceRegistry } from '../fakes/fakes.ts'

interface RuntimeRow {
  runtime?: {
    roundTokens?: number
    roundTokensTotal?: number
    roundTokensComplete?: boolean
    roundTokensSubagents?: number
    roundTokensMissing?: number
  }
}

interface Event {
  seq: number
  type: string
  time: number
  data: Record<string, unknown>
}

function task(id: string, primarySessionId: string): TaskRecord {
  const now = Date.now()
  return {
    v: 1, id, title: `任务 ${id}`, goal: '目标', status: 'running', workspaceId: 'ws-tok',
    priority: 'normal', commandId: '', dispatchId: 'dec_tok', assignments: [primarySessionId],
    primarySessionId, acceptance: [], round: 1, timeline: [], version: 1,
    createdAt: now - 120_000, updatedAt: now - 120_000, lastActivityAt: now - 120_000,
  }
}

async function setup(options: { descendants: string[] | undefined; logs: Record<string, { events: Event[]; inheritedEventCount?: number } | undefined> }) {
  const storage = createFakeStorageDomain()
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  const now = Date.now()
  const mainId = 'sess-main'
  const t = task('task_tok', mainId)
  await stores.tasks.put(t)
  await stores.sessions.upsert({
    v: 1, sessionId: mainId, workspaceId: 'ws-tok', taskId: t.id, role: 'work', mode: 'new',
    createdAt: now - 120_000, round: 1, status: 'running',
  })
  await stores.dispatches.put({
    v: 1, id: 'dec_tok', taskId: t.id, createdAt: now - 120_000,
    prefilter: { workspaceIds: [], sessionIds: [], scores: {}, truncated: false },
    candidates: [], modelSuggestion: '',
    jev: { provider: 'none', endpoint: '', model: '', requestId: 'req', latencyMs: 0, ok: false },
    outcome: 'auto', round: 1, kind: 'initial',
  })
  await stores.workspaces.replaceAll([{ ...defaultWorkspaceRecord({ id: 'ws-tok', name: 'TOK', path: '/tmp/tok' }), allowed: true }])
  const logs = options.logs
  const ctx = createFakeCtx({
    services: {
      storageDomain: storage,
      webServer: createFakeWebServer(),
      sessionController: createFakeSessionController(),
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-tok', name: 'TOK', path: '/tmp/tok', sessionIds: [mainId] }]),
      sessions: { get: async (sessionId: string) => (logs[sessionId] !== undefined ? { id: sessionId } : undefined) },
      sessionQuery: {
        readSession: async (sessionId: string) => {
          const log = logs[sessionId]
          if (log === undefined) throw new Error('unreadable')
          return { events: log.events, inheritedEventCount: log.inheritedEventCount ?? 0 }
        },
      },
      ...(options.descendants === undefined
        ? {}
        : { subagents: { listDescendants: async () => options.descendants!.map(id => ({ kind: 'child', id, mode: 'continuable' })) } }),
    },
  })
  await apply(ctx)
  return { ctx, stores, task: t, logs, webServer: ctx.services.get('webServer') as ReturnType<typeof createFakeWebServer> }
}

const usage = (seq: number, time: number, turn: number, step: number, input: number, output: number): Event => ({
  seq, type: 'assistant/message', time, data: { turn, step, usage: { inputTokens: input, outputTokens: output } },
})

test('snapshot exposes main + subagent/teammate round token total with completeness', async () => {
  const now = Date.now()
  const host = await setup({
    descendants: ['sess-sub', 'sess-team'],
    logs: {
      'sess-main': { events: [usage(1, now - 50_000, 1, 1, 1_000, 100)] },
      'sess-sub': { events: [usage(1, now - 40_000, 1, 1, 200, 20)] },
      'sess-team': { events: [usage(1, now - 30_000, 1, 1, 300, 30)] },
    },
  })
  const state = await host.webServer.invoke('GET', '/commander/state')
  assert.equal(state.status, 200)
  const row = (state.body as { tasks: RuntimeRow[] }).tasks.find(item => item.id === host.task.id)
  assert.equal(row?.runtime?.roundTokens, 1_100)
  assert.equal(row?.runtime?.roundTokensSubagents, 550)
  assert.equal(row?.runtime?.roundTokensTotal, 1_650)
  assert.equal(row?.runtime?.roundTokensComplete, true)
  assert.equal(row?.runtime?.roundTokensMissing, 0)
})

test('SSE child usage event updates the aggregated total in real time', async () => {
  const now = Date.now()
  const host = await setup({
    descendants: ['sess-sub'],
    logs: {
      'sess-main': { events: [usage(1, now - 50_000, 1, 1, 1_000, 0)] },
      'sess-sub': { events: [usage(1, now - 40_000, 1, 1, 100, 0)] },
    },
  })
  await host.webServer.invoke('GET', '/commander/state')
  const stream = await host.webServer.invoke('GET', '/commander/state', undefined, { accept: 'text/event-stream' })
  const at = Date.now()
  host.ctx.emit('session/event', { id: 'sess-sub' }, usage(2, at, 1, 2, 50, 0))
  await new Promise(resolve => setTimeout(resolve, 80))
  const frames = stream.events.join('').split('\n\n')
  const updated = frames.filter(frame => frame.includes('event: task.updated')).at(-1)
  assert.ok(updated !== undefined)
  assert.match(updated, /"roundTokensTotal":1150/u)
  assert.match(updated, /"roundTokensSubagents":150/u)
})

test('snapshot without subagents service: complete=false and only the main lower bound is shown', async () => {
  const now = Date.now()
  const host = await setup({
    descendants: undefined,
    logs: { 'sess-main': { events: [usage(1, now - 50_000, 1, 1, 1_000, 0)] } },
  })
  const state = await host.webServer.invoke('GET', '/commander/state')
  const row = (state.body as { tasks: RuntimeRow[] }).tasks.find(item => item.id === host.task.id)
  assert.equal(row?.runtime?.roundTokensTotal, 1_000)
  assert.equal(row?.runtime?.roundTokensComplete, false)
  assert.equal(row?.runtime?.roundTokensMissing, undefined)
})
