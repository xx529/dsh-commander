import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ORB_ACTIVITY_MAX, RandomOrbitFactory, createOrbit, orbitsTooSimilar, resolveOrbActivity,
} from '../../src/client/orb-activity.ts'

function seeded(seed: number): () => number {
  let value = seed >>> 0
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0
    return value / 0x1_0000_0000
  }
}

test('resolveOrbActivity defaults to F and counts running only', () => {
  assert.deepEqual(
    resolveOrbActivity({ config: null, counts: { running: 3, queued: 2 }, tasks: [] }),
    { enabled: true, includeQueued: false, count: 3, taskIds: ['synthetic-1', 'synthetic-2', 'synthetic-3'] },
  )
})

test('resolveOrbActivity honours off and the queued toggle', () => {
  assert.equal(
    resolveOrbActivity({
      config: { ui: { orbActivity: 'off' } },
      counts: { running: 3 },
      tasks: [],
    }).enabled,
    false,
  )
  assert.deepEqual(
    resolveOrbActivity({
      config: { ui: { orbActivity: 'f', orbIncludeQueued: true } },
      counts: { running: 2, queued: 2 },
      tasks: [
        { id: 'r2', status: 'running', createdAt: 2 },
        { id: 'q1', status: 'queued', createdAt: 1 },
        { id: 'r1', status: 'running', createdAt: 1 },
      ],
    }),
    { enabled: true, includeQueued: true, count: 4, taskIds: ['q1', 'r1', 'r2', 'synthetic-4'] },
  )
})

test('resolveOrbActivity caps at 5, sorts by createdAt and falls back to tasks', () => {
  assert.equal(
    resolveOrbActivity({ config: null, counts: { running: 9 }, tasks: [] }).count,
    ORB_ACTIVITY_MAX,
  )
  const tasks = [
    { id: 't3', status: 'running', createdAt: 3 },
    { id: 't1', status: 'running', createdAt: 1 },
    { id: 't2', status: 'running', createdAt: 2 },
    { id: 't4', status: 'queued', createdAt: 0 },
    { id: 't5', status: 'review', createdAt: 0 },
  ]
  assert.deepEqual(
    resolveOrbActivity({ config: null, counts: {}, tasks }),
    { enabled: true, includeQueued: false, count: 3, taskIds: ['t1', 't2', 't3'] },
  )
})

test('createOrbit keeps every parameter inside the 76px window constraints', () => {
  const random = seeded(42)
  for (let index = 0; index < 40; index += 1) {
    const orbit = createOrbit([], random)
    assert.ok(orbit.r >= 28.6 && orbit.r <= 30.8, `r ${orbit.r}`)
    assert.ok(orbit.squash >= 0.16 && orbit.squash <= 0.62, `squash ${orbit.squash}`)
    assert.ok(orbit.roll >= -1.2 && orbit.roll <= 1.2, `roll ${orbit.roll}`)
    assert.ok(orbit.period >= 7 && orbit.period <= 12.8, `period ${orbit.period}`)
    assert.ok(orbit.dotR >= 3.05 && orbit.dotR <= 3.5, `dotR ${orbit.dotR}`)
    assert.ok(orbit.trail >= 0.38 && orbit.trail <= 0.66, `trail ${orbit.trail}`)
    assert.equal(orbit.dir === 1 || orbit.dir === -1, true)
    assert.ok(orbit.phase >= 0 && orbit.phase < 1, `phase ${orbit.phase}`)
  }
})

test('new orbits avoid active and recent history tracks', () => {
  const factory = new RandomOrbitFactory(seeded(7))
  const active = []
  for (let index = 0; index < ORB_ACTIVITY_MAX; index += 1) {
    const orbit = factory.next(active)
    assert.equal(active.some(existing => orbitsTooSimilar(existing, orbit)), false)
    active.push(orbit)
  }
  // 已释放的轨道仍在历史里，紧接着的新卫星不应生成近似轨道。
  const next = factory.next(active.slice(0, 2))
  assert.equal(active.slice(0, 2).some(existing => orbitsTooSimilar(existing, next)), false)
  const signatures = new Set(active.map(orbit => `${orbit.r}/${orbit.squash}/${orbit.roll}/${orbit.period}/${orbit.dir}/${orbit.phase}`))
  assert.equal(signatures.size, active.length)
})
