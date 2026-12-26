#!/usr/bin/env node
// emitTaskChange 同步路径微基准：旧实现（tasks.list() 两次 + 全量时间线）vs 新实现（内存索引 + 增量 counts）。
//
// 用法：node tests/perf/task-emit-microbench.mjs --old-lib <.../lib/host> --new-lib <.../lib/host> --db <copy.sqlite3> --out <json>
//
// 旧路径复刻 0.5.18 emitTaskChange 的同步读取：
//   task = store.get(id); buildTaskView(task, { lookup: id => store.get(id), tasks: store.list() });
//   countTaskStatuses(store.list())
// 新路径：
//   task = store.get(id); buildTaskView(task, { lookup: index.lookup, tasks: index.all() }); index.counts()
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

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
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))]
}
function stats(values) {
  const round = (v) => Number(v.toFixed(2))
  return {
    n: values.length,
    min: round(Math.min(...values)),
    p50: round(percentile(values, 0.5)),
    p90: round(percentile(values, 0.9)),
    max: round(Math.max(...values)),
  }
}

const args = parseArgs(process.argv.slice(2))
const work = mkdtempSync(join(tmpdir(), 'dshc-micro-'))
const oldDb = join(work, 'old.sqlite3')
const newDb = join(work, 'new.sqlite3')
cpSync(resolve(args.db), oldDb)
cpSync(resolve(args.db), newDb)

const ro = new DatabaseSync(newDb, { readOnly: true })
const running = ro.prepare(
  `SELECT t.id AS taskId FROM tasks t JOIN sessions s ON s.session_id = t.primary_session_id AND s.task_id = t.id
   WHERE t.status = 'running' AND t.primary_session_id IS NOT NULL LIMIT 1`,
).get()
ro.close()

async function measureOld() {
  const lib = resolve(args['old-lib'])
  const { CommanderDatabase } = await import(pathToFileURL(join(lib, 'store/sqlite/db.js')).href)
  const { createSqliteTaskStore } = await import(pathToFileURL(join(lib, 'store/sqlite/tasks.js')).href)
  const { buildTaskView, countTaskStatuses } = await import(pathToFileURL(join(lib, 'api/state.js')).href)
  const db = CommanderDatabase.open({ path: oldDb, lock: false })
  const store = createSqliteTaskStore(db)
  let listCalls = 0
  const originalList = store.list
  store.list = () => { listCalls += 1; return originalList() }
  // warm
  store.list()
  listCalls = 0
  const samples = []
  for (let i = 0; i < 6; i += 1) {
    const t = performance.now()
    const task = store.get(running.taskId)
    const view = buildTaskView(task, { lookup: (id) => store.get(id), tasks: store.list() })
    const counts = countTaskStatuses(store.list())
    const ms = performance.now() - t
    samples.push(ms)
    if (view.id !== running.taskId || typeof counts.running !== 'number') throw new Error('old path sanity failed')
  }
  db.close()
  return { samples: stats(samples), listCallsPerEmit: listCalls / 6, listCallsTotal: listCalls }
}

async function measureNew() {
  const lib = resolve(args['new-lib'])
  const { CommanderDatabase } = await import(pathToFileURL(join(lib, 'store/sqlite/db.js')).href)
  const { createSqliteTaskStore } = await import(pathToFileURL(join(lib, 'store/sqlite/tasks.js')).href)
  const { buildTaskView } = await import(pathToFileURL(join(lib, 'api/state.js')).href)
  const { createTaskIndex } = await import(pathToFileURL(join(lib, 'query/task-index.js')).href)
  const db = CommanderDatabase.open({ path: newDb, lock: false })
  const store = createSqliteTaskStore(db)
  const buildStart = performance.now()
  const index = createTaskIndex(store)
  index.sync()
  const initialBuildMs = performance.now() - buildStart
  const samples = []
  for (let i = 0; i < 30; i += 1) {
    const t = performance.now()
    const task = store.get(running.taskId)
    const view = buildTaskView(task, { lookup: (id) => index.lookup(id), tasks: index.all() })
    const counts = index.counts()
    const ms = performance.now() - t
    samples.push(ms)
    if (view.id !== running.taskId || typeof counts.running !== 'number') throw new Error('new path sanity failed')
  }
  const size = index.size()
  index.dispose()
  db.close()
  return { samples: stats(samples), initialBuildMs: Number(initialBuildMs.toFixed(2)), indexedFacts: size, listCallsPerEmit: 0 }
}

const result = { db: { taskId: running.taskId }, old: await measureOld(), new: await measureNew() }
if (args.out !== undefined) writeFileSync(resolve(args.out), `${JSON.stringify(result, null, 2)}\n`)
console.log(JSON.stringify(result))
