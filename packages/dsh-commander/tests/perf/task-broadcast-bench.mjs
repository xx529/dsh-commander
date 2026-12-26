#!/usr/bin/env node
// 任务变更广播基准（同一组探针，旧/新实现对照）。
//
// 用法：
//   node tests/perf/task-broadcast-bench.mjs \
//     --host-lib <.../lib/host/index.js> --label old|new --db <commander.sqlite3> \
//     --events 20 --interval 30 --window 300 --out <result.json>
//
// 探针（全部在同一个隔离 Node 进程内，用同一份 live 库副本）：
// - 事件循环 lag：每 5ms 自调度 setTimeout，记录调度延迟（≈ Inspector stall）；
// - HTTP p99：每 15ms 走一次 fake webServer 的 GET /commander/health（同事件循环排队）；
// - tasks.list 调用次数：对 CommanderDatabase.stmt 计数 `SELECT * FROM tasks ORDER BY created_at, id`
//   与 `SELECT * FROM task_timeline ORDER BY task_id, ordinal` 的执行次数（旧 list() 每次各 1 次）；
// - SSE 帧数：task.updated / tasks.changed。
//
// 只读 live 库的副本；不触碰 ~/.dsh，不启动/重启 DSH。
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import {
  createFakeCtx,
  createFakeSessionController,
  createFakeStorageDomain,
  createFakeWebServer,
  createFakeWorkspaceRegistry,
} from '../fakes/fakes.ts'

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i]
    if (!key.startsWith('--')) continue
    out[key.slice(2)] = argv[i + 1]
    i += 1
  }
  return out
}

function percentile(values, q) {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))
  return sorted[index]
}

function stats(values) {
  return {
    n: values.length,
    p50: Number(percentile(values, 0.5).toFixed(2)),
    p90: Number(percentile(values, 0.9).toFixed(2)),
    p99: Number(percentile(values, 0.99).toFixed(2)),
    max: Number(Math.max(0, ...values).toFixed(2)),
    over50ms: values.filter((v) => v > 50).length,
    over100ms: values.filter((v) => v > 100).length,
  }
}

const args = parseArgs(process.argv.slice(2))
const label = args.label ?? 'run'
const events = Number(args.events ?? 20)
const intervalMs = Number(args.interval ?? 30)
const windowMs = Number(args.window ?? 300)
const hostLib = resolve(args['host-lib'])
const mode = args.mode ?? 'runtime'

const work = mkdtempSync(join(tmpdir(), `dshc-bench-${label}-`))
const dbCopy = join(work, 'commander.sqlite3')
cpSync(resolve(args.db), dbCopy)
process.env.DSH_HOME = join(work, 'home')
process.env.DSH_COMMANDER_SQLITE_PATH = dbCopy
process.env.DSH_COMMANDER_STORE = 'sqlite'
process.env.NODE_TEST_CONTEXT = 'bench'
process.env.DSH_COMMANDER_TASK_BROADCAST_WINDOW_MS = String(windowMs)
process.env.DSH_COMMANDER_NATIVE_SHELL = '0'

const libDir = dirname(hostLib)
const dbMod = await import(pathToFileURL(join(libDir, 'store/sqlite/db.js')).href)
const counters = { fullTaskList: 0, allTimelines: 0 }
const originalStmt = dbMod.CommanderDatabase.prototype.stmt
dbMod.CommanderDatabase.prototype.stmt = function instrumentedStmt(sql) {
  const stmt = originalStmt.call(this, sql)
  const fullList = sql.includes('SELECT * FROM tasks ORDER BY created_at, id')
  const allTimelines = sql.includes('SELECT * FROM task_timeline ORDER BY task_id, ordinal')
  if (!fullList && !allTimelines) return stmt
  return new Proxy(stmt, {
    get(target, prop) {
      if (prop === 'all') {
        return (...a) => {
          if (fullList) counters.fullTaskList += 1
          if (allTimelines) counters.allTimelines += 1
          return target.all(...a)
        }
      }
      const value = Reflect.get(target, prop, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

const ro = new DatabaseSync(dbCopy, { readOnly: true })
const target = mode === 'title-review'
  ? ro.prepare(
      `SELECT t.id AS taskId, t.primary_session_id AS sessionId, t.round AS round
       FROM tasks t WHERE t.status = 'review' AND t.primary_session_id IS NOT NULL LIMIT 1`,
    ).get()
  : ro.prepare(
      `SELECT t.id AS taskId, t.primary_session_id AS sessionId, t.round AS round
       FROM tasks t JOIN sessions s ON s.session_id = t.primary_session_id AND s.task_id = t.id
       WHERE t.status = 'running' AND t.primary_session_id IS NOT NULL LIMIT 1`,
    ).get()
const countsRow = ro.prepare('SELECT COUNT(*) AS tasks FROM tasks').get()
const timelineRow = ro.prepare('SELECT COUNT(*) AS timelines FROM task_timeline').get()
ro.close()
if (target === undefined) throw new Error(`no target task for mode=${mode} in db copy`)

const storage = createFakeStorageDomain()
const webServer = createFakeWebServer()
const ctx = createFakeCtx({
  services: {
    storageDomain: storage,
    webServer,
    sessionController: createFakeSessionController(),
    workspaceRegistry: createFakeWorkspaceRegistry([{ id: 'ws-bench', name: 'bench', path: '/tmp/bench', sessionIds: [] }]),
    sessions: { get: async (sessionId) => ({ id: sessionId }) },
    sessionQuery: { readSession: async () => ({ events: [] }) },
  },
})

const hostMod = await import(pathToFileURL(hostLib).href)
const applyStart = performance.now()
await hostMod.apply(ctx)
const applyMs = performance.now() - applyStart

const stream = await webServer.invoke('GET', '/commander/state', undefined, { accept: 'text/event-stream' })
await sleep(40)
// 快照构建本身会读一次 tasks.list()（含时间线）；从探针计数里扣掉。
counters.fullTaskList = 0
counters.allTimelines = 0

const lagSamples = []
const httpSamples = []
let probing = true
let expected = performance.now() + 5
const lagLoop = () => {
  if (!probing) return
  const now = performance.now()
  lagSamples.push(Math.max(0, now - expected))
  expected = now + 5
  setTimeout(lagLoop, 5)
}
setTimeout(lagLoop, 5)
const httpLoop = async () => {
  while (probing) {
    const start = performance.now()
    await webServer.invoke('GET', '/commander/health')
    httpSamples.push(performance.now() - start)
    await sleep(15)
  }
}
const httpTask = httpLoop()

const phaseStart = performance.now()
let seq = 1000
for (let i = 0; i < events; i += 1) {
  seq += 1
  if (mode === 'title-review') {
    ctx.emit('session/event', { id: target.sessionId }, { seq, type: 'session/title', time: Date.now(), data: { title: `基准标题-${i}` } })
  } else {
    ctx.emit('session/event', { id: target.sessionId }, { seq, type: 'step/start', time: Date.now(), data: { turn: 1 } })
  }
  await sleep(intervalMs)
}
// 等节流 trailing（新实现窗口）与 probe 采样。
await sleep(windowMs + 250)
const durationMs = performance.now() - phaseStart
probing = false
await httpTask
await sleep(10)

const text = stream.events.join('')
const countFrames = (name) => text.split('\n\n').filter((block) => block.includes(`event: ${name}`)).length
const result = {
  label,
  hostLib,
  mode,
  events,
  intervalMs,
  windowMs,
  db: { tasks: Number(countsRow.tasks), timelines: Number(timelineRow.timelines), targetTaskId: target.taskId },
  applyMs: Number(applyMs.toFixed(2)),
  durationMs: Number(durationMs.toFixed(2)),
  taskListCalls: counters.fullTaskList,
  allTimelineScans: counters.allTimelines,
  frames: { taskUpdated: countFrames('task.updated'), tasksChanged: countFrames('tasks.changed') },
  eventLoopLagMs: stats(lagSamples),
  httpMs: stats(httpSamples),
}
if (args.out !== undefined) writeFileSync(resolve(args.out), `${JSON.stringify(result, null, 2)}\n`)
console.log(JSON.stringify(result))
process.exit(0)
