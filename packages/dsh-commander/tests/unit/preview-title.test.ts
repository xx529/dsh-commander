import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PREVIEW_TITLE_OBJECT_MAX,
  buildInjectionPreviewTitle,
  buildTaskStatusPreviewTitle,
  previewSubject,
  shortTaskId,
  statusTransitionLabel,
  truncatePreviewTitle,
} from '../../src/host/session/preview-title.ts'
import { buildContextMessage } from '../../src/host/session/deliver.ts'

test('truncatePreviewTitle keeps code points and adds one ellipsis', () => {
  assert.equal(truncatePreviewTitle('短标题', 10), '短标题')
  const long = '一'.repeat(PREVIEW_TITLE_OBJECT_MAX + 12)
  const cut = truncatePreviewTitle(long)
  assert.equal(Array.from(cut).length, PREVIEW_TITLE_OBJECT_MAX)
  assert.ok(cut.endsWith('…'))
  // 代理对不能被切成半个：5 个 emoji、4 个码点上限 → 3 个 emoji + 省略号。
  assert.equal(truncatePreviewTitle('😀😀😀😀😀', 4), '😀😀😀…')
  // 任务标题里的换行/连续空白不能把卡片撑成多行。
  assert.equal(truncatePreviewTitle('  第一行\n第二行\t  结束  '), '第一行 第二行 结束')
})

test('previewSubject prefers the task title, then the short id, then empty', () => {
  assert.equal(previewSubject({ title: '优化登录重试', id: 'task_1234567890' }), '优化登录重试')
  assert.equal(previewSubject({ title: '  ', id: 'task_1234567890' }), '#567890')
  assert.equal(shortTaskId('task_mxiojodt15ff63'), '#15ff63')
  assert.equal(shortTaskId(''), '')
  assert.equal(previewSubject(undefined), '')
})

test('buildInjectionPreviewTitle uses one label table and fixed separators', () => {
  assert.equal(buildInjectionPreviewTitle('task-continue', { title: '优化登录重试' }), '任务续派 · 优化登录重试')
  assert.equal(buildInjectionPreviewTitle('task-unblocked', { title: '数据导出联调' }), '依赖解锁 · 数据导出联调')
  assert.equal(buildInjectionPreviewTitle('task-handoff', { title: '需求文档 v6' }), '上游交接 · 需求文档 v6')
  assert.equal(buildInjectionPreviewTitle('task-upstream-reopened', { title: '下游验收' }), '上游返工 · 下游验收')
  assert.equal(buildInjectionPreviewTitle('task-dependency-blocked', { title: '下游任务' }), '依赖取消 · 下游任务')
  assert.equal(buildInjectionPreviewTitle('session-reply', { title: '登录重试' }), '工作会话回报 · 登录重试')
  assert.equal(buildInjectionPreviewTitle('dispatch-confirm', { title: '登录重试' }, ' · 第2轮'), '确认卡 · 登录重试 · 第2轮')
  assert.equal(buildInjectionPreviewTitle('commander-handoff', { title: '第36任' }), '轮换简报 · 第36任')
  assert.equal(buildInjectionPreviewTitle('task-continue', { id: 'task_abcdef123456' }), '任务续派 · #123456')
  assert.equal(buildInjectionPreviewTitle('task-continue', undefined), '任务续派')
})

test('status titles use readable Chinese transitions and count the merged entries', () => {
  assert.equal(statusTransitionLabel('review', 'done'), '待验收→已验收')
  assert.equal(
    buildTaskStatusPreviewTitle([{ taskId: 't1', title: '权限配置', from: 'review', to: 'done' }]),
    '看板状态 · 权限配置 待验收→已验收',
  )
  assert.equal(
    buildTaskStatusPreviewTitle([
      { taskId: 't1', title: '权限配置', from: 'review', to: 'done' },
      { taskId: 't2', title: '任务二', from: 'running', to: 'cancelled' },
    ]),
    '看板状态 · 权限配置 待验收→已验收 等2项',
  )
  assert.equal(
    buildTaskStatusPreviewTitle([{ taskId: 'task_abcdef123456', from: 'blocked', to: 'cancelled' }]),
    '看板状态 · #123456 受阻→已取消',
  )
  // 有 at 时与注入正文同序：最早的一条做对象，即使调用方传入顺序不同。
  assert.equal(
    buildTaskStatusPreviewTitle([
      { taskId: 't2', title: '后发生', at: 200, from: 'running', to: 'cancelled' },
      { taskId: 't1', title: '先发生', at: 100, from: 'review', to: 'done' },
    ]),
    '看板状态 · 先发生 待验收→已验收 等2项',
  )
})

test('context source persists previewTitle and keeps it out of metadata overrides', () => {
  const message = buildContextMessage('正文', {
    kind: 'commander-task-continue',
    previewTitle: '任务续派 · 优化登录重试',
  })
  assert.equal(message.source['previewTitle'], '任务续派 · 优化登录重试')

  const protectedTitle = buildContextMessage('正文', {
    kind: 'commander-task-continue',
    previewTitle: '任务续派 · 真正的标题',
    metadata: { previewTitle: 'metadata 不能覆盖' },
  })
  assert.equal(protectedTitle.source['previewTitle'], '任务续派 · 真正的标题')

  const omitted = buildContextMessage('正文', { kind: 'commander-task-continue', previewTitle: '   ' })
  assert.equal('previewTitle' in omitted.source, false)
})
