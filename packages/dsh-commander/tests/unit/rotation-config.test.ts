// R1：轮换到点判定（自然日 00:00 对齐）与窗口起点。
import test from 'node:test'
import assert from 'node:assert/strict'
import { addLocalDays, briefWindowStart, clampPeriodDays, resolveRotation, rotationDue, rotationDueAt, startOfLocalDay } from '../../src/host/rotation/config.ts'
import { defaultConfigRecord, type ConfigRecord } from '../../src/host/schema.ts'

const local = (month: number, day: number, hour = 0, minute = 0): number => new Date(2026, month - 1, day, hour, minute).getTime()

function resolved(overrides: Partial<ReturnType<typeof resolveRotation>> = {}) {
  return {
    enabled: true,
    periodDays: 1,
    includeUserTail: true,
    generation: 1,
    generationStartedAt: local(11, 23, 10, 45),
    configured: true,
    ...overrides,
  }
}

test('rotationDueAt: 本任开始日 + N 天的本地 00:00（不是 24h 后的同一时刻）', () => {
  const started = local(11, 23, 10, 45)
  assert.equal(rotationDueAt({ generationStartedAt: started, periodDays: 1 }), local(11, 24))
  assert.equal(rotationDueAt({ generationStartedAt: started, periodDays: 3 }), local(11, 26))
  assert.equal(rotationDueAt({ generationStartedAt: started, periodDays: 7 }), local(11, 30))
  // 恰好在 00:00 开始：N 天后 00:00
  assert.equal(rotationDueAt({ generationStartedAt: local(11, 23), periodDays: 1 }), local(11, 24))
  // 23:59 开始：次日 00:00（1 分钟后）到点，而不是 24h 后
  assert.equal(rotationDueAt({ generationStartedAt: local(11, 23, 23, 59), periodDays: 1 }), local(11, 24))
})

test('rotationDue: 过 00:00 前 false、过 00:00 后 true', () => {
  const late = local(11, 23, 23, 59)
  assert.equal(rotationDue(resolved({ generationStartedAt: late }), local(11, 23, 23, 59, 30)), false)
  assert.equal(rotationDue(resolved({ generationStartedAt: late }), local(11, 24, 0, 0, 1)), true)
  // 关闭态恒 false
  assert.equal(rotationDue(resolved({ generationStartedAt: late, enabled: false }), local(11, 24, 10)), false)
})

test('startOfLocalDay / addLocalDays：按日历日推进（不是固定毫秒）', () => {
  assert.equal(startOfLocalDay(local(11, 23, 10, 45)), local(11, 23))
  assert.equal(addLocalDays(local(11, 30), 1), local(12, 1))
  assert.equal(addLocalDays(local(12, 31), 1), new Date(2027, 0, 1).getTime())
})

test('briefWindowStart: 至少覆盖一个周期，本任更久则从本任起点', () => {
  const now = local(11, 23, 10, 45)
  assert.equal(briefWindowStart({ generationStartedAt: now - 30_000, periodDays: 1 }, now), now - 86_400_000)
  assert.equal(briefWindowStart({ generationStartedAt: now - 3 * 86_400_000, periodDays: 1 }, now), now - 3 * 86_400_000)
})

test('clampPeriodDays / resolveRotation: 1..7 夹紧，旧配置读取归一化', () => {
  assert.equal(clampPeriodDays(undefined), 1)
  assert.equal(clampPeriodDays(0), 1)
  assert.equal(clampPeriodDays(8), 7)
  assert.equal(clampPeriodDays(3.9), 3)
  const base: ConfigRecord = { ...defaultConfigRecord(2_000), updatedAt: 2_000 }
  const { rotation: _rotation, ...commander } = base.commander
  const parsed = resolveRotation({ ...base, commander })
  assert.equal(parsed.configured, false)
  assert.equal(parsed.enabled, false)
  assert.equal(parsed.periodDays, 1)
  assert.equal(parsed.generationStartedAt, 2_000)
  // 旧配置没有 toolAudit 字段：默认开启（插件缺失时换代自动跳过）
  assert.equal(parsed.toolAudit, true)
})

test('resolveRotation: toolAudit 显式 false 生效；默认 true', () => {
  const base = defaultConfigRecord(2_000)
  const withFalse: ConfigRecord = {
    ...base,
    commander: {
      ...base.commander,
      rotation: { enabled: true, periodDays: 1, includeUserTail: true, toolAudit: false, generation: 1, generationStartedAt: 2_000 },
    },
  }
  assert.equal(resolveRotation(withFalse).toolAudit, false)
  assert.equal(resolveRotation(base).toolAudit, true)
})

// ---------------------------------------------------------------- R7：上下文用量阈值条件
import { clampContextThresholdPct, contextThresholdReached, patchRotation } from '../../src/host/rotation/config.ts'
import { ROTATION_CONTEXT_THRESHOLD_MAX_PCT, ROTATION_CONTEXT_THRESHOLD_MIN_PCT } from '../../src/host/config.ts'

test('clampContextThresholdPct: 1..99 整数，缺省/非法回退 80', () => {
  assert.equal(clampContextThresholdPct(undefined), 80)
  assert.equal(clampContextThresholdPct('85'), 80)
  assert.equal(clampContextThresholdPct(Number.NaN), 80)
  assert.equal(clampContextThresholdPct(0), 1)
  assert.equal(clampContextThresholdPct(-5), 1)
  assert.equal(clampContextThresholdPct(100), 99)
  assert.equal(clampContextThresholdPct(85.9), 85)
  assert.equal(clampContextThresholdPct(42), 42)
  assert.equal(ROTATION_CONTEXT_THRESHOLD_MIN_PCT, 1)
  assert.equal(ROTATION_CONTEXT_THRESHOLD_MAX_PCT, 99)
})

test('resolveRotation: 上下文阈值条件默认关闭、阈值 80；旧配置读取归一化', () => {
  const base = defaultConfigRecord(2_000)
  const parsed = resolveRotation(base)
  assert.equal(parsed.contextThresholdEnabled, false)
  assert.equal(parsed.contextThresholdPct, 80)
  const old = { ...base, commander: { ...base.commander, rotation: { enabled: true, periodDays: 2, includeUserTail: true, generation: 3, generationStartedAt: 2_000 } } }
  const parsedOld = resolveRotation(old)
  assert.equal(parsedOld.contextThresholdEnabled, false)
  assert.equal(parsedOld.contextThresholdPct, 80)
  const explicit = {
    ...base,
    commander: { ...base.commander, rotation: { ...base.commander.rotation!, contextThresholdEnabled: true, contextThresholdPct: 65 } },
  }
  const parsedExplicit = resolveRotation(explicit)
  assert.equal(parsedExplicit.contextThresholdEnabled, true)
  assert.equal(parsedExplicit.contextThresholdPct, 65)
})

test('contextThresholdReached: 达到/超过阈值才触发；关闭/未启用/不可评估不触发', () => {
  const on = { enabled: true, contextThresholdEnabled: true, contextThresholdPct: 80 }
  assert.equal(contextThresholdReached(on, 80), true, '等于阈值也触发')
  assert.equal(contextThresholdReached(on, 81), true)
  assert.equal(contextThresholdReached(on, 79), false)
  assert.equal(contextThresholdReached(on, 0), false)
  assert.equal(contextThresholdReached(on, undefined), false)
  assert.equal(contextThresholdReached(on, Number.NaN), false)
  assert.equal(contextThresholdReached({ ...on, enabled: false }, 99), false, '总开关关闭不触发')
  assert.equal(contextThresholdReached({ ...on, contextThresholdEnabled: false }, 99), false, '条件开关关闭不触发')
})

test('patchRotation: 保留并夹紧上下文阈值字段（含显式 false）', () => {
  const base = defaultConfigRecord(1_000).commander.rotation
  const patched = patchRotation(base, { contextThresholdEnabled: true, contextThresholdPct: 150 }, 2_000)
  assert.equal(patched.contextThresholdEnabled, true)
  assert.equal(patched.contextThresholdPct, 99)
  const preserved = patchRotation(base, { generation: 5, generationStartedAt: 2_000 }, 2_000)
  assert.equal(preserved.contextThresholdEnabled, false)
  assert.equal(preserved.contextThresholdPct, 80)
  assert.equal(preserved.toolAudit, true)
  const off = patchRotation({ ...base, contextThresholdEnabled: true }, { contextThresholdEnabled: false }, 2_000)
  assert.equal(off.contextThresholdEnabled, false)
  assert.equal(off.contextThresholdPct, 80)
})

// ---------------------------------------------------------------- R7：记录校验
import { isRotationConfig } from '../../src/host/schema.ts'

test('isRotationConfig: 上下文阈值字段可选；类型/整数范围校验', () => {
  const base = { enabled: false, periodDays: 1, includeUserTail: true }
  assert.equal(isRotationConfig(base), true)
  assert.equal(isRotationConfig({ ...base, contextThresholdEnabled: true, contextThresholdPct: 99 }), true)
  assert.equal(isRotationConfig({ ...base, contextThresholdEnabled: false, contextThresholdPct: 1 }), true)
  assert.equal(isRotationConfig({ ...base, contextThresholdEnabled: 'yes' }), false)
  assert.equal(isRotationConfig({ ...base, contextThresholdPct: 0 }), false)
  assert.equal(isRotationConfig({ ...base, contextThresholdPct: 100 }), false)
  assert.equal(isRotationConfig({ ...base, contextThresholdPct: 1.5 }), false)
  assert.equal(isRotationConfig({ ...base, contextThresholdPct: '80' }), false)
})
