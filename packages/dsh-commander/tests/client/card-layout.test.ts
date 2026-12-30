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

test('detailed card renders top → head → metrics strip → property grid → review panel → foot → actions', () => {
  const body = cardBody()
  const top = body.indexOf('dshc-board-card-top')
  const head = body.indexOf('dshc-board-card-head')
  const metrics = body.indexOf('<BoardCardMetrics')
  const identity = body.indexOf('dshc-board-card-identity')
  const roundWell = body.indexOf('dshc-round-well')
  const foot = body.indexOf('dshc-board-card-foot')
  const actions = body.indexOf('dshc-board-card-actions')
  assert.ok(top >= 0 && head > top && metrics > head && identity > metrics && roundWell > identity && foot > roundWell && actions > foot, `unexpected segment order: ${String(top)},${String(head)},${String(metrics)},${String(identity)},${String(roundWell)},${String(foot)},${String(actions)}`)
  // 旧 chips 行 / rail / data-rel-* 全部退役。
  assert.equal(body.includes('dshc-board-card-chips'), false)
  assert.equal(body.includes('dshc-rel-rail'), false)
  assert.equal(body.includes('dshc-rel-seg'), false)
  assert.equal(body.includes('data-rel-'), false)
})

test('top row + property grid are shared by every status column (no isReviewColumn gate)', () => {
  const body = cardBody()
  const top = between(body, 'dshc-board-card-top', 'dshc-board-card-head')
  const identity = between(body, 'dshc-board-card-identity', '{hasRoundSwitch || viewingHistory')
  assert.match(top, /\{workspaceChip\}/u)
  assert.match(top, /dshc-board-card-flags/u)
  assert.match(top, /\{cardBadges\}/u)
  assert.doesNotMatch(top, /isReviewColumn/u)
  assert.doesNotMatch(identity, /isReviewColumn/u)
  assert.match(identity, /board\.card\.requirement/u)
  assert.match(identity, /board\.card\.session/u)
})

test('review panel follows the property grid; non-review round status moves to the footer', () => {
  const body = cardBody()
  const panel = between(body, '{hasRoundSwitch || viewingHistory', '<BoardDependencyStrip')
  assert.match(panel, /dshc-review-panel/u)
  assert.match(panel, /data-role="review-panel"/u)
  assert.match(panel, /dshc-round-well/u)
  assert.match(panel, /dshc-round-well-label/u)
  assert.match(panel, /data-role="round-switch"/u)
  assert.match(panel, /data-role="round-well"/u)
  assert.match(panel, /dshc-round-state/u)
  assert.match(panel, /board\.round\.label/u)
  assert.match(panel, /board\.round\.stateCurrent/u)
  assert.match(panel, /dshc-concl-kw--board/u)
  const identity = between(body, 'dshc-board-card-identity', '{hasRoundSwitch || viewingHistory')
  assert.equal(identity.includes('data-role="round-switch"'), false)
  assert.equal(identity.includes('data-kind="round"'), false)
  const foot = between(body, 'dshc-board-card-foot', 'dshc-board-card-actions')
  assert.match(foot, /!hasRoundSwitch && hasRoundNumber/u)
  assert.match(foot, /data-kind="round"/u)
})

test('v0.5.38 round label: round=1 is shown in the footer; missing round and review round-switch keep old rules', () => {
  const body = cardBody()
  const foot = between(body, 'dshc-board-card-foot', 'dshc-board-card-actions')
  // 第 1 轮不再因 round=1 被隐藏；无有效轮次（undefined/非法）仍不显示「第 — 轮」。
  assert.match(SOURCE, /const hasRoundNumber = roundNumber\(task\.round\) !== '—'/u)
  assert.match(SOURCE, /const roundText = formatRound\(t, task\.round\)/u)
  assert.match(foot, /\{!hasRoundSwitch && hasRoundNumber \?/u)
  assert.equal(foot.includes('currentRoundNumber > 1'), false)
  // review round-switch 仍由 wheel 展示轮次，footer 不重复出第二个轮次标签。
  assert.match(foot, /!hasRoundSwitch && hasRoundNumber/u)
})

test('top row carries the workspace chip; property grid has only requirement/session icon + text', () => {
  const body = cardBody()
  const top = between(body, 'dshc-board-card-top', 'dshc-board-card-head')
  assert.match(top, /className="dshc-board-card-top-workspace" title=\{workspaceTitle\}/u)
  assert.match(top, /\{workspaceChip\}/u)
  assert.match(top, /dshc-board-card-flags/u)

  const identity = between(body, 'dshc-board-card-identity', '{hasRoundSwitch || viewingHistory')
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
    assert.equal(row.includes('dshc-board-card-identity-status'), false)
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
  assert.match(sessRow, /board\.card\.session/u)
  assert.equal(reqRow.includes('data-kind="priority"'), false)
  assert.equal(sessRow.includes('data-kind="round"'), false)
})

test('identity fields are filter toggle buttons that never open the drawer', () => {
  const body = cardBody()
  const identity = between(body, 'dshc-board-card-identity', '{hasRoundSwitch || viewingHistory')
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

test('property grid rows keep titles and ellipsizing text; priority/round moved out', () => {
  const body = cardBody()
  const identity = between(body, 'dshc-board-card-identity', '{hasRoundSwitch || viewingHistory')
  const top = between(body, 'dshc-board-card-top', 'dshc-board-card-head')
  assert.equal(identity.includes('dshc-board-card-identity-status'), false)
  assert.match(identity, /title=\{requirementTitle\}/u)
  assert.match(identity, /title=\{sessionRowTitle\}/u)
  assert.match(top, /title=\{workspaceTitle\}/u)
  // 会话命中时才追加 ×N，静止态不渲染计数。
  assert.match(identity, /sessionMatch && sessionGroupSize > 1/u)
})

test('top row carries action badges in both densities; head carries only the title (toggle moved to metrics)', () => {
  const body = cardBody()
  const top = between(body, 'dshc-board-card-top', 'dshc-board-card-head')
  const head = between(body, 'dshc-board-card-head', '<BoardCardMetrics')
  assert.match(top, /dshc-board-card-flags/u)
  assert.match(top, /\{ownerTag\}/u)
  assert.match(top, /\{cardBadges\}/u)
  assert.doesNotMatch(head, /cardBadges/u)
  assert.match(head, /dshc-board-card-title/u)
  assert.doesNotMatch(head, /<BoardCardDensityToggle/u)
  assert.equal(body.includes('dshc-board-card-compact-workspace'), false)
  assert.equal(body.includes('BoardActivityCompact'), false)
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

test('body metrics strip carries duration/steps/tokens/context/agents/capability/priority; footer keeps time and round only', () => {
  const body = cardBody()
  const top = between(body, 'dshc-board-card-top', 'dshc-board-card-head')
  const foot = between(body, 'dshc-board-card-foot', 'dshc-board-card-actions')
  assert.equal(top.includes('runStat'), false)
  assert.equal(top.includes('dshc-board-card-run-badge'), false)
  assert.match(top, /data-flag-count=\{flagCount\}/u)
  assert.match(body, /<BoardCardMetrics/u)
  assert.ok(body.indexOf('<BoardCardMetrics') > body.indexOf('dshc-board-card-head'))
  assert.ok(body.indexOf('<BoardCardMetrics') < body.indexOf('dshc-board-card-identity'))
  assert.match(foot, /dshc-board-card-run-group/u)
  assert.match(foot, /dshc-board-card-when/u)
  assert.equal(foot.includes('dshc-board-card-cap'), false)
  assert.equal(foot.includes('data-field="capability"'), false)
  assert.equal(foot.includes('data-when-sep'), false)
  assert.equal(foot.includes('dshc-board-card-steps'), false)
  assert.doesNotMatch(foot, /className="dshc-board-card-run"/u)
  assert.match(SOURCE, /const capabilityBadge = boardCapabilityBadge\(task\)/u)
  assert.match(body, /capability=\{capabilityBadge\}/u)

  const metrics = between(SOURCE, 'function BoardCardMetrics', 'function BoardWorkspaceMultiSelect')
  assert.match(metrics, /formatRunDurationCompact\(elapsed\)/u)
  assert.match(metrics, /board\.card\.stepsHint/u)
  // 本轮 Token 改为 M/B 格式（§2.2）：chip / 浮窗用新语义，不再写旧 tokenHint（含上下文窗口）。
  assert.match(metrics, /board\.metricTip\.chip\.tokensTotal/u)
  assert.match(metrics, /board\.metricTip\.chip\.tokensPartial/u)
  assert.match(metrics, /board\.metricTip\.chip\.tokensMain/u)
  assert.match(metrics, /runtime\.roundTokensTotal \?\? runtime\.roundTokens/u)
  assert.match(metrics, /formatRoundTokens\(roundTokenValue\)/u)
  assert.match(metrics, /kind="tokens"/u)
  assert.match(metrics, /BoardMetricIcon kind="tokens"/u)
  assert.match(metrics, /kind="priority"/u)
  assert.equal(SOURCE.includes('BoardMetricIcon kind="priority"'), false)
  assert.match(metrics, /kind="capability"/u)
  assert.match(metrics, /BoardMetricIcon kind="capability"/u)
  assert.match(metrics, /boardCapabilityCountText\(capability\)/u)
  assert.doesNotMatch(metrics, /capability\.total - capability\.enabled/u)
  assert.match(metrics, /board\.card\.durationHint/u)
  assert.match(metrics, /board\.card\.priorityHint/u)
  assert.match(metrics, /valueClassName="dshc-board-card-run"/u)
  assert.match(metrics, /valueClassName="dshc-board-card-steps"/u)
  assert.match(metrics, /valueClassName="dshc-board-card-tokens"/u)
})

test('runtime metrics leave flagCount; footer order is time → optional round (capability moved to metrics)', () => {
  const body = cardBody()
  const foot = between(body, 'dshc-board-card-foot', 'dshc-board-card-actions')
  assert.ok(foot.indexOf('dshc-board-card-when') < foot.indexOf('dshc-round-metric'))
  assert.equal(foot.includes('capability'), false)
  assert.equal(SOURCE.includes('const runStat = showsRun'), false)
  assert.match(SOURCE, /const flagCount = cardBadges\.length \+ \(ownerTag === null \? 0 : 1\)/u)
  assert.match(body, /\{ownerTag\}\s*\{cardBadges\}/u)
  assert.match(body, /ownerTag === null && cardBadges\.length === 0/u)
  assert.match(foot, /!hasRoundSwitch && hasRoundNumber/u)
  assert.match(foot, /dshc-round-metric/u)
})

test('context metric lives in the body metrics strip; showsContext logic is preserved', () => {
  const body = cardBody()
  assert.equal(body.includes('<BoardContextUsage'), false)
  const identity = between(body, 'dshc-board-card-identity', '{hasRoundSwitch || viewingHistory')
  assert.equal(identity.includes('BoardContextUsage'), false)
  // 全状态生效：不再由 showsRun 限定；待派发/受阻/待验收/已验收走 Host 的 sessionContext。
  assert.match(SOURCE, /const showsContext = isPrimarySession && \(sessionId \?\? ''\) !== '' && contextUsage !== undefined/u)
  assert.match(SOURCE, /task\.sessionContext === undefined/u)
  assert.match(SOURCE, /task\.sessionContext\.pct/u)
  assert.match(SOURCE, /showsRun && task\.runtime !== undefined/u)
  assert.match(SOURCE, /sessionContextView \?\? runtimeContext/u)
  const metrics = between(SOURCE, 'function BoardCardMetrics', 'function BoardWorkspaceMultiSelect')
  assert.match(metrics, /showsContext && contextUsage\?\.pct !== undefined/u)
  assert.match(metrics, /contextUsage\.usedTokens/u)
  assert.match(metrics, /contextUsage\.windowTokens/u)
  assert.match(metrics, /board\.card\.contextUsageHint/u)
  assert.match(metrics, /board\.card\.contextUsageHintNoWindow/u)
  assert.match(metrics, /contextPct < 50 \? 'low' : contextPct < 80 \? 'mid' : 'high'/u)
  assert.match(metrics, /kind="context"/u)
  assert.match(metrics, /pct=\{contextPct\}/u)
  assert.match(metrics, /ariaLabel=\{hint\}/u)
})

test('card capability metric lives in the body metrics strip and never shows the degradation reason', () => {
  const body = cardBody()
  assert.equal(body.includes('capabilityDegraded'), false)
  assert.equal(body.includes('rank_failed'), false)
  assert.equal(body.includes('data-degraded'), false)
  assert.equal(body.includes('dshc-board-card-cap'), false)
  const metrics = between(SOURCE, 'function BoardCardMetrics', 'function BoardWorkspaceMultiSelect')
  assert.match(metrics, /capability !== undefined && capability !== null/u)
  assert.match(metrics, /t\('task\.capabilityNoSelection'\)/u)
  assert.match(metrics, /t\('task\.capabilityDegraded'\)/u)
  assert.match(metrics, /board\.metricTip\.chip\.capability/u)
  assert.equal(metrics.includes("t('task.capabilityCount'"), false)
  assert.match(metrics, /capability\.degraded && capability\.total === 0/u)
  // 数量文本由 boardCapabilityCountText 统一生产（degraded 且 0 数量 → 「—」，否则只显示 enabled）。
  assert.match(metrics, /value=\{countText\}/u)
  assert.doesNotMatch(metrics, /capability\.total - capability\.enabled/u)
})

test('v0.5.47 capability icon reuses the capability panel sparkle path; grid icon removed', () => {
  const icons = between(SOURCE, 'function BoardMetricIcon', 'function BoardMetric(')
  const capability = between(icons, "if (kind === 'capability')", 'return null')
  assert.match(capability, /viewBox="0 0 24 24"/u)
  assert.match(capability, /M12 2\.2 14\.1 9\.9 21\.8 12 14\.1 14\.1 12 21\.8 9\.9 14\.1 2\.2 12 9\.9 9\.9Z/u)
  assert.match(capability, /fill="currentColor"/u)
  assert.equal(capability.includes('<rect'), false, 'old grid icon must be gone from capability metric')
})

test('card actions do not occupy a permanent row', () => {
  const body = cardBody()
  const foot = body.indexOf('dshc-board-card-foot')
  const actions = body.indexOf('dshc-board-card-actions')
  assert.ok(foot >= 0 && actions > foot, 'actions should sit after the foot content')
})

test('v0.5.36 footer time: active queued/running/blocked use roundStartedAt; review window & createdAt fallback kept', () => {
  const body = cardBody()
  assert.match(SOURCE, /const activeRoundStart = isReviewColumn \? undefined : activeRoundStartOfCard\(task\)/u)
  assert.match(SOURCE, /const activeRoundTime = activeRoundStart === undefined \? '' : formatBoardTime\(activeRoundStart, \{ todayLabel: t\('board\.time\.today'\) \}\)/u)
  assert.match(SOURCE, /const cardTime = roundTimeText !== '' \? roundTimeText : activeRoundTime !== '' \? activeRoundTime : formatBoardTime\(task\.createdAt \?\? task\.lastActivityAt \?\? task\.updatedAt, \{ todayLabel: t\('board\.time\.today'\) \}\)/u)
  // 待验收的起止+时长分支与 hasRoundTime 保持不变。
  assert.match(SOURCE, /const roundTimeText = isReviewColumn \? formatRoundWindow\(viewedRoundStart, viewedRoundEnd, \{ todayLabel: t\('board\.time\.today'\) \}\) : ''/u)
  assert.match(SOURCE, /const hasRoundTime = roundTimeText !== ''/u)
  // 运行态单时间不拆 wheel 标签，沿用既有 data-round-time（仅在 hasRoundTime 时 true）语义。
  assert.match(body, /<span className="dshc-board-card-when" data-round-time=\{hasRoundTime \? 'true' : undefined\}>\{cardTime\}<\/span>/u)
})

test('review card shows the pending-report badge only for the auto-review sub-state', () => {
  // 徽标在卡片 article 之前的 cardBadges 里构建；标记本身挂在 article 的 data 属性上。
  assert.match(SOURCE, /isReportPendingTask\(task\)/u)
  assert.match(SOURCE, /data-tone="report"/u)
  assert.match(SOURCE, /board\.card\.pendingReport/u)
  assert.match(SOURCE, /board\.card\.pendingReportHint/u)
  assert.match(cardBody(), /data-report-pending=\{reportPending \? 'true' : 'false'\}/u)
})

test('running card shows the recovering badge only for awaitingAutoContinue (2026-12-29)', () => {
  assert.match(SOURCE, /isAutoContinueRecoveringTask\(task\)/u)
  assert.match(SOURCE, /data-tone="recovering"/u)
  assert.match(SOURCE, /board\.card\.recovering/u)
  assert.match(SOURCE, /board\.card\.recoveringHint/u)
  assert.match(cardBody(), /data-recovering=\{recovering \? 'true' : 'false'\}/u)
})

test('per-card density feeds the motion signature while global density keeps resetKey', () => {
  const signature = between(SOURCE, 'const motionSignature', 'useBoardMotion')
  // 单卡切换：有效密度进签名 → 触发一次 FLIP 事务。
  assert.match(signature, /boardCardDensity\(density, overrides, task\.id\)/u)
  // 全局切换：仍由 resetKey 先重测落位，避免把旧卡高当 FLIP 起点。
  assert.match(between(SOURCE, 'useBoardMotion({', '})'), /resetKey:\s*density/u)
})

test('per-card density toggle is one shared node inside the metrics strip, rendered after the last chip', () => {
  const body = cardBody()
  assert.equal((body.match(/<BoardCardDensityToggle/gu) ?? []).length, 1)
  const metricsAt = body.indexOf('<BoardCardMetrics')
  const toggleAt = body.indexOf('<BoardCardDensityToggle')
  const compactGuard = body.indexOf('{compact ? null : (')
  assert.ok(metricsAt >= 0 && toggleAt > metricsAt && toggleAt < compactGuard, 'toggle must be passed to BoardCardMetrics (shared by both densities)')
  assert.match(body, /<BoardCardDensityToggle\s+target=\{densityTarget\}/u)
  assert.match(body, /densityToggle=\{\(/u)
  assert.equal(body.includes('floating'), false)
  assert.equal(body.includes('dshc-board-card-action-sep'), false)
  assert.equal((body.match(/onClick=\{\(\) => \{ toggleCardDensity\(task\.id\) \}\}/gu) ?? []).length, 1)
  // BoardCardMetrics 把 {densityToggle} 放在 {metrics} 之后，同一个 .dshc-card-metrics 容器内。
  const metricsFn = between(SOURCE, 'function BoardCardMetrics', 'function BoardWorkspaceMultiSelect')
  assert.match(metricsFn, /className="dshc-card-metrics"/u)
  const metricsSlot = metricsFn.indexOf('{metrics}')
  const toggleSlot = metricsFn.indexOf('{densityToggle}', metricsSlot + 1)
  assert.ok(metricsSlot >= 0 && toggleSlot > metricsSlot, 'densityToggle must render after {metrics} inside .dshc-card-metrics')
  assert.match(metricsFn, /densityToggle\?: ReactNode/u)
  // 按钮本身：语义 label、目标形态 data 属性、阻止冒泡（不打开详情）。
  assert.match(SOURCE, /data-action="toggle-density"/u)
  assert.match(SOURCE, /data-target-density=\{target\}/u)
  assert.match(SOURCE, /aria-label=\{label\}/u)
  assert.match(SOURCE, /aria-expanded=\{target === 'compact'\}/u)
  assert.match(SOURCE, /event\.stopPropagation\(\); onClick\(\)/u)
})

test('compact shares top row, title and the metrics strip; only what follows metrics is gated by density', () => {
  const body = cardBody()
  const top = body.indexOf('dshc-board-card-top')
  const head = body.indexOf('dshc-board-card-head')
  const metrics = body.indexOf('<BoardCardMetrics')
  const guard = body.indexOf('{compact ? null : (', metrics)
  assert.ok(top >= 0 && head > top && metrics > head && guard > metrics, 'top → head → metrics → compact guard expected')
  assert.equal((body.match(/compact \? null :/gu) ?? []).length, 1)
  // 顶行在 compact 分支外：两种密度都渲染工作区 chip / flags / 标题 / 指标行。
  assert.equal(body.slice(0, metrics).includes('compact ? null : ('), false)
  assert.ok(body.slice(guard).includes('dshc-board-card-identity'))
  assert.ok(body.slice(guard).includes('dshc-board-card-foot'))
  assert.ok(body.slice(guard).includes('BoardContinueComposer'))
})

test('review card no longer renders independent continue dispatch; generic comment remains', () => {
  assert.equal(SOURCE.includes('action="continue"'), false)
  assert.match(SOURCE, /action="comment"/u)
  assert.match(SOURCE, /<CommentTray/u)
})

test('agents metric: one merged total chip (no subagents/teammates chips), ordered, zero-hidden, agents icon', () => {
  const metrics = between(SOURCE, 'function BoardCardMetrics', 'function BoardWorkspaceMultiSelect')
  const body = cardBody()
  assert.match(body, /members=\{isPrimarySession \? task\.sessionMembers : undefined\}/u)
  assert.match(SOURCE, /type BoardMetricKind = 'duration' \| 'steps' \| 'tokens' \| 'context' \| 'agents' \| 'capability' \| 'priority'/u)
  assert.match(metrics, /kind="agents"/u)
  assert.match(metrics, /BoardMetricIcon kind="agents"/u)
  assert.match(metrics, /members\?\.subagents/u)
  assert.match(metrics, /members\?\.teammates/u)
  assert.match(metrics, /agentCount > 0/u)
  assert.match(metrics, /board\.metricTip\.chip\.agents/u)
  // N = subagents（总数）；teammates 仅进 tooltip 明细，不再单独渲染。
  assert.match(metrics, /value=\{String\(agentCount\)\}/u)
  assert.match(metrics, /ariaLabel=\{t\('board\.metricTip\.chip\.agents', \{ n: String\(agentCount\), teammates: String\(teammateCount\) \}\)\}/u)
  assert.equal(metrics.includes('kind="subagents"'), false, 'old subagents chip must be gone')
  assert.equal(metrics.includes('kind="teammates"'), false, 'old teammates chip must be gone')
  assert.equal(metrics.includes('key="teammates"'), false, 'no second teammate metric entry')
  assert.equal(metrics.includes('key="subagents"'), false)
  // 相对顺序：context → agents → capability → priority → verdict。
  const iContext = metrics.indexOf('key="context"')
  const iAgents = metrics.indexOf('key="agents"')
  const iCapability = metrics.indexOf('key="capability"')
  const iPriority = metrics.indexOf('key="priority"')
  const iVerdict = metrics.indexOf('key="verdict"')
  assert.ok(iContext >= 0 && iAgents > iContext && iCapability > iAgents && iPriority > iCapability && iVerdict > iPriority, `unexpected order: ${String(iContext)},${String(iAgents)},${String(iCapability)},${String(iPriority)},${String(iVerdict)}`)
  // 线性图标进 .dshc-card-metric-icon wrapper（v0.5.29 垂直居中约定）；priority 仍是唯一纯文本。
  const icons = between(SOURCE, 'function BoardMetricIcon', 'function BoardMetric(')
  assert.match(icons, /kind === 'agents'[\s\S]*?<svg viewBox="0 0 16 16" fill="none" stroke="currentColor"/u)
  // 图标语义：DSH primitives 的 agents-outline（机器人）。
  assert.match(icons, /kind === 'agents'[\s\S]*?M11\.95 4\.45H12\.15/u)
  assert.equal(icons.includes("kind === 'teammates'"), false, 'old users-outline teammate icon must be gone')
  assert.equal(icons.includes("kind === 'subagents'"), false)
})
