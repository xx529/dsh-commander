#!/usr/bin/env node
/** 汇总 v0.5.41(before) / v0.5.42(after) 同一 Chrome harness 的几何数据（同场景 id 对照）。 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const before = JSON.parse(readFileSync(resolve(root, 'evidence/before/result.json'), 'utf8'))
const after = JSON.parse(readFileSync(resolve(root, 'evidence/after/result.json'), 'utf8'))

const round = (n) => (n === null || n === undefined ? null : Math.round(n * 100) / 100)
function compact(s) {
  if (s === undefined) return null
  return {
    headerH: s.header ? s.header.h : 0,
    filtersH: s.filters ? s.filters.h : null,
    headH: s.head ? s.head.h : null,
    headRows: s.headRows,
    contentTop: s.content ? s.content.y : null,
    contentHeight: s.contentHeight,
    tabsH: s.tabsHeight ?? null,
    tabsRight: s.tabs ? s.tabs.right : null,
    tabsRightGapToFilters: s.tabsRightGapToFilters ?? null,
    tabsInsideFilters: s.tabsInsideFilters ?? null,
    filterToggleY: s.toggle ? s.toggle.y : null,
    filterToggleH: s.toggleHeight ?? null,
    densityH: s.densityHeight ?? null,
    inputW: s.inputWidth ?? null,
    maxPairOverlap: s.maxPairOverlap,
    scrollClipped: s.scrollClipped,
    outsideViewport: s.outsideViewport,
    outsideFilters: s.outsideFilters,
    bodyHasHorizontalOverflow: s.bodyHasHorizontalOverflow,
    filterHorizontalOverflow: s.filterHorizontalOverflow,
    view: s.view,
    dark: s.dark,
    density: s.boardDensity,
    width: s.width,
  }
}

const ids = Object.keys(after.scenarios)
const cases = {}
for (const id of ids) {
  const b = before.scenarios[id]
  const a = after.scenarios[id]
  if (b === undefined || a === undefined) continue
  cases[id] = {
    before: compact(b),
    after: compact(a),
    savedContentTop: round(b.content.y - a.content.y),
    contentHeightDelta: round(a.contentHeight - b.contentHeight),
  }
}

const keyIds = [
  'board-light-1440', 'board-dark-1440', 'board-light-1024', 'board-dark-1024',
  'board-light-900', 'board-light-800', 'board-light-720', 'board-light-640', 'board-light-560',
  'board-light-480', 'board-light-420', 'board-light-360', 'board-light-320',
  'board-dark-480',
  'board-open-light-1440', 'board-active-light-1440', 'board-active-light-1024',
  'board-compact-light-1440', 'board-compact-dark-1024',
  'trash-light-1440', 'trash-dark-1024', 'trash-light-480', 'trash-dark-360',
]
const key = Object.fromEntries(keyIds.filter((id) => cases[id] !== undefined).map((id) => [id, cases[id]]))
const widthDeltas = Object.fromEntries(
  ids.filter((id) => id.startsWith('board-light-')).map((id) => [id.replace('board-light-', ''), cases[id]?.savedContentTop ?? null]),
)

const summary = {
  generatedAt: new Date().toISOString(),
  before: { clientSha256: before.clientSha256, checks: before.checks },
  after: { clientSha256: after.clientSha256, checks: after.checks },
  key,
  boardLightSavedByWidth: widthDeltas,
  totals: {
    scenariosCompared: Object.keys(cases).length,
    afterOverlapScenarios: ids.filter((id) => after.scenarios[id].maxPairOverlap > 0).length,
    afterOverflowScenarios: ids.filter((id) => after.scenarios[id].bodyHasHorizontalOverflow || after.scenarios[id].filterHorizontalOverflow).length,
    afterClippedScenarios: ids.filter((id) => (after.scenarios[id].scrollClipped ?? []).length > 0 || (after.scenarios[id].outsideViewport ?? []).length > 0 || (after.scenarios[id].outsideFilters ?? []).length > 0).length,
  },
}
writeFileSync(resolve(root, 'evidence/comparison.json'), JSON.stringify(summary, null, 2) + '\n')
console.log(JSON.stringify({
  scenariosCompared: summary.totals.scenariosCompared,
  before1440: key['board-light-1440'].before,
  after1440: key['board-light-1440'].after,
  saved1440: key['board-light-1440'].savedContentTop,
  savedByWidth: widthDeltas,
  totals: summary.totals,
}, null, 2))
