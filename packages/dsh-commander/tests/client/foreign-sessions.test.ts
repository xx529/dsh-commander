/**
 * 运行中列非 commander 会话卡（方案 A 纯 Client）纯函数 + 数据源单测。
 *
 * 覆盖：commander 归属集合、running/completionUnread 候选、排除项、
 * dismissed 版本语义、owner 隐私门、既有筛选兼容、数据源订阅与晚到服务。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  asForeignSessionListSource,
  asForeignWorkspacesSource,
  commanderSessionIds,
  createForeignSessionsSource,
  filterForeignSessionCards,
  isOwnerPeer,
  selectForeignSessions,
  workspaceIdForCwd,
} from '../../src/client/foreign-sessions.ts'
import type {
  ForeignSessionListSource,
  ForeignSessionListState,
  ForeignSessionRow,
  ForeignSessionsSource,
  ForeignWorkspacesSource,
} from '../../src/client/foreign-sessions.ts'
import { EMPTY_BOARD_FILTER } from '../../src/client/board.ts'
import type { BoardFilter } from '../../src/client/board.ts'

function row(id: string, overrides: Partial<ForeignSessionRow> = {}): ForeignSessionRow {
  return { id, displayTitle: `Title ${id}`, updatedAt: 1_000, ...overrides }
}

function list(rows: ForeignSessionRow[]): ForeignSessionListState {
  return { ids: rows.map(item => item.id), byId: Object.fromEntries(rows.map(item => [item.id, item])) }
}

function filter(overrides: Partial<BoardFilter> = {}): BoardFilter {
  return { ...EMPTY_BOARD_FILTER, showAllSessions: true, ...overrides }
}

function status(overrides: { running?: boolean; completionUnread?: boolean; completionFailed?: boolean } = {}) {
  return { running: false, completionUnread: false, ...overrides }
}

test('commanderSessionIds collects binding / former commanders / tasks rounds / work sessions', () => {
  const ids = commanderSessionIds({
    binding: { sessionId: 'cmd_now' },
    formerCommanders: [{ sessionId: 'cmd_old' }, { sessionId: '' }],
    tasks: [
      { primarySessionId: 'work_primary', rounds: [{ sessionId: 'work_round_1' }, { sessionId: 'work_round_2' }] },
      { primarySessionId: '' },
    ],
    workSessions: [{ sessionId: 'work_link' }, { sessionId: 'work_primary' }],
  })
  assert.deepEqual([...ids].sort(), ['cmd_now', 'cmd_old', 'work_link', 'work_primary', 'work_round_1', 'work_round_2'])
  assert.equal(commanderSessionIds(undefined).size, 0)
})

test('selectForeignSessions keeps running / completionUnread non-commander sessions only', () => {
  const rows = [
    row('s_run', { title: '运行中对话', running: true, updatedAt: 500 }),
    row('s_unread', { title: '未读对话', updatedAt: 400 }),
    row('s_both', { title: '进行中且未读', running: true, updatedAt: 300 }),
    row('s_idle', { title: '空闲', updatedAt: 900 }),
    row('s_commander', { running: true, updatedAt: 950 }),
    row('s_sub', { running: true, origin: 'subagent', updatedAt: 950 }),
    row('s_side', { running: true, origin: 'side', updatedAt: 950 }),
    row('s_blank', { running: true, blank: true, updatedAt: 950 }),
    row('s_archived', { running: true, updatedAt: 950 }),
  ]
  const statuses = new Map([
    ['s_run', status({ running: true })],
    ['s_unread', status({ completionUnread: true, completionFailed: true })],
    ['s_both', status({ running: true, completionUnread: true })],
    ['s_idle', status()],
    ['s_commander', status({ running: true })],
    ['s_sub', status({ running: true })],
    ['s_side', status({ running: true })],
    ['s_blank', status({ running: true })],
    ['s_archived', status({ running: true })],
  ])
  const cards = selectForeignSessions({
    list: list(rows),
    statuses,
    archivedIds: ['s_archived'],
    commanderIds: new Set(['s_commander']),
    dismissed: new Map(),
    owner: true,
  })
  assert.deepEqual(cards.map(card => card.sessionId), ['s_run', 's_both', 's_unread'])
  assert.deepEqual(cards.map(card => [card.running, card.unread, card.failed]), [
    [true, false, false],
    [true, true, false],
    [false, true, true],
  ])
  assert.equal(cards[2]?.title, '未读对话')
})

test('selectForeignSessions hides non-owner peers and tolerates missing statuses', () => {
  const rows = [row('s_run', { running: true }), row('s_unread')]
  const base = {
    list: list(rows),
    statuses: new Map([['s_unread', status({ completionUnread: true })]]),
    archivedIds: [],
    commanderIds: new Set<string>(),
    dismissed: new Map<string, number>(),
  }
  assert.deepEqual(selectForeignSessions({ ...base, owner: false }), [])
  const withoutStatuses = selectForeignSessions({ ...base, statuses: undefined, owner: true })
  assert.deepEqual(withoutStatuses.map(card => card.sessionId), ['s_run'])
  assert.equal(withoutStatuses[0]?.unread, false)
  // 列表里 ids 指向的 byId 行缺失时跳过（不崩溃）。
  const partial: ForeignSessionListState = { ids: ['missing', 's_run'], byId: { s_run: row('s_run', { running: true }) } }
  assert.deepEqual(selectForeignSessions({ ...base, list: partial, owner: true }).map(card => card.sessionId), ['s_run'])
})

test('dismissed hides only the running version it was recorded for; new activity or unread shows again', () => {
  const base = {
    list: list([
      row('s_run', { running: true, updatedAt: 100 }),
      row('s_unread', { updatedAt: 100 }),
    ]),
    statuses: new Map([
      ['s_run', status({ running: true })],
      ['s_unread', status({ completionUnread: true })],
    ]),
    archivedIds: [],
    commanderIds: new Set<string>(),
    owner: true,
  }
  assert.deepEqual(selectForeignSessions({ ...base, dismissed: new Map([['s_run', 100]]) }).map(card => card.sessionId), ['s_unread'])
  // updatedAt 前进（新用户提示词 / 新活动）→ 再出现。
  const advanced = {
    ...base,
    list: list([row('s_run', { running: true, updatedAt: 101 })]),
    statuses: new Map([['s_run', status({ running: true })]]),
  }
  assert.deepEqual(selectForeignSessions({ ...advanced, dismissed: new Map([['s_run', 100]]) }).map(card => card.sessionId), ['s_run'])
  // 新未读覆盖 dismissed（即使 updatedAt 未变）。
  const unreadNow = {
    ...base,
    statuses: new Map([
      ['s_run', status({ running: true, completionUnread: true })],
      ['s_unread', status({ completionUnread: true })],
    ]),
  }
  assert.deepEqual(selectForeignSessions({ ...unreadNow, dismissed: new Map([['s_run', 100]]) }).map(card => card.sessionId), ['s_run', 's_unread'])
})

test('filterForeignSessionCards: default off, task-dimension filters hide, keyword/workspace/time work', () => {
  const now = Date.now()
  const cards = selectForeignSessions({
    list: list([
      row('s_a', { title: '修复 登录 Bug', cwd: '/tmp/proj/sub', running: true, updatedAt: now - 10 * 86_400_000 }),
      row('s_b', { title: '文档整理', cwd: '/tmp/other', updatedAt: now - 3_600_000 }),
    ]),
    statuses: new Map([
      ['s_a', status({ running: true })],
      ['s_b', status({ completionUnread: true })],
    ]),
    archivedIds: [],
    commanderIds: new Set<string>(),
    dismissed: new Map(),
    owner: true,
  })
  const workspaces = [{ id: 'ws_proj', path: '/tmp/proj' }, { id: 'ws_other', path: '/tmp/other/' }]
  assert.equal(filterForeignSessionCards(cards, { filter: filter({ showAllSessions: false }), workspaces }).length, 0)
  assert.equal(filterForeignSessionCards(cards, { filter: filter({ priority: 'high' }), workspaces }).length, 0)
  assert.equal(filterForeignSessionCards(cards, { filter: filter({ sessionId: 'x' }), workspaces }).length, 0)
  assert.equal(filterForeignSessionCards(cards, { filter: filter({ requirement: 'r' }), workspaces }).length, 0)
  assert.deepEqual(filterForeignSessionCards(cards, { filter: filter({ keyword: '登录' }), workspaces }).map(card => card.sessionId), ['s_a'])
  assert.deepEqual(filterForeignSessionCards(cards, { filter: filter({ keyword: 'OTHER' }), workspaces }).map(card => card.sessionId), ['s_b'])
  // 子目录 cwd 命中父工作区；未匹配的会话在工作区筛选下隐藏。
  assert.deepEqual(filterForeignSessionCards(cards, { filter: filter({ workspaceIds: ['ws_proj'] }), workspaces }).map(card => card.sessionId), ['s_a'])
  // 时间按 updatedAt 判定；created 字段无数据 → 隐藏。
  assert.deepEqual(filterForeignSessionCards(cards, { filter: filter({ timeField: 'updated', timeRange: '7d' }), workspaces, now }).map(card => card.sessionId), ['s_b'])
  assert.equal(filterForeignSessionCards(cards, { filter: filter({ timeField: 'created', timeRange: '7d' }), workspaces, now }).length, 0)
  assert.equal(filterForeignSessionCards(cards, { filter: filter({ timeField: 'created', timeRange: 'all' }), workspaces, now }).length, 2)
})

test('workspaceIdForCwd matches exact, subdirectory and longest prefix', () => {
  const workspaces = [{ id: 'ws_root', path: '/tmp/proj' }, { id: 'ws_sub', path: '/tmp/proj/sub' }]
  assert.equal(workspaceIdForCwd('/tmp/proj', workspaces), 'ws_root')
  assert.equal(workspaceIdForCwd('/tmp/proj/sub/', workspaces), 'ws_sub')
  assert.equal(workspaceIdForCwd('/tmp/proj/sub/deep', workspaces), 'ws_sub')
  assert.equal(workspaceIdForCwd('/tmp/proj-other', workspaces), undefined)
  assert.equal(workspaceIdForCwd(undefined, workspaces), undefined)
})

test('isOwnerPeer treats explicit non-owner baseline as non-owner, otherwise owner', () => {
  assert.equal(isOwnerPeer({ type: 'baseline', owner: true }), true)
  assert.equal(isOwnerPeer({ type: 'baseline', owner: false, grants: [] }), false)
  assert.equal(isOwnerPeer(undefined), true)
  assert.equal(isOwnerPeer('nonsense'), true)
})

test('createForeignSessionsSource: subscribes, publishes changes, dismisses, marks read and resolves late services', async () => {
  const rowA = row('s_run', { title: 'A', running: true, updatedAt: 100 })
  let listState: ForeignSessionListState = { ids: ['s_run'], byId: { s_run: rowA } }
  const listListeners = new Set<() => void>()
  const sessions: ForeignSessionListSource = {
    getSnapshot: () => listState,
    subscribe: (listener) => { listListeners.add(listener); return () => { listListeners.delete(listener) } },
  }
  let statuses = new Map([['s_run', status({ running: true })]])
  const statusListeners = new Set<() => void>()
  const marked: string[] = []
  const statusSource = {
    getSnapshot: () => statuses,
    subscribe: (listener: () => void) => { statusListeners.add(listener); return () => { statusListeners.delete(listener) } },
    mark: async (sessionId: string, unread: boolean) => { marked.push(`${sessionId}:${String(unread)}`) },
  }
  let commander = { tasks: [{ primarySessionId: 's_cmd' }], workSessions: [], formerCommanders: [], binding: null }
  const commanderListeners = new Set<() => void>()
  const commanderSource = {
    getSnapshot: () => commander,
    subscribe: (listener: () => void) => { commanderListeners.add(listener); return () => { commanderListeners.delete(listener) } },
  }
  let archived: string[] = []
  const workspaces: ForeignWorkspacesSource = {
    getSnapshot: () => ({ archivedSessionIds: archived }),
    subscribe: () => () => {},
  }
  let sessionsValue: unknown = sessions
  const source: ForeignSessionsSource = createForeignSessionsSource({
    getSessions: () => sessionsValue,
    getWorkspaces: () => workspaces,
    statusSource,
    commander: commanderSource,
    isOwner: () => true,
  })
  assert.equal(source.getSnapshot().available, true)
  assert.deepEqual(source.getSnapshot().cards.map(card => card.sessionId), ['s_run'])

  const updates: number[] = []
  const unsubscribe = source.subscribe(() => { updates.push(source.getSnapshot().cards.length) })
  // dismiss 当前版本 → 卡片隐藏并通知订阅者。
  source.dismiss('s_run', 100)
  assert.equal(source.getSnapshot().cards.length, 0)
  assert.ok(updates.length >= 1)
  // updatedAt 前进 → 重新出现。
  listState = { ids: ['s_run'], byId: { s_run: row('s_run', { title: 'A', running: true, updatedAt: 101 }) } }
  for (const listener of listListeners) listener()
  assert.deepEqual(source.getSnapshot().cards.map(card => card.sessionId), ['s_run'])
  // 状态变化（完成未读）也会重算。
  statuses = new Map([['s_run', status({ completionUnread: true })]])
  for (const listener of statusListeners) listener()
  assert.equal(source.getSnapshot().cards[0]?.unread, true)
  // markRead 透传到 sessionStatus.mark(id,false)。
  await source.markRead('s_run')
  assert.deepEqual(marked, ['s_run:false'])
  // 归档 → 消失；commander 归属变化 → 消失。
  archived = ['s_run']
  source.refresh()
  assert.equal(source.getSnapshot().cards.length, 0)
  archived = []
  commander = { tasks: [{ primarySessionId: 's_run' }], workSessions: [], formerCommanders: [], binding: null }
  for (const listener of commanderListeners) listener()
  assert.equal(source.getSnapshot().cards.length, 0)
  // 晚到服务：之前拿到的是形状不符的 sessions（只有 retain）→ 不可用。
  sessionsValue = { retain: () => ({}) }
  source.refresh()
  assert.equal(source.getSnapshot().available, false)
  sessionsValue = sessions
  source.refresh()
  assert.equal(source.getSnapshot().available, true)
  unsubscribe()
  source.dispose()
  assert.equal(listListeners.size, 0)
  assert.equal(statusListeners.size, 0)
  assert.equal(commanderListeners.size, 0)
})

test('asForeignSessionListSource rejects a sessions service without list shape', () => {
  assert.equal(asForeignSessionListSource({ retain: () => ({}) }), undefined)
  assert.equal(asForeignSessionListSource(undefined), undefined)
  assert.equal(asForeignSessionListSource({ getSnapshot: () => ({ ids: [], byId: {} }), subscribe: () => () => {} }) !== undefined, true)
})

test('asForeignSessionListSource accepts the real DSH 0.3.x ClientSessions shape (.list, no top-level getSnapshot)', () => {
  // ClientSessions: 有 retain()/list，但**没有**顶层 getSnapshot/subscribe。
  const sessionsService = {
    retain: () => ({ sessionId: 's', binding: {}, release() {} }),
    list: { getSnapshot: () => ({ ids: ['s1'], byId: { s1: row('s1') } }), subscribe: () => () => {} },
  }
  assert.equal('getSnapshot' in sessionsService, false)
  const source = asForeignSessionListSource(sessionsService)
  assert.notEqual(source, undefined)
  assert.equal(source?.getSnapshot().ids[0], 's1')
})

test('asForeignWorkspacesSource accepts the real DSH 0.3.x WorkspaceController shape (.list, no top-level getSnapshot)', () => {
  // WorkspaceController: 有 create()/archiveSession()/list，但**没有**顶层 getSnapshot/subscribe。
  const workspacesService = {
    archiveSession: async () => {},
    list: { getSnapshot: () => ({ archivedSessionIds: ['s_archived'] }), subscribe: () => () => {} },
  }
  assert.equal('getSnapshot' in workspacesService, false)
  const source = asForeignWorkspacesSource(workspacesService)
  assert.notEqual(source, undefined)
  assert.deepEqual(source?.getSnapshot().archivedSessionIds, ['s_archived'])
})

test('createForeignSessionsSource works when given real-shaped services (service.list), not a bare observable', () => {
  const rows = [row('s_run', { running: true, updatedAt: 100 }), row('s_unread', { updatedAt: 100 })]
  const listState: ForeignSessionListState = list(rows)
  let statuses = new Map([['s_run', status({ running: true })], ['s_unread', status({ completionUnread: true })]])
  const sessionsService = {
    retain: () => ({ sessionId: 'x', binding: {}, release() {} }),
    list: { getSnapshot: () => listState, subscribe: () => () => {} },
  }
  const workspacesService = {
    archiveSession: async () => {},
    list: { getSnapshot: () => ({ archivedSessionIds: [] as string[] }), subscribe: () => () => {} },
  }
  const source: ForeignSessionsSource = createForeignSessionsSource({
    getSessions: () => sessionsService,
    getWorkspaces: () => workspacesService,
    statusSource: {
      getSnapshot: () => statuses,
      subscribe: () => () => {},
    },
    commander: { getSnapshot: () => ({ tasks: [] }), subscribe: () => () => {} },
    isOwner: () => true,
  })
  assert.equal(source.getSnapshot().available, true, 'real service shape must yield available:true (v0.5.13 regression)')
  assert.deepEqual(source.getSnapshot().cards.map(card => card.sessionId).sort(), ['s_run', 's_unread'])
})
