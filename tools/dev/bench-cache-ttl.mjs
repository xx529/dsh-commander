#!/usr/bin/env node
// 缓存 TTL / 预热覆盖 / 刷新让路 的真实数据基准（只读 ~/.dsh/sessions；不写 live、不改配置）。
//
// 口径与限制：
// - 数据：真实 ~/.dsh/sessions/*/session.v4.jsonl.zstd + 真实 commander 工作区白名单；sessionQuery.readSession
//   用 `zstd -dc` 解压后逐行 JSON.parse；stat 用真实文件派生 revision（等价宿主输入）。不读 live 进程内存。
// - 时间：缓存命中判定用 Date.now。为了不真等 10/20/30 分钟，脚本把 Date.now 临时偏移 +10/+20/+30 分钟，
//   等价于“静置 N 分钟后再 attach”；后台刷新/日志读取仍真实执行。
// - IO：会话读取与 stat 放进容量 4 的共享 limiter（模拟宿主 worker 并发），stat 可注入固定延迟；
//   `--stat-ms 6` 时刷新与 attach 会争同一条 IO 通道，便于观察让路效果。
// - 本轮验收不依赖 live 重启：新代码在真实磁盘数据上跑；live 进程仍是 0.2.17。
//
// 用法：
//   node tools/dev/bench-cache-ttl.mjs                 # 10/20/30min attach + old/new 对比
//   node tools/dev/bench-cache-ttl.mjs --coverage      # topN40/topN60/all 的 target vs candidates
//   node tools/dev/bench-cache-ttl.mjs --stat-ms 6 --io 4
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { createSessionPrewarm } from '../../packages/dsh-commander/src/host/session/prewarm.ts'
import {
  resetSessionContentMetrics,
  sessionContentMetrics,
} from '../../packages/dsh-commander/src/host/session/session-content.ts'
import { readSessionTitlesCached, readSessionContents } from '../../packages/dsh-commander/src/host/session/session-content.ts'
import { createStores } from '../../packages/dsh-commander/src/host/store/index.ts'
import { commanderDomainSpec } from '../../packages/dsh-commander/src/host/domain.ts'
import { defaultWorkspaceRecord } from '../../packages/dsh-commander/src/host/schema.ts'
import { collectDispatchContext } from '../../packages/dsh-commander/src/host/dispatch/candidates.ts'
import { readSessionHeaders } from '../../packages/dsh-commander/src/host/session/session-records.ts'
import { createFakeCtx, createFakeStorageDomain, createFakeWorkspaceRegistry } from '../../packages/dsh-commander/tests/fakes/fakes.ts'

const execFileAsync = promisify(execFile)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const HOME = process.env.HOME
const args = process.argv.slice(2)
const argOf = (name, fallback) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 && args[index + 1] !== undefined ? Number(args[index + 1]) : fallback
}
const statMs = argOf('stat-ms', 6)
const ioConcurrency = Math.max(1, argOf('io', 4))
const coverageOnly = args.includes('--coverage')
const commanderHome = path.join(HOME, '.dsh')
const configRecord = JSON.parse(fs.readFileSync(path.join(commanderHome, 'storages/commander/config/singleton.json'), 'utf8')).record
const allowedWorkspaces = []
for (const file of fs.readdirSync(path.join(commanderHome, 'storages/commander/workspaces'))) {
  if (!file.endsWith('.json')) continue
  const record = JSON.parse(fs.readFileSync(path.join(commanderHome, 'storages/commander/workspaces', file), 'utf8')).record
  if (record.allowed === true) allowedWorkspaces.push(record)
}

/** 真实会话目录 → header + 文件路径。只解压首帧拿 header，不读正文。 */
function scanSessions() {
  const root = path.join(commanderHome, 'sessions')
  const byId = new Map()
  for (const workspaceDir of fs.readdirSync(root)) {
    const dir = path.join(root, workspaceDir)
    if (!fs.statSync(dir).isDirectory()) continue
    for (const sessionDir of fs.readdirSync(dir)) {
      const file = path.join(dir, sessionDir, 'session.v4.jsonl.zstd')
      if (!fs.existsSync(file)) continue
      let header
      try {
        const first = zlib.zstdDecompressSync(fs.readFileSync(file)).toString('utf8')
        header = JSON.parse(first.split('\n')[0])
      } catch {
        continue
      }
      if (typeof header?.id !== 'string' || typeof header.cwd !== 'string') continue
      const workspace = allowedWorkspaces.find((item) => header.cwd === item.path || header.cwd.startsWith(`${item.path}/`))
      if (workspace === undefined) continue
      byId.set(header.id, {
        header: {
          id: header.id,
          cwd: header.cwd,
          createdAt: header.createdAt ?? 0,
          ...(typeof header.origin === 'string' ? { origin: header.origin } : {}),
          ...(typeof header.delegationDepth === 'number' ? { delegationDepth: header.delegationDepth } : {}),
          ...(typeof header.agentPreset === 'string' ? { agentPreset: header.agentPreset } : {}),
          ...(header.parentSession !== undefined ? { parentSession: header.parentSession } : {}),
        },
        workspaceId: workspace.id,
        file,
      })
    }
  }
  return byId
}

const sessions = scanSessions()
const allowedIds = new Set(allowedWorkspaces.map((item) => item.id))
const registry = []
for (const workspace of allowedWorkspaces) {
  // 与 collectDispatchContext 一致：只把根会话放进 registry（子 agent 会话不进 attach/预热候选）。
  const ids = [...sessions.values()]
    .filter((item) => item.workspaceId === workspace.id && item.header.parentSession === undefined)
    .map((item) => item.header.id)
  registry.push({ id: workspace.id, name: workspace.name, path: workspace.path, sessionIds: ids })
}

// ---------------------------------------------------------------- 共享 IO limiter（模拟宿主 worker 并发）
let ioActive = 0
const ioWaiters = []
const withIo = async (fn) => {
  if (ioActive >= ioConcurrency) await new Promise((resolve) => ioWaiters.push(resolve))
  ioActive += 1
  try {
    return await fn()
  } finally {
    ioActive -= 1
    const next = ioWaiters.shift()
    if (next !== undefined) next()
  }
}

const statOf = (sessionId) => {
  const item = sessions.get(sessionId)
  const stat = fs.statSync(item.file, { bigint: true })
  return {
    revision: `dev:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`,
    sizeBytes: Number(stat.size),
  }
}
const stat = (sessionId) => withIo(async () => {
  if (statMs > 0) await sleep(statMs)
  return statOf(sessionId)
})
const readSession = (sessionId) => withIo(async () => {
  const item = sessions.get(sessionId)
  const { stdout } = await execFileAsync('zstd', ['-dc', item.file], { encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 * 1024 })
  let header
  const events = []
  for (const line of stdout.split('\n')) {
    if (line.trim() === '') continue
    let parsed
    try {
      parsed = JSON.parse(line)
    } catch {
      continue
    }
    if (header === undefined) {
      header = parsed
      continue
    }
    events.push(parsed)
  }
  return { session: { createdAt: header?.createdAt ?? 0, cwd: header?.cwd }, events }
})

const sessionQuery = {
  async listSessions() {
    return [...sessions.values()].map((item) => ({ header: item.header, live: false, persisted: true }))
  },
  async readSession(sessionId) {
    return readSession(sessionId)
  },
  async readTitleSnapshots(ids) {
    return ids.map((sessionId) => {
      const item = sessions.get(sessionId)
      return { sessionId, status: 'fulfilled', value: { session: item?.header, title: undefined } }
    })
  },
}

async function makeHarness(configOverrides = {}) {
  const storage = createFakeStorageDomain()
  const domain = await storage.open(commanderDomainSpec)
  const stores = createStores(domain)
  await stores.workspaces.replaceAll(allowedWorkspaces.map((workspace) => ({
    ...defaultWorkspaceRecord({ id: workspace.id, name: workspace.name, path: workspace.path }),
    allowed: true,
  })))
  const ctx = createFakeCtx({
    services: {
      workspaceRegistry: createFakeWorkspaceRegistry(registry),
      sessionQuery,
      sessionPersistence: { stat },
    },
  })
  const config = {
    enabled: true,
    prewarmEnabled: true,
    prewarmBudgetMs: 300_000,
    prewarmTopN: 60,
    prewarmConcurrency: 3,
    prewarmDelayMs: 0,
    ttlMs: 30 * 60_000,
    maxUses: 40,
    ...configOverrides,
  }
  const prewarm = createSessionPrewarm({ ctx, stores, config: () => config, logger: {} })
  return { ctx, stores, config, prewarm }
}

async function warm(configOverrides) {
  resetSessionContentMetrics()
  const h = await makeHarness(configOverrides)
  const startedAt = Date.now()
  await h.prewarm.runNow()
  const metrics = h.prewarm.metrics()
  const cache = sessionContentMetrics()
  h.prewarm.dispose()
  return {
    harness: h,
    wallMs: Date.now() - startedAt,
    candidates: metrics.candidates,
    target: metrics.target,
    loaded: metrics.loaded,
    truncated: metrics.truncated,
    cacheEntries: cache.cacheEntries,
    key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
  }
}

/** 等后台刷新队列排空（或超时）。 */
async function drainRefresh(timeoutMs = 120_000) {
  const startedAt = Date.now()
  for (;;) {
    const metrics = sessionContentMetrics()
    if (metrics.refreshActive === 0 && metrics.refreshQueueDepth === 0) return Date.now() - startedAt
    if (Date.now() - startedAt > timeoutMs) return -1
    await sleep(50)
  }
}

function withClockOffset(offsetMs) {
  const realNow = Date.now
  Date.now = () => realNow() + offsetMs
  return () => { Date.now = realNow }
}

const targetWorkspace = [...registry]
  .map((workspace) => ({ workspace, count: workspace.sessionIds.length }))
  .sort((a, b) => b.count - a.count)[0]
const targetIds = [...targetWorkspace.workspace.sessionIds]
  .filter((id) => sessions.has(id))
  .sort((a, b) => (sessions.get(b).header.createdAt ?? 0) - (sessions.get(a).header.createdAt ?? 0))
const contentTopN = 40

async function attachWithGuard(harness, offsetMs) {
  const restore = withClockOffset(offsetMs)
  const before = sessionContentMetrics()
  try {
    const startedAt = Date.now()
    const context = await collectDispatchContext({
      ctx: harness.ctx,
      stores: harness.stores,
      commanderSessionId: '',
      content: { workspaceId: targetWorkspace.workspace.id, topN: contentTopN, budgetMs: 8_000 },
    })
    const durationMs = Date.now() - startedAt
    const after = sessionContentMetrics()
    const drainMs = await drainRefresh()
    return { context, durationMs, drainMs, delta: diff(before, after), final: sessionContentMetrics() }
  } finally {
    restore()
  }
}

/** 旧行为等价路径：直接调用 attach 的两段读取，不进入 collectDispatchContext 的前台让路。 */
async function attachWithoutGuard(harness, offsetMs) {
  const restore = withClockOffset(offsetMs)
  const before = sessionContentMetrics()
  try {
    const startedAt = Date.now()
    const allIds = registry.flatMap((workspace) => workspace.sessionIds).filter((id) => sessions.has(id))
    const headers = await readSessionHeaders(harness.ctx, allIds)
    const contentIds = targetIds.filter((id) => headers.has(id)).slice(0, contentTopN)
    const contents = await readSessionContents(harness.ctx, contentIds, { budgetMs: 8_000 })
    const titleIds = allIds.filter((id) => headers.has(id) && !contents.has(id))
    await readSessionTitlesCached(harness.ctx, titleIds)
    const durationMs = Date.now() - startedAt
    const after = sessionContentMetrics()
    const drainMs = await drainRefresh()
    return { durationMs, drainMs, delta: diff(before, after), final: sessionContentMetrics() }
  } finally {
    restore()
  }
}

function diff(before, after) {
  const keys = [
    'freshHits', 'staleHits', 'contentHits', 'titleHits', 'titleReads', 'contentReads',
    'refreshQueued', 'refreshDeferred', 'refreshSkippedDuringDispatch', 'refreshesInterrupted',
    'refreshes', 'refreshFailures',
  ]
  return Object.fromEntries(keys.map((key) => [key, (after[key] ?? 0) - (before[key] ?? 0)]))
}

async function coverage() {
  const rows = []
  for (const [label, overrides] of [
    ['topN40', { prewarmTopN: 40, prewarmScope: 'topN' }],
    ['topN60', { prewarmTopN: 60, prewarmScope: 'topN' }],
    ['all', { prewarmScope: 'all' }],
  ]) {
    const run = await warm(overrides)
    rows.push({
      label,
      candidates: run.candidates,
      target: run.target,
      loaded: run.loaded,
      gap: run.candidates - run.target,
      wallMs: run.wallMs,
      truncated: run.truncated,
      cacheEntries: run.cacheEntries,
    })
    await drainRefresh()
  }
  return rows
}

async function timings() {
  const rows = []
  for (const minutes of [10, 20, 30]) {
    const run = await warm({})
    await drainRefresh()
    const result = await attachWithGuard(run.harness, minutes * 60_000)
    rows.push({
      scenario: `guard+${minutes}min`,
      targetWorkspace: targetWorkspace.workspace.name,
      targetWorkspaceSessions: targetIds.length,
      candidates: run.candidates,
      warmTarget: run.target,
      warmLoaded: run.loaded,
      warmMs: run.wallMs,
      durationMs: result.durationMs,
      drainMs: result.drainMs,
      delta: result.delta,
      final: {
        freshHits: result.final.freshHits,
        staleHits: result.final.staleHits,
        refreshQueued: result.final.refreshQueued,
        refreshDeferred: result.final.refreshDeferred,
        refreshSkippedDuringDispatch: result.final.refreshSkippedDuringDispatch,
        refreshesInterrupted: result.final.refreshesInterrupted,
        refreshes: result.final.refreshes,
      },
    })
    await drainRefresh()
  }
  // 旧行为（无前台让路）在 30min stale 下对照。
  const oldRun = await warm({})
  await drainRefresh()
  const oldResult = await attachWithoutGuard(oldRun.harness, 30 * 60_000)
  rows.push({
    scenario: 'no-guard+30min',
    targetWorkspace: targetWorkspace.workspace.name,
    targetWorkspaceSessions: targetIds.length,
    candidates: oldRun.candidates,
    warmTarget: oldRun.target,
    warmLoaded: oldRun.loaded,
    warmMs: oldRun.wallMs,
    durationMs: oldResult.durationMs,
    drainMs: oldResult.drainMs,
    delta: oldResult.delta,
    final: {
      freshHits: oldResult.final.freshHits,
      staleHits: oldResult.final.staleHits,
      refreshQueued: oldResult.final.refreshQueued,
      refreshDeferred: oldResult.final.refreshDeferred,
      refreshSkippedDuringDispatch: oldResult.final.refreshSkippedDuringDispatch,
      refreshesInterrupted: oldResult.final.refreshesInterrupted,
      refreshes: oldResult.final.refreshes,
    },
  })
  return rows
}

const startedAt = Date.now()
const result = coverageOnly
  ? { mode: 'coverage', statMs, ioConcurrency, sessions: sessions.size, allowedWorkspaces: allowedIds.size, rows: await coverage() }
  : { mode: 'timings', statMs, ioConcurrency, sessions: sessions.size, allowedWorkspaces: allowedIds.size, targetWorkspace: targetWorkspace.workspace.name, targetWorkspaceSessions: targetIds.length, rows: await timings() }
console.log(JSON.stringify({ ...result, elapsedMs: Date.now() - startedAt }, null, 2))
