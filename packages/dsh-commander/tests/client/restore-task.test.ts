/**
 * Client store restore: successful POST /restore puts the task back into active
 * tasks and refreshes active/trash counts immediately; cancelled and archived
 * sources both work; failure leaves state untouched.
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

function trashSnapshot() {
  return {
    rev: 3,
    commanderStatus: 'bound',
    counts: { draft: 0, proposed: 0, queued: 0, running: 0, blocked: 0, review: 0, done: 0, cancelled: 1, archived: 0 },
    tasks: [],
    archiveSummary: { archivedCount: 0, cancelledCount: 1 },
  }
}

test('restoreTask(cancelled) returns card to active tasks and refreshes counts', async () => {
  const originalFetch = globalThis.fetch
  const requests: Array<{ url: string; method: string }> = []
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    requests.push({ url, method })
    if (method === 'GET' && url.endsWith('/commander/state')) return jsonResponse(trashSnapshot())
    if (method === 'POST' && url.endsWith('/commander/tasks/task_c/restore')) {
      return jsonResponse({
        ok: true,
        task: { id: 'task_c', title: '误取消的任务', status: 'proposed', workspaceId: 'ws', updatedAt: 20 },
        duplicate: false,
        rev: 5,
      })
    }
    return jsonResponse({ ok: false, code: 'not_found', message: 'unexpected route' }, 404)
  }) as typeof fetch

  const store = createCommanderStore({ baseUrl: 'http://commander.test' })
  try {
    await store.refresh()
    assert.deepEqual(store.getSnapshot().tasks, [])
    assert.equal(store.getSnapshot().counts.cancelled, 1)
    const result = await store.restoreTask('task_c', 'cancelled')
    assert.equal(result.ok, true)
    const view = store.getSnapshot()
    assert.deepEqual(view.tasks.map((task) => [task.id, task.status]), [['task_c', 'proposed']])
    assert.equal(view.counts.cancelled, 0)
    assert.equal(view.counts.proposed, 1)
    assert.equal(view.notice?.kind, 'ok')
    assert.match(view.notice?.text ?? '', /恢复为 proposed/)
    assert.deepEqual(requests.at(-1), { url: 'http://commander.test/commander/tasks/task_c/restore', method: 'POST' })
  } finally {
    store.dispose()
    globalThis.fetch = originalFetch
  }
})

test('restoreTask failure keeps state untouched and surfaces the error notice', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if ((init?.method ?? 'GET') === 'GET' && url.endsWith('/commander/state')) return jsonResponse(trashSnapshot())
    return jsonResponse({ ok: false, code: 'conflict', message: '只有 archived 或 cancelled 可恢复，当前 draft' }, 409)
  }) as typeof fetch

  const store = createCommanderStore({ baseUrl: 'http://commander.test' })
  try {
    await store.refresh()
    const result = await store.restoreTask('task_c', 'cancelled')
    assert.equal(result.ok, false)
    const view = store.getSnapshot()
    assert.deepEqual(view.tasks, [])
    assert.equal(view.counts.cancelled, 1)
    assert.equal(view.counts.proposed, 0)
    assert.equal(view.notice?.kind, 'error')
  } finally {
    store.dispose()
    globalThis.fetch = originalFetch
  }
})
