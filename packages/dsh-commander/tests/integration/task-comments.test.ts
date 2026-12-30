import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../../src/host/index.ts'
import { createFakeAgents, createFakeCtx, createFakeSessions, createFakeSessionController, createFakeStorageDomain, createFakeWebServer, createFakeWorkspaceRegistry, disposeAll } from '../fakes/fakes.ts'
import type { TaskRecord } from '../../src/host/schema.ts'

function task(): TaskRecord {
  return {
    v: 1, id: 'task_comment_route', title: '评论路由', goal: 'g', status: 'draft', workspaceId: 'ws-1',
    priority: 'normal', commandId: '', assignments: [], acceptance: [], round: 1,
    timeline: [{ at: 100, type: 'created', text: 'created' }],
    version: 1, createdAt: 100, updatedAt: 100, lastActivityAt: 100,
  }
}

test('POST /commander/tasks/:id/comments persists, projects timeline and is idempotent without binding', async () => {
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
      workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-1', name: 'WS', path: '/tmp/ws-1' }]),
      sessions: createFakeSessions([]),
    },
  })
  await apply(ctx)
  const tables = storage.mediums.get('commander')
  const tasks = tables?.get('tasks') as Map<string, TaskRecord> | undefined
  assert.ok(tasks !== undefined)
  tasks.set('task_comment_route', task())
  const invoke = (method: string, path: string, body?: unknown) => webServer.invoke(method, path, body)
  const first = await invoke('POST', '/commander/tasks/task_comment_route/comments', { text: '请看看这个评论', requestId: 'req_comment_route_1' })
  assert.equal(first.status, 200)
  const firstBody = first.body as { ok: boolean; commentId: string; notified: boolean; duplicate: boolean }
  assert.equal(firstBody.ok, true)
  assert.equal(firstBody.notified, false, 'unbound commander keeps the comment but cannot notify')
  assert.equal(firstBody.duplicate, false)
  const second = await invoke('POST', '/commander/tasks/task_comment_route/comments', { text: '请看看这个评论', requestId: 'req_comment_route_1' })
  assert.equal(second.status, 200)
  const secondBody = second.body as { commentId: string; duplicate: boolean; notified: boolean }
  assert.equal(secondBody.commentId, firstBody.commentId)
  assert.equal(secondBody.duplicate, true)
  assert.equal(secondBody.notified, false)
  const detail = await invoke('GET', '/commander/tasks/task_comment_route')
  assert.equal(detail.status, 200)
  const body = detail.body as { timeline: Array<{ type: string; commentId?: string }>; comments: Array<{ id: string }>; task: { status: string; round: number } }
  assert.equal(body.task.status, 'draft')
  assert.equal(body.task.round, 1)
  assert.equal(body.comments.length, 1)
  assert.equal(body.timeline.some(item => item.type === 'comment' && item.commentId === firstBody.commentId), true)
  disposeAll(ctx)
})
