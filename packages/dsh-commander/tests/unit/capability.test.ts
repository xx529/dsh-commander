import test from 'node:test'
import assert from 'node:assert/strict'
import { capabilitySummary, normalizeCapabilityNeeds, runAutoCapability } from '../../src/host/dispatch/capability.ts'
import { createValueSchema, isCapabilityPlan, type CapabilityPlan } from '../../src/host/schema.ts'
import { createFakeCtx } from '../fakes/fakes.ts'

const ctx = createFakeCtx()
const base = { ctx, sessionId: 'session-1', draft: 'draft', policy: 'auto' as const, now: () => 1000, sleep: async () => {} }

const panelOf = (input: {
  rank?: (args: unknown) => unknown
  apply?: (args: unknown) => unknown
  getConfig?: () => unknown
}) => ({ jev: { getConfig: input.getConfig ?? (() => ({ threshold: 0.5 })), rank: input.rank ?? (() => ({ ok: true, items: [] })), apply: input.apply ?? (() => ({ ok: true })) } })

test('applies high-score items and records submitted names + disabled count', async () => {
  let applyArgs: unknown
  const result = await runAutoCapability({
    ...base,
    panelOverride: panelOf({
      rank: () => ({ ok: true, items: [{ id: 'cap_1', name: 'browser', score: 0.9 }, { id: 'cap_2', name: 'shell', score: 0.2 }, { id: 'cap_3', name: 'locked', score: 1, applicable: false }] }),
      apply: (args) => { applyArgs = args; return { ok: true, elapsedMs: 5, pending: false, disabled: 2 } },
    }),
  })
  assert.equal(result.plan.status, 'applied')
  assert.deepEqual(result.plan.enabled, ['browser'])
  assert.deepEqual(result.submitted, ['browser'])
  assert.equal(result.plan.durationMs, 5)
  assert.equal(result.plan.disabledCount, 2)
  assert.equal(result.plan.unclosableCount, 1)
  assert.deepEqual(applyArgs, { sessionId: 'session-1', plan: [{ id: 'cap_1', name: 'browser', enabled: true }] })
})

test('0 items above threshold applies an empty plan instead of falling back to all-on', async () => {
  let applyCalls = 0
  let applyArgs: unknown
  const result = await runAutoCapability({
    ...base,
    panelOverride: panelOf({
      rank: () => ({ ok: true, items: [{ id: 'cap_1', name: 'a', score: 0.2 }, { id: 'cap_2', name: 'b', score: 0 }] }),
      apply: (args) => { applyCalls += 1; applyArgs = args; return { ok: true, elapsedMs: 9, disabled: 7 } },
    }),
  })
  assert.equal(applyCalls, 1)
  assert.deepEqual(applyArgs, { sessionId: 'session-1', plan: [] })
  assert.equal(result.plan.status, 'applied')
  assert.equal(result.plan.reason, 'no_capability_selected')
  assert.deepEqual(result.plan.enabled, [])
  assert.deepEqual(result.submitted, [])
  assert.equal(result.plan.disabledCount, 7)
})

test('rank timeout retries 3 total attempts with backoff, then degrades to workspace defaults', async () => {
  let rankCalls = 0
  let applyCalls = 0
  const sleeps: number[] = []
  const warnings: string[] = []
  const result = await runAutoCapability({
    ...base,
    sleep: async (ms) => { sleeps.push(ms) },
    logger: { warn: (message) => { warnings.push(String(message)) } },
    panelOverride: panelOf({
      rank: () => { rankCalls += 1; return { ok: false, code: 'timeout', errors: ['request timed out'] } },
      apply: () => { applyCalls += 1; return { ok: true } },
    }),
  })
  assert.equal(rankCalls, 3)
  assert.equal(applyCalls, 0)
  assert.deepEqual(sleeps, [500, 1500])
  assert.equal(result.plan.status, 'fallback')
  assert.equal(result.plan.degraded, true)
  assert.equal(result.plan.failedStage, 'rank')
  assert.equal(result.plan.attempts, 3)
  assert.equal(result.plan.reason, 'rank_failed')
  assert.equal(result.plan.errorCode, 'timeout')
  assert.match(result.plan.errorSummary ?? '', /timed out/)
  assert.ok(warnings.some((message) => message.includes('attempt 1/3') && message.includes('code=timeout')))
  assert.ok(warnings.some((message) => message.includes('capability degraded') && message.includes('attempts=3')))
})

test('rank 5xx/network also retries 3 times and degrades', async () => {
  let rankCalls = 0
  const result = await runAutoCapability({
    ...base,
    panelOverride: panelOf({ rank: () => { rankCalls += 1; return { ok: false, code: 'network', errors: ['HTTP 502'] } } }),
  })
  assert.equal(rankCalls, 3)
  assert.equal(result.plan.degraded, true)
  assert.equal(result.plan.failedStage, 'rank')
  assert.equal(result.plan.attempts, 3)
  assert.equal(result.plan.errorCode, 'network')
})

test('429/529 are not retried again by commander (panel already retried)', async () => {
  let rankCalls = 0
  const result = await runAutoCapability({
    ...base,
    panelOverride: panelOf({ rank: () => { rankCalls += 1; return { ok: false, code: 'rate-limit', errors: ['HTTP 429'] } } }),
  })
  assert.equal(rankCalls, 1)
  assert.equal(result.plan.degraded, true)
  assert.equal(result.plan.attempts, 1)
  assert.equal(result.plan.errorCode, 'rate-limit')
})

test('apply failure retries 3 times and degrades with failedStage=apply', async () => {
  let applyCalls = 0
  const sleeps: number[] = []
  const result = await runAutoCapability({
    ...base,
    sleep: async (ms) => { sleeps.push(ms) },
    panelOverride: panelOf({
      rank: () => ({ ok: true, items: [{ id: 'cap_1', name: 'a', score: 1 }] }),
      apply: () => { applyCalls += 1; return { ok: false, code: 'write-failed', errors: ['boom'] } },
    }),
  })
  assert.equal(applyCalls, 3)
  assert.deepEqual(sleeps, [500, 1500])
  assert.equal(result.plan.status, 'fallback')
  assert.equal(result.plan.degraded, true)
  assert.equal(result.plan.failedStage, 'apply')
  assert.equal(result.plan.attempts, 3)
  assert.equal(result.plan.reason, 'apply_failed')
  assert.equal(result.plan.errorCode, 'write-failed')
})

test('panel missing/shape mismatch degrades with a visible reason', async () => {
  const missing = await runAutoCapability({ ...base, panelOverride: undefined, ctx: createFakeCtx() })
  assert.equal(missing.plan.reason, 'panel_unavailable')
  assert.equal(missing.plan.degraded, true)
  assert.equal(missing.plan.failedStage, 'rank')
  assert.equal(missing.plan.attempts, 0)
  const mismatch = await runAutoCapability({ ...base, panelOverride: { jev: {} } })
  assert.equal(mismatch.plan.reason, 'panel_shape_mismatch')
  assert.equal(mismatch.plan.degraded, true)
})

test('pending replay and threshold default remain applied (not degraded)', async () => {
  const pending = await runAutoCapability({
    ...base,
    panelOverride: panelOf({
      rank: () => ({ ok: true, items: [{ id: 'cap_1', name: 'a', score: 1 }] }),
      apply: () => ({ ok: true, pending: true }),
    }),
  })
  assert.equal(pending.plan.status, 'applied')
  assert.equal(pending.plan.reason, 'pending_replay_on_agent_created')
  const defaulted = await runAutoCapability({
    ...base,
    panelOverride: {
      jev: {
        rank: () => ({ ok: true, items: [{ id: 'cap_1', name: 'a', score: 0.6 }] }),
        apply: () => ({ ok: true }),
      },
    },
  })
  assert.equal(defaulted.plan.reason, 'threshold_defaulted')
})

test('capabilitySummary exposes degraded/reason/attempts/disabledCount', () => {
  assert.deepEqual(capabilitySummary({ capabilities: undefined }), { status: 'none', enabledCount: 0, disabledCount: 0, enabled: [] })
  // 卡片能力数量口径：enabledCount 来自 capabilities.enabled.length；disabled 空数组也用 disabledCount 总数。
  const applied = capabilitySummary({
    capabilities: {
      policy: 'auto',
      executor: 'capability-panel',
      status: 'applied',
      enabled: Array.from({ length: 13 }, (_, index) => `cap_${String(index)}`),
      disabled: [],
      disabledCount: 177,
      at: 1,
    },
  })
  assert.equal(applied.enabledCount, 13)
  assert.equal(applied.disabledCount, 177)
  assert.equal(capabilitySummary({ capabilities: { policy: 'inherit', executor: 'capability-panel', status: 'inherited', enabled: [], disabled: [], at: 1 } }).status, 'inherit')
  assert.equal(capabilitySummary({ capabilities: { policy: 'auto', executor: 'capability-panel', status: 'applied', enabled: ['a', 'b'], disabled: [], disabledCount: 5, durationMs: 3, at: 1 } }).disabledCount, 5)
  const degraded = capabilitySummary({
    capabilities: {
      policy: 'auto',
      executor: 'capability-panel',
      status: 'fallback',
      enabled: [],
      disabled: [],
      reason: 'rank_failed',
      degraded: true,
      failedStage: 'rank',
      attempts: 3,
      errorCode: 'timeout',
      errorSummary: 'request timed out',
      at: 1,
    },
  })
  assert.equal(degraded.status, 'fallback')
  assert.equal(degraded.degraded, true)
  assert.equal(degraded.reason, 'rank_failed')
  assert.equal(degraded.failedStage, 'rank')
  assert.equal(degraded.attempts, 3)
  assert.equal(degraded.errorCode, 'timeout')
  assert.equal(capabilitySummary({ capabilities: { policy: 'auto', executor: 'capability-panel', status: 'applied', enabled: ['a'], disabled: [], reason: 'pending_replay_on_agent_created', at: 1 } }).status, 'pending')
})

test('normalizeCapabilityNeeds trims, limits and distinguishes absent from []', () => {
  assert.equal(normalizeCapabilityNeeds(undefined), undefined)
  assert.equal(normalizeCapabilityNeeds('x'), undefined)
  assert.deepEqual(normalizeCapabilityNeeds([]), [])
  assert.deepEqual(normalizeCapabilityNeeds(['  a  ', '', 'b']), ['a', 'b'])
  const many = Array.from({ length: 20 }, (_, index) => `n${String(index)}`)
  assert.equal(normalizeCapabilityNeeds(many)?.length, 10)
  assert.equal(normalizeCapabilityNeeds(['x'.repeat(200)])?.[0]?.length, 120)
})

test('enabledItems: selected rank items snapshot kind/source/origin/channel/hostInjected/toolCount', async () => {
  const result = await runAutoCapability({
    ...base,
    panelOverride: panelOf({
      rank: () => ({
        ok: true,
        items: [
          {
            id: 'cap_skill', name: 'autonomous-investigation', kind: 'skill', source: 'global',
            origin: 'bundled', channel: 'host-preset', hostInjected: true, toolCount: 0, score: 0.9,
          },
          { id: 'cap_mcp', name: 'context7', kind: 'mcp', source: 'project', score: 0.8 },
          { id: 'cap_tool', name: 'dsh-commander', kind: 'tool', source: 'external', origin: 'plugin', channel: 'dsh-commander', toolCount: 10, score: 0.7 },
          { id: 'cap_low', name: 'not-selected', kind: 'mcp', source: 'global', score: 0.1 },
        ],
      }),
      apply: () => ({ ok: true, elapsedMs: 3 }),
    }),
  })
  assert.equal(result.plan.status, 'applied')
  assert.deepEqual(result.plan.enabled, ['autonomous-investigation', 'context7', 'dsh-commander'])
  assert.deepEqual(result.plan.enabledItems, [
    {
      id: 'cap_skill', name: 'autonomous-investigation', kind: 'skill', source: 'global',
      origin: 'bundled', channel: 'host-preset', hostInjected: true, toolCount: 0,
    },
    { id: 'cap_mcp', name: 'context7', kind: 'mcp', source: 'project' },
    { id: 'cap_tool', name: 'dsh-commander', kind: 'tool', source: 'external', origin: 'plugin', channel: 'dsh-commander', toolCount: 10 },
  ])
})

test('enabledItems: invalid kind drops the snapshot item (never guessed by name); invalid optional fields are omitted', async () => {
  const result = await runAutoCapability({
    ...base,
    panelOverride: panelOf({
      rank: () => ({
        ok: true,
        items: [
          { id: 'cap_bad_kind', name: 'some-skill', kind: 'plugin', source: 'global', score: 1 },
          { id: 'cap_missing_kind', name: 'another-skill', source: 'global', score: 1 },
          { id: 'cap_bad_source', name: 'mcp-a', kind: 'mcp', source: 'workspace', origin: 42, channel: '', hostInjected: 'yes', toolCount: -1, score: 1 },
          { id: 'cap_nan', name: 'mcp-b', kind: 'mcp', toolCount: Number.NaN, score: 1 },
          { id: 'cap_ok', name: 'skill-a', kind: 'skill', source: 'external', score: 1 },
        ],
      }),
      apply: () => ({ ok: true }),
    }),
  })
  assert.equal(result.plan.status, 'applied')
  // enabled 名称保留全部选中项（含 kind 非法的项），不按名字猜 kind。
  assert.deepEqual(result.plan.enabled, ['some-skill', 'another-skill', 'mcp-a', 'mcp-b', 'skill-a'])
  assert.deepEqual(result.plan.enabledItems, [
    { id: 'cap_bad_source', name: 'mcp-a', kind: 'mcp' },
    { id: 'cap_nan', name: 'mcp-b', kind: 'mcp' },
    { id: 'cap_ok', name: 'skill-a', kind: 'skill', source: 'external' },
  ])
})

test('enabledItems: applied with empty selection writes an empty array; fallback/failed plans omit the field', async () => {
  const empty = await runAutoCapability({
    ...base,
    panelOverride: panelOf({
      rank: () => ({ ok: true, items: [{ id: 'cap_1', name: 'a', kind: 'mcp', score: 0.2 }] }),
      apply: () => ({ ok: true }),
    }),
  })
  assert.equal(empty.plan.status, 'applied')
  assert.deepEqual(empty.plan.enabledItems, [])

  const rankFailed = await runAutoCapability({
    ...base,
    panelOverride: panelOf({ rank: () => ({ ok: false, code: 'bad-request', errors: ['bad'] }) }),
  })
  assert.equal(rankFailed.plan.status, 'fallback')
  assert.equal('enabledItems' in rankFailed.plan, false)

  const applyFailed = await runAutoCapability({
    ...base,
    panelOverride: panelOf({
      rank: () => ({ ok: true, items: [{ id: 'cap_1', name: 'a', kind: 'mcp', score: 1 }] }),
      apply: () => ({ ok: false, code: 'bad-request', errors: ['bad'] }),
    }),
  })
  assert.equal(applyFailed.plan.status, 'fallback')
  assert.equal('enabledItems' in applyFailed.plan, false)
})

test('capabilitySummary: enabled is always a copy; enabledItems only when the plan has the snapshot', () => {
  const oldPlan: CapabilityPlan = {
    policy: 'auto', executor: 'capability-panel', status: 'applied', enabled: ['a', 'b'], disabled: [], at: 1,
  }
  const legacy = capabilitySummary({ capabilities: oldPlan })
  assert.deepEqual(legacy.enabled, ['a', 'b'])
  assert.equal('enabledItems' in legacy, false)
  // 拷贝：改摘要不影响任务记录。
  legacy.enabled.push('mutated')
  assert.deepEqual(oldPlan.enabled, ['a', 'b'])

  const items = [
    { id: 'cap_1', name: 'a', kind: 'mcp' as const, source: 'global' as const },
    { id: 'cap_2', name: 'b', kind: 'skill' as const, source: 'external' as const, hostInjected: true },
  ]
  const newPlan: CapabilityPlan = { ...oldPlan, enabledItems: items }
  const summary = capabilitySummary({ capabilities: newPlan })
  assert.deepEqual(summary.enabled, ['a', 'b'])
  assert.deepEqual(summary.enabledItems, items)
  assert.notEqual(summary.enabledItems, items, 'enabledItems 也是拷贝')
  assert.notEqual(summary.enabledItems?.[0], items[0])

  const none = capabilitySummary({ capabilities: undefined })
  assert.deepEqual(none.enabled, [])
  assert.equal('enabledItems' in none, false)
})

test('isCapabilityPlan accepts legacy records and new enabledItems snapshots, rejects invalid items', () => {
  const legacy: CapabilityPlan = {
    policy: 'auto', executor: 'capability-panel', status: 'applied', enabled: ['a'], disabled: [], at: 1,
  }
  assert.equal(isCapabilityPlan(legacy), true)
  const withItems: CapabilityPlan = {
    ...legacy,
    enabledItems: [
      { id: 'cap_1', name: 'a', kind: 'tool', source: 'external', origin: 'plugin', channel: 'ch', hostInjected: false, toolCount: 3 },
      { id: 'cap_2', name: 'b', kind: 'skill' },
    ],
  }
  assert.equal(isCapabilityPlan(withItems), true)
  // store 的 valueSchema.parse 原样保留 enabledItems（读写不丢字段）。
  const parsed = createValueSchema(isCapabilityPlan, 'tasks').parse(withItems) as CapabilityPlan
  assert.deepEqual(parsed.enabledItems, withItems.enabledItems)

  const bad = (enabledItems: unknown) => isCapabilityPlan({ ...legacy, enabledItems })
  assert.equal(bad('x'), false)
  assert.equal(bad([{ id: 'cap_1', name: 'a', kind: 'plugin' }]), false)
  assert.equal(bad([{ id: 'cap_1', name: 'a', kind: 'mcp', source: 'workspace' }]), false)
  assert.equal(bad([{ id: 'cap_1', name: 'a', kind: 'mcp', toolCount: -1 }]), false)
  assert.equal(bad([{ id: 'cap_1', name: 'a', kind: 'mcp', toolCount: Number.NaN }]), false)
  assert.equal(bad([{ id: 'cap_1', name: 'a', kind: 'mcp', hostInjected: 'yes' }]), false)
  assert.equal(bad([{ id: '', name: 'a', kind: 'mcp' }]), false)
  assert.equal(bad([{ id: 'cap_1', kind: 'mcp' }]), false)
  assert.equal(bad([{ id: 'cap_1', name: 'a', kind: 'mcp', source: 'external', origin: 'plugin', hostInjected: true, toolCount: 0 }]), true)
})
