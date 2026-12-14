/**
 * Commander task `@` shortcut: candidate projection from the board snapshot,
 * trash exclusion, query filtering, pick text, and late registration into the
 * shell's input-trigger pipeline.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  TASK_MENTION_ORDER, TASK_MENTION_SOURCE, TASK_MENTION_TRIGGER,
  createTaskMentionSource, installTaskMention, taskMentionCandidates, taskMentionRows,
  type TaskMentionDeps, type TaskMentionView,
} from '../../src/client/task-mention.ts'
import { taskReferenceText } from '../../src/client/board.ts'
import type { ClientContext, InputTriggerSource, TaskView } from '../../src/client/types.ts'

const t: TaskMentionDeps['t'] = key => key

function task(overrides: Partial<TaskView> & Pick<TaskView, 'id'>): TaskView {
  return { status: 'running', ...overrides }
}

function view(overrides: Partial<TaskMentionView> = {}): TaskMentionView {
  return {
    binding: { sessionId: 'session-commander' },
    tasks: [
      task({ id: 'task_a', title: '实现足球实验调优平台P0', status: 'running' }),
      task({ id: 'task_b', title: '导出流程重构', status: 'review' }),
      task({ id: 'task_trash', title: '已归档任务', status: 'archived' }),
      task({ id: 'task_cancel', title: '已取消任务', status: 'cancelled' }),
    ],
    connection: 'live',
    ...overrides,
  }
}

const deps = (overrides: Partial<TaskMentionView> = {}, translate = t): TaskMentionDeps => ({
  getView: () => view(overrides),
  t: translate,
})

test('reference text is title + space + id, trimming title and falling back to id', () => {
  assert.equal(taskReferenceText({ id: 'task_mxnh68rd26e58e', title: '实现足球实验调优平台P0' }), '实现足球实验调优平台P0 task_mxnh68rd26e58e')
  assert.equal(taskReferenceText({ id: 'task_1', title: '  带空格  ' }), '带空格 task_1')
  assert.equal(taskReferenceText({ id: 'task_2' }), 'task_2')
  assert.equal(taskReferenceText({ id: 'task_3', title: '   ' }), 'task_3')
})

test('rows include only active board tasks and exclude trash/unknown statuses', () => {
  const rows = taskMentionRows(view().tasks)
  assert.deepEqual(rows.map(row => [row.id, row.title, row.reference]), [
    ['task_a', '实现足球实验调优平台P0', '实现足球实验调优平台P0 task_a'],
    ['task_b', '导出流程重构', '导出流程重构 task_b'],
  ])
})

test('rows fall back to the task id when the title is missing', () => {
  const rows = taskMentionRows([task({ id: 'task_x', title: '  ', status: 'draft' })])
  assert.deepEqual(rows, [{ id: 'task_x', title: 'task_x', reference: 'task_x' }])
})

test('candidates show title, id, localized section, and reference value', () => {
  const rows = taskMentionCandidates(view(), '', t)
  assert.deepEqual(rows.map(row => [row.label, row.description, row.section, row.value]), [
    ['实现足球实验调优平台P0', 'task_a', 'at.tasksSection', '实现足球实验调优平台P0 task_a'],
    ['导出流程重构', 'task_b', 'at.tasksSection', '导出流程重构 task_b'],
  ])
})

test('the query filters by title or id (case-insensitive)', () => {
  assert.deepEqual(taskMentionCandidates(view(), '足球', t).map(row => row.label), ['实现足球实验调优平台P0'])
  assert.deepEqual(taskMentionCandidates(view(), 'TASK_B', t).map(row => row.label), ['导出流程重构'])
  assert.deepEqual(taskMentionCandidates(view(), '  export  '.trim(), t), [])
  assert.deepEqual(taskMentionCandidates(view(), 'missing', t), [])
})

test('an empty board or a still-loading store is an explanation row, not a closed menu', () => {
  const empty = taskMentionCandidates(view({ tasks: [] }), '', t)
  assert.equal(empty.length, 1)
  assert.equal(empty[0]?.label, 'at.tasksEmpty')
  assert.equal(empty[0]?.description, 'at.tasksEmptyHint')
  assert.equal(empty[0]?.value, undefined)

  const loading = taskMentionCandidates(view({ tasks: [], connection: 'connecting' }), '', t)
  assert.equal(loading[0]?.label, 'at.tasksLoading')
  assert.equal(loading[0]?.description, undefined)
})

test('trash-only tasks do not count as active board tasks', () => {
  const rows = taskMentionCandidates(view({
    tasks: [
      task({ id: 'task_archived', title: '归档', status: 'archived' }),
      task({ id: 'task_cancelled', title: '取消', status: 'cancelled' }),
    ],
  }), '', t)
  assert.equal(rows.length, 1)
  assert.equal(rows[0]?.label, 'at.tasksEmpty')
})

test('the source serves only the bound commander session', async () => {
  const source = createTaskMentionSource(deps())
  assert.equal(source.trigger, '@')
  assert.equal(source.name, TASK_MENTION_SOURCE)
  assert.equal(source.order, TASK_MENTION_ORDER)
  assert.equal(source.showGroupTitle, false)

  const commander = await source.candidates({ sessionId: 'session-commander' }, { query: '' })
  assert.deepEqual(commander.map(row => row.label), ['实现足球实验调优平台P0', '导出流程重构'])

  const normal = await source.candidates({ sessionId: 'session-worker' }, { query: '' })
  assert.deepEqual(normal, [])

  const unbound = createTaskMentionSource(deps({ binding: null }))
  assert.deepEqual(await unbound.candidates({ sessionId: 'session-commander' }, { query: '' }), [])

  const aborted = new AbortController()
  aborted.abort()
  assert.deepEqual(await source.candidates({ sessionId: 'session-commander' }, { query: '', signal: aborted.signal }), [])
})

test('a pick returns the title + id reference with a trailing space', () => {
  const source = createTaskMentionSource(deps())
  assert.deepEqual(source.onPick({
    candidate: { name: '实现足球实验调优平台P0', value: '实现足球实验调优平台P0 task_a' },
    session: { sessionId: 'session-commander' },
  }), { text: '实现足球实验调优平台P0 task_a ' })
})

test('an information row leaves the draft untouched', () => {
  const source = createTaskMentionSource(deps({ tasks: [] }))
  assert.equal(source.onPick({
    candidate: { name: 'at.tasksEmpty' },
    session: { sessionId: 'session-commander' },
  }), undefined)
})

/** Minimal fake Cordis context whose dynamic inject resolves the fake service. */
function fakeContext(inputTriggers: { registerSource(source: InputTriggerSource): () => void } | undefined): ClientContext {
  const ctx: ClientContext = {
    slots: {
      inject: () => () => {},
      register: () => () => {},
    },
    effect(callback) { const dispose = callback(); if (typeof dispose === 'function') dispose() },
    get: () => undefined,
    inject(_deps, callback) {
      callback({
        ...ctx,
        ...(inputTriggers === undefined ? {} : { inputTriggers }),
      })
    },
  }
  return ctx
}

test('install resolves inputTriggers late and registers the task source', () => {
  const registered: InputTriggerSource[] = []
  const ctx = fakeContext({ registerSource(source) { registered.push(source); return () => {} } })
  assert.equal(installTaskMention(ctx, deps()), true)
  assert.equal(registered.length, 1)
  assert.equal(registered[0]?.name, TASK_MENTION_SOURCE)
  assert.equal(registered[0]?.trigger, TASK_MENTION_TRIGGER)
})

test('install never throws when the service or ctx.inject is missing', () => {
  const ctx = fakeContext(undefined)
  assert.equal(installTaskMention(ctx, deps()), true)

  const noInject: ClientContext = {
    slots: { inject: () => () => {}, register: () => () => {} },
    effect: () => {},
  }
  assert.equal(installTaskMention(noInject, deps()), false)
})
