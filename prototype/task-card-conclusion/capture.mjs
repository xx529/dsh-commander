#!/usr/bin/env node
/**
 * 批量生成评审截图（无头 Chrome + CDP，一次性原型工具）。
 * 只读取本目录的静态原型，不访问 live profile / 不写生产数据。
 * 用法：node capture.mjs [--only A-dark,A-drawer]
 */
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const OUT_DIR = join(HERE, 'shots')
const PORT = 9581
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const USER_DATA = '/tmp/dsh-commander-conclusion-capture'
const WIDTH = 1440
const HEIGHT = 960
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const onlyArg = process.argv.indexOf('--only')
const ONLY = onlyArg >= 0 && process.argv[onlyArg + 1]
  ? new Set(String(process.argv[onlyArg + 1]).split(',').map((s) => s.trim()).filter(Boolean))
  : null

mkdirSync(OUT_DIR, { recursive: true })

const base = 'file://' + join(HERE, 'index.html')
const Q = (q) => base + '?' + q

// after: 在导航完成、__protoReady=true 之后执行的表达式（字符串）。
const scrollReviewTo = (taskId) => `(() => {
  const el = document.querySelector('.tc-card[data-task="${taskId}"]')
  const body = document.querySelector('.column[data-column="review"] .column-body')
  if (!el || !body) return false
  const top = el.offsetTop - body.offsetTop - 6
  body.scrollTop = Math.max(0, top)
  return true
})()`

const SHOTS = [
  { file: 'C-dark', q: 'theme=dark&width=252&mode=structured&viewport=desktop' },
  { file: 'C-light', q: 'theme=light&width=252&mode=structured&viewport=desktop' },
  { file: 'C-w220', q: 'theme=dark&width=220&mode=structured&viewport=desktop' },
  { file: 'C-w196', q: 'theme=dark&width=196&mode=structured&viewport=desktop' },
  { file: 'C-w164', q: 'theme=dark&width=164&mode=structured&viewport=desktop' },
  { file: 'C-light-w220', q: 'theme=light&width=220&mode=structured&viewport=desktop' },
  { file: 'C-light-w196', q: 'theme=light&width=196&mode=structured&viewport=desktop' },
  { file: 'C-light-w164', q: 'theme=light&width=164&mode=structured&viewport=desktop' },
  { file: 'C-mobile', q: 'theme=dark&width=252&mode=structured&viewport=narrow' },
  { file: 'C-light-mobile', q: 'theme=light&width=252&mode=structured&viewport=narrow' },
  { file: 'C-five-w252', q: 'theme=dark&width=252&mode=structured&viewport=desktop', after: scrollReviewTo('task_my1kwpak58cfd5') },
  { file: 'C-five-w220', q: 'theme=dark&width=220&mode=structured&viewport=desktop', after: scrollReviewTo('task_my1kwpak58cfd5') },
  { file: 'C-five-w196', q: 'theme=dark&width=196&mode=structured&viewport=desktop', after: scrollReviewTo('task_my1kwpak58cfd5') },
  { file: 'C-five-w164', q: 'theme=dark&width=164&mode=structured&viewport=desktop', after: scrollReviewTo('task_my1kwpak58cfd5') },
  { file: 'C-boundary-top', q: 'theme=dark&width=252&mode=structured&viewport=desktop&boundary=1', after: scrollReviewTo('synthetic-pending') },
  { file: 'C-boundary-bottom', q: 'theme=dark&width=252&mode=structured&viewport=desktop&boundary=1', after: scrollReviewTo('synthetic-long') },
  { file: 'C-boundary-w164', q: 'theme=dark&width=164&mode=structured&viewport=desktop&boundary=1', after: scrollReviewTo('synthetic-long') },
  { file: 'C-tooltip', q: 'theme=dark&width=252&mode=structured&viewport=desktop', after: `(() => { const c=document.querySelector('.tc-card[data-task="task_my1kwpqu8c32bd"] .tc-flags .rc-verdict'); if(c) c.dispatchEvent(new PointerEvent('pointerover',{bubbles:true})); return true })()` },
  { file: 'C-drawer-tag', q: 'theme=dark&width=252&mode=structured&viewport=desktop', after: `(() => { const c=document.querySelector('.tc-card[data-task="task_my1kwpqu8c32bd"] .rc-kw-chip'); if(c) c.click(); return true })()` },
  { file: 'C-light-drawer', q: 'theme=light&width=252&mode=structured&viewport=desktop', after: `(() => { const c=document.querySelectorAll('.tc-card[data-task="task_my1kwpak58cfd5"] .rc-kw-chip')[1]; if(c) c.click(); return true })()` },
  { file: 'detail-mode', q: 'theme=dark&width=252&mode=detail&viewport=desktop' },
  { file: 'snapshot-mode', q: 'theme=dark&width=252&mode=snapshot&viewport=desktop' },
  { file: 'detail-mode-w164', q: 'theme=dark&width=164&mode=detail&viewport=desktop' }
]

const todo = SHOTS.filter((s) => !ONLY || ONLY.has(s.file))
if (todo.length === 0) { console.error('no matching shots'); process.exit(2) }

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${USER_DATA}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--no-sandbox', '--disable-dev-shm-usage', '--disable-breakpad', '--disable-crash-reporter',
  `--window-size=${WIDTH},${HEIGHT}`, '--remote-allow-origins=*', 'about:blank'
], { stdio: ['ignore', 'pipe', 'pipe'] })
let stderr = ''
chrome.stderr.on('data', (chunk) => { stderr += String(chunk) })

let target
for (let i = 0; i < 100; i += 1) {
  try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) break } catch { /* retry */ }
  await sleep(200)
}
for (let i = 0; i < 40; i += 1) {
  try { const r = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }); if (r.ok) { target = await r.json(); break } } catch { /* retry */ }
  await sleep(200)
}
if (!target?.webSocketDebuggerUrl) { console.error(stderr.slice(-2000)); chrome.kill('SIGKILL'); process.exit(2) }

const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
let seq = 0
const pending = new Map()
const pageErrors = []
let loadWaiters = []
ws.onmessage = (message) => {
  let data
  try { data = JSON.parse(typeof message.data === 'string' ? message.data : String(message.data)) } catch { return }
  if (data.id !== undefined) {
    const entry = pending.get(data.id)
    if (entry) { pending.delete(data.id); entry(data) }
    return
  }
  if (data.method === 'Page.loadEventFired') {
    const w = loadWaiters; loadWaiters = []; w.forEach((fn) => fn())
  }
  if (data.method === 'Runtime.exceptionThrown') pageErrors.push(String(data.params?.exceptionDetails?.text || 'exception'))
  if (data.method === 'Runtime.consoleAPICalled' && data.params?.type === 'error') {
    pageErrors.push(data.params.args.map((arg) => String(arg.value ?? arg.description ?? '')).join(' '))
  }
}
const send = (method, params = {}) => new Promise((resolve) => {
  const id = ++seq
  pending.set(id, resolve)
  ws.send(JSON.stringify({ id, method, params }))
})
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.result?.exceptionDetails) {
    throw new Error('evaluate failed: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 500))
  }
  return r.result?.result?.value
}

await send('Page.enable')
await send('Runtime.enable')
await send('Emulation.setDeviceMetricsOverride', {
  width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false,
  screenWidth: WIDTH, screenHeight: HEIGHT
})

let ok = 0
const layout = {}
for (const shot of todo) {
  const loaded = new Promise((resolve) => loadWaiters.push(resolve))
  await send('Page.navigate', { url: Q(shot.q) })
  await Promise.race([loaded, sleep(4000)])
  for (let i = 0; i < 80; i += 1) {
    try { if (await ev('window.__protoReady === true')) break } catch { /* navigation in progress */ }
    await sleep(70)
  }
  await sleep(220)
  if (shot.after) { await ev(shot.after); await sleep(260) }
  layout[shot.file] = await ev(`(() => {
    const round=(n)=>Math.round(n*10)/10
    const col=document.querySelector('.column[data-column="review"]')
    const cr=col?col.getBoundingClientRect():null
    const cards=[...document.querySelectorAll('.tc-card[data-kind="review"]')].map(c=>{ const chips=[...c.querySelectorAll('.rc-kw-chip')]; return { h:round(c.getBoundingClientRect().height), chips:chips.length, rows:new Set(chips.map(x=>Math.round(x.getBoundingClientRect().top))).size } })
    return { col: cr ? [Math.round(cr.left), Math.round(cr.top), Math.round(cr.right), Math.round(cr.bottom)] : null, cards }
  })()`)
  const sf = await send('Page.captureScreenshot', { format: 'png' })
  if (!sf.result?.data) { console.error('capture failed for', shot.file); continue }
  writeFileSync(join(OUT_DIR, shot.file + '.png'), Buffer.from(sf.result.data, 'base64'))
  console.log('wrote shots/' + shot.file + '.png')
  ok += 1
}
writeFileSync(join(OUT_DIR, 'layout.json'), JSON.stringify(layout, null, 2) + '\n')
console.log(`captured ${ok}/${todo.length}`)
if (pageErrors.length) console.log('PAGE ERRORS:', pageErrors.slice(0, 10).join(' | '))
ws.close()
chrome.kill('SIGTERM')
await sleep(120)
try { chrome.kill('SIGKILL') } catch { /* noop */ }
