// 主会话协作成员计数（sessionMembers）：subagentCatalog 子树 → subagents；Team 开启时的
// continuable 后代 → teammates。含 live/冷缓存读取、事件驱动刷新与缺失降级。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  agentsFromDescendantRows,
  createSessionMembersTracker,
  membersFromDescendantRows,
  parseDescendantRows,
  teamEnabledFromProjectionRead,
  teamTasksFromProjectionRead,
} from '../../src/host/query/session-members.ts'
import { buildTaskView } from '../../src/host/api/state.ts'
import type { TaskRecord } from '../../src/host/schema.ts'
import { createFakeCtx } from '../fakes/fakes.ts'

const child = (id: string, mode: string, extra: Record<string, unknown> = {}) => ({
  kind: 'child', id, mode, activity: 'inactive', hasChildren: false, parentId: 's-root', depth: 1, ...extra,
})

test('membersFromDescendantRows: none / subagent only / both; 0 默认由 Client 隐藏', () => {
  assert.deepEqual(membersFromDescendantRows([], false), { subagents: 0, teammates: 0 })
  assert.deepEqual(membersFromDescendantRows([], true), { subagents: 0, teammates: 0 })

  // subagent only：非 Team 会话里有一次性 / 外部子 agent；Team 未开启 → teammate 0。
  const subagentOnly = [child('c1', 'one-shot'), child('c2', 'external')]
  assert.deepEqual(membersFromDescendantRows(subagentOnly, false), { subagents: 2, teammates: 0 })
  // 同一批行在 Team 开启时仍没有 continuable → teammate 0。
  assert.deepEqual(membersFromDescendantRows(subagentOnly, true), { subagents: 2, teammates: 0 })

  // both：Team 开启，continuable 后代算 teammate；one-shot 只算子 agent。
  const both = [child('c1', 'continuable'), child('c2', 'one-shot'), child('c3', 'continuable')]
  assert.deepEqual(membersFromDescendantRows(both, true), { subagents: 3, teammates: 2 })
  // Team 未开启时，continuable 也只是 subagent。
  assert.deepEqual(membersFromDescendantRows(both, false), { subagents: 3, teammates: 0 })
})

test('membersFromDescendantRows: 含孙级、按 Session id 去重、diagnostic 计入 subagent 不计 teammate', () => {
  const rows = [
    child('c1', 'continuable', { depth: 1, hasChildren: true }),
    child('c1', 'continuable', { depth: 1 }), // 重复 id 只算一次
    child('c1', 'continuable', { depth: 2 }), // 同 id 不同 depth 也去重
    child('c2', 'continuable', { depth: 2 }), // 孙级
    { kind: 'diagnostic', id: 'c3', reason: 'unsupported', parentId: 'c1', depth: 2 },
  ]
  assert.deepEqual(membersFromDescendantRows(rows, true), { subagents: 3, teammates: 2 })
  assert.deepEqual(membersFromDescendantRows(rows, false), { subagents: 3, teammates: 0 })
})

test('membersFromDescendantRows: 非法输入 → undefined；非法行跳过', () => {
  assert.equal(membersFromDescendantRows(undefined, true), undefined)
  assert.equal(membersFromDescendantRows({ rows: [] }, true), undefined)
  assert.equal(membersFromDescendantRows('x', false), undefined)
  assert.deepEqual(membersFromDescendantRows([null, 3, 'x', { id: '' }, { id: 5 }, child('ok', 'continuable')], true), { subagents: 1, teammates: 1 })
  assert.deepEqual(parseDescendantRows([{ id: 'a' }, { id: 'b', kind: 'child', mode: 'continuable' }]), [
    { id: 'a' },
    { id: 'b', kind: 'child', mode: 'continuable' },
  ])
})

test('teamEnabledFromProjectionRead: 只认 values.agentTeam.enabled === true', () => {
  assert.equal(teamEnabledFromProjectionRead({ values: { agentTeam: { enabled: true, tasks: [] } } }), true)
  assert.equal(teamEnabledFromProjectionRead({ values: { agentTeam: { enabled: false, tasks: [] } } }), false)
  assert.equal(teamEnabledFromProjectionRead({ values: { agentTeam: { tasks: [] } } }), false)
  assert.equal(teamEnabledFromProjectionRead({ values: {} }), false)
  assert.equal(teamEnabledFromProjectionRead(undefined), false)
  assert.equal(teamEnabledFromProjectionRead({ values: { agentTeam: 'yes' } }), false)
})

test('tracker: live 根走 getProjections(agentTeam)；冷根走 listSessions header + projection cache', async () => {
  const liveSession = { id: 's-live' }
  const coldHeader = { id: 's-cold' }
  const rowsByRoot: Record<string, unknown[]> = {
    's-live': [child('s-live-a', 'continuable'), child('s-live-b', 'one-shot')],
    's-cold': [child('s-cold-a', 'continuable'), child('s-cold-b', 'continuable')],
  }
  let listCalls = 0
  const ctx = createFakeCtx({
    services: {
      sessions: { get: (id: string) => (id === 's-live' ? liveSession : undefined) },
      sessionQuery: { listSessions: async () => { listCalls += 1; return [{ header: coldHeader }] } },
      subagents: { listDescendants: async (root: string) => rowsByRoot[root] },
      sessionProjections: {
        getProjections: (subject: unknown, keys?: readonly string[]) => {
          assert.equal(subject, liveSession)
          assert.deepEqual(keys, ['agentTeam'])
          return { values: { agentTeam: { enabled: true, tasks: [] } } }
        },
        getProjectionsFromCache: (header: unknown, keys?: readonly string[]) => {
          assert.equal(header, coldHeader)
          assert.deepEqual(keys, ['agentTeam'])
          return { values: { agentTeam: { enabled: true, tasks: [] } } }
        },
      },
    },
  })
  const tracker = createSessionMembersTracker({ ctx })
  const result = await tracker.refresh(['s-live', 's-cold', 's-live', ''])
  assert.equal(listCalls, 1, 'cold header 每批只 list 一次')
  assert.deepEqual(result.get('s-live'), { subagents: 2, teammates: 1 })
  assert.deepEqual(result.get('s-cold'), { subagents: 2, teammates: 2 })
  assert.deepEqual(tracker.get('s-live'), { subagents: 2, teammates: 1 })
  tracker.dispose()
})

test('tracker: Team 关闭 → teammates=0；缺失 subagents 服务 / listDescendants 抛错 → 不输出', async () => {
  const enabled = { value: false }
  const ctx = createFakeCtx({
    services: {
      sessions: { get: () => ({ id: 's-1' }) },
      subagents: { listDescendants: async () => [child('a', 'continuable')] },
      sessionProjections: { getProjections: () => ({ values: { agentTeam: { enabled: enabled.value } } }) },
    },
  })
  const tracker = createSessionMembersTracker({ ctx })
  assert.deepEqual((await tracker.refresh(['s-1'])).get('s-1'), { subagents: 1, teammates: 0 })
  enabled.value = true
  assert.deepEqual((await tracker.refresh(['s-1'])).get('s-1'), { subagents: 1, teammates: 1 })

  const bare = createSessionMembersTracker({ ctx: createFakeCtx({ services: {} }) })
  assert.equal((await bare.refresh(['s-1'])).size, 0)
  assert.equal(bare.get('s-1'), undefined)

  // listDescendants 抛错 → 之前缓存的值被清掉（不展示陈旧计数）。
  let fail = false
  const flaky = createSessionMembersTracker({
    ctx: createFakeCtx({
      services: {
        sessions: { get: () => ({ id: 's-1' }) },
        subagents: { listDescendants: async () => { if (fail) throw new Error('boom'); return [child('a', 'continuable')] } },
        sessionProjections: { getProjections: () => ({ values: { agentTeam: { enabled: true } } }) },
      },
    }),
  })
  assert.deepEqual((await flaky.refresh(['s-1'])).get('s-1'), { subagents: 1, teammates: 1 })
  fail = true
  assert.equal((await flaky.refresh(['s-1'])).size, 0)
  assert.equal(flaky.get('s-1'), undefined)
})

test('tracker.subscribe: subagent/catalog 事件（含后代会话）→ 刷新根并只对变化回调', async () => {
  let rows = [child('s-a', 'continuable')]
  let enabled = true
  let listCalls = 0
  const ctx = createFakeCtx({
    services: {
      sessions: { get: () => ({ id: 's-root' }) },
      subagents: { listDescendants: async () => { listCalls += 1; return rows } },
      sessionProjections: { getProjections: () => ({ values: { agentTeam: { enabled } } }) },
    },
  })
  const changes: string[] = []
  const tracker = createSessionMembersTracker({ ctx, onMembersChange: (id) => { changes.push(id) } })
  tracker.subscribe()
  await tracker.refresh(['s-root'])
  assert.deepEqual(tracker.get('s-root'), { subagents: 1, teammates: 1 })
  assert.equal(changes.length, 0, 'refresh 本身不触发 onChange')

  // 后代 s-a 的 catalog 增员 → 归因到根 s-root。
  rows = [child('s-a', 'continuable'), child('s-b', 'continuable')]
  ctx.emit('session/event', { id: 's-a' }, { seq: 5, type: 'subagent/catalog', data: {} })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.deepEqual(changes, ['s-root'])
  assert.deepEqual(tracker.get('s-root'), { subagents: 2, teammates: 2 })

  // team/mode 关闭 → teammates 消失（subagents 不变）。
  enabled = false
  ctx.emit('session/event', { id: 's-root' }, { seq: 6, type: 'team/mode', data: { enabled: false } })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.deepEqual(changes, ['s-root', 's-root'])
  assert.deepEqual(tracker.get('s-root'), { subagents: 2, teammates: 0 })

  // 无关事件 / 无关会话不触发刷新。
  const callsBefore = listCalls
  ctx.emit('session/event', { id: 's-root' }, { seq: 7, type: 'assistant/message', data: {} })
  ctx.emit('session/event', { id: 's-foreign' }, { seq: 8, type: 'subagent/catalog', data: {} })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(listCalls, callsBefore)
  assert.equal(changes.length, 2)
  tracker.dispose()
})

test('parseDescendantRows keeps name/label/path/mode/kind/parentId/depth/reason; invalid rows skipped', () => {
  const rows = parseDescendantRows([
    { id: 'c1', kind: 'child', mode: 'continuable', name: 'alpha', label: '调研 A', path: 'alpha', parentId: 's-root', depth: 1, activity: 'inactive' },
    { id: 'c2', kind: 'diagnostic', reason: 'corrupt', parentId: 'c1', depth: 2 },
    { id: '' }, { id: 5 }, null,
    { id: 'c3', name: '', label: 7, path: null, depth: '1' },
  ])
  assert.deepEqual(rows, [
    { id: 'c1', kind: 'child', mode: 'continuable', name: 'alpha', label: '调研 A', path: 'alpha', parentId: 's-root', depth: 1 },
    { id: 'c2', kind: 'diagnostic', reason: 'corrupt', parentId: 'c1', depth: 2 },
    { id: 'c3' },
  ])
})

test('agentsFromDescendantRows: deterministic name (path ?? name ?? label ?? short id), teammate flag, diagnostic row', () => {
  const rows = parseDescendantRows([
    { kind: 'child', id: 's-alpha', mode: 'continuable', name: 'alpha', label: '调研 A', path: 'alpha', parentId: 's-root', depth: 1 },
    { kind: 'child', id: 's-beta', mode: 'one-shot', name: 'beta', label: 'B', parentId: 's-root', depth: 1 },
    { kind: 'child', id: 's-gamma', mode: 'continuable', label: 'only label' },
    { kind: 'child', id: 's-delta', mode: 'external', name: 'delta' },
    { kind: 'child', id: 'abcdefghijklmnop', mode: 'continuable' },
    { kind: 'diagnostic', id: 'diag-1234567890', reason: 'unavailable', parentId: 's-alpha', depth: 2 },
  ])!
  const enabled = agentsFromDescendantRows(rows, { teamEnabled: true })
  assert.deepEqual(enabled.map((agent) => agent.name), ['alpha', 'beta', 'only label', 'delta', 'abcdefgh', 'diag-123'])
  assert.deepEqual(enabled.map((agent) => agent.teammate), [true, false, true, false, true, false])
  assert.deepEqual(enabled[0], {
    id: 's-alpha', name: 'alpha', teammate: true, rawName: 'alpha', label: '调研 A', path: 'alpha',
    mode: 'continuable', kind: 'child',
  })
  // 无 path 时 rawName 仍是 catalog name；只有 label 时 name 用 label 但 rawName 不伪造。
  assert.equal(enabled[1].rawName, 'beta')
  assert.equal(enabled[2].rawName, undefined)
  assert.equal(enabled[2].label, 'only label')
  // diagnostic 行：短 id、diagnostic/reason、不伪造 label/path/rawName。
  assert.deepEqual(enabled[5], {
    id: 'diag-1234567890', name: 'diag-123', teammate: false, kind: 'diagnostic', diagnostic: true, reason: 'unavailable',
  })
  // Team 关闭 → 所有 teammate=false（与计数同口径）。
  assert.equal(agentsFromDescendantRows(rows, { teamEnabled: false }).every((agent) => !agent.teammate), true)
})

test('agentsFromDescendantRows: ownerName fallback only matches rawName/path uniquely; ambiguity not assigned', () => {
  const rows = parseDescendantRows([
    { kind: 'child', id: 's-1', mode: 'continuable', name: 'leaf', path: 'lead/leaf' },
    { kind: 'child', id: 's-2', mode: 'continuable', name: 'other', path: 'lead/other' },
    { kind: 'child', id: 's-dup1', mode: 'continuable', name: 'dup' },
    { kind: 'child', id: 's-dup2', mode: 'continuable', name: 'dup' },
  ])!
  const tasks = [
    { id: 't1', subject: 'by path', status: 'pending' as const, ownerName: 'lead/leaf' },
    { id: 't2', subject: 'by name', status: 'pending' as const, ownerName: 'other' },
    { id: 't3', subject: 'by rawName', status: 'pending' as const, ownerName: 'leaf' },
    { id: 't4', subject: 'ambiguous', status: 'pending' as const, ownerName: 'dup' },
    { id: 't5', subject: 'no match', status: 'pending' as const, ownerName: 'nobody' },
    { id: 't6', subject: 'ownerId wins', status: 'pending' as const, ownerId: 's-2', ownerName: 'leaf' },
  ]
  const views = agentsFromDescendantRows(rows, { teamEnabled: true, tasks })
  assert.deepEqual(views[0].tasks?.map((task) => task.id), ['t1', 't3'])
  assert.deepEqual(views[1].tasks?.map((task) => task.id), ['t2', 't6'])
  assert.deepEqual(views[2].tasks, [])
  assert.deepEqual(views[3].tasks, [])
})

test('teamTasksFromProjectionRead filters deleted/invalid tasks and keeps projection order', () => {
  const tasks = teamTasksFromProjectionRead({
    values: {
      agentTeam: {
        enabled: true,
        tasks: [
          { id: 't1', subject: 'a', status: 'pending', ownerId: 's-a', ownerName: 'alpha', ready: true },
          { id: 't2', subject: 'b', status: 'deleted', ownerId: 's-a' },
          { id: 't3', subject: 'c', status: 'in_progress', ownerId: '', ownerName: '' },
          { id: '', subject: 'd', status: 'pending' },
          { id: 't4', subject: 5, status: 'pending' },
          { id: 't5', subject: 'e', status: 'completed', ready: 'yes' },
          null,
        ],
      },
    },
  })
  assert.deepEqual(tasks, [
    { id: 't1', subject: 'a', status: 'pending', ownerId: 's-a', ownerName: 'alpha', ready: true },
    { id: 't3', subject: 'c', status: 'in_progress' },
    { id: 't5', subject: 'e', status: 'completed' },
  ])
  assert.equal(teamTasksFromProjectionRead({ values: {} }), undefined)
  assert.equal(teamTasksFromProjectionRead(undefined), undefined)
  assert.equal(teamTasksFromProjectionRead({ values: { agentTeam: { enabled: true } } }), undefined)
})

test('tracker.getAgents: names/labels/path, working true/false（含 agents.get 返回空 = 未加载） , tasks by ownerId and unique ownerName', async () => {
  const rows = [
    { kind: 'child', id: 's-a', mode: 'continuable', name: 'alpha', label: '调研 A', path: 'alpha', parentId: 's-root', depth: 1 },
    { kind: 'child', id: 's-b', mode: 'one-shot', name: 'beta', label: 'B', path: 'beta', parentId: 's-root', depth: 1 },
    { kind: 'child', id: 's-dup1', mode: 'continuable', name: 'dup', path: 'dup', parentId: 's-root', depth: 1 },
    { kind: 'child', id: 's-dup2', mode: 'continuable', name: 'dup', path: 'dup', parentId: 's-root', depth: 1 },
    { kind: 'diagnostic', id: 'diag-1234567890', reason: 'corrupt', parentId: 's-a', depth: 2 },
  ]
  const agents = new Map<string, { status?: 'idle' | 'running' }>([
    ['s-a', { status: 'running' }],
    ['s-b', { status: 'idle' }],
    ['s-dup1', { status: 'idle' }],
  ])
  const tasks = [
    { id: 't1', subject: '进行中任务', status: 'in_progress', ownerId: 's-a', ownerName: 'alpha', ready: false },
    { id: 't2', subject: '待处理任务', status: 'pending', ownerId: 's-a', ready: true },
    { id: 't3', subject: '已删除任务', status: 'deleted', ownerId: 's-a' },
    { id: 't4', subject: 'beta 的任务', status: 'completed', ownerId: 's-b' },
    { id: 't5', subject: 'ownerName 兜底', status: 'pending', ownerName: 'beta' },
    { id: 't6', subject: 'ownerName 歧义', status: 'pending', ownerName: 'dup' },
    { id: 't7', subject: 'ownerName 无匹配', status: 'pending', ownerName: 'nobody' },
    { id: 't8', subject: '非法状态', status: 'blocked', ownerId: 's-a' },
    { id: 't9', subject: 123, status: 'pending', ownerId: 's-a' },
  ]
  const ctx = createFakeCtx({
    services: {
      sessions: { get: () => ({ id: 's-root' }) },
      subagents: { listDescendants: async () => rows },
      sessionProjections: { getProjections: () => ({ values: { agentTeam: { enabled: true, tasks } } }) },
      agents: { get: (id: string) => agents.get(id) },
    },
  })
  const tracker = createSessionMembersTracker({ ctx })
  await tracker.refresh(['s-root'])
  assert.deepEqual(tracker.get('s-root'), { subagents: 5, teammates: 3 })
  const views = tracker.getAgents('s-root')
  assert.ok(views !== undefined)
  // 顺序保持 listDescendants 目录顺序。
  assert.deepEqual(views.map((view) => view.id), ['s-a', 's-b', 's-dup1', 's-dup2', 'diag-1234567890'])
  const byId = new Map(views.map((view) => [view.id, view]))
  assert.deepEqual(byId.get('s-a'), {
    id: 's-a', name: 'alpha', teammate: true, rawName: 'alpha', label: '调研 A', path: 'alpha',
    mode: 'continuable', kind: 'child', working: true,
    tasks: [
      { id: 't1', subject: '进行中任务', status: 'in_progress', ready: false },
      { id: 't2', subject: '待处理任务', status: 'pending', ready: true },
    ],
  })
  assert.deepEqual(byId.get('s-b'), {
    id: 's-b', name: 'beta', teammate: false, rawName: 'beta', label: 'B', path: 'beta',
    mode: 'one-shot', kind: 'child', working: false,
    tasks: [
      { id: 't4', subject: 'beta 的任务', status: 'completed' },
      { id: 't5', subject: 'ownerName 兜底', status: 'pending' },
    ],
  })
  assert.equal(byId.get('s-dup1')?.working, false)
  assert.equal(byId.get('s-dup1')?.teammate, true)
  assert.deepEqual(byId.get('s-dup1')?.tasks, [])
  // agents.get 返回 undefined（未加载/已释放）→ false（空闲），不是未知：
  // DSH 官方 list_agents 对同一事实报 inactive；活 Agent 注册表只存活 Agent，子 agent 结算即被 dispose。
  assert.equal(byId.get('s-dup2')?.working, false)
  assert.deepEqual(byId.get('s-dup2')?.tasks, [])
  assert.deepEqual(byId.get('diag-1234567890'), {
    id: 'diag-1234567890', name: 'diag-123', teammate: false, kind: 'diagnostic',
    tasks: [], diagnostic: true, reason: 'corrupt',
  })
  tracker.dispose()
})

test('tracker.getAgents: 只有无 agents 服务/读取异常/状态非法才是未知；agents.get 返回空归空闲', async () => {
  const rows = [
    child('s-gone', 'continuable', { name: 'gone' }),
    child('s-weird', 'continuable', { name: 'weird' }),
    child('s-boom', 'continuable', { name: 'boom' }),
    child('s-null', 'continuable', { name: 'null' }),
    child('s-str', 'continuable', { name: 'str' }),
  ]
  const ctx = createFakeCtx({
    services: {
      sessions: { get: () => ({ id: 's-root' }) },
      subagents: { listDescendants: async () => rows },
      sessionProjections: { getProjections: () => ({ values: { agentTeam: { enabled: false, tasks: [] } } }) },
      agents: {
        get: (id: string): unknown => {
          if (id === 's-gone') return undefined
          if (id === 's-null') return null
          if (id === 's-boom') throw new Error('read failed')
          if (id === 's-str') return 'not-an-agent'
          return { status: 'something-else' }
        },
      },
    },
  })
  const tracker = createSessionMembersTracker({ ctx })
  await tracker.refresh(['s-root'])
  const byId = new Map((tracker.getAgents('s-root') ?? []).map((view) => [view.id, view]))
  assert.equal(byId.get('s-gone')?.working, false, 'agents.get 返回 undefined = 已释放/未加载 → 空闲（DSH list_agents inactive）')
  assert.equal(byId.get('s-null')?.working, false)
  assert.equal(byId.get('s-weird')?.working, undefined)
  assert.equal('working' in (byId.get('s-weird') ?? {}), false)
  assert.equal(byId.get('s-boom')?.working, undefined, '读取抛错 → 未知，不伪装空闲')
  assert.equal('working' in (byId.get('s-boom') ?? {}), false)
  assert.equal(byId.get('s-str')?.working, undefined, '非对象返回值 → 未知')
  tracker.dispose()
})

test('tracker.getAgents degrades: no agents service → working undefined; projection without tasks → tasks omitted', async () => {
  const ctx = createFakeCtx({
    services: {
      sessions: { get: () => ({ id: 's-root' }) },
      subagents: { listDescendants: async () => [child('s-a', 'continuable', { name: 'alpha' })] },
      sessionProjections: { getProjections: () => ({ values: { agentTeam: { enabled: true } } }) },
    },
  })
  const tracker = createSessionMembersTracker({ ctx })
  await tracker.refresh(['s-root'])
  assert.deepEqual(tracker.getAgents('s-root'), [
    { id: 's-a', name: 'alpha', teammate: true, rawName: 'alpha', mode: 'continuable', kind: 'child' },
  ])
  assert.equal(tracker.getAgents('s-unknown'), undefined)

  // 旧 fake：无 sessionProjections 服务（team 关闭）→ teammate=false、无 tasks、不抛错。
  const bare = createSessionMembersTracker({
    ctx: createFakeCtx({ services: { subagents: { listDescendants: async () => [child('s-a', 'continuable')] } } }),
  })
  await bare.refresh(['s-root'])
  assert.deepEqual(bare.getAgents('s-root'), [
    { id: 's-a', name: 's-a', teammate: false, mode: 'continuable', kind: 'child' },
  ])

  // 无 subagents 服务 → 不输出缓存（降级不猜）。
  const none = createSessionMembersTracker({ ctx: createFakeCtx({ services: {} }) })
  await none.refresh(['s-root'])
  assert.equal(none.getAgents('s-root'), undefined)
})

test('tracker.subscribe: team/task and agent/status events refresh agents and notify only on change', async () => {
  let tasks: unknown[] = []
  let agentStatus: 'idle' | 'running' = 'idle'
  let listCalls = 0
  const ctx = createFakeCtx({
    services: {
      sessions: { get: () => ({ id: 's-root' }) },
      subagents: {
        listDescendants: async () => {
          listCalls += 1
          return [
            { kind: 'child', id: 's-a', mode: 'continuable', name: 'alpha', parentId: 's-root', depth: 1 },
            { kind: 'child', id: 's-b', mode: 'continuable', name: 'beta', parentId: 's-root', depth: 1 },
          ]
        },
      },
      sessionProjections: { getProjections: () => ({ values: { agentTeam: { enabled: true, tasks } } }) },
      agents: { get: (id: string) => (id === 's-a' ? { id, status: agentStatus } : undefined) },
    },
  })
  const changes: string[] = []
  const tracker = createSessionMembersTracker({ ctx, onMembersChange: (id) => { changes.push(id) } })
  tracker.subscribe()
  await tracker.refresh(['s-root'])
  assert.equal(tracker.getAgents('s-root')?.find((view) => view.id === 's-a')?.working, false)
  assert.equal(changes.length, 0, 'refresh 本身不触发 onChange')

  // team/task：任务归属变化（计数不变但 agents 变了）→ 刷新并广播。
  tasks = [{ id: 't1', subject: '任务一', status: 'in_progress', ownerId: 's-a', ready: false }]
  ctx.emit('session/event', { id: 's-root' }, { seq: 5, type: 'team/task', data: {} })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.deepEqual(changes, ['s-root'])
  assert.deepEqual(tracker.getAgents('s-root')?.find((view) => view.id === 's-a')?.tasks, [
    { id: 't1', subject: '任务一', status: 'in_progress', ready: false },
  ])

  // agent/status：s-a idle → running → working 翻转并广播（计数不变也必须广播）。
  agentStatus = 'running'
  ctx.emit('agent/status', { agent: { id: 's-a' }, status: 'running' })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.deepEqual(changes, ['s-root', 's-root'])
  assert.equal(tracker.getAgents('s-root')?.find((view) => view.id === 's-a')?.working, true)

  // 无关 agent 的 status 事件不刷新；同一状态重复事件不重复广播。
  const callsBefore = listCalls
  ctx.emit('agent/status', { agent: { id: 's-foreign' }, status: 'running' })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(listCalls, callsBefore)
  ctx.emit('agent/status', { agent: { id: 's-a' }, status: 'running' })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(changes.length, 2)

  // 兼容直接传 Agent 形状（args[0].id）。
  agentStatus = 'idle'
  ctx.emit('agent/status', { id: 's-a', status: 'idle' })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.deepEqual(changes, ['s-root', 's-root', 's-root'])
  assert.equal(tracker.getAgents('s-root')?.find((view) => view.id === 's-a')?.working, false)

  // 快照 refresh 每次重新读 agents.get 状态兜底（即使没有事件）：working 更新且不触发 onChange。
  agentStatus = 'running'
  await tracker.refresh(['s-root'])
  assert.equal(tracker.getAgents('s-root')?.find((view) => view.id === 's-a')?.working, true)
  assert.equal(changes.length, 3)
  tracker.dispose()
})

test('tracker.subscribe tolerates hosts without agent/status event; session events still refresh', async () => {
  let rows = [child('s-a', 'continuable')]
  const base = createFakeCtx({
    services: {
      sessions: { get: () => ({ id: 's-root' }) },
      subagents: { listDescendants: async () => rows },
      sessionProjections: { getProjections: () => ({ values: { agentTeam: { enabled: true, tasks: [] } } }) },
    },
  })
  const originalOn = base.on.bind(base)
  base.on = ((event: string, listener: (...args: unknown[]) => void) => {
    if (event === 'agent/status') throw new Error('unknown event')
    return originalOn(event, listener)
  }) as typeof base.on
  const changes: string[] = []
  const tracker = createSessionMembersTracker({ ctx: base, onMembersChange: (id) => { changes.push(id) } })
  assert.doesNotThrow(() => tracker.subscribe())
  await tracker.refresh(['s-root'])
  rows = [child('s-a', 'continuable'), child('s-b', 'continuable')]
  base.emit('session/event', { id: 's-root' }, { seq: 6, type: 'subagent/catalog', data: {} })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.deepEqual(changes, ['s-root'])
  assert.equal(tracker.getAgents('s-root')?.length, 2)
  tracker.dispose()
})

test('buildTaskView passes sessionAgents through (additive; omitted when absent)', () => {
  const task = {
    v: 1, id: 't1', title: 'T', goal: 'g', status: 'running', workspaceId: 'ws', priority: 'normal',
    commandId: '', assignments: [], acceptance: [], round: 1, timeline: [], version: 1,
    createdAt: 1, updatedAt: 1, lastActivityAt: 1,
  } as unknown as TaskRecord
  const agents = [{ id: 's-a', name: 'alpha', teammate: true }]
  assert.deepEqual(buildTaskView(task, { sessionAgents: agents }).sessionAgents, agents)
  assert.equal('sessionAgents' in buildTaskView(task), false)
})
