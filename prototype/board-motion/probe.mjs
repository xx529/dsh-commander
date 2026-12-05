#!/usr/bin/env node
/**
 * 原型自检：CDP 打开 index.html，通过 window.__boardMotion 驱动，
 * 检查跨列落位、列内排序、快速连点、精简/即时降级、批量轮转、54 卡压测后
 * 是否还有 ghost / 隐藏卡 / 重复节点。
 *
 *   node prototype/board-motion/probe.mjs
 */
import { spawn } from 'node:child_process'

const PORT = Number(process.env.PROBE_PORT ?? 9501)
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const URL_TARGET = new URL('./index.html', import.meta.url).href
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=/tmp/dsh-board-motion-probe-${String(process.pid)}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-gpu',
  '--disable-dev-shm-usage',
  '--no-sandbox',
  '--window-size=1600,1000',
  '--remote-allow-origins=*',
  'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] })

let stderr = ''
chrome.stderr.on('data', chunk => { stderr += String(chunk) })

const fetchJson = async path => (await fetch(`http://127.0.0.1:${PORT}${path}`)).json()

let version
for (let attempt = 0; attempt < 80; attempt += 1) {
  try {
    version = await fetchJson('/json/version')
    break
  } catch {
    await sleep(200)
  }
}
if (version === undefined) {
  console.error('Chrome 未启动')
  console.error(stderr.slice(-1200))
  process.exit(3)
}

const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json()
const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  socket.onopen = resolve
  socket.onerror = reject
})

let sequence = 0
const pending = new Map()
socket.onmessage = message => {
  let data
  try {
    data = JSON.parse(typeof message.data === 'string' ? message.data : String(message.data))
  } catch {
    return
  }
  if (data.id === undefined) return
  const entry = pending.get(data.id)
  if (entry === undefined) return
  pending.delete(data.id)
  entry.resolve(data)
}
const send = (method, params = {}) => new Promise(resolve => {
  const id = ++sequence
  pending.set(id, { resolve })
  socket.send(JSON.stringify({ id, method, params }))
})

await send('Page.enable')
await send('Runtime.enable')
await send('Page.navigate', { url: URL_TARGET })
for (let attempt = 0; attempt < 100; attempt += 1) {
  const result = await send('Runtime.evaluate', {
    expression: "document.documentElement.dataset.ready === 'true'",
    returnByValue: true,
  })
  if (result.result?.result?.value === true) break
  await sleep(100)
}

const script = `(async () => {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
  const m = window.__boardMotion
  const results = []
  const check = (name, ok, detail) => results.push({ name, ok: Boolean(ok), detail: detail === undefined ? '' : String(detail) })
  const snap = () => m.snapshot()

  m.mode('full')
  m.reset()
  await sleep(80)
  const initial = snap()
  check('五列齐全', ['proposed','running','blocked','review','done'].every(id => Array.isArray(initial.columns[id])))
  check('初始 14 卡', initial.cards === 14, initial.cards)
  check('初始列计数', initial.columns.proposed.length === 3 && initial.columns.running.length === 4 && initial.columns.review.length === 3)

  m.move('T-1041', 'review')
  await sleep(650)
  const moved = snap()
  check('跨列落位到待验收', moved.columns.review.includes('T-1041'))
  check('跨列后源列补位', moved.columns.running.length === 3, moved.columns.running.join(','))
  check('跨列后目标列插入', moved.columns.review.length === 4, moved.columns.review.join(','))
  check('跨列后无 ghost / 隐藏卡', moved.ghosts === 0 && moved.hidden.length === 0 && moved.flights.length === 0, JSON.stringify({ ghosts: moved.ghosts, hidden: moved.hidden, flights: moved.flights }))

  m.reset()
  await sleep(80)
  const beforeSort = snap()
  m.toggleRead('T-1038')
  await sleep(550)
  const afterSort = snap()
  const fromIndex = beforeSort.columns.review.indexOf('T-1038')
  const toIndex = afterSort.columns.review.indexOf('T-1038')
  check('列内排序位置变化', fromIndex !== toIndex, fromIndex + ' -> ' + toIndex)
  check('排序后动画清空', afterSort.flips.length === 0, JSON.stringify(afterSort.flips))

  m.reset()
  await sleep(80)
  for (const to of ['review','blocked','done','running','review']) {
    m.move('T-1042', to)
    await sleep(70)
  }
  await sleep(950)
  const rapid = snap()
  check('快速连点最终落位', rapid.columns.review.includes('T-1042'), rapid.columns.review.join(','))
  check('快速连点不堆积', rapid.ghosts === 0 && rapid.hidden.length === 0 && rapid.flights.length === 0, JSON.stringify({ ghosts: rapid.ghosts, hidden: rapid.hidden, flights: rapid.flights }))
  check('同一任务只有一个节点', document.querySelectorAll('[data-task-id="T-1042"]').length === 1)
  check('快速连点触发重定向', (rapid.last?.retargets ?? 0) >= 1, JSON.stringify(rapid.last))

  m.mode('lite')
  m.reset()
  await sleep(80)
  m.move('T-1051', 'review')
  await sleep(350)
  const lite = snap()
  check('精简模式落位', lite.columns.review.includes('T-1051'))
  check('精简模式无飞行 ghost', lite.ghosts === 0 && lite.hidden.length === 0)
  check('精简模式事务标记', lite.last?.mode === 'lite', JSON.stringify(lite.last))

  m.mode('instant')
  m.reset()
  await sleep(80)
  m.move('T-1051', 'blocked')
  const instant = snap()
  check('即时模式立即落位', instant.columns.blocked.includes('T-1051'))
  check('即时模式无动画残留', instant.ghosts === 0 && instant.hidden.length === 0 && instant.flights.length === 0)

  m.mode('full')
  m.reset()
  await sleep(80)
  document.querySelector('[data-demo="add"]').click()
  await sleep(550)
  const added = snap()
  check('新增卡进入待派发末尾', added.cards === 15 && added.columns.proposed.length === 4, JSON.stringify({ cards: added.cards, proposed: added.columns.proposed }))
  check('新增后无退场残留', added.exits === 0 && added.ghosts === 0)
  document.querySelector('[data-demo="remove"]').click()
  await sleep(550)
  const archived = snap()
  check('归档后总数恢复', archived.cards === 14, archived.cards)
  check('归档后补位完成', archived.exits === 0 && archived.ghosts === 0 && archived.hidden.length === 0, JSON.stringify({ exits: archived.exits, ghosts: archived.ghosts, hidden: archived.hidden }))

  m.reset()
  await sleep(80)
  document.querySelector('[data-task-id="T-1051"] [data-to="running"]').click()
  await sleep(600)
  const clicked = snap()
  check('卡片按钮可切列', clicked.columns.running.includes('T-1051') && clicked.columns.proposed.includes('T-1051') === false)

  m.mode('full')
  m.reset()
  await sleep(80)
  m.rotate()
  await sleep(1500)
  const rotated = snap()
  check('批量轮转无残留', rotated.ghosts === 0 && rotated.hidden.length === 0 && rotated.flights.length === 0, JSON.stringify({ ghosts: rotated.ghosts, hidden: rotated.hidden, flights: rotated.flights }))
  check('批量轮转总数不变', rotated.cards === 14, rotated.cards)

  m.stress()
  await sleep(120)
  const stressed = snap()
  check('压测后 54 卡', stressed.cards === 54, stressed.cards)
  m.shuffle()
  await sleep(3600)
  const shuffled = snap()
  check('54 卡打乱后无残留', shuffled.ghosts === 0 && shuffled.hidden.length === 0 && shuffled.flights.length === 0, JSON.stringify({ ghosts: shuffled.ghosts, hidden: shuffled.hidden, flights: shuffled.flights }))
  check('54 卡打乱后总数不变', shuffled.cards === 54, shuffled.cards)

  return { ok: results.every(item => item.ok), results }
})()`

const evaluation = await send('Runtime.evaluate', {
  expression: script,
  awaitPromise: true,
  returnByValue: true,
})

if (evaluation.result?.exceptionDetails !== undefined) {
  console.error(JSON.stringify(evaluation.result.exceptionDetails, null, 2))
  socket.close()
  chrome.kill('SIGKILL')
  process.exit(4)
}

const payload = evaluation.result?.result?.value
if (payload === undefined) {
  console.error('no probe payload', JSON.stringify(evaluation).slice(0, 1200))
  socket.close()
  chrome.kill('SIGKILL')
  process.exit(5)
}

let failed = 0
for (const item of payload.results) {
  if (!item.ok) failed += 1
  console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}${item.detail === '' ? '' : `  (${item.detail})`}`)
}
console.log(`\n${payload.ok ? 'ALL PASS' : `${String(failed)} FAILED`} · ${String(payload.results.length)} checks`)

socket.close()
chrome.kill('SIGTERM')
await sleep(150)
try { chrome.kill('SIGKILL') } catch { /* noop */ }
process.exit(payload.ok ? 0 : 1)
