/**
 * 看板移动动效的纯逻辑测试（不依赖 react/jsdom）。
 *
 * 锁住原型参数、降级分支、补位错峰、批量分波、latest-wins 重定向和排序抬升；
 * DOM ghost 的创建/销毁与“无残留”由 harness `board-motion.mjs` 覆盖。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MOTION_EASING, MOTION_TIMING, fillDelayFor, flightArcHeight, flightDurationFor, flipDurationFor,
  isLowPerformanceDevice, planBoardMotion, resolveMotionMode, retargetDurationFor,
} from '../../src/client/board-motion.ts'
import type { MotionSnapshot } from '../../src/client/board-motion.ts'

function snap(
  id: string,
  column: string,
  index: number,
  left: number,
  top = 0,
  bodyTop = 0,
): MotionSnapshot {
  return { id, column, index, bodyTop, rect: { left, top, width: 180, height: 100 } }
}

test('motion constants match the approved prototype parameters', () => {
  assert.equal(MOTION_TIMING.flight.tiny, 190)
  assert.equal(MOTION_TIMING.flight.adjacent, 210)
  assert.equal(MOTION_TIMING.flight.medium, 230)
  assert.equal(MOTION_TIMING.flight.far, 250)
  assert.equal(MOTION_TIMING.flight.batch, 200)
  assert.equal(MOTION_TIMING.enter, 180)
  assert.equal(MOTION_TIMING.exit, 150)
  assert.equal(MOTION_TIMING.lite, 120)
  assert.equal(MOTION_TIMING.waveSize, 6)
  assert.equal(MOTION_TIMING.waveGapMs, 220)
  assert.equal(MOTION_EASING.flight, 'cubic-bezier(0.65, 0, 0.35, 1)')
  assert.equal(MOTION_EASING.flip, 'cubic-bezier(0.2, 0, 0.2, 1)')
})

test('flight duration tiers shrink for batches and retargets', () => {
  assert.equal(flightDurationFor(10, 1), 190)
  assert.equal(flightDurationFor(200, 1), 210)
  assert.equal(flightDurationFor(500, 1), 230)
  assert.equal(flightDurationFor(900, 1), 250)
  assert.equal(flightDurationFor(900, 9), 200)
  // 700ms 内第 2 次重定向：200 - 2*18 = 164；下限 140。
  assert.equal(retargetDurationFor(250, 2), 164)
  assert.equal(retargetDurationFor(250, 99), 140)
  assert.equal(flightDurationFor(500, 1, 2), 164)
})

test('flip duration tiers and batch cap', () => {
  assert.equal(flipDurationFor(10, 0, false), 160)
  assert.equal(flipDurationFor(80, 0, false), 190)
  assert.equal(flipDurationFor(200, 0, false), 210)
  assert.equal(flipDurationFor(600, 0, false), 240)
  assert.equal(flipDurationFor(600, 0, true), 200)
})

test('flight arc stays below the column head for first-row cards', () => {
  assert.equal(flightArcHeight(500, 8, 0), 0)
  assert.equal(flightArcHeight(500, 120, 0), 32)
  assert.equal(flightArcHeight(2000, 120, 0), MOTION_TIMING.arcMax)
})

test('degradation picks instant > lite > full in the required order', () => {
  assert.equal(resolveMotionMode({ reducedMotion: true, lowPerformance: true, hidden: true, visibleCards: 100 }), 'instant')
  assert.equal(resolveMotionMode({ reducedMotion: false, lowPerformance: true, hidden: false, visibleCards: 5 }), 'lite')
  assert.equal(resolveMotionMode({ reducedMotion: false, lowPerformance: false, hidden: true, visibleCards: 5 }), 'lite')
  assert.equal(resolveMotionMode({ reducedMotion: false, lowPerformance: false, hidden: false, visibleCards: 81 }), 'lite')
  assert.equal(resolveMotionMode({ reducedMotion: false, lowPerformance: false, hidden: false, visibleCards: 80 }), 'full')
})

test('low-performance heuristic only triggers at <=4 cores or <=4GB', () => {
  assert.equal(isLowPerformanceDevice({ hardwareConcurrency: 4, deviceMemory: 16 }), true)
  assert.equal(isLowPerformanceDevice({ hardwareConcurrency: 8, deviceMemory: 4 }), true)
  assert.equal(isLowPerformanceDevice({ hardwareConcurrency: 8, deviceMemory: 16 }), false)
  assert.equal(isLowPerformanceDevice(undefined), false)
})

test('fill delay starts next to the gap and caps at 140ms', () => {
  const group = {
    out: [{ index: 1, delay: 0 }],
    in: [{ index: 1, delay: 0 }],
  }
  // 第 2 张补第 1 张的空位：0ms；第 3 张：16ms；第 10 张：封顶。
  assert.equal(fillDelayFor(2, 1, group), 0)
  assert.equal(fillDelayFor(3, 2, group), 16)
  assert.equal(fillDelayFor(12, 11, group), MOTION_TIMING.fillCapMs)
  // 目标列第一张 +6ms。
  assert.equal(fillDelayFor(1, 2, group), 6)
  assert.equal(fillDelayFor(1, 1, undefined), 0)
})

test('cross-column plan: one flight, source fill and target push on one clock', () => {
  const before = new Map<string, MotionSnapshot>([
    ['a', snap('a', 'running', 0, 0, 0)],
    ['b', snap('b', 'running', 1, 0, 110)],
    ['c', snap('c', 'review', 0, 500, 0)],
    ['d', snap('d', 'review', 1, 500, 110)],
  ])
  const after = new Map<string, MotionSnapshot>([
    ['a', snap('a', 'review', 0, 500, 0)],
    ['b', snap('b', 'running', 0, 0, 0)],
    ['c', snap('c', 'review', 1, 500, 110)],
    ['d', snap('d', 'review', 2, 500, 220)],
  ])
  const plan = planBoardMotion({ before, after, carried: new Set() })
  assert.equal(plan.flights.length, 1)
  assert.equal(plan.flights[0]?.id, 'a')
  assert.equal(plan.flights[0]?.duration, 230)
  assert.equal(plan.batch, false)
  assert.equal(plan.sortingId, null)
  assert.equal(plan.added.length, 0)
  assert.equal(plan.removed.length, 0)
  const b = plan.flips.find(item => item.id === 'b')
  const c = plan.flips.find(item => item.id === 'c')
  const d = plan.flips.find(item => item.id === 'd')
  assert.equal(b?.delay, 0)
  assert.equal(c?.delay, 6)
  assert.equal(d?.delay, 22)
  assert.equal(b?.duration, 190)
})

test('latest-wins: carried card is re-planned from its current rect and shortened', () => {
  const before = new Map<string, MotionSnapshot>([
    ['a', snap('a', 'running', 0, 300, 0)],
  ])
  const after = new Map<string, MotionSnapshot>([
    ['a', snap('a', 'review', 0, 800, 0)],
  ])
  const plan = planBoardMotion({
    before,
    after,
    carried: new Set(['a']),
    retargetCounts: new Map([['a', 2]]),
  })
  assert.equal(plan.flights.length, 1)
  assert.equal(plan.flights[0]?.retarget, true)
  assert.equal(plan.flights[0]?.delay, 0)
  assert.equal(plan.flights[0]?.duration, 164)
})

test('same-column reorder lifts the card with the largest index delta', () => {
  const before = new Map<string, MotionSnapshot>([
    ['a', snap('a', 'review', 0, 0, 0)],
    ['b', snap('b', 'review', 1, 0, 110)],
    ['c', snap('c', 'review', 2, 0, 220)],
  ])
  const after = new Map<string, MotionSnapshot>([
    ['b', snap('b', 'review', 0, 0, 0)],
    ['c', snap('c', 'review', 1, 0, 110)],
    ['a', snap('a', 'review', 2, 0, 220)],
  ])
  const plan = planBoardMotion({ before, after, carried: new Set() })
  assert.equal(plan.flights.length, 0)
  assert.equal(plan.sortingId, 'a')
  assert.equal(plan.flips.length, 3)
  assert.equal(plan.flips.find(item => item.id === 'a')?.sort, true)
  assert.equal(plan.flips.find(item => item.id === 'a')?.delay, 0)
  assert.equal(plan.flips.find(item => item.id === 'b')?.delay, 6)
})

test('batch flights are split into waves of six', () => {
  const before = new Map<string, MotionSnapshot>()
  const after = new Map<string, MotionSnapshot>()
  for (let index = 0; index < 9; index += 1) {
    const id = `t${String(index)}`
    before.set(id, snap(id, 'proposed', index, 0, index * 110))
    after.set(id, snap(id, index % 2 === 0 ? 'running' : 'review', index, 300, index * 110))
  }
  const plan = planBoardMotion({ before, after, carried: new Set() })
  assert.equal(plan.flights.length, 9)
  assert.equal(plan.batch, true)
  const delays = [...new Set(plan.flights.map(flight => flight.delay))].sort((left, right) => left - right)
  assert.deepEqual(delays, [0, 220])
  assert.ok(plan.flights.every(flight => flight.duration === 200))
})

test('added and removed cards are reported without phantom flights/flips', () => {
  const before = new Map<string, MotionSnapshot>([['old', snap('old', 'proposed', 0, 0, 0)]])
  const after = new Map<string, MotionSnapshot>([['new', snap('new', 'proposed', 0, 0, 0)]])
  const plan = planBoardMotion({ before, after, carried: new Set() })
  assert.deepEqual(plan.added, ['new'])
  assert.deepEqual(plan.removed, ['old'])
  assert.equal(plan.flights.length, 0)
  assert.equal(plan.flips.length, 0)
})

test('planner stays cheap for 54 and 120-card board snapshots', () => {
  const build = (count: number): { before: Map<string, MotionSnapshot>; after: Map<string, MotionSnapshot> } => {
    const before = new Map<string, MotionSnapshot>()
    const after = new Map<string, MotionSnapshot>()
    for (let index = 0; index < count; index += 1) {
      const id = `t${String(index)}`
      const fromColumn = index % 2 === 0 ? 'proposed' : 'running'
      const toColumn = index % 3 === 0 ? 'review' : 'blocked'
      before.set(id, snap(id, fromColumn, Math.floor(index / 2), (index % 5) * 200, index * 100))
      after.set(id, snap(id, toColumn, Math.floor(index / 3), (index % 4) * 200, index * 100))
    }
    return { before, after }
  }
  const measure = (count: number): { p50: number; p95: number } => {
    const { before, after } = build(count)
    const samples: number[] = []
    for (let run = 0; run < 200; run += 1) {
      const startedAt = performance.now()
      planBoardMotion({ before, after, carried: new Set() })
      samples.push(performance.now() - startedAt)
    }
    samples.sort((left, right) => left - right)
    return {
      p50: samples[Math.floor(samples.length * 0.5)] ?? 0,
      p95: samples[Math.floor(samples.length * 0.95)] ?? 0,
    }
  }
  const small = measure(54)
  const large = measure(120)
  console.log(`[board-motion] planner 54 cards p50=${small.p50.toFixed(3)}ms p95=${small.p95.toFixed(3)}ms; 120 cards p50=${large.p50.toFixed(3)}ms p95=${large.p95.toFixed(3)}ms`)
  assert.ok(small.p95 < 50, `54-card p95 ${small.p95}ms`)
  assert.ok(large.p95 < 50, `120-card p95 ${large.p95}ms`)
})
