// 任务卡本轮 token 合计（v0.5.40）：Client 用 roundTokensTotal，旧 Host 回退 roundTokens，
// 缺数据（complete=false）显示 ≥ 并标注；tooltip 写清「主会话 + 子 agent + teammate 合计」。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DICTIONARIES } from '../../src/client/locales.ts'

const SOURCE = readFileSync(new URL('../../src/client/BoardPage.tsx', import.meta.url), 'utf8')
const METRICS = SOURCE.slice(SOURCE.indexOf('function BoardCardMetrics'), SOURCE.indexOf('function BoardWorkspaceMultiSelect'))

test('BoardCardMetrics prefers roundTokensTotal and falls back to roundTokens for old Host', () => {
  assert.match(METRICS, /const roundTokenValue = runtime\.roundTokensTotal \?\? runtime\.roundTokens/u)
  assert.match(METRICS, /const aggregate = runtime\.roundTokensTotal !== undefined/u)
  assert.match(METRICS, /const partial = aggregate && runtime\.roundTokensComplete === false/u)
  assert.match(METRICS, /formatTokenCount\(roundTokenValue\)/u)
  assert.match(METRICS, /value=\{partial \? `≥\$\{formatTokenCount\(roundTokenValue\)\}` : formatTokenCount\(roundTokenValue\)\}/u)
  // 旧 Host 只有 roundTokens 时仍用旧文案，不能声称合计。
  assert.match(METRICS, /if \(!aggregate\) \{[\s\S]*?board\.card\.tokenHint/u)
  assert.match(METRICS, /board\.card\.tokenHintWindow/u)
})

test('token tooltip selects aggregate / partial / partial-unknown variants + window suffix', () => {
  for (const key of [
    'board.card.tokenHintTotal',
    'board.card.tokenHintTotalWindow',
    'board.card.tokenHintTotalPartial',
    'board.card.tokenHintTotalPartialWindow',
    'board.card.tokenHintTotalPartialUnknown',
    'board.card.tokenHintTotalPartialUnknownWindow',
  ]) {
    assert.ok(METRICS.includes(`'${key}'`), `BoardCardMetrics missing ${key}`)
  }
  assert.match(METRICS, /runtime\.roundTokensMissing === undefined/u)
  assert.match(METRICS, /missing: String\(runtime\.roundTokensMissing\)/u)
  assert.match(METRICS, /window: windowExact/u)
})

test('zh/en dictionary: aggregate tooltip states 主会话 + 子 agent + teammate 合计 and placeholders', () => {
  const zh = DICTIONARIES.zh
  const en = DICTIONARIES.en
  assert.ok(zh['board.card.tokenHintTotal']!.includes('主会话 + 子 agent + teammate 合计'))
  assert.ok(zh['board.card.tokenHintTotalWindow']!.includes('主会话 + 子 agent + teammate 合计'))
  assert.ok(zh['board.card.tokenHintTotalWindow']!.includes('{window}'))
  assert.ok(zh['board.card.tokenHintTotalPartial']!.includes('主会话 + 子 agent + teammate 合计'))
  assert.ok(zh['board.card.tokenHintTotalPartial']!.includes('{missing}'))
  assert.ok(zh['board.card.tokenHintTotalPartial']!.includes('缺失'))
  assert.ok(zh['board.card.tokenHintTotalPartialUnknown']!.includes('子会话清单不完整'))
  assert.ok(zh['board.card.tokenHintTotalPartialUnknownWindow']!.includes('{window}'))
  assert.ok(en['board.card.tokenHintTotal']!.includes('main session + subagents + teammates combined'))
  assert.ok(en['board.card.tokenHintTotalPartial']!.includes('{missing}'))
  assert.ok(en['board.card.tokenHintTotalPartialUnknown']!.includes('incomplete'))
  for (const key of [
    'board.card.tokenHintTotal', 'board.card.tokenHintTotalWindow',
    'board.card.tokenHintTotalPartial', 'board.card.tokenHintTotalPartialWindow',
    'board.card.tokenHintTotalPartialUnknown', 'board.card.tokenHintTotalPartialUnknownWindow',
  ]) {
    assert.equal(zh[key]?.includes('{tokens}'), true, `zh ${key} tokens placeholder`)
    assert.equal(en[key]?.includes('{tokens}'), true, `en ${key} tokens placeholder`)
    if (key.endsWith('Window')) {
      assert.equal(zh[key]?.includes('{window}'), true, `zh ${key} window placeholder`)
      assert.equal(en[key]?.includes('{window}'), true, `en ${key} window placeholder`)
    }
  }
})

test('client TaskRuntimeView exposes new additive fields as optional', () => {
  const TYPES = readFileSync(new URL('../../src/client/types.ts', import.meta.url), 'utf8')
  for (const field of ['roundTokensTotal?', 'roundTokensComplete?', 'roundTokensSubagents?', 'roundTokensMissing?']) {
    assert.ok(TYPES.includes(field), `types.ts missing ${field}`)
  }
})
