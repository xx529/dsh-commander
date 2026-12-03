import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAttentionItems, dispatchTargetLabel } from '../../src/client/attention.ts'

test('attention queue sorts approval > question > dispatch, FIFO within a kind', () => {
  const now = 10_000
  const items = buildAttentionItems({
    approvals: [
      { id: 'a2', at: 9_000, toolName: 'bash' },
      { id: 'a1', at: 8_000, toolName: 'bash' },
    ],
    questions: [{ id: 'q1', at: 1_000 }],
    dispatch: { decisionId: 'd1', taskId: 't1', createdAt: 1 },
    dismissed: [],
    now,
  })
  assert.deepEqual(items.map(item => item.id), ['approval:a1', 'approval:a2', 'question:q1', 'dispatch:d1'])
})

test('attention queue filters dismissed and derives stale/expired, keeps attribution', () => {
  const now = 20_000
  const items = buildAttentionItems({
    approvals: [{
      id: 'a1', at: 1_000, toolName: 'bash', staleAt: 10_000,
      sessionId: 's1', taskId: 't1', workspaceId: 'w1', workspaceName: 'Workspace',
      sessionTitle: 'Session title', taskTitle: 'Task', callId: 'c1', toolDetail: 'echo hi',
    }],
    questions: [{ id: 'q1', at: 2_000, stale: true, sessionId: 's2' }],
    dispatch: { decisionId: 'd1', taskId: 't2', createdAt: 1_000, expiresAt: 5_000, taskTitle: 'Dispatch task' },
    dismissed: ['question:q1'],
    now,
  })
  assert.deepEqual(items.map(item => item.id), ['approval:a1', 'dispatch:d1'])
  const approval = items[0]
  assert.equal(approval?.stale, false, 'staleAt alone must not disable the card')
  assert.equal(approval?.sessionId, 's1')
  assert.equal(approval?.taskId, 't1')
  assert.equal(approval?.workspaceName, 'Workspace')
  assert.equal(approval?.sessionTitle, 'Session title')
  assert.equal(approval?.taskTitle, 'Task')
  assert.equal(approval?.callId, 'c1')
  assert.equal(approval?.approval?.toolDetail, 'echo hi')
  assert.equal(items[1]?.expired, true)
  assert.equal(items[1]?.taskTitle, 'Dispatch task')
})

test('dispatch without decisionId falls back to taskId and recommendation attribution', () => {
  const items = buildAttentionItems({
    approvals: [], questions: [], dismissed: [], now: 100,
    dispatch: {
      taskId: 't9', taskTitle: 'Task 9', createdAt: 10,
      recommendation: { workspaceId: 'w9', workspaceName: 'WS 9', sessionId: 's9', sessionTitle: 'Session 9', mode: 'attach' },
    },
  })
  assert.equal(items[0]?.id, 'dispatch:t9')
  assert.equal(items[0]?.workspaceName, 'WS 9')
  assert.equal(items[0]?.sessionId, 's9')
  assert.equal(items[0]?.sessionTitle, 'Session 9')
})

test('dispatch target label never repeats the new-session placeholder', () => {
  const copy = { unknownWorkspace: '未识别工作区', modeNew: '新会话', modeAttach: '附加会话', unnamedSession: '未命名会话' }
  assert.equal(dispatchTargetLabel('dsh-commander', 'new', undefined, copy), 'dsh-commander · 新会话')
  assert.equal(dispatchTargetLabel('dsh-commander', 'attach', '派发目标会话', copy), 'dsh-commander · 派发目标会话')
  assert.equal(dispatchTargetLabel('dsh-commander', 'attach', '  ', copy), 'dsh-commander · 未命名会话')
  assert.equal(dispatchTargetLabel(undefined, undefined, undefined, copy), '未识别工作区 · 新会话')
  assert.equal(dispatchTargetLabel('dsh-commander', 'new', 'ignored', copy), 'dsh-commander · 新会话')
  // attach 行不再出现「附加会话」占位；new 模式只有一次「新会话」。
  assert.equal(dispatchTargetLabel('dsh-commander', 'attach', '派发目标会话', copy).includes(copy.modeAttach), false)
  assert.equal(dispatchTargetLabel('dsh-commander', 'new', undefined, copy).split(copy.modeNew).length - 1, 1)
})
