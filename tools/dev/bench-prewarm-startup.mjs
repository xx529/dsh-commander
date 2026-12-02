#!/usr/bin/env node
// 启动预热阻塞对照基准（只读 ~/.dsh/sessions；不写 live、不改配置）。
//
// 复现宿主真实调用链的关键成本：sessionQuery.readSession 在每次读单个会话前都会
// persistence.list() 全语料库（当前 ~1248 个会话目录：readdir + stat + 首帧 zstd 读取）。
// 预热逐会话调用 readSession 时，成本被放大为 O(候选数 × 全库)。
//
// 用法：
//   node tools/dev/bench-prewarm-startup.mjs --mode legacy   # 旧路径：每次 readSession 前全库 list
//   node tools/dev/bench-prewarm-startup.mjs --mode direct   # 新路径：持久化 handle 直读
//   --limit 297        与 live target 对齐（默认取全部 allowed 会话）
//   --delay 30000      预热延迟（生产新默认 30000，旧默认 5000）
//   --probe-at 5200    启动期 UI 列表探针时刻（模拟前端一次全量 listSessions）
//
// 对照指标：预热总耗时、启动期 UI 列表探针耗时、事件循环 lag。
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { createSessionPrewarm } from '../../packages/dsh-commander/src/host/session/prewarm.ts'
import { resetSessionContentMetrics, sessionContentMetrics } from '../../packages/dsh-commander/src/host/session/session-content.ts'
import { createStores } from '../../packages/dsh-commander/src/host/store/index.ts'
import { commanderDomainSpec } from '../../packages/dsh-commander/src/host/domain.ts'
import { defaultWorkspaceRecord } from '../../packages/dsh-commander/src/host/schema.ts'
import { createFakeCtx, createFakeStorageDomain, createFakeWorkspaceRegistry } from '../../packages/dsh-commander/tests/fakes/fakes.ts'

const execFileAsync = promisify(execFile)
const HOME = process.env.HOME
const args = process.argv.slice(2)
const modeArg = args.indexOf('--mode')
const mode = modeArg >= 0 ? args[modeArg + 1] : 'direct'
const limitArg = args.indexOf('--limit')
const sessionLimit = limitArg >= 0 ? Math.max(0, Number(args[limitArg + 1])) : 0
const delayArg = args.indexOf('--delay')
const prewarmDelayMs = delayArg >= 0 ? Math.max(0, Number(args[delayArg + 1])) : 0
const probeAtArg = args.indexOf('--probe-at')
const probeAtMs = probeAtArg >= 0 ? Math.max(0, Number(args[probeAtArg + 1])) : 200
const commanderHome = path.join(HOME, '.dsh')
const configRecord = JSON.parse(fs.readFileSync(path.join(commanderHome, 'storages/commander/config/singleton.json'), 'utf8')).record
const commanderSessionId = configRecord.commander.sessionId
const allowedWorkspaces = []
for (const file of fs.readdirSync(path.join(commanderHome, 'storages/commander/workspaces'))) {
  if (!file.endsWith('.json')) continue
  const record = JSON.parse(fs.readFileSync(path.join(commanderHome, 'storages/commander/workspaces', file), 'utf8')).record
  if (record.allowed === true) allowedWorkspaces.push(record)
}

const ROOT = path.join(commanderHome, 'sessions')
const projects = fs.readdirSync(ROOT).filter((name) => {
  try { return fs.statSync(path.join(ROOT, name)).isDirectory() } catch { return false }
})

/** 真实会话目录 → header + 文件路径（只解首帧拿 header）。 */
function scanSessions() {
  const byId = new Map()
  for (const project of projects) {
    const dir = path.join(ROOT, project)
    for (const sessionDir of fs.readdirSync(dir)) {
      const file = path.join(dir, sessionDir, 'session.v4.jsonl.zstd')
      if (!fs.existsSync(file)) continue
      let header
      try {
        const first = zlib.zstdDecompressSync(fs.readFileSync(file).subarray(0, 4096)).toString('utf8')
        header = JSON.parse(first.split('\n')[0])
      } catch { continue }
      if (typeof header?.id !== 'string' || typeof header.cwd !== 'string') continue
      const workspace = allowedWorkspaces.find((item) => header.cwd === item.path || header.cwd.startsWith(`${item.path}/`))
      if (workspace === undefined) continue
      byId.set(header.id, {
        header: { id: header.id, cwd: header.cwd, createdAt: header.createdAt ?? 0 },
        workspaceId: workspace.id,
        file,
      })
    }
  }
  return byId
}

const sessions = scanSessions()
const registry = []
let remaining = sessionLimit > 0 ? sessionLimit : Number.POSITIVE_INFINITY
for (const workspace of allowedWorkspaces) {
  const ids = [...sessions.values()].filter((item) => item.workspaceId === workspace.id).map((item) => item.header.id)
  const chosen = ids.slice(0, Math.max(0, Math.min(ids.length, remaining)))
  remaining -= chosen.length
  registry.push({ id: workspace.id, name: workspace.name, path: workspace.path, sessionIds: chosen })
}

const statOf = (sessionId) => {
  const item = sessions.get(sessionId)
  const stat = fs.statSync(item.file, { bigint: true })
  return { revision: `dev:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`, sizeBytes: Number(stat.size) }
}

const readFullSession = async (sessionId) => {
  const item = sessions.get(sessionId)
  const { stdout } = await execFileAsync('zstd', ['-dc', item.file], { encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 * 1024 })
  let header
  const events = []
  for (const line of stdout.split('\n')) {
    if (line.trim() === '') continue
    let parsed
    try { parsed = JSON.parse(line) } catch { continue }
    if (header === undefined) { header = parsed; continue }
    events.push(parsed)
  }
  return { session: { createdAt: header?.createdAt ?? 0 }, events }
}

const pLimit = (n) => {
  let active = 0
  const queue = []
  const next = () => {
    if (active >= n || queue.length === 0) return
    active += 1
    const { fn, resolve, reject } = queue.shift()
    Promise.resolve().then(fn).then(resolve, reject).finally(() => { active -= 1; next() })
  }
  return (fn) => new Promise((resolve, reject) => { queue.push({ fn, resolve, reject }); next() })
}
const listLimit = pLimit(3)

/** 等价宿主 persistence.list()：readdir 全库 + 每个会话首帧读取 + 两次 stat。 */
async function listOnce() {
  const started = performance.now()
  const dirs = []
  await Promise.all(projects.map((project) => listLimit(async () => {
    const projectDir = path.join(ROOT, project)
    for (const sessionDir of await fs.promises.readdir(projectDir)) {
      const dir = path.join(projectDir, sessionDir)
      const entries = await fs.promises.readdir(dir).catch(() => [])
      const zst = entries.find((entry) => entry.endsWith('.jsonl.zstd'))
      if (zst !== undefined) dirs.push(path.join(dir, zst))
    }
  })))
  await Promise.all(dirs.map((file) => listLimit(async () => {
    await fs.promises.stat(file)
    const handle = await fs.promises.open(file, 'r')
    try {
      const buf = Buffer.alloc(4096)
      const { bytesRead } = await handle.read(buf, 0, buf.length, 0)
      JSON.parse(zlib.zstdDecompressSync(buf.subarray(0, bytesRead)).toString('utf8').split('\n')[0])
    } finally { await handle.close() }
  })))
  await Promise.all(dirs.map((file) => listLimit(() => fs.promises.stat(file))))
  return performance.now() - started
}

const fakeReadSession = async (sessionId) => {
  if (mode === 'legacy') await listOnce()
  return readFullSession(sessionId)
}

const sessionQuery = {
  async listSessions() {
    await listOnce()
    return [...sessions.values()].map((item) => ({ header: item.header, live: false, persisted: true }))
  },
  async readSession(sessionId) { return fakeReadSession(sessionId) },
  async readTitleSnapshots(ids) {
    return ids.map((sessionId) => ({ sessionId, status: 'fulfilled', value: { session: sessions.get(sessionId)?.header } }))
  },
}

const persistence = {
  async stat(sessionId) { return statOf(sessionId) },
  async open(sessionId) {
    if (mode !== 'direct') throw new Error('direct mode only')
    const snapshot = await readFullSession(sessionId)
    return {
      header: { createdAt: snapshot.session.createdAt },
      async read() { return { events: snapshot.events } },
      async close() {},
    }
  },
}

// 事件循环 lag 采样。
const lags = []
let lastTick = performance.now()
const ticker = setInterval(() => {
  const now = performance.now()
  lags.push(now - lastTick - 10)
  lastTick = now
}, 10)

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
    sessionPersistence: persistence,
  },
})
const config = {
  enabled: true,
  prewarmEnabled: true,
  prewarmBudgetMs: 300_000,
  prewarmTopN: 60,
  prewarmScope: 'all',
  prewarmConcurrency: 3,
  prewarmDelayMs,
  ttlMs: 1_800_000,
  maxUses: 40,
}
resetSessionContentMetrics()
const prewarm = createSessionPrewarm({
  ctx,
  stores,
  config: () => config,
  logger: { info: (line) => console.error(`[bench] ${line}`), warn: (line) => console.error(`[bench] ${line}`) },
})
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const startedAt = performance.now()
prewarm.schedule()
// 启动期 UI 探针：在指定时刻模拟前端请求一次全量会话列表（生产：+5.2s）。
await sleep(probeAtMs)
const probeStarted = performance.now()
const probeListing = await listOnce()
const probeMs = performance.now() - probeStarted
// 等预热结束（schedule 后没有 promise）；最长等预算 + 延迟。
const deadline = Date.now() + prewarmDelayMs + 310_000
while (Date.now() < deadline) {
  const status = prewarm.metrics().status
  if (status === 'success' || status === 'failed' || status === 'skipped' || status === 'disabled') break
  await sleep(200)
}
const wallMs = performance.now() - startedAt
clearInterval(ticker)
const metrics = prewarm.metrics()
const cache = sessionContentMetrics()
prewarm.dispose()
lags.sort((a, b) => a - b)
const pct = (p) => lags.length === 0 ? 0 : Math.round(lags[Math.min(lags.length - 1, Math.ceil(lags.length * p) - 1)])
console.log(JSON.stringify({
  mode,
  prewarmDelayMs,
  probeAtMs,
  wallMs: Math.round(wallMs),
  probeMs: Math.round(probeMs),
  probeListingMs: Math.round(probeListing),
  eventLoopLagMaxMs: Math.round(lags[lags.length - 1] ?? 0),
  eventLoopLagP95Ms: pct(0.95),
  metrics,
  cacheEntries: cache.cacheEntries,
  cacheBytes: cache.cacheBytes,
  candidates: sessions.size,
}, null, 2))
