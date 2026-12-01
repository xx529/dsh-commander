// 派发确认超时可配置（分钟）：默认 30、自定义生效、非法值处理；只改提醒阈值，不自动派发。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DECISION_TTL_MS,
  DISPATCH_CONFIRM_TIMEOUT_MINUTES_DEFAULT,
  DISPATCH_CONFIRM_TIMEOUT_MINUTES_MAX,
  DISPATCH_CONFIRM_TIMEOUT_MINUTES_MIN,
  dispatchConfirmTimeoutMs,
  resolveDispatchConfirmTimeoutMinutes,
} from '../../src/host/config.ts'
import { createDecisionStore } from '../../src/host/dispatch/decisions.ts'
import { buildDispatchTimeoutText } from '../../src/host/dispatch/timeout.ts'
import type { PendingDispatchView } from '../../src/host/dispatch/service.ts'

test('dispatch confirm timeout defaults to 30 minutes', () => {
  assert.equal(DISPATCH_CONFIRM_TIMEOUT_MINUTES_DEFAULT, 30)
  assert.equal(resolveDispatchConfirmTimeoutMinutes(undefined), 30)
  assert.equal(resolveDispatchConfirmTimeoutMinutes({}), 30)
  assert.equal(dispatchConfirmTimeoutMs({}), 30 * 60_000)
  assert.equal(DECISION_TTL_MS, 30 * 60_000)
})

test('dispatch confirm timeout accepts 1..1440 minutes', () => {
  assert.equal(resolveDispatchConfirmTimeoutMinutes({ confirmTimeoutMinutes: 1 }), 1)
  assert.equal(dispatchConfirmTimeoutMs({ confirmTimeoutMinutes: 1 }), 60_000)
  assert.equal(resolveDispatchConfirmTimeoutMinutes({ confirmTimeoutMinutes: 45 }), 45)
  assert.equal(resolveDispatchConfirmTimeoutMinutes({ confirmTimeoutMinutes: DISPATCH_CONFIRM_TIMEOUT_MINUTES_MAX }), 1440)
})

test('corrupt stored values fall back to default or clamp (API rejects them on write)', () => {
  assert.equal(resolveDispatchConfirmTimeoutMinutes({ confirmTimeoutMinutes: Number.NaN }), 30)
  assert.equal(resolveDispatchConfirmTimeoutMinutes({ confirmTimeoutMinutes: 0 }), DISPATCH_CONFIRM_TIMEOUT_MINUTES_MIN)
  assert.equal(resolveDispatchConfirmTimeoutMinutes({ confirmTimeoutMinutes: -5 }), DISPATCH_CONFIRM_TIMEOUT_MINUTES_MIN)
  assert.equal(resolveDispatchConfirmTimeoutMinutes({ confirmTimeoutMinutes: 10_000 }), DISPATCH_CONFIRM_TIMEOUT_MINUTES_MAX)
  assert.equal(resolveDispatchConfirmTimeoutMinutes({ confirmTimeoutMinutes: 1.6 }), 2)
})

test('decision store re-reads the configured timeout for every new confirmation card', () => {
  let now = 1_000
  let minutes: number | undefined
  const store = createDecisionStore({ ttlMs: () => (minutes ?? 30) * 60_000, now: () => now })
  const candidate = { workspaceId: 'ws', workspaceName: 'WS', workspacePath: '/tmp/ws', mode: 'new' as const, pWorkspace: 0.5, pSession: 0.5, score: 0.25 }
  const create = (decisionId: string) => store.create({
    decisionId, taskId: 'task_1', taskTitle: 't', candidates: [candidate], recommendation: candidate,
    scores: { pWorkspace: 0.5, pSession: 0.5, pMax: 0.5, concentration: 0.5 },
    reason: 'user_confirm_required',
    jev: { provider: 'typesafe', endpoint: 'e', model: 'm', requestId: 'r', latencyMs: 1, ok: true, mode: 'two_stage', tokenEstimate: 10 },
    prefilter: { workspaceIds: ['ws'], sessionIds: [], scores: {}, truncated: false },
    createdAtRequestId: 'r',
  })

  const first = create('dec_default')
  assert.equal(first.expiresAt - first.createdAt, 30 * 60_000)

  minutes = 1
  now = 2_000
  const second = create('dec_one_minute')
  assert.equal(second.expiresAt - second.createdAt, 60_000, 'new card must use the new config value')
  assert.equal(store.current()?.decisionId, 'dec_one_minute')
})

test('timeout reminder text shows the configured expiresAt', () => {
  const pending: PendingDispatchView = {
    decisionId: 'dec-1',
    taskId: 'task-1',
    taskTitle: '接入审批气泡',
    candidates: [],
    recommendation: { workspaceId: 'ws-1', mode: 'new' },
    scores: { pWorkspace: 0.8, pSession: 0.7, pMax: 0.8, concentration: 0.6 },
    reason: 'user_confirm_required',
    kind: 'initial',
    round: 1,
    createdAt: 1_000,
    expiresAt: 1_000 + dispatchConfirmTimeoutMs({ confirmTimeoutMinutes: 1 }),
  }
  const text = buildDispatchTimeoutText(pending, pending.expiresAt + 1)
  assert.match(text, /expiresAt=1970-01-01T00:01:01\.000Z/)
  assert.match(text, /未自动派发/)
})
