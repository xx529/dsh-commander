// 依赖提醒：backfill 只提醒有 dependsOn 的 ready 任务；投递成功写 dependencyNotifiedAt。
// 交接说明解耦（2026-12-09）：acceptNote/reportSummary 汇总进 [task-unblocked]；
// 已开工（queued/running/blocked/review）的未终结后继收到 [task-handoff] 补投，不要求派发、不改状态。
import test from 'node:test'
import assert from 'node:assert/strict'
import type { TaskRecord } from '../../src/host/schema.ts'
import { createStores } from '../../src/host/store/index.ts'
import { commanderDomainSpec } from '../../src/host/domain.ts'
import { createFakeStorageDomain } from '../fakes/fakes.ts'
import { buildHandoffText, buildUnblockedText, collectHandoffNotes, createDependencyNotifier } from '../../src/host/tasks/notifications.ts'

function task(id: string, overrides: Partial<TaskRecord> = {}): TaskRecord {
  return {
    v: 1, id, title: id, goal: id, status: 'draft', workspaceId: 'ws', priority: 'normal', commandId: '',
    assignments: [], acceptance: [], timeline: [{ at: 1, type: 'created', text: 'created' }],
    version: 1, createdAt: 1, updatedAt: 1, lastActivityAt: 1, ...overrides,
  }
}

async function notifierFor(stores: ReturnType<typeof createStores>, delivered: Array<{ text: string; requestId: string; kind: string; previewTitle?: string }>, now = 500) {
  const notifier = createDependencyNotifier({
    stores,
    deliverer: {
      deliverContextMessage: async (text: string, requestId: string, options: { kind: string; previewTitle?: string }) => {
        delivered.push({ text, requestId, kind: options.kind, ...(options.previewTitle !== undefined ? { previewTitle: options.previewTitle } : {}) })
        return { accepted: true, queued: false, busy: false, sessionId: 's' }
      },
    } as never,
    now: () => now,
  })
  return notifier
}

test('backfill does not notify plain tasks without dependencies; ready dependent gets one notice and a timestamp', async () => {
  const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  await stores.tasks.put(task('task_a', { status: 'done' }))
  await stores.tasks.put(task('task_b', { dependsOn: ['task_a'], updatedAt: 2 }))
  await stores.tasks.put(task('task_plain'))
  const delivered: Array<{ text: string; requestId: string; kind: string; previewTitle?: string }> = []
  const notifier = await notifierFor(stores, delivered)
  await notifier.backfill()
  assert.equal(delivered.length, 1)
  assert.match(delivered[0]?.text ?? '', /\[task-unblocked\] taskId=task_b/)
  // backfill 没有单一上游：对象取第一条依赖标题（比下游标题更贴近「解锁」的原因）。
  assert.equal(delivered[0]?.previewTitle, '依赖解锁 · task_a')
  assert.equal(stores.tasks.get('task_b')?.dependencyNotifiedAt, 500)
  assert.equal(stores.tasks.get('task_plain')?.dependencyNotifiedAt, undefined)
  // 已提醒过：再次 backfill 不重复
  await notifier.backfill()
  assert.equal(delivered.length, 1)
  notifier.dispose()
})

test('collectHandoffNotes prefers acceptNote per upstream and falls back to reportSummary', () => {
  const upstreamA = task('task_a', { status: 'done', acceptNote: { text: '采用方案 B', at: 9 } })
  const upstreamB = task('task_b', { status: 'done', reportSummary: { text: '接口保持兼容', at: 7 } })
  const upstreamC = task('task_c', { status: 'done' })
  const dependent = task('task_d', { dependsOn: ['task_a', 'task_b', 'task_c'] })
  const lookup = (id: string): TaskRecord | undefined => [upstreamA, upstreamB, upstreamC].find((row) => row.id === id)
  const notes = collectHandoffNotes(dependent, lookup)
  assert.deepEqual(notes.map((note) => [note.taskId, note.source, note.text]), [
    ['task_a', 'accept', '采用方案 B'],
    ['task_b', 'report', '接口保持兼容'],
  ])
  // acceptNote 优先：同一上游两者都有时只取验收说明
  const both = task('task_both', {
    status: 'done',
    acceptNote: { text: '人验收说明', at: 11 },
    reportSummary: { text: '报告结论', at: 10 },
  })
  const onlyBoth = collectHandoffNotes(task('task_e', { dependsOn: ['task_both'] }), () => both)
  assert.equal(onlyBoth.length, 1)
  assert.equal(onlyBoth[0]?.text, '人验收说明')
})

test('buildUnblockedText carries handoff notes from every upstream (fan-in supplement)', () => {
  const accepted = task('task_a', { status: 'done', acceptNote: { text: '采用方案 B，接口保持兼容', at: 9 } })
  const reported = task('task_b', { status: 'done', reportSummary: { text: '上线顺序先迁移再切流量', at: 7 } })
  const dependent = task('task_c', { dependsOn: ['task_a', 'task_b'] })
  const lookup = (id: string): TaskRecord | undefined => (id === 'task_a' ? accepted : id === 'task_b' ? reported : undefined)
  const text = buildUnblockedText(dependent, lookup, 'accept')
  assert.match(text, /\[task-unblocked\] taskId=task_c/)
  assert.match(text, /采用方案 B，接口保持兼容/)
  assert.match(text, /上线顺序先迁移再切流量/)
  assert.match(text, /交接说明/)
})

test('afterHandoff: ready dependents get [task-unblocked]; running dependents get a [task-handoff] supplement', async () => {
  const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  await stores.tasks.put(task('task_a', { status: 'review', acceptNote: { text: '下游必须沿用 v2 API', at: 7 } }))
  await stores.tasks.put(task('task_b', { dependsOn: ['task_a'], updatedAt: 2 }))
  await stores.tasks.put(task('task_c', { dependsOn: ['task_a'], status: 'running', updatedAt: 3, primarySessionId: 's-work' }))
  const delivered: Array<{ text: string; requestId: string; kind: string; previewTitle?: string }> = []
  const notifier = await notifierFor(stores, delivered, 800)
  // accept 时任务先变 done，再触发交接投递。
  await stores.tasks.update('task_a', (current) => ({ ...current, status: 'done' }))
  await notifier.afterHandoff('task_a', 'accept')
  assert.equal(delivered.length, 2)
  const unblocked = delivered.find((item) => item.kind === 'commander-task-unblocked')
  const handoff = delivered.find((item) => item.kind === 'commander-task-handoff')
  assert.match(unblocked?.text ?? '', /\[task-unblocked\] taskId=task_b/)
  assert.match(unblocked?.text ?? '', /下游必须沿用 v2 API/)
  // 依赖解锁/上游交接的对象是触发这次投递的上游任务标题。
  assert.equal(unblocked?.previewTitle, '依赖解锁 · task_a')
  assert.match(handoff?.text ?? '', /\[task-handoff\] taskId=task_c status=running/)
  assert.match(handoff?.text ?? '', /下游必须沿用 v2 API/)
  assert.equal(handoff?.previewTitle, '上游交接 · task_a')
  assert.match(handoff?.text ?? '', /不要重复派发/)
  // [task-unblocked] 只标可派发任务；已开工任务不写 dependencyNotifiedAt。
  assert.equal(stores.tasks.get('task_b')?.dependencyNotifiedAt, 800)
  assert.equal(stores.tasks.get('task_c')?.dependencyNotifiedAt, undefined)
  assert.equal(stores.tasks.get('task_c')?.status, 'running')
  notifier.dispose()
})

test('afterHandoff supplement is idempotent; a later upstream accept adds only the new note', async () => {
  const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  await stores.tasks.put(task('task_a', { status: 'done', acceptNote: { text: 'A 的交接', at: 7 } }))
  await stores.tasks.put(task('task_b', { status: 'review', acceptNote: { text: 'B 的交接', at: 8 } }))
  await stores.tasks.put(task('task_c', { dependsOn: ['task_a', 'task_b'], status: 'running', updatedAt: 2, primarySessionId: 's-work' }))
  const delivered: Array<{ text: string; requestId: string; kind: string; previewTitle?: string }> = []
  const notifier = await notifierFor(stores, delivered)
  await stores.tasks.update('task_b', (current) => ({ ...current, status: 'done' }))
  await notifier.afterHandoff('task_b', 'accept')
  const handoffs = () => delivered.filter((item) => item.kind === 'commander-task-handoff')
  assert.equal(handoffs().length, 1)
  assert.match(handoffs()[0]?.text ?? '', /A 的交接/)
  assert.match(handoffs()[0]?.text ?? '', /B 的交接/)
  await notifier.afterHandoff('task_b', 'accept')
  assert.equal(handoffs().length, 1, 'repeat afterHandoff must not resend the same notes')
  // 上游 A 再次验收（新轮次 → 新 acceptNote）只补投新增说明
  await stores.tasks.update('task_a', (current) => ({ ...current, acceptNote: { text: 'A 的补充交接', at: 9, round: 2 } }))
  await notifier.afterHandoff('task_a', 'accept')
  assert.equal(handoffs().length, 2)
  assert.match(handoffs()[1]?.text ?? '', /A 的补充交接/)
  assert.equal(handoffs()[1]?.text.includes('B 的交接'), false)
  notifier.dispose()
})

test('afterHandoff(report) uses reportSummary as the earlier fallback and never unblocks a draft dependent', async () => {
  const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  await stores.tasks.put(task('task_a', { status: 'review', reportSummary: { text: '报告：迁移完成', at: 6 } }))
  await stores.tasks.put(task('task_b', { dependsOn: ['task_a'], status: 'draft', updatedAt: 2 }))
  await stores.tasks.put(task('task_c', { dependsOn: ['task_a'], status: 'running', updatedAt: 3, primarySessionId: 's-work' }))
  const delivered: Array<{ text: string; requestId: string; kind: string; previewTitle?: string }> = []
  const notifier = await notifierFor(stores, delivered)
  await notifier.afterHandoff('task_a', 'report')
  // report 尚未满足 done 门控：draft 后继不发 [task-unblocked]；已开工下游补投报告结论。
  assert.equal(delivered.filter((item) => item.kind === 'commander-task-unblocked').length, 0)
  const handoff = delivered.find((item) => item.kind === 'commander-task-handoff')
  assert.match(handoff?.text ?? '', /报告：迁移完成/)
  assert.match(handoff?.text ?? '', /报告先到，尚未验收/)
  notifier.dispose()
})

test('buildHandoffText keeps the supplement wording free of dispatch instructions', () => {
  const notes = [{ taskId: 'task_a', title: 'A', source: 'accept' as const, text: '沿用 v2', at: 1 }]
  const text = buildHandoffText(task('task_b', { dependsOn: ['task_a'], status: 'review' }), notes)
  assert.match(text, /\[task-handoff\] taskId=task_b status=review/)
  assert.match(text, /沿用 v2/)
  assert.equal(text.includes('commander_task_dispatch'), false)
})

test('F1: 报告兜底文案区分上游 done（人验收未留说明）与 review（尚未验收）', () => {
  const doneUp = task('up_done', { status: 'done', reportSummary: { text: '结论', at: 1 } })
  const reviewUp = task('up_review', { status: 'review', reportSummary: { text: '结论', at: 1 } })
  const down = task('down', { status: 'running', dependsOn: ['up_done', 'up_review'] })
  const lookup = (id: string) => [doneUp, reviewUp].find((row) => row.id === id)
  const text = buildHandoffText(down, collectHandoffNotes(down, lookup))
  assert.match(text, /上游「up_done」.*（人验收未留说明，沿用报告结论）/)
  assert.match(text, /上游「up_review」.*（报告先到，尚未验收）/)
  assert.doesNotMatch(text, /up_done.*尚未验收/)
})

test('F4: handoffSeen 持久化——新 notifier（模拟 Host 重启）不重复补投', async () => {
  const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  await stores.tasks.put(task('up', { status: 'done', acceptNote: { text: '交接', at: 1 } }))
  await stores.tasks.put(task('down', { status: 'running', dependsOn: ['up'] }))
  const delivered: Array<{ text: string; requestId: string; kind: string; previewTitle?: string }> = []
  const first = await notifierFor(stores, delivered)
  await first.afterHandoff('up', 'accept')
  assert.equal(delivered.filter((item) => item.kind === 'commander-task-handoff').length, 1)
  const seen = stores.tasks.get('down')?.handoffSeen ?? []
  assert.equal(seen.length, 1)
  first.dispose()
  const second = await notifierFor(stores, delivered)
  await second.afterHandoff('up', 'accept')
  assert.equal(delivered.filter((item) => item.kind === 'commander-task-handoff').length, 1)
  second.dispose()
})

test('report 档：delivered 解锁下游；done 档不因 report 解锁', async () => {
  const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  await stores.tasks.put(task('up', { status: 'review', reportOutcome: 'delivered', reportSummary: { text: '结论', at: 1 } }))
  await stores.tasks.put(task('down_report', { dependsOn: ['up'], unlock: { up: 'report' }, updatedAt: 2 }))
  await stores.tasks.put(task('down_done', { dependsOn: ['up'], updatedAt: 3 }))
  const delivered: Array<{ text: string; requestId: string; kind: string; previewTitle?: string }> = []
  const notifier = await notifierFor(stores, delivered)
  await notifier.afterHandoff('up', 'report')
  const unblocked = delivered.filter((item) => item.text.includes('[task-unblocked]'))
  assert.equal(unblocked.length, 1)
  assert.match(unblocked[0]?.text ?? '', /taskId=down_report/)
  assert.match(unblocked[0]?.text ?? '', /报告档/)
  notifier.dispose()
})

test('afterUpstreamReopened：已开工下游收 [task-upstream-reopened] 并清 notifiedAt；draft 下游清 notifiedAt 回到等待', async () => {
  const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  await stores.tasks.put(task('up', { status: 'queued' }))
  await stores.tasks.put(task('down', { status: 'running', dependsOn: ['up'], dependencyNotifiedAt: 100 }))
  await stores.tasks.put(task('waiting', { status: 'draft', dependsOn: ['up'], dependencyNotifiedAt: 90 }))
  const delivered: Array<{ text: string; requestId: string; kind: string; previewTitle?: string }> = []
  const notifier = await notifierFor(stores, delivered)
  await notifier.afterUpstreamReopened('up')
  assert.equal(delivered.filter((item) => item.text.includes('[task-upstream-reopened]')).length, 1)
  assert.match(delivered[0]?.text ?? '', /taskId=down/)
  assert.match(delivered[0]?.text ?? '', /返工\/续派或回收站恢复/)
  assert.equal(stores.tasks.get('down')?.dependencyNotifiedAt, undefined)
  // draft 下游未开工，不投 upstream-reopened；只清提醒去重并等待上游再次放行。
  assert.equal(stores.tasks.get('waiting')?.dependencyNotifiedAt, undefined)
  assert.equal(stores.tasks.get('waiting')?.status, 'draft')
  assert.equal(delivered.some((item) => item.text.includes('taskId=waiting')), false)
  notifier.dispose()
})

test('afterGateChanged：放宽后重新入队并投 [task-unblocked]', async () => {
  const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  await stores.tasks.put(task('up', { status: 'review', reportOutcome: 'delivered', reportSummary: { text: '结论', at: 1 } }))
  await stores.tasks.put(task('down', { dependsOn: ['up'], unlock: { up: 'report' }, dependencyNotifiedAt: 100, updatedAt: 2 }))
  const delivered: Array<{ text: string; requestId: string; kind: string; previewTitle?: string }> = []
  const notifier = await notifierFor(stores, delivered)
  await notifier.afterGateChanged('down')
  assert.equal(delivered.filter((item) => item.text.includes('[task-unblocked]')).length, 1)
  assert.notEqual(stores.tasks.get('down')?.dependencyNotifiedAt, undefined)
  notifier.dispose()
})

test('cancelled 上游：afterDependencyInvalidated 投 [task-unblocked] 并注明上游已取消', async () => {
  const stores = createStores(await createFakeStorageDomain().open(commanderDomainSpec))
  await stores.tasks.put(task('up', { status: 'cancelled' }))
  await stores.tasks.put(task('down', { dependsOn: ['up'], updatedAt: 2 }))
  const delivered: Array<{ text: string; requestId: string; kind: string; previewTitle?: string }> = []
  const notifier = await notifierFor(stores, delivered)
  await notifier.afterDependencyInvalidated('up')
  assert.equal(delivered.length, 1)
  assert.match(delivered[0]?.text ?? '', /上游已取消或归档/)
  notifier.dispose()
})
