#!/usr/bin/env node
// 隔离基准：显式 attach 的候选标题 + topN 内容读取路径（P0-1 / P0-2）。
// 用真实代码路径（collectDispatchContext → listSessions/readTitleSnapshots/readSession/persistence handle）
// 配一个按每会话读延迟建模的假 DSH 服务；不读 live 数据、不写 ~/.dsh、不启动 DSH。
//
// 口径：耗时 = 本进程墙钟实测，IO 延迟是假服务的 sleep（title-ms / list-ms / read-ms）模拟，
// 不是 live 日志实测；调用次数（冷标题 id 数、readSession 次数、直读 open 次数）是确定的实测计数。
// 用法：
//   node tools/dev/bench-attach-read.mjs [--sessions 603] [--top 40] [--title-ms 3] [--list-ms 2] [--read-ms 2] [--runs 3]
import { createFakeCtx, createFakeStorageDomain, createFakeWorkspaceRegistry } from '../../packages/dsh-commander/tests/fakes/fakes.ts'
import { createStores } from '../../packages/dsh-commander/src/host/store/index.ts'
import { commanderDomainSpec } from '../../packages/dsh-commander/src/host/domain.ts'
import { defaultWorkspaceRecord } from '../../packages/dsh-commander/src/host/schema.ts'
import { collectDispatchContext } from '../../packages/dsh-commander/src/host/dispatch/candidates.ts'
import { resetSessionContentMetrics } from '../../packages/dsh-commander/src/host/session/session-content.ts'

const args = process.argv.slice(2)
const argOf = (name, fallback) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 && args[index + 1] !== undefined ? Number(args[index + 1]) : fallback
}
const sessionCount = Math.max(1, argOf('sessions', 603))
const topN = Math.max(1, argOf('top', 40))
const titleMs = Math.max(0, argOf('title-ms', 3))
const listMs = Math.max(0, argOf('list-ms', 2))
const readMs = Math.max(0, argOf('read-ms', 2))
const runs = Math.max(1, argOf('runs', 3))
const workspaceCount = 20
const sleep = (ms) => (ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve())

const targetCount = Math.min(topN, sessionCount)
const otherCount = sessionCount - targetCount
const targetIds = Array.from({ length: targetCount }, (_, index) => `s-${String(index).padStart(4, '0')}`)
const otherIds = Array.from({ length: otherCount }, (_, index) => `s-${String(targetCount + index).padStart(4, '0')}`)
const allIds = [...targetIds, ...otherIds]
const records = allIds.map((id, index) => ({
  header: {
    id,
    cwd: '/tmp/ws-0',
    createdAt: 10_000_000 - index * 10,
  },
  live: false,
  persisted: true,
}))
// 模拟 live 覆盖：603/603 有 sessionListMetadata，594/603 有非空 title（9 个空标题走回退）。
const cacheEntries = new Map()
for (const [index, id] of allIds.entries()) {
  const entry = { lastPromptAt: 20_000_000 - index * 1000 }
  if (index >= sessionCount - 9) entry.title = undefined
  else entry.title = `缓存标题 ${id}`
  cacheEntries.set(id, entry)
}

const counts = { listSessions: 0, projectionCacheCalls: 0, titleIds: 0, titleCalls: 0, readSession: 0, persistenceOpen: 0, persistenceRead: 0 }
const recordsById = new Map(records.map((record) => [record.header.id, record]))

const query = {
  async listSessions() {
    counts.listSessions += 1
    return records.map((record) => ({ ...record }))
  },
  async readTitleSnapshots(ids) {
    counts.titleCalls += 1
    counts.titleIds += ids.length
    // 每个 id 是一次冷日志整包读；同 chunk 内串行累加。
    await sleep(titleMs * ids.length)
    return ids.map((id) => ({
      sessionId: id,
      status: 'fulfilled',
      value: {
        session: recordsById.get(id)?.header ?? { id },
        title: { title: `冷读标题 ${id}`, source: 'user', eventSeq: 1, updatedAt: 500 },
      },
    }))
  },
  async readSession(id) {
    counts.readSession += 1
    // 旧路径：readSession 内部先 persistence.list() 全库，再读取目标日志。
    await sleep(listMs + readMs)
    return { session: { id, createdAt: 1 }, events: eventsOf(id) }
  },
}

const eventsOf = (id) => [
  { type: 'session/title', time: 9, data: { title: `直读标题 ${id}` } },
  { type: 'user/message', time: 10, data: { source: { kind: 'user' }, content: [{ type: 'text', text: `提问 ${id}` }] } },
]

const persistence = {
  async stat(id) {
    return { revision: `rev-${id}`, sizeBytes: 100 }
  },
  async open(id) {
    counts.persistenceOpen += 1
    await sleep(readMs)
    return {
      header: { createdAt: 7 },
      async read() {
        counts.persistenceRead += 1
        return { events: eventsOf(id) }
      },
      async close() {},
    }
  },
}

const projections = {
  getProjectionsFromCache(header, keys) {
    counts.projectionCacheCalls += 1
    const entry = cacheEntries.get(header.id)
    if (entry === undefined) return undefined
    const values = {}
    if (entry.title !== undefined) values.title = entry.title
    if (entry.lastPromptAt !== undefined) values.sessionListMetadata = { blank: false, lastPromptAt: entry.lastPromptAt }
    return { asOfSeq: 1, values, meta: {} }
  },
}

const workspaceInputs = [
  { id: 'ws-0', name: 'Target', path: '/tmp/ws-0', sessionIds: targetIds },
  ...Array.from({ length: workspaceCount - 1 }, (_, index) => ({
    id: `ws-${index + 1}`,
    name: `Other ${index + 1}`,
    path: `/tmp/ws-${index + 1}`,
    sessionIds: otherIds.slice(index * Math.ceil(otherCount / (workspaceCount - 1)), (index + 1) * Math.ceil(otherCount / (workspaceCount - 1))),
  })),
]
const workspaceRegistry = createFakeWorkspaceRegistry(workspaceInputs)

const storage = createFakeStorageDomain()
const domain = await storage.open(commanderDomainSpec)
const stores = createStores(domain)
await stores.workspaces.replaceAll([
  ...workspaceInputs.map((workspace) => ({
    ...defaultWorkspaceRecord({ id: workspace.id, name: workspace.name, path: workspace.path }),
    allowed: true,
  })),
])
const ctx = createFakeCtx({
  services: {
    workspaceRegistry,
    sessionQuery: query,
    sessionProjections: projections,
    sessionPersistence: persistence,
  },
})

const runsMs = []
let sessionTotal = 0
let questionsTotal = 0
for (let run = 0; run < runs; run += 1) {
  // 每次都是冷内容缓存（新进程等价）。
  resetSessionContentMetrics()
  for (const key of Object.keys(counts)) counts[key] = 0
  const started = performance.now()
  const context = await collectDispatchContext({
    ctx,
    stores,
    commanderSessionId: '',
    content: { workspaceId: 'ws-0', topN },
  })
  const ms = performance.now() - started
  runsMs.push(ms)
  sessionTotal = context.sessions.length
  questionsTotal = context.sessions.filter((session) => (session.userQuestions?.length ?? 0) > 0).length
}

const sorted = [...runsMs].sort((a, b) => a - b)
const median = sorted[Math.floor(sorted.length / 2)]
console.log(JSON.stringify({
  mode: 'synthetic-isolated-bench',
  params: { sessions: sessionCount, workspaces: workspaceCount, topN, titleMs, listMs, readMs, runs },
  result: {
    sessions: sessionTotal,
    sessionsWithQuestions: questionsTotal,
    ms: { runs: runsMs.map((value) => Math.round(value * 10) / 10), median: Math.round(median * 10) / 10 },
    deterministicCallCounts: { ...counts },
  },
}, null, 2))
