#!/usr/bin/env node
/** 汇总 v0.5.40(before) / v0.5.41(after) 同一 Chrome harness 的几何数据。 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const before = JSON.parse(readFileSync(resolve(root, 'evidence/before/result.json'), 'utf8'))
const after = JSON.parse(readFileSync(resolve(root, 'evidence/after/result.json'), 'utf8'))
const range = (values) => ({ min: Math.round(Math.min(...values) * 1000) / 1000, max: Math.round(Math.max(...values) * 1000) / 1000, spread: Math.round((Math.max(...values) - Math.min(...values)) * 1000) / 1000 })

function summarizeScenario(report, id) {
  const scenario = report.scenarios[id]
  if (scenario === undefined) return null
  const cards = scenario.cards
  const metricsOf = (kind) => cards.map((card) => card.metrics.find((metric) => metric.kind === kind)).filter(Boolean)
  const widths = cards.map((card) => card.durationWidth)
  return {
    cardWidth: cards[0]?.width ?? null,
    cardHeightRange: range(cards.map((card) => card.height)),
    durationWidth: range(widths),
    durationWidthsByText: Object.fromEntries(cards.map((card) => [card.durationText, card.durationWidth])),
    rows: [...new Set(cards.map((card) => card.rowCount))],
    rowSignatures: new Set(cards.map((card) => card.layoutSignature)).size,
    neighborRelX: Object.fromEntries(['steps', 'tokens', 'context', 'priority'].map((kind) => [kind, range(metricsOf(kind).map((metric) => metric.relX))])),
    neighborRelY: Object.fromEntries(['steps', 'tokens', 'context', 'priority'].map((kind) => [kind, range(metricsOf(kind).map((metric) => metric.relY))])),
    durationTextByCard: Object.fromEntries(cards.map((card) => [card.id, card.durationText])),
  }
}

const ids = Object.keys(after.scenarios).filter((id) => id.startsWith('detailed-'))
const cases = {}
for (const id of ids) cases[id] = { before: summarizeScenario(before, id), after: summarizeScenario(after, id) }
const summary = {
  generatedAt: new Date().toISOString(),
  before: { clientSha256: before.clientSha256, checks: before.checks, total: before.checks.pass + before.checks.fail },
  after: { clientSha256: after.clientSha256, checks: after.checks, total: after.checks.pass + after.checks.fail },
  keyScenarios: {
    'detailed-light-1440-natural': cases['detailed-light-1440-natural'],
    'detailed-dark-1024-natural': cases['detailed-dark-1024-natural'],
    'detailed-light-1440-252': cases['detailed-light-1440-252'],
    'detailed-light-1440-164': cases['detailed-light-1440-164'],
  },
  cases,
  conclusion: {
    beforeDurationWidthSpreadAt1440: cases['detailed-light-1440-natural']?.before?.durationWidth?.spread ?? null,
    afterDurationWidthSpreadAt1440: cases['detailed-light-1440-natural']?.after?.durationWidth?.spread ?? null,
    beforeNeighborStepsXSpreadAt1440: cases['detailed-light-1440-natural']?.before?.neighborRelX?.steps?.spread ?? null,
    afterNeighborStepsXSpreadAt1440: cases['detailed-light-1440-natural']?.after?.neighborRelX?.steps?.spread ?? null,
  },
}
writeFileSync(resolve(root, 'evidence/comparison.json'), JSON.stringify(summary, null, 2) + '\n')
console.log(JSON.stringify({
  before: summary.before.checks,
  after: summary.after.checks,
  conclusion: summary.conclusion,
  natural1440: {
    before: summary.keyScenarios['detailed-light-1440-natural'].before,
    after: summary.keyScenarios['detailed-light-1440-natural'].after,
  },
}, null, 2))
