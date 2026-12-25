// 待验收卡底部「最后一轮起止 + 时长」的本地时区短格式。
import test from 'node:test'
import assert from 'node:assert/strict'
import { formatRoundDuration, formatRoundWindow } from '../../src/client/board.ts'

const at = (month: number, day: number, hour: number, minute: number): number =>
  new Date(2026, month - 1, day, hour, minute, 0, 0).getTime()

test('formatRoundWindow：同一天只在结束侧写时间；时长分钟', () => {
  assert.equal(formatRoundWindow(at(12, 25, 10, 20), at(12, 25, 10, 44)), '12/25 10:20 → 10:44 · 24m')
  assert.equal(formatRoundWindow(at(12, 25, 10, 30), at(12, 25, 10, 36)), '12/25 10:30 → 10:36 · 6m')
})

test('formatRoundWindow：跨天结束带日期', () => {
  assert.equal(formatRoundWindow(at(12, 24, 23, 50), at(12, 25, 0, 10)), '12/24 23:50 → 12/25 00:10 · 20m')
  assert.equal(formatRoundWindow(at(12, 31, 23, 59), new Date(2027, 0, 1, 0, 1, 0, 0).getTime()), '12/31 23:59 → 01/01 00:01 · 2m')
})

test('formatRoundWindow：小时 + 分钟；整小时省略 0m；刚结束 <1m', () => {
  assert.equal(formatRoundWindow(at(12, 25, 8, 0), at(12, 25, 9, 40)), '12/25 08:00 → 09:40 · 1h 40m')
  assert.equal(formatRoundWindow(at(12, 25, 8, 0), at(12, 25, 9, 0)), '12/25 08:00 → 09:00 · 1h')
  const start = at(12, 25, 10, 36)
  assert.equal(formatRoundWindow(start, start + 42_000), '12/25 10:36 → 10:36 · <1m')
  assert.equal(formatRoundWindow(start, start), '12/25 10:36 → 10:36 · <1m')
})

test('formatRoundWindow：结束时间缺失只显示开始（不画箭头/时长）；仅结束则显示结束；两者皆无 → 空串（旧版回退）', () => {
  assert.equal(formatRoundWindow(at(12, 25, 10, 30), undefined), '12/25 10:30')
  assert.equal(formatRoundWindow(undefined, at(12, 25, 10, 44)), '12/25 10:44')
  assert.equal(formatRoundWindow(undefined, undefined), '')
  assert.equal(formatRoundWindow(0, 0), '')
  assert.equal(formatRoundWindow(Number.NaN, undefined), '')
})

test('formatRoundDuration：<1m / 分钟 / 小时 / 小时分钟；负值按 0', () => {
  assert.equal(formatRoundDuration(-1000), '<1m')
  assert.equal(formatRoundDuration(0), '<1m')
  assert.equal(formatRoundDuration(59_999), '<1m')
  assert.equal(formatRoundDuration(60_000), '1m')
  assert.equal(formatRoundDuration(59 * 60_000 + 59_000), '59m')
  assert.equal(formatRoundDuration(60 * 60_000), '1h')
  assert.equal(formatRoundDuration(65 * 60_000), '1h 5m')
  assert.equal(formatRoundDuration(100 * 60_000), '1h 40m')
})
