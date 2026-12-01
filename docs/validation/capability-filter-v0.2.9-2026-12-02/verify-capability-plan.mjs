#!/usr/bin/env node
// 只读校验：任务能力计划 vs 会话覆盖。不调用 Host/panel，不写任何文件。
// 用法：
//   node verify-capability-plan.mjs --task task_xxx [--session session-yyy]
//   node verify-capability-plan.mjs --task task_xxx --rank rank.json --threshold 0.7
// rank.json 可选：能力面板 rank 预览导出的数组/ {items:[...]}，用于独立核对过滤结果。
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const args = process.argv.slice(2)
const arg = (name) => {
  const index = args.indexOf(name)
  return index >= 0 ? args[index + 1] : undefined
}
const taskId = arg('--task')
const sessionArg = arg('--session')
const rankFile = arg('--rank')
const threshold = Number(arg('--threshold') ?? '0.5')
if (taskId === undefined) {
  console.error('usage: node verify-capability-plan.mjs --task <taskId> [--session <sessionId>] [--rank <json>] [--threshold 0.7]')
  process.exit(2)
}

const home = process.env.DSH_HOME ?? join(homedir(), '.dsh')
const taskPath = join(home, 'storages', 'commander', 'tasks', `${taskId}.json`)
const sessionPath = join(home, 'dsh-capability-settings', 'session-capabilities.json')

const readJson = (path) => {
  try { return JSON.parse(readFileSync(path, 'utf8')) } catch (error) {
    console.error(`[verify] cannot read ${path}: ${String(error?.message ?? error)}`)
    process.exit(1)
  }
}

const taskFile = readJson(taskPath)
const task = taskFile.record ?? taskFile
const plan = task.capabilities ?? null
const sessionId = sessionArg ?? task.primarySessionId
console.log(`[verify] task=${task.id} status=${task.status} session=${sessionId ?? '(none)'}`)
if (plan === null) {
  console.log('[verify] capabilities: none')
  process.exit(0)
}
console.log(`[verify] plan status=${plan.status} reason=${plan.reason ?? '-'} degraded=${plan.degraded === true} disabledCount=${plan.disabledCount ?? '-'} unclosableCount=${plan.unclosableCount ?? '-'} attempts=${plan.attempts ?? '-'} errorCode=${plan.errorCode ?? '-'}`)
const planned = new Set(Array.isArray(plan.enabled) ? plan.enabled : [])
console.log(`[verify] planned enabled (${planned.size}): ${[...planned].join(', ') || '(empty)'}`)

const sessions = readJson(sessionPath).sessions ?? {}
const record = sessionId !== undefined ? sessions[sessionId] : undefined
if (record === undefined) {
  console.log(`[verify] session override: MISSING (no entry for ${sessionId ?? '(none)'})`)
} else {
  const trueKeys = []
  for (const domain of ['skills', 'mcp', 'tools']) {
    for (const [key, value] of Object.entries(record[domain] ?? {})) if (value === true) trueKeys.push(`${domain}:${key}`)
  }
  console.log(`[verify] session override updatedAt=${record.updatedAt ?? '-'} true (${trueKeys.length}): ${trueKeys.join(', ') || '(none)'}`)
}

// 名称空间启发：session 键可能带 server:/plugin: 前缀；任务 name 通常不带。
const normalizeKey = (key) => String(key).replace(/^(skills|mcp|tools):/, '').replace(/^(server|plugin):/, '')
const sessionKeys = new Set()
const actual = new Set()
if (record !== undefined) {
  for (const domain of ['skills', 'mcp', 'tools']) {
    for (const [key, value] of Object.entries(record[domain] ?? {})) {
      sessionKeys.add(normalizeKey(key))
      if (value === true) actual.add(normalizeKey(key))
    }
  }
}
// 会话文件只存 session 级覆盖；全局技能/MCP/preset 可能不在这里。只对“会话文件里存在的 key”做硬比对。
const missing = [...planned].filter((name) => sessionKeys.has(normalizeKey(name)) && !actual.has(normalizeKey(name)))
const unknown = [...planned].filter((name) => !sessionKeys.has(normalizeKey(name)))
const extra = [...actual].filter((name) => ![...planned].some((item) => normalizeKey(item) === name))
console.log(`[verify] mismatch (present but false) = ${missing.length === 0 ? '(none)' : missing.join(', ')}`)
console.log(`[verify] not in session-level map (global/preset/其他域) = ${unknown.length === 0 ? '(none)' : unknown.join(', ')}`)
console.log(`[verify] diff session - planned = ${extra.length === 0 ? '(none)' : extra.join(', ')}`)
if (plan.reason === 'no_capability_selected') {
  console.log('[verify] empty-plan expectation: planned=[]; session entry should exist; global/preset 能力不在本文件内，不能据此判定全关')
}

if (rankFile !== undefined) {
  const raw = readJson(rankFile)
  const items = Array.isArray(raw) ? raw : Array.isArray(raw.items) ? raw.items : []
  const filtered = new Set(items
    .filter((item) => item?.applicable !== false && Number(item?.score ?? 0) >= threshold && typeof item?.name === 'string')
    .map((item) => item.name))
  console.log(`[verify] rank filtered (${filtered.size}, threshold=${threshold}): ${[...filtered].join(', ') || '(empty)'}`)
  const rankMissing = [...filtered].filter((name) => !planned.has(name))
  const planExtra = [...planned].filter((name) => !filtered.has(name))
  console.log(`[verify] diff rank - plan = ${rankMissing.length === 0 ? '(none)' : rankMissing.join(', ')}`)
  console.log(`[verify] diff plan - rank = ${planExtra.length === 0 ? '(none)' : planExtra.join(', ')}`)
}
