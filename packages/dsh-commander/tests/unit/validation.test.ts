import test from 'node:test'
import assert from 'node:assert/strict'
import { validateBindingBody, validateConfigPatch, validateMessageBody, validateWorkspacesBody } from '../../src/host/api/validation.ts'
import { parseDispatchConfirmEnvelope } from '../../src/host/api/routes/handlers.ts'
import { createIdempotencyCache } from '../../src/host/api/server.ts'
import { ApiError } from '../../src/host/api/errors.ts'

const code = (fn: () => unknown): string => {
  try {
    fn()
    return 'no-error'
  } catch (error) {
    return error instanceof ApiError ? error.code : 'not-api-error'
  }
}

test('validateMessageBody enforces text/requestId constraints', () => {
  assert.equal(validateMessageBody({ text: ' hi ', requestId: 'req_12345678' }).text, 'hi')
  assert.equal(code(() => validateMessageBody({ text: '', requestId: 'req_12345678' })), 'invalid_request')
  assert.equal(code(() => validateMessageBody({ text: 'x', requestId: 'short' })), 'invalid_request')
  assert.equal(code(() => validateMessageBody({ text: 'x', requestId: 'req_12345678', extra: 1 })), 'invalid_request')
})

test('validateMessageBody accepts only the allow-listed injection marker', () => {
  const parsed = validateMessageBody({ text: '[dispatch-confirm] 取消', requestId: 'req_12345678', injection: 'dispatch-confirm' })
  assert.equal(parsed.injection, 'dispatch-confirm')
  assert.equal(code(() => validateMessageBody({ text: 'x', requestId: 'req_12345678', injection: 'board-edit' })), 'invalid_request')
  assert.equal(code(() => validateMessageBody({ text: 'x', requestId: 'req_12345678', injection: 1 })), 'invalid_request')
})

test('parseDispatchConfirmEnvelope normalizes the three card actions', () => {
  assert.deepEqual(
    parseDispatchConfirmEnvelope('[dispatch-confirm] 采用建议\ndecisionId=dec_1 taskId=task_1\ntarget=workspaceId:ws_1;mode:new'),
    { action: 'adopt', decisionId: 'dec_1', taskId: 'task_1', target: 'workspaceId:ws_1;mode:new' },
  )
  assert.equal(parseDispatchConfirmEnvelope('[dispatch-confirm] 自定义\ndecisionId=dec_1')?.action, 'custom')
  assert.equal(parseDispatchConfirmEnvelope('[dispatch-confirm] 取消\ndecisionId=dec_1')?.action, 'cancel')
  assert.equal(parseDispatchConfirmEnvelope('[dispatch-confirm]   '), null)
  assert.equal(parseDispatchConfirmEnvelope('[session-reply] x'), null)
})

test('validateConfigPatch rejects binding fields and out-of-range numbers', () => {
  assert.equal(code(() => validateConfigPatch({ commander: { sessionId: 's' } })), 'invalid_request')
  assert.equal(code(() => validateConfigPatch({ jev: { threshold: 0.2 } })), 'invalid_request')
  assert.equal(code(() => validateConfigPatch({ jev: { timeoutMs: 100 } })), 'invalid_request')
  assert.equal(code(() => validateConfigPatch({ jev: { endpoint: 'ftp://x' } })), 'invalid_request')
  const patch = validateConfigPatch({ jev: { apiKeyEnv: 'MY_KEY' }, ui: { theme: 'dark' } })
  assert.equal(patch.jev?.apiKeyEnv, 'MY_KEY')
  assert.equal(patch.ui?.theme, 'dark')
})

test('validateConfigPatch accepts floating-entry settings', () => {
  const patch = validateConfigPatch({ ui: { entryEnabled: false, entryPos: { x: 0.25, y: 0.75 }, nativeShell: false } })
  assert.deepEqual(patch.ui, { entryEnabled: false, entryPos: { x: 0.25, y: 0.75 }, nativeShell: false })
  assert.deepEqual(validateConfigPatch({ ui: { entryPos: null } }).ui, { entryPos: null })
  assert.equal(code(() => validateConfigPatch({ ui: { entryEnabled: 'yes' } })), 'invalid_request')
  assert.equal(code(() => validateConfigPatch({ ui: { nativeShell: 'yes' } })), 'invalid_request')
  assert.equal(code(() => validateConfigPatch({ ui: { entryPos: { x: 1.5, y: 0 } } })), 'invalid_request')
  assert.equal(code(() => validateConfigPatch({ ui: { entryPos: { x: 0.1, y: 0.2, z: 1 } } })), 'invalid_request')
})

test('validateConfigPatch accepts dependency default gate (done|report)', () => {
  assert.deepEqual(validateConfigPatch({ board: { dependencyDefaultMode: 'report' } }).board, { dependencyDefaultMode: 'report' })
  assert.deepEqual(validateConfigPatch({ board: { dependencyDefaultMode: 'done' } }).board, { dependencyDefaultMode: 'done' })
  assert.equal(code(() => validateConfigPatch({ board: { dependencyDefaultMode: 'none' } })), 'invalid_request')
  assert.equal(code(() => validateConfigPatch({ board: { dependencyDefaultMode: 'report', extra: 1 } })), 'invalid_request')
  assert.deepEqual(validateConfigPatch({ board: {} }).board, {})
})

test('validateConfigPatch accepts dispatch confirmation timeout in minutes (1..1440)', () => {
  assert.equal(validateConfigPatch({ jev: { confirmTimeoutMinutes: 1 } }).jev?.confirmTimeoutMinutes, 1)
  assert.equal(validateConfigPatch({ jev: { confirmTimeoutMinutes: 1440 } }).jev?.confirmTimeoutMinutes, 1440)
  assert.equal(code(() => validateConfigPatch({ jev: { confirmTimeoutMinutes: 0 } })), 'invalid_request')
  assert.equal(code(() => validateConfigPatch({ jev: { confirmTimeoutMinutes: 1441 } })), 'invalid_request')
  assert.equal(code(() => validateConfigPatch({ jev: { confirmTimeoutMinutes: 1.5 } })), 'invalid_request')
  assert.equal(code(() => validateConfigPatch({ jev: { confirmTimeoutMinutes: '30' } })), 'invalid_request')
})

test('validateWorkspacesBody rejects duplicates/unknown policy', () => {
  assert.equal(code(() => validateWorkspacesBody({ workspaces: [{ id: 'a', allowed: true }, { id: 'a', allowed: false }] })), 'invalid_request')
  assert.equal(code(() => validateWorkspacesBody({ workspaces: [{ id: 'a', allowed: true, policy: 'auto2' }] })), 'invalid_request')
})

test('validateWorkspacesBody accepts the three permission presets and treats empty as unset', () => {
  for (const preset of ['read-only', 'workspace-write', 'danger-full-access']) {
    assert.equal(validateWorkspacesBody({ workspaces: [{ id: 'a', allowed: true, permissionPreset: preset }] }).workspaces[0]?.permissionPreset, preset)
  }
  assert.equal(validateWorkspacesBody({ workspaces: [{ id: 'a', allowed: true }] }).workspaces[0]?.permissionPreset, '')
  assert.equal(validateWorkspacesBody({ workspaces: [{ id: 'a', allowed: true, permissionPreset: '' }] }).workspaces[0]?.permissionPreset, '')
  for (const bogus of ['custom', 'auto', 'readonly', 1, null]) {
    assert.equal(code(() => validateWorkspacesBody({ workspaces: [{ id: 'a', allowed: true, permissionPreset: bogus }] })), 'invalid_request')
  }
})

test('validateBindingBody enforces oneOf arms', () => {
  assert.equal(validateBindingBody({ mode: 'new', workspaceId: 'w' }).mode, 'new')
  assert.equal(validateBindingBody({ mode: 'select', sessionId: 's' }).mode, 'select')
  assert.equal(code(() => validateBindingBody({ mode: 'new' })), 'invalid_request')
  assert.equal(code(() => validateBindingBody({ mode: 'new', workspaceId: 'w', cwd: '/tmp' })), 'invalid_request')
  assert.equal(code(() => validateBindingBody({ mode: 'select' })), 'invalid_request')
})

test('idempotency cache returns first entry within ttl and evicts', () => {
  let now = 0
  const cache = createIdempotencyCache({ ttlMs: 1000, maxEntries: 2, now: () => now })
  cache.set('a', 200, { ok: true })
  assert.equal(cache.get('a')?.status, 200)
  now = 1001
  assert.equal(cache.get('a'), undefined)
  cache.set('b', 200, {})
  cache.set('c', 200, {})
  cache.set('d', 200, {})
  assert.equal(cache.size(), 2)
})

test('validateConfigPatch accepts sessionCache bounds and rejects out-of-range values', () => {
  const patch = validateConfigPatch({ sessionCache: { ttlMs: 60_000, maxUses: 40, prewarmTopN: 60, prewarmScope: 'all', prewarmConcurrency: 3, prewarmEnabled: true } })
  assert.equal(patch.sessionCache?.ttlMs, 60_000)
  assert.equal(patch.sessionCache?.maxUses, 40)
  assert.equal(patch.sessionCache?.prewarmTopN, 60)
  assert.equal(patch.sessionCache?.prewarmScope, 'all')
  const fiveMinutes = validateConfigPatch({ sessionCache: { prewarmBudgetMs: 300_000 } })
  assert.equal(fiveMinutes.sessionCache?.prewarmBudgetMs, 300_000)
  assert.equal(code(() => validateConfigPatch({ sessionCache: { prewarmBudgetMs: 900_001 } })), 'invalid_request')
  assert.equal(code(() => validateConfigPatch({ sessionCache: { ttlMs: 1 } })), 'invalid_request')
  assert.equal(code(() => validateConfigPatch({ sessionCache: { ttlMs: 2 * 60 * 60_000 + 1 } })), 'invalid_request')
  assert.equal(code(() => validateConfigPatch({ sessionCache: { prewarmScope: 'bogus' } })), 'invalid_request')
  assert.equal(code(() => validateConfigPatch({ sessionCache: { prewarmConcurrency: 10 } })), 'invalid_request')
})
