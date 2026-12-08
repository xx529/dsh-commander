#!/usr/bin/env node
/**
 * A2 生产渲染截图：加载 tests/artifacts/board-a2/*.html（真实 lib/client.js 的
 * 静态渲染结果 + 真实 STYLES/WINDOW_STYLES），用无头 Chrome 强制深色主题截图。
 *
 * 用法：
 *   node tools/dev/board-a2-prod-shot.mjs --html <file.html> --out <png> [--width 1440] [--height 900] [--full 1]
 * 只读：只读本地 HTML、只写 --out；Chrome 使用临时 user-data-dir，结束即关闭。
 */
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { join, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'

const argOf = (flag, fallback) => {
  const i = process.argv.indexOf(flag)
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback
}
const htmlPath = argOf('--html')
const outPath = argOf('--out', '/tmp/board-a2.png')
const width = Number(argOf('--width', '1440'))
const height = Number(argOf('--height', '900'))
const full = argOf('--full', '0') === '1'
const dark = argOf('--dark', '1') === '1'
const port = Number(argOf('--port', '9450'))
const chromePath = argOf('--chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
if (htmlPath === undefined) throw new Error('usage: --html <html> --out <png>')
mkdirSync(dirname(outPath), { recursive: true })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const chrome = spawn(chromePath, [
  '--headless=new', `--remote-debugging-port=${String(port)}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'dshc-a2-shot-'))}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  `--window-size=${String(width)},${String(height)}`, '--remote-allow-origins=*',
  '--no-sandbox', '--disable-dev-shm-usage', '--disable-breakpad', '--disable-crash-reporter',
  'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] })
let chromeStderr = ''
chrome.stderr.on('data', chunk => { chromeStderr += String(chunk) })

try {
  let version
  for (let i = 0; i < 80; i += 1) {
    try { version = await (await fetch(`http://127.0.0.1:${String(port)}/json/version`)).json(); break } catch { await sleep(250) }
  }
  if (version === undefined) throw new Error(`chrome did not start: ${chromeStderr.slice(-1000)}`)
  const target = await (await fetch(`http://127.0.0.1:${String(port)}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })).json()
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  let seq = 0
  const pending = new Map()
  ws.onmessage = message => {
    const data = JSON.parse(String(message.data))
    const waiter = pending.get(data.id)
    if (waiter !== undefined) { pending.delete(data.id); waiter(data) }
  }
  const send = (method, params = {}) => new Promise(resolve => {
    const id = ++seq
    pending.set(id, resolve)
    ws.send(JSON.stringify({ id, method, params }))
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); resolve({ error: { message: `timeout ${method}` } }) } }, 20000)
  })
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] })
  await send('Page.navigate', { url: pathToFileURL(htmlPath).href })
  await sleep(1200)
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.result?.exceptionDetails !== undefined) throw new Error(result.result.exceptionDetails.text)
    return result.result?.result?.value
  }
  const metrics = await send('Page.getLayoutMetrics')
  const content = metrics.result?.cssContentSize ?? { width, height }
  const shotHeight = full ? Math.max(height, Math.ceil(content.height)) : height
  const shot = await send('Page.captureScreenshot', {
    format: 'png', captureBeyondViewport: full,
    clip: { x: 0, y: 0, width, height: shotHeight, scale: 1 },
  })
  if (shot.result?.data === undefined) throw new Error('screenshot failed')
  const { writeFileSync } = await import('node:fs')
  writeFileSync(outPath, Buffer.from(shot.result.data, 'base64'))
  console.log(`${outPath} ${width}x${shotHeight}`)
  const info = await evaluate(`(() => {
    const cards = [...document.querySelectorAll('.dshc-board-card')];
    const statuses = [...document.querySelectorAll('.dshc-board-card-identity-status')];
    const heights = cards.map(card => Math.round(card.getBoundingClientRect().height * 10) / 10);
    const columns = [...document.querySelectorAll('.dshc-board-column-body')].map(body => ({ client: body.clientHeight, scroll: body.scrollHeight }));
    const rects = {};
    for (const card of cards) {
      const r = card.getBoundingClientRect();
      rects[card.dataset.taskId ?? ''] = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    }
    return {
      cards: cards.length,
      rows: document.querySelectorAll('.dshc-board-card-identity-row').length,
      statuses: statuses.length,
      minHeight: Math.min(...heights),
      maxHeight: Math.max(...heights),
      avgHeight: Math.round(heights.reduce((sum, value) => sum + value, 0) / heights.length * 10) / 10,
      columns,
      rects,
      bodyHeight: document.body.scrollHeight,
    }
  })()`)
  console.log(JSON.stringify(info))
  ws.close()
} finally {
  chrome.kill('SIGTERM')
  await sleep(200)
  try { chrome.kill('SIGKILL') } catch { /* noop */ }
}
