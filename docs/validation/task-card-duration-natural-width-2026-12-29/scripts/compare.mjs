#!/usr/bin/env node
/** 汇总 v0.5.42(before，压缩方案) / v0.5.43(after，自然宽度+左靠) 的同一 Chrome harness 几何数据。 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const before = JSON.parse(readFileSync(resolve(root, 'evidence/before/result.json'), 'utf8'))
const after = JSON.parse(readFileSync(resolve(root, 'evidence/after/result.json'), 'utf8'))
const round = (n) => Math.round(n * 1000) / 1000
const range = (values) => ({ min: round(Math.min(...values)), max: round(Math.max(...values)), spread: round(Math.max(...values) - Math.min(...values)) })

function summarizeScenario(report, id) {
  const scenario = report.scenarios[id]
  if (scenario === undefined) return null
  const cards = scenario.cards
  const durations = cards.filter((card) => card.durationText !== null)
  const metricsOf = (kind) => cards.map((card) => card.metrics.find((metric) => metric.kind === kind)).filter(Boolean)
  return {
    cardWidth: cards[0]?.width ?? null,
    heightRange: range(cards.map((card) => card.height)),
    durationWidth: range(durations.map((card) => card.durationWidth)),
    durationWidthsByText: Object.fromEntries(durations.map((card) => [card.durationText, card.durationWidth])),
    valueWidthsByText: Object.fromEntries(durations.map((card) => [card.durationText, card.durationValueWidth])),
    firstCharInsetByText: Object.fromEntries(durations.map((card) => [card.durationText, card.firstCharInset])),
    firstCharInset: range(durations.map((card) => card.firstCharInset)),
    transforms: [...new Set(durations.map((card) => card.transform))],
    fontSizes: [...new Set(durations.map((card) => card.fontSize))],
    textAligns: [...new Set(durations.map((card) => card.textAlign))],
    rowsByText: Object.fromEntries(durations.map((card) => [card.durationText, card.rowCount])),
    rows: [...new Set(cards.map((card) => card.rowCount))].sort((a, b) => a - b),
    neighborWidths: Object.fromEntries(['steps', 'tokens', 'context', 'priority'].map((kind) => [kind, range(metricsOf(kind).map((metric) => metric.width))])),
    neighborRelX: Object.fromEntries(['steps', 'tokens', 'context', 'priority'].map((kind) => [kind, range(metricsOf(kind).map((metric) => metric.relX))])),
    maxOverlap: Math.max(0, ...cards.map((card) => card.overlap)),
  }
}

const ids = Object.keys(after.scenarios).filter((id) => id.startsWith('detailed-'))
const cases = {}
for (const id of ids) cases[id] = { before: summarizeScenario(before, id), after: summarizeScenario(after, id) }
const key = (id) => cases[id]
const natural = key('detailed-light-1440-natural')
const beforeLong = [...new Set(Object.values(natural.before.transforms).filter((value) => value !== 'none' && value !== ''))]
const afterLong = [...new Set(Object.values(natural.after.transforms).filter((value) => value !== 'none' && value !== ''))]
const summary = {
  generatedAt: new Date().toISOString(),
  before: { clientSha256: before.clientSha256, checks: before.checks, total: before.checks.pass + before.checks.fail },
  after: { clientSha256: after.clientSha256, checks: after.checks, total: after.checks.pass + after.checks.fail },
  keyScenarios: {
    'detailed-light-1440-natural': natural,
    'detailed-dark-1024-natural': key('detailed-dark-1024-natural'),
    'detailed-light-1440-252': key('detailed-light-1440-252'),
    'detailed-light-1440-164': key('detailed-light-1440-164'),
  },
  cases,
  conclusion: {
    beforeCompressionTransforms: beforeLong,
    afterCompressionTransforms: afterLong,
    beforeCapsuleWidthSpreadAt1440: natural.before.durationWidth.spread,
    afterCapsuleWidthSpreadAt1440: natural.after.durationWidth.spread,
    beforeWidthsByTextAt1440: natural.before.durationWidthsByText,
    afterWidthsByTextAt1440: natural.after.durationWidthsByText,
    beforeFirstCharInsetSpreadAt1440: natural.before.firstCharInset.spread,
    afterFirstCharInsetSpreadAt1440: natural.after.firstCharInset.spread,
    beforeFirstCharInsetByTextAt1440: natural.before.firstCharInsetByText,
    afterFirstCharInsetByTextAt1440: natural.after.firstCharInsetByText,
    beforeRowsByTextAt1440: natural.before.rowsByText,
    afterRowsByTextAt1440: natural.after.rowsByText,
  },
}
writeFileSync(resolve(root, 'evidence/comparison.json'), JSON.stringify(summary, null, 2) + '\n')
console.log(JSON.stringify(summary.conclusion, null, 2))
