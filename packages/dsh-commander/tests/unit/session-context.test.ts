import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveWorkspaceContext } from '../../src/host/native/session-context.ts'

const htdot = {
  id: '0f3919bd-c469-4d6e-b8e4-182bb9fdb010',
  name: 'htdot-project',
  path: '/Users/lzx/Documents/htdot-project',
}

test('non-commander session resolves workspaceName from registry sessionIds', () => {
  const result = resolveWorkspaceContext({
    sessionId: 'session-htdot',
    registered: [{ ...htdot, sessionIds: ['session-htdot'] }],
  })
  assert.equal(result.workspaceId, htdot.id)
  assert.equal(result.workspaceName, 'htdot-project')
})

test('non-commander session resolves workspaceName from cwd when sessionIds is empty', () => {
  const result = resolveWorkspaceContext({
    sessionId: 'session-htdot',
    cwd: '/Users/lzx/Documents/htdot-project/sub/dir',
    registered: [htdot],
  })
  assert.equal(result.workspaceId, htdot.id)
  assert.equal(result.workspaceName, 'htdot-project')
})

test('preferred commander task workspace wins over cwd lookup', () => {
  const result = resolveWorkspaceContext({
    sessionId: 'session-1',
    cwd: '/Users/lzx/Documents/other',
    preferredId: 'ws-1',
    preferredName: 'commander',
    registered: [{ id: 'ws-2', name: 'other', path: '/Users/lzx/Documents/other' }],
  })
  assert.equal(result.workspaceId, 'ws-1')
  assert.equal(result.workspaceName, 'commander')
})

test('mapping failure degrades to cwd basename, never a dash', () => {
  const result = resolveWorkspaceContext({
    sessionId: 'session-1',
    cwd: '/Users/lzx/Documents/htdot-project',
  })
  assert.equal(result.workspaceId, undefined)
  assert.equal(result.workspaceName, 'htdot-project')
})

test('no cwd/id degrades to empty name (client renders unknown workspace), not a dash', () => {
  const result = resolveWorkspaceContext({ sessionId: 'session-1' })
  assert.equal(result.workspaceId, undefined)
  assert.equal(result.workspaceName, '')
})
