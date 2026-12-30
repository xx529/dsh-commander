import test from 'node:test'
import assert from 'node:assert/strict'
import {
  INJECTION_PREVIEW_LABELS,
  PREVIEW_TITLE_OBJECT_MAX,
  buildInjectionPreviewTitle,
  buildRecoveryExhaustedPreviewTitle,
  buildSessionStoppedPreviewTitle,
  buildTaskDependenciesPreviewTitle,
  buildTaskPausedPreviewTitle,
  buildTaskReplyPreviewTitle,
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
  assert.equal(INJECTION_PREVIEW_LABELS['session-reply'], '任务回报')
  assert.equal(buildInjectionPreviewTitle('dispatch-confirm', { title: '登录重试' }, '', 2), '确认卡 · 登录重试 · 第 2 轮')
  assert.equal(buildInjectionPreviewTitle('dispatch-confirm', undefined, '', 2), '确认卡 · 第 2 轮')
  assert.equal(buildInjectionPreviewTitle('dispatch-timeout', { title: '登录重试' }, '', 6), '确认超时 · 登录重试 · 第 6 轮')
  assert.equal(buildInjectionPreviewTitle('commander-handoff', { title: '第36任' }), '轮换简报 · 第36任')
  assert.equal(buildInjectionPreviewTitle('task-continue', { id: 'task_abcdef123456' }), '任务续派 · #123456')
  assert.equal(buildInjectionPreviewTitle('task-continue', undefined), '任务续派')
})

test('every injection kind follows the shared 类型 · 任务名 · 第 N 轮 template', () => {
  const object = { title: '任务名' }
  const expected: Record<string, string> = {
    'task-continue': '任务续派 · 任务名',
    'task-comment': '任务评论 · 任务名',
    'task-unblocked': '依赖解锁 · 任务名',
    'task-handoff': '上游交接 · 任务名',
    'task-upstream-reopened': '上游返工 · 任务名',
    'task-dependency-blocked': '依赖取消 · 任务名',
    'task-upstream-blocked': '上游受阻 · 任务名',
    'task-dependencies-changed': '依赖变更 · 任务名',
    'task-status': '看板状态 · 任务名',
    'dispatch-confirm': '确认卡 · 任务名',
    'dispatch-timeout': '确认超时 · 任务名',
    'session-reply': '任务回报 · 任务名',
    'task-session-stopped': '工作会话停止 · 任务名',
    'task-auto-continue-exhausted': '自动继续未接管 · 任务名',
    'task-paused': '任务暂停 · 任务名',
    'commander-handoff': '轮换简报 · 任务名',
    'board-edit': '看板改动 · 任务名',
    steer: '补充指令 · 任务名',
    'rotation-redirect': '换任转投 · 任务名',
    'rotation-notice': '换任提醒 · 任务名',
  }
  assert.deepEqual(Object.keys(expected).sort(), Object.keys(INJECTION_PREVIEW_LABELS).sort())
  for (const [kind, title] of Object.entries(expected)) {
    assert.equal(buildInjectionPreviewTitle(kind as keyof typeof INJECTION_PREVIEW_LABELS, object), title)
  }
  // 所有带轮次的标题都把轮次放在任务名之后的末尾。
  const roundTitles = [
    buildInjectionPreviewTitle('dispatch-confirm', object, '', 6),
    buildInjectionPreviewTitle('dispatch-timeout', object, '', 7),
    buildTaskReplyPreviewTitle(object, 7),
    buildSessionStoppedPreviewTitle(object, 3),
    buildRecoveryExhaustedPreviewTitle(object, 5),
    buildTaskPausedPreviewTitle(object, 2),
    buildTaskDependenciesPreviewTitle([{ taskId: 't1', title: '任务名', at: 1, round: 4 }]),
  ]
  assert.deepEqual(roundTitles, [
    '确认卡 · 任务名 · 第 6 轮',
    '确认超时 · 任务名 · 第 7 轮',
    '任务回报 · 任务名 · 第 7 轮',
    '工作会话停止 · 任务名 · 第 3 轮',
    '自动继续未接管 · 任务名 · 第 5 轮',
    '任务暂停 · 任务名 · 第 2 轮',
    '依赖变更 · 任务名 · 第 4 轮',
  ])
})

test('task reply titles put the round at the end after the task title', () => {
  assert.equal(buildTaskReplyPreviewTitle({ title: '优化登录重试' }, 1), '任务回报 · 优化登录重试 · 第 1 轮')
  assert.equal(buildTaskReplyPreviewTitle({ title: '优化登录重试' }, 2), '任务回报 · 优化登录重试 · 第 2 轮')
  assert.equal(buildTaskReplyPreviewTitle({ id: 'task_abcdef123456' }, 3), '任务回报 · #123456 · 第 3 轮')
  assert.equal(buildTaskReplyPreviewTitle(undefined, 1), '任务回报 · 第 1 轮')
  // 缺省 / 非法轮次按第 1 轮，不能出现「第 undefined 轮」。
  assert.equal(buildTaskReplyPreviewTitle({ title: 'x' }, undefined), '任务回报 · x · 第 1 轮')
  assert.equal(buildTaskReplyPreviewTitle({ title: 'x' }, Number.NaN), '任务回报 · x · 第 1 轮')
  // 长标题仍按 40 码点截断，轮次在末尾不参与截断。
  const long = buildTaskReplyPreviewTitle({ title: '长'.repeat(50) }, 2)
  assert.equal(long, `任务回报 · ${'长'.repeat(39)}… · 第 2 轮`)
  assert.equal(Array.from(long.split(' · ')[1] ?? '').length, 40)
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

test('session-stopped titles reuse the same round/object layout as task replies', () => {
  assert.equal(INJECTION_PREVIEW_LABELS['task-session-stopped'], '工作会话停止')
  assert.equal(buildSessionStoppedPreviewTitle({ title: '导入修复' }, 1), '工作会话停止 · 导入修复 · 第 1 轮')
  assert.equal(buildSessionStoppedPreviewTitle({ title: '导入修复' }, 3), '工作会话停止 · 导入修复 · 第 3 轮')
  assert.equal(buildSessionStoppedPreviewTitle({ id: 'task_abcdef123456' }, undefined), '工作会话停止 · #123456 · 第 1 轮')
  assert.equal(buildSessionStoppedPreviewTitle(undefined, 2), '工作会话停止 · 第 2 轮')
})

test('task-paused titles use the same round/object layout', () => {
  assert.equal(INJECTION_PREVIEW_LABELS['task-paused'], '任务暂停')
  assert.equal(buildTaskPausedPreviewTitle({ title: '权限配置' }, 1), '任务暂停 · 权限配置 · 第 1 轮')
  assert.equal(buildTaskPausedPreviewTitle({ title: '权限配置' }, 2), '任务暂停 · 权限配置 · 第 2 轮')
  assert.equal(buildTaskPausedPreviewTitle({ id: 'task_abcdef123456' }, undefined), '任务暂停 · #123456 · 第 1 轮')
  assert.equal(buildTaskPausedPreviewTitle(undefined, 3), '任务暂停 · 第 3 轮')
})

test('dependency-changed titles use 类型 · 任务名 · 第 N 轮, single and merged', () => {
  assert.equal(INJECTION_PREVIEW_LABELS['task-dependencies-changed'], '依赖变更')
  assert.equal(
    buildTaskDependenciesPreviewTitle([{ taskId: 't1', title: '权限配置' }]),
    '依赖变更 · 权限配置 · 第 1 轮',
  )
  assert.equal(
    buildTaskDependenciesPreviewTitle([{ taskId: 'task_abcdef123456', round: 2, at: 100 }]),
    '依赖变更 · #123456 · 第 2 轮',
  )
  assert.equal(
    buildTaskDependenciesPreviewTitle([
      { taskId: 't2', title: '后发生', at: 200, round: 5 },
      { taskId: 't1', title: '先发生', at: 100, round: 1 },
    ]),
    '依赖变更 · 先发生 等2项 · 第 1 轮',
  )
  assert.equal(buildTaskDependenciesPreviewTitle([]), '依赖变更')
})
