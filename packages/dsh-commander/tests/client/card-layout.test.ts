/**
 * 看板任务卡 A2 三行身份回归（2026-12-08，第 2 轮定稿）。
 *
 * 结构：标题行 → 三行身份（工作区 / 需求 / 会话）→ 阻因 → 底行 → 操作。
 * 每行统一 ICON + 文本 + 右侧状态；右侧状态固定宽度，文本 flex:1 省略。
 * rail / data-rel-* / 旧 chips 行均已退役；依赖只由 DependencyOverlay 表达。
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

function between(body: string, from: string, to: string): string {
  const start = body.indexOf(from)
  assert.ok(start >= 0, `missing ${from}`)
  const end = body.indexOf(to, start + from.length)
  assert.ok(end > start, `${to} must follow ${from}`)
  return body.slice(start, end)
}

test('card renders head → three identity rows → foot in order', () => {
  const body = cardBody()
  const head = body.indexOf('dshc-board-card-head')
  const identity = body.indexOf('dshc-board-card-identity')
  const foot = body.indexOf('dshc-board-card-foot')
  assert.ok(head >= 0 && identity > head && foot > identity, `unexpected segment order: ${String(head)},${String(identity)},${String(foot)}`)
  // 旧 chips 行 / rail / data-rel-* 全部退役。
  assert.equal(body.includes('dshc-board-card-chips'), false)
  assert.equal(body.includes('dshc-rel-rail'), false)
  assert.equal(body.includes('dshc-rel-seg'), false)
  assert.equal(body.includes('data-rel-'), false)
})

test('identity rows are workspace / requirement / session, each with icon + text + status', () => {
  const body = cardBody()
  const identity = between(body, 'dshc-board-card-identity', 'dshc-board-card-block')
  const workspace = identity.indexOf('data-kind="workspace"')
  const requirement = identity.indexOf('data-kind="requirement"')
  const session = identity.indexOf('data-kind="session"')
  assert.ok(workspace >= 0 && requirement > workspace && session > requirement, 'identity row order')
  assert.equal((identity.match(/className="dshc-board-card-identity-row"/gu) ?? []).length, 3)

  const wsRow = identity.slice(workspace, requirement)
  const reqRow = identity.slice(requirement, session)
  const sessRow = identity.slice(session)
  for (const row of [reqRow, wsRow, sessRow]) {
    assert.match(row, /dshc-board-card-identity-icon/u)
    assert.match(row, /dshc-board-card-identity-text/u)
    assert.match(row, /dshc-board-card-identity-status/u)
  }
  assert.match(wsRow, /className="dshc-ws-chip"/u)
  assert.match(wsRow, /<BoardIdentityIcon name="workspace"/u)
  assert.match(wsRow, /<span className="dshc-board-card-identity-status" aria-hidden="true" \/>/u)
  assert.match(reqRow, /<BoardIdentityIcon name="requirement"/u)
  assert.match(reqRow, /data-kind="priority"/u)
  assert.match(sessRow, /<BoardIdentityIcon name="session"/u)
  assert.match(sessRow, /data-kind="round"/u)
})

test('identity rows use the fixed status column and ellipsizing text', () => {
  const body = cardBody()
  const identity = between(body, 'dshc-board-card-identity', 'dshc-board-card-block')
  // 文本区 flex:1 由样式锁定；这里锁定右侧状态使用固定类，不跟文本一起收缩。
  assert.match(identity, /className="dshc-board-card-identity-status"/u)
  assert.match(identity, /title=\{requirementTitle\}/u)
  assert.match(identity, /title=\{workspaceTitle\}/u)
  assert.match(identity, /title=\{sessionRowTitle\}/u)
  // 会话命中时才追加 ×N，静止态不渲染计数。
  assert.match(identity, /sessionMatch && sessionGroupSize > 1/u)
})

test('title row carries action badges only', () => {
  const body = cardBody()
  const head = between(body, 'dshc-board-card-head', 'dshc-board-card-identity')
  assert.match(head, /dshc-board-card-flags/u)
  for (const tone of ['pending', 'continue', 'queued']) {
    assert.ok(SOURCE.includes(`className="dshc-board-badge" data-tone="${tone}"`), `missing ${tone} badge`)
  }
  assert.equal(body.includes('dshc-board-badge'), false)
})

test('card never renders a status word or status node', () => {
  const body = cardBody()
  assert.equal(body.includes('statusLabelKey'), false)
  assert.equal(body.includes('dshc-board-card-status'), false)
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
  assert.match(runStat, /title=\{t\('board\.card\.runStat'/u)
})

test('card capability line shows only the count, never the degradation reason', () => {
  const body = cardBody()
  assert.equal(body.includes('capabilityDegraded'), false)
  assert.equal(body.includes('rank_failed'), false)
  assert.equal(body.includes('data-degraded'), false)
  assert.match(body, /t\('task\.capability'\)/u)
  assert.match(body, /capability\.degraded && capability\.total === 0/u)
})

test('card actions do not occupy a permanent row', () => {
  const body = cardBody()
  const foot = body.indexOf('dshc-board-card-foot')
  const actions = body.indexOf('dshc-board-card-actions')
  assert.ok(foot >= 0 && actions > foot, 'actions should sit after the foot content')
})
