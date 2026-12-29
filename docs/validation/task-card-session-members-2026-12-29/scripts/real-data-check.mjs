#!/usr/bin/env node
/**
 * 真实数据核对（只读）：
 *   1) 用 live commander sqlite 里带 primary_session_id 的任务 + 真实 session_projcache，
 *      重建 listDescendants 形状的行 → 调生产 `membersFromDescendantRows` → 与独立遍历计数比对。
 *   2) 抽样把结果与原始 session 日志（subagent/catalog、team/mode / team/task，按 inheritedEventCount
 *      过滤 fork 继承事件）独立复核。
 * 不写 ~/.dsh；只读 sqlite / 投影缓存 / zstd 日志。
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  membersFromDescendantRows,
  teamEnabledFromProjectionRead,
} from '../../../../packages/dsh-commander/src/host/query/session-members.ts'

const here = import.meta.url.startsWith('file:') ? path.dirname(new URL(import.meta.url).pathname) : process.cwd()
const outPath = path.resolve(here, '../evidence/real-data-check.json')
const DSH_HOME = path.join(os.homedir(), '.dsh')
const dbPath = path.join(DSH_HOME, 'storages/commander/commander.sqlite3')
const projDir = path.join(DSH_HOME, 'storages/session_projcache/sessions')
const sessDir = path.join(DSH_HOME, 'sessions')
const checks = []
const add = (id, ok, evidence = '') => {
  checks.push({ id, ok: Boolean(ok), evidence: String(evidence) })
  if (!ok) console.error('FAIL', id, evidence)
}

const chunkValues = (head) => {
  const out = []
  let cur = head
  while (cur !== undefined) {
    out.unshift(...(cur.values ?? []))
    cur = cur.previous
  }
  return out
}

const cache = new Map()
for (const name of fs.readdirSync(projDir)) {
  if (!name.endsWith('.json')) continue
  const id = name.slice(0, -'.json'.length)
  try {
    cache.set(id, JSON.parse(fs.readFileSync(path.join(projDir, name), 'utf8')).record.rows ?? {})
  } catch { /* skip unreadable cache */ }
}
const rowsOf = (id) => cache.get(id) ?? {}
const catalogEntries = (id) => chunkValues(rowsOf(id).subagentCatalog?.val?.head)
const inheritedCount = (id) => rowsOf(id).subagentCatalog?.val?.inheritedEventCount ?? 0
const teamState = (id) => {
  const val = rowsOf(id).agentTeam?.val
  return { enabled: val?.enabled === true, hasTasks: Array.isArray(val?.tasks) && val.tasks.length > 0 }
}

/** 独立遍历（和 sessionMembers tracker 的输入对齐）：DFS、visited 去重、external 叶、未知 mode 可继续。 */
function walk(rootId) {
  const seen = new Set()
  const rows = []
  const stack = [...catalogEntries(rootId)].reverse().map(e => ({ entry: e, parentId: rootId, depth: 1 }))
  while (stack.length > 0) {
    const { entry, parentId, depth } = stack.pop()
    const id = entry.childId
    if (seen.has(id)) continue
    seen.add(id)
    rows.push({
      kind: entry.mode === 'unknown' ? 'diagnostic' : 'child',
      id,
      ...(entry.mode === 'unknown' ? { reason: 'unsupported' } : { mode: entry.mode }),
      parentId, depth,
    })
    if (entry.mode === 'external') continue
    const kids = catalogEntries(id)
    for (const child of [...kids].reverse()) stack.push({ entry: child, parentId: id, depth: depth + 1 })
  }
  return rows
}

const tasks = JSON.parse(execFileSync('sqlite3', ['-readonly', '-json', dbPath,
  'select id,title,status,primary_session_id from tasks where primary_session_id is not null'],
{ encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }))

const distribution = { tasksWithPrimarySession: tasks.length, withSubagents: 0, withTeammates: 0, shapes: {} }
const rowsByTask = new Map()
for (const task of tasks) {
  const root = task.primary_session_id
  if (!cache.has(root)) continue
  const rows = walk(root)
  if (rows.length === 0) continue
  const teamEnabled = teamEnabledFromProjectionRead({ values: { agentTeam: { enabled: teamState(root).enabled, tasks: [] } } })
  const members = membersFromDescendantRows(rows, teamEnabled)
  rowsByTask.set(task.id, { rows, members, teamEnabled })
  distribution.withSubagents += 1
  if (members.teammates > 0) distribution.withTeammates += 1
  const shape = members.teammates > 0 ? 'both' : 'subagent-only'
  distribution.shapes[shape] = (distribution.shapes[shape] ?? 0) + 1
}

// ---- 原始日志复核 --------------------------------------------------------
function sessionLogPath(sessionId) {
  const uuid = sessionId.startsWith('session-') ? sessionId.slice('session-'.length) : sessionId
  for (const workspace of fs.readdirSync(sessDir)) {
    for (const dir of [`session-${uuid}`, uuid]) {
      const candidate = path.join(sessDir, workspace, dir, 'session.v4.jsonl.zstd')
      if (fs.existsSync(candidate)) return candidate
    }
  }
  return undefined
}

function rawLog(sessionId) {
  const file = sessionLogPath(sessionId)
  if (file === undefined) return undefined
  const text = execFileSync('zstd', ['-dc', file], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  const events = []
  for (const line of text.split('\n')) {
    if (line === '') continue
    try { events.push(JSON.parse(line)) } catch { /* skip bad line */ }
  }
  const inherited = inheritedCount(sessionId)
  const own = events.filter(e => typeof e.seq === 'number' && e.seq >= inherited)
  const catalog = own.filter(e => e.type === 'subagent/catalog')
  const childIds = [...new Set(catalog.map(e => e.data?.childId).filter(x => typeof x === 'string'))]
  const continuable = new Set(catalog.filter(e => e.data?.mode === 'continuable').map(e => e.data?.childId))
  let enabled = false
  for (const e of own) {
    if (e.type === 'team/mode') enabled = e.data?.enabled === true
    else if (e.type === 'team/task' && e.data?.teamId !== undefined) enabled = true
  }
  return { file, eventCount: events.length, inheritedEventCount: inherited, catalogEvents: catalog.length,
    distinctChildIds: childIds.length, continuableChildIds: continuable.size, teamEnabled: enabled }
}

/** 原始日志递归（用于含孙级的真实样本）：每个子会话按自己的 inheritedEventCount 过滤。 */
function rawSubtree(rootId) {
  const seen = new Set()
  const queue = [rootId]
  let catalogs = 0
  let continuable = 0
  let distinct = 0
  const roots = []
  while (queue.length > 0) {
    const id = queue.shift()
    const raw = rawLog(id)
    if (raw === undefined) continue
    roots.push({ sessionId: id, distinctChildIds: raw.distinctChildIds, continuableChildIds: raw.continuableChildIds })
    // 重新解析该 log 的 catalog childId（rawLog 只返回计数）
    const file = raw.file
    const text = execFileSync('zstd', ['-dc', file], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
    for (const line of text.split('\n')) {
      if (line === '') continue
      let e
      try { e = JSON.parse(line) } catch { continue }
      if (e.type !== 'subagent/catalog' || typeof e.seq !== 'number' || e.seq < raw.inheritedEventCount) continue
      const cid = e.data?.childId
      if (typeof cid !== 'string' || seen.has(cid)) continue
      seen.add(cid)
      distinct += 1
      catalogs += 1
      if (e.data?.mode === 'continuable') continuable += 1
      queue.push(cid)
    }
  }
  return { distinctChildIds: distinct, continuableChildIds: continuable, sessionsRead: roots.length }
}

const taskSamples = [
  ['task_mxou33ls1c8c1c', 'Team on · 14/14'],
  ['task_mxnh68rd26e58e', '同会话的另一轮 · 14/14'],
  ['task_mxpzt3bi919d36', 'subagent only · 1/0'],
  ['task_mx78ix8o210467', 'subagent only · 3/0'],
  ['task_my86rdoo53af02', 'none · 0/0'],
]
const samples = []
for (const [taskId, label] of taskSamples) {
  const task = tasks.find(t => t.id === taskId)
  if (task === undefined) { add(`sample ${taskId} exists`, false); continue }
  const root = task.primary_session_id
  const rows = walk(root)
  const teamEnabled = teamState(root).enabled
  const projRead = teamEnabledFromProjectionRead({ values: { agentTeam: { enabled: teamEnabled, tasks: [] } } })
  const byFn = membersFromDescendantRows(rows, projRead)
  const independent = { subagents: rows.length, teammates: teamEnabled ? rows.filter(r => r.mode === 'continuable').length : 0 }
  const raw = rawLog(root)
  const rawSummary = raw === undefined ? undefined : {
    catalogEvents: raw.catalogEvents,
    distinctChildIds: raw.distinctChildIds,
    continuableChildIds: raw.continuableChildIds,
    teamEnabled: raw.teamEnabled,
    inheritedEventCount: raw.inheritedEventCount,
  }
  const ok = JSON.stringify(byFn) === JSON.stringify(independent)
    && rawSummary !== undefined
    && rawSummary.distinctChildIds === independent.subagents
    && (rawSummary.teamEnabled ? rawSummary.continuableChildIds : 0) === independent.teammates
    && rawSummary.teamEnabled === teamEnabled
  add(`task ${taskId} real counts match (${label})`, ok, JSON.stringify({ byFn, independent, rawSummary }))
  samples.push({
    taskId, title: task.title, status: task.status, rootSessionId: root, label,
    teamEnabled, teamState: teamState(root),
    productionFn: byFn, independentTraversal: independent, rawLog: rawSummary, match: ok,
  })
}

// ---- 含孙级的真实会话样本（不作为 task 主会话；验证全层级口径）
const grandRoot = 'session-1c57c360-eacc-4832-9134-76aac168b8ad'
const grandRows = walk(grandRoot)
const grandTeam = teamState(grandRoot).enabled
const grandByFn = membersFromDescendantRows(grandRows, grandTeam)
const grandRaw = rawSubtree(grandRoot)
const grandOk = grandByFn !== undefined
  && grandByFn.subagents === grandRaw.distinctChildIds
  && grandByFn.teammates === (grandTeam ? grandRaw.continuableChildIds : 0)
  && grandRows.some(r => r.depth > 1)
add('grandchild real session: all depths counted, raw log subtree agrees', grandOk, JSON.stringify({ grandByFn, grandRaw, depths: [...new Set(grandRows.map(r => r.depth))] }))

const result = {
  generatedAt: new Date().toISOString(),
  sources: { commanderDb: dbPath, projectionCache: projDir, sessionLogs: sessDir },
  distribution,
  samples,
  grandchildSample: {
    rootSessionId: grandRoot, teamEnabled: grandTeam,
    depths: [...new Set(grandRows.map(r => r.depth))].sort((a, b) => a - b),
    rows: grandRows.map(r => ({ id: r.id, kind: r.kind, mode: r.mode, parentId: r.parentId, depth: r.depth })),
    productionFn: grandByFn, rawLogSubtree: grandRaw, match: grandOk,
  },
  checks, passed: checks.every(c => c.ok), totalChecks: checks.length,
}
fs.writeFileSync(outPath, JSON.stringify(result, null, 2) + '\n')
console.log(`real-data-check: ${checks.filter(c => c.ok).length}/${checks.length} checks passed → ${outPath}`)
console.log('distribution', JSON.stringify(distribution))
for (const s of samples) console.log(s.taskId, s.label, JSON.stringify(s.productionFn), 'raw', JSON.stringify(s.rawLog))
if (!result.passed) process.exitCode = 1
