// 主会话协作成员计数（sessionMembers）：subagentCatalog 子树 → subagents；Team 开启时的
// continuable 后代 → teammates。含 live/冷缓存读取、事件驱动刷新与缺失降级。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createSessionMembersTracker,
  membersFromDescendantRows,
  parseDescendantRows,
  teamEnabledFromProjectionRead,
} from '../../src/host/query/session-members.ts'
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
