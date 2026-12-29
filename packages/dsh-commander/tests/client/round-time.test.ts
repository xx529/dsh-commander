// 时间短格式：本地时区「今日」/ 日期 / 最后一轮起止 + 时长（2026-12-25 第 8 轮：今日）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { activeRoundStartOfCard, formatBoardTime, formatRoundDuration, formatRoundWindow } from '../../src/client/board.ts'

const at = (month: number, day: number, hour: number, minute: number, second = 0): number =>
  new Date(2026, month - 1, day, hour, minute, second, 0).getTime()
// 非今日：把 now 定在 12/26 中午，让 12/25 的样本都不是「今天」（原 0.5.4 的日期格式断言保持）。
const AFTER = { now: at(12, 26, 12, 0) }
const TODAY = { now: at(12, 25, 12, 0) }

test('formatRoundWindow：非今日同一天只在结束侧写时间；时长分钟', () => {
  assert.equal(formatRoundWindow(at(12, 25, 10, 20), at(12, 25, 10, 44), AFTER), '12/25 10:20 → 10:44 · 24m')
  assert.equal(formatRoundWindow(at(12, 25, 10, 30), at(12, 25, 10, 36), AFTER), '12/25 10:30 → 10:36 · 6m')
})

test('formatRoundWindow：非今日跨天结束带日期；跨年按本地日界', () => {
  assert.equal(formatRoundWindow(at(12, 24, 23, 50), at(12, 25, 0, 10), AFTER), '12/24 23:50 → 12/25 00:10 · 20m')
  assert.equal(formatRoundWindow(at(12, 31, 23, 59), new Date(2027, 0, 1, 0, 1, 0, 0).getTime(), { now: new Date(2027, 0, 2, 12, 0).getTime() }), '12/31 23:59 → 01/01 00:01 · 2m')
})

test('formatRoundWindow：今日同一天显示「今日」；时长不变', () => {
  assert.equal(formatRoundWindow(at(12, 25, 10, 20), at(12, 25, 10, 44), TODAY), '今日 10:20 → 10:44 · 24m')
  assert.equal(formatRoundWindow(at(12, 25, 10, 30), at(12, 25, 10, 36), TODAY), '今日 10:30 → 10:36 · 6m')
  assert.equal(formatRoundWindow(at(12, 25, 8, 0), at(12, 25, 9, 40), TODAY), '今日 08:00 → 09:40 · 1h 40m')
  assert.equal(formatRoundWindow(at(12, 25, 8, 0), at(12, 25, 9, 0), TODAY), '今日 08:00 → 09:00 · 1h')
})

test('formatRoundWindow：跨天端点各自判断今日（昨日→今日 / 今日→明日 / 都非今日）', () => {
  assert.equal(formatRoundWindow(at(12, 24, 23, 50), at(12, 25, 0, 10), TODAY), '12/24 23:50 → 今日 00:10 · 20m')
  assert.equal(formatRoundWindow(at(12, 25, 23, 50), at(12, 26, 0, 10), TODAY), '今日 23:50 → 12/26 00:10 · 20m')
  assert.equal(formatRoundWindow(at(12, 24, 23, 50), at(12, 25, 0, 10), AFTER), '12/24 23:50 → 12/25 00:10 · 20m')
})

test('formatRoundWindow：小时 + 分钟；整小时省略 0m；刚结束 <1m', () => {
  assert.equal(formatRoundWindow(at(12, 25, 8, 0), at(12, 25, 9, 40), AFTER), '12/25 08:00 → 09:40 · 1h 40m')
  assert.equal(formatRoundWindow(at(12, 25, 8, 0), at(12, 25, 9, 0), AFTER), '12/25 08:00 → 09:00 · 1h')
  const start = at(12, 25, 10, 36)
  assert.equal(formatRoundWindow(start, start + 42_000, AFTER), '12/25 10:36 → 10:36 · <1m')
  assert.equal(formatRoundWindow(start, start, AFTER), '12/25 10:36 → 10:36 · <1m')
  assert.equal(formatRoundWindow(start, start + 42_000, TODAY), '今日 10:36 → 10:36 · <1m')
})

test('formatRoundWindow：结束时间缺失只显示开始；今日也只显示今日开始；仅结束则显示结束；无效 → 空串', () => {
  assert.equal(formatRoundWindow(at(12, 25, 10, 30), undefined, AFTER), '12/25 10:30')
  assert.equal(formatRoundWindow(at(12, 25, 10, 30), undefined, TODAY), '今日 10:30')
  assert.equal(formatRoundWindow(undefined, at(12, 25, 10, 44), AFTER), '12/25 10:44')
  assert.equal(formatRoundWindow(undefined, at(12, 25, 10, 44), TODAY), '今日 10:44')
  assert.equal(formatRoundWindow(undefined, undefined), '')
  assert.equal(formatRoundWindow(0, 0), '')
  assert.equal(formatRoundWindow(Number.NaN, undefined), '')
})

test('formatRoundWindow：todayLabel 可本地化（en Today）', () => {
  assert.equal(formatRoundWindow(at(12, 25, 10, 20), at(12, 25, 10, 44), { ...TODAY, todayLabel: 'Today' }), 'Today 10:20 → 10:44 · 24m')
  assert.equal(formatRoundWindow(at(12, 24, 23, 50), at(12, 25, 0, 10), { ...TODAY, todayLabel: 'Today' }), '12/24 23:50 → Today 00:10 · 20m')
})

test('formatBoardTime：今天（本地日界）显示「今日 HH:mm」；非今天保持日期；en 传 Today', () => {
  assert.equal(formatBoardTime(at(12, 25, 10, 15), TODAY), '今日 10:15')
  assert.equal(formatBoardTime(at(12, 25, 23, 59), TODAY), '今日 23:59')
  // 本地日界：now=12/25 00:00 的「今天」价值 / 前一天 23:59 不属于今天。
  assert.equal(formatBoardTime(at(12, 25, 0, 0), { now: at(12, 25, 0, 0) }), '今日 00:00')
  const yesterday = formatBoardTime(at(12, 24, 23, 59), { now: at(12, 25, 0, 0) })
  assert.equal(yesterday.includes('今日'), false)
  assert.equal(yesterday.includes('12/24'), true)
  assert.equal(formatBoardTime(at(12, 25, 10, 15), { ...TODAY, todayLabel: 'Today' }), 'Today 10:15')
  assert.equal(formatBoardTime(at(12, 25, 10, 15), AFTER).includes('今日'), false)
  assert.equal(formatBoardTime(0, TODAY), '')
})

test('formatRoundDuration：<1m / 分钟 / 小时 / 小时分钟；负值按 0（今日不改变时长）', () => {
  assert.equal(formatRoundDuration(-1000), '<1m')
  assert.equal(formatRoundDuration(0), '<1m')
  assert.equal(formatRoundDuration(59_999), '<1m')
  assert.equal(formatRoundDuration(60_000), '1m')
  assert.equal(formatRoundDuration(59 * 60_000 + 59_000), '59m')
  assert.equal(formatRoundDuration(60 * 60_000), '1h')
  assert.equal(formatRoundDuration(65 * 60_000), '1h 5m')
  assert.equal(formatRoundDuration(100 * 60_000), '1h 40m')
})

test('activeRoundStartOfCard：运行态显示 Host 投影的当前轮起点；其它状态与旧 Host 缺省回退', () => {
  for (const status of ['queued', 'running', 'blocked'] as const) {
    assert.equal(activeRoundStartOfCard({ status, roundStartedAt: 5000 }), 5000, status)
    // 旧 Host 缺字段：调用方回退 createdAt 旧时间。
    assert.equal(activeRoundStartOfCard({ status }), undefined, status)
  }
  for (const status of ['draft', 'proposed', 'review', 'done', 'cancelled', 'archived'] as const) {
    assert.equal(activeRoundStartOfCard({ status, roundStartedAt: 5000 }), undefined, status)
  }
  // 运行态起点按 formatBoardTime 既有格式渲染（今日 HH:mm / 非今日日期）。
  assert.equal(formatBoardTime(activeRoundStartOfCard({ status: 'running', roundStartedAt: at(12, 25, 14, 42) }), TODAY), '今日 14:42')
})
