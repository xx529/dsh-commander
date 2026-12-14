/**
 * Client store cancel: successful POST /cancel removes the card from active
 * tasks immediately and keeps queue/cancelled counts in sync; a failed cancel
 * leaves state untouched.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createCommanderStore } from '../../src/client/store.ts'

function jsonResponse(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as unknown as Response
}

function queuedSnapshot() {
  return {
    rev: 3,
    commanderStatus: 'bound',
    counts: { draft: 0, proposed: 0, queued: 1, running: 0, blocked: 0, review: 0, done: 0, cancelled: 0, archived: 0 },
    tasks: [{ id: 'task_q', title: '排队中的任务', status: 'queued', workspaceId: 'ws', updatedAt: 10 }],
    archiveSummary: { archivedCount: 0, cancelledCount: 0 },
  }
}

test('cancelTask removes a queued task from active tasks and updates queue counts', async () => {
  const originalFetch = globalThis.fetch
  const requests: Array<{ url: string; method: string }> = []
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    requests.push({ url, method })
    if (method === 'GET' && url.endsWith('/commander/state')) return jsonResponse(queuedSnapshot())
    if (method === 'POST' && url.endsWith('/commander/tasks/task_q/cancel')) {
      return jsonResponse({
        ok: true,
        task: { id: 'task_q', title: '排队中的任务', status: 'cancelled', workspaceId: 'ws', updatedAt: 20 },
        duplicate: false,
        rev: 5,
      })
    }
    return jsonResponse({ ok: false, code: 'not_found', message: 'unexpected route' }, 404)
  }) as typeof fetch

  const store = createCommanderStore({ baseUrl: 'http://commander.test' })
  try {
    await store.refresh()
    assert.deepEqual(store.getSnapshot().tasks.map(task => task.id), ['task_q'])
    assert.equal(store.getSnapshot().counts.queued, 1)
    const result = await store.cancelTask('task_q')
    assert.equal(result.ok, true)
    const view = store.getSnapshot()
    assert.deepEqual(view.tasks, [])
    assert.equal(view.counts.queued, 0)
    assert.equal(view.counts.cancelled, 1)
    assert.equal(view.notice?.kind, 'ok')
    assert.deepEqual(requests.at(-1), { url: 'http://commander.test/commander/tasks/task_q/cancel', method: 'POST' })
  } finally {
    store.dispose()
    globalThis.fetch = originalFetch
  }
})

test('cancelTask failure keeps the task and surfaces the error notice', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if ((init?.method ?? 'GET') === 'GET' && url.endsWith('/commander/state')) return jsonResponse(queuedSnapshot())
    return jsonResponse({ ok: false, code: 'conflict', message: '取消任务前停止工作会话失败' }, 409)
  }) as typeof fetch

  const store = createCommanderStore({ baseUrl: 'http://commander.test' })
  try {
    await store.refresh()
    const result = await store.cancelTask('task_q')
    assert.equal(result.ok, false)
    const view = store.getSnapshot()
    assert.deepEqual(view.tasks.map(task => task.id), ['task_q'])
    assert.equal(view.counts.queued, 1)
    assert.equal(view.counts.cancelled, 0)
    assert.equal(view.notice?.kind, 'error')
  } finally {
    store.dispose()
    globalThis.fetch = originalFetch
  }
})
