#!/usr/bin/env node
/**
 * 真实数据只读核对（不写 ~/.dsh）：
 *   取 live commander 任务 task_my8fvmqvb03122（round 3，主会话 + 3 个子 agent），
 *   按生产函数 foldSessionRoundTokens 从原始 zstd 日志复算：
 *     before = 主会话本轮（旧卡片值 roundTokens）
 *     after  = 主会话 + 全部后代本轮合计（roundTokensTotal）
 *   并独立核对每个会话本轮 assistant/message 条数、usage 字段完整性、继承前缀长度。
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { foldSessionRoundTokens } from '../../../../packages/dsh-commander/src/host/query/task-runtime.ts'

const here = import.meta.url.startsWith('file:') ? path.dirname(new URL(import.meta.url).pathname) : process.cwd()
const outPath = path.resolve(here, '../evidence/real-data-check.json')
const DSH_HOME = path.join(os.homedir(), '.dsh')
const dbPath = path.join(DSH_HOME, 'storages/commander/commander.sqlite3')
const projDir = path.join(DSH_HOME, 'storages/session_projcache/sessions')
const sessDir = path.join(DSH_HOME, 'sessions')
const TASK_ID = 'task_my8fvmqvb03122'

const checks = []
const add = (id, ok, evidence = '') => {
  checks.push({ id, ok: Boolean(ok), evidence: String(evidence) })
  if (!ok) console.error('FAIL', id, evidence)
}

const task = JSON.parse(execFileSync('sqlite3', ['-readonly', '-json', dbPath,
  `select id,title,status,round,primary_session_id from tasks where id='${TASK_ID}'`], { encoding: 'utf8' }))[0]
const dispatches = JSON.parse(execFileSync('sqlite3', ['-readonly', '-json', dbPath,
  `select id,round,created_at from dispatches where task_id='${TASK_ID}' order by created_at`], { encoding: 'utf8' }))
const currentDispatch = dispatches.filter(d => d.round === task.round).sort((a, b) => b.created_at - a.created_at)[0]
const roundStartAt = currentDispatch?.created_at ?? 0
add('roundStartAt from current-round dispatch', roundStartAt > 0, `round=${task.round} createdAt=${roundStartAt}`)

function projFile(sid) {
  for (const name of [sid + '.json', sid.replace(/^session-/, '') + '.json']) {
    const f = path.join(projDir, name)
    if (fs.existsSync(f)) return f
  }
  return undefined
}
function proj(sid) {
  const f = projFile(sid)
  return f === undefined ? undefined : JSON.parse(fs.readFileSync(f, 'utf8')).record
}
function catValues(cat) {
  const out = []
  let cur = cat?.head
  while (cur !== undefined && cur !== null) { out.unshift(...(cur.values ?? [])); cur = cur.previous }
  return out
}
function descendants(root) {
  const seen = new Set()
  const order = []
  const stack = [...catValues(proj(root)?.rows?.subagentCatalog?.val)].reverse().map(e => ({ id: e.childId, depth: 1, mode: e.mode }))
  while (stack.length > 0) {
    const { id, depth, mode } = stack.pop()
    if (seen.has(id)) continue
    seen.add(id)
    order.push({ id, depth, mode })
    for (const c of [...catValues(proj(id)?.rows?.subagentCatalog?.val)].reverse()) stack.push({ id: c.childId, depth: depth + 1, mode: c.mode })
  }
  return order
}
function logPath(sid) {
  for (const workspace of fs.readdirSync(sessDir)) {
    for (const dir of [`session-${sid.replace(/^session-/, '')}`, sid]) {
      const candidate = path.join(sessDir, workspace, dir, 'session.v4.jsonl.zstd')
      if (fs.existsSync(candidate)) return candidate
    }
  }
  return undefined
}
function eventsOf(sid) {
  const file = logPath(sid)
  if (file === undefined) return undefined
  const text = execFileSync('zstd', ['-dc', file], { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 })
  const events = []
  for (const line of text.split('\n')) {
    if (line === '') continue
    try { events.push(JSON.parse(line)) } catch {}
  }
  return events
}

const rootId = task.primary_session_id
const rootProjection = proj(rootId)
const inheritedOf = (sid) => {
  const p = proj(sid)
  return typeof p?.identity?.inheritedEventCount === 'number' ? p.identity.inheritedEventCount : 0
}
const desc = descendants(rootId)
add('descendant list from live subagentCatalog projection', desc.length === 3, JSON.stringify(desc.map(d => d.id)))

const mainEvents = eventsOf(rootId)
const mainInherited = inheritedOf(rootId)
const mainFold = foldSessionRoundTokens(mainEvents, roundStartAt, mainInherited)
const mainUsageEvents = mainEvents.filter(e => e.type === 'assistant/message' && typeof e.time === 'number' && e.time >= roundStartAt).length
add('main log readable', Array.isArray(mainEvents) && mainEvents.length > 0, `events=${mainEvents?.length}`)
add('main fold tokens > 0', (mainFold.tokens ?? 0) > 0, `tokens=${mainFold.tokens} usageEvents=${mainUsageEvents}`)

const childReports = []
let subTotal = 0
let missing = 0
for (const child of desc) {
  const events = eventsOf(child.id)
  const inherited = inheritedOf(child.id)
  if (events === undefined) { missing += 1; childReports.push({ ...child, readable: false }); continue }
  const fold = foldSessionRoundTokens(events, roundStartAt, inherited)
  const ownUsage = events.filter(e => e.type === 'assistant/message' && typeof e.time === 'number' && e.time >= roundStartAt && typeof e.seq === 'number' && e.seq >= inherited)
  const allHaveUsage = ownUsage.length > 0 && ownUsage.every(e => e.data?.usage && typeof e.data.usage.inputTokens === 'number' && typeof e.data.usage.outputTokens === 'number')
  subTotal += fold.tokens ?? 0
  childReports.push({
    ...child, readable: true, inheritedEventCount: inherited, eventCount: events.length,
    roundUsageEvents: ownUsage.length, tokens: fold.tokens ?? 0, allUsageFieldsValid: allHaveUsage,
  })
  add(`${child.id} readable and usage fields valid`, allHaveUsage, `roundUsageEvents=${ownUsage.length} tokens=${fold.tokens}`)
}
const total = (mainFold.tokens ?? 0) + subTotal
const report = {
  at: new Date().toISOString(),
  task: { id: task.id, title: task.title, status: task.status, round: task.round, primarySessionId: rootId },
  roundStartAt,
  before: { label: '主会话本轮（旧 roundTokens）', tokens: mainFold.tokens ?? 0, roundUsageEvents: mainUsageEvents },
  after: { label: '主会话 + 子 agent/teammate 合计（新 roundTokensTotal）', tokens: total, subagentsTokens: subTotal, missing, complete: missing === 0 },
  descendants: childReports,
  checks,
  pass: checks.every(c => c.ok),
}
fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n')
console.log(JSON.stringify({ before: report.before.tokens, after: report.after.tokens, descendants: childReports.map(c => ({ id: c.id.slice(0, 8), tokens: c.tokens, events: c.roundUsageEvents })), checks: checks.length, pass: report.pass }, null, 2))
console.log('wrote', outPath)
