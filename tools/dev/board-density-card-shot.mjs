#!/usr/bin/env node
/**
 * 单卡密度截图 / 几何探针：加载看板 HTML（真实 lib/client.js 快照 + 真实 CSS），
 * 可选把鼠标移到某张卡上触发 hover，再截全板或卡片特写。
 *
 * 用法：
 *   node tools/dev/board-density-card-shot.mjs --html <html> --out <png> \
 *     [--width 1440] [--height 900] [--task task_id] [--clip 1] [--scale 3] [--dark 1]
 *
 * 只读：只读本地 HTML、只写 --out；Chrome 使用临时 user-data-dir，结束即关闭。
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { join, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'

const argOf = (flag, fallback) => {
  const i = process.argv.indexOf(flag)
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback
}
const htmlPath = argOf('--html')
const outPath = argOf('--out', '/tmp/dshc-density-card.png')
const width = Number(argOf('--width', '1440'))
const height = Number(argOf('--height', '900'))
const taskId = argOf('--task')
const clipCard = argOf('--clip', '0') === '1'
const scale = Number(argOf('--scale', '3'))
const dark = argOf('--dark', '1') === '1'
const port = Number(argOf('--port', '9490'))
const chromePath = argOf('--chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
if (htmlPath === undefined) throw new Error('usage: --html <html> --out <png>')
mkdirSync(dirname(outPath), { recursive: true })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

const chrome = spawn(chromePath, [
  '--headless=new', `--remote-debugging-port=${String(port)}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'dshc-density-shot-'))}`,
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
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.result?.exceptionDetails !== undefined) throw new Error(result.result.exceptionDetails.text)
    return result.result?.result?.value
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] })
  await send('Page.navigate', { url: pathToFileURL(htmlPath).href })
  await sleep(900)
  await evaluate('document.fonts.ready.then(() => true)')

  const readState = () => evaluate(`(() => {
    const card = ${taskId === undefined ? 'document.querySelector(".dshc-board-card")' : `document.querySelector('.dshc-board-card[data-task-id="${taskId}"]')`};
    if (card === null) throw new Error('card not found');
    const rect = card.getBoundingClientRect();
    const button = card.querySelector('[data-action="toggle-density"]');
    const actions = card.querySelector('.dshc-board-card-actions');
    const floating = card.querySelector('.dshc-board-card-density-toggle');
    const mixed = document.querySelector('.dshc-board-density-mixed');
    const group = document.querySelector('.dshc-board-density');
    return {
      task: card.dataset.taskId,
      density: card.dataset.density,
      rawDensity: document.querySelector('.dshc-board')?.getAttribute('data-density'),
      card: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      button: button === null ? null : {
        action: button.getAttribute('data-action'),
        target: button.getAttribute('data-target-density'),
        label: button.getAttribute('aria-label'),
        rect: (() => { const r = button.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })(),
        opacity: getComputedStyle(button).opacity,
        pointerEvents: getComputedStyle(button).pointerEvents,
      },
      actions: actions === null ? null : { opacity: getComputedStyle(actions).opacity, count: actions.querySelectorAll('button').length },
      floating: floating === null ? null : { opacity: getComputedStyle(floating).opacity, pointerEvents: getComputedStyle(floating).pointerEvents },
      mixed: mixed === null ? null : { text: mixed.textContent.trim(), overrides: mixed.closest('.dshc-board-density-wrap')?.dataset.overrides },
      group: group === null ? null : { mixed: group.dataset.mixed },
    };
  })()`)

  let state = await readState()
  if (taskId !== undefined) {
    const center = { x: state.card.x + state.card.width / 2, y: state.card.y + state.card.height / 2 }
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: center.x, y: center.y, button: 'none' })
    await sleep(500)
    state = await readState()
  }

  const capture = async clip => {
    const params = { format: 'png', captureBeyondViewport: false }
    if (clip !== undefined) params.clip = clip
    const shot = await send('Page.captureScreenshot', params)
    if (typeof shot.result?.data !== 'string') throw new Error('screenshot failed')
    writeFileSync(outPath, Buffer.from(shot.result.data, 'base64'))
  }
  if (clipCard) {
    const margin = 18
    const x = Math.max(0, state.card.x - margin)
    const y = Math.max(0, state.card.y - margin)
    const clip = {
      x, y,
      width: Math.min(width - x, state.card.width + margin * 2),
      height: Math.min(height - y, state.card.height + margin * 2),
      scale,
    }
    await capture(clip)
    console.log(`${outPath} ${Math.round(clip.width * scale)}x${Math.round(clip.height * scale)}`)
  } else {
    await capture()
    console.log(`${outPath} ${width}x${height}`)
  }
  console.log(JSON.stringify({ chrome: version.Browser, html: htmlPath, task: taskId ?? null, state }, null, 2))
  ws.close()
} finally {
  chrome.kill('SIGTERM')
  await sleep(300)
  try { chrome.kill('SIGKILL') } catch { /* noop */ }
}
