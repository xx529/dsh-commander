#!/usr/bin/env node
// 快照标题冷读成本基准（只读 ~/.dsh/sessions；不写 live）。
// 复现 0.2.19+「共享会话标题」：buildSnapshot 批量 readSessionTitlesCached，
// 冷缓存时每个未命中读整包日志。对比 full / coldLimit=24 / cacheOnly。
//
// 用法：node tools/dev/bench-snapshot-titles.mjs [--limit 300]
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { readSessionTitlesCached, resetSessionContentMetrics, sessionContentMetrics } from '../../packages/dsh-commander/src/host/session/session-content.ts'
import { createFakeCtx } from '../../packages/dsh-commander/tests/fakes/fakes.ts'

const execFileAsync = promisify(execFile)
const HOME = process.env.HOME
const args = process.argv.slice(2)
const index = args.indexOf('--limit')
const limit = index >= 0 ? Math.max(1, Number(args[index + 1])) : 300
const commanderHome = path.join(HOME, '.dsh')
const allowed = []
for (const file of fs.readdirSync(path.join(commanderHome, 'storages/commander/workspaces'))) {
  if (!file.endsWith('.json')) continue
  const record = JSON.parse(fs.readFileSync(path.join(commanderHome, 'storages/commander/workspaces', file), 'utf8')).record
  if (record.allowed === true) allowed.push(record)
}
const sessions = new Map()
const root = path.join(commanderHome, 'sessions')
for (const project of fs.readdirSync(root)) {
  const dir = path.join(root, project)
  if (!fs.statSync(dir).isDirectory()) continue
  for (const sessionDir of fs.readdirSync(dir)) {
    const file = path.join(dir, sessionDir, 'session.v4.jsonl.zstd')
    if (!fs.existsSync(file)) continue
    let header
    try { header = JSON.parse(zlib.zstdDecompressSync(fs.readFileSync(file).subarray(0, 4096)).toString('utf8').split('\n')[0]) } catch { continue }
    if (typeof header?.id !== 'string' || typeof header.cwd !== 'string') continue
    const workspace = allowed.find((item) => header.cwd === item.path || header.cwd.startsWith(`${item.path}/`))
    if (workspace === undefined) continue
    sessions.set(header.id, { header, file })
  }
}
const ids = [...sessions.keys()].slice(0, limit)
const pLimit = (n) => {
  let active = 0; const queue = []
  const next = () => {
    if (active >= n || queue.length === 0) return
    active += 1
    const { fn, resolve, reject } = queue.shift()
    Promise.resolve().then(fn).then(resolve, reject).finally(() => { active -= 1; next() })
  }
  return (fn) => new Promise((resolve, reject) => { queue.push({ fn, resolve, reject }); next() })
}
const titleLimit = pLimit(4)
const readTitleSnapshots = async (chunk) => Promise.all(chunk.map((id) => titleLimit(async () => {
  const item = sessions.get(id)
  const { stdout } = await execFileAsync('zstd', ['-dc', item.file], { encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 * 1024 })
  let title
  let updatedAt
  for (const line of stdout.split('\n')) {
    if (line.trim() === '') continue
    let event; try { event = JSON.parse(line) } catch { continue }
    if (event.type === 'session/title' && event.data && typeof event.data.title === 'string') {
      title = event.data.title; updatedAt = event.time
    }
  }
  return { sessionId: id, status: 'fulfilled', value: { session: item.header, ...(title === undefined ? {} : { title: { title, updatedAt } }) } }
})))
const stat = async (id) => {
  const item = sessions.get(id)
  const s = fs.statSync(item.file, { bigint: true })
  return { revision: `dev:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`, sizeBytes: Number(s.size) }
}
const ctx = createFakeCtx({ services: { sessionQuery: { readTitleSnapshots }, sessionPersistence: { stat } } })

async function run(mode, options) {
  resetSessionContentMetrics()
  const started = performance.now()
  const titles = await readSessionTitlesCached(ctx, ids, options)
  const ms = Math.round(performance.now() - started)
  const metrics = sessionContentMetrics()
  return { mode, ids: ids.length, titles: titles.size, ms, titleReads: metrics.titleReads, titleBatches: metrics.titleBatches }
}

const results = []
results.push(await run('full', {}))
results.push(await run('coldLimit24', { coldLimit: 24, onColdSkipped: () => {} }))
results.push(await run('cacheOnly', { cacheOnly: true }))
console.log(JSON.stringify({ limit, results }, null, 2))
