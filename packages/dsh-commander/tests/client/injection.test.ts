/**
 * Client injection transport: dispatch-card choices must not create an
 * optimistic user bubble; they use the same POST /commander/message route with
 * an explicit `injection` marker so the Host can deliver a context message.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createCommanderStore } from '../../src/client/store.ts'

test('sendInjection posts injection=dispatch-confirm without adding a user message', async () => {
  const originalFetch = globalThis.fetch
  const calls: Array<{ url: string; body: Record<string, unknown> }> = []
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> })
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, messageId: 'inj_1', sessionId: 'session-commander', accepted: true, queued: false, busy: false, injection: 'dispatch-confirm', rev: 1 }),
    } as unknown as Response
  }) as typeof fetch

  const store = createCommanderStore({ baseUrl: 'http://commander.test' })
  try {
    const before = store.getSnapshot()
    assert.deepEqual(before.messages, [])
    const text = '[dispatch-confirm] 取消\ndecisionId=dec_1 taskId=task_1'
    const result = await store.sendInjection('dispatch-confirm', text)
    assert.equal(result.ok, true)
    // 不写乐观消息、不进入本地消息列表（面板不应出现用户气泡）。
    assert.deepEqual(store.getSnapshot().messages, before.messages)
    assert.equal(store.getSnapshot().sending, false)
    assert.equal(calls.length, 1)
    assert.equal(calls[0]?.url, 'http://commander.test/commander/message')
    assert.equal(calls[0]?.body.injection, 'dispatch-confirm')
    assert.equal(calls[0]?.body.text, text)
    assert.match(String(calls[0]?.body.requestId), /^req_inj_/)
  } finally {
    store.dispose()
    globalThis.fetch = originalFetch
  }
})

test('sendInjection failure surfaces notice and keeps the transcript unchanged', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = (async () => ({
    ok: false,
    status: 409,
    json: async () => ({ ok: false, code: 'binding_required', message: 'commander is not bound' }),
  }) as unknown as Response) as typeof fetch

  const store = createCommanderStore({ baseUrl: 'http://commander.test' })
  try {
    const result = await store.sendInjection('dispatch-confirm', '[dispatch-confirm] 取消\ndecisionId=dec_1')
    assert.equal(result.ok, false)
    assert.equal(result.failure.code, 'binding_required')
    assert.deepEqual(store.getSnapshot().messages, [])
    assert.equal(store.getSnapshot().notice?.kind, 'error')
  } finally {
    store.dispose()
    globalThis.fetch = originalFetch
  }
})
