import test from 'node:test'
import assert from 'node:assert/strict'
import { createFakeCtx } from '../fakes/fakes.ts'
import { scheduleSkippedTitleWarm } from '../../src/host/api/state.ts'

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

test('cold-limit skipped/attempted-missing title ids are retried and notify once', async () => {
  const calls: string[][] = []
  const query = {
    async readTitleSnapshots(ids: readonly string[]) {
      calls.push([...ids])
      return ids.map((sessionId) => ({
        sessionId,
        status: 'fulfilled',
        value: {
          session: { id: sessionId },
          title: { title: `补读-${sessionId}`, updatedAt: 1 },
        },
      }))
    },
  }
  const ctx = createFakeCtx({ services: { sessionQuery: query } })
  let warmed = 0
  scheduleSkippedTitleWarm(ctx, ['s1', 's2'], () => { warmed += 1 }, 1)
  await sleep(80)
  assert.deepEqual(calls.flat(), ['s1', 's2'])
  assert.equal(warmed, 1)
})
