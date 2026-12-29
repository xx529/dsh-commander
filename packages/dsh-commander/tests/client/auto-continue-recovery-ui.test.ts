import test from 'node:test'
import assert from 'node:assert/strict'
import { isAutoContinueRecoveringTask } from '../../src/client/board.ts'

test('isAutoContinueRecoveringTask: only running + awaitingAutoContinue (old host / other statuses no badge)', () => {
  assert.equal(isAutoContinueRecoveringTask({ status: 'running', awaitingAutoContinue: { since: 1 } }), true)
  assert.equal(isAutoContinueRecoveringTask({ status: 'running' }), false)
  assert.equal(isAutoContinueRecoveringTask({ status: 'review', awaitingAutoContinue: { since: 1 } }), false)
  assert.equal(isAutoContinueRecoveringTask({ status: 'queued', awaitingAutoContinue: { since: 1 } }), false)
})
