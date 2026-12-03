import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ORB_ACTIVITY_MAX, ORB_BALL_RADIUS, RandomOrbitFactory, createOrbit, orbitDepthAppearance, orbitsTooSimilar, resolveOrbActivity,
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


test('depth appearance is continuous across front/back and the ball edge', () => {
  const radius = 30
  const samples = 240
  let previous = orbitDepthAppearance(-radius, radius, 0)
  for (let index = 1; index <= samples; index += 1) {
    const z = -radius + (2 * radius * index) / samples
    const current = orbitDepthAppearance(z, radius, 0)
    assert.ok(Math.abs(current.depth - previous.depth) < 0.01, `depth jump at z=${z}`)
    assert.ok(Math.abs(current.shadow - previous.shadow) < 0.02, `shadow jump at z=${z}`)
    previous = current
  }
  // 正/背分界 z=0：没有布尔跳变。
  const front = orbitDepthAppearance(1e-6, radius, 0)
  const back = orbitDepthAppearance(-1e-6, radius, 0)
  assert.ok(Math.abs(front.depth - back.depth) < 1e-5)
  assert.ok(Math.abs(front.shadow - back.shadow) < 1e-5)
  // 球缘内外：暗影从 0 平滑升起，不在边缘瞬间变暗。
  let edgePrevious = orbitDepthAppearance(-radius, radius, ORB_BALL_RADIUS + 2)
  for (let index = 1; index <= 80; index += 1) {
    const distance = ORB_BALL_RADIUS + 2 - (4 * index) / 80
    const current = orbitDepthAppearance(-radius, radius, distance)
    assert.ok(Math.abs(current.shadow - edgePrevious.shadow) < 0.03, `edge jump at d=${distance}`)
    edgePrevious = current
  }
  assert.equal(orbitDepthAppearance(radius, radius, 0).shadow, 0)
  assert.ok(orbitDepthAppearance(-radius, radius, 0).shadow > 0.99)
})
