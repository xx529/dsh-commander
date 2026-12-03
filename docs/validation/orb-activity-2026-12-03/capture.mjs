#!/usr/bin/env node
/**
 * 生成「卫星环绕」方案预览的静态图 + 短动图。
 *
 * 用法：
 *   node docs/validation/orb-activity-2026-12-03/capture.mjs
 *
 * 依赖：Google Chrome（无头）、ffmpeg。只读本地预览页，产物写到同目录
 * shots/、gifs/、frames/。用于方案比较，不接触 live DSH。
 */
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const PAGE = new URL('./index.html', import.meta.url)
const OUT_SHOTS = join(HERE, 'shots')
const OUT_GIFS = join(HERE, 'gifs')
const OUT_FRAMES = join(HERE, 'frames')
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const PORT = Number(process.env.CDP_PORT ?? '9455')
const FPS = 12
const FRAMES = 28
const SCALE = 4

for (const dir of [OUT_SHOTS, OUT_GIFS, OUT_FRAMES]) {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${mkdtempSync(join(tmpdir(), 'orb-preview-chrome-'))}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--allow-file-access-from-files', '--no-sandbox', '--disable-dev-shm-usage',
  '--disable-breakpad', '--disable-crash-reporter', '--remote-allow-origins=*',
  '--window-size=1440,1700', 'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] })

let chromeError = ''
chrome.stderr.on('data', chunk => { chromeError += String(chunk) })

const fetchJson = async path => (await fetch(`http://127.0.0.1:${PORT}${path}`)).json()

let target
for (let attempt = 0; attempt < 80; attempt += 1) {
  try {
    const response = await fetch(
      `http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(PAGE.href + '?capture=1')}`,
      { method: 'PUT' },
    )
    if (response.ok) {
      target = await response.json()
      break
    }
  } catch {
    // Chrome 还在启动
  }
  await sleep(250)
}
if (target === undefined) {
  console.error('Chrome 未启动或无法创建页面')
  console.error(chromeError.slice(-3000))
  chrome.kill('SIGKILL')
  process.exit(2)
}

const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })

let idSeq = 0
const pending = new Map()
ws.onmessage = message => {
  let data
  try { data = JSON.parse(String(message.data)) } catch { return }
  if (data.id === undefined) return
  const entry = pending.get(data.id)
  if (entry === undefined) return
  pending.delete(data.id)
  if (data.error !== undefined) entry.reject(new Error(JSON.stringify(data.error)))
  else entry.resolve(data.result)
}

function send(method, params = {}) {
  idSeq += 1
  const id = idSeq
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  })
  if (result.exceptionDetails !== undefined) {
    throw new Error(result.exceptionDetails.text ?? 'evaluate failed')
  }
  return result.result.value
}

async function waitReady() {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const ok = await evaluate('typeof window.__orbPreview === "object"')
      if (ok === true) return
    } catch {
      // 页面仍在加载
    }
    await sleep(120)
  }
  throw new Error('预览页 API 未就绪')
}

await send('Page.enable')
await send('Runtime.enable')
await send('Emulation.setDeviceMetricsOverride', {
  width: 1440, height: 1700, deviceScaleFactor: 1, mobile: false,
})
await waitReady()

const schemes = await evaluate('window.__orbPreview.schemes')
console.log(`schemes: ${schemes.map(s => s.id).join(', ')}`)

const framesFor = new Map()

async function captureRect(rect, path, beyondViewport = false) {
  const shot = await send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: beyondViewport,
    clip: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, scale: 1 },
  })
  writeFileSync(path, Buffer.from(shot.data, 'base64'))
}

async function captureStage(id, path) {
  const rect = await evaluate(`window.__orbPreview.stageRect(${JSON.stringify(id)})`)
  await captureRect(rect, path, false)
}

async function captureDensity(path) {
  const rect = await evaluate('window.__orbPreview.densityRect()')
  await captureRect(rect, path, true)
}

// 1) 每个方案：静态图 + 一整圈慢放的短动图。
for (const scheme of schemes) {
  const period = scheme.primaryPeriod
  const staticTime = period * 0.36
  await evaluate(`window.__orbPreview.setTime(${staticTime})`)
  await captureStage(scheme.id, join(OUT_SHOTS, `scheme-${scheme.id}.png`))

  for (let index = 0; index < FRAMES; index += 1) {
    const time = (index / FRAMES) * period
    await evaluate(`window.__orbPreview.setTime(${time})`)
    const framePath = join(OUT_FRAMES, `${scheme.id}-${String(index).padStart(3, '0')}.png`)
    await captureStage(scheme.id, framePath)
  }

  const gifPath = join(OUT_GIFS, `scheme-${scheme.id}.gif`)
  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-framerate', String(FPS),
    '-i', join(OUT_FRAMES, `${scheme.id}-%03d.png`),
    '-vf', 'scale=304:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=160[p];[s1][p]paletteuse=dither=sierra2_4a',
    '-loop', '0',
    gifPath,
  ], { stdio: 'inherit' })
  console.log(`wrote ${scheme.id}: shots/scheme-${scheme.id}.png + gifs/scheme-${scheme.id}.gif`)

  if (scheme.id === 'f') {
    for (const count of [1, 2, 5]) {
      await evaluate(`window.__orbPreview.setCount("f", ${count}, true)`)
      await evaluate(`window.__orbPreview.setTime(${staticTime})`)
      await captureStage('f', join(OUT_SHOTS, `scheme-f-${count}.png`))
    }
    await evaluate('window.__orbPreview.setCount("f", 3, true)')
    await evaluate(`window.__orbPreview.setTime(${staticTime})`)
    await captureDensity(join(OUT_SHOTS, 'scheme-f-counts.png'))
  }
}

// 2) 页面总览（深色 / 浅色）：冻结在同一时刻，便于并排看。
await evaluate(`window.__orbPreview.setTime(2.4); window.__orbPreview.paintAll(2.4)`)
const metrics = await send('Page.getLayoutMetrics')
const contentHeight = Math.ceil(metrics.cssContentSize.height)
const overview = await send('Page.captureScreenshot', {
  format: 'png',
  captureBeyondViewport: true,
  clip: { x: 0, y: 0, width: 1440, height: contentHeight, scale: 1 },
})
writeFileSync(join(OUT_SHOTS, 'overview-dark.png'), Buffer.from(overview.data, 'base64'))

await evaluate('window.__orbPreview.setBackground("light"); window.__orbPreview.paintAll(2.4)')
const light = await send('Page.captureScreenshot', {
  format: 'png',
  captureBeyondViewport: true,
  clip: { x: 0, y: 0, width: 1440, height: contentHeight, scale: 1 },
})
writeFileSync(join(OUT_SHOTS, 'overview-light.png'), Buffer.from(light.data, 'base64'))

console.log(`wrote overview: ${contentHeight}px tall`)
console.log('done')

ws.close()
chrome.kill('SIGTERM')
await sleep(300)
try { chrome.kill('SIGKILL') } catch { /* already gone */ }
process.exit(0)
