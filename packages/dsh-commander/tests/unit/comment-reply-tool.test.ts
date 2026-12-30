import test from 'node:test'
import assert from 'node:assert/strict'
import { createCommanderTools } from '../../src/host/tools/index.ts'
import { createFakeAgent, createFakeStorageDomain, createFakeTools } from '../fakes/fakes.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { createStores } from '../../src/host/store/index.ts'
import { createTaskCommentService } from '../../src/host/tasks/comments.ts'
import type { TaskRecord } from '../../src/host/schema.ts'

function task(): TaskRecord {
  return {
    v: 1, id: 'task_tool', title: '工具任务', goal: 'g', status: 'blocked', workspaceId: 'ws',
    priority: 'normal', commandId: '', assignments: [], acceptance: [], round: 3,
    timeline: [], version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1,
  }
}

async function setup() {
  const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  await stores.tasks.put(task())
  const deliverer = { deliverContextMessage: async () => ({ accepted: true, queued: false, busy: false, sessionId: 'sess-cmd' }) }
  const comments = createTaskCommentService({ stores, deliverer: deliverer as never, now: () => 2000 })
  const root = await comments.comment({ taskId: 'task_tool', text: '请补充说明', requestId: 'req_root_tool' })
  assert.equal(root.ok, true)
  if (!root.ok) throw new Error('setup comment failed')
  const toolsService = createFakeTools()
  const ctx = { get: (name: string) => (name === 'tools' ? toolsService : undefined) }
  const tools = createCommanderTools({
    ctx: ctx as never,
    stores,
    dispatchService: { currentPending: () => null } as never,
    commanderSessionId: () => 'session-commander',
    now: () => 2000,
    taskComments: comments,
  })
  await tools.prepare()
  return { stores, tools, rootCommentId: root.comment.id }
}

const commanderExec = { agent: createFakeAgent({ sessionId: 'session-commander' }), signal: { throwIfAborted: () => undefined } }
const workerExec = { agent: createFakeAgent({ sessionId: 'session-worker' }), signal: { throwIfAborted: () => undefined } }

test('commander_comment_reply writes an idempotent reply without changing task state', async () => {
  const { stores, tools, rootCommentId } = await setup()
  const spec = tools.specs()?.commander_comment_reply as { execute: (args: unknown, exec: unknown) => Promise<Record<string, unknown>> }
  assert.equal(typeof spec?.execute, 'function')
  const before = stores.tasks.get('task_tool')!
  const first = await spec.execute({ taskId: 'task_tool', commentId: rootCommentId, text: '收到，已补充', requestId: 'req_reply_tool_1' }, commanderExec)
  assert.equal(first.ok, true)
  assert.equal(first.duplicate, false)
  const saved = stores.tasks.get('task_tool')!
  assert.equal(saved.status, before.status)
  assert.equal(saved.round, before.round)
  assert.deepEqual(saved.pendingInstruction, before.pendingInstruction)
  assert.equal(saved.comments?.length, 2)
  assert.equal(saved.comments?.[1]?.author, 'commander')
  assert.equal(saved.comments?.[1]?.parentId, rootCommentId)
  const duplicate = await spec.execute({ taskId: 'task_tool', commentId: rootCommentId, text: '收到，已补充', requestId: 'req_reply_tool_1' }, commanderExec)
  assert.equal(duplicate.ok, true)
  assert.equal(duplicate.duplicate, true)
  assert.equal(duplicate.replyId, first.replyId)
  assert.equal(stores.tasks.get('task_tool')?.comments?.length, 2)
  tools.dispose()
})

test('commander_comment_reply rejects non-commander scope and invalid targets', async () => {
  const { tools, rootCommentId } = await setup()
  const spec = tools.specs()?.commander_comment_reply as { execute: (args: unknown, exec: unknown) => Promise<Record<string, unknown>> }
  const scoped = await spec.execute({ taskId: 'task_tool', commentId: rootCommentId, text: 'x', requestId: 'req_reply_scope' }, workerExec)
  assert.equal(scoped.ok, false)
  assert.equal(scoped.code, 'forbidden_scope')
  const missing = await spec.execute({ taskId: 'task_tool', commentId: 'cmt_missing', text: 'x', requestId: 'req_reply_missing' }, commanderExec)
  assert.equal(missing.ok, false)
  const wrongTask = await spec.execute({ taskId: 'task_other', commentId: rootCommentId, text: 'x', requestId: 'req_reply_task' }, commanderExec)
  assert.equal(wrongTask.ok, false)
  const tooLong = await spec.execute({ taskId: 'task_tool', commentId: rootCommentId, text: 'x'.repeat(4001), requestId: 'req_reply_long' }, commanderExec)
  assert.equal(tooLong.ok, false)
  tools.dispose()
})
