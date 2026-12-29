#!/usr/bin/env node
/** 汇总 v0.5.43(before，自然宽) vs v0.5.44(after，占位长度预设固定宽) 的 Chrome harness 几何数据。 */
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
  const groups = new Map()
  for (const card of durations) {
    const len = card.durationText.length
    if (!groups.has(len)) groups.set(len, [])
    groups.get(len).push(card)
  }
  return {
    cardWidth: cards[0]?.width ?? null,
    heightRange: range(cards.map((card) => card.height)),
    durationWidth: range(durations.map((card) => card.durationWidth)),
    durationWidthsByText: Object.fromEntries(durations.map((card) => [card.durationText, card.durationWidth])),
    valueWidthsByText: Object.fromEntries(durations.map((card) => [card.durationText, card.durationValueWidth])),
    placeholdersByText: Object.fromEntries(durations.map((card) => [card.durationText, card.placeholder])),
    firstCharInset: range(durations.map((card) => card.firstCharInset)),
    firstCharInsetByText: Object.fromEntries(durations.map((card) => [card.durationText, card.firstCharInset])),
    transforms: [...new Set(durations.map((card) => card.transform))],
    fontSizes: [...new Set(durations.map((card) => card.fontSize))],
    textAligns: [...new Set(durations.map((card) => card.textAlign))],
    rowsByText: Object.fromEntries(durations.map((card) => [card.durationText, card.rowCount])),
    neighborWidths: Object.fromEntries(['steps', 'tokens', 'context', 'priority'].map((kind) => [kind, range(metricsOf(kind).map((metric) => metric.width))])),
    maxOverlap: Math.max(0, ...cards.map((card) => card.overlap)),
    buckets: [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([len, rows]) => ({
      len,
      widths: range(rows.map((row) => row.durationWidth)),
      rights: range(rows.map((row) => row.durationRight)),
      starts: range(rows.map((row) => row.firstCharInset)),
    })),
  }
}

function summarizeNoTnum(report, id) {
  const data = report.noTnum?.[id]
  if (data === undefined) return null
  return {
    groups: data.groups,
    cards: data.cards.map((card) => ({ text: card.text, width: card.width, right: card.right, valueWidth: card.valueWidth, textWidth: card.textWidth, firstCharInset: card.firstCharInset, transform: card.transform })),
    bucketMaxWidthSpread: Math.max(0, ...data.groups.map((g) => Number(g.widths.split('..')[1]) - Number(g.widths.split('..')[0]))),
    bucketMaxRightSpread: Math.max(0, ...data.groups.map((g) => Number(g.rights.split('..')[1]) - Number(g.rights.split('..')[0]))),
  }
}

const ids = Object.keys(after.scenarios).filter((id) => id.startsWith('detailed-'))
const cases = {}
for (const id of ids) cases[id] = { before: summarizeScenario(before, id), after: summarizeScenario(after, id), noTnumBefore: summarizeNoTnum(before, id), noTnumAfter: summarizeNoTnum(after, id) }
const key = (id) => cases[id]
const natural = key('detailed-light-1440-natural')
const summary = {
  generatedAt: new Date().toISOString(),
  before: { clientSha256: before.clientSha256, checks: before.checks, total: before.checks.pass + before.checks.fail },
  after: { clientSha256: after.clientSha256, checks: after.checks, total: after.checks.pass + after.checks.fail },
  keyScenarios: { 'detailed-light-1440-natural': natural, 'detailed-dark-1024-natural': key('detailed-dark-1024-natural'), 'detailed-light-1440-164': key('detailed-light-1440-164') },
  cases,
  conclusion: {
    beforeNormalWidthsAt1440: natural.before.durationWidthsByText,
    afterNormalWidthsAt1440: natural.after.durationWidthsByText,
    beforePlaceholderAt1440: natural.before.placeholdersByText,
    afterPlaceholderAt1440: natural.after.placeholdersByText,
    beforeNoTnumBucketsAt1440: natural.noTnumBefore?.groups ?? null,
    afterNoTnumBucketsAt1440: natural.noTnumAfter?.groups ?? null,
    beforeNoTnumMaxWidthSpread: natural.noTnumBefore?.bucketMaxWidthSpread ?? null,
    afterNoTnumMaxWidthSpread: natural.noTnumAfter?.bucketMaxWidthSpread ?? null,
    beforeNoTnumMaxRightSpread: natural.noTnumBefore?.bucketMaxRightSpread ?? null,
    afterNoTnumMaxRightSpread: natural.noTnumAfter?.bucketMaxRightSpread ?? null,
    beforeFirstCharInsetSpread: natural.before.firstCharInset.spread,
    afterFirstCharInsetSpread: natural.after.firstCharInset.spread,
    beforeTransforms: natural.before.transforms,
    afterTransforms: natural.after.transforms,
    beforeRows: natural.before.rowsByText,
    afterRows: natural.after.rowsByText,
  },
}
writeFileSync(resolve(root, 'evidence/comparison.json'), JSON.stringify(summary, null, 2) + '\n')
console.log(JSON.stringify(summary.conclusion, null, 2))
