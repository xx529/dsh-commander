#!/usr/bin/env node
/**
 * 任务卡多关系原型截图：CDP 控制无头 Chrome，固定 CSS 视口。
 *
 * 用法：
 *   node shot.mjs --url 'file:///…/index.html?variant=A&state=triple' --out shots/A-hover.png
 *   node shot.mjs --url '…&lab=1' --out shots/lab-A.png --width 1500 --height 1080 --full 1
 */
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const argOf = (flag, fallback) => {
  const i = process.argv.indexOf(flag)
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback
}
const URL_TARGET = argOf('--url')
const OUT = argOf('--out', 'shots/shot.png')
const WIDTH = Number(argOf('--width', '1440'))
const HEIGHT = Number(argOf('--height', '900'))
const SCALE = Number(argOf('--scale', '2'))
const FULL = argOf('--full', '0') === '1'
const DELAY = Number(argOf('--delay', '900'))
const HOVER = argOf('--hover', '')
const TIP = argOf('--tip', '')
const TIPKIND = argOf('--tipkind', 'session')
const PORT = Number(argOf('--port', '9461'))
const USER_DATA = argOf('--user-data-dir', '/tmp/dsh-commander-board-card-identity-shot')
const CHROME = argOf('--chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
if (URL_TARGET === undefined) {
  console.error('usage: node shot.mjs --url <url> --out <png> [--width 1440] [--height 900] [--full 1]')
  process.exit(2)
}
mkdirSync(dirname(OUT), { recursive: true })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${USER_DATA}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--no-sandbox', '--disable-dev-shm-usage', '--disable-breakpad', '--disable-crash-reporter',
  `--window-size=${WIDTH},${HEIGHT}`, '--remote-allow-origins=*', 'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] })
let stderr = ''
chrome.stderr.on('data', (chunk) => { stderr += String(chunk) })

const fetchJson = async (path) => {
  const response = await fetch(`http://127.0.0.1:${PORT}${path}`)
  return response.json()
}
let version
for (let i = 0; i < 80; i += 1) {
  try { version = await fetchJson('/json/version'); break } catch { await sleep(250) }
}
if (version === undefined) {
  console.error(stderr.slice(-2000))
  chrome.kill('SIGKILL')
  process.exit(3)
}

let target
for (let i = 0; i < 40; i += 1) {
  try {
    const response = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })
    if (response.ok) { target = await response.json(); break }
  } catch { /* retry */ }
  await sleep(250)
}
if (target?.webSocketDebuggerUrl === undefined) {
  console.error('cannot create page target')
  console.error(stderr.slice(-2000))
  chrome.kill('SIGKILL')
  process.exit(3)
}

const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
let seq = 0
const pending = new Map()
ws.onmessage = (message) => {
  let data
  try { data = JSON.parse(typeof message.data === 'string' ? message.data : String(message.data)) } catch { return }
  if (data.id !== undefined) {
    const entry = pending.get(data.id)
    if (entry !== undefined) { pending.delete(data.id); entry.resolve(data) }
  }
}
const send = (method, params = {}) => new Promise((resolve) => {
  const id = ++seq
  pending.set(id, { resolve })
  ws.send(JSON.stringify({ id, method, params }))
})

await send('Page.enable')
await send('Runtime.enable')
await send('Emulation.setDeviceMetricsOverride', {
  width: WIDTH, height: HEIGHT, deviceScaleFactor: SCALE, mobile: false,
  screenWidth: WIDTH, screenHeight: HEIGHT,
})
await send('Page.navigate', { url: URL_TARGET })
await sleep(DELAY)

// 等首帧就绪（多等 2 帧，保证 edge/浮层定位已经跑完）。
for (let i = 0; i < 20; i += 1) {
  const result = await send('Runtime.evaluate', { expression: 'window.__protoReady === true', returnByValue: true })
  if (result.result?.result?.value === true) break
  await sleep(120)
}
await send('Runtime.evaluate', { expression: 'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))', awaitPromise: true })
await sleep(250)

// 可选：把真实鼠标移到指定卡 / 卡内会话签上，截取 hover 与 tooltip 态。
const pointOf = async (expression) => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true })
  return result.result?.result?.value
}
if (HOVER !== '') {
  const point = await pointOf(`(() => { const el = document.querySelector('[data-task="${HOVER}"]'); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 26 } })()`)
  if (point !== null && point !== undefined) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y })
    await sleep(320)
  }
}
if (TIP !== '') {
  const point = await pointOf(`(() => { const el = document.querySelector('[data-task="${TIP}"] [data-tip="${TIPKIND}"]'); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
  if (point !== null && point !== undefined) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y })
    await sleep(320)
  }
}

const metrics = await send('Page.getLayoutMetrics')
const content = metrics.result?.cssContentSize ?? { width: WIDTH, height: HEIGHT }
const height = FULL ? Math.max(HEIGHT, Math.ceil(content.height)) : HEIGHT
const shot = await send('Page.captureScreenshot', {
  format: 'png',
  captureBeyondViewport: FULL,
  clip: { x: 0, y: 0, width: WIDTH, height, scale: 1 },
})
if (shot.result?.data === undefined) {
  console.error('screenshot failed', JSON.stringify(shot).slice(0, 500))
  ws.close()
  chrome.kill('SIGKILL')
  process.exit(4)
}
writeFileSync(OUT, Buffer.from(shot.result.data, 'base64'))
console.log(`${OUT} ${WIDTH * SCALE}x${height * SCALE} (css ${WIDTH}x${height})`)
ws.close()
chrome.kill('SIGTERM')
await sleep(200)
try { chrome.kill('SIGKILL') } catch { /* noop */ }
