#!/usr/bin/env node
/**
 * 交互探针：用 CDP 真实鼠标移动验证 hover / tooltip / Esc / 卡片信息。
 * 用法：node probe.mjs
 */
import { spawn } from 'node:child_process'

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const PORT = 9462
const variantArg = process.argv.includes('--variant') ? (process.argv[process.argv.indexOf('--variant') + 1] ?? 'A') : 'A'
const URL_TARGET = new URL(`./index.html?variant=${variantArg}&state=rest`, import.meta.url).href
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, '--user-data-dir=/tmp/dsh-commander-card-probe',
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--no-sandbox', '--window-size=1440,900', '--remote-allow-origins=*', 'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] })
let stderr = ''
chrome.stderr.on('data', chunk => { stderr += String(chunk) })

async function fetchJson(path) {
  const response = await fetch(`http://127.0.0.1:${PORT}${path}`)
  return response.json()
}
let version
for (let i = 0; i < 80; i += 1) {
  try { version = await fetchJson('/json/version'); break } catch { await sleep(250) }
}
if (version === undefined) { console.error(stderr.slice(-2000)); process.exit(3) }
const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json()
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
let seq = 0
const pending = new Map()
ws.onmessage = message => {
  let data
  try { data = JSON.parse(typeof message.data === 'string' ? message.data : String(message.data)) } catch { return }
  if (data.id !== undefined) {
    const entry = pending.get(data.id)
    if (entry !== undefined) { pending.delete(data.id); entry.resolve(data) }
  }
}
const send = (method, params = {}) => new Promise(resolve => {
  const id = ++seq
  pending.set(id, { resolve })
  ws.send(JSON.stringify({ id, method, params }))
})
const evaluate = async expression => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (result.result?.exceptionDetails !== undefined) return { error: result.result.exceptionDetails.text }
  return result.result?.result?.value
}

await send('Page.enable')
await send('Runtime.enable')
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
await send('Page.navigate', { url: URL_TARGET })
for (let i = 0; i < 50; i += 1) {
  if (await evaluate('window.__ready === true') === true) break
  await sleep(100)
}
await sleep(250)

const info = await evaluate(`(() => {
  const cards = [...document.querySelectorAll('.card')]
  const t = cards.find(card => card.dataset.task === 'T104')
  const rect = t.getBoundingClientRect()
  const req = t.querySelector('.req-name')?.textContent
  const ws = t.querySelector('.ws-name')?.textContent
  const session = t.querySelector('.session-name')?.textContent
  return { variant: '${variantArg}', count: cards.length, rows: document.querySelectorAll('.identity-rows').length, rect: { x: rect.x, y: rect.y, w: rect.width, h: rect.height }, req, ws, session, height: Math.round(rect.height), depLines: document.querySelectorAll('.dep-line').length }
})()`)
console.log('BASE', JSON.stringify(info))

await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: info.rect.x + 40, y: info.rect.y + 30 })
await sleep(300)
const hover = await evaluate(`(() => {
  const bar = document.getElementById('relation-bar')
  const t = document.querySelector('[data-task="T104"]')
  const matched = [...document.querySelectorAll('.card[data-req-match="true"]')].map(c => c.dataset.task)
  const session = [...document.querySelectorAll('.card[data-session-match="true"]')].map(c => c.dataset.task)
  const dim = document.querySelectorAll('.card[data-dim="true"]').length
  return { bar: bar.textContent.replace(/\\s+/g, ' ').trim(), anchor: t?.dataset.anchor, matched, session, dim, depLines: document.querySelectorAll('.dep-line').length }
})()`)
console.log('HOVER', JSON.stringify(hover))

const sessionToken = await evaluate(`(() => {
  const el = document.querySelector('[data-task="T104"] [data-tip="session"]')
  const rect = el.getBoundingClientRect()
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
})()`)
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: sessionToken.x, y: sessionToken.y })
await sleep(300)
const tip = await evaluate(`(() => {
  const tip = document.getElementById('tip')
  return { hidden: tip.hidden, text: tip.textContent.replace(/\\s+/g, ' ').trim(), rect: tip.getBoundingClientRect().toJSON() }
})()`)
console.log('TIP', JSON.stringify(tip))

await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
await sleep(200)
const escaped = await evaluate(`(() => ({
  active: document.getElementById('relation-bar').dataset.active,
  bar: document.getElementById('relation-bar').textContent.replace(/\\s+/g, ' ').trim(),
  dim: document.querySelectorAll('.card[data-dim="true"]').length,
  anchor: document.querySelectorAll('.card[data-anchor="true"]').length,
}))()`)
console.log('ESC', JSON.stringify(escaped))

const focusPath = await evaluate(`(() => {
  const el = document.querySelector('[data-task="T101"]')
  el.focus()
  return { active: document.getElementById('relation-bar').dataset.active, anchor: el.dataset.anchor }
})()`)
await sleep(200)
const focusState = await evaluate(`(() => ({
  active: document.getElementById('relation-bar').dataset.active,
  anchor: document.querySelectorAll('.card[data-anchor="true"]').length,
  dim: document.querySelectorAll('.card[data-dim="true"]').length,
  focusRing: getComputedStyle(document.querySelector('[data-task="T101"]')).outlineStyle,
}))()`)
console.log('KEYBOARD', JSON.stringify(focusPath), JSON.stringify(focusState))

const heights = await evaluate(`(() => {
  const byVariant = {}
  for (const v of ['A','B','C']) {
    // 仅量当前页 A；高度用现有卡
  }
  return [...document.querySelectorAll('.card')].map(c => Math.round(c.getBoundingClientRect().height))
})()`)
console.log('HEIGHTS', JSON.stringify(heights))

ws.close()
chrome.kill('SIGTERM')
await sleep(200)
try { chrome.kill('SIGKILL') } catch { /* noop */ }
