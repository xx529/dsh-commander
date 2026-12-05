#!/usr/bin/env node
/**
 * 原型截图：CDP 控制无头 Chrome，固定 CSS 视口，截图前等待页面里的
 * `data-capture-ready="true"`。原型在 capture 模式下会把所有 WAAPI 动画
 * 暂停到指定时间点，因此截图是确定的关键帧，不是碰运气截到的中间态。
 *
 * 用法：
 *   node prototype/board-motion/shot.mjs \
 *     --url 'file:///…/index.html?capture=mid' --out prototype/board-motion/shots/02-mid.png
 */
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const argOf = (flag, fallback) => {
  const index = process.argv.indexOf(flag)
  return index >= 0 && process.argv[index + 1] !== undefined ? process.argv[index + 1] : fallback
}

const URL_TARGET = argOf('--url')
const OUT = argOf('--out', 'shots/shot.png')
const WIDTH = Number(argOf('--width', '1600'))
const HEIGHT = Number(argOf('--height', '1000'))
const SCALE = Number(argOf('--scale', '1.5'))
const PORT = Number(argOf('--port', String(9450 + Math.floor(Math.random() * 40))))
const USER_DATA = argOf('--user-data-dir', `/tmp/dsh-board-motion-shot-${String(process.pid)}`)
const CHROME = argOf('--chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')

if (URL_TARGET === undefined) {
  console.error('usage: node shot.mjs --url <url> --out <png> [--width 1600] [--height 1000]')
  process.exit(2)
}

mkdirSync(dirname(OUT), { recursive: true })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${USER_DATA}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-gpu',
  '--hide-scrollbars',
  '--no-sandbox',
  '--disable-dev-shm-usage',
  '--disable-breakpad',
  '--disable-crash-reporter',
  `--window-size=${WIDTH},${HEIGHT}`,
  '--remote-allow-origins=*',
  'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] })

let stderr = ''
chrome.stderr.on('data', chunk => { stderr += String(chunk) })

const fetchJson = async path => {
  const response = await fetch(`http://127.0.0.1:${PORT}${path}`)
  return response.json()
}

let version
for (let attempt = 0; attempt < 80; attempt += 1) {
  try {
    version = await fetchJson('/json/version')
    break
  } catch {
    await sleep(250)
  }
}
if (version === undefined) {
  console.error(stderr.slice(-2000))
  chrome.kill('SIGKILL')
  process.exit(3)
}

let target
for (let attempt = 0; attempt < 40; attempt += 1) {
  try {
    const response = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })
    if (response.ok) {
      target = await response.json()
      break
    }
  } catch {
    /* retry */
  }
  await sleep(250)
}
if (target?.webSocketDebuggerUrl === undefined) {
  console.error('cannot create page target')
  console.error(stderr.slice(-2000))
  chrome.kill('SIGKILL')
  process.exit(3)
}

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
await send('Emulation.setDeviceMetricsOverride', {
  width: WIDTH,
  height: HEIGHT,
  deviceScaleFactor: SCALE,
  mobile: false,
  screenWidth: WIDTH,
  screenHeight: HEIGHT,
})
await send('Page.navigate', { url: URL_TARGET })

let ready = false
for (let attempt = 0; attempt < 120; attempt += 1) {
  const result = await send('Runtime.evaluate', {
    expression: "document.documentElement.dataset.captureReady === 'true'",
    returnByValue: true,
  })
  if (result.result?.result?.value === true) {
    ready = true
    break
  }
  await sleep(100)
}
if (!ready) {
  const state = await send('Runtime.evaluate', {
    expression: 'document.documentElement.dataset.ready + " / " + document.documentElement.dataset.captureReady',
    returnByValue: true,
  })
  console.error('capture never became ready', JSON.stringify(state.result?.result?.value))
  console.error(stderr.slice(-1000))
  socket.close()
  chrome.kill('SIGKILL')
  process.exit(4)
}

await sleep(250)
const shot = await send('Page.captureScreenshot', {
  format: 'png',
  fromSurface: true,
  clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT, scale: 1 },
})
if (shot.result?.data === undefined) {
  console.error('screenshot failed', JSON.stringify(shot).slice(0, 800))
  socket.close()
  chrome.kill('SIGKILL')
  process.exit(5)
}
writeFileSync(OUT, Buffer.from(shot.result.data, 'base64'))
console.log(`${OUT} ${WIDTH * SCALE}x${HEIGHT * SCALE} (css ${WIDTH}x${HEIGHT})`)

socket.close()
chrome.kill('SIGTERM')
await sleep(200)
try { chrome.kill('SIGKILL') } catch { /* noop */ }
