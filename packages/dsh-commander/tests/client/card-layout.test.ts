/**
 * 看板任务卡 A v3 三段结构回归（2026-12-04，设计卡 task_mx8ds9y6cd7098）。
 *
 * 设计基线：docs/design/board-card-layout/variant-a-layered.html
 * 1. 标题行（标题 + 仅动作徽标）→ 胶囊行（工作区 / 优先级 / 第 N 轮）→ 底行。
 * 2. 卡内不展示状态：没有状态词/状态节点，queued 只用「排队中」徽标补偿泳道。
 * 3. 底行把运行时长与步数合并成一组，绝对时间跟在尾部，能力计数在右端。
 *
 * 这里直接扫描 JSX 源码，锁定结构顺序；样式尺寸与 hover 让位由
 * `board-styles.test.ts` 覆盖，真实 DOM 渲染由 client harness 覆盖。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const SOURCE = readFileSync(fileURLToPath(new URL('../../src/client/BoardPage.tsx', import.meta.url)), 'utf8')

function cardBody(): string {
  const start = SOURCE.indexOf('<article')
  assert.ok(start >= 0, 'card article missing')
  const end = SOURCE.indexOf('</article>', start)
  assert.ok(end > start, 'card article not closed')
  return SOURCE.slice(start, end)
}

/** 取某段 class 之后到下一个段的区间，用于断言「谁在谁里面」。 */
function between(body: string, from: string, to: string): string {
  const start = body.indexOf(from)
  assert.ok(start >= 0, `missing ${from}`)
  const end = body.indexOf(to, start)
  assert.ok(end > start, `${to} must follow ${from}`)
  return body.slice(start, end)
}

test('card renders the three segments in order: head → chips → foot', () => {
  const body = cardBody()
  const head = body.indexOf('dshc-board-card-head')
  const chips = body.indexOf('dshc-board-card-chips')
  const foot = body.indexOf('dshc-board-card-foot')
  assert.ok(head >= 0 && chips > head && foot > chips, `unexpected segment order: ${String(head)},${String(chips)},${String(foot)}`)
  // 旧的两行 meta / 状态节点已退役。
  assert.equal(body.includes('dshc-board-card-meta'), false)
  assert.equal(body.includes('dshc-board-card-chip-group'), false)
  assert.equal(body.includes('dshc-board-card-status'), false)
})

test('chips row carries exactly workspace, priority and round', () => {
  const body = cardBody()
  const chips = between(body, 'dshc-board-card-chips', 'dshc-board-card-foot')
  assert.match(chips, /className="dshc-board-card-workspace"/u)
  assert.match(chips, /className="dshc-board-priority"/u)
  assert.match(chips, /className="dshc-board-round"/u)
  // 轮次不再贴到行尾，而是与另两枚同组；工作区也仍在第一枚。
  assert.ok(chips.indexOf('dshc-board-card-workspace') < chips.indexOf('dshc-board-priority'))
  assert.ok(chips.indexOf('dshc-board-priority') < chips.indexOf('dshc-board-round'))
})

test('action badges live in the title row, not in a separate row', () => {
  const body = cardBody()
  const head = between(body, 'dshc-board-card-head', 'dshc-board-card-chips')
  assert.match(head, /dshc-board-card-flags/u)
  // 三个条件徽标由 cardBadges 收集，在标题行内渲染；标题行之外不再出现徽标。
  for (const tone of ['pending', 'continue', 'queued']) {
    assert.ok(SOURCE.includes(`className="dshc-board-badge" data-tone="${tone}"`), `missing ${tone} badge`)
  }
  assert.equal(body.includes('dshc-board-badge'), false)
})

test('card never renders a status word or status node', () => {
  const body = cardBody()
  assert.equal(body.includes('statusLabelKey'), false)
  assert.equal(body.includes('dshc-board-card-status'), false)
  // queued 是唯一保留的状态补偿徽标（并入运行中列后泳道无法区分）。
  assert.match(SOURCE, /task\.status === 'queued'\).*dshc-board-badge/u)
})

test('foot merges compact duration + steps + time and keeps capability on the right', () => {
  const body = cardBody()
  const foot = between(body, 'dshc-board-card-foot', 'dshc-board-card-actions')
  assert.match(foot, /dshc-board-card-run-group/u)
  assert.match(foot, /<BoardRunStat/u)
  assert.match(foot, /data-when-sep="true"/u)
  assert.match(foot, /dshc-board-card-when/u)
  assert.match(foot, /dshc-board-card-cap/u)
  assert.ok(foot.indexOf('dshc-board-card-run-group') < foot.indexOf('dshc-board-card-cap'))

  const runStat = between(SOURCE, 'function BoardRunStat', 'function BoardFilterBar')
  assert.match(runStat, /formatRunDurationCompact\(elapsed\)/u)
  assert.match(runStat, /board\.card\.steps/u)
  // 完整「5 分 15 秒」只做 tooltip，不再作为底行主文案。
  assert.match(runStat, /title=\{t\('board\.card\.runStat'/u)
})

test('card capability line shows only the count, never the degradation reason', () => {
  const body = cardBody()
  // 降级/原因/错误码只在任务 state 与明细里，卡片不渲染。
  assert.equal(body.includes('capabilityDegraded'), false)
  assert.equal(body.includes('rank_failed'), false)
  assert.equal(body.includes('data-degraded'), false)
  // 数量仍沿用「能力 (enabled/total)」；0 数量用「—」占位由渲染分支保证。
  assert.match(body, /t\('task\.capability'\)/u)
  assert.match(body, /capability\.degraded && capability\.total === 0/u)
})

test('card actions do not occupy a permanent row', () => {
  const body = cardBody()
  const foot = body.indexOf('dshc-board-card-foot')
  const actions = body.indexOf('dshc-board-card-actions')
  assert.ok(foot >= 0 && actions > foot, 'actions should sit after the foot content')
})
