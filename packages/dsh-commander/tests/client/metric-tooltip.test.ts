/**
 * 任务卡元信息 chip 悬停浮窗内容构建器（设计 docs/design/task-card-metric-tooltips-2026-12-30 §2/§3）。
 * 7 类：duration / steps / tokens / context / agents / capability / priority；zh + en + 旧 Host 降级。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { boardCapabilityBadge, formatRoundTokens } from '../../src/client/board.ts'
import { DICTIONARIES, interpolate } from '../../src/client/locales.ts'
import {
  buildMetricTooltipContent, capabilityScopeLabel, capabilityTypeAriaLabel, capabilityTypeLabel,
  isMetricTooltipKind, metricTooltipElapsed, metricTooltipTicking, modelChipValue, modelProviderLabel, reasoningEffortLabel,
} from '../../src/client/metric-tooltip.ts'
import type { MetricTooltipSource } from '../../src/client/metric-tooltip.ts'
import type {
  CapabilityEnabledItem, TaskRoundTokenAgent, TaskRuntimeView, TaskSessionAgentView, TaskView,
} from '../../src/client/types.ts'

const zhT = (key: string, vars?: Record<string, string | number>): string => interpolate(DICTIONARIES.zh[key] ?? key, vars)
const enT = (key: string, vars?: Record<string, string | number>): string => interpolate(DICTIONARIES.en[key] ?? key, vars)

const NOW = new Date(2026, 11, 30, 16, 45, 0, 0).getTime()
const RUNTIME: TaskRuntimeView = {
  round: 3,
  startedAt: NOW - 1_385_000,
  endedAt: NOW,
  elapsedMs: 1_385_000,
  steps: 90,
  roundTokens: 38_192_989,
  roundTokensTotal: 54_210_947,
  roundTokensComplete: true,
  roundTokensSubagents: 16_017_958,
  roundTokensMissing: 0,
  contextPct: 68,
  contextUsedTokens: 87_040,
  contextWindowTokens: 128_000,
  sessionRunning: false,
  sessionLive: true,
  turnStateKnown: true,
}
const runtime = (patch: Partial<TaskRuntimeView> = {}): TaskRuntimeView => ({ ...RUNTIME, ...patch })
const build = (source: MetricTooltipSource, t = zhT, now = NOW) => buildMetricTooltipContent(source, t, now)

const IDS = {
  adk: 'a8531075-be87-4a24-8f48-12df8e08290a',
  ms: '13948d9d-6f34-4c74-be9c-0fde92db17e1',
  lang: 'f4825096-ef28-483d-8861-9d6acd53eae1',
}
const REVIEW_AGENTS: TaskSessionAgentView[] = [
  { id: IDS.adk, name: 'adk-beeai', label: '调研 ADK / official SDK / BeeAI', teammate: true, working: false, tasks: [] },
  { id: IDS.ms, name: 'ms-openai', label: '调研微软 / OpenAI Agent A2A', teammate: true, working: false, tasks: [] },
  { id: IDS.lang, name: 'lang-crew-platform', label: '调研 LangGraph / CrewAI / 平台', teammate: true, working: false, tasks: [] },
]
const BY_AGENT: TaskRoundTokenAgent[] = [
  { sessionId: IDS.lang, tokens: 9_096_261, missing: false },
  { sessionId: IDS.adk, tokens: 2_992_513, missing: false },
  { sessionId: IDS.ms, tokens: 3_929_184, missing: false },
]

/* ------------------------------- format ------------------------------- */
test('formatRoundTokens boundaries, half-up and invalid values', () => {
  assert.equal(formatRoundTokens(0), '0M')
  assert.equal(formatRoundTokens(1), '<0.01M')
  assert.equal(formatRoundTokens(9_999), '<0.01M')
  assert.equal(formatRoundTokens(10_000), '0.01M')
  assert.equal(formatRoundTokens(10_049), '0.01M')
  assert.equal(formatRoundTokens(10_050), '0.01M')
  assert.equal(formatRoundTokens(15_000), '0.02M')
  assert.equal(formatRoundTokens(350_000), '0.35M')
  assert.equal(formatRoundTokens(999_999), '1.00M')
  assert.equal(formatRoundTokens(1_000_000), '1.0M')
  assert.equal(formatRoundTokens(1_049_999), '1.0M')
  assert.equal(formatRoundTokens(1_050_000), '1.1M')
  assert.equal(formatRoundTokens(1_250_000), '1.3M')
  assert.equal(formatRoundTokens(38_192_989), '38.2M')
  assert.equal(formatRoundTokens(54_210_947), '54.2M')
  assert.equal(formatRoundTokens(999_999_999), '1000.0M')
  assert.equal(formatRoundTokens(1_000_000_000), '1.00B')
  assert.equal(formatRoundTokens(1_005_000_000), '1.01B')
  assert.equal(formatRoundTokens(1_234_567_890), '1.23B')
  assert.equal(formatRoundTokens(-1), '—')
  assert.equal(formatRoundTokens(Number.NaN), '—')
  assert.equal(formatRoundTokens(Number.POSITIVE_INFINITY), '—')
  assert.equal(formatRoundTokens(undefined), '—')
})

test('isMetricTooltipKind covers exactly the 7 hoverable chips (verdict excluded)', () => {
  for (const kind of ['duration', 'steps', 'tokens', 'context', 'agents', 'capability', 'priority']) {
    assert.equal(isMetricTooltipKind(kind), true, kind)
  }
  assert.equal(isMetricTooltipKind('verdict'), false)
  assert.equal(isMetricTooltipKind(undefined), false)
})

/* ------------------------------- duration ----------------------------- */
test('duration: frozen runtime → start/end/status rows + full duration hero (zh/en)', () => {
  const content = build({ kind: 'duration', runtime: runtime() })
  assert.ok(content)
  assert.equal(content.kind, 'duration')
  assert.equal(content.title, '运行时长')
  assert.equal(content.kicker, '第 3 轮')
  assert.equal(content.hero, '23 分 5 秒')
  assert.deepEqual(content.rows, [
    { label: '开始', value: '今日 16:21' },
    { label: '结束', value: '今日 16:45' },
    { label: '状态', value: '已冻结' },
  ])
  assert.equal(metricTooltipTicking(runtime()), false)

  const en = build({ kind: 'duration', runtime: runtime() }, enT)
  assert.ok(en)
  assert.equal(en.title, 'Elapsed')
  assert.equal(en.kicker, 'Round 3')
  assert.equal(en.hero, '23m 5s')
  assert.deepEqual(en.rows, [
    { label: 'Started', value: 'Today 16:21' },
    { label: 'Ended', value: 'Today 16:45' },
    { label: 'Status', value: 'Frozen' },
  ])
})

test('duration: ticking uses now, omits Ended row; endedAt missing + not running → Frozen', () => {
  const ticking = runtime({ endedAt: undefined, sessionRunning: true, elapsedMs: 0 })
  assert.equal(metricTooltipTicking(ticking), true)
  assert.equal(metricTooltipElapsed(ticking, NOW), 1_385_000)
  const content = build({ kind: 'duration', runtime: ticking })
  assert.ok(content)
  assert.equal(content.hero, '23 分 5 秒')
  assert.deepEqual(content.rows.map(row => row.label), ['开始', '状态'])
  assert.equal(content.rows.at(-1)?.value, '计时中')
  const later = build({ kind: 'duration', runtime: ticking }, zhT, NOW + 5_000)
  assert.ok(later)
  assert.equal(later.hero, '23 分 10 秒')

  const frozen = build({ kind: 'duration', runtime: runtime({ endedAt: undefined, sessionRunning: false, elapsedMs: 0 }) })
  assert.ok(frozen)
  assert.equal(frozen.hero, '0 秒')
  assert.deepEqual(frozen.rows.map(row => row.label), ['开始', '状态'])
  assert.equal(frozen.rows.at(-1)?.value, '已冻结')
})

test('duration: invalid startedAt omits Started row; invalid ms → 0 seconds', () => {
  const content = build({ kind: 'duration', runtime: runtime({ startedAt: Number.NaN, endedAt: Number.NaN, elapsedMs: Number.NaN, sessionRunning: false }) })
  assert.ok(content)
  assert.equal(content.hero, '0 秒')
  assert.deepEqual(content.rows, [{ label: '状态', value: '已冻结' }])
  assert.equal(build({ kind: 'duration', runtime: undefined }), null)
})

/* ------------------------------- steps -------------------------------- */
test('steps: 90 / 0 / invalid, tick vs frozen, zh + en', () => {
  const content = build({ kind: 'steps', runtime: runtime() })
  assert.ok(content)
  assert.equal(content.title, '步数')
  assert.equal(content.kicker, '第 3 轮')
  assert.equal(content.hero, '90 步')
  assert.deepEqual(content.rows, [
    { label: '范围', value: '本轮 · 全部 turn' },
    { label: '状态', value: '已冻结' },
  ])

  const zero = build({ kind: 'steps', runtime: runtime({ steps: 0, endedAt: undefined, sessionRunning: true }) })
  assert.ok(zero)
  assert.equal(zero.hero, '0 步')
  assert.equal(zero.rows.at(-1)?.value, '计时中')

  const invalid = build({ kind: 'steps', runtime: runtime({ steps: Number.NaN }) })
  assert.ok(invalid)
  assert.equal(invalid.hero, '—')

  const en = build({ kind: 'steps', runtime: runtime() }, enT)
  assert.ok(en)
  assert.equal(en.title, 'Steps')
  assert.equal(en.kicker, 'Round 3')
  assert.equal(en.hero, '90 steps')
  assert.deepEqual(en.rows, [
    { label: 'Scope', value: 'This round · all turns' },
    { label: 'Status', value: 'Frozen' },
  ])
})

/* ------------------------------- tokens ------------------------------- */
test('tokens: full aggregate joins sessionAgents by id in directory order, M/B + exact aria', () => {
  const content = build({ kind: 'tokens', runtime: runtime({ roundTokensByAgent: BY_AGENT }), sessionAgents: REVIEW_AGENTS })
  assert.ok(content)
  assert.equal(content.title, '本轮 Token')
  assert.equal(content.kicker, '第 3 轮')
  assert.equal(content.hero, '54.2M tokens')
  assert.deepEqual(content.rows, [
    { label: '主会话', value: '38.2M', ariaLabel: '主会话，38,192,989 tokens（本轮）' },
    { label: '子 agent / teammate · 3 个', value: '16.0M', ariaLabel: '子 agent / teammate · 3 个，16,017,958 tokens（本轮）' },
  ])
  assert.equal(content.notes.length, 0)
  assert.deepEqual(content.tokens, [
    { name: 'adk-beeai', value: '3.0M', ariaLabel: 'adk-beeai，2,992,513 tokens（本轮）' },
    { name: 'ms-openai', value: '3.9M', ariaLabel: 'ms-openai，3,929,184 tokens（本轮）' },
    { name: 'lang-crew-platform', value: '9.1M', ariaLabel: 'lang-crew-platform，9,096,261 tokens（本轮）' },
  ])
  // 可见区不出现长串原数；不重复 contextWindow。
  const visible = JSON.stringify({ hero: content.hero, rows: content.rows.map(r => r.value), tokens: content.tokens?.map(t => t.value) })
  assert.equal(/54,210,947|38,192,989|2,992,513|87,040|128,000/u.test(visible), false)
  assert.equal(JSON.stringify(content).includes('128,000'), false)
})

test('tokens: incomplete aggregate adds ≥ to hero + subtotal, missing rows —, notes', () => {
  const byAgent: TaskRoundTokenAgent[] = [
    { sessionId: IDS.adk, tokens: 2_000_000, missing: false },
    { sessionId: IDS.ms, tokens: 3_000_000, missing: false },
    { sessionId: IDS.lang, missing: true },
  ]
  const content = build({
    kind: 'tokens', sessionAgents: REVIEW_AGENTS,
    runtime: runtime({ roundTokensTotal: 50_000_000, roundTokensSubagents: 5_000_000, roundTokensComplete: false, roundTokensMissing: 2, roundTokensByAgent: byAgent }),
  })
  assert.ok(content)
  assert.equal(content.hero, '≥50.0M tokens')
  assert.equal(content.rows[1]?.value, '≥5.0M')
  assert.deepEqual(content.rows.map(row => row.label), ['主会话', '子 agent / teammate · 3 个'])
  assert.deepEqual(content.tokens?.map(item => item.value), ['2.0M', '3.0M', '—'])
  assert.equal(content.tokens?.[2]?.ariaLabel, 'lang-crew-platform，用量暂不可用')
  assert.deepEqual(content.notes, ['缺 2 个子会话用量'])
})

test('tokens: incomplete without missing count → 子会话清单不完整; missing=true overrides tokens', () => {
  const content = build({
    kind: 'tokens', sessionAgents: REVIEW_AGENTS,
    runtime: runtime({ roundTokensComplete: false, roundTokensMissing: undefined, roundTokensByAgent: [{ sessionId: IDS.adk, tokens: 123, missing: true }, { sessionId: IDS.ms, tokens: 3_000_000, missing: false }, { sessionId: IDS.lang, tokens: 4_000_000, missing: false }] }),
  })
  assert.ok(content)
  assert.equal(content.hero, '≥54.2M tokens')
  assert.deepEqual(content.notes, ['子会话清单不完整'])
  assert.equal(content.tokens?.[0]?.value, '—')
})

test('tokens: old Host without roundTokensByAgent keeps aggregate only + unavailable note (no fake names)', () => {
  const content = build({ kind: 'tokens', runtime: runtime({ roundTokensByAgent: undefined }), sessionAgents: REVIEW_AGENTS })
  assert.ok(content)
  assert.equal(content.hero, '54.2M tokens')
  assert.deepEqual(content.rows, [
    { label: '主会话', value: '38.2M', ariaLabel: '主会话，38,192,989 tokens（本轮）' },
    { label: '子 agent / teammate', value: '16.0M', ariaLabel: '子 agent / teammate，16,017,958 tokens（本轮）' },
  ])
  assert.equal(content.tokens, undefined)
  assert.deepEqual(content.notes, ['子 agent 明细暂不可用'])
})

test('tokens: old Host with only roundTokens shows main-session row only, no aggregate claim', () => {
  const content = build({ kind: 'tokens', runtime: runtime({ roundTokensTotal: undefined, roundTokensComplete: undefined, roundTokensSubagents: undefined, roundTokensMissing: undefined, roundTokensByAgent: undefined }) })
  assert.ok(content)
  assert.equal(content.hero, '38.2M tokens')
  assert.deepEqual(content.rows, [
    { label: '主会话', value: '38.2M', ariaLabel: '主会话，38,192,989 tokens（本轮）' },
  ])
  assert.equal(content.tokens, undefined)
  assert.deepEqual(content.notes, [])
})

test('tokens: entries without sessionAgents fall back to short ids; extra directory agents skipped; English copy', () => {
  const content = build({ kind: 'tokens', runtime: runtime({ roundTokensByAgent: BY_AGENT }) }, enT)
  assert.ok(content)
  assert.equal(content.title, 'Tokens this round')
  assert.equal(content.kicker, 'Round 3')
  assert.equal(content.hero, '54.2M tokens')
  assert.deepEqual(content.rows.map(row => row.label), ['Main session', 'Subagents / teammates · 3'])
  assert.deepEqual(content.tokens?.map(item => item.name), [IDS.lang.slice(0, 8), IDS.adk.slice(0, 8), IDS.ms.slice(0, 8)])
  assert.equal(content.tokens?.[0]?.ariaLabel, `${IDS.lang.slice(0, 8)}, 9,096,261 tokens (this round)`)

  const missingMain = build({ kind: 'tokens', runtime: runtime({ roundTokens: undefined }) })
  assert.ok(missingMain)
  assert.equal(missingMain.rows[0]?.value, '—')
  assert.equal(missingMain.rows[0]?.ariaLabel, undefined)
  assert.equal(build({ kind: 'tokens', runtime: runtime({ roundTokens: undefined, roundTokensTotal: undefined }) }), null)
})

test('tokens: subtotal falls back to sum of known per-agent tokens when aggregate field is absent', () => {
  const content = build({
    kind: 'tokens', sessionAgents: REVIEW_AGENTS,
    runtime: runtime({ roundTokensTotal: 54_210_947, roundTokensSubagents: undefined, roundTokensByAgent: BY_AGENT }),
  })
  assert.ok(content)
  assert.equal(content.rows[1]?.value, '16.0M')
})

/* ------------------------------- context ------------------------------ */
test('context: pct + exact used/window with thousands separators; missing → —; zh/en', () => {
  const content = build({ kind: 'context', contextUsage: { pct: 68, usedTokens: 87_040, windowTokens: 128_000 } })
  assert.ok(content)
  assert.equal(content.title, '上下文占用')
  assert.equal(content.kicker, '主会话 · 最近一次请求')
  assert.equal(content.hero, '68%')
  assert.deepEqual(content.rows, [
    { label: '已用', value: '87,040 tokens' },
    { label: '窗口', value: '128,000 tokens' },
  ])

  const onlyPct = build({ kind: 'context', contextUsage: { pct: 68 } })
  assert.ok(onlyPct)
  assert.deepEqual(onlyPct.rows, [
    { label: '已用', value: '—' },
    { label: '窗口', value: '—' },
  ])

  const en = build({ kind: 'context', contextUsage: { pct: 68, usedTokens: 87_040, windowTokens: 128_000 } }, enT)
  assert.ok(en)
  assert.equal(en.title, 'Context used')
  assert.equal(en.kicker, 'Main session · latest request')
  assert.deepEqual(en.rows, [
    { label: 'Used', value: '87,040 tokens' },
    { label: 'Window', value: '128,000 tokens' },
  ])
  assert.equal(build({ kind: 'context', contextUsage: { usedTokens: 1 } }), null)
})

/* ------------------------------- agents ------------------------------- */
test('agents: all teammates → Agent Team kicker, idle list with empty-task + brief rows', () => {
  const content = build({ kind: 'agents', members: { subagents: 3, teammates: 3 }, sessionAgents: REVIEW_AGENTS })
  assert.ok(content)
  assert.equal(content.title, '智能体')
  assert.equal(content.kicker, '主会话 · Agent Team')
  assert.equal(content.hero, '3')
  assert.deepEqual(content.rows, [{ label: '状态', value: '0 工作中 · 3 空闲' }])
  assert.deepEqual(content.agents, [
    { id: IDS.adk, name: 'adk-beeai', tone: 'idle', statusLabel: '空闲', taskText: '无任务板任务', taskTone: 'none', taskAriaLabel: '无任务板任务', subText: '委托：调研 ADK / official SDK / BeeAI' },
    { id: IDS.ms, name: 'ms-openai', tone: 'idle', statusLabel: '空闲', taskText: '无任务板任务', taskTone: 'none', taskAriaLabel: '无任务板任务', subText: '委托：调研微软 / OpenAI Agent A2A' },
    { id: IDS.lang, name: 'lang-crew-platform', tone: 'idle', statusLabel: '空闲', taskText: '无任务板任务', taskTone: 'none', taskAriaLabel: '无任务板任务', subText: '委托：调研 LangGraph / CrewAI / 平台' },
  ])
})

const MIXED_AGENTS: TaskSessionAgentView[] = [
  { id: 'a1', name: 'adapter-dev', teammate: true, working: false, tasks: [
    { id: 't1', subject: 'claimed task', status: 'in_progress' },
    { id: 't2', subject: 'pending later', status: 'pending' },
  ] },
  { id: 'a2', name: 'scout', teammate: true, working: true, tasks: [
    { id: 't3', subject: 'A', status: 'in_progress' },
    { id: 't4', subject: 'A2', status: 'in_progress' },
    { id: 't5', subject: 'Done', status: 'completed' },
  ] },
  { id: 'a3', name: 'wire-dev', teammate: false, working: true, tasks: [{ id: 't6', subject: 'wire', status: 'pending' }] },
  { id: 'a4', name: 'idle-committed', teammate: false, working: false, tasks: [{ id: 't7', subject: 'finished', status: 'completed' }] },
  { id: 'a5', name: 'unknown-agent', teammate: false, tasks: [{ id: 't8', subject: 'maybe', status: 'in_progress' }] },
  { id: 'a6', name: 'no-task-agent', teammate: true, working: false, label: 'Investigate things', tasks: [] },
  { id: 'deadbeef1234', name: 'should-not-show', teammate: false, working: true, diagnostic: true },
]

test('agents: sort working→idle→unknown, task selection priority, +N, claimed-not-running, diagnostic', () => {
  const content = build({ kind: 'agents', members: { subagents: 7, teammates: 3 }, sessionAgents: MIXED_AGENTS })
  assert.ok(content)
  assert.equal(content.kicker, '主会话')
  assert.equal(content.hero, '7')
  assert.deepEqual(content.rows, [
    { label: '状态', value: '2 工作中 · 3 空闲 · 2 状态未知' },
    { label: '任务', value: '4 进行中 · 2 待处理 · 2 已完成' },
  ])
  assert.deepEqual(content.agents?.map(agent => agent.name), [
    'scout', 'wire-dev', 'adapter-dev', 'idle-committed', 'no-task-agent', 'unknown-agent', 'deadbeef',
  ])
  const byName = new Map(content.agents?.map(agent => [agent.name, agent]) ?? [])
  assert.deepEqual(byName.get('scout'), {
    id: 'a2', name: 'scout', tone: 'working', statusLabel: '工作中', teammateBadge: 'teammate',
    taskText: '进行中 · A +1', taskTone: 'running', taskAriaLabel: '进行中 · A +1',
  })
  assert.equal(byName.get('wire-dev')?.statusLabel, '工作中')
  assert.equal(byName.get('wire-dev')?.teammateBadge, undefined)
  assert.equal(byName.get('wire-dev')?.taskText, '待处理 · wire')
  assert.equal(byName.get('wire-dev')?.taskTone, 'pending')
  assert.equal(byName.get('adapter-dev')?.taskText, '已认领 · 未运行 · claimed task')
  assert.equal(byName.get('adapter-dev')?.taskTone, 'claimed')
  assert.equal(byName.get('idle-committed')?.taskText, '已完成 · finished')
  assert.equal(byName.get('idle-committed')?.taskTone, 'done')
  assert.deepEqual([byName.get('no-task-agent')?.taskText, byName.get('no-task-agent')?.taskTone, byName.get('no-task-agent')?.subText], ['无任务板任务', 'none', '委托：Investigate things'])
  assert.equal(byName.get('unknown-agent')?.tone, 'unknown')
  assert.equal(byName.get('unknown-agent')?.statusLabel, '状态未知')
  assert.equal(byName.get('unknown-agent')?.taskText, '进行中 · maybe')
  assert.equal(byName.get('unknown-agent')?.taskTone, 'running')
  assert.equal(byName.get('deadbeef')?.statusLabel, '目录不可读')
  assert.equal(byName.get('deadbeef')?.tone, 'unknown')
  assert.equal(byName.get('deadbeef')?.taskText, undefined)

  const en = build({ kind: 'agents', members: { subagents: 7, teammates: 3 }, sessionAgents: MIXED_AGENTS }, enT)
  assert.ok(en)
  assert.equal(en.title, 'Agents')
  assert.equal(en.kicker, 'Main session')
  assert.deepEqual(en.rows.map(row => row.value), [
    '2 working · 3 idle · 2 unknown',
    '4 in progress · 2 pending · 2 completed',
  ])
  const enByName = new Map(en.agents?.map(agent => [agent.name, agent]) ?? [])
  assert.equal(enByName.get('scout')?.statusLabel, 'Working')
  assert.equal(enByName.get('adapter-dev')?.taskText, 'Claimed · not running · claimed task')
  assert.equal(enByName.get('no-task-agent')?.taskText, 'No board task')
  assert.equal(enByName.get('no-task-agent')?.subText, 'Brief: Investigate things')
  assert.equal(enByName.get('unknown-agent')?.statusLabel, 'Unknown')
  assert.equal(enByName.get('deadbeef')?.statusLabel, 'Catalog unreadable')
})

test('agents: old Host without sessionAgents shows only total + teammate count + unavailable note', () => {
  const content = build({ kind: 'agents', members: { subagents: 3, teammates: 3 } })
  assert.ok(content)
  assert.equal(content.kicker, '主会话 · Agent Team')
  assert.equal(content.hero, '3')
  assert.deepEqual(content.rows, [{ label: 'teammate', value: '3' }])
  assert.deepEqual(content.notes, ['明细暂不可用'])
  assert.equal(content.agents, undefined)

  const one = build({ kind: 'agents', members: { subagents: 1, teammates: 0 } })
  assert.ok(one)
  assert.equal(one.kicker, '主会话')
  assert.deepEqual(one.rows, [{ label: 'teammate', value: '0' }])
  assert.equal(build({ kind: 'agents', members: { subagents: 0, teammates: 0 } }), null)
  assert.equal(build({ kind: 'agents', members: undefined }), null)
})

/* ----------------------------- capability ----------------------------- */
const MCP_NAMES = ['AnySearch', 'context7', 'deepwiki', 'Parallel-Search', 'tavily']
const SKILL_NAMES = [
  'as-is-process-investigator', 'assumptions-constraints-log', 'autonomous-investigation', 'constraint-detector',
  'deliverable-consistency-check', 'diagram-design', 'evidence-gap-review', 'functional-vs-nonfunctional-splitter',
  'intelligence-collection-disciplines', 'pm-plan-roadmap', 'process-model-spec', 'process-modelling-and-improvement',
  'requirements-gap-auditor', 'requirements-prioritizer', 'roadmap-planning', 'stack-diagram', 'strategy-analysis',
  'to-be-process-designer', 'use-case-specification',
]
const CAP_ITEMS: CapabilityEnabledItem[] = [
  ...[...SKILL_NAMES].reverse().map((name, index): CapabilityEnabledItem => ({ id: `cap_s_${String(index)}`, name, kind: 'skill', source: 'global' })),
  ...[...MCP_NAMES].reverse().map((name, index): CapabilityEnabledItem => ({ id: `cap_m_${String(index)}`, name, kind: 'mcp', source: 'global' })),
]
const capSource = (items: CapabilityEnabledItem[], patch: Partial<NonNullable<TaskView['capability']>> = {}): MetricTooltipSource => {
  const task = { id: 't', capability: { status: 'applied', enabledCount: items.length, disabledCount: 161, enabledItems: items, ...patch } } as TaskView
  return { kind: 'capability', capability: boardCapabilityBadge(task) }
}

test('capability: 24 real names sort MCP→SKILL, A→Z case-insensitive; type counts icons order; no status rows', () => {
  const source = capSource(CAP_ITEMS)
  const content = build(source)
  assert.ok(content)
  assert.equal(content.title, '能力')
  assert.equal(content.hero, '24 项')
  assert.equal(content.kicker, undefined)
  assert.deepEqual(content.typeCounts, [{ type: 'MCP', count: 5 }, { type: 'SKILL', count: 19 }])
  assert.deepEqual(content.rows, [])
  assert.deepEqual(content.notes, [])
  assert.deepEqual(content.capabilities?.map(item => item.name), [...MCP_NAMES, ...SKILL_NAMES])
  assert.deepEqual(content.capabilities?.map(item => item.type), [...Array(5).fill('MCP'), ...Array(19).fill('SKILL')])
  assert.equal(content.capabilities?.every(item => item.scope === 'global'), true)
  const serialized = JSON.stringify(content)
  for (const banned of ['未启用', '已启用', '状态']) assert.equal(serialized.includes(banned), false, `capability tip must not show ${banned}`)
})

test('capability: mixed kinds/sources sort with unknown icon/tag for missing fields', () => {
  const items: CapabilityEnabledItem[] = [
    { id: '1', name: 'zeta-mcp', kind: 'mcp', source: 'project' },
    { id: '2', name: 'dsh-commander', kind: 'tool', source: 'external' },
    { id: '3', name: 'Alpha', kind: 'mcp', source: 'global' },
    { id: '4', name: 'alpha-skill', kind: 'skill' },
    { id: '5', name: 'Beta', kind: 'skill', source: 'external' },
    { id: '6', name: 'mystery', source: 'project' },
    { id: '7', name: 'unknown-nosource', kind: 'mcp' },
  ]
  const content = build(capSource(items))
  assert.ok(content)
  assert.deepEqual(content.typeCounts, [
    { type: 'MCP', count: 3 }, { type: 'SKILL', count: 2 }, { type: 'Plugin', count: 1 }, { type: 'unknown', count: 1 },
  ])
  assert.deepEqual(content.capabilities, [
    { name: 'Alpha', type: 'MCP', scope: 'global' },
    { name: 'unknown-nosource', type: 'MCP', scope: 'unknown' },
    { name: 'zeta-mcp', type: 'MCP', scope: 'project' },
    { name: 'alpha-skill', type: 'SKILL', scope: 'unknown' },
    { name: 'Beta', type: 'SKILL', scope: 'external' },
    { name: 'dsh-commander', type: 'Plugin', scope: 'external' },
    { name: 'mystery', type: 'unknown', scope: 'project' },
  ])
})

test('capability: enabled names stay authoritative; a name missing from enabledItems gets unknown icon/tag', () => {
  // Host 只在 kind 合法时写 enabledItems（kind 缺失的项被丢掉，名称仍在 enabled）。
  // 行数必须与 hero/enabledCount 一致；缺快照的行不能整行消失，用未知类型/来源降级。
  const task = {
    id: 't',
    capability: {
      status: 'applied', enabledCount: 4, disabledCount: 10,
      enabled: ['alpha-mcp', 'beta-mystery', 'gamma-skill', 'alpha-mcp'],
      enabledItems: [
        { id: '1', name: 'alpha-mcp', kind: 'mcp', source: 'global' },
        { id: '2', name: 'gamma-skill', kind: 'skill', source: 'project' },
        { id: '3', name: 'extra-not-enabled', kind: 'mcp', source: 'global' },
      ],
    },
  } as TaskView
  const content = build({ kind: 'capability', capability: boardCapabilityBadge(task) })
  assert.ok(content)
  assert.equal(content.hero, '4 项')
  assert.equal(content.capabilities?.length, 3)
  assert.deepEqual(content.capabilities, [
    { name: 'alpha-mcp', type: 'MCP', scope: 'global' },
    { name: 'gamma-skill', type: 'SKILL', scope: 'project' },
    { name: 'beta-mystery', type: 'unknown', scope: 'unknown' },
  ])
  assert.deepEqual(content.typeCounts, [
    { type: 'MCP', count: 1 }, { type: 'SKILL', count: 1 }, { type: 'unknown', count: 1 },
  ])
})

test('capability: old names-only → no icons/capsules + types unavailable note; no fabricated tags', () => {
  const task = { id: 't', capability: { status: 'applied', enabledCount: 2, disabledCount: 5, enabled: ['zeta', 'Alpha'] } } as TaskView
  const content = build({ kind: 'capability', capability: boardCapabilityBadge(task) })
  assert.ok(content)
  assert.equal(content.title, '能力')
  assert.equal(content.hero, '2 项')
  assert.equal(content.typeCounts, undefined)
  assert.deepEqual(content.notes, ['类型与来源暂不可用'])
  assert.deepEqual(content.capabilities, [
    { name: 'zeta', type: null, scope: null },
    { name: 'Alpha', type: null, scope: null },
  ])
  // enabledItems 存在但整表没有任何类型/来源标签：同样不刷未知图标。
  const untagged = capSource([
    { id: '1', name: 'zeta' } as CapabilityEnabledItem, { id: '2', name: 'Alpha' } as CapabilityEnabledItem,
  ])
  const untaggedContent = build(untagged)
  assert.ok(untaggedContent)
  assert.deepEqual(untaggedContent.notes, ['类型与来源暂不可用'])
  assert.equal(untaggedContent.capabilities?.every(item => item.type === null && item.scope === null), true)
  assert.equal(untaggedContent.typeCounts, undefined)
})

test('capability: empty/noSelection/degraded use existing empty-state copy, no fake names', () => {
  const noSelection = boardCapabilityBadge({ id: 't', capability: { status: 'applied', enabledCount: 0, disabledCount: 10, reason: 'no_capability_selected' } } as TaskView)
  const noSel = build({ kind: 'capability', capability: noSelection })
  assert.ok(noSel)
  assert.equal(noSel.hero, '0 项')
  assert.deepEqual(noSel.notes, ['未选中能力', '判定返回 0 项，已关闭可应用能力'])
  assert.equal(noSel.capabilities, undefined)

  const degradedBadge = boardCapabilityBadge({ id: 't', capability: { status: 'failed', enabledCount: 0, disabledCount: 0, degraded: true } } as TaskView)
  const degraded = build({ kind: 'capability', capability: degradedBadge })
  assert.ok(degraded)
  assert.equal(degraded.hero, '—')
  assert.deepEqual(degraded.notes, ['能力降级', '判定/应用失败后已回退到工作区默认能力（未增删）'])
  assert.equal(degraded.capabilities, undefined)

  const emptyBadge = boardCapabilityBadge({ id: 't', capability: { status: 'applied', enabledCount: 0, disabledCount: 5 } } as TaskView)
  const empty = build({ kind: 'capability', capability: emptyBadge })
  assert.ok(empty)
  assert.equal(empty.hero, '0 项')
  assert.deepEqual(empty.notes, ['派发时由能力面板自动启用的能力数量'])
  assert.equal(empty.capabilities, undefined)
  assert.equal(build({ kind: 'capability', capability: null }), null)
})

test('capability: type/scope labels and icon aria semantics (zh/en)', () => {
  assert.equal(capabilityTypeLabel('MCP', zhT), 'MCP')
  assert.equal(capabilityTypeLabel('SKILL', zhT), 'SKILL')
  assert.equal(capabilityTypeLabel('Plugin', zhT), 'Plugin')
  assert.equal(capabilityTypeLabel('unknown', zhT), '未知')
  assert.equal(capabilityTypeLabel('unknown', enT), 'Unknown')
  assert.equal(capabilityTypeAriaLabel('MCP', zhT), '类型：MCP')
  assert.equal(capabilityTypeAriaLabel('SKILL', zhT), '类型：SKILL')
  assert.equal(capabilityTypeAriaLabel('Plugin', zhT), '类型：Plugin')
  assert.equal(capabilityTypeAriaLabel('unknown', zhT), '类型：未知')
  assert.equal(capabilityTypeAriaLabel('MCP', enT), 'Type: MCP')
  assert.equal(capabilityTypeAriaLabel('Plugin', enT), 'Type: Plugin')
  assert.equal(capabilityTypeAriaLabel('unknown', enT), 'Type: Unknown')
  assert.equal(capabilityScopeLabel('global', zhT), '全局')
  assert.equal(capabilityScopeLabel('project', zhT), '项目')
  assert.equal(capabilityScopeLabel('external', zhT), '外部')
  assert.equal(capabilityScopeLabel('unknown', zhT), '未知')
  assert.equal(capabilityScopeLabel('external', enT), 'External')
  assert.equal(capabilityScopeLabel('unknown', enT), 'Unknown')

  const en = build(capSource(CAP_ITEMS.slice(0, 2)), enT)
  assert.ok(en)
  assert.equal(en.title, 'Capabilities')
  assert.equal(en.hero, '2 items')
  assert.deepEqual(en.notes, [])
})

/* ------------------------------ priority ------------------------------ */
test('priority: P0–P3 meaning + scale; unset/unknown adds source row; zh/en', () => {
  const normal = build({ kind: 'priority', priority: 'normal', priorityText: 'P2' })
  assert.ok(normal)
  assert.equal(normal.title, '优先级')
  assert.equal(normal.kicker, 'P2')
  assert.equal(normal.hero, 'P2')
  assert.deepEqual(normal.rows, [
    { label: '含义', value: '普通' },
    { label: '档位', value: 'P0 紧急 > P1 高 > P2 普通 > P3 低' },
  ])

  for (const [priority, hero, meaning] of [['urgent', 'P0', '紧急'], ['high', 'P1', '高'], ['low', 'P3', '低']] as const) {
    const content = build({ kind: 'priority', priority, priorityText: hero })
    assert.ok(content)
    assert.equal(content.hero, hero)
    assert.equal(content.rows[0]?.value, meaning)
    assert.equal(content.rows.length, 2)
  }

  const unset = build({ kind: 'priority', priority: undefined, priorityText: 'P2' })
  assert.ok(unset)
  assert.equal(unset.hero, 'P2')
  assert.deepEqual(unset.rows.at(-1), { label: '来源', value: '未设置 · 按 P2 显示' })

  const unknown = build({ kind: 'priority', priority: 'critical' })
  assert.ok(unknown)
  assert.equal(unknown.hero, 'P2')
  assert.equal(unknown.rows.length, 3)
  assert.equal(unknown.rows[1]?.value, 'P0 紧急 > P1 高 > P2 普通 > P3 低')

  const en = build({ kind: 'priority', priority: undefined, priorityText: 'P2' }, enT)
  assert.ok(en)
  assert.equal(en.title, 'Priority')
  assert.equal(en.hero, 'P2')
  assert.deepEqual(en.rows, [
    { label: 'Meaning', value: 'Normal' },
    { label: 'Scale', value: 'P0 Urgent > P1 High > P2 Normal > P3 Low' },
    { label: 'Source', value: 'Not set · shown as P2' },
  ])
})

/* ------------------------------- model -------------------------------- */
// 第二轮：思考强度文案统一到 DSH 输入框模型选择器口径（High/Medium/Low/Default，不本地化）。
test('model: zh and en both use the DSH selector effort name (high → High, not 高)', () => {
  const source: MetricTooltipSource = {
    kind: 'model',
    sessionModel: { provider: 'tokfans', providerName: 'tokfans-deepseek', model: 'deepseek-flash', reasoningEffort: 'high' },
  }
  const zh = build(source)
  assert.ok(zh)
  assert.equal(zh.kind, 'model')
  assert.equal(zh.title, '会话模型')
  assert.equal(zh.kicker, '当前会话')
  assert.equal(zh.hero, 'deepseek-flash')
  assert.deepEqual(zh.rows, [
    { label: '供应商', value: 'tokfans-deepseek' },
    { label: '模型', value: 'deepseek-flash' },
    { label: '思考强度', value: 'High' },
  ])
  assert.equal(isMetricTooltipKind('model'), true)
  assert.deepEqual(modelChipValue(source.sessionModel), { model: 'deepseek-flash', effort: 'High' })
  // 中文界面也不得出现本地化的「高」档位名
  assert.equal(zh.rows.some(row => row.value === '高'), false)

  const en = build(source, enT)
  assert.ok(en)
  assert.equal(en.title, 'Session model')
  assert.equal(en.kicker, 'Current session')
  assert.equal(en.hero, 'deepseek-flash')
  assert.deepEqual(en.rows, [
    { label: 'Provider', value: 'tokfans-deepseek' },
    { label: 'Model', value: 'deepseek-flash' },
    { label: 'Reasoning', value: 'High' },
  ])
  assert.deepEqual(modelChipValue(source.sessionModel), { model: 'deepseek-flash', effort: 'High' })
})

test('model: every DSH effort id maps to the selector name in both languages; missing → Default; unknown raw', () => {
  // DeepSeek adapter: Off/Low/High/Max（dsh-llm-deepseek/src/model-info.ts）
  // pi-ai adapter: Off/Minimal/Low/Medium/High/Xhigh/Max（dsh-llm-pi-ai/src/adapter.ts:251）
  const cases: Array<[string, string]> = [
    ['off', 'Off'],
    ['minimal', 'Minimal'],
    ['low', 'Low'],
    ['medium', 'Medium'],
    ['high', 'High'],
    ['xhigh', 'Xhigh'],
    ['max', 'Max'],
    ['HIGH', 'High'],
  ]
  for (const [id, expected] of cases) {
    assert.equal(reasoningEffortLabel({ reasoningEffort: id }), expected, `effort ${id}`)
    const zh = build({ kind: 'model', sessionModel: { provider: 'p', model: 'm', reasoningEffort: id } })
    const en = build({ kind: 'model', sessionModel: { provider: 'p', model: 'm', reasoningEffort: id } }, enT)
    assert.equal(zh?.rows.at(-1)?.value, expected, `zh ${id}`)
    assert.equal(en?.rows.at(-1)?.value, expected, `en ${id}`)
    assert.deepEqual(modelChipValue({ provider: 'p', model: 'm', reasoningEffort: id }), { model: 'm', effort: expected })
  }
  // 缺省：DSH 的 effort.providerDefault —— zh/en 字典都是字面量 Default
  assert.equal(reasoningEffortLabel({}), 'Default')
  assert.equal(build({ kind: 'model', sessionModel: { provider: 'p', model: 'm' } })?.rows.at(-1)?.value, 'Default')
  assert.equal(build({ kind: 'model', sessionModel: { provider: 'p', model: 'm' } }, enT)?.rows.at(-1)?.value, 'Default')
  assert.deepEqual(modelChipValue({ provider: 'p', model: 'm' }), { model: 'm', effort: 'Default' })
  // 未知 id：选择器 `find(...)?.name ?? effectiveEffort` 原样显示
  assert.equal(reasoningEffortLabel({ reasoningEffort: 'custom-tier' }), 'custom-tier')
  assert.equal(build({ kind: 'model', sessionModel: { provider: 'p', model: 'm', reasoningEffort: 'custom-tier' } })?.rows.at(-1)?.value, 'custom-tier')
})

test('model: Host-resolved reasoningEffortLabel (catalog name / defaultEffort name) wins over the fallback', () => {
  // Host 从 ctx.llm.resolveModelInfo 的 reasoning.efforts[].name / defaultEffort 得到展示名
  const explicit: MetricTooltipSource = {
    kind: 'model',
    sessionModel: { provider: 'p', model: 'm', reasoningEffort: 'deep', reasoningEffortLabel: 'Deep Thinking' },
  }
  assert.equal(build(explicit)?.rows.at(-1)?.value, 'Deep Thinking')
  assert.equal(build(explicit, enT)?.rows.at(-1)?.value, 'Deep Thinking')
  assert.deepEqual(modelChipValue(explicit.sessionModel), { model: 'm', effort: 'Deep Thinking' })

  // 选择未带 reasoningEffort，但 Host 按 defaultEffort 解析出默认档位的 name（与选择器一致：不是 'Default'）
  const defaulted = { provider: 'p', model: 'm', reasoningEffortLabel: 'High' }
  assert.equal(reasoningEffortLabel(defaulted), 'High')
  assert.deepEqual(modelChipValue(defaulted), { model: 'm', effort: 'High' })

  // 空白 Host label 视为缺失 → 回退
  assert.equal(reasoningEffortLabel({ reasoningEffort: 'high', reasoningEffortLabel: '   ' }), 'High')
})

test('model: providerName fallback to id; missing provider row omitted; missing/empty model hides', () => {
  const noName: MetricTooltipSource = {
    kind: 'model',
    sessionModel: { provider: 'deepseek-official', model: 'deepseek-v4.1-flash-1214' },
  }
  const zh = build(noName)
  assert.ok(zh)
  assert.equal(modelProviderLabel(noName.sessionModel!), 'deepseek-official')
  assert.deepEqual(zh.rows, [
    { label: '供应商', value: 'deepseek-official' },
    { label: '模型', value: 'deepseek-v4.1-flash-1214' },
    { label: '思考强度', value: 'Default' },
  ])

  const noProvider: MetricTooltipSource = {
    kind: 'model',
    sessionModel: { provider: '   ', model: 'm', reasoningEffort: 'medium' },
  }
  const rows = build(noProvider)?.rows ?? []
  assert.equal(rows.some(row => row.label === '供应商'), false)
  assert.equal(rows.find(row => row.label === '思考强度')?.value, 'Medium')

  assert.equal(build({ kind: 'model' }), null)
  assert.equal(build({ kind: 'model', sessionModel: { provider: 'p', model: '' } }), null)
  assert.equal(build({ kind: 'model', sessionModel: { provider: 'p', model: '   ' } }), null)
  assert.equal(modelChipValue(undefined), null)
  assert.equal(modelChipValue({ provider: 'p', model: '' }), null)
  assert.equal(modelChipValue({ provider: 'p', model: 'm' })?.model, 'm')
})

/* ------------------------------ i18n/a11y ----------------------------- */
test('all new board.metricTip.* keys exist in both dictionaries with matching key sets', () => {
  const zhKeys = Object.keys(DICTIONARIES.zh).filter(key => key.startsWith('board.metricTip.')).sort()
  const enKeys = Object.keys(DICTIONARIES.en).filter(key => key.startsWith('board.metricTip.')).sort()
  assert.deepEqual(zhKeys, enKeys)
  assert.ok(zhKeys.length >= 70, `expected at least 70 metricTip keys, got ${String(zhKeys.length)}`)
  for (const key of zhKeys) {
    assert.notEqual(DICTIONARIES.zh[key], '', `zh ${key} empty`)
    assert.notEqual(DICTIONARIES.en[key], '', `en ${key} empty`)
  }
})

test('component invariants: timings, single read-only tooltip, aria, verdict untouched', () => {
  const META = readFileSync(new URL('../../src/client/MetricTooltip.tsx', import.meta.url), 'utf8')
  assert.match(META, /const HOVER_OPEN_DELAY_MS = 350/u)
  assert.match(META, /const SWITCH_OPEN_DELAY_MS = 80/u)
  assert.match(META, /const CLOSE_DELAY_MS = 120/u)
  assert.match(META, /role="tooltip"/u)
  assert.equal(/aria-live\s*=/.test(META), false, 'tooltip must not use aria-live')
  assert.equal(/<(?:button|a)\b/u.test(META), false, 'tooltip must not render buttons/links')
  assert.equal(META.includes('tabIndex'), false, 'tooltip must not be focusable')
  assert.match(META, /data-metric-tip-scroll="true"/u)
  assert.match(META, /ArrowDown/u)
  assert.match(META, /PageDown/u)
  assert.match(META, /preventDefault\(\)/u)

  const PAGE = readFileSync(new URL('../../src/client/BoardPage.tsx', import.meta.url), 'utf8')
  const METRICS = PAGE.slice(PAGE.indexOf('function BoardCardMetrics'), PAGE.indexOf('function BoardWorkspaceMultiSelect'))
  assert.equal(/\btitle=/.test(METRICS), false, '7 metric chips must not keep native title')
  assert.match(METRICS, /ariaLabel=\{/u)
  assert.match(PAGE, /aria-describedby=\{tipActive && tip !== null \? tip\.tooltipId : undefined\}/u)
  assert.match(PAGE, /tabIndex=\{0\}/u)
  assert.match(PAGE, /tipKey=\{tipKeyOf\('priority'\)\}/u)
  const verdictBlock = METRICS.slice(METRICS.indexOf('if (verdict !== undefined)'), METRICS.indexOf('if (metrics.length === 0)'))
  assert.ok(verdictBlock.length > 0)
  assert.equal(verdictBlock.includes('tipKey'), false, 'verdict chip has no hover tooltip')
  assert.equal(verdictBlock.includes('tabIndex'), false, 'verdict button keeps its own focus semantics')
  assert.equal(verdictBlock.includes('title='), false)

  const STYLES = readFileSync(new URL('../../src/client/styles.ts', import.meta.url), 'utf8')
  for (const fragment of [
    '.dshc-metric-tip {', 'position: fixed;', 'z-index: 35;', 'width: 288px;', 'width: 336px;', 'max-width: calc(100vw - 24px);',
    'padding: 12px 12px 10px;', 'border-radius: 12px;', 'font-size: 22px;', 'font-weight: 650;',
    'animation: dshc-metric-tip-in 140ms', 'prefers-reduced-motion: reduce',
    'max-height: 220px;', 'max-height: 372px;', 'max-height: 420px;', 'overscroll-behavior: contain;',
    "grid-template-columns: minmax(0, 1fr) auto;", '.dshc-metric-tip-cap-tag[data-scope=\'project\']',
    '.dshc-metric-tip-cap-tag[data-scope=\'external\']', '.dshc-metric-tip-cap-tag[data-scope=\'unknown\']',
    '.dshc-metric-tip-type-icon[data-kind=\'MCP\']', '.dshc-metric-tip-type-icon[data-kind=\'SKILL\']',
    '.dshc-metric-tip-type-icon[data-kind=\'Plugin\']', 'color: #a78bfa;',
  ]) {
    assert.ok(STYLES.includes(fragment), `styles.ts missing ${fragment}`)
  }
})

test('P3 fix: priority rows use a wrapping flex layout so the full scale stays single-line at 288px', () => {
  // 第 7 轮实机 P3：固定 78px 标签列下，档位全文在 288px 浮窗里把「低」挤成孤行。
  // 修复：priority 行改为可换行 flex（label 自然宽 + value 占剩余；英文长值整段换行），
  // 不用截断/省略/nowrap 掩盖。
  const STYLES = readFileSync(new URL('../../src/client/styles.ts', import.meta.url), 'utf8')
  const start = STYLES.indexOf(".dshc-metric-tip[data-kind='priority'] .dshc-metric-tip-row {")
  assert.ok(start >= 0, 'priority flex row rule missing')
  const rule = STYLES.slice(start, STYLES.indexOf('}', start) + 1)
  assert.match(rule, /display: flex;/u)
  assert.match(rule, /flex-wrap: wrap;/u)
  assert.match(rule, /column-gap: 10px;/u)
  assert.ok(STYLES.includes(".dshc-metric-tip[data-kind='priority'] .dshc-metric-tip-label { flex: none; }"))
  assert.ok(STYLES.includes(".dshc-metric-tip[data-kind='priority'] .dshc-metric-tip-value { flex: 1 1 auto; }"))
  // 浮窗宽度仍是 288px 紧凑规格，priority 没有单独加宽。
  assert.equal(/\.dshc-metric-tip\[data-kind='priority'\][^{]*\{[^}]*width:/u.test(STYLES), false)
  // priority 值上没有省略号/裁剪规则（不能靠截断掩盖）。
  const priorityValueRule = /\.dshc-metric-tip\[data-kind='priority'\][^{]*\.dshc-metric-tip-value[^{]*\{([^}]*)\}/u.exec(STYLES)
  assert.ok(priorityValueRule !== null)
  assert.equal(/text-overflow:\s*ellipsis/u.test(priorityValueRule[1]), false)
  assert.equal(/overflow:\s*hidden/u.test(priorityValueRule[1]), false)

  const zh = build({ kind: 'priority', priority: 'normal', priorityText: 'P2' })
  assert.ok(zh)
  assert.equal(zh.rows.find(row => row.label === '档位')?.value, 'P0 紧急 > P1 高 > P2 普通 > P3 低')
  const en = build({ kind: 'priority', priority: 'normal', priorityText: 'P2' }, enT)
  assert.ok(en)
  assert.equal(en.rows.find(row => row.label === 'Scale')?.value, 'P0 Urgent > P1 High > P2 Normal > P3 Low')
})

test('v0.5.60: tooltip surface is opaque layer-2 (never bg-overlay), no blur/filter, accessible text tokens', () => {
  // 用户反馈：深色任务卡 chip 浮窗「底色发灰、文字发虚」。根因是 --dsw-alias-bg-overlay 在 DSH
  // 深色主题里是中灰 #61666b（浅色 #e9ecf2），而文字 token 按深色表面设计 → 对比度掉到 2.7–3.9:1。
  // 修复：换实色表面 --dsw-alias-bg-layer-2，标签 secondary、值 primary；入场动画只留 opacity。
  const STYLES = readFileSync(new URL('../../src/client/styles.ts', import.meta.url), 'utf8')
  const ruleOf = (selector: string): string => {
    const start = STYLES.indexOf(`${selector} {`)
    assert.ok(start >= 0, `missing rule ${selector}`)
    return STYLES.slice(start, STYLES.indexOf('}', start) + 1)
  }
  const tip = ruleOf('.dshc-metric-tip')
  assert.match(tip, /background: var\(--dsw-alias-bg-layer-2\);/u)
  assert.equal(tip.includes('bg-overlay'), false, 'metric tooltip must not use the gray bg-overlay token')
  assert.equal(/backdrop-filter|(?:^|[;\s])filter\s*:|text-shadow|\bopacity\s*:/u.test(tip), false, 'tooltip surface must not blur/text-shadow/tint itself')
  const arrow = ruleOf('.dshc-metric-tip::before')
  assert.match(arrow, /background: var\(--dsw-alias-bg-layer-2\);/u)
  assert.equal(arrow.includes('bg-overlay'), false)
  // 从浮窗首条规则到样式表结尾都不能再引用发灰的 overlay token（7 类 + model 共用同一块）。
  assert.equal(STYLES.slice(STYLES.indexOf('.dshc-metric-tip {')).includes('--dsw-alias-bg-overlay'), false)
  const keyframesStart = STYLES.indexOf('@keyframes dshc-metric-tip-in {')
  const keyframes = STYLES.slice(keyframesStart, STYLES.indexOf('}', STYLES.indexOf('to {', keyframesStart)) + 1)
  assert.equal(/transform|scale/u.test(keyframes), false, 'entrance animation must not scale the text layer')
  assert.match(keyframes, /from \{ opacity: 0; \}/u)
  assert.match(keyframes, /to \{ opacity: 1; \}/u)
  assert.match(ruleOf('.dshc-metric-tip-label'), /color: var\(--dsw-alias-label-secondary\);/u)
  assert.match(ruleOf('.dshc-metric-tip-value'), /color: var\(--dsw-alias-label-primary\);/u)
  assert.match(ruleOf('.dshc-metric-tip-kicker'), /color: var\(--dsw-alias-label-secondary\);/u)
  assert.match(ruleOf('.dshc-metric-tip-note'), /color: var\(--dsw-alias-label-secondary\);/u)
})
