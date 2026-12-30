// 任务卡本轮 token 合计（v0.5.40 起；浮窗改版）：Client 用 roundTokensTotal，旧 Host 回退 roundTokens；
// 可见值统一 M/B（设计 §2.2，精确原值只进 aria-label）；complete=false 显示 ≥ 并在 aria 里标注。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DICTIONARIES } from '../../src/client/locales.ts'
import { formatExactTokenCount, formatRoundTokens } from '../../src/client/board.ts'

const SOURCE = readFileSync(new URL('../../src/client/BoardPage.tsx', import.meta.url), 'utf8')
const METRICS = SOURCE.slice(SOURCE.indexOf('function BoardCardMetrics'), SOURCE.indexOf('function BoardWorkspaceMultiSelect'))

test('BoardCardMetrics prefers roundTokensTotal and falls back to roundTokens for old Host', () => {
  assert.match(METRICS, /const roundTokenValue = runtime\.roundTokensTotal \?\? runtime\.roundTokens/u)
  assert.match(METRICS, /const aggregate = runtime\.roundTokensTotal !== undefined/u)
  assert.match(METRICS, /const partial = runtime\.roundTokensComplete === false/u)
  assert.match(METRICS, /formatRoundTokens\(roundTokenValue\)/u)
  assert.match(METRICS, /value=\{`\$\{partial \? '≥' : ''\}\$\{formatRoundTokens\(roundTokenValue\)\}`\}/u)
  // chip 的 aria-label 用精确原值 + 语义摘要（合计 / 下限 / 旧 Host 仅主会话）。
  assert.match(METRICS, /board\.metricTip\.chip\.tokensTotal/u)
  assert.match(METRICS, /board\.metricTip\.chip\.tokensPartial/u)
  assert.match(METRICS, /board\.metricTip\.chip\.tokensMain/u)
  assert.match(METRICS, /formatExactTokenCount\(roundTokenValue\)/u)
  // 移除原生 title（避免双提示）。
  assert.equal(/\btitle=/.test(METRICS), false, 'metric chips must not keep native title')
})

test('token chip aria copy: zh/en summary + exact value placeholders', () => {
  const zh = DICTIONARIES.zh
  const en = DICTIONARIES.en
  for (const key of [
    'board.metricTip.chip.tokensTotal',
    'board.metricTip.chip.tokensPartial',
    'board.metricTip.chip.tokensMain',
  ]) {
    assert.equal(typeof zh[key], 'string', `zh missing ${key}`)
    assert.equal(typeof en[key], 'string', `en missing ${key}`)
    assert.equal(zh[key]?.includes('{tokens}'), true, `zh ${key} tokens placeholder`)
    assert.equal(en[key]?.includes('{tokens}'), true, `en ${key} tokens placeholder`)
  }
  assert.equal(zh['board.metricTip.chip.tokensTotal'], '本轮 Token，{tokens} tokens（主会话 + 子 agent + teammate 合计）')
  assert.equal(en['board.metricTip.chip.tokensTotal'], 'Tokens this round, {tokens} tokens (main session + subagents + teammates combined)')
  assert.equal(zh['board.metricTip.chip.tokensMain'], '本轮 Token，{tokens} tokens（主会话）')
  assert.equal(en['board.metricTip.chip.tokensMain'], 'Tokens this round, {tokens} tokens (main session)')
  assert.equal(zh['board.metricTip.chip.tokensPartial']?.includes('≥'), true)
  assert.equal(en['board.metricTip.chip.tokensPartial']?.includes('≥'), true)
  assert.equal(zh['board.metricTip.chip.tokensPartial']?.includes('{note}'), true)
  assert.equal(en['board.metricTip.chip.tokensPartial']?.includes('{note}'), true)
  assert.equal(zh['board.metricTip.tokens.missing'], '缺 {n} 个子会话用量')
  assert.equal(en['board.metricTip.tokens.listIncomplete'], 'Sub-session list incomplete')
})

test('new round-token formatter is M/B, half-up and never displays long raw numbers', () => {
  assert.equal(formatRoundTokens(0), '0M')
  assert.equal(formatRoundTokens(1), '<0.01M')
  assert.equal(formatRoundTokens(9_999), '<0.01M')
  assert.equal(formatRoundTokens(10_000), '0.01M')
  assert.equal(formatRoundTokens(350_000), '0.35M')
  assert.equal(formatRoundTokens(999_999), '1.00M')
  assert.equal(formatRoundTokens(1_000_000), '1.0M')
  assert.equal(formatRoundTokens(1_050_000), '1.1M')
  assert.equal(formatRoundTokens(38_192_989), '38.2M')
  assert.equal(formatRoundTokens(54_210_947), '54.2M')
  assert.equal(formatRoundTokens(1_000_000_000), '1.00B')
  assert.equal(formatRoundTokens(1_240_000_000), '1.24B')
  assert.equal(formatRoundTokens(-1), '—')
  assert.equal(formatRoundTokens(Number.NaN), '—')
  assert.equal(formatRoundTokens(Number.POSITIVE_INFINITY), '—')
  assert.equal(formatExactTokenCount(38_192_989), '38,192,989')
  assert.equal(formatExactTokenCount(undefined), '—')
})

test('client TaskRuntimeView exposes additive fields for per-agent round tokens as optional', () => {
  const TYPES = readFileSync(new URL('../../src/client/types.ts', import.meta.url), 'utf8')
  for (const field of [
    'roundTokens?: number', 'roundTokensTotal?: number', 'roundTokensComplete?: boolean',
    'roundTokensSubagents?: number', 'roundTokensMissing?: number', 'roundTokensByAgent?: TaskRoundTokenAgent[]',
  ]) {
    assert.ok(TYPES.includes(field), `types.ts missing ${field}`)
  }
  assert.ok(TYPES.includes('export interface TaskRoundTokenAgent'))
  assert.ok(TYPES.includes('sessionAgents?: TaskSessionAgentView[]'))
  assert.ok(TYPES.includes('enabledItems?: CapabilityEnabledItem[]'))
  assert.ok(TYPES.includes('enabled?: string[]'))
})
