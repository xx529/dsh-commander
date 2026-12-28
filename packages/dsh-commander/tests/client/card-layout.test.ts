/**
 * 看板任务卡「全列统一」结构回归（2026-12-25，v0.5.12）。
 *
 * 结构：顶行（工作区 chip 颜色底+文件夹 icon+文本 + 右侧角标）→ 独立标题 →
 * 两行属性网格（需求 / 会话，标签 + 文本 + 右侧状态）→ review 专属 well → 底行 → 操作。
 * 所有状态列共用同一模板；紧凑密度只保留标题 + 工作区两行。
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

/**
 * 工作区 chip 在卡片外先构建，详细卡与紧凑卡共用。
 * 因此工作区字段的 icon / 文本 / 筛选属性从这里取，需求与会话仍取身份行。
 */
function workspaceChipSource(): string {
  const start = SOURCE.indexOf('const workspaceChip = (')
  assert.ok(start >= 0, 'workspaceChip missing')
  const end = SOURCE.indexOf('const priorityText', start)
  assert.ok(end > start, 'workspaceChip not closed before priorityText')
  return SOURCE.slice(start, end)
}

test('detailed card renders top → head → property grid → round well → foot → actions', () => {
  const body = cardBody()
  const top = body.indexOf('dshc-board-card-top')
  const head = body.indexOf('dshc-board-card-head')
  const identity = body.indexOf('dshc-board-card-identity')
  const roundWell = body.indexOf('dshc-round-well')
  const foot = body.indexOf('dshc-board-card-foot')
  const actions = body.indexOf('dshc-board-card-actions')
  assert.ok(top >= 0 && head > top && identity > head && roundWell > identity && foot > roundWell && actions > foot, `unexpected segment order: ${String(top)},${String(head)},${String(identity)},${String(roundWell)},${String(foot)},${String(actions)}`)
  // 旧 chips 行 / rail / data-rel-* 全部退役。
  assert.equal(body.includes('dshc-board-card-chips'), false)
  assert.equal(body.includes('dshc-rel-rail'), false)
  assert.equal(body.includes('dshc-rel-seg'), false)
  assert.equal(body.includes('data-rel-'), false)
})

test('top row + property grid are shared by every status column (no isReviewColumn gate)', () => {
  const body = cardBody()
  const top = between(body, 'dshc-board-card-top', 'dshc-board-card-head')
  const identity = between(body, 'dshc-board-card-identity', '{hasRoundSwitch ? (')
  assert.match(top, /\{workspaceChip\}/u)
  assert.match(top, /dshc-board-card-flags/u)
  assert.match(top, /\{cardBadges\}/u)
  assert.doesNotMatch(top, /isReviewColumn/u)
  assert.doesNotMatch(identity, /isReviewColumn/u)
  assert.match(identity, /board\.card\.requirement/u)
  assert.match(identity, /board\.card\.session/u)
})

test('review-only round well follows the property grid; non-review keeps round status in the session row', () => {
  const body = cardBody()
  const well = between(body, '{hasRoundSwitch ? (', '{viewingHistory ? (')
  assert.match(well, /dshc-round-well/u)
  assert.match(well, /dshc-round-well-label/u)
  assert.match(well, /data-role="round-switch"/u)
  assert.match(well, /data-role="round-well"/u)
  assert.match(well, /dshc-round-state/u)
  assert.match(well, /board\.round\.label/u)
  assert.match(well, /board\.round\.stateCurrent/u)
  const identity = between(body, 'dshc-board-card-identity', '{hasRoundSwitch ? (')
  assert.equal(identity.includes('data-role="round-switch"'), false)
  assert.match(identity, /hasRoundSwitch \? null : \(/u)
  assert.match(identity, /data-kind="round"/u)
})

test('top row carries the workspace chip; property grid has only requirement/session with icon + text + status', () => {
  const body = cardBody()
  const top = between(body, 'dshc-board-card-top', 'dshc-board-card-head')
  assert.match(top, /className="dshc-board-card-top-workspace" title=\{workspaceTitle\}/u)
  assert.match(top, /\{workspaceChip\}/u)
  assert.match(top, /dshc-board-card-flags/u)

  const identity = between(body, 'dshc-board-card-identity', '{hasRoundSwitch ? (')
  assert.equal(identity.includes('data-kind="workspace"'), false)
  const requirement = identity.indexOf('data-kind="requirement"')
  const session = identity.indexOf('data-kind="session"')
  assert.ok(requirement >= 0 && session > requirement, 'property grid row order')
  assert.equal((identity.match(/className="dshc-board-card-identity-row"/gu) ?? []).length, 2)

  const reqRow = identity.slice(requirement, session)
  const sessRow = identity.slice(session)
  for (const row of [reqRow, sessRow]) {
    assert.match(row, /dshc-board-card-identity-icon/u)
    assert.match(row, /dshc-board-card-identity-text/u)
    assert.match(row, /dshc-board-card-identity-status/u)
    assert.equal(row.includes('dshc-board-card-identity-label'), false)
    assert.match(row, /role="img"/u)
    assert.match(row, /aria-label=\{t\('board\.card\.(?:requirement|session)'\)\}/u)
  }
  assert.match(reqRow, /data-icon="requirement"/u)
  assert.match(reqRow, /<BoardIdentityIcon name="requirement"/u)
  assert.match(sessRow, /data-icon="session"/u)
  assert.match(sessRow, /<BoardIdentityIcon name="session"/u)
  const wsChip = workspaceChipSource()
  assert.match(wsChip, /className="dshc-ws-chip"/u)
  assert.match(wsChip, /dshc-board-card-identity-icon/u)
  assert.match(wsChip, /dshc-board-card-identity-text/u)
  assert.match(wsChip, /<BoardIdentityIcon name="workspace"/u)
  assert.match(wsChip, /data-tone=/u)
  assert.match(reqRow, /board\.card\.requirement/u)
  assert.match(reqRow, /data-kind="priority"/u)
  assert.match(sessRow, /board\.card\.session/u)
  assert.match(sessRow, /data-kind="round"/u)
})

test('identity fields are filter toggle buttons that never open the drawer', () => {
  const body = cardBody()
  const identity = between(body, 'dshc-board-card-identity', '{hasRoundSwitch ? (')
  const wsChip = workspaceChipSource()
  // 三处字段都是可点击元素，带独立筛选字段名与激活态（再点取消由 toggle 同一维度实现）。
  for (const field of ['requirement', 'session']) {
    assert.match(identity, new RegExp(`data-filter-field="${field}"`, 'u'))
  }
  assert.match(wsChip, /data-filter-field="workspace"/u)
  assert.match(wsChip, /data-filter-active=\{workspaceFilterActive/u)
  assert.match(identity, /data-filter-active=\{requirementFilterActive/u)
  assert.match(identity, /data-filter-active=\{sessionFilterActive/u)
  assert.match(wsChip, /toggleCardFilter\('workspaceId'/u)
  assert.match(identity, /toggleCardFilter\('requirement'/u)
  assert.match(identity, /toggleCardFilter\('sessionId'/u)
  // 字段点击必须阻止冒泡，否则会触发卡片 onClick 打开详情。工作区 chip 在卡片外定义。
  const fieldsSource = `${wsChip}\n${identity}`
  assert.ok((fieldsSource.match(/event\.stopPropagation\(\)/gu) ?? []).length >= 3)
  // 未设置需求/未绑定会话也归入「未设置」分组，保持和筛选器一致。
  assert.match(SOURCE, /requirement \?\? BOARD_FILTER_UNSET/u)
  assert.match(SOURCE, /BOARD_FILTER_UNSET : sessionId/u)
})

test('property grid rows keep titles, ellipsizing text, and right status nodes', () => {
  const body = cardBody()
  const identity = between(body, 'dshc-board-card-identity', '{hasRoundSwitch ? (')
  const top = between(body, 'dshc-board-card-top', 'dshc-board-card-head')
  assert.match(identity, /className="dshc-board-card-identity-status"/u)
  assert.match(identity, /title=\{requirementTitle\}/u)
  assert.match(identity, /title=\{sessionRowTitle\}/u)
  assert.match(top, /title=\{workspaceTitle\}/u)
  // 会话命中时才追加 ×N，静止态不渲染计数。
  assert.match(identity, /sessionMatch && sessionGroupSize > 1/u)
})

test('top row carries action badges; head carries only the title (+ compact ownerTag)', () => {
  const body = cardBody()
  const top = between(body, 'dshc-board-card-top', 'dshc-board-card-head')
  const head = between(body, 'dshc-board-card-head', 'dshc-board-card-compact-workspace')
  assert.match(top, /dshc-board-card-flags/u)
  assert.match(top, /\{ownerTag\}/u)
  assert.match(top, /\{cardBadges\}/u)
  assert.doesNotMatch(head, /cardBadges/u)
  assert.match(head, /compact && ownerTag !== null/u)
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

test('top flags carry the running runtime badge; foot keeps time and capability only', () => {
  const body = cardBody()
  const top = between(body, 'dshc-board-card-top', 'dshc-board-card-head')
  const foot = between(body, 'dshc-board-card-foot', 'dshc-board-card-actions')
  assert.match(top, /\{runStat\}/u)
  assert.match(top, /data-flag-count=\{flagCount\}/u)
  assert.match(foot, /dshc-board-card-run-group/u)
  assert.match(foot, /dshc-board-card-when/u)
  assert.match(foot, /dshc-board-card-cap/u)
  assert.equal(foot.includes('<BoardRunStat'), false)
  assert.equal(foot.includes('data-when-sep'), false)
  assert.equal(foot.includes('dshc-board-card-steps'), false)
  assert.doesNotMatch(foot, /className="dshc-board-card-run"/u)
  assert.ok(foot.indexOf('dshc-board-card-run-group') < foot.indexOf('dshc-board-card-cap'))

  const runStat = between(SOURCE, 'function BoardRunStat', 'function BoardFilterBar')
  assert.match(runStat, /formatRunDurationCompact\(elapsed\)/u)
  assert.match(runStat, /board\.card\.steps/u)
  assert.match(runStat, /title=\{t\('board\.card\.runStatTokens'/u)
  assert.match(runStat, /className="dshc-board-badge dshc-board-card-run-badge"/u)
  assert.match(runStat, /className="dshc-board-card-run"/u)
  assert.match(runStat, /dshc-board-card-run-sep/u)
  assert.match(runStat, /runtime\.roundTokens/u)
  assert.match(runStat, /formatTokenCount\(tokens\)/u)
  assert.match(runStat, /className="dshc-board-card-tokens"/u)
})

test('v0.5.19: runtime flag is counted in flagCount; footer order is time → capability', () => {
  const body = cardBody()
  const foot = between(body, 'dshc-board-card-foot', 'dshc-board-card-actions')
  assert.ok(foot.indexOf('dshc-board-card-when') < foot.indexOf('dshc-board-card-cap'))
  assert.match(SOURCE, /const runStat = showsRun/u)
  assert.match(SOURCE, /const flagCount = cardBadges\.length \+ \(ownerTag === null \? 0 : 1\) \+ \(runStat === null \? 0 : 1\)/u)
  assert.match(body, /\{ownerTag\}\s*\{cardBadges\}\s*\{runStat\}/u)
  assert.match(body, /ownerTag === null && cardBadges\.length === 0 && runStat === null/u)
})

test('v0.5.27: context chip follows the session title for every status with a current session', () => {
  const body = cardBody()
  const head = between(body, 'dshc-board-card-head', 'dshc-board-card-identity')
  assert.equal(head.includes('<BoardContextUsage'), false, 'context chip must not sit after the task title')
  const sessionRow = between(body, 'data-kind="session"', '{hasRoundSwitch ? null : (')
  const fieldCloseAt = sessionRow.indexOf('</button>')
  const contextAt = sessionRow.indexOf('<BoardContextUsage')
  assert.ok(fieldCloseAt >= 0 && contextAt > fieldCloseAt, 'context chip must follow the session title field')
  assert.match(sessionRow, /\{showsContext && contextUsage !== undefined \? \(\s*<BoardContextUsage usage=\{contextUsage\} t=\{t\} \/>\s*\) : null\}/u)
  // 全状态生效：不再由 showsRun 限定；待派发/受阻/待验收/已验收走 Host 的 sessionContext。
  assert.match(SOURCE, /const showsContext = isPrimarySession && \(sessionId \?\? ''\) !== '' && contextUsage !== undefined/u)
  assert.match(SOURCE, /task\.sessionContext === undefined/u)
  assert.match(SOURCE, /task\.sessionContext\.pct/u)
  assert.match(SOURCE, /showsRun && task\.runtime !== undefined/u)
  assert.match(SOURCE, /sessionContextView \?\? runtimeContext/u)
  const context = between(SOURCE, 'function BoardContextUsage', 'function BoardWorkspaceMultiSelect')
  assert.match(context, /usage\.pct/u)
  assert.match(context, /usage\.usedTokens/u)
  assert.match(context, /usage\.windowTokens/u)
  assert.match(context, /t\('board\.card\.contextUsage'/u)
  assert.match(context, /t\('board\.card\.contextUsageEmpty'\)/u)
  assert.match(context, /t\('board\.card\.contextUsageHint'/u)
  assert.match(context, /t\('board\.card\.contextUsageHintEmpty'\)/u)
  assert.match(context, /t\('board\.card\.contextUsageHintNoWindow'/u)
  assert.match(context, /data-known=\{pct === undefined \? 'false' : 'true'\}/u)
  assert.match(context, /aria-label=\{hint\}/u)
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

test('review card shows the pending-report badge only for the auto-review sub-state', () => {
  // 徽标在卡片 article 之前的 cardBadges 里构建；标记本身挂在 article 的 data 属性上。
  assert.match(SOURCE, /isReportPendingTask\(task\)/u)
  assert.match(SOURCE, /data-tone="report"/u)
  assert.match(SOURCE, /board\.card\.pendingReport/u)
  assert.match(SOURCE, /board\.card\.pendingReportHint/u)
  assert.match(cardBody(), /data-report-pending=\{reportPending \? 'true' : 'false'\}/u)
})

test('per-card density feeds the motion signature while global density keeps resetKey', () => {
  const signature = between(SOURCE, 'const motionSignature', 'useBoardMotion')
  // 单卡切换：有效密度进签名 → 触发一次 FLIP 事务。
  assert.match(signature, /boardCardDensity\(density, overrides, task\.id\)/u)
  // 全局切换：仍由 resetKey 先重测落位，避免把旧卡高当 FLIP 起点。
  assert.match(between(SOURCE, 'useBoardMotion({', '})'), /resetKey:\s*density/u)
})

test('per-card density toggle exists in both detailed action row and compact corner', () => {
  const body = cardBody()
  // 详细卡：操作区第一枚（视图动作）后接分隔线；紧凑卡：floating 右上按钮。
  assert.match(body, /<BoardCardDensityToggle\s+floating/u)
  assert.match(body, /<BoardCardDensityToggle\s+target=\{densityTarget\}/u)
  assert.match(body, /dshc-board-card-action-sep/u)
  assert.equal((body.match(/onClick=\{\(\) => \{ toggleCardDensity\(task\.id\) \}\}/gu) ?? []).length, 2)
  // 按钮本身：语义 label、目标形态 data 属性、阻止冒泡（不打开详情）。
  assert.match(SOURCE, /data-action="toggle-density"/u)
  assert.match(SOURCE, /data-target-density=\{target\}/u)
  assert.match(SOURCE, /aria-label=\{label\}/u)
  assert.match(SOURCE, /event\.stopPropagation\(\); onClick\(\)/u)
})
