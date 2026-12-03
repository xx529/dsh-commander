import test from 'node:test'
import assert from 'node:assert/strict'
import { ORB_ACTIVITY_MAX, ORB_ACTIVITY_ORBITS, resolveOrbActivity } from '../../src/client/orb-activity.ts'

test('resolveOrbActivity defaults to F and counts running only', () => {
  assert.deepEqual(
    resolveOrbActivity({ config: null, counts: { running: 3, queued: 2 }, tasks: [] }),
    { enabled: true, includeQueued: false, count: 3 },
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
  assert.equal(
    resolveOrbActivity({
      config: { ui: { orbActivity: 'f', orbIncludeQueued: true } },
      counts: { running: 3, queued: 2 },
      tasks: [],
    }).count,
    5,
  )
})

test('resolveOrbActivity caps at 5 and falls back to boardColumnCounts', () => {
  assert.equal(
    resolveOrbActivity({ config: null, counts: { running: 9 }, tasks: [] }).count,
    ORB_ACTIVITY_MAX,
  )
  const tasks = [
    { status: 'running' }, { status: 'running' }, { status: 'running' },
    { status: 'queued' }, { status: 'review' },
  ]
  assert.deepEqual(
    resolveOrbActivity({ config: null, counts: {}, tasks }),
    { enabled: true, includeQueued: false, count: 3 },
  )
  assert.deepEqual(
    resolveOrbActivity({ config: { ui: { orbIncludeQueued: true } }, counts: {}, tasks }),
    { enabled: true, includeQueued: true, count: 4 },
  )
})

test('ORB_ACTIVITY_ORBITS has five distinct, 76px-safe tracks', () => {
  assert.equal(ORB_ACTIVITY_ORBITS.length, ORB_ACTIVITY_MAX)
  const signatures = new Set(ORB_ACTIVITY_ORBITS.map(orbit => `${orbit.r}/${orbit.squash}/${orbit.roll}/${orbit.period}/${orbit.dir}/${orbit.phase}`))
  assert.equal(signatures.size, ORB_ACTIVITY_MAX)
  for (const orbit of ORB_ACTIVITY_ORBITS) {
    assert.ok(orbit.r >= 29 && orbit.r <= 34, `radius ${orbit.r}`)
    assert.ok(orbit.squash > 0.1 && orbit.squash < 0.8, `squash ${orbit.squash}`)
    assert.ok(orbit.period >= 6 && orbit.period <= 14, `period ${orbit.period}`)
  }
})
