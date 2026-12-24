// 待验收卡「结论标签」Host 投影 + Client 纯函数契约（2026-12-24 用户拍板 C 方案）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { isReportSummary, isTaskRecord, type ConclusionTag, type ReportSummary, type TaskRecord } from '../../src/host/schema.ts'
import { buildTaskView } from '../../src/host/api/state.ts'
import { CONCLUSION_TAG_LIMIT, conclusionTagsOf, conclusionVerdictOf } from '../../src/client/conclusion-tags.ts'

const tag = (text: string, tone: ConclusionTag['tone'] = 'neutral'): ConclusionTag => ({ text, tone })

const baseTask = (overrides: Partial<TaskRecord> = {}): TaskRecord => ({
  v: 1,
  id: 'task_concl',
  title: '结论标签',
  goal: 'goal',
  status: 'review',
  workspaceId: 'ws-a',
  priority: 'normal',
  commandId: '',
  assignments: [],
  acceptance: [],
  timeline: [{ at: 1, type: 'created', text: 'created' }],
  version: 1,
  createdAt: 1,
  updatedAt: 1,
  lastActivityAt: 1,
  ...overrides,
})

test('isReportSummary：旧 shape 仍通过；conclusionTags 可选、≤5 条、每条 text 1–16 字 + 四档 tone', () => {
  assert.equal(isReportSummary({ text: '旧报告', at: 1, round: 1 }), true)
  assert.equal(isReportSummary({ text: '报告', at: 1, round: 1, conclusionTags: [] }), true)
  const five = ['一', '二', '三', '四', '五'].map(t => tag(t, 'positive'))
  assert.equal(isReportSummary({ text: '报告', at: 1, conclusionTags: five }), true)
  assert.equal(isReportSummary({ text: '报告', at: 1, conclusionTags: [...five, tag('六')] }), false, '>5 条应被 schema 拒绝')
  assert.equal(isReportSummary({ text: '报告', at: 1, conclusionTags: [tag('字'.repeat(16))] }), true)
  assert.equal(isReportSummary({ text: '报告', at: 1, conclusionTags: [tag('字'.repeat(17))] }), false, '>16 字应被 schema 拒绝')
  assert.equal(isReportSummary({ text: '报告', at: 1, conclusionTags: [{ text: 'x', tone: 'urgent' }] }), false)
  assert.equal(isReportSummary({ text: '报告', at: 1, conclusionTags: [{ text: '', tone: 'neutral' }] }), false)
  assert.equal(isReportSummary({ text: '报告', at: 1, conclusionTags: 'x' }), false)
})

test('isTaskRecord：带 reportSummary.conclusionTags 的新记录与没有该字段的旧记录都通过', () => {
  const legacy = baseTask()
  assert.equal(isTaskRecord(legacy), true)
  const tagged = baseTask({
    reportSummary: { text: '新报告', at: 5, round: 1, conclusionTags: [tag('美东未上架', 'risk'), tag('仅北京/新加坡')] },
    reportOutcome: 'delivered',
    acceptance: [{ id: 'acc_1', text: 'A', evidence: 'e', source: 'commander', state: 'evidence_present' }],
  })
  assert.equal(isTaskRecord(tagged), true)
})

test('buildTaskView：把 reportSummary.conclusionTags 与 reportOutcome 投影进快照行；旧记录不带字段', () => {
  const legacy = buildTaskView(baseTask())
  assert.equal('conclusionTags' in legacy, false)
  assert.equal('reportOutcome' in legacy, false)

  const tags = [tag('美东未上架', 'risk'), tag('仅北京/新加坡')]
  const view = buildTaskView(baseTask({
    reportSummary: { text: '报告', at: 5, round: 1, conclusionTags: tags },
    reportOutcome: 'partial',
    acceptance: [{ id: 'acc_1', text: 'A', evidence: 'e', source: 'commander', state: 'evidence_present' }],
  }))
  assert.deepEqual(view.conclusionTags, tags)
  assert.equal(view.reportOutcome, 'partial')
  // 旧字段不回退：reportSummary 原文仍只在详情里（快照不带文本）。
  assert.equal('reportSummary' in view, false)
})

test('conclusionVerdictOf：待报 > 无验收项 > 缺证据 > 部分交付 > 证据齐', () => {
  const pending = conclusionVerdictOf({ reportPending: { since: 1 }, acceptanceCount: 5, evidenceInsufficientCount: 2, reportOutcome: 'partial' })
  assert.equal(pending.key, 'pending')
  assert.equal(pending.tone, 'pending')
  assert.equal(pending.shortKey, 'board.conclusion.verdict.pendingShort')

  const empty = conclusionVerdictOf({ acceptanceCount: 0, evidenceInsufficientCount: 0 })
  assert.equal(empty.key, 'empty')
  assert.equal(empty.tone, 'neutral')

  const gap = conclusionVerdictOf({ acceptanceCount: 5, evidenceInsufficientCount: 2, reportOutcome: 'partial' })
  assert.equal(gap.key, 'gap')
  assert.equal(gap.tone, 'risk')
  assert.deepEqual(gap.vars, { n: '2', total: '5' })

  const partial = conclusionVerdictOf({ acceptanceCount: 5, evidenceInsufficientCount: 0, reportOutcome: 'partial' })
  assert.equal(partial.key, 'partial')
  assert.equal(partial.tone, 'warn')

  const ok = conclusionVerdictOf({ acceptanceCount: 5, evidenceInsufficientCount: 0, reportOutcome: 'delivered' })
  assert.equal(ok.key, 'ok')
  assert.equal(ok.tone, 'positive')
  assert.deepEqual(ok.vars, { total: '5' })
  // 旧 Host 没有 reportOutcome：只要证据齐就落 ok（不误报 partial）。
  assert.equal(conclusionVerdictOf({ acceptanceCount: 5, evidenceInsufficientCount: 0 }).key, 'ok')
})

test('conclusionTagsOf：缺字段 → []；最多 5 个；非法 tone 兜底 neutral；空文本/畸形项跳过', () => {
  assert.deepEqual(conclusionTagsOf({}), [])
  const six = ['一', '二', '三', '四', '五', '六'].map(t => tag(t, 'warn'))
  assert.deepEqual(conclusionTagsOf({ conclusionTags: six }).map(t => t.text), ['一', '二', '三', '四', '五'])
  assert.equal(CONCLUSION_TAG_LIMIT, 5)
  const messy = [
    tag('  美东未上架  ', 'risk'),
    { text: '坏 tone', tone: 'nope' },
    { text: '' },
    null,
    tag('仅北京/新加坡'),
  ] as unknown as ConclusionTag[]
  assert.deepEqual(conclusionTagsOf({ conclusionTags: messy }), [
    { text: '美东未上架', tone: 'risk' },
    { text: '坏 tone', tone: 'neutral' },
    { text: '仅北京/新加坡', tone: 'neutral' },
  ])
})

test('报告里没有 conclusionTags 的旧 ReportSummary 仍可读（不要求回填）', () => {
  const legacySummary: ReportSummary = { text: '旧摘要', at: 1 }
  assert.equal(legacySummary.conclusionTags, undefined)
  assert.equal(isReportSummary(legacySummary), true)
})
