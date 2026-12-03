// 任务审计事件构造：actor/差异/依赖增删（2026-12-03 详情 timeline 补全）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildDependencyTimeline, buildEditTimeline, formatAuditValue } from '../../src/host/tasks/audit.ts'
import { isTimelineItem } from '../../src/host/schema.ts'

test('buildEditTimeline keeps changed fields only and renders before → after', () => {
  const item = buildEditTimeline({
    at: 100,
    actor: 'user',
    prefix: '用户改板',
    changes: [
      { field: 'title', before: '旧标题', after: '新标题' },
      { field: 'priority', before: 'normal', after: 'normal' },
      { field: 'capabilityNeeds', before: ['a'], after: ['a', 'b'] },
    ],
  })
  assert.equal(item.type, 'edit')
  assert.equal(item.actor, 'user')
  assert.deepEqual(item.changes?.map(change => change.field), ['title', 'capabilityNeeds'])
  assert.match(item.text, /标题「旧标题」→「新标题」/)
  assert.match(item.text, /能力项「a」→「a、b」/)
  assert.equal(isTimelineItem(item), true)
})

test('buildEditTimeline marks a no-op edit instead of inventing a diff', () => {
  const item = buildEditTimeline({ at: 1, actor: 'commander', prefix: '指挥官编辑任务', changes: [{ field: 'title', before: 'same', after: 'same' }] })
  assert.deepEqual(item.changes, [])
  assert.match(item.text, /无变化/)
})

test('buildDependencyTimeline records added/removed task ids and titles', () => {
  const item = buildDependencyTimeline({
    at: 2,
    actor: 'commander',
    prefix: '指挥官更新依赖',
    before: ['dep_a'],
    after: ['dep_b'],
    titleOf: id => id === 'dep_a' ? '旧前置' : '新前置',
  })
  assert.equal(item.type, 'set_dependencies')
  assert.deepEqual(item.deps, { added: ['dep_b'], removed: ['dep_a'] })
  assert.deepEqual(item.changes, [{ field: 'dependsOn', before: ['dep_a'], after: ['dep_b'] }])
  assert.match(item.text, /新增 新前置/)
  assert.match(item.text, /移除 旧前置/)
  assert.equal(isTimelineItem(item), true)
})

test('formatAuditValue renders progress and empty arrays readably', () => {
  assert.equal(formatAuditValue({ label: '半程', pct: 0.5 }), '半程 50%')
  assert.equal(formatAuditValue([]), '—')
  assert.equal(formatAuditValue(['a', 'b']), 'a、b')
})

test('schema accepts new audit event types and rejects unknown actors', () => {
  for (const type of ['edit', 'set_dependencies', 'block', 'recover', 'cancel'] as const) {
    assert.equal(isTimelineItem({ at: 1, type, text: 'x', actor: 'commander' }), true)
  }
  assert.equal(isTimelineItem({ at: 1, type: 'edit', text: 'x', actor: 'robot' }), false)
  assert.equal(isTimelineItem({ at: 1, type: 'edit', text: 'x', changes: [{ field: '' }] }), false)
})
