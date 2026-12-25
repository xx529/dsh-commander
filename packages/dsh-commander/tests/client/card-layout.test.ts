/**
 * 看板任务卡 A2 三行身份回归（2026-12-08，第 2 轮定稿）。
 *
 * 结构：标题行 → 三行身份（工作区 / 需求 / 会话）→ 阻因 → 底行 → 操作。
 * 每行统一 ICON + 文本；需求/会话行右侧状态固定宽度，工作区行不占状态列。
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
  // 工作区 chip 提到卡片外构建（两种密度共用），身份行里只剩挂载点。
  assert.match(wsRow, /\{workspaceChip\}/u)
  const wsChip = workspaceChipSource()
  for (const row of [reqRow, sessRow]) {
    assert.match(row, /dshc-board-card-identity-icon/u)
    assert.match(row, /dshc-board-card-identity-text/u)
    assert.match(row, /dshc-board-card-identity-status/u)
  }
  assert.match(wsChip, /className="dshc-ws-chip"/u)
  assert.match(wsChip, /dshc-board-card-identity-icon/u)
  assert.match(wsChip, /dshc-board-card-identity-text/u)
  assert.match(wsChip, /<BoardIdentityIcon name="workspace"/u)
  // 工作区行不保留状态节点；chip 宽度随文本自适应，超出全板上限 196px / 行宽−30px 才截断。
  assert.equal(wsRow.includes('dshc-board-card-identity-status'), false)
  assert.match(reqRow, /<BoardIdentityIcon name="requirement"/u)
  assert.match(reqRow, /data-kind="priority"/u)
  assert.match(sessRow, /<BoardIdentityIcon name="session"/u)
  assert.match(sessRow, /data-kind="round"/u)
})

test('identity fields are filter toggle buttons that never open the drawer', () => {
  const body = cardBody()
  const identity = between(body, 'dshc-board-card-identity', 'dshc-board-card-block')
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

test('foot unified field order: time first → when-sep → BoardRunStat (duration/steps) → capability', () => {
  const body = cardBody()
  const foot = between(body, 'dshc-board-card-foot', 'dshc-board-card-actions')
  const whenAt = foot.indexOf('dshc-board-card-when')
  const sepAt = foot.indexOf('data-when-sep="true"')
  const runAt = foot.indexOf('<BoardRunStat')
  const capAt = foot.indexOf('dshc-board-card-cap')
  assert.ok(whenAt >= 0 && sepAt > whenAt && runAt > sepAt && capAt > runAt, 'order: time → sep → run stats → capability')
  assert.equal(foot.split('<BoardRunStat').length - 1, 1, 'shared footer: one BoardRunStat render point only')
  assert.match(foot, /所有状态统一的脚注字段顺序/u)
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
