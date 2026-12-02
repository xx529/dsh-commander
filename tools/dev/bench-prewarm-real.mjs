#!/usr/bin/env node
// 真实数据预热基准（只读 ~/.dsh/sessions；不写 live、不改配置）。
// 用法：node tools/dev/bench-prewarm-real.mjs --budget 45000 [--topN 40] [--concurrency 3]
// 口径：用真实 session.v4.jsonl.zstd + 真实 commander 工作区白名单/指挥官会话；
// sessionQuery.readSession 用 `zstd -dc` 解压后逐行 JSON.parse（等价宿主 readSession 的输入），
// sessionPersistence.stat 用真实文件 stat 派生 revision（dev:ino:size:mtimeNs:ctimeNs）。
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
const argOf = (name, fallback) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 && args[index + 1] !== undefined ? Number(args[index + 1]) : fallback
}
const budgetMs = argOf('budget', 300_000)
const topN = argOf('topN', 40)
const concurrency = argOf('concurrency', 3)
const commanderHome = path.join(HOME, '.dsh')
const configRecord = JSON.parse(fs.readFileSync(path.join(commanderHome, 'storages/commander/config/singleton.json'), 'utf8')).record
const commanderSessionId = configRecord.commander.sessionId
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
  const ids = [...sessions.values()].filter((item) => item.workspaceId === workspace.id).map((item) => item.header.id)
  registry.push({ id: workspace.id, name: workspace.name, path: workspace.path, sessionIds: ids })
}

const statOf = (sessionId) => {
  const item = sessions.get(sessionId)
  const stat = fs.statSync(item.file, { bigint: true })
  return {
    revision: `dev:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`,
    sizeBytes: Number(stat.size),
  }
}

const readSession = async (sessionId) => {
  const item = sessions.get(sessionId)
  const { stdout } = await execFileAsync('zstd', ['-dc', item.file], { encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 * 1024 })
  const lines = stdout.split('\n')
  let header
  const events = []
  for (const line of lines) {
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
}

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

async function runOnce() {
  resetSessionContentMetrics()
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
      sessionPersistence: { stat: async (sessionId) => statOf(sessionId) },
    },
  })
  const config = {
    enabled: true,
    prewarmEnabled: true,
    prewarmBudgetMs: budgetMs,
    prewarmTopN: topN,
    prewarmConcurrency: concurrency,
    prewarmDelayMs: 0,
    ttlMs: 300_000,
    maxUses: 100,
  }
  const prewarm = createSessionPrewarm({
    ctx,
    stores,
    config: () => config,
    logger: { info: (line) => console.error(`[bench] ${line}`), warn: (line) => console.error(`[bench] ${line}`) },
  })
  const startedAt = Date.now()
  await prewarm.runNow()
  const wallMs = Date.now() - startedAt
  const metrics = prewarm.metrics()
  const cache = sessionContentMetrics()
  prewarm.dispose()
  return {
    budgetMs,
    topN,
    concurrency,
    metrics,
    cacheEntries: cache.cacheEntries,
    cacheBytes: cache.cacheBytes,
    wallMs,
    allowedWorkspaces: allowedIds.size,
    discovering: `${sessions.size} allowed sessions`,
  }
}

const result = await runOnce()
console.log(JSON.stringify(result, null, 2))
