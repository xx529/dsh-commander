/**
 * Pure unit tests for the M2 board helpers (column mapping, legal drag
 * transitions, PATCH payloads) per
 * docs/architecture/m2m3-contract-patch.md §2.2–§2.5.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BOARD_COLUMNS, BOARD_PRIORITIES, BOARD_READ_STORAGE_KEY, boardColumnCounts, TASK_STAGES, acceptanceSummary, boardColumnOf, buildBoardPatch, buildTaskFeed, buildTaskRounds,
  canAcceptTask, canArchiveTask, canCancelTask, canPauseTask, canRepairReply, blockDisplayText, canRestoreTask, formatBoardTime, formatClockTime, formatDayLabel, formatRunDurationCompact, groupBoardTasks,
  hasPendingDispatch, isReportPendingTask, isReviewTaskUnread, markBoardTaskSeen, newBoardRequestId, newEditId, normalizeBoardReadMap, parseBoardReadMap, priorityLabelKey, readStoredBoardRead,
  reconcileReviewAnchors, sameLocalDay, shouldCollapseSummary,
  sortColumnTasks, sortProposedColumnTasks, boardStatusEnteredAt, statusLabelKey, storeBoardRead, taskStage, taskStageBlocked, taskTerminal, trashTasks, waitingFor,
  DEFAULT_BOARD_COLUMN_FR, archiveCount, archiveMonthBounds, archiveMonthKey, dependencyClosure, dependencyEdgePath, dependencyHighlightChain,
  visibleDependencyEdges, isBoardCardVisibleInClips,
  dependencyEdgeCurve, dependencyEdgePointAt, dependencyEdgeLabelWidth, placeDependencyLabel,
  DEPENDENCY_LABEL_GLYPH_WIDTH, DEPENDENCY_LABEL_HEIGHT, DEPENDENCY_LABEL_FULL_MIN_WIDTH,
  isStartedTaskStatus, edgeWaitsNextRound,
  buildBoardSessionIndex, sessionHighlightChain, boardVisibleTasks,
  boardHighlightGroups, boardWorkspaceCounts,
  BOARD_HOVER_CLEAR_MS, createHoverHysteresis,
  boardRequirementKey, boardRequirementOptions,
  BOARD_SESSION_HINT_MAX, boardSessionHint,
  downstreamCounts, groupArchiveByMonthDay, normalizeBoardColumnFr, resizeBoardColumnFr,
  EMPTY_BOARD_FILTER, boardCapabilityBadge, boardCapabilityCountText, boardFilterTaskTime, boardFilterTimeBounds,
  boardWorkspaceOptions, boardWorkspaceFilterOptions, boardWorkspaceFilterSummary,
  toggleBoardWorkspaceSelection, boardFilterActiveCount, filterBoardTasks, hasBoardFilter, matchesBoardFilter, parseBoardFilterDate,
  BOARD_FILTER_UNSET, boardRequirementFilterOptions, boardSessionFilterOptions, toggleBoardFilterValue,
  boardKeywordFields, boardKeywordMatch, boardKeywordSegments, normalizeBoardKeyword,
  BOARD_HIDDEN_STORAGE_KEY, normalizeBoardHidden, toggleBoardHidden, boardVisibleColumns,
  visibleBoardColumnFr, applyVisibleBoardColumnFr,
  BOARD_DENSITY_STORAGE_KEY, normalizeBoardDensity, readStoredBoardDensity, storeBoardDensity,
  BOARD_DENSITY_OVERRIDES_STORAGE_KEY, normalizeBoardDensityOverrides, parseBoardDensityOverrides,
  readStoredBoardDensityOverrides, storeBoardDensityOverrides, boardCardDensity, toggleBoardCardDensity,
  storeBoardDensityPref, workspaceDisplayName, readableWorkspaceName,
} from '../../src/client/board.ts'
import { WORKSPACE_TONE_COUNT, assignWorkspaceTones, workspacePreferredTone } from '../../src/client/board-colors.ts'
import type { TaskDetailView, TaskSessionLinkView, TaskView } from '../../src/client/types.ts'

function task(overrides: Partial<TaskView> & { id: string }): TaskView {
  return { status: 'draft', updatedAt: 1_000, ...overrides }
}

test('five columns map the frozen statuses and trash is separate', () => {
  assert.deepEqual(BOARD_COLUMNS.map(column => column.id), ['proposed', 'running', 'blocked', 'review', 'done'])
  assert.equal(boardColumnOf('draft'), 'proposed')
  assert.equal(boardColumnOf('proposed'), 'proposed')
  // 2026-12-03：queued 并入运行中列，状态机仍保留 queued。
  assert.equal(boardColumnOf('queued'), 'running')
  assert.equal(boardColumnOf('running'), 'running')
  assert.equal(boardColumnOf('blocked'), 'blocked')
  assert.equal(boardColumnOf('review'), 'review')
  assert.equal(boardColumnOf('done'), 'done')
  assert.equal(boardColumnOf('archived'), 'trash')
  assert.equal(boardColumnOf('cancelled'), 'trash')
  assert.equal(boardColumnOf('weird'), 'unknown')
  assert.equal(boardColumnOf(undefined), 'unknown')
})

test('cancel is available for non-terminal tasks only; dependency badges derive from Host fields', () => {
  for (const status of ['draft', 'proposed', 'queued', 'running', 'blocked', 'review']) {
    assert.equal(canCancelTask(task({ id: 't', status })), true)
  }
  for (const status of ['done', 'cancelled', 'archived']) {
    assert.equal(canCancelTask(task({ id: 't', status })), false)
  }
  assert.deepEqual(waitingFor(task({ id: 't', waitingFor: ['a', 'b'] })), ['a', 'b'])
  assert.equal(hasPendingDispatch(task({ id: 't', pendingDispatch: true })), true)
  assert.equal(hasPendingDispatch(task({ id: 't' }), ['t']), true)
  assert.equal(hasPendingDispatch(task({ id: 't' }), ['other']), false)
})

test('groupBoardTasks: 待派发按创建时间降序，其余列按进入当前状态时间降序', () => {
  const grouped = groupBoardTasks([
    task({ id: 'p1', status: 'proposed', createdAt: 50, statusEnteredAt: 1 }),
    task({ id: 'p2', status: 'proposed', createdAt: 10, statusEnteredAt: 9 }),
    task({ id: 'p3', status: 'draft', createdAt: 30, statusEnteredAt: 100 }),
    task({ id: 'q1', status: 'queued', createdAt: 20, statusEnteredAt: 7 }),
    task({ id: 'q2', status: 'queued', createdAt: 40, statusEnteredAt: 3 }),
    task({ id: 'r1', status: 'running', createdAt: 10, statusEnteredAt: 20 }),
    task({ id: 'r2', status: 'running', createdAt: 30, statusEnteredAt: 50 }),
    task({ id: 'b1', status: 'blocked', createdAt: 40, statusEnteredAt: 4 }),
    task({ id: 'b2', status: 'blocked', createdAt: 20, statusEnteredAt: 8 }),
    task({ id: 'v1', status: 'review', createdAt: 30, statusEnteredAt: 60 }),
    task({ id: 'v2', status: 'review', createdAt: 10, statusEnteredAt: 90 }),
    task({ id: 'd1', status: 'done', createdAt: 20, statusEnteredAt: 70 }),
    task({ id: 'tr1', status: 'archived', createdAt: 1 }),
  ])
  // 待派发（draft+proposed）只按创建时间降序：50 → 30 → 10，与进入状态时间无关。
  assert.deepEqual(grouped.proposed.map(row => row.id), ['p1', 'p3', 'p2'])
  // queued 与 running 同列，统一按进入当前状态的时间降序（50/20/7/3），不把 queued 特殊置顶/置底。
  assert.deepEqual(grouped.running.map(row => row.id), ['r2', 'r1', 'q1', 'q2'])
  assert.deepEqual(grouped.blocked.map(row => row.id), ['b2', 'b1'])
  assert.deepEqual(grouped.review.map(row => row.id), ['v2', 'v1'])
  assert.deepEqual(grouped.done.map(row => row.id), ['d1'])
  // 回收站仍不进五列。
  assert.equal(grouped.proposed.some(row => row.id === 'tr1'), false)
})

test('trash listing keeps archived/cancelled sorted by createdAt ascending', () => {
  const rows = trashTasks([
    task({ id: 'a', status: 'archived', createdAt: 1, updatedAt: 9 }),
    task({ id: 'c', status: 'cancelled', createdAt: 3, updatedAt: 3 }),
    task({ id: 'x', status: 'running', createdAt: 2, updatedAt: 9 }),
  ])
  assert.deepEqual(rows.map(row => row.id), ['a', 'c'])
  assert.equal(canArchiveTask(task({ id: 't', status: 'review' })), true)
  assert.equal(canArchiveTask(task({ id: 't', status: 'done' })), true)
  assert.equal(canArchiveTask(task({ id: 't', status: 'running' })), false)
  assert.equal(canRestoreTask(task({ id: 't', status: 'archived' })), true)
  assert.equal(canRestoreTask(task({ id: 't', status: 'cancelled' })), true)
  for (const status of ['draft', 'proposed', 'queued', 'running', 'blocked', 'review', 'done']) {
    assert.equal(canRestoreTask(task({ id: 't', status })), false, status)
  }
})

test('quick accept is offered only for review cards (with or without dependents)', () => {
  assert.equal(canAcceptTask(task({ id: 't', status: 'review' })), true)
  assert.equal(canAcceptTask(task({ id: 't', status: 'review', hasPendingDependents: true })), true)
  for (const status of ['draft', 'proposed', 'queued', 'running', 'blocked', 'done', 'cancelled', 'archived']) {
    assert.equal(canAcceptTask(task({ id: 't', status })), false, status)
  }
})

test('补投回报只在 running 且 Host 确认回合已停时显示', () => {
  const runtime = (sessionRunning: boolean, turnStateKnown = true) => ({
    round: 1, startedAt: 1, elapsedMs: 10, steps: 2, sessionRunning, sessionLive: true, turnStateKnown,
  })
  assert.equal(canRepairReply(task({ id: 't', status: 'running', primarySessionId: 'session-1', runtime: runtime(false) })), true)
  // 正常在跑：不显示。
  assert.equal(canRepairReply(task({ id: 't', status: 'running', primarySessionId: 'session-1', runtime: runtime(true) })), false)
  // 读不到会话事件：不凭 lastActivityAt 猜。
  assert.equal(canRepairReply(task({ id: 't', status: 'running', primarySessionId: 'session-1', runtime: runtime(false, false) })), false)
  // 旧 Host 没有 runtime：不显示。
  assert.equal(canRepairReply(task({ id: 't', status: 'running', primarySessionId: 'session-1' })), false)
  for (const status of ['draft', 'proposed', 'queued', 'blocked', 'review', 'done', 'cancelled', 'archived']) {
    assert.equal(canRepairReply(task({ id: 't', status, primarySessionId: 'session-1', runtime: runtime(false) })), false, status)
  }
  // 待报（回合结束自动进 review）：回合已停，允许补投回报。
  assert.equal(canRepairReply(task({ id: 't', status: 'review', primarySessionId: 'session-1', reportPending: { since: 1 } })), true)
  assert.equal(canRepairReply(task({ id: 't', status: 'review', reportPending: { since: 1 } })), false)
})

test('buildBoardPatch only emits metadata fields (never status)', () => {
  const patch = buildBoardPatch('priority', 'high', { editId: 'edit_abc', requestId: 'req_abc' })
  assert.deepEqual(patch, { field: 'priority', value: 'high', editId: 'edit_abc', requestId: 'req_abc' })
  const minted = buildBoardPatch('priority', 'high')
  assert.match(minted.editId, /^edit_[0-9a-f]{32}$/u)
  assert.match(minted.requestId, /^req_board_[0-9a-f]{16}$/u)
  assert.match(newEditId(), /^edit_[0-9a-f]{32}$/u)
  assert.match(newBoardRequestId(), /^[A-Za-z0-9_-]{8,64}$/u)
})

test('label helpers and priorities cover the contract enums', () => {
  assert.deepEqual([...BOARD_PRIORITIES], ['low', 'normal', 'high', 'urgent'])
  assert.equal(priorityLabelKey('urgent'), 'board.priority.urgent')
  assert.equal(priorityLabelKey('bogus'), 'board.priority.normal')
  assert.equal(statusLabelKey('running'), 'task.status.running')
  assert.equal(statusLabelKey(undefined), 'task.status.other')
  assert.equal(formatBoardTime(0), '')
  assert.ok(formatBoardTime(1_700_000_000_000).length > 0)
})

test('formatRunDurationCompact renders m:ss (and h:mm:ss) for the card foot', () => {
  assert.equal(formatRunDurationCompact(0), '0:00')
  assert.equal(formatRunDurationCompact(7_000), '0:07')
  assert.equal(formatRunDurationCompact(315_000), '5:15')
  assert.equal(formatRunDurationCompact(3_599_000), '59:59')
  assert.equal(formatRunDurationCompact(3_903_000), '1:05:03')
  // 秒数补零、分钟不补零；负数/非有限值归零，避免卡片出现 NaN。
  assert.equal(formatRunDurationCompact(61_000), '1:01')
  assert.equal(formatRunDurationCompact(-1), '0:00')
  assert.equal(formatRunDurationCompact(Number.NaN), '0:00')
})

test('sortColumnTasks sorts by status entry time descending, id stable on ties', () => {
  const sorted = sortColumnTasks([
    task({ id: 'r2', status: 'review', createdAt: 8, statusEnteredAt: 10 }),
    task({ id: 'r1', status: 'review', createdAt: 2, statusEnteredAt: 30 }),
    task({ id: 'r3', status: 'review', createdAt: 2, statusEnteredAt: 30 }),
  ])
  // 30 在前；同值按创建时间降序（这里相等）再按 id 升序。
  assert.deepEqual(sorted.map(row => row.id), ['r1', 'r3', 'r2'])
})

test('同值兜底稳定：进入时间相同按创建时间降序，再按 id；两次渲染顺序一致', () => {
  const rows = [
    task({ id: 'a', status: 'running', createdAt: 10, statusEnteredAt: 100 }),
    task({ id: 'c', status: 'running', createdAt: 30, statusEnteredAt: 100 }),
    task({ id: 'b', status: 'running', createdAt: 30, statusEnteredAt: 100 }),
    task({ id: 'd', status: 'running', createdAt: 20, statusEnteredAt: 100 }),
    task({ id: 'e', status: 'running', createdAt: 40, statusEnteredAt: 200 }),
  ]
  const first = groupBoardTasks(rows).running.map(row => row.id)
  const second = groupBoardTasks([...rows].reverse()).running.map(row => row.id)
  assert.deepEqual(first, ['e', 'b', 'c', 'd', 'a'])
  assert.deepEqual(second, first)
  // 待派发同值也稳定：创建时间降序 → id 升序。
  const proposed = groupBoardTasks([
    task({ id: 'p_b', status: 'proposed', createdAt: 30 }),
    task({ id: 'p_a', status: 'proposed', createdAt: 30 }),
    task({ id: 'p_c', status: 'draft', createdAt: 10 }),
  ]).proposed.map(row => row.id)
  assert.deepEqual(proposed, ['p_a', 'p_b', 'p_c'])
})

test('旧 Host 缺 statusEnteredAt：待派发退创建时间，其余退 updatedAt', () => {
  assert.equal(boardStatusEnteredAt(task({ id: 'a', status: 'proposed', createdAt: 5, updatedAt: 9 })), 5)
  assert.equal(boardStatusEnteredAt(task({ id: 'a', status: 'draft', createdAt: 5, updatedAt: 9 })), 5)
  assert.equal(boardStatusEnteredAt(task({ id: 'a', status: 'running', createdAt: 5, updatedAt: 9 })), 9)
  const sorted = sortColumnTasks([
    task({ id: 'newer', status: 'done', updatedAt: 9 }),
    task({ id: 'older', status: 'done', updatedAt: 1 }),
  ])
  assert.deepEqual(sorted.map(row => row.id), ['newer', 'older'])
})

// ---------------------------------------------------------------------------
// 待验收未读：进入 review 的锚点 / 续派后重新未读 / 未读优先排序
// ---------------------------------------------------------------------------

test('review unread: never seen or seen before this review entry counts as unread', () => {
  const review = task({ id: 'v', status: 'review', round: 2, createdAt: 5, updatedAt: 100 })
  assert.equal(isReviewTaskUnread(review, undefined), true)
  // 运行中（本轮进入 review 之前）打开过详情，不算读过本次验收。
  assert.equal(isReviewTaskUnread(review, { lastSeenAt: 90, reviewRound: 2, reviewEnteredAt: 100 }), true)
  // 进入 review 之后打开过 → 已读；同一时刻也算已读。
  assert.equal(isReviewTaskUnread(review, { lastSeenAt: 100, reviewRound: 2, reviewEnteredAt: 100 }), false)
  assert.equal(isReviewTaskUnread(review, { lastSeenAt: 110, reviewRound: 2, reviewEnteredAt: 100 }), false)
  // 非待验收状态不显示未读标识。
  assert.equal(isReviewTaskUnread(task({ id: 'r', status: 'running' }), undefined), false)
})

test('re-dispatch (round +1) makes the review card unread again, then reading clears it', () => {
  const prior = { lastSeenAt: 110, reviewRound: 2, reviewEnteredAt: 100 }
  const nextRound = task({ id: 'v', status: 'review', round: 3, createdAt: 5, updatedAt: 200 })
  // 上一轮已读，但新一次进入待验收 → 未读。
  assert.equal(isReviewTaskUnread(nextRound, prior), true)
  const anchored = reconcileReviewAnchors([nextRound], { v: prior })
  assert.equal(anchored.v?.reviewRound, 3)
  assert.equal(anchored.v?.reviewEnteredAt, 200)
  assert.equal(isReviewTaskUnread(nextRound, anchored.v), true)
  // 打开详情后已读。
  const seen = markBoardTaskSeen(anchored, nextRound, 210)
  assert.equal(isReviewTaskUnread(nextRound, seen.v), false)
  // 同一轮内 updatedAt 再变（改优先级/标题、续派批注）不能把已读翻回未读。
  const edited = { ...nextRound, updatedAt: 999 }
  assert.equal(isReviewTaskUnread(edited, seen.v), false)
  // 再续派一轮仍会重新未读。
  const round4 = task({ id: 'v', status: 'review', round: 4, createdAt: 5, updatedAt: 300 })
  assert.equal(isReviewTaskUnread(round4, seen.v), true)
})

test('Host boardRead record without reviewEnteredAt anchors on statusEnteredAt; same-round metadata edit keeps read', () => {
  const review = task({ id: 'v', status: 'review', round: 2, createdAt: 5, statusEnteredAt: 100, updatedAt: 120 })
  // Host 记录只带 lastSeenAt/reviewRound：锚点应由 statusEnteredAt 提供（而不是 updatedAt）。
  assert.equal(isReviewTaskUnread(review, { lastSeenAt: 90, reviewRound: 2 }), true)
  assert.equal(isReviewTaskUnread(review, { lastSeenAt: 110, reviewRound: 2 }), false)
  const edited = { ...review, updatedAt: 999 }
  assert.equal(isReviewTaskUnread(edited, { lastSeenAt: 110, reviewRound: 2 }), false)
  // round 不同仍判未读；非 review 不判未读。
  assert.equal(isReviewTaskUnread({ ...review, round: 3 }, { lastSeenAt: 110, reviewRound: 2 }), true)
  assert.equal(isReviewTaskUnread({ ...review, status: 'running' }, { lastSeenAt: 110, reviewRound: 2 }), false)
  // Host/SSE 已读表规范化：丢弃非对象/非法条目，保留合法字段。
  assert.deepEqual(normalizeBoardReadMap({
    bad: [],
    salvage: { lastSeenAt: 'x', reviewRound: 2 },
    keep: { lastSeenAt: 200, reviewRound: 3, reviewEnteredAt: 100 },
  }), {
    salvage: { reviewRound: 2 },
    keep: { lastSeenAt: 200, reviewRound: 3, reviewEnteredAt: 100 },
  })
  assert.deepEqual(normalizeBoardReadMap(null), {})
  assert.deepEqual(normalizeBoardReadMap([]), {})
})

test('reconcileReviewAnchors freezes one anchor per round and ignores non-review rows', () => {
  const first = task({ id: 'v', status: 'review', round: 1, updatedAt: 100 })
  const map = reconcileReviewAnchors([first], {})
  assert.equal(map.v?.reviewEnteredAt, 100)
  // 同一轮 updatedAt 变化不刷新锚点，返回原引用。
  const later = task({ id: 'v', status: 'review', round: 1, updatedAt: 500 })
  assert.equal(reconcileReviewAnchors([later], map), map)
  assert.equal(map.v?.reviewEnteredAt, 100)
  // 非 review 行不建立/不改写锚点。
  const running = task({ id: 'v', status: 'running', round: 1, updatedAt: 900 })
  assert.equal(reconcileReviewAnchors([running], map), map)
  // 新轮建立新锚点。
  const nextRound = task({ id: 'v', status: 'review', round: 2, updatedAt: 700 })
  const advanced = reconcileReviewAnchors([nextRound], map)
  assert.equal(advanced.v?.reviewRound, 2)
  assert.equal(advanced.v?.reviewEnteredAt, 700)
})

test('待验收排序不受待报置位/清除与未读/已读变化影响', () => {
  const rows = [
    task({ id: 'v_old', status: 'review', createdAt: 10, statusEnteredAt: 100, updatedAt: 100 }),
    task({ id: 'v_new', status: 'review', createdAt: 20, statusEnteredAt: 300, updatedAt: 300 }),
  ]
  const order = (items: TaskView[]): string[] => groupBoardTasks(items).review.map(row => row.id)
  assert.deepEqual(order(rows), ['v_new', 'v_old'])

  // reportPending 置位（同一 review 子态）：updatedAt 变了，排序仍只看 statusEnteredAt。
  const pending = rows.map((row, index) => ({
    ...row,
    updatedAt: 1_000 + index,
    reportPending: { since: row.statusEnteredAt ?? 0 },
  }))
  assert.deepEqual(order(pending), ['v_new', 'v_old'])

  // reportPending 清除：updatedAt 再变一次，顺序不变。
  const cleared = pending.map(({ reportPending: _pending, ...row }) => ({ ...row, updatedAt: 9_000 }))
  assert.deepEqual(order(cleared), ['v_new', 'v_old'])

  // 未读/已读只翻转卡片标识，不重排。
  const unread = cleared.map(row => isReviewTaskUnread(row, undefined))
  const seen = cleared.map(row => isReviewTaskUnread(row, { lastSeenAt: 10_000, reviewRound: 1, reviewEnteredAt: row.statusEnteredAt ?? 0 }))
  assert.deepEqual(unread, [true, true])
  assert.deepEqual(seen, [false, false])
  assert.deepEqual(order(cleared), ['v_new', 'v_old'])
})

test('board read state storage round-trips and drops corrupt entries', () => {
  const memory = new Map<string, string>()
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => { memory.set(key, value) },
  }
  const map = { v: { lastSeenAt: 110, reviewRound: 2, reviewEnteredAt: 100 } }
  storeBoardRead(map, storage)
  assert.equal(memory.get(BOARD_READ_STORAGE_KEY), JSON.stringify(map))
  assert.deepEqual(readStoredBoardRead(storage), map)
  // localStorage 不可用时静默返回空表 / 忽略写入。
  assert.deepEqual(readStoredBoardRead(undefined), {})
  assert.deepEqual(parseBoardReadMap('not json'), {})
  assert.deepEqual(parseBoardReadMap('null'), {})
  assert.deepEqual(parseBoardReadMap(JSON.stringify({
    badType: [],
    salvage: { lastSeenAt: 'x', reviewRound: 2 },
    onlyEntered: { reviewEnteredAt: 5 },
  })), {
    salvage: { reviewRound: 2 },
    onlyEntered: { reviewEnteredAt: 5 },
  })
})

// ---------------------------------------------------------------------------
// Detail drawer feed (scheme D) — chronology, payload attachment, fallbacks
// ---------------------------------------------------------------------------

function detail(overrides: Partial<TaskDetailView> = {}): TaskDetailView {
  return { task: task({ id: 't1', title: '任务', status: 'review', updatedAt: 90_000 }), ...overrides }
}

function session(overrides: Partial<TaskSessionLinkView> & { sessionId: string }): TaskSessionLinkView {
  return { status: 'idle', role: 'work', workspaceName: 'Research', sessionTitle: '调研', ...overrides }
}

test('taskStage maps the frozen status machine onto the five drawer steps', () => {
  assert.deepEqual([...TASK_STAGES], ['proposed', 'queued', 'running', 'review', 'done'])
  for (const status of ['draft', 'proposed', 'weird', undefined]) assert.equal(taskStage(status), 'proposed')
  assert.equal(taskStage('queued'), 'queued')
  assert.equal(taskStage('running'), 'running')
  assert.equal(taskStage('blocked'), 'running')
  assert.equal(taskStageBlocked('blocked'), true)
  assert.equal(taskStageBlocked('running'), false)
  assert.equal(taskStage('review'), 'review')
  for (const status of ['done', 'cancelled', 'archived']) assert.equal(taskStage(status), 'done')
  assert.equal(taskTerminal('cancelled'), true)
  assert.equal(taskTerminal('archived'), true)
  assert.equal(taskTerminal('done'), false)
})

test('acceptanceSummary counts evidence_present rows only', () => {
  assert.deepEqual(acceptanceSummary(undefined), { total: 0, evidence: 0, insufficient: 0 })
  const summary = acceptanceSummary([
    { text: 'a', state: 'evidence_present' },
    { text: 'b', state: 'evidence_present' },
    { text: 'c', state: 'insufficient' },
  ])
  assert.deepEqual(summary, { total: 3, evidence: 2, insufficient: 1 })
})

test('shouldCollapseSummary only folds long conclusions (140-char fallback)', () => {
  assert.equal(shouldCollapseSummary(undefined), false)
  assert.equal(shouldCollapseSummary(''), false)
  assert.equal(shouldCollapseSummary('短结论'), false)
  assert.equal(shouldCollapseSummary('x'.repeat(140)), false)
  assert.equal(shouldCollapseSummary('x'.repeat(141)), true)
  assert.equal(shouldCollapseSummary(`  ${'x'.repeat(141)}  `), true)
})

test('feed keeps the timeline ascending and attaches dispatch, report, sessions by their rows', () => {
  const feed = buildTaskFeed(task({ id: 't1', status: 'review', primarySessionId: 's_1' }), detail({
    timeline: [
      { at: 10, type: 'created', text: '创建' },
      { at: 20, type: 'dispatch', text: '派发', sessionId: 's_1' },
      { at: 30, type: 'report', text: '整理报告' },
      { at: 40, type: 'status', text: '待验收' },
    ],
    dispatch: { id: 'dec_1', outcome: 'confirmed', createdAt: 15, finalTarget: { workspaceId: 'w1', mode: 'new' } },
    acceptance: [{ text: '验收', state: 'evidence_present' }],
    sessions: [session({ sessionId: 's_1', status: 'running' })],
  }))
  assert.deepEqual(feed.map(event => event.kind), ['created', 'dispatch', 'report', 'status'])
  assert.equal(feed[1]?.dispatch?.id, 'dec_1')
  assert.equal(feed[1]?.sessions?.[0]?.sessionId, 's_1')
  assert.equal(feed[2]?.acceptance?.[0]?.text, '验收')
  assert.equal(feed[3]?.acceptance, undefined)
  assert.ok(feed.every(event => event.at !== undefined))
})

test('feed attaches the commander_task_report summary to the same row as acceptance', () => {
  const feed = buildTaskFeed(task({ id: 't1', status: 'review' }), detail({
    timeline: [
      { at: 10, type: 'created', text: '创建' },
      { at: 30, type: 'report', text: '整理报告' },
    ],
    acceptance: [{ text: '验收', state: 'evidence_present' }],
    reportSummary: { text: '本轮完成导出修复，测试通过。', at: 30 },
  }))
  assert.equal(feed[1]?.kind, 'report')
  assert.equal(feed[1]?.summary, '本轮完成导出修复，测试通过。')
  assert.equal(feed[1]?.acceptance?.[0]?.text, '验收')
  assert.equal(feed[0]?.summary, undefined)
})

test('feed keeps a summary-only report (blocked/no_progress) as its own report row and ignores empty text', () => {
  const withSummary = buildTaskFeed(task({ id: 't1', status: 'blocked' }), detail({
    timeline: [{ at: 10, type: 'created', text: '创建' }],
    reportSummary: { text: '等待外部依赖解除', at: 20 },
  }))
  assert.deepEqual(withSummary.map(event => event.kind), ['created', 'report'])
  assert.equal(withSummary[1]?.summary, '等待外部依赖解除')
  const empty = buildTaskFeed(task({ id: 't1', status: 'blocked' }), detail({
    timeline: [{ at: 10, type: 'created', text: '创建' }],
    reportSummary: { text: '' },
  }))
  assert.deepEqual(empty.map(event => event.kind), ['created'])
})

test('feed attaches the latest dispatch record to the last dispatch row', () => {
  const feed = buildTaskFeed(task({ id: 't1' }), detail({
    timeline: [
      { at: 10, type: 'dispatch', text: '派发尝试' },
      { at: 20, type: 'dispatch', text: '派发', sessionId: 's_1' },
    ],
    dispatch: { id: 'dec_2', outcome: 'auto' },
    sessions: [session({ sessionId: 's_1' })],
  }))
  assert.equal(feed[0]?.dispatch, undefined)
  assert.equal(feed[1]?.dispatch?.id, 'dec_2')
  assert.equal(feed[1]?.sessions?.length, 1)
})

test('feed falls back to the end for acceptance and for an orphan dispatch record', () => {
  const feed = buildTaskFeed(task({ id: 't1', primarySessionId: 's_9' }), detail({
    timeline: [{ at: 10, type: 'created', text: '创建' }],
    dispatch: { id: 'dec_legacy', outcome: 'overridden', createdAt: 25 },
    acceptance: [{ text: '旧数据验收', state: 'insufficient' }],
    sessions: [session({ sessionId: 's_9' })],
  }))
  assert.deepEqual(feed.map(event => event.kind), ['created', 'dispatch', 'acceptance'])
  assert.equal(feed[1]?.at, 25)
  assert.equal(feed[1]?.dispatch?.id, 'dec_legacy')
  assert.equal(feed[1]?.sessions?.[0]?.sessionId, 's_9')
  assert.equal(feed[2]?.acceptance?.[0]?.text, '旧数据验收')
})

test('feed keeps unused sessions as one trailing block and leaves timed rows sorted', () => {
  const feed = buildTaskFeed(task({ id: 't1' }), detail({
    timeline: [
      { at: 20, type: 'status', text: '状态' },
      { at: 10, type: 'created', text: '创建' },
    ],
    sessions: [session({ sessionId: 's_2', sessionTitle: '另一个会话' })],
  }))
  assert.deepEqual(feed.map(event => event.kind), ['created', 'status', 'sessions'])
  assert.equal(feed[2]?.at, undefined)
  assert.equal(feed[2]?.sessions?.[0]?.sessionId, 's_2')
})

test('board edits merge into the matching user_edit row or become their own event', () => {
  const feed = buildTaskFeed(task({ id: 't1' }), detail({
    timeline: [
      { at: 10, type: 'user_edit', text: '用户改板：status review → blocked' },
      { at: 30, type: 'created', text: '创建' },
    ],
    boardEdits: [
      { editId: 'edit_a', field: 'status', before: 'review', after: 'blocked', at: 10 },
      { editId: 'edit_b', field: 'priority', before: 'normal', after: 'high', at: 20 },
    ],
  }))
  const merged = feed.find(event => event.kind === 'user_edit' && event.at === 10)
  assert.equal(merged?.edit?.editId, 'edit_a')
  const synthetic = feed.find(event => event.kind === 'user_edit' && event.at === 20)
  assert.equal(synthetic?.edit?.editId, 'edit_b')
  assert.equal(feed[0]?.at, 10)
  assert.equal(feed[1]?.at, 20)
})

test('feed does not invent timestamps and keeps untimed blocks after timed rows', () => {
  const feed = buildTaskFeed(task({ id: 't1' }), detail({
    timeline: [{ at: 5, type: 'created', text: '创建' }],
    acceptance: [{ text: '验收', state: 'evidence_present' }],
  }))
  assert.equal(feed.at(-1)?.kind, 'acceptance')
  assert.equal(feed.at(-1)?.at, undefined)
  assert.equal(feed[0]?.at, 5)
})

test('clock/day helpers produce stable display strings', () => {
  const at = new Date(2026, 10, 18, 18, 31, 0, 0).getTime()
  assert.equal(formatClockTime(at), '18:31')
  assert.equal(formatClockTime(undefined), '')
  assert.equal(formatClockTime(0), '')
  assert.equal(sameLocalDay(at, at + 60_000), true)
  assert.equal(sameLocalDay(at, at + 24 * 60 * 60 * 1_000), false)
  assert.ok(formatDayLabel(at).length > 0)
})

test('feed drops internal needs_confirmation dispatch rows', () => {
  const feed = buildTaskFeed(task({ id: 't1' }), detail({
    timeline: [
      { at: 10, type: 'created', text: '创建' },
      { at: 20, type: 'dispatch', text: 'needs_confirmation dec_1（候选 2，reason=user_confirm_required）' },
      { at: 30, type: 'dispatch', text: '派发到 ws_1（new）· confirmed', sessionId: 's_1' },
    ],
    dispatch: { id: 'dec_1', outcome: 'confirmed' },
  }))
  assert.deepEqual(feed.map(event => event.kind), ['created', 'dispatch'])
  assert.equal(feed[1]?.at, 30)
  assert.equal(feed[1]?.dispatch?.id, 'dec_1')
})

test('buildTaskRounds folds dispatches/history/sessions into per-round sections', () => {
  const view = task({ id: 'task_rounds', status: 'review', round: 2, workspaceId: 'ws_2', workspaceIds: ['ws_1', 'ws_2'], primarySessionId: 's2' })
  const detail: TaskDetailView = {
    task: view,
    acceptance: [{ id: 'acc2', text: '第二轮验收', state: 'evidence_present' }],
    acceptanceHistory: [{
      round: 1, at: 15, items: [{ id: 'acc1', text: '第一轮验收', state: 'evidence_present' }], reportSummary: { text: '第一轮结论', at: 14, round: 1, conclusionTags: [{ text: '旧结论', tone: 'neutral' }] },
      materials: [{ id: 'mat1', kind: 'link', title: '第一轮来源', url: 'https://example.com/round-1', source: 'commander', state: 'unverified' }],
    }],
    reportSummary: { text: '第二轮结论', at: 30, round: 2, conclusionTags: [{ text: '新结论', tone: 'positive' }] },
    reportMaterials: [{ id: 'mat2', kind: 'image', title: '第二轮截图', path: '/tmp/shot.png', imageUrl: 'http://127.0.0.1:1/commander/tasks/x/materials/mat2?sig=s', source: 'presented', state: 'ok' }],
    dispatches: [
      { id: 'dec_1', round: 1, createdAt: 10, kind: 'initial', finalTarget: { workspaceId: 'ws_1', mode: 'new', sessionId: 's1' }, brief: '第一轮 brief', userRequest: { text: '第一轮原话', at: 9, source: 'chat' } },
      { id: 'dec_2', round: 2, createdAt: 20, kind: 'continue', finalTarget: { workspaceId: 'ws_2', mode: 'new', sessionId: 's2' }, brief: '第二轮 brief', userRequest: { text: '第二轮原话', at: 19, source: 'board' } },
    ],
    sessions: [
      { sessionId: 's1', round: 1, status: 'idle' },
      { sessionId: 's2', round: 2, status: 'idle' },
    ],
    timeline: [
      { at: 10, type: 'dispatch', round: 1, text: '派发 1' },
      { at: 20, type: 'dispatch', round: 2, text: '派发 2' },
      { at: 30, type: 'report', round: 2, text: '报告 2' },
    ],
  }
  const rounds = buildTaskRounds(view, detail)
  assert.equal(rounds.length, 2)
  assert.equal(rounds[0]?.round, 1)
  assert.equal(rounds[0]?.userRequest?.text, '第一轮原话')
  assert.equal(rounds[0]?.dispatch?.brief, '第一轮 brief')
  assert.equal(rounds[0]?.acceptance[0]?.text, '第一轮验收')
  assert.equal(rounds[0]?.reportSummary, '第一轮结论')
  assert.deepEqual(rounds[0]?.conclusionTags, [{ text: '旧结论', tone: 'neutral' }])
  assert.equal(rounds[0]?.materials[0]?.title, '第一轮来源')
  assert.equal(rounds[0]?.sessions[0]?.sessionId, 's1')
  assert.equal(rounds[1]?.isCurrent, true)
  assert.equal(rounds[1]?.userRequest?.source, 'board')
  assert.equal(rounds[1]?.dispatch?.brief, '第二轮 brief')
  assert.equal(rounds[1]?.acceptance[0]?.text, '第二轮验收')
  assert.equal(rounds[1]?.reportSummary, '第二轮结论')
  assert.deepEqual(rounds[1]?.conclusionTags, [{ text: '新结论', tone: 'positive' }])
  assert.equal(rounds[1]?.materials[0]?.imageUrl?.startsWith('http://127.0.0.1:1/'), true)
  assert.equal(rounds[1]?.sessions[0]?.sessionId, 's2')
})

test('buildTaskRounds keeps legacy single-dispatch payload as round 1', () => {
  const view = task({ id: 'task_legacy', status: 'review', workspaceId: 'ws_1', primarySessionId: 's1' })
  const detail: TaskDetailView = {
    task: view,
    acceptance: [{ id: 'acc1', text: '旧验收', state: 'evidence_present' }],
    dispatches: [{ id: 'dec_old', createdAt: 10, finalTarget: { workspaceId: 'ws_1', mode: 'attach', sessionId: 's1' } }],
    sessions: [{ sessionId: 's1' }],
    timeline: [{ at: 10, type: 'dispatch', text: '派发' }],
  }
  const rounds = buildTaskRounds(view, detail)
  assert.equal(rounds.length, 1)
  assert.equal(rounds[0]?.round, 1)
  assert.equal(rounds[0]?.dispatch?.id, 'dec_old')
  assert.equal(rounds[0]?.acceptance[0]?.text, '旧验收')
})


test('dependencyClosure walks both directions for hover highlighting', () => {
  const a = task({ id: 'a' })
  const b = task({ id: 'b', dependsOn: ['a'] })
  const c = task({ id: 'c', dependsOn: ['b'], status: 'running' })
  const lonely = task({ id: 'lonely' })
  const rows = [a, b, c, lonely]
  assert.deepEqual([...dependencyClosure(rows, 'b')].sort(), ['a', 'b', 'c'])
  assert.deepEqual([...dependencyClosure(rows, 'a')].sort(), ['a', 'b', 'c'])
  assert.deepEqual([...dependencyClosure(rows, 'lonely')], ['lonely'])
  assert.deepEqual([...dependencyClosure(rows, 'missing')], ['missing'])
  assert.deepEqual([...downstreamCounts(rows).entries()].sort(), [['a', 1], ['b', 1]])
})

test('visibleDependencyEdges only draws edges whose both ends are currently rendered', () => {
  const depA = task({ id: 'dep_a', status: 'running' })
  const depB = task({ id: 'dep_b', status: 'running' })
  const target = task({
    id: 'target',
    status: 'proposed',
    dependsOn: ['dep_a', 'dep_b'],
    dependencyEdges: [
      { taskId: 'dep_a', title: 'A', status: 'running', mode: 'done', explicit: false, state: 'waiting-accept' },
      { taskId: 'dep_b', title: 'B', status: 'running', mode: 'report', explicit: true, state: 'waiting-report' },
    ],
  })
  const rows = [depA, depB, target]
  assert.deepEqual(
    visibleDependencyEdges(rows, 'target', new Set(['dep_a', 'dep_b', 'target'])).map((edge) => edge.key).sort(),
    ['dep_a->target', 'dep_b->target'],
  )
  // 隐藏一个依赖：只剩一端 → 整条边隐藏，保留的边仍带正确档位/状态。
  const partial = visibleDependencyEdges(rows, 'target', new Set(['dep_a', 'target']))
  assert.deepEqual(partial.map((edge) => edge.key), ['dep_a->target'])
  assert.equal(partial[0]?.waiting, true)
  assert.equal(partial[0]?.mode, 'done')
  // 锚点自身被隐藏/空结果：没有任何连线。
  assert.deepEqual(visibleDependencyEdges(rows, 'target', new Set(['dep_a', 'dep_b'])), [])
  assert.deepEqual(visibleDependencyEdges(rows, 'target', new Set()), [])
  assert.deepEqual(visibleDependencyEdges(rows, null, new Set(['dep_a', 'dep_b', 'target'])), [])
  // 没有入边的单卡片：0 条边。
  assert.deepEqual(visibleDependencyEdges([task({ id: 'solo' })], 'solo', new Set(['solo'])), [])
  // 隐藏节点不能把两个可见节点串成链。
  const hiddenMiddle = [task({ id: 'left', status: 'running', dependsOn: ['mid'] }), task({ id: 'mid', status: 'running' }), task({ id: 'right', status: 'running', dependsOn: ['left'] })]
  assert.deepEqual(visibleDependencyEdges(hiddenMiddle, 'right', new Set(['left', 'right'])).map((edge) => edge.key), ['left->right'])
})

test('isBoardCardVisibleInClips hides cards clipped by column scroll/viewport even when still in DOM', () => {
  const card = { left: 240, right: 420, top: 160, bottom: 280 }
  const columnBody = { left: 220, right: 440, top: 140, bottom: 600 }
  const columnsScroll = { left: 0, right: 900, top: 120, bottom: 620 }
  assert.equal(isBoardCardVisibleInClips(card, [columnBody, columnsScroll]), true)
  // 列内向下滚出可视区：矩形仍存在，但超出列 body 裁剪框 → 不可见。
  assert.equal(isBoardCardVisibleInClips({ ...card, top: 540, bottom: 660 }, [columnBody, columnsScroll]), false)
  assert.equal(isBoardCardVisibleInClips({ ...card, top: 520, bottom: 640 }, [columnBody, columnsScroll]), false)
  // 向上滚出 / 部分被顶边裁掉。
  assert.equal(isBoardCardVisibleInClips({ ...card, top: 20, bottom: 140 }, [columnBody, columnsScroll]), false)
  assert.equal(isBoardCardVisibleInClips({ ...card, top: 100, bottom: 220 }, [columnBody, columnsScroll]), false)
  // 列横向滚出右边界。
  assert.equal(isBoardCardVisibleInClips({ left: 820, right: 1000, top: 160, bottom: 280 }, [columnsScroll]), false)
  // 子像素误差在容差内仍算可见；未布局全 0 裁剪框不参与裁剪。
  assert.equal(isBoardCardVisibleInClips({ ...card, top: 139.6 }, [columnBody, columnsScroll]), true)
  assert.equal(isBoardCardVisibleInClips(card, [{ left: 0, right: 0, top: 0, bottom: 0 }, columnBody]), true)
  // 零尺寸/非有限矩形不可见。
  assert.equal(isBoardCardVisibleInClips({ left: 10, right: 10, top: 10, bottom: 20 }, []), false)
  assert.equal(isBoardCardVisibleInClips({ left: Number.NaN, right: 10, top: 10, bottom: 20 }, []), false)
})

test('dependencyClosure ignores dependency ids that are not in the visible task set', () => {
  const visible = [task({ id: 'a' }), task({ id: 'b', dependsOn: ['a'] })]
  assert.deepEqual([...dependencyClosure(visible, 'b')].sort(), ['a', 'b'])
  const withMissing = [...visible, task({ id: 'c', dependsOn: ['gone'] })]
  assert.deepEqual([...dependencyClosure(withMissing, 'c')], ['c'])
})

test('dependencyClosure returns the whole graph, including sibling prerequisites', () => {
  // 用户反馈：C 依赖 A 和 B 时，悬停 C 高亮 A+B，悬停 A 只高亮 C——同一张图按节点忽大忽小。
  const a = task({ id: 'a', status: 'review' })
  const b = task({ id: 'b', status: 'review' })
  const c = task({ id: 'c', dependsOn: ['a', 'b'], status: 'proposed' })
  const lonely = task({ id: 'lonely' })
  const rows = [a, b, c, lonely]
  for (const id of ['a', 'b', 'c']) {
    assert.deepEqual([...dependencyClosure(rows, id)].sort(), ['a', 'b', 'c'], `hover ${id}`)
    assert.deepEqual([...dependencyHighlightChain(rows, id) ?? []].sort(), ['a', 'b', 'c'], `highlight ${id}`)
  }
  assert.deepEqual([...dependencyClosure(rows, 'lonely')], ['lonely'])
  assert.equal(dependencyHighlightChain(rows, 'lonely'), null)
})

test('archive helpers group by local month/day and build month bounds', () => {
  const day1 = new Date(2026, 10, 24, 10, 0, 0).getTime()
  const day1Later = new Date(2026, 10, 24, 12, 0, 0).getTime()
  const previous = new Date(2026, 9, 2, 9, 0, 0).getTime()
  const rows = [
    task({ id: 'a1', status: 'archived', createdAt: day1, updatedAt: day1 }),
    task({ id: 'a2', status: 'cancelled', createdAt: day1Later, updatedAt: day1Later }),
    task({ id: 'a3', status: 'archived', createdAt: previous, updatedAt: previous }),
  ]
  assert.equal(archiveMonthKey(day1), '2026-11')
  assert.deepEqual(archiveMonthBounds('2026-11'), {
    from: new Date(2026, 10, 1).getTime(),
    to: new Date(2026, 11, 1).getTime(),
  })
  const groups = groupArchiveByMonthDay(rows)
  // 跨月/跨天仍按归档时间倒序，同一天内改为创建时间升序。
  assert.deepEqual(groups.map((row) => row.key), ['2026-11', '2026-10'])
  assert.equal(groups[0]?.days.length, 1)
  assert.deepEqual(groups[0]?.days[0]?.tasks.map((row) => row.id), ['a1', 'a2'])
  assert.equal(groups[1]?.days[0]?.tasks[0]?.id, 'a3')
})


test('archiveCount does not double-count cancelled tasks present in both counts and tasks', () => {
  const tasks = [
    task({ id: 'c1', status: 'cancelled' }),
    task({ id: 'a1', status: 'archived' }),
    task({ id: 'r1', status: 'review' }),
  ]
  // counts 是全域计数（含 archived，快照 tasks 不含 archived）；cancelled 两边都有。
  assert.equal(archiveCount({ counts: { archived: 5, cancelled: 2 }, tasks }), 7)
  // 旧快照没有 counts 时按 tasks 兜底。
  assert.equal(archiveCount({ counts: {}, tasks }), 2)
  // counts 与 tasks 都缺时返回 0。
  assert.equal(archiveCount({ counts: {}, tasks: [] }), 0)
})


test('dependencyHighlightChain only activates for visible dependency relations', () => {
  const a = task({ id: 'a' })
  const b = task({ id: 'b', dependsOn: ['a'] })
  const lonely = task({ id: 'lonely' })
  const rows = [a, b, lonely]
  assert.deepEqual([...dependencyHighlightChain(rows, 'b') ?? []].sort(), ['a', 'b'])
  assert.deepEqual([...dependencyHighlightChain(rows, 'a') ?? []].sort(), ['a', 'b'])
  assert.equal(dependencyHighlightChain(rows, 'lonely'), null)
  // 依赖已归档/不在快照：只剩一个不可见 id，不能触发整板淡出。
  const archivedDep = task({ id: 'c', dependsOn: ['gone'] })
  assert.equal(dependencyHighlightChain([...rows, archivedDep], 'c'), null)
  assert.equal(dependencyHighlightChain(rows, 'missing'), null)
})

test('buildBoardSessionIndex groups visible tasks by their bound primarySessionId', () => {
  const rows = [
    task({ id: 'a', primarySessionId: 'sess_1' }),
    task({ id: 'b', primarySessionId: 'sess_1' }),
    task({ id: 'c', primarySessionId: 'sess_2' }),
    task({ id: 'no_session' }),
    task({ id: 'empty_session', primarySessionId: '' }),
  ]
  const index = buildBoardSessionIndex(rows)
  assert.deepEqual([...index.bySession.get('sess_1') ?? []], ['a', 'b'])
  assert.deepEqual([...index.bySession.get('sess_2') ?? []], ['c'])
  assert.equal(index.byTask.get('a'), 'sess_1')
  // 缺省/空串不建立索引，避免把「没绑定会话」的任务误判成同一组。
  assert.equal(index.byTask.has('no_session'), false)
  assert.equal(index.byTask.has('empty_session'), false)
  assert.equal(index.bySession.has(''), false)
})

test('buildBoardSessionIndex carries snapshot titles and work-session links without reading sessions', () => {
  const rows = [
    task({ id: 'a', primarySessionId: 'sess_1', primarySessionTitle: 'block 任务未停止会话复现与定位' }),
    task({ id: 'b', primarySessionId: 'sess_1', primarySessionTitle: '  同组第二个标题  ' }),
    task({ id: 'c', primarySessionId: 'sess_2' }),
  ]
  const index = buildBoardSessionIndex(rows, [
    { sessionId: 'sess_1', taskId: 'c', title: '' },
    { sessionId: 'sess_old', taskId: 'a', title: '旧一轮' },
    { sessionId: 'sess_archived', taskId: 'gone', title: '不可见卡不参与' },
  ])
  // 标题只来自快照：先到的非空标题优先，空白串不当标题。
  assert.equal(index.titles.get('sess_1'), 'block 任务未停止会话复现与定位')
  assert.equal(index.titles.has('sess_2'), false)
  assert.equal(index.titles.get('sess_old'), '旧一轮')
  assert.equal(index.titles.has('sess_archived'), false)
  // work 链接补齐卡片关联会话，并计入共享判定；不在快照里的任务被忽略。
  assert.deepEqual([...index.sessionsByTask.get('a') ?? []], ['sess_1', 'sess_old'])
  assert.deepEqual([...index.sessionsByTask.get('c') ?? []], ['sess_2', 'sess_1'])
  assert.equal(index.cardCountBySession.get('sess_1'), 3)
  assert.equal(index.cardCountBySession.has('sess_archived'), false)
  // 高亮口径不变：bySession 仍只按 primarySessionId 分组。
  assert.deepEqual([...index.bySession.get('sess_1') ?? []], ['a', 'b'])
})

test('boardSessionHint lists the readable title, falls back to unnamed, and keeps long titles intact', () => {
  const title = 'block 任务未停止会话复现与定位'
  const rows = [
    task({ id: 'a', primarySessionId: 'sess_1', primarySessionTitle: title }),
    task({ id: 'b', primarySessionId: 'sess_1', primarySessionTitle: title }),
  ]
  assert.deepEqual(boardSessionHint(buildBoardSessionIndex(rows), 'a'), {
    entries: [{ sessionId: 'sess_1', title }],
    more: 0,
  })
  // 无标题/已删除/未加载：不给 id 当主文本，title 留空由 UI 兜底「未命名会话」。
  const unnamed = buildBoardSessionIndex([task({ id: 'a', primarySessionId: 'sess_x' }), task({ id: 'b', primarySessionId: 'sess_x' })])
  assert.deepEqual(boardSessionHint(unnamed, 'a'), { entries: [{ sessionId: 'sess_x', title: '' }], more: 0 })
  // 超长标题原样交给 UI 做省略号，不在纯函数里截断（tooltip 仍能看到全文）。
  const long = '很长的会话标题'.repeat(40)
  const longIndex = buildBoardSessionIndex([
    task({ id: 'a', primarySessionId: 'sess_long', primarySessionTitle: long }),
    task({ id: 'b', primarySessionId: 'sess_long', primarySessionTitle: long }),
  ])
  assert.equal(boardSessionHint(longIndex, 'a')?.entries[0]?.title, long)
  // 独占会话 / 无会话 / 不在快照：不显示提示。
  const singles = buildBoardSessionIndex([task({ id: 'solo', primarySessionId: 'sess_solo' }), task({ id: 'none' })])
  assert.equal(boardSessionHint(singles, 'solo'), null)
  assert.equal(boardSessionHint(singles, 'none'), null)
  assert.equal(boardSessionHint(singles, 'missing'), null)
})

test('boardSessionHint lists multiple shared sessions with a +M overflow cap', () => {
  const rows = [
    task({ id: 'a', primarySessionId: 's1', primarySessionTitle: '会话一' }),
    task({ id: 'b', primarySessionId: 's1', primarySessionTitle: '会话一' }),
    task({ id: 'c', primarySessionId: 's2', primarySessionTitle: '会话二' }),
    task({ id: 'd', primarySessionId: 's2', primarySessionTitle: '会话二' }),
  ]
  // 未来一张卡关联多个共享会话：a 的 work 链接也指向 s2，两个会话都至少两张卡。
  const index = buildBoardSessionIndex(rows, [
    { sessionId: 's2', taskId: 'a', title: '会话二' },
  ])
  assert.deepEqual(boardSessionHint(index, 'a', BOARD_SESSION_HINT_MAX), {
    entries: [
      { sessionId: 's1', title: '会话一' },
      { sessionId: 's2', title: '会话二' },
    ],
    more: 0,
  })
  assert.deepEqual(boardSessionHint(index, 'a', 1), {
    entries: [{ sessionId: 's1', title: '会话一' }],
    more: 1,
  })
})

test('boardVisibleTasks drops trash/unknown rows before session grouping', () => {
  const rows = [
    task({ id: 'p', status: 'proposed', primarySessionId: 's1' }),
    task({ id: 'r', status: 'running', primarySessionId: 's1' }),
    task({ id: 'cancelled', status: 'cancelled', primarySessionId: 's1' }),
    task({ id: 'archived', status: 'archived', primarySessionId: 's1' }),
    task({ id: 'weird', status: 'weird', primarySessionId: 's1' }),
  ]
  assert.deepEqual(boardVisibleTasks(rows).map(row => row.id), ['p', 'r'])
  // 回收站里的同会话任务不参与高亮，否则悬停只剩一张可见卡也会淡化整板。
  const index = buildBoardSessionIndex(boardVisibleTasks(rows))
  assert.deepEqual([...index.bySession.get('s1') ?? []], ['p', 'r'])
})

test('sessionHighlightChain only activates for sessions shared by two visible tasks', () => {
  const rows = [
    task({ id: 'a', primarySessionId: 'sess_1' }),
    task({ id: 'b', primarySessionId: 'sess_1' }),
    task({ id: 'unique', primarySessionId: 'sess_2' }),
    task({ id: 'no_session' }),
  ]
  const index = buildBoardSessionIndex(rows)
  assert.deepEqual([...sessionHighlightChain(index, 'a') ?? []].sort(), ['a', 'b'])
  assert.deepEqual([...sessionHighlightChain(index, 'b') ?? []].sort(), ['a', 'b'])
  // 单张卡独占会话 / 无会话 / 不在快照：保持原样，不淡出整板。
  assert.equal(sessionHighlightChain(index, 'unique'), null)
  assert.equal(sessionHighlightChain(index, 'no_session'), null)
  assert.equal(sessionHighlightChain(index, 'missing'), null)
  // 关联卡从快照消失后只剩一张，索引重建即自动关闭高亮。
  assert.equal(sessionHighlightChain(buildBoardSessionIndex(rows.filter(row => row.id !== 'b')), 'a'), null)
})

test('highlight groups union requirement, session and dependency and always keep the anchor', () => {
  const rows = [
    task({ id: 'a', requirement: '任务板关联与需求层' }),
    task({ id: 'b', requirement: '任务板关联与需求层', dependsOn: ['d'] }),
    task({ id: 'c', requirement: '任务板关联与需求层', primarySessionId: 'sess_1' }),
    task({ id: 'd', primarySessionId: 'sess_1' }),
    task({ id: 'e', requirement: '另一个需求', primarySessionId: 'sess_2' }),
    task({ id: 'f' }),
    task({ id: 'ghost', status: 'cancelled', requirement: '任务板关联与需求层' }),
  ]
  const visible = boardVisibleTasks(rows)
  const sessions = buildBoardSessionIndex(visible)
  const c = boardHighlightGroups(visible, sessions, 'c')
  assert.deepEqual([...(c.requirement ?? [])].sort(), ['a', 'b', 'c'])
  assert.deepEqual([...(c.session ?? [])].sort(), ['c', 'd'])
  assert.equal(c.dependency, null)
  // 同需求 + 同会话 + 锚点并集。
  assert.deepEqual([...(c.related ?? [])].sort(), ['a', 'b', 'c', 'd'])
  // b 依赖 d：依赖也参与卡面高亮，d 不再暗淡。
  const b = boardHighlightGroups(visible, sessions, 'b')
  assert.deepEqual([...(b.requirement ?? [])].sort(), ['a', 'b', 'c'])
  assert.equal(b.session, null)
  assert.deepEqual([...(b.dependency ?? [])].sort(), ['b', 'd'])
  assert.deepEqual([...(b.related ?? [])].sort(), ['a', 'b', 'c', 'd'])
  // 单张需求 / 无需求 / 无会话 / 无依赖：没有关系组，但 related 仍含锚点（只亮自己）。
  const e = boardHighlightGroups(visible, sessions, 'e')
  assert.equal(e.requirement, null)
  assert.equal(e.session, null)
  assert.equal(e.dependency, null)
  assert.deepEqual([...e.related ?? []], ['e'])
  const f = boardHighlightGroups(visible, sessions, 'f')
  assert.equal(f.requirement, null)
  assert.equal(f.session, null)
  assert.equal(f.dependency, null)
  assert.deepEqual([...f.related ?? []], ['f'])
  // 回收站卡不在可见快照里，不参与同需求组。
  assert.equal(c.requirement?.has('ghost'), false)
  // 锚点不在可见快照（筛选/回收站）：不淡化整板。
  assert.equal(boardHighlightGroups(visible, sessions, 'missing').related, null)
})

test('hover hysteresis cancels the pending clear when the pointer reaches the next card', () => {
  const timers = new Map<number, () => void>()
  let nextHandle = 1
  const clock = {
    set(callback: () => void): number {
      const handle = nextHandle
      nextHandle += 1
      timers.set(handle, callback)
      return handle
    },
    clear(handle: number): void { timers.delete(handle) },
  }
  let cleared = 0
  const hover = createHoverHysteresis(() => { cleared += 1 }, 120, clock)
  assert.ok(BOARD_HOVER_CLEAR_MS >= 80 && BOARD_HOVER_CLEAR_MS <= 150, `delay ${String(BOARD_HOVER_CLEAR_MS)}ms`)
  // 正常速度横穿 8px 空隙：leave 后 120ms 内 enter 新卡 → 不触发清除。
  hover.enter()
  hover.leave()
  assert.equal(hover.pending(), true)
  hover.enter()
  assert.equal(hover.pending(), false)
  assert.equal(timers.size, 0)
  assert.equal(cleared, 0)
  // 真正停在空隙里：计时到了清除一次，重复 leave 只保留一个计时器。
  hover.leave()
  hover.leave()
  assert.equal(timers.size, 1)
  for (const [handle, callback] of [...timers]) {
    timers.delete(handle)
    callback()
  }
  assert.equal(cleared, 1)
  assert.equal(hover.pending(), false)
  // 离开看板立即清除并取消待执行计时；dispose 只取消不回调。
  hover.leave()
  hover.clearNow()
  assert.equal(cleared, 2)
  assert.equal(timers.size, 0)
  hover.leave()
  hover.dispose()
  assert.equal(cleared, 2)
  assert.equal(timers.size, 0)
})

test('workspace counts group visible cards by workspaceId', () => {
  const rows = [
    task({ id: 'a', workspaceId: 'ws_1' }),
    task({ id: 'b', workspaceId: 'ws_1' }),
    task({ id: 'c', workspaceId: 'ws_2' }),
    task({ id: 'd' }),
    task({ id: 'ghost', status: 'cancelled', workspaceId: 'ws_1' }),
  ]
  const counts = boardWorkspaceCounts(boardVisibleTasks(rows))
  assert.equal(counts.get('ws_1'), 2)
  assert.equal(counts.get('ws_2'), 1)
  assert.equal(counts.get(''), 1)
})

test('dependencyEdgePath connects the nearest pair of edges instead of the left-mid edge', () => {
  // 截图（2026-11-26）实测几何：待派发列两张卡上下相邻，运行中卡在第三列偏上。
  const pendingTop = { left: 40, right: 257, top: 38, bottom: 239 }
  const pendingBottom = { left: 40, right: 257, top: 248, bottom: 449 }
  const running = { left: 572, right: 815, top: 38, bottom: 159 }
  // 同一列纵排：从下卡顶边中点垂直连到上卡底边中点，不再绕到左/右侧边的正中。
  assert.equal(
    dependencyEdgePath(pendingBottom, pendingTop),
    'M 148.5 248 C 148.5 238, 148.5 249, 148.5 239',
  )
  assert.equal(
    dependencyEdgePath(pendingTop, pendingBottom),
    'M 148.5 239 C 148.5 249, 148.5 238, 148.5 248',
  )
  // 跨列：从运行中卡左边的**中点**连到左侧目标卡右边的**中点**。
  assert.equal(
    dependencyEdgePath(running, pendingBottom),
    'M 572 98.5 C 439.7 98.5, 389.3 348.5, 257 348.5',
  )
  // 跨列、目标在上：两端仍然是各自边的中点，不是投影到对端中心。
  assert.equal(
    dependencyEdgePath(pendingTop, running),
    'M 257 138.5 C 389.3 138.5, 439.7 98.5, 572 98.5',
  )
})


test('dependencyEdgePath anchors every edge on its own side midpoint (fan-in converges)', () => {
  // 2026-11-27 反馈几何：运行中三张卡都依赖待派发的同一张卡。
  const target = { left: 40, right: 257, top: 137, bottom: 286 }
  const sources = [
    { left: 572, right: 815, top: 137, bottom: 212 },
    { left: 572, right: 815, top: 221, bottom: 318 },
    { left: 572, right: 815, top: 347, bottom: 455 },
  ]
  const ends = sources.map((from) => dependencyEdgePath(from, target).split(' ').slice(-2).join(' '))
  // 同一个目标卡：三条线落在同一个点（右边中点 211.5），不再有 274/274/... 的错位箭头。
  assert.deepEqual(ends, ['257 211.5', '257 211.5', '257 211.5'])
  // 每条线都从自己卡片的左边中点出发（不再被 12px 内缩推到接近角落）。
  const starts = sources.map((from) => {
    const [x, y] = dependencyEdgePath(from, target).replace('M ', '').split(' C ')[0]?.split(' ') ?? []
    return `${x ?? ''} ${y ?? ''}`
  })
  assert.deepEqual(starts, ['572 174.5', '572 269.5', '572 401'])
})


test('dependencyEdgePath never anchors on a card corner and never emits NaN', () => {
  // 极窄/极矮的卡：端点退化为边中点，仍然落在边上。
  const flat = { left: 0, right: 100, top: 0, bottom: 10 }
  const tall = { left: 200, right: 300, top: 300, bottom: 420 }
  const d = dependencyEdgePath(flat, tall)
  assert.doesNotMatch(d, /NaN|Infinity/)
  assert.equal(d, 'M 100 5 C 142 5, 158 360, 200 360')
  // 反向依赖（目标在左侧）：从右边卡片的左边中点出发，进入左边卡片的右边中点。
  const left = { left: 40, right: 257, top: 38, bottom: 239 }
  const right = { left: 572, right: 815, top: 38, bottom: 159 }
  assert.equal(
    dependencyEdgePath(right, left),
    'M 572 98.5 C 439.7 98.5, 389.3 138.5, 257 138.5',
  )
})


test('dependencyEdgeCurve and dependencyEdgePointAt share the path geometry', () => {
  const from = { left: 40, right: 257, top: 38, bottom: 239 }
  const to = { left: 572, right: 815, top: 300, bottom: 420 }
  const curve = dependencyEdgeCurve(from, to)
  assert.deepEqual(dependencyEdgePointAt(curve, 0), { x: 257, y: 138.5 })
  assert.deepEqual(dependencyEdgePointAt(curve, 1), { x: 572, y: 360 })
  // 跨列对称控制点：t=0.5 落在两端中点的正中。
  assert.deepEqual(dependencyEdgePointAt(curve, 0.5), { x: 414.5, y: 249.25 })
  assert.equal(
    `M ${curve.sx} ${curve.sy}`,
    dependencyEdgePath(from, to).split(' C ')[0],
  )
  // 同列纵排：中点落在两卡之间的竖直空隙。
  const top = { left: 40, right: 257, top: 38, bottom: 160 }
  const bottom = { left: 40, right: 257, top: 168, bottom: 290 }
  const vertical = dependencyEdgeCurve(top, bottom)
  assert.deepEqual(dependencyEdgePointAt(vertical, 0.5), { x: 148.5, y: 164 })
})

test('dependencyEdgeLabelWidth estimates CJK and Latin pills for placement', () => {
  // 三字全角「验收后」：3 × 9.5 + 左右 10 = 39；英文按 0.56 字号计。
  assert.equal(dependencyEdgeLabelWidth('验收后'), 39)
  assert.equal(dependencyEdgeLabelWidth('报告后'), 39)
  assert.equal(dependencyEdgeLabelWidth('Accept'), 42)
  // 单字符号不窄于最小药丸宽，否则背景框包不住字。
  assert.equal(dependencyEdgeLabelWidth('✓'), DEPENDENCY_LABEL_GLYPH_WIDTH)
})

test('placeDependencyLabel keeps the pill in the gutter between card contents', () => {
  // 卡片内容框内缩 12/10：自由横向缝隙 = 8 + 12 + 12 + 8 = 52px，39px 标签放得下。
  const from = { left: 0, right: 180, top: 40, bottom: 160 }
  const to = { left: 220, right: 400, top: 220, bottom: 340 }
  const obstacles = [
    { left: 12, right: 168, top: 50, bottom: 150 },
    { left: 232, right: 388, top: 230, bottom: 330 },
  ]
  const curve = dependencyEdgeCurve(from, to)
  const spot = placeDependencyLabel(curve, 39, DEPENDENCY_LABEL_HEIGHT, { width: 600, height: 500 }, obstacles, [])
  assert.ok(spot !== null)
  const pill = {
    left: spot.x - 19.5, right: spot.x + 19.5,
    top: spot.y - DEPENDENCY_LABEL_HEIGHT / 2, bottom: spot.y + DEPENDENCY_LABEL_HEIGHT / 2,
  }
  assert.ok(obstacles.every((box) => pill.right <= box.left || pill.left >= box.right || pill.bottom <= box.top || pill.top >= box.bottom))
  // 优先钉在线中点（t=0.5）。
  assert.equal(spot.x, 200)
  assert.equal(spot.y, 190)
  // 没有空位时返回 null，由调用方降级文案。
  const blocked = [{ left: 150, right: 250, top: 80, bottom: 300 }]
  assert.equal(placeDependencyLabel(curve, 39, DEPENDENCY_LABEL_HEIGHT, { width: 600, height: 500 }, blocked, []), null)
  // 中点被已有标签占用时沿曲线找空位，而不是直接消失。
  const occupied = [{ left: 180, right: 220, top: 182, bottom: 198 }]
  const shifted = placeDependencyLabel(curve, 39, DEPENDENCY_LABEL_HEIGHT, { width: 600, height: 500 }, obstacles, occupied)
  assert.ok(shifted !== null)
  assert.notEqual(shifted.y, 190)
  // 越出看板可视区时不放标签。
  assert.equal(placeDependencyLabel(curve, 39, DEPENDENCY_LABEL_HEIGHT, { width: 150, height: 500 }, obstacles, []), null)
})

test('the full-word label tier is reserved for overlay widths at or above 640', () => {
  assert.equal(DEPENDENCY_LABEL_FULL_MIN_WIDTH, 640)
})


test('board columns default to five equal tracks and resize keeps the sum', () => {
  const base = [...DEFAULT_BOARD_COLUMN_FR]
  assert.equal(base.length, 5)
  const next = resizeBoardColumnFr(base, 0, 120, 1200)
  assert.equal(next.length, 5)
  assert.ok(Math.abs(next.reduce((sum, value) => sum + value, 0) - 5) < 1e-9)
  assert.ok((next[0] ?? 0) > 1 && (next[1] ?? 0) < 1)
  // 拖到最左：两列都不低于 180px 换算的 fr，总和不变。
  const clamped = resizeBoardColumnFr(base, 0, -10_000, 1200)
  const minFr = (180 * 5) / 1200
  assert.ok((clamped[0] ?? 0) >= minFr - 1e-9)
  assert.ok((clamped[1] ?? 0) >= minFr - 1e-9)
  assert.ok(Math.abs(clamped.reduce((sum, value) => sum + value, 0) - 5) < 1e-9)
  // 最后一个列没有右分隔条；无宽度时不计算。
  assert.deepEqual(resizeBoardColumnFr(base, 4, 100, 1200), base)
  assert.deepEqual(resizeBoardColumnFr(base, 0, 100, 0), base)
})

test('normalizeBoardColumnFr accepts only five positive numbers', () => {
  assert.deepEqual(normalizeBoardColumnFr([1, 1, 1, 1, 1]), [1, 1, 1, 1, 1])
  assert.equal(normalizeBoardColumnFr([1, 1, 1, 1]), null)
  assert.equal(normalizeBoardColumnFr([1, 1, 1, 1, 0]), null)
  assert.equal(normalizeBoardColumnFr('nope'), null)
  assert.equal(normalizeBoardColumnFr([1, 1, 1, 1, Number.NaN]), null)
})

test('board density is a compact/detailed preference with a safe fallback', () => {
  assert.equal(BOARD_DENSITY_STORAGE_KEY, 'dshc:board-density:v1')
  assert.equal(normalizeBoardDensity('compact'), 'compact')
  assert.equal(normalizeBoardDensity('detailed'), 'detailed')
  // 缺失/损坏/未知值一律回落详细卡，避免旧偏好让看板变成意外形态。
  assert.equal(normalizeBoardDensity(undefined), 'detailed')
  assert.equal(normalizeBoardDensity('tiny'), 'detailed')

  const memory = new Map<string, string>()
  const storage = {
    getItem: (key: string): string | null => memory.get(key) ?? null,
    setItem: (key: string, value: string): void => { memory.set(key, value) },
  }
  assert.equal(readStoredBoardDensity(storage), 'detailed')
  storeBoardDensity('compact', storage)
  assert.equal(memory.get(BOARD_DENSITY_STORAGE_KEY), 'compact')
  assert.equal(readStoredBoardDensity(storage), 'compact')
  storeBoardDensity('detailed', storage)
  assert.equal(readStoredBoardDensity(storage), 'detailed')
})

test('card density overrides persist by task id and toggle back to the global value', () => {
  assert.equal(BOARD_DENSITY_OVERRIDES_STORAGE_KEY, 'dshc:board-density-overrides:v1')
  assert.deepEqual(normalizeBoardDensityOverrides(null), {})
  assert.deepEqual(normalizeBoardDensityOverrides('compact'), {})
  assert.deepEqual(
    normalizeBoardDensityOverrides({ t1: 'compact', t2: 'tiny', '': 'detailed', t3: 1 }),
    { t1: 'compact' },
  )
  // 手改存储里的危险 key 直接丢弃。
  assert.deepEqual(
    parseBoardDensityOverrides('{"__proto__":"compact","constructor":"detailed","prototype":"compact","ok":"detailed"}'),
    { ok: 'detailed' },
  )
  assert.deepEqual(parseBoardDensityOverrides('not-json'), {})

  const memory = new Map<string, string>()
  const storage = {
    getItem: (key: string): string | null => memory.get(key) ?? null,
    setItem: (key: string, value: string): void => { memory.set(key, value) },
  }
  storeBoardDensityOverrides({ t1: 'compact' }, storage)
  assert.deepEqual(readStoredBoardDensityOverrides(storage), { t1: 'compact' })

  assert.equal(boardCardDensity('detailed', {}, 't1'), 'detailed')
  assert.equal(boardCardDensity('detailed', { t1: 'compact' }, 't1'), 'compact')
  assert.equal(boardCardDensity('compact', { t1: 'detailed' }, 't1'), 'detailed')

  // 详细 → 紧凑：写入覆盖；再点回详细：等于全局，覆盖删除。
  const compactOne = toggleBoardCardDensity({}, 't1', 'detailed')
  assert.deepEqual(compactOne, { t1: 'compact' })
  assert.deepEqual(toggleBoardCardDensity(compactOne, 't1', 'detailed'), {})
  // 全局紧凑时反向同理。
  const detailedOne = toggleBoardCardDensity({}, 't1', 'compact')
  assert.deepEqual(detailedOne, { t1: 'detailed' })
  assert.deepEqual(toggleBoardCardDensity(detailedOne, 't1', 'compact'), {})

  // 全局切换：同时写全局值与空覆盖表。
  storeBoardDensityPref('compact', {}, storage)
  assert.equal(memory.get(BOARD_DENSITY_STORAGE_KEY), 'compact')
  assert.deepEqual(JSON.parse(memory.get(BOARD_DENSITY_OVERRIDES_STORAGE_KEY) ?? 'null'), {})
  assert.deepEqual(readStoredBoardDensityOverrides(storage), {})
})

test('hover bubble counts merge draft+proposed, queued+running, and exclude trash/unknown', () => {
  const counts = boardColumnCounts([
    task({ id: 'd1', status: 'draft' }),
    task({ id: 'p1', status: 'proposed' }),
    task({ id: 'q1', status: 'queued' }),
    task({ id: 'r1', status: 'running' }),
    task({ id: 'b1', status: 'blocked' }),
    task({ id: 'v1', status: 'review' }),
    task({ id: 'x1', status: 'done' }),
    task({ id: 'c1', status: 'cancelled' }),
    task({ id: 'a1', status: 'archived' }),
    task({ id: 'u1', status: 'weird' }),
  ])
  assert.deepEqual(counts.map(item => [item.id, item.count]), [
    ['proposed', 2], ['running', 2], ['blocked', 1], ['review', 1], ['done', 1],
  ])
  // 无任务时五列都为 0；调用方据此不渲染任何徽标。
  assert.deepEqual(boardColumnCounts([]).map(item => item.count), [0, 0, 0, 0, 0])
})

test('pause 按钮按 session 实际运行状态显示；受阻且会话已停不显示；manual 受阻展示原因', () => {
  const runtime = (sessionRunning: boolean, sessionLive: boolean) => ({
    round: 1, startedAt: 1, elapsedMs: 10, steps: 2, sessionRunning, sessionLive, turnStateKnown: true,
  })
  // running：会话仍在跑才显示；回合已结束 / 会话已停都不显示。
  assert.equal(canPauseTask(task({ id: 'r', status: 'running', primarySessionId: 's', runtime: runtime(true, true) })), true)
  assert.equal(canPauseTask(task({ id: 'r', status: 'running', primarySessionId: 's', runtime: runtime(false, true) })), false)
  assert.equal(canPauseTask(task({ id: 'r', status: 'running', primarySessionId: 's', runtime: runtime(true, false) })), false)
  // 旧 Host（无 runtime/session 字段）：running 保留旧行为。
  assert.equal(canPauseTask(task({ id: 'r', status: 'running', primarySessionId: 's' })), true)
  // queued：会话还 live 就显示；明确已停隐藏；旧 Host 缺字段保留。
  assert.equal(canPauseTask(task({ id: 'q', status: 'queued', primarySessionId: 's', sessionLive: true, sessionRunning: false })), true)
  assert.equal(canPauseTask(task({ id: 'q', status: 'queued', primarySessionId: 's', sessionLive: false, sessionRunning: false })), false)
  assert.equal(canPauseTask(task({ id: 'q', status: 'queued', primarySessionId: 's' })), true)
  // blocked：默认 block 已停会话 → 不显示；keepSession 会话仍在跑才显示补停。
  assert.equal(canPauseTask(task({ id: 'b', status: 'blocked', primarySessionId: 's', sessionLive: false, sessionRunning: false })), false)
  assert.equal(canPauseTask(task({ id: 'b', status: 'blocked', primarySessionId: 's', sessionLive: true, sessionRunning: false })), false)
  assert.equal(canPauseTask(task({ id: 'b', status: 'blocked', primarySessionId: 's', sessionLive: true, sessionRunning: true })), true)
  assert.equal(canPauseTask(task({ id: 'b', status: 'blocked', primarySessionId: 's' })), false)
  // 无主会话 / 其它状态不显示。
  assert.equal(canPauseTask(task({ id: 'n', status: 'running' })), false)
  assert.equal(canPauseTask(task({ id: 'd', status: 'done', primarySessionId: 's' })), false)
  assert.equal(canPauseTask(task({ id: 'v', status: 'review', primarySessionId: 's', sessionLive: true, sessionRunning: true })), false)
  assert.equal(blockDisplayText(task({ id: 'm', block: { reason: '让路', code: 'manual' } })), '让路')
  assert.equal(blockDisplayText(task({ id: 'x', block: { reason: '等外部依赖' } })), '等外部依赖')
  assert.equal(blockDisplayText(task({ id: 'f', block: { reason: 'x', code: 'delivery_failed' } })), 'delivery_failed')
})


// ---------------------------------------------------------------------------
// Board filters (priority × workspace × time, AND-combined, client-only)
// ---------------------------------------------------------------------------

const FILTER_NOW = new Date(2026, 11, 3, 12, 0, 0).getTime()

function dayOffset(days: number): number {
  return new Date(2026, 11, 3 + days, 10, 0, 0).getTime()
}

function filter(overrides: Partial<typeof EMPTY_BOARD_FILTER> = {}): typeof EMPTY_BOARD_FILTER {
  return { ...EMPTY_BOARD_FILTER, ...overrides }
}

test('empty board filter is inactive and keeps every task', () => {
  const rows = [task({ id: 'a', status: 'running' }), task({ id: 'b', status: 'review' })]
  assert.equal(hasBoardFilter(EMPTY_BOARD_FILTER), false)
  assert.deepEqual(filterBoardTasks(rows, EMPTY_BOARD_FILTER, FILTER_NOW).map(row => row.id), ['a', 'b'])
})

test('priority and workspace filters stack with AND', () => {
  const rows = [
    task({ id: 'a', status: 'running', priority: 'high', workspaceId: 'ws_1', createdAt: dayOffset(0) }),
    task({ id: 'b', status: 'running', priority: 'high', workspaceId: 'ws_2', createdAt: dayOffset(0) }),
    task({ id: 'c', status: 'running', priority: 'low', workspaceId: 'ws_1', createdAt: dayOffset(0) }),
    task({ id: 'd', status: 'review', workspaceId: 'ws_1', createdAt: dayOffset(0) }),
  ]
  assert.deepEqual(filterBoardTasks(rows, filter({ priority: 'high' }), FILTER_NOW).map(row => row.id), ['a', 'b'])
  // 缺省 priority 按 normal 处理，不会混进 high。
  assert.deepEqual(filterBoardTasks(rows, filter({ workspaceIds: ['ws_1'] }), FILTER_NOW).map(row => row.id), ['a', 'c', 'd'])
  assert.deepEqual(
    filterBoardTasks(rows, filter({ priority: 'high', workspaceIds: ['ws_1'] }), FILTER_NOW).map(row => row.id),
    ['a'],
  )
})

test('time presets read the selected field and use a local half-open window', () => {
  const today = new Date(2026, 11, 3, 9, 0, 0).getTime()
  const sevenDaysAgo = new Date(2026, 11, 2, 9, 0, 0).getTime()
  const old = new Date(2026, 10, 1, 9, 0, 0).getTime()
  const rows = [
    task({ id: 'created-today', status: 'running', createdAt: today, updatedAt: 1 }),
    task({ id: 'updated-today', status: 'running', createdAt: old, updatedAt: today }),
    task({ id: 'created-yesterday', status: 'running', createdAt: sevenDaysAgo, updatedAt: sevenDaysAgo }),
  ]
  assert.deepEqual(
    filterBoardTasks(rows, filter({ timeField: 'created', timeRange: 'today' }), FILTER_NOW).map(row => row.id),
    ['created-today'],
  )
  assert.deepEqual(
    filterBoardTasks(rows, filter({ timeField: 'updated', timeRange: 'today' }), FILTER_NOW).map(row => row.id),
    ['updated-today'],
  )
  // 今天 + 昨天都在近 7 天窗口内。
  assert.deepEqual(
    filterBoardTasks(rows, filter({ timeField: 'created', timeRange: '7d' }), FILTER_NOW).map(row => row.id),
    ['created-today', 'created-yesterday'],
  )
  assert.deepEqual(boardFilterTimeBounds(filter({ timeRange: '7d' }), FILTER_NOW), {
    from: new Date(2026, 10, 27, 0, 0, 0).getTime(),
  })
})

test('custom time range is inclusive on both local dates', () => {
  const rows = [
    task({ id: 'before', status: 'running', createdAt: new Date(2026, 10, 30, 23, 59, 0).getTime() }),
    task({ id: 'first', status: 'running', createdAt: new Date(2026, 11, 1, 0, 0, 0).getTime() }),
    task({ id: 'last', status: 'running', createdAt: new Date(2026, 11, 2, 23, 59, 0).getTime() }),
    task({ id: 'after', status: 'running', createdAt: new Date(2026, 11, 3, 0, 0, 0).getTime() }),
  ]
  const custom = filter({ timeRange: 'custom', from: '2026-12-01', to: '2026-12-02' })
  assert.deepEqual(filterBoardTasks(rows, custom, FILTER_NOW).map(row => row.id), ['first', 'last'])
  assert.equal(parseBoardFilterDate('2026-12-01'), new Date(2026, 11, 1).getTime())
  assert.equal(parseBoardFilterDate('2026-02-31'), undefined)
  assert.equal(parseBoardFilterDate('2026-1-1'), undefined)
  assert.equal(parseBoardFilterDate(''), undefined)
})

test('time filter falls back between created/updated and excludes rows with no timestamp', () => {
  const at = dayOffset(0)
  assert.equal(boardFilterTaskTime(task({ id: 'a', createdAt: at, updatedAt: 5 }), 'created'), at)
  assert.equal(boardFilterTaskTime(task({ id: 'a', createdAt: undefined, updatedAt: 5 }), 'created'), 5)
  assert.equal(boardFilterTaskTime(task({ id: 'a', createdAt: 7, updatedAt: undefined }), 'updated'), 7)
  assert.equal(boardFilterTaskTime(task({ id: 'a', createdAt: undefined, updatedAt: undefined }), 'created'), undefined)
  assert.equal(matchesBoardFilter(task({ id: 'a', createdAt: undefined, updatedAt: undefined }), filter({ timeRange: 'today' }), FILTER_NOW), false)
})

test('workspace filter options come from visible board cards, sorted by name', () => {
  const rows = [
    task({ id: 'a', status: 'running', workspaceId: 'ws_2' }),
    task({ id: 'b', status: 'review', workspaceId: 'ws_1' }),
    task({ id: 'c', status: 'archived', workspaceId: 'ws_3' }),
    task({ id: 'd', status: 'done' }),
  ]
  const options = boardWorkspaceOptions(rows, [{ id: 'ws_1', name: 'Alpha' }, { id: 'ws_2', name: 'Beta' }])
  assert.deepEqual(options, [{ id: 'ws_1', name: 'Alpha' }, { id: 'ws_2', name: 'Beta' }])
  // 缺失名称不再裸露 id：优先任务带回的可读名称，其次本地化占位。
  assert.deepEqual(boardWorkspaceOptions([
    task({ id: 'x', status: 'running', workspaceId: 'ws_9', workspaceName: '历史工作区' }),
    task({ id: 'y', status: 'running', workspaceId: 'ws_10' }),
  ], []), [
    { id: 'ws_9', name: '历史工作区' },
    { id: 'ws_10', name: '未知工作区' },
  ])
  assert.deepEqual(boardWorkspaceOptions([task({ id: 'x', status: 'running', workspaceId: 'ws_9' })], [], 'Unknown workspace'), [
    { id: 'ws_9', name: 'Unknown workspace' },
  ])
})

test('workspaceDisplayName prefers readable names, then task hint, never raw id, else localized fallback', () => {
  const workspaces = [{ id: 'ws_1', name: 'Alpha' }, { id: 'ws_empty', name: '' }, { id: 'ws_same', name: 'ws_same' }]
  assert.equal(workspaceDisplayName(workspaces, 'ws_1', { unknown: '未知工作区' }), 'Alpha')
  assert.equal(workspaceDisplayName(workspaces, 'ws_empty', { name: '创建时名称', unknown: '未知工作区' }), '创建时名称')
  assert.equal(workspaceDisplayName(workspaces, 'ws_same', { name: '历史名称', unknown: '未知工作区' }), '历史名称')
  assert.equal(workspaceDisplayName(workspaces, 'ws_missing', { name: '历史名称', unknown: '未知工作区' }), '历史名称')
  assert.equal(workspaceDisplayName(workspaces, 'ws_missing', { unknown: '未知工作区' }), '未知工作区')
  assert.equal(workspaceDisplayName(workspaces, 'ws_missing', { name: 'ws_missing', unknown: 'Unknown workspace' }), 'Unknown workspace')
  assert.equal(workspaceDisplayName(workspaces, 'ws_missing', { unknown: 'Unknown workspace' }), 'Unknown workspace')
  assert.equal(workspaceDisplayName(workspaces, undefined, { unknown: '未知工作区' }), '—')
  assert.equal(workspaceDisplayName(workspaces, 'ws_missing', { unset: '未分配', unknown: '未知工作区' }), '未知工作区')
  assert.equal(readableWorkspaceName('  Alpha  ', 'ws_1'), 'Alpha')
  assert.equal(readableWorkspaceName('', 'ws_1'), undefined)
  assert.equal(readableWorkspaceName('ws_1', 'ws_1'), undefined)
})

test('workspace multi-select filters on the union and stacks with other dimensions', () => {
  const rows = [
    task({ id: 'a', status: 'running', workspaceId: 'ws_1', priority: 'high', createdAt: dayOffset(0) }),
    task({ id: 'b', status: 'review', workspaceId: 'ws_2', priority: 'normal', createdAt: dayOffset(0) }),
    task({ id: 'c', status: 'blocked', workspaceId: 'ws_3', priority: 'low', createdAt: dayOffset(-20) }),
    task({ id: 'd', status: 'done', workspaceId: 'ws_1', priority: 'normal' }),
    task({ id: 'e', status: 'proposed' }),
  ]
  // 多选 = 并集（选中集合内即命中），空数组 = 全部（含没有工作区的卡）。
  assert.deepEqual(filterBoardTasks(rows, filter({ workspaceIds: ['ws_1', 'ws_2'] }), FILTER_NOW).map(row => row.id), ['a', 'b', 'd'])
  assert.deepEqual(filterBoardTasks(rows, filter({ workspaceIds: ['ws_3'] }), FILTER_NOW).map(row => row.id), ['c'])
  assert.deepEqual(filterBoardTasks(rows, filter({ workspaceIds: [] }), FILTER_NOW).map(row => row.id), ['a', 'b', 'c', 'd', 'e'])
  assert.equal(hasBoardFilter(filter({ workspaceIds: [] })), false)
  assert.equal(hasBoardFilter(filter({ workspaceIds: ['ws_1'] })), true)
  // 与优先级、时间范围仍按 AND 叠加。
  assert.deepEqual(
    filterBoardTasks(rows, filter({ workspaceIds: ['ws_1', 'ws_2', 'ws_3'], priority: 'high' }), FILTER_NOW).map(row => row.id),
    ['a'],
  )
  assert.deepEqual(
    filterBoardTasks(rows, filter({ workspaceIds: ['ws_1', 'ws_2', 'ws_3'], timeRange: '7d' }), FILTER_NOW).map(row => row.id),
    ['a', 'b'],
  )
  // 选中的工作区没有卡时自然无命中（不会退回「全部」）。
  assert.deepEqual(filterBoardTasks(rows, filter({ workspaceIds: ['ws_missing'] }), FILTER_NOW).map(row => row.id), [])
  // 重复 id 不改变并集语义。
  assert.deepEqual(filterBoardTasks(rows, filter({ workspaceIds: ['ws_1', 'ws_1'] }), FILTER_NOW).map(row => row.id), ['a', 'd'])
})

test('workspace selection options keep selected ids that no longer have a card', () => {
  const rows = [
    task({ id: 'a', status: 'running', workspaceId: 'ws_2' }),
    task({ id: 'b', status: 'review', workspaceId: 'ws_1' }),
  ]
  const workspaces = [{ id: 'ws_1', name: 'Alpha' }, { id: 'ws_2', name: 'Beta' }]
  // 有卡的工作区照旧按名字排序，不因选中变化而收缩。
  assert.deepEqual(boardWorkspaceFilterOptions(rows, workspaces), [
    { id: 'ws_1', name: 'Alpha' }, { id: 'ws_2', name: 'Beta' },
  ])
  // 已选中但当前没有可见卡的工作区追加在末尾，仍可在下拉里取消勾选。
  assert.deepEqual(boardWorkspaceFilterOptions(rows, workspaces, ['ws_gone']), [
    { id: 'ws_1', name: 'Alpha' }, { id: 'ws_2', name: 'Beta' }, { id: 'ws_gone', name: '未知工作区' },
  ])
})

test('workspace multi-select summary shows all / one name / N workspaces', () => {
  const options = [
    { id: 'ws_1', name: 'dsh-commander' },
    { id: 'ws_2', name: 'football-lab' },
    { id: 'ws_3', name: 'deepseek-harness' },
  ]
  const texts = { all: '全部工作区', many: (count: number): string => `${String(count)} 个工作区` }
  assert.deepEqual(boardWorkspaceFilterSummary([], options, texts), { label: '全部工作区', names: [] })
  assert.deepEqual(boardWorkspaceFilterSummary(['ws_2'], options, texts), {
    label: 'football-lab', names: ['football-lab'],
  })
  assert.deepEqual(boardWorkspaceFilterSummary(['ws_1', 'ws_3'], options, texts), {
    label: '2 个工作区', names: ['dsh-commander', 'deepseek-harness'],
  })
  // 缺失的工作区用 id 兜底，不丢选项。
  assert.deepEqual(boardWorkspaceFilterSummary(['ws_gone', 'ws_1'], options, texts), {
    label: '2 个工作区', names: ['未知工作区', 'dsh-commander'],
  })
})

test('workspace multi-select toggle adds, removes, and ignores empty values', () => {
  assert.deepEqual(toggleBoardWorkspaceSelection([], 'ws_1'), ['ws_1'])
  assert.deepEqual(toggleBoardWorkspaceSelection(['ws_1'], 'ws_2'), ['ws_1', 'ws_2'])
  assert.deepEqual(toggleBoardWorkspaceSelection(['ws_1', 'ws_2'], 'ws_1'), ['ws_2'])
  // 重复 id 不会重复追加；空 id 不写筛选。
  assert.deepEqual(toggleBoardWorkspaceSelection(['ws_1'], 'ws_1'), [])
  assert.deepEqual(toggleBoardWorkspaceSelection(['ws_1'], ''), ['ws_1'])
})

test('card workspace click replaces a multi-selection with that single workspace', () => {
  const multi = filter({ workspaceIds: ['ws_1', 'ws_2'], priority: 'high' })
  const replaced = toggleBoardFilterValue(multi, 'workspaceId', 'ws_2')
  assert.deepEqual(replaced.workspaceIds, ['ws_2'])
  // 其它维度（优先级）不被卡片点击清掉。
  assert.equal(replaced.priority, 'high')
  // 已经只剩它时再点 = 取消工作区，其它维度仍在。
  const cleared = toggleBoardFilterValue(replaced, 'workspaceId', 'ws_2')
  assert.deepEqual(cleared.workspaceIds, [])
  assert.equal(cleared.priority, 'high')
  // 点在未选中的工作区 = 替换为那个单值，而不是追加进集合。
  assert.deepEqual(toggleBoardFilterValue(multi, 'workspaceId', 'ws_3').workspaceIds, ['ws_3'])
})

test('session and requirement filters stack with the existing dimensions', () => {
  const rows = [
    task({ id: 'a', status: 'running', workspaceId: 'ws_1', priority: 'high', requirement: '登录改造', primarySessionId: 'sess_a' }),
    task({ id: 'b', status: 'review', workspaceId: 'ws_1', requirement: '登录改造', primarySessionId: 'sess_b' }),
    task({ id: 'c', status: 'running', workspaceId: 'ws_2', requirement: '导出接口', primarySessionId: 'sess_a' }),
    task({ id: 'd', status: 'running', workspaceId: 'ws_1' }),
  ]
  assert.deepEqual(filterBoardTasks(rows, filter({ sessionId: 'sess_a' }), FILTER_NOW).map(row => row.id), ['a', 'c'])
  assert.deepEqual(filterBoardTasks(rows, filter({ requirement: '登录改造' }), FILTER_NOW).map(row => row.id), ['a', 'b'])
  // 需求名按 Host 写入的归一化键比较（trim + 连续空白压一）。
  assert.deepEqual(filterBoardTasks([task({ id: 'x', requirement: ' 登录   改造 ' })], filter({ requirement: '登录 改造' }), FILTER_NOW).map(row => row.id), ['x'])
  assert.deepEqual(
    filterBoardTasks(rows, filter({ workspaceIds: ['ws_1'], requirement: '登录改造', sessionId: 'sess_b' }), FILTER_NOW).map(row => row.id),
    ['b'],
  )
  // 未设置分组：无需求 / 未绑定会话各成一档。
  assert.deepEqual(filterBoardTasks(rows, filter({ sessionId: BOARD_FILTER_UNSET }), FILTER_NOW).map(row => row.id), ['d'])
  assert.deepEqual(filterBoardTasks(rows, filter({ requirement: BOARD_FILTER_UNSET }), FILTER_NOW).map(row => row.id), ['d'])
  assert.equal(hasBoardFilter(filter({ sessionId: 'sess_a' })), true)
  assert.equal(hasBoardFilter(filter({ requirement: '登录改造' })), true)
  assert.equal(matchesBoardFilter(task({ id: 'u', requirement: '' }), filter({ requirement: BOARD_FILTER_UNSET }), FILTER_NOW), true)
})

test('session/requirement filter options come from the full visible board', () => {
  const rows = [
    task({ id: 'a', status: 'running', requirement: '登录改造', primarySessionId: 'sess_a', primarySessionTitle: '登录问题排查' }),
    task({ id: 'b', status: 'review', requirement: '登录改造', primarySessionId: 'sess_b' }),
    task({ id: 'c', status: 'running', requirement: '导出接口' }),
    task({ id: 'd', status: 'archived', requirement: '回收站', primarySessionId: 'sess_gone' }),
  ]
  const visible = boardVisibleTasks(rows)
  const index = buildBoardSessionIndex(visible, [{ sessionId: 'sess_b', taskId: 'b', title: '导出接口联调' }])
  assert.deepEqual(boardSessionFilterOptions(visible, index), [
    { value: 'sess_b', name: '导出接口联调' },
    { value: 'sess_a', name: '登录问题排查' },
    { value: BOARD_FILTER_UNSET, name: '', none: true },
  ])
  assert.deepEqual(boardRequirementFilterOptions(visible), [
    { value: '导出接口', name: '导出接口' },
    { value: '登录改造', name: '登录改造' },
  ])
  // 没有未绑定会话/未设需求时不生成「未设置」分组。
  assert.deepEqual(boardSessionFilterOptions([rows[0]], index).map(option => option.value), ['sess_a'])
  assert.deepEqual(boardRequirementFilterOptions([rows[0]]).map(option => option.value), ['登录改造'])
  assert.deepEqual(boardRequirementFilterOptions([task({ id: 'z' })]).map(option => option.value), [BOARD_FILTER_UNSET])
})

test('card field toggle sets one dimension and the same click clears it', () => {
  const base = filter({ priority: 'high', workspaceIds: ['ws_1'] })
  const withRequirement = toggleBoardFilterValue(base, 'requirement', '登录改造')
  assert.equal(withRequirement.requirement, '登录改造')
  // 其它维度保持不动。
  assert.equal(withRequirement.priority, 'high')
  assert.deepEqual(withRequirement.workspaceIds, ['ws_1'])
  // 再点同一值 = 取消该维度，其它筛选仍在。
  const cleared = toggleBoardFilterValue(withRequirement, 'requirement', '登录改造')
  assert.equal(cleared.requirement, '')
  assert.equal(cleared.priority, 'high')
  // 点另一个值 = 替换该维度。
  assert.equal(toggleBoardFilterValue(withRequirement, 'requirement', '导出接口').requirement, '导出接口')
  assert.equal(toggleBoardFilterValue(base, 'sessionId', 'sess_a').sessionId, 'sess_a')
  // 工作区集合恰好只有它时，再点卡片 = 取消；空值（未设置工作区）不写筛选。
  assert.deepEqual(toggleBoardFilterValue(base, 'workspaceId', 'ws_1').workspaceIds, [])
  assert.deepEqual(toggleBoardFilterValue(base, 'workspaceId', ''), base)
})

// ---------------------------------------------------------------------------
// 关键词模糊匹配（标题 / 需求 / 会话标题）
// ---------------------------------------------------------------------------

test('keyword matches task title, requirement, and session title case-insensitively', () => {
  const rows = [
    task({ id: 'title', title: 'API Gateway 重构', requirement: '交付', primarySessionId: 's1', primarySessionTitle: '接口联调' }),
    task({ id: 'requirement', title: '导出联调', requirement: '登录 改造', primarySessionId: 's2', primarySessionTitle: '登录问题排查' }),
    task({ id: 'session', title: '收尾', requirement: '交付', primarySessionId: 's3', primarySessionTitle: '支付回调排查' }),
    task({ id: 'none', title: '无关', requirement: '其他' }),
  ]
  const ids = (keyword: string | undefined): string[] => filterBoardTasks(rows, filter({ keyword }), FILTER_NOW).map(row => row.id)
  // 标题：大小写不敏感（输入小写命中大写标题）。
  assert.deepEqual(ids('api gateway'), ['title'])
  assert.deepEqual(ids('API GATEWAY'), ['title'])
  // 标题：中文子串。
  assert.deepEqual(ids('重构'), ['title'])
  // 需求：归一化后的中文子串（连续空白已压成一格）。
  assert.deepEqual(ids('登录 改'), ['requirement'])
  // 会话标题：任务行自带的标题。
  assert.deepEqual(ids('支付'), ['session'])
  // 会话标题不是标题/需求时也能单独命中。
  assert.deepEqual(ids('接口'), ['title'])
  // 空关键词等于不筛选；首尾空白不影响命中。
  assert.deepEqual(ids('  '), ['title', 'requirement', 'session', 'none'])
  assert.deepEqual(ids(' 重构 '), ['title'])
  assert.deepEqual(ids(''), ['title', 'requirement', 'session', 'none'])
  assert.equal(hasBoardFilter(filter({ keyword: '   ' })), false)
  assert.equal(hasBoardFilter(filter({ keyword: ' 重构 ' })), true)
  assert.equal(normalizeBoardKeyword('  登录  '), '登录')
})

test('keyword falls back to the session-title index when the task row has none', () => {
  const rows = [
    task({ id: 'indexed', title: '收尾', requirement: '交付', primarySessionId: 's9' }),
    task({ id: 'unbound', title: '收尾二', requirement: '交付' }),
  ]
  const titles = new Map([['s9', '导出接口联调']])
  assert.deepEqual(filterBoardTasks(rows, filter({ keyword: '导出' }), FILTER_NOW, titles).map(row => row.id), ['indexed'])
  // 没有索引时不猜会话标题，只用标题/需求。
  assert.deepEqual(filterBoardTasks(rows, filter({ keyword: '导出' }), FILTER_NOW).map(row => row.id), [])
  assert.deepEqual(boardKeywordFields(rows[0], titles), { title: '收尾', requirement: '交付', sessionTitle: '导出接口联调' })
  assert.equal(boardKeywordMatch(rows[1], '导出', titles), false)
})

test('keyword stacks with workspace and priority filters (AND)', () => {
  const rows = [
    task({ id: 'a', title: '登录改造', requirement: '登录改造', workspaceId: 'ws_1', priority: 'high' }),
    task({ id: 'b', title: '登录验收', requirement: '登录改造', workspaceId: 'ws_2', priority: 'high' }),
    task({ id: 'c', title: '登录改造', requirement: '登录改造', workspaceId: 'ws_1', priority: 'low' }),
  ]
  assert.deepEqual(
    filterBoardTasks(rows, filter({ keyword: '登录', workspaceIds: ['ws_1'] }), FILTER_NOW).map(row => row.id),
    ['a', 'c'],
  )
  assert.deepEqual(
    filterBoardTasks(rows, filter({ keyword: '登录', workspaceIds: ['ws_1'], priority: 'high' }), FILTER_NOW).map(row => row.id),
    ['a'],
  )
  assert.deepEqual(
    filterBoardTasks(rows, filter({ keyword: '验收', workspaceIds: ['ws_1'] }), FILTER_NOW).map(row => row.id),
    [],
  )
  // 清空筛选回到全集（关键词随 EMPTY_BOARD_FILTER 一起清掉）。
  assert.equal(EMPTY_BOARD_FILTER.keyword, '')
  assert.deepEqual(filterBoardTasks(rows, { ...EMPTY_BOARD_FILTER }, FILTER_NOW).map(row => row.id), ['a', 'b', 'c'])
})

test('keyword segments split every case-insensitive occurrence for inline highlight', () => {
  assert.deepEqual(boardKeywordSegments('API api 重构', 'API'), [
    { text: 'API', hit: true },
    { text: ' ', hit: false },
    { text: 'api', hit: true },
    { text: ' 重构', hit: false },
  ])
  assert.deepEqual(boardKeywordSegments('登录改造', '改造'), [
    { text: '登录', hit: false },
    { text: '改造', hit: true },
  ])
  // 无关键词 = 单段未命中；空文本 = 空数组。
  assert.deepEqual(boardKeywordSegments('登录改造', '  '), [{ text: '登录改造', hit: false }])
  assert.deepEqual(boardKeywordSegments('', '登录'), [])
  assert.deepEqual(boardKeywordSegments('xxx', 'x'), [
    { text: 'x', hit: true }, { text: 'x', hit: true }, { text: 'x', hit: true },
  ])
})

// ---------------------------------------------------------------------------
// 泳道隐藏（整列含列头；剩余列重新分配宽度，不改筛选/计数）
// ---------------------------------------------------------------------------

test('lane hide keeps known column ids only and round-trips through storage shape', () => {
  assert.deepEqual(normalizeBoardHidden(undefined), [])
  assert.deepEqual(normalizeBoardHidden('running'), [])
  assert.deepEqual(normalizeBoardHidden(['done', 'running', 'nope', 'running']), ['running', 'done'])
  assert.deepEqual(normalizeBoardHidden([1, null, {}, 'review']), ['review'])
  assert.deepEqual(toggleBoardHidden([], 'blocked'), ['blocked'])
  assert.deepEqual(toggleBoardHidden(['blocked', 'done'], 'blocked'), ['done'])
  assert.deepEqual(toggleBoardHidden(['done'], 'review'), ['review', 'done'])
  assert.equal(BOARD_HIDDEN_STORAGE_KEY, 'dshc:board-hidden:v2')
})

test('hidden lanes leave the grid; visible lanes keep their fr ratios and resized widths', () => {
  // 隐藏两列后只剩三根网格轨道（列头也随之不渲染）。
  assert.deepEqual(boardVisibleColumns(['proposed', 'done']).map(column => column.id), ['running', 'blocked', 'review'])
  assert.deepEqual(boardVisibleColumns([]).map(column => column.id), ['proposed', 'running', 'blocked', 'review', 'done'])
  assert.deepEqual(visibleBoardColumnFr([1, 1, 1, 1, 1], ['proposed', 'done']), [1, 1, 1])
  assert.deepEqual(visibleBoardColumnFr([2, 1, 1, 1, 3], ['running']), [2, 1, 1, 3])

  // 可见列拖拽只改自己的 fr；隐藏列保留原值，恢复后仍回到原比例。
  const resizedVisible = [2, 1, 1]
  assert.deepEqual(applyVisibleBoardColumnFr([2, 1, 1, 1, 3], ['running'], resizedVisible), [2, 1, 1, 1, 3])
  assert.deepEqual(applyVisibleBoardColumnFr([1, 1, 1, 1, 1], ['proposed', 'done'], [3, 1, 1]), [1, 3, 1, 1, 1])
  // 空/短缺的可见 fr 不覆盖原值（防御损坏的拖拽状态）。
  assert.deepEqual(applyVisibleBoardColumnFr([1, 1, 1, 1, 1], ['proposed'], []), [1, 1, 1, 1, 1])
})

test('capability badge uses task.capability for running and review alike', () => {
  const base = { status: 'applied', enabledCount: 2, disabledCount: 3 }
  const running = boardCapabilityBadge(task({ id: 'r', status: 'running', capability: base }))
  const review = boardCapabilityBadge(task({ id: 'v', status: 'review', capability: base }))
  assert.deepEqual(running, { enabled: 2, total: 5, noSelection: false, degraded: false })
  assert.deepEqual(review, running)
  assert.equal(boardCapabilityBadge(task({ id: 'n', status: 'running' })), null)
  assert.equal(boardCapabilityBadge(task({ id: 'n', status: 'running', capability: null })), null)
  assert.equal(boardCapabilityBadge(task({ id: 'n', status: 'running', capability: { status: 'none' } })), null)
  // 0/0 只在「显式未选中」或降级时保留，其余隐藏。
  assert.equal(boardCapabilityBadge(task({ id: 'n', status: 'running', capability: { status: 'applied', enabledCount: 0, disabledCount: 0 } })), null)
  const noSelection = boardCapabilityBadge(task({
    id: 'n', status: 'running', capability: { status: 'applied', enabledCount: 0, disabledCount: 0, reason: 'no_capability_selected' },
  }))
  assert.equal(noSelection?.noSelection, true)
  assert.equal(noSelection?.total, 0)
  const degraded = boardCapabilityBadge(task({
    id: 'n', status: 'running', capability: { status: 'fallback', enabledCount: 0, disabledCount: 0, degraded: true, reason: 'rank_failed', errorCode: 'bad-request', attempts: 1 },
  }))
  // 卡片投影只保留数量所需字段；降级原因/错误码/重试次数仍留在 task.capability 里。
  assert.deepEqual(degraded, { enabled: 0, total: 0, noSelection: false, degraded: true })
  const degradedCounts = boardCapabilityBadge(task({
    id: 'n', status: 'running', capability: { status: 'fallback', enabledCount: 2, disabledCount: 1, degraded: true, reason: 'rank_failed' },
  }))
  assert.deepEqual(degradedCounts, { enabled: 2, total: 3, noSelection: false, degraded: true })
})

test('capability metric count comes from capabilities summary across statuses; missing data hides it', () => {
  // Host capabilitySummary: enabledCount = capabilities.enabled.length, disabledCount = disabledCount ?? disabled.length。
  // 示例卡 A：enabled 13 项，disabledCount 177 → 只显示已启用（已选择）数 13。
  const cardA = boardCapabilityBadge(task({ id: 'a', status: 'running', capability: { status: 'applied', enabledCount: 13, disabledCount: 177 } }))
  assert.ok(cardA !== null)
  assert.equal(boardCapabilityCountText(cardA), '13')
  assert.equal(boardCapabilityCountText(cardA).includes('/'), false)
  // 示例卡 B：enabled 23 项，disabledCount 161 → 只显示 23。
  const cardB = boardCapabilityBadge(task({ id: 'b', status: 'review', capability: { status: 'applied', enabledCount: 23, disabledCount: 161 } }))
  assert.ok(cardB !== null)
  assert.equal(boardCapabilityCountText(cardB), '23')
  // done / proposed 等其它状态同样取 task.capability，不按 status 白名单。
  for (const status of ['draft', 'proposed', 'queued', 'blocked', 'done']) {
    const badge = boardCapabilityBadge(task({ id: status, status, capability: { status: 'applied', enabledCount: 4, disabledCount: 6 } }))
    assert.ok(badge !== null, `${status} should yield a capability badge`)
    assert.equal(boardCapabilityCountText(badge), '4')
  }
  // 无能力数据 / none：不渲染（null → 元信息行没有 capability 胶囊）。
  assert.equal(boardCapabilityBadge(task({ id: 'none', status: 'done' })), null)
  assert.equal(boardCapabilityBadge(task({ id: 'none2', status: 'done', capability: null })), null)
  assert.equal(boardCapabilityBadge(task({ id: 'none3', status: 'done', capability: { status: 'none' } })), null)
  // 降级：已启用数保留，0 数量用 —；未选中：只显示 0（不再显示总数）。
  assert.equal(boardCapabilityCountText(boardCapabilityBadge(task({ id: 'd', status: 'running', capability: { status: 'fallback', enabledCount: 0, disabledCount: 0, degraded: true } }))!), '—')
  assert.equal(boardCapabilityCountText(boardCapabilityBadge(task({ id: 'n', status: 'running', capability: { status: 'applied', enabledCount: 0, disabledCount: 8, reason: 'no_capability_selected' } }))!), '0')
  assert.equal(boardCapabilityCountText(boardCapabilityBadge(task({ id: 'dg', status: 'running', capability: { status: 'fallback', enabledCount: 2, disabledCount: 1, degraded: true } }))!), '2')
  // capabilityNeeds 不参与：仅有 capabilityNeeds（草稿提示）而无 capability 数据时仍隐藏。
  assert.equal(boardCapabilityBadge(task({ id: 'needs', status: 'proposed', capability: null, capabilityNeeds: ['a', 'b'] })), null)
})

test('workspace tones resolve hash collisions and stay stable for the same set', () => {
  // 真实看板曾出现三个工作区都映射到 8 色板同一槽位（dsh-commander / dsh-quick-action / Research）。
  const commander = '425e43bd-708a-4781-828f-a4d9cb7350e8'
  const quickAction = '28a9ad76-7f02-4f6c-a5d3-ef12c5ea43e5'
  const research = 'c5980907-a6e6-4552-9f3f-10e336f9fbf2'
  // 前两个 id 在 12 色板里仍首选同一槽位，必须靠顺延区分。
  assert.equal(workspacePreferredTone(commander), workspacePreferredTone(quickAction))
  const ids = [commander, quickAction, research]
  const tones = assignWorkspaceTones(ids)
  assert.equal(new Set(tones.values()).size, 3, `collision: ${[...tones].map(([id, tone]) => `${id}=${tone}`).join(', ')}`)
  for (const tone of tones.values()) assert.ok(tone >= 0 && tone < WORKSPACE_TONE_COUNT)

  // 顺序不同、重复 id、空 id 不影响结果；同一组工作区刷新/重开颜色不变。
  const reversed = assignWorkspaceTones([research, quickAction, commander, quickAction, undefined, '', '  '])
  assert.deepEqual([...reversed.entries()].sort(), [...tones.entries()].sort())
  assert.equal(assignWorkspaceTones([commander]).get(commander), workspacePreferredTone(commander))
})

test('workspace tone assignment never loops or leaves the palette when exhausted', () => {
  const ids = Array.from({ length: WORKSPACE_TONE_COUNT + 4 }, (_, index) => `ws_${String(index).padStart(2, '0')}`)
  const tones = assignWorkspaceTones(ids)
  assert.equal(tones.size, ids.length)
  const used = new Set(tones.values())
  assert.equal(used.size, WORKSPACE_TONE_COUNT)
  for (const tone of tones.values()) assert.ok(tone >= 0 && tone < WORKSPACE_TONE_COUNT)
})

test('requirement options dedupe existing names for the detail picker', () => {
  assert.deepEqual(boardRequirementOptions([]), [])
  assert.deepEqual(
    boardRequirementOptions([
      { requirement: '任务板关联与需求层' },
      { requirement: ' 任务板关联与需求层 ' },
      { requirement: '发布流水线' },
      { requirement: undefined },
      {},
    ]),
    ['发布流水线', '任务板关联与需求层'],
  )
})

test('isReportPendingTask only marks review tasks with a pending report', () => {
  assert.equal(isReportPendingTask({ status: 'review', reportPending: { since: 5 } }), true)
  assert.equal(isReportPendingTask({ status: 'review', reportPending: {} }), true)
  // 普通待验收（无标记）、其他状态即便残留标记也不算待报。
  assert.equal(isReportPendingTask({ status: 'review' }), false)
  assert.equal(isReportPendingTask({ status: 'running', reportPending: { since: 5 } }), false)
  assert.equal(isReportPendingTask({ status: 'done', reportPending: { since: 5 } }), false)
})

test('已开工任务的未放行依赖属于「下一轮等待」：卡片 chip/抽屉只影响下一次派发', () => {
  for (const status of ['queued', 'running', 'blocked', 'review']) assert.equal(isStartedTaskStatus(status), true)
  for (const status of ['draft', 'proposed', 'done', 'cancelled', 'archived', 'weird', undefined]) assert.equal(isStartedTaskStatus(status), false)
  const waitingEdge = { taskId: 'up', mode: 'done' as const, explicit: false, state: 'waiting-accept' as const }
  const reportEdge = { taskId: 'up', mode: 'report' as const, explicit: true, state: 'waiting-report' as const }
  const doneEdge = { taskId: 'up', mode: 'done' as const, explicit: false, state: 'done' as const }
  assert.equal(edgeWaitsNextRound({ status: 'running' }, waitingEdge), true)
  assert.equal(edgeWaitsNextRound({ status: 'review' }, reportEdge), true)
  assert.equal(edgeWaitsNextRound({ status: 'draft' }, waitingEdge), false, '未开工仍是本轮准备等待')
  assert.equal(edgeWaitsNextRound({ status: 'running' }, doneEdge), false, '已放行不叫等待')
})


test('boardFilterActiveCount counts active dimensions without counting time field alone', () => {
  assert.equal(boardFilterActiveCount(EMPTY_BOARD_FILTER), 0)
  assert.equal(boardFilterActiveCount(filter({ priority: 'high' })), 1)
  assert.equal(boardFilterActiveCount(filter({ keyword: '  ' })), 0)
  assert.equal(boardFilterActiveCount(filter({ keyword: ' api ' })), 1)
  assert.equal(boardFilterActiveCount(filter({ workspaceIds: ['ws_1', 'ws_2'] })), 1)
  assert.equal(boardFilterActiveCount(filter({
    priority: 'high', workspaceIds: ['ws_1'], sessionId: 'sess_1', requirement: '登录改造', keyword: 'api', timeRange: 'custom',
  })), 6)
  assert.equal(boardFilterActiveCount(filter({ timeField: 'updated' })), 0)
  assert.equal(boardFilterActiveCount(filter({ timeRange: 'all', from: '2026-12-01' })), 0)
  assert.equal(boardFilterActiveCount(EMPTY_BOARD_FILTER, 0), 0)
  assert.equal(boardFilterActiveCount(EMPTY_BOARD_FILTER, 3), 1)
  assert.equal(boardFilterActiveCount(filter({ keyword: 'api' }), 2), 2)
})
